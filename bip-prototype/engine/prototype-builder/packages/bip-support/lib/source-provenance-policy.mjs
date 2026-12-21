import fs from 'node:fs';
import crypto from 'node:crypto';
import {verifiedRequirementInput,verifiedSourceArtifacts} from './requirement-input.mjs';
import {sourceParts} from './source-disposition.mjs';
import {sourceArtifactCitations} from './source-artifact-input.mjs';
import {originalSourceSpan,frozenJsonRecord} from './source-artifact-records.mjs';
import {verifyReferenceArtifactOwnership} from './reference-artifact-ownership.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const need=(ok,message)=>{if(!ok)throw Error('SOURCE_PROVENANCE_POLICY_NEEDS_REVIEW: '+message);};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const shape=(value,keys,label)=>need(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key)),label+' has unsupported properties');
const baseKeys=['kind','documentSha256','start','end','sourceQuote'];
const policies=Object.freeze({
 'input-integrity':{extra:[],quotes:['文件与哈希用于绑定来源']},
 'artifact-integrity':{extra:['artifactSha256s'],quotes:['以下原始证据独立保存','SHA256 用于核对来源']},
 'reference-projection-boundary':{extra:['referenceDocumentSha256'],quotes:[
  '技术标识和显示映射不是用户原话','本附件只证明来源映射','不代表任何宿主的实际业务验收已通过',
  '官方推荐目录、当前环境参照定义、当前实体字段定义分别保留出处']},
 'reference-query-provenance':{extra:['referenceDocumentSha256'],quotes:[
  '具体档案定义及查询时点由另附的真实工具响应证明','旧时点宿主的缺证观察不作为新时点结构结论']},
 'original-business-authority':{extra:['businessDocumentSha256'],quotes:['完整业务原文继续作为业务规则依据']},
 'message-authentication-boundary':{extra:[],quotes:['不替代用户消息本身']},
 'unselected-candidate-history':{extra:['candidate'],quotes:['历史候选文件本身的未选择状态保留']}
});
const sameOccurrence=(a,b)=>a.start===b.start&&a.end===b.end&&a.sourceQuote===b.sourceQuote;
const key=row=>row.start+':'+row.end;
function visibleText(text){
 // Coordinates are UTF-16 code units. Do not use a Unicode code-point mask.
 let visible=text.replace(/<!--[\s\S]*?(?:-->|$)/g,part=>part.replace(/[^\r\n]/g,' ')),fence=null;
 const parts=[];
 for(const line of visible.split('\n')){
  const marker=/^ {0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);let hidden=Boolean(fence);
  if(fence){if(marker&&marker[1][0]===fence.char&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;}
  else if(marker){hidden=true;fence={char:marker[1][0],length:marker[1].length};}
  parts.push(hidden?line.replace(/[^\r\n]/g,' '):line);
 }
 return parts.join('\n');
}
function quotedAt(prefix){
 const stack=[],pairs=new Map([['“','”'],['‘','’'],['「','」'],['『','』']]);
 for(let i=0;i<prefix.length;i++){
  const c=prefix[i];if(c==='\\'){i++;continue;}
  if(pairs.has(c))stack.push(pairs.get(c));
  else if(['”','’','」','』'].includes(c)){if(stack.at(-1)!==c)return true;stack.pop();}
  else if(['"',"'","\x60"].includes(c)){if(stack.at(-1)===c)stack.pop();else stack.push(c);}
 }
 return stack.length>0;
}
function sourceOccurrence(binding,source,inputContext,occurrences,canonical){
 need(hex(binding.documentSha256)&&Number.isSafeInteger(binding.start)&&Number.isSafeInteger(binding.end)&&binding.start>=0&&binding.end>binding.start&&
  source.slice(binding.start,binding.end)===binding.sourceQuote,'source locator must bind exact UTF-16 coordinates of the current complete source');
 const matches=occurrences.map((row,index)=>({row,index})).filter(({row})=>sameOccurrence(row,binding));
 need(matches.length===1&&canonical.some(row=>sameOccurrence(row,binding)),'policy must name one complete sourceParts occurrence, never a clipped clause or whole attachment');
 const row=matches[0].row;
 need(row.sha256===sha(row.sourceQuote),'source occurrence SHA differs');
 const lineStart=source.lastIndexOf('\n',binding.start-1)+1,next=source.indexOf('\n',binding.end),lineEnd=next<0?source.length:next;
 const span=originalSourceSpan(inputContext,source,{documentSha256:binding.documentSha256,start:lineStart,end:lineEnd,sourceQuote:source.slice(lineStart,lineEnd)});
 const start=binding.start-span.base,end=binding.end-span.base,visible=visibleText(span.text),prefix=visible.slice(0,start);
 need(visible.slice(start,end)===binding.sourceQuote&&!quotedAt(prefix),'quoted, fenced or commented text cannot establish a provenance policy');
 const localLine=visible.slice(span.start,span.end),before=visible.slice(span.start,start);
 need(!/^(?: {4}| {0,3}\t|\s*>)/u.test(localLine)&&!/(?:若|如果|假如|除非|示例|引用|历史|旧版)[^。；;\n]*$/u.test(before),'conditional, historical, displayed or indented policies retain business coverage');
 const previous=visible.slice(0,span.start).trimEnd().split('\n').at(-1)||'';
 need(!/[:：=（(]\s*$/u.test(previous),'a policy inside an introduced quotation or condition requires review');
 const headings=[];
 for(const line of visible.slice(0,span.start).split('\n')){
  const m=/^ {0,3}(#{1,6})\s+(.+)$/u.exec(line);if(!m)continue;
  while(headings.length&&headings.at(-1).level>=m[1].length)headings.pop();headings.push({level:m[1].length,title:m[2].trim()});
 }
 need(!headings.some(({title})=>/^(?:页面[：:]|历史|旧版|示例|引用|如果|若)/u.test(title)||/(?:列表|详情|编辑|新增)(?:页|页面)?$/u.test(title)),
  'policy is scoped to a business page, historical section or conditional section');
 return {...matches[0],span};
}
function artifactSet(inputContext,source,documentSha256){
 const artifacts=verifiedSourceArtifacts(inputContext,source).filter(row=>row.citations.some(c=>c.documentSha256===documentSha256));
 return [...new Map(artifacts.map(row=>[row.sha256,row])).values()];
}
function referenceProof(binding,{source,inputContext,occurrences,contract,instance},span){
 need(hex(binding.referenceDocumentSha256),'reference provenance requires one original technical document SHA');
 const definitions=contract?.requirementCoverage?.sourceBindings?.referenceArtifacts;
 need(Array.isArray(definitions)&&definitions.length>0,'reference provenance needs formal same-field artifact bindings');
 const selected=definitions.filter(row=>row.sources?.some(item=>item.documentSha256===binding.referenceDocumentSha256));
 need(selected.length>0,'technical source has no actual reference-field binding');
 const result=verifyReferenceArtifactOwnership({source,inputContext,occurrences,contract,instance,bindings:selected});
 need(result.fieldProofs.length===selected.length,'reference projection proof is incomplete');
 if(binding.kind==='reference-projection-boundary')need(binding.documentSha256===binding.referenceDocumentSha256,'attachment-wide source boundaries must belong to their actual technical attachment');
 else{
  need(binding.documentSha256!==binding.referenceDocumentSha256,'another attachment must be a distinct original input');
  const datasets=new Set(selected.map(row=>row.dataset));need(datasets.size===1,'unqualified reference policy spans multiple business entities');
  const entity=instance.businessObjects[[...datasets][0]],scope=/^适用范围[：:]本轮([^\n；;。]+)表头的([^\n；;。]+)[。]?$/mu.exec(span.text);
  const labels=result.fieldProofs.map(row=>row.label),declared=scope?.[2].split('、');
  need(scope&&scope[1]===entity?.name&&declared.length===labels.length&&new Set(declared).size===labels.length&&labels.every(label=>declared.includes(label)),'reply scope does not name the same complete reference-field set');
 }
 const identities=selected.flatMap(row=>[...row.current,row.catalog,...(row.entityXmlSha256?[{sha256:row.entityXmlSha256}]:[])]);
 const cited=new Set(artifactSet(inputContext,source,binding.referenceDocumentSha256).map(row=>row.sha256));
 need(identities.every(row=>cited.has(row.sha256)),'technical fact proof must keep its own original artifact citations');
 if(binding.sourceQuote==='官方推荐目录、当前环境参照定义、当前实体字段定义分别保留出处')
  need(selected.some(row=>row.entityXmlSha256),'entity-source claim needs a verified entity XML, not only reference queries');
 const queryTimes=[];
 if(binding.kind==='reference-query-provenance')for(const locator of selected.flatMap(row=>row.current)){
  const {document}=frozenJsonRecord(inputContext,source,locator),{startedAtUtc,finishedAtUtc}=document;
  need(typeof startedAtUtc==='string'&&typeof finishedAtUtc==='string'&&Number.isFinite(Date.parse(startedAtUtc))&&Number.isFinite(Date.parse(finishedAtUtc))&&
   Date.parse(startedAtUtc)<=Date.parse(finishedAtUtc),'query provenance requires actual ordered recorded query times');
  queryTimes.push({sha256:locator.sha256,pointer:locator.pointer,startedAtUtc,finishedAtUtc});
 }
 return {technicalDocumentSha256:binding.referenceDocumentSha256,fieldProofs:result.fieldProofs,artifactSha256s:[...new Set(identities.map(row=>row.sha256))],
  ...(queryTimes.length?{queryTimes}:{}),remoteQuery:'NOT_RUN',asOf:'RECORDED_QUERY_TIMES_ONLY'};
}
function originalCandidate(binding,source,inputContext){
 need(binding.candidate?.pointer===''&&binding.candidate.decodedPointer===undefined,'candidate history must bind the complete frozen candidate JSON');
 const {artifact,record}=frozenJsonRecord(inputContext,source,binding.candidate);
 need(artifact.citations.some(row=>row.documentSha256===binding.documentSha256),'candidate history needs its own original-document citation');
 need(record?.schemaVersion==='company-reference-options/v1'&&record.status==='CANDIDATES_ONLY_AWAITING_REAL_USER_SELECTION'&&
  Array.isArray(record.options)&&record.options.length>0&&record.options.every(row=>row&&typeof row==='object'&&row.userSelected===false),'historical candidates must still be explicitly unselected, never a user choice');
 const stat=fs.lstatSync(artifact.originalPath);
 need(stat.isFile()&&!stat.isSymbolicLink()&&stat.size===artifact.bytes&&sha(fs.readFileSync(artifact.originalPath))===artifact.sha256,
  'preserved candidate original bytes differ from the explicitly registered frozen artifact');
 return {candidate:{...binding.candidate,originalPath:artifact.originalPath,status:record.status,optionCount:record.options.length,userSelected:false},candidateSelection:'NOT_COVERED'};
}

/** Prove fixed provenance/boundary statements, one exact original clause at a
 * time. Operational retention requirements belong to workflow-obligations.
 * No caller-supplied review flag, stage or attestation can grant ownership. */
export function verifyProvenancePolicyOwnership({source,inputContext,bindings,occurrences=[],contract,instance}={}){
 const result={indices:new Set(),sourceProvenance:[]};if(bindings===undefined)return result;
 need(Array.isArray(bindings)&&bindings.length>0,'provenance policies require explicit nonempty bindings');
 const proof=verifiedRequirementInput(inputContext,source),canonical=sourceParts(source,[],{includeOccurrences:true}).requiredOccurrences,used=new Set();
 for(const binding of bindings){
  need(binding&&Object.hasOwn(policies,binding.kind),'unknown provenance policy kind');
  const policy=policies[binding.kind];shape(binding,[...baseKeys,...policy.extra],'provenance binding');
  need(policy.quotes.includes(binding.sourceQuote),'source clause does not match the fixed provenance policy');
  const located=sourceOccurrence(binding,source,inputContext,occurrences,canonical),{span,row,index}=located;
  need(!used.has(key(binding)),'duplicate provenance occurrence');used.add(key(binding));
  let evidence={},scope='SOURCE_INTEGRITY_ONLY';
  if(binding.kind==='artifact-integrity'){
   const artifacts=artifactSet(inputContext,source,binding.documentSha256),actual=artifacts.map(row=>row.sha256).sort(),requested=binding.artifactSha256s;
   const citations=sourceArtifactCitations(proof.parsedInput,source).filter(row=>row.documentSha256===binding.documentSha256);
   need(citations.length>0&&citations.every(citation=>artifacts.some(artifact=>artifact.originalPath===citation.originalPath&&artifact.sha256===citation.artifactSha256)),
    'all original artifact citations must have explicitly registered frozen evidence');
   need(Array.isArray(requested)&&requested.length>0&&requested.every(hex)&&new Set(requested).size===requested.length&&
    JSON.stringify([...requested].sort())===JSON.stringify(actual),'artifact statement must bind all and only its own original registered citations');
   evidence={artifacts:artifacts.map(({originalPath,snapshotPath,sha256,bytes})=>({originalPath,snapshotPath,sha256,bytes}))};
  }else if(binding.kind.startsWith('reference-')){
   evidence=referenceProof(binding,{source,inputContext,occurrences,contract,instance},span);scope='REFERENCE_DEFINITION_PROJECTION_ONLY';
  }else if(binding.kind==='original-business-authority'){
   need(hex(binding.businessDocumentSha256)&&binding.businessDocumentSha256!==binding.documentSha256,'business authority requires a separate complete original business input');
   const documents=proof.parsedInput.documents.filter(doc=>doc.documentSha256===binding.businessDocumentSha256);
   need(documents.length===1&&documents[0].kind==='text'&&documents[0].normalizedText.trim()&&
    Object.values(instance?.businessObjects||{}).some(entity=>typeof entity.name==='string'&&documents[0].normalizedText.includes(entity.name)),
    'business source is absent or does not identify the actual business object');
   need(contract?.requirementCoverage?.sourceBindings?.documentScope?.documentSha256!==binding.businessDocumentSha256,'a scoped-out business document cannot be claimed as an unqualified complete authority');
   evidence={businessDocumentSha256:binding.businessDocumentSha256,inputId:documents[0].inputId,businessObligations:'REMAIN_REQUIRED'};scope='ORIGINAL_BUSINESS_SOURCE_RETAINED';
  }else if(binding.kind==='unselected-candidate-history'){
   evidence=originalCandidate(binding,source,inputContext);scope='HISTORICAL_CANDIDATE_STATE_ONLY';
  }else if(binding.kind==='message-authentication-boundary')scope='NO_MESSAGE_AUTHENTICATION';
  result.indices.add(index);result.sourceProvenance.push({...row,classification:'SOURCE_PROVENANCE',rule:'typed-provenance-policy/v1',kind:binding.kind,
   sourceSha256:sha(source),manifestSha256:proof.manifestSha256,documentSha256:binding.documentSha256,inputId:span.document.inputId,
   original:{start:binding.start-span.base,end:binding.end-span.base},scope,evidence,sourceAuthentication:'UNVERIFIED',remoteIdentity:'UNVERIFIED',
   userChoice:'NOT_ASSERTED',semanticApproval:'NOT_ASSERTED',nativeAcceptance:'NOT_ASSERTED'});
 }
 verifiedRequirementInput(inputContext,source);return result;
}
