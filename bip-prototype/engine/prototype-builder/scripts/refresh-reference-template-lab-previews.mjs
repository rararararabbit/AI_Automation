#!/usr/bin/env node
// Current equivalents of the five named, still-supported reference templates.
// Historical snapshots keep their original bytes; this recipe uses official sources.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {previewRecipe,collectPreviewSource,previewSourcePaths,previewClosure,previewHash} from '../packages/bip-support/lib/template-preview-contract.mjs';
import {validateOriginalPreviewCss,previewExecutionEnvironment} from '../packages/bip-support/lib/template-preview-precompiled.mjs';

const ROOT=fileURLToPath(new URL('../',import.meta.url)),recipe=previewRecipe('reference-current');
const SCHEMA='prototype-builder.template-lab-reference-source/v1';
const BUILDER='packs/bip-web/runtime/bip-tailwind/scripts/build.mjs';
const BASELINE='packages/bip-support/template-baseline.lock.json';
const json=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n');
function aliases(){
  const routes={},prefix='/examples/template-demos/';
  for(const file of recipe.pages){
    const old=file==='PurchaseRiskAnalysisDashboard.html'?'data-dashboards/':'reference-examples/';
    routes[prefix+old+file]=prefix+'reference-current/'+file;
  }
  return {schemaVersion:1,kind:'template-lab-http-aliases',routes};
}
export function checkReferencePreview({root=ROOT,output=path.join(root,recipe.directory),gallery=true}={}){
  const errors=[];
  try{
    const provenance=json(path.join(output,'source-provenance.json')),manifest=json(path.join(output,'delivery-manifest.json')),preview=json(path.join(output,'preview-manifest.json'));
    const source=collectPreviewSource(root,recipe.id);
    if(provenance.schemaVersion!==SCHEMA||provenance.source.fingerprint!==source.fingerprint)errors.push('SOURCE_STALE: current reference preview');
    if(provenance.build.manifestSha256!==previewHash(fs.readFileSync(path.join(output,'delivery-manifest.json'))))errors.push('Reference delivery manifest drift');
    if(manifest.platform!=='pc'||manifest.inputType!=='template-demo'||manifest.parityStatus!=='NOT_RUN'||JSON.stringify(manifest.templates)!==JSON.stringify(recipe.pages.map(file=>file.slice(0,-5))))errors.push('Unexpected reference preview contract');
    for(const member of manifest.files||[]){
      if(path.isAbsolute(member)||member.split(/[\\/]/).includes('..')){errors.push('Unsafe member');continue;}
      const file=path.join(output,member);
      if(!fs.existsSync(file)||previewHash(fs.readFileSync(file))!==manifest.hashes?.[member])errors.push('Generated member drift: '+member);
    }
    const actual=previewClosure(output).filter(file=>file.path!=='preview-manifest.json');
    const expected=preview.members.map(file=>({path:file.path.slice(recipe.directory.length+1),bytes:file.bytes,sha256:file.sha256}));
    if(preview.schemaVersion!=='prototype-builder.skill-preview/v1'||preview.demo!==recipe.id||preview.memberCount!==preview.members.length||preview.members.some(file=>!file.path.startsWith(recipe.directory+'/'))||JSON.stringify(actual)!==JSON.stringify(expected))errors.push('Reference preview closure drift');
    if(JSON.stringify(json(path.join(output,'legacy-routes.json')))!==JSON.stringify(aliases()))errors.push('Reference route drift');
    if(gallery){
      const guide=fs.readFileSync(path.join(root,'assets/runtime/template-lab/guide.html'),'utf8');
      for(const file of recipe.pages)if(!guide.includes('href="examples/template-demos/reference-current/'+file+'"'))errors.push('Reference guide link drift: '+file);
    }
    return {status:errors.length?'FAIL':'PASS',sourceFingerprint:source.fingerprint,sourceFiles:source.files.length,generatedFiles:manifest.files.length,pages:recipe.pages,errors};
  }catch(error){return {status:'FAIL',errors:[...errors,error.message]};}
}
function publish(source,destination){
  if(fs.existsSync(destination)&&json(path.join(destination,'source-provenance.json')).schemaVersion!==SCHEMA)throw Error('Refusing to replace an unowned reference preview');
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  const staged=destination+'.refresh-'+crypto.randomUUID(),previous=staged+'-previous';fs.cpSync(source,staged,{recursive:true});let moved=false;
  try{if(fs.existsSync(destination)){fs.renameSync(destination,previous);moved=true;}fs.renameSync(staged,destination);}
  catch(error){if(moved&&!fs.existsSync(destination))fs.renameSync(previous,destination);throw error;}
  finally{fs.rmSync(staged,{recursive:true,force:true});}
  if(moved)fs.rmSync(previous,{recursive:true,force:true});
}
export async function refreshReferencePreview({root=ROOT,output}={}){
  await validateOriginalPreviewCss({root,terminal:'pc'});
  const source=collectPreviewSource(root,recipe.id),destination=output?path.resolve(output):path.join(root,recipe.directory);
  if(destination!==path.join(root,recipe.directory)&&(destination===root||destination.startsWith(root+path.sep)))throw Error('Use reference-current or an output outside the repository');
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'reference-lab-refresh-')),stagedRoot=path.join(temporary,'source'),rendered=path.join(temporary,'rendered');
  try{
    for(const relative of previewSourcePaths(source)){const target=path.join(stagedRoot,relative);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,relative),target);}
    if(fs.existsSync(path.join(root,BASELINE)))fs.copyFileSync(path.join(root,BASELINE),path.join(stagedRoot,BASELINE));
    const result=spawnSync(process.execPath,[path.join(stagedRoot,BUILDER),'--precompiled-only','true','--template',recipe.pages.map(file=>file.slice(0,-5)).join(','),'--name','template-lab-references','--frame','workbench','--out',rendered,'--workdir',path.join(temporary,'work')],{cwd:stagedRoot,encoding:'utf8'});
    if(result.status!==0)throw Error('Official reference preview build failed:\n'+result.stdout+result.stderr);
    if(collectPreviewSource(root,recipe.id).fingerprint!==source.fingerprint)throw Error('Reference source changed during build');
    const manifestBytes=fs.readFileSync(path.join(rendered,'delivery-manifest.json')),manifest=JSON.parse(manifestBytes);
    write(path.join(rendered,'legacy-routes.json'),aliases());
    write(path.join(rendered,'source-provenance.json'),{schemaVersion:SCHEMA,kind:'current-reference-template-lab-preview',generatedBy:recipe.generator,source,
      input:{templates:manifest.templates,modelOverrides:[],mock:'packs/bip-web/runtime/bip-tailwind/data/mock.json'},
      build:{builder:BUILDER,nodeRuntime:'Node.js >=22',manifestSha256:previewHash(manifestBytes),generatedFiles:manifest.files.length,parityStatus:manifest.parityStatus},
      compatibility:{mode:'http-redirect',aliases:'legacy-routes.json',historicalPhysicalSnapshotsPreserved:true}});
    const members=previewClosure(rendered).map(file=>({...file,path:recipe.directory+'/'+file.path,role:file.path.endsWith('.html')?'page':'demo-owned',refBasis:'official-build'}));
    write(path.join(rendered,'preview-manifest.json'),{schemaVersion:'prototype-builder.skill-preview/v1',kind:'skill-preview',root:'skill',demo:recipe.id,entry:recipe.directory+'/catalog.html',pageCount:recipe.pages.length,memberCount:members.length,sourceManifestSha256:previewHash(manifestBytes),generatedBy:recipe.generator,members});
    const checked=checkReferencePreview({root,output:rendered,gallery:false});if(checked.status!=='PASS')throw Error(checked.errors.join('\n'));
    publish(rendered,destination);
    return {...checkReferencePreview({root,output:destination,gallery:!output}),output:destination,execution:previewExecutionEnvironment(root)};
  }finally{fs.rmSync(temporary,{recursive:true,force:true});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const args=process.argv.slice(2),index=args.indexOf('--out'),output=index<0?undefined:args[index+1];
    if(args.some((arg,i)=>arg!=='--check'&&arg!=='--out'&&args[i-1]!=='--out')||(index>=0&&(!output||output.startsWith('--'))))throw Error('Usage: node scripts/refresh-reference-template-lab-previews.mjs [--check] [--out DIRECTORY]');
    const result=args.includes('--check')?checkReferencePreview({output,gallery:!output}):await refreshReferencePreview({output});
    console.log(JSON.stringify(result,null,2));if(result.status!=='PASS')process.exitCode=1;
  }catch(error){console.error(error.message);process.exitCode=1;}
}
