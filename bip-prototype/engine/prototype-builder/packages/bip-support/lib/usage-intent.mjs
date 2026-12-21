import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {hasExplicitShellChoice} from './shell-choice-evidence.mjs';
import {decisionEvidenceQuotes} from './user-choice-evidence.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
const scenarios = ['customer-demo','requirements-discovery','code-generation'];
const formats = ['single-html','split-files'];
const keys = ['status','scenario','frame','deliveryFormat','sourceQuotes','reason','question','requirementSha256','assessment'];
const digest = source => crypto.createHash('sha256').update(source).digest('hex');

function reject(code, message, intent, clarification) {
  const error = Object.assign(new Error(code + ': ' + message), {code});
  if (intent) {
    error.usageIntent = structuredClone(intent);
    if (intent.question) error.question = intent.question;
    if (intent.reason) error.reason = intent.reason;
  }
  if (clarification) Object.assign(error, structuredClone(clarification));
  throw error;
}
const invalid = message => reject('USAGE_INTENT_INVALID', message);

// Purpose must be assessed independently of requested presentation. These checks
// compare the agent's explicit semantic decisions; they never infer from keywords.
function validateAssessmentShape(assessment) {
  if (assessment == null) return null;
  const dimensions = {purpose:scenarios, frame:['workbench','none'], deliveryFormat:formats};
  if (!object(assessment) || Object.keys(assessment).some(key => !Object.hasOwn(dimensions,key)))
    invalid('assessment must contain purpose, frame and deliveryFormat decisions');
  for (const [key, allowed] of Object.entries(dimensions)) {
    const row = assessment[key];
    if (!object(row) || Object.keys(row).some(name => !['value','sourceQuotes'].includes(name))
      || !Object.hasOwn(row,'value')) invalid('assessment.' + key + ' requires value and sourceQuotes');
    if (!Array.isArray(row.sourceQuotes) || row.sourceQuotes.some(quote => !text(quote))
      || new Set(row.sourceQuotes).size !== row.sourceQuotes.length)
      invalid('assessment.' + key + '.sourceQuotes must contain unique contiguous quotations');
    if (row.value === null && key !== 'purpose') {
      if (row.sourceQuotes.length) invalid('an unspecified presentation constraint must not cite a claimed value');
    } else if (!allowed.includes(row.value) || !row.sourceQuotes.length)
      invalid('assessment.' + key + ' requires a supported decision with original source evidence');
  }
  return assessment;
}
function hasPresentationConflict(assessment) {
  if (!assessment) return false;
  if (assessment.purpose.value === 'code-generation') {
    return assessment.frame.value === 'workbench' || assessment.deliveryFormat.value === 'single-html';
  }
  // A customer demo may be a standalone document without a workbench shell.
  if (assessment.purpose.value === 'customer-demo') return false;
  return assessment.frame.value === 'none';
}
function rejectPresentationConflict(intent, assessment) {
  const purpose = assessment.purpose.value;
  const canonical = purpose === 'code-generation' && assessment.frame.value === 'workbench'
    && assessment.deliveryFormat.value === 'single-html';
  if (!canonical) reject('USAGE_CLARIFICATION_REQUIRED',
    'The assessed purpose conflicts with an explicit presentation constraint; clarify only the declared conflict.',
    {...intent,status:'needs_clarification',reason:'用途与明确的外壳／格式约束冲突，需保留原文后澄清。',
      question:intent.question || (purpose === 'code-generation'
        ? '本次继续按开发接入要求交付，还是以已声明的外壳／格式要求为准调整用途？'
        : '本次继续按演示／调研用途保留工作台，还是按无工作台要求调整用途？')});
  // This explicit conflict has three offered alternatives, never a resolved answer.
  const presentation = {scenario:'customer-demo',frame:'workbench',deliveryFormat:'single-html'};
  const development = {scenario:'code-generation',frame:'none',deliveryFormat:'split-files'};
  const clarification = {clarificationKind:'purpose-presentation-conflict',selectionMode:'single',
    options:[
      {id:'presentation-only',label:'仅演示单 HTML',
        description:'交付一份带工作台的单 HTML，用于演示。',deliveries:[presentation]},
      {id:'development-only',label:'仅开发分离目录',
        description:'交付一份无工作台的完整分离代码目录，供开发继续接入和维护。',deliveries:[development]},
      {id:'both-deliveries',label:'分别交付两份',
        description:'分别交付两份独立产物：带工作台的演示单 HTML，以及无工作台的开发分离代码目录。',deliveries:[presentation,development]}
    ]};
  reject('USAGE_CLARIFICATION_REQUIRED',
    'The assessed purpose conflicts with an explicit presentation constraint; ask with the paired canonical options before production.',
    {...intent,status:'needs_clarification',
      reason:'用途与明确的工作台／文件格式约束冲突，不能由执行者擅自舍弃一项。',
      question:'本次需要哪种交付：演示单 HTML、开发接入的分离目录，还是分别交付两份？'},clarification);
}
function validateAssessment(intent) {
  const assessment = validateAssessmentShape(intent.assessment);
  if (!assessment) return;
  if (hasPresentationConflict(assessment)) rejectPresentationConflict(intent,assessment);
  const purpose = assessment.purpose.value;
  const frame = assessment.frame.value;
  const format = assessment.deliveryFormat.value;
  if (purpose !== intent.scenario) invalid('scenario must match the independently assessed purpose; presentation cannot redefine purpose');
  if (frame !== null && frame !== intent.frame) invalid('frame must honor the assessed explicit presentation constraint');
  if (format !== null && format !== intent.deliveryFormat) invalid('deliveryFormat must honor the assessed explicit presentation constraint');
}

/** Structural check only. It does not establish that quotes occur in a real source. */
export function validateUsageIntentShape(value, {required = false} = {}) {
  if (value == null) {
    if (required) reject('USAGE_ASSESSMENT_REQUIRED',
      'Agent must assess the actual request and declare usageIntent first; a missing declaration is not a reason to ask the user immediately.');
    return null;
  }
  if (!object(value)) invalid('usageIntent must be an object; see workflows/scenario-delivery.md');
  const unknown = Object.keys(value).filter(key => !keys.includes(key));
  if (unknown.length) invalid('usageIntent contains unsupported keys: ' + unknown.join(', ') + '. Allowed: ' + keys.join(', ') + '. See workflows/scenario-delivery.md');
  if (!['resolved','needs_clarification'].includes(value.status)) invalid('status must be resolved or needs_clarification');
  if (!Array.isArray(value.sourceQuotes) || value.sourceQuotes.some(quote => !text(quote))) invalid('sourceQuotes must be an array of nonempty contiguous quotations');
  if (new Set(value.sourceQuotes).size !== value.sourceQuotes.length) invalid('sourceQuotes must not contain duplicates');
  for (const key of ['reason','question']) if (value[key] != null && !text(value[key])) invalid(key + ' must be nonempty text when supplied');
  if (value.requirementSha256 != null && !/^[a-f0-9]{64}$/.test(value.requirementSha256)) invalid('requirementSha256 must be a lowercase SHA-256 digest');
  const intent = structuredClone(value);
  if (intent.status === 'needs_clarification') {
    if (intent.scenario != null && !scenarios.includes(intent.scenario)) invalid('unknown scenario');
    if (intent.frame != null && !['workbench','none'].includes(intent.frame)) invalid('unknown frame');
    if (intent.deliveryFormat != null && !formats.includes(intent.deliveryFormat)) invalid('unknown deliveryFormat');
    const assessment = validateAssessmentShape(intent.assessment);
    if (hasPresentationConflict(assessment)) rejectPresentationConflict(intent,assessment);
    reject('USAGE_CLARIFICATION_REQUIRED', intent.question || 'The agent could not resolve the usage scenario; ask the user before building.', intent);
  }
  if (!scenarios.includes(intent.scenario)) invalid('a resolved intent requires a supported scenario');
  if (!intent.sourceQuotes.length) invalid('a resolved intent requires original source evidence');
  validateAssessment(intent);
  if (intent.scenario === 'code-generation') {
    if (intent.frame !== 'none' || intent.deliveryFormat !== 'split-files') invalid('code-generation requires frame=none and deliveryFormat=split-files');
  } else if (intent.scenario === 'customer-demo') {
    if (intent.frame !== 'workbench' && intent.frame !== 'none') invalid('customer-demo requires frame=workbench or frame=none');
    intent.deliveryFormat ??= 'single-html';
    if (!formats.includes(intent.deliveryFormat)) invalid('unsupported deliveryFormat');
  } else {
    if (intent.frame !== 'workbench') invalid('requirements-discovery requires frame=workbench');
    intent.deliveryFormat ??= 'single-html';
    if (!formats.includes(intent.deliveryFormat)) invalid('unsupported deliveryFormat');
  }
  return intent;
}

function bindSourceEvidence(intent, source) {
  if (typeof source !== 'string') invalid('the actual normalized requirement text is required');
  const quotes = [...intent.sourceQuotes,...Object.values(intent.assessment || {}).flatMap(row => row.sourceQuotes)];
  for (const quote of quotes) if (!source.includes(quote)) invalid('sourceQuote does not occur verbatim in the current requirement: ' + quote);
  const requirementSha256 = digest(source);
  if (intent.requirementSha256 != null && intent.requirementSha256 !== requirementSha256) invalid('requirementSha256 does not match the current requirement');
  return {...intent, requirementSha256};
}

function purposeEvidenceRequired(intent) {
  const pending={...intent,status:'needs_clarification',scenario:null,
    reason:'尚无真实且可追溯的用途答复；问句、选项、推荐标记、端约束和执行者复述都不能代替用户决定。',
    question:'这次产物是用于客户演示／需求调研，还是交给开发继续接入和维护代码？'};
  delete pending.assessment;
  reject('USAGE_CLARIFICATION_REQUIRED','The usage purpose requires an actual user statement; offered options and terminal constraints are not answers.',pending,
    {clarificationKind:'purpose-choice-required',mustWaitForUser:true});
}
function normalizeDecisionEvidence(intent,source) {
  const normalize=(quotes,dimension)=>[...new Set(quotes.flatMap(quote=>decisionEvidenceQuotes(quote,source,{dimension})))];
  if(!intent.assessment) {
    if(!normalize(intent.sourceQuotes,'purpose').length)purposeEvidenceRequired(intent);
    return intent;
  }
  const assessment=structuredClone(intent.assessment);
  assessment.purpose.sourceQuotes=normalize(assessment.purpose.sourceQuotes,'purpose');
  if(!assessment.purpose.sourceQuotes.length)purposeEvidenceRequired(intent);
  assessment.frame.sourceQuotes=normalize(assessment.frame.sourceQuotes,'frame');
  if(assessment.deliveryFormat.value!==null) {
    assessment.deliveryFormat.sourceQuotes=normalize(assessment.deliveryFormat.sourceQuotes,'deliveryFormat');
    if(!assessment.deliveryFormat.sourceQuotes.length)reject('USAGE_CLARIFICATION_REQUIRED',
      'An explicit delivery format must cite an actual user statement.',
      {...intent,status:'needs_clarification',reason:'文件格式引文不是实际用户决定；请核对真实答复或保留未指定格式。',question:'本次需要单 HTML，还是分离的代码目录？'},
      {clarificationKind:'delivery-format-choice-required',mustWaitForUser:true});
  }
  return {...intent,assessment};
}

/** Validate against the actual normalized requirement, never reconstructed quotations. */
export function validateUsageIntent(value, {source, required = false} = {}) {
  let intent;
  try { intent = validateUsageIntentShape(value, {required}); }
  catch (error) {
    if (error.code === 'USAGE_CLARIFICATION_REQUIRED' && error.usageIntent?.assessment)
      error.usageIntent = bindSourceEvidence(error.usageIntent,source);
    throw error;
  }
  if (!intent) return null;
  intent = bindSourceEvidence(intent,source);
  if (required && !intent.assessment) reject('USAGE_ASSESSMENT_REQUIRED',
    'Assess purpose independently from explicit frame and deliveryFormat constraints in usageIntent.assessment before proceeding. A missing assessment does not require asking the user.', intent);
  intent = normalizeDecisionEvidence(intent,source);
  if (intent.assessment) {
    const frame = intent.assessment.frame;
    if (frame.value === null || !frame.sourceQuotes.length || !frame.sourceQuotes.every(quote => hasExplicitShellChoice(quote, source, frame.value)))
      reject('USAGE_CLARIFICATION_REQUIRED',
        'The shell choice requires an explicit current or previously confirmed user statement; page scope and purpose cannot decide it.',
        {...intent,status:'needs_clarification',frame:null,
          reason:'尚无明确且可追溯的工作台外壳选择；仅做列表、简单应用和交付用途都不能代替用户决定。',
          question:'本次页面需要保留工作台外壳，还是不带外壳？'},
        {clarificationKind:'shell-choice-required',mustWaitForUser:true});
  }
  return intent;
}

/** Revalidate explicit usage decisions against the same source and actual
 * instance. Only an exact assessed clause is owned: a broad sourceQuotes item,
 * reason, inferred default or containing paragraph never discharges its body.
 * This checks the existing agent decision; it does not infer purpose from text
 * or prove that export/native acceptance has already happened. */
export function validatedUsageOwnership(value, {source, instance} = {}) {
  if (value == null) return {evidence:[], owns:() => false};
  const intent = validateUsageIntent(value, {source, required:true});
  if (!object(instance) || instance.terminal !== 'pc') invalid('usage ownership requires the actual PC instance');
  const actual = validateUsageIntent(instance.usageIntent, {source, required:true});
  if (!isDeepStrictEqual(intent, actual)) invalid('review usageIntent must match the actual instance usageIntent');
  if (instance.frame !== intent.frame) invalid('usage ownership frame must match the actual instance');
  const evidence = ['purpose','frame','deliveryFormat'].flatMap(dimension => {
    const row = intent.assessment[dimension];
    return row.value === null ? [] : row.sourceQuotes.map(sourceQuote => Object.freeze({dimension,value:row.value,sourceQuote}));
  });
  const clause = text => String(text).trim().replace(/[。！？.!?；;，,]$/, '').trim();
  const exact = new Set(evidence.map(item => clause(item.sourceQuote)));
  return {evidence:Object.freeze(evidence), owns:sentence => exact.has(clause(sentence))};
}

/** Apply declared presentation only. This never adds findings or signs a review. */
export function applyUsageIntent(plan, value = plan?.usageIntent, {source} = {}) {
  if (!object(plan)) invalid('plan must be an object');
  const intent = validateUsageIntent(value, {source});
  if (!intent) return plan;
  if (plan.terminal !== 'pc') invalid('usageIntent presentation currently requires a PC plan');
  if (plan.layout && intent.frame !== 'none') invalid('a composition cannot provide the required workbench frame');
  if (plan.deliveryProfile === 'reference-fidelity' && intent.frame !== 'workbench') invalid('reference-fidelity requires the workbench frame');
  if (plan.layout && plan.shellException != null) invalid('composition plans derive their shellException from layout.sourceQuote; do not declare a plan shellException');
  plan.usageIntent = intent;
  plan.frame = intent.frame;
  if (intent.frame === 'none' && !plan.layout) plan.shellException = {kind:'standalone', sourceQuote:intent.assessment?.frame.sourceQuotes[0] || intent.sourceQuotes[0]};
  else if (intent.frame === 'workbench') delete plan.shellException;
  return plan;
}
