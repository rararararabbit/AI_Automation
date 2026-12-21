// WB-REVIEW-COMMAND-ENVELOPE（0300）：review／accept 两类正式任务命令的命令层信封。
// 它们此前只走 review-commands.mjs 的领域入口（幂等键＝领域记录 id、没有 expectedRevision、grant 验证只在领域深处），
// 于是原 spec.md「写命令统一校验幂等版本和授权」那一条在九类里唯独这两类没有落到命令入口上。
// 本文件补齐的是**同一层信封**，不是第二套领域实现：
//   · idempotencyKey 走与其它七类同一张 task_commands 收据表、同一套"同键同主体同正文＝重放／异正文＝冲突"判据；
//     ——不能用 record.reviewId／acceptanceId 冒充独立幂等键（那只是"同一条领域记录被重复落地"）。
//   · expectedRevision 必须由调用方显式声明，并与 tasks.current_revision 比（不是从 record.revision 就默认对上）；
//   · grantRef（GRANT_ACTIONS 里的 REVIEW／ACCEPT）在调用点 checkGrant（由 task-commands 负责），记录里的 grantId
//     必须与本次命令引用的授权一致，避免"命令用一份授权、记录用另一份"两份效力各过一道。
//   · 领域写（ReviewStore）与命令收据落在同一条写事务：任何一步失败整体回滚（SAVEPOINT 组合），
//     不会出现"有收据无领域记录"或"有领域记录无收据"的半截事实。
// 上述三条硬规矩都不吃载荷自述：主体来自宿主会话，领域写由可信宿主装配。
import crypto from 'node:crypto';
import { StoreFailure, withWriteTransaction } from '../task-runtime/store.mjs';

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const nowIso = () => new Date().toISOString();

// 幂等正文里的"记录摘要"：键序稳定化再摘要（同一份内容不管字段顺序怎么排，摘要都一样；改一个字就不同）。
const canonical = value => (Array.isArray(value)
  ? value.map(canonical)
  : value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
    : value);
export const reviewRecordDigest = record => sha256(JSON.stringify(canonical(record)));

const DOMAIN = Object.freeze({
  review: { outcomeKey: 'review', table: 'review_records', idField: 'reviewId', label: '评审', action: 'REVIEW' },
  acceptance: { outcomeKey: 'acceptance', table: 'acceptance_records', idField: 'acceptanceId', label: '接受', action: 'ACCEPT' },
});

// 幂等：与其它任务命令同一张表同一判据（ workbook 的那份判据不复制到这里，形状保持一致即可）。
function replayOrThrow(store, { idempotencyKey, projectId, taskId, revision, actor, requestSha256 }) {
  const existing = store.db.prepare('SELECT command_id, project_id, task_id, revision, spec_digest, actor_kind, actor_id, request_sha256, effect_state, event_seq, result_json FROM task_commands WHERE idempotency_key = ?').get(idempotencyKey);
  if (!existing) return null;
  if (existing.project_id !== projectId || existing.task_id !== taskId || existing.revision !== revision || existing.actor_kind !== actor.kind || existing.actor_id !== actor.id) {
    throw new StoreFailure('STORE_IDEMPOTENCY_CONFLICT', `幂等键 ${idempotencyKey} 已登记在 ${existing.project_id}/${existing.task_id}@${existing.revision}（主体 ${existing.actor_kind}:${existing.actor_id}），本次却是 ${projectId}/${taskId}@${revision}（主体 ${actor.kind}:${actor.id}）：同键不同主体不算重放`, { commandId: existing.command_id });
  }
  if (existing.request_sha256 !== requestSha256) {
    throw new StoreFailure('STORE_IDEMPOTENCY_CONFLICT', `幂等键 ${idempotencyKey} 已登记另一份正文（已有 ${existing.request_sha256}，本次 ${requestSha256}）：不重做副作用`, { commandId: existing.command_id });
  }
  return { replayed: true, commandId: existing.command_id, effectState: existing.effect_state, eventSeq: existing.event_seq, specDigest: existing.spec_digest, result: existing.result_json ? JSON.parse(existing.result_json) : null };
}

// 收据外键指向 revisions：spec_digest 取库里登记的那一份，不由调用方声明（19.1 同法）。
function registeredSpecDigest(store, { projectId, taskId, revision }) {
  const row = store.db.prepare('SELECT spec_digest AS digest FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
  if (!row) throw new StoreFailure('STORE_PRECONDITION', `目标 ${projectId}/${taskId}@${revision} 没有修订登记：没有这份事实就不落收据`);
  return row.digest;
}

function taskCommandsReceipt(store, { idempotencyKey, projectId, taskId, revision, specDigest, requestSha256, expectedRevision, actor, grantId, eventSeq, outcome, label }) {
  const commandId = `tcmd-${crypto.randomBytes(8).toString('hex')}`;
  const settled = store.db.prepare(`INSERT INTO task_commands (command_id, idempotency_key, project_id, task_id, revision, spec_digest, request_sha256, expected_revision, actor_kind, actor_id, grant_id, effect_state, event_seq, result_json, recorded_at, settled_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPLIED', ?, ?, ?, ?)`)
    .run(commandId, idempotencyKey, projectId, taskId, revision, specDigest, requestSha256, String(expectedRevision), actor.kind, actor.id, grantId, eventSeq, JSON.stringify(outcome ?? null), nowIso(), nowIso());
  if (settled.changes !== 1) throw new StoreFailure('STORE_REVISION_CONFLICT', `${label}收据 ${commandId} 没落下去：同事务里这张行没写成功`);
  return commandId;
}

// kind: 'review' | 'acceptance'；write＝可信宿主装配的领域写（reviewWrite.review／reviewWrite.acceptance）。
export function recordReviewTaskCommand(store, {
  kind, idempotencyKey, projectId, taskId, expectedRevision, requestText, record, actor, grantId = null,
  matrixEventSeq = null, write = null,
}) {
  const semantics = DOMAIN[kind];
  if (!semantics) throw new StoreFailure('STORE_PRECONDITION', `评审/接受命令只认 ${Object.keys(DOMAIN).join('／')}，收到 ${JSON.stringify(kind)}`);
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new StoreFailure('STORE_PRECONDITION', `${semantics.label}命令必须带非空 idempotencyKey，收到 ${JSON.stringify(idempotencyKey)}`);
  }
  if (!projectId || !taskId) throw new StoreFailure('STORE_PRECONDITION', `${semantics.label}命令必须带完整主体（project/task）`);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
    throw new StoreFailure('STORE_PRECONDITION', `${semantics.label}命令的 expectedRevision 必须是 ≥1 的整数，收到 ${JSON.stringify(expectedRevision)}`);
  }
  if (!actor?.kind || !actor?.id) throw new StoreFailure('STORE_PRECONDITION', `${semantics.label}命令的主体必须来自宿主会话（kind＋id）`);
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new StoreFailure('STORE_PRECONDITION', `${semantics.label}命令必须带领域记录正文（record）`);
  if (typeof write !== 'function') {
    // 没有真实领域写就不要假装成功：这一句决定了此类命令不可能存在"缺后端也能返回 200"的形态。
    throw new StoreFailure('REVIEW_WRITE_NOT_ASSEMBLED', `${semantics.label}命令没有宿主装配的真实领域写：不接零件款的假按钮`);
  }
  const requestSha256 = sha256(String(requestText));
  return withWriteTransaction(store, () => {
    const existing = replayOrThrow(store, { idempotencyKey, projectId, taskId, revision: expectedRevision, actor, requestSha256 });
    // 重放与首次响应同形（WB-REPLAY-SHAPE）：业务结果仍在 review／acceptance 键，仅 replayed 为 true。
    if (existing) {
      return { replayed: true, commandId: existing.commandId, effectState: existing.effectState, eventSeq: existing.eventSeq, specDigest: existing.specDigest, [semantics.outcomeKey]: existing.result };
    }
    const task = store.db.prepare('SELECT current_revision, state FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
    if (!task) throw new StoreFailure('STORE_PRECONDITION', `${semantics.label}目标 ${taskId}（项目 ${projectId}）不存在：没有可登记的修订事实`);
    if (task.current_revision !== expectedRevision) {
      throw new StoreFailure('STORE_REVISION_CONFLICT', `${semantics.label}声明 expectedRevision=${expectedRevision}，库里当前修订是 ${task.current_revision}：只对当前修订登记`, { declared: expectedRevision, current: task.current_revision });
    }
    // 记录主体必须与命令主体、必须与声明的修订一致：领域记录自带的 revision 不能替命令承担版本前置。
    if (record.projectId !== projectId || record.taskId !== taskId || record.revision !== expectedRevision) {
      throw new StoreFailure('STORE_PRECONDITION', `${semantics.label}记录主体 ${record.projectId}/${record.taskId}@${record.revision} 与命令声明的 ${projectId}/${taskId}@${expectedRevision} 不一致：一个命令只对一个主体负责`);
    }
    // 命令引用的授权与记录引用的授权必须是同一份（避免两个授权各过一道、拼出一条没人大核准过的记录）。
    if (record.grantId !== grantId) {
      throw new StoreFailure('STORE_PRECONDITION', `${semantics.label}记录引用授权 ${JSON.stringify(record.grantId)}，命令引用 ${JSON.stringify(grantId)}：两者不是同一份，不合并它们的效力`);
    }
    // 领域写在这条事务里执行（内部再嵌 SAVEPOINT），它触出的事件 seq 同时成为收据的见证。
    const domain = write(record, matrixEventSeq);
    const eventSeq = domain?.recordedSeq ?? null;
    if (!Number.isInteger(eventSeq)) {
      throw new StoreFailure('STORE_PRECONDITION', `${semantics.label}领域写没有落出库内事件 seq：没有见证就不承认这次写入`);
    }
    const specDigest = registeredSpecDigest(store, { projectId, taskId, revision: expectedRevision });
    const outcome = { task: { projectId, taskId, revision: expectedRevision }, [semantics.idField]: record[semantics.idField], recordedSeq: eventSeq, domain };
    const commandId = taskCommandsReceipt(store, { idempotencyKey, projectId, taskId, revision: expectedRevision, specDigest, requestSha256, expectedRevision, actor, grantId, eventSeq, outcome, label: semantics.label });
    return { replayed: false, commandId, effectState: 'APPLIED', eventSeq, specDigest, [semantics.outcomeKey]: outcome };
  }, { label: `recordReviewTaskCommand-${kind}` });
}

export const REVIEW_COMMAND_DOMAIN = DOMAIN;
