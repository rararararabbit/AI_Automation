import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {splitDeliveryPlans} from './dashboard-metric-planning.mjs';
import {validateUsageIntent} from './usage-intent.mjs';
import {inspectReviewMechanics} from './review-mechanics.mjs';
import {populateDocumentDemoRecords} from './document-demo-data.mjs';
import {resolveStructureContext} from './source-structure-context.mjs';
import {verifyDeliverySourceScope,stageDeliveryReviewParent} from './delivery-review-context.mjs';
import {resolveRequirementPath,resolveCoverageAudit,projectUnsignedReviewPlan} from '../scripts/requirement-plan.mjs';
import {runProgressChild,timingPhase,registerTimingArtifact,readTimeline} from './delivery-timing.mjs';

const entry=fileURLToPath(new URL('../../../scripts/produce.mjs',import.meta.url));
const exporter=fileURLToPath(new URL('../../../scripts/export-static.mjs',import.meta.url));
const codeExporter=fileURLToPath(new URL('../../../scripts/export-code.mjs',import.meta.url));
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
export function isCombinedPlan(plan){
  return Array.isArray(plan?.pages)&&plan.pages.some(p=>p.kind==='dashboard')&&plan.pages.some(p=>p.kind!=='dashboard');
}

/** Preserve original bytes inside the child-plan boundary; never relax source path validation. */
export async function stageBatchInputs({planFile,plan,work}){
  const directory=path.join(work,'materials'),sources=[];
  await fs.mkdir(directory,{recursive:false});
  const copySource=async(reference,role,name)=>{
    const original=await resolveRequirementPath(planFile,reference,role);
    const bytes=await fs.readFile(original),relative=path.posix.join('materials',name);
    await fs.writeFile(path.join(work,relative),bytes,{flag:'wx',mode:0o600});
    sources.push({role,originalReference:reference,originalPath:original,path:relative,sha256:hash(bytes),bytes:bytes.length});
    return relative;
  };
  const references={requirement:await copySource(plan.requirement,'plan.requirement','requirement.md')};
  if(plan.cleanedRequirement!=null)references.cleanedRequirement=await copySource(plan.cleanedRequirement,'plan.cleanedRequirement','cleaned.md');
  if(plan.userConfirmations!=null){
    if(!Array.isArray(plan.userConfirmations))throw Error('plan.userConfirmations must be an array');
    references.userConfirmations=[];
    for(const [index,confirmation] of plan.userConfirmations.entries()){
      const item=structuredClone(confirmation);
      if(item.file!=null)item.file=await copySource(item.file,'plan.userConfirmations['+index+'].file','confirmation-'+index+'.txt');
      references.userConfirmations.push(item);
    }
  }
  if(plan.coverageWaiver?.priorDelivery?.file){
    references.coverageWaiver=structuredClone(plan.coverageWaiver);
    references.coverageWaiver.priorDelivery.file=path.resolve(path.dirname(path.resolve(planFile)),plan.coverageWaiver.priorDelivery.file);
  }
  return {references,sources,directory};
}

async function canonicalPath(value){
  let current=path.resolve(value);const suffix=[];
  for(;;){try{return path.join(await fs.realpath(current),...suffix);}catch(error){
    if(error.code!=='ENOENT')throw error;
    const parent=path.dirname(current);if(parent===current)throw error;
    suffix.unshift(path.basename(current));current=parent;
  }}
}

async function verifyDeliveryReviews({batch,plan,planBytes,source,cleaned}) {
  const scope=batch.manifest.reviewScope;if(!scope)return;
  const union=new Set();
  for(const member of batch.plans){
    const projection=await projectUnsignedReviewPlan({plan:member.plan,source,cleaned});
    if(projection.status!=='AVAILABLE_UNREVIEWED'||!Array.isArray(projection.registry))throw Error('Combined '+member.kind+' review needs the current actual production registry: '+(projection.reason||projection.status));
    const checked=inspectReviewMechanics({review:member.plan.semanticReview,source,cleaned,controlKeys:projection.registry,requireDeliveredBy:true});
    if(!checked.valid)throw Error('Combined '+member.kind+' review rejected: '+checked.diagnostics.filter(row=>row.severity==='error').map(row=>row.message).join('\n'));
    for(const key of projection.registry)union.add(key);
    const binding=scope.children.find(row=>row.kind===member.kind);
    binding.registrySha256=hash(JSON.stringify([...new Set(projection.registry)].sort()));
    binding.registryStatus='STRUCTURALLY_RESOLVED_UNBUILT';
  }
  const parent=inspectReviewMechanics({review:plan.semanticReview,source,cleaned,controlKeys:union,requireDeliveredBy:true});
  if(!parent.valid)throw Error('Combined parent review rejected: '+parent.diagnostics.filter(row=>row.severity==='error').map(row=>row.message).join('\n'));
  scope.parentPlanSha256=hash(planBytes);scope.parentPlanHashEncoding='exact-utf8';
  scope.requirementSha256=hash(Buffer.from(source));scope.cleanedRequirementSha256=hash(Buffer.from(cleaned));
  scope.registryHashEncoding='sorted-unique-string-array-json-utf8';
  scope.mechanics='PARENT_UNION_AND_EACH_CHILD_CHECKED_AGAINST_CURRENT_PRODUCTION_REGISTRY';
}

export async function produceDeliveryBatch({planFile,project,out,args=[],timingFile=null}){
  const planBytes=await fs.readFile(planFile),plan=JSON.parse(planBytes);
  if(!isCombinedPlan(plan))throw Error('Combined delivery requires both document and dashboard pages');
  if(Object.hasOwn(plan,'sourceStructureParent'))throw Error('A combined batch cannot itself inherit a source structure parent');
  if(Object.hasOwn(plan,'deliveryReviewParent'))throw Error('A combined batch cannot inherit another delivery review parent');
  if(args.includes('--runtime-binding'))throw Error('Combined delivery needs a batch host binding; a single-plan binding cannot authorize two changed plans');
  if(plan.businessFlowDiagram?.choice==='generate'||args[args.indexOf('--business-flow-diagram')+1]==='generate')throw Error('Combined HTML currently requires separately reviewed diagram plans for each delivery');
  const target=path.resolve(out),workspace=path.resolve(project),[realTarget,realWorkspace]=await Promise.all([canonicalPath(target),canonicalPath(workspace)]);
  if(realTarget===realWorkspace||realWorkspace.startsWith(realTarget+path.sep))throw Error('Batch output cannot replace the project');
  try{await fs.lstat(target);throw Error('Combined delivery needs a new output directory; existing artifacts are preserved');}catch(error){if(error.code!=='ENOENT')throw error;}
  const requirement=await resolveRequirementPath(planFile,plan.requirement),source=await fs.readFile(requirement,'utf8');
  const usageIntent=validateUsageIntent(plan.usageIntent,{source});
  const sourceAudit=await resolveCoverageAudit({plan,planFile,source,memoryRoot:workspace});
  // Omitted demonstration records are populated once, before either renderer sees them.
  const prepared=structuredClone(plan),demoSnapshots=populateDocumentDemoRecords(prepared,{source}),batch=splitDeliveryPlans(prepared,{source});
  const cleaned=plan.cleanedRequirement?await fs.readFile(await resolveRequirementPath(planFile,plan.cleanedRequirement,'plan.cleanedRequirement'),'utf8'):source;
  await verifyDeliveryReviews({batch,plan,planBytes,source,cleaned});
  if(plan.requirementAttestation?.delivered==='FULL'&&!plan.deliverySourceScope)throw Error('Combined FULL requires explicit original occurrence deliverySourceScope');
  const deliveryContext=plan.deliverySourceScope?await verifyDeliverySourceScope({source,cleaned,plan,planFile}):null;
  if(deliveryContext&&(sourceAudit.mode!=='STRICT'||args.includes('--partial-preview')||args.includes('--no-retain')))throw Error('Scoped batch delivery requires STRICT and retained materials; preview or no-retain cannot establish this scope');
  const batchId='batch-'+crypto.randomUUID(),work=path.join(workspace,'.prototype-builder','batches',batchId);
  await fs.mkdir(path.dirname(work),{recursive:true});await fs.mkdir(work);await fs.mkdir(path.dirname(target),{recursive:true});await fs.mkdir(target);
  const forwarded=[];
  for(let i=0;i<args.length;i++){
    if(['--plan','--project','--out','--timing-file','--request-id','--received-at'].includes(args[i])){i++;continue;}
    if(args[i]!=='--brief')forwarded.push(args[i]);
  }
  const retain=!args.includes('--no-retain'),results=[];
  const receipt={schemaVersion:'prototype-builder.delivery-batch/v1',batchId,work,output:target,
    usageIntent,usageIntentStatus:usageIntent?'RESOLVED':'LEGACY_UNASSESSED',
    originalPlan:{path:path.resolve(planFile),sha256:hash(planBytes)},manifest:batch.manifest,children:results,
    sourceAudit:{...sourceAudit,memoryRoot:workspace,requirementSha256:hash(Buffer.from(source))},
    sourceMaterials:[],retention:retain?'retained':'independent-source-copies-not-retained',demoSnapshots,
    scopeReview:{status:batch.manifest.reviewScope?'EXPLICIT_ARTIFACT_REVIEWS_BOUND':'ORIGINAL_DECLARATIONS_RETAINED',note:'Child plans retain the original source and coverage declarations. Independent review bindings describe each artifact only; a sibling is not credited as delivered and batch completion remains unassessed.'},
    status:'RUNNING',synchronization:'initial-snapshot-only',T1:null,T2:null};
  const receiptFile=path.join(work,'receipt.json');
  const persist=async()=>{receipt.updatedAt=new Date().toISOString();if(timingFile)receipt.timing={file:timingFile,...readTimeline(timingFile)};await fs.writeFile(receiptFile,JSON.stringify(receipt,null,2)+'\n');};
  await fs.writeFile(path.join(work,'original-plan.json'),planBytes,{flag:'wx'});
  await fs.writeFile(path.join(work,'shared-snapshot.json'),JSON.stringify(batch.snapshot,null,2)+'\n',{flag:'wx'});
  await persist();
  try{
    const staged=await stageBatchInputs({planFile,plan,work});receipt.sourceMaterials=staged.sources;await persist();
    let deliveryParent;
    if(deliveryContext){
      deliveryParent=stageDeliveryReviewParent(deliveryContext,work);
      const preparedParentFile=path.join(work,'prepared-delivery-parent.json'),preparedBytes=Buffer.from(JSON.stringify({...prepared,...staged.references},null,2)+'\n');
      await fs.writeFile(preparedParentFile,preparedBytes,{flag:'wx'});
      batch.manifest.reviewScope.bodyScope={schemaVersion:deliveryContext.schemaVersion,scopeSha256:deliveryContext.scopeSha256,
        originalParent:{...deliveryParent,sha256:hash(planBytes)},preparedParent:{file:'prepared-delivery-parent.json',sha256:hash(preparedBytes)},
        segments:deliveryContext.segments,offsetEncoding:deliveryContext.offsetEncoding,hashEncoding:deliveryContext.hashEncoding,
        parentAttestation:structuredClone(plan.requirementAttestation),externalCountedAsDelivered:false,batchCompletion:'NOT_ASSESSED'};
      receipt.scopeReview.status='EXPLICIT_ARTIFACT_BODY_SCOPES_BOUND';await persist();
    }
    let structureParent;
    if(prepared.requirementCoverage?.structureBindings?.length){
      const parentPlan={...prepared,...staged.references},parentFile=path.join(work,'reviewed-parent-plan.json');
      const parentBytes=Buffer.from(JSON.stringify(parentPlan,null,2)+'\n');
      await fs.writeFile(parentFile,parentBytes,{flag:'wx'});
      const checked=resolveStructureContext({source,plan:parentPlan,baseDir:work,ownerFile:parentFile});
      if(checked?.verification.scope.requested!=='both')throw Error('Combined source structure bindings must verify the real both-scope parent');
      structureParent={file:'reviewed-parent-plan.json',sha256:hash(parentBytes),requirementSha256:hash(Buffer.from(source))};
      receipt.sourceStructureParent={...structureParent,originalPlanSha256:hash(planBytes),bodyCoverage:'UNCHANGED',batchCompletion:'NOT_ASSESSED'};
      await persist();
    }
    for(const member of batch.plans){
      const memberPlan={...member.plan,...staged.references,...(deliveryParent?{deliveryReviewParent:{...deliveryParent,childKind:member.kind}}:{}),...(structureParent?{sourceStructureParent:{...structureParent,childKind:member.kind}}:{})},memberFile=path.join(work,member.kind+'-plan.json');
      await fs.writeFile(memberFile,JSON.stringify(memberPlan,null,2)+'\n',{flag:'wx'});
      if(batch.manifest.reviewScope){const binding=batch.manifest.reviewScope.children.find(row=>row.kind===member.kind);binding.planSha256=hash(await fs.readFile(memberFile));binding.planHashEncoding='exact-utf8';}
      const destination=path.join(target,member.kind);
      timingPhase(timingFile,'generate-'+member.kind);
      // The original project owns recommend credentials, rules and continuity history.
      const command=[entry,'--plan',memberFile,'--project',workspace,'--out',destination,'--brief',...forwarded,...(timingFile?['--timing-file',timingFile]:[])];
      const generated=await runProgressChild(process.execPath,command,{file:timingFile,capture:true});
      await fs.writeFile(path.join(work,member.kind+'-produce.stdout.log'),generated.stdout);
      await fs.writeFile(path.join(work,member.kind+'-produce.stderr.log'),generated.stderr);
      let summary=null;try{summary=JSON.parse(generated.stdout.trim().split('\n').at(-1));}catch{}
      const row={kind:member.kind,plan:memberFile,planSha256:hash(await fs.readFile(memberFile)),output:destination,exitCode:generated.status,summary,export:null};
      results.push(row);await persist();
      if(generated.error||generated.status!==0||summary?.output!==destination){
        receipt.status='FAILED';receipt.failedStage='generate-'+member.kind;
        if(generated.error)receipt.error=generated.error.message;
        await persist();return {receipt,receiptFile,exitCode:1};
      }
      const splitFiles=usageIntent?.deliveryFormat==='split-files';
      const exportTarget=path.join(target,member.kind+(splitFiles?'-files':'.html'));
      timingPhase(timingFile,'export-'+member.kind);
      const exported=await runProgressChild(process.execPath,[splitFiles?codeExporter:exporter,'--delivery',destination,'--out',exportTarget],{file:timingFile,capture:true});
      await fs.writeFile(path.join(work,member.kind+'-export.stdout.log'),exported.stdout);
      await fs.writeFile(path.join(work,member.kind+'-export.stderr.log'),exported.stderr);
      row.export={format:splitFiles?'split-files':'single-html',exitCode:exported.status,...(splitFiles?{directory:exportTarget}:{html:exportTarget})};
      let artifact=exportTarget,exportSummary=null;
      if(splitFiles){
        try{exportSummary=JSON.parse(exported.stdout.trim());}catch{}
        artifact=exportSummary?.manifestFile;
        if(exportSummary?.status!=='EXPORTED_SPLIT_FILES'||exportSummary.directory!==exportTarget||artifact!==path.join(exportTarget,'delivery-manifest.json'))artifact=null;
      }
      const artifactStat=artifact?await fs.lstat(artifact).catch(()=>null):null;
      if(exported.error||exported.status!==0||!artifactStat?.isFile()||artifactStat.isSymbolicLink()){
        receipt.status='FAILED';receipt.failedStage='export-'+member.kind;await persist();return {receipt,receiptFile,exitCode:1};
      }
      row.export.sha256=hash(await fs.readFile(artifact));
      if(splitFiles){
        if(row.export.sha256!==exportSummary.sha256)throw Error('Split-files export manifest changed before timing registration');
        Object.assign(row.export,{entry:exportSummary.entry,entryFile:exportSummary.entryFile,manifestFile:artifact,sourceManifestSha256:exportSummary.sourceManifestSha256,browserAcceptance:'NOT_RUN'});
      }
      row.snapshotId=batch.manifest.snapshotId;row.dataSha256=batch.manifest.dataSha256;row.specSha256=batch.manifest.specSha256;
      if(timingFile)registerTimingArtifact(timingFile,{id:member.kind,artifact});await persist();
    }
    receipt.status=results.some(row=>row.summary.receiptStatus!=='PASS')?'PREVIEW_READY_PARTIAL':'GENERATED_AWAITING_OPERATION_VERIFICATION';
    receipt.note='Both deliveries share the initial specification and snapshot. Editing one delivery does not update the other; regenerate from an updated snapshot. Generation does not establish T1 or T2.';
    await fs.writeFile(path.join(target,'shared-snapshot.json'),JSON.stringify(batch.snapshot,null,2)+'\n',{flag:'wx'});
    await fs.writeFile(path.join(target,'delivery-batch-manifest.json'),JSON.stringify({...batch.manifest,usageIntent,sourceMaterials:receipt.sourceMaterials,artifacts:results.map(row=>({kind:row.kind,...row.export,planSha256:row.planSha256,snapshotId:row.snapshotId,dataSha256:row.dataSha256,specSha256:row.specSha256}))},null,2)+'\n',{flag:'wx'});
    await persist();return {receipt,receiptFile,exitCode:0};
  }catch(error){
    receipt.status='FAILED';receipt.failedStage=receipt.failedStage||'batch-orchestration';receipt.error=error.message;
    await persist();return {receipt,receiptFile,exitCode:1};
  }finally{
    if(!retain){await fs.rm(path.join(work,'materials'),{recursive:true,force:true});receipt.sourceCopiesRemoved=true;await persist();}
  }
}
