// The design-decision half of the pilot's stage-5 chain, kept deliberately small: a Brief is retrieved
// against, concepts are compared against what the selected Pack actually publishes, verification verdicts
// move hypotheses, and a revision records what changed.
//
// The *rules* are not here. Structure, referential integrity, the claim-kind matrix and the refusal of a
// decision that contradicts its own concept set all live in Core's product-agnostic design contracts
// (`packages/core/src/design-contracts.mjs`), because a convention that only holds inside one family's library
// cannot be checked by anybody outside it. What stays here is the BIP-family plumbing that turns those
// contracts into documents: reading a catalogue response, moving a hypothesis on a gate that ran, and
// expressing a deviation as a `design-plan/v1` decision.
import {
  DELIVERING_LAYERS,
  assertDecisionRecord,
  assertDeviationStated,
  assertHypothesisBinding,
  citationViolations,
  deviationDecisionId,
  digestOf,
  methodRefViolations,
  normalisedCatalogue,
  taskSetViolations,
  vocabularyViolations,
} from '../../core/src/design-contracts.mjs';

const text = value => (typeof value === 'string' && value.trim() ? value.trim() : null);
// Evidence is cited by path. A gate may arrive with {path, sha256} objects from a Core envelope or with plain
// strings from a chain that already reduced them; either way the document must carry strings, because a nested
// object would be a citation no reader can open.
const refPath = value => (typeof value === 'string' ? value : value?.path ?? null);
const refPaths = values => (values ?? []).map(refPath).filter(Boolean);

/**
 * Builds one concept from a direction plus the catalogue it must live inside and the retrieval it cites.
 *
 * The refusal cases are the point: a direction that names a page kind or a layout recipe the selected Pack
 * does not publish, that cites a method card no query returned, or that leaves a task uncited, is rejected
 * here - and `explore` gets no exemption. A rejected direction stays in the set with its grounds recorded,
 * because a reader has to be able to see what was ruled out and why. Whether the product can actually deliver
 * a concept that passes is decided later by the gates, and must not be back-filled from here.
 */
export function buildConcept({ direction, designPlan, catalogue, retrieval, planSha256 = null, planFile = null }) {
  if (!direction?.conceptId || !Array.isArray(direction.pagePlan)) throw new Error('方向需要 conceptId 与 pagePlan');
  if (!designPlan?.brief) throw new Error('buildConcept 需要它要回应的那份设计产物');
  if (!catalogue) throw new Error('buildConcept 需要所选 Pack 的目录（{ pageKinds, layoutRecipes }）：没有目录就无从判断方向是否越界');
  if (!retrieval) throw new Error('buildConcept 需要本次检索记录：方法引用必须能落到一次真实查询上');
  // `planSha256` is the digest of the plan file as written, not of an in-memory clone: it is how an evidence
  // original gets matched back to the direction whose verdict it carries. The file only exists after the
  // direction is built, so the caller that writes it stamps the digest - and the contract refuses a concept
  // that reaches a decision without one.
  // The rule itself is Core's; this only says whose direction is being checked. A duplicate predicate here is
  // how the boundary copy and the builder copy stop agreeing.
  assertDeviationStated({ executionMode: direction.executionMode, deviation: direction.deviation, at: `${direction.conceptId} ` });
  const normalised = normalisedCatalogue(catalogue);
  // A direction that does not state its differences is not a refused design idea, it is a malformed input:
  // throwing here keeps the recorded refusals for the things a reviewer actually wants to see - a page kind
  // outside the catalogue, a citation to a task the Brief does not have.
  for (const field of ['title', 'informationArchitecture', 'rationale', 'tradeOffs', 'assumptions', 'hypotheses']) {
    if (!direction[field]) throw new Error(`方向 ${direction.conceptId} 缺少 ${field}：差异与取舍必须写出来，不能只给一组页型`);
  }
  // The direction's layout recipe becomes part of each placement: it used to reach the build plan only, so a
  // recipe outside the Pack's controlled set would never have been looked at by the vocabulary check.
  const pagePlan = direction.pagePlan.map(entry => ({ ...entry, recipe: entry.recipe ?? direction.layoutRecipe ?? null }));
  const violations = [
    ...taskSetViolations({ pagePlan, plan: designPlan }),
    ...vocabularyViolations({ pagePlan, catalogue: normalised }),
    ...citationViolations({ sourceQuoteRefs: direction.sourceQuoteRefs, plan: designPlan }),
    ...methodRefViolations({ methodRefs: direction.methodRefs, retrieval }),
  ];
  const rejected = violations.length > 0;
  return {
    conceptId: direction.conceptId,
    title: direction.title,
    executionMode: direction.executionMode,
    deviation: direction.executionMode === 'conform' ? null : text(direction.deviation),
    // Explore stays exploratory by construction: `deliveryEligible` is set only after the gates have run, so a
    // concept can never describe itself as deliverable from here.
    status: rejected ? 'REJECTED' : direction.executionMode === 'explore' ? 'EXPLORATORY' : 'CANDIDATE',
    deliveryEligible: false,
    informationArchitecture: direction.informationArchitecture,
    rationale: direction.rationale,
    tradeOffs: direction.tradeOffs,
    assumptions: direction.assumptions,
    pagePlan,
    methodRefs: direction.methodRefs ?? [],
    sourceQuoteRefs: direction.sourceQuoteRefs ?? [],
    // 13.3: recommendations 是可选字段。上游没给就不写这个键（保持旧输出形状）；
    // 上游给了就原样透传——即使是 null/非数组/非法形状也不在这里洗成 []，留给 schema 与
    // recommendationViolations 去拒。在构建层静默 coerce 会让一个坏建议看起来"合法"。
    ...(direction.recommendations !== undefined ? { recommendations: direction.recommendations } : {}),
    // Stated even when unknown: null means "this direction never produced a design product", and the contract
    // refuses to let such a direction carry a verdict that cites one.
    planSha256: planSha256 ?? null,
    // The path beside the digest: Core re-reads this file and re-hashes it, so a direction cannot prove its
    // own product by copying somebody else's number.
    planFile: planFile ?? null,
    hypotheses: direction.hypotheses.map(hypothesis => ({ ...hypothesis, status: 'untested', evidenceRefs: [] })),
    violations,
    rejected,
  };
}

/**
 * Moves a hypothesis only on the strength of a verdict that actually happened.
 *
 * `supported` needs the named gate to be PASS; `refuted` needs it to be FAIL with a reason; anything NOT_RUN
 * or UNSUPPORTED leaves the hypothesis `untested` and records why. This is where a chain most easily lies: a
 * static contract passing is not a browser run, and an unexecuted check is not a refutation.
 */
export function applyVerification({ concept, gates, coverage, ranStages, originals = [], processReceipts = [], runtimeAssertions = null }) {
  // An unenforceable association is refused here rather than left to fall through as "untested": a hypothesis
  // judged by a layer that does not exist, or answering for a claim kind it cannot settle, could never be
  // supported or refuted by anything. A hypothesis with no binding at all is a different thing, and the
  // contract refuses it too - which is why `claimKind` and `judgeBy` are both stated.
  for (const hypothesis of concept.hypotheses ?? []) assertHypothesisBinding(hypothesis);
  const next = {
    ...concept, hypotheses: [],
    verification: { gates: {}, coverage: coverage ?? null, ranStages: [...(ranStages ?? [])], originals: [...(originals ?? [])], processReceipts: [...(processReceipts ?? [])] },
  };
  for (const [name, gate] of Object.entries(gates ?? {})) {
    next.verification.gates[name] = {
      status: gate?.status ?? 'MISSING', scope: gate?.scope ?? null, reason: gate?.reason ?? null, verifier: gate?.verifier ?? null,
      evidenceRefs: refPaths(gate?.evidenceRefs),
      // Passed through unchanged: this function moves verdicts, it does not author them. Dropping the binding
      // here would silently turn a verified verdict back into an unsourced one.
      ...(gate?.evidence ? { evidence: gate.evidence } : {}),
    };
  }
  // The adapt call's own original, tagged as the coverage answer it is; hypotheses judged by coverage bind
  // to it rather than to a sentence in this document.
  const coverageBinding = coverage?.evidence ? { ...coverage.evidence, claim: 'coverage' } : null;
  const deliverable = DELIVERING_LAYERS.every(name => gates?.[name]?.status === 'PASS');
  next.deliveryEligible = deliverable;
  next.status = deliverable ? (concept.executionMode === 'explore' ? 'EXPLORATORY_DELIVERED' : 'CANDIDATE_DELIVERED') : 'NOT_DELIVERED';
  for (const hypothesis of concept.hypotheses) {
    const gate = hypothesis.judgeBy ? gates?.[hypothesis.judgeBy] : null;
    let status = 'untested';
    let reason = null;
    let evidenceRefs = [];
    if (hypothesis.judgeBy === 'coverage') {
      const gaps = coverage?.gaps ?? null;
      // Evidence is referenced by path in the concept, exactly as a gate reference is: the digest of what that
      // path contained belongs to the run's evidence record, not to a second copy in the direction.
      const refs = refPaths(coverage?.evidenceRefs);
      if (gaps === null) reason = '本次没有覆盖结论，假设保持 untested';
      else if (gaps.length === 0) { status = 'supported'; evidenceRefs = refs; reason = `adapt 覆盖 ${coverage.matched.length} 个任务且无缺口`; }
      else { status = 'refuted'; evidenceRefs = refs; reason = `adapt 报告未覆盖任务：${gaps.join('、')}`; }
    } else if (!gate) reason = `没有 ${hypothesis.judgeBy ?? '任何'} 层结论可用，假设保持 untested`;
    else if (hypothesis.judgeBy === 'runtime') {
      // A browser run answers a great many things and yet may answer none of *this* claim. "37 项断言全过" says
      // nothing about 取消切换是否保留输入 unless an assertion that performs that act is among them, so the
      // hypothesis has to name the assertions that would settle it and each one has to have really passed.
      const needed = (hypothesis.assertedBy ?? []).map(String);
      // An entry is settled when some row carrying that key really passed; a NOT_COVERED or FAIL row with the
      // same name does not settle it, and neither does the layer's overall verdict.
      // 一条 PASS 能不能回答一个交互假设，取决于它是不是"真做过一次交互并留下当时读到的东西"：
      // 结构类行（boot／rendered／console…）和没有 evidence 的空行都不算，否则一次整体 PASS 又能把具体行为签字。
      const answerers = (runtimeAssertions ?? []).filter(row => {
        if (row.status !== 'PASS') return false;
        if (hypothesis.claimKind === 'interaction' && !String(row.id ?? row.name ?? '').split('/')[0].startsWith('sequence-')) return false;
        return Boolean(row.evidence && Object.keys(row.evidence).length);
      });
      const passed = new Set(answerers.flatMap(row => row.keys ?? [row.name]));
      const seenKeys = new Set((runtimeAssertions ?? []).flatMap(row => row.keys ?? [row.name]));
      const refs = refPaths(gate.evidenceRefs);
      if (gate.status !== 'PASS' && gate.status !== 'FAIL') {
        reason = `runtime 层为 ${gate.status}（不是失败，是没跑或不适用）：${gate.reason ?? ''}`;
      } else if (!needed.length) {
        reason = '假设没有声明 assertedBy（由哪几项真实断言回答）；runtime 层的整体 PASS 不能替具体行为下结论，保持 untested';
      } else if (!runtimeAssertions) {
        reason = '本次没有可读的浏览器断言清单，无法逐条核对 assertedBy，保持 untested';
      } else {
        const missing = needed.filter(name => !passed.has(name));
        const absent = needed.filter(name => !seenKeys.has(name));
        const rowFor = name => (runtimeAssertions ?? []).find(entry => (entry.keys ?? [entry.name]).includes(name)) ?? null;
        if (!missing.length) {
          status = gate.status === 'PASS' ? 'supported' : 'refuted';
          evidenceRefs = refs;
          reason = status === 'supported'
            ? `runtime 断言逐条命中：${needed.join('、')} 均为 PASS`
            : `runtime 层 FAIL，且本假设点名的断言也在失败之列：${needed.join('、')}`;
        } else {
          // 说清"为什么这一行不算回答"：缺席、明确未覆盖、FAIL、以及"PASS 但不可采信"是四种不同的事，
          // 混成一句会让读报告的人以为问题出在自己身上。
          const how = name => {
            if (absent.includes(name)) return '本次 profile 的断言集里没有这一项';
            const row = rowFor(name);
            if (!row) return '未知';
            if (row.status === 'NOT_COVERED') return '该断言明确未被覆盖';
            if (row.status === 'FAIL') return '该断言结果为 FAIL';
            if (row.status === 'PASS') return '该行虽为 PASS 但不可采信（不是 sequence-* 动作行，或没有留下当次读到的证据）';
            return `该行状态为 ${row.status}`;
          };
          reason = `runtime 层为 ${gate.status}，但本假设点名的断言里这些不是 PASS：${missing.map(name => `${name}（${how(name)}）`).join('、')}`;
        }
      }
    }
    else if (gate.status === 'PASS') { status = 'supported'; evidenceRefs = refPaths(gate.evidenceRefs); reason = `${hypothesis.judgeBy} 层 PASS：${gate.scope ?? ''}`; }
    else if (gate.status === 'FAIL') { status = 'refuted'; evidenceRefs = refPaths(gate.evidenceRefs); reason = `${hypothesis.judgeBy} 层 FAIL：${gate.reason ?? gate.scope ?? ''}`; }
    else { status = 'untested'; reason = `${hypothesis.judgeBy} 层为 ${gate.status}（不是失败，是没跑或不适用）：${gate.reason ?? ''}`; }
    next.hypotheses.push({ ...hypothesis, status, reason, evidenceRefs, ...(hypothesis.judgeBy === 'coverage' && coverageBinding ? { evidence: coverageBinding } : {}) });
  }
  return next;
}

/**
 * Records the decision between the compared concepts, and hands it to the contract that checks it.
 *
 * No rule of the comparison is restated here: the set is re-checked against its Brief, catalogue and
 * retrieval, the record is bound to the set by digest, and the refusal of a chosen direction that was ruled
 * out - or of a comparison that was never two directions - comes from Core. And no verdict here becomes a
 * project rule by itself: promotion needs the experience-governance chain and an explicit reviewer.
 */
export function decide({ set, plan, catalogue, retrieval, identities = null, packDigests = null, evidenceRoot = null, chosenConceptId, recordId, evidenceDir, note, revisionOf }) {
  const chosen = set?.concepts?.find(concept => concept.conceptId === chosenConceptId) ?? null;
  if (!chosen) throw new Error(`决策指向未知概念：${chosenConceptId}`);
  const compared = set.concepts.filter(concept => !concept.rejected);
  const refused = set.concepts.filter(concept => concept.rejected);
  const record = {
    schemaVersion: 'yondesign.decision-record/v1',
    recordId,
    conceptSetId: set.setId,
    conceptSetDigest: digestOf(set),
    decidedAtStage: 'concept-comparison',
    chosenConceptId,
    rationale: chosen.rationale,
    alternatives: compared.filter(concept => concept.conceptId !== chosenConceptId).map(concept => ({
      conceptId: concept.conceptId, executionMode: concept.executionMode, tradeOffs: concept.tradeOffs, assumptions: concept.assumptions,
    })),
    refusedBeforeBuild: refused.map(concept => ({ conceptId: concept.conceptId, violations: concept.violations })),
    ...(evidenceDir ? { evidenceDir: text(evidenceDir) } : {}),
    ...(note ? { note: text(note) } : {}),
    ...(revisionOf ? { revisionOf } : {}),
    // Stated explicitly so a reader cannot mistake this for a sign-off: the pilot's Owner is unassigned, and a
    // verified direction is evidence for a reviewer, not a rule. v1 has no field that could claim otherwise.
    ownerSignoff: 'NOT_GRANTED',
    promotion: 'CANDIDATE_ONLY',
  };
  return assertDecisionRecord(record, { set, plan, catalogue, retrieval, identities, packDigests, evidenceRoot });
}

/** Turns a verified concept into the fields a `design-plan/v1` document is allowed to carry. */
export function toDesignPlanFields({ concept, decision, revisionOf }) {
  return {
    executionMode: concept.executionMode,
    decisions: [
      // The same entry the Pack looks for when it accepts a non-conform direction, re-derived here so the
      // chain's plan file and the Pack's check cannot disagree about what "this deviates, because X" means.
      ...(concept.executionMode === 'conform' ? [] : [{
        decisionId: deviationDecisionId(concept.executionMode),
        statement: `${concept.executionMode}：本方向偏离规范模式`,
        status: 'decided',
        rationale: concept.deviation,
        evidenceRefs: ['design-direction'],
      }]),
      {
        decisionId: `concept-${concept.conceptId}`,
        statement: concept.informationArchitecture,
        status: concept.deliveryEligible ? 'decided' : 'assumption',
        rationale: `${concept.rationale}｜取舍：${concept.tradeOffs.join('；')}`,
        evidenceRefs: [...(concept.verification?.gates ? Object.entries(concept.verification.gates).map(([name, gate]) => `${name}:${gate.status}`) : []), `decision:${decision?.chosenConceptId ?? 'none'}`, ...(revisionOf ? [`revision-of:${revisionOf}`] : [])],
      },
      {
        decisionId: 'pattern-mapping-delegated',
        statement: '页型与组件映射由本 Pack 的 product-build-plan 决定，设计产物只保留其摘要绑定',
        status: 'decided',
        rationale: 'Core 不承载产品模式名，因此映射留在包内并以内容摘要绑定',
        evidenceRefs: ['product-build-plan'],
      },
    ],
    validationHypotheses: concept.hypotheses.map(hypothesis => ({
      hypothesisId: hypothesis.hypothesisId,
      statement: `${hypothesis.statement}（${hypothesis.reason ?? '未判定'}）`,
      method: hypothesis.method,
      status: hypothesis.status,
    })),
  };
}
