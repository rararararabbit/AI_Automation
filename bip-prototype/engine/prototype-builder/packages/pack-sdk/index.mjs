// Pack-side helper for the stdin/stdout capability protocol, so a Pack author writes a handler and
// not the framing. An unimplemented capability answers UNSUPPORTED; a broken one answers FAIL.
// Exit code is a transport fact (0 = well-formed envelope), never the verdict Core reports.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { REQUEST_SCHEMA, RESULT_SCHEMA } from '../core/src/runner.mjs';
import { resolveManifestFile, upgradeProtocolId, PACK_MANIFEST_FILE, recordAdoptedManifest } from '../core/src/legacy-compat.mjs';
import { assertHostAuthorized } from '../core/src/context/action-grant.mjs';

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

// 与 Core 的 registry 同一份兼容口径：新名优先，只有盘上确实只剩旧名时才回退，并把这次兼容读取记账
// （不能让旧 Pack 目录读通了却没人知道它读的是哪一份）。
export function readManifest(packDir) {
  const located = resolveManifestFile(packDir, PACK_MANIFEST_FILE);
  recordAdoptedManifest(packDir, located);
  return JSON.parse(fs.readFileSync(located.file, 'utf8'));
}

export function envelope({ manifest, capability, requestText, status, data = null, evidence = [], warnings = [], message = null, failureCode = null }) {
  return {
    schemaVersion: RESULT_SCHEMA,
    packId: manifest.id,
    packVersion: manifest.version,
    capability,
    inputSha256: sha256(requestText),
    status,
    ...(message ? { message } : {}),
    ...(failureCode ? { failureCode } : {}),
    data,
    evidence,
    warnings,
  };
}

export function parseRequest(requestText) {
  let request;
  try { request = JSON.parse(requestText); }
  catch { return { error: 'REQUEST_UNPARSEABLE' }; }
  if (upgradeProtocolId(request?.schemaVersion) !== REQUEST_SCHEMA) return { error: 'REQUEST_SCHEMA_UNSUPPORTED' };
  if (typeof request?.capability !== 'string' || !request.capability) return { error: 'REQUEST_CAPABILITY_MISSING' };
  return { request };
}

// handler(capability, request, handed) -> { data, evidence?, warnings? } | { unsupported: true, message? }
// | { fail: true, message, failureCode? }; anything thrown is reported as FAIL, not swallowed.
// 第三个参数由宿主侧构造：packDir/manifest/frozenInput（SDK 自己那一次捕获的内容与来源身份）/host/authorization
// （SDK gate 的核验结果）。handler 拿到的就是被验的那一份，不需要也不应该再回路径二读。
// host（可选）同样由宿主代码传入：{ profile:'legacy'|'protected', actions:{capability→grant 动作}, authority:{...}, now? }。
// 请求体里带什么都不改变这里——档位、映射、受信登记由宿主固定，不靠调用方自证。
export async function serve({ packDir, handler, stdin = process.stdin, host = null }) {
  const manifest = readManifest(packDir);
  const requestText = await readAll(stdin);
  const parsed = parseRequest(requestText);
  let result;
  if (parsed.error) {
    result = envelope({ manifest, capability: null, requestText, status: 'FAIL', failureCode: parsed.error, message: '请求信封不合法' });
    process.exitCode = 2;
  } else {
    const capability = parsed.request.capability;
    if (!manifest.capabilities?.[capability]) {
      result = envelope({ manifest, capability, requestText, status: 'UNSUPPORTED', message: `本 Pack 未声明 capability '${capability}'` });
      process.exitCode = 0;
    } else {
      // 使用前校验：Core 交来的必须是它自己冻结过的那份副本，摘要与路径同源；读到的一份内容留给交接，
      // 校验与消费用的是同一次读取（不是验完丢弃、让 handler 再回路径读第二遍）。
      // 这两步都在 handler 之前，所以摘要不符／授权缺失时不会有第一次副作用。
      // 拒因带机器可读码原样出去，不并进下面那个 catch——那会把"Pack 明确拒了这份输入"写成
      // PROCESS_FAILED（进程崩了／没给出信封），两者是不同的事实，读 code 的脚本不能把它们折成同一格。
      const frozenInput = captureFrozenInput(parsed.request);
      const gate = frozenInput.refusal ? { refusal: frozenInput.refusal, authorization: null } : hostPreflight({ host, capability, request: parsed.request });
      let taskContext = null;
      let ContextFailure = null;
      if (!gate.refusal && host?.contextRetrieval) {
        try {
          const { createTaskContextConsumer, TaskContextFailure } = await import('../core/src/context/task-retrieval.mjs');
          ContextFailure = TaskContextFailure;
          if (host.profile !== 'protected') throw new TaskContextFailure('AUTHORIZATION_REQUIRED', '受控任务检索必须由protected宿主启用');
          taskContext = createTaskContextConsumer({ ...host.contextRetrieval, host: host.authority,
            identity: parsed.request.context?.taskIdentity });
          taskContext.consume();
        } catch (error) {
          gate.refusal = { code: error.code ?? 'CONTEXT_CONTENT_UNVERIFIABLE', message: error.message };
        }
      }
      if (gate.refusal) {
        result = envelope({ manifest, capability, requestText, status: 'FAIL', failureCode: gate.refusal.code, message: gate.refusal.message });
        process.exitCode = 1;
      } else try {
        const handled = await handler(capability, parsed.request, {
          packDir,
          manifest,
          frozenInput: { binding: frozenInput.binding, content: frozenInput.content, identity: frozenInput.identity },
          host: host ?? null,
          authorization: gate.authorization ?? null,
          taskContext,
        });
        if (handled?.unsupported) result = envelope({ manifest, capability, requestText, status: 'UNSUPPORTED', message: handled.message ?? null, data: handled.data ?? null });
        else if (handled?.fail) result = envelope({ manifest, capability, requestText, status: 'FAIL', failureCode: handled.failureCode ?? null, message: handled.message ?? 'Pack 执行失败', data: handled.data ?? null, evidence: handled.evidence ?? [], warnings: handled.warnings ?? [] });
        else result = envelope({ manifest, capability, requestText, status: 'OK', data: handled?.data ?? handled ?? null, evidence: handled?.evidence ?? [], warnings: handled?.warnings ?? [] });
        process.exitCode = result.status === 'FAIL' ? 1 : 0;
      } catch (error) {
        result = envelope({ manifest, capability, requestText, status: 'FAIL', message: error?.message ?? String(error), failureCode: ContextFailure && error instanceof ContextFailure ? error.code : 'PROCESS_FAILED' });
        process.exitCode = 1;
      }
    }
  }
  if (result.status !== 'OK') process.stderr.write(`[${manifest.id}] ${result.status}: ${result.message ?? ''}\n`);
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  return result;
}

const readAll = stream => new Promise((resolve, reject) => {
  let text = '';
  stream.setEncoding('utf8');
  stream.on('data', chunk => { text += chunk; });
  stream.on('end', () => resolve(text));
  stream.on('error', reject);
});

export const HOST_PROFILES = new Set(['legacy', 'protected']);

// protected 档的核验完全由宿主侧接口驱动：动作映射、当前主体、受信 issuer 登记、受控授权记录、条件判定
// 都来自 host.authority。请求里带不带 grant／TaskSpec、自称什么档位，都不改变这里要不要拦——
// 同一 protected 实例删掉 h01、删掉 grant、请求自称 legacy，都只会得到拒，不会降级。
function hostPreflight({ host, capability, request }) {
  if (!host || host.profile === undefined || host.profile === null || host.profile === 'legacy') {
    // 旧直接启动入口保留固定 legacy 行为：不给所有旧无 grant 调用新增硬前置。
    return { mode: 'legacy', authorization: null, refusal: null };
  }
  if (!HOST_PROFILES.has(host.profile)) {
    return { mode: String(host.profile), authorization: null, refusal: { code: 'AUTHORIZATION_REQUIRED', message: `宿主档位 ${host.profile} 不是 legacy／protected 之一：未知档位不按"大概允许"放行`, details: { capability } } };
  }
  const action = host.actions?.[capability] ?? null;
  if (!action) {
    return { mode: 'protected', authorization: null, refusal: { code: 'AUTHORIZATION_REQUIRED', message: `宿主 protected 档位没有为 capability '${capability}' 定义授权动作映射：映射没写就是不允许，不从 capability 名字现编一个动作出来`, details: { capability, mapped: Object.keys(host.actions ?? {}) } } };
  }
  if (!host.authority) {
    return { mode: 'protected', authorization: null, refusal: { code: 'AUTHORIZATION_REQUIRED', message: '宿主选了 protected 但没有提供 authority 接口：没有受信主体、issuer 登记与受控授权记录来源时，受保护动作只能拒，不能凭请求自述执行', details: { capability, action } } };
  }
  return assertHostAuthorized({ host: host.authority, action, capability, request, now: host.now ?? null });
}

// Core 交来的输入必须是它自己冻结过的那份副本：路径与摘要同源、字节读得出、摘要对得上。
// 返回 null 表示可以进 handler；否则返回 `{code, message}`，由调用处把**同一个码**写进信封 failureCode。
// 三形分开，不折成一格：
//   · 两者皆无      → 旧兼容调用（本次没有输入要交），放行；
//   · 只给 path 或只给 SHA → 半份绑定，显式拒（半个绑定不足以证明"交出去的就是被验过的那份"）；
//   · 读不到／摘要不符     → 各自具名拒。
// 公开合同不变：返回 null 表示可以进 handler；否则 `{code, message}`，由调用处把**同一个码**写进信封 failureCode。
// 底下走的是 `captureFrozenInput`：SDK 只读那一次，读到的内容与算得的摘要既用于校验、也用于交接，
// 不是"校验完丢弃内容、让 handler 再回路径读第二遍"。
export function verifyFrozenInput(request) {
  return captureFrozenInput(request).refusal ?? null;
}

// 一次捕获：内容 + 与之一致的来源身份。refusal 非空时 content/identity 都是 null（不把拒答当消费）。
// 两者皆无（旧无输入调用）→ binding:'ABSENT'：没有内容可交，但也不算错误。
export function captureFrozenInput(request) {
  const context = request && request.context;
  const hasPath = Boolean(context && context.inputFile);
  const hasDigest = Boolean(context && context.inputSha256);
  if (!hasPath && !hasDigest) return { binding: 'ABSENT', refusal: null, content: null, identity: null };
  if (!hasPath || !hasDigest) {
    return {
      binding: 'HALF',
      refusal: {
        code: 'FROZEN_INPUT_BINDING_INCOMPLETE',
        message: `冻结输入绑定只给了半份：inputFile=${hasPath ? context.inputFile : '（缺）'}／inputSha256=${hasDigest ? context.inputSha256 : '（缺）'}；路径与摘要必须同源，缺一半就不能当作已验的那份`,
      },
      content: null,
      identity: null,
    };
  }
  let bytes;
  try {
    bytes = fs.readFileSync(context.inputFile);
  } catch (error) {
    return { binding: 'BOUND', refusal: { code: 'FROZEN_INPUT_UNREADABLE', message: `冻结输入读不出来：${context.inputFile} ${(error && error.code) || error}` }, content: null, identity: null };
  }
  const actual = crypto.createHash('sha256').update(bytes).digest('hex');
  if (actual !== context.inputSha256) {
    return { binding: 'BOUND', refusal: { code: 'IDENTITY_MISMATCH', message: `冻结输入实读摘要 ${actual} 与 Core 交付的 ${context.inputSha256} 不符` }, content: null, identity: null };
  }
  return {
    binding: 'BOUND',
    refusal: null,
    content: bytes,
    identity: {
      // 这一格的来源是 SDK 自己的实读，不是 request.context 的自述：摘要与字节数都由这次读取算出。
      capturedBy: 'pack-sdk.captureFrozenInput',
      path: context.inputFile,
      declaredSha256: context.inputSha256,
      rawSha256: actual,
      rawBytes: bytes.length,
    },
  };
}
