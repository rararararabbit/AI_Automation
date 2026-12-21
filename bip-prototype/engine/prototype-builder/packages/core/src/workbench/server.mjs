// 8.1：独立的可信控制服务。
// 规矩：端口是实际申请到的空闲 loopback 端口，服务身份持久化到独占文件；
// 重启时先核这份端口现在归谁，不接管别人的 8787 预览，也不在这个 origin 上给候选 HTML。
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { WORKBENCH, WorkbenchFailure, dispatch } from './routes.mjs';
import { dispatchReviewCommand } from './review-commands.mjs';
import { dispatchTaskCommand } from './task-commands.mjs';
import { activeStreamCount, handleTaskEventsStream, isTaskEventsStreamRequest } from './task-events-stream.mjs';
import { processIdentity } from '../task-runtime/coordinator.mjs';

export const SERVER_IDENTITY_SCHEMA = 'yondesign.workbench-server-identity/v1';

// 找一个真空闲端口：bind 0 让内核分配，然后立刻关掉。返回的是"刚才那个端口"，
// 真正的占用检查在 listen 那一刻由 uv 做（失败就换下一个，不假设没人跟我抢）。
async function pickFreePort({ host, avoid = [] } = {}) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const port = await new Promise((resolve, reject) => {
      const probe = net.createServer();
      probe.once('error', reject);
      probe.listen(0, host, () => {
        const assigned = probe.address().port;
        probe.close(() => resolve(assigned));
      });
    }).catch(() => null);
    if (port && !avoid.includes(port)) return port;
  }
  throw new WorkbenchFailure(WORKBENCH.HOST, `拿不到空闲的 loopback 端口（试过 20 次）：不猜一个端口就开服务`);
}

export function readServerIdentity(file) {
  if (!fs.existsSync(file)) return null;
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (parsed.schemaVersion !== SERVER_IDENTITY_SCHEMA) throw new WorkbenchFailure(WORKBENCH.SESSION, `服务身份文件形状不认识：${parsed.schemaVersion}`);
  return parsed;
}

// 端口现在到底有没有人听：自己去连一次，不吃调用方递来的布尔。
function probeListening({ host, port, timeoutMs = 300 }) {
  return new Promise(resolve => {
    const socket = net.connect({ host, port });
    const done = answer => { socket.destroy(); resolve(answer); };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

// 归属核验：身份文件里写着 pid＋启动时间＋地址。
// 只按"pid 活着＋一个布尔"认领是不够的：pid 会被复用，端口会被别人占。
// 所以这里同时量三件事——登记的 pid 现在是不是那个启动时刻的进程、它是否还在、那条端口现在有没有人听。
export async function assertPortOwnership({ identity, host = '127.0.0.1', probeListening: probe = probeListening } = {}) {
  if (!identity) return { owned: false, listening: false, reason: '没有服务身份文件' };
  const observed = processIdentity(identity.pid);
  // 身份对比用 ps 的启动时刻（登记时就按同一格式存盘），ISO 时间给人看、不参与认领判断。
  const alive = observed !== null && observed.startedAt === identity.processStartedAt;
  const listening = await probe({ host: identity.host ?? host, port: identity.port });
  if (observed === null || !alive) {
    return listening
      ? { owned: false, listening, verdict: observed === null ? 'FOREIGN_LISTENER' : 'PID_REUSED_AND_LISTENING', reason: `登记的进程 ${identity.pid} 已不在或已被复用（${observed === null ? '查不到进程' : `现得 ${observed.startedAt}`}），但 ${identity.host}:${identity.port} 现在有别的东西在听：不是我们的端口，不接管、也不去停它`, observed }
      : { owned: false, listening: false, verdict: observed === null ? 'RECONCILABLE' : 'PID_REUSED_OWNER_GONE', reason: observed === null ? '登记进程已停且端口空闲：可以认领这份残留身份并重起，但异常历史要先留档' : `pid ${identity.pid} 已被复用（登记 ${String(identity.processStartedAt)}／现得 ${observed.startedAt}），端口空闲：原服务进程确实不在了，可认领残留身份`, observed };
  }
  if (listening) return { owned: true, listening: true, verdict: 'ALIVE_AND_LISTENING', reason: `pid ${identity.pid} 仍在听 ${identity.host}:${identity.port}：同一份会话已经有人在服务，不起第二份` };
  return { owned: false, listening: false, verdict: 'ALIVE_NOT_LISTENING', reason: `pid ${identity.pid} 活着但端口没在听：状态不一致，先让人看，不自动接管`, observed };
}

// 写命令的正文读取：两种命令共用同一条上限与同一组拒因措辞（改一个字都不等于换契约）。
async function readJsonCommandBody(request, { label, limitBytes = 65536 }) {
  if ((request.headers['content-type'] ?? '').split(';')[0] !== 'application/json') throw new WorkbenchFailure(WORKBENCH.WRITE, `${label}只接受application/json`);
  const chunks = []; let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > limitBytes) throw new WorkbenchFailure(WORKBENCH.WRITE, `${label}超过64KiB`);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new WorkbenchFailure(WORKBENCH.WRITE, `${label}不是合法JSON`); }
}

export async function startWorkbenchServer(store, { host = '127.0.0.1', identityFile, allowedOrigins = [], projectId = 'p1', reviewHost = null, taskHost = null } = {}) {
  if (!store?.db) throw new WorkbenchFailure(WORKBENCH.SESSION, '控制服务必须绑一个已打开的 RunStore：读接口不接"内存里假装有一份"');
  if (!identityFile) throw new WorkbenchFailure(WORKBENCH.SESSION, '服务身份必须持久化到文件：不持久化就没法在重启后核端口归属');
  const streamOwner = Symbol('workbench-server');
  const previous = readServerIdentity(identityFile);
  const previousOwnership = await assertPortOwnership({ identity: previous, host });
  if (previous && previousOwnership.verdict === 'ALIVE_AND_LISTENING') {
    throw new WorkbenchFailure(WORKBENCH.SESSION, `${previousOwnership.reason}：再开一份只会把同一会话写成两个权威`, { previous, ownership: previousOwnership });
  }
  if (previous && ['FOREIGN_LISTENER', 'PID_REUSED_AND_LISTENING'].includes(previousOwnership.verdict)) {
    throw new WorkbenchFailure(WORKBENCH.SESSION, `${previousOwnership.reason}：身份文件保持原样，端口不接管，也不停那个进程`, { previous, ownership: previousOwnership });
  }
  const port = await pickFreePort({ host, avoid: previous ? [previous.port] : [] });
  const session = crypto.randomBytes(16).toString('hex');
  const startedAt = new Date().toISOString();
  const identityBody = { schemaVersion: SERVER_IDENTITY_SCHEMA, host, port, pid: process.pid, startedAt, processStartedAt: processIdentity(process.pid)?.startedAt ?? null, sessionSha256: crypto.createHash('sha256').update(session).digest('hex'), servesCandidateHtml: false };
  // 残留身份不是"顺手删掉的旧文件"：它是一次异常结束的现场。先把原文件与新写入之间做成一次独占交接，
  // 再把旧的挪进 identity-history（追加，不覆盖），这样重启既能继续，历史也还在。
  if (previous) {
    const archiveDir = path.join(path.dirname(identityFile), 'identity-history');
    fs.mkdirSync(archiveDir, { recursive: true });
    const archived = path.join(archiveDir, `${path.basename(identityFile)}-${String(previous.startedAt ?? 'unknown').replace(/[:.]/g, '')}-pid${previous.pid}.json`);
    fs.copyFileSync(identityFile, archived);
    fs.appendFileSync(path.join(archiveDir, 'reconciliation.log'), `${JSON.stringify({ reconciledAt: startedAt, from: archived, previousPid: previous.pid, previousPort: previous.port, verdict: previousOwnership.verdict, reason: previousOwnership.reason })}\n`);
    fs.rmSync(identityFile, { force: true });
    identityBody.reconciledFrom = { file: archived, pid: previous.pid, port: previous.port, verdict: previousOwnership.verdict };
  }
  const written = fs.openSync(identityFile, 'wx');
  try {
    fs.writeFileSync(written, `${JSON.stringify(identityBody, null, 2)}\n`);
  } finally { fs.closeSync(written); }
  const identity = JSON.parse(fs.readFileSync(identityFile, 'utf8'));
  const server = http.createServer(async (request, response) => {
    const origin = request.headers.origin ?? null;
    const hostHeader = request.headers.host ?? '';
    // Host 必须是本机地址＋本次端口：Host 头不是装饰，指错了就是拿别人端口的响应冒充这里的数据。
    if (hostHeader !== `${host}:${port}`) {
      response.writeHead(403, { 'content-type': 'application/json' });
      response.end(`${JSON.stringify({ code: WORKBENCH.HOST, reason: `Host 头 ${hostHeader} 与本次服务地址 ${host}:${port} 不一致` })}\n`);
      return;
    }
    if (origin !== null && !allowedOrigins.includes(origin)) {
      response.writeHead(403, { 'content-type': 'application/json' });
      response.end(`${JSON.stringify({ code: WORKBENCH.ORIGIN, reason: `Origin ${origin} 不在登记的白名单里` })}\n`);
      return;
    }
    if (!/^[0-9a-f]{32}$/.test(request.headers['x-workbench-session'] ?? '') || crypto.createHash('sha256').update(String(request.headers['x-workbench-session'])).digest('hex') !== identity.sessionSha256) {
      response.writeHead(401, { 'content-type': 'application/json' });
      response.end(`${JSON.stringify({ code: WORKBENCH.SESSION, reason: '没有本次会话凭据：控制接口不向任意本机进程开放' })}\n`);
      return;
    }
    try {
      // 19.4：GET /api/tasks/:id/events 带 Accept: text/event-stream 时由读面条线接管（排在 Host/Origin/session 三道闸之后，不绕任何一道）；
      // 其余请求与没有 SSE 协商的同一 URL 一律照旧走 dispatch——JSON 读接口不曾被当成事件流交付。
      const stream = isTaskEventsStreamRequest({ method: request.method, url: request.url, headers: request.headers });
      if (stream) {
        handleTaskEventsStream(store, { request, response, projectId, taskId: stream.taskId, query: stream.query, headers: request.headers, owner: streamOwner });
        return;
      }
      let result;
      if (reviewHost && request.method === 'POST' && request.url === '/api/commands/review') {
        result = await dispatchReviewCommand(await readJsonCommandBody(request, { label: '评审命令' }), { host: reviewHost, projectId, taskHost });
      } else if (taskHost && request.method === 'POST' && request.url === '/api/tasks') {
        // 19.3：dispatchTaskCommand 是 async（preview 命令要等宿主真实生效侧确认），这里 await——其余分支不变。
        result = await dispatchTaskCommand(await readJsonCommandBody(request, { label: '任务命令' }), { host: taskHost, projectId });
      } else result = dispatch(store, { url: request.url, method: request.method, projectId, identity });
      const body = `${JSON.stringify(result.body, null, 2)}\n`;
      // 控制 origin 只提供 JSON：候选 HTML 永远不在这里给（否则读接口就成了托管页面的一侧）。
      const serves = ['read-projection', reviewHost ? 'review-commands' : null, taskHost ? 'task-commands' : null].filter(Boolean);
      response.writeHead(result.status, { 'content-type': 'application/json; charset=utf-8', 'x-workbench-serves': serves.length === 1 ? 'read-projection-only' : `read-and-${serves.slice(1).join('-and-')}` });
      response.end(body);
    } catch (error) {
      // SSE 分支在开 200 头之前的具名拒可携带 status（快照必需 410、游标不识别 400）；其余错误映射与之前逐字一致。
      const status = error instanceof WorkbenchFailure ? (error.status ?? (error.code === WORKBENCH.NOT_FOUND ? 404 : 400)) : 500;
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(`${JSON.stringify({ code: error.code ?? 'WORKBENCH_INTERNAL', reason: String(error.message ?? error).split('\n')[0] })}\n`);
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, resolve);
    });
  } catch (error) {
    // 监听失败就不留一份"看着像有人在场"的身份：留下它，下一次启动会被一份从没服务过的记录卡死。
    fs.appendFileSync(path.join(path.dirname(identityFile), 'listen-failures.log'), `${JSON.stringify({ at: startedAt, port, host, error: String(error.message ?? error).split('\n')[0], identityRemoved: true })}\n`);
    fs.rmSync(identityFile, { force: true });
    throw error;
  }
  return {
    identity,
    port,
    session,
    base: `http://${host}:${port}`,
    close: async () => {
      // 19.4：停机不再等在途流自己断——closeAllConnections 让在连的 SSE 走各自的 'close' 收尾（定时器与订阅随 handler 清），
      // 然后关监听、移除身份件。没有这一步，一条长连接能把停机挂成永久等待。
      const closing = new Promise(resolve => server.close(resolve));
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await closing;
      // closeAllConnections 触发的 response 'close' 收尾监听是异步排队的：有界等候每一轮清理跑完再数在途流，
      // 超时仍有残留就具名失败——不把"已经断了、只是回调还没执行"误报成残留，也绝不放过没清理完的流。
      for (let waitedMs = 0; waitedMs < 2000 && activeStreamCount(streamOwner) > 0; waitedMs += 25) {
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      const left = activeStreamCount(streamOwner);
      fs.rmSync(identityFile, { force: true });
      if (left > 0) throw new WorkbenchFailure(WORKBENCH.SESSION, `服务关闭时仍挂着 ${left} 条在途事件流：清理没跑完，不留半关的实例`);
    },
  };
}
