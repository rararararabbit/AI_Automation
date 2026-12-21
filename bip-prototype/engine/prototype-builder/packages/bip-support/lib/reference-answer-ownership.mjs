import crypto from 'node:crypto';
import {verifiedRequirementInput,verifiedSourceArtifacts} from './requirement-input.mjs';
import {verifyReferenceArtifactOwnership} from './reference-artifact-ownership.mjs';
import {sourceArtifactShape as shape,frozenJsonRecord,currentReferenceRecord,catalogReferenceRecord,artifactJson} from './source-artifact-records.mjs';
import {originalTextDocument,exactOriginalOccurrences,assertCurrentPageScope} from './original-text-source.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const need=(ok,message)=>{if(!ok)throw Error('REFERENCE_ANSWER_NEEDS_REVIEW: '+message);};
const strip=text=>text.replace(/[。.]$/u,'');
const selection=text=>text.replace(/[／]/gu,'/').replace(/\s*[（(]推荐[）)]$/u,'').trim();
function oneLine(document,predicate,label){const rows=document.lines.filter(predicate);need(rows.length===1,label+' must occur exactly once in the same original document');return rows[0];}
function currentReferences(args){
 const bindings=args.contract?.requirementCoverage?.sourceBindings?.referenceArtifacts;
 need(Array.isArray(bindings)&&bindings.length>0,'current same-field reference artifacts are required');
 return verifyReferenceArtifactOwnership({...args,bindings});
}
function fieldProof(refs,dataset,field){const rows=refs.fieldProofs.filter(row=>row.dataset===dataset&&row.field===field);need(rows.length===1,'current field has no unique verified reference definition');return rows[0];}
function policy(binding,args,refs){
 shape(binding,['kind','dataset','fields','documentSha256'],'reference policy binding');
 const document=originalTextDocument(args.inputContext,args.source,binding.documentSha256),entity=args.instance.businessObjects?.[binding.dataset];
 need(entity&&Array.isArray(binding.fields)&&binding.fields.length>0&&new Set(binding.fields).size===binding.fields.length,'reference policy needs one actual entity and distinct fields');
 const fields=binding.fields.map(key=>fieldProof(refs,binding.dataset,key));
 const scope=oneLine(document,row=>row.text==='适用范围：本轮'+entity.name+'表头的'+fields.map(row=>row.label).join('、')+'。','same-entity reference policy scope');
 const declaration=oneLine(document,row=>/^答复出处[：:]本会话 call_[A-Za-z0-9_-]+ 的已提交用户回答[。.]?$/u.test(row.text),'submitted policy call');
 const call=/call_[A-Za-z0-9_-]+/u.exec(declaration.text)[0];
 const answer=oneLine(document,row=>/^用户答复[：:]按当前 devserver 各档案已有的参照结构[；;]缺少实际依据的字段继续待确认(?:[（(]推荐[）)])?$/u.test(row.text),'current reference-structure policy answer');
 need(declaration.start<scope.start&&scope.end<answer.start,'policy declaration and same-field scope must precede the answer');
 for(const line of [scope,declaration,answer])assertCurrentPageScope(document,line.start,args.instance);
 return {kind:'reference-policy',binding,document,entity,fields,scope,declaration,answer,call};
}
function choice(binding,args,refs){
 shape(binding,['kind','dataset','field','documentSha256','record','candidate','referenceDocumentSha256'],'field choice binding');
 const document=originalTextDocument(args.inputContext,args.source,binding.documentSha256),entity=args.instance.businessObjects?.[binding.dataset],field=fieldProof(refs,binding.dataset,binding.field);
 need(entity,'field choice needs its actual business entity');
 need(binding.record?.pointer===''&&binding.record.decodedPointer===undefined,'submitted field choice must select the complete original reply record');
 const frozen=frozenJsonRecord(args.inputContext,args.source,binding.record),record=frozen.record;
 shape(record,['schemaVersion','source','questionItemId','question','answer','appliesTo','interpretation','shellSelectionUnchanged','oldFrozenInputsModified'],'submitted field reply record');
 need(record.schemaVersion===undefined||record.schemaVersion==='b06.real-user-reference-choice/v1','unsupported saved reference-reply schema');
 need(record.source===undefined||record.source==='Actual user reply received in current ChatGPT conversation','saved record must describe a submitted reply, without authenticating its speaker');
 need(record.oldFrozenInputsModified===undefined||typeof record.oldFrozenInputsModified==='boolean','recorded history assertion must remain an explicit boolean, never proof of preservation');
 shape(record.appliesTo,['requirement','field','hosts'],'field reply applicability');
 need(typeof record.questionItemId==='string'&&typeof record.question==='string'&&record.question.trim()&&typeof record.answer==='string','field reply needs its original call, question and answer');
 const identity=artifactJson(record.questionItemId);
 need(Array.isArray(identity)&&identity.length===3&&identity[0]==='request_user_input_async'&&/^call_[A-Za-z0-9_-]+$/u.test(identity[1])&&Number.isSafeInteger(identity[2])&&identity[2]>=0,'field reply questionItemId is not an exact original question locator');
 need(record.appliesTo.requirement===entity.name&&record.appliesTo.field==='表头：'+field.label,'submitted choice belongs to a different business entity or field');
 need(Array.isArray(record.appliesTo.hosts)&&record.appliesTo.hosts.length>0&&record.appliesTo.hosts.every(host=>typeof host==='string'&&host.trim())&&new Set(record.appliesTo.hosts).size===record.appliesTo.hosts.length,'field reply hosts must remain explicit and distinct');
 const declaration=oneLine(document,row=>row.text==='来源：当前会话已提交的真实用户答复，'+identity[0]+' / '+identity[1]+' / 问题 '+identity[2]+'。','submitted field call');
 const question=oneLine(document,row=>row.text==='问题：'+record.question,'literal field question'),answer=document.lines.slice(question.lineNumber).find(row=>row.text.trim());
 need(answer?.text==='用户答复：'+record.answer&&declaration.end<question.start,'same-call original question must be followed by its exact submitted answer');
 const scope=oneLine(document,row=>row.text.startsWith('适用字段：'+entity.name+'表头的'+field.label+'；'),'explicit field applicability');
 need(selection(record.answer)==='公司/业务单元，采用当前默认组织树','unsupported, negative or compound reference business choice');
 need(field.projection.object==='organization'&&field.projection.kind==='tree'&&selection(entity.fields[binding.field].reference||'')==='公司/业务单元','actual same-field MDF and reference presentation differ from the submitted company choice');
 const reference=args.contract.requirementCoverage.sourceBindings.referenceArtifacts.find(row=>row.dataset===binding.dataset&&row.field===binding.field);
 const catalog=catalogReferenceRecord(args.inputContext,args.source,reference.catalog);need(catalog.definition.default===true,'current default-tree choice lacks the matching frozen catalog default');
 need(binding.candidate?.pointer===''&&binding.candidate.decodedPointer===undefined,'historical candidates must select the complete frozen record');
 const candidate=frozenJsonRecord(args.inputContext,args.source,binding.candidate);
 need(candidate.record?.status==='CANDIDATES_ONLY_AWAITING_REAL_USER_SELECTION'&&Array.isArray(candidate.record.options)&&candidate.record.options.length>0&&candidate.record.options.every(row=>row.userSelected===false),'historical candidate state must remain unselected');
 need(candidate.record.options.some(row=>row.refCode===catalog.definition.code&&row.entityUri===catalog.definition.entityUri&&String(row.kind).toLowerCase()==='tree'),'historical options do not contain this same current company definition');
 if(record.interpretation!==undefined){
  const mapped=record.interpretation;shape(mapped,['businessObject','referenceKind','refCode','entityUri','sourceattr','technicalBindingSource','technicalBindingSourceSha256','technicalIdentifiersAreToolFactsNotUserUtterance'],'recorded technical interpretation');
  const current=currentReferenceRecord(args.inputContext,args.source,reference.current[0]);
  need(selection(mapped.businessObject||'')==='公司/业务单元'&&mapped.referenceKind==='tree'&&mapped.refCode===current.definition.code&&mapped.entityUri===current.definition.entityUri&&mapped.sourceattr===current.definition.sourceattr,'recorded interpretation differs from the original answer or same-field frozen query');
  need(mapped.technicalBindingSource===candidate.artifact.originalPath&&mapped.technicalBindingSourceSha256===candidate.artifact.sha256&&mapped.technicalIdentifiersAreToolFactsNotUserUtterance===true,'recorded technical source must be the frozen candidate artifact and must not be called user-chosen identifiers');
 }
 for(const line of [declaration,question,answer,scope])assertCurrentPageScope(document,line.start,args.instance);
 let referenceDocument=null;
 if(binding.referenceDocumentSha256){
  referenceDocument=originalTextDocument(args.inputContext,args.source,binding.referenceDocumentSha256);
  need(reference.sources.some(row=>row.documentSha256===binding.referenceDocumentSha256),'field choice projection needs its actual reference source document');
  const artifacts=verifiedSourceArtifacts(args.inputContext,args.source),registered=artifacts.find(row=>row.sha256===binding.record.sha256);
  need(registered?.citations?.some(row=>row.documentSha256===binding.referenceDocumentSha256),'reference source must explicitly cite the frozen submitted answer record');
 }
 const referenceDocumentFields=referenceDocument?args.contract.requirementCoverage.sourceBindings.referenceArtifacts.filter(row=>row.dataset===binding.dataset&&row.sources.some(source=>source.documentSha256===binding.referenceDocumentSha256)).map(row=>row.field):[];
 return {kind:'field-choice',binding,document,entity,field,record,identity,declaration,question,answer,scope,candidate,referenceDocument,referenceDocumentFields};
}
function sameDocumentRow(row,document){return row.start>=document.start&&row.end<=document.end;}
function exactClause(row,line,quote){return row.start===line.start&&row.end===line.start+quote.length&&row.sourceQuote===quote;}
function classifyPolicy(row,proof){
 if(!sameDocumentRow(row,proof.document))return null;
 const q=row.sourceQuote;
 if(exactClause(row,proof.scope,strip(proof.scope.text)))return 'SAME_FIELD_REFERENCE_SCOPE';
 if(q==='本文件由执行者记录真实已提交答复'||q===strip(proof.declaration.text))return 'SUBMITTED_REFERENCE_POLICY_SOURCE';
 if(q==='该答复是一条持续有效的使用政策')return 'ONGOING_REFERENCE_POLICY';
 if(q==='用户答复：按当前 devserver 各档案已有的参照结构'||/^缺少实际依据的字段继续待确认(?:[（(]推荐[）)])?$/u.test(q))return 'CURRENT_REFERENCE_POLICY_PROJECTION';
 return null;
}
function classifyChoice(row,proof,policies){
 const q=row.sourceQuote,policy=policies.find(item=>item.binding.dataset===proof.binding.dataset&&item.fields.some(field=>field.field===proof.binding.field));
 if(sameDocumentRow(row,proof.document)){
  // These exact lines already passed same-call, same-field and actual-projection checks.
  if(row.start>=proof.answer.start&&row.end<=proof.answer.end)return 'CURRENT_SAME_FIELD_ANSWER';
  if(exactClause(row,proof.scope,'适用字段：'+proof.entity.name+'表头的'+proof.field.label))return 'SAME_FIELD_REFERENCE_SCOPE';
  if(q==='来源：当前会话已提交的真实用户答复'||q===proof.identity[0]+' / '+proof.identity[1]+' / 问题 '+proof.identity[2])return 'SAME_CALL_FIELD_REPLY_SOURCE';
  if(q==='以下问句和答句逐字保留'||q==='解释与工具标识不冒充用户原话')return 'LITERAL_FIELD_REPLY_BOUNDARY';
  if(row.start>=proof.question.start&&row.end<=proof.question.end){
   if(q==='问题：参照查询已修通'&&policy)return 'FROZEN_QUERY_PROGRESS_CONTEXT';
   if(q==='其余三个字段已有依据'&&policy?.fields.filter(field=>field.field!==proof.binding.field).length===3)return 'FROZEN_QUERY_PROGRESS_CONTEXT';
   if(q==='为完成这次'+proof.entity.name+'闭环')return 'HISTORICAL_QUESTION_CONTEXT';
   if(q==='你要采用哪一种？未选择前仍按你之前的答复保留待确认')return 'ANSWERED_SAME_FIELD_QUESTION';
  }
  if(q==='新阶段以本次答复与实际定义作为当前依据')return 'CURRENT_SAME_FIELD_ANSWER';
 }
 if(proof.referenceDocument&&sameDocumentRow(row,proof.referenceDocument)){
  if(q==='新真实选择以本附件引用的用户答复为准')return 'CURRENT_SAME_FIELD_ANSWER';
  if(q==='本附件是执行者按真实用户答复与实际工具返回编写的字段结构事实映射'&&policy&&policy.fields.every(field=>field.projection.candidateRows===0&&proof.referenceDocumentFields.includes(field.field)))return 'CURRENT_REFERENCE_SOURCE_MAP';
 }
 return null;
}

/** Original saved answer content establishes a same-call, same-field relation.
 * The historical unselected file is preserved; no user identity, new query,
 * candidate selection interaction, completion or semantic approval is inferred. */
export function verifyReferenceAnswerOwnership(args={}){
 const {source,inputContext,bindings,occurrences=[],contract,instance}=args,result={indices:new Set(),sourceProvenance:[],answerProofs:[]};
 if(bindings===undefined)return result;need(Array.isArray(bindings)&&bindings.length>0,'referenceAnswers must contain explicit bindings');
 const input=verifiedRequirementInput(inputContext,source);exactOriginalOccurrences(source,occurrences);
 const refs=currentReferences(args),seen=new Set(),proofs=[];
 for(const binding of bindings){
  need(binding&&['field-choice','reference-policy'].includes(binding.kind),'unsupported reference-answer proof kind');
  const key=binding.kind+':'+binding.documentSha256;need(!seen.has(key),'duplicate reference-answer document binding');seen.add(key);
  proofs.push(binding.kind==='field-choice'?choice(binding,args,refs):policy(binding,args,refs));
 }
 const policies=proofs.filter(row=>row.kind==='reference-policy');
 for(const proof of proofs){
  for(const [index,row] of occurrences.entries()){
   const classification=proof.kind==='field-choice'?classifyChoice(row,proof,policies):classifyPolicy(row,proof);if(!classification)continue;
   const document=proof.referenceDocument&&sameDocumentRow(row,proof.referenceDocument)?proof.referenceDocument:proof.document;
   assertCurrentPageScope(document,row.start,instance);result.indices.add(index);
   result.sourceProvenance.push({...row,classification,rule:'same-call-same-field-reference-answer/v1',sourceSha256:sha(source),manifestSha256:input.manifestSha256,documentSha256:document.document.documentSha256,
    kind:proof.kind,toolCallId:proof.call||proof.identity[1],target:{dataset:proof.binding.dataset,fields:proof.kind==='field-choice'?[proof.binding.field]:proof.binding.fields},
    ...(proof.kind==='field-choice'?{answerRecord:proof.binding.record,candidateRecord:proof.binding.candidate,questionIndex:proof.identity[2],submittedAnswer:proof.record.answer,historicalCandidateState:'FROZEN_UNSELECTED'}:{submittedAnswer:proof.answer.text}),
    sourceAuthentication:'UNVERIFIED',remoteIdentity:'UNVERIFIED',remoteQuery:'NOT_RUN',nativeAcceptance:'NOT_ASSERTED',semanticApproval:'NOT_ASSERTED',candidateSelection:'NOT_COVERED'});
  }
  result.answerProofs.push({kind:proof.kind,documentSha256:proof.document.document.documentSha256,dataset:proof.binding.dataset,fields:proof.kind==='field-choice'?[proof.binding.field]:proof.binding.fields,call:proof.call||proof.identity[1]});
 }
 verifiedRequirementInput(inputContext,source);return result;
}
