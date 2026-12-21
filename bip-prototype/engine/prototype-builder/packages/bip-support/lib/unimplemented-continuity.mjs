import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const valid = value => /^[a-f0-9]{64}$/.test(value || '');
const scope = (stateDir,task,requirement) => path.join(stateDir,'unimplemented-continuity',hash(task),hash(requirement));
// A scope is single-writer for the complete production transaction; an abandoned lock
// fails closed until an operator verifies that the previous process is no longer running.
export async function acquireContinuity({stateDir,task,requirement}) {
 const dir=scope(stateDir,task,requirement); await fs.mkdir(dir,{recursive:true}); const lock=path.join(dir,'.run.lock');
 try { await fs.mkdir(lock); } catch(error) { if(error.code==='EEXIST') throw Error('同任务同需求正在生成或存在未清理锁；请等待，异常中断后先核实旧进程再处理锁。'); throw error; }
 const released=path.join(dir,'.released-'+crypto.randomUUID());
 return async()=>{
  // Keep the released marker; this is a state transition, not deletion.
  // The random destination is unique to this acquisition and must not exist.
  try { await fs.lstat(released); throw Error('释放标识已存在，拒绝覆盖'); } catch(error) { if(error.code!=='ENOENT')throw error; }
  await fs.rename(lock,released);
 };
}
// A completed atomic snapshot is evidence of a plan declaration, not of authorship or implementation.
export async function recordUnimplemented({stateDir,task,requirement,planBytes,items,runId}) {
 if (!Array.isArray(items) || !items.length) return;
 if (!items.every(x => typeof x?.sourceQuote === 'string' && x.sourceQuote.trim())) throw Error('未实现项缺少需求原文，不可记录连续性');
 if (!/^run-[\w.-]+$/.test(runId)) throw Error('非法运行标识');
 const dir=scope(stateDir,task,requirement); await fs.mkdir(dir,{recursive:true});
 const data={schema:1,taskSha256:hash(task),requirementSha256:hash(requirement),planSha256:hash(planBytes),quotes:[...new Set(items.map(x=>hash(x.sourceQuote.trim())))].sort()};
 const dest=path.join(dir,runId+'.json');
 // Exclusive write under the scope lock; incomplete JSON after a crash is UNVERIFIABLE.
 await fs.writeFile(dest,JSON.stringify(data),{flag:'wx',mode:0o600});
}
export async function inspectUnimplemented({stateDir,task,requirement,items=[]}) {
 const dir=scope(stateDir,task,requirement); let entries;
 try { entries=await fs.readdir(dir,{withFileTypes:true}); } catch(e){if(e.code==='ENOENT')entries=[];else throw e;}
 const current=new Set(items.map(x=>typeof x?.sourceQuote==='string'?hash(x.sourceQuote.trim()):'')); const prior=new Set(), recorded=new Map();
 for(const entry of entries){
  if(entry.name === '.run.lock') continue;
  if(entry.isDirectory() && /^\.released-[0-9a-f-]{36}$/.test(entry.name)) continue;
  if(entry.name.endsWith('.tmp')) return {status:'UNVERIFIABLE',pending:[]};
  if(!entry.isFile()||!/^run-[\w.-]+\.json$/.test(entry.name)) return {status:'UNVERIFIABLE',pending:[]};
  let d;try{d=JSON.parse(await fs.readFile(path.join(dir,entry.name),'utf8'));}catch{return {status:'UNVERIFIABLE',pending:[]};}
  if(d.schema!==1||d.taskSha256!==hash(task)||d.requirementSha256!==hash(requirement)||!valid(d.planSha256)||!Array.isArray(d.quotes)||!d.quotes.length||!d.quotes.every(valid))return {status:'UNVERIFIABLE',pending:[]};
  recorded.set(entry.name,d); for(const q of d.quotes)if(!current.has(q))prior.add(q);
 }
 // An older failure can corroborate that a snapshot was moved or is absent, but
 // old receipts do not authenticate the task identity or origin. Never upgrade it.
 let runs;try{runs=await fs.readdir(stateDir,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')runs=[];else throw e;}
 for(const run of runs){
  if(!run.isDirectory()||!/^run-[\w.-]+$/.test(run.name))continue;
  const dir=path.join(stateDir,run.name);let failure,planBytes,oldRequirement;
  try{failure=JSON.parse(await fs.readFile(path.join(dir,'failure.json'),'utf8'));}catch{continue;}
  if(failure.status!=='FAIL'||typeof failure.message!=='string'||!failure.message.startsWith('需求仍有未实现项'))continue;
  try{planBytes=await fs.readFile(path.join(dir,'plan.json'),'utf8');oldRequirement=await fs.readFile(path.join(dir,'requirement.md'),'utf8');}catch{continue;}
  let plan;try{plan=JSON.parse(planBytes);}catch{continue;}
  if(plan.name!==task||hash(oldRequirement)!==hash(requirement))continue;
  const missing=plan.requirementCoverage?.unimplemented;
  if(!Array.isArray(missing)||!missing.length||!missing.every(x=>typeof x?.sourceQuote==='string'&&x.sourceQuote.trim()))return {status:'UNVERIFIABLE',pending:[]};
  const record=recorded.get(run.name+'.json');
  const expected=[...new Set(missing.map(x=>hash(x.sourceQuote.trim())))].sort();
  if(!record||record.planSha256!==hash(planBytes)||JSON.stringify(record.quotes)!==JSON.stringify(expected))return {status:'UNVERIFIABLE',pending:[]};
 }
 return prior.size?{status:'NEEDS_REVIEW',pending:[...prior].sort()}:{status:recorded.size?'UNCHANGED':'NOT_DECLARED',pending:[]};
}
