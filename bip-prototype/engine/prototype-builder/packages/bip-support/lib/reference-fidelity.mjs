import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createPageMap, pageMapSha256, validatePageMap } from './page-graph-contract.mjs';

export const REFERENCE_FIDELITY_PROFILE = 'reference-fidelity';
export const REFERENCE_FIDELITY_BASELINES = Object.freeze({
  'standard-list': { kind: 'list', template: 'StandardListTinperTemplate' },
  'detail-view': { kind: 'detail', template: 'DetailPageTinperTemplate' },
  'detail-edit': { kind: 'edit', template: 'DetailPageTinperTemplateEdit' },
  workbench: { kind: 'workbench', template: 'StandardWorkbenchTinperTemplate' },
});

export const REFERENCE_FIDELITY_LIMITS = Object.freeze({
  bytes: 30_000_000,
  entries: 2_000,
});

const TEMPLATE_DEMOS = path.join('assets', 'runtime', 'examples', 'template-demos');
const PREVIEW_MANIFEST_SCHEMAS = new Set(['prototype-builder.skill-preview/v1', 'bip-prototype-builder.skill-preview/v1', 'yondesign.skill-preview/v1']);
// Historical manifests retain this exact original member even though the live
// production module has gained new APIs. Read the already archived original;
// never bless current runtime bytes by changing an old manifest's hash.
const HISTORICAL_MEMBER_SOURCES = Object.freeze({
  'packs/bip-web/runtime/bip-tailwind/src/js/components/scheme-editor-shell.js': Object.freeze({
    path: 'assets/runtime/examples/template-demos/shared/assets/js/components/scheme-editor-shell.js',
    bytes: 982,
    sha256: 'a0925902072c0422bbec54a7281becd1b7b69e997bf1550b8803a46f49230d6d',
  }),
});
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const sha256File = async file => sha256(await fs.readFile(file));
const toPosix = value => value.split(path.sep).join('/');
const safeRelative = value => typeof value === 'string'
  && value.length > 0
  && !path.isAbsolute(value)
  && !value.split(/[\\/]/).includes('..');
const inside = (root, target) => target === root || target.startsWith(root + path.sep);
const htmlEscape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function fail(code, message) {
  throw new Error(`${code}：${message}`);
}

export function readReferenceFidelityRequest(plan) {
  if (plan?.deliveryProfile == null || plan.deliveryProfile === 'production') {
    if (plan?.referenceFidelity !== undefined) fail('REFERENCE_FIDELITY_PROFILE_REQUIRED', `referenceFidelity 只能与 ${REFERENCE_FIDELITY_PROFILE} 同时使用`);
    return null;
  }
  if (plan.deliveryProfile !== REFERENCE_FIDELITY_PROFILE) {
    fail('REFERENCE_FIDELITY_PROFILE_INVALID', `deliveryProfile 只能是 production 或 ${REFERENCE_FIDELITY_PROFILE}`);
  }
  const request = plan.referenceFidelity;
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    fail('REFERENCE_FIDELITY_REQUEST_REQUIRED', 'referenceFidelity 必须声明 baselineDemo 和 retainDemoApproval');
  }
  const keys = Object.keys(request);
  const unsupported = keys.filter(key => !['baselineDemo', 'retainDemoApproval'].includes(key));
  if (unsupported.length) fail('REFERENCE_FIDELITY_REQUEST_INVALID', `不支持的 referenceFidelity 字段 ${unsupported.join('、')}`);
  const baseline = REFERENCE_FIDELITY_BASELINES[request.baselineDemo];
  if (!baseline) {
    fail('REFERENCE_FIDELITY_BASELINE_DENIED', `baselineDemo 只允许 ${Object.keys(REFERENCE_FIDELITY_BASELINES).join('、')}`);
  }
  if (typeof request.retainDemoApproval !== 'boolean') {
    fail('REFERENCE_FIDELITY_APPROVAL_EXPLICIT', 'retainDemoApproval 必须显式为 true 或 false；演示审批不得默认带入');
  }
  return { profile: REFERENCE_FIDELITY_PROFILE, baselineDemo: request.baselineDemo, retainDemoApproval: request.retainDemoApproval, ...baseline };
}

function pageReferencesFromModel(model, sourceFile) {
  const references = [
    ...Object.values(model?.routes || {}),
    ...(model?.workbench?.pages || []).map(page => page?.file),
  ].filter(value => typeof value === 'string' && /\.html?(?:[?#].*)?$/i.test(value));
  return references.map(value => path.posix.normalize(path.posix.join(path.posix.dirname(sourceFile), value.split(/[?#]/, 1)[0])));
}

async function readManifest({ root, demo }) {
  const manifestFile = path.join(root, TEMPLATE_DEMOS, demo, 'preview-manifest.json');
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8')); }
  catch (error) { fail('REFERENCE_FIDELITY_MANIFEST_MISSING', `${demo} 的 preview-manifest.json 无法读取：${error.message}`); }
  if (!PREVIEW_MANIFEST_SCHEMAS.has(manifest?.schemaVersion) || manifest?.demo !== demo || manifest?.root !== 'skill' || !Array.isArray(manifest?.members) || !manifest.members.length) {
    fail('REFERENCE_FIDELITY_MANIFEST_INVALID', `${demo} 的 preview-manifest.json 不符合正式预览闭包合同`);
  }
  if (!safeRelative(manifest.entry) || !manifest.entry.startsWith(`${toPosix(TEMPLATE_DEMOS)}/${demo}/`)) {
    fail('REFERENCE_FIDELITY_ENTRY_INVALID', `${demo} 的入口不在本 Demo 目录内`);
  }
  const members = [];
  for (const member of manifest.members) {
    if (!member || !safeRelative(member.path) || !Number.isInteger(member.bytes) || member.bytes < 0 || !/^[a-f0-9]{64}$/.test(member.sha256 || '')) {
      fail('REFERENCE_FIDELITY_MANIFEST_INVALID', `${demo} 的成员登记无效`);
    }
    const archived = HISTORICAL_MEMBER_SOURCES[member.path];
    const sourcePath = archived?.bytes === member.bytes && archived.sha256 === member.sha256 ? archived.path : member.path;
    const absolute = path.resolve(root, sourcePath);
    if (!inside(root, absolute)) fail('REFERENCE_FIDELITY_PATH_ESCAPE', `${demo} 的成员越出技能根：${member.path}`);
    if (sourcePath !== member.path) {
      let parent = path.resolve(root);
      for (const part of sourcePath.split('/').slice(0, -1)) {
        parent = path.join(parent, part);
        let directory;
        try { directory = await fs.lstat(parent); } catch { fail('REFERENCE_FIDELITY_MEMBER_MISSING', `${demo} 缺少归档 ${sourcePath}`); }
        if (!directory.isDirectory() || directory.isSymbolicLink()) fail('REFERENCE_FIDELITY_MEMBER_INVALID', `${demo} 的归档目录不是普通目录：${sourcePath}`);
      }
    }
    let stat;
    try { stat = await fs.lstat(absolute); } catch { fail('REFERENCE_FIDELITY_MEMBER_MISSING', `${demo} 缺少 ${member.path}`); }
    if (!stat.isFile() || stat.isSymbolicLink()) fail('REFERENCE_FIDELITY_MEMBER_INVALID', `${demo} 的成员不是普通文件：${member.path}`);
    if (stat.size !== member.bytes) fail('REFERENCE_FIDELITY_BYTES_DRIFT', `${member.path} 登记 ${member.bytes}，实际 ${stat.size}`);
    if (await sha256File(absolute) !== member.sha256) fail('REFERENCE_FIDELITY_SHA_DRIFT', `${member.path} 与正式 Demo 基线不一致`);
    members.push({ ...member, sourcePath });
  }
  if (!members.some(member => member.path === manifest.entry)) fail('REFERENCE_FIDELITY_ENTRY_UNDECLARED', `${demo} 的入口未写入闭包清单`);
  return { manifestFile, manifest, members };
}

async function readModelFromEntry(root, entry) {
  const source = await fs.readFile(path.join(root, entry), 'utf8');
  const matched = source.match(/<script type="application\/json" id="delivery-data">([\s\S]*?)<\/script>/i);
  if (!matched) return null;
  try { return JSON.parse(matched[1]).model || null; }
  catch (error) { fail('REFERENCE_FIDELITY_ENTRY_DATA_INVALID', `${entry} 的 delivery-data 无法解析：${error.message}`); }
}

async function collectClosure({ root, baselineDemo }) {
  // A fidelity instance is still a BIP delivery, not a naked Demo.  Always
  // include the official workbench closure; the graph walk then retains its
  // page dependencies as well as the selected baseline's interaction routes.
  const queue = [baselineDemo, 'workbench'];
  const seenDemos = new Set();
  const manifests = [];
  const members = new Map();
  while (queue.length) {
    const demo = queue.shift();
    if (seenDemos.has(demo)) continue;
    seenDemos.add(demo);
    const loaded = await readManifest({ root, demo });
    manifests.push(loaded);
    for (const member of loaded.members) members.set(member.path, member);
    const model = await readModelFromEntry(root, loaded.manifest.entry);
    for (const reference of pageReferencesFromModel(model, loaded.manifest.entry)) {
      const segments = reference.split('/');
      const marker = segments.indexOf('template-demos');
      const nextDemo = marker >= 0 ? segments[marker + 1] : null;
      if (nextDemo && nextDemo !== 'shared' && !seenDemos.has(nextDemo)) queue.push(nextDemo);
    }
  }
  return { manifests, members };
}

function primaryInjection({ plan, instance, request, detailEditReviews }) {
  const page = instance?.pages?.[0];
  const input = plan?.pages?.[0];
  if (!page || !input) fail('REFERENCE_FIDELITY_INSTANCE_INVALID', '物化实例必须包含一个页面');
  if (instance.pages.length !== 1 || plan.pages.length !== 1) fail('REFERENCE_FIDELITY_ONE_PAGE_ONLY', '当前 reference-fidelity MVP 每次只允许一个业务页面；多页请使用 production 工作台模式');
  if (page.template !== request.template || input.kind !== request.kind) {
    fail('REFERENCE_FIDELITY_TEMPLATE_MISMATCH', `${request.baselineDemo} 只允许 ${request.kind}/${request.template}，实得 ${input.kind}/${page.template}`);
  }
  const readonlyDetail = request.baselineDemo === 'detail-view' && input.detailEditPolicy?.mode === 'readonly';
  const readonlyReview = Array.isArray(detailEditReviews) && detailEditReviews.some(review => review?.page === input.key && review.mode === 'readonly' && review.basis === 'user-readonly' && review.sourceQuote === input.detailEditPolicy?.sourceQuote);
  if (request.baselineDemo === 'detail-view' && (!readonlyDetail || !readonlyReview || typeof input.detailEditPolicy?.sourceQuote !== 'string' || !input.detailEditPolicy.sourceQuote.trim())) {
    fail('REFERENCE_FIDELITY_DETAIL_EDIT_UNSUPPORTED', '单页详情只支持有明确依据的只读策略；真实编辑页尚未接入');
  }
  if (readonlyDetail && ([...(input.actions || []), ...(page.requiredActions || [])].some(action => ['edit', 'create', 'copy'].includes(action)) || ['edit', 'create', 'copy'].some(action => input.routes?.[action] || page.routes?.[action]))) {
    fail('REFERENCE_FIDELITY_READONLY_ACTION_CONFLICT', '只读详情不能声明尚未接入的编辑、新增或复制动作');
  }
  const entity = plan.entities?.[input.entity];
  if (!entity) fail('REFERENCE_FIDELITY_ENTITY_INVALID', `页面 ${input.key} 未找到业务实体`);
  const fields = (input.fieldKeys || entity.fields.map(field => field.key)).map(key => {
    const field = entity.fields.find(item => item.key === key);
    if (!field) fail('REFERENCE_FIDELITY_FIELD_INVALID', `页面 ${input.key} 引用了不存在字段 ${key}`);
    return { key: field.key, label: field.label, type: field.type };
  });
  return {
    pageKey: page.key,
    title: page.title,
    dataset: page.dataset,
    fields,
    actions: [...page.requiredActions],
    routes: { ...page.routes },
    template: page.template,
    readonlyDetail,
  };
}

async function registeredWorkbenchPages({ root, members, request, injection, hostEntry }) {
  const candidates = new Map();
  const primaryPrefix = `${toPosix(TEMPLATE_DEMOS)}/${request.baselineDemo}/`;
  for (const member of members) {
    if (!/\.html?$/i.test(member.path) || member.path.startsWith(`${toPosix(TEMPLATE_DEMOS)}/workbench/`)) continue;
    const model = await readModelFromEntry(root, member.path);
    if (!model?.key || model.kind === 'workbench') continue;
    const primary = member.path.startsWith(primaryPrefix) && model.key === request.template;
    const key = primary ? injection.pageKey : model.key;
    const title = primary ? injection.title : model.title;
    const preferred = path.posix.basename(member.path) === `${model.key}.html`;
    const candidate = { key, title, file: path.posix.relative(path.posix.dirname(hostEntry), member.path), deliveryFile: member.path, primary, preferred };
    const current = candidates.get(key);
    if (!current || (!current.preferred && preferred)) candidates.set(key, candidate);
  }
  if (request.baselineDemo === 'workbench') return [];
  const pages = [...candidates.values()];
  const primary = pages.find(page => page.primary);
  if (!primary) fail('REFERENCE_FIDELITY_PRIMARY_PAGE_MISSING', `${request.baselineDemo} 缺少可由工作台打开的正式页面`);
  return [primary, ...pages.filter(page => !page.primary).sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))];
}

function pageMapFor({ injection, request, hostEntry, registeredPages, serviceTitle }) {
  const nativeWorkbench = request.baselineDemo === 'workbench';
  const primary = nativeWorkbench
    ? { key: injection.pageKey, title: injection.title, file: hostEntry, deliveryFile: hostEntry }
    : registeredPages[0];
  return createPageMap({
    schemaVersion: 1,
    kind: 'page-map',
    platform: 'pc',
    frame: nativeWorkbench ? 'workbench-home' : 'workbench',
    entry: primary.key,
    host: { pageKey: 'ReferenceFidelityWorkbenchHost', title: nativeWorkbench ? injection.title : '首页', file: hostEntry },
    pages: [{
      pageKey: primary.key,
      title: primary.title,
      file: primary.deliveryFile,
      template: injection.template,
      tab: nativeWorkbench ? null : { key: primary.key, title: primary.title },
      quickApp: nativeWorkbench ? null : { target: primary.key, title: serviceTitle },
    }],
  });
}

function fidelityWorkbenchScript({ quickApps, standardHome }) {
  return `(() => {
const apps=${JSON.stringify(quickApps)};
const standardHome=${JSON.stringify(standardHome)};
function render() {
  const root=document.querySelector('[data-ui="source-workbench"]');
  const model=window.DeliveryUI?.model;
  const grid=document.querySelector('[data-wb-quick-grid]');
  if(grid) {
    grid.replaceChildren();
    for(const app of apps) {
      const button=document.createElement('button');
      button.type='button';button.className='wb-quickApp';button.dataset.action='wb-home-open';
      button.dataset.key=app.pageKey;button.dataset.quickOrder=String(app.order);button.title=app.title;
      const icon=document.createElement('span');icon.className='wb-quickIcon';icon.style.setProperty('--quick-icon-bg','#1677ff');
      const label=document.createElement('em');label.textContent=app.title;
      button.append(icon,label);grid.append(button);
    }
  }
  if(standardHome && root && model?.workbench) {
    root.querySelectorAll('[data-wb-menu-group]').forEach(group=>{if(group.dataset.wbMenuGroup!=='common')group.remove();});
    const common=root.querySelector('[data-wb-section="common"]');
    if(common) {
      common.replaceChildren();
      for(const app of apps) {
        const button=document.createElement('button');button.type='button';button.className='wb-railQuickItem';
        button.dataset.action='wb-home-open';button.dataset.key=app.pageKey;button.dataset.launcherLabel=app.title;
        const icon=document.createElement('i');icon.className='wb-appMenuIcon';
        const glyph=document.createElement('b');glyph.className='wb-appMenuIconFallback';glyph.textContent=app.title.slice(0,1);glyph.setAttribute('aria-hidden','true');icon.append(glyph);
        const label=document.createElement('span');label.className='wb-appMenuTitle';label.textContent=app.title;
        button.append(icon,label);common.append(button);
      }
    }
    const launcher=root.querySelector('[data-wb-app-launcher-template]')?.content;
    launcher?.querySelectorAll('[data-wb-launcher-category-group]').forEach(group=>{if(group.dataset.wbLauncherCategoryGroup!=='common')group.remove();});
    launcher?.querySelectorAll('[data-wb-launcher-group-panel]').forEach(panel=>{if(panel.dataset.wbLauncherGroupPanel!=='common')panel.remove();});
    launcher?.querySelectorAll('[data-wb-launcher-item]').forEach(item=>{
      if(item.dataset.key!==model.workbench.homeKey) { item.remove();return; }
      item.dataset.launcherLabel=model.workbench.homeTitle;
      const label=item.querySelector('.wb-appMenuTitle');if(label)label.textContent=model.workbench.homeTitle;
    });
    window.WORKBENCH_MENU_DATA=[];
    root.querySelector('[data-action="wb-rail-mode"][data-mode="dynamic"]')?.click();
  }
  const key=new URLSearchParams(location.search).get('deliveryPage');
  if(key && root && model?.workbench && (key===model.workbench.homeKey || model.workbench.pages.some(page=>page.key===key))) {
    // Use the existing workbench navigation path even for a registered page
    // that intentionally has no initial tab or homepage shortcut.
    const button=document.createElement('button');
    button.type='button';button.hidden=true;button.dataset.action='wb-open';button.dataset.key=key;
    root.append(button);button.click();button.remove();
  }
  const tabs=document.querySelector('[data-wb-tabs]');
  if(tabs) {
    const sync=()=>{
      const active=tabs.querySelector('[aria-selected="true"]');if(active?.dataset.key)document.body.dataset.activePage=active.dataset.key;
      if(!standardHome)return;
      const home=root?.querySelector('.wb-homeButton');home?.classList.add('wb-railMenuItemActive');home?.setAttribute('aria-current','page');
      root?.querySelectorAll('[data-nav-menu]').forEach(button=>{button.disabled=true;button.setAttribute('aria-disabled','true');button.dataset.navDemo='true';button.classList.remove('wb-navActive');button.classList.add('wb-navSecondary');});
      const ui=window.DeliveryUI;
      if(ui?.workbenchState)ui.workbenchState.top=model.workbench.homeKey;
      ui?.actions?.set('wb-top-menu',()=>{});
      for(const app of apps){
        const tab=[...tabs.querySelectorAll('button[role="tab"]')].find(button=>button.dataset.key===app.pageKey);
        if(tab&&tab.textContent!==app.title)tab.textContent=app.title;
        const stateTab=ui?.workbenchState?.tabs?.find(item=>item.key===app.pageKey);if(stateTab)stateTab.title=app.title;
      }
    };
    new MutationObserver(sync).observe(tabs,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-selected']});sync();
  }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',render,{once:true});else render();
})();
`;
}

function patchDeliveryData(source, { injection, instance, retainDemoApproval, isPrimary, workbench, advancedSearch }) {
  const matcher = /<script type="application\/json" id="delivery-data">([\s\S]*?)<\/script>/i;
  const matched = source.match(matcher);
  if (!matched) return { source, patched: false };
  let boot;
  try { boot = JSON.parse(matched[1]); }
  catch (error) { fail('REFERENCE_FIDELITY_DELIVERY_DATA_INVALID', `复制的页面 delivery-data 无法解析：${error.message}`); }
  const model = boot.model || {};
  if (isPrimary) {
    model.title = injection.title;
    model.dataset = injection.dataset;
    model.requiredActions = injection.actions;
    model.referenceFidelity = {
      pageKey: injection.pageKey,
      fields: injection.fields,
      actions: injection.actions,
      routes: injection.routes,
    };
    if (injection.readonlyDetail) {
      model.routes = { ...(model.routes || {}) };
      delete model.routes.edit;
      delete model.routes.create;
      delete model.routes.copy;
    }
    const page = instance.pages[0];
    const config = page.config || {};
    if (config.groups?.length) model.groups = config.groups;
    if (config.queryFields) {
      const fields = [...(injection.fields || []), ...Object.values(config.tables || {}).flatMap(table => table.columns || [])];
      model.queryFields = config.queryFields.map(field => typeof field === 'string' ? fields.find(item => item.key === field) : field).filter(Boolean);
    }
    if (config.tables && Object.keys(config.tables).length) model.tables = { ...model.tables, ...config.tables };
    if (advancedSearch) {
      model.defaults = config.defaults || {};
      model.schemes = [{ id: 'default', name: '默认方案', values: model.defaults }];
      boot.namespace = `delivery:reference-fidelity:${sha256(JSON.stringify(instance))}`;
    }
    else if (config.recordDefaults) model.defaults = { ...model.defaults, ...config.recordDefaults };
    if (instance.datasets?.[page.dataset]) {
      boot.mock = { ...(boot.mock || {}), version: 1, datasets: { ...(boot.mock?.datasets || {}), [page.dataset]: instance.datasets[page.dataset] } };
    }
  }
  if (workbench) {
    const home = model.workbench || {};
    model.businessProduction = true;
    model.businessHost = !workbench.nativeWorkbench;
    model.referenceFidelityWorkbench = { pageMap: 'page-map.json', pages: workbench.pageMap.pages };
    if (workbench.nativeWorkbench) {
      // An explicitly requested workbench keeps its requested title and layout.
      model.title = injection.title;
      model.workbench = { ...home, homeKey: home.homeKey || model.key, homeTitle: injection.title, initialPage: home.homeKey || model.key, openPages: [], quickApps: [], pages: [] };
    } else {
      model.workbenchPreset = 'standard-home';
      model.workbenchMenuMode = 'common';
      model.workbenchRailMode = 'dynamic';
      model.workbench = {
        ...home,
        preset: 'standard-home',
        railMode: 'dynamic',
        homeKey: home.homeKey || model.key,
        homeTitle: home.homeTitle || '首页',
        initialPage: injection.pageKey,
        openPages: [injection.pageKey],
        lazyOpenPages: true,
        quickApps: workbench.quickApps.map(app => ({ title: app.title, target: app.pageKey })),
        services: workbench.quickApps.map(app => ({ key: injection.dataset, title: app.title, entryKey: app.pageKey, pageKeys: [app.pageKey] })),
        pages: workbench.registeredPages.map(page => ({ key: page.key, title: page.title, file: page.file, ...(page.primary ? { serviceKey: injection.dataset, serviceTitle: workbench.quickApps[0]?.title, serviceEntryKey: page.key, entryRole: 'service' } : {}) })),
      };
      model.navigation = workbench.registeredPages.map(page => ({ key: page.key, title: page.title, kind: 'reference-fidelity-page' }));
    }
  }
  if (!retainDemoApproval && model.sourceDetail) model.sourceDetail = false;
  const encoded = JSON.stringify(boot).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
  let output = source.replace(matcher, `<script type="application/json" id="delivery-data">${encoded}</script>`);
  if (isPrimary) output = output.replace(/<title>[^<]*<\/title>/i, `<title>${htmlEscape(injection.title)}</title>`);
  if (isPrimary && injection.readonlyDetail) {
    output = output.replace(/<button\b(?=[^>]*\bdata-action="record-(?:edit|create|copy)")[^>]*>[\s\S]*?<\/button>/gi, '');
    output = output.replace(/<button\b(?=[^>]*\baria-label="新增选项")[^>]*>[\s\S]*?<\/button>/gi, '');
  }
  if (!retainDemoApproval) {
    // Approval assets are intentionally outside this closure. Remove only their
    // static Demo embeds, without touching declared business routes or real URLs.
    const demoApproval = /<iframe\b(?=[^>]*\b(?:src|data-src)=["'](?:\.\/)?assets\/approval\/)[^>]*>[\s\S]*?<\/iframe>/gi;
    if (demoApproval.test(output)) {
      output = output.replace(demoApproval, '');
      output = output.replace(/<section\b(?=[^>]*\bid=["']assistant-panel-approval["'])[^>]*>\s*<\/section>/gi, '');
      output = output.replace(/<button\b(?=[^>]*\baria-controls=["']assistant-panel-approval["'])[^>]*>[\s\S]*?<\/button>/gi, '');
    }
  }
  if (advancedSearch) {
    const start = output.indexOf('<section data-search-region');
    const end = start < 0 ? -1 : output.indexOf('</section>', start);
    const app = /(<script defer src="assets\/js\/app\.js[^"\x3e]*"><\/script>)/i;
    if (end < 0 || !app.test(output)) fail('REFERENCE_FIDELITY_ADVANCED_ANCHOR_MISSING', '标准列表缺少高级筛选注入位置');
    const queryMarkup = output.slice(start, end).replace(/\schecked(?:="[^"]*")?/gi, '');
    output = output.slice(0, start) + queryMarkup + '<section data-advanced-panel hidden data-ui="advanced-search" class="bip-advanced" aria-label="高级查询条件"></section>' + output.slice(end);
    output = output.replace(/<\/head>/i, '<link rel="stylesheet" href="fidelity-advanced.css"></head>');
    const delegate = /(<script defer src="\.\.\/shared\/assets\/js\/core\/delegate\.js(?:\?[^"<>]*)?"><\/script>)/i;
    if (!delegate.test(output)) fail('REFERENCE_FIDELITY_ICON_ANCHOR_MISSING', '标准列表缺少图标扩展的 runtime 注入位置');
    output = output.replace(delegate, '$1<script defer src="fidelity-standard-icons.js"></script>');
    for (const [pattern, replacement] of [
      [/<script defer src="\.\.\/shared\/assets\/js\/components\/searchform\.js(?:\?[^"<>]*)?"><\/script>/i, 'fidelity-searchform.js'],
      [/<script defer src="assets\/js\/components\/search-scheme-editor\.js(?:\?[^"<>]*)?"><\/script>/i, 'fidelity-scheme-editor.js'],
      [/<script defer src="\.\.\/shared\/assets\/js\/components\/scheme-panel\.js(?:\?[^"<>]*)?"><\/script>/i, 'fidelity-scheme-panel.js'],
      [/<script defer src="\.\.\/shared\/assets\/js\/components\/scheme-editor-shell\.js(?:\?[^"<>]*)?"><\/script>/i, 'fidelity-scheme-shell.js'],
    ]) {
      if (!pattern.test(output)) fail('REFERENCE_FIDELITY_SCHEME_ANCHOR_MISSING', `标准列表缺少 ${replacement} 的注入位置`);
      output = output.replace(pattern, `<script defer src="${replacement}"></script>`);
    }
    output = output.replace(app, '<script defer src="fidelity-advanced.js"></script><script defer src="fidelity-scheme-adapter.js"></script>$1');
  }
  if (workbench) {
    output = output.replace(/<title>[^<]*<\/title>/i, `<title>${htmlEscape(workbench.nativeWorkbench ? injection.title : model.workbench.homeTitle)}</title>`);
    output = output.replace(/<\/body>/i, '<script defer src="fidelity-workbench.js"></script></body>');
  }
  return { source: output, patched: true };
}

async function listFiles(root, prefix = '') {
  const output = [];
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    const relative = `${prefix}${entry.name}`;
    const full = path.join(root, entry.name);
    if (entry.isSymbolicLink()) fail('REFERENCE_FIDELITY_OUTPUT_SYMLINK', `输出中不允许符号链接：${relative}`);
    if (entry.isDirectory()) output.push(...await listFiles(full, `${relative}/`));
    else if (entry.isFile()) output.push(relative);
  }
  return output.sort();
}

function redirectPage(entry, title) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${entry}"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${htmlEscape(title)}</title></head><body><p>正在打开 <a href="${entry}">${htmlEscape(title)}</a>…</p></body></html>\n`;
}

export async function createReferenceFidelityDelivery({ root, out, plan, instance, detailEditReviews, limits = REFERENCE_FIDELITY_LIMITS }) {
  const request = readReferenceFidelityRequest(plan);
  if (!request) fail('REFERENCE_FIDELITY_PROFILE_REQUIRED', `deliveryProfile 必须为 ${REFERENCE_FIDELITY_PROFILE}`);
  if (plan.terminal !== 'pc') fail('REFERENCE_FIDELITY_TERMINAL_DENIED', '当前 reference-fidelity MVP 只支持 PC');
  const injection = primaryInjection({ plan, instance, request, detailEditReviews });
  const closure = await collectClosure({ root, baselineDemo: request.baselineDemo });
  const approvalMarker = '/assets/approval/';
  const selected = [...closure.members.values()].filter(member => request.retainDemoApproval || !member.path.includes(approvalMarker));
  const excluded = [...closure.members.values()].filter(member => !selected.includes(member)).map(member => member.path).sort();
  const rootPrefix = toPosix(TEMPLATE_DEMOS);
  const hostEntry = `${rootPrefix}/workbench/index.html`;
  const registeredPages = await registeredWorkbenchPages({ root, members: selected, request, injection, hostEntry });
  const serviceTitle = instance.businessObjects?.[injection.dataset]?.name || injection.title.replace(/(?:列表|详情|编辑|新增)(?:页面|页)?$/, '').trim() || injection.title;
  const pageMap = pageMapFor({ injection, request, hostEntry, registeredPages, serviceTitle });
  const quickApps = request.baselineDemo === 'workbench' ? [] : [{ pageKey: injection.pageKey, title: serviceTitle, order: 0 }];
  const workbench = { pageMap, registeredPages, quickApps, nativeWorkbench: request.baselineDemo === 'workbench' };
  const workbenchScript = fidelityWorkbenchScript({ quickApps, standardHome: !workbench.nativeWorkbench });
  const primaryEntry = `${rootPrefix}/${request.baselineDemo}/index.html`;
  const primarySource = request.baselineDemo === 'standard-list' ? await fs.readFile(path.join(root, primaryEntry), 'utf8') : '';
  const advancedSearch = primarySource.includes('data-action="advanced-search"');
  const advancedJs = advancedSearch ? await fs.readFile(path.join(root, 'packs/bip-web/runtime/bip-tailwind/src/js/components/advanced-search.js'), 'utf8') : '';
  // Load the PC renderer only when this PC fidelity delivery needs its icons.
  // Shared planning imports this module for both terminals.
  const iconRuntime = advancedSearch
    ? (await import('../../../packs/bip-web/runtime/bip-tailwind/src/standard-icons.mjs')).standardIconRuntime()
    : '';
  const iconSourcePath = 'packs/bip-web/runtime/bip-tailwind/src/standard-icons.mjs', iconGlyphPath = 'packs/bip-web/runtime/bip-tailwind/src/icon-glyphs.json';
  const iconSource = advancedSearch ? await fs.readFile(path.join(root, iconSourcePath)) : null;
  const iconGlyphSource = advancedSearch ? await fs.readFile(path.join(root, iconGlyphPath)) : null;
  const fidelityComponentNames = ['searchform', 'search-scheme-editor', 'scheme-panel', 'fidelity-scheme-adapter', 'scheme-editor-shell'];
  const fidelityComponentFiles = ['fidelity-searchform', 'fidelity-scheme-editor', 'fidelity-scheme-panel', 'fidelity-scheme-adapter', 'fidelity-scheme-shell'];
  const fidelityComponents = advancedSearch ? await Promise.all(fidelityComponentNames.map(name => fs.readFile(path.join(root, `packs/bip-web/runtime/bip-tailwind/src/js/components/${name}.js`), 'utf8'))) : [];
  const appCss = advancedSearch ? await fs.readFile(path.join(root, 'packs/bip-web/runtime/bip-tailwind/src/css/app.css'), 'utf8') : '';
  const cssStart = appCss.indexOf('/* fidelity-advanced-modal:start */'), cssEnd = appCss.indexOf('/* fidelity-advanced-modal:end */');
  if (advancedSearch && (cssStart < 0 || cssEnd <= cssStart)) fail('REFERENCE_FIDELITY_ADVANCED_STYLE_MISSING', '缺少高级筛选样式');
  const iconCss = advancedSearch ? appCss.match(/^\.bip-standard-icon\s*\{[^}]*\}/m)?.[0] : '';
  if (advancedSearch && !iconCss) fail('REFERENCE_FIDELITY_ICON_STYLE_MISSING', '缺少同源标准图标样式');
  const advancedCss = advancedSearch ? iconCss + '\n' + appCss.slice(cssStart, cssEnd) : '';
  let demoPersonPattern = null;
  try {
    const rules = JSON.parse(await fs.readFile(path.join(root, 'packages/bip-support/references/content-rules.json'), 'utf8'));
    const rule = rules.rules?.find(item => item.id === 'known-personal-name');
    if (rule?.pattern) demoPersonPattern = new RegExp(rule.pattern, 'g');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const sanitizedBaseline = [];
  function sanitizeDemoText(text, relative) {
    if (!demoPersonPattern) return text;
    let count = 0;
    const result = text.replace(demoPersonPattern, () => { count++; return '示例人员'; });
    if (count) sanitizedBaseline.push({ file: relative, replacements: count });
    return result;
  }
  const sourceBytes = selected.reduce((total, member) => total + member.bytes, 0);
  const extraEntries = advancedSearch ? fidelityComponents.length + 3 : 0;
  const estimate = sourceBytes + Buffer.byteLength(JSON.stringify({ request, injection, pageMap })) + Buffer.byteLength(workbenchScript) + Buffer.byteLength(advancedJs) + Buffer.byteLength(advancedCss) + Buffer.byteLength(iconRuntime) + fidelityComponents.reduce((total, source) => total + Buffer.byteLength(source), 0) + 4096;
  if (selected.length + 5 + extraEntries > limits.entries || estimate > limits.bytes) {
    fail('REFERENCE_FIDELITY_BUDGET_EXCEEDED', `预计 ${estimate} bytes / ${selected.length + 5 + extraEntries} 条，限制 ${limits.bytes} bytes / ${limits.entries} 条`);
  }
  await fs.mkdir(out, { recursive: true });
  const primaryPrefix = `${rootPrefix}/${request.baselineDemo}/`;
  const workbenchPrefix = `${rootPrefix}/workbench/`;
  const patched = [];
  for (const member of selected) {
    const sourceFile = path.join(root, member.sourcePath);
    const sourceBytes = await fs.readFile(sourceFile);
    if (sourceBytes.length !== member.bytes || sha256(sourceBytes) !== member.sha256) fail('REFERENCE_FIDELITY_SOURCE_CHANGED', `${member.path} 在闭包校验后改变`);
    const target = path.join(out, member.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    if (/\.html?$/i.test(member.path)) {
      const original = sanitizeDemoText(sourceBytes.toString('utf8'), member.path);
      const result = patchDeliveryData(original, {
        injection,
        instance,
        retainDemoApproval: request.retainDemoApproval,
        isPrimary: member.path.startsWith(primaryPrefix),
        workbench: member.path.startsWith(workbenchPrefix) ? workbench : null,
        advancedSearch: advancedSearch && path.posix.dirname(member.path) === path.posix.dirname(primaryEntry) && original.includes('data-action="advanced-search"'),
      });
      await fs.writeFile(target, result.source);
      if (result.patched) patched.push(member.path);
    } else if (/\.js$/i.test(member.path)) await fs.writeFile(target, sanitizeDemoText(sourceBytes.toString('utf8'), member.path));
    else await fs.writeFile(target, sourceBytes);
  }
  if (advancedSearch) {
    await fs.writeFile(path.join(out, path.posix.dirname(primaryEntry), 'fidelity-standard-icons.js'), iconRuntime);
    await fs.writeFile(path.join(out, path.posix.dirname(primaryEntry), 'fidelity-advanced.js'), advancedJs);
    await fs.writeFile(path.join(out, path.posix.dirname(primaryEntry), 'fidelity-advanced.css'), advancedCss);
    for (const [index, name] of fidelityComponentFiles.entries()) {
      await fs.writeFile(path.join(out, path.posix.dirname(primaryEntry), `${name}.js`), fidelityComponents[index]);
    }
  }
  await fs.writeFile(path.join(out, path.posix.dirname(hostEntry), 'fidelity-workbench.js'), workbenchScript);
  await fs.writeFile(path.join(out, 'page-map.json'), `${JSON.stringify(pageMap, null, 2)}\n`);
  const entry = hostEntry;
  await fs.writeFile(path.join(out, 'index.html'), redirectPage(entry, workbench.nativeWorkbench ? injection.title : '首页'));
  const closureDigest = sha256(JSON.stringify(selected.map(member => ({ path: member.path, sha256: member.sha256 }))));
  const receipt = {
    version: 1,
    profile: REFERENCE_FIDELITY_PROFILE,
    baseline: {
      demo: request.baselineDemo,
      manifests: closure.manifests.map(item => ({ demo: item.manifest.demo, schemaVersion: item.manifest.schemaVersion, entry: item.manifest.entry, sha256: sha256(JSON.stringify(item.manifest)) })),
      closureSha256: closureDigest,
      copiedMembers: selected.length,
      copiedSourceBytes: sourceBytes,
      linkedDemos: closure.manifests.map(item => item.manifest.demo).sort(),
      sourceBindings: selected.filter(member => member.sourcePath !== member.path)
        .map(({ path, sourcePath, bytes, sha256 }) => ({ path, sourcePath, bytes, sha256 })),
    },
    injection,
    sanitizedBaseline,
    advancedQueryRuntime: advancedSearch ? [
      { path: `${rootPrefix}/${request.baselineDemo}/fidelity-standard-icons.js`, sourcePath: iconSourcePath, sourceSha256: sha256(iconSource), dependencies: [{ path: iconGlyphPath, sha256: sha256(iconGlyphSource) }], generation: 'standardIconRuntime', bytes: Buffer.byteLength(iconRuntime), sha256: sha256(iconRuntime) },
      { path: `${rootPrefix}/${request.baselineDemo}/fidelity-advanced.js`, sourcePath: 'packs/bip-web/runtime/bip-tailwind/src/js/components/advanced-search.js', bytes: Buffer.byteLength(advancedJs), sha256: sha256(advancedJs) },
      { path: `${rootPrefix}/${request.baselineDemo}/fidelity-advanced.css`, sourcePath: 'packs/bip-web/runtime/bip-tailwind/src/css/app.css', sourceSha256: sha256(appCss), extraction: '.bip-standard-icon + fidelity-advanced-modal:start..end', bytes: Buffer.byteLength(advancedCss), sha256: sha256(advancedCss) },
      ...fidelityComponents.map((source, index) => ({ path: `${rootPrefix}/${request.baselineDemo}/${fidelityComponentFiles[index]}.js`, sourcePath: `packs/bip-web/runtime/bip-tailwind/src/js/components/${fidelityComponentNames[index]}.js`, bytes: Buffer.byteLength(source), sha256: sha256(source) })),
    ] : [],
    workbench: {
      source: 'official-workbench-demo',
      entry,
      pageMap: 'page-map.json',
      registeredPages: registeredPages.map(page => ({ pageKey: page.key, title: page.title, file: page.file })),
      ...(workbench.nativeWorkbench ? {} : { preset: 'standard-home', menuMode: 'common', railMode: 'dynamic' }),
      openTabs: request.baselineDemo === 'workbench' ? [] : [injection.pageKey],
      quickApps: quickApps.map(app => ({ pageKey: app.pageKey, title: app.title })),
      nativeWorkbenchException: request.baselineDemo === 'workbench',
    },
    approval: request.retainDemoApproval
      ? { retained: true, boundary: '演示审批仅用于高保真模板展示；不代表真实审批服务已接入。' }
      : { retained: false, excludedMembers: excluded, boundary: '未携带演示审批资源；正式业务审批仍由 production 模式与业务系统边界决定。' },
    budgetEstimate: { bytes: estimate, entries: selected.length + 5 + extraEntries, limits, status: 'WITHIN_LIMITS' },
    entry,
    patchedDeliveryData: patched,
  };
  await fs.writeFile(path.join(out, 'fidelity-receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
  const {writeBusinessObjectDocuments}=await import('./mdf-business-object-document.mjs');
  const businessObjectRequirements=await writeBusinessObjectDocuments(out,{terminal:'pc',instance});
  await fs.writeFile(path.join(out,'DELIVERY.md'),'# 交付说明\n\n- 字段范围：已声明内部详情字段。\n- 业务对象创建需求（'+businessObjectRequirements.status+'）：'+(businessObjectRequirements.files.map(file=>'['+file+']('+file+')').join('、')||'无可导出业务详情')+'\n');
  const files = await listFiles(out);
  const hashes = Object.fromEntries(await Promise.all(files.map(async relative => [relative, await sha256File(path.join(out, relative))])));
  const manifest = {
    version: 1,
    platform: 'pc',
    frame: pageMap.frame,
    profile: REFERENCE_FIDELITY_PROFILE,
    inputType: 'controlled-template-demo-instance',
    businessObjectRequirements,
    entry: 'index.html',
    pageSpecs: pageMap.pages.map(page => ({ key: page.pageKey, template: page.template, mode: 'reference-fidelity', dataset: injection.dataset })),
    pageMap,
    pageMapSha256: pageMapSha256(pageMap),
    referenceFidelity: { demo: request.baselineDemo, closureSha256: closureDigest, receipt: 'fidelity-receipt.json', pageMap: 'page-map.json', workbenchEntry: hostEntry, approvalRetained: request.retainDemoApproval },
    files,
    hashes,
  };
  await fs.writeFile(path.join(out, 'delivery-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const actualFiles = await listFiles(out);
  const actualBytes = (await Promise.all(actualFiles.map(async relative => (await fs.stat(path.join(out, relative))).size))).reduce((total, bytes) => total + bytes, 0);
  if (actualFiles.length > limits.entries || actualBytes > limits.bytes) {
    fail('REFERENCE_FIDELITY_BUDGET_EXCEEDED', `实际 ${actualBytes} bytes / ${actualFiles.length} 条，限制 ${limits.bytes} bytes / ${limits.entries} 条`);
  }
  return { ...receipt, budget: { bytes: actualBytes, entries: actualFiles.length, limits, status: 'WITHIN_LIMITS' }, deliveryManifest: 'delivery-manifest.json' };
}

export async function verifyReferenceFidelityDelivery(out) {
  const manifestFile = path.join(out, 'delivery-manifest.json');
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8')); }
  catch (error) { return { status: 'FAIL', stdout: '', stderr: `REFERENCE_FIDELITY_DELIVERY_MANIFEST_INVALID：${error.message}`, exitCode: 1 }; }
  const failures = [];
  if (manifest?.profile !== REFERENCE_FIDELITY_PROFILE || manifest?.platform !== 'pc') failures.push('delivery-manifest 未标记为 PC reference-fidelity');
  if (!safeRelative(manifest?.entry) || !Array.isArray(manifest?.files) || !manifest?.hashes) failures.push('delivery-manifest 缺少安全入口或文件清单');
  const names = new Set(manifest?.files || []);
  for (const relative of manifest?.files || []) {
    if (!safeRelative(relative)) { failures.push(`越界文件路径 ${relative}`); continue; }
    const file = path.join(out, relative);
    try {
      const actual = await sha256File(file);
      if (actual !== manifest.hashes[relative]) failures.push(`摘要不一致 ${relative}`);
    } catch { failures.push(`缺少文件 ${relative}`); }
  }
  for (const required of ['index.html', 'fidelity-receipt.json', manifest?.referenceFidelity?.receipt, manifest?.referenceFidelity?.pageMap, manifest?.referenceFidelity?.workbenchEntry]) if (required && !names.has(required)) failures.push(`清单未声明 ${required}`);
  if (manifest?.entry && !names.has(manifest.entry)) failures.push(`入口未声明 ${manifest.entry}`);
  try {
    const pageMapFile = manifest?.referenceFidelity?.pageMap;
    const hostEntry = manifest?.referenceFidelity?.workbenchEntry;
    const pageMap = validatePageMap(JSON.parse(await fs.readFile(path.join(out, pageMapFile), 'utf8')));
    if (pageMap.host?.file !== hostEntry || !Array.isArray(pageMap.pages) || !pageMap.pages.length) throw new Error('page-map 结构无效');
    if (pageMapSha256(pageMap) !== manifest.pageMapSha256) throw new Error('page-map 摘要与 delivery-manifest 不一致');
    const hostModel = await readModelFromEntry(out, hostEntry);
    const registered = new Map();
    if (pageMap.frame === 'workbench') {
      for (const route of hostModel?.workbench?.pages || []) {
        if (!route?.key || registered.has(route.key) || typeof route.file !== 'string' || /^(?:[a-z]+:|\/)/i.test(route.file)) throw new Error('工作台页面注册无效');
        const file = path.posix.normalize(path.posix.join(path.posix.dirname(hostEntry), route.file));
        if (!safeRelative(file) || !names.has(file)) throw new Error(`工作台注册路由不存在 ${route.file}`);
        registered.set(route.key, { ...route, deliveryFile: file });
      }
    }
    for (const page of pageMap.pages) {
      if (!page?.pageKey || !page?.title) throw new Error(`页面绑定无效 ${JSON.stringify(page)}`);
      if (pageMap.frame === 'workbench') {
        if (page.tab?.key !== page.pageKey || page.tab?.title !== page.title || (page.quickApp !== null && (typeof page.quickApp.title !== 'string' || !page.quickApp.title.trim() || page.quickApp.target !== page.pageKey))) throw new Error(`工作台页签或快捷应用绑定无效 ${JSON.stringify(page)}`);
        const route = registered.get(page.pageKey);
        if (!route || route.deliveryFile !== page.file || route.title !== page.title) throw new Error(`工作台页面未注册或路由不一致 ${page.pageKey}`);
        if (page.quickApp && !hostModel.workbench.quickApps?.some(app => (app.target || app.pageKey) === page.pageKey && app.title === page.quickApp.title)) throw new Error(`工作台服务入口未注册或标题不一致 ${page.pageKey}`);
      }
      if (!safeRelative(page.file) || !names.has(page.file)) throw new Error(`工作台页面不存在 ${page.file}`);
    }
  } catch (error) { failures.push(`page-map 校验失败：${error.message}`); }
  const actual = await listFiles(out).catch(() => []);
  const expected = [...names, 'delivery-manifest.json'].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) failures.push('交付目录与清单成员不一致');
  return {
    status: failures.length ? 'FAIL' : 'PASS',
    stdout: failures.length ? '' : `PASS：reference-fidelity 闭包、基线与交付清单通过（${manifest.files.length} 个成员）`,
    stderr: failures.join('\n'),
    exitCode: failures.length ? 1 : 0,
    checks: failures.length ? failures.map(message => `❌ ${message}`) : [`✅ ${manifest.files.length} 个闭包成员`, '✅ 正式 Demo 基线与受控注入回执'],
  };
}
