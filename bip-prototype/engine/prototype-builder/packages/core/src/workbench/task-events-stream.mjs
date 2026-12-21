// 19.4 SSE：GET /api/tasks/:id/events 的真实事件流（LG-19.4-SSE 唯一实现面）。
// 复用现有 workbench server（Host/Origin/session 三道闸由调用方跑完才 handed 过来）与 RunStore.readSnapshot——
// 不新建服务、不建第二事实库、不建内存假队列：事件顺序就是库里 events.seq 那一份水位，续传与去重共用同一个数。
// 三条硬规矩：
// ① 帧 id 用行真实 seq：快照内（≤连接时 head）的事件只出现一次，增量从 seq>lastSent 续发（"快照或增量只出现一次"）；
//    重连带 Last-Event-ID，从该水位之后幂等续发，不重发已确认的那条。
// ② SNAPSHOT_REQUIRED 只打在"可证明的缺口"上：现行代码没有任何 events 保留/裁剪路径（started.json 有 grep 记录），
//    可证保留边界就是 [1, head]——真旧游标一律从该行起重放；只有大于当前库头的游标才没有可核事实，具名拒并指回快照重建。
//    不猜 TTL，不把任意旧游标都拒。
// ③ 200 头写出之前，一切错误走 server 既有 JSON 错误面（WorkbenchFailure.status）；头写出之后连接已有承诺，
//    异常落 event: error 帧再 end——不把半截流粉饰成成功，也不返回假成功。
import { WORKBENCH, WorkbenchFailure, ROUTE_PARAM } from './routes.mjs';
import { readSnapshot, readTask } from '../task-runtime/store.mjs';

const SSE_HEADERS = Object.freeze({
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-store',
  connection: 'keep-alive',
  'x-workbench-serves': 'read-projection-events',
});
const POLL_INTERVAL_MS = Number(process.env.YD_SSE_POLL_MS ?? 25);
const HEARTBEAT_MS = Number(process.env.YD_SSE_HEARTBEAT_MS ?? 3_000);
const SOCKET_IDLE_MS = Number(process.env.YD_SSE_IDLE_KILL_MS ?? 120_000);
const liveStreams = new Set();
// 关闭面自检用：在途流条数是清理是否真跑完的可读数，不是"看起来关掉了"。
export const activeStreamCount = owner => owner === undefined ? liveStreams.size : [...liveStreams].filter(state => state.owner === owner).length;

const wantsStream = headers => String(headers.accept ?? '').split(',').map(part => part.trim().toLowerCase()).includes('text/event-stream');

// 已登记读路由的形状判定：GET、恰为 /api/tasks/<id>/events、Accept 带 text/event-stream——三条缺一就不由这条线接管
// （同一个 URL 不带协商时照旧落到 dispatch 的具名 NOT_FOUND，JSON 面不被我们冒充）。
export function isTaskEventsStreamRequest({ method, url, headers }) {
  if (method !== 'GET' || !wantsStream(headers)) return null;
  const target = new URL(url, 'http://127.0.0.1');
  const match = /^\/api\/tasks\/([^/]+)\/events$/.exec(decodeURIComponent(target.pathname));
  if (!match) return null;
  const taskId = decodeURIComponent(match[1]);
  if (!ROUTE_PARAM.test(taskId)) throw new WorkbenchFailure(WORKBENCH.PATH, `路径参数 ${JSON.stringify(taskId)} 不在登记的形状里：SSE 与读路由共用同一枚参数闸，不接目录穿越也不接空白身份`);
  return { taskId, query: target.searchParams };
}

// 游标裁决：Last-Event-ID 与 ?afterSeq= 同时给就拒（一次连接只有一个起点，和 dispatch 的"一次读只有一个水位"同源纪律）。
// 都没有＝从 0 起全量快照＋增量；给了但不是十进制非负整数＝具名拒（不猜、也不蒙一次当前水位）。
function resolveCursor({ headers, query, head, projectId, taskId }) {
  const lastEventId = String(headers['last-event-id'] ?? '').trim();
  const afterSeq = String(query.get('afterSeq') ?? '').trim();
  if (lastEventId && afterSeq) {
    const failure = new WorkbenchFailure(WORKBENCH.SNAPSHOT, `Last-Event-ID=${lastEventId} 与 afterSeq=${afterSeq} 同时在场：续传起点只能有一个，两个来源不一致就不猜`);
    failure.status = 400;
    throw failure;
  }
  const raw = afterSeq || lastEventId;
  if (!raw) return 0;
  if (!/^(0|[1-9][0-9]*)$/.test(raw)) {
    const failure = new WorkbenchFailure('WORKBENCH_SSE_CURSOR_UNPARSEABLE', `续传游标 ${JSON.stringify(raw)} 不是十进制非负整数：id 面我们只发库里的 seq，不吃自报的其它格式`);
    failure.status = 400;
    throw failure;
  }
  const cursor = Number(raw);
  // 可证明的缺口：游标高于当前库头＝那一级没有已发生的事实可核（未来水位或自造 id），"已确认到哪"无从谈起——
  // 这是唯一配得上 SNAPSHOT_REQUIRED 的情形。旧游标（哪怕 0）都在 [1, head] 的可证保留边界内，全部重放，不拒。
  if (cursor > head) {
    const failure = new WorkbenchFailure('SNAPSHOT_REQUIRED', `游标 ${cursor} 高于本库事件头 ${head}（${projectId}/${taskId}）：那一级没有可核事实，增量无从续起；请先读 ${readPath(projectId, taskId)}?snapshotSeq=${head} 的完整快照，再以快照内水位续连`, { cursor, headSeq: head });
    failure.status = 410;
    throw failure;
  }
  return cursor;
}

const readPath = (projectId, taskId) => `/api/tasks/${encodeURIComponent(taskId)}?project=${encodeURIComponent(projectId)}`;

const frameOf = row => {
  const body = JSON.stringify({ kind: row.kind, seq: row.seq, id: String(row.seq), revision: row.revision, attemptId: row.attempt_id, projectId: row.project_id, taskId: row.task_id, at: row.created_at, data: row.payload });
  return `id: ${row.seq}\nevent: ${row.kind}\ndata: ${body}\n\n`;
};

// 单连接状态机：快照页→增量页→空等（心跳）→断连收尾。全程只读库（readSnapshot 的一致性读），零写入。
export function handleTaskEventsStream(store, { request, response, projectId, taskId, query, headers, owner }) {
  // 开头条之前，全部错误还能走 JSON 面：主体核验失败＝不建一条"永远不发帧的连接"（话术与 taskFactsAt 同面）。
  if (!projectId) {
    const failure = new WorkbenchFailure('WORKBENCH_SSE_NO_PROJECT', '事件流必须绑在本服务的项目作用域上：没有 projectId 上下文不开一条不限项目的事件面');
    failure.status = 400;
    throw failure;
  }
  if (!readTask(store.db, taskId, projectId)) {
    throw new WorkbenchFailure(WORKBENCH.NOT_FOUND, `库里没有 ${projectId}/${taskId}：事件流不返回一份没登记过的执行记录，也不开一条永远不发帧的连接`);
  }
  const cursor = resolveCursor({ query, headers, head: store.seq(), projectId, taskId });
  const state = { owner, closed: false, lastSent: cursor, heartbeatAt: Date.now(), waiter: null, timer: null };
  liveStreams.add(state);
  let unsubscribe = null;
  const wake = () => { const w = state.waiter; state.waiter = null; if (w) w(); };
  const cleanup = () => {
    if (state.closed) return;
    state.closed = true;
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
    if (unsubscribe) { try { unsubscribe(); } catch { /* 取消订阅失败也要走 */ } unsubscribe = null; }
    liveStreams.delete(state);
    wake();
  };
  request.once('aborted', cleanup);
  response.once('close', cleanup);
  // 半开连接的兜底清理：socket 空闲超时（心跳本身会把活动面顶起来）；不设绝对 TTL 去掐合法长连。
  if (response.socket && typeof response.socket.setTimeout === 'function') response.socket.setTimeout(SOCKET_IDLE_MS, cleanup);
  response.writeHead(200, SSE_HEADERS);
  // 注释帧：协议握手见证（SSE 客户端忽略注释），同时证明"流已建立"与"事件帧"两类东西不混。
  response.write(`event: endpoint\nretry: 800\ndata: ${JSON.stringify({ taskId, projectId, snapshotSeq: cursor, headSeq: store.seq() })}\n\n`);
  if (typeof store.subscribe === 'function') {
    try { unsubscribe = store.subscribe(() => { state.pendingTick = true; wake(); }); } catch (error) { unsubscribe = null; }
  }

  const waitTick = async () => new Promise(resolve => {
    state.waiter = resolve;
    state.timer = setTimeout(() => { state.waiter = null; resolve(); }, POLL_INTERVAL_MS);
  });
  const beatIfDue = () => {
    const nowTs = Date.now();
    if (state.lastSent < 0 || nowTs - state.heartbeatAt < HEARTBEAT_MS) return;
    state.heartbeatAt = nowTs;
    response.write(`: hb ${new Date(nowTs).toISOString()}\n\n`);
  };
  const pumpOnce = () => {
    if (state.closed || response.writableEnded) { cleanup(); return false; }
    const head = store.seq();
    if (head > state.lastSent) {
      // 快照面与增量面共用这一条 readSnapshot 分页——同一次水位读，事件绝不在"快照里见过、增量又发一遍"。
      const page = readSnapshot(store, { projectId, taskId, sinceSeq: state.lastSent, snapshotSeq: head, pageSize: 500 });
      if (page.rows.length === 0 && page.nextCursor === null) state.lastSent = head;
      for (const row of page.rows) {
        if (row.seq <= state.lastSent) continue;
        response.write(frameOf(row));
        state.lastSent = row.seq;
        state.heartbeatAt = Date.now();
      }
      if (page.nextCursor !== null) {
        state.lastSent = page.nextCursor;
        return true; // 还有下一页：立刻续，不等 tick
      }
      return true;
    }
    // 空等：合法的空闲——不断流、只用心跳注释帧保活，等 store 的下一条事件；不返回假成功，也不"探测一次就关"。
    state.lastSent = state.lastSent; // no-op：游标不动
    beatIfDue();
    return false;
  };
  (async () => {
    try {
      // 错误也在 200 头之后了：连接已有承诺，具名错误帧（code＋原因）再 end——半截流不装成完整流。
      do { if (state.closed) return; } while (pumpOnce());
      while (!state.closed) {
        await waitTick();
        if (state.closed) return;
        if (store.seq() <= state.lastSent) beatIfDue(); // 空等心跳；有增量交给 pumpOnce
        const progressed = pumpOnce();
        if (progressed) { do { if (state.closed) return; } while (pumpOnce()); }
      }
    } catch (error) {
      if (!state.closed && !response.writableEnded) {
        response.write(`event: error\ndata: ${JSON.stringify({ code: error?.code ?? 'WORKBENCH_SSE_READ_FAILED', message: String(error?.message ?? error) })}\n\n`);
        response.end();
      }
      cleanup();
    }
  })();
  return { stream: true };
}
