// H01 3.1 - TaskSpec: one long-lived task, its frozen inputs, its effective constraints.
//
// Two rules hold this together. A task without a locatable source for a claim is refused rather than
// patched together from another source; and the legacy design-plan route entries keep their own meaning -
// the adapter reads them into routeBindings, it never copies a routing entry's name into the task identity.
import { PackFailure } from '../errors.mjs';
import { validateContract } from './contract.mjs';
import { digestOf } from '../design-contracts.mjs';
import { assertFieldAccepts, assertInputIdentity, inputIdentityOf } from './input-identity.mjs';
import { registerRouteBindings } from './route-map.mjs';

export const TASK_SPEC_SCHEMA = 'yondesign.task/v1';

// A plan written before this contract existed still has one legal entry point: this adapter. It records the
// raw plan bytes as an input binding and keeps every original field untouched, so an old payload does not
// have to be rewritten to be usable, and its recorded digests stay about the same bytes.
export function taskSpecFromLegacyPlan(plan, {
  projectId, taskId, revision = 1, rawPlanBytes, planSha256 = null, packId, packVersion, executionMode = 'conform',
  contextManifestSha256 = null, goalStatement = null, sourceRef = null,
} = {}) {
  if (!plan || typeof plan !== 'object') throw new PackFailure('SCHEMA_INVALID', 'legacy 设计产物必须是对象', {});
  if (!plan.schemaVersion) throw new PackFailure('SCHEMA_INVALID', 'legacy 设计产物缺少 schemaVersion，无法确定用哪个 adapter', {});
  const statement = goalStatement ?? plan.brief?.goal ?? null;
  if (!statement) throw new PackFailure('SCHEMA_INVALID', 'legacy 设计产物没有可用的原始需求陈述，适配不能自己编一句', {});
  const ref = sourceRef ?? plan.planId ?? null;
  if (!ref) throw new PackFailure('SCHEMA_INVALID', 'legacy 设计产物既没有 sourceRef 也没有 planId，来源无法定位', {});
  const input = inputIdentityOf({
    inputId: `legacy-${slug(plan.schemaVersion)}`, sourceRef: String(ref),
    raw: rawPlanBytes ?? JSON.stringify(plan), normalized: null, derivation: null, rawBytesDeclared: null,
  });
  if (planSha256) assertInputIdentity({ rawSha256: planSha256, rawBytes: input.rawBytes }, input, { label: `legacy 设计产物 ${ref}` });
  const routeBindings = (plan.brief?.tasks ?? []).map(task => ({
    routeTaskId: task.taskId, revision, pageId: task.taskId, artifactId: task.taskId,
    planId: plan.planId ?? null, planSha256: planSha256 ?? input.rawSha256,
  }));
  return taskSpecOf({
    projectId, taskId, revision,
    goal: { statement: String(statement), sourceRef: String(ref), sourceSha256: input.rawSha256 },
    inputs: [input],
    constraints: (plan.brief?.constraints ?? []).map((text, index) => ({
      constraintId: `legacy-constraint-${index + 1}`, authority: 'PROJECT_NORM', statement: String(text), appliesTo: ['ALL'], sourceRef: String(ref), supersedes: [],
    })),
    pack: { id: packId ?? plan.routing?.packId ?? 'unknown', version: packVersion ?? plan.routing?.packVersion ?? '0.0.0' },
    executionMode,
    acceptancePolicy: null,
    contextManifestSha256: contextManifestSha256 ?? digestOf({ fragments: [] }),
    routeBindings,
    compat: { kind: 'legacy-design-plan', schemaVersion: plan.schemaVersion, originalTaskIdMeaning: 'plan routing entry', preserved: true },
  });
}

const slug = value => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unnamed';

export function taskSpecOf(spec = {}) {
  assertFieldAccepts({ structure: spec, path: 'projectId', label: '任务' });
  assertFieldAccepts({ structure: spec, path: 'taskId', label: '任务' });
  if (!Number.isInteger(spec.revision) || spec.revision < 1) {
    throw new PackFailure('FIELD_REJECTS_EXPLICIT_VALUE', `revision 必须是 ≥1 的整数，实得 ${JSON.stringify(spec.revision)}`, { field: 'revision', observed: spec.revision });
  }
  assertFieldAccepts({ structure: spec, path: 'goal.statement', label: '原始需求' });
  assertFieldAccepts({ structure: spec, path: 'goal.sourceRef', label: '原始需求来源' });
  if (!Array.isArray(spec.inputs) || spec.inputs.length === 0) {
    throw new PackFailure('SCHEMA_INVALID', '任务必须至少关联一份真实输入；空输入不能被当成"没提到输入"', {});
  }
  const inputs = spec.inputs.map(input => ({
    ...input,
    valueFacts: input.valueFacts ?? [],
    normalizedSha256: input.normalizedSha256 ?? null,
    derivation: input.derivation ?? null,
  }));
  for (const input of inputs) assertFieldAccepts({ structure: input, path: 'sourceRef', label: `输入 ${input.inputId ?? '未命名'}` });
  const built = {
    schemaVersion: TASK_SPEC_SCHEMA,
    projectId: spec.projectId, taskId: spec.taskId, revision: spec.revision,
    supersedesRevision: spec.supersedesRevision ?? null,
    createdAt: spec.createdAt ?? null,
    goal: { statement: spec.goal.statement, sourceRef: spec.goal.sourceRef, sourceSha256: spec.goal.sourceSha256 ?? null },
    inputs,
    constraints: (spec.constraints ?? []).map(constraint => ({ supersedes: [], sourceRef: null, ...constraint })),
    pack: spec.pack,
    adapter: spec.adapter ?? null,
    executionMode: spec.executionMode,
    acceptancePolicy: spec.acceptancePolicy ?? null,
    contextManifestSha256: spec.contextManifestSha256,
    routeBindings: spec.routeBindings ?? [],
    ...(spec.compat ? { compat: spec.compat } : {}),
  };
  const registered = [...registerRouteBindings(built.routeBindings, { taskId: built.taskId, revision: built.revision }).values()];
  // The bridge adds the owning task to every binding for lookup, but the published contract describes the
  // binding itself: `taskId` inside the document would be the long-lived task written a second time, and the
  // schema forbids it. Keep one owner field at the top level and validate what is actually returned.
  built.routeBindings = registered.map(({ taskId, ...binding }) => binding);
  validateContract('task.v1', built, 'TaskSpec');
  return built;
}

// Re-reading a task against its recorded bindings is where a swapped input shows up. Missing source
// identity and content drift are two different refusals, and neither is repaired by picking another source.
export function assertTaskSpecInputsReadable(spec, observedInputs = []) {
  const problems = [];
  for (const claimed of spec.inputs) {
    const observed = observedInputs.find(entry => entry.inputId === claimed.inputId);
    if (!observed) { problems.push({ code: 'SOURCE_UNVERIFIED', inputId: claimed.inputId, reason: '本次没有取得这份输入' }); continue; }
    try { assertInputIdentity(claimed, observed, { label: `输入 ${claimed.inputId}` }); }
    catch (error) { problems.push({ code: error.code ?? 'IDENTITY_MISMATCH', inputId: claimed.inputId, reason: error.message }); }
  }
  if (problems.length) throw new PackFailure('SOURCE_UNVERIFIED', `任务 ${spec.taskId} 的输入核验未通过：${problems.map(p => `${p.inputId}（${p.reason}）`).join('；')}`, { problems });
  return true;
}

export const taskSpecDigest = spec => digestOf(spec);

// Two callers must agree on what the same task is: same digest, same answer.
export function sameTaskIdentity(left, right) {
  return taskSpecDigest(left) === taskSpecDigest(right);
}
