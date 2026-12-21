import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {digestOf} from '../../core/src/design-contracts.mjs';
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const active=root=>path.join(root,'memory','.rule-publication.json');
const stat=file=>fs.lstat(file,{bigint:true}).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
const same=(a,b)=>a&&String(a.ino)===b.ino&&String(a.dev)===b.dev;
async function exclusiveJson(file,value){
 const temporary=file+'.'+crypto.randomUUID()+'.tmp';
 try{const handle=await fs.open(temporary,'wx');try{await handle.writeFile(JSON.stringify(value,null,2)+'\n');await handle.sync();}finally{await handle.close();}await fs.link(temporary,file);}
 finally{await fs.rm(temporary,{force:true});}
}
async function paths(root,journal){
 if(journal.schemaVersion!=='yondesign.rule-publication/v1'||!/^[-a-f0-9]{36}$/.test(journal.id??'')
   ||!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(journal.ruleId??'')||!/^[a-f0-9]{64}$/.test(journal.fileSha256??'')
   ||!/^[a-f0-9]{64}$/.test(journal.recordSha256??'')||!/^\d+$/.test(journal.identity?.ino??'')||!/^\d+$/.test(journal.identity?.dev??''))throw Error('Invalid rule publication journal');
 const target=path.join(root,'ref','learned',journal.ruleId+'.md');
 const stage=path.join(root,'memory','.rule-staging',journal.id+'.md');
 const realRoot=await fs.realpath(root);
 for(const file of [target,stage]){
  const parent=await fs.realpath(path.dirname(file));
  if(parent!==realRoot&&!parent.startsWith(realRoot+path.sep))throw Error('Rule publication path leaves project root');
 }
 return{target,stage};
}
export async function prepareRulePublication(root,{rule,content,baseStoreSha256,nextStoreSha256}){
 const id=crypto.randomUUID(),directory=path.join(root,'memory','.rule-staging');
 await fs.mkdir(directory,{recursive:true});await fs.mkdir(path.join(root,'ref','learned'),{recursive:true});
 const realRoot=await fs.realpath(root);
 for(const parent of [directory,path.join(root,'ref','learned')]){const real=await fs.realpath(parent);if(real!==realRoot&&!real.startsWith(realRoot+path.sep))throw Error('Rule publication path leaves project root');}
 const stage=path.join(directory,id+'.md'),handle=await fs.open(stage,'wx');let identity;
 try{await handle.writeFile(content);await handle.sync();const observed=await handle.stat({bigint:true});identity={ino:String(observed.ino),dev:String(observed.dev)};}finally{await handle.close();}
 const journal={schemaVersion:'yondesign.rule-publication/v1',id,ruleId:rule.id,fileSha256:hash(content),recordSha256:digestOf(rule),baseStoreSha256,nextStoreSha256,identity};
 await paths(root,journal);await exclusiveJson(active(root),journal);return journal;
}
export async function publishRulePublication(root,journal){
 const {target,stage}=await paths(root,journal);
 if(!same(await stat(stage),journal.identity)||hash(await fs.readFile(stage))!==journal.fileSha256)throw Error('Staged rule content changed');
 await fs.link(stage,target);
}
export async function recoverRulePublication(root){
 const pending=await stat(active(root));if(!pending)return null;if(!pending.isFile())throw Error('Rule publication journal is not a regular file');
 const journal=JSON.parse(await fs.readFile(active(root),'utf8')),{target,stage}=await paths(root,journal);
 const bytes=await fs.readFile(path.join(root,'memory','store.json')).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
 const db=bytes?JSON.parse(bytes.toString('utf8')):{rules:[]};
 const stageIdentity=await stat(stage);
 if(stageIdentity&&(!stageIdentity.isFile()||!same(stageIdentity,journal.identity)||hash(await fs.readFile(stage))!==journal.fileSha256))throw Error('Staged rule changed; all files preserved');
 const record=db.rules?.find(row=>row.id===journal.ruleId);
 let current=await stat(target),state;
 if(record){
  if(digestOf(record)!==journal.recordSha256)throw Error('Stored rule conflicts with pending publication; all files preserved');
  if(!current){await publishRulePublication(root,journal);current=await stat(target);}
  if(!current.isFile()||hash(await fs.readFile(target))!==journal.fileSha256)throw Error('Committed rule file changed; all files preserved');
  state='committed';
 }else{
  if(same(current,journal.identity)){
   if(!stageIdentity)throw Error('Rule publication ownership proof is missing; file preserved');
   if(!current.isFile()||hash(await fs.readFile(target))!==journal.fileSha256)throw Error('Uncommitted rule file changed; all files preserved');
   await fs.unlink(target);
  }
  state='rolled-back';
 }
 const history=path.join(root,'memory','.rule-publications');await fs.mkdir(history,{recursive:true});
 const receipt=path.join(history,journal.id+'.json');
 try{await exclusiveJson(receipt,{...journal,state});}catch(error){if(error.code!=='EEXIST')throw error;if(JSON.parse(await fs.readFile(receipt,'utf8')).state!==state)throw Error('Rule publication history conflicts');}
 const staged=await stat(stage);
 if(staged){if(!same(staged,journal.identity)||hash(await fs.readFile(stage))!==journal.fileSha256)throw Error('Staged rule was replaced; preserved');await fs.unlink(stage);}
 await fs.unlink(active(root));return{id:journal.id,state};
}
