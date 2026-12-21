import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
const names=['graph','wiki','reports','sources'];
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const pointer=root=>path.join(root,'memory','.current-build');
async function filesIn(root,prefix=''){
 const files=[];
 for(const entry of await fs.readdir(path.join(root,prefix),{withFileTypes:true})){
  const rel=prefix?prefix+'/'+entry.name:entry.name;
  if(entry.isDirectory())files.push(...await filesIn(root,rel));
  else if(entry.isFile())files.push(rel);
  else throw Error('Memory generation contains a non-regular entry');
 }
 return files.sort();
}
async function verify(root,generation){
 if(!/^[a-f0-9]{64}$/.test(generation))throw Error('Memory generation identity is invalid');
 const directory=path.join(root,'memory','view-generations',generation);
 for(const location of [path.dirname(directory),directory]){const stat=await fs.lstat(location);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('Memory generation directory is not a real directory');}
 const bytes=await fs.readFile(path.join(directory,'manifest.json'));
 if(hash(bytes)!==generation)throw Error('Memory generation manifest digest mismatch');
 const manifest=JSON.parse(bytes.toString('utf8')),contents=Object.create(null);
 if(manifest.schemaVersion!=='yondesign.memory-views/v1'||!Array.isArray(manifest.files))throw Error('Memory generation manifest is invalid');
 const expected=manifest.files.map(row=>row.path).sort();
 const actual=(await filesIn(directory)).filter(rel=>rel!=='manifest.json');
 if(JSON.stringify(expected)!==JSON.stringify(actual))throw Error('Memory generation file set mismatch');
 for(const row of manifest.files){
  if(row.path==='manifest.json'||path.isAbsolute(row.path)||row.path.split('/').includes('..'))throw Error('Memory generation file path is invalid');
  const content=await fs.readFile(path.join(directory,row.path));
  if(hash(content)!==row.sha256||content.length!==row.bytes)throw Error('Memory generation file digest mismatch: '+row.path);
  contents[row.path]=content.toString('utf8');
 }
 return {generation,directory,manifest,contents};
}
export async function prepareMemoryViews(root,{sourceStoreSha256,sourceBytes,write}){
 const parent=path.join(root,'memory','view-generations');await fs.mkdir(parent,{recursive:true});
 const parentStat=await fs.lstat(parent);if(!parentStat.isDirectory()||parentStat.isSymbolicLink())throw Error('Memory generation directory is not a real directory');
 const staging=await fs.mkdtemp(path.join(parent,'.pending-'));
 await write(staging);await fs.writeFile(path.join(staging,'source-store.json'),sourceBytes);
 const files=[];
 for(const rel of await filesIn(staging)){const bytes=await fs.readFile(path.join(staging,rel));files.push({path:rel,sha256:hash(bytes),bytes:bytes.length});}
 const bytes=Buffer.from(JSON.stringify({schemaVersion:'yondesign.memory-views/v1',sourceStoreSha256,files},null,2)+'\n');
 const generation=hash(bytes),directory=path.join(parent,generation);
 await fs.writeFile(path.join(staging,'manifest.json'),bytes);
 try{await fs.rename(staging,directory);}catch(error){
  if(!['EEXIST','ENOTEMPTY'].includes(error.code))throw error;
  await verify(root,generation);await fs.rm(staging,{recursive:true});
 }
 await verify(root,generation);return{generation,directory};
}
export async function publishMemoryViews(root,generation){
 await verify(root,generation);
 const memory=path.join(root,'memory');
 // 所有旧路径先核查，发现旧实体目录时不自行迁移或覆盖用户现有视图。
 for(const name of names){
  const location=path.join(memory,name),stat=await fs.lstat(location).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  if(stat&&(!stat.isSymbolicLink()||await fs.readlink(location)!=='.current-build/'+name))throw Error('Memory views require explicit legacy migration; existing '+name+' was preserved');
 }
 const previous=await fs.lstat(pointer(root)).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
 if(previous&&(!previous.isSymbolicLink()||!/^view-generations\/[a-f0-9]{64}$/.test(await fs.readlink(pointer(root)))))throw Error('Memory publication pointer is not managed');
 for(const name of names){
  try{await fs.symlink('.current-build/'+name,path.join(memory,name),'dir');}
  catch(error){if(error.code!=='EEXIST')throw error;}
 }
 const temporary=path.join(memory,'.publish-'+crypto.randomUUID());
 try{await fs.symlink('view-generations/'+generation,temporary,'dir');await fs.rename(temporary,pointer(root));}
 finally{await fs.rm(temporary,{force:true});}
}
export async function readMemoryViews(root){
 const target=await fs.readlink(pointer(root));
 if(!/^view-generations\/[a-f0-9]{64}$/.test(target))throw Error('Memory publication pointer is invalid');
 const snapshot=await verify(root,target.split('/')[1]);
 const current=await fs.readFile(path.join(root,'memory','store.json')).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
 return{...snapshot,sourceStoreChanged:(current===null?null:hash(current))!==snapshot.manifest.sourceStoreSha256,validationAtBuild:JSON.parse(snapshot.contents['graph/summary.json']).validation};
}

const migrationFile=root=>path.join(root,'memory','.views-migration.json');
async function treeIdentity(directory){
 const rows=[];
 async function walk(prefix=''){
  for(const entry of (await fs.readdir(path.join(directory,prefix),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
   const rel=prefix?prefix+'/'+entry.name:entry.name,full=path.join(directory,rel);
   if(entry.isDirectory()){rows.push([rel,'directory']);await walk(rel);}
   else if(entry.isFile())rows.push([rel,'file',hash(await fs.readFile(full))]);
   else if(entry.isSymbolicLink())rows.push([rel,'link',await fs.readlink(full)]);
   else throw Error('Unsupported legacy view entry');
  }
 }
 await walk();return hash(JSON.stringify(rows));
}
async function statOrNull(file){return fs.lstat(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});}
async function writeNewJournal(file,value){
 const temporary=file+'.'+crypto.randomUUID()+'.tmp';
 try{await fs.writeFile(temporary,JSON.stringify(value,null,2)+'\n',{flag:'wx'});await fs.link(temporary,file);}
 finally{await fs.rm(temporary,{force:true});}
}
async function finishMigration(root,journal,state){
 const archive=path.join(root,'memory','view-migrations',journal.id,'migration.json');
 try{await writeNewJournal(archive,{...journal,state});}
 catch(error){if(error.code!=='EEXIST')throw error;const prior=JSON.parse(await fs.readFile(archive,'utf8'));if(prior.state!==state)throw Error('Migration archive state conflict');}
 await fs.unlink(migrationFile(root));
}
export async function recoverMemoryViewMigration(root){
 if(!await statOrNull(migrationFile(root)))return null;
 const journal=JSON.parse(await fs.readFile(migrationFile(root),'utf8'));
 if(journal.schemaVersion!=='yondesign.memory-view-migration/v1'||!/^[a-f0-9-]{36}$/.test(journal.id??'')||!/^[a-f0-9]{64}$/.test(journal.generation??'')
   ||!Array.isArray(journal.originals)||new Set(journal.originals.map(row=>row.name)).size!==journal.originals.length
   ||journal.originals.some(row=>!names.includes(row.name)||!/^[a-f0-9]{64}$/.test(row.sha256??'')))throw Error('Invalid memory migration journal');
 const backup=path.join(root,'memory','view-migrations',journal.id);
 for(const location of [path.dirname(backup),backup]){const stat=await fs.lstat(location);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('Migration backup directory is invalid');}
 const published=await statOrNull(pointer(root));
 if(published){
  if(!published.isSymbolicLink()||await fs.readlink(pointer(root))!=='view-generations/'+journal.generation)throw Error('Migration pointer conflicts with recorded candidate');
  for(const original of journal.originals)if(await treeIdentity(path.join(backup,original.name))!==original.sha256)throw Error('Migration backup changed; preserved for inspection');
  await verify(root,journal.generation);await finishMigration(root,journal,'committed');return{state:'committed',id:journal.id};
 }
 for(const name of names){
  const target=path.join(root,'memory',name),saved=path.join(backup,name);
  const current=await statOrNull(target),original=await statOrNull(saved);
  if(current?.isSymbolicLink()&&await fs.readlink(target)==='.current-build/'+name)await fs.unlink(target);
  else if(current&&original)throw Error('Migration recovery found a conflicting current view; both versions preserved');
  if(original){
   if(!original.isDirectory()||original.isSymbolicLink())throw Error('Migration backup is not a real directory');
   if(await statOrNull(target))throw Error('Migration recovery target is occupied');
   await fs.rename(saved,target);
  }
 }
 for(const original of journal.originals){const restored=path.join(root,'memory',original.name);if(!(await fs.lstat(restored)).isDirectory()||await treeIdentity(restored)!==original.sha256)throw Error('Restored legacy view changed; current contents preserved for inspection');}
 await finishMigration(root,journal,'rolled-back');return{state:'rolled-back',id:journal.id};
}
export async function migrateMemoryViews(root,generation){
 await recoverMemoryViewMigration(root);
 const originals=[];
 for(const name of names){
  const target=path.join(root,'memory',name),stat=await statOrNull(target);
  if(!stat)continue;
  if(stat.isSymbolicLink()&&await fs.readlink(target)==='.current-build/'+name)continue;
  if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('Legacy view is not a real directory; preserved');
  originals.push({name,sha256:await treeIdentity(target)});
 }
 if(!originals.length){await publishMemoryViews(root,generation);return null;}
 if(await statOrNull(pointer(root)))throw Error('Mixed managed and legacy views require manual inspection');
 const id=crypto.randomUUID(),backup=path.join(root,'memory','view-migrations',id);
 await fs.mkdir(path.dirname(backup),{recursive:true});
 const parentStat=await fs.lstat(path.dirname(backup));if(!parentStat.isDirectory()||parentStat.isSymbolicLink())throw Error('Migration backup parent is invalid');
 await fs.mkdir(backup);
 const journal={schemaVersion:'yondesign.memory-view-migration/v1',id,generation,originals};
 await writeNewJournal(migrationFile(root),journal);
 try{
  for(const original of originals){
   const from=path.join(root,'memory',original.name),to=path.join(backup,original.name);
   if(await treeIdentity(from)!==original.sha256)throw Error('Legacy view changed before migration');
   await fs.rename(from,to);
   if(await treeIdentity(to)!==original.sha256)throw Error('Legacy view changed during migration');
  }
  await publishMemoryViews(root,generation);
  await finishMigration(root,journal,'committed');return{id,backup,state:'committed'};
 }catch(error){await recoverMemoryViewMigration(root);throw error;}
}
