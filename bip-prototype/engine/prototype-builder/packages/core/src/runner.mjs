// The capability protocol: JSON in on stdin, JSON out on stdout, logs on stderr, no shell.
// A Pack that is absent, incompatible, unparseable, timed out or non-zero is a reported failure.
// Only a result envelope that binds back to this exact request counts as an answer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { CORE_API_VERSION, checkCompatibility, declaredPrograms } from './registry.mjs';
import { PackFailure } from './errors.mjs';
import { upgradeProtocolId } from './legacy-compat.mjs';
import { REQUEST_SCHEMA, RESULT_SCHEMA, assertEnvelopeBinding } from './runner-protocol.mjs';

// 两条入口共用的协议常量与绑定核验都住在 runner-protocol.mjs；这里继续原样导出，
// 直接 import 本文件的调用方（如 Pack SDK）不必改路径。
export { REQUEST_SCHEMA, RESULT_SCHEMA };
export const DEFAULT_TIMEOUT_MS = 120000;

// 一次调用的进程回执叫什么名字，只有这一处说了算（三处生产者共用：runner 的两条返回路径与 Core 的拒答记录）。
// 核验侧那条"由 stdout 换个后缀"的推导**故意**不走这里——它锚的是"与那份 stdout 同一个目录的同名兄弟"，
// 换成按 packId＋capability 现算就等于让文档自己说记录叫什么（同名不同目录、或名字被改，都会静默错位）。
export const capabilityCallRecordName = (packId, capability) => `${packId}-${capability}.call.json`;

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

export function buildRequest({ capability, designPlan = null, runId, context = {}, coreApi = CORE_API_VERSION }) {
  return {
    schemaVersion: REQUEST_SCHEMA,
    coreApi,
    runId,
    capability,
    designPlan,
    context: { engine: context.engine ?? 'modular', ...context },
  };
}

// 'node' means this very interpreter, so a Pack call does not depend on which node PATH resolves.
const resolveProgram = program => (program === 'node' ? process.execPath : program);

// Contract violations are reported the same way as execution failures: a structured result plus a
// call record on disk. An attempt that never started still has to be auditable.
function recordAttempt(evidenceDir, pack, capability, fields) {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const metaFile = path.join(evidenceDir, capabilityCallRecordName(pack.manifest.id, capability));
  const record = {
    recorder: 'yondesign.capability-call/v1',
    packId: pack.manifest.id,
    packVersion: pack.manifest.version,
    packContentDigest: pack.contentDigest,
    capability,
    startedAt: new Date().toISOString(),
    kind: 'not-started',
    exitCode: null,
    signal: null,
    error: null,
    ...fields,
  };
  fs.writeFileSync(metaFile, JSON.stringify(record, null, 2) + '\n');
  return { status: record.code, code: record.code, capability, message: record.message, packId: pack.manifest.id, exitCode: null, durationMs: 0, metaFile, logs: null };
}

// 一次 capability 调用的三段各自独立：解析 argv／跑子进程／解读结果。同步与异步入口共用后两段，
// 否则"异步路径的超时／错信封／无退出码"会变成第二套判定，两边的分类迟早不再一致。
function resolveInvocation({ pack, capability, definition }) {
  const programs = declaredPrograms(pack);
  const program = definition.command[0];
  if (!programs.has(program)) {
    return { refusal: { code: 'PROGRAM_NOT_DECLARED', message: `Pack ${pack.manifest.id} 未在 requires.programs 声明程序 '${program}'`, declared: [...programs], argv: definition.command } };
  }
  try {
    const argv = definition.command.map((entry, index) => {
      if (index === 0) return resolveProgram(entry);
      if (!entry.startsWith('./')) return entry;
      const target = path.resolve(pack.dir, entry.slice(2));
      if (target !== pack.dir && !target.startsWith(pack.dir + path.sep)) throw new PackFailure('PATH_ESCAPE', `capability 脚本越出 Pack 目录：${entry}`, { entry, packDir: pack.dir });
      if (!fs.existsSync(target)) throw new PackFailure('SCHEMA_INVALID', `capability 脚本不存在：${target}`, { entry });
      // A lexical check alone is not containment: resolve to the real file so a link out of the Pack
      // is caught at the moment the command would execute, not when the manifest was written.
      const root = pack.realDir ?? fs.realpathSync(pack.dir);
      const real = fs.realpathSync(target);
      if (real !== root && !real.startsWith(root + path.sep)) throw new PackFailure('PATH_ESCAPE', `capability 脚本经链接越出 Pack 真实目录：${entry} → ${real}`, { entry, resolved: real, packRealDir: root });
      return real;
    });
    return { argv };
  } catch (error) {
    return { refusal: { code: error instanceof PackFailure ? error.code : 'SCHEMA_INVALID', message: error.message, argv: definition.command } };
  }
}

// 把一次已跑完的调用的原始观察值分类成结论。stdout/stderr 文本由调用方交进来，
// 同步路径是 spawnSync 的缓冲，异步路径是自己收集的全量缓冲——两条路径都经过同一份判定。
export function interpretCall({ pack, capability, definition, requestSha256, budgetMs, budgetSource, durationMs, observation, files, executionSurface = null }) {
  const { kind, status, signal, error, stdout, stderr, cancelled = false } = observation;
  const record = {
    // 这一行是"受管通道跑出来的"还是"没给策略所以裸跑的"：两个事实不能都写成"调用过"。
    // 矩阵与报告读这个字段，不读"有没有回执文件"。
    executionSurface: executionSurface ?? { surface: 'direct', reason: '调用没有给受管通道：这一次是裸投递，不是 runManaged 的受管执行' },
    // 本次真的用了多大预算、是谁给的：Pack 在 manifest 里写的 timeoutMs 此前会被调用方无条件传下来的
    // 一个数顶掉，事后从记录里看不出"声明的预算生效了没有"。
    budgetMs,
    budgetSource,
    argv: files.argv ?? definition.command,
    cwd: files.cwd ?? pack.dir,
    startedAt: files.startedAt,
    recorder: 'yondesign.capability-call/v1',
    packId: pack.manifest.id,
    packVersion: pack.manifest.version,
    packContentDigest: pack.contentDigest,
    capability,
    durationMs,
    requestSha256,
    kind,
    exitCode: kind === 'exit' ? status : null,
    signal: signal ?? null,
    error: error ? String(error) : null,
    cancelled,
    stdoutBytes: (stdout ?? '').length,
    stderrBytes: (stderr ?? '').length,
    stdoutSha256: sha256(stdout ?? ''),
    logs: { stdout: files.stdoutFile, stderr: files.stderrFile },
  };
  const metaFile = files.metaFile;
  fs.writeFileSync(metaFile, JSON.stringify(record, null, 2) + '\n');

  const fail = (code, message) => ({ status: code, code, capability, message, packId: pack.manifest.id, exitCode: kind === 'exit' ? status : null, durationMs, requestSha256, logs: record.logs, metaFile, executionSurface: record.executionSurface, ...(cancelled ? { cancelled: true } : {}) });

  if (cancelled) return fail('NO_EXIT_CODE', `capability '${capability}' 被显式取消（signal=${signal}）：取消不是成功，也不是超时`);
  if (kind === 'timeout') return fail('TIMEOUT', `capability '${capability}' 超过 ${budgetMs}ms（预算来源 ${budgetSource}）被终止`);
  if (kind === 'spawn-error') return fail('PROCESS_FAILED', `capability '${capability}' 无法启动：${record.error}`);
  if (kind === 'signal') return fail('NO_EXIT_CODE', `capability '${capability}' 无退出码（signal=${record.signal}），不视为成功`);

  // A printed verdict outranks the exit code, but only when it is a well-formed envelope bound to
  // this request: a Pack that reports FAIL and exits 1 is an executed failure, not a crash.
  let envelope = null;
  try { envelope = JSON.parse(stdout); } catch { envelope = null; }
  if (upgradeProtocolId(envelope?.schemaVersion) !== RESULT_SCHEMA) {
    if (status !== 0) {
      // A crash without an envelope still has to say *why*: the Pack's own stderr is the only record of a
      // missing declared dependency, and dropping it turns "the artefact named in the manifest was not
      // installed" into an unhelpful exit code. Core stays product-agnostic - it forwards what the Pack
      // said, it does not name any product itself.
      const tail = String(stderr ?? '').trim().split('\n').filter(Boolean).slice(-3).join(' / ');
      return fail('PROCESS_FAILED', `capability '${capability}' 退出码 ${status}，且未返回结果信封${tail ? `；Pack 的 stderr：${tail.slice(0, 400)}` : ''}`);
    }
    return fail('SCHEMA_INVALID', `capability '${capability}' 的 stdout 不是合法 JSON 信封`);
  }
  const binding = assertEnvelopeBinding(envelope, { capability, pack, requestSha256 });
  if (!binding.ok) return { ...fail(binding.code, binding.message), ...(binding.details ?? {}) };
  // A verdict the Pack actually returned is kept, with its real exit code and response digest. A
  // reported FAIL or UNSUPPORTED must survive into the evidence, not degrade into NOT_RUN upstream.
  if (envelope.status === 'UNSUPPORTED') return { status: 'UNSUPPORTED', code: 'UNSUPPORTED', capability, packId: pack.manifest.id, message: envelope.message ?? `Pack 明确不支持 '${capability}'`, exitCode: status, responseSha256: record.stdoutSha256, durationMs, requestSha256, data: envelope.data ?? null, logs: record.logs, metaFile };
  // 拒因缺省时不能落回 'PROCESS_FAILED'：那个码在本文件里专指"子进程崩了／没给出信封"
  // （见上面 spawn-error 与 SCHEMA_INVALID 两处）。Pack 明确回了 FAIL 但没带码，是"答了、答得没名字"，
  // 两者混成一个就会让读 code 的脚本把一次诚实拒答当成崩溃（评审 A／B 第 8 轮各登记过一次）。
  if (envelope.status === 'FAIL') return { status: 'FAIL', code: envelope.failureCode ?? 'PACK_REFUSED_UNNAMED', capability, packId: pack.manifest.id, message: envelope.message ?? 'Pack 返回 FAIL', exitCode: status, responseSha256: record.stdoutSha256, durationMs, requestSha256, data: envelope.data ?? null, warnings: Array.isArray(envelope.warnings) ? envelope.warnings : [], evidence: Array.isArray(envelope.evidence) ? envelope.evidence : [], logs: record.logs, metaFile };
  if (envelope.status !== 'OK') return fail('SCHEMA_INVALID', `响应 status 非法：${envelope.status}`);
  if (status !== 0) return fail('ENVELOPE_MISMATCH', `信封 status=OK 但进程退出码 ${status}，两者矛盾时不判成功`);
  if (!envelope.data || typeof envelope.data !== 'object') return fail('SCHEMA_INVALID', 'status=OK 缺少 data 对象');

  return {
    status: 'PASS',
    packId: pack.manifest.id,
    packVersion: pack.manifest.version,
    capability,
    data: envelope.data,
    evidence: Array.isArray(envelope.evidence) ? envelope.evidence : [],
    warnings: Array.isArray(envelope.warnings) ? envelope.warnings : [],
    durationMs,
    exitCode: status,
    requestSha256,
    responseSha256: record.stdoutSha256,
    logs: record.logs,
    executionSurface: record.executionSurface,
    metaFile,
  };
}

// 默认受管通道（6.7 那份唯一执行入口）：有效策略正文＋登记执行体＋attempt 主体三样齐了才投递。
// 请求字节走同一条 stdin；回执里的 profile／subjectBinding／probe 就是这一行的身份，落在 call record 的 executionSurface 上。
// 没放行时（缺资格、主体不绑、探针没结论、越界被拒）原因原样带出去，不折成"信封不合法"，也不退回裸跑。
async function callManagedCapability({ pack, capability, definition, managed, argv, requestText, requestSha256, budgetMs, budgetSource, files, workDir, evidenceDir, onChunk, cancel }) {
  const { runManaged } = await import('./policy/managed-execution.mjs');
  const startedAt = new Date().toISOString();
  const t0 = process.hrtime.bigint();
  const result = await runManaged({
    policy: managed.policy,
    executableId: managed.executableId,
    lane: managed.lane ?? 'node',
    argv,
    cwd: workDir,
    outputs: managed.attempt?.outputRoot ? [managed.attempt.outputRoot] : [],
    evidenceDir: managed.evidenceDir ?? path.join(evidenceDir, 'managed'),
    attempt: managed.attempt ?? null,
    qualification: managed.qualification ?? null,
    runProbe: managed.runProbe ?? null,
    expectedPolicyDigest: managed.policy.digest,
    timeoutMs: budgetMs,
    // 环境只带"调用方点名要交给这次调用的"那一份，并且仍由通道的白名单筛：
    // 整包继承 process.env 会把宿主环境的几十个变量当成"调用方自带"（检查器直接拒），
    // 而以前这里什么都不传，TMPDIR 这类生产构建器要用的路径就被静默丢掉，孩子只能回落到 /tmp——
    // 那是写根之外，EPERM 看起来像"沙箱太严"，其实是这一层漏了传递。
    env: managed.env ?? {},
    cancel: cancel ?? null,
    onChunk: onChunk ?? null,
    input: requestText,
    protectedRoots: managed.protectedRoots ?? [],
    record: managed.record ?? null,
  });
  const durationMs = Math.round(Number(process.hrtime.bigint() - t0) / 1e6 * 1000) / 1000;
  const ran = result.ran ?? null;
  const surface = {
    surface: 'managed',
    receiptFile: result.receiptFile ?? null,
    profileSha256: result.receipt?.profileSha256 ?? null,
    policyDigest: result.receipt?.policyDigest ?? result.policyDigest ?? null,
    subjectBinding: result.receipt?.subjectBinding ?? null,
    probe: result.receipt?.probe ?? null,
    stdin: result.receipt?.stdin ?? null,
    groupClose: result.receipt?.groupClose ?? null,
    managedStatus: result.status,
    managedCode: result.code ?? null,
    lane: managed.lane ?? 'node',
    executableId: managed.executableId,
    cwd: workDir,
    argv,
    startedAt,
    budgetMs,
    budgetSource,
  };
  if (result.status !== 'PASS') {
    fs.writeFileSync(files.stdoutFile, result.stdout ?? '');
    fs.writeFileSync(files.stderrFile, result.stderr ?? '');
    const code = result.code === 'TIMEOUT' ? 'TIMEOUT'
      : result.code === 'CANCELLED' ? 'NO_EXIT_CODE'
      : String(result.code ?? 'EXECUTION_BLOCKED_BY_POLICY');
    const message = `受管通道没有放行这一次投递（${code}）：${String(result.reason ?? '').split('\n')[0]}`;
    // metaFile 由同一份登记函数落，形状与其余拒因一致；进程到底起没起来按 ran 记，不写"not-started"顶替。
    const written = recordAttempt(evidenceDir, pack, capability, {
      code,
      message,
      argv,
      cwd: workDir,
      startedAt,
      budgetMs,
      budgetSource,
      kind: ran ? String(ran.kind ?? 'exit') : 'not-started',
      exitCode: ran?.status ?? null,
      signal: ran?.signal ?? null,
      error: result.reason ?? null,
      stdoutBytes: (result.stdout ?? '').length,
      stderrBytes: (result.stderr ?? '').length,
      managed: surface,
    });
    // 受管投递**没被放行**时也必须把执行面交出去：executor.mjs:266-268 读的就是 executionSurface 这个键，
    // 缺了它就落回 'unknown'——于是"真经 runManaged 投递、只是这次没签字"与"根本不知道走了哪条路"
    // 在账面上变成同一行，而这一步恰好是本该最能自证受管的那一步。managed 这个旧键原样保留。
    return { status: 'FAIL', code, capability, message, packId: pack.manifest.id, exitCode: ran?.status ?? null, durationMs, requestSha256, logs: { stdout: files.stdoutFile, stderr: files.stderrFile }, metaFile: written.metaFile, managed: surface, executionSurface: surface };
  }
  fs.writeFileSync(files.stdoutFile, result.stdout ?? '');
  fs.writeFileSync(files.stderrFile, result.stderr ?? '');
  return interpretCall({
    pack,
    capability,
    definition,
    requestSha256,
    budgetMs,
    budgetSource,
    durationMs,
    observation: { kind: ran?.kind ?? 'exit', status: ran?.status ?? 0, signal: ran?.signal ?? null, error: null, stdout: result.stdout ?? '', stderr: result.stderr ?? '', cancelled: false },
    files: { ...files, startedAt, argv, cwd: workDir },
    executionSurface: surface,
  });
}

// 两条入口共用同一份前置与同一组回执文件名：名字一旦各算各的，被绑定的历史原件就读不到记录。
function preflightCall({ pack, capability, request, evidenceDir, timeoutMs, timeoutSource = null, cwd }) {
  const definition = pack.manifest.capabilities?.[capability];
  if (!definition) {
    return { refusal: recordAttempt(evidenceDir, pack, capability, { code: 'UNSUPPORTED', message: `Pack ${pack.manifest.id} 未声明 capability '${capability}'` }) };
  }
  checkCompatibility(pack);
  const resolved = resolveInvocation({ pack, capability, definition });
  if (resolved.refusal) return { refusal: recordAttempt(evidenceDir, pack, capability, resolved.refusal) };
  const requestText = JSON.stringify(request);
  const budgetMs = timeoutMs ?? definition.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    definition,
    argv: resolved.argv,
    requestText,
    requestSha256: sha256(requestText),
    budgetMs,
    budgetSource: timeoutSource ?? (timeoutMs !== undefined && timeoutMs !== null ? 'caller' : definition.timeoutMs ? 'pack-manifest' : 'core-default'),
    workDir: cwd ?? pack.dir,
    files: (() => {
      fs.mkdirSync(evidenceDir, { recursive: true });
      return {
        stdoutFile: path.join(evidenceDir, `${pack.manifest.id}-${capability}.stdout.json`),
        stderrFile: path.join(evidenceDir, `${pack.manifest.id}-${capability}.stderr.log`),
        metaFile: path.join(evidenceDir, capabilityCallRecordName(pack.manifest.id, capability)),
      };
    })(),
  };
}

export function callCapability({ pack, capability, request, evidenceDir, timeoutMs, timeoutSource = null, cwd, managed = null }) {
  if (managed) throw new PackFailure('MANAGED_CHANNEL_ASYNC_ONLY', '受管通道只在异步入口提供（executeAttempt 用的那条）：同步这条要受管执行请显式走 core.runManaged，不在这里默默忽略一个 managed 参数', { packId: pack.manifest.id, capability });
  const prepared = preflightCall({ pack, capability, request, evidenceDir, timeoutMs, timeoutSource, cwd });
  if (prepared.refusal) return prepared.refusal;
  const { definition, argv, requestText, requestSha256, budgetMs, budgetSource, files, workDir } = prepared;
  const startedAt = new Date().toISOString();
  const t0 = process.hrtime.bigint();
  const spawned = spawnSync(argv[0], argv.slice(1), {
    cwd: workDir,
    input: requestText,
    encoding: 'utf8',
    timeout: budgetMs,
    killSignal: 'SIGKILL',
    maxBuffer: 256 * 1024 * 1024,
    env: process.env,
  });
  const durationMs = Math.round(Number(process.hrtime.bigint() - t0) / 1e6 * 1000) / 1000;
  fs.writeFileSync(files.stdoutFile, spawned.stdout ?? '');
  fs.writeFileSync(files.stderrFile, spawned.stderr ?? '');
  const kind = spawned.error ? (spawned.error.code === 'ETIMEDOUT' ? 'timeout' : 'spawn-error') : spawned.status === null ? 'signal' : 'exit';
  return interpretCall({
    pack,
    capability,
    definition,
    requestSha256,
    budgetMs,
    budgetSource,
    durationMs,
    observation: { kind, status: spawned.status, signal: spawned.signal ?? null, error: spawned.error ? (spawned.error.message || spawned.error.code) : null, stdout: spawned.stdout ?? '', stderr: spawned.stderr ?? '' },
    files: { ...files, startedAt, argv, cwd: workDir },
  });
}

// 5.2：异步入口。同一份前置、同一份结果判定，只是把子进程换成非阻塞 spawn，
// 并把 stdout/stderr 的分块身份持久成进度事件——运行中可观察，结束后仍能按全量字节复核。
export function callCapabilityAsync({ pack, capability, request, evidenceDir, timeoutMs, timeoutSource = null, cwd, onChunk = null, cancel = null, env = null, managed = null } = {}) {
  const prepared = preflightCall({ pack, capability, request, evidenceDir, timeoutMs, timeoutSource, cwd });
  if (prepared.refusal) return Promise.resolve(prepared.refusal);
  const { definition, argv, requestText, requestSha256, budgetMs, budgetSource, files, workDir } = prepared;
  // 受管通道是异步这条：默认执行入口（executeAttempt）走的就是它。
  if (managed) {
    if (!managed.policy) return Promise.reject(new PackFailure('POLICY_REQUIRED', '受管通道要的是有效策略正文（含 executables 的那一份），不是 policyDigest：策略缺失时受影响动作 BLOCKED，不退回裸跑', { packId: pack.manifest.id, capability }));
    if (!managed.executableId) return Promise.reject(new PackFailure('EXECUTABLE_REQUIRED', '受管通道必须指明登记的执行体 id：省略它等于让调用方猜要装载哪份 profile', { packId: pack.manifest.id, capability }));
    if (!managed.attempt || managed.attempt.taskId === undefined || managed.attempt.revision === undefined || managed.attempt.stage === undefined || managed.attempt.inputSnapshotDigests === undefined) {
      return Promise.reject(new PackFailure('ATTEMPT_SUBJECT_REQUIRED', '受管通道要带 attempt 主体（projectId／taskId／revision／stage／inputSnapshotDigests）：不绑主体的执行不能签给这一次尝试', { packId: pack.manifest.id, capability, attempt: managed.attempt ?? null }));
    }
    return callManagedCapability({ pack, capability, definition, managed, argv, requestText, requestSha256, budgetMs, budgetSource, files, workDir, evidenceDir, onChunk, cancel });
  }
  const startedAt = new Date().toISOString();
  const t0 = process.hrtime.bigint();
  return new Promise(resolve => {
    const child = spawn(argv[0], argv.slice(1), { cwd: workDir, env: env ?? process.env });
    // 证据文件在子进程起来那一刻就打开并逐块追加＋fsync：进程还在跑时读侧就能拿到前缀，
    // 中途被杀也不丢已经产生的字节。结束时的判定用的是这份文件读回来的内容，不是内存里的第二份。
    const sinks = { stdout: fs.openSync(files.stdoutFile, 'w'), stderr: fs.openSync(files.stderrFile, 'w') };
    const counters = { stdout: 0, stderr: 0 };
    let settled = false;
    let observation = null;
    const collect = stream => chunk => {
      const piece = Buffer.from(chunk);
      fs.writeSync(sinks[stream], piece);
      fs.fsyncSync(sinks[stream]);
      if (onChunk) onChunk({ stream, index: counters[stream]++, bytes: piece.length, sha256: sha256(piece), chunk: piece, file: stream === 'stdout' ? files.stdoutFile : files.stderrFile });
    };
    child.stdout.on('data', collect('stdout'));
    child.stderr.on('data', collect('stderr'));
    const closeSinks = () => {
      for (const stream of ['stdout', 'stderr']) {
        try { fs.fsyncSync(sinks[stream]); } catch { /* 句柄可能已随进程失效 */ }
        try { fs.closeSync(sinks[stream]); } catch { /* 已经关过 */ }
      }
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      closeSinks();
      const stdout = fs.readFileSync(files.stdoutFile, 'utf8');
      const stderr = fs.readFileSync(files.stderrFile, 'utf8');
      const durationMs = Math.round(Number(process.hrtime.bigint() - t0) / 1e6 * 1000) / 1000;
      resolve(interpretCall({
        pack,
        capability,
        definition,
        requestSha256,
        budgetMs,
        budgetSource,
        durationMs,
        observation: { ...(observation ?? { kind: 'exit', status: child.exitCode, signal: child.signalCode, error: null }), stdout, stderr },
        files: { ...files, startedAt, argv, cwd: workDir },
      }));
    };
    const timer = setTimeout(() => {
      observation = { kind: 'timeout', status: null, signal: 'SIGKILL', error: 'ETIMEDOUT' };
      child.kill('SIGKILL');
    }, budgetMs);
    if (cancel) {
      const abort = () => { observation = { kind: 'signal', status: null, signal: 'SIGTERM', error: null, cancelled: true }; child.kill('SIGTERM'); };
      if (cancel.aborted) abort();
      else if (typeof cancel.addEventListener === 'function') cancel.addEventListener('abort', abort);
    }
    child.on('error', error => {
      observation = { kind: error?.code === 'ETIMEDOUT' ? 'timeout' : 'spawn-error', status: null, signal: null, error: error?.message || error?.code };
      finish();
    });
    child.on('close', (code, signal) => {
      if (observation) { finish(); return; }
      observation = signal ? { kind: 'signal', status: code, signal, error: null } : { kind: 'exit', status: code, signal: null, error: null };
      finish();
    });
    child.stdin.end(requestText);
  });
}
