#!/usr/bin/env node
// BIP Mobile entry over the capability protocol: the same shared capability behaviour as the Web Pack,
// bound to mobile product facts. Both products being installed must never mean one can answer for the
// other - each names its own terminal, its own build-plan schema and its own verifier.
//
// v3（FIXDELTA/MOBILE-V3 单）改的是四件具体的事，都在下面标了编号：
//   (a) 片段正文按**真实外层围栏边界**取，内层代码围栏不算结束（v2 取到 778 B，批准正文是 783 B）；
//   (b) 响应里读的是 `provider.carrier`（v2 写了 `provider.载体`，那个属性不存在）；
//   (c) 先形成 requested/default 的 selected 集合，再**逐项**判这一档用途许可，返回的就是 selected；
//   (d) preview／catalog／validate 是本 Pack 合同里已声明并已实现的能力，不因"没有知识映射"被关掉。
// 仍然保留 v2 修对的两条：知识校验在有副作用的 handler **之前**；运行时只读已分发的 scope/guidance，
// 不去开被排除的历史原件（原件路径与摘要只作 provenance），也不拿整请求字符串去误判合法 provenance。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACK_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCOPE_FILE = path.resolve(PACK_DIR, 'references/current-knowledge-scope.json');
const GUIDANCE_FILE = path.resolve(PACK_DIR, 'runtime/mobile-tailwind/references/current-generation-guidance.md');
const CONTRACT_FILE = path.resolve(PACK_DIR, 'yondesign-pack.json');
const HOST_COMMAND = /(?:^|\n)\s*(?:\$\s*)?(?:node|bash|sh|npm|pnpm|yarn)\s+\S/;
const RECALL_DIRECTIVE = /(?:先读取|先转|读取并执行|please read first)/;
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const refusal = (failureCode, message) => ({ fail: true, failureCode, message });

// 只有这两档在本 Pack 里真的把知识当输入（产出／改写交付字节）。catalog／validate／preview 不在此列：
// 它们不读 token 规格，所以这里**不把许可硬套上去**，而是按合同原样透传（见 KNOWLEDGE_FREE）。
const PURPOSE_BY_CAPABILITY = Object.freeze({ generate: 'GENERATION_INPUT', adapt: 'GENERATION_INPUT' });
const KNOWLEDGE_FREE = Object.freeze(['catalog', 'validate', 'preview']);
// 自检入口（唯一被允许的非服务模式）：跑这份文件自己的 provider 读取与选择判定，打印 JSON 后退出，
// 不 import pack-sdk／pack-service，也就不产生任何服务副作用。外置 harness 执行的就是这份字节。
const SELF_CHECK = process.env.YD_B01_MOBILE_PROVIDER_SELFCHECK === '1';

// (a) 具名章节 → 外层围栏正文。规则：开场围栏必须带语言信息串；带信息串的行是"再开一层"，
// 光杆 ``` 是"收一层"，收到第 0 层那一行才是本节正文的结束。这样内层 ```less 的关闭行不会被当成本节结束，
// 正文里的内层围栏、末行 LF 与行尾空格都原样留着（登记的 snippetBytes/snippetSha256 就是按这个口径算的）。
function extractEmbedded(lines, snippetId) {
  const headings = lines.reduce((hits, line, index) => (line.startsWith(`### ${snippetId} `) ? [...hits, index] : hits), []);
  if (headings.length !== 1) return { error: `章节标题应当恰好出现一次，实得 ${headings.length} 次：${snippetId}` };
  const heading = headings[0];
  let open = -1;
  for (let index = heading + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^### /.test(line)) break;
    const fence = /^```(\S*)\s*$/.exec(line);
    if (fence && fence[1]) { open = index; break; }
  }
  if (open < 0) return { error: `找不到本节的外层开场围栏（带语言信息串那一行）：${snippetId}` };
  let depth = 1;
  let close = -1;
  for (let index = open + 1; index < lines.length; index += 1) {
    const fence = /^```(\S*)\s*$/.exec(lines[index]);
    if (!fence) continue;
    if (fence[1]) depth += 1;
    else { depth -= 1; if (depth === 0) { close = index; break; } }
    if (/^### /.test(lines[index])) break;
  }
  if (close < 0) return { error: `外层围栏没有闭合，拒绝按半段正文当批准件用：${snippetId}` };
  return { text: `${lines.slice(open + 1, close).join('\n')}\n`, span: [open + 2, close] };
}

// 载体一致性：缓存的键就是这两份已分发文件自己的字节摘要，换了就重算，不跨字节复用。
// YD_B01_MOBILE_KNOWLEDGE_CACHE=0 时每次调用都重读重算（两档读的都是已分发的那两份文件）。
let cacheKey = null;
let cacheValue = null;
function readProvider() {
  const scopeBytes = fs.readFileSync(SCOPE_FILE);
  const guidanceText = fs.readFileSync(GUIDANCE_FILE, 'utf8');
  const key = `${sha256(scopeBytes)}/${sha256(Buffer.from(guidanceText, 'utf8'))}`;
  if (process.env.YD_B01_MOBILE_KNOWLEDGE_CACHE !== '0' && cacheKey === key) return cacheValue;
  const scope = JSON.parse(scopeBytes.toString('utf8'));
  const lines = guidanceText.split('\n');
  const problems = [];
  const snippets = [];
  for (const row of scope.allowedSnippets ?? []) {
    const extracted = extractEmbedded(lines, row.snippetId);
    if (extracted.error) { problems.push(`${row.snippetId}：${extracted.error}`); continue; }
    const observed = sha256(Buffer.from(extracted.text, 'utf8'));
    const observedBytes = Buffer.byteLength(extracted.text);
    if (observed !== row.snippetSha256 || observedBytes !== row.snippetBytes) {
      problems.push(`${row.snippetId}：嵌入正文与登记的片段不是同一份字节（实算 ${observed.slice(0, 12)}…/${observedBytes} B，登记 ${String(row.snippetSha256).slice(0, 12)}…/${row.snippetBytes} B，取到的是 guidance:${extracted.span.join('-')}）`);
      continue;
    }
    if (HOST_COMMAND.test(extracted.text) || RECALL_DIRECTIVE.test(extracted.text)) {
      problems.push(`${row.snippetId}：批准片段里出现旧宿主命令或召回指令，这一份不该被批准`);
      continue;
    }
    if (!Array.isArray(row.permit) || row.permit.length === 0) {
      problems.push(`${row.snippetId}：登记里没有用途许可，无法判断这一档能不能用`);
      continue;
    }
    snippets.push({
      snippetId: row.snippetId,
      permit: [...row.permit],
      range: row.range,
      sha256: observed,
      bytes: observedBytes,
      text: extracted.text,
      // provenance：原件路径与整份摘要只是"这段字节从哪儿来"的记录；运行时不开它。
      provenance: { derivedFrom: row.derivedFrom, derivedFromSha256: row.derivedFromSha256 ?? null, rangeLabel: row.rangeLabel ?? null, attribution: row.attribution ?? null },
    });
  }
  if (problems.length) throw new Error(`当前知识片段不可用：\n - ${problems.join('\n - ')}`);
  cacheKey = key;
  cacheValue = {
    schemaVersion: scope.schemaVersion,
    carrier: { guidanceFile: GUIDANCE_FILE, guidanceSha256: sha256(Buffer.from(guidanceText, 'utf8')), scopeFile: SCOPE_FILE, scopeSha256: sha256(scopeBytes) },
    protectedPaths: (scope.protectedHistoricalSources ?? []).map(row => row.file),
    hostCommandStatistics: scope.hostCommandStatistics ?? null,
    snippets,
  };
  return cacheValue;
}

// 仓库构建／审计那一档（repo-only）：用**同一份原源缓冲**一次读盘，同时核整份摘要与闭区间片段摘要。
// 干净安装里没有这些被排除的原件，所以这一档不在运行时调用，运行时也不因为它缺席而拒。
// 三态而非一个布尔：VERIFIED＝原件在且整份摘要与行段片段都对上；FAILED＝原件在但核不过（摘要漂移／行段越界）；
// UNAVAILABLE＝本机没有这份被排除的原件（干净安装就是这一态），它**不算审计通过**，只算"这一档没执行"。
function auditOriginals(provider = readProvider()) {
  return provider.snippets.map(row => {
    const absolute = path.resolve(PACK_DIR, '..', '..', row.provenance.derivedFrom);
    if (!fs.existsSync(absolute)) return { snippetId: row.snippetId, status: 'UNAVAILABLE', countedAsPass: false, reason: `原件不在本机（被排除的历史原件；运行时不需要它，也不能把它算成审计通过）：${row.provenance.derivedFrom}` };
    const sourceBytes = fs.readFileSync(absolute);
    const lines = sourceBytes.toString('utf8').split('\n');
    const [from, to] = String(row.range).split('-').map(Number);
    if (!(from >= 1 && to >= from && to <= lines.length)) return { snippetId: row.snippetId, status: 'FAILED', countedAsPass: false, reason: `行段越界：${row.range}（原件 ${lines.length} 行）` };
    const text = `${lines.slice(from - 1, to).join('\n')}\n`;
    const whole = sha256(sourceBytes);
    if (row.provenance.derivedFromSha256 && whole !== row.provenance.derivedFromSha256) return { snippetId: row.snippetId, status: 'FAILED', countedAsPass: false, reason: `原件整份摘要已不是登记那一份：${whole.slice(0, 12)}…`, observed: whole };
    if (sha256(Buffer.from(text, 'utf8')) !== row.sha256) return { snippetId: row.snippetId, status: 'FAILED', countedAsPass: false, reason: '按行段重算的片段与登记不符', observed: sha256(Buffer.from(text, 'utf8')) };
    return { snippetId: row.snippetId, status: 'VERIFIED', countedAsPass: true, whole, bytes: Buffer.byteLength(text) };
  });
}

// (c) selected 是真实集合：请求点了 id 就按点名的算（点了没批准的直接拒），
// 没点就取"这一档用途下被许可的全部批准片段"作为明确默认。逐项判许可，不许可的那条要么被明确拒（请求点名的），
// 要么被明确排除并记账（默认选择下的）。返回的集合恒等于 selected。
function selectFor({ snippets, purpose, requested }) {
  const byId = new Map(snippets.map(row => [row.snippetId, row]));
  const selectedIds = requested ?? snippets.filter(row => row.permit.includes(purpose)).map(row => row.snippetId);
  const selectionMode = requested ? 'requested' : 'default-by-purpose';
  const unknown = selectedIds.filter(id => !byId.has(id));
  if (unknown.length) return { refuse: refusal('AUTHORIZATION_REQUIRED', `请求点了未被具名批准的片段：${unknown.join('，')}；当前批准的是 ${snippets.map(row => row.snippetId).join('，')}`) };
  const denied = selectedIds.filter(id => !byId.get(id).permit.includes(purpose));
  if (denied.length) return { refuse: refusal('AUTHORIZATION_REQUIRED', `这些片段不许可用途 ${purpose}（请求点名，故明确拒而不静默排除）：${denied.join('，')}；各自许可 ${denied.map(id => `${id}:${byId.get(id).permit.join('|')}`).join('，')}`) };
  const excluded = selectionMode === 'default-by-purpose' ? snippets.filter(row => !row.permit.includes(purpose)).map(row => row.snippetId) : [];
  return { selected: selectedIds.map(id => byId.get(id)), selectionMode, excluded, purpose };
}

const declaredCapabilities = () => {
  const contract = JSON.parse(fs.readFileSync(CONTRACT_FILE, 'utf8'));
  return new Set(Object.keys(contract.capabilities ?? {}));
};

// 拒序：这一句只读请求的实际字段，不看整份请求文本（合法 provenance 元数据里也带 upstream-line 那串路径）。
// v3.1：provider 不再有默认值——默认参数会在函数体之前就 readProvider()，于是 preview／catalog／validate
// 这些"本入口不消费当前知识"的能力也会因为载体坏掉而提前变 SOURCE_UNVERIFIED（v3 就是这么错的）。
// 现在先核合同名单、知识无关能力与用途映射，只有真要判知识分支时才读那两份已分发载体。
function knowledgeGate(capability, request, provider = null) {
  const declared = declaredCapabilities();
  if (!declared.has(capability)) return { refuse: refusal('CONTRACT_UNBOUND', `这一档 capability 不在本 Pack 合同的 capabilities 里：${capability}（合同声明的是 ${[...declared].join('，')}）`) };
  if (KNOWLEDGE_FREE.includes(capability)) return { passthrough: true, capability, reason: '合同声明的既有能力，本 Pack 不在这一档里消费当前知识片段，故原样透传给既有 handler' };
  const purpose = PURPOSE_BY_CAPABILITY[capability];
  if (!purpose) return { refuse: refusal('CONTRACT_UNBOUND', `capability ${capability} 已声明但本入口还没定它的知识用途，不默认放行也不默认关闭：请显式补映射或列入 KNOWLEDGE_FREE`) };
  // 走到这里才真的需要那两份载体：读不到／核不过就让入口那层把它写成 SOURCE_UNVERIFIED。
  if (provider === null) provider = readProvider();
  const asked = Array.isArray(request?.knowledge?.snippets) ? request.knowledge.snippets.map(String) : null;
  const whole = request?.knowledge?.requestWholeHistoricalFile;
  if (typeof whole === 'string' && whole) {
    return { refuse: refusal('AUTHORIZATION_REQUIRED', `请求整份历史原件 ${whole}：${provider.protectedPaths.length} 条 protectedHistoricalSources 按原字节只作溯源，不进默认 runtime／aggregate，也不授予执行权限`) };
  }
  const selection = selectFor({ snippets: provider.snippets, purpose, requested: asked });
  if (selection.refuse) return { refuse: selection.refuse };
  return { selection, provider };
}

function selfCheck() {
  const provider = readProvider();
  const checks = [];
  const push = (name, ok, detail = null) => checks.push({ name, ok: ok === true, detail });
  push('carrier 属性真实存在（不是 provider.载体）', typeof provider.carrier?.guidanceSha256 === 'string' && provider.carrier.guidanceSha256.length === 64, provider.carrier);
  push('四个批准片段都按外层围栏取到且逐字节等于登记', provider.snippets.length === 4 && provider.snippets.every(row => row.sha256 && row.bytes > 0),
    provider.snippets.map(row => ({ snippetId: row.snippetId, sha256: row.sha256, bytes: row.bytes })));
  const first = provider.snippets[0];
  push('第一片段是 783 B / 7f34466a…（v2 只取到 778 B）', first?.bytes === 783 && first?.sha256.startsWith('7f34466a'), { bytes: first?.bytes, sha256: first?.sha256 });
  push('正文里保留了内层代码围栏', (first?.text.match(/^```/gm) ?? []).length >= 2, { fenceLines: (first?.text.match(/^```/gm) ?? []).length });
  for (const capability of KNOWLEDGE_FREE) {
    const gate = knowledgeGate(capability, {}, provider);
    push(`${capability} 透传可达（不再因缺映射被 CONTRACT_UNBOUND 关掉）`, gate.passthrough === true, gate.refuse ? { refusedWith: gate.refuse.failureCode } : { reason: gate.reason });
  }
  const unknown = knowledgeGate('destroy-everything', {}, provider);
  push('未声明的 capability 仍具名拒（合同是唯一名单）', unknown.refuse?.failureCode === 'CONTRACT_UNBOUND', unknown.refuse?.failureCode ?? null);
  const defaulted = knowledgeGate('generate', {}, provider);
  push('默认选择＝该用途下被许可的全部批准片段，且集合与返回一致', defaulted.selection?.selected.length === 4 && defaulted.selection.selectionMode === 'default-by-purpose',
    { mode: defaulted.selection?.selectionMode, selected: defaulted.selection?.selected.map(row => row.snippetId) });
  const picked = knowledgeGate('generate', { knowledge: { snippets: ['mobile-theme-global-colors'] } }, provider);
  push('请求点名一片段时返回集合恰好是它', picked.selection?.selected.length === 1 && picked.selection.selected[0].snippetId === 'mobile-theme-global-colors',
    picked.selection?.selected.map(row => row.snippetId));
  const bogus = knowledgeGate('generate', { knowledge: { snippets: ['mobile-token-semantic-variables', 'references/upstream-line/tinperm-mobile-builder.SKILL.md'] } }, provider);
  push('点了未批准的片段必须具名拒（而不是按整请求字符串误判）', bogus.refuse?.failureCode === 'AUTHORIZATION_REQUIRED' && /未被具名批准/.test(bogus.refuse.message), bogus.refuse?.failureCode ?? null);
  // 这一格用一份内存里的假许可集去走"逐项拒绝"那条分支——当前真实 scope 四条同时许可两种用途，
  // 不虚构混合许可，也不把没跑到的分支说成跑过。
  const synthetic = [{ snippetId: 'only-spec', permit: ['SPECIFICATION'] }, { snippetId: 'both', permit: ['GENERATION_INPUT', 'SPECIFICATION'] }];
  const syntheticDeny = selectFor({ snippets: synthetic, purpose: 'GENERATION_INPUT', requested: ['only-spec'] });
  const syntheticDefault = selectFor({ snippets: synthetic, purpose: 'GENERATION_INPUT', requested: null });
  push('点名下不许可该用途的片段＝明确拒（合成用例，非当前 scope 数据）', syntheticDeny.refuse?.failureCode === 'AUTHORIZATION_REQUIRED', syntheticDeny.refuse?.failureCode ?? null);
  push('默认选择下不许可该用途的片段＝明确排除并记账（合成用例）', syntheticDefault.selected.map(row => row.snippetId).join(',') === 'both' && syntheticDefault.excluded.join(',') === 'only-spec',
    { selected: syntheticDefault.selected.map(row => row.snippetId), excluded: syntheticDefault.excluded });
  const audits = auditOriginals(provider);
  const auditSummary = audits.reduce((tally, row) => { tally[row.status] = (tally[row.status] ?? 0) + 1; return tally; }, {});
  // v3 那行 `row.ok || String(row.mode) === 'repo-only'` 对每个返回分支都成立（mode 永远是 repo-only），
  // 摘要漂移与越界也会被汇总成 PASS。现在只有四条全 VERIFIED 才算这一格过；缺席是 UNAVAILABLE，不是通过。
  push('repo-only 原件审计：四条都要 VERIFIED 才算通过（缺席＝UNAVAILABLE，不标 PASS）',
    audits.length === 4 && audits.every(row => row.status === 'VERIFIED' && row.countedAsPass === true),
    { auditSummary, rows: audits });
  return { providerIdentity: { carrier: provider.carrier, snippets: provider.snippets.map(({ text, ...identity }) => identity) }, protectedPaths: provider.protectedPaths, hostCommandStatistics: provider.hostCommandStatistics, auditSummary, checks, allPass: checks.every(check => check.ok) };
}

if (SELF_CHECK) {
  const result = selfCheck();
  console.log(JSON.stringify({ mode: 'provider-selfcheck(no side effects, no serve)', packDir: PACK_DIR, ...result }, null, 2));
  process.exitCode = result.allPass ? 0 : 1;
} else {
  // 服务模式才把 Pack 侧依赖拉进来：这样自检跑的就是这份文件自己的读取器，而服务路径一行没变。
  const { serve } = await import('../../../packages/pack-sdk/index.mjs');
  const { createCapabilityHandler } = await import('../../../packages/bip-support/lib/pack-service.mjs');
  const { pack } = await import('../lib/legacy.mjs');
  const handler = createCapabilityHandler({
    pack,
    catalogView: table => {
      const modes = Array.isArray(table.mobileModes)
        ? table.mobileModes.map(mode => [String(mode), mode])
        : Object.entries(table.mobileModes ?? {});
      return {
        entries: modes.map(([id, template]) => ({ id, template, maturity: 'stable' })),
        fieldTypes: table.fieldTypes ?? table.mobileFieldTypes ?? null,
      };
    },
    hardConstraints: [
      '移动只保留标准列表卡与详情编辑两类页型（标准范围门禁不因拆包扩大）',
      '字段类型受 legacy 移动白名单限制',
      '页型只能取本包 catalog 中的模式',
    ],
    verifierLabels: { script: 'mobile-tailwind/scripts/verify-mobile.sh', static: 'verify-mobile.sh' },
  });
  const entry = async (capability, request, handed) => {
    let gate;
    try {
      gate = knowledgeGate(capability, request);
    } catch (error) {
      return refusal('SOURCE_UNVERIFIED', `当前知识片段不可用：${String(error.message ?? error).split('\n')[0]}`);
    }
    if (gate.refuse) return gate.refuse;              // 拒在这里：还没进 handler，没有 mkdir／write／copy／spawn
    const answer = await handler(capability, request, handed);
    if (gate.passthrough || !answer?.data) return answer;
    const { selection, provider } = gate;
    return {
      ...answer,
      data: {
        ...answer.data,
        allowedKnowledge: {
          schemaVersion: provider.schemaVersion,
          purposeUsed: selection.purpose,
          selectionMode: selection.selectionMode,
          selected: selection.selected.map(row => row.snippetId),
          excludedByPurpose: selection.excluded,
          carrier: provider.carrier,
          snippets: selection.selected.map(({ text, ...identity }) => identity),
          snippetTexts: Object.fromEntries(selection.selected.map(row => [row.snippetId, row.text])),
          protectedHistoricalSources: provider.protectedPaths,
          hostCommandStatistics: provider.hostCommandStatistics,
          executionAuthority: false,
          consumptionNote: '这段答复是知识提供面的自述：createPackService 的 handler 只消费 (capability, request)，第三个入参在这条链上被忽略，所以它不证明本次 generate 已把片段正文用进去。',
        },
      },
    };
  };
  const { PACK_DIR: SERVED_PACK_DIR } = await import('../lib/legacy.mjs');
  await serve({ packDir: SERVED_PACK_DIR, handler: entry });
}
