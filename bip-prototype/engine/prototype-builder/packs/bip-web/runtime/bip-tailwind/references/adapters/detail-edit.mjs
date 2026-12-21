export const DETAIL_EDIT_INSTANCE_ADAPTER_VERSION = 'detail-edit-instance-adapter.v1';

export const DETAIL_EDIT_INSTANCE_OUTPUT_FILES = {
  shell: 'index.jsx',
  config: 'templateConfig.js',
  model: 'templateModel.js',
  columns: 'templateColumns.jsx',
  styles: 'index.module.less',
  schema: 'schema.json',
};

export const DETAIL_EDIT_INSTANCE_REQUIRED_SLOTS = [
  'header.identity',
  'header.actions',
  'form.groups',
  'form.fields',
  'detail.tabs',
  'detail.table.columns',
  'detail.table.actions',
  'detail.table.selection',
  'footer.actions',
  'draft.modal',
  'business.assistant',
  'approval.flow',
  'states.feedback',
];

export const DETAIL_EDIT_INSTANCE_PROTECTED_ZONES = [
  'layout.detail-edit-workspace',
  'runtime.tinper-edit-chain',
  'interaction.edit-state-chain',
  'operation.footer-save-chain',
  'detail.native-edit-table-chain',
  'style.layout-pane-no-gutter',
  'style.detail-density-and-token',
];

const defaultFooterActions = [
  { key: 'cancel', label: '取消', colors: 'secondary' },
  { key: 'saveDraft', label: '保存为草稿', colors: 'dark' },
  { key: 'saveAndNew', label: '保存并新增', colors: 'dark' },
  { key: 'save', label: '保存', colors: 'primary' },
];

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function countFormFields(formGroups) {
  return asArray(formGroups).reduce((total, group) => total + asArray(group.fields).length, 0);
}

function collectDetailColumnCount(detailColumns) {
  return Object.values(asObject(detailColumns)).reduce((total, columns) => total + asArray(columns).length, 0);
}

function getTabKeys(detailTabs) {
  return asArray(detailTabs).map((tab) => tab.key).filter(Boolean);
}

function getColumnTabKeys(detailColumns) {
  return Object.entries(asObject(detailColumns))
    .filter(([, columns]) => asArray(columns).length)
    .map(([tabKey]) => tabKey);
}

function uniq(values) {
  return [...new Set(values.filter(Boolean))];
}

function createSlotPlan(plan) {
  const tabKeys = getTabKeys(plan.detailTabs);
  const columnTabKeys = getColumnTabKeys(plan.detailColumns);

  return [
    {
      slotId: 'header.identity',
      targetFiles: ['templateConfig.js', 'schema.json'],
      evidence: plan.header?.title || plan.pageName || plan.entityName,
    },
    {
      slotId: 'header.actions',
      targetFiles: ['templateConfig.js'],
      evidence: `${asArray(plan.headerActions).length} header actions`,
    },
    {
      slotId: 'form.groups',
      targetFiles: ['templateConfig.js'],
      evidence: `${asArray(plan.formGroups).length} form groups`,
    },
    {
      slotId: 'form.fields',
      targetFiles: ['templateConfig.js', 'templateModel.js'],
      evidence: `${countFormFields(plan.formGroups)} form fields`,
    },
    {
      slotId: 'detail.tabs',
      targetFiles: ['templateConfig.js'],
      evidence: tabKeys.join(', '),
    },
    {
      slotId: 'detail.table.columns',
      targetFiles: ['templateColumns.jsx'],
      evidence: `${collectDetailColumnCount(plan.detailColumns)} columns across ${columnTabKeys.length} tabs`,
    },
    {
      slotId: 'detail.table.actions',
      targetFiles: ['templateConfig.js', 'index.jsx'],
      evidence: 'current-tab detail toolbar actions',
    },
    {
      slotId: 'detail.table.selection',
      targetFiles: ['templateModel.js', 'index.jsx'],
      evidence: 'selectedRowKeysByTab is scoped by tab key',
    },
    {
      slotId: 'footer.actions',
      targetFiles: ['templateConfig.js'],
      evidence: asArray(plan.footerActions).map((action) => action.label).join(', '),
    },
    {
      slotId: 'draft.modal',
      targetFiles: ['templateModel.js', 'index.jsx'],
      evidence: plan.draft?.enabled === false ? 'not used' : 'draft naming modal',
    },
    {
      slotId: 'business.assistant',
      targetFiles: ['index.jsx', 'schema.json'],
      evidence: 'BusinessAssistantPanel is mounted through the edit template slot host',
    },
    {
      slotId: 'approval.flow',
      targetFiles: ['schema.json'],
      evidence: plan.approval?.enabled ? 'approval enhancement declared' : 'not used',
    },
    {
      slotId: 'states.feedback',
      targetFiles: ['index.jsx'],
      evidence: 'Message and Modal feedback',
    },
  ];
}

function createEmptyRowPresets(plan) {
  const detailColumns = asObject(plan.detailColumns);
  const detailInitialRows = asObject(plan.detailInitialRows);

  return Object.fromEntries(
    asArray(plan.detailTabs).map((tab) => {
      const firstRow = { ...(asArray(detailInitialRows[tab.key])[0] || {}) };
      delete firstRow.id;

      if (Object.keys(firstRow).length) {
        return [tab.key, firstRow];
      }

      return [
        tab.key,
        Object.fromEntries(asArray(detailColumns[tab.key]).map((column) => [column.key, ''])),
      ];
    })
  );
}

function createDetailModel(plan) {
  return {
    modelVersion: 'detail-edit-detail-model.v1',
    header: plan.header,
    headerActions: plan.headerActions,
    headerShortcutMenu: asArray(plan.headerActions).find((action) => action.kind === 'dropdown')?.menuItems || [],
    formGroups: plan.formGroups,
    formInitialValues: plan.formInitialValues,
    detailTabs: plan.detailTabs,
    detailColumns: plan.detailColumns,
    detailInitialRows: plan.detailInitialRows,
    defaultSelectedRowKeysByTab: Object.fromEntries(
      asArray(plan.detailTabs).map((tab) => [tab.key, []])
    ),
    emptyRowPresets: createEmptyRowPresets(plan),
    footerActions: plan.footerActions,
    draft: plan.draft,
    approval: plan.approval,
    assistantTabs: [
      {
        key: 'business',
        label: '业务助手',
      },
    ],
  };
}

export function validateDetailEditInstancePlan(plan) {
  const errors = [];
  const warnings = [];
  const formGroups = asArray(plan.formGroups);
  const detailTabs = asArray(plan.detailTabs);
  const detailColumns = asObject(plan.detailColumns);
  const footerActions = asArray(plan.footerActions);
  const slotIds = asArray(plan.slotPlan).map((item) => item.slotId);
  const protectedZones = asArray(plan.protectedZones);
  const tabKeys = getTabKeys(detailTabs);
  const columnTabKeys = getColumnTabKeys(detailColumns);

  DETAIL_EDIT_INSTANCE_REQUIRED_SLOTS.forEach((slotId) => {
    if (!slotIds.includes(slotId)) {
      errors.push(`missing required slot: ${slotId}`);
    }
  });

  DETAIL_EDIT_INSTANCE_PROTECTED_ZONES.forEach((zoneId) => {
    if (!protectedZones.includes(zoneId)) {
      errors.push(`missing protected zone: ${zoneId}`);
    }
  });

  if (!formGroups.length) {
    errors.push('form.groups must contain at least one group');
  }

  if (countFormFields(formGroups) < 3) {
    errors.push('form.fields must contain at least three fields');
  }

  if (!detailTabs.length) {
    errors.push('detail.tabs must contain at least one tab');
  }

  if (!columnTabKeys.length) {
    errors.push('detail.table.columns must contain at least one column set');
  }

  tabKeys.forEach((tabKey) => {
    if (!asArray(detailColumns[tabKey]).length) {
      errors.push(`detail tab has no columns: ${tabKey}`);
    }
  });

  const requiredFooterLabels = ['取消', '保存为草稿', '保存'];
  requiredFooterLabels.forEach((label) => {
    if (!footerActions.some((action) => action.label === label)) {
      errors.push(`missing footer action: ${label}`);
    }
  });

  if (!footerActions.some((action) => action.colors === 'primary')) {
    errors.push('footer.actions must keep one primary action');
  }

  if (!asObject(plan.detailInitialRows)[tabKeys[0]]?.length) {
    warnings.push('first detail tab has no dry-run rows; preview should provide at least one row before sign-off');
  }

  if (!asObject(plan.formInitialValues).documentNo) {
    warnings.push('formInitialValues.documentNo is empty; generated instance should declare document identity source');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function createDetailEditInstancePlan(fixture = {}) {
  const formGroups = asArray(fixture.formGroups);
  const detailTabs = asArray(fixture.detailTabs);
  const detailColumns = asObject(fixture.detailColumns);
  const footerActions = asArray(fixture.footerActions).length ? fixture.footerActions : defaultFooterActions;
  const plan = {
    adapterVersion: DETAIL_EDIT_INSTANCE_ADAPTER_VERSION,
    referencePage: fixture.referencePage || 'DetailPageTinperTemplateEdit',
    pageKey: fixture.pageKey || 'DetailEditBusinessDryRun',
    pageName: fixture.pageName || fixture.entityName || '详情编辑实例',
    entityName: fixture.entityName || '业务对象',
    productLine: fixture.productLine || 'bip',
    terminal: fixture.terminal || 'pc-web',
    pageMode: fixture.pageMode || 'detail-page-edit-template-tinper',
    instanceStrategy: fixture.instanceStrategy || 'template-instantiation',
    header: asObject(fixture.header),
    headerActions: asArray(fixture.headerActions),
    formGroups,
    formInitialValues: asObject(fixture.formInitialValues),
    detailTabs,
    detailColumns,
    detailInitialRows: asObject(fixture.detailInitialRows),
    footerActions,
    draft: {
      enabled: fixture.draft?.enabled !== false,
      defaultName: fixture.draft?.defaultName || '标准模板草稿',
    },
    approval: asObject(fixture.approval),
    protectedZones: DETAIL_EDIT_INSTANCE_PROTECTED_ZONES,
    outputFiles: DETAIL_EDIT_INSTANCE_OUTPUT_FILES,
  };

  plan.detailModel = createDetailModel(plan);
  plan.slotPlan = createSlotPlan(plan);

  const validation = validateDetailEditInstancePlan(plan);
  plan.validation = validation;

  return plan;
}
