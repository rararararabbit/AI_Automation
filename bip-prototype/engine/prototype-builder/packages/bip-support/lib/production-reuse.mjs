// Reuse is local byte continuity, not new generation or business acceptance.
// Keep the original receipt immutable; a missing flow gets its own continuation run.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {FAMILY_ROOT,INSTALL_BOUNDARY} from './runtime-home.mjs';
import {loadProductAdapter} from './product-runtime.mjs';
import {assertTemplateBaseline,TEMPLATE_BASELINE_LOCK_FILE} from './template-baseline-lock.mjs';
import {PRODUCT_ID,PRODUCT_STATE_DIR} from '../../core/src/product-identity.mjs';
import {resolveRequirementPath,resolveCoverageAudit} from '../scripts/requirement-plan.mjs';
import {resolveLocalResources,resourceDigest} from './diagram-local-resources.mjs';
import {inspectUnimplemented} from './unimplemented-continuity.mjs';
import {choiceDirFor,choiceFileFor,legacyChoiceDirsFor,resolveBusinessFlowDiagramChoice,executeBusinessFlowDiagramStage,verifyBusinessFlowCheckpoint} from './business-flow-diagram-choice.mjs';
import {checkpoint} from './diagram-runtime/store.mjs';
import {validatePageMap,pageMapSha256,createPageGraph} from './page-graph-contract.mjs';
import {writeDeliveryDocuments} from './delivery-documents.mjs';

const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const digest=value=>sha(JSON.stringify(value));
const recordName='production-reuse.json';
const flowCodes=new Set(['DIAGRAM_STAGE_INCOMPLETE','DIAGRAM_NAVIGATION_NOT_DELIVERED']);
const runName=()=> 'run-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomBytes(3).toString('hex');
const fail=(code,message)=>Object.assign(Error(code+': '+message),{code});

async function plainFile(file){
 const st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink())throw fail('PRODUCTION_REUSE_UNVERIFIABLE','需要普通文件：'+file);
 return fs.readFile(file);
}
async function optionalFile(file){try{return await plainFile(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
async function tree(root){
 const st=await fs.lstat(root);if(!st.isDirectory()||st.isSymbolicLink())throw fail('PRODUCTION_REUSE_UNVERIFIABLE','需要普通产物目录：'+root);
 const files=[];let bytes=0;
 async function walk(dir,prefix=''){
  for(const name of (await fs.readdir(dir)).sort()){
   const file=path.join(dir,name),rel=prefix+name,s=await fs.lstat(file);
   if(s.isSymbolicLink())throw fail('PRODUCTION_REUSE_UNVERIFIABLE','产物包含符号链接：'+file);
   if(s.isDirectory())await walk(file,rel+'/');
   else if(s.isFile()){bytes+=s.size;if(files.length>=10000||bytes>150000000)throw fail('PRODUCTION_REUSE_UNVERIFIABLE','产物超过核验范围');files.push({path:rel,bytes:s.size,sha256:sha(await plainFile(file))});}
   else throw fail('PRODUCTION_REUSE_UNVERIFIABLE','产物含非常规成员：'+file);
  }
 }
 await walk(root);return {root,files};
}
async function verifyTree(expected){
 try{const actual=await tree(expected.root);if(digest(actual)!==digest(expected))throw Error('成员集合或字节不同');}
 catch(e){throw fail('PRODUCTION_REUSE_ARTIFACT_CHANGED','原产物缺失或已变，保留现物；请核对后使用新输出目录：'+expected.root+'（'+e.message+'）');}
}
async function emptyOrAbsent(root){try{const st=await fs.lstat(root);return st.isDirectory()&&!st.isSymbolicLink()&&(await fs.readdir(root)).length===0;}catch(e){if(e.code==='ENOENT')return true;throw e;}}

export function productionReuseEligible({plan,flags,options}){
 // These commands request a new trusted attempt or a new browser observation.
 // Waivers and project-rule review have mutable external approval dependencies.
 return plan.terminal==='pc'&&!options['--runtime-binding']&&!flags.has('--browser')&&!flags.has('--browser-gate')
  &&!plan.coverageWaiver&&!plan.memoryReview?.rules?.length&&!plan.requiredRuleProbes?.length&&!plan.requiredRuleWithdrawals?.length;
}

async function diagramConfiguration(project,choice){
 if(choice!=='generate')return null;
 const env=Object.fromEntries(['DRAWIO_BASE_URL','PROTOTYPE_BUILDER_DIAGRAM_CONFIG','PROTOTYPE_BUILDER_DIAGRAM_RUNTIME','BIP_PROTOTYPE_BUILDER_DIAGRAM_RUNTIME','YONDESIGN_DIAGRAM_RUNTIME'].map(k=>[k,process.env[k]??null]));
 const runtime=env.PROTOTYPE_BUILDER_DIAGRAM_RUNTIME??env.BIP_PROTOTYPE_BUILDER_DIAGRAM_RUNTIME??env.YONDESIGN_DIAGRAM_RUNTIME;
 const paths=env.PROTOTYPE_BUILDER_DIAGRAM_CONFIG?[path.resolve(env.PROTOTYPE_BUILDER_DIAGRAM_CONFIG)]:[path.join(project,PRODUCT_STATE_DIR,'diagram-local.json'),path.join(os.homedir(),'.prototype-builder','diagram-local.json')];
 const configurations=[];for(const file of paths){const bytes=await optionalFile(file);configurations.push({file,sha256:bytes?sha(bytes):null});if(bytes)break;}
 let local=null,availability=null;
 try{if(!runtime||!env.DRAWIO_BASE_URL)local=await resolveLocalResources(project);}catch(e){availability={status:'UNAVAILABLE',reason:e.message};}
 let runtimeDigest=null;
 if(runtime)try{runtimeDigest=await resourceDigest(path.resolve(runtime));}catch(e){availability={status:'UNAVAILABLE',reason:e.message};}
 return {environment:env,configurations,runtimeDigest,local:local?{configuration:local.configuration,runtime:local.runtime,runtimeSha256:local.runtimeSha256,editor:local.editor,editorPackage:local.editorPackage,editorSha256:local.editorSha256}:null,availability};
}

export async function createProductionReuseContext({planFile,project,destination,args,options,flags,taskId,revision}){
 const planBytes=await plainFile(planFile),plan=JSON.parse(planBytes);
 if(!productionReuseEligible({plan,flags,options}))return null;
 const requirementFile=await resolveRequirementPath(planFile,plan.requirement),requirementBytes=await plainFile(requirementFile);
 const closure=await loadProductAdapter(plan.terminal),lockFile=path.join(FAMILY_ROOT,TEMPLATE_BASELINE_LOCK_FILE);
 const baseline=assertTemplateBaseline({terminal:plan.terminal,adapterFile:closure.adapterFile,builder:closure.adapter.builder,lockFile});
 const dependencies=[];
 async function input(file){const absolute=path.resolve(file),bytes=await optionalFile(absolute);dependencies.push({file:absolute,sha256:bytes?sha(bytes):null});return bytes;}
 for(const name of ['manifest.yaml','package.json'])await input(path.join(INSTALL_BOUNDARY,name));
 const nodeOptions=process.env.NODE_OPTIONS||'';
 for(const match of nodeOptions.matchAll(/--(?:import|require)(?:=|\s+)(?:"([^"]+)"|'([^']+)'|([^\s]+))/g)){
  const value=match[1]??match[2]??match[3];if(value.startsWith('file:'))await input(new URL(value).pathname);else if(path.isAbsolute(value)||value.startsWith('.'))await input(path.resolve(value));
 }
 if(plan.cleanedRequirement)await input(await resolveRequirementPath(planFile,plan.cleanedRequirement,'plan.cleanedRequirement'));
 for(const c of plan.userConfirmations||[])await input(await resolveRequirementPath(planFile,c.file||plan.requirement,'userConfirmation'));
 let choice=options['--business-flow-diagram']??plan.businessFlowDiagram?.choice??null,recorded=null;
 if(choice===null)for(const dir of [choiceDirFor(project),...legacyChoiceDirsFor(project)]){
  const bytes=await optionalFile(choiceFileFor(dir,{taskId,revision}));if(!bytes)continue;
  const item=JSON.parse(bytes);if(item.taskId===taskId&&Number(item.revision)===Number(revision)){recorded=item;choice=item.choice;break;}
 }
 if(!['generate','skip'].includes(choice))return null;
 const spec=plan.businessFlowDiagram?.xmlFile?plan.businessFlowDiagram:recorded?.inputs;
 if(choice==='generate'&&spec){
  if(spec.xmlFile)await input(path.resolve(path.dirname(planFile),spec.xmlFile));
  if(spec.metadataFile){
   const bytes=await input(path.resolve(path.dirname(planFile),spec.metadataFile));
   if(bytes){let meta;try{meta=JSON.parse(bytes);}catch{}
    for(const item of meta?.sourceInputs||[])if(typeof item.locator==='string'){
     // The checkpoint resolves locators against authored directory and project.
     await input(path.resolve(path.dirname(planFile),item.locator));
     if(path.dirname(planFile)!==project)await input(path.resolve(project,item.locator));
    }
   }
  }
 }
 dependencies.sort((a,b)=>a.file.localeCompare(b.file));
 const coverage=await resolveCoverageAudit({plan,planFile,source:requirementBytes.toString('utf8'),memoryRoot:project});
 const memoryBytes=await optionalFile(path.join(project,'memory/store.json'));
 const memory=memoryBytes?JSON.parse(memoryBytes):{};
 const page={schemaVersion:1,installation:await fs.realpath(INSTALL_BOUNDARY),node:{path:process.execPath,version:process.version},planFile,project,destination,taskId,revision,planSha256:sha(planBytes),requirementFile,requirementSha256:sha(requirementBytes),dependencies,flags:[...flags].sort(),options:Object.fromEntries(Object.keys(options).sort().map(k=>[k,options[k]])),choice,implicitDiagramInput:recorded?.inputs?{...recorded.inputs,capturedAt:undefined}:null,baselineSha256:baseline.baselineSha256,lockSha256:sha(await plainFile(lockFile)),coverage,projectRules:memory.rules||[],environment:Object.fromEntries(['PROTOTYPE_BUILDER_RUNTIME_ROOT','BIP_PROTOTYPE_BUILDER_RUNTIME_ROOT','PROTOTYPE_BUILDER_MEMORY_VIEWS','BIP_PROTOTYPE_BUILDER_MEMORY_VIEWS','TZ','LANG','LC_ALL'].map(k=>[k,process.env[k]??null]))};
 page.node.options=nodeOptions;page.node.arguments=process.execArgv;
 const diagramConfig=await diagramConfiguration(project,choice),pageKey=digest(page),key=digest({pageKey,diagramConfig});
 return {key,pageKey,page,diagramConfig,baseline,plan,planBytes,requirement:requirementBytes.toString('utf8'),requirementFile,planFile,project,destination,flowDestination:destination+'-business-flow',args,options,flags,taskId,revision};
}

async function verifyReceipt(record,context){
 const work=path.join(context.project,PRODUCT_STATE_DIR,record.runId),file=path.join(work,'receipt.json');
 if(!/^run-[0-9TZ-]+-[a-f0-9]{6}$/.test(record.runId)||record.receiptFile!==file)throw fail('PRODUCTION_REUSE_UNVERIFIABLE','复用记录的运行路径不匹配');
 const stat=await fs.lstat(work);if(!stat.isDirectory()||stat.isSymbolicLink())throw fail('PRODUCTION_REUSE_UNVERIFIABLE','原运行目录不是普通目录');
 const bytes=await plainFile(file);if(sha(bytes)!==record.receiptSha256)throw fail('PRODUCTION_REUSE_RECEIPT_CHANGED','原回执已变化，不复用也不覆盖');
 const receipt=JSON.parse(bytes);
 if(receipt.runId!==record.runId||receipt.output!==context.destination||receipt.work!==work||!['PASS','INCOMPLETE'].includes(receipt.status))throw fail('PRODUCTION_REUSE_UNVERIFIABLE','回执不属于此输出');
 if(receipt.materialization?.planSha256!==context.page.planSha256||receipt.materialization?.requirementSha256!==context.page.requirementSha256)throw fail('PRODUCTION_REUSE_UNVERIFIABLE','回执输入摘要不匹配');
 if(sha(await plainFile(path.join(work,'plan.json')))!==context.page.planSha256)throw fail('PRODUCTION_REUSE_RECEIPT_CHANGED','原运行计划已变化');
 if(record.input?.root!==path.join(work,'input'))throw fail('PRODUCTION_REUSE_UNVERIFIABLE','封存输入目录不匹配');
 await verifyTree(record.input);
 for(const doc of receipt.documents?.files||[])if(sha(await plainFile(path.resolve(context.project,doc.path)))!==doc.sha256)throw fail('PRODUCTION_REUSE_RECEIPT_CHANGED','原交付资料已变化');
 const continuity=await inspectUnimplemented({stateDir:path.join(context.project,PRODUCT_STATE_DIR),task:context.taskId,requirement:context.requirement,items:context.plan.requirementCoverage?.unimplemented||[]});
 if(continuity.status!==receipt.unimplementedContinuity?.status||digest(continuity.pending)!==digest(receipt.unimplementedContinuity?.pending))throw fail('PRODUCTION_REUSE_GOVERNANCE_CHANGED','缺口连续性状态变化，请核对后使用新输出目录');
 return {receipt,receiptBytes:bytes,work};
}

export async function findProductionReuse(context){
 if(!context)return null;
 const state=path.join(context.project,PRODUCT_STATE_DIR);let names;
 try{names=(await fs.readdir(state)).filter(x=>/^run-[0-9TZ-]+-[a-f0-9]{6}$/.test(x)).sort().reverse();}catch(e){if(e.code==='ENOENT')return null;throw e;}
 for(const name of names){
  const file=path.join(state,name,recordName),bytes=await optionalFile(file);if(!bytes)continue;
  let record;try{record=JSON.parse(bytes);}catch{throw fail('PRODUCTION_REUSE_UNVERIFIABLE','复用记录损坏：'+file);}
  if(record.schemaVersion!==1||record.destination!==context.destination)continue;
  if(record.runId!==name||record.pc?.root!==context.destination||record.flow&&record.flow.root!==context.flowDestination||![0,1].includes(record.exitCode))throw fail('PRODUCTION_REUSE_UNVERIFIABLE','复用记录的成员归属或退出码无效');
  if(record.pageKey!==context.pageKey)throw fail('PRODUCTION_REUSE_INPUT_CHANGED','此输出属于其他输入、选项或代码基线；保留原目录，请指定新的 --out');
  const verified=await verifyReceipt(record,context);
  await verifyTree(record.pc);
  const manifest=await plainFile(path.join(context.destination,'delivery-manifest.json'));
  if(sha(manifest)!==verified.receipt.manifestSha256)throw fail('PRODUCTION_REUSE_ARTIFACT_CHANGED','PC清单与原回执不一致');
  const flowMissing=await emptyOrAbsent(context.flowDestination);
  if(record.complete&&record.key===context.key){
   if(context.page.choice==='skip')return {mode:'REUSED',record,...verified};
   if(!flowMissing){await verifyTree(record.flow);return {mode:'REUSED',record,...verified};}
  }
  if(context.page.choice==='generate'&&flowMissing)return {mode:'RESUME_FLOW',record,...verified};
  throw fail(record.key!==context.key?'PRODUCTION_REUSE_CONFIG_CHANGED':'PRODUCTION_REUSE_FLOW_CHANGED','流程图目录非空且不能核对为本次完整产物；保留目录，请使用新的 --out');
 }
 return null;
}

export async function recordProductionReuse(context,receipt,exitCode){
 if(!context||!['PASS','INCOMPLETE'].includes(receipt.status))return;
 const current=await createProductionReuseContext(context);
 if(!current||current.key!==context.key)throw fail('PRODUCTION_REUSE_INPUT_CHANGED','执行期间输入、代码或配置变化，不能登记为可复用');
 const pc=await tree(context.destination),manifest=await plainFile(path.join(context.destination,'delivery-manifest.json'));
 if(sha(manifest)!==receipt.manifestSha256)throw fail('PRODUCTION_REUSE_ARTIFACT_CHANGED','PC清单与本次回执不同');
 if(receipt.materialization?.planSha256!==context.page.planSha256||receipt.materialization?.requirementSha256!==context.page.requirementSha256)throw fail('PRODUCTION_REUSE_UNVERIFIABLE','本次物化输入不匹配');
 const m=JSON.parse(manifest),members=new Map(pc.files.map(f=>[f.path,f]));
 if(!Array.isArray(m.files)||digest([...members.keys()].sort())!==digest([...m.files,'delivery-manifest.json'].sort())||m.files.some(file=>members.get(file)?.sha256!==m.hashes?.[file]))throw fail('PRODUCTION_REUSE_ARTIFACT_CHANGED','PC成员与正式清单不同');
 const complete=context.page.choice==='skip'||receipt.diagramStage?.status==='COMPLETED'&&receipt.navigationDelivery?.status==='DELIVERED';
 const flow=complete&&context.page.choice==='generate'?await tree(context.flowDestination):null;
 if(flow&&receipt.navigationDelivery.output!==context.flowDestination)throw fail('PRODUCTION_REUSE_UNVERIFIABLE','流程图回执输出位置不同');
 if(flow){
  for(const [file,expected] of [['handoff-manifest.json',receipt.navigationDelivery.handoffManifestSha256],['navigation-report.json',receipt.navigationDelivery.navigationReportSha256]])if(sha(await plainFile(path.join(flow.root,file)))!==expected)throw fail('PRODUCTION_REUSE_ARTIFACT_CHANGED','流程图报告或清单不同');
  const {verifyHandoff}=await import('../../../assets/runtime/scripts/diagram/verify.mjs');
  if((await verifyHandoff(flow.root)).status!=='PASS')throw fail('PRODUCTION_REUSE_ARTIFACT_CHANGED','流程图完整性未通过');
 }
 const input=await tree(path.join(receipt.work,'input'));
 const receiptFile=path.join(receipt.work,'receipt.json'),record={schemaVersion:1,createdAt:new Date().toISOString(),scope:'LOCAL_BYTE_CONTINUITY_NOT_NEW_ACCEPTANCE',key:context.key,pageKey:context.pageKey,destination:context.destination,runId:receipt.runId,receiptFile,receiptSha256:sha(await plainFile(receiptFile)),exitCode,complete,pc,flow,input};
 await fs.writeFile(path.join(receipt.work,recordName),JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});
}

function readonlyPageContext(context,receipt,bytes){
 const manifest=JSON.parse(bytes),pageMap=validatePageMap(manifest.pageMap),mapSha=pageMapSha256(pageMap);
 if(mapSha!==manifest.pageMapSha256||manifest.businessFlowInputs?.planSha256!==context.page.planSha256||manifest.businessFlowInputs?.templateBaselineSha256!==context.baseline.baselineSha256||manifest.businessFlowIntent?.choice!=='generate')throw fail('PRODUCTION_REUSE_UNVERIFIABLE','PC页面合同与当前输入不匹配');
 const pageGraph=createPageGraph({planSha256:context.page.planSha256,pageMapSha256:mapSha,templateBaselineSha256:context.baseline.baselineSha256,deliveryManifestSha256:sha(bytes),pageMap});
 if(digest(pageGraph)!==digest(receipt.businessFlowInputs))throw fail('PRODUCTION_REUSE_UNVERIFIABLE','原回执页面合同不匹配');
 return {delivery:context.destination,manifestFile:path.join(context.destination,'delivery-manifest.json'),manifestSha256:sha(bytes),pageMap,pageGraph};
}

export async function resumeProductionFlow(context,found){
 // Called under the same continuity lock as normal production. Never write PC.
 if(found.mode!=='RESUME_FLOW'||!await emptyOrAbsent(context.flowDestination))throw fail('PRODUCTION_REUSE_FLOW_CHANGED','仅可继续缺失或空目录中的流程图阶段');
 const {receipt:prior,record}=found,startedAt=new Date().toISOString();
 const pageContext=readonlyPageContext(context,prior,await plainFile(path.join(context.destination,'delivery-manifest.json')));
 const readDiagramInput=async(rel,label)=>{if(!rel)throw Error('plan.businessFlowDiagram 缺少 '+label);return fs.readFile(path.resolve(path.dirname(context.planFile),rel),'utf8');};
 const decision=await resolveBusinessFlowDiagramChoice({argv:context.args,plan:context.plan,fs,dir:choiceDirFor(context.project),legacyDirs:legacyChoiceDirsFor(context.project),taskId:context.taskId,revision:context.revision,interactive:false,readInput:readDiagramInput,planDirectory:path.dirname(context.planFile),identity:{source:'plan-identity',taskId:context.taskId,revision:context.revision,attemptId:null}});
 if(decision.choice!=='generate')throw fail('PRODUCTION_REUSE_INPUT_CHANGED','续作时图选择已变化');
 let diagramStage=prior.diagramStage,sourceReused=false;
 if(diagramStage?.status==='COMPLETED'){
  const checked=await verifyBusinessFlowCheckpoint({project:context.project,diagramId:diagramStage.diagramId,sourceRevision:diagramStage.sourceRevision,pageContext});
  if(checked.loaded.manifestSha256!==diagramStage.manifestSha256||checked.freshness.status!=='CURRENT')throw fail('PRODUCTION_REUSE_ARTIFACT_CHANGED','原图源修订与PC不再匹配');
  sourceReused=true;
 }
 const runId=runName(),work=path.join(context.project,PRODUCT_STATE_DIR,runId),receiptFile=path.join(work,'receipt.json');
 await fs.mkdir(work,{recursive:false});
 process.stderr.write('[BIP-PRODUCE-RUN] '+JSON.stringify({runId,work})+'\n');
 await fs.writeFile(path.join(work,'plan.json'),context.planBytes,{flag:'wx'});
 if(!context.flags.has('--no-retain'))await fs.writeFile(path.join(work,'requirement.md'),context.requirement,{flag:'wx'});
 try{
  // Copies retain the original materialization; they are not a second build.
  for(const item of record.input.files){const file=path.join(work,'input',item.path),bytes=await plainFile(path.join(record.input.root,item.path));if(sha(bytes)!==item.sha256)throw fail('PRODUCTION_REUSE_ARTIFACT_CHANGED','封存输入在续作时变化');await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes,{flag:'wx'});}
  if(!sourceReused)diagramStage=await executeBusinessFlowDiagramStage({decision,plan:context.plan,project:context.project,checkpoint,readDiagramInput,pageContext,planDirectory:path.dirname(context.planFile)});
  let navigationDelivery=null;
  if(diagramStage.status==='COMPLETED'){const {executeNavigationDelivery}=await import('./diagram-navigation-delivery.mjs');navigationDelivery=await executeNavigationDelivery({decision,project:context.project,diagramId:diagramStage.diagramId,sourceRevision:diagramStage.sourceRevision,destination:context.destination});}
  await verifyTree(record.pc);
  const incompleteReasons=(prior.incompleteReasons||[]).filter(x=>!flowCodes.has(x.code));
  if(diagramStage.status!=='COMPLETED')incompleteReasons.push({code:'DIAGRAM_STAGE_INCOMPLETE',action:'查看本次流程图状态及原因。'});
  else if(navigationDelivery?.status!=='DELIVERED')incompleteReasons.push({code:'DIAGRAM_NAVIGATION_NOT_DELIVERED',action:'查看本次流程图导航交付状态及原因。'});
  const warnings=(prior.warnings||[]).filter(x=>!String(x.code).startsWith('DIAGRAM_STAGE_')&&x.code!=='DIAGRAM_NAVIGATION_NOT_DELIVERED');
  if(diagramStage.status!=='COMPLETED')warnings.push({code:'DIAGRAM_STAGE_INCOMPLETE',message:diagramStage.reason||'流程图未完成'});
  else if(navigationDelivery?.status!=='DELIVERED')warnings.push({code:'DIAGRAM_NAVIGATION_NOT_DELIVERED',message:navigationDelivery?.reason||'流程图导航未交付'});
  const unknownPriorIncomplete=prior.status==='INCOMPLETE'&&!(prior.incompleteReasons||[]).length;
  const receipt={...prior,runId,work,receiptFile,diagramStage,navigationDelivery,incompleteReasons,warnings,status:incompleteReasons.length||unknownPriorIncomplete?'INCOMPLETE':'PASS',scope:'Verified existing PC delivery; continued only missing diagram/navigation stages; no new PC generation or business acceptance',stageReuse:{status:'RESUMED_FLOW',sourceRunId:prior.runId,sourceReceipt:record.receiptFile,sourceReceiptSha256:record.receiptSha256,pcManifestSha256:prior.manifestSha256,pcGenerated:false,sealedInputs:{source:record.input.root,inventorySha256:digest(record.input),copiedWithoutMaterialization:true},diagramSourceReused:sourceReused,diagramConfigurationChanged:record.key!==context.key,startedAt,finishedAt:new Date().toISOString()}};
  receipt.documents=await writeDeliveryDocuments({docsDir:path.join(context.destination+'.docs',runId),projectDir:context.project,deliveryDir:context.destination,receiptPath:receiptFile,planPath:path.join(work,'plan.json'),requirementPath:path.join(work,'requirement.md'),plan:context.plan,requirement:context.requirement,planBytes:context.planBytes,receipt,manifestSha256:prior.manifestSha256,retain:!context.flags.has('--no-retain')});
  await fs.writeFile(receiptFile,JSON.stringify(receipt,null,2),{flag:'wx'});
  const exitCode=diagramStage.status==='COMPLETED'&&navigationDelivery?.status==='DELIVERED'&&(receipt.status==='PASS'||context.flags.has('--partial-preview'))?0:1;
  try{await recordProductionReuse(context,receipt,exitCode);}catch(error){console.error('[PRODUCTION-REUSE-NOT-RECORDED] '+error.message);}
  return {receipt,receiptBytes:await plainFile(receiptFile),exitCode};
 }catch(error){
  await fs.writeFile(path.join(work,'failure.json'),JSON.stringify({schemaVersion:PRODUCT_ID+'.produce-failure/v1',status:'FAIL',runId,stage:'resume-flow',message:error.message,sourceReceipt:record.receiptFile,pcGenerated:false,output:context.destination},null,2),{flag:'wx'}).catch(()=>{});
  throw error;
 }
}
