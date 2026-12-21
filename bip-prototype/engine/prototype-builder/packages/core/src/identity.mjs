// An anchor that is not part of the thing being checked.
//
// Every other digest in this project is computed from bytes on disk, which means a caller who can write those
// bytes can also rewrite the manifest that describes them and stay self-consistent - the exact forgery two
// independent reviews reproduced. This module compares artefact bytes with something the artefact cannot edit:
// the object git recorded for them under HEAD, or, where a checkout's git data is not available (an installed
// release, which ships no repository), the per-file digests published in the release manifest that came with it.
//
// Nothing here calls a match "verified" when there was no anchor to compare against: an unavailable anchor is
// reported as such, and callers that need one refuse.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ARTEFACT_MANIFEST = 'yondesign-artefact.json';
const RELEASE_MANIFEST = 'RELEASE_MANIFEST.json';

const blobId = bytes => crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

const git = (cwd, args) => {
  try {
    // git's own stderr is not the caller's business: "not a git repository" would read as the run's failure,
    // when the answer this module gives is a refusal with a reason of its own.
    return { ok: true, out: execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).trim() };
  } catch {
    return { ok: false, out: null };
  }
};

/** The directory whose release manifest covers this artefact, walking up from it, or null. */
function rootPublishing(directory) {
  let current = path.resolve(directory);
  for (let depth = 0; depth < 6; depth += 1) {
    if (fs.existsSync(path.join(current, RELEASE_MANIFEST))) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

/** The repository this directory is checked out of, or null when it is not inside one. */
export function repositoryOf(directory) {
  const found = git(path.resolve(directory), ['rev-parse', '--show-toplevel']);
  return found.ok ? path.resolve(found.out) : null;
}

/** The object id committed for one repository-relative path, or null when HEAD holds no such file. */
function committedBlob(repoRoot, relative) {
  const found = git(repoRoot, ['rev-parse', `HEAD:${relative}`]);
  return found.ok && found.out ? found.out : null;
}

/**
 * Compares each repository-relative path with the object committed under HEAD, one `git rev-parse` per file.
 *
 * `drifted` says the working copy is not what was committed - a statement about a document somebody edited.
 * `untracked` says git holds no committed copy, so nothing here can certify those bytes: a caller that needs an
 * anchor has to treat that as a refusal rather than as a pass, or the anchor becomes a claim about whatever
 * happened to be on disk.
 */
function compareWithHead(repoRoot, head, relatives) {
  const result = { available: true, head, matched: [], drifted: [], untracked: [] };
  for (const relative of relatives) {
    const committed = committedBlob(repoRoot, relative);
    if (!committed) { result.untracked.push(relative); continue; }
    let observed = null;
    try {
      const stats = fs.lstatSync(path.join(repoRoot, relative));
      // A symlink is not the committed file even when its target has the right bytes: git recorded the link, and
      // reading through it answers a different question.
      if (!stats.isFile()) { result.drifted.push({ file: relative, reason: stats.isSymbolicLink() ? 'SYMLINK' : 'NOT_A_FILE' }); continue; }
      observed = blobId(fs.readFileSync(path.join(repoRoot, relative)));
    } catch {
      result.drifted.push({ file: relative, reason: 'MISSING' });
      continue;
    }
    if (observed !== committed) result.drifted.push({ file: relative, reason: 'BLOB_DIFFERS', committed, observed });
    else result.matched.push(relative);
  }
  return result;
}

/**
 * Compares the same paths with the digests published in a release manifest - the anchor for a layout that ships
 * files but no repository.
 */
function compareWithReleaseManifest(root, relatives) {
  const file = path.join(root, RELEASE_MANIFEST);
  if (!fs.existsSync(file)) return null;
  let published = null;
  try { published = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { available: false, reason: 'RELEASE_MANIFEST_UNREADABLE' }; }
  const rows = new Map((published.files ?? []).map(row => [String(row.path).split(path.sep).join('/'), row.sha256]));
  const result = { available: true, head: `${RELEASE_MANIFEST}@${String(published.contentDigest ?? '').slice(0, 12)}…`, matched: [], drifted: [], untracked: [] };
  for (const relative of relatives) {
    const committed = rows.get(relative);
    if (!committed) { result.untracked.push(relative); continue; }
    let observed = null;
    try {
      const stats = fs.lstatSync(path.join(root, relative));
      if (!stats.isFile()) { result.drifted.push({ file: relative, reason: stats.isSymbolicLink() ? 'SYMLINK' : 'NOT_A_FILE' }); continue; }
      observed = sha256(fs.readFileSync(path.join(root, relative)));
    } catch {
      result.drifted.push({ file: relative, reason: 'MISSING' });
      continue;
    }
    if (observed !== committed) result.drifted.push({ file: relative, reason: 'SHA256_DIFFERS', committed, observed });
    else result.matched.push(relative);
  }
  return result;
}

/**
 * The anchor for one artefact directory: its manifest, and with `deep` also every file that manifest declares.
 *
 * `clean` is what a caller gates on: an anchor was found, the manifest and the requested files matched it, and
 * no declared path escaped the directory the anchor covers. A shallow anchor proves the declared inventory is
 * the published one; a deep one additionally proves each shipped byte is.
 */
export function anchorArtefact(artefactDirectory, { manifest, deep = false } = {}) {
  const unit = path.resolve(artefactDirectory);
  const repoRoot = repositoryOf(unit);
  // Without a repository the anchor is the release manifest that came with these files; it names paths the same
  // way the repository does, so the layout above it is what the comparison is relative to.
  const publishedRoot = repoRoot ? null : rootPublishing(unit);
  const root = repoRoot ?? publishedRoot;
  if (!root) {
    // Neither a repository nor a published manifest covers these bytes: say that plainly instead of comparing
    // against nothing and calling the result clean.
    return { unit, root: null, repoRoot: null, escaped: 0, declaredFiles: (manifest?.files ?? []).length,
      available: false, head: null, matched: [], drifted: [], untracked: [], anchor: null, clean: false, reason: 'NO_ANCHOR_AVAILABLE' };
  }
  const prefixOf = target => path.relative(root, path.resolve(target)).split(path.sep).join('/');
  const insideUnit = prefixOf(unit);
  const declared = (manifest?.files ?? []).map(entry => entry.path);
  const requested = [path.join(unit, ARTEFACT_MANIFEST), ...(deep ? declared.map(entry => path.join(unit, entry)) : [])];
  const mapped = requested.map(prefixOf);
  // A declared path that leaves the artefact directory is not covered by any anchor's promise about that
  // artefact, so it has to be refused rather than quietly compared against an unrelated file.
  const escaped = mapped.filter(relative => !relative || path.isAbsolute(relative) || !`${relative}/`.startsWith(`${insideUnit}/`)).length;
  const relatives = mapped.filter(relative => !path.isAbsolute(relative) && `${relative}/`.startsWith(`${insideUnit}/`));
  const base = { unit, root, repoRoot, escaped, declaredFiles: declared.length };
  const finish = compared => ({
    ...base, ...compared,
    clean: Boolean(compared.available) && !compared.drifted.length && !compared.untracked.length && !escaped,
  });
  if (!root) return finish({ available: false, head: null, matched: [], drifted: [], untracked: [], reason: 'NO_ANCHOR_AVAILABLE' });
  if (repoRoot) {
    const head = git(repoRoot, ['rev-parse', 'HEAD']);
    if (!head.ok) return finish({ available: false, head: null, matched: [], drifted: [], untracked: [], reason: 'HEAD_UNREADABLE' });
    return finish({ ...compareWithHead(repoRoot, head.out, relatives), anchor: 'git-head' });
  }
  return finish({ ...compareWithReleaseManifest(root, relatives), anchor: 'release-manifest' });
}
