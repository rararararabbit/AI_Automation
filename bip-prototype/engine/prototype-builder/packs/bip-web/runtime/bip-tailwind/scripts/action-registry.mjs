// Single source of truth for what the PC production runtime can actually do.
//
// business-instance.mjs derives its per-template action whitelist from here, so
// a capability can no longer be listed in one place and implemented in another.
//
// dispatch:
//   'event'     -> handled by UI.on('<handler>') in src/js/app.js
//   'component' -> handled inside a shipped component; `marker` must appear there
//   'renderer'  -> structural capability produced by the renderer; `marker` too
//   'label-only'-> NO real behaviour: the list toolbar routes these by their own
//                  Chinese button label and only shows a "已触发 X" notice. Such
//                  actions MUST NOT be granted to a template until they get a
//                  semantic dispatcher (wire-declared-business-actions, task 1.3).
//
// `file` is relative to src/. Entries flagged `unverified` carry a claim that is
// not cross-checked yet; verifyActionRegistry() skips them and a test asserts the
// count so the blind spot cannot grow silently.
export const ACTIONS = {
  'create-sibling': {dispatch:'event',handler:'record-create-sibling'},
  'create-child': {dispatch:'event',handler:'record-create-child'},
  'toggle-status': {dispatch:'event',handler:'record-toggle-status'},
  'view-log': {dispatch:'event',handler:'record-view-log'},
  'inline-alert-close': {dispatch:'component',marker:"UI.on('inline-alert-close'",file:'js/components/inline-alert.js'},
  search: { dispatch: 'event', handler: 'record-search' },
  sort: { dispatch: 'component', marker: 'nativeListSort', file: 'js/core/list-state.js' },
  filter: { dispatch: 'component', marker: 'createNativeColumnFilter', file: 'js/core/column-filter.js' },
  // The query area only surfaces one field per kind, so this is the entry that
  // combines every declared query field and list column; UI.advancedRows is what
  // makes the resulting conditions actually reach the rendered rows.
  'advanced-search': { dispatch: 'component', marker: 'UI.advancedRows', file: 'js/components/datatable.js' },
  // Not in any grant table: a lifecycle is declared on the entity, not as a page
  // action, so granting it would change every capability hash. The entry still
  // pins the runtime that makes the claim true.
  transition: { dispatch: 'component', marker: 'UI.lifecycleMovesFor', file: 'js/core/lifecycle.js' },
  refresh: { dispatch: 'event', handler: 'record-refresh', unverified: true },
  anchor: { dispatch: 'renderer', marker: 'anchor', file: 'flow-components.mjs', unverified: true },
  'switch-layout': { dispatch: 'renderer', marker: 'switch-layout', file: 'switch-components.mjs', unverified: true },

  'open-page': { dispatch: 'renderer', marker: 'open-page', file: 'workbench-components.mjs', unverified: true },
  'switch-tab': { dispatch: 'renderer', marker: 'switch-tab', file: 'workbench-components.mjs', unverified: true },
  'close-tab': { dispatch: 'renderer', marker: 'close-tab', file: 'workbench-components.mjs', unverified: true },
  recent: { dispatch: 'renderer', marker: 'recent', file: 'workbench-components.mjs', unverified: true },
  theme: { dispatch: 'renderer', marker: 'theme', file: 'workbench-components.mjs', unverified: true },
  'select-day': { dispatch: 'renderer', marker: 'select-day', file: 'workbench-components.mjs', unverified: true },

  'tree-select': { dispatch: 'component', marker: 'tree-select', file: 'js/components/source-tree.js', unverified: true },
  'tree-search': { dispatch: 'component', marker: 'tree-search', file: 'js/components/source-tree.js', unverified: true },
  'tree-expand': { dispatch: 'component', marker: 'tree-expand', file: 'js/components/source-tree.js', unverified: true },
  'tree-collapse': { dispatch: 'component', marker: 'tree-collapse', file: 'js/components/source-tree.js', unverified: true },
  'tree-resize': { dispatch: 'component', marker: 'tree-resize', file: 'js/components/source-tree.js', unverified: true },

  browse: { dispatch: 'event', handler: 'record-open' },
  create: { dispatch: 'event', handler: 'record-create' },
  edit: { dispatch: 'event', handler: 'record-edit' },
  copy: { dispatch: 'event', handler: 'record-copy' },
  return: { dispatch: 'event', handler: 'record-back' },
  save: { dispatch: 'event', handler: 'record-save' },
  'save-next': { dispatch: 'event', handler: 'record-save-new' },
  cancel: { dispatch: 'event', handler: 'record-cancel', unverified: true },
  'add-row': { dispatch: 'component', marker: 'add-row', file: 'js/components/edittable.js', unverified: true },
  'insert-row': { dispatch: 'component', marker: 'insert-row', file: 'js/components/edittable.js', unverified: true },
  'delete-row': { dispatch: 'component', marker: 'delete-row', file: 'js/components/edittable.js', unverified: true },

  // Toolbar actions. Each has a real handler in src/js/app.js and is now
  // declared by action name in plan config.toolbar.actions, so the renderer can
  // emit data-action="<name>" and the existing delegate routes it straight to
  // UI.on('<name>'). Toolbar labels live here only as display text; behaviour no
  // longer depends on matching them (task 1.2b).
  delete: { dispatch: 'event', handler: 'record-delete', surface: 'toolbar', label: '删除', destructive: true, requiresSelection: true },
  'batch-submit': { dispatch: 'event', handler: 'batch-submit', surface: 'toolbar', label: '提交', requiresSelection: true },
  print: { dispatch: 'event', handler: 'print', surface: 'toolbar', label: '打印' },
  import: { dispatch: 'event', handler: 'import', surface: 'toolbar', label: '导入' },
  export: { dispatch: 'event', handler: 'export', surface: 'toolbar', label: '导出' },

  // Still withheld: implemented, but no toolbar surface/label decision yet.
  submit: { dispatch: 'label-only', handler: 'record-submit' },
  transfer: { dispatch: 'label-only', handler: 'transfer', requiresSelection: true },
};

// Built-in document controls. The renderer and the surface audit consume the
// same capabilities; a custom toolbar declaration cannot enable any of these.
export function documentActionControls(model) {
  const has = action => model.requiredActions.includes(action);
  const editing = model.kind === 'edit';
  const editor = Boolean(model.routes?.edit);
  const save = has('save') || has('save-next');
  const caps = model.editActionCapabilities ?? {
    save, draft:save, saveNew:save && model.allowedRecordModes?.includes('create'),
    cancel:has('cancel') || has('return')
  };
  const back = Boolean(model.routes?.list || (editing && (model.routes?.detail || Object.keys(model.detailReturnRoutes ?? {}).length)));
  return {
    header: {
      ...(model.treeRecord?Object.fromEntries(['create-sibling','create-child','edit','copy','delete','toggle-status','view-log'].map(action=>[action,has(action)])):{}),
      create:!editing && (model.recordCreateAllowed ?? has('create')),
      edit:model.treeRecord?has('edit'):!editing && editor && has('edit') && model.recordEditAllowed!==false, copy:model.treeRecord?has('copy'):!editing && editor && has('copy'),
      refresh:!editing && has('refresh'), return:back && (has('return') || has('cancel'))
    },
    footer: {save:caps.save, 'save-next':caps.saveNew, cancel:caps.cancel, draft:caps.draft}
  };
}

// Toolbar actions a plan may declare via config.toolbar.actions.
export const toolbarActions = () => Object.entries(ACTIONS)
  .filter(([, entry]) => entry.surface === 'toolbar' && entry.dispatch !== 'label-only')
  .map(([name]) => name);
export const toolbarLabel = name => ACTIONS[name]?.label || name;

// Grants reproduce the historical hard-coded whitelist, plus `advanced-search` on
// the list templates now that the panel filters real rows (see above).
const GRANTS = {
  StandardWorkbenchTinperTemplate: ['open-page', 'switch-tab', 'close-tab', 'recent', 'theme', 'select-day'],
  ApiSupportPublish: ['create-sibling', 'create-child', 'toggle-status', 'view-log', 'search', 'sort', 'filter', 'advanced-search', 'browse', 'create', 'edit', 'copy', 'tree-select', 'tree-search', 'tree-expand', 'tree-collapse', 'tree-resize', 'refresh', 'delete', 'batch-submit', 'print', 'import', 'export'],
  StandardListTinperTemplate: ['search', 'sort', 'filter', 'advanced-search', 'browse', 'create', 'edit', 'copy', 'delete', 'batch-submit', 'print', 'import', 'export'],
  DetailPageTinperTemplate: ['browse', 'create', 'edit', 'copy', 'return'],
  DetailPageFlowTinperTemplate: ['browse', 'create', 'edit', 'copy', 'return', 'anchor', 'refresh'],
  DetailPageLayoutSwitchTinperTemplate: ['browse', 'create', 'edit', 'copy', 'return', 'switch-layout', 'refresh'],
  DetailPageTinperTemplateEdit: ['create', 'edit', 'copy', 'save', 'save-next', 'cancel', 'return', 'add-row', 'insert-row', 'delete-row', 'create-sibling', 'create-child', 'delete', 'toggle-status', 'view-log'],
};

export const destructiveActions = Object.entries(ACTIONS).filter(([, entry]) => entry.destructive).map(([name]) => name);
export const selectionActions = Object.entries(ACTIONS).filter(([, entry]) => entry.requiresSelection).map(([name]) => name);
export const pendingActions = () => Object.entries(ACTIONS).filter(([, entry]) => entry.dispatch === 'label-only').map(([name]) => name);
export const unverifiedActions = () => Object.entries(ACTIONS).filter(([, entry]) => entry.unverified).map(([name]) => name);

// Field types the PC instance contract accepts. `money` and `select` are listed
// as what they are rather than downgraded to number/text at materialisation, so
// instance.json, the form control and the column renderer all read one truth
// (wire-declared-business-actions, tasks 2.2 and 2.3).
export const fieldTypes = ['text', 'number', 'money', 'date', 'textarea', 'select', 'checkbox'];

export function templateCapabilities() {
  const templates = {};
  for (const [template, granted] of Object.entries(GRANTS)) {
    for (const action of granted) {
      if (!ACTIONS[action]) throw new Error(`Action registry: ${template} grants unknown action "${action}"`);
      if (ACTIONS[action].dispatch === 'label-only') throw new Error(`Action registry: ${template} grants "${action}", which has no real dispatch`);
    }
    templates[template] = [...granted];
  }
  return { version: 1, terminal: 'pc', templates, fieldTypes };
}

// Cross-check every non-`unverified` claim against the shipped source, so a
// whitelist entry cannot survive the removal of the behaviour behind it.
export async function verifyActionRegistry(readFile) {
  const checked = [];
  for (const [name, entry] of Object.entries(ACTIONS)) {
    if (entry.unverified) continue;
    if (entry.dispatch === 'label-only') continue;
    if (entry.handler) {
      const source = await readFile('src/js/app.js');
      if (!source.includes(`UI.on('${entry.handler}'`)) throw new Error(`Action registry: "${name}" claims UI.on('${entry.handler}') which is not in app.js`);
      checked.push(name);
    } else if (entry.marker) {
      const source = await readFile(`src/${entry.file}`);
      if (!source.includes(entry.marker)) throw new Error(`Action registry: "${name}" claims marker "${entry.marker}" which is not in ${entry.file}`);
      checked.push(name);
    } else {
      throw new Error(`Action registry: "${name}" declares no handler, marker or unverified flag`);
    }
  }
  return { checked, unverified: unverifiedActions(), pending: pendingActions() };
}

// 展示面词表。判据取自物化模型，因此"声明了却根本不会渲染的面"无法蒙过去；
// 助手组件在 businessProduction 分支只出业务助手，approval/smart-audit 属演示态，
// 正式生产线永不产出（EXCEPTIONS.md 的 E03），所以只能具名阻断或登记未实现。
export const DISPLAY_SUPPORTED = {
  'status-transition': model => Boolean(model.lifecycle),
  'record-status': model => Boolean(model.statusField),
  'audit-info': model => Array.isArray(model.audit) && model.audit.length > 0,
};
export const DISPLAY_UNAVAILABLE = {
  'approval-workbench': '审批工作台页签只在非生产构建产出，它指向 assets/approval 的演示单据（固定单号、不读当前记录），接入真实审批服务不在发行范围内；依据 packs/bip-web/runtime/bip-tailwind/EXCEPTIONS.md 的 E03',
  'smart-audit': '智能审核页签只在非生产构建产出，没有审核服务，不得伪造审核结果；依据 packs/bip-web/runtime/bip-tailwind/EXCEPTIONS.md 的 E03',
};
export const displaySurfaces = () => Object.keys(DISPLAY_SUPPORTED);
export const unavailableDisplaySurfaces = () => Object.keys(DISPLAY_UNAVAILABLE);
export const displayRealized = (model, surface) => Boolean(DISPLAY_SUPPORTED[surface] && DISPLAY_SUPPORTED[surface](model));
export const realizedDisplays = model => Object.keys(DISPLAY_SUPPORTED).filter(surface => DISPLAY_SUPPORTED[surface](model));
