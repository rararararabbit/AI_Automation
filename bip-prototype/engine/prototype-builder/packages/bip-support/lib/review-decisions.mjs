import {planningRepairError} from './planning-recovery.mjs';
import {assertSupportedLayout} from './layout-support-policy.mjs';
import {validateUsageIntent} from './usage-intent.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {buildReviewGuide} from './review-guide.mjs';
import {inspectReviewMechanics} from './review-mechanics.mjs';
import {describeDeliveryChecks} from './delivery-check-scope.mjs';
import {buildDeliveryContinuation} from './review-continuation.mjs';
import {preflightAuthoredSource} from './review-source-preflight.mjs';
import {loadParsedRequirementInput} from './requirement-input.mjs';
import {sourceVisualReviewTemplate,sourceVisualReviewContract,assertSourceVisualReview,assertSourceVisualBinding} from './source-visual-review.mjs';

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const copy = value => structuredClone(value);
const read = file => {
  const target = path.resolve(file), bytes = fs.readFileSync(target);
  return {bytes, artifact:{path:target, sha256:hash(bytes), bytes:bytes.length}};
};
const allowed = (value, keys, label) => {
  if (!object(value) || Object.keys(value).some(key => !keys.includes(key))) throw Error(label + ' contains unsupported keys or is not an object');
};
function pendingItems(packet) {
  const pending = copy(packet.draftReview?.pending || []);
  if (!Array.isArray(pending) || pending.some(item => !object(item) || !nonempty(item.code) || !nonempty(item.message))) throw Error('Complete draftReview.pending is required');
  for (const message of packet.plan?.semanticReview?.unresolved || []) {
    if (!pending.some(item => item.message === message)) pending.push({code:'ORIGINAL_UNRESOLVED', message});
  }
  return pending.map((item, index) => ({id:'pending-' + (index + 1), ...item}));
}

/** A reading index, never a replacement for current source or an approval. */
export function buildReviewSummary({plan, draftReview, reviewGuide, source, authoringMode = 'LEGACY_WORKSHEET'}) {
  const pending = pendingItems({plan, draftReview}), tables = [];
  const pages = (plan.pages || []).map(page => {
    const result = copy(page);
    if (result.config) delete result.config.tables;
    for (const [table, input] of Object.entries(page.config?.tables || {})) {
      const definition = copy(input), editableColumns = [];
      for (const [index, column] of (definition.columns || []).entries()) {
        if (Object.hasOwn(column, 'editable')) { editableColumns.push({index, key:column.key, editable:copy(column.editable)}); delete column.editable; }
      }
      let group = tables.find(item => isDeepStrictEqual(item.definition, definition));
      if (!group) { group = {definition, pages:[]}; tables.push(group); }
      group.pages.push({page:page.key, table, editableColumns});
    }
    return result;
  });
  return {
    status:'UNREVIEWED', sourceText:source.text,
    instructions:[
      'Read the complete source, planContext, entities, pages and table definitions once. Pending items are not the complete requirement checklist.',
      'Review actual field types, required/default/readonly properties, precision, units, reference choices, zero versus empty values and original data policies.',
      'Record every pending decision and any additional source clauses. Do not read QA driver implementation to author this plan.',
      authoringMode === 'BOUND_AUTHORED_ANSWERS'
        ? 'With review.authoring, write explicit answers from its template to the new answersFile and keep decisionsFile unchanged. Use the complete nextCommand with --answers. Only an old receipt without authoring uses a filled worksheet copy without --answers. Both paths retain every original gate.'
        : 'Fill a copy of the decisions worksheet, then run apply-review. It only assembles your explicit review; normal produce retains all original gates.',
      'A real unsupported clause may be recorded as unimplemented with exact source and PARTIAL coverage. Unknown semantics stay unresolved; no control or MDF metadata is invented.'
    ],
    pages, tables,
    entities:copy(plan.entities || {}),
    fieldMapping:copy(draftReview.fieldMapping || []),
    data:{defaults:copy(draftReview.defaults || {}), sourcePolicies:copy(draftReview.sourcePolicies || []),
      dictionaries:copy(draftReview.dictionaries || []), referencePolicies:copy(draftReview.referencePolicies || {})},
    sourceOwnership:copy(draftReview.sourceOwnership || {}),
    ...(reviewGuide.sourceBindingSuggestions?{sourceBindingSuggestions:copy(reviewGuide.sourceBindingSuggestions)}:{}),
    readiness:copy(reviewGuide.readiness || {status:'UNAVAILABLE',approval:'NOT_ASSESSED',reason:'Rebuild guidance to inspect current projected data and MDF diagnostics.'}),
    ...(draftReview.refresh ? {refresh:copy(draftReview.refresh)} : {}),
    pending,
    controls:copy(reviewGuide.availableControlIds || []),
    actionScopeSurfaces:copy(reviewGuide.actionScopeSurfaces ?? null),
    controlRegistryStatus:reviewGuide.controlRegistryStatus,
    additionalClauses:'Review all source clauses, including clauses absent from pending. Use additionalFindings and explicit coverage; resolving this table does not declare FULL.',
    automaticEvidence:'Normal materialize derives fieldEvidence/actionEvidence from actual field quotes and actionScopes/page quotes. Do not manually reconstruct their implementation.',
    completeMaterials:['source','plan','draftReview','reviewGuide','catalog','recommendation','inputManifest']
  };
}

function diagnosticFields(value, at = ['recommendation']) {
  const found = [];
  if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) {
    const location = [...at, key];
    if (/error|warning|conflict|limit|capabilit|diagnostic|^issues$/i.test(key)) found.push({path:location, value:copy(item)});
    else found.push(...diagnosticFields(item, location));
  }
  return found;
}

/** Public worksheet shapes only: no business answers, review decisions or new validation rules. */
function publicDecisionContract(authoringMode = 'LEGACY_WORKSHEET') {
  const contract = {
    schemaVersion:'prototype-builder.public-review-contract/v1',
    purpose:'Fill the existing decisions worksheet from this entry. These are mechanical shapes, not semantic approval or browser evidence.',
    notation:'Text = nonempty string; SourceQuote = verbatim contiguous text from reviewSummary.sourceText; ControlId = an actual string in reviewSummary.controls; T[] = array; Map<T> = object keyed by existing names; ? suffix = optional property. Shape names below are not extra worksheet keys.',
    editing:{
      method:'JSON.parse the existing decisionsFile, patch only the authored decisions and allowed declarations, then JSON.stringify. Keep all existing keys and bindings; do not reconstruct the plan or replace the whole worksheet with a shape.',
      preserve:['schemaVersion','binding','decisions[].id','decisions[].code'],
      reviewBoundary:'Read the complete source and current configuration. Fill reviewer and complete only after actual review; retain pending when unknown and do not call apply-review.',
      configurationChanges:'For actual field, data, relation or page changes, revise an independent draft copy and use refresh-review. Decisions cannot replace entities, pages, actions or field types.',
      nextStep:'Use the receipt nextCommand with the complete packetFile after editing. Do not inspect implementation or reread the guide merely to discover these shapes.'
    },
    worksheet:{
      schemaVersion:'Keep prototype-builder.review-decisions/v2',
      binding:'Keep the complete generated object unchanged',
      reviewer:'Text identifying the actual reviewer',
      reviewStatus:'pending before actual review; complete when submitting to apply-review',
      decisions:'Decision[]; exactly one for every original pending item, keep id/code',
      additionalFindings:'Finding[]; explicit source clauses beyond pending, default []',
      businessFlowDiagram:'Flow | null',
      requirementAttestation:'Attestation | null',
      requirementCoverage:'Coverage | null',
      shellScope:'ShellScope | null',
      pageScopes:'Map<PageScope> keyed only by current page keys, default {}',
      entityMdf:'Map<MdfEntity> keyed only by current entity keys, default {}'
    },
    shapes:{
      Decision:{id:'Keep original id',code:'Keep original code',status:'resolved | unimplemented when applying; pending blocks application',
        sourceQuote:'SourceQuote',deliveredBy:'ControlId[]',decision:'Text explaining the actual decision'},
      Finding:{id:'Unique Text, also distinct from pending finding ids',sourceQuote:'SourceQuote',status:'resolved',
        deliveredBy:'ControlId[] with at least one item',resolution:{decision:'Text',sourceQuote:'SourceQuote'}},
      Coverage:{'unimplemented?':'Gap[]','approximated?':'Approximation[]','attested?':'Evidence[]','contextDeclarations?':'ContextPending[]','structureBindings?':'Preserve the original bound declaration; advanced authoring uses the existing source-structure contract'},
      Gap:{sourceQuote:'SourceQuote',reason:'Text'},
      Approximation:{sourceQuote:'SourceQuote',display:'Actual declared display being approximated',reason:'Text'},
      Evidence:{sourceQuote:'SourceQuote',evidence:'Unique actual ControlId or css:<shipped stylesheet.css>#<existing selector>; not free prose'},
      ContextPending:{sourceSha256:'SHA-256 of the complete original bytes',lineNumber:'1-based integer',lineSha256:'SHA-256 of the complete original line bytes, retaining CR before LF',classification:'CONTEXT_PENDING_REVIEW'},
      Attestation:{delivered:'FULL | PARTIAL',reason:'Text describing actual coverage and remaining limits'},
      ShellScope:{sourceQuote:'SourceQuote explicitly requiring the current shell'},
      PageScope:{'sourceQuote?':'SourceQuote','sourceQuotes?':'SourceQuote[]','titleSourceQuote?':'Complete exact title line uniquely belonging to this page','actionScopes?':'ActionScope[]','displayScopes?':'DisplayScope[]'},
      ActionScope:{action:'An action already declared on this page',surface:'toolbar | row',sourceQuote:'SourceQuote for that action and surface'},
      DisplayScope:{display:'status-transition | record-status | audit-info',sourceQuote:'SourceQuote for an actually configured display'},
      Flow:{choice:'generate | skip','diagramId?':'Actual diagram id','xmlFile?':'Actual XML file path','metadataFile?':'Actual bindings file path','baseRevision?':'Actual revision string','sourceQuote?':'SourceQuote for the choice'},
      MdfEntity:{'name?':'Actual business object name','code?':'snake_case object code','category?':'档案类 | 单据类','tableCode?':'PascalCase main-table code',
        'scenarios?':'Unique nonempty business scenario string[]','publicReference?':'boolean','dataAuth?':'boolean','fields?':'Map<MdfField> of actual internal detail/edit fields',
        'details?':'Map<MdfDetail> keyed by actual stored detail sources','enums?':'MdfEnum[]','uniqueConstraints?':'UniqueConstraint[]'},
      MdfDetail:{'name?':'Actual detail business name','code?':'PascalCase table code','fields?':'Map<MdfField> of actual detail fields','uniqueConstraints?':'UniqueConstraint[]'},
      MdfField:{'type?':'MdfType','code?':'camelCase field code','reference?':'Actual business reference or enum descriptor','hidden?':'boolean','unique?':'boolean','remarks?':'Text'},
      MdfEnum:{name:'Actual enum name',options:'MdfOption[]'},
      MdfOption:{code:'Nonempty string or finite number, unique after String(code)',name:'Text','sort?':'Finite number'},
      UniqueConstraint:{fields:'At least two distinct existing field keys; no duplicate field-set combination','message?':'Optional string'}
    },
    rules:{
      resolved:'Every resolved decision/finding needs at least one actual ControlId and exact source quotes. deliveredBy is beside resolution, never inside it. A real key or quote alone does not establish correct semantics.',
      unimplemented:'Use empty deliveredBy, a matching Coverage.unimplemented item with identical sourceQuote and reason, and explicit PARTIAL. SEMANTIC_REVIEW_REQUIRED cannot be unimplemented. Do not also mark the same unsupported clause resolved.',
      nulls:'Keep all worksheet keys. null retains the original flow, coverage, attestation or shell scope; it does not clear them. Preserve real gaps when supplying replacement coverage. Empty pageScopes/entityMdf add nothing.',
      full:'FULL must be an actual explicit review conclusion, then normal STRICT production must pass with no unimplemented, approximated, attested or contextDeclarations items. Mechanical apply success never establishes FULL correctness, T1 or T2.',
      scope:'Findings and source scopes are separate. Page scopes cannot create actions/fields; search and advanced-search do not use row/toolbar actionScopes. Title/background clauses still require review. Use only reviewSummary.actionScopeSurfaces for actionScopes; [] permits no row/toolbar source claim and does not mean the action is absent.',
      flow:'FLOW_DIAGRAM_CHOICE requires a real generate/skip choice. skip needs only choice; generate needs actual diagram inputs under the diagram workflow. xmlFile/metadataFile supplied here resolve relative to the authored decisions file.',
      mdf:'Metadata only describes actual internal detail/edit fields and stored details; it cannot create fields/tables or use list-only/external-related columns. Unknown name/category/reference semantics remain NEEDS_REVIEW and do not require a new HTML build just to change a claim.',
      mdfTypes:'text, bigText, multiLanguage, int, long, short, number, score, switch, date, dateTime, time, contact, credentialNo, link, image, attachment, position, singleOption, multipleOption, quote, quoteList, or supported Chinese names.',
      mdfReferences:'quote/quoteList use a real business name or 本应用:<object name>; option types use 已有:<enum name/code> or 新建:<enum name>. New enums need nonempty unique names/options covering the actual UI choices/default. Do not invent platform ids or turn a reference picker into an enum. Advanced MDF cases may read workflows/mdf-business-object.md once.',
      mdfConstraints:'Unique means whole-table unique, not within one document. Existing reference/multiple-reference/parent-reference fields cannot be unique. Object/table/field codes follow snake_case/PascalCase/camelCase. Public-reference default follows category; dataAuth defaults false, not an inferred authorization system.',
      evidence:'Keep original source, worksheet binding and packet. Unknown semantics stay unresolved; no automatic control assignment, FULL signing, source rewriting or operation PASS.'
    }
  };
  if (authoringMode === 'BOUND_AUTHORED_ANSWERS') {
    contract.schemaVersion = 'prototype-builder.public-review-contract/v2';
    contract.purpose = 'Use the receipt authoring template for bound answers. worksheet describes the full legacy format and shared declaration shapes; never copy its schemaVersion or binding into answers. Neither input is semantic approval or browser evidence.';
    contract.editing.method = 'When review.authoring is present, write a new answersFile from its template; keep the original unsigned decisionsFile unchanged. Fill only actual review answers and optional declarations. Do not read or rewrite the complete worksheet bindings.';
    contract.editing.preserve = ['answers.schemaVersion','answers.entrySha256','decisions[].id','decisions[].code'];
    contract.editing.legacyWorksheet = 'Only for an old receipt without authoring, or an explicit legacy invocation without --answers: JSON.parse a worksheet copy, patch allowed declarations, and retain its original schemaVersion, complete binding and id/code.';
    contract.editing.nextStep = 'Execute the receipt complete nextCommand with packetFile, unchanged decisionsFile and authored answersFile. The legacy worksheet path omits --answers. Do not mix the two input shapes.';
    contract.answers = {schemaVersion:'Keep prototype-builder.review-answers/v1', entrySha256:'Keep the current receipt template entrySha256',
      reviewer:contract.worksheet.reviewer, reviewStatus:contract.worksheet.reviewStatus, decisions:contract.worksheet.decisions,
      optionalDeclarations:['additionalFindings','businessFlowDiagram','requirementAttestation','requirementCoverage','shellScope','pageScopes','entityMdf'],
      forbidden:['binding','worksheet schemaVersion','plan fields']};
    contract.controlIds = {valueType:'string',registry:'reviewSummary.controls',deliveredBy:'string[]; exact current registry members, never objects or labels; alongside resolution, not inside it',findingFormat:'shapes.Finding',decisionFormat:'shapes.Decision'};
    contract.flowExamples = {skip:{choice:'skip'}};
    contract.rules.nulls = 'In answers, omitted optional declarations preserve the original worksheet defaults. In legacy worksheet mode, retain every worksheet key. In both modes null retains the original flow, coverage, attestation or shell scope; it cannot clear gaps. Empty pageScopes/entityMdf add nothing.';
    contract.rules.flow = 'FLOW_DIAGRAM_CHOICE needs an actual generate/skip choice. skip needs only choice; do not add an optional sourceQuote unless it passes the same complete-clause and context rules as production. generate needs actual diagram inputs. xmlFile/metadataFile resolve relative to the authored answersFile when --answers is used, otherwise the authored decisionsFile.';
  }
  return contract;
}

/** Current bound-answer route; the legacy worksheet help remains in v1/v2 entries. */
function currentDecisionContract(nativeFileRead) {
  const previous = publicDecisionContract('BOUND_AUTHORED_ANSWERS');
    previous.shapes.Coverage['sourceBindings?']='SourceBindings; unsigned reviewSummary.sourceBindingSuggestions supplies exact locators, never approval or completed workflow evidence';
    Object.assign(previous.shapes,{
      SourceBindings:{'documentScope?':'DocumentScope','workflowObligations?':'WorkflowBinding[]','userReplies?':'UserReplyBinding[]','referenceArtifacts?':'ReferenceArtifactBinding[]','questionnaires?':'QuestionnaireBinding[]','referenceAnswers?':'ReferenceAnswerBinding[]','provenancePolicies?':'ProvenancePolicyBinding[]','hostFrame?':'HostFrameBinding'},
      UserReplyBinding:{documentSha256:'Complete original submitted JSON reply SHA-256; fresh proof binds syntax and purpose/frame/terminal answers to actual projection. Questions and provenance text remain required; no user authentication or approval is inferred.'},
      HostFrameBinding:{targetHost:'Exact delivery target from the original submitted host declaration; not authenticated runtime identity',priorReplyDocumentSha256:'Complete original common submitted JSON retained unchanged',policy:'SourceSpan naming the complete current host-only frame statement and the other hosts',update:'ArtifactJsonLocator selecting a registered original user_message event',updateQuote:'Complete current host-only latest frame sentence; historical common frame is superseded for that target only, purpose and terminal remain independently checked'},
      ProvenancePolicyBinding:{kind:'input-integrity | artifact-integrity | reference-projection-boundary | reference-query-provenance | original-business-authority | message-authentication-boundary | unselected-candidate-history',documentSha256:'Original input SHA',start:'Exact canonical sourceParts occurrence start',end:'Exclusive UTF-16 end',sourceQuote:'One complete fixed provenance clause; no business-body exemption','artifactSha256s?':'artifact-integrity only: all and only original cited registered artifacts','referenceDocumentSha256?':'reference-* only: actual original technical mapping, reverified against same-field actual projections','businessDocumentSha256?':'original-business-authority only: complete retained business original','candidate?':'unselected-candidate-history only: complete frozen candidate JSON locator, original bytes and unselected state rechecked'},
      ReferenceAnswerBinding:{kind:'field-choice | reference-policy',documentSha256:'Original same-call submitted reply transcript SHA',dataset:'Actual business entity',field:'field-choice only: exact same-field key',fields:'reference-policy only: exact declared field-key sequence',record:'field-choice only: complete frozen submitted reply JSON locator',candidate:'field-choice only: complete frozen unselected historical options JSON locator',referenceDocumentSha256:'Optional actual reference mapping original SHA; current referenceArtifacts are reverified, no native identity or approval is asserted'},
      QuestionnaireBinding:{documentSha256:'Original submitted JSON reply SHA; questions must be purely about the actual entity usage/frame/terminal',transcriptDocumentSha256:'Optional original literal same-call question/answer transcript SHA; unknown or embedded business clauses retain their own coverage, speaker identity and acceptance are not asserted',transcriptArtifactSha256:'Optional complete frozen literal transcript SHA registered by --evidence-file and original path/SHA citation; mutually exclusive with transcriptDocumentSha256; artifact body is not active page requirements',digestDocumentSha256:'Optional compact executor digest SHA; requires distinct retained same-call literal transcript, byte-equal business body, current hostFrame and reference-policy proofs; body and ongoing workflow remain required, attribution is unverified'},
      ReferenceArtifactBinding:{dataset:'Actual business dataset',field:'Actual same-field key',sources:'SourceSpan[] selecting complete original field-scoped lines; never whole attachments',current:'ArtifactJsonLocator[] selecting one current result or a verified old/new pair',catalog:'ArtifactJsonLocator for a frozen metadata_lookup result',entityXmlSha256:'Optional original entity XML SHA for exact identity column labels; proof supplies no candidates, user selection or backend connection'},
      ArtifactJsonLocator:{sha256:'Explicit --evidence-file frozen artifact SHA',pointer:'Exact absolute JSON pointer',decodedPointer:'Optional pointer inside a JSON string selected by pointer'},
      DocumentScope:{documentSha256:'Original DOCX SHA-256',section:{paragraph:'Actual Word heading paragraph',path:'Exact unique heading path named by original user'},authority:'SourceSpan with the complete explicit background and section-selection statement'},
      SourceSpan:{documentSha256:'Original text-input SHA-256',start:'UTF-16 offset in complete normalized requirement',end:'Exclusive UTF-16 offset',sourceQuote:'Exact original bytes at this occurrence'},
      WorkflowBinding:{kind:'public-generation-route | source-reading | local-simulation | delivery-artifacts | diagnostic-records | historical-record-preservation | clarification-reuse',documentSha256:'Original text-input SHA-256',start:'Exact sourceParts occurrence start',end:'Exact sourceParts occurrence end',sourceQuote:'Complete exact instruction occurrence; no Word business clauses'}
    });
  const {legacyWorksheet, ...editing} = previous.editing;
  return {
    schemaVersion:'prototype-builder.public-review-contract/v3',
    purpose:'Read this authoring route first, then review the complete source and current configuration once. Write only a new bound answers file; the unchanged unsigned decisions file is verifier input, not another required reading step.',
    authoring:{
      mode:'BOUND_AUTHORED_ANSWERS',
      template:'Use receipt.continuation.authoring.template and its exact current entrySha256; keep decisionsFile unchanged.',
      next:'Write answersFile after the complete review, then execute the receipt exact nextCommand.',
      defaults:{additionalFindings:[],businessFlowDiagram:null,requirementAttestation:null,requirementCoverage:null,shellScope:null,pageScopes:{},entityMdf:{}},
      defaultMeaning:'Omitted optional answers use these unsigned worksheet defaults. null retains the corresponding original planContext declaration; it does not clear gaps or sign FULL.',
      completeRead:['reviewSummary.sourceText','planContext','reviewSummary.entities','reviewSummary.pages','reviewSummary.tables','reviewSummary.data','reviewSummary.pending','reviewSummary.controls'],
      reading:{
        route:(nativeFileRead?'When fileReadRanges is returned, read those consecutive lines of entryFile once with the native text reader. Otherwise use receipt.continuation.reading.nextReadCommand (read-review-entry).':'Prefer receipt.continuation.reading.nextReadCommand (read-review-entry).')+' Start at UTF-8 byte offset 0 with the bound entrySha256, then follow each response.nextReadCommand. Review all contiguous fragments of that same entry before authoring; only the final response.complete after all preceding fragments means the entry has been read.',
        truncated:'A persisted-output pointer, preview or truncated response is not a complete fragment. Recover the full corresponding fragment before following its nextReadCommand; never skip directly to a later line or byte offset. Reading metadata or a final fragment alone does not prove complete review.'
      },
      noExtraRead:'The current entry and receipt template contain the authoring contract. Do not reread decisionsFile or the full packet merely to rediscover defaults or bindings.'
    },
    sourceCoverage:{
      mandatoryBeforeFULL:true, source:'reviewSummary.sourceText',
      boundary:'Review every original clause, not only pending items. Findings are semantic conclusions; their sourceQuote/deliveredBy do not automatically become production source ownership.',
      legalPaths:{
        page:'pageScopes.<actual page key>.sourceQuotes: exact individual requirements delivered by that page. Do not bind unrelated clauses or use the whole source as a coverage shortcut.',
        field:'Actual entity/detail field source evidence in the draft. Configuration/provenance changes require an independent draft and refresh; answers do not replace fields or data.',
        action:'pageScopes.<actual page key>.actionScopes, only for actions and surfaces already listed in reviewSummary.actionScopeSurfaces.',
        structure:'Markdown field-table formatting is proved by the existing fresh current-field-projection check of every source row, order and unchanged provenance on one current surface after complete agent review. This does not require another literal heading finding or a finding listing every field control. Existing pending decisions still require actual review; heading findings remain audit context, and page or field IDs cannot replace that projection proof. Actual field rows and business clauses retain their own source ownership requirements.',
        unsupported:'requirementCoverage.unimplemented with an exact quote and reason, and PARTIAL; unknown semantics remain unresolved.'
      },
      preflight:'For supported standard PC delivery scopes, a FULL application runs the same materialize/seal source gates before writing the reviewed plan. Other delivery routes retain their existing production entry and gates. Any missing clauses are returned in full; no decision, source mapping or native PASS is supplied.'
    },
    answers:previous.answers, controlIds:previous.controlIds,
    editing, flowExamples:previous.flowExamples,
    notation:previous.notation,
    shapes:{...previous.shapes,ActionScope:{...previous.shapes.ActionScope,surface:'toolbar | row | footer'}},
    rules:{...previous.rules,
      scope:'Findings and source scopes are separate. Page scopes cannot create actions/fields; search and advanced-search do not use actionScopes. Title/background clauses still require review. Use only reviewSummary.actionScopeSurfaces for actionScopes; toolbar includes available built-in document header controls (such as edit and return); footer denotes available editor footer controls. These locations do not grant custom toolbar.actions. [] permits no location claim.',
      nulls:'Omitted optional answers use authoring.defaults. null retains the corresponding original planContext declaration. Empty pageScopes/entityMdf add nothing.'}
  };
}

function withVisualContract(contract,visuals){
  if(!visuals?.images?.length)return contract;
  contract.sourceVisualReview=sourceVisualReviewContract(visuals);
  if(contract.answers)contract.answers.requiredForImages=['sourceVisualReview'];
  if(contract.worksheet)contract.worksheet.sourceVisualReview='Use sourceVisualReview.template; original images require actual per-occurrence comparison before application.';
  if(contract.authoring)contract.authoring.completeRead.push('source.visuals','decisionContract.sourceVisualReview');
  return contract;
}

/** Version is pinned by packet bytes; old path-only references retain exact v1 reconstruction. */
export function reviewEntryAuthoringMode(packet) {
  const reference = packet.reviewEntry;
  allowed(reference, ['path','schemaVersion','authoringMode','nativeFileRead'], 'Review entry reference');
  if (Object.hasOwn(reference,'nativeFileRead') && (reference.nativeFileRead !== true || reference.schemaVersion !== 'prototype-builder.review-entry/v3')) throw Error('Unsupported review entry file reading contract');
  if (Object.keys(reference).length === 1 && nonempty(reference.path)) return 'LEGACY_WORKSHEET';
  if (['prototype-builder.review-entry/v2','prototype-builder.review-entry/v3'].includes(reference.schemaVersion) && reference.authoringMode === 'BOUND_AUTHORED_ANSWERS' && nonempty(reference.path)) return reference.authoringMode;
  throw Error('Review entry schema/authoring mode is missing or unsupported; preserve the packet-bound version');
}

/** Physical first-read entry, recomputed from bound originals; never a second plan. */
export function buildReviewEntry({packet, packetArtifact}) {
  const authoringMode = reviewEntryAuthoringMode(packet);
  const {pages, entities, ...planContext} = copy(packet.plan);
  const {text, ...source} = copy(packet.source);
  const current = packet.reviewEntry.schemaVersion === 'prototype-builder.review-entry/v3';
  const result = {
    schemaVersion:current ? 'prototype-builder.review-entry/v3' : authoringMode === 'BOUND_AUTHORED_ANSWERS' ? 'prototype-builder.review-entry/v2' : 'prototype-builder.review-entry/v1',
    ...(authoringMode === 'BOUND_AUTHORED_ANSWERS' ? {authoringMode} : {}), status:'UNSIGNED_REVIEW_ENTRY',
    productionApproved:false, packet:copy(packetArtifact), artifacts:copy(packet.artifacts),
    source, planContext, reviewSummary:copy(packet.reviewSummary), decisionContract:withVisualContract(publicDecisionContract(authoringMode),packet.source?.visuals),
    recommendationDiagnostics:diagnosticFields(packet.recommendation),
    inputProvenance:copy(packet.inputManifest),
    readingBoundary:'Read this entry once. It contains the complete source, current plan context, entities, pages, deduplicated tables, data and pending items. The full packet remains the apply-review input; do not pass this entry as --packet.',
    limits:['This entry is not a reviewed plan, a source-coverage verdict or a production approval.',
      'Original artifacts and the complete packet remain available by exact path, SHA-256 and bytes. Catalog and recommendation bodies are not duplicated here.']
  };
  if (!current) return result;
  const {schemaVersion, authoringMode:mode, status, productionApproved, decisionContract, ...materials} = result;
  materials.readingBoundary=(packet.reviewEntry.nativeFileRead?'Review this complete physical entry once using its receipt fileReadRanges. Without a complete native file read, use the bound read-review-entry fragments,':'Review this complete entry through the bound read-review-entry fragments,')+' starting at offset 0 and following every nextReadCommand. Persisted-output pointers, previews and truncated fragments are incomplete; recover the same fragment before continuing. No source or configuration is omitted. The full packet remains apply-review input; do not pass this entry as --packet.';
  return {schemaVersion, authoringMode:mode, status, productionApproved,
    decisionContract:withVisualContract(currentDecisionContract(packet.reviewEntry.nativeFileRead),packet.source?.visuals), ...materials};
}

export function readBoundReviewPacket(file) {
  const input = read(file), packet = JSON.parse(input.bytes);
  if (packet.schemaVersion !== 'prototype-builder.review-packet/v2' || packet.status !== 'UNSIGNED_REVIEW_PACKET' || packet.productionApproved !== false) throw Error('Current unsigned review packet v2 required; --packet must name the complete packet, not the review entry; prepare fresh materials');
  if (!object(packet.reviewEntry) || !nonempty(packet.reviewEntry.path)) throw Error('Review packet v2 requires its physical review entry; prepare fresh materials');
  const authoringMode = reviewEntryAuthoringMode(packet);
  if (!object(packet.artifacts) || !object(packet.plan)) throw Error('Review packet artifacts and plan required');
  const snapshots = [input];
  for (const name of ['requirement','draft','review','reviewGuide','catalog','recommendation','guideRequirement']) {
    if (!object(packet.artifacts[name])) throw Error('Review packet is missing artifact ' + name);
  }
  const originals = {};
  for (const [name, artifact] of Object.entries(packet.artifacts)) {
    if (!nonempty(artifact.path) || !nonempty(artifact.sha256)) throw Error('Invalid packet artifact ' + name);
    const current = read(artifact.path);
    if (current.artifact.sha256 !== artifact.sha256 || current.artifact.bytes !== artifact.bytes) throw Error('Stale or changed review artifact: ' + name);
    snapshots.push(current); originals[name] = current;
  }
  const source = originals.requirement.bytes.toString('utf8');
  if (packet.source?.text !== source || originals.guideRequirement.artifact.sha256 !== originals.requirement.artifact.sha256) throw Error('Packet source differs from the original requirement');
  const values = {draft:packet.plan, review:{...packet.draftReview, plan:packet.plan}, reviewGuide:packet.reviewGuide,
    catalog:packet.catalog, recommendation:packet.recommendation, ...(originals.inputManifest ? {inputManifest:packet.inputManifest} : {})};
  for (const [name, value] of Object.entries(values)) {
    if (!isDeepStrictEqual(value, JSON.parse(originals[name].bytes))) throw Error('Packet content differs from artifact: ' + name);
  }
  if(!isDeepStrictEqual(packet.source?.visuals??null,packet.inputManifest?.visuals??null))throw Error('Review source images differ from the bound input manifest');
  for(const image of packet.inputManifest?.visuals?.images||[])if(image.asset){
    const current=read(image.asset.path);
    if(current.artifact.sha256!==image.asset.sha256||current.artifact.bytes!==image.asset.bytes)throw Error('Original image changed after preparation');
    snapshots.push(current);
  }
  const expectedSummary = buildReviewSummary({plan:packet.plan, draftReview:packet.draftReview, reviewGuide:packet.reviewGuide, source:packet.source, authoringMode});
  if (!isDeepStrictEqual(packet.reviewSummary, expectedSummary)) throw Error('Review summary differs from the bound original artifacts; prepare a fresh packet');
  const draftRoot = fs.realpathSync(path.dirname(originals.draft.artifact.path));
  const reference = (ref, label) => {
    if (!nonempty(ref)) throw Error(label + ' must retain its original path');
    const target = fs.realpathSync(path.resolve(draftRoot, ref));
    if (target !== draftRoot && !target.startsWith(draftRoot + path.sep)) throw Error(label + ' escapes the original plan directory');
    const current = read(target); snapshots.push(current); return current;
  };
  const requirementReference = reference(packet.plan.requirement, 'requirement');
  if (requirementReference.artifact.sha256 !== originals.requirement.artifact.sha256) throw Error('Plan requirement differs from the bound original source');
  const cleanedReference = packet.plan.cleanedRequirement != null ? reference(packet.plan.cleanedRequirement, 'cleanedRequirement') : null;
  if (cleanedReference && (cleanedReference.artifact.sha256 !== originals.requirement.artifact.sha256 || cleanedReference.artifact.sha256 !== packet.reviewGuide.binding?.cleanedRequirementSha256)) {
    throw Error('This review packet does not support different cleaned requirement text; retain that material and use the normal reviewed-plan workflow');
  }
  const original = packet.source?.original;
  if (original?.path && original.sha256) {
    const current = read(original.path);
    if (current.artifact.sha256 !== original.sha256) throw Error('Original request changed after preparation');
    snapshots.push(current);
  }
  for (const item of packet.inputManifest?.sources || []) {
    for (const file of [item.originalPath, item.snapshotPath].filter(Boolean)) {
      const current = read(file);
      if (current.artifact.sha256 !== item.sha256) throw Error('Original attachment changed after preparation');
      snapshots.push(current);
    }
  }
  if (!fs.existsSync(packet.reviewEntry.path)) throw Error('Review entry is missing; prepare fresh materials');
  const entry = read(packet.reviewEntry.path);
  const expectedEntry = buildReviewEntry({packet, packetArtifact:input.artifact});
  if (!isDeepStrictEqual(JSON.parse(entry.bytes), expectedEntry)) throw Error('Review entry differs from the bound packet or original artifacts; stale or mismatched review entry');
  snapshots.push(entry);
  return {input, packet, source, originals, snapshots, requirementReference, cleanedReference, entry};
}
function bindingFor(bound) {
  const {input, originals, packet, entry} = bound;
  return {entry:copy(entry.artifact), packetSha256:input.artifact.sha256, draftSha256:originals.draft.artifact.sha256,
    requirementSha256:originals.requirement.artifact.sha256, reviewGuideSha256:originals.reviewGuide.artifact.sha256,
    registrySha256:packet.reviewGuide.binding?.registrySha256 ?? null};
}
function recheck(snapshots) {
  for (const input of snapshots) if (read(input.artifact.path).artifact.sha256 !== input.artifact.sha256) throw Error('Review input changed during inspection: ' + input.artifact.path);
}
function writeNew(file, value) {
  const target = path.resolve(file);
  if (fs.existsSync(target)) throw Error('Review output must be a new file');
  fs.mkdirSync(path.dirname(target), {recursive:true});
  fs.writeFileSync(target, JSON.stringify(value, null, 2) + '\n', {flag:'wx'});
  return read(target).artifact;
}
function unsignedWorksheet(bound) {
  const {packet} = bound;
  return {
    schemaVersion:'prototype-builder.review-decisions/v2', binding:bindingFor(bound),
    reviewer:'', reviewStatus:'pending',
    decisions:pendingItems(packet).map(item => ({
      id:item.id, code:item.code, status:'pending',
      sourceQuote:typeof item.sourceQuote === 'string' ? item.sourceQuote : '',
      deliveredBy:[], decision:''
    })),
    additionalFindings:[], businessFlowDiagram:null, requirementAttestation:null,
    requirementCoverage:null, shellScope:null, pageScopes:{}, entityMdf:{},
    ...(packet.source?.visuals?.images?.length?{sourceVisualReview:sourceVisualReviewTemplate(packet.source.visuals)}:{})
  };
}
export function createReviewDecisions({packetFile, outputFile}) {
  if (fs.existsSync(path.resolve(outputFile))) throw Error('Review decisions output must be a new file');
  const bound = readBoundReviewPacket(packetFile), worksheet = unsignedWorksheet(bound);
  recheck(bound.snapshots);
  return {...writeNew(outputFile, worksheet), status:'UNREVIEWED_DECISIONS', productionApproved:false};
}

/** One current-entry token replaces manual transcription of the complete immutable binding. */
export function buildReviewAnswersTemplate(worksheet) {
  return {schemaVersion:'prototype-builder.review-answers/v1', entrySha256:worksheet.binding.entry.sha256,
    reviewer:'', reviewStatus:'pending', decisions:worksheet.decisions.map(({id,code}) => ({
      id, code, status:'pending', sourceQuote:'', deliveredBy:[], decision:''
    })),...(worksheet.sourceVisualReview?{sourceVisualReview:copy(worksheet.sourceVisualReview)}:{})};
}

/** Apply only authored review declarations. Do not alter business fields, records, types or gates. */
export async function applyReviewDecisions({packetFile, decisionsFile, answersFile, outputFile}) {
  if (fs.existsSync(path.resolve(outputFile))) throw Error('Reviewed plan output must be a new file');
  const answerInput = answersFile ? read(answersFile) : null;
  let answers;
  if (answerInput) {
    try { answers = JSON.parse(answerInput.bytes); }
    catch (error) {
      throw new Error(`Invalid JSON in --answers ${answersFile}: ${error.message}. Load the current receipt's authoring.template as an object, set the reviewed values, and write it using JSON.stringify or json.dump to preserve quotes and newlines. Retry this same apply-review command with the same packet and decisions.`, {cause:error});
    }
  }
  const bound = readBoundReviewPacket(packetFile), decisionInput = read(decisionsFile);
  let supplied = JSON.parse(decisionInput.bytes);
  const {packet, source, originals} = bound;
  const layoutSupport=assertSupportedLayout({source,plan:packet.plan,stage:'apply-review'});
  if(layoutSupport.status==='LAYOUT_SWITCH_ACCEPTED')validateUsageIntent(packet.plan.usageIntent,{source,required:true});
  allowed(supplied, ['schemaVersion','binding','reviewer','reviewStatus','decisions','additionalFindings',
    'businessFlowDiagram','requirementAttestation','requirementCoverage','shellScope','pageScopes','entityMdf','sourceVisualReview'], 'Review decisions');
  if (supplied.schemaVersion !== 'prototype-builder.review-decisions/v2' || !isDeepStrictEqual(supplied.binding, bindingFor(bound))) throw Error('Review decisions have stale or mismatched input bindings (v2 entry binding required); prepare fresh materials');
  if (answerInput) {
    if (!isDeepStrictEqual(supplied, unsignedWorksheet(bound))) throw Error('--answers requires the unchanged unsigned decisions worksheet; retain the original template');
    allowed(answers, ['schemaVersion','entrySha256','reviewer','reviewStatus','decisions','additionalFindings',
      'businessFlowDiagram','requirementAttestation','requirementCoverage','shellScope','pageScopes','entityMdf','sourceVisualReview'], 'Authored review answers');
    if (answers.schemaVersion !== 'prototype-builder.review-answers/v1' || answers.entrySha256 !== bound.entry.artifact.sha256) throw Error('Review answers have stale or mismatched current-entry binding');
    if (answers.reviewStatus !== 'complete' || !nonempty(answers.reviewer) || !Object.hasOwn(answers,'decisions')) throw Error('Authored answers require an actual reviewer, explicit complete reviewStatus and every decision');
    const {schemaVersion, entrySha256, ...authored} = answers;
    supplied = {...supplied, ...copy(authored)};
  }
  if (supplied.reviewStatus !== 'complete' || !nonempty(supplied.reviewer)) throw Error('Actual reviewer and explicit complete reviewStatus required; pending review is not approved');
  const visualContext=await loadParsedRequirementInput({requirementFile:bound.requirementReference.artifact.path,source});
  assertSourceVisualBinding(packet.source?.visuals,visualContext?.manifest?.visuals);
  const visualReview=assertSourceVisualReview({visuals:visualContext?.manifest?.visuals,review:supplied.sourceVisualReview,source,
    plan:packet.plan,planFile:originals.draft.artifact.path,controlKeys:packet.reviewSummary.controls,parsedInput:visualContext?.parsedInput,inputContext:visualContext});
  const authoredRepair=(message,issues,controlIds=packet.reviewSummary.controls)=>planningRepairError(message,{command:'apply-review',code:'REPAIR_AUTHORED_REVIEW',
    nextAction:{kind:'REPAIR_AUTHORED_ANSWERS',file:(answerInput||decisionInput).artifact.path,
      instruction:'Repair only the listed mechanical fields using this bound entry and its actual control registry. deliveredBy is a nonempty array of ControlId strings beside resolution, never inside it. Select controls only after actual semantic review; no choice or approval is supplied by this diagnostic.'},
    issues,entry:{path:bound.entry.artifact.path,sha256:bound.entry.artifact.sha256},allowedControlIds:copy(controlIds),
    retryArguments:['apply-review','--packet',path.resolve(packetFile),'--decisions',path.resolve(decisionsFile),...(answersFile?['--answers',path.resolve(answersFile)]:[]),'--out',path.resolve(outputFile)],
    retryAfter:'Correct the same authored file, then run the exact retryCommand. Preserve the packet, unsigned worksheet, source snapshots and request timeline.'});
  const expected = pendingItems(packet);
  if (!Array.isArray(supplied.decisions) || supplied.decisions.length !== expected.length) throw Error('Every original pending item needs exactly one explicit decision');
  const byId = new Map(),deliveredByIssues=[];
  for (const item of supplied.decisions) {
    allowed(item, ['id','code','status','sourceQuote','deliveredBy','decision'], 'Pending decision');
    if (!expected.some(value => value.id === item.id && value.code === item.code) || byId.has(item.id)) throw Error('Unknown or duplicate pending decision: ' + item.id);
    if (!['resolved','unimplemented'].includes(item.status)) throw Error('Pending/unresolved decision remains: ' + item.id + '; retain the unknown issue instead of signing it resolved');
    if(visualReview&&item.code==='SOURCE_VISUAL_REVIEW'&&item.status!=='resolved')throw Error('SOURCE_VISUAL_REVIEW_REQUIRED: 图片观察和图文冲突不能用 unimplemented/PARTIAL 核销。');
    if (!nonempty(item.decision) || !nonempty(item.sourceQuote)) throw Error('Decision and exact original sourceQuote required: ' + item.id);
    if (!source.includes(item.sourceQuote)) throw Error('Decision and exact original sourceQuote required: ' + item.id + '. This quote does not occur in the bound source. Copy the exact span from reviewSummary.sourceText, including its original punctuation, serialize the answers, and retry the same command.');
    if (!Array.isArray(item.deliveredBy)) deliveredByIssues.push({code:'DECISION_DELIVERED_BY_ARRAY_REQUIRED',jsonPath:'$.decisions['+supplied.decisions.indexOf(item)+'].deliveredBy',decisionId:item.id});
    byId.set(item.id, item);
  }
  if(deliveredByIssues.length)throw authoredRepair('Decision deliveredBy must be an array: '+deliveredByIssues.map(item=>item.decisionId).join(', '),deliveredByIssues);
  const plan = copy(packet.plan);
  if(visualReview)plan.sourceVisualReview=copy(supplied.sourceVisualReview);
  if (supplied.requirementCoverage !== null) {
    if (!object(supplied.requirementCoverage)) throw Error('Explicit requirementCoverage must be an object');
    plan.requirementCoverage = copy(supplied.requirementCoverage);
  }
  if (supplied.requirementAttestation !== null) {
    allowed(supplied.requirementAttestation, ['delivered','reason'], 'requirementAttestation');
    if (!['FULL','PARTIAL'].includes(supplied.requirementAttestation.delivered) || !nonempty(supplied.requirementAttestation.reason)) throw Error('Explicit FULL/PARTIAL attestation and reason required');
    plan.requirementAttestation = copy(supplied.requirementAttestation);
  }
  const findings = [];
  for (const item of expected.map(value => byId.get(value.id))) {
    if (item.status === 'unimplemented') {
      if (item.code === 'SEMANTIC_REVIEW_REQUIRED' || item.deliveredBy.length || plan.requirementAttestation?.delivered !== 'PARTIAL' ||
          !plan.requirementCoverage?.unimplemented?.some(gap => gap.sourceQuote === item.sourceQuote && nonempty(gap.reason))) {
        throw Error('Unimplemented decisions need explicit matching coverage, PARTIAL, and no invented deliveredBy: ' + item.id);
      }
    } else findings.push({id:item.id, sourceQuote:item.sourceQuote, status:'resolved', deliveredBy:copy(item.deliveredBy),
      resolution:{decision:item.decision, sourceQuote:item.sourceQuote}});
  }
  if (!Array.isArray(supplied.additionalFindings)) throw Error('additionalFindings must retain explicit source-clause reviews');
  plan.semanticReview = {status:'complete', method:'agent', reviewer:supplied.reviewer,
    findings:[...copy(packet.plan.semanticReview?.findings || []), ...findings, ...copy(supplied.additionalFindings)], rules:copy(packet.plan.semanticReview?.rules || []), unresolved:[]};
  if (supplied.businessFlowDiagram !== null) {
    allowed(supplied.businessFlowDiagram, ['choice','diagramId','xmlFile','metadataFile','baseRevision','sourceQuote'], 'businessFlowDiagram');
    plan.businessFlowDiagram = copy(supplied.businessFlowDiagram);
    for (const key of ['xmlFile','metadataFile']) if (nonempty(plan.businessFlowDiagram[key])) plan.businessFlowDiagram[key] = path.resolve(path.dirname((answerInput || decisionInput).artifact.path), plan.businessFlowDiagram[key]);
  }
  if (expected.some(item => item.code === 'FLOW_DIAGRAM_CHOICE') && !['generate','skip'].includes(plan.businessFlowDiagram?.choice)) throw Error('FLOW_DIAGRAM_CHOICE requires an explicit generate/skip decision');
  if (plan.businessFlowDiagram?.sourceQuote != null) {
    const scope=plan.businessFlowDiagram;
    if (!nonempty(scope.sourceQuote)||!source.includes(scope.sourceQuote)) throw Error('Flow sourceQuote must come from the current original requirement');
    // The same scope parsers and source partition as normal STRICT production.
    const {simpleDiagramScope,compoundDiagramScope,hasCompoundDiagramOccurrence,nodeChainDiagramScope}=await import('./diagram-scope-quote.mjs');
    const {requiredNarrative}=await import('./required-rule-review.mjs');
    const {sourceParts}=await import('./source-disposition.mjs');
    const semanticSource=requiredNarrative(source),simple=simpleDiagramScope(scope,semanticSource),compound=compoundDiagramScope(scope,source),chain=nodeChainDiagramScope(scope,source);
    const flat=value=>String(value||'').replace(/[。；;，,、：:\s]/g,'');
    if ((!compound&&hasCompoundDiagramOccurrence(scope,source))||!(simple||compound||chain)||
      !(simple||compound||sourceParts(semanticSource).required.some(sentence=>flat(sentence)===flat(scope.sourceQuote))||source.includes('（'+scope.sourceQuote+'）')||source.includes('('+scope.sourceQuote+')'))) {
      throw Error('Flow sourceQuote fails the normal production complete-clause/context rules. A reviewed skip needs only {"choice":"skip"}; omit the optional scope quote instead of inventing or rewriting original text.');
    }
  }
  if (supplied.shellScope !== null) {
    allowed(supplied.shellScope, ['sourceQuote'], 'shellScope');
    if (!nonempty(supplied.shellScope.sourceQuote) || !source.includes(supplied.shellScope.sourceQuote)) throw Error('Shell scope needs an exact original quote');
    plan.shellScope = copy(supplied.shellScope);
  }
  if (!object(supplied.pageScopes)) throw Error('pageScopes must name existing pages only');
  for (const [key, scope] of Object.entries(supplied.pageScopes)) {
    const page = plan.pages.find(item => item.key === key);
    if (!page) throw Error('Unknown page scope: ' + key);
    allowed(scope, ['sourceQuote','sourceQuotes','titleSourceQuote','actionScopes','displayScopes'], 'pageScopes.' + key);
    for (const name of ['sourceQuote','titleSourceQuote']) if (scope[name] != null && (!nonempty(scope[name]) || !source.includes(scope[name]))) throw Error('Page scope quote missing from original: ' + key);
    if (scope.sourceQuotes != null && (!Array.isArray(scope.sourceQuotes) || scope.sourceQuotes.some(quote => !nonempty(quote) || !source.includes(quote)))) throw Error('Page sourceQuotes must remain exact original quotes');
    for (const name of ['actionScopes','displayScopes']) if (scope[name] != null) {
      if (!Array.isArray(scope[name])) throw Error(name + ' must be an array');
      for (const item of scope[name]) {
        if (!object(item) || !nonempty(item.sourceQuote) || !source.includes(item.sourceQuote)) throw Error(name + ' requires exact original quotes');
        if (name === 'actionScopes' && !page.actions.includes(item.action)) throw Error('Action scope cannot create an undeclared action: ' + key + '.' + item.action);
      }
    }
    Object.assign(page, copy(scope));
  }
  if (!object(supplied.entityMdf)) throw Error('entityMdf must be an explicit object, never inferred');
  for (const [entity, mdf] of Object.entries(supplied.entityMdf)) {
    if (!Object.hasOwn(plan.entities || {}, entity) || !object(mdf)) throw Error('MDF declaration must target an actual current entity: ' + entity);
    plan.entities[entity].mdf = copy(mdf);
  }
  if (plan.requirementAttestation?.delivered === 'FULL' &&
      ['unimplemented','approximated','attested','contextDeclarations'].some(key => plan.requirementCoverage?.[key]?.length)) throw Error('FULL cannot accompany declared incomplete coverage');
  const {normalizeEditSaveScopes, resolveRequirementPath, validateAttestedCoverage} = await import('../scripts/requirement-plan.mjs');
  validateAttestedCoverage(plan.requirementCoverage?.attested);
  normalizeEditSaveScopes(plan, source);
  const originalGuide = await buildReviewGuide({plan:packet.plan, source, planFile:originals.draft.artifact.path,
    planBytes:originals.draft.bytes, requirementFile:originals.guideRequirement.artifact.path});
  for (const key of ['projectionSha256','registrySha256','findingControlIdsSha256','schemaSha256']) {
    if (originalGuide.binding?.[key] !== packet.reviewGuide.binding?.[key]) throw Error('Runtime guidance changed; prepare fresh review materials');
  }
  if (originalGuide.controlRegistryStatus !== 'STRUCTURALLY_RESOLVED_UNBUILT') throw Error('Current control registry unavailable; do not guess controls or change field types');
  const candidateGuide = await buildReviewGuide({plan, source, requirementFile:originals.guideRequirement.artifact.path});
  if (candidateGuide.controlRegistryStatus !== 'STRUCTURALLY_RESOLVED_UNBUILT') throw Error('Reviewed plan projection unavailable: ' + candidateGuide.projection?.reason);
  const mechanics = inspectReviewMechanics({review:plan.semanticReview, source, controlKeys:[
    ...candidateGuide.availableControlIds, ...candidateGuide.registryKeysNotAllowedInFinding
  ]});
  if (!mechanics.valid) {
    const errors=mechanics.diagnostics.filter(item=>item.severity==='error'),originalCount=packet.plan.semanticReview?.findings?.length||0;
    if(errors.some(item=>{const match=/^semanticReview\.findings\[(\d+)\]/u.exec(item.path);return match&&Number(match[1])<originalCount;}))throw Error('Review mechanics rejected in immutable original draft findings; revise an independent draft through the current refresh-review workflow. '+errors.map(item=>item.message).join('; '));
    const issues=errors.map(item=>{
      const match=/^semanticReview\.findings\[(\d+)\](.*)$/u.exec(item.path);let jsonPath=item.path;
      if(match){const index=Number(match[1])-originalCount,tail=match[2];
        if(index>=0&&index<findings.length){const decisionIndex=supplied.decisions.findIndex(decision=>decision.id===findings[index].id);jsonPath='$.decisions['+decisionIndex+']'+tail.replace(/^\.resolution\.decision$/u,'.decision').replace(/^\.resolution\.sourceQuote$/u,'.sourceQuote');}
        else if(index>=findings.length)jsonPath='$.additionalFindings['+(index-findings.length)+']'+tail;
      }
      return {...item,jsonPath};
    });
    throw authoredRepair('Review mechanics rejected: '+errors.map(item=>item.code+': '+item.message).join('; '),issues,candidateGuide.availableControlIds);
  }
  // Enforce the same source boundary as normal produce before creating an unusable plan.
  const outputDirectory = path.dirname(path.resolve(outputFile));
  for (const [key, input] of [['requirement', bound.requirementReference], ['cleanedRequirement', bound.cleanedReference]]) {
    if (!input) continue;
    const ref = path.relative(outputDirectory, input.artifact.path);
    try {
      const resolved = await resolveRequirementPath(outputFile, ref, 'plan.' + key);
      if (fs.realpathSync(resolved) !== fs.realpathSync(input.artifact.path)) throw Error('Reference identity changed');
    } catch {
      const directory=path.dirname(originals.draft.artifact.path),base=path.basename(outputFile),candidate=path.join(directory,base);let target=candidate,index=2;
      while(fs.existsSync(target))target=path.join(directory,path.basename(base,path.extname(base))+'-'+(index++)+path.extname(base));
      throw planningRepairError('Reviewed plan source would leave its allowed directory; place --out alongside the draft in '+directory,{command:'apply-review',code:'REVIEW_OUTPUT_SOURCE_BOUNDARY',
        nextAction:{kind:'RETRY_WITH_SOURCE_BOUND_OUTPUT',argument:'--out',value:target,instruction:'Use this unused output path beside the original draft; all authored answers, source snapshots and semantic checks remain unchanged.'},
        retryArguments:['apply-review','--packet',path.resolve(packetFile),'--decisions',path.resolve(decisionsFile),...(answersFile?['--answers',path.resolve(answersFile)]:[]),'--out',target]});
    }
    plan[key] = ref;
  }
  recheck([...bound.snapshots, decisionInput, ...(answerInput ? [answerInput] : [])]);
  for(const confirmation of plan.userConfirmations||[]){
    const item=visualReview?.confirmations.find(row=>row.confirmationId===confirmation.id);if(!item)continue;
    const ref=path.relative(outputDirectory,item.file);
    try{if(await resolveRequirementPath(outputFile,ref,'plan.userConfirmations['+confirmation.id+'].file')!==fs.realpathSync(item.file))throw Error('Confirmation identity changed');}
    catch{throw Error('SOURCE_VISUAL_RESOLUTION_INVALID: 输出目录必须能保留具名确认文件；将 --out 放在原草案目录或其共同父目录，不得丢失当前用户裁定。');}
    confirmation.file=ref;
  }
  visualReview?.recheck();
  const sourcePreflight = await preflightAuthoredSource({plan, outputFile, preparation:packet.draftReview.preparation, binding:bindingFor(bound)});
  recheck([...bound.snapshots, decisionInput, ...(answerInput ? [answerInput] : [])]);
  visualReview?.recheck();
  const output = writeNew(outputFile, plan);
  return {continuation:buildDeliveryContinuation({plan,artifact:output,preparation:packet.draftReview.preparation,source}),
    schemaVersion:'prototype-builder.review-application/v1', status:'REVIEW_APPLIED_UNBUILT',
    plan:output, packet:bound.input.artifact, decisions:decisionInput.artifact, binding:bindingFor(bound),
    ...(answerInput ? {answers:answerInput.artifact, reviewInputMode:'BOUND_AUTHORED_ANSWERS'} : {}),
    semanticReview:'agent-provided', productionApproved:false, requirementAttestation:copy(plan.requirementAttestation ?? null),
    ...(visualReview?{sourceVisualReview:{...visualReview}}:{}),
    ...(supplied.requirementAttestation===null&&plan.requirementAttestation?.delivered==='PARTIAL'?{
      coverageDiagnostic:{code:'INHERITED_PARTIAL_ATTESTATION',reason:plan.requirementAttestation.reason,
        nextAction:'本轮未明确声明需求完成度，仍沿用原计划的 PARTIAL。请逐项核对原始需求与实际页面、字段、动作及数据。存在缺口时记录具体条款并保留 PARTIAL；仅在有证据确认完整后，由审查者显式填写 requirementAttestation 并通过 FULL 的来源校验。'}
    }:{}),
    ...(sourcePreflight ? {sourcePreflight} : {}),
    deliveryChecks:describeDeliveryChecks(plan,{source}),
    pendingDecisions:supplied.decisions.map(({id, code, status}) => ({id, code, status})),
    limits:['This command assembles explicit review declarations only; it does not certify semantics or operation acceptance.',
      'Normal produce still performs the original materialization, source ownership, coverage and required-rule gates. HTML and independent business-object MD remain the default delivery.']};
}
