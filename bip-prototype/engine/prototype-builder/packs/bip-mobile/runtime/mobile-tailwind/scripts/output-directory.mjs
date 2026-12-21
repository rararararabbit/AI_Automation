import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export async function allFiles(dir, prefix = '') {
  const result = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isSymbolicLink()) throw new Error(`Unexpected symlink in delivery: ${name}`);
    if (entry.isDirectory()) result.push(...await allFiles(path.join(dir, entry.name), name + '/'));
    else result.push(name);
  }
  return result.sort();
}

// Ownership probe: returns null when absent, 'empty' when present but empty,
// otherwise the manifest hash. Any failure to prove ownership throws.
async function ownedSnapshot(target) {
  let exists = false;
  try {
    const stat = await fs.lstat(target);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Output must be a real directory');
    exists = true;
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!exists) return null;
  const names = await allFiles(target);
  if (!names.length) return 'empty';
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(path.join(target, 'delivery-manifest.json'), 'utf8')); }
  catch { throw new Error('Refusing to replace an unowned output directory'); }
  if (manifest.platform !== 'mobile' || manifest.complete !== true || !Array.isArray(manifest.files)) {
    throw new Error('Output lacks a completed mobile delivery manifest');
  }
  const expected = [...manifest.files, 'delivery-manifest.json'].sort();
  if (JSON.stringify(names) !== JSON.stringify(expected)) throw new Error('Output contains undeclared or missing files');
  for (const name of manifest.files) {
    const actual = crypto.createHash('sha256').update(await fs.readFile(path.join(target, name))).digest('hex');
    if (actual !== manifest.hashes?.[name]) throw new Error(`Output was modified: ${name}`);
  }
  const bytes = await fs.readFile(path.join(target, 'delivery-manifest.json'));
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

export async function prepareOutput(destination, skillRoot) {
  const target = path.resolve(destination), source = path.resolve(skillRoot);
  if (source === target || source.startsWith(target + path.sep) ||
      (target.startsWith(source + path.sep) && target !== path.join(source, 'out'))) {
    throw new Error('Output must not overwrite the skill or its source directories');
  }
  const snapshot = await ownedSnapshot(target);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const stage = await fs.mkdtemp(path.join(path.dirname(target), '.mobile-build-'));
  return { target, stage, exists: snapshot !== null, snapshot };
}


// Publishing commits when the staged directory takes the target path.
// A refused backup cleanup must not turn that committed delivery into a failure.
async function removeBackupBestEffort(backup, expectedSnapshot) {
  // Delete only a backup we can still prove is the directory we moved aside.
  if (expectedSnapshot !== 'empty') {
    let actual;
    try {
      actual = crypto.createHash('sha256').update(await fs.readFile(path.join(backup, 'delivery-manifest.json'))).digest('hex');
    } catch { actual = null; }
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
  // Mirrors the PC side: the staged build may have taken minutes, during which
  // the target could gain files that the ownership probe never saw.
  if (await ownedSnapshot(output.target) !== output.snapshot) throw new Error('Output changed during build');
  const backup = output.stage + '-previous';
  if (output.exists) await fs.rename(output.target, backup);
  try { await fs.rename(output.stage, output.target); }
  catch (error) {
    if (output.exists) await fs.rename(backup, output.target);
    throw error;
  }
  return { warnings: output.exists ? await removeBackupBestEffort(backup, output.snapshot) : [] };
}
