// One rule for both product builders: a build may write **outside** the artefact it is building from, and
// never silently into it. Pack content is what a project lock records, so a generate that "helpfully"
// refreshed a precompiled file inside the Pack would change bytes the lock had just attested.
//
// The judgement is by real path, not by string prefix, because both shapes of indirection survive a
// `startsWith` test: a directory outside the Pack that symlinks back into it, and - the case the first
// version of this guard missed - an outside directory whose *leaf* file symlinks into the Pack. Resolving
// every part that exists today catches both, and a brand new path outside the Pack stays allowed, which is
// what an explicit out-of-pack cache directory needs in order to be usable.
import fs from 'node:fs';
import path from 'node:path';

const realLocation = target => {
  let existing = path.resolve(target);
  const pending = [];
  while (!fs.existsSync(existing)) { pending.unshift(path.basename(existing)); existing = path.dirname(existing); }
  return path.join(fs.realpathSync(existing), ...pending);
};

const inside = (candidate, root) => candidate === root || candidate.startsWith(root + path.sep);

export function packWriteGuard(packRoot, fallbackLabel = '--css-cache') {
  const realPackRoot = fs.realpathSync(path.resolve(packRoot));
  // Returns the resolved target so callers can log the real landing point they wrote to.
  const refuseInPack = (requested, label = fallbackLabel) => {
    const real = realLocation(requested);
    if (inside(real, realPackRoot)) {
      throw new Error(`${label} 实际落在包内，拒绝回写锁定内容：${path.resolve(requested)}（真实路径 ${real}）`);
    }
    return real;
  };
  return { realPackRoot, refuseInPack };
}
