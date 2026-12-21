// Where each BIP terminal's own runtime closure is installed. Both products used to live in the shared
// runtime mount, which is what let one orchestrator quietly import the other terminal's tree; the Web
// closure now ships inside `packs/bip-web/runtime`, so its location has to be looked up instead of
// assumed. A Pack that carries the closure wins over the mount, and a terminal found in neither is an
// error naming both places tried - never a silent fall back to a developer checkout.
//
// The install boundary is this package's own layout (`<install>/packages/bip-support/lib` → three up),
// the same rule the mount uses to find this package: nothing above that boundary may answer.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { INSTALL_BOUNDARY, runtimeHome } from './runtime-home.mjs';
import { restoreMobileDerivedResources, restorePCDerivedResources, prepareTemplateDerivedResources } from './derived-template-resources.mjs';
import { restoreStaticDemoResourceStorage } from './static-demo-resource-storage.mjs';

// terminal -> the Pack that owns it and the product directory inside that Pack's runtime closure. The
// directory name is also the mount-relative name, still used by terminals that are not packaged yet.
const CLOSURES = {
  pc: { pack: 'bip-web', directory: 'bip-tailwind' },
  mobile: { pack: 'bip-mobile', directory: 'mobile-tailwind' },
};

export const productDirectory = terminal => {
  const closure = CLOSURES[terminal];
  if (!closure) throw new Error(`未知的 BIP 终端：${terminal}（家族包只登记 ${Object.keys(CLOSURES).join('／')}，新产品要先在这里登记所属 Pack 与目录）`);
  return closure.directory;
};

export function productRuntime(terminal) {
  const directory = productDirectory(terminal);
  const packRuntime = path.join(INSTALL_BOUNDARY, 'packs', CLOSURES[terminal].pack, 'runtime');
  const adapterFileIn = root => path.join(root, directory, 'scripts', 'product.mjs');
  const tried = [`${packRuntime}（Pack）`];
  if (fs.existsSync(adapterFileIn(packRuntime))) return { terminal, root: packRuntime, adapterFile: adapterFileIn(packRuntime), source: `packs/${CLOSURES[terminal].pack}/runtime` };
  const mount = runtimeHome();
  tried.push(`${mount}（runtime 挂载）`);
  if (fs.existsSync(adapterFileIn(mount))) return { terminal, root: mount, adapterFile: adapterFileIn(mount), source: 'runtime 挂载（该终端尚未打包）' };
  throw new Error(`找不到 ${terminal} 的产品运行闭包 ${directory}/scripts/product.mjs：已尝试 ${tried.join('、')}。请安装对应的 Pack，或把该终端的运行闭包放回挂载目录；不会从别处借文件。`);
}

// Loaded per terminal, so building or planning one product never imports the other's tree.
export async function loadProductAdapter(terminal) {
  const runtime = productRuntime(terminal);
  // This is the full installation boundary; partial builder roots keep their own resource contract.
  // Restore exact original bytes before the adapter and the existing baseline gates consume them.
  const staticResources = restoreStaticDemoResourceStorage(INSTALL_BOUNDARY);
  const ownedProduct = path.join(runtime.root, productDirectory(terminal));
  // The full static-demo contract reuses existing derived media from installed terminals.
  // Legacy/product-only installs keep their original single-terminal preparation.
  if (staticResources.status !== 'ABSENT') prepareTemplateDerivedResources(INSTALL_BOUNDARY);
  else if (terminal === 'mobile') restoreMobileDerivedResources(ownedProduct);
  else if (terminal === 'pc') restorePCDerivedResources(ownedProduct);
  return { ...runtime, adapter: await import(pathToFileURL(runtime.adapterFile).href) };
}

// The terminals that are actually installed: `catalog` lists products side by side instead of assuming
// both trees exist, so an install carrying one product reports exactly that.
export function installedProductAdapters() {
  const found = [];
  for (const terminal of Object.keys(CLOSURES)) {
    try { found.push(productRuntime(terminal)); } catch { /* not installed in this layout */ }
  }
  return found;
}
