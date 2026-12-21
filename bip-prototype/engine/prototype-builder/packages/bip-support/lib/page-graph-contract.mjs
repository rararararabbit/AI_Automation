import crypto from 'node:crypto';

const SHA256 = /^[a-f0-9]{64}$/;
const PAGE_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new Error(`页面图合同：${message}`); };

function sort(value) {
  if (Array.isArray(value)) return value.map(sort);
  if (!object(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sort(value[key])]));
}

export const canonical = value => JSON.stringify(sort(value));
export const digest = value => crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : canonical(value)).digest('hex');

function validKey(value) { return typeof value === 'string' && PAGE_KEY.test(value) && !['.', '..', '__proto__', 'constructor', 'prototype'].includes(value); }
function text(value, label) { if (typeof value !== 'string' || !value.trim()) fail(`${label} 必须是非空文本`); return value; }
function sha(value, label) { if (!SHA256.test(value || '')) fail(`${label} 必须是 SHA-256 摘要`); return value; }
function deliveryFile(value, label) {
  const file = text(value, label).split('\\').join('/');
  if (file.startsWith('/') || file.split('/').includes('..')) fail(`${label} 不能越出交付根目录`);
  return file;
}

function validateTab(value, pageKey, title) {
  if (value === null) return null;
  if (!object(value) || value.key !== pageKey || value.title !== title) fail(`页面 ${pageKey} 的 tab 必须与页面 key/title 同源`);
  return { key: value.key, title: value.title };
}

function validateQuickApp(value, pageKey) {
  if (value === null) return null;
  if (!object(value) || value.target !== pageKey) fail(`页面 ${pageKey} 的 quickApp 必须指向本页`);
  return { target: value.target, title: text(value.title, `页面 ${pageKey} 的 quickApp.title`) };
}

/**
 * The page map is intentionally a plain delivery-manifest value.  It is the
 * compact, portable source shared by workbench navigation and diagram
 * bindings; its digest never includes itself.
 */
export function validatePageMap(input) {
  if (!object(input) || input.schemaVersion !== 1 || input.kind !== 'page-map') fail('需要 page-map v1');
  if (!['pc', 'mobile'].includes(input.platform)) fail('platform 必须为 pc 或 mobile');
  if (typeof input.frame !== 'string' || !input.frame) fail('frame 缺失');
  if (!validKey(input.entry)) fail('entry 无效');
  if (input.host !== null && (!object(input.host) || !validKey(input.host.pageKey) || typeof input.host.title !== 'string' || !input.host.title.trim())) fail('host 无效');
  if (!Array.isArray(input.pages)) fail('pages 必须是数组');
  const keys = new Set();
  const pages = input.pages.map((page, index) => {
    if (!object(page) || !validKey(page.pageKey) || keys.has(page.pageKey)) fail(`pages[${index}] 的 pageKey 无效或重复`);
    keys.add(page.pageKey);
    const title = text(page.title, `页面 ${page.pageKey} 的 title`);
    const file = deliveryFile(page.file, `页面 ${page.pageKey} 的 file`);
    const template = text(page.template, `页面 ${page.pageKey} 的 template`);
    return {
      pageKey: page.pageKey,
      title,
      file,
      template,
      tab: validateTab(page.tab, page.pageKey, title),
      quickApp: validateQuickApp(page.quickApp, page.pageKey),
    };
  });
  if (!keys.has(input.entry) && input.host?.pageKey !== input.entry) fail('entry 必须指向登记页面或工作台宿主');
  return {
    schemaVersion: 1,
    kind: 'page-map',
    platform: input.platform,
    frame: input.frame,
    entry: input.entry,
    host: input.host === null ? null : { pageKey: input.host.pageKey, title: input.host.title, file: deliveryFile(input.host.file, 'host.file') },
    pages,
  };
}

export function createPageMap(input) { return validatePageMap(input); }
export const pageMapSha256 = pageMap => digest(validatePageMap(pageMap));

export function createPageGraph({ planSha256, pageMapSha256: mapSha256, templateBaselineSha256, deliveryManifestSha256, pageMap }) {
  const map = validatePageMap(pageMap);
  const actualMapSha256 = pageMapSha256(map);
  if (mapSha256 !== actualMapSha256) fail('pageMapSha256 与 pageMap 实际摘要不一致');
  return {
    schemaVersion: 1,
    kind: 'business-flow-page-graph',
    platform: map.platform,
    frame: map.frame,
    planSha256: sha(planSha256, 'planSha256'),
    pageMapSha256: sha(mapSha256, 'pageMapSha256'),
    templateBaselineSha256: sha(templateBaselineSha256, 'templateBaselineSha256'),
    deliveryManifestSha256: sha(deliveryManifestSha256, 'deliveryManifestSha256'),
  };
}

export function validatePageGraph(input) {
  if (!object(input) || input.schemaVersion !== 1 || input.kind !== 'business-flow-page-graph') fail('需要 business-flow-page-graph v1');
  if (!['pc', 'mobile'].includes(input.platform) || typeof input.frame !== 'string' || !input.frame) fail('页面图 platform/frame 无效');
  return {
    schemaVersion: 1,
    kind: 'business-flow-page-graph',
    platform: input.platform,
    frame: input.frame,
    planSha256: sha(input.planSha256, 'planSha256'),
    pageMapSha256: sha(input.pageMapSha256, 'pageMapSha256'),
    templateBaselineSha256: sha(input.templateBaselineSha256, 'templateBaselineSha256'),
    deliveryManifestSha256: sha(input.deliveryManifestSha256, 'deliveryManifestSha256'),
  };
}

export function pageGraphDifferences(recorded, current) {
  const before = validatePageGraph(recorded);
  const after = validatePageGraph(current);
  const fields = ['platform', 'frame', 'planSha256', 'pageMapSha256', 'templateBaselineSha256', 'deliveryManifestSha256'];
  return fields.filter(field => before[field] !== after[field]).map(field => ({ field, expected: before[field], actual: after[field] }));
}

export function pageForKey(pageMap, pageKey) {
  const map = validatePageMap(pageMap);
  const page = map.pages.find(item => item.pageKey === pageKey);
  if (page) return page;
  if (map.host?.pageKey === pageKey) {
    return {
      pageKey: map.host.pageKey,
      title: map.host.title,
      file: map.host.file,
      template: 'workbench-host',
      tab: map.platform === 'pc' && map.frame === 'workbench' ? { key: map.host.pageKey, title: map.host.title } : null,
      quickApp: null,
      host: true,
    };
  }
  return null;
}

export function bindFlowTarget(target, pageMap) {
  const map = validatePageMap(pageMap);
  // A single production run only owns the terminal it generated.  Cross-terminal
  // handoffs remain supported by the generic diagram contract and bind when that
  // terminal's delivery is available.
  if (target?.terminal !== map.platform) return structuredClone(target);
  const page = pageForKey(map, target.pageKey);
  if (!page) fail(`流程节点 pageKey ${String(target.pageKey)} 不在当前 ${map.platform} 交付页面映射中`);
  // A registered tab can be opened on demand (including deliveryPage queries)
  // without being a homepage shortcut or an initially open tab.
  if (!page.host && map.platform === 'pc' && map.frame === 'workbench' && !page.tab) {
    fail(`工作台页面 ${page.pageKey} 缺少实际 tab 注册，不能把流程节点绑定到不存在的工作台入口`);
  }
  return {
    ...structuredClone(target),
    tab: page.tab === null ? null : structuredClone(page.tab),
    quickApp: page.quickApp === null ? null : structuredClone(page.quickApp),
  };
}

export function assertFlowTargetBinding(target, pageMap) {
  const map = validatePageMap(pageMap);
  if (target?.terminal !== map.platform) return;
  const expected = bindFlowTarget(target, map);
  if (canonical(target.tab ?? null) !== canonical(expected.tab ?? null) || canonical(target.quickApp ?? null) !== canonical(expected.quickApp ?? null)) {
    fail(`流程节点 ${target.pageKey} 的 tab/quickApp 与当前页面映射不一致`);
  }
}
