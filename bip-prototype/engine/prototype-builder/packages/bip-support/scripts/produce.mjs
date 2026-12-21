#!/usr/bin/env node
import {browserUnavailableBlocker} from '../browser/engine-failure.mjs';
import fs from'node:fs/promises';import{constants}from'node:fs';import path from'node:path';import os from'node:os';import crypto from'node:crypto';import{pathToFileURL}from'node:url';import{spawnSync}from'node:child_process';import{materialize,recommend,resolveRequirementPath,resolveCoverageAudit}from'./requirement-plan.mjs';
import{assertWaiverIdentity}from'../lib/coverage-audit.mjs';import{register,record,build as buildMemory}from'./memory/store.mjs';import{FAMILY_ROOT,runtimeHome,INSTALL_BOUNDARY}from'../lib/runtime-home.mjs';import{loadProductAdapter}from'../lib/product-runtime.mjs';import{assertTemplateBaseline,TEMPLATE_BASELINE_LOCK_FILE}from'../lib/template-baseline-lock.mjs';import{REFERENCE_FIDELITY_PROFILE,createReferenceFidelityDelivery,verifyReferenceFidelityDelivery}from'../lib/reference-fidelity.mjs';import{PRODUCT_DISPLAY_NAME,PRODUCT_ID,PRODUCT_STATE_DIR}from'../../core/src/product-identity.mjs';
import {registerRequiredRuleIntent,inspectRequiredRuleContinuity} from '../lib/required-rule-continuity.mjs';
import {reportUncovered} from '../lib/uncovered-diagnostic.mjs';
import {attachLegacyEntry} from '../lib/legacy-entry-runtime.mjs';
import{checkpoint}from'../lib/diagram-runtime/store.mjs';
import{resolveBusinessFlowDiagramChoice,executeBusinessFlowDiagramStage,prepareBusinessFlowPageContext,choiceDirFor,legacyChoiceDirsFor}from'../lib/business-flow-diagram-choice.mjs';
import{finishBrowserRun}from'../browser/verify-outcome.mjs';
import {timingPhase,timingEvent,readTimeline,beginProductionTiming} from '../lib/delivery-timing.mjs';
import {validateUsageIntent} from '../lib/usage-intent.mjs';
import {assertSupportedLayout} from '../lib/layout-support-policy.mjs';
const timingFile=process.env.PROTOTYPE_DELIVERY_TIMING||null;
if(timingFile){readTimeline(timingFile);timingPhase(timingFile,'plan-validation');}
import{writeDeliveryDocuments}from'../lib/delivery-documents.mjs';
import{recordUnimplemented,inspectUnimplemented,acquireContinuity}from'../lib/unimplemented-continuity.mjs';
import{productionReuseEligible,createProductionReuseContext,findProductionReuse,recordProductionReuse,resumeProductionFlow}from'../lib/production-reuse.mjs';
// One product adapter per terminal, imported only for the terminal this run builds. This file used to
// import both publishers and the PC composition module at module scope, so a mobile build required the
// PC tree to exist and a PC build required the mobile tree - which is precisely what made a Web-only
// or Mobile-only install impossible. The adapters below stay inside each product's own closure.
// The closure that owns the selected terminal - a Pack once it ships one, otherwise the runtime mount - so
// building PC never requires the mobile tree to exist and an isolated Web install needs no mount at all.
// The closure is resolved from the plan's terminal below, so this file no longer needs a runtime
// mount to exist: a Web-only install ships its product inside the Pack and must still generate.
let skill=null,args=process.argv.slice(2),options={},flags=new Set();
for(let i=0;i<args.length;i+=1){const arg=args[i];
 if(['--browser','--browser-gate','--no-retain','--coverage-audit-unaudited','--partial-preview'].includes(arg)){flags.add(arg);continue;}
 if(arg==='--browser-profile'){const value=args[++i];if(!value||value.startsWith('--'))throw Error('Missing value for --browser-profile');options[arg]=value;continue;}
 if(arg==='--business-flow-diagram'){const value=args[++i];if(!['generate','skip'].includes(value))throw Error('--business-flow-diagram must be generate or skip (got: '+String(value)+')');options[arg]=value;continue;}
 if(['--plan','--project','--out','--runtime-binding'].includes(arg)){const value=args[++i];if(!value)throw Error('Use --plan file --project project-dir --out delivery-dir');options[arg]=path.resolve(value);continue;}
 if(arg==='--diagram-choice')throw Error('--diagram-choice 已并入 --business-flow-diagram generate|skip：请改用规范名（一次运行只允许有一套图选择）');throw Error('Unknown option: '+arg);}
const retain=!flags.has('--no-retain');
if(['--plan','--project','--out'].some(key=>!options[key]))throw Error('Use --plan file --project project-dir --out delivery-dir [--browser] [--browser-profile smoke|interaction|full] [--browser-gate]');
const browserProfile=options['--browser-profile']||'smoke';if(!['smoke','interaction','full'].includes(browserProfile))throw Error('--browser-profile must be smoke, interaction or full');const planFile=options['--plan'],project=options['--project'],destination=options['--out'];if(project===destination||project.startsWith(destination+path.sep))throw Error('Output cannot replace the project directory');
const documentRoot=destination+'.docs';
try{const stat=await fs.lstat(documentRoot);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('交付资料位置不是普通目录：'+documentRoot);}catch(error){if(error.code!=='ENOENT')throw error;}
async function assertWritable(directory,label){let probe=directory;for(;;){try{await fs.access(probe,constants.W_OK);return;}catch(error){if(error.code==='ENOENT'){const parent=path.dirname(probe);if(parent===probe)throw Error(`${label} is not writable: ${directory}`);probe=parent;continue;}throw Error(`${label} is not writable: ${directory} (${error.code||error.message})`);}}}
await assertWritable(project,'Project directory');await assertWritable(path.dirname(destination),'Delivery output parent');
const planBytes=await fs.readFile(planFile,'utf8'),plan=JSON.parse(planBytes);
// 运行 task／revision 只算一次：业务流程图选择记录的**写**与 run／acceptRun／失败记录的**读侧身份**
// 必须落在同一个键上。修复前写侧用 plan.name、run 侧恒用 sha(planBytes) ⇒ 两个键从来对不上
// （真实 plan 的 name 非空且是校验过的小写 slug，见 requirement-plan.mjs 的 name 规则、pack-legacy.mjs:126 的 planId），
// 于是按运行 task 键去读选择记录永远读不到生产写下的那条。
// 统一到**同一个**表达式（受绑＝运行绑定的主体；独立＝plan.name，缺 name 才回落 sha(planBytes)），两侧共用同一个常量：
// · 选择记录的文件名因此与历史一致 ⇒ 不重命名任何历史文件；
// · 键是**任务身份**而不是内容摘要，所以同一 task/revision 内改 plan 字节仍能复用既有选择
//   （h07 入口② 钉的就是这条：编辑 plan 后第二次运行按已记录选择执行）；
// · 不跨任务读取、不回落其它任务的记录（business-flow-diagram-choice.mjs 按 taskId+'__r' 前缀过滤，读回还核正文 taskId/revision）。
// 这一套身份**必须等可信上下文到手后**才算一次。
// · 受绑运行：task／revision 只来自 runtime.binding —— attachLegacyEntry 已按"当前尝试＋库里当前修订"核过，
//   这里不再从 plan 正文另取一套；plan 若自称另一个修订，就是与本次尝试不符，构建前具名拒。
// · 独立运行（没给 --runtime-binding）：没有任何可信上下文告诉它全局当前修订是多少，
//   所以它只能、也只按 plan 身份运行；不猜数据库、不自造绑定、不宣称能自动发现某个没传给它的修订。
const requirementFile=await resolveRequirementPath(planFile,plan.requirement),requirement=await fs.readFile(requirementFile,'utf8');
const layoutSupport=assertSupportedLayout({source:requirement,plan,stage:'produce'});
const usageIntent=validateUsageIntent(plan.usageIntent,{source:requirement,required:layoutSupport.status==='LAYOUT_SWITCH_ACCEPTED'});
if(usageIntent){
 if(plan.terminal!=='pc')throw Error('USAGE_INTENT_INVALID: scenario delivery currently supports PC plans only');
 const effectiveFrame=plan.frame||(plan.layout?'none':'workbench');
 if(effectiveFrame!==usageIntent.frame)throw Error('USAGE_INTENT_INVALID: plan.frame contradicts the declared usage scenario');
 if(plan.deliveryProfile===REFERENCE_FIDELITY_PROFILE&&usageIntent.frame!=='workbench')throw Error('USAGE_INTENT_INVALID: reference-fidelity requires the workbench frame');
}

const runtime=options['--runtime-binding']?attachLegacyEntry({file:options['--runtime-binding'],entry:'produce',inputs:{plan:planBytes,requirement},outputs:{project,out:destination}}):null;
const entryIdentity=runtime
 ?{source:'runtime-binding',taskId:String(runtime.binding.taskId),revision:Number(runtime.binding.revision),attemptId:runtime.binding.attemptId}
 :{source:'plan-identity',taskId:plan.name ?? ('task-'+crypto.createHash('sha256').update(planBytes).digest('hex').slice(0,16)),revision:Number(plan.revision ?? 1),attemptId:null};
if(runtime && plan.revision !== undefined && Number(plan.revision)!==entryIdentity.revision) throw Error('plan 自称修订 '+String(plan.revision)+'，本次运行绑定给的是修订 '+String(entryIdentity.revision)+'（attempt '+String(entryIdentity.attemptId)+'，task '+entryIdentity.taskId+'）：受绑运行的 task／revision 只认运行绑定，两者不符就不构建，也不把业务流程图选择记到任一修订上');
// 注意：受绑运行不按 plan.name 拒"任务名与 taskId 不同"——plan 是个文件 slug，taskId 是任务主体，
// 二者本来就可以不同（既有真实绑定验例正是 taskId real-long-task 跑 plan.name location-workspace）。
// 这里要的只是**同一套主体**：选择记录的写侧与 run／失败记录的读侧都用 runtime.binding，不再一处 plan 一处绑定。
const runTaskId=entryIdentity.taskId;
const runRevision=entryIdentity.revision;
async function produce(){
let continuityRelease=null,reuseContext=null;
try{
if(!productionReuseEligible({plan,flags,options})){
 const choice=options['--business-flow-diagram']??plan.businessFlowDiagram?.choice;
 if(choice==='generate')try{if((await fs.readdir(destination+'-business-flow')).length)throw Error('PRODUCTION_REUSE_REQUIRES_NEW_OUTPUT: 此调用请求新的浏览器/受管尝试或含外部治理引用，不能复用既有流程图；保留原目录，请指定新的 --out');}catch(error){if(error.code!=='ENOENT')throw error;}
}else{
 continuityRelease=await acquireContinuity({stateDir:path.join(project,PRODUCT_STATE_DIR),task:runTaskId,requirement});
 reuseContext=await createProductionReuseContext({planFile,project,destination,args,options,flags,taskId:runTaskId,revision:runRevision});
 if(reuseContext){
  if(reuseContext.page.planSha256!==crypto.createHash('sha256').update(planBytes).digest('hex')||reuseContext.requirement!==requirement)throw Error('PRODUCTION_REUSE_INPUT_CHANGED: 输入在读取期间变化，未开始生成');
  const found=await findProductionReuse(reuseContext);
  if(found?.mode==='REUSED'){
   timingEvent(timingFile,'cache',{status:'hit',sourceRunId:found.receipt.runId});
   process.stderr.write('[BIP-PRODUCE-REUSED] '+JSON.stringify({runId:found.receipt.runId,work:found.work,receiptFile:found.record.receiptFile,sourceReceiptSha256:found.record.receiptSha256,exitCode:found.record.exitCode,scope:'VERIFIED_EXISTING_ARTIFACTS_NO_NEW_GENERATION'})+'\n');
   process.exitCode=found.record.exitCode;console.log(found.receiptBytes.toString('utf8'));return;
  }
  if(found?.mode==='RESUME_FLOW'){
   timingEvent(timingFile,'cache',{status:'partial-hit',scope:'page-artifacts',sourceRunId:found.receipt.runId});
   timingPhase(timingFile,'business-flow-resume',{sourceRunId:found.receipt.runId,pcGenerated:false});
   try{
    const resumed=await resumeProductionFlow(reuseContext,found);
    timingEvent(timingFile,resumed.exitCode===0?'generation-finished':'failure',{stage:'business-flow-resume',exitCode:resumed.exitCode,sourceRunId:found.receipt.runId,runId:resumed.receipt.runId,pcGenerated:false});
    process.exitCode=resumed.exitCode;console.log(resumed.receiptBytes.toString('utf8'));return;
   }catch(error){
    timingEvent(timingFile,'failure',{stage:'business-flow-resume',message:String(error?.message??error),sourceRunId:found.receipt.runId,pcGenerated:false});
    throw error;
   }
  }
 }
}
const runId='run-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomBytes(3).toString('hex'),work=path.join(project,PRODUCT_STATE_DIR,runId),documentDirectory=path.join(documentRoot,runId);await fs.mkdir(work,{recursive:true});
if((process.env.PROTOTYPE_BUILDER_BRIEF ?? process.env.BIP_PROTOTYPE_BUILDER_BRIEF)==='1')process.stderr.write('[BIP-PRODUCE-RUN] '+JSON.stringify({runId,work})+'\n');
const verifierChecks=report=>{const lines=(report.stdout||'').split('\n').filter(line=>/✅|❌|\[PASS\]|\[FAIL\]/.test(line)).map(line=>line.trim());return lines.length?lines:['verifier exit '+report.exitCode];};
async function stage(label,task){try{timingPhase(timingFile,label);return await task();}catch(error){await fs.writeFile(path.join(work,'failure.json'),JSON.stringify({status:'FAIL',stage:label,message:error.message,note:'failed before the native build; no delivery was published'},null,2)).catch(()=>{});throw error;}}
const source=retain?await stage('register-requirement',()=>register(project,{file:requirementFile,title:plan.title||plan.name,kind:'requirement',tags:[plan.terminal]})):null;
await stage('register-plan',()=>register(project,{file:planFile,title:plan.name+' 生成规划',kind:'plan',tags:[plan.terminal],excerpt:retain}));await fs.writeFile(path.join(work,'plan.json'),planBytes);
if(plan.terminal==='pc')await registerRequiredRuleIntent(work,planBytes,requirement,plan.terminal);// 2.2: the project directory is the real export surface, so it says so where a sharer looks.
const provenance=`# 留档说明（PROVENANCE）\n\n本目录含需求原文与其派生副本：\n\n- \`${PRODUCT_STATE_DIR}/<run>/requirement.md\` 与 \`requirement-snapshot\` 注册项：需求原文逐字副本\n- \`memory/store.json\`：来源注册时保存的前 1600 字摘要与校验和\n- \`memory/graph/nodes.json\`、\`memory/wiki/pages/source--*.md\`：由上述内容派生\n\n**整目录共享或打包外发，等同于共享需求原文本身。** 交付目录及说明也可能包含业务数据或需求引文，外发前须逐项审查。\n\n不留档模式（\`produce --no-retain\`）不保存独立的需求原文快照及其注册摘要；计划、实例、流程和已有项目资料仍可能包含引文或业务数据，外发前须审查。历史逐句引证不能完整复核。\n`;
await fs.mkdir(path.join(project,'memory'),{recursive:true});
for(const location of [path.join(project,PRODUCT_STATE_DIR,'PROVENANCE.md'),path.join(project,'memory','PROVENANCE.md')]) await fs.writeFile(location,retain?provenance:provenance+'\n> 本次运行使用 --no-retain：未保存独立需求原文快照及其注册摘要；计划、实例、流程和既有资料仍可能包含引文或业务数据。\n');
const snapshotSource=retain?await stage('register-requirement-snapshot',()=>{return fs.writeFile(path.join(work,'requirement.md'),requirement).then(()=>register(project,{file:path.join(work,'requirement.md'),title:(plan.title||plan.name)+' 不可变需求快照',kind:'requirement-snapshot'}));}):null;const snapshotPlan=await stage('register-plan-snapshot',()=>register(project,{file:path.join(work,'plan.json'),title:plan.name+' 不可变规划快照',kind:'plan-snapshot',excerpt:retain}));const suggestions=await recommend(requirement,{terminal:plan.terminal,memoryRoot:project});if(retain)await fs.writeFile(path.join(work,'recommendation.json'),JSON.stringify(suggestions,null,2));let result,output,temp,instance,published=false;
function execute(argv,cwd=skill){const run=spawnSync(argv[0],argv.slice(1),{cwd,encoding:'utf8',maxBuffer:16*1024*1024});return{command:argv.map(a=>path.isAbsolute(a)?path.relative(project,a):a),status:run.status===0?'PASS':'FAIL',stdout:run.stdout,stderr:run.stderr,exitCode:run.status};}
async function sweepNoRetain(){if(!retain&&work){for(const name of ['requirement.md','input/requirement.md','input/cleaned.md'])await fs.rm(path.join(work,name),{force:true});await fs.rm(path.join(work,'input/confirmation-materials'),{recursive:true,force:true});}}
try{
if(!continuityRelease)continuityRelease=await acquireContinuity({stateDir:path.join(project,PRODUCT_STATE_DIR),task:runTaskId,requirement});
// H07 构建前门（第一段）：选项解析／合法性／同修订复用全部在 materialize、build、publish 之前完成。
// 交互态拿不到选择就在这里抛：此时原生构建没起、交付目录没写、published 仍是 false（收尾按 pre-publish 记失败）。
// 选择记录的 task／revision 就是本次运行的那一套：与下面 run／acceptRun／失败记录用的是同一个常量，
// 不在这一处另算一遍（两处各算一次正是修复前写读不同键的成因）。
// 目录走 choiceDirFor(project) 这**一条**约定：过去本入口写 <project>/.yondesign，
// 而 design-flow 把 flowDir 传成 project 根，生产写侧与生产读侧的两个键（目录＋身份）因此从来没相交过。
// 身份再交给门自核一次：受绑时门的键必须与 runtime.binding 的主体逐项相符，不符就在构建前拒。
const diagramTaskId = runTaskId;
const readDiagramInput = async (rel, label) => { if (!rel) throw Error('plan.businessFlowDiagram 缺少 ' + label); return fs.readFile(path.resolve(path.dirname(planFile), rel), 'utf8').catch(error => { throw Error('读取' + label + '失败: ' + error.message); }); };
const diagramDecision = await resolveBusinessFlowDiagramChoice({ argv: args, plan, fs, dir: choiceDirFor(project), legacyDirs: legacyChoiceDirsFor(project), taskId: diagramTaskId, revision: runRevision, interactive: Boolean(process.stdin.isTTY), readInput: readDiagramInput, planDirectory: path.dirname(planFile), identity: { source: entryIdentity.source, taskId: entryIdentity.taskId, revision: entryIdentity.revision, attemptId: entryIdentity.attemptId } });
if(plan.businessFlowDiagram?.sourceQuote&&diagramDecision.choice!==plan.businessFlowDiagram.choice)throw Error('业务流程图实际选择与需求依据的选择不一致');
const staleRules=suggestions.memory?.unavailableRules||[];const knownRules=new Set([...(suggestions.memory?.rules||[]).map(rule=>rule.id),...staleRules.map(rule=>rule.id)]);for(const decision of plan.memoryReview?.rules||[])if(!knownRules.has(decision.id))throw Error('Project rule reference not found: '+decision.id);
for(const rule of staleRules){const decision=plan.memoryReview?.rules?.find(item=>item.id===rule.id);if(!decision||decision.decision!=='acknowledge-stale'||!decision.reason?.trim())throw Error('Acknowledge stale project rule in plan.memoryReview, or re-baseline it with: node scripts/memory.mjs prune --root <project> --rule '+rule.id.replace(/^rule:/,'')+' — pending: '+rule.id);}
for(const rule of suggestions.memory?.rules||[]){const decision=plan.memoryReview?.rules?.find(item=>item.id===rule.id);if(!decision||!['apply','not-applicable'].includes(decision.decision)||!decision.reason?.trim())throw Error('Review retrieved project rule before generation: '+rule.id);}
if(plan.deliveryReviewParent&&!retain)throw Error('Scoped artifact delivery requires retained parent and original materials');
const pendingItems=plan.requirementCoverage?.unimplemented||[];const partialPreview=flags.has('--partial-preview');if(partialPreview&&plan.requirementAttestation?.delivered!=='PARTIAL')throw Error('部分原型预览须声明 PARTIAL');if(plan.terminal==='pc'&&pendingItems.length){await recordUnimplemented({stateDir:path.join(project,PRODUCT_STATE_DIR),task:runTaskId,requirement,planBytes,items:pendingItems,runId});if(!partialPreview)throw Error('需求仍有未实现项，不能作为完整交付生成：'+(retain?pendingItems.map(item=>item.sourceQuote||'未注明需求').join('；'):'本次关闭需求留存，未展示需求原文'));}
const coverageAuditResolution=await resolveCoverageAudit({plan,planFile,source:requirement,memoryRoot:project});
let coverageAuditMode=coverageAuditResolution.mode;
let coverageWaiverProof=null,coverageWaiverFailure=null;
let coverageAuditOrigin=null;
// 未登记的旧计划：可以出包，但档位与来历必须写进回执（UNAUDITED + LEGACY_UNREGISTERED），
// 认证侧据此一律拒签；这不同于「说了新合同却没登记」，后者仍然被拒。
if(coverageAuditMode==='UNAUDITED_LEGACY'){coverageAuditMode='UNAUDITED';coverageAuditOrigin='UNVERIFIED_LEGACY_SHAPE';}
if(coverageAuditMode==='NOT_REQUIRED'){
 if(!flags.has('--coverage-audit-unaudited'))throw Error('这份 PC 正式计划没有逐句需求归属：先跑 node scripts/requirement-plan.mjs recommend --requirement <需求文件> --terminal pc --memory <项目目录>（它会登记本次需求摘要），或在计划里写 coverageWaiver 指向盘上可核验的既往交付（file+manifestSha256）。跳过 recommend 不会被当成旧计划；确要按未审计出包必须显式传 --coverage-audit-unaudited。');
 coverageAuditMode='UNAUDITED';coverageAuditOrigin='EXPLICIT_FLAG';
}
result=await materialize(planFile,path.join(work,'input'),{memoryRoot:project,previewSentenceAudit:partialPreview});
if(plan.terminal==='pc'){let confirmationEvidence=[];if(plan.requiredRuleWithdrawals?.length){const confirmations=JSON.parse(await fs.readFile(path.join(work,'input','user-confirmations.json'),'utf8'));confirmationEvidence=confirmations.confirmations||[];}const continuity=await inspectRequiredRuleContinuity({stateDir:path.join(project,PRODUCT_STATE_DIR),work,source:requirement,plan,requirementSha256:result.requirementSha256,confirmationEvidence});result.requiredRuleAudit.continuity=continuity;if(continuity.removed.length){result.requiredRuleAudit.status='NEEDS_REVIEW';result.requiredRuleAudit.problems.push(...continuity.removed.map(x=>'既往字段探针被移除，须核对原文及处理：'+x.page+'.'+x.field));}}
if(coverageAuditMode==='WAIVED'){try{coverageWaiverProof=assertWaiverIdentity({evidence:{production:{requirementSha256:coverageAuditResolution.waiver.priorRequirementSha256,instanceSha256:coverageAuditResolution.waiver.priorInstanceSha256}},requirementSha256:result.requirementSha256,instanceSha256:result.instanceSha256,priorFile:coverageAuditResolution.waiver.priorDelivery});}catch(waiverError){if(!flags.has('--coverage-audit-unaudited'))throw waiverError;coverageAuditMode='UNAUDITED';coverageWaiverFailure=waiverError.message;}}instance=JSON.parse(await fs.readFile(path.join(work,'input/instance.json'),'utf8'));temp=await fs.mkdtemp(path.join(os.tmpdir(),PRODUCT_ID+'-native-'));const native=path.join(temp,'site'),pc=plan.terminal==='pc';
const closure=await loadProductAdapter(plan.terminal);const adapter=closure.adapter;const templateBaseline=assertTemplateBaseline({terminal:plan.terminal,adapterFile:closure.adapterFile,builder:adapter.builder,lockFile:path.join(FAMILY_ROOT,TEMPLATE_BASELINE_LOCK_FILE)});skill=closure.root;
if(destination===skill||destination.startsWith(skill+path.sep)||skill.startsWith(destination+path.sep))throw Error('输出目录与本次产品闭包根（'+skill+'）互相覆盖，拒绝写入：交付必须落在项目目录下的独立路径');
let log,check,verificationRecord,referenceFidelity=null;
// Keep the delivery's declared completeness visible and bound to its manifest.
// Build PASS / STRICT only describe execution and attribution, not full semantics.
async function annotateUsageIntent(out){
 if(!usageIntent)return;
 const manifestFile=path.join(out,'delivery-manifest.json'),manifest=JSON.parse(await fs.readFile(manifestFile,'utf8'));
 const actualFrame=manifest.frame==='workbench-home'?'workbench':manifest.frame;
 if(actualFrame!==usageIntent.frame)throw Error('USAGE_INTENT_INVALID: generated delivery frame contradicts usageIntent');
 if(result.requirementSha256!==usageIntent.requirementSha256)throw Error('USAGE_INTENT_INVALID: materialized requirement changed after intent validation');
 if(!manifest.production&&plan.deliveryProfile===REFERENCE_FIDELITY_PROFILE)manifest.production={requirementSha256:result.requirementSha256,instanceSha256:result.instanceSha256,binding:'materialized-source'};
 if(manifest.production?.requirementSha256!==usageIntent.requirementSha256)throw Error('USAGE_INTENT_INVALID: generated delivery does not bind the assessed requirement');
 manifest.usageIntent=usageIntent;
 await fs.writeFile(manifestFile,JSON.stringify(manifest,null,2)+'\n');
}
async function annotateCompletion(out){
 const item=plan.requirementAttestation;if(!item)return;
 const scope=result.deliveryReviewScope;
 const manifestFile=path.join(out,'delivery-manifest.json'),manifest=JSON.parse(await fs.readFile(manifestFile,'utf8'));
 if(!Array.isArray(manifest.files)||!manifest.hashes||typeof manifest.hashes!=='object')throw Error('交付清单缺少文件和摘要，无法绑定需求完成度');
 const f=path.join(out,'DELIVERY.md');let text;try{text=await fs.readFile(f,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;text='# 交付说明\n';}
 const reason=item.delivered==='PARTIAL'?(retain?String(item.reason):'此回执和交付说明不展示缺项原因；运行计划仍可能保留，请按需审查。'):'';
 const previewDisclosure=partialPreview?'\n## 部分原型预览：未完成\n\n本次未全面逐句核对需求，页面仅用于讨论，不能作为完整交付。以下为计划登记的未实现项，未登记不代表全部实现。\n\n'+(retain?pendingItems.map(x=>'- '+x.sourceQuote+'：'+x.reason).join('\n'):'本次选择不留存，未在此展示缺项内容。')+'\n':'';
 const scopedDisclosure=scope?'\n## 本产物职责范围\n\n- 产物：'+scope.artifactScope+'；'+item.delivered+' 仅适用于下列本产物职责。\n- 母计划声明：'+scope.parentAttestation.delivered+'；原理由：'+(scope.parentAttestation.reason||'未提供')+'\n- 本产物声明理由：'+scope.artifactAttestation.reason+'\n- 批次整体完成度：NOT_ASSESSED；生成与范围核验不构成操作验收。\n- 外部职责不计作本文件已交付。\n\n### 本产物承担\n\n'+scope.required.map(row=>'- 第 '+row.lineNumber+' 行，UTF-16 ['+row.start+', '+row.end+')：'+row.sourceQuote).join('\n')+'\n\n### 外部职责\n\n'+scope.externalResponsibilities.map(row=>'- 第 '+row.lineNumber+' 行，UTF-16 ['+row.start+', '+row.end+')：'+row.sourceQuote).join('\n')+'\n':'';
 const note=scopedDisclosure+previewDisclosure+'\n## 需求完成度\n\n- 声明：'+item.delivered+'；构建通过与严格归属不等于全部业务规则已实现。\n'+(reason?'\n以下是构建前计划填写的自述，并非构建后验证结论；其中关于生成、测试或交付的表述须另以本次证据核验。\n\n缺项说明：\n\n'+reason.split(/\r?\n/).map(line=>'> '+line).join('\n')+'\n':'');
 await fs.writeFile(f,text+note);if(!manifest.files.includes('DELIVERY.md'))manifest.files.push('DELIVERY.md');manifest.files.sort();manifest.hashes['DELIVERY.md']=crypto.createHash('sha256').update(await fs.readFile(f)).digest('hex');
 await fs.writeFile(manifestFile,JSON.stringify(manifest,null,2)+'\n');
 if(plan.deliveryProfile===REFERENCE_FIDELITY_PROFILE){const files=[...manifest.files,'delivery-manifest.json'];const bytes=(await Promise.all(files.map(file=>fs.stat(path.join(out,file))))).reduce((sum,stat)=>sum+stat.size,0);if(files.length>2000||bytes>30000000)throw Error('需求完成度说明使参考交付超出文件数或体积上限');}
}
if(plan.deliveryProfile===REFERENCE_FIDELITY_PROFILE){
  referenceFidelity=await createReferenceFidelityDelivery({root:INSTALL_BOUNDARY,out:native,plan,instance,detailEditReviews:result.detailEditReviews});
  log={command:['reference-fidelity',referenceFidelity.baseline.demo],status:'PASS',stdout:'受控正式 Demo 闭包已实例化',stderr:'',exitCode:0,templateBaseline,referenceFidelity};
  await annotateUsageIntent(native);
  await annotateCompletion(native);
  check=await verifyReferenceFidelityDelivery(native);
  verificationRecord={...check,generator:PRODUCT_ID+'/reference-fidelity',checks:check.checks||verifierChecks(check),kind:'reference-fidelity-closure-verification',visualParity:'NOT_REQUESTED'};
}else{
  timingPhase(timingFile,'native-build');
  log=execute([process.execPath,path.join(skill,adapter.builder),...adapter.buildArgs({instance:path.join(work,'input/instance.json'),out:native})]);
  log.templateBaseline=templateBaseline;
  if(log.status!=='PASS')throw Error('Native build failed: '+log.stderr);
  if(plan.layout){if(!adapter.compose)throw Error('受控布局组合（plan.layout）目前只有 '+plan.terminal+' 适配器支持；该终端不提供 composition');await (await adapter.compose())(native,path.join(work,'input/layout-plan.json'),path.join(work,'input/instance.json'));}
  await annotateUsageIntent(native);
  await annotateCompletion(native);
  timingPhase(timingFile,'resource-verification');
  check=execute(['bash',path.join(skill,adapter.verifier),native],work);
  /* 静态校验跳的 cwd 用本次 run 目录：bash 的 here-doc 临时文件跟着进程 cwd 的可写性落（本批实测），而 verify.sh 收的是 native 绝对路径且自己 cd+pwd，形状不变；构建跳与浏览器跳仍用 skill */
  verificationRecord={...check,generator:PRODUCT_ID+'/'+adapter.verifierLabel,checks:verifierChecks(check),kind:'build-and-resource-verification',visualParity:'NOT_REQUESTED'};
}
await fs.writeFile(path.join(work,'build.json'),JSON.stringify(log,null,2));
await fs.writeFile(path.join(work,'verification.json'),JSON.stringify(verificationRecord,null,2));
if(check.status!=='PASS')throw Error('Delivery verification failed: '+check.stdout+check.stderr);
const publisher=await adapter.output();
output=await publisher.prepareOutput(destination,path.join(skill,adapter.productRoot));
await fs.cp(native,output.stage,{recursive:true});
// The map is emitted by the actual product builder, then its run-specific
// plan/baseline inputs are recorded while this is still the immutable staging
// directory.  A flow checkpoint can therefore never claim a different page
// set than the directory about to be published.
const pageContext=await prepareBusinessFlowPageContext({
  delivery:output.stage,
  planSha256:crypto.createHash('sha256').update(planBytes).digest('hex'),
  templateBaselineSha256:templateBaseline.baselineSha256,
  diagramChoice:diagramDecision.choice,
});
if(diagramDecision.choice==='generate')timingPhase(timingFile,'business-flow-diagram');
let diagramStage=await executeBusinessFlowDiagramStage({decision:diagramDecision,plan,project,checkpoint,readDiagramInput,pageContext,planDirectory:path.dirname(planFile)});
if(diagramDecision.choice==='generate')timingEvent(timingFile,'note',{stage:'business-flow-diagram',event:'stage-finished',status:diagramStage.status,diagramInvoked:diagramStage.diagramInvoked});
runtime?.publicationPrepared({stage:output.stage,destination});
timingPhase(timingFile,'publish-local-artifacts');
const publication=await publisher.publishOutput(output);
published=true;
runtime?.publicationCommitted();
const publishedManifestSha256=crypto.createHash('sha256').update(await fs.readFile(path.join(destination,'delivery-manifest.json'))).digest('hex');
if(pageContext&&publishedManifestSha256!==pageContext.manifestSha256){
  diagramStage={...diagramStage,status:'STALE',reason:'流程图页面合同绑定的交付清单在发布后发生变化，不能报告为当前交付',publishedManifestSha256};
}
// A source checkpoint is not a clickable flow: export and verify navigation separately.
let navigationDelivery=null;
if(diagramDecision.choice==='generate'&&diagramStage.status==='COMPLETED'){
  timingPhase(timingFile,'business-flow-navigation');
  try {
    const {executeNavigationDelivery}=await import('../lib/diagram-navigation-delivery.mjs');
    navigationDelivery=await executeNavigationDelivery({decision:diagramDecision,project,diagramId:diagramStage.diagramId,sourceRevision:diagramStage.sourceRevision,destination});
  } catch(error) {
    navigationDelivery={status:'NOT_DELIVERED',reason:'流程图导航组件不可用：'+String(error?.message??error)};
  }
  timingEvent(timingFile,'note',{stage:'business-flow-navigation',event:'stage-finished',status:navigationDelivery.status});
  if(navigationDelivery.status!=='DELIVERED')console.error('['+PRODUCT_ID+'] '+(navigationDelivery.reason||'流程图导航未交付'));
}
let browser=null,returnLandingVerified=false;
if(flags.has('--browser')){
  timingPhase(timingFile,'browser-'+browserProfile);
  const reportFile=path.join(work,'browser-acceptance.json');
  // D6: the delivery is already published and hash-protected, so a visual or interaction
  // defect is evidence to keep, not a reason to destroy the artefact.
  const browserRunId=crypto.randomUUID();
  const outcome=execute([process.execPath,path.join(FAMILY_ROOT,'browser/runner.mjs'),destination,'--profile',browserProfile,'--out',work,'--run-id',browserRunId]);
  finishBrowserRun({outcome:{status:outcome.exitCode,signal:null},reportFile,previous:null,gate:true,profile:browserProfile,delivery:destination,expectedRunId:browserRunId});
  let report=null;try{report=JSON.parse(await fs.readFile(reportFile,'utf8'));}catch{}
  returnLandingVerified=(result.returnScopeAudit?.declaredPages||[]).every(key=>{const found=(report?.browser?.results||[]).filter(row=>row.id==='sequence-return-landing'&&row.page===key);return found.length>0&&found.every(row=>row.status==='PASS');});
  browser={status:report?report.status:'ENGINE_UNAVAILABLE',aborted:report?.code==='RUNNER_ABORTED',profile:browserProfile,exitCode:outcome.exitCode,
    code:report?.code??null,executionStatus:report?.browser?.status??'NOT_RUN',engine:report?.engine??null,nextAction:report?.nextAction??null,recovery:report?.recovery??null,
    evidence:path.relative(project,reportFile),sha256:null,
    failures:(report&&report.failures)||[]};
  // The report is the single artefact consumers read, so carry the static verdict into it too.
  try{const written=JSON.parse(await fs.readFile(reportFile,'utf8'));written.static={status:check.status,generator:verificationRecord.generator,checks:verificationRecord.checks};await fs.writeFile(reportFile,JSON.stringify(written,null,2));browser.sha256=crypto.createHash('sha256').update(await fs.readFile(reportFile)).digest('hex');}catch{}
  // Browser interaction checks do not compare the output against the laboratory reference.
  verificationRecord.visualParity='NOT_RUN';
  verificationRecord.browserAcceptance={status:browser.status,profile:browserProfile,evidence:browser.evidence,sha256:browser.sha256,code:browser.code,executionStatus:browser.executionStatus,exitCode:browser.exitCode,nextAction:browser.nextAction,recovery:browser.recovery};
  await fs.writeFile(path.join(work,'verification.json'),JSON.stringify(verificationRecord,null,2));
}const run={id:runId,taskId:runTaskId,title:plan.title||plan.name,status:'PASS',work:path.relative(project,work),output:path.relative(project,destination),sources:[snapshotPlan.id].concat(retain?[source.id,snapshotSource.id]:[]),modes:[...new Set([...plan.pages.map(p=>p.kind),...(plan.layout?[plan.layout.recipe]:[])])],components:[...new Set([...Object.values(plan.entities).flatMap(e=>e.fields.map(f=>'field-'+f.type)),...plan.pages.flatMap(p=>p.kind==='tree-list'?['Tree','DataTable']:p.kind==='list'?['DataTable',...(p.query?.length?['SearchForm']:[])]:p.kind==='dashboard'?['Dashboard',...p.config.dashboard.views.flatMap(v=>v.blocks.map(b=>'dashboard-'+b.type))]:p.kind==='workbench'?['Workbench']:p.kind==='mobile-workbench'?['MobileWorkbench',...(p.home.tabs.length>1?['Tabs']:[]),...(p.home.tabs.some(tab=>tab.apps.length)?['AppGrid','AppSearch']:[]),...(['tasks','analytics','finance','opportunities','notices','inbox'].filter(key=>p.home.tabs.some(tab=>Array.isArray(tab[key])?tab[key].length:tab[key])))]:p.kind==='mobile-list-card'?['StandardListCard','SearchBar']:p.kind==='mobile-detail-edit'?['StandardDetailEdit']:['DataForm',...(Object.keys(p.config?.tables||{}).length?[p.kind==='edit'?'EditTable':'DataTable']:[])]),...(plan.layout?plan.layout.bindings.map(b=>b.component||'native-page'):[])])],pages:plan.pages.map(p=>({id:p.key,title:p.title,mode:p.kind,template:instance.pages.find(page=>page.key===p.key).template||p.kind})),issues:[],evidence:[{id:'build',title:'实际构建与交付资源校验',file:path.relative(project,path.join(work,'verification.json'))}]};if(diagramDecision.choice==='generate'&&diagramStage.status!=='COMPLETED'){run.status='FAIL';run.issues=[{id:'business-flow-incomplete',title:'业务流程图未完成',summary:diagramStage.reason||'流程图未完成',status:'open'}];}if(diagramDecision.choice==='generate'&&diagramStage.status==='COMPLETED'&&navigationDelivery?.status!=='DELIVERED'){run.status='BLOCKED';run.navigationDelivery={status:navigationDelivery?.status||'NOT_DELIVERED',reason:navigationDelivery?.reason||'流程图导航未完成'};}if(coverageAuditOrigin==='UNVERIFIED_LEGACY_SHAPE'){run.status='BLOCKED';run.issues.push({id:'unverified-legacy-shape',title:'未经归属审计的计划形态',summary:'仅按字段形态识别，无法证明历史来源，本次结果仅供预览。',status:'open'});}if(partialPreview&&run.status==='PASS')run.status='BLOCKED';await record(project,run);
if(browser){const acceptRun={id:runId+'-browser',taskId:run.taskId,title:(plan.title||plan.name)+' 浏览器验收',status:browser.status==='PASS'?'PASS':'FAIL',work:run.work,output:run.output,sources:run.sources,modes:run.modes,components:run.components,pages:run.pages,
  issues:browser.status==='PASS'?[]:browser.failures.slice(0,12).map((failure,index)=>({id:'browser-'+(failure.code||failure.id)+'-'+(index+1),title:'浏览器验收失败：'+(failure.code||failure.id),summary:[failure.id,failure.page,failure.summary].filter(Boolean).join(' '),status:'open'})),
  evidence:[{id:'browser-acceptance',title:'真浏览器验收（'+browser.profile+' profile）',file:browser.evidence}]};
  if(!browser.sha256){acceptRun.status='FAIL';acceptRun.issues=[{id:'browser-engine-unavailable',title:'浏览器验收未执行',summary:'引擎不可用，未产生任何浏览器断言',status:'open'}];}
  await record(project,acceptRun);}

// H07 图环节第二段已在发布暂存目录上执行：选择由构建前的门定下，
// 页面图合同与最终清单一致才可记为 COMPLETED；失败仍如实留在 receipt。
// 受管投递下（宿主显式声明 YONDESIGN_MEMORY_VIEWS=deferred）只派生普通文件、不发布运行时链接：
// 链接的发布权在宿主收尾，不在受管写根里。变量未设时逐字保持既有行为。
await buildMemory(project,{publishViews:(process.env.PROTOTYPE_BUILDER_MEMORY_VIEWS ?? process.env.BIP_PROTOTYPE_BUILDER_MEMORY_VIEWS)!=='deferred'});
const continuity=await inspectUnimplemented({stateDir:path.join(project,PRODUCT_STATE_DIR),task:runTaskId,requirement,items:plan.requirementCoverage?.unimplemented||[]});
const continuityPending=['NEEDS_REVIEW','UNVERIFIABLE'].includes(continuity.status);
timingPhase(timingFile,'delivery-records');
// FULL scope notes are optional; only retain an explicitly supplied nonempty string.
const fullReasonProvided=plan.requirementAttestation?.delivered==='FULL'&&typeof plan.requirementAttestation.reason==='string'&&plan.requirementAttestation.reason.trim()!=='';
const incompleteReasons=[
    ...(plan.terminal==='pc' && plan.requirementAttestation?.delivered==='PARTIAL' && !partialPreview?[{
      code:'PARTIAL_PREVIEW_NOT_REQUESTED',
      action:'本次计划声明 PARTIAL。确需部分预览时，保留原计划与审查范围，用新的交付、导出和证据路径重新执行正式交付命令并显式添加 --partial-preview。需要完整交付时，先逐条核实需求、解决缺口并由审查者明确签署 FULL，再执行正式交付。'
    }]:[]),
    ...(partialPreview?[{code:'PARTIAL_PROTOTYPE_PREVIEW',action:'仅供 POC 预览，未全面逐句核对需求，未实现项保留在需求完成度说明。'}]:[]),
    ...(coverageAuditOrigin==='UNVERIFIED_LEGACY_SHAPE'?[{code:'UNVERIFIED_LEGACY_SHAPE',action:'计划没有归属登记，仅字段形态似旧版，无法证明历史来源；本次仅供预览，需以新版规则重新审核。'}]:[]),
    ...(continuityPending?[{code:'UNIMPLEMENTED_CONTINUITY_NEEDS_REVIEW',action:'此前声明的缺口已移出清单或记录不可核验；本次仅供预览，须核对规则实际行为。'}]:[]),
    ...(result.returnScopeAudit?.unresolvedPages?.length?[{code:'EDIT_RETURN_SCOPE_NEEDS_REVIEW',pages:result.returnScopeAudit.unresolvedPages,action:'编辑页返回去向的作用域或条件无法可靠判断，请核对原文；不得自动绑定列表。'}]:[]),
    ...(result.returnScopeAudit?.declaredPages?.length&&!returnLandingVerified?[{code:'EDIT_RETURN_BROWSER_NOT_VERIFIED',action:'详情进入编辑后返回列表尚未通过真实浏览器验收；运行 interaction/full 并检查该落点。'}]:[]),
    ...(result.requiredRuleAudit?.status==='NEEDS_REVIEW'?[{code:'REQUIRED_RULE_SCOPE_NEEDS_REVIEW',problems:result.requiredRuleAudit.problems,action:'先核对原文语境及字段配置；确认需改计划后重建，再进行浏览器验收。不得把待审映射当作业务语义已验证。'}]:[]),
    ...(result.requiredRuleAudit?.declaredMappings?.length&&browser?.status!=='PASS'?[{code:'REQUIRED_FIELD_BROWSER_NOT_VERIFIED',action:'已声明字段尚未全部通过真实空值保存验收；先处理其他问题，再验证。'}]:[]),
    ...(browser?.aborted?[{code:'BROWSER_RUNNER_ABORTED',action:'浏览器验收中断，请查看本次验收报告。'}]:[]),
    ...(diagramDecision.choice==='generate'&&diagramStage.status!=='COMPLETED'?[{code:'DIAGRAM_STAGE_INCOMPLETE',action:'查看本次流程图状态及原因。'}]:[]),
    ...(diagramDecision.choice==='generate'&&diagramStage.status==='COMPLETED'&&navigationDelivery?.status!=='DELIVERED'?[{code:'DIAGRAM_NAVIGATION_NOT_DELIVERED',action:navigationDelivery?.recovery?.summary||'查看本次流程图导航交付状态及原因。',...(navigationDelivery?.recovery?{recovery:navigationDelivery.recovery}:{})}]:[]),
];
const receipt={
  ...(timingFile?{timing:{file:timingFile,...readTimeline(timingFile)}}:{}),
  schemaVersion:PRODUCT_ID+'.produce-receipt/v1',
  usageIntent,usageIntentStatus:usageIntent?'RESOLVED':'LEGACY_UNASSESSED',
  ...(usageIntent?{deliveryExport:{status:'NOT_RUN',required:true,format:usageIntent.deliveryFormat,sourceDirectory:destination,entry:usageIntent.deliveryFormat==='split-files'?'scripts/export-code.mjs':'scripts/export-static.mjs',note:'Native resources are prepared; run the declared exporter before handing over the requested format.'}}:{}),
  ...(result.deliveryReviewScope?{deliveryReviewScope:result.deliveryReviewScope}:{}),
  product:{id:PRODUCT_ID,displayName:PRODUCT_DISPLAY_NAME,legacyReadCompat:['bip-prototype-builder','yondesign','smartbuilder']},
  returnScopeAudit:{...result.returnScopeAudit,browserStatus:result.returnScopeAudit?.declaredPages?.length?(returnLandingVerified?'PASS':'NOT_VERIFIED'):'NOT_DECLARED'},
  status:incompleteReasons.length?'INCOMPLETE':'PASS',
  executionBlockers:[...(flags.has('--browser-gate')&&browser&&browser.status!=='PASS'?[browserUnavailableBlocker(browser)||{code:'BROWSER_GATE_NOT_PASSED',browserStatus:browser.status,action:'浏览器验收未通过，请检查本次报告；构建回执状态不代表浏览器通过。'}]:[])],
  unimplementedContinuity:{...continuity,note:'仅核对本地摘要，不能认证作者；规则缺口变更未完成行为验收。旧版无绑定记录不可追认。'},
  incompleteReasons,
  ...(partialPreview?{partialPreview:{status:'READY',count:pendingItems.length,unimplemented:retain?pendingItems:[],note:retain?'缺口来源于计划声明，需实际验收。':'不留存模式：缺口原文未写入回执。'}}:{}),
  statusScope:'构建与资源验证状态，不代表需求完整或业务语义已验证；完成度与原因是构建前计划自述，并非执行后验证结论',
  ...(plan.requirementAttestation?{requirementAttestation:{delivered:plan.requirementAttestation.delivered,...(result.deliveryReviewScope?{scope:'ARTIFACT',artifact:result.deliveryReviewScope.artifactScope}:{}),...((plan.requirementAttestation.delivered==='PARTIAL'||fullReasonProvided)?{reason:retain?String(plan.requirementAttestation.reason):null,reasonOrigin:'PREBUILD_PLAN_DECLARATION',reasonVerification:'NOT_VERIFIED',reasonNotice:'构建前计划填写的自述；有关生成、测试或交付的表述须另以本次证据核验。',reasonRetention:retain?'retained':'not-retained',...(!retain?{reasonRetentionScope:'receipt-and-delivery-note'}:{})}:{})}}:{}),
  diagramStage,
  navigationDelivery,
  businessFlowInputs:pageContext?.pageGraph??null,
  warnings:[
    ...(continuityPending?[{code:'UNIMPLEMENTED_CONTINUITY_NEEDS_REVIEW',message:'历史缺口未获得规则级行为验证；不得仅因引文登记而称完整。'}]:[]),
    ...(result.requiredRuleAudit?.status==='NEEDS_REVIEW'?[{code:'REQUIRED_RULE_SCOPE_NEEDS_REVIEW',message:'原始需求中的字段规则及语义未经独立核验；产物可预览但交付不完整。'}]:[]),
    ...(result.requiredRuleAudit?.declaredMappings?.length&&browser?.status!=='PASS'?[{code:'REQUIRED_FIELD_BROWSER_NOT_VERIFIED',message:'已声明必填字段尚未全部通过真实空值保存验收；交付不完整。'}]:[]),
    ...(plan.requirementAttestation?.delivered==='PARTIAL'?[{code:'REQUIREMENT_DELIVERY_PARTIAL',message:retain?'构建前计划自述，未经执行后验证：'+String(plan.requirementAttestation.reason):'需求声明部分完成；原因是构建前计划自述，未经执行后验证。此回执和交付说明不展示原因，运行计划仍可能保留，请按需审查。'}]:[]),
    {code:'SOURCE_AUTHENTICATION_UNVERIFIED',message:'仅核对材料字节与引文，未认证输入或追加确认是否来自用户；通过审核不等于来源身份已认证。'},
    ...publication.warnings,
    ...(['NOT_COMPLETED','NOT_SPECIFIED','STALE'].includes(diagramStage.status)?[{code:'DIAGRAM_STAGE_'+diagramStage.status,message:diagramStage.reason??'业务流程图环节未完成'}]:[]),
    ...(coverageAuditMode!=='UNAUDITED'?[]:[{code:'COVERAGE_NOT_AUDITED',message:coverageAuditOrigin==='UNVERIFIED_LEGACY_SHAPE'?'计划未登记归属，仅字段形态似旧版，无法证明历史来源；本次仅供预览，不得视为完成或已认证':'本次交付未做逐句需求归属（显式 --coverage-audit-unaudited）；verify.mjs --coverage-audit 会拒绝为它签发认证'},...(coverageAuditOrigin==='UNVERIFIED_LEGACY_SHAPE'?[{code:'COVERAGE_UNVERIFIED_LEGACY_SHAPE',message:'字段形态不能证明历史来源；本次仅供预览，需人工审核。'}]:[])]),
    ...(coverageWaiverFailure?[{code:'COVERAGE_WAIVER_UNPROVEN',message:coverageWaiverFailure}]:[]),
    ...staleRules.map(rule=>({code:'STALE_PROJECT_RULE',path:rule.id,message:'rule evidence is stale; acknowledged in plan.memoryReview'})),
    ...(retain?[]:[{code:'REQUIREMENT_NOT_RETAINED',message:'本次未保存独立需求原文快照及其注册摘要；计划、实例、流程和既有资料仍可能包含引文或业务数据，外发前须审查。历史引证不能完整复核（quoteAudit=NOT_VERIFIABLE）'}]),
    ...(diagramStage.status==='NOT_COMPLETED'?[{code:'DIAGRAM_STAGE_NOT_COMPLETED',message:diagramStage.reason}]:[]),
    // 图稿来源依据：只有真在盘上比过字节才允许被读成"来源已核"。其余三档各自具名，不静默省略——
    // 省略会被下游读成"没问题"，那正是本次要修的形状。机械相符≠业务语义已认证。
    ...(diagramStage.choice!=='generate'||diagramStage.status!=='COMPLETED'||diagramStage.sourceProvenance?.status==='VERIFIED'?[]:
      [{code:'DIAGRAM_SOURCES_'+(diagramStage.sourceProvenance?.status ?? 'NOT_MEASURED').replace(/-/g,'_'),
        message:`图稿来源依据未核过（档位 ${diagramStage.sourceProvenance?.status ?? 'ABSENT'}，声明 ${diagramStage.sourceProvenance?.declared ?? 0} 条、核过 ${diagramStage.sourceProvenance?.verified ?? 0} 条）：${(diagramStage.sourceProvenance?.entries ?? []).filter(e=>e.status!=='VERIFIED').map(e=>e.id+'→'+e.status).join('；')||diagramStage.sourceProvenance?.note||''}——图形/绑定/字节核验照旧有效，但不得据此声称图稿的取材依据已验证（机械相符也不等于业务语义已认证）`}]),
    ...(diagramStage.status==='STALE'?[{code:'DIAGRAM_STAGE_STALE',message:diagramStage.reason??'流程图页面合同已过期'}]:[]),
    ...(diagramDecision.choice==='generate'&&diagramStage.status==='COMPLETED'&&navigationDelivery?.status!=='DELIVERED'?[{code:'DIAGRAM_NAVIGATION_NOT_DELIVERED',message:navigationDelivery?.reason||'流程图导航未完成'}]:[]),
  ],
  sourceAuthentication:{status:'UNVERIFIED',note:'仅核对材料字节和引文，未认证输入或追加确认的用户身份；同权限文件与摘要不能证明来源'},
  retention:retain?{requirement:'retained',quoteAudit:'VERIFIABLE',provenance:PRODUCT_STATE_DIR+'/PROVENANCE.md'}:{requirement:'not-retained',requirementScope:'independent-requirement-snapshot-and-registration-excerpt',quoteAudit:'NOT_VERIFIABLE',provenance:PRODUCT_STATE_DIR+'/PROVENANCE.md'},
  scope:browser?'reviewed native generation, resource verification and browser acceptance ('+browser.status+')':'reviewed native generation and resource verification; browser acceptance still required',
  runId,work,receiptFile:path.join(work,'receipt.json'),output:destination,
  ...(browser?{browserAcceptance:{status:browser.status,profile:browser.profile,evidence:browser.evidence,sha256:browser.sha256,code:browser.code,executionStatus:browser.executionStatus,exitCode:browser.exitCode,nextAction:browser.nextAction,recovery:browser.recovery}}:{}),
  materialization:result,coverageAudit:partialPreview?'UNAUDITED':coverageAuditMode,coverageAuditOrigin:partialPreview?'POC_PREVIEW_NOT_FULLY_REVIEWED':coverageAuditOrigin??(coverageAuditMode==='STRICT'?'RECOMMEND_REGISTERED':coverageAuditMode==='WAIVED'?'COVERAGE_WAIVER':null),...(coverageAuditResolution.waiver?{coverageWaiver:{priorDelivery:coverageAuditResolution.waiver.priorDelivery,priorRequirementSha256:coverageAuditResolution.waiver.priorRequirementSha256,priorInstanceSha256:coverageAuditResolution.waiver.priorInstanceSha256,manifestSha256:coverageAuditResolution.waiver.manifestSha256,...(coverageWaiverFailure?{proof:'UNPROVEN',reason:coverageWaiverFailure}:{proven:true})}}:{}),memory:path.join(project,'memory'),templateBaseline,manifestSha256:publishedManifestSha256,
};
await fs.mkdir(documentRoot,{recursive:true});const documentRootStat=await fs.lstat(documentRoot);if(!documentRootStat.isDirectory()||documentRootStat.isSymbolicLink())throw Error('交付资料位置不是普通目录：'+documentRoot);
receipt.documents=await writeDeliveryDocuments({docsDir:documentDirectory,projectDir:project,deliveryDir:destination,receiptPath:path.join(work,'receipt.json'),planPath:path.join(work,'plan.json'),requirementPath:path.join(work,'requirement.md'),plan,requirement,planBytes,receipt,manifestSha256:publishedManifestSha256,retain});
await fs.writeFile(path.join(work,'receipt.json'),JSON.stringify(receipt,null,2));
if((receipt.status==='INCOMPLETE'&&!partialPreview)||(flags.has('--browser-gate')&&browser&&browser.status!=='PASS')||(partialPreview&&diagramDecision.choice==='generate'&&(diagramStage.status!=='COMPLETED'||navigationDelivery?.status!=='DELIVERED')))process.exitCode=1;
await sweepNoRetain();
try{await recordProductionReuse(reuseContext,receipt,process.exitCode??0);}catch(error){console.error('[PRODUCTION-REUSE-NOT-RECORDED] '+error.message);}
if(continuityRelease){await continuityRelease();continuityRelease=null;}
runtime?.complete({exitCode:process.exitCode??0,receiptFile:path.join(work,'receipt.json'),legacyRunId:runId});
console.log(JSON.stringify(receipt,null,2));}
catch(error){const evidenceName=published?'receipt.json':'failure.json';
await reportUncovered(error,{work,runId,retain,source:requirement});
const persistedFailureMessage=!retain&&Array.isArray(error.uncoveredRequirementSentences)?'STRICT 逐句需求归属校验未通过；未核销 '+error.uncoveredRequirementSentences.length+' 句。本次诊断清单仅在标准错误中显示（不留档模式）。':error.message;
await fs.writeFile(path.join(work,evidenceName),JSON.stringify({schemaVersion:PRODUCT_ID+'.produce-failure/v1',product:{id:PRODUCT_ID,displayName:PRODUCT_DISPLAY_NAME},generator:PRODUCT_ID+'/produce',checks:[{name:'produce',status:'FAIL',stage:published?'post-publish':'pre-publish'}],...(published?{status:'PUBLISHED_WITH_RECORDING_FAILURE',output:destination,runId,message:error.message,note:'交付已发布且未回滚；失败发生在发布之后的记录或记忆环节'}:{status:'FAIL',runId,message:persistedFailureMessage})},null,2)).catch(()=>{});
if(published)console.error('['+PRODUCT_ID+'] 交付已发布，但记录/记忆环节失败：'+JSON.stringify({output:destination,message:error.message}));
await record(project,{id:runId,taskId:runTaskId,title:plan.title||plan.name,status:'FAIL',sources:[snapshotPlan.id].concat(retain?[source.id,snapshotSource.id]:[]),modes:[],components:[],pages:[],issues:[{id:published?'recording-failed':'generation-failed',title:published?'交付已发布但记录未完成':'生成未完成',summary:persistedFailureMessage,status:'open'}],evidence:[{id:'failure',title:published?'发布后记录失败':'生成失败记录',file:path.relative(project,path.join(work,evidenceName))}]}).catch(()=>{});await buildMemory(project,{publishViews:(process.env.PROTOTYPE_BUILDER_MEMORY_VIEWS ?? process.env.BIP_PROTOTYPE_BUILDER_MEMORY_VIEWS)!=='deferred'}).catch(()=>{});
if(runtime){try{runtime.complete({exitCode:1,receiptFile:path.join(work,evidenceName),legacyRunId:runId});}catch{console.error('['+PRODUCT_ID+'] 失败回执未能写入RunStore；保留本地失败证据。');}}
throw error;}
finally{
  // Quote validation, the native build and compose all read the requirement copy, so the
  // no-retain sweep runs last: the project keeps checksums and dispositions but no prose.
  try{await sweepNoRetain();}catch(error){console.error('['+PRODUCT_ID+'] 需求留存清理失败：'+String(error.message||error));}
  for(const directory of [output?.stage,temp].filter(Boolean)) {
    try { await fs.rm(directory,{recursive:true,force:true}); }
    catch(error) { console.warn('['+PRODUCT_ID+'] Temporary directory cleanup failed:',JSON.stringify({code:error.code||'TEMP_CLEANUP_FAILED',path:directory,message:error.message})); }
  }
}
}finally{
 if(continuityRelease)try{await continuityRelease();}catch(error){console.error('['+PRODUCT_ID+'] 连续性锁释放失败；保留锁并核实旧进程：'+String(error.message||error));}
}
}
beginProductionTiming(timingFile);
await produce();

