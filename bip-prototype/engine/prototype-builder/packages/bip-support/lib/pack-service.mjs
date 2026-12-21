// The capability half of a BIP product Pack: how `catalog`/`adapt`/`generate`/`validate`/`preview` answer
// over the legacy builder and verifier, and what evidence each answer must carry. It is a factory rather
// than a base class because the *product decisions* stay in the Pack: which terminal it builds, how its
// catalogue is projected into a capability response, which hard constraints it declares and which verifier
// label it cites. Web and Mobile must not each grow their own copy of "how a run is proven", and Core must
// not grow either one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executionModeRefusal } from '../../core/src/design-contracts.mjs';
import { readManifest } from '../../pack-sdk/index.mjs';
import { pageNotOpenedRows } from '../browser/evidence-invariants.mjs';

const CAPABILITIES = ['catalog', 'adapt', 'generate', 'validate', 'preview'];

export function createCapabilityHandler({ pack, catalogView, hardConstraints, verifierLabels }) {
  if (!pack?.packId) throw new Error('createCapabilityHandler 需要 createPackLegacy 生成的 pack');
  for (const key of ['catalogView', 'hardConstraints', 'verifierLabels']) if (!{ catalogView, hardConstraints, verifierLabels }[key]) throw new Error(`createCapabilityHandler 缺少 ${key}`);
  // Which modes this Pack serves is the Pack's own published statement, read from its manifest rather than
  // passed in by the wrapper: a claim in code and a claim in the manifest are two sources, and the one Core
  // validates is the manifest. The check itself is Core's, so a knowledge Pack and a build Pack cannot answer
  // the same ask differently.
  const manifest = readManifest(path.resolve(pack.packDir));
  const checkExecutionMode = designPlan => {
    const refusal = executionModeRefusal({ manifest, packId, designPlan });
    return refusal ? { fail: true, ...refusal } : null;
  };
  const { packId, PRODUCT_BUILD_PLAN, familyFile, browserRunner, catalog, run, readBuildPlan, bindLegacyReceipt, bindBrowserReport, fileDigests, sha256File } = pack;

  const workDirectory = context => context.outputDirectory ?? fs.mkdtempSync(path.join(os.tmpdir(), `${packId}-run-`));
  // 「子进程失败了」这句话必须带上失败本身：只回退出码，读的人就分不清是审计合同缺、构建崩还是环境没起来。
  const childReason = (text, limit = 300) => {
    const line = String(text ?? '').split('\n').map(row => row.trim()).filter(row => /Error|错误|拒绝|必须|不能|不存在/.test(row)).slice(-1)[0] ?? '';
    return line ? `；子进程：${line.slice(0, limit)}` : '';
  };
  const packDir = path.resolve(pack.packDir);

  // 一次真浏览器验收的全部落点只写这一份：validate 带 --browser-profile 时用它，preview 也用它。
  // 两处各写一遍就会出现"preview 声称自己跑了浏览器，但没人拿同一套绑定判据核过这句话"。
  // 返回 { browser, runtimeGate }；profile 不合法时返回 { fail:true }，由调用方原样回信封。
  function browserAcceptance({ request, context, delivery, profile, extraEvidenceRefs = [] }) {
    if (!['smoke', 'full'].includes(profile)) return { fail: true, message: `browserProfile 非法：${profile}`, failureCode: 'SCHEMA_INVALID' };
    // One output directory per run: a fixed directory would let the previous round's PASS report
    // satisfy this round, including when this round's browser never started at all.
    const browserOut = path.join(path.dirname(delivery), `browser-${profile}-${String(request.runId ?? Date.now()).replace(/[^A-Za-z0-9._-]/g, '-')}`);
    fs.mkdirSync(browserOut, { recursive: true });
    const browserOutcome = run([process.execPath, browserRunner(), delivery, '--profile', profile, '--out', browserOut, '--json'], { timeout: profile === 'full' ? 600000 : 300000 });
    const logsDir = context.outputDirectory ?? path.dirname(delivery);
    const runnerLogs = { stdout: path.join(logsDir, `${packId}-browser-${profile}.stdout.log`), stderr: path.join(logsDir, `${packId}-browser-${profile}.stderr.log`) };
    fs.writeFileSync(runnerLogs.stdout, browserOutcome.stdout ?? '');
    fs.writeFileSync(runnerLogs.stderr, browserOutcome.stderr ?? '');
    const reportFile = path.join(browserOut, 'browser-acceptance.json');
    const binding = bindBrowserReport({ outcome: browserOutcome, reportFile, delivery, profile, startedAtIso: browserOutcome.startedAt, outDirIsolated: browserOut.includes(String(request.runId ?? '')) });
    const browser = {
      profile,
      runId: request.runId ?? null,
      reportFile: binding.bound ? binding.reportFile : null,
      exitCode: browserOutcome.exitCode,
      exitKind: browserOutcome.kind,
      bound: binding.bound,
      // `attempted` 说的是"这一次真有一个浏览器进程跑完了"（哪怕它的报告不被采信）；
      // `bound` 说的是"有一份可采信的本次报告"。此前只有后者，于是"跑了且不合格"被读成"没跑"，
      // 而两者的处置完全不同：前者要看失败清单，后者要查为什么没跑起来。
      // 白名单而不是黑名单：`kind` 实测四值（exit／timeout／signal／spawn-error），只有"进程真的起来过"那三种算 attempted，
      // 未知值按不放行处理（原式对 undefined 与将来新增的 kind 都会算成"跑过"，方向与本仓"词表外不放行"相反）。
      attempted: ['exit', 'timeout', 'signal'].includes(browserOutcome.kind),
      attemptedKind: browserOutcome.kind,
      bindReason: binding.reason ?? null,
      runnerLogs,
      runnerStdoutBytes: Buffer.byteLength(browserOutcome.stdout ?? ''),
      warnings: binding.warnings ?? [],
      summary: binding.bound ? binding.report.browser?.summary ?? null : null,
    };
    const summary = browser.summary;
    // The scope says what the browser did not answer, taken from the rows it wrote rather than from a
    // sentence somebody typed: a page this profile never opened used to be invisible here, so "37 项断言
    // 全部通过" read as coverage of actions that were never asserted.
    const unasserted = pageNotOpenedRows(binding.report);
    browser.unasserted = unasserted;
    const runtimeStatus = binding.bound && binding.report.status === 'PASS' ? 'PASS' : 'FAIL';
    // 报告不被采信时（典型是断言失败让 runner 以非 0 退出），盘上那份报告里其实写着**哪几条**失败。
    // 判定路径不变（仍然 FAIL、仍然不采信那份报告的 PASS），但拒因要说得出失败清单，
    // 否则读的人只看到"进程退出码 1"，得自己去翻目录。
    const diagnostics = binding.bound ? null : readUnboundReport({ reportFile, delivery, profile });
    const runtimeGate = {
      status: runtimeStatus,
      ...(runtimeStatus === 'PASS' ? {} : { reason: binding.bound
        ? `浏览器验收 ${binding.report.status}，失败 ${(binding.report.failures ?? []).length} 项（${(binding.report.failures ?? []).slice(0, 3).map(failure => failure.code ?? failure.id).join(',') || '见报告'}）`
        : `本次浏览器结论不可采信：${binding.reason}${diagnostics ? `；落盘报告 ${diagnostics.status}，失败 ${diagnostics.failures.length} 项（${diagnostics.failures.slice(0, 3).join(',') || '见报告'}）` : ''}` }),
      scope: `真实浏览器任务断言（${profile} profile，引擎 ${binding.report?.environment?.channel ?? '未知'}），覆盖 ${summary?.assertions ?? 0} 项断言（${summary?.pass ?? 0} 通过、${summary?.notCovered ?? 0} 未被断言覆盖）；${unasserted.length ? `未被断言的声明动作：${unasserted.slice(0, 8).join('、')}${unasserted.length > 8 ? ` 等 ${unasserted.length} 项` : ''}` : '本页集内没有未打开的页面'}，像素还原 parity 仍为 ${binding.report?.parity?.status ?? 'NOT_RUN'}`,
      verifier: `packages/bip-support/browser/runner.mjs@${binding.report?.generator ?? 'unknown'} via packs/${packId}`,
      checkedAt: browserOutcome.startedAt,
      pagesOpened: binding.bound ? (binding.report?.target?.pages ?? []).length : 0,
      evidenceRefs: [
        ...(binding.bound ? [{ path: binding.reportFile, sha256: sha256File(binding.reportFile) }] : []),
        ...extraEvidenceRefs,
        { path: runnerLogs.stdout, sha256: sha256File(runnerLogs.stdout) },
        { path: runnerLogs.stderr, sha256: sha256File(runnerLogs.stderr) },
      ],
    };
    return { browser, runtimeGate };
  }

  // 只用于把拒因写清楚：报告不被判据采信时，仍然把盘上那份的失败清单读出来给人看。
  // 它不参与任何判定——status 该 FAIL 还是 FAIL，PASS 也不会因为这份文件被读到而翻绿。
  function readUnboundReport({ reportFile, delivery, profile }) {
    try {
      const parsed = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
      if (parsed?.environment?.profile !== profile) return null;
      if (!parsed?.target?.delivery || path.resolve(parsed.target.delivery) !== path.resolve(delivery)) return null;
      return { status: String(parsed.status ?? '未知'), failures: (parsed.failures ?? []).map(failure => failure.code ?? failure.id ?? '未命名') };
    } catch { return null; }
  }

  async function dispatch(capability, request) {
    const { designPlan, context = {} } = request;
    switch (capability) {
      case 'catalog': {
        const table = catalog();
        return {
          data: {
            ...catalogView(table),
            terminal: pack.terminal,
            productBuildPlanSchema: PRODUCT_BUILD_PLAN,
            // The rules that constrain a choice belong beside the choices: a design direction can then be
            // checked against what this Pack publishes before anything is built, instead of discovering the
            // boundary only when a build fails.
            hardConstraints,
          },
          warnings: [{ code: 'CATALOG_FROM_LEGACY', message: '目录内容取自现有 legacy 入口，未新建第二份真源' }],
        };
      }
      case 'adapt': {
        if (!designPlan) return { fail: true, message: 'adapt 需要 designPlan', failureCode: 'SCHEMA_INVALID' };
        const adaptMode = checkExecutionMode(designPlan); if (adaptMode) return adaptMode;
        const buildPlan = readBuildPlan(context.inputFile, designPlan);
        const mapped = buildPlan.mapping.map(entry => ({ taskId: entry.taskId, pattern: entry.pageKind }));
        const unmapped = designPlan.brief.tasks.filter(task => !buildPlan.mapping.some(entry => entry.taskId === task.taskId));
        return {
          data: {
            packId,
            executionMode: designPlan.executionMode,
            mapping: mapped,
            coverage: { matched: mapped.map(entry => entry.taskId), gaps: unmapped.map(entry => entry.taskId) },
            hardConstraints,
          },
        };
      }
      case 'generate': {
        const generateMode = checkExecutionMode(designPlan); if (generateMode) return generateMode;
        const buildPlan = readBuildPlan(context.inputFile, designPlan);
        const out = workDirectory(context);
        const project = path.join(out, 'project');
        const delivery = path.join(out, 'delivery');
        fs.mkdirSync(project, { recursive: true });
        const planFile = path.join(out, 'legacy-plan.json');
        const executionPlan = structuredClone(buildPlan.legacyPlan);
        const materialName = String(buildPlan.legacyPlan.requirement ?? 'requirements.md');
        const materialTarget = path.join(out, path.basename(materialName));
        if (!buildPlan.requirementSource) {
          return { fail: true, message: 'product-build-plan 未登记需求材料来源，无法为 legacy 构建器准备输入', failureCode: 'SOURCE_UNVERIFIED' };
        }
        if (!fs.existsSync(buildPlan.requirementSource.file)) {
          return { fail: true, message: `需求材料不存在：${buildPlan.requirementSource.file}`, failureCode: 'SOURCE_UNVERIFIED' };
        }
        if (sha256File(buildPlan.requirementSource.file) !== buildPlan.requirementSource.sha256) {
          return { fail: true, message: '需求材料与规划时登记的摘要不一致，拒绝用改动过的材料构建', failureCode: 'SOURCE_UNVERIFIED' };
        }
        fs.copyFileSync(buildPlan.requirementSource.file, materialTarget);
        fs.copyFileSync(buildPlan.requirementSource.file, path.join(project, path.basename(materialName)));
        const diagram = executionPlan.businessFlowDiagram;
        if (diagram?.choice === 'generate') {
          for (const key of ['xmlFile', 'metadataFile']) {
            const relative = diagram[key];
            if (!relative) continue;
            const source = buildPlan.diagramSources?.[key];
            if (!source || source.relative !== relative || !path.isAbsolute(source.file) || !/^[a-f0-9]{64}$/.test(source.sha256)) return { fail: true, message: `流程图 ${key} 未绑定规划资源`, failureCode: 'SOURCE_UNVERIFIED' };
            const staged = path.join('.diagram-inputs', key === 'xmlFile' ? 'source.drawio' : 'bindings.json');
            const target = path.join(out, staged);
            let root, real;
            try { root = fs.realpathSync(source.root); real = fs.realpathSync(path.resolve(root, relative)); }
            catch { return { fail: true, message: `流程图 ${key} 资源不可读取`, failureCode: 'SOURCE_UNVERIFIED' }; }
            if (real !== source.file || !fs.statSync(real).isFile() || sha256File(real) !== source.sha256) return { fail: true, message: `流程图 ${key} 越界或已变更`, failureCode: 'SOURCE_UNVERIFIED' };
            fs.mkdirSync(path.dirname(target), { recursive: true });
            const realOut = fs.realpathSync(out), realParent = fs.realpathSync(path.dirname(target));
            if (realParent !== realOut && !realParent.startsWith(realOut + path.sep)) return { fail: true, message: `流程图 ${key} 输出目录越界`, failureCode: 'SOURCE_UNVERIFIED' };
            if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) return { fail: true, message: `流程图 ${key} 输出为符号链接`, failureCode: 'SOURCE_UNVERIFIED' };
            fs.copyFileSync(real, target);
            diagram[key] = staged;
          }
        }
        fs.writeFileSync(planFile, JSON.stringify(executionPlan, null, 2) + '\n');
        const recommendation = run([process.execPath, familyFile('scripts/requirement-plan.mjs'), 'recommend', '--requirement', materialTarget, '--terminal', pack.terminal, '--memory', project]);
        if (recommendation.kind !== 'exit' || recommendation.exitCode !== 0) return { fail: true, message: `需求推荐未完成：${recommendation.stderr || recommendation.stdout || recommendation.exitCode}`, failureCode: 'RECOMMEND_FAILED' };
        const outcome = run([process.execPath, familyFile('scripts/produce.mjs'), '--plan', planFile, '--project', project, '--out', delivery]);
        // Every path this Pack cites in evidence has to exist: a reference to a log that was never
        // written is how an audit trail quietly stops being one.
        const produceLogs = { stdout: path.join(out, 'produce.stdout.log'), stderr: path.join(out, 'produce.stderr.log') };
        fs.writeFileSync(produceLogs.stdout, outcome.stdout ?? '');
        fs.writeFileSync(produceLogs.stderr, outcome.stderr ?? '');
        let bound = null;
        let bindingError = null;
        try { bound = bindLegacyReceipt({ projectDir: project, stdoutText: outcome.stdout, deliveryDir: delivery }); }
        catch (error) { bindingError = String(error.message ?? error); }
        const parsed = bound?.receipt ?? null;
        const receipt = bound?.receiptPath ?? null;
        const files = fs.existsSync(delivery) ? fileDigests(delivery) : [];
        // An unbound receipt is a failure even when the native build exited 0: without this binding the
        // reported PASS could belong to another run.
        const status = outcome.kind === 'exit' && outcome.exitCode === 0 && parsed?.status === 'PASS' && bound ? 'PASS' : 'FAIL';
        const generatePayload = {
            delivery,
            project,
            planFile,
            // Which direction these bytes were built for, stated by the answer rather than inferred by the
            // caller: an explore delivery has to be readable as an explore in the evidence too.
            executionMode: designPlan.executionMode,
            ...(designPlan.executionMode === 'explore' ? { productionRelease: 'NOT_GRANTED' } : {}),
            exitCode: outcome.exitCode,
            exitKind: outcome.kind,
            durationMs: outcome.durationMs,
            receipt,
            receiptBinding: bound ? { bound: true, ...bound.bindings } : { bound: false, error: bindingError },
            material: { file: materialTarget, sha256: buildPlan.requirementSource?.sha256 ?? null },
            receiptStatus: parsed?.status ?? null,
            // 审计档位与来历由回执决定并原样上报：旧计划按未审计出包时，能力应答里就写着 UNAUDITED／
            // LEGACY_UNREGISTERED，调用方不必猜这次到底经没经过需求登记。
            coverageAudit: parsed?.coverageAudit ?? null,
            coverageAuditOrigin: parsed?.coverageAuditOrigin ?? null,
            quoteAudit: parsed?.retention?.quoteAudit ?? null,
            fileCount: files.length,
            totalBytes: files.reduce((sum, entry) => sum + entry.bytes, 0),
            manifestSha256: files.find(entry => entry.path === 'delivery-manifest.json')?.sha256 ?? null,
            gates: {
              adapter: {
                status,
                ...(status === 'PASS' ? {} : { reason: bindingError ?? `legacy 构建退出码 ${outcome.exitCode}/${outcome.kind}，详见 produce.stderr.log` }),
                scope: `legacy 构建与随包静态资源校验（produce + ${verifierLabels.static}）的进程结论；不含浏览器行为与视觉还原`,
                verifier: `packages/bip-support/scripts/produce.mjs via packs/${packId}`,
                checkedAt: outcome.startedAt,
                evidenceRefs: [receipt, produceLogs.stdout, produceLogs.stderr].filter(file => file && fs.existsSync(file)).map(file => ({ path: file, sha256: sha256File(file) })),
              },
            },
        };
        const generateEvidence = files.filter(entry => entry.path === 'delivery-manifest.json').map(entry => ({ path: path.join(delivery, entry.path), sha256: entry.sha256 }));
        const generateWarnings = parsed?.warnings ? [{ code: 'RECEIPT_WARNINGS', message: JSON.stringify(parsed.warnings) }] : [];
        if (status !== 'PASS') {
          // 交付没出来时，能力必须回答 FAIL：把 FAIL 只写在 data.gates 里、信封照旧 OK，
          // 上游就会把一次失败的构建读成「generate 通过」，再让 validate/preview 去追一个不存在的目录。
          const codeByKind = { timeout: 'LEGACY_BUILD_TIMEOUT', signal: 'LEGACY_BUILD_SIGNALLED', 'spawn-error': 'LEGACY_BUILD_SPAWN_FAILED' };
          return {
            fail: true,
            failureCode: bound && outcome.kind === 'exit' && outcome.exitCode === 0 ? 'LEGACY_RECEIPT_UNBOUND' : (codeByKind[outcome.kind] ?? 'LEGACY_BUILD_FAILED'),
            message: `legacy 构建子进程未成功：退出码 ${outcome.exitCode}/${outcome.kind}${childReason(outcome.stderr || outcome.stdout)}；回执绑定${bound ? 'ok' : `失败：${bindingError}`}；详见 ${produceLogs.stderr}`,
            data: generatePayload,
            evidence: generateEvidence,
            warnings: generateWarnings,
          };
        }
        return {
          data: generatePayload,
          evidence: generateEvidence,
          warnings: generateWarnings,
        };
      }
      case 'validate': {
        const delivery = context.delivery;
        if (!delivery) return { fail: true, message: 'validate 需要 context.delivery', failureCode: 'SCHEMA_INVALID' };
        if (!fs.existsSync(delivery)) return { fail: true, message: `交付目录不存在：${delivery}`, failureCode: 'SCHEMA_INVALID' };
        // The contract that judges this delivery is the one shipped inside this Pack, not a copy kept in
        // the shared mount: two copies of a contract is how one of them stops being enforced.
        // bash 的 here-document 临时文件跟着"进程 cwd 是否可写"落盘（本批实测），所以这一跳显式用交付所在的那层写根；
        // run() 的通用默认 cwd（仓库根）不动——那是全链共用入口，改默认值会把所有调用点的语义一起改掉。
        const outcome = run(['bash', path.join(packDir, 'runtime', verifierLabels.script), delivery], { cwd: path.dirname(delivery) });
        const checks = (outcome.stdout || '').split('\n').filter(line => /✅|❌|\[PASS\]|\[FAIL\]/.test(line)).map(line => line.trim());
        const logFile = path.join(path.dirname(delivery), `${packId}-validate.log`);
        fs.writeFileSync(logFile, `${outcome.stdout}\n${outcome.stderr}\n`);
        const status = outcome.kind === 'exit' && outcome.exitCode === 0 ? 'PASS' : 'FAIL';
        // validate 判不过时能力必须回答 FAIL：把 FAIL 只写在 data.gates 里、信封照旧 OK，
        // 上游的「能力链跑通」就是把一次没通过的静态校验读成通过。
        const validateFailed = () => {
          const payload = { delivery, exitCode: outcome.exitCode, exitKind: outcome.kind, checks, browser, gates };
          return {
            fail: true,
            failureCode: outcome.kind === 'exit' ? 'PRODUCT_GATE_FAILED' : `PRODUCT_GATE_${String(outcome.kind).toUpperCase().replace(/[^A-Z_]/g, '_')}`,
            message: `交付静态校验未通过：${verifierLabels.script} 退出码 ${outcome.exitCode}/${outcome.kind}${childReason(outcome.stderr || outcome.stdout)}；详见 ${logFile}`,
            data: payload,
            evidence: gates.product.evidenceRefs ?? [],
            warnings: browser?.warnings ?? [],
          };
        };
        const gates = {
          product: {
            status,
            ...(status === 'PASS' ? {} : { reason: `legacy ${verifierLabels.script} 退出码 ${outcome.exitCode}/${outcome.kind}，详见 ${logFile}` }),
            scope: `交付目录静态结构与资源校验（legacy ${verifierLabels.script}），不覆盖浏览器交互、视觉还原与设计质量`,
            verifier: `packs/${packId}/runtime/${verifierLabels.script}`,
            checkedAt: outcome.startedAt,
            evidenceRefs: [{ path: logFile, sha256: sha256File(logFile) }],
          },
        };
        // The runtime gate exists only when a browser actually ran. Requesting it is explicit; without
        // it Core keeps reporting NOT_RUN rather than treating a static pass as a visual one.
        let browser = null;
        if (context.browserProfile) {
          const ran = browserAcceptance({ request, context, delivery, profile: context.browserProfile, extraEvidenceRefs: [{ path: logFile, sha256: sha256File(logFile) }] });
          if (ran.fail) return ran;
          browser = ran.browser;
          gates.runtime = ran.runtimeGate;
        }
        if (status !== 'PASS') return validateFailed();
        return {
          data: { delivery, exitCode: outcome.exitCode, exitKind: outcome.kind, checks, browser, gates },
          warnings: browser?.warnings ?? [],
        };
      }
      case 'preview': {
        const delivery = context.delivery;
        if (!delivery || !fs.existsSync(path.join(delivery, 'index.html'))) return { fail: true, message: `预览需要已生成的交付目录：${delivery ?? '（未提供）'}`, failureCode: 'SCHEMA_INVALID' };
        // 预览以前只回一句"入口在这儿"（browserDriven:false ＋ PREVIEW_STATIC_ONLY），
        // 于是 exit 0 读起来像"界面能跑"——而这一层从来没打开过浏览器。现在 preview 真开浏览器，
        // 并且用的是 validate 那一条同一个实现、同一套绑定判据（报告属于本次调用、摘要对得上）。
        const ran = browserAcceptance({ request, context, delivery, profile: context.browserProfile ?? 'smoke', extraEvidenceRefs: [] });
        if (ran.fail) return ran;
        const entry = path.join(delivery, 'index.html');
        return {
          data: {
            entry,
            profile: ran.browser.profile,
            // `browserDriven` 说的是"这一次真有一个浏览器跑完并交了报告"，由绑定结果决定，不由这条分支自己声明；
            // 断言结论另看 gates.runtime.status——跑了但没通过，两个字段各说各的事。
            browserDriven: ran.browser.bound,
            browser: ran.browser,
            runtimeEntry: { entryBytes: fs.statSync(entry).size, pagesOpened: ran.runtimeGate.pagesOpened ?? null },
            gates: { runtime: ran.runtimeGate },
          },
          warnings: ran.browser.warnings,
        };
      }
      default:
        return { unsupported: true, message: `${packId} 未实现 ${capability}` };
    }
  }

  // A refusal the Pack already named keeps its failure code; everything else stays PROCESS_FAILED, so a
  // builder crashing and an input that violates the contract remain distinguishable in the envelope Core
  // reports rather than collapsing into one "the process failed" verdict.
  return async function handler(capability, request) {
    try { return await dispatch(capability, request); }
    catch (error) { return { fail: true, message: String(error?.message ?? error), failureCode: error?.failureCode ?? 'PROCESS_FAILED' }; }
  };
}

export const capabilityNames = () => [...CAPABILITIES];
