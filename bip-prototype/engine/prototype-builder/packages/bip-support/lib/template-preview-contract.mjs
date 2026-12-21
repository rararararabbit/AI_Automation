import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const PREVIEW_CONTRACT_SCHEMA='prototype-builder.offline-template-previews/v2';
export const PREVIEW_SOURCE_SCHEMA='prototype-builder.preview-source/v2';
export const ARTEFACT_METADATA_PROJECTION='prototype-builder.artefact-rendering-metadata/v1';
const ARTEFACT_INVENTORY_FIELDS=Object.freeze(['files','fileCount','totalBytes','contentDigest']);
export const PREVIEW_ROOT='assets/runtime/examples/template-demos';
const BASELINE='packages/bip-support/template-baseline.lock.json';
const common=['packages/bip-support','packages/core'];
const pcExtra=['scripts/refresh-template-lab-previews.mjs','scripts/template-lab-preview-config.json'];
export const PREVIEW_RECIPES=Object.freeze([
  {id:'pc-current',terminal:'pc',generator:pcExtra[0],directory:PREVIEW_ROOT+'/pc-current',roots:['packs/bip-web',...common],inputs:pcExtra,
    pages:['StandardListTinperTemplate','ApiSupportPublish','DetailPageTinperTemplate','DetailPageTinperTemplateEdit','DetailPageFlowTinperTemplate','DetailPageLayoutSwitchTinperTemplate','StandardWorkbenchTinperTemplate'].map(name=>name+'.html'),aliases:true},
  {id:'mobile-current',terminal:'mobile',generator:'scripts/refresh-mobile-template-lab-previews.mjs',directory:PREVIEW_ROOT+'/mobile-current',roots:['packs/bip-mobile',...common],inputs:['scripts/refresh-mobile-template-lab-previews.mjs'],pages:['list-card.html','detail-edit.html'],aliases:true},
  {id:'dashboard-components',terminal:'pc',generator:'scripts/refresh-dashboard-components-preview.mjs',directory:PREVIEW_ROOT+'/dashboard-components',roots:['packs/bip-web',...common],
    inputs:[...pcExtra,'scripts/refresh-dashboard-components-preview.mjs','scripts/template-lab-dashboard-components-model.json','scripts/template-lab-dashboard-components-mock.json','scripts/template-lab-dashboard-components-origin.json','scripts/template-lab-dashboard-components-requirements.md'],pages:['index.html'],aliases:false},
  {id:'agent-operations',terminal:'pc',generator:'scripts/refresh-agent-operations-preview.mjs',directory:PREVIEW_ROOT+'/agent-operations',roots:['packs/bip-web',...common],
    inputs:[...pcExtra,'scripts/refresh-agent-operations-preview.mjs','scripts/template-lab-agent-operations-model.json','scripts/template-lab-agent-operations-mock.json'],pages:['index.html','StandardDashboardTinperTemplate.html'],aliases:true},
  {id:'reference-current',terminal:'pc',generator:'scripts/refresh-reference-template-lab-previews.mjs',directory:PREVIEW_ROOT+'/reference-current',roots:['packs/bip-web',...common],
    inputs:['scripts/refresh-reference-template-lab-previews.mjs'],pages:['PurchaseRiskAnalysisDashboard','DepartmentTreeDetailTinperTemplate','TableGroupLayoutTinperTemplate','PurchaseOrderLeftListDetailDryRun','SalesOrderLeftListDetailDryRun'].map(name=>name+'.html'),aliases:true}
]);
export const PREVIEW_REQUIRED_FILES=Object.freeze([...new Set(PREVIEW_RECIPES.flatMap(recipe=>recipe.inputs).concat([
  'assets/runtime/template-lab.html','assets/runtime/scripts/serve-template-lab.mjs',
  PREVIEW_ROOT+'/dashboard-current/index.html',PREVIEW_ROOT+'/dashboard-current/catalog.html'
]))].sort());
const OMIT=new Set(['.git','node_modules','.DS_Store','__pycache__','.prototype-builder']);
export const previewHash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
export const comparePreviewPaths=(a,b)=>a<b?-1:a>b?1:0;
const posix=value=>value.split(path.sep).join('/');
const inside=(root,file)=>file===root||file.startsWith(root+path.sep);
const need=(ok,message)=>{if(!ok)throw Error('TEMPLATE_PREVIEW_'+message);};
const safe=name=>typeof name==='string'&&name&&!name.startsWith('/')&&!/[\\:\x00-\x1f\x7f]/.test(name)&&name.split('/').every(part=>part&&part!=='.'&&part!=='..');
export function previewRecipe(id){const result=PREVIEW_RECIPES.find(recipe=>recipe.id===id);need(result,'RECIPE_UNKNOWN: '+id);return result;}
function checkedFile(root,relative){
  need(safe(relative),'PATH_INVALID: '+relative);
  const boundary=path.resolve(root),file=path.resolve(boundary,relative);
  need(inside(boundary,file),'PATH_OUTSIDE: '+relative);
  let current=boundary;
  for(const part of relative.split('/')){current=path.join(current,part);need(!fs.lstatSync(current).isSymbolicLink(),'SYMLINK: '+relative);}
  need(fs.statSync(file).isFile(),'FILE_REQUIRED: '+relative);return file;
}
export function previewFiles(directory,{omit=false}={}){
  const result=[];
  need(fs.existsSync(directory)&&fs.lstatSync(directory).isDirectory()&&!fs.lstatSync(directory).isSymbolicLink(),'DIRECTORY_MISSING: '+directory);
  function visit(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>comparePreviewPaths(a.name,b.name))){
      if(omit&&OMIT.has(entry.name))continue;
      const file=path.join(dir,entry.name);
      need(!entry.isSymbolicLink(),'SYMLINK: '+file);
      if(entry.isDirectory())visit(file);
      else{need(entry.isFile(),'REGULAR_FILE_REQUIRED: '+file);result.push(file);}
    }
  }
  visit(directory);return result;
}
const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort(comparePreviewPaths).map(key=>[key,item[key]])):item);
function artefactMetadata(raw,relative){
  let value;try{value=JSON.parse(raw);}catch{need(false,'METADATA_INVALID: '+relative);}
  need(value&&typeof value==='object'&&!Array.isArray(value)&&value.schemaVersion==='yondesign.artefact/v1','METADATA_INVALID: '+relative);
  // Only these top-level inventory fields are derived from the template lock.
  // Identity, dependencies and every other declaration remain rendering inputs.
  const projected=Object.fromEntries(Object.entries(value).filter(([key])=>!ARTEFACT_INVENTORY_FIELDS.includes(key)));
  return {path:relative,projectionId:ARTEFACT_METADATA_PROJECTION,excludedFields:[...ARTEFACT_INVENTORY_FIELDS],projectedSha256:previewHash(canonical(projected))};
}
export function previewSourcePaths(source){
  need(source?.schemaVersion===PREVIEW_SOURCE_SCHEMA&&Array.isArray(source.files)&&Array.isArray(source.metadataInputs),'SOURCE_CONTRACT_INVALID');
  const names=[...source.files,...source.metadataInputs].map(file=>file.path).sort(comparePreviewPaths);
  need(names.every(safe)&&new Set(names).size===names.length,'SOURCE_PATHS_INVALID');
  return names;
}
export function collectPreviewSource(root,id){
  const recipe=previewRecipe(id),boundary=path.resolve(root);
  const names=[...recipe.roots.flatMap(relative=>previewFiles(path.join(boundary,relative),{omit:true}).map(file=>posix(path.relative(boundary,file)))),...recipe.inputs]
    .filter(relative=>relative!==BASELINE).sort(comparePreviewPaths);
  need(new Set(names).size===names.length,'SOURCE_DUPLICATE: '+id);
  const metadataPaths=new Set(recipe.roots.map(relative=>relative+'/yondesign-artefact.json')),files=[],metadataInputs=[];
  for(const relative of names){
    const raw=fs.readFileSync(checkedFile(boundary,relative));
    if(metadataPaths.has(relative))metadataInputs.push(artefactMetadata(raw,relative));
    else files.push({path:relative,bytes:raw.length,sha256:previewHash(raw)});
  }
  const inputs=[...files.map(file=>({kind:'file',path:file.path,sha256:file.sha256})),...metadataInputs.map(input=>({kind:'metadata',...input}))];
  return {schemaVersion:PREVIEW_SOURCE_SCHEMA,excludedNonRenderingInputs:[BASELINE],fingerprint:previewHash(JSON.stringify({schemaVersion:PREVIEW_SOURCE_SCHEMA,inputs})),files,metadataInputs};
}
export function previewModelOverlays(root,id){
  const recipe=previewRecipe(id),pack='packs/bip-web/runtime/bip-tailwind/templates',rows=[];
  const read=relative=>fs.readFileSync(checkedFile(root,relative));
  const add=(relative,after)=>{const before=read(relative);rows.push({path:relative,beforeSha256:previewHash(before),afterSha256:previewHash(after),beforeBytes:before.length,afterBytes:after.length});};
  const jsonBytes=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
  if(recipe.id==='pc-current'){
    const profile=JSON.parse(read('scripts/template-lab-preview-config.json'));
    for(const [name,override] of Object.entries(profile.modelOverrides||{})){
      need(profile.pages.some(page=>page.template===name),'OVERLAY_OUTSIDE_RECIPE: '+name);
      const relative=pack+'/'+name+'/model.json';add(relative,jsonBytes({...JSON.parse(read(relative)),...override}));
    }
  }else if(recipe.id==='dashboard-components'){
    add(pack+'/StandardDashboardTinperTemplate/model.json',read('scripts/template-lab-dashboard-components-model.json'));
  }else if(recipe.id==='agent-operations'){
    const relative=pack+'/StandardDashboardTinperTemplate/model.json',base=JSON.parse(read(relative)),overlay=JSON.parse(read('scripts/template-lab-agent-operations-model.json'));
    add(relative,jsonBytes({...base,...overlay,meta:base.meta}));
  }
  return rows.sort((a,b)=>comparePreviewPaths(a.path,b.path));
}
export function previewClosure(directory){
  return previewFiles(directory).map(file=>{const raw=fs.readFileSync(file);return {path:posix(path.relative(directory,file)),bytes:raw.length,sha256:previewHash(raw)};})
    .sort((a,b)=>comparePreviewPaths(a.path,b.path));
}
export const previewClosureHash=files=>previewHash(files.map(file=>file.path+'\0'+file.bytes+'\0'+file.sha256+'\n').join(''));
export function capturePreviewContract({root,outputs={}}){
  return {schemaVersion:PREVIEW_CONTRACT_SCHEMA,mode:'offline-precompiled',recipes:PREVIEW_RECIPES.map(recipe=>{
    const source=collectPreviewSource(root,recipe.id),files=previewClosure(outputs[recipe.id]||path.join(root,recipe.directory));
    return {id:recipe.id,generator:recipe.generator,directory:recipe.directory,sourceSchemaVersion:source.schemaVersion,sourceFingerprint:source.fingerprint,sourceFiles:source.files.length,metadataInputs:source.metadataInputs,
      overlays:previewModelOverlays(root,recipe.id),closureSha256:previewClosureHash(files),files};
  })};
}
export function assertPreviewContractSources({root,contract,terminal}){
  need(contract?.schemaVersion===PREVIEW_CONTRACT_SCHEMA&&contract.mode==='offline-precompiled','CONTRACT_INVALID');
  need(Array.isArray(contract.recipes)&&contract.recipes.length===PREVIEW_RECIPES.length&&new Set(contract.recipes.map(item=>item.id)).size===PREVIEW_RECIPES.length,'RECIPE_COVERAGE_MISSING');
  const verified=[];
  for(const recipe of PREVIEW_RECIPES){
    const entry=contract.recipes.find(item=>item.id===recipe.id);
    need(entry&&entry.generator===recipe.generator&&entry.directory===recipe.directory,'RECIPE_DRIFT: '+recipe.id);
    need(entry.sourceSchemaVersion===PREVIEW_SOURCE_SCHEMA&&/^[a-f0-9]{64}$/.test(entry.sourceFingerprint||'')&&Number.isSafeInteger(entry.sourceFiles)&&entry.sourceFiles>0,'SOURCE_BINDING_INVALID: '+recipe.id);
    const metadataPaths=new Set(recipe.roots.map(relative=>relative+'/yondesign-artefact.json'));
    need(Array.isArray(entry.metadataInputs)&&new Set(entry.metadataInputs.map(input=>input?.path)).size===entry.metadataInputs.length,'METADATA_BINDING_INVALID: '+recipe.id);
    for(const input of entry.metadataInputs)need(input&&metadataPaths.has(input.path)&&input.projectionId===ARTEFACT_METADATA_PROJECTION&&JSON.stringify(input.excludedFields)===JSON.stringify(ARTEFACT_INVENTORY_FIELDS)&&/^[a-f0-9]{64}$/.test(input.projectedSha256||'')&&Object.keys(input).sort().join(',')==='excludedFields,path,projectedSha256,projectionId','METADATA_BINDING_INVALID: '+recipe.id);
    need(Array.isArray(entry.files)&&entry.files.length&&new Set(entry.files.map(item=>item.path)).size===entry.files.length,'MEMBERS_INVALID: '+recipe.id);
    for(const file of entry.files)need(safe(file.path)&&Number.isSafeInteger(file.bytes)&&file.bytes>=0&&/^[a-f0-9]{64}$/.test(file.sha256||''),'MEMBER_INVALID: '+recipe.id);
    const required=[...recipe.pages,'delivery-manifest.json','source-provenance.json','preview-manifest.json',...(recipe.aliases?['legacy-routes.json']:[])];
    need(required.every(name=>entry.files.some(file=>file.path===name)),'MEMBER_COVERAGE_MISSING: '+recipe.id);
    need(entry.closureSha256===previewClosureHash(entry.files),'CLOSURE_BINDING_INVALID: '+recipe.id);
    if(terminal&&recipe.terminal!==terminal)continue;
    const source=collectPreviewSource(root,recipe.id);
    need(source.fingerprint===entry.sourceFingerprint&&source.files.length===entry.sourceFiles,'SOURCE_STALE: '+recipe.id);
    need(JSON.stringify(source.metadataInputs)===JSON.stringify(entry.metadataInputs),'METADATA_STALE: '+recipe.id);
    need(JSON.stringify(entry.overlays)===JSON.stringify(previewModelOverlays(root,recipe.id)),'OVERLAY_STALE: '+recipe.id);
    verified.push({id:recipe.id,sourceSchemaVersion:source.schemaVersion,sourceFingerprint:source.fingerprint,sourceFiles:source.files.length,metadataInputs:source.metadataInputs,closureSha256:entry.closureSha256,generatedFiles:entry.files.length});
  }
  return verified;
}
export function assertPreviewClosure({root,contract,id,output}){
  const recipe=previewRecipe(id),entry=contract.recipes.find(item=>item.id===id);
  need(entry,'RECIPE_MISSING: '+id);
  const directory=output||path.join(root,recipe.directory);
  need(fs.existsSync(directory),'OUTPUT_MISSING: '+id);
  const actual=previewClosure(directory);
  need(JSON.stringify(actual)===JSON.stringify(entry.files),'OUTPUT_STALE: '+id+' (missing, extra or changed member)');
  need(previewClosureHash(actual)===entry.closureSha256,'OUTPUT_HASH_MISMATCH: '+id);
  const provenance=JSON.parse(fs.readFileSync(path.join(directory,'source-provenance.json'),'utf8'));
  need((provenance.currentSource||provenance.source)?.fingerprint===entry.sourceFingerprint,'PROVENANCE_STALE: '+id);
  return {id,files:actual.length,closureSha256:entry.closureSha256};
}
