// Mobile product adapter. Same shape as the PC one, and it deliberately names only mobile-owned paths:
// `verify.sh` still performs the platform probe and hands a mobile package to verify-mobile.sh, so the
// observable generator label keeps saying which contract actually judged the delivery.
export const terminal = 'mobile';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const productRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const builder = 'mobile-tailwind/scripts/build.mjs';
export const buildArgs = ({ instance, out }) => [`--instance=${instance}`, `--out=${out}`];
// The mobile verifier travels with this product: `verify.sh` is the PC contract inside packs/bip-web,
// and reaching across for it is what made a Mobile-only install impossible.
export const verifier = 'mobile-tailwind/scripts/verify-mobile.sh';
export const verifierLabel = 'verify-mobile.sh';
export const productRoot = 'mobile-tailwind';
export const output = async () => import('./output-directory.mjs');

// Plan-side hooks for mobile. The mobile planner's formal page modes and field types come from this
// product's own catalog and capability registry - previously the shared planner validated the *PC*
// template manifest even for terminal=mobile, so a mobile run required the PC tree to exist.
export const pageModes = ['mobile-dashboard', 'mobile-workbench', 'mobile-list-card', 'mobile-detail-edit', 'mobile-detail-browse', 'mobile-detail-flow-browse'];
export async function validatePageRelations(pages) {
  const relations = await import('./page-relations.mjs');
  relations.validatePageRelations(pages);
}
export const fieldTypes = { text: 'text', number: 'number', money: 'number', date: 'datetime', textarea: 'textarea', select: 'picker', switch: 'switch', checkbox: 'checkbox', radio: 'radio', selector: 'selector', datetime: 'datetime' };
export const catalogSection = async () => ({ mobileModes: pageModes, mobileFieldTypes: fieldTypes, mobileWorkbench: {registryId: 'bip.mobile.workbench.v1', planGuide: 'workflows/mobile-workbench.md',
  components: {tabs:['label','theme'], intro:['title','description','promo'], appGrid:['apps','appsRows','appsTitle'],
    tasks:['tasks','tasksTitle'], analytics:['analytics'], finance:['finance'], opportunities:['opportunities'], employee:['notices','inbox']}} });
export const validateRecommendCatalog = async () => {
  // The mobile standard-scope assertion is this product's own catalogue gate (original core list template,
  // detail editor support and standard browse detail, with no scenario directories in the package).
  // The shared planner used to validate the *PC* template manifest even for terminal=mobile.
  const { assertStandardScope } = await import('./standard-scope.mjs');
  await assertStandardScope(productRootDir);
};
