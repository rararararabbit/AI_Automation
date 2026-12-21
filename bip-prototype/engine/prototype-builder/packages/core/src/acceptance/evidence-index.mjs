// 7.4／7.7：证据索引——把"实际页面、HTTP MIME、资源来源、响应字节摘要"记成能对回字节的条目，
// 并把最终落地 pageId 与候选绑定。这里定的规矩是：状态码 200、头部版本号、文件清单、
// 或者"可信控制台能打开"都不足以证明一份产品页合格，必须是这次真收到的响应字节＋渲染判据。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const EVIDENCE_INDEX_SCHEMA = 'yondesign.acceptance-evidence-index/v1';

export const EVIDENCE = Object.freeze({
  SHAPE: 'EVIDENCE_INDEX_SHAPE_INVALID',
  TRUST: 'EVIDENCE_NOT_TRUSTWORTHY',
  MISSING: 'EVIDENCE_FILE_MISSING',
  DRIFT: 'EVIDENCE_BYTES_DRIFT',
  STALE: 'EVIDENCE_STALE',
});

export class EvidenceFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'EvidenceFailure';
    this.code = code;
    this.details = details;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
// 稳定序列化必须递归处理嵌套对象。用 JSON.stringify 的 key 数组当 replacer 会在**每一层**做过滤：
// 顶层之外的字段（正是 rows 里 url／status／mimeType／响应摘要这些）会被全部剔掉，
// 于是两份内容完全不同的索引算出同一个摘要——摘要就成了常数。
const canonical = value => {
  const sort = node => {
    if (Array.isArray(node)) return node.map(sort);
    if (node && typeof node === 'object') return Object.fromEntries(Object.keys(node).sort().map(key => [key, sort(node[key])]));
    return node;
  };
  return JSON.stringify(sort(value));
};

// requests 信封来自 Pack 侧那份共享 collector（由调用方把它导出的记录原样递进来）。
// Core 只吃普通字段，不认任何具体 Pack 的路径或包名：换一个 Pack 也照样能用。
export function indexRequests(requests, { evidenceDir, attemptId } = {}) {
  if (!Array.isArray(requests)) throw new EvidenceFailure(EVIDENCE.SHAPE, 'requests 必须是数组：缺 collector 不等于"没有请求"，要显式给空数组');
  const rows = requests.map(entry => {
    const url = String(entry?.url ?? '');
    if (!url) throw new EvidenceFailure(EVIDENCE.SHAPE, `请求条目缺 url：${JSON.stringify(entry)}`);
    if (!Number.isInteger(entry?.status)) throw new EvidenceFailure(EVIDENCE.SHAPE, `请求 ${url} 没有整数状态码：不能按"应该有 200"记账`, { status: entry?.status ?? null });
    const bytes = Buffer.isBuffer(entry?.body) ? entry.body : Buffer.from(String(entry?.body ?? ''), 'utf8');
    return {
      url,
      status: entry.status,
      // 来源分类只看这次实测的字段，不猜：谁给的、从哪个 origin、是不是缓存。
      origin: entry.origin ?? new URL(url).origin ?? null,
      resourceType: entry.resourceType ?? null,
      fromServiceWorker: entry.fromServiceWorker === true,
      mimeType: String(entry?.mimeType ?? entry?.headers?.['content-type'] ?? '').split(';')[0].trim() || null,
      responseBytes: bytes.length,
      responseSha256: sha256(bytes),
      ...(entry?.failure ? { failure: String(entry.failure) } : {}),
    };
  });
  const digest = sha256(canonical({ schema: EVIDENCE_INDEX_SCHEMA, attemptId: attemptId ?? null, rows }));
  const written = [];
  if (evidenceDir) {
    fs.mkdirSync(evidenceDir, { recursive: true });
    const file = path.join(evidenceDir, `requests-${digest.slice(0, 16)}.json`);
    if (!fs.existsSync(file)) fs.writeFileSync(file, `${JSON.stringify({ schemaVersion: EVIDENCE_INDEX_SCHEMA, attemptId: attemptId ?? null, rows }, null, 2)}\n`);
    written.push({ path: file, sha256: sha256(fs.readFileSync(file)), bytes: fs.statSync(file).size });
  }
  return { digest, rows, files: written };
}

// 可信度判定：200 与"能打开"不是合格证明；要看这次是否真渲染了产品契约要的那几样。
export function assertTrustworthy({ requests, rendered, consoleErrors = [], pageId, candidateId, reference }) {
  const ok200 = requests.length > 0 && requests.every(row => row.status === 200 && !row.failure);
  const reasons = [];
  if (!ok200) reasons.push(`有请求不是 200 或带失败：${JSON.stringify(requests.filter(row => row.status !== 200 || row.failure).map(row => ({ url: row.url, status: row.status, failure: row.failure ?? null })).slice(0, 5))}`);
  if (!rendered?.rootMounted) reasons.push('产品根节点没挂载：状态码 200 不代表页面渲染出来了');
  if (!rendered?.pageId || rendered.pageId !== pageId) reasons.push(`落地页身份与必验页不一致（实测 ${String(rendered?.pageId)}，要求 ${pageId}）：换一页跑绿不能替这一页签字`);
  if (!rendered?.contractDigest || !reference || rendered.contractDigest !== reference.digest) reasons.push('没有对回参考契约摘要：只看"版本号在头部里"不构成合格证明');
  if (consoleErrors.length) reasons.push(`控制台有 ${consoleErrors.length} 条错误：可打开的页面仍然可能是坏的`);
  if (reasons.length) throw new EvidenceFailure(EVIDENCE.TRUST, `不能把这次运行记成产品页合格：${reasons.join('；')}`, { reasons, candidateId, pageId });
  return { ok: true, candidateId, pageId, evidenceDigest: sha256(canonical({ requests: requests.map(row => row.responseSha256), rendered, reference: reference?.digest ?? null })) };
}

// 读取侧的三态：文件在不在、字节是否漂移、依据是否已过期。"文件存在"永远不等于"可用"。
// 整体结论要能被核：形状不合法、清单为空、缺件、漂移、过期任一存在都不给 VERIFIED——
// 单项 MALFORMED 折成整体 VERIFIED 等于让一条写坏了的登记自己证明自己。
export function readEvidence({ files, currentBinding = null, observedBinding = null }) {
  if (!Array.isArray(files)) return { state: EVIDENCE.SHAPE, checked: [], stale: false, changed: [], reason: 'files 必须是数组：没递清单不等于清单为空' };
  const checked = files.map(entry => {
    if (!entry?.path || !/^[0-9a-f]{64}$/.test(String(entry.sha256 ?? ''))) return { ...entry, state: 'MALFORMED', reason: `索引项本身形状不对（path ${String(entry?.path ?? '')} ／ sha256 ${String(entry?.sha256 ?? '')}）` };
    if (!path.isAbsolute(entry.path)) return { ...entry, state: 'MALFORMED', reason: `登记的证据路径必须是绝对路径：${entry.path}` };
    if (!fs.existsSync(entry.path)) return { path: entry.path, state: 'MISSING', reason: '登记的证据文件不在盘上' };
    const bytes = fs.readFileSync(entry.path);
    if (sha256(bytes) !== entry.sha256) return { path: entry.path, state: 'DRIFT', reason: `字节与索引摘要不符（索引 ${String(entry.sha256).slice(0, 12)}…）` };
    return { path: entry.path, state: 'VERIFIED', bytes: bytes.length };
  });
  const stale = currentBinding && observedBinding && currentBinding.digest !== observedBinding.digest;
  const state = !files.length ? EVIDENCE.MISSING
    : stale ? EVIDENCE.STALE
    : checked.some(row => row.state === 'MALFORMED') ? EVIDENCE.SHAPE
    : checked.some(row => row.state === 'MISSING') ? EVIDENCE.MISSING
    : checked.some(row => row.state === 'DRIFT') ? EVIDENCE.DRIFT
    : 'VERIFIED';
  return {
    state,
    checked,
    stale,
    reason: !files.length ? '索引里一份证据都没有：空清单不能被判成"全部可核"' : null,
    changed: stale ? ['toolDigest', 'policyDigest', 'inputDigest', 'sourceDigests'].filter(field => canonical(currentBinding[field]) !== canonical(observedBinding[field])) : [],
  };
}
