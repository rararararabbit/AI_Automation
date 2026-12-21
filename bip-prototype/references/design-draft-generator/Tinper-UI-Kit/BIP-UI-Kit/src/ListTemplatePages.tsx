import React, { useEffect, useMemo, useState } from "react";
import { Button, Checkbox, Icon, Input, Radio, Space, Tabs, Tag, Tree } from "@tinper/next-ui";
import { DataTable, ProConfigProvider, SearchForm } from "tne-tinpernextpro-fe";
import "./standard-runtime.css";
import shellTopNavSvg from "./assets/shell-top-nav.svg?raw";
import shellLeftNavSvg from "./assets/shell-left-nav.svg?raw";

// Keep the fixed frame self-contained in lazy chunks and standalone exports.
const shellTopNav = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shellTopNavSvg)}`;
const shellLeftNav = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shellLeftNavSvg)}`;
const jobWorkbenchGroupsOverlay = new URL("./assets/job-workbench-groups/groups-overlay.svg", import.meta.url).href;
const jobWorkbenchCollapseArrow = new URL("./assets/job-workbench-groups/collapse-arrow.svg", import.meta.url).href;
const jobWorkbenchExpenseToggleArrow = new URL(
  "./assets/job-workbench-groups/expense-toggle-arrow.svg",
  import.meta.url
).href;

type StandardOrder = {
  id: string;
  code: string;
  customer: string;
  billDate: string;
  tradeType: string;
  status: string;
  amount: number;
  supplier: string;
  sendStatus: string;
  thumb: string;
};

type Opportunity = {
  id: string;
  code: string;
  title: string;
  customer: string;
  hospital: string;
  owner: string;
  phone: string;
  status: string;
  amount: number;
  stage: string;
  dueDate: string;
};

type OpportunityLine = {
  id: string;
  lineNo: number;
  material: string;
  model: string;
  qty: number;
  price: number;
  amount: number;
  warehouse: string;
  status: string;
};

const thumbs = [
  new URL("./assets/preview-thumbs/page-35-wui-image.png", import.meta.url).href,
  new URL("./assets/preview-thumbs/page-60-wui-table.png", import.meta.url).href,
  new URL("./assets/preview-thumbs/page-09-DataTable.png", import.meta.url).href,
  new URL("./assets/preview-thumbs/page-67-wui-tree.png", import.meta.url).href
];

const fieldId = (value: string) => ({ fieldid: value } as Record<string, string>);

const money = (value: number) =>
  value.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

const rowSeed: Array<[string, string, string, string, string, number, string, string]> = [
  ["1", "CSD987654321098", "卓越信息科技", "2025-08-22", "期权交易", 600.5, "万联资源开发有限公司", "待"],
  ["2", "CSD567890123456", "金科地产集团有限公司", "2025-08-29", "期权交易", 300.75, "天成物资有限公司", "待"],
  ["3", "CSD765432109876", "宏图国际集团有限公司", "2025-08-28", "外汇交易", 300.75, "卓越商务供应链有限公司", "待"],
  ["4", "CSD123456789012", "蓝天能源集团", "2025-08-21", "期货交易", 100, "宏图进出口有限公司", "待"],
  ["5", "CSD876543210987", "宏图国际集团有限公司", "2025-08-25", "股票交易", 700, "信达供应链管理有限公司", "待"],
  ["6", "CSD123456789012", "创新电子科技", "2025-08-22", "股票交易", 400, "天成物资有限公司", "待"],
  ["7", "CSD876543210987", "智慧星科技有限公司", "2025-08-30", "普通交易", 800.25, "中创物资供应链有限公司", "待"],
  ["8", "CSD876543210987", "卓越信息科技", "2025-08-26", "股票交易", 300.75, "宏图进出口有限公司", "待"],
  ["9", "CSD234567890123", "绿源环保有限公司", "2025-08-26", "普通交易", 600.5, "信达供应链管理有限公司", "待"],
  ["10", "CSD987654321098", "智慧星科技有限公司", "2025-08-22", "贵金属交易", 800.25, "天成物资有限公司", "待"]
];

const rows: StandardOrder[] = rowSeed.map(([id, code, customer, billDate, tradeType, amount, supplier, sendStatus], index) => ({
  id,
  code,
  customer,
  billDate,
  tradeType,
  status: "开立",
  amount: Number(amount),
  supplier,
  sendStatus,
  thumb: thumbs[index % thumbs.length]
}));

const opportunities: Opportunity[] = [
  {
    id: "1",
    code: "STO323442",
    title: "海淀妇幼医疗器械采购商机",
    customer: "北斗金融有限公司",
    hospital: "海淀妇幼保健院",
    owner: "耿娴菁",
    phone: "19776918294",
    status: "开立",
    amount: 321000,
    stage: "普通销售（有发货）",
    dueDate: "2025-08-18"
  },
  {
    id: "2",
    code: "STO323443",
    title: "朝阳医院检验设备补采商机",
    customer: "金融信息科技股份有限公司",
    hospital: "朝阳医院",
    owner: "蒋光艳",
    phone: "18610293847",
    status: "跟进",
    amount: 268000,
    stage: "方案确认",
    dueDate: "2025-08-22"
  },
  {
    id: "3",
    code: "STO323444",
    title: "儿童医学中心输注设备采购",
    customer: "天眼星际仓库",
    hospital: "儿童医学中心",
    owner: "李丽丽",
    phone: "13987654321",
    status: "报价",
    amount: 186500,
    stage: "价格审批",
    dueDate: "2025-08-28"
  },
  {
    id: "4",
    code: "STO323445",
    title: "复兴门门诊智慧耗材项目",
    customer: "云领集团",
    hospital: "复兴门门诊",
    owner: "张三",
    phone: "13500001234",
    status: "暂存",
    amount: 98000,
    stage: "线索评估",
    dueDate: "2025-09-02"
  }
];

const opportunityLines: OpportunityLine[] = [
  {
    id: "l1",
    lineNo: 1,
    material: "便携式超声诊断仪",
    model: "US-Plus A12",
    qty: 2,
    price: 88000,
    amount: 176000,
    warehouse: "天眼星际仓库",
    status: "待取价"
  },
  {
    id: "l2",
    lineNo: 2,
    material: "输液工作站",
    model: "INF-WK 08",
    qty: 5,
    price: 16800,
    amount: 84000,
    warehouse: "天眼星际仓库",
    status: "已取价"
  },
  {
    id: "l3",
    lineNo: 3,
    material: "移动护理推车",
    model: "MC-300",
    qty: 3,
    price: 20333.33,
    amount: 61000,
    warehouse: "北京中心仓",
    status: "待确认"
  }
];

const treeData = [
  { title: "采购战略规划", key: "strategy-1" },
  { title: "物料采购组", key: "material-group" },
  { title: "物资采购科", key: "material-office" },
  {
    title: "供应链服务中心",
    key: "service-center",
    children: [
      { title: "供应链服务中心", key: "service-center-1" },
      { title: "采购战略规划", key: "strategy-2" },
      { title: "成本控制采购", key: "cost-control" },
      {
        title: "采购战略规划",
        key: "strategy-3",
        children: [
          { title: "资源采购处", key: "resource-office" },
          { title: "供应链服务中心", key: "service-center-2" },
          { title: "采购协调办公室", key: "coordination" }
        ]
      },
      { title: "供应链服务中心", key: "service-center-3" }
    ]
  },
  { title: "资源采购处", key: "resource-office-2" },
  { title: "成本控制采购", key: "cost-control-2" },
  { title: "采购战略规划", key: "strategy-4" }
];

export function StandardWorkbenchShell({
  activeTabLabel = "采购订单",
  children,
  tree,
  bodyClassName
}: {
  activeTabLabel?: string;
  children: React.ReactNode;
  tree?: React.ReactNode;
  bodyClassName?: string;
}) {
  return (
    <ProConfigProvider size="md" locale="zh_CN">
      <div className="bip-standard-scale-stage">
        <div className="bip-standard-scale-canvas">
          <div className="bip-standard-frame">
            <div className="bip-standard-shell-top" aria-hidden="true">
              <img className="bip-standard-shell-top-left" src={shellTopNav} alt="" />
              <div className="bip-standard-shell-top-right-slot">
                <img className="bip-standard-shell-top-right" src={shellTopNav} alt="" />
              </div>
            </div>
            <div className="bip-standard-shell-active-tab" aria-label={`当前页签：${activeTabLabel}`}>
              {activeTabLabel}
            </div>
            <div className="bip-standard-shell-left-rail" aria-hidden="true">
              <img className="bip-standard-shell-left" src={shellLeftNav} alt="" />
            </div>
            <div className={`bip-standard-body${tree ? " is-tree" : ""}${bodyClassName ? ` ${bodyClassName}` : ""}`}>
              {tree}
              <main className="bip-standard-main">{children}</main>
            </div>
          </div>
        </div>
      </div>
    </ProConfigProvider>
  );
}

function FilterBar({ withTree = false }: { withTree?: boolean }) {
  const timeOptions = withTree
    ? [
        { label: "今天", value: "today" },
        { label: "昨天", value: "yesterday" },
        { label: "近7天", value: "last7" },
        { label: "近30天", value: "last30" },
        { label: "近90天", value: "last90" }
      ]
    : [
        { label: "今天", value: "today" },
        { label: "昨天", value: "yesterday" },
        { label: "近7天", value: "last7" }
      ];
  const statusOptions = [
    { label: "开立", value: "open" },
    { label: "待发货", value: "waitSend" },
    { label: "已完成", value: "done" },
    { label: "已取消", value: "cancelled" }
  ];

  return (
    <section className="bip-standard-filter" data-component="SearchForm">
      <SearchForm
        key={withTree ? "tree-list-search-form" : "standard-list-search-form"}
        fieldid={withTree ? "tree-list-search-form" : "standard-list-search-form"}
        formLayout={3}
        labelWidth={64}
        defaultCollapsed
        collapsedNumber={1}
        showSelected
        initialValues={{
          scheme: "default",
          orderTime: "last7",
          orderStatus: ["waitSend", "done"],
          purchaseDept: "north-1"
        }}
        submitter={{
          searchConfig: { submitText: "查询", resetText: "重置" },
          render(_props: unknown, dom: React.ReactNode[]) {
            return [
              ...dom,
              <Button key="actions" fieldid="standard-list-search-actions" icon={Icon ? <Icon type="uf-3dot-h" /> : undefined} />
            ];
          }
        }}
      >
        <SearchForm.Item
          inputType="select"
          label="方案"
          name="scheme"
          fieldid="standard-list-scheme"
          options={[{ label: "默认方案", value: "default" }]}
          selectedRender={() => "默认方案"}
        />
        <SearchForm.Item
          inputType="radiogroup"
          optionType="button"
          label="订单时间"
          name="orderTime"
          fieldid="standard-list-order-time"
          options={timeOptions}
        />
        <SearchForm.Item
          inputType="checkboxgroup"
          optionType="button"
          label="订单状态"
          name="orderStatus"
          fieldid="standard-list-order-status"
          options={statusOptions}
        />
        <SearchForm.Item
          inputType="select"
          label="采购部门"
          name="purchaseDept"
          fieldid="standard-list-purchase-dept"
          options={[{ label: "华北一部", value: "north-1" }]}
          selectedRender={() => "华北一部"}
        />
      </SearchForm>
    </section>
  );
}

function TableToolbar() {
  return (
    <div className="bip-standard-table-toolbar">
      <Space>
        <Radio checked>表头</Radio>
        <Radio>表头+明细</Radio>
      </Space>
      <Space>
        <Button type="primary">新增</Button>
        {["提交", "审核", "下推", "收款", "打印", "导入", "导出", "删除"].map((item) => (
          <Button key={item}>{item}</Button>
        ))}
      </Space>
      <Space className="bip-left-list-tool-group bip-left-list-view-switch bip-standard-view-switch">
        <Button
          className="bip-left-list-tool-button is-active"
          icon={Icon ? <Icon type="uf-symlist" /> : undefined}
          aria-label="列表视图"
        />
        <Button
          className="bip-left-list-tool-button"
          icon={Icon ? <Icon type="uf-kapian" /> : undefined}
          aria-label="卡片视图"
          onClick={() => {
            window.location.hash = "template-left-table-right-card";
          }}
        />
      </Space>
    </div>
  );
}

function StandardTable() {
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>(["1"]);
  const operationItems = useMemo(
    () => [
      { key: "edit", text: "编辑" },
      { key: "copy", text: "复制" },
      { key: "more", text: "..." }
    ],
    []
  );

  return (
    <section className="bip-standard-table-panel" data-component="DataTable">
      <DataTable
        fieldid="template-standard-image-table"
        data={rows}
        rowKey="id"
        borderd
        fillSpace
        isFilterColumn
        isDragColumn
        isSort
        showSelectionFilter
        rowSelection={{
          selectedRowKeys,
          onChange: (keys: string[]) => setSelectedRowKeys(keys),
          columnWidth: 38,
          fixed: true
        }}
        renderToolBar={() => <TableToolbar />}
        pagination={{
          current: 3,
          pageSize: 50,
          total: 222,
          showSizeChanger: true,
          showQuickJumper: true,
          showTotal: (total: number) => `共${total}条`
        }}
        operationItems={operationItems}
        operationTypeProps={{ maxCount: 3 }}
      >
        <DataTable.Column dataIndex="id" title="序号" width={54} align="center" />
        <DataTable.Column dataIndex="code" title="编码" width={150} render={(value: string) => <Button type="link">{value}</Button>} />
        <DataTable.Column dataIndex="customer" title="客户" width={220} render={(value: string) => <Button type="link">{value}</Button>} />
        <DataTable.Column dataIndex="billDate" title="单据时间" width={130} />
        <DataTable.Column dataIndex="tradeType" title="交易类型" width={112} />
        <DataTable.Column dataIndex="status" title="单据状态" width={100} render={(value: string) => <Tag color="info">{value}</Tag>} />
        <DataTable.Column
          dataIndex="id"
          title="附件"
          width={84}
          render={() => (
            <Button type="link" icon={Icon ? <Icon type="uf-link" /> : undefined}>
              (5)
            </Button>
          )}
        />
        <DataTable.Column
          dataIndex="thumb"
          title="物料图片"
          width={94}
          render={(value: string) => (
            <span className="bip-standard-thumb">
              <img src={value} alt="" />
              <Button type="link">(5)</Button>
            </span>
          )}
        />
        <DataTable.Column dataIndex="amount" title="含税金额" width={110} align="right" render={(value: number) => money(value)} />
        <DataTable.Column dataIndex="supplier" title="供应商" width={220} render={(value: string) => <Button type="link">{value}</Button>} />
        <DataTable.Column dataIndex="sendStatus" title="发运" width={78} render={(value: string) => <Tag color="warning">{value}</Tag>} />
      </DataTable>
      <div className="bip-standard-summary">
        <span>小计</span>
        <span>18880.00</span>
        <span>1888.00</span>
        <span>合计</span>
        <span>18880.00</span>
        <span>1888.00</span>
      </div>
    </section>
  );
}

function ListMain({ withTree = false }: { withTree?: boolean }) {
  return (
    <>
      <FilterBar withTree={withTree} />
      <StandardTable />
    </>
  );
}

function OrgTreePane() {
  return (
    <aside className="bip-standard-tree" data-component="Tree">
      <strong>采购组织</strong>
      <Input placeholder="搜索关键词" suffix={Icon ? <Icon type="uf-search" /> : undefined} />
      <Tree treeData={treeData} defaultExpandAll />
    </aside>
  );
}

export function StandardListTemplatePage() {
  return (
    <StandardWorkbenchShell>
      <ListMain />
    </StandardWorkbenchShell>
  );
}

export function TreeListTemplatePage() {
  return (
    <StandardWorkbenchShell tree={<OrgTreePane />}>
      <ListMain withTree />
    </StandardWorkbenchShell>
  );
}

type JobWorkbenchRow = {
  id: string;
  billDate: string;
  orderCode: string;
  tradeType: string;
  supplier: string;
  buyer: string;
  materialCode: string;
  materialName: string;
  unit: string;
  quantity: string;
  untaxedPrice: string;
  taxedPrice: string;
};

const jobWorkbenchRows: JobWorkbenchRow[] = [
  ["1", "2024-07-30", "A2400206", "通用业务流程", "河南越之牛贸易有限公司", "吴健瑜", "231101000008", "牛肉（进口）", "KG", "30,000.00000", "36.51", "39.80"],
  ["2", "2024-07-30", "A2400131", "通用业务流程", "上海礼上东振实业有限公司", "黎可岑", "240401200004", "合成橡胶", "TON", "604.80000", "12,522.12", "13,230.00"],
  ["3", "2024-07-30", "A2400001", "通用业务流程", "广西海亿贸易有限公司", "黎可岑", "240501300003", "聚氨乙稀", "TON", "201.60000", "4,964.60", "5,610.00"],
  ["4", "2024-07-29", "A2400056", "通用业务流程", "内蒙古新中贾矿业有限责任公司", "安鹏", "240401300001", "聚氨乙稀", "TON", "717.50000", "5,004.70", "5,510.00"],
  ["5", "2024-07-29", "A2400206", "通用业务流程", "内蒙古新中贾矿业有限责任公司", "安鹏", "240501300003", "纯碱", "TON", "282.50000", "5,017.70", "5,620.00"],
  ["6", "2024-07-28", "A2400206", "通用业务流程", "河南新越铭贸易有限公司", "吴健瑜", "240501300003", "聚氨乙稀", "TON", "26,000.00000", "5,620.00", "1,405,000.00"],
  ["7", "2024-07-28", "A2400206", "通用业务流程", "广州市涵顺新材料有限公司", "安鹏", "231101000008", "合成橡胶", "TON", "1,000.00000", "14,150.00", "7,573,380.53"],
  ["8", "2024-07-27", "A2400206", "通用业务流程", "浙江物产永利实业有限公司", "黎可岑", "240401200004", "牛肉（进口）", "KG", "403.20000", "5,660.00", "3,593,849.56"]
].map(([id, billDate, orderCode, tradeType, supplier, buyer, materialCode, materialName, unit, quantity, untaxedPrice, taxedPrice]) => ({
  id,
  billDate,
  orderCode,
  tradeType,
  supplier,
  buyer,
  materialCode,
  materialName,
  unit,
  quantity,
  untaxedPrice,
  taxedPrice
}));

/**
 * 作业工作台「数据区」分组数据
 * 规范来源：references/workbench-rules.md（外部权威规则，唯一详细来源）
 *   - 规范 2.3 分组：分组标题在上、明细在下、组间竖线分隔
 *   - 规范 2.4 预警：含超期数据的分组 title 前加 warning；超期明细前加 4×4 红点
 *   - 模板 1 使用仓储作业分组：作业预警 / 出库作业 / 入库作业
 *   - 模板 2 保留采购发票作业分组：采购作业 / 费用作业，不展示 VMI作业
 * items 三元组：[标签, 数量, 是否超期(显示红点)]
 */
const jobWorkbenchAssistantGroups = [
  {
    key: "warning",
    title: "作业预警",
    total: 3211,
    warning: true,
    items: [
      ["出库逾期", 2265, true],
      ["入库逾期", 946, true]
    ]
  },
  {
    key: "outbound",
    title: "出库作业",
    total: 4803,
    warning: false,
    items: [
      ["待作业", 3504, false],
      ["待拣货", 473, false],
      ["已作业未出库", 479, false],
      ["已出库", 348, false]
    ]
  },
  {
    key: "inbound",
    title: "入库作业",
    total: 1672,
    warning: false,
    items: [
      ["待作业", 962, false],
      ["已作业未入库", 317, false],
      ["已入库", 396, false]
    ]
  }
] as const;

const jobWorkbenchGroups = [
  {
    key: "purchase",
    title: "采购作业",
    total: 45,
    warning: false,
    items: [
      ["采购入库", 10, false],
      ["采购订单", 20, false],
      ["订单分阶段", 5, false],
      ["结算单", 10, false]
    ]
  },
  {
    key: "expense",
    title: "费用作业",
    total: 17,
    warning: false,
    items: [
      ["入库费用单", 5, false],
      ["订单费用单", 6, false],
      ["销售费用单", 6, false]
    ]
  }
] as const;

const jobWorkbenchAnalysisGroups = [
  {
    key: "plan-status",
    title: "计划编报情况组",
    total: 34,
    warning: false,
    items: [
      ["未编制", 8, false],
      ["编制中", 10, false],
      ["待汇总", 16, false]
    ]
  },
  {
    key: "plan-all",
    title: "全部组",
    total: 40,
    warning: false,
    items: [
      ["全部", 40, false]
    ]
  }
] as const;

/** 银企对账工作台 · 分析区数据（对账状态组 + 余额调节表进度组）
 *  数据格式（固化规则 2.3.2）：title 不含总数字，total 由模板渲染在标题后（16px #0033CC 加粗）。 */
const jobWorkbenchReconGroups = [
  {
    key: "recon-status",
    title: "对账状态组(个)",
    total: 123,
    warning: false,
    items: [
      ["全部", 123, false],
      ["未对账", 100, false],
      ["为对符", 3, false],
      ["已对符", 20, false]
    ]
  },
  {
    key: "recon-balance",
    title: "余额调节表进度(个)",
    total: 123,
    warning: false,
    items: [
      ["全部", 123, false],
      ["未生成", 3, false],
      ["已生成", 120, false]
    ]
  }
] as const;

function JobWorkbenchRingProgress({ percent }: { percent: number }) {
  const size = 46;
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const normalizedPercent = Math.max(0, Math.min(100, percent));
  const offset = circumference * (1 - normalizedPercent / 100);

  return (
    <span
      className="bip-job-workbench-ring"
      role="img"
      aria-label={`计划编报完成率 ${normalizedPercent}%`}
      style={{
        "--bip-job-ring-size": `${size}px`,
        "--bip-job-ring-dash": `${circumference}`,
        "--bip-job-ring-offset": `${offset}`
      } as React.CSSProperties}
    >
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="bip-job-workbench-ring-track" cx={size / 2} cy={size / 2} r={radius} />
        <circle className="bip-job-workbench-ring-value" cx={size / 2} cy={size / 2} r={radius} />
      </svg>
      <strong>{normalizedPercent}%</strong>
    </span>
  );
}

/**
 * Responsive media-query hook (SSR-safe, event-driven — no resize-thrash).
 * Used to switch the query-scheme grid: 3 columns at ≤1440px, 4 columns above 1440px.
 */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window === "undefined" ? false : window.matchMedia(query).matches
  );

  useEffect(() => {
    const mediaQueryList = window.matchMedia(query);
    const handleChange = (event: MediaQueryListEvent) => setMatches(event.matches);

    setMatches(mediaQueryList.matches);
    mediaQueryList.addEventListener("change", handleChange);
    return () => mediaQueryList.removeEventListener("change", handleChange);
  }, [query]);

  return matches;
}

function JobWorkbenchFilterBar({
  variant
}: {
  variant: "assistant" | "fullWidth" | "analysis" | "reconciliation";
}) {
  // 查询方案自适应：1440 及以下 3 列布局；拉伸至 1440 以上切换为 4 列布局。
  const isWideViewport = useMediaQuery("(min-width: 1441px)");
  const queryFormLayout = isWideViewport ? 4 : 3;
  const timeOptions = [
    { label: "今天", value: "today" },
    { label: "昨天", value: "yesterday" },
    { label: "近7天", value: "last7" }
  ];
  const statusOptions = [
    { label: "开立", value: "open" },
    { label: "待发货", value: "waitSend" },
    { label: "已完成", value: "done" },
    { label: "已取消", value: "cancelled" }
  ];

  return (
    <section className="bip-standard-filter" data-component="SearchForm" field-id="job-workbench-search-form">
      <SearchForm
        key={`job-workbench-search-${variant}`}
        fieldid={`job-workbench-search-${variant}`}
        formLayout={queryFormLayout}
        labelWidth={64}
        defaultCollapsed
        collapsedNumber={1}
        showSelected
        initialValues={{
          scheme: "default",
          orderTime: "last7",
          orderStatus: ["waitSend", "done"],
          purchaseDept: "north-1"
        }}
        submitter={{
          searchConfig: { submitText: "查询", resetText: "重置" },
          render(_props: unknown, dom: React.ReactNode[]) {
            return [
              ...dom,
              <Button
                key="job-workbench-search-actions"
                fieldid="job-workbench-search-actions"
                icon={Icon ? <Icon type="uf-3dot-h" /> : undefined}
              />
            ];
          }
        }}
      >
        <SearchForm.Item
          inputType="select"
          label="方案"
          name="scheme"
          fieldid="job-workbench-scheme"
          options={[{ label: "默认方案", value: "default" }]}
          selectedRender={() => "默认方案"}
        />
        <SearchForm.Item
          inputType="radiogroup"
          optionType="button"
          label="订单时间"
          name="orderTime"
          fieldid="job-workbench-search-order-time"
          options={timeOptions}
        />
        <SearchForm.Item
          inputType="checkboxgroup"
          optionType="button"
          label="订单状态"
          name="orderStatus"
          fieldid="job-workbench-search-order-status"
          options={statusOptions}
        />
        <SearchForm.Item
          inputType="select"
          label="采购部门"
          name="purchaseDept"
          fieldid="job-workbench-search-purchase-dept"
          options={[{ label: "华北一部", value: "north-1" }]}
          selectedRender={() => "华北一部"}
        />
      </SearchForm>
    </section>
  );
}

type JobWorkbenchTemplatePageProps = {
  variant?: "assistant" | "fullWidth" | "analysis" | "reconciliation";
};

export function JobWorkbenchTemplatePage({ variant = "assistant" }: JobWorkbenchTemplatePageProps) {
  const [dataCollapsed, setDataCollapsed] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>(["1"]);
  const [dataScope, setDataScope] = useState("detail");
  const operationItems = useMemo(() => [{ key: "invoice", text: "开票" }], []);
  const isAnalysis = variant === "analysis";
  // 银企对账工作台：与「计划编报」同为分析型通栏版式，仅数据与文案不同。
  const isRecon = variant === "reconciliation";
  const isAnalysisStyle = isAnalysis || isRecon;
  const isFullWidth = variant === "fullWidth" || isAnalysisStyle;
  const metricGroups = isAnalysis
    ? jobWorkbenchAnalysisGroups
    : isRecon
      ? jobWorkbenchReconGroups
      : isFullWidth
        ? jobWorkbenchGroups
        : jobWorkbenchAssistantGroups;
  const analysisConfig = isRecon
    ? {
        tabLabel: "银企对账工作台",
        ringPercent: 75,
        ringTitle: "对账进度组",
        progressLabel: "账户对账进度",
        progressValue: "75%",
        sideLabel: "未对账账户",
        sideValue: "22",
        // 分组标题行：标题 + 同组数据总和（16px #0033CC 加粗，规则 2.3）；计划编报模板标题不带总数。
        showGroupTitleTotal: true,
        gridModifier: " bip-job-workbench-groups--recon-grid"
      }
    : {
        tabLabel: "计划编报工作台",
        ringPercent: 50,
        ringTitle: "计划编报进度组",
        progressLabel: "计划编报完成率",
        progressValue: "50%",
        sideLabel: "编报未完成",
        sideValue: "22",
        showGroupTitleTotal: false,
        gridModifier: " bip-job-workbench-groups--analysis-grid"
      };
  // 规则 workbench-rules.md 2.1/2.2：数据区总指标数 > 7 时切换上下布局（label 在上、数字在下）。
  // 总指标数 = 全部明细指标单元合计；环形进度图旁的分析类百分比指标随分析组件，不参与计数。
  const detailMetricCount = isAnalysisStyle
    ? metricGroups.reduce((sum, group) => sum + group.items.length, 0) + 1
    : 0;
  const metricsVertical = detailMetricCount > 7;

  return (
    <StandardWorkbenchShell
      activeTabLabel={
        isAnalysisStyle ? analysisConfig.tabLabel : isFullWidth ? "采购发票工作台" : "采购发票作业工作台"
      }
      bodyClassName="bip-job-workbench-shell"
    >
      <div
        className={`bip-job-workbench-page${isFullWidth ? " bip-job-workbench-page--full-width" : ""}${isAnalysisStyle ? " bip-job-workbench-page--analysis" : ""}`}
        data-template-component="JobWorkbenchTemplatePage"
        data-standard-template={
          isAnalysis
            ? "job-workbench-analysis"
            : isRecon
              ? "job-workbench-reconciliation"
              : isFullWidth
                ? "job-workbench-full-width"
                : "job-workbench-with-assistant"
        }
      >
        <div className="bip-job-workbench-main-col">
        <JobWorkbenchFilterBar variant={variant} />

        <section
          className={`bip-job-workbench-groups${isAnalysisStyle ? analysisConfig.gridModifier : ""}${isAnalysisStyle && metricsVertical ? " bip-job-workbench-groups--metrics-vertical" : ""}${dataCollapsed ? " bip-job-workbench-groups--collapsed" : ""}`}
          aria-label={isAnalysisStyle ? "数据分析指标" : "作业快捷入口"}
         
        >
          {isAnalysisStyle ? (
            <>
              <div className="bip-job-workbench-analysis-cell bip-job-workbench-analysis-cell--ring" {...fieldId("workbench-analysis-ring")}>
                <div className="bip-job-workbench-analysis-cell-title">{analysisConfig.ringTitle}</div>
                <div className="bip-job-workbench-analysis-cell-body">
                  <JobWorkbenchRingProgress percent={analysisConfig.ringPercent} />
                  <div className="bip-job-workbench-analysis-metric" {...fieldId("workbench-analysis-metric")}>
                    <span>{analysisConfig.progressLabel}</span>
                    <strong>{analysisConfig.progressValue}</strong>
                  </div>
                </div>
              </div>
              <div className="bip-job-workbench-analysis-cell bip-job-workbench-analysis-cell--no-title">
                <div className="bip-job-workbench-analysis-cell-body">
                  <div className="bip-job-workbench-analysis-metric" {...fieldId("workbench-analysis-metric")}>
                    <span>{analysisConfig.sideLabel}</span>
                    <strong>{analysisConfig.sideValue}</strong>
                  </div>
                </div>
              </div>
              {metricGroups.map((group) =>
                group.items.map(([label, count], itemIndex) => (
                  <div key={`${group.key}-${label}`} className={`bip-job-workbench-analysis-cell${itemIndex === 0 ? "" : " bip-job-workbench-analysis-cell--no-title"}`}>
                    {itemIndex === 0 ? (
                      <div className="bip-job-workbench-analysis-cell-title">
                        <span>{group.title}</span>
                        {analysisConfig.showGroupTitleTotal ? (
                          <strong className="bip-job-workbench-analysis-cell-title-total">{group.total}</strong>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="bip-job-workbench-analysis-cell-body">
                      <div className="bip-job-workbench-analysis-metric" {...fieldId("workbench-analysis-metric")}>
                        <span>{label}</span>
                        <strong>{count}</strong>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </>
          ) : (
            metricGroups.map((group) => (
              <div
                className={`bip-job-workbench-group bip-job-workbench-group--${group.key}`}
                key={group.key}
                /* 规范 2.3：所有指标单元跨组均分整行宽度——分组宽度按组内指标数分配
                   （flex-basis 0 + flexGrow=指标数），组内指标再均分该组宽度，全部指标等宽；
                   整行明细指标合计最多 12 个 */
                style={{ flexGrow: group.items.length }}
                {...fieldId(`workbench-metric-group-${group.key}`)}
              >
                <div className="bip-job-workbench-group-title" {...fieldId("workbench-metric-warning")}>
                  {group.warning ? (
                    <span className="bip-job-workbench-warning-icon" aria-hidden="true">!</span>
                  ) : null}
                  <span>{group.title}</span>
                  <strong>{group.total}</strong>
                </div>
                <div className="bip-job-workbench-group-entries">
                  {group.items.map(([label, count, overdue]) => (
                    <Button
                      className="bip-job-workbench-entry"
                      type="link"
                      key={label}
                      aria-label={`${label} ${count}`}
                      fieldid="workbench-metric-card"
                    >
                      {overdue ? (
                        <span className="bip-job-workbench-entry-dot" aria-hidden="true" />
                      ) : null}
                      <span className="bip-job-workbench-entry-label" {...fieldId("workbench-metric-label")}>{label}</span>
                      <strong className="bip-job-workbench-entry-count" {...fieldId("workbench-metric-value")}>{count}</strong>
                    </Button>
                  ))}
                </div>
              </div>
            ))
          )}
          <Button className="bip-job-workbench-collapse" type="link" aria-label={dataCollapsed ? "展开数据区" : "收起数据区"} aria-expanded={!dataCollapsed} onClick={() => setDataCollapsed(value => !value)}>
            {dataCollapsed ? <span>展开数据区</span> : null}
            <img src={jobWorkbenchCollapseArrow} alt="" aria-hidden="true" />
          </Button>
        </section>

        <section className="bip-job-workbench-scope bip-standard-table-toolbar" aria-label="作业区工具栏">
          <Space>
            <Radio.Group value={dataScope} onChange={(value: string) => setDataScope(value)}>
              <Radio value="header">表头</Radio>
              <Radio value="detail">表头+明细</Radio>
            </Radio.Group>
          </Space>
          <Space className="bip-job-workbench-toolbar">
            {isRecon ? (
              <>
                <Button type="primary" fieldid="workbench-btn-auto-recon">自动对账</Button>
                <Button fieldid="workbench-btn-quick-recon">快速对账</Button>
                <Button fieldid="workbench-btn-generate-adjustment">生成余额调节表</Button>
                <Button fieldid="workbench-btn-export">导出</Button>
              </>
            ) : isAnalysis ? (
              <>
                <Button fieldid="workbench-btn-urge">一键催办</Button>
                <Button fieldid="workbench-btn-export">导出</Button>
              </>
            ) : (
              <>
                <Button className="bip-job-workbench-batch" type="primary" fieldid="workbench-btn-batch">批量开票</Button>
                <Button fieldid="workbench-btn-refresh">刷新</Button>
                <Button fieldid="workbench-btn-export">导出</Button>
                <Button fieldid="workbench-btn-more">更多</Button>
              </>
            )}
          </Space>
        </section>

        <section className="bip-job-workbench-job" aria-label="作业区">
          <section className="bip-job-workbench-table" data-component="DataTable" data-scope={dataScope}>
          <DataTable
            fieldid="job-workbench-table"
            data={jobWorkbenchRows}
            rowKey="id"
            borderd
            fillSpace
            isFilterColumn
            isDragColumn
            isSort
            showSelectionFilter
            rowSelection={{
              selectedRowKeys,
              onChange: (keys: string[]) => setSelectedRowKeys(keys),
              columnWidth: 38,
              fixed: true
            }}
            pagination={{
              current: 1,
              pageSize: 20,
              total: 222,
              showSizeChanger: true,
              showQuickJumper: true,
              showTotal: (total: number) => `共${total}条`
            }}
            operationItems={operationItems}
            operationTypeProps={{ maxCount: 1 }}
          >
            <DataTable.Column dataIndex="billDate" title="单据日期" width={112} />
            <DataTable.Column dataIndex="orderCode" title="订单编号" width={112} render={(value: string) => <Button type="link">{value}</Button>} />
            <DataTable.Column dataIndex="tradeType" title="交易类型" width={116} />
            <DataTable.Column dataIndex="supplier" title="供应商" width={226} />
            <DataTable.Column dataIndex="buyer" title="采购员" width={82} />
            <DataTable.Column dataIndex="materialCode" title="物料编码" width={124} />
            <DataTable.Column dataIndex="materialName" title="物料名称" width={112} />
            <DataTable.Column dataIndex="unit" title="计量单位" width={86} />
            <DataTable.Column dataIndex="quantity" title="数量" width={112} align="right" />
            <DataTable.Column dataIndex="untaxedPrice" title="无税单价" width={108} align="right" />
            <DataTable.Column dataIndex="taxedPrice" title="含税单价" width={112} align="right" />
          </DataTable>
          <div className="bip-job-workbench-summary" aria-label="数据汇总">
            <div><span>小节</span><strong>66,976,813.14</strong><strong>66,976,813.14</strong></div>
            <div><span>合计</span><strong>748,156,401.48</strong><strong>745,298,510.68</strong></div>
          </div>
          <div className="bip-job-workbench-selection">已选{selectedRowKeys.length}行</div>
        </section>
        </section>
        </div>

        {isFullWidth ? null : (
        <aside className="bip-job-workbench-smart" aria-label="智能区" {...fieldId("workbench-smart-panel")}>
          <div className="bip-job-smart-card">
            <div className="bip-job-smart-card-head"><span className="bip-job-smart-card-title">业务助手</span></div>
            <ul className="bip-job-smart-list">
              <li><span>今日待开票</span><strong>62</strong> 笔</li>
              <li><span>超期未开票</span><strong className="bip-job-smart-danger">5</strong> 笔</li>
              <li><span>本月已开票</span><strong>318</strong> 笔</li>
            </ul>
          </div>
          <div className="bip-job-smart-card">
            <div className="bip-job-smart-card-head"><span className="bip-job-smart-card-title">今日开票情况</span></div>
            <div className="bip-job-smart-kpi">
              <div><span>已完成</span><strong className="bip-job-smart-ok">68</strong></div>
              <div><span>待完成</span><strong className="bip-job-smart-danger">20</strong></div>
            </div>
          </div>
          <div className="bip-job-smart-card">
            <div className="bip-job-smart-card-head"><span className="bip-job-smart-card-title">商品数量</span></div>
            <div className="bip-job-smart-kpi">
              <div><span>已开票</span><strong className="bip-job-smart-link">473</strong></div>
              <div><span>待开票</span><strong className="bip-job-smart-link">37</strong></div>
            </div>
          </div>
          <div className="bip-job-smart-card">
            <div className="bip-job-smart-card-head"><span className="bip-job-smart-card-title">待办明细</span></div>
            <ul className="bip-job-smart-list">
              <li><span>采购订单·超期</span><strong className="bip-job-smart-danger">5</strong></li>
              <li><span>结算单待开票</span><strong>10</strong></li>
              <li><span>费用单待开票</span><strong>13</strong></li>
            </ul>
          </div>
          <div className="bip-job-smart-card">
            <div className="bip-job-smart-card-head"><span className="bip-job-smart-card-title">作业分析（本周）</span></div>
            <div className="bip-job-smart-bars" aria-hidden="true">
              <span style={{ height: "40%", background: "#2C8CF9" }} />
              <span style={{ height: "65%", background: "#7AC143" }} />
              <span style={{ height: "50%", background: "#FF9933" }} />
              <span style={{ height: "80%", background: "#9966CC" }} />
              <span style={{ height: "35%", background: "#2C8CF9" }} />
            </div>
          </div>
        </aside>
        )}
      </div>
    </StandardWorkbenchShell>
  );
}

export function JobWorkbenchFullWidthTemplatePage() {
  return <JobWorkbenchTemplatePage variant="fullWidth" />;
}

export function JobWorkbenchAnalysisTemplatePage() {
  return <JobWorkbenchTemplatePage variant="analysis" />;
}

export function JobWorkbenchReconciliationTemplatePage() {
  return <JobWorkbenchTemplatePage variant="reconciliation" />;
}

function OpportunityListPane({
  selectedId,
  onSelect
}: {
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <aside className="bip-left-list-pane" data-component="Input Button Checkbox">
      <div className="bip-left-list-head">
        <Space>
          <Button>默认方案</Button>
          <Button icon={Icon ? <Icon type="uf-filter" /> : undefined} />
        </Space>
        <Input placeholder="北斗金融有限公司" suffix={Icon ? <Icon type="uf-search" /> : undefined} />
        <div className="bip-left-list-tools">
          <Space className="bip-left-list-tool-group bip-left-list-view-switch">
            <Button
              className="bip-left-list-tool-button is-active"
              icon={Icon ? <Icon type="uf-symlist" /> : undefined}
              aria-label="列表视图"
              onClick={() => {
                window.location.hash = "template-standard-list";
              }}
            />
            <Button
              className="bip-left-list-tool-button"
              icon={Icon ? <Icon type="uf-kapian" /> : undefined}
              aria-label="卡片视图"
            />
          </Space>
          <Space className="bip-left-list-tool-group bip-left-list-more-tools">
            <Button
              className="bip-left-list-tool-button"
              icon={Icon ? <Icon type="uf-setting" /> : undefined}
              aria-label="列表设置"
            />
            <Button
              className="bip-left-list-tool-button"
              icon={Icon ? <Icon type="uf-3dot-h" /> : undefined}
              aria-label="更多操作"
            />
          </Space>
        </div>
      </div>
      <div className="bip-left-list" role="listbox" aria-label="销售商机列表">
        {opportunities.map((item) => {
          const active = item.id === selectedId;

          return (
            <div
              key={item.id}
              className={`bip-left-list-card${active ? " is-active" : ""}`}
              role="option"
              aria-selected={active}
              tabIndex={0}
              onClick={() => onSelect(item.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(item.id);
                }
              }}
            >
              <Checkbox
                checked={active}
                className="bip-left-list-check"
                onClick={(event: React.MouseEvent) => event.stopPropagation()}
                onChange={() => onSelect(item.id)}
              />
              <div className="bip-left-list-card-body">
                <div className="bip-left-list-card-title">
                  <strong>{item.title}</strong>
                </div>
                <span>{item.hospital}</span>
                <span>{item.owner}</span>
                <span>{item.phone}</span>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}

function DetailHeader({ current }: { current: Opportunity }) {
  return (
    <div className="bip-detail-header">
      <Space>
        <Icon type="uf-files-o" />
        <strong>{current.code}</strong>
        <Tag color="info" size="sm">
          {current.status}
        </Tag>
        <Checkbox />
        <span>只看必填</span>
        <span className="bip-detail-muted">暂存成功</span>
      </Space>
      <Space>
        <Button type="primary">新增</Button>
        {["编辑", "复制", "提交", "审核", "关闭", "联查"].map((item) => (
          <Button key={item}>{item}</Button>
        ))}
        <Button icon={Icon ? <Icon type="uf-arrow-left" /> : undefined} />
        <Button icon={Icon ? <Icon type="uf-arrow-right" /> : undefined} />
        <Button icon={Icon ? <Icon type="uf-refresh" /> : undefined} />
      </Space>
    </div>
  );
}

function OpportunityBrowseField({ label, value }: { label: string; value?: string | number }) {
  return (
    <label className="bip-detail-field">
      <span>{label}</span>
      <strong>{value || "--"}</strong>
    </label>
  );
}

function OpportunityInfoSection({ current }: { current: Opportunity }) {
  const fields: Array<[string, string | number]> = [
    ["客户名称", current.customer],
    ["业务类型", current.stage],
    ["负责人", "张三"],
    ["周期", "2025-01-10 ～ 2025-12-28"],
    ["联系人", "李丽丽"],
    ["预计金额", current.amount],
    ["来源", "面包屑/菜单/单选"],
    ["销售区域", "菜单"],
    ["是否重点", "是"]
  ];

  return (
    <section className="bip-detail-section bip-detail-section-standard">
      <h3>
        基本信息
        <Icon type="uf-arrow-up" />
      </h3>
      <div className="bip-detail-fields">
        {fields.map(([label, value]) => (
          <OpportunityBrowseField key={label} label={label} value={value} />
        ))}
      </div>
    </section>
  );
}

function OpportunityUsageSection({ current }: { current: Opportunity }) {
  const fields: Array<[string, string | number]> = [
    ["医院名称", current.hospital],
    ["客户", current.customer],
    ["商机阶段", current.stage],
    ["联系人", current.owner],
    ["联系电话", current.phone],
    ["预计成交日", current.dueDate]
  ];

  return (
    <section className="bip-detail-section bip-detail-section-usage">
      <h3>
        使用信息
        <Icon type="uf-arrow-up" />
      </h3>
      <div className="bip-detail-fields">
        {fields.map(([label, value]) => (
          <OpportunityBrowseField key={label} label={label} value={value} />
        ))}
      </div>
    </section>
  );
}

function OpportunityInvoiceSection() {
  return (
    <section className="bip-detail-section bip-detail-section-invoice">
      <h3>
        发票信息
        <Icon type="uf-arrow-down" />
      </h3>
    </section>
  );
}

function OpportunityLineTable() {
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>(["l1"]);
  const operationItems = useMemo(
    () => [
      { key: "history", text: "历史价查询" },
      { key: "price", text: "行取价" },
      { key: "more", text: "..." }
    ],
    []
  );
  const totalAmount = opportunityLines.reduce((sum, item) => sum + item.amount, 0);

  return (
    <section className="bip-detail-tabs">
      <div className="bip-detail-tabbar">
        <Tabs activeKey="商品明细" data-component="Tabs">
          {["商品明细", "报价明细", "收款协议", "执行记录"].map((item) => (
            <Tabs.TabPane tab={item} key={item} />
          ))}
        </Tabs>
        <Space>
          <Button>存量查询</Button>
          <Button>执行促销</Button>
          <Button>执行取价</Button>
          <Button>发货计划</Button>
          <Button icon={Icon ? <Icon type="uf-maxmize" /> : undefined} />
        </Space>
      </div>
      <div className="bip-detail-table" data-component="DataTable">
        <DataTable
          fieldid="template-left-table-right-card-detail-table"
          data={opportunityLines}
          rowKey="id"
          borderd
          fillSpace
          rowSelection={{ selectedRowKeys, onChange: (keys: string[]) => setSelectedRowKeys(keys), columnWidth: 36 }}
          operationItems={operationItems}
          operationTypeProps={{ maxCount: 3 }}
        >
          <DataTable.Column dataIndex="lineNo" title="序号" width={60} align="center" />
          <DataTable.Column dataIndex="material" title="物料名称" width={220} render={(value: string) => <Button type="link">{value}</Button>} />
          <DataTable.Column dataIndex="model" title="规格型号" width={150} />
          <DataTable.Column dataIndex="qty" title="数量" width={80} align="right" />
          <DataTable.Column dataIndex="price" title="含税单价" width={110} align="right" render={(value: number) => money(value)} />
          <DataTable.Column dataIndex="amount" title="价税合计" width={140} align="right" render={(value: number) => money(value)} />
          <DataTable.Column dataIndex="warehouse" title="仓库" width={220} />
          <DataTable.Column dataIndex="status" title="状态" width={118} render={(value: string) => <Tag color="warning">{value}</Tag>} />
        </DataTable>
        <div className="bip-detail-total">
          <span>合计</span>
          <span>{money(totalAmount)}</span>
        </div>
      </div>
    </section>
  );
}

function AuditStrip() {
  return (
    <div className="bip-detail-footer">字段标题　蒋光艳　　　字段标题　2024-05-25 12:34:45　　　字段标题　2024-05-25 12:34:45</div>
  );
}

export function LeftTableRightCardTemplatePage() {
  const [selectedId, setSelectedId] = useState("1");
  const current = opportunities.find((item) => item.id === selectedId) || opportunities[0];

  return (
    <StandardWorkbenchShell
      activeTabLabel="销售商机"
      tree={<OpportunityListPane selectedId={selectedId} onSelect={setSelectedId} />}
      bodyClassName="is-left-table-card"
    >
      <div className="bip-detail-page is-left-table-right-card" data-mastergo="1329:371088">
        <DetailHeader current={current} />
        <OpportunityInfoSection current={current} />
        <OpportunityUsageSection current={current} />
        <OpportunityInvoiceSection />
        <OpportunityLineTable />
        <AuditStrip />
      </div>
    </StandardWorkbenchShell>
  );
}
