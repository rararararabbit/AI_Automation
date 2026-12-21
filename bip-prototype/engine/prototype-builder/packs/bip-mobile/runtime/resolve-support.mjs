// Where the BIP Web Pack finds the artefacts it *declares* but does not own: the BIP-family package
// (licence scanner mechanism, content-boundary scanner, browser acceptance layer, project memory) and its
// own files. The boundary comes from this Pack's layout - `<install>/packs/bip-mobile/runtime` is three
// directories below the install root - and nothing above that boundary may answer, so a Pack copied on its
// own reports the missing dependency instead of reading a developer checkout nearby.
//
// Resolution order: YONDESIGN_BIP_SUPPORT (explicit) → packages/bip-support inside the boundary.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const INSTALL_BOUNDARY = path.resolve(HERE, '..', '..', '..');
export const PACK_ROOT = path.resolve(HERE, '..');

function findFamilyPackage() {
  const explicit = process.env.YONDESIGN_BIP_SUPPORT;
  if (explicit) {
    const resolved = path.resolve(explicit);
    if (!fs.existsSync(resolved)) throw new Error(`YONDESIGN_BIP_SUPPORT 指向不存在的目录：${resolved}`);
    return resolved;
  }
  const candidate = path.join(INSTALL_BOUNDARY, 'packages', 'bip-support');
  if (fs.existsSync(candidate)) return candidate;
  throw new Error(`bip-mobile 缺少已声明的公共制品 packages/bip-support：安装边界 ${INSTALL_BOUNDARY} 内没有该目录。请安装该制品；不会越过本安装去上层目录借文件。`);
}

export const FAMILY_PACKAGE = findFamilyPackage();

export function familyFile(...parts) {
  const file = path.join(FAMILY_PACKAGE, ...parts);
  if (!fs.existsSync(file)) throw new Error(`公共制品缺少文件：${parts.join(path.sep)}（${file}）`);
  return file;
}

export function packFile(...parts) {
  const file = path.join(PACK_ROOT, ...parts);
  if (!fs.existsSync(file)) throw new Error(`bip-mobile 缺少自身文件：${parts.join(path.sep)}（${file}）`);
  return file;
}

// Program entry, so the Pack's shell verifier resolves the same way the Node code does.
// "Is this file the program being run?" has to be answered with real paths: macOS keeps `/tmp` and
// `/var/folders` behind a symlink, so a shell verifier that reaches this script through such a prefix would
// not recognise itself, print nothing, and the Pack would report its *declared* family artefact as missing.
const real = value => { try { return fs.realpathSync(value); } catch { return path.resolve(value); } };
const runAsSelf = entry => real(entry) === real(fileURLToPath(import.meta.url));

if (process.argv[1] && runAsSelf(process.argv[1])) {
  const [kind, ...parts] = process.argv.slice(2);
  try {
    if (!kind) console.log(PACK_ROOT);
    else if (kind === 'family') console.log(familyFile(...parts));
    else if (kind === 'pack') console.log(packFile(...parts));
    else throw new Error('用法：node resolve-support.mjs [family|pack <相对路径...>]');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
