import React, { useRef } from "react";
import { Button, Space } from "@tinper/next-ui";
import { DataForm, EditTable } from "tne-tinpernextpro-fe";

const initialValues = {
  code: "SO-202605-001",
  customer: "华东制造有限公司",
  type: "销售订单",
  status: "待提交",
  org: "用友网络华东大区",
  owner: "张明",
  date: "2026-05-20",
  remark: "客户要求本周内完成审批并安排发货。",
};

const detailRows = [
  { id: "1", materialCode: "MAT-1001", materialName: "智能终端 A", quantity: 120, price: 1280, amount: 153600 },
  { id: "2", materialCode: "MAT-2048", materialName: "安装服务包", quantity: 1, price: 93200, amount: 93200 },
];

export default function FormEditPage() {
  const formRef = useRef(null);

  const onSave = async () => {
    const values = await formRef.current?.validateFields();
    console.log("save order", values);
  };

  return (
    <div className="bip-page">
      <header className="bip-page-header">
        <div>
          <div className="bip-breadcrumb">销售管理 / 订单中心 / 编辑</div>
          <h2>编辑销售订单</h2>
        </div>
        <Space>
          <Button fieldid="order_cancel">取消</Button>
          <Button fieldid="order_draft">暂存</Button>
          <Button type="primary" fieldid="order_save" onClick={onSave}>保存</Button>
        </Space>
      </header>

      <DataForm
        ref={formRef}
        fieldid="order_edit_form"
        formMode="edit"
        formLayout="auto"
        labelWidth={90}
        initialValues={initialValues}
        requiredKeys={["customer", "type", "org", "date"]}
        disabledKeys={["code", "status"]}
      >
        <DataForm.Item inputType="input" label="订单编号" name="code" />
        <DataForm.Item inputType="reftable" label="客户" name="customer" />
        <DataForm.Item inputType="select" label="订单类型" name="type" options={[{ label: "销售订单", value: "sale" }, { label: "服务订单", value: "service" }]} />
        <DataForm.Item inputType="input" label="状态" name="status" />
        <DataForm.Item inputType="reftree" label="销售组织" name="org" />
        <DataForm.Item inputType="inputselect" label="业务员" name="owner" />
        <DataForm.Item inputType="date" label="单据日期" name="date" />
        <DataForm.Item inputType="textarea" label="备注" name="remark" colSpan={24} />
      </DataForm>

      <EditTable fieldid="order_edit_detail" rowKey="id" data={detailRows} pagination={false}>
        <EditTable.Column dataIndex="materialCode" title="物料编码" required inputType="reftable" />
        <EditTable.Column dataIndex="materialName" title="物料名称" />
        <EditTable.Column dataIndex="quantity" title="数量" required inputType="number" />
        <EditTable.Column dataIndex="price" title="单价" inputType="number" />
        <EditTable.Column dataIndex="amount" title="金额" contentAlign="right" />
      </EditTable>
    </div>
  );
}
