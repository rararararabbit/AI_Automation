import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {openStore,attemptRow,currentRevisionOf,withWriteTransaction,insertEvent,distributionTrees} from '../../core/src/task-runtime/store.mjs';
import {processIdentity} from '../../core/src/task-runtime/coordinator.mjs';
import {taskSpecOf} from '../../core/src/context/task-spec.mjs';
import {digestOf} from '../../core/src/design-contracts.mjs';
const entries=new Set(['produce','design-flow']);
const installRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const entryFile=entry=>path.join(installRoot,'packages/bip-support/scripts',entry+'.mjs');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const fail=message=>{throw Object.assign(new Error(message),{code:'RUNTIME_BINDING_REFUSED'});};
function current(store,binding){
 const row=attemptRow(store,binding.attemptId);
 if(!row||row.project_id!==binding.projectId||row.task_id!==binding.taskId||row.revision!==binding.revision
   ||row.owner!==binding.worker||row.epoch!==binding.epoch||row.state!=='RUNNING'||row.revoked_at
   ||currentRevisionOf(store,{projectId:binding.projectId,taskId:binding.taskId})!==binding.revision)fail('运行绑定已失效或不属于当前尝试');
 const task=store.db.prepare('SELECT state FROM tasks WHERE project_id=? AND task_id=?').get(binding.projectId,binding.taskId);
 if(!['READY','RUNNING','WAITING'].includes(task?.state))fail('任务当前状态不允许继续执行');
 if(binding.taskSpecSha256){const spec=store.db.prepare('SELECT task_spec_json FROM revisions WHERE project_id=? AND task_id=? AND revision=?').get(binding.projectId,binding.taskId,binding.revision);if(!spec||hash(spec.task_spec_json)!==binding.taskSpecSha256)fail('任务规格已变化');}
 const a=Buffer.from(String(row.claim_token??'')),b=Buffer.from(String(binding.claimToken??''));
 if(!a.length||a.length!==b.length||!crypto.timingSafeEqual(a,b))fail('运行绑定不持有当前执行写权');
 return row;
}
export function createLegacyEntryBinding({store,subject,projectId,attemptId,entry,inputIds}){
 if(!entries.has(entry))fail('入口未登记');
 const row=attemptRow(store,attemptId);
 if(!row||row.project_id!==projectId||row.owner!==subject.id||!row.claim_token)fail('宿主不拥有此尝试');
 const bindingId=crypto.randomUUID();
 const binding={bindingId,schemaVersion:'yondesign.legacy-entry-binding/v1',entry,storeFile:store.file,projectId,taskId:row.task_id,revision:row.revision,
  attemptId,worker:row.owner,epoch:row.epoch,claimToken:row.claim_token,entrySha256:hash(fs.readFileSync(entryFile(entry))),inputs:{}};
 current(store,binding);
 const specBytes=store.db.prepare('SELECT task_spec_json FROM revisions WHERE project_id=? AND task_id=? AND revision=?').get(projectId,row.task_id,row.revision).task_spec_json;
 const spec=taskSpecOf(JSON.parse(specBytes));binding.taskSpecSha256=hash(specBytes);
 for(const name of ['plan','requirement']){
  const input=spec.inputs.find(item=>item.inputId===inputIds?.[name]);
  if(!input)fail('TaskSpec缺少具名入口输入：'+name);
  binding.inputs[name]={inputId:input.inputId,sha256:input.rawSha256,bytes:input.rawBytes};
 }
 if(!row.output_root)fail('尝试没有私有输出根');
 const control=path.join(row.output_root,'.control');fs.mkdirSync(control,{recursive:true,mode:0o700});
 const st=fs.lstatSync(control);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0||!fs.realpathSync(control).startsWith(fs.realpathSync(row.output_root)+path.sep))fail('控制目录不是当前尝试的私有目录');
 const file=path.join(control,bindingId+'.json'),bytes=Buffer.from(JSON.stringify(binding));
 fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});
 try{withWriteTransaction(store,()=>{
  current(store,binding);
  const payload={bindingId,entry,epoch:row.epoch,bindingSha256:hash(bytes),inputIdentities:binding.inputs};
  const seq=insertEvent(store,{attemptId,projectId,taskId:row.task_id,revision:row.revision,kind:'legacy.binding.issued',eventId:'binding:'+bindingId,payload});
  store.db.prepare('INSERT INTO outbox (message_id,seq,attempt_id,kind,payload_json,created_at) VALUES (?,?,?,?,?,?)')
   .run('binding:'+bindingId,seq,attemptId,'legacy.binding.issued',JSON.stringify(payload),new Date().toISOString());
 },{label:'issue-legacy-binding'});}catch(error){fs.unlinkSync(file);throw error;}
 return {file,attemptId,epoch:row.epoch,entry};
}
export function attachLegacyEntry({file,entry,inputs,outputs}){
 const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0)fail('绑定文件必须是私有普通文件');
 const bindingBytes=fs.readFileSync(file),binding=JSON.parse(bindingBytes.toString('utf8'));
 if(binding.schemaVersion!=='yondesign.legacy-entry-binding/v1'||binding.entry!==entry||!entries.has(entry)||!/^[a-f0-9]{64}$/.test(binding.taskSpecSha256??''))fail('绑定入口不匹配');
 if(!fs.existsSync(binding.storeFile))fail('绑定任务库不存在');
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
 const store=openStore({file:binding.storeFile,requireMigrated:true,protectedRoots:distributionTrees(root)});
 let finished=false;
 const key=`legacy:${entry}:${binding.attemptId}:${binding.epoch}`;
 const append=(kind,payload)=>withWriteTransaction(store,()=>{
  current(store,binding);
  const eventId=key+':'+kind;
  const previous=store.db.prepare('SELECT seq,payload_json FROM events WHERE event_id=?').get(eventId);
  if(previous){if(kind==='legacy.execution.started')fail('此代次的入口已经开始，重试须先完成恢复或取得新代次');if(digestOf(JSON.parse(previous.payload_json))!==digestOf(payload))fail('同一尝试的入口事实冲突');return previous.seq;}
  const seq=insertEvent(store,{attemptId:binding.attemptId,projectId:binding.projectId,taskId:binding.taskId,revision:binding.revision,kind,eventId,payload});
  store.db.prepare('INSERT INTO outbox (message_id,seq,attempt_id,kind,payload_json,created_at) VALUES (?,?,?,?,?,?)')
   .run(eventId,seq,binding.attemptId,kind,JSON.stringify(payload),new Date().toISOString());
  return seq;
 },{label:'legacy-entry-fact'});
 // 绑定校验通过后要交给入口的真实事实：私有输出根与去敏主体视图（见文件末尾的返回）。
 let boundOutputRoot=null;
 try{
  const row=current(store,binding);
  if(!process.argv[1]||fs.realpathSync(process.argv[1])!==fs.realpathSync(entryFile(entry))||hash(fs.readFileSync(entryFile(entry)))!==binding.entrySha256)fail('运行绑定只能用于登记版本的正式入口');
  const issued=store.db.prepare('SELECT kind,payload_json,attempt_id FROM events WHERE event_id=?').get('binding:'+binding.bindingId);
  if(!issued||issued.kind!=='legacy.binding.issued'||issued.attempt_id!==binding.attemptId||JSON.parse(issued.payload_json).bindingSha256!==hash(bindingBytes))fail('绑定文件不是当前运行库登记的原始字节');
  const outputRoot=fs.realpathSync(row.output_root);
  boundOutputRoot=outputRoot;
  for(const name of entry==='produce'?['project','out']:['out']){
   if(typeof outputs?.[name]!=='string')fail('缺少入口输出范围：'+name);
   const absolute=path.resolve(outputs[name]);let ancestor=absolute;
   while(!fs.existsSync(ancestor))ancestor=path.dirname(ancestor);
   const resolved=path.resolve(fs.realpathSync(ancestor),path.relative(ancestor,absolute));
   if(resolved!==outputRoot&&!resolved.startsWith(outputRoot+path.sep))fail('入口输出不在当前尝试私有根：'+name);
  }
  if(path.dirname(fs.realpathSync(file))!==path.join(fs.realpathSync(row.output_root),'.control'))fail('绑定文件不属于当前尝试控制根');
  for(const name of ['plan','requirement']){
   const bytes=Buffer.from(inputs[name]??'');const expected=binding.inputs[name];
   if(!expected||hash(bytes)!==expected.sha256||bytes.length!==expected.bytes)fail('入口输入与TaskSpec绑定不符：'+name);
  }
  if(store.db.prepare('SELECT 1 FROM events WHERE event_id=?').get(key+':legacy.execution.started'))fail('此代次的入口已经开始，重试须先完成恢复或取得新代次');
  const identity=processIdentity(process.pid);
  const groupQuery=spawnSync('ps',['-o','pgid=','-p',String(process.pid)],{encoding:'utf8'});
  const pgid=groupQuery.status===0?Number(groupQuery.stdout.trim()):null;
  if(!identity||identity.zombie||!identity.command.includes(entryFile(entry))||!identity.command.includes(file))fail('正式入口进程身份无法核实');
  append('legacy.execution.started',{entry,inputIdentities:binding.inputs,epoch:binding.epoch,executionSurface:'bound-legacy-cli',process:{pid:identity.pid,pgid:Number.isInteger(pgid)&&pgid>0?pgid:null,isolatedGroup:pgid===identity.pid,startedAt:identity.startedAt,entryFile:entryFile(entry),bindingId:binding.bindingId}});
 }catch(error){store.close();throw error;}
 const close=()=>{finished=true;process.removeListener('exit',onExit);store.close();};
 const finish=({exitCode=0,receiptFile=null,legacyRunId=null}={},completed=true)=>{
  if(finished)fail('入口回执已经关闭');
  if(!Number.isInteger(exitCode)||exitCode<0||exitCode>255)fail('退出状态不合法');
  if(completed&&exitCode===0&&!receiptFile)fail('成功结果必须有真实回执文件');
  let receipt=null;
  if(receiptFile){const row=current(store,binding),resolved=fs.realpathSync(receiptFile),root=fs.realpathSync(row.output_root);if(!resolved.startsWith(root+path.sep))fail('回执不属于本次私有输出根');const bytes=fs.readFileSync(resolved);receipt={path:resolved,sha256:hash(bytes),bytes:bytes.length};}
  try{return append('legacy.execution.completed',{entry,epoch:binding.epoch,outcome:exitCode!==0?'FAILED':completed?'SUCCEEDED':'INCOMPLETE',exitCode,receipt,legacyRunId,grantsAcceptance:false,grantsProduction:false});}
  finally{close();}
 };
 const complete=options=>finish(options,true);
 const onExit=code=>{if(!finished)try{finish({exitCode:code},false);}catch{process.stderr.write('运行结果未能写入RunStore；保留本地退出信息。\n');}};
 process.once('exit',onExit);
 let publication=null;
 const publicationPrepared=({stage,destination})=>{
  if(entry!=='produce'||path.resolve(destination)!==path.resolve(outputs.out))fail('发布目标不属于当前入口');
  const root=fs.realpathSync(current(store,binding).output_root),resolved=fs.realpathSync(stage);
  if(!resolved.startsWith(root+path.sep))fail('发布暂存目录不属于当前尝试');
  const bytes=fs.readFileSync(path.join(resolved,'delivery-manifest.json'));
  const fact={entry,epoch:binding.epoch,stage:resolved,destination:path.resolve(destination),manifestSha256:hash(bytes),manifestBytes:bytes.length};
  append('legacy.publication.prepared',fact);publication=fact;
 };
 const publicationCommitted=()=>{
  if(!publication)fail('没有发布前记录');
  const root=fs.realpathSync(current(store,binding).output_root),target=fs.realpathSync(publication.destination);
  if(!target.startsWith(root+path.sep))fail('发布目录越界');
  const bytes=fs.readFileSync(path.join(target,'delivery-manifest.json'));
  if(hash(bytes)!==publication.manifestSha256||bytes.length!==publication.manifestBytes)fail('发布后清单与暂存清单不符');
  return append('legacy.publication.committed',{...publication,observation:'MANIFEST_MATCHED',grantsAcceptance:false});
 };
 // 交给入口的是**去敏**主体视图：接既有 DAG 需要真实主体（project/task/revision/attempt/worker/epoch）、
 // 真实输入身份（TaskSpec 登记的 sha256/bytes）与真实私有输出根；claim_token 是本轮认领凭据，
 // 一旦随返回值外流就等于把写权交给任何拿到返回对象的调用方，所以这里逐字段挑选，绝不整份透出。
 const bindingView=Object.freeze({
  bindingId:binding.bindingId,schemaVersion:binding.schemaVersion,entry:binding.entry,storeFile:binding.storeFile,
  projectId:binding.projectId,taskId:binding.taskId,revision:binding.revision,attemptId:binding.attemptId,
  worker:binding.worker,epoch:binding.epoch,taskSpecSha256:binding.taskSpecSha256,entrySha256:binding.entrySha256,
  inputs:Object.freeze(Object.fromEntries(Object.entries(binding.inputs).map(([name,row])=>[name,Object.freeze({inputId:row.inputId,sha256:row.sha256,bytes:row.bytes})]))),
 });
 // store 是本函数已按 requireMigrated＋发行树保护打开并校验过的那个句柄；complete() 之后即关闭，
 // 入口只允许在收尾之前用它（接 DAG 的阶段调度正落在这段窗口里）。
 return Object.freeze({complete,publicationPrepared,publicationCommitted,binding:bindingView,store,outputRoot:boundOutputRoot});
}

// 只读对账：进程消失并不证明其全部子进程或外部效果均已结束。
export function inspectLegacyEntry({store,subject,projectId,attemptId,entry}){
 if(!entries.has(entry))fail('入口未登记');
 const row=attemptRow(store,attemptId);
 if(!row||row.project_id!==projectId||row.owner!==subject.id)fail('宿主不拥有此尝试');
 const key=`legacy:${entry}:${attemptId}:${row.epoch}`;
 const event=kind=>store.db.prepare('SELECT seq,payload_json FROM events WHERE event_id=? AND attempt_id=?').get(key+':'+kind,attemptId);
 const completed=event('legacy.execution.completed');
 if(completed)return {attemptId,entry,epoch:row.epoch,state:'COMPLETED',seq:completed.seq,result:JSON.parse(completed.payload_json),automaticRetryAllowed:false};
 const started=event('legacy.execution.started');
 if(!started)return {attemptId,entry,epoch:row.epoch,state:'NOT_STARTED',automaticRetryAllowed:false};
 const identity=JSON.parse(started.payload_json).process;
 if(!identity?.pid||!identity.startedAt)return {attemptId,entry,epoch:row.epoch,state:'IDENTITY_MISSING',automaticRetryAllowed:false};
 const observed=processIdentity(identity.pid);
 let state=!observed||observed.zombie?'PROCESS_EXITED':observed.startedAt!==identity.startedAt?'PID_REUSED':
  !observed.command.includes(identity.entryFile)||!observed.command.includes(identity.bindingId)?'IDENTITY_MISMATCH':'RUNNING';
 let group={state:'UNTRACKED',members:[]};
 if(identity.isolatedGroup&&identity.pgid===identity.pid){
  const query=spawnSync('ps',['-ax','-o','pid=,pgid=,stat='],{encoding:'utf8'});
  if(query.status===0){
   const members=query.stdout.split('\n').map(line=>line.trim().split(/\s+/)).filter(fields=>Number(fields[1])===identity.pgid&&!/^Z/.test(fields[2]??'')).map(fields=>Number(fields[0]));
   group={state:members.length?'MEMBERS_PRESENT':'EMPTY',members};
   if(state==='PROCESS_EXITED'&&members.length)state='RESIDUAL_PROCESSES';
  }else group={state:'OBSERVATION_FAILED',members:[]};
 }
 return {attemptId,entry,epoch:row.epoch,state,seq:started.seq,process:identity,group,effects:'NOT_RECONCILED',automaticRetryAllowed:false};
}

export function inspectLegacyPublication({store,subject,projectId,attemptId}){
 const row=attemptRow(store,attemptId);
 if(!row||row.project_id!==projectId||row.owner!==subject.id)fail('宿主不拥有此尝试');
 const event=store.db.prepare('SELECT seq,payload_json FROM events WHERE event_id=? AND attempt_id=?').get(`legacy:produce:${attemptId}:${row.epoch}:legacy.publication.prepared`,attemptId);
 const result={attemptId,epoch:row.epoch,automaticRetryAllowed:false,grantsAcceptance:false};
 if(!event)return {...result,state:'NO_INTENT'};
 const intent=JSON.parse(event.payload_json);result.intentSeq=event.seq;
 try{
  const root=fs.realpathSync(row.output_root),target=path.resolve(intent.destination);
  if(!target.startsWith(root+path.sep))return {...result,state:'PATH_CONFLICT'};
  let stat;try{stat=fs.lstatSync(target)}catch(error){if(error.code==='ENOENT')return {...result,state:'TARGET_MISSING'};throw error;}
  if(!stat.isDirectory()||stat.isSymbolicLink()||!fs.realpathSync(target).startsWith(root+path.sep))return {...result,state:'PATH_CONFLICT'};
  const names=[];
  const walk=(dir,prefix='')=>{for(const item of fs.readdirSync(dir,{withFileTypes:true})){
   const name=prefix+item.name;if(item.isDirectory())walk(path.join(dir,item.name),name+'/');
   else if(item.isFile())names.push(name);else throw Object.assign(new Error('unsupported file type'),{code:'PUBLICATION_PATH_CONFLICT'});
  }};walk(target);names.sort();
  if(!names.includes('delivery-manifest.json'))return {...result,state:'MANIFEST_MISSING'};
  const bytes=fs.readFileSync(path.join(target,'delivery-manifest.json'));
  if(hash(bytes)!==intent.manifestSha256||bytes.length!==intent.manifestBytes)return {...result,state:'MANIFEST_CONFLICT'};
  const manifest=JSON.parse(bytes);
  if(!Array.isArray(manifest.files)||!manifest.hashes||manifest.files.some(name=>typeof name!=='string'||!name||path.isAbsolute(name)||name.split(/[\\/]/).some(part=>!part||part==='.'||part==='..'))||new Set(manifest.files).size!==manifest.files.length)return {...result,state:'INVALID_MANIFEST'};
  if(JSON.stringify(names)!==JSON.stringify([...manifest.files,'delivery-manifest.json'].sort()))return {...result,state:'FILE_SET_CONFLICT'};
  for(const name of manifest.files)if(hash(fs.readFileSync(path.join(target,name)))!==manifest.hashes[name])return {...result,state:'FILE_CONTENT_CONFLICT',file:name};
  return {...result,state:'FILES_MATCH_INTENT',filesChecked:manifest.files.length};
 }catch(error){return {...result,state:error.code==='PUBLICATION_PATH_CONFLICT'?'PATH_CONFLICT':'OBSERVATION_FAILED',errorCode:error.code??'INVALID_DATA'};}
}
