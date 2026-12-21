// BIP Web Pack's binding of the shared capability plumbing: this file states only what is *PC product
// fact* - which terminal it builds, the schema its product build plan speaks, how the legacy catalogue is
// projected into a capability response. The mechanics (locating declared artefacts inside this install,
// quoting the requirement verbatim, binding receipts and browser reports) live once in
// `packages/bip-support/lib/`, because a second copy in the Mobile Pack is how the two drift apart.
// Nothing here rewrites the legacy builder - it is invoked as-is.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPackLegacy } from '../../../packages/bip-support/lib/pack-legacy.mjs';

export const PACK_DIR = path.resolve(fileURLToPath(import.meta.url), '../..');
export const PRODUCT_BUILD_PLAN = 'bip-web.product-build-plan/v1';

export const pack = createPackLegacy({
  packDir: PACK_DIR,
  packId: 'bip-web',
  terminal: 'pc',
  productBuildPlanSchema: PRODUCT_BUILD_PLAN,
  generatorLabel: 'yondesign-bip-web/0.1.0',
  adapterId: 'tailwind-static',
  requestedCapabilities: ['catalog', 'adapt', 'generate', 'validate', 'preview'],
});

export const {
  sha256File, familyFile, browserRunner, run, catalog, recommend,
  deriveDesignPlan, writeBuildPlan, readBuildPlan, fileDigests, bindLegacyReceipt, bindBrowserReport,
} = pack;
