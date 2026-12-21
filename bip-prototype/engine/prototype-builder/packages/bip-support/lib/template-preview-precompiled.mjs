import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {collectPreviewSource,previewRecipe,previewModelOverlays,previewHash,previewFiles,comparePreviewPaths} from './template-preview-contract.mjs';

const PC='packs/bip-web/runtime/bip-tailwind';
const MOBILE='packs/bip-mobile/runtime/mobile-tailwind';
const STYLES=['input.css','list-components.css','table-popovers.css','card-components.css','scheme-panel.css','scheme-editor.css','date-range.css','document-controls.css','detail-components.css','group-components.css','flow-components.css','switch-components.css','tree-components.css','api-components.css','record-components.css','workbench-components.css','inline-alerts.css'];
const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const same=(a,b)=>canonical(a)===canonical(b);
const need=(ok,message)=>{if(!ok)throw Error('PRECOMPILED_'+message);};
const read=(root,file)=>fs.readFileSync(path.join(root,file));
const json=(root,file)=>JSON.parse(read(root,file));
const sourceHash=(root,file)=>previewHash(read(root,file));
export async function validateOriginalPreviewCss({root,terminal}){
  const pack=path.join(root,terminal==='pc'?PC:MOBILE);
  need(['pc','mobile'].includes(terminal),'TERMINAL_UNSUPPORTED');
  const cached=json(pack,'assets/css/compiled-source.json'),css=read(pack,'assets/css/tailwind.css');
  need(cached.compiler==='tailwindcss@3.4.17','COMPILER_RECEIPT_INVALID: '+terminal);
  need(cached.cssSha256===previewHash(css),'CSS_CHANGED: '+terminal);
  const {compileTokens}=await import(pathToFileURL(path.join(pack,'scripts/build-tokens.mjs')).href);
  const tokens=compileTokens(json(pack,'tokens.json'));
  if(terminal==='pc'){
    const {contentFingerprint}=await import(pathToFileURL(path.join(pack,'scripts/build-inputs.mjs')).href);
    const contentSources=await contentFingerprint(pack);
    const sources=Object.fromEntries(STYLES.map(file=>[file,sourceHash(pack,'src/css/'+file)]));
    need(cached.themeSha256===previewHash(tokens.theme)&&same(cached.sources,sources)&&same(cached.contentSources,contentSources),'SOURCE_STALE: pc (original styles, theme, templates or builder differ)');
  }else{
    const shell=fs.existsSync(path.join(pack,'src/css/input.css'))?read(pack,'src/css/input.css').toString():'';
    const components=read(pack,'src/css/components.css').toString();
    const variantDirectory=path.join(pack,'src/css/variants');
    const variants=(fs.existsSync(variantDirectory)?previewFiles(variantDirectory):[]).filter(file=>file.endsWith('.css')).sort(comparePreviewPaths).map(file=>fs.readFileSync(file,'utf8'));
    const inputCss=[shell.trimEnd(),'','/* ===== 组件层（源: src/css/components.css，tinper-m 真值 .mt-*，规则值逐条保留） ===== */','@layer components {',components.trimEnd(),...variants,'}',''].join('\n');
    const contentFiles=[
      ...previewFiles(path.join(pack,'src')).filter(file=>/\.(css|mjs|js|html)$/.test(file)),
      ...previewFiles(path.join(pack,'templates')).filter(file=>file.endsWith('.html')),
      ...previewFiles(path.join(pack,'layouts')).filter(file=>file.endsWith('.html')),
      ...['instance.mjs','page-relations.mjs','collections.mjs'].map(file=>path.join(pack,'scripts',file))
    ].sort(comparePreviewPaths);
    const contentSources=Object.fromEntries(contentFiles.map(file=>[path.relative(pack,file),previewHash(fs.readFileSync(file))]));
    const inputs={inputSha256:previewHash(inputCss),themeSha256:previewHash(JSON.stringify(tokens.extend)),builderSha256:sourceHash(pack,'scripts/build.mjs'),contentSources};
    need(cached.minify===true&&same(cached.inputs,inputs),'SOURCE_STALE: mobile (original styles, theme, templates or builder differ)');
  }
  return {terminal,cssSha256:previewHash(css),receiptSha256:sourceHash(pack,'assets/css/compiled-source.json'),cached};
}
export async function createPreviewCssContract({root,id}){
  const recipe=previewRecipe(id);need(recipe.terminal==='pc','OVERLAY_TERMINAL_INVALID');
  const original=await validateOriginalPreviewCss({root,terminal:'pc'}),source=collectPreviewSource(root,id);
  return {schemaVersion:'prototype-builder.preview-css-overlay/v1',recipe:id,sourceRoot:path.resolve(root),
    sourceFingerprint:source.fingerprint,cssSha256:original.cssSha256,receiptSha256:original.receiptSha256,overlays:previewModelOverlays(root,id)};
}
export async function validatePreviewCssContract({file,stagedRoot,contentSources,themeSha256,styleSources,cssSha256}){
  const contract=JSON.parse(fs.readFileSync(file,'utf8'));
  need(contract?.schemaVersion==='prototype-builder.preview-css-overlay/v1'&&path.isAbsolute(contract.sourceRoot||''),'OVERLAY_CONTRACT_INVALID');
  const recipe=previewRecipe(contract.recipe);need(recipe.terminal==='pc','OVERLAY_RECIPE_INVALID');
  const original=await validateOriginalPreviewCss({root:contract.sourceRoot,terminal:'pc'}),source=collectPreviewSource(contract.sourceRoot,recipe.id);
  need(source.fingerprint===contract.sourceFingerprint&&original.cssSha256===contract.cssSha256&&original.receiptSha256===contract.receiptSha256,'OVERLAY_ORIGIN_CHANGED');
  const overlays=previewModelOverlays(contract.sourceRoot,recipe.id);
  need(same(contract.overlays,overlays),'OVERLAY_DECLARATION_CHANGED');
  const staged=collectPreviewSource(stagedRoot,recipe.id),allowed=new Map(overlays.map(item=>[item.path,item]));
  need(same(source.metadataInputs,staged.metadataInputs),'OVERLAY_METADATA_CHANGED');
  need(source.files.length===staged.files.length,'OVERLAY_SOURCE_SET_CHANGED');
  for(let index=0;index<source.files.length;index++){
    const from=source.files[index],to=staged.files[index],overlay=allowed.get(from.path);
    need(from.path===to.path,'OVERLAY_SOURCE_SET_CHANGED');
    need(overlay?from.sha256===overlay.beforeSha256&&to.sha256===overlay.afterSha256&&to.bytes===overlay.afterBytes:from.sha256===to.sha256&&from.bytes===to.bytes,'OVERLAY_UNDECLARED_CHANGE: '+from.path);
  }
  const expected={...original.cached.contentSources};
  for(const overlay of overlays){
    need(overlay.path.startsWith(PC+'/templates/')&&overlay.path.endsWith('/model.json'),'OVERLAY_PATH_INVALID');
    expected[overlay.path.slice(PC.length+1)]=overlay.afterSha256;
  }
  need(same(contentSources,expected),'OVERLAY_CONTENT_FINGERPRINT_CHANGED');
  need(cssSha256===original.cssSha256&&themeSha256===original.cached.themeSha256&&same(styleSources,original.cached.sources),'OVERLAY_STYLE_OR_CSS_CHANGED');
  return {recipe:recipe.id,sourceFingerprint:source.fingerprint,cssSha256:original.cssSha256,receiptSha256:original.receiptSha256,overlays};
}
export function previewExecutionEnvironment(root){
  const git=fs.existsSync(path.join(root,'.git'))?spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}):null;
  return {node:process.version,platform:process.platform,arch:process.arch,gitRevision:git?.status===0?git.stdout.trim():null,
    environmentRecordedOutsidePreviewClosure:true};
}
