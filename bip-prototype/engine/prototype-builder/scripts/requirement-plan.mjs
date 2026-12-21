#!/usr/bin/env node
import {boundPlanSourceRecovery} from '../packages/bip-support/lib/planning-recovery.mjs';
import {spawnSync} from 'node:child_process';
import {parseTimingOptions,timingForCommand,runProgressChild,timingPhase,timingEvent,readTimeline,digest,withTimingProgress,timingSummary} from '../packages/bip-support/lib/delivery-timing.mjs';
import {prepareRequirementInput,needsRequirementParsing,loadParsedRequirementInput,stageParsedRequirementInput} from '../packages/bip-support/lib/requirement-input.mjs';
import {validateUsageIntent} from '../packages/bip-support/lib/usage-intent.mjs';
import {assertSupportedLayout,isLayoutSupportError} from '../packages/bip-support/lib/layout-support-policy.mjs';
import {operationScopeQuestion} from '../packages/bip-support/lib/operation-scope-question.mjs';
import {describeDeliveryChecks} from '../packages/bip-support/lib/delivery-check-scope.mjs';
import {buildReviewContinuation} from '../packages/bip-support/lib/review-continuation.mjs';
import {prepareReceiptPath,savePrepareReceipt,saveRefreshReceipt,readSavedReceipt,outputSavedReceipt} from '../packages/bip-support/lib/prepare-receipt.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const tool=fileURLToPath(new URL('../packages/bip-support/scripts/requirement-plan.mjs',import.meta.url));
const timingParsed=parseTimingOptions(process.argv.slice(2)),args=timingParsed.args;
const primaryIndex=args.indexOf('--requirement'),attachmentMode=args.includes('--attachment')||args.includes('--evidence-file')||args.includes('--input-policy')||args.includes('--previous-input');
const documentRecommend=args[0]==='recommend'&&(attachmentMode||args.includes('--draft-output')||args.includes('--usage-intent')||needsRequirementParsing([args[primaryIndex+1]]));
const canonical=value=>{let current=path.resolve(value),suffix=[];while(!fs.existsSync(current)){const parent=path.dirname(current);if(parent===current)break;suffix.unshift(path.basename(current));current=parent;}return path.join(fs.realpathSync(current),...suffix);};
const sameFile=(a,b)=>{try{const x=fs.statSync(a),y=fs.statSync(b);return x.dev===y.dev&&x.ino===y.ino;}catch{return false;}};
const writeJson=(file,value,exclusive=false)=>{fs.mkdirSync(path.dirname(path.resolve(file)),{recursive:true});fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',exclusive?{flag:'wx'}:undefined);};
const artifact=file=>{const target=path.resolve(file),bytes=fs.readFileSync(target);return {path:target,sha256:digest(bytes),bytes:bytes.length};};
function emitPlanningRecovery(error){
 const at=args.indexOf('--plan'),repair=error.planningRecovery||boundPlanSourceRecovery(error,{planFile:at>=0?args[at+1]:null,args});
 if(repair)console.log(JSON.stringify({...repair,retryCommand:repair.retryArguments?[process.execPath,fileURLToPath(import.meta.url),...repair.retryArguments]:null},null,2));
}
async function createReviewGuide(planFile,outputFile){
  const target=path.resolve(planFile),output=path.resolve(outputFile);
  const planBytes=fs.readFileSync(target),plan=JSON.parse(planBytes);
  const {resolveRequirementPath}=await import('../packages/bip-support/scripts/requirement-plan.mjs');
  const requirementFile=await resolveRequirementPath(target,plan.requirement);
  const cleanedFile=plan.cleanedRequirement?await resolveRequirementPath(target,plan.cleanedRequirement,'plan.cleanedRequirement'):requirementFile;
  if([target,requirementFile,cleanedFile].some(input=>canonical(output)===canonical(input)||sameFile(output,input)))throw Error('Review guide output cannot overwrite a plan or source input');
  if(fs.existsSync(output))throw Error('Review guide output must be a new file');
  const source=fs.readFileSync(requirementFile,'utf8'),cleaned=fs.readFileSync(cleanedFile,'utf8');
  assertSupportedLayout({source,plan,stage:'review-guide'});
  const {buildReviewGuide}=await import('../packages/bip-support/lib/review-guide.mjs');
  const guide=await buildReviewGuide({plan,source,cleaned,planFile:target,planBytes,requirementFile});
  if(digest(fs.readFileSync(target))!==digest(planBytes)||fs.readFileSync(requirementFile,'utf8')!==source||fs.readFileSync(cleanedFile,'utf8')!==cleaned)throw Error('Review guide input changed during inspection');
  writeJson(output,guide,true);
  return {...artifact(output),status:guide.status,requiresAgentReview:true};
}
const startPlanningTiming=options=>{
  if(options.options['timing-file']){
    const value=readTimeline(path.resolve(options.options['timing-file']));
    if(value.T2||value.status==='VERIFIED_COMPLETE')throw Error('Cannot modify a completed timing request');
  }
  const timing=timingForCommand(options);
  if(timing.value.status==='FAILED')timingEvent(timing.file,'retry',{automatic:true,source:'requirement-plan',previousAttempt:timing.value.attempt||1,reason:'A new planning invocation started after the previous failure.'});
  return timing;
};
if(args.includes('--help')){
  console.log('catalog | recommend --requirement <text|html|docx|xlsx> --terminal pc|mobile [--memory <project> (required for Office)] [--output <file>] | prepare --requirement <text|html|docx|xlsx> --terminal pc|mobile --memory <project> [--usage-intent <agent-assessed intent.json> (required for new PC planning)] [--attachment <file> ...] [--evidence-file <explicit local path cited with SHA256 in the original source> ...] [--input-policy <json>] [--previous-input <parsed.json>] [--catalog-output <file>] [--recommend-output <file>] [--draft-output <new plan.json> (PC creates review entry, packet and decisions. Mobile workbench creates guide and, with an explicit generate choice, a flow draft)] [--review-guide-output <new guide.json> (requires --draft-output)] [--review-packet-output <new packet.json> (explicit form requires draft, guide, catalog and recommend outputs)] [--brief (with a draft, companion files are automatic; otherwise requires --catalog-output and --recommend-output)] [--receipt-output <new complete receipt.json> (saved before stdout; default beside draft/recommendation or under project)] | read-review-entry --entry <review entry.json> [--offset <UTF-8 byte offset>] [--sha256 <complete entry SHA256>] | read-receipt --file <saved prepare or refresh receipt.json> | refresh-review --packet <current packet.json> --plan <independent revised draft.json> --out <new review directory> | apply-review --packet <packet.json> --decisions <decisions.json> [--answers <authored answers.json>] --out <new reviewed-plan.json> | review-guide --plan <file> --output <new guide.json> | materialize --plan <file> --out <new directory>');
  console.log('Original input: begin and prepare use the same original text (.md/.txt) or Office (.docx/.xlsx) path. prepare parses Office automatically for PC and preserves source hashes, tables/cells and original quotes; do not replace --requirement with normalized output.');
  console.log('Continuation: complete prepare and refresh-review receipts are saved before stdout; refresh-review saves <out>/refresh-receipt.json, including blocked continuation. If output is truncated, use receipt.readCommand (read-receipt --file); follow continuation.reading.nextReadCommand and each response.nextReadCommand until all hash-bound entry fragments are read, then author actual answers, then run continuation.nextCommand / review.nextCommand. Do not rerun prepare or refresh-review to recover output; use the current receipt, not an earlier prepare receipt after a refresh.');
}else if(args[0]==='read-review-entry'){
  try{
    if(Object.keys(timingParsed.options).length)throw Error('read-review-entry is read-only and does not accept timing options; retain the existing timeline');
    const options={};
    for(let i=1;i<args.length;i+=2){const key=args[i],value=args[i+1];if(!['--entry','--offset','--sha256'].includes(key)||!value||value.startsWith('--')||Object.hasOwn(options,key))throw Error('Use read-review-entry --entry <review entry.json> [--offset <UTF-8 byte offset>] [--sha256 <complete entry SHA256>]');options[key]=value;}
    if(!options['--entry'])throw Error('Use read-review-entry --entry <review entry.json> [--offset <UTF-8 byte offset>] [--sha256 <complete entry SHA256>]');
    const {readReviewEntryFragment}=await import('../packages/bip-support/lib/review-entry-read.mjs');
    const response=readReviewEntryFragment({entryFile:options['--entry'],offset:options['--offset']??0,sha256:options['--sha256'],node:process.execPath,cli:fileURLToPath(import.meta.url)});
    process.stdout.write(response.text);
  }catch(error){console.error('read-review-entry: '+error.message);process.exitCode=1;}
}else if(args[0]==='read-receipt'){
  try{
    if(Object.keys(timingParsed.options).length)throw Error('read-receipt is read-only recovery and does not accept timing options; retain the existing timeline');
    if(args.length!==3||args[1]!=='--file'||!args[2]||args[2].startsWith('--'))throw Error('Use read-receipt --file <saved prepare or refresh receipt.json>');
    outputSavedReceipt(readSavedReceipt(args[2]));
  }catch(error){console.error('read-receipt: '+error.message);process.exitCode=1;}
}else if(args[0]==='refresh-review'){
  try{
    if(Object.keys(timingParsed.options).length)throw Error('refresh-review refreshes unsigned planning materials and does not accept timing options; retain the existing timeline');
    const options={};
    for(let i=1;i<args.length;i+=2){const key=args[i],value=args[i+1];if(!['--packet','--plan','--out'].includes(key)||!value||value.startsWith('--')||Object.hasOwn(options,key))throw Error('Use refresh-review --packet <current packet.json> --plan <independent revised draft.json> --out <new review directory>');options[key]=value;}
    if(['--packet','--plan','--out'].some(key=>!options[key]))throw Error('Use refresh-review --packet <current packet.json> --plan <independent revised draft.json> --out <new review directory>');
    const {refreshReviewMaterials}=await import('../packages/bip-support/lib/review-refresh.mjs');
    const result=await refreshReviewMaterials({packetFile:options['--packet'],planFile:options['--plan'],outDir:options['--out']});
    const receiptFile=path.join(result.output,'refresh-receipt.json');
    let receipt;
    try{receipt=saveRefreshReceipt({file:receiptFile,value:result,node:process.execPath,cli:fileURLToPath(import.meta.url)});}
    catch(error){throw Error('Review materials were created in '+result.output+' but the complete refresh receipt could not be saved: '+error.message+'. Preserve the materials; do not rerun refresh-review.');}
    outputSavedReceipt(receipt);
  }catch(error){console.error('refresh-review: '+error.message);process.exitCode=1;}
}else if(args[0]==='apply-review'){
  try{
    if(Object.keys(timingParsed.options).length)throw Error('apply-review is planning assembly and does not accept timing options');
    const options={};
    for(let i=1;i<args.length;i+=2){const key=args[i],value=args[i+1];if(!['--packet','--decisions','--answers','--out'].includes(key)||!value||value.startsWith('--')||Object.hasOwn(options,key))throw Error('Use apply-review --packet <file> --decisions <file> [--answers <authored answers.json>] --out <new plan.json>');options[key]=value;}
    if(['--packet','--decisions','--out'].some(key=>!options[key]))throw Error('Use apply-review --packet <file> --decisions <file> [--answers <authored answers.json>] --out <new plan.json>');
    const {applyReviewDecisions}=await import('../packages/bip-support/lib/review-decisions.mjs');
    const result=await applyReviewDecisions({packetFile:options['--packet'],decisionsFile:options['--decisions'],answersFile:options['--answers'],outputFile:options['--out']});
    console.log(JSON.stringify(result,null,2));
  }catch(error){emitPlanningRecovery(error);console.error('apply-review: '+error.message);process.exitCode=1;}
}else if(args[0]==='review-guide'){
  try{
    if(Object.keys(timingParsed.options).length)throw Error('review-guide is read-only planning assistance and does not accept timing options');
    const options={};
    for(let i=1;i<args.length;i+=2){const key=args[i],value=args[i+1];if(!['--plan','--output'].includes(key)||!value||value.startsWith('--')||Object.hasOwn(options,key))throw Error('Use review-guide --plan <file> --output <new guide.json>');options[key]=value;}
    if(!options['--plan']||!options['--output'])throw Error('Use review-guide --plan <file> --output <new guide.json>');
    const guide=await createReviewGuide(options['--plan'],options['--output']);
    console.log(JSON.stringify({command:'review-guide',status:'REQUIRES_AGENT_REVIEW',guide,productionApproved:false},null,2));
  }catch(error){emitPlanningRecovery(error);console.error('review-guide: '+error.message);process.exitCode=1;}
}else if(args[0]==='prepare'||documentRecommend){
  let timing=null;
  try{
    const options={},attachments=[],evidenceFiles=[];let brief=false;
    const allowed=['--requirement','--terminal','--memory','--attachment','--evidence-file','--input-policy','--previous-input','--usage-intent','--draft-output','--review-guide-output',...(documentRecommend?['--output']:['--catalog-output','--recommend-output','--review-packet-output','--receipt-output'])];
    for(let i=1;i<args.length;){
      const key=args[i++];
      if(key==='--brief'){if(documentRecommend||brief)throw Error('prepare accepts --brief once, without a value');brief=true;continue;}
      const value=args[i++];
      if(key==='--gate')throw Error('Unsupported option --gate. Register the gate with delivery-timing.mjs begin --gate <file>, or delivery-timing.mjs gate --file <existing timeline> --gate <file>; retain the same timeline and pass only --timing-file to prepare.');
      if(!allowed.includes(key))throw Error('Unsupported '+args[0]+' option: '+key+'; use requirement-plan.mjs --help for supported public options');
      if(!value||value.startsWith('--')||(!['--attachment','--evidence-file'].includes(key)&&Object.hasOwn(options,key)))throw Error('Missing value or duplicate option: '+key+'; --attachment and --evidence-file may be repeated');
      if(key==='--attachment')attachments.push(value);else if(key==='--evidence-file')evidenceFiles.push(value);else options[key]=value;
    }
    if(!options['--requirement']||!['pc','mobile'].includes(options['--terminal'])||!options['--memory'])throw Error('prepare/document recommend requires --requirement <file> --terminal pc|mobile --memory <project>');
    if(options['--terminal']==='mobile'&&options['--usage-intent']){
      const mobileArgs=process.argv.slice(2);
      mobileArgs.splice(mobileArgs.indexOf('--usage-intent'),2);
      console.log(JSON.stringify({status:'MOBILE_PC_USAGE_OPTION',productionApproved:false,
        nextAction:'Mobile planning produces a mobile directory. When that matches the request, use the command below with the original message and actual attachments. An uploaded Excel workbook must use its original .xlsx path in --attachment. Keep any explicitly requested unsupported delivery format open for clarification.',
        mobileCommand:[process.execPath,fileURLToPath(import.meta.url),...mobileArgs]},null,2));
      throw Error('USAGE_INTENT_INVALID: --usage-intent is the PC shell and export contract. See mobileCommand for the mobile directory workflow.');
    }
    const mobileDraft=!documentRecommend&&options['--terminal']==='mobile'&&Boolean(options['--draft-output']);
    if(mobileDraft&&options['--review-packet-output'])throw Error('Mobile workbench drafts use a reviewed plan and their own review guide; PC review packets are unavailable.');
    if(mobileDraft){
      for(const [key,suffix] of [['--catalog-output','.catalog.json'],['--recommend-output','.recommendation.json'],['--review-guide-output','.guide.json']])options[key]??=options['--draft-output']+suffix;
    }
    // A draft now has one default review entry; explicitly requested packet prerequisites remain strict.
    if(!mobileDraft&&!documentRecommend&&options['--draft-output']&&!options['--review-packet-output']){
      for(const [key,suffix] of [['--catalog-output','.catalog.json'],['--recommend-output','.recommendation.json'],['--review-guide-output','.guide.json'],['--review-packet-output','.packet.json']])options[key]??=options['--draft-output']+suffix;
    }
    const decisionsOutput=!mobileDraft&&!documentRecommend&&options['--draft-output']?options['--draft-output']+'.decisions.json':null;
    const reviewEntryOutput=!mobileDraft&&!documentRecommend&&options['--draft-output']?options['--draft-output']+'.review-entry.json':null;
    const answersOutput=decisionsOutput?decisionsOutput+'.answers.json':null;
    if(options['--review-guide-output']&&!options['--draft-output'])throw Error('prepare --review-guide-output requires --draft-output');
    if(options['--review-packet-output']&&['--draft-output','--review-guide-output','--catalog-output','--recommend-output'].some(key=>!options[key]))throw Error('prepare --review-packet-output requires --draft-output, --review-guide-output, --catalog-output and --recommend-output');
    if(brief&&(!options['--catalog-output']||!options['--recommend-output']))throw Error('prepare --brief requires --catalog-output <file> and --recommend-output <file>; complete results must remain readable');
    const project=path.resolve(options['--memory']);
    const receiptOutput=documentRecommend?null:prepareReceiptPath({outputFile:options['--receipt-output'],draftFile:options['--draft-output'],recommendationFile:options['--recommend-output'],project});
    const timingTarget=timingParsed.options['timing-file']||(timingParsed.options['request-id']?path.join(project,'.prototype-builder','timings',timingParsed.options['request-id']+'.json'):null);
    if(receiptOutput&&timingTarget&&(canonical(receiptOutput)===canonical(timingTarget)||sameFile(receiptOutput,timingTarget)))throw Error('Prepare receipt output cannot overwrite the timing record');
    const originals=[options['--requirement'],...attachments,...evidenceFiles,options['--input-policy'],options['--previous-input'],options['--usage-intent']].filter(Boolean);
    const outputs=[options['--catalog-output'],options['--recommend-output'],options['--output'],options['--draft-output'],options['--draft-output']&&options['--draft-output']+'.review.json',options['--review-guide-output'],options['--review-packet-output'],...(mobileDraft?[options['--draft-output']+'.drawio',options['--draft-output']+'.bindings.json']:[]),decisionsOutput,reviewEntryOutput,answersOutput,receiptOutput].filter(Boolean);
    const destinations=outputs.map(canonical);
    if(new Set(destinations).size!==destinations.length||outputs.some((output,index)=>outputs.slice(index+1).some(other=>sameFile(output,other)))||outputs.some(output=>originals.some(input=>canonical(output)===canonical(input)||sameFile(output,input))))throw Error('Output paths must be distinct and cannot overwrite original inputs');
    if(receiptOutput){try{fs.lstatSync(receiptOutput);throw Error('Prepare receipt output must be a new file');}catch(error){if(error.code!=='ENOENT')throw error;}}
    if(options['--draft-output']&&outputs.filter(file=>file.startsWith(options['--draft-output'])).some(file=>fs.existsSync(file)))throw Error('Draft output and review must use new files');
    if(options['--review-guide-output']&&fs.existsSync(options['--review-guide-output']))throw Error('Review guide output must be a new file');
    if(options['--review-packet-output']&&fs.existsSync(options['--review-packet-output']))throw Error('Review packet output must be a new file');
    if(decisionsOutput&&fs.existsSync(decisionsOutput))throw Error('Review decisions output must be a new file');
    timing=startPlanningTiming({options:timingParsed.options,project,inputFile:options['--requirement'],kind:'raw-requirement'});
    const input=await withTimingProgress(timing.file,()=>prepareRequirementInput({inputs:[options['--requirement'],...attachments],evidenceFiles,project,policy:options['--input-policy'],previous:options['--previous-input'],timingFile:timing.file}));
    assertSupportedLayout({source:fs.readFileSync(input.requirement,'utf8'),terminal:options['--terminal'],stage:'prepare'});
    const operationScope=options['--terminal']==='pc'&&!documentRecommend?operationScopeQuestion(fs.readFileSync(input.requirement,'utf8')):null;
    if(operationScope){
      timingPhase(timing.file,'awaiting-operation-scope');
      const value={...operationScope,command:'prepare',terminal:'pc',source:{original:artifact(options['--requirement']),requirement:artifact(input.requirement),inputManifest:input.manifestFile},timing:timingSummary(readTimeline(timing.file),timing.file)};
      outputSavedReceipt(savePrepareReceipt({file:receiptOutput,value,continuation:{status:operationScope.status,nextCommand:null},node:process.execPath,cli:fileURLToPath(import.meta.url)}));
      process.exitCode=2;
    }else{
    // The agent assesses purpose from the complete request; this gate checks its declaration, not keywords.
    // Read-only recommendation may precede that assessment. New PC draft production may not.
    const usageIntent=validateUsageIntent(options['--usage-intent']?JSON.parse(fs.readFileSync(options['--usage-intent'],'utf8')):null,
      {source:fs.readFileSync(input.requirement,'utf8'),required:options['--terminal']==='pc'&&(!documentRecommend||Boolean(options['--draft-output']))});
    const run=async argv=>{
      timingPhase(timing.file,argv[0]);
      const result=await runProgressChild(process.execPath,[tool,...argv],{file:timing.file,maxBuffer:32*1024*1024});
      if(result.error)throw result.error;
      if(result.stderr)process.stderr.write(result.stderr);
      if(result.status!==0)throw Error(argv[0]+' failed (exit '+(result.status??'signal')+')');
      return JSON.parse(result.stdout);
    };
    const catalog=documentRecommend?null:await run(['catalog','--terminal',options['--terminal']]);
    let recommendation=await run(['recommend','--requirement',input.requirement,'--terminal',options['--terminal'],'--memory',project]);
    if(input.parsed){
      if(options['--terminal']!=='pc'&&(!mobileDraft||!input.parsed.facts.some(row=>row.source?.kind==='xlsx')))throw Error('Office field planning currently supports pc or a mobile worksheet list with detail; original input and parsing evidence retained at '+input.manifestFile);
      const {attachParsedRequirement}=await import('../packages/bip-support/lib/requirement-input-planning.mjs');
      recommendation=attachParsedRequirement(recommendation,input.parsed,{manifestFile:input.manifestFile,normalizedFile:input.requirement});
    }
    const record=recommendation.recommendationRecord;
    if(typeof record!=='string'||!record)throw Error('recommend did not return its audit credential path');
    if(outputs.some(output=>canonical(output)===canonical(record)||sameFile(output,record)))throw Error('Output paths cannot overwrite the recommendation audit credential');
    let draft=null,scopeContinuation=null;
    if(options['--draft-output']){
      const dashboardScope=['dashboard','both'].includes(recommendation.deliveryScope?.scope);
      const {buildPcPlanDraft}=dashboardScope||mobileDraft?{}:await import('../packages/bip-support/lib/pc-plan-draft.mjs');
      const {buildDashboardPlanDraft}=dashboardScope?await import('../packages/bip-support/lib/dashboard-plan-draft.mjs'):{};
      const {buildMobileWorkbenchDraft}=mobileDraft?await import('../packages/bip-support/lib/mobile-workbench-draft.mjs'):{};
      const buildPlanDraft=mobileDraft?buildMobileWorkbenchDraft:dashboardScope?buildDashboardPlanDraft:buildPcPlanDraft;
      const planFile=path.resolve(options['--draft-output']),bytes=fs.readFileSync(input.requirement);
      const snapshotIdentity=input.parsed?digest(fs.readFileSync(input.manifestFile)):null;
      const planRequirement=path.join(path.dirname(planFile),'.prototype-builder-inputs',digest(bytes),...(snapshotIdentity?[snapshotIdentity]:[]),'requirements.md');
      fs.mkdirSync(path.dirname(planRequirement),{recursive:true});
      if(fs.existsSync(planRequirement)){if(digest(fs.readFileSync(planRequirement))!==digest(bytes))throw Error('Draft requirement snapshot changed');}
      else fs.writeFileSync(planRequirement,bytes,{flag:'wx'});
      if(input.parsed){
        const inputContext=await loadParsedRequirementInput({requirementFile:input.requirement,source:bytes.toString('utf8'),required:true,preparedInput:input.parsed});
        stageParsedRequirementInput(inputContext,planRequirement);
      }
      const sourceBinding={requirement:artifact(planRequirement),planRequirement:path.relative(path.dirname(planFile),planRequirement),inputManifest:input.manifestFile};
      draft=buildPlanDraft(recommendation,{requirement:path.relative(path.dirname(planFile),planRequirement),name:path.basename(planFile,path.extname(planFile)),source:bytes.toString('utf8'),planFile,project,...(input.parsed?{parsedInput:input.parsed}:{}),...(usageIntent?{usageIntent}:{})});
      if(!draft?.plan){
        const pending=draft?.pending||[{code:'PLAN_SCOPE_REVIEW',message:'按原文核对页面范围和字段后编写语义计划。'}];
        const reviewFile=planFile+'.review.json';
        scopeContinuation={schemaVersion:'prototype-builder.scope-review-continuation/v1',status:'AUTHOR_SOURCE_BOUND_PLAN',productionApproved:false,
          readFirst:[reviewFile,planRequirement,...(options['--recommend-output']?[path.resolve(options['--recommend-output'])]:[])],sourceBinding,planFile,
          authoring:{status:'REQUIRES_ACTUAL_SCOPE_REVIEW',fields:{version:1,terminal:options['--terminal'],requirement:sourceBinding.planRequirement},
            instructions:['先阅读当前来源和具体 pending；字段、参照、页面或动作未定时仅补齐实际缺项，不重跑 prepare 以恢复已有结果。',
              '按 workflows/planning-details.md 与对应正式页型工作流，在 planFile 编写未签署语义计划；保留该目录、相对 requirement 和已绑定输入快照，不另造 normalized source。',
              '仅在原文或实际澄清能决定时填写业务字段与控制；不可把占位类型当成需求已覆盖。完成后运行 nextCommand，按生成的真实控制指南完成既有语义审查。']},
          nextCommandPrerequisite:'Author the source-bound semantic plan at planFile after resolving the listed scope facts; this command does not approve delivery.',
          nextCommand:[process.execPath,fileURLToPath(import.meta.url),'review-guide','--plan',planFile,'--output',path.resolve(options['--review-guide-output']||planFile+'.guide.json')],
          pendingCodes:[...new Set(pending.map(item=>item.code))]};
        writeJson(reviewFile,{...draft,planFile,sourceBinding,continuation:scopeContinuation,inputManifest:input.manifestFile,requirementSha256:digest(bytes),...(input.manifest?.visuals?{sourceVisuals:input.manifest.visuals}:{})},true);
        draft={status:draft?.status||'NEEDS_SCOPE_REVIEW',reviewFile,pending,sourceBinding};
      }else{
      if(input.manifest?.visuals&&!draft.pending.some(row=>row.code==='SOURCE_VISUAL_REVIEW')){
        const visual={code:'SOURCE_VISUAL_REVIEW',message:'原 Word 嵌图须按 source.visuals 逐图实际查看并填写 sourceVisualReview：记录图中观察、对应原文和影响项；仅实质业务矛盾向用户明确问询，未裁定停止 apply-review/materialize，不固化冲突项。一致或装饰图不要求用户确认；提取成功不等于识别。'};
        draft.pending.push(visual);draft.plan.semanticReview?.unresolved?.push(visual.message);
      }
      writeJson(planFile,draft.plan,true);
      const {flow,...reviewDraft}=draft;
      if(flow){
        fs.writeFileSync(planFile+'.drawio',flow.diagram,{flag:'wx'});
        writeJson(planFile+'.bindings.json',flow.bindings,true);
      }
      writeJson(planFile+'.review.json',{...reviewDraft,planFile,sourceBinding,inputManifest:input.manifestFile,requirementSha256:digest(bytes),
        preparation:{project,timingFile:timing.file,artifactIds:readTimeline(timing.file).requirements.map(item=>item.artifactId)}},true);
      let reviewGuide=null;
      if(mobileDraft){
        const file=path.resolve(options['--review-guide-output']);
        writeJson(file,{version:1,terminal:'mobile',status:'REQUIRES_AGENT_REVIEW',productionApproved:false,planFile,
          pending:draft.pending,workflow:draft.plan.pages.some(p=>p.kind==='mobile-workbench')?'workflows/mobile-workbench.md':'workflows/planning-details.md',
          instructions:['逐项核对原文、页面、组件和路由，处理全部未决项。','核对流程图与页面绑定后另存审查计划。','经实际语义审查后填写 semanticReview，再运行 produce。']},true);
        reviewGuide=artifact(file);
      }else if(options['--review-guide-output']){timingPhase(timing.file,'review-guidance');reviewGuide=await withTimingProgress(timing.file,()=>createReviewGuide(planFile,options['--review-guide-output']));}
      draft={status:draft.status,path:planFile,reviewFile:planFile+'.review.json',pending:draft.pending,
        ...(reviewGuide?{reviewGuide}:{}),...(flow?{flow:{diagram:artifact(planFile+'.drawio'),bindings:artifact(planFile+'.bindings.json')}}:{})};
      }
    }
    for(const [key,value] of [['--catalog-output',catalog],['--recommend-output',recommendation],['--output',recommendation]])if(options[key])writeJson(options[key],value);
    if(options['--review-packet-output']&&draft?.path){
      timingPhase(timing.file,'review-packet');
      const {createReviewPacket}=await import('../packages/bip-support/lib/review-packet.mjs');
      draft.reviewPacket=createReviewPacket({outputFile:options['--review-packet-output'],entryFile:reviewEntryOutput,original:readTimeline(timing.file).input,
        sourceKind:input.parsed?'NORMALIZED_REQUIREMENT_TEXT':'RAW_REQUIREMENT_TEXT',parsedSummary:input.manifest?.summary??null,
        paths:{requirement:input.requirement,draft:draft.path,review:draft.reviewFile,reviewGuide:draft.reviewGuide.path,
          catalog:options['--catalog-output'],recommendation:options['--recommend-output'],inputManifest:input.manifestFile}});
      draft.reviewEntry=draft.reviewPacket.reviewEntry;
      const {createReviewDecisions,buildReviewAnswersTemplate}=await import('../packages/bip-support/lib/review-decisions.mjs');
      draft.reviewDecisions=createReviewDecisions({packetFile:draft.reviewPacket.path,outputFile:decisionsOutput});
      draft.authoring={mode:'BOUND_AUTHORED_ANSWERS',answersFile:path.resolve(answersOutput),
        template:buildReviewAnswersTemplate(JSON.parse(fs.readFileSync(decisionsOutput,'utf8'))),
        instruction:'Read the complete entry, write actual review answers to this new file, then run nextCommand. Keep the unsigned decisionsFile unchanged. Omitted optional declarations retain their original defaults; no decision or approval is inferred.'};
    }
    timingPhase(timing.file,'planning-review');
    const timeline=readTimeline(timing.file);
    const continuation=draft?.reviewPacket?buildReviewContinuation({
      review:{packetFile:draft.reviewPacket.path,entryFile:draft.reviewEntry.path,decisionsFile:draft.reviewDecisions.path,
        authoring:draft.authoring,reading:draft.reviewEntry.reading,reviewedPlanFile:path.join(path.dirname(draft.path),'reviewed-plan.json')},
      guide:JSON.parse(fs.readFileSync(draft.reviewGuide.path,'utf8')),plan:JSON.parse(fs.readFileSync(draft.path,'utf8')),
      planFile:draft.path,node:process.execPath,cli:fileURLToPath(import.meta.url)}):scopeContinuation;
    if(continuation&&draft)draft.authoring=continuation.authoring;
    const nextCommand=continuation?.nextCommand??null;
    let value=documentRecommend?{...recommendation,usageIntent,timing:{file:timing.file,...timeline},...(draft?{draft}:{})}:{recommendation,catalog,usageIntent,...(draft?{draft}:{}),timing:{file:timing.file,...timeline}};
    if(brief){
      const artifacts={catalog:artifact(options['--catalog-output']),recommendation:artifact(options['--recommend-output']),recommendationAudit:artifact(record)};
      if(input.manifestFile)artifacts.inputManifest=artifact(input.manifestFile);
      if(draft?.flow)artifacts.flow=draft.flow;
      if(draft){if(draft.path)artifacts.draft=artifact(draft.path);artifacts.review=artifact(draft.reviewFile);if(draft.reviewGuide)artifacts.reviewGuide=draft.reviewGuide;if(draft.reviewPacket)artifacts.reviewPacket=draft.reviewPacket;if(draft.reviewEntry)artifacts.reviewEntry=draft.reviewEntry;if(draft.reviewDecisions)artifacts.reviewDecisions=draft.reviewDecisions;}
      const pending=draft?.pending??null;
      value={schemaVersion:'prototype-builder.prepare-brief/v1',command:'prepare',mode:'brief',status:scopeContinuation?'NEEDS_SCOPE_REVIEW':'PREPARED_REQUIRES_REVIEW',terminal:options['--terminal'],usageIntent,
        source:{original:timeline.input,requirement:artifact(input.requirement),requirementSha256:recommendation.requirementSha256,parsedSummary:input.manifest?.summary??null,...(input.manifest?.visuals?{visuals:input.manifest.visuals}:{})},
        review:{required:true,...(draft?.reviewGuide?{guideFile:draft.reviewGuide.path}:{}),...(draft?.reviewPacket?{packetFile:draft.reviewPacket.path,entryFile:draft.reviewEntry.path,decisionsFile:draft.reviewDecisions.path,nextCommand,readFirst:continuation.readFirst,reading:continuation.reading,authoring:draft.authoring}:{}),recommendationStatus:recommendation.status,draftStatus:draft?.status??null,pendingCount:pending?.length??null,pendingCodes:pending?[...new Set(pending.map(item=>item.code).filter(code=>typeof code==='string'))]:null,detailsFile:draft?.reviewFile??path.resolve(options['--recommend-output'])},
        artifacts,timing:timingSummary(timeline,timing.file)};
    }
    if(scopeContinuation){value.status='NEEDS_SCOPE_REVIEW';value.productionApproved=false;value.review={...value.review,nextCommand,readFirst:scopeContinuation.readFirst,authoring:scopeContinuation.authoring};timingPhase(timing.file,'scope-review');}
    if(input.manifest?.sourceArtifacts?.length)value.sourceEvidence={status:'FROZEN',scope:'FROZEN_ARTIFACT_INTEGRITY_ONLY',inputManifest:artifact(input.manifestFile),files:input.manifest.sourceArtifacts.map(row=>({...row})),prepareArguments:evidenceFiles.flatMap(file=>['--evidence-file',path.resolve(file)]),instruction:'Retain these explicit evidence arguments when a fresh prepare is required; existing staged plans already carry hash-verified copies. Citation integrity is not business approval or a current remote query.'};
    if(input.manifest?.visuals&&!brief)value.sourceVisuals=input.manifest.visuals;
    if(draft?.path)value.deliveryChecks=describeDeliveryChecks(JSON.parse(fs.readFileSync(draft.path,'utf8')),{source:fs.readFileSync(input.requirement,'utf8')});
    if(receiptOutput){
      outputSavedReceipt(savePrepareReceipt({file:receiptOutput,value,continuation,node:process.execPath,cli:fileURLToPath(import.meta.url)}));
    }else console.log(JSON.stringify({...(continuation?{continuation}:{}),...value},null,2));
    if(scopeContinuation)process.exitCode=2;
    }
  }catch(error){
    if(isLayoutSupportError(error)){
      if(timing)timingPhase(timing.file,error.code==='TERMINAL_SCOPE_CONFLICT'?'awaiting-terminal-resolution':'awaiting-layout-switch');
      console.log(JSON.stringify({...error.layoutSupport,command:args[0],...(timing?{timing:{file:timing.file,...readTimeline(timing.file)}}:{})},null,2));process.exitCode=2;
    }else if(['USAGE_ASSESSMENT_REQUIRED','USAGE_CLARIFICATION_REQUIRED'].includes(error.code)){
      if(timing)timingPhase(timing.file,error.code==='USAGE_ASSESSMENT_REQUIRED'?'awaiting-usage-assessment':'awaiting-usage-clarification');
      console.log(JSON.stringify({schemaVersion:'prototype-builder.usage-intake/v1',command:args[0],status:error.code,productionApproved:false,
        question:error.code==='USAGE_CLARIFICATION_REQUIRED'?(error.question||'这次产物用于客户演示／需求调研，还是交给开发继续接入和维护代码？'):null,
        ...(error.clarificationKind?{clarificationKind:error.clarificationKind}:{}),
        ...(error.options?{selectionMode:error.selectionMode,options:error.options}:{}),
        nextAction:error.clarificationKind==='shell-choice-required'?'Ask only the unresolved shell-choice question. Reuse an existing explicit user choice when its actual context is preserved; otherwise preserve the real answer with prepare --attachment and resume on the same request timeline. Never infer shell removal from page-only scope, simplicity or delivery purpose.':error.options?'Present each canonical label and description together verbatim as one single-choice question. Do not append, swap, merge, or select options. The third option offers two independent deliveries, not a resolved both scenario. Preserve the real answer as an additional input and retain the same request timeline.':error.code==='USAGE_ASSESSMENT_REQUIRED'?'Read the complete request and known task context. Record usageIntent.assessment with independent purpose, frame and deliveryFormat evidence, then retry with --usage-intent. Do not infer purpose from presentation; ask only when actual ambiguity or conflict remains.':'Ask the scenario question once. Preserve the real answer as an additional input; retain the same request timeline and resume after the purpose is resolved.',
        ...(timing?{timing:{file:timing.file,...readTimeline(timing.file)}}:{})},null,2));process.exitCode=2;
    }else{if(timing)timingEvent(timing.file,'failure',{message:error.message});console.error(args[0]+': '+error.message);process.exitCode=1;}
  }
}else if(args[0]==='recommend'&&Object.keys(timingParsed.options).length){
  let timing=null;
  try{
    const one=name=>{
      const at=args.indexOf(name);
      if(at<0||!args[at+1]||args[at+1].startsWith('--')||args.lastIndexOf(name)!==at)throw Error('Timed recommend requires one '+name+' value');
      return args[at+1];
    };
    const requirement=one('--requirement'),project=path.resolve(one('--memory'));
    timing=startPlanningTiming({options:timingParsed.options,project,inputFile:requirement,kind:'raw-requirement'});
    timingPhase(timing.file,'recommend');
    const result=await runProgressChild(process.execPath,[tool,...args],{file:timing.file,capture:false});
    if(result.error)throw result.error;
    if(result.status===2){timingPhase(timing.file,'awaiting-terminal-resolution');process.exitCode=2;}
    else if(result.status!==0)throw Error('recommend failed (exit '+(result.status??'signal')+')');
    else timingPhase(timing.file,'planning-review');
  }catch(error){if(timing)timingEvent(timing.file,'failure',{message:error.message});console.error('recommend: '+error.message);process.exitCode=1;}
}else{
  const result=spawnSync(process.execPath,[tool,...args],{stdio:'inherit'});if(result.error)throw result.error;process.exitCode=result.status??1;
}
