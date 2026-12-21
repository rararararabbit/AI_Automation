// The product-agnostic design contracts: what a set of compared directions must record, what a decision
// between them must be bound to, and what a retrieval run must be able to show. These rules used to hold only
// because one product family's library, the direction fixtures and the harness happened to agree on them, which
// made "the chain checked it" a matter of reading code rather than running a gate.
//
// Nothing here interprets a design value: `pageKind` and `recipe` arrive as opaque strings from whichever
// catalogue the caller hands in, and Core only tests membership and equality. A claim kind names what a
// direction asserts; a judging subject names who can answer for it. That table lives here and nowhere else,
// because the point is that an interaction claim cannot be settled by a static gate - and a rule written in two
// places is a rule one of them will stop enforcing.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EVIDENCE_SCHEMA_VERSION as EVIDENCE_SCHEMA, GATE_NAMES, verifyEvidence } from './evidence.mjs';
import { PackFailure } from './errors.mjs';
import { validateAgainst } from './registry.mjs';
import { upgradeSchemaIds } from './legacy-compat.mjs';

export const EXECUTION_MODES = ['conform', 'extend', 'explore'];
export const CLAIM_KINDS = ['coverage', 'structure', 'buildability', 'delivery', 'interaction'];
export const JUDGING_SUBJECTS = ['core', 'product', 'adapter', 'runtime', 'coverage', 'delivery'];

// Which subjects can answer which kind of claim. `core` is deliberately absent on the right-hand side: it is a
// gate layer recording what Core itself checked, and no direction states a claim only Core could settle. A
// future claim kind that needs it must arrive with its own row and its own rejection test.
export const CLAIM_KIND_JUDGES = {
  coverage: ['coverage'],
  structure: ['product', 'adapter'],
  buildability: ['adapter'],
  delivery: ['delivery'],
  interaction: ['runtime'],
};

const DELIVERED_STATUSES = ['CANDIDATE_DELIVERED', 'EXPLORATORY_DELIVERED'];

// The layers a delivery claim rests on. Named once, because Core refuses a delivered status whose layers did
// not pass while the family library computes the same verdict from the other side - two literals that must
// agree is exactly the pattern this module was written to end.
// `delivery` is part of the set because "delivered" in this contract means *and distinguishable in bytes*:
// a direction that built successfully while nothing compares its bytes could be marked delivered on the
// strength of the layers that happened to run. When only one direction delivers, the byte comparison has no
// counterpart, so the honest status is NOT_DELIVERED and the flow's own blocking line says why.
export const DELIVERING_LAYERS = ['core', 'product', 'adapter', 'delivery'];

// `design-plan/v1` is a closed contract, so a deviation from the standard pattern rides in as one of the
// decisions that contract already allows. The id comes from the mode so a Pack can look for it without
// keeping a second list of the same rule - and so two Packs cannot invent two names for it.
export const deviationDecisionId = mode => `deviation-${mode}`;

/**
 * The one rule for "this direction departs from the standard pattern, and says why".
 *
 * Three callers used to state it themselves - the family planner, the concept builder and the Pack's use-time
 * check - with three error strings, and the weakest wording was the one at the boundary. The reason has to be
 * non-blank everywhere: `design-plan/v1` makes a decision's `rationale` optional, so a hand-written plan could
 * otherwise carry a `deviation-extend` entry with no reason in it and still reach `generate`.
 */
export function assertDeviationStated({ executionMode, deviation, at = '方向' }) {
  if (!EXECUTION_MODES.includes(executionMode)) {
    throw new Error(`${at}带来未知 executionMode：${executionMode}（只认 ${EXECUTION_MODES.join('／')}）`);
  }
  if (executionMode !== 'conform' && !(typeof deviation === 'string' && deviation.trim())) {
    throw new Error(`${executionMode} ${at}必须写明偏离规范的理由（deviation），否则它与 conform 在产物里无法区分`);
  }
  return true;
}

// Which design modes a Pack serves, read from what it published rather than from what a caller passed in.
// A manifest written before the `design` section existed answered conform and nothing else, so that stays the
// default: a Pack gains a mode by declaring it, never by being asked.
export const declaredExecutionModes = manifest => manifest?.design?.executionModes ?? ['conform'];

/**
 * CLI 的 `--execution-mode` 是一条**交叉核对**，不是一个覆盖开关。
 *
 * `executionMode` 是设计产物字节的一部分（`designPlanDigest`／`sourceIntegrityDigest` 都按它取摘要），
 * 让命令行改它就是"账面与渲染面分家"：交付里那些 `executionMode=conform` 的绑定摘要会去背书一份
 * 调用方以为在跑 `extend` 的产物。所以这里只回答两个问题——调用方说的那个模式在不在词汇表里、
 * 和那份字节里登记的到底是不是同一个——不一致就显式拒，绝不静默改用。
 *
 * 第三条核的是"这个包答不答应"：`packs list`／`packs show` 展示的是 manifest 声明，
 * 而声明此前只在被调用时才起作用；调用方在命令行上点名一个包没声明的模式时，
 * 这里给一个 Core 侧的显式拒（`MODE_NOT_DECLARED`），而不是让它先跑进 Pack 再回落。
 * 返回拒因或 null，与 `executionModeRefusal` 同一口径：一条规则一份实现，不留第二份。
 */
export function executionModeAssertion({ requestedMode, designPlan, manifest, packId }) {
  if (requestedMode === undefined || requestedMode === null) return null;
  const mode = String(requestedMode);
  if (!EXECUTION_MODES.includes(mode)) {
    return { failureCode: 'ARGUMENT_INVALID', message: `--execution-mode ${JSON.stringify(mode)} 不在词汇表里（只认 ${EXECUTION_MODES.join('／')}）` };
  }
  const planned = designPlan?.executionMode;
  if (planned === undefined) {
    return { failureCode: 'ARGUMENT_INVALID', message: `带了 --execution-mode ${mode} 却没有设计产物可比对：模式登记在设计产物字节里，先给 --plan，或把这个参数去掉` };
  }
  if (planned !== mode) {
    return { failureCode: 'ARGUMENT_INVALID', message: `--execution-mode ${mode} 与设计产物字节里登记的 ${planned} 不是同一个：executionMode 由 designPlanDigest 背书，命令行不覆盖它；要换模式请重新出设计产物（非 conform 还必须带 deviation 决策记录）` };
  }
  const declared = declaredExecutionModes(manifest);
  if (!declared.includes(mode)) {
    return { failureCode: 'MODE_NOT_DECLARED', message: `${packId} 只声明 ${declared.join('／')}，请求的 ${mode} 不在其中；未声明的模式是被拒，不是被降级成 conform 执行` };
  }
  return null;
}

/**
 * Checks the mode a design plan asks for against what the answering Pack published.
 *
 * One implementation, because every Pack that takes a design plan has to answer this the same way: a mode that
 * is not one of the three is a schema refusal, a mode the Pack has not declared is UNSUPPORTED, and a
 * non-conform plan without its stated deviation reason is refused rather than quietly treated as conform.
 * Returns the refusal or null, so each caller reports it in its own envelope.
 *
 * 用-time 那一侧（本函数）与 CLI 那一侧（`executionModeAssertion`）核的是同一批事实，
 * 但输入不同：这里读的是产物里已经写好的模式，那里读的是调用方在命令行上额外说的那一句。
 */
export function executionModeRefusal({ manifest, packId, designPlan }) {
  const mode = designPlan?.executionMode;
  if (!EXECUTION_MODES.includes(mode)) {
    return { failureCode: 'SCHEMA_INVALID', message: `设计产物缺少或带来未知 executionMode：${JSON.stringify(mode ?? null)}（只认 ${EXECUTION_MODES.join('／')}）` };
  }
  const declared = declaredExecutionModes(manifest);
  if (!declared.includes(mode)) {
    return { failureCode: 'UNSUPPORTED', message: `${packId} 未声明支持 ${mode} 模式（已声明：${declared.join('／')}）` };
  }
  if (mode !== 'conform') {
    const stated = (designPlan.decisions ?? []).find(entry => entry.decisionId === deviationDecisionId(mode));
    if (!stated || !(typeof stated.rationale === 'string' && stated.rationale.trim())) {
      return { failureCode: 'SCHEMA_INVALID', message: `${mode} 方向的设计产物必须带偏离规范的决策记录（${deviationDecisionId(mode)}）并写明理由` };
    }
  }
  return null;
}

// Every refusal below is a blocking one: `CONTRACT_UNBOUND` means a design conclusion is not allowed to travel
// further, so a caller that reports it cannot mistake it for a warning.
const refuse = (message, details = {}) => { throw new PackFailure('CONTRACT_UNBOUND', message, details); };

const ordered = value => Array.isArray(value) ? value.map(ordered)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]))
  : value;
// Key order must not change an identity: two callers writing the same set have to digest it the same way, or a
// digest comparison would report drift where there is none.
export const digestOf = value => crypto.createHash('sha256').update(JSON.stringify(ordered(value ?? null))).digest('hex');

const sortedUnique = values => [...new Set(values)].sort();
// Same slug rule the retrieval producers use, so an identifier is compared the way it was written.
const slugOf = value => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const sameSet = (left, right) => sortedUnique(left).join('|') === sortedUnique(right).join('|');
const taskIdsOf = plan => (plan?.brief?.tasks ?? []).map(task => task.taskId);
const quoteDigestsOf = plan => (plan?.sourceEvidence ?? []).map(entry => entry.quoteSha256);
const coveredOf = plan => new Set((plan?.sourceEvidence ?? []).flatMap(entry => entry.covers ?? []));
// One direction's placement, reduced to what makes it a different design rather than the same design worded
// differently: two directions that agree task by task on page kind and recipe were never two directions.
const signatureOf = concept => JSON.stringify([...concept.pagePlan].map(entry => [entry.taskId, entry.pageKind, entry.recipe ?? null]).sort());

/**
 * A catalogue this contract can check is two lists of legal values. Handing in a Pack's own response instead
 * would leave the membership test reading fields it does not find, and pass a direction for having said nothing.
 */
export function normalisedCatalogue(catalogue) {
  if (!catalogue) return null;
  if (!Array.isArray(catalogue.pageKinds) || !Array.isArray(catalogue.layoutRecipes)) {
    refuse('目录核对需要 { pageKinds: [...], layoutRecipes: [...] }：把 Pack 的原始响应直接交进来，成员检查会什么都没查到', { given: Object.keys(catalogue) });
  }
  return { pageKinds: sortedUnique(catalogue.pageKinds), layoutRecipes: sortedUnique(catalogue.layoutRecipes) };
}

// Each of the four checks below returns reasons rather than throwing: a direction that names a page kind the
// Pack does not publish is a fact to record and show the reader, not an exception that ends the run. The set
// check then compares these recomputed reasons against what the document claims, so a builder that skipped one
// cannot be contradicted only by a test that happens to look.
export function taskSetViolations({ pagePlan, plan }) {
  const wanted = taskIdsOf(plan);
  const placed = pagePlan.map(entry => entry.taskId);
  const violations = [];
  for (const taskId of placed) if (!wanted.includes(taskId)) violations.push(`任务 ${taskId} 不在这份 Brief 的任务表里，方向不得增删业务任务`);
  for (const taskId of wanted) if (!placed.includes(taskId)) violations.push(`任务 ${taskId} 在该方向里没有落位，等于漏掉需求`);
  return violations;
}

export function vocabularyViolations({ pagePlan, catalogue }) {
  if (!catalogue) return [];
  const violations = [];
  for (const entry of pagePlan) {
    if (!catalogue.pageKinds.includes(entry.pageKind)) violations.push(`页型 ${entry.pageKind} 不在所选 Pack 的 catalog 内（${catalogue.pageKinds.join('／')}）`);
    if (entry.recipe && !catalogue.layoutRecipes.includes(entry.recipe)) violations.push(`布局配方 ${entry.recipe} 不在所选 Pack 的 catalog 内`);
  }
  return violations;
}

export function citationViolations({ sourceQuoteRefs, plan }) {
  const wanted = taskIdsOf(plan);
  const covered = coveredOf(plan);
  const cited = (sourceQuoteRefs ?? []).map(ref => ref.taskId);
  const violations = [];
  for (const taskId of cited) if (!wanted.includes(taskId)) violations.push(`引证指向未知任务 ${taskId}：这份 Brief 没有它`);
  for (const taskId of wanted) if (!cited.includes(taskId)) violations.push(`任务 ${taskId} 的落位没有引到需求原文：没有出处的落位不是设计，是猜测`);
  for (const taskId of sortedUnique(cited)) if (!covered.has(taskId)) violations.push(`任务 ${taskId} 被引证了，但设计产物的 sourceEvidence 里没有覆盖它的原文`);
  return violations;
}

export function methodRefViolations({ methodRefs, retrieval }) {
  if (!retrieval) return [];
  const cards = (retrieval.cards ?? []).map(card => card.cardId);
  return (methodRefs ?? []).filter(ref => !cards.includes(ref)).map(ref => `方法卡 ${ref} 不在本次检索结果里，不能凭记忆引用`);
}

// 13.3 / DBW-20261026-RECOMMENDATION：把"方法建议"从自由文本里抽出来成结构化字段。
// 一条 recommendation = 本方向从某张本次检索到的方法卡里抽到的一条具体指引。它不是待验证命题
// （那是 hypothesis），不能被 PASS/REFUTE，只能被采纳/忽略；所以 id/statement 都不能与 hypothesis 撞。
// recommendations 是可选字段：旧 concept 不带它仍合法；一旦出现就逐条过下面这道门。
export function recommendationViolations({ concept, plan }) {
  const out = [];
  const recs = Array.isArray(concept?.recommendations) ? concept.recommendations : [];
  if (!recs.length) return out;
  const hypos = Array.isArray(concept?.hypotheses) ? concept.hypotheses : [];
  const methodRefs = new Set(concept?.methodRefs ?? []);
  const hypoIds = new Set(hypos.map(h => h?.hypothesisId).filter(Boolean));
  const hypoStatements = new Set(hypos.map(h => (h?.statement ?? '').trim()).filter(Boolean));
  const briefTaskIds = taskIdsOf(plan);
  const seenIds = new Set();
  for (const rec of recs) {
    const rid = rec?.recommendationId ?? '(missing-id)';
    if (!rec?.recommendationId) out.push(`recommendation 缺 recommendationId`);
    else if (seenIds.has(rid)) out.push(`recommendationId 重复：${rid}`);
    seenIds.add(rid);
    if (hypoIds.has(rid)) out.push(`recommendationId ${rid} 与 hypothesisId 撞名：建议不是待验证命题，不能共用 id`);
    if (!rec?.sourceCardId) out.push(`recommendation ${rid} 缺 sourceCardId`);
    else if (!methodRefs.has(rec.sourceCardId)) out.push(`recommendation ${rid} 的 sourceCardId=${rec.sourceCardId} 不在本方向 methodRefs 里：不能凭记忆引用方法卡`);
    if (!rec?.statement || !String(rec.statement).trim()) out.push(`recommendation ${rid} 缺 statement`);
    else if (hypoStatements.has(String(rec.statement).trim())) out.push(`recommendation ${rid} 的 statement 与某条 hypothesis 完全相同：同一句话不能既是待验证命题又是方法建议`);
    if (!rec?.rationale || !String(rec.rationale).trim()) out.push(`recommendation ${rid} 缺 rationale：方法卡是通用指引，缺理由就无法说明它为什么适用于本方向`);
    for (const tid of rec?.appliesToTaskIds ?? []) {
      if (!briefTaskIds.includes(tid)) out.push(`recommendation ${rid} 引用了 Brief 没有的 taskId=${tid}`);
    }
  }
  return out;
}

// Optional source classification is checked against the already verified retrieval.
export function sourceFactKindViolations({ plan, retrieval }) {
  const cards = new Set((retrieval?.cards ?? []).map(card => card.cardId));
  const violations = [];
  for (const source of plan?.sourceEvidence ?? []) {
    if (source.factKind === undefined) continue;
    if (!['user-fact', 'method-reference'].includes(source.factKind)) {
      violations.push(`sourceEvidence ${source.materialId} 的 factKind 非法：${JSON.stringify(source.factKind)}`);
    } else if (source.factKind === 'user-fact' && cards.has(source.materialId)) {
      violations.push(`sourceEvidence ${source.materialId} 是本次检索的方法卡，不能标记为 user-fact`);
    } else if (source.factKind === 'method-reference' && !cards.has(source.materialId)) {
      violations.push(`sourceEvidence ${source.materialId} 不在本次检索中，不能标记为 method-reference`);
    }
  }
  return violations;
}

function assertSourceFactKinds(plan, retrieval) {
  // Legacy inputs without classification keep their existing validation path.
  if (!(plan?.sourceEvidence ?? []).some(source => source.factKind !== undefined)) return;
  validateAgainst('design-plan.v1', plan, 'design-plan');
  const violations = sourceFactKindViolations({ plan, retrieval });
  if (violations.length) refuse(violations.join('；'));
}

export const directionViolations = ({ concept, plan, catalogue, retrieval }) => [
  ...taskSetViolations({ pagePlan: concept.pagePlan, plan }),
  ...vocabularyViolations({ pagePlan: concept.pagePlan, catalogue }),
  ...citationViolations({ sourceQuoteRefs: concept.sourceQuoteRefs, plan }),
  ...methodRefViolations({ methodRefs: concept.methodRefs, retrieval }),
  ...recommendationViolations({ concept, plan }),
];

/**
 * Binds a hypothesis to the layer that can answer it, or refuses the binding.
 *
 * `claimKind` is stated by the author and never inferred: a hypothesis that does not say what it claims is a
 * sentence, not a testable position. A `judgeBy` outside the subjects is refused too - a hypothesis bound to a
 * layer that answers for nothing could never be supported or refuted, and would sit "untested" forever while
 * looking like work still to do.
 */
export function assertHypothesisBinding(hypothesis) {
  const { hypothesisId, claimKind, judgeBy } = hypothesis ?? {};
  const at = `假设 ${hypothesisId ?? '?'}`;
  if (!CLAIM_KINDS.includes(claimKind)) {
    refuse(`${at} 没有声明 claimKind（只能是 ${CLAIM_KINDS.join('／')} 之一）：不说明它断言的是哪一类命题，就无从判断谁能回答它`, { hypothesisId, claimKind });
  }
  if (!JUDGING_SUBJECTS.includes(judgeBy)) {
    refuse(`${at} 绑定到 judgeBy=${String(judgeBy)}，它不是 ${JUDGING_SUBJECTS.join('／')} 之一`, { hypothesisId, judgeBy });
  }
  if (!CLAIM_KIND_JUDGES[claimKind].includes(judgeBy)) {
    refuse(`${at} 断言的是 ${claimKind}，只有 ${CLAIM_KIND_JUDGES[claimKind].join('／')} 能回答它，不能交给 ${judgeBy}`, { hypothesisId, claimKind, judgeBy });
  }
  // A runtime claim is answered by named assertions or not at all. Without this the layer's single overall
  // PASS would settle every interaction hypothesis the author happened to write, which is what happened once.
  if (hypothesis.assertedBy !== undefined && (!Array.isArray(hypothesis.assertedBy) || !hypothesis.assertedBy.length
    || hypothesis.assertedBy.some(name => typeof name !== 'string' || !name.trim()))) {
    refuse(`${at} 的 assertedBy 必须是非空字符串数组（每项是浏览器报告里一条断言的名字）`, { hypothesisId, assertedBy: hypothesis.assertedBy });
  }
  if (judgeBy !== 'runtime' && hypothesis.assertedBy !== undefined) {
    refuse(`${at} 绑到 ${judgeBy} 层却声明了 assertedBy：断言名字只有浏览器报告里才有，非 runtime 层无从核对`, { hypothesisId, judgeBy });
  }
  return hypothesis;
}
/**
 * Checks a retrieval record against itself.
 *
 * The rule this holds is the one a chain most easily breaks: a card has to come from a query that ran, and a
 * query that returned nothing has to be said out loud. Otherwise "we consulted the design knowledge" ends up
 * resting on whichever table someone remembered.
 */
/**
 * Checks a retrieval record against itself, and - when the caller supplies `identities` - against the engine
 * identities this installation actually has.
 *
 * `identities` maps an engine id to the content digest of the bytes that engine is made of (for the design
 * knowledge, the capability artefact's own contentDigest). Without that comparison a record could name any
 * digest, and "we cited the shipped tables" would be a string somebody typed; the pilot harness that produced
 * the record is not the same party as the party checking it.
 */
export function assertRetrieval(record, { identities = null, evidenceRoot = null } = {}) {
  validateAgainst('design-retrieval.v1', record, 'design-retrieval');
  if (!evidenceRoot) refuse('检索记录核对必须给出本次运行的证据目录：卡片与命中数要能从引擎原始输出重算，否则记录里写什么都是对的');
  if (!identities || typeof identities !== 'object') {
    // Opt-in identity checks are no check at all: a caller that omitted the map got the same PASS as one that
    // verified the knowledge base behind the answer.
    refuse(`检索记录核对必须给出引擎身份（{ 引擎id: 本安装里的内容摘要 }）：没有可比对的身份，记录声称读了哪份知识仍然是自报`, { retrievalId: record.retrievalId });
  }
  if (!Object.hasOwn(identities, record.engine.id)) {
    // Letting an unknown engine id slide is how "read from the knowledge installed here" becomes uncheckable:
    // renaming the engine would bypass the comparison entirely.
    refuse(`检索记录声称读的是引擎 ${record.engine.id}，但本安装给出的身份里没有它：没有身份可比对，这条出处就只是自报`,
      { retrievalId: record.retrievalId, engine: record.engine.id, known: Object.keys(identities) });
  }
  {
    const expected = identities[record.engine.id];
    if (record.engine.dataDigest !== expected) {
      refuse(`检索记录声称引擎 ${record.engine.id} 读的是 ${String(record.engine.dataDigest).slice(0, 12)}…，本安装里它的内容摘要是 ${String(expected).slice(0, 12)}…：出处必须是装在这里的那份知识`,
        { retrievalId: record.retrievalId, declared: record.engine.dataDigest, expected });
    }
  }
  const queryIds = record.queries.map(query => query.queryId);
  if (new Set(queryIds).size !== queryIds.length) refuse('检索记录里有重复的 queryId，卡片就无法唯一归属到一次查询', { retrievalId: record.retrievalId });
  const cardIds = record.cards.map(card => card.cardId);
  if (new Set(cardIds).size !== cardIds.length) refuse('检索记录里有重复的 cardId：一张卡在一份记录里只能有一个身份', { retrievalId: record.retrievalId });
  const ofQuery = id => record.queries.find(query => query.queryId === id) ?? null;
  const gapIds = record.gaps.map(gap => gap.queryId);
  if (new Set(gapIds).size !== gapIds.length) refuse('同一次查询在缺口里登记了两次', { retrievalId: record.retrievalId });
  for (const card of record.cards) {
    if (!ofQuery(card.queryId)) refuse(`方法卡 ${card.cardId} 声称来自查询 ${card.queryId}，这份记录里却没有那次查询`, { retrievalId: record.retrievalId, cardId: card.cardId });
  }
  for (const gap of record.gaps) {
    if (!ofQuery(gap.queryId)) refuse(`缺口登记指向未知查询 ${gap.queryId}`, { retrievalId: record.retrievalId });
  }
  // The engine's stdout is re-read, re-hashed and re-parsed here. Everything the record claims about a
  // query - that it hit, how many rows came back, which cards may be cited - becomes a fact about bytes
  // somebody else wrote, rather than about what this document asserts about itself.
  const originals = new Map();
  for (const query of record.queries) {
    const root = path.resolve(evidenceRoot);
    const target = path.resolve(root, query.raw.file);
    if (target !== root && !target.startsWith(root + path.sep)) refuse(`检索记录里查询 ${query.queryId} 的原始输出路径越出证据目录：${query.raw.file}`);
    if (!fs.existsSync(target)) refuse(`查询 ${query.queryId} 的引擎原始输出不存在：${query.raw.file}`, { queryId: query.queryId });
    const observed = sha256File(target);
    if (observed !== query.raw.sha256) {
      refuse(`查询 ${query.queryId} 的引擎原始输出与登记摘要不符（实测 ${observed.slice(0, 12)}… ≠ 登记 ${query.raw.sha256.slice(0, 12)}…）：原输出被换过，命中与卡片必须重算`, { queryId: query.queryId });
    }
    const text = fs.readFileSync(target, 'utf8');
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    const rows = Array.isArray(parsed?.results) ? parsed.results : null;
    if (query.outcome === 'HITS' && !rows) refuse(`查询 ${query.queryId} 记为 HITS，但它的引擎原始输出里没有结果集合可核对`, { queryId: query.queryId });
    if (rows && rows.length !== query.resultCount) {
      refuse(`查询 ${query.queryId} 登记命中 ${query.resultCount} 条，引擎原始输出里其实是 ${rows.length} 条：只改计数不会凭空多出一张可引用的卡`, { queryId: query.queryId, originalRows: rows.length });
    }
    originals.set(query.queryId, { parsed, rows });
  }
  for (const card of record.cards) {
    const rows = originals.get(card.queryId)?.rows ?? [];
    const identities = rows.flatMap(row => Object.entries(row)
      .filter(([key]) => /(^|[^a-z])(id|type|category)([^a-z]|$)/i.test(key))
      .map(([, value]) => value)
      .filter(value => typeof value === 'string' || typeof value === 'number'));
    // Whole values only. Matching a card against the stringified row let a one-character entityId ("e") claim
    // any row that contained that letter, which is how a card no query returned became citable.
    const values = rows.flatMap(row => Object.values(row)).filter(value => typeof value === 'string' || typeof value === 'number');
    const resolves = identities.some(value => slugOf(value) === card.cardId)
      || (card.entityId && values.some(value => String(value).trim().toLowerCase() === String(card.entityId).trim().toLowerCase()));
    if (!resolves) {
      refuse(`方法卡 ${card.cardId} 不在查询 ${card.queryId} 的引擎原始输出里：卡片必须由那次查询带回，不能凭记忆或从别处搬来`,
        { retrievalId: record.retrievalId, cardId: card.cardId, queryId: card.queryId, identities: identities.slice(0, 6) });
    }
  }
  for (const query of record.queries) {
    const kept = record.cards.filter(card => card.queryId === query.queryId).length;
    const gapRecorded = gapIds.includes(query.queryId);
    if (query.outcome === 'HITS') {
      if (typeof query.exitCode === 'number' && query.exitCode !== 0) {
        refuse(`查询 ${query.queryId} 的引擎退出码是 ${query.exitCode}，却记为 HITS：失败的进程不能同时给出命中`, { queryId: query.queryId, exitCode: query.exitCode });
      }
      if (!query.resultCount) refuse(`查询 ${query.queryId} 记为 HITS，resultCount 却是 0`, { queryId: query.queryId });
      if (!kept) refuse(`查询 ${query.queryId} 记为 HITS，却没有留下任何卡片`, { queryId: query.queryId });
      if (kept > query.resultCount) refuse(`查询 ${query.queryId} 留下了 ${kept} 张卡，却只报告命中 ${query.resultCount} 条`, { queryId: query.queryId });
      if (gapRecorded) refuse(`查询 ${query.queryId} 既有命中又登记了缺口，两者只能有一个`, { queryId: query.queryId });
    } else {
      if (typeof query.exitCode === 'number' && query.exitCode !== 0) {
        refuse(`查询 ${query.queryId} 的引擎退出码是 ${query.exitCode}，却记为 ${query.outcome}：失败的进程不能冒充"检索过且没有命中"（那是拒绝，应记 ERROR）`,
          { queryId: query.queryId, exitCode: query.exitCode, outcome: query.outcome });
      }
      if (!gapRecorded) refuse(`查询 ${query.queryId} 是 ${query.outcome}，却没有登记缺口：空结果必须说清是没命中还是失败了`, { queryId: query.queryId, outcome: query.outcome });
    }
  }
  return record;
}

/**
 * Assembles the concept set a run actually had, binding it to one Brief, one catalogue and one retrieval.
 *
 * The digests are computed here rather than passed in: a document that carried its own `catalogDigest` could
 * name any value, and the comparison it was supposed to guarantee would be between two claims instead of a
 * claim and what was really read.
 */
export function conceptSetOf({ setId, concepts, plan, catalogue, retrieval, identities, evidenceRoot }) {
  if (!setId) refuse('概念集必须有 setId：决策记录要靠它绑定自己据以选择的那一份方向');
  if (!plan?.planId) refuse('概念集必须由一份设计产物推导，否则方向可以声称回应任意需求');
  if (!retrieval) refuse('概念集必须绑定一次真实检索：没有检索记录，方法引用无从核对');
  assertRetrieval(retrieval, { identities, evidenceRoot });
  assertSourceFactKinds(plan, retrieval);
  if (!catalogue) refuse('概念集必须绑定所选 Pack 公布的目录，否则页型与配方的成员检查什么也没查');
  if (!identities || typeof identities !== 'object') refuse('概念集必须给出引擎身份的出处（{ 引擎id: 本安装里该内容摘要 }）：允许省略 identities，就等于允许检索记录自称读的是哪份知识');
  if (!evidenceRoot) refuse('概念集必须由本次运行的证据目录支撑：检索卡片与命中数要从引擎原始输出重算');
  const normalised = normalisedCatalogue(catalogue);
  return {
    schemaVersion: 'yondesign.concept-set/v1',
    setId,
    derivedFrom: {
      planId: plan.planId,
      packId: plan.routing?.packId ?? refuse('设计产物没有 routing.packId，概念集不知道该按哪个 Pack 的目录核对', { planId: plan.planId }),
      taskIds: sortedUnique(taskIdsOf(plan)),
      quoteSha256: sortedUnique(quoteDigestsOf(plan)),
      catalogDigest: digestOf(normalised),
      retrievalDigest: digestOf(retrieval),
    },
    concepts,
  };
}

const sha256File = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/**
 * Re-reads the original a verdict claims to come from: it has to exist, match its recorded digest, be a
 * self-consistent `validation-evidence/v1` document, and belong to the run it says it belongs to.
 *
 * This is the difference between "the chain wrote a PASS" and "a call that ran produced a PASS". The verdict
 * object is free-form JSON in a document anybody could hand-write, so nothing inside the document can settle
 * it - only the bytes Core wrote next to the run can, which is why the digest is recomputed here rather than
 * trusted, and why an evidence path outside this run's directory is a refusal rather than a convenience.
 */
// Deliberately not cached: the whole value of this check is re-hashing the file on every pass, and a cache
// keyed by the digest the document itself declares is exactly how an edited original slips through.
function boundOriginal({ evidenceRoot, ref, at }) {
  if (!ref?.file || !ref?.sha256 || !ref?.runId) {
    refuse(`${at} 记为结论却没有绑定原始证据（需要 file＋sha256＋runId）：没有原件的 PASS 只是文档里的一句话`, { at, evidence: ref ?? null });
  }
  const root = path.resolve(evidenceRoot);
  const target = path.resolve(root, ref.file);
  if (target !== root && !target.startsWith(root + path.sep)) refuse(`${at} 绑定的证据路径越出本次运行的证据目录：${ref.file}`, { at });
  if (!fs.existsSync(target)) refuse(`${at} 绑定的原始证据不存在：${ref.file}`, { at, file: ref.file });
  let observed = null;
  try { observed = sha256File(target); } catch (error) { refuse(`${at} 的原始证据读不出来：${error.message}`, { at }); }
  if (observed !== ref.sha256) {
    refuse(`${at} 的原始证据与登记摘要不符（实测 ${observed.slice(0, 12)}… ≠ 登记 ${ref.sha256.slice(0, 12)}…）：原件被改过，这个结论必须重做`,
      { at, observed, declared: ref.sha256 });
  }
  let parsed = null;
  try { parsed = JSON.parse(fs.readFileSync(target, 'utf8')); } catch (error) { refuse(`${at} 的原始证据不是合法 JSON：${error.message}`, { at }); }
  // 原件字节已在上面按登记摘要逐字核过；这里只在内存里把改名前的协议 id 与包标识升成新主名。
  upgradeSchemaIds(parsed);
  let doc = null;
  try { doc = verifyEvidence(parsed); } catch (error) { refuse(`${at} 的原始证据自身不自洽：${error.message}`, { at }); }
  if (doc.runId !== ref.runId) refuse(`${at} 的原始证据属于另一次运行（原件 ${doc.runId}，登记 ${ref.runId}）`, { at });
  anchorToProcessBytes({ doc, root, at, docFile: target });
  return doc;
}

/**
 * Lists the evidence documents in a run that were made against one design product.
 *
 * Only the file names and their recorded plan digest are read here - the digest is not trusted, it is compared
 * against what the direction itself declares and then re-checked through `boundOriginal`. The walk is bounded so
 * a huge directory cannot make the check quadratic, and a truncation is refused rather than ignored.
 */
/**
 * Lists the process receipts this run holds - the copies of what a capability call printed that the runner
 * wrote itself, outside the evidence directory the Pack wrote into.
 *
 * Like the original scan, this is a listing of the run, not of what the document chose to mention: a forger who
 * rewrites the summary, the Pack's own stdout and the call record consistently still has to have kept the third
 * copy truthful, and cannot make it disappear from this check by deleting it.
 */
function processReceipts(evidenceRoot, limit = 400) {
  const root = path.resolve(evidenceRoot);
  const found = [];
  let seen = 0;
  const walk = directory => {
    let entries = [];
    try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.isFile() || !/\.stdout\.log$/.test(entry.name)) continue;
      seen += 1;
      if (seen > limit) refuse(`本次运行的进程回执超过 ${limit} 份，无法逐一核对：请收窄运行目录或提高上限`);
      found.push(path.relative(root, full).split(path.sep).join('/'));
    }
  };
  walk(root);
  return found;
}

/**
 * Every bound original has to be backed by an independent reading of the call that produced it.
 *
 * The digest is recomputed, the file has to be an envelope naming that very original, and what the process
 * answered for each layer has to match the document the verdict cites - so a summary edited after the fact is
 * contradicted by bytes nobody else reads.
 */
function assertReceiptsBackOriginals({ concept, evidenceRoot, at }) {
  const originals = (concept.verification.originals ?? []).map(row => row?.file).filter(Boolean);
  if (!originals.length) return;
  const receipts = processReceipts(evidenceRoot);
  if (!receipts.length) {
    refuse(`${at} 绑了 ${originals.length} 份原件，本次运行却没有留下任何进程回执：结论只有汇总，没有第二份读数可对账`,
      { conceptId: concept.conceptId, originals: originals.slice(0, 4) });
  }
  // Every receipt that names a document is kept, not the last one seen: a second, agreeing copy adds nothing,
  // while a forged copy that contradicts the truthful one has to be felt as a contradiction. Overwriting here
  // would let an attacker silence the real reading by dropping a friendlier file beside it - which is exactly
  // what a later review reproduced.
  const covering = new Map();
  const seenReceipts = new Set();
  const root = path.resolve(evidenceRoot);
  for (const file of receipts) {
    let envelope = null;
    try { envelope = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')); } catch { continue; }
    // The envelope may name its document as an absolute path (what Core prints), as a path relative to the
    // receipt's own directory, or as a bare name - a worked sample that carried somebody's checkout path would
    // be unusable anywhere else. All three resolve to the same file inside this run.
    const named = (() => {
      const value = envelope?.evidenceFile;
      if (!value) return null;
      const candidates = path.isAbsolute(value)
        ? [path.relative(root, value)]
        : [path.relative(root, path.resolve(path.dirname(path.join(root, file)), value)), path.relative(root, path.resolve(root, value))];
      const hit = candidates.map(entry => entry.split(path.sep).join('/')).find(entry => entry && !entry.startsWith('..') && fs.existsSync(path.join(root, entry)));
      return hit ?? null;
    })();
    // Where a caller recorded the command, the receipt has to be the bytes that recorder saw. It is a second
    // instrument, written by different code with argv and duration beside it, and it is what makes "just edit
    // the log" a detectable act rather than an undetectable one.
    const recorder = path.join(path.dirname(path.join(root, file)), path.basename(file).replace(/\.stdout\.log$/, '.command.json'));
    if (fs.existsSync(recorder)) {
      const recorded = (() => { try { return JSON.parse(fs.readFileSync(recorder, 'utf8')); } catch { return null; } })();
      if (recorded?.stdoutSha256 && recorded.stdoutSha256 !== sha256File(path.join(root, file))) {
        refuse(`${at} 的回执（${file}）与命令回执记下的输出摘要不符（记录 ${String(recorded.stdoutSha256).slice(0, 12)}… ≠ 实测 ${sha256File(path.join(root, file)).slice(0, 12)}…）：读数被改过`,
          { conceptId: null, file, recorder: path.basename(recorder) });
      }
      if (recorded && recorded.kind && recorded.kind !== 'exit') {
        refuse(`${at} 的回执（${file}）来自一次 ${recorded.kind}（超时或信号）而不是正常退出：那种调用不能给结论作证`,
          { conceptId: null, file, kind: recorded.kind });
      }
    }
    if (!named) continue;
    seenReceipts.add(file);
    const row = covering.get(named) ?? { readings: [] };
    row.readings.push({ file, envelope });
    covering.set(named, row);
  }
  // The declared list is checked against the directory rather than trusted: dropping it, or leaving a stale
  // digest behind, must not be a silent no-op.
  for (const row of concept.verification.processReceipts ?? []) {
    if (!row?.file) continue;
    if (!seenReceipts.has(row.file)) {
      refuse(`${at} 登记的回执 ${row.file} 不在本次运行的证据目录里：登记一份不存在的读数等于没登记`,
        { conceptId: concept.conceptId, receipt: row.file });
    }
    if (row.sha256 && sha256File(path.join(root, row.file)) !== row.sha256) {
      refuse(`${at} 登记的回执 ${row.file} 与它自己的摘要不符：回执被改过`,
        { conceptId: concept.conceptId, receipt: row.file });
    }
  }
  // Only the readings that speak about *this* direction's documents are its business - the evidence directory
  // is shared by every direction in the run, and demanding another direction's receipt here would refuse a
  // well-formed set for the wrong reason.
  const unregistered = [...seenReceipts].filter(file => covering.has(file) && !(concept.verification.processReceipts ?? []).some(row => row?.file === file));
  if (unregistered.length) {
    refuse(`${at} 的证据目录里有 ${unregistered.length} 份关于本方向原件的回执（${unregistered.slice(0, 3).join('、')}）没有登记在 verification.processReceipts：读了就得说`,
      { conceptId: concept.conceptId, unregistered: unregistered.slice(0, 6) });
  }
  for (const file of originals) {
    const receipt = covering.get(file);
    const readings = receipt?.readings ?? [];
    if (readings.length > 1) {
      const shape = entry => JSON.stringify({
        overall: entry.envelope?.overall?.status ?? null,
        runId: entry.envelope?.runId ?? null,
        capability: entry.envelope?.capability ?? entry.envelope?.data?.capability ?? null,
        gates: Object.fromEntries(Object.entries(entry.envelope?.data?.gates ?? {}).map(([name, gate]) => [name, gate?.status ?? null])),
      });
      const distinct = [...new Set(readings.map(shape))];
      if (distinct.length > 1) {
        refuse(`${at} 的原件 ${file} 有两份互相矛盾的进程回执（${readings.map(entry => entry.file).join(' 与 ')}）：同一份产物不能被两次不同的读数担保，先解决冲突再来记录结论`,
          { conceptId: concept.conceptId, file, readings: readings.map(entry => entry.file) });
      }
    }
    if (!receipt) {
      refuse(`${at} 的原件 ${file} 没有对应的进程回执（运行目录里有 ${receipts.length} 份 *.stdout.log，没有一份指向它）：删掉回执不能把跑过的结论变成只有汇总`,
        { conceptId: concept.conceptId, file, receipts: receipts.slice(0, 4) });
    }
    const { file: receiptFile, envelope } = readings[0];
    // The receipt also carries what the run computed overall from the layers as they really were. A forged
    // layer is normally recomputed into a matching `overall` inside the document, but this copy was written by
    // the caller at the time, and its overall still says the run was only partial.
    const documented = (() => {
      try { return JSON.parse(fs.readFileSync(path.join(path.resolve(evidenceRoot), file), 'utf8')); } catch { return null; }
    })();
    if (envelope?.runId && documented?.runId && envelope.runId !== documented.runId) {
      refuse(`${at} 的回执（${receiptFile}）记的是 ${envelope.runId} 那次调用，原件却是 ${documented.runId}：跨运行的读数不能给这次结论作证`,
        { conceptId: concept.conceptId, file, receiptFile });
    }
    const receiptOverall = envelope?.overall?.status ?? null;
    const documentOverall = documented?.overall?.status ?? null;
    if (documentOverall && !receiptOverall) {
      refuse(`${at} 的原件 ${file} 写着整体结论 ${documentOverall}，回执（${receiptFile}）却没带 overall：缺一项比对不是通过，是把这项检查跳过`,
        { conceptId: concept.conceptId, file, receiptFile });
    }
    if (receiptOverall && documentOverall && receiptOverall !== documentOverall) {
      refuse(`${at} 的原件 ${file} 把整体结论写成 ${documentOverall}，进程回执（${receiptFile}）里那次运行算出的是 ${receiptOverall}：要改结论，就得连进程当时留下的那份读数一起改`,
        { conceptId: concept.conceptId, file, receiptFile, receiptOverall, documentOverall });
    }
    for (const name of GATE_NAMES) {
      const fromReceipt = envelope?.data?.gates?.[name]?.status ?? null;
      const inOriginal = concept.verification.gates?.[name]?.evidence?.file === file ? concept.verification.gates?.[name]?.status ?? null : null;
      if (inOriginal && ['PASS', 'FAIL'].includes(fromReceipt) && inOriginal !== fromReceipt) {
        refuse(`${at} 的 ${name} 层记为 ${inOriginal}，进程回执（${receiptFile}）里那次调用答的是 ${fromReceipt}`,
          { conceptId: concept.conceptId, layer: name, receiptFile });
      }
      if (inOriginal && !['PASS', 'FAIL', null].includes(fromReceipt) && ['PASS', 'FAIL'].includes(inOriginal)) {
        refuse(`${at} 的 ${name} 层记为 ${inOriginal}，进程回执（${receiptFile}）里那次调用对 ${name} 层没有结论`,
          { conceptId: concept.conceptId, layer: name, receiptFile });
      }
      // `runtime` is the one layer no other party can compute: it is what an external executor did. So the
      // copy of that call's output has to have answered it - a document claiming the browser passed, bound to
      // a reading that says nothing about a browser, is the forgery this whole chain exists to stop.
      if (name === 'runtime' && ['PASS', 'FAIL'].includes(inOriginal) && fromReceipt === null) {
        refuse(`${at} 把 runtime 层记为 ${inOriginal}，可这次调用的进程回执（${receiptFile}）里根本没有 runtime 层的读数：没有执行过的层不能由汇总文档替它下结论`,
          { conceptId: concept.conceptId, layer: name, receiptFile });
      }
      const echoed = envelope?.gates?.[name]?.status ?? null;
      if (inOriginal && echoed && echoed !== inOriginal) {
        refuse(`${at} 的 ${name} 层与回执里同一次调用的记录不符（回执汇总写 ${echoed}，结论写 ${inOriginal}）`,
          { conceptId: concept.conceptId, layer: name, receiptFile });
      }
    }
  }
}

function originalsForPlan(evidenceRoot, planSha256, limit = 400) {
  const root = path.resolve(evidenceRoot);
  const found = [];
  let seen = 0;
  // Deliberately not memoised: a run directory can gain or lose documents between two checks in one process,
  // and a stale listing would let an uncited original look cited.
  const walk = directory => {
    let entries = [];
    try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.isFile() || !/\.evidence\.json$/.test(entry.name)) continue;
      seen += 1;
      if (seen > limit) refuse(`证据目录里的原件超过 ${limit} 份，无法核对"跑过的调用都要登记"：请把本次运行的证据收窄或提高上限`);
      let parsed = null;
      try { parsed = JSON.parse(fs.readFileSync(full, 'utf8')); } catch { continue; }
      if (parsed?.schemaVersion === EVIDENCE_SCHEMA && parsed?.inputs?.designPlanSha256 === planSha256) {
        found.push(path.relative(root, full).split(path.sep).join('/'));
      }
    }
  };
  walk(root);
  return found.sort();
}

/**
 * Ties an evidence document to the bytes the process itself wrote.
 *
 * A document is only self-consistent until somebody edits it: re-hashing it after the edit makes the binding
 * agree with the file while the file agrees with nothing. So the recorded response digest is compared against
 * the Pack's stored stdout, and the layers the Pack actually answered are compared against what that stdout
 * says - which turns "rewrite one field in the summary" into "forge the Pack's raw response as well".
 */
function anchorToProcessBytes({ doc, root, at, docFile }) {
  const calls = (doc.capabilityCalls ?? []);
  if (calls.length > 1) {
    refuse(`${at} 的原件登记了 ${calls.length} 次能力调用：一份原件只能说一次调用，多次调用必须各留各的原件`, { at, count: calls.length });
  }
  const call = calls[0] ?? null;
  // No silent exits below: an original that cannot be tied to the bytes a process wrote is a document somebody
  // typed, however self-consistent it is. The worked samples used to sit exactly in this gap (`logPaths: []`,
  // a placeholder response digest), which is why inventing a document could certify a whole direction.
  if (!call) refuse(`${at} 的原件没有登记任何能力调用：它不是调用记录，不能作证`, { at });
  if (!call.responseSha256) {
    // 空摘要通常不是有人篡改，而是那次调用根本没跑完（超时／被杀／没退出码）。
    // 只说"没有登记响应摘要"会把人引向伪造排查，而真正的事故记录里写着 kind=timeout。
    // 成功哨兵按 Core 实际登记的值得来：原件里写的是 'PASS'（信封里的 status），不是 'OK'——
    // 拿 'OK' 当哨兵会把一次正常的 PASS 原件错指成"调用没成功"，正好是这次修复想消掉的那类误导。
    const succeeded = call.status === 'PASS' || call.status === 'OK';
    const cause = succeeded
      ? '调用状态自称通过却没有响应摘要（要么是被抹掉的字节，要么是登记漏了这一项）'
      : `那次调用本身没成功（status=${call.status ?? '未登记'}，exitCode=${call.exitCode === null || call.exitCode === undefined ? '无（进程被终止或没返回）' : call.exitCode}）`;
    refuse(`${at} 的原件没有登记响应摘要（responseSha256 为空）：${cause}——没有可比对的字节，结论无从 anchored`, { at, status: call.status ?? null, exitCode: call.exitCode ?? null });
  }
  const logs = (call.logPaths ?? []).filter(Boolean);
  if (!logs.length) refuse(`${at} 的原件没有留下任何进程日志指针：一份凭空撰写的自洽文档不是证据`, { at });
  for (const log of logs) {
    if (path.isAbsolute(log) && !log.startsWith(root + path.sep)) {
      refuse(`${at} 的原件指向一份证据目录之外的进程日志：${log}`, { at, log });
    }
  }
  const stdout = logs.find(log => /\.stdout\.json$/.test(log));
  if (!stdout) refuse(`${at} 的原件没有登记 Pack 的标准输出（*.stdout.json）：无输出可比对，就不能算跑过`, { at });
  // Absolute paths are what Core writes, but a run must stay re-checkable after it is copied or mounted
  // elsewhere: fall back to the document's own directory, which is where Core put both files.
  const candidates = [path.resolve(root, stdout), path.resolve(path.dirname(docFile), path.basename(stdout))];
  const target = candidates.find(candidate => fs.existsSync(candidate));
  if (!target) refuse(`${at} 的原件登记的进程标准输出读不到：${stdout}`, { at });
  const observed = sha256File(target);
  if (observed !== call.responseSha256) {
    refuse(`${at} 的原件登记的响应摘要与它自己留下的标准输出不符（实测 ${observed.slice(0, 12)}… ≠ 登记 ${String(call.responseSha256).slice(0, 12)}…）：这份结论被改过`,
      { at, observed, declared: call.responseSha256 });
  }
  let envelope = null;
  try { envelope = JSON.parse(fs.readFileSync(target, 'utf8')); } catch (error) {
    refuse(`${at} 的进程标准输出不是合法 JSON：${error.message}`, { at });
  }
  // The runner writes a second record of the same process. Two documents that both claim to describe one call
  // have to agree about the request, the response and the exit - rewriting only the summary is what a forger
  // finds easiest.
  // 调用记录的位置**优先顺原件自己登记的指针**走（`capabilityCalls[0].callRecord`，由 Core 从那次调用抄进来）；
  // 没有这一格才回落到"把 stdout 的名字换个后缀"那一套推导。回落之所以存在：历史原件里没有指针，
  // 而推导这一步正是这份文档此前唯一能到达那份记录的途径——预算（`budgetMs`／`budgetSource`）、进程 kind
  // 与原始退出码只写在那份记录里，顺证据却走不到（评审批 B P1-1）。指针被登记却读不到＝拒，
  // 不许静默回落到推导（那等于让一根假指针白指）。
  const declared = call.callRecord ?? null;
  let recordFile = null;
  if (declared === null) {
    recordFile = path.resolve(path.dirname(target), path.basename(target).replace(/\.stdout\.json$/, '.call.json'));
  } else {
    const pointer = String(declared.path ?? '');
    if (!pointer) refuse(`${at} 的原件登记了调用记录指针却没有路径：一根走不到的指针不算留痕`, { at });
    const inside = dir => dir === root || dir.startsWith(`${root}${path.sep}`) || dir === path.dirname(docFile) || dir.startsWith(`${path.dirname(docFile)}${path.sep}`);
    const direct = [path.resolve(root, pointer), path.resolve(path.dirname(docFile), pointer)];
    // 回落按 basename 再解一次：一次运行的证据目录常被整棵拷走或另挂新位置重验，而 Core 写的是绝对路径，
    // 原样解就会指向旧位置（stdout 那一处早就做了同样的回落）。少了它，"搬树重验"这个正常动作会被判成越界——假红。
    const fallback = [path.resolve(root, path.basename(pointer)), path.resolve(path.dirname(docFile), path.basename(pointer))];
    const usable = [...direct, ...fallback].filter(inside).find(candidate => fs.existsSync(candidate));
    if (usable) {
      recordFile = usable;
    } else if (direct.some(inside)) {
      // 指针落在本次目录内却读不到：现场被抹掉了。
      refuse(`${at} 的原件登记的调用记录指针指向一份盘上读不到的文件：${direct.find(inside)}`, { at, pointer });
    } else {
      // 指针指向目录之外，且本次目录内也没有同名文件：不能为了容忍搬家去读那一份。
      refuse(`${at} 的原件把调用记录指针指到证据目录之外：${pointer}`, { at, pointer });
    }
    if (declared.sha256) {
      const observed = sha256File(recordFile);
      if (observed !== declared.sha256) {
        refuse(`${at} 的原件登记的调用记录摘要与指针指向的字节不符（登记 ${String(declared.sha256).slice(0, 12)}…｜实测 ${observed.slice(0, 12)}…）：这份结论被改过`,
          { at, observed, declared: declared.sha256 });
      }
    }
  }
  if (fs.existsSync(recordFile)) {
    const record = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
    if (record.stdoutSha256 !== call.responseSha256) {
      refuse(`${at} 的调用记录（${path.basename(recordFile)}）里的输出摘要与原件登记的响应摘要不符（记录 ${String(record.stdoutSha256).slice(0, 12)}… ≠ 原件 ${String(call.responseSha256).slice(0, 12)}…）`, { at });
    }
    if (record.requestSha256 && call.requestSha256 && record.requestSha256 !== call.requestSha256) {
      refuse(`${at} 的调用记录与原件对不上同一次请求（记录 ${String(record.requestSha256).slice(0, 12)}… ≠ 原件 ${String(call.requestSha256).slice(0, 12)}…）`, { at });
    }
    if (record.exitCode !== null && call.exitCode !== null && Number(record.exitCode) !== Number(call.exitCode)) {
      refuse(`${at} 的调用记录退出码 ${record.exitCode} 与原件登记的 ${call.exitCode} 不符`, { at });
    }
  }
  for (const name of GATE_NAMES) {
    if (name === 'core') continue;
    const fromPack = envelope?.data?.gates?.[name]?.status ?? null;
    const recorded = doc.gates?.[name]?.status ?? null;
    if (['PASS', 'FAIL'].includes(fromPack) && recorded !== fromPack) {
      refuse(`${at} 的原件把 ${name} 层写成 ${recorded ?? '缺失'}，Pack 当次实际回答的是 ${fromPack}：结论要跟进程的真实输出一致`, { at, fromPack, recorded });
    }
    if (!['PASS', 'FAIL'].includes(fromPack) && ['PASS', 'FAIL'].includes(recorded)) {
      refuse(`${at} 的原件把 ${name} 层写成 ${recorded}，可那次调用的原始输出里 ${name} 层根本没有结论${fromPack ? `（Pack 给的是 ${fromPack}）` : ''}：没答过的层不能由汇总文档替它下结论`,
        { at, fromPack, recorded });
    }
  }
  // Coverage and delivery are the two facts the Pack states in numbers, and they travel in the same stdout the
  // document was assembled from. Without this comparison a summary could rename the delivered bytes, or move a
  // task from matched to gaps, and every digest would still line up.
  const claims = doc.claims ?? null;
  const data = envelope?.data ?? null;
  if (claims?.coverage) {
    const fromPack = data?.coverage ?? null;
    if (!fromPack) refuse(`${at} 的原件登记了覆盖结论，可 Pack 的原始输出里没有 data.coverage 可比对`, { at });
    const lists = [['matched', claims.coverage.matched, fromPack.matched], ['gaps', claims.coverage.gaps, fromPack.gaps]];
    for (const [list, own, real] of lists) {
      if (sortedUnique(own ?? []).join('|') !== sortedUnique(real ?? []).join('|')) {
        refuse(`${at} 的原件把覆盖的 ${list} 写成 ${JSON.stringify(own ?? [])}，Pack 原始输出里是 ${JSON.stringify(real ?? [])}`, { at, list });
      }
    }
  }
  if (claims?.delivery) {
    if (!data?.manifestSha256) refuse(`${at} 的原件登记了交付摘要，可 Pack 的原始输出里没有 data.manifestSha256 可比对`, { at });
    if (claims.delivery.manifestSha256 !== data.manifestSha256) {
      refuse(`${at} 的原件把交付摘要写成 ${String(claims.delivery.manifestSha256).slice(0, 12)}…，Pack 原始输出里是 ${String(data.manifestSha256).slice(0, 12)}…：交付字节由那次调用决定，不由这份文档决定`, { at });
    }
    if (data.delivery && claims.delivery.directory && path.resolve(claims.delivery.directory) !== path.resolve(data.delivery)) {
      refuse(`${at} 的原件说交付在 ${claims.delivery.directory}，Pack 说的是 ${data.delivery}`, { at });
    }
    // The last line of defence is the delivered directory itself: a summary with its own stdout and record
    // rewritten is still caught when the manifest it names does not hash that way - or is not there at all.
    const directory = claims.delivery.directory;
    if (!directory) refuse(`${at} 的原件登记了交付摘要却没说交付在哪：无从核对字节`, { at });
    const here = path.resolve(root, directory);
    if (here !== root && !here.startsWith(root + path.sep)) {
      refuse(`${at} 的交付目录在本次运行的证据目录之外（${directory}）：字节无法核对，就不算交付`, { at, directory });
    }
    const manifestPath = path.join(here, 'delivery-manifest.json');
    if (!fs.existsSync(manifestPath)) {
      refuse(`${at} 说交付在 ${directory}，可那份交付里没有 delivery-manifest.json：没有清单，就没有可比对的字节`, { at, directory });
    }
    const manifestDigest = sha256File(manifestPath);
    if (manifestDigest !== claims.delivery.manifestSha256) {
      refuse(`${at} 的交付摘要与交付目录里的清单不符（实测 ${manifestDigest.slice(0, 12)}… ≠ 原件 ${String(claims.delivery.manifestSha256).slice(0, 12)}…）：所谓交付不是那批字节`,
        { at, observed: manifestDigest });
    }
  }
  if (data?.coverage && !claims?.coverage) refuse(`${at} 的 Pack 原始输出里有覆盖结论，原件却没登记 claims.coverage`, { at });
  if (data?.manifestSha256 && !claims?.delivery) refuse(`${at} 的 Pack 原始输出里有交付摘要，原件却没登记 claims.delivery`, { at });
}

/**
 * Re-reads the design product this direction says it built.
 *
 * `planSha256` on its own is a field the same author writes, so a direction the product refused could be
 * re-dressed as a delivered one by copying another direction's digest. The digest only counts when a file
 * inside this run's evidence directory hashes to it *and* names this direction.
 */
export function assertPlanProduct({ concept, evidenceRoot }) {
  if (!concept.planSha256) {
    if (concept.planFile) refuse(`方向 ${concept.conceptId} 写了 planFile 却没有 planSha256：产物在盘上，摘要却留空？`);
    return null;
  }
  const at = `方向 ${concept.conceptId} 的设计产物`;
  if (!concept.planFile) {
    refuse(`${at} 只给了摘要 ${String(concept.planSha256).slice(0, 12)}…，没有 planFile：摘要必须由一份能从证据目录里读回来的产物支撑，不能是一个自报字段`, { at });
  }
  const root = path.resolve(evidenceRoot);
  const target = path.resolve(root, concept.planFile);
  if (target !== root && !target.startsWith(root + path.sep)) refuse(`${at} 的路径越出本次运行的证据目录：${concept.planFile}`, { at });
  if (!fs.existsSync(target)) refuse(`${at} 不在证据目录里：${concept.planFile}`, { at, file: concept.planFile });
  const observed = sha256File(target);
  if (observed !== concept.planSha256) {
    refuse(`${at} 与登记摘要不符（实测 ${observed.slice(0, 12)}… ≠ 登记 ${String(concept.planSha256).slice(0, 12)}…）：产物被改过，方向结论必须重做`, { at, observed });
  }
  let document = null;
  try { document = JSON.parse(fs.readFileSync(target, 'utf8')); } catch (error) { refuse(`${at} 不是合法 JSON：${error.message}`, { at }); }
  try { validateAgainst('design-plan.v1', document, 'design-plan'); } catch (error) {
    refuse(`${at}（${concept.planFile}）不是合法的 design-plan/v1 产物：${error.message}。一句"提到了方向名"不能顶替一份真正的设计产物`, { at });
  }
  const named = document.conceptId === concept.conceptId
    || (document.decisions ?? []).some(entry => entry.decisionId === `concept-${concept.conceptId}`);
  if (!named) {
    refuse(`${at}（${concept.planFile}）里没有本方向的标识：它要么属于另一个方向，要么根本没按这份产物构建；把别处的摘要抄过来不算证明`, { at });
  }
  return document;
}

/**
 * Binds one PASS/FAIL verdict - a gate layer, or the delivery comparison - to the original that produced it.
 *
 * `claims` (what the Pack said about coverage and about the bytes it delivered) is copied into the evidence
 * document by Core, so a coverage or delivery verdict is compared against a recording made at the time of the
 * call instead of against whatever the chain remembers.
 */
export function assertVerdictEvidence({ concept, name, evidenceRoot, packId, packDigests = null }) {
  const gate = concept.verification?.gates?.[name];
  const at = `方向 ${concept.conceptId} 的 ${name} 结论`;
  const doc = boundOriginal({ evidenceRoot, ref: gate.evidence, at });
  if (packId && !doc.inputs?.packId) {
    refuse(`${at} 绑定的原件没有登记它是哪个 Pack 的调用：无从证明结论来自所选产品`, { at });
  }
  if (packId && doc.inputs?.packId && doc.inputs.packId !== packId) {
    refuse(`${at} 的证据来自另一个 Pack 的调用：原件是 ${doc.inputs.packId}`, { at, evidencePack: doc.inputs.packId });
  }
  if (packDigests && doc.inputs?.packId && Object.hasOwn(packDigests, doc.inputs.packId)) {
    const installed = packDigests[doc.inputs.packId];
    if (doc.inputs.packContentDigest !== installed) {
      refuse(`${at} 的原件写的是 ${doc.inputs.packId}@${String(doc.inputs.packContentDigest).slice(0, 12)}…，本安装里这个 Pack 的内容摘要其实是 ${String(installed).slice(0, 12)}…：结论不能来自另一版产品`,
        { at, installed });
    }
  }
  // A direction that never produced its own design product (refused before the build) has nothing for an
  // original to match, so any verdict attributed to it came from somewhere else.
  if (!concept.planSha256) refuse(`${at} 记为 ${gate.status}，但这个方向没有自己的设计产物摘要（planSha256 为空）：它没有产出过可核对的产物，结论无从属于它`, { at });
  if (!doc.inputs?.designPlanSha256) refuse(`${at} 绑定的原件没有登记设计产物摘要：那次调用不是对着本方向的产物做的（catalog 一类的调用就是这样），不能充当方向的结论`, { at });
  if (doc.inputs.designPlanSha256 !== concept.planSha256) {
    refuse(`${at} 的证据不是这份方向产物的证据（原件设计产物摘要 ${String(doc.inputs.designPlanSha256).slice(0, 12)}… ≠ 本方向 ${String(concept.planSha256).slice(0, 12)}…）：跨方向借用结论同样是被否证的做法`,
      { at, evidencePlanSha256: doc.inputs.designPlanSha256 });
  }
  const call = doc.capabilityCalls?.[0] ?? null;
  if (GATE_NAMES.includes(name)) {
    const original = doc.gates?.[name]?.status ?? null;
    if (original !== gate.status) refuse(`${at} 记为 ${gate.status}，原件里 ${name} 层是 ${original ?? '没有结论'}`, { at, original });
    if (gate.status === 'PASS' && !(call && call.exitCode === 0 && call.status === 'PASS')) {
      refuse(`${at} 记为 PASS，但原件显示该次调用并未成功执行（status ${call?.status ?? '无'}／exit ${String(call?.exitCode ?? '无')}）`, { at });
    }
    return doc;
  }
  if (name !== 'delivery') refuse(`${at} 不属于可绑定的结论类型（四层门禁或 delivery）`, { at });
  if (gate.evidence?.claim !== 'delivery') refuse(`${at} 必须声明 claim=delivery，才能核对它绑的是哪一类原件结论`, { at });
  // A delivery PASS means "bytes were produced", which is a fact about a call that ran - not about a document
  // that happens to remember a digest from an earlier attempt.
  if (gate.status === 'PASS' && !(call && call.exitCode === 0 && call.status === 'PASS')) {
    refuse(`${at} 记为 PASS，但原件显示该次生成交付的调用并未成功执行（status ${call?.status ?? '无'}／exit ${String(call?.exitCode ?? '无')}）`, { at });
  }
  const recorded = doc.claims?.delivery ?? null;
  if (!recorded) refuse(`${at} 记为 ${gate.status}，但原件里没有交付结论可核对：Core 只在调用真的产出交付摘要时才登记`, { at });
  if (gate.evidence?.deliverySha256 !== recorded.manifestSha256) {
    refuse(`${at} 登记的交付摘要与原件不符（原件 ${String(recorded.manifestSha256).slice(0, 12)}… ≠ 文档 ${String(gate.evidence.deliverySha256).slice(0, 12)}…）`, { at });
  }
  return doc;
}

/**
 * A coverage verdict is bound the same way, but hangs off the hypothesis rather than a gate layer: `adapt`
 * answers it, and the answer is the matched/gap lists Core copied into the evidence original.
 */
export function assertCoverageEvidence({ concept, hypothesis, evidenceRoot, packId, packDigests = null, taskIds = null }) {
  const at = `方向 ${concept.conceptId} 的假设 ${hypothesis.hypothesisId}（coverage）`;
  const doc = boundOriginal({ evidenceRoot, ref: hypothesis.evidence, at });
  if (packId && !doc.inputs?.packId) refuse(`${at} 绑定的原件没有登记所属 Pack`, { at });
  if (packId && doc.inputs?.packId && doc.inputs.packId !== packId) refuse(`${at} 的证据来自另一个 Pack 的调用`, { at });
  if (packDigests && doc.inputs?.packId && Object.hasOwn(packDigests, doc.inputs.packId) && doc.inputs.packContentDigest !== packDigests[doc.inputs.packId]) {
    refuse(`${at} 的原件所属 Pack 版本与本安装不一致`, { at });
  }
  if (!concept.planSha256) refuse(`${at} 记为 ${hypothesis.status}，但方向没有自己的设计产物摘要：覆盖结论无从属于它`, { at });
  if (!doc.inputs?.designPlanSha256) refuse(`${at} 绑定的原件没有登记设计产物摘要：那次调用不是对着本方向的产物做的`, { at });
  if (doc.inputs.designPlanSha256 !== concept.planSha256) {
    refuse(`${at} 的证据不是这份方向产物的证据`, { at });
  }
  const call = doc.capabilityCalls?.[0] ?? null;
  if (call?.capability !== 'adapt') refuse(`${at} 绑定的原件不是 adapt 调用，覆盖结论无从核对`, { at });
  // A coverage answer from a call that did not complete is not an answer: the adapt process could have died
  // after printing half a report.
  if (!(call.exitCode === 0 && call.status === 'PASS')) {
    refuse(`${at} 记为 ${hypothesis.status}，但原件显示那次 adapt 调用并未成功执行（status ${call.status ?? '无'}／exit ${String(call.exitCode ?? '无')}）`, { at });
  }
  const recorded = doc.claims?.coverage ?? null;
  if (!recorded) refuse(`${at} 记为 ${hypothesis.status}，但原件里没有覆盖结论可核对`, { at });
  const own = concept.verification?.coverage ?? null;
  if (!own) refuse(`${at} 有判定却没有 verification.coverage`, { at });
  const same = sortedUnique(recorded.matched).join('|') === sortedUnique(own.matched ?? []).join('|')
    && sortedUnique(recorded.gaps).join('|') === sortedUnique(own.gaps ?? []).join('|');
  if (!same) refuse(`${at} 与原件的覆盖结论不符：原件 matched=${JSON.stringify(recorded.matched)} gaps=${JSON.stringify(recorded.gaps)}`, { at });
  // An empty matched/gap pair is not automatically "everything covered": the names have to be this Brief's
  // tasks, or the answer is about some other requirement set.
  if (taskIds) {
    const known = new Set(taskIds);
    const foreign = [...sortedUnique(recorded.matched), ...sortedUnique(recorded.gaps)].filter(name => !known.has(name));
    if (foreign.length) refuse(`${at} 的覆盖结论里出现不属于这份 Brief 的任务：${foreign.join('、')}（Brief 的任务表是 ${taskIds.join('、')}）`, { at, foreign });
    const overlap = sortedUnique(recorded.matched).filter(name => (recorded.gaps ?? []).includes(name));
    if (overlap.length) refuse(`${at} 的同一个任务既算覆盖又算缺口：${overlap.join('、')}`, { at, overlap });
    if (!recorded.matched.length && !recorded.gaps.length) refuse(`${at} 记为 ${hypothesis.status}，而原件的覆盖结论两个名单都是空的：什么都没查不能算查过`, { at });
  }
  const derived = recorded.gaps.length ? 'FAIL' : 'PASS';
  const expected = hypothesis.status === 'supported' ? 'PASS' : 'FAIL';
  if (derived !== expected) refuse(`${at} 记为 ${hypothesis.status}，而原件的覆盖结论只能是 ${derived}`, { at, derived });
  return doc;
}

/**
 * Validates a concept set, and cross-checks every direction against the sources it claims to answer.
 *
 * The context is required, not optional: without the Brief, the catalogue and the retrieval record there is
 * nothing to compare against, and a "PASS" would only mean the document had the right shape.
 */
export function assertConceptSet(set, { plan, catalogue, retrieval, identities, evidenceRoot, packDigests = null }) {
  if (!plan || !catalogue || !retrieval) {
    refuse('概念集必须连同它依据的设计产物、目录与检索记录一起核对：缺任何一样，这次检查都只是看形状');
  }
  if (!evidenceRoot) {
    refuse('概念集核对必须给出本次运行的证据目录（evidenceRoot）：不在那里能读到的原件，都不算证据');
  }
  if (!identities || typeof identities !== 'object') {
    refuse('概念集核对必须带引擎身份：省略它，检索记录里声称的 dataDigest 就没人比对过', { setId: set.setId });
  }
  if (packDigests !== null && typeof packDigests !== 'object') {
    refuse('packDigests 要么是本安装给出的 { packId: 内容摘要 }，要么整个省略：半给不给等于没核', { setId: set.setId });
  }
  // Omitting it was as good as not implementing it: every caller that wanted a PASS could simply not pass the
  // field, and the version of the product a verdict came from would go unchecked. The set always names its
  // Pack, so a check that depends on that name is mandatory whenever the set is checked at all.
  if (packDigests === null) {
    refuse('概念集核对必须带本安装的 Pack 内容摘要（packDigests）：省略它，"结论不能来自另一版产品"这条检查就整段跳过', { setId: set.setId });
  }
  validateAgainst('concept-set.v1', set, 'concept-set');
  const normalised = normalisedCatalogue(catalogue);
  const ids = set.concepts.map(concept => concept.conceptId);
  if (new Set(ids).size !== ids.length) refuse('概念集里有重复的 conceptId，决策将无法说明自己选了哪一个', { setId: set.setId, ids });
  if (set.derivedFrom.planId !== plan.planId) {
    refuse(`概念集绑定的是 ${set.derivedFrom.planId}，眼前这份设计产物是 ${plan.planId}：方向不能回应另一份需求`, { setId: set.setId });
  }
  if (!sameSet(set.derivedFrom.taskIds, taskIdsOf(plan))) refuse('概念集登记的任务表与设计产物的任务表不一致：方向不得增删业务任务', { setId: set.setId });
  if (!sameSet(set.derivedFrom.quoteSha256, quoteDigestsOf(plan))) refuse('概念集登记的原文引证与设计产物的 sourceEvidence 不符：比较的前提是同一份需求', { setId: set.setId });
  if (set.derivedFrom.catalogDigest !== digestOf(normalised)) refuse('概念集登记的目录摘要与本次核对所用的目录不符：目录改过，方向必须重新比对', { setId: set.setId });
  if (set.derivedFrom.retrievalDigest !== digestOf(retrieval)) refuse('概念集登记的检索摘要与本次检索记录不符：方法引用必须来自那份记录', { setId: set.setId });
  assertRetrieval(retrieval, { identities, evidenceRoot });
  assertSourceFactKinds(plan, retrieval);
  for (const concept of set.concepts) {
    const recomputed = directionViolations({ concept, plan, catalogue: normalised, retrieval });
    if (concept.rejected !== recomputed.length > 0) {
      refuse(`方向 ${concept.conceptId} 的拒绝标记与契约重算不符：文档写 rejected=${concept.rejected}，按设计产物、目录与检索记录重算得到 ${recomputed.length} 条违例${recomputed.length ? `（${recomputed.join('；')}）` : ''}`,
        { setId: set.setId, conceptId: concept.conceptId, recomputed });
    }
    if (concept.rejected && !concept.violations.length) refuse(`方向 ${concept.conceptId} 被拒绝却没写理由：拒绝必须能被后来的人读懂`, { conceptId: concept.conceptId });
    if (!concept.rejected && concept.violations.length) {
      refuse(`方向 ${concept.conceptId} 记着 ${concept.violations.length} 条拒绝理由却标为未拒绝：被否证的方向不能重新变成可选项`,
        { conceptId: concept.conceptId, violations: concept.violations });
    }
    if (concept.deliveryEligible !== DELIVERED_STATUSES.includes(concept.status)) {
      refuse(`方向 ${concept.conceptId} 的 deliveryEligible=${concept.deliveryEligible} 与 status=${concept.status} 不符`, { conceptId: concept.conceptId });
    }
    const planDocument = assertPlanProduct({ concept, evidenceRoot });
    if (planDocument) assertSourceFactKinds(planDocument, retrieval);
    if (DELIVERED_STATUSES.includes(concept.status)) {
      // "Delivered" without a delivery verdict bound to the bytes is the same claim the layers alone already
      // make; the byte comparison has to exist and be sourced.
      const delivery = concept.verification?.gates?.delivery ?? null;
      if (!delivery || !['PASS', 'FAIL'].includes(delivery.status) || !delivery.evidence) {
        refuse(`方向 ${concept.conceptId} 记为 ${concept.status}，却没有绑定原件的 delivery 结论：交付要说的是字节，而字节只在原件里`,
          { conceptId: concept.conceptId, delivery: delivery?.status ?? null });
      }
    }
    // recommendations.evidenceRefs 不论 verification 是否存在都要查：未构建方向也可能挂了建议引用
    for (const rec of concept.recommendations ?? []) {
      for (const ref of rec.evidenceRefs ?? []) {
        const value = typeof ref === 'string' ? ref : ref?.path ?? null;
        if (!value || !looksLikeFile(value)) continue;
        const target = path.isAbsolute(value) ? value : path.resolve(evidenceRoot ?? '.', value);
        if (evidenceRoot && !target.startsWith(path.resolve(evidenceRoot) + path.sep) && target !== path.resolve(evidenceRoot)) {
          refuse(`方向 ${concept.conceptId} 的 recommendation:${rec.recommendationId} 引用了一份越出本次运行证据目录的文件：${value}`, { conceptId: concept.conceptId, file: value });
        }
        if (!fs.existsSync(target)) refuse(`方向 ${concept.conceptId} 的 recommendation:${rec.recommendationId} 引用了并不存在的文件：${value}。写下读过的路径就要真读得到`, { conceptId: concept.conceptId, file: value });
      }
    }
    if (!concept.verification) {
      if (['NOT_DELIVERED', ...DELIVERED_STATUSES].includes(concept.status)) {
        refuse(`方向 ${concept.conceptId} 给出了 ${concept.status}，却没有 verification：交付结论必须由真实跑过的门禁带来`, { conceptId: concept.conceptId });
      }
      for (const hypothesis of concept.hypotheses) {
        assertHypothesisBinding(hypothesis);
        if (hypothesis.status !== 'untested') refuse(`方向 ${concept.conceptId} 还没有验证记录，假设 ${hypothesis.hypothesisId} 却已是 ${hypothesis.status}`, { conceptId: concept.conceptId, hypothesisId: hypothesis.hypothesisId });
      }
      continue;
    }
    const layerStatus = name => concept.verification.gates?.[name]?.status ?? 'MISSING';
    const built = DELIVERING_LAYERS.every(name => layerStatus(name) === 'PASS');
    if (DELIVERED_STATUSES.includes(concept.status) && !built) {
      // The complement of the deliveryEligible check: a direction cannot be delivered on the strength of the
      // layers that happen to have run. Withholding a delivery verdict when everything passed stays legal -
      // the chain may refuse for reasons this contract cannot see, such as two directions delivering the
      // same bytes.
      refuse(`方向 ${concept.conceptId} 记为 ${concept.status}，但 ${DELIVERING_LAYERS.join('／')} 门禁未全部 PASS（${DELIVERING_LAYERS.map(name => `${name}:${layerStatus(name)}`).join(' ')}）`,
        { conceptId: concept.conceptId, gates: Object.fromEntries(DELIVERING_LAYERS.map(name => [name, layerStatus(name)])) });
    }
    // Every original this direction read has to be listed. The list is what makes an executed verdict
    // unrehashable: a document that says `adapter: FAIL` is still in the record even if the chain deletes the
    // binding and rewrites the layer as NOT_RUN.
    const citedNames = new Set((concept.verification.originals ?? []).map(ref => ref?.file));
    const cited = (concept.verification.originals ?? []).map(ref => boundOriginal({
      evidenceRoot, ref, at: `方向 ${concept.conceptId} 引用的原件 ${ref?.file ?? '（无路径）'}`,
    }));
    // The list cannot be the forger's choice: every original in this run that carries this direction's design
    // product belongs to it, and leaving one out is how an executed verdict goes missing.
    if (concept.planSha256) {
      const onDisk = originalsForPlan(evidenceRoot, concept.planSha256);
      if (onDisk.length && !concept.verification) {
        refuse(`方向 ${concept.conceptId} 的证据目录里有 ${onDisk.length} 份针对它自己产物的调用记录，它却不写 verification：跑过的调用不能整段消失`,
          { conceptId: concept.conceptId, onDisk: onDisk.slice(0, 8) });
      }
      const missing = onDisk.filter(file => !citedNames.has(file));
      if (missing.length) {
        refuse(`方向 ${concept.conceptId} 的证据目录里还有 ${missing.length} 份登记着本方向设计产物的原件没有被引用：${missing.slice(0, 3).join('、')}${missing.length > 3 ? ' 等' : ''}。跑过的调用不能靠不登记来消失`,
          { conceptId: concept.conceptId, missing: missing.slice(0, 8) });
      }
    }
    // A citation that names a file has to point at one. `evidenceRefs` used to be readable-but-unchecked: an
    // invented path cost nothing, while the same invention in `evidence` was refused - so the weaker field is
    // where a summary could quietly accumulate references to logs nobody wrote.
    assertReferencesExist({ concept, evidenceRoot, at: `方向 ${concept.conceptId}` });
    for (const name of Object.keys(concept.verification.gates ?? {})) {
      const gate = concept.verification.gates[name];
      // A verdict that needs an original, and equally a layer that kept an original while its status moved on:
      // a NOT_RUN carrying a PASS's evidence is the same fabrication pointing the other way, and it has to be
      // caught by the same comparison instead of being skipped because it looks harmless.
      if (['PASS', 'FAIL'].includes(gate.status) || gate.evidence) {
        if (gate.evidence && !citedNames.has(gate.evidence.file)) {
          refuse(`方向 ${concept.conceptId} 的 ${name} 结论绑了一份没有登记在 verification.originals 里的原件：${gate.evidence.file}`,
            { conceptId: concept.conceptId, layer: name });
        }
        assertVerdictEvidence({ concept, name, evidenceRoot, packId: set.derivedFrom.packId, packDigests });
      }
    }
    const answered = capability => cited.map(doc => doc.capabilityCalls?.[0]?.capability ?? null).filter(value => value).includes(capability);
    for (const stage of concept.verification.ranStages ?? []) {
      if (!answered(stage)) {
        refuse(`方向 ${concept.conceptId} 声明跑过 ${stage}，但引用的原件里没有任何一次 ${stage} 调用：跑过就要留得下名字`,
          { conceptId: concept.conceptId, stage });
      }
    }
    const unreported = [...new Set(cited.map(doc => doc.capabilityCalls?.[0]?.capability ?? null).filter(Boolean))]
      .filter(capability => !(concept.verification.ranStages ?? []).includes(capability));
    if (unreported.length) {
      refuse(`方向 ${concept.conceptId} 的原件里有 ${unreported.join('、')} 调用，却没在 ranStages 里声明：读了就得说`,
        { conceptId: concept.conceptId, unreported });
    }
    // A registered original has to earn its place twice over: it must either carry a verdict, or be one of the
    // documents this direction's own design product produced. Registering another direction's real document is
    // how a borrowed conclusion starts to look legitimate - the digest is genuine, the file exists, and the
    // claim behind it belongs to a different design.
    const onDiskForPadding = concept.planSha256 ? originalsForPlan(evidenceRoot, concept.planSha256) : [];
    const usedByVerdicts = new Set([
      ...Object.values(concept.verification.gates ?? {}).map(gate => gate?.evidence?.file ?? null),
      concept.verification.coverage?.evidence?.file ?? null,
      ...concept.hypotheses.map(hypothesis => hypothesis.evidence?.file ?? null),
    ].filter(Boolean));
    for (const ref of concept.verification.originals ?? []) {
      if (!ref?.file || usedByVerdicts.has(ref.file)) continue;
      if (!onDiskForPadding.includes(ref.file)) {
        refuse(`方向 ${concept.conceptId} 登记的原件 ${ref.file} 既没有被任何结论引用，也不是本方向自己产物留下的调用记录：别人的原件不能拿来给这个方向壮声势`,
          { conceptId: concept.conceptId, file: ref.file });
      }
    }
    for (const name of GATE_NAMES) {
      // Two originals that disagree about the same layer cannot both describe this direction: picking the
      // convenient one is the decision, not the evidence.
      const answered = [...new Set(cited.map(doc => doc.gates?.[name]?.status ?? null).filter(value => ['PASS', 'FAIL'].includes(value)))];
      const own = concept.verification.gates?.[name]?.status ?? null;
      if (answered.length > 1) {
        refuse(`方向 ${concept.conceptId} 引用的原件对 ${name} 层说法相反（${answered.join('／')}）：同一份产物不能被两份互相矛盾的结论同时担保，先解决冲突再来记录结论`,
          { conceptId: concept.conceptId, layer: name, answered });
      }
      if (answered.length === 1 && ['PASS', 'FAIL'].includes(own) && own !== answered[0] && !concept.verification.gates[name].evidence) {
        refuse(`方向 ${concept.conceptId} 的 ${name} 层记为 ${own}，本方向引用的原件里这层是 ${answered[0]}，而这条结论没有绑定任何原件`,
          { conceptId: concept.conceptId, layer: name, answered });
      }
      const status = concept.verification.gates?.[name]?.status ?? null;
      if (['PASS', 'FAIL'].includes(status)) continue;
      // Layers the originals *did* settle cannot be rewritten as "didn't run" by dropping the citation.
      const settled = [...new Set(cited.map(doc => doc.gates?.[name]?.status ?? null).filter(value => ['PASS', 'FAIL'].includes(value)))];
      if (settled.length) {
        refuse(`方向 ${concept.conceptId} 的 ${name} 层记为 ${status ?? '缺失'}，但引用的原件里这层是 ${settled.join('／')}：跑出来的结论不能改写成没跑`,
          { conceptId: concept.conceptId, layer: name, settled });
      }
    }
    for (const hypothesis of concept.hypotheses) {
      assertHypothesisBinding(hypothesis);
      const gate = hypothesis.judgeBy === 'coverage'
        ? (concept.verification.coverage ? { status: (concept.verification.coverage.gaps ?? []).length ? 'FAIL' : 'PASS' } : null)
        : concept.verification.gates?.[hypothesis.judgeBy] ?? null;
      const at = `方向 ${concept.conceptId} 的假设 ${hypothesis.hypothesisId}`;
      if (hypothesis.evidence && !citedNames.has(hypothesis.evidence.file)) {
        refuse(`方向 ${concept.conceptId} 的假设 ${hypothesis.hypothesisId} 绑了一份没有登记在 verification.originals 里的原件：${hypothesis.evidence.file}`,
          { conceptId: concept.conceptId, hypothesisId: hypothesis.hypothesisId });
      }
      if (hypothesis.status !== 'untested' && hypothesis.judgeBy === 'coverage') {
        assertCoverageEvidence({ concept, hypothesis, evidenceRoot, packId: set.derivedFrom.packId, packDigests, taskIds: taskIdsOf(plan) });
      }
      if (hypothesis.status === 'untested') {
        // Keeping a runtime hypothesis untested is not a gap when the assertions it names never ran - the layer
        // passing overall is not an answer to a behaviour nobody exercised. For other layers the old rule holds.
        // A runtime layer that passed answers only the assertions it actually ran, so an interaction hypothesis
        // stays legitimately untested until one of its named assertions passes. For the static layers, a settled
        // layer with a still-"untested" hypothesis is the old evading pattern and is refused.
        if (gate && ['PASS', 'FAIL'].includes(gate.status) && hypothesis.judgeBy !== 'runtime') {
          refuse(`${at} 的 ${hypothesis.judgeBy} 层已经给出 ${gate.status}，它却仍记为 untested：已回答的问题不能留在待验证里`, { conceptId: concept.conceptId, hypothesisId: hypothesis.hypothesisId });
        }
        continue;
      }
      if (hypothesis.judgeBy === 'runtime' && !(hypothesis.assertedBy ?? []).length) {
        refuse(`${at} 被记为 ${hypothesis.status}，但它没有声明 assertedBy（由哪几项真实断言回答）：runtime 层的整体结论不能替一条具体行为签字`, { conceptId: concept.conceptId, hypothesisId: hypothesis.hypothesisId });
      }
      if (!gate) refuse(`${at} 被判定为 ${hypothesis.status}，但 ${hypothesis.judgeBy} 层没有结论可依据`, { conceptId: concept.conceptId, hypothesisId: hypothesis.hypothesisId });
      const expected = hypothesis.status === 'supported' ? 'PASS' : 'FAIL';
      if (gate.status !== expected) refuse(`${at} 记为 ${hypothesis.status}，而 ${hypothesis.judgeBy} 层是 ${gate.status}：PASS 才支持、FAIL 才否证，其它状态都只能保持 untested`, { conceptId: concept.conceptId, hypothesisId: hypothesis.hypothesisId, gateStatus: gate.status });
      if (!(hypothesis.evidenceRefs ?? []).length) refuse(`${at} 被判定为 ${hypothesis.status} 却没有证据引用`, { conceptId: concept.conceptId, hypothesisId: hypothesis.hypothesisId });
    }
    // Last, as the backstop: the more specific refusals above name the exact mismatch, and a reader should get
    // that first. This one says what no other check can - that every bound original also has an independent
    // reading of the call behind it.
    assertReceiptsBackOriginals({ concept, evidenceRoot, at: `方向 ${concept.conceptId}` });
  }
  return set;
}

/**
 * Checks a decision record against the concept set it claims to have chosen from.
 *
 * The digest binding is what makes a revision real: edit any direction after the choice and the record stops
 * validating, so an old verdict cannot keep recommending a design that has since changed.
 */
/** Does this string name a file rather than state a token like `PASS` or `revision-of:<sha>`? */
const looksLikeFile = value => value.includes('/') || /\.(log|json|md|csv|txt|sha256|html|svg|png)$/i.test(value);

/**
 * Checks that every file named by a gate, a coverage report or a hypothesis actually exists in this run.
 *
 * Absolute paths are accepted only inside the run's own evidence directory: a citation reaching elsewhere would
 * be a document the reader cannot be given, and the same escape is already refused for the bound originals.
 */
function assertReferencesExist({ concept, evidenceRoot, at }) {
  const refs = [];
  const collect = (owner, value) => { for (const ref of value ?? []) refs.push({ owner, path: typeof ref === 'string' ? ref : ref?.path ?? null }); };
  for (const [name, gate] of Object.entries(concept.verification?.gates ?? {})) collect(`gate:${name}`, gate?.evidenceRefs);
  collect('coverage', concept.verification?.coverage?.evidenceRefs);
  for (const hypothesis of concept.hypotheses ?? []) collect(`hypothesis:${hypothesis.hypothesisId}`, hypothesis.evidenceRefs);
  for (const rec of concept.recommendations ?? []) collect(`recommendation:${rec.recommendationId}`, rec.evidenceRefs);
  for (const { owner, path: value } of refs) {
    if (!value || !looksLikeFile(value)) continue;
    const target = path.isAbsolute(value) ? value : path.resolve(evidenceRoot ?? '.', value);
    if (evidenceRoot && !target.startsWith(path.resolve(evidenceRoot) + path.sep) && target !== path.resolve(evidenceRoot)) {
      refuse(`${at} 的 ${owner} 引用了一份越出本次运行证据目录的文件：${value}`, { at, owner, file: value });
    }
    if (!fs.existsSync(target)) refuse(`${at} 的 ${owner} 引用了并不存在的文件：${value}。写下读过的路径就要真读得到`, { at, owner, file: value });
  }
}

export function assertDecisionRecord(record, { set, plan, catalogue, retrieval, identities, evidenceRoot, packDigests }) {
  validateAgainst('decision-record.v1', record, 'decision-record');
  if (!set) refuse('决策记录必须绑定它据以选择的概念集，否则任何一份方向清单都能事后冒充被比较过', { recordId: record?.recordId ?? null });
  // Forwarded, not dropped: a wrapper that forgets an argument turns that check into one nobody reaches.
  assertConceptSet(set, { plan, catalogue, retrieval, identities, evidenceRoot, packDigests });
  if (record.conceptSetId !== set.setId) refuse(`决策记录绑定的是概念集 ${record.conceptSetId}，眼前这份是 ${set.setId}`, { recordId: record.recordId });
  const observed = digestOf(set);
  if (record.conceptSetDigest !== observed) {
    refuse(`决策记录登记的概念集摘要 ${record.conceptSetDigest.slice(0, 12)}… 与眼前这份 ${observed.slice(0, 12)}… 不符：方向改过，这个选择必须重做`, { recordId: record.recordId, declared: record.conceptSetDigest, observed });
  }
  const byId = new Map(set.concepts.map(concept => [concept.conceptId, concept]));
  const chosen = byId.get(record.chosenConceptId);
  if (!chosen) refuse(`决策指向未知概念：${record.chosenConceptId}`, { recordId: record.recordId });
  if (chosen.rejected) refuse(`决策指向被拒绝的概念 ${chosen.conceptId}（${chosen.violations.join('；')}）：被目录否证的方向不能作为选择`, { recordId: record.recordId });
  if (!chosen.deliveryEligible && !(typeof record.note === 'string' && record.note.trim())) {
    refuse(`决策选择了从未交付成功的 ${chosen.conceptId}（status=${chosen.status}），却没写为什么仍选它：一个未交付的选择也需要理由，不能靠沉默通过`, { recordId: record.recordId });
  }
  const compared = set.concepts.filter(concept => !concept.rejected);
  const refused = set.concepts.filter(concept => concept.rejected);
  if (compared.length < 2) refuse(`只有 ${compared.length} 个概念进入比较，决策不能建立在一个方向上（被拒绝的 ${refused.length} 个不算方向）`, { recordId: record.recordId });
  if (new Set(compared.map(signatureOf)).size < 2) refuse('进入比较的概念落位完全相同，这不是"两个实质不同的方向"', { recordId: record.recordId });
  const expectedAlternatives = compared.filter(concept => concept.conceptId !== chosen.conceptId).map(concept => concept.conceptId);
  if (!sameSet(record.alternatives.map(entry => entry.conceptId), expectedAlternatives)) {
    refuse(`决策记录的备选方向与被比较的概念不符：应恰好是 ${expectedAlternatives.join('／') || '（无）'}`, { recordId: record.recordId });
  }
  for (const entry of record.alternatives) {
    const source = byId.get(entry.conceptId);
    if (JSON.stringify(entry.tradeOffs) !== JSON.stringify(source.tradeOffs) || JSON.stringify(entry.assumptions) !== JSON.stringify(source.assumptions)) {
      refuse(`备选方向 ${entry.conceptId} 的取舍或假设与概念集里的记录不一致：比较不能事后改写`, { recordId: record.recordId, conceptId: entry.conceptId });
    }
  }
  if (!sameSet(record.refusedBeforeBuild.map(entry => entry.conceptId), refused.map(concept => concept.conceptId))) {
    refuse(`决策记录没有如实登记被否证的方向：应恰好是 ${refused.map(concept => concept.conceptId).join('／') || '（无）'}`, { recordId: record.recordId });
  }
  for (const entry of record.refusedBeforeBuild) {
    const source = byId.get(entry.conceptId);
    if (!sameSet(entry.violations, source.violations)) refuse(`方向 ${entry.conceptId} 的拒绝理由与概念集里的记录不一致`, { recordId: record.recordId, conceptId: entry.conceptId });
  }
  return record;
}
