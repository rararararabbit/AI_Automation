// 19.2（WB-DOMAIN-COMMANDS）：feedback／revise 类型化任务命令的库侧收据。
// 与 19.1 的 recordTaskCommand／recordCancelTaskCommand 同一套规矩：
// ① 主体只来自宿主会话（调用方传入的 actor 就是 host.subject，载荷署名不参与）；
// ② 授权已在 workbench 层 checkGrant 使用点复验（TASK_WRITE），这里不再二次判权——收据只记 grantId；
// ③ 幂等、收据与事件见证同一条写事务（复用导出的 withWriteTransaction，不另造事务实现）；
// ④ 拒绝一律在写事务里具名抛出：零新增事实（收据／事件／序列全都不动）。
// 领域语义（最小面，不自创状态机）：
// · feedback＝对「当前修订」记录一条反馈事实：不改任务状态、不换当前修订，只落 task.feedback 事件见证＋命令收据；
//   revision 必须等于库里 current_revision——错修订具名拒，不给"对旧修订补意见"留通道。
// · WB-FEEDBACK-ISSUE：合法反馈同时落一条可追溯 issue（既有 issues 表，store.mjs v1 起即有该表），
//   与 task.feedback 事件互指（事件 payload.issueId ↔ issue.evidence_seq），同键重放零新增 issue。
// · revise＝登记新修订并把当前修订显式切换过去：规格走既有 taskSpecOf 合同校验（workbench 层），
//   登记复用 upsertTask（含 REVISION_REGISTERED 见证与同摘要防漂），切换复用 setCurrentRevision（带
//   expectedRevision 前置与 REVISION_CURRENT before/after 见证）；收据绑到库内真出来的那条 REVISION_CURRENT 上。
import crypto from 'node:crypto';
import { StoreFailure, STORE, upsertTask, setCurrentRevision, REVISION_CURRENT, withWriteTransaction } from '../task-runtime/store.mjs';
import { emit } from '../task-runtime/events.mjs';

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const nowIso = () => new Date().toISOString();

// ── feedback→issue 关联（WB-FEEDBACK-ISSUE）────────────────────────────────
// 落点只有既有 issues 表（主树 store.mjs:331，v1 迁移建表，v2/v3 原样保留：issue_id/task_id/project_id/
// revision/state/evidence_seq/created_at）。全 packages 在本批之前没有任何 issues 写入者
// （INSERT INTO issues 零命中）——这是明确核定过的缺口，按原 19.2 授权（"真实HTTP正例产生issue/revision/
// 事件"）补最小真实写入；不建平行事实库、不改迁移、不自创状态机。
// state 词汇沿用仓内既有 issue 状态词（memory store 的 issue_pattern 与既有提案 H08 的
// open/resolved 二态）：反馈没有"同场景复验 PASS"证据，只能 open，绝不自报 resolved——关闭路径不在本批。
export const FEEDBACK_ISSUE_STATE = 'open';
// issue 身份由命令幂等键确定性派生：同键重放天然同一个 id（重放路径根本不走到插入，主键是第二道兜底）；
// 派生域带 'feedback-issue:' 前缀，与其它按键派生的 id 空间隔开。
export const feedbackIssueId = idempotencyKey => `issue-fb-${sha256(`feedback-issue:${idempotencyKey}`).slice(0, 24)}`;

function taskCommandsReceipt(store, { idempotencyKey, projectId, taskId, revision, specDigest, requestSha256, expectedRevision, actor, grantId, eventSeq, outcome, label }) {
  const commandId = `tcmd-${crypto.randomBytes(8).toString('hex')}`;
  const settled = store.db.prepare(`INSERT INTO task_commands (command_id, idempotency_key, project_id, task_id, revision, spec_digest, request_sha256, expected_revision, actor_kind, actor_id, grant_id, effect_state, event_seq, result_json, recorded_at, settled_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPLIED', ?, ?, ?, ?)`)
    .run(commandId, idempotencyKey, projectId, taskId, revision, specDigest, requestSha256, expectedRevision, actor.kind, actor.id, grantId, eventSeq, JSON.stringify(outcome ?? null), nowIso(), nowIso());
  if (settled.changes !== 1) throw new StoreFailure('STORE_REVISION_CONFLICT', `${label}收据 ${commandId} 没落下去：同事务里这张行没写成功`);
  return commandId;
}

// 幂等先比主体与正文（与 19.1 同判）：同键同主体同正文＝重放交回原收据；同键异主体/异正文＝具名冲突。
// 重放返回值带 spec_digest（收据行里登记的那份，与首次响应同源），业务结果由各命令在调用点按首次形状展开——
// WB-REPLAY-SHAPE：重放响应必须与首次响应同形（仅 replayed 不同），不能把业务结果折进通用 result 键里丢字段。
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

// 收据没有自己的 spec，但 task_commands.spec_digest 是 NOT NULL：填目标修订在 revisions 表里的规格摘要（19.1 cancel 同法）。
function registeredSpecDigest(store, { projectId, taskId, revision }) {
  const row = store.db.prepare('SELECT spec_digest AS digest FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
  if (!row) throw new StoreFailure('STORE_PRECONDITION', `目标 ${projectId}/${taskId}@${revision} 没有修订登记：没有这份事实就不落收据`);
  return row.digest;
}

// feedback：对当前修订记录一条反馈事实，并落一条可追溯 issue（state=open，evidence_seq=task.feedback 事件）。
// revision 前置＝必须等于库里 current_revision。
export function recordFeedbackTaskCommand(store, {
  idempotencyKey, projectId, taskId, revision, requestText, feedback, actor, grantId = null,
}) {
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new StoreFailure('STORE_PRECONDITION', `反馈命令必须带非空 idempotencyKey，收到 ${JSON.stringify(idempotencyKey)}`);
  }
  if (!projectId || !taskId) throw new StoreFailure('STORE_PRECONDITION', `反馈命令必须带完整主体（project/task），收到 ${JSON.stringify({ projectId, taskId })}`);
  if (!Number.isInteger(revision) || revision < 1) throw new StoreFailure('STORE_PRECONDITION', `反馈命令的 revision 必须是 ≥1 的整数，收到 ${JSON.stringify(revision)}`);
  if (!actor?.kind || !actor?.id) throw new StoreFailure('STORE_PRECONDITION', '反馈命令的主体必须来自宿主会话（kind＋id）');
  // feedback 只进事件见证与结果（领域事实），不进 requestText——幂等正文由 workbench 层的 requestText 统一代表（19.1 同契）。
  if (typeof feedback !== 'string' || !feedback.trim()) {
    throw new StoreFailure('STORE_PRECONDITION', '反馈命令必须带非空 feedback 正文：空反馈不是一条领域事实');
  }
  const requestSha256 = sha256(String(requestText));
  return withWriteTransaction(store, () => {
    const replayed = replayOrThrow(store, { idempotencyKey, projectId, taskId, revision, actor, requestSha256 });
    // 重放与首次响应同形（WB-REPLAY-SHAPE）：feedback 业务结果仍在 feedback 键，specDigest 不丢，仅 replayed 为 true。
    if (replayed) return { replayed: true, commandId: replayed.commandId, effectState: replayed.effectState, eventSeq: replayed.eventSeq, specDigest: replayed.specDigest, feedback: replayed.result };
    const task = store.db.prepare('SELECT current_revision, state FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
    if (!task) throw new StoreFailure('STORE_PRECONDITION', `反馈目标 ${taskId}（项目 ${projectId}）不存在：没有可反馈的任务`);
    if (task.current_revision !== revision) {
      throw new StoreFailure('STORE_REVISION_CONFLICT', `反馈声明 revision=${revision}，库里当前修订是 ${task.current_revision}：只接受对当前修订的反馈，错修订不给记`, { declared: revision, current: task.current_revision });
    }
    const specDigest = registeredSpecDigest(store, { projectId, taskId, revision });
    // 反馈是一次有事实的写：任务级见证（无 attempt——反馈不挂任何执行），主体齐全才可记。
    // issue 与事件互指且同一条写事务：事件 payload 带 issueId，issue.evidence_seq 指回库内这条事件 seq；
    // 任何一步失败整体回滚（withWriteTransaction），不留"有事件无 issue／有 issue 无收据"的半截事实。
    const updatedAt = store.db.prepare('SELECT updated_at AS u FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId).u;
    const issueId = feedbackIssueId(idempotencyKey);
    const dup = store.db.prepare('SELECT issue_id FROM issues WHERE issue_id = ?').get(issueId);
    if (dup) {
      throw new StoreFailure(STORE.PRECONDITION, `反馈 issue ${issueId}（幂等键 ${idempotencyKey} 派生）已存在但没有可重放的命令收据：这是异常残留，不允许叠写第二条 issue`, { issueId, idempotencyKey });
    }
    const eventSeq = emit(store, { attemptId: null, projectId, taskId, revision, kind: 'task.feedback', payload: { feedback, fromState: task.state, currentRevision: revision, updatedAt, issueId } });
    const issueRow = store.db.prepare('INSERT INTO issues (issue_id, task_id, project_id, revision, state, evidence_seq, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(issueId, taskId, projectId, revision, FEEDBACK_ISSUE_STATE, eventSeq, nowIso());
    if (issueRow.changes !== 1) throw new StoreFailure(STORE.PRECONDITION, `反馈 issue ${issueId} 没落下去：同事务里这一行没写成功`);
    const outcome = { task: { projectId, taskId, revision, state: task.state }, feedbackRecorded: true, issue: { issueId, state: FEEDBACK_ISSUE_STATE, evidenceSeq: eventSeq } };
    const commandId = taskCommandsReceipt(store, { idempotencyKey, projectId, taskId, revision, specDigest, requestSha256, expectedRevision: String(revision), actor, grantId, eventSeq, outcome, label: '反馈' });
    return { replayed: false, commandId, effectState: 'APPLIED', eventSeq, specDigest, feedback: outcome };
  }, { label: 'recordFeedbackTaskCommand' });
}

// revise：登记新修订并把当前修订显式切过去。expectedRevision 前置＝库里 current_revision。
export function recordReviseTaskCommand(store, {
  idempotencyKey, projectId, taskId, expectedRevision, requestText, spec, actor, grantId = null,
}) {
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new StoreFailure('STORE_PRECONDITION', `修订命令必须带非空 idempotencyKey，收到 ${JSON.stringify(idempotencyKey)}`);
  }
  if (!projectId || !taskId) throw new StoreFailure('STORE_PRECONDITION', `修订命令必须带完整主体（project/task），收到 ${JSON.stringify({ projectId, taskId })}`);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) throw new StoreFailure('STORE_PRECONDITION', `修订命令的 expectedRevision 必须是 ≥1 的整数，收到 ${JSON.stringify(expectedRevision)}`);
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new StoreFailure('STORE_PRECONDITION', '修订命令必须带完整 TaskSpec 正文（spec）');
  if (!Number.isInteger(spec.revision) || spec.revision < 1) throw new StoreFailure('STORE_PRECONDITION', `修订命令的 spec.revision 必须是 ≥1 的整数，收到 ${JSON.stringify(spec.revision)}`);
  if (!actor?.kind || !actor?.id) throw new StoreFailure('STORE_PRECONDITION', '修订命令的主体必须来自宿主会话（kind＋id）');
  const requestSha256 = sha256(String(requestText));
  return withWriteTransaction(store, () => {
    // 重放比对用 spec.revision：收据行的 revision 记的是新修订（登记落点），不是并发前置 expectedRevision；
    // 同键同正文重放时两个值一致，错修订的新命令会被 subject/正文比对或下面的前置检查具名拒。
    const replayed = replayOrThrow(store, { idempotencyKey, projectId, taskId, revision: spec.revision, actor, requestSha256 });
    // 重放与首次响应同形（WB-REPLAY-SHAPE）：revised 业务结果仍在 revised 键，specDigest 不丢，仅 replayed 为 true。
    if (replayed) return { replayed: true, commandId: replayed.commandId, effectState: replayed.effectState, eventSeq: replayed.eventSeq, specDigest: replayed.specDigest, revised: replayed.result };
    const task = store.db.prepare('SELECT current_revision, state FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
    if (!task) throw new StoreFailure('STORE_PRECONDITION', `修订目标 ${taskId}（项目 ${projectId}）不存在：没有可修订的任务`);
    if (task.current_revision !== expectedRevision) {
      throw new StoreFailure('STORE_REVISION_CONFLICT', `修订声明 expectedRevision=${expectedRevision}，库里当前修订是 ${task.current_revision}：修订只能从当前修订出发`, { declared: expectedRevision, current: task.current_revision });
    }
    if (spec.revision === expectedRevision) {
      throw new StoreFailure('STORE_REVISION_CONFLICT', `修订命令的新修订 ${spec.revision} 与当前修订相同：同一修订不能对自己修订`, { declared: spec.revision, current: task.current_revision });
    }
    if (spec.revision < expectedRevision) {
      throw new StoreFailure('STORE_REVISION_CONFLICT', `修订命令的新修订 ${spec.revision} 小于当前修订 ${expectedRevision}：修订不回退`, { declared: spec.revision, current: task.current_revision });
    }
    // 登记与切换都走既有登记路径（含各自的事件见证），再绑收据到真出来的那条 REVISION_CURRENT 上。
    upsertTask(store, { projectId, taskId, revision: spec.revision, state: task.state, spec });
    setCurrentRevision(store, { projectId, taskId, revision: spec.revision, expectedRevision });
    const witness = store.db.prepare(`SELECT seq FROM events WHERE project_id = ? AND task_id = ? AND revision = ? AND kind = ? ORDER BY seq DESC LIMIT 1`)
      .get(projectId, taskId, spec.revision, REVISION_CURRENT);
    if (!witness) throw new StoreFailure('STORE_PRECONDITION', `修订找不到本次 revision.current 事件见证（${projectId}/${taskId}@${spec.revision}）：没有见证就不算修订完成，收据也不落`);
    const specDigest = registeredSpecDigest(store, { projectId, taskId, revision: spec.revision });
    const after = store.db.prepare('SELECT state FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
    const outcome = { task: { projectId, taskId, revision: spec.revision, previousRevision: expectedRevision, state: after.state } };
    const commandId = taskCommandsReceipt(store, { idempotencyKey, projectId, taskId, revision: spec.revision, specDigest, requestSha256, expectedRevision: String(expectedRevision), actor, grantId, eventSeq: witness.seq, outcome, label: '修订' });
    return { replayed: false, commandId, effectState: 'APPLIED', eventSeq: witness.seq, specDigest, revised: outcome };
  }, { label: 'recordReviseTaskCommand' });
}
