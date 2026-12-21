// 5.4/5.5：代次（epoch）与写权 fencing、心跳、进程组所有权与重启对账。
// 规则是"当前写权只有一个持有者"：旧代次的迟到结果、旧 finally 清理都不能撤销新代次的权利或删除其输出。
//
// ROOT G5 早审 G5-E02／E03／E04 纠偏：
// · 每一次权威写入（认领／心跳／落定／结束写权／清理／取消）都在同一条条件事务里比对
//   主体（project/task/revision/attempt）＋ expectedRevision ＋ 代次 ＋ 持有者 ＋ 是否被撤销，
//   不用"先查一次、下一次事务无条件改"这种两段式；
// · 心跳过期不是接管理由，只是调查触发：接管必须有一段已成立的撤销证据；
// · 单位统一用毫秒；进程身份来自登记过且实测相符的 pid＋启动时间＋命令行标识，缺任一项都不算可终止；
// · 清理只动本 attempt、本代次的私有输出根，物理上就到不了后继代次的目录。
import crypto from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { StoreFailure, STORE, ATTEMPT_STATES, attemptRow, commitTransition, readTask, withWriteTransaction } from './store.mjs';
import { emit } from './events.mjs';

export const FENCE = Object.freeze({
  STALE_EPOCH: 'FENCE_STALE_EPOCH',
  ACTIVE_OWNER: 'FENCE_ACTIVE_OWNER',
  NOT_CLAIMED: 'FENCE_NOT_CLAIMED',
  OWNERSHIP_UNVERIFIED: 'PROCESS_OWNERSHIP_UNVERIFIED',
  REVOCATION_REQUIRED: 'FENCE_REVOCATION_REQUIRED',
  IDENTITY_UNAVAILABLE: 'PROCESS_IDENTITY_UNAVAILABLE',
});

const nowIso = () => new Date().toISOString();
const msAge = iso => Date.now() - new Date(iso).getTime();

export const currentEpoch = (store, attemptId) => attemptRow(store, attemptId)?.epoch ?? null;

const taskRevision = (store, attempt) => readTask(store.db, attempt.task_id, attempt.project_id)?.current_revision ?? null;

function requireSubject(store, attempt, { projectId, taskId, revision, label }) {
  if (!attempt) throw new StoreFailure(STORE.PRECONDITION, `${label} 需要真实 attempt`);
  if (projectId !== attempt.project_id || taskId !== attempt.task_id || revision !== attempt.revision) {
    throw new StoreFailure(STORE.PRECONDITION, `${label} 声明的主体 ${projectId}/${taskId}@${revision} 与库里 attempt 的 ${attempt.project_id}/${attempt.task_id}@${attempt.revision} 不一致：不吃独立给的主体`, { observed: { projectId: attempt.project_id, taskId: attempt.task_id, revision: attempt.revision } });
  }
}

// 5.4 就绪领取（claim-readiness）：认领交出写权之前，在同一条事务内核验"适用条件"。
// 权威按 (store, projectId/taskId/revision) 作用域装配（attachClaimReadiness），没有全局单例：
// 上一版只有可选的全局注入 API、生产无人调用且默认落到 NOT_ENFORCED，等于缺口没修。
// 认领请求不许自带或替换验证器；任何一类拿不到现成权威来源就阻断（FENCE_CLAIM_AUTHORITY_MISSING），
// 不接受调用方递来的布尔，不为凑数发明登记表，未装配也不冒充 READY。
export const READINESS_KINDS = Object.freeze(['taskDependencies', 'packCapability', 'resources']);
export const FENCE_READINESS = Object.freeze({
  NOT_READY: 'FENCE_CLAIM_NOT_READY',
  AUTHORITY: 'FENCE_CLAIM_AUTHORITY_MISSING',
  FACT_MISSING: 'FENCE_CLAIM_FACT_MISSING',
  FACT_STALE: 'FENCE_CLAIM_FACT_STALE',
});
// 4.3 已签收的规矩：文件 I/O、Pack 调用、浏览器检查都不占写事务。
// 所以"事实"在事务外形成（装载 Pack＝哈希整个目录、宿主程序探测都是重型动作），事务内只核这份事实
// 与当前库里的依赖登记、attempt 代次、任务修订、作用域没有漂移，核过才交写权。
// 事实是一次性的：被消费过或对应状态已变，就按 FENCE_CLAIM_FACT_STALE 拒——旧缓存永远不等于实时 READY。
export const READINESS_FACT_SCHEMA = 'yondesign.claim-readiness-fact/v1';
const factsByStore = new WeakMap();

const sha256Of = value => crypto.createHash('sha256').update(String(value)).digest('hex');

// 依赖版本只从库里算（事务内外同一个函数，两边才算得同一个东西）：
// 这一档修订登记的规格摘要＋规格正文摘要 ＋ 本主体之外已提交产物的身份集合；没有规格登记时返回 null＝没有可实现的来源。
// 带上 task_spec_json 本身是为了让"探测之后规格正文被改动"也能在事务内被算成漂移，而不是只认那个摘要列。
export function claimDependencyVersion(store, { projectId, taskId, revision, attemptId }) {
  const registered = store.db.prepare('SELECT spec_digest, task_spec_json FROM revisions WHERE project_id = ? AND task_id = ? AND revision = ?')
    .get(projectId, taskId, revision);
  if (!registered) return null;
  const delivered = store.db.prepare(`SELECT r.attempt_id, r.logical_path, r.digest FROM artifact_refs r
    JOIN stage_attempts a ON a.attempt_id = r.attempt_id
    WHERE r.intent = 'COMMITTED' AND a.project_id = ? AND a.task_id = ? AND a.revision = ? AND r.attempt_id <> ?
    ORDER BY r.attempt_id, r.logical_path`).all(projectId, taskId, revision, attemptId);
  return sha256Of([
    registered.spec_digest,
    sha256Of(String(registered.task_spec_json)),
    ...delivered.map(row => `${row.attempt_id}|${row.logical_path}|${row.digest ?? ''}`),
  ].join('|'));
}

export function recordClaimReadinessFact(store, fact) {
  if (!store?.db) throw new StoreFailure(FENCE_READINESS.AUTHORITY, '就绪事实必须记在已打开的 RunStore 上：没有 store 就没有作用域');
  if (!fact || typeof fact !== 'object' || fact.schema !== READINESS_FACT_SCHEMA) {
    throw new StoreFailure(FENCE_READINESS.FACT_STALE, `就绪事实的 schema 必须是 ${READINESS_FACT_SCHEMA}，收到 ${fact?.schema ?? 'null'}`);
  }
  const target = requireScope(fact.scope);
  if (!factsByStore.has(store)) factsByStore.set(store, new Map());
  factsByStore.get(store).set(scopeKey(target), fact);
  return factSummary(fact);
}

const factSummary = fact => (fact
  ? { recorded: true, factId: fact.factId, scope: fact.scope, attemptId: fact.attemptId, capability: fact.capability, verdict: fact.verdict, probedAt: fact.probedAt, consumedAt: fact.consumedAt ?? null }
  : { recorded: false, factId: null, verdict: null, consumedAt: null });

export function claimReadinessFact(store, scope) {
  if (!store?.db) return null;
  const target = requireScope(scope);
  return factsByStore.get(store)?.get(scopeKey(target)) ?? null;
}

// 事务内的核验：只用 SQL 读库，一次盘上 I/O 都不许发生。
// 两种"这份事实不能用"分开说：这一档作用域装了来源却还没探测（FACT_MISSING）；
// 以及事实相对当前库状态漂移（FACT_STALE）。一次探测之所以只交一代写权，是因为消费它的那次认领
// 必然推进代次——旧事实下一次再用时先撞上代次漂移，不需要额外的"已消费"分支。
function consumeClaimReadinessFact(store, { attemptId, projectId, taskId, revision, capability, epoch, currentRevision, hasSources }) {
  const scope = { projectId, taskId, revision };
  const fact = factsByStore.get(store)?.get(scopeKey(scope)) ?? null;
  if (!fact) {
    return {
      code: hasSources ? FENCE_READINESS.FACT_MISSING : null,
      verdict: hasSources ? 'FACT_MISSING' : 'NOT_ENFORCED', scope, checks: [],
      reason: hasSources
        ? `作用域 ${projectId}/${taskId}@${revision} 装了权威来源，但事务外还没有形成事实：认领不能凭空核，也不能拿旧缓存当实时 READY`
        : `作用域 ${projectId}/${taskId}@${revision} 既没有来源也没有事实：这一档不参与放行判定，也不冒充已核`,
    };
  }
  const drift = [];
  if (fact.attemptId !== attemptId) drift.push(`事实是为 attempt ${fact.attemptId} 探的，现在要认领的是 ${attemptId}`);
  if (fact.capability !== capability) drift.push(`事实探的是 capability '${fact.capability}'，现在要跑 '${capability}'`);
  if (fact.subject.epoch !== epoch) drift.push(`事实拍下的是第 ${fact.subject.epoch} 代，库里已是第 ${epoch} 代`);
  if (fact.subject.currentRevision !== currentRevision) drift.push(`事实拍下当前修订 ${fact.subject.currentRevision}，库里已是 ${currentRevision}`);
  const liveDependencyVersion = claimDependencyVersion(store, { projectId, taskId, revision, attemptId });
  if (fact.dependencyVersion !== liveDependencyVersion) drift.push(`库里的依赖登记在探测之后变了（探测 ${String(fact.dependencyVersion).slice(0, 12)}…，当前 ${String(liveDependencyVersion).slice(0, 12)}…）`);
  if (drift.length) {
    return { code: FENCE_READINESS.FACT_STALE, verdict: 'FACT_STALE', scope, factId: fact.factId, checks: [{ kind: 'factFreshness', state: 'FACT_STALE', reason: drift.join('；') }], reason: drift.join('；') };
  }
  if (fact.verdict !== 'READY') {
    return { code: fact.verdict === 'AUTHORITY_MISSING' ? FENCE_READINESS.AUTHORITY : FENCE_READINESS.NOT_READY, verdict: fact.verdict, scope, factId: fact.factId, checks: fact.checks, missing: fact.missing ?? [], blocked: fact.blocked ?? [] };
  }
  return { code: null, verdict: 'READY', scope, factId: fact.factId, checks: fact.checks, fact };
}
export const READINESS_CONTRACT = '最小契约：真实入口在进入认领之前，按 (RunStore, projectId/taskId/revision) 装配三类读取器；'
  + '每个读取器 (context) => ({ available: boolean, source: 非空字符串, detail: string|null }) 或 ({ noAuthority: true, reason })。'
  + '来源必须是现成的可信配置：RunStore 登记的 TaskSpec 与已提交产物／已装载 Pack 的 manifest.capabilities／manifest.requires.programs 的宿主实查。'
  + '不接受调用方布尔、不接受 {ready:true} 这类自述；任何一类没有权威来源就阻断（FENCE_CLAIM_AUTHORITY_MISSING），不默认通过，也不写成 READY。';

// 作用域挂在 store 对象本身（WeakMap）：换一座库就换一份权威，装配不会泄漏到别的 store；
// 同一座库里再按主体分键：给 t1@1 装配的权威拿不到 t2@7 的认领。
const readinessByStore = new WeakMap();
const scopeKey = ({ projectId, taskId, revision }) => `${projectId}\u0000${taskId}\u0000${revision}`;

function requireScope(scope) {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) {
    throw new StoreFailure(FENCE_READINESS.AUTHORITY, `就绪领取的作用域必须是 {projectId, taskId, revision}，收到 ${JSON.stringify(scope) ?? 'null'}：不允许通配或缺省作用域（那正是跨任务泄漏的入口）`);
  }
  if (typeof scope.projectId !== 'string' || !scope.projectId || typeof scope.taskId !== 'string' || !scope.taskId || !Number.isInteger(scope.revision)) {
    throw new StoreFailure(FENCE_READINESS.AUTHORITY, `就绪领取的作用域不完整（projectId／taskId 要非空字符串，revision 要整数），收到 ${JSON.stringify(scope)}`);
  }
  return { projectId: scope.projectId, taskId: scope.taskId, revision: scope.revision };
}

function validateAuthority(authority) {
  if (typeof authority !== 'object' || authority === null || Array.isArray(authority)) {
    throw new StoreFailure(FENCE_READINESS.AUTHORITY, `就绪领取的权威来源必须是"每类一个读取器"的对象，收到 ${JSON.stringify(authority) ?? 'null'}：${READINESS_CONTRACT}`);
  }
  const unknown = Object.keys(authority).filter(key => !READINESS_KINDS.includes(key));
  if (unknown.length) throw new StoreFailure(FENCE_READINESS.AUTHORITY, `就绪领取不认识的权威来源种类 ${unknown.join('、')}（只有 ${READINESS_KINDS.join('、')}；不发明新种类）`);
  for (const kind of READINESS_KINDS) {
    const reader = authority[kind];
    if (reader !== undefined && typeof reader !== 'function') {
      throw new StoreFailure(FENCE_READINESS.AUTHORITY, `${kind} 的权威来源必须是读取器，收到 ${JSON.stringify(reader)}：调用方布尔不是校验（${READINESS_CONTRACT}）`);
    }
  }
  return { ...authority };
}

export function attachClaimReadiness(store, scope, authority, binding = null, options = {}) {
  if (!store?.db) throw new StoreFailure(FENCE_READINESS.AUTHORITY, '就绪领取必须装配在已打开的 RunStore 上：没有 store 就没有作用域，也不接受全局兜底');
  const target = requireScope(scope);
  const readers = validateAuthority(authority);
  if (!readinessByStore.has(store)) readinessByStore.set(store, new Map());
  const scopes = readinessByStore.get(store);
  const key = scopeKey(target);
  const identity = JSON.stringify(binding ?? { readerKeys: READINESS_KINDS.filter(kind => typeof readers[kind] === 'function') });
  const existing = scopes.get(key);
  if (existing && existing.identity !== identity) {
    // 显式重新探测（真实入口每次认领前都会做一次）允许换绑定：新事实与旧事实的差别由依赖版本／代次漂移检查兜住。
    // 不在探测路径上的直接装配不许悄悄换 Pack——那才是"覆盖正在核的那一份"。
    if (!options.replace) throw new StoreFailure(FENCE_READINESS.AUTHORITY, `作用域 ${target.projectId}/${target.taskId}@${target.revision} 已装配另一份就绪领取权威（现 ${shortIdentity(existing.identity)}，新 ${shortIdentity(identity)}）：换权威要显式 detach 或走重新探测（probeClaimReadiness），不在认领链上悄悄换 Pack`, { existing: existing.identity, requested: identity });
  }
  const record = { readers, scope: target, at: nowIso(), identity, binding: binding ?? null, attachmentId: `cr-${crypto.randomBytes(5).toString('hex')}` };
  scopes.set(key, record);
  return authoritySummary(record);
}

const shortIdentity = value => {
  const text = String(value);
  return text.length <= 96 ? text : `${text.slice(0, 96)}…`;
};

export function detachClaimReadiness(store, scope) {
  const target = requireScope(scope);
  const scopes = readinessByStore.get(store);
  const had = scopes ? scopes.delete(scopeKey(target)) : false;
  return { detached: had, scope: target, remainingScopes: scopes ? scopes.size : 0 };
}

const authoritySummary = record => (record
  ? { installed: true, at: record.at, attachmentId: record.attachmentId, scope: record.scope, binding: record.binding ?? null, kinds: READINESS_KINDS.filter(kind => typeof record.readers[kind] === 'function') }
  : { installed: false, at: null, attachmentId: null, binding: null, kinds: [] });

export function claimReadinessAuthority(store = null, scope = null) {
  if (!store?.db) return { ...authoritySummary(null), scopes: 0, reason: '没有 store 就没有作用域' };
  const scopes = readinessByStore.get(store);
  if (!scope) return { ...authoritySummary(null), scopes: scopes ? scopes.size : 0, reason: '只问这座库上装配了几个作用域' };
  const target = requireScope(scope);
  return { ...authoritySummary(scopes?.get(scopeKey(target)) ?? null), scopes: scopes ? scopes.size : 0 };
}

function checkOne(kind, reader, context) {
  if (typeof reader !== 'function') return { kind, state: 'NO_AUTHORITY', reason: `${kind} 没有现成权威来源` };
  let observed = null;
  try { observed = reader(context); } catch (error) { return { kind, state: 'NO_AUTHORITY', reason: `${kind} 的权威来源读取失败：${String(error?.message ?? error).split('\n')[0]}` }; }
  // 读取器自己声明"这一类在本部署里没有可实现的权威来源"：那是阻断，不是"没报问题"，也不是 READY。
  if (observed?.noAuthority === true) return { kind, state: 'NO_AUTHORITY', reason: `${kind} 没有可实现的权威来源：${observed.reason ?? '未给出理由'}` };
  if (!observed || typeof observed !== 'object' || Array.isArray(observed) || typeof observed.available !== 'boolean'
    || typeof observed.source !== 'string' || !observed.source.trim()) {
    return { kind, state: 'NO_AUTHORITY', reason: `${kind} 的权威来源返回值不合契约（要 {available:boolean, source:非空字符串} 或 {noAuthority:true, reason}），实得 ${JSON.stringify(observed) ?? 'null'}` };
  }
  return observed.available
    ? { kind, state: 'PASS', source: observed.source, detail: observed.detail ?? null }
    : { kind, state: 'NOT_READY', source: observed.source, reason: observed.detail ?? `${kind} 的适用条件不成立` };
}

export function evaluateClaimReadiness(store, context = {}) {
  const requested = { projectId: context.projectId, taskId: context.taskId, revision: context.revision };
  const scopes = store?.db ? readinessByStore.get(store) : null;
  const record = scopes?.get(scopeKey(requested)) ?? null;
  if (!record) {
    return {
      verdict: 'NOT_ENFORCED', scope: requested,
      checks: READINESS_KINDS.map(kind => ({ kind, state: 'NOT_ENFORCED', reason: `作用域 ${requested.projectId}/${requested.taskId}@${requested.revision} 上没有装配权威来源：这一档不参与放行判定，也不冒充已核` })),
      missing: [], blocked: [], authority: claimReadinessAuthority(store, null),
    };
  }
  const checks = READINESS_KINDS.map(kind => checkOne(kind, record.readers[kind], { store, scope: record.scope, ...context }));
  const missing = checks.filter(row => row.state === 'NO_AUTHORITY');
  const blocked = checks.filter(row => row.state === 'NOT_READY');
  const verdict = missing.length ? 'AUTHORITY_MISSING' : blocked.length ? 'NOT_READY' : 'READY';
  return { verdict, checks, scope: record.scope, missing: missing.map(r => r.kind), blocked: blocked.map(r => r.kind), authority: authoritySummary(record) };
}

// 4.3：目录准备是文件 I/O，不能占写事务。所以在进入事务之前，按此刻库里的代次把"这一代该用的私有根"备出来，
// 复用既有的 privateEpochRoot 形状（<父作用域>/epochs/e<代次>／.candidates），不新建任何持久化机制。
// 父作用域仍只从"这次给的 outputRoot 或库里已登记的根"推出来；形状不对就把错误原样带到事务内、
// 在既有判据之后才抛，不改变谁先报错的顺序。
function preparePrivateOutputRoot(store, { attemptId, outputRoot }) {
  const row = attemptRow(store, attemptId);
  if (!row) return null;                                    // 让事务里那条"attempt 不存在"的准确错误说话
  if (!outputRoot && !row.output_root) return null;         // 这次认领不涉及输出根
  const nextEpoch = row.epoch + 1;
  const epochRoot = privateEpochRoot(outputRoot ? path.resolve(outputRoot) : parentOfBoundRoot(row.output_root), nextEpoch);
  fs.mkdirSync(path.join(epochRoot, '.candidates'), { recursive: true });
  return { observedEpoch: row.epoch, nextEpoch, root: epochRoot, real: fs.realpathSync(epochRoot) };
}

// 一次认领只递增一代，并在同一条事务里落下 attempt.claimed 事件。
// 抢写条件只有两种：期望代次相符（自己那一次），或已有一段成立的撤销证据。
// 运行时长与"心跳老了"本身都不是理由——超过 60 秒但仍在心跳的任务必须保住写权。
export function claimAttempt(store, { attemptId, worker, projectId, taskId, revision, expectedRevision, expectedEpoch = null, heartbeatTtlMs = 30000, revocation = null, outputRoot = null, managedProcess = null, capability = null }) {
  if (!Number.isInteger(expectedRevision)) throw new StoreFailure(STORE.PRECONDITION, `认领必须带 expectedRevision（整数），收到 ${JSON.stringify(expectedRevision)}`);
  let prepared = null;
  let preparationError = null;
  try {
    prepared = preparePrivateOutputRoot(store, { attemptId, outputRoot });
  } catch (error) {
    preparationError = error;
  }
  return withWriteTransaction(store, () => {
    const row = attemptRow(store, attemptId);
    if (!row) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不存在：认领不能凭空造 attempt`);
    requireSubject(store, row, { projectId, taskId, revision, label: '认领' });
    const current = readTask(store.db, taskId, projectId);
    if (current.current_revision !== expectedRevision) {
      throw new StoreFailure(STORE.REVISION_CONFLICT, `认领声明 expectedRevision=${expectedRevision}，库里当前修订是 ${current.current_revision}：写权不在这份修订上`, { observed: current.current_revision });
    }
    if (expectedEpoch !== null && row.epoch !== expectedEpoch) {
      throw new StoreFailure(FENCE.STALE_EPOCH, `期望代次 ${expectedEpoch}，库里已是 ${row.epoch}：这一份是旧代次，不能拿写权`, { observed: row.epoch, owner: row.owner });
    }
    const foreignOwner = row.owner && row.owner !== worker;
    if (foreignOwner) {
      const heartbeatAgeMs = row.heartbeat_at ? Math.round(msAge(row.heartbeat_at)) : null;
      // 撤销已经在库里成立（revoked_at 由带围栏的那次写打下）时，接管不再需要调用方重新递证据；
      // 只有"还挂着持有者、也没被撤销"的情况才需要现场证据。心跳老了但不等于人已停。
      if (row.revoked_at === null) {
        if (!revocation?.established) {
          const stillHeld = heartbeatAgeMs === null || heartbeatAgeMs < heartbeatTtlMs;
          throw new StoreFailure(stillHeld ? FENCE.ACTIVE_OWNER : FENCE.REVOCATION_REQUIRED,
            stillHeld
              ? `持有者 ${row.owner} 的心跳只有 ${heartbeatAgeMs}ms 前（TTL ${heartbeatTtlMs}ms）：活任务不被抢`
              : `持有者 ${row.owner} 的心跳已 ${heartbeatAgeMs}ms 前（TTL ${heartbeatTtlMs}ms）：心跳过期只触发调查，接管需要已成立的撤销证据（进程身份实测已停或代次已被撤销）`,
            { owner: row.owner, heartbeatAgeMs, ttlMs: heartbeatTtlMs, revokedAt: row.revoked_at });
        }
        if (revocation.epoch !== row.epoch) throw new StoreFailure(FENCE.REVOCATION_REQUIRED, `撤销证据针对的是代次 ${revocation.epoch}，库里已是 ${row.epoch}：证据不能给别的代次背书`, { observed: row.epoch });
      }
    }
    // 准备是在事务外做的，所以这里必须重新比较代次：动了就说明这次是竞争失败的一方。
    // 它备出来的那个空目录既不是成功凭据（库里不会绑它），也不许去删——它属于真正持有那一代的人。
    if (prepared && prepared.observedEpoch !== row.epoch) {
      throw new StoreFailure(FENCE.STALE_EPOCH, `私有输出根是为第 ${prepared.observedEpoch} 代之后那一代备的，但库里当前已是第 ${row.epoch} 代：准备之后代次又动了，这次不交写权`, { observed: row.epoch, preparedFor: prepared.nextEpoch, preparedRoot: prepared.root });
    }
    if (preparationError) throw preparationError;   // 形状不合法等错误仍按既有顺序在所有判据之后抛
    // 就绪领取：条件不成立、缺权威来源、或没有一份"事务外刚探出来且没漂移"的事实时，写权一格都不交。
    // 这一段本身只做 SQL 读库（4.3：文件 I/O／Pack 调用不占写事务）；重型盘读在 probeClaimReadiness 里，
    // 由真实入口在调用认领之前完成。
    const wantedCapability = capability ?? row.stage ?? null;
    const readiness = consumeClaimReadinessFact(store, {
      attemptId, projectId, taskId, revision, capability: wantedCapability,
      epoch: row.epoch, currentRevision: current.current_revision,
      hasSources: Boolean(readinessByStore.get(store)?.get(scopeKey({ projectId, taskId, revision }))),
    });
    if (readiness.code) {
      const lines = (readiness.checks ?? []).filter(row2 => row2.state === 'NO_AUTHORITY' || row2.state === 'NOT_READY' || row2.state === 'FACT_STALE')
        .map(row2 => `${row2.kind}：${row2.reason ?? row2.detail ?? '未通过'}`);
      const tail = readiness.code === FENCE_READINESS.AUTHORITY ? READINESS_CONTRACT
        : (readiness.code === FENCE_READINESS.FACT_MISSING || readiness.code === FENCE_READINESS.FACT_STALE)
          ? '事实必须在认领之前于事务外重新探测形成；一次探测只交一代写权，漂移或消费过的事实不能当实时 READY 复用'
          : '条件成立后重新认领即可，本次不产生任何写权变更';
      throw new StoreFailure(readiness.code, `就绪领取被拒（attempt ${attemptId}／${row.stage}／作用域 ${projectId}/${taskId}@${revision}）：${lines.join('；') || readiness.reason}。${tail}`,
        { readiness, verdict: readiness.verdict, scope: readiness.scope, factId: readiness.factId ?? null, attachmentId: readiness.authority?.attachmentId ?? null, missing: readiness.missing ?? [], blocked: readiness.blocked ?? [] });
    }
    const nextEpoch = row.epoch + 1;
    // 事实只交一代写权：在这里就地消费，下一次认领必须重新在事务外探测。
    if (readiness.fact) { readiness.fact.consumedAt = nowIso(); readiness.fact.consumedForEpoch = nextEpoch; }
    const touched = store.db.prepare(`UPDATE stage_attempts SET epoch = ?, owner = ?, heartbeat_at = ?, revoked_at = NULL, state = 'RUNNING', managed_process_json = ?, claim_token = ?
      WHERE attempt_id = ? AND epoch = ? AND state IN ('PREPARED','RUNNING')`)
      .run(nextEpoch, worker, nowIso(), managedProcess ? JSON.stringify(managedProcess) : null, `${worker}:${nextEpoch}:${cryptoToken()}`, attemptId, row.epoch);
    if (touched.changes !== 1) throw new StoreFailure(FENCE.STALE_EPOCH, `认领的条件更新没命中：库里代次或状态已经不是 ${row.epoch}/${row.state}`);
    if (prepared) {
      // 目录已经在事务外备好；这里只把这条 attempt 当代次的输出根绑进库里。
      const bound = store.db.prepare('UPDATE stage_attempts SET output_root = ? WHERE attempt_id = ? AND epoch = ?').run(prepared.real, attemptId, nextEpoch);
      if (bound.changes !== 1) throw new StoreFailure(STORE.PRECONDITION, `私有输出根绑定失败：attempt ${attemptId} 代次 ${nextEpoch}`);
    } else if (outputRoot || row.output_root) {
      // 没备好（比如库里的根形状不对以外的情形）也不许静默跳过：这次认领要求输出根却没有绑上，就是失败。
      throw new StoreFailure(STORE.PRECONDITION, `这次认领需要私有输出根，但事务外没有备出来：不交一条没有输出根的写权`, { attemptId, epoch: nextEpoch });
    }
    emit(store, { attemptId, projectId, taskId, revision, kind: 'attempt.claimed', payload: { worker, epoch: nextEpoch, previousOwner: row.owner ?? null, previousEpoch: row.epoch, revoked: Boolean(revocation?.established), revocationEvidence: revocation?.evidence ?? null, readiness: readiness.verdict, readinessScope: readiness.scope ?? null, readinessFact: readiness.factId ?? null, readinessPack: readiness.fact?.packBinding?.packId ?? null, readinessPackDigest: readiness.fact?.packBinding?.packContentDigest ?? null } });
    return { attemptId, worker, epoch: nextEpoch, previousEpoch: row.epoch, previousOwner: row.owner ?? null, readiness: readiness.verdict, readinessFact: readiness.factId ?? null, readinessPack: readiness.fact?.packBinding?.packId ?? null, outputRoot: attemptRow(store, attemptId).output_root ?? null };
  }, { label: 'claimAttempt' });
}

function cryptoToken() {
  return crypto.randomBytes(6).toString('hex');
}

// 每一代一个私有目录：旧代次的清理在物理上就碰不到后继代次的输出，而不是只靠一句"我先检查过"。
export const privateEpochRoot = (root, epoch) => path.resolve(root, `epochs/e${epoch}`);
// 已经绑定的根长这样：<父作用域>/epochs/e<代次>。取父作用域靠结构，不靠"再传一次字符串"。
export function parentOfBoundRoot(bound) {
  const absolute = path.resolve(bound);
  if (!/^e\d+$/.test(path.basename(absolute)) || path.basename(path.dirname(absolute)) !== 'epochs') {
    throw new StoreFailure(STORE.PRECONDITION, `已登记的输出根 ${absolute} 不是 "<父作用域>/epochs/e<代次>" 形状：不能凭猜测推下一代的私有根`, { bound: absolute });
  }
  return path.dirname(path.dirname(absolute));
}

export function registerManagedProcess(store, { attemptId, worker, epoch, managedProcess }) {
  return withWriteTransaction(store, () => {
    const touched = store.db.prepare('UPDATE stage_attempts SET managed_process_json = ? WHERE attempt_id = ? AND owner = ? AND epoch = ?')
      .run(JSON.stringify(managedProcess), attemptId, worker, epoch);
    if (touched.changes !== 1) throw new StoreFailure(FENCE.STALE_EPOCH, `登记进程身份被拒：${worker}／${epoch} 已不是当前持有者`);
    return { attemptId, managedProcess };
  }, { label: 'registerManagedProcess' });
}

export const managedProcessOf = (store, attemptId) => {
  const row = attemptRow(store, attemptId);
  if (!row?.managed_process_json) return null;
  try { return JSON.parse(row.managed_process_json); } catch { return { unparsable: row.managed_process_json }; }
};

// 心跳：只有当代次与未撤销的持有者能续，单位一律毫秒。
export function heartbeat(store, { attemptId, worker, epoch }) {
  return withWriteTransaction(store, () => {
    const touched = store.db.prepare('UPDATE stage_attempts SET heartbeat_at = ? WHERE attempt_id = ? AND owner = ? AND epoch = ? AND revoked_at IS NULL AND state = ?')
      .run(nowIso(), attemptId, worker, epoch, 'RUNNING');
    if (touched.changes !== 1) {
      const row = attemptRow(store, attemptId);
      throw new StoreFailure(FENCE.STALE_EPOCH, `心跳被拒：登记持有者 ${row?.owner}／代次 ${row?.epoch}／状态 ${row?.state}／撤销 ${String(row?.revoked_at)}，来者 ${worker}／${epoch}`, { observed: row ? { owner: row.owner, epoch: row.epoch, state: row.state, revokedAt: row.revoked_at } : null });
    }
    return { attemptId, worker, epoch, heartbeatAt: nowIso() };
  }, { label: 'heartbeat' });
}

// 撤销：把"这个代次的执行者已经不算持有者"落成事实（带证据），之后的认领才允许换人。
export function revokeAttempt(store, { attemptId, worker, epoch, evidence, reason = null }) {
  return withWriteTransaction(store, () => {
    const row = attemptRow(store, attemptId);
    if (!row) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里`);
    // 撤销打下时间戳并留住"被撤销的是谁"：把 owner 直接清空会让后来的认领看不见自己接管的对象，
    // 也就没人在库里能回答"这一代是从谁手里接过来的"。
    const touched = store.db.prepare('UPDATE stage_attempts SET revoked_at = ? WHERE attempt_id = ? AND epoch = ? AND revoked_at IS NULL')
      .run(nowIso(), attemptId, epoch);
    if (touched.changes !== 1) throw new StoreFailure(FENCE.STALE_EPOCH, `撤销没命中：库里代次是 ${row.epoch}，声明 ${epoch}（可能已经有人接管）`);
    emit(store, { attemptId, kind: 'attempt.revoked', payload: { epoch, worker: worker ?? row.owner, evidence, reason } });
    return { attemptId, epoch, revoked: true, evidence };
  }, { label: 'revokeAttempt' });
}

// 提交前再核一次代次与持有者：拿写权之后被抢走的 worker，其迟到结果只能被拒，不能落库。
export function commitFenced(store, { attemptId, worker, epoch, transition }) {
  const row = attemptRow(store, attemptId);
  if (!row) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不存在`);
  if (!transition?.attemptId || transition.attemptId !== attemptId) throw new StoreFailure(STORE.PRECONDITION, `commitFenced 的事务里 attempt 是 ${String(transition?.attemptId)}，与围栏针对的 ${attemptId} 不一致：不接受两条主体拼一次提交`);
  if (row.owner !== worker || row.epoch !== epoch) {
    emit(store, { attemptId, kind: 'attempt.fenced', payload: { rejectedWorker: worker, rejectedEpoch: epoch, currentOwner: row.owner, currentEpoch: row.epoch, revokedAt: row.revoked_at } });
    throw new StoreFailure(FENCE.STALE_EPOCH, `迟到提交被拒：${worker} 的代次 ${epoch} 不是当前持有者（现持有 ${String(row.owner)}／${row.epoch}）`, { currentOwner: row.owner, currentEpoch: row.epoch });
  }
  return commitTransition(store, { ...transition, projectId: row.project_id, taskId: row.task_id, revision: row.revision, expectedEpoch: epoch, owner: worker, expectedRevision: transition.expectedRevision ?? taskRevision(store, row) });
}

// 结束写权同样是条件更新：只认自己那一次的身份，且写的是 D04 的 attempt 结局。
export function releaseAttempt(store, { attemptId, worker, epoch, outcome }) {
  if (!ATTEMPT_STATES.includes(outcome)) throw new StoreFailure(STORE.PRECONDITION, `结束写权要的结局是 D04 的 attempt 状态之一（${ATTEMPT_STATES.join('、')}），收到 ${outcome}`);
  const row = attemptRow(store, attemptId);
  if (!row) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里`);
  if (row.owner !== worker || row.epoch !== epoch) throw new StoreFailure(FENCE.STALE_EPOCH, `结束写权被拒：${worker}／${epoch} 已不是持有者（${String(row.owner)}／${row.epoch}）`);
  return commitTransition(store, {
    projectId: row.project_id, taskId: row.task_id, revision: row.revision, attemptId,
    expectedRevision: taskRevision(store, row), expectedEpoch: epoch, owner: worker,
    attemptTransition: { from: row.state, to: outcome },
    eventType: 'attempt.outcome', eventPayload: { outcome, owner: worker, epoch, released: true },
  });
}

// 旧 finally／产物清理不能撤销新代次：
// 先在一条事务里按 attempt+epoch 条件把自己那批行标掉，再只动已标掉且属于本代次私有根的文件；
// 删除之前重核一次代次，被接管就立刻停手。
export function cleanupAttemptOutputs(store, { attemptId, worker, epoch, artifactRoot, committedSeqOfNextGeneration = null }) {
  const row = attemptRow(store, attemptId);
  if (!row) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里`);
  if (row.owner !== worker || row.epoch !== epoch) {
    throw new StoreFailure(FENCE.STALE_EPOCH, `旧 finally 清理被拒：代次 ${epoch}（${worker}）不是当前持有者 ${String(row.owner)}／${row.epoch}，新代次的输出不动`, { currentOwner: row.owner, currentEpoch: row.epoch });
  }
  const root = row.output_root ? fs.realpathSync(row.output_root) : null;
  if (!root) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 没有登记输出根：没有登记的根就不允许发生删除`);
  if (artifactRoot && fs.realpathSync(path.resolve(artifactRoot)) !== root) {
    throw new StoreFailure(STORE.PRECONDITION, `清理传入的输出根 ${artifactRoot} 与 attempt 登记的 ${root} 不一致：清理不能顺手换一个地方`);
  }
  const fenced = withWriteTransaction(store, () => {
    const rows = store.db.prepare("SELECT artifact_id, logical_path, root_path, committed_seq FROM artifact_refs WHERE attempt_id = ? AND epoch = ? AND root_path = ? AND intent IN ('PREPARED','ORPHANED','ROLLED_BACK')")
      .all(attemptId, epoch, root);
    const skipped = [];
    const mine = [];
    for (const artifact of rows) {
      if (committedSeqOfNextGeneration !== null && artifact.committed_seq !== null && artifact.committed_seq > committedSeqOfNextGeneration) { skipped.push(artifact.logical_path); continue; }
      mine.push(artifact);
    }
    for (const artifact of mine) {
      store.db.prepare("UPDATE artifact_refs SET intent = 'ROLLED_BACK', updated_at = ? WHERE artifact_id = ? AND attempt_id = ? AND epoch = ?").run(nowIso(), artifact.artifact_id, attemptId, epoch);
    }
    return { mine, skipped };
  }, { label: 'cleanupAttemptOutputs(fence)' });
  const current = attemptRow(store, attemptId);
  if (current.owner !== worker || current.epoch !== epoch) {
    return { attemptId, removed: [], skippedTakeover: true, currentEpoch: current.epoch, reason: `登记之后代次已变（${epoch}→${current.epoch}）：停手，不删后继代次可能已经写入的内容` };
  }
  const removed = [];
  for (const artifact of fenced.mine) {
    const absolute = path.resolve(root, artifact.logical_path);
    const relative = path.relative(root, absolute);
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) continue;
    if (fs.existsSync(absolute)) { fs.rmSync(absolute, { force: true }); removed.push(artifact.logical_path); }
    const candidate = path.join(root, '.candidates', path.basename(absolute));
    if (fs.existsSync(candidate)) fs.rmSync(candidate, { force: true });
  }
  return { attemptId, epoch, root, removed, skippedNewerGeneration: fenced.skipped };
}

// 重启对账：按登记过的进程身份实测存活，不按运行时长判 abandoned。
// 心跳过期但执行者还活着 → 只触发调查（KEEP_RUNNING_HEARTBEAT_STALE + 需要撤销证据），不自动接管。
export function reconcileUnfinished(store, { heartbeatTtlMs = 30000, terminateResidue = false, markers = [] } = {}) {
  const running = store.db.prepare(`SELECT attempt_id, task_id, project_id, revision, owner, epoch, heartbeat_at, accepted_seq, started_at, managed_process_json, output_root
    FROM stage_attempts WHERE state = 'RUNNING' ORDER BY started_at`).all();
  const verdicts = running.map(row => {
    const registered = row.managed_process_json ? (() => { try { return JSON.parse(row.managed_process_json); } catch { return null; } })() : null;
    const observed = registered?.pid ? processIdentity(registered.pid) : null;
    // 没有登记进程身份时不能假定"还活着"，也不能按历史 PID 杀：这就是要人来判的那一形。
    if (!registered) return { attemptId: row.attempt_id, verdict: 'IDENTITY_MISSING', owner: row.owner, epoch: row.epoch, reason: '这次 RUNNING 没有登记进程身份：既不能认定执行者已停，也不能照旧 PID 终止' };
    const alive = observed !== null && observed.zombie !== true;
    const startMatches = observed ? observed.startedAt === registered.startedAt : false;
    const heartbeatAgeMs = row.heartbeat_at ? Math.round(msAge(row.heartbeat_at)) : null;
    const heartbeatFresh = heartbeatAgeMs !== null && heartbeatAgeMs < heartbeatTtlMs;
    if (alive && startMatches && heartbeatFresh) return { attemptId: row.attempt_id, verdict: 'KEEP_RUNNING', owner: row.owner, epoch: row.epoch, heartbeatAgeMs, pid: registered.pid };
    if (alive && startMatches && !heartbeatFresh) return { attemptId: row.attempt_id, verdict: 'HEARTBEAT_STALE_INVESTIGATE', owner: row.owner, epoch: row.epoch, heartbeatAgeMs, pid: registered.pid, reason: '进程身份实测仍在且启动时间相符：心跳过期只触发调查，接管需要先成立撤销证据' };
    if (alive && !startMatches) return { attemptId: row.attempt_id, verdict: 'PID_REUSED', owner: row.owner, epoch: row.epoch, reason: `pid ${registered.pid} 现在属于另一个进程（登记 ${registered.startedAt}，现得 ${observed.startedAt}）：本次执行者已不在，也不许终止这个无关进程` };
    // 只有"登记的进程确实还活着且身份相符"才谈得上终止它；上面那些分支要么已经 return，要么就是
    // 进程已经不在了——那时不该再照历史 PID 发信号，也不该因为查不到进程而把对账整体打断。
    const residue = (() => {
      if (!terminateResidue) return { skipped: true, reason: '未要求终止残留' };
      if (!alive) return { skipped: true, reason: '登记进程已不在（僵尸或已回收）：没有可终止的残留' };
      if (!startMatches) return { skipped: true, reason: 'pid 已被复用：不终止身份不符的进程' };
      try { return terminateOwnedGroup({ pgid: registered.pgid, pid: registered.pid, startedAt: registered.startedAt, markers }); }
      catch (error) { return { skipped: true, reason: `终止被拒：${String(error.message ?? error).split('\n')[0]}` }; }
    })();
    const transition = commitTransition(store, {
      projectId: row.project_id, taskId: row.task_id, revision: row.revision, attemptId: row.attempt_id,
      expectedRevision: readTask(store.db, row.task_id, row.project_id)?.current_revision ?? row.revision,
      expectedEpoch: row.epoch,
      attemptTransition: { from: 'RUNNING', to: 'STALE' },
      eventType: 'attempt.abandoned', eventPayload: { owner: row.owner, epoch: row.epoch, lastHeartbeat: row.heartbeat_at, pid: registered.pid, observed: observed ? { state: observed.state, startedAt: observed.startedAt } : null, reclaimable: true, residue },
    });
    return { attemptId: row.attempt_id, verdict: 'ABANDONED_RECLAIMABLE', owner: row.owner, epoch: row.epoch, acceptedSeq: row.accepted_seq, seq: transition.seq, residue };
  });
  return { examined: running.length, verdicts };
}

// 进程所有权：pid 会被复用，所以只有"命令行含本次夹具标识且启动时间一致"才允许终止。
// `ps` 在进程已退出但父进程还没回收它时，仍会把这一行列成 stat=Z（command 是 <defunct>）。
// 那已经不是执行体：把它当成"还活着"会让一次取消后的僵尸条目永远占住存活判定，
// 重启对账也就永远等不到"执行者已停"，所以这里按 stat 列如实回报 zombie。
export function processIdentity(pid) {
  const out = spawnSync('ps', ['-o', 'pid=,stat=,lstart=,command=', '-p', String(pid)], { encoding: 'utf8' });
  const line = String(out.stdout ?? '').trim();
  const match = /^(\d+)\s+(\S+)\s+(\w{3})\s+(\w{3})\s+(\d{1,2})\s+([\d:.]{8})\s+(\d{4})\s*(.*)$/.exec(line);
  if (!match || Number(match[1]) !== Number(pid)) return null;
  const [, pidField, state, dow, mon, day, time, year, command] = match;
  const zombie = /^Z/.test(state) || command.includes('<defunct>');
  return { pid: Number(pidField), state, zombie, startedAt: `${dow} ${mon} ${day} ${time} ${year}`, command: zombie ? '' : command };
}

export function assertOwnedProcess({ pid, expectedStartedAt, commandMustInclude }) {
  const identity = processIdentity(pid);
  if (identity?.zombie) throw new StoreFailure(FENCE.OWNERSHIP_UNVERIFIED, `pid ${pid} 只是尚未被父进程回收的僵尸条目（stat=${identity.state}）：它已不是执行体，既不按旧 PID 杀任何东西，也不算还活着`, identity);
  if (!identity) throw new StoreFailure(FENCE.OWNERSHIP_UNVERIFIED, `pid ${pid} 现在查不到进程：不能凭旧 PID 杀任何进程`);
  // 启动身份缺失就是"未核"：不能因为没登记就跳过比较，那正好是 PID 复用会溜过去的口子。
  if (!expectedStartedAt) throw new StoreFailure(FENCE.IDENTITY_UNAVAILABLE, `pid ${pid} 没有登记的启动时间，所有权未成立：不能按历史 PID 终止任何进程`, { observed: identity.startedAt });
  if (identity.startedAt !== expectedStartedAt) {
    throw new StoreFailure(FENCE.OWNERSHIP_UNVERIFIED, `pid ${pid} 的启动时间与登记不符（登记 ${expectedStartedAt}，现得 ${identity.startedAt}）：这是 PID 复用，不是本次的子进程`, identity);
  }
  const missing = commandMustInclude.filter(fragment => !identity.command.includes(fragment));
  if (missing.length) throw new StoreFailure(FENCE.OWNERSHIP_UNVERIFIED, `pid ${pid} 的命令行缺少本次夹具标识 ${missing.join('，')}：不能终止不属于自己的进程`, identity);
  return identity;
}

// 本次进程组里的实际成员：worker 自己起的子进程（能力脚本、检索脚本）与它同组。
// 重启对账要能找到"我这次留下的还在跑的进程"，靠的是登记过的组号，不是靠猜某个旧 PID。
export function processGroupMembers(pgid) {
  const out = spawnSync('ps', ['-ax', '-o', 'pid=,pgid=,stat=,command='], { encoding: 'utf8' });
  return String(out.stdout ?? '').split('\n').map(line => line.trim().split(/\s+/)).filter(fields => Number(fields[1]) === Number(pgid) && !/^Z/.test(fields[2] ?? '')).map(fields => ({ pid: Number(fields[0]), pgid: Number(fields[1]), state: fields[2], command: fields.slice(3).join(' ') }));
}

function terminateOwnedGroup({ pgid, pid, startedAt, markers }) {
  assertOwnedProcess({ pid, expectedStartedAt: startedAt, commandMustInclude: markers });
  const members = processGroupMembers(pgid);
  try { process.kill(-Number(pgid), 'SIGTERM'); } catch { /* 组已经没了 */ }
  return { scope: 'process-group', pgid: Number(pgid), signal: 'SIGTERM', membersBefore: members };
}

// 受控进程组：detached 起独立组，取消时按组发信号；启动身份必须实测拿到，拿不到就不算受控。
// stdout/stderr 一定要有人接：管道缓冲区写满之后子进程会卡在 write 上，
// 于是"取消/超时等受管进程闭合"永远等不到——这是真实故障面，不是测试便利。
export function spawnManaged(argv, { cwd, env, markers = [], identityFragments = null, outputFiles = null, onChunk = null, maxOutputBytes = null, input = null } = {}) {
  // 起进程前先核 cwd：不存在时 libuv 只会异步抛 'error'，而 'error' 是无监听即抛的事件——
  // 本机实测这条把整个进程组带走（退出 137／SIGKILL），一次投递失败因此变成"没有任何结论"。
  // 失败必须在投递之前具名拒绝，而不是靠崩溃之后的信号形态去猜。
  let cwdState = null;
  try { cwdState = cwd ? fs.statSync(cwd) : null; } catch { cwdState = null; }
  if (!cwdState?.isDirectory()) {
    throw new StoreFailure(FENCE.IDENTITY_UNAVAILABLE, `要用的 cwd ${String(cwd)} 不是存在的目录：进程投递不出去，也不留下一个"以后按 PID 处理"的把柄。执行根要由持有它的那一层先建出来`, { cwd });
  }
  // 所有权标识只认"exec 之后仍然留在命令行里的片段"。经 sandbox-exec 起的进程装载完 profile 就 exec 目标程序，
  // 包装器自己的 token（sandbox-exec／-f）随之消失：拿它们当标识会让每一次终止都被判成"这不是我的进程"，
  // 于是超时／取消信号永远发不出去，本机实测就是这么把一次 9 秒 worker 跑成了 exit 0。
  const ownedFragments = (identityFragments ?? [...argv.slice(0, 2), ...markers]).filter(Boolean).map(String);
  if (!ownedFragments.length) throw new StoreFailure(FENCE.IDENTITY_UNAVAILABLE, `这次投递拿不出任何可核对的命令行标识（argv=${JSON.stringify(argv)}）：标识为空时"按组终止"无法证明自己只及本次子进程，投递之前就拒`, { argv });
  const child = spawn(argv[0], argv.slice(1), { cwd, env: env ?? process.env, detached: true, stdio: [input === null || input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  // 监听器紧跟 spawn 之后挂上：投递失败要变成一份可读的结论，不能变成未捕获异常。
  let spawnError = null;
  child.on('error', error => { spawnError = error; });
  // 走 stdin 的请求字节：子进程可能在读完之前退出，'error' 是无监听即抛的事件，这里同样要接住。
  // 投递是否真的送达由调用侧的回执形状记（stdinDelivered），不在这里猜成功。
  let stdinError = null;
  if (!(input === null || input === undefined)) {
    child.stdin.on('error', error => { stdinError = error; });
    child.stdin.end(String(input));
  }
  const collected = { stdout: [], stderr: [] };
  const bytes = { stdout: 0, stderr: 0 };
  const index = { stdout: 0, stderr: 0 };
  const truncated = { stdout: false, stderr: false };
  for (const stream of ['stdout', 'stderr']) {
    if (outputFiles?.[stream]) {
      fs.mkdirSync(path.dirname(outputFiles[stream]), { recursive: true });
      child[stream].pipe(fs.createWriteStream(outputFiles[stream]));
    }
    child[stream].on('data', chunk => {
      bytes[stream] += chunk.length;
      if (maxOutputBytes !== null && bytes[stream] > maxOutputBytes) { truncated[stream] = true; return; }
      if (!outputFiles?.[stream]) collected[stream].push(Buffer.from(chunk));
      onChunk?.({ stream, index: index[stream]++, bytes: chunk.length, sha256: crypto.createHash('sha256').update(chunk).digest('hex'), chunk: Buffer.from(chunk), truncated: false });
    });
    child[stream].resume();
  }
  let identity = { pid: child.pid, pgid: child.pid, startedAt: null, argv, markers, identityFragments: ownedFragments };
  for (let wait = 0; wait < 20 && !identity.startedAt; wait += 1) {
    identity = { ...identity, startedAt: processIdentity(child.pid)?.startedAt ?? null };
    if (!identity.startedAt) spawnSync('sleep', ['0.05']);
  }
  if (!identity.startedAt) {
    try { child.kill('SIGKILL'); } catch { /* 已经不在了 */ }
    throw new StoreFailure(FENCE.IDENTITY_UNAVAILABLE, `子进程 ${String(child.pid)} 拿不到启动身份：这次执行不受控，拒绝在身份缺失的情况下留下一个"以后按 PID 处理"的把柄${spawnError ? `（投递本身失败：${String(spawnError.code ?? spawnError.message)}）` : ''}`, { pid: child.pid, argv, spawnErrorCode: spawnError?.code ?? null });
  }
  return {
    child,
    identity,
    // 退出一方算"闭合"：等的是 close（进程退了且两条流都断了），不是 pid 消失那一瞬。
    closed: new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal }))),
    output: () => ({ stdout: Buffer.concat(collected.stdout).toString('utf8'), stderr: Buffer.concat(collected.stderr).toString('utf8') }),
    // stdin 的送达状态是量出来的：写失败的 EPIPE 不折成"请求已经发过去了"。
    stdinStatus: () => (input === null || input === undefined)
      ? null
      : (stdinError
        ? { requested: true, delivered: false, bytes: Buffer.byteLength(String(input)), error: String(stdinError.code ?? stdinError.message) }
        : { requested: true, delivered: true, bytes: Buffer.byteLength(String(input)) }),
    outputAccounting: () => ({ bytes: { ...bytes }, truncated: { ...truncated } }),
    // 枚举/提交之前要等组真的空：close 只说明本体退了，子孙可能还在写。按登记的组号实测，不猜。
    waitForGroupClear: async ({ ignore = [], attempts = 40, sleepMs = 100 } = {}) => {
      let members = [];
      for (let round = 0; round < attempts; round += 1) {
        members = processGroupMembers(identity.pgid).filter(row => !ignore.some(fragment => row.command.includes(fragment)));
        if (!members.length) return { cleared: true, rounds: round + 1, members };
        await new Promise(resolve => setTimeout(resolve, sleepMs));
      }
      return { cleared: false, rounds: attempts, members };
    },
    // 只发信号给自己起的进程组；发之前先按 pid＋启动时间＋命令行标识核一次所有权。
    terminate: (signal = 'SIGTERM') => {
      assertOwnedProcess({ pid: identity.pid, expectedStartedAt: identity.startedAt, commandMustInclude: identity.identityFragments });
      const membersBefore = processGroupMembers(identity.pgid);
      try {
        process.kill(-identity.pgid, signal);
        return { killed: true, scope: 'process-group', signal, pgid: identity.pgid, membersBefore };
      } catch (error) {
        process.kill(identity.pid, signal);
        return { killed: true, scope: 'pid-only', signal, reason: String(error.message ?? error).split('\n')[0], membersBefore };
      }
    },
  };
}

// 存活判定只看真执行体：僵尸条目（stat=Z）按已停处理，否则取消后的对账会被一个不再生成的进程卡住。
export const ownedAlive = identity => {
  const current = processIdentity(typeof identity === 'number' ? identity : identity?.pid);
  return current !== null && current.zombie !== true;
};

export { nowIso };
