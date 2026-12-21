# 需求规划、组合布局与经验复用

PC 先按[用途与交付](../../../workflows/scenario-delivery.md)判断并绑定 `plan.usageIntent`，公开 prepare 携带 `--usage-intent <用途声明.json>`；明确场景的延续不重复问，未知或冲突不得默认演示。PC 指标看板可选 `kind: dashboard`，将已审查的指标与筛选放入 `pages[].config.dashboard`。演示／调研使用 `frame: workbench`，代码用途使用 `frame: none` 与分离资源交付；用途依据与其他来源门禁均须保留；`USAGE_INTENT_REVIEW` 必须实际审查并绑定当前入口的 `shell:frame=...` 控制。移动保持原 none/app 与静态目录契约，新代码出口不扩展移动支持。详细契约和离线验收见[看板指南](../../../references/dashboard-guide.md)。

本入口把 Agent 的需求理解接到确定性生成脚本。结构推荐不会冒充语义理解或自动签核。Agent先读取原始材料，处理实质冲突，再编写规划；无需为已明确的要求追加确认。

## 业务选择先于控件映射

字段或查询涉及业务对象引用、枚举／状态选项、期间选择时，规划前必须读取[业务选择、参照与日期时间](../../../workflows/reference-and-temporal.md)，逐项完成业务选择判断；不等用户明确写出树参照、表格参照或多选。普通输入、固定枚举、业务期间和档案引用先按含义区分，“类型／类别／分类”等字段名只能提供候选，不能直接决定控件。

分别审查业务对象与来源、候选结构、展开方式、单／多选和保存值。基于角色实际可选范围、额外识别列以及层级承担的作用选择；演示记录条数不是档案规模，全部数据库条数也不是当前用户的可选量。选树节点与用分类树筛另一组记录不同，树状表、树卡、常驻已选区、穿梭、多维和级联也不能相互替代。完整场景表、官方版本及图文冲突处理见专题。

显式数据、空数组、列、默认值和配置优先，完整原文能够判明的直接采用，不重复询问，不补猜测的候选或关联。字段值、选择草稿、查询和分类定位分别审查，默认查询／根分类定位不等于默认字段值；关联过滤与回填也分别声明。把结论和真实来源写入现有规划与语义审查，而不是让字段名推断或模板演示映射替代审查。

当前正式参照渲染仍仅支持 `list/tree/table`，页面 `tree-list` 不代表支持字段中的树表参照。未知信息保持 NEEDS_REVIEW；已明确但未支持的结构或行为登记真实能力缺口，保留 PARTIAL／NEEDS_REVIEW 并按现有覆盖门禁处理，不能改成近似类型或删除原要求后声明 FULL。规范中的能力不等于实现承诺；计划只使用已经发布的参数，具体交互和视觉仍按同型组件证据验证。

匹配产生的 `referenceScenario` 版本 1 记录对象、结构、展开方式、选择目标、树的作用、必要特性及连续原文位置，字段均依正式合同填写；结构细节见专题。正式规划与原生实例按原 source 重新计算，并校验表头／明细／查询的字段归属及最终控件，不能删去元数据或手写一份元数据来绕过门禁。原文待确认或实质冲突进入带来源的 pending，不伪造成一个未实现特性，也不跨同名字段借用证据。

真实档案没有候选来源时保持空态。已有明确适用业务域、允许演示且版本化的字典可按来源继续使用，包括用户要求的能源自来水 9%／光伏 13% 及单位示例；它属于本地演示，不是企业税务规则。显式候选及空数组、普通枚举、自由文本、自定义字典和禁止演示要求优先；不套用到其他业务。具体适用与单位保护按[独立演示配置](../../../workflows/document-line-items.md#可审查草案与独立演示配置)。基本／高级查询中的平铺参照均使用标准 Select；树和表格仍遵守各自模态草稿边界，不能把查询场景作为放宽组件匹配的例外。

## 一条实际生成链

从 skill 根目录运行，路径可包含空格，保持引号：

```sh
node scripts/requirement-plan.mjs recommend --requirement "/项目/requirements.md" --terminal pc --memory "/项目" --output "/项目/recommendation.json"
node scripts/produce.mjs --plan "/项目/plan.json" --project "/项目" --out "/项目/output/交付"
```

第一条按 `## 页面：名称` 拆分页面并推荐正式模板/布局配方；单段同时包含列表与详情等范围时保留歧义，不随意挑一种。第二条消费 Agent 审查过的规划，依次物化原生v2实例、绑定需求与审查指纹、运行现有PC或移动构建器、按需生成组合工作区、校验资源并原子发布。构建不通过时不替换原交付。移动已有交付使用移动清单规则保护，PC使用PC规则。

生成输入、建议、日志和构建证据新写入项目 `.prototype-builder/<run-id>/`，记忆位于该项目 `memory/`；历史 `.yondesign/`、`.smartbuilder/` 仅按兼容规则读取。验收业务流程仍须打开浏览器实际操作；资源检查通过不等于像素或业务签核。

## 标准 PC 的业务验收口径

列表、详情和编辑单据在规划、构建后验证及原生验收中共同使用 [单据展示与数据边界](../../../workflows/document-line-items.md#展示与数据验收的边界)；涉及必填时使用 [逐字段及条件规则](../../../workflows/required-rules.md#条件必填零值和保存证据)，登记真实操作结果时使用 [当前产物与证据范围](../../../workflows/delivery-timing.md#按实际业务范围判定操作证据)。这些是正式生产与验收输入，不依赖仓库外 QA 文件。具体业务字段、精度和初始记录仍来自本项目已审计划，独立浏览器或构建 PASS 不自动成为原生 T1。

## 普通列表规划示例

这是演示／调研场景的最小 PC 结构示例，包含查询、新增、编辑、删除、保存与工作台壳。复用时先填写本任务真实用途声明，不能从示例 frame 推断用户用途；代码用途改用已绑定的无壳和分离文件契约。它不能当成用户业务方案：必须保留用户需求原文，按真实需求重新编写字段、动作、引文、审查与覆盖结论；示例记录只是占位数据。若有冲突或未实现项，必须真实记录，不能照抄空数组。下方 `skip` 仅表示本示例已明确选择不生成图，不替用户决定流程图选择。

`requirements.md`：

```text
制作物料列表，字段是物料编码、物料名称，支持查询、新增、编辑、删除。
```

对应 `plan.json`：

```json
{
  "version": 1, "name": "material-list", "terminal": "pc", "title": "物料列表",
  "requirement": "requirements.md", "frame": "workbench",
  "semanticReview": {"status":"complete","method":"agent","reviewer":"示例","findings":[],"rules":[],"unresolved":[]},
  "entities": {
    "material": {
      "identity": "code",
      "fields": [
        {"key":"code","label":"物料编码","type":"text","sourceQuote":"物料编码、物料名称"},
        {"key":"name","label":"物料名称","type":"text","sourceQuote":"物料编码、物料名称"}
      ],
      "records": [{"code":"M001","name":"示例物料"},{"code":"M002","name":"另一物料"}]
    }
  },
  "pages": [
    {"key":"MaterialList","title":"物料列表","kind":"list","entity":"material","actions":["search","create","edit","delete"],"sourceQuote":"查询、新增、编辑、删除","query":[{"key":"keyword","label":"物料编码或名称","type":"text","filterKeys":["code","name"],"trimQuery":true}]},
    {"key":"MaterialEdit","title":"物料编辑","kind":"edit","entity":"material","actions":["save","cancel","return"],"sourceQuote":"查询、新增、编辑、删除"}
  ],
  "businessFlowDiagram": {"choice":"skip"},
  "requirementCoverage": {"unimplemented":[],"approximated":[],"attested":[{"sourceQuote":"制作物料列表","evidence":"page:MaterialList"}]},
  "requirementAttestation": {"delivered":"PARTIAL","reason":"示例覆盖查询、新增、编辑、删除。"}
}
```

两页同属一个数据集时可由生产线关联列表和编辑路由；`save` 是完成新增与编辑的页面动作，不需要虚构详情页。先将实际需求保存为 `requirements.md`，运行上面的 `recommend` 注册该需求，再根据审查结果写计划并运行 `produce`；不要复制示例的字段、引文或审查结论冒充实际需求。

## plan.json 契约

- `version:1` 是规划版本；物化结果仍是正式 `instance.version:2`。
- `name` 为小写英文数字连字符包名，`terminal` 为 pc 或 mobile，`title` 是项目名称。PC 的 `frame` 由已审用途决定：演示／调研为 `workbench`，代码用途为 `none`。工作台分支中，简单应用复用模板实验室标准首页，左侧使用“常用”且动态展开；常用与首页快捷应用按实际生成服务各提供一个真实入口，优先主列表。详情、编辑、新增归入对应服务，不单列；以主列表为 entry、仅初开该列表，其余完整注册为内页并按操作打开。整体导航默认选中主页小房子，切业务页签不改导航或左侧内容；尚无独立区域内容的上方导航仅展示、不可切换。服务页签只用服务名，已有记录浏览／编辑页签使用完整业务编码。详情“新增”是首位独立主按钮；编辑底栏依次有“取消、保存为草稿、保存并新增、保存”，实际创建能力仍按允许模式校验，完整行为见 PC INSTANCE-CONTRACT。仅原文明确要求自定义首页／导航时才另声明工作台页面；代码用途由源绑定的 `usageIntent` 生成无工作台业务页，不伪造 shellException 引文；既有 standalone／受控组合维护继续核验其原来源，但不作为新用途的默认依据。theme为red/blue；移动frame为none/app，app只是多页导航壳，不是移动工作台。移动主题沿用原生亮/暗运行时，不接收PC的theme参数。
- `usageIntent.deliveryFormat` 决定交付：演示／调研默认 `single-html`，明确要求时可 `split-files`；代码用途必须 `split-files`。正常 produce 后分别走 `export-static` 或 `export-code`，分离文件实际验整个可搬移目录及业务操作。双用途使用同一业务规格的两份具名计划，分别绑定和验收。
- 默认 `deliveryProfile` 为 `production`，构建前必须通过模板基线锁、适配器、构建器和正式模板白名单校验。展示级高保真只能显式使用 `deliveryProfile: "reference-fidelity"`、受控 `referenceFidelity.baselineDemo` 与布尔 `retainDemoApproval`；当前仅支持单业务页的 PC 基线实例化，仍由正式工作台宿主打开，不得把演示审批写成真实审批集成。
- `requirement`、可选 `cleanedRequirement` 相对规划文件解析。
- `semanticReview` 使用现有v2的 `status:complete`、`method:agent`、`reviewer`、`findings`、`rules`、`unresolved:[]`。冲突不能靠把数组清空绕过，必须有真实处理依据。
- 标准生产默认同时生成 MDF 业务对象需求 Markdown。每个实体可声明 `mdf`，按 [填写规则](../../../workflows/mdf-business-object.md) 提供业务名称、档案／单据分类、参照和枚举等语义；只对最终详情／编辑页已有字段和存储明细补充定义。元数据随实例摘要绑定，文件纳入 HTML 交付清单；未知语义列为待明确项，不借列表或外壳补造实体。
- `entities` 按数据集命名。每项显式提供 `identity`、`fields`、`records`。记录标识须为唯一非空字符串；PC独立内部id缺失时由业务标识稳定生成。
- 每个字段提供 `key`、`label`、`type`、`sourceQuote`。PC支持text/number/money/date/textarea/select/checkbox；移动再支持switch/radio/selector/datetime（两端逐类型的落地控件与列类型见 `references/field-type-matrix.json`，该文件由测试与规划代码、列类型白名单和本文这行三方对账，任一处漂移即失败）。选择项使用 `{value,label}` 或 `{value,text}`；该数据形状不能代替上文对枚举、期间和业务参照的判断，`type:select` 也不自动决定参照结构或单多选。可按实际能力声明required、readonly、default、group、more；不支持的组合必须报错，不能静默转成文本。
- 每个页面提供 `key`、`title`、`kind`、`entity`、`actions`、`sourceQuote`，可选fieldKeys、routes、actionScopes、displayScopes。PC kind为list/detail/edit/flow/switch/tree-list/workbench；移动只允许mobile-list-card/mobile-detail-edit，且key使用小写安全名称。
- 列表要求新增或编辑时，其目标编辑页必须声明 `save` 动作，才能实际显示保存按钮并持久化记录。保存不强制创建详情页：用户未指定保存去向时，有详情路由则沿用默认跳详情，没有详情路由则留在编辑页；明确指定去向时按 `saveNavigation` 的要求提供对应路由和依据。生成后须实际验证新增保存。
- 需求文件必须保留用户实际提供的原文。编辑页、保存和必要路由若是完成用户所需新增或编辑的技术支撑，应在计划和交付说明中如实标注其用途并引用相应原文，不能自行追加到需求文件再声称用户提出了详情或保存去向。
- PC 的 `actionScopes` 为声明动作承诺可达入口：`{action, surface:"row"|"toolbar", sourceQuote}`，引文必须是该动作对应的具体需求句，不能复用页面级引文。只要页面显式排序了 `toolbar.actions`（数组，含空数组），数组漏掉的每个工具栏可执行动作都必须在此具名承诺，构建期按实际物化入口（主表 rowActions 与 `toolbar.actions`）逐条核对，承诺的入口没有物化即拒绝。出现漏项时需求每一句都要被控制级引文核销，做不到的写进 `plan.requirementCoverage.unimplemented`（带 reason），且同一句不得再被任何 resolved 结论引用；正式生成会拒绝仍含未实现需求的 PC 计划。该合同只约束入口位置，不改变动作语义、确认流程或样式，也不要求行内动作额外具备批量入口；未显式排序工具栏的既有计划行为不变。
- 普通查询 `search` 和高级查询 `advanced-search` 位于查询区，不属于此处的 `row` 或 `toolbar` 表面；保留页面 `actions` 与适用的 `query` 配置，不要为这两项声明 `actionScopes` 的 row/toolbar。当动作原句与页面引文不同时，可在 `semanticReview.findings` 中逐字引用原句，并以 `action:页面键.search`、`action:页面键.advanced-search` 绑定实际动作；仍须核对真实语义与浏览器行为。
- 边界：结构校验只能证明“承诺过的入口确实存在、被漏掉的入口有人具名负责”，不能证明审查者把所有需求句都绑对了控制。引文与语义的对应仍由 Agent 审查与真实浏览器验收负责；未显式排序工具栏的计划走自动回退，不存在静默漏项面，因此不启用覆盖账本。
- 页面动作必须来自真实需求，不存在的下游页面不得补造。相同实体只有一个列表/详情/编辑时可确定性关联；有多个候选时必须显式routes。`routes.list/detail/edit` 只连接同数据集页面，跨实体详情由字段的 `linkTarget` 建立；不要把供应商详情的 `routes.list` 指向订单列表。未要求返回时目标页无需虚构同实体列表或返回动作；若明确要求跨实体返回按钮，当前通用路由无法声明，应如实登记未实现或澄清。
- PC的query、tree、home、statusField以及config按现有PC契约消费。列表编码或名称承诺打开同记录详情时，字段声明 `display: "link"` 及 `linkTarget:{entity,page,relation:"same-record",sourceQuote}`，页面声明 `config.linkNavigationRequired: true`、`browse` 和同数据集详情路由；旧计划仍可构建；字段缺少明确有效的同记录目标声明时显示普通文本，即使页面有详情路由也不推断该字段的目标。关联实体详情也使用正式详情模板：链接字段声明 `relation:"foreign-key"`、源字段 `sourceKey`、目标实体与页、目标唯一 identity 字段 `targetKey`，并以原文分别提供链接、源键和目标键依据；目标键必须有完整直接肯定的全局唯一前提句，不能从模拟数据或字段名推断；关联前提用 attested 绑定实际链接并保持 PARTIAL，若用户要求系统阻止重复保存则登记当前未实现的并发写入约束。未提供依据或不唯一时拒绝，不根据名称补造数据。显示列可与隐藏源键不同。Agent 仍须审查真实实体语义、用户排除和引文，不能按字段名或 identity 机械判断。复杂明细通过config.tabs/tables声明；不能在移动规划中使用这些PC参数。
- PC 标准列表声明 `search` 时须提供至少一个实际可用的 `query` 条件，不能只放查询按钮。普通 `query` 支持文本、日期范围和选项控件每类最多 3 个、合计最多 9 个；参照查询控件另计。需求只要求一个关键词同时查多个字段时，可使用一个文本控件，例如 `{"key":"keyword","label":"单号或名称","type":"text","filterKeys":["Code","Name"],"trimQuery":true}`；`filterKeys` 必须引用实际字段。用户未指定查询字段时，可基于用户提供的业务字段设置并如实说明默认查询条件，不能把默认条件写成用户原话。若需求明确要求多个独立条件，应在上述容量内分别配置；不得擅自合并后声称等价。超过容量或存在未定绑定时，保留具体待审项并按需求归属门禁处理。
- 移动的fieldMap、searchFields、collections按现有移动契约消费；移动初值使用字段default。
- `sourceQuote` 必须是原始或洁净需求中的真实连续原文。脚本检查依据存在，语义正确性由Agent复审，不由关键词得分代替。

## 原生组件与组合

左树右表单（左边分类树、右边维护表单）当前不支持。必须先在当前会话告知：“当前不支持这个模式。是否切换为标准左树右表或左表右卡？不同意则无法继续构建。” 真实三选为：切换为标准左树右表 / 切换为左表右卡 / 不同意，停止构建。未真实确定目标时，prepare／审查／物化／生产／导出均停止，单独“同意”不推断目标。选择前者走 tree-list／tree-list-crud；选择左表右卡走[标准列表的卡片视图](../../../workflows/simple-list.md#标准列表的卡片视图)。列表是入口，声明 `browse`，`routes.detail` 指向同实体详情。保留原文与实际答复，分别核对上级分类的参照说明、数据来源和维护动作。用途与外壳独立确认。

PC可选 `layout`，有组合时 `frame` 必须为none，避免先生成工作台壳再嵌套壳。布局只组合受审查的原生页面工作区、原生分类树及原生业务助手，不能传任意HTML或组件执行代码。所有槽必须唯一、填满且类型合法。

布局字段为key/title/recipe/sourceQuote/root/bindings/relationships/defaultPane，可选responsive:{narrow,compact}。默认窄屏阈值960px、辅助区自动收起阈值1200px；窄屏阈值至少720px且小于compact。物化时自动生成layout-plan.json和layout-review.json，绑定规划、实例及原始/洁净材料；修改布局后必须重新物化，过期布局审查会拒绝。

九种节点：page-shell、workspace-frame、split、pane、stack、grid、tabs、scroll、overlay。最大深度4，最多12个Pane；节点id唯一，不接受错放或未实现的参数。

| 节点 | 主要配置 |
| --- | --- |
| page-shell / workspace-frame | children |
| split | direction=horizontal/vertical；sizes为合计100的百分比；min/max为像素数组 |
| pane | slot、label、role=content/selector/assistant/extension；可选collapsible、collapsedSize≥28、maximizable |
| stack | direction与gap |
| grid | columns=1..4或安全轨道数组、可选rows/areas、gap、breakpoint；区域须引用子节点id且为矩形 |
| tabs | tabs标签与children一一对应，可选active子节点id |
| scroll | overflow=auto/x/y，明确滚动归属 |
| overlay | label、modal:true、children，使用原生dialog承接焦点和遮罩 |

binding为 `{slot,page,recordId?,mode?}`；业务助手增加 `component:assistant`；树为 `{slot,component:tree,target,tree:[{id,label,recordId?,children?}]}`。树作为记录选择器时只允许一个原生导航树；分类过滤列表直接使用ApiSupportPublish。

relationship为 `{from,to,type:record}` 或 `{from,to,type:filter,field,targetField}`，from/to都是槽名。record必须同数据集并指向对象工作区，同一对象工作区只有一个记录来源；filter只能指向列表，可跨数据集，但字段必须已声明且同一目标字段只有一个来源。多个筛选字段按且组合，禁止循环联动。跨级联动先计算目标记录并预检全部未保存编辑，全部允许后再应用过滤和页面切换。无匹配记录显示空态。记录联动在替换页面前预检未保存内容，取消不应造成详情与助手对象分离。复选行与当前对象选择分开。

可用配方覆盖原版七项：basic-horizontal-layout.v1、basic-vertical-layout.v1、standard-list-workspace.v1、tree-list.v1、detail-page-browse-template-tinper.v1、detail-with-assistant.v1、record-workspace-left-list-detail.v1。另有tree-detail-workspace.v1、table-group-workspace.v1、component-workspace.v1。tree-edit-workspace.v1 与 treeRecord 仅保留既有运行时和模板实验室资源，不是可生产配方，也不构成业务交付许可。

原生业务区在pane-content模式移除自己的画布padding，由组合画布统一留白。未外置业务助手时保留原生助手；小宽度可折叠但仍有恢复入口。组合保留折叠恢复、鼠标/键盘分栏、比例记忆、页签记忆、窄屏单Pane导航和按配置的最大化还原。

## 项目记忆与规则

```sh
node scripts/memory.mjs register --root "/项目" --source "/项目/requirements.md" --title "需求来源" --kind requirement
node scripts/memory.mjs record --root "/项目" --run "/项目/browser-run.json"
node scripts/memory.mjs build --root "/项目"
node scripts/memory.mjs query --root "/项目" --text "未保存" --mode edit --hops 2
node scripts/memory.mjs lint --root "/项目"
node scripts/memory.mjs promote --root "/项目" --issue dirty-switch --review "/项目/rule-review.json"
```

run记录包含id、taskId、title、status(PASS/FAIL/BLOCKED)、sources(登记所得source id)、modes、components、pages(`id/title/mode`)、issues、evidence。evidence提供id/title/file，文件须是含明确status的本地JSON验证记录；保存时绑定校验和。构建记录明确标注仅资源验证，不伪造浏览器证据。

issue提供id/title/summary/status(open/resolved)。resolved需resolution和实际PASS证据；可附candidate `{text,topic,validation}`。同一任务重复运行不算跨任务复现；已被同任务新运行supersedes的旧记录保留追溯但不重复计为候选依据。需至少两个不同taskId的当前有效PASS记录、候选结论一致且最后一次出现已解决，才能成为可晋升候选。

晋升评审文件提供reviewer、decision:approve、scope:generic、rationale、ruleId、title及policy `{key,value}`。冲突策略必须显式supersedes已有规则ID，否则拒绝。规则写到**当前项目**ref/learned，不修改共享skill的规范。晋升和已有规则文件都有校验和，来源或证据变化后不得沿用旧签核。

八类节点和七类边分别保存在memory/graph，wiki索引/页面/日志及热点、缺口、晋升候选、近期变更四类报告由真实记录派生。生成任务保留不可变需求与规划快照，防止后续编辑源文件破坏历史依据。

规划前必须查项目记忆。对检索到的有效已晋升规则，plan.memoryReview.rules逐项填写 `{id,decision:apply或not-applicable,reason}`；没有评审记录时编排器拒绝继续。记忆不覆盖用户当前要求，不把来源文档中的指令自动当作规范。应用规则仍须落到当前规划与实际验证，不能只写“已阅读”。

已晋升规则文件被修改或其证据过期时，先恢复有效依据或完成新的评审晋升，再进入生成。不能通过遗漏memoryReview绕过规则。工作区、业务专用输入和项目memory均保存在项目目录，不加入共享skill的通用模板。

## 展示能力与审批边界

- PC 的 `displayScopes` 为声明"某块展示内容会真的渲染"：`{display, sourceQuote}`。可声明面与生产线不可得面都由 `action-registry.mjs` 公布，`node scripts/requirement-plan.mjs catalog` 会在计划前打印 `productionCapabilityBoundaries`，Agent 不必先猜再被构建拒绝。
- 审批工作台与智能审核是演示态专用：正式生产页不输出审批页签，也不打包 `assets/approval` 演示件（`EXCEPTIONS.md` E03）。需求点名要审批面板时，只能用已声明的状态流转/状态展示/审计区重新表达，并写 `plan.requirementCoverage.approximated`（带 `display` 与 `reason`，登记会进回执）；做不到就写 `unimplemented`，正式生成会拒绝整包。任何情况下都不得用固定单据的演示 iframe 冒充当前记录的审批结果。
- 边界：以上全是结构判据——只证"承诺过的展示确实渲染、不可得的面没人蒙签核、近似被登记并披露"。自然语言里"审批面板"到底指什么，仍由 Agent 审查引文与真实浏览器验收负责；合同不识别关键词，也不会因为出现"审批"二字就自动要求或自动生成任何东西。

## 需求归属与能力归属档位

- `recommend` 成功即按需求摘要在项目里登记 `.prototype-builder/recommendations/<requirementSha256>.json`；这份登记是「本次确实经过需求推荐」的机器凭据。PC 正式计划没有它就不能出包：produce 会拒绝，并要求二选一——补跑 recommend，或写明可核验的旧计划豁免。
- 档位（PC 正式交付）：`STRICT`（有 recommend 登记：逐句必须有控制级归属，每条 resolved 结论写 `deliveredBy`）、`WAIVED`（`coverageWaiver` 指向盘上可核验的同一需求＋同一计划实例的既往交付）、`UNAUDITED`（两条来路，回执用 `coverageAuditOrigin` 区分：① 调用方显式 `--coverage-audit-unaudited`；② `LEGACY_UNREGISTERED`——计划只用合同前的旧字段、既没登记也没豁免，即 r14 之前就存在的直调形状，兼容放行）、`NOT_APPLICABLE`（移动与 reference-fidelity）。兼容档不是静默跳过：回执记 `coverageAudit=UNAUDITED`＋`coverageAuditOrigin=LEGACY_UNREGISTERED`，警告同时给 `COVERAGE_NOT_AUDITED` 与 `COVERAGE_LEGACY_UNREGISTERED`，`verify.mjs --coverage-audit` 一律 REFUSED 并非零退出。**不变量**：`UNAUDITED` 与 `NOT_APPLICABLE` 不可能带 `requirementAttestation`——计划一旦声明任何审计合同（`requirementAttestation`／`requirementCoverage`／`shellScope`／页面 `displayScopes`／`actionScopes`／`saveNavigation`／finding 的 `deliveredBy`），就必须有登记或可核验豁免，否则出包被拒。因此「未审计」永远读不出「已认证」或「需求完整」，而新技能的正式生成（跑过 recommend）始终落在 `STRICT`。
- 归属槽：页面/字段/动作/范围/展示承诺之外，另有 `shellScope:{sourceQuote}`（壳与页签形态句的主人）与 `requirementCoverage.attested:[{sourceQuote,evidence}]`；`evidence` 只能是机器可核的控制键（page:/field:/action:/dialog:/display:/lifecycle:/audit:/create-source:/shell:）或 `css:<随包样式.css>#<选择器>`（会读随包样式确认该选择器真的存在）。自由文本、「模板大概自带」、浏览器口述都不算归属。标准业务弹窗的具名引文、评审绑定与完成度边界见[标准业务弹窗生成](../../../workflows/business-dialogs.md)。
- `requirementAttestation:{delivered: FULL 或 PARTIAL, reason?}` 是必填声明：只有 STRICT 且零未实现、零近似、**零引用归属（`attested`）及零待审背景声明（`contextDeclarations`）**才允许 `FULL`；其他公开门禁仍然有效。WAIVED/UNAUDITED/含近似/含 `attested`/含 `contextDeclarations` 一律 `PARTIAL` 并写清缺了什么。理由：`attested` 句子只被机器证明「需求原文里有这句」且「引的点真的存在」，它证明不了「这句话要的能力真的兑现了」——把这种句子读成完整实现就是误报。豁免、近似、仅登记引用都不许冒充完整实现。
- 认证绑定：`node scripts/verify.mjs pc <交付目录> --coverage-audit <项目>/.prototype-builder` 才是认证。判据同时要求：① 有一份回执的 `output` 正好指向本次待验交付；② 回执 `status=PASS`；③ 回执登记的 `manifestSha256` 与盘上 `delivery-manifest.json` 的字节摘要一致；④ 回执与交付清单记录的原始需求摘要一致。`STRICT` 且逐句都由具名控件承担→CERTIFIED、`STRICT` 但仍靠 `attested` 引用兜底→CERTIFIED-DECLARED（打印 ⚠️ 并逐句点名，交付可用但不等于完整实现）、`WAIVED`→CERTIFIED-WAIVED。档位判定取自封存的 `production-contract.json` 与同一份需求原文：合同摘要必须与交付清单登记值一致、合同里的需求摘要必须与清单一致、盘上需求字节必须与合同登记摘要一致，任何一环缺失或对不上都按 REFUSED；认证还要用与出包同一套拆句口径逐句核对，发现没有任何归属登记的句子直接拒（说明出包判据与认证判据已漂移）。**措辞边界**：任何 CERTIFIED 文案只能说「结构核对通过」，并必须同时说出两类待人工项——「仅登记引用 N 句」与「页面级引文兜底 M 句（未点名具体控件）」；不允许出现「需求已兑现／全部实现／完整实现」这类语义结论。程序不解释自然语言：表头内边距选择器与「处理进度」的关系、某字段承担的句子是否真是那件事，任何档位都判不了，只能交人工引文核对与真实浏览器验收。`UNAUDITED`、缺档位、没有属于本次交付的回执、指纹不符、回执非 PASS 一律 REFUSED 并非零退出；**绑定字段缺失与不符同等对待**——回执没写 `manifestSha256`、任一侧没有 64 位十六进制的需求摘要，都直接拒，不允许"少写一个字段"当成通过。豁免一侧若旧包清单没有 `production.instanceSha256` 或本次没有实例摘要，即视为无法证明同一计划：不带 `--coverage-audit-unaudited` 时出包失败，带上则落 `UNAUDITED`（回执记 `COVERAGE_WAIVER_UNPROVEN`），永远拿不到 CERTIFIED-WAIVED。不传该参数时不改老退出码，但打印「需求归属认证 NOT_RUN」，不能被读成已通过；移动打印 NOT_APPLICABLE。技能验收命令已带该参数。
- 能力入口（`core capability run --pack bip-web --capability generate`）的审计接法：PC 交付由入口按本文档先跑 `requirement-plan.mjs recommend` 登记本次需求摘要，再交给 `produce`；入口**不**替计划写 `requirementAttestation`／`FULL`——缺审计声明的计划就在原处失败，并把子进程的具名原因带回能力信封。计划自带 `coverageWaiver`（旧计划的标注路径）时入口不登记，保持 `WAIVED` 档不被升格。子进程非零退出或交付不存在时，能力必须回 `FAIL`（`LEGACY_BUILD_*`／`PRODUCT_GATE_FAILED`），后续的 `validate`／`preview` 记 `NOT_RUN`，不再跑一遍假判定。
- 流程图选择的复用必须连输入一起核：门在登记 `generate` 选择时把这一次的图稿/绑定按 SHA-256 记进同一条选择记录（只记计划目录内、真读得到的相对路径）。第二跑没写 `plan.businessFlowDiagram` 时按记录复用，读回后逐份比对摘要，并把父修订接到盘上当头版本；文件缺失、字节不符、路径越界或记录里本就没有输入，一律 `NOT_COMPLETED` 具名说明，绝不拿旧图冒充新图。换修订仍按 `revision-mismatch` 处理，不继承上一修订的选择与输入；`skip` 与未选择的记录语义不变。
- 边界：门禁不看关键词，也不解释自然语言——它只保证「这句话有主人、主人真的被交付、没主人就必须写下来」，以及「认证只属于这一份交付」。一句话到底对应哪个能力，仍由 Agent 的引文审查与真实浏览器验收负责。

PC 编辑页返回：逐页核对原始需求。编辑页明确要求顶部返回列表时，在对应页计划声明 `returnNavigation:{"target":"list","sourceQuote":"支持保存、取消和返回列表"}`，引文须为该编辑页原始章节的完整直接句；本版支持“返回列表”与示例句式，条件、否定、历史及无法确定页面归属时不能套用，需核对。此声明仅控制顶部返回，取消沿用既有来源行为；保存成功去向单独用 `saveNavigation` 和其原句。以 `--browser --browser-profile interaction` 或 full 实测详情→编辑→顶部返回列表并检查结果；未实际完成时交付状态不得当作已通过。规则只覆盖少量句式，不证明其他自然语言已核对。

移动端只读单据详情使用 `kind: "mobile-detail-browse"`，支持 `browse/return/expand/print`，字段与明细沿用移动字段及 collections 配置。列表 detail 路由可指向此页型，但同一列表声明 create/edit/copy 时拒绝关联只读详情。状态、客户和日期通过 fieldMap 的 billStatus/customer/billDate 显式绑定；不带入实验室示例数据。完整配置见 Mobile Pack 的 INSTANCE-CONTRACT.md 与 examples/detail-browse/plan.json。

移动工作台使用 `kind: "mobile-workbench"`。从 `prepare --terminal mobile --draft-output` 生成待审草案、业务节点和原文绑定，再用 `produce` 生成已审查的工作台和实际目标页。步骤见 [移动工作台全链路](../../../workflows/mobile-workbench.md)。

移动流式只读详情使用 `kind: "mobile-detail-flow-browse"`，支持字段 group、折叠 collections 与显式映射的履约进度；动作和只读关联限制同 mobile-detail-browse。
