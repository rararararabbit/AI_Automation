import { dispatchTaskCommand } from './task-commands.mjs';
import { H10ReviewError } from '../workflow/review.mjs';
import { PackFailure } from '../errors.mjs';
import { StoreFailure } from '../task-runtime/store.mjs';
import { WorkbenchFailure, WORKBENCH } from './routes.mjs';

// 命令处理器由可信宿主启动时绑定；正文只携带记录，不提供执行者权限或服务实现。
export async function dispatchReviewCommand(body, { host, projectId, taskHost = null }) {
  if (!host?.subject || !host?.service) throw new WorkbenchFailure(WORKBENCH.WRITE, '此宿主未启用评审写入口');
  const methods = { 'record-review': 'recordReview', 'record-acceptance': 'recordAcceptance', 'record-revocation': 'revokeAcceptance', 'qualification': 'qualification' };
  const method = Object.hasOwn(methods, body?.type) ? methods[body.type] : null;
  if (!method || !body.record || typeof body.record !== 'object' || Array.isArray(body.record)) throw new WorkbenchFailure(WORKBENCH.WRITE, '未登记的评审命令或记录格式');
  const record = body.record;
  if (record.projectId !== projectId) throw new WorkbenchFailure(WORKBENCH.OWNERSHIP, '命令主体不属于当前服务项目');
  if (body.type !== 'qualification') {
    const actor = body.type === 'record-review' ? record.reviewer : record.actor;
    if (actor?.kind !== host.subject.kind || actor?.id !== host.subject.id) throw new WorkbenchFailure(WORKBENCH.SESSION, '记录署名与当前会话绑定的主体不符');
  }
  // Compatibility HTTP names share the explicit task envelope and receipt.
  // Do not derive a key/version/grant from the domain record.
  if (body.type === 'record-review' || body.type === 'record-acceptance') {
    const result = await dispatchTaskCommand({
      ...body,
      type: body.type === 'record-review' ? 'task-review' : 'task-accept',
    }, { host: taskHost, projectId });
    return { ...result, body: { ...result.body, type: body.type } };
  }
  try {
    return { status: 200, body: { ok: true, type: body.type, result: host.service[method](record, body.matrixEventSeq) } };
  } catch (error) {
    if (error instanceof H10ReviewError || error instanceof PackFailure || error instanceof StoreFailure || error.name === 'MemoryGateFailure') {
      throw new WorkbenchFailure(error.code, error.message);
    }
    throw error;
  }
}
