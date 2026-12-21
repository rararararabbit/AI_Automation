import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {prepareRulePublication,publishRulePublication,recoverRulePublication} from '../../lib/memory-rule-publication.mjs';
import {DatabaseSync} from 'node:sqlite';
import {isBusy} from '../../../core/src/task-runtime/store.mjs';
import {prepareMemoryViews,publishMemoryViews,readMemoryViews,migrateMemoryViews,recoverMemoryViewMigration} from '../../lib/memory-views.mjs';
import {processIdentity} from '../../../core/src/task-runtime/coordinator.mjs';
export const nodeTypes=['source','mode','page_unit','component','issue_pattern','rule','evidence','workflow_run'];
export const edgeTypes=['derived_from','applies_to','verified_by','resolved_by','contradicts','supersedes','related_to'];
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value);
const requireValue=(ok,message)=>{if(!ok)throw new Error('Memory: '+message);};
const text=value=>typeof value==='string'&&value.trim();
const json=file=>fs.readFile(file,'utf8').then(JSON.parse);
export async function load(root){try{return await json(path.join(root,'memory','store.json'));}catch(error){if(error.code==='ENOENT')return{version:1,sources:[],runs:[],rules:[],events:[]};throw error;}}
async function atomic(file,value){await fs.mkdir(path.dirname(file),{recursive:true});const temp=file+'.'+crypto.randomUUID()+'.tmp';try{await fs.writeFile(temp,value);await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}}
function processAlive(pid){try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}}
const busy=()=>new Error('Memory is being updated; ownership must be verified before retrying');
async function ownerOf(lock){try{return JSON.parse(await fs.readFile(path.join(lock,'owner.json'),'utf8'));}catch{return null;}}
// 仅作短互斥，不建业务表或第二套任务状态；进程退出后由SQLite释放锁。
async function withLockGate(lock,fn){
  const gate=new DatabaseSync(lock+'.gate.sqlite');let active=false;
  try{
    gate.exec('PRAGMA busy_timeout=200');
    try{gate.exec('BEGIN IMMEDIATE');active=true;}catch(error){if(isBusy(error))throw busy();throw error;}
    const result=await fn();gate.exec('COMMIT');active=false;return result;
  }finally{if(active)gate.exec('ROLLBACK');gate.close();}
}
async function acquireLock(lock){
  return withLockGate(lock,async()=>{
    let reclaimed=false;
    try{await fs.mkdir(lock);}catch(error){
      if(error.code!=='EEXIST')throw error;
      const owner=await ownerOf(lock);
      if(!Number.isInteger(owner?.pid)||owner.pid<=0)throw busy();
      if(processAlive(owner.pid)){
        const observed=processIdentity(owner.pid);
        if(!owner.processStartedAt||!observed||observed.startedAt===owner.processStartedAt)throw busy();
      }
      await fs.rm(lock,{recursive:true});await fs.mkdir(lock);reclaimed=true;
    }
    const identity=processIdentity(process.pid);
    const owner={pid:process.pid,token:crypto.randomUUID(),processStartedAt:identity?.startedAt??null,attemptedAt:Date.now(),startedAt:new Date().toISOString()};
    try{await fs.writeFile(path.join(lock,'owner.json'),JSON.stringify(owner),{flag:'wx'});await recoverRulePublication(path.dirname(path.dirname(lock)));}
    catch(error){await fs.rm(lock,{recursive:true,force:true});throw error;}
    return {reclaimed,token:owner.token};
  });
}
async function assertOwner(lock,token){if((await ownerOf(lock))?.token!==token)throw new Error('Memory lock ownership changed; stale writer cannot publish');}
async function releaseLock(lock,token){
  return withLockGate(lock,async()=>{if((await ownerOf(lock))?.token===token)await fs.rm(lock,{recursive:true});});
}
async function storeBytes(root){try{return await fs.readFile(path.join(root,'memory','store.json'));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
async function mutate(root,fn,{publish=null,rollback=null,finalize=null,verifyInputs=[]}={}){
  root=path.resolve(root);await fs.mkdir(path.join(root,'memory'),{recursive:true});
  const lock=path.join(root,'memory','.write-lock'),{reclaimed,token}=await acquireLock(lock);
  try{
    const before=await storeBytes(root),base=before===null?null:hash(before);
    const db=before===null?{version:1,sources:[],runs:[],rules:[],events:[]}:JSON.parse(before.toString('utf8'));
    const result=await fn(db);
    if(reclaimed)db.events.push({at:new Date().toISOString(),action:'reclaimed-stale-lock',id:'memory/.write-lock'});
    db.events.push({at:new Date().toISOString(),action:result.action,id:result.id});
    const serialized=JSON.stringify(db,null,2)+'\n';
    // 目录owner仍持有；来源流式复核不占短SQLite gate，也不整文件缓冲。
    for(const input of verifyInputs){const digest=crypto.createHash('sha256');for await(const chunk of createReadStream(input.file))digest.update(chunk);if(digest.digest('hex')!==input.sha256)throw new Error('Memory prepared source changed; stale snapshot cannot be published');}
    await withLockGate(lock,async()=>{
      await assertOwner(lock,token);
      try{
        if(publish)await publish({baseStoreSha256:base,nextStoreSha256:hash(serialized)});
        await assertOwner(lock,token);
        const current=await storeBytes(root);
        if((current===null?null:hash(current))!==base)throw new Error('Memory base changed; stale snapshot cannot overwrite current contents');
        await atomic(path.join(root,'memory','store.json'),serialized);
        if(finalize)await finalize();
      }catch(error){
        const current=await storeBytes(root);
        if(rollback&&(current===null||hash(current)!==hash(serialized)))await rollback();
        throw error;
      }
    });
    return result;
  }finally{await releaseLock(lock,token);}
}
async function sourceInfo(root,file,capture=null){if(/^https?:\/\//.test(file))return{locator:file,checksum:hash(file),checksumKind:'url-only'};const actual=path.resolve(root,file),stat=await fs.stat(actual);requireValue(stat.isFile(),'source is not a file');const digest=crypto.createHash('sha256'),chunks=capture?[]:null;let bytes=0;for await(const chunk of createReadStream(actual)){digest.update(chunk);bytes+=chunk.length;if(chunks)chunks.push(chunk);}if(capture)capture(Buffer.concat(chunks));return{locator:path.relative(root,actual),checksum:digest.digest('hex'),checksumKind:'file-content',bytes};}
export async function register(root,{file,title,kind='requirement',tags=[],note='',excerpt=true}){requireValue(text(file)&&text(title),'source file/title required');requireValue(Array.isArray(tags)&&tags.every(text),'invalid source tags');let captured=null;const info=await sourceInfo(root,file,excerpt!==false&&/\.(md|txt|json|mjs|js|ts|html|css)$/i.test(file)?bytes=>{captured=bytes;}:null);const verifyInputs=info.checksumKind==='file-content'?[{file:path.resolve(root,info.locator),sha256:info.checksum}]:[];return mutate(root,async db=>{const key='source-'+hash(info.locator).slice(0,16),old=db.sources.find(s=>s.id===key);// excerpt:false keeps only the locator and its checksum: a derived artefact can be
// registered for traceability without copying its text into memory, which is what the
// no-retain mode needs (the plan quotes requirement prose).
const summary=excerpt!==false&&info.checksumKind==='file-content'&&/\.(md|txt|json|mjs|js|ts|html|css)$/i.test(info.locator)?captured.toString('utf8').replace(/\s+/g,' ').slice(0,1600):'';const value={id:key,title,kind,tags,note,summary,...info};if(old){if(old.checksum!==info.checksum)value.previousChecksums=[...(old.previousChecksums||[]),old.checksum];Object.assign(old,value);}else db.sources.push(value);return{action:'register-source',id:key,source:value};},{verifyInputs});}
export async function driftedFiles(directory,declared,limit=4){const drifted=[];
for(const [file,digest] of Object.entries(declared)){
  try{if(hash(await fs.readFile(path.join(directory,file)))!==digest)drifted.push(file);}catch{drifted.push(file);}
  if(drifted.length>=limit)break;}
return drifted;}

async function evidence(root,item){requireValue(id(item.id)&&text(item.title)&&text(item.file),'evidence needs id/title/file');const info=await sourceInfo(root,item.file);requireValue(info.checksumKind==='file-content','verification evidence must be a local file');const report=await json(path.resolve(root,item.file));requireValue(['PASS','FAIL','BLOCKED'].includes(report.status),'evidence JSON status must be PASS/FAIL/BLOCKED');
// A hand-written {"status":"PASS"} must not be promotable evidence. This is a
// formality gate (it stops lazy or accidental self-attestation), not a trust
// root: a determined writer can still invent both fields.
requireValue(text(report.generator),'evidence must name the producing verifier in a non-empty "generator" field');
requireValue((Array.isArray(report.checks)&&report.checks.length>0)||(Array.isArray(report.results)&&report.results.length>0)||(Array.isArray(report.items)&&report.items.length>0),'evidence must carry a non-empty checks/results/items array from the verifier run');
// A report that names the artefact it judged is bound to that artefact: editing the
// delivery after the run invalidates the verdict even though the report file itself is
// untouched.
let bound={};
if(report.target&&text(report.target.manifestSha256)&&text(report.target.delivery)){
  const dir=path.resolve(root,report.target.delivery),manifest=path.join(dir,'delivery-manifest.json');
  const bytes=await fs.readFile(manifest);
  requireValue(hash(bytes)===report.target.manifestSha256,'evidence was produced for a different build of this delivery: manifestSha256 mismatch');
  // The manifest lists every shipped file with its own digest, so a post-acceptance edit to
  // any of them is detectable even though the manifest itself is unchanged.
  const drifted=await driftedFiles(dir,JSON.parse(bytes.toString()).hashes||{});
  requireValue(!drifted.length,'delivery changed after acceptance: '+drifted.join(', '));
  bound={deliveryManifest:path.relative(root,manifest),manifestSha256:report.target.manifestSha256};
}
// Diagram/design evidence is bound to its own explicit manifest rather than
// masquerading as a native PC/mobile delivery.
if(report.target&&text(report.target.manifestSha256)&&text(report.target.artifactManifest)){
  const manifest=path.resolve(root,report.target.artifactManifest),bytes=await fs.readFile(manifest);
  requireValue(hash(bytes)===report.target.manifestSha256,'evidence was produced for a different diagram/design manifest');
  const document=JSON.parse(bytes.toString()),drifted=await driftedFiles(path.dirname(manifest),document.hashes||{});
  requireValue(!drifted.length,'diagram/design artefact changed after acceptance: '+drifted.join(', '));
  bound={artifactManifest:path.relative(root,manifest),manifestSha256:report.target.manifestSha256};
}
return{id:item.id,title:item.title,file:info.locator,checksum:info.checksum,status:report.status,...bound};}
export async function record(root,run){requireValue(id(run.id)&&id(run.taskId)&&text(run.title),'run id/taskId/title required');requireValue(['PASS','FAIL','BLOCKED'].includes(run.status),'invalid run status');for(const key of ['sources','modes','components','pages','issues','evidence'])requireValue(Array.isArray(run[key]),'run.'+key+' must be an array');requireValue(run.sources.every(id)&&run.modes.every(id)&&run.components.every(id),'invalid run references');return mutate(root,async db=>{requireValue(!db.runs.some(r=>r.id===run.id),'run ids are immutable; use a new id');if(run.supersedes)requireValue(Array.isArray(run.supersedes)&&run.supersedes.every(key=>db.runs.some(r=>r.id===key&&r.taskId===run.taskId)),'run supersession must name earlier runs of the same task');for(const source of run.sources)requireValue(db.sources.some(s=>s.id===source),'unknown source '+source);const proof=await Promise.all(run.evidence.map(e=>evidence(root,e)));requireValue(new Set(proof.map(e=>e.id)).size===proof.length,'duplicate evidence ids');if(run.status==='PASS')requireValue(proof.length&&proof.every(e=>e.status==='PASS'),'successful run needs passing evidence');for(const page of run.pages)requireValue(id(page.id)&&text(page.title)&&run.modes.includes(page.mode),'invalid page/mode');for(const issue of run.issues){requireValue(id(issue.id)&&text(issue.title)&&text(issue.summary),'invalid issue');requireValue(['open','resolved'].includes(issue.status),'invalid issue status');if(issue.status==='resolved')requireValue(text(issue.resolution)&&proof.some(e=>e.status==='PASS'),'resolved issue needs resolution and passing evidence');if(issue.candidate)requireValue(text(issue.candidate.text)&&text(issue.candidate.topic)&&text(issue.candidate.validation),'candidate needs generic text, topic and validation');}const saved={...run,evidence:proof,sourceChecksums:Object.fromEntries(run.sources.map(key=>[key,db.sources.find(s=>s.id===key).checksum])),at:new Date().toISOString()};db.runs.push(saved);return{action:'record-run',id:run.id,run:saved};});}
export async function lint(root){return lintSnapshot(root,await load(root));}
async function lintSnapshot(root,db){const issues=[];for(const source of db.sources){try{const now=await sourceInfo(root,source.locator);if(now.checksum!==source.checksum)issues.push({type:'stale-source',id:source.id});}catch(error){issues.push({type:'missing-source',id:source.id,message:error.message});}}for(const run of db.runs){for(const key of run.sources)if(db.sources.find(s=>s.id===key)?.checksum!==run.sourceChecksums[key])issues.push({type:'run-source-changed',id:run.id,source:key});for(const e of run.evidence){try{if(hash(await fs.readFile(path.resolve(root,e.file)))!==e.checksum)issues.push({type:'stale-evidence',id:run.id,evidence:e.id});}catch{issues.push({type:'missing-evidence',id:run.id,evidence:e.id});}
  if(e.manifestSha256){const manifestRef=e.deliveryManifest||e.artifactManifest;try{const manifest=path.resolve(root,manifestRef),bytes=await fs.readFile(manifest);
    if(hash(bytes)!==e.manifestSha256)issues.push({type:'stale-evidence',id:run.id,evidence:e.id,reason:'artifact-manifest-rewritten',file:manifestRef});
    else{const drifted=await driftedFiles(path.dirname(manifest),(JSON.parse(bytes.toString()).hashes)||{});
      if(drifted.length)issues.push({type:'stale-evidence',id:run.id,evidence:e.id,reason:'artifact-changed-after-acceptance',files:drifted,file:manifestRef});}}
  catch{issues.push({type:'stale-evidence',id:run.id,evidence:e.id,reason:'artifact-missing',file:manifestRef});}}}}for(const rule of db.rules){try{if(hash(await fs.readFile(path.join(root,'ref/learned',rule.id+'.md')))!==rule.fileChecksum)issues.push({type:'changed-rule',id:rule.id});}catch{issues.push({type:'missing-rule',id:rule.id});}}return{status:issues.length?'FAIL':'PASS',issues};}
export async function derive(root){return deriveSnapshot(root,await load(root));}
async function deriveSnapshot(root,db){const validation=await lintSnapshot(root,db),nodes=new Map(),edges=[];const add=(type,key,title,extra={})=>{const nodeId=type+':'+key;nodes.set(nodeId,{...nodes.get(nodeId),...extra,id:nodeId,type,title});return nodeId;},link=(from,to,type)=>{requireValue(edgeTypes.includes(type),'unknown edge');if(!edges.some(e=>e.from===from&&e.to===to&&e.type===type))edges.push({from,to,type});};for(const s of db.sources)add('source',s.id,s.title,{...s,id:'source:'+s.id});for(const run of db.runs){const r=add('workflow_run',run.id,run.title,{status:run.status,at:run.at,taskId:run.taskId,work:run.work,output:run.output,active:!db.runs.some(other=>other.supersedes?.includes(run.id))});for(const key of run.supersedes||[])link(r,'workflow_run:'+key,'supersedes');for(const key of run.sources)link(r,'source:'+key,'derived_from');for(const mode of run.modes)link(r,add('mode',mode,mode),'applies_to');for(const c of run.components)link(r,add('component',c,c),'applies_to');for(const p of run.pages){const n=add('page_unit',run.id+'.'+p.id,p.title,{mode:p.mode,template:p.template});link(n,r,'derived_from');link(n,add('mode',p.mode,p.mode),'applies_to');}for(const proof of run.evidence){const n=add('evidence',run.id+'.'+proof.id,proof.title,proof);link(r,n,'verified_by');}for(const issue of run.issues){const n=add('issue_pattern',issue.id,issue.title,{summary:issue.summary,status:issue.status});link(n,r,issue.status==='resolved'?'resolved_by':'related_to');for(const mode of run.modes)link(n,add('mode',mode,mode),'applies_to');}}for(const rule of db.rules){const n=add('rule',rule.id,rule.title,{...rule,ruleId:rule.id,id:'rule:'+rule.id,active:!db.rules.some(other=>other.supersedes?.includes(rule.id)),ruleCurrent:!validation.issues.some(issue=>issue.id===rule.id),evidenceCurrent:rule.runIds.every(key=>!validation.issues.some(issue=>issue.id===key||db.runs.find(run=>run.id===key)?.sources.includes(issue.id)))});link(n,'issue_pattern:'+rule.issueId,'derived_from');for(const old of rule.supersedes||[])link(n,'rule:'+old,'supersedes');for(const key of rule.runIds){link(n,'workflow_run:'+key,'verified_by');for(const mode of db.runs.find(r=>r.id===key)?.modes||[])link(n,add('mode',mode,mode),'applies_to');}}
const candidates=[];for(const key of new Set(db.runs.flatMap(r=>r.issues.map(i=>i.id)))){const runs=db.runs.filter(r=>!db.runs.some(other=>other.supersedes?.includes(r.id))&&r.status==='PASS'&&r.issues.some(i=>i.id===key&&i.status==='resolved'&&i.candidate));const definitions=runs.map(r=>r.issues.find(i=>i.id===key).candidate);const fresh=runs.filter(r=>!validation.issues.some(i=>i.id===r.id||r.sources.includes(i.id)));const values=new Set(definitions.map(d=>JSON.stringify(d)));const conflicts=values.size>1;const latest=db.runs.flatMap(r=>r.issues).filter(i=>i.id===key).at(-1);if(conflicts&&runs.length>1)link('workflow_run:'+runs[0].id,'workflow_run:'+runs[1].id,'contradicts');candidates.push({id:key,runIds:runs.map(r=>r.id),definition:definitions[0]||null,eligible:new Set(fresh.map(r=>r.taskId)).size>=2&&!conflicts&&latest?.status==='resolved',reason:latest?.status==='open'?'latest occurrence is unresolved':conflicts?'conflicting resolutions':new Set(fresh.map(r=>r.taskId)).size<2?'needs two independent tasks with current passing evidence':'ready for explicit review'});}
return{version:1,nodes:[...nodes.values()],edges,validation,candidates,counts:Object.fromEntries(nodeTypes.map(type=>[type,[...nodes.values()].filter(n=>n.type===type).length])),events:db.events};}
async function writeViews(root,memory,data,db){for(const [name,value]of Object.entries({nodes:data.nodes,edges:data.edges,summary:{counts:data.counts,validation:data.validation}}))await atomic(path.join(memory,'graph',name+'.json'),JSON.stringify(value,null,2)+'\n');const lines=['# 经验索引','',...data.nodes.map(n=>`- [${n.title.replace(/[\[\]\r\n]/g,' ')}](pages/${encodeURIComponent(n.id.replace(':','--'))}.md) · ${n.type}`)];await atomic(path.join(memory,'wiki/index.md'),lines.join('\n')+'\n');for(const node of data.nodes){const related=data.edges.filter(e=>e.from===node.id||e.to===node.id);await atomic(path.join(memory,'wiki/pages',node.id.replace(':','--')+'.md'),`# ${node.title.replace(/[\r\n]/g,' ')}\n\n类型：${node.type}\n\n${node.summary||''}\n\n`+'```json\n'+JSON.stringify({node,relations:related},null,2)+'\n```\n');}await atomic(path.join(memory,'wiki/log.md'),'# 记忆变更\n\n'+data.events.map(e=>`${e.at} · ${e.action} · ${e.id}`).join('\n')+'\n');const hotspots=data.nodes.filter(n=>['mode','component','issue_pattern'].includes(n.type)).map(n=>({id:n.id,title:n.title,uses:data.edges.filter(e=>e.to===n.id||e.from===n.id).length})).sort((a,b)=>b.uses-a.uses);for(const [name,value]of Object.entries({'hotspots':hotspots,'gaps':[...data.validation.issues,...data.nodes.filter(n=>n.type==='issue_pattern'&&n.status==='open').map(n=>({type:'open-issue',id:n.id,title:n.title,summary:n.summary}))],'promotion-candidates':data.candidates,'recent-changes':data.events.slice(-30).reverse()})){await atomic(path.join(memory,'reports',name+'.json'),JSON.stringify(value,null,2)+'\n');await atomic(path.join(memory,'reports',name+'.md'),'# '+name+'\n\n```json\n'+JSON.stringify(value,null,2)+'\n```\n');}await atomic(path.join(memory,'sources/manifest.json'),JSON.stringify({version:1,sources:db.sources},null,2)+'\n');return{status:data.validation.status,counts:data.counts,candidates:data.candidates};}
// 先在私有代次中完成全部派生，再在短发布区核对基础摘要并切换唯一指针。
// publishViews=false 时只做"派生＋在私有代次里写好普通文件"，不进发布区、不切指针、不建任何运行时链接。
// 受管写根里不许出现符号链接（Core 的输出面判定会把非常规文件判为不可核），所以链接的发布权交给宿主收尾；
// 默认 true 保持既有入口（scripts/memory.mjs 的 build 子命令、非受管旧链）逐字节同样的行为。
export async function build(root,{migrateViews=false,publishViews=true}={}){
  requireValue(typeof migrateViews==='boolean','migrateViews must be boolean');
  requireValue(typeof publishViews==='boolean','publishViews must be boolean');let migration=null;
  root=path.resolve(root);const before=await storeBytes(root),base=before===null?null:hash(before);
  const db=before===null?{version:1,sources:[],runs:[],rules:[],events:[]}:JSON.parse(before.toString('utf8'));
  const data=await deriveSnapshot(root,db);
  const prepared=await prepareMemoryViews(root,{sourceStoreSha256:base,sourceBytes:before??Buffer.from(JSON.stringify(db)),write:directory=>writeViews(root,directory,data,db)});
  const lock=path.join(root,'memory','.write-lock'),{token,reclaimed}=await acquireLock(lock);
  try{
    await withLockGate(lock,async()=>{
      await assertOwner(lock,token);const current=await storeBytes(root);
      if((current===null?null:hash(current))!==base)throw new Error('Memory base changed; derived generation must be rebuilt');
      if(publishViews){
        await recoverMemoryViewMigration(root);
        if(migrateViews)migration=await migrateMemoryViews(root,prepared.generation);
        else await publishMemoryViews(root,prepared.generation);
      }
    });
  }finally{await releaseLock(lock,token);}
  // published 与 generation 分开报：拿到一个代次目录 ≠ 视图已发布（受管阶段就是前者）。
  return{status:data.validation.status,counts:data.counts,candidates:data.candidates,generation:prepared.generation,directory:prepared.directory,recoveredWriter:reclaimed,migration,published:publishViews===true};
}
export async function readBuildSnapshot(root){return readMemoryViews(path.resolve(root));}

export async function query(root,{text:input='',mode,type,hops=1}={}){requireValue(!type||nodeTypes.includes(type),'unknown node type');requireValue(Number.isInteger(hops)&&hops>=0&&hops<=3,'hops must be 0..3');const data=await derive(root),terms=input.toLowerCase().split(/\s+/).filter(Boolean);let hits=data.nodes.filter(n=>(!type||n.type===type)&&terms.every(t=>JSON.stringify(n).toLowerCase().includes(t)));if(mode){const modeId='mode:'+mode,connected=new Set(data.edges.filter(e=>e.to===modeId).map(e=>e.from));hits=hits.filter(n=>n.id===modeId||connected.has(n.id));}const selected=new Set(hits.map(n=>n.id));for(let i=0;i<hops;i++)for(const edge of data.edges.filter(e=>selected.has(e.from)||selected.has(e.to))){selected.add(edge.from);selected.add(edge.to);}return{status:data.validation.status,hits,related:data.nodes.filter(n=>selected.has(n.id)&&!hits.includes(n)),edges:data.edges.filter(e=>selected.has(e.from)&&selected.has(e.to)),warnings:data.validation.issues};}
export async function prune(root,{rule=null,staleAll=false}={}){
  // Accept both the store id and the graph node id reported by recommend().
  if(typeof rule==='string')rule=rule.replace(/^rule:/,'');
  requireValue(staleAll||id(rule),'prune requires --rule <id> or --stale-all');
  root=path.resolve(root);
  return mutate(root,async db=>{
    if(!staleAll)requireValue(db.rules.some(item=>item.id===rule),'unknown rule '+rule);
    const ruleIds=staleAll?db.rules.map(item=>item.id):[rule];
    const affected=new Set();
    for(const item of db.rules.filter(r=>ruleIds.includes(r.id)))for(const runId of item.runIds||[])affected.add(runId);
    for(const source of db.sources){
      if(source.checksumKind!=='file-content')continue;
      const info=await sourceInfo(root,source.locator);
      if(info.checksum!==source.checksum)source.previousChecksums=[...(source.previousChecksums||[]),source.checksum];
      source.checksum=info.checksum;source.bytes=info.bytes;
    }
    for(const run of db.runs){
      if(!staleAll&&!affected.has(run.id))continue;
      for(const item of run.evidence){const info=await sourceInfo(root,item.file);item.checksum=info.checksum;}
      for(const key of Object.keys(run.sourceChecksums||{})){const source=db.sources.find(s=>s.id===key);if(source)run.sourceChecksums[key]=source.checksum;}
    }
    for(const item of db.rules.filter(r=>ruleIds.includes(r.id))){
      try{item.fileChecksum=hash(await fs.readFile(path.join(root,'ref','learned',item.id+'.md')));}catch{}
    }
    return {action:'prune-rebaseline',id:ruleIds.join(',')||'sources',rules:ruleIds,runs:db.runs.filter(r=>staleAll||affected.has(r.id)).map(r=>r.id)};
  });
}

export async function promote(root,issueId,review){
  requireValue(text(review.reviewer)&&review.decision==='approve'&&review.scope==='generic'&&text(review.rationale),'explicit generic-scope review required');
  requireValue(text(review.ruleId)&&id(review.ruleId)&&text(review.title),'rule id/title required');
  requireValue(review.policy&&id(review.policy.key)&&text(review.policy.value),'structured policy key/value required');
  root=path.resolve(root);let publication=null;
  return mutate(root,async db=>{
    // 取得写权后重新核对证据，不沿用等锁之前算出的晋升资格。
    const graph=await derive(root),candidate=graph.candidates.find(c=>c.id===issueId);
    requireValue(candidate?.eligible,'candidate is not eligible');
    requireValue(!db.rules.some(r=>r.id===review.ruleId),'rule already exists');
    const supersedes=review.supersedes||[];
    requireValue(Array.isArray(supersedes)&&supersedes.every(key=>db.rules.some(r=>r.id===key)),'invalid superseded rule');
    const active=db.rules.filter(r=>!db.rules.some(other=>other.supersedes?.includes(r.id)));
    const conflicts=active.filter(r=>r.policy.key===review.policy.key&&r.policy.value!==review.policy.value);
    requireValue(conflicts.every(r=>supersedes.includes(r.id)),'conflicting policy requires explicit supersession');
    const rule={id:review.ruleId,title:review.title,issueId,text:candidate.definition.text,validation:candidate.definition.validation,topic:candidate.definition.topic,runIds:candidate.runIds,reviewer:review.reviewer,rationale:review.rationale,policy:review.policy,supersedes};
    const target=path.join(root,'ref','learned',rule.id+'.md');
    try{await fs.access(target);throw new Error('Rule target already exists');}catch(error){if(error.code!=='ENOENT')throw error;}
    const content=`# ${rule.title}\n\n${rule.text}\n\n验证：${rule.validation}\n\n评审：${rule.reviewer}\n\n依据：${rule.runIds.join(', ')}\n\n规则仅用于本项目，不覆盖用户当前要求或技能基础契约。\n`;
    rule.fileChecksum=hash(content);publication={target,content,rule};db.rules.push(rule);
    return{action:'promote-rule',id:rule.id,rule,target};
  },{
    publish:async binding=>{
      const journal=await prepareRulePublication(root,{...binding,rule:publication.rule,content:publication.content});
      await publishRulePublication(root,journal);
    },
    rollback:()=>recoverRulePublication(root),
    finalize:()=>recoverRulePublication(root),
  });
}

// A change to a source, an evidence file or a rule must not silently leave an old verdict standing: the pilot
// has already had a report keep recommending a design after the bytes behind it moved. This is that half said
// out loud - not stored (a stored void could itself go stale) but derived every time from what lint can see, so
// it always names the object that is no longer backed and the file whose bytes stopped matching.
export async function invalidations(root) {
  const db = await load(root), validation = await lint(root), voided = [];
  for (const issue of validation.issues) {
    if (issue.type === 'stale-source' || issue.type === 'missing-source') {
      for (const run of db.runs.filter(r => r.sources.includes(issue.id))) {
        voided.push({ voided: `workflow_run:${run.id}`, kind: 'verdict', because: issue.type, object: issue.id, detail: '登记的资料 checksum 已不等于现在的字节，这次运行据以判定的资料不再是同一份' });
      }
    }
    if (issue.type === 'run-source-changed') {
      voided.push({ voided: `workflow_run:${issue.id}`, kind: 'verdict', because: issue.type, object: issue.source, detail: '运行引用的资料被改动过，其中的 supported／resolved 结论不再成立' });
    }
    if (issue.type === 'stale-evidence' || issue.type === 'missing-evidence') {
      voided.push({ voided: `workflow_run:${issue.id}`, kind: 'evidence', because: issue.type, object: issue.evidence ?? null,
        ...(issue.file ? { artifact: issue.file } : {}), ...(issue.reason ? { reason: issue.reason } : {}) });
    }
    if (issue.type === 'changed-rule' || issue.type === 'missing-rule') {
      const rule = db.rules.find(r => r.id === issue.id);
      voided.push({ voided: `rule:${issue.id}`, kind: 'rule-file', because: issue.type, object: issue.id, detail: '规则正文文件与晋升时登记的摘要不符（或被删除），这条规则不再是当时那一条' });
      if (rule?.reviewer) {
        voided.push({ voided: `signoff:${issue.id}`, kind: 'sign-off', because: issue.type, object: rule.id, reviewer: rule.reviewer, detail: '签核所针对的规则文件已变，这次人工批准随之失效；要恢复需重新评审' });
      }
    }
  }
  for (const rule of db.rules) {
    const stale = rule.runIds.filter(key => validation.issues.some(entry => entry.id === key
      || db.runs.find(r => r.id === key)?.sources.includes(entry.id)
      || db.runs.find(r => r.id === key)?.evidence.some(e => e.id === entry.id)));
    if (stale.length) {
      voided.push({ voided: `rule:${rule.id}`, kind: 'supporting-evidence', because: 'stale-run', object: stale, detail: '规则的佐证运行中有结论不再被字节支持，晋升依据不足，需重新以两次独立任务核验' });
    }
  }
  return { status: voided.length ? 'INVALIDATED' : 'CURRENT', count: voided.length, voided };
}
