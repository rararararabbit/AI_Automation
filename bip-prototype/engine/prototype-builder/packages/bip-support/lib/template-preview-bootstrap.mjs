import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import {execFile} from 'node:child_process';
import {assertTemplateBaselineSources} from './template-baseline-lock.mjs';
import {prepareTemplateDerivedResources} from './derived-template-resources.mjs';
import {restoreStaticDemoResourceStorage} from './static-demo-resource-storage.mjs';
import {PREVIEW_RECIPES,assertPreviewContractSources,assertPreviewClosure,previewHash,previewClosure} from './template-preview-contract.mjs';
import {STATIC_DEMO_ALIASES,staticDemoConfig} from './template-static-demo-contract.mjs';
import {verifyStaticDemoResources,materializeStaticDemos,verifyMaterializedStaticDemos} from './static-demo-resources.mjs';
import {previewExecutionEnvironment} from './template-preview-precompiled.mjs';

const need=(ok,message)=>{if(!ok)throw Error('TEMPLATE_PREVIEW_'+message);};
const json=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const inside=(root,file)=>file===root||file.startsWith(root+path.sep);
function assertOwnedDestination(root,relative){
  let current=root;
  for(const part of relative.split('/')){
    current=path.join(current,part);
    if(fs.existsSync(current))need(!fs.lstatSync(current).isSymbolicLink(),'DESTINATION_SYMLINK: '+relative);
  }
  need(inside(root,current),'DESTINATION_OUTSIDE: '+relative);return current;
}
function routeAliases(root){
  const aliases={...STATIC_DEMO_ALIASES};
  for(const {id:name} of PREVIEW_RECIPES.filter(recipe=>recipe.aliases)){
    const declared=json(path.join(root,'assets/runtime/examples/template-demos',name,'legacy-routes.json'));
    need(declared.schemaVersion===1&&declared.kind==='template-lab-http-aliases'&&declared.routes,'ALIASES_INVALID: '+name);
    for(const [from,to] of Object.entries(declared.routes)){
      need(from.startsWith('/')&&to.startsWith('/')&&!to.startsWith('//')&&!Object.hasOwn(aliases,from),'ALIASES_CONFLICT: '+from);
      aliases[from]=to;
    }
  }
  return aliases;
}
function fileForURL(root,url,aliases){
  let pathname=url.pathname.replace(/^\/root\/assets\/runtime(?=\/)/,'');
  const visited=new Set();
  while(aliases[pathname]){
    need(!visited.has(pathname),'ALIAS_CYCLE: '+pathname);visited.add(pathname);
    // Query and fragment select preview state, not a filesystem member.
    // Strip before decoding so encoded delimiters and traversal keep their checks.
    pathname=aliases[pathname].split(/[?#]/,1)[0];
  }
  let relative=decodeURIComponent(pathname).replace(/^\/+/,'');
  const rootDocument=relative.startsWith('root/');
  if(rootDocument)relative=relative.slice(5);
  const mapped=rootDocument||/^(packs|packages)\//.test(relative)?root:path.join(root,'assets/runtime');
  const file=path.resolve(mapped,relative||'template-lab.html');
  need(inside(mapped,file),'LINK_OUTSIDE: '+url.pathname);
  need(fs.existsSync(file)&&fs.lstatSync(file).isFile()&&!fs.lstatSync(file).isSymbolicLink(),'LINK_MISSING: '+url.pathname);
  return {file,url:pathname};
}
/** Read-only discovery for the current lab, its guides, destinations and web assets.
 * This includes document-demo's three visible links, not just the twelve cards.
 */
export function templateLabHttpClosure({root}){
  root=fs.realpathSync(root);
  const origin='http://template-preview.invalid',aliases=routeAliases(root),queue=['/template-lab.html'],found=new Map();
  for(const recipe of PREVIEW_RECIPES){
    const manifest=json(path.join(root,recipe.directory,'delivery-manifest.json'));
    for(const member of manifest.files||[])queue.push('/'+recipe.directory.replace(/^assets\/runtime\//,'')+'/'+member);
  }
  const add=(value,base,{asset=false}={})=>{
    const text=value.replace(/&amp;/g,'&').trim();
    if(!text||text.startsWith('#')||/^(?:data:|blob:|mailto:|tel:|javascript:)/i.test(text))return;
    const url=new URL(text,base);
    if(url.origin!==origin){need(!asset,'EXTERNAL_ASSET: '+text);return;}
    queue.push(url.pathname);
  };
  while(queue.length){
    const pathname=queue.shift(),url=new URL(pathname,origin),mapped=fileForURL(root,url,aliases);
    if(found.has(mapped.url))continue;
    const raw=fs.readFileSync(mapped.file);found.set(mapped.url,{url:mapped.url,path:mapped.file,sha256:previewHash(raw),bytes:raw.length});
    if(/\.html$/i.test(mapped.file)){
      // JavaScript strings may contain HTML or CSS snippets with calculated
      // URLs. They are not static resource declarations; retain script tags
      // but inspect only actual markup and stylesheet text here.
      const text=raw.toString('utf8').replace(/<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi,'<script$1></script>');
      const baseHref=text.match(/<base\b[^>]*\bhref\s*=\s*(["'])(.*?)\1/i)?.[2];
      const base=new URL(baseHref||mapped.url,new URL(mapped.url,origin));
      need(base.origin===origin,'EXTERNAL_BASE: '+mapped.url);
      for(const match of text.matchAll(/<(a|script|link|img|iframe|source|video|audio|input|image|use)\b[^>]*>/gi)){
        for(const attr of match[0].matchAll(/\b(?:src|href|xlink:href|poster)\s*=\s*(["'])(.*?)\1/gi))add(attr[2],base,{asset:match[1].toLowerCase()!=='a'});
      }
      const styles=[...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map(match=>match[1]);
      styles.push(...[...text.matchAll(/\bstyle\s*=\s*(["'])(.*?)\1/gi)].map(match=>match[2]));
      for(const style of styles)for(const match of style.matchAll(/url\(\s*(["']?)([^)'"\s]+)\1\s*\)/gi))add(match[2],base,{asset:true});
    }else if(/\.css$/i.test(mapped.file)){
      for(const match of raw.toString('utf8').matchAll(/url\(\s*(["']?)([^)'"\s]+)\1\s*\)/gi))add(match[2],new URL(mapped.url,origin),{asset:true});
    }
  }
  const gallery=fs.readFileSync(path.join(root,'assets/runtime/template-lab.html'),'utf8'),start=gallery.indexOf('var templates ='),end=gallery.indexOf('var modal =',start);
  need(start>=0&&end>start,'GALLERY_REGISTRY_MISSING');
  const registry=vm.runInNewContext(gallery.slice(start,end)+';templates;',Object.create(null),{timeout:1000});
  for(const card of gallery.matchAll(/<a\b[^>]*data-tpl="([^"]+)"[^>]*>[\s\S]*?<\/a>/g)){
    const href=card[0].match(/\bhref="([^"]+)"/)?.[1],src=card[0].match(/<iframe\b[^>]*\bsrc="([^"]+)"/)?.[1];
    need(href&&src&&registry[card[1]]?.url===href&&src===href,'GALLERY_CARD_DRIFT: '+card[1]);
  }
  return [...found.values()].sort((a,b)=>a.url<b.url?-1:a.url>b.url?1:0);
}

export async function ensureTemplateLabPreviews({root,lockFile}){
  root=fs.realpathSync(root);
  need(Number(process.versions.node.split('.')[0])>=22,'NODE_UNSUPPORTED: Node.js 22+ required');
  restoreStaticDemoResourceStorage(root);
  prepareTemplateDerivedResources(root);
  const verified=assertTemplateBaselineSources({root,...(lockFile?{lockFile}:{})});
  const originalLock=fs.readFileSync(verified.lockFile),contract=verified.previewContract;
  if(verified.version===3)assertPreviewContractSources({root,contract});
  const missing=[];
  for(const recipe of PREVIEW_RECIPES){
    const directory=assertOwnedDestination(root,recipe.directory);
    if(!fs.existsSync(directory)){
      need(verified.version===3,'V2_OUTPUT_MISSING: '+recipe.id+' requires the complete v2 package');
      missing.push(recipe);
    }else if(verified.version===3)assertPreviewClosure({root,contract,id:recipe.id});
  }
  const staticConfig=verified.version===3?staticDemoConfig(root,verified.staticDemoContract):null;
  if(staticConfig)await verifyStaticDemoResources(staticConfig);
  const staticState=staticConfig?await verifyMaterializedStaticDemos({...staticConfig,directory:root,allowMissing:true}):null;
  const staticMissing=staticState?.groups.filter(group=>group.status==='MISSING')||[];
  const state=path.join(root,'.prototype-builder','template-preview-bootstrap');
  fs.mkdirSync(state,{recursive:true});
  const owner={pid:process.pid,id:crypto.randomUUID(),startedAt:new Date().toISOString(),lockSha256:verified.lockSha256};
  const active=path.join(state,'ACTIVE.json');
  try{write(active,owner);}catch(error){if(error.code==='EEXIST')throw Error('TEMPLATE_PREVIEW_BUSY: another bootstrap owns '+active);throw error;}
  const run=path.join(state,Date.now()+'-'+owner.id);fs.mkdirSync(run);
  const temporary=(missing.length||staticMissing.length)?fs.mkdtempSync(path.join(os.tmpdir(),'prototype-preview-bootstrap-')):null;
  const receipt={schemaVersion:'prototype-builder.template-preview-bootstrap/v1',status:'RUNNING',startedAt:owner.startedAt,
    baseline:{version:verified.version,sha256:verified.lockSha256},execution:previewExecutionEnvironment(root),
    networkRequired:false,compilerRequired:false,rebuildConcurrency:Math.min(2,missing.length),requestedRebuilds:missing.map(recipe=>recipe.id),requestedStaticDemos:staticMissing.map(group=>group.directory),steps:[],published:[],temporary};
  const runCommand=async(recipe,output,check)=>{
    const argv=[path.join(root,recipe.generator),...(check?['--check']:[]),...(output?['--out',output]:[])];
    const startedAt=new Date().toISOString(),index=receipt.steps.length;
    // Reserve the evidence slot before yielding: concurrent commands must never
    // overwrite each other's logs, and receipt order records launch order.
    receipt.steps.push({recipe:recipe.id,node:process.execPath,argv,startedAt});
    const label=String(index+1).padStart(2,'0')+'-'+recipe.id+(check?'-check':'-build');
    const result=await new Promise(resolve=>execFile(process.execPath,argv,{cwd:root,encoding:'utf8',timeout:60000,maxBuffer:32*1024*1024},(error,stdout,stderr)=>resolve({
      stdout,stderr,status:error?(Number.isInteger(error.code)?error.code:null):0,signal:error?.signal||null,error:error&&!Number.isInteger(error.code)?error:null
    })));
    fs.writeFileSync(path.join(run,label+'.stdout.log'),result.stdout||'');
    fs.writeFileSync(path.join(run,label+'.stderr.log'),result.stderr||'');
    const step={recipe:recipe.id,node:process.execPath,argv,startedAt,finishedAt:new Date().toISOString(),exitCode:result.status,signal:result.signal,error:result.error?.message||null};
    receipt.steps[index]=step;write(path.join(run,label+'.command.json'),step);
    let value;try{value=JSON.parse(result.stdout);}catch{}
    need(result.status===0&&value?.status==='PASS','RECIPE_FAILED: '+recipe.id+'; evidence '+run);
    return value;
  };
  try{
    let next=0,failure;
    await Promise.all(Array.from({length:receipt.rebuildConcurrency},async()=>{
      while(!failure&&next<missing.length){
        const recipe=missing[next++],output=path.join(temporary,recipe.id);
        try{
          await runCommand(recipe,output,false);await runCommand(recipe,output,true);
          assertPreviewClosure({root,contract,id:recipe.id,output});
        }catch(error){failure||=error;}
      }
    }));
    // Drain already-started recipes before reporting failure or releasing the
    // owner lock. Publish nothing unless every staged build passed its checks.
    if(failure)throw failure;
    if(staticMissing.length){
      const result=await materializeStaticDemos({...staticConfig,outDir:path.join(temporary,'static-demos')});
      await verifyMaterializedStaticDemos({...staticConfig,directory:result.directory});
      receipt.staticMaterialization={status:result.status,manifest:result.manifestRef,outputs:result.outputs};
    }
    need(fs.readFileSync(verified.lockFile).equals(originalLock),'LOCK_CHANGED_DURING_BUILD');
    assertTemplateBaselineSources({root,lockFile:verified.lockFile});
    for(const recipe of missing){
      const destination=assertOwnedDestination(root,recipe.directory),staged=destination+'.bootstrap-'+owner.id;
      need(!fs.existsSync(destination)&&!fs.existsSync(staged),'OUTPUT_APPEARED_DURING_BUILD: '+recipe.id);
      fs.mkdirSync(path.dirname(destination),{recursive:true});fs.cpSync(path.join(temporary,recipe.id),staged,{recursive:true});
      assertPreviewClosure({root,contract,id:recipe.id,output:staged});
      fs.renameSync(staged,destination);receipt.published.push(recipe.id);
    }
    for(const group of staticMissing){
      const destination=assertOwnedDestination(root,group.directory),staged=destination+'.bootstrap-'+owner.id;
      need(!fs.existsSync(destination)&&!fs.existsSync(staged),'STATIC_OUTPUT_APPEARED_DURING_BUILD: '+group.directory);
      fs.mkdirSync(path.dirname(destination),{recursive:true});fs.cpSync(path.join(temporary,'static-demos',group.directory),staged,{recursive:true});
      const expected=group.outputs.map(file=>({path:file.path.slice(group.directory.length+1),bytes:file.bytes,sha256:file.sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
      need(JSON.stringify(previewClosure(staged))===JSON.stringify(expected),'STATIC_OUTPUT_COPY_CHANGED: '+group.directory);
      fs.renameSync(staged,destination);receipt.published.push(group.directory);
    }
    if(staticConfig)await verifyMaterializedStaticDemos({...staticConfig,directory:root});
    for(const recipe of PREVIEW_RECIPES){
      if(verified.version===3)assertPreviewClosure({root,contract,id:recipe.id});
      await runCommand(recipe,null,true);
    }
    const closure=templateLabHttpClosure({root});
    need(fs.readFileSync(verified.lockFile).equals(originalLock),'LOCK_CHANGED_AFTER_BUILD');
    receipt.status='READY';receipt.completedAt=new Date().toISOString();receipt.httpClosure=closure.map(({path,...file})=>file);
    write(path.join(run,'receipt.json'),receipt);
    if(temporary)fs.rmSync(temporary,{recursive:true,force:true});
    return {status:'READY',mode:(missing.length||staticMissing.length)?'REBUILT_OFFLINE':'VERIFIED_EXISTING',receipt:path.join(run,'receipt.json'),files:closure.length};
  }catch(error){
    receipt.status='FAILED';receipt.completedAt=new Date().toISOString();receipt.error=error.message;write(path.join(run,'receipt.json'),receipt);
    throw Error(error.message+'; bootstrap receipt '+path.join(run,'receipt.json'));
  }finally{
    try{if(json(active).id===owner.id)fs.unlinkSync(active);}catch{}
  }
}
