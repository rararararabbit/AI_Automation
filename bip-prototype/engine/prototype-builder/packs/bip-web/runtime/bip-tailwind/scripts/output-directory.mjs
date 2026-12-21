import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function files(dir,prefix='') {
  const result=[];
  for(const entry of await fs.readdir(dir,{withFileTypes:true})) {
    if(entry.isSymbolicLink())throw new Error('Unexpected symlink in delivery: '+prefix+entry.name);
    const name=prefix+entry.name;
    if(entry.isDirectory())result.push(...await files(path.join(dir,entry.name),name+'/'));
    else result.push(name);
  }
  return result.sort();
}
async function ownedSnapshot(target) {
  try {
    const stat=await fs.lstat(target);
    if(!stat.isDirectory()||stat.isSymbolicLink())throw new Error('Output must be a real directory');
  } catch(error) { if(error.code==='ENOENT')return null;throw error; }
  const names=await files(target);
  if(!names.length)return 'empty';
  if(!names.includes('delivery-manifest.json'))throw new Error('Refusing to overwrite non-delivery directory: '+target);
  const bytes=await fs.readFile(path.join(target,'delivery-manifest.json')),manifest=JSON.parse(bytes);
  if(manifest.platform!=='pc'||!Array.isArray(manifest.files)||!manifest.hashes)throw new Error('Output lacks a valid PC manifest');
  if(JSON.stringify(names)!==JSON.stringify([...manifest.files,'delivery-manifest.json'].sort()))throw new Error('Output contains undeclared or missing files');
  for(const name of manifest.files) {
    if(path.isAbsolute(name)||name.split(/[\\/]/).includes('..'))throw new Error('Invalid previous manifest path');
    if(hash(await fs.readFile(path.join(target,name)))!==manifest.hashes[name])throw new Error('Output was modified: '+name);
  }
  return hash(bytes);
}
export async function prepareOutput(target) {
  const snapshot=await ownedSnapshot(target);
  await fs.mkdir(path.dirname(target),{recursive:true});
  const stage=await fs.mkdtemp(path.join(path.dirname(target),'.pc-build-'));
  return {target,stage,snapshot};
}

// Publishing commits when the staged directory takes the target path.
// A refused backup cleanup must not turn that committed delivery into a failure.
async function removeBackupBestEffort(backup, expectedSnapshot) {
  // Delete only a backup we can still prove is the directory we moved aside.
  if (expectedSnapshot !== 'empty') {
    let actual;
    try { actual = hash(await fs.readFile(path.join(backup, 'delivery-manifest.json'))); } catch { actual = null; }
    if (actual !== expectedSnapshot) {
      const warning = { code: 'BACKUP_OWNERSHIP_UNCONFIRMED', path: backup, message: 'backup no longer matches the snapshot that was moved aside; leaving it in place' };
      console.warn('[prototype-builder] Backup cleanup skipped:', JSON.stringify(warning));
      return [warning];
    }
  }
  try { await fs.rm(backup, { recursive: true }); return []; }
  catch (error) {
    const warning = { code: error.code || 'BACKUP_CLEANUP_FAILED', path: backup, message: error.message };
    console.warn('[prototype-builder] Published successfully; old backup cleanup failed:', JSON.stringify(warning));
    return [warning];
  }
}

export async function publishOutput(output) {
  if(await ownedSnapshot(output.target)!==output.snapshot)throw new Error('Output changed during build');
  const backup=output.stage+'-previous';
  if(output.snapshot!==null)await fs.rename(output.target,backup);
  try { await fs.rename(output.stage,output.target); }
  catch(error) { if(output.snapshot!==null)await fs.rename(backup,output.target);throw error; }
  return { warnings: output.snapshot!==null ? await removeBackupBestEffort(backup, output.snapshot) : [] };
}
