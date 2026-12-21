# 本地采购收货联动（POC）

仅用于标准 PC 模板的浏览器本地模拟，`receiptLink` 和 `detailTotal` 均不支持与组合布局同时使用。保存的收货明细是数量来源：每次读取重新按来源订单及订单明细 id 求和，只累计合格数量；拒收单独保留；剩余为订单数量减合格累计量。保存重复执行不会重复累计。合格累计不得超过订单行订购数量，小数数量按精确十进制累计和比较；超量保存被拒绝并保留当前输入及此前已保存数据。这里没有库存过账、审批或应付逻辑。

在收货实体声明 `receiptLink`，所有键都使用该计划实际的字段名，不依赖特定示例或中文字段名称：

```json
{
  "orderEntity": "purchaseOrder",
  "orderKey": "orderNo",
  "receiptOrderKey": "sourceOrder",
  "orderDetails": "detail",
  "receiptDetails": "detail",
  "receiptLineKey": "sourceLineId",
  "orderQuantity": "quantity",
  "receiptOrderQuantity": "orderQuantity",
  "acceptedQuantity": "accepted",
  "rejectedQuantity": "rejected",
  "receivedQuantity": "received",
  "remainingQuantity": "remaining",
  "orderSummary": {"received":"receivedTotal","remaining":"remainingTotal","progress":"receiptProgress"},
  "sourceQuote": "填写实际原始需求中的本地分批收货依据"
}
```

`orderSummary` 可省略；声明的汇总字段必须在订单实体字段中。详情和编辑页使用这两个明细来源时都必须包含相关字段。订单行身份使用既有 `details.<source>[].id`；收货的 `receiptLineKey` 必须引用所选来源订单里的该 id。订单明细和收货明细里的已收、剩余字段使用映射所指的同名键。收货明细的订单数量，以及所有已收、剩余和汇总字段自动只读。

映射参与构建、页面数据装载、记录读取、保存校验和跨页刷新；缺少映射或字段结构不正确不能宣称支持。保存时会明确拒绝负数、无效数字、不存在的来源订单和不属于该订单的来源行。取消编辑仍使用原模板行为。导航继续使用真实页面及既有路由，不能将字段联动等同于已交付所有跨页入口。

定向验证：`node --test tests/local-receipt-link.test.mjs`。测试通过真实生成页验证195/5、120+80、重复保存、编辑减量重算、保存重开、打开列表同步、201及120+81超量拒绝、0.1+0.2精确满额与0.1+0.21拒绝、负数和错单行；完整业务流程图及完整采购字段另行验收。

显式 `--partial-preview` 的 POC 链路仅检验本地模拟记录的唯一键及真实关联，不要求原文额外承诺生产级全局唯一，也不需要伪造 `attested`。自然措辞的乘法及非负依据须实际存在于原始材料；执行仍仅允许两因子非负乘法、两位 half-up，结果仍为 `INCOMPLETE`。完整生成路径保留原严格检查。

## 订单总额与收货记录入口

订单实体按需声明 `detailTotal`：`{"source":"detail","amount":"amount","target":"totalAmount","sourceQuote":"需求中订单总额的实际依据"}`。`source` 是真实明细来源，`amount` 必须是已声明的两位乘法行金额，`target` 必须是订单字段中的数值字段。运行时先将各行按原规则舍入到两位，再用精确十进制求和；列表、详情、编辑和保存重开统一派生，表头不可编辑。空明细为 0.00，无效输入时总额显示待修正，保存仍被拒绝。此处不新增任意公式或其他财务政策。

若要在关联表显示每笔合格/拒收合计，可在已有 `receiptLink` 加 `receiptSummary: {"accepted":"acceptedTotal","rejected":"rejectedTotal"}`，相应字段须在收货实体以 number/money 声明。它们由该笔收货明细派生并只读；拒收不计入订单已收。

订单标准详情页可复用原生 Tab：
```json
{"key":"receipts","source":"receipts","label":"收货记录","relatedRecords":{"entity":"purchaseReceipt","sourceKey":"orderNo","targetKey":"sourceOrder","page":"ReceiptDetail","identity":"receiptNo","sourceQuote":"可从订单进入对应收货信息，订单与收货单的关联应可追溯。"}}
```
在 `config.tables["detail-receipts"].columns` 声明需要显示的收货表头字段，编号列 `receiptNo` 使用 `type:"link"`，其余列使用真实类型；无需复制关联记录到订单明细。字段映射必须与 `receiptLink` 一致，目标为真实的收货详情页；表格只读，不接受任意跨实体关系。运行时读取已保存的全部关联收货记录，按当前订单过滤；无记录显示原生空态。点第二笔收货可进入第二笔详情，编辑保存后仍可返回原订单及收货记录 Tab。返回参数只允许已声明来源页、Tab 和仍匹配关系的真实记录。
