// The runtime mount's declared dependency on the BIP-family package, resolved from the install layout
// instead of a fixed number of `../`. A product builder copied somewhere on its own then gets a clear
// "family package missing" error, rather than silently reading a developer checkout - which is the
// difference between an isolated install and one that only looks isolated.
//
// The boundary is this file's own layout, not a search: the mount installs as `<install>/assets/runtime`
// (or `<install>/packages/runtime`, where a whole skill is vendored one level deeper), so the install
// root this artefact belongs to is exactly three directories up. Searching past it would let an inner
// install that is missing its declared neighbour borrow an outer checkout's bytes and still exit 0.
//
// Resolution order: PROTOTYPE_BUILDER_BIP_SUPPORT (explicit, with old
// variables read-compatible) →
// packages/bip-support inside that boundary → refuse.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { adoptLegacyEnvironmentAtEntry } from '../../../packages/core/src/legacy-compat.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const INSTALL_BOUNDARY = path.resolve(HERE, '..', '..', '..');

function findFamilyRoot() {
  adoptLegacyEnvironmentAtEntry('runtime/resolve-family');
  const explicit = (process.env.PROTOTYPE_BUILDER_BIP_SUPPORT ?? process.env.BIP_PROTOTYPE_BUILDER_BIP_SUPPORT);
  if (explicit) {
    const resolved = path.resolve(explicit);
    if (!fs.existsSync(resolved)) throw new Error(`PROTOTYPE_BUILDER_BIP_SUPPORT 指向不存在的目录：${resolved}`);
    return resolved;
  }
  const candidate = path.join(INSTALL_BOUNDARY, 'packages', 'bip-support');
  if (fs.existsSync(candidate)) return candidate;
  throw new Error(`缺少已声明的公共制品 packages/bip-support：安装边界 ${INSTALL_BOUNDARY} 内没有该目录。不会向更上层目录借别人的安装；布局不同请显式指定 PROTOTYPE_BUILDER_BIP_SUPPORT`);
}

export const FAMILY_PACKAGE = findFamilyRoot();

export function familyFile(...parts) {
  const file = path.join(FAMILY_PACKAGE, ...parts);
  if (!fs.existsSync(file)) throw new Error(`公共制品缺少文件：${parts.join(path.sep)}（${file}）`);
  return file;
}

// Also a program, so the shell verifiers (verify.sh / verify-mobile.sh) resolve the same way the Node
// callers do instead of repeating this walk in bash: `node scripts/resolve-family.mjs scripts/x.mjs`.
// "Is this file the program being run?" has to be answered with real paths: macOS keeps `/tmp` and
// `/var/folders` behind a symlink, so a shell verifier that reaches this script through such a prefix would
// not recognise itself, print nothing, and the Pack would report its *declared* family artefact as missing.
const real = value => { try { return fs.realpathSync(value); } catch { return path.resolve(value); } };
const runAsSelf = entry => real(entry) === real(fileURLToPath(import.meta.url));

if (process.argv[1] && runAsSelf(process.argv[1])) {
  try {
    console.log(path.resolve(process.argv[2] ? familyFile(...process.argv.slice(2)) : FAMILY_PACKAGE));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
