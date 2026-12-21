import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { at, root, workspace } from './paths.mjs';
import { buildTokens } from './build-tokens.mjs';
import { checkBuildDependencies } from './build-dependencies.mjs';
import { createDeliveryHost, createDeliveryPageMap, deliveryPageModels } from './delivery-host.mjs';
import { applyTemplateReferences } from './template-reference-model.mjs';
import { buildApproval } from './build-approval.mjs';
import {buildWorkbenchAssets} from './build-workbench.mjs';
import {prepareOutput,publishOutput} from './output-directory.mjs';
import { escape, checkbox } from '../src/components.mjs';
import {renderInlineAlerts} from '../src/inline-alert-components.mjs';
import {standardIcon} from '../src/standard-icons.mjs';
import {validPackageName,contentFingerprint} from './build-inputs.mjs';

const args = process.argv.slice(2);
function option(name, fallback) { const index = args.indexOf(name); if (index < 0) return fallback; if (!args[index + 1] || args[index + 1].startsWith('--')) throw new Error(`Missing value for ${name}`); return args[index + 1]; }
const known = new Set(['--template', '--out', '--mock', '--tokens', '--name', '--theme', '--frame', '--fixture', '--refresh-css-cache','--css-cache','--instance','--workdir','--allow-unlicensed','--precompiled-only','--preview-css-contract']);
for (let i = 0; i < args.length; i += 2) if (!known.has(args[i])) throw new Error(`Unknown option: ${args[i]}`);
const instanceFile=option('--instance',undefined);
if(instanceFile && args.some(arg=>['--template','--mock','--fixture','--name','--frame','--theme','--tokens','--refresh-css-cache'].includes(arg)))throw new Error('--instance uses its own page/name/frame/theme definitions; only --out may override');
const business=instanceFile?await (await import('./business-instance.mjs')).loadBusinessInstance(path.resolve(instanceFile)):null;
const manifest = JSON.parse(await fs.readFile(at('templates/manifest.json'), 'utf8'));
const selected = business?business.instance.pages.map(p=>p.template).join(','):option('--template', 'all');
const refreshCssCache = option('--refresh-css-cache','false');
const precompiledMode = option('--precompiled-only','false');
if (!['true','false'].includes(precompiledMode)) throw Error('--precompiled-only expects true or false');
const precompiledOnly = precompiledMode === 'true';
const previewCssContract = option('--preview-css-contract',null);
if (previewCssContract && (!precompiledOnly || business)) throw Error('--preview-css-contract is only for an explicit precompiled template preview');
if (precompiledOnly && (refreshCssCache==='true' || args.includes('--css-cache'))) throw Error('--precompiled-only uses only bundled assets and cannot refresh or select another CSS cache');
const cssCache = precompiledOnly ? null : option('--css-cache', (process.env.PROTOTYPE_BUILDER_CSS_CACHE ?? process.env.BIP_PROTOTYPE_BUILDER_CSS_CACHE) ?? process.env.YONDESIGN_CSS_CACHE ?? null);
// Pack content is published and lock-recorded, so refreshing the compiled-CSS cache writes to an
// explicit directory outside the pack; validated with the other flags, before any build work.
// The same judgement is needed for the two files that actually get written, so it is one helper used by
// both: resolve every part that exists today (the deepest existing ancestor plus any missing segments,
// or the target itself when it already exists) and compare the real path with the real pack root.
// The rule lives once, in the family package: resolve every part of the target that exists today and
// compare that real landing point with the real Pack root. Both product builders import the same guard, so
// "outside the pack" cannot mean two different things depending on which builder ran.
let refuseInPack = null;
if (refreshCssCache==='true') {
  if (!cssCache) throw Error('--refresh-css-cache 需要显式 --css-cache <包外目录>（或 PROTOTYPE_BUILDER_CSS_CACHE；旧 BIP_PROTOTYPE_BUILDER_CSS_CACHE、YONDESIGN_CSS_CACHE 仅兼容读取）；构建不再回写包内预编译产物');
  const { packWriteGuard } = await import(pathToFileURL((await import('../../resolve-support.mjs')).familyFile('lib/write-boundary.mjs')).href);
  ({ refuseInPack } = packWriteGuard(root, '--css-cache'));
}
if (refreshCssCache==='true') {
  refuseInPack(cssCache, '--css-cache');
  // The directory being outside is not the whole contract: an existing cache *file* that is a symlink
  // into the pack would still be followed by writeFile below, so the two final write targets are judged
  // here too - before any build work - and again immediately before writing.
  for (const name of ['tailwind.css', 'compiled-source.json']) refuseInPack(path.join(path.resolve(cssCache), name), `--css-cache/${name}`);
}
if (!['true','false'].includes(refreshCssCache)) throw new Error('--refresh-css-cache expects true or false');
if (refreshCssCache==='true' && selected!=='all') throw new Error('CSS cache refresh requires --template all');
let keys = selected === 'all' ? manifest.map(page => page.key) : selected.split(',');
if(!business&&new Set(keys).size!==keys.length)throw new Error('Duplicate template selection');
for (const key of keys) if (!manifest.some(page => page.key === key)) throw new Error(`Unknown template: ${key}`);
const frame = business?(business.instance.frame||'workbench'):option('--frame', 'workbench');
const fixtureFile = option('--fixture',undefined);
const dashboardKey = 'StandardDashboardTinperTemplate';
if(keys.includes(dashboardKey) && frame !== 'workbench' && !(business && frame === 'none' && business.instance.shellException?.kind === 'standalone')) throw Error('Dashboard requires workbench or a reviewed standalone business instance');
if (!['workbench','none'].includes(frame)) throw new Error('Unknown --frame: '+frame);
const dependencies = checkBuildDependencies(frame === 'workbench' ? [...new Set([...keys,'WorkbenchPreviewFrame'])] : keys, {fixture:!!fixtureFile});
if (dependencies.missing.length) throw new Error(`Missing build dependencies: ${dependencies.missing.join(', ')}`);
// Third-party binaries on a distribution path must be registered in the inventory; the
// exemption exists so a known-pending review can proceed visibly, never silently.
{
  // The licence scanner mechanism is a declared dependency of this Pack (the BIP-family package), and the
  // inventory it checks against is this Pack's own: the bytes it vouches for moved here with the closure.
  // Both are located inside this install only - a Web Pack copied without packages/bip-support fails with
  // "missing declared artefact" instead of importing a developer checkout through a `../` walk.
  const { familyFile, packFile } = await import('../../resolve-support.mjs');
  const { loadInventory, unclaimed } = await import(pathToFileURL(familyFile('scripts/third-party.mjs')).href);
  const unlicensed = unclaimed(loadInventory(packFile('references/third-party.json')), workspace, ['bip-tailwind/src', 'bip-tailwind/assets']);
  if (unlicensed.length) {
    const message = `第三方清单缺少条目: ${unlicensed.join(', ')}`;
    if (!args.includes('--allow-unlicensed')) throw new Error(message);
    console.warn(`[prototype-builder] 已放行 ${message}`);
  }
}
const { renderPage } = await import('./render.mjs');
const { familyFile } = await import('../../resolve-support.mjs');
const { createPageMap, pageMapSha256 } = await import(pathToFileURL(familyFile('lib/page-graph-contract.mjs')).href);
const sourceMetadata = JSON.parse(await fs.readFile(at('templates/source-metadata.json'), 'utf8'));
const name = business?business.instance.name:option('--name', 'bip-tailwind');
if (!validPackageName(name)) throw new Error('Package name may contain only letters, numbers and hyphens');
const themeName = business?(business.instance.theme||'red'):option('--theme', undefined);
const destination = path.resolve(option('--out', path.join(workspace, 'output/packages', `delivery-${name}`)));
if (destination === root || root.startsWith(destination + path.sep) || destination === workspace) throw new Error('Output must not overwrite source');
const mock = business?business.mock:JSON.parse(await fs.readFile(path.resolve(option('--mock', at('data/mock.json'))), 'utf8'));
if (mock.version !== 1 || !mock.datasets) throw new Error('Expected mock contract version 1 with datasets');
const models = business?business.models:await Promise.all(keys.map(async key => JSON.parse(await fs.readFile(at('templates', key, 'model.json'), 'utf8'))));
if(business)keys=models.map(model=>model.key);
const isConfigurableDashboard = model => (model.templateKey || model.key) === dashboardKey;
const hasDashboard = models.some(isConfigurableDashboard);
const dashboardScripts = ['core/delegate','components/dropdown','components/modal','components/popover','core/dashboard-data','core/dashboard-content','core/dashboard-charts','components/dashboard-query','components/dashboard-tabs','components/dashboard'];
// Pre-register the locale chunk before the UMD bundle requests it, including from blob: scripts.
const dashboardVendors = ['tinper-query/moment-with-locales.min.js','tinper-query/react.production.min.js','tinper-query/react-dom.production.min.js','tinper-query/787.min.js','tinper-query/tinper-next.min.js','tinper-query/tinper-search-form.min.js','echarts.min.js'];
for (const model of business?[]:models) {
  if(model.meta.pageRole==='business-instance')throw new Error('Fixed business templates belong in the external validation lab: '+model.key);
  const dataset = mock.datasets[model.dataset];
  if (!dataset || !Array.isArray(dataset.records)) throw new Error(`Missing dataset: ${model.dataset}`);
  if (dataset.records.some(row => typeof row.id !== 'string' || !row.id) || new Set(dataset.records.map(row => row.id)).size !== dataset.records.length) throw new Error(`Dataset ${model.dataset}: record ids must be unique nonempty strings`);
  const sourceSchema = sourceMetadata[model.key];
  if (!sourceSchema) throw new Error(`Missing local template contract: ${model.key}`);
  if (model.meta.previewAudience !== sourceSchema.meta.previewAudience || model.meta.pageRole !== sourceSchema.meta.pageRole) throw new Error(`Source audience changed: ${model.key}`);
  model.navigation = manifest.filter(page => keys.includes(page.key) && !['frame','workbench','document-frame','purchase-frame'].includes(page.kind) && models.find(item=>item.key===page.key).meta.previewAudience===model.meta.previewAudience);
  for (const [route, file] of Object.entries(model.routes)) if (!keys.includes(file.replace('.html', ''))) delete model.routes[route];
}
let fixtureReceipt;
if (fixtureFile) {
  if (keys.length !== 1 || !['StandardListTinperTemplate','DetailPageTinperTemplateEdit'].includes(keys[0]) || args.includes('--mock')) throw new Error('--fixture requires one supported standard list or edit template and no separate --mock');
  if(keys[0]==='DetailPageTinperTemplateEdit') {
    const {readEditFixture}=await import('./edit-fixture-input.mjs');
    fixtureReceipt=await readEditFixture(path.resolve(fixtureFile),models[0]);
  } else {
    const {readFixture}=await import('./fixture-input.mjs');
    fixtureReceipt=await readFixture(path.resolve(fixtureFile),models[0]);
  }
  models[0] = fixtureReceipt.model;
  keys[0] = models[0].key;
  mock.datasets[models[0].dataset] = fixtureReceipt.dataset;
}
if (!business && !fixtureFile) applyTemplateReferences(models, mock);
// Build intermediates live in a per-run scratch so the skill directory stays
// read-only and concurrent runs cannot overwrite each other's inputs.
const gen = path.resolve(option('--workdir', await fs.mkdtemp(path.join(os.tmpdir(), 'yondesign-gen-'))));
await fs.mkdir(gen, { recursive: true });
const output=await prepareOutput(destination),out=output.stage;
try {
for (const folder of ['assets/css', 'assets/js/core', 'assets/js/components', 'assets/img', 'assets/embedded', 'data', 'types']) await fs.mkdir(path.join(out, folder), { recursive: true });
await fs.copyFile(at('src/card-empty.png'), path.join(out,'assets/img/card-empty.png'));
await fs.copyFile(at('src/ai-mark.svg'), path.join(out,'assets/img/ai-mark.svg'));
await fs.copyFile(at('src/scheme-editor-custom.svg'), path.join(out,'assets/img/scheme-editor-custom.svg'));
await fs.copyFile(at('src/query-controls.svg'), path.join(out,'assets/img/query-controls.svg'));
const tokenBuild = await buildTokens(path.resolve(option('--tokens', at('tokens.json'))), gen, { theme: themeName });
await fs.copyFile(path.join(gen, 'tokens.d.ts'), path.join(out, 'types/tokens.d.ts'));
const iconFont = await fs.readFile(at('vendor/tinper-query/69736aa55fcd5b800bfd4e8f8d7911a2.woff2'));
await fs.writeFile(path.join(out, 'assets/css/tokens.css'), tokenBuild.css + `\n@font-face{font-family:bip-icons;src:url(data:font/woff2;base64,${iconFont.toString('base64')}) format('woff2');font-weight:normal;font-style:normal}\n`);
await fs.copyFile(at('src/css/app.css'), path.join(out, 'assets/css/app.css'));
await fs.copyFile(at('src/css/dashboard.css'), path.join(out, 'assets/css/dashboard.css'));
// Both stylesheets are linked by every generated page and by the approval pages, so they ship as
// themselves rather than only surviving inside the compiled tailwind bundle.
await fs.copyFile(at('src/css/theme-compat.css'), path.join(out, 'assets/css/theme-compat.css'));
await fs.copyFile(at('src/css/scheme-save-dialog.css'), path.join(out, 'assets/css/scheme-save-dialog.css'));
const hasInlineAlerts=models.some(model=>model.inlineAlerts?.length||(model.businessDialogs||[]).some(dialog=>dialog.inlineAlerts?.length));
const componentScripts = [...(models.some(m=>m.businessProduction && ['detail','edit','flow','switch'].includes(m.kind))?['document-support']:[]),'tabs','collapse','dropdown','modal','message',...(hasInlineAlerts?['inline-alert']:[]),'switch','pagination','menu','tree','datatable','searchform','search-scheme-editor','advanced-search','select','document-reference','document-temporal','document-fields','dataform','edittable','standard-edit',...(models.some(model=>model.treeRecord)?['tree-record']:[]),...(models.some(model=>model.businessTree?.maintenance)?['tree-node-actions']:[]),'layout','workbench','popover','table-popovers','row-actions','column-resize','native-cards','scheme-editor-shell','scheme-panel','date-range','source-list','source-detail','source-group','source-flow','source-switch','source-tree','source-api','source-records','workbench-menu-data','source-workbench','source-dashboard'];
// The lifecycle runtime is only reachable from a page whose entity declares a
// state machine, so it ships only when one exists.
const scripts = ['core/theme', 'core/delegate', 'core/offline-image', 'core/template-actions', 'core/column-filter', 'core/column-settings', 'core/list-state', 'core/find-state', ...(models.some(model => model.lifecycle) ? ['core/lifecycle'] : []), ...componentScripts.map(s => `components/${s}`), 'app', 'components/list-detail-cards'];
if (hasDashboard) {
  await fs.copyFile(at('src/css/configurable-dashboard.css'), path.join(out, 'assets/css/configurable-dashboard.css'));
  const vendor = path.join(out, 'assets/vendor');
  await fs.mkdir(vendor, {recursive:true});
  for (const file of ['echarts.min.js','LICENSE','NOTICE']) await fs.copyFile(at('vendor/echarts',file),path.join(vendor,file));
  await fs.cp(at('vendor/tinper-query'), path.join(vendor,'tinper-query'), {recursive:true});
}
for (const script of new Set([...scripts,...(hasDashboard ? dashboardScripts : [])])) await fs.copyFile(at('src/js', `${script}.js`), path.join(out, 'assets/js', `${script}.js`));
const glyphs = JSON.parse(await fs.readFile(at('src/icon-glyphs.json'), 'utf8'));
const glyphRuntime = `window.DeliveryUI.iconGlyphs=${JSON.stringify(glyphs)};\n`;
// copyFile preserves source mode bits, so a read-only skill mount would make
// this append fail; the stage copy must be writable regardless of the source.
await fs.chmod(path.join(out,'assets/js/core/delegate.js'), 0o644);
await fs.appendFile(path.join(out,'assets/js/core/delegate.js'), glyphRuntime);
if(hasInlineAlerts){
  const alertScript=path.join(out,'assets/js/components/inline-alert.js');
  await fs.chmod(alertScript,0o644);
  await fs.appendFile(alertScript,'\nwindow.DeliveryUI.renderInlineAlerts=alerts=>('+renderInlineAlerts.toString()+')(alerts,window.DeliveryUI.standardIcon);\n');
}
await buildWorkbenchAssets(out);
if(models.some(model=>model.sourceDetail && model.kind!=='edit' && !model.businessProduction))await buildApproval(out);
let deliveryImageFiles=[],emptyCardImage='';
if(business&&models.some(model=>model.sourceList)){const b=await fs.readFile(path.join(out,'assets/img/card-empty.png'));if(b.length<45||!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||b.subarray(-8,-4).toString('ascii')!=='IEND')throw Error('卡片空态图片无效');emptyCardImage=`data:image/png;base64,${b.toString('base64')}`;}
const requiresImageCatalog=!!business&&models.some(model=>model.sourceList&&(model.tables?.['main-table']?.columns||[]).some(column=>column.cardIndex===2));
// Bind the production card image resolver to this output's real, audited assets.
// An SVG may contain network references even when its filename is local.
if (requiresImageCatalog) {
  const checked=spawnSync('python3',[path.resolve(root,'../scripts/check-svg-offline.py'),out,'--image-index'],{encoding:'utf8',maxBuffer:8*1024*1024});
  if(checked.error||checked.status!==0)throw Error('图片资源安全检查失败或 python3 不可用：'+String(checked.stderr||checked.stdout||checked.error?.message||'').slice(0,2000));
  const referenced=new Set(JSON.parse(checked.stdout).nonSelfContainedSvg),imageFiles=[],unsupported=[];
  async function collectImages(dir){for(const entry of await fs.readdir(dir,{withFileTypes:true})){
    const file=path.join(dir,entry.name);if(entry.isSymbolicLink())throw Error('图片资源目录不允许符号链接');if(entry.isDirectory()){await collectImages(file);continue;}
    const match=entry.isFile()&&/\.(png|jpe?g|gif|webp|svg)$/i.exec(entry.name);if(!match)continue;
    const name=path.relative(out,file).split(path.sep).join('/'),ext=match[1].toLowerCase(),bytes=await fs.readFile(file);
    if(bytes.length>10*1024*1024||referenced.has(name)){unsupported.push(name);continue;}
    const mime=ext==='svg'?'image/svg+xml':ext==='jpg'?'image/jpeg':`image/${ext}`;
    const valid=ext==='svg'||ext==='png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||['jpg','jpeg'].includes(ext)&&bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255||ext==='gif'&&/^GIF8[79]a/.test(bytes.subarray(0,6).toString('ascii'))||ext==='webp'&&bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP';
    if(!valid){unsupported.push(name);continue;}
    imageFiles.push([name,`data:${mime};base64,${bytes.toString('base64')}`]);
  }}
  await collectImages(path.join(out,'assets'));imageFiles.sort((a,b)=>a[0].localeCompare(b[0]));
  if(unsupported.length)console.warn('[prototype-builder] 这些图片含相对依赖、格式不符或超过 10 MiB，卡片中不可用：'+unsupported.join('、'));
  deliveryImageFiles=imageFiles;
}
const sprite = await fs.readFile(at('src/icons.svg'), 'utf8');
const mockForPackage = { version: 1, datasets: Object.fromEntries([...new Set(models.flatMap(m => isConfigurableDashboard(m) ? Object.keys(m.dashboard.sources) : [m.dataset]))].map(key => [key, mock.datasets[key]])) };
await fs.writeFile(path.join(out, 'data/mock.json'), JSON.stringify(mockForPackage, null, 2) + '\n');
const shellPages = new Set(frame === 'workbench' ? deliveryPageModels(models).map(model => model.key) : []);
function document(title, body, boot, options = {}) {
  const prefix = options.assetPrefix || 'assets/';
  const catalogHref = options.catalogHref || 'catalog.html';
  // Only the existing embedded=1 child-page contract suppresses the shared shell;
  // an external host iframe is still a public entry. Keep lexical location so
  // the one-file exporter can bind srcdoc/Blob pages to their virtual URLs.
  const shellGuard = options.shellPage ? `<script>(function(){const p=new URLSearchParams(location.search);if(p.get('embedded')!=='1'){const u=new URL('index.html',location.href);p.set('deliveryPage',${JSON.stringify(options.shellPage)});u.search=p.toString();location.replace(u.href);}})();</script>` : '';
  // Only a business list with a declared picture slot needs the frozen image bytes.
  const withImages=requiresImageCatalog&&boot.model.sourceList&&(boot.model.tables?.['main-table']?.columns||[]).some(column=>column.cardIndex===2);
  const imageData=withImages?`<script type="application/json" id="delivery-image-assets">${JSON.stringify(deliveryImageFiles).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026')}</script>`:'';
  const emptyImageData=business&&boot.model.sourceList?`<script type="application/json" id="delivery-empty-card-image">${JSON.stringify(emptyCardImage)}</script>`:'';
  const dashboard = isConfigurableDashboard(boot.model);
  const extraStyles = dashboard ? ['vendor/tinper-query/tinper-next.css','vendor/tinper-query/tinper-search-form.css','css/configurable-dashboard.css'].map(file=>`<link rel="stylesheet" href="${prefix}${file}">`).join('') : '';
  const vendors = dashboard ? dashboardVendors.map(file=>`<script defer src="${prefix}vendor/${file}"></script>`).join('') : '';
  const pageScripts = dashboard ? [...dashboardScripts,...(hasInlineAlerts?['components/inline-alert']:[])] : scripts;
  const inlineAlertMarkup=renderInlineAlerts(boot.model.inlineAlerts,standardIcon);
  const choices = `<template id="bip-standard-checkbox-template">${checkbox('', '', '')}</template><template id="bip-standard-radio-template">${checkbox('', '', '', true)}</template>`;
  const tools = options.hideTools || dashboard ? '' : `<div class="flex justify-end gap-2 border-t border-line bg-surface p-2 text-xs" data-no-print data-delivery-tools><a class="yd-link" href="${catalogHref}">模板目录</a><button data-action="import" class="yd-link">导入数据</button><button data-action="export" class="yd-link">导出数据</button></div>`;
  return `<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${shellGuard}<title>${escape(title)}</title><link rel="stylesheet" href="${prefix}css/tokens.css"><link rel="stylesheet" href="${prefix}css/tailwind.css"><link rel="stylesheet" href="${prefix}css/app.css"><link rel="stylesheet" href="${prefix}css/dashboard.css"><link rel="stylesheet" href="${prefix}css/theme-compat.css"><link rel="stylesheet" href="${prefix}css/scheme-save-dialog.css">${extraStyles}</head><body data-template="${boot.model.templateKey || boot.model.key}" data-page-key="${boot.model.key}"${boot.model.inlineAlerts?.length?' data-inline-alert-page="true"':''}${boot.theme?` data-theme="${escape(boot.theme)}"`:''}>${sprite}${choices}<div data-startup class="p-4" role="status">正在加载页面…</div>${inlineAlertMarkup}${body}${tools}<input type="file" accept=".json,application/json" data-import-file data-change="import-file" hidden><script type="application/json" id="delivery-data">${JSON.stringify(boot).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026')}</script>${imageData}${emptyImageData}${vendors}${pageScripts.map(s => `<script defer src="${prefix}js/${s}.js"></script>`).join('')}</body></html>`;
}
for (const model of models) {
  const linkedDatasets=[...(model.groups||[]).flatMap(g=>g.fields||[]).filter(f=>f.linkTarget?.relation==='foreign-key').map(f=>f.linkTarget.entity),...(model.tables?.['main-table']?.columns||[]).filter(column=>column.linkTarget?.relation==='foreign-key').map(column=>column.linkTarget.entity),...(model.foreignEditBindings||[]).filter(binding=>binding.targetLabelKey).map(binding=>binding.entity),...(model.foreignIncomingRelations||[]).map(relation=>relation.sourceDataset),...(model.receiptLinks||[]).flatMap(rule=>[rule.orderEntity,rule.receiptEntity])];
  const bootDatasets=Object.fromEntries([...new Set([model.dataset,...linkedDatasets,...(isConfigurableDashboard(model) ? Object.keys(model.dashboard.sources) : [])])].map(key=>[key,mock.datasets[key]]));
  const boot = { namespace: `delivery:${name}`, theme: themeName, model, mock: { version: 1, datasets: bootDatasets } };
  const shellPage = shellPages.has(model.key) ? model.key : null;
  await fs.writeFile(path.join(out, `${model.key}.html`), document(model.title, await renderPage(model,bootDatasets), boot, { shellPage, hideTools: !!model.sourceDashboard }));
}
// Legacy `--template` callers often list a frame template first.  It is an
// optional visual reference, not a business page, so it must not become the
// page-map entry (nor suppress the default generated workbench host).  Formal
// reviewed instances retain their declared entry exactly.
const entry = business?.instance.entry || deliveryPageModels(models)[0]?.key || keys[0];
const host = frame === 'workbench' ? await createDeliveryHost(models, entry) : null;
// A frame-only legacy preview has no business page from which to synthesize a
// host.  Keep its actual frame as the map host so the new page-map contract
// remains truthful instead of rejecting a valid standalone reference preview.
const pageMapHost = host || (!business && deliveryPageModels(models).length === 0
  ? models.find(model => model.key === entry) || null
  : null);
const deliveryPageMap = createPageMap(createDeliveryPageMap(models, { frame, entry, host: pageMapHost }));
const deliveryPageMapSha256 = pageMapSha256(deliveryPageMap);
if (host) {
  const boot = {namespace:`delivery:${name}`,theme:themeName,model:host,mock:{version:1,datasets:{[host.dataset]:mock.datasets[host.dataset]}}};
  await fs.writeFile(path.join(out,'index.html'),document(host.title,await renderPage(host),boot,{hideTools:true}));
} else {
  await fs.copyFile(path.join(out, `${entry}.html`), path.join(out, 'index.html'));
}
const catalogModels=models.filter(model=>model.meta.previewAudience===models[0].meta.previewAudience);
const catalog = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>离线页面目录</title><link rel="stylesheet" href="assets/css/tokens.css"><link rel="stylesheet" href="assets/css/tailwind.css"></head><body><main class="mx-auto max-w-4xl p-6"><h1 class="mb-4 text-xl font-semibold">BIP 离线页面</h1>${catalogModels.map(model=>`<a class="mb-2 block rounded-sm border border-line bg-surface p-4 hover:text-primary" href="${shellPages.has(model.key) ? `index.html?deliveryPage=${encodeURIComponent(model.key)}` : `${model.key}.html`}"><span class="mr-4 text-xs text-tertiary">${escape(model.category)}</span>${escape(model.title)}</a>`).join('')}</main></body></html>`;
await fs.writeFile(path.join(out, 'catalog.html'), catalog);
const require = createRequire(at('package.json'));
const styleFiles=['input.css','list-components.css','table-popovers.css','card-components.css','scheme-panel.css','scheme-editor.css','date-range.css','document-controls.css','detail-components.css','group-components.css','flow-components.css','switch-components.css','tree-components.css','api-components.css','record-components.css','workbench-components.css','inline-alerts.css'];
const styleSources=await Promise.all(styleFiles.map(file=>fs.readFile(at('src/css',file),'utf8')));
// Runtime-created states must survive CSS pruning before a dialog is ever opened.
const componentClasses=[...new Set(styleSources.flatMap(css=>[...css.matchAll(/\.((?:bip|yd)-[\w-]+)/g)].map(match=>match[1])))];
// Retain utilities already shipped for legacy templates when CSS is recompiled.
const compatibilityClasses=['static','absolute','relative','order-1','order-2','order-3','order-4','uppercase','outline','blur','transition','sticky','top-0','z-10','my-4','cursor-pointer','rounded-md','rounded-xs','border-l','bg-muted','text-2xl','text-base','text-md','font-medium','leading-5','hover:bg-secondary','hover:underline'];
// src/ and layouts/ are expressed relative to the skill root (the CLI cwd) so
// no generated artifact embeds a machine-specific path; only the per-run stage
// directory, which never leaves the machine, stays absolute.
const config = { content: [path.join(out, '**/*.html'), 'src/**/*.{mjs,js}', 'layouts/*.html'], safelist:[...componentClasses,...compatibilityClasses], theme: { extend: require(path.join(gen, 'tailwind.theme.js')) }, plugins: [] };
await fs.writeFile(path.join(gen, 'tailwind.config.cjs'), `module.exports = ${JSON.stringify(config, null, 2)};\n`);
await fs.writeFile(path.join(gen, 'input.css'), styleSources.join('\n'));
let tailwindOk = false;
const contentSources=await contentFingerprint(root);
if (!precompiledOnly) try {
  if (require('tailwindcss/package.json').version !== '3.4.17') throw new Error('Expected Tailwind CSS 3.4.17');
  const cliPath = require.resolve('tailwindcss/lib/cli.js');
  const result = spawnSync(process.execPath, [cliPath, '-c', path.join(gen, 'tailwind.config.cjs'), '-i', path.join(gen, 'input.css'), '-o', path.join(out, 'assets/css/tailwind.css'), '--minify'], { cwd: root, stdio: 'pipe', encoding: 'utf8' });
  tailwindOk = result.status === 0;
  if (!tailwindOk) console.warn('Tailwind CLI non-zero exit, falling back to pre-compiled assets:', result.stderr);
} catch (error) {
  console.warn('Tailwind CLI unavailable, falling back to pre-compiled assets:', error.message);
}
if (refreshCssCache==='true' && !tailwindOk) throw new Error('CSS cache refresh requires Tailwind CSS 3.4.17; fallback cannot refresh the cache');
if (!tailwindOk) {
  // Fallback: copy pre-compiled tailwind.css from this skill's static assets
  const precompiled = cssCache ? path.join(path.resolve(cssCache), 'tailwind.css') : at('assets/css/tailwind.css');
  const cached = JSON.parse(await fs.readFile(cssCache ? path.join(path.resolve(cssCache), 'compiled-source.json') : at('assets/css/compiled-source.json'),'utf8'));
  const digest = value => crypto.createHash('sha256').update(value).digest('hex');
  const cacheStale = JSON.stringify(cached.contentSources)!==JSON.stringify(contentSources) || cached.cssSha256 !== digest(await fs.readFile(precompiled)) || cached.themeSha256 !== digest(tokenBuild.theme) ||
      styleFiles.some((file,index)=>cached.sources?.[file] !== digest(styleSources[index]));
  if (precompiledOnly) {
    if (cached.compiler !== 'tailwindcss@3.4.17') throw Error('PRECOMPILED_COMPILER_RECEIPT_INVALID');
    if (previewCssContract) {
      const { familyFile } = await import('../../resolve-support.mjs');
      const { validatePreviewCssContract } = await import(pathToFileURL(familyFile('lib/template-preview-precompiled.mjs')).href);
      await validatePreviewCssContract({file:previewCssContract,stagedRoot:path.resolve(root,'../../../..'),contentSources,
        themeSha256:digest(tokenBuild.theme),styleSources:Object.fromEntries(styleFiles.map((file,index)=>[file,digest(styleSources[index])])),cssSha256:digest(await fs.readFile(precompiled))});
    } else if (cacheStale) throw Error('PRECOMPILED_SOURCE_STALE: bundled CSS does not match the current complete source');
  }
  if (cacheStale || precompiledOnly) {
    // Staleness alone does not prove the shipped CSS is wrong: the fingerprint
    // also covers non-style inputs. Decide by checking the artifact instead.
    const cssDir = path.join(out, 'assets/css');
    const css = [(await fs.readFile(precompiled, 'utf8')), ...(await Promise.all((await fs.readdir(cssDir)).filter(name => name.endsWith('.css')).map(async name => fs.readFile(path.join(cssDir, name), 'utf8'))))].join('\n');
    const html = (await Promise.all((await fs.readdir(out)).filter(name => name.endsWith('.html')).map(async name => fs.readFile(path.join(out, name), 'utf8')))).join('\n');
    const used = [...new Set([...html.matchAll(/\b(?:bip|yd)-[\w-]+/g)].map(match => match[0]))].sort();
    // Only classes the style sources actually define can be "lost"; markup hooks
    // with no rule anywhere are not a cache-staleness symptom.
    const defined = new Set(componentClasses);
    const missing = used.filter(selector => defined.has(selector) && !css.includes('.' + selector));
    console.warn(`[prototype-builder] ${precompiledOnly ? '已严格核验包内预编译 CSS 与具名预览来源' : '预编译 CSS 缓存判定为陈旧（源或构建器变更），已改用随包缓存'}；组件类名覆盖 ${used.length - missing.length}/${used.length}${missing.length ? '，缺失: ' + missing.slice(0, 12).join(' ') : ''}`);
    if (missing.length) throw new Error('Pre-compiled CSS cannot cover this delivery; missing component classes: ' + missing.slice(0, 12).join(' ') + '. Rebuild with Tailwind CSS 3.4.17 and refresh compiled-source.json.');
  }
  await fs.copyFile(precompiled, path.join(out, 'assets/css/tailwind.css'));
}
if (refreshCssCache==='true') {
  // The pack's precompiled CSS is published content: a build that rewrote it would silently change the
  // bytes a project lock had just recorded. Refreshing the cache therefore needs an explicit directory
  // outside the pack, and reads still prefer the pack until a release step copies the result in.
  const cache = path.resolve(cssCache);
  const digest = value => crypto.createHash('sha256').update(value).digest('hex');
  const css = await fs.readFile(path.join(out,'assets/css/tailwind.css'));
  await fs.mkdir(cache,{recursive:true});
  // Re-checked after mkdir: the directory may not have existed when the flags were validated, and a leaf
  // symlink can only be judged against what exists at the moment the bytes are written.
  for (const name of ['tailwind.css', 'compiled-source.json']) refuseInPack(path.join(cache, name), `--css-cache/${name}`);
  await fs.writeFile(path.join(cache,'tailwind.css'),css);
  await fs.writeFile(path.join(cache,'compiled-source.json'),JSON.stringify({compiler:'tailwindcss@3.4.17',cssSha256:digest(css),themeSha256:digest(tokenBuild.theme),contentSources,sources:Object.fromEntries(styleFiles.map((file,index)=>[file,digest(styleSources[index])]))},null,2)+'\n');
  console.warn(`[prototype-builder] 预编译 CSS 已写入包外缓存 ${cache}；随包发布的 assets/css 需要发布步骤显式更新`);
}
// SPEC.md / EXCEPTIONS.md are internal contracts and stay in the skill; the
// delivery ships only machine facts, so internal QA narrative cannot leak.
const lifecyclePages = models.filter(model => model.lifecycle).map(model => model.key);
const hasDemoRecords = Object.values(mockForPackage.datasets).some(dataset => Array.isArray(dataset?.records) && dataset.records.some(record => record?.prototypeDataSource === 'demo'));
const returnReview=business?.receipt?.returnScopeAudit;
const returnPending=Boolean(returnReview?.declaredPages?.length||returnReview?.unresolvedPages?.length);
await fs.writeFile(path.join(out, 'DELIVERY.md'), `# 交付说明\n\n${hasDemoRecords ? '- 数据说明：标记为本地演示数据的业务记录仅用于原型操作演示，不代表真实业务记录；未指定的业务值不由此推定。\n' : ''}${lifecyclePages.length ? `- 状态流转：${lifecyclePages.join(' / ')} 页含生命周期；迁移只改本地演示数据，未连接任何后台或审批服务。\n` : ''}- 包名：${name}\n- 入口：${host || frame === 'workbench' ? 'index' : entry}.html\n- 框架：${frame}\n- 主题：${themeName || 'red'}（可选 red / blue）\n- 模板：${keys.join(', ')}\n\n## 验证覆盖\n\n- 已通过：包结构、离线资源闭包、文件哈希一致性（见 delivery-manifest.json）\n- 未验证：浏览器交互与像素还原，需在真实浏览器中人工验收\n${returnPending ? '- 待审：编辑页返回目标或实际落点未由本构建独立完成浏览器验收；请核对生产回执及交互证据。\n' : ''}- 未验证：与原始设计附件的一致性\n`);
// The collection refresh has to happen on the staged output, before the manifest hashes anything: a page
// rewritten after hashing leaves a package whose own delivery-manifest no longer describes it, and the
// verifier's L1 plus republish guard both fail on it. A throw here leaves the stage unpublished.
{
  const hook = path.resolve(root, '..', 'scripts', 'refresh-workbench-gallery.mjs');
  if (fsSync.existsSync(hook)) {
    const receipt = await (await import(pathToFileURL(hook).href)).refreshWorkbenchGallery(out);
    console.warn(`[prototype-builder] 工作台收录清单：${receipt.status} · ${receipt.reason} · 条目 ${receipt.entries} · 改写 ${receipt.hosts.join(' ') || '无'}`);
  } else console.warn(`[prototype-builder] 工作台收录清单刷新钩子缺失：${hook} 不在本安装内；本次发布未刷新收录目录，交付包自身页面不受影响`);
}
let businessObjectRequirements;
if(business){
 const {writeBusinessObjectDocuments}=await import(pathToFileURL(familyFile('lib/mdf-business-object-document.mjs')).href);
 businessObjectRequirements=await writeBusinessObjectDocuments(out,{terminal:'pc',instance:business.instance,source:business.requirementSource});
 await fs.appendFile(path.join(out,'DELIVERY.md'),'\n- 业务对象创建需求（'+businessObjectRequirements.status+'）：'+(businessObjectRequirements.files.map(file=>'['+file+']('+file+')').join('、')||'无可导出业务详情')+'\n');
}
async function files(dir, prefix = '') { const result = []; for (const entry of await fs.readdir(dir, { withFileTypes: true })) { if (entry.name === 'delivery-manifest.json') continue; const name = prefix + entry.name; if (entry.isDirectory()) result.push(...await files(path.join(dir, entry.name), name + '/')); else result.push(name); } return result.sort(); }
const paths = await files(out);
const hashes = Object.fromEntries(await Promise.all(paths.map(async name => [name, crypto.createHash('sha256').update(await fs.readFile(path.join(out, name))).digest('hex')])));
await fs.writeFile(path.join(out, 'delivery-manifest.json'), JSON.stringify({ version: 1, platform: 'pc', parityStatus: 'NOT_RUN', inputType: business?'reviewed-production':fixtureReceipt ? 'business-fixture' : 'template-demo', production:business?.receipt, ...(businessObjectRequirements?{businessObjectRequirements}:{}), entry, pageSpecs:business?.models.map(model=>({key:model.key,template:model.templateKey,dataset:model.dataset,mode:'reviewed-business',...((business.requiredMappings||[]).some(item=>item.page===model.key)?{requiredFields:[...new Set(business.requiredMappings.filter(item=>item.page===model.key).map(item=>item.field))]}:{})})), pageMap: deliveryPageMap, pageMapSha256: deliveryPageMapSha256, inputSha256:business?.receipt.instanceSha256 || fixtureReceipt?.inputSha256, frame, namespace: name, theme: themeName || 'red', ...(lifecyclePages.length ? { lifecycle: { pages: lifecyclePages, localOnly: true } } : {}), availableThemes: ['red', 'blue'], templates: keys, files: paths, hashes }, null, 2) + '\n');
await publishOutput(output);
console.log(JSON.stringify({ output: destination, templates: keys.length, files: paths.length, ...(returnPending?{status:'INCOMPLETE',returnScopeAudit:returnReview}:{}) }, null, 2));
} finally { await fs.rm(output.stage,{recursive:true,force:true}); if(!args.includes('--workdir')) await fs.rm(gen,{recursive:true,force:true}).catch(()=>{}); }
