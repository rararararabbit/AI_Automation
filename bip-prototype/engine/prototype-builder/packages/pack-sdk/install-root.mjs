#!/usr/bin/env node
// The Pack install root is where Core lives, not where the development repository lives. Packs that need
// a shared runtime library therefore ask for it through this resolver instead of walking a fixed number of
// `../` out of the Pack directory - which is what made the pilot's "isolated install" secretly depend on
// the original repo still being there.
//
// Resolution order: explicit root → YONDESIGN_PACKAGES_ROOT → the nearest ancestor that holds
// packages/core (an install root) **and is not above the caller's own install boundary** → none.
// Callers must fail loudly on `null`; falling back to a developer machine path - or to an outer checkout
// that merely happens to sit above an incomplete install - would turn isolation into an accident.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { adoptLegacyEnvironmentAtEntry } from '../core/src/legacy-compat.mjs';

const CORE_MARKER = path.join('packages', 'core');

export function isInstallRoot(dir) {
  try { return fs.existsSync(path.join(dir, CORE_MARKER)) && fs.statSync(path.join(dir, CORE_MARKER)).isDirectory(); } catch { return false; }
}

// The current process file's install root: walks up from a Pack or package directory until it finds the
// marker. `from` may be a file or a directory.
//
// `ceiling` bounds that walk to the caller's own install. Without it, an inner install that has no marker
// keeps searching upwards and can borrow the bytes of an outer developer checkout - the same isolation lie
// in the other direction, so callers that know their layout pass the boundary their artefact implies.
export function installRootOf(from, ceiling = null) {
  let dir = path.resolve(from);
  if (!fs.existsSync(dir) || fs.statSync(dir).isFile()) dir = path.dirname(dir);
  const stop = ceiling ? path.resolve(ceiling) : null;
  for (;;) {
    if (isInstallRoot(dir)) return dir;
    if (stop && (dir === stop || !dir.startsWith(stop + path.sep))) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

adoptLegacyEnvironmentAtEntry('pack-sdk/install-root');

export function packagesRoot(explicit = null) {
  const candidate = explicit ?? process.env.YONDESIGN_PACKAGES_ROOT ?? null;
  if (candidate) {
    const resolved = path.resolve(candidate);
    return fs.existsSync(resolved) ? resolved : null;
  }
  // When nothing was passed, this file's own layout says where the install ends: the SDK is installed at
  // <install>/packages/pack-sdk, so two up is the boundary and the search may not leave it.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const boundary = path.resolve(here, '..', '..');
  const root = installRootOf(boundary, boundary);
  return root ? path.join(root, 'packages') : null;
}

export function runtimeHome(explicit = null) {
  const root = packagesRoot(explicit);
  if (!root) return null;
  const home = path.join(root, 'runtime');
  return fs.existsSync(home) ? home : null;
}
