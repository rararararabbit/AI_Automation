#!/usr/bin/env node
import {spawnSync, execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PRODUCT_STATE_DIR, LEGACY_STATE_DIRS} from '../packages/core/src/product-identity.mjs';
import { assessFlowDelivery, certifyCoverageAsync, readCoverageAuditMode } from '../packages/bip-support/lib/coverage-audit.mjs';
import {resolveContract} from '../packages/bip-support/browser/contract.mjs';
import {finishBrowserRun, createBrowserRun, publishBrowserRun} from '../packages/bip-support/browser/verify-outcome.mjs';
import {engineStatus} from '../packages/bip-support/browser/engine.mjs';
import {verifyHandoff} from '../assets/runtime/scripts/diagram/verify.mjs';
import {inspectReceiptConsistency} from '../packages/bip-support/lib/receipt-consistency.mjs';
import {captureVerificationArtifact,assertVerificationReportOutput,assembleVerificationReport,writeVerificationReport} from '../packages/bip-support/lib/verification-report.mjs';

// Flag-less behaviour is deliberately untouched: the static verifier's stdout and exit code
// stay byte-identical, and the browser layer only speaks when asked for (or explicitly skipped).
let coverageAuditTarget=null;const argv=process.argv.slice(2),flags=new Set(),opts={},rest=[];
for(let i=0;i<argv.length;i+=1){
  const arg=argv[i];
  if(arg.startsWith('--coverage-audit=')){coverageAuditTarget=arg.slice('--coverage-audit='.length);continue;}
  if(arg==='--coverage-audit'){
    const value=argv[++i];
    if(!value||value.startsWith('--')){console.error('Missing value for --coverage-audit');process.exit(2);}
    coverageAuditTarget=value;continue;
  }
  if(arg==='--workspace-root'){
    const value=argv[++i];
    if(!value||value.startsWith('--')||opts.workspaceRoot){console.error('Use --workspace-root once with the actual display root');process.exit(2);}
    opts.workspaceRoot=value;continue;
  }
  if(arg==='--report'){
    const value=argv[++i];
    if(!value||value.startsWith('--')||opts.report){console.error('Use --report once with a new JSON file outside the delivery and evidence directories');process.exit(2);}
    opts.report=value;continue;
  }
  if(['--browser','--skip-browser','--browser-gate'].includes(arg))flags.add(arg);
  else if(['--browser-profile','--browser-out','--run'].includes(arg)){
    const value=argv[++i];
    if(!value||value.startsWith('--')){console.error('Missing value for '+arg);process.exit(2);}
    opts[arg==='--browser-profile'?'profile':arg==='--browser-out'?'out':'run']=value;
  }
  else if(arg.startsWith('--browser')){console.error('Unknown option: '+arg);process.exit(2);}
  else rest.push(arg);
}
if(flags.has('--browser')&&flags.has('--skip-browser')){console.error('Choose one of --browser / --skip-browser');process.exit(2);}
if(flags.has('--browser-gate')&&!flags.has('--browser')){console.error('--browser-gate requires --browser');process.exit(2);}
const profile=opts.profile||'smoke';
if(!['smoke','interaction','full'].includes(profile)){console.error('--browser-profile must be smoke, interaction or full');process.exit(2);}

const [terminal,...args]=rest;
const delivery=args[0];
// A gated production mobile verification is also the delivery entry point.
const mobileGate=terminal==='mobile'&&delivery&&flags.has('--browser')&&flags.has('--browser-gate');
let mobileProduction=false, mobilePaths, publishedHandoff, bundleApi;
if(mobileGate){
  bundleApi=await import('../packages/bip-support/lib/delivery-bundle.mjs');
  mobilePaths=bundleApi.mobileHandoffPaths(delivery);
  try{mobileProduction=JSON.parse(fs.readFileSync(path.join(delivery,'delivery-manifest.json'))).production?.mode==='reviewed-production';}catch{}
  mobileProduction ||= Boolean(coverageAuditTarget||fs.existsSync(path.resolve(delivery)+'.docs'));
  if(mobileProduction){
    publishedHandoff=bundleApi.publishedMobileHandoff(delivery);
    opts.report??=publishedHandoff?.reportFile??mobilePaths.report;
  }
}
function mobileHandoffReference(saved,handoffPackage){
  return {schemaVersion:'prototype-builder.verification-report-reference/v1',report:saved,exitCode:0,
    handoffPackagePath:handoffPackage.path,handoffPackage,finalReply:handoffPackage.finalReply,
    nextAction:'最终回复原样使用 finalReply.markdown。需要文件链接时，用当前验收报告及工作区边界复用正式 ZIP。'};
}
const reportContext=opts.report?{invocationId:crypto.randomUUID(),startedAt:new Date().toISOString(),staticResult:null,flow:null,coverage:null,browser:null,manifestAtStart:null,receiptAtInspection:null,failureCodes:[]}:null;
const reportFailure=code=>{if(reportContext&&!reportContext.failureCodes.includes(code))reportContext.failureCodes.push(code);};
if(reportContext&&delivery)try{reportContext.manifestAtStart=captureVerificationArtifact(path.join(delivery,'delivery-manifest.json'));}catch{reportFailure('MANIFEST_AT_START_UNAVAILABLE');}
let hasRequiredProbes=false,invalidRequiredProbeManifest=false;
if(delivery&&terminal==='pc')try{const manifest=JSON.parse(fs.readFileSync(path.join(delivery,'delivery-manifest.json'),'utf8'));for(const spec of manifest.pageSpecs||[])if(Object.hasOwn(spec,'requiredFields')){if(!Array.isArray(spec.requiredFields)||spec.requiredFields.some(value=>typeof value!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(value))||new Set(spec.requiredFields).size!==spec.requiredFields.length)invalidRequiredProbeManifest=true;else if(spec.requiredFields.length)hasRequiredProbes=true;}}catch{}
const outDir=()=>path.resolve(opts.run||opts.out||delivery+'.acceptance');
const matchedEvidenceRoots=[];
let receiptConsistency=null;
// Resolve existing ancestors, so a symlinked output directory cannot place reports inside evidence.
function resolvedThroughAncestor(p){let dir=path.resolve(p),tail=[];while(!fs.existsSync(dir)){const parent=path.dirname(dir);if(parent===dir)break;tail.unshift(path.basename(dir));dir=parent;}return path.resolve(fs.realpathSync(dir),...tail);}
function deliveryLocations(){return [...new Set([path.resolve(delivery),resolvedThroughAncestor(delivery)])];}
const auditModes=new Map();
let nearbyReceiptTarget=null;
function readAuditMode(target){if(!auditModes.has(target))auditModes.set(target,readCoverageAuditMode(target,{deliveryDir:delivery}));return auditModes.get(target);}
function protectMatchedEvidence(matched){for(const item of matched){matchedEvidenceRoots.push(path.dirname(item.file),path.dirname(fs.realpathSync(item.file)));if(typeof item.receipt.navigationDelivery?.output==='string'&&item.receipt.navigationDelivery.output)matchedEvidenceRoots.push(item.receipt.navigationDelivery.output);}}
function* nearbyAuditDirectories(){
  const seen=new Set();
  // Follow both the supplied path and its real location; a delivery alias must not hide its original run.
  // Each audit reader inspects only this directory and immediate receipt children, never the full tree.
  for(const start of deliveryLocations())for(let dir=start;dir&&dir!==path.dirname(dir);dir=path.dirname(dir)){
    for(const name of [PRODUCT_STATE_DIR,...LEGACY_STATE_DIRS]){
      const candidate=path.join(dir,name);
      if(!fs.existsSync(candidate))continue;
      const real=fs.realpathSync(candidate);
      if(seen.has(real))continue;
      seen.add(real);yield candidate;
    }
  }
}
function browserOutputIsSeparate(){const output=resolvedThroughAncestor(outDir()),roots=[...deliveryLocations().flatMap(dir=>[dir,dir+'-business-flow']),...matchedEvidenceRoots];if(coverageAuditTarget){const target=path.resolve(coverageAuditTarget);if(fs.existsSync(target)&&fs.statSync(target).isFile())roots.push(path.dirname(target),path.dirname(fs.realpathSync(target)));else roots.push(target);}return roots.every(root=>{const safe=resolvedThroughAncestor(root);return output!==safe&&!output.startsWith(safe+path.sep);});}

function reportProtectedRoots(){
  const roots=delivery?[...deliveryLocations().flatMap(dir=>[dir,dir+'-business-flow']),...matchedEvidenceRoots]:[...matchedEvidenceRoots];
  if(delivery&&(flags.has('--browser')||flags.has('--skip-browser')))roots.push(outDir());
  if(coverageAuditTarget){const target=path.resolve(coverageAuditTarget);roots.push(fs.existsSync(target)&&fs.statSync(target).isFile()?path.dirname(target):target);}
  return roots;
}
if(mobileGate&&opts.report&&fs.existsSync(opts.report)){
  try{
    const {data:previous,...saved}=captureVerificationArtifact(opts.report);
    if(previous.terminal!=='mobile'||previous.target?.delivery!==path.resolve(delivery)||previous.browser?.profile!==profile)
      throw Error('Existing verification report has a different delivery or browser profile');
    if((opts.out||opts.run)&&path.dirname(previous.browser.aggregateReport?.path||'')!==outDir())
      throw Error('Existing verification report has a different browser evidence directory');
    let receiptFile;
    if(coverageAuditTarget){
      const {matched}=readAuditMode(coverageAuditTarget);
      const receipt=previous.matchedReceipt?matched.find(row=>fs.realpathSync(row.file)===fs.realpathSync(previous.matchedReceipt.path)):matched.length===1&&matched[0];
      if(!receipt)throw Error('Existing verification report does not match the selected production receipt');
      receiptFile=receipt.file;
    }
    const bundle=await bundleApi.createDeliveryBundle({reportFile:saved.path,receiptFile,workspaceRoot:opts.workspaceRoot});
    console.log(JSON.stringify({...mobileHandoffReference(saved,bundle),partialPreviewExport:previous.partialPreviewExport}));
    process.exit(0);
  }catch(error){console.error('移动交付资料无法恢复：'+error.message);process.exit(1);}
}
if(opts.report&&terminal!=='--help')try{assertVerificationReportOutput({outputFile:opts.report,protectedRoots:reportProtectedRoots()});}catch(error){console.error(error.message);process.exit(2);}


async function skippedReport(){
  const dir=createBrowserRun(outDir()),file=path.join(dir,'browser-acceptance.json');
  const contract=await resolveContract(delivery).catch(()=>null);
  const report={schemaVersion:'v1',runId:new Date().toISOString(),status:'SKIPPED',code:'NOT_REQUESTED',
    target:contract?{delivery:contract.root,platform:contract.platform,entry:contract.entry,manifestSha256:contract.manifestSha256}:null,
    static:{status:'SEE_VERIFIER',note:'静态资源校验由 verify.sh 单独出具'},
    browser:{status:'SKIPPED',summary:{status:'SKIPPED',assertions:0,pass:0,fail:0,notCovered:0,codes:[]},results:[]},
    parity:{status:'NOT_RUN',note:'像素/结构等价未签核（D7）'},
    note:'未执行浏览器验收：静态资源与哈希校验通过不代表页面渲染、控件可点或联动正确。'};
  const {mkdir,writeFile}=await import('node:fs/promises');
  await mkdir(dir,{recursive:true});
  await writeFile(file,JSON.stringify(report,null,2));
  publishBrowserRun(outDir(),dir);
  if(reportContext)reportContext.browser={reportFile:file,aggregateReportFile:path.join(outDir(),'browser-acceptance.json'),expectedRunId:report.runId,outcome:null,exitCode:null};
  console.log('浏览器验收：SKIPPED（--skip-browser，未执行）→ '+file);
  console.log('  需要浏览器结论时去掉 --skip-browser 重跑。');
}

// Returns an exit code contribution, or exits directly when the engine itself is unusable.
async function browserLayer(staticFailed = false){
  const runner=fileURLToPath(new URL('../packages/bip-support/browser/runner.mjs',import.meta.url));
  const runDirectory=createBrowserRun(outDir());
  const runId=crypto.randomUUID();
  const reportFile=path.join(runDirectory,'browser-acceptance.json');
  const run=[runner,delivery,'--profile',profile,'--out',runDirectory,'--run-id',runId];
  const outcome=staticFailed ? {status:3,error:new Error('静态资源、流程图或需求归属验证失败，浏览器验收未运行')} : spawnSync(process.execPath,run,{stdio:'inherit'});
  const code=finishBrowserRun({outcome,reportFile,previous:null,gate:flags.has('--browser-gate')||hasRequiredProbes,profile,delivery,engineGuidance:engineStatus().guidance,expectedRunId:runId});
  publishBrowserRun(outDir(),runDirectory);
  if(reportContext)reportContext.browser={reportFile,aggregateReportFile:path.join(outDir(),'browser-acceptance.json'),expectedRunId:runId,
    outcome:{status:outcome.status??null,signal:outcome.signal??null,error:outcome.error?String(outcome.error.message||outcome.error):null},exitCode:code};
  if(code!==0)reportFailure('BROWSER_LAYER_FAILED');
  console.log('本次浏览器报告: '+reportFile);
  return code;
}

let exitCode, browserPreflightFailed=false, incompleteReceiptForIndependentBrowser=false;
if(terminal==='--help'){
  console.log('pc|mobile <delivery directory> [reference directory] [--browser|--skip-browser] [--browser-profile smoke|interaction|full] [--browser-out|--run <dir>] [--browser-gate] [--report <new verification.json outside delivery/evidence>]');
  exitCode=0;
}else if(!['pc','mobile'].includes(terminal)||!args.length){
  console.error('Use: node scripts/verify.mjs pc|mobile <delivery directory>');
  exitCode=1;
}else{
  // Both verifiers live inside their own Pack: PC in packs/bip-web/runtime, Mobile in
  // packs/bip-mobile/runtime. They are located through the mount's bounded resolver, so a Pack that is not
  // installed is named instead of quietly running something else on the machine.
  const resolver = fileURLToPath(new URL('../assets/runtime/scripts/resolve-pack.mjs', import.meta.url));
  const locate = (pack, ...relative) => execFileSync(process.execPath, [resolver, pack, ...relative], { encoding: 'utf8' }).trim();
  const script = terminal === 'pc'
    ? locate('bip-web', 'runtime', 'verify.sh')
    : locate('bip-mobile', 'runtime', 'mobile-tailwind', 'scripts', 'verify-mobile.sh');
  const result=spawnSync('bash',[script,...args],{stdio:'inherit'});
  if(result.error)throw result.error;
  exitCode=result.status??1;
  browserPreflightFailed=Boolean(exitCode);
  if(reportContext)reportContext.staticResult={status:exitCode===0?'PASS':'FAIL',exitCode,verifier:script};
  if(exitCode)reportFailure('STATIC_VERIFICATION_FAILED');
}

if(delivery && ['pc','mobile'].includes(terminal)) {
  let intent = null;
  try { intent = JSON.parse(fs.readFileSync(path.join(delivery, 'delivery-manifest.json'), 'utf8')).businessFlowIntent ?? null; } catch {}
  const expectedGenerate = intent?.schemaVersion === 1 && intent.choice === 'generate';
  if (intent != null && (intent.schemaVersion !== 1 || !['generate', 'skip'].includes(intent.choice))) { console.error('❌ 流程图交付未完成：交付清单的流程图选择无效'); exitCode = exitCode || 1; reportFailure('FLOW_INTENT_INVALID'); }
  let target = coverageAuditTarget;
  if(!target&&mobileGate&&opts.report)target=bundleApi.mobileReceiptForDelivery(delivery);
  // An explicit audit selection does not make the original run writable. Protect only receipts
  // that actually name this delivery, not an entire shared ancestor state directory.
  for(const candidate of nearbyAuditDirectories()){
    const audit=readAuditMode(candidate);
    if(!nearbyReceiptTarget&&audit.files.length)nearbyReceiptTarget=candidate;
    if(audit.matched.length){protectMatchedEvidence(audit.matched);target ||= candidate;}
  }
  if (target) {
    // Protect the actual matched receipt and navigation locations, including non-default paths.
    const matchedReceipts=readAuditMode(target).matched;
    protectMatchedEvidence(matchedReceipts);
    const flow = assessFlowDelivery(target, { deliveryDir: delivery, allowIncompleteReceiptForFlowOnly: flags.has('--browser') });
    if(reportContext)reportContext.flow={...flow,expectedGenerate,handoffVerified:false};
    if (flow.status === 'FAIL') { console.error('❌ 流程图交付未完成：' + flow.reason); exitCode = exitCode || 1; browserPreflightFailed=true; reportFailure('FLOW_VERIFICATION_FAILED'); }
    else if (flow.status === 'PASS') {
      try {
        const handoff = await verifyHandoff(flow.handoff);
        if (handoff.status !== 'PASS') throw new Error('流程导航内容或目标与清单不一致');
        if(reportContext)reportContext.flow.handoffVerified=true;
        console.log('✅ 流程图回执与导航产物绑定通过');
        if(flow.receiptStatus==='INCOMPLETE'){incompleteReceiptForIndependentBrowser=true;exitCode=exitCode||1;console.warn('⚠️ 流程图已独立核验；原始生成回执仍为 INCOMPLETE，不因本次验收改变或升级。');}
      } catch (error) { console.error('❌ 流程图交付未完成：' + error.message); exitCode = exitCode || 1; browserPreflightFailed=true; reportFailure('FLOW_HANDOFF_FAILED'); }
    }
    else if (expectedGenerate) { console.error('❌ 流程图交付未完成：流程选择与回执不匹配或找不到本交付回执'); exitCode = exitCode || 1; browserPreflightFailed=true; reportFailure('FLOW_RECEIPT_MISMATCH'); }
    else if(flow.status==='NOT_APPLICABLE'&&flow.receiptStatus==='INCOMPLETE'&&flags.has('--browser')){incompleteReceiptForIndependentBrowser=true;exitCode=exitCode||1;console.warn('⚠️ 原始生成回执仍为 INCOMPLETE，不因本次验收改变或升级。');}
    else if (flow.status === 'NOT_RUN') console.log('⚠️ 流程图交付核验 NOT_RUN：没有匹配回执，无法据此声称流程图已完成');
    const priorMatch=matchedReceipts.find(item=>item.file===flow.receiptFile),prior=priorMatch?.receipt;
    if(reportContext&&priorMatch)try{
      const captured=captureVerificationArtifact(priorMatch.file);
      if(JSON.stringify(captured.data)!==JSON.stringify(prior))reportFailure('RECEIPT_CHANGED_DURING_VERIFICATION');
      reportContext.receiptAtInspection=captured;
    }catch{reportFailure('RECEIPT_AT_INSPECTION_UNAVAILABLE');}
    if(priorMatch&&terminal==='pc'){receiptConsistency=inspectReceiptConsistency({receipt:prior,receiptFile:priorMatch.file,deliveryDir:delivery});console.warn('⚠️ 回执一致性 '+receiptConsistency.status+'；'+(receiptConsistency.problems.join('、')||receiptConsistency.unknown.join('、')||'仅比对文件，未认证来源或浏览器实际运行')+'。');}
    if(prior?.status==='INCOMPLETE'){
      const audit=prior.materialization?.requiredRuleAudit,status=receiptConsistency?.requiredStatus||'NOT_VERIFIABLE';
      const allWarnings=Array.isArray(prior.warnings)?prior.warnings:[],allCodes=allWarnings.map(x=>x?.code).filter(x=>typeof x==='string'&&/^[A-Z0-9_]{1,80}$/.test(x)),codes=allCodes.slice(0,20);
      const allProblems=Array.isArray(audit?.problems)?audit.problems:[],problems=allProblems.filter(x=>typeof x==='string'&&/^(字段探针与可写必填配置不一致，需核对语义或实现|既往字段探针被移除，须核对原文及处理)：[A-Za-z][A-Za-z0-9_-]{0,127}\.[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(x)).slice(0,12);
      console.warn('⚠️ 原回执必填规则 '+status+'；原回执自报（未核验） '+allWarnings.length+' 项，安全码显示 '+codes.length+' 项：'+(codes.join('、')||'无')+'；待审问题 '+allProblems.length+' 项，安全摘要显示 '+problems.length+' 项；业务语义和来源身份仍需核验。');
      for(const problem of problems)console.warn('  待审：'+problem);
    }
  } else if (expectedGenerate) { console.error('❌ 流程图交付未完成：交付要求流程图但找不到匹配回执，请显式指定 --coverage-audit'); exitCode = exitCode || 1; browserPreflightFailed=true; reportFailure('FLOW_RECEIPT_MISSING'); }
  else console.log('⚠️ 流程图交付核验 NOT_RUN：没有找到匹配回执，请显式指定 --coverage-audit；无法据此声称流程图已完成');
}

// Recheck now that the actual matched receipt and flow evidence roots are known.
if(opts.report&&terminal!=='--help')try{assertVerificationReportOutput({outputFile:opts.report,protectedRoots:reportProtectedRoots()});}catch(error){console.error(error.message);process.exit(2);}

// Report only the completion state declared in the manifest-bound delivery note.
// Never print its reason: no-retain deliveries intentionally omit that information.
if (delivery && ['pc', 'mobile'].includes(terminal)) {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(delivery, 'delivery-manifest.json'), 'utf8'));
    const note = fs.readFileSync(path.join(delivery, 'DELIVERY.md'));
    const hash = crypto.createHash('sha256').update(note).digest('hex');
    if (Array.isArray(manifest.files) && manifest.files.includes('DELIVERY.md') && manifest.hashes?.['DELIVERY.md'] === hash &&
        /^## 需求完成度\r?\n\r?\n- 声明：PARTIAL；构建通过与严格归属不等于全部业务规则已实现。$/m.test(note.toString('utf8'))) {
      console.log('⚠️ 需求完成度 PARTIAL：交付说明声明仍有未完成范围；请查看交付目录中的 DELIVERY.md。校验通过不代表业务需求全部实现。');
    }
  } catch {} // Older deliveries may not include this optional declaration.
}

if(terminal==='mobile'){console.log('ℹ️ 需求归属认证：移动交付不适用（NOT_APPLICABLE）。');}
else if(coverageAuditTarget){
  let verdict=await certifyCoverageAsync(coverageAuditTarget,{deliveryDir:delivery});
  if(receiptConsistency?.status==='NEEDS_REVIEW'&&['CERTIFIED','CERTIFIED-WAIVED','CERTIFIED-DECLARED'].includes(verdict.status)){verdict={...verdict,status:'NEEDS_REVIEW',reason:'回执与已封存输入存在不一致，不能仅凭回执宣称认证通过。'};exitCode=exitCode||1;}
  if(reportContext)reportContext.coverage=verdict;
  console.log('⚠️ 来源身份 UNVERIFIED：需求归属认证只核对材料与交付的结构和字节，不证明输入或追加确认来自用户。');
  console.log(`${verdict.status==='CERTIFIED'||verdict.status==='CERTIFIED-WAIVED'?'✅':verdict.status==='CERTIFIED-DECLARED'?'⚠️':'❌'} 需求归属认证 ${verdict.status}（档位 ${verdict.mode}；扫描 ${verdict.receiptsScanned??0} 份回执，属于本次交付的 ${verdict.receiptFile?1:0} 份${verdict.requirementSentences?'；需求 '+verdict.requirementSentences+' 句':''}${verdict.declaredQuotes?.length?'；仅登记引用 '+verdict.declaredQuotes.length+' 句':''}${verdict.weakPageOnly?.length?'；页面级引文兜底 '+verdict.weakPageOnly.length+' 句':''}）：${verdict.reason}`);
  if(verdict.status==='REFUSED'||verdict.status==='LEGACY_V1_NEEDS_REVIEW'){exitCode=exitCode||1;if(!(incompleteReceiptForIndependentBrowser&&verdict.code==='RECEIPT_NOT_PASS'&&verdict.receiptStatus==='INCOMPLETE'))browserPreflightFailed=true;}
} else {
  // 没传 --coverage-audit 时不改退出码，但必须把「本次未认证」说出来，不能被读成已通过。
  const nearby=nearbyReceiptTarget;
  console.log(`⚠️ 需求归属认证 NOT_RUN — ${nearby?'就近找到回执目录 '+nearby+'，但认证未执行：验收命令应带 --coverage-audit <项目>/.prototype-builder':'就近没有 produce 回执（早于本契约的包属正常）'}`);
}
if(invalidRequiredProbeManifest){console.error('❌ 必填探针清单无效，不能作为验收通过');exitCode=exitCode||1;browserPreflightFailed=true;reportFailure('REQUIRED_PROBE_MANIFEST_INVALID');}
if(delivery&&(flags.has('--skip-browser')||flags.has('--browser'))&&!browserOutputIsSeparate()){console.error('❌ 浏览器报告目录必须与交付、流程导航及原运行记录分开；未运行浏览器、未写入报告。');exitCode=exitCode||1;reportFailure('BROWSER_OUTPUT_NOT_SEPARATE');}
else if(delivery&&flags.has('--skip-browser'))await skippedReport();
else if(delivery&&flags.has('--browser')){const browserCode=await browserLayer(browserPreflightFailed || (Boolean(exitCode) && !incompleteReceiptForIndependentBrowser));exitCode=exitCode||browserCode;}

if(hasRequiredProbes&&!flags.has('--browser')){console.error('⚠️ 必填探针未执行真实空值保存验收：INCOMPLETE；请显式运行 --browser --browser-profile interaction 或 full，不会自动安装浏览器。');exitCode=exitCode||1;reportFailure('REQUIRED_PROBES_NOT_RUN');}
if(reportContext&&terminal!=='--help'){
  try{
    const report=assembleVerificationReport({...reportContext,terminal,delivery,exitCode,receiptConsistency,
      browserRequested:flags.has('--browser'),browserGate:flags.has('--browser-gate'),profile,hasRequiredProbes,invalidRequiredProbeManifest});
    if(mobileGate&&exitCode===0&&(mobileProduction||report.matchedReceipt)){
      report.handoffPackagePath=publishedHandoff?.path??mobilePaths.archive;
      report.handoffBindingFile=mobilePaths.binding;
    }
    const saved=writeVerificationReport({outputFile:opts.report,protectedRoots:reportProtectedRoots(),report});
    let handoffPackage=null,handoffError=null;
    if(report.handoffPackagePath){
      try{
        if(!report.matchedReceipt)throw Error('缺少匹配的生产回执；用 delivery-bundle.mjs --report <本次验收报告> --receipt <produce 返回的 receiptFile> 完成归档。');
        handoffPackage=await bundleApi.createDeliveryBundle({reportFile:saved.path,workspaceRoot:opts.workspaceRoot});
      }catch(error){handoffError={code:'DELIVERY_BUNDLE_FAILED',message:error.message};exitCode=1;console.error('移动交付资料归档失败：'+error.message);}
    }
    console.log(JSON.stringify({schemaVersion:'prototype-builder.verification-report-reference/v1',report:saved,exitCode,partialPreviewExport:report.partialPreviewExport,
      ...(handoffError?{handoffError}:{}),...(handoffPackage?mobileHandoffReference(saved,handoffPackage):{})}));
  }catch(error){console.error('验证回执无法写入：'+error.message);exitCode=exitCode||1;}
}
process.exitCode=exitCode;
