// How the flow reaches the outside world: capability calls, method retrieval, and the identity of the
// knowledge it cites. Shared by the command-line entry (`scripts/design-flow.mjs`) and the acceptance harness,
// so "the flow ran" cannot mean different things in the two places - the harness injects a recorder, the entry
// point does not, and both go through the same spawn of Core's own CLI.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { anchorArtefact } from '../../core/src/identity.mjs';
import { runManaged } from '../../core/src/policy/managed-execution.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const INSTALL_ROOT = path.resolve(HERE, '../../..');
export const CORE_CLI = path.join(INSTALL_ROOT, 'packages/core/yondesign.mjs');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const shaFile = file => sha(fs.readFileSync(file));
const slug = value => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const relTo = (root, file) => path.relative(root, file).split(path.sep).join('/');

/**
 * Content digest of an artefact, measured from the files rather than read from the field that claims them.
 *
 * A declared `contentDigest` survives somebody editing a shipped table in place; this does not. It is what a
 * retrieval record's engine identity is checked against, so an answer cannot be certified by the file that
 * describes it.
 */
export function identityFromBytes(unitDirectory, { anchor = 'auto' } = {}) {
  // A mode nobody recognises must not fall through to the strongest behaviour by accident.
  if (!['auto', 'none'].includes(anchor)) throw new Error(`未知的锚点方式 ${anchor}：只能是 auto 或 none`);
  const manifest = JSON.parse(fs.readFileSync(path.join(unitDirectory, 'yondesign-artefact.json'), 'utf8'));
  const entries = manifest.files.map(entry => {
    const file = path.join(unitDirectory, entry.path);
    if (!fs.existsSync(file)) throw new Error(`能力 ${manifest.id} 的随包文件不在安装里：${entry.path}`);
    const observed = shaFile(file);
    if (observed !== entry.sha256) {
      throw new Error(`能力 ${manifest.id} 的随包文件 ${entry.path} 与清单不符（实测 ${observed.slice(0, 12)}… ≠ 声明 ${entry.sha256.slice(0, 12)}…）：知识被改过，检索结论不能再引用它`);
    }
    return `${entry.path} ${observed}`;
  });
  const digest = sha(entries.join('\n'));
  if (digest !== manifest.contentDigest) {
    throw new Error(`能力 ${manifest.id} 的声明内容摘要与实节不符（${String(manifest.contentDigest).slice(0, 12)}… ≠ ${digest.slice(0, 12)}…）`);
  }
  // The checks above only prove the artefact is internally consistent: a copied unit with an edited table and a
  // recomputed manifest passes every one of them, which is a forgery two reviewers reproduced. The anchor is the
  // comparison with something the artefact cannot rewrite - git's committed objects - and `none` is only
  // allowed when the caller says out loud that it is skipping it.
  if (anchor === 'none') return { id: manifest.id, version: manifest.version, kind: manifest.kind, contentDigest: digest, provides: manifest.capability?.provides ?? [], manifest, anchor: { mode: 'none' } };
  const state = anchorArtefact(unitDirectory, { manifest, deep: true });
  const label = `${manifest.id}@${digest.slice(0, 12)}…`;
  if (!state.available) {
    throw new Error(`能力 ${label} 无法与已发布或已提交的字节对照（${state.reason ?? '锚点不可读'}）：自洽的复制目录谁都能造，请从版本库或带 RELEASE_MANIFEST 的安装里运行，或显式加 --anchor none 说明这次没有外部锚点`);
  }
  if (state.escaped) {
    throw new Error(`能力 ${label} 的制品清单里有 ${state.escaped} 个路径越出它自己的目录：锚点只能担保本目录内的文件，越出去比对没有意义`);
  }
  if (state.drifted.length) {
    throw new Error(`能力 ${label} 的 ${state.drifted.length} 个文件与${state.anchor === 'git-head' ? ' git 已提交的' : '发布清单登记的'}内容不符（${state.drifted.slice(0, 3).map(row => `${row.file}:${row.reason}`).join('、')}）：知识被就地改过，检索结论不能再引用它`);
  }
  if (state.untracked.length) {
    throw new Error(`能力 ${label} 的 ${state.untracked.length} 个文件在${state.anchor === 'git-head' ? '这次提交' : '发布清单'}里没有对应记录（${state.untracked.slice(0, 3).join('、')}）：没有可比对的已发布字节，这份知识无从证明它是随包发布的那一份`);
  }
  // A repository's committed objects are a trust root the artefact cannot edit. A release manifest can be
  // written by whoever placed the directory, so that mode is labelled as unauthenticated and says so in the
  // report instead of borrowing the stronger claim.
  const authenticated = state.anchor === 'git-head';
  return { id: manifest.id, version: manifest.version, kind: manifest.kind, contentDigest: digest,
    provides: manifest.capability?.provides ?? [], manifest,
    anchor: { mode: state.anchor, authenticated, published: state.head, matched: state.matched.length,
      ...(authenticated ? {} : { caveat: '发布清单与被比对的文件出自同一棵目录树，写树的人也能写清单：这一档只证明自洽，不证明是官方发布的那一份' }) } };
}

/**
 * A runner that asks Core's CLI, in an install layout, for one capability.
 *
 * `record` is optional and used by the acceptance harness to keep a command-level receipt (argv, exit kind,
 * stdout digest). Without it the same command runs and is read the same way, which is the point: a caller that
 * does not record still cannot fake a call.
 *
 * `browserProfile` reaches only the `validate` call, because that is the only capability that can answer for the
 * runtime layer. A flow that asks for `smoke` and gets a browser verdict is a different claim from one that never
 * started a browser, so the switch has to be visible in the argv the evidence is bound to.
 */
export function capabilityRunner({ packs, out, record = null, engine = 'legacy', timeoutMs = 900000, browserProfile = null }) {
  if (browserProfile !== null && !['smoke', 'full'].includes(browserProfile)) {
    throw new Error(`浏览器 profile 只能是 smoke 或 full（收到 ${String(browserProfile)}）：不认识的 profile 不能被当成"跑了浏览器"`);
  }
  return ({ capability, packId, planFile = null, input = null, delivery = null, id }) => {
    const runId = id ?? `capability-${capability}`;
    // 内层留 30 秒余量：让 Core 先给出"超时"这种带原因的信封，而不是外层一刀把进程 SIGKILL 掉。
    const innerTimeoutMs = Math.max(120000, timeoutMs - 30000);
    const runOut = path.join(out, 'run', runId);
    fs.mkdirSync(runOut, { recursive: true });
    const evidence = path.join(runOut, 'evidence');
    const argv = [process.execPath, CORE_CLI, 'capability', 'run', '--packs', packs, '--pack', packId,
      '--capability', capability, '--engine', engine, '--evidence', evidence, '--out', runOut,
      // 预算要传下去：Core 那一层自己用的是 120 秒默认值，而一次 full 档的真实浏览器 validate 本来就要跑
      // 四个视口。外层给 900 秒、内层 120 秒掐死，等于流程把一个还在干的活当成失败——真实事故：
      // ci-local 的 design-flow-browser-full 行就是被内层默认值杀掉的（call 记录 kind=timeout／SIGKILL）。
      '--timeout', String(innerTimeoutMs), '--json'];
    if (planFile) argv.push('--plan', planFile);
    if (input) argv.push('--input', input);
    if (delivery) argv.push('--delivery', delivery);
    if (browserProfile && capability === 'validate' && delivery) argv.push('--browser-profile', browserProfile);
    const ran = record
      ? record({ id: runId, argv, cwd: INSTALL_ROOT, evidenceDir: path.join(out, 'evidence') })
      : (() => {
        const spawned = spawnSync(argv[0], argv.slice(1), { cwd: INSTALL_ROOT, encoding: 'utf8', timeout: timeoutMs });
        fs.mkdirSync(path.join(out, 'evidence'), { recursive: true });
        const stdoutFile = path.join(out, 'evidence', `${runId}.stdout.log`);
        fs.writeFileSync(stdoutFile, spawned.stdout ?? '');
        fs.writeFileSync(path.join(out, 'evidence', `${runId}.stderr.log`), spawned.stderr ?? '');
        return {
          exitCode: spawned.status, kind: spawned.error ? 'spawn-error' : 'exit',
          stdoutText: spawned.stdout ?? '', stderrText: spawned.stderr ?? '', stdoutFile,
        };
      })();
    let envelope = null;
    try { envelope = JSON.parse(String(ran.stdoutText ?? '').trim()); } catch { /* reported through the row below */ }
    const evidenceFile = envelope?.evidenceFile ?? null;
    return {
      id: runId, engine, exitCode: ran.exitCode, exitKind: ran.kind, envelope,
      data: envelope?.data ?? null,
      evidence: evidenceFile && fs.existsSync(evidenceFile) ? JSON.parse(fs.readFileSync(evidenceFile, 'utf8')) : null,
      evidenceFile,
      runId: envelope?.runId ?? (evidenceFile && fs.existsSync(evidenceFile) ? JSON.parse(fs.readFileSync(evidenceFile, 'utf8')).runId : null),
      stdoutFile: ran.stdoutFile ?? ran.stdoutLog ?? null,
    };
  };
}

/**
 * A snapshot set taken by the same pinned driver the acceptance runner uses, for one delivered direction.
 *
 * The runner only writes a PNG when an assertion fails, so a clean runtime PASS leaves no image behind, and a
 * "screenshot binding" pointing at nothing would be the same kind of claim this repository has already been shown
 * to forge. This captures each page at the product contract's own viewports and re-measures every PNG: the
 * digests below come from the bytes on disk, not from what the tool said about them.
 */
export function screenshotCapturer({ out, profile = 'smoke', repeats = 2, timeoutMs = 900000, record = null } = {}) {
  const TOOL = path.join(INSTALL_ROOT, 'packages/bip-support/browser/capture-viewport-shots.mjs');
  return ({ delivery, id }) => {
    const directory = path.join(out, 'screenshots', id ?? path.basename(delivery));
    const argv = [process.execPath, TOOL, '--delivery', delivery, '--profile', profile, '--repeats', String(repeats), '--out', directory];
    const ran = record
      ? record({ id: `shots-${id}`, argv, cwd: INSTALL_ROOT, evidenceDir: path.join(out, 'evidence'), timeoutMs })
      : (() => {
        const spawned = spawnSync(argv[0], argv.slice(1), { cwd: INSTALL_ROOT, encoding: 'utf8', timeout: timeoutMs });
        fs.mkdirSync(path.join(out, 'evidence'), { recursive: true });
        const stdoutFile = path.join(out, 'evidence', `shots-${id}.stdout.log`);
        fs.writeFileSync(stdoutFile, spawned.stdout ?? '');
        fs.writeFileSync(path.join(out, 'evidence', `shots-${id}.stderr.log`), spawned.stderr ?? '');
        return { exitCode: spawned.status, kind: spawned.error ? 'spawn-error' : 'exit', stdoutText: spawned.stdout ?? '', stdoutFile };
      })();
    let parsed = null;
    try { parsed = JSON.parse(String(ran.stdoutText ?? '').trim()); } catch { /* reported through the row below */ }
    const reportFile = parsed?.report ?? null;
    const report = reportFile && fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(reportFile, 'utf8')) : null;
    // Re-read from disk: a report that names a PNG the run did not leave behind, or whose bytes moved, is not a
    // snapshot set - it is a list of claims.
    const shots = (report?.shots ?? []).map(shot => ({
      page: shot.page, viewport: shot.viewport, stable: shot.stable === true,
      files: (shot.files ?? []).map(file => {
        const absolute = path.join(directory, file);
        const present = fs.existsSync(absolute);
        return { file: relTo(out, absolute), exists: present, ...(present ? { sha256: shaFile(absolute) } : {}) };
      }),
    }));
    return {
      id, profile, exitCode: ran.exitCode, exitKind: ran.kind ?? ran.exitKind ?? null,
      reportFile: reportFile && fs.existsSync(reportFile) ? relTo(out, reportFile) : null,
      reportFileSha256: reportFile && fs.existsSync(reportFile) ? shaFile(reportFile) : null,
      deliveryManifestSha256: report?.deliveryManifestSha256 ?? null,
      driver: report?.driver ?? null, channel: report?.channel ?? null,
      viewports: (report?.viewports ?? []).length, pages: (report?.pages ?? []).length,
      shots, failures: report?.failures ?? [], stdoutFile: ran.stdoutFile ?? null,
    };
  };
}

/**
 * The method-card queries this flow asks, answered by the installed knowledge and stored byte for byte.
 *
 * The shipped tables are English; querying them with the Chinese requirement text returns nothing, and that is
 * recorded as a gap rather than switched away. A refusal and an empty result are different facts, so the exit
 * code decides which one is written down.
 */
// 检索记录的身份来自运行目录名，但目录名可以是任意大小写/符号（--out 由调用方给）。契约要求的是
// [a-z0-9._-]，所以这里归一化：不改就变成一个"用法合法但必然失败"的入口（评审 P2-6 实测过 MyRun 这种写法）。
export function retrievalIdFor(outDirectory, sequence = 1) {
  // 契约里的 slug 只接受小写字母、数字、_ 和 -（首字符必须字母或数字，总长 ≤80）。
  const slug = String(path.basename(String(outDirectory).replace(/[\\/]+$/, '')) || 'run')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .replace(/^[^a-z0-9]+/, '') || 'run';
  return `${slug}`.slice(0, 80 - `-retrieval-${sequence}`.length) + `-retrieval-${sequence}`;
}

// 6.7：把 Core CLI／快照采集／知识检索三类调用接到 6.3 的同一受管执行通道上。
// 这里刻意只做一件事：把三处 spawn 的实际执行交给 runManaged，然后返回旧调用方习惯的那几个字段。
// record 不再"替执行"：它只在真跑完之后多留一份引用，缺它执行照跑、身份照留。
export async function runManagedCall({ policy, lane, executableId, argv, cwd, outputs = [], evidenceDir, timeoutMs, cancel = null, record = null, runProbe }) {
  const result = await runManaged({ policy, executableId, lane, argv, cwd, outputs, networkTargets: [], evidenceDir, timeoutMs, cancel, expectedPolicyDigest: policy.digest, runProbe });
  if (record) record({ id: executableId, argv, cwd, policyDigest: result.receipt?.policyDigest ?? null, profileSha256: result.receipt?.profileSha256 ?? null, receiptFile: result.receiptFile ?? null, status: result.status });
  return result;
}

// 受管通道登记的是"实际会跑起来的那一份镜像"，不是命令名，也不是符号链接：
// · 检索调用用的是 `spawnSync('python3', …)`，也就是 PATH 上第一个 python3——登记别的解释器等于给一条没人用的通道签字；
// · framework 布局的解释器（本机实测 Homebrew Python）装载后会 posix_spawn 同一 framework 的 bundle 可执行文件，
//   deny-default profile 的 process-exec 只认具名 literal，不认那一份就直接 EPERM，一次"跑得通的 python 调用"就永远证不出来。
// 不起 shell、不猜版本号：按 PATH 逐目录 stat，再按实测到的 bundle 路径改写。
export function managedPythonExecutable(env = process.env) {
  const isFile = target => { try { return fs.statSync(target).isFile(); } catch { return false; } };
  let found = null;
  for (const dir of String(env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, 'python3');
    if (isFile(candidate)) { found = fs.realpathSync(candidate); break; }
  }
  if (!found) found = fs.existsSync('/usr/bin/python3') ? fs.realpathSync('/usr/bin/python3') : null;
  if (!found) return null;
  const versionDir = path.dirname(path.dirname(found));
  const bundle = path.join(versionDir, 'Resources', 'Python.app', 'Contents', 'MacOS', 'Python');
  return isFile(bundle) ? fs.realpathSync(bundle) : found;
}

// 三类调用的样例通道：给验收与自检用，证明同一份策略/同一份环境构造能同时服务三种执行体。
// 探针按"这一条调用将要装载的那份 profile 与那一条道"给（probeRunner 收到 lane＋executableId＋policy）：
// 一份 node-core 的证据不能替 python-retrieval 的投递签字——同一份策略正文，不同的执行体就是不同的 profile。
export async function runManagedChannelFor({ policy, evidenceRoot, record = null, probeRunner, coreCliArgv = null, captureArgv = null, pythonArgv = null, lane = 'node', pythonLane = 'python', timeoutMs = null }) {
  const argvOr = (given, fallback) => given ?? fallback;
  if (typeof probeRunner !== 'function') throw new Error('受管通道要按执行体出探针：probeRunner 得是 ({lane,executableId,policy}) => 探针结论，一份证据喂三条道在这里不接受');
  const probeFor = (callLane, executableId) => () => probeRunner({ lane: callLane, executableId, policy });
  const common = { policy, evidenceDir: evidenceRoot, timeoutMs, record };
  const coreCli = await runManagedCall({
    ...common,
    lane,
    executableId: 'node-core',
    runProbe: probeFor(lane, 'node-core'),
    argv: argvOr(coreCliArgv, [fs.realpathSync(process.execPath), '-e', "console.log(JSON.stringify({ok:true,channel:'core-cli'}))"]),
    cwd: policy.writeRoots[0],
    outputs: [path.join(policy.writeRoots[0], 'core-cli.stdout.log')],
  });
  const capture = await runManagedCall({
    ...common,
    lane,
    executableId: 'node-core',
    runProbe: probeFor(lane, 'node-core'),
    argv: argvOr(captureArgv, [fs.realpathSync(process.execPath), '-e', "console.log(JSON.stringify({ok:true,channel:'capture'}))"]),
    cwd: policy.writeRoots[0],
    outputs: [path.join(policy.writeRoots[0], 'capture.stdout.log')],
  });
  const pythonImage = managedPythonExecutable();
  if (!pythonImage) throw new Error('PATH 与 /usr/bin 都没有可用的 python3：受管通道的第三条执行体无法登记');
  const python = await runManagedCall({
    ...common,
    lane: pythonLane,
    executableId: 'python-retrieval',
    runProbe: probeFor(pythonLane, 'python-retrieval'),
    argv: argvOr(pythonArgv, [pythonImage, '-I', '-c', 'print("{\\"ok\\": true, \\"channel\\": \\"python-retrieval\\"}")']),
    cwd: policy.writeRoots[0],
    outputs: [path.join(policy.writeRoots[0], 'retrieval.stdout.log')],
  });
  for (const row of [coreCli, capture, python]) {
    if (row.status === 'PASS') continue;
    // 三类调用共享同一份拒绝语义：任何一类没跑通就把它自己的原因原样带出去，不折成"整体通过"。
    row.passed = false;
  }
  return { coreCli, capture, python };
}

// searchTimeoutMs：知识检索是子进程，预算必须由调用方给——写死 120 秒就是 F104 的"外层宽内层紧"同形残留（评审 A4）。
export function retrievalRunner({ unitDirectory, out, queries, provenance = true, anchor = 'auto', searchTimeoutMs = 120000 }) {
  const rawDirectory = path.join(out, 'evidence', 'retrieval');
  fs.mkdirSync(rawDirectory, { recursive: true });
  const identity = identityFromBytes(unitDirectory, { anchor });
  const records = [];
  const cards = [];
  const gaps = [];
  queries.forEach((entry, index) => {
    const queryId = `q${index + 1}-${slug(entry.domain ?? 'general')}`;
    const argv = [path.join(unitDirectory, 'scripts/search.py'), entry.query, '--json', '--max-results', String(entry.maxResults ?? 3)];
    if (entry.domain) argv.push('--domain', entry.domain);
    // 与 F104 同一形状：写死的 120 秒会让"外层很宽、内层一刀"再次出现（评审 A4）。预算由调用方给。
    const ran = spawnSync('python3', argv, { cwd: path.join(unitDirectory, 'scripts'), encoding: 'utf8', timeout: searchTimeoutMs });
    const rawFile = path.join(rawDirectory, `${queryId}.stdout.log`);
    fs.writeFileSync(rawFile, ran.stdout ?? '');
    const record = {
      queryId, text: entry.query, domain: entry.domain ?? null, purpose: entry.purpose,
      outcome: 'ERROR', resultCount: 0, exitCode: ran.status,
      raw: { file: path.relative(out, rawFile).split(path.sep).join('/'), sha256: shaFile(rawFile) },
    };
    records.push(record);
    let parsed = null;
    try { parsed = JSON.parse(ran.stdout ?? ''); } catch {
      gaps.push({ queryId, text: entry.query, domain: record.domain, sourceFile: null, reason: `检索进程未给出 JSON（exit ${ran.status}/${ran.error?.code ?? 'exit'}）` });
      return;
    }
    record.domain = parsed.domain ?? record.domain;
    const results = parsed.results ?? [];
    record.resultCount = results.length;
    if (parsed.error || ran.status !== 0) {
      gaps.push({ queryId, text: entry.query, domain: record.domain, sourceFile: parsed.file ?? parsed.path ?? null, reason: `检索以拒绝结束（exit ${ran.status}，${parsed.error ?? '引擎未给出 error'}）：${parsed.reason ?? parsed.detail ?? parsed.message ?? String(ran.stderr ?? '').slice(0, 160)}` });
      return;
    }
    if (!results.length) {
      record.outcome = 'NO_MATCH';
      gaps.push({ queryId, text: entry.query, domain: record.domain, sourceFile: parsed.file ?? null, reason: '该查询没有命中条目；随包检索表为英文，中文原文查询实测返回 0 条' });
      return;
    }
    record.outcome = 'HITS';
    const provenanceTable = provenance && fs.existsSync(path.join(unitDirectory, 'data/data-provenance.json'))
      ? JSON.parse(fs.readFileSync(path.join(unitDirectory, 'data/data-provenance.json'), 'utf8')).records : [];
    for (const row of results) {
      const entityId = row['Style ID'] ?? row['Product Type'] ?? row.UI_Category ?? row['Category'] ?? null;
      const cardId = slug(entityId);
      if (!cardId || cards.some(card => card.cardId === cardId)) continue;
      const found = provenanceTable.find(item => item.entityId === cardId);
      cards.push({
        cardId, queryId, entityId, domain: parsed.domain ?? null, sourceFile: parsed.file ?? null,
        status: row.Status ?? null, confidence: row.Confidence ?? null,
        // Provenance comes from the shipped record when it exists; when it does not, that is said rather than
        // borrowed from a similarly-named row.
        provenance: found
          ? { status: 'RECORDED', verifiedAt: found.verifiedAt ?? null, sla: found.sla ?? null, confidence: found.confidence ?? null }
          : { status: 'UNRECORDED', reason: '随包出处表里没有这条实体：引用它只能算线索，不能算已核验的方法卡' },
        matchedBy: entry.purpose,
      });
    }
  });
  const retrieval = {
    schemaVersion: 'yondesign.design-retrieval/v1',
    retrievalId: retrievalIdFor(out),
    engine: {
      id: identity.id, entry: `python3 ${path.relative(INSTALL_ROOT, path.join(unitDirectory, 'scripts/search.py'))} <query> --json --max-results 3 [--domain <domain>]`,
      dataDigest: identity.contentDigest, queriedAt: new Date().toISOString(),
    },
    queries: records, cards, gaps,
  };
  return { retrieval, identity };
}
