# 跨实体详情最小示例（PC）

先按[用途与交付](scenario-delivery.md)判断并绑定本任务 usageIntent。下方 workbench 示例属于演示／调研业务骨架；旧 frame 不能证明用途，代码用途须正常生成无壳、分离资源的交付。已有明确场景的续改不重复问。

只在需求明确给出源字段、目标实体与页面、关联字段及目标键唯一依据时按业务语义适配。以下原文、编码与记录**全为示例和模拟数据**；不得当成用户原文、真实数据或未经授权的记录复制。未提供记录时保留空数据；不能从字段名、样例不重复或整理稿推断关联或全局唯一性。需求不明确时澄清或如实标记未实现。

此例将列表的供应商名称显示为链接，`fieldKeys` 不展示源 `supplierCode`；通过该字段匹配供应商实体的唯一 `code`，不按名称或源行内部 id 匹配。同实体订单号仍通过 `same-record` 打开订单详情。这里的唯一句是**业务前提**：当前关联时检测缺失/重复并拒绝误跳，不保证所有并发写入都阻止重复。要求系统保存时防重的部分应登记未实现；不要宣称完整支持。输出保留 `PARTIAL` 并报告已测与未覆盖项。

订单详情和供应商详情均按模板默认提供真实同实体编辑：逐页声明 `detailEditPolicy:{mode:"editable",sourceQuote:...}`、`edit` 及 `routes.edit`，编辑页提供保存和取消；这不是新增供应商的授权，示例不声明供应商 `create`。用户明确要求某详情只读/禁止编辑时才声明 readonly 并引用原文中的直接完整句。已被引用的目标唯一键不得因编辑或删除造成关联误指；具体可用行为以运行时保护及实际验收为准。

编辑关联时在目标真实记录中选择，保存目标编码和名称；同名项以编码区分。编码是关联身份，名称是显示值：读取业务记录时，依据已声明的 `foreignEditBindings` 和唯一目标编码派生当前目标名称；已打开的非编辑列表和详情也在目标数据集的存储变化后刷新。派生过程只读取目标原始记录，不递归解析关联，也不级联改写来源存储。目标不存在、唯一键缺失或重复、名称缺失时拒绝解析，不能按名称或随意取第一条匹配。未提供 `targetLabelKey` 的旧绑定不做名称派生。

编辑中的草稿不随目标变化自动改写。保存仍在锁内校验当前目标编码和名称；目标改名使草稿名称失效时拒绝保存并保留输入，需重新选择；若记录快照已变化，还需重新打开记录核对。目标被删除或关联键发生不允许的变化时同样拒绝失配。同一交付、同一浏览器来源中的新版本页面对参与关联的来源和目标写入共用 Web Locks，并在锁内重读校验；浏览器不支持锁时拒绝关联写入并保留输入，但可只读浏览。旧版本页面、其他来源或直接修改浏览器存储不参与此协议，不能宣称跨版本或外部写入原子，也不能宣称全局防止重名或级联更新。已生成的旧交付没有目标名称绑定时仍可浏览，不能保存不可靠的关联修改；重新物化时，含可写关联或关联新增承诺的计划需补齐绑定。

新计划若承诺新增或允许修改关联，必须逐字段提供 `targetLabelKey` 和逐字的 `targetLabelSourceQuote`，并让新增/编辑页提供可写的关联显示选择器；不要省略隐藏源键或仅将其当成普通文本输入。仅浏览，或只编辑其他字段且关联字段均不出现或明确只读的旧实例保持兼容。若用户明确要求新增时使用固定关联且不允许改选，才可在 `linkTarget.fixedDefaultSourceQuote` 写入该直接肯定的完整原句，并在计划的实体 `defaults`（实例的 `recordDefaults`）中给出该原文明确的编码与名称；两者必须匹配同一唯一目标。当前只识别“新增订单默认供应商编码为 SUP-A，供应商名称为模拟同名供应商”这类直接句式，复杂、历史或条件表达须澄清；样例值不能作为用户依据。引文和结构检查不能证明来源真实性或完整语义。

本例的 `search`、`advanced-search` 在查询区：只在 `actions` 中声明并配置 `query`，不写 `row` 或 `toolbar` 的 `actionScopes`。若真实动作原句不在页面引文中，在 `semanticReview.findings` 逐字保留该句并绑定 `action:页面键.search`、`action:页面键.advanced-search`，不要凭空指定操作位置。

以下两个代码块是配套的原始需求和 `plan.json`；真实任务必须保留自己的原文、逐字引用、实体/字段/目标与数据，不能直接套用。按照 `SKILL.md` 完成 recommend、语义审查、produce 和真实浏览器验证。

```text
制作订单列表，字段为订单号、供应商名称和金额，支持查询、新增、编辑、删除和高级查询。
订单号点击进入订单详情。
供应商名称点击进入对应供应商详情。
订单列表隐藏供应商编码，并通过它关联供应商详情。
供应商详情显示供应商编码和名称。
订单编辑时选择供应商并保存供应商名称和编码。
供应商编码全局唯一。
模拟订单 O-1、O-2 分别关联供应商编码 S-1、S-2，金额分别为 10、20。
模拟供应商编码为 S-1 和 S-2，名称均为模拟同名供应商。
本次不生成业务流程图。
```

```json
{
  "version": 1,
  "name": "foreign-example",
  "terminal": "pc",
  "title": "订单列表",
  "requirement": "requirements.md",
  "frame": "workbench",
  "theme": "red",
  "semanticReview": {"status":"complete","method":"agent","reviewer":"agent","findings":[{"id":"foreign-link","sourceQuote":"供应商名称点击进入对应供应商详情","status":"resolved","resolution":{"decision":"供应商名称按订单中的隐藏编码匹配供应商详情；唯一性是业务前提。","sourceQuote":"订单列表隐藏供应商编码，并通过它关联供应商详情"},"deliveredBy":["field:OrderList.supplierName","page:SupplierDetail"]}],"rules":[],"unresolved":[]},
  "entities": {
    "order": {"identity":"orderNo","fields":[
      {"key":"orderNo","label":"订单号","type":"text","display":"link","sourceQuote":"订单号","linkTarget":{"entity":"order","page":"OrderDetail","relation":"same-record","sourceQuote":"订单号点击进入订单详情"}},
      {"key":"supplierName","label":"供应商名称","type":"text","display":"link","sourceQuote":"供应商名称","linkTarget":{"entity":"supplier","page":"SupplierDetail","relation":"foreign-key","sourceKey":"supplierCode","targetKey":"code","sourceQuote":"供应商名称点击进入对应供应商详情","sourceKeySourceQuote":"订单列表隐藏供应商编码，并通过它关联供应商详情","targetKeySourceQuote":"供应商编码全局唯一","targetLabelKey":"name","targetLabelSourceQuote":"供应商详情显示供应商编码和名称"}},
      {"key":"supplierCode","label":"供应商编码","type":"text","sourceQuote":"订单列表隐藏供应商编码，并通过它关联供应商详情"},
      {"key":"amount","label":"金额","type":"money","sourceQuote":"金额"}
    ],"records":[{"orderNo":"O-1","supplierName":"模拟同名供应商","supplierCode":"S-1","amount":10},{"orderNo":"O-2","supplierName":"模拟同名供应商","supplierCode":"S-2","amount":20}]},
    "supplier": {"identity":"code","fields":[
      {"key":"code","label":"供应商编码","type":"text","sourceQuote":"供应商详情显示供应商编码和名称"},
      {"key":"name","label":"供应商名称","type":"text","sourceQuote":"供应商详情显示供应商编码和名称"}
    ],"records":[{"code":"S-1","name":"模拟同名供应商"},{"code":"S-2","name":"模拟同名供应商"}]}
  },
  "pages": [
    {"key":"OrderList","title":"订单列表","kind":"list","entity":"order","fieldKeys":["orderNo","supplierName","amount"],"actions":["search","advanced-search","browse","create","edit","delete"],"sourceQuote":"制作订单列表，字段为订单号、供应商名称和金额，支持查询、新增、编辑、删除和高级查询","config":{"linkNavigationRequired":true},"routes":{"detail":"OrderDetail","edit":"OrderEdit"},"query":[{"key":"orderNo","label":"订单号","type":"text","filterKeys":["orderNo"]}]},
    {"key":"OrderDetail","title":"订单详情","kind":"detail","entity":"order","detailEditPolicy":{"mode":"editable","sourceQuote":"订单号点击进入订单详情"},"actions":["edit","return"],"sourceQuote":"订单号点击进入订单详情","routes":{"list":"OrderList","edit":"OrderEdit"}},
    {"key":"OrderEdit","title":"订单编辑","kind":"edit","entity":"order","actions":["save","cancel","return"],"sourceQuote":"制作订单列表，字段为订单号、供应商名称和金额，支持查询、新增、编辑、删除和高级查询","routes":{"list":"OrderList"}},
    {"key":"SupplierDetail","title":"供应商详情","kind":"detail","entity":"supplier","detailEditPolicy":{"mode":"editable","sourceQuote":"供应商详情显示供应商编码和名称"},"actions":["browse","edit"],"sourceQuote":"供应商详情显示供应商编码和名称","routes":{"edit":"SupplierEdit"}},
    {"key":"SupplierEdit","title":"供应商编辑","kind":"edit","entity":"supplier","actions":["save","cancel"],"sourceQuote":"供应商详情显示供应商编码和名称","routes":{"detail":"SupplierDetail"}}
  ],
  "businessFlowDiagram": {"choice":"skip","sourceQuote":"本次不生成业务流程图"},
  "requirementCoverage": {"unimplemented":[],"approximated":[],"attested":[{"sourceQuote":"订单编辑时选择供应商并保存供应商名称和编码","evidence":"field:OrderEdit.supplierName"},{"sourceQuote":"供应商编码全局唯一","evidence":"field:OrderList.supplierName"},{"sourceQuote":"模拟订单 O-1、O-2 分别关联供应商编码 S-1、S-2，金额分别为 10、20","evidence":"field:OrderList.orderNo"},{"sourceQuote":"模拟供应商编码为 S-1 和 S-2，名称均为模拟同名供应商","evidence":"field:SupplierDetail.code"}]},
  "requirementAttestation": {"delivered":"PARTIAL","reason":"唯一编码是业务前提；关联时检查当前数据，不保证所有并发写入唯一性。"}
}
```

字段 target 中的引文分别证明链接要求、源键、目标名称字段和目标唯一前提；机器仅校验结构及引文，不证明实体语义或用户授权。目标不存在、非唯一、唯一性未经确认、复杂条件或历史语境，均不得推成已实现；组合布局目前不支持跨实体。跨实体链接由列表字段的 `linkTarget` 指向目标详情，页面内部的 `routes.list`、`routes.detail` 和 `routes.edit` 仍只能指向同一数据集，不能把供应商详情的 `routes.list` 指向订单列表。未明确要求返回时，独立目标详情无需虚构返回动作或同实体列表；工作台保留已打开的来源列表页签。若需求明确要求目标详情通过返回按钮回到不同实体的来源列表，当前通用路由不支持该声明，应如实登记未实现或澄清，不能删掉要求后声称完成。
