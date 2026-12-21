// 5.3 执行指纹与复用判定，5.5 的心跳／认领接线，5.6 的重试预算与"外部效果未确认"对账。
// 复用只认"身份完整一致的那一次已完成结果"：旧回执、源码变化、错候选都必须失效而不是静默套用。
//
// ROOT G5 早审 G5-E04／E05／E06／E07／E09 纠偏：
// · 一次认领贯穿整条链（worker 的认领＝执行器用的那一代），不在 broker 底下再 claim 一次改代次；
// · 未确认的外部效果一律先对账：探针必须是 async、必须给出 applied／absent／unknown 三种明确含义，
//   unknown 不产生新的调用、新的幂等键或新的一轮；重做额度读库里的持久 redo_count，不从轮次标签反推；
// · 分块到达即落盘（原始字节追加进本次私有日志）并立刻成事件，结束时用同一份链核完整摘要；
// · 指纹字段缺值必须显式登记"不适用"，复用还要重算当前源码／Pack 摘要并逐字节验产物是否存在。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { callCapabilityAsync } from '../runner.mjs';
import { policyDigestOf } from '../policy/resolve.mjs';
import { StoreFailure, STORE, TASK_STATES, attemptRow, commitTransition, currentRevisionOf, effectBudget, admitCommand, settleCommand, readCommand } from './store.mjs';

// D04 里只有 RUNNING 的出边含 COMPLETED：一次执行只能把已经"开始"的任务交成闭环，不替任务侧越级。
const TASK_STATES_ALLOW_COMPLETION = Object.freeze(['RUNNING']);
if (TASK_STATES_ALLOW_COMPLETION.some(state => !TASK_STATES.includes(state))) throw new Error('执行器的前置状态不在 D04 集合里：状态集合变了要在这里同步');
import { commitFenced, claimAttempt, releaseAttempt, heartbeat, privateEpochRoot } from './coordinator.mjs';
import { probeClaimReadiness } from './claim-readiness.mjs';
import { emit } from './events.mjs';
import { prepareArtifact, publishArtifact, commitArtifacts, attemptOutputRoot } from './artifact-store.mjs';

export const EXEC = Object.freeze({
  NO_ATTEMPT: 'EXEC_NO_ATTEMPT',
  REUSE_STALE: 'EXEC_REUSE_STALE',
  SOURCE_DRIFT: 'EXEC_SOURCE_DRIFT',
  POLICY_REQUIRED: 'EXEC_POLICY_REQUIRED',
  EFFECT_UNCONFIRMED: 'EXEC_EFFECT_UNCONFIRMED',
  EFFECT_UNKNOWN: 'EXEC_EFFECT_UNKNOWN',
  BUDGET_EXHAUSTED: 'EXEC_BUDGET_EXHAUSTED',
  IDENTITY_INCOMPLETE: 'EXEC_IDENTITY_INCOMPLETE',
  CLAIM_MISMATCH: 'EXEC_CLAIM_MISMATCH',
  PARTIAL_STREAM: 'EXEC_PARTIAL_STREAM',
  REUSE_VERIFICATION_MISSING: 'EXEC_REUSE_VERIFICATION_MISSING',
});

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
// 重做额度的模块级上限：调用方能把它收紧（maxRounds 取小），但不能靠调大它或换新 epoch／新键重新领一份。
export const MAX_EFFECT_REDOS = 3;
const TRANSIENT_CODES = new Set(['TIMEOUT', 'PROCESS_FAILED', 'NO_EXIT_CODE', 'STORE_BUSY']);
const BLOCKING_CODES = new Set(['SOURCE_UNVERIFIED', 'SCHEMA_INVALID', 'ENVELOPE_MISMATCH', 'PATH_ESCAPE', 'SYMLINK_REJECTED', 'PROGRAM_NOT_DECLARED', 'PACK_MISSING', 'AUTHORIZATION_REQUIRED', 'GRANT_REVOKED', 'GRANT_EXPIRED', 'GRANT_SCOPE_MISMATCH', 'IDENTITY_MISMATCH', 'ROUTE_REVISION_CONFLICT', 'STORE_UNSUPPORTED', 'STORE_REVISION_CONFLICT', 'STORE_IDEMPOTENCY_CONFLICT', 'FENCE_STALE_EPOCH', 'POLICY_DENIED']);

export function retryClassFor(code) {
  if (TRANSIENT_CODES.has(code)) return { retryable: true, reason: `瞬时故障（${code}）：可在同一次持有里再试一轮` };
  if (BLOCKING_CODES.has(code)) return { retryable: false, reason: `${code} 是阻断类结论，重试不会改变它` };
  return { retryable: false, reason: `${code} 未登记为可重试类别：默认保持阻断，不猜它是瞬时故障` };
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

export const FINGERPRINT_FIELDS = Object.freeze(['projectId', 'taskId', 'revision', 'routeTaskId', 'packId', 'packVersion', 'packContentDigest', 'adapterId', 'engineId', 'capability', 'mode', 'policyDigest', 'checkerId', 'browserProfile', 'taskSpecDigest', 'contextManifestDigest', 'upstreamDigests', 'sourceDigest', 'candidateId']);

// 缺字段直接拒；null／空数组只能以"显式登记的不适用"进来，并留进指纹正文，
// 否则默认值会把两次不同的执行折成同一个指纹（ROOT 点名的 null defaults）。
export function executionFingerprint(spec, { notApplicable = [] } = {}) {
  const missing = FINGERPRINT_FIELDS.filter(key => spec[key] === undefined);
  if (missing.length) throw new StoreFailure(EXEC.IDENTITY_INCOMPLETE, `执行指纹缺字段：${missing.join('，')}——身份不全就不许参与复用判定`, { missing });
  const undeclaredNulls = FINGERPRINT_FIELDS.filter(key => (spec[key] === null || (Array.isArray(spec[key]) && spec[key].length === 0)) && !notApplicable.includes(key));
  if (undeclaredNulls.length) throw new StoreFailure(EXEC.IDENTITY_INCOMPLETE, `执行指纹里的 ${undeclaredNulls.join('，')} 是空值但没有登记为"不适用"：不接受 null 默认值冒充身份`, { undeclaredNulls, notApplicable });
  return sha256(canonicalJson({ schema: 'yondesign.execution-fingerprint/v2', notApplicable: [...notApplicable].sort(), ...Object.fromEntries(FINGERPRINT_FIELDS.map(key => [key, spec[key]])) }));
}

// 复用的核验不是"读旧登记里的摘要"：当前源码摘要、Pack 内容摘要都要重算，产物要逐字节存在且摘要相符。
export function decideReuse(store, { projectId, taskId, revision, fingerprint, sourceDigest, candidateId, revalidate = null, verifyArtifacts = false }) {
  const rows = store.db.prepare(`SELECT attempt_id, revision, state, accepted_seq FROM stage_attempts
    WHERE task_id = ? AND project_id = ? AND revision = ? AND state = 'SUCCEEDED' ORDER BY started_at`).all(taskId, projectId, revision);
  if (!rows.length) return { reused: false, reason: '这一档没有已完成的可比结果' };
  const considered = rows.map(row => {
    const decided = store.db.prepare("SELECT payload_json FROM events WHERE attempt_id = ? AND kind = 'reuse.decided' ORDER BY seq").get(row.attemptId ?? row.attempt_id);
    const artifacts = store.db.prepare("SELECT artifact_id, root_path, logical_path, digest, bytes, intent, committed_seq FROM artifact_refs WHERE attempt_id = ? ORDER BY committed_seq").all(row.attempt_id);
    const payload = decided ? JSON.parse(decided.payload_json) : null;
    return { attemptId: row.attempt_id, payload, artifacts, fingerprintMatched: payload?.fingerprint === fingerprint, sourceMatched: payload?.sourceDigest === sourceDigest, candidateMatched: payload?.candidateId === candidateId };
  });
  const exact = considered.find(item => item.fingerprintMatched && item.sourceMatched && item.candidateMatched);
  if (!exact) {
    const sourceChanged = considered.find(item => item.payload && item.payload.candidateId === candidateId && String(item.payload.sourceDigest) !== String(sourceDigest));
    const candidateChanged = considered.find(item => item.payload && String(item.payload.candidateId) !== String(candidateId));
    return {
      reused: false,
      reason: sourceChanged
        ? `源码摘要已变（登记 ${String(sourceChanged.payload.sourceDigest).slice(0, 12)} ≠ 现算 ${String(sourceDigest).slice(0, 12)}），执行指纹随之不同：失效不复用`
        : candidateChanged ? `候选身份不同（登记 ${candidateChanged.payload.candidateId} ≠ 现算 ${candidateId}）：不复用` : '没有指纹完全一致的已完成结果（旧回执／错修订／其他身份维度不同都不算）',
      considered: considered.map(item => ({ attemptId: item.attemptId, fingerprintMatched: item.fingerprintMatched, sourceMatched: item.sourceMatched, candidateMatched: item.candidateMatched, storedFingerprint: item.payload ? String(item.payload.fingerprint).slice(0, 12) : null, storedSource: item.payload ? String(item.payload.sourceDigest).slice(0, 12) : null, storedCandidate: item.payload?.candidateId ?? null })),
      computed: { fingerprint: String(fingerprint).slice(0, 12), sourceDigest: String(sourceDigest).slice(0, 12), candidateId },
    };
  }
  if (!revalidate) {
    return { reused: false, reason: '没有当前源码／Pack 的重算探针：只凭旧登记里的摘要不能宣布复用成立', considered: [exact.attemptId], code: EXEC.REUSE_VERIFICATION_MISSING };
  }
  const current = revalidate({ projectId, taskId, revision, attemptId: exact.attemptId, stored: exact.payload });
  const drifted = [];
  if (current?.sourceDigest && String(current.sourceDigest) !== String(sourceDigest)) drifted.push(`源码摘要现算 ${String(current.sourceDigest).slice(0, 12)} ≠ 声明 ${String(sourceDigest).slice(0, 12)}`);
  if (current?.packContentDigest && String(current.packContentDigest) !== String(exact.payload?.packContentDigest ?? current.packContentDigest)) drifted.push('Pack 内容摘要与登记不一致');
  if (drifted.length) return { reused: false, reason: `当前身份已变：${drifted.join('；')}`, considered: [exact.attemptId], code: EXEC.SOURCE_DRIFT };
  const uncommitted = exact.artifacts.filter(item => item.intent !== 'COMMITTED' || !item.digest);
  if (uncommitted.length) return { reused: false, reason: `旧结果里有 ${uncommitted.length} 个未完成登记的产物，不能作为复用来源`, considered: [exact.attemptId] };
  const byteCheck = exact.artifacts.map(item => {
    const absolute = path.resolve(item.root_path, item.logical_path);
    if (!fs.existsSync(absolute)) return { logicalPath: item.logical_path, ok: false, reason: '盘上不存在' };
    const bytes = fs.readFileSync(absolute);
    return sha256(bytes) === item.digest && bytes.length === item.bytes ? { logicalPath: item.logical_path, ok: true } : { logicalPath: item.logical_path, ok: false, reason: `字节不符（登记 ${String(item.digest).slice(0, 12)}…／${item.bytes} B）` };
  });
  const broken = byteCheck.filter(item => !item.ok);
  if (broken.length) return { reused: false, reason: `复用要的输出里有 ${broken.length} 个当前字节不可核（${broken.map(item => `${item.logicalPath}：${item.reason}`).join('、')}）`, considered: [exact.attemptId], code: EXEC.REUSE_STALE };
  return { reused: true, fromAttemptId: exact.attemptId, artifacts: exact.artifacts, verifiedBytes: byteCheck, reason: '身份、源码摘要与候选三者完全一致，且产物字节当前可核' };
}

// 一次受控执行：认领→命令收据（幂等预留）→异步调用（分块进度事件）→落定收据→产物 PREPARED/COMMITTED→带代次提交→结束写权。
// 崩溃在预留与落定之间时，收据停在 PENDING/UNCONFIRMED：下一轮先探实际效果，不盲目重做。
export async function executeAttempt(store, {
  projectId, taskId, revision, routeTaskId = null, attemptId, worker, capability, pack, request, evidenceDir, artifactRoot,
  fingerprintSpec = {}, notApplicable = [], sourceDigest, candidateId, policyDigest, checkerId = null, browserProfile = null, mode = 'standard',
  call = callCapabilityAsync, maxRounds = 2, probeEffect = null, onEvent = null, cancel = null, heartbeatIntervalMs = null,
  claim = null, revalidateSource = null, requiredOutputs = null, managed = null, closesTask = true, packsRoot = null,
} = {}) {
  if (!store?.db) throw new StoreFailure(EXEC.NO_ATTEMPT, 'executeAttempt 需要已打开的 RunStore：绕开 RunStore 的执行这一档不接受');
  if (!policyDigest) throw new StoreFailure(EXEC.POLICY_REQUIRED, '没有 policyDigest 就不执行：策略缺失时受影响动作是 BLOCKED，不是裸跑');
  // 默认执行通道就是受管通道：没给 managed 又不注入 call，就是"拿一个摘要当策略"，在这里具名拒。
  // 注入 call 是执行器状态机的测试面，那一行永远不算受管投递（下面的 executionSurface 把这件事写进事件与收据）。
  const injectedCall = call !== callCapabilityAsync;
  if (injectedCall && managed) {
    throw new StoreFailure(EXEC.POLICY_REQUIRED, '注入的 call 与受管通道不能同时给：假调用会把自己的返回当成 runManaged 的投递结果签字。要么用默认通道＋managed，要么让这一行明确标成 injected-call');
  }
  if (!injectedCall && !managed) {
    throw new StoreFailure(EXEC.POLICY_REQUIRED, `默认执行通道要的是有效策略正文（resolveEffectivePolicy 那份，含 executables／写根／登记执行体），不是 policyDigest ${String(policyDigest).slice(0, 12)}…：摘要只是登记值，拿它当策略等于裸跑。要测执行器状态机请显式注入 call，那一行会标成 injected-call`);
  }
  const attempt = attemptRow(store, attemptId);
  if (!attempt) throw new StoreFailure(EXEC.NO_ATTEMPT, `attempt ${attemptId} 不在库里：执行不能凭空开始`);
  if (attempt.project_id !== projectId || attempt.task_id !== taskId || attempt.revision !== revision) {
    throw new StoreFailure(STORE.PRECONDITION, `执行声明的主体 ${projectId}/${taskId}@${revision} 与库里 attempt 的 ${attempt.project_id}/${attempt.task_id}@${attempt.revision} 不一致`);
  }
  // C01：调度登记的 policyDigest 必须就是这一次真要装载的策略正文摘要——复用指纹、命令收据、事件与矩阵之后共用这一个真值。
  // 以前只核"非空"，于是同一个 PASS 里并存两套身份：指纹按调用方给的占位串算，受管回执按正文重算，
  // 而复用判定是在两者都没核过的中间态上做的决定。主体（task/revision/stage/输入快照）同样在这一步之前核。
  const subjectInputDigests = managed?.inputSnapshotDigests ?? [sourceDigest];
  if (managed) {
    if (!managed.policy || !Array.isArray(managed.policy.executables)) {
      throw new StoreFailure(EXEC.POLICY_REQUIRED, `managed 里要带 resolveEffectivePolicy 出来的策略正文（含 executables）：收到 ${JSON.stringify(Object.keys(managed ?? {}))}——只有摘要或只有 id 的占位对象在这里不算策略`, { managedKeys: Object.keys(managed ?? {}) });
    }
    const realDigest = policyDigestOf(managed.policy);
    if (String(policyDigest) !== realDigest) {
      throw new StoreFailure(EXEC.POLICY_REQUIRED, `调度登记的 policyDigest=${String(policyDigest)} 与本次要装载的策略正文摘要 ${realDigest} 不同：一套执行不能同时有两个策略身份，复用判定与回执必须落在同一个真值上`, { scheduled: String(policyDigest), actual: realDigest });
    }
    const subjectMismatch = [];
    for (const [field, column] of [['taskId', 'task_id'], ['revision', 'revision'], ['stage', 'stage']]) {
      if (JSON.stringify(managed.policy[field]) !== JSON.stringify(attempt[column])) subjectMismatch.push(`${field}：策略 ${JSON.stringify(managed.policy[field])}／库里 attempt ${JSON.stringify(attempt[column])}`);
    }
    if (JSON.stringify(managed.policy.inputSnapshotDigests) !== JSON.stringify(subjectInputDigests)) {
      subjectMismatch.push(`inputSnapshotDigests：策略 ${JSON.stringify(managed.policy.inputSnapshotDigests)}／本次主体 ${JSON.stringify(subjectInputDigests)}`);
    }
    if (subjectMismatch.length) {
      throw new StoreFailure(EXEC.POLICY_REQUIRED, `受管策略钉的主体与库里这次 attempt 不一致：${subjectMismatch.join('；')}：换一格执行就重新解析策略，不拿别的主体那一份策略复用或投递`, { attempt: { projectId: attempt.project_id, taskId: attempt.task_id, revision: attempt.revision, stage: attempt.stage } });
    }
  }
  const fingerprint = executionFingerprint({
    ...fingerprintSpec, projectId, taskId, revision, routeTaskId, packId: pack.manifest.id, packVersion: pack.manifest.version,
    packContentDigest: fingerprintSpec.packContentDigest ?? pack.contentDigest ?? null,
    capability, mode, policyDigest, checkerId, browserProfile, sourceDigest, candidateId,
    engineId: fingerprintSpec.engineId ?? null, adapterId: fingerprintSpec.adapterId ?? null,
    taskSpecDigest: fingerprintSpec.taskSpecDigest ?? null, contextManifestDigest: fingerprintSpec.contextManifestDigest ?? null,
    upstreamDigests: fingerprintSpec.upstreamDigests ?? [],
  }, { notApplicable });
  const reuse = decideReuse(store, { projectId, taskId, revision, fingerprint, sourceDigest, candidateId, revalidate: revalidateSource, verifyArtifacts: true });
  const timeline = [{ stage: 'reuse', reused: reuse.reused, reason: reuse.reason, fromAttemptId: reuse.fromAttemptId ?? null, computed: { fingerprint: String(fingerprint).slice(0, 12), sourceDigest: String(sourceDigest).slice(0, 12), candidateId }, considered: reuse.considered ?? [] }];
  if (reuse.reused) {
    emit(store, { attemptId, kind: 'reuse.decided', payload: { fingerprint, sourceDigest, candidateId, packContentDigest: pack.contentDigest ?? null, decision: 'REUSED', fromAttemptId: reuse.fromAttemptId, verifiedBytes: reuse.verifiedBytes } });
    return { status: 'REUSED', fingerprint, reuse, timeline };
  }
  const requestText = JSON.stringify(request);
  let lastOutcome = null;
  let held = null;
  for (let round = 1; round <= maxRounds; round += 1) {
    // 一次认领贯穿整条链：worker 已经认领过时执行器只核不再抢；自己认领时也只在这一处递增代次。
    // 当前修订每轮重新读一次：拿循环外那份旧值提交，等于允许旧修订配新写权。
    const currentRevision = currentRevisionOf(store, { projectId, taskId });
    held = resolveClaim(store, { claim, attemptId, worker, projectId, taskId, revision, currentRevision, artifactRoot, round, previousEpoch: held?.epoch ?? null, pack, packsRoot, capability });
    // 幂等键只到"这次持有"这一格（attempt＋capability＋代次），不含轮次标签：
    // 重试因此天然回到同一张收据（先对账再重做），而不是每一轮新开一条"看起来没做过"的键。
    const idempotencyKey = `${attemptId}:${capability}:r${held.epoch}`;
    // 持久预算在准入之前读：换新 epoch 或换新键都不重新发额度，重做次数落在库里的 redo_count 上。
    const budget = effectBudget(store, { attemptId, capability });
    const redoCap = Math.min(maxRounds, MAX_EFFECT_REDOS);
    timeline.push({ stage: 'budget', round, persistedRedos: budget.redos, persistedReceipts: budget.receipts, redoCap, maxRounds, capSource: MAX_EFFECT_REDOS === redoCap ? '模块上限' : '调用方收紧' });
    if (budget.redos >= redoCap) {
      emit(store, { attemptId, kind: 'reconcile.result', payload: { meaning: 'budget-exhausted', newCallIssued: false, newIdempotencyKeyIssued: false, persistedRedos: budget.redos, redoCap, epoch: held.epoch } });
      releaseAttempt(store, { attemptId, worker: held.worker, epoch: held.epoch, outcome: 'FAILED' });
      return { status: 'BLOCKED', fingerprint, code: EXEC.BUDGET_EXHAUSTED, reason: `持久重做预算 ${redoCap} 已用尽（库里 redo_count=${budget.redos}，收据 ${budget.receipts} 张）：这一格不再发额度`, timeline };
    }
    emit(store, { attemptId, kind: 'reuse.decided', payload: { fingerprint, sourceDigest, candidateId, packContentDigest: pack.contentDigest ?? null, decision: 'EXECUTED', reason: reuse.reason, epoch: held.epoch, round } });
    const receipt = admitCommand(store, { attemptId, capability, idempotencyKey, requestText, expectedRevision: currentRevision, effectState: 'PENDING' });
    const persistedRounds = store.db.prepare('SELECT COUNT(*) AS n FROM commands WHERE attempt_id = ? AND capability = ?').get(attemptId, capability).n;
    timeline.push({ stage: 'admit', round, commandId: receipt.commandId, replayed: receipt.replayed, effectState: receipt.effectState, epoch: held.epoch, persistedReceipts: persistedRounds });
    if (receipt.replayed && !['PENDING', 'UNCONFIRMED'].includes(receipt.effectState)) {
      const status = receipt.result?.status ?? 'FAILED';
      releaseAttempt(store, { attemptId, worker: held.worker, epoch: held.epoch, outcome: status === 'PASS' ? 'SUCCEEDED' : 'FAILED' });
      return { status, fingerprint, replayed: true, commandId: receipt.commandId, epoch: held.epoch, timeline, evidence: receipt.result };
    }
    if (receipt.replayed && ['PENDING', 'UNCONFIRMED'].includes(receipt.effectState)) {
      // 预留存在但没落定：先问实际效果。探针必须等，且必须明确回答 applied／absent／unknown。
      if (!probeEffect) throw new StoreFailure(EXEC.EFFECT_UNCONFIRMED, `命令 ${receipt.commandId} 的收据停在 ${receipt.effectState}，而调用方没给效果探针：既不能当已完成，也不能盲目重做`);
      const observed = await probeEffect({ attemptId, capability, round, commandId: receipt.commandId, epoch: held.epoch, idempotencyKey });
      const meaning = observed?.meaning ?? (observed?.effectConfirmed === true ? 'applied' : observed?.effectConfirmed === false ? 'unknown' : 'unknown');
      timeline.push({ stage: 'probe-effect', round, observed: meaning, detail: observed?.detail ?? null });
      if (meaning === 'applied') {
        settleCommand(store, { commandId: receipt.commandId, attemptId, epoch: held.epoch, expectedFromEffectState: receipt.effectState, result: { status: observed.status ?? 'ALREADY_APPLIED', reconciliation: 'applied' }, effectState: 'APPLIED' });
        releaseAttempt(store, { attemptId, worker: held.worker, epoch: held.epoch, outcome: 'SUCCEEDED' });
        return { status: observed.status ?? 'ALREADY_APPLIED', fingerprint, commandId: receipt.commandId, reconciled: 'applied', timeline };
      }
      if (meaning === 'unknown') {
        // unknown 不产生新的调用、新的幂等键或新的一轮：留一条对账未决事件，把这一档停在阻断上。
        emit(store, { attemptId, kind: 'reconcile.result', payload: { commandId: receipt.commandId, meaning: 'unknown', newCallIssued: false, newIdempotencyKeyIssued: false, detail: observed?.detail ?? null } });
        settleCommand(store, { commandId: receipt.commandId, attemptId, epoch: held.epoch, result: { reconciliation: 'unknown', detail: observed?.detail ?? null }, effectState: 'UNCONFIRMED', expectedFromEffectState: receipt.effectState });
        return { status: 'BLOCKED', fingerprint, code: EXEC.EFFECT_UNKNOWN, commandId: receipt.commandId, reason: '外部效果的实际情况问不出来：既未确认已做也未确认未做，停在未确认而不是再跑一次', timeline };
      }
      // absent：确认外部没留下这次效果，才允许重做——但仍用同一条命令身份，额度看库里的持久计数。
      if (budget.redos >= redoCap) {
        emit(store, { attemptId, kind: 'reconcile.result', payload: { commandId: receipt.commandId, meaning: 'absent', newCallIssued: false, reason: '持久重做预算已用尽', persistedRedos: budget.redos, redoCap } });
        releaseAttempt(store, { attemptId, worker: held.worker, epoch: held.epoch, outcome: 'FAILED' });
        return { status: 'BLOCKED', fingerprint, code: EXEC.BUDGET_EXHAUSTED, reason: `同一命令身份的持久重做预算 ${redoCap} 用尽（库里 redo_count=${budget.redos}，收据 ${budget.receipts} 张）`, timeline };
      }
      settleCommand(store, { commandId: receipt.commandId, attemptId, epoch: held.epoch, result: { reconciliation: 'absent', detail: observed?.detail ?? null, redoCount: budget.redos + 1 }, effectState: 'PENDING', expectedFromEffectState: receipt.effectState, redo: true });
      emit(store, { attemptId, kind: 'reconcile.result', payload: { commandId: receipt.commandId, meaning: 'absent', willRedoSameCommand: true, newIdempotencyKeyIssued: false, redoCount: budget.redos + 1, persistedBudget: redoCap } });
      timeline.push({ stage: 'redo-same-command', round, commandId: receipt.commandId, redoCount: budget.redos + 1 });
    }
    const streams = openStreamLog(evidenceDir, { attemptId, epoch: held.epoch, round });
    const chunks = [];
    // 受管通道带的是"这一次"的证据目录（按 attempt／代次／轮次分开），主体身份取自库里 attempt 行：
    // stage 来自库、project/task/revision 来自本次调度声明，输入快照摘要默认取这次的 sourceDigest（调用方可显式给）。
    const managedContext = managed ? {
      ...managed,
      evidenceDir: path.join(evidenceDir, 'managed', `${attemptId}-e${held.epoch}-r${round}`),
      attempt: {
        projectId,
        taskId,
        revision,
        stage: managed.attemptStage ?? attempt.stage,
        inputSnapshotDigests: subjectInputDigests,
        outputRoot: managed.outputRoot ?? artifactRoot ?? null,
      },
    } : null;
    // 分块到达即入库：进度要能在执行中被读到，而不是等子进程结束后一次性补记。
    const outcome = await call({ pack, capability, request, evidenceDir, cwd: pack.dir, cancel: cancel ?? undefined, managed: managedContext, onChunk: chunk => {
      const appended = streams.append(chunk);
      chunks.push({ ...chunk, ...appended });
      emit(store, { attemptId, kind: `${chunk.stream}.chunk`, payload: { index: chunk.index, bytes: chunk.bytes, sha256: chunk.sha256, cumulativeBytes: appended.cumulativeBytes, cumulativeSha256: appended.cumulativeSha256, file: appended.file } });
      // 回调看到的是"这条分块落在哪个文件、累积到哪"，不只是原始字节：受管通道的分块来自 spawnManaged，
      // 它自己不带 file，若把原对象直接递出去，运行中读前缀的一方就没跟着文件走。
      onEvent?.({ ...chunk, ...appended });
    } });
    const closed = streams.close();
    for (const stream of closed) {
      emit(store, { attemptId, kind: `${stream.stream}.prefix`, payload: { file: stream.file, bytes: stream.bytes, sha256: stream.sha256, chunks: stream.count, final: true } });
      const last = chunks.filter(chunk => chunk.stream === stream.stream).at(-1);
      if (last && last.cumulativeSha256 !== stream.sha256) {
        throw new StoreFailure(EXEC.PARTIAL_STREAM, `${stream.stream} 的落盘完整摘要与执行中累积的链不一致（${String(stream.sha256).slice(0, 12)}… ≠ ${String(last.cumulativeSha256).slice(0, 12)}…）：分块进度与原始字节必须能对回同一份`, { stream });
      }
    }
    // 这一行到底是"受管投递"还是"注入的假调用"还是"没给策略的裸跑"，必须落在事件与收据上：
    // 只把"跑过"当"受管跑过"，交付口径就会凭空多出一条没被执行过的能力。
    const surface = outcome?.executionSurface ?? (injectedCall
      ? { surface: 'injected-call', reason: '调用方注入了 call：这一行由注入的调用产出，不是 runManaged 的受管投递，不能当受管执行交付' }
      : { surface: 'unknown', reason: 'call 的返回里没有 executionSurface：既不能声称受管，也不能声称裸跑，按未登记处理' });
    emit(store, { attemptId, kind: 'execution.surface', payload: { round, epoch: held.epoch, surface: surface.surface, receiptFile: surface.receiptFile ?? null, profileSha256: surface.profileSha256 ?? null, policyDigest: surface.policyDigest ?? null, subjectDigest: surface.subjectBinding?.subjectDigest ?? null, subjectBinding: surface.subjectBinding ?? null, managedStatus: surface.managedStatus ?? null, managedCode: surface.managedCode ?? null, reason: surface.reason ?? null } });
    settleCommand(store, { commandId: receipt.commandId, attemptId, epoch: held.epoch, result: { status: outcome?.status ?? 'PROCESS_FAILED', code: outcome?.code ?? null, message: outcome?.message ?? null, executionSurface: surface.surface, managedReceiptFile: surface.receiptFile ?? null }, effectState: outcome?.status === 'PASS' ? 'APPLIED' : 'UNCONFIRMED' });
    timeline.push({ stage: 'call', round, status: outcome?.status ?? null, code: outcome?.code ?? null, chunks: chunks.length, epoch: held.epoch, executionSurface: surface.surface, managedReceiptFile: surface.receiptFile ?? null, streams: closed.map(row => ({ stream: row.stream, file: row.file, bytes: row.bytes, sha256: row.sha256 })) });
    lastOutcome = outcome;
    // 取消优先于"这一轮失败了"：被我们自己停掉的那次调用会带 NO_EXIT_CODE，
    // 把它写成 FAILED 会让一次诚实的取消看起来像执行失败，还会给重试留门。
    // 取消之后既不提交状态，也不登记产物——迟到结果没有发布路径。
    if (cancel?.aborted === true || outcome?.cancelled === true) {
      emit(store, { attemptId, kind: 'cancel.observed', payload: { round, epoch: held.epoch, code: outcome?.code ?? null, artifactsPublished: false, lateCommitRefused: true } });
      releaseAttempt(store, { attemptId, worker: held.worker, epoch: held.epoch, outcome: 'CANCELLED' });
      return { status: 'CANCELLED', fingerprint, code: outcome?.code ?? 'NO_EXIT_CODE', message: outcome?.message ?? null, epoch: held.epoch, artifactsPublished: false, timeline, evidence: outcome };
    }
    if (outcome?.status !== 'PASS') {
      const klass = retryClassFor(outcome?.code ?? 'PROCESS_FAILED');
      // 瞬时故障的"再试一次"不在这里重发调用：收据已落定为未确认，下一轮回同一幂等键时必须先经对账门。
      // 所以只有还有轮次余量才 continue；额度看的是库里的持久计数（循环开头那道闸）。
      if (klass.retryable && round < maxRounds) continue;
      if (klass.retryable) {
        releaseAttempt(store, { attemptId, worker: held.worker, epoch: held.epoch, outcome: 'FAILED' });
        return { status: 'BLOCKED', fingerprint, code: EXEC.BUDGET_EXHAUSTED, reason: `重试轮次 ${maxRounds} 用尽，最后一次结论是 ${outcome?.code ?? '未知'}（上一轮的收据仍停在未确认，重做得先对账）`, timeline };
      }
      releaseAttempt(store, { attemptId, worker: held.worker, epoch: held.epoch, outcome: 'FAILED' });
      return { status: 'FAILED', fingerprint, code: outcome?.code ?? 'PROCESS_FAILED', message: outcome?.message ?? null, retryable: klass.retryable, timeline, evidence: outcome };
    }
    // 完成顺序：先把必需产物登记并提交（绑定这次的事件与代次），再把任务／阶段一起交成闭环完成。
    // 一次执行只负责把手上这一代从 RUNNING 交成闭环；任务侧要已经在 RUNNING 才谈得上"完成"。
    // 缺这道前置时给出点名的拒因，而不是让状态机抛一句"DRAFT→COMPLETED 不是合法迁移"让人猜是谁越级了。
    const taskStateNow = store.db.prepare('SELECT state FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId)?.state ?? 'MISSING';
    if (!TASK_STATES_ALLOW_COMPLETION.includes(taskStateNow)) {
      throw new StoreFailure(EXEC.CLAIM_MISMATCH, `任务 ${projectId}/${taskId} 当前状态是 ${taskStateNow}，不是 ${TASK_STATES_ALLOW_COMPLETION.join('／')}：一次执行不能替任务侧越过"开始"这一步`, { taskState: taskStateNow });
    }
    let registered;
    try {
      registered = registerDelivery(store, { outcome, attemptId, held, artifactRoot, requiredOutputs });
    } catch (error) {
      // 登记失败不许把命令留在 APPLIED：那样这一档永远停在"外部说已生效、库里却没产物"，后面的同键重放只能照抄伪报。
      // 收据退回未确认并留下可恢复标记，后来的同一条命令要先对账再决定重做（ROOT G5 R2-06 的"明确可恢复 pending 阶段"）。
      settleCommand(store, { commandId: receipt.commandId, attemptId, epoch: held.epoch, expectedFromEffectState: 'APPLIED', effectState: 'UNCONFIRMED', result: { reconciliation: 'registration-incomplete', recoverable: true, reason: String(error.message ?? error).split('\n')[0] } });
      emit(store, { attemptId, kind: 'reconcile.result', payload: { commandId: receipt.commandId, stage: 'delivery-registration', outcome: 'incomplete', recoverable: true, committed: false, newCallIssued: false, reason: String(error.message ?? error).split('\n')[0] } });
      throw error;
    }
    const pending = commitTransition(store, {
      projectId, taskId, revision, attemptId, expectedRevision: currentRevision, expectedEpoch: held.epoch, owner: held.worker,
      attemptTransition: { from: 'RUNNING', to: 'SUCCEEDED' },
      // 长任务的中间能力 PASS 只交它自己那一格：把任务一起写成 COMPLETED，等于用一步的产物冒充整条链闭环。
      // 默认仍是"这一步就是这次闭环"（G5 的既有语义），长期任务的分步执行要显式说这一步不收尾。
      taskTransition: closesTask ? { to: 'COMPLETED' } : null,
      eventType: 'state.transition', eventPayload: { fingerprint, capability, round, verdict: 'PASS', candidateId, closesTask, routeTaskId, artifacts: registered.map(item => ({ artifactId: item.artifactId, logicalPath: item.logicalPath, digest: item.digest })) },
      outbox: [{ kind: 'progress', payload: { capability, status: 'PASS', round, epoch: held.epoch, closesTask, routeTaskId } }],
    });
    if (registered.length) commitArtifacts(store, { attemptId, artifactIds: registered.map(item => item.artifactId), seq: pending.seq, epoch: held.epoch, projectId, taskId, revision });
    // 任务侧这一步交成了什么，是回库读出来的，不是按 closesTask 推的：两者不一致就是状态机没照吩咐走。
    const taskStateAfter = store.db.prepare('SELECT state FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId)?.state ?? 'MISSING';
    if (closesTask !== true && taskStateAfter === 'COMPLETED') {
      throw new StoreFailure(EXEC.CLAIM_MISMATCH, `这一步声明了 closesTask:false，任务侧却被写成了 COMPLETED：中间能力把长任务收尾了`, { capability, round, taskStateAfter });
    }
    return { status: 'PASS', fingerprint, epoch: held.epoch, seq: pending.seq, artifacts: registered, chunks: chunks.length, closesTask, taskState: taskStateAfter, timeline, evidence: outcome, readiness: held.readiness ?? null, readinessFact: held.readinessFact ?? null };
  }
  return { status: 'BLOCKED', fingerprint, code: EXEC.BUDGET_EXHAUSTED, reason: `重试预算 ${maxRounds} 用尽，最后一次结论是 ${lastOutcome?.code ?? '未知'}`, timeline };
}

// 认领解析：给了 claim（worker 已经认领过）就只核对身份，绝不再递增一代。
// 认领解析：一次认领贯穿整条链。
// · 调用方给了 claim（worker 已经认领过）就只核不再抢；
// · 执行器自己认领时只在第一轮 claim，之后的重试轮沿用同一代——重新 claim 会把代次推走，
//   幂等键跟着变成一格新额度，"未确认的效果"就这样被换成了"看起来没做过"，正是 ROOT 禁止的那一步。
function resolveClaim(store, { claim, attemptId, worker, projectId, taskId, revision, currentRevision, artifactRoot, round, previousEpoch, pack, packsRoot = null, capability }) {
  const row = attemptRow(store, attemptId);
  const effective = claim ?? (round > 1 ? { worker, epoch: previousEpoch } : null);
  if (effective) {
    if (!Number.isInteger(effective.epoch)) throw new StoreFailure(EXEC.CLAIM_MISMATCH, `第 ${round} 轮要沿用上一代的认领，但库里没有可沿用的代次（${String(effective.epoch)}）`);
    if (effective.worker !== row.owner || effective.epoch !== row.epoch) throw new StoreFailure(EXEC.CLAIM_MISMATCH, `执行器收到的认领（${effective.worker}／代次 ${effective.epoch}）与库里当前持有者（${String(row.owner)}／${row.epoch}）不一致：一次认领只服务它自己那一代`);
    // 已经打下撤销事实或已经交出终态的代次，不能再借"我手里有认领凭据"继续写。
    if (row.revoked_at) throw new StoreFailure(EXEC.CLAIM_MISMATCH, `代次 ${effective.epoch} 已被撤销（revoked_at=${row.revoked_at}）：这条认领不再授权任何写入`);
    if (row.state !== 'RUNNING') throw new StoreFailure(EXEC.CLAIM_MISMATCH, `代次 ${effective.epoch} 的阶段状态是 ${row.state}，不是 RUNNING：终态之后不接受新的写入`);
    if (round > 1) heartbeat(store, { attemptId, worker: effective.worker, epoch: effective.epoch });
    const root = row.output_root ?? privateEpochRoot(artifactRoot, effective.epoch);
    // 沿用 worker 那一代的认领时不重新认领，就绪结论也只能照盘上那一条 attempt.claimed 说；
    // 接线之前落下的历史认领没有这个字段，就明确记 PRE_WIRING，不折成 READY。
    const adoptedEvent = store.db.prepare("SELECT payload_json FROM events WHERE attempt_id = ? AND kind = 'attempt.claimed' AND seq > 0 ORDER BY seq DESC LIMIT 1").get(attemptId);
    const adoptedPayload = adoptedEvent ? JSON.parse(adoptedEvent.payload_json) : null;
    // 沿用 worker 那一代的认领时不重新认领，就绪结论也只能照盘上那一条 attempt.claimed 说；
    // 接线之前落下的历史认领没有这个字段，就明确记 PRE_WIRING，不折成 READY。
    return { worker: effective.worker, epoch: effective.epoch, outputRoot: root, adopted: true, readiness: adoptedPayload?.readiness ?? 'PRE_WIRING', readinessFact: adoptedPayload?.readinessFact ?? null };
  }
  // 就绪领取的探测在认领之前、事务之外完成：装载 Pack（哈希目录）、宿主程序实查、库里的依赖登记都在这里做完，
  // 形成一份带主体／修订／代次／Pack 绑定／依赖版本的事实；claimAttempt 的写事务里只核它有没有漂移（4.3）。
  const scope = { projectId, taskId, revision };
  const probed = probeClaimReadiness(store, { scope, attemptId, capability, pack, packsRoot });
  const claimed = claimAttempt(store, { attemptId, worker, projectId, taskId, revision, expectedRevision: currentRevision, outputRoot: artifactRoot ? path.resolve(artifactRoot) : null, capability });
  const root = attemptRow(store, attemptId).output_root ?? privateEpochRoot(artifactRoot ?? claimed.outputRoot, claimed.epoch);
  return { worker, epoch: claimed.epoch, outputRoot: root, adopted: false, readiness: claimed.readiness, readinessFact: claimed.readinessFact ?? probed.factId ?? null };
}

// 交付物登记：只把本次 attempt/代次的私有根当输出根，必需文件缺一个就不宣布"闭环完成"。
function registerDelivery(store, { outcome, attemptId, held, artifactRoot, requiredOutputs }) {
  const delivery = outcome?.data?.delivery;
  const declared = Array.isArray(requiredOutputs) ? requiredOutputs : null;
  if (typeof delivery !== 'string' || delivery === '') {
    if (declared && declared.length) throw new StoreFailure(EXEC.NO_ATTEMPT, `这一档声明了必需输出 ${declared.join('、')}，但调用没给出交付目录：没有输出不能宣布闭环完成`, { requiredOutputs: declared });
    return [];
  }
  if (!fs.existsSync(delivery)) {
    if (declared && declared.length) throw new StoreFailure(EXEC.NO_ATTEMPT, `交付目录不存在：${delivery}`, { delivery });
    return [];
  }
  const root = attemptOutputRoot(store, { attemptId, artifactRoot: held.outputRoot ?? path.resolve(artifactRoot) });
  const files = fs.readdirSync(delivery, { withFileTypes: true }).filter(entry => entry.isFile()).map(entry => entry.name).sort();
  if (declared) {
    const missing = declared.filter(name => !files.includes(name));
    if (missing.length) throw new StoreFailure(EXEC.NO_ATTEMPT, `交付目录缺少必需输出 ${missing.join('、')}（实得 ${files.join('、') || '空'}）：不能把半成品登记成完成`, { delivery, files, missing });
  }
  // 未声明清单时按完整输出面登记：产物身份不止 index.html，少一个文件都不算登记全了。
  const registered = [];
  for (const name of declared ?? files) {
    const artifact = prepareArtifact(store, { attemptId, root: root.outputRoot, logicalPath: name, content: fs.readFileSync(path.join(delivery, name)), receiptName: 'delivery', epoch: held.epoch });
    publishArtifact(store, { artifactId: artifact.artifactId });
    registered.push(artifact);
  }
  return registered;
}

// 执行中就在追加的私有日志：每块写完 fsync，读侧能拿到"截至此刻的前缀"，进程崩了也不丢已看到的字节。
function openStreamLog(evidenceDir, { attemptId, epoch, round }) {
  fs.mkdirSync(evidenceDir, { recursive: true });
  // 文件名带本次调用的 nonce：同一 attempt/代次/轮次被重新执行时（例如上一轮在登记之前就抛错）
  // 各留一份现场，既不覆盖上一次的字节，也不靠"先删掉再写"糊过去。
  const nonce = crypto.randomBytes(5).toString('hex');
  const handles = {};
  const state = {};
  for (const stream of ['stdout', 'stderr']) {
    const file = path.join(evidenceDir, `${attemptId}-e${epoch}-r${round}-${nonce}.${stream}.bin`);
    handles[stream] = fs.openSync(file, 'wx');
    state[stream] = { stream, file, bytes: 0, hash: crypto.createHash('sha256'), count: 0 };
  }
  return {
    append(chunk) {
      const stream = state[chunk.stream];
      if (!stream) throw new StoreFailure(EXEC.PARTIAL_STREAM, `未知流 ${chunk.stream}：分块只能来自 stdout／stderr`);
      const raw = Buffer.isBuffer(chunk.chunk) ? chunk.chunk : Buffer.from(String(chunk.text ?? ''));
      fs.writeSync(handles[chunk.stream], raw);
      fs.fsyncSync(handles[chunk.stream]);
      stream.bytes += raw.length;
      stream.hash.update(raw);
      stream.count += 1;
      return { file: stream.file, cumulativeBytes: stream.bytes, cumulativeSha256: stream.hash.copy().digest('hex') };
    },
    close() {
      for (const stream of Object.keys(handles)) {
        try { fs.fsyncSync(handles[stream]); } catch { /* 句柄可能已随进程失效 */ }
        fs.closeSync(handles[stream]);
        delete handles[stream];
      }
      return Object.values(state).map(row => ({ ...row, sha256: sha256(fs.readFileSync(row.file)) }));
    },
  };
}

// 5.6：外部效果未确认时先标 UNCONFIRMED，等实际观察回来再落定，不"伪报已完成"。
export function markEffectUnconfirmed(store, { commandId, attemptId = null, reason = null }) {
  settleCommand(store, { commandId, attemptId, result: { reason: reason ?? null }, effectState: 'UNCONFIRMED' });
  return { commandId, effectState: 'UNCONFIRMED', reason: reason ?? null };
}

// observed.meaning 必须三选一；缺 meaning 就当作 unknown，不折成"没做"或"做了"。
export function confirmEffect(store, { commandId, attemptId = null, observed }) {
  const meaning = observed?.meaning ?? (observed?.applied === true ? 'applied' : 'unknown');
  if (!['applied', 'absent', 'unknown'].includes(meaning)) throw new StoreFailure(EXEC.EFFECT_UNKNOWN, `对账结论 ${meaning} 不在 applied／absent／unknown 里：不接受第四种含糊回答`);
  settleCommand(store, { commandId, attemptId, result: { ...observed, meaning }, effectState: meaning === 'applied' ? 'APPLIED' : 'UNCONFIRMED' });
  return { commandId, meaning, effectState: meaning === 'applied' ? 'APPLIED' : 'UNCONFIRMED' };
}

export { readCommand };
