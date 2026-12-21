// BIP Mobile Pack's binding of the shared capability plumbing. Like the Web Pack it states only its own
// product facts (terminal, the schema its build plan speaks, which generator label it cites); the
// mechanics live once in `packages/bip-support/lib/` so the two products cannot drift in how a run is
// proven. The mobile builder and verify-mobile.sh are invoked as-is.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPackLegacy } from '../../../packages/bip-support/lib/pack-legacy.mjs';

export const PACK_DIR = path.resolve(fileURLToPath(import.meta.url), '../..');
export const PRODUCT_BUILD_PLAN = 'bip-mobile.product-build-plan/v1';

export const pack = createPackLegacy({
  packDir: PACK_DIR,
  packId: 'bip-mobile',
  terminal: 'mobile',
  productBuildPlanSchema: PRODUCT_BUILD_PLAN,
  generatorLabel: 'yondesign-bip-mobile/0.1.0',
  // The mobile adapter is the same native builder the legacy chain already used; naming it here is what
  // lets Core route a mobile Brief to this Pack instead of falling back to PC templates.
  adapterId: 'tailwind-static-mobile',
  requestedCapabilities: ['catalog', 'adapt', 'generate', 'validate', 'preview'],
});

export const {
  sha256File, familyFile, browserRunner, run, catalog, recommend,
  deriveDesignPlan, writeBuildPlan, readBuildPlan, fileDigests, bindLegacyReceipt, bindBrowserReport,
} = pack;
