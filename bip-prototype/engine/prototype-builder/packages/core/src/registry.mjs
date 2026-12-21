// Discovery and identity for Product Packs. Core talks to a Pack through its manifest and a
// subprocess; it never imports a Pack module, so no product implementation can leak into this file.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertValid } from './schema.mjs';
import { PackFailure } from './errors.mjs';
import { resolveManifestFile, upgradeSchemaIds, hasManifestFile, recordAdoptedManifest, PACK_MANIFEST_FILE, ARTEFACT_MANIFEST_FILE } from './legacy-compat.mjs';
export { PACK_MANIFEST_FILE, ARTEFACT_MANIFEST_FILE };

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA_DIR = path.join(HERE, '..', 'schemas');
// Pilot identity. The plan text carries illustrative 2.0.0 examples and a 1.0 stable target; the
// pilot fixes one value and keeps the published product version separate from it.
export const CORE_API_VERSION = '0.1.0';
// 清单文件名只在 legacy-compat.mjs 定义一次（PACK/ARTEFACT_MANIFEST_FILE 由那里再导出）：
// 读取方要同时认新名与旧名，名字和兼容表放在同一处才不会各说一套。
// What one installable unit ships: identity, files and digests. Core reads it to check a Pack's declared
// dependencies; scripts/artefacts.mjs writes it.
// Exported because the per-artefact manifest (scripts/artefacts.mjs) has to list exactly what this digest
// covers: two skip lists that drift apart would mean a manifest describing files the digest never saw.
export const SKIP_DIRECTORIES = new Set(['node_modules', '.git', 'out', 'output', 'generated', '__pycache__', '.pytest_cache', '.DS_Store']);

const cache = new Map();
export function loadSchema(name) {
  if (!cache.has(name)) {
    const file = path.join(SCHEMA_DIR, `${name}.schema.json`);
    if (!fs.existsSync(file)) throw new PackFailure('SCHEMA_INVALID', `缺少契约文件：${file}`);
    cache.set(name, JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  return cache.get(name);
}

// Every contract this Core publishes, by the id a document carries in `schemaVersion`. This list is the
// discoverable surface: a caller learns what may be validated here without reading the directory, and a new
// contract that is not registered stays invisible to that caller.
export const schemaIds = () => ['design-plan/v1', 'pack/v1', 'artefact/v1', 'validation-evidence/v1', 'lock/v1',
  'concept-set/v1', 'decision-record/v1', 'design-retrieval/v1',
  'task/v1', 'context-manifest/v1', 'action-grant/v1',
  'acceptance-matrix/v1', 'execution-policy/v1', 'runtime-state/v1'];

export function validateAgainst(name, value, label) {
  // 改名前写出的输入夹具与历史证据带 `smartbuilder.` 协议 id：在读入处升成新主名，
  // 比较点只认新名，旧名不再散布在当前代码里。
  assertValid(loadSchema(name), upgradeSchemaIds(value), label);
  return value;
}

export function readDesignPlan(file) {
  return validateAgainst('design-plan.v1', JSON.parse(fs.readFileSync(file, 'utf8')), path.basename(file));
}

// 已经捕获过一次字节的时候，解析必须吃那份内容，而不是回原路径再读一次：原路径在捕获与消费之间
// 是可以被换掉的，重读就等于让证据里的摘要去背书另一份字节。来源基准仍然是**原 plan 文件所在目录**
// （sourceEvidence 的相对路径与 realpath 边界都按它算），只是不再碰原文件。
export function readVerifiedDesignPlanFromContent(content, originalFile) {
  const plan = validateAgainst('design-plan.v1', JSON.parse(Buffer.from(content).toString('utf8')), path.basename(originalFile));
  return { plan, integrity: verifySourceEvidence(plan, path.dirname(path.resolve(originalFile))) };
}

// Reading a plan and trusting its provenance are two steps: this one verifies, and returns the
// system's verdict rather than the caller's.
export function readVerifiedDesignPlan(file) {
  const plan = readDesignPlan(file);
  return { plan, integrity: verifySourceEvidence(plan, path.dirname(path.resolve(file))) };
}

const sha256Text = text => crypto.createHash('sha256').update(text).digest('hex');

// One buffer reused across every file of every digest: content identity is a read-heavy loop over
// hundreds of files, and allocating a fresh exact-size buffer per file was measurable against the
// hashing itself. The bytes fed to the hash are identical to `readFileSync` - same file, same order,
// same digest - so this changes only how the same claim is computed.
const DIGEST_BUFFER = Buffer.allocUnsafe(256 * 1024);

export function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    for (;;) {
      const read = fs.readSync(fd, DIGEST_BUFFER, 0, DIGEST_BUFFER.length, null);
      if (!read) break;
      hash.update(DIGEST_BUFFER.subarray(0, read));
    }
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

// A symlink inside a Pack is refused outright: it can name a file the digest never saw, so a target
// swapped outside the Pack would keep the locked digest while changing what actually executes.
// The Dirent from `readdirSync(…, { withFileTypes: true })` is already lstat-typed (it does not
// follow the link), so the refusal below is the same check with one syscall per entry less.
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new PackFailure('SYMLINK_REJECTED', `Pack 内含符号链接，拒绝按内容锁定：${path.relative(dir, full)}`, { path: full });
    if (entry.isDirectory()) { if (!SKIP_DIRECTORIES.has(entry.name)) walk(full, out); continue; }
    if (entry.isFile()) out.push(full);
  }
  return out;
}

// Content identity of a Pack as installed: path plus per-file digest, order independent of locale
// churn because the relative paths are sorted before hashing.
export function contentDigest(dir) {
  const files = walk(dir).sort();
  const hash = crypto.createHash('sha256');
  files.forEach((file, index) => {
    if (index) hash.update('\n');
    hash.update(`${path.relative(dir, file).split(path.sep).join('/')} ${sha256File(file)}`);
  });
  return hash.digest('hex');
}

// The manifest-level half of loading a Pack: read one index entry, validate it, and refuse a declared
// script path that would leave the Pack directory. Nothing here walks the Pack's files or hashes one —
// §20.4 要求 registry 优先读本地 manifest 索引，未选中的 Product Pack 不读取、不哈希。
function readManifest(dir) {
  const located = resolveManifestFile(dir, PACK_MANIFEST_FILE);
  if (located.missing) throw new PackFailure('PACK_MISSING', `${PACK_MANIFEST_FILE} 未找到：${dir}`, { dir });
  if (located.legacy) recordAdoptedManifest(dir, located);
  const manifestFile = located.file;
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); }
  catch (error) { throw new PackFailure('SCHEMA_INVALID', `${manifestFile} 不是合法 JSON：${error.message}`, { dir }); }
  validateAgainst('pack.v1', parsed, path.basename(dir));
  for (const [capability, definition] of Object.entries(parsed.capabilities)) {
    for (const entry of definition.command.slice(1)) {
      if (entry.startsWith('/') || entry.includes('..')) throw new PackFailure('PATH_ESCAPE', `${parsed.id}.${capability} 脚本路径越出 Pack 目录：${entry}`, { dir, capability });
    }
  }
  return { manifestFile, parsed, realDir: fs.realpathSync(dir) };
}

// An index entry: identity plus the manifest, and deliberately no contentDigest — `null` means
// "not computed", which is a different claim from a digest and cannot be mistaken for one.
export function indexPack(inputDir) {
  const dir = path.resolve(inputDir);
  const { manifestFile, parsed, realDir } = readManifest(dir);
  // A declared dependency is resolved by `checkArtefactDependencies`, not here: discovery must still show the
  // other Packs in this installation, otherwise one broken unit blinds the operator about everything else.
  const installRoot = path.resolve(dir, '..', '..');
  return { dir, realDir, manifestFile, manifest: parsed, contentDigest: null, installRoot, indexed: true };
}

export function loadPack(inputDir) {
  const indexed = indexPack(inputDir);
  const dir = indexed.dir;
  const digest = contentDigest(dir);
  if (indexed.manifest.contentDigest && indexed.manifest.contentDigest !== digest) {
    throw new PackFailure('DIGEST_DRIFT', `Pack 自报摘要与实测不符：${indexed.manifest.id} 声明 ${indexed.manifest.contentDigest.slice(0, 12)}…，实测 ${digest.slice(0, 12)}…`,
      { dir, declared: indexed.manifest.contentDigest, observed: digest });
  }
  return { ...indexed, contentDigest: digest, indexed: false };
}

// A Pack that imports a library declares it, so "installed" becomes a checkable claim instead of something the
// code discovers by walking upward. Absent is a refusal naming both sides, and it is never resolved from an
// outer installation or a developer checkout. The installed units declare their own edges too, so the walk is
// transitive: a Pack whose library needs a second library is only usable when both are installed.
export function checkArtefactDependencies(pack) {
  const resolved = [];
  const seen = new Set();
  const visit = (dependency, fromId) => {
    const key = `${fromId}->${dependency.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const location = path.resolve(pack.installRoot, dependency.path);
    if (location !== pack.installRoot && !location.startsWith(pack.installRoot + path.sep)) {
      throw new PackFailure('PATH_ESCAPE', `${fromId} 声明的依赖制品路径越出本安装：${dependency.path}`, { dir: pack.dir, dependency });
    }
    // 制品清单同样"新名优先、旧名兼容"：改名前装的单元只有旧文件名，直接按新名判存在会把它们
    // 报成缺依赖。读完仍逐条核 id 与版本区间——兼容只放宽"去哪读"，不放宽"读出来算不算"。
    const located = resolveManifestFile(location, ARTEFACT_MANIFEST_FILE);
    if (located.missing) {
      throw new PackFailure('PACK_DEPENDENCY_MISSING', `${fromId} 声明依赖制品 ${dependency.id}（应在 ${dependency.path}），但本安装里没有 ${ARTEFACT_MANIFEST_FILE}${dependency.reason ? `；声明理由：${dependency.reason}` : ''}`, { dir: pack.dir, dependency, requiredBy: fromId });
    }
    recordAdoptedManifest(location, located);
    const artefactFile = located.file;
    let installed = null;
    try { installed = JSON.parse(fs.readFileSync(artefactFile, 'utf8')); }
    catch (error) { throw new PackFailure('SCHEMA_INVALID', `${fromId} 的依赖制品 ${dependency.path}/${ARTEFACT_MANIFEST_FILE} 不是合法 JSON：${String(error.message).slice(0, 120)}`, { dir: pack.dir, dependency }); }
    if (installed.id !== dependency.id) {
      throw new PackFailure('PACK_DEPENDENCY_MISSING', `${fromId} 声明依赖 ${dependency.id}，但本安装的 ${dependency.path} 是制品 ${installed.id}`, { dir: pack.dir, dependency, installed: installed.id });
    }
    const match = versionSatisfies(dependency.versionRange, installed.version);
    if (!match.ok) {
      throw new PackFailure('PACK_DEPENDENCY_INCOMPATIBLE', `${fromId} 需要 ${dependency.id}@${dependency.versionRange}，本安装里是 ${installed.version}${match.reason ? `（${match.reason}）` : ''}`, { dir: pack.dir, dependency, ...match });
    }
    resolved.push({ id: installed.id, version: installed.version, path: dependency.path, range: dependency.versionRange, requiredBy: fromId, contentDigest: installed.contentDigest, fileCount: installed.fileCount });
    for (const nested of installed.requires?.artefacts ?? []) visit(nested, installed.id);
  };
  for (const dependency of pack.manifest.requires?.artefacts ?? []) visit(dependency, pack.manifest.id);
  return resolved;
}

export function discoverPacks(packsRoot) {
  if (!fs.existsSync(packsRoot)) return [];
  return fs.readdirSync(packsRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && hasManifestFile(path.join(packsRoot, entry.name), PACK_MANIFEST_FILE))
    .map(entry => loadPack(path.join(packsRoot, entry.name)))
    .sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
}

// The same listing, without hashing anybody else's files: for "run one capability on this Pack"
// the other Packs are indexed so the call can still name what is installed, and the selected Pack is
// loaded in full by the caller. Lock verification and `packs check` keep using `discoverPacks`.
export function indexPacks(packsRoot) {
  if (!fs.existsSync(packsRoot)) return [];
  return fs.readdirSync(packsRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && hasManifestFile(path.join(packsRoot, entry.name), PACK_MANIFEST_FILE))
    .map(entry => indexPack(path.join(packsRoot, entry.name)))
    .sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
}

export function findPack(packs, id) {
  const pack = packs.find(entry => entry.manifest.id === id);
  if (!pack) throw new PackFailure('PACK_MISSING', `未安装 Product Pack：${id}。已发现：${packs.map(entry => entry.manifest.id).join(', ') || '（无）'}`, { id, discovered: packs.map(entry => entry.manifest.id) });
  return pack;
}

const parseVersion = text => {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/.exec(text);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), prerelease: match[4] ?? null };
};

// Exact and caret only, which is all pack/v1 promises. A pre-release never satisfies a caret range:
// an alpha must not be pulled in as though it were stable.
export function coreApiSatisfies(range, version = CORE_API_VERSION) {
  const caret = range.startsWith('^');
  const wanted = parseVersion(caret ? range.slice(1) : range);
  const current = parseVersion(version);
  if (!wanted) throw new PackFailure('RANGE_UNSUPPORTED', `无法解析 coreApi 表达式：${range}`, { range });
  if (!current) throw new PackFailure('RANGE_UNSUPPORTED', `无法解析 Core 版本：${version}`, { version });
  if (!caret) return { ok: range === version, range, version };
  if (wanted.prerelease || current.prerelease) return { ok: false, range, version, reason: 'PRE_RELEASE_NOT_COMPATIBLE' };
  const ok = wanted.major === current.major && (wanted.major > 0 ? current.minor >= wanted.minor : current.minor === wanted.minor && current.patch >= wanted.patch);
  return { ok, range, version };
}

// The same two forms, reused for declared artefact dependencies: a Pack must not get one rule for its Core
// dependency and a looser one for the library it imports.
export const versionSatisfies = coreApiSatisfies;

export function checkCompatibility(pack, coreVersion = CORE_API_VERSION) {  const match = coreApiSatisfies(pack.manifest.coreApi, coreVersion);
  if (!match.ok) throw new PackFailure('VERSION_INCOMPATIBLE', `Pack ${pack.manifest.id}@${pack.manifest.version} 要求 coreApi ${pack.manifest.coreApi}，当前 Core API 为 ${coreVersion}${match.reason ? '（' + match.reason + '）' : ''}`, { packId: pack.manifest.id, ...match });
  return match;
}

export function declaredPrograms(pack) {
  return new Set(pack.manifest.requires?.programs ?? ['node']);
}

// A declared VERIFIED is a claim by the caller, not a result. Core re-checks each quote against the
// material it can actually read and writes the verdict itself, so an invented summary or a stale
// material digest cannot travel downstream as verified provenance.
export function verifySourceEvidence(plan, planDir) {
  const root = fs.realpathSync(planDir);
  const notes = [];
  const materials = new Map();
  const materialOf = entry => {
    if (materials.has(entry.materialId)) return materials.get(entry.materialId);
    let outcome = { text: null, sha256: null, reason: null };
    if (!entry.materialPath) outcome = { ...outcome, reason: 'MATERIAL_PATH_MISSING' };
    else {
      const target = path.resolve(root, entry.materialPath);
      if (target !== root && !target.startsWith(root + path.sep)) outcome = { ...outcome, reason: 'MATERIAL_OUTSIDE_PLAN_DIRECTORY' };
      else if (!fs.existsSync(target)) outcome = { ...outcome, reason: 'MATERIAL_NOT_FOUND' };
      else {
        const real = fs.realpathSync(target);
        if (!real.startsWith(root === real ? root : root + path.sep) && real !== root) outcome = { ...outcome, reason: 'MATERIAL_OUTSIDE_PLAN_DIRECTORY' };
        else {
          const text = fs.readFileSync(real, 'utf8');
          outcome = { text, sha256: sha256File(real), reason: null };
        }
      }
    }
    materials.set(entry.materialId, outcome);
    return outcome;
  };
  for (const entry of plan.sourceEvidence) {
    const material = materialOf(entry);
    let verdict = 'NOT_VERIFIABLE';
    let reason = material.reason;
    if (!reason) {
      if (material.sha256 !== entry.materialSha256) reason = 'MATERIAL_DIGEST_MISMATCH';
      else if (sha256Text(entry.quote) !== entry.quoteSha256) reason = 'QUOTE_DIGEST_MISMATCH';
      else if (!material.text.includes(entry.quote)) reason = 'QUOTE_NOT_IN_MATERIAL';
      else { verdict = 'VERIFIED'; reason = null; }
    }
    entry.verification = verdict;
    if (reason) notes.push({ materialId: entry.materialId, reason, covers: entry.covers ?? [] });
  }
  const verified = plan.sourceEvidence.filter(entry => entry.verification === 'VERIFIED').length;
  return {
    quoteAudit: plan.sourceEvidence.length === 0 ? 'NOT_VERIFIABLE' : verified === plan.sourceEvidence.length ? 'VERIFIABLE' : 'NOT_VERIFIABLE',
    quotesTotal: plan.sourceEvidence.length,
    quotesVerified: verified,
    quotesUnverifiable: plan.sourceEvidence.length - verified,
    notes,
  };
}

// Callers that need a hard gate use this; verifySourceEvidence alone never upgrades a claim.
export function requireVerifiedSources(integrity, label = '设计产物') {
  if (integrity.quoteAudit !== 'VERIFIABLE') {
    throw new PackFailure('SOURCE_UNVERIFIED', `${label} 的来源引证未能全部核验：${integrity.quotesVerified}/${integrity.quotesTotal} 可核验；${integrity.notes.slice(0, 3).map(note => `${note.materialId}:${note.reason}`).join('，')}`, { integrity });
  }
  return integrity;
}
