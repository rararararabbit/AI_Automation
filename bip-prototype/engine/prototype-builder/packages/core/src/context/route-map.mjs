// H01 3.2 - the explicit bridge between a long-lived task and a design plan's routing entries.
//
// The plan's own routing entries keep their historical field name and meaning, and Core's direction
// signature keeps reading them. What must never happen is the reverse: a long-lived taskId standing in
// for a routing entry, or five routing entries of one task being counted as five independent tasks.
// Every link is therefore registered, and an unregistered or contradictory link is refused instead of
// guessed from a matching name or a list position.
import { PackFailure } from '../errors.mjs';

export const routeKey = ({ taskId, revision, routeTaskId }) => `${taskId}@${revision}#${routeTaskId}`;

const describe = binding => JSON.stringify({
  taskId: binding?.taskId ?? null, revision: binding?.revision ?? null,
  routeTaskId: binding?.routeTaskId ?? null, pageId: binding?.pageId ?? null, artifactId: binding?.artifactId ?? null,
});

// A binding is only meaningful together with the revision it belongs to: the same route name under a
// different revision is a different claim, not an update of this one.
export function assertRouteBinding(binding, { at = '路由绑定' } = {}) {
  for (const field of ['taskId', 'revision', 'routeTaskId', 'pageId', 'artifactId']) {
    const value = binding?.[field];
    if (value === undefined || value === null || value === '') {
      throw new PackFailure('SCHEMA_INVALID', `${at}缺少 ${field}，不能用同名字段或列表顺序推断身份`, { field, binding: describe(binding) });
    }
  }
  if (!Number.isInteger(binding.revision) || binding.revision < 1) {
    throw new PackFailure('SCHEMA_INVALID', `${at}的 revision 必须是 ≥1 的整数，实得 ${JSON.stringify(binding.revision)}`, { binding: describe(binding) });
  }
  return binding;
}

// Build the map for one task revision. Entries come from a plan's placement list; this function reads the
// three identity fields and nothing else, so it works for any product's plan without naming one.
export function registerRouteBindings(bindings = [], { taskId, revision, strict = true } = {}) {
  const map = new Map();
  for (const raw of bindings) {
    const binding = { taskId: raw.taskId ?? taskId, revision: raw.revision ?? revision, routeTaskId: raw.routeTaskId ?? raw.taskId, pageId: raw.pageId ?? raw.artifactId ?? null, artifactId: raw.artifactId ?? raw.pageId ?? null, planId: raw.planId ?? null, planSha256: raw.planSha256 ?? null };
    // A plan routing entry carries `taskId`; on the bridge that value is the route name, never the long-lived task.
    assertRouteBinding(binding, { at: `任务 ${binding.taskId} 的路由绑定` });
    const key = routeKey(binding);
    const previous = map.get(key);
    if (previous) {
      const same = previous.pageId === binding.pageId && previous.artifactId === binding.artifactId;
      if (same) continue;
      if (strict) {
        throw new PackFailure('ROUTE_AMBIGUOUS', `同一任务修订 ${key} 绑到了互相冲突的产物身份：${describe(previous)} 与 ${describe(binding)}；不根据同名字段或列表顺序选一个`, { key, left: describe(previous), right: describe(binding) });
      }
    }
    map.set(key, binding);
  }
  return map;
}

export function resolveRoute(map, { taskId, revision, routeTaskId }) {
  const matches = [...map.values()].filter(binding => binding.taskId === taskId && binding.routeTaskId === routeTaskId);
  if (!matches.length) throw new PackFailure('CONTRACT_UNBOUND', `任务 ${taskId} 修订 ${revision ?? '未指定'} 没有登记路由 ${routeTaskId}，不得借用同名路由的数据`, { taskId, revision, routeTaskId });
  const scoped = revision === undefined || revision === null ? matches : matches.filter(binding => binding.revision === revision);
  if (!scoped.length) throw new PackFailure('ROUTE_REVISION_CONFLICT', `路由 ${routeTaskId} 在任务 ${taskId} 下没有修订 ${revision} 的登记，现存修订：${[...new Set(matches.map(m => m.revision))].join('，')}`, { taskId, revision, routeTaskId });
  if (scoped.length > 1) throw new PackFailure('ROUTE_AMBIGUOUS', `路由 ${routeTaskId} 在任务 ${taskId} 修订 ${revision} 上有 ${scoped.length} 条不一致的登记`, { candidates: scoped.map(describe) });
  return scoped[0];
}

// Evidence isolation: a record may only speak for the exact task/revision/route triple it was made under.
export function assertEvidenceScope(record, binding, { label = '证据' } = {}) {
  for (const field of ['taskId', 'revision', 'routeTaskId']) {
    if (record?.[field] === undefined || record?.[field] === null) {
      throw new PackFailure('CONTRACT_UNBOUND', `${label}没有记录 ${field}，无法判断它属于哪个任务修订的路由，不能跨任务拼接`, { field, label });
    }
    if (record[field] !== binding[field]) {
      throw new PackFailure('CONTRACT_UNBOUND', `${label}记的是 ${field}=${record[field]}，与查询的 ${field}=${binding[field]} 不符，不能共用`, { field, record: record[field], binding: binding[field] });
    }
  }
  return true;
}

// Independent tasks are counted by task identity, never by the number of routing entries they carry.
export function countIndependentTasks(bindings = []) {
  return new Set(bindings.map(binding => `${binding.taskId}@${binding.revision}`)).size;
}

export const routesOfTask = (map, taskId, revision = null) => [...map.values()]
  .filter(binding => binding.taskId === taskId && (revision === null || binding.revision === revision))
  .sort((left, right) => routeKey(left).localeCompare(routeKey(right)));
