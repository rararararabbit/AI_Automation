// Find an installed Product Pack from inside the runtime mount, bounded by this mount's own install: the
// mount lives at `<install>/assets/runtime`, so three directories up is where this install ends and no
// Pack above that line may answer. The compat `verify.sh` needs it to hand a PC delivery to the Web Pack's
// own verifier instead of keeping a second copy of the PC contract in the mount, and a missing Pack has to
// be a refusal rather than a silent fall back to a developer checkout.
//
// Resolution order: PROTOTYPE_BUILDER_PACKS_DIR (explicit; old names are
// read-only compatible) → `<install>/packs`.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { adoptLegacyEnvironmentAtEntry } from '../../../packages/core/src/legacy-compat.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const INSTALL_BOUNDARY = path.resolve(HERE, '..', '..', '..');

export function packsRoot() {
  adoptLegacyEnvironmentAtEntry('runtime/resolve-pack');
  const explicit = (process.env.PROTOTYPE_BUILDER_PACKS_DIR ?? process.env.BIP_PROTOTYPE_BUILDER_PACKS_DIR);
  if (explicit) {
    const resolved = path.resolve(explicit);
    if (!fs.existsSync(resolved)) throw new Error(`PROTOTYPE_BUILDER_PACKS_DIR 指向不存在的目录：${resolved}`);
    return resolved;
  }
  const root = path.join(INSTALL_BOUNDARY, 'packs');
  if (!fs.existsSync(root)) throw new Error(`找不到已安装的 Pack 目录：安装边界 ${INSTALL_BOUNDARY} 内没有 packs/`);
  return root;
}

export function packFile(packId, ...parts) {
  const file = path.join(packsRoot(), packId, ...parts);
  if (!fs.existsSync(file)) throw new Error(`缺少已安装的 Pack ${packId} 的 ${parts.join(path.sep)}（${file}）`);
  return file;
}

// `node /tmp/link-to-skill/.../resolve-pack.mjs` keeps the logical symlink path
// in argv, while ESM resolves import.meta.url to the physical path.  Compare
// canonical paths so an installed skill unpacked below macOS's `/tmp` alias
// still executes its CLI body instead of silently succeeding with no output.
const launchedDirectly = (() => {
  try {
    return Boolean(process.argv[1])
      && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (launchedDirectly) {
  try {
    const [packId, ...parts] = process.argv.slice(2);
    console.log(path.resolve(packId ? packFile(packId, ...parts) : packsRoot()));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
