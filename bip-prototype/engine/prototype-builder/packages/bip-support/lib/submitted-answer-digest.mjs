import crypto from 'node:crypto';
import {verifiedRequirementInput} from './requirement-input.mjs';
import {readJsonUserReplyEnvelope} from './json-user-reply-source.mjs';
import {verifyJsonUserReplyOwnership} from './json-user-reply-ownership.mjs';
import {verifyHostFrameSource} from './host-frame-source.mjs';
import {verifyReferenceAnswerOwnership} from './reference-answer-ownership.mjs';
import {originalTextDocument,exactOriginalOccurrences,assertCurrentPageScope} from './original-text-source.mjs';
import {frozenArtifact} from './source-artifact-records.mjs';

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const need=(ok,message)=>{if(!ok)throw Error('SUBMITTED_DIGEST_NEEDS_REVIEW: '+message);};
const workflowClause='技能默认配置和旧冻结输入不变';
const boundaries=new WeakMap();

export function readSubmittedAnswerTranscript({source,inputContext,binding}){
 need(!(binding.transcriptDocumentSha256&&binding.transcriptArtifactSha256),'literal transcript must use one original source channel');
 if(binding.transcriptDocumentSha256)return originalTextDocument(inputContext,source,binding.transcriptDocumentSha256);
 need(binding.transcriptArtifactSha256,'literal transcript original is required');
 const artifact=frozenArtifact(inputContext,source,binding.transcriptArtifactSha256),text=artifact.text;
 let at=0;const lines=text.split('\n').map((raw,index)=>{const value=raw.endsWith('\r')?raw.slice(0,-1):raw,row={text:value,start:at,end:at+value.length,lineNumber:index+1};at+=raw.length+1;return row;});
 return {document:{documentSha256:artifact.sha256,kind:'text'},text,start:0,end:text.length,lines,artifact:{sha256:artifact.sha256,originalPath:artifact.originalPath},coordinateSpace:'frozen-artifact'};
}

/** A compact executor digest is related to retained originals, never promoted
 * to a new user message. Business body and ongoing workflow remain separate. */
export function verifyCompactSubmittedAnswerDigest({source,inputContext,binding,occurrences=[],contract,instance}={}){
 const result={indices:new Set(),sourceProvenance:[]};
 if(binding.digestDocumentSha256===undefined)return result;
 const proof=verifiedRequirementInput(inputContext,source);exactOriginalOccurrences(source,occurrences);
 const transcriptSha256=binding.transcriptDocumentSha256||binding.transcriptArtifactSha256;
 need(transcriptSha256&&binding.digestDocumentSha256!==transcriptSha256,'compact digest needs a distinct retained literal transcript');
 const envelope=readJsonUserReplyEnvelope({source,inputContext,documentSha256:binding.documentSha256});
 const transcript=readSubmittedAnswerTranscript({source,inputContext,binding}),digest=originalTextDocument(inputContext,source,binding.digestDocumentSha256);
 const call=envelope.envelope.toolCallId,common=transcript.lines.filter(row=>row.text.trim());
 need(common.filter(row=>row.text==='来源：本任务已提交的用户答复，工具调用 '+call+'。').length===1,'retained transcript must identify this exact submitted call');
 for(const question of envelope.envelope.questions){
  const rows=transcript.lines.filter(row=>row.text==='问题：'+question.question);need(rows.length===1,'retained original question is absent or duplicated');
  const answer=transcript.lines.slice(rows[0].lineNumber).find(row=>row.text.trim());need(answer?.text==='用户答复：'+question.answer,'retained original answer differs');
 }
 verifyJsonUserReplyOwnership({source,inputContext,bindings:[{documentSha256:binding.documentSha256}],occurrences,contract,instance});
 const hostBinding=contract?.requirementCoverage?.sourceBindings?.hostFrame;
 need(hostBinding?.priorReplyDocumentSha256===binding.documentSha256,'digest must use its independently bound current target-host update');
 const host=verifyHostFrameSource({source,inputContext,binding:hostBinding,occurrences,contract,instance});
 need(host.targetHost===hostBinding.targetHost&&host.superseded&&host.currentFrame==='none','compact update requires the verified current target-host none policy, without certifying runtime identity');
 const policies=contract.requirementCoverage.sourceBindings.referenceAnswers?.filter(row=>row.kind==='reference-policy');
 need(policies?.length===1,'digest reference answer needs one explicit current same-field policy');
 const reference=verifyReferenceAnswerOwnership({source,inputContext,bindings:policies,occurrences,contract,instance});
 const policyProof=reference.answerProofs[0],policyDocument=originalTextDocument(inputContext,source,policyProof.documentSha256);
 const policyAnswers=policyDocument.lines.filter(row=>row.text.startsWith('用户答复：'));need(policyAnswers.length===1,'original reference policy answer is ambiguous');
 const purpose=envelope.envelope.questions.find(row=>row.dimension==='purpose'),terminal=envelope.envelope.questions.find(row=>row.dimension==='terminal');
 const entities=Object.values(instance.businessObjects||{});need(entities.length===1&&typeof entities[0].name==='string','digest requires one actual business entity');
 const body=common[0]?.text;need(body&&body.includes(entities[0].name)&&!/^\s*[#>]/u.test(body),'retained business body is not an explicit current business paragraph');
 const expected=[body,
  '本文件由执行者整理。业务需求段保持原文；以下引用来自已提交的真实用户答复及最新消息。',
  '用途（'+call+'）：','用户答复：'+purpose.answer,
  '端别（同一次真实答复）：','用户答复：'+terminal.answer,
  '本轮 '+host.targetHost+' 外壳选择（最新消息，取代该端旧选择）：',
  '用户原文：'+host.targetHost.toLowerCase()+'产物不带外壳','用户补充：测试需求上调整一下',
  '执行条件：'+host.targetHost+' 本轮生成产物不带工作台外壳，frame=none。',
  '参照方式（'+policyProof.call+'）：',policyAnswers[0].text,
  '该文件只用于新的 '+host.targetHost+' 测试阶段；'+workflowClause+'。'];
 const lines=digest.lines.filter(row=>row.text.trim());
 need(lines.length===expected.length&&lines.every((row,index)=>row.text===expected[index]),'compact digest is not the exact same-call, current-host format or changes the original business paragraph');
 for(const line of lines)assertCurrentPageScope(digest,line.start,instance);
 const roles=['business-body','executor-origin-and-byte-equality','submitted-purpose-call','submitted-purpose-answer','same-call-terminal-label','submitted-terminal-answer','current-target-host-update','unverified-executor-quotation','unverified-executor-supplement','current-target-host-condition','submitted-reference-call','submitted-reference-answer','target-host-test-scope'];
 const workflowStart=lines.at(-1).start+lines.at(-1).text.indexOf(workflowClause),workflowEnd=workflowStart+workflowClause.length;
 for(const [index,row] of occurrences.entries()){
  const lineIndex=lines.findIndex(line=>row.start>=line.start&&row.end<=line.end);
  if(lineIndex<=0||row.start>=workflowStart&&row.end<=workflowEnd)continue;
  result.indices.add(index);
  result.sourceProvenance.push({...row,classification:'COMPACT_SUBMITTED_SOURCE_RELATION',rule:'verified-compact-submitted-digest/v1',sourceSha256:sha(source),manifestSha256:proof.manifestSha256,documentSha256:binding.digestDocumentSha256,
   originalTranscriptSha256:transcriptSha256,originalTranscriptKind:transcript.artifact?'frozen-artifact':'original-input',submittedReplySha256:binding.documentSha256,toolCallId:call,referenceCall:policyProof.call,targetHost:host.targetHost,role:roles[lineIndex],
   businessBody:'BYTE_EQUAL_TO_RETAINED_ORIGINAL_AND_REMAINS_REQUIRED',userQuotationAuthentication:'UNVERIFIED',sourceAuthentication:'UNVERIFIED',runtimeHostIdentity:'NOT_ASSERTED',nativeAcceptance:'NOT_ASSERTED',semanticApproval:'NOT_ASSERTED',scope:'Exact source relation only; no new user choice, body-rule exemption or historical preservation verdict.'});
 }
 verifiedRequirementInput(inputContext,source);
 const record={sourceSha256:sha(source),manifestSha256:proof.manifestSha256,instanceSha256:sha(JSON.stringify(instance)),documentSha256:binding.digestDocumentSha256,start:workflowStart,end:workflowEnd,sourceQuote:workflowClause};
 const previous=boundaries.get(inputContext)||[];boundaries.set(inputContext,[...previous.filter(row=>row.documentSha256!==record.documentSha256),record]);
 return result;
}

/** Only the exact ongoing workflow clause of a freshly reverified digest may
 * cross its own compact labels. No caller-created flag or general prose can. */
export function verifiedCompactDigestWorkflowLine({source,inputContext,instance,documentSha256,start,end,sourceQuote}={}){
 const records=boundaries.get(inputContext);if(!records)return false;
 const proof=verifiedRequirementInput(inputContext,source),sourceSha256=sha(source),instanceSha256=sha(JSON.stringify(instance));
 return records.some(row=>row.sourceSha256===sourceSha256&&row.manifestSha256===proof.manifestSha256&&row.instanceSha256===instanceSha256&&row.documentSha256===documentSha256&&row.start===start&&row.end===end&&row.sourceQuote===sourceQuote&&source.slice(start,end)===sourceQuote);
}
