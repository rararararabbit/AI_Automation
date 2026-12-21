const basicComponents = [
  {
    name: "Button",
    desc: "执行业务动作，支持 primary、danger、link、loading、size、fieldid。",
    tags: ["基础", "操作", "@tinper/next-ui"],
  },
  {
    name: "Input",
    desc: "标准输入框，支持前后缀、禁用、只读、错误态和不同尺寸。",
    tags: ["基础", "录入", "@tinper/next-ui"],
  },
  {
    name: "Select",
    desc: "下拉选择，适合枚举、字典和状态筛选。",
    tags: ["基础", "选择", "@tinper/next-ui"],
  },
  {
    name: "Radio",
    desc: "单选控件，适合少量互斥选项和表单浏览条件。",
    tags: ["基础", "选择", "@tinper/next-ui"],
  },
  {
    name: "Switch",
    desc: "开关控件，适合是否启用、是否计划、是否展示等二值状态。",
    tags: ["基础", "状态", "@tinper/next-ui"],
  },
  {
    name: "Tabs",
    desc: "页签控件，用于单据详情、业务助手和配置面板的内容切换。",
    tags: ["基础", "导航", "@tinper/next-ui"],
  },
  {
    name: "Table",
    desc: "基础表格，适合轻量数据展示；复杂业务列表优先使用 DataTable。",
    tags: ["基础", "数据", "@tinper/next-ui"],
  },
  {
    name: "DatePicker",
    desc: "日期选择控件，适合单据日期、业务日期和查询区时间范围。",
    tags: ["基础", "日期", "@tinper/next-ui"],
  },
  {
    name: "Upload",
    desc: "上传控件，用于附件、图片、单据资料等文件录入。",
    tags: ["基础", "附件", "@tinper/next-ui"],
  },
  {
    name: "Empty",
    desc: "空状态组件，用于表格、列表、附件区无数据提示。",
    tags: ["基础", "反馈", "@tinper/next-ui"],
  },
];

const advancedComponents = [
  {
    name: "SearchForm",
    desc: "查询表单，继承 DataForm，支持折叠、已选条件、实时搜索、提交区自定义。",
    tags: ["高级", "查询", "tne-tinpernextpro-fe"],
  },
  {
    name: "DataTable",
    desc: "业务表格，支持表格/卡片切换、请求分页、列过滤、行操作、已选过滤。",
    tags: ["高级", "列表", "分页"],
  },
  {
    name: "DataForm",
    desc: "数据表单，支持 formMode 浏览态/编辑态、自动列布局、必填和禁用字段。",
    tags: ["高级", "表单", "浏览态"],
  },
  {
    name: "EditTable",
    desc: "可编辑明细表，适合订单行、费用行、物料行等主子表场景。",
    tags: ["高级", "明细", "编辑"],
  },
  {
    name: "RefTable",
    desc: "表格参照，用于供应商、客户、物料、组织等主数据选择。",
    tags: ["业务", "参照", "弹窗"],
  },
  {
    name: "InputSelect",
    desc: "输入选择组件，适合轻量字典、人员、组织等场景。",
    tags: ["业务", "输入", "选择"],
  },
  {
    name: "GroupCascader",
    desc: "分组级联，适合组织、分类、地区等多层级选择。",
    tags: ["业务", "级联", "组织"],
  },
  {
    name: "PageGuide",
    desc: "页面引导，使用 title 与 guideList 组织轮播式能力介绍。",
    tags: ["高级", "帮助引导", "轮播"],
  },
  {
    name: "StepGuide",
    desc: "步骤引导，使用 el 定位页面元素，支持跨页面和方向配置。",
    tags: ["高级", "帮助引导", "定位"],
  },
  {
    name: "ProConfigProvider",
    desc: "Pro 全局配置中心，统一多语、表单布局、组件尺寸和通用状态。",
    tags: ["高级", "通用", "配置"],
  },
];

const components = [...basicComponents, ...advancedComponents];
let sourceBackedComponents = null;

const rows = [
  ["SO-202605-001", "华东制造有限公司", "销售订单", "待审批", "246,800.00", "2026-05-20"],
  ["SO-202605-002", "北京智能装备集团", "服务订单", "已生效", "89,300.00", "2026-05-19"],
  ["SO-202605-003", "深圳云采科技", "采购订单", "执行中", "132,540.00", "2026-05-18"],
  ["SO-202605-004", "成都供应链中心", "调拨订单", "待提交", "56,900.00", "2026-05-17"],
];

const statusClass = {
  待审批: "warning",
  已生效: "success",
  执行中: "info",
  待提交: "warning",
};

function componentPreviewName(item) {
  if (item.previewName) return item.previewName;
  if (/^[A-Z]/.test(item.name)) return item.name;
  const english = item.name.match(/[A-Za-z][A-Za-z0-9]+/g);
  return english ? english[english.length - 1] : item.name;
}

async function loadSourceBackedComponents() {
  if (sourceBackedComponents) return sourceBackedComponents;
  const paths = ["../src/referenceComponentRegistry.ts", "./src/referenceComponentRegistry.ts"];
  for (const path of paths) {
    try {
      const response = await fetch(path);
      if (!response.ok) continue;
      const text = await response.text();
      const matches = [
        ...text.matchAll(
          /\{\s*id:\s*"([^"]+)",\s*title:\s*"([^"]+)",\s*source:\s*"([^"]+)",\s*demoCount:\s*(\d+),\s*docFile:\s*"([^"]+)",\s*category:\s*"([^"]+)"\s*\}/g,
        ),
      ];
      if (!matches.length) continue;
      sourceBackedComponents = matches.map((match) => {
        const [, id, title, source, demoCount, docFile, category] = match;
        const english = title.match(/[A-Za-z][A-Za-z0-9]+/g);
        return {
          id,
          name: title,
          previewName: source === "TinperNextPro" ? id : english ? english[english.length - 1] : id,
          desc: `${source} 源码组件，文档 ${docFile}，已登记 ${demoCount} 个示例。生成页面时需按源码 API 使用，不编造属性。`,
          source,
          category,
          tags: [category, source, `${demoCount} demos`],
        };
      });
      return sourceBackedComponents;
    } catch (error) {
      // 保持手写兜底组件可用。
    }
  }
  sourceBackedComponents = components;
  return sourceBackedComponents;
}

function renderComponentsFromGroups(basicItems, advancedItems) {
  const board = document.querySelector("#componentBoard");
  if (!board || board.dataset.componentRuntime === "react") return;
  const renderGroup = (id, title, desc, items) => `
    <section id="${id}" class="component-group">
      <div class="component-group-head">
        <div>
          <p class="eyebrow">${id === "components-basic" ? "Basic Components" : "Pro Components"}</p>
          <h3>${title}</h3>
        </div>
        <span>${items.length} 个组件</span>
      </div>
      <p class="component-group-desc">${desc}</p>
      <div class="component-grid">
        ${items.map(renderComponentCard).join("")}
      </div>
    </section>
  `;
  board.innerHTML = [
    `<div class="component-summary">
      <article><strong>${basicItems.length}</strong><span>基础组件</span></article>
      <article><strong>${advancedItems.length}</strong><span>高级组件</span></article>
      <article><strong>100%</strong><span>支持预览</span></article>
    </div>`,
    renderGroup(
      "components-basic",
      "基础组件",
      "来自 @tinper/next-ui / TinperNext React 源码的全量基础能力，覆盖录入、选择、导航、数据展示、反馈提示与布局组件。",
      basicItems,
    ),
    renderGroup(
      "components-advanced",
      "高级组件",
      "来自 tne-tinpernextpro-fe / TinperNextPro React 源码的全量业务组件，用于查询、表单、表格、参照、帮助引导和全局配置。",
      advancedItems,
    ),
  ].join("");
  bindComponentPreviewInteractions(board);
}

async function renderComponents() {
  const board = document.querySelector("#componentBoard");
  if (!board || board.dataset.componentRuntime === "react") return;
  renderComponentsFromGroups(basicComponents, advancedComponents);
  const sourceItems = await loadSourceBackedComponents();
  const sourceBasic = sourceItems.filter((item) => item.source !== "TinperNextPro");
  const sourceAdvanced = sourceItems.filter((item) => item.source === "TinperNextPro");
  if (sourceBasic.length || sourceAdvanced.length) {
    renderComponentsFromGroups(sourceBasic, sourceAdvanced);
  }
}

function renderComponentCard(item) {
  return `
    <article class="component-card">
      <div class="component-card-head">
        <strong>${item.name}</strong>
        <span>${item.tags[0]}</span>
      </div>
      <div class="component-preview" aria-label="${item.name} 预览">
        ${renderComponentPreview(componentPreviewName(item), item)}
      </div>
      <p>${item.desc}</p>
      <div class="tag-row">${item.tags.map((tag) => `<span class="tag">${tag}</span>`).join("")}</div>
    </article>
  `;
}

function renderComponentFallbackPreview(item) {
  const category = item?.category || item?.tags?.[0] || "基础组件";
  const title = item?.name || "组件";
  const source = item?.source || item?.tags?.[1] || "Tinper";
  const previews = {
    基础组件: `
      <div class="preview-form-mini">
        <label><span>${title.split(" ")[0]}</span><input class="wui-input md wui-input-md" value="标准录入态" /></label>
        <div class="preview-inline"><button class="wui-button wui-button-primary">确定</button><button class="wui-button wui-button-default">取消</button></div>
      </div>
    `,
    高级组件: `
      <div class="preview-table pro">
        <div><b>${title.split(" ")[0]}</b><b>状态</b><b>来源</b></div>
        <div><span>业务对象</span><span>可用</span><span>${source}</span></div>
        <div><span>标准页面</span><span>已配置</span><span>BIP</span></div>
      </div>
    `,
    布局导航: `
      <div class="preview-layout-fallback">
        <header>${title.split(" ")[0]}</header>
        <main><span></span><span></span><span></span></main>
      </div>
    `,
    数据展示: `
      <div class="preview-table">
        <div><b>名称</b><b>数量</b><b>状态</b></div>
        <div><span>${title.split(" ")[0]}</span><span>24</span><span>正常</span></div>
        <div><span>标准数据</span><span>8</span><span>启用</span></div>
      </div>
    `,
    反馈提示: `
      <div class="preview-feedback-fallback">
        <strong>${title.split(" ")[0]}</strong>
        <p>操作已完成，请继续处理后续业务。</p>
        <button class="wui-button wui-button-primary">知道了</button>
      </div>
    `,
    业务组件: `
      <div class="preview-ref">
        <input class="wui-input md wui-input-md" value="${title.split(" ")[0]}" />
        <div><span>组件来源</span><span>${source}</span></div>
      </div>
    `,
  };
  return previews[category] || previews.基础组件;
}

function renderComponentPreview(name, item) {
  const previews = {
    Button: `
      <div class="preview-inline">
        <button class="wui-button wui-button-primary">新增</button>
        <button class="wui-button wui-button-default">提交</button>
        <button class="wui-button wui-button-text wui-button-link">查看</button>
      </div>
    `,
    Input: `
      <div class="preview-form-mini">
        <label><span>客户</span><input class="wui-input md wui-input-md" value="云领集团" /></label>
        <label><span>备注</span><input class="wui-input md wui-input-md" placeholder="请输入" /></label>
      </div>
    `,
    Select: `
      <div class="preview-select-real">
        <span>业务状态</span>
        <button>待审批<i>⌄</i></button>
      </div>
    `,
    Radio: `
      <div class="preview-radio-real">
        <label><i class="checked"></i><span>是</span></label>
        <label><i></i><span>否</span></label>
      </div>
    `,
    Switch: `
      <div class="preview-switch-row">
        <span>展示 PTO 子件</span>
        <button class="wui-switch wui-switch-span count-item"><span></span></button>
      </div>
    `,
    Tabs: `
      <div class="preview-tabs">
        <span class="active">基本信息</span>
        <span>订单明细</span>
        <span>附件</span>
      </div>
    `,
    Table: `
      <div class="preview-table">
        <div><b>单据编号</b><b>状态</b><b>金额</b></div>
        <div><span>SO-001</span><span>待审批</span><span>24,680</span></div>
        <div><span>SO-002</span><span>已生效</span><span>8,930</span></div>
      </div>
    `,
    DatePicker: `
      <div class="preview-date">
        <input class="wui-input md wui-input-md" value="2026-05-20" />
        <span>～</span>
        <input class="wui-input md wui-input-md" value="2026-05-27" />
      </div>
    `,
    Upload: `
      <div class="preview-upload">
        <button class="wui-button wui-button-default">上传附件</button>
        <span>合同.pdf</span>
      </div>
    `,
    Empty: `
      <div class="preview-empty">
        <div class="wui-empty"><div class="wui-empty-description">暂时没有数据哦~</div></div>
      </div>
    `,
    SearchForm: `
      <div class="preview-search-form">
        <label><span>业务员</span><input class="wui-input md wui-input-md" /></label>
        <label><span>单据日期</span><input class="wui-input md wui-input-md" value="2026-05-20" /></label>
        <button class="wui-button wui-button-primary">查询</button>
      </div>
    `,
    DataTable: `
      <div class="preview-table pro">
        <div><b>销售订单编号</b><b>客户</b><b>状态</b></div>
        <div><span>XSDD26052000005</span><span>云领集团</span><span>草稿</span></div>
        <div><span>XSDD26052000006</span><span>华东制造</span><span>审批中</span></div>
      </div>
    `,
    DataForm: `
      <div class="preview-form-mini two">
        <label><span>销售组织</span><input class="wui-input md wui-input-md" value="云领集团" /></label>
        <label><span>交易类型</span><input class="wui-input md wui-input-md" value="SO00" /></label>
        <label><span>客户</span><input class="wui-input md wui-input-md" placeholder="请选择" /></label>
        <label><span>币种</span><input class="wui-input md wui-input-md" value="CNY" /></label>
      </div>
    `,
    EditTable: `
      <div class="preview-table editable">
        <div><b>商品编码</b><b>数量</b><b>含税单价</b></div>
        <div><input value="MAT-1001" /><input value="10" /><input value="52.00" /></div>
      </div>
    `,
    RefTable: `
      <div class="preview-ref">
        <input class="wui-input md wui-input-md" value="华东制造有限公司" />
        <div><span>客户编码</span><span>CUST-001</span></div>
      </div>
    `,
    InputSelect: `
      <div class="preview-select">
        <span>人员</span>
        <button class="wui-button wui-button-default">张明 <b>⌄</b></button>
      </div>
    `,
    GroupCascader: `
      <div class="preview-cascader-real">
        <button>销售管理 / 销售订单<i>⌄</i></button>
        <div><span>销售管理</span><span>销售订单</span></div>
      </div>
    `,
    PageGuide: `
      <div class="preview-guide-card">
        <strong>审批意见升级了</strong>
        <p>新增附言、附件与业务说明</p>
        <button class="wui-button wui-button-primary">查看引导</button>
      </div>
    `,
    StepGuide: `
      <div class="preview-step-guide">
        <span>1 新建</span><span>2 填写</span><span>3 提交</span>
      </div>
    `,
    ProConfigProvider: `
      <div class="preview-config">
        <span>size: md</span>
        <span>locale: zh_CN</span>
        <span>browser: true</span>
      </div>
    `,
  };
  const aliasPreviews = {
    Dropdown: `
      <div class="preview-dropdown" data-preview-dropdown>
        <button class="wui-button wui-button-primary" type="button">新增</button>
        <button class="wui-button wui-button-primary dropdown-caret" type="button" aria-label="展开下拉菜单">⌄</button>
        <div class="preview-dropdown-menu">
          <span>复制新增</span>
          <span>导入</span>
          <span>批量维护</span>
        </div>
      </div>
    `,
    ButtonGroup: `<div class="preview-inline"><button class="wui-button wui-button-primary">新增</button><button class="wui-button wui-button-default">提交</button><button class="wui-button wui-button-default">审核</button></div>`,
    Breadcrumb: `<div class="preview-breadcrumb"><span>首页</span><b>/</b><span>采购管理</span><b>/</b><span>采购订单</span></div>`,
    Menu: `<div class="preview-menu"><span class="active">采购订单</span><span>供应商档案</span><span>价格协议</span></div>`,
    Pagination: `<div class="preview-pagination-real"><button disabled>‹</button><button class="active">1</button><button>2</button><button>3</button><button>›</button><span>共 60 条</span></div>`,
    Steps: `<div class="preview-steps-real"><span class="done">开立</span><span class="active">审批</span><span>完成</span></div>`,
    Anchor: `<div class="preview-menu"><span class="active">基本信息</span><span>业务信息</span><span>附件</span></div>`,
    Affix: `<div class="preview-card-mini"><strong>固定操作区</strong><button class="wui-button wui-button-primary">保存</button></div>`,
    BackTop: `<div class="preview-backtop-mini"><span>页面内容</span><button>↑</button></div>`,
    Space: `<div class="preview-inline"><button class="wui-button wui-button-default">取消</button><button class="wui-button wui-button-primary">确定</button></div>`,
    Divider: `
      <div class="preview-divider-real">
        <span>基本信息</span>
        <i></i>
        <span>明细信息</span>
      </div>
    `,
    Layout: `<div class="preview-layout-fallback"><header>Header</header><main><span></span><span></span><span></span></main></div>`,
    Tree: `<div class="preview-tree-real"><p>▾ 销售管理</p><p class="indent active">销售订单</p><p class="indent">销售发票</p></div>`,
    TreeSelect: `<div class="preview-select-real"><span>所属组织</span><button>销售订单<i>⌄</i></button></div>`,
    Transfer: `<div class="preview-transfer-real"><div><b>可选</b><span>字段 1</span><span>字段 2</span></div><button>›</button><div><b>已选</b><span>字段 3</span></div></div>`,
    TableTransfer: `<div class="preview-transfer-real"><div><b>物料列表</b><span>物料 A</span><span>物料 B</span></div><button>›</button><div><b>已选物料</b><span>物料 C</span></div></div>`,
    Tag: `<div class="preview-tag-list"><span>默认</span><span class="success">已生效</span><span class="warning">待审批</span></div>`,
    Timeline: `<div class="preview-timeline-real"><p><b></b>提交</p><p><b></b>审核</p></div>`,
    Avatar: `<div class="preview-avatar-badge"><i>李</i><span>采购员 李明</span></div>`,
    Badge: `<div class="preview-avatar-badge"><i>审</i><em>6</em><span>待办审批</span></div>`,
    Card: `<div class="preview-card-mini"><strong>供应商信息</strong><span>浙江云采供应链有限公司</span></div>`,
    Calendar: `<div class="preview-table"><div><b>一</b><b>二</b><b>三</b></div><div><span>21</span><span>22</span><span>23</span></div></div>`,
    Carousel: `<div class="preview-carousel-mini"><div>流程 1</div><span class="active"></span><span></span></div>`,
    Collapse: `
      <div class="preview-collapse-mini" data-preview-collapse>
        <button class="collapse-head active" type="button"><i>⌄</i><span>基本信息</span></button>
        <div class="collapse-panel">供应商、采购组织、业务日期</div>
        <button class="collapse-head" type="button"><i>›</i><span>更多信息</span></button>
        <div class="collapse-panel" hidden>附件、备注、审批信息</div>
      </div>
    `,
    Image: `<div class="preview-card-mini"><span class="preview-image-box"></span><strong>附件预览</strong></div>`,
    List: `<div class="preview-ref"><div><span>采购订单</span><span>待审批</span></div><div><span>采购合同</span><span>已生效</span></div></div>`,
    Progress: `<div class="preview-progress-mini"><span><i style="width:68%"></i></span><b>68%</b></div>`,
    Typography: `<div class="preview-card-mini"><strong>采购订单详情</strong><span>标准正文与辅助说明</span></div>`,
    Alert: `<div class="preview-alert-mini">请检查必填字段后再提交。</div>`,
    Message: `<div class="preview-inline"><button class="wui-button wui-button-default">保存成功</button></div>`,
    Notification: `<div class="preview-inline"><button class="wui-button wui-button-default">通知</button></div>`,
    ErrorMessage: `<div class="preview-error-real">字段校验未通过</div>`,
    Modal: `<div class="preview-inline"><button class="wui-button wui-button-default">打开模态框</button></div>`,
    Drawer: `<div class="preview-inline"><button class="wui-button wui-button-default">打开抽屉</button></div>`,
    Popconfirm: `<div class="preview-inline"><button class="wui-button wui-button-default">删除</button></div>`,
    Popover: `<div class="preview-inline"><button class="wui-button wui-button-default">查看</button></div>`,
    Tooltip: `<div class="preview-inline"><button class="wui-button wui-button-default">悬停</button></div>`,
    Skeleton: `<div class="preview-skeleton-mini"><i></i><i></i><i></i></div>`,
    Spin: `<div class="preview-spin-mini"><i></i><span>加载中</span></div>`,
    AutoComplete: `<div class="preview-ref"><input class="wui-input md wui-input-md" value="供应商" /><div><span>供应商A</span><span>供应商B</span></div></div>`,
    Cascader: previews.GroupCascader,
    Checkbox: `<div class="preview-inline"><label><input type="checkbox" checked /> 启用</label><label><input type="checkbox" /> 默认</label></div>`,
    ColorPicker: `<div class="preview-tag-list"><span style="background:#e60012;color:#fff;">主色</span><span style="background:#1677ff;color:#fff;">信息</span></div>`,
    Form: previews.DataForm,
    InputGroup: `<div class="preview-date"><input class="wui-input md wui-input-md" value="采购" /><button class="wui-button wui-button-default">搜索</button></div>`,
    InputNumber: `<div class="preview-select"><span>数量</span><input class="wui-input md wui-input-md" value="128" /></div>`,
    Rate: `<div class="preview-rate-mini">★★★★★</div>`,
    Slider: `<div class="preview-slider-real"><span><i style="width:40%"></i><b></b></span></div>`,
    TimePicker: `<div class="preview-select-real"><span>时间</span><button>09:30:00<i>⌄</i></button></div>`,
    SvgIcon: `<div class="preview-inline"><button class="wui-button wui-button-default">⚙</button><button class="wui-button wui-button-default">＋</button><button class="wui-button wui-button-default">⌕</button></div>`,
    Icon: `<div class="preview-inline"><button class="wui-button wui-button-default">⚙</button><button class="wui-button wui-button-default">＋</button><button class="wui-button wui-button-default">⌕</button></div>`,
    ConfigProvider: previews.ProConfigProvider,
    Link: `<div class="preview-inline"><a class="table-link">查看详情</a><a class="table-link">打开单据</a></div>`,
    Email: `<div class="preview-form-mini"><label><span>邮箱</span><input class="wui-input md wui-input-md" value="buyer@yonyou.com" /></label></div>`,
    Phone: `<div class="preview-form-mini"><label><span>电话</span><input class="wui-input md wui-input-md" value="0571-88886666" /></label></div>`,
    Mobile: `<div class="preview-form-mini"><label><span>手机</span><input class="wui-input md wui-input-md" value="13800000000" /></label></div>`,
    Identity: `<div class="preview-form-mini"><label><span>证件</span><input class="wui-input md wui-input-md" value="3301********0018" /></label></div>`,
    InputMultilang: `<div class="preview-form-mini"><label><span>多语</span><input class="wui-input md wui-input-md" value="采购订单 / PO" /></label></div>`,
    Editor: `<div class="preview-card-mini"><strong>富文本编辑区</strong><span>支持格式化业务说明</span></div>`,
    Clipboard: `<div class="preview-inline"><button class="wui-button wui-button-default">复制单号</button><span>PO20260523001</span></div>`,
    Locale: `<div class="preview-config"><span>zh_CN</span><span>en_US</span><span>多语切换</span></div>`,
    LeftMenu: `<div class="preview-menu vertical"><span class="active">采购订单</span><span>供应商</span><span>物料</span></div>`,
  };
  return previews[name] || aliasPreviews[name] || renderComponentFallbackPreview(item);
}

function bindComponentPreviewInteractions(root = document) {
  if (!root || root.dataset.previewInteractions === "bound") return;
  root.dataset.previewInteractions = "bound";

  root.addEventListener("click", (event) => {
    const dropdownButton = event.target.closest("[data-preview-dropdown] > button");
    if (dropdownButton) {
      const dropdown = dropdownButton.closest("[data-preview-dropdown]");
      dropdown.classList.toggle("open");
      return;
    }

    const collapseHead = event.target.closest("[data-preview-collapse] .collapse-head");
    if (collapseHead) {
      const panel = collapseHead.nextElementSibling;
      const open = collapseHead.classList.toggle("active");
      collapseHead.querySelector("i").textContent = open ? "⌄" : "›";
      if (panel) panel.hidden = !open;
      return;
    }

    const tab = event.target.closest(".preview-tabs span");
    if (tab) {
      tab.parentElement.querySelectorAll("span").forEach((item) => item.classList.toggle("active", item === tab));
      return;
    }

    const switchButton = event.target.closest(".preview-switch-row .wui-switch");
    if (switchButton) {
      switchButton.classList.toggle("active");
    }
  });
}

function renderStandardComponentLab() {
  const mount = document.querySelector("#standardComponentLab");
  if (!mount) return;
  mount.classList.add("standard-lab-ready");
  mount.innerHTML = `
    <div class="standard-lab">
      <article class="standard-specimen">
        <header><strong>Button / DropdownButton</strong><span>实际 class: wui-button</span></header>
        <div class="specimen-row">
          <button class="wui-button wui-button-primary"><span class="wui-button-text-wrap">新增</span></button>
          <button class="wui-button wui-button-default"><span class="wui-button-text-wrap">提交</span></button>
          <button class="wui-button wui-button-dark"><span class="wui-button-text-wrap">保存并新增</span></button>
          <button class="wui-button wui-button-secondary"><span class="wui-button-text-wrap">取消</span></button>
          <button class="wui-button wui-button-text wui-button-sm wui-button-link"><span class="wui-button-text-wrap">复制</span></button>
        </div>
        <div class="specimen-row">
          <div class="wui-button-group wui-dropdown-button ToolBar_isAddButton">
            <button class="wui-button wui-dropdown-button-left wui-button-primary wui-button-has-max-width">
              <span class="wui-button-text-wrap">新增</span>
            </button>
            <button class="wui-button wui-dropdown-button-right wui-button-primary wui-button-icon-only">⌄</button>
          </div>
          <button class="wui-button wui-dropdown-trigger wui-dropdown-button toolbar-m-l-r wui-dropdown-button-no-line wui-button-default wui-button-has-max-width wui-button-icon-cls">
            <span class="wui-button-text-wrap">更多</span><span class="std-caret">⌄</span>
          </button>
          <button class="wui-button gscm-toolbar-setting-icon_QSAp5 button-only-icon">⚙</button>
        </div>
      </article>

      <article class="standard-specimen">
        <header><strong>Input / Select / Radio</strong><span>实际高度: md 28px, xs 22px</span></header>
        <div class="specimen-form-row">
          <label class="std-form-item"><span>销售组织</span><input class="wui-input md wui-input-md" value="云领集团" /></label>
          <label class="std-form-item"><span>业务员</span><input class="wui-input md wui-input-md" placeholder="请选择" /></label>
          <label class="std-form-item"><span>单据日期</span><input class="wui-input md wui-input-prefix-suffix" value="2026-05-14 ～ 2026-05-20" /></label>
          <label class="std-form-item"><span>跳至</span><input class="wui-input xs page_jump_value wui-input-xs" /></label>
        </div>
        <div class="specimen-row">
          <label class="wui-radio-wrapper"><span class="wui-radio"><input type="radio" checked /></span><span class="wui-radio-label">表头</span></label>
          <label class="wui-radio-wrapper"><span class="wui-radio"><input type="radio" /></span><span class="wui-radio-label">表头＋明细</span></label>
          <button class="wui-switch wui-switch-span count-item"><span></span></button>
        </div>
      </article>

      <article class="standard-specimen wide">
        <header><strong>SearchForm / FilterBar</strong><span>实际 class: new-filter-container + as-searchForm</span></header>
        <div class="new-filter-container std-filter">
          <div class="fix-filter-direction-container">
            <label class="std-form-item"><span>业务员</span><input class="wui-input md wui-input-md" /></label>
            <div class="std-filter-line">
              <span>业务状态</span>
              <b>全部</b><b>待审批</b><b>审批中</b><b>执行中</b><b>待收款</b>
            </div>
          </div>
          <div class="as-dataForm false as-searchForm std-selected">
            <span>已选条件:</span>
            <em>单据日期:2026-05-14 ～ 2026-05-20</em>
            <em>展示PTO子件:否</em>
          </div>
        </div>
      </article>

      <article class="standard-specimen wide">
        <header><strong>Toolbar / CollapseBar</strong><span>列表与单据共用操作层</span></header>
        <div class="areaass-toolbar std-area-toolbar">
          <div></div>
          <div class="yyreport-collapse-content yyreport-collapse-down">展开数据区</div>
        </div>
        <div class="rpt-toolbar std-toolbar">
          <div class="toolbar-item-box">
            <div class="wui-button-group toolbar_group">
              <div class="wui-button-group wui-dropdown-button ToolBar_isAddButton">
                <button class="wui-button wui-dropdown-button-left wui-button-primary wui-button-has-max-width">新增</button>
                <button class="wui-button wui-dropdown-button-right wui-button-primary wui-button-icon-only">⌄</button>
              </div>
            </div>
            <div class="wui-button-group toolbar_group">
              <button class="wui-button wui-dropdown-button-left wui-button-default wui-button-has-max-width">提交</button>
              <button class="wui-button wui-dropdown-button-left wui-button-default wui-button-has-max-width">审核</button>
            </div>
            <button class="wui-button wui-button-default">下推</button>
            <button class="wui-button wui-button-default">打印</button>
            <button class="wui-button wui-dropdown-trigger wui-dropdown-button toolbar-m-l-r wui-dropdown-button-no-line wui-button-default wui-button-has-max-width wui-button-icon-cls">更多</button>
          </div>
        </div>
      </article>

      <article class="standard-specimen wide">
        <header><strong>Meta Table / Empty</strong><span>实际 class: meta-table + fixedDataTable*</span></header>
        <div class="meta-table standard meta-table-hover listTable textareaTable readOnlyTable voucher_orderlist_grid horizontal-scroll-container std-meta-table">
          <div class="fixedDataTableRowLayout_main public_fixedDataTableRow_main fixedDataTableLayout_header public_fixedDataTable_header">
            <div class="headerName line-number">序号</div>
            <div class="fixedDataTableCellLayout_wrap1 public_fixedDataTableCell_wrap1 headerName"><span class="textCol table-header-name sort-header checkboxunselect">销售订单编号</span></div>
            <div class="fixedDataTableCellLayout_wrap1 public_fixedDataTableCell_wrap1 headerName"><span class="textCol table-header-name sort-header checkboxunselect">采购订单数量</span></div>
            <div class="fixedDataTableCellLayout_wrap1 public_fixedDataTableCell_wrap1 headerName"><span class="textCol table-header-name sort-header checkboxunselect">是否计划</span></div>
            <div class="fixedDataTableCellLayout_wrap1 public_fixedDataTableCell_wrap1 headerName"><span class="textCol table-header-name sort-header checkboxunselect"><i class="headerNameTips">*</i>商品编码</span></div>
          </div>
          <div class="std-table-row"><span>1</span><a>XSDD26052000005</a><span>10</span><span>否</span><span>MAT-1001</span></div>
          <div class="tableNodata--a77cc"><div class="wui-empty"><div class="wui-empty-description">暂时没有数据哦~</div></div></div>
        </div>
      </article>

      <article class="standard-specimen wide">
        <header><strong>DataForm / Bill Form</strong><span>实际 class: wui-form-horizontal + metadata container</span></header>
        <div class="wui-form wui-form-horizontal wui-form-md std-bill-form">
          <label class="std-form-item"><span>销售组织</span><input class="wui-input md wui-input-md" value="云领集团" /></label>
          <label class="std-form-item"><span>交易类型</span><input class="wui-input md wui-input-md" value="SO00" /></label>
          <label class="std-form-item"><span>业务类型</span><input class="wui-input md wui-input-md" value="普通销售" /></label>
          <label class="std-form-item"><span>单据日期</span><input class="wui-input md wui-input-md" value="2026-05-20" /></label>
          <label class="std-form-item"><span>客户</span><input class="wui-input md wui-input-md" placeholder="请选择" /></label>
          <label class="std-form-item"><span>销售部门</span><input class="wui-input md wui-input-md" placeholder="请选择" /></label>
          <label class="std-form-item"><span>单据状态</span><span class="std-readonly">草稿</span></label>
          <label class="std-form-item"><span>币种</span><input class="wui-input md wui-input-md" value="CNY" /></label>
        </div>
      </article>

      <article class="standard-specimen wide">
        <header><strong>Bottom Toolbar / Assistant</strong><span>单据编辑态固定操作与右侧助手</span></header>
        <div class="std-two-column">
          <div>
            <div class="yonRowFlex yonRowFlex-end btn-toolbar-bottom btn-group-bottom bottom-toolbar std-bottom-toolbar">
              <button class="wui-button yb-btn toolbar-m-l-r btnAbandon mdf-button wui-button-secondary wui-button-default">取消</button>
              <button class="wui-button yb-btn toolbar-m-l-r btnSavedDraft mdf-button wui-button-dark wui-button-default">保存为草稿</button>
              <button class="wui-button yb-btn toolbar-m-l-r btnSaveAndAdd mdf-button wui-button-dark wui-button-default">保存并新增</button>
              <button class="wui-button yb-btn toolbar-m-l-r btnSave mdf-button wui-button-primary wui-button-default">保存</button>
            </div>
          </div>
          <aside class="std-assistant">
            <div class="lineTabsMenu lineTabsMenuContainer--f6075 browse-two-tabs-default-bg"><b>业务助手</b><span>协作</span><span>智能审核</span></div>
            <div class="YXCBizHelper_BorderContainer"><strong>信用耗用</strong><p>余额比例 0.00%</p><p>订单应收 --</p></div>
          </aside>
        </div>
      </article>
    </div>
  `;
}

/* ===== SearchForm 查询表单 ===== */
/* ===== SearchForm：完全使用 tinper-next.css，不加多余 inline ===== */
function renderSearchForm() {
  return `
    <div class="as-dataForm false as-searchForm" style="width:100%;padding-bottom:10px;">
      <form class="wui-form wui-form-horizontal wui-form-md">
        <div class="as-searchForm-wrapper">
          <div class="wui-row" style="row-gap:0;width:100%;">
            <div class="wui-col-12 wui-col">
              <div class="wui-row wui-form-item wui-form-item-md as-dataForm-item" style="row-gap:0;">
                <div class="wui-col wui-form-item-label wui-form-item-label-wrap" style="width:90px;flex:0 0 auto;">
                  <label class="wui-form-item-no-colon">单据编号</label>
                </div>
                <div class="wui-col wui-form-item-control" style="flex:1 1 auto;width:calc(100% - 90px);max-width:calc(100% - 90px);">
                  <div class="wui-form-item-control-input">
                    <div class="wui-form-item-control-input-content">
                      <div class="wui-input-affix-wrapper wui-input-affix-wrapper-md">
                        <input class="wui-input md" placeholder="" type="text" value="" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="wui-col-12 wui-col">
              <div class="wui-row wui-form-item wui-form-item-md as-dataForm-item" style="row-gap:0;">
                <div class="wui-col wui-form-item-label wui-form-item-label-wrap" style="width:90px;flex:0 0 auto;">
                  <label class="wui-form-item-no-colon">供应商</label>
                </div>
                <div class="wui-col wui-form-item-control" style="flex:1 1 auto;width:calc(100% - 90px);max-width:calc(100% - 90px);">
                  <div class="wui-form-item-control-input">
                    <div class="wui-form-item-control-input-content">
                      <div class="wui-input-affix-wrapper wui-input-affix-wrapper-md">
                        <input class="wui-input md" placeholder="" type="text" value="" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="wui-col-12 wui-col">
              <div class="wui-row wui-form-item wui-form-item-md as-dataForm-item" style="row-gap:0;">
                <div class="wui-col wui-form-item-label wui-form-item-label-wrap" style="width:90px;flex:0 0 auto;">
                  <label class="wui-form-item-no-colon">入库日期</label>
                </div>
                <div class="wui-col wui-form-item-control" style="flex:1 1 auto;width:calc(100% - 90px);max-width:calc(100% - 90px);">
                  <div class="wui-form-item-control-input">
                    <div class="wui-form-item-control-input-content" style="display:flex;gap:6px;align-items:center;">
                      <div class="wui-input-affix-wrapper wui-input-affix-wrapper-md" style="flex:1;">
                        <input class="wui-input md" placeholder="开始日期" type="text" value="2026-05-01" />
                      </div>
                      <span style="color:#999;">—</span>
                      <div class="wui-input-affix-wrapper wui-input-affix-wrapper-md" style="flex:1;">
                        <input class="wui-input md" placeholder="结束日期" type="text" value="2026-05-20" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="wui-col-12 wui-col">
              <div class="wui-row wui-form-item wui-form-item-md as-dataForm-item" style="row-gap:0;">
                <div class="wui-col wui-form-item-label wui-form-item-label-wrap" style="width:90px;flex:0 0 auto;">
                  <label class="wui-form-item-no-colon">状态</label>
                </div>
                <div class="wui-col wui-form-item-control" style="flex:1 1 auto;width:calc(100% - 90px);max-width:calc(100% - 90px);">
                  <div class="wui-form-item-control-input">
                    <div class="wui-form-item-control-input-content">
                      <div class="wui-select wui-select-md wui-select-single wui-select-show-arrow" style="width:100%;">
                        <div class="wui-select-selector">
                          <span class="wui-select-selection-item">全部</span>
                        </div>
                        <span class="wui-select-arrow"><span class="wui-select-suffix">▼</span></span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="wui-col-12 wui-col">
              <div class="wui-row wui-form-item wui-form-item-md as-dataForm-item" style="row-gap:0;">
                <div class="wui-col wui-form-item-label wui-form-item-label-wrap" style="width:90px;flex:0 0 auto;">
                  <label class="wui-form-item-no-colon">仓库</label>
                </div>
                <div class="wui-col wui-form-item-control" style="flex:1 1 auto;width:calc(100% - 90px);max-width:calc(100% - 90px);">
                  <div class="wui-form-item-control-input">
                    <div class="wui-form-item-control-input-content">
                      <div class="wui-select wui-select-md wui-select-single wui-select-show-arrow" style="width:100%;">
                        <div class="wui-select-selector">
                          <span class="wui-select-selection-item">全部</span>
                        </div>
                        <span class="wui-select-arrow"><span class="wui-select-suffix">▼</span></span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="wui-col-12 wui-col">
              <div class="wui-row wui-form-item wui-form-item-md as-dataForm-item" style="row-gap:0;">
                <div class="wui-col wui-form-item-label wui-form-item-label-wrap" style="width:90px;flex:0 0 auto;">
                  <label class="wui-form-item-no-colon">物料编码</label>
                </div>
                <div class="wui-col wui-form-item-control" style="flex:1 1 auto;width:calc(100% - 90px);max-width:calc(100% - 90px);">
                  <div class="wui-form-item-control-input">
                    <div class="wui-form-item-control-input-content">
                      <div class="wui-input-affix-wrapper wui-input-affix-wrapper-md">
                        <input class="wui-input md" placeholder="" type="text" value="" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>
    </div>
  `;
}

function componentButton(text, { primary = false, dark = false, icon = "", extra = "" } = {}) {
  const classes = ["wui-button", primary ? "wui-button-primary" : "wui-button-default", dark ? "bill-btn dark" : "", extra]
    .filter(Boolean)
    .join(" ");
  return `<button type="button" class="${classes}">${icon ? `<i class="uf ${icon}"></i>` : ""}<span class="wui-button-text-wrap">${text}</span></button>`;
}

function componentIconButton(title, icon) {
  return `<button type="button" class="wui-button wui-button-text template-icon-button" title="${title}" aria-label="${title}"><i class="uf ${icon}"></i></button>`;
}

function renderTemplateSearchForm() {
  const statusItems = ["全部", "开立", "审批中", "已审核", "已关闭"]
    .map((item, index) => `<button type="button" class="tagbutton ${index === 0 ? "active" : ""}">${item}</button>`)
    .join("");
  const dateItems = ["今天", "昨天", "近7天", "近30天", "更多 v"]
    .map((item, index) => `<button type="button" class="predicate-date ${index === 3 ? "active" : ""}">${item}</button>`)
    .join("");

  return `
    <section class="as-dataForm as-searchForm template-search-form" data-component="SearchForm">
      <form class="wui-form wui-form-horizontal wui-form-md">
        <div class="wui-row">
          <div class="wui-col-12 wui-col">
            <div class="wui-row wui-form-item wui-form-item-md as-dataForm-item">
              <div class="wui-col wui-form-item-label wui-form-item-label-wrap"><label>单据状态</label></div>
              <div class="wui-col wui-form-item-control"><div class="tagbutton-group">${statusItems}</div></div>
            </div>
          </div>
          <div class="wui-col-12 wui-col">
            <div class="wui-row wui-form-item wui-form-item-md as-dataForm-item">
              <div class="wui-col wui-form-item-label wui-form-item-label-wrap"><label>单据日期</label></div>
              <div class="wui-col wui-form-item-control"><div class="predicate-datepicker">${dateItems}</div></div>
            </div>
          </div>
          <div class="wui-col-12 wui-col">
            <div class="wui-row wui-form-item wui-form-item-md as-dataForm-item">
              <div class="wui-col wui-form-item-label wui-form-item-label-wrap"><label>供应商</label></div>
              <div class="wui-col wui-form-item-control"><div class="wui-input-affix-wrapper wui-input-affix-wrapper-md"><input class="wui-input md" placeholder="供应商名称/编码" /></div></div>
            </div>
          </div>
          <div class="wui-col-12 wui-col">
            <div class="wui-row wui-form-item wui-form-item-md as-dataForm-item">
              <div class="wui-col wui-form-item-label wui-form-item-label-wrap"><label>物料</label></div>
              <div class="wui-col wui-form-item-control"><div class="wui-input-affix-wrapper wui-input-affix-wrapper-md"><input class="wui-input md" placeholder="物料编码/名称" /></div></div>
            </div>
          </div>
        </div>
        <div class="template-search-actions">
          ${componentButton("重置")}
          ${componentButton("查询", { primary: true })}
          <button type="button" class="wui-button wui-button-link"><span class="wui-button-text-wrap">展开</span></button>
        </div>
      </form>
      <div class="as-selected-conditions"><span>已选条件：</span><b>近30天</b><b>开立</b></div>
    </section>
  `;
}

function renderListToolbar() {
  return `
    <div class="template-standard-toolbar" data-component="DataTable.renderToolBar">
      <div class="toolbar-button-groups">
        <span class="toolbar-group create">${componentButton("新增", { primary: true })}</span>
        <span class="toolbar-group">${componentButton("提交")}${componentButton("审核")}</span>
        <span class="toolbar-group">${componentButton("下推")}</span>
        <span class="toolbar-group joined">${componentButton("打印")}${componentButton("导出")}${componentButton("导入")}</span>
        <span class="toolbar-group">${componentButton("删除")}</span>
      </div>
      <div class="toolbar-common-actions">
        ${componentIconButton("切换卡片列表", "uf-list-s-o")}
        ${componentIconButton("列设置", "uf-settings")}
        ${componentIconButton("刷新当前列表", "uf-refresh")}
      </div>
    </div>
  `;
}

function tableCell(column, value) {
  if (column.type === "checkbox") return `<td class="wui-table-body-cell align-center"><input type="checkbox" /></td>`;
  if (column.type === "link") {
    return value.includes("<")
      ? `<td class="wui-table-body-cell">${value}</td>`
      : `<td class="wui-table-body-cell"><a class="table-link">${value}</a></td>`;
  }
  if (column.type === "status") {
    const stateMap = {
      开立: "cyanstate",
      待审批: "orangestate",
      审批中: "bluestate",
      已审核: "greenstate",
      已关闭: "graystate",
      未关闭: "graystate",
    };
    return `<td class="wui-table-body-cell"><span class="status-tag ${stateMap[value] || column.state || "cyanstate"}">${value}</span></td>`;
  }
  if (column.type === "operation") return `<td class="wui-table-body-cell col-ops">${value}</td>`;
  const align = column.align ? ` align-${column.align}` : "";
  return `<td class="wui-table-body-cell${align}">${value}</td>`;
}

function renderComponentTable({ columns, rows, pagination = true, selectedSummary = false, component = "DataTable" }) {
  const colgroup = columns.map((column) => `<col style="width:${column.width}px;">`).join("");
  const headers = columns
    .map((column) => `<th class="wui-table-header-cell ${column.align ? `align-${column.align}` : ""}">${column.title}</th>`)
    .join("");
  const body = rows
    .map(
      (row, rowIndex) => `
        <tr class="wui-table-row" data-row-key="${rowIndex + 1}" data-row-index="${rowIndex}">
          ${columns.map((column) => tableCell(column, row[column.key] || "")).join("")}
        </tr>`,
    )
    .join("");

  return `
    <div class="template-data-card" data-component="${component}">
      <div class="wui-table-content has-scroll-x">
        <div class="wui-table-content-inner">
          <div class="wui-table-header-box"><div class="wui-table-header">
            <table><colgroup>${colgroup}</colgroup><thead class="wui-table-thead"><tr>${headers}</tr></thead></table>
          </div></div>
          <div class="wui-table-body">
            <table><colgroup>${colgroup}</colgroup><tbody class="wui-table-tbody">${body}</tbody></table>
          </div>
        </div>
      </div>
      ${
        selectedSummary
          ? `<div class="template-selected-summary">选中小计：采购数量 <b>350</b>，含税金额 <b>440,000.00</b></div>`
          : ""
      }
      ${
        pagination
          ? `<div class="yn-pagination spec-pagination">
              <div class="pagination-left"><label><input type="checkbox" /> 已选 0 行</label></div>
              <div class="pagination-right">
                <span>共 <b>156</b> 条</span>
                <button disabled>‹</button><button class="current">1</button><button>2</button><button>3</button><span>...</span><button>8</button><button>›</button>
                <select><option>10 条/页</option></select>
                <span class="jumper">跳至 <input value="1" /> 页</span>
              </div>
            </div>`
          : ""
      }
    </div>
  `;
}

function renderDataTable() {
  const columns = [
    { key: "check", title: "", width: 40, type: "checkbox" },
    { key: "index", title: "序号", width: 46, align: "center" },
    { key: "billNo", title: "单据编号", width: 150, type: "link" },
    { key: "supplier", title: "供应商", width: 200, type: "link" },
    { key: "warehouse", title: "仓库", width: 160 },
    { key: "material", title: "物料编码", width: 150, type: "link" },
    { key: "materialName", title: "物料名称", width: 200 },
    { key: "qty", title: "数量", width: 100, align: "right" },
    { key: "amount", title: "含税金额", width: 120, align: "right" },
    { key: "date", title: "单据日期", width: 100 },
    { key: "status", title: "单据状态", width: 100, type: "status", state: "orangestate" },
    { key: "owner", title: "制单人", width: 90 },
    { key: "ops", title: "操作", width: 150, type: "operation" },
  ];
  const rows = [
    {
      check: "",
      index: "1",
      billNo: "RK-2026-0001",
      supplier: "供应商有限公司",
      warehouse: "原材料仓",
      material: "MAT-001",
      materialName: "笔记本电脑",
      qty: "50",
      amount: "250,000.00",
      date: "2026-05-01",
      status: "待审批",
      owner: "张柳昕",
      ops: '<a class="op-link">编辑</a><a class="op-link">复制</a><a class="op-link">提交</a><a class="op-link">更多</a>',
    },
    {
      check: "",
      index: "2",
      billNo: "RK-2026-0002",
      supplier: "XX科技有限公司",
      warehouse: "半成品仓",
      material: "MAT-002",
      materialName: "显示器",
      qty: "100",
      amount: "150,000.00",
      date: "2026-05-03",
      status: "已审核",
      owner: "张柳昕",
      ops: '<a class="op-link">编辑</a><a class="op-link">复制</a><a class="op-link">下推</a>',
    },
    {
      check: "",
      index: "3",
      billNo: "RK-2026-0003",
      supplier: "供应商有限公司",
      warehouse: "原材料仓",
      material: "MAT-003",
      materialName: "键盘",
      qty: "200",
      amount: "40,000.00",
      date: "2026-05-05",
      status: "开立",
      owner: "张柳昕",
      ops: '<a class="op-link">编辑</a><a class="op-link">复制</a>',
    },
  ];
  return renderComponentTable({ columns, rows, selectedSummary: true });
}

/* ===== 标准列表页 ===== */
function renderListPage() {
  return `
    <div class="mock-page template-bip-page" data-mastergo="np1190:162295">
      <div class="template-page-head">
        <div>
          <span class="page-breadcrumb">采购管理 / 采购入库</span>
          <h3 class="page-title">采购入库单</h3>
        </div>
      </div>
      ${renderTemplateSearchForm()}
      ${renderListToolbar()}
      ${renderDataTable()}
    </div>
  `;
}

function formControl(label, val, { browse = true, required = false, full = false, link = false, type = "input" } = {}) {
  const labelText = required ? `<span class="required">${label}</span>` : label;
  if (browse) {
    return `
      <label class="yn-form-item ${full ? "full" : ""}">
        <span>${labelText}</span>
        <div class="browse-value">${link ? `<a class="table-link">${val}</a>` : val}</div>
      </label>`;
  }
  const control =
    type === "textarea"
      ? `<textarea class="wui-input">${val}</textarea>`
      : `<div class="wui-input-affix-wrapper wui-input-affix-wrapper-md"><input class="wui-input md" value="${val}" /></div>`;
  return `
    <label class="yn-form-item ${full ? "full" : ""}">
      <span>${labelText}</span>
      ${control}
    </label>`;
}

function renderBillDataForm(mode = "browse") {
  const browse = mode === "browse";
  return `
    <section class="as-dataForm bill-data-form bill-section-card" data-component="DataForm" data-form-mode="${mode}">
      <div class="yn-group-title"><strong>基本信息</strong><button type="button" class="wui-button wui-button-link">收起</button></div>
      <div class="yn-form-grid data-form">
        ${formControl("交易类型", "SO00", { browse })}
        ${formControl("业务类型", "普通销售", { browse })}
        ${formControl("单据日期", "2026-05-20", { browse })}
        ${formControl("审批日期", "--", { browse })}
        ${formControl("单据编号", browse ? "XSDD26052000005" : "自动生成", { browse, link: browse })}
        ${formControl("客户", browse ? "云起科创股份有限公司" : "", { browse, link: browse, required: !browse })}
        ${formControl("伙伴", "--", { browse })}
        ${formControl("销售区域", "华北", { browse })}
        ${formControl("客户联系人", "--", { browse })}
        ${formControl("客户联系电话", "--", { browse })}
        ${formControl("销售部门", "请选择", { browse })}
        ${formControl("销售业务员", "--", { browse })}
        ${formControl("开票组织", "云领集团", { browse })}
        ${formControl("单据状态", browse ? '<span class="status-tag cyanstate">开立</span>' : "草稿", { browse })}
        ${formControl("币种", "CNY", { browse })}
        ${formControl("备注", "客户要求本周内完成审批并安排发货。", { browse, required: !browse, full: true, type: "textarea" })}
      </div>
    </section>
  `;
}

function renderAttachmentBand() {
  return `
    <div class="attachment-band" data-component="Upload">
      <strong>待签署合同文件</strong>
      ${componentButton("上传附件")}
      <button class="wui-button wui-button-link">收起</button>
      <div>拖拽或 <a>点击上传附件</a></div>
    </div>
  `;
}

function renderDetailLines(mode = "browse") {
  const browse = mode === "browse";
  const columns = [
    { key: "check", title: "", width: 40, type: "checkbox" },
    { key: "index", title: "序号", width: 46, align: "center" },
    { key: "lineNo", title: "行号", width: 46, align: "center" },
    { key: "material", title: "商品编码", width: 150, type: "link" },
    { key: "name", title: "商品名称", width: 200, type: "link" },
    { key: "unit", title: "销售单位", width: 80 },
    { key: "qty", title: "销售数量", width: 100, align: "right" },
    { key: "price", title: "含税单价", width: 80, align: "right" },
    { key: "amount", title: "含税金额", width: 120, align: "right" },
    { key: "date", title: "计划发货日期", width: 100 },
    { key: "status", title: "行关闭状态", width: 100, type: "status", state: "graystate" },
    { key: "ops", title: "操作", width: 180, type: "operation" },
  ];
  const editInput = (value = "") => `<div class="wui-input-affix-wrapper wui-input-affix-wrapper-md"><input class="wui-input md" value="${value}" /></div>`;
  const rows = [
    {
      check: "",
      index: "1",
      lineNo: "10",
      material: browse ? "MAT-1001" : editInput("MAT-1001"),
      name: browse ? "智能终端 A" : editInput("智能终端 A"),
      unit: "台",
      qty: browse ? "12" : editInput("12"),
      price: browse ? "15,000.00" : editInput("15000"),
      amount: "180,000.00",
      date: "2026-05-28",
      status: "未关闭",
      ops: browse
        ? '<a class="op-link">存量查询</a><a class="op-link">最新价查询</a><a class="op-link">取价</a>'
        : '<a class="op-link">复制</a><a class="op-link">插行</a><a class="op-link">存量查询</a><a class="op-link">删除</a>',
    },
    {
      check: "",
      index: "2",
      lineNo: "20",
      material: browse ? "MAT-2030" : editInput("MAT-2030"),
      name: browse ? "现场安装调试服务" : editInput("现场安装调试服务"),
      unit: "项",
      qty: browse ? "1" : editInput("1"),
      price: browse ? "260,000.00" : editInput("260000"),
      amount: "260,000.00",
      date: "2026-06-20",
      status: "未关闭",
      ops: browse ? '<a class="op-link">预算查询</a><a class="op-link">到货计划</a>' : '<a class="op-link">复制</a><a class="op-link">取价</a><a class="op-link">删除</a>',
    },
  ];
  return `
    <section class="yn-table-shell detail-table bill-detail" data-component="${browse ? "DataTable" : "EditTable"}">
      <div class="yn-table-toolbar detail-toolbar">
        <div class="yn-table-title"><strong>订单信息</strong><span>${browse ? "DataTable 浏览明细" : "EditTable 行内编辑"}</span></div>
        <div class="table-tools">
          ${
            browse
              ? `${componentButton("存量查询")}${componentButton("最新价查询")}${componentButton("历史价查询")}${componentIconButton("最大化", "uf-maxmize")}`
              : `${componentButton("二维")}${componentButton("扫描明细")}${componentButton("增行")}${componentButton("批改")}${componentButton("删除")}${componentButton("存量查询")}${componentButton("取价")}${componentIconButton("最大化", "uf-maxmize")}`
          }
        </div>
      </div>
      ${renderComponentTable({ columns, rows, pagination: false, component: browse ? "DataTable" : "EditTable" })}
    </section>
  `;
}

function formFields(mode = "browse") {
  return `
    ${renderBillDataForm(mode)}
    ${renderAttachmentBand()}
    ${renderDetailLines(mode)}
  `;
}

function renderBillAssistant() {
  return `
    <aside class="bill-assistant">
      <div class="assistant-tabs"><b>业务助手</b><span>协作</span><span>智能审核</span></div>
      <div class="assistant-body">
        <p>状态、审批、协同信息固定在右侧辅助区。</p>
        <div class="assistant-card">
          <strong>单据状态</strong>
          <div class="bip-status-stack">
            <span class="status-tag cyanstate">开立</span>
            <span>当前审批人：李经理</span>
          </div>
        </div>
        <div class="assistant-card">
          <strong>信用耗用</strong>
          <div class="metric-grid"><span>信用余额</span><b>--</b><span>应收金额</span><b>--</b><span>信用耗用</span><b>--</b></div>
        </div>
        <div class="assistant-card">
          <strong>审批时间轴</strong>
          <div class="bip-timeline" data-component="Timeline">
            <p><b>创建</b><span>销售员 张柳昕创建单据</span></p>
            <p><b>提交</b><span>已提交至销售经理审批</span></p>
            <p><b>当前</b><span>等待审批处理</span></p>
          </div>
        </div>
      </div>
    </aside>
  `;
}

function renderBottomToolbar(mode) {
  if (mode === "browse") {
    return `<div class="bottom-toolbar">${componentButton("返回")}${componentButton("复制行")}${componentButton("批量复制")}${componentButton("编辑", { primary: true })}</div>`;
  }
  return `<div class="bottom-toolbar">${componentButton("取消")}${componentButton("保存为模板", { dark: true })}${componentButton("保存为草稿", { dark: true })}${componentButton("保存并新增", { dark: true })}${componentButton("保存", { primary: true })}</div>`;
}

function renderBrowsePage() {
  return `
    <div class="mock-page bill-page bill-form-page" data-mastergo="941:231567">
      <div class="bill-form-main">
        <div class="bill-doc-head">
          <div><h3>XSDD26052000005<span>SO00</span></h3><em><span class="status-tag cyanstate">开立</span></em></div>
          <div class="bill-head-actions">${componentButton("模板")}${componentButton("下推")}${componentButton("打印")}${componentButton("更多")}</div>
        </div>
        <div class="mock-body">${formFields("browse")}</div>
        ${renderBottomToolbar("browse")}
      </div>
      ${renderBillAssistant()}
    </div>
  `;
}

function renderEditPage() {
  return `
    <div class="mock-page bill-page bill-form-page" data-mastergo="941:226712">
      <div class="bill-form-main">
        <div class="bill-doc-head">
          <div><h3>XSDD26052000005<span>SO00</span></h3><em>草稿</em></div>
          <div class="bill-head-actions">${componentButton("草稿")}${componentButton("模板")}${componentButton("下推")}${componentButton("更多")}</div>
        </div>
        <div class="save-hint">暂存中...</div>
        <div class="mock-body">${formFields("edit")}</div>
        ${renderBottomToolbar("edit")}
      </div>
      ${renderBillAssistant()}
    </div>
  `;
}

const templateRenderers = {
  list: renderListPage,
  browse: renderBrowsePage,
  edit: renderEditPage,
};

function renderGuidePanel() {
  return `
    <div class="guide-preview">
      <div class="guide-stage">
        <button class="btn primary guide-target guide1">查看引导</button>
        <div class="guide-target guide2"></div>
        <div class="guide-target guide3"></div>
        <div class="step-popover">
          <h4>工作汇报升级了</h4>
          <p>您可以点击这里进入写汇报页面，也可以通过快捷方式完成创建。</p>
          <div><span>1 / 3</span><button class="btn primary">下一步</button></div>
        </div>
      </div>
      <div class="page-guide-card">
        <div class="page-guide-image"></div>
        <h4>审批意见升级了</h4>
        <p>新增附言、图片说明和多页滚动介绍，适合功能升级后的首次进入提示。</p>
        <div class="guide-dots"><i></i><i></i><i></i><i></i></div>
      </div>
      <div class="config-preview">
        <strong>ProConfigProvider</strong>
        <div class="mini-pagination"><button>1</button><button>2</button><button>3</button><span>共300条</span></div>
        <span>groupCode: YS_FED_CORE-YNF-FE</span>
        <span>layout: horizontal / vertical</span>
        <div class="size-radio"><label><input type="radio" checked /> xs</label><label><input type="radio" /> sm</label><label><input type="radio" /> md</label><label><input type="radio" /> lg</label></div>
      </div>
    </div>
  `;
}

function renderFlowDetailTemplate() {
  return `
    <div class="mock-page flow-detail-page">
      <div class="flow-doc-head">
        <div>
          <span>采购管理 / 采购订单 / 详情</span>
          <h3>PO202605220018 <em>待审批</em></h3>
        </div>
        <div class="bill-head-actions"><button class="bill-btn">返回</button><button class="bill-btn">打印</button><button class="bill-btn primary">提交审批</button></div>
      </div>
      <div class="flow-layout">
        <aside class="flow-anchor">
          <a class="active">基本信息</a>
          <a>业务信息</a>
          <a>附件信息</a>
          <a>审批日志</a>
        </aside>
        <main class="flow-content">
          <section class="flow-section">
            <div class="yn-group-title"><strong>基本信息</strong><span>DataForm 浏览模式</span></div>
            <div class="yn-form-grid data-form">
              <label class="yn-form-item"><span>供应商</span><div class="browse-value">浙江云采供应链有限公司</div></label>
              <label class="yn-form-item"><span>采购组织</span><div class="browse-value">云领集团采购中心</div></label>
              <label class="yn-form-item"><span>订单金额</span><div class="browse-value">¥ 1,286,430.00</div></label>
              <label class="yn-form-item"><span>订单状态</span><div class="browse-value"><i class="status-dot"></i>待审批</div></label>
              <label class="yn-form-item full"><span>备注</span><div class="browse-value">按 MasterGo 流式详情页结构进行分区展示，字段区不新增业务组件。</div></label>
            </div>
          </section>
          <section class="flow-section">
            <div class="yn-group-title"><strong>业务信息</strong><span>Collapse 区块</span></div>
            <div class="flow-metric-grid">
              <div><span>明细行数</span><b>24</b></div>
              <div><span>已入库数量</span><b>18,400</b></div>
              <div><span>未税金额</span><b>1,138,433.63</b></div>
            </div>
          </section>
          <section class="flow-section">
            <div class="yn-group-title"><strong>附件信息</strong><span>Upload</span></div>
            <div class="flow-upload">采购合同.pdf <button class="link-btn">预览</button></div>
          </section>
          <section class="flow-section">
            <div class="yn-group-title"><strong>审批日志</strong><span>Timeline</span></div>
            <div class="flow-timeline"><p><b>创建</b> 采购员 李明 提交订单</p><p><b>审批中</b> 采购经理待处理</p></div>
          </section>
        </main>
      </div>
    </div>
  `;
}

function renderTreeListTemplate() {
  return `
    <div class="mock-page tree-list-template">
      <aside class="template-tree-pane">
        <div class="tree-pane-head"><strong>组织分类</strong><button class="bill-btn">刷新</button></div>
        <div class="tree-node active">云领集团</div>
        <div class="tree-node indent">采购中心</div>
        <div class="tree-node indent">制造事业部</div>
        <div class="tree-node indent">华东分公司</div>
        <div class="tree-node">外部协同组织</div>
      </aside>
      <main class="template-tree-main">
        <div class="tree-page-head"><div><span>组织、分类、部门驱动列表</span><h3>组织物料档案</h3></div><button class="bill-btn primary">新增档案</button></div>
        ${renderSearchForm()}
        ${renderDataTable()}
      </main>
    </div>
  `;
}

function renderTreeCardTemplate() {
  return `
    <div class="mock-page tree-card-template">
      <aside class="template-tree-pane">
        <div class="tree-pane-head"><strong>部门树</strong><button class="bill-btn">新增</button></div>
        <div class="tree-node active">采购中心</div>
        <div class="tree-node indent">计划采购部</div>
        <div class="tree-node indent">供应商管理部</div>
        <div class="tree-node indent">价格管理部</div>
      </aside>
      <main class="template-tree-main">
        <div class="tree-page-head">
          <div><span>树节点详情维护</span><h3>采购中心</h3></div>
          <div class="bill-head-actions"><button class="bill-btn">取消</button><button class="bill-btn primary">保存</button></div>
        </div>
        <section class="flow-section">
          <div class="yn-group-title"><strong>节点信息</strong><span>DataForm 编辑态/浏览态</span></div>
          <div class="yn-form-grid data-form">
            <label class="yn-form-item"><span>节点编码</span><input class="input" value="ORG-PURCHASE" /></label>
            <label class="yn-form-item"><span>节点名称</span><input class="input" value="采购中心" /></label>
            <label class="yn-form-item"><span>上级节点</span><div class="browse-value">云领集团</div></label>
            <label class="yn-form-item"><span>启用状态</span><div class="browse-value"><i class="status-dot"></i>启用</div></label>
            <label class="yn-form-item full"><span>职责说明</span><textarea>负责采购计划、供应商准入、价格协议与订单执行。</textarea></label>
          </div>
        </section>
        <section class="flow-section">
          <div class="yn-group-title"><strong>维护记录</strong><span>浏览卡片</span></div>
          <div class="flow-timeline"><p><b>2026-05-23</b> 李明 更新供应商管理职责</p><p><b>2026-05-20</b> 王芳 新增价格管理部</p></div>
        </section>
      </main>
    </div>
  `;
}

function renderTemplatePages() {
}

function bindStarterTabs() {
  const preview = document.querySelector("#starterPreview");
  const tabs = [...document.querySelectorAll(".template-tab")];
  if (!preview || !tabs.length) return;
  const update = (name) => {
    preview.innerHTML = templateRenderers[name]();
    tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.template === name));
  };
  tabs.forEach((tab) => tab.addEventListener("click", () => update(tab.dataset.template)));
  update("list");
}

function bindShowcase() {
  const view = document.querySelector("#showcaseView");
  const buttons = [...document.querySelectorAll("[data-view]")];
  if (!view || !buttons.length) return;
  const map = {
    orders: renderListPage,
    detail: renderBrowsePage,
    edit: renderEditPage,
  };
  const update = (name) => {
    view.innerHTML = map[name]();
    buttons.forEach((button) => {
      button.classList.toggle("primary", button.dataset.view === name);
    });
  };
  buttons.forEach((button) => button.addEventListener("click", () => update(button.dataset.view)));
  update("orders");
}

function renderGuidePreviewMount() {
  const mount = document.querySelector("#guidePreviewMount");
  if (mount) {
    mount.innerHTML = renderGuidePanel();
  }
}

function bindNavSpy() {
  const links = [...document.querySelectorAll(".nav a")];
  const sections = links.map((link) => document.querySelector(link.getAttribute("href"))).filter(Boolean);
  if (!sections.length || typeof IntersectionObserver === "undefined") return;
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((link) => link.classList.toggle("active", link.getAttribute("href") === `#${entry.target.id}`));
      });
    },
    { rootMargin: "-35% 0px -55% 0px" },
  );
  sections.forEach((section) => observer.observe(section));
}

const DEFAULT_DESIGN_PREVIEW_HASH = "#template-tree-list";
if (!location.hash || location.hash === "#components") {
  history.replaceState(null, "", DEFAULT_DESIGN_PREVIEW_HASH);
}

renderComponents();
renderStandardComponentLab();
renderTemplatePages();
renderGuidePreviewMount();
bindStarterTabs();
bindShowcase();
bindNavSpy();
