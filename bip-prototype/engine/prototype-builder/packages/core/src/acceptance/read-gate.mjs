// 7.7「受信调用方的自有门禁封装」：在既有 acceptanceGate 之上加一层身份归属校验。
//
// 设计边界（与 ROOT 指令一致）：
// · 只读取，不改写 RunStore、不开第二库；所有"这一档到底过没过"的判据仍由 acceptanceGate 给出，
//   本封装只额外证明两件事：
//     (1) 调用方声明的 project／task／revision／attempt 在库里真实归属一致，且针对当前修订；
//     (2) 最新那次 verification 事件的候选／版本／摘要三类身份，与调用方预期逐字一致。
// · 缺任何一类身份（遗留事件）一律 fail-closed，不让旧 PASS 借身份缺位蒙混过门。
// · 永远只读 seq DESC LIMIT 1 的最新事件，不回溯去找更老的 PASS。
//
// 快照一致性（本轮加固）：先读 identity 事件、再调 acceptanceGate 重读，两次 SELECT 之间若被真实
// 第二连接插入新 FAIL／改动当前修订，会把"旧身份＋新判据"拼起来。因此在本封装里做前后水位校验：
//   · 重读之后的最新 verification.recorded seq（eventSeqAfter）必须与已核验的 event.seq 一致，且
//     acceptanceGate 返回的 gate.seq 必须等于 event.seq —— 否则 SNAPSHOT 拒（事件在读取窗口内移动）；
//   · 重读之后的 tasks.current_revision 必须与归属核验时的一致 —— 否则 SNAPSHOT 拒（修订在窗口内移动）。
// 只读取、不写业务状态、不改 execute／schema；不持有长事务（否则会与真实第二连接探针相互阻塞）。
//
// 身份承诺逐字匹配（本轮加固）：candidateId／matrixVersion 按事件原值与调用方预期逐字比较，不做 trim；
// 任何边缘空白都属于身份的一部分，必须由调用方预期逐字给出，绝不折成"同一身份"。matrixDigest 仍按
// 生产者契约要求 64 位小写十六进制严格匹配（空白/非法 → 视为缺身份 fail-closed）。
//
// 受信调用方（CLI／服务）必须显式给出完整的归属坐标＋预期身份；这些预期来自可信来源
// （登记矩阵文档／派发清单），而非来自事件本身——否则就成了自己给自己签字。
//
// 源血缘由 execute.mjs 维护；本模块不修改 cli／routes／broker／schema。
import { acceptanceGate } from './execute.mjs';

export const OWNED_GATE = Object.freeze({
  INPUT: 'OWNED_GATE_INPUT_INCOMPLETE',
  OWNERSHIP: 'OWNED_GATE_OWNERSHIP_MISMATCH',
  NO_EVENT: 'OWNED_GATE_NO_VERIFICATION_EVENT',
  LEGACY: 'OWNED_GATE_LEGACY_IDENTITY_MISSING',
  IDENTITY: 'OWNED_GATE_IDENTITY_MISMATCH',
  SNAPSHOT: 'OWNED_GATE_SNAPSHOT_MOVED',
});

export class OwnedGateFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'OwnedGateFailure';
    if (typeof code !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(code)) throw new TypeError(`OwnedGateFailure 需要一个 SCREAMING_SNAKE 码，收到 ${JSON.stringify(code)}`);
    this.code = code;
    this.details = details;
  }
}

const DIGEST_RE = /^[0-9a-f]{64}$/;
const isNonEmptyRaw = value => typeof value === 'string' && value.length > 0;

// 生产者契约（来自 recordMatrixVerdict：payload 原样落库，不做 trim）：
//   candidateId／matrixVersion 是任意字符串（原样），matrixDigest 为 64 位小写十六进制。
// 本封装对 candidateId／matrixVersion 逐字提取，绝不 trim；digest 按 64-hex 严格判定（空白/非法 → null）。
function extractEventIdentity(payload) {
  const candidateId = typeof payload?.candidateId === 'string' ? payload.candidateId : null;
  const matrixVersion = typeof payload?.matrixVersion === 'string' ? payload.matrixVersion : null;
  const matrixDigest = (typeof payload?.matrixDigest === 'string' && DIGEST_RE.test(payload.matrixDigest)) ? payload.matrixDigest : null;
  return { candidateId, matrixVersion, matrixDigest };
}

// 受信调用方必须显式给出完整的归属坐标＋预期身份；缺项或形态不合法 → 直接拒（不替调用方补全）。
// 注：project／task／attempt 为归属定位键，对调用方输入做 trim 归一（不改写库、仅用于定位）；
// 而 candidateId／matrixVersion／matrixDigest 是矩阵身份，必须逐字（不 trim）匹配事件原值。
function requireTrustedInputs(args = {}) {
  const { projectId, taskId, revision, attemptId, candidateId, matrixVersion, matrixDigest } = args;
  const errors = [];
  if (!isNonEmptyRaw(projectId)) errors.push('projectId');
  if (!isNonEmptyRaw(taskId)) errors.push('taskId');
  if (!Number.isInteger(revision) || revision < 1) errors.push('revision');
  if (!isNonEmptyRaw(attemptId)) errors.push('attemptId');
  // 身份字段逐字要求：空串（即便全空白）都视为未提供。
  if (!isNonEmptyRaw(candidateId)) errors.push('candidateId');
  if (!isNonEmptyRaw(matrixVersion)) errors.push('matrixVersion');
  if (typeof matrixDigest !== 'string' || !DIGEST_RE.test(matrixDigest)) errors.push('matrixDigest');
  if (errors.length) {
    throw new OwnedGateFailure(OWNED_GATE.INPUT, `受信调用方未提供合法归属／身份：${errors.join('、')}（缺项或形态不合法时不予放行）`, { errors });
  }
  return {
    projectId: projectId.trim(),
    taskId: taskId.trim(),
    revision,
    attemptId: attemptId.trim(),
    candidateId, // 逐字，不 trim
    matrixVersion, // 逐字，不 trim
    matrixDigest, // 严格 64-hex，无 trim 必要
  };
}

function readLatestVerificationSeq(db, attemptId) {
  const row = db.prepare("SELECT seq FROM events WHERE attempt_id = ? AND kind = 'verification.recorded' ORDER BY seq DESC LIMIT 1").get(attemptId);
  return row ? row.seq : null;
}

function readCurrentRevision(db, projectId, taskId) {
  const row = db.prepare('SELECT current_revision AS currentRevision FROM tasks WHERE project_id = ? AND task_id = ?').get(projectId, taskId);
  return row ? row.currentRevision : null;
}

// 受信调用方自有门禁：核验归属＋当前修订＋最新事件身份，再委托既有 acceptanceGate 给门禁事实，
// 最后用前后水位校验保证"被核验身份的事件"与"给出判据的事件"是同一份（gate.seq === event.seq），
// 且当前修订在读取窗口内未变——否则明确拒绝，绝不把旧身份与新判据拼接。
// 任何硬失败（输入缺项／归属不符／缺事件／遗留缺身份／身份不匹配／快照移动）一律抛 OwnedGateFailure（fail-closed）。
//
// 参数 interleave（仅测试用 seam，生产调用不应传入）：在"身份读取"与"acceptanceGate 重读"之间同步执行，
// 用于真实第二连接确定性地插入新 FAIL／改动当前修订，从而验证快照一致性拒绝路径；生产路径不传、无副作用。
export function ownedAcceptanceGate(store, args = {}) {
  if (!store?.db) throw new OwnedGateFailure(OWNED_GATE.INPUT, '封装需要 RunStore：没有库就无法核验归属与身份');
  const { interleave, ...rest } = args;
  const trusted = requireTrustedInputs(rest);

  // (1) 归属核验：attempt 真实存在且坐标与声称一致，且针对当前修订。
  const attempt = store.db.prepare('SELECT attempt_id AS attemptId, project_id AS projectId, task_id AS taskId, revision FROM stage_attempts WHERE attempt_id = ?').get(trusted.attemptId);
  if (!attempt) {
    throw new OwnedGateFailure(OWNED_GATE.OWNERSHIP, `attempt ${trusted.attemptId} 不在库里：不能对一次没发生的执行签字`, { attemptId: trusted.attemptId });
  }
  if (attempt.projectId !== trusted.projectId || attempt.taskId !== trusted.taskId) {
    throw new OwnedGateFailure(OWNED_GATE.OWNERSHIP, `attempt ${trusted.attemptId} 的归属是 ${attempt.projectId}/${attempt.taskId}，与调用方声明的 ${trusted.projectId}/${trusted.taskId} 不符：跨项目同名任务不能顶替`, { actual: { projectId: attempt.projectId, taskId: attempt.taskId }, claimed: { projectId: trusted.projectId, taskId: trusted.taskId } });
  }
  if (attempt.revision !== trusted.revision) {
    throw new OwnedGateFailure(OWNED_GATE.OWNERSHIP, `attempt ${trusted.attemptId} 登记在修订 ${attempt.revision}，调用方声明的修订是 ${trusted.revision}：换修订的结论不能贴过来`, { actual: attempt.revision, claimed: trusted.revision });
  }
  const task = store.db.prepare('SELECT current_revision AS currentRevision, state FROM tasks WHERE project_id = ? AND task_id = ?').get(trusted.projectId, trusted.taskId);
  if (!task) {
    throw new OwnedGateFailure(OWNED_GATE.OWNERSHIP, `任务 ${trusted.projectId}/${trusted.taskId} 在库里不存在：所属任务都无法定位，谈不上当前修订`, { projectId: trusted.projectId, taskId: trusted.taskId });
  }
  if (task.currentRevision !== trusted.revision) {
    throw new OwnedGateFailure(OWNED_GATE.OWNERSHIP, `调用方声明的修订 ${trusted.revision} 不是任务 ${trusted.projectId}/${trusted.taskId} 的当前修订（实际 ${task.currentRevision}）：门禁只对当前修订有效，旧修订的结论不默认有效`, { claimed: trusted.revision, current: task.currentRevision });
  }
  const revisionBefore = task.currentRevision;

  // (2) 只读最新一次 verification.recorded 事件（seq DESC LIMIT 1），不回溯更老的 PASS。
  const event = store.db.prepare("SELECT seq, payload_json FROM events WHERE attempt_id = ? AND kind = 'verification.recorded' ORDER BY seq DESC LIMIT 1").get(trusted.attemptId);
  if (!event) {
    throw new OwnedGateFailure(OWNED_GATE.NO_EVENT, `attempt ${trusted.attemptId} 还没有矩阵判据事件：没有结论不等于通过`, { attemptId: trusted.attemptId });
  }
  const payload = JSON.parse(event.payload_json);

  // (3) 身份契约核验：三类身份都必须按生产者契约存在且逐字匹配预期（candidate／version 不做 trim）。
  const { candidateId: evCandidate, matrixVersion: evVersion, matrixDigest: evDigest } = extractEventIdentity(payload);
  if (evCandidate === null || evVersion === null || evDigest === null) {
    // 遗留事件（缺候选／版本／摘要任一）→ fail-closed，即便 verdict 是 PASS 也不放行。
    throw new OwnedGateFailure(OWNED_GATE.LEGACY, `最新 verification 事件（seq ${event.seq}）缺少完整的候选／版本／摘要身份（candidateId=${JSON.stringify(payload.candidateId)}、matrixVersion=${JSON.stringify(payload.matrixVersion)}、matrixDigest=${JSON.stringify(payload.matrixDigest)}）：遗留事件无从确认身份，fail-closed`, { seq: event.seq, missing: { candidateId: evCandidate === null, matrixVersion: evVersion === null, matrixDigest: evDigest === null } });
  }
  const mismatched = [];
  if (evCandidate !== trusted.candidateId) mismatched.push('candidateId');
  if (evVersion !== trusted.matrixVersion) mismatched.push('matrixVersion');
  if (evDigest !== trusted.matrixDigest) mismatched.push('matrixDigest');
  if (mismatched.length) {
    throw new OwnedGateFailure(OWNED_GATE.IDENTITY, `最新 verification 事件身份与调用方预期不符（${mismatched.join('、')}）：旧身份不能被复用或顶替`, {
      mismatched,
      seq: event.seq,
      expected: { candidateId: trusted.candidateId, matrixVersion: trusted.matrixVersion, matrixDigest: `${trusted.matrixDigest.slice(0, 12)}…` },
      observed: { candidateId: evCandidate, matrixVersion: evVersion, matrixDigest: `${evDigest.slice(0, 12)}…` },
    });
  }

  // (4) 身份齐备且与预期一致：把判据交给既有 acceptanceGate（它只读同一份事件）。
  //     interleave 仅在测试时用于在两次 SELECT 之间制造真实的第二连接写入，以验证快照拒绝路径。
  if (typeof interleave === 'function') interleave();
  const gate = acceptanceGate(store, { attemptId: trusted.attemptId, matrixVersion: trusted.matrixVersion });

  // (5) 前后水位校验：保证"被核验身份的事件"与"给出判据的事件"是同一份，且修订未变。
  const eventSeqAfter = readLatestVerificationSeq(store.db, trusted.attemptId);
  const revisionAfter = readCurrentRevision(store.db, trusted.projectId, trusted.taskId);
  if (gate.seq !== event.seq || eventSeqAfter !== event.seq) {
    // 读取窗口内出现了新的 verification.recorded 事件：acceptanceGate 看到的是新事件，
    // 而被核验身份的是旧事件——把旧身份与新判据拼接是被禁止的，明确拒绝。
    throw new OwnedGateFailure(OWNED_GATE.SNAPSHOT, `身份读取（seq ${event.seq}）与门禁重读之间矩阵事件发生了变化（重读后最新 ${eventSeqAfter ?? 'none'}，gate.seq ${gate.seq}）：拒绝把旧身份与新判据拼接`, {
      kind: 'EVENT_MOVED',
      identitySeq: event.seq,
      gateSeq: gate.seq,
      latestSeqAfter: eventSeqAfter,
    });
  }
  if (revisionAfter !== revisionBefore) {
    // 读取窗口内当前修订被切换：原本针对旧修订的结论不再可信，明确拒绝。
    throw new OwnedGateFailure(OWNED_GATE.SNAPSHOT, `身份读取与门禁重读之间当前修订由 ${revisionBefore} 变为 ${revisionAfter}：拒绝把旧修订结论贴到新修订上`, {
      kind: 'REVISION_MOVED',
      before: revisionBefore,
      after: revisionAfter,
    });
  }

  return {
    owned: true,
    ownership: {
      projectId: trusted.projectId,
      taskId: trusted.taskId,
      revision: trusted.revision,
      attemptId: trusted.attemptId,
      currentRevision: task.currentRevision,
      matches: true,
    },
    identity: {
      candidateId: evCandidate,
      matrixVersion: evVersion,
      matrixDigest: evDigest,
      identityComplete: true,
      matched: true,
    },
    eventSeq: event.seq,
    gate,
    snapshot: {
      stable: true,
      identitySeq: event.seq,
      gateSeq: gate.seq,
      revision: revisionBefore,
    },
  };
}
