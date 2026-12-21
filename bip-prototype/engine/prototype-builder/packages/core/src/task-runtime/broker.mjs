// 5.7：正式 CLI 与原内部执行入口都接到同一个 broker 上。
// 这一层的存在意义是"没有旁路"：不交 RunStore、不交 policyDigest 就不执行；
// 诊断候选打开入口也不改失败语义、不晋升稳定版本；memory 旧兼容入口的状态原样交回（切换在第 10 组）。
//
// ROOT G5 早审 G5-E08：这个文件不再从布尔旗标"宣布晋升已完成"。
// 执行闭环、矩阵验收、Owner 接受、预览可见是四条独立事实，这里只逐条核它们的绑定记录，
// 真正的推广动作在 events.previewPromotion（要带实际生效侧的回执），不在决策助手里。
import { StoreFailure, STORE, attemptRow } from './store.mjs';
import { executeAttempt } from './executor.mjs';
import { emit } from './events.mjs';
import { matrixVerdictEventAt } from '../workflow/review.mjs';
// 7.7 显式受信身份：运行时晋升门禁复用唯一门禁 ownedAcceptanceGate（read-gate.mjs），
// 不在此处另写归属/身份/快照校验，也不从选中的事件自填预期身份。
import { ownedAcceptanceGate, OwnedGateFailure } from '../acceptance/read-gate.mjs';

export const BROKER = Object.freeze({
  BYPASS_REFUSED: 'BROKER_BYPASS_REFUSED',
  ENTRY_UNREGISTERED: 'BROKER_ENTRY_UNREGISTERED',
  PROMOTION_REFUSED: 'BROKER_PROMOTION_REFUSED',
  MEMORY_COMPAT_PASSTHROUGH: 'BROKER_MEMORY_COMPAT_PASSTHROUGH',
});

export const ENTRIES = Object.freeze({
  cli: { label: '正式 CLI', writesRunStore: true, mayPromote: false },
  internal: { label: '原内部执行入口', writesRunStore: true, mayPromote: false },
  diagnostic: { label: '诊断候选', writesRunStore: true, mayPromote: false, keepsFailureSemantics: true },
  'memory-legacy': { label: 'Memory 旧兼容入口', writesRunStore: false, mayPromote: false, passthrough: true },
});

export const registeredEntries = () => Object.keys(ENTRIES).sort();

// 执行入口旁路检查：没有库就没有 attempt/事件/收据，事后任何"我跑过了"的说法都无从核对。
export function assertNoBypass({ store, entry, policyDigest }) {
  if (!ENTRIES[entry]) throw new StoreFailure(BROKER.ENTRY_UNREGISTERED, `执行入口 ${entry} 没在登记名单里（可用：${registeredEntries().join('、')}）`);
  const spec = ENTRIES[entry];
  if (spec.passthrough) return { passthrough: true, entry, reason: `${spec.label}：本次不换执行机制，状态原样交回（统一写者切换见第 10 组）` };
  if (!store?.db) throw new StoreFailure(BROKER.BYPASS_REFUSED, `${spec.label} 必须经 RunStore 执行：缺库即缺 attempt／事件／命令收据，这一档不接受旁路运行`);
  if (!policyDigest) throw new StoreFailure(BROKER.BYPASS_REFUSED, `${spec.label} 必须带 policyDigest：策略身份缺失时受影响动作是 BLOCKED，而不是按"应该会过"跑`);
  return { passthrough: false, entry };
}

export async function runThroughBroker(store, { entry, ...rest } = {}) {
  const gate = assertNoBypass({ store, entry, policyDigest: rest.policyDigest });
  if (gate.passthrough) return { status: 'COMPAT_PASSTHROUGH', entry, reason: gate.reason };
  const result = await executeAttempt(store, rest);
  const record = { status: result.status, entry, code: result.code ?? null, diagnostic: entry === 'diagnostic' };
  if (entry === 'diagnostic') {
    emit(store, { attemptId: rest.attemptId, kind: 'state.transition', payload: { diagnosticCandidate: true, promotionAllowed: false, status: result.status } });
    record.promotion = { promoted: false, reason: '诊断入口打开不改变失败语义，也不晋升稳定版本' };
  }
  return { ...result, broker: record };
}

// 晋升门禁：只读绑定记录，逐条给出阻断原因。这个函数不执行任何写入，也不返回"已推广"。
// 7.7：受信调用方必须显式给 expected（project/task/revision/attempt/candidate/matrixVersion/matrixDigest），
// 复用唯一门禁 ownedAcceptanceGate；缺 expected 时保留诊断事实但明确阻断，不从事件自填预期身份。
// 本轮收紧：expected.attemptId 必填且与本次晋升定位的顶层 attemptId 逐字一致（不得用顶层覆盖 expected，
// 否则声称的完整 expected 若指向另一次执行将不被核验）；并在 owned gate 读后追加有界快照探针——
// 真实第二连接若在读取窗口内撤销授权／改动执行状态／插入新判据事件，最终返回明确拒、绝不拼接不一致事实。
// 可选 interleave（仅测试用 seam，生产不传）：在"接受授权读"与"快照重读"之间同步执行，用于真实第二连接
// 确定性地撤销授权／改动状态，从而验证有界快照拒绝路径；生产路径不传、无副作用。
// 本轮（ROOT275）在使用点补三项接受有效性核验，复用既有验证语义、零写只读：
//   ① grant 过期（events.mjs recordOwnerAcceptance 行 113 的 expires_at 既有语义）；
//   ② 接受被撤销（record_json.revokedAt；遗留/畸形/缺失 record_json 保留既有合同，不扩大规则）；
//   ③ 接受证据候选（evidence_seq → verification.recorded.candidateId）与受信预期候选一致。
// 本轮（ROOT277）补第四批 Marvis append-only 公共撤销的跨模块消费：revokeAcceptance 写 acceptance.revoked
// 事件（原 record_json 不变），broker 消费同主体（project/task/revision）同 acceptanceId 的撤销事件，
// 与 review-store.read 同口径；有界快照末端同步检测接受撤销与 grant expires_at 变化，杜绝窗口内拼接。
export function promotionBlockers(store, { attemptId, expected, interleave } = {}) {
  const attempt = attemptRow(store, attemptId);
  if (!attempt) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里`);
  const blockers = [];
  const facts = { execution: null, verification: null, acceptance: null, promotionReceipt: null, snapshot: null, ownedGate: null };
  let owned = null;
  let revokedBefore = null;
  if (attempt.state !== 'SUCCEEDED') blockers.push(`执行闭环未完成（阶段状态 ${attempt.state}）`);
  const task = store.db.prepare('SELECT state, current_revision FROM tasks WHERE task_id = ? AND project_id = ?').get(attempt.task_id, attempt.project_id);
  if (task?.state !== 'COMPLETED') blockers.push(`任务状态是 ${String(task?.state)}，不是 COMPLETED`);
  // 有界快照探针基线：在 owned gate 读之前记下当前修订与执行状态，最终重读对照是否移动。
  const revisionBefore = task?.current_revision ?? null;
  const attemptStateBefore = attempt.state;
  const taskStateBefore = task?.state ?? null;
  facts.execution = { attemptState: attempt.state, taskState: task?.state ?? null, epoch: attempt.epoch, fingerprint: attempt.fingerprint };
  // 7.7 显式受信身份：受信调用方（CLI／服务）必须显式给出完整归属坐标＋预期身份，
  // 复用唯一门禁 ownedAcceptanceGate（read-gate.mjs）做归属＋当前修订＋最新事件身份＋verdict 的逐字核验；
  // 不得从选中的事件自填预期身份。缺 expected 时保留诊断事实（仍读最新 verification 事件填 facts.verification
  // 供排查），但明确阻断——不以"历史兼容"为由默认无身份放行。
  if (!expected || typeof expected !== 'object') {
    const diagnosticEvent = store.db.prepare("SELECT seq, payload_json FROM events WHERE attempt_id = ? AND kind = 'verification.recorded' ORDER BY seq DESC LIMIT 1").get(attemptId);
    facts.verification = diagnosticEvent
      ? { seq: diagnosticEvent.seq, payload: JSON.parse(diagnosticEvent.payload_json), note: '诊断只读：未提供受信 expected，身份未被核验' }
      : null;
    blockers.push('未提供受信预期身份（expected）：运行时晋升不默认无身份放行，也不以历史兼容为由放行');
    if (!diagnosticEvent) blockers.push('没有矩阵判据事件：无法定位本次尝试的验证结论');
    facts.ownedGate = { applied: false, reason: 'MISSING_EXPECTED' };
  } else {
    // 7.7 显式受信身份：expected.attemptId 必填且与本次晋升定位的顶层 attemptId 逐字一致，
    // 不得用顶层 attemptId 覆盖 expected（否则声称的完整 expected 若指向另一次执行将不被核验）。
    if (typeof expected.attemptId !== 'string' || expected.attemptId.length === 0) {
      blockers.push('受信预期身份缺少 attemptId：运行时晋升要求预期归属坐标完整（project／task／revision／attempt 全部显式给出，且不得覆盖）');
      facts.ownedGate = { applied: false, reason: 'MISSING_ATTEMPT_ID' };
    } else if (expected.attemptId !== attemptId) {
      blockers.push(`受信预期身份的 attemptId（${expected.attemptId}）与本次晋升定位的 attemptId（${attemptId}）不一致：声称的完整 expected 不可指向另一次执行`);
      facts.ownedGate = { applied: false, reason: 'ATTEMPT_ID_MISMATCH' };
    } else {
      try {
        owned = ownedAcceptanceGate(store, {
          projectId: expected.projectId,
          taskId: expected.taskId,
          revision: expected.revision,
          attemptId: expected.attemptId, // 用受信预期的自有 attemptId，不覆盖
          candidateId: expected.candidateId,
          matrixVersion: expected.matrixVersion,
          matrixDigest: expected.matrixDigest,
        });
        // 保留 7.7 最新判据修复：即便身份/归属/修订都对，最新事件的 verdict 也必须是 PASS；
        // ownedAcceptanceGate 只给判据事实（可能 FAIL/BLOCKED），不替晋升决定 verdict，故此处显式核验。
        if (owned.gate.verdict !== 'PASS') {
          blockers.push(`最新矩阵判据事件 ${owned.eventSeq} 的 verdict 是 ${String(owned.gate.verdict)}，不是 PASS：缺/FAIL/BLOCKED/其他不可核态一律拒`);
        }
        facts.verification = { seq: owned.eventSeq, payload: owned.gate, ownedIdentity: owned.identity, note: 'ownedAcceptanceGate 核验通过' };
        facts.ownedGate = { applied: true, owned };
      } catch (err) {
        if (err instanceof OwnedGateFailure) {
          blockers.push(`受信身份门禁拒：${err.code} — ${err.message}`);
          facts.verification = null;
          facts.ownedGate = { applied: false, code: err.code, message: err.message, details: err.details ?? null };
        } else {
          throw err;
        }
      }
    }
  }
  const acceptance = store.db.prepare('SELECT acceptance_id, actor, grant_id, evidence_seq, record_json, binding_json FROM acceptance_records WHERE attempt_id = ? ORDER BY created_at DESC LIMIT 1').get(attemptId);
  if (!acceptance) blockers.push('没有 Owner 接受记录');
  else {
    const grant = store.db.prepare('SELECT state, expires_at, task_id, project_id, revision FROM grants WHERE grant_id = ?').get(acceptance.grant_id);
    if (!grant) blockers.push(`接受记录绑的授权 ${acceptance.grant_id} 不在库里`);
    else if (grant.state !== 'ACTIVE') blockers.push(`接受所依据的授权当前是 ${grant.state}`);
    // 7.7 接受有效性（ROOT275）：在使用点核 grant 过期，复用 events.mjs recordOwnerAcceptance 行 113 的既有语义
    // （grant.expires_at 已过且仍为 ACTIVE 时，过期授权不能据以晋升），不再只判 state。
    else if (grant.expires_at && new Date(grant.expires_at) < new Date()) blockers.push(`接受所依据的授权已过 expires_at（${grant.expires_at}）：过期授权不能用于运行时晋升`);
    else if (grant.task_id !== attempt.task_id || grant.project_id !== attempt.project_id || grant.revision !== attempt.revision) blockers.push(`接受所依据的授权主体与本次 attempt 不一致`);
    // 7.7 接受有效性（ROOT275）：完整接受被撤销后不得再授权 runtime 晋升。
    // 仅当记录可解析且确带 revokedAt 才拒；遗留/畸形/缺失 record_json 保留既有合同、不凭空扩大规则。
    if (acceptance.record_json) {
      try {
        const rec = JSON.parse(acceptance.record_json);
        if (rec && typeof rec === 'object' && rec.revokedAt) {
          blockers.push(`接受记录 ${acceptance.acceptance_id} 已于 ${String(rec.revokedAt)} 被 ${rec.revokedBy ?? '未知主体'} 撤销：撤销后不授权运行时晋升`);
        }
      } catch { blockers.push('接受记录 record_json 损坏，不能作为晋升依据'); }
    }
    // 7.7 跨模块撤销（ROOT277）：第四批 Marvis append-only 撤销经公共 revokeAcceptance 写
    // acceptance.revoked 事件（原 record_json 不变），原仅读 record_json.revokedAt 会漏判。
    // 消费同主体（project/task/revision）同 acceptanceId 的撤销事件，存在即阻断；
    // 与 review-store.read 的 revocation 语义同口径（同主体 + payload.acceptanceId），不扩大规则。
    let revocationInfo = null;
    const revocationRows = store.db.prepare(`SELECT seq, payload_json FROM events WHERE kind='acceptance.revoked' AND project_id=? AND task_id=? AND revision=?`).all(attempt.project_id, attempt.task_id, attempt.revision);
    for (const row of revocationRows) {
      try {
        const rp = JSON.parse(row.payload_json);
        if (rp && rp.acceptanceId === acceptance.acceptance_id) { revocationInfo = { seq: row.seq, revokedAt: rp.revokedAt ?? null, revokedBy: rp.revokedBy ?? null }; break; }
      } catch { /* 畸形撤销事件：保留遗留合同，不凭空扩大规则 */ }
    }
    if (revocationInfo) {
      blockers.push(`接受记录 ${acceptance.acceptance_id} 已被 ${revocationInfo.revokedBy?.id ?? '未知主体'} 于 ${String(revocationInfo.revokedAt)} 公共撤销（acceptance.revoked 事件 ${revocationInfo.seq}）：撤销后不授权运行时晋升`);
    }
    revokedBefore = revocationInfo ? revocationInfo.seq : null;
    // 接受必须绑定当前受信身份的真实矩阵；复用评审消费侧的绑定校验。
    if (expected && typeof expected === 'object') {
      try {
        let matrixSeq = acceptance.evidence_seq;
        if (acceptance.record_json !== null) {
          const record = JSON.parse(acceptance.record_json);
          const binding = JSON.parse(acceptance.binding_json);
          if (!record || record.acceptanceId !== acceptance.acceptance_id || record.projectId !== expected.projectId || record.taskId !== expected.taskId || record.revision !== expected.revision || record.candidateId !== expected.candidateId) throw new Error('现代接受记录身份与当前预期不一致');
          matrixSeq = binding?.matrixEventSeq;
        }
        const evidence = matrixVerdictEventAt(store, {
          seq: matrixSeq, projectId: expected.projectId, taskId: expected.taskId,
          revision: expected.revision, attemptId: expected.attemptId,
          candidateId: expected.candidateId, matrixDigest: expected.matrixDigest,
        });
        if (evidence.payload.matrixVersion !== expected.matrixVersion || evidence.payload.verdict !== 'PASS') {
          blockers.push('接受绑定的矩阵版本或结论不符合当前预期');
        }
      } catch (error) {
        blockers.push(`接受证据绑定失败：${error.code ?? 'INVALID_EVIDENCE'} — ${error.message}`);
      }
    }
    facts.acceptance = { ...acceptance, grant: grant ?? null, revoked: revocationInfo };
  }
  const promotion = store.db.prepare('SELECT promotion_id, receipt_seq, receipt_path, artifact_id FROM preview_promotions WHERE attempt_id = ? ORDER BY promoted_at DESC LIMIT 1').get(attemptId);
  facts.promotionReceipt = promotion ?? null;
  // 7.7 有界快照探针：owned gate 已在其读窗口内核过事件＋修订一致性，但本函数随后还读了接受授权（grant）
  // 与执行闭环状态，这段窗口里真实第二连接可能撤销授权、改动执行状态或插入新判据事件。最终返回前再做一次
  // 有界重读：若任一事实在读取窗口内移动，明确拒绝、绝不把旧授权／旧修订／旧判据与新门禁结论拼成可晋升。
  // 不持有长事务（否则与第二连接探针互阻），只读、零写入；测试可经 interleave 注入真实第二连接写入。
  if (typeof interleave === 'function') interleave();
  const snapshotFacts = { revisionBefore, revisionAfter: null, stable: true, moved: [] };
  const revisionAfter = store.db.prepare('SELECT current_revision FROM tasks WHERE task_id = ? AND project_id = ?').get(attempt.task_id, attempt.project_id)?.current_revision ?? null;
  snapshotFacts.revisionAfter = revisionAfter;
  if (revisionAfter !== revisionBefore) { snapshotFacts.stable = false; snapshotFacts.moved.push('revision'); }
  const attemptAfter = attemptRow(store, attemptId);
  if (attemptAfter && attemptAfter.state !== attemptStateBefore) { snapshotFacts.stable = false; snapshotFacts.moved.push('attemptState'); }
  if (attemptAfter && attemptAfter.project_id !== attempt.project_id) { snapshotFacts.stable = false; snapshotFacts.moved.push('attemptOwnership'); }
  const factAcceptance = facts.acceptance;
  const acceptanceAfter = store.db.prepare('SELECT acceptance_id, actor, grant_id, evidence_seq, record_json, binding_json FROM acceptance_records WHERE attempt_id = ? ORDER BY created_at DESC LIMIT 1').get(attemptId);
  if (JSON.stringify(acceptanceAfter) !== JSON.stringify(acceptance)) {
    snapshotFacts.stable = false; snapshotFacts.moved.push('acceptance');
  }

  if (factAcceptance && factAcceptance.grant) {
    const grantAfter = store.db.prepare('SELECT state, expires_at FROM grants WHERE grant_id = ?').get(factAcceptance.grant_id);
    if (!grantAfter || grantAfter.state !== factAcceptance.grant.state) { snapshotFacts.stable = false; snapshotFacts.moved.push('grant'); }
    // ROOT277：原仅 state 重读无法覆盖 expires_at 变化——窗口内 grant 由有效变过期也必须拒（不拼接旧授权）。
    const expiresBefore = factAcceptance.grant.expires_at ?? null;
    const expiresAfter = grantAfter?.expires_at ?? null;
    if (expiresAfter !== expiresBefore) { snapshotFacts.stable = false; snapshotFacts.moved.push('grantExpiry'); }
  }
  // ROOT277：撤销变化——窗口内出现针对本次接受（同主体同 acceptanceId）的公共撤销事件，拒绝拼接旧接受与新门禁。
  if (acceptance && revokedBefore === null) {
    const afterRows = store.db.prepare(`SELECT seq, payload_json FROM events WHERE kind='acceptance.revoked' AND project_id=? AND task_id=? AND revision=?`).all(attempt.project_id, attempt.task_id, attempt.revision);
    const newlyRevoked = afterRows.some(row => { try { const rp = JSON.parse(row.payload_json); return rp && rp.acceptanceId === acceptance.acceptance_id; } catch { return false; } });
    if (newlyRevoked) { snapshotFacts.stable = false; snapshotFacts.moved.push('acceptanceRevocation'); }
  }
  if (owned && owned.eventSeq !== null) {
    const latestVerificationSeq = store.db.prepare("SELECT seq FROM events WHERE attempt_id = ? AND kind = 'verification.recorded' ORDER BY seq DESC LIMIT 1").get(attemptId)?.seq ?? null;
    if (latestVerificationSeq !== owned.eventSeq) { snapshotFacts.stable = false; snapshotFacts.moved.push('verificationEvent'); }
  }
  if (!snapshotFacts.stable) {
    blockers.push(`决策窗口内事实发生移动（${snapshotFacts.moved.join('、')}）：拒绝把旧授权／旧修订／旧判据与新门禁结论拼接`);
  }
  facts.snapshot = snapshotFacts;
  return { promotable: blockers.length === 0, blockers, facts, code: blockers.length ? BROKER.PROMOTION_REFUSED : null, performed: false, note: '这里只回答"还差什么"；推广动作与回执由 previewPromotion 在实际生效侧产生' };
}

// 失败清理不许顺手删用户文件：只允许动本 attempt、本代次、已登记根里的输出。
export function failedCleanupScope(store, { attemptId }) {
  const attempt = attemptRow(store, attemptId);
  if (!attempt) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里`);
  const rows = store.db.prepare('SELECT logical_path, intent, root_path, epoch FROM artifact_refs WHERE attempt_id = ? AND epoch = ? AND root_path = ?')
    .all(attemptId, attempt.epoch, attempt.output_root ?? '__UNBOUND_ROOT__');
  return {
    attemptId,
    epoch: attempt.epoch,
    rootPath: attempt.output_root ?? null,
    onlyOwnRegisteredOutputs: rows.map(row => row.logical_path),
    neverTouched: [...new Set(store.db.prepare("SELECT logical_path FROM artifact_refs WHERE attempt_id = ? AND epoch = ? AND intent = 'COMMITTED'").all(attemptId, attempt.epoch).map(row => row.logical_path))],
    outsideAttemptScope: store.db.prepare('SELECT COUNT(*) AS n FROM artifact_refs WHERE attempt_id = ?').get(attemptId).n - rows.length,
  };
}
