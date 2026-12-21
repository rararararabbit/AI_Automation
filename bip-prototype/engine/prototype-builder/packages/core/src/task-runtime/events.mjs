// 5.1/5.2 的事件面：进度、分块回执与"完成≠验收≠接受≠可见"的四条独立记录。
// 事件只追加，不改写：一条已落盘的事件是事实，修正走新事件，不把历史折进当前状态。
//
// ROOT G5 早审 G5-E08／G5-E09 纠偏：
// · 事件主体只从库里的 attempt 取，调用方给的项目／任务／修订只能核对不能改写；
// · 验收、Owner 接受、预览可见各自都要绑定真实凭据（矩阵证据事件、H01 授权记录、带回执的晋升），
//   一个布尔值不构成 Authority，也不许在代码里替别人签一个 reviewer 名字。
import crypto from 'node:crypto';
import { StoreFailure, STORE, ATTEMPT_STATES, attemptRow, commitTransition, insertEvent, withWriteTransaction } from './store.mjs';

export const OUTCOME_STATES = Object.freeze([...ATTEMPT_STATES]);
export const ALLOWED_EVENT_KINDS = new Set([
  'state.transition', 'progress', 'stdout.chunk', 'stderr.chunk', 'stdout.prefix', 'stderr.prefix',
  'attempt.claimed', 'attempt.fenced', 'attempt.revoked', 'attempt.abandoned', 'attempt.outcome',
  'artifact.committed', 'reuse.decided', 'cancel.requested', 'cancel.observed', 'policy.denied',
  // 写侧序列见证（store.mjs 的 WITNESS_KINDS）：任务/修订/attempt 的存在性与字段只能由这些记录恢复。
  'task.registered', 'revision.registered', 'revision.current', 'attempt.opened',
  // 这一行的投递身份：managed（runManaged 真投递）／injected-call（测试注入）／unknown（没登记）。
  'execution.surface', 'legacy.binding.issued', 'legacy.execution.started', 'legacy.execution.completed', 'legacy.publication.prepared', 'legacy.publication.committed',
  'reconcile.result', 'verification.recorded', 'review.recorded', 'acceptance.recorded', 'preview.visibility', 'preview.promoted',
  // 11.2/11.6 持久实例登记：登记/健康/失联三类事实（任务级见证；不带 nonce 明文）。
  'preview.instance.registered', 'preview.instance.health', 'preview.instance.lost',
  // 19.2 feedback 的领域事实（WB-FEEDBACK-ISSUE）：对当前修订的用户反馈，事件同时是 issue 的 evidence_seq 凭据，
  // 所以必须进读侧认得的枚举，不允许再从 insertEvent 绕过 kind 门禁直插。
  'task.feedback',
  // 19.3b（WB-PREVIEW-PRODUCTION-HOST）：回退是一次独立的指针决定，不能只凭一次 promotion 看出它是回退；
  // 这条事件记 old/new pointer 与真实回执序号，供 12.4「记录 old/new pointer」与 12.5 回退审计读数。
  'preview.rolledback',
]);

const nowIso = () => new Date().toISOString();
const shortId = prefix => `${prefix}-${crypto.randomBytes(8).toString('hex')}`;

export function emit(store, { attemptId, projectId = null, taskId = null, revision = null, kind, payload = {}, eventId = null }) {
  if (!ALLOWED_EVENT_KINDS.has(kind)) throw new StoreFailure(STORE.PRECONDITION, `事件类型 ${kind} 不在登记的可枚举集合里：新增一类要先让读事件的一方认得它`, { allowed: [...ALLOWED_EVENT_KINDS].sort() });
  return insertEvent(store, { attemptId, projectId, taskId, revision, kind, payload, eventId: eventId ?? shortId('evt') });
}

// 分块回执：事件里只放分块序号、字节数与摘要，原始字节留在证据文件——库不是第二份日志。
export function persistChunk(store, context, chunk) {
  if (!['stdout', 'stderr'].includes(chunk?.stream)) throw new StoreFailure(STORE.PRECONDITION, `未知流 ${chunk?.stream}：分块事件只能来自 stdout／stderr`);
  return emit(store, { ...context, kind: `${chunk.stream}.chunk`, payload: { index: chunk.index, bytes: chunk.bytes, sha256: chunk.sha256, cumulativeBytes: chunk.cumulativeBytes ?? null, file: chunk.file ?? null } });
}

export function readEvents(store, { attemptId = null, afterSeq = 0, kinds = null, limit = 200 } = {}) {
  const filters = ['seq > ?'];
  const args = [afterSeq];
  if (attemptId) { filters.push('attempt_id = ?'); args.push(attemptId); }
  const rows = store.db.prepare(`SELECT seq, event_id, attempt_id, task_id, project_id, revision, kind, payload_json, created_at FROM events WHERE ${filters.join(' AND ')} ORDER BY seq ASC LIMIT ?`).all(...args, limit);
  return rows
    .filter(row => (kinds ? kinds.includes(row.kind) : true))
    .map(row => ({ ...row, payload: JSON.parse(row.payload_json) }));
}

// 跑完只是一次执行闭环的结束：D04 的 attempt 结局只有 SUCCEEDED／FAILED／CANCELLED／STALE，
// 且必须经同一道条件事务（比对主体／代次／持有者／合法迁移），不在这里另开第二条写路径。
export function markAttemptOutcome(store, { attemptId, outcome, owner, epoch, projectId, taskId, revision, reason = null }) {
  if (!OUTCOME_STATES.includes(outcome)) throw new StoreFailure(STORE.PRECONDITION, `attempt 结局 ${outcome} 不在 D04 集合里（${ATTEMPT_STATES.join('、')}）`);
  const attempt = attemptRow(store, attemptId);
  if (!attempt) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里，不能写结局`);
  if (projectId !== null && (attempt.project_id !== projectId || attempt.task_id !== taskId || attempt.revision !== revision)) {
    throw new StoreFailure(STORE.PRECONDITION, `写结局声明的主体 ${projectId}/${taskId}@${revision} 与库里 attempt 的 ${attempt.project_id}/${attempt.task_id}@${attempt.revision} 不一致`);
  }
  const result = commitTransition(store, {
    projectId: attempt.project_id, taskId: attempt.task_id, revision: attempt.revision, attemptId,
    expectedRevision: store.db.prepare('SELECT current_revision FROM tasks WHERE task_id = ? AND project_id = ?').get(attempt.task_id, attempt.project_id).current_revision,
    expectedEpoch: epoch ?? attempt.epoch, owner: owner ?? attempt.owner,
    attemptTransition: { from: attempt.state, to: outcome },
    eventType: 'attempt.outcome', eventPayload: { outcome, reason: reason ?? null, owner: owner ?? attempt.owner, epoch: attempt.epoch },
  });
  return { attemptId, outcome, seq: result.seq, flags: store.db.prepare('SELECT verified, owner_accepted AS ownerAccepted, preview_visible AS previewVisible FROM stage_attempts WHERE attempt_id = ?').get(attemptId) };
}

// 技术验收不是"存在一条事件"就行：必须绑定同一 attempt 的一条真矩阵判据事件，
// 并且候选身份与本次核的一致（ROOT G5-E08：随便给一个 eventSeq 建立不了验收）。
export function recordVerification(store, { attemptId, verified, evidenceSeq, candidateId, matrixCaseIds = [] }) {
  if (!(verified === 0 || verified === 1)) throw new StoreFailure(STORE.PRECONDITION, 'verified 只能是 0/1');
  const attempt = attemptRow(store, attemptId);
  if (!attempt) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里`);
  const evidence = store.db.prepare('SELECT seq, attempt_id, task_id, project_id, revision, kind, payload_json FROM events WHERE seq = ?').get(evidenceSeq);
  if (verified === 1) {
    if (!evidence) throw new StoreFailure(STORE.PRECONDITION, `验收证据事件 ${evidenceSeq} 在库里不存在：判为已验收必须指向真实事件`);
    if (evidence.attempt_id !== attemptId) throw new StoreFailure(STORE.PRECONDITION, `验收证据 ${evidenceSeq} 属于 attempt ${evidence.attempt_id}，不是 ${attemptId}：不能拿别人的事件给自己验收`);
    const payload = JSON.parse(evidence.payload_json);
    if (evidence.kind !== 'verification.recorded' && evidence.kind !== 'state.transition') throw new StoreFailure(STORE.PRECONDITION, `验收证据事件类型是 ${evidence.kind}：只有矩阵判据结论或状态迁移事件能作验收凭据`);
    if (payload.candidateId !== candidateId) throw new StoreFailure(STORE.PRECONDITION, `验收证据里的候选是 ${String(payload.candidateId)}，本次声明 ${candidateId}：候选身份不一致时验收不能落在这次执行上`);
    if (payload.verdict !== 'PASS') throw new StoreFailure(STORE.PRECONDITION, `验收证据的结论是 ${String(payload.verdict)}：不是 PASS 的矩阵结论不能置 verified`);
    if (Array.isArray(payload.cases) && payload.cases.length === 0) throw new StoreFailure(STORE.PRECONDITION, '验收证据里没有任何 case 条目：空结论建立不了验收');
    if (matrixCaseIds.length && Array.isArray(payload.cases)) {
      const missing = matrixCaseIds.filter(id => !payload.cases.some(item => item.caseId === id));
      if (missing.length) throw new StoreFailure(STORE.PRECONDITION, `验收证据缺少必验项 ${missing.join('、')}`);
    }
  }
  return withWriteTransaction(store, () => {
    store.db.prepare('UPDATE stage_attempts SET verified = ? WHERE attempt_id = ? AND state IN (?,?,?)').run(verified, attemptId, 'RUNNING', 'SUCCEEDED', 'STALE');
    const row = store.db.prepare('SELECT verified FROM stage_attempts WHERE attempt_id = ?').get(attemptId);
    if (row?.verified !== verified) throw new StoreFailure(STORE.PRECONDITION, `verified 写入没生效（attempt ${attemptId} 当前状态不允许登记验收）`);
    return { attemptId, verified, evidence: evidence ? { seq: evidence.seq, kind: evidence.kind } : null };
  }, { label: 'recordVerification' });
}

// Owner 接受要有真实凭据：一份属于同一主体、仍然 ACTIVE 的授权记录，加上给出行为的那个 actor 本身。
// 这里不再由代码替任何角色签名——包括不写死任何 reviewer／granted_by 的名字。
export function recordOwnerAcceptance(store, { attemptId, accepted, grantId, actor, evidenceSeq = null, scope = 'owner', acceptanceId = null }) {
  const attempt = attemptRow(store, attemptId);
  if (!attempt) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里`);
  if (!accepted) {
    return withWriteTransaction(store, () => {
      store.db.prepare('UPDATE stage_attempts SET owner_accepted = 0 WHERE attempt_id = ?').run(attemptId);
      return { attemptId, accepted: 0 };
    }, { label: 'recordOwnerAcceptance(withdraw)' });
  }
  if (typeof actor !== 'string' || !actor.trim()) throw new StoreFailure(STORE.PRECONDITION, '接受必须由真实行为者署名：没有 actor 就不写接受记录');
  if (typeof grantId !== 'string' || !grantId.trim()) throw new StoreFailure(STORE.PRECONDITION, '接受必须绑定一份 H01 授权（grantId）：布尔值不构成 Authority');
  const grant = store.db.prepare('SELECT grant_id, task_id, project_id, revision, state, expires_at FROM grants WHERE grant_id = ?').get(grantId);
  if (!grant) throw new StoreFailure(STORE.PRECONDITION, `授权 ${grantId} 不在库里：不能凭一个字符串宣布 Owner 已接受`);
  if (grant.state !== 'ACTIVE') throw new StoreFailure(STORE.PRECONDITION, `授权 ${grantId} 的当前状态是 ${grant.state}：撤销或过期的授权不能给出接受`);
  if (grant.task_id !== attempt.task_id || grant.project_id !== attempt.project_id || grant.revision !== attempt.revision) {
    throw new StoreFailure(STORE.PRECONDITION, `授权 ${grantId} 的主体是 ${grant.project_id}/${grant.task_id}@${grant.revision}，与本次 attempt 的 ${attempt.project_id}/${attempt.task_id}@${attempt.revision} 不一致`);
  }
  if (grant.expires_at && new Date(grant.expires_at) < new Date()) throw new StoreFailure(STORE.PRECONDITION, `授权 ${grantId} 已过.expires_at=${grant.expires_at}`);
  const id = acceptanceId ?? shortId('acc');
  return withWriteTransaction(store, () => {
    store.db.prepare('INSERT INTO acceptance_records (acceptance_id, task_id, project_id, revision, attempt_id, scope, actor, grant_id, evidence_seq, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, attempt.task_id, attempt.project_id, attempt.revision, attemptId, scope, actor, grantId, evidenceSeq, nowIso());
    store.db.prepare('UPDATE stage_attempts SET owner_accepted = 1 WHERE attempt_id = ?').run(attemptId);
    // Owner 接受也是一条要进序列的事实：只改当前列的话，旧水位要么读不到它、要么在 S 之后读到它。
    emit(store, { attemptId, projectId: attempt.project_id, taskId: attempt.task_id, revision: attempt.revision, kind: 'acceptance.recorded', payload: { acceptanceId: id, grantId, actor, scope, evidenceSeq, ownerAcceptedAfter: true } });
    return { attemptId, accepted: 1, acceptanceId: id, grantId, actor };
  }, { label: 'recordOwnerAcceptance' });
}

// 预览可见性是另一件事：跑完不等于"当前预览已经换到这份产物"。
// 这里只登记实例状态；把它切成 CURRENT 需要一次带回执的晋升（previewPromotion）。
export function setPreviewVisibility(store, { attemptId, visibility, artifactId = null, receipt = null }) {
  if (!['NONE', 'CANDIDATE', 'CURRENT'].includes(visibility)) throw new StoreFailure(STORE.PRECONDITION, `预览可见性 ${visibility} 不在登记集合里`);
  const attempt = attemptRow(store, attemptId);
  if (!attempt) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不存在`);
  if (visibility === 'CURRENT') throw new StoreFailure(STORE.PRECONDITION, 'CURRENT 只能由一次带回执的晋升给出：这里不接受直接把可见性写成 CURRENT');
  return withWriteTransaction(store, () => {
    const previewId = `prev-${attempt.task_id}-${attempt.project_id}-${attempt.revision}`;
    store.db.prepare(`INSERT INTO preview_instances (preview_id, task_id, project_id, revision, visibility, artifact_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(preview_id) DO UPDATE SET visibility = excluded.visibility, artifact_id = excluded.artifact_id, updated_at = excluded.updated_at`)
      .run(previewId, attempt.task_id, attempt.project_id, attempt.revision, visibility, artifactId, nowIso());
    store.db.prepare('UPDATE stage_attempts SET preview_visible = ? WHERE attempt_id = ?').run(0, attemptId);
    emit(store, { attemptId, kind: 'preview.visibility', payload: { visibility, artifactId, previewId } });
    return { attemptId, visibility, previewId };
  }, { label: 'setPreviewVisibility' });
}

// 晋升要留下真实回执（哪个产物、绑定哪条事件、落在哪个预览实例），回执由调用方从实际生效的一侧带来。
// 没有回执就没有晋升：这一条把"决策助手返回 promoted:true"那种形状彻底拿掉。
export function previewPromotion(store, { attemptId, previewId = null, artifactId, receiptSeq, receiptPath, fromVisibility, toVisibility, effectReceipt }) {
  if (!artifactId) throw new StoreFailure(STORE.PRECONDITION, '晋升必须指明产物：没有产物身份的"已推广"只是一句话');
  if (!effectReceipt?.ok) throw new StoreFailure(STORE.PRECONDITION, '晋升必须带实际生效侧的凭据（effectReceipt.ok）：本函数不宣布自己完成了推广');
  const attempt = attemptRow(store, attemptId);
  if (!attempt) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里`);
  const artifact = store.db.prepare('SELECT artifact_id, attempt_id, root_path, logical_path, intent, digest, committed_seq FROM artifact_refs WHERE artifact_id = ?').get(artifactId);
  if (!artifact) throw new StoreFailure(STORE.PRECONDITION, `产物 ${artifactId} 不在库里`);
  if (artifact.attempt_id !== attemptId) throw new StoreFailure(STORE.PRECONDITION, `产物 ${artifactId} 属于 attempt ${artifact.attempt_id}：不能替别的 attempt 推广它的输出`);
  if (artifact.intent !== 'COMMITTED') throw new StoreFailure(STORE.PRECONDITION, `产物 ${artifactId} 的意图是 ${artifact.intent}：未提交的输出不可见`);
  const receiptEvent = store.db.prepare('SELECT seq, attempt_id FROM events WHERE seq = ?').get(receiptSeq);
  if (!receiptEvent || receiptEvent.attempt_id !== attemptId) throw new StoreFailure(STORE.PRECONDITION, `晋升回执事件 ${receiptSeq} 不存在或不属于 ${attemptId}`);
  if (effectReceipt.kind !== 'http' && effectReceipt.kind !== 'file' && effectReceipt.kind !== 'store') throw new StoreFailure(STORE.PRECONDITION, `晋升回执类型 ${String(effectReceipt.kind)} 不认识：只登记真实的生效通道`);
  const preview = previewId ?? `prev-${attempt.task_id}-${attempt.project_id}-${attempt.revision}`;
  const promotionId = shortId('promo');
  return withWriteTransaction(store, () => {
    store.db.prepare(`INSERT INTO preview_instances (preview_id, task_id, project_id, revision, visibility, artifact_id, updated_at) VALUES (?, ?, ?, ?, 'CURRENT', ?, ?)
      ON CONFLICT(preview_id) DO UPDATE SET visibility = 'CURRENT', artifact_id = excluded.artifact_id, updated_at = excluded.updated_at`)
      .run(preview, attempt.task_id, attempt.project_id, attempt.revision, artifactId, nowIso());
    store.db.prepare('UPDATE stage_attempts SET preview_visible = 1 WHERE attempt_id = ?').run(attemptId);
    store.db.prepare(`INSERT INTO preview_promotions (promotion_id, preview_id, task_id, project_id, revision, attempt_id, artifact_id, from_visibility, to_visibility, receipt_seq, receipt_path, promoted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(promotionId, preview, attempt.task_id, attempt.project_id, attempt.revision, attemptId, artifactId, fromVisibility, toVisibility, receiptSeq, receiptPath, nowIso());
    emit(store, { attemptId, kind: 'preview.promoted', payload: { promotionId, previewId: preview, artifactId, receiptSeq, receiptPath, effectKind: effectReceipt.kind } });
    return { promotionId, previewId: preview, artifactId, receiptSeq, receiptPath, effectReceipt };
  }, { label: 'previewPromotion' });
}

// H01 授权记录：动作级、主体级、带生效与失效时间；接受只能绑定一份真实存在的授权。
export function upsertGrant(store, { projectId, taskId, revision, action, grantId = null, state = 'ACTIVE', expiresAt = null, grantedAt = null }) {
  if (!['ACTIVE', 'REVOKED', 'EXPIRED'].includes(state)) throw new StoreFailure(STORE.PRECONDITION, `授权状态 ${state} 不在登记集合里`);
  const id = grantId ?? `grant-${crypto.randomBytes(8).toString('hex')}`;
  return withWriteTransaction(store, () => {
    store.db.prepare(`INSERT INTO grants (grant_id, task_id, project_id, revision, action, state, granted_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(grant_id) DO UPDATE SET state = excluded.state, expires_at = excluded.expires_at`)
      .run(id, taskId, projectId, revision, action, state, grantedAt ?? nowIso(), expiresAt);
    return { grantId: id, state };
  }, { label: 'upsertGrant' });
}

// 撤销的是 RunStore 库里那条授权记录；H01 侧那个同名纯函数（对 grant 对象求 revokedAt）不在这里，
// 两个不同层的动作共用一个导出名会在 Core 的门面上互相遮蔽，所以这一份按"记录"命名。
export function revokeGrantRecord(store, { grantId }) {
  return withWriteTransaction(store, () => {
    const touched = store.db.prepare("UPDATE grants SET state = 'REVOKED' WHERE grant_id = ?").run(grantId);
    if (touched.changes !== 1) throw new StoreFailure(STORE.PRECONDITION, `授权 ${grantId} 不在库里`);
    return { grantId, state: 'REVOKED' };
  }, { label: 'revokeGrantRecord' });
}

// 矩阵判据结论落进事件面：验收要绑的就是这一条，所以它得带候选与逐项结论。
export function recordMatrixVerdict(store, { attemptId, candidateId, verdict, cases, viewport = null, referenceDigest = null, matrixVersion = null, matrixDigest = null }) {
  if (!Array.isArray(cases) || cases.length === 0) throw new StoreFailure(STORE.PRECONDITION, '矩阵结论必须逐项登记：空数组建立不了判据');
  return withWriteTransaction(store, () => {
    const payload = { candidateId, verdict, cases, viewport, referenceDigest, matrixVersion, matrixDigest };
    const seq = emit(store, { attemptId, kind: 'verification.recorded', payload });
    store.db.prepare('INSERT INTO outbox (message_id, seq, attempt_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(`matrix-${seq}`, seq, attemptId, 'verification.recorded', JSON.stringify(payload), nowIso());
    return { seq, candidateId, verdict, matrixVersion, matrixDigest, caseCount: cases.length };
  }, { label: 'recordMatrixVerdict' });
}

export function currentPreview(store, { projectId, taskId, revision }) {
  const row = store.db.prepare("SELECT preview_id, visibility, artifact_id, updated_at FROM preview_instances WHERE task_id = ? AND project_id = ? AND revision = ?").get(taskId, projectId, revision);
  if (!row) return { present: false, visibility: null, artifactId: null };
  const promotion = store.db.prepare('SELECT promotion_id, receipt_seq, receipt_path, artifact_id FROM preview_promotions WHERE preview_id = ? ORDER BY promoted_at DESC LIMIT 1').get(row.preview_id);
  return { present: true, ...row, promotion: promotion ?? null };
}

export { nowIso, shortId };
