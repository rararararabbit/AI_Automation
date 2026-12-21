import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { INTERACTION_PROBE } from './contract.mjs';

// Smoke assertions (D8): boot, console/exception hygiene, offline resources, horizontal
// overflow and control integrity. D10 governs how each is measured: wait for the value we
// expect instead of a fixed delay, locate rows by record id, and treat a control that never
// rendered as a delivery defect rather than a script defect.
export const BOOT_TIMEOUT = 12000;
// Boot markers are set during parsing, so surveying the instant they appear misses anything a
// page defers by a tick: a late uncaught error, a row painted after a microtask flush. This is a
// settle window, not a polling interval — waiting for an expected value is still BOOT_TIMEOUT's job.
export const SETTLE_MS = 150;

// Runs inside the document under test and returns raw observations only; every judgement is
// made in node so the same capture can feed the report and a future parity layer.
export const surveyInPage = (dashboardControls = {}) => {
  const rect = el => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
  };
  const styleOf = el => getComputedStyle(el);
  const pathOf = el => {
    if (!el || el.nodeType !== 1) return String(el);
    if (el.id) return '#' + el.id;
    const parts = [];
    for (let node = el; node && node.nodeType === 1 && parts.length < 4; node = node.parentElement) {
      const key = node.dataset.action || node.dataset.rowAction || node.dataset.ui || node.dataset.pane || node.dataset.slotFrame;
      const cls = typeof node.className === 'string' && node.className.trim() ? '.' + node.className.trim().split(/\s+/)[0] : '';
      parts.unshift(node.tagName.toLowerCase() + (key ? `[d="${String(key).slice(0, 24)}"]` : '') + cls);
    }
    return parts.join('>');
  };
  const inFlow = el => {
    if (el.hidden || el.closest('[hidden]')) return false;
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      const cs = styleOf(node);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const clipper = el => {
    const r = el.getBoundingClientRect();
    const tol = 1.5;
    for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      const cs = styleOf(node);
      const canScrollY = /auto|scroll/.test(cs.overflowY) && node.scrollHeight > node.clientHeight + 1;
      const canScrollX = /auto|scroll/.test(cs.overflowX) && node.scrollWidth > node.clientWidth + 1;
      if (!/(hidden|clip|auto|scroll)/.test(cs.overflowX + ' ' + cs.overflowY)) continue;
      const a = node.getBoundingClientRect();
      const cut = {
        top: Math.round(a.top - r.top), right: Math.round(r.right - a.right),
        bottom: Math.round(r.bottom - a.bottom), left: Math.round(a.left - r.left),
      };
      const vertical = cut.top > tol || cut.bottom > tol, horizontal = cut.right > tol || cut.left > tol;
      // Content hanging below a fixed-height window is reachable when something between the
      // element and that window scrolls — a mobile list clips with overflow:hidden and the
      // inner list body owns the scroll.
      if (canScrollY && vertical && !horizontal) return null;
      if (canScrollX && horizontal && !vertical) return null;
      if (!/(hidden|clip)/.test(cs.overflowX + ' ' + cs.overflowY)) continue;
      if (vertical || horizontal) {
        return { overflow: cs.overflowX + '/' + cs.overflowY, box: rect(node), cut, path: pathOf(node) };
      }
    }
    return null;
  };

  const startup = [...document.querySelectorAll('[data-startup]')].map(el => ({ box: rect(el), display: styleOf(el).display, hidden: el.hidden }));
  const dashboardNames = new Map();
  for (const probe of Object.values(dashboardControls || {})) {
    for (const el of document.querySelectorAll(probe.selector)) {
      if (!el.disabled && inFlow(el)) dashboardNames.set(el, probe);
    }
  }
  const controlElements = [...new Set([...document.querySelectorAll('[data-action],[data-row-action]'), ...dashboardNames.keys()])];
  const controls = controlElements.map(el => {
    const shown = inFlow(el);
    const box = rect(el);
    const model=window.DeliveryUI?.model,treeKey=el.dataset.treeActionKey;
    const treeAction=Boolean(model?.businessProduction&&model.kind==='tree-list'&&model.businessTree?.maintenance&&treeKey&&
      el.closest('[data-ui="source-tree"],[data-ui="api-toolbar"]')&&['tree-node-action','tree-toolbar-action'].includes(el.dataset.action)&&
      model.requiredActions?.includes(treeKey)&&model.businessTree.actions?.some(action=>action.key===treeKey));
    const out = {
      name: treeAction?'tree-action-'+treeKey:dashboardNames.get(el)?.name || el.dataset.action || el.dataset.rowAction,
      attr: treeAction?'observed-tree-action':dashboardNames.has(el) ? 'observed-dashboard-control' : el.dataset.action !== undefined ? 'data-action' : 'data-row-action',
      ...(treeAction?{sourceAction:el.dataset.action,treeActionKey:treeKey,treeNodeId:el.dataset.treeNodeId||null,recordId:el.dataset.recordId||null}:{}),
      ...(dashboardNames.has(el) ? {probeSelector:dashboardNames.get(el).selector,sourceAction:el.dataset.action || null} : {}),
      path: pathOf(el),
      tag: el.tagName,
      label: (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30),
      shown, box,
    };
    if (el.dataset.id) out.recordId = el.dataset.id;
    if (el.disabled) out.disabled = true;
    if (!shown || box.width === 0) return out;
    const clip = clipper(el);
    if (clip) out.clippedBy = clip;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    if (cx < 0 || cy < 0 || cx >= innerWidth || cy >= innerHeight) out.offscreen = true;
    else {
      const hit = document.elementFromPoint(cx, cy);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
        out.occludedBy = { path: pathOf(hit), tag: hit.tagName, label: (hit.dataset.ui || hit.className || '').toString().slice(0, 40) };
      }
    }
    return out;
  });

  const root = document.documentElement;
  const wide = [...document.querySelectorAll('body *')]
    .filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > innerWidth + 1 && r.height > 0 && styleOf(el).position !== 'fixed';
    })
    .slice(0, 6)
    .map(el => ({ path: pathOf(el), width: Math.round(el.getBoundingClientRect().width) }));

  const classSet = new Set();
  for (const el of document.querySelectorAll('*')) for (const name of el.classList || []) classSet.add(name);
  const classes = [...classSet].filter(name => /^(bip|yd|mt|tw)-/.test(name)).sort();
  // Runtime components can mount real STYLE sheets. Read parsed selector rules rather
  // than exempting a component name or treating CSS-looking strings as a definition.
  const inlineStyleSheets = [...document.styleSheets].filter(sheet => sheet.ownerNode?.tagName === 'STYLE').map(sheet => {
    const evidence = {ownerId:sheet.ownerNode.id || null,disabled:sheet.disabled,readable:false,ruleCount:0,definedClasses:[]};
    const defined = new Set();
    const visit = rules => {
      for (const rule of rules) {
        if (rule.selectorText) {
          evidence.ruleCount += 1;
          for (const match of rule.selectorText.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
            if (classSet.has(match[1])) defined.add(match[1]);
          }
        }
        if (rule.cssRules) visit(rule.cssRules);
      }
    };
    try {
      if (!sheet.disabled) visit(sheet.cssRules);
      evidence.readable = true;
      evidence.definedClasses = [...defined].sort();
    } catch (error) { evidence.error = String(error.message || error); }
    return evidence;
  });

  return {
    identity: document.body.dataset.pageKey || document.body.dataset.mobileKey || null,
    host: document.body.dataset.composition || null,
    title: document.title,
    ready: document.body.dataset.ready === 'true',
    compositionReady: document.body.dataset.compositionReady === 'true',
    startup,
    scroll: { width: root.scrollWidth, client: root.clientWidth, inner: innerWidth },
    body: rect(document.body),
    wide,
    controls,
    rows: [...document.querySelectorAll('tbody tr[data-row]')].map(tr => tr.dataset.row),
    listRecordState: (() => {
      const UI = window.DeliveryUI, root = document.querySelector('#main-table[data-ui="datatable"][data-source="records"]');
      const table = root?.querySelector('[data-table-scroll] table'), empty = root?.querySelector('.bip-table-empty');
      if (!UI?.model) return null;
      const toolbarActions = UI.model.toolbar?.actions;
      return {
        dataset: UI.model.dataset ?? null,
        count: Array.isArray(UI.records) ? UI.records.length : null,
        rowActions: Array.isArray(UI.model.tables?.['main-table']?.rowActions) ? UI.model.tables['main-table'].rowActions.map(action => action?.key) : null,
        toolbarActions: toolbarActions === undefined ? [] : Array.isArray(toolbarActions) && toolbarActions.every(action => typeof action === 'string') ? [...toolbarActions] : null,
        tableRendered: Boolean(table && inFlow(table)),
        emptyStateVisible: Boolean(empty && inFlow(empty)),
      };
    })(),
    panes: [...document.querySelectorAll('[data-pane]')].map(p => ({ id: p.dataset.pane, collapsed: p.dataset.collapsed === 'true' })),
    slots: [...document.querySelectorAll('[data-slot-frame]')].map(f => f.dataset.slotFrame),
    shellStage: (document.querySelector('[data-shell-stage]') || {}).src || null,
    shellTabs: [...document.querySelectorAll('.mt-tab-bar-item[data-tab-page]')].map(t => ({ tab: t.dataset.tab, page: t.dataset.tabPage })),
    workbench: {
      present: Boolean(document.querySelector('[data-ui="source-workbench"]')),
      active: document.body.dataset.activePage || null,
      tabs: [...document.querySelectorAll('[data-wb-tabs] [data-key]')].map(tab => ({ key: tab.dataset.key, title: (tab.textContent || '').trim() })),
      quickApps: [...document.querySelectorAll('[data-wb-quick-grid] [data-key]')].map(app => ({ key: app.dataset.key, title: (app.textContent || '').trim() })),
      frames: [...document.querySelectorAll('[data-wb-content] iframe')].map(frame => ({ title: frame.title || null, src: frame.getAttribute('src') || null })),
    },
    textLength: (document.body.innerText || '').replace(/\s+/g, ' ').trim().length,
    mobileReadonlyDocument: (() => {
      const node=document.querySelector('body[data-mobile-page^="mobile-detail-"][data-mobile-page$="-browse"] [data-browse-number]');
      return !!node && !!node.textContent.trim() && inFlow(node);
    })(),
    mobileSearchControl: (() => { const node=document.querySelector('body[data-mobile-page="mobile-list-card"] input[type="search"]'); return !!node && !node.disabled && inFlow(node); })(),
    rowMoreIsDropdownMarker: (() => { const nodes=[...document.querySelectorAll('.bip-row-more')]; return nodes.length>0 && nodes.every(node=>node.classList.contains('bip-dropdown')); })(),
    // file: linked sheets may deny CSSOM access. This one runtime marker is
    // styled by its real ancestor selector; require the actual button geometry,
    // appearance and ancestry rather than exempting a name or an entire prefix.
    temporalSuffixCoverage: (() => {
      const nodes=[...document.querySelectorAll('.bip-temporal-suffix')];
      const observations=nodes.map(node=>{
        const style=getComputedStyle(node),selector='.bip-temporal-control button';
        return {selector,matches:node.matches(selector+'[data-action="document-temporal-open"]')&&node.closest('[data-ui="document-temporal"]')===node.parentElement,
          display:style.display,width:style.width,height:style.height,border:style.borderWidth,padding:style.padding,
          background:style.backgroundColor,alignItems:style.alignItems,justifyContent:style.justifyContent};
      });
      return {observations,covered:observations.length>0&&observations.every(value=>value.matches&&['flex','inline-flex'].includes(value.display)
        &&value.width==='16px'&&value.height==='20px'&&value.border==='0px'&&value.padding==='0px'
        &&value.background==='rgba(0, 0, 0, 0)'&&value.alignItems==='center'&&value.justifyContent==='center')};
    })(),
    classes,
    inlineStyleSheets,
  };
};

// The reference lists reveal row operations only while the row is hovered, so a control that
// is absent at rest is only a defect after a real pointer has entered the row's own cell —
// the overlay is mounted on `mouseover` of a `td` inside `tr[data-row]`, not of the row.
// 产品列标识只允许出现在 contract 的 PROBE 表里（pilot-interaction-probe 扫描整个家族库）。
export const FIRST_ROW_CELL = INTERACTION_PROBE.firstRowCell;

// Narrow mode keeps one Pane active and drops the others out of layout while their iframe
// still reports a viewport width, so `innerWidth` alone cannot tell "hidden" from "rendered".
export const notLaidOut = observation => !observation
  || observation.scroll.inner === 0
  || observation.body.width === 0
  || observation.body.height === 0;

// ── 请求来源归属（rev4-A）────────────────────────────────────────────────
// 旧形状把「当前被验收的那一页」当成 context 级请求的来源：同一个 context 里任何文档
// （app 壳自己开的页、页面 window.open 出来的新页、iframe 之外的兄弟页）发一条外域请求，
// 都会在每一页的账本里落下「这页引用了外域」，而被戳中的页可能一个字都没发过。
// 现在按请求自己的 frame／page 归属；归属拿不到（request.frame() 无值或抛错、frame.page() 无值或抛错、
// worker／service worker、目标已从文档 detach）就是「来源未明」——保留这条账、写明为什么未明，
// 并按不可验证继续拒绝。任何一条都不许 return 丢掉：漏账比误账更难查。
// 分类判据（什么算外域、什么算本地失败）保持原样，这里只补「谁发的」与「记在谁的判定里」。
const safeRead = attempt => {
  try {
    return { value: attempt(), error: null };
  } catch (error) {
    return { value: null, error: String((error && error.message) || error).split('\n')[0] };
  }
};

const localUrl = url => !/^[a-z]+:\/\//i.test(url) || /^file:/i.test(url) || /^(about|data|blob):/i.test(url);

// 一条请求能安全进 JSON 的来源描述：Playwright 对象绝不进证据正文；frame／page 对象只随返回值的
// 另一条通道交给调用方做侧写（非枚举属性），JSON.stringify 看不见它们。
const describeRequest = request => {
  const url = safeRead(() => request.url());
  const kind = safeRead(() => request.resourceType());
  const record = {
    url: url.error ? `(request.url() 抛错：${url.error})` : String(url.value),
    kind: kind.error ? `(resourceType() 抛错：${kind.error})` : String(kind.value),
    urlResolved: !url.error,
    originPage: null,
    originFrame: null,
    originResolved: false,
    whyUnresolved: null,
  };
  const out = (frame, page, why) => ({ record, frame, page, why });
  if (url.error) return out(null, null, `request.url() 抛错：${url.error}`);
  const frameProbe = safeRead(() => request.frame());
  if (frameProbe.error) return out(null, null, `request.frame() 抛错：${frameProbe.error}`);
  if (!frameProbe.value) return out(null, null, 'request.frame() 没有值（worker／service worker，或请求已从文档 detach）');
  const frameUrl = safeRead(() => frameProbe.value.url());
  if (frameUrl.error) return out(frameProbe.value, null, `frame.url() 抛错：${frameUrl.error}`);
  record.originFrame = String(frameUrl.value);
  const pageProbe = safeRead(() => frameProbe.value.page());
  if (pageProbe.error) return out(frameProbe.value, null, `frame.page() 抛错：${pageProbe.error}`);
  if (!pageProbe.value) return out(frameProbe.value, null, 'frame.page() 没有值（该 frame 无归属页，或宿主页已关闭）');
  const pageUrl = safeRead(() => pageProbe.value.url());
  if (pageUrl.error) return out(frameProbe.value, pageProbe.value, `page.url() 抛错：${pageUrl.error}`);
  record.originPage = String(pageUrl.value);
  record.originResolved = true;
  return out(frameProbe.value, pageProbe.value, null);
};

// 本层自己动过哪些会取消在途导航的动作（换 Pane、切记录、跑序列、关页）。豁免"这次 abort 是我们造成的"
// 必须有这里记录在册的一条对上号——四条字段（原因／类型／归属／文件存在）只描述现象，页面自己取消也长这样。
export function noteHarnessAction(context, { kind, page = null, frames = [] } = {}) {
  const state = stateFor(context);
  const action = { kind: String(kind ?? 'unspecified'), atMs: Date.now(), page, frames: frames.filter(Boolean) };
  state.actions.push(action);
  if (state.actions.length > 200) state.actions.shift();
  return action;
}

// 每个 context 只挂一个路由监听器：per-page 各挂一个会让同一条请求在每页账本里都落一份，
// 也就永远分不清「这页发的」与「隔壁页发的」。归属只算一次，再决定记在谁的判定里。
const contextStates = new WeakMap();

const stateFor = context => {
  const existing = contextStates.get(context);
  if (existing) return existing;
  const state = { pages: new Map(), ledger: [], actions: [], nextId: 0 };
  contextStates.set(context, state);
  const route = (event, request) => {
    const isFailure = event === 'requestfailed';
    const { record, page, frame, why } = describeRequest(request);
    const urlResolved = record.urlResolved;
    const isLocal = urlResolved && localUrl(record.url);
    const isLocalFile = urlResolved && /^file:/i.test(record.url);
    // 读不到 URL 的那条不猜本地，按「来源未明」继续记账。
    const keep = isFailure ? (!urlResolved || isLocalFile) : (!urlResolved || !isLocal);
    if (!keep) return;
    if (isFailure) {
      const failure = safeRead(() => String((request.failure() || {}).errorText || ''));
      record.failure = failure.error ? `(failure() 抛错：${failure.error})` : String(failure.value);
    }
    const bucket = isFailure ? 'failedRequests' : 'externalRequests';
    const live = [...state.pages.values()].filter(entry => !entry.closed);
    const owner = page ? state.pages.get(page) : null;
    record.event = event;
    record.whyUnresolved = why;
    record.recordedAtMs = Date.now();
    // frame／page 对象只作侧写用（非枚举，不进 JSON）：证明"这次取消是谁动的"要认对象身份，
    // 认 URL 字符串会被换文档前后的两次不同 URL 错开。
    const tag = entry => Object.defineProperty(entry, '_provenance', { value: { frame, page }, enumerable: false });
    const counted = [];
    if (owner && !owner.closed) {
      // 归属明确且是被验收页本身（含它的 iframe）⇒ 只记进它自己的判定桶。
      owner.sink[bucket].push(tag({ ...record, attribution: 'same-page' }));
      counted.push(owner);
      for (const other of live) {
        if (other === owner) continue;
        other.sink.foreignRequests.push(tag({ ...record, attribution: 'other-page', countedIn: owner.watchId }));
      }
    } else {
      const attribution = !record.originResolved ? 'unknown-origin' : owner ? 'origin-page-closed' : 'unwatched-origin';
      record.attribution = attribution;
      // 来源未明／不属于任何被验收页／宿主页已关闭 ⇒ 不可验证，按拒绝处理：
      // 记进当下每一张还在验收的页的判定桶（同一条请求在每页各留一份，是「每页都拒」而非「重复计数」）。
      // 此刻一张活页都没有时，这条只进 context 台账，由披露面露面——不丢，也不伪造某页的结论。
      for (const entry of live) entry.sink[bucket].push(tag({ ...record, attribution }));
      counted.push(...live);
    }
    state.ledger.push(tag({ ...record, attribution: record.attribution ?? 'same-page', countedOn: counted.map(entry => entry.watchId) }));
  };
  context.on('request', request => route('request', request));
  context.on('requestfailed', request => route('requestfailed', request));
  return state;
};

export function watchPage(context, page, sink) {
  const state = stateFor(context);
  if (!Array.isArray(sink.foreignRequests)) sink.foreignRequests = [];
  const entry = {
    watchId: `watch-${(state.nextId += 1)}`,
    page,
    sink,
    closed: false,
  };
  state.pages.set(page, entry);
  page.on('console', message => {
    if (message.type() === 'error') sink.consoleErrors.push({ page: page.url(), text: message.text(), location: message.location() });
  });
  page.on('pageerror', error => {
    sink.consoleErrors.push({ page: page.url(), text: String((error && error.message) || error), kind: 'uncaught-exception' });
  });
  // 关闭不是撤销：这条页的账本保留，之后的请求按 origin-page-closed 继续被当下活页拒掉，
  // 不会因为「句柄没了」就没人记账。
  page.on('close', () => { entry.closed = true; });
  return entry.watchId;
}

// 判定与页面关闭之间还有一段窗（截图那一步）：这期间到达的请求会落进已经交出去的账本，
// 判定行看不见它。这里把"判定时的条数"留在快照里，关闭后按条数差取回迟到的一条，
// 由调用方把它接进那一行——漏账比误账更难查，所以这条差值不许沉默。
export const requestLedgerSnapshot = sink => ({ external: sink.externalRequests.length, failed: sink.failedRequests.length });
export const lateRequestsAfter = (sink, snapshot) => ({
  external: sink.externalRequests.slice(snapshot.external),
  failed: sink.failedRequests.slice(snapshot.failed),
});

// 迟到账怎么处理，按每条自己能拿出的理由分档，写在这里是为了让"哪种豁免、哪种照旧拒"有会红的用例可钉：
//   · 迟到外域请求：照旧改判为拒（交付页引用远端主机与到达时刻无关，也不可能是本验收层自己的动作造成的）。
//   · 迟到本地失败：要过两层才算"被我们自己取消的在途导航"——
//       现象四条：① 失败原因逐字是 net::ERR_ABORTED；② 请求类型是 document（换 Pane 文档／关页取消的就是这种在途导航）；
//                 ③ 归属就是被验收页本身（same-page，不是别页或未明）；④ 目标文件在盘上真的存在（不存在就是缺件，是真失败）。
//       因果一条：⑤ 到达时刻之前记录在册（noteHarnessAction）、且动过这条请求所在 frame／页对象的本层动作。
//     现象四条只描述"像不像被取消的导航"，页面自己取消也长这样；④ 是现场不是因果，所以⑤ 对不上就不豁免。
//     其余一律进判定：有具体失败原因的是真失败；原因取不到、探测超预算或因果对不上号的记 not-verifiable——
//     既不豁免，也不假装已证是产品缺陷，按不可验证继续拒。判定窗口内（快照之前）到达的失败照旧全部由 offline-resources 拒。
const ABORT_REASON = 'net::ERR_ABORTED';
const EXISTENCE_PROBE_BUDGET_MS = 200;

// file: 目标的存在性核对：去掉 query／hash、按 fileURLToPath 解析；非 file:、解析不了或探测抛错都算探不到。
const localTargetProbe = url => {
  const text = String(url ?? '');
  if (!/^file:/i.test(text)) return { probe: 'not-a-file-url', exists: null, file: null };
  const stripped = text.split('?')[0].split('#')[0];
  let file = null;
  try {
    file = fileURLToPath(stripped.endsWith('/') ? stripped : `${stripped}`);
  } catch (error) {
    return { probe: 'url-unparsable', exists: null, file: null, error: String((error && error.message) || error).split('\n')[0] };
  }
  try {
    return { probe: 'stat', exists: fs.existsSync(file) && fs.statSync(file).isFile(), file, sizeBytes: fs.existsSync(file) ? fs.statSync(file).size : null };
  } catch (error) {
    return { probe: 'stat-threw', exists: null, file, error: String((error && error.message) || error).split('\n')[0] };
  }
};

// 到达时刻之前、动过这条请求所在 frame／页的本层动作；对不上就返回 null。
// 现象四条只描述"像不像被取消的在途导航"——页面自己取消也长这样。要豁免必须再对上这条因果。
export function findCancellationAction(state, entry) {
  const side = entry?._provenance ?? null;
  const arrivedAt = Number(entry?.recordedAtMs ?? NaN);
  if (!state || !side || !Number.isFinite(arrivedAt)) return null;
  const hits = (state.actions ?? []).filter(action => {
    if (Number(action.atMs) > arrivedAt) return false;
    const frameHit = Boolean(side.frame) && (action.frames ?? []).some(frame => frame === side.frame);
    const pageHit = Boolean(side.page) && action.page === side.page;
    return frameHit || pageHit;
  });
  if (!hits.length) return null;
  const last = hits[hits.length - 1];
  const matchedFrame = Boolean(side.frame && (last.frames ?? []).some(frame => frame === side.frame));
  return {
    kind: last.kind,
    actionAtMs: Number(last.atMs),
    deltaMs: arrivedAt - Number(last.atMs),
    matchedFrame,
    matchedPage: Boolean(side.page) && last.page === side.page,
  };
}

export function classifyLateLocalFailure(entry, state = null) {
  const reason = String(entry?.failure ?? '').trim();
  const kind = String(entry?.kind ?? '');
  const attribution = String(entry?.attribution ?? '');
  const started = Date.now();
  const target = localTargetProbe(entry?.url);
  const probeMs = Date.now() - started;
  const base = {
    ...entry,
    lateFailureReason: reason === '' ? null : reason,
    provenance: { kind, attribution, probe: target.probe, targetFile: target.file, targetExists: target.exists, probeMs, probeBudgetMs: EXISTENCE_PROBE_BUDGET_MS },
  };
  if (reason === '') {
    return { ...base, disposition: 'not-verifiable', why: '失败原因取不到：既没依据说它是真缺件，也没依据说它只是被取消的在途导航——按不可验证继续拒' };
  }
  if (reason !== ABORT_REASON) {
    return { ...base, disposition: 'genuine-failure', why: `失败原因不是 net::ERR_ABORTED（实得 ${JSON.stringify(reason)}），没有依据当作被自己取消的在途导航` };
  }
  if (kind !== 'document') {
    return { ...base, disposition: 'genuine-failure', why: `是 ERR_ABORTED 但请求类型是 ${JSON.stringify(kind)}，不是换文档／收尾会取消的那种在途导航` };
  }
  if (attribution !== 'same-page') {
    return { ...base, disposition: 'genuine-failure', why: `是 document 的 ERR_ABORTED，但归属是 ${JSON.stringify(attribution)}（不是被验收页本身），不能算本层对这页的收尾取消` };
  }
  if (target.probe !== 'stat') {
    return { ...base, disposition: 'not-verifiable', why: `目标存在性探不到（${target.probe}${target.error ? `：${target.error}` : ''}），既不能算真缺件也不能算被取消的在途导航——按不可验证继续拒` };
  }
  if (target.exists !== true) {
    return { ...base, disposition: 'genuine-failure', why: '是本页在途文档的 ERR_ABORTED，但目标文件在盘上不存在——那是真缺件，不是取消' };
  }
  if (probeMs > EXISTENCE_PROBE_BUDGET_MS) {
    return { ...base, disposition: 'not-verifiable', why: `存在性探测超出 ${EXISTENCE_PROBE_BUDGET_MS}ms 预算（实得 ${probeMs}ms）：证据不足以豁免，按不可验证继续拒` };
  }
  // 现象四条到此都成立，仍只说明“像被取消的在途导航”——页面自己取消也长这样。
  // 豁免还要再对上本层记录在册的一次动作（按 frame／页对象身份＋到达时刻）；对不上就留在不可验证，
  // 因为“目标文件存在”只描述现场，不是因果证据。
  const action = findCancellationAction(state, entry);
  if (!action) {
    return {
      ...base,
      provenance: { ...base.provenance, harnessAction: null, actionLedgerSize: (state?.actions ?? []).length },
      disposition: 'not-verifiable',
      why: '现象四条齐全（abort／document／same-page／文件在盘上存在），但到达时刻之前没有记录在册的本层动作动过这个 frame／页——页面自己取消也长这样；文件存在不能当因果证据，继续进判定',
    };
  }
  return {
    ...base,
    provenance: { ...base.provenance, harnessAction: action, actionLedgerSize: (state?.actions ?? []).length },
    disposition: 'proven-teardown-cancellation',
    why: `现象四条齐全，且到达前 ${action.deltaMs}ms 本层记过一次 kind=${action.kind} 的动作，对上的对象是${action.matchedFrame ? '这条请求所在的 frame' : '这条请求所在的页'}—这才叫“被我们自己取消的在途导航”`,
  };
}

export function lateRequestDecision(late, context = null) {
  const state = context ? contextStates.get(context) : null;
  const external = late?.external ?? [];
  const failed = (late?.failed ?? []).map(entry => classifyLateLocalFailure(entry, state));
  const excused = failed.filter(entry => entry.disposition === 'proven-teardown-cancellation');
  const refusedLate = failed.filter(entry => entry.disposition !== 'proven-teardown-cancellation');
  const notVerifiable = failed.filter(entry => entry.disposition === 'not-verifiable');
  const flipsVerdict = external.length > 0 || refusedLate.length > 0;
  return {
    recorded: external.length > 0 || failed.length > 0,
    flipsVerdict,
    lateExternalCount: external.length,
    lateLocalRefusedCount: refusedLate.length,
    lateLocalExcusedCount: excused.length,
    lateLocalNotVerifiableCount: notVerifiable.length,
    external,
    failed,
    // 豁免只给"能逐条证明是自己取消的在途导航"那部分；其余照常进判定，所以重算账本要显式带着这个集合，
    // 而不是把整段迟到账一次算进去或一次抹掉。
    failedForVerdict: refusedLate,
    note: flipsVerdict
      ? `改判依据：外域 ${external.length} 条＋真/不可验证的迟到本地失败 ${refusedLate.length} 条（其中 not-verifiable ${notVerifiable.length} 条按不可验证继续拒）；只有"现象四条＋到达前在册的本层动作"都对上号的收尾取消被豁免`
      : '迟到本地失败逐条核过原因、归属与本层记录在册的取消动作，五样同时成立才豁免改判（见每条 provenance.harnessAction）；判定窗口内的失败照旧由 offline-resources 拒，豁免不扩到那一头',
  };
}

// 报告披露：这一页验收期间，本 context 里归到别页的、来源未明而被强制拒的、以及当下没有活页可记的。
// 纯附加，不改变任何判定——「没算进这页」必须长得像「归属别人／未明」，而不是长得像「没发生」。
export function sourceAttributionDisclosure(context, sink) {
  const state = contextStates.get(context);
  const disclosure = {};
  const foreign = sink.foreignRequests ?? [];
  if (foreign.length) disclosure.otherPageRequests = { count: foreign.length, sample: foreign.slice(0, 4) };
  const refusedElsewhere = (sink.externalRequests ?? []).filter(row => row.attribution && row.attribution !== 'same-page')
    .concat((sink.failedRequests ?? []).filter(row => row.attribution && row.attribution !== 'same-page'));
  if (refusedElsewhere.length) {
    disclosure.refusedForUnattributableOrigin = {
      count: refusedElsewhere.length,
      sample: refusedElsewhere.slice(0, 4),
      note: '这些请求的来源不是本页（或来源压根取不到），仍按不可验证继续拒；记在这里是为了让「拒的原因」点名得出是谁的来源',
    };
  }
  const residual = state ? state.ledger.filter(row => row.countedOn.length === 0) : [];
  if (residual.length) {
    disclosure.contextResidualRequests = {
      count: residual.length,
      sample: residual.slice(0, 4),
      note: '本 context 台账里没有任何被验收页可归属的记录（发出时一张活页都没有）：保留、不丢，也不折进某一页的结论',
    };
  }
  return disclosure;
}
