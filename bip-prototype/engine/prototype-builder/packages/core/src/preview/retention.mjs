// 进程内实例保活/预算/回收基础 —— 11.4（隔离副本）。
// 通过可信注入的实例 handle 管理 current/previous/explicit pinned 保护与其他实例 RETIRING/EXPIRED。
// 只允许登记由本 manager 启动回调（startInstance）返回的所有权 handle：不能仅 PID 或任意传入 close 函数认领外部进程。
// 预算不足且只有受保护实例（current/previous/pinned）时返回 RESOURCE_LIMIT，不关闭受保护实例、不删产物；
// 允许释放确属自己且未保护实例，幂等 close 并记录状态与原因。
// gateway resolver 可只读本 manager 当前健康 handle（getCurrentCandidate），不改 gateway 源码。
// 明确仅进程内 retention：重启恢复/持久登记未实现（partial），不签收全 11.4。

export const PREVIEW_RETENTION_SCHEMA = 'yondesign.preview-retention/v1';

export const INSTANCE_STATE = Object.freeze({
  CURRENT: 'CURRENT',
  PREVIOUS: 'PREVIOUS',
  PINNED: 'PINNED',
  RETIRING: 'RETIRING',
  EXPIRED: 'EXPIRED',
  CLOSE_FAILED: 'CLOSE_FAILED',
});

const PROTECTED_STATES = new Set([INSTANCE_STATE.CURRENT, INSTANCE_STATE.PREVIOUS, INSTANCE_STATE.PINNED]);

export class PreviewRetentionFailure extends Error {
  constructor(code, message, detail = null) {
    super(message);
    this.name = 'PreviewRetentionFailure';
    this.code = code;
    this.detail = detail;
  }
}

// 11.6 补接：健康刷新的宿主装配点。
// 创建进程内保活 manager。startInstance({ identity }) 为可信启动回调（如 candidate-preview 适配），
// 只有它成功返回的 handle（须含 close()/health()/base/identity）才被登记为所有权实例。
// previewInstances 必须是可信宿主用 createPreviewInstanceStore 装配好的那个服务（含注入的 verifyOwnership）：
// 本 manager 不自己拼校验器，也不接受调用方临时递一个——那样等于让调用方自带拥有权依据。
export function createPreviewRetention({ startInstance, budget: configuredBudget, now = () => new Date(), previewInstances = null } = {}) {
  if (typeof startInstance !== 'function') {
    throw new PreviewRetentionFailure('START_INSTANCE_REQUIRED', '必须注入 startInstance 启动回调（所有权 handle 只来自本回调）');
  }
  if (previewInstances !== null && (typeof previewInstances !== 'object' || typeof previewInstances.recordHealth !== 'function')) {
    throw new PreviewRetentionFailure('PREVIEW_INSTANCES_INVALID', 'previewInstances 必须是可信宿主用 createPreviewInstanceStore 装配好的服务：不接调用方现场拼的对象');
  }
  const budget = configuredBudget === undefined ? { maxInstances: Infinity } : configuredBudget;
  if (configuredBudget !== undefined && (!budget || !Number.isInteger(budget.maxInstances) || budget.maxInstances <= 0)) {
    throw new PreviewRetentionFailure('BUDGET_INVALID', `maxInstances 必须为正整数，收到：${JSON.stringify(budget?.maxInstances)}`);
  }
  const records = new Map(); // candidate → { handle, identity, state, reason, createdAt, closedAt }
  let subject = null;
  let currentCandidate = null;
  let previousCandidate = null;

  const keyOf = identity => {
    if (!identity || typeof identity !== 'object' || typeof identity.project !== 'string' || typeof identity.task !== 'string' || typeof identity.candidate !== 'string' || !identity.project.trim() || !identity.task.trim() || !identity.candidate.trim()) {
      throw new PreviewRetentionFailure('IDENTITY_INVALID', '实例身份必须含非空 project/task/candidate');
    }
    if (!Number.isInteger(identity.revision) || identity.revision <= 0) throw new PreviewRetentionFailure('IDENTITY_INVALID', '实例身份必须含正整数 revision');
    if (subject && (identity.project !== subject.project || identity.task !== subject.task)) throw new PreviewRetentionFailure('SUBJECT_MISMATCH', '本 manager 仅管理首次启动绑定的项目和任务');
    return identity.candidate;
  };

  const assertOwned = identity => {
    const key = keyOf(identity);
    const record = records.get(key);
    if (!record) {
      throw new PreviewRetentionFailure('UNKNOWN_INSTANCE', `未知实例：${key}（只认本 manager 启动回调返回的所有权 handle，不能仅 PID/任意 close 认领）`);
    }
    if (record.identity.revision !== identity.revision) throw new PreviewRetentionFailure('IDENTITY_MISMATCH', '实例修订与登记身份不符');
    return record;
  };

  const isProtected = record => PROTECTED_STATES.has(record.state);

  const setState = (record, state, reason) => {
    record.state = state;
    record.reason = reason ?? null;
    if (state === INSTANCE_STATE.EXPIRED) record.closedAt = now().toISOString();
  };

  // 预算检查：按存活（未 EXPIRED）实例计数，超限时循环回收未保护实例腾位；只有受保护实例时 RESOURCE_LIMIT（不关闭受保护、不删产物）。
  // CLOSE_FAILED 实例保持未确认存活状态：仍计预算且不可再回收（阻断预算复用），直到重试 close 成功。
  const liveCount = () => [...records.values()].filter(record => record.state !== INSTANCE_STATE.EXPIRED).length;
  const makeRoom = async () => {
    while (liveCount() >= budget.maxInstances) {
      const reaper = [...records.values()].find(record => !isProtected(record) && record.state !== INSTANCE_STATE.EXPIRED && record.state !== INSTANCE_STATE.CLOSE_FAILED);
      if (!reaper) {
        throw new PreviewRetentionFailure('RESOURCE_LIMIT', `实例预算已满（${budget.maxInstances}）且所有登记实例均受保护（current/previous/pinned）或处于未确认存活（CLOSE_FAILED）：不关闭受保护实例、不删产物`);
      }
      await closeRecord(reaper, 'budget-reclaim');
    }
  };

  // close 失败不能标 EXPIRED：保持 CLOSE_FAILED（未确认存活）并记录原因/错误；不释放预算；
  // 重试成功（EXPIRED）才释放预算。幂等：EXPIRED 不再重复 close。
  const closeRecord = async (record, reason) => {
    if (record.state === INSTANCE_STATE.EXPIRED) return;
    try {
      await record.handle.close();
    } catch (error) {
      record.state = INSTANCE_STATE.CLOSE_FAILED;
      record.reason = `${reason ?? 'close'}-failed`;
      record.closeError = String(error && error.message ? error.message : error);
      return;
    }
    setState(record, INSTANCE_STATE.EXPIRED, reason ?? 'released');
  };

  // 11.6：健康刷新（写操作）只在这一侧发起——本 manager 就是拥有实例生命周期的那一方，
  // 它知道实例是谁启动的、所有权 handle 还在不在。读取接口（GET /state）一律不刷：
  // 一次读若顺手把"上一刻探测到的状态"写成"这一刻的事实"，读者读到的就不再是他 Request 的那一件事。
  // 传进来的 store 必须是真的 RunStore：刷新要留下事件见证，没有 DB 就没有见证。
  // 写成闭包而不是只挂在返回对象上，是因为"把候选交给 gateway 之前先刷一次"那条路径要在内部复用它：
  // 复用同一个入口，才不会长出第二套拥有权依据。
  const refreshRecordHealth = async ({ identity, store, attemptId = null }) => {
    const record = assertOwned(identity);
    if (!store?.db) {
      throw new PreviewRetentionFailure('STORE_REQUIRED', '健康刷新必须落在真实的 RunStore 上：没有库就没有可写的登记见证');
    }
    // 缺可信宿主的装配点就必须明确阻断，不许退化成"谁占着端口谁就是那个实例"。
    if (!previewInstances) {
      throw new PreviewRetentionFailure('HEALTH_REFRESH_NOT_ASSEMBLED', '本 manager 没有被注入可信宿主的实例登记服务：instanceId 与 port 都是公开信息，缺签发方的拥有权校验就无法证明"端口上的还是当初那一个"，因此明确阻断而不是放行');
    }
    const instanceId = record.handle?.instanceId ?? null;
    if (typeof instanceId !== 'string' || instanceId === '') {
      throw new PreviewRetentionFailure('INSTANCE_ID_UNKNOWN', '这个 handle 没有签发时给的实例身份：不能用外形去认领那条登记行');
    }
    const receipt = await previewInstances.recordHealth(store, { instanceId, attemptId });
    return { ...receipt, instanceId, identity: { ...record.identity }, origin: record.handle.base };
  };

  return {
    schema: PREVIEW_RETENTION_SCHEMA,
    budget: Object.freeze({ ...budget }),

    // 启动并登记新实例：成为 CURRENT（旧 CURRENT → PREVIOUS，旧 PREVIOUS 若非 pinned → 未保护可回收）。
    async start({ identity }) {
      keyOf(identity);
      if (records.has(identity.candidate)) {
        throw new PreviewRetentionFailure('DUPLICATE_INSTANCE', `实例已登记：${identity.candidate}`);
      }
      await makeRoom();
      const handle = await startInstance({ identity });
      if (!handle || typeof handle.close !== 'function' || typeof handle.health !== 'function' || !handle.base) {
        throw new PreviewRetentionFailure('OWNERSHIP_CONTRACT', 'startInstance 必须返回含 close/health/base 的所有权 handle');
      }
      const record = { handle, identity: { ...identity }, state: INSTANCE_STATE.CURRENT, reason: 'started', createdAt: now().toISOString(), closedAt: null };
      if (currentCandidate) {
        const prevRecord = records.get(currentCandidate);
        if (prevRecord) {
          if (previousCandidate && records.has(previousCandidate)) {
            const older = records.get(previousCandidate);
            if (older && older.state === INSTANCE_STATE.PREVIOUS && older.identity.candidate !== identity.candidate) {
              setState(older, INSTANCE_STATE.RETIRING, 'superseded'); // 旧 PREVIOUS 转 RETIRING（可过期回收）
            }
          }
          // current/previous 角色与显式 pin 状态独立保真：PINNED 的 current 不抹 pin，
          // 但角色槽位降为 previous（unpin 时恢复 PREVIOUS 保护）；仅未确认存活（CLOSE_FAILED）不降级。
          if (prevRecord.state === INSTANCE_STATE.PINNED) {
            previousCandidate = currentCandidate;
          } else if (prevRecord.state !== INSTANCE_STATE.EXPIRED && prevRecord.state !== INSTANCE_STATE.RETIRING && prevRecord.state !== INSTANCE_STATE.CLOSE_FAILED) {
            setState(prevRecord, INSTANCE_STATE.PREVIOUS, 'superseded-by-new-current');
            previousCandidate = currentCandidate;
          }
        }
      }
      subject ??= { project: identity.project, task: identity.task };
      records.set(identity.candidate, record);
      currentCandidate = identity.candidate;
      return handle;
    },

    // 显式提升某登记实例为 CURRENT（旧 CURRENT → PREVIOUS，旧 PREVIOUS 若非 pinned → RETIRING）。
    async promote({ identity }) {
      const record = assertOwned(identity);
      if (record.state === INSTANCE_STATE.EXPIRED || record.state === INSTANCE_STATE.RETIRING) {
        throw new PreviewRetentionFailure('NOT_PROMOTABLE', `实例不可提升为 CURRENT：${record.state}`);
      }
      if (currentCandidate && currentCandidate !== identity.candidate) {
        const prevRecord = records.get(currentCandidate);
        if (prevRecord) {
          if (previousCandidate && records.has(previousCandidate)) {
            const older = records.get(previousCandidate);
            if (older && older.state === INSTANCE_STATE.PREVIOUS && older.identity.candidate !== identity.candidate) {
              setState(older, INSTANCE_STATE.RETIRING, 'superseded-by-promote');
            }
          }
          if (prevRecord.state === INSTANCE_STATE.PINNED) {
            previousCandidate = currentCandidate;
          } else if (prevRecord.state !== INSTANCE_STATE.EXPIRED && prevRecord.state !== INSTANCE_STATE.RETIRING && prevRecord.state !== INSTANCE_STATE.CLOSE_FAILED) {
            setState(prevRecord, INSTANCE_STATE.PREVIOUS, 'superseded-by-promote');
            previousCandidate = currentCandidate;
          }
        }
      }
      setState(record, INSTANCE_STATE.CURRENT, 'promoted');
      currentCandidate = identity.candidate;
      return { candidate: identity.candidate, state: INSTANCE_STATE.CURRENT };
    },

    // 显式 pinned 保护：未关闭实例可 pin（CURRENT/PREVIOUS/RETIRING/普通均可转为 PINNED 保护）。
    async pin({ identity }) {
      const record = assertOwned(identity);
      if (record.state === INSTANCE_STATE.EXPIRED) {
        throw new PreviewRetentionFailure('NOT_PINNABLE', '已过期实例不可 pin');
      }
      setState(record, INSTANCE_STATE.PINNED, 'pinned');
      return { candidate: identity.candidate, state: INSTANCE_STATE.PINNED };
    },

    async unpin({ identity }) {
      const record = assertOwned(identity);
      if (record.state !== INSTANCE_STATE.PINNED) {
        throw new PreviewRetentionFailure('NOT_PINNED', `实例未处于 PINNED：${record.state}`);
      }
      // current/previous 角色与 pin 独立保真：unpin 按当前角色恢复保护（CURRENT/PREVIOUS）；
      // 仅脱离 current/previous 槽位的旧实例才进入 RETIRING（合法可回收）。
      let nextState = INSTANCE_STATE.RETIRING;
      let reason = 'unpinned';
      if (identity.candidate === currentCandidate) { nextState = INSTANCE_STATE.CURRENT; reason = 'unpinned-current'; }
      else if (identity.candidate === previousCandidate) { nextState = INSTANCE_STATE.PREVIOUS; reason = 'unpinned-previous'; }
      setState(record, nextState, reason);
      return { candidate: identity.candidate, state: nextState };
    },

    // 标记未保护实例为 RETIRING（记录原因；不立即 close）。
    async retire({ identity, reason = 'retired' }) {
      const record = assertOwned(identity);
      if (isProtected(record)) {
        throw new PreviewRetentionFailure('PROTECTED_INSTANCE', `受保护实例不可 retire（${record.state}）：不关闭 current/previous/pinned`);
      }
      if (record.state === INSTANCE_STATE.CLOSE_FAILED) {
        throw new PreviewRetentionFailure('NOT_RETIRABLE', 'CLOSE_FAILED 实例保持未确认存活状态，不可转 RETIRING（会误释放预算）');
      }
      setState(record, INSTANCE_STATE.RETIRING, reason);
      return { candidate: identity.candidate, state: INSTANCE_STATE.RETIRING };
    },

    // RETIRING 实例过期：真实 close（幂等）。close 失败 → 保持 CLOSE_FAILED（不标 EXPIRED、不释放预算）。
    async expire({ identity, reason = 'expired' }) {
      const record = assertOwned(identity);
      if (record.state !== INSTANCE_STATE.RETIRING) {
        throw new PreviewRetentionFailure('NOT_RETIRING', `仅 RETIRING 实例可过期，当前：${record.state}`);
      }
      await closeRecord(record, reason);
      return { candidate: identity.candidate, state: record.state };
    },

    // 释放确属自己且未保护实例：直接 close（幂等）→ EXPIRED；未知实例拒。
    async release({ identity, reason = 'released' }) {
      const record = assertOwned(identity);
      if (record.state === INSTANCE_STATE.EXPIRED) {
        return { candidate: identity.candidate, state: INSTANCE_STATE.EXPIRED, already: true }; // 幂等
      }
      if (isProtected(record)) {
        throw new PreviewRetentionFailure('PROTECTED_INSTANCE', `受保护实例不可释放（${record.state}）：不关闭 current/previous/pinned`);
      }
      await closeRecord(record, reason);
      return { candidate: identity.candidate, state: record.state };
    },

    // 只读快照（不暴露 handle 内部 close 之外的能力，仅供审计/测试）。
    list() {
      return Object.freeze([...records.values()].map(r => Object.freeze({
        candidate: r.identity.candidate,
        project: r.identity.project,
        task: r.identity.task,
        state: r.state,
        reason: r.reason,
        createdAt: r.createdAt,
        closedAt: r.closedAt,
        closeError: r.closeError ?? null,
      })));
    },

    // gateway resolver 只读接口：返回当前健康 handle 的候选信息（真实 health 探测），无 CURRENT → NO_CANDIDATE。
    async getCurrentCandidate({ project, task }) {
      if (subject && (project !== subject.project || task !== subject.task)) return { ok: false, code: 'SUBJECT_MISMATCH' };
      if (!currentCandidate || !records.has(currentCandidate)) {
        return { ok: false, code: 'NO_CANDIDATE' };
      }
      const record = records.get(currentCandidate);
      if (record.state === INSTANCE_STATE.EXPIRED) {
        return { ok: false, code: 'NO_CANDIDATE' };
      }
      const health = await record.handle.health();
      return { ok: true, candidate: { origin: record.handle.base, identity: { ...record.identity }, health } };
    },

    // 11.6：健康刷新（写操作）只在这一侧发起。三道具名阻断在 refreshRecordHealth 闭包里，
    // 与 gateway 答复前那一次内部复用是同一个入口。
    refreshHealth(args) {
      return refreshRecordHealth(args);
    },

    // 11.6 生命周期接线：宿主把当前候选交给 gateway 答复之前的那一步。
    // 顺序是硬要求——先用写侧刷新把"此刻真实健康与否"落到登记行与事件上，再决定答复给谁；
    // 失联的当前候选不许带着上一次见证的 HEALTHY 出去：要么给出实测健康的前一代，要么给出具名不可用。
    // 这里只改健康见证（state/health_checked_at 与 preview.instance.* 事件），不动 current/previous 角色：
    // 把前一代晋升为 CURRENT 是另一件事（promote），答复一次请求不该顺手改拥有权拓扑。
    async resolveCandidateForGateway({ project, task, store, attemptId = null }) {
      if (subject && (project !== subject.project || task !== subject.task)) return { ok: false, code: 'SUBJECT_MISMATCH' };
      const ordered = [currentCandidate, previousCandidate].filter(candidate => candidate && records.has(candidate));
      if (!ordered.length) return { ok: false, code: 'NO_CANDIDATE' };
      const witnessed = [];
      for (const candidate of ordered) {
        const record = records.get(candidate);
        if (record.state === INSTANCE_STATE.EXPIRED || record.state === INSTANCE_STATE.CLOSE_FAILED) {
          witnessed.push({ candidate, state: record.state, skipped: '实例已关闭或未确认存活：不再对它发探测' });
          continue;
        }
        const receipt = await refreshRecordHealth({ identity: record.identity, store, attemptId });
        witnessed.push({ candidate, state: receipt.state, seq: receipt.seq, reason: receipt.reason ?? null, healthCheckedAt: receipt.healthCheckedAt });
        if (receipt.state !== 'HEALTHY') continue;
        return {
          ok: true,
          answeredBy: candidate === currentCandidate ? 'current' : 'previous',
          candidate: {
            origin: receipt.origin,
            identity: { ...record.identity },
            health: {
              alive: true,
              state: receipt.state,
              healthCheckedAt: receipt.healthCheckedAt,
              // 这一条健康结论来自本次答复之前的真实探测（写侧刷新留下的事件 seq），不是登记行的旧值。
              witnessedBy: 'write-side-refresh-before-answer',
              refreshSeq: receipt.seq,
            },
          },
          witnessed,
        };
      }
      const last = witnessed[witnessed.length - 1] ?? {};
      return { ok: false, code: 'INSTANCE_LOST', reason: last.reason ?? '探测未通过拥有权与健康双重校验', witnessed };
    },

    // 关闭所有登记且未关闭实例（只影响本 manager 自建实例；产物文件保留）。
    async close() {
      const toClose = [...records.values()].filter(r => r.state !== INSTANCE_STATE.EXPIRED);
      for (const record of toClose) {
        await closeRecord(record, 'manager-close');
      }
      return { closed: toClose.length };
    },
  };
}
