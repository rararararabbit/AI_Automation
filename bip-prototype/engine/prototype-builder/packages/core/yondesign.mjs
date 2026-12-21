#!/usr/bin/env node
// Minimal Core CLI for the pilot: discover, check, lock, verify, and one capability call at a time.
//   node packages/core/yondesign.mjs packs list --packs <dir>
//   node packages/core/yondesign.mjs packs check --pack <dir>
//   node packages/core/yondesign.mjs project lock --packs <dir> --out <file> --product-version <v> [--only id,id]
//   node packages/core/yondesign.mjs project verify --lock <file> --packs <dir>
//   node packages/core/yondesign.mjs capability run --packs <dir> --pack <id> --capability <name>
//       [--plan <file>] [--out <dir>] [--evidence <dir>] [--evidence-out <file>] [--lock <file>]
//       [--delivery <dir>] [--expect-manifest-sha256 <64hex>] [--expect-generate-run-id <runId>] [--material <目录>]
//       —— 核验交付时期望摘要只能从外部带入；单条调用不带期望值时 Pack 只能拒，不能信盘上清单自报
//       [--timeout <ms>] [--input <file>] [--delivery <dir>] [--browser-profile smoke|full] [--preview-port <0～65535>]
//       --preview-port 把策略登记的那个端口交给预览静态服务器；不带＝0，仍由内核挑临时端口（默认行为不变）。
//   [--execution-mode conform|extend|explore] 是一条**交叉核对**：与 --plan 字节里那一格不一致就显式拒（CLI 不覆盖被 designPlanDigest 背书的值），
//       包没声明这个模式则 MODE_NOT_DECLARED；核过的那一句由 Core 记进证据 inputs.executionModeAssertion。
//   --browser-profile 只在 validate 上生效：Pack 真的跑浏览器时 runtime 层才有结论，否则保持 NOT_RUN。
// Exit code 0 requires a semantic pass, not merely a process that did not crash.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CORE_API_VERSION, GATE_STATUSES, PackFailure, assemble, buildLock, buildRequest, callCapability, capabilityCallRecordName, checkArtefactDependencies, checkCompatibility,
  contentDigest, declaredExecutionModes, discoverPacks, executionModeAssertion, findPack, gate, indexPacks, loadPack, notRun, readLock,
  requireVerifiedSources, verifyLock, writeLock,
} from './index.mjs';
import { taskSpecFromLegacyPlan, taskSpecOf } from './src/context/task-spec.mjs';
import { checkGrant } from './src/context/action-grant.mjs';
import { assertInputIdentity } from './src/context/input-identity.mjs';
// 捕获内容版的设计产物读取器直接从模块取（Core CLI 与 registry 是同一份模块实例，不必绕 index 再导一次）。
import { readVerifiedDesignPlanFromContent } from './src/registry.mjs';
// asGate 在 yondesign.mjs 内已定义（L111-133），不需要再从 index 导入。
// 未知选项的拒法全仓只有一份实现（`scripts/cli-options.mjs` 的注释自己写着 One refusal for every
// command line in this repository），而 Core 这条 CLI 此前是唯一没接上它的一条：表外参数被解析器
// 原样收进 `flags` 却没人读，于是 `--execution-mode extend` 这种"说了但没人执行"的开关以 exit 0 收场，
// 调用方以为在跑 extend，实际跑的是产物字节里那个 conform。
import { rejectUnknownOptions } from './src/cli-options.mjs';
import { openStore } from './src/task-runtime/store.mjs';
import { dispatch as dispatchRead } from './src/workbench/routes.mjs';
import { READ_COMMANDS, absoluteStorePath, readCommandsHelpText } from './src/workbench/routes.mjs';
// 19.4（LG-CLI-WATCH-0035）：task watch 复用**主树** TaskEventsClient（含快照水位提交/每轮重建预算），
// 不复制旧候选客户端；消费面只有 HTTP/SSE，与写命令共用同一 loopback/session 校验。
import { TaskEventsClient } from './src/workbench/task-events-client.mjs';
import { adoptLegacyEnvironment } from './src/legacy-compat.mjs';
// 7.7「单一验收门禁 CLI」：受信调用方必须显式给出完整归属坐标＋预期身份（来自可信源，不从事件自填），
// 复用既有「受信调用方自有门禁封装」(./src/acceptance/read-gate.mjs) 作为唯一门禁实现——
// 不在 CLI 内联第二套身份归属校验，也不另建模块；read-gate 是本次新增的待合入模块，主树尚未包含属正常。
// 本 CLI 仅 import 该封装的导出并调用；safeText 作为终端渲染保留在 CLI 内。
import { ownedAcceptanceGate, OwnedGateFailure } from './src/acceptance/read-gate.mjs';

// 环境变量兼容读取：2026-10-20 改名前的旧名只在没设新名时生效，并把别名命中报到 stderr——
// 只报名，绝不打印值（值可能是内网 registry 或凭据形状的东西）。
const legacyEnvironment = adoptLegacyEnvironment(process.env);
if (legacyEnvironment.length) console.error(`兼容读取旧环境变量：${legacyEnvironment.map(row => `${row.legacy}→${row.current}`).join('、')}（请把设置改到新名）`);

const args = process.argv.slice(2);
const BOOLEAN = new Set(['--json', '--help', '--quiet', '--require-generate']);
const positional = [];
const flags = {};
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (!arg.startsWith('--')) { positional.push(arg); continue; }
  if (arg.includes('=')) { flags[arg.slice(2).split('=')[0]] = arg.split('=').slice(1).join('='); continue; }
  const name = arg.slice(2);
  if (BOOLEAN.has(arg)) flags[name] = true;
  else {
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) { console.error(`缺参数值：${arg}`); process.exit(2); }
    flags[name] = value;
    i += 1;
  }
}
const command = positional.join(' ');
// 这个文件既是 CLI，也是「五步链可调用实现」的宿主。只有被当作 CLI 直接运行时才解析命令并派发；
// 被 import 时只交出可调用函数，绝不在装载期拿宿主的 argv 去派发一条命令——
// 那会把调用方自己的参数当成 Core 的命令（甚至 process.exit(2) 杀掉宿主进程）。
// realpath 两边都比：经符号链接调用同一个文件也算直接运行。
const CLI_ENTRY_POINT = (() => {
  const invoked = process.argv[1];
  if (!invoked) return false;
  try { return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(invoked)); } catch { return false; }
})();
const flag = (name, fallback) => (flags[name] === true ? fallback : flags[name] ?? fallback);
const absolute = value => (value ? path.resolve(String(value)) : value);
const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
const sha256File = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const need = (value, message) => { if (!value) { console.error(message); process.exit(2); } return absolute(value); };
// 外部锚参数（--expect-manifest-sha256／--expect-generate-run-id）的三种形态分得很开：
//   没带 → `{supplied:false, value:null}`：合法，Pack 那侧会自陈"出身未锚定"；
//   带了一个非空字符串 → `{supplied:true, value:<原样文本>}`：由 Core 原样记进证据，合不合法交给被核层判；
//   带了但空／纯空白（含 `--flag=`）→ `{supplied:true, value:null}`：不兼容输入，调用处据此显式失败。
// 这两个开关都**不在** `BOOLEAN` 白名单里，`flag()` 也只可能交回 string 或 undefined：
// 缺值在上面的解析器就 `缺参数值：…`＋exit 2（发生在 run 身份与证据出口建立之前，既不产生新码也不落证据档）。
// 所以这里不再写"布尔开关那一形怎么办"——第 10 轮删掉 `raw === true` 死支之后，评审 B 第 11 轮 P2-4
// 打到同一族又以三元式与注释回归了一条走不到的路，这次连注释里的假设分支一起删干净。
const anchorState = raw => (raw === undefined
  ? { supplied: false, value: null }
  : { supplied: true, value: raw.trim() ? raw : null });
const result = (ok, text, data) => ({ ok, text, data });
// `--execution-mode` 是调用方在命令行上额外说的一句话。Core 把它对两份字节（设计产物、包 manifest）
// 核一遍，并把核过的内容记进**自己的**证据文件——不由被核的 Pack 转述，也不许它改写产物里那一格：
// executionMode 躺在 designPlanDigest 背书的字节里，CLI 覆盖它就会让账面与交付分家。
// 这一句**只取一次**（`executionModeTake`）：此前 record 与 check 各自独立调 `flag('execution-mode')`，
// 一个记的是 trim 口径、一个判的是原样口径，没有任何等式说"记的那句就是判的那句"。
const executionModeRecord = ({ pack, designPlan, requested }) => {
  if (requested === undefined || requested === null || requested === true) return null;
  // 空白值记 null，与 `expectations` 那两格同一口径：这里记的是"有没有一个可用的值"，
  // "带了但是空白"这一句由 ARGUMENT_INVALID 的拒因原文点名（不许把空白记成一个模式名）。
  const text = String(requested);
  return { requested: text.trim() ? text : null, planMode: designPlan?.executionMode ?? null, declared: declaredExecutionModes(pack?.manifest ?? null) };
};
const executionModeTake = ({ pack, designPlan }) => {
  const requested = flag('execution-mode');
  return { requested, record: executionModeRecord({ pack, designPlan, requested }) };
};
// 记与判分两步，且**先记后判**（与 `anchorsSupplied` 同一次序）：被拒的那一次也要在 Core 自己的证据里
// 说清"调用方点了哪个模式、产物字节里登记的是哪个、包声明了哪些"。留成 null 就是把"带了但被拒"
// 读成"没带"——那与 `expectations` 里 null 的含义（只代表没给）自相矛盾。
// 判的那一句用的就是记账时取到的那个 `requested`，不再另取一次。
const executionModeCheck = ({ pack, designPlan, packId, taken }) => {
  const refusal = executionModeAssertion({ requestedMode: taken.requested, designPlan, manifest: pack?.manifest ?? null, packId });
  if (refusal) throw new PackFailure(refusal.failureCode, refusal.message, taken.record ?? {});
};

// 「preview 自称 PASS 却不交 runtime 层结论」这一件事**只写一个判据**（批 B 复审残留）：
// 此前它有三处独立表达式——决定该层 gate FAIL 的一处、决定 push 警告的一处、链上决定 effectiveStatus 的一处；
// 三处必须永远相等，却没有任何东西钉着，改一处漏两处就是"警告说有、门禁说没事"那种自相矛盾的账面。
// 链侧不再用它算状态（preview 的归属层已是 runtime，由 packLayerFromCall＋asGate 判），只共用它登记那句机器可读码。
const previewWithoutRuntimeVerdict = ({ capability, failure = null, call }) =>
  capability === 'preview' && !failure && call?.status === 'PASS' && !call?.data?.gates?.runtime;

function packsList() {
  const root = need(flag('packs'), '缺 --packs <目录>');
  const discovered = discoverPacks(root).map(pack => ({
    id: pack.manifest.id,
    version: pack.manifest.version,
    coreApi: pack.manifest.coreApi,
    maturity: pack.manifest.maturity ?? 'experimental',
    capabilities: Object.keys(pack.manifest.capabilities ?? {}).sort(),
    adapters: (pack.manifest.adapters ?? []).map(adapter => `${adapter.id}@${adapter.version}`),
    defaultAdapter: pack.manifest.defaultAdapter ?? null,
    ownerDeclared: Array.isArray(pack.manifest.owners) && pack.manifest.owners.length > 0,
    // Published design participation: which modes this Pack serves, readable without executing it.
    design: pack.manifest.design ?? null,
    executionModes: declaredExecutionModes(pack.manifest),
    contentDigest: pack.contentDigest,
    compatible: (() => { try { checkCompatibility(pack); return true; } catch { return false; } })(),
    // Reported, not enforced, here: a Pack with an unsatisfied declared dependency still has to appear in the
    // listing with the reason beside it, instead of making the whole install look empty.
    dependencies: (() => {
      try { return { status: 'OK', resolved: checkArtefactDependencies(pack).map(entry => `${entry.id}@${entry.version}`) }; }
      catch (error) { return { status: error instanceof PackFailure ? error.code : 'SCHEMA_INVALID', reason: error.message }; }
    })(),
  }));
  const text = discovered.length ? discovered.map(row => `${row.id}@${row.version}  coreApi ${row.coreApi}  ${row.maturity}  ${row.compatible ? 'COMPATIBLE' : 'INCOMPATIBLE'}  [${row.capabilities.join(',')}]  ${row.design ? `modes:${row.executionModes.join(',')}` : 'modes:undeclared(conform)'}${row.ownerDeclared ? '' : '  OWNER_UNDECLARED'}${row.dependencies.status === 'OK' ? '' : `  DEPS_${row.dependencies.status}`}`).join('\n') : `（${root} 下未发现 Pack）`;
  return result(true, text, { coreApiVersion: CORE_API_VERSION, packsRoot: root, discovered });
}

function packsCheck() {
  const dir = need(flag('pack'), '缺 --pack <目录>');
  if (!fs.existsSync(path.join(dir, 'yondesign-pack.json'))) throw new PackFailure('PACK_MISSING', `缺少 yondesign-pack.json：${dir}`);
  const root = path.dirname(dir);
  const pack = findPack(discoverPacks(root), path.basename(dir));
  checkCompatibility(pack);
  const data = { id: pack.manifest.id, version: pack.manifest.version, coreApi: pack.manifest.coreApi, contentDigest: pack.contentDigest, capabilities: Object.keys(pack.manifest.capabilities ?? {}).sort(), design: pack.manifest.design ?? null, executionModes: declaredExecutionModes(pack.manifest), compatible: true };
  return result(true, `${data.id}@${data.version} 清单合法，contentDigest ${data.contentDigest.slice(0, 16)}…`, data);
}

function projectLock() {
  const root = need(flag('packs'), '缺 --packs <目录>');
  const out = need(flag('out'), '缺 --out <锁文件路径>');
  const productVersion = flag('product-version') || (console.error('缺 --product-version <已发布产品版本>'), process.exit(2));
  const selected = String(flag('only') ?? '').split(',').map(id => id.trim()).filter(Boolean);
  let packs = discoverPacks(root);
  if (selected.length) packs = selected.map(id => findPack(packs, id));
  if (!packs.length) throw new PackFailure('PACK_MISSING', `${root} 下没有可锁定的 Pack`);
  // Locking a combination whose declared dependencies are not installed would record a promise the install
  // cannot keep, so the lock refuses it rather than pinning an unsatisfiable set.
  for (const pack of packs) checkArtefactDependencies(pack);
  const lock = buildLock({ packs, productVersion });
  writeLock(out, lock);
  const data = { lockFile: out, lockDigest: lock.lockDigest, coreApi: lock.coreApi, productVersion: lock.productVersion, packs: lock.packs.map(entry => `${entry.id}@${entry.version}`) };
  return result(true, `锁文件已写入 ${out}（${data.packs.join(', ')}），lockDigest ${lock.lockDigest.slice(0, 16)}…`, data);
}

function projectVerify() {
  const lockFile = need(flag('lock'), '缺 --lock <文件>');
  const root = need(flag('packs'), '缺 --packs <目录>');
  const lock = readLock(lockFile);
  verifyLock(lock, discoverPacks(root));
  const data = { ok: true, lockDigest: lock.lockDigest, coreApi: lock.coreApi, packs: lock.packs.map(entry => `${entry.id}@${entry.version}`) };
  return result(true, `锁文件与安装组合一致：${data.packs.join(', ')}（${lock.lockDigest.slice(0, 16)}…）`, data);
}

// A Pack that reports FAIL without explaining itself is still reporting FAIL: the verdict is kept and
// the missing explanation is filled in, rather than the whole call collapsing into a validation error.
function asGate(source, fallback, context = {}) {
  if (!source || typeof source !== 'object') return fallback;
  const scope = source.scope ?? `${context.capability ?? 'capability'} 返回的 ${source.status} 结论`;
  const verifier = source.verifier ?? context.packId ?? 'pack';
  const checkedAt = source.checkedAt ?? context.checkedAt ?? new Date().toISOString();
  // A claimed PASS must point at evidence that can actually be read. An unverifiable browser or build
  // claim is reported as FAIL instead of trusted — the same rule Core applies to source quotes.
  if (source.status === 'PASS') {
    const refs = Array.isArray(source.evidenceRefs) ? source.evidenceRefs : [];
    const problems = [];
    if (!refs.length) problems.push('没有任何证据引用');
    for (const ref of refs) {
      if (!ref?.path || !fs.existsSync(ref.path)) { problems.push(`证据不可读：${ref?.path ?? '(缺 path)'}`); continue; }
      if (ref.sha256 && sha256File(ref.path) !== ref.sha256) problems.push(`证据摘要不符：${ref.path}`);
    }
    if (problems.length) {
      context.warnings?.push({ code: 'GATE_EVIDENCE_UNVERIFIED', message: `${context.layer ?? 'gate'} 声称 PASS 但证据核验不通过：${problems.join('；')}` });
      return gate('FAIL', scope, { reason: `Pack 声称 ${context.layer ?? '该'}层 PASS，但证据核验不通过：${problems.join('；')}`, verifier, checkedAt, evidenceRefs: refs.filter(ref => ref?.path && fs.existsSync(ref.path)) });
    }
  }
  const reason = source.reason || (source.status === 'PASS' ? undefined : `${source.status}（Pack 未给出原因；本次信封 message：${context.message ?? '无'}，退出码：${context.exitCode ?? '无'}）`);
  return gate(source.status, scope, { reason, verifier, checkedAt, evidenceRefs: source.evidenceRefs });
}

// `--timeout` 没带时用 Pack 在 manifest 里声明的那一个，而不是 Core 的 120000 默认值。
// 此前 Core 无论如何都把一个数传下去，manifest 里那句 `validate.timeoutMs: 600000` 从来没生效过——
// 真实后果是一次 full 档浏览器验收（四个视口）在 120 秒被 SIGKILL 成 TIMEOUT：Pack 说的预算是空的。
// 带了 --timeout 仍然以它为准（链与测试都靠这个显式值），并且把"这个预算是谁给的"记进请求上下文。
const resolveCapabilityTimeout = ({ pack, capability, requestedTimeout }) => {
  if (requestedTimeout === undefined || requestedTimeout === null) {
    const declared = pack?.manifest?.capabilities?.[capability]?.timeoutMs ?? null;
    return { ms: declared, source: declared ? 'pack-manifest' : 'core-default' };
  }
  const value = Number(requestedTimeout);
  if (!Number.isFinite(value) || value <= 0) {
    throw new PackFailure('ARGUMENT_INVALID', `--timeout 需要一个正整数毫秒值，收到 ${JSON.stringify(String(requestedTimeout))}`);
  }
  return { ms: value, source: 'caller' };
};

// 本批 CLI 的显式动作映射：动作名来自 ActionGrant 合同，不从 capability 名字现编（CATALOG／PREVIEW 之类
// 本来就不在枚举里）。preview／rollback 这类需要宿主明确授予 PREVIEW_PROMOTE 的动作没有映射，就是不允许。
const CLI_GRANT_ACTIONS = { catalog: 'ARTIFACT_READ', adapt: 'ARTIFACT_READ', generate: 'GENERATE', validate: 'VALIDATE' };

// 3.6 在使用点核授权：带 --grant 就必须带 --grant-registry，两份都由 Core 现场读盘解析，
// payload 里自报的 issuer／sourceResolvedAs 一律不作为凭据。
// 没带 --grant 时本批不在既有调用路径上新增硬前置（旧机制已验收，不能靠加前置把它变红）；
// 一旦带了，身份与授权必须在任何 spawn 之前判完并按原协议留拒证。
// 注意产出的东西是**声明**：这两份路径是调用方自己挑的，只能证明"带来的 grant 与它自己的登记自相自洽"，
// 不能证明可信宿主授过权。所以它写进 `inputs.grantDeclaration`（trusted:false），绝不写成 grantAssertion；
// 真正的可信断言只由宿主 authority 接口产出（见 pack-sdk 的 protected 档位）。
function assertTaskAuthorized({ identity, capability, grantFile, registryFile }) {
  if (!grantFile) return null;
  if (!fs.existsSync(grantFile)) throw new PackFailure('ARGUMENT_INVALID', `--grant 指向的文件不存在：${grantFile}`, { grantFile });
  if (!registryFile) throw new PackFailure('AUTHORIZATION_REQUIRED', '带了 --grant 但没带 --grant-registry：没有可信签发者登记时，grant 的自述字段不构成授权', { grantFile });
  if (!identity) throw new PackFailure('AUTHORIZATION_REQUIRED', `动作 ${capability} 带了一份授权，但本次请求没有可核对的任务身份（--task-spec 或缺输入）`, { capability });
  const action = CLI_GRANT_ACTIONS[capability] ?? null;
  if (!action) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', `capability '${capability}' 没有本批定义的动作映射：不从名字现编一个动作去比，也不默认"带授权就是允许"`, { capability, mapped: Object.keys(CLI_GRANT_ACTIONS) });
  }
  const grant = JSON.parse(fs.readFileSync(grantFile, 'utf8'));
  const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
  const issuers = Array.isArray(registry.issuers) ? registry.issuers : [];
  const resolved = checkGrant(grant, {
    subject: registry.subject ?? identity.grantScope,
    action,
    scope: [identity.projectId],
    candidateScope: identity.grantScope,
    issuerRegistry: issuers,
    resolveSourceRef: reference => {
      const found = (registry.sources ?? []).find(entry => entry.ref === reference);
      if (!found || !fs.existsSync(found.path)) return null;
      return { sha256: sha256File(found.path) };
    },
    satisfiedConditions: registry.conditionsSatisfied ?? null,
  });
  return {
    grantId: resolved.grantId, action, taskId: identity.taskId, revision: identity.revision,
    sourceRef: grant.sourceRef ?? null, verifiedAt: new Date().toISOString(),
    trusted: false, provider: 'cli-self-reported-paths',
  };
}

// 同一份冻结输入被两个真实入口读到时，内容身份必须一字不差地相同。
// "算一下当前路径的 SHA" 不是冻结：调用与记账之间原路径被换掉，证据里的旧摘要就会去背书新字节。
// 一次调用里这份字节只读一次：解析设计产物、算身份、交给 handler 的副本、最终证据用的都是同一个 Buffer，
// 所以不存在"第 370 行解析的是 A，第 509 行记账的是 B"这种同一调用两份事实的形状。
function freezeInputForCall(file, inputId, holdDirectory, runId) {
  let buffer;
  try { buffer = fs.readFileSync(file); }
  catch (error) {
    // 读不到输入就是"缺料"，不是"schema 不符"：折成 SCHEMA_INVALID 会让人去查计划的格式，
    // 而真正没到位的是那个路径本身（实测：删掉 --input 指向的文件，回执写 SCHEMA_INVALID＋ENOENT 文案）。
    throw new PackFailure('INPUT_MISSING', `要冻结的输入文件读不到：${file}（${error.code ?? error.message}）`, { inputId, file });
  }
  const rawSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const directory = path.join(holdDirectory, runId);
  fs.mkdirSync(directory, { recursive: true });
  const frozenPath = path.join(directory, `${inputId}.input`);
  if (fs.existsSync(frozenPath)) {
    const existing = fs.readFileSync(frozenPath);
    if (crypto.createHash('sha256').update(existing).digest('hex') !== rawSha256) {
      throw new PackFailure('IDENTITY_MISMATCH', `同一 run 的冻结副本已存在且字节不同：${inputId}`, { inputId, frozenPath });
    }
  } else {
    fs.writeFileSync(frozenPath, buffer, { mode: 0o444 });
  }
  const reread = fs.readFileSync(frozenPath);
  if (crypto.createHash('sha256').update(reread).digest('hex') !== rawSha256) {
    throw new PackFailure('IDENTITY_MISMATCH', `冻结副本回读与实得字节不符：${inputId}`, { inputId, frozenPath });
  }
  return { identity: { inputId, rawSha256, rawBytes: buffer.length, normalizedSha256: null }, frozenPath, buffer };
}

// 本次交付的字节与显式 TaskSpec 的登记必须**双向**唯一对上（H01 3.7）。
// 原来只查一个方向（每条声明能在捕获里找到），于是 --plan 的字节登记过，同一份 TaskSpec 之外的
// --input 就借它蒙混过关。比较走 `input-identity` 里那条既有身份规则，两个量一起看
// （rawSha256 + rawBytes；登记侧声明过规范化摘要而本次没有可比结果时它自己拒——声明不当实测）。
// CLI 的角色名（design-plan／capability-input）只是内部标签，匹配按内容不按名字。
function bindCapturedInputsToTaskSpec({ taskIdentity, frozenInputs }) {
  if (!taskIdentity) return { bindingChecked: false, reason: 'NO_TASK_IDENTITY', unconsumed: [] };
  const declarations = taskIdentity.inputContentIdentities ?? [];
  if (taskIdentity.source !== 'task-spec') {
    // 旧调用（只给 --plan 的 legacy 载荷）不新增硬前置：它本来就只登记 plan，
    // 不能因为"只登记了 plan"就把既有额外输入一律拒掉——那是把已验收的旧机制改红。
    return { bindingChecked: false, reason: 'LEGACY_DESIGN_PLAN', unconsumed: [] };
  }
  const short = value => `${String(value).slice(0, 12)}…`;
  const used = new Set();
  const unmatchedCaptured = [];
  for (const captured of frozenInputs) {
    const hits = declarations.filter(decl => !used.has(decl) && decl.rawSha256 === captured.rawSha256);
    if (hits.length > 1) {
      throw new PackFailure('IDENTITY_MISMATCH', `TaskSpec 里有多条登记与本次交付的字节同摘要（${captured.inputId}＝${short(captured.rawSha256)}对上 ${hits.map(decl => decl.inputId).join('、')}），无法唯一匹配：歧义不靠挑一条来过关`, {
        reason: 'AMBIGUOUS_DECLARATION_MATCH', capturedInputId: captured.inputId, matchedDeclarationIds: hits.map(decl => decl.inputId),
      });
    }
    if (hits.length === 0) { unmatchedCaptured.push(captured); continue; }
    assertInputIdentity(hits[0], captured, { label: `输入 ${hits[0].inputId}（本次交付的 ${captured.inputId}）` });
    used.add(hits[0]);
  }
  const unconsumed = declarations.filter(decl => !used.has(decl));
  if (unmatchedCaptured.length) {
    if (unconsumed.length) {
      throw new PackFailure('IDENTITY_MISMATCH', `TaskSpec 登记的摘要与本次实际捕获的字节不符：未对上的登记 ${unconsumed.map(decl => `${decl.inputId}（${short(decl.rawSha256)}）`).join('、')}／未被匹配的交付 ${unmatchedCaptured.map(row => `${row.inputId}（${short(row.rawSha256)}）`).join('、')}；不以并列登记代替核对`, {
        reason: 'DECLARED_NOT_MATCHED', declared: unconsumed, captured: unmatchedCaptured.map(({ frozenPath, ...row }) => row),
      });
    }
    throw new PackFailure('CONTRACT_UNBOUND', `本次交付的输入 ${unmatchedCaptured.map(row => `${row.inputId}（摘要 ${short(row.rawSha256)}）`).join('、')} 没有在这份 TaskSpec 里登记：已登记的那份不能替未登记的字节背书`, {
      reason: 'CAPTURED_NOT_DECLARED', captured: unmatchedCaptured.map(({ frozenPath, ...row }) => row), declared: declarations.map(decl => decl.inputId),
    });
  }
  return { bindingChecked: true, reason: 'BOUND', unconsumed };
}

// ContextManifest 的"登记了摘要"与"这次真拿到内容可比"是两件事。当前 CLI 没有上下文内容的入口，
// 所以这里只会写"没有实得"，绝不把 taskIdentity 里那格声明读成已核验的上下文。
function contextManifestObservationOf(taskIdentity) {
  if (!taskIdentity) return null;
  return { declaredSha256: taskIdentity.contextManifestSha256 ?? null, contentObserved: false };
}

// Both entry points must land on the same content identity for the same frozen bytes. A TaskSpec whose
// declared input digest is not the plan actually on disk is a refusal, not a re-derivation: the identity
// exists to be compared, so silently trusting the payload would make the comparison meaningless.
// `capturedPlan` 是本次唯一一次读取的结果：这里不再碰原路径，也不重新哈希。
function resolveTaskIdentity({ taskSpecFile, capturedPlan, designPlan, packId }) {
  const readSpec = file => {
    if (!fs.existsSync(file)) throw new PackFailure('ARGUMENT_INVALID', `--task-spec 指向的文件不存在：${file}`, { file });
    let raw;
    try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) { throw new PackFailure('SCHEMA_INVALID', `--task-spec 不是可读 JSON：${error.message}`, { file }); }
    return taskSpecOf(raw);
  };
  if (taskSpecFile) {
    const spec = readSpec(taskSpecFile);
    if (spec.pack.id !== packId) throw new PackFailure('CONTRACT_UNBOUND', `TaskSpec 绑定的是 ${spec.pack.id}，本次调用的是 --pack ${packId}`, { spec: spec.pack.id, packId });
    if (capturedPlan) {
      const planDigest = capturedPlan.identity.rawSha256;
      const declared = spec.inputs.find(input => input.rawSha256 === planDigest);
      if (!declared) throw new PackFailure('IDENTITY_MISMATCH', `--task-spec 与 --plan 同时给出，但计划文件摘要 ${String(planDigest).slice(0, 12)}… 不在该任务登记的输入身份里；不改写任何一方`, { planDigest, inputs: spec.inputs.map(input => input.rawSha256) });
    }
    return {
      source: 'task-spec', projectId: spec.projectId, taskId: spec.taskId, revision: spec.revision,
      executionMode: spec.executionMode, contextManifestSha256: spec.contextManifestSha256,
      inputContentIdentities: spec.inputs.map(input => ({ inputId: input.inputId, rawSha256: input.rawSha256, rawBytes: input.rawBytes, normalizedSha256: input.normalizedSha256 ?? null })),
      routeBindingKeys: spec.routeBindings.map(binding => `${spec.taskId}@${binding.revision}#${binding.routeTaskId}→${binding.pageId}/${binding.artifactId}`),
      grantScope: { projectId: spec.projectId, taskId: spec.taskId, revision: spec.revision },
    };
  }
  if (!designPlan || !capturedPlan) return null;
  // 旧载荷走显式 adapter：原字段与原摘要不动，路由项落在 routeTaskId 上。
  // rawPlanBytes／planSha256 取本次捕获的那一份内容，与 request.designPlan、最终证据是同一事实。
  const spec = taskSpecFromLegacyPlan(designPlan, {
    projectId: designPlan.planId ?? designPlan.routing?.projectId ?? 'unspecified-project',
    taskId: designPlan.routing?.taskId ?? designPlan.planId ?? 'unspecified-task',
    revision: designPlan.routing?.revision ?? 1,
    rawPlanBytes: capturedPlan.buffer, planSha256: capturedPlan.identity.rawSha256,
    packId: designPlan.routing?.packId ?? packId, packVersion: designPlan.routing?.packVersion ?? 'unknown',
    executionMode: designPlan.executionMode ?? 'conform',
  });
  return {
    source: 'legacy-design-plan', projectId: spec.projectId, taskId: spec.taskId, revision: spec.revision,
    executionMode: spec.executionMode, contextManifestSha256: spec.contextManifestSha256,
    inputContentIdentities: spec.inputs.map(input => ({ inputId: input.inputId, rawSha256: input.rawSha256, rawBytes: input.rawBytes, normalizedSha256: input.normalizedSha256 ?? null })),
    routeBindingKeys: spec.routeBindings.map(binding => `${spec.taskId}@${binding.revision}#${binding.routeTaskId}→${binding.pageId}/${binding.artifactId}`),
    grantScope: { projectId: spec.projectId, taskId: spec.taskId, revision: spec.revision },
  };
}

// 交给 handler 的是哪一份：capability run 沿用 R1/R2 的口径——优先本次实际输入，没有才用设计产物本身。
function handedInputOf(frozenInputs) {
  const row = frozenInputs.find(input => input.inputId === 'capability-input') ?? frozenInputs.find(input => input.inputId === 'design-plan') ?? null;
  return { frozenPath: row?.frozenPath ?? null, rawSha256: row?.rawSha256 ?? null };
}

// 链这一侧历史上把 `--adapt-input` 交给各阶段，没带就是 null（本包的产品执行计划只有这一条入口，
// 拿设计产物冒充执行计划会让 Pack 去解析一份它本来从不解析的载荷——那是改行为，不是冻结）。
// 这里只把"原路径"换成"本次捕获的冻结副本"，其余语义不动。
function chainHandedInputOf(frozenInputs) {
  const row = frozenInputs.find(input => input.inputId === 'capability-input') ?? null;
  return { frozenPath: row?.frozenPath ?? null, rawSha256: row?.rawSha256 ?? null };
}

// handler 回报它消费了哪份字节，Core 必须拿这份回报与**自己交出去的**那一格比，而不是照抄。
// 回报不符时这次调用是真跑过的：证据按完整 Core 失败路径写，进程回执仍取原件（不许写成 not-started）。
function consumptionMismatchOf({ handed, call }) {
  const reported = call?.data?.consumedInputSha256;
  if (!handed.rawSha256 || !reported) return null;
  if (reported === handed.rawSha256) return null;
  return new PackFailure('IDENTITY_MISMATCH', `handler 回报的消费摘要 ${String(reported).slice(0, 12)}… 与 Core 本次交出的冻结字节 ${String(handed.rawSha256).slice(0, 12)}… 不符：回报不能只抄字段`, {
    reason: 'CONSUMPTION_REPORT_MISMATCH', reported, handed: handed.rawSha256,
  });
}

function capabilityRun() {
  const root = need(flag('packs'), '缺 --packs <目录>');
  const packId = flag('pack') || (console.error('缺 --pack <id>'), process.exit(2));
  const capability = flag('capability') || (console.error('缺 --capability <名称>'), process.exit(2));
  const requestedTimeout = flag('timeout');
  // --preview-port 的形状在任何副作用之前判完（连证据目录都不建）：越界值到不了 Pack。这里不新增放行面——
  // 端口能不能真用，仍由策略那条 networkEndpoints 在投递前判，未登记的端口照旧在 spawn 前具名拒。
  const previewPortRaw = flag('preview-port');
  const previewPort = (() => {
    if (previewPortRaw === null || previewPortRaw === undefined) return 0;
    const text = String(previewPortRaw);
    if (!/^\d+$/.test(text) || Number(text) > 65535) throw new PackFailure('ARGUMENT_INVALID', `--preview-port 必须是 0～65535 的整数（0＝沿用内核挑的临时端口）：实得 ${text}`, { flag: 'preview-port' });
    return Number(text);
  })();

  // A run identity and an evidence outlet exist before anything can fail, so a refused request
  // leaves the same kind of trace as a completed one instead of only a line on stderr.
  const evidenceDir = absolute(flag('evidence')) ?? fs.mkdtempSync(path.join(os.tmpdir(), 'sb-core-evidence-'));
  fs.mkdirSync(evidenceDir, { recursive: true });
  const evidenceFile = absolute(flag('evidence-out')) ?? path.join(evidenceDir, `${packId}-${capability}.evidence.json`);
  const runId = `core-run-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
  const engine = flag('engine', 'modular');
  const planFile = flag('plan') ? absolute(flag('plan')) : null;
  const taskSpecFile = flag('task-spec') ? absolute(flag('task-spec')) : null;
  let anchorsSupplied = { expectedManifestSha256: null, expectedGenerateRunId: null };

  let pack = null;
  let taskIdentity = null;
  let grantDeclaration = null;
  let frozenInputs = [];
  let capturedPlan = null;
  let binding = null;
  let consumptionMismatch = null;
  let handedInputFile = null;
  let handedSha256 = null;
  let designPlan = null;
  let call = null;
  let integrity = null;
  let failure = null;
  let modeAssertion = null;
  try {
    // 调用方到底带没带锚，是 **Core 自己的事实**，必须由 Core 写进证据文件：
    // 评审 A／B 第 9 轮打到同一处——那句"未锚定"原本只存在于 Pack 应答的 warnings 里，
    // 改掉 Pack 的 warnings 就能把它消音；被核对象自己决定它承认什么，就不算机器可读的拦阻。
    const manifestAnchor = anchorState(flag('expect-manifest-sha256'));
    const runIdAnchor = anchorState(flag('expect-generate-run-id'));
    // 先记账再判：`inputs.expectations` 记的是"调用方带了哪些可用的锚"，一个参数不成立
    // 不能把另一个真带了的也抹成 null（评审 A 第 10 轮 F-A10-2／评审 B 第 10 轮 P2-1：
    // 原本 anchorFlag 先抛、赋值行没执行， argv 明明带了期望摘要证据里却写 `{null,null}`）。
    anchorsSupplied = { expectedManifestSha256: manifestAnchor.value, expectedGenerateRunId: runIdAnchor.value };
    // 两个锚走同一套校验：原本只有出身锚有，期望摘要锚 Core 侧零校验、`''` 被原样记进证据
    // （评审 B 第 10 轮 P1-2）。带了参数却给空值／纯空白＝不兼容输入，显式失败而不是降级成"没带锚"
    // （评审 A／B 第 9 轮各打一次：三形原本不可区分）。
    const rejectedAnchors = [['--expect-manifest-sha256', manifestAnchor], ['--expect-generate-run-id', runIdAnchor]]
      .filter(([, state]) => state.supplied && state.value === null)
      .map(([name]) => name);
    if (rejectedAnchors.length) {
      throw new PackFailure('ARGUMENT_INVALID', `${rejectedAnchors.join('、')} 传了空值／纯空白：要么给真实值（那份交付的期望清单摘要／一次真实 generate 的 runId），要么整个参数不要带；不能当成"没带"降级处理`);
    }
    // §20.4：先读 manifest 索引选出目标包，再只完整装载被选中的那一个（摘要、漂移、符号链接、依赖闭包都在其中）。
    // 未选中的 Product Pack 在这一步不递归读、不哈希；带锁时锁的校验责任照旧覆盖整个安装组合，没有放松。
    const index = indexPacks(root);
    pack = loadPack(findPack(index, packId).dir);
    checkCompatibility(pack);
    checkArtefactDependencies(pack);
    if (flag('lock')) verifyLock(readLock(absolute(flag('lock'))), discoverPacks(root));
    // 一次捕获：--plan 与 --input 各只读一次字节。之后解析设计产物、算身份、交给 handler 的副本、
    // 最终证据用的都是这一份内容——原来分四步读原路径（解析→身份→冻结→调用后再哈希一次），
    // 会让同一句调用里出现"第 370 行看的 A、第 509 行记的 B"。
    const hold = path.join(evidenceDir, 'frozen-input');
    const capture = (file, inputId) => {
      const captured = freezeInputForCall(file, inputId, hold, runId);
      frozenInputs.push({ ...captured.identity, frozenPath: captured.frozenPath });
      return captured;
    };
    if (planFile) capturedPlan = capture(planFile, 'design-plan');
    if (flag('input')) capture(absolute(flag('input')), 'capability-input');
    if (capturedPlan) {
      // 解析吃的是捕获的那份内容；来源基准仍然是**原 plan 文件所在目录**——
      // 把证据目录里的冻结副本路径直接替给 reader，等于把 materialPath 的基准一起搬走了。
      const read = readVerifiedDesignPlanFromContent(capturedPlan.buffer, planFile);
      designPlan = read.plan;
      integrity = read.integrity;
      if (designPlan.routing.packId !== packId) {
        throw new PackFailure('SCHEMA_INVALID', `规划路由到 ${designPlan.routing.packId}，但请求执行 ${packId}；不静默改用其他产品`, { planPack: designPlan.routing.packId, requested: packId });
      }
      // 来源引证必须全部通过实测核验
      requireVerifiedSources(integrity, '规划产物');
    }
    // 带了 --execution-mode 才核；没带就是 null（模式仍然只由产物字节决定，两种情形都不静默改用）
    // 先取一次并记账，再判：被拒那一次的三值也要留在证据里。
    const modeTaken = executionModeTake({ pack, designPlan });
    modeAssertion = modeTaken.record;
    executionModeCheck({ pack, designPlan, packId, taken: modeTaken });
    const outputDirectory = flag('out') ? absolute(flag('out')) : null;
    // 3.7：任务身份与授权在使用点之前解析完，并且在这一步就拒。ROOT 的实际复现（11:42:42Z 两次调用）
    // 打到的是顺序：原来 callCapability 已经 spawn 了受控 handler、runner 写了 receipt 与日志，
    // 之后才轮到 resolveTaskIdentity —— 无效 TaskSpec 的 SCHEMA_INVALID 落在副作用之后。
    // 同一份被验结果随后进 request、进适配器、进 Core 证据，不再各算一遍。
    taskIdentity = resolveTaskIdentity({ taskSpecFile, capturedPlan, designPlan, packId });
    grantDeclaration = assertTaskAuthorized({ identity: taskIdentity, capability, grantFile: flag('grant') ? absolute(flag('grant')) : null, registryFile: flag('grant-registry') ? absolute(flag('grant-registry')) : null });
    // 交付↔登记双向唯一绑定在 spawn 之前判完：显式 TaskSpec 里每条登记都要唯一对上本次捕获（比较
    // rawSha256+rawBytes，走 input-identity 那条既有规则），零匹配拒、多匹配按歧义拒；反过来本次交付
    // 却没登记的字节也拒——已登记的 --plan 不能替未登记的 --input 背书。
    // 只给了 --task-spec 没交付实际输入时不虚构消费，把那几条如实记成"声明未实核"。
    binding = bindCapturedInputsToTaskSpec({ taskIdentity, frozenInputs });
    const handed = handedInputOf(frozenInputs);
    handedInputFile = handed.frozenPath;
    handedSha256 = handed.rawSha256;
    if (outputDirectory) fs.mkdirSync(outputDirectory, { recursive: true });
    const { ms: capabilityTimeout, source: capabilityTimeoutSource } = resolveCapabilityTimeout({ pack, capability, requestedTimeout });
    const request = buildRequest({
      capability,
      designPlan,
      runId,
      // --expect-manifest-sha256：把"期望摘要"从被核对象之外带进来。design chain 用的是同一次 generate 的应答，
      // 单条 capability run 想复现同样判据时必须由调用方给出，否则 Pack 只能相信盘上的清单自己。
      context: { coreApi: CORE_API_VERSION, outputDirectory, engine, timeoutMs: capabilityTimeout, inputFile: handedInputFile, inputSha256: handedSha256, taskIdentity, grantDeclaration, frozenInputIdentities: frozenInputs.map(({ frozenPath, ...row }) => row), delivery: flag('delivery') ? absolute(flag('delivery')) : null, expectedManifestSha256: anchorsSupplied.expectedManifestSha256, expectedGenerateRunId: anchorsSupplied.expectedGenerateRunId, materialDirectory: flag('material') ? absolute(flag('material')) : null, browserProfile: flag('browser-profile') ?? null, previewPort, sourceIntegrity: integrity },
    });
    call = callCapability({ pack, capability, request, evidenceDir, timeoutMs: capabilityTimeout, timeoutSource: capabilityTimeoutSource });
    // handler 回报的消费摘要由 Core 核对，不是照抄进证据：与本次交出的那份不符就是失败。
    // 这一步在调用之后，所以这次进程确实跑过——留痕走完整 Core 失败证据并沿用原件回执，
    // 不许因为它有拒因就写成 not-started。
    consumptionMismatch = consumptionMismatchOf({ handed, call });
  } catch (error) {
    failure = error instanceof PackFailure ? error : new PackFailure('SCHEMA_INVALID', error.message ?? String(error));
  }

  const knownPack = pack?.manifest ?? null;
  // 拒答现场的记录路径要在外面看得见：下面抄进 Core 证据的那根指针指的正是这一份（拒答的那次调用
  // 没有跑起来，`call` 是空的，但留痕照样落在同一个命名规则的文件里）。
  let refusalFile = null;
  if (failure) {
    // A refusal is recorded the same way a call is: the reviewer should not be able to tell the two
    // apart by the absence of a file. Nothing about an undiscovered Pack is invented here.
    refusalFile = path.join(evidenceDir, capabilityCallRecordName(packId, capability));
    fs.writeFileSync(refusalFile, JSON.stringify({
      recorder: 'yondesign.capability-call/v1',
      packId,
      packVersion: knownPack?.version ?? null,
      packContentDigest: knownPack ? pack.contentDigest : null,
      capability,
      startedAt: new Date().toISOString(),
      kind: 'not-started',
      exitCode: null,
      code: failure.code,
      message: failure.message,
      details: failure.details ?? null,
    }, null, 2) + '\n');
  }
  const data = call?.data ?? null;
  const transportFailed = !call || !['PASS', 'FAIL', 'UNSUPPORTED'].includes(call.status);
  const ownLayer = capability === 'validate' ? 'product' : capability === 'generate' ? 'adapter' : null;
  const notThisLayer = layer => notRun(`本次调用不执行${layer === 'product' ? '产品' : '适配器'}门禁`, `capability '${capability}' 不属于该层`);
  // A verdict the Pack reported is carried through even when it is FAIL or BLOCKED: dropping it and
  // writing NOT_RUN here would erase the fact that the layer was executed and did not pass.
  const gateWarnings = [];
  const claimed = !ownLayer ? null : transportFailed
    ? notRun(`本次 ${capability} 调用未能取得 Pack 结论`, call ? `${call.code ?? call.status}：${call.message ?? ''}` : `${failure?.code ?? 'PRECHECK_FAILED'}：${failure?.message ?? ''}`)
    // A capability the Pack never declared is UNSUPPORTED at that layer. Leaving it as NOT_RUN would read
    // as "not exercised yet" when the real fact is "this Pack cannot do it".
    : call.status === 'UNSUPPORTED'
      ? gate('UNSUPPORTED', `${capability} 调用由 ${packId} 明确回答不支持`, { reason: call.message ?? `Pack ${packId} 未声明 capability '${capability}'`, verifier: packId, checkedAt: new Date().toISOString(), ...(call.metaFile ? { evidenceRefs: [{ path: call.metaFile, sha256: sha256File(call.metaFile) }] } : {}) })
      : asGate(data?.gates?.[ownLayer], notRun(`本次 ${capability} 调用未给出 ${ownLayer} 门禁结论`, 'Pack 返回中没有该层门禁，不推断为通过'), { capability, packId, layer: ownLayer, message: call?.message ?? failure?.message ?? null, exitCode: call?.exitCode ?? null, warnings: gateWarnings });
  // The runtime layer is claimed only when a browser actually ran. Otherwise NOT_RUN stands, even if
  // every other layer passed, because a static pass is not a visual pass.
  // preview 这一侧改了口径：Pack 真开了浏览器就会把 runtime 结论交回来，Core 必须**读它**——
  // 此前 preview 无论返回什么都被写成 NOT_RUN，于是"预览跑了浏览器并且失败"
  // 与"预览什么都没跑"在证据里长得一模一样。现在：交了结论就按结论核（含证据可核性），
  // 没交结论就保持 NOT_RUN 并额外发一条 PREVIEW_NOT_BROWSER_DRIVEN 警告，让读的人看得见这一层没被执行。
  // 规则对任何 Pack 一致，不点名是哪个产品交了结论。
  const previewClaimedRuntime = capability === 'preview' && Boolean(data?.gates?.runtime);
  const requestedBrowser = (capability === 'validate' && Boolean(flag('browser-profile'))) || previewClaimedRuntime;
  // 批 B P1-4：preview 以 PASS 返回却不交 runtime 结论，从"多一条警告"升成**门禁**。
  // 原形（架构路 3.3 实测）：fake-basic 的 preview 交回 verdict PASS／runtime NOT_RUN／exit 0，
  // 而"五步全 exit 0"会被读成"界面能跑"——这一层从来没在浏览器里打开过任何一张页。
  // 规则对任何 Pack 一致：不点名是哪个产品交了结论，也不给"这次不想跑浏览器"留开关（那等于把门重新打开）。
  const previewRefusedRuntime = previewWithoutRuntimeVerdict({ capability, failure, call });
  const claimsRuntime = requestedBrowser || previewRefusedRuntime;
  const claimedRuntime = previewRefusedRuntime
    // 这一层的结论不能由 Core 替 Pack"推断没跑所以不算失败"：preview 自称 PASS 就是自称验过界面。
    ? gate('FAIL', 'runtime 层：preview 以 PASS 返回，但应答里没有 runtime 层结论', { reason: '本次预览没有可采信的浏览器验收："入口文件能打开"不等于界面能跑；Pack 自称 PASS 就必须交回这一层的结论', verifier: packId ?? null, checkedAt: new Date().toISOString() })
    : requestedBrowser && !transportFailed
      ? asGate(data?.gates?.runtime, notRun(`本次 ${capability} 未给出 runtime 门禁结论`, 'Pack 未返回浏览器验收结论，不推断为通过'), { capability, packId, layer: 'runtime', message: call?.message ?? null, exitCode: call?.exitCode ?? null, warnings: gateWarnings })
      : requestedBrowser
        ? notRun(`本次 ${capability} 请求了浏览器 profile 但未取得结论`, `${call?.code ?? failure?.code ?? 'NO_RESULT'}：${call?.message ?? failure?.message ?? ''}`)
        : notRun('本次调用不执行浏览器或设备验收', capability === 'preview'
          ? 'Pack 的 preview 应答里没有 runtime 层结论：这一层本次没有被执行，静态入口不能替代它'
          : '未启动浏览器或设备；静态与资源检查不能替代该层结论');
  if (previewRefusedRuntime) {
    gateWarnings.push({ code: 'PREVIEW_NOT_BROWSER_DRIVEN', message: `${packId} 的 preview 以 PASS 返回，但应答里没有 runtime 层结论：本次预览没有可采信的浏览器验收，"入口文件能打开"不等于界面能跑` });
  }
  const claims = data?.coverage || data?.manifestSha256
    ? {
      ...(data.coverage ? { coverage: { matched: data.coverage.matched ?? [], gaps: data.coverage.gaps ?? [] } } : {}),
      ...(data.manifestSha256 ? { delivery: { manifestSha256: data.manifestSha256, directory: data.delivery ?? null } } : {}),
    }
    : null;
  // 应答点名的证据引用：这是**插件边界的归一化**，不是一条判据——
  // 没有路径的条目进不了这个数组，有路径而摘要不是 64 位十六进制的那条记 `null` 保留（不静默改成有值）。
  // 本仓所有 Pack 产出的引用都带路径与合法摘要，所以这两支在本机没有活的产出方；
  // 按纪律写成"边界归一化、未作判据声称"，与 `Boolean()`／`typeof` 那对登记同一口径。
  const rawEvidenceRefs = Array.isArray(call?.evidence) ? call.evidence : [];
  const evidenceRefs = rawEvidenceRefs
    .filter(row => row && typeof row.path === 'string' && row.path.trim())
    .map(row => ({ path: row.path, sha256: typeof row.sha256 === 'string' && /^[a-f0-9]{64}$/.test(row.sha256) ? row.sha256 : null }));
  // 3.7 两个入口、一份身份：`--plan`（旧载荷）与 `--task-spec`（TaskSpec）在这里汇成同一个关联块。
  // 旧参数、旧 JSON 形状与旧错误码一个都不动；这一块是**附加**字段，且由 Core 自己算，
  // 不由 Pack 应答决定。长期任务身份绝不覆盖旧路由绑定：routeBindingKeys 逐项带 routeTaskId。
  // 身份与授权已在 callCapability 之前解析并判完（见上方 assertTaskAuthorized），这里只把同一份结果记进证据。
    const evidence = assemble({
    runId,
    engine,
    core: { apiVersion: CORE_API_VERSION },
    inputs: {
      designPlanSha256: capturedPlan?.identity.rawSha256 ?? null,
      ...(taskIdentity ? { taskIdentity } : {}),
      ...(grantDeclaration ? { grantDeclaration } : {}),
      // 证据引用调用前就固定好的事实，不在调用后重读可被替换的原路径；handler 回报的消费摘要单独一列。
      inputIdentities: frozenInputs.map(({ frozenPath, ...row }) => row),
      handedInputFile: handedInputFile ? path.relative(evidenceDir, handedInputFile) : null,
      consumedInputSha256: call?.data?.consumedInputSha256 ?? null,
      // 显式 TaskSpec 登记了、本次却没交付相应字节的条目：如实记"未实核"，不虚构消费，也不算已核验。
      unconsumedInputDeclarations: (binding?.unconsumed ?? []).map(({ inputId, rawSha256, normalizedSha256 }) => ({ inputId, rawSha256, normalizedSha256: normalizedSha256 ?? null })),
      contextManifestObservation: contextManifestObservationOf(taskIdentity),
      ...(knownPack ? { packId: knownPack.id, packVersion: knownPack.version, packContentDigest: pack.contentDigest } : {}),
      ...(knownPack?.manifest?.defaultAdapter ? { adapter: knownPack.manifest.defaultAdapter } : {}),
      // 这两个字段是 Core 记录"调用方给了哪些外部锚"，不是 Pack 的自述：null 就是没给。
      expectations: anchorsSupplied,
      // 同一条口径：`--execution-mode` 那句话核没核、核的哪个值，由 Core 自己记账（null＝本次没带）。
      executionModeAssertion: modeAssertion,
    },
    gates: {
      // 拒答的一侧也要把系统算出的来源判定写进 scope：评审 B 第 8 轮实测，前置失败时 scope 只剩"前置校验未通过…"，
      // 读证据的人看不出"来源核验到底是被算成不可核验，还是根本没跑"——两句是不同的结论，不能都由拒因文案含糊掉。
      core: failure ? gate('FAIL', `前置校验未通过：Pack 发现、Core API 兼容、锁一致性或设计产物校验；来源核验 ${integrity ? `${integrity.quotesVerified}/${integrity.quotesTotal} quoteAudit=${integrity.quoteAudit}（系统判定）` : '不适用（本次无设计产物）'}`, { reason: `${failure.code}: ${failure.message}`, verifier: 'packages/core/yondesign.mjs', checkedAt: new Date().toISOString() })
        // 回报的消费摘要与交出的那份不符：这一步不是"没跑"，而是"跑了、核不回来"。scope 里同样把这两件事分开写。
        : consumptionMismatch ? gate('FAIL', `调用已执行（进程回执为原件，非 not-started），但 handler 回报的消费字节与 Core 本次交出的冻结输入不符；来源核验 ${integrity ? `${integrity.quotesVerified}/${integrity.quotesTotal} quoteAudit=${integrity.quoteAudit}（系统判定）` : '不适用（本次无设计产物）'}`, { reason: `${consumptionMismatch.code}: ${consumptionMismatch.message}`, verifier: 'packages/core/yondesign.mjs', checkedAt: new Date().toISOString() })
        : gate('PASS', `本次调用覆盖：Pack 清单与内容锁定、Core API 兼容、路由一致性、请求摘要绑定；来源核验 ${integrity ? `${integrity.quotesVerified}/${integrity.quotesTotal} VERIFIED（系统判定）` : '不适用（本次无设计产物）'}`, { verifier: 'packages/core/yondesign.mjs', checkedAt: new Date().toISOString() }),
      product: ownLayer === 'product' ? claimed : notThisLayer('product'),
      adapter: ownLayer === 'adapter' ? claimed : notThisLayer('adapter'),
      runtime: claimedRuntime,
    },
    // Copied out of the Pack's own answer, not restated by whoever later writes a design conclusion: a
    // coverage or delivery verdict has to match this original, so a chain cannot report a verdict no call
    // ever gave.
    ...(claims ? { claims } : {}),
    capabilityCalls: [{
      packId: knownPack?.id ?? packId,
      capability,
      status: failure ? failure.code : consumptionMismatch ? consumptionMismatch.code : call.status,
      exitCode: call?.exitCode ?? null,
      durationMs: call?.durationMs ?? 0,
      requestSha256: call?.requestSha256 ?? null,
      responseSha256: call?.responseSha256 ?? null,
      logPaths: call?.logs ? [call.logs.stdout, call.logs.stderr] : (call?.metaFile ? [call.metaFile] : []),
      // 进程回执 `<packId>-<capability>.call.json` 的指针由 Core 抄进自己这份档（评审批 B P1-1）：
      // 预算那两键（`budgetMs`／`budgetSource`）与 kind／exitCode 只有这一份原件写着，而上面那根
      // `logPaths` 在进程真跑起来时只指 stdout／stderr 两份日志 ⇒ 顺着证据走不到留痕那一处，
      // 读的人只能靠硬编码文件名去猜。与 `evidenceRefs` 同一标准：事实要落在 Core 的记录里，
      // 且落点要有人读——核验侧 `anchorToProcessBytes` 现在优先顺这根指针找记录。
      // 没有原件时记 null（"这次调用没留下进程回执"），不许省略这一格。
      callRecord: (() => {
        const record = call?.metaFile ?? refusalFile;
        return record ? { path: record, sha256: fs.existsSync(record) ? sha256File(record) : null } : null;
      })(),
      // 被核应答自己点名的证据（回执、索引…）由 Core 抄进**自己**这份档：
      // 评审 B 第 11 轮 P1-1 打到"拒答留了回执"这句当时只在 Pack 应答字节里看得见——
      // 把三处 `evidence:[receipt,…]` 全退回，46 项用例一条都不红，Core 证据档里 `grep receipts` 为 0。
      // 与 `inputs.expectations` 同一标准：事实要落在 Core 的记录里，不能只落在被核对象的回答里。
      evidenceRefs,
    }],
    ...(integrity ? { sourceIntegrity: { quoteAudit: integrity.quoteAudit, quotesTotal: integrity.quotesTotal, quotesVerified: integrity.quotesVerified, quotesUnverifiable: integrity.quotesUnverifiable, ...(integrity.notes.length ? { note: JSON.stringify(integrity.notes.slice(0, 5)) } : {}) } } : {}),
    warnings: (call?.warnings ?? []).concat(gateWarnings, failure ? [{ code: failure.code, message: failure.message }] : [], consumptionMismatch ? [{ code: consumptionMismatch.code, message: consumptionMismatch.message }] : []),
  });
  fs.mkdirSync(path.dirname(evidenceFile), { recursive: true });
  // The layer this capability is responsible for has to say PASS for the call to count as verified;
  // layers it never touches stay NOT_RUN and only keep the overall claim back, not this exit code.
  const ownStatus = ownLayer ? evidence.gates[ownLayer].status : 'PASS';
  // Layers that this call actually claimed must all say PASS; untouched layers only hold the overall
  // claim back, they do not fail the call.
  // `claimsRuntime`（不是 `requestedBrowser`）：preview 自称 PASS 却没交 runtime 结论时，这一层不是"没被碰过"，
  // 而是它自己声称要验却没给结论——必须进退出码（批 B P1-4）。
  const claimedStatuses = [ownLayer ? evidence.gates[ownLayer].status : null, claimsRuntime ? evidence.gates.runtime.status : null].filter(Boolean);
  // Pack 自己在这一次回答里标了 FAIL/BLOCKED 的 gate，同样不能算通过（与 design chain 同一条规则）。
  // 只在信封声称 PASS 时才算"自相矛盾"：信封自己就回 FAIL 时，gate 的 FAIL 与它说的是同一件事，
  // 把它标成 SELF_CONTRADICTORY_GATES 会把真正的拒因码盖掉（评审 B 第 7 轮 P2-3，与链侧同一口径）。
  const selfFailedGates = call?.status === 'PASS'
    ? Object.entries(call?.data?.gates ?? {}).filter(([, entry]) => entry && ['FAIL', 'BLOCKED'].includes(entry.status)).map(([name]) => name)
    : [];
  const ok = !failure && !consumptionMismatch && call?.status === 'PASS' && !selfFailedGates.length && claimedStatuses.every(status => status === 'PASS') && ownStatus === 'PASS' && evidence.overall.status !== 'FAIL' && evidence.overall.status !== 'BLOCKED';
  // 矛盾标记要在落盘之前进 evidence：先写文件再 push，磁盘上的现场就永远读不到这条判据为什么拒。
  if (selfFailedGates.length) evidence.warnings.push({ code: 'SELF_CONTRADICTORY_GATES', message: `Pack 信封 status=PASS，但自己给出的这些 gate 是 FAIL/BLOCKED：${selfFailedGates.join(',')}` });
  fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2) + '\n');
  const warnCodes = (evidence.warnings ?? []).map(row => row.code).filter(Boolean);
  // 结论是 FAIL 时必须有机器可读的码：只给 `verdict:FAIL` 而 `code:null`，读 `code` 的脚本会以为"没报错、只是慢"。
  // `status` 仍然是 Pack 信封的原文（那是现场，不能为了好看去改），拒因放在 `code`／`failureReasons` 里。
  const failedLayers = Object.entries(evidence.gates ?? {})
    .filter(([, gate]) => gate && ['FAIL', 'BLOCKED'].includes(gate.status))
    .map(([name, gate]) => `${name}=${gate.status}`);
  const conclusionCode = ok ? null
    : failure?.code ?? consumptionMismatch?.code ?? (call?.status === 'FAIL' ? call.code ?? 'GATE_FAIL'
      : selfFailedGates.length ? 'SELF_CONTRADICTORY_GATES'
        : failedLayers.length ? `GATE_${failedLayers[0].split('=')[1]}`
          : ownStatus === 'PASS' && claimedStatuses.every(status => status === 'PASS') ? 'CALL_NOT_PASSED' : 'GATE_NOT_PASSED');
  return result(ok, `${packId}.${capability}: ${failure ? failure.code : consumptionMismatch ? consumptionMismatch.code : call.status}${ownLayer ? ` / ${ownLayer}=${ownStatus}` : ''}${requestedBrowser ? ` / runtime=${evidence.gates.runtime.status}` : ''} ${failure?.message ?? consumptionMismatch?.message ?? call?.message ?? ''}${!ok && conclusionCode ? `　判定码 ${conclusionCode}` : ''}${warnCodes.length ? `　警告 ${warnCodes.join(',')}` : ''}　证据 ${evidenceFile}`.trim(), {
    runId,
    // status 是 Pack 的信封答案；verdict 是使用方该看的结论（与退出码一致），两个都给，避免只读 status 就以为过了。
    verdict: ok ? 'PASS' : 'FAIL',
    status: failure ? failure.code : consumptionMismatch ? consumptionMismatch.code : call.status,
    code: failure ? failure.code : consumptionMismatch ? consumptionMismatch.code : call.code ?? null,
    // 拒因的机器可读数：信封说 PASS 而结论是 FAIL 时，这里说清"是谁把这次调用拒下来的"。
    ...(ok ? {} : { conclusionCode, failedGates: failedLayers, selfContradictoryGates: selfFailedGates }),
    message: failure?.message ?? consumptionMismatch?.message ?? call?.message ?? null,
    durationMs: call?.durationMs ?? 0,
    evidenceFile,
    // 警告不能只躺在证据文件里：不带 --json 的人读末行与只读 stdout 的脚本都要能看到"这一层是谁、有什么受限"，
    // 否则适配器身份只在 design chain 上可见，单条调用就被读成一次无差别的成功。
    warnings: evidence.warnings ?? [],
    overall: evidence.overall,
    sourceIntegrity: integrity,
    data,
  });
}

// ── Core 正式设计流程入口：串行 catalog → adapt → [generate] → validate → preview ──
// 产品隔离：Core 只关心 Pack manifest 声明了哪些 capability，不写任何 packId 分支。
// 门控语义：
//   catalog exit≠0 / status≠PASS → 硬失败
//   adapt exit≠0 / status≠PASS → 硬失败，整条链停（generate/validate/preview 不执行）
//   generate：显式 --require-generate 但 Pack 未声明 → UNSUPPORTED（exit 1）；
//             Pack 未声明且未硬请求 → 跳过（知识模式）；
//             generate FAIL/UNSUPPORTED 但未硬请求 → 知识模式继续（validate/preview 仍执行）
//   validate/preview：Pack 声明了但 status≠PASS（含 FAIL/UNSUPPORTED）→ blocking
// 每个 stage 都复用 capabilityRun 已有的完整校验链（本次捕获一份字节 → 由这份内容做
// readVerifiedDesignPlanFromContent → checkArtefactDependencies → verifyLock → routing 一致性 →
// sourceIntegrity 透传 → 交付↔TaskSpec 双向绑定），Core 不复制判定也不裸 JSON.parse。
// 交给各阶段 handler 的一直是那份冻结副本；`--adapt-input` 的原路径只用于捕获与来源基准。
// CLI 那一份访问器：runDesignChain 的默认环境。进程内调用方（如 prototype 阶段）可以自带一份，
// 于是不必再 spawn 一次 CLI，也不复制五步实现——两边跑的是同一个函数体。
export const CLI_CHAIN_ENV = Object.freeze({
  flag, flags, need, absolute,
  exit: code => process.exit(code),
  error: message => console.error(message),
});

// 五步链的**可调用实现**：只从 chainEnv 取访问器，函数体与 CLI 那一份是同一份代码
// （下面的 designChain() 只是薄适配，命令表仍登记它，所以 CLI 走的就是这个实现）。
// 默认的 need 内部会 exit(2)：要求"用法错误抛异常而不是退出进程"的调用方必须自带 need／exit／error。
export function runDesignChain(chainEnv = {}) {
  const flag = chainEnv.flag ?? CLI_CHAIN_ENV.flag;
  const flags = chainEnv.flags ?? CLI_CHAIN_ENV.flags;
  const need = chainEnv.need ?? CLI_CHAIN_ENV.need;
  const absolute = chainEnv.absolute ?? CLI_CHAIN_ENV.absolute;
  const exit = chainEnv.exit ?? CLI_CHAIN_ENV.exit;
  const error = chainEnv.error ?? CLI_CHAIN_ENV.error;
  const root = need(flag('packs'), '缺 --packs <目录>');
  const packId = flag('pack') || (error('缺 --pack <id>'), exit(2));
  const planFile = need(flag('plan'), '缺 --plan <design-plan.json>');
  const adaptInput = flag('adapt-input') ? absolute(flag('adapt-input')) : null;
  // 链也接同一份 TaskSpec 身份（H01 3.7 双入口）。授权不在这一单接：链的白名单里没有 --grant，
  // 带过来会被 `rejectUnknownOptions` 显式拒，而不是静默当"没带授权但已核过"。
  const taskSpecFile = flag('task-spec') ? absolute(flag('task-spec')) : null;
  const requireGenerate = flags['require-generate'] === true;
  // 与 capabilityRun 同一条口径：`--timeout` 没带时逐步按各 capability 在 manifest 里声明的预算走，
  // 带了就以它为准（链的调用方本来就靠这个显式值分配预算）。
  const requestedTimeout = flags.timeout;
  const materialDir = flag('material') ? absolute(flag('material')) : null;

  const evidenceDir = absolute(flag('evidence')) ?? fs.mkdtempSync(path.join(os.tmpdir(), 'sb-chain-evidence-'));
  fs.mkdirSync(evidenceDir, { recursive: true });
  const out = absolute(flag('out')) ?? path.join(os.tmpdir(), `sb-chain-${packId}-${Date.now()}`);
  fs.mkdirSync(out, { recursive: true });
  const runId = `core-chain-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;

  // ── 共享预校验链：与 capabilityRun 同一条，Core 不复制判定 ──
  let pack = null;
  let verifiedPlan = null;
  let integrity = null;
  let preFailure = null;
  // 链上这一句 CLI 断言的核对记录：先记账（判之前就要落到外层变量），被拒那一次才留得下来。
  let chainModeAssertion = null;
  // 与 capabilityRun 同一实现、同一份事实：一次捕获 → 由这份内容解析 → 身份与结论字段都引它。
  // 原来这两行哈希在 try 之外、且是对**原路径**现算（记账用的摘要与实际交给 handler 的字节可能不是同一份）。
  let capturedPlan = null;
  let chainFrozenInputs = [];
  let chainTaskIdentity = null;
  let chainBinding = null;
  let chainHanded = { frozenPath: null, rawSha256: null };
  try {
    const index = indexPacks(root);
    pack = loadPack(findPack(index, packId).dir);
    checkCompatibility(pack);
    checkArtefactDependencies(pack);
    if (flag('lock')) verifyLock(readLock(absolute(flag('lock'))), discoverPacks(root));
    const hold = path.join(evidenceDir, 'frozen-input');
    const capture = (file, inputId) => {
      const captured = freezeInputForCall(file, inputId, hold, runId);
      chainFrozenInputs.push({ ...captured.identity, frozenPath: captured.frozenPath });
      return captured;
    };
    capturedPlan = capture(planFile, 'design-plan');
    if (adaptInput) capture(adaptInput, 'capability-input');
    // 解析吃捕获的那份内容；来源基准仍是原 plan 文件所在目录（换成证据目录会连 materialPath 基准一起搬走）。
    const read = readVerifiedDesignPlanFromContent(capturedPlan.buffer, planFile);
    verifiedPlan = read.plan;
    integrity = read.integrity;
    if (verifiedPlan.routing.packId !== packId) {
      throw new PackFailure('SCHEMA_INVALID', `设计产物路由到 ${verifiedPlan.routing.packId}，但请求执行 ${packId}；不静默改用其他产品`, { planPack: verifiedPlan.routing.packId, requested: packId });
    }
    // 来源引证必须全部通过实测核验，不能只相信设计产物自报 VERIFIED
    requireVerifiedSources(integrity, '设计产物');
    chainTaskIdentity = resolveTaskIdentity({ taskSpecFile, capturedPlan, designPlan: verifiedPlan, packId });
    chainBinding = bindCapturedInputsToTaskSpec({ taskIdentity: chainTaskIdentity, frozenInputs: chainFrozenInputs });
    chainHanded = chainHandedInputOf(chainFrozenInputs);
    // 链上同样不许 CLI 改模式：带了 --execution-mode 就对一次，不一致就整条链不启动（拒因进 blocking 前的 preFailure）
    // 与 capability run 同一口径：先取数、先记账（`chainModeAssertion` 在判之前就已落进外层变量），再判。
    // 此前链上把 record 就地当参数传进去，`PackFailure.details` 在链这一路被丢掉 ⇒ 盘上没有那三值。
    const modeTaken = executionModeTake({ pack, designPlan: verifiedPlan });
    chainModeAssertion = modeTaken.record;
    executionModeCheck({ pack, designPlan: verifiedPlan, packId, taken: modeTaken });
  } catch (error) {
    preFailure = error instanceof PackFailure ? error : new PackFailure('SCHEMA_INVALID', error.message ?? String(error));
  }

  const declared = pack ? Object.keys(pack.manifest.capabilities ?? {}).sort() : [];
  // 每一步的结论与链级警告都从这里出（提前声明：`modeEvidenceFields` 要能读到已跑过的那几步回报，
  // 而它在预校验失败那一支也会被调用，那里 steps 仍是空表）。
  const results = [];
  const gateWarnings = [];
  // 链上每一种结论（PRECHECK_FAILED／CATALOG_FAILED／ADAPT_BLOCKED／generate 拒答／最终结论）都带这一格：
  // 只在其中几处写会让"链上有没有留下那三值"取决于这次停在哪一步，而它本该只取决于调用方带没带参数。
  // 身份与字节都取本次捕获的那一份，各提前返回与最终结果引用同一格（不是各算一遍原路径）。
  const modeEvidenceFields = () => ({
    executionModeAssertion: chainModeAssertion,
    inputIdentities: chainFrozenInputs.map(({ frozenPath, ...row }) => row),
    ...(chainTaskIdentity ? { taskIdentity: chainTaskIdentity } : {}),
    handedInputFile: chainHanded.frozenPath ? path.relative(evidenceDir, chainHanded.frozenPath) : null,
    handedInputSha256: chainHanded.rawSha256 ?? null,
    unconsumedInputDeclarations: (chainBinding?.unconsumed ?? []).map(({ inputId, rawSha256, normalizedSha256 }) => ({ inputId, rawSha256, normalizedSha256: normalizedSha256 ?? null })),
    contextManifestObservation: contextManifestObservationOf(chainTaskIdentity),
    // 各阶段回报的消费摘要：这一格取链上第一次交付消费（adapt）的回报，Core 已在 run() 里核过，
    // 不符时那一步的 effectiveStatus 就是 FAIL，所以读这一格不必猜"抄的还是核过的"。
    consumedInputSha256: results.find(row => row.capability === 'adapt')?.data?.consumedInputSha256 ?? null,
  });
  // 计划请求的能力清单（来自 design-plan.routing.requestedCapabilities）。
  // Core 不自动在 Pack 声明和计划请求之间做二选一——明确请求了但 Pack 不声明 → UNSUPPORTED + blocking。
  const requested = verifiedPlan?.routing?.requestedCapabilities ?? [];
  const missingInDeclared = requested.filter(cap => !declared.includes(cap));

  // 预校验失败 → 整条链停，call 记录也不跑
  if (preFailure || !pack) {
    const knownPack = pack?.manifest ?? null;
    const conclusion = {
      runId, packId,
      packVersion: knownPack?.version ?? null,
      packContentDigest: pack?.contentDigest ?? null,
      kind: 'PRECHECK_FAILED',
      declaredCapabilities: declared,
      blocking: [`${preFailure?.code ?? 'PRECHECK_FAILED'}: ${preFailure?.message ?? 'Pack 装载失败'}`],
      ...modeEvidenceFields(),
      steps: [],
      sourceIntegrity: integrity ? { quoteAudit: integrity.quoteAudit, quotesVerified: integrity.quotesVerified, quotesTotal: integrity.quotesTotal } : null,
    };
    // 写一份 refusal 记录到 evidenceDir，与 capabilityRun 同格式
    fs.mkdirSync(evidenceDir, { recursive: true });
    fs.writeFileSync(path.join(out, 'design-chain.json'), JSON.stringify(conclusion, null, 2) + '\n');
    return result(false, `链前置校验失败（Pack 发现/兼容/依赖/锁/设计产物校验）：${preFailure?.message ?? ''}`, conclusion);
  }

  // stage → gate layer 映射：与 capabilityRun 同一条规则（yondesign.mjs L206）
  // generate → adapter、validate → product、**preview → runtime**（批 B 复审 P1）：
  // preview 此前不在层表上，链侧就得自己另写一套"这一层过没过"的判断，而那一套只测了"runtime 键在不在"——
  // 键在而内容是 NOT_RUN／UNSUPPORTED／没有证据的空壳 PASS 时，链在 step 级把它记成通过。
  // 现在 preview 的归属层就是 runtime，走与 validate/generate **同一台**机器（packLayerFromCall＋asGate）。
  const layerOf = capability => (capability === 'generate' ? 'adapter' : capability === 'validate' ? 'product' : capability === 'preview' ? 'runtime' : null);
  const packLayerFromCall = (call, ownLayer, capabilityName) => {
    // call.data.gates[ownLayer] 是 Pack 声称的门禁结论；Core 用 asGate 核验其证据引用
    if (call.status === 'UNSUPPORTED') return gate('UNSUPPORTED', `${ownLayer} 层：Pack ${packId} 明确回答不支持`, { reason: call.message ?? `Pack ${packId} 未声明 ${capabilityName ?? ownLayer} capability，coreApi 要求明确回答`, verifier: packId, checkedAt: new Date().toISOString() });
    if (!call.data?.gates?.[ownLayer]) {
      // Pack 信封里没有返回该层门禁结论——Core 不替它推断 PASS
      const reason = `Pack 信封 status=${call.status}，但未返回 ${ownLayer} 层门禁结论；不推断为通过${call.message ? `（Pack message: ${call.message}）` : ''}`;
      // call.status=PASS 但无 gate → Core 判定 FAIL（不接受无证据的 PASS 宣称）
      // call.status=FAIL 但无 gate → 保持 FAIL，但给 reason 让 reviewer 看到
      return gate(call.status === 'PASS' ? 'FAIL' : call.status, `${ownLayer} 层：Pack 未返回该层门禁结论`, { reason, verifier: packId, checkedAt: new Date().toISOString() });
    }
    return asGate(call.data.gates[ownLayer], gate(call.status, `${ownLayer} 层：Pack 返回 ${call.status}`, { reason: call.message ?? `Pack ${packId} ${capabilityName ?? ownLayer} 返回 ${call.status} 未说明原因`, verifier: packId, checkedAt: new Date().toISOString() }), { capability: capabilityName ?? ownLayer, packId, layer: ownLayer, message: call?.message ?? null, exitCode: call?.exitCode ?? null, warnings: gateWarnings });
  };
  // run()：复用已校验的 designPlan + sourceIntegrity，不裸 JSON.parse；加 asGate 门禁核验
  // 返回的 effectiveStatus 是 Core 核验 gate 后的状态——Pack 信封 PASS 但证据不通过会被降级为 FAIL
  // Core 已经验过的请求字段只在这一处给出；阶段调用只能补附加项（交付目录、期望锚、资料目录）。
  // extraContext 里出现这些键就是"拿上下文盖掉已验证事实"，显式拒，不静默改写。
  const CORE_OWNED_CONTEXT_KEYS = ['inputFile', 'inputSha256', 'taskIdentity', 'frozenInputIdentities', 'sourceIntegrity', 'outputDirectory', 'coreApi', 'engine', 'timeoutMs', 'designPlan'];
  const run = (capability, extraContext = {}) => {
    const overridden = CORE_OWNED_CONTEXT_KEYS.filter(key => key in extraContext);
    if (overridden.length) throw new PackFailure('ARGUMENT_INVALID', `链上阶段调用试图覆盖 Core 已验证的请求字段：${overridden.join('、')}（冻结输入路径/摘要、任务身份、来源核验由 Core 一处给出）`, { capability, overridden });
    const stepId = `${capability}`;
    const { ms: timeoutMs, source: timeoutSource } = resolveCapabilityTimeout({ pack, capability, requestedTimeout });
    const request = buildRequest({
      capability,
      designPlan: verifiedPlan,
      runId: `${runId}-${stepId}`,
      context: {
        coreApi: CORE_API_VERSION, outputDirectory: out, engine: 'modular',
        timeoutMs,
        ...extraContext,
        // 已验证字段在附加项之后赋值：交出去的就是本次捕获的那份冻结副本与它的摘要，两入口同一身份。
        inputFile: chainHanded.frozenPath,
        inputSha256: chainHanded.rawSha256,
        ...(chainTaskIdentity ? { taskIdentity: chainTaskIdentity } : {}),
        frozenInputIdentities: chainFrozenInputs.map(({ frozenPath, ...row }) => row),
        materialDirectory: materialDir ?? extraContext.materialDirectory ?? null,
        sourceIntegrity: integrity,
      },
    });
    const call = callCapability({ pack, capability, request, evidenceDir, timeoutMs, timeoutSource });
    // handler 回报的消费摘要由 Core 核对（与 capabilityRun 同一条规则），只抄字段不算核过。
    const stepConsumptionMismatch = consumptionMismatchOf({ handed: chainHanded, call });
    const ownLayer = layerOf(capability);
    // 门禁结论本身无法解析（未知状态名、缺字段…）是协议级失败，不是"这一步没跑"。
    // 让它从 asGate 里抛出来会一路冲出 design chain，--out 里连 design-chain.json 都不落，
    // 使用方拿不到"这次链为什么没有结论"的现场；这里就地降成该步 FAIL，让结论文件照常写出。
    let ownGate = null;
    let gateProtocolFailure = null;
    try {
      ownGate = ownLayer ? packLayerFromCall(call, ownLayer, capability) : null;
    } catch (error) {
      gateProtocolFailure = error;
      ownGate = gate('FAIL', `${ownLayer} 层：Pack 给出的门禁结论无法按协议解析`, {
        reason: `${error instanceof PackFailure ? error.code : 'SCHEMA_INVALID'}：${error.message ?? String(error)}`,
        verifier: packId,
        checkedAt: new Date().toISOString(),
      });
    }
    // Pack 在同一份回答里既说 status=PASS、又给出 FAIL/BLOCKED 的 gate，是自相矛盾的应答：
    // 这一层归不归 Core 核是另一件事，"自己说没过"不能被当成通过（preview 层以前就这样漏掉过 FAIL）。
    const selfFailed = call.status === 'PASS'
      ? Object.entries(call.data?.gates ?? {}).filter(([, entry]) => entry && ['FAIL', 'BLOCKED'].includes(entry.status)).map(([name]) => name)
      : [];
    // 词表外的状态名（`PARTIAL`、`OK`、拼错的 `PASSED`…）不是"这一层没结论"，也不能被当成通过。
    // 归属层不在 Core 门禁表上的能力（如 preview）以前会直接落回信封 PASS——换个状态名就绕过了 FAIL/BLOCKED 清单。
    const wildStatuses = Object.entries(call.data?.gates ?? {})
      .filter(([, entry]) => entry && !GATE_STATUSES.includes(String(entry.status)))
      .map(([name, entry]) => `${name}=${String(entry.status)}`);
    // effectiveStatus：Pack 信封 PASS 但 asGate 核验 FAIL → 降级为 FAIL
    // 链侧同一判据（批 B P1-4）：`layerOf` 不映 preview，所以 capability run 那一半关住了还不算——
    // 链上 preview 交回 PASS 却没有 runtime 层结论时，这一步不能算通过（否则五步全 exit 0 照样读成"界面能跑"）。
    const previewWithoutRuntimeKey = previewWithoutRuntimeVerdict({ capability, call });
    if (previewWithoutRuntimeKey) gateWarnings.push({ code: 'PREVIEW_NOT_BROWSER_DRIVEN', message: `${packId} 的 preview 以 PASS 返回，但应答里没有 runtime 层结论：本次预览没有可采信的浏览器验收，"入口文件能打开"不等于界面能跑` });
    // 链侧不再另写一套"这一层过没过"的判据（批 B 复审 P1 的根因就是那一套只测了"runtime 键在不在"）：
    // preview 的归属层已由 `layerOf` 归到 runtime，与 validate／generate 共用 `packLayerFromCall`＋`asGate`，
    // 于是"键不在／NOT_RUN／UNSUPPORTED／没有证据的空壳 PASS"四形都由同一台机器降级，不存在两处条件各改各的。
    const effectiveStatus = stepConsumptionMismatch || wildStatuses.length || selfFailed.length ? 'FAIL' : ownGate
      ? (call.status === 'PASS' && ownGate.status !== 'PASS' ? ownGate.status : call.status)
      : call.status;
    const row = {
      capability,
      exit: call.exitCode,
      status: effectiveStatus,
      callStatus: call.status, // 保留信封层面原始状态，供审查者看到"信封过了但 gate 没过"
      code: call.code ?? null,
      message: call.message ?? null,
      ...(selfFailed.length ? { selfContradictoryGates: selfFailed, message: `${capability} 信封 PASS，但自己给出的 gate 是 FAIL/BLOCKED：${selfFailed.join(',')}` } : {}),
      ...(wildStatuses.length ? { protocolFailure: { code: 'GATE_STATUS_UNKNOWN', message: `${capability} 给出的门禁状态不在协议词表里：${wildStatuses.join('，')}；未知状态名不等于通过` } } : {}),
      ...(previewWithoutRuntimeKey ? { refusal: { code: 'PREVIEW_NOT_BROWSER_DRIVEN', message: 'preview 信封 PASS，但应答里没有 runtime 层结论：这一层的结论不能由链替它推断' } } : {}),
      ...(gateProtocolFailure ? { protocolFailure: { code: gateProtocolFailure instanceof PackFailure ? gateProtocolFailure.code : 'SCHEMA_INVALID', message: String(gateProtocolFailure.message ?? gateProtocolFailure) } } : {}),
      // 回报不符单独一格：这一步是真跑过的（exit／data 原样在行里），拒因是"核不回来"，不是"没跑"。
      ...(stepConsumptionMismatch ? { consumptionRefusal: { code: stepConsumptionMismatch.code, message: stepConsumptionMismatch.message } } : {}),
      ...(ownGate ? { gate: { layer: ownLayer, status: ownGate.status, reason: ownGate.reason ?? null, scope: ownGate.scope ?? null } } : {}),
      // Pack 的顶层警告要出现在链结论里：适配器身份这类声明如果只躺在证据文件里，
      // 读结论的人会把一次受限装配当成无限制的生产生成。
      warnings: call.warnings ?? [],
      data: call.data ?? null,
    };
    results.push(row);
    return { call, row, gate: ownGate, effectiveStatus };
  };

  // ── 1. catalog（总是先跑，无门控） ──
  const catalog = run('catalog');
  if (catalog.effectiveStatus !== 'PASS') {
    const reason = catalog.gate?.status === 'FAIL' && catalog.gate?.reason
      ? `Gate 降级：${catalog.gate.reason}`
      : catalog.call.message ?? catalog.call.code ?? catalog.row.message ?? catalog.row.code ?? 'catalog 未通过';
    const conclusion = { runId, packId, packVersion: pack.manifest.version, kind: 'CATALOG_FAILED', blocking: [`catalog ${catalog.effectiveStatus}: ${reason}`], steps: results, gateWarnings, ...modeEvidenceFields(), sourceIntegrity: integrity ? { quoteAudit: integrity.quoteAudit, quotesVerified: integrity.quotesVerified, quotesTotal: integrity.quotesTotal } : null };
    fs.writeFileSync(path.join(out, 'design-chain.json'), JSON.stringify(conclusion, null, 2) + '\n');
    return result(false, `链中止：catalog ${catalog.effectiveStatus}（不是 PASS）：${reason}`, conclusion);
  }

  // ── 2. adapt（硬门控：失败阻止后续所有 stage） ──
  // 各阶段不再各自透传原 `--adapt-input` 路径：冻结副本由 run() 统一交出，四阶段共用同一份身份。
  const adapt = run('adapt');
  if (adapt.effectiveStatus !== 'PASS') {
    const reason = adapt.effectiveStatus === 'UNSUPPORTED'
      ? `Pack 未声明 adapt——无法进入设计流程（Pack capabilities: ${declared.join(',')}）`
      : adapt.gate?.status === 'FAIL' && adapt.gate?.reason
        ? `Gate 降级：${adapt.gate.reason}`
        : adapt.call.message ?? adapt.call.code ?? adapt.row.message ?? adapt.row.code ?? 'adapt 未通过';
    const conclusion = { runId, packId, packVersion: pack.manifest.version, kind: 'ADAPT_BLOCKED', blocking: [`adapt ${adapt.effectiveStatus}: ${reason}`], steps: results, gateWarnings, ...modeEvidenceFields(), sourceIntegrity: integrity ? { quoteAudit: integrity.quoteAudit, quotesVerified: integrity.quotesVerified, quotesTotal: integrity.quotesTotal } : null };
    fs.writeFileSync(path.join(out, 'design-chain.json'), JSON.stringify(conclusion, null, 2) + '\n');
    return result(false, `adapt 硬失败，generate/validate/preview 未执行：${reason}`, conclusion);
  }

  // ── 3. generate（可选，门控 + UNSUPPORTED vs FAIL 分离） ──
  const hasGenerate = declared.includes('generate');
  let generate = null;
  let generateFailed = false; // true = 真的跑了 generate 但 effectiveStatus !== PASS 且 !== UNSUPPORTED
  let generateUnsupported = false;
  // 一个 Pack 可以同时服务只出知识的链与出交付的生产链。声明了 generate 不等于这次要生产交付——
  // 计划没点名、也没 --require-generate 时跳过它才是按请求办事；把"声明"当成"授权生产"，
  // 会让一条知识链被迫跑它从没要过的生产线，还要为跑出来的东西负责。
  const generateRequested = requested.includes('generate') || requireGenerate;
  if (!hasGenerate && requireGenerate) {
    const row = { capability: 'generate', exit: null, status: 'UNSUPPORTED', callStatus: null, code: 'UNSUPPORTED', message: `显式 --require-generate 但 Pack ${packId} 未声明 generate capability（已声明: ${declared.join(',')}）` };
    results.push(row);
    generateUnsupported = true;
  } else if (!hasGenerate) {
    const skipped = { capability: 'generate', exit: null, status: 'SKIPPED', callStatus: null, code: null, message: `Pack ${packId} 未声明 generate capability，知识链不生产交付` };
    results.push(skipped);
  } else if (!generateRequested) {
    const skipped = { capability: 'generate', exit: null, status: 'SKIPPED', callStatus: null, code: null, message: `Pack ${packId} 声明了 generate，但计划 routing.requestedCapabilities 未请求它（也未 --require-generate），本次不生产交付` };
    results.push(skipped);
  } else {
    const g = run('generate');
    generate = g;
    if (g.effectiveStatus === 'UNSUPPORTED') generateUnsupported = true;
    else if (g.effectiveStatus !== 'PASS') generateFailed = true;
  }
  // generate 真 UNSUPPORTED 且硬请求 → 提前 return（后续阶段不执行，因为 Pack 明确回答不支持）
  if (generateUnsupported && requireGenerate) {
    const genRow = results.find(r => r.capability === 'generate');
    const conclusion = {
      runId, packId, packVersion: pack.manifest.version,
      kind: 'GENERATE_UNSUPPORTED',
      blocking: [genRow?.message ?? `generate UNSUPPORTED：Pack ${packId} 未声明 generate`],
      ...modeEvidenceFields(),
      steps: results, gateWarnings,
      sourceIntegrity: integrity ? { quoteAudit: integrity.quoteAudit, quotesVerified: integrity.quotesVerified, quotesTotal: integrity.quotesTotal } : null,
    };
    fs.writeFileSync(path.join(out, 'design-chain.json'), JSON.stringify(conclusion, null, 2) + '\n');
    return result(false, `generate UNSUPPORTED（显式请求生产），后续 validate/preview 不执行：${genRow?.message ?? ''}`, conclusion);
  }
  // generate 真失败（跑了但 effectiveStatus !== PASS 且 !== UNSUPPORTED）→ 不继续依赖其生成产物的 validate
  // 但 preview 不依赖 generate 产物，仍可执行（用于知识链的预览能力验收）
  const skipValidateDueToGenerateFail = generateFailed;

  // ── 4. validate（生产交付必需：Pack 声明 OR 计划请求 OR generate 真 PASS OR --require-generate） ──
  // validate 在以下任何一种情况下必须存在：
  //   (a) Pack 声明了 validate
  //   (b) design-plan routing.requestedCapabilities 点名了 validate
  //   (c) generate 真 PASS（有交付产物需要核验）
  //   (d) --require-generate 显式请求生产
  // 任何一种触发 → validateNeeded=true，否则 validate 可以完全跳过（纯知识链且无生产路径）。
  const validateNeeded = declared.includes('validate')
    || requested.includes('validate')
    || (generate && generate.effectiveStatus === 'PASS')
    || requireGenerate;
  let validate = null;
  if (validateNeeded) {
    if (skipValidateDueToGenerateFail) {
      // generate 真失败 → 没有可信 delivery，validate 跑了也白跑。写入 BLOCKED step 说明原因。
      const genRow = generate?.row;
      const reason = genRow?.gate?.reason ?? genRow?.message ?? genRow?.code ?? 'generate 硬失败，无可信交付可验';
      const row = { capability: 'validate', exit: null, status: 'BLOCKED', callStatus: null, code: 'GENERATE_FAILED', message: `generate ${genRow?.effectiveStatus ?? 'FAIL'}，validate 未执行：${reason}` };
      results.push(row);
      validate = { effectiveStatus: 'BLOCKED', row, call: null };
    } else if (declared.includes('validate')) {
      const delivery = generate?.call?.data?.delivery ?? null;
      // expected 值只能来自 Core 自己收到的那一次 generate 应答（runner 已把信封 inputSha256 与本次请求
      // 摘要交叉核对过）。让 Pack 从被核对象里自抄期望值等于没核——交付里的清单是可以被改写的。
      const expectedManifestSha256 = generate?.call?.data?.manifestSha256 ?? null;
      // 出身锚由 Core 自己的运行身份算出（generate 这一步的 runId 就是 `${runId}-generate`），
      // 不是从清单里抄的——抄回来的等式恒真。评审 A 第 8 轮 P1：单条复验里换成另一条形状良好的
      // runId 没人拦，链上这一格必须由 Core 钉住。
      const expectedGenerateRunId = generate ? `${runId}-generate` : null;
      const v = run('validate', generate ? { delivery, expectedManifestSha256, expectedGenerateRunId } : { expectedManifestSha256 });
      validate = v;
    } else {
      // validateNeeded=true 但 Pack 不声明 → synthetic UNSUPPORTED
      // 触发 validateNeeded 的原因可能是：计划请求 / generate 真 PASS / --require-generate
      const reasons = [];
      if (requested.includes('validate')) reasons.push('计划 routing.requestedCapabilities 明确请求');
      if (generate && generate.effectiveStatus === 'PASS') reasons.push('generate 已 PASS 有交付物需核验');
      if (requireGenerate) reasons.push('--require-generate 显式请求生产交付验证');
      const row = { capability: 'validate', exit: null, status: 'UNSUPPORTED', callStatus: null, code: 'UNSUPPORTED', message: `Pack ${packId} 未声明 validate capability（已声明: ${declared.join(',')}），但 validate 必需：${reasons.join('；')}` };
      results.push(row);
      validate = { effectiveStatus: 'UNSUPPORTED', row, call: null };
    }
  }

  // ── 5. preview（Pack 声明 OR 计划请求都需要） ──
  // preview 依赖 generate 交付物展示（如果 preview 本身需要）。generate 真失败 → 已需 preview 时 BLOCKED。
  // 不普遍强制 preview——§20.3 draft 未把 preview 作为生产交付的必需条件。
  const skipPreviewDueToGenerateFail = generateFailed;
  const previewNeeded = declared.includes('preview') || requested.includes('preview');
  let preview = null;
  if (previewNeeded) {
    if (skipPreviewDueToGenerateFail) {
      const genRow = generate?.row;
      const reason = genRow?.gate?.reason ?? genRow?.message ?? genRow?.code ?? 'generate 硬失败，无可信交付可预览';
      const row = { capability: 'preview', exit: null, status: 'BLOCKED', callStatus: null, code: 'GENERATE_FAILED', message: `generate ${genRow?.effectiveStatus ?? 'FAIL'}，preview 未执行：${reason}` };
      results.push(row);
      preview = { effectiveStatus: 'BLOCKED', row, call: null };
    } else if (declared.includes('preview')) {
      const delivery = generate?.call?.data?.delivery ?? null;
      const p = run('preview', {
        materialDirectory: materialDir,
        // 预览也必须钉住"本次 generate 的那份清单"：没有 expected 值时 Pack 只能相信盘上的清单，
        // 而清单与它核的字节同源——改写过的一版会自洽。
        ...(generate ? { expectedManifestSha256: generate.call?.data?.manifestSha256 ?? null, expectedGenerateRunId: `${runId}-generate` } : {}),
        ...(generate && delivery ? { delivery } : {}),
      });
      preview = p;
    } else {
      const pvReasons = [];
      if (requested.includes('preview')) pvReasons.push('计划 routing.requestedCapabilities 明确请求');
      if (generate && generate.effectiveStatus === 'PASS') pvReasons.push('generate 已 PASS 有交付物需预览');
      if (requireGenerate) pvReasons.push('--require-generate 显式请求生产交付预览');
      const row = { capability: 'preview', exit: null, status: 'UNSUPPORTED', callStatus: null, code: 'UNSUPPORTED', message: `Pack ${packId} 未声明 preview capability（已声明: ${declared.join(',')}），但 preview 必需：${pvReasons.join('；')}` };
      results.push(row);
      preview = { effectiveStatus: 'UNSUPPORTED', row, call: null };
    }
  }

  // ── 总结论 ──
  // kind 推导：PRODUCTION_DELIVERY 需要 generate PASS（gate）AND validate PASS（gate）。
  // generate FAIL 或 validate 非 PASS → KNOWLEDGE_PREVIEW（不是 GENERATE_UNSUPPORTED，除非 UNSUPPORTED + hardRequested）。
  const generationGatePassed = generate && generate.effectiveStatus === 'PASS';
  const validatePassed = validateNeeded && validate?.effectiveStatus === 'PASS';
  const kind = (generationGatePassed && validatePassed) ? 'PRODUCTION_DELIVERY' : 'KNOWLEDGE_PREVIEW';
  const blocking = [];
  if (generateFailed) {
    const gReason = generate.gate?.reason ?? generate.call?.message ?? generate.call?.code ?? '';
    blocking.push(`generate ${generate.effectiveStatus}（gate=${generate.gate?.status ?? generate.effectiveStatus}）：${gReason || '硬失败'}`);
  }
  if (generateUnsupported && !requireGenerate) {
    // generate UNSUPPORTED 但未硬请求 → 知识模式继续，但记录
    blocking.push(`generate UNSUPPORTED（Pack 未声明）`);
  }
  if (validateNeeded && validate?.effectiveStatus !== 'PASS') {
    const reason = validate?.gate?.reason ?? validate?.row?.message ?? validate?.call?.message ?? validate?.call?.code ?? '';
    blocking.push(`validate ${validate?.effectiveStatus ?? 'UNSUPPORTED'}：${reason}`);
  }
  if (previewNeeded && preview?.effectiveStatus !== 'PASS') {
    const reason = preview?.row?.message ?? preview?.call?.message ?? preview?.call?.code ?? '';
    blocking.push(`preview ${preview?.effectiveStatus ?? 'UNSUPPORTED'}：${reason}`);
  }

  const conclusion = {
    runId,
    packId,
    packVersion: pack.manifest.version,
    packContentDigest: pack.contentDigest,
    adapterId: verifiedPlan?.routing?.adapterId ?? null,
    // 适配器身份只躺在各步的 warnings 里时，读结论的人会把它当成一次普通交付：聚到顶层。
    // 顶层按 `code+message` 去重（评审 B 第 10 轮 P2-2：一次诚实链实测 18 条／唯一 10 条，
    // KIT_DOM_ADAPTER 那四句各 3 次＝同一句话重复计数成假多）；各步自己的数组原样保留在 steps 里。
    warnings: [...new Map(results.flatMap(row => row.warnings ?? []).map(w => [`${w.code}\u0000${w.message}`, w])).values()],
    ...modeEvidenceFields(),
    kind,
    declaredCapabilities: declared,
    requestedCapabilities: requested,
    blocking,
    steps: results,
    delivery: generate?.call?.data?.delivery ?? null,
    manifestSha256: generate?.call?.data?.manifestSha256 ?? null,
    gateWarnings,
    sourceIntegrity: integrity ? { quoteAudit: integrity.quoteAudit, quotesVerified: integrity.quotesVerified, quotesTotal: integrity.quotesTotal } : null,
  };
  fs.writeFileSync(path.join(out, 'design-chain.json'), JSON.stringify(conclusion, null, 2) + '\n');

  if (blocking.length) return result(false, `链结束但有阻塞：${blocking.join('；')}`, conclusion);
  // 不带 --json 时人只看到这一行：适配器身份必须出现在这里，否则"静态装配的 DOM 交付"读起来像一次普通交付。
  const adapterNote = conclusion.adapterId ? `（适配器 ${conclusion.adapterId}）` : '';
  return result(true, `${packId} ${kind}${adapterNote}：catalog→adapt${generate ? '→generate' : ''}${validateNeeded ? '→validate' : ''}${previewNeeded ? '→preview' : ''} 全部 PASS　证据 ${path.join(out, 'design-chain.json')}`, conclusion);
}

// CLI 处理函数：只把 argv 那一份访问器交给同一个实现，自身不含任何五步逻辑
// （不复制五步实现、不新增第二条流程）。命令表登记的仍是它，所以 CLI 与进程内调用方跑的是同一份代码。
function designChain() { return runDesignChain(CLI_CHAIN_ENV); }

// 这张表是这条 CLI 的唯一真源：一条命令的处理函数与它的参数白名单**同条目**，所以
// "给命令加了处理函数却忘了登记白名单"这一形在结构上表示不出来。此前它们是两张平行表
// （`dispatch` 与 `COMMAND_OPTIONS`），取数处写的是 `if (allowed)`——查不到就整条命令不核，
// 那条命令立刻回到本批要关的原形：表外参数被静默收下、以 exit 0 收场，且没有任何判据会红。
// 8.5：三条读取命令。处理函数、参数白名单与 help 都来自 runner-protocol 那一份登记，
// 并且取数全部走 packages/core/src/workbench/routes.mjs——CLI 不另建一份状态投影。
const CLI_PACKAGE_ROOT = path.dirname(fileURLToPath(import.meta.url));
const CLI_REPO_ROOT = path.resolve(CLI_PACKAGE_ROOT, '..', '..');

// CLI 的参数值都在 flags 这一份里（同一处解析），读命令不另建第二份参数状态。
function readOption(name) { return flags[name]; }

function openRunStoreForRead() {
  const storeFile = absoluteStorePath({ store: readOption('store'), root: CLI_REPO_ROOT });
  if (!fs.existsSync(storeFile)) throw new PackFailure('SCHEMA_INVALID', `RunStore 文件不存在：${storeFile}`);
  return openStore({ file: storeFile, protectedRoots: [CLI_REPO_ROOT] });
}

function taskInspect() {
  if (!readOption('task')) throw new PackFailure('SCHEMA_INVALID', 'task inspect requires --task');
  const store = openRunStoreForRead();
  try {
    const snapshotSeq = readOption('at-seq') === undefined ? null : Number(readOption('at-seq'));
    const body = dispatchRead(store, { url: `/api/tasks/${encodeURIComponent(readOption('task'))}`, method: 'GET', projectId: readOption('project') ?? 'p1', snapshotSeq: snapshotSeq ?? undefined }).body;
    return { ok: true, data: { ...body, source: 'run-store', readAt: new Date().toISOString() } };
  } finally { store.close(); }
}

function taskHistory() {
  if (!readOption('task')) throw new PackFailure('SCHEMA_INVALID', 'task history requires --task');
  const store = openRunStoreForRead();
  try {
    const response = dispatchRead(store, { url: `/api/tasks/${encodeURIComponent(readOption('task'))}/timeline?afterSeq=${Number(readOption('after-seq') ?? 0)}&pageSize=${Number(readOption('page-size') ?? 50)}${readOption('attempt') === undefined ? '' : '&attempt=' + encodeURIComponent(readOption('attempt'))}`, method: 'GET', projectId: readOption('project') ?? 'p1' });
    return { ok: response.status < 400, data: response.body };
  } finally { store.close(); }
}

function taskArtifacts() {
  const store = openRunStoreForRead();
  try {
    const body = dispatchRead(store, { url: `/api/artifacts/${encodeURIComponent(readOption('artifact'))}`, method: 'GET', projectId: readOption('project') ?? 'p1' }).body;
    return { ok: body.state === 'AVAILABLE', data: { ...body, available: body.state === 'AVAILABLE' } };
  } finally { store.close(); }
}

// ─────────────────────────────────────────────────────────────────────────────
// 7.7 单一验收门禁 CLI：复用既有「受信调用方自有门禁封装」(./src/acceptance/read-gate.mjs)
// 作为唯一门禁实现——不在 CLI 内联第二套身份归属校验，也不另建模块。
//
// 本文件在此仅保留 CLI 侧的两样东西：
//   · safeText：终端控制符安全渲染（输出用，绝不回事件正文／控制字节）；
//   · DIGEST_RE：开库前对 --matrix-digest 做 64-hex 粗校（提前 exit 2，不开库）。
// 归属核验／当前修订／最新事件身份／快照一致性的全部判据由 read-gate 的 ownedAcceptanceGate 给出，
// 受信调用方显式给出完整归属坐标＋预期身份（来自可信源，不从事件自填）。
// ─────────────────────────────────────────────────────────────────────────────
const DIGEST_RE = /^[0-9a-f]{64}$/;

// 终端控制符安全编码：把 C0（0x00–0x1F）、DEL（0x7F）与 C1（0x80–0x9F）统一转义为 \xNN，
// 避免候选/版本/错误 message 中的 ESC、换行等控制字节直接落到 stdout/stderr（终端注入）。
// 可打印字符（含中文等非 ASCII UTF-8）原样保留。
function safeText(value) {
  if (typeof value !== 'string') return String(value ?? '');
  let out = '';
  for (const ch of value) {
    const cp = ch.codePointAt(0);
    if ((cp <= 0x1f) || cp === 0x7f || (cp >= 0x80 && cp <= 0x9f)) {
      out += `\\x${cp.toString(16).padStart(2, '0')}`;
    } else {
      out += ch;
    }
  }
  return out;
}

// 7.7 单一验收门禁读取命令：调用方必须显式给出完整归属坐标＋预期身份（来自可信源，不从事件自填），
// 委托 ownedAcceptanceGate 核验归属／当前修订／最新事件身份，再由其委托既有 acceptanceGate 给门禁事实。
// 解析期（开库前）就核必填与形态：缺项／错形一律 exit 2 且绝不打开 RunStore；不另设 report 命令。
//
// 退出码：gate.verdict=PASS 且非 stale → exit 0；其余（FAIL／BLOCKED／stale／归属不符／身份不符／
// 缺事件／遗留缺身份／快照移动）→ exit 1；解析期缺参／未知参数 → exit 2。
// 非 --json 只给一行安全摘要（stdout）：身份（候选／版本／摘要前缀）／事件 seq／门禁 seq／快照稳定／
// 阻断项数——候选/版本经 safeText 转义，绝不回事件正文、脚本或原始终端控制符；失败原因另走 stderr 具名给出（同样转义）。
function acceptanceGateRead() {
  const storeOpt = readOption('store');
  const project = readOption('project');
  const task = readOption('task');
  const revisionRaw = readOption('revision');
  const attempt = readOption('attempt');
  const candidate = readOption('candidate');
  const matrixVersion = readOption('matrix-version');
  const matrixDigest = readOption('matrix-digest');
  const missing = [];
  if (!storeOpt) missing.push('--store');
  if (!project) missing.push('--project');
  if (!task) missing.push('--task');
  if (revisionRaw === undefined) missing.push('--revision');
  if (!attempt) missing.push('--attempt');
  if (!candidate) missing.push('--candidate');
  if (!matrixVersion) missing.push('--matrix-version');
  if (!matrixDigest) missing.push('--matrix-digest');
  if (missing.length) {
    console.error(`acceptance gate 缺必填参数：${missing.join('、')}（开库前即拒，不打开 RunStore）`);
    process.exit(2);
  }
  const revision = Number(revisionRaw);
  if (!Number.isInteger(revision) || revision < 1) {
    console.error(`acceptance gate 的 --revision 必须是正整数：收到 ${JSON.stringify(revisionRaw)}`);
    process.exit(2);
  }
  // 摘要形态在开库前粗校（交由 ownedAcceptanceGate 严格判定；这里只挡明显非 64-hex 以提前 exit 2，不开库）。
  if (!DIGEST_RE.test(matrixDigest)) {
    console.error(`acceptance gate 的 --matrix-digest 必须是 64 位小写十六进制：收到 ${JSON.stringify(matrixDigest)}`);
    process.exit(2);
  }
  // —— 必填与形态齐备后才打开库（只读） ——
  const store = openRunStoreForRead();
  try {
    const result = ownedAcceptanceGate(store, {
      projectId: project, taskId: task, revision, attemptId: attempt,
      candidateId: candidate, matrixVersion, matrixDigest,
    });
    const gate = result.gate;
    const ok = gate.verdict === 'PASS' && !gate.stale;
    const data = {
      owned: result.owned,
      ownership: result.ownership,
      identity: result.identity,
      eventSeq: result.eventSeq,
      gate: {
        verdict: gate.verdict,
        stale: !!gate.stale,
        seq: gate.seq,
        matrixVersion: gate.matrixVersion ?? null,
        matrixDigest: gate.matrixDigest ?? null,
        counts: gate.counts ?? null,
        blocking: gate.blocking ?? [],
      },
      snapshot: result.snapshot,
      code: ok ? 'ACCEPTANCE_GATE_PASS' : `ACCEPTANCE_GATE_${gate.verdict}`,
    };
    const passCounts = gate.counts ? `（${gate.counts.PASS ?? 0} PASS／${gate.counts.FAIL ?? 0} FAIL／${gate.counts.BLOCKED ?? 0} BLOCKED）` : '';
    const text = ok
      ? `acceptance gate 通过：候选 ${safeText(candidate)} 版本 ${safeText(matrixVersion)} 摘要 ${matrixDigest.slice(0, 12)}… 事件 seq ${result.eventSeq} 门禁 seq ${gate.seq} 快照稳定${passCounts}`
      : `acceptance gate 未通过：${safeText(gate.verdict)}${gate.stale ? '（stale：预期版本与库里最新版本不一致）' : ''} 候选 ${safeText(candidate)} 版本 ${safeText(matrixVersion)} 摘要 ${matrixDigest.slice(0, 12)}… 事件 seq ${result.eventSeq} 门禁 seq ${gate.seq}${gate.blocking?.length ? ` 阻断 ${gate.blocking.length} 项` : ''}`;
    if (!ok) console.error(`acceptance gate 未通过（${data.code}）：${safeText(gate.verdict)}${gate.stale ? ' / stale' : ''}`);
    return { ok, data, text };
  } catch (error) {
    // 硬拒绝（归属不符／身份不符／缺事件／遗留缺身份／快照移动／输入缺项）：fail-closed，exit 1。
    // 改为就地返回失败信封，不抛到外层被统成 SCHEMA_INVALID——保留 OWNED_GATE 具名码。
    if (error instanceof OwnedGateFailure) {
      const data = {
        owned: false,
        ownership: error.details?.actual ? { matches: false, ...error.details } : null,
        identity: null,
        eventSeq: error.details?.seq ?? null,
        gate: null,
        snapshot: null,
        code: error.code,
        reason: safeText(error.message),
        details: error.details ?? null,
      };
      const text = `acceptance gate 拒绝（${error.code}）：身份/归属核验未过，不返回通过`;
      console.error(`acceptance gate 拒绝（${error.code}）：${safeText(error.message)}`);
      return { ok: false, data, text };
    }
    throw error;
  } finally {
    store.close();
  }
}

// 19.1c：task create 最小客户端（R2，与 CLI 缺口报告接口建议一致）。
// CLI 只作已有宿主 workbench 的 HTTP 客户端：主体/授权/写事务全部留宿主校验（dispatchTaskCommand
// 三硬规矩：主体只来自宿主会话、真 TASK_WRITE 经 checkGrant 使用点复验、spec 走 task.v1 全量校验）；
// 本处理器不打开 RunStore、不构造 actor/registry/grant，会话凭据只来自调用方显式给的宿主 session 文件
// （x-workbench-session 原值，32-hex；禁止从摘要推导、禁止命令行/日志泄露 token），
// 只接受明确 loopback 地址，fetch 禁跟随重定向，宿主未启动/凭据缺失或错误即具名失败。
const TASK_COMMAND_SCHEMA = 'yondesign.task-command/v1';
// 只接受严格字面 loopback 地址：IPv4 127/8 字面、IPv6 ::1、字面 localhost。
// 域名（含 127.example.test 这类"127."前缀的普通域名）一律拒——不用字符串前缀放行域名，也不做 DNS 解析（避免外网）。
function isLiteralLoopbackHostname(hostname) {
  if (hostname === 'localhost' || hostname === '::1') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!m) return false;
  const octets = m.slice(1).map(Number);
  if (octets.some(n => n > 255)) return false; // 不是合法 IPv4 字面（如 999.…）
  return octets[0] === 127;                    // 127/8
}
// assertLoopbackWorkbench 的 label 只用于消息里的命令名前缀：create 传 'task create'、lifecycle 命令传各自名字，
// 提取共用不改变任何命令的既有消息文本。
function assertLoopbackWorkbench(raw, label = 'task 写命令') {
  if (typeof raw !== 'string' || !raw) throw new PackFailure('ARGUMENT_INVALID', `${label} 需要 --workbench <http://127.0.0.1:<port>>（仅接受明确 loopback 地址）`);
  let url;
  try { url = new URL(raw); } catch { throw new PackFailure('ARGUMENT_INVALID', `--workbench 不是合法 URL：${safeText(raw)}`); }
  if (url.protocol !== 'http:') throw new PackFailure('ARGUMENT_INVALID', `${label} 只接受 http loopback workbench 地址（会话凭据不外发）`);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (!isLiteralLoopbackHostname(hostname)) {
    throw new PackFailure('ARGUMENT_INVALID', `${label} 只允许明确 loopback workbench 地址，收到 ${safeText(url.hostname)}；不向外部主机发送会话凭据`);
  }
  if (url.username || url.password) throw new PackFailure('ARGUMENT_INVALID', 'workbench 地址不得内嵌用户信息');
  if (url.pathname !== '/' && url.pathname !== '') throw new PackFailure('ARGUMENT_INVALID', `workbench 地址必须是服务根（pathname 须为空或 '/'），收到 ${safeText(url.pathname)}`);
  return url;
}
function readSessionToken(file) {
  if (!fs.existsSync(file)) throw new PackFailure('ARGUMENT_INVALID', `--session 指向的宿主会话文件不存在：${safeText(file)}`);
  let token;
  try { token = fs.readFileSync(file, 'utf8').trim(); }
  catch (error) { throw new PackFailure('ARGUMENT_INVALID', `宿主会话文件不可读：${safeText(error.message ?? String(error)).split('\n')[0]}`); }
  // 只接受协议规定的 x-workbench-session 原值（32-hex）；绝不从摘要推导、也不在消息/日志中复述 token。
  if (!/^[0-9a-f]{32}$/.test(token)) throw new PackFailure('ARGUMENT_INVALID', '宿主会话文件内容不是合法的 x-workbench-session 原值（32-hex）；请使用宿主返回/显式提供的会话凭据文件');
  return token;
}
function readCreateSpec(file) {
  if (!fs.existsSync(file)) throw new PackFailure('ARGUMENT_INVALID', `--spec 指向的 TaskSpec 文件不存在：${safeText(file)}`);
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new PackFailure('SCHEMA_INVALID', `--spec 不是可读 JSON：${safeText(error.message ?? String(error)).split('\n')[0]}`); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new PackFailure('SCHEMA_INVALID', '--spec 必须是 TaskSpec JSON 对象');
  // 结构/合同校验由宿主 dispatchTaskCommand 的 taskSpecOf＋validateContract('task.v1') 全量执行，这里不重写。
  return raw;
}
// ---- 19.1d 共用（create 与 start/resume/cancel 同一份请求/响应实现，不复制漂移）----
// 会话只来自 --session 文件（x-workbench-session 原值）；只接受明确 loopback；fetch 禁跟随重定向；
// 完整响应读取在同一有界超时下；非 200 的错误 code 统一协议形状拒绝/降级＋删当前 token，reason 删 token 再转义。
async function postWorkbenchCommand({ workbenchRaw, sessionFile, body, label }) {
  const base = assertLoopbackWorkbench(workbenchRaw, label);
  const token = readSessionToken(sessionFile);
  const endpoint = new URL('/api/tasks', base);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response;
  let bodyText;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-workbench-session': token },
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: controller.signal,
    });
    // 超时必须覆盖完整响应读取（response.text() 也在同一有界超时下），不能拿到 headers 就 clear。
    bodyText = await response.text();
  } catch (error) {
    const reason = error?.name === 'AbortError' ? '请求或响应读取超时（15s）' : `${error?.cause?.code ?? error?.code ?? 'FETCH_FAILED'}`;
    throw new PackFailure('WORKBENCH_UNREACHABLE', `宿主 workbench 未响应（${reason}）：请确认宿主已启动且 --workbench/--session 正确`);
  } finally {
    clearTimeout(timeout);
  }
  let payload = null;
  try { payload = JSON.parse(bodyText); } catch { payload = null; }
  if (response.status >= 300 && response.status < 400) {
    throw new PackFailure('WORKBENCH_REDIRECT_REFUSED', `宿主返回 ${response.status} 重定向：本客户端不跟随重定向，不把会话凭据转发到别处`);
  }
  if (response.status !== 200) {
    // 错误 code 同样可能被宿主用来回显会话/请求内容：统一当前 session 原值脱敏或协议形状拒绝。
    const rawCode = payload?.code;
    const code = (typeof rawCode === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(rawCode))
      ? rawCode.replaceAll(token, '[REDACTED]')
      : 'WORKBENCH_REFUSED';
    const reason = safeText(String(payload?.reason ?? `宿主返回 ${response.status}`).replaceAll(token, '[REDACTED]'));
    return { ok: false, payload, data: { ok: false, code, reason, status: response.status }, token };
  }
  return { ok: true, payload, token };
}
// 19.1d：start/resume/cancel 协议元（type/outcomeKey/结果状态约束），三命令同一实现，不复制三套。
const LIFECYCLE_COMMANDS = Object.freeze({
  'task start': { type: 'start-task', outcomeKey: 'started', state: 'READY', fromStates: null },
  'task resume': { type: 'resume-task', outcomeKey: 'resumed', state: 'READY', fromStates: null },
  'task cancel': { type: 'cancel-task', outcomeKey: 'cancelled', state: null, fromStates: ['DRAFT', 'WAITING'] },
});
async function taskLifecycleClient(command) {
  const meta = LIFECYCLE_COMMANDS[command];
  const workbenchRaw = flag('workbench');
  const sessionFile = flag('session');
  const taskId = flag('task-id');
  const revisionRaw = flag('revision');
  const grantId = flag('grant-id');
  const idempotencyKey = flag('idempotency-key');
  for (const [name, value] of [['--workbench', workbenchRaw], ['--session', sessionFile], ['--task-id', taskId], ['--revision', revisionRaw], ['--grant-id', grantId], ['--idempotency-key', idempotencyKey]]) {
    if (!value) throw new PackFailure('ARGUMENT_INVALID', `${command} 缺少必填 ${name}`);
  }
  const revision = Number(String(revisionRaw).trim());
  if (!Number.isInteger(revision) || revision < 1) throw new PackFailure('ARGUMENT_INVALID', `${command} 的 --revision 必须是 ≥1 的整数`);
  const body = { schemaVersion: TASK_COMMAND_SCHEMA, type: meta.type, idempotencyKey, grantId, taskId, revision };
  const { ok, payload, data: refuse, token } = await postWorkbenchCommand({ workbenchRaw, sessionFile, body, label: command });
  if (!ok) {
    const text = `${command} 被宿主拒绝（${refuse.code}）：${refuse.reason}`;
    console.error(text);
    return { ok: false, data: refuse, text };
  }
  // 200 仍须有合法 ok 与 command 收据（协议形状），否则不当作成功（不造假成功）。
  const r = payload?.result;
  const invalid = reason => { throw new PackFailure('SCHEMA_INVALID', `宿主返回 200 但响应${reason}；不当作 ${command} 成功`); };
  if (!payload || payload.ok !== true || !r || typeof r !== 'object') invalid('缺少合法 ok 与收据结构');
  if (typeof r.commandId !== 'string' || !/^tcmd-[0-9a-f]{16}$/.test(r.commandId)) invalid('commandId 不是协议收据形状（tcmd-<16hex>）');
  if (typeof r.replayed !== 'boolean') invalid('replayed 不是布尔协议字段');
  if (r.effectState !== 'APPLIED') invalid('effectState 必须是实际 APPLIED（首次与重放均不能把未完成收据报成功）');
  // 成功输出只保留合法协议字段（commandId/replayed/effectState），token 不入任何输出字段。
  const data = { command, ok: true, commandId: r.commandId, replayed: r.replayed, effectState: r.effectState };
  if (!r.replayed) {
    // 首次：真实结果在 payload.result.<outcomeKey>.task，必须核 taskId/revision 绑定且结果状态为协议值；
    // 缺真实 outcome/错绑定/状态不符均具名失败，禁止用参数或默认状态补成功响应。
    const outcome = r[meta.outcomeKey];
    if (!outcome || typeof outcome !== 'object' || !outcome.task || typeof outcome.task !== 'object') invalid(`缺少真实 ${meta.outcomeKey}.task 结果（不得用参数补）`);
    const t = outcome.task;
    if (t.taskId !== taskId || t.revision !== revision) invalid(`${meta.outcomeKey}.task 绑定与本次请求不一致`);
    if (meta.state) {
      if (t.state !== meta.state) invalid(`${meta.outcomeKey}.task.state 不是协议的 ${meta.state} 结果`);
      data.taskId = String(t.taskId).replaceAll(token, '[REDACTED]'); data.revision = t.revision; data.state = t.state;
    } else {
      if (!meta.fromStates.includes(outcome.fromState)) invalid(`${meta.outcomeKey}.fromState 不在协议枚举（${meta.fromStates.join('/')}）`);
      data.taskId = String(t.taskId).replaceAll(token, '[REDACTED]'); data.revision = t.revision; data.fromState = outcome.fromState;
    }
  }
  const resultPart = data.taskId !== undefined
    ? (data.state !== undefined
      ? ` taskId ${safeText(String(data.taskId))} revision ${data.revision} state ${safeText(String(data.state))}`
      : ` taskId ${safeText(String(data.taskId))} revision ${data.revision} fromState ${safeText(String(data.fromState))}`)
    : '';
  const text = `${command} 成功：${r.replayed ? '重放（replayed）' : '首次（APPLIED）'} commandId ${safeText(String(data.commandId))}${resultPart}`;
  return { ok: true, data, text };
}
async function taskCreateClient() {
  const workbenchRaw = flag('workbench');
  const sessionFile = flag('session');
  const specFile = flag('spec');
  const grantId = flag('grant-id');
  const idempotencyKey = flag('idempotency-key');
  for (const [name, value] of [['--workbench', workbenchRaw], ['--session', sessionFile], ['--spec', specFile], ['--grant-id', grantId], ['--idempotency-key', idempotencyKey]]) {
    if (!value) throw new PackFailure('ARGUMENT_INVALID', `task create 缺少必填 ${name}`);
  }
  const base = assertLoopbackWorkbench(workbenchRaw, 'task create');
  const spec = readCreateSpec(specFile);
  const body = {
    schemaVersion: TASK_COMMAND_SCHEMA,
    type: 'create-task',
    idempotencyKey,
    grantId,
    spec,
    expectedRevision: 'ABSENT',
  };
  const { ok, payload, data: refuse, token } = await postWorkbenchCommand({ workbenchRaw, sessionFile, body, label: 'task create' });
  if (!ok) {
    const text = `task create 被宿主拒绝（${refuse.code}）：${refuse.reason}`;
    console.error(text);
    return { ok: false, data: refuse, text };
  }
  // 200 仍须有合法 ok 与 command 收据（协议形状），否则不当作成功（不造假成功）。
  const r = payload?.result;
  const invalid = reason => { throw new PackFailure('SCHEMA_INVALID', `宿主返回 200 但响应${reason}；不当作 task create 成功`); };
  if (!payload || payload.ok !== true || !r || typeof r !== 'object') invalid('缺少合法 ok 与收据结构');
  if (typeof r.commandId !== 'string' || !/^tcmd-[0-9a-f]{16}$/.test(r.commandId)) invalid('commandId 不是协议收据形状（tcmd-<16hex>）');
  if (typeof r.replayed !== 'boolean') invalid('replayed 不是布尔协议字段');
  if (r.effectState !== 'APPLIED') invalid('effectState 必须是实际 APPLIED（首次与重放均不能把未完成收据报成功）');
  // 成功输出只保留合法协议字段（commandId/replayed/effectState），token 不入任何输出字段。
  const data = { command: 'task create', ok: true, commandId: r.commandId, replayed: r.replayed, effectState: r.effectState };
  if (!r.replayed) {
    // 首次 create：真实任务在 payload.result.created.task，必须核绑定且 effectState 为实际 APPLIED；
    // 缺真实 created/错绑定/非 APPLIED 均具名失败，禁止用 spec 或默认 DRAFT 补成功响应。
    if (!r.created || typeof r.created !== 'object' || !r.created.task || typeof r.created.task !== 'object') invalid('缺少真实 created.task 任务结果（不得用 spec/DRAFT 补）');
    const t = r.created.task;
    if (t.projectId !== spec.projectId || t.taskId !== spec.taskId || t.revision !== spec.revision) {
      invalid('created.task 绑定与本次请求不一致');
    }
    if (t.state !== 'DRAFT') invalid('created.task.state 不是创建命令的 DRAFT 结果');
    data.taskId = String(t.taskId).replaceAll(token, '[REDACTED]'); data.revision = t.revision; data.state = t.state;
  }
  const createdPart = data.taskId !== undefined
    ? ` taskId ${safeText(String(data.taskId))} revision ${data.revision} state ${safeText(String(data.state))}`
    : '';
  const text = `task create 成功：${r.replayed ? '重放（replayed）' : '首次（APPLIED）'} commandId ${safeText(String(data.commandId))}${createdPart}`;
  return { ok: true, data, text };
}

// ---- 19.4 task watch：真实 CLI 消费入口（LG-CLI-WATCH-0035）----
// 走主树 TaskEventsClient 订阅真实事件流；loopback/session 校验直接复用上文写命令的同一份实现。
// 输出＝有类型的 JSON 行（NDJSON，一行一对象）：task-event（真事件帧）／snapshot-rebuild（410 重建的
// 真实完整快照，供调用方重建视图）／watch-summary（最终观察摘要）。载荷只作数据随行——不渲染、不解析执行；
// session 凭据不进任何输出字段，也不进 stderr。续传只认显式 --after-seq（上一轮 watch-summary 回带 lastSeq），
// 本命令不写游标文件、不另造状态库。到达 --duration-ms 只报告"观察结束"，不报告业务完成。
const WATCH_DURATION_DEFAULT_MS = 15000;
const WATCH_DURATION_MIN_MS = 500;
const WATCH_DURATION_MAX_MS = 120000; // 有界观察窗：watch 必须自终止，不做常驻监听器。
const WATCH_RECONNECT_MAX = 5; // 0425（LG-SSE-BOUNDED-RECONNECT）：--reconnect-limit 小范围上限；默认 0＝不自动重连，原行为逐字保持。

// 结局具名口径：ok 的观察结束 vs 具名失败。未建立流／协议／授权类一律非零，且在 stderr 给出唯一具名码。
const WATCH_OUTCOMES = {
  timeout: { ok: true, observation: 'observation-window-elapsed' },
  closed: { ok: true, observation: 'closed' },
  until: { ok: true, observation: 'watch-budget-reached' },
  'server-ended': { ok: true, observation: 'server-ended-stream' },
  'reconnect-budget-exhausted': { ok: false, failure: 'TASK_WATCH_RECONNECT_BUDGET_EXHAUSTED' }, // 0425：预算耗尽＝具名非成功（不是"流自己好好结束了"）
  'server-error': { ok: false, failure: 'TASK_WATCH_SERVER_REJECTED' },
  'stream-error': { ok: false, failure: 'TASK_WATCH_STREAM_ERROR' },
  'protocol-mismatch': { ok: false, failure: 'TASK_WATCH_PROTOCOL_MISMATCH' },
  'identity-mismatch': { ok: false, failure: 'TASK_WATCH_IDENTITY_MISMATCH' },
  'handler-failed': { ok: false, failure: 'TASK_WATCH_OUTPUT_HANDLER_FAILED' },
  'unexpected-content-type': { ok: false, failure: 'TASK_WATCH_UNEXPECTED_CONTENT_TYPE' },
  'client-error': { ok: false, failure: 'TASK_WATCH_STREAM_NOT_ESTABLISHED' },
};

// 0140 追加纪律（先证据后最小修，红证 output/red-probe-0140.json）：
// · 行写必须**等待写入完成**（write 回调＋缓冲高位时等 drain），慢读者不能提前确认；未成功输出的帧不推进 lastSeq
//   ——写失败经 onEvent/onRebuilt 的 throw 走客户端既有 handler-failed：停在该帧、关自己的流，调用方用 lastSeq 续传。
// · 异步 EPIPE 不靠同步 throw 保证（红证＝崩溃栈裸奔 stderr）：stdout 'error' 有接受者，具名失败、进程干净退出。
// · 输出统一脱敏（红证＝事件/快照两面把测试 token 全文反射进 stdout）：任何字符串值命中本机会话凭据即替换，
//   JSON 结构与事件身份（seq/kind/id）原样保留；error 面当前服务端不回显凭据，防御性同样覆盖并留回归护栏。
const WATCH_OUTPUT_REDACTED = '[REDACTED-SESSION]';
async function taskWatch() {
  const label = 'task watch';
  for (const [name, value] of [['--workbench', readOption('workbench')], ['--session', readOption('session')],
    ['--project', readOption('project')], ['--task-id', readOption('task-id')]]) {
    if (!value) throw new PackFailure('ARGUMENT_INVALID', `${label} 缺少必填 ${name}`);
  }
  const afterSeqRaw = readOption('after-seq');
  const afterSeq = afterSeqRaw === undefined ? 0 : Number(afterSeqRaw);
  if (!Number.isInteger(afterSeq) || afterSeq < 0) throw new PackFailure('ARGUMENT_INVALID', `${label} 的 --after-seq 必须是 ≥0 的整数`);
  const durationRaw = readOption('duration-ms');
  const durationMs = durationRaw === undefined ? WATCH_DURATION_DEFAULT_MS : Number(durationRaw);
  if (!Number.isInteger(durationMs) || durationMs < WATCH_DURATION_MIN_MS || durationMs > WATCH_DURATION_MAX_MS) {
    throw new PackFailure('ARGUMENT_INVALID', `${label} 的 --duration-ms 必须是 ${WATCH_DURATION_MIN_MS}～${WATCH_DURATION_MAX_MS} 的整数（有界观察窗，watch 不自终止就会变常驻监听器）`);
  }
  // 0425（LG-SSE-BOUNDED-RECONNECT）：显式有界断流重连。缺省 0＝传输断流不自动重连（原行为逐字保留）；
  // 重连只按已确认 lastSeq 续读流、共用 --duration-ms 总时限，授权/协议/身份/handler 错不在此列，也不重发任何写命令。
  const reconnectRaw = readOption('reconnect-limit');
  const reconnectLimit = reconnectRaw === undefined ? 0 : Number(reconnectRaw);
  if (!Number.isInteger(reconnectLimit) || reconnectLimit < 0 || reconnectLimit > WATCH_RECONNECT_MAX) {
    throw new PackFailure('ARGUMENT_INVALID', `${label} 的 --reconnect-limit 必须是 0～${WATCH_RECONNECT_MAX} 的整数（小范围有界；0＝不自动重连，保持原行为）`);
  }
  const base = assertLoopbackWorkbench(readOption('workbench'), label);
  const sessionId = readSessionToken(readOption('session')); // 凭据只进请求头，绝不进输出。
  const projectId = readOption('project');
  const taskId = readOption('task-id');
  const client = new TaskEventsClient({ base: base.origin, projectId, taskId, sessionId });

  // 统一脱敏：字符串值与**对象键名**命中本机会话凭据即替换；JSON 结构与事件身份（seq/kind/id）不动。
  const redact = value => {
    if (typeof value === 'string') return value.includes(sessionId) ? value.split(sessionId).join(WATCH_OUTPUT_REDACTED) : value;
    if (Array.isArray(value)) return value.map(redact);
    // 键名与值同权：JSON 键里嵌着会话凭据时按键名替换（两键同命中则合并覆盖，仍是合法 JSON）。
    if (value && typeof value === 'object') { const copy = {}; for (const [key, inner] of Object.entries(value)) copy[key.includes(sessionId) ? WATCH_OUTPUT_REDACTED : key] = redact(inner); return copy; }
    return value;
  };
  const out = process.stdout;
  // 写确认上限：断管读者的确认可能永远不来（内核缓冲收下就不再反馈），不能让消费吊满整个观察窗——
  // 吊过上限即按"未成功输出"具名失败（红证 R1：旧形吊到 9s 窗满、结局还是假 timeout）。
  const WATCH_WRITE_DEADLINE_MS = 3500;
  let outputFailure = null; // stdout 断管/写不进去：对端最后真正收到的行才是最后确认行。
  let settleOutput; // 断管广播：error 事件不落到 write 回调的路径上，挂起中的 line() 同样解为"未成功"。
  const outputSettled = new Promise(resolve => { settleOutput = resolve; });
  const outputAbort = new AbortController(); // SIGINT 等终止路径：挂起中的写等待即刻取消，不被拖满写确认上限。
  const markOutputFailure = code => { outputFailure ??= { code }; settleOutput(false); client.close(); }; // 崩溃/吊死变具名失败，只关自己的流。
  out.on('error', error => markOutputFailure(error?.code ?? 'STDOUT_ERROR'));
  // 一行一个 JSON 对象，并**等待该行写入完成**才继续。Node 真实语义（独立实证 output-order-probe）：
  // 背压行（write 返回 false）的 afterWrite 次序是 底层完成→drain→write 回调，drain 恒在回调之前；
  // 在回调内才注册 drain 必错过事件、把已写出的正常行误拖到 3500ms 上限（0154 红）。
  // 修法＝先订阅、后下笔，回调与 drain 两条件合判；任一路径收尾都撤监听，不留挂账。
  // 未成功输出的帧不推进确认：onEvent/onRebuilt 里的 throw 走客户端既有 handler-failed——停在当前帧、
  // 中止自己的流、lastSeq 仍指向上一成功行，调用方凭显式 --after-seq 从那里续（服务端真库里缺口还在）。
  const line = (row, { bypassAbort = false } = {}) => new Promise(resolve => {
    if (outputFailure) return resolve(false);
    if (!bypassAbort && outputAbort.signal.aborted) return resolve(false);
    let payload;
    try { payload = `${JSON.stringify(redact(row))}\n`; }
    catch { markOutputFailure('OUTPUT_ENCODE_FAILED'); return resolve(false); }
    let done = false;
    let callbackDone = false;
    let returned = null; // 回调异步语义下的保守初值：万一同步触发也不会拿未赋值的返回值判 drain。
    let drained = false;
    const hanging = setTimeout(() => markOutputFailure('WRITE_UNCONFIRMED_TIMEOUT'), WATCH_WRITE_DEADLINE_MS);
    const finish = ok => {
      if (done) return;
      done = true;
      clearTimeout(hanging);
      out.removeListener('drain', onDrain);
      outputAbort.signal.removeEventListener('abort', onAbort);
      resolve(ok);
    };
    const onDrain = () => { drained = true; if (callbackDone && returned === false) finish(true); }; // 两条件齐了才判"这行交代完"
    const onAbort = () => finish(false); // SIGINT/终止即刻放行；不是输出失败，结局由 interrupted 如实表达。
    outputSettled.then(finish); // 断管广播到达时，挂起行即刻判"未成功"
    if (!bypassAbort) outputAbort.signal.addEventListener('abort', onAbort, { once: true });
    out.on('drain', onDrain); // 先订阅再写：背压行的 drain 早于回调也不会错过。
    returned = out.write(payload, error => {
      callbackDone = true;
      if (error) { markOutputFailure(error.code ?? 'WRITE_FAILED'); finish(false); }
      else if (returned !== false || drained) finish(true); // 无背压，或 drain 已先到：字节已交代。
      // 有背压且 drain 未来：等 onDrain 合判回调（Node22 次序下 drain 先于回调，这里通常已满足）。
    });
  });
  let interrupted = false; // 只有真实 SIGINT 才把 closed 报成 interrupted，别的来源不粉饰。
  const onSigint = () => { interrupted = true; outputAbort.abort(); client.close(); }; // Ctrl-C：放行挂起写等待＋只关自己的流（client.close → abort 本轮 → 服务端按 owner 清理）。
  process.on('SIGINT', onSigint);
  try {
    const summary = await client.open({
      afterSeq,
      timeoutMs: durationMs, // 观察时限即客户端总 deadline（含重建轮）。
      reconnectLimit, // 0425：显式有界重连（0＝原行为）；重连轮同在这一条 deadline 内。
      onEvent: async event => { if (!await line({ type: 'task-event', seq: event.seq, kind: event.kind, frame: event.frame })) throw new Error('TASK_WATCH_OUTPUT_CLOSED'); },
      onRebuilt: async receipt => { if (!await line({ type: 'snapshot-rebuild', at: receipt.at, rejectedCursor: receipt.rejectedCursor, snapshotSeq: receipt.snapshotSeq, headSeq: receipt.headSeq, taskState: receipt.taskState, snapshot: receipt.snapshot })) throw new Error('TASK_WATCH_OUTPUT_CLOSED'); },
    });
    // stdout 断管是 CLI 自己的失败源头：handler-failed 的表象下真因是输出断，具名输出 CLOSED 而不是转述成事件问题。
    const outcome = outputFailure ? { ok: false, failure: 'TASK_WATCH_OUTPUT_CLOSED' } : (WATCH_OUTCOMES[summary.endedBy] ?? { ok: false, failure: 'TASK_WATCH_UNKNOWN_OUTCOME' });
    const observation = outcome.ok ? (summary.endedBy === 'closed' && interrupted ? 'interrupted' : outcome.observation) : null;
    const row = {
      type: 'watch-summary',
      ok: outcome.ok,
      task: { projectId, taskId },
      endedBy: summary.endedBy,
      ...(outcome.ok ? { observation } : { failure: outcome.failure }),
      received: summary.received,
      openDuplicates: summary.openDuplicates,
      duplicates: client.duplicates,
      rebuilds: summary.rebuilds ?? 0,
      reconnects: summary.reconnects ?? 0, // 0425：本轮实际发生的有界重连次数（默认 0 恒为 0）
      cursors: summary.cursors,
      lastSeq: summary.lastSeq, // 下一轮显式 --after-seq 的续传基准（CLI 不写文件，由调用方自持）。
      ...(outputFailure ? { outputFailure } : {}),
    };
    const wrote = await line(row, { bypassAbort: true }); // 收口摘要行是 interrupted 结论的载体：SIGINT 的写取消不解禁它（断管等真失败仍短路）
    if (outcome.ok && wrote) return { ok: true, data: row };
    // 成功的摘要若没写出去也不算交代完（对端没看到任何结果）；断管在摘要写出那一刻才暴露的，
    // 失败名以 outputFailure 现值为准——不能拿行计算时的旧快照报出 undefined/假结局。
    const failureName = outputFailure ? 'TASK_WATCH_OUTPUT_CLOSED' : (outcome.failure ?? 'TASK_WATCH_UNKNOWN_OUTCOME');
    console.error(`${failureName}: ${safeText(JSON.stringify(redact(summary.error ?? { endedBy: summary.endedBy })))}${wrote ? '' : '（stdout 断管：摘要行未写出，结果只在 stderr 这一行交代）'}`);
    return { ok: false, data: failureName === outcome.failure ? row : null };
  } finally {
    process.removeListener('SIGINT', onSigint);
  }
}

// 处理器按**处理器名**索引，不按命令名再抄一份：命令名的字面量只许存在于 READ_COMMANDS 那一处，
// 否则就回到了"两张平行表"的原形——给登记加了命令却忘了配处理函数时，条目照样存在，run 却是空的。
const READ_COMMAND_HANDLERS = { taskInspect, taskHistory, taskArtifacts };
const READ_COMMAND_ENTRIES = Object.fromEntries(READ_COMMANDS.map(row => {
  const run = READ_COMMAND_HANDLERS[row.handler];
  if (typeof run !== 'function') throw new Error(`读取命令 '${row.command}' 声明的处理器 ${row.handler} 在这份 CLI 里没有对应函数：命令与处理函数必须同源，缺一个就当场拒，不许留一个 run 为空的条目`);
  return [row.command, { run, options: [...row.options], flags: row.flags.filter(flag => !row.options.includes(flag)) }];
}));

const COMMANDS = {
  'packs list': { run: packsList, options: ['packs'], flags: [] },
  'packs check': { run: packsCheck, options: ['pack'], flags: [] },
  'project lock': { run: projectLock, options: ['packs', 'out', 'product-version'], flags: ['only'] },
  'project verify': { run: projectVerify, options: ['packs', 'lock'], flags: [] },
  'capability run': {
    run: capabilityRun,
    options: ['packs', 'pack', 'capability', 'timeout', 'evidence', 'evidence-out', 'plan', 'input', 'out', 'task-spec', 'grant', 'grant-registry',
      'delivery', 'material', 'engine', 'lock', 'browser-profile', 'expect-manifest-sha256', 'expect-generate-run-id', 'execution-mode', 'preview-port'],
    flags: [],
  },
  'design chain': {
    run: designChain,
    options: ['packs', 'pack', 'plan', 'adapt-input', 'task-spec', 'timeout', 'evidence', 'out', 'material', 'lock', 'execution-mode'],
    flags: ['require-generate'],
  },
  // 三条读取命令从共用协议展开：新增一条只在 runner-protocol 里登记一次，
  // 忘记登记参数白名单这一形在这里也结构上表示不出来。
  ...READ_COMMAND_ENTRIES,
  // 19.1c：task create 最小客户端（R2）。主体/授权/写事务留宿主；CLI 只 POST /api/tasks。
  'task create': {
    run: taskCreateClient,
    options: ['workbench', 'session', 'spec', 'grant-id', 'idempotency-key'],
    flags: [],
  },
  // 19.1d：task start/resume/cancel 最小客户端，与 create 同一份 workbench 校验/会话/HTTP/收据实现；
  // 主体/授权/状态迁移/写事务全部留宿主 dispatchTaskCommand 校验，CLI 不自造 actor/grant、不直接写库。
  'task start': {
    run: () => taskLifecycleClient('task start'),
    options: ['workbench', 'session', 'task-id', 'revision', 'grant-id', 'idempotency-key'],
    flags: [],
  },
  'task resume': {
    run: () => taskLifecycleClient('task resume'),
    options: ['workbench', 'session', 'task-id', 'revision', 'grant-id', 'idempotency-key'],
    flags: [],
  },
  'task cancel': {
    run: () => taskLifecycleClient('task cancel'),
    options: ['workbench', 'session', 'task-id', 'revision', 'grant-id', 'idempotency-key'],
    flags: [],
  },
  // 19.4 真实消费入口（LG-CLI-WATCH-0035）：与写命令同一份 COMMANDS 登记——options/help/派发同源，
  // stream 标记让主收尾不再套一层信封（"行"本身就是它的输出契约）。
  'task watch': {
    run: taskWatch,
    options: ['workbench', 'session', 'project', 'task-id', 'after-seq', 'duration-ms', 'reconnect-limit'],
    flags: [],
    stream: true,
  },
  // 7.7 单一验收门禁读取命令（不另设 report 命令）：完整身份预期来自显式调用参数，
  // 参数白名单与派发、help 同源（同一份 options／flags）。未知参数由统一的 rejectUnknownOptions 在解析期 exit 2。
  'acceptance gate': {
    run: acceptanceGateRead,
    options: ['store', 'project', 'task', 'revision', 'attempt', 'candidate', 'matrix-version', 'matrix-digest'],
    flags: ['json', 'help', 'quiet'],
  },
};
const COMMON_FLAGS = ['json', 'help', 'quiet'];
if (CLI_ENTRY_POINT && !flags.help && command) {
  const entry = COMMANDS[command];
  // 查不到即显式拒，不回落成"这条命令不核参数"（也不许往下走到 `entry.run()` 抛 TypeError 被 catch 成 exit 1
  // ——那一形会被读成"命令存在但失败了"，与"这条命令根本不认识"是两件事）。
  if (!entry) {
    console.error(`命令表里没有 '${command}' 这一条：处理函数与参数白名单同源，没有条目就没有可安全执行的入口。\n运行 \`node packages/core/yondesign.mjs --help\` 查看用法。`);
    process.exit(2);
  }
  rejectUnknownOptions(args, {
    options: [...entry.options, ...COMMON_FLAGS.filter(name => !entry.flags.includes(name))],
    flags: entry.flags,
    usage: `node packages/core/yondesign.mjs ${command} ${[...entry.options].map(name => `--${name} <值>`).join(' ')}${entry.flags.length ? ` ${entry.flags.map(name => `--${name}`).join(' ')}` : ''}`,
  });
}

// 被 import（而不是被直接运行）时到此为止：既不打印 help，也不派发命令。
// 装载期派发会把宿主自己的 argv 当成 Core 的命令来跑，那正是本批要关的原形。
if (!CLI_ENTRY_POINT) { /* 只导出可调用实现，不产生任何 CLI 副作用 */ } else if (flags.help || !command) {
  const acceptanceGateEntry = COMMANDS['acceptance gate'];
  const taskCreateEntry = COMMANDS['task create'];
  const lifecycleEntry = COMMANDS['task start'];
  // usage 行由 COMMANDS 条目派生（与解析、派发同一份 options／flags），不另写一份漂移清单。
  const acceptanceGateUsage = `  acceptance gate ${acceptanceGateEntry.options.map(o => `--${o} <值>`).join(' ')}${acceptanceGateEntry.flags.length ? ` ${acceptanceGateEntry.flags.map(f => `--${f}`).join(' ')}` : ''}`;
  const taskCreateUsage = `  task create ${taskCreateEntry.options.map(o => `--${o} <值>`).join(' ')}`;
  const taskLifecycleUsage = ['task start', 'task resume', 'task cancel'].map(name => `  ${name} ${lifecycleEntry.options.map(o => `--${o} <值>`).join(' ')}`).join('\n');
  const taskWatchEntry = COMMANDS['task watch'];
  const taskWatchUsage = `  task watch ${taskWatchEntry.options.map(o => `--${o} <值>`).join(' ')}`;
  const help = `${fs.readFileSync(new URL('./yondesign.mjs', import.meta.url), 'utf8').split('\n').slice(1, 10).map(line => line.replace(/^\/\/ ?/, '')).join('\n')}\n读取命令（与 --help 之外的解析、派发同源，来自 runner-protocol）：\n${readCommandsHelpText()}\n\n任务写命令（与解析、派发、白名单同源，来自 COMMANDS）：\n${taskCreateUsage}\n    task create 是已有宿主 workbench 的最小 HTTP 客户端：主体/授权/写事务由宿主校验（dispatchTaskCommand\n    三硬规矩）；会话凭据只来自 --session 文件（x-workbench-session 原值），仅接受 loopback 地址，不跟随重定向。\n${taskLifecycleUsage}\n    task start/resume/cancel 与 create 同一份 workbench 校验/会话/HTTP/收据实现：宿主校验授权（TASK_WRITE）与状态迁移\n    （start=DRAFT→READY 排队、resume=WAITING/BLOCKED/FAILED→READY 续跑、cancel=DRAFT/WAITING→CANCELLED），\n    CLI 不自造 actor/grant、不直接写库；首次只把真实 started/resumed/cancelled 结果与收据字段带回，重放以 replayed 标识。\n${taskWatchUsage}\n    task watch 是 19.4 的真实 CLI 消费入口：复用主树 TaskEventsClient 订阅真实事件流（loopback＋--session 凭据\n    校验与写命令同一份）。输出＝有类型 JSON 行：task-event／snapshot-rebuild（410 重建带真实完整快照）／\n    watch-summary（最终观察摘要，回带 lastSeq 供显式 --after-seq 续传；不写游标文件、不另造状态库）。\n    载荷只作数据随行，不渲染不执行；session 凭据不进任何输出；到 --duration-ms 只报告观察结束（不是业务完成）；\n    Ctrl-C 关自己的流并清理资源；未建立流／协议／授权错误具名失败非零退出。
    --reconnect-limit（0～${WATCH_RECONNECT_MAX}，默认 0＝断流不自动重连，行为与旧版逐字一致）：显式有界断流重连——
    仅传输层断流按最后已确认 lastSeq 在同一 --duration-ms 总时限内续连，等待可被 Ctrl-C／时限打断；
    授权／协议／身份／handler 错误绝不重试，重连预算耗尽具名非零（TASK_WATCH_RECONNECT_BUDGET_EXHAUSTED），不重发任何写命令。\n\n验收门禁命令（与解析、派发同源，来自 COMMANDS）：\n${acceptanceGateUsage}\n    单一验收门禁读取：完整身份预期来自显式调用参数（登记矩阵文档／派发清单），不从事件自填；\n    委托 7.7 受信门禁核验归属＋当前修订＋最新事件身份，再给门禁事实。PASS 且非 stale → exit 0，否则 exit 1；\n    解析期缺必填／未知参数 → exit 2 且不打开 RunStore。`;
  console.log(help);
  process.exitCode = 0;
} else {
  try {
    // 19.1c：task create 的处理器是 async HTTP 客户端；await 同步返回的既有命令直接透传，不重写其它命令。
    const { ok, text, data } = await COMMANDS[command].run();
    // 流式命令（task watch）已在运行中逐行写出有类型 JSON（事件/重建/摘要各一行一次）：
    // 主收尾不再套信封重打一遍——再打就会出现两份"最终观察摘要"，行契约就不是行契约了。
    if (COMMANDS[command].stream) process.exitCode = ok ? 0 : 1;
    else if (!flags.json && READ_COMMAND_ENTRIES[command]) {
      const summary = JSON.stringify({ command, state: data.state ?? data.task?.state, taskId: data.task?.taskId, attemptId: data.attemptId, artifactId: data.artifactId, available: data.available, reason: data.reason, snapshotSeq: data.snapshotSeq, rows: data.rows?.length, nextCursor: data.nextCursor });
      if (ok) console.log(summary); else console.error(summary);
    } else console.log(flags.json ? JSON.stringify(data, null, 2) : text);
    process.exitCode = ok ? 0 : 1;
  } catch (error) {
    const code = error instanceof PackFailure ? error.code : 'SCHEMA_INVALID';
    console.error(`${code}: ${error.message}`);
    // 带了 --json 就必须仍然交回一个能解析的失败信封：协议级异常（例如 Pack 给出的门禁状态不在词表里）
    // 以前只往 stderr 打一行，stdout 是空的，读 `code` 的脚本会把"这条命令抛了"当成"没报错、只是没输出"。
    if (flags.json) {
      console.log(JSON.stringify({
        verdict: 'FAIL', status: 'FAIL', code, conclusionCode: code,
        message: error.message ?? String(error),
        ...(error instanceof PackFailure && error.details && Object.keys(error.details).length ? { details: error.details } : {}),
      }, null, 2));
    }
    process.exitCode = 1;
  }
}
