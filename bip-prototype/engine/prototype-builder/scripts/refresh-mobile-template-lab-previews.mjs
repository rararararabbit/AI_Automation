#!/usr/bin/env node
// Official rebuild for the two generated mobile lab previews. Native browse
// previews continue to use their current template source directly.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {collectPreviewSource,previewSourcePaths,comparePreviewPaths} from '../packages/bip-support/lib/template-preview-contract.mjs';
import {validateOriginalPreviewCss,createPreviewCssContract,previewExecutionEnvironment} from '../packages/bip-support/lib/template-preview-precompiled.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const GENERATOR = 'scripts/refresh-mobile-template-lab-previews.mjs';
const PACK = 'packs/bip-mobile/runtime/mobile-tailwind';
const INSTANCE = PACK + '/examples/template-lab/instance.json';
const OUTPUT = 'assets/runtime/examples/template-demos/mobile-current';
const SCHEMA = 'prototype-builder.template-lab-mobile-source/v1';
const BASELINE = 'packages/bip-support/template-baseline.lock.json';
const SOURCE_ROOTS = ['packs/bip-mobile', 'packages/bip-support', 'packages/core'];
const PAGE_CARDS = {'mobile-list':'list-card', 'mobile-detail':'detail-edit'};
const posix = value => value.split(path.sep).join('/');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
function filesIn(directory) {
  return fs.readdirSync(directory, {withFileTypes:true}).sort((a,b)=>comparePreviewPaths(a.name,b.name)).flatMap(entry => {
    if (['.git','node_modules','.DS_Store','__pycache__','.prototype-builder'].includes(entry.name)) return [];
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return filesIn(file);
    if (!entry.isFile()) throw new Error('Preview source must be a regular file: ' + file);
    return [file];
  });
}
function inventory(root) {
  return collectPreviewSource(root,'mobile-current');
}

function aliases() {
  const from='/examples/template-demos/mobile-template-preview', to='/examples/template-demos/mobile-current', routes={};
  for (const suffix of ['', '/', '/index.html', '/preview.html', '/list-card.html', '/detail-edit.html']) routes[from+suffix]=to+(suffix===''||suffix==='/'?'/index.html':suffix);
  return {schemaVersion:1, kind:'template-lab-http-aliases', routes};
}
export function checkMobilePreview({root=ROOT, output=path.join(root,OUTPUT), gallery=true}={}) {
  const errors=[];
  let provenance, manifest, preview;
  try {
    provenance=json(path.join(output,'source-provenance.json'));
    manifest=json(path.join(output,'delivery-manifest.json'));
    preview=json(path.join(output,'preview-manifest.json'));
  } catch(error) { return {status:'FAIL', errors:['Missing rebuilt mobile preview: '+error.message]}; }
  const current=inventory(root);
  if(provenance.schemaVersion!==SCHEMA || provenance.source.fingerprint!==current.fingerprint) errors.push('SOURCE_STALE: rebuild mobile previews from current source');
  if(hash(fs.readFileSync(path.join(output,'delivery-manifest.json')))!==provenance.build.manifestSha256) errors.push('Mobile delivery manifest drift');
  if(manifest.platform!=='mobile'||manifest.parityStatus!=='NOT_RUN'||manifest.production?.mode!=='legacy-replay'||JSON.stringify(manifest.pages)!==JSON.stringify(['list-card','detail-edit'])) errors.push('Unexpected mobile preview contract');
  for(const file of manifest.files||[]) {
    if(path.isAbsolute(file)||file.split(/[\\/]/).includes('..')){errors.push('Unsafe generated member');continue;}
    const full=path.join(output,file);
    if(!fs.existsSync(full)||hash(fs.readFileSync(full))!==manifest.hashes[file]) errors.push('Generated file drift: '+file);
  }
  const declared=new Set();
  if(preview.schemaVersion!=='prototype-builder.skill-preview/v1'||preview.demo!=='mobile-current'||preview.root!=='skill'||preview.memberCount!==preview.members.length) errors.push('Mobile preview closure contract drift');
  for(const member of preview.members) {
    if(!member.path.startsWith(OUTPUT+'/')||member.path.split(/[\\/]/).includes('..')){errors.push('Unsafe mobile preview member');continue;}
    const relative=member.path.slice(OUTPUT.length+1), full=path.join(output,relative);
    if(declared.has(relative))errors.push('Duplicate mobile preview member: '+relative);
    declared.add(relative);
    if(!fs.existsSync(full)||fs.statSync(full).size!==member.bytes||hash(fs.readFileSync(full))!==member.sha256)errors.push('Mobile preview closure drift: '+relative);
  }
  for(const file of filesIn(output)) {
    const relative=posix(path.relative(output,file));
    if(relative!=='preview-manifest.json'&&!declared.has(relative)) errors.push('Undeclared mobile preview member: '+relative);
  }
  if(JSON.stringify(json(path.join(output,'legacy-routes.json')))!==JSON.stringify(aliases())) errors.push('Mobile aliases drift');
  if(gallery) {
    const html=fs.readFileSync(path.join(root,'assets/runtime/template-lab.html'),'utf8'),start=html.indexOf('var templates =');
    const templates=vm.runInNewContext(html.slice(start,html.indexOf('var modal =',start))+';templates;',Object.create(null),{timeout:1000});
    for(const [card,page] of Object.entries(PAGE_CARDS)) {
      const url='examples/template-demos/mobile-current/'+page+'.html',markup=html.match(new RegExp('<a\\b[^>]*data-tpl="'+card+'"[^>]*>[\\s\\S]*?</a>'))?.[0]||'';
      if(templates[card]?.url!==url||!markup.includes('href="'+url+'"')||!markup.includes('src="'+url+'"'))errors.push('Mobile gallery drift: '+card);
    }
  }
  return {status:errors.length?'FAIL':'PASS', sourceFingerprint:current.fingerprint, sourceFiles:current.files.length, generatedFiles:manifest.files.length, pages:manifest.pages, errors};
}
function publish(source,destination) {
  if(fs.existsSync(destination)&&json(path.join(destination,'source-provenance.json')).schemaVersion!==SCHEMA) throw new Error('Refusing to replace an unowned output directory');
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  const suffix='.refresh-'+crypto.randomUUID(),staged=destination+suffix,backup=staged+'-previous';
  fs.cpSync(source,staged,{recursive:true});
  let moved=false;
  try {
    if(fs.existsSync(destination)){fs.renameSync(destination,backup);moved=true;}
    fs.renameSync(staged,destination);
  }catch(error){if(moved&&!fs.existsSync(destination))fs.renameSync(backup,destination);throw error;}
  finally{fs.rmSync(staged,{recursive:true,force:true});}
  if(moved)fs.rmSync(backup,{recursive:true,force:true});
}
export async function refreshMobilePreview({root=ROOT,output}={}) {
  await validateOriginalPreviewCss({root,terminal:'mobile'});
  const source=inventory(root),destination=output?path.resolve(output):path.join(root,OUTPUT);
  if(destination!==path.join(root,OUTPUT)&&(destination===root||destination.startsWith(root+path.sep)))throw new Error('Use mobile-current or an output outside the repository');
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'mobile-lab-refresh-')),stagedRoot=path.join(temporary,'source'),rendered=path.join(temporary,'rendered');
  try {
    for(const relative of previewSourcePaths(source)) {
      const target=path.join(stagedRoot,relative);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,relative),target);
    }
    if(fs.existsSync(path.join(root,BASELINE)))fs.copyFileSync(path.join(root,BASELINE),path.join(stagedRoot,BASELINE));
    const result=spawnSync(process.execPath,[path.join(stagedRoot,PACK,'scripts/build.mjs'),'--precompiled-only=true','--instance='+path.join(stagedRoot,INSTANCE),'--out='+rendered,'--workdir='+path.join(temporary,'work')],{cwd:stagedRoot,encoding:'utf8'});
    if(result.status!==0)throw new Error('Official mobile preview build failed:\n'+result.stdout+result.stderr);
    if(inventory(root).fingerprint!==source.fingerprint)throw new Error('Mobile source changed during build');
    const bytes=fs.readFileSync(path.join(rendered,'delivery-manifest.json')),manifest=JSON.parse(bytes);
    write(path.join(rendered,'legacy-routes.json'),aliases());
    write(path.join(rendered,'source-provenance.json'),{
      schemaVersion:SCHEMA,kind:'current-mobile-template-lab-preview',generatedBy:GENERATOR,
      source:{...source},
      input:{instance:INSTANCE,previewTheme:'light',purpose:'Version 1 original template demonstration; no production certification claim'},
      build:{builder:PACK+'/scripts/build.mjs',nodeRuntime:'Node.js >=22',manifestSha256:hash(bytes),generatedFiles:manifest.files.length,production:manifest.production,parityStatus:manifest.parityStatus},
      compatibility:{mode:'http-redirect',aliases:'legacy-routes.json',historicalPhysicalSnapshotPreserved:true}
    });
    const members=filesIn(rendered).map(file=>{const bytes=fs.readFileSync(file),relative=posix(path.relative(rendered,file));return {path:OUTPUT+'/'+relative,bytes:bytes.length,sha256:hash(bytes),role:relative.endsWith('.html')?'page':'demo-owned',refBasis:'official-build'};});
    write(path.join(rendered,'preview-manifest.json'),{schemaVersion:'prototype-builder.skill-preview/v1',kind:'skill-preview',root:'skill',demo:'mobile-current',entry:OUTPUT+'/list-card.html',pageCount:manifest.pages.length,memberCount:members.length,sourceManifestSha256:hash(bytes),generatedBy:GENERATOR,members});
    const checked=checkMobilePreview({root,output:rendered,gallery:false});
    if(checked.status!=='PASS')throw new Error(checked.errors.join('\n'));
    publish(rendered,destination);
    if(!output) {
      const gallery=path.join(root,'assets/runtime/template-lab.html');let html=fs.readFileSync(gallery,'utf8');
      for(const page of Object.values(PAGE_CARDS))html=html.replaceAll('examples/template-demos/mobile-template-preview/'+page+'.html','examples/template-demos/mobile-current/'+page+'.html');
      fs.writeFileSync(gallery,html);
    }
    return {...checkMobilePreview({root,output:destination,gallery:!output}),output:destination,execution:previewExecutionEnvironment(root)};
  }finally{fs.rmSync(temporary,{recursive:true,force:true});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const args=process.argv.slice(2),index=args.indexOf('--out'),output=index<0?undefined:args[index+1];
    if(args.some((arg,i)=>arg!=='--check'&&arg!=='--out'&&args[i-1]!=='--out')||(index>=0&&(!output||output.startsWith('--'))))throw new Error('Usage: node scripts/refresh-mobile-template-lab-previews.mjs [--check] [--out DIRECTORY]');
    const result=args.includes('--check')?checkMobilePreview({output,gallery:!output}):await refreshMobilePreview({output});
    console.log(JSON.stringify(result,null,2));if(result.status!=='PASS')process.exitCode=1;
  }catch(error){console.error(error.message);process.exitCode=1;}
}
