#!/usr/bin/env node
// Serve the complete runtime tree for hosts whose single-file preview cannot follow
// sibling HTML/assets. Keep the template lab and every real demo under one origin.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import { fileURLToPath } from 'node:url';
const args = process.argv.slice(2);
// Help must not load runtime dependencies, bootstrap previews or inspect service state.
if (args.includes('--help') || args.includes('-h')) {
  console.log(`Usage: node assets/runtime/scripts/serve-template-lab.mjs [options]
Serve the template lab on 127.0.0.1; no options starts a foreground service.

  --port <0-65535>             Listening port; 0 chooses a free port (default: 0)
  --background                Start an owned detached service, wait until ready, then exit
  --managed                   Run an owned foreground service in the host's background task
  --wait-ready                Verify an existing owned service without starting another
  --ready-timeout-ms <1-60000> Readiness deadline in milliseconds (default: 60000)
  --service-child <receipt>   Internal detached-child receipt; not a manual start mode
  --help, -h                  Show this help and exit without changing files or services

Background, managed, wait-ready and service-child modes are mutually exclusive.`);
  process.exit(0);
}
const flagOptions = new Set(['--background', '--managed', '--wait-ready']);
const valueOptions = new Set(['--port', '--ready-timeout-ms', '--service-child']);
for (let i = 0; i < args.length; i++) {
  if (flagOptions.has(args[i])) continue;
  if (!valueOptions.has(args[i])) throw Error('Unknown option: ' + args[i] + '; use --help');
  if (!args[i + 1] || args[i + 1].startsWith('-')) throw Error('Missing value for ' + args[i] + '; use --help');
  i++;
}

// Present the live URL from this service in the current task before business review.
function nativePresentation(url) {
  const code = `{
    const {createBrowserAgent} = await import('@qoder-space/in-app-browser');
    const agent = await createBrowserAgent();
    const browser = await agent.browsers.get('in-app');
    const tab = await browser.tabs.new();
    await tab.goto(${JSON.stringify(url)});
    await tab.activate();
    nodeRepl.write({opened: ${JSON.stringify(url)}});
  }`;
  return {
    qoder: {name:'mcp__node-repl__node_repl',arguments:{title:'打开当前任务的模板实验室',code}},
    workbuddy: {name:'present_files',arguments:{cwd:process.cwd(),explanation:'在当前任务右侧打开模板实验室',files:[url]}}
  };
}

const runtimeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillRoot = path.resolve(runtimeRoot, '../..');
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 && args[index + 1] ? args[index + 1] : fallback; };
const requestedPort = Number(option('--port', '0'));
if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) throw new Error('--port 必须是 0–65535 的整数');


const background = args.includes('--background'), managed = args.includes('--managed'), waitReady = args.includes('--wait-ready');
const childReceipt = option('--service-child', null);
const readyTimeout = Number(option('--ready-timeout-ms', '60000'));
if (!Number.isInteger(readyTimeout) || readyTimeout < 1 || readyTimeout > 60000) throw Error('--ready-timeout-ms must be 1–60000');
if ([background,managed,waitReady].filter(Boolean).length > 1 || (childReceipt && (background || managed || waitReady))) throw Error('Background, managed, wait-ready and child modes cannot be combined');
// Load service dependencies only after side-effect-free CLI exits and validation.
const {productIdentity} = await import('../../../packages/core/src/product-identity.mjs');
const {ensureTemplateLabPreviews, templateLabHttpClosure} = await import('../../../packages/bip-support/lib/template-preview-bootstrap.mjs');
const {PREVIEW_RECIPES, assertPreviewClosure} = await import('../../../packages/bip-support/lib/template-preview-contract.mjs');
const {STATIC_DEMO_ALIASES, staticDemoConfig} = await import('../../../packages/bip-support/lib/template-static-demo-contract.mjs');
const {assertTemplateBaselineSources} = await import('../../../packages/bip-support/lib/template-baseline-lock.mjs');
const {prepareTemplateDerivedResources} = await import('../../../packages/bip-support/lib/derived-template-resources.mjs');
const {restoreStaticDemoResourceStorage} = await import('../../../packages/bip-support/lib/static-demo-resource-storage.mjs');
const {verifyStaticDemoResources, verifyMaterializedStaticDemos} = await import('../../../packages/bip-support/lib/static-demo-resources.mjs');
const canonicalRoot = fs.realpathSync(skillRoot), script = fileURLToPath(import.meta.url);
const scriptSha256 = crypto.createHash('sha256').update(fs.readFileSync(script)).digest('hex');
const serviceRoot = path.join(canonicalRoot, '.prototype-builder', 'template-lab-services');
const activeFile = path.join(serviceRoot, 'ACTIVE.json');
const healthPath = '/__prototype_builder__/template-lab-service';
const stamp = () => new Date().toISOString();
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function stateDirectory() {
  for (const file of [path.dirname(serviceRoot), serviceRoot]) {
    try { fs.mkdirSync(file); } catch(error) { if(error.code!=='EEXIST')throw error; }
    if (!fs.lstatSync(file).isDirectory() || fs.lstatSync(file).isSymbolicLink()) throw Error('Service state must be an owned real directory: ' + file);
  }
}
function ownerIdentity(owner) {
  if (owner?.schemaVersion !== 'prototype-builder.template-lab-service/v1' || owner.root !== canonicalRoot ||
      !/^[a-f0-9-]{36}$/.test(owner.ownerId || '') || typeof owner.token !== 'string' || owner.token.length !== 64 ||
      owner.receipt !== path.join(serviceRoot,owner.ownerId,'receipt.json') ||
      owner.stdoutLog !== path.join(serviceRoot,owner.ownerId,'stdout.log') ||
      owner.stderrLog !== path.join(serviceRoot,owner.ownerId,'stderr.log')) throw Error('Service ownership is unknown; no process or lock was changed');
  return owner;
}
function activeOwner() {
  if (fs.lstatSync(activeFile).isSymbolicLink()) throw Error('Service ownership file must not be a symlink');
  return ownerIdentity(readJson(activeFile));
}
function sameOwner(a,b) { return a.ownerId === b.ownerId && a.token === b.token && a.root === b.root; }
function state(owner) {
  if (fs.lstatSync(owner.receipt).isSymbolicLink()) throw Error('Service receipt must not be a symlink');
  const value = ownerIdentity(readJson(owner.receipt));
  if (!sameOwner(value,owner)) throw Error('Service receipt belongs to another owner');
  return value;
}
function record(owner, patch) {
  const value = {...owner, ...patch}, temporary = owner.receipt + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value,null,2)+'\n', {flag:'wx'});
  fs.renameSync(temporary, owner.receipt);
  return value;
}
function release(owner) {
  try { if (sameOwner(activeOwner(),owner)) fs.unlinkSync(activeFile); } catch {}
}
function failure(owner, error) {
  if (owner) {
    try { record(state(owner), {status:'FAILED',failedAt:stamp(),error:error.message}); } catch {}
    release(owner);
  }
  const message=JSON.stringify({status:'FAILED',error:error.message,...(owner?{receipt:owner.receipt,stdoutLog:owner.stdoutLog,stderrLog:owner.stderrLog}:{})});
  if(owner?.mode==='managed')try{fs.appendFileSync(owner.stderrLog,message+'\n');}catch{}
  console.error(message);
  process.exitCode = 1;
}
function currentIdentity(owner) {
  restoreStaticDemoResourceStorage(canonicalRoot);
  prepareTemplateDerivedResources(canonicalRoot);
  const verified = assertTemplateBaselineSources({root:canonicalRoot});
  if (owner && (owner.baselineSha256 !== verified.lockSha256 || owner.scriptSha256 !== scriptSha256 ||
      owner.requestedPort !== requestedPort || JSON.stringify(owner.execArgv) !== JSON.stringify(process.execArgv))) {
    throw Error('Existing service source/baseline/port/Node arguments differ; no process or lock was changed');
  }
  return verified;
}
async function verifyCurrentClosure(verified) {
  if (verified.version === 3) {
    for (const recipe of PREVIEW_RECIPES) assertPreviewClosure({root:canonicalRoot,contract:verified.previewContract,id:recipe.id});
    const config = staticDemoConfig(canonicalRoot,verified.staticDemoContract);
    await verifyStaticDemoResources(config);
    await verifyMaterializedStaticDemos({...config,directory:canonicalRoot});
  }
  templateLabHttpClosure({root:canonicalRoot});
}
async function health(owner, value, deadline) {
  if (!Number.isInteger(value.pid) || value.pid <= 0 || !Number.isInteger(value.port) || value.port < 1 ||
      value.templateLab !== 'http://127.0.0.1:' + value.port + '/template-lab.html') throw Error('Service READY receipt has invalid identity or address');
  const remaining = () => Math.max(1,Math.min(2000,deadline-Date.now()));
  const response = await fetch(new URL(healthPath,value.templateLab), {
    headers:{'x-template-lab-owner':owner.token}, signal:AbortSignal.timeout(remaining())
  });
  if (!response.ok) throw Error('Owned service health rejected: HTTP ' + response.status);
  const actual = await response.json();
  if (actual.ownerId !== owner.ownerId || actual.root !== canonicalRoot || actual.pid !== value.pid ||
      actual.baselineSha256 !== owner.baselineSha256 || actual.status !== 'READY') throw Error('Live service identity does not match the owned receipt');
  const lab = await fetch(value.templateLab,{signal:AbortSignal.timeout(remaining())});
  if (lab.status !== 200) throw Error('Template lab not ready: HTTP ' + lab.status);
  await lab.arrayBuffer();
}
async function launchOwnedService(hostManaged = false) {
  const verified = currentIdentity();
  stateDirectory();
  let owner, reused = false;
  if (fs.existsSync(activeFile)) { owner = activeOwner(); reused = true; }
  else {
    const ownerId = crypto.randomUUID(), directory = path.join(serviceRoot,ownerId);
    owner = {schemaVersion:'prototype-builder.template-lab-service/v1',ownerId,token:crypto.randomBytes(32).toString('hex'),
      root:canonicalRoot,mode:hostManaged?'managed':'detached',baselineSha256:verified.lockSha256,scriptSha256,requestedPort,execArgv:[...process.execArgv],
      launcherPid:process.pid,pid:null,status:'STARTING',startedAt:stamp(),
      receipt:path.join(directory,'receipt.json'),stdoutLog:path.join(directory,'stdout.log'),stderrLog:path.join(directory,'stderr.log')};
    const claim=path.join(serviceRoot,ownerId+'.claim.json');
    fs.writeFileSync(claim,JSON.stringify(owner,null,2)+'\n',{flag:'wx'});
    try { fs.linkSync(claim,activeFile); }
    catch (error) { if(error.code!=='EEXIST')throw error; owner=activeOwner();reused=true; }
    finally { fs.unlinkSync(claim); }
    if (!reused) {
      fs.mkdirSync(directory);record(owner,{});
      if(hostManaged){
        fs.closeSync(fs.openSync(owner.stdoutLog,'ax'));fs.closeSync(fs.openSync(owner.stderrLog,'ax'));
        managedOwner=record(owner,{pid:process.pid});
        await serve();
        return null; // The foreground server keeps its host-managed attempt alive.
      }
      const out = fs.openSync(owner.stdoutLog,'ax'), err = fs.openSync(owner.stderrLog,'ax');
      try {
        const child = spawn(process.execPath,[...process.execArgv,script,...args.filter(arg=>arg!=='--background'),'--service-child',owner.receipt],
          {cwd:canonicalRoot,detached:true,stdio:['ignore',out,err],env:process.env});
        child.once('error',error=>{record(state(owner),{status:'FAILED',failedAt:stamp(),error:error.message});release(owner);});
        child.once('exit',(code,signal)=>{
          const value=state(owner);
          if(value.status==='STARTING'){record(value,{status:'FAILED',failedAt:stamp(),error:'Child exited before readiness: '+(signal||code)});release(owner);}
        });
        child.unref();
      } finally { fs.closeSync(out);fs.closeSync(err); }
    }
  }
  if(hostManaged && reused)throw Error('A service already owns this runtime; managed launch cannot reuse and exit. Use --wait-ready; no process or lock was changed');
  return waitForService(owner,reused);
}
async function waitForService(owner,reused,deadline=Date.now()+readyTimeout) {
  try {
    currentIdentity(owner);
    while (Date.now()<deadline) {
      let value;
      try { value=state(owner); } catch(error) { if(error.code!=='ENOENT')throw error; }
      if (value?.status==='FAILED' || value?.status==='STOPPED') throw Error(value.error || 'Owned service stopped before readiness');
      if (value?.status==='READY') {
        const current=currentIdentity(owner);
        await verifyCurrentClosure(current);
        await health(owner,value,deadline);
        if (Date.now()>=deadline) throw Error('Service readiness deadline exceeded');
        return {product:productIdentity,runtimeRoot,templateLab:value.templateLab,nativePresentation:nativePresentation(value.templateLab),bootstrap:value.bootstrap,
          service:{background:owner.mode!=='managed',managed:owner.mode==='managed',mode:owner.mode||'detached',pid:value.pid,ownerId:owner.ownerId,receipt:owner.receipt,stdoutLog:owner.stdoutLog,stderrLog:owner.stderrLog,reused},
          stop:'Only stop the process after verifying this receipt and live owner identity; a reused service belongs to its original caller.'};
      }
      if (Number.isInteger(value?.pid)) {
        try { process.kill(value.pid,0); } catch(error) { if(error.code==='ESRCH')throw Error('Owned service exited before readiness; inspect its logs');throw error; }
      }
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    throw Error('Service not READY within '+readyTimeout+' ms; no process was killed; inspect receipt/logs or retry this same owner');
  } catch(error) {
    console.error(JSON.stringify({status:'NOT_READY',error:error.message,receipt:owner.receipt,stdoutLog:owner.stdoutLog,stderrLog:owner.stderrLog}));
    process.exitCode=1;
    return null;
  }
}
async function waitForExistingService() {
  currentIdentity();
  const deadline=Date.now()+readyTimeout;
  while(Date.now()<deadline){
    if(fs.existsSync(activeFile))return waitForService(activeOwner(),true,deadline);
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  console.error(JSON.stringify({status:'NOT_READY',error:'No owned service appeared within '+readyTimeout+' ms; start --managed in the host-managed background task first',activeFile}));
  process.exitCode=1;
  return null;
}
let managedOwner = null;
async function serve() {
  if (childReceipt) {
    const candidate = ownerIdentity(readJson(childReceipt));
    if (childReceipt !== candidate.receipt || !sameOwner(activeOwner(),candidate)) throw Error('Child service ownership mismatch');
    currentIdentity(candidate);
    managedOwner=record(candidate,{pid:process.pid,status:'STARTING'});
  }
// Verify the published source and exact offline preview closure before serving
// any card. A clean install reconstructs only wholly absent declared outputs.
// Existing partial/stale outputs fail instead of being silently overwritten.
const bootstrap = await ensureTemplateLabPreviews({root:skillRoot});
if (bootstrap.status !== 'READY') throw Error('Bootstrap did not report READY');

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const aliasFiles = PREVIEW_RECIPES.filter(recipe=>recipe.aliases).map(recipe=>path.join(skillRoot,recipe.directory,'legacy-routes.json'));
const aliases = {routes:{...STATIC_DEMO_ALIASES}};
for (const [index,file] of aliasFiles.entries()) {
  if (index > 0 && !fs.existsSync(file)) continue;
  const declared = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (declared.schemaVersion !== 1 || declared.kind !== 'template-lab-http-aliases' || Object.entries(declared.routes).some(([from,to]) => !from.startsWith('/') || !to.startsWith('/') || to.startsWith('//') || Object.hasOwn(aliases.routes,from))) throw new Error('Invalid template lab preview route map');
  Object.assign(aliases.routes, declared.routes);
}
const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (managedOwner && url.pathname === healthPath) {
    if (request.method !== 'GET' || request.headers['x-template-lab-owner'] !== managedOwner.token) { response.writeHead(403).end();return; }
    response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({
      status:'READY',ownerId:managedOwner.ownerId,root:canonicalRoot,pid:process.pid,baselineSha256:managedOwner.baselineSha256
    }));return;
  }
  const pathname = decodeURIComponent(url.pathname);
  // HTTP bookmarks use the current previews; physical fidelity snapshots remain internal.
  const publicPath = pathname.replace(/^\/root\/assets\/runtime(?=\/)/, '');
  const redirect = aliases.routes[publicPath];
  if (redirect) {
    const destination = new URL(redirect, url);
    const fixedParameters = new Set(destination.searchParams.keys());
    for (const [key, value] of url.searchParams) if (!fixedParameters.has(key)) destination.searchParams.append(key, value);
    response.writeHead(302, {Location:destination.pathname + destination.search + destination.hash, 'Cache-Control':'no-store'}).end();
    return;
  }
  const requested = pathname.replace(/^\/+/, '') || 'template-lab.html';
  // `root/` is an explicit, read-only alias for a skill-root document. It
  // avoids pretending that an assets/runtime-relative link can reach a root
  // workflow file while keeping ordinary runtime `references/` unchanged.
  const rootDocument = requested.startsWith('root/');
  const relative = rootDocument ? requested.slice('root/'.length) : requested;
  const mappedRoot = rootDocument || /^(packs|packages)\//.test(relative) ? skillRoot : runtimeRoot;
  const file = path.resolve(mappedRoot, relative);
  if (!(file === mappedRoot || file.startsWith(mappedRoot + path.sep))) { response.writeHead(403).end(); return; }
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) { response.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'}).end('file not found'); return; }
    const stream = fs.createReadStream(file);
    stream.once('error', error => {
      console.error(JSON.stringify({event:'template-lab-resource-error', resource:requested, code:error.code ?? 'READ_FAILED', message:error.message}));
      if (!response.headersSent) response.writeHead(503, {'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store'}).end('预览资源暂时无法读取，请重新打开模板实验室。');
      else response.destroy();
    });
    // Wait for the first readable chunk so a failed read can return an error
    // response instead of terminating the whole preview server.
    stream.once('readable', () => {
      response.writeHead(200, {'Content-Type':types[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control':'no-store'});
      stream.pipe(response);
    });
    response.once('close', () => stream.destroy());
  });
});
server.once('error', error => failure(managedOwner,error));
server.listen(requestedPort, '127.0.0.1', () => {
  const {port} = server.address();
  const templateLab='http://127.0.0.1:' + port + '/template-lab.html';
  if (managedOwner) managedOwner=record(managedOwner,{status:'READY',readyAt:stamp(),port,templateLab,bootstrap});
  const ready={product:productIdentity,runtimeRoot,templateLab,nativePresentation:nativePresentation(templateLab),bootstrap,stop:'Ctrl+C',...(managedOwner?.mode==='managed'?{service:{background:false,managed:true,mode:'managed',pid:process.pid,ownerId:managedOwner.ownerId,receipt:managedOwner.receipt,stdoutLog:managedOwner.stdoutLog,stderrLog:managedOwner.stderrLog,reused:false}}:{})};
  const line=JSON.stringify(ready);
  if(managedOwner?.mode==='managed')fs.appendFileSync(managedOwner.stdoutLog,line+'\n');
  console.log(line);
});


if (managedOwner) {
  let stopping=false;
  const stop=()=>{if(stopping)return;stopping=true;server.close(()=>{
    managedOwner=record(managedOwner,{status:'STOPPED',stoppedAt:stamp()});release(managedOwner);
  });setTimeout(()=>server.closeAllConnections(),500).unref();};
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
  process.once('exit',()=>release(managedOwner));
}
}
try {
  if (background || managed) {const ready=await launchOwnedService(managed);if(ready)console.log(JSON.stringify(ready));}
  else if(waitReady){const ready=await waitForExistingService();if(ready)console.log(JSON.stringify(ready));}
  else await serve();
} catch(error) {failure(managedOwner,error);}
