// H10 yd-ige：独立评审、接受与资格失效重判（ROOT-H10-RETURN-141 返修版）。
// 只新增/修订本文件与 schema，不动旧 decision-record v1 枚举、不改 store/migrations、
// 不改 registry/index、不新增第二套状态机；errors.mjs 已恢复 baseline，错误码定义在本模块。
//
// 返修要点（相对 run1）：
// · 不再写共享业务表 review_records / acceptance_records：不完整落库不是接受权威。
// · 不再维护独立 revocation JSONL 权威：撤销由授权主体在记录副本上标注 revokedAt/revokedBy，
//   重判消费该事实；测试证据可落盘（调用方自持），但文件不是接受权威。
// · 矩阵结论只绑定具体事件 seq（既有验收入口 recordMatrixVerdict 产生的 verification.recorded），
//   不返回/不引用全部旧结论：任一历史 PASS 不能掩盖当前新 FAIL。
// · rejudgeQualification 消费 TaskSpec（revisions.spec_digest）与 currentRevision（tasks.current_revision），
//   复读磁盘证据、重验 grant 使用点，currentManifestDigest 真实比对；摘要变化/撤销/过期/错修订/新 FAIL
//   均不授予资格。
//
// 语义要点：
// · 独立评审必须由区别于候选生成者的已标识主体实际完成；生成者自评、未读输入的署名一律不成立。
// · 评审绑定 taskId/revision、候选 manifest、矩阵（具体事件）、来源与证据版本；错候选/失效资料/缺验收/不可核证据 → 拒。
// · 条件接受保留未满足条件与复验要求：未满足时不显示为无条件接受，也不自动授予生产资格。
// · 候选内容/来源/证据/授权变化或撤销 → 旧接受保留历史但不适用新版本，当前资格重判。
import crypto from 'node:crypto';
import { validateAgainst } from '../registry.mjs';
import { checkGrant } from '../context/action-grant.mjs';
import { readTask } from '../task-runtime/store.mjs';
import { readEvidence } from '../acceptance/evidence-index.mjs';

export const REVIEW_RECORD_SCHEMA = 'yondesign.review-record/v1';
export const ACCEPTANCE_RECORD_SCHEMA = 'yondesign.acceptance-record/v1';
// loadSchema 按文件名读取；记录校验统一用 $id 值。
const REVIEW_RECORD_FILE = 'review-record.v1';
const ACCEPTANCE_RECORD_FILE = 'acceptance-record.v1';
export const MATRIX_VERDICT_KIND = 'verification.recorded';
// 矩阵事件必须由既有验收入口产生；手工构造的 payload 不被识别。
export const MATRIX_ACCEPT_VERDICTS = ['PASS', 'APPROVED'];

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const nowIso = () => new Date().toISOString();
const shortId = prefix => `${prefix}-${crypto.randomBytes(8).toString('hex')}`;

// 本模块自有错误类：不向共享 errors.mjs 扩展 H10 错误码。
export class H10ReviewError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'H10ReviewError';
    this.code = code;
    this.details = details;
  }
}

// 读取 RunStore 里某一具体矩阵事件（verification.recorded），并核验其身份与本次声明一致。
// 只认事件面里真实存在的结论：缺事件、事件类型不对、主体/候选/矩阵摘要不符、空结论一律拒。
export function matrixVerdictEventAt(store, { seq, projectId, taskId, revision, candidateId, matrixDigest = null, attemptId = null }) {
  if (!Number.isInteger(seq) || seq < 1) {
    throw new H10ReviewError('REVIEW_BINDING', `矩阵事件 seq=${seq} 不是合法事件序号：评审/接受必须绑定真实存在的真实验收结论`, { seq });
  }
  const row = store.db.prepare('SELECT seq, event_id, attempt_id, task_id, project_id, revision, kind, payload_json, created_at FROM events WHERE seq = ?').get(seq);
  if (!row) {
    throw new H10ReviewError('REVIEW_BINDING', `矩阵事件 seq=${seq} 在 RunStore 里不存在：不能把不存在的结论当作已验收`, { seq, projectId, taskId, revision, candidateId });
  }
  if (row.kind !== MATRIX_VERDICT_KIND) {
    throw new H10ReviewError('REVIEW_BINDING', `事件 seq=${seq} 的类型是 ${row.kind}，不是 ${MATRIX_VERDICT_KIND}：只有既有验收入口产生的矩阵结论能作绑定`, { seq, kind: row.kind });
  }
  if (row.project_id !== projectId || row.task_id !== taskId || row.revision !== revision) {
    throw new H10ReviewError('REVIEW_BINDING', `矩阵事件 seq=${seq} 属于 ${row.project_id}/${row.task_id}@${row.revision}，不是本次 ${projectId}/${taskId}@${revision}：跨主体事件不能用于本候选评审`, { seq, eventSubject: { projectId: row.project_id, taskId: row.task_id, revision: row.revision } });
  }
  if (attemptId !== null && row.attempt_id !== attemptId) {
    throw new H10ReviewError('REVIEW_BINDING', `矩阵事件 seq=${seq} 属于 attempt ${row.attempt_id}，不是本次 ${attemptId}：不能拿别的 attempt 的结论给自己验收`, { seq, eventAttemptId: row.attempt_id, attemptId });
  }
  const payload = JSON.parse(row.payload_json);
  if (payload?.candidateId !== candidateId) {
    throw new H10ReviewError('REVIEW_BINDING', `矩阵事件 seq=${seq} 里的候选是 ${String(payload?.candidateId)}，本次声明 ${candidateId}：候选身份不一致时结论不能落在这次评审上`, { seq, eventCandidateId: payload?.candidateId ?? null, candidateId });
  }
  if (matrixDigest !== null && payload?.matrixDigest !== matrixDigest) {
    throw new H10ReviewError('REVIEW_BINDING', `矩阵事件 seq=${seq} 的矩阵摘要 ${String(payload?.matrixDigest)} 与本次声明 ${matrixDigest} 不一致：跨版本结论不能用于当前评审`, { seq, eventMatrixDigest: payload?.matrixDigest ?? null, matrixDigest });
  }
  if (!Array.isArray(payload?.cases) || payload.cases.length === 0) {
    throw new H10ReviewError('REVIEW_BINDING', `矩阵事件 seq=${seq} 里没有任何 case 条目：空结论不能建立真实验收`, { seq });
  }
  // 事件所属 attempt 必须是当前未取消、未撤销、未过期的真实尝试：CANCELLED/revoked_at/STALE
  // 的尝试结论不能作为有效验收（STALE 表示尝试已失效，不能再代表当前工程状态）。
  // 事件没有支撑尝试（attempt 行缺失）同样不可用。
  if (row.attempt_id) {
    const attempt = store.db.prepare('SELECT state, revoked_at FROM stage_attempts WHERE attempt_id = ?').get(row.attempt_id);
    if (!attempt || attempt.state === 'CANCELLED' || attempt.state === 'STALE' || (attempt.revoked_at && attempt.revoked_at.length > 0)) {
      throw new H10ReviewError('REVIEW_BINDING', `矩阵事件 seq=${seq} 所属 attempt ${row.attempt_id} 已取消/失效/撤销（state=${attempt?.state ?? 'MISSING'}, revoked_at=${attempt?.revoked_at ?? null}）：不可用尝试的结论不能作为有效验收`, { seq, attemptId: row.attempt_id, attemptState: attempt?.state ?? null, revokedAt: attempt?.revoked_at ?? null });
    }
  }
  return { seq, eventId: row.event_id, attemptId: row.attempt_id, kind: row.kind, payload, createdAt: row.created_at };
}

// 磁盘证据必须真实落在盘上且字节摘要一致：readEvidence 返回非 VERIFIED 即拒。
// 不核验的"证据"（空清单、无 sha256、路径不存在、字节漂移）一律当作评审输入不可核。
export function requireVerifiedEvidence(evidence) {
  if (!Array.isArray(evidence) || evidence.length === 0) {
    throw new H10ReviewError('EVIDENCE_UNVERIFIED', '评审输入里没有任何磁盘证据：空清单不能被判成"全部可核"', { evidence: evidence ?? null });
  }
  const result = readEvidence({ files: evidence });
  if (result.state !== 'VERIFIED') {
    const bad = result.checked.find(row => row.state !== 'VERIFIED');
    throw new H10ReviewError('EVIDENCE_UNVERIFIED', `评审证据不可核：${bad?.reason ?? result.reason ?? result.state}`, { state: result.state, bad: bad ?? null });
  }
  return result;
}

// 独立评审必须由区别于生成者的已标识主体实际完成。
// 主体/角色取自 review.reviewer；与 review.generatorId 相同的署名不是独立评审。
export function assertIndependentReviewer(review) {
  const reviewer = review.reviewer;
  if (!reviewer || !reviewer.id || !reviewer.role) {
    throw new H10ReviewError('REVIEW_NOT_INDEPENDENT', '独立评审必须有已标识评审主体（kind/id/role）：没有署名就不能当作已评审', { reviewer });
  }
  if (reviewer.id === review.generatorId) {
    throw new H10ReviewError('REVIEW_NOT_INDEPENDENT', `评审主体 ${reviewer.id} 与候选生成者 ${reviewer.generatorId} 是同一主体：生成者自评不能冒充独立评审`, { reviewerId: reviewer.id, generatorId: review.generatorId });
  }
  if (!['REVIEWER', 'OWNER', 'DELEGATE'].includes(reviewer.role)) {
    throw new H10ReviewError('REVIEW_NOT_INDEPENDENT', `评审角色 ${reviewer.role} 不在可署名集合里（REVIEWER/OWNER/DELEGATE）`, { role: reviewer.role });
  }
  return reviewer;
}

// 评审事实：完整领域记录返回，不写共享业务表。调用方可把 record 落盘为测试证据，
// 但文件不是接受权威——资格重判必须重新消费真实依赖（矩阵事件/证据/grant/当前版本）。
export function recordReview(store, { review, grant, matrixEventSeq, issuerRegistry = null, resolveSourceRef = null, now = null }) {
  const validated = validateAgainst(REVIEW_RECORD_FILE, review, 'ReviewRecord');
  assertIndependentReviewer(validated);
  const event = matrixVerdictEventAt(store, {
    seq: matrixEventSeq,
    projectId: validated.projectId,
    taskId: validated.taskId,
    revision: validated.revision,
    candidateId: validated.candidateId,
    matrixDigest: validated.inputs.matrixDigest,
  });
  if (!issuerRegistry || !resolveSourceRef) {
    throw new H10ReviewError('AUTHORIZATION_REQUIRED', `记录评审 ${validated.reviewId} 需要在使用点提供可信签发者登记与来源解析器：缺任一侧即视为无授权`, { reviewId: validated.reviewId });
  }
  checkGrant(grant, {
    subject: { kind: validated.reviewer.kind, id: validated.reviewer.id },
    action: 'REVIEW',
    scope: [`project:${validated.projectId}`],
    candidateScope: { projectId: validated.projectId, taskId: validated.taskId, revision: validated.revision, candidateId: validated.candidateId },
    now: now ?? nowIso(),
    issuerRegistry,
    resolveSourceRef,
  });
  requireVerifiedEvidence(validated.inputs.evidence);
  const verdict = validated.verdict;
  const hasUnmet = (validated.conditions ?? []).some(condition => condition.satisfied !== true);
  if (verdict === 'APPROVED' && hasUnmet) {
    throw new H10ReviewError('REVIEW_CONDITIONAL_INCONSISTENT', `评审 ${validated.reviewId} 声明 APPROVED 却仍带未满足条件：条件接受不能伪报为全面通过`, { reviewId: validated.reviewId, unmet: (validated.conditions ?? []).filter(condition => condition.satisfied !== true).map(condition => condition.id) });
  }
  const reviewId = validated.reviewId ?? shortId('rvw');
  const binding = {
    matrixEventSeq: event.seq,
    matrixEventAttemptId: event.attemptId,
    matrixDigest: event.payload.matrixDigest,
    matrixVerdict: event.payload.verdict,
    matrixCases: event.payload.cases.length,
    evidenceState: 'VERIFIED',
    grantState: 'OK',
  };
  // 返回的记录本体必须符合自身 schema（additionalProperties:false）：binding/recordedAt 是
  // 调用上下文元数据，放在返回对象外层，不塞进记录副本。
  const record = { ...validated, reviewId };
  return { record, reviewId, verdict, reviewer: validated.reviewer, candidateId: validated.candidateId, grantId: grant.grantId ?? null, conditions: validated.conditions ?? [], binding, recordedAt: now ?? nowIso() };
}

// 接受事实：完整领域记录返回，不写共享业务表。条件接受保留未满足条件与复验要求；
// 未满足条件时不显示为无条件接受，也不自动授予生产资格。
export function recordAcceptance(store, { acceptance, grant, matrixEventSeq, issuerRegistry = null, resolveSourceRef = null, now = null }) {
  const validated = validateAgainst(ACCEPTANCE_RECORD_FILE, acceptance, 'AcceptanceRecord');
  const event = matrixVerdictEventAt(store, {
    seq: matrixEventSeq,
    projectId: validated.projectId,
    taskId: validated.taskId,
    revision: validated.revision,
    candidateId: validated.candidateId,
    matrixDigest: validated.matrixDigest,
  });
  if (!issuerRegistry || !resolveSourceRef) {
    throw new H10ReviewError('AUTHORIZATION_REQUIRED', `记录接受 ${validated.acceptanceId} 需要在使用点提供可信签发者登记与来源解析器：缺任一侧即视为无授权`, { acceptanceId: validated.acceptanceId });
  }
  checkGrant(grant, {
    subject: { kind: validated.actor.kind, id: validated.actor.id },
    action: 'ACCEPT',
    scope: [`project:${validated.projectId}`],
    candidateScope: { projectId: validated.projectId, taskId: validated.taskId, revision: validated.revision, candidateId: validated.candidateId },
    now: now ?? nowIso(),
    issuerRegistry,
    resolveSourceRef,
  });
  requireVerifiedEvidence(validated.evidence);
  const unmet = (validated.conditions ?? []).filter(condition => condition.satisfied !== true);
  // 条件接受不自动授予生产资格：有未满足条件时 PRODUCTION 不在可授予范围内。
  if (unmet.length && validated.scope.includes('PRODUCTION')) {
    throw new H10ReviewError('ACCEPTANCE_CONDITIONAL', `接受 ${validated.acceptanceId} 带未满足条件（${unmet.map(condition => condition.id).join('、')}）却声明了 PRODUCTION 资格：条件未满足不能伪报全面完成或自动授予生产资格`, { acceptanceId: validated.acceptanceId, unmet: unmet.map(condition => condition.id) });
  }
  const acceptanceId = validated.acceptanceId ?? shortId('acc');
  const binding = {
    matrixEventSeq: event.seq,
    matrixEventAttemptId: event.attemptId,
    matrixDigest: event.payload.matrixDigest,
    matrixVerdict: event.payload.verdict,
    matrixCases: event.payload.cases.length,
    evidenceState: 'VERIFIED',
    grantState: 'OK',
  };
  // 返回的记录本体必须符合自身 schema（additionalProperties:false）：binding/recordedAt 是
  // 调用上下文元数据，放在返回对象外层，不塞进记录副本。
  const record = { ...validated, acceptanceId };
  return { record, acceptanceId, scope: validated.scope, actor: validated.actor, candidateId: validated.candidateId, grantId: grant.grantId ?? null, conditions: validated.conditions ?? [], unmetConditions: unmet.map(condition => condition.id), binding, recordedAt: now ?? nowIso() };
}

// 撤销事实：不写撤销文件、不建第二权威。由授权主体在记录副本上标注 revokedAt/revokedBy，
// 返回新的领域记录；调用方可自行将记录落盘为测试证据。重判消费 record.revokedAt 即不授予。
export function markRevocation(record, { revokedAt, revokedBy }) {
  if (!record || record.schemaVersion !== ACCEPTANCE_RECORD_SCHEMA) {
    throw new H10ReviewError('ACCEPTANCE_REVOKE', `撤销必须作用在一份真实接受记录上：收到 ${String(record?.schemaVersion)}`, { record });
  }
  if (!revokedAt) {
    throw new H10ReviewError('ACCEPTANCE_REVOKE', `撤销接受 ${record.acceptanceId} 缺少撤销时刻：撤销不能无凭据生效`, { acceptanceId: record.acceptanceId });
  }
  if (!revokedBy) {
    throw new H10ReviewError('ACCEPTANCE_REVOKE', `撤销接受 ${record.acceptanceId} 缺少撤销主体：撤销不能无凭据生效`, { acceptanceId: record.acceptanceId });
  }
  return { ...record, revokedAt, revokedBy };
}

// 单条接受记录的再验证：只有真实依赖全部重验通过才算"仍有效"。
// 摘要变化/撤销/过期/错修订/矩阵新 FAIL/证据漂移/授权失效任一命中即不授予资格。
export function verifyAcceptanceRecord({ store, record, projectId, taskId, revision, candidateId, currentManifestDigest, currentMatrixEventSeq, matrixDigest = null, grantById = null, issuerRegistry = null, resolveSourceRef = null, now = null }) {
  const at = now ?? nowIso();
  const acceptanceId = record?.acceptanceId ?? null;
  if (!record || record.schemaVersion !== ACCEPTANCE_RECORD_SCHEMA) {
    return { acceptanceId, ok: false, reason: 'RECORD_INVALID', detail: `记录不是 ${ACCEPTANCE_RECORD_SCHEMA} 契约：${String(record?.schemaVersion)}` };
  }
  // 消费记录必须先通过完整 schema 校验，才能进入字段比较：必填字段（matrixDigest 等）
  // 缺失/类型错误/额外字段一律 RECORD_INVALID，不允许"缺字段就跳过比较"绕过矩阵绑定。
  try {
    validateAgainst(ACCEPTANCE_RECORD_FILE, record, 'AcceptanceRecord');
  } catch (error) {
    return { acceptanceId, ok: false, reason: 'RECORD_INVALID', detail: `接受记录不满足 ${ACCEPTANCE_RECORD_SCHEMA} 契约：${error.message}` };
  }
  if (record.revokedAt) {
    return { acceptanceId, ok: false, reason: 'REVOKED', revokedAt: record.revokedAt, revokedBy: record.revokedBy ?? null, detail: `接受 ${acceptanceId} 已由 ${record.revokedBy ?? '未知主体'} 于 ${record.revokedAt} 撤销：撤销后不授予当前资格` };
  }
  if (record.projectId !== projectId || record.taskId !== taskId) {
    return { acceptanceId, ok: false, reason: 'SUBJECT_MISMATCH', detail: `记录主体是 ${record.projectId}/${record.taskId}，本次 ${projectId}/${taskId}` };
  }
  if (record.revision !== revision) {
    return { acceptanceId, ok: false, reason: 'REVISION_MISMATCH', recorded: record.revision, current: revision, detail: `接受记录绑定修订 ${record.revision}，当前修订 ${revision}：错修订的旧接受不能用于当前版本` };
  }
  if (record.candidateId !== candidateId) {
    return { acceptanceId, ok: false, reason: 'CANDIDATE_MISMATCH', detail: `记录候选 ${record.candidateId}，本次候选 ${candidateId}` };
  }
  if (record.manifestDigest !== currentManifestDigest) {
    return { acceptanceId, ok: false, reason: 'MANIFEST_CHANGED', recorded: record.manifestDigest, current: currentManifestDigest, detail: `候选内容摘要已变化：旧接受 ${acceptanceId} 保留历史但不适用于当前内容` };
  }
  // 矩阵按当前事件重判：绑定当前 attempt 的具体事件，新 FAIL 不能拿历史 PASS 掩盖。
  let matrixEvent = null;
  try {
    matrixEvent = matrixVerdictEventAt(store, { seq: currentMatrixEventSeq, projectId, taskId, revision, candidateId, matrixDigest });
  } catch (error) {
    return { acceptanceId, ok: false, reason: 'MATRIX_UNBOUND', matrixError: error.code, detail: error.message };
  }
  if (!MATRIX_ACCEPT_VERDICTS.includes(matrixEvent.payload.verdict)) {
    return { acceptanceId, ok: false, reason: 'MATRIX_FAIL', matrixEventSeq: matrixEvent.seq, matrixVerdict: matrixEvent.payload.verdict, detail: `当前矩阵事件 seq=${matrixEvent.seq} 的结论是 ${matrixEvent.payload.verdict}：新 FAIL 使旧接受不再适用（历史 PASS 不能掩盖）` };
  }
  // 记录必须绑定与当前矩阵事件一致的矩阵摘要：matrixDigest 是 schema 必填字段，已经过完整
  // 校验必然存在；任何"删掉摘要就跳过比较"的记录已在上方被 RECORD_INVALID 拦截。这里只做
  // 真实值比较：换矩阵摘要后，旧接受保留历史但不适用于新版本。
  const boundMatrixDigest = record.matrixDigest;
  if (matrixEvent.payload.matrixDigest !== boundMatrixDigest) {
    return { acceptanceId, ok: false, reason: 'MATRIX_DIGEST_CHANGED', recorded: boundMatrixDigest, current: matrixEvent.payload.matrixDigest, detail: `接受 ${acceptanceId} 绑定的矩阵摘要 ${boundMatrixDigest} 与当前矩阵事件摘要 ${matrixEvent.payload.matrixDigest} 不一致：换矩阵摘要后旧接受不适用于当前版本` };
  }
  // 复读磁盘证据：证据漂移/缺失即不授予。
  try {
    requireVerifiedEvidence(record.evidence);
  } catch (error) {
    return { acceptanceId, ok: false, reason: 'EVIDENCE_UNVERIFIED', evidenceError: error.code, detail: error.message };
  }
  // grant 使用点重验：撤销/过期/主体不符/范围不符/条件未满足均不授予。
  const grant = typeof grantById === 'function' ? grantById(record.grantId) : (grantById && grantById[record.grantId] ? grantById[record.grantId] : null);
  if (!grant) {
    return { acceptanceId, ok: false, reason: 'GRANT_MISSING', grantId: record.grantId, detail: `重判时找不到授权 ${record.grantId}：缺失授权不能按"没提到就是允许"通过` };
  }
  try {
    checkGrant(grant, {
      subject: { kind: record.actor.kind, id: record.actor.id },
      action: 'ACCEPT',
      scope: [`project:${projectId}`],
      candidateScope: { projectId, taskId, revision, candidateId },
      now: at,
      issuerRegistry,
      resolveSourceRef,
    });
  } catch (error) {
    return { acceptanceId, ok: false, reason: 'GRANT_INVALID', grantId: record.grantId, grantError: error.code, detail: error.message };
  }
  const unmet = (record.conditions ?? []).filter(condition => condition.satisfied !== true).map(condition => condition.id);
  return {
    acceptanceId, ok: true, reason: 'OK', matrixEventSeq: matrixEvent.seq, matrixVerdict: matrixEvent.payload.verdict,
    unmetConditions: unmet, recordScope: record.scope, actor: record.actor, grantId: record.grantId,
    manifestDigest: record.manifestDigest, conditions: record.conditions ?? [],
  };
}

// 从 RunStore 探测该任务/修订最近产生的矩阵结论事件；只按真实身份（task/revision/candidate）
// 匹配，绝不按调用方声明的 matrixDigest 过滤：调用方可以用旧摘要把新 FAIL 事件筛掉、
// 拿旧 PASS 冒充当前结论。返回的是该候选真实最新事件 seq，随后由 matrixVerdictEventAt
// 以真实事件摘要重验绑定。
// 全量扫描该任务/修订的全部矩阵事件（不 LIMIT）：若按 seq 倒序截取前 N 条后再过滤候选，
// 当其他候选事件把目标候选的较新事件挤出窗口时会漏掉它、进而错误回退到调用方声明的旧事件。
function latestMatrixEventFor(store, { projectId, taskId, revision, candidateId }) {
  const rows = store.db.prepare(
    "SELECT seq, payload_json FROM events WHERE kind = ? AND project_id = ? AND task_id = ? AND revision = ? ORDER BY seq DESC"
  ).all(MATRIX_VERDICT_KIND, projectId, taskId, revision);
  for (const row of rows) {
    try {
      const payload = JSON.parse(row.payload_json);
      if (payload?.candidateId !== candidateId) continue;
      return row.seq;
    } catch {
      continue;
    }
  }
  return null;
}

// PRODUCTION_RELEASE 资格必须由真实生产授权闭环支撑：仅凭接受记录 scope 声明 PRODUCTION
// 不足以授予生产资格，使用点必须以 PRODUCTION_RELEASE 动作重验 grant。
function productionReleaseGrantOk({ grant, subject, projectId, taskId, revision, candidateId, at, issuerRegistry, resolveSourceRef }) {
  if (!grant) return false;
  try {
    checkGrant(grant, {
      subject: { kind: subject.kind, id: subject.id },
      action: 'PRODUCTION_RELEASE',
      scope: [`project:${projectId}`],
      candidateScope: { projectId, taskId, revision, candidateId },
      now: at,
      issuerRegistry,
      resolveSourceRef,
    });
    return true;
  } catch {
    return false;
  }
}

// 独立评审记录再验证：资格重判时对调用方提供的评审记录逐条按当前真实依赖复核。
// 只有真实存在、独立署名、绑定当前矩阵事件、证据可核、REVIEW 授权仍有效的评审
// 才算"真实独立评审闭环"；任一不满足即该条不成立。
export function verifyReviewRecord({ store, record, projectId, taskId, revision, candidateId, matrixDigest = null, grantById = null, issuerRegistry = null, resolveSourceRef = null, now = null }) {
  const reviewId = record?.reviewId ?? '?';
  // 评审记录本体必须满足 review-record.v1 契约：空对象/缺字段/伪 schema 一律拒。
  let validated;
  try {
    validated = validateAgainst(REVIEW_RECORD_FILE, record, 'ReviewRecord');
  } catch (error) {
    return { reviewId, ok: false, reason: 'RECORD_INVALID', detail: `评审记录不满足 review-record.v1 契约：${error.message}` };
  }
  // 独立署名：生成者自评/未标识主体/角色不符不是独立评审。
  try {
    assertIndependentReviewer(validated);
  } catch (error) {
    return { reviewId, ok: false, reason: 'REVIEW_NOT_INDEPENDENT', detail: error.message };
  }
  // 评审必须针对当前主体：project/task/revision/candidate 错位即不是本次重判的证据。
  if (validated.projectId !== projectId || validated.taskId !== taskId || validated.revision !== revision || validated.candidateId !== candidateId) {
    return { reviewId, ok: false, reason: 'IDENTITY_MISMATCH', recorded: `${validated.projectId}/${validated.taskId}@${validated.revision}#${validated.candidateId}`, current: `${projectId}/${taskId}@${revision}#${candidateId}`, detail: '评审记录绑定的主体与本次重判主体不一致' };
  }
  // 评审必须绑定当前矩阵事件：记录声明读取的矩阵摘要与当前最新矩阵事件的摘要一致，
  // 旧矩阵摘要/换矩阵后的评审不适用于当前版本。
  let matrixEvent = null;
  try {
    matrixEvent = matrixVerdictEventAt(store, { seq: currentMatrixEventSeqFor(store, { projectId, taskId, revision, candidateId }), projectId, taskId, revision, candidateId, matrixDigest });
  } catch (error) {
    return { reviewId, ok: false, reason: 'MATRIX_UNBOUND', matrixError: error.code, detail: error.message };
  }
  if (validated.inputs.matrixDigest !== matrixEvent.payload.matrixDigest) {
    return { reviewId, ok: false, reason: 'MATRIX_DIGEST_CHANGED', recorded: validated.inputs.matrixDigest, current: matrixEvent.payload.matrixDigest, detail: `评审 ${reviewId} 绑定的矩阵摘要与当前矩阵事件摘要不一致` };
  }
  // 复读磁盘证据：证据漂移/缺失即该评审不成立。
  try {
    requireVerifiedEvidence(validated.inputs.evidence);
  } catch (error) {
    return { reviewId, ok: false, reason: 'EVIDENCE_UNVERIFIED', evidenceError: error.code, detail: error.message };
  }
  // REVIEW 授权使用点重验：撤销/过期/主体不符/范围不符均不成立。
  const grant = typeof grantById === 'function' ? grantById(validated.grantId) : (grantById && grantById[validated.grantId] ? grantById[validated.grantId] : null);
  if (!grant) {
    return { reviewId, ok: false, reason: 'GRANT_MISSING', grantId: validated.grantId, detail: `重判时找不到评审授权 ${validated.grantId}：缺失授权不能按"没提到就是允许"通过` };
  }
  try {
    checkGrant(grant, {
      subject: { kind: validated.reviewer.kind, id: validated.reviewer.id },
      action: 'REVIEW',
      scope: [`project:${projectId}`],
      candidateScope: { projectId, taskId, revision, candidateId },
      now: now ?? nowIso(),
      issuerRegistry,
      resolveSourceRef,
    });
  } catch (error) {
    return { reviewId, ok: false, reason: 'GRANT_INVALID', grantId: validated.grantId, grantError: error.code, detail: error.message };
  }
  return { reviewId, ok: true, reason: 'OK', reviewer: validated.reviewer, grantId: validated.grantId, matrixEventSeq: matrixEvent.seq, matrixDigest: matrixEvent.payload.matrixDigest };
}

function currentMatrixEventSeqFor(store, { projectId, taskId, revision, candidateId }) {
  const seq = latestMatrixEventFor(store, { projectId, taskId, revision, candidateId });
  if (seq === null) throw new H10ReviewError('REVIEW_BINDING', `RunStore 中不存在该候选 ${candidateId} 的任何矩阵结论事件：没有真实最新结论可绑定`, { projectId, taskId, revision, candidateId });
  return seq;
}

// 资格重判：消费调用方提供的完整接受记录（历史+当前），对每条按当前真实依赖再验证；
// 只把仍有效的记录用于资格授予。recommendation 只来自当前矩阵事件的真实结论。
export function rejudgeQualification({ store, records, reviewRecords = null, projectId, taskId, revision, candidateId, currentManifestDigest, currentMatrixEventSeq, matrixDigest = null, expectedTaskSpecDigest = null, grantById = null, productionGrantFor = null, issuerRegistry = null, resolveSourceRef = null, now = null }) {
  const at = now ?? nowIso();
  // TaskSpec 与当前版本消费：任务必须存在，且重判的是当前修订。
  const task = readTask(store.db, taskId, projectId);
  if (!task) {
    throw new H10ReviewError('QUALIFICATION_UNVERIFIED', `任务 ${projectId}/${taskId} 不在 RunStore 里：不能对不存在的主体重判资格`, { projectId, taskId });
  }
  const specRow = store.db.prepare('SELECT spec_digest AS specDigest, task_spec_json AS specJson FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
  const taskSpecDigest = specRow?.specDigest ?? null;
  if (task.current_revision !== revision) {
    return qualificationResult({ projectId, taskId, revision, candidateId, at, recommendation: false, records: [], qualificationNote: `当前修订 ${task.current_revision} 不是本次重判的 ${revision}：错修订的旧接受不适用于当前版本` });
  }
  // TaskSpec 真实合同输入检查：必须从 RunStore 读取可解析的合同输入，不能以"调用方没传摘要"
  // 就跳过，也不能用可选摘要比对代替真实输入校验。
  let taskSpec = null;
  try {
    taskSpec = specRow?.specJson ? JSON.parse(specRow.specJson) : null;
  } catch {
    taskSpec = null;
  }
  if (!taskSpec || typeof taskSpec !== 'object' || Array.isArray(taskSpec)) {
    return qualificationResult({ projectId, taskId, revision, candidateId, at, recommendation: false, records: [], qualificationNote: `TaskSpec 合同输入在 RunStore 中缺失或不可解析：不能对无真实合同的主体重判资格` });
  }
  // 真实 task.v1 契约校验：空对象 {} 也能通过 typeof object 检查，但会被真实 schema 拒绝；
  // 必须用契约校验代替"非空对象即可"的宽松判断。
  try {
    validateAgainst('task.v1', taskSpec, 'TaskSpec');
  } catch (error) {
    return qualificationResult({ projectId, taskId, revision, candidateId, at, recommendation: false, records: [], qualificationNote: `TaskSpec 合同输入不满足 task.v1 契约：${error.message}；被真实 schema 拒绝的主体重判无效` });
  }
  // spec 正文身份校验：合同输入的正文身份必须与本次重判的库行主体一致，否则是拿别的主体的
  // 规格给当前主体背书；仅靠 schema 校验不拦 taskId/projectId/revision 错位。
  if (taskSpec.projectId !== projectId || taskSpec.taskId !== taskId || taskSpec.revision !== revision) {
    return qualificationResult({ projectId, taskId, revision, candidateId, at, recommendation: false, records: [], qualificationNote: `TaskSpec 正文身份是 ${taskSpec.projectId}/${taskSpec.taskId}@${taskSpec.revision}，与本次重判 ${projectId}/${taskId}@${revision} 不一致：错主体的合同不能用于当前资格重判` });
  }
  // 执行模式约束：explore（探索性执行）不产生生产资格，即使 schema 允许该枚举值。
  if (taskSpec.executionMode === 'explore') {
    return qualificationResult({ projectId, taskId, revision, candidateId, at, recommendation: false, records: [], qualificationNote: `TaskSpec 执行模式是 explore：探索性执行不产生生产资格` });
  }
  if (expectedTaskSpecDigest !== null && (taskSpecDigest === null || taskSpecDigest !== expectedTaskSpecDigest)) {
    return qualificationResult({ projectId, taskId, revision, candidateId, at, recommendation: false, records: [], qualificationNote: `TaskSpec 摘要已从 ${expectedTaskSpecDigest} 变为 ${taskSpecDigest}：任务规格变化使旧接受失效` });
  }
  // 矩阵当前事件：不信任调用方传入的 currentMatrixEventSeq，先从 RunStore 探测该候选最新矩阵事件；
  // 探测绝不按调用方摘要过滤（否则可用旧摘要筛掉新 FAIL 拿旧 PASS 冒充当前结论）。
  // 探测不到该候选的任何矩阵事件时直接拒绝：绝不用调用方声明的 seq 回退兜底，
  // 否则其他候选事件把目标事件挤出窗口时会把旧 PASS 当最新结论。
  let currentMatrix = null;
  let matrixBindError = null;
  const latestSeq = latestMatrixEventFor(store, { projectId, taskId, revision, candidateId });
  if (latestSeq === null) {
    return qualificationResult({ projectId, taskId, revision, candidateId, at, recommendation: false, records: [], qualificationNote: `RunStore 中不存在该候选 ${candidateId} 的任何矩阵结论事件：没有真实最新结论可绑定，不接受调用方声明的事件，资格不授予` });
  }
  const effectiveSeq = latestSeq;
  try {
    currentMatrix = matrixVerdictEventAt(store, { seq: effectiveSeq, projectId, taskId, revision, candidateId, matrixDigest });
  } catch (error) {
    matrixBindError = error;
  }
  const recommendation = Boolean(currentMatrix && MATRIX_ACCEPT_VERDICTS.includes(currentMatrix.payload.verdict));
  if (!currentMatrix) {
    return qualificationResult({ projectId, taskId, revision, candidateId, at, recommendation: false, records: [], qualificationNote: `当前矩阵事件绑定失败（${matrixBindError?.code ?? 'REVIEW_BINDING'}）：没有可用于当前候选的真实验收结论，资格不授予` });
  }
  // 逐条记录再验证。
  const list = Array.isArray(records) ? records : [];
  const verification = list.map(record => verifyAcceptanceRecord({
    store, record, projectId, taskId, revision, candidateId, currentManifestDigest,
    currentMatrixEventSeq: currentMatrix.seq, matrixDigest, grantById, issuerRegistry, resolveSourceRef, now: at,
  }));
  const valid = verification.filter(row => row.ok);
  const last = valid[0] ?? null;
  // 资格授予：scope 必须由记录显式携带；带未满足条件的有效记录不授予 PRODUCTION；
  // PRODUCTION 还必须由真实生产授权闭环（PRODUCTION_RELEASE 动作重验）支撑。
  const grantedScopes = last ? last.recordScope : [];
  const hasUnmetConditions = Boolean(last && Array.isArray(last.unmetConditions) && last.unmetConditions.length > 0);
  const lastGrant = last ? (typeof grantById === 'function' ? grantById(last.grantId) : (grantById && grantById[last.grantId] ? grantById[last.grantId] : null)) : null;
  // 生产资格只由真实 PRODUCTION_RELEASE 授权闭环支撑：在 grantById 集合中查找生产发布授权，
  // 而不是复用绑定在接受记录上的 ACCEPT grant（ACCEPT 不得推导 PRODUCTION_RELEASE）。
  // 生产授权解析（production-grant-resolver 定向修复）：grantById 为函数时由可信宿主注入
  // productionGrantFor(identity) 解析实际生产 grant（可缺省；未提供即不授予，绝不自动生成）。
  // 对象形式沿用既有兼容路径：从 grantById 集合中按 PRODUCTION_RELEASE 动作查找。
  let productionGrant = null;
  if (typeof grantById === 'function') {
    productionGrant = typeof productionGrantFor === 'function'
      ? (productionGrantFor({ projectId, taskId, revision, candidateId }) ?? null)
      : null;
  } else if (grantById) {
    productionGrant = Object.values(grantById).find(g => g && g.action === 'PRODUCTION_RELEASE') ?? null;
  }
  const hasProductionScope = grantedScopes.includes('PRODUCTION');
  const productionGrantOk = last ? productionReleaseGrantOk({ grant: productionGrant ?? lastGrant, subject: last.actor, projectId, taskId, revision, candidateId, at, issuerRegistry, resolveSourceRef }) : false;
  // 真实独立评审闭环：生产资格必须还有至少一条通过复核的独立评审记录支撑。
  // 只有"接受"而没有独立评审（或评审独立署名/矩阵绑定/证据/grant 任一失效）不构成生产闭环。
  const reviewList = Array.isArray(reviewRecords) ? reviewRecords : [];
  const reviewVerification = reviewList.map(reviewRecord => verifyReviewRecord({
    store, record: reviewRecord, projectId, taskId, revision, candidateId, matrixDigest,
    grantById, issuerRegistry, resolveSourceRef, now: at,
  }));
  const reviewGrantOk = reviewVerification.some(row => row.ok);
  const hasProduction = hasProductionScope && !hasUnmetConditions && productionGrantOk && reviewGrantOk;
  const hasPreview = grantedScopes.includes('PREVIEW');
  const hasAcceptance = grantedScopes.includes('ACCEPTANCE');
  return {
    projectId, taskId, revision, candidateId, at,
    recommendation,
    preview: hasPreview ? { granted: true, via: last.acceptanceId, grantId: last.grantId } : { granted: false },
    acceptance: hasAcceptance ? { granted: true, via: last.acceptanceId, grantId: last.grantId } : { granted: false },
    production: hasProduction ? { granted: true, via: last.acceptanceId, grantId: productionGrant?.grantId ?? last.grantId } : { granted: false },
    acceptanceRecord: last ? { acceptanceId: last.acceptanceId, scope: grantedScopes, actor: last.actor, grantId: last.grantId, manifestBound: last.manifestDigest === currentManifestDigest, manifestDigest: last.manifestDigest, currentManifestDigest } : null,
    matrixEvent: { seq: currentMatrix.seq, verdict: currentMatrix.payload.verdict, matrixDigest: currentMatrix.payload.matrixDigest },
    verification,
    note: !recommendation
      ? `当前矩阵事件 seq=${currentMatrix.seq} 的结论是 ${currentMatrix.payload.verdict}：工程未通过，接受与生产资格均不授予`
      : (last && !hasProduction
          ? (hasUnmetConditions
              ? `有效接受 ${last.acceptanceId} 带未满足条件（${last.unmetConditions.join('、')}）：条件未满足不能授予生产资格`
              : (!productionGrantOk
                  ? `有效接受 ${last.acceptanceId} 的授权 ${last.grantId} 不覆盖 PRODUCTION_RELEASE：缺真实生产授权闭环，生产资格未授予`
                  : (!reviewGrantOk
                      ? `有效接受 ${last.acceptanceId} 具备生产授权，但缺真实独立评审闭环：没有通过复核的独立评审记录支撑，生产资格未授予`
                      : `有效接受 ${last.acceptanceId} 的资格范围 ${grantedScopes.join('、')} 不包含 PRODUCTION：生产资格未授予`)))
          : (last ? null : '工程通过构成推荐；没有任何仍有效的接受记录，接受/预览/生产资格保持未授予')),
  };
}

function qualificationResult({ projectId, taskId, revision, candidateId, at, recommendation, records, qualificationNote }) {
  return {
    projectId, taskId, revision, candidateId, at, recommendation,
    preview: { granted: false }, acceptance: { granted: false }, production: { granted: false },
    acceptanceRecord: null, matrixEvent: null, verification: records, note: qualificationNote,
  };
}

export { sha256 };
