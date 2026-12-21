// The lock is what makes "same Skill, different machine" impossible to hide: it pins the Core API,
// the published product version, each Pack version and its content digest.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CORE_API_VERSION, schemaIds, validateAgainst } from './registry.mjs';
import { PackFailure } from './errors.mjs';

export function lockDigest(lock) {
  const { lockDigest: _omitted, ...rest } = lock;
  return crypto.createHash('sha256').update(JSON.stringify(canonical(rest))).digest('hex');
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

export function buildLock({ packs, productVersion, coreApi = CORE_API_VERSION, verifiedBy }) {
  if (!productVersion) throw new PackFailure('SCHEMA_INVALID', 'lock 必须记录已发布产品版本，避免与 Core API 版本混用');
  const lock = {
    schemaVersion: 'yondesign.lock/v1',
    coreApi,
    productVersion,
    createdAt: new Date().toISOString(),
    schemas: schemaIds(),
    packs: packs.map(pack => ({
      id: pack.manifest.id,
      version: pack.manifest.version,
      contentDigest: pack.contentDigest,
      ...(pack.manifest.defaultAdapter ? { adapter: pack.manifest.defaultAdapter } : {}),
      ...(pack.adapterVersion ? { adapterVersion: pack.adapterVersion } : {}),
      maturity: pack.manifest.maturity ?? 'experimental',
      capabilities: Object.keys(pack.manifest.capabilities ?? {}).sort(),
    })).sort((a, b) => a.id.localeCompare(b.id)),
    ...(verifiedBy ? { verifiedBy } : {}),
  };
  lock.lockDigest = lockDigest(lock);
  validateAgainst('lock.v1', lock, 'yondesign.lock.json');
  return lock;
}

export function writeLock(file, lock) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(lock, null, 2) + '\n');
  return file;
}

export function readLock(file) {
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new PackFailure('SCHEMA_INVALID', `锁文件不是合法 JSON：${file} ${error.message}`); }
  validateAgainst('lock.v1', parsed, file);
  if (parsed.lockDigest !== lockDigest(parsed)) throw new PackFailure('DIGEST_DRIFT', `锁文件内容与 lockDigest 不符：${file}`, { file });
  return parsed;
}

// A lock that no longer describes the installed Packs must stop the run, not float to whatever is
// present: that is how "installed the same Skill at a different version" happens in practice.
export function verifyLock(lock, packs, { coreApi = CORE_API_VERSION } = {}) {
  const problems = [];
  // The lock pins Core too: a correctly digested lock naming an incompatible Core is still a lock
  // for a combination that is not the one about to run.
  if (lock.coreApi !== coreApi) problems.push({ packId: null, code: 'VERSION_INCOMPATIBLE', message: `锁文件要求 coreApi ${lock.coreApi}，当前 Core API 为 ${coreApi}` });
  for (const entry of lock.packs) {
    const found = packs.find(pack => pack.manifest.id === entry.id);
    if (!found) { problems.push({ packId: entry.id, code: 'PACK_MISSING', message: `锁定的 Pack 未安装：${entry.id}@${entry.version}` }); continue; }
    if (found.manifest.version !== entry.version) problems.push({ packId: entry.id, code: 'VERSION_INCOMPATIBLE', message: `${entry.id} 版本漂移：锁定 ${entry.version}，实际 ${found.manifest.version}` });
    if (found.contentDigest !== entry.contentDigest) problems.push({ packId: entry.id, code: 'DIGEST_DRIFT', message: `${entry.id} 内容摘要漂移：锁定 ${entry.contentDigest.slice(0, 12)}…，实际 ${found.contentDigest.slice(0, 12)}…` });
  }
  const extra = packs.filter(pack => !lock.packs.some(entry => entry.id === pack.manifest.id));
  if (extra.length) problems.push({ packId: extra.map(pack => pack.manifest.id).join(','), code: 'SCHEMA_INVALID', message: '已安装 Pack 不在锁文件中，运行组合不确定' });
  if (problems.length) throw new PackFailure(problems[0].code, problems.map(problem => problem.message).join('；'), { problems, lockDigest: lock.lockDigest });
  return { ok: true, lockDigest: lock.lockDigest };
}
