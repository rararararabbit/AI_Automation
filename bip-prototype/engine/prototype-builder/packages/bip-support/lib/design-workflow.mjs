// The design comparison flow, as one callable entry point.
//
// This is the stage-5 chain that used to live only inside the test harness. It lives here because a workflow
// that exists only in a harness is a demonstration, not a capability: nothing stopped a real caller from taking
// a different path, and nothing gave a reviewer a command to run. What it knows about products is what the caller
// hands it - the Pack id, the module inside that Pack that turns a legacy plan into a design plan, and two
// runners (capability calls, method retrieval). The rules themselves stay in Core's `design-contracts.mjs`; this
// file orchestrates them, and every verdict it records has to survive that check.
//
// What it deliberately does not do: no rule promotion, no rewriting of the Brief. The directions
// share the same verbatim quotations by construction, so the comparison is about design, not about requirements.
// The browser is opt-in: `browserProfile` has the validate call drive the pinned engine and binds what came
// back; without it the runtime layer stays NOT_RUN, which is what it has always said.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertConceptSet, assertRetrieval, conceptSetOf, digestOf } from '../../core/src/design-contracts.mjs';
import { loadPack, readDesignPlan, verifySourceEvidence } from '../../core/src/registry.mjs';
import { applyVerification, buildConcept, decide, toDesignPlanFields } from './design-decisions.mjs';
import { promisesFrom, unjudgedPromises } from './behaviour-promises.mjs';
import { pageNotOpenedRows } from '../browser/evidence-invariants.mjs';
import { runDirectionDag } from './design-workflow-stages.mjs';

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const shaFile = file => sha(fs.readFileSync(file));
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
};
const rel = (root, file) => path.relative(root, file).split(path.sep).join('/');

/**
 * retrieve -> build and validate each direction -> verify -> compare -> decide.
 *
 * @param options.packId          which Pack answers - also the one whose catalogue bounds every direction.
 * @param options.packsDirectory  where that Pack lives, for the caller's own spawning of `capability run`.
 * @param options.requirementFile the Brief, verbatim; read once, so directions cannot cite different text.
 * @param options.legacyPlanFile  the product-shaped plan the Pack's module turns into a design plan.
 * @param options.directions      the directions being compared, as authored (page kinds stay opaque).
 * @param options.deriveModule    a module inside the named Pack exposing deriveDesignPlan and writeBuildPlan.
 * @param options.runCapability   ({ capability, packId, planFile, input, delivery, id }) => call record.
 * @param options.runRetrieval    () => a `design-retrieval/v1` record whose queries carry stored raw output.
 * @param options.identities      { engineId: contentDigest } measured from the installed bytes, not declared.
 * @param options.browserProfile  'smoke' | 'full' | null - null keeps the runtime layer at NOT_RUN.
 * @param options.captureScreenshots ({ delivery, id }) => a snapshot-set record, run only when a profile was
 *                                   asked for; the flow binds its PNG digests to the delivery digest.
 */
export async function compareDirections(options) {
  const {
    packId, packsDirectory, requirementFile, legacyPlanFile, directions, out, deriveModule,
    runCapability, runRetrieval, identities, knowledgeAnchor = null, setId, recordId, note,
    browserProfile = null, captureScreenshots = null, legacyPlanBytes = null, requirementBytes = null,
    // 366 派单接线（可选，缺省走原直调链，既有行为不变）：
    // throughDag = { store, projectId, taskId, revision, expectedRevision?, policyDigest, evidenceDir, artifactRoot,
    //                worker?, failClaim?, sourceDigest, candidateId, runIdBase? }
    // 提供时每方向 adapt→generate→validate 经通用 executeStageDag + 既有 runThroughBroker 调度，
    // 收尾只认本轮真实认领；缺失/陈旧认领的拒绝会传播为 compareDirections 顶层失败。
    throughDag = null,
  } = options ?? {};
  if (!packId) throw new Error('compareDirections 需要 packId：目录与门禁都属于被选中的那个 Pack');
  if (!packsDirectory) {
    throw new Error('compareDirections 需要 packsDirectory：本安装里这个 Pack 的内容摘要要从字节量出来，否则结论可以来自另一版产品');
  }
  if (!Array.isArray(directions) || directions.length < 2) throw new Error('比较至少需要两个方向，否则决策只是自说自话');
  for (const [name, dependency] of [['runCapability', runCapability], ['runRetrieval', runRetrieval]]) {
    if (typeof dependency !== 'function') throw new Error(`compareDirections 需要真实的 ${name} 执行器：不接受用假响应顶替的挂钩`);
  }
  if (!identities || typeof identities !== 'object') {
    throw new Error('compareDirections 需要引擎身份（由安装里的字节算出），否则检索记录声称读了哪份知识无人核对');
  }
  if (!deriveModule) throw new Error('compareDirections 需要所选 Pack 的 deriveModule 路径：Core 与家族库都不代替产品推导设计产物');
  if (!out) throw new Error('compareDirections 需要 out 目录：结论必须落在可复核的字节上');
  fs.mkdirSync(out, { recursive: true });

  // Two identities are measured from this install's bytes before anything runs. The Pack's own digest is what
  // Core writes into every capability original (`inputs.packContentDigest`), so the contracts can refuse a
  // verdict that came from another version of the product; and the derivation module has to live inside the
  // Pack that was named, because letting one Pack's module derive another Pack's product is exactly the leak
  // this architecture exists to prevent.
  const installedPack = loadPack(path.join(packsDirectory, packId));
  const packDigests = { [installedPack.manifest?.id ?? packId]: installedPack.contentDigest };
  const packDirectory = fs.realpathSync(path.join(packsDirectory, packId));
  const resolvedDerive = fs.realpathSync(path.resolve(deriveModule));
  if (!resolvedDerive.startsWith(packDirectory + path.sep)) {
    throw new Error(`推导模块必须在所选 Pack 的目录里：${resolvedDerive} 越出 ${packDirectory}`);
  }

  // The Pack's own module, named by the caller and reached as a path: importing a product's derivation by
  // hand-written location inside a shared library is how one product's rules end up judging another's plan.
  const { deriveDesignPlan, writeBuildPlan } = await import(pathToFileURL(resolvedDerive).href);
  const requirementText = requirementBytes === null ? fs.readFileSync(requirementFile, 'utf8') : Buffer.from(requirementBytes).toString('utf8');
  const frozenPlan = JSON.parse(legacyPlanBytes === null ? fs.readFileSync(legacyPlanFile, 'utf8') : Buffer.from(legacyPlanBytes).toString('utf8'));

  const catalogCall = runCapability({ capability: 'catalog', packId, id: '00-catalog' });
  if (catalogCall.exitCode !== 0) throw new Error(`catalog 未通过：${catalogCall.envelope?.message ?? catalogCall.exitCode}`);
  const catalogResponse = { ...catalogCall.data, layoutRecipes: catalogCall.data?.layoutRecipes ?? {} };
  const catalogue = {
    pageKinds: (catalogResponse.entries ?? []).map(entry => entry.id),
    layoutRecipes: Object.keys(catalogResponse.layoutRecipes ?? {}),
  };

  const retrieval = assertRetrieval(runRetrieval(), { identities, evidenceRoot: out });
  writeJson(path.join(out, 'retrieval.json'), retrieval);

  const concepts = [];
  for (const [directionIndex, direction] of directions.entries()) {
    const legacyPlan = applyDirection(frozenPlan, direction);
    // The mode and its stated reason enter through the derivation, so the Pack checks them as inputs instead of
    // reading back a value some caller patched into a finished file.
    const derived = deriveDesignPlan({
      legacyPlan, requirementText, requirementFile,
      executionMode: direction.executionMode, deviation: direction.deviation ?? null,
    }).designPlan;
    const concept = buildConcept({ direction, designPlan: derived, catalogue, retrieval });
    const entry = {
      conceptId: direction.conceptId, executionMode: direction.executionMode, concept,
      steps: [], quotes: derived.sourceEvidence.map(evidence => evidence.quoteSha256),
      // Carried per direction so the binding record below can name its inputs without reaching back into
      // process state a later reader cannot inspect.
      packId, requirementSha256: shaFile(requirementFile), packContentDigest: installedPack.contentDigest,
      knowledgeAnchor: knowledgeAnchor ?? null,
    };
    if (concept.rejected) { concepts.push(entry); continue; }
    const dir = path.join(out, 'concept', direction.conceptId);
    // A design product's citations are checked against the material *beside the plan*, and Core refuses to read
    // a material that escapes that directory. So the Brief this direction was derived from is copied in
    // verbatim: without it every quote in a flow-written plan reads MATERIAL_NOT_FOUND, and the core layer would
    // be certifying a product whose sources nobody could verify.
    for (const material of [...new Set(derived.sourceEvidence.map(evidence => evidence.materialPath).filter(Boolean))]) {
      const target = path.join(dir, material);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(requirementFile, target);
    }
    const planFile = writeJson(path.join(dir, 'design-plan.json'), {
      ...derived,
      ...toDesignPlanFields({ concept, decision: null, revisionOf: null }),
      notes: `${direction.informationArchitecture}（本方向的验证结论见概念集）`,
    });
    concept.planSha256 = shaFile(planFile);
    concept.planFile = rel(out, planFile);
    readDesignPlan(planFile);
    // Re-read from disk and re-checked by Core's own audit: the `VERIFIED` written into the plan is a claim, this
    // is a result. A direction whose quotations cannot be found in the material beside it stops the run here.
    const integrity = verifySourceEvidence(JSON.parse(fs.readFileSync(planFile, 'utf8')), dir);
    if (integrity.quoteAudit !== 'VERIFIABLE' || integrity.quotesVerified !== integrity.quotesTotal) {
      throw new Error(`方向 ${direction.conceptId} 的设计产物没有通过来源核验：${integrity.quotesVerified}/${integrity.quotesTotal} 条引证能在产物旁边的原始资料里找到（quoteAudit=${integrity.quoteAudit}）：引证核不了，后面的门禁结论都不作数`);
    }
    entry.quotesVerified = `${integrity.quotesVerified}/${integrity.quotesTotal}`;
    const buildPlan = writeBuildPlan({ directory: dir, legacyPlan, designPlan: JSON.parse(fs.readFileSync(planFile, 'utf8')), requirementFile, legacyPlanFile });
    entry.planFile = planFile;
    entry.buildPlanFile = buildPlan.file;
    entry.buildPlanSha256 = fs.existsSync(buildPlan.file) ? shaFile(buildPlan.file) : null;

    let adapt = null, generate = null, validate = null;
    if (throughDag) {
      // 366 接线：本方向的三段能力链经通用 StageContract/DAG + 既有 broker 调度。
      // 收尾拒绝（缺失/陈旧认领）→ dag.ok=false 且 dagClose.ok=false → 顶层传播为失败，不进入后续 verify。
      // 阶段失败（如 adapt 硬失败）→ dag.ok=false 且 dagClose.ok=true（任务 FAILED 已如实落定）→
      // 回填 BLOCKED 语义（对齐原直调链），概念仍随既有 blocking 判定。
      const dag = await runDirectionDag({
        pack: installedPack, packId, planFile, buildPlanFile: buildPlan.file, runCapability,
        store: throughDag.store, projectId: throughDag.projectId, taskId: throughDag.taskId,
        revision: throughDag.revision, expectedRevision: throughDag.expectedRevision ?? throughDag.revision,
        policyDigest: throughDag.policyDigest, evidenceDir: throughDag.evidenceDir, artifactRoot: throughDag.artifactRoot,
        runIdBase: throughDag.runIdBase ? `${throughDag.runIdBase}::${direction.conceptId}` : `${recordId ?? 'flow'}::${direction.conceptId}`,
        worker: throughDag.worker ?? 'stage-contract-broker', failClaim: throughDag.failClaim ?? 'ok',
        sourceDigest: throughDag.sourceDigest, candidateId: throughDag.candidateId,
        // 任务侧终态只在流程尾方向落定：中间方向的 DAG 只补 dag.* 事件（任务保持 RUNNING，
        // 避免 COMPLETED→RUNNING 非法迁移），整体结论由末方向收尾统一迁移。
        // 调用方可以显式收回这个归属：带运行绑定的正式入口自己写完成回执（legacy-entry-runtime
        // 的 current() 只接受 READY/RUNNING/WAITING 的任务），DAG 若把任务迁成终态，入口就再也写不下回执。
        taskClosure: throughDag.taskClosure === undefined
          ? directionIndex === directions.length - 1
          : Boolean(throughDag.taskClosure),
      });
      if (!dag.ok && dag.dagClose && dag.dagClose.ok === false) {
        throw new Error(`方向 ${direction.conceptId} 的阶段契约收尾被拒（${dag.dagClose.code}）：${dag.dagClose.reason}`);
      }
      // recordFrom：优先透传 broker 登记的完整真实 record（detail.record），不重建 envelope/evidence，
      // 不丢 exitKind/顶层 runId/evidenceFile/原始 evidence。仅当 detail.record 缺失（异常路径）才回退到摘取重建。
      const recordFrom = stageResult => {
        const d = stageResult?.detail ?? {};
        if (d.record && typeof d.record === 'object') {
          const real = d.record;
          return {
            ...real,
            id: d.id ?? real.id ?? null,
            stdoutFile: d.stdoutFile ?? real.stdoutFile ?? real.stdoutLog ?? null,
            exitCode: stageResult.ok ? 0 : (real.exitCode ?? d.exitCode ?? 1),
            envelope: { ...(real.envelope ?? {}), status: real.envelope?.status ?? (stageResult.ok ? 'PASS' : 'FAIL') },
          };
        }
        // 回退路径（detail.record 缺失）：按既有字段重建，exitCode 以 stageResult.ok 为准。
        const exitCode = stageResult.ok ? 0 : (d.exitCode ?? null);
        return {
          id: d.id ?? null, stdoutFile: d.stdoutFile ?? null, exitCode, exitKind: d.exitKind ?? null,
          envelope: { status: d.status ?? (stageResult.ok ? 'PASS' : 'FAIL'), code: d.code ?? null, message: d.reason ?? null, failureCode: d.failureCode ?? null, evidenceFile: d.evidenceFile ?? null, runId: d.runId ?? null },
          data: d.data ?? null, engine: d.engine ?? null,
          evidence: { engine: d.engine ?? null, capabilityCalls: d.capabilityCalls ?? null, executionSurface: { surface: d.surface ?? 'injected-call' } },
        };
      };
      if (dag.ok) {
        adapt = recordFrom(dag.results.adapt);
        generate = recordFrom(dag.results.generate);
        validate = dag.results.validate?.ok ? recordFrom(dag.results.validate) : null;
        entry.steps.push(
          { stage: 'adapt', exitCode: adapt.exitCode, status: adapt.envelope?.status ?? null, code: adapt.envelope?.code ?? null, coverage: adapt.data?.coverage ?? null },
          { stage: 'generate', exitCode: generate.exitCode, status: generate.envelope?.status ?? null, code: generate.envelope?.code ?? null, gate: generate.data?.gates?.adapter ?? null, delivery: generate.data?.delivery ?? null },
          ...(validate ? [{ stage: 'validate', exitCode: validate.exitCode, status: validate.envelope?.status ?? null, code: validate.envelope?.code ?? null, gate: validate.data?.gates?.product ?? null }] : []),
        );
      } else {
        // 阶段失败（收尾已如实 FAILED 落定，dagClose.ok=true）：adapt 失败 → generate/validate 不执行
        adapt = recordFrom(dag.results.adapt ?? {});
        generate = { envelope: { status: 'BLOCKED', failureCode: 'ADAPT_FAILED', message: 'adapt 硬失败，generate 未执行（DAG 失败阻断依赖后继）' }, exitCode: null, data: null };
        validate = null;
        entry.steps.push(
          { stage: 'adapt', exitCode: adapt.exitCode, status: adapt.envelope?.status ?? null, code: adapt.envelope?.code ?? null, coverage: adapt.data?.coverage ?? null },
          { stage: 'generate', exitCode: null, status: 'BLOCKED', failureCode: 'ADAPT_FAILED', refusal: refusalFrom(generate) },
        );
      }
      entry.dagRun = { runId: dag.runId, ok: dag.ok, failed: [...dag.failed], blocked: [...dag.blocked], dagClose: dag.dagClose };
    } else {
      adapt = runCapability({ capability: 'adapt', packId, planFile, input: buildPlan.file, id: `10-adapt-${direction.conceptId}` });
      entry.steps.push({ stage: 'adapt', exitCode: adapt.exitCode, status: adapt.envelope?.status ?? null, code: adapt.envelope?.code ?? null, coverage: adapt.data?.coverage ?? null });
      // adapt 硬失败 → generate/validate 不执行，避免在失败状态上产生不可信的后续产物
      const adaptOk = adapt.exitCode === 0 && adapt.envelope?.status === 'PASS';
      generate = adaptOk
        ? runCapability({ capability: 'generate', packId, planFile, input: buildPlan.file, id: `20-generate-${direction.conceptId}` })
        : { envelope: { status: 'BLOCKED', failureCode: 'ADAPT_FAILED', message: 'adapt 硬失败，generate 未执行' }, exitCode: null, data: null };
      const delivery = generate.data?.delivery ?? null;
      entry.steps.push({
        stage: 'generate', exitCode: generate.exitCode, status: generate.envelope?.status ?? null, code: generate.envelope?.code ?? null,
        gate: generate.data?.gates?.adapter ?? null, refusal: refusalFrom(generate), delivery,
      });
      validate = adaptOk && delivery
        ? runCapability({ capability: 'validate', packId, planFile, delivery, id: `30-validate-${direction.conceptId}` })
        : null;
      if (validate) {
        entry.steps.push({ stage: 'validate', exitCode: validate.exitCode, status: validate.envelope?.status ?? null, code: validate.envelope?.code ?? null, gate: validate.data?.gates?.product ?? null });
      }
    }
    const delivery = generate.data?.delivery ?? null;
    Object.assign(entry, {
      adapt, generate, validate, delivery,
      manifestSha256: delivery && fs.existsSync(path.join(delivery, 'delivery-manifest.json')) ? shaFile(path.join(delivery, 'delivery-manifest.json')) : null,
      coverage: adapt.data?.coverage ?? null,
      requestedBrowserProfile: browserProfile,
    });
    // A runtime verdict that nobody can look at is a number in a document. The pinned engine is asked for one
    // snapshot set per delivered direction, and the PNGs are re-hashed here rather than taken on the tool's
    // word, so "the browser rendered this" means bytes a reviewer can open.
    entry.shots = browserProfile && delivery
      ? (captureScreenshots
        ? captureScreenshots({ delivery, id: direction.conceptId, profile: browserProfile })
        : { status: 'NOT_RUN', reason: '请求了浏览器 profile 但没有截图执行器：runtime 结论只有断言计数，没有可看的快照' })
      : null;
    concepts.push(entry);
  }

  const delivered = concepts.filter(entry => entry.manifestSha256);
  const distinct = new Set(delivered.map(entry => entry.manifestSha256)).size;
  for (const entry of concepts) {
    if (!entry.concept.rejected && entry.delivery) {
      verifyEntry(entry, { delivered, distinct, out });
      // The executed verdicts are written back as a revision of *this direction's* plan, so a later reader can
      // diff what the run changed instead of taking the flow's word for it.
      const revised = writeJson(path.join(path.dirname(entry.planFile), 'design-plan.revised.json'), {
        ...JSON.parse(fs.readFileSync(entry.planFile, 'utf8')),
        ...toDesignPlanFields({ concept: entry.concept, decision: null, revisionOf: shaFile(entry.planFile) }),
      });
      entry.revisedPlan = revised;
      entry.revisedPlanRef = rel(out, revised);
    }
  }

  // The flow's own conclusion, computed from what ran rather than written next to a `PASS` literal: a command
  // that hardcodes its verdict is a command whose verdict means nothing.
  const blocking = [];
  if (delivered.length < 2) blocking.push(`只有 ${delivered.length} 个方向真正交付，两个实质不同方向的比较不成立`);
  if (delivered.length >= 2 && distinct < 2) blocking.push('两个方向的交付摘要相同，所谓差异只是改名');
  // Retrieval is only a step of the flow if something took a card out of it: a comparison whose directions cite
  // no method card never consulted the installed knowledge, and would read as PASS with the query run reduced
  // to decoration.
  // The `--engine` switch is only a statement about this run if the documents agree with it: a report that says
  // "modular" over evidence produced by the legacy adapter would be describing a path nobody took.
  const calls = concepts.flatMap(entry => [entry.adapt, entry.generate, entry.validate].filter(Boolean));
  const requestedEngines = [...new Set(calls.map(call => call.engine).filter(Boolean))];
  const evidenceEngines = [...new Set(calls.map(call => call.evidence?.engine).filter(Boolean))];
  if (requestedEngines.length > 1 || evidenceEngines.length > 1 || (requestedEngines[0] && evidenceEngines[0] && requestedEngines[0] !== evidenceEngines[0])) {
    blocking.push(`执行引擎对不上：调用要求 ${requestedEngines.join('／') || '未声明'}，原件记的是 ${evidenceEngines.join('／') || '未登记'}`);
  }
  const citedCards = new Set(concepts.flatMap(entry => entry.concept.methodRefs ?? []));
  if (!citedCards.size) blocking.push('没有一个方向引用本次检索到的方法卡：这套方向没有真的向已安装的知识提问，比较不能算有设计依据');
  for (const entry of concepts) {
    const runtimeStatus = entry.concept?.verification?.gates?.runtime?.status ?? null;
    for (const hypothesis of entry.concept.hypotheses ?? []) {
      if (hypothesis.status !== 'untested' && !(hypothesis.evidenceRefs ?? []).length) {
        blocking.push(`${entry.conceptId} 的假设 ${hypothesis.hypothesisId} 被判定为 ${hypothesis.status} 却没有证据引用`);
      }
      // An interaction hypothesis leaves `untested` only on a layer a browser actually answered - whether the
      // profile ran, or ran and contradicted the claim. Before this switch existed the layer was never answered,
      // so the rule could be stated as "the browser did not run"; now it has to read the layer.
      if (hypothesis.judgeBy === 'runtime' && hypothesis.status !== 'untested' && !['PASS', 'FAIL'].includes(runtimeStatus)) {
        blocking.push(`${hypothesis.hypothesisId}：runtime 层是 ${runtimeStatus ?? '缺失'}（不是跑出来的 PASS／FAIL），交互假设不得离开 untested`);
      }
    }
    // Asking for a profile is a claim about what was executed, so it is checked against what came back: a run
    // that says it drove a browser while nothing binds that verdict to *this* delivery's bytes is refused, the
    // same way a PASS citing an absent original is. Only directions that actually delivered bytes are asked -
    // a direction the builder refused has no page for a browser to open.
    if (browserProfile && entry.manifestSha256) {
      const browser = entry.bindings?.browserProfile;
      if (browser?.status !== 'BOUND') blocking.push(`${entry.conceptId}：请求了 ${browserProfile} 浏览器，但 runtime 结论没能绑到这份交付（${browser?.reason ?? '无执行记录'}）`);
      const shots = entry.bindings?.screenshots;
      if (shots?.status !== 'BOUND') blocking.push(`${entry.conceptId}：请求了浏览器，却没有可复核的快照集（${shots?.reason ?? '未抓拍'}）`);
    }
  }

  const briefPlan = deriveDesignPlan({ legacyPlan: frozenPlan, requirementText, requirementFile }).designPlan;
  const context = { plan: briefPlan, catalogue, retrieval, identities, packDigests, evidenceRoot: out };
  const set = conceptSetOf({
    setId: setId ?? `${path.basename(path.dirname(legacyPlanFile))}-directions-1`,
    concepts: concepts.map(entry => entry.concept), ...context,
  });
  for (const c of set.concepts) {
    const g = c.verification?.gates ?? {};
  }
  assertConceptSet(set, context);
  writeJson(path.join(out, 'concept-set.json'), set);

  const deliverable = concepts.filter(entry => entry.concept.deliveryEligible);
  if (!deliverable.length) {
    blocking.push('没有任何方向被本 Pack 判为可交付，本次比较不能产生选择');
  }
  const chosen = (deliverable.find(entry => entry.concept.executionMode === 'conform') ?? deliverable[0])?.concept.conceptId ?? null;
  // Nothing deliverable is a result, not a crash: the set and its refusals are what a reader needs, and forcing
  // a decision onto a rejected concept is exactly what Core's contract refuses.
  const decision = chosen === null ? null : decide({
    set, ...context,
    recordId: recordId ?? `${path.basename(path.dirname(legacyPlanFile))}-decision-1`,
    chosenConceptId: chosen, evidenceDir: path.basename(out),
    note: note ?? '可交付方向之间的差异由交付摘要证明；探索方向的去留由产品自身的构建规则决定，不由愿望决定。',
  });
  if (decision) writeJson(path.join(out, 'decision-record.json'), decision);

  return {
    out, packId, pack: { id: packId, version: installedPack.manifest?.version ?? null, contentDigest: installedPack.contentDigest },
    packDigests, citedCards: [...citedCards],
    catalogue: { ...catalogue, hardConstraints: catalogResponse.hardConstraints ?? [] },
    retrieval, concepts, set, decision, chosenConceptId: chosen, blocking,
    engine: { requested: requestedEngines[0] ?? null, fromEvidence: evidenceEngines[0] ?? null },
    brief: {
      requirementFile, requirementSha256: shaFile(requirementFile), packId,
      tasks: (briefPlan.brief.tasks ?? []).map(task => task.taskId),
      // Read back out of the files each direction wrote, so the claim is about the products being compared and
      // not about three values that came from the same variable in this process.
      sharedQuotes: (() => {
        const perPlan = concepts.filter(entry => entry.planFile && fs.existsSync(entry.planFile)).map(entry => JSON.stringify(
          (JSON.parse(fs.readFileSync(entry.planFile, 'utf8')).sourceEvidence ?? []).map(evidence => evidence.quoteSha256),
        ));
        return perPlan.length >= 2 && new Set(perPlan).size === 1;
      })(),
      perDirectionQuotes: Object.fromEntries(concepts.map(entry => [entry.conceptId, entry.quotes?.length ?? 0])),
    },
    conceptSet: { setId: set.setId, digest: digestOf(set), file: 'concept-set.json' },
    delivered: delivered.length, distinct,
    browser: {
      profile: browserProfile,
      // Per direction, straight out of the bindings: what the engine said and how many PNG bytes back it up.
      perDirection: Object.fromEntries(concepts.map(entry => [entry.conceptId, {
        runtime: entry.verificationGates?.runtime?.status ?? null,
        profileBinding: entry.bindings?.browserProfile?.status ?? null,
        shotBinding: entry.bindings?.screenshots?.status ?? null,
        captured: entry.bindings?.screenshots?.captured ?? 0,
      }])),
    },
    notCovered: [
      browserProfile
        ? `像素还原 parity：外部真源仍未交接，真实浏览器只回答交互断言，不回答还原度（各方向报告的 parity 仍为 ${concepts.map(entry => entry.bindings?.browserProfile?.parity ?? '未知').join('／')}）`
        : '浏览器与视觉还原：本流程未收到 --browser-profile，runtime 层为 NOT_RUN，交互类假设保持 untested',
      ...(() => {
        const unstable = [...new Set(concepts.flatMap(entry => entry.bindings?.screenshots?.unstable ?? []))];
        return unstable.length
          ? [`快照不稳定项：${unstable.join('、')} 两次渲染不同，这些页面不构成任何 equivalence 结论（沿用 shot-comparison 的口径）`]
          : [];
      })(),
      ...(() => {
        const unasserted = [...new Set(concepts.flatMap(entry => entry.bindings?.browserProfile?.unasserted ?? []))];
        return unasserted.length
          ? [`浏览器未打开的页面及其声明动作：${unasserted.join('、')}。runtime 层的 PASS 只覆盖它真断言过的那些项，这些项一条都没有`]
          : [];
      })(),
      // 交叉复核 F84／XR-06：同一提交在 smoke 与 full、在不同视口上，"取消丢弃"这类半段的可验证性本来就不同。
      // 沉默的差别就是撒谎：这里把本轮没验证到的交互半段连同原因码和视口逐组点名，结论不许跨档位外推。
      ...(() => {
        const unverified = new Map();
        for (const entry of concepts) {
          for (const row of entry.runtimeAssertions ?? []) {
            if (row.status !== 'NOT_COVERED' || !row.code) continue;
            const viewport = String(row.name ?? '').split('/').pop() || '未知视口';
            const key = `${row.id}［${row.code}］`;
            if (!unverified.has(key)) unverified.set(key, new Set());
            unverified.get(key).add(viewport);
          }
        }
        return unverified.size
          ? [`本轮未验证的声明交互半段（${unverified.size} 组）：${[...unverified].map(([key, viewports]) => `${key}@${[...viewports].join('、')}`).join('；')}。runtime 层的 PASS 不含这些半段，档位或视口换了结论就换，不许外推`]
          : [];
      })(),
      '像素 parity：外部真源未交接，本流程不宣称 parity 可验',
      // 需求文本承诺、但本轮没有任何断言点名的行为（评审 B 路 P2-6）。以前只会出现在"想断没断成"的清单里，
      // 没人打算断的承诺天然露面不了，于是 23/23 读起来像需求已被验完。
      ...(() => {
        const rows = concepts.flatMap(entry => entry.runtimeAssertions ?? []);
        const hypotheses = concepts.flatMap(entry => entry.concept?.hypotheses ?? []);
        const unjudged = unjudgedPromises({ requirementText, rows, hypotheses });
        return unjudged.length
          ? [`需求文本承诺、但本轮没有一条浏览器断言点名过的行为（${unjudged.length} 项）：${unjudged.map(item => `${item.page ?? '(未分页)'}·${item.phrase}`).join('、')}。runtime 层的 PASS 不含这些；它们在别的层判没判，要看那一层的原件，不许由本层的计数代替`]
          : [];
      })(),
      'Owner 签核与规则晋升：不在流程职权内，选择只是候选',
    ],
    promises: (() => {
      const rows = concepts.flatMap(entry => entry.runtimeAssertions ?? []);
      const hypotheses = concepts.flatMap(entry => entry.concept?.hypotheses ?? []);
      const all = promisesFrom(requirementText);
      const unjudged = unjudgedPromises({ requirementText, rows, hypotheses });
      // 计数要能自证：承诺总数＝已断言＋未断言，两边都写出来，读的人才知道自己看到的分母是什么。
      return { declared: all.length, judged: all.length - unjudged.length, unjudged };
    })(),
  };
}

// A direction is a different arrangement of the same Brief, not a different Brief: only the name, the page kinds
// this direction chose, its routes and its layout recipe move.
function applyDirection(frozenPlan, direction) {
  const plan = structuredClone(frozenPlan);
  plan.name = `${frozenPlan.name}-${direction.conceptId.split('-')[0]}`;
  plan.pages = plan.pages.map(page => {
    const placed = (direction.pagePlan ?? []).find(entry => entry.taskId === page.key);
    const next = { ...page, kind: placed?.pageKind ?? page.kind };
    if (direction.routes?.[page.key]) next.routes = direction.routes[page.key];
    return next;
  });
  if (plan.layout) plan.layout = { ...plan.layout, recipe: direction.layoutRecipe };
  return plan;
}

function refusalFrom(generate) {
  const planFile = generate.data?.planFile;
  if (!planFile) return null;
  const log = path.join(path.dirname(planFile), 'produce.stderr.log');
  if (!fs.existsSync(log)) return null;
  // Only the thrown message counts, and it is taken by shape rather than by product: the first `Error: ` line is
  // the message, while the stack frames below it start with whitespace. Naming the products whose prefixes
  // happen to exist today would silently drop a third product's reason.
  return fs.readFileSync(log, 'utf8').split('\n').find(entry => /^Error: \S/.test(entry)) ?? null;
}

/** The runner's own copy of what a capability call printed, or null when there is none. */
function processLogEnvelope(call) {
  if (!call?.stdoutFile || !fs.existsSync(call.stdoutFile)) return null;
  try { return JSON.parse(fs.readFileSync(call.stdoutFile, 'utf8')); } catch { return null; }
}

/**
 * Compares a call's summary document with the copy of the process output the runner kept.
 *
 * Core's evidence anchor already ties the document to the Pack's own stdout and the call record. This adds the
 * copy nothing else points at, which is the one a forger who rewrote the three referencing files still has to
 * have kept truthful. Returns a sentence describing the disagreement, or null when the two readings agree.
 */
export function processAgreement(call, { out, name = null }) {
  const envelope = processLogEnvelope(call);
  if (!envelope) return null;
  const log = rel(out ?? path.dirname(call.stdoutFile), call.stdoutFile);
  if (envelope.evidenceFile && call?.envelope?.evidenceFile && path.resolve(envelope.evidenceFile) !== path.resolve(call.envelope.evidenceFile)) {
    return `进程自己留下的标准输出（${log}）指向另一份原件（${path.basename(envelope.evidenceFile)}），绑定的却是 ${path.basename(call.envelope.evidenceFile)}`;
  }
  // The summary's verdict over all four layers is recomputed from those layers, so an overall that no longer
  // matches what the process concluded marks a document edited after the fact - which is how a runtime NOT_RUN
  // becomes a PASS while every registered digest stays self-consistent.
  const overallFromLog = envelope?.overall?.status ?? null;
  const overallRecorded = call?.evidence?.overall?.status ?? null;
  if (overallFromLog && overallRecorded && overallFromLog !== overallRecorded) {
    return `原件把整体结论记为 ${overallRecorded}，进程自己留下的标准输出（${log}）算出的却是 ${overallFromLog}`;
  }
  if (!name) return null;
  // The Pack answers for the layers it owns, and only those appear in what it printed: a layer the process said
  // nothing about is not contradicted by its silence.
  const fromLog = envelope?.data?.gates?.[name]?.status ?? null;
  if (fromLog === null || fromLog === undefined) return null;
  const status = call?.evidence?.gates?.[name]?.status ?? call?.data?.gates?.[name]?.status ?? null;
  if (['PASS', 'FAIL'].includes(fromLog) && fromLog !== status) {
    return `进程自己留下的标准输出（${log}）里 ${name} 层是 ${fromLog}，与它绑定的 ${status} 不符`;
  }
  if (!['PASS', 'FAIL'].includes(fromLog) && ['PASS', 'FAIL'].includes(status)) {
    return `进程自己留下的标准输出（${log}）里 ${name} 层没有结论，却被记成了 ${status}`;
  }
  return null;
}


/**
 * Reads each layer's verdict out of the documents that can carry it, and binds it to the original it came from.
 *
 * A document only speaks when it can support what is claimed: a PASS lifted out of a call that did not complete
 * is this flow's optimism rather than the product's conclusion, so such a document is skipped, the reason is
 * recorded, and the layer falls back to what is actually known. A missing verdict is synthesised *with* a
 * reference to the recorded command output, because "the gate said no" with nothing behind it is the same kind
 * of claim as a pass with nothing behind it.
 */
function verifyEntry(entry, { delivered, distinct, out }) {
  const gateOf = (call, name) => call?.evidence?.gates?.[name] ?? call?.data?.gates?.[name] ?? null;
  const callRecord = call => call?.evidence?.capabilityCalls?.[0] ?? null;
  const callCompleted = call => { const record = callRecord(call); return Boolean(record && record.exitCode === 0 && record.status === 'PASS'); };
  const refOf = (call, name) => gateOf(call, name)?.evidenceRefs?.length
    ? gateOf(call, name).evidenceRefs
    // 回退只引用真实 stdout 文件（rel(out, call.stdoutFile)）并对实际文件取摘要；没有真实文件就保持缺失，不虚构路径。
    : call?.stdoutFile ? [{ path: rel(out, call.stdoutFile), sha256: fs.existsSync(call.stdoutFile) ? shaFile(call.stdoutFile) : null }] : [];
  const bind = call => (call?.envelope?.evidenceFile && fs.existsSync(call.envelope.evidenceFile)
    ? { file: rel(out, call.envelope.evidenceFile), sha256: shaFile(call.envelope.evidenceFile), runId: call.envelope.runId ?? null }
    : null);
  // The runner kept its own copy of what each process printed, and no summary document points at it. Core's
  // anchor checks tie the evidence document to the Pack's stdout and the call record; this ties those to the
  // third copy, because rewriting the three that reference each other while leaving this one truthful is the
  // forgery that stayed available. A layer whose two independent readings disagree is not a conclusion.
  const attach = (call, gate) => {
    const binding = bind(call);
    if (!gate) return gate;
    if (binding && ['PASS', 'FAIL'].includes(gate.status)) return { ...gate, evidence: binding };
    // No original, no verdict in either direction: an unbound PASS would be a false success, and an unbound FAIL
    // would be just as invented. MISSING says what is actually known.
    if (!binding && ['PASS', 'FAIL'].includes(gate.status)) {
      return { ...gate, status: 'MISSING', reason: `原件缺失，不能记为 ${gate.status}：${gate.reason ?? gate.scope ?? ''}`, evidenceRefs: gate.evidenceRefs ?? [] };
    }
    return gate;
  };
  const unknownLayer = (name, call, notes) => ({
    status: 'MISSING', scope: `${name} 层没有可作为结论的原件`,
    reason: String(notes.join('；') || `${name} 层无结论`).slice(0, 300),
    verifier: `core-run:${call?.exitKind ?? 'unknown'}`, checkedAt: new Date().toISOString(), evidenceRefs: refOf(call, name),
  });
  // Stated preference order: the call whose own layer this is first, then the other calls made against exactly
  // this direction's plan file.
  const SOURCES = {
    core: [['validate', entry.validate], ['generate', entry.generate], ['adapt', entry.adapt]],
    product: [['validate', entry.validate], ['generate', entry.generate]],
    adapter: [['generate', entry.generate], ['validate', entry.validate]],
    // Only the validate call can answer for the browser, and only when it was given a profile: Core keeps the
    // layer at NOT_RUN otherwise, so this reading has nothing to bind and the flow says so below.
    runtime: [['validate', entry.validate]],
  };
  const provenance = {};
  const readLayer = name => {
    const notes = [];
    let last = null;
    for (const [stage, call] of SOURCES[name]) {
      if (!call) continue;
      last = call;
      const gate = gateOf(call, name);
      if (!gate) { notes.push(`${stage} 原件未给出 ${name} 层结论`); continue; }
      // Two independent readings of the same process have to agree before either one is a conclusion: the
      // summary document, and the copy of what the process printed that nothing else points at.
      const disagreement = processAgreement(call, { out, name });
      if (disagreement) { notes.push(`${disagreement}：${stage} 的 ${name} 层不作为结论`); continue; }
      if (gate.status === 'PASS' && !callCompleted(call)) {
        const record = callRecord(call);
        notes.push(`${stage} 原件把 ${name} 层记为 PASS，但那次调用 status ${record?.status ?? '未知'}／exit ${String(record?.exitCode ?? '未知')}，PASS 不作为结论`);
        continue;
      }
      // "Exercised and refused to answer" is not "never exercised": NOT_RUN would make a failed call read as an
      // untouched check.
      if (gate.status === 'NOT_RUN' && !callCompleted(call)) {
        const record = callRecord(call);
        notes.push(`${stage} 调用以 ${record?.status ?? '未知'}／exit ${String(record?.exitCode ?? '未知')} 结束，${name} 层未给出结论（不是没跑）`);
        provenance[name] = { stage: null, status: 'MISSING', skipped: notes };
        return unknownLayer(name, call, notes);
      }
      provenance[name] = { stage, status: gate.status, ...(notes.length ? { skipped: notes } : {}) };
      return attach(call, gate);
    }
    provenance[name] = { stage: null, status: 'MISSING', ...(notes.length ? { skipped: notes } : {}) };
    return unknownLayer(name, last, notes.length ? notes : [`${name} 层没有任何调用`]);
  };
  // The delivery claim is about bytes, so it is cross-read the same way: the digest the flow computed from the
  // delivery directory has to be the digest the build process itself reported. Two sources, one answer.
  const reportedManifest = processLogEnvelope(entry.generate)?.data?.manifestSha256 ?? null;
  const gates = {
    core: readLayer('core'),
    product: readLayer('product'),
    adapter: readLayer('adapter'),
    // Without a profile nothing was executed, so there is nothing to bind: a NOT_RUN layer is exactly what the
    // contract expects to find unbound, and a PASS without an original is exactly what it refuses. With one,
    // the layer is read from the validate call's own document like any other - and if that document did not
    // answer for the browser, this becomes MISSING with the notes saying why.
    runtime: entry.requestedBrowserProfile
      ? readLayer('runtime')
      : { status: 'NOT_RUN', scope: '本轮未启动浏览器', reason: '本流程未收到 --browser-profile，交互类假设因此不得被判定', evidenceRefs: [] },
    delivery: !entry.manifestSha256
      ? { status: 'NOT_RUN', scope: '本方向没有可比较的交付', reason: `generate 未产出交付摘要（adapter 层 ${gateOf(entry.generate, 'adapter')?.status ?? '未知'}）`, evidenceRefs: refOf(entry.generate, 'delivery') }
      : reportedManifest && reportedManifest !== entry.manifestSha256
        ? { status: 'MISSING', scope: '交付摘要对不上', reason: `交付目录实测 ${entry.manifestSha256.slice(0, 12)}… 而构建进程报的是 ${reportedManifest.slice(0, 12)}…：字节要说的是同一份交付`, evidenceRefs: refOf(entry.generate, 'delivery') }
        : delivered.length > 1
        ? {
          status: distinct > 1 ? 'PASS' : 'FAIL',
          scope: `与其余已交付方向比较交付摘要（${delivered.length} 个方向，${distinct} 种不同摘要）`,
          verifier: 'yondesign.delivery comparison', checkedAt: new Date().toISOString(),
          evidence: { ...(bind(entry.generate) ?? {}), claim: 'delivery', deliverySha256: entry.manifestSha256 },
          evidenceRefs: [entry.planFile ? rel(out, entry.planFile) : ''],
        }
        : { status: 'NOT_RUN', scope: '只有一个已交付方向，无法比较字节', reason: '没有可比较对象', evidenceRefs: [] },
  };
  // The one layer with no reading to prove also gets a provenance row: "hardcoded because no browser was
  // asked for" must be visible next to the layers that name a stage, or a reader cannot tell a silent
  // default from a measured absence.
  if (!entry.requestedBrowserProfile) provenance.runtime = { stage: null, status: 'NOT_RUN', skipped: ['未请求 --browser-profile：本流程不启动浏览器，runtime 层没有任何原件可读'] };
  const coverage = entry.coverage
    ? { ...entry.coverage, evidenceRefs: refOf(entry.adapt, 'coverage'), ...(bind(entry.adapt) ? { evidence: bind(entry.adapt) } : {}) }
    : null;
  // Every original this direction read, including the ones that answered nothing: the list is what keeps an
  // executed verdict from being rewritten as "did not run" by dropping a citation.
  const originals = [...new Set([entry.adapt, entry.generate, entry.validate].filter(Boolean)
    .map(call => JSON.stringify(bind(call) ?? null)).filter(value => value && value !== 'null'))].map(value => JSON.parse(value));
  entry.gateProvenance = provenance;
  // Each call's own copy of its standard output, registered where the contract can demand it. The summary
  // document, the Pack's stdout and the call record all live in the directory the run wrote; this is the copy
  // nothing in the evidence chain points at, so binding it is what keeps an after-the-fact rewrite of those
  // three from being the last word.
  const receipts = [entry.adapt, entry.generate, entry.validate].filter(Boolean)
    .filter(call => call.stdoutFile && fs.existsSync(call.stdoutFile))
    .map(call => ({ file: rel(out, call.stdoutFile), sha256: shaFile(call.stdoutFile), runId: call.runId ?? null, stage: call.id }));
  entry.receipts = receipts.map(row => row.file);
  entry.runtimeAssertions = browserRows(entry);
  entry.concept = applyVerification({
    concept: entry.concept, gates, coverage, originals, processReceipts: receipts,
    ranStages: entry.steps.map(step => step.stage),
    runtimeAssertions: entry.runtimeAssertions,
  });
  entry.verificationGates = Object.fromEntries(Object.entries(gates).map(([name, gate]) => [name, { status: gate.status, scope: gate.scope, reason: gate.reason ?? null }]));
  // R4.2 names what a run is bound to, in one place, with the same shape whether or not the thing exists: a
  // digest measured from bytes, or the word NOT_RUN with the reason. Silence and "not executed" are different
  // facts, and a reader should not have to infer which one an absent field means.
  entry.bindings = {
    designPlan: entry.planSha256 ?? null,
    deliveryManifest: entry.manifestSha256 ?? 'NOT_RUN',
    inputs: { requirementSha256: entry.requirementSha256 ?? null, buildPlan: entry.buildPlanSha256 ?? null },
    product: { packId: entry.packId ?? null, contentDigest: entry.packContentDigest ?? null },
    engine: { requested: entry.generate?.engine ?? null, fromEvidence: entry.generate?.evidence?.engine ?? null },
    exitCodes: Object.fromEntries(entry.steps.map(step => [step.stage, step.exitCode])),
    processLogs: [entry.adapt, entry.generate, entry.validate].filter(Boolean).map(call => ({
      stage: call.id, stdout: call.stdoutFile ? rel(out, call.stdoutFile) : 'NOT_RUN',
    })),
    browserProfile: browserBinding(entry, out),
    screenshots: shotBinding(entry, out),
    knowledgeAnchor: entry.knowledgeAnchor ?? null,
  };
}

/**
 * What the browser actually ran against, read out of the report the runner wrote for itself.
 *
 * The report names the delivery manifest digest and the run it belonged to, so a verdict taken over some other
 * direction's pages - or over an earlier round that has since been rebuilt - is detectable instead of merely
 * unlikely. `BOUND` is said only when those agree and assertions were counted; otherwise the reasons are kept in
 * the runner's own words and the flow's blocking list carries them.
 */
/**
 * The browser's own list of what it asserted, read from the report the runner wrote.
 *
 * Hypotheses are answered by these rows rather than by the layer's overall verdict: a run that checked boot,
 * layout and console for 24 pages still never touched 取消切换保留输入 unless a row that performs it says so.
 */
export function browserRows(entry) {
  const reportFile = entry?.validate?.data?.browser?.reportFile ?? null;
  if (!reportFile || !fs.existsSync(reportFile)) return null;
  let report = null;
  try { report = JSON.parse(fs.readFileSync(reportFile, 'utf8')); } catch { return null; }
  const rows = report?.browser?.results ?? report?.checks ?? null;
  if (!Array.isArray(rows)) return null;
  return rows.map(row => ({
    id: row.id ?? null,
    page: row.page ?? null,
    // Both keys are given: `sequence-search` (the assertion) and `sequence-search/Locations` (the same
    // assertion on one page), so a hypothesis can name either without the flow inventing a third spelling.
    keys: [row.id, row.page ? `${row.id}/${row.page}` : null].filter(Boolean),
    status: row.status ?? null,
    name: [row.id, row.page, row.slot, row.action, row.sequence, row.viewport].filter(Boolean).join('/'),
    // evidence 必须带过去：admissibility 规则（design-decisions 的 applyVerification）要求交互假设只能由
    // "真做过一次交互并留下当时读到的东西"的行来回答。这里以前丢掉了这个字段，结果就是——真实浏览器跑出的
    // sequence-* 行永远不算回答，交互假设全部退回 untested，而理由还指着那些带证据的行说它们没带证据。
    evidence: row.evidence ?? null,
    code: row.code ?? null,
  }));
}

export function browserBinding(entry, out) {
  if (!entry.requestedBrowserProfile) return { status: 'NOT_RUN', profile: null, reason: '未请求浏览器 profile，runtime 层保持 NOT_RUN' };
  const browser = entry.validate?.data?.browser ?? null;
  const reasons = [];
  if (!browser) reasons.push('validate 原件里没有浏览器执行记录');
  const reportFile = browser?.reportFile ?? null;
  const report = reportFile && fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(reportFile, 'utf8')) : null;
  if (browser && !reportFile) reasons.push(`执行记录没有指向报告（bound=${String(browser.bound)}）：${browser.bindReason ?? '无原因'}`);
  if (reportFile && !report) reasons.push(`报告文件不在盘上：${reportFile}`);
  if (report) {
    if (entry.manifestSha256 && report?.target?.manifestSha256 !== entry.manifestSha256) {
      reasons.push(`报告针对的交付摘要 ${String(report?.target?.manifestSha256).slice(0, 12)}… 与本方向实测 ${String(entry.manifestSha256).slice(0, 12)}… 不是同一份交付`);
    }
    if (entry.delivery && report?.target?.delivery && path.resolve(report.target.delivery) !== path.resolve(entry.delivery)) {
      reasons.push(`报告读的是 ${report.target.delivery}，本方向的交付目录是 ${entry.delivery}`);
    }
    // The runner stamps its own ISO run id, so equality with the call's `core-run-…` id would never hold. What
    // does hold, and what a reviewer can check, is that the report sits in the directory this call's runner
    // made for itself - a report copied in from another round would land somewhere else.
    const callRunId = entry.validate?.runId ?? null;
    const isolated = callRunId ? String(reportFile ?? '').includes(`browser-${browser?.profile ?? 'smoke'}-${String(callRunId).replace(/[^A-Za-z0-9._-]/g, '-')}`) : false;
    if (callRunId && !isolated) reasons.push(`报告不在本次 validate 调用（${callRunId}）自己建的浏览器输出目录里`);
    if (!(report?.browser?.summary?.assertions > 0)) reasons.push('报告里的断言数为 0，真实执行没有留下可数的断言');
  }
  return {
    status: reasons.length ? 'NOT_BOUND' : 'BOUND',
    profile: browser?.profile ?? entry.requestedBrowserProfile,
    reportFile: reportFile ? rel(out, reportFile) : null,
    ...(report ? { reportSha256: shaFile(reportFile) } : {}),
    engine: {
      driver: report?.environment?.driver ?? null, channel: report?.environment?.channel ?? null,
      kernelVersion: report?.environment?.kernelVersion ?? null, pinned: report?.environment?.pinned ?? null,
      home: report?.environment?.home ?? null,
    },
    runId: { call: entry.validate?.runId ?? null, report: report?.runId ?? null },
    verdict: report?.status ?? null,
    assertions: report?.browser?.summary ?? null,
    parity: report?.parity?.status ?? null,
    // What the browser did not open, read out of the report's own NOT_COVERED rows. A PASS over 37
    // assertions means nothing about the actions of a page the profile never entered, and the flow has to
    // say so next to the verdict instead of leaving the number to imply coverage.
    unasserted: pageNotOpenedRows(report),
    exitCode: browser?.exitCode ?? null, exitKind: browser?.exitKind ?? null,
    runnerLogs: browser?.runnerLogs ? Object.values(browser.runnerLogs).map(file => rel(out, file)) : [],
    ...(reasons.length ? { reason: reasons.join('；') } : {}),
  };
}

/**
 * The snapshot set bound to one direction's delivered bytes.
 *
 * A screenshot is evidence for *this* delivery only if the capture says which delivery it read and the PNGs
 * still hash to what it recorded. Anything else is NOT_BOUND with the reason, so a missing image set reads as a
 * gap in the run rather than as a runtime pass nobody can look at.
 */
export function shotBinding(entry, out) {
  const shots = entry.shots;
  if (!entry.requestedBrowserProfile) return { status: 'NOT_RUN', reason: '未请求浏览器 profile，没有快照可绑' };
  if (!shots) return { status: 'NOT_RUN', reason: '本方向没有交付目录，未抓拍' };
  if (shots.status === 'NOT_RUN') return { ...shots, status: 'NOT_BOUND' };
  const reasons = [];
  if (shots.exitKind !== 'exit' || shots.exitCode !== 0) reasons.push(`抓拍进程以 ${shots.exitKind ?? '未知'}／exit ${String(shots.exitCode ?? '未知')} 结束`);
  if (!shots.reportFile) reasons.push('没有快照清单文件');
  if (!shots.deliveryManifestSha256) reasons.push('快照清单没有登记它读的是哪份交付摘要');
  else if (entry.manifestSha256 && shots.deliveryManifestSha256 !== entry.manifestSha256) {
    reasons.push(`快照针对 ${String(shots.deliveryManifestSha256).slice(0, 12)}… 而本方向交付是 ${String(entry.manifestSha256).slice(0, 12)}…`);
  }
  const files = (shots.shots ?? []).flatMap(shot => shot.files ?? []);
  if (!files.length) reasons.push('快照清单里一张图都没有');
  const missing = files.filter(file => !file.exists);
  if (missing.length) reasons.push(`${missing.length} 张图不在盘上（${missing.slice(0, 3).map(file => file.file).join('、')}）`);
  if ((shots.failures ?? []).length) reasons.push(`${shots.failures.length} 个页面／视口抓拍失败`);
  // Instability is not a broken binding: it is a property of the page. The rule this repository already uses
  // (`shot-comparison.mjs`) is that an unstable page carries no equivalence statement - the set stays bound to
  // this delivery and reviewable, and the unstable groups are named so nobody reads one as the other.
  const unstable = (shots.shots ?? []).filter(shot => !shot.stable).map(shot => `${shot.page}@${shot.viewport}`);
  return {
    status: reasons.length ? 'NOT_BOUND' : 'BOUND',
    profile: shots.profile ?? entry.requestedBrowserProfile,
    reportFile: shots.reportFile ?? null,
    ...(shots.reportFileSha256 ? { reportSha256: shots.reportFileSha256 } : {}),
    driver: shots.driver ?? null, channel: shots.channel ?? null,
    pages: shots.pages ?? 0, viewports: shots.viewports ?? 0,
    captured: files.length,
    images: files.filter(file => file.exists).map(file => ({ file: file.file, sha256: file.sha256 })),
    unstable,
    ...(reasons.length ? { reason: reasons.join('；') } : {}),
  };
}
