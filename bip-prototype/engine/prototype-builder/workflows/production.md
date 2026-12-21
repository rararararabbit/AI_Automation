# 从需求到页面

BIP 标准 PC 普通业务详情必须由同实体标准列表承载。客户只提出详情页时也补列表，并将默认详情入口落到列表；明确的编辑入口仍保留。列表列按详情实际基本信息的字段与顺序投影（包含备注，不含其他分组与明细表字段），记录标识链接到该记录详情，详情可返回列表；列标题不绑定详情跳转。零条或单条记录不取消列表、不补造数据。已有列表的已审列、查询和导航保持有效，不重复生成；列表仅复用已声明的创建能力，明确只读或限制创建入口时不扩大动作范围。

该补全在草案、无签署审查投影与正式物化中使用同一规则，审查指南可见实际列表控件。补全不替代字段、标识、MDF 分类、权限和语义审查，不签署 reviewer、不清除 pending、不登记 T1。缺失记录标识、多个详情无法唯一对应或原文明示排除列表时先保留待审；移动端、受控组合、树型维护与 reference-fidelity 不套用此规则。无工作台交付仍需要列表与详情路由。

PC 先按[用途与交付](scenario-delivery.md)分别确认当前用途和用户明确的壳选择，保存来源绑定的 `usageIntent`；两者均已明确且仍有效的续改不重复询问。壳选择缺失、无法判断或与现有契约冲突时先澄清，不能凭用途或页面范围默认带壳或去壳。两种用途及各自壳选择均明确时分别生成具名交付，复用业务配置而不复用外壳或签名。

PC 数据看板使用 [dashboard 规划与离线交付](../references/dashboard-guide.md)。使用已声明的数据、筛选和指标生成内容，在本地 HTML 中验证，无需启动服务。

保存需求原文后，普通 PC 字段单据按[字段快速流程](field-list-quickstart.md)执行一次 `node scripts/requirement-plan.mjs prepare --requirement <需求.md> --usage-intent <用途声明.json> --terminal pc --memory <项目目录> --draft-output <本次新目录>/draft.json --brief`，沿用已有 timing 参数。完整读取实际回执的 review.entryFile，按其 authoringMode 写实际 answers（旧工作单入口仍保留 binding），再执行 review.nextCommand；不用再运行 catalog/recommend 或手工重写整份计划。需要修改草案配置时，复制原草案并使用该流程的 refresh-review 生成新审查材料。移动工作台按[移动工作台规划流程](mobile-workbench.md)生成草案与流程绑定。其他没有对应自动草案的场景，按根 SKILL 对应入口及[完整规划契约](../assets/runtime/references/production-workflow.md)逐项给出原文依据并完成语义审查。默认 `production` 必须走锁定模板基线的 plan → instance → build 链路；需要展示级高保真时，显式使用受控 `reference-fidelity`，不能手写 HTML 旁路。执行 `node scripts/produce.mjs --plan <plan.json> --project <项目目录> --out <新交付目录> --business-flow-diagram <本次已确定的generate或skip> --brief`，再以 `node scripts/verify.mjs pc|mobile <交付目录> --browser --browser-profile interaction --browser-gate --coverage-audit <项目目录>/.prototype-builder` 实际验收；确需多视口时选 full。produce 已执行资源校验，不需另手工调用 builder 或重复 materialize；verify 的回执与覆盖认证仍保留。若本次 produce 已显式带 --browser，先读取其真实报告并说明后续验收范围，不把重复浏览器执行当作新功能覆盖。已明确选择带壳的演示／调研简单 PC 应用复用模板实验室标准首页与单层外壳，不另建业务导航或工作台页面；左侧为“常用”，默认动态展开；常用和首页快捷应用按生成的服务各提供一个真实入口，优先服务主列表，详情、编辑、新增归属同一服务，不单列。主列表为入口且仅预开该列表；其余页面完整注册、按操作打开。整体导航默认选中主页，业务页签切换不改变导航焦点和左侧内容；尚无独立区域内容的上方导航只展示、不可切换。服务页签使用服务名，已有记录浏览／编辑页签使用完整业务编码。明确要求自定义首页／导航时才单独规划。代码用途只有在用户明确选择无壳且已绑定 `usageIntent` 后使用 `frame: none`，正常生产独立业务页及路由；无壳依据须引用真实原句，不能凭代码用途补造。既有具名 `standalone`／受控组合维护仍按其来源契约核验，不能凭旧例外推断新任务用途。未知动作、无依据字段、无效关系、过期审查和未评审的有效记忆规则均不能绕过。旧实例维护沿用对应端 INSTANCE-CONTRACT。

每次成功记录的交付在页面目录旁生成 `<交付目录>.docs/<运行标识>/`，包含 `需求基线.md` 和 `AI接手说明.md`，同一交付目录的多次运行各保留一份，不覆盖旧资料。两份文档使用同一交付运行标识；需求内容摘要用于区分需求版本，不能当作确认或身份认证。实际状态、浏览器及流程图结果以本次回执为准；无确认材料时不得填写已确认。回执记录两文件摘要，移动或分享时须同时保留页面、资料目录及所需项目回执。资料目录可能含业务需求，外发前须检查；`--no-retain` 不写需求正文、引文或业务样例。

## 连续交付的路径预检

已完成当前计划审阅后，连续 PC 交付先执行 `node scripts/deliver.mjs --plan <当前计划绝对路径> --project <当前项目> --delivery <新原生目录> --out <新HTML文件或分离目录> --evidence <新证据目录> --offline-check <当前范围的检查方式> --preflight`，保留同一调用已经明确的用途、外壳、流程图、partial-preview、host 和 timing 参数。单 HTML 的 out 必须以 `.html` 结尾；分离交付的 out 是目录。预检不运行子命令、不创建产物、不修改原请求计时，也不授予审阅或验收结论。

收到 `DELIVERY_COMMAND_READY` 后执行回执中的完整 `command.executable` 和 `command.args`。遇到后缀、已有输出／证据目录、相邻交付 ZIP 或 HTML 说明文件冲突时，读取 `recovery.command`：它一次给出保持原计划及原语义的新路径预检命令。沿回执续接即可，不手工搬移输入快照、不复用旧目录；正式执行仍会重新校验路径并保留原产物。预检通过仅表示路径和用途前提已检查，实际来源、生成、浏览器及业务操作结果继续由正式回执确认。

## 按用途交付与可选 RP

明确用途和壳选择并完成正常生成后，按[静态交付](static-html.md)选择格式：客户演示保持已确认的带壳或无壳选择，调研须已确认带壳，默认 `export-static` 单 HTML；代码用途须已确认无壳，并使用 `export-code --delivery <原生目录> --out <新代码目录>` 交付 HTML/CSS/JS/images 分离目录。演示／调研明确要求分离文件时也用 export-code，格式切换保持已确认的壳选择；调研无壳要求仍先按用途契约澄清。单据与看板按本次范围分别交付，不混用不同用途的清单或验收。`produce` 不自动调用原生文件导出。客户未明确索要 RP 时，到 HTML 及既有配套资料完成为止，不检查 Axure、Swift、seed 或 codec，不附测试 RP。

客户在本次原文或后续文字明确要求“另附可编辑 Axure/RP 文件”时，将原句和本次范围记入既有审查/交付说明，再读 [可选原生设计导出](../references/native-document-export.md)，独立执行 `export-native`。先结合否定、引用、条件和当前任务判断，不由关键词匹配签发需求。原文不明确索要时保持 HTML 默认；已明确请求不再重复确认。仅对实际支持的 PC 单据设计对象准备必需依赖，依赖缺失、看板/移动原生文件或完整业务 CRUD 等未支持要求如实登记，已有 HTML 按约定完成。

## 业务对象需求文档

标准生产的每个详情业务对象自动附带 `business-object-requirements/<实体>.md`。按 [填写规则](mdf-business-object.md) 在实体的 `mdf` 中补充业务分类及参照／枚举语义；最终详情字段为准，不从列表或外壳推断。文档在原生构建时纳入页面 manifest，`businessObjectRequirements` 记录文件与逐对象状态；复用及流程图内嵌会保留同一份文件。缺少语义时如实报告待明确项，不阻止已有 HTML 预览。

## 业务流程图选择与回执

`produce` 已接入 `businessFlowDiagram`。需求推荐输出会先展示 `businessFlowDiagramGate: REQUIRED_CHOICE`，审查必须明确选择 `generate` 或 `skip` 后才能把流程图视为已处理。选择优先级为命令行 `--business-flow-diagram generate|skip`、`plan.businessFlowDiagram.choice`、同 task/revision 的已有记录；不跨任务或跨修订自动继承。交互调用未取得选择时在页面构建前阻断；非交互旧调用未选择时页面继续，图环节如实记为 `NOT_SPECIFIED`，不能当作用户选择了 skip。生成图时节点从实际交付的 page map 绑定 `pageKey` 与可打开的工作台路由；图节点按真实路由绑定，不要求目标预先打开或单独出现在菜单、快捷应用中；服务入口的默认展示规则另按上文执行。plan、page map、模板基线或清单摘要变化时图状态为 `STALE`。最终回执必须单列图环节状态，页面生成成功不替代该状态。

选择 generate 时，应准备 `plan.businessFlowDiagram.xmlFile` 与节点关联 metadata（由 `metadataFile` 提供）；这些文件路径相对 plan 文件所在目录。选择在构建前解析，图稿 checkpoint 在页面生成后执行，并非自动从页面推导业务图。图环节结果单独写入回执：

| 状态 | 含义 |
|---|---|
| `COMPLETED` | 图稿已保存并读回核验：修订及逐文件摘要一致，XML 有真实业务顶点，至少一条关联命中业务顶点。 |
| `NOT_COMPLETED` | 已选 generate，但输入缺失、图稿无效或 checkpoint/读回校验失败；不能把页面成功当作图成功。 |
| `SKIPPED` | 用户显式选 skip，不启动图稿处理，已有图稿及 checkpoint 保持原样。 |
| `NOT_SPECIFIED` | 非交互调用没有本任务本修订的选择记录；页面继续，图稿未处理。 |
| `STALE` | 图稿有绑定，但其计划、页面映射、模板基线或交付清单已变化；必须重新生成或明确跳过。 |

选择 `generate` 时，源图 checkpoint 完成后会使用锁定运行环境和本机画布现场导出，并从实际 `delivery-manifest.json` 解析节点目标，生成带浏览器验收的独立导航组合包；环境准备和入口见 [diagram.md](diagram.md)。回执中的 `navigationDelivery.status` 必须为 `DELIVERED` 才能把图页导航视为已交付；`NOT_DELIVERED` 时整体为 `INCOMPLETE`，即使页面目录已经发布也必须报告缺项。组合包入口在 `<交付目录>-business-flow/index.html`，原型清单保持不变。选择 `skip` 不要求绘图环境。不要另造未经契约支持的 `diagrams` 字段；详情页内置审批流程、独立业务流程图与完整模板实验室各自保留。

`recommend` 的 `businessRuleHints` 是带原文的待审建议，先核对当前任务范围、字段、否定和条件，再填写明确计划；它既不自动填写计划，也不代表实现或用户确认。建议未命中不等于需求不存在。

业务字段规则须逐项映射原文并验证：PC 标准列表／详情／编辑中，若原文明确同一文本业务编码既要求全局唯一、又要求编辑时不可修改，可在对应 entity 声明 `businessKeyPolicy: {field, unique: true, readonlyOnEdit: true, sourceQuote}`，其中 `sourceQuote` 必须原样包含两项要求；新增允许输入、编辑不可改，浏览器不支持安全并发锁时拒绝保存并保留输入。本规则仅限本地模拟数据，不能证明后台或跨设备唯一。如果原文仅明确新增时必填，PC 标准编辑表单可用字段 `requiredOnCreate:true` 并提供完整原文 `sourceQuote`（不可同时声明 `required:true`）；新增空值拒绝、编辑不附加必填约束，须分别浏览器验收。此规则不支持移动端、组合布局或 reference-fidelity，不把编辑探针冒充新增证明。数字或金额明确非负时，在字段上声明 `min: 0` 并保留原文字段依据；运行时验证应包含负数拒绝和零值通过。若用户明确“取消返回列表且不保存修改”，编辑页可独立声明 `cancelNavigation: {target: 'list', sourceQuote: '取消返回列表且不保存修改。'}`，该引文须逐字来自原需求；其仅控制底部取消，不改变页头返回或保存去向。验证时从详情进入编辑、修改后取消并确认，检查实际列表落点与数据未变；未能声明或验证的规则必须保留缺口，不得仅引用原文冒充实现。

标准列表还需验证表尾小计/合计：检查实际查询全集与当前页的统计范围、字段精度、空值和与业务列的对齐。金额、数量的推荐配置与显式 `sum:false` 例外详见 [标准列表的小计与合计](standard-list-summary.md)，页面左下角的选中统计不能替代表尾验收。
