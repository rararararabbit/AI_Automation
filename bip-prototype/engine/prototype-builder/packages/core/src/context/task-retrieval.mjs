import { createControlledRetrieval } from './retrieval-policy.mjs';
import { taskSpecOf } from './task-spec.mjs';
import { manifestDigest, resolveContext } from './context-manifest.mjs';

export class TaskContextFailure extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => { throw new TaskContextFailure(code, message); };

// 宿主提供实际RunStore与资料登记；请求仅用于核对任务身份，不能提供自己的授权或语料。
export function createTaskContextConsumer({ store, sources, host, identity, requiredUse = 'RESEARCH' }) {
  if (!store?.db || !identity?.projectId || !identity?.taskId || !Number.isInteger(identity.revision)) {
    fail('AUTHORIZATION_REQUIRED', '任务上下文消费缺少可信RunStore或完整任务身份');
  }
  const retrieval = createControlledRetrieval({ sources, host });
  const consume = () => {
    try {
      const row = store.db.prepare(`SELECT t.current_revision, r.task_spec_json FROM tasks t
        JOIN revisions r ON r.project_id=t.project_id AND r.task_id=t.task_id AND r.revision=t.current_revision
        WHERE t.project_id=? AND t.task_id=?`).get(identity.projectId, identity.taskId);
      if (!row || row.current_revision !== identity.revision) fail('IDENTITY_MISMATCH', '请求不是RunStore当前任务修订');
      const spec = taskSpecOf(JSON.parse(row.task_spec_json));
      if (spec.projectId !== identity.projectId || spec.taskId !== identity.taskId || spec.revision !== identity.revision
        || spec.contextManifestSha256 !== identity.contextManifestSha256) fail('IDENTITY_MISMATCH', '当前TaskSpec与请求身份或上下文摘要不符');
      const options = { projectId: spec.projectId, taskId: spec.taskId, revision: spec.revision };
      const decisionStart = retrieval.decisions.length;
      const result = retrieval.search(spec.goal.statement, options);
      if (result.status === 'ACCESS_DENIED') {
        const denied = retrieval.decisions.slice(decisionStart).find(decision => !decision.allowed);
        fail(denied?.code ?? 'AUTHORIZATION_REQUIRED', denied?.reason ?? '当前资料读取权限不足');
      }
      const manifest = retrieval.consumeResult(result, options);
      const digest = manifestDigest(manifest);
      if (digest !== spec.contextManifestSha256) fail('IDENTITY_MISMATCH', '当前资料内容与TaskSpec固定的上下文摘要不符，需要新修订');
      const resolved = resolveContext(manifest, { projectId: spec.projectId, requiredUse,
        fragmentIds: manifest.fragments.map(fragment => fragment.fragmentId) });
      if (!resolved.usable.length || resolved.refused.length) fail('CONTEXT_CONTENT_UNVERIFIABLE', '任务上下文缺少可用于当前用途的完整证据');
      return { manifest, manifestSha256: digest, fragments: resolved.usable,
        identity: { projectId: spec.projectId, taskId: spec.taskId, revision: spec.revision }, source: 'run-store-controlled-retrieval' };
    } catch (error) {
      if (error instanceof TaskContextFailure) throw error;
      throw new TaskContextFailure(error.code ?? 'CONTEXT_CONTENT_UNVERIFIABLE', error.message);
    }
  };
  return Object.freeze({ consume });
}
