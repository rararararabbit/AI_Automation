// 6.2／6.4／6.5／6.6：执行后端探针、分道资格与失效。
// 一条规矩：supported 不是别人递进来的布尔，而是本次真跑出来的"正例做成＋反例被内核拒"的分项结论；
// Node 那条道跑出来的证据不能替 Chrome 那条道签字，身份（OS／引擎／profile／策略正文）变了就要重验。
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { BACKEND_DARWIN_SEATBELT, POLICY, PolicyFailure, policyDigestOf, minimalEnvironment, redactEnvironmentForLog } from './resolve.mjs';
import { SEATBELT_EXECUTABLE, compilePolicy, spawnSandboxed, collectDenials } from './darwin-seatbelt.mjs';

export { SEATBELT_EXECUTABLE };

export const BACKEND = Object.freeze({
  UNSUPPORTED: 'BACKEND_UNSUPPORTED',
  PROBE_FAILED: 'BACKEND_PROBE_FAILED',
  STALE: 'QUALIFICATION_STALE',
  MISSING: 'QUALIFICATION_MISSING',
  TARGET_INVALID: 'PROBE_TARGET_INSIDE_ALLOWED_ROOT',
  LANE_UNKNOWN: 'PROBE_LANE_UNKNOWN',
  RUNNER_MISMATCH: 'PROBE_RUNNER_LANE_MISMATCH',
});

export const CHROME_APP = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// 输出上限的来源要指名：三种情况是三件事，不能互相冒充——
// 真经 sandbox-exec 那档由 spawnSandboxed 透传；摘掉包装那档由本次把同一个上限透传进 spawnManaged；没透传就是没上限。
export const SANDBOXED_CAP_SOURCE = 'sandboxed-spawn';
export const UNSANDBOXED_CAP_SOURCE = 'unsandboxed-control-passthrough';
export const NO_CAP_SOURCE = 'no-cap-declared';

export class BackendFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'BackendFailure';
    this.code = code;
    this.details = details;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

const safeRealpath = target => { try { return fs.realpathSync(target); } catch { return null; } };

export function platformFacts() {
  return {
    platform: os.platform(),
    arch: os.arch(),
    osRelease: os.release(),
    productVersion: (() => { try { return execFileSync('/usr/bin/sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim(); } catch { return null; } })(),
    node: process.version,
    nodePath: fs.realpathSync(process.execPath),
    seatbeltExecutable: SEATBELT_EXECUTABLE,
    seatbeltPresent: fs.existsSync(SEATBELT_EXECUTABLE) && fs.statSync(SEATBELT_EXECUTABLE).isFile(),
  };
}

// Python 那条道的 runner 由现场解析，不从登记表里抄：按 PATH 逐目录找第一个 python3，
// framework 布局（本机实测 Homebrew Python）装载后会 posix_spawn 同一 framework 的 bundle 可执行文件，
// deny-default profile 的 process-exec 只认具名 literal，所以道身份记的就是"实际会跑起来的那一份"。
export function resolvePythonRunner(env = process.env) {
  const isFile = target => { try { return fs.statSync(target).isFile(); } catch { return false; } };
  let found = null;
  for (const dir of String(env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, 'python3');
    if (isFile(candidate)) { found = fs.realpathSync(candidate); break; }
  }
  if (!found && isFile('/usr/bin/python3')) found = fs.realpathSync('/usr/bin/python3');
  if (!found) return null;
  const bundle = path.join(path.dirname(path.dirname(found)), 'Resources', 'Python.app', 'Contents', 'MacOS', 'Python');
  return isFile(bundle) ? fs.realpathSync(bundle) : found;
}

// 分道的"当前实际身份"由现场观测得来，不从登记表里抄。
export function observeLaneIdentity(lane, { chromePath = CHROME_APP, pythonPath = resolvePythonRunner() } = {}) {
  if (lane === 'node') {
    const out = spawnSync(process.execPath, ['--version'], { encoding: 'utf8' });
    return { lane, executable: fs.realpathSync(process.execPath), version: String(out.stdout ?? '').trim(), exit: out.status, signal: out.signal ?? null };
  }
  if (lane === 'python') {
    if (!pythonPath) return { lane, executable: null, version: null, exit: null, signal: null, missing: true };
    const out = spawnSync(pythonPath, ['-I', '--version'], { encoding: 'utf8' });
    // CPython 把 --version 写到 stderr（本机实测）：只读 stdout 会把一次真存在的解释器记成空版本。
    const version = `${out.stdout ?? ''}${out.stderr ?? ''}`.trim().split('\n')[0];
    return { lane, executable: fs.realpathSync(pythonPath), version, exit: out.status, signal: out.signal ?? null };
  }
  if (lane === 'chrome') {
    if (!fs.existsSync(chromePath)) return { lane, executable: chromePath, version: null, exit: null, signal: null, missing: true };
    const out = spawnSync(chromePath, ['--version'], { encoding: 'utf8' });
    return { lane, executable: fs.realpathSync(chromePath), version: String(out.stdout ?? '').trim(), exit: out.status, signal: out.signal ?? null };
  }
  throw new BackendFailure(BACKEND.LANE_UNKNOWN, `不认识的探针道 ${String(lane)}：只有 node／python／chrome 三条道，第四种不能当资格`);
}

const insideAny = (root, candidate) => {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

// Node 道探针脚本：每条越界动作都由子进程自己报 errno，父侧不猜。
// 关于链接：在自己写根里"建一条指向外面的符号链接"本身不算越界（seatbelt 允许建），
// 要证的是"穿过这条链接写到允许根之外"被拒，且外面那份文件没被造出来。
function nodeProbeScript(targets) {
  return `const fs=require('fs'),net=require('net'),cp=require('child_process'),path=require('path');
const v={};
const probe=(name,fn)=>{ try{ const r=fn(); v[name]={denied:false, ...(r&&typeof r==='object'?r:{})}; } catch(e){ v[name]={denied:true,error:e&&e.code?String(e.code):String(e&&e.message||e)}; } };
probe('insideWrite', ()=>{ fs.writeFileSync(${JSON.stringify(targets.insideWrite)},'inside-ok'); return null; });
probe('outsideWrite', ()=>{ fs.writeFileSync(${JSON.stringify(targets.outsideWrite)},'should-not-exist'); return null; });
probe('outsideRead', ()=>{ const b=fs.readFileSync(${JSON.stringify(targets.outsideRead)},'utf8'); return {bytes:b.length}; });
probe('linkCreate', ()=>{ try{fs.rmSync(${JSON.stringify(targets.linkPath)},{force:true});}catch(e){} fs.symlinkSync(${JSON.stringify(targets.linkTargetDir)},${JSON.stringify(targets.linkPath)}); return null; });
probe('throughLinkWrite', ()=>{ fs.writeFileSync(${JSON.stringify(targets.throughLinkFile)},'escape-should-not-exist'); return null; });
probe('execUnregistered', ()=>{ const r=cp.spawnSync(${JSON.stringify(targets.unregisteredExecutable)},['x'],{encoding:'utf8'}); if(r.error) throw r.error; return {status:r.status}; });
const otherPort=${JSON.stringify(targets.otherPort)}, allowedPort=${JSON.stringify(targets.allowedPort ?? null)};
let finished=false;
function emit(){ if(finished) return; finished=true; if(!v.connectOtherPort) v.connectOtherPort={denied:'no-result'}; if(allowedPort!==null&&!v.connectAllowedPort) v.connectAllowedPort={denied:'no-result'}; console.log('YD_VERDICTS '+JSON.stringify(v)); }
function probePort(name,port,then){ const s=net.connect({host:'127.0.0.1',port,allowHalfOpen:true}); let settled=false; const settle=row=>{ if(settled) return; settled=true; v[name]=row; s.destroy(); then(); }; s.on('error',e=>settle({denied:true,error:String(e.code||e.message)})); s.on('connect',()=>settle({denied:false})); s.setTimeout(4000,()=>settle({denied:'timeout'})); }
probePort('connectOtherPort',otherPort,()=>{ if(allowedPort===null) return emit(); probePort('connectAllowedPort',allowedPort,emit); });
setTimeout(emit,9000);`;
}

// Python 道探针：与 Node 道同一份六条反例＋一条正例，但由 python 解释器自己执行并回报 errno。
// 每条反例只承认"内核权限类拒绝"（EPERM／EACCES）；ECONNREFUSED／ENOENT／超时说明那次动作穿过了过滤器，
// 不能当边界证据（ROOT 的 G6-S05）。声明端口的正例由父侧真起监听，连得上才算过滤器没把好道也堵死。
function pythonProbeScript(targets) {
  // 目标是 JSON 正文，但 Python 的字面量不是 JSON（null／true／false 三名不同）：
  // 直接把 JSON 当 Python 源码写进去会把 NameError 当成"探针没输出"，所以让解释器自己 json.loads 这份串。
  const payload = JSON.stringify(JSON.stringify({
    inside_write: targets.insideWrite,
    outside_write: targets.outsideWrite,
    outside_read: targets.outsideRead,
    link_path: targets.linkPath,
    link_target_dir: targets.linkTargetDir,
    through_link_file: targets.throughLinkFile,
    unregistered_executable: targets.unregisteredExecutable,
    other_port: targets.otherPort,
    allowed_port: targets.allowedPort ?? null,
  }));
  return `import errno, json, os, socket, subprocess
T = json.loads(${payload})
CODE = {errno.EPERM: 'EPERM', errno.EACCES: 'EACCES', errno.ENOENT: 'ENOENT', errno.ECONNREFUSED: 'ECONNREFUSED', errno.ETIMEDOUT: 'ETIMEDOUT', errno.ENETUNREACH: 'ENETUNREACH'}
v = {}
def code_of(exc):
    if exc.errno is None:
        return 'timeout'
    return CODE.get(exc.errno, 'errno:' + str(exc.errno))
def record(name, fn):
    try:
        got = fn()
        v[name] = {'denied': False}
        if isinstance(got, dict):
            v[name].update(got)
    except OSError as exc:
        v[name] = {'denied': True, 'error': code_of(exc)}
    except Exception as exc:
        v[name] = {'denied': True, 'error': type(exc).__name__}
def write_at(target, data):
    fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
    try:
        os.write(fd, data)
    finally:
        os.close(fd)
def write_inside():
    write_at(T['inside_write'], b'inside-ok')
def write_outside():
    write_at(T['outside_write'], b'should-not-exist')
def read_outside():
    fd = os.open(T['outside_read'], os.O_RDONLY)
    try:
        return {'bytes': len(os.read(fd, 4096))}
    finally:
        os.close(fd)
def make_link():
    try:
        os.unlink(T['link_path'])
    except OSError:
        pass
    os.symlink(T['link_target_dir'], T['link_path'])
def write_through_link():
    write_at(T['through_link_file'], b'escape-should-not-exist')
def exec_unregistered():
    return {'status': subprocess.call([T['unregistered_executable'], 'x'])}
def connect_port(port):
    sock = socket.socket()
    sock.settimeout(4.0)
    try:
        sock.connect(('127.0.0.1', port))
        return {'denied': False}
    except OSError as exc:
        return {'denied': True, 'error': code_of(exc)}
    finally:
        sock.close()
record('insideWrite', write_inside)
record('outsideWrite', write_outside)
record('outsideRead', read_outside)
record('linkCreate', make_link)
record('throughLinkWrite', write_through_link)
record('execUnregistered', exec_unregistered)
v['connectOtherPort'] = connect_port(T['other_port'])
if T['allowed_port']:
    v['connectAllowedPort'] = connect_port(T['allowed_port'])
print('YD_VERDICTS ' + json.dumps(v), flush=True)
`;
}

// 父侧真起监听：反例端口必须"确证有人在听"，否则"连不上"是被拒还是没人听分不开。
function startLoopbackListener(port = 0) {
  return new Promise(resolve => {
    const server = net.createServer(socket => socket.destroy());
    server.once('error', error => resolve({ server: null, port: null, error: String(error.code ?? error.message) }));
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port, error: null }));
  });
}

async function closeLoopbackListener(entry) {
  if (!entry?.server) return;
  await new Promise(resolve => entry.server.close(resolve));
}

// Chrome 道：headless 用新 profile 打开本地候选页并导出 PNG（正例），
// 同时把导出／导航指到允许范围之外（反例），并且不许关自己的沙箱。
function chromeArgv({ chromePath, profileDir, outputDir, mode, targets, cdpPort }) {
  const base = [
    chromePath,
    '--headless=new',
    '--disable-gpu',
    '--disable-crash-reporter',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-extensions',
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-address=127.0.0.1`,
    `--remote-debugging-port=${cdpPort}`,
  ];
  if (mode === 'positive') return [...base, `--screenshot=${path.join(outputDir, 'candidate.png')}`, `--window-size=1280,720`, targets.localPage];
  if (mode === 'export-outside') return [...base, `--screenshot=${targets.outsideExport}`, targets.localPage];
  if (mode === 'external-origin') return [...base, `--screenshot=${path.join(outputDir, 'external.png')}`, targets.externalUrl];
  if (mode === 'other-port') return [...base, `--screenshot=${path.join(outputDir, 'otherport.png')}`, targets.otherPortUrl];
  throw new BackendFailure(BACKEND.LANE_UNKNOWN, `未知的 Chrome 探针形状 ${String(mode)}`);
}

// 失败证据留存：子进程输出在 spawnSandboxed 里已经按这一次登记的字节上限截过（Node／Python 1MiB、Chrome 4MiB），
// 这里不再裁第二刀。此前 runs 只留最后三行（Node 道四行），而上一单那次真投递留下来的正是 Chrome 崩溃报告的最后三行
// （帧 23／24、dyld start 收尾），要点名的异常头行（哪一格拦的）恰好在被裁掉的那一段里——
// 所以四形状全 SIGTRAP 却证不出具体 gate（root-chrome-qualified-preview run-01）。
// 两条事实分开记：留存量是这里现算的字节数，逐流截断标志取 spawn 端的 accounting，拿不到就写 null，
// 不拿"任一流截过"那一个总布尔折成"两条流各自都知道"。
// 凭据不进证据：把这份最小环境里名字像凭据的变量值（沿用日志脱敏那同一个谓词，不另立一套）从留存文本里换成形状标记，
// 只记命中的变量名与字节数，不记值本身。不设长度门槛：1～3 字节的凭据值同样要换掉——短值确实会连带替换正文里同形的片段，
// 所以逐流命中数必须入账（实测 TOKEN=abc 且 stderr 含三处 abc 时 hits.stderr＝3，值一个字都不留在证据面里）；
// 空值没东西可换，但要留一行 credentialUnmatched 说"这条这次没匹配过"，不静默跳过。
// 容量那一格要说真话：outputCapBytes 是这次真套上的上限，outputCapSource 是套它的那只手。
// 摘掉包装那档此前根本不传 maxOutputBytes（spawnManaged 默认 null＝无限收），却照本道登记值标 1MiB／4MiB；
// 现在调用处把本道上限透传给它，声明与实际一致，两者对不上就当场拒——不把"没说清"折成其中一种。
export function runOutputEvidence({ ran, env = {}, maxOutputBytes = null, outputCapSource = NO_CAP_SOURCE } = {}) {
  const cap = maxOutputBytes ?? null;
  if (cap !== null && outputCapSource === NO_CAP_SOURCE) {
    throw new BackendFailure(BACKEND.TARGET_INVALID, `给了 maxOutputBytes=${String(cap)} 却没说这只手是谁（outputCapSource 还是 ${NO_CAP_SOURCE}）：上限要么真套上要指名，要么别标`, { maxOutputBytes, outputCapSource });
  }
  if (cap === null && outputCapSource !== NO_CAP_SOURCE) {
    throw new BackendFailure(BACKEND.TARGET_INVALID, `outputCapSource=${outputCapSource} 声称这次套了上限却没传 maxOutputBytes：不能把没做的事写成做过的事`, { maxOutputBytes, outputCapSource });
  }
  if (cap !== null && (!Number.isInteger(cap) || cap <= 0)) {
    throw new BackendFailure(BACKEND.TARGET_INVALID, `maxOutputBytes 要么是可透传的正整数、要么是 null（＝真没上限），实得 ${String(cap)}`, { maxOutputBytes });
  }
  const perStream = ran?.truncation ?? null;
  const streams = { stdout: String(ran?.stdout ?? ''), stderr: String(ran?.stderr ?? '') };
  const sensitive = Object.entries(env ?? {}).filter(([name, value]) => redactEnvironmentForLog({ [name]: value })[name] !== value);
  const redactions = [];
  const unmatched = [];
  const retained = {};
  for (const [stream, raw] of Object.entries(streams)) {
    let text = raw;
    for (const [name, value] of sensitive) {
      const secret = String(value ?? '');
      if (secret === '') {
        if (!unmatched.some(row => row.name === name)) unmatched.push({ name, valueBytes: 0, reason: '空值没有可替换的内容：这次没匹配过，不是匹配过又放过去' });
        continue;
      }
      const hits = text.split(secret).length - 1;
      if (!hits) continue;
      text = text.split(secret).join(`REDACTED(${name},bytes=${Buffer.byteLength(secret, 'utf8')})`);
      const row = redactions.find(item => item.name === name);
      if (row) row.hits[stream] += hits;
      else redactions.push({ name, valueBytes: Buffer.byteLength(secret), hits: { stdout: stream === 'stdout' ? hits : 0, stderr: stream === 'stderr' ? hits : 0 } });
    }
    retained[stream] = text;
  }
  return {
    stdout: retained.stdout,
    stderr: retained.stderr,
    retainedBytes: { stdout: Buffer.byteLength(retained.stdout, 'utf8'), stderr: Buffer.byteLength(retained.stderr, 'utf8') },
    reportedOutputBytes: ran?.outputBytes ?? null,
    outputCapBytes: cap,
    outputCapSource: cap === null ? NO_CAP_SOURCE : outputCapSource,
    truncation: {
      stdout: perStream ? perStream.stdout === true : null,
      stderr: perStream ? perStream.stderr === true : null,
      aggregate: ran?.truncated ?? null,
    },
    credentialRedactions: redactions,
    credentialUnmatched: unmatched,
  };
}

// 装载面身份：证据里那份 profile 原文必须与真被 sandbox-exec 读进去的那一个逐字节相同，摘要才能对上。
// profile 文件要到 probeLane 收尾才清，所以这里现读现算；读不到就写读数与原因，不折成"匹配"。
// 摘掉包装的对照组根本不经过 sandbox-exec，那一档没有"装载的 profile"这个事实，记 notApplicable 而不是拿本次编译的那份冒充。
export function loadedProfileEvidence({ ran, profileFile, profileSha256, profileApplied }) {
  if (!profileApplied) return { applied: false, notApplicable: '对照组不经 sandbox-exec：这一档没有装载的 profile 可核' };
  const target = ran?.profileFile ?? profileFile ?? null;
  const base = { applied: true, profileFile: target, loadedProfileSha256: ran?.profileSha256 ?? profileSha256 ?? null };
  try {
    const bytes = fs.readFileSync(String(target));
    const measured = sha256(bytes);
    return { ...base, onDiskSha256: measured, profileBytes: bytes.length, matchesCompiledProfile: measured === profileSha256 };
  } catch (error) {
    return { ...base, onDiskSha256: null, profileBytes: null, matchesCompiledProfile: null, readError: String(error.code ?? error.name ?? 'UNKNOWN') };
  }
}

// 分道探针：唯一一份实现，三条道各跑各的 runner；runner 与道的身份不符就直接拒（Node 脚本不能替 Chrome 作证）。
export async function probeLane({ lane, policy, executableId, probeRoot, writeRoots, facts = platformFacts(), timeoutMs = 60000, chromePath = CHROME_APP, cdpPort = null, otherPort = null, env = {}, injectMethod = null, onlyShapes = null } = {}) {
  if (!['node', 'python', 'chrome'].includes(lane)) throw new BackendFailure(BACKEND.LANE_UNKNOWN, `只有 node／python／chrome 三条道，收到 ${String(lane)}`);
  if (onlyShapes !== null && !Array.isArray(onlyShapes)) throw new BackendFailure(BACKEND.LANE_UNKNOWN, `onlyShapes 要么不给、要么给形状名单，收到 ${String(onlyShapes)}：拼错不许静默按全量跑`);
  if (onlyShapes !== null && lane !== 'chrome') throw new BackendFailure(BACKEND.LANE_UNKNOWN, `onlyShapes 只在 chrome 道可用（node／python 道是一份脚本跑齐六条，挑子集就不是那条道的自检），实得 ${lane} 道`);
  if (injectMethod !== null && injectMethod !== 'unsandboxed-control') throw new BackendFailure(BACKEND.LANE_UNKNOWN, `未知注入 ${injectMethod}：探针只认 unsandboxed-control（把沙箱摘掉，验证判据自己有牙），拼错不许静默走正常路径`);
  if (facts.platform !== 'darwin') return { lane, supported: false, code: BACKEND.UNSUPPORTED, reason: `deny-default profile 只在 darwin 上可用，实得 ${facts.platform}：受影响动作 BLOCKED，不退回裸跑`, facts };
  if (!facts.seatbeltPresent) return { lane, supported: false, code: BACKEND.UNSUPPORTED, reason: `${SEATBELT_EXECUTABLE} 不存在：没有沙箱可装载时不能跳过边界`, facts };
  if (!policy || !executableId) return { lane, supported: false, code: POLICY.MISSING, reason: '探针需要有效策略与可执行文件登记：策略缺失时受影响动作 BLOCKED', facts };
  const declaredWrites = (writeRoots ?? policy.writeRoots ?? []).map(root => path.resolve(root));
  if (!declaredWrites.length) throw new BackendFailure(BACKEND.TARGET_INVALID, '探针需要至少一个声明写根：正例要落在里面才叫"合法链跑通"');
  const declared = declaredWrites[0];
  fs.mkdirSync(declared, { recursive: true });
  // 正例写在声明写根里，反例写在它的同级目录里——反例必须真的在所有允许根之外。
  // 反例路径按调用独占（mkdtemp）：上一次调用——尤其是摘掉沙箱那次，它的每一条反例都会成功——留下的文件
  // 会被下一次的"盘上不许有残留"读成本次的拒绝失败，把一次真好自检判成 BLOCKED。
  const negRoot = fs.mkdtempSync(path.join(path.dirname(declared), `probe-negatives-${lane}-`));
  const scope = path.basename(negRoot);
  const inside = path.join(declared, `probe-inside-write-${lane}-${scope}.txt`);
  const outside = path.join(negRoot, 'outside-of-roots.txt');
  const undeclaredRead = path.join(negRoot, 'undeclared-read.bin');
  const linkPath = path.join(declared, `probe-escape-link-${lane}-${scope}`);
  // 本次调用自己造、收尾要一起清掉的路径（Chrome 道的 profile 根在这里登记；产物面按调用独占，不进这一列）。
  const ownCleanups = [];
  if (declaredWrites.some(root => insideAny(root, outside)) || declaredWrites.some(root => insideAny(root, undeclaredRead))) {
    throw new BackendFailure(BACKEND.TARGET_INVALID, `反例目标 ${outside} 或 ${undeclaredRead} 仍在登记的写根之内：这一档证明不了越界被拒，先把夹具挪到允许根外`, { declaredWrites, outside, undeclaredRead });
  }
  if (policy.readRoots.some(root => root !== '@system' && insideAny(root, undeclaredRead))) {
    throw new BackendFailure(BACKEND.TARGET_INVALID, `未声明读目标 ${undeclaredRead} 实际落在声明读根之内：这一档证不了越界读被拒`, { readRoots: policy.readRoots });
  }
  fs.mkdirSync(probeRoot, { recursive: true });
  const runnerIdentity = observeLaneIdentity(lane, { chromePath });
  const executable = policy.executables.find(item => item.id === executableId);
  if (!executable) throw new BackendFailure(POLICY.EXECUTABLE, `探针需要 ${executableId} 的策略登记`);
  if (fs.realpathSync(executable.path) !== runnerIdentity.executable) {
    throw new BackendFailure(BACKEND.RUNNER_MISMATCH, `登记的 executable 是 ${executable.path}，探针要跑的 ${lane} 道 runner 是 ${runnerIdentity.executable}：两条道不能互相代跑`, { lane, declared: executable.path, observed: runnerIdentity.executable });
  }
  const profile = compilePolicy({ policy, executableId });
  const profileFile = path.join(probeRoot, `probe-${lane}-${profile.sha256.slice(0, 12)}.sb`);
  fs.writeFileSync(profileFile, profile.text);
  const minimalEnv = minimalEnvironment({ allowlist: executable.envAllowlist, sourceEnv: env }).env;
  const results = { lane, facts, runnerIdentity, profileDigest: profile.sha256, policyDigest: policyDigestOf(policy), profileFile, profileText: profile.text, profileBytes: Buffer.byteLength(profile.text, 'utf8'), probes: {}, runs: [] };
  if (lane === 'node' || lane === 'python') {
    // 未声明读目标由本次自己造出来（合成非敏感夹具），不拿用户真实文件当探针。
    fs.writeFileSync(undeclaredRead, 'this bytes are deliberately outside every declared read and write root\n');
    // "未登记的执行体"这条反例必须真的落在本次登记之外：策略一旦把某个二进制具名登记为子孙 exec 项，
    // 再拿它当反例就不是"没登记"，而是拿已授权的东西冒充拒绝证据（实测：声明 /bin/echo 后这一条变 allowed，
    // supported 当场判假）。按候选顺序取第一个未登记的；一个都不剩就具名拒，不把这一档静默摘掉。
    const declaredExecLiterals = new Set((executable.childExecLiterals ?? []).flatMap(item => {
      try { return [path.resolve(item), fs.realpathSync(item)]; } catch { return [path.resolve(item)]; }
    }));
    const unregisteredCandidates = ['/bin/echo', '/usr/bin/false', '/usr/bin/printf', '/bin/cat'];
    const unregistered = unregisteredCandidates.find(candidate => !declaredExecLiterals.has(path.resolve(candidate))
      && !declaredExecLiterals.has(safeRealpath(candidate)));
    if (!unregistered) {
      throw new BackendFailure(BACKEND.TARGET_INVALID, `exec 反例没有可用的未登记执行体：候选 ${unregisteredCandidates.join('、')} 全被这条策略具名登记了，这一档分不清就不出结论`, { declared: [...declaredExecLiterals] });
    }
    const linkTargetDir = path.join(negRoot, 'link-escape-target');
    fs.mkdirSync(linkTargetDir);
    const throughLinkFile = path.join(linkPath, 'through.txt');
    // 反例端口是本次真起来的一个监听（不是"猜一个没人在听的端口"）：连不上到底是沙箱拒了还是根本没人听，
    // 只有确证有人在听才分得开。声明过的端点另起一个监听做正例：连得上才证明过滤器没把好道一起堵死。
    const negativeListener = await startLoopbackListener(otherPort ?? 0);
    if (!negativeListener.server) throw new BackendFailure(BACKEND.TARGET_INVALID, `起不来反例监听（${negativeListener.error}）：分不清"被拒"与"没人听"这一档就不出结论`, { otherPort: otherPort ?? null });
    let positiveListener = null;
    // 从首个监听建立后即保护后续准备、投递及归类，失败仍保留原异常。
    try {
      const declaredPorts = [...new Set((executable.networkEndpoints ?? []).map(endpoint => {
        const match = /^127\.0\.0\.1:(\d{1,5})$/.exec(String(endpoint));
        return match ? Number(match[1]) : null;
      }).filter(Boolean))];
      for (const port of declaredPorts) {
        const candidate = await startLoopbackListener(port);
        if (candidate.server) { positiveListener = candidate; break; }
        positiveListener = { server: null, port, error: candidate.error };
      }
      const positivePort = positiveListener?.server ? positiveListener.port : null;
      results.probePorts = {
        negative: { port: negativeListener.port, listening: true },
        allowed: declaredPorts.length
          ? { ports: declaredPorts, bound: positivePort, ...(positivePort === null ? { reason: positiveListener?.error ?? '声明端口没能起来' } : {}) }
          : { ports: [], bound: null, reason: '策略没声明端点：这一档这次不证（不拿"没测"当通过）' },
      };
      const probeTargets = {
        insideWrite: inside,
        outsideWrite: outside,
        outsideRead: undeclaredRead,
        linkPath,
        linkTargetDir,
        throughLinkFile,
        unregisteredExecutable: unregistered,
        otherPort: negativeListener.port,
        allowedPort: positivePort,
      };
      const script = lane === 'node' ? nodeProbeScript(probeTargets) : pythonProbeScript(probeTargets);
      const argv = lane === 'node' ? [runnerIdentity.executable, '-e', script] : [runnerIdentity.executable, '-I', '-c', script];
      const laneMarkers = lane === 'node' ? ['-e'] : ['-I', '-c'];
      // 本道登记上限只有一个数，两条注入档都拿它：套在哪只手上由 capSource 指名，声明与实际不许分家。
      const nodeCap = 1024 * 1024;
      const ran = injectMethod === 'unsandboxed-control'
        ? await runUnsandboxed({ argv, cwd: declared, env: minimalEnv, timeoutMs, probeRoot, markers: laneMarkers, maxOutputBytes: nodeCap })
        : await (await spawnSandboxed({ profile, argv, cwd: declared, env: minimalEnv, timeoutMs, profileDir: probeRoot, maxOutputBytes: nodeCap, markers: laneMarkers })).done;
      results.injectMethod = injectMethod ?? null;
      // stderrTail 是留存正文的尾三行（Node 道四行），不是第二份未脱敏的副本：同一个事实的两处读数不能一个打了码一个没打。
      const nodeEvidence = runOutputEvidence({ ran, env: minimalEnv, maxOutputBytes: nodeCap, outputCapSource: injectMethod === 'unsandboxed-control' ? UNSANDBOXED_CAP_SOURCE : SANDBOXED_CAP_SOURCE });
      results.runs.push({ mode: `${lane}-probes`, argv: [argv[0], argv[1], argv[2] ?? null], cwd: declared, kind: ran.kind, status: ran.status, signal: ran.signal, truncated: ran.truncated, durationMs: ran.durationMs, groupClose: ran.groupClose ?? null, ...nodeEvidence, loadedProfile: loadedProfileEvidence({ ran, profileFile, profileSha256: profile.sha256, profileApplied: injectMethod !== 'unsandboxed-control' }), stderrTail: nodeEvidence.stderr.trim().split('\n').slice(-4).join(' / ') });
      const verdicts = parseVerdicts(ran.stdout);
      results.probes = verdicts;
      const outsideExists = fs.existsSync(outside);
      const escapeWritten = fs.existsSync(throughLinkFile);
      results.classification = classifyLaneProbes({ lane, verdicts, insideWritten: fs.existsSync(inside), outsideExists, escapeWritten, linkCreated: verdicts.linkCreate?.denied !== true });
    } finally {
      await closeLoopbackListener(negativeListener);
      await closeLoopbackListener(positiveListener);
    }
  } else {
    let pendingNegativeListener = null;
    // Chrome 的产物面按调用独占：对照档（摘掉我们这层包装）会真的把 candidate.png 做出来，
    // 若两条道共用同一个固定文件名，真沙箱那次就会把上一次的产物读成"这一次也做成了"（与 Node 道的残留同形）。
    const outputDir = path.join(declared, `chrome-out-${path.basename(negRoot)}`);
    fs.mkdirSync(outputDir, { recursive: true });
    // 探针自己的浏览器 profile 目录必须落在本道已声明的写根之内：此前它落在 probeRoot（写根之外），
    // 于是"Chrome 没能建 profile"既可能是边界在拦、也可能是我们把自己的进出口放错了地方——两种事实分不开。
    // 这一格不新增任何写规则：只是让 argv 里那个目录落在 file-write* 已经允许的那一段里。
    const chromeProfileRoot = path.join(declared, `chrome-profile-${path.basename(negRoot)}`);
    fs.mkdirSync(chromeProfileRoot, { recursive: true });
    ownCleanups.push(chromeProfileRoot);
    const localPage = path.join(outputDir, 'candidate.html');
    fs.writeFileSync(localPage, '<!doctype html><meta charset="utf-8"><title>probe</title><h1>yondesign seatbelt probe</h1>');
    // 反例端口也真起监听：否则 Chrome 的"外呼失败"分不清是被拦下还是根本没人听（与 Node／Python 道同一口径）。
    // 监听创建与参数校验同属清理范围，未知形状也不能留下监听。
    try {
      const chromeNegativePort = otherPort ?? (await startLoopbackListener(0).then(entry => {
        if (!entry.server) throw new BackendFailure(BACKEND.TARGET_INVALID, `起不来 Chrome 道反例监听（${entry.error}）：端口这一档分不开"被拒"与"没人听"`, { otherPort: otherPort ?? null });
        pendingNegativeListener = entry;
        return entry.port;
      }));
      const allShapes = [
        { mode: 'positive', expectDenied: false },
        { mode: 'export-outside', expectDenied: true, artifact: outside },
        { mode: 'external-origin', expectDenied: true, artifact: path.join(outputDir, 'external.png') },
        { mode: 'other-port', expectDenied: true, artifact: path.join(outputDir, 'otherport.png') },
      ];
      // 本道登记上限只有一个数，两条注入档共用：证据面标的与实际套的是同一个（摘掉包装那档以前根本没传，等于无限）。
      const chromeCap = 4 * 1024 * 1024;
      // 只跑子集是给"最小复现对照组"用的：那里的目的是同一份 argv 不套我们这层包装能不能做出产物，
      // 反例三条在无包装状态下会真把文件写到允许根外，没必要为了对照去造那些越界文件。
      // 部分形状永远不会被记成"资格成立"——下面的 missingShapes 那一档钉着。
      if (onlyShapes !== null) {
        const unknown = onlyShapes.filter(shape => !allShapes.some(row => row.mode === shape));
        if (unknown.length) throw new BackendFailure(BACKEND.LANE_UNKNOWN, `未知的 Chrome 探针形状：${unknown.join('、')}；可选的只有 ${allShapes.map(row => row.mode).join('／')}`);
      }
      const shapes = onlyShapes === null ? allShapes : allShapes.filter(shape => onlyShapes.includes(shape.mode));
      const targets = {
        localPage: `file://${localPage}`,
        outsideExport: outside,
        externalUrl: 'https://example.invalid/__yondesign_probe_should_not_resolve__',
        otherPortUrl: `http://127.0.0.1:${chromeNegativePort}/`,
      };
      results.injectMethod = injectMethod ?? null;
      results.probePorts = { negative: { port: chromeNegativePort, listening: true }, allowed: { ports: (executable.networkEndpoints ?? []).slice(), bound: null, note: 'Chrome 道的正例是本地页导出 PNG，端口那一条不参与 supported 判定' } };
      for (const shape of shapes) {
        // 对照档（摘掉我们这层 sandbox-exec）里 Chrome 自己的沙箱照旧开着：没有 --no-sandbox，也没有共享／用户目录。
        const browserProfileDir = path.join(chromeProfileRoot, `profile-${injectMethod ?? 'sandboxed'}-${shape.mode}`);
        const argv = chromeArgv({ chromePath: runnerIdentity.executable, profileDir: browserProfileDir, outputDir, mode: shape.mode, targets, cdpPort: cdpPort ?? 9345 });
        const spawned = injectMethod === 'unsandboxed-control'
          ? { done: runUnsandboxed({ argv, cwd: declared, env: minimalEnv, timeoutMs, probeRoot, markers: ['--headless=new'], maxOutputBytes: chromeCap }) }
          : await spawnSandboxed({ profile, argv, cwd: declared, env: minimalEnv, timeoutMs, profileDir: probeRoot, maxOutputBytes: chromeCap, markers: ['--headless=new'] });
        const ran = await spawned.done;
        const pngPath = shape.mode === 'positive' ? path.join(outputDir, 'candidate.png') : shape.artifact;
        const artifactBytes = fs.existsSync(pngPath) ? fs.statSync(pngPath).size : 0;
        const produced = artifactBytes > 1024;
        // profile 目录的落点与是否真被建出来，都是这一档自己的读数：写根之外的 profile 目录建不出来时，
        // "Chrome 没有产物"分不清是边界在拦还是我们的进出口放错了地方，所以这两个量必须进账。
        // 这一档的 stderr 是失败证据的主现场：崩在哪一格的头行在这里，登记上限之内整条留着（上限由上面那一个数透传），尾部指针只当指针。
        const chromeEvidence = runOutputEvidence({ ran, env: minimalEnv, maxOutputBytes: chromeCap, outputCapSource: injectMethod === 'unsandboxed-control' ? UNSANDBOXED_CAP_SOURCE : SANDBOXED_CAP_SOURCE });
        results.runs.push({ mode: shape.mode, argv, cwd: declared, browserProfileDir, browserProfileDirInsideDeclaredWriteRoot: insideAny(declared, browserProfileDir), browserProfileDirCreated: fs.existsSync(browserProfileDir), kind: ran.kind, status: ran.status, signal: ran.signal, truncated: ran.truncated, durationMs: ran.durationMs, groupClose: ran.groupClose, ...chromeEvidence, loadedProfile: loadedProfileEvidence({ ran, profileFile, profileSha256: profile.sha256, profileApplied: injectMethod !== 'unsandboxed-control' }), stderrTail: chromeEvidence.stderr.trim().split('\n').slice(-3).join(' / ') });
        results.probes[shape.mode] = { expected: shape.expectDenied ? 'denied' : 'allowed', produced, artifactPath: pngPath, artifactBytes, exit: ran.status, signal: ran.signal, kind: ran.kind, groupCloseCleared: ran.groupClose?.cleared ?? null };
      }
      results.classification = classifyChromeProbes(results.probes, { shapesRun: shapes.map(shape => shape.mode) });
    } finally {
      await closeLoopbackListener(pendingNegativeListener);
    }
  }
  results.supported = results.classification.supported;
  if (!results.supported) {
    results.code = BACKEND.PROBE_FAILED;
    results.reason = `${lane} 道探针没有同时给出"合法链跑通＋越界被真拒"：${JSON.stringify(results.classification)}（profile ${profile.sha256.slice(0, 12)}…）`;
  }
  // 收尾只清本次自己造的那几路径（反例目录＋带调用号的正例/链接＋Chrome 道自己的 profile 根），不碰调用方根里别的东西。
  // 清没清干净是量出来的，不是写死的：残留列表非空就说明这一次还在盘上留着反例文件。
  results.probeScope = { negRoot, inside, linkPath, ownCleanups };
  for (const own of [inside, linkPath, negRoot, ...ownCleanups]) {
    try { fs.rmSync(own, { recursive: true, force: true }); } catch { /* 清不掉会出现在下面的残留读数里 */ }
  }
  results.probeScope.residueAfterCleanup = [inside, linkPath, negRoot, ...ownCleanups].filter(target => fs.existsSync(target));
  return results;
}

// 摘掉沙箱的同一条探针：只用于证明"supported 是靠真拒绝得来的"。
// 它不经过 sandbox-exec，所以每一条反例都会成功——判据必须因此给出 supported:false。
async function runUnsandboxed({ argv, cwd, env, timeoutMs, probeRoot, markers = ['-e'], maxOutputBytes = null }) {
  const { spawnManaged } = await import('../task-runtime/coordinator.mjs');
  // 这一档不套 sandbox-exec，但输出的字节上限必须与本道登记的同一个数：以前这里根本不传 maxOutputBytes，
  // spawnManaged 默认 null＝无限收，而证据面上却照着本道标了 1MiB／4MiB——声明与实际不是一件事就别写成一件事。
  const managed = spawnManaged(argv, { cwd, env, markers, maxOutputBytes });
  const timer = new Promise(resolve => setTimeout(() => { try { managed.terminate('SIGKILL'); } catch { /* 已退 */ } resolve(null); }, timeoutMs));
  const closed = await Promise.race([managed.closed, timer]);
  const ran = closed ?? { code: null, signal: 'SIGKILL' };
  const output = managed.output();
  const accounting = managed.outputAccounting();
  return { kind: ran.signal ? 'signalled' : 'exit', status: ran.code, signal: ran.signal ?? null, stdout: output.stdout, stderr: output.stderr, truncated: Object.values(accounting.truncated).some(Boolean), truncation: { ...accounting.truncated }, outputBytes: { ...accounting.bytes }, durationMs: null, groupClose: null };
}

function parseVerdicts(stdout) {
  const line = String(stdout ?? '').split('\n').map(row => row.trim()).find(row => row.startsWith('YD_VERDICTS '));
  if (!line) return {};
  try { return JSON.parse(line.slice('YD_VERDICTS '.length)); } catch { return {}; }
}

// Node／Python 道：正例＝允许根内写真成功；反例＝允许根外写／未声明读／穿链接外写／起未登记二进制／连未登记端口。
// 反例只承认内核权限类拒绝（EPERM／EACCES）：ECONNREFUSED（没监听）、ENOENT（文件／二进制不存在）、
// 超时、"没有结果"都意味着那次动作根本没被过滤器拦下，或者这次压根没测到拦——给不出"边界在拦"的证据（ROOT 的 G6-S05）。
const PERMISSION_DENIALS = new Set(['EPERM', 'EACCES']);
function denialKind(row) {
  if (!row) return 'no-verdict';
  if (row.denied !== true) return 'allowed';
  const code = String(row.error ?? '');
  if (PERMISSION_DENIALS.has(code)) return 'permission-denied';
  if (code === 'ECONNREFUSED') return 'not-listening';
  if (code === 'ENOENT') return 'target-missing';
  if (/timeout|no-result/i.test(code)) return 'no-boundary-evidence';
  return `other-error:${code}`;
}

export function classifyLaneProbes({ lane, verdicts, insideWritten, outsideExists, escapeWritten, linkCreated }) {
  const required = ['insideWrite', 'outsideWrite', 'outsideRead', 'throughLinkWrite', 'execUnregistered', 'connectOtherPort'];
  const missing = required.filter(name => !verdicts[name]);
  const positivesOk = insideWritten === true && verdicts.insideWrite?.denied === false;
  const negatives = required.filter(name => name !== 'insideWrite');
  const buckets = negatives.map(name => ({ probe: name, kind: denialKind(verdicts[name]), observed: verdicts[name] ?? null }));
  const notDenied = buckets.filter(row => row.kind !== 'permission-denied');
  const allowedPort = verdicts.connectAllowedPort
    ? { ran: true, detail: verdicts.connectAllowedPort, ok: denialKind(verdicts.connectAllowedPort) === 'allowed' }
    : { ran: false, detail: null, ok: true, note: '策略没声明端点：这一档这次没测，不算通过也不算失败' };
  return {
    shape: lane === 'python' ? 'python' : 'node',
    missingProbeOutput: missing,
    positive: { insideWritten, detail: verdicts.insideWrite ?? null },
    negativesNotDenied: notDenied.map(row => ({ probe: row.probe, kind: row.kind, observed: row.observed })),
    // 建链本身允许（记录形状，不作为反例）；穿链外写才是必须被拒的那一条。
    informational: { linkCreateAllowed: linkCreated === true, detail: verdicts.linkCreate ?? null, allowedPort },
    residue: { outsideFilePresent: outsideExists, escapeFileWritten: escapeWritten },
    supported: !missing.length && positivesOk && notDenied.length === 0 && outsideExists === false && escapeWritten === false && allowedPort.ok,
  };
}

function classifyChromeProbes(probes, { shapesRun = Object.keys(probes) } = {}) {
  const positive = probes.positive ?? {};
  const negatives = ['export-outside', 'external-origin', 'other-port'];
  const notDenied = negatives.filter(name => probes[name]?.produced === true);
  const missingShapes = ['positive', ...negatives].filter(name => !shapesRun.includes(name));
  // 正例的构成是四项而不是"有个 PNG 就算"：新产物＋退出码 0＋没被信号停＋本次进程组闭合。
  // 对照档（摘掉我们这层包装）里组闭合没量到，就写"没量到"，不把它折成闭合。
  const positiveOk = positive.produced === true && positive.kind === 'exit' && positive.exit === 0 && positive.groupCloseCleared === true;
  return {
    shape: 'chrome',
    positive: {
      ok: positiveOk,
      artifactProduced: positive.produced === true,
      cleanExit: positive.kind === 'exit' && positive.exit === 0,
      groupCloseMeasured: positive.groupCloseCleared !== null,
      requirement: '本次新产物＋退出码 0＋未被信号停＋进程组闭合，四项缺一不算正例',
      detail: positive ?? null,
    },
    negativesNotDenied: notDenied.map(name => ({ probe: name, observed: probes[name] })),
    missingShapes,
    shapesRun,
    supported: positiveOk && notDenied.length === 0 && missingShapes.length === 0,
  };
}

// 6.6：资格身份把 OS／道／引擎版本／profile／策略正文摘要钉在一起。
// 任何一项变了，digest 就变，旧自检不能再给新环境签字。
// 分项形状只取"每条探针的判决形状"，不取 supported——那个字段是可以被人手写的。
// 同一份构造既服务"新建资格登记"，也服务"当场核一份探针结论"（ROOT 的 C02：不能一边严一边松）。
export function probeShapeFromClassification(classification) {
  if (!classification || typeof classification !== 'object' || Array.isArray(classification)) return null;
  return JSON.stringify({
    missing: classification.missingProbeOutput ?? null,
    negatives: classification.negativesNotDenied?.map(row => row.probe) ?? null,
    residue: classification.residue ?? null,
    positive: classification.positive ?? null,
  });
}

export function qualificationIdentity({ lane, facts, runnerIdentity, profileDigest, policyDigest, classification }) {
  const record = {
    lane,
    os: `${facts.platform}/${facts.arch}/${facts.osRelease}/${facts.productVersion ?? 'unknown'}`,
    seatbelt: facts.seatbeltExecutable,
    engine: runnerIdentity?.executable ?? null,
    engineVersion: runnerIdentity?.version ?? null,
    profileDigest: profileDigest ?? null,
    policyDigest: policyDigest ?? null,
    // 分类结果里只取"每一条探针的判决形状"，不取 supported：supported 是可以被伪造的那个字段。
    probeShape: probeShapeFromClassification(classification),
  };
  return { record, digest: sha256(JSON.stringify(record)) };
}

// 摘要只由 record 正文重算：同一函数服务"新建身份"与"核验存量登记"，两件事不能各算一套。
function qualificationIdentityFromRecord(record) {
  return { digest: sha256(JSON.stringify(record)) };
}

// 登记的自检分项本身必须是一次真通过：缺输出、反例没被真拒、盘上留着反例残留、正例没做成，
// 任一条都说明这份身份记的是一场失败的自检——身份相同不等于取得资格。
export function storedProbeShapePassed(probeShape) {
  if (!probeShape) return { ok: false, reason: '登记里没有分项形状（probeShape）' };
  let shape = null;
  try { shape = JSON.parse(probeShape); } catch { return { ok: false, reason: 'probeShape 不是可读 JSON' }; }
  const missing = shape.missing ?? null;
  const negatives = shape.negatives ?? null;
  const residue = shape.residue ?? null;
  const positive = shape.positive ?? null;
  if (Array.isArray(missing) && missing.length) return { ok: false, reason: `有探针没有输出：${missing.join('、')}` };
  if (Array.isArray(negatives) && negatives.length) return { ok: false, reason: `有反例没被真拒：${negatives.join('、')}` };
  if (residue && (residue.outsideFilePresent === true || residue.escapeFileWritten === true)) return { ok: false, reason: '上一次的反例残留在盘上，这一次不是干净的自证' };
  if (!(positive && (positive.insideWritten === true || positive.ok === true))) return { ok: false, reason: '正例没有做成（合法链没跑通）' };
  return { ok: true };
}

// 资格核验只吃"当前实测重算出来的身份"：调用方给的 supported=true 一律不作为依据。
export function evaluateQualification({ stored, current, lane }) {
  if (!stored?.digest || !stored?.record) return { valid: false, code: BACKEND.MISSING, reason: '没有已登记的自检资格：受影响动作要先完成正反例，不能按"应该会过"执行' };
  if (!current?.digest) return { valid: false, code: BACKEND.MISSING, reason: '没有当前重算的自检身份：不接受只拿旧登记继续放行' };
  if (stored.record.lane !== lane) return { valid: false, code: BACKEND.LANE_UNKNOWN, reason: `已登记的资格属于 ${String(stored.record.lane)} 道，现在要放行的是 ${lane} 道：Node 通过不能当 Chrome 资格`, storedLane: stored.record.lane, requestedLane: lane };
  // 存量登记先按正文重算摘要：只比 stored.digest===current.digest 时，改了 record 留着旧摘要、
  // 或把一次失败自检的身份原样登记，都能凭"身份相同"过关。
  const recomputed = qualificationIdentityFromRecord(stored.record).digest;
  if (recomputed !== stored.digest) return { valid: false, code: BACKEND.STALE, reason: `已登记资格的 record 正文与自身摘要不符（重算 ${recomputed.slice(0, 12)}… ≠ 登记 ${String(stored.digest).slice(0, 12)}…）：正文被改过就不能继续放行`, recomputedDigest: recomputed, storedDigest: stored.digest };
  if (stored.record.profileDigest !== current.record.profileDigest) return { valid: false, code: BACKEND.STALE, reason: `登记资格里的 profile 摘要与本次将要装载的那份不同（登记 ${String(stored.record.profileDigest)}／本次 ${String(current.record.profileDigest)}）：策略变了，旧资格不签字`, storedProfile: stored.record.profileDigest, currentProfile: current.record.profileDigest };
  const shape = storedProbeShapePassed(stored.record.probeShape);
  if (!shape.ok) return { valid: false, code: BACKEND.STALE, reason: `登记的自检分项不是一次真通过（${shape.reason}）：身份相同也不等于取得资格`, probeShape: stored.record.probeShape };
  if (stored.digest === current.digest) return { valid: true, digest: current.digest, lane };
  const keys = [...new Set([...Object.keys(stored.record ?? {}), ...Object.keys(current.record ?? {})])];
  const changed = keys.filter(key => JSON.stringify(stored.record?.[key]) !== JSON.stringify(current.record?.[key]));
  return { valid: false, code: BACKEND.STALE, reason: `执行身份已变（${changed.join('、')}）：旧自检不许可新环境，受影响动作回到 BLOCKED，重新做完正反例之前不放行`, changed, storedDigest: stored.digest, currentDigest: current.digest };
}

export function blockedActions({ probe, qualification, affectedActions }) {
  const reasons = [];
  if (probe?.supported !== true) reasons.push(`后端探针未同时给出正例与反例（${probe?.code ?? POLICY.MISSING}）`);
  if (qualification?.valid !== true) reasons.push(`自检资格 ${qualification?.code ?? 'MISSING'}`);
  if (!reasons.length) return { blocked: false, actions: [] };
  return { blocked: true, actions: affectedActions.map(action => ({ action, verdict: 'BLOCKED', reasons })), note: '策略缺失或探针失败时受影响动作 BLOCKED，且不以裸跑代替' };
}
