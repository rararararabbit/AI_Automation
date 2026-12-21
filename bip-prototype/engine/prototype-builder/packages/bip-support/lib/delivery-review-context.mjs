import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {sourceParts} from './source-disposition.mjs';
import {requiredNarrative} from './required-rule-review.mjs';
import {splitDeliveryPlans} from './dashboard-metric-planning.mjs';
import {populateDocumentDemoRecords} from './document-demo-data.mjs';
import {normalizeBipDetailListCarriers} from './document-list-carrier.mjs';
import {inspectReviewMechanics} from './review-mechanics.mjs';

const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const canonical=value=>JSON.stringify(value,(_key,item)=>object(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const own=(value,key)=>Object.hasOwn(value,key);
const need=(ok,message)=>{if(!ok)throw Error('Delivery review context: '+message);};
const exactKeys=(value,keys)=>object(value)&&Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const branded=new WeakSet(),internals=new WeakMap();
function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
function brand(value,privateData){freeze(value);branded.add(value);internals.set(value,privateData);return value;}
function trusted(value){need(value&&branded.has(value),'a fresh process-local verified context is required; serialized flags are not authority');return internals.get(value);}

function deliverySourcePartition(source){
  need(typeof source==='string'&&requiredNarrative(source)===source,'v1 supports plain original text only, not structured narrative wrappers');
  return sourceParts(source,[],{strictStructure:true,includeOccurrences:true});
}
export function requiredDeliverySegments(source){
  // Use one whole-source scan so fence/quotation context and duplicate source
  // occurrences cannot diverge between scope assignment and the production gate.
  return deliverySourcePartition(source).requiredOccurrences;
}
function informationalSourceQuote(data,quote){
  if(typeof quote!=='string'||!quote)return false;
  let from=0,found=false;
  while(from<=data.source.length){
    const start=data.source.indexOf(quote,from);
    if(start<0)break;
    const end=start+quote.length;
    if(!data.sourceProvenance.some(row=>row.start===start&&row.end===end&&row.sourceQuote===quote))return false;
    found=true;from=end;
  }
  return found;
}

function material(baseDir,reference,label){
  need(typeof reference==='string'&&reference.trim()&&!path.isAbsolute(reference)&&!reference.includes('\\')&&!reference.includes('\0')&&!reference.split('/').includes('..'),label+' must be a contained relative path');
  const root=fs.realpathSync(baseDir),candidate=path.resolve(root,reference);
  need(candidate.startsWith(root+path.sep),label+' must stay inside its material directory');
  const stat=fs.lstatSync(candidate);need(stat.isFile()&&!stat.isSymbolicLink(),label+' must be a regular non-symlink file');
  const file=fs.realpathSync(candidate);need(file.startsWith(root+path.sep),label+' cannot escape through a symlink');
  return {file,bytes:fs.readFileSync(file),reference};
}
function parentMaterials(planFile,plan,source,cleaned){
  need(typeof planFile==='string'&&fs.lstatSync(planFile).isFile()&&!fs.lstatSync(planFile).isSymbolicLink(),'current parent plan must be a regular file');
  const file=fs.realpathSync(planFile),bytes=fs.readFileSync(file);
  need(isDeepStrictEqual(JSON.parse(bytes),plan),'parent file differs from the current complete parent plan');
  const requirement=material(path.dirname(file),plan.requirement,'parent original requirement');
  need(requirement.file!==file&&requirement.bytes.equals(Buffer.from(source)),'parent original requirement bytes differ');
  const clean=plan.cleanedRequirement?material(path.dirname(file),plan.cleanedRequirement,'parent cleaned requirement'):null;
  if(clean)need(clean.file!==file&&clean.bytes.equals(Buffer.from(cleaned)),'parent cleaned requirement bytes differ');
  else need(cleaned===source,'a different cleaned source requires its actual bound file');
  return {file,bytes,requirement,cleaned:clean};
}
function narrow(plan,source){
  need(plan.terminal==='pc'&&!plan.layout&&plan.deliveryProfile!=='reference-fidelity'&&!own(plan,'deliveryReviewParent'),'v1 requires an unnested standard PC parent');
  need(requiredNarrative(source)===source,'v1 does not scope structured required-rule wrappers');
  for(const key of ['requiredRuleProbes','requiredRuleWithdrawals','userConfirmations'])need(!(plan[key]?.length),'v1 cannot silently scope '+key);
  need(!plan.coverageWaiver,'v1 does not scope coverage waivers');
  for(const key of ['contextDeclarations','structureBindings','unimplemented','approximated','attested'])need(!(plan.requirementCoverage?.[key]?.length),'v1 cannot silently scope requirementCoverage.'+key);
}
function ownedOccurrences(source,segments,kind,quote){
  if(typeof quote!=='string'||!quote.trim())return [];
  const spans=[];let from=0;
  while(from<=source.length){
    const start=source.indexOf(quote,from);if(start<0)break;const end=start+quote.length;
    const overlaps=segments.filter(row=>row.start<end&&row.end>start);
    if(overlaps.length&&overlaps.every(row=>row.owners.some(owner=>owner.kind===kind)))spans.push({start,end});
    from=start+Math.max(1,quote.length);
  }
  return spans;
}
export function assertDeliveryEvidence(context,quote,label='source evidence'){
  const data=trusted(context);need(context.childKind,'evidence ownership requires one artifact context');
  need(ownedOccurrences(data.source,data.segments,context.childKind,quote).length,label+' crosses external responsibilities or has no assigned original occurrence');
  return true;
}
function quotedValues(value,accept,label){
  if(Array.isArray(value)){value.forEach((item,index)=>quotedValues(item,accept,label+'['+index+']'));return;}
  if(!object(value))return;
  for(const [key,item] of Object.entries(value)){
    if((key==='sourceQuote'||key==='rangeQuote'||key.endsWith('SourceQuote')||key==='requiredOnCreateQuote')&&typeof item==='string')accept(item,label+'.'+key);
    else if(key==='sourceQuotes'&&Array.isArray(item))item.forEach((text,index)=>accept(text,label+'.sourceQuotes['+index+']'));
    else if(key!=='source')quotedValues(item,accept,label+'.'+key);
  }
}
function checkChildQuotations(context,plan){
  const data=trusted(context),check=(quote,label)=>assertDeliveryEvidence(context,quote,label);
  for(const page of plan.pages){
    quotedValues(page,check,'page.'+page.key);
    const used=new Map(),entity=plan.entities[page.entity];
    if(page.kind==='dashboard')for(const control of data.projections[context.childKind].registry.filter(key=>key.startsWith('field:'+page.key+'.'))){
      const [dataset,key]=control.slice(('field:'+page.key+'.').length).split('.');
      const fields=used.get(dataset)||[];fields.push(plan.entities[dataset].fields.find(field=>field.key===key));used.set(dataset,fields);
    }else used.set(page.entity,page.fieldKeys?entity.fields.filter(field=>page.fieldKeys.includes(field.key)):entity.fields);
    for(const [dataset,fields] of used){
      fields.forEach(field=>quotedValues(field,check,'field.'+page.key+'.'+dataset+'.'+field.key));
      for(const key of ['lifecycle','editStatePolicy','businessKeyPolicy','receiptLink','detailTotal','audit','mdf'])quotedValues(plan.entities[dataset][key],check,'entity.'+dataset+'.'+key);
    }
  }
  for(const finding of plan.semanticReview.findings){
    // Informational findings may quote only an exact freshly classified source
    // span whose every occurrence is informational. They never own business
    // segments; page/field/action/shell quotations still use the strict check.
    if(!informationalSourceQuote(data,finding.sourceQuote))check(finding.sourceQuote,'finding.'+finding.id);
    if(data.source.includes(finding.resolution.sourceQuote)){
      if(!informationalSourceQuote(data,finding.resolution.sourceQuote))check(finding.resolution.sourceQuote,'finding resolution.'+finding.id);
    }else need(data.cleaned.includes(finding.resolution.sourceQuote),'resolution quote is absent from the actual cleaned source');
  }
  quotedValues(plan.shellScope,check,'shellScope');
  quotedValues(plan.businessFlowDiagram,check,'businessFlowDiagram');
}
function childContext(parent,kind,privateExtra={}){
  const data=trusted(parent),required=data.segments.filter(row=>row.owners.some(owner=>owner.kind===kind)),external=data.segments.filter(row=>!row.owners.some(owner=>owner.kind===kind));
  need(required.length,'each artifact must explicitly own at least one required original occurrence');
  return brand({schemaVersion:'prototype-builder.delivery-review-context/v1',childKind:kind,attestationScope:'ARTIFACT',
    requirementSha256:parent.requirementSha256,parentPlanSha256:parent.parentPlanSha256,scopeSha256:parent.scopeSha256,
    offsetEncoding:'javascript-utf16-slice',hashEncoding:'utf8-sha256',required:structuredClone(required),external:structuredClone(external),
    batchCompletion:'NOT_ASSESSED'}, {...data,...privateExtra});
}
export async function verifyDeliverySourceScope({source,cleaned=source,plan,planFile}={}){
  plan=structuredClone(plan);narrow(plan,source);
  const declared=plan.deliverySourceScope,partition=deliverySourcePartition(source),expected=partition.requiredOccurrences;
  need(exactKeys(declared,['version','requirementSha256','segments'])&&declared.version===1&&declared.requirementSha256===hash(source),'source scope must bind the current complete original SHA');
  need(Array.isArray(declared.segments)&&declared.segments.length===expected.length&&expected.length,'source scope must assign every required occurrence exactly once');
  const prepared=structuredClone(plan);populateDocumentDemoRecords(prepared,{source});
  const batch=splitDeliveryPlans(prepared,{source});need(batch.scope==='both'&&batch.manifest.reviewScope,'source scope requires both explicit independent reviews');
  const {projectUnsignedReviewPlan}=await import('../scripts/requirement-plan.mjs');
  const projections={},union=new Set();
  for(const member of batch.plans){
    // Normalize each artifact after splitting: document navigation must not leak
    // into a sibling dashboard's shared entity field declarations or snapshot.
    normalizeBipDetailListCarriers(member.plan,{source});
    const projected=await projectUnsignedReviewPlan({plan:member.plan,source,cleaned});
    need(projected.status==='AVAILABLE_UNREVIEWED'&&Array.isArray(projected.registry),'current '+member.kind+' production registry is unavailable');
    projections[member.kind]=projected;projected.registry.forEach(control=>union.add(control));
    const review=inspectReviewMechanics({review:member.plan.semanticReview,source,cleaned,controlKeys:projected.registry,requireDeliveredBy:true});
    need(review.valid,'current '+member.kind+' review is invalid: '+review.diagnostics.filter(row=>row.severity==='error').map(row=>row.message).join('; '));
  }
  const parentReview=inspectReviewMechanics({review:plan.semanticReview,source,cleaned,controlKeys:union,requireDeliveredBy:true});
  need(parentReview.valid,'current parent review is invalid');
  declared.segments.forEach((row,index)=>{
    need(exactKeys(row,['lineNumber','start','end','sourceQuote','sha256','owners']),'source segment has unsupported fields');
    const {owners,...location}=row;need(isDeepStrictEqual(location,expected[index]),'source segment occurrence differs at index '+index);
    need(Array.isArray(owners)&&owners.length&&new Set(owners.map(owner=>owner.kind)).size===owners.length,'source segment owners must be explicit and unique');
    for(const owner of owners){
      need(exactKeys(owner,['kind','deliveredBy'])&&['document','dashboard'].includes(owner.kind),'source segment has an unknown owner');
      need(Array.isArray(owner.deliveredBy)&&owner.deliveredBy.length&&new Set(owner.deliveredBy).size===owner.deliveredBy.length,'source segment needs unique actual owner controls');
      need(owner.deliveredBy.every(control=>projections[owner.kind].registry.includes(control)),'source segment claims absent or sibling controls');
    }
  });
  const materials=planFile?parentMaterials(planFile,plan,source,cleaned):null;
  const parent=brand({schemaVersion:'prototype-builder.delivery-source-scope/v1',requirementSha256:hash(source),parentPlanSha256:materials?hash(materials.bytes):null,
    scopeSha256:hash(canonical(declared)),segments:structuredClone(declared.segments),offsetEncoding:'javascript-utf16-slice',hashEncoding:'utf8-sha256',batchCompletion:'NOT_ASSESSED'},
    {source,cleaned,plan,batch,projections,segments:structuredClone(declared.segments),sourceProvenance:partition.sourceProvenance,materials});
  for(const member of batch.plans){
    const context=childContext(parent,member.kind);checkChildQuotations(context,member.plan);
    for(const row of context.required){
      const owner=row.owners.find(value=>value.kind===member.kind);
      for(const control of owner.deliveredBy)need(member.plan.semanticReview.findings.some(finding=>finding.deliveredBy.includes(control)&&ownedOccurrences(source,declared.segments,member.kind,finding.sourceQuote).some(span=>span.start<=row.start&&span.end>=row.end)),'assigned occurrence lacks its owner agent finding: '+row.start+' '+control);
    }
  }
  return parent;
}
function instanceBody(instance){const value=structuredClone(instance);delete value.productionContract;return value;}
function memberBody(plan){const value=structuredClone(plan);for(const key of ['requirement','cleanedRequirement','deliveryReviewParent'])delete value[key];return value;}
function checkCurrentContract(contract,instance,member,projected,context){
  need(contract.coverageAudit==='STRICT'&&!contract.previewSentenceAudit&&!contract.sourceStructureParent&&!contract.coverageWaiver,'scoped contracts require STRICT without alternate coverage paths');
  need(isDeepStrictEqual(contract.deliveryReviewScope,deliveryReviewSummary(context)),'current artifact scope summary differs from current parent material');
  need(isDeepStrictEqual(instanceBody(instance),instanceBody(projected.instance)),'current instance definitions or entity records differ from the parent delivery');
  for(const key of ['semanticReview','requirementAttestation'])need(isDeepStrictEqual(contract[key],member.plan[key]),'current '+key+' differs from its independently reviewed parent member');
  need(isDeepStrictEqual(contract.requirementCoverage||{},member.plan.requirementCoverage||{}),'current source coverage differs from its parent');
  need(!(contract.requiredRuleProbes?.length)&&!(contract.userConfirmations?.length),'v1 child cannot introduce unscoped rule probes or confirmations');
  need(isDeepStrictEqual(contract.shellScope,member.plan.shellScope),'current shell scope differs from its parent');
  const diagram=member.plan.businessFlowDiagram?.sourceQuote?{choice:member.plan.businessFlowDiagram.choice,sourceQuote:member.plan.businessFlowDiagram.sourceQuote}:undefined;
  need(isDeepStrictEqual(contract.diagramScope,diagram),'current diagram scope differs from its parent');
  need(Array.isArray(contract.pages)&&contract.pages.length===member.plan.pages.length,'current contract page scope differs');
  for(const input of member.plan.pages){
    const page=contract.pages.find(value=>value.key===input.key),actual=projected.instance.pages.find(value=>value.key===input.key);
    need(page&&isDeepStrictEqual(page.definition,actual),'current contract page definition differs');
    for(const key of ['sourceQuote','sourceQuotes','titleSourceQuote'])need(isDeepStrictEqual(page[key],input[key]),'current page evidence differs: '+input.key+'.'+key);
    const actionScopes=projected.normalizedPlan.pages.find(value=>value.key===input.key).actionScopes;
    const scope={actionScopes:actionScopes?.length?actionScopes.map(item=>({action:item.action,surface:item.surface,sourceQuote:item.sourceQuote})):undefined,
      displayScopes:input.displayScopes?.length?input.displayScopes.map(item=>({display:item.display,sourceQuote:item.sourceQuote})):undefined,
      saveScope:input.saveNavigation?{target:input.saveNavigation.target,sourceQuote:input.saveNavigation.sourceQuote,...(input.saveNavigation.confirmationId?{confirmationId:input.saveNavigation.confirmationId}:{})}:undefined};
    for(const [key,value] of Object.entries(scope))need(isDeepStrictEqual(page[key],value),'current control scope differs: '+input.key+'.'+key);
    const keys=projected.registry.filter(key=>key.startsWith('field:'+input.key+'.')).map(key=>key.slice(('field:'+input.key+'.').length));
    const fields=keys.map(key=>({key,sourceQuote:input.kind==='dashboard'?member.plan.entities[key.split('.')[0]].fields.find(field=>field.key===key.split('.')[1]).sourceQuote:member.plan.entities[input.entity].fields.find(field=>field.key===key)?.sourceQuote||input.sourceQuote}));
    const actions=actual.requiredActions.map(key=>({key,sourceQuote:(input.actionScopes||[]).find(scope=>scope.action===key)?.sourceQuote||input.sourceQuote}));
    const ordered=items=>[...items].sort((a,b)=>a.key.localeCompare(b.key));
    need(isDeepStrictEqual(ordered(page.fieldEvidence||[]),ordered(fields))&&isDeepStrictEqual(ordered(page.actionEvidence||[]),ordered(actions)),'current field or action evidence differs');
    for(const value of [page,fields,actions])quotedValues(value,(quote,label)=>assertDeliveryEvidence(context,quote,label),'contract.'+input.key);
  }
}
export async function resolveDeliveryReviewContext({source,cleaned=source,plan,contract,instance,baseDir,ownerFile}={}){
  const owner=plan||contract;need(object(owner),'current plan or contract required');
  if(!own(owner,'deliveryReviewParent')){need(!own(owner,'deliveryReviewScope'),'a serialized scope summary without a current parent is not authority');return null;}
  need(owner.terminal==='pc'&&typeof baseDir==='string'&&typeof ownerFile==='string','scoped review needs its actual standard PC owner file and directory');
  const ref=owner.deliveryReviewParent;
  need(exactKeys(ref,['file','sha256','requirementSha256','childKind'])&&hex(ref.sha256)&&ref.requirementSha256===hash(source)&&['document','dashboard'].includes(ref.childKind),'invalid current parent reference or original SHA');
  const parentFile=material(baseDir,ref.file,'delivery parent');
  need(parentFile.file!==fs.realpathSync(ownerFile)&&hash(parentFile.bytes)===ref.sha256,'parent file cannot be self-referential or changed');
  const parentPlan=JSON.parse(parentFile.bytes),parent=await verifyDeliverySourceScope({source,cleaned,plan:parentPlan,planFile:parentFile.file});
  const data=trusted(parent),member=data.batch.plans.find(value=>value.kind===ref.childKind),context=childContext(parent,ref.childKind,{parentReference:structuredClone(ref)});
  if(plan){
    need(!own(plan,'deliveryReviews')&&!own(plan,'deliverySourceScope'),'a scoped child cannot carry parent review declarations');
    const preparedChild=structuredClone(plan);populateDocumentDemoRecords(preparedChild,{source});
    normalizeBipDetailListCarriers(preparedChild,{source});
    need(isDeepStrictEqual(memberBody(preparedChild),memberBody(member.plan)),'current complete child plan differs from its parent member');
    for(const key of ['semanticReview','requirementAttestation'])need(isDeepStrictEqual(plan[key],member.plan[key]),'current child '+key+' differs from parent');
    need(isDeepStrictEqual(plan.requirementCoverage||{},member.plan.requirementCoverage||{}),'current child source coverage differs');
    for(const key of ['requiredRuleProbes','requiredRuleWithdrawals','userConfirmations'])need(!(plan[key]?.length),'v1 child cannot introduce '+key);
    const {projectUnsignedReviewPlan}=await import('../scripts/requirement-plan.mjs');
    const current=await projectUnsignedReviewPlan({plan,source,cleaned});
    need(current.status==='AVAILABLE_UNREVIEWED'&&isDeepStrictEqual(instanceBody(current.instance),instanceBody(data.projections[ref.childKind].instance)),'current child definitions or entity records differ from parent');
    checkChildQuotations(context,plan);
  }else{need(object(instance),'current contract requires its real current instance');checkCurrentContract(contract,instance,member,data.projections[ref.childKind],context);}
  return context;
}
function safeDirectory(directory,root){
  const target=path.resolve(directory);need(target===root||target.startsWith(root+path.sep),'archive directory escapes output');
  let current=root;
  for(const part of path.relative(root,target).split(path.sep).filter(Boolean)){
    current=path.join(current,part);try{fs.mkdirSync(current);}catch(error){if(error.code!=='EEXIST')throw error;}
    const stat=fs.lstatSync(current);need(stat.isDirectory()&&!stat.isSymbolicLink(),'archive directory cannot be a symlink');
  }
}
function preserve(file,bytes,root){
  safeDirectory(path.dirname(file),root);
  try{fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});}
  catch(error){if(error.code!=='EEXIST')throw error;const stat=fs.lstatSync(file);need(stat.isFile()&&!stat.isSymbolicLink()&&fs.readFileSync(file).equals(bytes),'existing archived material differs');}
}
export function stageDeliveryReviewParent(context,outDir){
  const data=trusted(context),materials=data.materials;need(materials,'archiving requires actual parent file materials, not an in-memory assertion');
  const fresh=parentMaterials(materials.file,data.plan,data.source,data.cleaned);
  need(fresh.bytes.equals(materials.bytes)&&fresh.requirement.file===materials.requirement.file&&fresh.cleaned?.file===materials.cleaned?.file,'parent material changed after verification');
  const root=fs.realpathSync(outDir),directory=path.join(root,'delivery-review-parent');
  safeDirectory(directory,root);const parentFile=path.join(directory,'plan.json');
  preserve(parentFile,materials.bytes,root);
  for(const item of [materials.requirement,materials.cleaned].filter(Boolean)){
    const file=path.resolve(directory,item.reference);need(file!==parentFile&&file.startsWith(directory+path.sep),'archived source conflicts with parent plan');
    preserve(file,item.bytes,root);material(directory,item.reference,'archived source');
  }
  material(directory,'plan.json','archived parent');
  return {file:'delivery-review-parent/plan.json',sha256:hash(materials.bytes),requirementSha256:hash(materials.requirement.bytes),...(context.childKind?{childKind:context.childKind}:{})};
}
export function deliveryReviewSummary(context){
  const data=trusted(context);need(context.childKind,'summary requires one artifact');
  return {schemaVersion:context.schemaVersion,artifactScope:context.childKind,attestationScope:'ARTIFACT',parentPlanSha256:context.parentPlanSha256,requirementSha256:context.requirementSha256,scopeSha256:context.scopeSha256,
    parentAttestation:structuredClone(data.plan.requirementAttestation),artifactAttestation:structuredClone(data.batch.plans.find(member=>member.kind===context.childKind).plan.requirementAttestation),
    required:structuredClone(context.required),externalResponsibilities:structuredClone(context.external),externalCountedAsDelivered:false,batchCompletion:'NOT_ASSESSED'};
}
