// Four gates, four verdicts. The shape deliberately has no path from "the command exited 0" to a
// gate status: a caller states what was actually checked, and anything not executed stays NOT_RUN
// with a reason. That is what stops a resource PASS from being read as a browser or design PASS.
import { PackFailure } from './errors.mjs';
import { validateAgainst } from './registry.mjs';

export const EVIDENCE_SCHEMA_VERSION = 'yondesign.validation-evidence/v1';
export const GATE_NAMES = ['core', 'product', 'adapter', 'runtime'];
export const GATE_STATUSES = ['PASS', 'FAIL', 'SKIPPED', 'UNSUPPORTED', 'NOT_RUN', 'BLOCKED'];

export function gate(status, scope, extra = {}) {
  if (!GATE_STATUSES.includes(status)) throw new Error(`未知门禁状态：${status}`);
  if (!scope || !scope.trim()) throw new Error('门禁必须声明本次结论覆盖的范围');
  if (status !== 'PASS' && !(extra.reason || '').trim()) throw new Error(`门禁 ${status} 必须给出原因，不能留空当作已处理`);
  if (status === 'PASS' && !(extra.verifier && extra.checkedAt)) throw new Error('PASS 必须登记执行者与执行时间');
  // A key holding undefined would be reported by validation as a wrong type rather than as absent.
  const clean = Object.fromEntries(Object.entries(extra).filter(([, value]) => value !== undefined));
  return { status, scope, ...clean };
}

export const notRun = (scope, reason) => gate('NOT_RUN', scope, { reason });
export const blocked = (scope, reason) => gate('BLOCKED', scope, { reason });

export function computeOverall(gates) {
  const statuses = GATE_NAMES.map(name => gates[name]?.status ?? 'NOT_RUN');
  const blocking = GATE_NAMES.filter(name => statuses[GATE_NAMES.indexOf(name)] !== 'PASS');
  const status = blocking.length === 0 ? 'PASS' : statuses.includes('FAIL') ? 'FAIL' : statuses.includes('BLOCKED') ? 'BLOCKED' : 'PARTIAL';
  return { status, computedFrom: [...GATE_NAMES], blocking, claimAllowed: status === 'PASS' };
}

export function assemble(evidence) {
  const full = {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    ...evidence,
    gates: evidence.gates,
  };
  full.overall = { ...(evidence.overall ?? {}), ...computeOverall(full.gates) };
  validateAgainst('validation-evidence.v1', full, 'validation-evidence');
  return full;
}

// Evidence arriving from outside must be recomputed, not believed: assemble() is authoritative, and
// this is the entry point for documents that were not produced here.
export function verifyEvidence(doc) {
  validateAgainst('validation-evidence.v1', doc, 'validation-evidence');
  const recomputed = computeOverall(doc.gates);
  const declared = doc.overall ?? {};
  const fields = ['status', 'claimAllowed'];
  const mismatched = fields.filter(field => declared[field] !== recomputed[field]);
  if (declared.blocking && JSON.stringify([...declared.blocking].sort()) !== JSON.stringify([...recomputed.blocking].sort())) mismatched.push('blocking');
  if (mismatched.length) {
    throw new PackFailure('SCHEMA_INVALID', `外部证据的 overall 与四层结论不一致（${mismatched.join(', ')}）：应为 ${recomputed.status} / claimAllowed=${recomputed.claimAllowed}`, { declared, recomputed });
  }
  return { ...doc, overall: recomputed };
}
