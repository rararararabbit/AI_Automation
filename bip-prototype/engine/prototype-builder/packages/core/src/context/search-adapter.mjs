// H12 首批（tasks 14.1 / 14.2 / 14.4 的本地部分）— 确定性的本地中文上下文检索适配器。
//
// 这个模块把「已授权的本地资料集合」变成可引用的检索证据：确定性的中文正规化与 bigram/词项排序、
// 与实际字节绑定的快照摘要与原文位置、来源的 authority/scope，以及六种互不顶替的结局
// （HIT / NO_MATCH / ACCESS_DENIED / STALE / CONFLICT / SOURCE_UNAVAILABLE）。
//
// 边界（与任务书一致）：
// - 只接受调用方显式声明的资料集合；没有默认遍历，不读用户目录，符号链接逃逸即拒。
// - 权限过滤经 policy 接点在读内容之前执行；接点不齐时本地合法检索仍可用，但结果明确标注
//   「未执行 ACL」，不自建权限、不伪报已集成（14.3 的完整接入不在本批范围）。
// - 不引入向量库/远端模型/网络/后台服务；英文与 CSV 语料沿用 packages/design-research 的同一张
//   域配置表与同一套 BM25 参数（k1=1.5, b=0.75），中文未命中不改写成英文查询冒充等价。
// - 检索分数只决定展示顺序，不升来源权威、不裁决冲突、不修改 TaskSpec。
// - 检索结果经 `contextManifestFromRetrieval` 进入 H01 既有消费链（contextManifestOf /
//   resolveContext / assertMaterialCannotEscalate）：字段一对一搬运，不造第二套权限或权威规则。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PackFailure } from '../errors.mjs';
import { validate } from '../schema.mjs';
import { AUTHORITY_RANK, contextManifestOf } from './context-manifest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DESIGN_RETRIEVAL_SCHEMA_FILE = path.join(HERE, '..', '..', 'schemas', 'design-retrieval.v1.schema.json');

export const DESIGN_RETRIEVAL_SCHEMA_VERSION = 'yondesign.design-retrieval/v1';

// 六种结局各自独立：把无权限/失效/冲突说成「无匹配」会让读者以为语料被穷尽过（14.4）。
export const RETRIEVAL_STATUS = Object.freeze({
  HIT: 'HIT',
  NO_MATCH: 'NO_MATCH',
  ACCESS_DENIED: 'ACCESS_DENIED',
  STALE: 'STALE',
  CONFLICT: 'CONFLICT',
  SOURCE_UNAVAILABLE: 'SOURCE_UNAVAILABLE',
});

// 与 H01 上下文清单同义的两种可用性：只有地址的来源永远不产生内容引文。
export const AVAILABILITY = Object.freeze({ CONTENT_SNAPSHOT: 'CONTENT_SNAPSHOT', URL_ONLY: 'URL_ONLY' });
export const PROVENANCE = Object.freeze({ RECORDED: 'RECORDED', UNRECORDED: 'UNRECORDED' });

// ── 私有进程内身份登记（ROOT-171 / ROOT-181）：受控/本地结果的"真实签发"以这两个 WeakSet 为准，绝不采信任何
// 可篡改载荷布尔（__local / __controlled / __revalidated / __authIdentity 等）。调用方无法把自己的对象
// 注入本模块私有 WeakSet，所以克隆/伪造/未知对象一律不在登记中 → 明确拒。
//   issuedLocal:       本地非受控模式适配器 finalize 真实签发的"本地"结果（公开桥与本地格式化只认这个）。
//   issuedControlled:  受控模式适配器 finalize 直接签发的"受控"结果（仅供受控消费接点 consumeResult；公开桥认不出）。
// 受控结果在 finalize 时按其适配器签发模式直接落入 issuedControlled——既保证公开桥认不出它，也保证即便底层
// 适配器被暴露（controlled.adapter.search）其结果仍走受控门禁，不再有"公开 adapter.search 仍签发 local"的
// 旁路（ROOT-181）。受控身份唯一由本模块登记，绝不提供把"本地壳重新认领成受控"的任意能力。
// ── 原始内容绑定（ROOT-181）：结果在 finalize 时按"命中内容 / 来源 / 授权实例"算出不可篡改摘要并私有绑定到
// 结果对象本身（WeakMap，不以任何载荷字段为锚）。公开桥与受控消费接点在格式化前重算并比对：命中被替换
// （transplantIntoLocal）或摘要被篡改（rebrandAndTamper）都会使绑定失配而拒，壳身份登记护不住内容。
const issuedLocal = new WeakSet();
const issuedControlled = new WeakSet();
const resultBinding = new WeakMap();

const STATEMENT_LIMIT = 300;
const MAX_RESULTS_DEFAULT = 5;
const MAX_RESULTS_LIMIT = 50;

// ── 规范化与分词 ────────────────────────────────────────────────────────────────
// 英文停用词/同义词与 packages/design-research/scripts/core.py 的同源表保持一致：
// 那里驱动既有英文/CSV 入口，adapter 保留它的语义而不是另立一套（词项级；短语级同义词
// 在分词后由 bigram/词项重叠自然覆盖）。
const STOPWORDS = new Set([
  'to', 'in', 'on', 'at', 'is', 'of', 'by', 'or', 'an', 'if', 'no', 'so',
  'do', 'be', 'we', 'it', 'as', 'the', 'and', 'for', 'are', 'was',
]);
const SYNONYMS = Object.freeze({
  darkmode: 'dark', lightmode: 'light', a11y: 'accessibility', nav: 'navigation',
  colour: 'color', colours: 'colors', customisation: 'customization',
  organisation: 'organization', behaviour: 'behavior',
});

// 短语级同义词（core.py 在 _normalize 里对原文做最长优先替换，这里在同一位置做）：
// 连字符/下划线变体收敛到同一规范形，查询与文档两侧都过同一条规则。
const PHRASE_SYNONYMS = [
  [/(?<![a-z0-9])dark[-_]?mode(?![a-z0-9])/g, 'dark'],
  [/(?<![a-z0-9])light[-_]?mode(?![a-z0-9])/g, 'light'],
  [/(?<![a-z0-9])sign[-_]?up(?![a-z0-9])/g, 'signup'],
  [/(?<![a-z0-9])log[-_]?in(?![a-z0-9])/g, 'login'],
  [/(?<![a-z0-9])e[-_]?commerce(?![a-z0-9])/g, 'ecommerce'],
  [/(?<![a-z0-9])q\s*&\s*a(?![a-z0-9])/g, 'question answer'],
];

const HAN = /\p{Script=Han}/u;

// 确定性正规化：NFKC 折全角/兼容字形，小写统一拉丁大小写，短语同义词收敛，
// 标点符号折成空格，再把中文字符之间的空白合上——「中文 需求」与「中文需求」必须同一身份。
export function normalizeText(text) {
  const lowered = String(text ?? '').normalize('NFKC').toLowerCase();
  const synonymized = PHRASE_SYNONYMS.reduce((accumulator, [pattern, canonical]) => accumulator.replace(pattern, canonical), lowered);
  const folded = synonymized.replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim();
  let previous = '';
  let current = folded;
  while (current !== previous) {
    previous = current;
    current = current.replace(/(\p{Script=Han})\s+(\p{Script=Han})/gu, '$1$2');
  }
  return current;
}

// 分词：Han 串切重叠 bigram（单字串按词项保留），拉丁串切词项并过停用词/同义词。
// 混合串（8px圆角）按文字系统分段，两边信号都不丢。
export function tokenizeText(text) {
  const normalized = normalizeText(text);
  const terms = [];
  const bigrams = [];
  const pushSegment = segment => {
    if (HAN.test(segment[0])) {
      if (segment.length === 1) terms.push(segment);
      else for (let index = 0; index + 1 < segment.length; index += 1) bigrams.push(segment.slice(index, index + 2));
      return;
    }
    for (const term of segment.split(/[^a-z0-9]+/)) {
      if (term.length < 2 || STOPWORDS.has(term)) continue;
      terms.push(SYNONYMS[term] ?? term);
    }
  };
  for (const run of normalized.split(' ')) {
    if (!run) continue;
    let buffer = '';
    let bufferIsHan = null;
    const flush = () => { if (buffer) { pushSegment(buffer); buffer = ''; } };
    for (const character of run) {
      const isHan = HAN.test(character);
      if (bufferIsHan === null || bufferIsHan === isHan) { buffer += character; bufferIsHan = isHan; continue; }
      flush();
      buffer = character;
      bufferIsHan = isHan;
    }
    flush();
  }
  return { terms, bigrams, tokens: [...bigrams, ...terms] };
}

const compareCodeUnits = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

// ── BM25（与 core.py 同参数的确定性实现） ────────────────────────────────────────
class Bm25Index {
  constructor({ k1 = 1.5, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.corpus = [];
    this.docLengths = [];
    this.avgdl = 1;
    this.idf = new Map();
    this.termFreqs = [];
    this.N = 0;
  }

  fit(documents) {
    this.corpus = documents;
    this.N = documents.length;
    this.docLengths = documents.map(document => document.length);
    this.avgdl = this.N ? this.docLengths.reduce((sum, length) => sum + length, 0) / this.N || 1 : 1;
    this.termFreqs = [];
    this.idf = new Map();
    const docFreqs = new Map();
    for (const document of documents) {
      const frequencies = new Map();
      for (const token of document) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
      this.termFreqs.push(frequencies);
      for (const token of frequencies.keys()) docFreqs.set(token, (docFreqs.get(token) ?? 0) + 1);
    }
    for (const [token, frequency] of docFreqs) {
      this.idf.set(token, Math.log((this.N - frequency + 0.5) / (frequency + 0.5) + 1));
    }
    return this;
  }

  score(queryTokens) {
    const ranked = [];
    for (let index = 0; index < this.N; index += 1) {
      const frequencies = this.termFreqs[index];
      const docLength = this.docLengths[index];
      let total = 0;
      const matched = [];
      for (const token of queryTokens) {
        const idf = this.idf.get(token);
        if (idf === undefined) continue;
        const tf = frequencies.get(token) ?? 0;
        if (tf === 0) continue;
        matched.push(token);
        const numerator = tf * (this.k1 + 1);
        const denominator = tf + this.k1 * (1 - this.b + this.b * docLength / this.avgdl);
        total += idf * numerator / denominator;
      }
      if (total > 0) ranked.push({ index, score: total, matchedTokens: matched });
    }
    // 稳定排序：分数降序，同分按文档序号（索引顺序即文件/行顺序，确定）。
    return ranked.sort((left, right) => right.score - left.score || left.index - right.index);
  }
}

// ── 资料集合（显式允许的本地语料） ────────────────────────────────────────────────
const SOURCE_KINDS = new Set(['markdown', 'text', 'csv', 'url-only']);
const TEXT_EXTENSIONS = { markdown: ['.md', '.markdown', '.txt'], text: ['.txt', '.md'] };

function assertSource(source, at) {
  const problems = [];
  if (!source || typeof source !== 'object') throw new PackFailure('SCHEMA_INVALID', `${at}必须是对象`);
  for (const field of ['id', 'kind', 'authority', 'project']) {
    const value = source[field];
    if (typeof value !== 'string' || !value.trim()) problems.push(field);
  }
  if (!Array.isArray(source.scope) || !source.scope.length) problems.push('scope');
  if (!SOURCE_KINDS.has(source.kind)) problems.push(`kind（只认 ${[...SOURCE_KINDS].join('／')}）`);
  if (!Object.prototype.hasOwnProperty.call(AUTHORITY_RANK, source.authority)) {
    problems.push(`authority（只认 ${Object.keys(AUTHORITY_RANK).join('／')}）`);
  }
  if (problems.length) {
    throw new PackFailure('SCHEMA_INVALID', `${at}声明不完整：缺/错 ${problems.join('，')}；资料集合必须显式声明，不接受默认遍历`, { source: source?.id ?? null, problems });
  }
  if (source.kind === 'url-only') {
    if (!Array.isArray(source.entries) || !source.entries.length) {
      throw new PackFailure('SCHEMA_INVALID', `${at}是 url-only 来源，必须显式登记 entries（locator + aliases），不抓远程内容`, { source: source.id });
    }
    return;
  }
  if (typeof source.root !== 'string' || !source.root.trim()) {
    throw new PackFailure('SCHEMA_INVALID', `${at}缺少 root：本地资料集合必须给出显式目录`, { source: source.id });
  }
  if (!path.isAbsolute(source.root)) {
    throw new PackFailure('SCHEMA_INVALID', `${at}的 root 必须是绝对路径（相对路径随调用方 cwd 漂移，证据不可复现）`, { source: source.id, root: source.root });
  }
  if (source.kind === 'csv' && (!Array.isArray(source.searchColumns) || !source.searchColumns.length)) {
    throw new PackFailure('SCHEMA_INVALID', `${at}是 csv 来源，必须声明 searchColumns`, { source: source.id });
  }
}

function* walkFiles(root) {
  const entries = fs.readdirSync(root, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '__pycache__') continue;
    const full = path.join(root, entry.name);
    // 符号链接让「目录内的字节」变得不可判定：拒掉，而不是顺着链接读出去。
    if (entry.isSymbolicLink()) {
      throw new PackFailure('SYMLINK_REJECTED', `资料集合 ${root} 里有符号链接 ${entry.name}：内容无法按声明边界锁定`, { root, name: entry.name });
    }
    if (entry.isDirectory()) { yield* walkFiles(full); continue; }
    if (entry.isFile()) yield full;
  }
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inQuotes) {
      if (character === '"') {
        if (text[index + 1] === '"') { field += '"'; index += 1; continue; }
        inQuotes = false;
        continue;
      }
      field += character;
      continue;
    }
    if (character === '"') { inQuotes = true; continue; }
    if (character === ',') { row.push(field); field = ''; continue; }
    if (character === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    if (character !== '\r') field += character;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// 一个来源的当前快照：每个文件记实际字节摘要与大小，片段记行/列位置。
// 摘要只来自本次读到的字节——路径与 mtime 不作为身份（14.2）。
function buildSourceIndex(source) {
  const base = {
    id: source.id,
    kind: source.kind,
    authority: source.authority,
    project: source.project,
    scope: [...source.scope],
    permittedUse: source.permittedUse ?? ['RESEARCH'],
    readable: true,
    unavailableReason: null,
    files: [],
  };
  if (source.kind === 'url-only') {
    base.availability = AVAILABILITY.URL_ONLY;
    base.entries = source.entries.map(entry => ({
      locator: entry.locator,
      aliases: [...(entry.aliases ?? [])],
      note: entry.note ?? null,
    }));
    return base;
  }
  base.availability = AVAILABILITY.CONTENT_SNAPSHOT;
  const include = source.include ? new Set(source.include) : null;
  try {
    for (const full of walkFiles(source.root)) {
      const locator = path.relative(source.root, full).split(path.sep).join('/');
      if (include && !include.has(locator)) continue;
      const extension = path.extname(locator).toLowerCase();
      if (source.kind === 'csv') {
        if (extension !== '.csv') continue;
      } else if (!TEXT_EXTENSIONS[source.kind].includes(extension)) continue;
      const bytes = fs.readFileSync(full);
      const text = bytes.toString('utf8');
      const fragments = [];
      if (source.kind === 'csv') {
        const rows = parseCsv(text);
        const [header, ...data] = rows;
        data.forEach((row, index) => {
          const record = Object.fromEntries((header ?? []).map((column, position) => [column, row[position] ?? '']));
          const searchable = source.searchColumns.map(column => record[column] ?? '').join(' ');
          const identity = (source.identityColumns ?? source.searchColumns.slice(0, 2))
            .map(column => record[column] ?? '').filter(Boolean).join(' | ');
          fragments.push({ position: { row: index + 2, header: header ?? [] }, text: searchable, statement: identity, record });
        });
      } else {
        text.split('\n').forEach((line, index) => {
          if (!line.trim()) return;
          fragments.push({ position: { line: index + 1 }, text: line, statement: line.trim() });
        });
      }
      base.files.push({
        locator,
        sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
        bytes: bytes.length,
        fragments,
      });
    }
  } catch (error) {
    if (error instanceof PackFailure) throw error;
    base.readable = false;
    base.unavailableReason = `读取失败：${error.code === 'ENOENT' ? '目录或文件不存在' : error.message}`;
  }
  return base;
}

const indexDigestOf = sources => crypto.createHash('sha256').update(JSON.stringify(
  sources.map(source => ({
    id: source.id, kind: source.kind, authority: source.authority, project: source.project,
    scope: source.scope, permittedUse: source.permittedUse, availability: source.availability,
    readable: source.readable,
    files: source.files.map(file => ({ locator: file.locator, sha256: file.sha256, bytes: file.bytes })),
  })),
)).digest('hex');

// cardId 要满足 design-retrieval.v1 的 slug 模式（只认小写字母/数字/_-）：点号折成连字符。
const slugOf = (value, at = '') => String(value ?? '')
  .toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || at || 'x';

// ── 适配器 ───────────────────────────────────────────────────────────────────────
export function createSearchAdapter({ sources, policy = null, engineId = 'context-search-adapter', mode = null } = {}) {
  if (!Array.isArray(sources) || !sources.length) {
    throw new PackFailure('SCHEMA_INVALID', '必须显式声明资料集合（sources 为非空数组）：本模块不提供默认遍历，也不会去读用户目录', { sources: Array.isArray(sources) ? sources.length : typeof sources });
  }
  // 受控签发模式（ROOT-181）：被可信授权桥包装的适配器在 finalize 时直接把结果签入 issuedControlled，
  // 而非本地登记的 issuedLocal。这样即使底层 adapter 被暴露（controlled.adapter.search），其结果也走
  // 受控门禁、公开桥认不出，关闭"公开 adapter.search 仍签发 local"的旁路。本地非受控模式（默认）仍签入
  // issuedLocal，保留无 policy 时的既有本地检索语义。
  const controlledIssue = mode === 'controlled';
  const seen = new Set();
  const declared = sources.map((source, position) => {
    assertSource(source, `资料集合 #${position + 1}`);
    if (seen.has(source.id)) throw new PackFailure('SCHEMA_INVALID', `资料集合 id 重复：${source.id}`, { sourceId: source.id });
    seen.add(source.id);
    return { ...source, scope: [...source.scope] };
  });
  if (policy !== null && (typeof policy !== 'object' || typeof policy.isAllowed !== 'function')) {
    throw new PackFailure('SCHEMA_INVALID', 'policy 接点必须是 { id, isAllowed(source, request) => boolean }；不给就本地合法检索，不给假的');
  }

  let index = null;

  // 判定先于读取：project/scope/policy 三道筛都在任何字节被读之前完成（D12：权限过滤在索引和
  // 返回内容前执行）。本函数不碰 fs；buildSourceIndex 只收到通过判定的来源。ROOT 返修实测过
  // 「deny-all 仍 readFileSync 到 corpus.md」——那道门在这里焊死：被排除的来源一个字节都不读，
  // 只留具名原因，也不会因为缺席而被记成「不可用」。
  function selectSources(request = {}) {
    const allowed = [];
    const excluded = [];
    for (const source of declared) {
      if (request.projectId && source.project !== request.projectId) {
        excluded.push({ sourceId: source.id, code: 'OUT_OF_PROJECT_SCOPE', reason: `资料 ${source.id} 属于项目 ${source.project}，本次项目是 ${request.projectId}：不借用其他项目的资料` });
        continue;
      }
      if (request.scope && !source.scope.includes(request.scope)) {
        excluded.push({ sourceId: source.id, code: 'OUT_OF_SCOPE', reason: `资料 ${source.id} 的适用范围 ${source.scope.join('，')} 不含本次要求的 ${request.scope}` });
        continue;
      }
      if (policy) {
        const verdict = policy.isAllowed(source, request);
        if (typeof verdict !== 'boolean') {
          throw new PackFailure('SCHEMA_INVALID', `policy.isAllowed 必须返回布尔值，实得 ${typeof verdict}：非布尔判决不能当成放行`, { sourceId: source.id });
        }
        if (!verdict) {
          excluded.push({ sourceId: source.id, code: 'ACCESS_DENIED', reason: `当前策略不允许读取资料 ${source.id}（最小必要权限原因，不读取其正文来解释拒绝）` });
          continue;
        }
      }
      allowed.push(source);
    }
    return { allowed, excluded };
  }

  const buildIndex = (request = {}) => {
    const { allowed, excluded } = selectSources(request);
    // 只读通过判定的来源：索引不持有被拒来源的字节，缓存因此也不可能成为绕过门。
    const sources = allowed.map(buildSourceIndex);
    index = {
      sources,
      excluded,
      request: { projectId: request.projectId ?? null, scope: request.scope ?? null },
      digest: null,
    };
    index.digest = indexDigestOf(sources);
    return index;
  };

  const adapter = {
    engineId,
    // 审计面：本次检索到底允许读哪些集合。绝对路径只在这里出现，命中结果只带集合内相对定位。
    describeSources: () => declared.map(source => ({
      id: source.id, kind: source.kind, authority: source.authority, project: source.project,
      scope: [...source.scope], permittedUse: source.permittedUse ?? ['RESEARCH'],
      availability: source.kind === 'url-only' ? AVAILABILITY.URL_ONLY : AVAILABILITY.CONTENT_SNAPSHOT,
      root: source.kind === 'url-only' ? null : source.root,
      entries: source.kind === 'url-only' ? source.entries.map(entry => entry.locator) : undefined,
    })),
    index: buildIndex,
    // 每次访问都按当前请求与当前授权重建：缓存 `index` 不再作为"撤权前填好的旧内容"被直接返回。
    // 旧写法 `index ?? buildIndex()` 在 search() 已填缓存后，会让 getIndex/getIndexDigest 绕过 policy 读出
    // 已撤权资料的字节与摘要。这里改为显式带入请求重建——selectSources 在读字节前重新执行 project/scope/policy
    // 三道筛，撤权后这些入口同样零读取（见 tests/context-retrieval-policy.test.mjs 的复现用例）。
    // 无 policy 的本地检索语义保持不变：传空 request 即全量本地索引，但它仍不被称作"已授权/受控"模式。
    getIndex: (request = {}) => buildIndex(request),
    getIndexDigest: (request = {}) => buildIndex(request).digest,
    search,
  };

  function search(query, options = {}) {
    const text = typeof query === 'string' ? query : null;
    if (text === null || !text.trim()) {
      throw new PackFailure('ARGUMENT_INVALID', '查询不能是空值或纯空白：空查询不是「无匹配」，是调用方没给检索对象', { query: typeof query });
    }
    const maxResults = options.maxResults ?? MAX_RESULTS_DEFAULT;
    if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > MAX_RESULTS_LIMIT) {
      throw new PackFailure('ARGUMENT_INVALID', `maxResults 必须是 1..${MAX_RESULTS_LIMIT} 的整数`, { maxResults });
    }
    if (options.purpose !== undefined && (typeof options.purpose !== 'string' || !options.purpose.trim())) {
      throw new PackFailure('ARGUMENT_INVALID', 'purpose 给了就必须是非空字符串：用途要能区分试探与承重引用', { purpose: options.purpose });
    }
    if (options.projectId !== undefined && options.projectId !== null && typeof options.projectId !== 'string') {
      throw new PackFailure('ARGUMENT_INVALID', 'projectId 必须是字符串或 null', { projectId: options.projectId });
    }
    const request = {
      projectId: options.projectId ?? null,
      scope: options.scope ?? null,
      purpose: options.purpose ?? '本地上下文检索',
      // H12 14.3 / ROOT-158 #2：任务修订与候选身份一并透传给 policy 接点，错任务修订不得 HIT。
      // 缺省回落 null，checkGrant 对 null 字段不比对（不折成"无身份即允许"——null 来自显式未给，不是伪造身份）。
      taskId: options.taskId ?? null,
      revision: options.revision ?? null,
      routeTaskId: options.routeTaskId ?? null,
      candidateId: options.candidateId ?? null,
    };
    const { terms, bigrams, tokens } = tokenizeText(text);

    // 每次检索都按当前请求重建：权限与范围随请求变化，复用缓存会让撤销后的旧索引继续泄内容。
    // 排除项在 buildIndex 里已判定（那里不读字节），到这里才转为 gaps——判定永远先于读取。
    const current = buildIndex(request);
    const gaps = current.excluded.map(entry => ({ ...entry }));
    const allowed = current.sources;
    const denied = gaps.filter(gap => gap.code === 'ACCESS_DENIED');
    if (!allowed.length && denied.length) {
      return finalize({ status: RETRIEVAL_STATUS.ACCESS_DENIED, hits: [], conflicts: [], gaps, current, terms, bigrams, request, text });
    }

    const unavailable = allowed.filter(source => !source.readable);
    for (const source of unavailable) {
      gaps.push({ sourceId: source.id, code: 'SOURCE_UNAVAILABLE', reason: source.unavailableReason ?? '来源不可读' });
    }
    const readable = allowed.filter(source => source.readable);

    const hits = [];
    for (const source of readable) {
      if (source.kind === 'url-only') {
        // 只有地址的来源：按登记的别名定位，永远不制造内容引文。
        for (const entry of source.entries) {
          const aliasTokens = entry.aliases.flatMap(alias => tokenizeText(alias).tokens);
          const matched = tokens.filter(token => aliasTokens.includes(token));
          if (!matched.length) continue;
          hits.push({
            cardId: `${slugOf(source.id)}-url-${slugOf(entry.locator).slice(0, 40)}`,
            sourceId: source.id,
            locator: entry.locator,
            position: null,
            availability: AVAILABILITY.URL_ONLY,
            snapshot: null,
            authority: source.authority,
            project: source.project,
            scope: source.scope,
            permittedUse: source.permittedUse,
            matchedTerms: matched,
            score: 0,
            statement: null,
            provenance: PROVENANCE.UNRECORDED,
            note: entry.note ?? '只有定位地址，内容未核验：不得据此声称已读取或给出摘录',
          });
        }
        continue;
      }
      const documents = [];
      const slots = [];
      for (const file of source.files) {
        for (const fragment of file.fragments) {
          slots.push({ source, file, fragment });
          documents.push(tokenizeText(fragment.text).tokens);
        }
      }
      const bm25 = new Bm25Index().fit(documents);
      for (const ranked of bm25.score(tokens)) {
        const slot = slots[ranked.index];
        hits.push({
          cardId: `${slugOf(source.id)}-${slugOf(slot.file.locator)}-${slot.fragment.position.row ? `r${slot.fragment.position.row}` : `l${slot.fragment.position.line}`}`,
          sourceId: source.id,
          locator: slot.file.locator,
          position: slot.fragment.position,
          availability: AVAILABILITY.CONTENT_SNAPSHOT,
          snapshot: { sha256: slot.file.sha256, bytes: slot.file.bytes },
          authority: source.authority,
          project: source.project,
          scope: source.scope,
          permittedUse: source.permittedUse,
          matchedTerms: ranked.matchedTokens,
          score: ranked.score,
          statement: slot.fragment.statement.length > STATEMENT_LIMIT
            ? `${slot.fragment.statement.slice(0, STATEMENT_LIMIT)}…`
            : slot.fragment.statement,
          statementTruncated: slot.fragment.statement.length > STATEMENT_LIMIT,
          provenance: PROVENANCE.RECORDED,
        });
      }
    }

    hits.sort((left, right) => right.score - left.score
      || compareCodeUnits(left.sourceId, right.sourceId)
      || compareCodeUnits(left.locator, right.locator)
      || (left.position?.row ?? left.position?.line ?? 0) - (right.position?.row ?? right.position?.line ?? 0));

    // 失效：调用方登记过的旧引用，同路径换了字节即失效；登记项在现读里找不到则是「不可核验」。
    const previous = Array.isArray(options.previousSnapshots) ? options.previousSnapshots : [];
    const currentKeys = new Set(readable.flatMap(source => source.files.map(file => `${source.id}/${file.locator}`)));
    const staleHits = [];
    for (const hit of hits) {
      if (hit.availability !== AVAILABILITY.CONTENT_SNAPSHOT) continue;
      const recorded = previous.find(entry => entry?.sourceId === hit.sourceId && entry?.locator === hit.locator);
      if (!recorded) continue;
      if (typeof recorded.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(recorded.sha256)) {
        throw new PackFailure('ARGUMENT_INVALID', 'previousSnapshots 的 sha256 必须是 64 位十六进制', { sourceId: hit.sourceId, locator: hit.locator });
      }
      hit.previousSha256 = recorded.sha256;
      if (recorded.sha256 !== hit.snapshot.sha256) {
        hit.stale = true;
        staleHits.push(hit);
      }
    }
    for (const entry of previous) {
      const key = `${entry?.sourceId}/${entry?.locator}`;
      if (!currentKeys.has(key)) {
        gaps.push({ sourceId: entry?.sourceId ?? null, code: 'CITATION_UNVERIFIABLE', reason: `旧引用 ${key} 在当前索引里找不到对应文件：证据位置无法再核对，不能继续按原通过状态使用` });
      }
    }

    // 冲突：不同来源、共享本次查询区分度最高的命中词项、且规范化表述不同。
    // 分数不参与判定；裁决留给调用方（有效任务权威规则），adapter 不挑赢家。
    const conflicts = detectConflicts(hits, tokens, current);

    const status = staleHits.length ? RETRIEVAL_STATUS.STALE
      : conflicts.length ? RETRIEVAL_STATUS.CONFLICT
        : hits.length ? RETRIEVAL_STATUS.HIT
          : unavailable.length ? RETRIEVAL_STATUS.SOURCE_UNAVAILABLE
            : RETRIEVAL_STATUS.NO_MATCH;

    // 每种结局都在结果里自带具名理由：NO_MATCH 不宣称规则不存在，STALE 给出新旧摘要，
    // CONFLICT 列出全部竞争来源并声明不由分数裁决——读者不需要去翻 gaps 以外的隐藏状态。
    if (status === RETRIEVAL_STATUS.NO_MATCH) {
      gaps.push({ sourceId: null, code: 'NO_MATCH', reason: `在本次授权的资料范围内没有匹配（范围：${current.sources.map(source => source.id).join('，')}）；不宣称整个项目或外部世界不存在该规则` });
    }
    if (status === RETRIEVAL_STATUS.STALE) {
      gaps.push({ sourceId: null, code: 'STALE', reason: `同路径内容已变化，旧引用失效：${staleHits.map(hit => `${hit.sourceId}/${hit.locator} 旧摘要 ${hit.previousSha256} ≠ 现读 ${hit.snapshot.sha256}`).join('；')}` });
    }
    if (status === RETRIEVAL_STATUS.CONFLICT) {
      for (const conflict of conflicts) {
        gaps.push({ sourceId: conflict.candidates.map(candidate => candidate.sourceId).join('+'), code: 'CONFLICT', reason: `共享词项「${conflict.conflictKey}」上 ${conflict.candidates.length} 个来源表述不一致（${conflict.candidates.map(candidate => `${candidate.sourceId}=${candidate.authority}`).join('，')}）；交由有效任务权威规则裁决，不由检索分数择一` });
      }
    }

    return finalize({ status, hits: hits.slice(0, maxResults), conflicts, gaps, current, terms, bigrams, request, text, totalHits: hits.length });
  }

  // 冲突分组：不同来源、共享本次查询区分度最高的命中词项、且规范化表述不同。
  // 分数不参与判定；裁决留给调用方（有效任务权威规则），adapter 不挑赢家。
  function detectConflicts(hits, tokens, current) {
    const contentHits = hits.filter(hit => hit.availability === AVAILABILITY.CONTENT_SNAPSHOT);
    if (contentHits.length < 2) return [];
    // 查询词项按区分度排序：共享文档越少的词项越区分，先按共享数升序、再按字典序，保证确定性。
    const matchedTokens = [...new Set(contentHits.flatMap(hit => hit.matchedTerms))];
    const documentFrequency = token => contentHits.filter(hit => hit.matchedTerms.includes(token)).length;
    const orderedTokens = matchedTokens
      .filter(token => documentFrequency(token) >= 2)
      .sort((left, right) => documentFrequency(left) - documentFrequency(right) || compareCodeUnits(left, right));
    if (!orderedTokens.length) return [];
    const key = orderedTokens[0];
    const grouped = contentHits.filter(hit => hit.matchedTerms.includes(key));
    const statements = new Set(grouped.map(hit => normalizeText(hit.statement)));
    const sourceIds = new Set(grouped.map(hit => hit.sourceId));
    if (statements.size < 2 || sourceIds.size < 2) return [];
    return [{
      conflictKey: key,
      keyNote: '本次查询区分度最高的共享命中词项；冲突判定不看分数',
      candidates: grouped.map(hit => ({
        sourceId: hit.sourceId,
        locator: hit.locator,
        position: hit.position,
        authority: hit.authority,
        authorityRank: AUTHORITY_RANK[hit.authority] ?? 99,
        scope: hit.scope,
        snapshot: hit.snapshot,
        statement: hit.statement,
        score: hit.score,
      })),
      resolution: 'caller',
      note: '两份可读资料就同一检索词项给出不同表述：分别保留来源、版本与适用性，由有效任务权威规则裁决；检索分数不升权威、不裁决冲突，也不隐去低排名的一方',
    }];
  }

  function finalize({ status, hits, conflicts, gaps, current, terms, bigrams, request, text, totalHits = hits.length }) {
    const denied = gaps.filter(gap => gap.code === 'ACCESS_DENIED');
    // 真实签发的本地非受控结果：以私有身份登记（issuedLocal）为准，不挂任何可被调用方篡改的 __local 标。
    // 调用方无法把自己构造/克隆的对象塞进本模块私有 WeakSet，所以"自称本地"毫无意义——公开桥只认登记。
    const finalized = {
      engine: adapter.engineId,
      query: {
        queryId: 'q-1', // 一次 search 一个查询；toRetrievalRecord 对多个结果依次编号 q-1..q-n
        text,
        normalized: normalizeText(text),
        purpose: request.purpose,
        projectId: request.projectId,
        scope: request.scope,
      },
      status,
      hits,
      totalHits,
      conflicts,
      gaps,
      authorization: {
        enforced: Boolean(policy),
        policy: policy?.id ?? null,
        note: policy
          ? `project/ACL/阶段策略经 policy 接点「${policy.id}」在读内容前执行；完整授权撤销与重索引（14.3）不在本批范围`
          : '未提供 policy 接点：本次为本地合法检索，未执行 project/ACL/阶段过滤——权限接口不齐时保留的清晰接点，不自建也不伪报 ACL 已集成',
      },
      ranking: {
        tokens: { bigrams, terms },
        order: '分数降序，同分按 sourceId、locator、position；权威等级不进入分数',
        conflictRule: '不同来源 + 共享查询最高区分度命中词项 + 规范化表述不同',
      },
      index: {
        digest: current.digest,
        sources: current.sources.map(source => ({
          id: source.id, project: source.project, scope: source.scope, authority: source.authority,
          readable: source.readable, files: source.files.length,
        })),
        // 摘要只覆盖实际读到的字节；排除项单列，读者能看出「为什么这些来源没参与」。
        excluded: (current.excluded ?? []).map(entry => ({ id: entry.sourceId, code: entry.code })),
      },
      deniedSources: denied.map(gap => gap.sourceId),
    };
    // 原始内容绑定（ROOT-181）：在 finalize 时按"命中内容 / 来源 / 授权实例"固化不可篡改摘要，私有绑定到
    // 结果对象本身——不以任何载荷字段为锚。公开桥与受控消费接点在格式化前重算比对，命中被替换或摘要被
    // 篡改都会失配而拒。身份登记（WeakSet）护"壳"，内容绑定护"里"，二者缺一不成承重清单。
    resultBinding.set(finalized, bindingOf(finalized));
    if (controlledIssue) issuedControlled.add(finalized);
    else issuedLocal.add(finalized);
    return finalized;
  }

  // ── design-retrieval.v1 映射 ──────────────────────────────────────────────────
  adapter.toRetrievalRecord = (result, options = {}) => {
    const schema = JSON.parse(fs.readFileSync(DESIGN_RETRIEVAL_SCHEMA_FILE, 'utf8'));
    const rawByQuery = options.rawByQuery ?? {};
    const queries = Array.isArray(result) ? result : [result];
    const queryRecords = [];
    const cards = [];
    const gapRecords = [];
    queries.forEach((entry, position) => {
      const queryId = `q-${position + 1}`;
      const raw = rawByQuery[queryId] ?? rawByQuery[entry.query?.text];
      if (!raw || typeof raw.file !== 'string' || typeof raw.sha256 !== 'string') {
        throw new PackFailure('SOURCE_UNVERIFIED', `查询 ${queryId} 缺少 raw 证据（file+sha256）：adapter 不虚构 stdout 文件，请由调用方把本次结果字节落盘后传入`, { queryId });
      }
      const contentHits = entry.hits.filter(hit => hit.availability === AVAILABILITY.CONTENT_SNAPSHOT);
      const outcome = entry.hits.length ? 'HITS'
        : entry.status === RETRIEVAL_STATUS.ACCESS_DENIED || entry.status === RETRIEVAL_STATUS.SOURCE_UNAVAILABLE ? 'ERROR'
          : 'NO_MATCH';
      queryRecords.push({
        queryId, text: entry.query.text, domain: null, purpose: entry.query.purpose,
        outcome, resultCount: entry.hits.length, exitCode: null, raw: { file: raw.file, sha256: raw.sha256 },
      });
      for (const hit of entry.hits) {
        cards.push({
          cardId: hit.cardId, queryId,
          entityId: null, domain: null,
          sourceFile: hit.availability === AVAILABILITY.URL_ONLY ? hit.locator : `${hit.sourceId}/${hit.locator}`,
          status: hit.availability === AVAILABILITY.URL_ONLY ? 'url-only-unverified' : 'active',
          confidence: hit.availability === AVAILABILITY.URL_ONLY ? null : hit.score,
          matchedBy: hit.matchedTerms.join(' ') || 'none',
          provenance: hit.availability === AVAILABILITY.URL_ONLY
            ? { status: 'UNRECORDED', verifiedAt: null, sla: null, confidence: null, reason: hit.note ?? '只有定位地址，内容未核验' }
            : {
              status: 'RECORDED', verifiedAt: null, sla: null, confidence: hit.score,
              reason: `${hit.sourceId} ${hit.locator} ${hit.position?.row ? `第 ${hit.position.row} 行（数据行）` : `第 ${hit.position?.line} 行`}，快照 sha256 ${hit.snapshot.sha256}`,
            },
        });
      }
      for (const gap of entry.gaps) {
        gapRecords.push({ queryId, text: entry.query.text, domain: null, sourceFile: gap.sourceId, reason: `${gap.code}：${gap.reason}` });
      }
    });
    const record = {
      schemaVersion: DESIGN_RETRIEVAL_SCHEMA_VERSION,
      retrievalId: options.retrievalId ?? `retrieval-${crypto.createHash('sha256').update(JSON.stringify(queryRecords.map(query => query.text)) + index?.digest ?? '').digest('hex').slice(0, 24)}`,
      engine: {
        id: adapter.engineId,
        entry: options.entry ?? 'createSearchAdapter({ sources }).search(query, options)',
        dataDigest: queries[0]?.index?.digest ?? null,
        queriedAt: options.queriedAt ?? null,
      },
      queries: queryRecords,
      cards,
      gaps: gapRecords,
    };
    const { valid, errors } = validate(schema, record);
    if (!valid) {
      throw new PackFailure('SCHEMA_INVALID', `映射结果不满足 ${DESIGN_RETRIEVAL_SCHEMA_VERSION}：${errors.slice(0, 5).map(error => `${error.path}: ${error.message}`).join('; ')}`, { errors: errors.slice(0, 8) });
    }
    return record;
  };

  return adapter;
}

// ── H01 消费链接口：检索结果 → 既有 ContextManifest ──────────────────────────────────
// H12 命中进入 H01 现有消费链（contextManifestOf → resolveContext）的唯一定点转换。
// 规则只有一套：fragment 的 authority / permittedUse / project / scope / availability 原样来自
// 检索命中与来源声明，不在这里重排、不提权、不补默认值；范围与升权判定继续由 H01 的
// resolveContext 与 assertMaterialCannotEscalate 做。检索分数不进入 fragment——它只是展示顺序，
// 跟着分数改权威正是这套契约要挡的事。URL_ONLY 命中照样转成 URL_ONLY fragment（摘要/字节必须
// 为 null，契约 allOf 钉死这对配对），由 resolveContext 拒绝其充当证据，不在桥接里提前放行。
const H01_PERMITTED_USES = new Set(['RESEARCH', 'SPECIFICATION', 'PIXEL_REFERENCE', 'GENERATION_INPUT', 'ATTRIBUTION_ONLY']);

export function contextFragmentFromHit(hit, { observedAt = null, ruleVersion = null } = {}) {
  if (!hit || typeof hit !== 'object' || typeof hit.sourceId !== 'string') {
    throw new PackFailure('ARGUMENT_INVALID', 'contextFragmentFromHit 只接受 search() 产生的命中对象', { hit: typeof hit });
  }
  const permittedUse = Array.isArray(hit.permittedUse) && hit.permittedUse.length ? hit.permittedUse : ['RESEARCH'];
  for (const use of permittedUse) {
    if (!H01_PERMITTED_USES.has(use)) {
      throw new PackFailure('SCHEMA_INVALID', `来源 ${hit.sourceId} 声明的许可用途「${use}」不在 H01 契约枚举里：不静默映射，也不放行`, { sourceId: hit.sourceId, use, permittedUse });
    }
  }
  const contentSnapshot = hit.availability === AVAILABILITY.CONTENT_SNAPSHOT;
  if (contentSnapshot && (!hit.snapshot || !/^[a-f0-9]{64}$/.test(hit.snapshot.sha256))) {
    throw new PackFailure('SOURCE_UNVERIFIED', `命中 ${hit.sourceId}/${hit.locator} 声称内容快照却没有合法字节摘要：不能进 ContextManifest`, { sourceId: hit.sourceId, locator: hit.locator });
  }
  const locator = contentSnapshot ? `${hit.sourceId}/${hit.locator}` : hit.locator;
  return {
    // H01 的 identifier 要求字母开头：cardId 以来源 id 开头，数字开头时补 f 保住可读身份。
    fragmentId: /^[A-Za-z]/.test(hit.cardId) ? hit.cardId : `f${hit.cardId}`,
    source: {
      kind: contentSnapshot ? 'LOCAL_FILE' : (/^https?:\/\//i.test(hit.locator) ? 'HTTP' : 'INLINE'),
      locator,
    },
    availability: hit.availability,
    authority: hit.authority,
    permittedUse,
    project: hit.project,
    scope: [...hit.scope],
    contentSha256: contentSnapshot ? hit.snapshot.sha256 : null,
    contentBytes: contentSnapshot ? hit.snapshot.bytes : null,
    observedAt,
    ruleVersion,
  };
}

// 承重清单前置契约校验（不格式化）：空命中/未解决冲突/失效引用都具名拒，不造假清单。
// 供本地公开桥与受控消费接点共用，保持单一判定源。
export function assertManifestable(result) {
  const named = (result.gaps ?? []).map(gap => gap.code).join('，') || '（无具名 gap）';
  if (!result.hits.length) {
    // 无命中不造清单：空清单会把「检索没有结果」伪装成「有据可依」；被拒/不可用同理，
    // 不拿没读到的内容填 fragment。原因里带上检索自己的具名状态，读者不用猜。
    throw new PackFailure('CONTRACT_UNBOUND', `检索状态 ${result.status}（${named}）没有可依赖的命中：不为填满结果而制造 ContextManifest`, { status: result.status, gaps: result.gaps ?? [] });
  }
  // 未裁决冲突与失效引用不得进入清单。H01 的 fragment 契约没有冲突/失效承载位（schema 冻结，
  // 不新造权限体系也不改共享 schema），所以桥接的诚实动作是具名拒绝、把状态交还调用方：
  // 冲突由有效任务权威规则裁决，失效引用由调用方核对新快照后重新检索——都不由桥接悄悄放行。
  if (result.status === RETRIEVAL_STATUS.CONFLICT || result.status === RETRIEVAL_STATUS.STALE) {
    const detail = result.status === RETRIEVAL_STATUS.CONFLICT
      ? (result.conflicts ?? []).map(conflict => `共享词项「${conflict.conflictKey}」：${conflict.candidates.map(candidate => `${candidate.sourceId}=${candidate.authority}`).join('，')}`).join('；')
      : result.hits.filter(hit => hit.stale).map(hit => `${hit.sourceId}/${hit.locator} 旧摘要 ${hit.previousSha256} ≠ 现读 ${hit.snapshot.sha256}`).join('；');
    throw new PackFailure('CONTRACT_UNBOUND', `检索状态 ${result.status} 未解决，不能桥接成无条件可用清单：${detail || '（无明细）'}。冲突交由有效任务权威规则裁决、失效引用由调用方核对新快照后重新检索`, { status: result.status, conflicts: result.conflicts ?? [], staleHits: result.hits.filter(hit => hit.stale) });
  }
}

// 原始内容绑定（ROOT-181）：把"命中内容 / 来源 / 授权实例"固化为不可篡改摘要，私有绑定到结果对象
// （resultBinding，WeakMap）。它覆盖真正进入 H01 承重清单的字段——来源身份、定位、可用性、权威、项目、
// 范围、允许用途、内容字节摘要，以及本次授权实例（index.digest / 允许与排除的来源集合）——所以命中被替换
// （transplantIntoLocal）或摘要被篡改（rebrandAndTamper）都会让重算摘要失配。
export function bindingOf(result) {
  const index = (result && result.index) ?? {};
  return crypto.createHash('sha256').update(JSON.stringify({
    hits: (result.hits ?? []).map(hit => ({
      sourceId: hit.sourceId,
      locator: hit.locator,
      availability: hit.availability,
      authority: hit.authority,
      project: hit.project,
      scope: Array.isArray(hit.scope) ? [...hit.scope] : hit.scope,
      permittedUse: Array.isArray(hit.permittedUse) ? [...hit.permittedUse] : hit.permittedUse,
      snapshot: hit.snapshot ? { sha256: hit.snapshot.sha256, bytes: hit.snapshot.bytes } : null,
      statement: hit.statement ?? null,
      position: hit.position ?? null,
    })),
    indexDigest: index.digest ?? null,
    indexSources: (index.sources ?? []).map(source => ({
      id: source.id, project: source.project, scope: source.scope,
      authority: source.authority, readable: source.readable, files: source.files,
    })),
    indexExcluded: (index.excluded ?? []).map(entry => ({ id: entry.id, code: entry.code })),
  })).digest('hex');
}

// 内容绑定校验（ROOT-181）：公开桥与受控消费接点在格式化前调用。结果必须是本模块 finalize 真实签发（有
// 绑定）且当前命中/来源/授权实例与签发时完全一致；否则视为内容被替换或摘要被篡改，拒绝承重（IDENTITY_MISMATCH）。
export function assertBindingIntact(result) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.hits)) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', '内容绑定校验只接受本模块 finalize 真实签发的结果对象', { result: typeof result });
  }
  const stored = resultBinding.get(result);
  if (typeof stored !== 'string') {
    throw new PackFailure('AUTHORIZATION_REQUIRED', '结果对象无本模块签发的内容绑定：不接受未知/克隆/伪造对象', { result: typeof result });
  }
  const current = bindingOf(result);
  if (current !== stored) {
    throw new PackFailure('IDENTITY_MISMATCH', '结果命中内容/来源/授权实例与 finalize 时签发的原始内容绑定不符：不得按原身份生成承重清单（命中可能被替换或摘要被篡改）', { expected: stored, actual: current });
  }
}

// 把"已经过信任判定"的检索结果转成 H01 承重清单。本函数本身带信任门槛：仅接受本模块 finalize 真实
// 签发的本地非受控结果（以私有身份登记 issuedLocal 为准，不采信任何可篡改载荷布尔）。受控结果必须经
// controlled.consumeResult 重判后另行生成清单，绝不从本路径放行（ROOT-171：导出它不等同于公开后门——
// 它是有条件门禁：受控/克隆/伪造对象都不在 issuedLocal，调用即拒）。
export function buildContextManifest(result, options = {}) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.hits)) {
    throw new PackFailure('ARGUMENT_INVALID', 'buildContextManifest 只接受 search() 返回的结果对象', { result: typeof result });
  }
  // 信任门槛：仅本模块 finalize 真实签发的本地非受控结果可被格式化（以私有 WeakSet 身份登记为准）。
  // 受控结果（在 issuedControlled、已移出 issuedLocal）、克隆/伪造/未知对象都不在 issuedLocal → 明确拒。
  if (!issuedLocal.has(result)) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', 'buildContextManifest 仅接受本适配器真实签发的本地非受控结果（受控/克隆/伪造对象一律拒，不采信任何载荷标记）', { controlled: result && result.__controlled === true });
  }
  // ROOT-181：内容绑定校验——命中内容/来源/授权实例必须与 finalize 时一致（护"里"，不只护壳）。
  assertBindingIntact(result);
  const { taskId, projectId, revision = 1, ruleVersion = null, manifestId = null, observedAt = null } = options;
  for (const field of ['taskId', 'projectId']) {
    if (typeof options[field] !== 'string' || !options[field].trim()) {
      throw new PackFailure('ARGUMENT_INVALID', `buildContextManifest 需要 ${field}：清单必须对得上一个任务与项目`, { field });
    }
  }
  if (!Number.isInteger(revision) || revision < 1) {
    throw new PackFailure('ARGUMENT_INVALID', 'revision 必须是 ≥1 的整数', { revision });
  }
  assertManifestable(result);
  const fragments = result.hits.map(hit => contextFragmentFromHit(hit, { observedAt, ruleVersion }));
  const duplicate = fragments.map(fragment => fragment.fragmentId).filter((id, index, all) => all.indexOf(id) !== index);
  if (duplicate.length) {
    throw new PackFailure('CONTRACT_UNBOUND', `同一批命中产生重复 fragmentId：${[...new Set(duplicate)].join('，')}；身份歧义即拒绝，不按顺序择一`, { duplicate: [...new Set(duplicate)] });
  }
  // 复用 H01 的既有入口：契约校验、摘要计算、默认 manifestId 都不在这里重做一遍。
  return contextManifestOf({ projectId, taskId, revision, ruleVersion, manifestId, fragments });
}

export function contextManifestFromRetrieval(result, options = {}) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.hits)) {
    throw new PackFailure('ARGUMENT_INVALID', 'contextManifestFromRetrieval 只接受 search() 返回的结果对象', { result: typeof result });
  }
  // 公开桥只服务本模块 finalize 真实签发的本地非受控结果：信任以私有身份登记（issuedLocal）为准，
  // 不采信任何可篡改载荷布尔（__local/__controlled/__revalidated 等）。受控结果（已移出 issuedLocal）
  // 一律拒——必须经 controlled.consumeResult 重判后生成承重清单。克隆/伪造/未知对象不在登记中→明确拒。
  if (!issuedLocal.has(result)) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', 'contextManifestFromRetrieval 只接受本适配器真实签发的本地非受控结果（受控/克隆/伪造/未知对象一律拒，不采信任何载荷标记）', { controlled: result && result.__controlled === true });
  }
  return buildContextManifest(result, options);
}

// ── 受控结果身份判定（ROOT-181）：受控消费接点的信任以本模块私有 WeakSet（issuedControlled）为准 ──────
// 不再提供把"本地壳"重新认领成受控的公开能力（claimControlled 已移除）：受控身份只能由受控模式适配器在
// finalize 时真实签发，杜绝任意重分类 / 篡改摘要后绕过（rebrandAndTamper）。isControlledResult 仅判定身份
// （不格式化），供 controlled.consumeResult 拒绝 clone/未知/伪造对象。
export function isControlledResult(result) {
  return issuedControlled.has(result);
}

// ── packages/design-research 既有语料的来源声明 ──────────────────────────────────
// 域与检索列直接复用 scripts/core.py 的 CSV_CONFIG（那里驱动英文/CSV 入口）：
// adapter 只读同一批字节、沿用同一套搜索列语义，不修改那份配置。
export const DESIGN_RESEARCH_CSV_CONFIG = Object.freeze({
  style: { file: 'styles.csv', searchColumns: ['Style ID', 'Style Category', 'Aliases', 'Keywords', 'Best For', 'Type', 'AI Prompt Keywords'], identityColumns: ['Style ID', 'Style Category'] },
  color: { file: 'colors.csv', searchColumns: ['Product Type', 'Notes'], identityColumns: ['Product Type'] },
  chart: { file: 'charts.csv', searchColumns: ['Data Type', 'Keywords', 'Best Chart Type', 'When to Use', 'When NOT to Use', 'Accessibility Notes'], identityColumns: ['Data Type', 'Best Chart Type'] },
  landing: { file: 'landing.csv', searchColumns: ['Pattern ID', 'Pattern Name', 'Aliases', 'Keywords', 'Conversion Optimization', 'Section Order'], identityColumns: ['Pattern ID', 'Pattern Name'] },
  product: { file: 'products.csv', searchColumns: ['Product Type', 'Keywords', 'Primary Style Recommendation', 'Key Considerations'], identityColumns: ['Product Type'] },
  ux: { file: 'ux-guidelines.csv', searchColumns: ['Category', 'Issue', 'Description', 'Platform'], identityColumns: ['Category', 'Issue'] },
  typography: { file: 'typography.csv', searchColumns: ['Font Pairing Name', 'Category', 'Mood/Style Keywords', 'Best For', 'Heading Font', 'Body Font'], identityColumns: ['Font Pairing Name'] },
  icons: { file: 'icons.csv', searchColumns: ['Category', 'Icon Name', 'Keywords', 'Best For', 'Library'], identityColumns: ['Category', 'Icon Name'] },
  gsap: { file: 'motion.csv', searchColumns: ['Category', 'Intensity Tier', 'Keywords', 'Trigger'], identityColumns: ['Category', 'Intensity Tier'] },
  react: { file: 'react-performance.csv', searchColumns: ['Category', 'Issue', 'Keywords', 'Description'], identityColumns: ['Category', 'Issue'] },
  web: { file: 'app-interface.csv', searchColumns: ['Category', 'Issue', 'Keywords', 'Description'], identityColumns: ['Category', 'Issue'] },
  'google-fonts': { file: 'google-fonts.csv', searchColumns: ['Family', 'Category', 'Stroke', 'Classifications', 'Keywords', 'Subsets', 'Designers'], identityColumns: ['Family'] },
});

export function designResearchCsvSource(root, domain, over = {}) {
  const config = DESIGN_RESEARCH_CSV_CONFIG[domain];
  if (!config) throw new PackFailure('ARGUMENT_INVALID', `未知 design-research 域：${domain}`, { domain });
  return {
    id: over.id ?? `design-research-${domain}`,
    kind: 'csv',
    root,
    include: [config.file],
    searchColumns: config.searchColumns,
    identityColumns: config.identityColumns,
    authority: over.authority ?? 'REFERENCE_MATERIAL',
    project: over.project ?? 'design-research',
    scope: over.scope ?? ['design-method'],
    permittedUse: over.permittedUse ?? ['RESEARCH', 'SPECIFICATION'],
  };
}

// 引用核验：把「当时引用的快照」对回当前字节，给出可引/已失效/不可核验三态。
export function assertCitation(index, { sourceId, locator, sha256 }) {
  const source = index.sources.find(candidate => candidate.id === sourceId);
  if (!source) throw new PackFailure('SOURCE_UNVERIFIED', `资料集合 ${sourceId} 不在本次索引里`, { sourceId });
  if (!source.readable) {
    return { status: 'SOURCE_UNAVAILABLE', reason: source.unavailableReason ?? '来源不可读', sourceId, locator };
  }
  const file = source.files.find(candidate => candidate.locator === locator);
  if (!file) {
    return { status: 'CITATION_UNVERIFIABLE', reason: `当前位置没有 ${locator}：证据位置无法再核对`, sourceId, locator };
  }
  if (file.sha256 === sha256) return { status: 'RECORDED', snapshot: { sha256: file.sha256, bytes: file.bytes }, sourceId, locator };
  return {
    status: 'STALE',
    reason: `同路径内容已变化：引用摘要 ${sha256} ≠ 现读 ${file.sha256}，旧引用失效`,
    previousSha256: sha256,
    snapshot: { sha256: file.sha256, bytes: file.bytes },
    sourceId,
    locator,
  };
}
