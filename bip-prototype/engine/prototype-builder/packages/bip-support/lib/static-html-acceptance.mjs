import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {readStaticHtmlSource,renderStaticHtmlSnapshot} from './static-html-delivery.mjs';
import {readBusinessObjectRequirementsDelivery} from './mdf-business-object-document.mjs';
import {resolveRequirementPath} from '../scripts/requirement-plan.mjs';
import {PRODUCT_STATE_DIR,LEGACY_STATE_DIRS} from '../../core/src/product-identity.mjs';

const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const inside=(root,file)=>file===root||file.startsWith(root+path.sep);
const sourceRoot=fileURLToPath(new URL('../../../',import.meta.url));
const stateNames=[PRODUCT_STATE_DIR,...LEGACY_STATE_DIRS,'.prototype-builder-inputs'];
function failure(code,message,cause){return Object.assign(new Error(message,{cause}),{code});}
function need(condition,message){if(!condition)throw failure('STATIC_HTML_BINDING',message);}
function absolute(value,label){if(typeof value!=='string'||!value.trim())throw Error(label+' is required');return path.resolve(value);}
const binding=(file,bytes)=>({path:file,sha256:sha(bytes),bytes:bytes.length});
async function plain(file){
  const stat=await fs.lstat(file);
  need(stat.isFile()&&!stat.isSymbolicLink(),'Expected an ordinary input file: '+file);
  return fs.readFile(file);
}
async function canonical(file){
  let current=path.resolve(file);const rest=[];
  for(;;){
    try{return path.join(await fs.realpath(current),...rest);}
    catch(error){
      if(error.code!=='ENOENT')throw error;
      const parent=path.dirname(current);if(parent===current)throw error;
      rest.unshift(path.basename(current));current=parent;
    }
  }
}

/** Read-only byte binding. It does not authenticate authors or approve business semantics. */
export async function bindStaticHtmlInputs({htmlFile,deliveryDir,planFile}={}){
  try{
    htmlFile=absolute(htmlFile,'htmlFile');deliveryDir=absolute(deliveryDir,'deliveryDir');planFile=absolute(planFile,'planFile');
    const exportFile=htmlFile+'.export.json',manifestFile=path.join(deliveryDir,'delivery-manifest.json');
    const snapshot=await readStaticHtmlSource(deliveryDir);
    const [htmlBytes,exportBytes,planBytes]=await Promise.all([plain(htmlFile),plain(exportFile),plain(planFile)]);
    const exported=JSON.parse(exportBytes),plan=JSON.parse(planBytes),manifest=snapshot.manifest;
    need(plan&&typeof plan==='object'&&!Array.isArray(plan),'Plan must be an object');
    need(manifest.businessFlowInputs?.planSha256===sha(planBytes),'Original plan bytes differ from the delivered plan binding');
    const requirementFile=await resolveRequirementPath(planFile,plan.requirement);
    const requirementBytes=await plain(requirementFile);
    need(manifest.production?.requirementSha256===sha(requirementBytes),'Requirement bytes differ from the production binding');
    need(renderStaticHtmlSnapshot(snapshot).equals(htmlBytes),'Standalone HTML differs from the current official renderer and bound source');
    const businessObjectRequirements=await readBusinessObjectRequirementsDelivery({deliveryDir,manifestSha256:snapshot.manifestSha256});
    const preservedSourceStatuses={parityStatus:manifest.parityStatus??null,requirementAttestation:manifest.requirementAttestation??null};
    const expected={
      schemaVersion:'prototype-builder.static-html-export/v1',status:'EXPORTED_STATIC_HTML',
      output:path.basename(htmlFile),outputSha256:sha(htmlBytes),outputBytes:htmlBytes.length,
      sourceManifestSha256:snapshot.manifestSha256,sourceEntry:snapshot.entry,
      sourceFiles:snapshot.content.size,sourceBytes:snapshot.totalBytes,
      uniqueResourceContents:new Set([...snapshot.content.keys()].map(name=>manifest.hashes[name])).size,
      sourceFilesSha256:manifest.hashes,businessObjectRequirements,
      storageNamespace:'prototype-static:'+snapshot.manifestSha256,storageScope:'source-manifest-and-opened-document-address',
      offlineResources:'EMBEDDED',persistentServiceRequired:false,browserAcceptance:'NOT_RUN',preservedSourceStatuses
    };
    for(const [key,value] of Object.entries(expected))need(isDeepStrictEqual(exported?.[key],value),'Export sidecar differs from bound inputs: '+key);
    const sourceFiles=Object.fromEntries([...snapshot.content].map(([name,bytes])=>[name,binding(path.join(deliveryDir,...name.split('/')),bytes)]));
    const bindings={
      html:binding(htmlFile,htmlBytes),exportManifest:binding(exportFile,exportBytes),
      deliveryManifest:binding(manifestFile,snapshot.manifestBytes),plan:binding(planFile,planBytes),
      requirement:binding(requirementFile,requirementBytes),sourceFiles
    };
    const sourceStatuses={...preservedSourceStatuses,planRequirementAttestation:plan.requirementAttestation??null,
      semanticReview:plan.semanticReview?.status??null,businessObjectRequirements:businessObjectRequirements.status,sourceAuthentication:'UNVERIFIED'};
    return {htmlFile,deliveryDir,planFile,manifest,plan,requirementText:requirementBytes.toString('utf8'),businessObjectRequirements,sourceStatuses,bindings};
  }catch(error){
    if(error.code==='STATIC_HTML_BINDING')throw error;
    throw failure('STATIC_HTML_BINDING','Static HTML input binding failed: '+error.message,error);
  }
}

// Resolve before creating anything. An existing directory is never reused, even when empty.
async function freshOutput({htmlFile,deliveryDir,planFile,outputDir}){
  try{
    const requested=absolute(outputDir,'outputDir');
    try{await fs.lstat(requested);throw Error('Output already exists: '+requested);}catch(error){if(error.code!=='ENOENT')throw error;}
    const target=await canonical(requested),delivery=await canonical(absolute(deliveryDir,'deliveryDir'));
    const inputs=[absolute(htmlFile,'htmlFile'),absolute(planFile,'planFile'),path.join(delivery,'delivery-manifest.json')];
    const protectedRoots=[delivery,await canonical(sourceRoot)];
    for(const file of inputs){
      const actual=await canonical(file);
      for(const name of stateNames)protectedRoots.push(await canonical(path.join(path.dirname(actual),name)));
      // A sealed run may itself supply plan.json. Do not confuse the outer user
      // workspace named .prototype-builder with the project's run/input store.
      for(let dir=path.dirname(actual);dir!==path.dirname(dir);dir=path.dirname(dir)){
        const parent=path.dirname(dir),name=path.basename(parent);
        if(stateNames.includes(name)&&(/^run-/.test(path.basename(dir))||name.endsWith('-inputs')))protectedRoots.push(parent);
      }
    }
    for(const root of protectedRoots)if(inside(root,target)||inside(target,root))throw Error('Output overlaps a protected source or input store: '+root);
    await fs.mkdir(path.dirname(target),{recursive:true});
    if(await fs.realpath(path.dirname(target))!==path.dirname(target))throw Error('Output parent changed during resolution');
    await fs.mkdir(target);
    return target;
  }catch(error){throw failure('STATIC_HTML_OUTPUT','Unsafe static browser output: '+error.message,error);}
}

/** Independent local UI evidence. Original generation, export and timing records stay unchanged. */
export async function verifyStaticHtml({htmlFile,deliveryDir,planFile,outputDir}={}){
  const startedAt=new Date().toISOString(),start=performance.now(),runId=crypto.randomUUID();
  const input={htmlFile,deliveryDir,planFile},out=await freshOutput({...input,outputDir});
  const reportFile=path.join(out,'static-browser-acceptance.json'),checks=[];
  let bound=null,probe=null,after=null,error=null;
  const add=(id,status,detail={})=>checks.push({id,status,at:new Date().toISOString(),...detail});
  try{
    bound=await bindStaticHtmlInputs(input);
    add('binding.before','PASS',{scope:'input-binding'});
    try{
      const runProbe=bound.plan.pages?.some(page=>page.businessDialogs?.length)
        ?(await import('../browser/static-business-dialog.mjs')).runStaticBusinessDialogProbe
        :(await import('../browser/static-document.mjs')).runStaticDocumentProbe;
      probe=await runProbe({htmlFile:bound.htmlFile,outputDir:out,runId,manifest:structuredClone(bound.manifest),plan:structuredClone(bound.plan),bindings:structuredClone(bound.bindings)});
      if(!probe||!['PASS','FAIL','NOT_COVERED'].includes(probe.status)||!Array.isArray(probe.checks)||!probe.checks.length||
        new Set(probe.checks.map(check=>check?.id)).size!==probe.checks.length||
        probe.checks.some(check=>!check||typeof check.id!=='string'||!check.id.trim()||check.id!==check.id.trim()||!['PASS','FAIL','NOT_COVERED','NOT_APPLICABLE'].includes(check.status)))throw Error('Browser probe returned an invalid, empty or duplicate check result');
      if(bound.plan.pages?.some(page=>page.inlineAlerts?.length||page.businessDialogs?.some(dialog=>dialog.inlineAlerts?.length))){
        const alertProbe=await(await import('../browser/static-inline-alert.mjs')).runStaticInlineAlertProbe({htmlFile:bound.htmlFile,outputDir:out,runId,manifest:structuredClone(bound.manifest),plan:structuredClone(bound.plan),bindings:structuredClone(bound.bindings)});
        probe.checks.push(...alertProbe.checks);probe.artifacts.push(...alertProbe.artifacts);probe.inlineAlerts=alertProbe;
        if(alertProbe.status==='FAIL'||probe.status!=='FAIL'&&alertProbe.status==='NOT_COVERED')probe.status=alertProbe.status;
      }
      checks.push(...probe.checks);
      if(probe.status==='FAIL'&&!probe.checks.some(check=>check.status==='FAIL'))add('browser.result','FAIL',{reason:'Browser reported failure'});
      if(probe.status==='NOT_COVERED'&&!probe.checks.some(check=>check.status==='NOT_COVERED'))add('browser.result','NOT_COVERED',{reason:'Browser scope was not fully covered'});
    }catch(cause){
      error={code:cause.code||'STATIC_HTML_BROWSER',message:cause.message};
      add('browser.execution','FAIL',{...error});
    }
    // Keep the original probe independently, even if the following input recheck fails.
    await fs.writeFile(path.join(out,'probe-result.json'),JSON.stringify(probe??{status:'FAIL',error},null,2)+'\n',{flag:'wx'});
  }catch(cause){
    error={code:cause.code||'STATIC_HTML_BINDING',message:cause.message};
    add(bound?'evidence.write':'binding.before','FAIL',{...error});
  }
  if(bound)try{
    after=await bindStaticHtmlInputs(input);
    if(!isDeepStrictEqual(after.bindings,bound.bindings))throw Error('Original inputs changed during browser verification');
    add('binding.after','PASS',{scope:'input-binding'});
  }catch(cause){
    error={code:'STATIC_HTML_INPUT_CHANGED',message:cause.message};
    add('binding.after','FAIL',{scope:'input-binding',...error});
  }
  const counts={total:checks.length,PASS:0,FAIL:0,NOT_COVERED:0,NOT_APPLICABLE:0};
  for(const check of checks)counts[check.status]++;
  const status=counts.FAIL?'FAIL':counts.NOT_COVERED||!probe?'NOT_COVERED':'PASS';
  const limits=[...new Set([
    'Independent static-document UI checks only; not whole-requirement, backend or native RP certification.',
    'PARTIAL, semantic review and business-object document readiness remain as declared; hashes do not authenticate source identity.',
    'No T0, T1, T2 or original receipt is written or upgraded.',
    ...(Array.isArray(probe?.limits)?probe.limits:[])
  ])];
  const report={
    schemaVersion:'prototype-builder.static-html-acceptance/v1',runId,status,reportFile,
    timing:{startedAt,completedAt:new Date().toISOString(),elapsedMs:performance.now()-start},
    bindings:bound?.bindings??null,afterBindings:after?.bindings??null,
    inputsUnchanged:bound?Boolean(after&&isDeepStrictEqual(after.bindings,bound.bindings)):null,
    sourceStatuses:bound?.sourceStatuses??null,businessObjectRequirements:bound?.businessObjectRequirements??null,
    checks,counts,coverage:probe?.coverage??{status:'NOT_RUN',scope:'static-document'},probe,limits,
    sourceAuthentication:{status:'UNVERIFIED',note:'Byte consistency and observed UI behavior do not authenticate authors or original requirement semantics.'},
    ...(error?{error}:{})
  };
  await fs.writeFile(reportFile,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  return report;
}
