import React, { useMemo, useState } from "react";
import { Button, Icon, Space, Tag, Timeline } from "@tinper/next-ui";
import { DataForm, DataTable, EditTable, ProConfigProvider, SearchForm } from "tne-tinpernextpro-fe";

type Status = "open" | "approving" | "approved" | "closed";

type ListRow = {
  id: string;
  billNo: string;
  supplier: string;
  warehouse: string;
  materialCode: string;
  materialName: string;
  qty: number;
  amount: number;
  billDate: string;
  status: Status;
  owner: string;
};

type DetailLine = {
  id: string;
  lineNo: number;
  materialCode: string;
  materialName: string;
  unit: string;
  qty: number;
  taxPrice: number;
  taxAmount: number;
  planDate: string;
  rowStatus: string;
};

const money = (value: number) =>
  new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value || 0);

const statusMap: Record<Status, { text: string; color: string }> = {
  open: { text: "开立", color: "cyan" },
  approving: { text: "待审批", color: "orange" },
  approved: { text: "已审核", color: "green" },
  closed: { text: "已关闭", color: "default" }
};

const listRows: ListRow[] = [
  {
    id: "1",
    billNo: "RK-2026-0001",
    supplier: "供应商有限公司",
    warehouse: "原材料仓",
    materialCode: "MAT-001",
    materialName: "笔记本电脑",
    qty: 50,
    amount: 250000,
    billDate: "2026-05-01",
    status: "approving",
    owner: "张柳昕"
  },
  {
    id: "2",
    billNo: "RK-2026-0002",
    supplier: "XX科技有限公司",
    warehouse: "半成品仓",
    materialCode: "MAT-002",
    materialName: "显示器",
    qty: 100,
    amount: 150000,
    billDate: "2026-05-03",
    status: "approved",
    owner: "张柳昕"
  },
  {
    id: "3",
    billNo: "RK-2026-0003",
    supplier: "供应商有限公司",
    warehouse: "原材料仓",
    materialCode: "MAT-003",
    materialName: "键盘",
    qty: 200,
    amount: 40000,
    billDate: "2026-05-05",
    status: "open",
    owner: "张柳昕"
  }
];

const detailRows: DetailLine[] = [
  {
    id: "d1",
    lineNo: 10,
    materialCode: "MAT-1001",
    materialName: "智能终端 A",
    unit: "台",
    qty: 12,
    taxPrice: 15000,
    taxAmount: 180000,
    planDate: "2026-05-28",
    rowStatus: "未关闭"
  },
  {
    id: "d2",
    lineNo: 20,
    materialCode: "MAT-2030",
    materialName: "现场安装调试服务",
    unit: "项",
    qty: 1,
    taxPrice: 260000,
    taxAmount: 260000,
    planDate: "2026-06-20",
    rowStatus: "未关闭"
  }
];

function StatusTag({ value }: { value: Status }) {
  const meta = statusMap[value];
  return <Tag color={meta.color}>{meta.text}</Tag>;
}

function SourceTemplateShell({
  children,
  mastergo,
  title,
  breadcrumb
}: {
  children: React.ReactNode;
  mastergo: string;
  title: string;
  breadcrumb: string;
}) {
  return (
    <ProConfigProvider size="md" locale="zh_CN">
      <div className="source-template-page" data-mastergo={mastergo}>
        <div className="source-template-head">
          <div>
            <div className="po-breadcrumb">{breadcrumb}</div>
            <h1>{title}</h1>
          </div>
        </div>
        {children}
      </div>
    </ProConfigProvider>
  );
}

function ListToolbar({ selectedCount }: { selectedCount: number }) {
  return (
    <div className="source-template-toolbar">
      <Space>
        <Button type="primary" fieldid="template-list-add">
          新增
        </Button>
        <Button fieldid="template-list-submit">提交</Button>
        <Button fieldid="template-list-audit">审核</Button>
        <Button fieldid="template-list-push">下推</Button>
        <Button fieldid="template-list-print">打印</Button>
        <Button fieldid="template-list-export">导出</Button>
        <Button fieldid="template-list-import">导入</Button>
        <Button fieldid="template-list-delete">删除</Button>
        <span className="po-selected-count">已选 {selectedCount} 行</span>
      </Space>
      <Space>
        <Button fieldid="template-list-card" icon={Icon ? <Icon type="uf-list-s-o" /> : undefined} />
        <Button fieldid="template-list-setting" icon={Icon ? <Icon type="uf-setting" /> : undefined} />
        <Button fieldid="template-list-refresh" icon={Icon ? <Icon type="uf-refresh" /> : undefined} />
      </Space>
    </div>
  );
}

export function StandardListTemplatePage() {
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);

  return (
    <SourceTemplateShell mastergo="np1190:162295" title="采购入库单" breadcrumb="采购管理 / 采购入库">
      <section className="source-template-search" data-component="SearchForm">
        <SearchForm defaultCollapsed collapsedNumber={1} showSelected>
          <SearchForm.Item
            inputType="radiogroup"
            label="单据状态"
            name="status"
            options={[
              { label: "全部", value: "all" },
              { label: "开立", value: "open" },
              { label: "待审批", value: "approving" },
              { label: "已审核", value: "approved" }
            ]}
          />
          <SearchForm.Item inputType="rangepicker" label="单据日期" name="billDate" />
          <SearchForm.Item inputType="input" label="供应商" name="supplier" placeholder="供应商名称/编码" />
          <SearchForm.Item inputType="input" label="物料" name="material" placeholder="物料编码/名称" />
        </SearchForm>
      </section>

      <section className="source-template-table" data-component="DataTable">
        <DataTable
          fieldid="template-standard-list-table"
          data={listRows}
          rowKey="id"
          borderd
          fillSpace
          isFilterColumn
          isDragColumn
          isSort
          rowSelection={{
            selectedRowKeys,
            onChange: (keys: string[]) => setSelectedRowKeys(keys),
            columnWidth: 40,
            fixed: true
          }}
          renderToolBar={() => <ListToolbar selectedCount={selectedRowKeys.length} />}
          pagination={{
            current: 1,
            pageSize: 10,
            total: 156,
            showSizeChanger: true,
            showQuickJumper: true,
            showTotal: (total: number) => `共 ${total} 条`
          }}
          operationItems={[
            { key: "edit", text: "编辑" },
            { key: "copy", text: "复制" },
            { key: "submit", text: "提交" },
            { key: "more", text: "更多" }
          ]}
          operationTypeProps={{ maxCount: 3 }}
        >
          <DataTable.Column dataIndex="billNo" title="单据编号" width={150} fixed="left" render={(value: string) => <Button type="link">{value}</Button>} />
          <DataTable.Column dataIndex="supplier" title="供应商" width={200} render={(value: string) => <Button type="link">{value}</Button>} />
          <DataTable.Column dataIndex="warehouse" title="仓库" width={160} />
          <DataTable.Column dataIndex="materialCode" title="物料编码" width={150} render={(value: string) => <Button type="link">{value}</Button>} />
          <DataTable.Column dataIndex="materialName" title="物料名称" width={200} />
          <DataTable.Column dataIndex="qty" title="数量" width={100} align="right" />
          <DataTable.Column dataIndex="amount" title="含税金额" width={120} align="right" render={(value: number) => money(value)} />
          <DataTable.Column dataIndex="billDate" title="单据日期" width={110} />
          <DataTable.Column dataIndex="status" title="单据状态" width={110} render={(value: Status) => <StatusTag value={value} />} />
          <DataTable.Column dataIndex="owner" title="制单人" width={90} />
        </DataTable>
      </section>
    </SourceTemplateShell>
  );
}

function BillHeader({ mode }: { mode: "browse" | "edit" }) {
  return (
    <div className="source-bill-head">
      <div>
        <h1>
          XSDD26052000005 <span>SO00</span>
        </h1>
        {mode === "browse" ? <StatusTag value="open" /> : <span>草稿</span>}
      </div>
      <Space>
        {mode === "edit" ? <Button fieldid="template-detail-draft">草稿</Button> : null}
        <Button fieldid="template-detail-template">模板</Button>
        <Button fieldid="template-detail-push">下推</Button>
        <Button fieldid="template-detail-more">更多</Button>
      </Space>
    </div>
  );
}

function BillDataForm({ mode }: { mode: "browse" | "edit" }) {
  const browse = mode === "browse";
  return (
    <section className="source-bill-card" data-component="DataForm">
      <div className="source-card-title">
        <strong>基本信息</strong>
        <Button type="link" fieldid="template-detail-collapse">
          收起
        </Button>
      </div>
      <DataForm
        formMode={mode}
        readOnly={browse}
        formLayout={4}
        labelWidth={96}
        requiredKeys={browse ? [] : ["customer", "remark"]}
        disabledKeys={browse ? [] : ["billNo", "status"]}
      >
        <DataForm.Item inputType="input" label="交易类型" name="tradeType" initialValue="SO00" />
        <DataForm.Item inputType="input" label="业务类型" name="businessType" initialValue="普通销售" />
        <DataForm.Item inputType="date" label="单据日期" name="billDate" initialValue="2026-05-20" />
        <DataForm.Item inputType="date" label="审批日期" name="auditDate" initialValue="" />
        <DataForm.Item inputType="input" label="单据编号" name="billNo" initialValue="XSDD26052000005" />
        <DataForm.Item inputType="input" label="客户" name="customer" initialValue="云起科创股份有限公司" />
        <DataForm.Item inputType="input" label="伙伴" name="partner" initialValue="" />
        <DataForm.Item inputType="input" label="销售区域" name="saleArea" initialValue="华北" />
        <DataForm.Item inputType="input" label="客户联系人" name="contact" initialValue="" />
        <DataForm.Item inputType="input" label="客户联系电话" name="phone" initialValue="" />
        <DataForm.Item inputType="input" label="销售部门" name="saleDept" initialValue="请选择" />
        <DataForm.Item inputType="input" label="销售业务员" name="seller" initialValue="" />
        <DataForm.Item inputType="input" label="开票组织" name="invoiceOrg" initialValue="云领集团" />
        <DataForm.Item inputType="input" label="单据状态" name="status" initialValue={browse ? "开立" : "草稿"} />
        <DataForm.Item inputType="input" label="币种" name="currency" initialValue="CNY" />
        <DataForm.Item inputType="textarea" label="备注" name="remark" initialValue="客户要求本周内完成审批并安排发货。" colSpan={24} />
      </DataForm>
    </section>
  );
}

function DetailTable({ mode }: { mode: "browse" | "edit" }) {
  const operationItems = useMemo(
    () =>
      mode === "browse"
        ? [
            { key: "stock", text: "存量查询" },
            { key: "price", text: "最新价查询" },
            { key: "plan", text: "到货计划" }
          ]
        : [
            { key: "copy", text: "复制" },
            { key: "insert", text: "插行" },
            { key: "stock", text: "存量查询" },
            { key: "delete", text: "删除" }
          ],
    [mode]
  );

  const columns = useMemo(
    () => [
      { dataIndex: "lineNo", title: "行号", width: 60, align: "center", editAbled: false },
      { dataIndex: "materialCode", title: "商品编码", width: 150, fixed: "left", editType: "input" },
      { dataIndex: "materialName", title: "商品名称", width: 200, editType: "input" },
      { dataIndex: "unit", title: "销售单位", width: 80, editAbled: false },
      { dataIndex: "qty", title: "销售数量", width: 100, align: "right", editType: "number" },
      { dataIndex: "taxPrice", title: "含税单价", width: 100, align: "right", editType: "number", render: (value: number) => money(value) },
      { dataIndex: "taxAmount", title: "含税金额", width: 120, align: "right", editAbled: false, render: (value: number) => money(value) },
      { dataIndex: "planDate", title: "计划发货日期", width: 120, editType: "date" },
      { dataIndex: "rowStatus", title: "行关闭状态", width: 110, editAbled: false }
    ],
    []
  );

  return (
    <section className="source-bill-card source-detail-table" data-component={mode === "browse" ? "DataTable" : "EditTable"}>
      <div className="source-card-title">
        <strong>订单信息</strong>
        <Space>
          {mode === "edit" ? (
            <>
              <Button fieldid="template-detail-mode">二维</Button>
              <Button fieldid="template-detail-scan">扫描明细</Button>
              <Button fieldid="template-detail-add-row">增行</Button>
              <Button fieldid="template-detail-batch-edit">批改</Button>
              <Button fieldid="template-detail-delete">删除</Button>
            </>
          ) : null}
          <Button fieldid="template-detail-stock">存量查询</Button>
          <Button fieldid="template-detail-price">最新价查询</Button>
          <Button fieldid="template-detail-max" icon={Icon ? <Icon type="uf-maxmize" /> : undefined} />
        </Space>
      </div>
      <div className="source-detail-table-body">
        {mode === "browse" ? (
          <DataTable fieldid="template-browse-detail-table" data={detailRows} rowKey="id" borderd fillSpace operationItems={operationItems} operationTypeProps={{ maxCount: 3 }} columns={columns} />
        ) : (
          <EditTable
            fieldid="template-edit-detail-table"
            data={detailRows}
            rowKey="id"
            type="inline"
            autoEditedByClickRows="click"
            borderd
            fillSpace
            columns={columns}
            operationItems={operationItems}
            operationTypeProps={{ maxCount: 3 }}
          />
        )}
      </div>
    </section>
  );
}

function AssistantPanel() {
  const TimelineItem = Timeline?.Item;
  return (
    <aside className="source-assistant-panel">
      <div className="source-assistant-tabs">
        <strong>业务助手</strong>
        <span>协作</span>
        <span>智能审核</span>
      </div>
      <section>
        <h2>单据状态</h2>
        <StatusTag value="open" />
      </section>
      <section data-component="Timeline">
        <h2>审批时间轴</h2>
        {Timeline && TimelineItem ? (
          <Timeline>
            <TimelineItem color="green">创建：销售员张柳昕创建单据</TimelineItem>
            <TimelineItem color="info">提交：已提交至销售经理审批</TimelineItem>
            <TimelineItem color="orange">当前：等待审批处理</TimelineItem>
          </Timeline>
        ) : null}
      </section>
    </aside>
  );
}

function BottomActions({ mode }: { mode: "browse" | "edit" }) {
  return (
    <div className="source-bottom-actions">
      {mode === "browse" ? (
        <Space>
          <Button fieldid="template-browse-back">返回</Button>
          <Button fieldid="template-browse-copy-row">复制行</Button>
          <Button fieldid="template-browse-batch-copy">批量复制</Button>
          <Button type="primary" fieldid="template-browse-edit">
            编辑
          </Button>
        </Space>
      ) : (
        <Space>
          <Button fieldid="template-edit-cancel">取消</Button>
          <Button fieldid="template-edit-save-template">保存为模板</Button>
          <Button fieldid="template-edit-save-draft">保存为草稿</Button>
          <Button fieldid="template-edit-save-new">保存并新增</Button>
          <Button type="primary" fieldid="template-edit-save">
            保存
          </Button>
        </Space>
      )}
    </div>
  );
}

export function MasterDetailBrowseTemplatePage() {
  return (
    <ProConfigProvider size="md" locale="zh_CN">
      <div className="source-bill-page" data-mastergo="941:231567">
        <main>
          <BillHeader mode="browse" />
          <BillDataForm mode="browse" />
          <section className="source-bill-card" data-component="Upload">
            <div className="source-card-title">
              <strong>待签署合同文件</strong>
              <Button fieldid="template-upload">上传附件</Button>
            </div>
          </section>
          <DetailTable mode="browse" />
          <BottomActions mode="browse" />
        </main>
        <AssistantPanel />
      </div>
    </ProConfigProvider>
  );
}

export function MasterDetailEditTemplatePage() {
  return (
    <ProConfigProvider size="md" locale="zh_CN">
      <div className="source-bill-page" data-mastergo="941:226712">
        <main>
          <BillHeader mode="edit" />
          <div className="source-save-hint">暂存中...</div>
          <BillDataForm mode="edit" />
          <section className="source-bill-card" data-component="Upload">
            <div className="source-card-title">
              <strong>待签署合同文件</strong>
              <Button fieldid="template-upload">上传附件</Button>
            </div>
          </section>
          <DetailTable mode="edit" />
          <BottomActions mode="edit" />
        </main>
        <AssistantPanel />
      </div>
    </ProConfigProvider>
  );
}
