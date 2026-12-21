import React, { useMemo, useState } from "react";
import { Button, Checkbox, Icon, Input, Select, Space, Tabs, Tag, Tree } from "@tinper/next-ui";
import { DataTable, EditTable, ProConfigProvider } from "tne-tinpernextpro-fe";
import { StandardWorkbenchShell } from "./ListTemplatePages";
import "./standard-runtime.css";

type DetailMode = "browse" | "edit";

type DetailRow = {
  id: string;
  code: string;
  material: string;
  unit: string;
  qty: number | string;
  price: number | string;
  planDate: string;
  org: string;
  warehouse: string;
};

const detailRows: DetailRow[] = [
  { id: "1", code: "CSD987654321098", material: "便携式蓝牙音箱", unit: "件", qty: 78, price: 600.5, planDate: "2025-08-22", org: "万联资源开发有限公司", warehouse: "九霄云动数据中心" },
  { id: "2", code: "CSD567890123456", material: "高清数字摄像头", unit: "个", qty: 55, price: 300.75, planDate: "2025-08-29", org: "天成物资有限公司", warehouse: "龙脉网络数据中心" },
  { id: "3", code: "CSD765432109876", material: "快速充电移动电源", unit: "个", qty: 22, price: 300.75, planDate: "2025-08-28", org: "卓越商务供应链有限公司", warehouse: "九霄云动数据中心" },
  { id: "4", code: "CSD123456789012", material: "迷你投影仪", unit: "个", qty: 12, price: 100, planDate: "2025-08-21", org: "宏图进出口有限公司", warehouse: "天眼星际仓库" }
];

const editRows: DetailRow[] = [...detailRows, { id: "5", code: "", material: "", unit: "", qty: "", price: "", planDate: "", org: "", warehouse: "" }];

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

const money = (value: number | string) => (value === "" ? "" : Number(value).toFixed(2));

function DetailHeader({ mode, browseToolbar = false }: { mode: DetailMode; browseToolbar?: boolean }) {
  return (
    <div className="bip-detail-header">
      <Space>
        <Icon type="uf-files-o" />
        <strong>ST0323442</strong>
        <Tag color="info" size="sm">
          开立
        </Tag>
        {mode === "edit" ? (
          <>
            <Checkbox />
            <span>只看必填</span>
            <span className="bip-detail-muted">暂存成功</span>
          </>
        ) : null}
      </Space>
      <Space>
        {browseToolbar ? (
          <>
            <Button type="primary">新增</Button>
            <Button>编辑</Button>
            <Button>复制</Button>
            <Button>提交</Button>
            <Button>审核</Button>
            <Button>关闭</Button>
            <Button>联查</Button>
            <Button icon={Icon ? <Icon type="uf-arrow-left" /> : undefined} />
            <Button icon={Icon ? <Icon type="uf-arrow-right" /> : undefined} />
            <Button icon={Icon ? <Icon type="uf-refresh" /> : undefined} />
          </>
        ) : (
          <>
            <Button>关联合同</Button>
            <Button>草稿</Button>
            <Button>模板</Button>
            <Button icon={Icon ? <Icon type="uf-del" /> : undefined} />
            <Button icon={Icon ? <Icon type="uf-calendar" /> : undefined} />
          </>
        )}
      </Space>
    </div>
  );
}

function Field({ label, value, mode, type = "text" }: { label: string; value?: string; mode: DetailMode; type?: "text" | "date" | "select" }) {
  const suffix = type === "date" ? "uf-calendar" : "uf-list-s-o";
  return (
    <label className="bip-detail-field">
      <span>{label}</span>
      {mode === "browse" ? (
        <strong>{value || "--"}</strong>
      ) : type === "select" ? (
        <Select value={value || ""} options={[{ label: value || "", value: value || "" }]} />
      ) : (
        <Input defaultValue={value} suffix={Icon ? <Icon type={suffix} /> : undefined} />
      )}
    </label>
  );
}

function InfoSection({ title, mode, variant = "standard" }: { title: string; mode: DetailMode; variant?: "standard" | "usage" | "invoice" }) {
  const fields =
    variant === "standard"
      ? [
          ["采购组织", "金融信息科技股份有限公司", "text"],
          ["交易类型", "普通销售（有发货）", "select"],
          ["采购员", "张三", "text"],
          ["单据日期", mode === "browse" ? "2025-01-10" : "2025-08-25", "date"],
          ["币种", mode === "browse" ? "李丽丽" : "人民币", "text"],
          ["供货供应商", "北京长汀客户", "text"]
        ]
      : [
          ["流程名称", mode === "browse" ? "--" : "", "text"],
          ["贸易路径", mode === "browse" ? "--" : "", "text"],
          ["地址信息", mode === "browse" ? "北京市北清路68号西区1号网点" : "", "text"],
          [mode === "browse" ? "开票供应商" : "开票供应商", "北京海淀分公司营业一部", "text"],
          ["供方联系人", "李丽丽", "text"],
          ["ERP订单", "19001040094", "text"]
        ];

  return (
    <section className={`bip-detail-section bip-detail-section-${variant}`}>
      <h3>
        {title}
        <Icon type={variant === "invoice" ? "uf-arrow-down" : "uf-arrow-up"} />
      </h3>
      {variant !== "invoice" ? (
        <div className="bip-detail-fields">
          {fields.map(([label, value, fieldType]) => (
            <Field key={label} label={label} value={value} mode={mode} type={fieldType as "text" | "date" | "select"} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function DetailTabs({ mode, active = "订单信息" }: { mode: DetailMode; active?: string }) {
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>(["1"]);
  const data = mode === "edit" ? editRows : detailRows;
  const operationItems = useMemo(
    () => [
      { key: "history", text: "历史价查询" },
      { key: "price", text: "行取价" },
      { key: "more", text: "..." }
    ],
    []
  );

  const columns = useMemo(
    () => [
      { dataIndex: "id", title: "序号", width: 56, align: "center", editAbled: false },
      { dataIndex: "code", title: "*商品编码", width: 180, editType: "input", render: (value: string) => <Button type="link">{value}</Button> },
      { dataIndex: "material", title: "*物料名称", width: 230, editType: "input", render: (value: string) => <Button type="link">{value}</Button> },
      { dataIndex: "unit", title: "*计价单位", width: 110, editType: "input" },
      { dataIndex: "qty", title: "计价数量", width: 110, align: "right", editType: "number" },
      { dataIndex: "price", title: "含税单价", width: 130, align: "right", editType: "number", render: (value: number | string) => money(value) },
      { dataIndex: "planDate", title: "*计划发货日期", width: 160, editType: "date" },
      { dataIndex: "org", title: "库存组织", width: 240, editType: "input", render: (value: string) => <Button type="link">{value}</Button> },
      { dataIndex: "warehouse", title: "发货仓库", width: 140, editType: "input" }
    ],
    []
  );

  return (
    <section className="bip-detail-tabs">
      <div className="bip-detail-tabbar">
        <Tabs activeKey={active} data-component="Tabs">
          {["订单信息", "订单明细", "收款协议", "收款执行明细"].map((item) => (
            <Tabs.TabPane tab={item} key={item} />
          ))}
        </Tabs>
        <Space>
          {mode === "edit" ? (
            <>
              <Button>增行</Button>
              <Button>批改</Button>
              <Button>删除</Button>
            </>
          ) : null}
          <Button>存量查询</Button>
          {mode === "browse" ? (
            <>
              <Button>执行促销</Button>
              <Button>执行取价</Button>
              <Button>发货计划</Button>
            </>
          ) : null}
          <Button icon={Icon ? <Icon type="uf-maxmize" /> : undefined} />
        </Space>
      </div>
      <div className="bip-detail-table" data-component={mode === "edit" ? "EditTable" : "DataTable"}>
        {mode === "edit" ? (
          <EditTable
            data={data}
            rowKey="id"
            type="inline"
            borderd
            fillSpace
            columns={columns}
            rowSelection={{ selectedRowKeys, onChange: (keys: string[]) => setSelectedRowKeys(keys), columnWidth: 36 }}
            operationItems={operationItems}
            operationTypeProps={{ maxCount: 3 }}
          />
        ) : (
          <DataTable
            data={data}
            rowKey="id"
            borderd
            fillSpace
            rowSelection={{ selectedRowKeys, onChange: (keys: string[]) => setSelectedRowKeys(keys), columnWidth: 36 }}
            columns={columns}
            operationItems={operationItems}
            operationTypeProps={{ maxCount: 3 }}
          />
        )}
        <div className="bip-detail-total">
          <span>合计</span>
          <span>18880.00</span>
        </div>
      </div>
    </section>
  );
}

function BottomActions() {
  return (
    <div className="bip-detail-bottom-actions">
      <Button>取消</Button>
      <Button>保存为模板</Button>
      <Button>保存为草稿</Button>
      <Button>保存并复制</Button>
      <Button>保存并新增</Button>
      <Button type="primary">保存</Button>
    </div>
  );
}

function DetailContent({ mode, flow = false, withTree = false }: { mode: DetailMode; flow?: boolean; withTree?: boolean }) {
  return (
    <div className={`bip-detail-page${flow ? " is-flow" : ""}${withTree ? " is-tree-card" : ""}`}>
      <DetailHeader mode={mode} browseToolbar={mode === "browse"} />
      <InfoSection title="基本信息" mode={mode} />
      <InfoSection title="使用信息" mode={mode} variant="usage" />
      <InfoSection title={flow || withTree ? "使用信息" : "发票信息"} mode={mode} variant="invoice" />
      <DetailTabs mode={mode} active={mode === "browse" && withTree ? "订单明细" : "订单信息"} />
      {mode === "browse" ? <div className="bip-detail-footer">字段标题　蒋光艳　　　字段标题　2024-05-25 12:34:45　　　字段标题　2024-05-25 12:34:45</div> : <BottomActions />}
    </div>
  );
}

function TreeCardPane() {
  return (
    <aside className="bip-detail-tree-pane" data-component="Tree">
      <Space className="bip-detail-tree-tags">
        <Tag bordered closable>
          选项1
        </Tag>
        <Tag bordered closable>
          选项2
        </Tag>
        <Tag bordered>+3</Tag>
      </Space>
      <Button className="bip-detail-tree-title">用友集团</Button>
      <Input placeholder="搜索" suffix={Icon ? <Icon type="uf-search" /> : undefined} />
      <Tree treeData={treeData} defaultExpandAll checkable />
    </aside>
  );
}

function DetailShell({ children, tree }: { children: React.ReactNode; tree?: React.ReactNode }) {
  return <StandardWorkbenchShell tree={tree}>{children}</StandardWorkbenchShell>;
}

export function MasterDetailBrowseTemplatePage() {
  return (
    <ProConfigProvider size="md" locale="zh_CN">
      <DetailShell>
        <DetailContent mode="browse" />
      </DetailShell>
    </ProConfigProvider>
  );
}

export function MasterDetailEditTemplatePage() {
  return (
    <ProConfigProvider size="md" locale="zh_CN">
      <DetailShell>
        <DetailContent mode="edit" />
      </DetailShell>
    </ProConfigProvider>
  );
}

export function FlowDetailTemplatePage() {
  return (
    <ProConfigProvider size="md" locale="zh_CN">
      <DetailShell>
        <DetailContent mode="edit" flow />
      </DetailShell>
    </ProConfigProvider>
  );
}

export function TreeCardEditTemplatePage() {
  return (
    <ProConfigProvider size="md" locale="zh_CN">
      <DetailShell tree={<TreeCardPane />}>
        <DetailContent mode="edit" withTree />
      </DetailShell>
    </ProConfigProvider>
  );
}

export function TreeCardBrowseTemplatePage() {
  return (
    <ProConfigProvider size="md" locale="zh_CN">
      <DetailShell tree={<TreeCardPane />}>
        <DetailContent mode="browse" withTree />
      </DetailShell>
    </ProConfigProvider>
  );
}
