import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {describeDeliveryChecks} from './delivery-check-scope.mjs';
import {detailFormulaOperands} from './detail-column-rules.mjs';
import {DOCUMENT_CONTROL_STORAGE_TYPES} from './document-field-semantics.mjs';

const planningCli=fileURLToPath(new URL('../../../scripts/requirement-plan.mjs',import.meta.url));
const deliveryCli=fileURLToPath(new URL('../../../scripts/deliver.mjs',import.meta.url));
const copy=value=>structuredClone(value);
const fieldKeys=(fields,{detail=false}={})=>{
  // Existing exact-decimal formulas own only their declared targets/operands
  // in this table. Ordinary numeric fields retain the JSON number contract.
  const formulaKeys=new Set(detail?(fields||[]).flatMap(field=>{
    const operands=field.formula?detailFormulaOperands(field.formula):[];
    return field.formula&&Array.isArray(operands)?[field.key,...operands]:[];
  }):[]);
  return (fields||[]).map(({key,label,type,control,reference,temporal})=>({
  key,label,type,...(control?{control}:{}),...(reference?{reference:copy(reference)}:{}),...(temporal?{temporal:copy(temporal)}:{}),
  ...(Object.hasOwn(DOCUMENT_CONTROL_STORAGE_TYPES,control)?{validStorageTypes:copy(DOCUMENT_CONTROL_STORAGE_TYPES[control])}:{}),
  valueShape:control==='reference'?(reference?.multiple?'null or a unique string[] of existing option stable IDs':'null or one existing option stable ID string'):
    control==='temporal'?(temporal?.range?'null, [], or [start,end] strings matching temporal.kind; never a {start,end} object':'null or one string matching temporal.kind'):
    control==='period'?'one existing period option value string':
    type==='date'&&!control?'null, an empty string, or one YYYY-MM-DD date string; retain the existing single-date configuration without adding control or temporal':
    ['number','money'].includes(type)&&formulaKeys.has(key)?'existing exact-decimal formula target or operand: an exact decimal string or a safe integer JSON number, never a fractional JSON number; retain the existing formula and null/empty rules':
    ['number','money'].includes(type)?'nonempty record values must be finite JSON numbers, for example 100 or 0; never quoted numeric strings; zero is not empty; existing null/empty rules are unchanged':
    'a scalar matching the declared type; no nested header/value object'
  }));
};

function recordsRepair(plan) {
  return {
    shape:'entities[entityKey].records is an array of records. Header field keys are direct properties on each record; detail rows are record.details[collectionKey] arrays, not a nested header object.',
    source:'Author only the current original requirement data after actual review. This contract supplies keys, not values or approval. Never automatically merge multiple initial-data sections; retain unresolved source choices for actual review.',
    configuration:{
      changeScope:'Add or repair only explicitly reviewed records for this blocker. Keep unrelated valid entity, field, page, table and control configuration unchanged; make any separate configuration correction only when the original requirement and current field contract require it.',
      dateControls:'Preserve an existing type=date field without control/temporal when adding records. A date business value does not by itself select a temporal control. For control=temporal, date/month/time/datetime meaning lives in temporal.kind and storage must follow validStorageTypes; never combine type=date with control=temporal.',
      storageTypes:'Each current controlled field lists validStorageTypes from the production validator. These are explicit storage type choices; omitted type is still permitted. This contract does not convert values or approve configuration changes.'
    },
    numericValues:'For ordinary number/money fields, author nonempty record values as finite JSON numbers such as 100 and 0. Field precision controls display, not the JSON value type. Existing exact-decimal formula targets and operands keep their exact decimal string or safe integer contract; never replace those values with fractional JSON numbers. Keep zero and the existing null/empty rules. Never blindly coerce unit-bearing, grouped, exponent or arbitrary strings, or values of other field types.',
    entities:Object.entries(plan.entities||{}).map(([key,entity])=>({
      entity:key,recordsPath:'entities.'+key+'.records',identityKey:entity.identity,identityValueShape:'a unique nonempty string across records',headerFields:fieldKeys(entity.fields),
      newRecordDefaultsPath:'entities.'+key+'.details',
      newRecordDefaultsMeaning:'Defaults for a newly created record; this is not the initial stored records array.',
      detailCollections:Object.keys(entity.details||{}).map(collection=>({
        collection,recordPath:'details.'+collection,rowIdentity:{key:'id',valueShape:'a unique nonempty string in this detail collection'},
        columns:plan.pages.filter(page=>page.entity===key).flatMap(page=>(page.config?.tabs||[])
          .filter(tab=>(tab.source||tab.key)===collection)
          .map(tab=>({page:page.key,table:'detail-'+tab.key,fields:fieldKeys(page.config?.tables?.['detail-'+tab.key]?.columns,{detail:true})})))
      }))
    }))
  };
}

/** The immediate public step for this exact unsigned draft; never business answers. */
export function buildReviewContinuation({review,guide,plan,planFile,refreshed=false,node=process.execPath,cli=planningCli}) {
  const available=guide.controlRegistryStatus==='STRUCTURALLY_RESOLVED_UNBUILT'&&Array.isArray(guide.availableControlIds)&&guide.availableControlIds.length>0;
  const result={
    status:available?'AUTHOR_CURRENT_REVIEW':'DRAFT_REVISION_REQUIRED',reviewRequired:true,productionApproved:false,
    entryFile:review.entryFile,decisionsFile:review.decisionsFile,answersFile:review.authoring.answersFile,
    readFirst:available?['decisionContract.authoring','decisionContract.sourceCoverage','planContext','reviewSummary']:['continuation.blocker','continuation.revision'],
    reading:available?{...copy(review.reading),requiredNow:true,
      nextReadCommand:[node,cli,'read-review-entry','--entry',review.entryFile,'--offset','0','--sha256',review.authoring.template.entrySha256],
      instruction:'When fileReadRanges is available and the host has a native text-file reader, read the physical entryFile directly in the listed one-based ranges in one batch. Review every range once. The SHA bound by this receipt is checked again at apply-review. If the file reader clips lines or is unavailable, use the fragment route. Execute each command array directly: element 0 is already the Node executable (Python: subprocess.run(command, check=True)). Follow every nextReadCommand with continuous UTF-8 byte offsets and the same entrySha256 until response.complete. Recover the same fragment if truncated. Read every fragment before authoring; retrieval does not approve it.'
    }:{requiredNow:false,retainedEntryFile:review.entryFile,reason:'The current entry is structurally blocked. Read the revision contract and source draft first; review the fresh entry only after successful refresh.'},
    nextCommandPrerequisite:null,nextCommand:null,
    authoring:{...copy(review.authoring),usableForApply:available,
      controlIds:{entryFile:review.entryFile,jsonPath:'reviewSummary.controls',format:'deliveredBy is a string[] of exact current ControlId strings, not objects, display labels or guessed ids. It is beside resolution, never inside it.',
        findingFormatPath:'decisionContract.shapes.Finding',decisionFormatPath:'decisionContract.shapes.Decision'},
      optionalFlowExamples:{skip:{choice:'skip'}},
      flowInstruction:'A reviewed skip declaration needs only choice. Do not add an optional sourceQuote merely because it occurs in the source: a supplied quote must also pass the normal production scope grammar.'}
  };
  if(available){
    result.nextCommandPrerequisite='Complete the bound reads and review source, configuration and ownership. Load authoring.template from the saved receipt as an object, fill the reviewed values, then serialize it to answersFile using JSON.stringify or json.dump. Take source quotes directly from the source text to preserve punctuation.';
    result.nextCommand=[node,cli,'apply-review','--packet',review.packetFile,'--decisions',review.decisionsFile,
      '--answers',review.authoring.answersFile,'--out',review.reviewedPlanFile];
    result.instruction='Read all reading.fileReadRanges in entryFile with the native file reader, or follow reading.nextReadCommand to read the same source. Choose one complete route before authoring. Follow decisionContract.authoring and sourceCoverage, then review the complete source and current configuration once. Author every real decision and explicit legal source ownership using this unsigned template. Keep decisionsFile unchanged; it is not another required read. Run nextCommand only after that review; no source, control or FULL decision is inferred.';
  }else{
    result.authoring={mode:review.authoring.mode,usableForApply:false,answersFile:review.authoring.answersFile,
      instruction:'The current template is structurally blocked and is intentionally not repeated here. Do not read the old entry or decisionsFile to author answers; repair the draft and use the fresh entry/template returned by refresh-review.'};
    result.nextCommandPrerequisite='Write the independent revised draft after resolving the stated structural blocker.';
    result.blocker=guide.projection?.reason||'Current control registry is unavailable; do not guess deliveredBy ids.';
    const revisedPlanFile=path.join(path.dirname(planFile),path.basename(planFile,path.extname(planFile))+'.revised.json');
    const outputDirectory=path.join(path.dirname(planFile),path.basename(planFile,path.extname(planFile))+'.review-refresh');
    result.revision={sourcePlanFile:planFile,revisedPlanFile,outputDirectory,
      instruction:'Write an independent revised draft beside the original. Keep the same requirement reference and unchanged pending semanticReview, requirementCoverage and requirementAttestation. Review and repair the actual configuration before refresh; do not mutate the packet or source.',
      ...(/records|source data/i.test(result.blocker)?{records:recordsRepair(plan)}:{})};
    result.instruction='Read revision.sourcePlanFile with the blocker and repair contract now; the retained old entry is not required at this step. Repair the independent draft before authoring answers. Empty/unavailable controls cannot support apply-review. Run nextCommand after the revision, then read all fresh entry fragments through the returned reading.nextReadCommand and use its new unsigned template.';
    if(refreshed){
      result.status='REFRESHED_DRAFT_BLOCKED';
      result.instruction='This request already used its supported refresh and the revised draft still has a structural blocker. Retain these artifacts and report the remaining blocker; do not call apply-review or invent control ids.';
    }else result.nextCommand=[node,cli,'refresh-review','--packet',review.packetFile,'--plan',revisedPlanFile,'--out',outputDirectory];
  }
  return result;
}

/** Bind the existing delivery entry to the newly authored plan, without executing it. */
export function buildDeliveryContinuation({plan,artifact,preparation,source,node=process.execPath,cli=deliveryCli}) {
  const checks=describeDeliveryChecks(plan,{source});
  if(!checks.pipelineSupported)return {status:'USE_EXISTING_PRODUCE_ENTRY',plan:copy(artifact),nextCommand:null,reason:checks.reason,productionApproved:false};
  const directory=path.dirname(artifact.path),stem=path.basename(artifact.path,path.extname(artifact.path));
  const requiredBindings=[];
  const project=preparation?.project||'<existing-project>';
  if(!preparation?.project)requiredBindings.push('Replace <existing-project> with the current request project.');
  const nextCommand=[node,cli,'--plan',artifact.path,'--project',project,
    '--delivery',path.join(directory,stem+'.delivery'),
    '--out',path.join(directory,stem+(checks.format==='single-html'?'.html':'.export')),
    '--evidence',path.join(directory,stem+'.pipeline-evidence'),...checks.offlineCheckArgs];
  if(['skip','generate'].includes(plan.businessFlowDiagram?.choice))nextCommand.push('--business-flow-diagram',plan.businessFlowDiagram.choice);
  if(preparation?.timingFile){
    const ids=preparation.artifactIds||[];
    nextCommand.push('--timing-file',preparation.timingFile);
    if(ids.length===1)nextCommand.push('--artifact-id',ids[0]);
    else if(ids.length>1){
      requiredBindings.push('Select the actual existing gate artifact id; do not invent an operation gate or reset T0.');
      nextCommand.push('--artifact-id','<existing-artifact-id>');
    }
  }
  return {status:'DELIVER_CURRENT_REVIEWED_PLAN',plan:copy(artifact),nextCommand,requiredBindings,commandReady:requiredBindings.length===0,
    ...(plan.requirementAttestation?.delivered==='PARTIAL'?{optionalPreviewArgs:['--partial-preview'],previewCommand:[...nextCommand,'--partial-preview'],
      previewInstruction:'This reviewed plan declares PARTIAL. For an explicitly partial preview run previewCommand, after resolving requiredBindings, and share only the generated official bundle. For a full delivery first review the uncovered clauses and configuration, or supply the missing explicit source-backed attestation. Do not export or assemble a replacement ZIP from a refused run.'}:{}),
    outputPathsMustBeNew:true,productionApproved:false,verificationStatus:'NOT_RUN',nativeAcceptance:'NOT_RUN',T1:null,T2:null,
    instruction:'Run the existing delivery entry with this exact plan. Keep the current project and timeline; use fresh delivery, export and evidence paths. Normal produce/verify/export gates still run. manual records NOT_RUN and requires actual final-artifact verification in the native host.'};
}
