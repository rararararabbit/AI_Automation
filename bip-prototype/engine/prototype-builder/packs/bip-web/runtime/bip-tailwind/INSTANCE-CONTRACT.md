# PC 正式业务实例与审查契约

正式业务实例使用`version:2, terminal:"pc"`。新 PC 需求必须先走根入口的用途判断 → `scripts/requirement-plan.mjs prepare` → `scripts/produce.mjs`，由生产链落实本契约。下列低层命令用于实例契约、已存在的 v2 实例维护与受控回归，不能替代新需求的用途门禁。维护时 agent 将有效需求拆成页面、字段、数据和动作，填写实例与审查草稿，再运行共同的审查绑定入口。模板演示仍使用`--template`；旧`--fixture`用于原协议回归，不当作正式多页业务生产。

## 命令

从skill根目录执行，输入保存在本项目自己的外部工作目录：

```sh
node scripts/review-production.mjs --instance /absolute/input/instance.json --review /absolute/input/review-draft.json --out /absolute/input/production-contract.json
node bip-tailwind/scripts/pre-build-checklist.mjs --instance /absolute/input/instance.json --out /absolute/output/project --append-decisions false
node bip-tailwind/scripts/build.mjs --instance /absolute/input/instance.json --out /absolute/output/project
bash verify.sh /absolute/output/project
```

`productionContract`相对instance文件解析。正式输入只允许用CLI覆盖输出目录；名称、页面、主题和框架来自已审查实例。构建重验原需求、洁净需求、实例哈希及字段/动作/关联规则。审查工具绑定agent提供的语义判断，不自动把自然语言变成配置，也不签发视觉结论。

声明图片槽的正式列表构建需要 `python3` 检查随包 SVG，并将可用卡片图片固定为 data 字节；缺少检查器或发现不安全 SVG 时拒绝生成。无图片槽的页面不携带这批图片数据。卡片支持清单内本地图片、签名与基本结构检查通过的 PNG/JPEG/GIF/WebP data 图片及安全子集 data SVG（图形、文字、渐变、受限样式和本地片段引用）；图片最多 10 MiB，浏览器解码失败时显示读取失败。含相对资源依赖的 SVG 暂无法固化，会在构建提示并在卡片中显示不可用。外链、目录逃逸、未登记资源及无法安全证明的 SVG 不加载，页面显示图片不可用。卡片不请求本地图片 URL，但整页其他资源及服务的网络行为仍须单独验证。

## 输入结构

- `version:2`、`terminal:"pc"`、`name`、`productionContract`。
- `entry`：已声明页面的key；可选择非首个页面。
- `frame`：workbench（默认，正式导出从 `index.html` 进入 BIP 工作台框架／工作台壳子并使用多页签）或none；`theme`：red（默认）或blue。正式 `frame:"none"` 必须同时携带 `shellException:{kind:"standalone"|"composition",sourceQuote:"需求原文片段"}`；前者仅用于有原文依据的独立内容页，后者只由受控组合物化器写入。标准工作台首页自身持有一层框架，不重复嵌套；受控组合布局使用自己的工作区宿主。
- `datasets`：按名称组织，每项包含`records`数组，可提供`recordDefaults`、`emptyDetails`、`defaultDetails`及`audit`。
- `pages`：每页包含`key/reviewPage/template/title/dataset/config/routes/requiredActions`。key须为安全文件标识且忽略大小写后唯一，不得使用index/catalog/DeliveryWorkbenchHost等保留名。同一基础模板可生成多个独立页面。

基础模板开放`StandardListTinperTemplate`、`DetailPageTinperTemplate`、`DetailPageTinperTemplateEdit`、`DetailPageFlowTinperTemplate`、`DetailPageLayoutSwitchTinperTemplate`、`ApiSupportPublish`、`StandardWorkbenchTinperTemplate`。构建保留其原生列表、详情、表单、明细及辅助区结构；通过模型配置填业务，不接受任意HTML或source标记覆盖。

`config`必须显式提供：

- `groups`：分组key/title/expanded/fields；列表必须为空。
- `queryFields`：查询字段；详情/编辑必须为空。
- `tables`：表定义，列表必须有main-table；明细表名为detail-<tab.key>。
- `tabs`：明细key/label/source/scrollX；无明细可为空。
- `identity`：业务编号字段。

列表只接受main-table，groups/tabs必须为空；详情/编辑只接受tabs关联的detail-<key>表，不接受查询字段。未关联表、明细rowActions、列表行内编辑不会被静默接受。列表rowActions必须同时声明在requiredActions中。

可选配置为`statusField/defaults/recordDefaults/toolbar`；单据页面另支持下述 `editAppearance`。不在白名单中的配置会被拒绝。列表`toolbar`可声明`createLabel`、`createItems`和已公布的`actions`：`createItems`为字符串，或`{key,label}`对象；有两个及以上新增来源时渲染为左侧主新增操作、右侧仅展开菜单的分割按钮，只有一个或未声明来源时保留普通主按钮，不能输出无菜单的箭头按钮。菜单来源会随路由传入编辑页：手工来源显示明确来源标记；键或标签包含`requisition`／“请购”的参照来源还会显示“请购单号”输入，以本地记录元数据保留来源和输入值。当前通用交付不伪称已接入请购单后台、选择器或预填数据。每个具体新增来源必须有可追溯的需求依据或用户明确确认：`createItems` 项可声明 `origin:"requirement"`（label 逐字出自需求原文点名）、`origin:"user-confirmed"`+`confirmedBy`（指向 `plan.userConfirmations` 一条记录，其 quote 逐字出自确认文档且点名该来源）或 `origin:"clarification-pending"`（待人工审查；STRICT/WAIVED 审计档计划与封存一律拒绝，未审计档放行但登记披露且 attestation 不得声明 FULL）。`manual` 白名单只覆盖普通新增措辞：key=manual 而 label 是具体来源名、或非 manual 键借用"新增"泛化措辞，都按伪装拒绝。materialize 与封存双端同判据：依据文本只认原始需求引用（自定义文件名不限）且与 `cleanedRequirement` 整理稿分离，整理稿不参与来源核验；`semanticReview.findings` 是 agent 自撰结论，不构成用户确认。机械匹配只认逐字点名与记录可追溯，不判定语义：同义改写须经确认落名；文件名与哈希不能证明需求原文或确认原文由用户提供，真实性认证属人工审查。

单据表头编辑字段默认使用线性底边。公共计划以 `page.editAppearance:{mode:"linear"|"boxed",sourceQuote?:string}` 声明，框式必须引用当前真实需求，经正常审查投影为本契约的 `page.config.editAppearance`；原生校验形状，不能代替公共入口的来源核验。仅详情、独立编辑、流程详情与布局切换单据支持，仅作用于当前页面的表头编辑字段；子表/明细卡片编辑控件保持独立的 28px 四边框式规则，不随表头覆盖改变。浏览态与只读值展示不套用编辑外观。参照弹层的搜索、已选区域、列表、分页与按钮仍按原组件，不能套用单据字段外观。

`toolbar.actions` 是显式白名单：省略该键时，本次声明且运行时可执行的工具栏动作逐个成为按钮；一旦把它写成数组（无论是否为空），数组没列出的每个工具栏可执行动作都算“漏项”。漏项动作必须在页面的`actionScopes`里具名承诺可达范围：`{action, surface:"row"|"toolbar", sourceQuote}`，`action`须在本页`actions`中声明，`sourceQuote`必须是该动作对应的具体需求句且不得与页面级`sourceQuote`相同。构建期用真实物化入口核对：声明`toolbar`而`toolbar.actions`未含该动作即拒绝，声明`row`而主表`rowActions`没有对应入口同样拒绝，漏项而无承诺也拒绝。发生任何漏项时，需求正文的每一句都必须由控制级引文（页面、字段、动作、范围、壳例外或显式未实现条目）在其内部命中才能核销；确实不做的写进`plan.requirementCoverage.unimplemented`（`{sourceQuote, reason}`），且同一句不得再被任何`resolved`结论引用。范围声明只规定入口位置，不改变动作语义、确认流程或按钮样式；未显式排序工具栏的既有计划行为不变，明确只要行内入口的计划写出该承诺即可通过，合同不要求任何删除动作同时具备批量入口。

表单字段用key、label、type（text/number/date/textarea）、required/readonly/disabled/min及options。options使用非空字符串代码，或{value,label}对象；value仍为非空字符串，label为显示标签。select由options声明；当前不支持动态角色权限或任意组件类型。编号内部字段id必须只读。数字字段使用数值数据，日期使用YYYY-MM-DD字符串；表单保存保留数值类型。

查询可声明key/label/type=text或dateRange、filterKeys、options、placeholder等已有查询能力。列表字段可使用业务自定义键；不需要改写公共模板。列配置包含key/label/type/width及已有编辑、金额、状态、卡片展示属性，未知选项会被拒绝。详情明细列的表头右对齐时，同列正文、汇总值及编辑控件也右对齐；后续生成的明细字段沿用同一列对齐规则。pageSize只适用于列表；标准详情和编辑明细沿用原生不分页方式，完整展示所有行。明细显式声明pageSize会在审查和构建前拒绝。未指定卡片位置时依据业务编号与列信息生成标准卡片映射。

正式列表和左树右表支持文本、日期范围、选项三类查询，每类最多 3 个独立条件（可同时配置 9 项）；超出时明确报告类型与数量，不静默截断。各条件保留独立 key、标签、默认值和方案值；多条件按且关系组合，只有需求明确跨字段文本搜索时才使用 filterKeys，不强行合并不同业务字段。显式 control=reference 的参照查询继续按原契约独立声明，不计入普通三类槽位。未声明的条件不输出。filterKeys仅用于文本且为非空数组，dateRange不能混用options。选项可用字符串或{value,label}，statusMatchers必须逐项声明非空规则和equals操作数；多选按规则并集，全选仍受映射限制。日期默认值须为真实YYYY-MM-DD且开始不晚于结束；交互中的非法/反向日期保留输入与上次有效结果，单边日期不包含无日期记录。

正式列表先按查询及列条件过滤，再对全部匹配记录排序，最后分页；表格与卡片共用当前页记录、计数和页大小。多列条件按且关系组合，查询变更保留列条件；列筛选可检索0及选项标签，缺失/空文本统一显示“空”；真实的 0 和 false 保留其值。取消恢复已应用选择，选择全部解除该列限制。

查询方案入口保存基础查询 values、有效高级条件 advancedConditions、autoQuery 及设为默认方案的选择，支持切换和删除；同一时刻保存的不同方案仍有独立标识。高级条件保存字段、操作符、值、AND/OR 关系、顺序及可见性；参照值保持稳定 ID 字符串或数组，空白无有效值的条件不参与查询。删除非当前方案保留当前查询，删除当前方案恢复默认查询。列筛选、排序和分页仍属于列表状态，不写入查询方案。正式高级查询与模板实验室共用面板外壳、候选及已选标记、条件行布局、候选搜索、拖动排序和保存／另存／查询按钮结构，字段语义、执行与并发安全的持久化继续使用业务适配，不调用模板模拟保存。高级查询按字段类型提供操作符，条件自上而下依次组合；重置或清空查询同时清空高级条件。查询区三点菜单提供重置查询条件与清空全部条件，保存方案在高级查询及方案入口完成。

正式选项字段使用已确认的 Select 模式；默认不添加占位文字、搜索、清空入口或空候选，只渲染已支持且显式声明的相应能力。列表、卡片、详情显示标签，记录保存代码。数字选项的代码须为可无损往返的规范数字字符串（例如"0"、"1"，不用"01"），对应记录值仍是数值；日期选项必须是有效YYYY-MM-DD。空options数组和空白选项代码会被拒绝，不能把占位文字补成业务候选。

构建和审查检查实际有效记录、recordDefaults、defaultDetails、emptyDetails和defaultRow中的数值、日期及选项匹配；数字列不能用数字字符串代替数值，日期须为真实日历日期。缺失或空值可留待录入，必填在保存时检查。旧缓存中的未知选项会保留并标记无效，须修正后保存。

记录id为唯一非空字符串。主表和明细普通字段为标量；显式多选参照保存稳定 ID 字符串数组，时间范围保存两个端点或空数组，这些受控字段值不等于任意嵌套对象。明细放在`details.<source>[]`，每行具有唯一id。未声明的深层对象不作为受支持数据。

## 动作与关联

PC 业务操作按钮保持可点击，不通过灰置隐藏无法执行的原因。无选择、记录不存在、状态不满足或动作未配置时给出具体反馈，仍执行原业务校验，不跳过状态或必填规则。界面不显示“本地演示，未连接后台”提示；这不代表接入了后台。新增和复制记录首次保存时写入真实创建时间并持久化，默认列表按创建时间倒序；普通编辑不修改创建时间，未提供创建时间的旧记录保持原相对顺序，不补造历史时间。


| 页型 | 支持声明的动作 | 必需关联 |
|---|---|---|
| 列表 | search/sort/filter/browse/create/edit/copy | browse需要detail；create/edit/copy需要edit |
| 浏览 | browse/create/edit/copy/return | 创建/编辑/复制需要edit；返回需要list |
| 编辑 | create/edit/copy/save/save-next/cancel/return、add-row/insert-row/delete-row | save需要detail；取消/返回需要list；明细动作需要tabs |

列表 `rowActions` 是对象数组，不是动作字符串数组。例如：

```json
"rowActions": [
  {"key": "detail", "text": "查看"},
  {"key": "edit", "text": "编辑"},
  {"key": "copy", "text": "复制"}
]
```

每个 `key` 必须唯一，且与该页面 `requiredActions` 和目标路由对应。

`routes`仅使用list/detail/edit三个语义键，值为本次page.key，不能写随意URL。目标必须存在、页型正确且共享数据集。列表的rowActions只允许detail/edit/copy/delete，并须覆盖对应requiredActions。正式标准列表默认使用与模板实验室一致的行操作层级：编辑／复制为文字按钮，其余声明动作进入“更多”菜单；删除仍需确认，不能因此改成红色或常驻主按钮。列表新增文案可定制，动作按语义键分派；正式详情统一显示下述独立“新增”入口，但是否可用必须由同实体编辑页的允许模式决定，不能因按钮可见而授权新增。未声明的返回及其他业务动作不输出。未实现的必需动作在审查/构建前拒绝。

列表 `config.linkNavigationRequired: true` 是编码、名称链接可导航的显式承诺：必须至少有一个 `type: "link"` 列，逐列声明 `linkTarget` 并声明 `browse`，否则拒绝生成；同记录链接使用 `linkTarget:{entity,page,relation:"same-record",sourceQuote}` 及同数据集详情路由。同记录链接的目标实体及页面须与数据集及详情路由一致。跨实体使用 `relation:"foreign-key"` 并明确 sourceKey、目标实体与详情页、目标唯一 identity 的 targetKey，以及 sourceQuote、sourceKeySourceQuote、targetKeySourceQuote 三项原文依据。目标唯一前提需原始需求中完整直接肯定的全局唯一句，缺少或复杂语境需澄清，不从样例推断；前提通过 attested 绑定实际链接并标 PARTIAL。若用户要求系统保存时阻止重复，当前未覆盖所有并发写入，应登记未实现。可显示名称而使用隐藏源键，查找必须对唯一键精确匹配；缺失或重复时拒绝跳转，禁止补造记录。 已打开详情保持点击时选定目标，不自动跟随源记录之后的修改；目标记录失效时隐藏并提示。正常删除更新记录数组；目标存储键被清除后再次打开可按既有重置行为回退包内初始数据。组合布局暂不支持跨实体。结构和引文检查不能证明 Agent 对实体语义、唯一性约束来源或用户授权的判断。Agent 应依据用户业务语义逐项记录选择与排除，不能仅凭字段名或 `identity` 推断。旧计划仍可构建：字段缺少明确有效的目标声明时显示普通文本，即使页面有详情路由也不推断该字段的目标；新计划采用承诺并验证对应记录。空值不输出可点击链接。

跨实体关联涉及可写编辑或新增时，`linkTarget` 必须提供 `targetLabelKey`、`targetLabelSourceQuote`，编辑页须提供可写显示字段选择器。新增即使省略显示字段和源键，也不能声称可建立关联。若新增只使用明确的固定关联默认、不能改选，可另声明 `fixedDefaultSourceQuote` 并在该编辑页的 `recordDefaults` 填写原文明确的编码和名称；两值须匹配同一唯一目标，且关联字段不可写。固定默认引文当前仅接受直接肯定的完整句，例如“新增订单默认供应商编码为 SUP-A，供应商名称为模拟同名供应商”；历史、否定、条件或其他复杂说法需澄清。无写入关联承诺、且相关字段均未出现或只读的旧实例保持兼容。以上校验只核对受限句式和结构，来源真实性及语义仍需审查。

`saveNavigation`是标准编辑页（DetailPageTinperTemplateEdit）的行为声明，与`routes`的正交性必须分清：`routes`回答“能到哪”（可达性），`saveNavigation`回答“保存成功后去哪”（行为）。取值只有`list`/`detail`/`stay`三值，计划中以`{target, sourceQuote}`结构化给出：`list`要求`routes.list`指向列表页，`detail`要求`routes.detail`指向浏览页，`stay`无路由要求；`sourceQuote`必须回指需求里承诺保存去向的那句原文，不得复用页面级引文。引文明确写出的去向与目标矛盾时拒绝；引文存在条件、否定、冲突或无法可靠识别时须澄清，以`confirmationId`指向`userConfirmations`中绑定本页`page`及`action: "save"`的确认，确认原文须逐字存在于其`file`所指材料。材料摘要和引文匹配只能证明字节可追溯，不能证明说话人身份或完整理解自然语言。封存时契约页的`saveScope.target`必须与模型`saveNavigation`一致，引文缺失或漂移即拒绝；浏览器门禁对声明了该字段的编辑页执行`save-lands-on-target`断言（真实保存一次并核对实际落点页，无法触发时记NOT_COVERED）。未声明`saveNavigation`的编辑页保持v1行为：声明了`routes.detail`则保存后跳详情，否则留在编辑页——这是兼容默认，不是承诺，审查者应在计划中显式声明保存去向而不是依赖它。

固定只读/禁用必填字段必须在有效记录中有值；新增入口（包括入站路由、编辑入口、保存并新增）的非自动标识字段还须有有效默认值，数值0保留为有效值。可生成的identity使用普通文本，不能声明为数字、日期或枚举。

新增/复制统一分配内部id与指定identity；identity=id时保留独立内部id，普通documentNo不再被自动编号覆盖，只有identity=documentNo时才自动生成该字段。

正式业务模式新增、编辑、复制、取消、保存和保存并新增使用实际记录。保存前验证表单和明细；写入成功后按页面声明的保存去向导航，未声明时沿用既有详情优先默认。保存并新增按业务能力选择性配置：仅在该实体允许 create 时显示深蓝色（#505766）白字按钮，不能由底栏渲染反向授予创建能力；禁止新增或未声明创建能力时不配置该按钮、不保留禁用占位，事件层和入站路由仍拒绝 create。缺少必填值时由点击触发表单和明细校验，不提前禁用该按钮或误保存；本次写入成功后在同一页签进入独立空白新草稿，已保存原记录保持独立，新草稿完成保存前不进入正式记录列表。复制和同秒新增生成独立标识；保存时合并最新本地记录，避免覆盖其它页签的新单。存储失败保持输入和原记录并明确提示，不显示假成功。只读页签接收存储更新，编辑页签保留未保存输入。保存既有记录时比较最新记录与进入编辑的快照；发现更新或删除则阻止覆盖并保留输入。需要先保留所需内容、取消并重新打开，再基于最新记录编辑；不自动合并冲突。比较不受对象键顺序影响。本地过期编辑检查不等同于服务端事务锁。

正式业务记录读取区分首次无key、有效空数组和读取异常。仅首次无key使用声明种子；[]保持为空，坏JSON、错误记录结构、读取失败不会回退或覆盖缓存。当前页面已读取/写入过的存储被移除时，保存会停止并保留输入。坏数据修复后可重试，启动失败需重新打开；页面不自动重置或删除已有数据。偏好设置及旧演示读取不受此规则影响。

只读页收到存储通知或点击刷新时会重新读取；失败持续提示并保留最后成功内容，成功后更新数据并清除提示。空详情或当前记录已不存在时，显示空状态、隐藏旧字段/状态/辅助区并禁用编辑复制，保留声明的返回/新增入口；记录恢复后重新显示。

正式业务页头使用实例声明的页面标题；工作台页签与页内标题分别处理：服务入口页签仅用服务名，不带“列表／详情／编辑”，已有记录的浏览及编辑页签均使用该记录完整业务编码，不加“编辑”前缀、不截取末四位。尚未分配编码的新增／复制记录使用“新增＋服务名”。编码来自真实当前记录，不根据页面名或行号补造。工作台中切换页签或重复打开同一编辑上下文保留未保存输入；打开其他记录或关闭编辑页签前，使用标准确认框允许取消或放弃。页内确认取消会恢复初始快照，复制草稿保留独立编号，保存并新增同步更新编辑上下文。该行为通过父子页面消息运行，兼容HTTP与file；仅适用于正式业务编辑页。

正式明细的input/change同步编辑草稿；非法数值、清空必填项与全空格输入不会被旧值或0替代。行勾选、重绘和增删行保留草稿，保存检查所有明细并定位错误页签；确认取消后恢复初始快照。正常数字0在保存和浏览中保持为0。

审计信息只读取当前dataset.audit，未提供时为空，不继承模板中的示例创建人和日期。新业务辅助区只显示当前记录摘要及录入检查，不填入原模板的示例供应商金额。未声明的演示性头部操作不会当作业务操作输出。

## 正式详情与编辑操作区

正式详情的操作区左侧第一个按钮必须为独立的“新增”主按钮，与编辑、复制等按钮组分开；只有同实体真实编辑页允许 create 时才可执行。业务明确禁止新增或缺少可用新增目标时，仍保留该位置，但禁用并给出明确原因，不绕过既有模式、必填默认值和路由校验。窄视口应保持该主按钮可见，次要操作可进入“更多”。

编辑页右上操作区显示“草稿箱”，底栏右侧按顺序显示“取消、保存为草稿、保存”；仅在创建能力允许时于“保存”之前配置“保存并新增”。“保存为草稿”在当前交付隔离的本地草稿存储中保留完整表头、明细、编辑意图和原记录快照，通过右上草稿箱恢复；不写入正式业务记录、不擅自添加业务状态。只有写入成功才更新未保存标记，失败时保持输入并提示。恢复须校验页面、实体和允许模式；原记录更新或删除时拒绝覆盖，保留草稿供用户处理。本地草稿不等于后台服务或跨设备同步。

独立按钮四角都使用标准 4px 圆角。按钮组只有实际相邻的内侧角可为直角；组中唯一按钮须同时保留左右圆角，不能被 first-child／last-child 规则互相覆盖。详情“新增”不与单个“编辑”拼接为分割按钮。

## 审查草稿

使用与移动端一致的version/terminal、requirement、cleanedRequirement、semanticReview和pages结构。PC每页的definition必须等于实例页定义；fieldEvidence覆盖表单、查询、列字段（明细使用detail-<tab>.<key>），actionEvidence覆盖requiredActions，sourceQuote须来自原需求或洁净需求。页面sourceQuote来自原始需求。findings必须已解决且有依据；当前PC条件权限rules不支持非空。

代码不替代agent判断“需求是否遗漏”。材料、字段或动作变化后必须重新审查。

## 交付与边界

新实例沿用 [SPEC.md 的视觉与验收基线](SPEC.md#视觉与验收基线) 中与其页型匹配的默认效果；模板演示文案不替代业务实例声明的字段和状态。

manifest包含`inputType:reviewed-production`、production材料指纹及pageSpecs页面到基础模板/数据集映射，parityStatus仍为NOT_RUN。真实浏览器与视觉验收单独完成。当前真实本地记录存储不等于后台服务，不宣称审批、外部接口、所有组件或原始像素验收已通过。

固定业务案例外置于工作区validation-lab/pc/business-scenarios。主`--template all`只生成当前14个实验室参考/价值条目，不能把它们都称为核心模板。旧r6完整案例快照保留在外部区域。

## 流式与布局切换详情

两类扩展详情共用既有groups/tables/tabs/identity/statusField/dataset配置，保持只读浏览并通过routes.edit进入标准编辑。routes.detail可指向标准、流式或布局切换三类浏览页，必须同数据集；保存后回到声明的浏览目标。

流式详情支持anchor、refresh及browse/create/edit/copy/return；摘要显示身份字段与按表单顺序选取的前6个非身份字段，全部字段仍在正文分组中展示。摘要读取当前记录并按选项标签显示，刷新同步。groups与tabs的key不得重复，锚点可展开并滚动到相应分组。记录表使用原生表内滚动，不以分页隐藏数据。

布局切换详情支持switch-layout、refresh及browse/create/edit/copy/return，使用原生主子表/流式结构与自动高度切换；手动模式按页面保存，刷新后重应用，不改变记录上下文。未配置明细时仍可展示表单。空记录隐藏业务内容并关闭编辑/复制入口，恢复数据后显示最新内容。正式页不输出未声明的示例审批、打印、导出或固定组织摘要。

## 左树右表正式生产

ApiSupportPublish使用既有列表queryFields/main-table/identity配置，并提供config.tree：field为记录分类字段，nodes为{id,label,children?}层级；id是唯一非空字符串，可保留数字字符串编码。selected/expanded为可选初始节点，allKey可声明显示全部，searchPlaceholder可配置。父节点包含自身及所有后代分类；字段值按字符串精确匹配，不自动转换数字或补空分类。

树配置属于页面，不注入共享数据集。初始记录的有效分类须在节点范围内；有编辑关联时，编辑页必须声明该字段为必填文本选项，选项值须匹配节点。新增使用编辑页声明默认值，用户可选择分类；不隐式用当前树节点覆盖字段。

支持tree-select/tree-search/tree-expand/tree-collapse/tree-resize以及列表查询、筛选、排序、查看、新增、编辑、复制、刷新。分类范围与查询/列筛选取交集；排序后分页，跨页选择时“只看已选”仍可翻页。树搜索只筛选导航节点，保持右侧当前分类；选择按页面记忆，返回时恢复。近7天/近30天按打开时日期计算，不沿用原演示固定日期。routes.list可返回标准列表或ApiSupportPublish，其他关联规则不变。


### 树节点完整呈现与业务动作

树节点稳定身份与展示内容分别保留；需求提供编码和名称时按编码在前、名称在后呈现并搜索。标签按需求选配，放在名称前；类型/状态用状态标签，少数需强调的内容用强调标签。上游 Tree 的 `title` / `renderTitle` 和 Tag 是扩展能力依据，本实例格式使用受控 JSON 描述，由内部渲染器消费；禁止函数、原始 HTML 或脚本注入。具体属性必须有正式校验和运行时消费，不以文档声明绕过白名单。

节点维护动作与分类过滤是两个用途。先绑定实际操作对象和需求依据，再配置节点右侧悬停“＋/…”：新增同级与新增下级在“＋”菜单中保持独立身份，其余动作按业务进入更多；选中节点不使按钮无条件常驻，键盘也应可到达。点击动作不能误触节点选择或展开。右卡或右侧列表工具栏应保留同一组业务动作、上下文和权限，不能只剩有记录时才出现的行内按钮。

原文要求新增同级、新增下级、编辑、复制、删除、启用/停用、查看日志时，逐项保留语义、对象、入口和结果：不把两种新增合并为普通create，不把启停变成编辑状态字段，不用toast占位代替日志。空表、未选对象或操作受限时保留应有工具栏入口并禁用、说明原因；不新增演示记录替代入口验收。未实现动作保持明确缺口，不改签完整交付。

这些能力只扩展已支持树/列表页面的呈现与动作；不开放当前不支持的左树右维护表单，不改变布局、用途、外壳、编辑策略或生产审查规则。文档与上游示例不等于本构建器完成实现，需从正式计划到实例、模型、页面和真实交互逐层验证。


### 树配置字段与维护模型

`tree` 保留 `field / nodes / selected / expanded / allKey / searchPlaceholder`，并接受下列受控扩展。节点身份和已有分类过滤行为保持不变；实体字段绑定必须指向当前实体已声明的字段，不能仅凭视觉规范创建业务字段或样本记录。

| 配置 | 正式形状与约束 |
|---|---|
| `display` | 可选 `{showCode?, showTags?}`，两个开关为布尔值；是否有可显示编码/标签仍取决于真实声明的数据 |
| `nodes[]` | `{id, label, code?, tags?: [{label, color?}], children?}`；id保持唯一稳定，label为标题文本，code为显式业务编码；标签为受控数据而不是HTML |
| `actions[]` | 可选 `{key, label?, enableLabel?, sourceQuote}`；key仅为 `create-sibling / create-child / edit / copy / delete / toggle-status / view-log`。每个动作须有当前原文中的连续引文，且同时在页面 `actions` 中声明；不由按钮图标推导业务授权 |
| `maintenance` | 可选 `{sourceQuote, fields, rootValue, enabledValue?, disabledValue?, actor?, createOrder?, copy?, tags?}`；只用于正式标准tree-list，不使用旧treeRecord或旧树编辑工作区 |
| `maintenance.fields` | `{name, parent, code?, order?, status?}`；值均为当前实体字段名。名称、父级与可选编码/排序/状态按原文绑定；根值以 `rootValue` 明确指定 |
| `maintenance.actor` | 可选 `{id, name}`，必须来自明确业务上下文；不据此编造用户、身份认证或后台审计能力 |
| `maintenance.createOrder` | 可选 `{mode: "sibling-max-plus-one", sourceQuote}`；只有原文明示此规则且已绑定fields.order时，新增才按同级最大排序值加一。仅映射order字段不授权自动排序；未配置时保留已审查recordDefaults，或由必填弹窗输入 |
| `maintenance.copy` | 可选 `{nameSuffix, code: "increment-suffix", orderOffset, sourceQuote}`；复制规则须有独立原文依据，不能自动发明名称、编码和排序规则 |
| `maintenance.tags[]` | 可选 `{field, values: [{value, label, color?}]}`；field必须已声明，value应与该字段业务取值一致，颜色仅用于呈现 |
| 启停值 | 启停动作使用已绑定status字段与明确的enabledValue/disabledValue，不以任意真假值替代业务定义 |

有 `maintenance` 时，树从当前真实 `records` 按 `UI.model.identity` 及维护字段生成；真实记录为空允许 `nodes: []` 并显示空态，不能注入模板节点或业务记录。没有 `maintenance` 的静态分类树仍按既有非空节点、唯一ID和记录分类范围约束校验。装饰性的code/tag配置不改变记录与分类字段的绑定。`prototypeOperationLog`保留为内部操作元数据，不得占用业务字段；创建信息的内部键由creationMetadataKey处理冲突，不作为业务计划的新字段。

### 树触发的业务弹窗

计划仍使用 `businessDialogs[].fieldKeys` 引用实体已有字段，并保留dialog、submit及字段来源引用、标准layout、required/default和identity校验；不另造一套表单字段。仅正式tree-list/ApiSupportPublish支持 `trigger.scope: "tree"`：

| `trigger.action` | `submit.action` | 创建校验 |
|---|---|---|
| `create-sibling` | `create` | 必须展示实体identity；required和requiredOnCreate字段不得无声明默认值地遗漏 |
| `create-child` | `create` | 同上 |
| `copy` | `create` | 同上；复制产生新记录，不修改原记录身份 |
| `edit` | `update` | 更新既有对象，沿用原字段及身份约束 |

创建时required/requiredOnCreate字段若readonly或disabled，仍必须有声明默认值。maintenance提供的动态parent/order上下文不豁免字段完整性校验；只读或禁用字段的规则不能靠运行时待填值绕过。旧toolbar/create、row/edit及标准列表行内卡片编辑维持原行为；tree触发不开放inline卡片编辑，也不为delete、toggle-status、view-log新造弹窗trigger类型。

## 简单应用默认宿主

普通业务页为入口时，自动复用模板实验室标准首页与单层外壳，无需增加 workbench 页面。左侧使用标准“常用”栏目及首页入口，默认动态展开；常用与首页快捷应用按实际生成的服务各提供一个入口，名称使用服务名。服务按实体／dataset 归属，优先业务对象名称与主列表入口；详情、编辑、新增和复制是同一服务下的页面或模式，不单独列入。无列表的服务仅可指向已生成且能解析真实记录的浏览入口，不新增假列表或无目标按钮。全部页面保留命名路由；仅初开入口列表（入口不是列表时选首个列表），其余按操作打开。用户明确要求真实自定义首页／导航时，才使用下节的显式工作台声明。

整体导航默认焦点在主页小房子上。业务页签的打开、关闭和切换只改变业务内容，不改变整体导航焦点、导航栏内容或左侧菜单。尚未构建不同导航区域内容时，上方导航仅作展示，不响应区域切换，不因业务页签名而改为选中状态。显式已有的真实自定义导航路径继续按声明工作，不从模板示意文字推导新区域。

## 标准工作台正式生产

StandardWorkbenchTinperTemplate作为instance.entry且frame为workbench，由首页自己持有原生工作台框架，不再创建第二层宿主。其他页面仍是业务内容页，所有入口目标必须来自本次pages。

首页config仅使用identity:"id"、空groups/queryFields/tabs/tables及显式workbenchHome。首页数据集使用空records，不能把要展示的内容放进无消费位置的records/defaults/audit。workbenchHome可声明hello、profile（name/org/date及可选entry/target/recordId/mode）、messageMetrics、focusTitle/focusMetrics、regionalTitle/regionalKpis/regions/regionalLegend、trendTitle/trendFilters/trendKpis/trendBars/trendPoints/trendMonths、serviceGroups、quickApps、scheduleTitle/scheduleDate/weekDays/activeDay/scheduleEmpty、noticeTitle/noticeEmpty、helpTitle/helpText/helpAction。

显式配置的指标和图表是展示快照；未配置时可展示明确标记的示例数据。两者均不自动聚合记录或接实时后端。指标为label/value，KPI可带tone（kpiBlue/kpiGreen）及meta；regions为name/sales/stock，图形比例0–100；trendBars同为0–100，trendPoints使用360×120坐标中的[x,y]数组。日期和日程选择是显示配置，不提供日程创建/编辑服务。

常用与首页快捷应用默认按本次生成服务归类，使用与自动宿主一致的入口选择，不把详情／编辑／新增列成独立应用。已有首页展示配置可保留，但业务入口必须能解析到当前交付的服务和真实目标。

链接使用title/target，可选recordId/mode。浏览链接必须指定存在于目标数据集的recordId；编辑链接按create/edit/copy校验对象，不能指定未生成页面或外部URL。quickApps另可选icon=a1至d4的包内标准图标；服务组使用title/tone/items。未配置的业务链接不输出假按钮，正式页不提供仅演示的新增日程/编辑工作台入口。

支持open-page/switch-tab/close-tab/recent/theme/select-day，声明动作须有对应页面或数据。最近常用按实际访问页面所属的服务归类，在已配置快捷应用中展示，不区分同一服务的详情、编辑页面及记录模式；配置数据和页面无关的旧最近条目会过滤。页签仍使用已验证的未保存输入保护。所有文本转义后显示，不按HTML执行。正式工作台首页页签固定显示“首页”，首页内容标题仍按页面声明。未提供指标时可展示明确标注为“示例数据”的模拟指标和图表，仅供展示，不代表实际待办或业务统计；已明确配置的数据优先，服务入口仍仅指向本次交付的真实页面。

## 正式页面默认内容清理（r21）

未声明statusField时不继承模板状态字段/开立文案。选择统计仅对声明type=money的列按真实键求和，标签使用列label；没有金额列时仅显示已选行数。显式业务工作台顶栏使用本次项目标题；缺少区域或趋势数据时使用明确标注的示例图表，已有指标快照保留。简单应用的自动宿主使用模板实验室标准首页预设，按上述规则加入服务级常用和快捷应用；示例数据不代表实际业务指标，不据此创建新的整体导航区域。标准首页中的示例内容不代表本次业务数据。旧模板演示保持原样。

## 展示面与审批边界

页面的 `displayScopes` 是"某块展示内容真的会渲染"的具名承诺：`{display, sourceQuote}`，`display` 只能取注册表公布的`已支持面`（`status-transition`、`record-status`、`audit-info`，判据取自物化模型：实体 lifecycle、页面 statusField、数据集 audit），`sourceQuote` 必须是该展示对应的具体需求句且不得与页面级引文相同。承诺的面没有在该页物化出来即拒绝。注册表同时公布`生产线不可得面`（`approval-workbench`、`smart-audit`）：普通生产单据默认无业务助手；生产单据的记录级审批与协作展示见下文，模板实验室的完整审批页签与 `assets/approval` 演示件仅在非生产构建产出，且演示单据固定、不读当前记录（依据 `EXCEPTIONS.md` 的 E03）。声明不可得面一律具名拒绝，出路只有两条——改用已支持面重新表达，或写进 `plan.requirementCoverage.unimplemented`（正式生成会因此拒绝出整包）。需要以已支持面顶替字面能力时，写 `plan.requirementCoverage.approximated:[{sourceQuote, display, reason}]`：`display` 必须是某页真实兑现的已支持面，该句不得再被任何控制逐字认领，否则拒绝；登记内容会进构建回执的 `displayDisclosures`，让"近似"在交付层可见，而不是悄悄当成已实现。一旦出现漏项或被承诺的展示面，需求每一句都必须由控制级引文（页面、字段、动作、范围、展示、壳例外、未实现或近似登记）核销。未声明 `displayScopes`、未排序 `toolbar.actions` 的既有计划在**库调用**（直接 materialize）下不受以上任何检查约束。正式出包入口 `produce` 另有一层需求归属门禁：PC 正式计划必须处于 `STRICT`（跑过 recommend，逐句归属 + 每条 resolved 结论写 `deliveredBy` 点名已物化控制）、`WAIVED`（`coverageWaiver` 指向盘上可核验的既往交付）或 `UNAUDITED`（显式 `--coverage-audit-unaudited`，回执标注并被 verify 拒绝签发认证）三者之一；并一律声明 `requirementAttestation`：只有严格档且零未实现、零近似、**零引用归属（`attested`）**才允许自称 `FULL`——`attested` 只能被机器证明「引用存在」，证不了「语义已兑现」，所以仍有 `attested` 句子时一律 `PARTIAL`，认证档位也只到 `CERTIFIED-DECLARED`（打印 ⚠️ 并逐句点名，需人工引文核对与真实浏览器验收）。归属证据只能是控制键或 `css:<随包样式>#<选择器>`，不接受自由文本；一份证据只能核销一句需求，不能复用来替多句背书。认证文案的边界：任何 `CERTIFIED*` 只陈述「结构核对通过」，并同时披露「仅登记引用 N 句」与「页面级引文兜底 M 句（未点名具体控件）」，不得声称需求已兑现——字段/页面承担某句是人的配对，机器只查得到被点名的东西存在与否。

### 明细计算列的受限本地模拟

经用户明确授权且原文可核对时，支持同一明细表两个非负数相乘、保留两位并按十进制四舍五入。规则格式和限制见 `workflows/document-line-items.md`；所有共享明细来源的页面声明须一致。初始值使用安全整数或精确十进制字符串；超过限制、无效值或不一致数据被拒绝。本地引用及语法检查不认证用户身份，也不能独立判断需求全文语义。

### 当前记录的单据辅助区

标准 PC 单据可在页面 `config.documentSupport` 声明布尔项 `business`、`approval`、`collaboration`。未声明助手的普通查看与编辑页把宽度留给正文。已采用业务助手时默认展开。审批办理或明确的流程协作提供页头入口，点开独立右侧滑层。仅当需求明确 YonBuilder 共用侧滑时可声明 `combined:true`，并同时启用审批和协作。

`records` 按实体记录的稳定 `id` 保存选项；每条可覆盖上述三个布尔项，`facts` 与 `approvalHistory` 为 `{label,value}` 数组，`comments`、`attachments` 为已提供的文本数组。切换记录时按当前 id 重新取值。可办理的本地决策来自当前状态允许的已声明 lifecycle 迁移。远程审批、发送评论和上传附件须有实际接入证据。

标准列表 `main-table.columns[].sum` 接受显式布尔值。可加总数值列可以开启；文本、业务标识和参照/枚举列不得伪装成求和列。显式 false 保留并优先于默认。正式 StandardList 构建对已声明金额及明确数量类数值列按业务单据建议配置汇总，单价/率/标识等不自动启用；此为项目的 UI 默认策略。实际尾部小计取本页，合计取查询过滤全集，不改变业务记录。
