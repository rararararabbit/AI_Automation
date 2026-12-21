// 19.4 客户端消费模块（LG-EVENTS-CLIENT 2300）：真实 SSE 消费 / 410 快照重建 / 游标续传。
// 走现有受保护会话（x-workbench-session）连真实 GET /api/tasks/:id/events（Accept: text/event-stream）；
// 持有"最后已处理 seq"做去重；命中 410 SNAPSHOT_REQUIRED 时按指引读真实任务快照
// （GET /api/tasks/:id?project=…，body.snapshotSeq 为服务端实发水位），以该水位重连、只补后续；
// 连接关闭/错误有明确收尾（endedBy 具名结局，不粉饰半截流）。
// 纪律：本模块只走 HTTP/SSE 读面——不 import 服务端事实库（store/ReadStore/db）、不 import node:sqlite、
// 不产一条合成事件、不做事件裁剪；字段一律对齐 task-events-stream.mjs 的实发形状：
//   事件帧 id=库 events.seq，data JSON={kind,seq,id,revision,attemptId,projectId,taskId,at,data}；
//   endpoint 首帧 data={taskId,projectId,snapshotSeq,headSeq}；错误面（含 410）={code,reason}。
// 最小消费接口（供 CLI/UI 接入；本模块不代表任何调用方已接线）：
//   const client = new TaskEventsClient({ base, projectId, taskId, sessionId });
//   await client.open({ afterSeq = client.lastSeq, onEvent, until, onRebuilt, timeoutMs, reconnectLimit = 0 }) → summary
//   （0425：reconnectLimit>0 时传输断流按已确认 lastSeq 有界续连——同一总 deadline 内最多 N 次，等待可被 close 打断；
//    授权/协议/身份/handler 错与 until/close/timeout 一律不重连，预算耗尽以 reconnect-budget-exhausted 具名收口。）
//   await client.snapshot({ snapshotSeq }) → taskDetail 真响应
//   client.close()
import assert from 'node:assert/strict';

export const CLIENT_SCHEMA = 'yondesign.task-events-client/v1';

// 服务端实发帧的字段形状在此钉死（缺任一条就是协议错位，当场具名中止，而不是默默吞帧）。
const EVENT_KEYS = ['kind', 'seq', 'id', 'revision', 'attemptId', 'projectId', 'taskId', 'at', 'data'];

// 0425（LG-SSE-BOUNDED-RECONNECT）：显式有界断流重连的两枚内部常量。
// 等待是"重连节流"不是业务重试；总 deadline 才是上限，等待也受 close/deadline 打断。
const RECONNECT_WAIT_MS = 120;
const RECONNECT_LIMIT_MAX = 16; // 客户端层上界；CLI 对外口径更小（同源校验在 yondesign.mjs）

export function parseEventFrame(raw) {
  const frame = {};
  for (const line of raw.split('\n')) {
    if (line.startsWith(':')) continue; // 注释帧（心跳/握手见证）不进语义面
    if (line.startsWith('event:')) frame.event = line.slice(6).trim();
    else if (line.startsWith('id:')) frame.id = line.slice(3).trim();
    else if (line.startsWith('data:')) frame.dataText = frame.dataText === undefined ? line.slice(5).trim() : `${frame.dataText}\n${line.slice(5).trim()}`;
  }
  if (frame.dataText !== undefined) {
    try { frame.data = JSON.parse(frame.dataText); } catch { frame.data = frame.dataText; }
  }
  return frame.event ?? frame.dataText !== undefined ? frame : null;
}

export class TaskEventsClient {
  constructor({ base, projectId, taskId, sessionId }) {
    assert.ok(base && projectId && taskId && sessionId, 'TaskEventsClient 需要 base/projectId/taskId/sessionId：受保护会话缺一项就不连');
    this.schemaVersion = CLIENT_SCHEMA;
    this.base = base; this.projectId = projectId; this.taskId = taskId; this.sessionId = sessionId;
    // 去重与续传的共用水位：帧 id 就是库里的事件 seq，续传只认这个数，不自造游标。
    this.lastSeq = 0;
    this.consumed = []; // 交付给调用方的事件（严格 seq 递增、每条一次）
    this.duplicates = 0; // 已按 lastSeq 跳过的水位以下/重复帧计数（只数不吞语义）
    this.rebuilds = []; // 每次 410→真实快照→重连的见证
    this._ctl = null;
    this._waitWake = null; // 0425：等待重连的可打断钩子（close/自有取消即刻放行，不空等满节流窗）
  }

  // 真实任务快照读面：不传 snapshotSeq 时服务端取当刻 head；响应里 snapshotSeq/headSeq 都是服务端实发值。
  // signal 由调用方绑定（410 重建必须挂本轮 ctl）：close/总超时同样能终止挂起的快照响应——
  // 快照吊住不返回时，客户端不能"稍后再试"，只能被同一条 deadline 或显式 close 打断。
  async snapshot({ snapshotSeq = null, signal = null } = {}) {
    const qs = new URLSearchParams({ project: this.projectId });
    if (snapshotSeq !== null) qs.set('snapshotSeq', String(snapshotSeq));
    const fetchOpts = { headers: { accept: 'application/json', 'x-workbench-session': this.sessionId } };
    if (signal) fetchOpts.signal = signal;
    const response = await fetch(`${this.base}/api/tasks/${encodeURIComponent(this.taskId)}?${qs}`, fetchOpts);
    const body = await response.json().catch(() => null);
    if (response.status !== 200) {
      const error = new Error(`TASK_SNAPSHOT_READ_FAILED:${response.status}:${body?.code ?? 'NO_BODY'}`);
      error.code = 'TASK_SNAPSHOT_READ_FAILED';
      error.status = response.status;
      error.serverCode = body?.code ?? null;
      throw error;
    }
    return body;
  }

  async open({ afterSeq = this.lastSeq, onEvent = null, until = null, onRebuilt = null, timeoutMs = 8000, reconnectLimit = 0 } = {}) {
    // 0425 显式有界重连：默认 0＝完全不进入重连分支（原逐次收口行为逐字保留）。
    // 只有传输层断流（服务端正常完结/连接故障抛错）会消耗预算；401/403/协议/身份/handler/until/close 绝不重连。
    // 重连游标＝this.lastSeq（最后已成功处理并提交的 seq）；等待受同一总 deadline 覆盖。
    assert.ok(Number.isInteger(reconnectLimit) && reconnectLimit >= 0 && reconnectLimit <= RECONNECT_LIMIT_MAX, `reconnectLimit 必须是 0～${RECONNECT_LIMIT_MAX} 的整数（小范围有界；默认 0）`);
    this._closing = false;
    let reconnects = 0;
    const summary = { schemaVersion: CLIENT_SCHEMA, taskId: this.taskId, projectId: this.projectId, cursors: [afterSeq], received: 0, openDuplicates: 0, endpointMeta: null, endedBy: null, reconnectLimit, reconnects: 0 };
    const shouldStop = () => {
      try { return Boolean(until?.(this)); }
      catch (error) {
        summary.endedBy = 'handler-failed';
        summary.error = { phase: 'until', reason: String(error?.message ?? error) };
        return true;
      }
    };
    let cursor = afterSeq;
    const endAt = Date.now() + timeoutMs;
    for (;;) {
      const remaining = endAt - Date.now();
      if (remaining <= 0) { summary.endedBy = 'timeout'; break; }
      let transportEnded = false; // 0425：本轮"传输层断流"标记（只有显式预算在场才会被置真）
      const ctl = new AbortController();
      this._ctl = ctl;
      const timer = setTimeout(() => { ctl._reason = 'timeout'; ctl.abort(); }, remaining);
      try {
        const qs = new URLSearchParams({ afterSeq: String(cursor) });
        const response = await fetch(`${this.base}/api/tasks/${encodeURIComponent(this.taskId)}/events?${qs}`, {
          headers: { accept: 'text/event-stream', 'x-workbench-session': this.sessionId },
          signal: ctl.signal,
        });
        if (response.status !== 200) {
          const body = await response.json().catch(() => null);
          if (response.status === 410 && body?.code === 'SNAPSHOT_REQUIRED' && (summary.rebuilds ?? 0) < 2) {
            // 410＝那一级没有可核事实：按指引读真实任务快照，再以服务端实发的 snapshotSeq 重连——
            // 重连游标之后服务端只回放 seq>cursor 的真行，天然"只补后续"；快照本身不进 consumed（不伪造为已送达事件）。
            // 同一轮 signal/总 deadline 覆盖"整个快照响应"（缺陷③）：close/timeout 可打断挂起快照；完成后即刻检 aborted，防 close 期间又重连。
            const snapshot = await this.snapshot({ signal: ctl.signal });
            if (ctl.signal.aborted) { summary.endedBy = ctl._reason ?? 'closed'; break; }
            // onRebuilt 向调用方交付完整快照响应体（供 UI 重建），元数据保留在同一 receipt 上。
            const receipt = { at: new Date().toISOString(), rejectedCursor: cursor, response410: body, snapshotSeq: snapshot.snapshotSeq, headSeq: snapshot.headSeq, taskState: snapshot.task?.state ?? null, snapshot };
            try { if (onRebuilt) await onRebuilt(receipt, this); }
            catch (error) {
              summary.endedBy = 'handler-failed';
              summary.error = { phase: 'snapshot-rebuild', reason: String(error?.message ?? error) };
              break;
            }
            this.rebuilds.push(receipt);
            summary.rebuilds = (summary.rebuilds ?? 0) + 1;
            summary.cursors.push(snapshot.snapshotSeq);
            cursor = snapshot.snapshotSeq;
            // The accepted snapshot is a processed checkpoint even if no later event arrives.
            this.lastSeq = snapshot.snapshotSeq;
            if (this._closing || ctl.signal.aborted) { summary.endedBy = ctl._reason ?? 'closed'; break; }
            continue;
          }
          summary.endedBy = 'server-error';
          summary.error = { status: response.status, code: body?.code ?? null };
          break;
        }
        if (!String(response.headers.get('content-type') ?? '').includes('text/event-stream')) {
          summary.endedBy = 'unexpected-content-type';
          break;
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let stop = null;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) { stop = 'server-ended'; break; }
          buffer += decoder.decode(value, { stream: true });
          let at;
          while ((at = buffer.indexOf('\n\n')) >= 0) {
            const raw = buffer.slice(0, at).replace(/^\n+/u, '');
            buffer = buffer.slice(at + 2);
            if (!raw.trim()) continue;
            const frame = parseEventFrame(raw);
            if (!frame || !frame.event) continue;
            if (frame.event === 'endpoint') { summary.endpointMeta = frame.data; continue; }
            if (frame.event === 'error') { summary.endedBy = 'stream-error'; summary.error = frame.data; break; }
            if (frame.event === 'heartbeat') continue;
            const seq = Number(frame.id);
            assert.ok(Number.isInteger(seq) && seq > 0, `协议错位：事件帧 id=${JSON.stringify(frame.id)} 不是库内正整数 seq——不猜、不吞，当场中止`);
            if (frame.data?.seq !== seq || frame.data?.id !== String(seq) || !EVENT_KEYS.every(key => key in frame.data)) {
              summary.endedBy = 'protocol-mismatch';
              summary.error = { id: frame.id, dataSeq: frame.data?.seq ?? null };
              break;
            }
            // 身份核验（缺陷④）：帧内 projectId/taskId/kind 必须对上当前订阅与 event 名——别的任务帧具名拒、零消费。
            if (frame.data.projectId !== this.projectId || frame.data.taskId !== this.taskId || frame.data.kind !== frame.event) {
              summary.endedBy = 'identity-mismatch';
              summary.error = { observed: { projectId: frame.data.projectId, taskId: frame.data.taskId, kind: frame.data.kind }, expected: { projectId: this.projectId, taskId: this.taskId, event: frame.event }, frameSeq: seq };
              break;
            }
            if (seq <= this.lastSeq) { this.duplicates += 1; summary.openDuplicates += 1; if (shouldStop()) { stop = 'until'; break; } continue; }
            const event = { seq, kind: frame.event, frame: frame.data };
            // 缺陷②：处理成功才提交——await onEvent；同步/异步抛错都停在"上次已处理 seq"，
            // 失败帧不进 consumed：调用方用同一 client.open() 从 lastSeq 续传补收（缺口还在服务端真库里）。
            try {
              if (onEvent) await onEvent(event, this);
            } catch (error) {
              summary.endedBy = 'handler-failed';
              summary.error = { seq, reason: String(error?.message ?? error) };
              break;
            }
            this.lastSeq = seq;
            this.consumed.push(event);
            summary.received += 1;
            if (shouldStop()) { stop = 'until'; break; }
          }
          if (summary.endedBy || stop) break;
        }
        // 具名结局统一收口（until/stream-error/protocol/identity/handler-failed/server-ended…），
        // 不再逐类枚举——漏枚举就会像旧版那样落到假 server-ended 或被覆盖。
        // 0425：预算在场时服务端正常完结（done）＝传输断流候选——结局名**不预写全局**（残留会经 ??= 吞掉重连轮的真正结局，
        // 首轮红：until 六行全收仍报 client-error）；默认 0 根本不进此分支，原样收口。
        if (stop === 'server-ended' && reconnectLimit > 0 && !this._closing) { transportEnded = true; summary.error = 'server-ended'; }
        else if (stop) summary.endedBy ??= stop;
        if (!transportEnded) break;
      } catch (error) {
        if (error?.code === 'TASK_SNAPSHOT_READ_FAILED') { summary.endedBy = 'server-error'; summary.error = { status: error.status, code: error.serverCode, phase: 'snapshot' }; }
        else if (error?.name === 'AbortError') summary.endedBy = ctl._reason ?? 'closed'; // timeout/close 恒为最终结局，直接落名。
        // 0425：连接层抛错（fetch/读流）且预算在场＝传输断流候选——明细只进 error 观察面、预不落结局名；
        // 协议错位类（AssertionError）绝不盲重试——它不是断流，照旧 client-error 具名收口。
        else if (error?.name !== 'AssertionError' && reconnectLimit > 0 && !this._closing) { transportEnded = true; summary.error = String(error?.message ?? error); }
        else { summary.endedBy = 'client-error'; summary.error = String(error?.message ?? error); }
        if (!transportEnded) break;
      } finally {
        clearTimeout(timer);
        // 缺陷①：每条退出路径都实际释放本 client 的流——abort 让服务端走 response 'close' 清理对应流；
        // 只断自己这一条（服务端按 owner 计），不影响别人的流；close() 之后不再"找不到 ctl"。
        try { ctl.abort(); } catch { /* 断开即达成 */ }
        if (this._ctl === ctl) this._ctl = null;
      }
      // —— 0425 有界重连尾流：只有 transportEnded 走到这里。等待受同一总 deadline 覆盖、可被 close 即刻打断；
      // 续连只从已确认水位（this.lastSeq）续起——不另造游标；本模块读面只有 GET，写命令不在面内、更不自动重发。
      const waitMs = Math.min(RECONNECT_WAIT_MS, Math.max(0, endAt - Date.now()));
      if (waitMs > 0) await this._waitBeforeReconnect(waitMs);
      if (this._closing) { summary.endedBy = 'closed'; break; }
      if (Date.now() >= endAt) { summary.endedBy = 'timeout'; break; }
      if (reconnects >= reconnectLimit) { summary.endedBy = 'reconnect-budget-exhausted'; break; } // 预算耗尽具名收口（非成功结局，由调用方映射）
      reconnects += 1;
      summary.reconnects = reconnects;
      summary.error = null; // 成功结局不背上一轮断流明细；若最终预算耗尽，断流时再落当轮明细。
      cursor = this.lastSeq; // 断流缺口留在服务端；下轮只补 seq>cursor 的后续
      summary.cursors.push(cursor); // 每个已确认重连起点都留见证（不写文件、不另造状态库）
    }
    summary.lastSeq = this.lastSeq;
    return summary;
  }

  // 0425：重连节流等待——唯一唤醒源是 close()/自有打断；时长上限由调用侧按同一总 deadline 先行夹紧。
  _waitBeforeReconnect(ms) {
    return new Promise(resolve => {
      const done = () => { clearTimeout(timer); this._waitWake = null; resolve(); };
      const timer = setTimeout(done, ms);
      this._waitWake = done;
    });
  }

  close() {
    this._closing = true;
    this._waitWake?.(); // 0425：等待重连期间 close/SIGINT 即刻放行，不空等满节流窗
    if (this._ctl) { this._ctl._reason = 'closed'; this._ctl.abort(); }
  }
}
