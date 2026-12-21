// H05（yd-2e2）：项目记忆端口——只读查询与 throughSeq 水位门禁。
// 消费 memory-projector 的真实投影结果；不产生 grant/reviewer/Owner，不作任务权威。
// JSON/graph/wiki 仅是派生视图：本端口只读它们，不把视图当权威事实。
//
// 契约（design.md D-记忆水位、tasks.md 10.6）：UI/API 返回 taskSeq、memorySeq、lag；
// 普通运行可先完成，评审、规则晋升和依赖最新记忆的动作等待指定 throughSeq；只读历史检索可带 lag 返回。
// 门禁放行前必须逐代核对可读累积前缀：摘要坏或前缀有洞时，"水位数字够了"不等于记忆可用。
import { PackFailure } from '../../core/src/errors.mjs';

// 门禁结论码：PackFailure 的 FAILURE 表没有"水位未到"这一语义，折成 SCHEMA_INVALID 会把
// "等待同步"说成"参数不合法"，读 code 的调用方就分不清该重试还是该改请求。
export const MEMORY_GATE = Object.freeze({
  BEHIND: 'MEMORY_WATERMARK_BEHIND',
  INCOMPLETE_BELOW_CURSOR: 'MEMORY_INCOMPLETE_BELOW_CURSOR',
  UNVERIFIED_INTERFACE: 'MEMORY_GATE_PROJECTOR_INTERFACE_MISSING',
});

export class MemoryGateFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'MemoryGateFailure';
    if (!Object.values(MEMORY_GATE).includes(code)) {
      throw new TypeError(`MemoryGateFailure 需要 MEMORY_GATE 里登记的码，收到 ${JSON.stringify(code)}`);
    }
    this.code = code;
    this.details = details;
  }
}

// 必须等水位的动作（具名集合，来自规范：评审、规则晋升、依赖最新记忆的动作）。
export const THROUGH_SEQ_GATED_ACTIONS = Object.freeze(['review', 'rule-promotion', 'latest-memory-dependent']);

export function createMemoryPort({ projector }) {
  if (!projector || typeof projector.status !== 'function' || typeof projector.readProjection !== 'function'
    || typeof projector.verifySnapshot !== 'function') {
    throw new PackFailure('SCHEMA_INVALID', 'createMemoryPort 需要真实投影器（status / readProjection / verifySnapshot）：不造第二套投影');
  }

  const status = () => ({ ...projector.status(), gatedActions: [...THROUGH_SEQ_GATED_ACTIONS] });

  const incompleteOf = snapshot => ({
    unapplied: snapshot.unapplied,
    unappliedMessageIds: snapshot.unappliedMessageIds,
    undeliveredGlobal: snapshot.undeliveredGlobal,
    pendingJournal: snapshot.pendingJournal,
    gapBelowCursor: snapshot.gapBelowCursor,
    journalConflicts: snapshot.journalConflicts,
    cumulative: snapshot.cumulative,
    snapshotError: snapshot.snapshotError,
  });

  // 只读查询：带 lag 也返回（历史只读不必等 H05 完工），但 lag 与未完成范围要一起披露。
  // 读回没有"跳过核对"的开关：调用方要未核对的原始文件得自己读，端口不替它把坏摘要当视图交出去。
  const query = ({ generation = null } = {}) => {
    const projection = projector.readProjection({ generation });
    const snapshot = projector.status();
    return {
      projection,
      watermark: { taskSeq: snapshot.taskSeq, memorySeq: snapshot.memorySeq, lag: snapshot.lag },
      incomplete: incompleteOf(snapshot),
      note: snapshot.lag > 0
        ? `只读历史可带 lag 返回：当前 lag=${snapshot.lag}（本范围未应用 ${snapshot.unapplied} 条，全局未投递标记 ${snapshot.undeliveredGlobal} 条）`
        : '水位齐平',
    };
  };

  // 水位门禁：memorySeq 不足时阻断具名关键动作；allowLag 仅限显式只读用途；
  // 两种放行都要先逐代核对可读累积前缀，核对不过一律具名拒。
  const requireThroughSeq = (throughSeq, { action, allowLag = false } = {}) => {
    if (!Number.isInteger(throughSeq) || throughSeq < 0) {
      throw new PackFailure('ARGUMENT_INVALID', `throughSeq 必须是非负整数：收到 ${JSON.stringify(throughSeq)}`, { throughSeq });
    }
    if (typeof action !== 'string' || !action.trim()) {
      throw new PackFailure('ARGUMENT_INVALID', '门禁必须具名动作：不给动作名的水位要求无法审计');
    }
    const snapshot = projector.status();
    const gap = snapshot.gapBelowCursor;
    const details = { action, throughSeq, taskSeq: snapshot.taskSeq, memorySeq: snapshot.memorySeq, lag: snapshot.lag, gapBelowCursor: gap };
    // 水位之下仍有本范围未应用消息：那一段永远不会出现在 lag 里（memorySeq 已过它），
    // 只按 memorySeq 判就会把缺口读成"已同步"，所以门禁要单独看它。
    if (gap.count > 0 && gap.minSeq !== null && gap.minSeq <= throughSeq) {
      throw new MemoryGateFailure(MEMORY_GATE.INCOMPLETE_BELOW_CURSOR,
        `动作「${action}」要求覆盖到 throughSeq=${throughSeq}，但水位 ${gap.cursor} 之下仍有 ${gap.count} 条本范围未应用消息（最低 seq=${gap.minSeq}）：缺口未清不按已同步放行`,
        details);
    }
    const behind = snapshot.memorySeq < throughSeq;
    if (behind && !(allowLag && !THROUGH_SEQ_GATED_ACTIONS.includes(action))) {
      throw new MemoryGateFailure(MEMORY_GATE.BEHIND,
        `动作「${action}」要求记忆水位 throughSeq=${throughSeq}，当前 memorySeq=${snapshot.memorySeq}（lag=${snapshot.lag}）：关键动作等水位，不降断言放行`,
        details);
    }
    // 数字追平不等于可读：坏快照/断链在这里挡，不放行任何动作（含只读带 lag）。
    const verified = projector.verifySnapshot();
    return {
      ok: true,
      action,
      throughSeq,
      memorySeq: snapshot.memorySeq,
      lag: snapshot.lag,
      verifiedThroughSeq: verified.throughSeq,
      cumulativeMessages: verified.messages.length,
      cumulativeGenerations: verified.generations.length,
      note: behind ? '只读用途显式带 lag 返回' : '累积前缀已逐代核对',
    };
  };

  // 累积正文的实际读取：逐代核对过的记录本体（payload / attemptId / seq / 内容摘要 / 所属代次），
  // 调用方不必再自己打开磁盘上的 memory.records.json，也不用把身份清单和正文分两次取。
  // 要 throughSeq 就必须先过累积前缀核对：缺洞或水位不够一律具名拒，不交半份历史当完整。
  const readRecords = ({ throughSeq = null } = {}) => {
    if (throughSeq !== null && (!Number.isInteger(throughSeq) || throughSeq < 0)) {
      throw new PackFailure('ARGUMENT_INVALID', `throughSeq 必须是非负整数或 null：收到 ${JSON.stringify(throughSeq)}`, { throughSeq });
    }
    const snapshot = projector.readProjection({});
    const cumulative = snapshot.cumulative;
    const records = cumulative?.records ?? [];
    if (throughSeq === null) {
      return {
        throughSeq: cumulative?.throughSeq ?? 0,
        complete: cumulative?.complete ?? false,
        generations: cumulative?.generations ?? [],
        missing: cumulative?.missing ?? [],
        records,
      };
    }
    const verified = projector.verifySnapshot();
    if (verified.throughSeq < throughSeq) {
      throw new MemoryGateFailure(MEMORY_GATE.BEHIND,
        `要求读到 throughSeq=${throughSeq} 的累积正文，当前已核对前缀只到 ${verified.throughSeq}：不拿半份历史当完整`,
        { throughSeq, verifiedThroughSeq: verified.throughSeq, records: records.length });
    }
    return {
      throughSeq,
      verifiedThroughSeq: verified.throughSeq,
      complete: true,
      generations: verified.generations,
      records: records.filter(record => record.seq <= throughSeq),
    };
  };

  return { status, query, readRecords, requireThroughSeq, gatedActions: [...THROUGH_SEQ_GATED_ACTIONS] };
}
