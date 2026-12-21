// The capability-side plumbing every BIP product Pack needs: spawning its declared dependencies from the
// install layout, turning a legacy plan into a product-agnostic design plan (quoting the requirement
// verbatim), binding a product build plan to that design plan, and refusing a receipt or a browser report
// that does not belong to the run that printed it.
//
// It is a factory, not a base class: each Pack passes its own identity (packId, terminal, the schema its
// build plan speaks) and gets a bound set of functions. Web and Mobile therefore share one implementation
// of "how a Pack proves what it ran" while every product fact - page kinds, templates, field types - stays
// inside the product that owns it, and a wrapper defect cannot be mistaken for a builder change because the
// legacy builder and verifier are invoked as-is.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { installRootOf } from '../../pack-sdk/install-root.mjs';
import { assertDeviationStated, deviationDecisionId } from '../../core/src/design-contracts.mjs';
import { adoptLegacyEnvironmentAtEntry, stateWorkCandidates, upgradeProtocolId, upgradeSchemaIds } from '../../core/src/legacy-compat.mjs';

export function createPackLegacy(spec) {
  const { packId, terminal, productBuildPlanSchema, generatorLabel } = validateSpec(spec);
  // fileURLToPath, not URL.pathname: the latter keeps percent-escapes and breaks non-ASCII roots.
  // `packDir` is this Pack's own directory; the install root is derived from its layout
  // (`<install>/packs/<pack>/lib` → two up) and bounded by it. Resolving the *repository* root instead is
  // what made an "isolated install" depend on a developer checkout still being present.
  const PACK_DIR = path.resolve(spec.packDir);
  const INSTALL_ROOT = path.resolve(PACK_DIR, '..', '..');
  const PRODUCT_BUILD_PLAN = productBuildPlanSchema;
  // 阶段模板声明的产物**语义名** → 本包实际写在盘上的文件名。
  // 落点与写入处同源：`build-plan` 的真实名字就是下面 writeBuildPlan 里那一个（`:163`），
  // `design-plan` 的是产品装配层 design-workflow.mjs 写 design-plan.json 的那一个。
  // 名字不同由这一处映射来消化：门禁仍然核真实登记（Core 经 artifactRead 现读 COMMITTED＋盘上逐字节），
  // 不为"声明名和盘上名不一样"重建第二套执行器或第二套判定。
  const DECLARED_ARTEFACT_FILES = Object.freeze({
    'design-plan': 'design-plan.json',
    'build-plan': 'product-build-plan.json',
  });
  const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
  const sha256File = file => sha256(fs.readFileSync(file));
// The browser acceptance layer is a BIP-family package, not part of this Pack: it is located from the
// install root (the directory that holds packages/core) so an installed Pack finds the copy that was
// installed with it, and a missing dependency is an error rather than a walk into a developer checkout.
  function familyFile(...parts) {
  // Bounded by this Pack's own layout (`<install>/packs/<pack>` → two up): an install that is missing the
  // family artefact has to say so, not read a checkout that happens to sit above it.
  const root = installRootOf(PACK_DIR, INSTALL_ROOT);
  if (!root) throw new Error('无法确定安装根（缺少 packages/core），因此找不到已声明的公共制品 packages/bip-support');
  const file = path.join(root, 'packages', 'bip-support', ...parts);
  if (!fs.existsSync(file)) throw new Error(`缺少已声明的公共制品：${path.relative(root, file)}`);
  return file;
}
const browserRunner = () => familyFile('browser', 'runner.mjs');
function run(argv, { cwd = INSTALL_ROOT, timeout = 600000 } = {}) {
  const startedAt = new Date().toISOString();
  const t0 = process.hrtime.bigint();
  const spawned = spawnSync(argv[0], argv.slice(1), { cwd, encoding: 'utf8', timeout, maxBuffer: 256 * 1024 * 1024, env: process.env });
  return {
    argv,
    cwd,
    startedAt,
    durationMs: Math.round(Number(process.hrtime.bigint() - t0) / 1e6),
    kind: spawned.error ? (spawned.error.code === 'ETIMEDOUT' ? 'timeout' : 'spawn-error') : spawned.status === null ? 'signal' : 'exit',
    exitCode: spawned.status,
    signal: spawned.signal ?? null,
    error: spawned.error ? String(spawned.error.message || spawned.error.code) : null,
    stdout: spawned.stdout ?? '',
    stderr: spawned.stderr ?? '',
  };
}

function catalog() {
  // The planner is a declared dependency of this Pack (the BIP-family package), located inside this
  // install; the old `<repo>/scripts/requirement-plan.mjs` entry only ever existed in a checkout.
  const outcome = run([process.execPath, familyFile('scripts/requirement-plan.mjs'), 'catalog', '--terminal', terminal]);
  if (outcome.kind !== 'exit' || outcome.exitCode !== 0) throw new Error(`legacy catalog 失败：exit=${outcome.exitCode} ${outcome.stderr.slice(0, 400)}`);
  return JSON.parse(outcome.stdout);
}

function recommend(requirementText, terminal) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${packId}-recommend-`));
  try {
    const file = path.join(dir, 'requirement.md');
    fs.writeFileSync(file, requirementText);
    const out = path.join(dir, 'recommendation.json');
    const outcome = run([process.execPath, familyFile('scripts/requirement-plan.mjs'), 'recommend', '--requirement', file, '--terminal', terminal, '--output', out]);
    if (outcome.kind !== 'exit' || outcome.exitCode !== 0) throw new Error(`legacy recommend 失败：exit=${outcome.exitCode} ${outcome.stderr.slice(0, 400)}`);
    return JSON.parse(fs.readFileSync(out, 'utf8'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const lineOf = (text, needle) => {
  const index = text.indexOf(needle);
  return index < 0 ? null : text.slice(0, index).split('\n').length;
};

// The mapping direction the pilot needs is legacy plan -> product-agnostic brief, because the frozen
// regression tasks are legacy plans. Quotes are copied verbatim from legacy recommend() output: a
// shortened or reworded quote would break the same guarantee the product chain already enforces.
// `executionMode` arrives as an input instead of being stamped here. A direction that departs from the
// standard pattern has to say so, and say why, before the Pack builds it: while the value was only ever
// written by whichever harness produced the plan file, the product never checked it, and an extend was
// byte-for-byte indistinguishable from a conform. A conform plan keeps exactly the bytes it had before.
function deriveDesignPlan({ legacyPlan, requirementText, requirementFile = null, executionMode = 'conform', deviation = null }) {
  const suggestion = recommend(requirementText, legacyPlan.terminal);
  const quoteByTitle = new Map(suggestion.pages.map(page => [page.title, page.sourceQuote]));
  // A plan that already states its own quote per page is honoured, but only as a fallback to the
  // recommender's verbatim quote, and it is still checked against the requirement text below: neither
  // source may produce a design product whose citation cannot be found in the material word for word.
  const quoteByPage = new Map(legacyPlan.pages.map(page => [page.key, page.sourceQuote]));
  const materialId = 'requirement';
  const tasks = legacyPlan.pages.map(page => ({ taskId: page.key, statement: page.title }));
  const sourceEvidence = tasks.map(task => {
    const quote = quoteByTitle.get(task.statement) ?? quoteByPage.get(task.taskId) ?? '';
    if (!quote.trim()) throw new Error(`无法为页面 ${task.taskId} 取到需求原文引证，拒绝生成无来源的设计产物`);
    const verified = requirementText.includes(quote);
    const line = lineOf(requirementText, quote);
    return {
      materialId,
      materialPath: 'requirements.md',
      materialSha256: sha256(requirementText),
      quote,
      quoteSha256: sha256(quote),
      ...(line ? { locator: { lineStart: line, lineEnd: line } } : {}),
      covers: [task.taskId],
      verification: verified ? 'VERIFIED' : 'NOT_VERIFIABLE',
    };
  });
  const mode = executionMode ?? 'conform';
  assertDeviationStated({ executionMode: mode, deviation });
  const designPlan = {
    schemaVersion: 'yondesign.design-plan/v1',
    planId: legacyPlan.name,
    title: legacyPlan.title ?? legacyPlan.name,
    brief: {
      goal: legacyPlan.title ?? legacyPlan.name,
      tasks,
      objects: Object.keys(legacyPlan.entities ?? {}),
    },
    sourceEvidence,
    decisions: [
      // Only a deviation adds an entry: a conform plan must keep the bytes the pilot has always produced.
      ...(mode === 'conform' ? [] : [{
        decisionId: deviationDecisionId(mode),
        statement: `${mode}：本方向偏离规范模式`,
        status: 'decided',
        rationale: deviation.trim(),
        evidenceRefs: ['design-direction'],
      }]),
      {
        decisionId: 'pattern-mapping-delegated',
        statement: '页型与组件映射由本 Pack 的 product-build-plan 决定，设计产物只保留其摘要绑定',
        status: 'decided',
        rationale: 'Core 不承载产品模式名，因此映射留在包内并以内容摘要绑定',
        evidenceRefs: ['product-build-plan'],
      }],
    validationHypotheses: (suggestion.pages || []).filter(page => (page.ambiguity || []).length).map((page, index) => ({
      hypothesisId: `ambiguity-${index + 1}`,
      statement: `legacy 建议对「${page.title}」标记语义待确认：${page.ambiguity.join('；')}`,
      status: 'untested',
    })),
    executionMode: mode,
    routing: { packId, adapterId: spec.adapterId, requestedCapabilities: spec.requestedCapabilities },
  };
  return { designPlan, suggestion };
}

function writeBuildPlan({ directory, legacyPlan, designPlan, requirementFile = null, legacyPlanFile = null }) {
  const diagramSources = {};
  if (legacyPlanFile && legacyPlan.businessFlowDiagram?.choice === 'generate') {
    const root = fs.realpathSync(path.dirname(legacyPlanFile));
    for (const key of ['xmlFile', 'metadataFile']) {
      const relative = legacyPlan.businessFlowDiagram[key];
      if (!relative) continue;
      if (typeof relative !== 'string') throw new Error(`流程图 ${key} 必须是有效路径`);
      const file = path.resolve(root, relative);
      const real = fs.realpathSync(file);
      if (!fs.statSync(real).isFile()) throw new Error(`流程图 ${key} 必须是文件`);
      diagramSources[key] = { relative, root, file: real, sha256: sha256File(real) };
    }
  }
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'product-build-plan.json');
  const payload = {
    schemaVersion: PRODUCT_BUILD_PLAN,
    generator: generatorLabel,
    designPlanSha256: sha256(JSON.stringify(designPlan)),
    // Bound on the content this Pack actually executes against: Core may restate a quote's
    // verification verdict without changing the quote, and that must not look like a different plan.
    designPlanBinding: {
      planId: designPlan.planId,
      taskIds: designPlan.brief.tasks.map(task => task.taskId),
      quoteSha256: designPlan.sourceEvidence.map(entry => entry.quoteSha256),
      routingPackId: designPlan.routing.packId,
    },
    legacyPlanSha256: sha256(JSON.stringify(legacyPlan)),
    // The legacy builder reads the requirement next to the plan file, so the converter has to carry
    // that input along instead of leaving the caller to guess where it came from.
    ...(requirementFile ? { requirementSource: { file: path.resolve(requirementFile), sha256: sha256File(path.resolve(requirementFile)) } } : {}),
    ...(legacyPlanFile && Object.keys(diagramSources).length ? { diagramSources } : {}),
    mapping: legacyPlan.pages.map(page => ({ taskId: page.key, pageKind: page.kind, title: page.title })),
    legacyPlan,
  };
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
  return { file, sha256: sha256File(file), payload };
}

function readBuildPlan(file, designPlan) {
  // These are contract verdicts, not crashes: a plan speaking another product's schema, or one whose task or
  // quote binding does not match the design product in front of the Pack, has to come back with the failure
  // code that says so. Flattened into PROCESS_FAILED it would be indistinguishable from the builder dying.
  const refuse = (failureCode, message) => { const error = new Error(message); error.failureCode = failureCode; throw error; };
  if (!file) refuse('SCHEMA_INVALID', `${packId} 需要 context.inputFile 指向本包的 product-build-plan.json`);
  const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
  upgradeSchemaIds(payload);
  if (upgradeProtocolId(payload.schemaVersion) !== PRODUCT_BUILD_PLAN) refuse('SCHEMA_INVALID', `product-build-plan 版本不符：${payload.schemaVersion}`);
  if (designPlan) {
    const binding = payload.designPlanBinding ?? { planId: null, taskIds: [], quoteSha256: [], routingPackId: null };
    const same = binding.planId === designPlan.planId
      && binding.routingPackId === designPlan.routing.packId
      && JSON.stringify(binding.taskIds) === JSON.stringify(designPlan.brief.tasks.map(task => task.taskId))
      && JSON.stringify(binding.quoteSha256) === JSON.stringify(designPlan.sourceEvidence.map(entry => entry.quoteSha256));
    if (!same) refuse('SOURCE_UNVERIFIED', 'product-build-plan 与本次设计产物的任务或引证绑定不一致，拒绝执行（可能是另一份规划的文件被复用）');
  }
  return payload;
}

function fileDigests(directory) {
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
  return walk(directory).sort().map(file => ({ path: path.relative(directory, file).split(path.sep).join('/'), sha256: sha256File(file), bytes: fs.statSync(file).size }));
}

// Locate this run's receipt by the identity the run printed, not by whichever directory listing
// comes back first: an older PASS must never be attached to a newer command.
function bindLegacyReceipt({ projectDir, stdoutText, deliveryDir }) {
  const start = (stdoutText ?? '').indexOf('{');
  if (start < 0) throw new Error('RECEIPT_UNBOUND：本次 generate 未打印可解析的回执');
  const printed = JSON.parse(stdoutText.slice(start));
  if (!printed?.runId || !printed?.work) throw new Error('RECEIPT_UNBOUND：回执缺少 runId 或 work');
  const boundWork = stateWorkCandidates(projectDir, printed.runId);
  if (!boundWork.some(candidate => path.resolve(projectDir, printed.work) === candidate)) {
    throw new Error(`RECEIPT_UNBOUND：回执目录 ${printed.work} 与本次 runId ${printed.runId} 不一致`);
  }
  const receiptPath = path.resolve(projectDir, printed.work, 'receipt.json');
  if (!fs.existsSync(receiptPath)) throw new Error(`RECEIPT_UNBOUND：本次回执不存在 ${receiptPath}`);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  if (receipt.runId !== printed.runId) throw new Error(`RECEIPT_UNBOUND：回执 runId ${receipt.runId} 与本次输出 ${printed.runId} 不符`);
  if (path.resolve(receipt.output ?? '') !== path.resolve(deliveryDir)) throw new Error(`RECEIPT_UNBOUND：回执 output ${receipt.output} 与本次交付 ${deliveryDir} 不符`);
  const manifest = path.join(deliveryDir, 'delivery-manifest.json');
  if (!fs.existsSync(manifest)) throw new Error(`RECEIPT_UNBOUND：交付缺少 delivery-manifest.json`);
  const observed = sha256File(manifest);
  if (receipt.manifestSha256 && receipt.manifestSha256 !== observed) throw new Error(`RECEIPT_UNBOUND：回执 manifestSha256 与实测不符`);
  return { receiptPath, receipt, bindings: { runId: printed.runId, workFromOutput: printed.work, manifestSha256: observed } };
}

// A browser verdict belongs to the call that produced it. The runner can exit 2 without writing a
// report (engine start failure), so reusing a fixed output directory lets a previous PASS be read as
// this attempt's result. Everything here is therefore bound to the process that just ran: exit state,
// the report it printed, the file it wrote, and the identity of what was tested.
function bindBrowserReport({ outcome, reportFile, delivery, profile, startedAtIso, outDirIsolated = false }) {
  const reject = (reason, extra = {}) => ({ bound: false, reason, report: null, warnings: extra.warnings ?? [] });
  const warnings = [];
  if (outcome.kind !== 'exit') return reject(`浏览器进程未正常结束（${outcome.kind}${outcome.signal ? ` signal=${outcome.signal}` : ''}）`);
  if (outcome.exitCode !== 0) return reject(`浏览器进程退出码 ${outcome.exitCode}，本次没有可采信的验收结论`);
  if (!reportFile || !fs.existsSync(reportFile)) return reject('本次浏览器报告文件未落盘');

  const startedTime = Date.parse(startedAtIso ?? '');
  if (!Number.isFinite(startedTime)) return reject(`本次调用开始时间不可解析（${startedAtIso}），无法判断报告是否本次产生`);

  // The runner prints its report to stdout as well, but a large report can be cut off in the pipe
  // (observed at ~64KB) while the file on disk stays complete, so stdout is a cross-check when it
  // parses and the file's own freshness carries the decision when it does not.
  const printedText = String(outcome.stdout ?? '');
  const braceAt = printedText.search(/^\{\s*$/m);
  let printed = null;
  if (braceAt < 0) {
    if (!outDirIsolated) return reject('浏览器 stdout 无报告，且输出目录不是本次独占，无法确认报告属于本次调用');
    warnings.push({ code: 'BROWSER_STDOUT_UNPARSEABLE', message: 'stdout 未含可解析报告，改用本次独占目录内的落盘报告' });
  } else {
    try { printed = JSON.parse(printedText.slice(braceAt)); }
    catch (error) {
      if (!outDirIsolated) return reject(`浏览器 stdout 报告无法解析且目录非本次独占：${String(error.message).split('\n')[0]}`);
      warnings.push({ code: 'BROWSER_STDOUT_TRUNCATED', message: `stdout 报告解析失败（${String(error.message).split('\n')[0]}），改用本次独占目录内的落盘报告` });
    }
  }

  let onDisk = null;
  try { onDisk = JSON.parse(fs.readFileSync(reportFile, 'utf8')); } catch { return reject('落盘报告不是合法 JSON'); }
  if (printed && JSON.stringify(printed) !== JSON.stringify(onDisk)) {
    return reject('落盘报告与本次 stdout 报告内容不一致，可能读到的是别处的报告文件', { warnings });
  }

  const stat = fs.statSync(reportFile);
  if (stat.birthtimeMs && stat.birthtimeMs < startedTime - 5000 && stat.mtimeMs < startedTime - 5000) {
    return reject(`报告文件早于本次调用（mtime ${new Date(stat.mtimeMs).toISOString()} < ${startedAtIso}），属于旧结果`, { warnings });
  }
  if (onDisk.environment?.profile !== profile) return reject(`报告 profile 与请求不符：报告 ${onDisk.environment?.profile} / 请求 ${profile}`, { warnings });
  if (!onDisk.target?.delivery || path.resolve(onDisk.target.delivery) !== path.resolve(delivery)) {
    return reject(`报告所针对的交付目录与本次不同：报告 ${onDisk.target?.delivery} / 本次 ${delivery}`, { warnings });
  }
  const manifest = path.join(delivery, 'delivery-manifest.json');
  if (!fs.existsSync(manifest)) return reject(`本次交付缺少 delivery-manifest.json：${manifest}`, { warnings });
  const observed = sha256File(manifest);
  // Identity fields are required, not optional refinements: a report that omits runId or the manifest
  // digest would otherwise skip its own comparison and still come back bound.
  if (typeof onDisk.runId !== 'string' || !onDisk.runId.trim()) return reject('报告缺少 runId，无法核对是否本次运行', { warnings });
  const reportTime = Date.parse(onDisk.runId);
  if (!Number.isFinite(reportTime)) return reject(`报告 runId 不是可比对的时间标识：${onDisk.runId}`, { warnings });
  if (reportTime < startedTime - 5000) return reject(`报告 runId ${onDisk.runId} 早于本次调用开始时间 ${startedAtIso}，属于旧结果`, { warnings });
  if (typeof onDisk.target?.manifestSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(onDisk.target.manifestSha256)) {
    return reject(`报告未登记合法 manifest 摘要：${JSON.stringify(onDisk.target?.manifestSha256 ?? null)}`, { warnings });
  }
  if (onDisk.target.manifestSha256 !== observed) {
    return reject(`报告登记的 manifest 摘要与本次交付不符：报告 ${onDisk.target.manifestSha256.slice(0, 12)}… / 实测 ${observed.slice(0, 12)}…`, { warnings });
  }
  if (!onDisk.status) return reject('报告缺少 status 字段', { warnings });
  if (!onDisk.browser?.summary) return reject('报告缺少断言汇总，无法说明覆盖范围', { warnings });
  return { bound: true, reason: null, report: onDisk, manifestSha256: observed, reportFile, warnings };
}

  // 声明语义名 → 本包实际文件。存在与否照实报，不猜、不为迁就声明名而改名或另造落点。
  function resolveDeclaredArtefact(directory, name) {
    const fileName = DECLARED_ARTEFACT_FILES[name];
    if (!fileName) {
      const error = new Error(`${packId} 没有登记产物语义名 ${JSON.stringify(name)} 对应的实际文件（已登记：${Object.keys(DECLARED_ARTEFACT_FILES).join('、')}）：不猜名字`);
      error.code = 'DECLARED_ARTEFACT_UNMAPPED';
      throw error;
    }
    const file = path.join(directory, fileName);
    return { declared: name, fileName, file, exists: fs.existsSync(file) };
  }

  // terminal 取**当前真实 plan 字节**里那一个。`pack.terminal` 是"这个包是什么终端"的包事实，
  // 不是"这一次运行用哪个终端"的运行事实，拿它顶替等于用一个常量冒充实测；
  // 而 design-plan 的 schema 是 closed 的（additionalProperties:false）且不含 terminal，
  // 所以运行侧唯一真实来源就是这份规划字节（与上面 deriveDesignPlan 里 legacyPlan.terminal 同一字段）。
  function terminalFromPlanBytes(bytes, { label = 'plan' } = {}) {
    const buffer = Buffer.from(bytes ?? '');
    let payload = null;
    try { payload = JSON.parse(buffer.toString('utf8')); } catch (error) {
      const failure = new Error(`${label} 的真实字节解析不出 JSON：${String(error?.message ?? error).split('\n')[0]}`);
      failure.code = 'TERMINAL_SOURCE_UNREADABLE';
      throw failure;
    }
    const value = payload?.terminal;
    if (typeof value !== 'string' || !value) {
      const failure = new Error(`${label} 的真实字节里没有 terminal（实得 ${JSON.stringify(value ?? null)}）：终端只能从本次运行的规划字节取，不拿包的常量或默认值顶替`);
      failure.code = 'TERMINAL_SOURCE_MISSING';
      throw failure;
    }
    if (!['pc', 'mobile'].includes(value)) {
      const failure = new Error(`${label} 的 terminal 是 ${JSON.stringify(value)}，不在既有词表 ['pc','mobile'] 内（requirement-plan.mjs 同一口径）：不认识的值不许折成其中之一`);
      failure.code = 'TERMINAL_SOURCE_INVALID';
      throw failure;
    }
    return { terminal: value, sha256: sha256(buffer), bytes: buffer.length };
  }

  return {
    packId, terminal, packDir: PACK_DIR, installRoot: INSTALL_ROOT,
    PRODUCT_BUILD_PLAN,
    DECLARED_ARTEFACT_FILES, resolveDeclaredArtefact, terminalFromPlanBytes,
    sha256, sha256File, familyFile, browserRunner, run,
    catalog, recommend, deriveDesignPlan, writeBuildPlan, readBuildPlan, fileDigests,
    bindLegacyReceipt, bindBrowserReport,
  };
}

// A Pack has to say who it is: defaulting these to the Web values would let a Mobile wrapper silently
// produce Web-shaped plans and receipts.
function validateSpec(spec) {
  const missing = ['packDir', 'packId', 'terminal', 'productBuildPlanSchema', 'generatorLabel', 'adapterId'].filter(key => !spec?.[key]);
  if (missing.length) throw new Error(`createPackLegacy 缺少必填项：${missing.join('、')}`);
  if (!Array.isArray(spec.requestedCapabilities) || !spec.requestedCapabilities.length) throw new Error('createPackLegacy 需要 requestedCapabilities 列表');
  return spec;
}
