// Reports that cannot say which code they tested only prove that something ran. This module records the
// commit, the worktree state, and an identity built from the **tested scope only** - the objects those
// paths point at in the commit, the index listing for those paths, and the files inside the scope that
// differ from the commit - so a reviewer can tell "verified at this commit" from "verified against edits
// that were never committed", without hashing the whole repository on every call.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// The scope is code and contract input, not prose and not generated release inventories: documentation
// committed after a run must not be read as invalidating the code identity that run measured, and a
// manifest that merely lists files would change on every docs edit.
export const TESTED_SOURCE_SCOPE = ['packages', 'packs', 'scripts', 'assets', 'tests/fixtures', 'package.json'];

const git = (argv, cwd) => {
  const run = spawnSync('git', argv, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return run.status === 0 ? run.stdout : null;
};

const gitOne = (argv, cwd) => {
  const out = git(argv, cwd);
  return out === null ? null : out.trim();
};

const nulList = out => (out == null ? [] : out.split('\0').filter(Boolean));

const digest = buffer => crypto.createHash('sha256').update(buffer).digest('hex');

function listViaGit(repoRoot, argv, scope) {
  const out = git([...argv, '-z', '--', ...scope], repoRoot);
  return out === null ? null : nulList(out).sort();
}

function fileState(repoRoot, rel) {
  const full = path.join(repoRoot, rel);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return { sha256: null, missing: true };
  return { sha256: digest(fs.readFileSync(full)) };
}

// Committed content *inside the scope*, as git already stores it: each scope path resolves to the tree
// (or blob) object it points at in HEAD. HEAD^{tree} would be wrong here - it covers the whole
// repository, so committing a prose file outside the scope would look like a change of tested code.
function scopeTrees(repoRoot, scope) {
  return scope.map(entry => {
    const out = git(['rev-parse', '--verify', `HEAD:${entry}`], repoRoot);
    return { scope: entry, oid: out === null ? null : out.trim() };
  });
}

export function captureSourceIdentity(options = {}) {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const scope = options.scope ?? TESTED_SOURCE_SCOPE;
  const tracked = listViaGit(repoRoot, ['ls-files'], scope);
  const untracked = listViaGit(repoRoot, ['ls-files', '--others', '--exclude-standard'], scope);
  const gitAvailable = tracked !== null && untracked !== null;
  // Only files that differ from the commit need hashing; the scope objects already identify the rest.
  const dirty = gitAvailable ? nulList(git(['diff', '--name-only', 'HEAD', '-z', '--', ...scope], repoRoot)).sort() : [];
  const changes = gitAvailable ? [...new Set([...dirty, ...untracked])].sort() : [];
  const entries = changes.map(rel => ({ path: rel, ...fileState(repoRoot, rel) }));
  const trees = gitAvailable ? scopeTrees(repoRoot, scope) : [];
  const hasher = crypto.createHash('sha256');
  if (gitAvailable) {
    hasher.update(`scopeTrees\0${trees.map(entry => `${entry.scope}=${entry.oid ?? 'ABSENT'}`).join('\0')}\0`);
    // The index listing belongs to the identity: adding or removing a file inside the scope changes the
    // code even when no existing file's content moved.
    hasher.update(`tracked\0${tracked.join('\0')}\0`);
    for (const entry of entries) hasher.update(`${entry.path}\0${entry.sha256 ?? 'DELETED'}\0`);
  }
  const statusLines = gitAvailable ? git(['status', '--porcelain=v1', '--untracked-files=all'], repoRoot) : null;
  return {
    capturedAt: new Date().toISOString(),
    gitAvailable,
    branch: gitOne(['rev-parse', '--abbrev-ref', 'HEAD'], repoRoot),
    head: gitOne(['rev-parse', 'HEAD'], repoRoot),
    // Kept for reference only; deliberately not part of the tested-scope identity.
    headTree: gitOne(['rev-parse', 'HEAD^{tree}'], repoRoot),
    repoRoot,
    // Uncommitted edits are stated, not hidden: a run measured on a dirty tree cannot be quoted as
    // "the commit passed".
    worktreeClean: statusLines === null ? null : statusLines.trim() === '',
    changedPaths: statusLines === null ? [] : statusLines.split('\n').filter(Boolean).map(line => line.trim()),
    testedSource: {
      scope,
      gitAvailable,
      scopeTrees: trees,
      trackedCount: tracked === null ? 0 : tracked.length,
      untrackedCount: untracked === null ? 0 : untracked.length,
      // Only files inside the declared scope, so a change elsewhere does not move this.
      dirtyPaths: changes,
      changedFiles: options.includeEntries ? entries : undefined,
      sha256: gitAvailable ? hasher.digest('hex') : null,
      meaning: '范围 = 被测代码与契约输入；身份 = 该范围在 HEAD 的树/叶对象 + 范围内索引清单 + 范围内相对 HEAD 有差异的文件摘要。范围外的提交与改动不改变它；HEAD 单独记录、单独核对。',
    },
  };
}

// Code moving underneath a run is reported as drift rather than quietly re-labelled with whichever HEAD
// the process finished on. Commit movement and code movement are kept apart: a commit that only moved
// prose outside the scope is a new HEAD, not different tested code, and calling it a content change
// would misdescribe what the run measured.
export function sourceDrift(before, after) {
  const gitAvailable = Boolean(before?.gitAvailable && after?.gitAvailable);
  const contentChanged = gitAvailable && before.testedSource.sha256 !== after.testedSource.sha256;
  const headChanged = before?.head !== after?.head;
  const drift = [];
  if (!gitAvailable) drift.push('git 信息不可用，无法核对被测源码身份');
  if (contentChanged) drift.push(`被测源码（范围内）内容摘要变化：${String(before?.testedSource?.sha256).slice(0, 12)}… → ${String(after?.testedSource?.sha256).slice(0, 12)}…`);
  if (headChanged) drift.push(`HEAD 变化${contentChanged ? '（连同范围内代码）' : '，但范围内被测代码未变'}：${before?.head ?? '未知'} → ${after?.head ?? '未知'}`);
  return {
    // `drifted` is about the tested code: true means the run cannot be treated as one version of it.
    // A HEAD-only move outside the scope is reported, but it is not a change of tested code.
    drifted: !gitAvailable || contentChanged,
    drift,
    contentChanged,
    headChanged,
    gitAvailable,
    before: before?.head ?? null,
    after: after?.head ?? null,
  };
}

// Shared by anything that works first and reports afterwards: the verdict is attributed to the version
// that existed when the work started, and a run that cannot prove a stable identity says so instead of
// claiming one.
export function attributeRun({ before, after }) {
  const drift = sourceDrift(before, after);
  return {
    beforeRun: before,
    afterRun: after,
    drift,
    attribution: !before?.gitAvailable
      ? 'UNVERIFIABLE'
      : (drift.drifted
        ? 'IDENTITY_MOVED_DURING_RUN'
        : (before.worktreeClean ? 'CLEAN_AT_COMMIT' : 'DIRTY_WORKTREE')),
    // A set of artefacts is only fully attributable if the tested code stayed put for its whole duration.
    stableIdentity: drift.drifted === false,
  };
}
