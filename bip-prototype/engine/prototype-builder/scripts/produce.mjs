#!/usr/bin/env node
import {parseTimingOptions,timingForCommand,runProgressChild,timingPhase,timingEvent,readTimeline} from '../packages/bip-support/lib/delivery-timing.mjs';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import {PRODUCT_STATE_DIR} from '../packages/core/src/product-identity.mjs';
import {isCombinedPlan,produceDeliveryBatch} from '../packages/bip-support/lib/delivery-batch.mjs';
import {resolveRequirementPath} from '../packages/bip-support/scripts/requirement-plan.mjs';
import {readBusinessObjectRequirementsDelivery} from '../packages/bip-support/lib/mdf-business-object-document.mjs';
import {validateUsageIntent} from '../packages/bip-support/lib/usage-intent.mjs';
import {assertSupportedLayout,isLayoutSupportError} from '../packages/bip-support/lib/layout-support-policy.mjs';
async function batchDocumentSummary(children){
 if(!children.length)throw Error('MDF: successful batch has no child deliveries');
 const deliveries=[];
 for(const row of children)deliveries.push({artifact:row.kind,...await readBusinessObjectRequirementsDelivery({deliveryDir:row.output,manifestSha256:row.summary?.businessObjectRequirements?.manifest?.sha256})});
 const status=deliveries.some(row=>row.status==='UNDECLARED')?'UNDECLARED':deliveries.some(row=>row.status==='NEEDS_REVIEW')?'NEEDS_REVIEW':deliveries.some(row=>row.status==='READY')?'READY':'NOT_APPLICABLE';
 const files=deliveries.flatMap(row=>row.files.map(file=>({artifact:row.artifact,...file})));
 return {version:1,status,files,objects:deliveries.flatMap(row=>row.objects.map(object=>({artifact:row.artifact,...object}))),deliveries,separateFilesRequired:files.length?true:status==='UNDECLARED'?null:false};
}
const timingParsed=parseTimingOptions(process.argv.slice(2)),argv=timingParsed.args, core=fileURLToPath(new URL('../packages/bip-support/scripts/produce.mjs',import.meta.url));
const projectPosition=argv.indexOf('--project'),planPosition=argv.indexOf('--plan');
const planFile=!argv.includes('--help')&&planPosition>=0&&argv[planPosition+1]&&!argv[planPosition+1].startsWith('--')?path.resolve(argv[planPosition+1]):null;
const plan=planFile?JSON.parse(fs.readFileSync(planFile,'utf8')):null;
const requirementFile=plan?await resolveRequirementPath(planFile,plan.requirement):null;
const timing=!argv.includes('--help')&&projectPosition>=0&&argv[projectPosition+1]?timingForCommand({options:timingParsed.options,project:path.resolve(argv[projectPosition+1]),inputFile:requirementFile,kind:'prepared-plan'}):null;
// Public PC production must assess the real current requirement before either dispatch path.
// Legacy compatibility remains in the internal core; this entry cannot silently infer a purpose.
let usageError=null;
if(plan?.terminal==='pc')try{const source=fs.readFileSync(requirementFile,'utf8');assertSupportedLayout({source,plan,stage:'produce'});validateUsageIntent(plan.usageIntent,{source,required:true});}catch(error){usageError=error;}
const childEnvironment=timing?{...process.env,PROTOTYPE_DELIVERY_TIMING:timing.file}:process.env;
const recordGeneration=result=>{if(timing)timingEvent(timing.file,result.status===0?'generation-finished':'failure',{exitCode:result.status,signal:result.signal||null});};
if(argv.includes('--help'))console.log('--plan <file> --project <project directory> --out <delivery directory> [--brief] [--partial-preview]');
else if(isLayoutSupportError(usageError)){
 if(timing)timingPhase(timing.file,'awaiting-layout-switch');
 console.log(JSON.stringify({...usageError.layoutSupport,command:'produce',...(timing?{timing:{file:timing.file,...readTimeline(timing.file)}}:{})},null,2));process.exitCode=2;
}
else if(usageError){
 const waiting=['USAGE_ASSESSMENT_REQUIRED','USAGE_CLARIFICATION_REQUIRED'].includes(usageError.code);
 if(waiting){
  if(timing)timingPhase(timing.file,usageError.code==='USAGE_ASSESSMENT_REQUIRED'?'awaiting-usage-assessment':'awaiting-usage-clarification');
  console.log(JSON.stringify({schemaVersion:'prototype-builder.usage-intake/v1',command:'produce',status:usageError.code,productionApproved:false,
   question:usageError.code==='USAGE_CLARIFICATION_REQUIRED'?(usageError.question||'这次产物用于客户演示／需求调研，还是交给开发继续接入和维护代码？'):null,
   ...(usageError.clarificationKind?{clarificationKind:usageError.clarificationKind}:{}),
        ...(usageError.options?{selectionMode:usageError.selectionMode,options:usageError.options}:{}),
   nextAction:usageError.clarificationKind==='shell-choice-required'?'Ask only the unresolved shell-choice question. Reuse an existing explicit user choice when its actual context is preserved; otherwise preserve the real answer with prepare --attachment and resume on the same request timeline. Never infer shell removal from page-only scope, simplicity or delivery purpose.':usageError.options?'Present each canonical label and description together verbatim as one single-choice question. Do not append, swap, merge, or select options. The third option offers two independent deliveries, not a resolved both scenario. Preserve the real answer as an additional input and retain the same request timeline.':usageError.code==='USAGE_ASSESSMENT_REQUIRED'?'Read the complete request and known task context. Record usageIntent.assessment with independent purpose, frame and deliveryFormat evidence, then retry. Do not infer purpose from presentation; ask only when actual ambiguity or conflict remains.':'Ask the scenario question once. Preserve the real answer with prepare --attachment, retain the same request timeline, and resume after the purpose is resolved.',
   ...(timing?{timing:{file:timing.file,...readTimeline(timing.file)}}:{}),exitCode:2},null,2));process.exitCode=2;
 }else{
  if(timing)timingEvent(timing.file,'failure',{source:'usage-intent',message:usageError.message});
  console.error('produce: '+usageError.message);
  console.log(JSON.stringify({status:'FAIL',errorCode:usageError.code||null,error:usageError.message,productionApproved:false,
   ...(timing?{timing:{file:timing.file,...readTimeline(timing.file)}}:{}),exitCode:1}));process.exitCode=1;
 }
}
else if(plan&&projectPosition>=0&&argv[projectPosition+1]&&argv.includes('--out')&&argv[argv.indexOf('--out')+1]&&isCombinedPlan(plan)){
 const batch=await produceDeliveryBatch({planFile:path.resolve(argv[argv.indexOf('--plan')+1]),project:path.resolve(argv[argv.indexOf('--project')+1]),out:path.resolve(argv[argv.indexOf('--out')+1]),args:argv,timingFile:timing?.file});
 let exitCode=batch.exitCode,businessObjectRequirements=null,documentSummaryError=null;
 if(exitCode===0)try{businessObjectRequirements=await batchDocumentSummary(batch.receipt.children);}
 catch(error){exitCode=1;documentSummaryError=error.message;console.error(error.message);}
 recordGeneration({status:exitCode});console.log(JSON.stringify({status:documentSummaryError?'FAIL':batch.receipt.status,receiptStatus:batch.receipt.status,usageIntent:batch.receipt.usageIntent||null,usageIntentStatus:batch.receipt.usageIntent?'RESOLVED':'LEGACY_UNASSESSED',evidenceFile:batch.receiptFile,output:batch.receipt.output,artifacts:batch.receipt.children.map(row=>row.export),businessObjectRequirements,...(documentSummaryError?{documentSummaryError}:{}),timing:timing?{file:timing.file,...readTimeline(timing.file)}:null,exitCode}));process.exitCode=exitCode;
}
else if(!argv.includes('--brief')){const r=await runProgressChild(process.execPath,[core,...argv],{capture:false,file:timing?.file,env:childEnvironment});recordGeneration(r);if(r.error)throw r.error;process.exitCode=r.status??1;}
else{
 const count=argv.filter(x=>x==='--brief').length;
 if(count!==1){console.error('--brief 只能指定一次');console.log(JSON.stringify({status:'FAIL',receiptStatus:null,runId:null,evidenceFile:null,output:null,exitCode:2,stdoutLog:null,stderrLog:null,note:'没有可核验的本次回执；请查看错误输出，不能当作生成成功'}));process.exitCode=2;}
 else{
  const args=argv.filter(x=>x!=='--brief'),index=args.indexOf('--project'),project=index>=0&&args[index+1]?path.resolve(args[index+1]):null;
  const r=await runProgressChild(process.execPath,[core,...args],{file:timing?.file,maxBuffer:64*1024*1024,env:{...childEnvironment,PROTOTYPE_BUILDER_BRIEF:'1'}});recordGeneration(r);
  const stdout=r.stdout||'',stderr=r.stderr||'',reusedMarker=/^\[BIP-PRODUCE-REUSED\] (\{[^\n]+\})$/m.exec(stderr),marker=reusedMarker||/^\[BIP-PRODUCE-RUN\] (\{[^\n]+\})$/m.exec(stderr);let run=null,reuse=null;
  try{const x=marker&&JSON.parse(marker[1]);if(project&&/^run-[0-9TZ-]+-[0-9a-f]{6}$/.test(x?.runId)&&x.work===path.join(project,PRODUCT_STATE_DIR,x.runId)&&fs.statSync(x.work).isDirectory())run=x;}catch{}
  if(run&&reusedMarker){const x=JSON.parse(reusedMarker[1]);reuse={status:'REUSED',sourceRunId:run.runId,sourceReceiptSha256:x.sourceReceiptSha256,scope:x.scope};}
  const cleanStderr=stderr.replace(/^\[BIP-PRODUCE-(?:RUN|REUSED)\] \{[^\n]+\}\n?/m,'');
  let evidenceFile=null, evidence=null, stdoutLog=null, stderrLog=null, uncoveredDiagnosticFile=null;
  if(run){
   for(const name of ['receipt.json','failure.json']){const f=path.join(run.work,name);try{const data=JSON.parse(fs.readFileSync(f,'utf8'));if(data.runId===run.runId || name==='failure.json' && data.status==='FAIL' && !data.runId){evidenceFile=f;evidence=data;break;}}catch{}}
   if(!args.includes('--no-retain')){const f=path.join(run.work,'uncovered-requirements.json');try{const stat=fs.lstatSync(f),data=JSON.parse(fs.readFileSync(f,'utf8'));if(stat.isFile()&&!stat.isSymbolicLink()&&data.runId===run.runId&&Array.isArray(data.sentences)&&data.count===data.sentences.length)uncoveredDiagnosticFile=f;}catch{}}
   if(reuse){for(const [name,set] of [['brief-stdout.log',v=>stdoutLog=v],['brief-stderr.log',v=>stderrLog=v]]){const f=path.join(run.work,name);try{if(fs.statSync(f).isFile())set(f);}catch{}}}
   else if(!args.includes('--no-retain'))try{stdoutLog=path.join(run.work,'brief-stdout.log');stderrLog=path.join(run.work,'brief-stderr.log');fs.writeFileSync(stdoutLog,stdout,{flag:'wx',mode:0o600});fs.writeFileSync(stderrLog,cleanStderr,{flag:'wx',mode:0o600});}catch{stdoutLog=null;stderrLog=null;process.stderr.write('生成日志无法留存；本次原始输出如下：\n'+stdout);}
  }
  if(cleanStderr)process.stderr.write(cleanStderr);
  if(r.error)console.error('生成进程未正常完成：'+r.error.message);
  const previewReady=r.status===0 && evidence?.status==='INCOMPLETE' && args.includes('--partial-preview') && evidence.incompleteReasons?.some(x=>x.code==='PARTIAL_PROTOTYPE_PREVIEW') && !!evidence.output;
  let exitCode=(r.status===0 && (evidence?.status==='PASS'||previewReady))?0:(r.status||1);
  let businessObjectRequirements=null,documentSummaryError=null;
  if(exitCode===0)try{businessObjectRequirements=await readBusinessObjectRequirementsDelivery({deliveryDir:evidence.output,manifestSha256:evidence.manifestSha256});}
  catch(error){exitCode=1;documentSummaryError=error.message;console.error(error.message);if(timing)timingEvent(timing.file,'failure',{source:'business-object-documents',message:error.message});}
  let offerRequiredSupplement=false;try{const plan=run&&JSON.parse(fs.readFileSync(path.join(run.work,'plan.json'),'utf8'));offerRequiredSupplement=evidence?.status==='INCOMPLETE'&&evidence?.materialization?.requiredRuleAudit?.status!=='NEEDS_REVIEW'&&evidence?.warnings?.some(w=>w.code==='REQUIRED_FIELD_BROWSER_NOT_VERIFIED')&&Array.isArray(plan?.requiredRuleProbes)&&plan.requiredRuleProbes.length>0&&!!evidence.output&&!!evidenceFile;}catch{}
  console.log(JSON.stringify({...(timing?{timing:{file:timing.file,...readTimeline(timing.file)}}:{}),...(reuse?{reuse}:{}),...(evidence?.stageReuse?{stageReuse:evidence.stageReuse}:{}),status:documentSummaryError?'FAIL':previewReady?'PREVIEW_READY':exitCode===0?'PASS':evidence?.status==='INCOMPLETE'?'INCOMPLETE':'FAIL',receiptStatus:evidence?.status||null,usageIntent:evidence?.usageIntent||null,usageIntentStatus:evidence?.usageIntentStatus||null,deliveryExport:evidence?.deliveryExport||null,...(previewReady?{partialPreview:evidence.partialPreview}:{}),executionBlockers:Array.isArray(evidence?.executionBlockers)?evidence.executionBlockers:[],browserAcceptance:evidence?.browserAcceptance||null,incompleteReasons:Array.isArray(evidence?.incompleteReasons)?evidence.incompleteReasons:[],requiredRuleAudit:evidence?.materialization?.requiredRuleAudit||null,returnScopeAudit:evidence?.returnScopeAudit||null,...(offerRequiredSupplement?{requiredEvidenceOption:{script:'scripts/verify-required.mjs',delivery:evidence.output,receipt:evidenceFile,out:'<交付目录及原运行目录之外的新文件>',note:'可补测具名字段；原回执与整体完成度不变'}}:{}),statusScope:typeof evidence?.statusScope==='string'?evidence.statusScope:null,requirementAttestation:evidence?.requirementAttestation?.delivered?{delivered:evidence.requirementAttestation.delivered,...(evidence.requirementAttestation.scope?{scope:evidence.requirementAttestation.scope,artifact:evidence.requirementAttestation.artifact}:{})}:null,...(evidence?.deliveryReviewScope?{deliveryReviewScope:{artifactScope:evidence.deliveryReviewScope.artifactScope,attestationScope:evidence.deliveryReviewScope.attestationScope,parentPlanSha256:evidence.deliveryReviewScope.parentPlanSha256,requirementSha256:evidence.deliveryReviewScope.requirementSha256,scopeSha256:evidence.deliveryReviewScope.scopeSha256,requiredCount:evidence.deliveryReviewScope.required.length,externalCount:evidence.deliveryReviewScope.externalResponsibilities.length,externalCountedAsDelivered:false,batchCompletion:'NOT_ASSESSED'}}:{}),runId:run?.runId||null,evidenceFile,...(exitCode!==0&&typeof evidence?.message==='string'?{failureMessage:evidence.message}:{}),output:evidence?.output||null,businessObjectRequirements,...(documentSummaryError?{documentSummaryError}:{}),exitCode,stdoutLog,stderrLog,uncoveredDiagnosticFile,logRetention:args.includes('--no-retain')?'not-retained':'retained-when-available',...(!evidenceFile?{note:'没有可核验的本次回执；请查看错误输出，不能当作生成成功'}:{})}));
  process.exitCode=exitCode;
 }
}
