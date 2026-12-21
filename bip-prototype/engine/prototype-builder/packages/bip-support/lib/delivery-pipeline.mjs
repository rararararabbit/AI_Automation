import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {runProgressChild,readTimeline,timingForCommand,timingPhase,timingEvent,registerTimingArtifact,timingSummary} from './delivery-timing.mjs';
import {resolveRequirementPath} from '../scripts/requirement-plan.mjs';
import {validateUsageIntent} from './usage-intent.mjs';
import {assertSupportedLayout} from './layout-support-policy.mjs';
import {browserUnavailableBlocker} from '../browser/engine-failure.mjs';
import {isCombinedPlan} from './delivery-batch.mjs';
import {readBusinessObjectRequirementsDelivery} from './mdf-business-object-document.mjs';
import {PRODUCT_STATE_DIR,LEGACY_STATE_DIRS} from '../../core/src/product-identity.mjs';
import {buildPresentationPlan,buildNativeVerificationNext,boundDeliveryHost,pendingBoundDeliveryReply} from './delivery-presentation.mjs';
import {isSmartDelivery,isSmartDeliveryEnvironment,displayWorkspace,workspaceFileLink} from './smart-delivery-presentation.mjs';
import {digest} from './page-graph-contract.mjs';
import {deliveryCompleteness} from './delivery-completeness.mjs';
import {deliveryWorkflowObligations} from './workflow-obligations.mjs';
import {deliveryDataPolicy} from './delivery-data-policy.mjs';

export const deliveryPipelineUsage='node scripts/deliver.mjs --plan <reviewed plan> --project <project> --delivery <new native delivery> --out <new HTML or split directory> --evidence <new evidence directory> --offline-check document|dashboard|manual [--business-flow-diagram skip|generate] [--host workbuddy|qoder|kimi-code|smart-delivery] [--workspace-root <absolute display root>] [--delivery-data-policy preserve|clean] [--partial-preview] [--timing-file <existing timeline> [--artifact-id <existing gate ID>]]';
export const deliveryPipelineHelp=deliveryPipelineUsage+' [--preflight]';
const ROOT=fileURLToPath(new URL('../../../',import.meta.url));
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const inside=(parent,child)=>child===parent||child.startsWith(parent+path.sep);
const fail=(message,code='DELIVERY_PIPELINE_REJECTED')=>{throw Object.assign(Error(message),{code});};
const stamp=()=>new Date().toISOString();

export function parseDeliveryPipelineOptions(args){
  const names={'--plan':'plan','--project':'project','--delivery':'delivery','--out':'out','--evidence':'evidence',
    '--offline-check':'offlineCheck','--business-flow-diagram':'businessFlowDiagram','--host':'host','--workspace-root':'workspaceRoot','--timing-file':'timingFile','--artifact-id':'artifactId','--delivery-data-policy':'dataPolicy'};
  const options={partialPreview:false};
  for(let i=0;i<args.length;i++){
    const flag=args[i];
    if(flag==='--partial-preview'||flag==='--preflight'){
      const key=flag==='--preflight'?'preflight':'partialPreview';
      if(options[key])fail('Duplicate '+flag);
      options[key]=true;continue;
    }
    if(!Object.hasOwn(names,flag)||Object.hasOwn(options,names[flag])||!args[i+1]||args[i+1].startsWith('--'))fail(deliveryPipelineHelp);
    options[names[flag]]=args[++i];
  }
  for(const name of ['plan','project','delivery','out','evidence','offlineCheck'])if(!options[name])fail(deliveryPipelineHelp);
  if(!['document','dashboard','manual'].includes(options.offlineCheck))fail('Choose the actual offline check: document, dashboard, or manual');
  if(options.businessFlowDiagram&&!['skip','generate'].includes(options.businessFlowDiagram))fail('Flow choice must be the current agreed skip or generate');
  if(options.host&&!isSmartDelivery(options.host)&&!['workbuddy','qoder','kimi-code'].includes(options.host))fail('Presentation host must be workbuddy, qoder, kimi-code or smart-delivery');
  if(options.artifactId&&!options.timingFile)fail('--artifact-id requires its existing --timing-file');
  if(options.dataPolicy!==undefined)deliveryDataPolicy(options.dataPolicy);
  return options;
}

function resolvePresentationHost({host,timingFile,workspaceRoot}){
  if(host!==undefined&&!isSmartDelivery(host)&&!['workbuddy','qoder','kimi-code'].includes(host))fail('Presentation host must be workbuddy, qoder, kimi-code or smart-delivery');
  const origin=timingFile?readTimeline(timingFile).origin:host;
  // The execution surface can be identified even when a timeline records CLI verification.
  const bridgeDefault=!host && (!origin || origin==='cli' || origin==='yonbuddy') && isSmartDeliveryEnvironment();
  if(workspaceRoot!==undefined)displayWorkspace(workspaceRoot);
  if(bridgeDefault)return 'smart-delivery';
  if(!timingFile)return host||null;
  if(isSmartDelivery(host)&&isSmartDelivery(origin))return origin;
  const aliases={workbuddy:['workbuddy','com.tencent.workbuddy.mac'],qoder:['qoder','com.qoder.app'],'kimi-code':['kimi','kimi-code','kimicode','kimi code','com.kimi.code.desktop']};
  if(host&&!aliases[host]?.includes(String(origin||'').trim().toLowerCase())){
    fail('Explicit presentation host '+host+' conflicts with the existing timeline origin '+String(origin)+'. Keep the original request timing unchanged.','PRESENTATION_HOST_ORIGIN_CONFLICT');
  }
  return origin;
}
// Only the export and its adjacent archive are published through this fallback.
function publicationBoundary(options,exported){
  if(options.workspaceRoot!==undefined)return options.workspaceRoot;
  if(!options.out)return undefined;
  const published=exported.status==='EXPORTED_SPLIT_FILES'?exported.directory:exported.html;
  if(!published||path.resolve(published)!==path.resolve(options.out))return undefined;
  return path.dirname(path.resolve(options.out));
}

export function buildPipelinePresentation(options,exported,{root=ROOT}={}){
  const host=resolvePresentationHost(options);
  return buildPresentationPlan({root,nativeDelivery:options.delivery,exported,host,workspaceRoot:publicationBoundary(options,exported)});
}

function regular(file){
  const absolute=path.resolve(file),stat=fs.lstatSync(absolute);
  if(!stat.isFile()||stat.isSymbolicLink())fail('Expected a regular, non-symlink file: '+absolute);
  const bytes=fs.readFileSync(absolute);
  return {path:absolute,realPath:fs.realpathSync(absolute),sha256:sha(bytes),bytes:bytes.length};
}
function readJSON(file){regular(file);return JSON.parse(fs.readFileSync(file,'utf8'));}
function throughAncestor(value){
  let current=path.resolve(value);const tail=[];
  while(!fs.existsSync(current)){
    try{fs.lstatSync(current);fail('Dangling output path: '+current);}catch(error){if(error.code!=='ENOENT')throw error;}
    const parent=path.dirname(current);if(parent===current)fail('Cannot resolve output parent');
    tail.unshift(path.basename(current));current=parent;
  }
  return path.join(fs.realpathSync(current),...tail);
}
function newPath(file){
  try{fs.lstatSync(file);fail('Use a new output/evidence path; previous artifacts are retained: '+file,'DELIVERY_OUTPUT_EXISTS');}catch(error){if(error.code!=='ENOENT')throw error;}
  return throughAncestor(file);
}
export function assertPipelineLocations({root,project,targets,inputs}){
  targets=targets.map(throughAncestor);
  const stateNames=[PRODUCT_STATE_DIR,...LEGACY_STATE_DIRS,'.prototype-builder-inputs'];
  const protectedRoots=[throughAncestor(root),...stateNames.map(name=>throughAncestor(path.join(project,name)))];
  for(const source of inputs){
    const actual=throughAncestor(source);
    for(const name of stateNames)protectedRoots.push(throughAncestor(path.join(path.dirname(actual),name)));
    for(let dir=path.dirname(actual);dir!==path.dirname(dir);dir=path.dirname(dir)){
      const parent=path.dirname(dir),name=path.basename(parent);
      if(stateNames.includes(name)&&(/^run-/.test(path.basename(dir))||name.endsWith('-inputs')))protectedRoots.push(parent);
    }
    for(const target of targets)if(inside(target,actual))fail('An output location would contain an original input or timeline');
  }
  for(const protectedRoot of protectedRoots){
    for(const target of targets)if(inside(protectedRoot,target)||inside(target,protectedRoot))fail('Output overlaps a protected source or input store: '+protectedRoot);
    if(inside(protectedRoot,throughAncestor(project)))fail('Project overlaps a protected source or input store: '+protectedRoot);
  }
}
function pipelineCommand(options,{root,preflight=false}){
  const names={plan:'--plan',project:'--project',delivery:'--delivery',out:'--out',evidence:'--evidence',offlineCheck:'--offline-check',businessFlowDiagram:'--business-flow-diagram',host:'--host',workspaceRoot:'--workspace-root',timingFile:'--timing-file',artifactId:'--artifact-id',dataPolicy:'--delivery-data-policy'};
  const args=[path.join(root,'scripts/deliver.mjs')];
  for(const [key,flag] of Object.entries(names))if(options[key]!==undefined)args.push(flag,String(options[key]));
  if(options.partialPreview)args.push('--partial-preview');
  if(preflight)args.push('--preflight');
  return {executable:process.execPath,args};
}
const generatedPreviewPath=out=>out.slice(0,-5)+'-待验证.html';
function pipelineOutputPaths(options,format){
  const archivePath=(format==='single-html'?options.out.slice(0,-5):options.out)+deliveryCompleteness(options.partialPreview?'EXISTING_PARTIAL_PREVIEW_EXPORT':'FULL_VERIFIED_EXPORT').archiveSuffix;
  return [...['delivery','out','evidence'].map(key=>({key,path:options[key]})),{key:'handoff',path:archivePath},...(format==='single-html'?[{key:'exportMetadata',path:options.out+'.export.json'},{key:'generatedPreview',path:generatedPreviewPath(options.out)},{key:'generatedPreviewMetadata',path:generatedPreviewPath(options.out)+'.export.json'}]:[])];
}
function assertSeparateOutputs(targets){
  for(const a of targets)for(const b of targets)if(a!==b&&(inside(a.path,b.path)||inside(b.path,a.path)))fail('Native delivery, final export and evidence must be separate new locations','DELIVERY_OUTPUT_OVERLAP');
}
function suggestPathRecovery(options,{format,root,requirement}){
  // This is a read-only proposal. It preserves every semantic decision and the
  // original request; the returned command rechecks all paths before writing.
  const inputs=[options.plan,requirement,...(options.timingFile?[options.timingFile]:[])];
  try{
    assertPipelineLocations({root,project:options.project,targets:pipelineOutputPaths(options,format).map(row=>row.path),inputs});
    const fixed={...options,out:format==='single-html'&&!/\.html$/i.test(options.out)?options.out+'.html':options.out};
    for(let attempt=0;attempt<100;attempt++){
      const candidate={...fixed};
      if(attempt)for(const key of ['delivery','out','evidence']){
        const suffix='-retry-'+String(attempt).padStart(2,'0'),html=key==='out'&&format==='single-html';
        candidate[key]=html?fixed[key].slice(0,-5)+suffix+'.html':fixed[key]+suffix;
      }
      const paths=pipelineOutputPaths(candidate,format);let occupied=false;
      for(const row of paths)try{fs.lstatSync(row.path);occupied=true;}catch(error){if(error.code!=='ENOENT')throw error;}
      if(occupied)continue;
      const targets=paths.map(row=>({...row,path:throughAncestor(row.path)}));
      try{assertSeparateOutputs(targets);}catch(error){if(error.code==='DELIVERY_OUTPUT_OVERLAP')continue;throw error;}
      assertPipelineLocations({root,project:candidate.project,targets:targets.map(row=>row.path),inputs});
      return {status:'PREFLIGHT_REQUIRED',reason:'Use the same reviewed plan with unused output paths and the declared format.',
        command:pipelineCommand(candidate,{root,preflight:true}),paths,retainedExistingArtifacts:true,
        nextAction:'Run this read-only command, then execute the command returned by DELIVERY_COMMAND_READY. Original inputs, review and timing remain unchanged.'};
    }
  }catch{return undefined;}
  return undefined;
}

export function snapshotPipelineExport(exported){
  if(exported.status==='EXPORTED_STATIC_HTML'){
    const html=regular(exported.html),sidecar=regular(exported.exportManifest);
    if(html.sha256!==exported.sha256||path.resolve(sidecar.path)!==html.path+'.export.json')fail('Final HTML or export sidecar differs from the current export');
    const metadata=readJSON(sidecar.path);
    if(metadata.outputSha256!==html.sha256||metadata.sourceManifestSha256!==exported.sourceManifestSha256)fail('Final HTML sidecar belongs to another export');
    return {entry:html,files:[html,sidecar]};
  }
  if(exported.status!=='EXPORTED_SPLIT_FILES')fail('Unrecognized final export');
  const directory=fs.realpathSync(exported.directory),manifestFile=regular(exported.manifestFile),manifest=readJSON(manifestFile.path);
  if(manifestFile.path!==path.join(path.resolve(exported.directory),'delivery-manifest.json')||manifestFile.sha256!==exported.sha256||
    manifest.sourceManifestSha256!==exported.sourceManifestSha256||!Array.isArray(manifest.files)||!manifest.hashes||
    new Set(manifest.files).size!==manifest.files.length||manifest.files.length!==Object.keys(manifest.hashes).length)fail('Final split directory manifest differs from the current export');
  const files=[manifestFile];
  for(const name of manifest.files){
    if(typeof name!=='string'||!name||!Object.hasOwn(manifest.hashes,name))fail('Invalid split directory member');
    const member=regular(path.resolve(exported.directory,name));
    if(!inside(directory,member.realPath)||member.sha256!==manifest.hashes[name])fail('Final split directory member differs from export: '+name);
    files.push(member);
  }
  const observed=[];
  const walk=dir=>{for(const item of fs.readdirSync(dir,{withFileTypes:true})){const member=path.join(dir,item.name);if(item.isDirectory())walk(member);else if(item.isFile())observed.push(fs.realpathSync(member));else fail('Non-regular split directory member: '+member);}};
  walk(exported.directory);
  if(observed.length!==files.length||observed.some(file=>!files.some(item=>item.realPath===file)))fail('Final split directory has unlisted or missing files');
  const entry=regular(exported.entry);
  if(!files.some(file=>file.realPath===entry.realPath)||path.resolve(exported.entry)!==path.resolve(exported.directory,manifest.entryFile))fail('Final split directory entry is not its declared member');
  return {entry,files};
}
export function assertExportUnchanged(snapshot){
  for(const item of snapshot.files){const current=regular(item.path);if(current.realPath!==item.realPath||current.sha256!==item.sha256)fail('Final exported file changed during verification: '+item.path);}
}
export function productionBrowserArgs(plan){
  return (plan.requiredRuleProbes?.length||plan.pages?.some(page=>page.returnNavigation?.target==='list'))?
    ['--browser','--browser-profile','interaction','--browser-gate']:[];
}
function assertCurrentVerificationBindings(report,{delivery,receiptFile,verifyExitCode}){
  if(report?.schemaVersion!=='prototype-builder.verification-report/v1'||report.exitCode!==verifyExitCode||
     path.resolve(report.target?.delivery||'')!==path.resolve(delivery))fail('Verification report belongs to a different invocation or delivery');
  const evidence=[report.target?.manifest,report.matchedReceipt,report.browser?.report,report.browser?.aggregateReport];
  if(evidence.some(item=>!item?.path||!item.sha256))fail('Verification report is missing current evidence bindings');
  if(path.resolve(report.target.manifest.path)!==path.join(path.resolve(delivery),'delivery-manifest.json'))fail('Verification manifest is outside the current delivery');
  if(path.resolve(report.matchedReceipt.path)!==path.resolve(receiptFile))fail('Verification used another production receipt');
  for(const item of evidence){
    const actual=regular(item.path);
    if(actual.sha256!==item.sha256||actual.realPath!==item.realPath)fail('Verification evidence changed before export: '+item.path);
  }
}
export function assertCurrentVerificationReport(report,options){
  const unavailable=browserUnavailableBlocker(report?.browser);
  if(unavailable)throw Object.assign(Error(unavailable.action),{code:unavailable.code,recovery:unavailable.recovery});
  assertCurrentVerificationBindings(report,options);
  const {verifyExitCode,partialPreview}=options;
  if(report.fullDeliveryExport?.eligible===true&&verifyExitCode===0)return 'FULL_VERIFIED_EXPORT';
  if(partialPreview&&report.partialPreviewExport?.eligible===true&&verifyExitCode===1)return 'EXISTING_PARTIAL_PREVIEW_EXPORT';
  fail('Verification blocked export; inspect the exact current report, not an old PASS','VERIFICATION_BLOCKED_EXPORT');
}
// Generation and acceptance are separate. The same static HTML encoder may
// produce an explicitly unverified preview, but only if current sealed output
// passed static verification and the browser never started. Do not route this
// artifact through verified export, bundles, native verification or milestones.
export function generatedPreviewEligible(report,options){
  const browser=report?.browser,checks=report?.partialPreviewExport?.checks;
  const needed=['manifestUnchanged','receiptUnchanged','receiptBound','staticPassed','flowBound','flowPassed',
    'coverageBound','receiptConsistencyChecked','browserBound','requiredManifestValid','evidenceReadable'];
  if(options.format!=='single-html'||options.produceExitCode!==0||options.verifyExitCode!==1||
    browser?.code!=='ENGINE_UNAVAILABLE'||browser?.exitCode!==2||browser?.executionStatus!=='NOT_RUN'||
    browser?.summary?.assertions!==0||report?.static?.status!=='PASS'||report.static.exitCode!==0||
    report.failureCodes?.length!==1||report.failureCodes[0]!=='BROWSER_LAYER_FAILED'||
    report.fullDeliveryExport?.eligible!==false||report.partialPreviewExport?.eligible!==false||
    !needed.every(k=>checks?.[k]===true))return false;
  assertCurrentVerificationBindings(report,options);
  return true;
}
/** Consolidate the existing file bindings; this is not a source or semantic attestation. */
export function buildDeliveryIdentity(report,{root=ROOT}={}){
  const reject=message=>fail('Delivery identity: '+message,'DELIVERY_IDENTITY_MISMATCH');
  const bound=item=>{
    if(!item?.path||!/^[a-f0-9]{64}$/u.test(item.sha256||''))reject('missing file binding');
    const actual=regular(item.path);
    if(actual.sha256!==item.sha256||item.realPath&&actual.realPath!==item.realPath)reject('file changed: '+item.path);
    return actual;
  };
  if(!['ARTIFACTS_READY','PREVIEW_READY'].includes(report?.status))reject('requires a completed current pipeline');
  const plan=bound(report.plan),requirement=bound(report.requirement),receiptFile=bound(report.production?.receipt);
  const receipt=readJSON(receiptFile.path),work=path.dirname(receiptFile.path);
  if(receipt.schemaVersion!=='prototype-builder.produce-receipt/v1'||receipt.runId!==report.production.summary.runId||
    path.resolve(receipt.work||'')!==work||path.resolve(receipt.receiptFile||'')!==receiptFile.path||
    path.resolve(receipt.output||'')!==path.resolve(report.options.delivery)||
    receipt.materialization?.planSha256!==plan.sha256||receipt.materialization?.requirementSha256!==requirement.sha256)reject('production used another run, plan or input');
  const verificationFile=bound(report.verification?.file),verification=readJSON(verificationFile.path);
  const permission=assertCurrentVerificationReport(verification,{delivery:report.options.delivery,receiptFile:receiptFile.path,
    verifyExitCode:report.verification.exitCode,partialPreview:report.options.partialPreview});
  if(permission!==report.exportPermission)reject('verification permission differs from this pipeline');
  const manifest=bound(verification.target.manifest);
  if(manifest.sha256!==receipt.manifestSha256||manifest.sha256!==report.export.sourceManifestSha256)reject('delivery manifest differs from production or export');
  const exported=snapshotPipelineExport(report.export);
  if(JSON.stringify(exported)!==JSON.stringify(report.exportSnapshot))reject('final export snapshot changed');
  const buildFile=regular(path.join(work,'build.json')),build=readJSON(buildFile.path);
  const baseline=build.templateBaseline,installationRoot=fs.realpathSync(root);
  if(build.status!=='PASS'||build.exitCode!==0||!baseline?.builderFile||
    digest(baseline)!==digest(receipt.templateBaseline))reject('build or template baseline differs from production');
  // The producer records a digest of its verified baseline, not the lock file's byte hash.
  const {baselineSha256,...baselineRecord}=baseline;
  if(digest(baselineRecord)!==baselineSha256)reject('production baseline digest differs');
  const builder=regular(path.resolve(installationRoot,baseline.builderFile));
  const builderBinding=baseline.files?.find(item=>item.path===baseline.builderFile);
  if(!inside(installationRoot,builder.realPath)||builder.sha256!==builderBinding?.sha256)reject('installation builder changed');
  const instance=regular(path.join(work,'input/instance.json'));
  if(instance.sha256!==receipt.materialization.instanceSha256)reject('materialized instance changed');
  if(build.command?.[0]!=='reference-fidelity'){
    const index=build.command?.indexOf('--instance');
    const commandMatches=(value,file)=>{
      if(!value)return false;
      const commandPath=path.resolve(report.options.project,value);
      return fs.existsSync(commandPath)&&fs.realpathSync(commandPath)===file.realPath;
    };
    if(!commandMatches(build.command?.[1],builder))reject('build command belongs to another installation builder');
    if(index<0||!commandMatches(build.command[index+1],instance))reject('build command used another instance');
  }
  let input={status:'EFFECTIVE_REQUIREMENT_ONLY',file:requirement,provenance:null};
  if(receipt.timing?.input){
    const original=bound(receipt.timing.input);let provenance=null;
    if(original.sha256!==requirement.sha256){
      const derived=receipt.timing.derivedInputs?.find(item=>item.sha256===requirement.sha256&&item.sourceHashes?.includes(original.sha256));
      if(!derived)reject('original input has no matching derived requirement');
      provenance=bound({path:derived.manifest,sha256:derived.manifestSha256});
      const document=readJSON(provenance.path);
      if(document.schemaVersion!=='prototype-builder.requirement-input/v1'||document.normalized?.sha256!==requirement.sha256||
        !document.sources?.some(item=>item.sha256===original.sha256&&(item.originalRealPath||path.resolve(item.originalPath))===original.realPath))reject('original input provenance differs');
      for(const item of document.sources)bound({path:item.snapshotPath,sha256:item.sha256});
      input={status:'BOUND_ORIGINAL',file:original,provenance};
    }
    // Auto-observed CLI input can be the effective MD; equal bytes do not prove an original-source lineage.
  }
  return {schemaVersion:'prototype-builder.delivery-identity/v1',
    installation:{root:installationRoot,sourceCommit:null,sourceCommitStatus:'UNKNOWN',
      sourceCommitReason:'Production evidence binds file bytes, not a repository commit; release baseHead and directory names are not commit attestations.',
      templateBaselineSha256:baselineSha256,builder},
    plan,input,requirement,run:{id:receipt.runId,receipt:receiptFile,build:buildFile,instance},
    delivery:{path:path.resolve(receipt.output),manifest},
    artifact:{format:report.format,entry:exported.entry,
      manifest:exported.files.find(item=>item.path===(report.export.exportManifest||report.export.manifestFile))},
    verification:{report:verificationFile,exitCode:report.verification.exitCode,exportPermission:permission,
      productionStatus:receipt.status,buildStatus:build.status,staticStatus:verification.static?.status||'UNKNOWN',
      browserStatus:verification.browser?.status||'UNKNOWN',coverageStatus:verification.coverage?.status||'UNKNOWN',
      offlineStatus:report.offline?.status||'NOT_RUN',nativeAcceptance:'NOT_RUN',milestonesRegistered:false}};
}

function lastJSON(stdout,required=true){
  for(const line of stdout.trim().split('\n').reverse())try{const value=JSON.parse(line);if(value&&typeof value==='object')return value;}catch{}
  if(required)fail('Public command did not return a structured result');
  return null;
}

/** Run the existing public commands in order. No planning or semantic decision is made here. */
export async function runDeliveryPipeline(input,{run=runProgressChild,root=ROOT}={}){
  const options={...input};
  if(options.dataPolicy!==undefined)deliveryDataPolicy(options.dataPolicy);
  for(const key of ['plan','project','delivery','out','evidence'])options[key]=path.resolve(options[key]);
  if(options.timingFile)options.timingFile=path.resolve(options.timingFile);
  // Presentation may be chosen explicitly; an existing request origin cannot be relabelled.
  resolvePresentationHost(options);
  const plan=readJSON(options.plan);
  if(plan.terminal!=='pc'||isCombinedPlan(plan))fail('This continuous entry accepts one reviewed PC artifact. Keep the existing produce entry for mobile or combined delivery plans.');
  const requirement=await resolveRequirementPath(options.plan,plan.requirement);
  const requirementSource=fs.readFileSync(requirement,'utf8');
  assertSupportedLayout({source:requirementSource,plan,stage:'delivery'});
  validateUsageIntent(plan.usageIntent,{source:requirementSource,required:true});
  const format=plan.usageIntent.deliveryFormat;
  if(!['single-html','split-files'].includes(format))fail('Unsupported current delivery format');
  if(options.dataPolicy==='clean'&&format!=='split-files')fail('clean delivery currently supports reviewed PC tree-record split files only');
  if(options.offlineCheck==='document'&&(format!=='single-html'||plan.frame!=='workbench'))fail('The document offline checker requires its supported workbench single-HTML scope; use manual for other scopes.');
  const dashboard=plan.pages.some(page=>page.kind==='dashboard');
  if(options.offlineCheck==='dashboard'&&(!dashboard||plan.frame!=='workbench'||plan.pages.some(page=>!['dashboard','workbench'].includes(page.kind))))fail('The dashboard offline checker requires a dashboard-only workbench delivery.');
  if(options.offlineCheck==='document'&&dashboard)fail('A dashboard must use its own offline checker');
  if(plan.requirementAttestation?.delivered==='PARTIAL'&&!options.partialPreview){
    fail('The plan declares PARTIAL. For a full delivery resolve the documented gaps first. For an explicitly partial preview, append --partial-preview to this command. This attempt did not create any delivery or evidence paths.','PARTIAL_PREVIEW_NOT_REQUESTED');
  }
  let targets,archivePath;
  try{
    if(format==='single-html'&&!/\.html$/i.test(options.out))fail('Single HTML output must use an .html file name','DELIVERY_OUTPUT_EXTENSION_REQUIRED');
    const outputs=pipelineOutputPaths(options,format);archivePath=outputs.find(row=>row.key==='handoff').path;
    targets=outputs.map(row=>({...row,path:newPath(row.path)}));assertSeparateOutputs(targets);
  }catch(error){
    if(['DELIVERY_OUTPUT_EXTENSION_REQUIRED','DELIVERY_OUTPUT_EXISTS','DELIVERY_OUTPUT_OVERLAP'].includes(error.code)){
      const recovery=suggestPathRecovery(options,{format,root,requirement});if(recovery)error.recovery=recovery;
    }
    throw error;
  }
  const protectedInputs=[regular(options.plan),regular(requirement)];
  if(options.timingFile){
    const current=readTimeline(options.timingFile);
    const gates=current.requirements?.filter(row=>row.artifactId===options.artifactId);
    if(current.T2||(options.artifactId?(gates?.length!==1||!gates[0].checks?.length):current.requirements?.length))fail('Use the existing open request and its declared artifact gate; no T0 or gate is created by deliver');
    protectedInputs.push(regular(options.timingFile));
  }
  assertPipelineLocations({root,project:options.project,targets:targets.map(row=>row.path),inputs:protectedInputs.map(row=>row.path)});
  if(options.preflight===true)return {status:'DELIVERY_COMMAND_READY',scope:'PATH_AND_USAGE_PREFLIGHT',exitCode:0,format,
    plan:regular(options.plan),requirement:regular(requirement),paths:targets,command:pipelineCommand(options,{root}),
    nextAction:'Execute command to run the existing planning, source, generation and verification gates. This preflight creates no delivery and grants no review or acceptance.',
    nativeAcceptance:'NOT_RUN',milestonesRegistered:false};
  if(options.timingFile)timingForCommand({options:{'timing-file':options.timingFile},inputFile:requirement});
  fs.mkdirSync(path.dirname(options.evidence),{recursive:true});
  if(throughAncestor(options.evidence)!==targets.find(row=>row.key==='evidence').path)fail('Evidence parent changed');
  fs.mkdirSync(options.evidence);
  const reportFile=path.join(options.evidence,'pipeline-report.json');
  const report={schemaVersion:'prototype-builder.delivery-pipeline/v1',startedAt:stamp(),status:'RUNNING',
    plan:regular(options.plan),requirement:regular(requirement),format,options,stages:[],
    nativeAcceptance:'NOT_RUN',milestonesRegistered:false,sourceCompletion:'NOT_UPGRADED',T1:null,T2:null};
  const persist=()=>{const tmp=path.join(options.evidence,'.pipeline-'+crypto.randomUUID()+'.tmp');fs.writeFileSync(tmp,JSON.stringify(report,null,2)+'\n',{flag:'wx'});fs.renameSync(tmp,reportFile);};
  persist();
  const stage=async(name,script,args)=>{
    if(options.timingFile)timingPhase(options.timingFile,'pipeline-'+name,{source:'deliver'});
    const startedAt=stamp(),start=performance.now();
    process.stderr.write('[交付进度] '+name+'\n');
    const outcome=await run(process.execPath,[path.join(root,'scripts',script),...args],{file:options.timingFile||null,capture:true});
    const prefix=String(report.stages.length+1).padStart(2,'0')+'-'+name;
    const stdoutFile=path.join(options.evidence,prefix+'.stdout.log'),stderrFile=path.join(options.evidence,prefix+'.stderr.log');
    fs.writeFileSync(stdoutFile,outcome.stdout||'',{flag:'wx'});fs.writeFileSync(stderrFile,outcome.stderr||'',{flag:'wx'});
    const row={name,script,args,startedAt,finishedAt:stamp(),elapsedMs:Math.round(performance.now()-start),
      exitCode:outcome.status??null,signal:outcome.signal||null,error:outcome.error?.message||null,
      stdout:regular(stdoutFile),stderr:regular(stderrFile)};
    report.stages.push(row);persist();
    if(outcome.error||outcome.signal||!Number.isInteger(outcome.status))fail('Command did not complete: '+name);
    return outcome;
  };
  try{
    const produceArgs=['--plan',options.plan,'--project',options.project,'--out',options.delivery,'--brief',...productionBrowserArgs(plan)];
    if(options.partialPreview)produceArgs.push('--partial-preview');
    if(options.businessFlowDiagram)produceArgs.push('--business-flow-diagram',options.businessFlowDiagram);
    if(options.timingFile)produceArgs.push('--timing-file',options.timingFile);
    const produced=await stage('produce','produce.mjs',produceArgs);
    const summary=lastJSON(produced.stdout,produced.status===0);
    if(produced.status!==0){
      const unavailable=browserUnavailableBlocker(summary?.browserAcceptance);
      if(unavailable)throw Object.assign(Error(unavailable.action),{code:unavailable.code,recovery:unavailable.recovery});
      const reasons=summary?.incompleteReasons;
      if(summary?.receiptStatus==='INCOMPLETE' && reasons?.length===1 &&
         reasons[0].code==='PARTIAL_PREVIEW_NOT_REQUESTED' && summary.executionBlockers?.length===0){
        fail(reasons[0].action,reasons[0].code);
      }
      fail(summary?.failureMessage||summary?.error||'Production stopped; see '+report.stages.at(-1).stderr.path,'PRODUCTION_FAILED');
    }
    if(!summary.evidenceFile||path.resolve(summary.output||'')!==options.delivery)fail('Production returned no matching current delivery/receipt');
    const receipt=readJSON(summary.evidenceFile);
    if(receipt.runId!==summary.runId||path.resolve(receipt.output||'')!==options.delivery||
      receipt.manifestSha256!==regular(path.join(options.delivery,'delivery-manifest.json')).sha256)fail('Production receipt does not bind this delivery');
    if(receipt.materialization?.planSha256!==report.plan.sha256||receipt.materialization?.requirementSha256!==report.requirement.sha256)fail('Production used different plan or requirement bytes');
    report.production={summary,receipt:regular(summary.evidenceFile)};persist();
    const verificationFile=path.join(options.evidence,'verification.json');
    const verified=await stage('verify','verify.mjs',['pc',options.delivery,'--browser','--browser-profile','interaction','--browser-gate',
      '--browser-out',path.join(options.evidence,'native-browser'),'--coverage-audit',summary.evidenceFile,'--report',verificationFile]);
    const verification=readJSON(verificationFile);
    report.verification={file:regular(verificationFile),exitCode:verified.status};
    const verificationOptions={delivery:options.delivery,receiptFile:summary.evidenceFile,
      verifyExitCode:verified.status,partialPreview:options.partialPreview,format,produceExitCode:produced.status};
    if(generatedPreviewEligible(verification,verificationOptions)){
      const preview=generatedPreviewPath(options.out),t=targets.find(row=>row.key==='generatedPreview');
      const sidecar=targets.find(row=>row.key==='generatedPreviewMetadata');
      if(!t||!sidecar||newPath(preview)!==t.path||newPath(preview+'.export.json')!==sidecar.path)fail('Generated preview path changed','DELIVERY_OUTPUT_OVERLAP');
      const result=await stage('generated-preview','export-static.mjs',['--delivery',options.delivery,'--out',preview]);
      if(result.status!==0)fail('Could not encode the generated unverified preview','GENERATED_PREVIEW_EXPORT_FAILED');
      const encoded=lastJSON(result.stdout);
      if(encoded.status!=='EXPORTED_STATIC_HTML'||path.resolve(encoded.html||'')!==preview||
         encoded.sourceManifestSha256!==receipt.manifestSha256)fail('Generated preview belongs to another delivery');
      const snapshot=snapshotPipelineExport(encoded);
      assertExportUnchanged(snapshot);
      assertCurrentVerificationBindings(verification,verificationOptions);
      for(const source of [report.plan,report.requirement,report.verification.file])if(regular(source.path).sha256!==source.sha256)fail('An input changed during unverified preview generation');
      const root=options.workspaceRoot??path.dirname(preview);
      const link=workspaceFileLink(root,snapshot.entry.path,snapshot.entry.sha256,'打开已生成页面（待浏览器验证）');
      const text='页面已生成，静态校验通过。当前环境未启动浏览器，交互与宿主预览未验收；这不是正式交付。';
      const finalReply={status:'GENERATED_PENDING_VERIFICATION',markdown:text+(link?'\n\n'+link.markdown:'\n\n未找到可用的工作区文件链接，请从当前任务打开产物。')};
      report.generatedPreview={entry:snapshot.entry,sidecar:snapshot.files[1],workspaceFile:link,sourceManifestSha256:encoded.sourceManifestSha256};
      report.status='GENERATED_PENDING_VERIFICATION';report.exitCode=0;report.exportPermission=null;
      report.browserVerification={status:'NOT_RUN',code:'BROWSER_VERIFICATION_UNAVAILABLE',originalExitCode:verified.status};
      report.offline={status:'NOT_RUN'};report.finishedAt=stamp();persist();
      return {status:report.status,exitCode:report.exitCode,reportFile,reportSha256:regular(reportFile).sha256,
        generatedPreview:report.generatedPreview,artifact:null,exportPermission:null,handoffPackage:null,finalReply,
        productionStatus:summary.receiptStatus,verificationReport:report.verification.file,browserVerification:report.browserVerification,
        offline:report.offline,nativeAcceptance:'NOT_RUN',milestonesRegistered:false,T1:null,T2:null,
        nextAction:'Send finalReply.markdown; retain the original failed browser receipt and verify later in a supported environment.'};
    }
    report.exportPermission=assertCurrentVerificationReport(verification,{delivery:options.delivery,receiptFile:summary.evidenceFile,
      verifyExitCode:verified.status,partialPreview:options.partialPreview});persist();
    let exported;
    if(format==='single-html'){
      const args=['--delivery',options.delivery,'--out',options.out];
      if(options.artifactId)args.push('--timing-file',options.timingFile,'--artifact-id',options.artifactId);
      const result=await stage('export','export-static.mjs',args);
      if(result.status!==0)fail('Static HTML export failed','EXPORT_FAILED');
      exported=lastJSON(result.stdout);
      if(exported.status!=='EXPORTED_STATIC_HTML'||path.resolve(exported.html||'')!==options.out||regular(options.out).sha256!==exported.sha256)fail('Static export returned another artifact');
    }else{
      const result=await stage('export','export-code.mjs',['--delivery',options.delivery,'--out',options.out,...(options.dataPolicy?['--delivery-data-policy',options.dataPolicy]:[])]);
      if(result.status!==0)fail('Split-files export failed','EXPORT_FAILED');
      exported=lastJSON(result.stdout);
      if(exported.status!=='EXPORTED_SPLIT_FILES'||path.resolve(exported.directory||'')!==options.out||
        !exported.manifestFile||path.resolve(exported.manifestFile)!==path.join(options.out,'delivery-manifest.json')||
        regular(exported.manifestFile).sha256!==exported.sha256)fail('Split export returned no matching manifest for the final directory');
      if(options.artifactId)registerTimingArtifact(options.timingFile,{id:options.artifactId,artifact:exported.manifestFile});
    }
    if(exported.sourceManifestSha256!==verification.target.manifest.sha256)fail('Export source manifest changed since verification');
    const exportedSnapshot=snapshotPipelineExport(exported);
    report.export=exported;report.exportSnapshot=exportedSnapshot;persist();
    if(options.offlineCheck==='document'){
      const result=await stage('offline','verify-static.mjs',['--html',options.out,'--delivery',options.delivery,'--plan',options.plan,
        '--out',path.join(options.evidence,'offline-document')]);
      report.offline=lastJSON(result.stdout);persist();
      if(result.status!==0||report.offline.status!=='PASS')fail('Independent offline document checks failed','OFFLINE_VERIFICATION_FAILED');
      const offline=readJSON(report.offline.reportFile);
      if(offline.status!=='PASS'||offline.inputsUnchanged!==true||offline.bindings?.html?.sha256!==exportedSnapshot.entry.sha256||
        path.resolve(offline.bindings?.html?.path||'')!==exportedSnapshot.entry.path)fail('Offline document report belongs to another exported artifact');
      report.offline.report=regular(report.offline.reportFile);
    }else if(options.offlineCheck==='dashboard'){
      let target=options.out;
      if(format==='split-files'){
        target=path.join(options.evidence,'isolated-dashboard');
        fs.cpSync(options.out,target,{recursive:true,errorOnExist:true,force:false});
        const manifest=readJSON(path.join(target,'delivery-manifest.json'));
        if(regular(path.join(target,'delivery-manifest.json')).sha256!==exported.sha256)fail('The isolated directory manifest differs from the final export');
        for(const [name,expected]of Object.entries(manifest.hashes||{})){
          const member=path.resolve(target,name);
          if(!inside(target,member)||regular(member).sha256!==expected)fail('The isolated directory member differs from the final export: '+name);
        }
      }
      const expectedEntry=format==='single-html'?exportedSnapshot.entry:regular(path.join(target,exported.entryFile));
      if(expectedEntry.sha256!==exportedSnapshot.entry.sha256)fail('Isolated dashboard entry differs from final export');
      assertExportUnchanged(exportedSnapshot);
      const output=path.join(options.evidence,'offline-dashboard');
      const result=await stage('offline','verify-dashboard-browser.mjs',[target,output]);
      report.offline={...lastJSON(result.stdout),report:regular(path.join(output,'report.json')),
        copiedEntireDirectory:format==='split-files'};persist();
      if(result.status!==0||report.offline.status!=='PASS')fail('Independent offline dashboard checks failed','OFFLINE_VERIFICATION_FAILED');
      const offline=readJSON(report.offline.report.path);
      if(offline.status!=='PASS'||path.resolve(offline.entry||'')!==expectedEntry.realPath||offline.entrySha256!==expectedEntry.sha256||
        offline.startedServer!==false||offline.fileOnly!==(format==='single-html'))fail('Offline dashboard report belongs to another exported artifact');
    }else report.offline={status:'NOT_RUN',reason:'This artifact requires its scenario-specific independent offline operations.'};
    assertExportUnchanged(exportedSnapshot);
    const finalSnapshot=snapshotPipelineExport(exported);
    if(JSON.stringify(finalSnapshot)!==JSON.stringify(exportedSnapshot))fail('Final export changed during verification');
    report.businessObjectRequirements=await readBusinessObjectRequirementsDelivery({deliveryDir:options.delivery,manifestSha256:verification.target.manifest.sha256});
    report.deliveryDescription=regular(path.join(options.delivery,'DELIVERY.md'));
    for(const source of [report.plan,report.requirement])if(regular(source.path).sha256!==source.sha256)fail('An input changed during this delivery; preserve the artifacts and review the changed request');
    report.status=report.exportPermission==='EXISTING_PARTIAL_PREVIEW_EXPORT'?'PREVIEW_READY':'ARTIFACTS_READY';
    report.exitCode=0;
    report.presentation=buildPipelinePresentation(options,exported,{root});
    if(options.artifactId)timingPhase(options.timingFile,'awaiting-operation-verification',{source:'deliver'});
    else if(options.timingFile)timingEvent(options.timingFile,'note',{source:'deliver',status:'files-verified',exportPermission:report.exportPermission});
    const timingFile=options.timingFile||summary.timing?.file;
    if(timingFile){const value=readTimeline(timingFile);report.timing=timingSummary(value,timingFile);}
    report.nativeVerificationNext=options.artifactId?buildNativeVerificationNext({timingFile:options.timingFile,artifactId:options.artifactId}):null;
    report.identity=buildDeliveryIdentity(report,{root});
    const workflow=await deliveryWorkflowObligations(report,report.identity);
    if(workflow)report.workflowObligations=workflow;
  }catch(error){
    report.status='FAIL';report.exitCode=1;report.failure={code:error.code||'DELIVERY_PIPELINE_FAILED',message:error.message,...(error.recovery?{recovery:error.recovery}:{})};
    if(options.timingFile)try{timingEvent(options.timingFile,'failure',{source:'deliver',stage:report.stages.at(-1)?.name,message:error.message});}catch{}
  }
  if(report.exitCode===0){
    report.handoffPackagePath=archivePath;
    if(isSmartDelivery(report.presentation.host)){
      report.presentation.normalEntry.reply='Use the completed deliver command’s finalReply.markdown for the verified offline files. A live browser URL is optional during an explicitly requested preview.';
    }else if(boundDeliveryHost(report.presentation.host)&&format==='single-html'){
      report.presentation.normalEntry.reply+=' The offline files are verified, but this host requires the bound service. Start presentation.preview.command and share the service finalReply.markdown only after READY_TO_SHARE.';
    }else{
      report.presentation.normalEntry.reply+=' Use handoffPackage.finalReply.markdown for the download links in the final reply.';
    }
  }
  report.finishedAt=stamp();persist();
  let handoffPackage=null;
  if(report.exitCode===0){
    try{
      const {createDeliveryBundle}=await import('./delivery-bundle.mjs');
      handoffPackage=await createDeliveryBundle({reportFile,output:archivePath,workspaceRoot:publicationBoundary(options,report.export)});
      if(isSmartDelivery(report.presentation.host)&&format==='split-files'&&handoffPackage.workspaceFile){
        const disclosure=deliveryCompleteness(report.exportPermission,handoffPackage.qualification).disclosure;
        handoffPackage.finalReply={...handoffPackage.finalReply,markdown:disclosure+handoffPackage.workspaceFile.markdown};
      }
    }catch(error){
      report.status='FAIL';report.exitCode=1;report.failure={code:'DELIVERY_BUNDLE_FAILED',message:error.message};
      delete report.handoffPackagePath;report.finishedAt=stamp();persist();
    }
  }
  let finalReply=handoffPackage?.finalReply;
  if(finalReply?.markdown&&format==='single-html'&&!isSmartDelivery(report.presentation.host)){
    // The normal preview and both downloads share one verified, host-managed service.
    const command=report.presentation.preview.command;
    command.args.push('--handoff-sha256',handoffPackage.sha256);
    if(boundDeliveryHost(report.presentation.host)){
      finalReply=pendingBoundDeliveryReply({host:report.presentation.host,command,artifact:report.presentation.artifact,handoffPackage,
        qualification:{status:report.status,productionStatus:report.production?.summary.receiptStatus||null,
          exportPermission:report.exportPermission,offline:report.offline?.status||'NOT_RUN'}});
      handoffPackage.finalReply=finalReply;
    }
  }
  return {...(finalReply?{finalReply}:{}),handoffPackage,status:report.status,exitCode:report.exitCode,reportFile,reportSha256:regular(reportFile).sha256,
    ...(report.failure?{failure:report.failure}:{}),format,artifact:report.export||null,
    productionStatus:report.production?.summary.receiptStatus||null,exportPermission:report.exportPermission||null,
    verificationReport:report.verification?.file||null,offline:report.offline||{status:'NOT_RUN'},
    businessObjectRequirements:report.businessObjectRequirements||null,deliveryDescription:report.deliveryDescription||null,
    nativeAcceptance:'NOT_RUN',milestonesRegistered:false,timing:report.timing||null,presentation:report.presentation||null,
    nativeVerificationNext:report.nativeVerificationNext||null,identity:report.identity||null,
    ...(handoffPackage?.workflowObligations?{workflowObligations:handoffPackage.workflowObligations}:{}),
    nextAction:['PARTIAL_PREVIEW_NOT_REQUESTED','BROWSER_VERIFICATION_UNAVAILABLE'].includes(report.failure?.code)?report.failure.message:report.status==='FAIL'
      ?'Inspect the current failure and reportFile, correct the reported cause, and use new output paths for the next verification. Keep this failed run and all original source states.'
      :finalReply?.status==='WAITING_FOR_BOUND_SERVICE'?finalReply.nextAction
      :finalReply?.markdown
        ?finalReply.nextAction||'Send finalReply.markdown in the current chat now. Keep the existing offline, coverage and native statuses. Use the receipt for any requested presentation or outstanding native gate; the verified files are already published.'
        :'Use the verified archive path and report the missing workspace link. Keep the current output in place and retain the original coverage and native statuses.'};
}
