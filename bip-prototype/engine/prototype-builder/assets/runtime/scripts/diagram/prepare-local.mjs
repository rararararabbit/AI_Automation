// Explicitly online, pinned bootstrap. This obtains third-party packages for the local user; it does not redistribute them.
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import crypto from 'node:crypto';
import {prepareRuntimeArchive,run} from './runtime.mjs';import {installLocalResources,localResourceTargets} from '../../../../packages/bip-support/lib/diagram-local-resources.mjs';import {verifyLockedRuntime} from '../../../../packages/bip-support/lib/diagram-navigation-delivery.mjs';
const EDITOR={url:'https://registry.npmjs.org/@guowenzhang/dsh-drawioedit/-/dsh-drawioedit-1.3.0.tgz',integrity:'sha512-OUuWWbQJj4aFnjH00cKuBrR21CIgRRSjgyUTi4X4phaJc5aSppl0zN7aCUgVPzbTS18I0zQX3NeObajDQsfsLw=='};
const BROWSER={url:'https://registry.npmjs.org/playwright-core/-/playwright-core-1.63.0.tgz',integrity:'sha512-rYCsBF/M5HjUch52bbtVONEFjv6Xu8sm8h72dNlR5bzIE1fvC/bxgspzkjSfU+MweEMmPM8KJebG6nnyxo5mCg=='};
const COMMIT='027cd88c9088ad5b2d6deff4641dc47ded06afd2',REPO='https://github.com/DayuanJiang/next-ai-draw-io.git';

export async function downloadPinned(item,file,{fetchImpl=fetch}={}){
 const url=new URL(item.url);if(url.protocol!=='https:'||!['registry.npmjs.org','codeload.github.com'].includes(url.hostname))throw Error('只接受锁定依赖地址');
 // Each attempt preserves the former 120s allowance. Two attempts share a
 // 240s budget; only transport failures retry, never integrity or HTTP errors.
 const started=performance.now(),budget=240000,attemptLimit=2;
 const transient=e=>e?.name==='TimeoutError'||['UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','ECONNRESET','ETIMEDOUT','EAI_AGAIN','ENETUNREACH'].includes(e?.cause?.code||e?.code);
 let bytes;
 for(let attempt=0;attempt<attemptLimit;attempt++){
  const remaining=Math.floor(budget-(performance.now()-started));if(remaining<=0)throw Error('依赖下载超时：总时限已到');
  let reader;const signal=AbortSignal.timeout(Math.min(120000,remaining));
  try{
   const response=await fetchImpl(url,{redirect:'error',signal});
   if(!response.ok)throw Error('依赖下载失败 HTTP '+response.status);
   reader=response.body.getReader();const chunks=[];let size=0;
   for(;;){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.byteLength;if(size>64000000){await reader.cancel();throw Error('下载体积超限');}chunks.push(Buffer.from(chunk.value));}
   bytes=Buffer.concat(chunks);break;
  }catch(error){if(reader)await reader.cancel().catch(()=>{});if(attempt+1===attemptLimit||!(transient(error)||(signal.aborted&&signal.reason?.name==='TimeoutError')))throw error;console.error('[prototype-builder] 依赖下载暂时失败，重试一次（保持摘要校验）。');}
 }
 if(item.sha256?crypto.createHash('sha256').update(bytes).digest('hex')!==item.sha256:'sha512-'+crypto.createHash('sha512').update(bytes).digest('base64')!==item.integrity)throw Error('下载内容摘要不匹配');await fs.writeFile(file,bytes,{flag:'wx',mode:0o600});
}
export async function unpackPinned(file,dest,selected=[]){const list=(await run('tar',['-tzf',file],path.dirname(file))).split('\n').filter(Boolean),verbose=(await run('tar',['-tvzf',file],path.dirname(file))).split('\n').filter(Boolean);if(!list.length||list.length>10000||verbose.length!==list.length||verbose.some(x=>!x.startsWith('-'))||list.some(n=>!n.startsWith('package/')||n.split('/').some(x=>x==='..'||x==='.')||/[\x00-\x1f\x7f\\]/.test(n)))throw Error('依赖压缩包含非普通文件或不安全路径');await fs.mkdir(dest,{recursive:true});await run('tar',['-xzf',file,'-C',dest,'--strip-components=1',...selected],path.dirname(file));}
// Project scope controls both its config and its default resource destination.
// Explicit --out and --user preserve their existing paths and no-overwrite policy.
export const prepareLocalTargets=localResourceTargets;
export async function prepareLocal({project,user=false,destination,online=false}){
 if(!online)throw Error('准备资源需明确 --online；离线请使用 install-local 登记已有本地资源');if(process.platform==='win32')throw Error('自动准备暂不支持 Windows 进程树安全超时；请使用本地资源安装');if(Boolean(project)===Boolean(user))throw Error('请选择 --project 或 --user 之一');
 const {out,config}=prepareLocalTargets({project,user,destination});
 {const parent=path.dirname(config);try{const stat=await fs.lstat(parent);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('资源配置父目录必须是普通目录：'+parent);}catch(e){if(e.code!=='ENOENT')throw e;}}
 for(const p of [out,config])try{await fs.lstat(p);const hint=p===config?'配置已存在，先用 doctor 检查已有配置或使用新项目；更换 --out 不能覆盖配置。':'资源目标已存在，可指定 --out 到不存在的新目录；不得覆盖现有资源。';throw Error('拒绝覆盖：'+p+'；'+hint);}catch(e){if(e.code!=='ENOENT')throw e;}
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'prototype-diagram-prepare-'));let phase='DOWNLOAD_EDITOR';try{
  const bundle=path.join(temp,'bundle'),sourceArchive=path.join(temp,'source.tgz'),editor=path.join(temp,'editor.tgz'),browser=path.join(temp,'browser.tgz');await fs.mkdir(bundle);console.error('[prototype-builder] 联网获取固定版本的编辑器和浏览器驱动；保留原许可材料，不包含系统 Chrome/Edge。');
  await downloadPinned(EDITOR,editor);phase='DOWNLOAD_BROWSER';await downloadPinned(BROWSER,browser);phase='UNPACK';await unpackPinned(editor,path.join(bundle,'editor'),['package/editor','package/LICENSE','package/NOTICE','package/package.json']);await unpackPinned(browser,path.join(bundle,'browser','node_modules','playwright-core'));
  phase='SOURCE_ARCHIVE';console.error('[prototype-builder] 联网取得固定上游源码归档并校验摘要，执行锁定补丁和本机编译；首次准备可能耗时。');const sourceLock=JSON.parse(await fs.readFile(new URL('../../diagram/upstream.lock.json',import.meta.url),'utf8'));if(sourceLock.commit!==COMMIT||sourceLock.sourceArchive?.url!==`https://codeload.github.com/DayuanJiang/next-ai-draw-io/tar.gz/${COMMIT}`||!/^[a-f0-9]{64}$/.test(sourceLock.sourceArchive.sha256||''))throw Error('固定上游源码锁无效');await downloadPinned(sourceLock.sourceArchive,sourceArchive);const env={GIT_CONFIG_GLOBAL:path.join(temp,'empty-git-config')};await fs.writeFile(env.GIT_CONFIG_GLOBAL,'');
  await fs.mkdir(path.join(temp,'process-tmp'));const overrides={npm_config_cache:path.join(temp,'npm-cache'),npm_config_userconfig:path.join(temp,'empty-npmrc'),TMPDIR:path.join(temp,'process-tmp'),GIT_CONFIG_GLOBAL:env.GIT_CONFIG_GLOBAL,GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0'},saved=Object.fromEntries(Object.keys(overrides).map(k=>[k,process.env[k]]));Object.assign(process.env,overrides);await fs.writeFile(overrides.npm_config_userconfig,'');try{phase='BUILD_RUNTIME';await prepareRuntimeArchive({archive:sourceArchive,out:path.join(bundle,'runtime')});}finally{for(const k of Object.keys(overrides))if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}
  await fs.writeFile(path.join(bundle,'editor','PROTOTYPE-BUILDER-SOURCES.json'),JSON.stringify({version:1,editor:{package:'@guowenzhang/dsh-drawioedit@1.3.0',url:EDITOR.url,archiveIntegrity:EDITOR.integrity,notice:'第三方裁剪版，子资源许可和用途限制见各 LICENSE；来源身份未认证'},runtime:{repository:REPO,commit:COMMIT,sourceArchiveSha256:sourceLock.sourceArchive.sha256,note:'使用技能补丁及 npm 锁定依赖本机构建，来源身份未认证'},browser:{package:'playwright-core@1.63.0',url:BROWSER.url,archiveIntegrity:BROWSER.integrity,note:'需系统 Chrome/Edge'},sourceAuthentication:'UNVERIFIED',licenseReview:'NOT_REVIEWED_FOR_REDISTRIBUTION',licenseNotice:'第三方资源及依赖的用途和再分发条件须逐项核验；上游个别依赖包可能未附完整许可文本'},null,2)+'\n',{flag:'wx',mode:0o600});
  phase='INSTALL';const check=await verifyLockedRuntime(path.join(bundle,'runtime'),{loadSdk:false});if(!check.ok)throw Error(check.reason);const result=await installLocalResources({bundle,destination:out,project,user});return {...result,network:'EXPLICIT_ONLINE_SETUP',editorSource:'@guowenzhang/dsh-drawioedit@1.3.0（第三方裁剪版；许可及用途限制见已安装 editor/LICENSE、NOTICE 和子目录 LICENSE）',runtimeSource:'固定上游 commit 和技能补丁；来源身份未认证',browserSource:'playwright-core@1.63.0；系统 Chrome/Edge 仍须另行提供',licenseReview:'NOT_REVIEWED_FOR_REDISTRIBUTION',licenseNotice:'第三方资源及依赖的用途与再分发条件须逐项核验；个别依赖包可能未附完整许可文本。'};
 }catch(error){
  const text=String(error?.message||error),code=/ETIMEDOUT|timeout|超时/i.test(text)?'TIMEOUT':/摘要|SHA-256/i.test(text)?'INTEGRITY_MISMATCH':/不安全|unsafe entries|非普通文件/i.test(text)?'UNSAFE_ARCHIVE':'PREPARE_FAILED';
  try{const dir=path.dirname(config);await fs.mkdir(dir,{recursive:true});const st=await fs.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink())throw Error('invalid diagnostic directory');const file=path.join(dir,'diagram-prepare-failure-'+crypto.randomBytes(6).toString('hex')+'.json');await fs.writeFile(file,JSON.stringify({version:1,status:'FAIL',phase,code,note:'仅保存阶段与原因码；未保存原始终端输出或需求。'},null,2)+'\n',{flag:'wx',mode:0o600});console.error('[prototype-builder] 准备失败诊断：'+file);}catch{console.error('[prototype-builder] 无法安全保存失败诊断；请查看本次终端错误。');}
  throw error;
 }finally{try{await fs.rm(temp,{recursive:true,force:true});}catch(cleanup){console.error('[prototype-builder] 临时目录清理失败，请检查：'+temp+'；'+cleanup.message);}}
}
