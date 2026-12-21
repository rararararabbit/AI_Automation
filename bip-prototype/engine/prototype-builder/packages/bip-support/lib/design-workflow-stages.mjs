import { createReviewStageAdapter } from './review-stage-adapter.mjs';
import { captureDomainReference, recordDomainReference } from './memory-domain-reference.mjs';
import { executeBusinessFlowDiagramStage } from './business-flow-diagram-choice.mjs';
import { checkpoint as diagramCheckpoint, loadRevision as loadDiagramRevision } from './diagram-runtime/store.mjs';
import { flowCompletionVerifiers } from './flow-content-verifier.mjs';
import { PRODUCT_STATE_DIR } from '../../core/src/product-identity.mjs';
// YonDesign 13.1「design-workflow-stages」既有 workflow 直接适配点（repo-stage-contract 新增文件）。
// 把既有 packages/bip-support/lib/design-workflow.mjs 的 retrieve→adapt→generate→validate 链声明为 StageContract 图，
// 阶段执行全部委托既有 runCapability/runRetrieval 形状（真实执行能力，本适配点不内建执行器）。
// design-workflow 原有的"adapt 硬失败 → generate/validate 不执行"语义由契约的失败阻断（仅阻断依赖后继）承接，
// 无关就绪阶段继续执行。
import { defineStageContract } from '../../core/src/workflow/stages.mjs';

export const DESIGN_WORKFLOW_STAGES = Object.freeze([
  { id: 'retrieve', label: '检索', deps: [] },
  { id: 'adapt', label: '适配', deps: ['retrieve'] },
  { id: 'generate', label: '生成', deps: ['adapt'] },
  { id: 'validate', label: '校验', deps: ['generate'] },
]);

export function designWorkflowContract() {
  return defineStageContract({ stages: DESIGN_WORKFLOW_STAGES });
}

// 阶段执行委托既有形状：retrieve 用 runRetrieval()，其余用 runCapability({ capability, ... })，
// 返回与 design-workflow 一致的最小 record（{ exitCode, envelope:{status,...}, data }）。
// planFile 只作适配点输入传参，不做任何改写。
export function designWorkflowRunner({ runCapability, runRetrieval, planFile, packId }) {
  return async (stage, ctx) => {
    if (stage.id === 'retrieve') {
      const record = await runRetrieval(ctx);
      return record?.envelope?.status === 'PASS' ? { ok: true, detail: { status: record.envelope.status } } : { ok: false, reason: `retrieve ${record?.envelope?.status ?? 'NO_RECORD'}` };
    }
    const record = await runCapability({ capability: stage.id, packId, planFile, id: `${stage.id}-${ctx.runId}` });
    const ok = record?.exitCode === 0 && record?.envelope?.status === 'PASS';
    return { ok, detail: { exitCode: record?.exitCode ?? null, status: record?.envelope?.status ?? null, code: record?.envelope?.code ?? null }, reason: ok ? null : `capability ${stage.id} 未通过（exitCode=${record?.exitCode ?? null}, status=${record?.envelope?.status ?? null}）` };
  };
}

// ---------------------------------------------------------------------------
// 366 派单接线：既有入口 compareDirections 可选经通用 StageContract/DAG + 既有 broker 执行。
// Core 只保留通用契约/DAG；这里是产品侧（bip-support）把方向的三段能力链（adapt→generate→validate）
// 声明为契约，stageBroker 面复用既有 runThroughBroker→executeAttempt（真实 store/attempt/命令收据/事件），
// call 为既有 runCapability 形状的注入执行体（executionSurface 如实标 injected-call，不作为受管投递签字）。
// 收尾只认本轮 broker 返回的真实认领（claimToken/claimOwner/claimEpoch），缺失/陈旧由 executeStageDag
// 的 CLAIM_TOKEN_MISSING / commitTransition 拒绝承担，本层不借库 owner/epoch、不代填身份。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { executeStageDag, stageAttemptIdFor } from '../../core/src/workflow/stages.mjs';
import { defaultWorkflowTemplate, flowchartChoiceFor } from './stage-templates.mjs';
import { runThroughBroker } from '../../core/src/task-runtime/broker.mjs';
import { policyDigestOf } from '../../core/src/policy/resolve.mjs';
import { probeLane } from '../../core/src/policy/backend.mjs';
import { attemptRow, openAttempt, insertEvent, commitTransition } from '../../core/src/task-runtime/store.mjs';
import { probeClaimReadiness } from '../../core/src/task-runtime/claim-readiness.mjs';
import { build as buildMemory } from '../scripts/memory/store.mjs';
// 产物登记走既有 production 四件套，不新建执行器／库／schema。
import { prepareArtifact, publishArtifact, commitArtifacts, attemptOutputRoot } from '../../core/src/task-runtime/artifact-store.mjs';

const shaOf = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

const NOT_APPLICABLE = ['routeTaskId', 'adapterId', 'engineId', 'taskSpecDigest', 'contextManifestDigest', 'upstreamDigests', 'checkerId', 'browserProfile'];

// 文件系统安全的**调用 id**：DAG 的逻辑 runId（`design-workflow.mjs:167` 的 `<recordId>::<conceptId>`）是库/事件面的主体身份，
// 不为路径改它；但这个 id 会被 capabilityRunner 原样拼进 `out/run/<id>` 与 `evidence/<id>.stdout.log`，
// 而 concept-set.v1.schema.json 的 relativePath 只允许 `[A-Za-z0-9._/-]{1,300}` —— 冒号一进文件系统就违反既有契约。
// 换字符之外还挂一段"原逻辑身份"的摘要：纯替换会把 `a::b` 与 `a-b` 撞成同一个 id，跨方向/跨入口的产物就会互相覆盖。
const CALL_ID_READABLE_LIMIT = 80;
const CALL_ID_FINGERPRINT_BYTES = 12;
export function fileSystemSafeCallId(capability, runId) {
  const logical = `${capability}-${String(runId)}`;
  const readable = logical.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, CALL_ID_READABLE_LIMIT);
  const fingerprint = crypto.createHash('sha256').update(logical).digest('hex').slice(0, CALL_ID_FINGERPRINT_BYTES);
  return `${readable}--${fingerprint}`;
}

export function directionStageContract() {
  return defineStageContract({ stages: [
    { id: 'adapt', deps: [] },
    { id: 'generate', deps: ['adapt'] },
    { id: 'validate', deps: ['generate'] },
  ]});
}

// 候选身份的"合法不适用"要按**阶段声明**判，不是按字段空不空判。
// directionStageContract 声明 adapt(deps:[]) → generate(deps:[adapt]) → validate(deps:[generate])：
// 传递依赖里含 generate 的阶段跑在候选产物**之后**，那一格有真实产物来源可绑（generate 落定的
// delivery-manifest.json 字节），所以不能因为调用方没给 candidateId 就登记"不适用"——那是把豁免当默认，
// 会让"generate 之后的 validate"拿空身份参与复用判定（executor.mjs:82 的候选维度于是永远匹配）。
export const CANDIDATE_PRODUCING_STAGE = 'generate';
export const CANDIDATE_IDENTITY_UNAVAILABLE = 'CANDIDATE_IDENTITY_UNAVAILABLE';

export function stageCandidateRule(contract, stageId) {
  const stage = contract.stages.get(stageId);
  const declaredDeps = [...(stage?.deps ?? [])];
  const seen = new Set();
  const reachesProducer = id => {
    if (seen.has(id)) return false;
    seen.add(id);
    for (const dep of contract.stages.get(id)?.deps ?? []) {
      if (dep === CANDIDATE_PRODUCING_STAGE || reachesProducer(dep)) return true;
    }
    return false;
  };
  const afterCandidateProducer = reachesProducer(stageId);
  return {
    stageId,
    declaredDeps,
    afterCandidateProducer,
    // 前候选阶段：这一格执行时还没有候选产物，candidateId 为空是**声明出来的**合法不适用（附理由，不是沉默豁免）。
    notApplicableJustification: afterCandidateProducer
      ? null
      : `阶段 ${stageId} 的声明依赖链（${declaredDeps.join('、') || '无'}）不含 ${CANDIDATE_PRODUCING_STAGE}：执行时还没有候选产物，candidateId 属合法不适用`,
  };
}

// 受管执行的真实边界（本批实测，非推断）：
// · executor.mjs:129 —— 默认通道必须带 managed.policy **正文**，只给 policyDigest 会被具名拒
//   （原文：「拿它当策略等于裸跑」）；executor.mjs:145-147 还会核 policyDigestOf(managed.policy) 与登记摘要相等。
// · executor.mjs:126 —— 「注入的 call 与受管通道不能同时给」。
// 而本层的能力调用**必须**注入 call：要在 generate→validate 之间传真实 delivery，并保留 capabilityRunner
// 的 record 形状；capabilityRunner 又是裸 spawnSync（design-runners.mjs:109），不经 runManaged。
// 结论：这条链上的 policyDigest 只是**调度登记身份**，不构成执行约束。下面把它具名写出来，
// 不让 digest 被读成「这次执行受策略管着」。缺生产签发方时也不虚构一个、不另起第二执行器。
export const POLICY_ENFORCEMENT_UNWIRED = 'MANAGED_EXECUTION_NOT_WIRED';

// policy：策略**正文**（有则按正文实测 executables）；policyDigest：只有摘要时给（executables 记 null＝本层无从测量，
// 不是"测到 0 个"——两个事实不折进一个字段）。
export function policyEnforcementFact({ policy = null, policyDigest = null } = {}) {
  const measured = policy !== null && policy !== undefined;
  const executables = Array.isArray(policy?.executables) ? policy.executables : [];
  return {
    wired: false,
    code: POLICY_ENFORCEMENT_UNWIRED,
    surface: 'injected-call',
    policyDigest: policy?.digest ?? policyDigest ?? null,
    executablesRegistered: measured ? executables.length : null,
    executableIds: measured ? executables.map(item => item?.id ?? null) : null,
    reason: '阶段链的能力调用是注入 call（executor.mjs:126 禁止它与 managed 并存），实际执行由 capabilityRunner 裸 spawnSync 完成、不经 runManaged：本次 policyDigest 是调度登记身份，不是执行约束。要真受管执行必须走 callCapabilityAsync→runManaged 的默认通道，并由生产签发方给出登记了该 argv 模板的策略正文；本入口不虚构签发方。',
  };
}

// 阶段执行委托既有 runCapability 形状（真实执行能力，经 broker 通道调度），返回既有 record。
export function directionStageBroker({
  pack, packId, planFile, buildPlanFile, runCapability, store, evidenceDir, artifactRoot,
  policyDigest, worker = 'stage-contract-broker', failClaim = 'ok', sourceDigest, candidateId,
}) {
  let lastDelivery = null;
  // 每 capability 最近一次的真实 record（REUSED 分支也读它）：call 回调执行后保存，收尾组装用。
  const records = new Map();
  // 未确认效果的重试只做保守对账：失败退出、缺文件均不能证明没有副作用。
  // 当前能力 record 只在内存里，缺少持久绑定 command/epoch 的完成及产物登记见证；
  // 不能据 manifest 自述把 executor 的 applied 快捷分支当作产物登记成功。
  const effectProbe = async ({ attemptId, capability, commandId, epoch, idempotencyKey }, ctx, request) => {
    const unknown = why => ({ meaning: 'unknown', detail: { why, commandId, attemptId, capability } });
    const cmd = store.db.prepare(
      'SELECT attempt_id, capability, expected_revision, request_sha256, effect_state, idempotency_key FROM commands WHERE command_id = ?'
    ).get(commandId);
    const held = attemptRow(store, attemptId);
    const task = store.db.prepare('SELECT current_revision FROM tasks WHERE project_id = ? AND task_id = ?').get(ctx.projectId, ctx.taskId);
    if (!cmd || !held || !task) return unknown('EFFECT_IDENTITY_MISSING：命令、认领或任务事实缺失');
    if (cmd.attempt_id !== attemptId || attemptId !== ctx.attempt.attemptId
      || cmd.capability !== capability || capability !== request.capability
      || cmd.idempotency_key !== idempotencyKey || idempotencyKey !== `${attemptId}:${capability}:r${epoch}`
      || held.epoch !== epoch || held.owner !== worker || held.revoked_at !== null
      || held.project_id !== ctx.projectId || held.task_id !== ctx.taskId || held.revision !== ctx.revision
      || cmd.expected_revision !== ctx.revision || task.current_revision !== ctx.revision
      || cmd.request_sha256 !== crypto.createHash('sha256').update(JSON.stringify(request)).digest('hex')) {
      return unknown('EFFECT_IDENTITY_MISMATCH：命令、当前认领、主体、修订或请求摘要不符');
    }
    if (!['PENDING', 'UNCONFIRMED'].includes(cmd.effect_state)) return unknown('EFFECT_NOT_PENDING：对账只接受未确认命令');
    const rec = records.get(capability);
    if (!rec) return unknown('EFFECT_RECORD_MISSING：没有本次调用记录，不从当前文件猜测旧效果');
    if (rec.exitCode !== 0 || rec.envelope?.status !== 'PASS') {
      return unknown('EFFECT_INCOMPLETE：调用未成功，仍可能留下部分副作用，不能推断 absent');
    }
    // 文件/run/hash 即使自洽，也未证明这张命令的产物已按其认领登记。
    // 保持 UNCONFIRMED；不调用外部自报 probe、不补写原件、不发新调用或幂等键。
    return unknown('EFFECT_BINDING_UNAVAILABLE：缺少绑定命令、代次、完整输入与已登记产物的持久完成凭据，不能确认 applied');
  };
  return async (stage, ctx) => {
    const capability = stage.id;
    // candidateId 是既有复用身份的一个维度（executor.mjs:82「候选身份不同：不复用」）。
    // 但"调用方没给候选身份"不等于一律登记"不适用"就完事——要按**阶段声明**与**实际产物来源**分开判：
    // · 前候选阶段（声明依赖链不含 generate）：执行时确实还没有候选产物，登记不适用是合法的，并附声明理由；
    // · generate 之后的阶段：有真实产物来源（generate 落定的 delivery-manifest.json 字节），就从它绑定真实
    //   候选身份；绑不出来就具名拒。绝不拿 null 冒充身份（executor 会 EXEC_IDENTITY_INCOMPLETE 挡住），
    //   也绝不编占位候选号——那会让两次不同安装的结果互相复用。
    const candidateRule = stageCandidateRule(directionStageContract(), capability);
    const callId = fileSystemSafeCallId(capability, ctx.runId);
    const manifestFile = lastDelivery ? path.join(lastDelivery, 'delivery-manifest.json') : null;
    // 与 design-workflow.mjs:247 的 manifestSha256 是同一份事实（交付清单字节的 sha256），不另造一套身份。
    const candidateFromArtifact = !candidateId && candidateRule.afterCandidateProducer && manifestFile && fs.existsSync(manifestFile)
      ? crypto.createHash('sha256').update(fs.readFileSync(manifestFile)).digest('hex')
      : null;
    const effectiveCandidateId = candidateId ?? candidateFromArtifact;
    const candidateProvenance = candidateId ? 'caller' : (candidateFromArtifact ? 'delivery-manifest' : null);
    if (!effectiveCandidateId && candidateRule.afterCandidateProducer) {
      return {
        ok: false,
        reason: `${CANDIDATE_IDENTITY_UNAVAILABLE}：阶段 ${capability} 按契约声明跑在 ${CANDIDATE_PRODUCING_STAGE} 之后（声明依赖 ${candidateRule.declaredDeps.join('、') || '无'}），必须绑定真实候选身份；本次既没有调用方给的 candidateId，也没有可核的交付清单（lastDelivery=${lastDelivery ?? '无'}，manifestFile=${manifestFile ?? '无'}）——不拿空值登记"不适用"，也不编占位候选号`,
        detail: {
          id: callId, status: 'BLOCKED', code: CANDIDATE_IDENTITY_UNAVAILABLE, exitCode: null, exitKind: null,
          data: null, engine: null, capabilityCalls: null, surface: null, attemptState: null, commandId: null,
          // 照实 null：没有真实候选可绑就写 null，不编占位号（与通过路径同一形状，读侧不必分两种 detail）。
          candidateId: null,
          candidateRule, candidateProvenance: null, lastDelivery: lastDelivery ?? null, manifestFile,
          policyEnforcement: policyEnforcementFact({ policyDigest }),
        },
      };
    }
    const notApplicable = effectiveCandidateId ? NOT_APPLICABLE : [...NOT_APPLICABLE, 'candidateId'];
    // 产物登记根必须私有于每个 attempt（artifact-store 语义：共享根会让跨阶段同名交付文件冲突，
    // 实测 ARTIFACT_PATH_TAKEN）。artifactRoot 是既有入口传入的根，这里按 runId+阶段子路径隔离；
    // 认领仍由既有 claimAttempt 写 output_root，本层不改 store/schema。
    const stageArtifactRoot = path.join(artifactRoot, ctx.runId, capability);
    // 指纹必须反映本方向的真实输入（build plan 字节摘要）：三个方向共用 sourceDigest/candidateId 时，
    // 若 taskSpecDigest 置空，adapt 的指纹会完全相同 → executeAttempt 判定 REUSED（无新一轮认领）→
    // 收尾拿不到本轮 claimToken → CLAIM_TOKEN_MISSING。taskSpecDigest 取本方向 build plan 的真实字节摘要。
    const taskSpecDigest = buildPlanFile && fs.existsSync(buildPlanFile)
      ? crypto.createHash('sha256').update(fs.readFileSync(buildPlanFile)).digest('hex')
      : null;
    const fingerprintSpec = {
      routeTaskId: null, adapterId: null, engineId: null, taskSpecDigest, contextManifestDigest: null,
      upstreamDigests: [], checkerId: null, browserProfile: null, packContentDigest: pack?.contentDigest ?? null,
    };
    // 一次阶段调用只有一个真实调用 id：请求里那个、执行体拿到的、收尾 detail 里记的必须是同一个。
    const request = { capability, packId, planFile, input: buildPlanFile, id: callId };
    const outcome = await runThroughBroker(store, {
      entry: 'internal',
      projectId: ctx.projectId, taskId: ctx.taskId, revision: ctx.revision, attemptId: ctx.attempt.attemptId,
      worker, capability, pack, request,
      evidenceDir, artifactRoot: stageArtifactRoot, fingerprintSpec, notApplicable,
      sourceDigest, candidateId: effectiveCandidateId, policyDigest, closesTask: false, maxRounds: 2,
      probeEffect: probe => effectProbe(probe, ctx, request),
      call: async ({ capability: cap, request: req }) => {
        // validate 需要 generate 的实际交付字节：直调链的 delivery 参数在 DAG 面由本层在阶段间传递
        // （generate 成功后记录 lastDelivery，validate 阶段以既有 delivery 参数回传执行体）。
        const record = await runCapability({
          capability: cap, packId, planFile, input: req?.input ?? buildPlanFile,
          delivery: cap === 'validate' ? lastDelivery : undefined, id: req?.id ?? fileSystemSafeCallId(cap, ctx.runId),
        });
        // 保留 capabilityRunner 返回的真实 record 元数据（stdoutFile/evidenceFile/runId/evidence）：
        // REUSED 分支本轮回调可能不再执行，必须读此前保存的真实 record，不能靠局部变量假设已执行。
        records.set(cap, record ?? null);
        const okRec = record?.exitCode === 0 && record?.envelope?.status === 'PASS';
        if (cap === 'generate' && okRec && record?.data?.delivery) lastDelivery = record.data.delivery;
        // 透传真实 record，不猜路径、不复制 stdout、不重算声称原件的证据。
        return {
          status: okRec ? 'PASS' : 'FAIL',
          code: record?.envelope?.code ?? null,
          message: record?.envelope?.message ?? null,
          data: okRec ? (record?.data ?? null) : null,
          capabilityCalls: record?.evidence?.capabilityCalls ?? null,
          executionSurface: record?.evidence?.executionSurface ?? { surface: 'injected-call', reason: '既有 runCapability 形状经 broker 调度（非受管投递）' },
        };
      },
    });
    const ok = outcome.status === 'PASS' || outcome.status === 'REUSED';
    const row = attemptRow(store, ctx.attempt.attemptId);
    // 真实 record：REUSED 时用此前保存的真实 record（闭包缓存），不猜测本轮回调是否执行。
    const rec = records.get(capability) ?? outcome.evidence ?? null;
    // baseDetail 保留既有摘取字段（向后兼容 recordFrom 回退路径），同时把完整真实 record 原样挂到 detail.record：
    // recordFrom 优先透传它，不重建 envelope/evidence，不丢 exitKind/顶层 runId/evidenceFile/原始 evidence。
    // record 里没有 claimToken（那是 broker 认领凭据，不在能力 record 上），随事件落盘安全。
    const baseDetail = {
      id: request.id,
      stdoutFile: rec?.stdoutFile ?? rec?.stdoutLog ?? null,
      status: outcome.status, code: outcome.code ?? null, exitCode: rec?.exitCode ?? (ok ? 0 : 1),
      exitKind: rec?.exitKind ?? null,
      data: rec?.data ?? null, engine: rec?.engine ?? null,
      capabilityCalls: rec?.evidence?.capabilityCalls ?? null,
      surface: rec?.evidence?.executionSurface?.surface ?? null, attemptState: row?.state ?? null,
      commandId: outcome.commandId ?? null,
      // 具名标注本层的策略事实：只拿到摘要、拿不到正文，所以 executablesRegistered 是 null（无从测量）而不是 0。
      // surface 与它并列留着：surface 是能力自己报的投递面（Core CLI 裸投递会报 direct），
      // policyEnforcement 是"这一行有没有被策略管着"的回答——两件事，不折进一个字段。
      policyEnforcement: policyEnforcementFact({ policyDigest }),
      // 候选身份的三个事实分开记，不折成一个字段：绑到的值、它从哪来（调用方给的／交付清单实测的／没有）、
      // 以及本阶段按契约声明该不该有。notApplicableJustification 为 null 表示这一格不许豁免。
      candidateId: effectiveCandidateId,
      candidateProvenance,
      candidateRule,
      notApplicable,
      evidenceFile: rec?.envelope?.evidenceFile ?? null,
      runId: rec?.envelope?.runId ?? null,
      record: rec ? JSON.parse(JSON.stringify(rec)) : null,
    };
    // failClaim 注入（测试驱动，验证收尾拒绝传播）：缺认领 → 不返回 claim（executeStageDag 阻断收尾）；
    // 陈旧认领 → 返回已不属本轮的 token/身份/代次（库 commitTransition 拒绝）；
    // 仅 token 错 → 返回真实 owner/epoch 但伪造 token（executeStageDag 的 claim_token 字面值校验拒绝，零事件）。
    if (failClaim === 'missing') return { ok, reason: ok ? null : `capability ${capability} 未通过（${outcome.status}）`, detail: { ...baseDetail, failClaim: 'missing' } };
    if (failClaim === 'stale') {
      return { ok, reason: ok ? null : `capability ${capability} 未通过（${outcome.status}）`, detail: { ...baseDetail, claimOwner: 'intruder-worker', claimEpoch: 999, claimToken: 'stale-token' } };
    }
    if (failClaim === 'wrong-token') {
      return { ok, reason: ok ? null : `capability ${capability} 未通过（${outcome.status}）`, detail: { ...baseDetail, claimOwner: row?.owner ?? null, claimEpoch: row?.epoch ?? null, claimToken: 'bogus-token-not-matching-row' } };
    }
    return { ok, reason: ok ? null : `capability ${capability} 未通过（${outcome.status}）`, detail: { ...baseDetail, claimOwner: row?.owner ?? null, claimEpoch: row?.epoch ?? null, claimToken: row?.claim_token ?? null } };
  };
}

export async function runDirectionDag({
  pack, packId, planFile, buildPlanFile, runCapability, store, projectId, taskId, revision, expectedRevision = null,
  policyDigest, evidenceDir, artifactRoot, runIdBase = 'flow', worker = 'stage-contract-broker', failClaim = 'ok',
  sourceDigest, candidateId, taskClosure = true,
}) {
  const contract = directionStageContract();
  // 输入身份（不透明对象，Core 只规范成 digest 落事件比对）：把本方向参与执行身份的字节/标识全收进来。
  // buildPlanFile 的真实字节摘要即实际输入；sourceDigest/candidateId/policyDigest/packContentDigest 是调用方登记的身份。
  const buildPlanDigest = buildPlanFile && fs.existsSync(buildPlanFile)
    ? crypto.createHash('sha256').update(fs.readFileSync(buildPlanFile)).digest('hex') : null;
  const inputIdentity = {
    sourceDigest: sourceDigest ?? null,
    candidateId: candidateId ?? null,
    policyDigest: policyDigest ?? null,
    packContentDigest: pack?.contentDigest ?? null,
    packId: packId ?? null,
    buildPlanDigest,
  };
  const dag = await executeStageDag({
    contract, runId: runIdBase, store, projectId, taskId, revision, expectedRevision: expectedRevision ?? revision,
    stageBroker: directionStageBroker({ pack, packId, planFile, buildPlanFile, runCapability, store, evidenceDir, artifactRoot, policyDigest, worker, failClaim, sourceDigest, candidateId }),
    taskClosure, inputIdentity,
  });
  return { ...dag, contract };
}

// ---------------------------------------------------------------------------
// 13.1 的**生产消费部分**（b4 只交到了"可调用函数"，这一格把它接进真正被编排执行的地方）。
//
// 三条事实前提（本批实测，不是推断）：
// · `workflowTemplateContract`／`templateStageFacts` 在 b4 之前没有任何生产消费者（全仓只有那 36 格电池引用）；
// · 五步链 `runDesignChain` 除 CLI 自己以外也没有任何生产调用方；
// · **把五步链塞进 compareDirections 的方向 DAG 那一支会重复执行**：方向链已经按同一份
//   planFile＋buildPlan.file 逐格跑过 adapt/generate/validate（design-workflow.mjs:204-212），
//   再跑一次五步链等于把这三格＋第二次 catalog 重做——那正是派单禁止的"先跑旧流程再重复跑五步"。
//
// 所以原型执行路径接的是**模板 DAG 自己那一条编排**（runner 面；Core 在 stages.mjs:489 明写
// "stageRunner 与 stageBroker 不能同时给：一次编排只有一条执行面"）。这个生产者**不接受也不调用
// runCapability**——重复执行在结构上就表示不出来，而不是靠约定；五步只跑一次由计数器实测。
export const PROTOTYPE_UPSTREAM_MISSING = 'PROTOTYPE_UPSTREAM_MISSING';
export const PROTOTYPE_STAGE_ONLY = 'PROTOTYPE_STAGE_ONLY';
// 重复投递的防线：这一格跑过之后再来一次就直接拒，而不是"记个数指望调用方别重复"。
export const PROTOTYPE_CHAIN_ALREADY_RUN = 'PROTOTYPE_CHAIN_ALREADY_RUN';

// prototype 阶段的生产者：真实上游齐了才跑五步链，缺任何一项都在**调用五步链之前**具名拒，
// 不拿空 Markdown 或虚构的研究／IA 结论占位。
// 措辞照实：这里拒的是本层的链投递，不是"整轮零写"——编排仍会为本阶段开 attempt 并写
// stage.started／stage.failed 见证（那是既有编排的事实，不是本层偷偷写的结论）。
export const PROTOTYPE_REFUSED_BEFORE_CHAIN = 'REFUSED_BEFORE_CHAIN_DISPATCH';
export function prototypeStageProducer({
  pack = null, packId = null, artefactDirectory = null, legacyPlanFile = null,
  chainOut = null, chainEvidence = null, flowDir = null, flowFs = null,
  fiveStep = { executions: 0, refused: 0 },
} = {}) {
  return async (stage, ctx) => {
    const refuse = (missing, extra = {}) => {
      fiveStep.refused += 1;
      return {
        ok: false,
        reason: `${PROTOTYPE_UPSTREAM_MISSING}：阶段 ${stage.id} 缺真实上游来源（${missing.join('／')}）——缺来源就在调用五步链之前拒，不造 research/IA 占位`,
        detail: {
          status: PROTOTYPE_REFUSED_BEFORE_CHAIN, code: PROTOTYPE_UPSTREAM_MISSING, missing,
          fiveStepExecutions: fiveStep.executions, upstreamRefusals: fiveStep.refused, ...extra,
        },
      };
    };
    // 只服务 prototype：把它挂到别的阶段上会让"原型"这格的名义被复用，而各阶段声明的产物完全不同。
    if (stage.id !== 'prototype') return refuse([`阶段 ${stage.id} 不是 prototype（本生产者只服务原型执行路径）`], { code: PROTOTYPE_STAGE_ONLY });

    const missing = [];
    if (!pack || typeof pack.resolveDeclaredArtefact !== 'function' || typeof pack.terminalFromPlanBytes !== 'function') missing.push('pack（需要产品适配层的 resolveDeclaredArtefact／terminalFromPlanBytes）');
    if (!packId) missing.push('packId');
    if (!artefactDirectory) missing.push('artefactDirectory（真实放着本方向规划字节的目录）');
    if (!legacyPlanFile) missing.push('legacyPlanFile（terminal 的真实来源字节）');
    if (!chainOut) missing.push('chainOut（五步链的输出目录）');
    if (missing.length) return refuse(missing);

    // 声明名 → 实际盘上文件：由产品适配层那一份映射决定（build-plan ⇒ product-build-plan.json），
    // 缺文件就点名缺哪个**实际名字**，不猜、不为迁就声明名去改盘。
    const resolved = [];
    const absent = [];
    for (const declared of stage.declarations?.artifacts ?? []) {
      let row = null;
      try { row = pack.resolveDeclaredArtefact(artefactDirectory, declared); }
      catch (error) { absent.push(`${declared}（${String(error?.message ?? error).split('\n')[0]}）`); continue; }
      if (!row.exists) absent.push(`${declared}→${row.fileName}（盘上不存在：${row.file}）`);
      else resolved.push(row);
    }
    if (absent.length) return refuse(absent);

    // terminal 从**当前真实 plan 字节**取（不是 pack.terminal 那个包常量，也不是默认值）。
    let terminalFact = null;
    try {
      terminalFact = pack.terminalFromPlanBytes(fs.readFileSync(legacyPlanFile), { label: path.basename(legacyPlanFile) });
    } catch (error) {
      return refuse([`terminal：${String(error?.message ?? error).split('\n')[0]}`], { terminalCode: error?.code ?? null });
    }

    // flow 用**当前运行的 task/revision**：选择记录的文件名与正文都按这两个键绑，
    // 拿不到就是缺来源——生产侧过去从不传 flowDir／flowFs，于是这条读从来没被执行过。
    let flowChoice = null;
    if (flowDir) {
      flowChoice = await flowchartChoiceFor({ dir: flowDir, fs: flowFs ?? fs.promises, taskId: ctx.taskId, revision: ctx.revision });
      if (!flowChoice.choice) {
        return refuse([`businessFlowDiagram：本 task/revision（${ctx.taskId}／r${ctx.revision}）没有可核的流程图选择记录（${flowChoice.recordFile}，来源 ${flowChoice.source}）——不替用户决定生成或不生成`]);
      }
    } else {
      return refuse(['businessFlowDiagram：调用方没给 flowDir，无法按当前运行 task/revision 读既有选择记录（不绕过这一格，也不造占位）']);
    }

    // ── 到这里真实上游齐了：五步链是这处**唯一**的执行入口 ──
    // 重复投递的防线取**盘上实测**，不靠自报计数：这一格的输出目录里已经躺着一份链结论，
    // 就说明这条路已经投递过，再来一次等于把 catalog/adapt/generate/validate 重做
    // （方向链本来就按同一份 planFile＋buildPlan.file 逐格跑过——那正是派单禁止的形状），当场拒。
    const existingConclusion = path.join(chainOut, 'design-chain.json');
    if (fs.existsSync(existingConclusion)) {
      fiveStep.refused += 1;
      return {
        ok: false,
        reason: `${PROTOTYPE_CHAIN_ALREADY_RUN}：${existingConclusion} 已在盘上，这一格的五步链已经投递过一次；原型执行路径只有一条五步入口，第二次调用一律拒，不重做 catalog/adapt/generate/validate`,
        detail: {
          status: PROTOTYPE_REFUSED_BEFORE_CHAIN, code: PROTOTYPE_CHAIN_ALREADY_RUN,
          fiveStepExecutions: fiveStep.executions, existingConclusion,
        },
      };
    }
    fiveStep.executions += 1;
    const chain = await runPrototypeStage({
      packs: pack.installRoot ? path.join(pack.installRoot, 'packs') : null,
      pack: packId,
      plan: resolved.find(row => row.declared === 'design-plan')?.file ?? null,
      adaptInput: resolved.find(row => row.declared === 'build-plan')?.file ?? null,
      out: chainOut,
      ...(chainEvidence ? { evidence: chainEvidence } : {}),
    });
    if (!chain.ok) {
      return {
        ok: false,
        reason: `五步链未通过（${chain.detail?.kind ?? 'NO_KIND'}）：${chain.reason}`,
        detail: { status: 'FAIL', code: chain.detail?.code ?? null, fiveStepExecutions: fiveStep.executions, chain: chain.detail },
      };
    }

    // 声明的产物按**真实字节**登记到本阶段 attempt 自己的私有根（既有 production 四件套：
    // attemptOutputRoot→prepareArtifact→publishArtifact→commitArtifacts({seq: ctx.receiptSeq})，
    // 与 executor.mjs:364-374 同一用法），完成核验仍由 Core 现读盘上字节，本层不给任何结论布尔。
    const root = ctx.attempt.outputRoot;
    const registered = [];
    for (const row of resolved) {
      const content = fs.readFileSync(row.file);
      const prepared = prepareArtifact(ctx.store, { attemptId: ctx.attempt.attemptId, root, logicalPath: row.declared, content });
      publishArtifact(ctx.store, { artifactId: prepared.artifactId });
      commitArtifacts(ctx.store, {
        attemptId: ctx.attempt.attemptId, artifactIds: [prepared.artifactId], seq: ctx.receiptSeq,
        projectId: ctx.projectId, taskId: ctx.taskId, revision: ctx.revision,
      });
      registered.push({ declared: row.declared, fileName: row.fileName, sha256: shaOf(content), bytes: content.length });
    }

    // content-citeable 的权威是链自己那份**盘上重读**的引证审计（quoteAudit），不是本层的判断；
    // 两份产物都登记了，所以门禁必须显式说它指哪一份（多产物不默认配对）。
    // 门禁事实只许 {name, artifact, status}——Core 在 stages.mjs:303-304 会拒掉多出来的键
    // （原文「自报布尔与结论不当作证据」），所以依据串留在 detail.gateProvenance，不塞进 gate 行。
    const quoteAudit = chain.detail?.sourceIntegrity?.quoteAudit ?? null;
    const citeable = quoteAudit === 'VERIFIABLE';
    return {
      ok: citeable,
      reason: citeable ? null : `content-citeable 未过：链的引证审计是 ${JSON.stringify(quoteAudit)}，不是 VERIFIABLE`,
      detail: {
        status: citeable ? 'PASS' : 'FAIL',
        gates: [{ name: 'content-citeable', artifact: 'design-plan', status: citeable ? 'PASS' : 'FAIL' }],
        // 门禁依据放在 gate 行之外：它指向盘上那份链结论，由读者自己重开，不是本层给的布尔。
        gateProvenance: [{ name: 'content-citeable', basis: '链结论盘上重读', file: chain.detail?.conclusionFile ?? null, quoteAudit }],
        fiveStepExecutions: fiveStep.executions,
        upstreamRefusals: fiveStep.refused,
        terminal: terminalFact,
        flowChoice,
        artefactFiles: resolved.map(row => ({ declared: row.declared, fileName: row.fileName, file: row.file })),
        registered,
        chain: chain.detail,
      },
    };
  };
}

// Core 不认产品阶段名：research／ia／flow／prototype／review／revision 这六个名字只允许出现在本层。
// 本层也只说"字节在哪／沿用哪一次登记"，不替 Core 判断存不存在、不给任何结论布尔。
// ---------------------------------------------------------------------------
// 13.1 首批（产品侧接线）：默认流程模板 → 带声明的 StageContract，以及"声明的输入名 → 盘上真实字节"的装配。
// Core 不认产品阶段名：research／ia／flow／prototype／review／revision 这六个名字只允许出现在本层。
// 本层也只说"字节在哪／沿用哪一次登记"，不替 Core 判断存不存在、不给任何结论布尔。
export function workflowTemplateContract() {
  return defineStageContract({ stages: defaultWorkflowTemplate() });
}

// 事实装配（给 executeStageDag 的 resolveStageFacts 用）：
// · inputFiles：{ <声明里的输入名>: 绝对路径 } —— 调用方自己供的字节（需求文件、终端环境、选择记录文件……）。
// · upstreamArtifacts：{ <输入名或 source.ref>: { stageId, logicalPath } } —— 上游阶段本轮登记的产物，
//   绑成登记引用后由 Core 经既有 artifactRead 现读（COMMITTED＋盘上逐字节＋不越根＋归属核）。
// · flowDir／flowFs：给出后，flow 的适用性由既有 business-flow-diagram-choice 记录决定（只读，不写选择）。
// · flowReuse：判为 skip 时必须说"沿用哪一次登记"（{ attemptId, gates? }）；绑不出来就留空，
//   由 Core 具名点名缺项——"不适用"不是绕过必需条件的通道。
// 绑不出来的输入名一律不填：缺项由 Core 点名，本层不放宽声明、不补造事实。
export function templateStageFacts({
  inputFiles = {}, upstreamArtifacts = {}, flowReuse = null, flowDir = null, flowFs = null,
} = {}) {
  const upstreamRef = (runId, name) => {
    const up = upstreamArtifacts[name];
    if (!up || typeof up.logicalPath !== 'string') return null;
    // 同一轮的上游阶段用编排的确定性 id；跨轮沿用（例如 flow 判 skip 后仍要拿上一轮那份图稿）
    // 必须由调用方点名 attemptId——本层不猜"哪一次登记算当前有效"。
    const attemptId = typeof up.attemptId === 'string' && up.attemptId
      ? up.attemptId
      : (typeof up.stageId === 'string' ? stageAttemptIdFor(runId, up.stageId) : null);
    return attemptId ? { artifact: { attemptId, logicalPath: up.logicalPath } } : null;
  };
  const pointFor = (runId, name) => {
    const file = inputFiles[name];
    if (typeof file === 'string' && file) return { file };
    return upstreamRef(runId, name);
  };
  return async (stage, ctx) => {
    const declarations = stage.declarations ?? null;
    if (!declarations) return null;
    const facts = { inputs: {} };
    for (const name of declarations.inputs ?? []) {
      const point = pointFor(ctx.runId, name);
      if (point) facts.inputs[name] = point;
    }
    if (declarations.source) {
      const ref = declarations.source.ref;
      const point = pointFor(ctx.runId, ref);
      // 没有可指的字节时也只交 ref：让 Core 按"ref 对得上但没有 file/artifact"点名缺项，
      // 而不是本层替它决定这算不算满足。
      facts.source = point ? { ref, ...point } : { ref };
    }
    if (declarations.applicability) {
      const read = flowDir && flowFs
        ? await flowchartChoiceFor({ dir: flowDir, fs: flowFs, taskId: ctx.taskId, revision: ctx.revision })
        : null;
      const choice = read?.choice ?? null;
      const attemptId = typeof flowReuse?.attemptId === 'string' && flowReuse.attemptId ? flowReuse.attemptId : null;
      if (choice === 'skip' && attemptId) {
        const artifacts = declarations.artifacts ?? [];
        facts.applicability = {
          applicable: false,
          reason: `flowchartChoice=skip（记录 ${read.recordFile}，绑定本 task/revision）：不重绘，沿用 attempt ${attemptId} 已登记的产物本体`,
          reuses: artifacts.map(logicalPath => ({ artifact: logicalPath, attemptId })),
          // 门禁→产物的对应关系属产品知识：只在"该阶段只声明了一份必需产物"时才由本层默认配对，
          // 多产物就不猜（调用方可用 flowReuse.gates 显式给），缺 PASS 由 Core 点名。
          gates: (declarations.gates ?? []).map(name => ({
            name, artifact: artifacts.length === 1 ? artifacts[0] : null, status: 'PASS',
          })).filter(row => row.artifact),
        };
      } else if (choice === 'skip') {
        // skip 但没有可核的沿用登记：把"不适用"照实报出去，复用凭据交空集，由 Core 具名拒。
        facts.applicability = { applicable: false, reason: 'flowchartChoice=skip，但调用方没给出所沿用的那一次登记（flowReuse.attemptId）', reuses: [], gates: [] };
      } else {
        // generate 或本修订根本没有选择记录：Core 不替用户决定适用与否，按适用走执行体，
        // 缺产物/缺门禁由完成核验具名拒。
        facts.applicability = { applicable: true };
      }
    }
    return facts;
  };
}

// ---------------------------------------------------------------------------
// root-production-entry-slice：把「真实运行绑定」装成既有 DAG 接口要的 throughDag。
// 只搬绑定里已经存在的真实事实（主体、代次、私有输出根、TaskSpec 登记的输入摘要），
// 不造占位 policy／attempt／candidate：缺任一项就具名点名缺哪个字段并当场拒，
// 因为一次没有真实身份的调度会把它跑出来的阶段见证挂到别人的主体上。
export const RUNTIME_BINDING_INCOMPLETE = 'RUNTIME_BINDING_INCOMPLETE';

export function throughDagFromBinding({ binding, store, outputRoot, out, policyDigest = null, candidateId = null } = {}) {
  const missing = [];
  const need = (value, name) => {
    if (value === null || value === undefined || value === '' || (typeof value === 'object' && Object.keys(value).length === 0)) missing.push(name);
    return value;
  };
  need(binding, 'binding');
  need(binding?.projectId, 'binding.projectId');
  need(binding?.taskId, 'binding.taskId');
  need(Number.isInteger(binding?.revision) ? binding.revision : null, 'binding.revision');
  need(binding?.attemptId, 'binding.attemptId');
  need(binding?.worker, 'binding.worker');
  need(binding?.bindingId, 'binding.bindingId');
  need(store?.db ? store : null, 'store（attachLegacyEntry 已校验的那个句柄）');
  need(outputRoot, 'outputRoot（本 attempt 的私有输出根）');
  need(out, 'out（入口输出目录，必须已在私有根内）');
  // 来源摘要取 TaskSpec 登记过的真实字节摘要；没有它就是"这次运行说不出自己读了什么"，不拿路径或常量顶替。
  const sourceDigest = typeof binding?.inputs?.requirement?.sha256 === 'string' && /^[0-9a-f]{64}$/.test(binding.inputs.requirement.sha256)
    ? binding.inputs.requirement.sha256
    : null;
  need(sourceDigest, 'binding.inputs.requirement.sha256（TaskSpec 登记的真实来源摘要）');
  if (missing.length) {
    const error = new Error(`运行绑定缺少接入既有阶段调度所需的真实事实：${missing.join('／')}——不造占位 policy／attempt／candidate，缺项就在调用任何能力之前拒`);
    error.code = RUNTIME_BINDING_INCOMPLETE;
    error.missing = missing;
    throw error;
  }
  return {
    store,
    projectId: binding.projectId,
    taskId: binding.taskId,
    revision: binding.revision,
    expectedRevision: binding.revision,
    // policyDigest／candidateId 这条绑定路径上没有真实来源：照实传 null（DAG 只把它当不透明身份），
    // 并在交付报告里列为缺口——填一个编出来的摘要等于给这次运行伪造身份。
    policyDigest,
    candidateId,
    evidenceDir: path.join(out, 'evidence'),
    artifactRoot: outputRoot,
    runIdBase: binding.bindingId,
    worker: binding.worker,
    failClaim: 'ok',
    sourceDigest,
    // DAG 不迁任务终态：让它收尾会把任务写成 COMPLETED/FAILED，此后 legacy-entry-runtime.current()
    // （只接受 READY/RUNNING/WAITING）不再放行，入口连自己的 legacy.execution.completed 回执都写不下去。
    taskClosure: false,
    // 具名说清"谁负责终态"，因为这一格最容易被读错：
    // legacy.execution.completed **只是入口回执**——finish() 只 append 那条事件然后关库（legacy-entry-runtime.mjs:111-112），
    // 既不调 releaseAttempt，也不迁任务状态。所以任务与宿主 attempt 的终态**不在本层成立**，
    // 也不能拿这条 SUCCEEDED 回执当终态证明。真实收尾者是外层宿主，用的是既有原语：
    // coordinator.releaseAttempt（attempt→终态，只带 attemptTransition）＋ store.commitTransition
    // 带 taskTransition（task→COMPLETED/FAILED）。本层不重复迁终态。
    terminalState: {
      establishedHere: false,
      owner: 'outer-host',
      reason: 'DAG 以 taskClosure:false 运行、每格能力以 closesTask:false 提交，两者都不迁任务终态；入口 finish() 只写 legacy.execution.completed 事件后关闭库',
      realFinishers: ['coordinator.releaseAttempt（attempt→终态）', 'store.commitTransition 带 taskTransition（task→COMPLETED/FAILED）'],
      legacyReceiptProvesTerminalState: false,
    },
  };
}

// ---------------------------------------------------------------------------
// prototype 阶段：复用既有五步链的**同一份可调用实现**，不复制五步、不新增第二条流程。
//
// 事实依据：五步链（catalog → adapt → [generate] → validate → preview）住在
// packages/core/yondesign.mjs 的 runDesignChain；CLI 的 `design chain` 命令只是它的薄适配
// （designChain() → runDesignChain(CLI_CHAIN_ENV)），命令表登记的仍是那个适配，所以两条路是同一个函数体。
// prototype 在模板里声明的产物是 design-plan／build-plan、门禁是 content-citeable
// （stage-templates.mjs:41-48），而"设计产物可验证业务内容"正是五步链已经在做的那套判定，
// 所以这里只把阶段声明里已绑到的**真实字节**翻译成 runDesignChain 要的访问器，交给它去跑。
export const PROTOTYPE_CHAIN_INCOMPLETE = 'PROTOTYPE_CHAIN_INCOMPLETE';
export const PROTOTYPE_CHAIN_IMPLEMENTATION = 'packages/core/yondesign.mjs#runDesignChain';

// 把 prototype 的真实输入装成 runDesignChain 的 chainEnv。
// 关键差别：CLI 那一份访问器遇到用法错误会 process.exit(2)——在 DAG 里那等于杀掉宿主进程。
// 所以这里 need／exit 一律**抛带 code 的异常**，一次阶段失败就是一次阶段失败，不是进程退出。
export function prototypeChainEnv({
  packs = null, pack = null, plan = null, out = null, evidence = null,
  adaptInput = null, material = null, taskSpec = null, timeout = null, requireGenerate = false, lock = null,
} = {}) {
  const missing = [];
  const required = (value, name) => { if (value === null || value === undefined || value === '') missing.push(name); return value; };
  required(packs, 'packs（能力包目录）');
  required(pack, 'pack（packId）');
  required(plan, 'plan（design-plan.json：五步链的必需输入，prototype 声明的产物之一）');
  required(out, 'out（本次链的输出目录）');
  if (missing.length) {
    const error = new Error(`prototype 复用五步链缺少真实输入：${missing.join('／')}——不造占位路径，缺项就在调用链之前拒`);
    error.code = PROTOTYPE_CHAIN_INCOMPLETE;
    error.missing = missing;
    throw error;
  }
  const options = {
    packs, pack, plan, out,
    ...(evidence ? { evidence } : {}),
    ...(adaptInput ? { 'adapt-input': adaptInput } : {}),
    ...(material ? { material } : {}),
    ...(taskSpec ? { 'task-spec': taskSpec } : {}),
    ...(timeout ? { timeout } : {}),
    ...(lock ? { lock } : {}),
    ...(requireGenerate ? { 'require-generate': true } : {}),
  };
  const errors = [];
  const toAbsolute = value => (value ? path.resolve(String(value)) : value);
  const usage = (message, exitCode = null) => {
    const error = new Error(`${message}${errors.length ? `（${errors.join('；')}）` : ''}`);
    error.code = PROTOTYPE_CHAIN_INCOMPLETE;
    if (exitCode !== null) error.exitCode = exitCode;
    return error;
  };
  return {
    options, errors,
    implementation: PROTOTYPE_CHAIN_IMPLEMENTATION,
    flag: (name, fallback) => (name in options ? options[name] : fallback),
    flags: options,
    need: (value, message) => { if (!value) throw usage(message); return toAbsolute(value); },
    absolute: toAbsolute,
    exit: code => { throw usage(`五步链要求退出 ${code}`, code); },
    error: message => { errors.push(String(message)); },
  };
}

// prototype 阶段的生产者：跑既有五步链，把它的真实结论原样交回，不在本层重算任何门禁。
// 结论以**盘上那份 design-chain.json** 为准（与链自己返回的 data 交叉核对）：
// 只信返回值等于让被测方给自己签字。
export async function runPrototypeStage(inputs = {}) {
  const env = prototypeChainEnv(inputs);
  // 动态 import：yondesign.mjs 现在被 import 时不解析宿主 argv、不派发命令（CLI_ENTRY_POINT 守卫），
  // 所以这里拿到的只是那个可调用实现；用动态 import 是为了不让本模块在装载期就背上整份 CLI 的依赖。
  const { runDesignChain } = await import('../../core/yondesign.mjs');
  const outcome = await runDesignChain(env);
  const conclusionFile = path.join(env.options.out, 'design-chain.json');
  const onDisk = fs.existsSync(conclusionFile) ? JSON.parse(fs.readFileSync(conclusionFile, 'utf8')) : null;
  const returned = outcome?.data ?? null;
  // runId 每次运行都不同（含时间戳与随机字节），所以交叉核对排除它，其余身份字段必须两边一致。
  const identityOf = conclusion => (conclusion
    ? { kind: conclusion.kind ?? null, packId: conclusion.packId ?? null, packVersion: conclusion.packVersion ?? null,
        packContentDigest: conclusion.packContentDigest ?? null, blocking: conclusion.blocking ?? null,
        steps: (conclusion.steps ?? []).map(step => ({ capability: step.capability ?? null, status: step.status ?? null, callStatus: step.callStatus ?? null, gate: step.gate?.status ?? null })) }
    : null);
  const sameConclusion = JSON.stringify(identityOf(onDisk)) === JSON.stringify(identityOf(returned));
  const ok = outcome?.ok === true && onDisk !== null && sameConclusion;
  return {
    ok,
    reason: ok ? null : (outcome?.ok !== true
      ? (outcome?.text ?? '五步链未通过')
      : (onDisk === null ? `链没有落下 ${conclusionFile}：没有盘上结论就不算通过` : '链返回的结论与盘上 design-chain.json 不是同一份')),
    detail: {
      status: ok ? 'PASS' : 'FAIL',
      // 复用的是哪一份实现，以及本层有没有第二份：这两条是"禁止复制五步实现"的可核读数。
      implementation: PROTOTYPE_CHAIN_IMPLEMENTATION,
      secondImplementation: false,
      viaCli: false,
      text: outcome?.text ?? null,
      conclusionFile: onDisk ? conclusionFile : null,
      conclusionMatchesDisk: sameConclusion,
      kind: onDisk?.kind ?? null,
      blocking: onDisk?.blocking ?? null,
      steps: identityOf(onDisk)?.steps ?? null,
      sourceIntegrity: onDisk?.sourceIntegrity ?? null,
      chainUsageErrors: env.errors,
    },
  };
}

// ---------------------------------------------------------------------------
// 模板 DAG 的原型消费编排：把 prototype 生产者接进既有 executeStageDag（runner 面——Core 在
// stages.mjs:489 明写"stageRunner 与 stageBroker 不能同时给：一次编排只有一条执行面"）。
// 这里第一次在生产侧传 flowDir／flowFs：过去它俩默认 null，于是 templateStageFacts 里那条
// "按 ctx.taskId／ctx.revision 读既有选择记录"的码在生产上从来没被执行过。
// 契约默认只切到有真实来源可指的那几格：research／ia／revision-record 没有生产者，不造占位；
// 要跑它们必须由调用方自己把字节指出来，否则 Core 在零写之前具名点名缺项。
// Existing DAG's flow producer. Checkpoint writes an immutable project revision first;
// artifact APIs then publish those exact bytes into this attempt's independent output root.
function flowStageProducer({ flowDir, flowPlan, flowProject }) {
  return async (stage, ctx) => {
    const choice = await flowchartChoiceFor({ dir:flowDir, fs:fs.promises, taskId:ctx.taskId, revision:ctx.revision });
    if (!choice.choice) return {ok:false,reason:'当前任务修订未选择生成/不生成'};
    const root = ctx.attempt.outputRoot;
    const ids=[];
    const put=(logicalPath,content)=>{const row=prepareArtifact(ctx.store,{attemptId:ctx.attempt.attemptId,root,logicalPath,content});publishArtifact(ctx.store,{artifactId:row.artifactId});ids.push(row.artifactId);};
    if (choice.choice === 'skip') {
      put('flow-choice',fs.readFileSync(choice.recordFile));
      commitArtifacts(ctx.store,{attemptId:ctx.attempt.attemptId,artifactIds:ids,seq:ctx.receiptSeq,projectId:ctx.projectId,taskId:ctx.taskId,revision:ctx.revision});
      return {ok:true,detail:{status:'SKIPPED',diagramApplicable:false,reason:'显式skip：原有图稿/checkpoint未改动，不要求新图稿',gates:[{name:'diagram-choice-recorded',artifact:'flow-choice',status:'PASS'}]}};
    }
    if (!flowPlan || !flowProject) return {ok:false,reason:'generate需要真实flowPlan和flowProject，不造图稿输入'};
    const project=fs.realpathSync(flowProject);
    const readDiagramInput=async rel=>{if(typeof rel!=='string'||path.isAbsolute(rel))throw Error('图稿输入必须是项目内相对路径');const file=fs.realpathSync(path.resolve(project,rel));if(!file.startsWith(project+path.sep))throw Error('图稿输入越项目根');return fs.readFileSync(file,'utf8');};
    const generated=await executeBusinessFlowDiagramStage({decision:choice,plan:flowPlan,project,checkpoint:diagramCheckpoint,readDiagramInput});
    if(generated.status!=='COMPLETED')return {ok:false,reason:generated.reason,detail:generated};
    const loaded=await loadDiagramRevision(project,generated.diagramId,generated.sourceRevision);
    const prefix=`${PRODUCT_STATE_DIR}/diagrams/${generated.diagramId}/revisions/${generated.sourceRevision}`;
    for(const name of [...loaded.manifest.files,'source-manifest.json'])put(`${prefix}/${name}`,fs.readFileSync(path.join(loaded.root,name)));
    put('business-flow-diagram',Buffer.from(JSON.stringify({diagramId:generated.diagramId,sourceRevision:generated.sourceRevision})));
    commitArtifacts(ctx.store,{attemptId:ctx.attempt.attemptId,artifactIds:ids,seq:ctx.receiptSeq,projectId:ctx.projectId,taskId:ctx.taskId,revision:ctx.revision});
    return {ok:true,detail:{status:'COMPLETED',diagramId:generated.diagramId,sourceRevision:generated.sourceRevision,gates:[{name:'diagram-bound-or-reused',artifact:'business-flow-diagram',status:'PASS'}]}};
  };
}

export async function runPrototypeConsumerDag({
  store, projectId, taskId, revision, expectedRevision = null, runId,
  pack, packId, artefactDirectory, legacyPlanFile, chainOut, chainEvidence = null,
  flowDir, flowFs = null, inputFiles = {}, upstreamArtifacts = {}, flowReuse = null, flowPlan = null, flowProject = null,
  stages = null, artifactRoot, reviewAssembly = null, fiveStep = { executions: 0, refused: 0 }, taskClosure = false,
} = {}) {
  const reviewAdapter = (stages ?? ['prototype']).includes('review') ? createReviewStageAdapter(reviewAssembly) : null;
  const currentChoice = flowDir ? await flowchartChoiceFor({dir:flowDir,fs:fs.promises,taskId,revision}) : null;
  const flowSourceFiles = {};
  if ((stages ?? ['prototype']).includes('flow') && currentChoice?.choice === 'generate' && flowProject && flowPlan?.businessFlowDiagram) {
    const projectRoot = fs.realpathSync(flowProject);
    for (const [name, relative] of [['flowXml',flowPlan.businessFlowDiagram.xmlFile],['flowMetadata',flowPlan.businessFlowDiagram.metadataFile]]) {
      if (!relative) continue;
      if (typeof relative !== 'string' || path.isAbsolute(relative)) throw new Error('flow输入必须是项目内相对路径');
      const file = fs.realpathSync(path.resolve(projectRoot,relative));
      if (!file.startsWith(projectRoot+path.sep)) throw new Error('flow输入越项目根');
      flowSourceFiles[name] = file;
    }
  }
  const template = defaultWorkflowTemplate().map(row => {
    if (row.id === 'flow' && currentChoice?.choice === 'generate') return {...row,inputs:[...row.inputs,...Object.keys(flowSourceFiles)]};
    if(row.id !== 'flow' || currentChoice?.choice !== 'skip')return row;
    const { applicability, ...rest }=row;
    return {...rest,inputs:['flowchartChoice'],artifacts:['flow-choice'],gates:['diagram-choice-recorded'],contentVerifier:'business-flow-choice.v1',quality:'显式skip决策在当前修订可核；不声称图稿已完成'};
  });
  const picked = (stages ?? ['prototype']).map(id => {
    const row = template.find(stage => stage.id === id);
    if (!row) throw new Error(`模板里没有阶段 ${JSON.stringify(id)}：不替它编一份声明`);
    return row;
  });
  // 只留本次真在场的依赖边：被裁掉的依赖必须由调用方以 upstreamArtifacts／inputFiles 指到真实字节，
  // 否则留一条指向不存在阶段的依赖会被 defineStageContract 直接 MISSING_DEPENDENCY 拒掉。
  const present = new Set(picked.map(stage => stage.id));
  const contract = defineStageContract({
    stages: picked.map(stage => ({ ...stage, deps: (stage.deps ?? []).filter(dep => present.has(dep)) })),
  });
  const dag = await executeStageDag({
    contract, runId, store, projectId, taskId, revision, expectedRevision: expectedRevision ?? revision,
    stageRunner: async (stage,ctx) => stage.id === 'flow'
      ? flowStageProducer({flowDir,flowPlan,flowProject})(stage,ctx)
      : stage.id === 'review' ? reviewAdapter.produce(stage,ctx)
      : prototypeStageProducer({pack,packId,artefactDirectory,legacyPlanFile,chainOut,chainEvidence,flowDir,flowFs,fiveStep})(stage,ctx),
    resolveStageFacts: templateStageFacts({ inputFiles: currentChoice?.choice ? {...inputFiles,...flowSourceFiles,flowchartChoice:currentChoice.recordFile} : inputFiles, upstreamArtifacts, flowReuse, flowDir, flowFs:flowFs ?? fs.promises }),
    completionVerifiers: {...flowCompletionVerifiers,...(reviewAdapter ? {'review-record.v1':reviewAdapter.verify} : {})},
    ...(artifactRoot ? { artifactRootFor: (stage, ctx) => path.join(artifactRoot, ctx.runId, stage.id) } : {}),
    taskClosure,
    // 执行身份要能区分"换了份规划字节"，不能只靠 runId。
    inputIdentity: { packId, artefactDirectory, legacyPlanFile, ...(reviewAdapter ? {reviewId:reviewAssembly.reviewId,reviewCandidateId:reviewAssembly.candidateId} : {}), ...(picked.some(s=>s.id==='flow') ? {flowPlan,flowProject} : {}) },
  });
  return { ...dag, contract, fiveStepExecutions: fiveStep.executions, upstreamRefusals: fiveStep.refused };
}

// ── generate 一步的**真实受管投递**（可选、显式开启；不扩到六阶段的其它格）────────────
// 走的就是既有那一条：runThroughBroker → executeAttempt → **默认** callCapabilityAsync → runManaged。
// 关键只在"不注入 call"：executor.mjs:119 的默认值就是 callCapabilityAsync，而 :126-128 明确禁止
// 注入 call 与 managed 并存。所以这里一个 call 都不给，让执行器用它自己的默认通道——不造第二执行器，
// 也不放宽 cwd／env／argv／network／writeRoots 任何一条（那些判定全在 Core 的 checkExecutionRequest、
// assertAttemptRootDeclared、minimalEnvironment 里，本层一个字都没改）。
//
// 授权只来自**显式交进来的**策略正文＋登记执行体 id＋真探针或已登记资格。请求正文由调用方给
// （Core buildRequest 的产物），本层不替它编，也绝不让请求正文自授权。
// 缺任何一项 ⇒ 具名 BLOCKED，**不回落到注入路径再把结果说成受管**（那正是 POLICY_ENFORCEMENT_UNWIRED 要防的）。
export const MANAGED_BUNDLE_INCOMPLETE = 'MANAGED_GENERATE_BUNDLE_INCOMPLETE';
export const MANAGED_LANES = ['node', 'python', 'chrome'];

export function assertManagedGenerateBundle({ policy = null, executableId = null, lane = 'node', runProbe = null, qualification = null } = {}) {
  const missing = [];
  if (!policy || typeof policy !== 'object' || !Array.isArray(policy.executables)) {
    missing.push('policy（要 resolveEffectivePolicy 出来的策略**正文**、含 executables；只有 policyDigest 不算，那是登记值不是约束）');
  }
  if (typeof executableId !== 'string' || !executableId) missing.push('executableId（策略里登记过的执行体 id）');
  if (!runProbe && !qualification) missing.push('runProbe 或 qualification（至少一个：runManaged 两者都没有时 BLOCKED，不按"应该会过"执行）');
  if (!MANAGED_LANES.includes(lane)) missing.push(`lane 只能是 ${MANAGED_LANES.join('／')}（收到 ${JSON.stringify(lane ?? null)}）`);
  if (policy && Array.isArray(policy.executables) && typeof executableId === 'string' && executableId
    && !policy.executables.some(item => item?.id === executableId)) {
    missing.push(`executableId ${JSON.stringify(executableId)} 不在策略登记里（已登记：${policy.executables.map(item => item?.id ?? null).join('、') || '无'}）`);
  }
  return { ok: missing.length === 0, missing };
}

export async function runManagedGenerate({
  store, projectId, taskId, revision, attemptId, worker, pack, request,
  policy = null, executableId = null, lane = 'node', runProbe = null, qualification = null,
  evidenceDir, artifactRoot, sourceDigest = null, candidateId = null, fingerprintSpec = {},
  requiredOutputs = null, protectedRoots = [], inputSnapshotDigests = null, outputRoot = null,
  closesTask = false, entry = 'internal',
  // 交给子进程的环境只走"调用方点名 ＋ 通道白名单筛"这一条既有路（resolve.mjs:341-347／runner.mjs:197-201）。
  // 本层一个变量都不自己加：白名单之外的一个都进不去，白名单之内的也得调用方真的递进来才送得到。
  env = null,
  // 默认沿用本模块既有基线声明（与 directionStageBroker 同一份）：执行指纹里的空值必须显式登记为不适用，
  // 不接受 null 默认值冒充身份（executor.mjs:65）。调用方给了哪个字段的真值，就把它从这份声明里去掉。
  notApplicable: notApplicableArg = null,
}) {
  const notApplicable = Array.isArray(notApplicableArg) ? notApplicableArg : NOT_APPLICABLE;
  const bundle = assertManagedGenerateBundle({ policy, executableId, lane, runProbe, qualification });
  if (!bundle.ok) {
    return {
      ok: false, dispatched: false, spawned: false, spawnedTraces: false, streamLogs: [], status: 'BLOCKED', code: MANAGED_BUNDLE_INCOMPLETE, missing: bundle.missing,
      reason: `${MANAGED_BUNDLE_INCOMPLETE}：受管投递缺 ${bundle.missing.join('／')}——缺就具名阻断，不回落注入路径再把结果说成受管`,
      policyDigest: null, surfaces: [], callSurfaces: [], managedReceipts: [], artifacts: [], result: null, thrown: false,
    };
  }
  const policyDigest = policyDigestOf(policy);
  const digests = Array.isArray(inputSnapshotDigests) && inputSnapshotDigests.length
    ? inputSnapshotDigests
    : [shaOf(Buffer.from(JSON.stringify(request ?? null)))];
  const managed = {
    policy, policyDigest, lane, executableId,
    inputSnapshotDigests: digests,
    protectedRoots: Array.isArray(protectedRoots) ? protectedRoots : [],
    ...(env && typeof env === 'object' ? { env } : {}),
    runProbe: runProbe ?? null, qualification: qualification ?? null,
    // executor.mjs:235-245 会把 managed.attempt **整块重建**：stage 取 managed.attemptStage ?? 库里 attempt.stage，
    // outputRoot 取 managed.outputRoot ?? artifactRoot。所以本层自己拼一个 attempt 对象是写不到判据上的——
    // 写根核验（managed-execution.mjs:124 assertAttemptRootDeclared ← runner.mjs:190 outputs）读的是执行器重建的那一份。
    // 要让"靠参数追加写根"真被拦下，就必须把 outputRoot 放在执行器自己读的那一层。
    attemptStage: 'generate',
    ...(outputRoot ? { outputRoot } : {}),
  };
  let result = null;
  let thrown = null;
  try {
    result = await runThroughBroker(store, {
      entry, projectId, taskId, revision, attemptId, worker,
      capability: 'generate', pack, request, evidenceDir, artifactRoot,
      fingerprintSpec, notApplicable, sourceDigest, candidateId, policyDigest,
      managed, closesTask, requiredOutputs,
      // 刻意不给 call：给了就是注入面，executor.mjs:128 会（正确地）拒它与 managed 并存。
    });
  } catch (error) {
    // 只收带具名码的拒绝（PolicyFailure／ManagedFailure／StoreFailure／PackFailure 都带 code）；
    // 没有码的异常是崩溃，原样抛出去——把一次崩溃折成"策略拒绝"就是在造一份看着有名字的假回执。
    if (typeof error?.code !== 'string' || !error.code) throw error;
    thrown = { code: error.code, kind: error?.name ?? 'Error', message: String(error?.message ?? error).split('\n')[0] };
  }
  // 执行面不靠本层自报：读库里 execution.surface 事件（durable 见证）与 timeline 里 call 那一段。
  const surfaces = store.db.prepare("SELECT payload_json FROM events WHERE attempt_id = ? AND kind = 'execution.surface' ORDER BY seq").all(attemptId)
    .map(row => JSON.parse(row.payload_json));
  const callSurfaces = (result?.timeline ?? []).filter(row => row.stage === 'call').map(row => ({ round: row.round, executionSurface: row.executionSurface ?? null, managedReceiptFile: row.managedReceiptFile ?? null, status: row.status ?? null }));
  const artifacts = store.db.prepare('SELECT artifact_id AS artifactId, logical_path AS logicalPath, digest, bytes, intent FROM artifact_refs WHERE attempt_id = ? ORDER BY rowid').all(attemptId);
  // "真起过子进程"只认盘上回执里的实测读数（managed-execution.mjs:284-321 的 outcome）：
  // launched／pid／真实退出状态。三种情形分开记，不折成同一个 false——没有回执（根本没投递到受管后端）、
  // 回执读不出来、回执里没有退出码，各自是不同的事，排查方向也不同。
  const managedReceipts = surfaces
    .filter(row => row?.receiptFile)
    .map(row => {
      let parsed = null;
      try { parsed = JSON.parse(fs.readFileSync(row.receiptFile, 'utf8')); } catch { parsed = null; }
      const outcome = parsed && typeof parsed.outcome === 'object' && parsed.outcome !== null ? parsed.outcome : null;
      return {
        receiptFile: row.receiptFile,
        readable: parsed !== null,
        launched: outcome ? outcome.launched === true : null,
        pid: outcome && outcome.pid !== undefined ? outcome.pid : null,
        exitStatus: outcome && outcome.status !== undefined ? outcome.status : null,
        kind: outcome ? outcome.kind ?? null : null,
      };
    });
  const spawned = managedReceipts.length > 0
    && managedReceipts.every(row => row.readable && row.launched === true && row.exitStatus !== null);
  // 回执是"受管后端签了字"的那一档证据，但它在**提交期被拒**时根本不会写（managed-execution.mjs:268 的输出面
  // 判定先于 :324 的落盘）。所以"进程真跑过、这次没被签字"与"根本没起进程"必须分开读，不许共用一个 false：
  // 执行器的私有流日志（executor.mjs:231 openStreamLog，每块 fsync）里有本次 attempt 的真实子进程输出字节，
  // 就是跑过的实证。它不参与 spawned 的判定，只作为独立的第二读数交出去。
  const streamLogs = fs.existsSync(evidenceDir)
    ? fs.readdirSync(evidenceDir)
      .filter(name => name.startsWith(`${attemptId}-e`) && (name.endsWith('.stdout.bin') || name.endsWith('.stderr.bin')))
      .map(name => ({ file: path.join(evidenceDir, name), bytes: fs.statSync(path.join(evidenceDir, name)).size }))
    : [];
  const spawnedTraces = streamLogs.some(row => row.bytes > 0);
  if (thrown) {
    return {
      ok: false, dispatched: true, spawned, spawnedTraces, streamLogs, status: 'BLOCKED', code: thrown.code, thrown: true, errorKind: thrown.kind,
      reason: `${thrown.code}：${thrown.message}`,
      // 执行器抛出时不会交回 timeline，所以这里是 null（＝拿不到），不是 []（＝交回了但没有 call 段）：
      // 两者折成同一个空数组，就会把"没跑到 call"说成"跑了但没记录"。逐轮的真实读数在 surfaces 里（带 round）。
      policyDigest, surfaces, callSurfaces: null, managedReceipts, artifacts, result: null,
    };
  }
  return {
    ok: result?.status === 'PASS', dispatched: true, spawned, spawnedTraces, streamLogs, thrown: false,
    status: result?.status ?? null, code: result?.code ?? null,
    reason: result?.reason ?? result?.message ?? null,
    policyDigest, surfaces, callSurfaces, managedReceipts, artifacts, result,
  };
}

// ── b11：宿主的受管能力装配／记忆视图收尾／单步受管 generate 的宿主闭环 ─────────────────────
// 授权只从**已核过的策略正文**来：executableId 是正文里登记过的执行体，资格是宿主自己跑真探针拿的。
// 请求正文一个字段都不参与授权；装配不齐就具名拒，绝不回落注入路径把结果说成受管。
export const MANAGED_ASSEMBLY_INCOMPLETE = 'MANAGED_CAPABILITY_ASSEMBLY_INCOMPLETE';
export const MANAGED_LANE_UNSUPPORTED = 'MANAGED_LANE_PROBE_UNSUPPORTED';
export const MANAGED_HOST_INPUT_INCOMPLETE = 'MANAGED_HOST_INPUT_INCOMPLETE';
export const MANAGED_INPUT_IDENTITY_MISMATCH = 'MANAGED_INPUT_IDENTITY_MISMATCH';
export const MANAGED_WRITE_ROOT_NOT_EXCLUSIVE = 'MANAGED_WRITE_ROOT_NOT_EXCLUSIVE';
export const MANAGED_WRITE_ROOT_NOT_ATTEMPT_SCOPED = 'MANAGED_WRITE_ROOT_NOT_ATTEMPT_SCOPED';
export const MANAGED_MEMORY_CLOSEOUT_FAILED = 'MANAGED_MEMORY_CLOSEOUT_FAILED';

// 每次 attempt 必须**独占**写根。理由不是洁癖，是两条实测事实：
//   ① 受管后端在提交期扫描的是 policy.writeRoots 的**全部**内容（managed-execution.mjs:255-268 的 after 列表，
//      不是"本次新增"），所以旧运行留下的记忆视图链接会让本次在跑完之前就被判 OUTPUT_UNVERIFIABLE；
//   ② 那道判定发生在子进程跑完之后，失败点离原因很远——看起来像"这次生成坏了"，其实是"根不干净"。
// 所以复用旧写根要在**任何副作用之前**具名拒（探针都还没起、库里一个字都没写），不删历史视图、不放宽 Core 规则。
export function assertExclusiveWriteRoots({ policy = null, attemptId = null } = {}) {
  const roots = Array.isArray(policy?.writeRoots) ? policy.writeRoots : [];
  if (!roots.length || !attemptId) return { ok: false, code: MANAGED_WRITE_ROOT_NOT_ATTEMPT_SCOPED, problems: ['缺写根或attempt身份'] };
  const problems = [];
  for (const root of roots) {
    if (typeof root !== 'string' || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) { problems.push('写根必须是已存在的目录'); continue; }
    const real = fs.realpathSync(root);
    if (real !== path.resolve(root) || !real.split(path.sep).includes(attemptId)) { problems.push(`写根未按真实路径绑定本次attempt：${root}`); continue; }
    for (const entry of fs.readdirSync(real, { recursive: true, withFileTypes: true })) {
      if (!entry.isDirectory()) problems.push(`写根已有文件或链接，属于旧/已使用根：${path.join(entry.parentPath ?? entry.path, entry.name)}`);
    }
  }
  return { ok: !problems.length, code: problems.length ? MANAGED_WRITE_ROOT_NOT_EXCLUSIVE : null, problems, reason: problems.join('；'), roots };
}

export async function assembleManagedCapability({ policy = null, capability = 'generate', lane = 'node', probeRoot = null, timeoutMs = 90000 } = {}) {
  const missing = [];
  if (!policy || typeof policy !== 'object' || !Array.isArray(policy.executables)) {
    missing.push('policy（resolveEffectivePolicy 出来的完整正文、含 executables；只有 digest 不算——digest 是登记值，说不出登记了哪个执行体）');
  }
  if (!probeRoot) missing.push('probeRoot（探针要有自己的落点，且必须落在策略声明的写根内）');
  if (!MANAGED_LANES.includes(lane)) missing.push(`lane 只能是 ${MANAGED_LANES.join('／')}（收到 ${JSON.stringify(lane ?? null)}）`);
  if (missing.length) return { ok: false, code: MANAGED_ASSEMBLY_INCOMPLETE, missing, policy: null, executableId: null, lane, runProbe: null, probe: null };
  // 执行体身份不猜：显式标了本阶段的优先；否则只接受"未标阶段且恰好一个"这种无歧义情形。
  const marked = policy.executables.filter(item => item?.stage === capability);
  const candidates = marked.length ? marked : policy.executables.filter(item => item?.stage === undefined || item?.stage === null);
  if (candidates.length !== 1) {
    return {
      ok: false, code: MANAGED_ASSEMBLY_INCOMPLETE, policy: null, executableId: null, lane, runProbe: null, probe: null,
      missing: [`executableId 无从确定：策略里标了 stage='${capability}' 的执行体 ${marked.length} 个、未标阶段的 ${policy.executables.length - marked.length} 个，可判定候选 ${candidates.length} 个（必须恰好 1 个）——不猜，也不拿第一个顶替`],
    };
  }
  const executableId = candidates[0].id;
  const probe = await probeLane({ lane, policy, executableId, probeRoot, writeRoots: policy.writeRoots ?? [], timeoutMs });
  if (probe?.supported !== true) {
    return {
      ok: false, code: MANAGED_LANE_UNSUPPORTED, policy, executableId, lane, runProbe: null, probe: probe ?? null,
      missing: [], reason: probe?.reason ?? '探针没有给出 supported:true：没有正反例证据就不投递进程',
    };
  }
  return { ok: true, code: null, missing: [], policy, executableId, lane, probe, profileDigest: probe.profileDigest ?? null, runProbe: () => Promise.resolve(probe) };
}

// 宿主收尾：受管阶段只派生了普通文件（YONDESIGN_MEMORY_VIEWS=deferred），运行时链接按**原规则**在这里发布。
// 它跑在受管进程结束之后；物理目录仍在本attempt私有写根内，该写根不可再用于新投递。历史视图一份不删。
export async function closeOutMemoryViews({ project, domainContext = null }) {
  if (!project || !fs.existsSync(project)) {
    return { ok: false, published: false, reason: `记忆收尾拿不到真实 project 目录：${JSON.stringify(project ?? null)}`, generation: null, links: [] };
  }
  let built = null;
  try { built = await buildMemory(project); }   // 默认 publishViews:true ＝ 原有规则
  catch (error) {
    // 收尾失败要能被上层分开报（partial），所以在这里收成具名读数；原始错误原文保留，不改写、不吞掉。
    return { ok: false, published: false, generation: null, links: [], errorKind: error?.name ?? 'Error', reason: `记忆收尾按原规则发布视图时失败：${String(error?.message ?? error).split('\n')[0]}` };
  }
  if (built?.published !== true) {
    return { ok: false, published: false, generation: built?.generation ?? null, links: [], reason: `记忆收尾跑完了但没有发布视图（published=${JSON.stringify(built?.published ?? null)}）：不把"派生了代次"说成"发布了视图"` };
  }
  let domainReceipt = null;
  if (domainContext) {
    try {
      const { store, ...identity } = domainContext;
      domainReceipt = recordDomainReference(store, captureDomainReference({ project, built, ...identity }));
    } catch (error) {
      return { ok: false, published: true, generation: built.generation, links: [], reason: error.message, errorKind: error.code ?? error.name };
    }
  }
  const memory = path.join(project, 'memory');
  const links = fs.existsSync(memory)
    ? fs.readdirSync(memory, { withFileTypes: true }).filter(entry => entry.isSymbolicLink())
      .map(entry => ({ name: entry.name, target: fs.readlinkSync(path.join(memory, entry.name)) }))
    : [];
  return { ok: true, published: true, generation: built?.generation ?? null, directory: built?.directory ?? null, links, domainReceipt };
}

// 单步受管 generate 的宿主闭环：登记真实输入身份 → 任务侧显式开始 → 事务外探就绪 → 受管投递 → 记忆收尾。
// 输入身份按库里 TaskSpec 已登记的 sourceRef／rawSha256 逐条核，不符就具名拒（不去掉 inputs 绕 claim-readiness）。
export async function runManagedGenerateFromHost({
  store, projectId, taskId, revision, attemptId, worker, pack, packsRoot = null, policy, lane = 'node',
  request, inputFiles = null, out, evidenceDir, artifactRoot, outputRoot = null, candidateId = null,
  fingerprintSpec = {}, notApplicable = null, sourceDigest = null, env = null, probeRoot = null,
  probeTimeoutMs = 90000, requiredOutputs = null, protectedRoots = [], inputSnapshotDigests = null, closesTask = false,
  // 宿主可信装配直供项：给了 executableId＋（runProbe 或 qualification）就用宿主那一份，不再由本层现场装配。
  // 三者都只能来自宿主绑定的可信配置，绝不从请求正文取（请求正文自造授权＝本层要防的那件事）。
  executableId = null, runProbe = null, qualification = null,
}) {
  const missing = [];
  for (const [value, name] of [[store?.db ? store : null, 'store'], [projectId, 'projectId'], [taskId, 'taskId'],
    [Number.isInteger(revision) ? revision : null, 'revision'], [attemptId, 'attemptId'], [worker, 'worker'],
    [pack, 'pack'], [request, 'request'], [out, 'out'], [evidenceDir, 'evidenceDir'], [artifactRoot, 'artifactRoot']]) {
    if (value === null || value === undefined || value === '') missing.push(name);
  }
  if (missing.length) return { ok: false, stage: 'host-input', code: MANAGED_HOST_INPUT_INCOMPLETE, missing, reason: `宿主闭环缺 ${missing.join('／')}：缺就具名拒，不造占位身份` };
  // 写根独占是**第一个**判据：探针会往 probeRoot 写 .sb、装配之后就会登记上游产物，都已经是副作用了。
  const exclusivity = assertExclusiveWriteRoots({ policy, attemptId });
  if (!exclusivity.ok) {
    return { ok: false, stage: 'write-root', code: exclusivity.code, missing: [], problems: exclusivity.problems,
      reason: exclusivity.reason ?? exclusivity.problems.join('；'), sideEffects: 'none（探针未起、库里零写入）' };
  }
  // 所有输出位置必须属于声明的本次私有根；旧根拒绝在探针/数据库写入之前完成。
  const inside = file => typeof file === 'string' && policy.writeRoots.some(root => { const rel = path.relative(root, path.resolve(file)); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); });
  if ([out, evidenceDir, artifactRoot, outputRoot, probeRoot].filter(Boolean).some(file => !inside(file))
    || path.resolve(request?.context?.outputDirectory ?? '') !== path.resolve(out)) {
    return { ok: false, stage: 'write-root', code: MANAGED_WRITE_ROOT_NOT_ATTEMPT_SCOPED, reason: '输出/请求目录未绑定本次策略写根', sideEffects: 'none' };
  }
  // 持久排他占用：跨进程重复投递也只能有一个拿到新鲜根，不删除旧占用重跑。
  try {
    for (const root of policy.writeRoots) fs.writeFileSync(path.join(root, '.managed-attempt-owner.json'), JSON.stringify({ projectId, taskId, revision, attemptId }), { flag: 'wx' });
  } catch (error) {
    return { ok: false, stage: 'write-root', code: MANAGED_WRITE_ROOT_NOT_EXCLUSIVE, reason: String(error.message), sideEffects: 'root reservation may exist; no probe or execution issued' };
  }
  const assembly = (executableId && (runProbe || qualification))
    ? { ok: true, code: null, missing: [], policy, executableId, lane, runProbe: runProbe ?? null, qualification: qualification ?? null,
        profileDigest: qualification?.stored?.record?.profileDigest ?? null, source: 'host-assembly' }
    : await assembleManagedCapability({ policy, capability: 'generate', lane, probeRoot: probeRoot ?? path.join(out, 'managed-probe'), timeoutMs: probeTimeoutMs });
  if (!assembly.ok) return { ok: false, stage: 'assembly', code: assembly.code, missing: assembly.missing, reason: assembly.reason ?? `受管装配不齐：${assembly.missing.join('／')}`, assembly };

  // ① 真实输入身份：按 TaskSpec 登记的 sourceRef 逐条把真字节登记成上游 COMMITTED 产物，摘要必须与登记一致。
  const specRow = store.db.prepare('SELECT task_spec_json FROM revisions WHERE project_id = ? AND task_id = ? AND revision = ?').get(projectId, taskId, revision);
  const declaredInputs = specRow ? (JSON.parse(specRow.task_spec_json).inputs ?? []) : [];
  const supplied = new Map((Array.isArray(inputFiles) ? inputFiles : []).map(row => [String(row.sourceRef), row.file]));
  const identityProblems = [];
  for (const input of declaredInputs) {
    const file = supplied.get(String(input.sourceRef));
    if (!file) { identityProblems.push(`${input.inputId}：声明的 sourceRef ${JSON.stringify(input.sourceRef)} 没有对应的真实文件（不许用别的路径顶替，也不许把这条输入删掉绕栅栏）`); continue; }
    const bytes = fs.readFileSync(file);
    const observed = shaOf(bytes);
    if (input.rawSha256 && observed !== input.rawSha256) identityProblems.push(`${input.inputId}：字节摘要 ${observed.slice(0, 16)}… 与 TaskSpec 登记的 ${String(input.rawSha256).slice(0, 16)}… 不符`);
  }
  if (!declaredInputs.length) identityProblems.push('TaskSpec 没有登记任何 inputs：没有可核的输入身份，不按"应该没有依赖"往下走');
  if (identityProblems.length) return { ok: false, stage: 'input-identity', code: MANAGED_INPUT_IDENTITY_MISMATCH, missing: [], reason: identityProblems.join('；'), identityProblems, assembly };

  const upstreamAttemptId = `upstream-${attemptId}`;
  if (!attemptRow(store, upstreamAttemptId)) {
    openAttempt(store, { projectId, taskId, revision, runId: `run-${upstreamAttemptId}`, attemptId: upstreamAttemptId, stage: 'upstream' });
    const upstreamRoot = attemptOutputRoot(store, { attemptId: upstreamAttemptId, artifactRoot: path.join(artifactRoot, 'upstream-inputs') }).outputRoot;
    const seq = insertEvent(store, { attemptId: upstreamAttemptId, projectId, taskId, revision, kind: 'prior.transition', payload: { note: '宿主登记本档真实输入身份' } });
    const ids = [];
    for (const input of declaredInputs) {
      const prepared = prepareArtifact(store, { attemptId: upstreamAttemptId, root: upstreamRoot, logicalPath: String(input.sourceRef), content: fs.readFileSync(supplied.get(String(input.sourceRef))) });
      publishArtifact(store, { artifactId: prepared.artifactId });
      ids.push(prepared.artifactId);
    }
    commitArtifacts(store, { attemptId: upstreamAttemptId, artifactIds: ids, seq, projectId, taskId, revision });
  }

  // ② 任务侧显式开始：执行器的完成前置要求任务已在 RUNNING（executor.mjs:296-298），一次执行不替任务越过"开始"。
  const taskState = store.db.prepare('SELECT state FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId)?.state ?? null;
  if (taskState !== 'RUNNING') {
    commitTransition(store, { projectId, taskId, revision, attemptId, expectedRevision: revision, owner: null, expectedEpoch: null,
      taskTransition: { to: 'RUNNING' }, eventType: 'task.started', eventPayload: { note: '受管 generate 之前，宿主显式开始任务' } });
  }

  // ③ 就绪事实必须在认领之前于事务外探出来（一次探测只交一代写权）。
  const readiness = probeClaimReadiness(store, { scope: { projectId, taskId, revision }, attemptId, capability: 'generate', pack, packsRoot });
  if (readiness?.verdict && readiness.verdict !== 'READY' && readiness.verdict !== 'NOT_ENFORCED') {
    return { ok: false, stage: 'claim-readiness', code: readiness.code ?? 'FENCE_CLAIM_NOT_READY', missing: readiness.missing ?? [], blocked: readiness.blocked ?? [],
      reason: `就绪探测没有给出 READY：${readiness.verdict}（${JSON.stringify(readiness.checks ?? null).slice(0, 400)}）`, readiness, assembly };
  }

  // ④ 受管投递（既有那一条：executor 默认 callCapabilityAsync→runManaged，一个 call 都不注入）。
  const dispatched = await runManagedGenerate({
    store, projectId, taskId, revision, attemptId, worker, pack, request,
    policy: assembly.policy, executableId: assembly.executableId, lane: assembly.lane, runProbe: assembly.runProbe, qualification: assembly.qualification ?? null,
    evidenceDir, artifactRoot, sourceDigest, candidateId, fingerprintSpec, notApplicable, requiredOutputs,
    protectedRoots, inputSnapshotDigests, outputRoot, closesTask, env,
  });

  // ⑤ 记忆视图收尾：受管写根里没建链接，这里按原规则发布（成功与失败都要留普通文件证据，失败不发布）。
  const projectDirectory = path.join(out, 'project');
  const reportedProject = dispatched.result?.evidence?.data?.project;
  const projectBound = reportedProject && path.resolve(reportedProject) === path.resolve(projectDirectory);
  const memoryCloseout = !dispatched.ok
    ? { ok: false, published: false, generation: null, links: [], reason: `本步没有 PASS（${dispatched.code ?? dispatched.status}）：失败只保留原始失败记录，不发布记忆视图` }
    : !projectBound
      ? { ok: false, published: false, generation: null, links: [], reason: '生成回执的project未绑定本次out/project：宿主不按能力返回的任意路径发布记忆' }
      : await closeOutMemoryViews({ project: projectDirectory, domainContext: { store, projectId, taskId, revision, attemptId } });
  const assemblyReading = { ok: true, source: assembly.source ?? 'assembled-here', executableId: assembly.executableId, lane: assembly.lane, profileDigest: assembly.profileDigest ?? null };
  if (!dispatched.ok) {
    return { ...dispatched, stage: dispatched.stage ?? 'dispatch', assembly: assemblyReading, readiness: readiness?.verdict ?? null, memoryCloseout, projectDirectory, generateOk: false, completion: 'not-delivered' };
  }
  // 生成＋登记已成功，但宿主收尾没完成：绝不整体报 ok:true（那是把"没做完"说成"做完了"），
  // 也绝不把已登记的产物抹成 0（那是把"做成了但收尾失败"说成"什么都没做成"）。两个事实各占一个字段。
  if (!memoryCloseout.ok) {
    return { ...dispatched, ok: false, generateOk: true, stage: 'partial', completion: 'generate-delivered-memory-closeout-failed',
      code: MANAGED_MEMORY_CLOSEOUT_FAILED,
      reason: `generate 已成功交付并登记 ${dispatched.artifacts.length} 份 COMMITTED 产物，但宿主记忆收尾未完成：${memoryCloseout.reason ?? '未知原因'}（已登记产物与原始失败记录都保留，不回滚也不改判为成功）`,
      closeoutError: { reason: memoryCloseout.reason ?? null, errorKind: memoryCloseout.errorKind ?? null },
      assembly: assemblyReading, readiness: readiness?.verdict ?? null, memoryCloseout, projectDirectory };
  }
  return { ...dispatched, ok: true, generateOk: true, stage: 'delivered', completion: 'delivered-and-closed-out',
    assembly: assemblyReading, readiness: readiness?.verdict ?? null, memoryCloseout, projectDirectory };
}
