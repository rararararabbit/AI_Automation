export const STANDARD_LIST_INSTANCE_ADAPTER_VERSION = 'standard-list-instance-adapter.v1';

export const STANDARD_LIST_INSTANCE_OUTPUT_FILES = {
  shell: 'index.jsx',
  config: 'templateConfig.js',
  model: 'templateModel.js',
  columns: 'templateColumns.jsx',
  styles: 'index.module.less',
  schema: 'schema.json',
};

export const STANDARD_LIST_INSTANCE_FIELD_MAP = {
  rowKey: {
    field: 'id',
    label: '行标识',
    dataType: 'string',
    required: true,
    targetFile: 'templateModel.js',
    mockRequired: true,
  },
  primaryCode: {
    field: 'billNo',
    label: '编码',
    dataType: 'string',
    required: true,
    queryRole: 'keyword',
    columnPreset: 'primaryLink',
    targetFile: 'templateColumns.jsx',
    mockRequired: true,
  },
  primaryName: {
    field: 'customer',
    label: '客户',
    dataType: 'string',
    queryRole: 'keyword',
    columnPreset: 'nameLink',
    targetFile: 'templateColumns.jsx',
    mockRequired: true,
  },
  businessDate: {
    field: 'billDate',
    label: '单据时间',
    dataType: 'date',
    queryRole: 'dateRange',
    columnPreset: 'dateText',
    targetFile: 'templateConfig.js',
    mockRequired: true,
  },
  category: {
    field: 'tradeType',
    label: '交易类型',
    dataType: 'enumText',
    columnPreset: 'shortText',
    targetFile: 'templateColumns.jsx',
  },
  primaryStatus: {
    field: 'billStatus',
    label: '单据状态',
    dataType: 'status',
    queryRole: 'status',
    columnPreset: 'statusTag',
    targetFile: 'templateConfig.js',
    mockRequired: true,
  },
  secondaryStatus: {
    field: 'shippingStatus',
    label: '发货状态',
    dataType: 'status',
    queryRole: 'status',
    columnPreset: 'statusTag',
    targetFile: 'templateConfig.js',
    mockRequired: true,
  },
  attachmentMetric: {
    field: 'attachmentCount',
    label: '附件',
    dataType: 'number',
    columnPreset: 'metricLink',
    targetFile: 'templateColumns.jsx',
  },
  imageMetric: {
    field: 'imageCount',
    label: '物料图片',
    dataType: 'number',
    columnPreset: 'imageMetric',
    targetFile: 'templateColumns.jsx',
  },
  amount: {
    field: 'amount',
    label: '含税金额',
    dataType: 'amount',
    columnPreset: 'amountSum',
    summaryRole: 'amount',
    targetFile: 'templateColumns.jsx',
    mockRequired: true,
  },
  secondaryCode: {
    field: 'materialCode',
    label: '物料编码',
    dataType: 'string',
    queryRole: 'keyword',
    columnPreset: 'secondaryLink',
    targetFile: 'templateColumns.jsx',
  },
  secondaryName: {
    field: 'materialName',
    label: '物料名称',
    dataType: 'string',
    queryRole: 'keyword',
    columnPreset: 'plainText',
    targetFile: 'templateColumns.jsx',
  },
  detailText: {
    field: 'detailText',
    label: '明细摘要',
    dataType: 'string',
    columnPreset: 'cardOnlyText',
    targetFile: 'templateColumns.jsx',
  },
};

export const STANDARD_LIST_QUERY_FIELD_PRESETS = {
  keyword: {
    slotId: 'query.fields',
    name: 'code',
    label: '编码',
    inputType: 'input',
    placeholder: '请输入编码',
    targetFile: 'templateConfig.js',
    filterTarget: 'query.code',
    modelMatcher: 'normalizeText + keywordMatchFields',
    defaultMatchRoles: ['primaryCode', 'primaryName', 'secondaryCode', 'secondaryName'],
  },
  dateRange: {
    slotId: 'query.fields',
    name: 'dateRange',
    label: '单据日期',
    inputType: 'rangepicker',
    targetFile: 'templateConfig.js',
    filterTarget: 'query.dateRange',
    modelMatcher: 'normalizeDateRangeValue + filterByDate',
    defaultFieldRole: 'businessDate',
  },
  status: {
    slotId: 'query.fields',
    name: 'statusFilter',
    label: '单据状态',
    inputType: 'checkboxgroup',
    optionType: 'button',
    targetFile: 'templateConfig.js',
    filterTarget: 'query.statusFilter',
    modelMatcher: 'normalizeStatusFilterValue + filterByStatus',
    defaultFieldRoles: ['primaryStatus', 'secondaryStatus'],
  },
};

export const STANDARD_LIST_ACTION_MATRIX = {
  targetFile: 'templateConfig.js',
  primaryAction: {
    key: 'create',
    label: '新增',
    slotId: 'toolbar.actions',
    level: 'primary',
    effect: 'navigate-or-open-create',
  },
  toolbarGroups: [
    {
      groupId: 'submit-review',
      slotId: 'toolbar.actions',
      actions: [
        {
          key: 'submit',
          label: '提交',
          kind: 'dropdown',
          menuItems: [
            { key: 'current', label: '提交当前页' },
            { key: 'selected', label: '提交选中单据' },
          ],
        },
        {
          key: 'review',
          label: '审核',
          kind: 'dropdown',
          menuItems: [
            { key: 'current', label: '审核当前页' },
            { key: 'selected', label: '审核选中单据' },
          ],
        },
      ],
    },
    {
      groupId: 'business-flow',
      slotId: 'toolbar.actions',
      actions: [
        {
          key: 'push',
          label: '下推',
          kind: 'dropdown',
          menuItems: [
            { key: 'sale', label: '下推销售订单' },
            { key: 'receive', label: '下推收货单' },
          ],
        },
        {
          key: 'receive',
          label: '收款',
          kind: 'dropdown',
          menuItems: [
            { key: 'selected', label: '对选中单据收款' },
            { key: 'batch', label: '对当前页批量收款' },
          ],
        },
      ],
    },
    {
      groupId: 'io',
      slotId: 'toolbar.actions',
      actions: [
        { key: 'print', label: '打印', kind: 'button' },
        { key: 'import', label: '导入', kind: 'button' },
        { key: 'export', label: '导出', kind: 'button' },
      ],
    },
  ],
  trailingActions: [
    {
      key: 'delete',
      label: '删除',
      kind: 'button',
      slotId: 'toolbar.trailingActions',
      effect: 'destructive',
      collapsePriority: 'collapsible',
    },
    {
      key: 'refresh',
      label: '刷新',
      kind: 'icon',
      iconType: 'uf-shuaxin',
      ariaLabel: '刷新列表',
      slotId: 'toolbar.trailingActions',
      collapsePriority: 'fixed',
    },
  ],
  rowActions: [
    { key: 'edit', text: '编辑', slotId: 'table.rowActions', effect: 'navigate-or-open-edit' },
    { key: 'copy', text: '复制', slotId: 'table.rowActions', effect: 'copy-record' },
    { key: 'detail', text: '查看详情', slotId: 'table.rowActions', effect: 'navigate-or-open-detail' },
    { key: 'trace', text: '业务追踪', slotId: 'table.rowActions', effect: 'open-trace' },
  ],
  rules: [
    'Keep exactly one primary toolbar action.',
    'Keep grouped secondary actions in DataTable.renderToolBar.',
    'Keep refresh as a fixed trailing icon action with title or aria-label.',
    'Keep row actions in DataTable operationItems / operationClick.',
  ],
};

export const STANDARD_LIST_COLUMN_PRESETS = {
  primaryLink: {
    slotId: 'table.columns',
    width: 164,
    type: 'link',
    cardTitle: 'same-as-label',
    cardIndex: 1,
    sortEnable: true,
  },
  nameLink: {
    slotId: 'table.columns',
    width: 188,
    type: 'link',
    cardTitle: 'same-as-label',
    cardIndex: 3,
    sortEnable: true,
  },
  dateText: {
    slotId: 'table.columns',
    width: 118,
    cardTitle: 'same-as-label',
    cardIndex: 4,
    sortEnable: true,
  },
  shortText: {
    slotId: 'table.columns',
    width: 108,
    cardTitle: 'same-as-label',
    cardIndex: 5,
    sortEnable: true,
  },
  statusTag: {
    slotId: 'table.columns',
    width: 104,
    renderType: 'tinper-tag',
    tagColorSource: 'statusDictionary',
    sortEnable: true,
  },
  metricLink: {
    slotId: 'table.columns',
    width: 88,
    renderType: 'metric-link',
    actionFeedback: 'Tinper Message',
  },
  imageMetric: {
    slotId: 'table.columns',
    width: 110,
    renderType: 'image-swatch-metric',
    actionFeedback: 'Tinper Message',
  },
  amountSum: {
    slotId: 'table.columns',
    width: 104,
    align: 'right',
    renderType: 'amount',
    sumCol: true,
    summarySlot: 'table.summary',
    numberFormat: 'fixed-2',
    cardTitle: 'same-as-label',
    cardIndex: 7,
  },
  secondaryLink: {
    slotId: 'table.columns',
    width: 124,
    type: 'link',
    cardTitle: 'same-as-label',
    cardIndex: 8,
    sortEnable: true,
  },
  plainText: {
    slotId: 'table.columns',
    width: 132,
    cardTitle: 'same-as-label',
    sortEnable: true,
  },
  cardOnlyText: {
    slotId: 'table.columns',
    cardTitle: false,
    visibleInTable: false,
    visibleInCard: true,
  },
};

export const STANDARD_LIST_STATUS_DICTIONARY = {
  open: {
    label: '开立',
    tagColor: 'start',
    queryOption: true,
    match: [{ role: 'primaryStatus', equals: '开立' }],
  },
  auditing: {
    label: '审批中',
    tagColor: 'info',
    queryOption: true,
    match: [{ role: 'primaryStatus', equals: '审批中' }],
  },
  pending: {
    label: '待发货',
    tagColor: 'warning',
    queryOption: true,
    match: [{ role: 'secondaryStatus', equals: '待发货' }],
  },
  done: {
    label: '已完成',
    tagColor: 'success',
    queryOption: true,
    match: [
      { role: 'primaryStatus', equals: '已完成' },
      { role: 'secondaryStatus', equals: '已完成' },
    ],
  },
  rejected: {
    label: '已退回',
    tagColor: 'warning',
    queryOption: false,
    match: [{ role: 'primaryStatus', equals: '已退回' }],
  },
  failed: {
    label: '不通过',
    tagColor: 'danger',
    queryOption: false,
    match: [{ role: 'primaryStatus', equals: '不通过' }],
  },
  invalid: {
    label: '失效',
    tagColor: 'invalid',
    queryOption: false,
    match: [{ role: 'primaryStatus', equals: '失效' }],
  },
};

export const STANDARD_LIST_MOCK_DATA_REPLACEMENT_RULES = {
  targetFile: 'templateModel.js',
  recordArrayExport: 'RECORDS',
  requiredRecordRoles: [
    'rowKey',
    'primaryCode',
    'businessDate',
    'primaryStatus',
    'secondaryStatus',
    'amount',
  ],
  optionalRecordRoles: [
    'primaryName',
    'category',
    'attachmentMetric',
    'imageMetric',
    'secondaryCode',
    'secondaryName',
    'detailText',
  ],
  queryMatchRoles: ['primaryCode', 'primaryName', 'secondaryCode', 'secondaryName'],
  dateRangeRole: 'businessDate',
  statusRoles: ['primaryStatus', 'secondaryStatus'],
  summaryRoles: ['amount'],
  replacementPolicy: [
    'Replace mock records only in templateModel.js.',
    'Keep record keys stable and unique.',
    'Every configured query option should match at least one mock record.',
    'Every configured summary column should use numeric mock values.',
    'Do not add demo-only fields unless they are mapped in fieldMap or columnPresets.',
  ],
};

export const STANDARD_LIST_INSTANCE_REQUIRED_SLOTS = [
  'query.fields',
  'query.selectedConditions',
  'toolbar.actions',
  'toolbar.trailingActions',
  'table.columns',
  'footer.selection',
  'footer.pagination',
  'states.feedback',
];

export const STANDARD_LIST_INSTANCE_PROTECTED_ZONES = [
  'layout.single-list-workspace',
  'runtime.tinper-pro-chain',
  'interaction.controlled-result-chain',
  'style.tinper-density-and-token',
  'operation.native-row-action-chain',
];

export const STANDARD_LIST_INSTANCE_MODULE_TARGETS = {
  'templateConfig.js': [
    'default filters',
    'SearchForm field options',
    'status options',
    'toolbar action matrix',
    'row action labels',
    'pagination and table sizing',
  ],
  'templateModel.js': [
    'mock records',
    'field role mapping',
    'keyword filter fields',
    'date and status filter rules',
    'formatters',
  ],
  'templateColumns.jsx': [
    'DataTable column definitions',
    'status tag renderers',
    'metric renderers',
    'summary column renderers',
    'card mode mapping',
  ],
  'schema.json': [
    'business instance metadata',
    'artifacts',
    'instance strategy',
    'slot plan',
    'runtime evidence requirements',
  ],
};

export const STANDARD_LIST_SLOT_TARGET_FILES = {
  'query.fields': ['templateConfig.js', 'templateModel.js'],
  'query.selectedConditions': ['templateConfig.js', 'templateModel.js'],
  'toolbar.left': ['templateConfig.js'],
  'toolbar.actions': ['templateConfig.js'],
  'toolbar.trailingActions': ['templateConfig.js'],
  'table.columns': ['templateColumns.jsx', 'templateModel.js'],
  'table.rowActions': ['templateConfig.js'],
  'table.summary': ['templateColumns.jsx', 'templateModel.js'],
  'footer.selection': ['templateModel.js'],
  'footer.pagination': ['templateConfig.js'],
  'extension.assistant': ['schema.json'],
  'states.feedback': ['templateConfig.js', 'templateColumns.jsx'],
};

export const STANDARD_LIST_INSTANCE_ADAPTER = {
  version: STANDARD_LIST_INSTANCE_ADAPTER_VERSION,
  referencePage: 'StandardListTinperTemplate',
  strategy: 'template-instantiation',
  outputFiles: STANDARD_LIST_INSTANCE_OUTPUT_FILES,
  protectedZones: STANDARD_LIST_INSTANCE_PROTECTED_ZONES,
  requiredSlots: STANDARD_LIST_INSTANCE_REQUIRED_SLOTS,
  moduleTargets: STANDARD_LIST_INSTANCE_MODULE_TARGETS,
  slotTargetFiles: STANDARD_LIST_SLOT_TARGET_FILES,
  fieldMap: STANDARD_LIST_INSTANCE_FIELD_MAP,
  queryFieldPresets: STANDARD_LIST_QUERY_FIELD_PRESETS,
  actionMatrix: STANDARD_LIST_ACTION_MATRIX,
  columnPresets: STANDARD_LIST_COLUMN_PRESETS,
  statusDictionary: STANDARD_LIST_STATUS_DICTIONARY,
  mockDataRules: STANDARD_LIST_MOCK_DATA_REPLACEMENT_RULES,
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function toArray(value) {
  if (Array.isArray(value)) {
    return value;
  }

  if (value == null) {
    return [];
  }

  return [value];
}

function normalizeFieldMap(fieldMap = STANDARD_LIST_INSTANCE_FIELD_MAP) {
  return Object.fromEntries(
    Object.entries(fieldMap).map(([role, field]) => [
      role,
      {
        role,
        ...field,
      },
    ])
  );
}

function normalizeQueryFields(queryFields, fieldMap) {
  if (Array.isArray(queryFields) && queryFields.length) {
    return queryFields.map((field) => ({
      slotId: 'query.fields',
      targetFile: 'templateConfig.js',
      ...field,
    }));
  }

  const roles = Object.values(fieldMap);
  const hasDateRole = roles.some((field) => field.queryRole === 'dateRange');
  const hasStatusRole = roles.some((field) => field.queryRole === 'status');

  return [
    STANDARD_LIST_QUERY_FIELD_PRESETS.keyword,
    hasDateRole ? STANDARD_LIST_QUERY_FIELD_PRESETS.dateRange : null,
    hasStatusRole ? STANDARD_LIST_QUERY_FIELD_PRESETS.status : null,
  ].filter(Boolean).map(clone);
}

function normalizeColumns(columns, fieldMap) {
  if (Array.isArray(columns) && columns.length) {
    return columns.map((column) => ({
      slotId: 'table.columns',
      targetFile: 'templateColumns.jsx',
      ...column,
    }));
  }

  return Object.values(fieldMap)
    .filter((field) => field.columnPreset && STANDARD_LIST_COLUMN_PRESETS[field.columnPreset])
    .map((field) => ({
      slotId: 'table.columns',
      targetFile: 'templateColumns.jsx',
      role: field.role,
      dataIndex: field.field,
      title: field.label,
      preset: field.columnPreset,
      ...clone(STANDARD_LIST_COLUMN_PRESETS[field.columnPreset]),
    }));
}

function normalizeActionMatrix(actionMatrix = {}) {
  return {
    ...clone(STANDARD_LIST_ACTION_MATRIX),
    ...actionMatrix,
    primaryAction: {
      ...STANDARD_LIST_ACTION_MATRIX.primaryAction,
      ...(actionMatrix.primaryAction || {}),
    },
    toolbarGroups: actionMatrix.toolbarGroups || clone(STANDARD_LIST_ACTION_MATRIX.toolbarGroups),
    trailingActions: actionMatrix.trailingActions || clone(STANDARD_LIST_ACTION_MATRIX.trailingActions),
    rowActions: actionMatrix.rowActions || clone(STANDARD_LIST_ACTION_MATRIX.rowActions),
  };
}

function buildSlotPlan({
  queryFields,
  actionMatrix,
  columns,
  hasSummary,
}) {
  const slotIds = [
    ...STANDARD_LIST_INSTANCE_REQUIRED_SLOTS,
    ...queryFields.map((field) => field.slotId),
    actionMatrix.rowActions?.length ? 'table.rowActions' : null,
    hasSummary ? 'table.summary' : null,
  ].filter(Boolean);

  return Array.from(new Set(slotIds)).map((slotId) => ({
    slotId,
    targetFiles: STANDARD_LIST_SLOT_TARGET_FILES[slotId] || [],
    evidence: slotId === 'table.columns'
      ? `${columns.length} configured columns`
      : 'declared by instance adapter',
  }));
}

export function createStandardListInstancePlan(instanceSpec = {}) {
  const fieldMap = normalizeFieldMap(instanceSpec.fieldMap || instanceSpec.fields);
  const queryFields = normalizeQueryFields(instanceSpec.queryFields, fieldMap);
  const columns = normalizeColumns(instanceSpec.columns, fieldMap);
  const actionMatrix = normalizeActionMatrix(instanceSpec.actionMatrix || instanceSpec.actions);
  const statusDictionary = instanceSpec.statusDictionary || clone(STANDARD_LIST_STATUS_DICTIONARY);
  const mockDataRules = {
    ...clone(STANDARD_LIST_MOCK_DATA_REPLACEMENT_RULES),
    ...(instanceSpec.mockDataRules || {}),
  };
  const hasSummary = columns.some((column) => column.sumCol || column.summarySlot === 'table.summary');

  const plan = {
    adapterVersion: STANDARD_LIST_INSTANCE_ADAPTER_VERSION,
    referencePage: 'StandardListTinperTemplate',
    strategy: instanceSpec.strategy || 'template-instantiation',
    page: {
      key: instanceSpec.pageKey || 'StandardListBusinessInstance',
      name: instanceSpec.pageName || '标准列表业务实例',
      entityName: instanceSpec.entityName || '业务单据',
      mode: 'standard-list-template-tinper',
    },
    protectedZones: [...STANDARD_LIST_INSTANCE_PROTECTED_ZONES],
    outputFiles: clone(STANDARD_LIST_INSTANCE_OUTPUT_FILES),
    moduleTargets: clone(STANDARD_LIST_INSTANCE_MODULE_TARGETS),
    fieldMap,
    queryFields,
    actionMatrix,
    columns,
    statusDictionary,
    mockDataRules,
    mockRecords: toArray(instanceSpec.mockRecords),
  };

  return {
    ...plan,
    slotPlan: buildSlotPlan({
      queryFields,
      actionMatrix,
      columns,
      hasSummary,
    }),
    validation: validateStandardListInstancePlan(plan),
  };
}

export function validateStandardListInstancePlan(plan) {
  const errors = [];
  const warnings = [];
  const requiredOutputFiles = Object.values(STANDARD_LIST_INSTANCE_OUTPUT_FILES);
  const outputFiles = Object.values(plan.outputFiles || {});
  const fieldRoles = Object.keys(plan.fieldMap || {});
  const queryFields = toArray(plan.queryFields);
  const columns = toArray(plan.columns);
  const mockRecords = toArray(plan.mockRecords);

  requiredOutputFiles.forEach((file) => {
    if (!outputFiles.includes(file)) {
      errors.push(`missing output file: ${file}`);
    }
  });

  STANDARD_LIST_MOCK_DATA_REPLACEMENT_RULES.requiredRecordRoles.forEach((role) => {
    if (!fieldRoles.includes(role)) {
      errors.push(`missing required field role: ${role}`);
    }
  });

  if (!queryFields.length) {
    errors.push('query.fields slot has no query field mapping');
  }

  if (!columns.length) {
    errors.push('table.columns slot has no column mapping');
  }

  if (!plan.actionMatrix?.primaryAction) {
    errors.push('toolbar.actions slot has no primary action');
  }

  if (!toArray(plan.actionMatrix?.trailingActions).some((action) => action.key === 'refresh')) {
    warnings.push('toolbar.trailingActions should keep a refresh action exposed');
  }

  if (!Object.keys(plan.statusDictionary || {}).length) {
    warnings.push('statusDictionary is empty; status filter and status tag colors need explicit mapping');
  }

  if (!mockRecords.length) {
    warnings.push('mockRecords not provided; generator should replace RECORDS in templateModel.js before preview sign-off');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checklist: [
      'Generate an instance plan before editing files.',
      'Apply query fields and actions to templateConfig.js.',
      'Apply records, field roles and filter rules to templateModel.js.',
      'Apply columns and render presets to templateColumns.jsx.',
      'Update schema.json artifacts, source.instanceStrategy and slot plan.',
      'Do not edit index.jsx unless a declared cross-slot state requires it.',
    ],
  };
}
