#!/usr/bin/env node
// Rebuild the existing component demonstration from its exact C20 model/mock
// through the current official generator. The C19 original remains untouched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {collectPreviewSource,previewSourcePaths,comparePreviewPaths} from '../packages/bip-support/lib/template-preview-contract.mjs';
import {validateOriginalPreviewCss,createPreviewCssContract,previewExecutionEnvironment} from '../packages/bip-support/lib/template-preview-precompiled.mjs';
import {sourceInventory} from './refresh-template-lab-previews.mjs';
import {prepareDashboard} from '../packs/bip-web/runtime/bip-tailwind/scripts/dashboard-instance.mjs';
const ROOT=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const GENERATOR='scripts/refresh-dashboard-components-preview.mjs';
const MODEL='scripts/template-lab-dashboard-components-model.json';
const MOCK='scripts/template-lab-dashboard-components-mock.json';
const ORIGIN='scripts/template-lab-dashboard-components-origin.json';
const REQUIREMENTS='scripts/template-lab-dashboard-components-requirements.md';
const OUTPUT='assets/runtime/examples/template-demos/dashboard-components';
const BUILDER='packs/bip-web/runtime/bip-tailwind/scripts/build.mjs';
const BASELINE='packages/bip-support/template-baseline.lock.json';
const SCHEMA='prototype-builder.component-template-preview-source/v1';
const MODEL_SHA='741c5c220bdb4b08a35f701434420b91c203de244eb3f5b5b23c1c3723f26efa';
const MOCK_SHA='14863a27507ae7d64614c26d607d2ba3236c5f7fc58fc9868a76bce7c06e0271';
const GENERATED_MOCK_SHA='d0dc732565b566ca0aacf2eac044fb837c3146616f02b5bfd76e524bd951b310';
const posix=value=>value.split(path.sep).join('/');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const json=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n');
function filesIn(directory) {
  return fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>comparePreviewPaths(a.name,b.name)).flatMap(entry=>{
    const file=path.join(directory,entry.name);
    if(entry.isDirectory())return filesIn(file);
    if(!entry.isFile())throw new Error('Preview member is not a regular file');
    return [file];
  });
}
function inventory(root) {
  return collectPreviewSource(root,'dashboard-components');
}

function inputCheck(root) {
  if(hash(fs.readFileSync(path.join(root,MODEL)))!==MODEL_SHA||hash(fs.readFileSync(path.join(root,MOCK)))!==MOCK_SHA)throw new Error('Original component model/mock changed; do not silently substitute inputs');
}
export function checkDashboardComponents({root=ROOT,output=path.join(root,OUTPUT)}={}) {
  const errors=[];let provenance,manifest,preview;
  try{inputCheck(root);provenance=json(path.join(output,'source-provenance.json'));manifest=json(path.join(output,'delivery-manifest.json'));preview=json(path.join(output,'preview-manifest.json'));}
  catch(error){return {status:'FAIL',errors:[error.message]};}
  const source=inventory(root);
  if(provenance.schemaVersion!==SCHEMA||provenance.currentSource.fingerprint!==source.fingerprint)errors.push('SOURCE_STALE: rebuild component preview');
  if(provenance.originalConfiguredInputsUnchanged!==true||provenance.runtimeMatchesCurrentSource!==true)errors.push('Component provenance drift');
  if(hash(fs.readFileSync(path.join(output,'delivery-manifest.json')))!==provenance.build.manifestSha256)errors.push('Component delivery manifest drift');
  if(hash(fs.readFileSync(path.join(output,'data/mock.json')))!==GENERATED_MOCK_SHA)errors.push('Original simulated component data changed');
  if(manifest.inputType!=='template-demo'||manifest.parityStatus!=='NOT_RUN'||JSON.stringify(manifest.templates)!==JSON.stringify(['StandardDashboardTinperTemplate']))errors.push('Unexpected component preview contract');
  for(const file of manifest.files||[]) {
    if(path.isAbsolute(file)||file.split(/[\\/]/).includes('..')){errors.push('Unsafe generated member');continue;}
    const full=path.join(output,file);if(!fs.existsSync(full)||hash(fs.readFileSync(full))!==manifest.hashes[file])errors.push('Generated file drift: '+file);
  }
  const declared=new Set();
  if(preview.demo!=='dashboard-components'||preview.memberCount!==preview.members.length)errors.push('Component closure contract drift');
  for(const member of preview.members) {
    if(!member.path.startsWith(OUTPUT+'/')||member.path.split(/[\\/]/).includes('..')){errors.push('Unsafe preview member');continue;}
    const relative=member.path.slice(OUTPUT.length+1),full=path.join(output,relative);
    if(declared.has(relative))errors.push('Duplicate preview member');declared.add(relative);
    if(!fs.existsSync(full)||fs.statSync(full).size!==member.bytes||hash(fs.readFileSync(full))!==member.sha256)errors.push('Component closure drift: '+relative);
  }
  for(const file of filesIn(output)){const relative=posix(path.relative(output,file));if(relative!=='preview-manifest.json'&&!declared.has(relative))errors.push('Undeclared preview member: '+relative);}
  return {status:errors.length?'FAIL':'PASS',sourceFingerprint:source.fingerprint,sourceFiles:source.files.length,generatedFiles:manifest.files.length,errors};
}
function publish(source,destination) {
  if(fs.existsSync(destination)) {
    const previous=json(path.join(destination,'source-provenance.json'));
    if(previous.schemaVersion!==SCHEMA&&!(previous.kind==='original-template-components-with-simulated-data'&&previous.build?.manifestSha256==='559ef8ad15f259ea4453e5cfa07c7bdff7f6f25cd8ebb50b608df6d2501204de'))throw new Error('Refusing to replace unowned component preview');
  }
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  const suffix='.refresh-'+crypto.randomUUID(),stage=destination+suffix,backup=stage+'-previous';fs.cpSync(source,stage,{recursive:true});let moved=false;
  try{if(fs.existsSync(destination)){fs.renameSync(destination,backup);moved=true;}fs.renameSync(stage,destination);}
  catch(error){if(moved&&!fs.existsSync(destination))fs.renameSync(backup,destination);throw error;}
  finally{fs.rmSync(stage,{recursive:true,force:true});}
  if(moved)fs.rmSync(backup,{recursive:true,force:true});
}
export async function refreshDashboardComponents({root=ROOT,output}={}) {
  await validateOriginalPreviewCss({root,terminal:'pc'});
  inputCheck(root);const source=inventory(root),model=json(path.join(root,MODEL)),mock=json(path.join(root,MOCK)),origin=json(path.join(root,ORIGIN));
  prepareDashboard(model.dashboard,mock.datasets,model.requiredActions);
  const destination=output?path.resolve(output):path.join(root,OUTPUT);
  if(destination!==path.join(root,OUTPUT)&&(destination===root||destination.startsWith(root+path.sep)))throw new Error('Use dashboard-components or an output outside the repository');
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'dashboard-components-preview-')),stagedRoot=path.join(temporary,'source'),rendered=path.join(temporary,'rendered');
  try {
    for(const relative of previewSourcePaths(source)){const target=path.join(stagedRoot,relative);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,relative),target);}
    if(fs.existsSync(path.join(root,BASELINE)))fs.copyFileSync(path.join(root,BASELINE),path.join(stagedRoot,BASELINE));
    fs.copyFileSync(path.join(root,MODEL),path.join(stagedRoot,'packs/bip-web/runtime/bip-tailwind/templates/StandardDashboardTinperTemplate/model.json'));
    const cssContract=path.join(temporary,'preview-css-contract.json');write(cssContract,await createPreviewCssContract({root,id:'dashboard-components'}));
    const result=spawnSync(process.execPath,[path.join(stagedRoot,BUILDER),'--precompiled-only','true','--preview-css-contract',cssContract,'--template','StandardDashboardTinperTemplate','--frame','workbench','--name','dashboard-components','--mock',path.join(stagedRoot,MOCK),'--out',rendered,'--workdir',path.join(temporary,'work')],{cwd:stagedRoot,encoding:'utf8'});
    if(result.status!==0)throw new Error('Official component preview build failed:\n'+result.stdout+result.stderr);
    if(inventory(root).fingerprint!==source.fingerprint)throw new Error('Component source changed during build');
    const bytes=fs.readFileSync(path.join(rendered,'delivery-manifest.json')),manifest=JSON.parse(bytes);
    fs.copyFileSync(path.join(root,MODEL),path.join(rendered,'demo-model.json'));
    fs.copyFileSync(path.join(root,REQUIREMENTS),path.join(rendered,'DEMO_REQUIREMENTS.md'));
    write(path.join(rendered,'source-provenance.json'),{
      schemaVersion:SCHEMA,version:2,kind:'original-template-components-with-simulated-data',generatedBy:GENERATOR,
      source:origin.source,originalTemplate:origin.originalTemplate,mockData:true,
      originalConfiguredInputsUnchanged:true,runtimeBuilderAndComponentsUnchanged:false,runtimeMatchesCurrentSource:true,
      currentSource:{...source},
      inputs:{model:{path:MODEL,sha256:MODEL_SHA},mock:{path:MOCK,sha256:MOCK_SHA}},coverage:origin.coverage,
      build:{inputType:manifest.inputType,frame:manifest.frame,generatedFilesModified:false,manifestSha256:hash(bytes),generatedFiles:manifest.files.length},
      previousBuild:origin.build,limits:['All data and component configuration remain the exact C20 synthetic inputs.','Current native runtime includes a funnel-caption correctness fix; no original AIG seven-page recovery is claimed.','The C19 original default remains a physical historical reference.','Generated parityStatus NOT_RUN is preserved.']
    });
    const members=filesIn(rendered).map(file=>{const bytes=fs.readFileSync(file),relative=posix(path.relative(rendered,file));return {path:OUTPUT+'/'+relative,bytes:bytes.length,sha256:hash(bytes),role:relative.endsWith('.html')?'page':'demo-owned',refBasis:'official-build'};});
    write(path.join(rendered,'preview-manifest.json'),{schemaVersion:'prototype-builder.skill-preview/v1',kind:'skill-preview',root:'skill',demo:'dashboard-components',entry:OUTPUT+'/index.html',pageCount:1,memberCount:members.length,sourceManifestSha256:hash(bytes),generatedBy:GENERATOR,members});
    const checked=checkDashboardComponents({root,output:rendered});if(checked.status!=='PASS')throw new Error(checked.errors.join('\n'));
    publish(rendered,destination);return {...checkDashboardComponents({root,output:destination}),output:destination,execution:previewExecutionEnvironment(root)};
  }finally{fs.rmSync(temporary,{recursive:true,force:true});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const args=process.argv.slice(2),index=args.indexOf('--out'),output=index<0?undefined:args[index+1];
    if(args.some((arg,i)=>arg!=='--check'&&arg!=='--out'&&args[i-1]!=='--out')||(index>=0&&(!output||output.startsWith('--'))))throw new Error('Usage: node scripts/refresh-dashboard-components-preview.mjs [--check] [--out DIRECTORY]');
    const result=args.includes('--check')?checkDashboardComponents({output}):await refreshDashboardComponents({output});console.log(JSON.stringify(result,null,2));if(result.status!=='PASS')process.exitCode=1;
  }catch(error){console.error(error.message);process.exitCode=1;}
}
