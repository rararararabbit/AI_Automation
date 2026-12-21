// 19.3（WB-PREVIEW-COMMANDS）：preview-promote／preview-rollback 的派发与库侧收据。
// 规范落点（openspec/specs/design-artifact-workbench/spec.md「写命令统一校验幂等版本和授权」＋ tasks.md 19.3／12.4）：
// · 与六类既有任务命令同一闸：grantId 在使用点 checkGrant（动作 PREVIEW_PROMOTE／PREVIEW_ROLLBACK，均在
//   既有 GRANT_ACTIONS 集合里）、revision 必须等于 tasks.current_revision、同键同正文重放交回原收据。
// · expectedPromotionRevision ＝「推广指针决定版本」：该预览指针（prev-<task>-<project>-<revision>）上已落库的
//   指针决定次数（preview_promotions 行数，含回退），0＝从未决定。这是按 12.4「promotion revision」在既有
//   持久化上的最小落定——账本就是既有 preview_promotions 表，不改迁移、不加列；明确不是事件 seq（事件 seq
//   是见证身份，不是并发版本；本批从未把两者混同）。
// · 生效凭据只来自宿主：previewEffect 由可信宿主装配进 taskHost.service（真实生效侧——对本批的正反例就是
//   自有 localhost 临时预览实例）。处理层绝不读载荷里的 effectReceipt（出现即具名拒），也不凭 effectReceipt.ok
//   单方面宣布成功：收据事件必须经处理层回读核验（存在于库、attempt_id 指向目标 attempt），领域写侧
//   previewPromotion 再独立复核一遍。宿主未装配生效侧时具名拒，不提供假成功。
// · promote 走既有领域处理器 previewPromotion（events.mjs：产物必须 COMMITTED、回执事件必须属于该 attempt、
//   写 CURRENT 指针＋preview_promotions 行＋preview.promoted 事件，同一条写事务）；rollback 走既有
//   setPreviewVisibility('CANDIDATE')（既有预览可见性词汇，CURRENT→CANDIDATE 是真实回退落点）并按同一账本
//   记一条 from CURRENT → to CANDIDATE 的指针决定行——版本照常递增，回退不抹历史。
// · 幂等：预检（效果调用前）与事务内权威复查双重把关；同键重放不重跑生效侧（不重复探测、不重复切换）。
import crypto from 'node:crypto';
import { WorkbenchFailure, WORKBENCH } from './routes.mjs';
import { StoreFailure, STORE, withWriteTransaction } from '../task-runtime/store.mjs';
import { previewPromotion, emit } from '../task-runtime/events.mjs';
import { checkGrant } from '../context/action-grant.mjs';
import { previewQualification } from './preview-qualification.mjs';

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const nowIso = () => new Date().toISOString();

export const PREVIEW_PROMOTE_ACTIONS = Object.freeze({ 'preview-promote': 'PREVIEW_PROMOTE', 'preview-rollback': 'PREVIEW_ROLLBACK' });
const EFFECT_KINDS = new Set(['http', 'file', 'store']);
const previewIdOf = (taskId, projectId, revision) => `prev-${taskId}-${projectId}-${revision}`;

// 推广指针决定版本：该预览指针上已落库的决定次数（promote 与 rollback 都记一行）。0＝从未决定。
export function previewPointerVersion(store, { projectId, taskId, revision }) {
  return store.db.prepare('SELECT COUNT(*) AS n FROM preview_promotions WHERE preview_id = ?').get(previewIdOf(taskId, projectId, revision)).n;
}

// 当前指针＝账本最新一行（含 rowid，便于往前追）；没有就是"从未决定过"。
export function currentPointerRow(store, { projectId, taskId, revision }) {
  return store.db.prepare('SELECT promotion_id, attempt_id, artifact_id, from_visibility, to_visibility, receipt_seq, promoted_at, rowid AS rid FROM preview_promotions WHERE preview_id = ? ORDER BY promoted_at DESC, rowid DESC LIMIT 1')
    .get(previewIdOf(taskId, projectId, revision)) ?? null;
}

// 12.4「记录 old/new pointer」＋12.5「显式 rollback 命令」的真回退目标：
// 前一合法目标＝当前决策之前最近一条"当时把指针指到某个 attempt"的决定行（to_visibility='CURRENT' 且 attempt 与当前不同）。
// 回退不是把 CURRENT 标成 CANDIDATE——那是撤下，不是回到历史版本；这里要的是"有前一合法目标时就真的把它照亮"。
// 账本只追加不抹，所以按 rowid 升序往回找到的就是真实的上一版；
// 找不到＝没有可回退目标（首次推广后／历史目标不在账本里），此时具名拒并保留当前，不许假装完成。
export function previousLegalTarget(store, { projectId, taskId, revision, current }) {
  const rows = store.db.prepare('SELECT promotion_id, attempt_id, artifact_id, from_visibility, to_visibility, receipt_seq, promoted_at, rowid AS rid FROM preview_promotions WHERE preview_id = ? ORDER BY rid ASC')
    .all(previewIdOf(taskId, projectId, revision));
  const currentIndex = current ? rows.findIndex(row => row.rid === current.rid) : rows.length - 1;
  for (let index = (currentIndex < 0 ? rows.length : currentIndex) - 1; index >= 0; index -= 1) {
    if (rows[index].to_visibility === 'CURRENT' && rows[index].attempt_id !== current?.attempt_id) return rows[index];
  }
  return null;
}

const pointerOf = row => (row ? { promotionId: row.promotion_id ?? row.promotionId, attemptId: row.attempt_id, artifactId: row.artifact_id, visibility: row.to_visibility ?? row.toVisibility } : null);

// ── 决定权围栏（WB-PREVIEW-CONCURRENCY：真实生效侧与事后版本检查之间的竞态）─────────────────
// 原型：先 await 真实生效侧，之后才进写事务复查 expectedPromotionRevision。两个不同候选都预检版本 0 时，
// 后落库的那一个照样把实例切走、然后才被"版本已推进"拒掉——库指针与实例在服就此分叉（本候选 R1 已确定性
// 复现：库指 B、实例在服 A、切换两次）。修法沿既有持久化命令机制（executor 的"预留→效果→落定"；
// task_commands.effect_state 的 PENDING／APPLIED／UNCONFIRMED 三个词就是为这件事存在的）在动生效侧之前
// 取得该预览指针的唯一决定权：
// · 围栏是一条库行（task_commands 上的 PENDING 预留，result_json 记 previewDecision），不是进程内互斥量：
//   另一个连接／另一个进程读的是同一行，且判定发生在 BEGIN IMMEDIATE 的写事务里（写者串行）。
// · 拿不到围栏的请求在碰实例之前就具名拒，不是"生效之后被库拒"。
// · 中断（效果已发出但结果不可知）时预留停在 UNCONFIRMED：声明版本／attempt／产物／主体／时刻全留在行里，
//   重试既不当它已完成也不盲目重做；对账看得见"效果可能已发生"，不冒充零副作用。
export const PREVIEW_DECISION_UNSETTLED_STATES = Object.freeze(['PENDING', 'UNCONFIRMED']);

// WB-PREVIEW-BOUNDARY-REPAIR：活围栏只算那些"效果可能已发生／已发生但未落定"的预留。真实生效侧现在会
// 明确回答自己有没有动过预览角色（error.effectStarted）——内容不符这类拒绝发生在动任何东西之前，
// 效果根本没发生；把这种预留当成活围栏会把这条预览指针永久挡住后续每一次合法决定
// （等于以"对账"之名把一次具名拒绝变成对该指针的拒绝服务）。
function liveDecisionClaims(store, { projectId, taskId, revision, previewId }) {
  return store.db.prepare(`SELECT command_id, idempotency_key, effect_state, recorded_at, result_json FROM task_commands
    WHERE project_id = ? AND task_id = ? AND revision = ?
      AND effect_state IN ('PENDING','UNCONFIRMED')
      AND result_json IS NOT NULL AND json_valid(result_json)
      AND json_extract(result_json, '$.previewDecision.previewId') = ?
      AND COALESCE(json_extract(result_json, '$.compensation.status'), '') != 'RESTORED'
      AND (json_extract(result_json, '$.effectRan') IS NOT 0 OR json_extract(result_json, '$.effectRanUnknown') IS NOT 0)
    ORDER BY recorded_at, command_id`).all(projectId, taskId, revision, previewId);
}

// 取得决定权（一次写事务内复查修订＋指针版本＋活围栏，然后落 PENDING 预留）。返回即"只有我可以动生效侧"。
function claimPreviewDecision(store, { idempotencyKey, projectId, taskId, revision, expectedPromotionRevision, previewId, requestSha256, actor, grantId, decision }) {
  return withWriteTransaction(store, () => {
    assertSubjectCurrent(store, { projectId, taskId, revision });
    const versionNow = previewPointerVersion(store, { projectId, taskId, revision });
    if (versionNow !== expectedPromotionRevision) {
      throw new StoreFailure('STORE_PROMOTION_REVISION_CONFLICT', `命令声明 expectedPromotionRevision=${expectedPromotionRevision}，库里指针决定版本是 ${versionNow}：过期请求不覆盖较新决定，也不去动真实生效侧`, { declared: expectedPromotionRevision, current: versionNow, previewId });
    }
    const others = liveDecisionClaims(store, { projectId, taskId, revision, previewId }).filter(row => row.idempotency_key !== idempotencyKey);
    if (others.length) {
      const holder = others[0];
      throw new StoreFailure('PREVIEW_DECISION_CLAIMED', `预览指针 ${previewId} 上已有未落定的决定权：命令 ${holder.command_id}（effect_state=${holder.effect_state}，登记于 ${holder.recorded_at}，幂等键 ${holder.idempotency_key}）——同一时刻只准一个决定走向真实生效侧，本次在动实例之前具名拒，不以"事后被库拒"当作零副作用`, { previewId, holderCommandId: holder.command_id, holderState: holder.effect_state, holderIdempotencyKey: holder.idempotency_key, declared: expectedPromotionRevision, current: versionNow });
    }
    const commandId = `tcmd-${crypto.randomBytes(8).toString('hex')}`;
    const specDigest = registeredSpecDigest(store, { projectId, taskId, revision });
    const payload = JSON.stringify({ previewDecision: { ...decision, previewId, expectedPromotionRevision }, phase: 'CLAIMED', claimedAt: nowIso() });
    try {
      const inserted = store.db.prepare(`INSERT INTO task_commands (command_id, idempotency_key, project_id, task_id, revision, spec_digest, request_sha256, expected_revision, actor_kind, actor_id, grant_id, effect_state, event_seq, result_json, recorded_at, settled_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', NULL, ?, ?, NULL)`)
        .run(commandId, idempotencyKey, projectId, taskId, revision, specDigest, requestSha256, String(revision), actor.kind, actor.id, grantId, payload, nowIso());
      if (inserted.changes !== 1) throw new StoreFailure(STORE.PRECONDITION, `决定权预留 ${commandId} 没落下去：不带着没登记的决定权去动生效侧`);
    } catch (error) {
      if (/UNIQUE constraint failed: task_commands\.idempotency_key/.test(String(error.message ?? error))) {
        throw new StoreFailure('STORE_IDEMPOTENCY_CONFLICT', `幂等键 ${idempotencyKey} 已被另一个请求抢先登记：不带着别人的身份去动生效侧`, { idempotencyKey });
      }
      throw error;
    }
    return { commandId, specDigest, version: versionNow };
  }, { label: 'previewDecisionClaim' });
}

function assertClaimHeld(store, { commandId }) {
  const row = store.db.prepare('SELECT effect_state FROM task_commands WHERE command_id = ?').get(commandId);
  if (!row || row.effect_state !== 'PENDING') {
    throw new StoreFailure('PREVIEW_DECISION_CLAIM_LOST', `决定权预留 ${commandId} 已不在 PENDING（${row?.effect_state ?? '查不到'}）：本次不再持有唯一决定权，不落定`, { commandId });
  }
  return row;
}

// 落定：只在预留仍为 PENDING 时改成 APPLIED（同一条命令身份，compare-and-set）。
function settlePreviewDecision(store, { commandId, eventSeq, outcome }) {
  const updated = store.db.prepare(`UPDATE task_commands SET effect_state = 'APPLIED', event_seq = ?, result_json = ?, settled_at = ? WHERE command_id = ? AND effect_state = 'PENDING'`)
    .run(eventSeq, JSON.stringify(outcome ?? null), nowIso(), commandId);
  if (updated.changes !== 1) throw new StoreFailure(STORE.PRECONDITION, `决定权预留 ${commandId} 落定失败（行不在 PENDING）：不伪报成功`, { commandId });
}

// 未确认：效果可能已发出（effectRanUnknown）或已发出且确知（effectRan）时都如实落行，供后续对账。
function unconfirmPreviewDecision(store, { commandId, decision, previewId, expectedPromotionRevision, phase, reason, effectRan = false, effectRanUnknown = false, effectReceipt = null, compensation = null }) {
  return withWriteTransaction(store, () => {
    const payload = JSON.stringify({
      previewDecision: { ...decision, previewId, expectedPromotionRevision },
      phase, reason: String(reason ?? null).split('\n')[0],
      effectRan: Boolean(effectRan), effectRanUnknown: Boolean(effectRanUnknown),
      effectReceipt: effectReceipt ?? null, compensation, unconfirmedAt: nowIso(),
    });
    const updated = store.db.prepare(`UPDATE task_commands SET effect_state = 'UNCONFIRMED', result_json = ?, settled_at = ? WHERE command_id = ? AND effect_state IN ('PENDING','UNCONFIRMED')`)
      .run(payload, nowIso(), commandId);
    if (updated.changes !== 1) throw new StoreFailure(STORE.PRECONDITION, `决定权预留 ${commandId} 没能标成 UNCONFIRMED：对账状态必须留在库里，不静默继续`, { commandId });
    return payload;
  }, { label: 'previewDecisionUnconfirmed' });
}

// 未确认落行：效果到底最没发生，一律按真实生效侧给出的 effectStarted 如实写，不统一按"不可知"处理。
//   effectStarted=true  → 已经动了预览角色（效果已发出且结果为何不清不放），effectRanUnknown=true，需要人工对账；
//   effectStarted=false → 一次都没碰（内容不符／未拥有／未登记／健康未通过），effectRan 与 effectRanUnknown 均为 false，
//                          这条预留不再构成活围栏，后续合法决定不该被一次具名拒绝永久挡住。
function effectUnconfirmed(store, { commandId, decision, previewId, expectedPromotionRevision }, error, prefix, compensation = null) {
  // effectStarted 缺省按"可能已发生"处理：说不清自己有没有动过效果的一侧（例如早期注入式生效侧）
  // 一律保守留作待对账，只有明确回答 false 的才记为"一次都没碰"。
  const started = error?.effectStarted !== false;
  return unconfirmPreviewDecision(store, {
    commandId, decision, previewId, expectedPromotionRevision,
    phase: compensation?.status === 'RESTORED' ? 'COMPENSATED_FAILURE' : started ? prefix : `${prefix}_BEFORE_EFFECT`,
    reason: String(error?.message ?? error),
    effectRan: started, effectRanUnknown: started && compensation?.status !== 'RESTORED', effectReceipt: null, compensation,
  });
}

// 幂等先比主体与正文（与 19.1/19.2 同判）。重放返回收据行原文，业务结果由调用点按首次形状展开——
// WB-REPLAY-SHAPE：重放响应与首次响应同形（仅 replayed 不同），业务结果键不丢。
function replayOrThrow(store, { idempotencyKey, projectId, taskId, revision, actor, requestSha256 }) {
  const existing = store.db.prepare('SELECT command_id, project_id, task_id, revision, spec_digest, actor_kind, actor_id, request_sha256, effect_state, event_seq, result_json, recorded_at FROM task_commands WHERE idempotency_key = ?').get(idempotencyKey);
  if (!existing) return null;
  // 未落定的预留不算重放成功：上一次决定的真实效果可能已经发生（实例可能已被切走），
  // 同摘要幂等不等于这次安全——既不当已完成，也不盲目重做。
  const previousFailure = existing.result_json ? JSON.parse(existing.result_json) : null;
  if (existing.effect_state === 'UNCONFIRMED' && previousFailure?.compensation?.status === 'RESTORED') {
    if (existing.project_id !== projectId || existing.task_id !== taskId || existing.revision !== revision || existing.actor_kind !== actor.kind || existing.actor_id !== actor.id || existing.request_sha256 !== requestSha256) throw new StoreFailure('STORE_IDEMPOTENCY_CONFLICT', 'Compensated failure key belongs to a different command');
    throw new StoreFailure('PREVIEW_EFFECT_REFUSED', previousFailure.reason, { replayed: true, commandId: existing.command_id, failure: previousFailure });
  }
  if (PREVIEW_DECISION_UNSETTLED_STATES.includes(existing.effect_state)) {
    throw new StoreFailure('PREVIEW_DECISION_UNSETTLED', `幂等键 ${idempotencyKey} 的命令预留停在 ${existing.effect_state}（登记于 ${existing.recorded_at}）：真实效果是否已发生不可知，先按库里这条预留对账，不当成功也不重做`, { commandId: existing.command_id, recordedAt: existing.recorded_at, effectState: existing.effect_state });
  }
  if (existing.project_id !== projectId || existing.task_id !== taskId || existing.revision !== revision || existing.actor_kind !== actor.kind || existing.actor_id !== actor.id) {
    throw new StoreFailure('STORE_IDEMPOTENCY_CONFLICT', `幂等键 ${idempotencyKey} 已登记在 ${existing.project_id}/${existing.task_id}@${existing.revision}（主体 ${existing.actor_kind}:${existing.actor_id}），本次却是 ${projectId}/${taskId}@${revision}（主体 ${actor.kind}:${actor.id}）：同键不同主体不算重放`, { commandId: existing.command_id });
  }
  if (existing.request_sha256 !== requestSha256) {
    throw new StoreFailure('STORE_IDEMPOTENCY_CONFLICT', `幂等键 ${idempotencyKey} 已登记另一份正文（已有 ${existing.request_sha256}，本次 ${requestSha256}）：不重做副作用`, { commandId: existing.command_id });
  }
  return existing;
}

function registeredSpecDigest(store, { projectId, taskId, revision }) {
  const row = store.db.prepare('SELECT spec_digest AS digest FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
  if (!row) throw new StoreFailure(STORE.PRECONDITION, `目标 ${projectId}/${taskId}@${revision} 没有修订登记：没有这份事实就不落收据`);
  return row.digest;
}

function assertSubjectCurrent(store, { projectId, taskId, revision }) {
  const task = store.db.prepare('SELECT current_revision FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
  if (!task) throw new StoreFailure(STORE.PRECONDITION, `预览目标 ${taskId}（项目 ${projectId}）不存在：没有可推广/回退的任务`);
  if (task.current_revision !== revision) {
    throw new StoreFailure('STORE_REVISION_CONFLICT', `预览命令声明 revision=${revision}，库里当前修订是 ${task.current_revision}：预览指针只随当前修订决定`, { declared: revision, current: task.current_revision });
  }
  return task;
}

// 生效凭据核验（处理层这一道，领域写侧 previewPromotion 还会再独立复核）：
// ok 必须为真、kind 必须是真实生效通道、回执事件必须真的在库里且 attempt_id 指向目标 attempt——
// 凭据不是"信一下调用方的话"，而是回读它声称的那条见证事实。
function assertEffectReceipt(store, { effectReceipt, attemptId }) {
  if (!effectReceipt || effectReceipt.ok !== true) {
    throw new StoreFailure('PREVIEW_EFFECT_REFUSED', `宿主生效侧没有确认成功（${JSON.stringify(effectReceipt?.ok ?? null)}）：没有真实生效侧确认就不落指针、不落收据`, { effectReceipt: effectReceipt ?? null });
  }
  if (!EFFECT_KINDS.has(effectReceipt.kind)) {
    throw new StoreFailure('PREVIEW_EFFECT_REFUSED', `生效凭据类型 ${String(effectReceipt.kind)} 不认识：只登记 http／file／store 三类真实生效通道`);
  }
  const witness = store.db.prepare('SELECT seq, attempt_id, kind FROM events WHERE seq = ?').get(effectReceipt.receiptSeq);
  if (!witness || witness.attempt_id !== attemptId) {
    throw new StoreFailure('PREVIEW_RECEIPT_WITNESS_INVALID', `生效凭据指向的见证事件 ${JSON.stringify(effectReceipt.receiptSeq ?? null)} 不存在或不属于 attempt ${attemptId}：回执必须由生效侧真实写库，处理层回读核验不通过`, { witness: witness ?? null });
  }
  return witness;
}

async function callEffect(effect, context) {
  if (typeof effect !== 'function') {
    throw new StoreFailure('PREVIEW_EFFECT_NOT_ASSEMBLED', '此宿主未装配预览生效侧（previewEffect）：没有真实生效侧确认就不提供 promote／rollback，不伪造成功');
  }
  let receipt;
  try {
    receipt = await effect({ ...context });
  } catch (error) {
    // WB-PREVIEW-BOUNDARY-REPAIR：包一层具名错时把"效果有没有开始过"原样带过去。
    // 新记忆门保留具名错误；其他生效错误保持既有HTTP包装与effectStarted语义。
    if (error instanceof StoreFailure && String(error.code).startsWith('PREVIEW_MEMORY_')) throw error;
    const refusal = new StoreFailure('PREVIEW_EFFECT_REFUSED', `宿主生效侧执行失败：${String(error?.message ?? error)}`, { causedBy: error?.code ?? null });
    refusal.effectStarted = error?.effectStarted !== false;
    throw refusal;
  }
  return receipt;
}

// ── WB-0830 / WB-0900 可选可信预览记忆依赖门 ───────────────────────────────
// 依赖声明只来自可信宿主 previewAssembly.expectedFor（dispatch 已确保不读请求正文）——请求想自报放宽/加强一律无效。
// 门禁接进可信资格回调 qualificationFor：runPromotion 在「异步健康/内容/落地读取之后、真实角色切换之前」
// 会再次调本回调做资格重核，门禁就在那一道生效——覆盖「初门通过、异步读取期间记忆证据失效」的竞态，
// 在切换前具名拒而不是先切再补偿。
//   · 未声明依赖（memoryRequirement 缺或 required!==true）→ 直接放行，不强制任何 lag：不依赖记忆的普通推广不受影响。
//   · 声明依赖 → 在真实记忆端口（钉项目/projector，不能数值伪造）上 requireThroughSeq；
//       水位不足／缺口／未逐代核对一律具名拒 PREVIEW_MEMORY_WATERMARK_BEHIND，且 effectStarted=false
//       （门禁在角色切换之前，零副作用，不计入活围栏，不挡后续合法决定）。
//   · 缺真实端口或缺 requiredThroughSeq → 具名拒，不降级放行。
//   · 若「效果（角色切换）之后」记忆才失效：本门在落定事务内仍会经 qualificationFor 抛出，但那条拒绝由外层
//     SETTLE_REJECTED 接住、记 effectRan=true 的条件补偿——不一概 effectStarted=false。
function gatePreviewMemory({ memoryPort, memoryRequirement }) {
  if (!memoryRequirement || memoryRequirement.required !== true) return; // 不依赖记忆：不强制 lag
  if (!memoryPort || typeof memoryPort.requireThroughSeq !== 'function') {
    throw new StoreFailure('PREVIEW_MEMORY_GATE_NOT_ASSEMBLED', '宿主声明预览依赖记忆水位，但未装配真实记忆端口：不降级放行');
  }
  const seq = memoryRequirement.requiredThroughSeq;
  if (seq === null || seq === undefined) {
    throw new StoreFailure('PREVIEW_MEMORY_GATE_NO_SEQ', '宿主声明预览依赖记忆但缺 requiredThroughSeq：不降断言放行');
  }
  try {
    memoryPort.requireThroughSeq(seq, { action: 'preview-promotion', allowLag: false });
  } catch (error) {
    const refusal = new StoreFailure('PREVIEW_MEMORY_WATERMARK_BEHIND', `预览推广依赖记忆水位 throughSeq=${seq} 未满足（${error?.code ?? 'MEMORY_GATE'}）：${String(error?.message ?? '')}`, { causedBy: error?.code ?? null, throughSeq: seq });
    refusal.effectStarted = false; // 门禁在生效侧之前：零副作用，不计入活围栏
    throw refusal;
  }
}

// ── preview-promote ─────────────────────────────────────────────────────────
// 流：预检（当前修订／指针版本／attempt／产物身份）→ 幂等预检（重放不重跑生效侧）→ 宿主真实生效侧
// → 写事务（权威复查＋凭据回读核验＋既有 previewPromotion 领域写＋收据）。任何拒绝零新增。
export async function recordPreviewPromoteCommand(store, {
  idempotencyKey, projectId, taskId, revision, expectedPromotionRevision, attemptId, artifactId,
  requestText, actor, grantId = null, effect = null, qualificationFor = null,
  memoryRequirement = null, memoryPort = null,
}) {
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) throw new StoreFailure(STORE.PRECONDITION, `推广命令必须带非空 idempotencyKey，收到 ${JSON.stringify(idempotencyKey)}`);
  if (!projectId || !taskId) throw new StoreFailure(STORE.PRECONDITION, `推广命令必须带完整主体（project/task）`);
  if (!Number.isInteger(revision) || revision < 1) throw new StoreFailure(STORE.PRECONDITION, `推广命令的 revision 必须是 ≥1 的整数`);
  if (!Number.isInteger(expectedPromotionRevision) || expectedPromotionRevision < 0) throw new StoreFailure(STORE.PRECONDITION, `推广命令的 expectedPromotionRevision 必须是 ≥0 的整数`);
  if (typeof attemptId !== 'string' || !attemptId.trim() || typeof artifactId !== 'string' || !artifactId.trim()) {
    throw new StoreFailure(STORE.PRECONDITION, '推广命令必须带 attemptId 与 artifactId：产物身份挂在实际执行的 attempt 上');
  }
  if (!actor?.kind || !actor?.id) throw new StoreFailure(STORE.PRECONDITION, '推广命令的主体必须来自宿主会话（kind＋id）');
  const requestSha256 = sha256(String(requestText));
  const previewId = previewIdOf(taskId, projectId, revision);
  // 幂等预检在最前：同键同主体同正文＝重放，直接交回原收据——重放声明的是历史 expectedPromotionRevision，
  // 必须先按幂等键交回原收据，而不是被后来的指针版本预检误判成过期请求（重放也不重跑生效侧）。
  const preReplay = replayOrThrow(store, { idempotencyKey, projectId, taskId, revision, actor, requestSha256 });
  if (preReplay) return expandReplay(preReplay, 'promoted');
  // 读侧预检（惊动实例之前）：错修订／产物未提交这类事实先查清——过期与不合规请求永远不该惊动实例。
  assertSubjectCurrent(store, { projectId, taskId, revision });
  const attempt = store.db.prepare('SELECT attempt_id, task_id, project_id, revision FROM stage_attempts WHERE attempt_id = ?').get(attemptId);
  if (!attempt || attempt.task_id !== taskId || attempt.project_id !== projectId || attempt.revision !== revision) {
    throw new StoreFailure(STORE.PRECONDITION, `推广目标 attempt ${attemptId} 不在库里或不属于 ${projectId}/${taskId}@${revision}：不能替别的主体推广它的输出`);
  }
  const artifact = store.db.prepare('SELECT artifact_id, attempt_id, intent FROM artifact_refs WHERE artifact_id = ?').get(artifactId);
  if (!artifact || artifact.attempt_id !== attemptId) {
    throw new StoreFailure(STORE.PRECONDITION, `推广产物 ${artifactId} 不在库里或不属于 attempt ${attemptId}：不能替别的 attempt 推广它的输出`);
  }
  if (artifact.intent !== 'COMMITTED') {
    throw new StoreFailure(STORE.PRECONDITION, `推广产物 ${artifactId} 的意图是 ${artifact.intent}：未提交的输出不可见，预检就不惊动生效侧`);
  }
  // 决定权围栏：动真实生效侧之前先拿到这个指针的唯一决定权（库行，不是进程内互斥量）。
  // 拿不到＝已经有另一个决定正在走向生效侧：本次在碰实例之前就具名拒，不留"生效后被库拒"的分叉。
  if (typeof qualificationFor !== 'function') throw new StoreFailure('PREVIEW_QUALIFICATION_NOT_ASSEMBLED', '未装配可信候选资格读取，不能推广');
  const qualification = qualificationFor();
  const decision = { type: 'preview-promote', attemptId, artifactId };
  const claim = claimPreviewDecision(store, { idempotencyKey, projectId, taskId, revision, expectedPromotionRevision, previewId, requestSha256, actor, grantId, decision });
  let effectReceipt = null;
  try {
    // WB-0900：记忆依赖门已接进 qualificationFor（runPromotion 在「异步读取之后、角色切换之前」的资格重核
    // 那一道生效），此处不再单独前置门禁——避免「先切再补偿」，并确保失败时 effectStarted=false（零副作用）。
    effectReceipt = await callEffect(effect, { projectId, taskId, revision, attemptId, artifactId, expectedPromotionRevision, claimId: claim.commandId, assertQualification: qualificationFor });
  } catch (error) {
    // 效果可能已经发出但结果不可知：如实留一条未确认预留，不删行、不伪报成功。
    // WB-PREVIEW-BOUNDARY-REPAIR：只有"真的动过角色"的失败才算 effectRanUnknown；发生在动之前的那次拒绝
    // （内容不符／未拥有／健康未通过等）是一次都没碰，两者如实分开登记，后续决定不被无端挡住。
    effectUnconfirmed(store, { commandId: claim.commandId, decision, previewId, expectedPromotionRevision },
      error, 'EFFECT_FAILED', error.effectStarted !== false && typeof effect.compensate === 'function' ? await effect.compensate(claim.commandId) : null);
    throw error;
  }
  try {
    return withWriteTransaction(store, () => {
      // 权威复查（事务内）：决定权仍在我手、当前修订、指针版本全部重读。
      assertClaimHeld(store, { commandId: claim.commandId });
      // WB-0900：记忆依赖门经 qualificationFor 在切换前（含异步窗口内失效的那一道）已核；落定事务内再借
      // qualificationFor 复核实资格身份。若「效果之后」记忆才失效，本回调抛出的拒绝会落到外层 SETTLE_REJECTED，
      // 由既有条件补偿记 effectRan=true（不一概 effectStarted=false），与 WB-PREVIEW-BOUNDARY-REPAIR 一致。
      const settledQualification = qualificationFor();
      if (JSON.stringify(settledQualification) !== JSON.stringify(qualification)) throw new StoreFailure('PREVIEW_QUALIFICATION_CHANGED', '推广期间候选资格身份发生变化，不能落定旧决定');
      assertSubjectCurrent(store, { projectId, taskId, revision });
      const versionNow = previewPointerVersion(store, { projectId, taskId, revision });
      if (versionNow !== expectedPromotionRevision) {
        throw new StoreFailure('STORE_PROMOTION_REVISION_CONFLICT', `写入时指针决定版本已是 ${versionNow}（声明 ${expectedPromotionRevision}）：并发决定在前，本次拒绝且不落任何行`, { declared: expectedPromotionRevision, current: versionNow });
      }
      assertEffectReceipt(store, { effectReceipt, attemptId });
      const fromVisibility = store.db.prepare('SELECT visibility FROM preview_instances WHERE preview_id = ?').get(previewId)?.visibility ?? 'NONE';
      // 12.4「记录 old/new pointer」：oldPointer＝这次落笔之前真正有权威的那一行（没有＝第一次点亮），
      // 必须在 previewPromotion 写之前取——写完账本最新一列就是这一次自己的决定了。
      const pointerBefore = currentPointerRow(store, { projectId, taskId, revision });
      const promotion = previewPromotion(store, { attemptId, artifactId, receiptSeq: effectReceipt.receiptSeq, receiptPath: effectReceipt.receiptPath ?? null, fromVisibility, toVisibility: 'CURRENT', effectReceipt });
      const promotedEvent = store.db.prepare("SELECT seq FROM events WHERE kind = 'preview.promoted' AND json_extract(payload_json, '$.promotionId') = ? ORDER BY seq DESC LIMIT 1").get(promotion.promotionId);
      if (!promotedEvent) throw new StoreFailure(STORE.PRECONDITION, `推广 ${promotion.promotionId} 找不到 preview.promoted 事件见证：没有见证就不落收据`);
      const oldPointer = pointerOf(pointerBefore);
      const newPointer = { promotionId: promotion.promotionId, attemptId, artifactId, visibility: 'CURRENT' };
      const outcome = { qualification, promotionId: promotion.promotionId, previewId: promotion.previewId, attemptId, artifactId, visibility: 'CURRENT', fromVisibility, oldPointer, newPointer, pointerVersion: versionNow + 1, receiptSeq: effectReceipt.receiptSeq, receiptPath: effectReceipt.receiptPath ?? null, effectKind: effectReceipt.kind, effectInstance: effectReceipt.instanceId ?? null, claimId: claim.commandId };
      settlePreviewDecision(store, { commandId: claim.commandId, eventSeq: promotedEvent.seq, outcome });
      return { replayed: false, commandId: claim.commandId, effectState: 'APPLIED', eventSeq: promotedEvent.seq, specDigest: claim.specDigest, promoted: outcome };
    }, { label: 'recordPreviewPromoteCommand' });
  } catch (error) {
    // 走到这里说明效果已经真实发出（实例可能已被切走）：如实记未确认并留在库里，不宣称零副作用。
    unconfirmPreviewDecision(store, { commandId: claim.commandId, decision, previewId, expectedPromotionRevision, phase: 'SETTLE_REJECTED', reason: String(error?.message ?? error), effectRan: true, effectRanUnknown: false, effectReceipt, compensation: typeof effect.compensate === 'function' ? await effect.compensate(claim.commandId) : null });
    throw error;
  }
}

// ── preview-rollback ────────────────────────────────────────────────────────
// 12.4／12.5 的真回退语义（WB-PREVIEW-PRODUCTION-HOST 修正）：
//   回退＝把稳定入口重新指到「账本上前一合法目标」那一版，而不是把当前目标标成 CANDIDATE 就宣称回到历史版本——
//   后者只是撤下当前预览（也就是所谓的"没有预览可看"），前者才是"回到上一版"，也才能与 12.5
//   「缺可用前版则显示不可用」对齐。
// · 目标只由账本解析（previousLegalTarget 从持久化决定账本里往前找最近一条指向另一个 attempt 的 CURRENT 决定），
//   载荷报不出自己的回退目标；解析不到就具名拒 PREVIEW_ROLLBACK_NO_TARGET，零新增、当前预览原样保留。
// · 目标仍旧必须是真实可服的那一版：COMMITTED 产物＋命令层先行取得决定权围栏，之后由真实生效侧负责把它照亮——
//   实例此刻已登记且仍归本进程保活管理所有、健康探测按拥有权协议现发质询通过、稳定入口实际答的就是它、字节摘要与登记相符；
//   任何一条不成立都是具名拒（落到 UNCONFIRMED 对账行），不盲目重做、不宣称成功。
// · 写侧仍走既有 previewPromotion（CURRENT 只能由一次带回执的晋升给出），并额外在事件面登记 preview.rolledback
//   ——事件里带 old/new pointer 与回执序号，读侧才能区分"这是一次真回退"而不是又一次推广。
// · 账本照常加一行（版本 +1），历史不抹：回退不是删除上一次决定，而是在它之后追加一个新决定。
export async function recordPreviewRollbackCommand(store, {
  idempotencyKey, projectId, taskId, revision, expectedPromotionRevision,
  requestText, actor, grantId = null, effect = null,
}) {
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) throw new StoreFailure(STORE.PRECONDITION, `回退命令必须带非空 idempotencyKey，收到 ${JSON.stringify(idempotencyKey)}`);
  if (!projectId || !taskId) throw new StoreFailure(STORE.PRECONDITION, `回退命令必须带完整主体（project/task）`);
  if (!Number.isInteger(revision) || revision < 1) throw new StoreFailure(STORE.PRECONDITION, `回退命令的 revision 必须是 ≥1 的整数`);
  if (!Number.isInteger(expectedPromotionRevision) || expectedPromotionRevision < 0) throw new StoreFailure(STORE.PRECONDITION, `回退命令的 expectedPromotionRevision 必须是 ≥0 的整数`);
  if (!actor?.kind || !actor?.id) throw new StoreFailure(STORE.PRECONDITION, '回退命令的主体必须来自宿主会话（kind＋id）');
  const requestSha256 = sha256(String(requestText));
  const previewId = previewIdOf(taskId, projectId, revision);
  // 幂等预检在最前（与 promote 同理）：重放声明历史版本，先交回原收据，不被指针版本预检误判。
  const preReplay = replayOrThrow(store, { idempotencyKey, projectId, taskId, revision, actor, requestSha256 });
  if (preReplay) return expandReplay(preReplay, 'rolledBack');
  assertSubjectCurrent(store, { projectId, taskId, revision });
  const versionBefore = previewPointerVersion(store, { projectId, taskId, revision });
  if (versionBefore !== expectedPromotionRevision) {
    throw new StoreFailure('STORE_PROMOTION_REVISION_CONFLICT', `回退声明 expectedPromotionRevision=${expectedPromotionRevision}，库里指针决定版本是 ${versionBefore}：过期请求不覆盖较新决定`, { declared: expectedPromotionRevision, current: versionBefore, previewId });
  }
  const current = currentPointerRow(store, { projectId, taskId, revision });
  if (!current) throw new StoreFailure('PREVIEW_NOTHING_PROMOTED', `预览指针 ${previewId} 从未决定过（版本 0）：没有可回退的当前预览`);
  if (current.to_visibility !== 'CURRENT') throw new StoreFailure('PREVIEW_NOTHING_PROMOTED', `预览指针 ${previewId} 当前不在 CURRENT（最近一次决定是 ${current.to_visibility}）：没有正被指着的预览可回退`);
  // 真回退目标（12.4 old/new pointer 的用场）：找不到就具名拒——
  // "把 CURRENT 撤成 CANDIDATE"不是回退到历史版本，那样算的话回退成功与否永远无法被检验。
  const previous = previousLegalTarget(store, { projectId, taskId, revision, current });
  if (!previous) {
    throw new StoreFailure('PREVIEW_ROLLBACK_NO_TARGET', `预览指针 ${previewId} 的账本里没有前一合法目标（当前 ${current.promotion_id} 指向 attempt ${current.attempt_id}）：无可回退目标就具名拒，不把当前预览撤成 CANDIDATE 冒充已回到历史版本；本次零新增、当前状态原样保留`, { previewId, current: pointerOf(current) });
  }
  const previousArtifact = store.db.prepare('SELECT artifact_id, attempt_id, intent FROM artifact_refs WHERE artifact_id = ?').get(previous.artifact_id);
  if (!previousArtifact || previousArtifact.intent !== 'COMMITTED') {
    throw new StoreFailure(STORE.PRECONDITION, `前一合法目标的产物 ${previous.artifact_id} 已不是 COMMITTED（${previousArtifact?.intent ?? '不在库里'}）：不可见的那一版不能作为回退目标`, { attemptId: previous.attempt_id, artifactId: previous.artifact_id });
  }
  const oldPointer = pointerOf(current);
  const newPointer = { attemptId: previous.attempt_id, artifactId: previous.artifact_id, visibility: 'CURRENT', promotionId: previous.promotion_id };
  // 同一个决定权围栏：回退也是"走向真实生效侧"的决定，不能与另一个决定同时跑。
  const decision = { type: 'preview-rollback', attemptId: current.attempt_id, artifactId: current.artifact_id, promotionId: current.promotion_id, toAttemptId: previous.attempt_id, toArtifactId: previous.artifact_id };
  const claim = claimPreviewDecision(store, { idempotencyKey, projectId, taskId, revision, expectedPromotionRevision, previewId, requestSha256, actor, grantId, decision });
  let effectReceipt = null;
  try {
    // 生效侧拿到的 target 就是账本解析出的前一合法目标：它负责"把它真的照亮"，不是让它自己高兴地标个 CANDIDATE。
    effectReceipt = await callEffect(effect, { projectId, taskId, revision, attemptId: current.attempt_id, artifactId: current.artifact_id, expectedPromotionRevision, claimId: claim.commandId, current: oldPointer, target: { attemptId: previous.attempt_id, artifactId: previous.artifact_id } });
  } catch (error) {
    effectUnconfirmed(store, { commandId: claim.commandId, decision, previewId, expectedPromotionRevision, claim },
      error, 'EFFECT_FAILED', error.effectStarted !== false && typeof effect.compensate === 'function' ? await effect.compensate(claim.commandId) : null);
    throw error;
  }
  try {
    return withWriteTransaction(store, () => {
      assertClaimHeld(store, { commandId: claim.commandId });
      assertSubjectCurrent(store, { projectId, taskId, revision });
      const versionNow = previewPointerVersion(store, { projectId, taskId, revision });
      if (versionNow !== expectedPromotionRevision) {
        throw new StoreFailure('STORE_PROMOTION_REVISION_CONFLICT', `写入时指针决定版本已是 ${versionNow}（声明 ${expectedPromotionRevision}）：并发决定在前，本次拒绝且不落任何行`, { declared: expectedPromotionRevision, current: versionNow });
      }
      // 回退目标必须还是围栏取到的那一条晋升：围栏期间被换掉就具名拒，不回退别人的决定。
      const stillCurrent = currentPointerRow(store, { projectId, taskId, revision });
      if (!stillCurrent || stillCurrent.promotion_id !== current.promotion_id) {
        throw new StoreFailure('PREVIEW_ROLLBACK_TARGET_MOVED', `回退目标已不是取得决定权时的那条晋升（原 ${current.promotion_id}，现 ${stillCurrent?.promotion_id ?? '无'}）：不撤下别的决定`, { claimed: current.promotion_id, current: stillCurrent?.promotion_id ?? null });
      }
      // 回执必须属于"被点亮的那一版"：回退的见证是前一目标此刻的健康事实，不是当前那一版的旧见证。
      assertEffectReceipt(store, { effectReceipt, attemptId: previous.attempt_id });
      const promotion = previewPromotion(store, { attemptId: previous.attempt_id, artifactId: previous.artifact_id, receiptSeq: effectReceipt.receiptSeq, receiptPath: effectReceipt.receiptPath ?? null, fromVisibility: stillCurrent.to_visibility, toVisibility: 'CURRENT', effectReceipt });
      const rollbackId = `promo-rb-${crypto.randomBytes(8).toString('hex')}`;
      // 回退这件事要在事件面单独落一条：只凭一次 promotion 看不出"这是一次回退"，
      // 而 12.4 要求的 old/new pointer 与真实回执正是这条事件的正文。
      const rollbackSeq = emit(store, { attemptId: previous.attempt_id, projectId, taskId, revision, kind: 'preview.rolledback', payload: { rollbackId, promotionId: promotion.promotionId, previewId: promotion.previewId, oldPointer, newPointer: { ...newPointer, promotionId: promotion.promotionId }, receiptSeq: effectReceipt.receiptSeq, effectKind: effectReceipt.kind, restoredFrom: previous.promotion_id } });
      const outcome = { rollbackId, promotionId: promotion.promotionId, previewId: promotion.previewId, oldPointer, newPointer: { ...newPointer, promotionId: promotion.promotionId }, restored: true, visibility: 'CURRENT', pointerVersion: versionNow + 1, receiptSeq: effectReceipt.receiptSeq, receiptPath: effectReceipt.receiptPath ?? null, effectKind: effectReceipt.kind, effectInstance: effectReceipt.instanceId ?? null, claimId: claim.commandId };
      settlePreviewDecision(store, { commandId: claim.commandId, eventSeq: rollbackSeq, outcome });
      return { replayed: false, commandId: claim.commandId, effectState: 'APPLIED', eventSeq: rollbackSeq, specDigest: claim.specDigest, rolledBack: outcome };
    }, { label: 'recordPreviewRollbackCommand' });
  } catch (error) {
    unconfirmPreviewDecision(store, { commandId: claim.commandId, decision, previewId, expectedPromotionRevision, phase: 'SETTLE_REJECTED', reason: String(error?.message ?? error), effectRan: true, effectRanUnknown: false, effectReceipt, compensation: typeof effect.compensate === 'function' ? await effect.compensate(claim.commandId) : null });
    throw error;
  }
}

// 重放展开：业务结果按首次形状回到 promoted／rolledBack 键（WB-REPLAY-SHAPE）。
function expandReplay(replayed, key) {
  return { replayed: true, commandId: replayed.command_id, effectState: replayed.effect_state, eventSeq: replayed.event_seq, specDigest: replayed.spec_digest, [key]: replayed.result_json ? JSON.parse(replayed.result_json) : null };
}

// ── workbench 派发 ──────────────────────────────────────────────────────────
// 与六类既有命令同一闸（主体来自宿主会话、grant 使用点复验、动作各归其位）；
// 生效凭据绝不由载荷提供；宿主未装配 previewEffect 时具名拒。
export async function dispatchPreviewCommand(body, host, projectId, grantFor, issuerRegistry, resolveSourceRef) {
  const { store, previewEffect } = host.service;
  const action = PREVIEW_PROMOTE_ACTIONS[body.type];
  if (body.effectReceipt !== undefined) {
    throw new WorkbenchFailure(WORKBENCH.WRITE, '生效凭据只能由宿主装配的真实生效侧产生：不接受载荷自报 effectReceipt');
  }
  if (!previewEffect || typeof previewEffect[body.type] !== 'function') {
    throw new WorkbenchFailure(WORKBENCH.WRITE, `此宿主未装配预览生效侧（previewEffect.${body.type}）：没有真实生效侧确认就不提供 ${body.type}，不伪造成功`);
  }
  const target = { projectId, taskId: body.taskId, revision: body.revision, attemptId: body.attemptId, artifactId: body.artifactId };
  const expected = body.type === 'preview-promote' && typeof host.service.previewExpectedFor === 'function'
    ? structuredClone(host.service.previewExpectedFor(target)) : null;
  // WB-0830（可选可信预览记忆依赖门）：依赖声明只来自可信宿主的 previewAssembly.expectedFor，
  // 绝不读请求正文——请求想自报放宽/加强一律无效。门禁在真实记忆端口（钉项目/projector）上逐代核对。
  const memoryRequirement = body.type === 'preview-promote' && expected?.memoryRequirement ? expected.memoryRequirement : null;
  const memoryPort = body.type === 'preview-promote' ? (host.service.memory ?? null) : null;
  if (body.type === 'preview-promote' && !expected) throw new WorkbenchFailure(WORKBENCH.WRITE, '未装配可信候选/矩阵/来源预期身份，不能推广');
  const checkAuthorization = () => checkGrant(grantFor(body.grantId), {
    subject: host.subject, action, scope: [`project:${projectId}`],
    candidateScope: { projectId, taskId: body.taskId, revision: body.revision, ...(expected ? { candidateId: expected.candidateId } : {}) },
    issuerRegistry, resolveSourceRef,
  });
  checkAuthorization();
  const qualificationFor = expected ? () => {
    if (JSON.stringify(host.service.previewExpectedFor(target)) !== JSON.stringify(expected)) throw new StoreFailure('PREVIEW_QUALIFICATION_CHANGED', '可信宿主的预期身份已改变，需重新发起决定');
    checkAuthorization();
    const result = previewQualification(store, target, expected);
    checkAuthorization();
    // WB-0900：可选可信预览记忆依赖门接进可信资格回调——runPromotion 在「异步健康/内容/落地读取之后、
    // 真实角色切换之前」会再次调本回调做资格重核，门禁就在那一道生效：依赖记忆的候选若在该异步窗口内记忆
    // 证据失效，必须在切换前具名拒（effectStarted=false，零副作用），而不是先切再补偿。门禁只认宿主声明
    // 的 memoryRequirement，不读请求正文；声明依赖但缺真实端口／缺 requiredThroughSeq 一律具名拒，不降级放行。
    gatePreviewMemory({ memoryPort, memoryRequirement });
    return result;
  } : null;
  const grant = grantFor(body.grantId);
  const requestText = JSON.stringify({
    type: body.type, idempotencyKey: body.idempotencyKey, taskId: body.taskId, revision: body.revision,
    expectedPromotionRevision: body.expectedPromotionRevision,
    ...(body.type === 'preview-promote' ? { attemptId: body.attemptId, artifactId: body.artifactId } : {}),
  });
  const common = { idempotencyKey: body.idempotencyKey, projectId, taskId: body.taskId, revision: body.revision, expectedPromotionRevision: body.expectedPromotionRevision, requestText, actor: host.subject, grantId: grant.grantId, effect: previewEffect[body.type], qualificationFor };
  const receipt = body.type === 'preview-promote'
    ? await recordPreviewPromoteCommand(store, { ...common, attemptId: body.attemptId, artifactId: body.artifactId, memoryRequirement, memoryPort })
    : await recordPreviewRollbackCommand(store, common);
  return { status: 200, body: { ok: true, type: body.type, result: { ...receipt, grantId: grant.grantId, actor: host.subject } } };
}
