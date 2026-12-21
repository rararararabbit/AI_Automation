# 组件功能验收输入

本输入只验证现有字段、集合和默认表单动作，不宣称是某个原业务完整页面。

## 页面：组件功能样例

移动端表单，字段与明细：
Title 名称 text
Amount 金额 number
Enabled 启用 switch
Checked 勾选 checkbox
Supplier 供应商 radio
Category 分类 selector
BillDate 单据日期 datetime
Remark 备注 textarea
Lines.Code 物料 text
Lines.Quantity 数量 number

动作 save, save-next, cancel, return, expand, upload, required-only。保留初值、0、false、数组选择值；分类 B 禁用。明细只有只读展示和非空检查。只看必填项隐藏非必填字段及更多按钮，关闭后保留值。

语义审查：范围明确，未发现互斥规则或未支持动作。
