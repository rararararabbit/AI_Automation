// 能力调用协议：请求与结果信封的 schema 常量，以及"这份信封到底是不是回答这一次请求"的绑定核验。
// 两条入口（同步 callCapability 与异步 callCapabilityAsync）共用同一份判定，所以协议也只能住一处：
// 一旦两边各写一份常量，换协议版本时就会有一边悄悄留在旧版本上。
import { upgradeProtocolId } from './legacy-compat.mjs';

export const REQUEST_SCHEMA = 'yondesign.capability-request/v1';
export const RESULT_SCHEMA = 'yondesign.capability-result/v1';

export const PROTOCOL = Object.freeze({
  MISMATCH: 'ENVELOPE_MISMATCH',
  SCHEMA: 'SCHEMA_INVALID',
});

// 绑定核验：信封必须说清"我在回答哪个能力、哪次请求、哪个 Pack"。
// 任何一项对不上都不是"答案不好"，而是"这不是这次的答案"——那种情况下把它的结论记成本次的 PASS/FAIL 都是伪报。
export function assertEnvelopeBinding(envelope, { capability, pack, requestSha256 } = {}) {
  const mismatch = (message, details = null) => ({ ok: false, code: PROTOCOL.MISMATCH, message, ...(details ? { details } : {}) });
  if (!envelope || typeof envelope !== 'object') return { ok: false, code: PROTOCOL.SCHEMA, message: '结果信封不是对象' };
  if (upgradeProtocolId(envelope.schemaVersion) !== RESULT_SCHEMA) return { ok: false, code: PROTOCOL.SCHEMA, message: `结果信封协议不是 ${RESULT_SCHEMA}，实得 ${String(envelope.schemaVersion)}` };
  if (envelope.capability !== capability) return mismatch(`信封回答的能力是 ${String(envelope.capability)}，本次请求的是 ${capability}`, { capability, envelopeCapability: envelope.capability ?? null });
  if (pack && envelope.packId && envelope.packId !== pack.manifest.id) return mismatch(`信封来自 Pack ${envelope.packId}，本次调的是 ${pack.manifest.id}`, { packId: pack.manifest.id, envelopePackId: envelope.packId });
  if (pack && pack.manifest.version && envelope.packVersion && envelope.packVersion !== pack.manifest.version) {
    return mismatch(`信封版本 ${envelope.packVersion} 与登记的 Pack 版本 ${pack.manifest.version} 不一致`, { envelopePackVersion: envelope.packVersion });
  }
  if (!envelope.inputSha256) return mismatch('信封没有 inputSha256：无法证明它回答的是这次请求');
  if (String(envelope.inputSha256) !== String(requestSha256)) {
    return mismatch(`信封绑定的请求摘要与本次不符（信封 ${String(envelope.inputSha256).slice(0, 12)}… ≠ 本次 ${String(requestSha256).slice(0, 12)}…）`, { envelopeInputSha256: envelope.inputSha256, requestSha256 });
  }
  if (!['OK', 'FAIL', 'UNSUPPORTED'].includes(envelope.status)) return { ok: false, code: PROTOCOL.SCHEMA, message: `结果 status ${String(envelope.status)} 不在协议集合里` };
  return { ok: true, code: null, message: null };
}
