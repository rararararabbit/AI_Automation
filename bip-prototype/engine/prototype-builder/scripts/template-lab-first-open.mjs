#!/usr/bin/env node
// First activation is installation- and host-scoped. Service readiness alone never completes it.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const STATE_SCHEMA = 'prototype-builder.template-lab-first-open/v2';
const EVIDENCE_SCHEMA = 'prototype-builder.template-lab-visible/v1';
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
function fail(message) { throw Error(message); }
function regularBytes(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) fail('Expected a regular, non-symlink file: ' + file);
  if (stat.size > 32 * 1024 * 1024) fail('First-open evidence exceeds 32 MiB: ' + file);
  return fs.readFileSync(file);
}
function jsonFile(file) { return JSON.parse(regularBytes(file).toString('utf8')); }
function hostId(host) {
  if (typeof host !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,79}$/.test(host)) fail('--host must be the stable lowercase host identifier, not a project or task ID');
  const bundled=Object.entries(HOST_BUNDLES).find(([id,bundle])=>RIGHT_PANE_HOSTS.has(id)&&bundle===host)?.[0];
  return ['com.yonyou.bridge','yonbuddy'].includes(host)?'smart-delivery':bundled??host;
}
export function installationIdentity({root = ROOT, machine = os.hostname()} = {}) {
  const canonicalRoot = fs.realpathSync(root);
  const identity = {root:canonicalRoot, machine,
    releaseManifestSha256:digest(regularBytes(path.join(canonicalRoot, 'RELEASE_MANIFEST.json'))),
    baselineLockSha256:digest(regularBytes(path.join(canonicalRoot, 'packages/bip-support/template-baseline.lock.json'))),
    skillSha256:digest(regularBytes(path.join(canonicalRoot, 'SKILL.md')))};
  return {...identity, key:digest(JSON.stringify(identity))};
}
function locations(options) {
  const installation = installationIdentity(options), host = hostId(options.host);
  const stateRoot = path.resolve(options.stateRoot || path.join(os.homedir(), '.prototype-builder', 'template-lab-first-open'));
  const taskId=options.taskId;
  if(taskId!==undefined&&(typeof taskId!=='string'||!taskId.trim()||taskId.length>256))fail('--task-id must identify the actual current task');
  const directory = path.join(stateRoot, installation.key, digest(host));
  const guidanceName=host==='smart-delivery'&&taskId?'GUIDANCE.'+digest(taskId)+'.json':'GUIDANCE.json';
  return {installation, host, taskId:taskId??null, stateRoot, directory, marker:path.join(directory, 'VISIBLE.json'),guidanceFile:path.join(directory,guidanceName)};
}
function safeChild(base, child) {
  if (fs.lstatSync(base).isSymbolicLink()) fail('First-open state root must not be a symlink');
  const target = path.resolve(base, child), rel = path.relative(base, target);
  if (!rel || rel.startsWith('..' + path.sep) || rel === '..' || path.isAbsolute(rel)) fail('Invalid first-open evidence path');
  let current = base;
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) fail('First-open state must not contain symlinks');
  }
  return target;
}
function ensureDirectory(directory) {
  if (!fs.existsSync(directory)) fs.mkdirSync(directory, {recursive:true});
  if (!fs.lstatSync(directory).isDirectory() || fs.lstatSync(directory).isSymbolicLink()) fail('First-open state must be a real directory: ' + directory);
}

function guidanceStatus(loc) {
  const pending={shouldProvide:true,status:'NOT_PROVIDED'};
  if(!fs.existsSync(loc.guidanceFile))return pending;
  try {
    const file=safeChild(loc.stateRoot,path.relative(loc.stateRoot,loc.guidanceFile));
    const item=jsonFile(file);
    if(item.schemaVersion!=='prototype-builder.template-lab-guidance/v1'||item.host!==loc.host||
      item.installationKey!==loc.installation.key||item.status!=='LINK_PROVIDED'||!Number.isFinite(Date.parse(item.providedAt)))return pending;
    if(loc.host==='smart-delivery'&&(!loc.taskId||item.taskId!==loc.taskId))return pending;
    const url=new URL(item.url),offline=pathToFileURL(path.join(loc.installation.root,'assets/runtime/template-lab.html')).href;
    if(loc.host==='smart-delivery'&&url.href===offline)return pending;
    if(url.href!==offline && !(url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port&&url.pathname==='/template-lab.html'&&!url.search&&!url.hash&&!url.username&&!url.password))return pending;
    return {shouldProvide:false,status:'LINK_PROVIDED',providedAt:item.providedAt};
  }catch{return pending;}
}

function rightPaneCapability(options,host) {
  const requested=options.rightPane;
  if(requested!==undefined&&!['available','unavailable','unknown'].includes(requested))fail('--right-pane must be available, unavailable or unknown');
  const supported=RIGHT_PANE_HOSTS.has(host);
  const status=supported?'available':requested??'unknown';
  return {status,basis:supported?'BUILT_IN_PRESENTATION_ADAPTER':status==='unknown'?'CAPABILITY_NOT_ASSESSED':'CALLER_CAPABILITY_OBSERVATION',
    requested:requested??null,...(supported&&requested==='unavailable'?{rejectedDowngrade:true}:{})};
}

export function firstOpenStatus(options) {
  const loc=locations(options);
  const recordedGuidance=guidanceStatus(loc),capability=rightPaneCapability(options,loc.host);
  const preview=options.currentPreview??'unknown';
  if(!['visible','absent','unknown'].includes(preview))fail('--current-preview must be visible, absent or unknown');
  const smartChat=loc.host==='smart-delivery'&&preview!=='visible';
  const linkFallbackAllowed=smartChat||capability.status==='unavailable';
  const guidance={...recordedGuidance,shouldProvide:linkFallbackAllowed&&recordedGuidance.shouldProvide};
  const nextAction=linkFallbackAllowed?(guidance.shouldProvide?'PROVIDE_LINK':'CONTINUE'):capability.status==='available'?'OPEN_RIGHT_PANE':'PROBE_RIGHT_PANE';
  const reason=smartChat?(preview==='absent'?'CURRENT_TASK_PREVIEW_ABSENT':'CURRENT_TASK_PREVIEW_NOT_CONFIRMED'):capability.status==='unknown'?'RIGHT_PANE_CAPABILITY_UNKNOWN':capability.rejectedDowngrade?'KNOWN_RIGHT_PANE_HOST_CANNOT_DOWNGRADE':'NO_VISIBLE_CONFIRMATION';
  const result={status:'OPEN_REQUIRED',needsOpen:true,nextAction,reason,host:loc.host,
    installation:loc.installation,stateFile:loc.marker,guidance,rightPaneCapability:capability,linkFallbackAllowed,
    currentTask:{id:loc.taskId,preview},nativeVisibility:'UNCONFIRMED'};
  if(smartChat)result.linkInstruction='智能交付当前会话未确认有可见预览时，准备同一安装的健康 HTTP 模板实验室入口，并将 GUIDANCE_READY.message 原样发在本会话；不把入口或历史首开当作业务 T1。客户端能力保持原值。';
  if(nextAction==='OPEN_RIGHT_PANE')result.openInstruction='在本任务工作目录取得 READY；有 nativePresentation[host] 时，先查找并调用本次实际可用的对应宿主工具打开实验室。任务工具暂未发现或调用失败不表示客户端没有右侧能力；保留 OPEN_REQUIRED，不改发实验室聊天链接。';
  if(nextAction==='PROBE_RIGHT_PANE')result.probeInstruction='一次核对当前客户端的右侧网页机制与本任务实际工具，分别记录；未列出工具、调用失败或缺少截图均不能证明客户端不支持。按实际观察重新运行 status --right-pane available|unavailable，仍未知时保持 unknown，不发送实验室链接。';
  if (!fs.existsSync(loc.marker)) return result;
  try {
    safeChild(loc.stateRoot,path.relative(loc.stateRoot,loc.marker));
    const marker=jsonFile(loc.marker);
    if (marker.schemaVersion !== STATE_SCHEMA || marker.status !== 'VISIBLE_CONFIRMED' ||
        marker.host !== loc.host || marker.installation?.key !== loc.installation.key ||
        marker.validation !== 'NATIVE_CAPTURE_BOUND' || !Array.isArray(marker.evidenceFiles) || marker.evidenceFiles.length !== 3) {
      fail('Unverified or legacy first-open marker; a native capture and actual observation are required');
    }
    const retained={};
    for (const item of marker.evidenceFiles) {
      if (!['observation','native-capture','native-source'].includes(item.role) || retained[item.role]) fail('Invalid native evidence roles');
      const bytes=regularBytes(safeChild(loc.directory,item.file));
      if (digest(bytes) !== item.sha256) fail('First-open evidence changed');
      retained[item.role]=bytes;
    }
    if (!retained.observation || !retained['native-capture'] || !retained['native-source']) fail('Native capture evidence is incomplete');
    const observation=JSON.parse(retained.observation.toString('utf8'));
    const {capture}=checkObservation(observation,loc,{captureBytes:retained['native-capture'],sourceBytes:retained['native-source']});
    for (const key of ['taskId','observedAt','observer','url','placement','observedTitle']) {
      if (marker[key] !== observation[key]) fail('First-open marker differs from its retained observation');
    }
    if (JSON.stringify(marker.service) !== JSON.stringify(capture.service)) fail('First-open service differs from native capture');
    if(smartChat)return {...result,historicalVisibility:{status:'VISIBLE_CONFIRMED',taskId:marker.taskId,observedAt:marker.observedAt},reason:'CURRENT_TASK_NEEDS_CHAT_ENTRY'};
    return {...result,openInstruction:undefined,status:'VISIBLE_CONFIRMED',needsOpen:false,nextAction:'CONTINUE',reason:'INSTALLATION_HOST_ALREADY_CONFIRMED',
      observedAt:marker.observedAt,taskId:marker.taskId,url:marker.url,guidance:{shouldProvide:false,status:'VISIBLE_CONFIRMED'},
      visibilityBasis:'Historical caller observation bound to a native window capture; not a claim that the panel is still open'};
  } catch (error) {
    return {...result,reason:'VISIBLE_CONFIRMATION_INVALID',diagnostic:error.message};
  }
}
const CAPTURE_SCHEMA = 'prototype-builder.template-lab-native-capture/v1';
const CAPTURE_PROVIDER = 'macos-native-window/v1';
const CAPTURE_AGE_MS = 5 * 60 * 1000;
const HOST_BUNDLES = Object.freeze({workbuddy:'com.tencent.workbuddy.mac',qoder:'com.qoder.app',yoncode:'com.yonyou.iuap.yoncode'});
const RIGHT_PANE_HOSTS = new Set(['qoder','workbuddy']);
const CAPTURE_ID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const NATIVE_PROBE = `ObjC.import('AppKit'); ObjC.import('CoreGraphics');
var app = $.NSWorkspace.sharedWorkspace.frontmostApplication;
var pid = Number(app.processIdentifier);
var rows = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0)));
var win = rows.filter(function(w) { return Number(w.kCGWindowOwnerPID) === pid && Number(w.kCGWindowLayer) === 0 && w.kCGWindowBounds && Number(w.kCGWindowBounds.Width) > 1 && Number(w.kCGWindowBounds.Height) > 1; })[0];
JSON.stringify({bundleIdentifier:ObjC.unwrap(app.bundleIdentifier),name:ObjC.unwrap(app.localizedName),pid:pid,windowId:win ? Number(win.kCGWindowNumber) : null});`;
function capturePaths(loc, id) {
  if (typeof id !== 'string' || !CAPTURE_ID.test(id)) fail('A valid native capture ID is required; run capture before confirm');
  const directory=path.join(loc.directory,'capture-'+id);
  return {directory,receipt:path.join(directory,'capture.json'),source:path.join(directory,'native-window.png'),
    observation:path.join(directory,'observation.pending.json')};
}
function nativeHost(value, expectedBundle) {
  return isObject(value) && value.bundleIdentifier === expectedBundle &&
    Number.isInteger(value.pid) && value.pid > 0 && Number.isInteger(value.windowId) && value.windowId > 0;
}
function pngBytes(bytes) {
  return bytes.length >= 33 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) &&
    bytes.toString('ascii',12,16) === 'IHDR' && bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0;
}
function runNative(file,args,spawn=spawnSync) {
  const result=spawn(file,args,{encoding:'utf8',timeout:10000,maxBuffer:1024*1024,windowsHide:true});
  if (result.error || result.status !== 0) {
    const error=Error('Native capture command failed: '+file+'; '+(result.error?.message || result.stderr || 'exit '+result.status).trim().slice(0,800));
    // Keep the process result separately from the concise diagnostic. A failed
    // screenshot alone cannot establish a window-selection or permission cause.
    error.nativeCommandResult={
      exitCode:result.status ?? null,signal:result.signal ?? null,
      stdout:result.stdout == null ? null : String(result.stdout),
      stderr:result.stderr == null ? null : String(result.stderr),
      error:result.error ? {name:result.error.name,message:result.error.message,
        code:result.error.code ?? null,errno:result.error.errno ?? null,syscall:result.error.syscall ?? null} : null
    };
    throw error;
  }
  return result.stdout;
}
function readNativeHost(run) {
  const value=JSON.parse(run('/usr/bin/osascript',['-l','JavaScript','-e',NATIVE_PROBE]));
  return value;
}
function sameNativeHost(a,b) {
  return a.bundleIdentifier === b.bundleIdentifier && a.pid === b.pid && a.windowId === b.windowId;
}
function checkCapture(capture, sourceBytes, evidence, loc, historical=false) {
  const source=evidence.sources[0], expected=capturePaths(loc,source.captureId), bundle=HOST_BUNDLES[loc.host];
  if (!bundle || !isObject(capture) || capture.schemaVersion !== CAPTURE_SCHEMA ||
      capture.status !== 'CAPTURED' || capture.provider !== CAPTURE_PROVIDER || capture.captureId !== source.captureId ||
      capture.installationKey !== loc.installation.key || capture.host !== loc.host || capture.taskId !== evidence.taskId ||
      capture.url !== evidence.url || capture.service?.templateLab !== evidence.url ||
      capture.service?.baselineSha256 !== loc.installation.baselineLockSha256 || !CAPTURE_ID.test(capture.service?.ownerId || '') ||
      !Number.isInteger(capture.service?.pid) || capture.service.pid < 1 ||
      capture.serviceReceipt !== path.join(loc.installation.root,'.prototype-builder','template-lab-services',capture.service.ownerId,'receipt.json') ||
      !nativeHost(capture.nativeHostBefore,bundle) ||
      !nativeHost(capture.nativeHostAfter,bundle) || !sameNativeHost(capture.nativeHostBefore,capture.nativeHostAfter) ||
      capture.source?.file !== 'native-window.png' || capture.source?.sha256 !== digest(sourceBytes) ||
      capture.source?.bytes !== sourceBytes.length || source.path !== expected.source || !pngBytes(sourceBytes)) {
    fail('Native capture provenance, host/window identity or source digest is invalid; HTTP, previewed and authored summaries do not qualify');
  }
  const started=Date.parse(capture.startedAt), ended=Date.parse(capture.capturedAt), observed=Date.parse(evidence.observedAt);
  if (!Number.isFinite(started) || !Number.isFinite(ended) || ended < started ||
      started < Date.parse(capture.serviceStartedAt) || !Number.isFinite(Date.parse(capture.serviceStartedAt)) ||
      observed < ended || observed > ended + CAPTURE_AGE_MS || (!historical && Date.now()-ended > CAPTURE_AGE_MS)) {
    fail('Native capture is stale or observation time is outside the capture window; capture and actually inspect a fresh image');
  }
  return expected;
}
function observationFields(evidence,loc) {
  if (!isObject(evidence) || evidence.schemaVersion !== EVIDENCE_SCHEMA ||
      evidence.status !== 'VISIBLE_CONFIRMED' || evidence.placement !== 'right' ||
      evidence.host !== loc.host || evidence.installationKey !== loc.installation.key) {
    fail('A current-installation, current-host VISIBLE_CONFIRMED right-pane observation is required; READY, queued and previewed do not qualify');
  }
  for (const name of ['taskId','observer','observedTitle','url']) {
    if (typeof evidence[name] !== 'string' || !evidence[name].trim()) fail('Missing native observation '+name);
  }
  const at=Date.parse(evidence.observedAt);
  if (!Number.isFinite(at) || at > Date.now()+30000) fail('Invalid observedAt; use the real native observation time');
  if (!Array.isArray(evidence.sources) || evidence.sources.length !== 1 ||
      !isObject(evidence.sources[0]) || evidence.sources[0].kind !== 'native-screenshot' ||
      typeof evidence.sources[0].path !== 'string' || !path.isAbsolute(evidence.sources[0].path)) {
    fail('A helper-captured native screenshot with capture provenance is required; arbitrary native-ui-state, HTTP and previewed summaries are unverified');
  }
}
function checkObservation(evidence,loc,retained) {
  observationFields(evidence,loc);
  const paths=capturePaths(loc,evidence.sources[0].captureId);
  let captureBytes,sourceBytes;
  if (retained) ({captureBytes,sourceBytes}=retained);
  else {
    safeChild(loc.stateRoot,path.relative(loc.stateRoot,paths.receipt));
    safeChild(loc.stateRoot,path.relative(loc.stateRoot,paths.source));
    captureBytes=regularBytes(paths.receipt);sourceBytes=regularBytes(paths.source);
  }
  const capture=JSON.parse(captureBytes.toString('utf8'));
  checkCapture(capture,sourceBytes,evidence,loc,Boolean(retained));
  return {capture,files:[
    {role:'native-capture',name:'native-capture.json',bytes:captureBytes},
    {role:'native-source',name:'native-window.png',bytes:sourceBytes}
  ]};
}
export async function captureFirstOpen(options,runtime={}) {
  const loc=locations(options), before=firstOpenStatus(options);
  if (!before.needsOpen) return {...before,alreadyConfirmed:true};
  if (typeof options.taskId !== 'string' || !options.taskId.trim() || !options.serviceReceipt) fail('capture requires --task-id and --service-receipt');
  const platform=runtime.platform ?? process.platform, bundle=HOST_BUNDLES[loc.host];
  if (platform !== 'darwin' || !bundle) return {...before,reason:'NATIVE_CAPTURE_UNSUPPORTED',
    captureStatus:'UNAVAILABLE',diagnostic:'No verified native capture adapter for this platform and host',platform,
    visibility:'UNCONFIRMED',canContinueBusiness:true};
  const serviceReceipt=path.resolve(options.serviceReceipt),startedAt=new Date().toISOString();
  const executeNative=runtime.runCommand ?? ((file,args)=>runNative(file,args,runtime.spawnSync ?? spawnSync));
  const captureId=crypto.randomUUID(), paths=capturePaths(loc,captureId);
  let attemptCreated=false,nativeHostBefore=null,nativeHostAfter=null,nativeCommand=null,stage='verify-owned-service';
  const run=(file,args)=>{
    nativeCommand={file,args:[...args]};
    return executeNative(file,args);
  };
  try {
    const rawService=jsonFile(serviceReceipt);
    const verified=await verifyOwnedService(loc,{url:rawService.templateLab,observedAt:startedAt},serviceReceipt),service=verified.service;
    stage='read-native-host-before';nativeHostBefore=readNativeHost(run);
    stage='validate-native-host-before';
    if (!nativeHost(nativeHostBefore,bundle)) fail('The current frontmost native window does not belong to '+loc.host+'; do not confirm an external browser or another app');
    stage='create-capture-attempt';
    for (const directory of [loc.stateRoot,path.dirname(loc.directory),loc.directory]) ensureDirectory(directory);
    fs.mkdirSync(paths.directory,{mode:0o700});attemptCreated=true;
    stage='capture-window';
    run('/usr/sbin/screencapture',['-x','-t','png','-l',String(nativeHostBefore.windowId),paths.source]);
    stage='validate-captured-image';
    const sourceBytes=regularBytes(paths.source);
    if (!pngBytes(sourceBytes)) fail('Native capture did not produce a valid PNG image');
    stage='read-native-host-after';nativeHostAfter=readNativeHost(run);
    const capturedAt=new Date().toISOString();
    stage='validate-native-host-after';
    if (!nativeHost(nativeHostAfter,bundle) || !sameNativeHost(nativeHostBefore,nativeHostAfter)) fail('Native host or window changed during capture; retain this failed attempt and retry');
    stage='validate-installation';
    if (installationIdentity(options).key !== loc.installation.key) fail('Installation changed during native capture');
    stage='validate-owned-service';verified.assertStable();
    const capture={schemaVersion:CAPTURE_SCHEMA,status:'CAPTURED',captureId,provider:CAPTURE_PROVIDER,
      installationKey:loc.installation.key,host:loc.host,taskId:options.taskId,url:service.templateLab,
      startedAt,capturedAt,serviceStartedAt:rawService.startedAt,service,serviceReceipt,nativeHostBefore,nativeHostAfter,
      source:{file:'native-window.png',sha256:digest(sourceBytes),bytes:sourceBytes.length},
      visibility:'UNCONFIRMED',basis:'Native window pixels only. A real image inspection must establish title, content and right-pane placement.'};
    stage='write-capture-receipt';
    fs.writeFileSync(paths.receipt,JSON.stringify(capture,null,2)+'\n',{flag:'wx'});
    const observation={schemaVersion:EVIDENCE_SCHEMA,status:'UNCONFIRMED',host:loc.host,installationKey:loc.installation.key,
      taskId:options.taskId,observer:null,placement:'UNCONFIRMED',url:service.templateLab,observedAt:null,observedTitle:null,
      sources:[{kind:'native-screenshot',path:paths.source,captureId}]};
    stage='write-observation';
    fs.writeFileSync(paths.observation,JSON.stringify(observation,null,2)+'\n',{flag:'wx'});
    return {...before,status:'CAPTURED',reason:'NATIVE_WINDOW_CAPTURED_NOT_YET_OBSERVED',captureStatus:'CAPTURED',visibility:'UNCONFIRMED',
      captureId,capturedAt,image:paths.source,observationFile:paths.observation,
      requiredNext:'Actually inspect the captured native image; only if the current-task right pane shows the template laboratory, fill the pending observation and confirm. Otherwise retain OPEN_REQUIRED.',
      confirmCommand:[process.execPath,path.join(loc.installation.root,'scripts/template-lab-first-open.mjs'),'confirm','--host',loc.host,
        ...(options.stateRoot?['--state-root',loc.stateRoot]:[]),'--capture',captureId]};
  } catch (error) {
    const failureDiagnostics={stage,installationKey:loc.installation.key,provider:CAPTURE_PROVIDER,serviceReceipt,
      nativeHostBefore,nativeHostAfter,windowId:nativeHostBefore?.windowId ?? null,nativeCommand,
      commandResult:error.nativeCommandResult ?? null};
    if (attemptCreated) fs.writeFileSync(path.join(paths.directory,'capture.failed.json'),JSON.stringify({
      schemaVersion:CAPTURE_SCHEMA,status:'CAPTURE_FAILED',captureId,host:loc.host,taskId:options.taskId,
      startedAt,failedAt:new Date().toISOString(),diagnostic:error.message,visibility:'UNCONFIRMED',
      failureDiagnostics},null,2)+'\n',{flag:'wx'});
    return {...before,reason:'NATIVE_CAPTURE_UNAVAILABLE',captureStatus:'FAILED',visibility:'UNCONFIRMED',
      diagnostic:error.message,failureDiagnostics,canContinueBusiness:true,...(attemptCreated?{attempt:paths.directory}:{})};
  }
}
async function verifyOwnedService(loc, evidence, receiptFile) {
  const serviceBytes=regularBytes(path.resolve(receiptFile)),service=JSON.parse(serviceBytes.toString('utf8'));
  const serviceRoot = path.join(loc.installation.root, '.prototype-builder', 'template-lab-services');
  if (service.schemaVersion !== 'prototype-builder.template-lab-service/v1' || service.status !== 'READY' ||
      service.root !== loc.installation.root || !/^[a-f0-9-]{36}$/.test(service.ownerId || '') ||
      !/^[a-f0-9]{64}$/.test(service.token || '') || !/^[a-f0-9]{64}$/.test(service.baselineSha256 || '') ||
      !Number.isInteger(service.pid) || service.pid < 1 || !Number.isInteger(service.port) || service.port < 1 || service.port > 65535 ||
      !Number.isFinite(Date.parse(service.startedAt)) ||
      path.resolve(receiptFile) !== path.join(serviceRoot, service.ownerId, 'receipt.json')) fail('The current installation owned READY service receipt is required');
  if (service.baselineSha256 !== loc.installation.baselineLockSha256) fail('Template lab service uses another template baseline; wait for the current installation service');
  const activeFile=path.join(serviceRoot,'ACTIVE.json'),activeBytes=regularBytes(activeFile),active=JSON.parse(activeBytes.toString('utf8'));
  if (active.ownerId !== service.ownerId || active.token !== service.token || active.root !== service.root) fail('Template lab service owner changed');
  const serverFile = path.join(loc.installation.root, 'assets/runtime/scripts/serve-template-lab.mjs');
  if (service.scriptSha256 !== digest(regularBytes(serverFile))) fail('Template lab service uses another server source');
  const expected = 'http://127.0.0.1:' + service.port + '/template-lab.html';
  const observed = new URL(evidence.url), expectedUrl = new URL(expected);
  if (service.templateLab !== expected || observed.origin !== expectedUrl.origin ||
      observed.pathname !== expectedUrl.pathname || observed.username || observed.password) fail('Observed URL does not belong to the owned template lab service');
  if (Date.parse(evidence.observedAt) < Date.parse(service.startedAt)) fail('Native observation predates this service');
  const response = await fetch(new URL('/__prototype_builder__/template-lab-service', expected), {
    headers:{'x-template-lab-owner':service.token}, redirect:'error', signal:AbortSignal.timeout(3000)
  });
  if (!response.ok) fail('Template lab owner health failed: HTTP ' + response.status);
  const live = await response.json();
  if (live.status !== 'READY' || live.ownerId !== service.ownerId || live.root !== service.root ||
      live.pid !== service.pid || live.baselineSha256 !== service.baselineSha256) fail('Live template lab identity does not match the receipt');
  const page = await fetch(expected, {redirect:'error', signal:AbortSignal.timeout(3000)});
  if (page.status !== 200) fail('Template lab page is not ready: HTTP ' + page.status);
  const pageSha256=digest(Buffer.from(await page.arrayBuffer()));
  const assertStable=()=>{
    if (!regularBytes(path.resolve(receiptFile)).equals(serviceBytes) || !regularBytes(activeFile).equals(activeBytes)) {
      fail('Owned service receipt or ACTIVE owner changed during verification; keep first opening unconfirmed');
    }
    if (service.scriptSha256 !== digest(regularBytes(serverFile))) fail('Template lab server source changed during verification');
  };
  assertStable();
  return {service:{ownerId:service.ownerId,pid:service.pid,templateLab:expected,baselineSha256:service.baselineSha256},pageSha256,assertStable};
}

/** Prepare the first-use link, or record it after the host has shown it. */
export async function firstUseGuidance(options,{provided=false}={}) {
  const loc=locations(options),route=firstOpenStatus(options);
  if(!route.linkFallbackAllowed) {
    if(provided)fail('Chat guidance cannot be recorded: '+route.nextAction+'; this host requires right-pane presentation');
    return {...route,url:null,message:null,guidanceReason:route.rightPaneCapability.status==='available'?'RIGHT_PANE_PRESENTATION_REQUIRED':'RIGHT_PANE_CAPABILITY_UNKNOWN'};
  }
  if(!provided&&!route.guidance.shouldProvide)return {...route,url:null,message:null};
  const routingArgs=[...(options.rightPane!==undefined?['--right-pane',options.rightPane]:[]),...(options.currentPreview!==undefined?['--current-preview',options.currentPreview]:[]),...(options.taskId?['--task-id',options.taskId]:[])];
  const offlineHtml=path.join(loc.installation.root,'assets/runtime/template-lab.html');
  if(loc.host==='smart-delivery'&&!options.serviceReceipt){
    if(provided)fail('Smart delivery guidance requires the current owned READY service receipt; a cache-file link cannot be recorded as provided');
    const server=path.join(loc.installation.root,'assets/runtime/scripts/serve-template-lab.mjs');
    return {status:'WAITING_FOR_OWNED_SERVICE',host:loc.host,nextAction:'PROVIDE_LINK',rightPaneCapability:route.rightPaneCapability,currentTask:route.currentTask,guidance:route.guidance,url:null,message:null,offlineHtml,nativeVisibility:'UNCONFIRMED',
      commandCwd:'current-task-workspace',
      startCommand:[process.execPath,server,'--managed','--port','0'],
      waitReadyCommand:[process.execPath,server,'--wait-ready','--port','0'],
      guideCommandPrefix:[process.execPath,path.join(loc.installation.root,'scripts/template-lab-first-open.mjs'),'guide','--host',loc.host,...routingArgs,
        ...(options.stateRoot?['--state-root',loc.stateRoot]:[]),'--service-receipt'],
      receiptArgumentFrom:'service.receipt',
      instruction:'In the current task workspace, run startCommand as one host-managed background task and keep it alive. Run waitReadyCommand; if this installation already has an owned service, verify it with waitReadyCommand instead of starting another. Append the returned service.receipt path to guideCommandPrefix and run that command. Send the resulting GUIDANCE_READY message as an interim progress update, not the final answer to an unfinished business request. Immediately execute its afterProviding, then continue the original request with the same request timeline and T0; do not ask the user to repeat supplied requirements. A request solely to browse templates may finish only after its requested browsing actions. offlineHtml is an internal resource path, not a shareable entry. Service readiness and sharing do not confirm native visibility.'};
  }
  let url=pathToFileURL(offlineHtml).href;
  let assertServiceStable;
  if(options.serviceReceipt){
    const receipt=jsonFile(options.serviceReceipt);
    const verified=await verifyOwnedService(loc,{url:receipt.templateLab,observedAt:new Date().toISOString()},options.serviceReceipt);
    if(verified.pageSha256!==digest(regularBytes(offlineHtml)))fail('Served template laboratory does not match the installed HTML');
    verified.assertStable();
    assertServiceStable=verified.assertStable;
    url=verified.service.templateLab;
  }else{
    const {ensureTemplateLabPreviews,templateLabHttpClosure}=await import('../packages/bip-support/lib/template-preview-bootstrap.mjs');
    if(provided)templateLabHttpClosure({root:loc.installation.root});
    else await ensureTemplateLabPreviews({root:loc.installation.root});
  }
  if(provided){
    if(options.url!==url)fail('The provided address must match the verified template laboratory entry');
    const before=firstOpenStatus(options);
    if(!before.guidance.shouldProvide)return before;
    if(loc.host==='smart-delivery'&&!loc.taskId){
      assertServiceStable?.();
      return {...before,nextAction:'CONTINUE',reason:'CURRENT_CALL_LINK_PROVIDED',guidance:{shouldProvide:false,status:'LINK_PROVIDED',providedAt:new Date().toISOString(),scope:'CURRENT_CALL_ONLY',persistent:false}};
    }
    for(const dir of [loc.stateRoot,path.dirname(loc.directory),loc.directory])ensureDirectory(dir);
    safeChild(loc.stateRoot,path.relative(loc.stateRoot,loc.directory));
    const item={schemaVersion:'prototype-builder.template-lab-guidance/v1',status:'LINK_PROVIDED',
      host:loc.host,installationKey:loc.installation.key,...(loc.host==='smart-delivery'?{taskId:loc.taskId}:{}),url,providedAt:new Date().toISOString()};
    const tmp=path.join(loc.directory,'GUIDANCE.'+crypto.randomUUID()+'.tmp');
    fs.writeFileSync(tmp,JSON.stringify(item)+'\n',{flag:'wx'});
    if(installationIdentity(options).key!==loc.installation.key)fail('Installation changed before guidance was recorded');
    assertServiceStable?.();
    fs.renameSync(tmp,loc.guidanceFile);
    return firstOpenStatus(options);
  }
  return {status:'GUIDANCE_READY',host:loc.host,nextAction:'PROVIDE_LINK',rightPaneCapability:route.rightPaneCapability,currentTask:route.currentTask,guidance:route.guidance,
    instruction:'Send message as an interim progress update in the current conversation, not the final answer to an unfinished business request. Immediately run afterProviding after sending it. Then continue the already supplied original request with the same request timeline and T0; do not ask the user to repeat known fields or actions. If the original request is solely to browse templates, finish only after completing those requested browsing actions. The link alone does not confirm native visibility.',
    url,offlineHtml,...(loc.host==='smart-delivery'?{nativeVisibility:'UNCONFIRMED'}:{}),
    message:`首次使用可以先看[模板实验室](${url})。点选接近业务场景的模板查看示例；若本轮已包含业务需求，将继续按原要求处理。`,
    afterProviding:[process.execPath,path.join(loc.installation.root,'scripts/template-lab-first-open.mjs'),'provided','--host',loc.host,...routingArgs,
      ...(options.stateRoot?['--state-root',loc.stateRoot]:[]),...(options.serviceReceipt?['--service-receipt',options.serviceReceipt]:[]),'--url',url]};
}

export async function confirmFirstOpen(options) {
  const loc=locations(options),before=firstOpenStatus(options);
  if (!before.needsOpen) return {...before,alreadyConfirmed:true};
  const selected=options.capture ? capturePaths(loc,options.capture) : null;
  if (!options.evidence && !selected) fail('confirm requires --capture <id> after actual image inspection, or --evidence with helper capture provenance; legacy flags remain accepted');
  const evidenceFile=options.evidence ? path.resolve(options.evidence) : selected.observation;
  if (selected && !options.evidence) safeChild(loc.stateRoot,path.relative(loc.stateRoot,evidenceFile));
  const evidenceBytes=regularBytes(evidenceFile),evidence=JSON.parse(evidenceBytes.toString('utf8'));
  const checked=checkObservation(evidence,loc);
  if (selected && evidence.sources[0].captureId !== options.capture) fail('Observation belongs to another native capture');
  const receiptFile=options.serviceReceipt || checked.capture.serviceReceipt;
  if (!receiptFile) fail('confirm requires the owned service receipt retained by capture');
  const verified=await verifyOwnedService(loc,evidence,receiptFile),service=verified.service;
  if (JSON.stringify(service) !== JSON.stringify(checked.capture.service)) fail('Service changed after native capture; capture and inspect the current service');
  if (installationIdentity(options).key !== loc.installation.key) fail('Installation changed during first-open confirmation');
  for (const directory of [loc.stateRoot,path.dirname(loc.directory),loc.directory]) ensureDirectory(directory);
  const attempt='observation-'+crypto.randomUUID(),attemptDir=path.join(loc.directory,attempt);
  fs.mkdirSync(attemptDir);
  const files=[{role:'observation',name:'observation.json',bytes:evidenceBytes},...checked.files],evidenceFiles=[];
  for (const file of files) {
    const relative=path.join(attempt,file.name);
    fs.writeFileSync(path.join(loc.directory,relative),file.bytes,{flag:'wx'});
    evidenceFiles.push({role:file.role,file:relative,sha256:digest(file.bytes)});
  }
  if (fs.existsSync(loc.marker)) fs.writeFileSync(path.join(attemptDir,'previous-marker.json'),regularBytes(loc.marker),{flag:'wx'});
  const marker={schemaVersion:STATE_SCHEMA,status:'VISIBLE_CONFIRMED',validation:'NATIVE_CAPTURE_BOUND',installation:loc.installation,host:loc.host,
    taskId:evidence.taskId,observedAt:evidence.observedAt,observer:evidence.observer,url:evidence.url,
    recordedAt:new Date().toISOString(),placement:'right',observedTitle:evidence.observedTitle,service,evidenceFiles,
    visibilityBasis:'The caller inspected the actual current-task right pane in a retained native window capture. Capture is not image recognition or proof of semantic visibility.'};
  const temporary=path.join(loc.directory,'VISIBLE.'+crypto.randomUUID()+'.tmp');
  fs.writeFileSync(temporary,JSON.stringify(marker,null,2)+'\n',{flag:'wx'});
  if (!regularBytes(evidenceFile).equals(evidenceBytes)) fail('Native observation changed during confirmation');
  const current=checkObservation(evidence,loc);
  for(let i=0;i<checked.files.length;i++){
    if(!current.files[i].bytes.equals(checked.files[i].bytes)) fail('Native capture source or receipt changed during confirmation');
  }
  if(installationIdentity(options).key !== loc.installation.key) fail('Installation changed before first-open commit');
  verified.assertStable();
  fs.renameSync(temporary,loc.marker);
  return firstOpenStatus(options);
}
function cliOptions(argv) {
  const action=argv[0];
  if (!['status','guide','provided','capture','confirm'].includes(action)) fail('Usage: template-lab-first-open.mjs status|guide|provided|capture|confirm --host <stable-host-id> [--state-root <directory>]. guide/provided optionally use --service-receipt; provided requires --url <actual address sent>.');
  const routeArgs=['right-pane','current-preview','task-id'];
  const extras=action==='capture' ? ['task-id','service-receipt'] : action==='confirm' ? ['capture','evidence','service-receipt'] : action==='guide'?['service-receipt',...routeArgs]:action==='provided'?['url','service-receipt',...routeArgs]:action==='status'?routeArgs:[];
  const allowed=new Set(['host','state-root',...extras]),parsed={};
  for (let i=1;i<argv.length;i+=2) {
    const key=argv[i].replace(/^--/,'');
    if (!argv[i].startsWith('--') || !allowed.has(key) || !argv[i+1] || argv[i+1].startsWith('--') || Object.hasOwn(parsed,key)) fail('Unknown, duplicate or incomplete option: '+argv[i]);
    parsed[key]=argv[i+1];
  }
  return {action,options:{host:parsed.host,rightPane:parsed['right-pane'],currentPreview:parsed['current-preview'],stateRoot:parsed['state-root'],url:parsed.url,evidence:parsed.evidence,serviceReceipt:parsed['service-receipt'],
    taskId:parsed['task-id'],capture:parsed.capture}};
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const {action,options}=cliOptions(process.argv.slice(2));
    let result;
    if(action==='status')result=firstOpenStatus(options);
    else if(action==='guide'||action==='provided')result=await firstUseGuidance(options,{provided:action==='provided'});
    else if(action==='capture')result=await captureFirstOpen(options);
    else result=await confirmFirstOpen(options);
    console.log(JSON.stringify(result));
  } catch (error) { console.error(JSON.stringify({status:'FAILED',error:error.message})); process.exitCode=1; }
}
