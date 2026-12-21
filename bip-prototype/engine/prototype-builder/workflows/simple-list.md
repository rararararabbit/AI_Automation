# 简单 PC 列表生成示例

先按[用途与交付](scenario-delivery.md)判断本任务用途并用 `prepare --usage-intent <用途声明.json>` 绑定；已有明确用途和壳选择不重复问；缺少壳选择时先澄清，不能从“仅列表”自行推断无壳。下方业务骨架中的 workbench 仅用于演示／调研，不能替用户决定用途；真实计划须保留本次 usageIntent，代码用途改用无壳＋分离文件的正常交付路径。

适用于需求明确为单一业务对象的标准列表，且字段和动作已列明。Agent 仍需检查用户原文、页面关系和真实业务语义。有复杂布局、多个对象、范围冲突或不支持的能力时，使用完整规划契约。此示例只是结构参考，每次均从当前需求独立写入 plan，不能把示例业务带入用户项目。列表直接复用标准查询区、工具栏和表格；操作区保持原标准主/次按钮，表格行操作使用默认文字按钮，模板实验室与正确业务生成页保持一致；不得编造顶部标题区、面包屑、说明或统计卡片，标题用于工作台服务页签而不重复放入列表内容区。

## 标准列表的卡片视图

选择左表右卡时，以 `StandardListTinperTemplate` 为入口，列表声明 `browse`，由 `routes.detail` 指向同实体的详情。点工具栏“卡片视图”，本页显示左侧紧凑列表和右侧详情卡。点另一条记录，右侧详情随之切换。点“列表视图”回到全幅表格。此草案只含列表与详情两个页面模型，外壳沿用本次确认的选择。维护动作及参照数据按原文逐项审查，待决时保留草案状态。

如果原文要求在右侧表单修改选中记录，请在列表声明 `edit` 和 `row/edit` 的 `businessDialogs`，给这条操作设置 `cardPresentation: "inline"`。以 `fieldKeys` 列出原文允许修改的字段。卡片视图在右栏编辑，保存后显示该记录的新值，取消后恢复浏览。该声明属于列表操作，详情页自身的生产审查仍按其 `detailEditPolicy` 执行。

浏览器按实例页面记住表格／卡片选择。左右视图共用同一筛选表单和查询方案。卡片面板的刷新保留查询条件并回第一页，新增沿用列表上已声明的业务操作。没有数据、筛选无匹配、右侧无可浏览记录时分别呈现相应提示；可见的操作取决于实际配置。

## 显式要求脱敏的字段

上游先把列表数据加工成已脱敏 DTO。例如手机号字段以 `type: "text"`、`readonly: true` 声明，记录中仅放 `138****0000`。在字段上声明 `protectedDisplay: {format: "phone", sourceQuote: "手机号默认脱敏显示，只有经授权才能查看完整手机号", reveal: "host"}`；引文须来自当前原文。支持 phone、landline、email、bankCard、text、number，通过校验的遮罩值才可进入离线页面。只需要脱敏展示时省略 reveal。

在线宿主如需开放查看，应在安全同源页面提供 `window.PrototypeBuilderDisclosure.read({dataset,recordId,fieldKey})`。宿主服务逐次依据当前认证会话校验记录及字段的查看权；授权成功才返回与请求标识一致的 `{dataset,recordId,fieldKey,value}`，拒绝或失效时拒绝 Promise。前端只在当前值旁临时显示响应，再点眼睛或离开后清理，数据模型、浏览器存储和导出始终保留原 DTO。会话授权、后端数据及审计由实际宿主提供。文件模式和离线导出只提供脱敏值。

## 标准列表增删改示例

将用户输入逐字保存在项目目录的 `requirements.md`。以下示例原文为：

```text
制作采购订单列表页，字段有订单号、供应商、金额、状态、下单日期，要能查询、新增、编辑、删除和高级查询。本次不生成业务流程图。
```

执行 recommend 登记本需求审计凭据，并检查项目记忆。根据原文完成语义审查；查询条件未指定时可使用现有字段配置基本查询，标明推断。新增和编辑需要对应编辑页；默认将本实体编码或名称字段声明为 `display: "link"`，为列表声明 `browse` 和同数据集详情页并连接 `routes.detail`，详情默认声明 `detailEditPolicy: {mode:"editable", sourceQuote:...}`、真实编辑动作及同实体编辑页；用户明确只读时以原文逐字依据声明 readonly；必须根据业务语义确定字段，不把供应商等关联对象字段误作本实体名称。用户明确不需要详情或浏览时遵从用户要求，不声明该入口。显式指定编辑页路由，避免新增详情页改变未指定的保存去向。用户明确否定的动作必须从计划中排除，例如“不需要删除”时不声明 `delete`。Agent 须结合上下文判断肯定、否定及冲突，机器引文检查只验证文本存在；机器不会可靠判断否定及其对象范围，须由 Agent 结合上下文审查，必要时向用户澄清；没有明确枚举的状态用文本字段，不推断审批流程或业务状态。本示例提供两条明确标记的模拟记录供验证；用户未提供数据、也未要求空表且需要验证查询时，提供至少两条模拟记录，确保所配置查询字段的值可区分，并在结果中标明其并非真实业务数据。用户要求空表时遵循原要求；不得编造状态枚举、审批含义或真实公司。`sourceQuote` 必须逐字摘自用户原文，用户未指定流程图时需取得本次选择。

当真实需求原文包含完整模拟数据句时，可以把该**完整原句**作为一条 `attested` 登记，避免逗号拆出的各个值分别占用控件证据。示例（仅用于说明，不能照抄为用户需求或数据）：若在上面的示例需求后追加“模拟记录 PO-DEMO-001 的供应商为模拟供应商甲，金额 100；模拟记录 PO-DEMO-002 的供应商为模拟供应商乙，金额 200。”，示例计划的两条 `records` 恰好包含这些值，则在示例计划中可加：

`{"sourceQuote":"模拟记录 PO-DEMO-001 的供应商为模拟供应商甲，金额 100；模拟记录 PO-DEMO-002 的供应商为模拟供应商乙，金额 200。","evidence":"page:PurchaseOrderList"}`

该对象放在 `requirementCoverage.attested` 数组里，`sourceQuote` 必须直接逐字来自当前原文，`evidence` 必须是实际交付控件，且不能与其他 attested 条目复用。**这仅登记引文和控件存在，不能证明数据正确或功能实现**：仍须逐条对照交付数据与原文，包括每张单据的所有字段及明细，并用浏览器验证查询和刷新；未核实或有缺口时保持 `requirementAttestation.delivered: "PARTIAL"` 并如实说明。不要把未实现的计算、权限或其他业务规则放进此项冒充完成。若原文没有提供该句，不得补写或套用此示例。

使用本例配置时，先核对以下约束：

- `browse` 的正向 `actionScopes` 引文不能是完整直接否定详情或浏览的句子。该检查不判断条件、历史、复合句或其他控件的语义；Agent 仍须审查用户的否定及其实际范围。
- 查询条件的 `type` 使用 `text`、`dateRange`，或省略；选项通过 `options` 声明，不使用 `type: "options"`。文本、日期范围、选项三类各支持最多 3 个独立条件，同类型条件按各自 `key` 分别渲染、筛选及保存方案，不为通过校验强行合并公司、工厂、成本中心等不同业务字段。仅当需求明确为一个输入框搜索多个文本字段时，才用该查询的 `filterKeys` 列出实际字段，显示标签应准确表达全部过滤字段，例如“订单号或供应商”。`filterKeys` 只用于文本查询且不能为空，日期范围和选项查询不写该属性。
- 状态枚举由需求明确提供时才配置；如需配置 `statusColors`，颜色仅使用 `blue`、`success` 或 `warning`。未声明枚举时沿用本例文本字段，不补造审批含义。
- 普通新增可按本例声明 `create`，无需配置 `config.toolbar`。若确需声明 toolbar，其配置必须包含字符串 `createLabel`，具体新增来源仍按用户原文或明确确认审查。
- 需求原文按收到的格式逐字保存。逐项核对 `sourceQuote` 出自原文，页面引文覆盖包含技能调用前缀的完整首个分句，字段和动作分别引用对应原文；若记录 `semanticReview.findings`，每项须有原文 `sourceQuote`、`status:"resolved"`、`resolution` 的 `decision` 与引文，以及严格档的实际 `deliveredBy` 控件键。未解决项如实保留；分析说明另存，不能替换原文。`attested.evidence` 或 `semanticReview.findings[].deliveredBy` 引用动作时必须写实际控制键，例如列表页搜索为 `action:PurchaseOrderList.search`，并确认对应页面确实声明该动作。不能仅写 `action:search` 或凭空声明控制。

用户已明确图选择时，保留其原句和选择；若当前审计器无法接受原文的写法，报告具体限制并澄清，不修改用户原文以通过审计。

以下 `plan.json` 与示例原文配套，字段、动作、查询和图选择随实际需求调整。先核对 `semanticReview`、覆盖情况和交付声明，再运行生成；不能照搬空数组当作已完成审查。

```json
{
  "version": 1,
  "name": "purchase-order-list",
  "terminal": "pc",
  "title": "采购订单列表",
  "requirement": "requirements.md",
  "frame": "workbench",
  "theme": "red",
  "semanticReview": {
    "status": "complete",
    "method": "agent",
    "reviewer": "agent",
    "findings": [
      {
        "id": "identity-entry",
        "title": "核对本实体编码和名称入口",
        "summary": "订单号是采购订单编码，供应商是关联对象；原文未列出订单名称。",
        "sourceQuote": "订单号、供应商、金额、状态、下单日期",
        "status": "resolved",
        "resolution": {
          "decision": "订单号打开同一订单详情，保留模板默认的同实体编辑入口；供应商保持普通文本，不虚构订单名称。",
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        },
        "deliveredBy": ["field:PurchaseOrderList.orderNo", "action:PurchaseOrderList.browse", "page:PurchaseOrderDetail"]
      }
    ],
    "rules": [],
    "unresolved": []
  },
  "entities": {
    "purchaseOrder": {
      "identity": "orderNo",
      "fields": [
        {
          "key": "orderNo",
          "label": "订单号",
          "type": "text",
          "display": "link",
          "linkTarget": {"entity": "purchaseOrder", "page": "PurchaseOrderDetail", "relation": "same-record", "sourceQuote": "订单号"},
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        },
        {
          "key": "supplier",
          "label": "供应商",
          "type": "text",
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        },
        {
          "key": "amount",
          "label": "金额",
          "type": "money",
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        },
        {
          "key": "status",
          "label": "状态",
          "type": "text",
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        },
        {
          "key": "orderDate",
          "label": "下单日期",
          "type": "date",
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        }
      ],
      "records": [
        {
          "orderNo": "PO-DEMO-001",
          "supplier": "模拟供应商甲",
          "amount": 100,
          "status": "",
          "orderDate": "2026-01-01"
        },
        {
          "orderNo": "PO-DEMO-002",
          "supplier": "模拟供应商乙",
          "amount": 200,
          "status": "",
          "orderDate": "2026-01-02"
        }
      ]
    }
  },
  "pages": [
    {
      "key": "PurchaseOrderList",
      "title": "采购订单列表",
      "kind": "list",
      "entity": "purchaseOrder",
      "actions": [
        "search",
        "advanced-search",
        "browse",
        "create",
        "edit",
        "delete"
      ],
      "sourceQuote": "制作采购订单列表页，字段有订单号、供应商、金额、状态、下单日期，要能查询、新增、编辑、删除和高级查询",
      "config": {"linkNavigationRequired": true},
      "routes": {"detail": "PurchaseOrderDetail", "edit": "PurchaseOrderEdit"},
      "query": [
        {
          "key": "orderNo",
          "label": "订单号或供应商",
          "type": "text",
          "filterKeys": [
            "orderNo",
            "supplier"
          ]
        }
      ]
    },
    {
      "key": "PurchaseOrderDetail",
      "title": "采购订单详情",
      "kind": "detail",
      "entity": "purchaseOrder",
      "detailEditPolicy": {"mode": "editable", "sourceQuote": "订单号"},
      "actions": ["edit", "return"],
      "sourceQuote": "制作采购订单列表页，字段有订单号、供应商、金额、状态、下单日期，要能查询、新增、编辑、删除和高级查询",
      "routes": {"list": "PurchaseOrderList", "edit": "PurchaseOrderEdit"}
    },
    {
      "key": "PurchaseOrderEdit",
      "title": "采购订单编辑",
      "kind": "edit",
      "entity": "purchaseOrder",
      "actions": [
        "save",
        "cancel",
        "return"
      ],
      "sourceQuote": "查询、新增、编辑、删除和高级查询",
      "routes": {
        "list": "PurchaseOrderList"
      }
    }
  ],
  "businessFlowDiagram": {
    "choice": "skip",
    "sourceQuote": "本次不生成业务流程图"
  },
  "requirementCoverage": {
    "unimplemented": [],
    "approximated": []
  },
  "requirementAttestation": {
    "delivered": "PARTIAL",
    "reason": "待浏览器验证查询、新增、编辑、删除和高级查询。"
  }
}
```

从技能根目录运行，路径替换成当前项目目录。`prepare` 依次执行原有 catalog 与 recommend 并输出两者；如需单独保存能力目录，可再加 `--catalog-output`。也可继续分别执行原命令：

```sh
node scripts/requirement-plan.mjs prepare --requirement "/项目/requirements.md" --terminal pc --memory "/项目" --recommend-output "/项目/recommendation.json"
node scripts/produce.mjs --plan "/项目/plan.json" --project "/项目" --out "/项目/delivery"
node scripts/verify.mjs pc "/项目/delivery" --browser --browser-profile interaction --browser-gate --coverage-audit "/项目/.prototype-builder"
```

检查标准首页、左侧“常用”及默认动态展开；常用与首页快捷应用按生成服务各有一个入口，不单列详情、编辑或新增页。首次仅打开主列表，其余页面按操作打开；切换页签保持整体导航主页焦点和左侧内容，示意导航不可切换。列表页签用服务名，已有记录详情／编辑页签用完整编码。详情“新增”独立放在操作区第一位；单个编辑按钮四角完整。编辑底栏保留“取消、保存为草稿、保存并新增、保存”，实测草稿恢复及保存并新增，禁止新增的实体不得借入口创建。实际操作匹配及空结果查询、重置、高级查询、新增、编辑和删除。用户要求高级查询时如本例声明 `advanced-search` 动作，标准列表基于查询项与列表字段提供筛选；该动作无需仅因其名称写入 `requirementCoverage.attested`。不把按钮存在当作功能通过。最终报告引用命令打印的“本次浏览器报告”路径对应的浏览器报告，并分别记录资源、交互、像素以及未覆盖项。示例的 `PARTIAL` 是构建前声明，验证后保持计划与交付中的原标记，同时如实报告之后取得的验证结果；不必仅为改成 `FULL` 而重建。若业务内容或实现有变更，重新生成并验证新的交付。编辑页未声明保存去向时沿用兼容默认行为，用户指定去向时按规划契约填写。完整字段、流程图门禁和例外见 [规划契约](../assets/runtime/references/production-workflow.md) 与 [生产流程](production.md)。

简单一次性任务若已检查项目规则且无新增可复用经验，保留并引用生成回执和浏览器报告即可；`produce` 已记录自身运行，独立 `verify --browser` 的报告按输出路径保存，不自动进入项目记忆。需要后续复用或用户要求额外留档时再按 [项目记忆流程](memory.md) 登记。

`interaction` 在单一视口执行交互序列，报告中会列出未验证视口。需要多视口验收时将 profile 改为 `full`，并以其独立结果报告。

编辑页返回去向：当该编辑页需求明确要求返回列表时，在该页计划中声明 `returnNavigation: {"target":"list","sourceQuote":"支持保存、取消和返回列表"}`；引文必须是该页原文中完整且直接的句子。本版只识别 `返回列表` 或示例句式，条件、否定、历史描述不可据此声明；未指定目标则省略并保留原返回行为。保存成功去向仍单独使用 `saveNavigation`。原文映射和语义仍需核对。

## 列下汇总

标准列表的可加总金额、数量列须随生成结果提供本页小计和查询结果合计。按实际语义审查字段 `sum:true/false`，特别保留不求和的显式选择；推荐默认、精度及真实浏览器验证见 [标准列表的小计与合计](standard-list-summary.md)。
