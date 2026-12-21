#!/usr/bin/env node
import {assertCleanSourceReference} from '../packages/bip-support/lib/delivery-data-policy.mjs';
// Preview one verified delivery revision without changing the delivery directory.
// A delivery revision retains its loopback origin; each start receives a new URL path.
// Different deliveries do not share browser storage when a TCP port is reused.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {isSmartDelivery,workspaceFileLink,displayWorkspace} from '../packages/bip-support/lib/smart-delivery-presentation.mjs';
import {buildWorkBuddyPresentation, presentationWorkingDirectory,boundDeliveryHost} from '../packages/bip-support/lib/delivery-presentation.mjs';
import {readZip} from '../packages/core/src/zip-archive.mjs';
const invoked=process.argv[1]&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url));
if(invoked&&(process.argv.slice(2).includes('--help')||process.argv.slice(2).includes('-h'))){
 console.log(`Usage: node scripts/serve-delivery.mjs --delivery <directory> [options]
Preview one verified delivery revision on a loopback address.

  --delivery <directory>                    Required delivery directory
  --exported-html <file>                     Serve the exact verified exported HTML at the primary entry
  --expected-source-manifest-sha256 <sha256>  Pin the source manifest revision
  --handoff-sha256 <sha256>                    Offer the verified adjacent ZIP and offline HTML as downloads
  --expected-html-sha256 <sha256>             Pin the bound HTML; requires --exported-html
  --expected-split-manifest-sha256 <sha256>   Pin the final split-files manifest
  --host <workbuddy|kimi-code|qoder|smart-delivery>                   Bind the native presentation host
  --workspace-root <absolute directory>       Explicit display root for file links
  --expected-replica-receipt-sha256 <sha256>   Pin a reference replica receipt with its HTML SHA
  --host-cwd <absolute directory>            WorkBuddy task cwd; defaults to this CLI cwd
  --help, -h                                Show this help without opening a preview

Revision pins require the source SHA and exactly one HTML or split-files SHA.`);
 process.exit(0);
}
const {renderStaticHtmlSnapshot}=await import('../packages/bip-support/lib/static-html-delivery.mjs');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.md':'text/markdown; charset=utf-8'};
const safePath = name => typeof name==='string'&&name.length>0&&!name.startsWith('/')&&!name.includes('\\')&&!/[:\x00-\x1f\x7f]/.test(name)&&name.split('/').every(part=>part&&part!=='.'&&part!=='..');
function walk(root){
  const files=[];
  function visit(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const absolute=path.join(dir,entry.name),relative=path.relative(root,absolute).split(path.sep).join('/');if(entry.isSymbolicLink())throw Error('交付包含符号链接：'+relative);if(entry.isDirectory())visit(absolute);else if(entry.isFile())files.push(relative);else throw Error('交付包含无法预览的文件：'+relative);}}
  visit(root);return files.sort();
}
function readFile(root,relative){
  if(!safePath(relative))throw Error('清单路径无效：'+relative);
  let cursor=root;for(const part of relative.split('/')){cursor=path.join(cursor,part);const st=fs.lstatSync(cursor);if(st.isSymbolicLink())throw Error('交付包含符号链接：'+relative);}
  const fd=fs.openSync(cursor,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));try{if(!fs.fstatSync(fd).isFile())throw Error('清单成员不是普通文件：'+relative);return fs.readFileSync(fd);}finally{fs.closeSync(fd);}
}
function snapshot(root){
  const manifestBytes=readFile(root,'delivery-manifest.json');let manifest;
  try{manifest=JSON.parse(manifestBytes.toString('utf8'));}catch{throw Error('交付清单不是有效 JSON');}
  if(!Array.isArray(manifest.files)||!manifest.hashes||typeof manifest.hashes!=='object'||Array.isArray(manifest.hashes))throw Error('交付清单缺少文件及摘要');
  const files=manifest.files;if(!files.length||files.some(name=>!safePath(name)||['delivery-manifest.json','__status','__guard.js'].includes(name))||new Set(files).size!==files.length)throw Error('交付清单文件路径无效或重复');
  const hashKeys=Object.keys(manifest.hashes).sort(),expected=[...files].sort();if(JSON.stringify(hashKeys)!==JSON.stringify(expected))throw Error('交付清单的文件与摘要不一致');
  let entry='index.html';
  if(manifest.schemaVersion==='prototype-builder.split-files-export/v1'){
    if(!safePath(manifest.entryFile)||!manifest.entryFile.endsWith('.html'))throw Error('分离文件交付入口无效');
    entry=manifest.entryFile;
  }else if((manifest.platform==='pc'&&manifest.frame==='none')||(manifest.platform==='mobile'&&manifest.shell===false)){
    if(typeof manifest.entry!=='string'||!/^[A-Za-z0-9_-]+$/.test(manifest.entry))throw Error('交付入口与清单不一致');
    entry=manifest.entry+'.html';
  }
  if(!expected.includes(entry))throw Error('交付清单缺少入口页面：'+entry);
  const observed=walk(root);if(JSON.stringify(observed)!==JSON.stringify([...expected,'delivery-manifest.json'].sort()))throw Error('交付文件集合与清单不一致');
  const content=new Map();for(const name of expected){const digest=manifest.hashes[name];if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw Error('清单摘要无效：'+name);const bytes=readFile(root,name);if(sha(bytes)!==digest)throw Error('交付文件与清单不一致：'+name);content.set(name,bytes);}
  // One final manifest read also detects a concurrent rewrite during snapshot creation.
  if(!readFile(root,'delivery-manifest.json').equals(manifestBytes))throw Error('交付清单在读取期间发生变化');
  return {manifestBytes,manifestHash:sha(manifestBytes),entry,files:expected,hashes:manifest.hashes,content};
}
function replicaSnapshot(root,receiptSha,htmlSha){
  const manifestFile='receipt.json',entry='index.html',manifestBytes=readFile(root,manifestFile);
  const receipt=JSON.parse(manifestBytes),bytes=readFile(root,entry);
  if(sha(manifestBytes)!==receiptSha||receipt.version!==1||receipt.status!=='GENERATED_REPLAY_REQUIRED'||
    receipt.renderer!=='local-filter-edit-table/v1'||receipt.profile!==receipt.renderer||
    !['html','screenshot'].includes(receipt.source?.kind)||!/^[a-f0-9]{64}$/.test(receipt.reviewSha256)||
    !/^[a-f0-9]{64}$/.test(receipt.source.sha256)||receipt.htmlSha256!==htmlSha||sha(bytes)!==htmlSha)
    throw Error('Reference replica receipt or HTML binding mismatch');
  const snap={manifestFile,manifestBytes,manifestHash:receiptSha,entry,files:[entry],hashes:{[entry]:htmlSha},content:new Map([[entry,bytes]])};
  if(!stillCurrent(root,snap))throw Error('Reference replica snapshot changed or contains unexpected files');
  return snap;
}
function stillCurrent(root,snap){
  const manifestFile=snap.manifestFile||'delivery-manifest.json';
  try{if(!readFile(root,manifestFile).equals(snap.manifestBytes))return false;const names=walk(root);if(JSON.stringify(names)!==JSON.stringify([...snap.files,manifestFile].sort()))return false;for(const name of snap.files)if(sha(readFile(root,name))!==snap.hashes[name])return false;return readFile(root,manifestFile).equals(snap.manifestBytes);}catch{return false;}
}
const staleText='交付内容已发生变化，预览已停止。浏览器数据未删除；请从当前交付重新打开。';
const warning='预览数据保存在本浏览器和本交付版本的专属地址；从相同入口重开可按实际验证结果恢复。HTTP 预览与下载 HTML 的 file／内嵌入口使用独立存储，保存数据不会写入 HTML，也不会在这些入口间自动迁移。不同目录或版本不会自动继承旧数据；旧数据未删除。';
function privateStateDirectory(root,override){
  const directory=override?path.resolve(override):path.join(path.dirname(root),'.bip-delivery-preview');
  try{fs.mkdirSync(directory,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
  const info=fs.lstatSync(directory);if(info.isSymbolicLink()||!info.isDirectory()||(typeof process.getuid==='function'&&info.uid!==process.getuid())||(info.mode&0o077))throw Error('预览状态目录不安全；原浏览器数据未删除：'+directory);
  return directory;
}
function readState(file,id,manifestHash,root,hostname){
  if(!fs.existsSync(file))return null;
  const info=fs.lstatSync(file);if(info.isSymbolicLink()||!info.isFile()||(typeof process.getuid==='function'&&info.uid!==process.getuid())||(info.mode&0o077))throw Error('预览状态记录不安全；原浏览器数据未删除');
  let value;try{value=JSON.parse(fs.readFileSync(file,'utf8'));}catch{throw Error('预览状态记录损坏或正在建立；原浏览器数据未删除，请检查后重试');}
  if(value.version!==1||value.identity!==id||value.manifestSha256!==manifestHash||value.delivery!==root||value.hostname!==hostname||!Number.isInteger(value.port)||value.port<1||value.port>65535)throw Error('预览状态记录不匹配；原浏览器数据未删除');
  return value;
}

function bindExportedHtml(snap, exportedHtml) {
  if (!exportedHtml) return null;
  const html=path.resolve(exportedHtml), sidecar=html+'.export.json';
  function plain(file) {
    const info=fs.lstatSync(file);
    if(!info.isFile()||info.isSymbolicLink())throw Error('导出绑定必须是普通文件：'+file);
    return fs.readFileSync(file);
  }
  const htmlBytes=plain(html),sidecarBytes=plain(sidecar);
  let metadata;try{metadata=JSON.parse(sidecarBytes);}catch{throw Error('导出绑定清单不是有效 JSON');}
  if(metadata.schemaVersion!=='prototype-builder.static-html-export/v1'||metadata.status!=='EXPORTED_STATIC_HTML'||
    metadata.output!==path.basename(html)||metadata.outputBytes!==htmlBytes.length||metadata.outputSha256!==sha(htmlBytes)||
    metadata.sourceManifestSha256!==snap.manifestHash||metadata.sourceEntry!==snap.entry)
    throw Error('单 HTML 与当前交付的导出绑定不一致');
  const rendered=renderStaticHtmlSnapshot({manifest:JSON.parse(snap.manifestBytes),manifestSha256:snap.manifestHash,entry:snap.entry,content:snap.content});
  if(!rendered.equals(htmlBytes))throw Error('单 HTML 不等于当前正式渲染与交付字节');
  // Keep the verified body private; public receipts contain metadata only.
  return {metadata:{html,htmlSha256:sha(htmlBytes),exportManifest:sidecar,exportManifestSha256:sha(sidecarBytes),
    sourceManifestSha256:snap.manifestHash,status:'VERIFIED_BYTES_ONLY'},bytes:htmlBytes};
}
function exportStillCurrent(binding) {
  if(!binding)return true;
  try {
    for(const [file,expected]of [[binding.html,binding.htmlSha256],[binding.exportManifest,binding.exportManifestSha256]]){
      const info=fs.lstatSync(file);
      if(!info.isFile()||info.isSymbolicLink()||sha(fs.readFileSync(file))!==expected)return false;
    }
    return true;
  }catch{return false;}
}
// Read the original qualification from the digest-pinned archive; service readiness
// never upgrades production, coverage, offline checks or native acceptance.
function boundHandoffQualification(bytes,{html,htmlSha256,sourceManifestSha256,archive,nativeDelivery}) {
  const entries=new Map(readZip(bytes).entries.map(row=>[row.name,row.content]));
  const inventory=JSON.parse(entries.get('资料清单.json')||'null');
  const report=JSON.parse(entries.get('验收回执/pipeline-report.json')||'null');
  if(inventory?.schemaVersion!=='prototype-builder.delivery-bundle/v1'||!Array.isArray(inventory.files)||
    inventory.files.length+1!==entries.size||new Set(inventory.files.map(row=>row.name)).size!==inventory.files.length||
    inventory.files.some(row=>!entries.has(row.name)||row.sha256!==sha(entries.get(row.name))||row.bytes!==entries.get(row.name).length)||
    inventory.entry!==path.basename(html)||!entries.has(inventory.entry)||sha(entries.get(inventory.entry))!==htmlSha256||
    report?.schemaVersion!=='prototype-builder.delivery-pipeline/v1'||report.exitCode!==0||report.format!=='single-html'||
    report.export?.html!==html||report.export?.sha256!==htmlSha256||report.export?.sourceManifestSha256!==sourceManifestSha256||
    report.handoffPackagePath!==archive||inventory.originalStatus!==report.status||
    !((report.status==='ARTIFACTS_READY'&&report.exportPermission==='FULL_VERIFIED_EXPORT')||
      (report.status==='PREVIEW_READY'&&report.exportPermission==='EXISTING_PARTIAL_PREVIEW_EXPORT')))
    throw Error('Handoff archive does not bind this verified HTML and original pipeline qualification');
  const boundJSON=(name,reference)=>{
    const body=entries.get('验收回执/'+name+'.json');
    if(!body||!reference?.path||!path.isAbsolute(reference.path)||sha(body)!==reference.sha256)
      throw Error('Handoff archive is missing or differs from its bound '+name+' receipt');
    return JSON.parse(body);
  };
  const receipt=boundJSON('produce',report.production?.receipt);
  const verification=boundJSON('verification',report.verification?.file);
  boundJSON('delivery-manifest',verification.target?.manifest);
  boundJSON('browser',verification.browser?.report);
  if(!['PASS','NOT_RUN'].includes(report.offline?.status))throw Error('Handoff archive has no valid original offline qualification');
  if(report.offline.status!=='NOT_RUN'){
    const offline=boundJSON('offline',report.offline.report);
    if(offline.status!==report.offline.status)throw Error('Handoff archive offline qualification differs');
  }
  const delivery=report.options?.delivery,matched=verification.matchedReceipt,production=report.production.receipt;
  const permission=verification.fullDeliveryExport?.eligible===true&&verification.exitCode===0?'FULL_VERIFIED_EXPORT':
    report.options?.partialPreview===true&&verification.partialPreviewExport?.eligible===true&&verification.exitCode===1?'EXISTING_PARTIAL_PREVIEW_EXPORT':null;
  const noBlockers=Array.isArray(receipt.executionBlockers)&&receipt.executionBlockers.length===0;
  const fullReceipt=receipt.status==='PASS'&&receipt.requirementAttestation?.delivered==='FULL'&&
    Array.isArray(receipt.incompleteReasons)&&receipt.incompleteReasons.length===0&&noBlockers;
  const partialReceipt=receipt.status==='INCOMPLETE'&&receipt.requirementAttestation?.delivered==='PARTIAL'&&
    receipt.partialPreview?.status==='READY'&&Array.isArray(receipt.incompleteReasons)&&receipt.incompleteReasons.length===1&&
    receipt.incompleteReasons[0]?.code==='PARTIAL_PROTOTYPE_PREVIEW'&&noBlockers;
  if(!delivery||fs.realpathSync(delivery)!==nativeDelivery||
    verification.target?.manifest?.path!==path.join(delivery,'delivery-manifest.json')||
    verification.target.manifest.sha256!==sourceManifestSha256||
    verification.schemaVersion!=='prototype-builder.verification-report/v1'||verification.target?.delivery!==delivery||
    verification.exitCode!==report.verification.exitCode||permission!==report.exportPermission||
    !(permission==='FULL_VERIFIED_EXPORT'?fullReceipt:partialReceipt)||
    !verification.browser?.aggregateReport?.path||!/^[a-f0-9]{64}$/.test(verification.browser.aggregateReport.sha256||'')||
    matched?.path!==production.path||matched?.sha256!==production.sha256||
    receipt.schemaVersion!=='prototype-builder.produce-receipt/v1'||receipt.receiptFile!==production.path||
    receipt.work!==path.dirname(production.path)||receipt.output!==delivery||receipt.manifestSha256!==sourceManifestSha256||
    !receipt.runId||inventory.runId!==receipt.runId||receipt.runId!==matched.runId||receipt.runId!==report.production.summary?.runId||
    receipt.status!==report.production.summary?.receiptStatus||
    JSON.stringify(inventory.requirementAttestation??null)!==JSON.stringify(receipt.requirementAttestation??null))
    throw Error('Handoff archive production, verification or FULL/PARTIAL qualification conflicts');
  return {status:report.status,productionStatus:receipt.status,
    exportPermission:report.exportPermission,offline:report.offline?.status||'NOT_RUN',
    requirementAttestation:inventory.requirementAttestation??null,
    unimplementedCount:receipt.partialPreview?.count??null,
    nativeAcceptance:report.nativeAcceptance||'NOT_RUN',milestonesRegistered:report.milestonesRegistered===true};
}

function downloadsStillCurrent(downloads) {
  try{return [...downloads.values()].every(row=>sha(readFile(path.dirname(row.file),path.basename(row.file)))===row.sha256);}
  catch{return false;}
}

function validateExpectedRevisionOptions(options) {
  if(options.expectedReplicaReceiptSha256!==undefined){
    if(!/^[a-f0-9]{64}$/.test(options.expectedReplicaReceiptSha256)||!/^[a-f0-9]{64}$/.test(options.expectedHtmlSha256||'')||
      options.exportedHtml||options.expectedSplitManifestSha256||options.expectedSourceManifestSha256)throw Error('Replica preview requires its receipt SHA and HTML SHA only');
    return true;
  }
  const fields=['expectedSourceManifestSha256','expectedHtmlSha256','expectedSplitManifestSha256'];
  if(!fields.some(key=>options[key]!==undefined))return false;
  for(const key of fields)if(options[key]!==undefined&&
    (typeof options[key]!=='string'||!/^[a-f0-9]{64}$/.test(options[key])))throw Error('预期版本摘要必须为小写 SHA-256：'+key);
  if(!options.expectedSourceManifestSha256||
    Boolean(options.expectedHtmlSha256)===Boolean(options.expectedSplitManifestSha256))
    throw Error('预期版本必须同时提供来源清单摘要和唯一一种 HTML／分离清单摘要');
  if(options.expectedHtmlSha256&&!options.exportedHtml)throw Error('预期 HTML 摘要需要 --exported-html');
  if(options.expectedSplitManifestSha256&&options.exportedHtml)throw Error('分离清单的预期版本不能绑定单 HTML');
  return true;
}
function assertExpectedRevision(snap,exportedArtifact,options) {
  if(!validateExpectedRevisionOptions(options))return;
  let sourceManifestSha256=snap.manifestHash;
  if(options.expectedSplitManifestSha256){
    const manifest=JSON.parse(snap.manifestBytes);
    if(manifest.schemaVersion!=='prototype-builder.split-files-export/v1')throw Error('预期分离清单要求最终 split-files 目录');
    const source=manifest.sourceManifestFile;
    if(manifest.deliveryDataPolicy?.mode==='clean')assertCleanSourceReference(manifest,snap.content);
    else if(!safePath(source)||!snap.content.has(source)||
      sha(snap.content.get(source))!==manifest.sourceManifestSha256)
      throw Error('分离交付的来源清单与保留字节不一致');
    sourceManifestSha256=manifest.sourceManifestSha256;
  }
  if(sourceManifestSha256!==options.expectedSourceManifestSha256)
    throw Error('来源清单不再是呈现计划已验证版本；请重新验证并生成呈现计划');
  if(options.expectedHtmlSha256&&exportedArtifact?.htmlSha256!==options.expectedHtmlSha256)
    throw Error('单 HTML 不再是呈现计划已验证版本；请重新验证并生成呈现计划');
  if(options.expectedSplitManifestSha256&&snap.manifestHash!==options.expectedSplitManifestSha256)
    throw Error('分离清单不再是呈现计划已验证版本；请重新验证并生成呈现计划');
}

function presentationContext({host, hostCwd, workspaceRoot} = {}) {
  if(workspaceRoot!==undefined)displayWorkspace(workspaceRoot);
  if(isSmartDelivery(host)){
    if(hostCwd!==undefined)throw Error('Use --workspace-root for the displayed workspace');
    return {host:'smart-delivery',cwd:null};
  }
  const selected = host == null ? null : String(host).toLowerCase();
  if (selected !== null && !['workbuddy','kimi-code','qoder'].includes(selected)) throw Error('预览宿主仅支持 workbuddy、kimi-code 或 qoder');
  if (hostCwd !== undefined && selected !== 'workbuddy') throw Error('--host-cwd 仅用于 --host workbuddy');
  return {host:selected, cwd:selected === 'workbuddy' ? presentationWorkingDirectory(hostCwd) : null};
}

export function parseDeliveryPreviewOptions(args) {
  const options={},fields=new Map([
    ['--delivery','directory'],['--exported-html','exportedHtml'],
    ['--expected-source-manifest-sha256','expectedSourceManifestSha256'],
    ['--expected-html-sha256','expectedHtmlSha256'],['--handoff-sha256','handoffSha256'],
    ['--expected-split-manifest-sha256','expectedSplitManifestSha256'],
    ['--host','host'],['--host-cwd','hostCwd'],['--workspace-root','workspaceRoot'],['--expected-replica-receipt-sha256','expectedReplicaReceiptSha256']
  ]);
  for(let i=0;i<args.length;i++){
    const key=fields.get(args[i]);
    if(!key||Object.hasOwn(options,key)||!args[i+1]||args[i+1].startsWith('--'))
      throw Error('用法：node scripts/serve-delivery.mjs --delivery <交付目录> [--exported-html <绑定的单HTML>] [--expected-source-manifest-sha256 <来源SHA> (--expected-html-sha256 <HTML SHA>|--expected-split-manifest-sha256 <分离清单SHA>)]');
    options[key]=args[++i];
  }
  if(!options.directory)throw Error('必须提供 --delivery');
  validateExpectedRevisionOptions(options);
  presentationContext(options);
  return options;
}

export async function startDeliveryServer(directory,{port=0,stateDir,exportedHtml,
  expectedSourceManifestSha256,expectedHtmlSha256,expectedSplitManifestSha256,expectedReplicaReceiptSha256,handoffSha256,host,hostCwd,workspaceRoot}={}){
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('端口必须为 0–65535 的整数');
  const {deliveryCompleteness}=await import('../packages/bip-support/lib/delivery-completeness.mjs');
  const presentation=presentationContext({host,hostCwd,workspaceRoot});
  if(presentation.cwd){
    let directory;try{directory=fs.statSync(presentation.cwd);}catch{}
    if(!directory?.isDirectory())throw Error('WorkBuddy presentation cwd must be an existing host task directory');
  }
  const expectations={exportedHtml,expectedSourceManifestSha256,expectedHtmlSha256,expectedSplitManifestSha256,expectedReplicaReceiptSha256};
  const pinned=validateExpectedRevisionOptions(expectations);
  if(isSmartDelivery(host)&&!pinned)throw Error('Smart delivery preview requires the completed artifact revision pins');
  const root=fs.realpathSync(directory);if(!fs.statSync(root).isDirectory())throw Error('交付路径不是目录');
  const snap=expectedReplicaReceiptSha256?replicaSnapshot(root,expectedReplicaReceiptSha256,expectedHtmlSha256):snapshot(root);
  const boundExport=bindExportedHtml(snap,exportedHtml),exportedArtifact=boundExport?.metadata??null;
  if(!expectedReplicaReceiptSha256)assertExpectedRevision(snap,exportedArtifact,expectations);
  const entry=exportedArtifact?'__exported.html':snap.entry;
  if(exportedArtifact&&snap.files.includes(entry))throw Error('单 HTML 预览入口与交付成员冲突：'+entry);
  const servedArtifact=exportedArtifact
    ?{format:'single-html',path:exportedArtifact.html,sha256:exportedArtifact.htmlSha256,bytes:boundExport.bytes.length}
    :expectedReplicaReceiptSha256?{format:'single-html',path:path.join(root,entry),sha256:expectedHtmlSha256,bytes:snap.content.get(entry).length}:null;
  // Only offer the two named outputs of this verified single-HTML export.
  const downloads=new Map();let qualification=null;
  if(handoffSha256!==undefined){
    if(!boundExport||!expectedHtmlSha256||!expectedSourceManifestSha256||!/^[a-f0-9]{64}$/.test(handoffSha256))
      throw Error('Handoff downloads require the verified HTML, source manifest and ZIP digests');
    const html=servedArtifact.path,matches=[];
    // Locate by the requested digest. Retain support for historical partial ZIPs
    // whose filename said complete, but always disclose their original status.
    for(const suffix of ['-部分预览.zip','-完整交付.zip']){
      const file=html.slice(0,-5)+suffix;
      if(!fs.existsSync(file))continue;
      const body=readFile(path.dirname(file),path.basename(file));
      if(sha(body)===handoffSha256)matches.push({archive:file,bytes:body});
    }
    if(matches.length!==1)throw Error('Published handoff ZIP differs from the verified archive or is ambiguous');
    const {archive,bytes}=matches[0];
    qualification=boundHandoffQualification(bytes,{html,htmlSha256:servedArtifact.sha256,sourceManifestSha256:expectedSourceManifestSha256,archive,nativeDelivery:root});
    downloads.set('__download__/prototype.html',{file:html,bytes:boundExport.bytes,sha256:servedArtifact.sha256,type:'text/html; charset=utf-8',label:'下载离线 HTML'});
    downloads.set('__download__/handoff.zip',{file:archive,bytes,sha256:handoffSha256,type:'application/zip',label:deliveryCompleteness(qualification.exportPermission).downloadLabel});
    for(const name of downloads.keys())if(snap.files.includes(name))throw Error('Download path overlaps the delivery manifest');
  }
  const workspaceFile=isSmartDelivery(host)&&servedArtifact?workspaceFileLink(workspaceRoot,servedArtifact.path,servedArtifact.sha256):null;
  const identity=sha(Buffer.from(root+'\0'+snap.manifestHash)),hostname='bip-'+identity.slice(0,32)+'.localhost';
  const stateRoot=privateStateDirectory(root,stateDir),stateFile=path.join(stateRoot,identity+'.json'),prior=readState(stateFile,identity,snap.manifestHash,root,hostname);
  const token=crypto.randomBytes(16).toString('hex'),prefix='/'+token+'/';let stale=false;
  const server=http.createServer((request,response)=>{
    const headers={'Cache-Control':'no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
    if(!['GET','HEAD'].includes(request.method||'')){response.writeHead(405,headers).end();return;}
    const host=request.headers.host||'';if(host!==hostname+':'+server.address().port){response.writeHead(404,headers).end('not found');return;}
    const raw=(request.url||'/').split('?')[0];let pathname;try{pathname=decodeURIComponent(raw);}catch{response.writeHead(400,headers).end('bad request');return;}
    if(!pathname.startsWith(prefix)){response.writeHead(404,headers).end('not found');return;}
    const relative=pathname.slice(prefix.length);if(relative&& !safePath(relative)){response.writeHead(403,headers).end('forbidden');return;}
    const needsCheck=downloads.has(relative)||relative==='__status'||!relative||path.extname(relative).toLowerCase()==='.html';
    if(!stale&&needsCheck&&(!stillCurrent(root,snap)||!exportStillCurrent(exportedArtifact)||!downloadsStillCurrent(downloads)))stale=true;
    if(stale){response.writeHead(409,{...headers,'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><meta charset="utf-8"><title>预览已停止</title><p>'+staleText+'</p>');return;}
    const download=downloads.get(relative);
    if(download){
      const filename=encodeURIComponent(path.basename(download.file)).replace(/['()*]/g,ch=>'%'+ch.charCodeAt(0).toString(16).toUpperCase());
      response.writeHead(200,{...headers,'Content-Type':download.type,'Content-Disposition':"attachment; filename*=UTF-8''"+filename,
        'Content-Length':download.bytes.length}).end(request.method==='HEAD'?'':download.bytes);return;
    }
    if((relative===''||relative==='index.html')&&entry!=='index.html'){const query=(request.url||'').includes('?')?'?'+request.url.split('?').slice(1).join('?'):'';response.writeHead(302,{...headers,Location:prefix+entry+query}).end();return;}
    if(relative==='__status'){response.writeHead(204,headers).end();return;}
    const name=relative||'index.html',bytes=exportedArtifact&&name===entry?boundExport.bytes:
      !expectedReplicaReceiptSha256&&name==='delivery-manifest.json'?snap.manifestBytes:snap.content.get(name);
    if(!bytes){response.writeHead(404,headers).end('not found');return;}
    response.writeHead(200,{...headers,'Content-Type':mime[path.extname(name).toLowerCase()]||'application/octet-stream'}).end(request.method==='HEAD'?'':bytes);
  });
  try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(prior?.port||port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});});}
  catch(error){if(error.code==='EADDRINUSE'&&prior)throw Error('原预览端口 '+prior.port+' 已被占用，未切换地址也未删除浏览器数据；请释放该端口后重试');throw error;}
  if(!prior){
    const record={version:1,identity,delivery:root,manifestSha256:snap.manifestHash,hostname,port:server.address().port};
    const staging=path.join(stateRoot,'.'+identity+'.'+crypto.randomBytes(12).toString('hex')+'.tmp');
    try{const fd=fs.openSync(staging,'wx',0o600);try{fs.writeFileSync(fd,JSON.stringify(record)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.linkSync(staging,stateFile);const dir=fs.openSync(stateRoot,'r');try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}}
    catch(error){await new Promise(resolve=>server.close(resolve));if(error.code==='EEXIST')throw Error('相同交付的预览地址正在建立；原数据未删除，请稍后重试');throw error;}
    finally{try{fs.unlinkSync(staging);}catch{}}
  }
  const url=`http://${hostname}:${server.address().port}${prefix}${entry}`;
  const manifest=JSON.parse(snap.manifestBytes);
  const workbuddyPresentation=presentation.host==='workbuddy'?buildWorkBuddyPresentation({href:url,cwd:presentation.cwd}):null;
  const smart=isSmartDelivery(host);
  const previewLabel='系统浏览器预览（服务运行期间）';
  const downloadEntries=[...downloads.entries()].map(([route,row])=>({label:row.label,href:new URL(route,url).href,
    path:row.file,sha256:row.sha256,bytes:row.bytes.length}));
  const downloadLinks=downloadEntries.length?{scope:'live-session',entries:downloadEntries,
    markdown:downloadEntries.map(row=>'['+row.label+']('+row.href+')').join(' · ')}:null;
  const normalEntry={
    schemaVersion:'prototype-builder.normal-entry/v1',status:'PENDING_NATIVE_VERIFICATION',
    kind:'bound-delivery-preview',label:smart?previewLabel:'打开原型（本机交互预览）',href:url,
    markdown:'['+(smart?previewLabel:'打开原型（本机交互预览）')+']('+url+')',
    binding:{delivery:root,manifestSha256:expectedReplicaReceiptSha256?null:snap.manifestHash,identity,
      ...(expectedReplicaReceiptSha256?{replicaReceiptSha256:expectedReplicaReceiptSha256}:{}),
      sourceManifestSha256:expectedReplicaReceiptSha256?null:expectedSourceManifestSha256??exportedArtifact?.sourceManifestSha256??
        (manifest.schemaVersion==='prototype-builder.split-files-export/v1'?null:snap.manifestHash),
      exportedHtmlSha256:servedArtifact?.sha256??null,servedEntry:entry},
    servedArtifact,
    ...(smart?{host:'smart-delivery',workspaceFile,browserPreview:{
      label:previewLabel,href:url,scope:'live-session',destination:'UNOBSERVED',
      markdown:[`[${previewLabel}](${url})`,workspaceFile?.markdown].filter(Boolean).join(' · ')
    }}:{}),
    ...(workbuddyPresentation?{presentation:{workbuddy:workbuddyPresentation}}:{}),
    storage:{kind:'browser-origin',origin:new URL(url).origin,sharedWithOfflineFile:false},
    ...(downloadLinks?{downloadLinks}:{}),
    offlineDownload:servedArtifact
      ? {label:'下载离线 HTML（独立存储）',path:servedArtifact.path,sha256:servedArtifact.sha256}
      : null,
    reply:smart ? 'For the final delivery, share the verified handoffPackage.finalReply.markdown. For a reference replica, share workspaceFile.markdown. Use browserPreview.markdown only during the running session.' : (workbuddyPresentation
      ? 'Provide this exact href as an access link with its actually observed destination. Do not describe an ordinary URL as a reusable right-pane entry; retain the separate native reopenEntry observation. '
      : 'Use this exact href as the first clickable primary preview in the latest reply. Keep any offline file download separate; do not replace this preview with a file card or a code-formatted URL. ')+
      (servedArtifact?'This entry serves the exact verified standalone HTML bytes; direct source-directory pages are different artifacts.'
        :'This is a directory preview with no standalone HTML artifact bound; do not use it as evidence for a different registered HTML.')+
      (presentation.host==='workbuddy'?' Execute normalEntry.presentation.workbuddy.toolCall unchanged as the last presentation call. Verify resultExpectation; offline HTML and Markdown are chat download links only. A queued/previewed response is not native acceptance.':''),
    reopen:{status:'NOT_RUN',...(workbuddyPresentation?{entry:workbuddyPresentation.reopenEntry}:{}),
      required:['close-business-tab',workbuddyPresentation?'click-observed-native-entry':'click-latest-reply-primary-entry','same-native-host-and-delivery','saved-values-restored']},
    lifetime:'Keep this service alive while using this entry. Restarting the same revision reuses its origin but issues a new URL path; the old href is not a permanent link. Retain the old result and verify any replacement entry.',
    nativeAcceptance:'NOT_RUN'
  };
  const finalReply=boundDeliveryHost(presentation.host)&&exportedArtifact?qualification&&downloadEntries.length===2?{
    status:'READY_TO_SHARE',
    nextAction:'下一条可见消息立即原样发送本 finalReply.markdown，并在最终回复保留三个可点击入口。然后再执行右侧呈现和本次要求的原生检查。仅说“已在右侧打开”、列出文件名或 present_files 成功回执，均不能替代分享链接。保持原 FULL/PARTIAL、离线和原生资格；分享链接不是原生验收通过。',
    scope:'live-session',
    markdown:deliveryCompleteness(qualification.exportPermission,qualification).disclosure+normalEntry.markdown+'\n\n'+downloadLinks.markdown+'\n\n以上链接在本次预览服务运行期间有效；下载后的 HTML 和资料包可离线使用。',
    qualification,preview:{href:url,markdown:normalEntry.markdown,sha256:servedArtifact.sha256,destination:'UNOBSERVED'},
    downloadLinks,lifetime:normalEntry.lifetime,nativeAcceptance:'NOT_RUN',milestonesRegistered:false
  }:{
    status:'HANDOFF_BINDING_REQUIRED',markdown:null,nativeAcceptance:'NOT_RUN',milestonesRegistered:false,
    nextAction:'This service is only a preview. Use the completed deliver receipt and its digest-pinned presentation.preview.command to bind both verified offline files; do not invent download links or reuse a local file URI as the native preview.'
  }:null;
  if(finalReply)normalEntry.reply='Use this service finalReply.markdown only when READY_TO_SHARE. '+normalEntry.reply;
  return {server,url,root,manifestSha256:normalEntry.binding.manifestSha256,identity,stateFile,token,port:server.address().port,restoredOrigin:!!prior,exportedArtifact,normalEntry,...(finalReply?{finalReply}:{}),nativeAcceptance:'NOT_RUN'};
}
if(invoked){
 try{const options=parseDeliveryPreviewOptions(process.argv.slice(2));const result=await startDeliveryServer(options.directory,options);console.log(JSON.stringify({...(result.finalReply?{finalReply:result.finalReply}:{}),deliveryPreview:result.url,delivery:result.root,manifestSha256:result.manifestSha256,identity:result.identity,stateFile:result.stateFile,restoredOrigin:result.restoredOrigin,exportedArtifact:result.exportedArtifact,normalEntry:result.normalEntry,nativeAcceptance:result.nativeAcceptance,storageNotice:warning,stop:'Ctrl+C'}));}catch(error){console.error('无法启动交付预览：'+error.message);process.exitCode=1;}
}
