import {deliveryDataPolicy,assertCleanSourceReference,assertCleanPublicFiles,publicAttestation,addCleanBundleDocuments} from './delivery-data-policy.mjs';
// Package already verified prototype bytes and archive-relative guides.
// No prototype rendering, review or acceptance happens here.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {deflateRawSync} from 'node:zlib';
import {encodeZip,readZip} from '../../core/src/zip-archive.mjs';
import {readBusinessObjectRequirementsDelivery} from './mdf-business-object-document.mjs';
import {verifyDeliveryDocuments} from './delivery-documents.mjs';
import {snapshotPipelineExport,assertCurrentVerificationReport,buildDeliveryIdentity} from './delivery-pipeline.mjs';
import {workspaceFileLink,displayWorkspace} from './smart-delivery-presentation.mjs';
import {deliveryCompleteness} from './delivery-completeness.mjs';
import {deliveryWorkflowObligations} from './workflow-obligations.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const requireValue=(condition,message)=>{if(!condition)throw Error('DELIVERY_BUNDLE: '+message);};
const within=(root,file)=>file===root||file.startsWith(root+path.sep);
const safe=name=>typeof name==='string'&&name.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[\\:\x00-\x1f]/u.test(p));
function readBound(file,expected){
  requireValue(fs.lstatSync(file).isFile(),'not a regular file: '+file);
  const bytes=fs.readFileSync(file);
  requireValue(expected===sha(bytes),'file bytes differ: '+file);
  return bytes;
}

// HTML alone cannot satisfy the complete-materials reply contract.
export function handoffReply(bundle,prototypeFile){
  requireValue(bundle?.status==='BUNDLE_READY'&&bundle.sha256,'verified complete bundle required for the final reply');
  if(!bundle.workspaceFile)return {status:'WORKSPACE_LINK_REQUIRED',markdown:null,archivePath:bundle.path};
  requireValue(bundle.workspaceFile.sha256===bundle.sha256&&bundle.workspaceFile.href?.toLowerCase().endsWith('.zip'),'download link must bind the complete ZIP');
  const links=[bundle.workspaceFile.markdown];
  if(prototypeFile)links.push(prototypeFile.markdown);
  const completeness=deliveryCompleteness(bundle.qualification?.exportPermission,bundle.qualification);
  return {status:'READY_TO_SHARE',markdown:completeness.disclosure+links.join(' · '),
    ...(bundle.qualification?{qualification:bundle.qualification}:{}),
    nextAction:'Send finalReply.markdown unchanged. Every supplementary file reference must reuse the exact verified Markdown links or use plain descriptive labels without paths or file extensions. Never output bare filenames, relative paths or raw absolute paths, including in code formatting: the host may turn them into links resolved against another workspace. These links open file viewing or downloading; native business visibility, storage and reopening remain unverified.'};
}

export function verifyArchiveSources(archive,inputs){
  const restored=readZip(archive);
  requireValue(restored.entryCount===inputs.length,'ZIP member count changed');
  for(const [i,member] of restored.entries.entries()){
    const src=inputs[i];
    requireValue(member.name===src.name&&member.content.equals(src.file?readBound(src.file,src.sha256):src.content),'archived bytes differ: '+member.name);
  }
  return restored.sha256;
}

export function mobileHandoffPaths(delivery){
  const base=path.resolve(delivery);
  return {archive:base+'-完整交付.zip',binding:base+'-完整交付.zip.handoff.json',report:base+'-验收报告.json'};
}

// Older produce runs published their receipt location in the hash-bound AI guide.
// Treat it only as a locator. Match the run, output, manifest and guide bytes before use.
export function mobileReceiptForDelivery(delivery){
  delivery=fs.realpathSync(delivery);
  const docs=delivery+'.docs';
  if(!fs.existsSync(docs))return null;
  const manifestSha=sha(fs.readFileSync(path.join(delivery,'delivery-manifest.json')));
  const matches=[];
  for(const item of fs.readdirSync(docs,{withFileTypes:true})){
    if(!item.isDirectory()||!/^run-[A-Za-z0-9._-]+$/.test(item.name))continue;
    const guide=path.join(docs,item.name,'AI接手说明.md');
    if(!fs.existsSync(guide)||!fs.lstatSync(guide).isFile())continue;
    const bytes=fs.readFileSync(guide);
    const locator=/^- 构建回执：`[A-Z_]+`；`([^`\r\n]+\/receipt\.json)`$/m.exec(bytes.toString());
    if(!locator||path.isAbsolute(locator[1]))continue;
    const file=path.resolve(path.dirname(guide),locator[1]);
    if(path.basename(path.dirname(file))!==item.name||!fs.existsSync(file)||!fs.lstatSync(file).isFile())continue;
    const receipt=JSON.parse(fs.readFileSync(file)),project=path.dirname(path.dirname(path.dirname(file)));
    if(receipt.schemaVersion==='prototype-builder.produce-receipt/v1'&&receipt.runId===item.name&&
       receipt.receiptFile===file&&receipt.work===path.dirname(file)&&receipt.output===delivery&&receipt.manifestSha256===manifestSha&&
       receipt.documents?.files?.some(d=>path.resolve(project,d.path)===guide&&d.sha256===sha(bytes)))matches.push(file);
  }
  requireValue(matches.length<=1,'ambiguous production receipts; select the exact produce receipt');
  return matches[0]??null;
}

function readPin(file){
  if(!fs.existsSync(file))return null;
  requireValue(fs.lstatSync(file).isFile(),'invalid handoff binding: '+file);
  const pin=JSON.parse(fs.readFileSync(file));
  requireValue(pin.schemaVersion==='prototype-builder.mobile-handoff/v1'&&path.isAbsolute(pin.path)&&
    (pin.portableDocumentsVersion===undefined||pin.portableDocumentsVersion===portableDocumentsVersion)&&
    path.isAbsolute(pin.reportFile)&&/^[a-f0-9]{64}$/.test(pin.sha256),'invalid handoff binding: '+file);
  return pin;
}

export function publishedMobileHandoff(delivery){
  const pin=readPin(mobileHandoffPaths(delivery).binding);
  if(!pin)return null;
  readBound(pin.reportFile,pin.reportSha256);
  return pin;
}

function publishOnce(file,bytes){
  const tmp=path.join(path.dirname(file),'.handoff-'+randomUUID()+'.tmp');
  fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600});
  try{requireValue(fs.readFileSync(tmp).equals(bytes),'written publication differs: '+file);fs.linkSync(tmp,file);}
  catch(error){if(error.code!=='EEXIST')throw error;return false;}
  finally{fs.rmSync(tmp,{force:true});}
  return true;
}

// Archive-relative guides are derived packaging documents. Keep their signed
// originals as separate members; never rewrite receipts or prototype bytes.
const portableDocumentsVersion='prototype-builder.portable-documents/v1';
const linkPath=name=>name.split('/').map(part=>encodeURIComponent(part).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())).join('/');
const htmlText=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
function addPortableDocuments(members,{entry,adaptDelivery,originalStatus,attestation}){
  let navigation='交付导航.html',suffix=2;
  while(members.has(navigation))navigation='交付导航 ('+(suffix++)+').html';
  const targets=new Set(),adapted=[];
  function target(name){
    requireValue(safe(name)&&(members.has(name)||name===navigation||name==='资料清单.json'),'missing portable document target: '+name);
    targets.add(name);return linkPath(name);
  }
  const mdLink=(name,label)=>'['+String(label).replace(/[\\[\]]/g,'\\$&')+']('+target(name)+')';
  const htmlLink=(name,label)=>'<a href="'+target(name)+'">'+htmlText(label)+'</a>';
  function derive(name,content){
    const source=members.get(name),originalName='验收回执/原始说明/'+name;
    requireValue(source&&!members.has(originalName),'missing or conflicting original document: '+name);
    members.set(originalName,{...source,name:originalName});
    const bytes=Buffer.from(content);
    members.set(name,{name,sha256:sha(bytes),content:bytes});
    adapted.push({name,sha256:sha(bytes),original:{name:originalName,sha256:source.sha256}});
  }
  // These targets are actual bound members by the time the guides are rendered.
  const originalGuide='验收回执/原始说明/AI接手说明.md';
  const originalDelivery=adaptDelivery?'验收回执/原始说明/DELIVERY.md':'DELIVERY.md';
  const declared=attestation?.delivered??'NOT_VERIFIED';
  const qualification='需求完成声明：'+declared+'；原始产线状态：'+originalStatus+'。打包、摘要与链接核对不改变原资格，也不代表重新完成业务或原生验收。';
  const receiptNames=[...members.keys()].filter(name=>name.startsWith('验收回执/')&&name.endsWith('.json'));
  const receiptLines=receiptNames.map(name=>'- '+mdLink(name,path.posix.basename(name))).join('\n');
  // Reserve only the exact original members that derive() will add below.
  const originalLink=(name,label)=>{
    requireValue(name===originalGuide||(adaptDelivery&&name===originalDelivery),'unexpected original guide');
    targets.add(name);return '['+label+']('+linkPath(name)+')';
  };
  if(adaptDelivery){
    const objects=[...members.keys()].filter(name=>name.startsWith('business-object-requirements/')&&name.endsWith('.md'));
    derive('DELIVERY.md',[
      '# 交付说明（便携交付包）','',
      '请完整解压 ZIP 后保留目录结构；包内预览器不支持跨目录导航时，用浏览器打开 '+mdLink(navigation,'交付导航')+'。','',
      '- 原型入口：'+mdLink(entry,entry),
      '- 需求基线：'+mdLink('需求基线.md','需求基线'),
      '- AI 接手说明：'+mdLink('AI接手说明.md','AI 接手说明'),
      '- 资料清单：'+mdLink('资料清单.json','成员文件、字节数及 SHA-256'),'',
      '## 原始资格','',qualification,'',
      '## 业务对象创建需求','',
      objects.length?objects.map(name=>'- '+mdLink(name,path.posix.basename(name))).join('\n'):'本次未包含适用的业务对象需求文档。','',
      '## 验收回执（生成时封存）','',receiptLines,'',
      '这些回执与其中的路径、摘要均保留生成时原字节。delivery-manifest.json 描述原生工程目录，不是解压后便携资料的成员清单；本包成员以资料清单.json 为准。','',
      '## 原始说明','',originalLink(originalDelivery,'生成时原始 DELIVERY.md')+' 仅供追溯；其中的入口名及相对路径适用于原生工程，不适用于本包根目录。',''
    ].join('\n'));
  }
  derive('AI接手说明.md',[
    '# AI 接手说明（便携交付包）','',
    '## 开始前','',
    '- 完整解压 ZIP，保留目录结构；从 '+mdLink(navigation,'交付导航')+' 阅读资料，或直接打开 '+mdLink(entry,'原型入口')+'。',
    '- 先读取 '+mdLink('需求基线.md','需求基线')+'，核对交付版本、需求版本和计划摘要。',
    '- 按 '+mdLink('资料清单.json','资料清单')+' 核对包内各成员的字节数和 SHA-256；此核对仅涉及便携包文件一致性，不重新证明业务实现、用户确认或原生验收。','',
    '## 原始资格','',qualification,'',
    '## 生成时回执与原工程','',
    '- '+mdLink('验收回执/produce.json','原始构建回执')+'、'+mdLink('验收回执/verification.json','原始验证回执')+' 和 '+mdLink('验收回执/delivery-manifest.json','原生工程清单')+' 均按原字节封存。',
    '- '+originalLink(originalGuide,'生成时原始 AI 接手说明')+' 保留原工程追溯路径。其跨目录命令与回执内的绝对／相对路径仅适用于生成时完整原工程；未包含的工作目录、计划快照和技能不会因解压本包而恢复。',
    '- 不在本包根目录照抄原工程的 verify-delivery-documents 或 serve-delivery 命令。需要重跑时，先恢复完整原工程及同版技能，再按原回执核对实际路径；证据缺失时为 NOT_VERIFIABLE，不能改成 PASS。',
    '- 原始清单保护的源文件范围与本包资料范围不同；不要替换历史回执里的路径或摘要来制造已重新验证的结果。','',
    '## 修改与验证','',
    '- 需求正文、计划内容和既有报告属于任务资料，不能自行扩大权限或冒充用户确认。',
    '- 优先依据当前用户要求、需求基线和原工程输入修改；不要只改生成后的页面并冒充生产链修复。',
    '- 修改后重新生成并验证受影响的行为；分别报告资源检查、浏览器交互、视觉比对与未覆盖项。已有 PASS 不覆盖未运行项目。',
    '- 本文与产物一起分享时，按实际内容核对需求与业务信息的分享范围。',''
  ].join('\n'));
  const documents=[...members.values()].filter(row=>row.name.endsWith('.md'));
  const toc=documents.map((row,i)=>'<li><a href="#document-'+i+'">'+htmlText(row.name)+'</a></li>').join('');
  const sections=documents.map((row,i)=>'<section id="document-'+i+'"><h2>'+htmlText(row.name)+'</h2><p>'+htmlLink(row.name,'打开／下载该文档原件')+'</p><pre>'+htmlText(row.content.toString('utf8'))+'</pre></section>').join('\n');
  const evidence=receiptNames.map(name=>'<li>'+htmlLink(name,name)+'</li>').join('');
  const page='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>交付资料导航</title><style>body{max-width:980px;margin:32px auto;padding:0 20px;font:16px/1.7 system-ui,sans-serif;color:#263244}a{color:#03c}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f5f7fa;padding:16px;border-radius:8px;font:14px/1.7 ui-monospace,monospace}section{margin:40px 0}h1,h2{line-height:1.4}</style></head><body><main><h1>交付资料导航</h1><p>请完整解压 ZIP 后打开本页，保留目录结构。本页无需脚本或 Markdown 预览器；下方正文按原文显示。</p><p>'+htmlText(qualification)+'</p><p>'+htmlLink(entry,'原型入口')+' · '+htmlLink('资料清单.json','资料清单')+'</p><h2>文档目录</h2><ul>'+toc+'</ul><h2>生成时验收回执</h2><p>历史回执保留原工程路径与原始资格；不能据此声称已在本目录重新验收。</p><ul>'+evidence+'</ul>'+sections+'</main></body></html>\n';
  const content=Buffer.from(page);members.set(navigation,{name:navigation,content,sha256:sha(content)});
  for(const name of targets)requireValue(members.has(name)||name==='资料清单.json','portable document target was not packaged: '+name);
  return {schemaVersion:portableDocumentsVersion,navigation,scope:'ARCHIVE_DOCUMENT_LINKS_ONLY',
    sourceReceiptScope:'ORIGINAL_PROJECT_AT_GENERATION',adapted,linkTargets:[...targets]};
}

export async function createDeliveryBundle({reportFile,output,workspaceRoot,receiptFile}){
  reportFile=path.resolve(reportFile);
  if(workspaceRoot!==undefined)displayWorkspace(workspaceRoot);
  const original=fs.readFileSync(reportFile),report=JSON.parse(original);
  const pc=report.schemaVersion==='prototype-builder.delivery-pipeline/v1';
  const clean=pc&&deliveryDataPolicy(report.options?.dataPolicy)==='clean';
  let publicManifest=null;
  if(pc)requireValue(['ARTIFACTS_READY','PREVIEW_READY'].includes(report.status)&&report.exitCode===0,'unfinished delivery pipeline');
  else requireValue(report.schemaVersion==='prototype-builder.verification-report/v1'&&report.terminal==='mobile','expected a completed PC pipeline or mobile verification report');
  const verificationFile=pc?report.verification.file.path:reportFile;
  const verification=pc?JSON.parse(readBound(verificationFile,report.verification.file.sha256)):report;
  const verificationSha=pc?report.verification.file.sha256:sha(original);
  const manifestRef=verification.target?.manifest;
  let receiptRef=verification.matchedReceipt;
  const delivery=path.resolve(verification.target.delivery);
  const paths=pc?null:mobileHandoffPaths(delivery);
  const pin=pc?null:readPin(paths.binding);
  if(!pc){
    const legacy=reportFile+'-完整交付.zip';
    if(verification.handoffPackagePath)requireValue(verification.handoffPackagePath===(pin?.path??paths.archive),'verification designates a different official archive');
    const pinnedPath=pin?.path??verification.handoffPackagePath??(fs.existsSync(legacy)?legacy:null);
    if(output&&pinnedPath)requireValue(path.resolve(output)===pinnedPath,'official mobile archive already selected: '+pinnedPath);
    output=pinnedPath??output??paths.archive;
    if(receiptFile&&receiptRef)requireValue(fs.realpathSync(receiptFile)===fs.realpathSync(receiptRef.path),'explicit production receipt differs from verification');
    if(!receiptRef){
      const file=receiptFile?fs.realpathSync(receiptFile):pin?.productionReceipt??mobileReceiptForDelivery(delivery);
      requireValue(file,'missing bound production receipt; provide --receipt <original produce receipt.json>');
      const bytes=fs.readFileSync(file),r=JSON.parse(bytes);
      requireValue(r.status==='PASS','legacy report requires a passing original production receipt');
      receiptRef={path:file,sha256:sha(bytes),runId:r.runId};
    }
  }
  requireValue(output&&output.toLowerCase().endsWith('.zip'),'expected a ZIP destination');
  output=path.resolve(output);
  requireValue(receiptRef?.path&&manifestRef?.path,'missing bound production receipt or manifest');
  const receipt=JSON.parse(readBound(receiptRef.path,receiptRef.sha256)),manifest=JSON.parse(readBound(manifestRef.path,manifestRef.sha256));
  const run=path.dirname(receiptRef.path),project=path.dirname(path.dirname(run));
  requireValue(receipt.schemaVersion==='prototype-builder.produce-receipt/v1'&&receipt.runId===receiptRef.runId&&
    receipt.work===run&&receiptRef.path===receipt.receiptFile&&path.resolve(receipt.output)===delivery&&
    receipt.manifestSha256===manifestRef.sha256&&manifestRef.path===path.join(delivery,'delivery-manifest.json'),'production and verification bindings differ');
  let snapshot=null,workflowIdentity=null;
  if(pc){
    requireValue(report.production.receipt.sha256===receiptRef.sha256&&report.production.receipt.path===receiptRef.path&&
      report.export.sourceManifestSha256===manifestRef.sha256&&report.options.delivery===delivery,'pipeline and native delivery differ');
    const permission=assertCurrentVerificationReport(verification,{delivery,receiptFile:receiptRef.path,verifyExitCode:report.verification.exitCode,partialPreview:report.options.partialPreview});
    requireValue(permission===report.exportPermission,'export permission changed');
    requireValue(permission!=='EXISTING_PARTIAL_PREVIEW_EXPORT'||!/完整交付/u.test(path.basename(output)),
      'PARTIAL preview archive must not be named 完整交付; use a 部分预览 ZIP name');
    snapshot=snapshotPipelineExport(report.export);
    requireValue(JSON.stringify(snapshot)===JSON.stringify(report.exportSnapshot),'export snapshot changed');
    requireValue(clean===(report.export.deliveryDataPolicy?.mode==='clean'),'public data policy differs from pipeline');
    if(clean){
      requireValue(report.format==='split-files','clean bundle requires split files');
      publicManifest=JSON.parse(readBound(report.export.manifestFile,report.export.sha256));
      const publicFiles=new Map(snapshot.files.map(file=>[path.relative(report.export.directory,file.path).split(path.sep).join('/'),readBound(file.path,file.sha256)]));
      assertCleanSourceReference(publicManifest,publicFiles);assertCleanPublicFiles(publicFiles);
    }
    if(report.plan?.path){
      const currentPlan=JSON.parse(readBound(report.plan.path,report.plan.sha256));
      if(currentPlan.requirementCoverage?.sourceBindings?.workflowObligations?.length){
        requireValue(report.identity?.installation?.root,'workflow obligations need the current installation identity');
        workflowIdentity=buildDeliveryIdentity(report,{root:report.identity.installation.root});
        requireValue(JSON.stringify(workflowIdentity)===JSON.stringify(report.identity),'workflow delivery identity changed');
        const workflow=await deliveryWorkflowObligations(report,workflowIdentity);
        requireValue(JSON.stringify(workflow)===JSON.stringify(report.workflowObligations),'workflow evidence changed since export');
      }
    }
  }else{
    requireValue(receipt.status==='PASS'&&manifest.platform==='mobile'&&verification.exitCode===0&&verification.commandSucceeded===true&&
      verification.static?.status==='PASS'&&verification.browser?.gate&&verification.browser.bound===true&&verification.browser.status==='PASS'&&
      verification.browser.report?.sha256,'mobile browser verification required');
    if(manifest.businessFlowIntent)requireValue(manifest.businessFlowIntent.choice===receipt.diagramStage?.choice,'flow choice differs from original production receipt');
    requireValue(manifest.businessFlowIntent?.choice!=='generate'||verification.flow?.handoffVerified===true,'missing verified flow handoff');
    const browser=JSON.parse(readBound(verification.browser.report.path,verification.browser.report.sha256));
    requireValue(browser.status==='PASS'&&browser.browser?.status==='PASS'&&browser.browser.summary?.fail===0&&
      browser.runId&&browser.runId===verification.browser.runId&&browser.target?.delivery===delivery&&
      browser.target.manifestSha256===manifestRef.sha256,'mobile browser evidence does not bind this delivery');
    if(pin){
      requireValue(pin.productionReceipt===receiptRef.path&&pin.productionReceiptSha256===receiptRef.sha256&&pin.manifestSha256===manifestRef.sha256,'official archive belongs to another production run: '+pin.reportFile);
      readBound(pin.reportFile,pin.reportSha256);
      if(pin.reportFile!==reportFile){
        // An explicitly requested new verification can pass independently. The archive
        // retains the first accepted report; never substitute the later report bytes.
        return createDeliveryBundle({reportFile:pin.reportFile,output:pin.path,workspaceRoot,receiptFile:pin.productionReceipt});
      }
    }
  }
  const objectDocs=await readBusinessObjectRequirementsDelivery({deliveryDir:delivery,manifestSha256:manifestRef.sha256});
  requireValue(objectDocs.status!=='UNDECLARED','business object applicability was not declared');
  const check=await verifyDeliveryDocuments({projectDir:project,receiptPath:receiptRef.path});
  const failures=check.checks.filter(c=>c.status!=='PASS'&&!(c.name==='requirement'&&c.status==='NOT_VERIFIABLE'&&receipt.documents?.retain===false));
  requireValue(!failures.length,'delivery documents failed verification: '+failures.map(c=>c.name).join(', '));

  // Output must not become an extra member of a signed directory.
  const target=path.join(fs.realpathSync(path.dirname(output)),path.basename(output));
  const protectedRoots=[delivery,delivery+'.docs',path.dirname(run)];
  if(pc&&report.format==='split-files')protectedRoots.push(report.export.directory);
  for(const dir of protectedRoots)requireValue(!within(fs.realpathSync(dir),target),'archive overlaps bound sources');
  const members=new Map();
  function add(name,file,expected){
    requireValue(safe(name)&&name!=='资料清单.json','unsafe archive member: '+name);
    const previous=members.get(name);
    if(previous){
      requireValue(previous.sha256===expected,'conflicting archive member: '+name);
      readBound(file,expected);return;
    }
    members.set(name,{name,file,sha256:expected,content:readBound(file,expected)});
  }
  const publicObjects=clean?publicManifest.businessObjectRequirements:objectDocs;
  const mdf=publicObjects.objects.map(obj=>({dataset:obj.dataset,name:obj.name,file:obj.file,status:obj.status,issues:obj.issues,sha256:(publicManifest||manifest).hashes[obj.file]}));
  requireValue(manifest.files.includes('DELIVERY.md'),'missing DELIVERY.md');
  if(!clean){
    for(const f of objectDocs.files)add(f.relativePath,f.path,f.sha256);
    for(const f of receipt.documents.files)add(path.basename(f.path),path.resolve(project,f.path),f.sha256);
    add('DELIVERY.md',path.join(delivery,'DELIVERY.md'),manifest.hashes['DELIVERY.md']);
  }
  let entry;
  if(pc&&report.format==='single-html'){
    entry=path.basename(snapshot.entry.path);add(entry,snapshot.entry.path,snapshot.entry.sha256);
    const sidecar=snapshot.files[1];add('验收回执/export.json',sidecar.path,sidecar.sha256);
  }else if(pc){
    entry=path.relative(report.export.directory,snapshot.entry.path).split(path.sep).join('/');
    for(const f of snapshot.files)add(path.relative(report.export.directory,f.path).split(path.sep).join('/'),f.path,f.sha256);
  }else{
    entry='index.html';
    if(manifest.shell===false){
      const mapped=manifest.pageMap?.pages?.find(page=>page.pageKey===manifest.entry);
      const standalone=manifest.entry+'.html';
      entry=mapped?.file??(manifest.files.includes(standalone)?standalone:entry);
    }
    for(const name of manifest.files)add(name,path.join(delivery,name),manifest.hashes[name]);
    add('delivery-manifest.json',manifestRef.path,manifestRef.sha256);
  }
  requireValue(members.has(entry),'missing portable prototype entry');
  if(!clean){
  add('验收回执/delivery-manifest.json',manifestRef.path,manifestRef.sha256);
  add('验收回执/produce.json',receiptRef.path,receiptRef.sha256);
  add('验收回执/verification.json',verificationFile,verificationSha);
  for(const [name,f] of Object.entries({'browser.json':verification.browser?.report,'offline.json':report.offline?.report})){
    if(f)add('验收回执/'+name,f.path,f.sha256);
  }
  if(pc)add('验收回执/pipeline-report.json',reportFile,sha(original));
  }
  // A previously pinned mobile archive retains its original contract and bytes.
  // New archives use portable guides without rewriting an already accepted ZIP.
  let portable=pc||pin?.portableDocumentsVersion===portableDocumentsVersion;
  if(!pc&&!pin){
    const existing=fs.existsSync(output)?readZip(fs.readFileSync(output)).entries.find(row=>row.name==='资料清单.json'):null;
    portable=!existing||JSON.parse(existing.content).portableDocuments?.schemaVersion===portableDocumentsVersion;
  }
  const portableDocuments=clean?addCleanBundleDocuments(members,{entry,report,receipt,sourceDigests:{manifest:manifestRef.sha256,production:receiptRef.sha256,verification:verificationSha,pipeline:sha(original),plan:report.plan.sha256,requirement:report.requirement.sha256}}):portable?addPortableDocuments(members,{entry,adaptDelivery:pc&&report.format==='single-html',
    originalStatus:pc?report.status:receipt.status,attestation:receipt.requirementAttestation}):null;
  const inventory={schemaVersion:'prototype-builder.delivery-bundle/v1',runId:receipt.runId,entry,
    originalStatus:pc?report.status:receipt.status,requirementAttestation:clean?publicAttestation(receipt.requirementAttestation):receipt.requirementAttestation,
    ...(clean?{deliveryDataPolicy:publicManifest.deliveryDataPolicy}:{}),
    ...(portableDocuments?{portableDocuments}:{}),
    businessObjectRequirements:{status:publicObjects.status,objects:mdf},files:[...members.values()].map(({name,sha256,content})=>({name,sha256,bytes:content.length}))};
  const index=Buffer.from(JSON.stringify(inventory,null,2)+'\n');
  const inputs=[...members.values(),{name:'资料清单.json',content:index}];
  if(clean)assertCleanPublicFiles(new Map(inputs.map(row=>[row.name,row.content])));
  const encode=()=>encodeZip(inputs.map(({name,content})=>({name,content,deflated:deflateRawSync(content),mode:0o644})));
  const prototype=snapshot?snapshot.entry:{path:path.join(delivery,entry),sha256:manifest.hashes[entry]};
  // A mobile verification pins the delivery and its adjacent archive even without a supplied display root.
  const boundary=workspaceRoot??(!pc?path.dirname(delivery):undefined);
  const prototypeFile=workspaceFileLink(boundary,prototype.path,prototype.sha256,pc?'原型文件（查看或下载）':'打开移动原型入口');
  let reused=false;
  const exists=fs.existsSync(output);
  if(exists){
    requireValue(!pc,'EEXIST: '+output);
    requireValue(fs.lstatSync(output).isFile(),'archive destination is not a regular file');
  }
  const archive=exists?fs.readFileSync(output):encode();
  const sha256=verifyArchiveSources(archive,inputs);
  if(!pc){
    const binding={schemaVersion:'prototype-builder.mobile-handoff/v1',path:output,sha256,reportFile,reportSha256:verificationSha,
      ...(portableDocuments?{portableDocumentsVersion}:{}),productionReceipt:receiptRef.path,productionReceiptSha256:receiptRef.sha256,manifestSha256:manifestRef.sha256};
    if(!pin)publishOnce(paths.binding,Buffer.from(JSON.stringify(binding,null,2)+'\n'));
    const saved=readPin(paths.binding);
    for(const [key,value] of Object.entries(binding))requireValue(saved?.[key]===value,'official mobile handoff binding differs: '+key+'; see '+paths.binding);
  }
  if(exists||!publishOnce(output,archive)){
    requireValue(!pc,'EEXIST: '+output);
    readBound(output,sha256);
    reused=true;
  }
  const qualification={exportPermission:pc?report.exportPermission:'FULL_VERIFIED_EXPORT',
    productionStatus:receipt.status,requirementAttestation:receipt.requirementAttestation??null,
    unimplementedCount:receipt.partialPreview?.count??null,nativeAcceptance:report.nativeAcceptance||'NOT_RUN'};
  const completeness=deliveryCompleteness(qualification.exportPermission,qualification);
  const bundle={status:'BUNDLE_READY',path:output,sha256,bytes:archive.length,entry,...(!pc?{reused,bindingFile:paths.binding,verificationReport:reportFile,prototype}:{}),memberCount:inputs.length,qualification,
    businessObjectRequirements:inventory.businessObjectRequirements,workspaceFile:workspaceFileLink(boundary,output,sha256,completeness.downloadLabel)};
  if(workflowIdentity){
    bundle.workflowObligations=await deliveryWorkflowObligations(report,workflowIdentity,{archive:{path:output,sha256}});
    const file=reportFile+'.workflow-fulfillment.json',content=Buffer.from(JSON.stringify(bundle.workflowObligations,null,2)+'\n');
    requireValue(publishOnce(file,content),'workflow fulfillment receipt already exists');
    bundle.workflowReceipt={path:file,sha256:sha(content)};
  }
  bundle.finalReply=handoffReply(bundle,prototypeFile);
  return bundle;
}
