#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {resolveRequirementPath} from '../packages/bip-support/scripts/requirement-plan.mjs';
import {readTimeline} from '../packages/bip-support/lib/delivery-timing.mjs';
import {validateUsageIntent} from '../packages/bip-support/lib/usage-intent.mjs';
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

function existingTiming(file,scope){
 const target=path.resolve(file),value=readTimeline(target);
 if(value.T1||value.T2||value.status==='VERIFIED_COMPLETE'||value.verifications?.length)throw Error('Laboratory generation needs an existing unverified timing request; operation evidence cannot be reused.');
 const expected=(scope==='both'?['document','dashboard']:[scope]).sort();
 const gates=value.requirements;
 if(!Array.isArray(gates)||gates.length!==expected.length||new Set(gates.map(g=>g.artifactId)).size!==expected.length||
   JSON.stringify(gates.map(g=>g.artifactId).sort())!==JSON.stringify(expected)||
   gates.some(g=>!Array.isArray(g.checks)||!g.checks.length||g.checks.some(c=>typeof c!=='string'||!c)))
  throw Error('Existing timing gate must name exactly the actual '+expected.join(' and ')+' artifacts and their operations.');
 return {file:target,requestId:value.requestId,T0:value.T0,scope:value.scope,gateSha256:hash(Buffer.from(JSON.stringify(gates)))};
}

/** Both laboratory entries use the public production chain; this does not review or verify a plan. */
async function buildReviewedDemo({planFile,outDir,timingFile},mode){
 const input=path.resolve(planFile),out=path.resolve(outDir),planBytes=await fs.readFile(input),plan=JSON.parse(planBytes);
 if(out===root||out.startsWith(root+path.sep))throw Error('Build the demonstration outside the skill source directory, then stage the verified export for the laboratory.');
 if(plan.terminal!=='pc'||plan.semanticReview?.status!=='complete'||!plan.semanticReview.reviewer?.trim()||plan.semanticReview.unresolved?.length)throw Error('A previously reviewed PC plan is required; this command never signs a draft.');
 const pages=Array.isArray(plan.pages)?plan.pages:[];
 const hasDashboard=pages.some(page=>page.kind==='dashboard');
 const scope=hasDashboard?(pages.every(page=>page.kind==='dashboard')?'dashboard':'both'):'document';
 if(mode==='dashboard'){
  if(!pages.length||scope!=='dashboard')throw Error('The dashboard demonstration needs a reviewed pure dashboard plan; document or combined plans use build-document-demo.');
 }else if(!pages.some(page=>page.kind==='edit'))throw Error('The demonstration needs an actual document editor in the reviewed plan.');
 if(!['skip','generate'].includes(plan.businessFlowDiagram?.choice))throw Error('The reviewed plan must explicitly declare its business-flow diagram choice.');
 const requirement=await resolveRequirementPath(input,plan.requirement),requirementBytes=await fs.readFile(requirement);
 const usageIntent=validateUsageIntent(plan.usageIntent,{source:requirementBytes.toString('utf8'),required:true});
 if(usageIntent.frame!=='workbench'||usageIntent.deliveryFormat!=='single-html')throw Error('Laboratory single-HTML demonstrations require confirmed workbench + single-html usage; use the normal produce and declared exporter for other formats.');
 const timing=timingFile?existingTiming(timingFile,scope):null,timed=timing?['--timing-file',timing.file]:[];
 await fs.mkdir(path.dirname(out),{recursive:true});await fs.mkdir(out);
 const project=path.join(out,'project'),delivery=path.join(out,'native'),logs=path.join(out,'logs');await fs.mkdir(logs);
 const usageIntentFile=path.join(out,'usage-intent.json');await fs.writeFile(usageIntentFile,JSON.stringify(usageIntent,null,2)+'\n',{flag:'wx'});
 const start=Date.now(),report={version:1,kind:mode==='dashboard'?'production-generated-dashboard-demonstration':'production-generated-document-demonstration',scope,usageIntent,status:'RUNNING',startedAt:new Date().toISOString(),plan:{file:input,sha256:hash(planBytes)},requirement:{file:requirement,sha256:hash(requirementBytes)},reviewer:plan.semanticReview.reviewer,attestation:plan.requirementAttestation||null,...(timing?{timing}:{}),steps:[],artifacts:[]};
 const write=()=>fs.writeFile(path.join(out,'demo-manifest.json'),JSON.stringify({...report,elapsedMs:Date.now()-start},null,2)+'\n');
 async function run(name,args){
  const begin=Date.now(),startedAt=new Date().toISOString(),stdout=[],stderr=[];let error=null;
  console.log(JSON.stringify({phase:name,elapsedMs:begin-start}));
  const exitCode=await new Promise(resolve=>{
   const child=spawn(process.execPath,args,{cwd:root,stdio:['ignore','pipe','pipe']});
   child.stdout.on('data',bytes=>stdout.push(bytes));child.stderr.on('data',bytes=>{stderr.push(bytes);process.stderr.write(bytes);});
   child.on('error',failure=>{error=failure.message;});child.on('close',code=>resolve(code));
  });
  const output=Buffer.concat(stdout),errors=Buffer.concat(stderr);
  const stdoutFile=path.join(logs,name+'.stdout.log'),stderrFile=path.join(logs,name+'.stderr.log');
  await fs.writeFile(stdoutFile,output);await fs.writeFile(stderrFile,errors);
  report.steps.push({name,command:[process.execPath,...args],cwd:root,startedAt,finishedAt:new Date().toISOString(),exitCode,elapsedMs:Date.now()-begin,stdoutFile,stderrFile,...(error?{error}:{})});await write();
  if(exitCode!==0||error)throw Error(name+' failed; see '+stderrFile+(error?': '+error:''));
  return output.toString('utf8');
 }
 try{
  await run('prepare',[path.join(root,'scripts/requirement-plan.mjs'),'prepare','--requirement',requirement,'--terminal','pc','--memory',project,'--usage-intent',usageIntentFile,'--recommend-output',path.join(out,'recommendation.json'),...timed]);
  const production=JSON.parse(await run('produce',[path.join(root,'scripts/produce.mjs'),'--plan',input,'--project',project,'--out',delivery,'--business-flow-diagram',plan.businessFlowDiagram.choice,...(plan.requirementAttestation?.delivered==='PARTIAL'?['--partial-preview']:[]),'--brief',...timed]));
  if(!production.evidenceFile)throw Error('Normal production did not return an actual receipt.');
  const receiptBytes=await fs.readFile(production.evidenceFile);
  report.productionReceipt={file:production.evidenceFile,sha256:hash(receiptBytes),status:production.receiptStatus||production.status};
  const batch=await fs.readFile(path.join(delivery,'delivery-batch-manifest.json'),'utf8').then(JSON.parse,error=>{if(error.code==='ENOENT')return null;throw error;});
  if(batch){
   if(scope!=='both')throw Error('Unexpected combined production result for a single-scope demonstration.');
   for(const [from,to] of [['document.html','prototype.html'],['dashboard.html','dashboard.html']]){
    const bytes=await fs.readFile(path.join(delivery,from));await fs.writeFile(path.join(out,to),bytes,{flag:'wx'});report.artifacts.push({file:to,sha256:hash(bytes),source:path.join(delivery,from)});
   }
   report.batchManifest={file:path.join(delivery,'delivery-batch-manifest.json'),sha256:hash(await fs.readFile(path.join(delivery,'delivery-batch-manifest.json')))};
  }else{
   if(scope==='both')throw Error('Combined demonstration did not return both production artifacts.');
   const filename=scope==='dashboard'?'dashboard.html':'prototype.html',single=path.join(out,filename);
   await run('export',[path.join(root,'scripts/export-static.mjs'),'--delivery',delivery,'--out',single,...timed,...(timing?['--artifact-id',scope]:[])]);
   report.artifacts.push({file:filename,sha256:hash(await fs.readFile(single)),source:single+'.export.json'});
  }
  if(hash(await fs.readFile(input))!==report.plan.sha256||hash(await fs.readFile(requirement))!==report.requirement.sha256)throw Error('Reviewed source changed while the demonstration was building.');
  if(timing){
   const value=readTimeline(timing.file);
   if(value.requestId!==timing.requestId||value.T0!==timing.T0||hash(Buffer.from(JSON.stringify(value.requirements)))!==timing.gateSha256)throw Error('Existing timing request or quality gate changed during laboratory generation.');
   if(value.T1||value.T2)throw Error('Laboratory generation cannot claim operation milestones.');
   report.timing={...timing,status:value.status,phase:value.phase,T1:value.T1,T2:value.T2};
  }
  report.status='EXPORTED_REQUIRES_BROWSER_ACCEPTANCE';report.browserAcceptance='NOT_RUN';report.finishedAt=new Date().toISOString();await write();return report;
 }catch(error){report.status='FAIL';report.error=error.message;report.finishedAt=new Date().toISOString();await write();throw error;}
}

/** Existing API and document/combined filenames are preserved. */
export async function buildDocumentDemo(options){return buildReviewedDemo(options,'document');}
export async function buildDashboardDemo(options){return buildReviewedDemo(options,'dashboard');}

export async function runDemoCli(build,args){
 try{
  if(args.length===1&&args[0]==='--help'){console.log('--plan <reviewed PC plan.json> --out <new demonstration directory> [--timing-file <existing same-request timeline with scope gate>]');return;}
  const options={};
  for(let i=0;i<args.length;i+=2){if(!['--plan','--out','--timing-file'].includes(args[i])||!args[i+1]||args[i+1].startsWith('--')||options[args[i]])throw Error('Use --plan <reviewed plan.json> --out <new demonstration directory> [--timing-file <existing timeline>]');options[args[i]]=args[i+1];}
  if(!options['--plan']||!options['--out'])throw Error('Use --plan <reviewed plan.json> --out <new demonstration directory> [--timing-file <existing timeline>]');
  const result=await build({planFile:options['--plan'],outDir:options['--out'],timingFile:options['--timing-file']});
  console.log(JSON.stringify({status:result.status,manifest:path.join(path.resolve(options['--out']),'demo-manifest.json'),artifacts:result.artifacts,browserAcceptance:result.browserAcceptance,...(result.timing?{timing:result.timing}:{})}));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)await runDemoCli(buildDocumentDemo,process.argv.slice(2));
