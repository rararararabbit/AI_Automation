import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export function planningRepairError(message,repair){
 return Object.assign(new Error(message),{planningRecovery:{schemaVersion:'prototype-builder.planning-recovery/v1',status:'REQUIRES_AUTHORED_REPAIR',productionApproved:false,...repair}});
}
export function absolutePlanningArguments(args){
 const paths=new Set(['--plan','--output','--packet','--decisions','--answers','--out']);
 return args.map((value,index)=>index&&paths.has(args[index-1])?path.resolve(value):value);
}
// Guidance only: recheck a saved preparation's exact local source bytes. Never
// copy an arbitrary normalized file, rewrite an input, or exempt a source gate.
export function boundPlanSourceRecovery(error,{planFile,args}={}){
 if(!planFile||/cleanedRequirement/u.test(String(error?.message))||!/(?:plan\.requirement|requirement.*(?:directory|snapshot|source)|normalized.*(?:snapshot|directory)|ENOENT)/iu.test(String(error?.message)))return null;
 try{
  const target=path.resolve(planFile),root=fs.realpathSync(path.dirname(target));
  const metadata=JSON.parse(fs.readFileSync(target+'.review.json','utf8'));
  const binding=metadata.sourceBinding,expected=binding?.requirement?.sha256||metadata.requirementSha256;
  if(!/^[a-f0-9]{64}$/u.test(expected||''))return null;
  const proposed=binding?.requirement?.path||(metadata.plan?.requirement?path.resolve(root,metadata.plan.requirement):null);
  if(!proposed)return null;
  const source=fs.realpathSync(proposed);
  if(!source.startsWith(root+path.sep)||!fs.statSync(source).isFile())return null;
  const bytes=fs.readFileSync(source),sha256=crypto.createHash('sha256').update(bytes).digest('hex');
  if(sha256!==expected)return null;
  const authored=JSON.parse(fs.readFileSync(target,'utf8'));
  if(typeof authored.requirement!=='string'||path.resolve(root,authored.requirement)===source)return null;
  return {schemaVersion:'prototype-builder.planning-recovery/v1',status:'REQUIRES_AUTHORED_REPAIR',productionApproved:false,
   command:args[0],code:'RESTORE_BOUND_PLAN_SOURCE',reason:error.message,
   nextAction:{kind:'REPAIR_PLAN_SOURCE_REFERENCE',file:target,jsonPath:'$.requirement',value:path.relative(root,source),
    instruction:'Restore only plan.requirement to the hash-verified preparation snapshot below. Keep this plan in its current directory and preserve the frozen source/input companions. Do not substitute an external normalized file or rerun prepare to recover this existing binding.'},
   sourceBinding:{path:source,sha256,bytes:bytes.length},retryArguments:absolutePlanningArguments(args),
   retryAfter:'Repair the named plan path; the unchanged source and normal review gates are rechecked on retry.'};
 }catch{return null;}
}
