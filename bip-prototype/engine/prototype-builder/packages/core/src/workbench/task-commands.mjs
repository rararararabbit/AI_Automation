import { H10ReviewError } from '../workflow/review.mjs';
// 19.1：任务写命令的类型化处理器（本批做 create-task 与 cancel-task；19.1b 续上 start-task 与 resume-task）。
// 19.2（WB-DOMAIN-COMPOSE 合入前组合）：在 19.1b 生命周期之上叠加 task-feedback／task-revise 两类型——
// 只增不删：start/resume 的枚举、形状与派发一字不动，feedback/revise 走 ./feedback-commands.mjs
// （同一 TASK_WRITE 授权使用点复验、同一幂等收据契约；feedback 落可追溯 issue）。
// 三条硬规矩，逐条都在使用点判、不靠调用方自述：
// ① 主体只来自宿主会话（session 绑定的 kind＋id），载荷里再怎么写都不算；
// ② 授权必须是一份真 TASK_WRITE 授权，经 checkGrant 在使用点复验（签发者登记、来源受控记录、有效期、范围、条件）；
// ③ TaskSpec 走既有合同 taskSpecOf＋validateContract('task.v1') 全量校验，缺字段/空输入/摘要不符一律具名拒，
//    然后由 recordTaskCommand 在同一条写事务里落"命令收据＋任务/修订登记＋事件见证"。
// 19.1b start/resume：沿用 cancel 的同一形状——命令的真实落点是 READY（已排队／已恢复可领取），不是伪造 RUNNING；
//    attempt 归执行链（claim）所有，这里不创建也不认领任何 attempt；状态机合法性以 store 的 TASK_TRANSITIONS 为唯一权威。
// 这里不创建 attempt：创建之前没有 attempt，造一条假的去塞命令表就是用伪造主体签字。
import { WORKBENCH, WorkbenchFailure } from './routes.mjs';
import { PackFailure } from '../errors.mjs';
import { StoreFailure, recordTaskCommand, TASK_COMMAND_ABSENT, upsertTask, recordCancelTaskCommand, recordLifecycleTaskCommand } from '../task-runtime/store.mjs';
import { recordFeedbackTaskCommand, recordReviseTaskCommand } from './feedback-commands.mjs';
import { dispatchPreviewCommand } from './preview-commands.mjs';
import { checkGrant } from '../context/action-grant.mjs';
import { taskSpecOf, taskSpecDigest } from '../context/task-spec.mjs';
import { recordReviewTaskCommand, reviewRecordDigest } from './review-task-commands.mjs';

// 19.3（WB-PREVIEW-COMMANDS）：preview-promote／preview-rollback 并入同一命令入口——
// 与六类既有命令同一 idempotencyKey／grant／当前修订校验，派发走 ./preview-commands.mjs。
// WB-REVIEW-COMMAND-ENVELOPE：task-review／task-accept 补齐九类里的最后两类（原 spec.md:96 的 review/accept）——
// 与其余七类同一信封（非空 idempotencyKey、显式 expectedRevision、grantRef 在使用点 checkGrant），
// 派发走 ./review-task-commands.mjs；旧 /api/commands/review 的评审/接受名称也映射本信封；进程内领域API保持原职责。
export const TASK_COMMAND_TYPES = Object.freeze(['create-task', 'cancel-task', 'start-task', 'resume-task', 'task-feedback', 'task-revise', 'task-review', 'task-accept', 'preview-promote', 'preview-rollback']);
export const TASK_COMMAND_SCHEMA = 'yondesign.task-command/v1';

const refusable = value => {
  if (value instanceof WorkbenchFailure) return value;
  if (value instanceof H10ReviewError || value instanceof PackFailure || value instanceof StoreFailure || value?.name === 'MemoryGateFailure') return new WorkbenchFailure(value.code ?? 'TASK_COMMAND_REFUSED', String(value.message ?? value), value.details ?? null);
  return new WorkbenchFailure('TASK_COMMAND_REFUSED', String(value?.message ?? value));
};

function assertCommandShape(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new WorkbenchFailure(WORKBENCH.WRITE, '任务命令正文必须是 JSON 对象');
  if (body.schemaVersion !== undefined && body.schemaVersion !== TASK_COMMAND_SCHEMA) {
    throw new WorkbenchFailure(WORKBENCH.WRITE, `任务命令形状不认识：${JSON.stringify(body.schemaVersion)}`);
  }
  if (!Object.hasOwn(body, 'type') || typeof body.type !== 'string' || !TASK_COMMAND_TYPES.includes(body.type)) {
    const named = TASK_COMMAND_TYPES.join('／');
    throw new WorkbenchFailure(WORKBENCH.WRITE, `未登记的任务命令 ${JSON.stringify(body?.type)}：本入口只提供 ${named}，名单外没有实现，不静默当成已支持`);
  }
  if (typeof body.idempotencyKey !== 'string' || !body.idempotencyKey.trim()) {
    throw new WorkbenchFailure(WORKBENCH.WRITE, '任务命令必须带非空 idempotencyKey：缺它就没法区分重放与第二次副作用');
  }
  // cancel-task／start-task／resume-task 不需要 spec / expectedRevision；create-task 需要。
  if (body.type === 'create-task') {
    if (body.expectedRevision !== undefined && body.expectedRevision !== TASK_COMMAND_ABSENT) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `创建命令的 expectedRevision 只能是 "ABSENT"（实得 ${JSON.stringify(body.expectedRevision)}）：新操作没有"当前修订"可比`);
    }
    if (!body.spec || typeof body.spec !== 'object' || Array.isArray(body.spec)) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, '创建命令必须带完整 TaskSpec 正文（spec）：不接"以后再补"');
    }
  } else if (body.type === 'cancel-task') {
    if (!body.taskId || typeof body.taskId !== 'string') {
      throw new WorkbenchFailure(WORKBENCH.WRITE, '取消命令必须带 taskId');
    }
    if (body.revision === undefined || !Number.isInteger(body.revision) || body.revision < 1) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, '取消命令的 revision 必须是 ≥1 的整数');
    }
  } else if (body.type === 'task-feedback') {
    // 19.2 feedback：对当前修订记录反馈事实并落可追溯 issue。主体/授权与其它类型同一套，形状这里点名。
    if (!body.taskId || typeof body.taskId !== 'string') {
      throw new WorkbenchFailure(WORKBENCH.WRITE, '反馈命令必须带 taskId');
    }
    if (body.revision === undefined || !Number.isInteger(body.revision) || body.revision < 1) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `反馈命令的 revision 必须是 ≥1 的整数，收到 ${JSON.stringify(body.revision)}`);
    }
    if (typeof body.feedback !== 'string' || !body.feedback.trim()) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, '反馈命令必须带非空 feedback 正文：空反馈不是一条领域事实');
    }
  } else if (body.type === 'task-revise') {
    // 19.2 revise：登记新修订并显式切换当前修订。expectedRevision 是并发前置，spec 走既有合同校验。
    if (!body.taskId || typeof body.taskId !== 'string') {
      throw new WorkbenchFailure(WORKBENCH.WRITE, '修订命令必须带 taskId');
    }
    if (body.expectedRevision === undefined || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 1) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `修订命令的 expectedRevision 必须是 ≥1 的整数，收到 ${JSON.stringify(body.expectedRevision)}`);
    }
    if (!body.spec || typeof body.spec !== 'object' || Array.isArray(body.spec)) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, '修订命令必须带完整 TaskSpec 正文（spec）：不接"以后再补"');
    }
  } else if (body.type === 'task-review' || body.type === 'task-accept') {
    // WB-REVIEW-COMMAND-ENVELOPE：九类里的 review／accept 与其余七类同一信封。
    // expectedRevision 由调用方显式声明（错＝版本冲突，不是"记录里写着就算"）；grantId 是本次命令引用的授权，
    // 必须与 record.grantId 同一份；matrixEventSeq 与 record 是给既有 ReviewStore 领域写的合法参数。
    if (!body.taskId || typeof body.taskId !== 'string') {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `${body.type} 命令必须带 taskId`);
    }
    if (body.expectedRevision === undefined || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 1) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `${body.type} 命令的 expectedRevision 必须是 ≥1 的整数，收到 ${JSON.stringify(body.expectedRevision)}`);
    }
    if (typeof body.grantId !== 'string' || !body.grantId.trim()) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `${body.type} 命令必须带非空 grantId：grantRef 不在这里就没有办法核验这次登记`);
    }
    if (!Number.isInteger(body.matrixEventSeq) || body.matrixEventSeq < 1) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `${body.type} 命令的 matrixEventSeq 必须是 ≥1 的整数：评审/接受必须绑一条真实矩阵结论事件`);
    }
    if (!body.record || typeof body.record !== 'object' || Array.isArray(body.record)) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `${body.type} 命令必须带领域记录正文（record）`);
    }
  } else if (body.type === 'preview-promote' || body.type === 'preview-rollback') {
    // 19.3 preview 命令：目标主体是 taskId＋revision（必须等于当前修订，库层判）；
    // 推广另核 expectedPromotionRevision（≥0 整数，0＝该预览指针从未决定过，语义在 preview-commands.mjs 落定）。
    // 生效凭据（effectReceipt）绝不接受载荷自报——这里直接点名拒，凭据只能来自宿主装配的真实生效侧。
    if (!body.taskId || typeof body.taskId !== 'string') {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `${body.type} 命令必须带 taskId`);
    }
    if (body.revision === undefined || !Number.isInteger(body.revision) || body.revision < 1) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `${body.type} 命令的 revision 必须是 ≥1 的整数，收到 ${JSON.stringify(body.revision)}`);
    }
    if (body.expectedPromotionRevision === undefined || !Number.isInteger(body.expectedPromotionRevision) || body.expectedPromotionRevision < 0) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `${body.type} 命令的 expectedPromotionRevision 必须是 ≥0 的整数，收到 ${JSON.stringify(body.expectedPromotionRevision)}`);
    }
    if (body.type === 'preview-promote') {
      if (!body.attemptId || typeof body.attemptId !== 'string') {
        throw new WorkbenchFailure(WORKBENCH.WRITE, '推广命令必须带 attemptId：产物身份挂在实际执行的 attempt 上，不接"以后再补"');
      }
      if (!body.artifactId || typeof body.artifactId !== 'string') {
        throw new WorkbenchFailure(WORKBENCH.WRITE, '推广命令必须带 artifactId：没有产物身份的"已推广"只是一句话');
      }
    }
  } else {
    // start-task／resume-task 与 cancel 同形：目标主体是 taskId＋revision，状态与前置由库里的真实行给，不吃载荷自述。
    if (!body.taskId || typeof body.taskId !== 'string') {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `${body.type} 命令必须带 taskId`);
    }
    if (body.revision === undefined || !Number.isInteger(body.revision) || body.revision < 1) {
      throw new WorkbenchFailure(WORKBENCH.WRITE, `${body.type} 命令的 revision 必须是 ≥1 的整数`);
    }
  }
}

// 19.3 起本派发器是 async：preview 命令的真实生效侧确认（宿主装配的 previewEffect）是真实异步操作，
// 六类既有命令的内部路径不变（同步返回值在 async 函数里照常交回；server 调用点已 await）。
export async function dispatchTaskCommand(body, { host, projectId } = {}) {
  if (!host?.subject?.kind || !host?.subject?.id) throw new WorkbenchFailure(WORKBENCH.SESSION, '任务写入口必须绑定宿主会话主体：缺主体就没有可核验的 actor');
  if (!host?.service?.store?.db || typeof host.service.grantFor !== 'function') {
    throw new WorkbenchFailure(WORKBENCH.WRITE, '此宿主未启用任务写入口（缺已打开的 RunStore 或授权提供器）');
  }
  assertCommandShape(body);
  const { store, grantFor, issuerRegistry = null, resolveSourceRef = null } = host.service;
  const service = { store, grantFor, issuerRegistry, resolveSourceRef };
  try {
    if (body.type === 'cancel-task') {
      return dispatchCancelTask(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef);
    }
    if (body.type === 'start-task' || body.type === 'resume-task') {
      return dispatchLifecycleTask(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef);
    }
    if (body.type === 'task-feedback') {
      return dispatchFeedbackTask(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef);
    }
    if (body.type === 'task-revise') {
      return dispatchReviseTask(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef);
    }
    if (body.type === 'task-review' || body.type === 'task-accept') {
      return dispatchReviewTask(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef);
    }
    if (body.type === 'preview-promote' || body.type === 'preview-rollback') {
      return dispatchPreviewCommand(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef);
    }
    const spec = taskSpecOf(body.spec);
    if (spec.projectId !== projectId) throw new WorkbenchFailure(WORKBENCH.OWNERSHIP, `规格声明的项目 ${spec.projectId} 与本次服务作用域 ${projectId} 不一致：命令不能替别的项目开任务`);
    // 授权在使用点复验：动作必须是 TASK_WRITE，主体必须是会话主体，范围必须覆盖这一个 project/task/revision。
    const grant = grantFor(body.grantId);
    checkGrant(grant, {
      subject: host.subject,
      action: 'TASK_WRITE',
      scope: [`project:${projectId}`],
      candidateScope: { projectId: spec.projectId, taskId: spec.taskId, revision: spec.revision },
      issuerRegistry,
      resolveSourceRef,
    });
    const requestText = JSON.stringify({ type: body.type, idempotencyKey: body.idempotencyKey, specDigest: taskSpecDigest(spec) });
    // 这里不再传 specDigest：收据上的摘要由库里登记的那一行给（见 recordTaskCommand），两条摘要算法在这里不该并存。
    const receipt = recordTaskCommand(store, {
      idempotencyKey: body.idempotencyKey,
      projectId: spec.projectId,
      taskId: spec.taskId,
      revision: spec.revision,
      requestText,
      actor: host.subject,
      grantId: grant.grantId,
      expectedRevision: TASK_COMMAND_ABSENT,
      effect: () => {
        // 任务、修订与两条序列见证走既有登记路径；收据由 recordTaskCommand 在同一条事务里随后落，
        // 并把 event_seq 绑到库里真出来的那条 task.registered 上（绑的是库内 seq，不是自报的数）。
        const task = upsertTask(store, { projectId: spec.projectId, taskId: spec.taskId, revision: spec.revision, state: 'DRAFT', spec });
        return { task: { projectId: task.project_id, taskId: task.task_id, revision: task.current_revision, state: task.state } };
      },
    });
    return { status: 200, body: { ok: true, type: body.type, result: { ...receipt, grantId: grant.grantId, actor: host.subject } } };
  } catch (error) {
    throw refusable(error);
  }
}

function dispatchCancelTask(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef) {
  const { store } = host.service;
  const grant = grantFor(body.grantId);
  checkGrant(grant, {
    subject: host.subject,
    action: 'TASK_WRITE',
    scope: [`project:${projectId}`],
    candidateScope: { projectId, taskId: body.taskId, revision: body.revision },
    issuerRegistry, resolveSourceRef,
  });
  const requestText = JSON.stringify({ type: body.type, idempotencyKey: body.idempotencyKey, taskId: body.taskId, revision: body.revision });
  const receipt = recordCancelTaskCommand(store, {
    idempotencyKey: body.idempotencyKey, projectId, taskId: body.taskId, revision: body.revision,
    requestText, actor: host.subject, grantId: grant.grantId,
  });
  return { status: 200, body: { ok: true, type: body.type, result: { ...receipt, grantId: grant.grantId, actor: host.subject } } };
}

// 19.1b：start/resume 与 cancel 同一条闸（授权在使用点复验、type 入请求摘要防跨命令重放），
// 之后全部判定住在 recordLifecycleTaskCommand 的同一条写事务里：源状态、修订前置、attempt 在场与否都读库，不读载荷自述。
function dispatchLifecycleTask(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef) {
  const { store } = host.service;
  const grant = grantFor(body.grantId);
  checkGrant(grant, {
    subject: host.subject,
    action: 'TASK_WRITE',
    scope: [`project:${projectId}`],
    candidateScope: { projectId, taskId: body.taskId, revision: body.revision },
    issuerRegistry, resolveSourceRef,
  });
  const requestText = JSON.stringify({ type: body.type, idempotencyKey: body.idempotencyKey, taskId: body.taskId, revision: body.revision });
  const receipt = recordLifecycleTaskCommand(store, {
    idempotencyKey: body.idempotencyKey, projectId, taskId: body.taskId, revision: body.revision,
    requestText, actor: host.subject, grantId: grant.grantId, command: body.type,
  });
  return { status: 200, body: { ok: true, type: body.type, result: { ...receipt, grantId: grant.grantId, actor: host.subject } } };
}

// 19.2 feedback：授权/主体/幂等与 cancel 同一套；revision 前置（必须等于当前修订）在库层具名判。
function dispatchFeedbackTask(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef) {
  const { store } = host.service;
  const grant = grantFor(body.grantId);
  checkGrant(grant, {
    subject: host.subject,
    action: 'TASK_WRITE',
    scope: [`project:${projectId}`],
    candidateScope: { projectId, taskId: body.taskId, revision: body.revision },
    issuerRegistry, resolveSourceRef,
  });
  const requestText = JSON.stringify({ type: body.type, idempotencyKey: body.idempotencyKey, taskId: body.taskId, revision: body.revision, feedback: body.feedback });
  const receipt = recordFeedbackTaskCommand(store, {
    idempotencyKey: body.idempotencyKey, projectId, taskId: body.taskId, revision: body.revision,
    requestText, feedback: body.feedback, actor: host.subject, grantId: grant.grantId,
  });
  return { status: 200, body: { ok: true, type: body.type, result: { ...receipt, grantId: grant.grantId, actor: host.subject } } };
}

// WB-REVIEW-COMMAND-ENVELOPE：review／accept 的正式任务命令 nine-class 一侧。
// 授权动作分别是 GRANT_ACTIONS 里既有的 REVIEW／ACCEPT（不新造权限、不把许可扩大为生产发布），
// 主体必须是会话主体，范围必须覆盖这条记录自己的 project/task/revision/candidateId。
const REVIEW_TASK_ACTIONS = Object.freeze({ 'task-review': 'REVIEW', 'task-accept': 'ACCEPT' });
function dispatchReviewTask(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef) {
  const { store, reviewWrite = null } = host.service;
  const action = REVIEW_TASK_ACTIONS[body.type];
  const grant = grantFor(body.grantId);
  checkGrant(grant, {
    subject: host.subject,
    action,
    scope: [`project:${projectId}`],
    candidateScope: { projectId, taskId: body.taskId, revision: body.expectedRevision, candidateId: body.record.candidateId ?? null },
    issuerRegistry, resolveSourceRef,
  });
  // 领域写只能来自可信宿主：缺装配就具名拒，不允许从请求正文造一个 service。
  const write = body.type === 'task-review' ? reviewWrite?.review : reviewWrite?.acceptance;
  if (typeof write !== 'function') {
    throw new WorkbenchFailure('REVIEW_WRITE_NOT_ASSEMBLED', `${body.type} 没有宿主装配的真实领域写（ReviewStore）：此入口不提供没有后端也能返回成功的假按钮`);
  }
  // 幂等正文＝命令类型＋键＋主体坐标＋grantRef＋矩阵绑定＋记录摘要（记录内容变了就是另一份正文）。
  const requestText = JSON.stringify({
    type: body.type, idempotencyKey: body.idempotencyKey, taskId: body.taskId,
    expectedRevision: body.expectedRevision, grantId: grant.grantId, matrixEventSeq: body.matrixEventSeq,
    recordDigest: reviewRecordDigest(body.record),
  });
  const receipt = recordReviewTaskCommand(store, {
    kind: body.type === 'task-review' ? 'review' : 'acceptance',
    idempotencyKey: body.idempotencyKey, projectId, taskId: body.taskId, expectedRevision: body.expectedRevision,
    requestText, record: body.record, actor: host.subject, grantId: grant.grantId,
    matrixEventSeq: body.matrixEventSeq, write,
  });
  return { status: 200, body: { ok: true, type: body.type, result: { ...receipt, grantId: grant.grantId, actor: host.subject } } };
}

// 19.2 revise：spec 走既有合同全量校验（与 create-task 同一 taskSpecOf/validateContract 路径），
// 主体一致性（spec.projectId/spec.taskId）在这里点名；授权范围覆盖新修订；库层复用 upsertTask＋setCurrentRevision。
function dispatchReviseTask(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef) {
  const { store } = host.service;
  const spec = taskSpecOf(body.spec);
  if (spec.projectId !== projectId) throw new WorkbenchFailure(WORKBENCH.OWNERSHIP, `规格声明的项目 ${spec.projectId} 与本次服务作用域 ${projectId} 不一致：命令不能替别的项目改任务`);
  if (spec.taskId !== body.taskId) throw new WorkbenchFailure(WORKBENCH.WRITE, `修订命令的 taskId ${JSON.stringify(body.taskId)} 与规格里的 ${JSON.stringify(spec.taskId)} 不一致：一个命令只改一个主体`);
  const grant = grantFor(body.grantId);
  checkGrant(grant, {
    subject: host.subject,
    action: 'TASK_WRITE',
    scope: [`project:${projectId}`],
    candidateScope: { projectId, taskId: spec.taskId, revision: spec.revision },
    issuerRegistry, resolveSourceRef,
  });
  const requestText = JSON.stringify({ type: body.type, idempotencyKey: body.idempotencyKey, taskId: spec.taskId, expectedRevision: body.expectedRevision, specDigest: taskSpecDigest(spec) });
  const receipt = recordReviseTaskCommand(store, {
    idempotencyKey: body.idempotencyKey, projectId, taskId: spec.taskId, expectedRevision: body.expectedRevision,
    requestText, spec, actor: host.subject, grantId: grant.grantId,
  });
  return { status: 200, body: { ok: true, type: body.type, result: { ...receipt, grantId: grant.grantId, actor: host.subject } } };
}
