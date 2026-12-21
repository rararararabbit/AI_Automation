import React from "react";
import { Button, Space } from "@tinper/next-ui";
import { DataForm, DataTable } from "tne-tinpernextpro-fe";

const initialValues = {
  code: "SO-202605-001",
  customer: "华东制造有限公司",
  type: "销售订单",
  status: "待审批",
  org: "用友网络华东大区",
  owner: "张明",
  date: "2026-05-20",
  remark: "客户要求本周内完成审批并安排发货。",
};

const detailRows = [
  { id: "1", materialCode: "MAT-1001", materialName: "智能终端 A", quantity: 120, price: 1280, amount: 153600 },
  { id: "2", materialCode: "MAT-2048", materialName: "安装服务包", quantity: 1, price: 93200, amount: 93200 },
];

export default function FormBrowsePage() {
  return (
    <div className="bip-page">
      <header className="bip-page-header">
        <div>
          <div className="bip-breadcrumb">销售管理 / 订单中心 / 浏览</div>
          <h2>销售订单 SO-202605-001</h2>
        </div>
        <Space>
          <Button fieldid="order_back">返回</Button>
          <Button fieldid="order_approve">审批</Button>
          <Button type="primary" fieldid="order_edit">编辑</Button>
        </Space>
      </header>

      <DataForm fieldid="order_browse_form" formMode="browse" formLayout="auto" labelWidth={90} initialValues={initialValues}>
        <DataForm.Item inputType="input" label="订单编号" name="code" />
        <DataForm.Item inputType="input" label="客户" name="customer" />
        <DataForm.Item inputType="input" label="订单类型" name="type" />
        <DataForm.Item inputType="input" label="状态" name="status" />
        <DataForm.Item inputType="input" label="销售组织" name="org" />
        <DataForm.Item inputType="input" label="业务员" name="owner" />
        <DataForm.Item inputType="date" label="单据日期" name="date" />
        <DataForm.Item inputType="textarea" label="备注" name="remark" colSpan={24} />
      </DataForm>

      <DataTable fieldid="order_browse_detail" rowKey="id" data={detailRows} pagination={false} showRowNum>
        <DataTable.Column dataIndex="materialCode" title="物料编码" />
        <DataTable.Column dataIndex="materialName" title="物料名称" />
        <DataTable.Column dataIndex="quantity" title="数量" contentAlign="right" />
        <DataTable.Column dataIndex="price" title="单价" contentAlign="right" />
        <DataTable.Column dataIndex="amount" title="金额" contentAlign="right" />
      </DataTable>
    </div>
  );
}
