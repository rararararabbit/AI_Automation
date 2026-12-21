// 6.2／6.4：darwin 的 deny-default seatbelt 后端。
// profile 由有效策略编译出来，不是手抄的第二套权限：
// 读＝实测必要的系统只读依赖＋策略声明的读根＋可执行文件本体与其具名依赖；
// 写＝只有策略声明的写根；网络＝只有确切的 loopback 地址＋端口；其余一律默认拒绝。
// 这里刻意不放开可执行文件的整个父目录，也不接受 :*/0.0.0.0 这种"顺手宽一点"的写法。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { POLICY, PolicyFailure } from './resolve.mjs';
import { spawnManaged, processGroupMembers, ownedAlive } from '../task-runtime/coordinator.mjs';

export const SEATBELT_EXECUTABLE = '/usr/bin/sandbox-exec';
export const SEATBELT_PROFILE_SCHEMA = 'yondesign.seatbelt-profile/v1';

// 本机（macOS 26.6 / arm64）实测：dyld 在装载任何动态库之前就需要能 stat 根目录，
// 少了 (literal "/") 时 Node 静默 SIGABRT。除此之外系统层不再放开任何整段目录——
// /usr/lib、/usr/share、/System/Library、/private/etc、/dev 这些"看着人畜无害"的 subpath
// 在本机被逐条删过并复跑验证：dyld/系统框架走共享缓存，它们其实不需要（见 G6 Node 道实测记录）。
// 引擎自己的动态库必须按具名文件登记（engineReadDependencies），不靠父目录整段。
export const SYSTEM_READ_DEPENDENCIES = Object.freeze([
  { kind: 'literal', value: '/' },
  // 读侧也要 /dev/null：受管进程再起一个孩子时（`stdio:['ignore',…]` 会以 O_RDWR 打开 /dev/null），
  // 只给写不给读时 posix_spawn 当场 EPERM——真实 CLI preview 起静态服务器就撞在这一格。
  // 实测同一份 profile 加上这一条即翻正，换成 /dev/zero 不翻：补的是这一条具名声明，不放开 /dev 整段。
  { kind: 'literal', value: '/dev/null' },
]);
// 实测：Node 启动不需要任何 mach 查询；下面这五个是 os.userInfo() 与本机 DNS 配置要用的那五个。
// 保留具名子集而不是 (allow mach-lookup) 整条放开——后者等于把所有系统服务都当成自己的 helper。
export const NAMED_MACH_SERVICES = Object.freeze([
  'com.apple.system.opendirectoryd.libinfo',
  'com.apple.SystemConfiguration.DNSConfiguration',
  'com.apple.system.notification_center',
  'com.apple.logd',
  'com.apple.diagnosticd',
]);
// 写侧的内核惯例路径：任何进程都要能写 /dev/null；/dev/dtracehelper 本机实测不需要。
const SYSTEM_WRITE_DEPENDENCIES = Object.freeze(['/dev/null']);

const quote = value => `"${String(value).replace(/(["\\])/g, '\\$1')}"`;
const ruleList = entries => entries.map(entry => `(${entry.kind} ${quote(entry.value)})`).join('\n  ');
const insideRoot = (root, candidate) => {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

function readEntries(policy, executable) {
  const entries = [...SYSTEM_READ_DEPENDENCIES];
  for (const root of policy.readRoots ?? []) if (root !== '@system') entries.push({ kind: 'subpath', value: path.resolve(root) });
  // 可执行文件本体只给它自己那一条 literal：整目录放开等于让同目录里任何未登记二进制都能被执行侧读到。
  entries.push({ kind: 'literal', value: fs.realpathSync(executable.path) });
  for (const dependency of executable.engineReadDependencies ?? []) entries.push({ kind: dependency.kind, value: path.resolve(dependency.value) });
  // 具名登记的子孙执行体同样按单个文件读：装载一个二进制需要先能读到它。
  for (const literal of declaredChildExecs(executable)) entries.push({ kind: 'literal', value: literal });
  const seen = new Set();
  return entries.filter(entry => {
    const key = `${entry.kind}:${entry.value}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// 写根只来自策略：attempt 的输出根必须由 managed-execution 先证明它落在策略写根之内再进来，
// 这里不接受"调用方递一个 outputRoot 就多发一条写规则"。
function writeEntries(policy) {
  const entries = (policy.writeRoots ?? []).map(root => ({ kind: 'subpath', value: path.resolve(root) }));
  for (const extra of SYSTEM_WRITE_DEPENDENCIES) entries.push({ kind: 'literal', value: extra });
  return entries;
}

function networkRules(executable) {
  const rules = [];
  for (const endpoint of executable?.networkEndpoints ?? []) {
    const match = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(endpoint);
    if (!match) throw new PolicyFailure(POLICY.NETWORK, `端点必须是"127.0.0.1:端口"的确切形状，实得 ${endpoint}：:*、0.0.0.0 与主机名都不在这里放开`);
    const [, host, port] = match;
    if (host !== '127.0.0.1') throw new PolicyFailure(POLICY.NETWORK, `只允许 loopback 127.0.0.1，收到 ${endpoint}`);
    // 本机实测（sandbox-exec 直判）：seatbelt 的 network 地址过滤器只认 `localhost:端口` 或 `*`，
    // 写成 `127.0.0.1:端口` 会让整份 profile 解析失败（"host must be * or localhost in network address"，
    // 子进程一个字节都出不来，探针只看到"没有判决"）；写成 `literal "127.0.0.1:端口"` 解析得过却一条都不放（空规则）。
    // 所以登记面继续只收 127.0.0.1 的确切端口，装载面把它翻成 `localhost:确切端口`——通配在这里不出现。
    rules.push(`(allow network-outbound (remote ip ${quote(`localhost:${port}`)}))`);
    rules.push(`(allow network-bind (local ip ${quote(`localhost:${port}`)}))`);
    rules.push(`(allow network-inbound (local ip ${quote(`localhost:${port}`)}))`);
  }
  return rules;
}

// 具名的子孙：允许 exec 登记过的可执行文件、策略具名登记的子孙执行体与 sandbox-exec 本身，
// 不放开"任何子进程都能起"。登记项按字面路径与 realpath 各留一条（exec 判定走解析后的路径，
// 而 profile 里没有通配可写），除此之外一个执行体都起不来。
function declaredChildExecs(executable) {
  const out = [];
  for (const literal of executable?.childExecLiterals ?? []) {
    out.push(path.resolve(literal));
    try { out.push(fs.realpathSync(literal)); } catch { /* 存在性由 validatePolicy 判；这里只把解得出的那一份留进 profile */ }
  }
  return [...new Set(out)];
}

function processRules(executable) {
  const execTargets = [...new Set([SEATBELT_EXECUTABLE, fs.realpathSync(executable.path), ...declaredChildExecs(executable)])];
  return [
    '(allow process-fork)',
    '(allow signal (target self))',
    // 收回自己亲生孩子的那一条：受管子进程 `child.kill()` 在只有 target self 时被拒，Node 直接抛 `kill EPERM`
    // （真实 CLI preview 的 `stopStaticServer` 就停在这一格：静态服务器起了、写了端口，却收不掉，整次投递拖到超时）。
    // 这是本批实测出来"能跑通的几条里最窄的一条"：`other`/`session`/`all` 这三个目标名在本机 sandbox-exec 解析阶段
    // 就报 unbound variable（整份 profile 装载失败），bare `(allow signal)` 能跑但能把信号打到宿主进程组——
    // spawnManaged 以 detached 起独立组，所以 pgrp 这一格恰好只覆盖"这个受管进程＋它自己生的孩子"，
    // 组外（宿主 CLI 所在组）实测仍是 EPERM，见 tests/root-seatbelt-signal-pgrp-nested-reap.test.mjs 的 G4/G5。
    '(allow signal (target pgrp))',
    ...execTargets.map(target => `(allow process-exec (literal ${quote(target)}))`),
  ];
}

// mach 名单＝全局 baseline（引擎实测必需的那几个具名服务，原样不动）＋这一条通道自己具名请求的附加项。
// 附加项只进"声明它的那条通道"的 profile：同一份策略里另一条通道的 profile 必须逐字节不含它，
// 这样"给 Chrome 要一个 LaunchServices 服务"不会顺手把该服务送给所有 node／python 受管执行。
// 通配在这里不出现：项名由 resolve.mjs 的形状闸逐条钉成整名具名（machGlobalNameRefusal），装载面不再判一次。
function machNames(executable) {
  const baseline = NAMED_MACH_SERVICES.map(name => ({ name, origin: 'baseline' }));
  const additional = [...new Set(executable?.machGlobalNames ?? [])].map(name => ({ name, origin: 'channel' }));
  const seen = new Set(baseline.map(entry => entry.name));
  return [...baseline, ...additional.filter(entry => !seen.has(entry.name) && (seen.add(entry.name), true))];
}

// design.md 的接口名是 compilePolicy：策略进、profile 出，可核对、可摘要。
export function compilePolicy({ policy, executableId, extraReadRoots = [] }) {
  if (!policy?.executables?.length) throw new PolicyFailure(POLICY.MISSING, '没有有效策略就不编译 profile：策略缺失时受影响动作 BLOCKED，不是裸跑');
  const executable = policy.executables.find(item => item.id === executableId);
  if (!executable) throw new PolicyFailure(POLICY.EXECUTABLE, `profile 需要可执行文件 ${executableId} 的策略登记`);
  const reads = [...readEntries(policy, executable), ...extraReadRoots.map(value => ({ kind: 'subpath', value: path.resolve(value) }))];
  const writes = writeEntries(policy);
  const mach = machNames(executable);
  const lines = [
    '(version 1)',
    '(deny default)',
    '(allow sysctl-read)',
    `(allow mach-lookup\n  ${mach.map(entry => `(global-name ${quote(entry.name)})`).join('\n  ')})`,
    '(allow ipc-posix-shm)',
    '(allow file-read-metadata)',
    ...processRules(executable),
    `(allow file-read*\n  ${ruleList(reads)})`,
    writes.length > 1 ? `(allow file-write*\n  ${ruleList(writes)})` : '(allow file-write* (literal "/dev/null"))',
    ...networkRules(executable),
  ];
  const text = `${lines.join('\n')}\n`;
  return {
    schemaVersion: SEATBELT_PROFILE_SCHEMA,
    backend: 'darwin-seatbelt',
    executableId,
    policyDigest: policy.digest ?? null,
    text,
    sha256: crypto.createHash('sha256').update(text).digest('hex'),
    reads,
    writes,
    mach,
    // 这一行是给"有没有偷偷放宽"留的可读数：profile 里出现的每条规则类型都在这里分类。
    ruleKinds: lines.map(line => line.slice(1).split(/\s+/)[0]),
  };
}

export { compilePolicy as buildProfile };

// 拒绝证据的来源分开写：sandbox-exec 不把 deny 行稳定地打到 stderr，
// 所以"实际被拒"以子进程自己观察到的系统调用错误为准，stderr 里真出现的 deny 行另记。
export function collectDenials({ stderr, probeVerdicts }) {
  const stderrLines = String(stderr ?? '').split('\n').filter(line => /\bdeny\b/i.test(line));
  const observed = Object.entries(probeVerdicts ?? {}).filter(([, verdict]) => verdict?.denied === true)
    .map(([probe, verdict]) => ({ probe, kind: 'child-observed', error: verdict.error ?? null, path: verdict.path ?? null, endpoint: verdict.endpoint ?? null }));
  const unexpected = Object.entries(probeVerdicts ?? {}).filter(([, verdict]) => verdict?.expected === 'denied' && verdict?.denied !== true)
    .map(([probe, verdict]) => ({ probe, kind: 'NEGATIVE_PROBE_DID_NOT_DENY', observed: verdict }));
  return {
    stderrDenials: stderrLines,
    childObserved: observed,
    unexpectedAllowances: unexpected,
    total: stderrLines.length + observed.length,
    sources: [stderrLines.length ? 'sandbox-exec-stderr' : null, observed.length ? 'child-observed-syscall-error' : null].filter(Boolean),
  };
}

// 真执行：argv 直接交给内核（不经 shell），进程组由 5.2 那份共享受管协议建立并持有启动身份。
// 取消／超时都以"整组闭合"为收尾条件：close 之后还要按组号实测残留清零才回报。
export async function spawnSandboxed({ profile, argv, cwd, env, timeoutMs = 60000, profileDir, maxOutputBytes = 8 * 1024 * 1024, onChunk = null, cancel = null, markers = [], input = null, waitedForGroupClear = true }) {
  if (!Array.isArray(argv) || argv.length < 1) throw new PolicyFailure(POLICY.ARGV, 'spawnSandboxed 需要 argv 数组');
  if (!env || typeof env !== 'object') throw new PolicyFailure(POLICY.ENV, '受管执行必须显式给出环境对象（空对象也要）：不再整包继承 process.env');
  fs.mkdirSync(profileDir, { recursive: true });
  const profileFile = path.join(profileDir, `${profile.sha256.slice(0, 16)}.sb`);
  fs.writeFileSync(profileFile, profile.text);
  // 预先取消：连启动都不给。起了再杀会把"没执行"写成"执行过又取消"，那是两种事实。
  if (cancel?.aborted === true) {
    return {
      preCancelled: true, launched: false, profileFile, profileSha256: profile.sha256,
      done: Promise.resolve({ kind: 'pre-cancelled', status: null, signal: null, stdout: '', stderr: '', durationMs: 0, outputBytes: { stdout: 0, stderr: 0 }, truncated: false, launched: false, profileFile, profileSha256: profile.sha256 }),
    };
  }
  const managed = spawnManaged([SEATBELT_EXECUTABLE, '-f', profileFile, ...argv], {
    cwd, env, markers, maxOutputBytes, input,
    // 装载 profile 之后 exec 的是 argv[0] 那个真执行体，标识要按它来核，不按包装器。
    identityFragments: [...argv.slice(0, 2), ...markers],
    onChunk: chunk => onChunk?.(chunk),
  });
  const startedAt = Date.now();
  let resolveOuter = null;
  const done = new Promise(resolve => { resolveOuter = resolve; });
  let settled = false;
  // 预算／取消一旦落地就是这一次的结论：晚到的自然退出不能把它改写成"跑完了"。
  // 此前这里只有一个"谁先 resolve 谁写"的闩，于是终止失败的那一次会以 exit 0 签成 PASS（本机实测 9 秒 worker 用掉 3 秒预算仍报 PASS）。
  let preempt = null;
  const report = row => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (abortListener) cancel?.removeEventListener?.('abort', abortListener);
    resolveOuter(row);
  };
  const finish = async extra => {
    const closed = await managed.closed;
    const accounting = managed.outputAccounting();
    const group = waitedForGroupClear ? await managed.waitForGroupClear({ ignore: [] }) : null;
    const output = managed.output();
    const breach = extra.breach ?? preempt ?? null;
    return {
      kind: breach ? breach.kind : (closed.signal ? 'signalled' : 'exit'),
      status: breach ? null : closed.code, signal: breach ? breach.signal ?? closed.signal : closed.signal,
      reason: breach ? breach.reason : null,
      stdout: output.stdout, stderr: output.stderr,
      durationMs: Date.now() - startedAt, outputBytes: accounting.bytes,
      truncated: accounting.truncated.stdout || accounting.truncated.stderr, truncation: accounting.truncated,
      launched: true, pid: managed.identity.pid, pgid: managed.identity.pgid, startedAt: managed.identity.startedAt,
      groupClose: group, profileFile, profileSha256: profile.sha256,
      // 请求字节是不是真送到了那条 stdin，是要量的：写失败（子进程提前退出）不能折成"发过了"。
      stdin: managed.stdinStatus(),
      terminate: breach ? breach.terminate ?? null : null,
      // 终止发不出去是"锁还捏在别人手里"，不是"这一组已经自己退了"：留着名字，收尾才能据此继续持有。
      terminateRefused: breach ? breach.terminateRefused ?? null : null,
    };
  };
  const stopAndReport = async kind => {
    if (preempt) return;
    preempt = {
      kind, firedAtMs: Date.now() - startedAt, signal: 'SIGKILL',
      reason: kind === 'timeout' ? `超过登记的 ${timeoutMs}ms 预算，按本次进程组终止` : '调用方取消，按本次进程组终止',
    };
    try { preempt.terminate = managed.terminate('SIGKILL'); }
    catch (error) { preempt.terminateRefused = { code: String(error.code ?? error.name ?? 'UNKNOWN'), reason: String(error.message ?? error).split('\n')[0] }; }
    report(await finish({ breach: preempt }));
  };
  const timer = setTimeout(() => { stopAndReport('timeout'); }, timeoutMs);
  let abortListener = null;
  if (cancel) {
    abortListener = () => { stopAndReport('cancelled'); };
    if (cancel.aborted) abortListener();
    else cancel.addEventListener?.('abort', abortListener, { once: true });
  }
  // 自然退出与"超时／取消驱动的终止"共用同一个收敛点，只发一份结论；
  // 但结论的形态由先落地的那件事决定：预算先到就写 timeout，晚到的 exit 0 不许把它改回"跑完了"。
  finish({}).then(report);
  return { managed, done, profileFile, profileSha256: profile.sha256, pid: managed.identity.pid, pgid: managed.identity.pgid, identity: managed.identity, terminate: signal => managed.terminate(signal), groupMembers: () => processGroupMembers(managed.identity.pgid), alive: () => ownedAlive(managed.identity) };
}
