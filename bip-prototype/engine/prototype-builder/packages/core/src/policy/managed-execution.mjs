// 6.3／6.7：受管执行通道。Core CLI、快照采集、知识检索三类调用都从这里走，
// 所以"record 与否"只影响有没有额外回执，不影响用什么机制执行、也不影响能拿到什么权限。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  POLICY,
  PolicyFailure,
  assertInsideRoots,
  assertMachGlobalNames,
  assertPolicyBinding,
  checkExecutionRequest,
  minimalEnvironment,
  policyDigestOf,
  redactEnvironmentForLog,
} from './resolve.mjs';
import { SEATBELT_EXECUTABLE, compilePolicy, collectDenials, spawnSandboxed } from './darwin-seatbelt.mjs';
import { BACKEND, evaluateQualification, observeLaneIdentity, platformFacts, probeLane, probeShapeFromClassification, qualificationIdentity, storedProbeShapePassed } from './backend.mjs';

export const MANAGED = Object.freeze({
  BLOCKED: 'EXECUTION_BLOCKED_BY_POLICY',
  PROBE: 'EXECUTION_BACKEND_UNQUALIFIED',
  OUTPUT_ESCAPE: 'OUTPUT_ESCAPE_REFUSED',
  OUTPUT_UNVERIFIABLE: 'OUTPUT_UNVERIFIABLE',
  RECEIPT: 'RECEIPT_INCOMPLETE',
  CLOSE: 'PROCESS_GROUP_NOT_CLOSED',
  SUBJECT: 'ATTEMPT_SUBJECT_BINDING_MISMATCH',
});

export class ManagedFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'ManagedFailure';
    this.code = code;
    this.details = details;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

// 三类调用的登记面：可执行文件、argv 模板、读写根、引擎只读依赖、子孙约束、预算与端点都在这里说清楚，
// 之后策略正文只能收窄不能加宽。
// machGlobalNames 是"这条通道额外具名请求的 Mach 全局服务名"：默认空＝既有通道的登记对象与装载面逐字节不变；
// 非空时它进正文（因而进策略摘要），且只有声明它的那条通道的 profile 会拿到，不写进全局 baseline。
export const CHANNEL_REGISTER_KEYS = Object.freeze([
  'id', 'executable', 'argvTemplate', 'readRoots', 'writeRoots', 'envAllowlist', 'networkEndpoints',
  'engineReadDependencies', 'childExecLiterals', 'machGlobalNames', 'freeTextSlots', 'timeoutMs', 'maxOutputBytes',
]);
export function registerChannel({ id, executable, argvTemplate, readRoots, writeRoots, envAllowlist = [], networkEndpoints = [], engineReadDependencies = [], childExecLiterals = [], machGlobalNames = [], freeTextSlots = [], timeoutMs = 120000, maxOutputBytes = 33554432, ...unknown }) {
  // 拼错的清单名（machGlobalName／childExecLiteral 这类）在登记面等于"没登记"，静默通过就是往装载面少一条边界证据。
  const unknownKeys = Object.keys(unknown);
  if (unknownKeys.length) throw new ManagedFailure(POLICY.SCHEMA, `通道 ${id} 的登记带了不认识的字段 ${unknownKeys.join('、')}：可用字段只有 ${CHANNEL_REGISTER_KEYS.join('、')}`);
  if (!executable || !fs.existsSync(executable)) throw new ManagedFailure(POLICY.EXECUTABLE, `通道 ${id} 的可执行文件不存在：${executable}`);
  if (!Array.isArray(argvTemplate) || argvTemplate.length < 2) throw new ManagedFailure(POLICY.ARGV, `通道 ${id} 必须登记 argv 模板`);
  assertMachGlobalNames(machGlobalNames, { label: `通道 ${id} 的 machGlobalNames` });
  return {
    id,
    path: fs.realpathSync(executable),
    declaredPath: executable,
    argvTemplate,
    freeTextSlots,
    envAllowlist,
    networkEndpoints,
    engineReadDependencies,
    childExecLiterals,
    // 空名单不进正文：不给附加服务的通道，登记对象必须与这条字段出现前逐字节一致——
    // 否则每个既有策略的摘要都会因为一个空数组漂移，已登记的资格身份会集体过期（evaluateQualification 比的就是正文摘要）。
    // 下层真把名单收窄成空时走 narrowExecutable 的显式 []，那时它进正文、摘要跟着变，收窄仍然是看得见的。
    ...(machGlobalNames.length ? { machGlobalNames } : {}),
    timeoutMs,
    maxOutputBytes,
    descendants: 'own-process-group',
    readRoots,
    writeRoots,
  };
}

// 递归列一份根内的实际文件：链接、非常规文件、超限文件都单独标出来，不当"文件存在=可用"。
function listTree(root, { maxBytes }) {
  if (!fs.existsSync(root)) return [];
  const out = [];
  const walk = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) { out.push({ path: full, kind: 'symlink', linkTarget: fs.readlinkSync(full) }); continue; }
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.isFile()) { out.push({ path: full, kind: 'non-regular' }); continue; }
      const bytes = fs.statSync(full).size;
      out.push({ path: full, kind: 'file', bytes, oversized: bytes > maxBytes, sha256: sha256(fs.readFileSync(full)) });
    }
  };
  walk(root);
  return out;
}

// 输出枚举：新落的文件必须在声明写根里；写根外冒出来的东西按逃逸处理。
// 链接／非常规文件／超限文件都是"看到了但不能当已核过输出"的那一形，点名而不是静默跳过。
export function enumerateOutputs(roots, { maxBytes = Number.MAX_SAFE_INTEGER } = {}) {
  return roots.flatMap(root => listTree(path.resolve(root), { maxBytes }).map(row => ({ ...row, root: path.resolve(root) })));
}

function assertNoEscape({ before, after, writeRoots, protectedRoots, maxOutputBytes }) {
  const beforePaths = new Set(before.map(row => row.path));
  const added = after.filter(row => !beforePaths.has(row.path));
  const escaped = added.filter(row => {
    const insideWrite = writeRoots.some(root => {
      const relative = path.relative(path.resolve(root), path.resolve(row.path));
      return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
    });
    if (insideWrite) return false;
    return protectedRoots.some(root => {
      const relative = path.relative(path.resolve(root), path.resolve(row.path));
      return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
    });
  });
  if (escaped.length) throw new ManagedFailure(MANAGED.OUTPUT_ESCAPE, `执行在声明写根之外落了 ${escaped.length} 个文件（${escaped.slice(0, 3).map(row => row.path).join('、')}）：这不是"多写了点"，是越权`, { escaped });
  const unverifiable = after.filter(row => row.kind !== 'file' || row.oversized);
  if (unverifiable.length) throw new ManagedFailure(MANAGED.OUTPUT_UNVERIFIABLE, `输出面里有 ${unverifiable.length} 项不能当作已核过的产物（链接／非常规文件／超过 ${maxOutputBytes}B）：${unverifiable.slice(0, 3).map(row => `${row.path}(${row.kind}${row.oversized ? ',oversized' : ''})`).join('、')}`, { unverifiable });
  return { newFiles: added.filter(row => row.kind === 'file').length, listed: after.length };
}

// attempt 的输出根只能是策略已经声明的写根之一（或其内部）：
// 靠调用参数追加一条写根，等于"跑的人自己给自己开写入面"。
function assertAttemptRootDeclared({ policy, attempt }) {
  if (!attempt?.outputRoot) return { required: false };
  const resolved = path.resolve(attempt.outputRoot);
  const covered = (policy.writeRoots ?? []).some(root => {
    const relative = path.resolve(root);
    return resolved === relative || (path.relative(relative, resolved) !== '' && !path.relative(relative, resolved).startsWith('..') && !path.isAbsolute(path.relative(relative, resolved)));
  });
  if (!covered) throw new ManagedFailure(POLICY.ROOT, `attempt 的输出根 ${resolved} 不在策略声明的写根里（登记：${(policy.writeRoots ?? []).join('、') || '无'}）：执行侧不能凭参数增加写根`, { declared: policy.writeRoots, attempted: resolved });
  assertInsideRoots(resolved, policy.writeRoots, { label: 'attempt 输出根' });
  return { required: true, resolved };
}

// 执行主体的三层绑定（ROOT 的 G6-S03）：attempt 指的是库里那一次（项目／任务／修订／阶段／输入快照摘要），
// 有效策略是三层（task／revision／stage）合并出来并锁在那一份主体上的。两者逐字段必须相同——
// "拿 t1 的策略跑 t2 的 attempt"、或"跑的过程中把 attempt 对象改掉再签回执"都要停在这里，而不是等事后的矩阵去发现。
const SUBJECT_FIELDS = ['taskId', 'revision', 'stage', 'inputSnapshotDigests'];
function hasSubjectIdentity(attempt) {
  return !!attempt && SUBJECT_FIELDS.some(field => attempt[field] !== undefined);
}
function assertAttemptSubjectBinding({ policy, attempt, when, expectedDigest = null }) {
  // projectId 不在策略正文里（策略按任务作用域解析），但回执要能回答"这次投递绑的是哪个项目"，所以一起记下来。
  const subject = { projectId: attempt.projectId };
  for (const field of SUBJECT_FIELDS) subject[field] = attempt[field];
  const mismatch = [];
  for (const field of SUBJECT_FIELDS) {
    if (subject[field] === undefined) { mismatch.push(`${field}：attempt 侧缺这一项，主体身份不完整`); continue; }
    if (JSON.stringify(policy[field]) !== JSON.stringify(subject[field])) mismatch.push(`${field}：策略 ${JSON.stringify(policy[field])}／attempt ${JSON.stringify(subject[field])}`);
  }
  if (typeof attempt.projectId !== 'string' || !attempt.projectId) mismatch.push('projectId：attempt 侧没有具体项目');
  if (expectedDigest !== null && sha256(JSON.stringify(subject)) !== expectedDigest) {
    mismatch.push(`attempt 对象在执行期间被改动（执行前 ${String(expectedDigest).slice(0, 12)}…／${when} ${sha256(JSON.stringify(subject)).slice(0, 12)}…）`);
  }
  if (mismatch.length) {
    throw new ManagedFailure(MANAGED.SUBJECT, `${when}的主体绑定不通过：${mismatch.join('；')}`, {
      policySubject: SUBJECT_FIELDS.map(field => `${field}=${JSON.stringify(policy[field])}`).join(','),
      attemptSubject: subject,
    });
  }
  return { bound: true, subject, digest: sha256(JSON.stringify(subject)) };
}

// 唯一执行入口：前后各核一次策略正文摘要，缺策略／缺资格一律 BLOCKED，绝不用"应该会过"顶替。
export async function runManaged({
  policy, executableId, lane, argv, cwd, outputs = [], networkTargets = [], evidenceDir,
  attempt = null, qualification = null, expectedPolicyDigest = null, runProbe = null,
  env = {}, record = null, onChunk = null, cancel = null, timeoutMs, protectedRoots = [], input = null,
} = {}) {
  if (!policy) throw new ManagedFailure(POLICY.MISSING, '没有有效策略就不执行：策略缺失时受影响动作 BLOCKED，不是裸跑');
  // 摘要只从当前正文重算：传进来的 policy.digest 或 expectedPolicyDigest 都是"给人看的登记值"，不参与判定。
  const digest = policyDigestOf(policy);
  const gate = checkExecutionRequest(policy, { executableId, argv, cwd, outputs, env, networkTargets, timeoutMs: timeoutMs ?? policy.executables.find(item => item.id === executableId).timeoutMs });
  const bindingBefore = assertPolicyBinding({ policy, expectedDigest: expectedPolicyDigest ?? digest, when: '执行前' });
  const executable = gate.executable;
  const rootCheck = assertAttemptRootDeclared({ policy, attempt });
  // 主体绑定只在调用方给了 attempt 身份时才核——受管入口的调用方（executeAttempt 的默认通道）必须给。
  const subject = hasSubjectIdentity(attempt)
    ? assertAttemptSubjectBinding({ policy, attempt, when: '执行前' })
    : { bound: false, subject: null, digest: null, reason: '调用没给 attempt 主体（taskId／revision／stage／inputSnapshotDigests 一个都没有）：这一档不核主体，矩阵侧也不许把这行读成"主体已绑"' };
  const facts = platformFacts();
  // 先编译本次真要装载的 profile、实测本次真要跑的执行体，再核资格：`gate` 没有 profileSha256 这个字段，
  // 旧写法让 current.profileDigest 恒为 null——合法的存量资格被误判失效，人为写成 null 的记录反倒蒙得过去。
  const profile = compilePolicy({ policy, executableId });
  const observedRunner = observeLaneIdentity(lane, {});
  // 投递侧也钉同一条款：这条道的 runner 必须就是这次要 exec 的那一份镜像。
  // 只在探针里核过不行——探针换成已登记资格时根本不跑，"node 道放行 python 执行体"就没人拦了。
  if (observedRunner.executable && fs.realpathSync(executable.path) !== observedRunner.executable) {
    return {
      status: 'BLOCKED', code: MANAGED.BLOCKED, policyDigest: digest, lane,
      reason: `${lane} 道实测到的 runner 是 ${observedRunner.executable}，这次要投递的却是 ${executable.path}：一条道不能代另一条道投递，先把执行体登记到它真正属于的道`,
      declaredExecutable: executable.path, observedRunner: observedRunner.executable,
    };
  }
  let probeVerdict = null;
  let viaProbe = false;
  if (qualification?.stored) {
    const current = qualificationIdentity({ lane, facts, runnerIdentity: observedRunner, profileDigest: profile.sha256, policyDigest: digest, classification: qualification.classification ?? null });
    const verdict = evaluateQualification({ stored: qualification.stored, current, lane });
    if (!verdict.valid) return { status: 'BLOCKED', code: verdict.code === BACKEND.STALE ? MANAGED.PROBE : MANAGED.BLOCKED, reason: verdict.reason, policyDigest: digest, qualification: verdict };
  } else if (runProbe) {
    probeVerdict = await runProbe();
    viaProbe = true;
  } else {
    return { status: 'BLOCKED', code: MANAGED.BLOCKED, reason: '既没有已登记的自检资格，也没有本次探针：不能按"应该会过"执行', policyDigest: digest };
  }
  // 探针必须真给出一份可判的结论。null／undefined／false／非对象以前会被下面那句 `probeVerdict && ...`
  // 直接跳过——"探针没说通过"与"探针根本没说话"是两件事，后者同样不许走到 spawn。
  if (viaProbe && (!probeVerdict || typeof probeVerdict !== 'object' || Array.isArray(probeVerdict))) {
    return {
      status: 'BLOCKED', code: MANAGED.PROBE, policyDigest: digest,
      reason: `本次探针没有给出结论（实得 ${probeVerdict === null ? 'null' : probeVerdict === undefined ? 'undefined' : typeof probeVerdict}）：没有正反例证据就不能投递进程，也不留下"以后再核"的把柄`,
      probe: { returned: probeVerdict === undefined ? 'undefined' : probeVerdict === null ? 'null' : typeof probeVerdict },
    };
  }
  if (viaProbe && probeVerdict.supported !== true) {
    return { status: 'BLOCKED', code: MANAGED.PROBE, reason: probeVerdict.reason ?? '后端探针未同时给出正例与反例', policyDigest: digest, probe: probeVerdict };
  }
  const { env: minimalEnv, inherited, dropped } = minimalEnvironment({ allowlist: executable.envAllowlist, sourceEnv: env });
  // profile 已在核资格之前编译（同一份正文），这里只做后续比对与装载。
  // 投递之前把身份绑齐：探针证的必须是**这一次将要装载的这份 profile 与这条道**，
  // 否则"跑过一次真探针"就能给任意 profile 放行（摘要写成 x*64 也照过的旧形）。
  if (viaProbe && probeVerdict.lane && probeVerdict.lane !== lane) {
    return { status: 'BLOCKED', code: MANAGED.PROBE, reason: `探针来自 ${probeVerdict.lane} 道，这次要投递的是 ${lane} 道：一条道的证据不给另一条道签字`, policyDigest: digest, probe: { lane: probeVerdict.lane } };
  }
  if (viaProbe && (typeof probeVerdict.profileDigest !== 'string' || !/^[0-9a-f]{64}$/.test(probeVerdict.profileDigest))) {
    return { status: 'BLOCKED', code: MANAGED.PROBE, reason: `探针没有带回本次 profile 的 64 位摘要（实得 ${String(probeVerdict.profileDigest)}）：没有可比的身份就不能把"资格"接到这次投递上`, policyDigest: digest };
  }
  if (viaProbe && probeVerdict.profileDigest !== profile.sha256) {
    return { status: 'BLOCKED', code: MANAGED.PROBE, reason: `探针当时的 profile 摘要是 ${probeVerdict.profileDigest.slice(0, 12)}…，本次编译出来的是 ${profile.sha256.slice(0, 12)}…：策略变了，旧资格自动失效，重做正反例之前不投递`, policyDigest: digest, probedProfile: probeVerdict.profileDigest, currentProfile: profile.sha256 };
  }
  // C02：本次探针结论要过与"已登记资格"同一套判据，不是一个自报的 supported:true 就放行。
  // 一份手写的 {supported:true, lane, profileDigest:真摘要, classification:{}} 以前能直接投出去——profile 文本摘要不等于真环境资格。
  if (viaProbe) {
    const probeRefusals = [];
    if (probeVerdict.policyDigest !== digest) {
      probeRefusals.push(`探针绑的策略摘要是 ${String(probeVerdict.policyDigest).slice(0, 12)}…，本次投递的是 ${digest.slice(0, 12)}…：证据不是给这份策略正文做的`);
    }
    const runner = probeVerdict.runnerIdentity ?? null;
    if (!runner) probeRefusals.push('探针没带回它自己实测的 runner 身份（executable／版本），无法证明证的就是这条道');
    else if (runner.executable !== observedRunner.executable || runner.version !== observedRunner.version) {
      probeRefusals.push(`探针实测的 runner 是 ${String(runner.executable)}@${String(runner.version)}，本次实测是 ${observedRunner.executable}@${observedRunner.version}：换了引擎镜像就要重做正反例`);
    }
    const shape = storedProbeShapePassed(probeShapeFromClassification(probeVerdict.classification));
    if (!shape.ok) probeRefusals.push(`探针分项不是一次真通过（${shape.reason}）：supported 那个布尔是可以手写的，判据只认分项`);
    if (probeRefusals.length) {
      return {
        status: 'BLOCKED', code: MANAGED.PROBE, policyDigest: digest, lane,
        reason: `本次探针没有给出可核的完整资格：${probeRefusals.join('；')}`,
        probe: { lane: probeVerdict.lane ?? null, profileDigest: probeVerdict.profileDigest ?? null, policyDigest: probeVerdict.policyDigest ?? null, classification: probeShapeFromClassification(probeVerdict.classification) },
      };
    }
  }
  const writeRoots = (policy.writeRoots ?? []).map(root => path.resolve(root));
  fs.mkdirSync(evidenceDir, { recursive: true });
  const before = enumerateOutputs(writeRoots, { maxBytes: executable.maxOutputBytes });
  const spawned = await spawnSandboxed({
    profile, argv, cwd, env: minimalEnv, timeoutMs: timeoutMs ?? executable.timeoutMs,
    profileDir: evidenceDir, maxOutputBytes: executable.maxOutputBytes, onChunk, cancel, input,
  });
  const ran = await spawned.done;
  // 闭合先于枚举：进程组还在写的时候列出来的"输出面"不是这次执行的结论。
  if (ran.groupClose && ran.groupClose.cleared !== true) {
    return { status: 'BLOCKED', code: MANAGED.CLOSE, reason: `本次进程组没有闭合（残留 ${ran.groupClose.members.length} 个）：不枚举输出、不签回执`, policyDigest: digest, groupClose: ran.groupClose };
  }
  const after = enumerateOutputs(writeRoots, { maxBytes: executable.maxOutputBytes });
  const escape = assertNoEscape({ before, after, writeRoots, protectedRoots, maxOutputBytes: executable.maxOutputBytes });
  const observedLine = String(ran.stdout ?? '').split('\n').find(row => row.trim().startsWith('YD_VERDICTS '));
  const observedProbes = observedLine ? (() => { try { return JSON.parse(observedLine.trim().slice('YD_VERDICTS '.length))?.probes ?? {}; } catch { return {}; } })() : {};
  const denials = collectDenials({ stderr: `${ran.stderr ?? ''}`, probeVerdicts: observedProbes });
  // PASS 的构成：正常退出码 0 ＋ 没有被信号停 ＋ 不是超时/取消／预取消 ＋ 没截断 ＋ 组闭合 ＋ 没有观察到的拒绝。
  // status=0 单独不构成成功：预算用尽、截断、取消都是"这次没做完"。
  const cleanExit = ran.kind === 'exit' && ran.status === 0 && ran.signal === null;
  // 提交时按同一份主体快照再核一次：执行期间 attempt 对象被改动（换了 task／revision／stage 或换了输入快照摘要），
  // 就不能把这次运行签给那个身份。现场证据照留（回执仍落盘），但状态不签 PASS。
  let subjectFailure = null;
  if (subject.bound) {
    try { assertAttemptSubjectBinding({ policy, attempt, when: '提交时', expectedDigest: subject.digest }); }
    catch (error) { subjectFailure = { code: error.code ?? MANAGED.SUBJECT, reason: String(error.message ?? error) }; }
  }
  const stdinOk = input === null || input === undefined ? true : ran.stdin?.delivered === true;
  const pass = cleanExit && ran.truncated !== true && ran.launched === true && denials.childObserved.length === 0 && subjectFailure === null && stdinOk;
  const receipt = {
    schemaVersion: 'yondesign.managed-execution/v2',
    channel: executableId,
    lane,
    backend: 'darwin-seatbelt',
    executable: { declared: executable.declaredPath, realpath: executable.path, argv0: argv[0] },
    argv,
    cwd,
    roots: { read: (policy.readRoots ?? []).filter(root => root !== '@system'), write: writeRoots, attemptRoot: rootCheck },
    policyDigest: digest,
    policyDigestRecomputedAt: { before: bindingBefore, atCommit: null },
    profileSha256: profile.sha256,
    profileFile: spawned.profileFile,
    profileRuleKinds: profile.ruleKinds,
    env: { allowlist: executable.envAllowlist, inherited, dropped, values: redactEnvironmentForLog(minimalEnv) },
    budget: { timeoutMs: timeoutMs ?? executable.timeoutMs, maxOutputBytes: executable.maxOutputBytes, descendants: executable.descendants },
    network: { declared: executable.networkEndpoints, requested: networkTargets },
    outcome: { kind: ran.kind, status: ran.status, signal: ran.signal ?? null, reason: ran.reason ?? null, durationMs: ran.durationMs, outputBytes: ran.outputBytes, truncated: ran.truncated === true, truncation: ran.truncation ?? null, launched: ran.launched, pid: ran.pid ?? null, pgid: ran.pgid ?? null, startedAt: ran.startedAt ?? null, terminate: ran.terminate ?? null, terminateRefused: ran.terminateRefused ?? null },
    // 请求字节的投递状态：给了 input 却没送到（子进程提前退／EPIPE）时，这次调用不算完成，回执记下实测的失败原因。
    stdin: input === null || input === undefined
      ? { requested: false, delivered: null, bytes: 0 }
      : { requested: true, ...(ran.stdin ?? { delivered: false, error: '投递层没有回报 stdin 状态：没测不等于送到了' }) },
    groupClose: ran.groupClose ?? null,
    cleanExit,
    passBasis: { cleanExit, notTruncated: ran.truncated !== true, launched: ran.launched === true, observedDenials: denials.childObserved.length },
    outputs: { newFiles: escape.newFiles, listed: escape.listed, items: after.map(row => ({ path: row.path, kind: row.kind, bytes: row.bytes ?? null, sha256: row.sha256 ?? null })) },
    denials,
    probe: probeVerdict ? { lane: probeVerdict.lane, supported: probeVerdict.supported === true, profileDigest: probeVerdict.profileDigest, classification: probeVerdict.classification } : { fromQualification: true, lane },
    subjectBinding: {
      required: subject.bound,
      subject: subject.subject,
      subjectDigest: subject.digest,
      boundBefore: subject.bound,
      boundAtCommit: subject.bound ? subjectFailure === null : null,
      ...(subject.bound ? {} : { notMeasuredReason: subject.reason }),
      ...(subjectFailure ? { failure: subjectFailure } : {}),
    },
  };
  // 提交时再核一次正文：执行期间策略被换掉，这份回执就不能签给新正文。
  receipt.policyDigestRecomputedAt.atCommit = assertPolicyBinding({ policy, expectedDigest: digest, when: '提交时' });
  const receiptFile = path.join(evidenceDir, `managed-${sha256(JSON.stringify({ argv, digest, profileSha: profile.sha256 })).slice(0, 16)}.json`);
  const handle = fs.openSync(receiptFile, 'wx');
  try { fs.writeFileSync(handle, `${JSON.stringify(receipt, null, 2)}\n`); fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
  // record 只增加"是否再留一份回执引用"这一件事：不传 record 时 argv／profile 摘要／最小环境完全一致。
  const recorded = record ? record({ id: executableId, argv, cwd, policyDigest: digest, profileSha256: profile.sha256, receiptFile }) : null;
  return {
    status: pass ? 'PASS' : 'BLOCKED',
    code: pass ? null : (subjectFailure ? MANAGED.SUBJECT : stdinOk ? (ran.kind === 'timeout' ? 'TIMEOUT' : ran.kind === 'cancelled' || ran.kind === 'pre-cancelled' ? 'CANCELLED' : cleanExit === false ? 'PROCESS_FAILED' : MANAGED.OUTPUT_UNVERIFIABLE) : 'STDIN_NOT_DELIVERED'),
    reason: pass ? null : `不构成 PASS：kind=${ran.kind} status=${String(ran.status)} signal=${String(ran.signal)} truncated=${String(ran.truncated)} launched=${String(ran.launched)} observedDenials=${denials.childObserved.length}${ran.terminateRefused ? ` terminateRefused=${ran.terminateRefused.code}` : ''}${subjectFailure ? ` subjectBinding=${subjectFailure.reason}` : ''}${stdinOk ? '' : ` stdin=${JSON.stringify(ran.stdin ?? null)}`}`,
    receipt, receiptFile, stdout: ran.stdout, stderr: ran.stderr, record: recorded, denials, ran,
  };
}

export { SEATBELT_EXECUTABLE };
