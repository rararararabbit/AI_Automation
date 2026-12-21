import fs from 'node:fs/promises';
import {at} from './paths.mjs';
import {workbenchServiceIcon} from './workbench-instance.mjs';

const frameKinds = new Set(['frame','workbench','document-frame','purchase-frame']);

export function workbenchQuickAppForPage(page) {
  const app = { title: page.serviceTitle || page.title, target: page.key };
  return { ...app, ...workbenchServiceIcon(page) };
}


export function deliveryPageModels(models) {
  return models.filter(model => !frameKinds.has(model.kind));
}

// A service is the business dataset, not each view of that dataset. Prefer an
// explicit entry, then its main list; a detail-only service keeps one browse
// entry instead of inventing an undelivered list or exposing its editor twice.
export function workbenchServiceEntries(models) {
  const groups = new Map();
  for (const page of deliveryPageModels(models)) {
    const key = page.serviceKey || page.dataset || page.key;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(page);
  }
  return [...groups].map(([key, pages]) => {
    const explicit = pages.find(page => pages.some(member => member.serviceEntryKey === page.key));
    const entry = explicit || pages.find(page => ['service', 'main-list'].includes(page.entryRole))
      || pages.find(page => ['list', 'tree-list'].includes(page.kind))
      || pages.find(page => pages.some(member => String(member.routes?.list || '').replace(/\.html$/, '') === page.key))
      || pages.find(page => !['edit', 'create'].includes(page.kind)) || pages[0];
    const title = pages.find(page => typeof page.serviceTitle === 'string' && page.serviceTitle.trim())?.serviceTitle
      || entry.title.replace(/(?:列表|详情|编辑|新增)(?:页面|页)?$/, '').trim() || entry.title;
    return { key, title, entryKey: entry.key, pageKeys: pages.map(page => page.key),
      quickApp: { ...workbenchQuickAppForPage(entry), title, serviceKey: key } };
  });
}

// This is the one registry used by the delivery manifest.  The workbench host
// itself remains the shell, while every actual generated page has the same
// key/title/file in the menu, tab, quick-app and flow-diagram contracts.
export function createDeliveryPageMap(models, { frame, entry, host = null } = {}) {
  const pages = deliveryPageModels(models);
  const home = host || (frame === 'workbench' ? models.find(model => model.key === entry && model.kind === 'workbench') || null : null);
  const quickApps = new Map((home?.workbenchHome?.quickApps || []).map(app => [app.target, app]));
  return {
    schemaVersion: 1,
    kind: 'page-map',
    platform: 'pc',
    frame,
    entry,
    host: home ? { pageKey: home.key, title: home.title, file: 'index.html' } : null,
    pages: pages.map(page => {
      const quickApp = quickApps.get(page.key);
      return {
        pageKey: page.key,
        title: page.title,
        file: `${page.key}.html`,
        template: page.templateKey || page.key,
        tab: frame === 'workbench' ? { key: page.key, title: page.title } : null,
        quickApp: quickApp ? { target: page.key, title: quickApp.title } : null,
      };
    }),
  };
}

// Template cases share example datasets, so only declared view routes identify a
// common service. Keep unrelated cases addressable even when their data matches.
export function workbenchTemplateServiceEntries(models) {
  const pages = deliveryPageModels(models), byKey = new Map(pages.map(page => [page.key, page]));
  const parent = new Map(pages.map(page => [page.key, page.key]));
  const find = key => parent.get(key) === key ? key : find(parent.get(key));
  const join = (a, b) => parent.set(find(b), find(a));
  const explicit = new Map();
  for (const page of pages) {
    if (page.serviceKey) {
      if (explicit.has(page.serviceKey)) join(explicit.get(page.serviceKey), page.key);
      else explicit.set(page.serviceKey, page.key);
    }
    for (const role of ['list', 'detail', 'edit', 'create']) {
      const route = page.routes?.[role];
      if (typeof route !== 'string') continue;
      const key = route.replace(/\.html(?:[?#].*)?$/, '');
      const target = byKey.get(key);
      if (target && page.dataset && page.dataset === target.dataset &&
          (!page.serviceKey || !target.serviceKey || page.serviceKey === target.serviceKey)) join(page.key, key);
    }
  }
  const groups = new Map();
  for (const page of pages) {
    const key = find(page.key);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(page);
  }
  return [...groups.values()].map(group => {
    const service = workbenchServiceEntries(group.map(page => ({
      ...page, serviceKey: group.find(item => item.serviceKey)?.serviceKey || 'template-service:' + group[0].key,
    })))[0];
    const entry = group.find(page => page.key === service.entryKey);
    const title = group.find(page => page.serviceTitle)?.serviceTitle || entry.title;
    return {...service, title, quickApp: {...service.quickApp, title}};
  });
}

export async function createDeliveryHost(models, entry = models[0].key) {
  const initial = models.find(model => model.key === entry) || models[0];
  if (frameKinds.has(initial.kind)) return null;
  const host = JSON.parse(await fs.readFile(at('templates/WorkbenchPreviewFrame/model.json'), 'utf8'));
  const pages = deliveryPageModels(models).filter(model => model.meta.previewAudience === initial.meta.previewAudience);
  host.key = 'DeliveryWorkbenchHost';
  host.businessHost = !!initial.businessProduction;
  host.title = '首页';
  host.dataset = initial.dataset;
  host.meta = {...initial.meta, previewFrameOwner: 'preview-host'};
  host.workbenchPreset = 'standard-home';
  host.workbenchMenuMode = 'common';
  host.workbenchRailMode = 'dynamic';
  const firstList = ['list', 'tree-list'].includes(initial.kind)
    ? initial : pages.find(page => ['list', 'tree-list'].includes(page.kind)) || initial;
  const initialPage = host.businessHost ? firstList : initial;
  host.workbenchInitialPage = initialPage.key;
  host.workbenchOpenPages = [initialPage.key];
  host.workbenchLazyOpenPages = true;
  host.workbenchServices = host.businessHost ? workbenchServiceEntries(pages) : workbenchTemplateServiceEntries(pages);
  // Registration contains every page. Only service entries become common/home
  // shortcuts; detail and editor routes remain independently addressable.
  host.navigation = host.businessHost ? pages : pages.map(page => {
    const service = host.workbenchServices.find(item => item.pageKeys.includes(page.key));
    return service ? {...page, serviceKey: service.key, serviceTitle: service.title, serviceEntryKey: service.entryKey} : page;
  });
  host.workbenchHome = {homeKey: host.key, homeTitle: '首页', quickApps: host.workbenchServices.map(service => service.quickApp)};
  return host;
}
