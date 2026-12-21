// PC product adapter (see scripts/produce.mjs: one adapter per terminal, so a
// Web build never imports the mobile publisher and vice versa). Everything here is a path or an argument
// shape this product already owned - no generation logic moves into the adapter, and no mobile path
// appears in it. Paths stay relative to the runtime root that spawns them, exactly as before.
import {pathToFileURL} from 'node:url';
import {familyFile as supportFile} from '../../resolve-support.mjs';
export const terminal = 'pc';
export const pageTemplates = { dashboard: 'StandardDashboardTinperTemplate', list: 'StandardListTinperTemplate', detail: 'DetailPageTinperTemplate', edit: 'DetailPageTinperTemplateEdit', flow: 'DetailPageFlowTinperTemplate', switch: 'DetailPageLayoutSwitchTinperTemplate', 'tree-list': 'ApiSupportPublish', workbench: 'StandardWorkbenchTinperTemplate' };
export const builder = 'bip-tailwind/scripts/build.mjs';
export const buildArgs = ({ instance, out }) => ['--instance', instance, '--out', out];
export const verifier = 'verify.sh';
export const verifierLabel = 'verify.sh';
export const productRoot = 'bip-tailwind';
// Publisher and layout composition are PC-side modules of this product; resolved lazily by the orchestrator.
export const output = async () => import('./output-directory.mjs');
// PC is the only terminal with controlled layout composition today; the orchestrator refuses plan.layout
// for any adapter that does not export compose.
export const compose = async () => (await import('./composition.mjs')).compose;
// Plan-side hooks. requirement-plan used to import these PC modules at module scope, which meant a
// mobile plan also had to find the PC tree; the orchestrator now asks the selected adapter for them.
export const fieldTypes = { text: 'text', number: 'number', money: 'money', date: 'date', textarea: 'textarea', select: 'select', checkbox: 'checkbox' };
export const catalogSection = async () => {
  const {INLINE_ALERT_CAPABILITY}=await import(pathToFileURL(supportFile('lib','inline-alerts.mjs')).href);
  const { recipes, primitives } = await import('./composition.mjs');
  // Keyed per terminal so a merged catalogue of installed products cannot overwrite one product's field
  // types with another's.
  const {blockTypes, chartTypes, dashboardActions} = await import('./dashboard-instance.mjs');
  return { pcTemplates: pageTemplates, layoutRecipes: recipes, primitives, pcFieldTypes: fieldTypes, inlineAlerts:INLINE_ALERT_CAPABILITY,
    dashboard: {blocks:blockTypes, charts:chartTypes, actions:dashboardActions},
    documentFieldControls: {reference:{offlineSearch:true,scopedBackfill:true},period:{closedOptions:true,preserveHistorical:true},numeric:{precisionMax:12,percentageStorage:['ratio','percent']}} };
};
// The PC catalogue is declared by this product's own template manifest; every formal kind has to appear
// in it and have a model, otherwise the planner would recommend a template that cannot build.
export const validateRecommendCatalog = async ({ root, fs, path, requireValue, modes }) => {
  const { capabilities } = await import('./business-instance.mjs');
  const catalog = JSON.parse(await fs.readFile(path.join(root, 'bip-tailwind/templates/manifest.json'), 'utf8'));
  for (const key of Object.values(modes)) {
    requireValue(catalog.some(p => p.key === key) && capabilities.templates[key], 'catalog mismatch ' + key);
    await fs.access(path.join(root, 'bip-tailwind/templates', key, 'model.json'));
  }
};
// Resolved once by the planner before it maps pages, so the per-page field lookup stays synchronous and
// the module is still only loaded for a PC plan.
export const businessInstanceModule = () => import('./business-instance.mjs');
export {treeRecordReferenceOptions} from './tree-record.mjs';
