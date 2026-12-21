import React, { useRef } from "react";
import { Button, Space } from "@tinper/next-ui";
import { SearchForm, DataTable } from "tne-tinpernextpro-fe";

const mockRows = [
  { id: "1", code: "SO-202605-001", customer: "华东制造有限公司", type: "销售订单", status: "待审批", amount: 246800, date: "2026-05-20" },
  { id: "2", code: "SO-202605-002", customer: "北京智能装备集团", type: "服务订单", status: "已生效", amount: 89300, date: "2026-05-19" },
];

export default function StandardListPage() {
  const tableRef = useRef(null);

  const request = async ({ page, params }) => {
    console.log("query", page, params);
    return { success: true, data: mockRows, total: mockRows.length };
  };

  return (
    <div className="bip-page">
      <header className="bip-page-header">
        <div>
          <div className="bip-breadcrumb">销售管理 / 订单中心</div>
          <h2>订单列表</h2>
        </div>
        <Space>
          <Button fieldid="order_list_refresh">刷新</Button>
          <Button type="primary" fieldid="order_list_create">新增订单</Button>
        </Space>
      </header>

      <SearchForm
        fieldid="order_list_search"
        defaultCollapsed
        collapsedNumber={1}
        showSelected
        instant
        onSearch={(values) => tableRef.current?.queryData({ params: values })}
        submitter={{ searchConfig: { submitText: "查询", resetText: "重置" } }}
      >
        <SearchForm.Item inputType="input" label="订单编号" name="code" />
        <SearchForm.Item inputType="input" label="客户" name="customer" />
        <SearchForm.Item inputType="select" label="状态" name="status" options={[{ label: "待审批", value: "pending" }, { label: "已生效", value: "effective" }]} />
        <SearchForm.Item inputType="rangepicker" label="单据日期" name="dateRange" />
      </SearchForm>

      <DataTable
        ref={tableRef}
        fieldid="order_list_table"
        rowKey="id"
        request={request}
        pagination
        showModeSwitch
        showSelectionFilter
        rowSelection={{}}
        showRowNum
        isDragColumn
        isFilterColumn
        operationTypeProps={{ maxCount: 3, rowActiveKeysMode: true }}
        operationItems={[
          { key: "view", text: "浏览" },
          { key: "edit", text: "编辑" },
          { key: "delete", text: "删除", otherProps: { danger: true } },
        ]}
        operationClick={(record, item) => console.log("operation", record, item)}
        renderToolBar={() => (
          <Space>
            <Button type="primary" fieldid="order_batch_approve">批量审批</Button>
            <Button fieldid="order_export">导出</Button>
          </Space>
        )}
      >
        <DataTable.Column dataIndex="code" title="订单编号" sorter="string" />
        <DataTable.Column dataIndex="customer" title="客户" />
        <DataTable.Column dataIndex="type" title="订单类型" />
        <DataTable.Column dataIndex="status" title="状态" filterType="dropdown" />
        <DataTable.Column dataIndex="amount" title="金额" sorter="number" contentAlign="right" />
        <DataTable.Column dataIndex="date" title="单据日期" sorter="date" />
      </DataTable>
    </div>
  );
}
