import fs from 'node:fs';
import crypto from 'node:crypto';
import { recordReview, recordAcceptance, rejudgeQualification, H10ReviewError } from './review.mjs';
import { withWriteTransaction, insertEvent } from '../task-runtime/store.mjs';
import { checkGrant } from '../context/action-grant.mjs';
import { emit } from '../task-runtime/events.mjs';
import { taskSpecOf } from '../context/task-spec.mjs';
import { digestOf } from '../design-contracts.mjs';

const fail = (code, message) => { throw new H10ReviewError(code, message); };
const descriptors = {
  review: { table: 'review_records', id: 'review_id', field: 'reviewId', validate: recordReview, event: 'review.recorded' },
  acceptance: { table: 'acceptance_records', id: 'acceptance_id', field: 'acceptanceId', validate: recordAcceptance, event: 'acceptance.recorded' },
};

// 同一RunStore中的完整记录、事件和outbox原子提交；旧不完整行保持可见但不能冒充新记录。
// productionGrantFor（可缺省）：可信宿主注入的生产授权解析器，仅由 factory 配置接收，
// 不接受 HTTP request 对象替换；grantFor 为函数时用于解析单独 PRODUCTION_RELEASE 授权，
// 未提供则生产资格明确不授予。grantFor 为对象时沿用既有兼容路径（rejudgeQualification
// 按 PRODUCTION_RELEASE 动作从集合中查找），productionGrantFor 不参与。
export function createReviewStore({ store, memoryPort, grantFor, productionGrantFor = null, issuerRegistry, resolveSourceRef, manifestFor }) {
  const state = record => {
    const row = store.db.prepare(`SELECT t.current_revision, r.task_spec_json FROM tasks t JOIN revisions r
      ON r.project_id=t.project_id AND r.task_id=t.task_id AND r.revision=t.current_revision
      WHERE t.project_id=? AND t.task_id=?`).get(record.projectId, record.taskId);
    if (!row || row.current_revision !== record.revision) fail('REVIEW_BINDING', '记录不属于当前任务修订');
    const spec = taskSpecOf(JSON.parse(row.task_spec_json));
    if (spec.projectId !== record.projectId || spec.taskId !== record.taskId || spec.revision !== record.revision) fail('REVIEW_BINDING', 'TaskSpec正文身份不符');
    return { seq: store.db.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM events WHERE project_id=?').get(record.projectId).seq,
      specDigest: digestOf(spec) };
  };
  const persist = (kind, record, matrixEventSeq) => {
    const type = descriptors[kind];
    const before = state(record);
    if (!memoryPort || memoryPort.status().projectId !== record.projectId) fail('MEMORY_SCOPE_MISMATCH', '评审消费的记忆必须属于同一项目');
    memoryPort.requireThroughSeq(before.seq, { action: 'review' });
    const grant = typeof grantFor === 'function' ? grantFor(record.grantId) : null;
    if (!grant || grant.grantId !== record.grantId) fail('AUTHORIZATION_REQUIRED', '可信宿主没有这份记录使用的授权');
    const validated = type.validate(store, { [kind]: record, grant, matrixEventSeq, issuerRegistry, resolveSourceRef });
    return withWriteTransaction(store, () => {
      const current = state(record);
      if (current.seq !== before.seq || current.specDigest !== before.specDigest) fail('REVIEW_STATE_CHANGED', '评审验证期间任务状态已变化，需重新验证');
      const previous = store.db.prepare(`SELECT record_json, binding_json, evidence_seq FROM ${type.table} WHERE ${type.id}=?`).get(record[type.field]);
      if (previous) {
        if (!previous.record_json || !previous.binding_json
          || digestOf(JSON.parse(previous.record_json)) !== digestOf(validated.record)
          || digestOf(JSON.parse(previous.binding_json)) !== digestOf(validated.binding)) fail('REVIEW_RECORD_CONFLICT', '同一记录ID已存在不同内容，历史记录不能覆盖');
        return { record: JSON.parse(previous.record_json), binding: JSON.parse(previous.binding_json), recordedSeq: previous.evidence_seq, replayed: true };
      }
      const payload = { recordId: record[type.field], candidateId: record.candidateId, record: validated.record, binding: validated.binding,
        ...(kind === 'acceptance' ? { ownerAcceptedAfter: true } : {}) };
      const seq = emit(store, { attemptId: validated.binding.matrixEventAttemptId, projectId: record.projectId, taskId: record.taskId,
        revision: record.revision, kind: type.event, payload });
      if (kind === 'review') {
        store.db.prepare(`INSERT INTO review_records (review_id,task_id,project_id,revision,attempt_id,verdict,reviewer,grant_id,evidence_seq,created_at,record_json,binding_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(record.reviewId,record.taskId,record.projectId,record.revision,validated.binding.matrixEventAttemptId,
          record.verdict,record.reviewer.id,record.grantId,seq,validated.recordedAt,JSON.stringify(validated.record),JSON.stringify(validated.binding));
      } else {
        store.db.prepare(`INSERT INTO acceptance_records (acceptance_id,task_id,project_id,revision,attempt_id,scope,actor,grant_id,evidence_seq,created_at,record_json,binding_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(record.acceptanceId,record.taskId,record.projectId,record.revision,validated.binding.matrixEventAttemptId,
          JSON.stringify(record.scope),record.actor.id,record.grantId,seq,validated.recordedAt,JSON.stringify(validated.record),JSON.stringify(validated.binding));
        store.db.prepare('UPDATE stage_attempts SET owner_accepted=1 WHERE attempt_id=?').run(validated.binding.matrixEventAttemptId);
      }
      store.db.prepare('INSERT INTO outbox (message_id,seq,attempt_id,kind,payload_json,created_at) VALUES (?,?,?,?,?,?)')
        .run(`${kind}-${record[type.field]}`,seq,validated.binding.matrixEventAttemptId,type.event,JSON.stringify(payload),validated.recordedAt);
      return { record: validated.record, binding: validated.binding, recordedSeq: seq, replayed: false };
    }, { label: `persist-${kind}` });
  };
  // 持久化撤销（scoped isolated fix，2026-10-25）：append-only revocation event + outbox，
  // 与原接受记录落在同一 RunStore 写事务。不改 DB schema、不改 events.mjs 事件登记集合——
  // revocation 事件经 insertEvent（不做 kind 枚举过滤）直接落库，read 侧认得 'acceptance.revoked' 闭环。
  // 授权语义：撤销者必须是原始接受所有者（actor 完全一致），其授权经现有 grant 验证器重验有效
  // （未过期/未撤销/主体匹配/范围匹配）方可撤销；现有授权词表无 REVOKE 动作，撤销者持有非 ACCEPT
  // 授权时报告精确缺失契约（需要 action=REVOKE 的新授权类型）。
  const revokeAcceptance = (record, matrixEventSeq) => {
    const identity = { projectId: record.projectId, taskId: record.taskId, revision: record.revision };
    if (!identity.projectId || !identity.taskId || !Number.isInteger(identity.revision)) fail('ACCEPTANCE_REVOKE', '撤销必须给出完整主体（project/task/revision）');
    if (!record.acceptanceId || typeof record.acceptanceId !== 'string') fail('ACCEPTANCE_REVOKE', '撤销必须指定要撤销的接受记录 acceptanceId');
    const before = state(identity);
    if (!memoryPort || memoryPort.status().projectId !== identity.projectId) fail('MEMORY_SCOPE_MISMATCH', '撤销消费的记忆必须属于同一项目');
    memoryPort.requireThroughSeq(before.seq, { action: 'review' });
    return withWriteTransaction(store, () => {
      const current = state(identity);
      if (current.seq !== before.seq || current.specDigest !== before.specDigest) fail('REVIEW_STATE_CHANGED', '撤销验证期间任务状态已变化，需重新验证');
      const target = store.db.prepare(`SELECT acceptance_id, attempt_id, actor, grant_id, evidence_seq, record_json, binding_json
        FROM acceptance_records WHERE acceptance_id=? AND project_id=? AND task_id=? AND revision=?`)
        .get(record.acceptanceId, identity.projectId, identity.taskId, identity.revision);
      if (!target || !target.record_json || !target.binding_json) fail('ACCEPTANCE_REVOKE', `接受 ${record.acceptanceId} 不存在于 ${identity.projectId}/${identity.taskId}@${identity.revision}，无法撤销`);
      const storedRecord = JSON.parse(target.record_json);
      const storedBinding = JSON.parse(target.binding_json);
      // 候选绑定核对（ROOT 返修项 2）：请求给出的 candidateId 必须与存储接受记录一致，
      // 不能无视请求中的不同候选而继续撤销。
      if (record.candidateId !== undefined && record.candidateId !== null && record.candidateId !== storedRecord.candidateId) {
        fail('ACCEPTANCE_REVOKE', `撤销请求候选 ${record.candidateId} 与接受记录 ${record.acceptanceId} 的候选 ${storedRecord.candidateId} 不符：撤销必须绑定原接受记录的候选`);
      }
      // 矩阵绑定核对（ROOT 返修项 2）：提供 matrixEventSeq 时必须与接受记录存储绑定一致，
      // 不能无视请求中的不同矩阵事件。
      if (matrixEventSeq !== undefined && matrixEventSeq !== null) {
        const boundSeq = storedBinding?.matrixEventSeq ?? null;
        if (boundSeq === null || Number(matrixEventSeq) !== Number(boundSeq)) {
          fail('ACCEPTANCE_REVOKE', `撤销请求矩阵事件 seq=${matrixEventSeq} 与接受记录绑定的矩阵事件 seq=${boundSeq ?? '无'} 不符：撤销必须绑定原接受记录消费的矩阵事件`);
        }
      }
      const owner = storedRecord.actor ?? null;
      const actorId = record.actor?.id ?? null;
      if (!owner || !actorId || owner.kind !== record.actor.kind || owner.id !== actorId || target.actor !== actorId) {
        fail('ACCEPTANCE_REVOKE', `撤销主体 ${actorId ?? '未知'} 不是接受 ${record.acceptanceId} 的原始所有者 ${target.actor}：撤销必须由原始接受所有者本人发起`);
      }
      const prior = store.db.prepare(`SELECT seq, payload_json FROM events WHERE kind='acceptance.revoked' AND project_id=? AND task_id=? AND revision=? AND seq<=? ORDER BY seq`)
        .all(identity.projectId, identity.taskId, identity.revision, current.seq);
      const priorRevocation = prior.map(row => { try { return { seq: row.seq, ...JSON.parse(row.payload_json) }; } catch { return null; } })
        .find(row => row && row.acceptanceId === record.acceptanceId);
      const grantId = record.grantId ?? target.grant_id ?? null;
      const grant = typeof grantFor === 'function' ? grantFor(grantId) : null;
      if (!grant || grant.grantId !== grantId) fail('AUTHORIZATION_REQUIRED', '可信宿主没有撤销者使用的有效授权');
      if (grant.action !== 'ACCEPT') {
        // 现有授权类型无法保守授权撤销：授权词表无 REVOKE 动作，且撤销者授权不是 ACCEPT。
        fail('AUTHORIZATION_REQUIRED', `授权 ${grant.grantId} 动作是 ${grant.action}；授权词表无 REVOKE 类型，无法保守授权撤销：需要新增 action=REVOKE 的授权契约`);
      }
      const revokedAt = new Date().toISOString();
      checkGrant(grant, {
        subject: { kind: owner.kind, id: owner.id },
        action: 'ACCEPT',
        scope: [`project:${identity.projectId}`],
        candidateScope: { projectId: identity.projectId, taskId: identity.taskId, revision: identity.revision, candidateId: storedRecord.candidateId ?? null },
        now: revokedAt, issuerRegistry, resolveSourceRef,
      });
      const revokedBy = { kind: owner.kind, id: owner.id };
      // 幂等语义（ROOT 返修项 1）：同一合法撤销请求（同 acceptanceId/撤销主体/授权/候选/矩阵绑定）
      // 已存在撤销事件时，幂等返回原 revokedSeq 且 seq 零新增（零写入）；不同请求身份或撤销内容
      // 冲突则拒绝，历史不可重复撤销或覆盖。
      if (priorRevocation) {
        const sameRequest = priorRevocation.acceptanceId === record.acceptanceId
          && priorRevocation.revokedBy?.kind === revokedBy.kind && priorRevocation.revokedBy?.id === revokedBy.id
          && (priorRevocation.grantId ?? null) === (grant.grantId ?? null)
          && (priorRevocation.candidateId ?? null) === (storedRecord.candidateId ?? null);
        if (!sameRequest) {
          fail('REVIEW_RECORD_CONFLICT', `接受 ${record.acceptanceId} 已存在不同身份的撤销事件：历史不能重复撤销或覆盖`);
        }
        return { acceptanceId: record.acceptanceId, revokedAt: priorRevocation.revokedAt ?? revokedAt, revokedBy: priorRevocation.revokedBy ?? revokedBy,
          grantId: priorRevocation.grantId ?? null, revokedSeq: priorRevocation.seq, revoked: true, replayed: true };
      }
      const payload = { acceptanceId: record.acceptanceId, revokedAt, revokedBy, grantId: grant.grantId ?? null, candidateId: storedRecord.candidateId ?? null };
      const seq = insertEvent(store, { attemptId: target.attempt_id, projectId: identity.projectId, taskId: identity.taskId,
        revision: identity.revision, kind: 'acceptance.revoked', payload });
      store.db.prepare('INSERT INTO outbox (message_id,seq,attempt_id,kind,payload_json,created_at) VALUES (?,?,?,?,?,?)')
        .run(`revocation-${record.acceptanceId}`, seq, target.attempt_id, 'acceptance.revoked', JSON.stringify(payload), revokedAt);
      return { acceptanceId: record.acceptanceId, revokedAt, revokedBy, grantId: grant.grantId ?? null, revokedSeq: seq, revoked: true };
    }, { label: 'revoke-acceptance' });
  };
  const read = ({ projectId, taskId, revision, atSeq = store.seq() }) => {
    const result = { reviews: [], acceptances: [], legacyIncomplete: [] };
    // 已撤销集合：同主体当前水位下的 revocation 事件；atSeq 早于撤销事件时（旧快照）不受影响。
    const revokedRows = store.db.prepare(`SELECT seq, payload_json FROM events WHERE kind='acceptance.revoked' AND project_id=? AND task_id=? AND revision=? AND seq<=? ORDER BY seq`)
      .all(projectId, taskId, revision, atSeq);
    const revoked = new Map();
    for (const row of revokedRows) {
      let payload = null;
      try { payload = JSON.parse(row.payload_json); } catch { payload = null; }
      if (payload?.acceptanceId) revoked.set(payload.acceptanceId, { seq: row.seq, revokedAt: payload.revokedAt, revokedBy: payload.revokedBy, grantId: payload.grantId ?? null });
    }
    for (const [kind, type] of Object.entries(descriptors)) {
      const rows = store.db.prepare(`SELECT ${type.id} AS id,record_json,binding_json,evidence_seq FROM ${type.table}
        WHERE project_id=? AND task_id=? AND revision=? AND COALESCE(evidence_seq,0)<=? ORDER BY evidence_seq`)
        .all(projectId,taskId,revision,atSeq);
      for (const row of rows) {
        if (!row.record_json || !row.binding_json) result.legacyIncomplete.push({ kind, id: row.id });
        else if (kind === 'acceptance' && revoked.has(row.id)) { /* 已撤销的接受不进入资格消费列表 */ }
        else result[kind === 'review' ? 'reviews' : 'acceptances'].push({ record: JSON.parse(row.record_json), binding: JSON.parse(row.binding_json), recordedSeq: row.evidence_seq });
      }
    }
    result.revoked = [...revoked.entries()].map(([acceptanceId, info]) => ({ acceptanceId, ...info }));
    return result;
  };
  const qualification = request => {
    const identity = { projectId: request.projectId, taskId: request.taskId, revision: request.revision, candidateId: request.candidateId };
    const before = state(identity);
    if (!memoryPort || memoryPort.status().projectId !== identity.projectId) fail('MEMORY_SCOPE_MISMATCH', '资格重判需要同项目记忆');
    memoryPort.requireThroughSeq(before.seq, { action: 'review' });
    const manifest = typeof manifestFor === 'function' ? manifestFor(identity) : null;
    if (!manifest?.path) fail('QUALIFICATION_UNVERIFIED', '可信宿主未提供当前候选manifest来源');
    const currentManifestDigest = crypto.createHash('sha256').update(fs.readFileSync(manifest.path)).digest('hex');
    const stored = read(identity);
    const result = rejudgeQualification({ store, projectId: identity.projectId, taskId: identity.taskId,
      revision: identity.revision, candidateId: identity.candidateId, currentManifestDigest,
      records: stored.acceptances.slice().reverse().map(row => row.record),
      reviewRecords: stored.reviews.slice().reverse().map(row => row.record),
      grantById: grantFor, productionGrantFor, issuerRegistry, resolveSourceRef });
    if (state(identity).seq !== before.seq) fail('REVIEW_STATE_CHANGED', '重判期间任务状态已变化');
    return { ...result, source: 'run-store', recordsThroughSeq: before.seq, currentManifestDigest };
  };
  return { qualification, recordReview: (record, matrixEventSeq) => persist('review', record, matrixEventSeq),
    recordAcceptance: (record, matrixEventSeq) => persist('acceptance', record, matrixEventSeq),
    revokeAcceptance: (record, matrixEventSeq) => revokeAcceptance(record, matrixEventSeq), read };
}
