// Everything the acceptance run needs to know about a delivery comes from the artefacts the generator
// produced (D3), so a new template does not require a new assertion. Two things are deliberately
// centralised here instead: the viewport matrix, and INTERACTION_PROBE below — the names of the product's
// own controls and dialogs. Saying "no selector is hardcoded anywhere" was never true (ACTION_ALIASES below
// already names 产品控件), and an untruth is worse than a documented table. The rule the sequences must keep
// is: read the names from this table, never inline them, so a Pack that does not publish these controls
// produces a named NOT_COVERED instead of a fabricated PASS.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {validateBusinessDialogSpecs} from '../lib/business-dialogs.mjs';
import {validateInlineAlerts} from '../lib/inline-alerts.mjs';

export const VIEWPORTS = {
  pc: {
    smoke: [{ width: 1280, height: 800, deviceScaleFactor: 1, label: 'pc-1280x800' }],
    full: [
      { width: 1440, height: 900, deviceScaleFactor: 1, label: 'pc-1440x900' },
      { width: 960, height: 800, deviceScaleFactor: 1, label: 'pc-960' },
      { width: 720, height: 900, deviceScaleFactor: 1, label: 'pc-720' },
    ],
  },
  mobile: {
    smoke: [{ width: 390, height: 844, deviceScaleFactor: 2, label: 'mobile-390x844@2' }],
    full: [
      { width: 375, height: 812, deviceScaleFactor: 2, label: 'mobile-375x812@2' },
      { width: 430, height: 932, deviceScaleFactor: 2, label: 'mobile-430x932@2' },
    ],
  },
};
export const MATRIX_VERSION = 'v1';

// Tinper controls do not share the list template's data-action names. Keep their exact,
// visible surfaces separate; a generic dashboard-tool button proves neither action.
export const DASHBOARD_CONTROLS = {
  search: {name:'dashboard-search',selector:'[data-ui="dashboard"] [data-dashboard-query-mount] button.wui-button-dark'},
  refresh: {name:'dashboard-refresh',selector:'[data-ui="dashboard"] button[data-db-refresh]'},
};

// Verb → control names observed in the rendered DOM. A verb with no entry is reported as
// NOT_COVERED instead of being skipped, so "the harness did not look" stays visible.
export const TREE_NODE_ACTIONS=Object.freeze(['create-sibling','create-child','edit','copy','delete','toggle-status','view-log']);
export const ACTION_ALIASES = {
  'create-sibling':['tree-action-create-sibling'],
  'create-child':['tree-action-create-child'],
  'toggle-status':['tree-action-toggle-status'],
  'view-log':['tree-action-view-log'],
  'switch-tab': ['switch-tab', 'wb-tab'],
  navigate: ['navigate'],
  search: ['source-query', 'search', 'workbench-search', DASHBOARD_CONTROLS.search.name],
  'advanced-search': ['advanced-search'],
  reset: ['source-reset'],
  clear: ['source-clear'],
  create: ['record-create', 'create', 'source-create'],
  browse: ['record-open', 'record-browse', 'detail'],
  edit: ['record-edit', 'source-edit', 'edit', 'tree-action-edit'],
  copy: ['record-copy', 'copy', 'tree-action-copy'],
  delete: ['record-delete', 'source-row-delete', 'delete', 'tree-action-delete'],
  save: ['record-save', 'save'],
  cancel: ['record-cancel', 'record-back', 'cancel'],
  return: ['record-back', 'browse-back', 'return', 'back'],
  refresh: ['refresh', DASHBOARD_CONTROLS.refresh.name],
  export: ['export'],
  import: ['import'],
  'column-settings': ['source-columns'],
  'scheme-save': ['scheme-save'],
  'switch-view': ['switch'],
};
const VERB_BY_CONTROL = Object.fromEntries(Object.entries(ACTION_ALIASES).flatMap(([verb, names]) => names.map(name => [name, verb])));

// 交互序列要点的控件名。它们属于产品词汇，所以只有两个来源：这张表，和被测页面自己声明的
// data-action／data-column-key。表里没有的名字，序列就不许假设它存在（评审实测过：把选择器散在
// 断言里，等于让别的技术栈也能被"顺手"判成通过）。
export const INTERACTION_PROBE = {
  treeRoot:'[data-ui="source-tree"]',
  treeCollapse:'[data-action="source-tree-collapse"]:visible',
  treeNode:key=>'[data-ui="source-tree"] [data-action="source-tree-select"][data-key='+JSON.stringify(String(key))+']',
  treeToggle:key=>'[data-ui="source-tree"] [data-action="source-tree-toggle"][data-key='+JSON.stringify(String(key))+']',
  treeNodeAction:(key,action)=>'[data-ui="source-tree"] [data-action="tree-node-action"][data-tree-node-id='+JSON.stringify(String(key))+'][data-tree-action-key='+JSON.stringify(action)+']',
  treeToolbarAction:action=>'[data-ui="api-toolbar"] [data-tree-action-key='+JSON.stringify(action)+']',
  treeDropdown:'xpath=ancestor::*[@data-ui="dropdown"][1]',
  treeMenuTrigger:'[data-action="dropdown"]',
  treeLog:'dialog.bip-tree-node-log[open]',
  treeLogRows:'[data-log-rows] tr',
  treeLogPath:'[data-log-path]',
  treeLogEmpty:'[data-log-empty]',
  treeLogTotal:'[data-log-total]',
  treeLogPage:'[data-log-page]',
  treeLogNext:'[data-log-next]',
  treeLogClose:'[data-log-close]',

  inlineAlerts:'[data-inline-alerts]',
  inlineAlertPageFooter:'.bip-pagination',
  inlineAlert:'[data-inline-alert="$KEY"]',
  inlineAlertText:'.bip-inline-alert-message',
  inlineAlertIcon:'.bip-inline-alert-icon',
  inlineAlertClose:'[data-action="inline-alert-close"]',
  standardIcon:'[data-standard-icon]',
  businessDialog: key => 'dialog[open][data-business-dialog="'+key+'"]',
  businessDialogBody: '[data-dialog-form]',
  businessDialogHeader: 'form > header',
  businessDialogFooter: 'form > footer',
  businessDialogControlBoxes: '.yd-field .yd-input,.yd-field .bip-form-select-trigger,.yd-field .bip-temporal-control,.yd-field .bip-document-reference',
  businessDialogSave: 'footer button[value="confirm"]',
  businessDialogCancel: 'footer button[value="cancel"]',
  businessDialogInvalid: '[aria-invalid="true"]',
  businessDialogField: key => '[name="'+key+'"]',
  businessDialogReference: 'dialog[open]:has(.bip-reference-picker)',
  businessDialogReferenceChoice: '[data-reference-value]:not(:disabled)',
  businessDialogReferenceOpen: '[data-action="document-reference-open"]',
  businessDialogSelect: '[data-ui="select"] [role="combobox"]',
  businessDialogCombo: '[role="combobox"]',
  businessDialogFieldRow: key => '.yd-field:has([name="'+key+'"])',
  businessDialogCheckboxTemplate: '#bip-standard-checkbox-template',
  businessDialogCheckboxInput: 'input[type="checkbox"]',
  businessDialogFieldError: key => '[data-error="'+key+'"]',
  businessDialogSelectClear: '[data-action="select-clear"]',
  businessDialogTemporalInput: '[data-temporal-input]',
  businessDialogTemporalClear: '[data-temporal-trigger-clear]',
  businessDialogRowEdit: '[data-native-row-operation="edit"],[data-action="record-edit"],[data-row-action="edit"]',
  businessDialogOption: '[role="option"]:not([aria-disabled="true"])',
  businessDialogTemporal: '[data-ui="document-temporal"]',
  confirmDialog: 'dialog.bip-confirm',
  confirmDialogOpen: 'dialog.bip-confirm[open]',
  confirmCancel: 'dialog.bip-confirm button.bip-confirm-cancel',
  confirmAccept: 'dialog.bip-confirm button.bip-primary',
  confirmTitle: 'dialog.bip-confirm #confirmation-title',
  confirmButtons: 'dialog.bip-confirm footer button',
  hostStatus: '[data-composition-status]',
  queryAction: '[data-action="source-query"]',
  dashboardRoot: '[data-ui="dashboard"]',
  dashboardBoot: '#delivery-data',
  dashboardQueryAction: DASHBOARD_CONTROLS.search.selector,
  dashboardRefreshAction: DASHBOARD_CONTROLS.refresh.selector,
  dashboardQueryMount: '[data-ui="dashboard"] [data-dashboard-query-mount]',
  dashboardResetLabel: '重置',
  dashboardFilter: key => '[data-dashboard-query-mount] .db-query-item-'+key+' [role="combobox"]',
  dashboardOption: '.wui-select-item-option:visible',
  dashboardResultValues: '[data-db-view] .db-metric-value,[data-db-view] .db-table-scroll tbody tr,[data-db-view] .db-empty',
  dashboardRenderedContent: '[data-db-view] [data-db-content] > *:visible',
  dashboardStatus: '[data-ui="dashboard"] [data-db-status]',
  advancedOpen: '[data-action="advanced-search"]',
  advancedDialog: '[data-advanced-panel][data-ui="advanced-search"] dialog[aria-labelledby="advanced-search-title"][open], dialog.bip-advanced-dialog[open]',
  advancedText: '[data-advanced-value][type="text"]',
  advancedSaveAs: '[data-action="advanced-save-as"]',
  advancedAutoQuery: '[data-advanced-auto-query]',
  advancedSchemeName: 'input[aria-label="方案名称"]',
  advancedRemove: '[data-action="remove-advanced-filter"]:visible',
  advancedDismiss: '[data-action="advanced-dismiss"]',
  deleteRowAction: '[data-native-row-operation="delete"]:visible',
  rowMenuTrigger: '[data-native-menu-trigger]:visible',
  searchInput: '[data-ui="searchform"] input[name]:not([type=checkbox]):not([type=radio])',
  declaredActions: '[data-action]',
  rows: 'tbody tr[data-row]',
  browseLink: 'tbody tr[data-row] [data-action="record-open"][data-id]',
  row: rowId => `tbody tr[data-row="${rowId}"]`,
  rowSequenceCell: rowId => `tbody tr[data-row="${rowId}"] > td[data-column-key="_sequence"]`,
  rowPlainCell: rowId => `tbody tr[data-row="${rowId}"] > td:not(:has(input)):not(:has(button)):not(:has(a))`,
  // 悬停要落在行自己的单元格上：窄 Pane 里行右侧被悬浮层盖住，落在行上点不到（参考清单只在真指针进入单元格后才展开）。
  firstRowCell: 'tbody tr[data-row] > td[data-column-key], tbody tr[data-row] > td',
  rowIdentityCell: 'tbody tr[data-row]',
  recordCard: '[data-record-id],[data-id],tr[data-row]',
  hoverOverlay: rowId => `[data-native-row-hover][data-row-id="${rowId}"] [data-native-menu-trigger]`,
  shellStage: '[data-shell-stage]',
  shellTabs: '.mt-tab-bar-item[data-tab-page]',
  shellTab: page => `.mt-tab-bar-item[data-tab-page="${page}"]`,
  createAction: '[data-action="record-create"]',
  copyAction: '[data-action="record-copy"]',
  copyRowAction: '[data-action="record-copy"],[data-row-action="copy"]',
  editAction: '[data-action="record-edit"]:visible',
  saveAction: '[data-action="record-save"]:visible',
  leaveAction: '[data-action="record-back"]:visible',
  // 移动线保存之后模板退回浏览态（字段 disabled），要再按这个控件才写得进第二个值。
  // 它是产品控件名，所以和上面同源：只写在这张表里，断言侧不许就地字面量化。
  enableEditAction: '[data-action="record-enable-edit"]:visible',
  // 移动线的守卫是"离开页面"确认框（record-actions.js 的 leave()→UI.confirm），不是 PC 的换记录守卫。
  // 类名属于产品词汇，所以和上面同源：只有这张表和被测页面自己声明的 data-* 能给出选择器。
  leaveGuardDialog: '[data-dialog]',
  leaveGuardCancel: '[data-dialog] button:not(.mt-dialog-button-primary)',
  leaveGuardConfirm: '[data-dialog] .mt-dialog-button-primary',
  leaveGuardText: '[data-dialog] .mt-dialog-content',

  // 编辑页靠模板名识别，模板名来自交付自己的 boot model（contract.pages[].template），不是写死的页型。
  editTemplateMarker: 'Edit',
  detailTemplateMarker: 'Detail',
  // 浏览器里读"当前是哪条记录"的唯一入口；读不到就是读不到，不许拿别的窗口的状态冒充。
  recordIdentity: () => ({
    file: (location.pathname.split('/').pop() || '').split('?')[0],
    pageKey: document.body.dataset.pageKey || null,
    recordId: (window.DeliveryUI && window.DeliveryUI.current && window.DeliveryUI.current.id) ?? null,
    editing: Boolean(window.DeliveryUI && window.DeliveryUI.editing),
    dirty: Boolean(window.DeliveryUI && window.DeliveryUI.dirty),
  }),
};

const jsonScript = (html, id) => {
  const match = html.match(new RegExp(`<script type="application/json"[^>]*id="${id}"[^>]*>([\\s\\S]*?)<\\/script>`));
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
};

// A mobile page ships no boot model: it is pre-rendered, so its declared
// surface is the markup itself. PC pages carry `#delivery-data`, and the
// composition host carries `#composition-data`.
const readPage = async (root, key, spec, kind) => {
  const file = `${key}.html`;
  const page = {
    key,
    file,
    href: `./${file}`,
    template: spec?.template || spec?.mode || kind,
    role: kind,
    dataset: spec?.dataset || null,
    required: [],
    routes: {},
    production: false,
    bootSource: 'markup',
  };
  let html = '';
  try {
    html = await fs.readFile(path.join(root, file), 'utf8');
  } catch {
    page.missing = true;
    return page;
  }
  const boot = jsonScript(html, 'delivery-data');
  if (boot) {
    const model = boot.model || {};
    page.required = Array.isArray(model.requiredActions) ? [...model.requiredActions] : [];
    page.routes = model.routes && typeof model.routes === 'object' ? { ...model.routes } : {};
    page.rowActions = Array.isArray(model.tables?.['main-table']?.rowActions) ? model.tables['main-table'].rowActions.map(action => action?.key) : null;
    const toolbarActions = model.toolbar?.actions;
    page.toolbarActions = toolbarActions === undefined ? [] : Array.isArray(toolbarActions) && toolbarActions.every(action => typeof action === 'string') ? [...toolbarActions] : null;
    page.production = Boolean(model.businessProduction);
    if(model.businessTree?.maintenance)page.treeMaintenance={identity:model.identity,actions:structuredClone(model.businessTree.actions||[]),config:structuredClone(model.businessTree.maintenance)};
    if(model.inlineAlerts){validateInlineAlerts(model.inlineAlerts);page.inlineAlerts=structuredClone(model.inlineAlerts);}
    if(model.businessDialogs){validateBusinessDialogSpecs(model.businessDialogs,{page:{template:model.templateKey||model.key,requiredActions:page.required}});page.businessDialogs=structuredClone(model.businessDialogs);}
    if(spec&&Object.hasOwn(spec,'requiredFields')&&(!Array.isArray(spec.requiredFields)||spec.requiredFields.some(value=>typeof value!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(value))||new Set(spec.requiredFields).size!==spec.requiredFields.length))throw new Error('必填探针字段清单无效：'+key);
    page.requiredFields = Array.isArray(spec?.requiredFields)?[...spec.requiredFields]:[];
    page.dataset = typeof model.dataset === 'string' ? model.dataset : page.dataset;
    page.allowedRecordModes = Array.isArray(model.allowedRecordModes) ? [...model.allowedRecordModes] : [];
    const initialRows=boot.mock?.datasets?.[page.dataset]?.records;
    page.initialRecordIds = Array.isArray(initialRows) ? initialRows.map(row=>row?.id).filter(id=>typeof id==='string'&&id.trim()) : [];
    // 保存去向是页模型显式声明的行为（list/detail/stay）；声明了它，浏览器门禁就要对真实落点断言。
    page.saveNavigation = typeof model.saveNavigation === 'string' ? model.saveNavigation : null;
    page.returnNavigation = model.returnNavigation === 'list' ? 'list' : null;
    page.nativeList = model.templateKey === 'StandardListTinperTemplate' || Boolean(model.sourceList);
    if (model.workbench && typeof model.workbench === 'object') {
      const openPages = model.workbench.openPages;
      if (openPages !== undefined && (!Array.isArray(openPages) || openPages.some(value => typeof value !== 'string' || !value.trim()) || new Set(openPages).size !== openPages.length)) throw new Error('工作台初开页签清单无效：' + key);
      page.workbench = {
        hostKey: model.workbench.homeKey || model.key || null,
        preset: model.workbench.preset || model.workbenchPreset || null,
        railMode: model.workbench.railMode || model.workbenchRailMode || null,
        initialPage: model.workbench.initialPage || null,
        // Registration permits later navigation; only openPages declares initial tabs.
        // null preserves the legacy contract when an older explicit workbench omitted it.
        openPages: Array.isArray(openPages) ? [...openPages] : null,
        pages: Array.isArray(model.workbench.pages) ? model.workbench.pages.map(item => ({
          key: item.key,
          title: item.title,
          file: item.file,
        })) : [],
        quickApps: Array.isArray(model.workbench.quickApps) ? model.workbench.quickApps.map(item => ({
          target: item.target || item.pageKey || null,
          title: item.title || null,
        })) : [],
      };
    }
    page.bootSource = 'delivery-data';
    if (model.kind) page.kind = model.kind;
  }
  page.hasStartupPlaceholder = /data-startup/.test(html);
  if (!boot) {
    // A pre-rendered page states its surface in markup: the action controls it renders and the
    // page routes it carries are the only contract it has.
    const names = [...new Set([...html.matchAll(/data-action="([^"]+)"/g)].map(match => match[1]))];
    page.required = [...new Set(names.map(name => VERB_BY_CONTROL[name]).filter(Boolean))];
    page.declaredControls = names;
    if (typeof spec?.mode === 'string' && spec.mode.startsWith('mobile-')) {
      if (Object.hasOwn(spec, 'requiredActions')) {
        if (!Array.isArray(spec.requiredActions) || spec.requiredActions.some(action => typeof action !== 'string' || !/^[a-z][a-z0-9-]*$/.test(action)) || new Set(spec.requiredActions).size !== spec.requiredActions.length) throw new Error(`移动页面 ${key} 的声明动作无效`);
        const body = /<body\b[^>]*>/i.exec(html)?.[0] || '';
        const attr = /\bdata-allowed-actions="([^"]*)"/.exec(body);
        const bodyActions = attr ? (attr[1] ? attr[1].split(',') : []) : null;
        if (!bodyActions || JSON.stringify(bodyActions) !== JSON.stringify(spec.requiredActions)) throw new Error(`移动页面 ${key} 的动作声明与页面不一致`);
        page.required = [...spec.requiredActions];
        page.bootSource = 'reviewed-mobile-actions';
      } else {
        page.required = [];
        page.legacyDeclaredActions = true;
      }
    }
    const detail = /data-detail-page="([^"]*)"/.exec(html);
    const list = /data-list-page="([^"]*)"/.exec(html);
    if (detail && detail[1]) page.routes.detail = detail[1];
    if (list && list[1]) page.routes.list = list[1];
  }
  return page;
};

export async function resolveContract(delivery) {
  const root = path.resolve(delivery);
  const manifestPath = path.join(root, 'delivery-manifest.json');
  const raw = await fs.readFile(manifestPath);
  const manifest = JSON.parse(raw);
  const platform = manifest.platform === 'mobile' ? 'mobile' : 'pc';
  const specs = new Map((manifest.pageSpecs || []).map(spec => [spec.key, spec]));
  const keys = manifest.pageSpecs?.length
    ? manifest.pageSpecs.map(spec => spec.key)
    : (manifest.pages || []).filter(key => typeof key === 'string');

  const pages = [];
  const composition = manifest.composition
    ? {
      entry: manifest.entry,
      file: `${manifest.entry}.html`,
      recipe: manifest.composition.recipe || null,
      slots: (manifest.composition.bindings || []).map(b => ({
        slot: b.slot, page: b.page, component: b.component || 'page', assistant: b.component === 'assistant',
      })),
      relationships: [],
      bootSource: 'composition-data',
    }
    : null;

  for (const key of keys) {
    const spec = specs.get(key);
    const inComposition = composition && composition.slots.some(slot => slot.page === key);
    pages.push({ ...(await readPage(root, key, spec, 'page')), inComposition: Boolean(inComposition) });
  }
  for (const shell of ['catalog', 'index']) {
    const formalWorkbench = shell === 'index'
      && platform === 'pc'
      && manifest.pageMap?.frame === 'workbench'
      && manifest.pageMap?.host?.file === 'index.html';
    // A shell-less mobile index is a byte-for-byte copy of the reviewed entry,
    // not a separate catalog with actions inferred from inert template markup.
    let mobileAliasSpec = null;
    if (shell === 'index' && platform === 'mobile' && !manifest.shell) {
      const entrySpec = specs.get(manifest.entry);
      if (typeof entrySpec?.mode === 'string' && entrySpec.mode.startsWith('mobile-')) {
        try {
          const [indexBytes, entryBytes] = await Promise.all([fs.readFile(path.join(root, 'index.html')), fs.readFile(path.join(root, manifest.entry + '.html'))]);
          if (indexBytes.equals(entryBytes)) mobileAliasSpec = entrySpec;
        } catch { /* readPage reports a missing index separately */ }
      }
    }
    const extra = await readPage(root, shell, mobileAliasSpec, formalWorkbench ? 'workbench-host' : manifest.shell && shell === 'index' ? 'app-shell' : 'catalog');
    if (!extra.missing) {
      if (formalWorkbench) {
        extra.key = manifest.pageMap.host.pageKey;
        extra.workbench = extra.workbench || {
          hostKey: manifest.pageMap.host.pageKey,
          initialPage: manifest.entry || null,
          openPages: null,
          pages: (manifest.pageMap.pages || []).map(item => ({ key: item.pageKey, title: item.title, file: item.file })),
          quickApps: (manifest.pageMap.pages || []).map(item => ({ target: item.quickApp?.target || null, title: item.quickApp?.title || null })),
        };
      }
      pages.push(extra);
    }
  }
  if (composition) {
    const host = await readPage(root, composition.entry, null, 'composition-host');
    let html = '';
    try {
      html = await fs.readFile(path.join(root, host.file), 'utf8');
    } catch { /* reported by the boot assertion as a missing page */ }
    const config = jsonScript(html, 'composition-data');
    if (config) {
      composition.relationships = Array.isArray(config.relationships) ? config.relationships : [];
      composition.frames = (config.frames || []).map(frame => ({
        slot: frame.slot, page: frame.page, file: frame.file, assistant: Boolean(frame.assistant), local: Boolean(frame.local),
      }));
      composition.defaultPane = config.defaultPane || null;
    }
    host.paneCount = (html.match(/data-pane=/g) || []).length;
    host.slotCount = (html.match(/data-slot-frame=/g) || []).length;
    pages.unshift(host);
    composition.host = host.file;
    composition.href = `./${host.file}`;
  }

  // A page may reference a utility the shipped CSS never defines; that is invisible to a
  // markup scan because the class is added by the runtime, so the artefact is read here.
  const definedClasses = new Set();
  const cssFiles = [];
  const cssDir = path.join(root, 'assets', 'css');
  try {
    for (const name of await fs.readdir(cssDir)) {
      if (!name.endsWith('.css')) continue;
      cssFiles.push(name);
      const css = await fs.readFile(path.join(cssDir, name), 'utf8');
      for (const match of css.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) definedClasses.add(match[1]);
    }
  } catch { /* no assets/css: the styles assertion reports the empty set rather than crashing */ }

  return {
    definedClasses,
    cssFiles,
    root,
    platform,
    frame: manifest.pageMap?.frame || manifest.frame || null,
    entry: manifest.entry || keys[0] || null,
    namespace: manifest.namespace || null,
    lifecycle: manifest.lifecycle || null,
    shell: Boolean(manifest.shell),
    production: manifest.production ? { mode: manifest.production.mode, parityStatus: manifest.production.parityStatus } : null,
    composition,
    pages,
    manifestSha256: crypto.createHash('sha256').update(raw).digest('hex'),
  };
}

export function viewportMatrix(platform, profile) {
  const set = VIEWPORTS[platform] || VIEWPORTS.pc;
  return profile === 'full' ? [...set.smoke, ...set.full] : set.smoke;
}
