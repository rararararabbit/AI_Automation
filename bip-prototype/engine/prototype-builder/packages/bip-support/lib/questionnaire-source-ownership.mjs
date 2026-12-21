import crypto from 'node:crypto';
import {verifyCompactSubmittedAnswerDigest,readSubmittedAnswerTranscript} from './submitted-answer-digest.mjs';
import {verifiedRequirementInput} from './requirement-input.mjs';
import {readJsonUserReplyEnvelope,parseOriginalJsonProperties} from './json-user-reply-source.mjs';
import {verifyJsonUserReplyOwnership} from './json-user-reply-ownership.mjs';
import {originalTextNeed as need,originalTextDocument,exactOriginalOccurrences,occurrenceSpans,assertCurrentPageScope} from './original-text-source.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const rx=value=>value.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
function pureQuestion(dimension,text,entity){
 const subject='本次[“「『【"]?'+rx(entity)+'[”」』】"]?';
 if(dimension==='purpose')return new RegExp('^'+subject+'测试产物用于什么[？?](?:现行用途门禁要求真实答复[，,](?:四个宿主|所有宿主)共用这一次选择[。.]?)?$','u').test(text);
 if(dimension==='frame')return new RegExp('^'+subject+'页面是否保留工作台外壳[？?](?:现行外壳门禁不允许执行者代选[。.]?)?$','u').test(text);
 const match=/^(四宿主|宿主)已确定为 ([^；;\n]+)[；;]它们各自生成的页面端别选哪个[？?]$/u.exec(text);
 if(!match)return false;
 const hosts=match[2].split('、');
 return hosts.length>0&&(match[1]!=='四宿主'||hosts.length===4)&&new Set(hosts).size===hosts.length&&hosts.every(host=>/^(?:[A-Za-z][A-Za-z0-9_-]*|[\p{Script=Han}]{2,12})$/u.test(host));
}
function transcriptProof(document,envelope,instance){
 const call=envelope.envelope.toolCallId;
 const metadata=document.lines.filter(row=>new RegExp('^来源[：:]本任务已提交的用户答复[，,]工具调用 '+rx(call)+'[。.]?$','u').test(row.text));
 need(metadata.length===1,'transcript must identify the same submitted questionnaire call exactly once');
 const pairs=envelope.envelope.questions.map((question,index)=>{
  const lines=document.lines.filter(row=>row.text==='问题：'+question.question);
  need(lines.length===1,'transcript must preserve exactly one matching original question for each dimension');
  const line=lines[0],answer=document.lines.slice(line.lineNumber).find(row=>row.text.trim());
  need(answer?.text==='用户答复：'+question.answer,'question and immediately following submitted answer differ from the original JSON');
  need(line.start>metadata[0].end,'submitted call declaration must precede its questions');
  assertCurrentPageScope(document,line.start,instance);assertCurrentPageScope(document,answer.start,instance);
  return {index,dimension:question.dimension,question:line,answer};
 });
 const narration=document.lines.filter(row=>row.text==='本文件由执行者整理；以下问句与答句按该已提交记录逐字保存，标题和来源说明不是用户发言。');
 for(const line of [...metadata,...narration])assertCurrentPageScope(document,line.start,instance);
 return {metadata,pairs,narration};
}
function pureProvenance(text){
 return /^主线程在本任务中逐字传递的实际已提交用户答复[；;]不是未提交问卷、预选项或执行者代选[。.]文件与哈希用于绑定材料[，,]不独立认证用户身份[。.]?$/u.test(text);
}

/** A submitted answer proves its actual selection; only a completely pure
 * usage question or exact same-call transcript is structural provenance.
 * Embedded field rules retain their own coverage and no speaker is authenticated. */
export function verifyQuestionnaireSourceOwnership({source,inputContext,bindings,occurrences=[],contract,instance}={}){
 const result={indices:new Set(),sourceProvenance:[]};if(bindings===undefined)return result;
 need(Array.isArray(bindings)&&bindings.length>0,'questionnaires must contain explicit original-document bindings');
 const proof=verifiedRequirementInput(inputContext,source);exactOriginalOccurrences(source,occurrences);
 const entities=Object.values(instance?.businessObjects||{});need(entities.length===1&&typeof entities[0].name==='string'&&entities[0].name.trim(),'usage question requires one actual business entity');
 const seen=new Set();
 for(const binding of bindings){
  need(binding&&typeof binding==='object'&&!Array.isArray(binding)&&Object.keys(binding).every(key=>['documentSha256','transcriptDocumentSha256','transcriptArtifactSha256','digestDocumentSha256'].includes(key))&&/^[a-f0-9]{64}$/u.test(binding.documentSha256||'')&&(!Object.hasOwn(binding,'transcriptDocumentSha256')||/^[a-f0-9]{64}$/u.test(binding.transcriptDocumentSha256||'')),'questionnaire binding accepts only original document and optional transcript/digest SHA');
  need(!seen.has(binding.documentSha256),'duplicate questionnaire binding');seen.add(binding.documentSha256);
  need(!Object.hasOwn(binding,'digestDocumentSha256')||/^[a-f0-9]{64}$/u.test(binding.digestDocumentSha256||''),'digest binding needs a complete original SHA');
  need(!Object.hasOwn(binding,'transcriptArtifactSha256')||/^[a-f0-9]{64}$/u.test(binding.transcriptArtifactSha256||''),'transcript artifact needs a complete registered SHA');
  need(!(binding.transcriptArtifactSha256&&binding.transcriptDocumentSha256),'literal transcript source channels are mutually exclusive');
  const envelope=readJsonUserReplyEnvelope({source,inputContext,documentSha256:binding.documentSha256});
  const replyProof=verifyJsonUserReplyOwnership({source,inputContext,bindings:[{documentSha256:binding.documentSha256}],occurrences,contract,instance});
  const historical=new Set(replyProof.sourceProvenance.filter(row=>row.classification==='USER_REPLY_HISTORICAL_DECISION').flatMap(row=>row.decisions.map(decision=>decision.dimension)));
  const spans=envelope.answers.filter(row=>pureQuestion(row.dimension,envelope.envelope.questions[row.index].question,entities[0].name)).map(row=>({...row.question,dimension:row.dimension,index:row.index,documentSha256:binding.documentSha256,role:'pure-usage-question'}));
  const transcript=(binding.transcriptDocumentSha256||binding.transcriptArtifactSha256)?readSubmittedAnswerTranscript({source,inputContext,binding}):null;
  const relation=transcript?transcriptProof(transcript,envelope,instance):null;
  if(relation){
   if(!transcript.artifact){
   spans.push(...relation.metadata.map(row=>({...row,documentSha256:binding.transcriptDocumentSha256,role:'same-call-declaration'})));
   spans.push(...relation.narration.map(row=>({...row,documentSha256:binding.transcriptDocumentSha256,role:'literal-transcript-boundary'})));
   for(const pair of relation.pairs)if(pureQuestion(pair.dimension,envelope.envelope.questions[pair.index].question,entities[0].name))spans.push({...pair.question,index:pair.index,dimension:pair.dimension,documentSha256:binding.transcriptDocumentSha256,role:'pure-usage-question'});
   }
   const annotation=envelope.envelope.provenanceNote;
   if(typeof annotation==='string'&&pureProvenance(annotation)){
    const property=parseOriginalJsonProperties(envelope.document.normalizedText).properties.find(row=>row.path.length===1&&row.path[0]==='provenanceNote');
    need(property,'original provenance property is unavailable');
    spans.push({...property,start:envelope.start+property.start,end:envelope.start+property.end,documentSha256:binding.documentSha256,role:'submitted-record-boundary'});
   }
  }
  const digest=verifyCompactSubmittedAnswerDigest({source,inputContext,binding,occurrences,contract,instance});
  for(const index of digest.indices)result.indices.add(index);
  result.sourceProvenance.push(...digest.sourceProvenance);
  for(const [index,row] of occurrences.entries()){
   const matched=occurrenceSpans(row,spans,source);if(!matched)continue;
   result.indices.add(index);
   result.sourceProvenance.push({...row,classification:'QUESTIONNAIRE_SOURCE_RELATION',rule:'same-call-submitted-questionnaire/v1',sourceSha256:sha(source),manifestSha256:proof.manifestSha256,
    documentSha256:matched[0].documentSha256,toolCallId:envelope.envelope.toolCallId,roles:[...new Set(matched.map(span=>span.role))],
    decisions:matched.filter(span=>span.dimension).map(span=>({dimension:span.dimension,questionIndex:span.index,answer:envelope.envelope.questions[span.index].answer,...(historical.has(span.dimension)?{state:'HISTORICAL_FOR_TARGET_HOST',targetHost:contract.requirementCoverage.sourceBindings.hostFrame.targetHost}:{})})),
    ...(relation?{transcript:{...(transcript.artifact?{artifactSha256:binding.transcriptArtifactSha256,coordinateSpace:'frozen-artifact'}:{documentSha256:binding.transcriptDocumentSha256,coordinateSpace:'normalized-source'}),pairs:relation.pairs.map(pair=>({dimension:pair.dimension,questionStart:pair.question.start,answerStart:pair.answer.start}))}}:{}),
    sourceAuthentication:'UNVERIFIED',semanticApproval:'NOT_ASSERTED',nativeAcceptance:'NOT_ASSERTED',scope:'Exact submitted question/answer relation and actual usage projection; business clauses remain required.'});
  }
 }
 verifiedRequirementInput(inputContext,source);return result;
}
