import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readJsonUserReplyEnvelope} from './json-user-reply-source.mjs';
import {validatedUsageOwnership} from './usage-intent.mjs';
import {verifiedRequirementInput} from './requirement-input.mjs';
import {verifyHostFrameSource} from './host-frame-source.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const need=(ok,message)=>{if(!ok)throw Error('JSON_REPLY_OWNERSHIP_NEEDS_REVIEW: '+message);};
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const choice=text=>String(text).trim().replace(/\s*[（(](?:推荐|recommended)[）)]$/iu,'').trim();
function selectedValue(dimension,answer){
 const value=choice(answer);
 if(dimension==='purpose')return /^(?:客户演示|customer demo)$/iu.test(value)?'customer-demo':/^(?:需求调研|requirements discovery)$/iu.test(value)?'requirements-discovery':/^(?:代码生成|开发接入维护|交给开发继续接入和维护代码|code generation)$/iu.test(value)?'code-generation':null;
 if(dimension==='frame')return /^(?:保留(?:工作台)?外壳|保留工作台|带工作台(?:外壳)?|keep workbench shell)$/iu.test(value)?'workbench':/^(?:不带(?:工作台)?外壳|不保留(?:工作台)?外壳|无工作台(?:外壳)?|no workbench shell)$/iu.test(value)?'none':null;
 const terminal=/^(?:仅|只(?:需|要|做)?)?\s*(pc|mobile|电脑|桌面|移动|手机)\s*(?:端|页面)?$/iu.exec(value);
 return terminal?(/^(?:pc|电脑|桌面)$/iu.test(terminal[1])?'pc':'mobile'):null;
}
function projectedAnswers(envelope,{source,contract,instance,hostFrame}){
 need(contract?.terminal==='pc'&&instance?.terminal==='pc','reply ownership requires the current PC projection');
 need(Array.isArray(instance.pages)&&Array.isArray(contract.pages)&&instance.pages.length===contract.pages.length&&
  new Set(contract.pages.map(page=>page.key)).size===contract.pages.length&&instance.pages.every(page=>isDeepStrictEqual(contract.pages.find(item=>item.key===page.key)?.definition,page)),'reply ownership requires exact current page definitions');
 const usage=validatedUsageOwnership(contract.usageIntent,{source,instance});
 return envelope.answers.map(row=>{
  const value=selectedValue(row.dimension,row.answer);need(value,'answer contains an unsupported, ambiguous or compound '+row.dimension+' choice');
  if(row.dimension==='terminal')need(instance.terminal===value&&contract.terminal===value,'terminal answer differs from the current projection');
  else{
   const actual=row.dimension==='purpose'?instance.usageIntent?.scenario:instance.frame;
   if(row.dimension==='frame'&&hostFrame?.superseded){
    const policy=contract.requirementCoverage.sourceBindings.hostFrame.policy.sourceQuote.split(/[；;]/u)[0];
    need(hostFrame.previousFrame===value&&hostFrame.currentFrame===actual&&instance.usageIntent?.assessment?.frame?.value===actual,'host-scoped frame override differs from the actual projection');
    need(usage.evidence.some(item=>item.dimension==='frame'&&item.sourceQuote===policy),'current host frame assessment must cite the complete current host-specific clause');
    return {...row,value,actual,disposition:'SUPERSEDED_FOR_TARGET_HOST',targetHost:hostFrame.targetHost,currentAnswerSourceQuote:policy};
   }
   need(actual===value&&instance.usageIntent?.assessment?.[row.dimension]?.value===value,row.dimension+' answer differs from the current projection');
   const evidence=usage.evidence.filter(item=>item.dimension===row.dimension);
   need(evidence.some(item=>selectedValue(row.dimension,item.sourceQuote.replace(/^用户答复[：:]\s*/u,''))===value),'actual '+row.dimension+' assessment must cite the same selected answer');
  }
  return {...row,value,actual:row.dimension==='purpose'?instance.usageIntent.scenario:row.dimension==='frame'?instance.frame:instance.terminal};
 });
}
function coveredOccurrence(row,spans,source){
 const overlaps=spans.filter(span=>span.start<row.end&&span.end>row.start).sort((a,b)=>a.start-b.start);
 if(!overlaps.length)return null;
 let cursor=row.start,remainder='';
 for(const span of overlaps){if(span.start>cursor)remainder+=source.slice(cursor,Math.min(span.start,row.end));cursor=Math.max(cursor,Math.min(span.end,row.end));}
 if(cursor<row.end)remainder+=source.slice(cursor,row.end);
 return /^[\s{}\[\],:]*$/u.test(remainder)?overlaps:null;
}

/** Syntax and selected-value agreement are independently recomputed facts.
 * Questions, provenance prose, unknown properties and all unrelated source
 * occurrences keep their own coverage. This never signs semantic review. */
export function verifyJsonUserReplyOwnership({source,inputContext,bindings,occurrences=[],contract,instance}={}){
 const result={indices:new Set(),sourceProvenance:[]};
 if(bindings==null)return result;
 need(Array.isArray(bindings)&&bindings.length>0,'userReplies must be a nonempty array of original-document bindings');
 const seen=new Set();
 for(const binding of bindings){
  need(object(binding)&&Object.keys(binding).length===1&&typeof binding.documentSha256==='string'&&/^[a-f0-9]{64}$/u.test(binding.documentSha256),'userReplies accepts only an original documentSha256');
  need(!seen.has(binding.documentSha256),'duplicate reply document binding');seen.add(binding.documentSha256);
  const envelope=readJsonUserReplyEnvelope({source,inputContext,documentSha256:binding.documentSha256});
  const scoped=contract?.requirementCoverage?.sourceBindings?.hostFrame;
  const hostFrame=scoped?.priorReplyDocumentSha256===binding.documentSha256?verifyHostFrameSource({source,inputContext,binding:scoped,contract,instance,occurrences}):null;
  const answers=projectedAnswers(envelope,{source,contract,instance,hostFrame}),spans=[...envelope.metadata,...answers];
  for(const [index,row] of occurrences.entries()){
   need(Number.isSafeInteger(row.start)&&Number.isSafeInteger(row.end)&&row.start>=0&&row.end>row.start&&source.slice(row.start,row.end)===row.sourceQuote,'reply ownership needs exact current source occurrences');
   if(row.start<envelope.start||row.end>envelope.end)continue;
   const matched=coveredOccurrence(row,spans,source);if(!matched)continue;
   const decisions=matched.filter(span=>span.role==='answer');result.indices.add(index);
   result.sourceProvenance.push({...row,classification:decisions.some(row=>row.disposition==='SUPERSEDED_FOR_TARGET_HOST')?'USER_REPLY_HISTORICAL_DECISION':decisions.length?'USER_REPLY_DECISION':'SOURCE_STRUCTURE',rule:'verified-json-user-reply/v1',
    sourceSha256:sha(source),manifestSha256:envelope.manifestSha256,documentSha256:envelope.document.documentSha256,inputId:envelope.document.inputId,
    toolCallId:envelope.envelope.toolCallId,jsonPointers:matched.map(span=>span.pointer),original:{start:row.start-envelope.start,end:row.end-envelope.start},
    decisions:decisions.map(({dimension,answer,value,actual,index,disposition,targetHost,currentAnswerSourceQuote})=>({questionIndex:index,dimension,answer,value,actual,...(disposition?{disposition,targetHost,currentAnswerSourceQuote}:{})})),
    boundary:'Fresh original JSON syntax and actual projection agreement only; no question/provenance exemption, speaker authentication, semantic approval or native acceptance.'});
  }
 }
 verifiedRequirementInput(inputContext,source);
 return result;
}

/** A fresh, unsigned convenience suggestion; production repeats the proof. */
export function suggestJsonUserReplies({source,inputContext,instance}={}){
 const {parsedInput}=verifiedRequirementInput(inputContext,source);
 const contract={terminal:instance?.terminal,usageIntent:instance?.usageIntent,pages:instance?.pages?.map(page=>({key:page.key,definition:page}))};
 const suggestions=parsedInput.documents.filter(document=>document.kind==='text').flatMap(document=>{
  try{const envelope=readJsonUserReplyEnvelope({source,inputContext,documentSha256:document.documentSha256});projectedAnswers(envelope,{source,contract,instance});return [{documentSha256:document.documentSha256}];}
  catch{return [];}
 });
 verifiedRequirementInput(inputContext,source);
 return suggestions;
}
