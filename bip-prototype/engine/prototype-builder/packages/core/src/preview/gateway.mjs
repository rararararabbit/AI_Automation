// 独立 loopback 稳定入口重定向基础 —— 11.3（隔离副本）。
// 无导入监听副作用：import 不监听端口；createPreviewGateway 显式创建独立 loopback gateway。
// startup 可信绑定 project/task；resolveCurrentCandidate(project, task) 为注入回调（adapter 契约，
// Core 不 import 产品 Pack 路径），返回已登记候选实例信息 { origin, identity, health }——不从 URL 参数接收任意 target。
// GET/HEAD 仅重定向到实际健康、身份匹配的候选独立 origin，保留合法路径/query；
// 路径/query 不得改变 scheme/host/port（拒 //evil、绝对 URL、编码绕过）；
// 候选 HTML 不在 gateway/control origin 提供（gateway 只发重定向/错误，永不 serve 候选内容）。
// 无候选/失联/身份错 → 明确不可用；不自动认领同端口、不偷换前版；close 只关闭本 gateway。
import http from 'node:http';

export const PREVIEW_GATEWAY_SCHEMA = 'yondesign.preview-gateway/v1';

export class PreviewGatewayFailure extends Error {
  constructor(code, message, detail = null) {
    super(message);
    this.name = 'PreviewGatewayFailure';
    this.code = code;
    this.detail = detail;
  }
}

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\]|::1)$/;

// 目标解析：只允许候选 origin 上的合法 path/query；任何引入 scheme/host/port 的形式
// （绝对 URL、// 前缀、反斜杠、编码绕过 %2f%2f / %5c、控制字符/换行）具名拒。
// 只检查 path 部分（? 之前）是否引入 scheme/host；query 是参数值、不参与 host 解析，原样保留（仅防头注入控制字符）。
// fragment 不会到达服务器。
export function parseGatewayTarget(urlPath) {
  if (typeof urlPath !== 'string' || urlPath.length === 0 || urlPath[0] !== '/') {
    throw new PreviewGatewayFailure('TARGET_INVALID', `target 必须以 / 开头：${JSON.stringify(urlPath)}`);
  }
  if (/[\u0000-\u0020\u007f]/.test(urlPath)) {
    throw new PreviewGatewayFailure('TARGET_INVALID', 'target 含空白/控制字符（防响应头注入）');
  }
  const pathPart = urlPath.split('?')[0];
  if (pathPart.startsWith('//') || pathPart.startsWith('/\\')) {
    throw new PreviewGatewayFailure('TARGET_INVALID', `target 引入 host（拒 // 或 /\\ 前缀）：${urlPath}`);
  }
  if (/^\/\/+[a-zA-Z][a-zA-Z0-9+.-]*:/.test(pathPart) || /^\/[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(pathPart)) {
    throw new PreviewGatewayFailure('TARGET_INVALID', `target 引入 scheme（拒绝对 URL）：${urlPath}`);
  }
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    throw new PreviewGatewayFailure('TARGET_INVALID', 'target 含非法百分号编码');
  }
  const decodedPath = decoded.split('?')[0];
  if (decodedPath.includes('://') || decodedPath.startsWith('//') || decodedPath.startsWith('/\\') || decodedPath.includes('\\')) {
    throw new PreviewGatewayFailure('TARGET_INVALID', `target 解码后引入 scheme/host/反斜杠（编码绕过拒）：${urlPath}`);
  }
  if (decoded.includes('\u0000') || decoded.includes('\n') || decoded.includes('\r')) {
    throw new PreviewGatewayFailure('TARGET_INVALID', 'target 解码后含控制字符（防响应头注入）');
  }
  return { target: urlPath }; // 保留原样 path+query
}

// 候选 origin 必须为 loopback http(s)：重定向不得指向外部 host（防开放重定向）。
export function validateCandidateOrigin(origin) {
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new PreviewGatewayFailure('INVALID_ORIGIN', `候选 origin 非法：${origin}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new PreviewGatewayFailure('INVALID_ORIGIN', '候选 origin 只允许 http(s)');
  }
  if (!LOOPBACK_HOST.test(parsed.hostname)) {
    throw new PreviewGatewayFailure('INVALID_ORIGIN', `候选 origin 必须为 loopback（防开放重定向）：${origin}`);
  }
  return `${parsed.protocol}//${parsed.host}`;
}

// 显式创建独立 loopback gateway。resolveCurrentCandidate 可为 async（await 后取候选信息）。
export async function createPreviewGateway({ host = '127.0.0.1', port = 0, project, task, resolveCurrentCandidate }) {
  if (typeof project !== 'string' || !project.trim()) throw new PreviewGatewayFailure('IDENTITY_INVALID', 'gateway 必须绑定非空 project');
  if (typeof task !== 'string' || !task.trim()) throw new PreviewGatewayFailure('IDENTITY_INVALID', 'gateway 必须绑定非空 task');
  if (typeof resolveCurrentCandidate !== 'function') throw new PreviewGatewayFailure('RESOLVER_INVALID', '必须注入 resolveCurrentCandidate 回调（adapter 契约，不从 URL 接收 target）');
  const send = (response, status, body) => {
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    response.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  const server = http.createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return send(response, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'gateway 只接受 GET/HEAD 重定向' } });
    }
    let target;
    try {
      target = parseGatewayTarget(request.url);
    } catch (error) {
      return send(response, 400, { error: { code: error.code, message: error.message } });
    }
    let resolved;
    try {
      resolved = await resolveCurrentCandidate(project, task);
    } catch (error) {
      return send(response, 500, { error: { code: 'GATEWAY_RESOLVE_FAILED', message: `候选解析失败：${error.message}` } });
    }
    if (!resolved || resolved.ok !== true) {
      const code = resolved && resolved.code ? resolved.code : 'NO_CANDIDATE';
      return send(response, 404, { error: { code, message: '无当前候选可用（不自动认领同端口）' } });
    }
    const candidate = resolved.candidate;
    if (!candidate || typeof candidate !== 'object' || typeof candidate.origin !== 'string') {
      return send(response, 500, { error: { code: 'RESOLVER_CONTRACT', message: 'resolveCurrentCandidate 未返回候选 origin' } });
    }
    // 身份匹配：候选 identity 必须与 gateway startup 绑定一致（不偷换前版/他候选）。
    const ident = candidate.identity || {};
    if (ident.project !== project || ident.task !== task) {
      return send(response, 409, { error: { code: 'IDENTITY_MISMATCH', message: '候选身份与 gateway 绑定不符' } });
    }
    // 实际健康：候选 health 必须 HEALTHY（失联不可用，不自动认领同端口）。
    const health = candidate.health || {};
    if (health.alive !== true || health.state !== 'HEALTHY') {
      return send(response, 503, { error: { code: 'CANDIDATE_UNAVAILABLE', message: '候选失联/不可用（不自动认领同端口）' } });
    }
    let origin;
    try {
      origin = validateCandidateOrigin(candidate.origin);
    } catch (error) {
      return send(response, 400, { error: { code: error.code, message: error.message } });
    }
    const location = `${origin}${target.target}`;
    response.writeHead(302, { location, 'cache-control': 'no-store' });
    response.end(); // 只重定向，不提供任何候选 HTML
  });
  await new Promise((resolve, reject) => {
    const onError = error => reject(error);
    server.once('error', onError);
    server.listen(port, host, () => { server.removeListener('error', onError); resolve(); });
  });
  const address = server.address();
  const base = `http://${host}:${address.port}`;
  return {
    schema: PREVIEW_GATEWAY_SCHEMA,
    identity: Object.freeze({ project, task }),
    host,
    port: address.port,
    base,
    close: () => new Promise(resolve => { server.close(() => resolve()); }),
  };
}
