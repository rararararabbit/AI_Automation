# 移动端实例输入与生成契约

正式页型包括标准移动工作台、卡片列表、详情编辑、只读详情和流式只读详情。移动工作台属于版本 2 已审查入口，使用 [移动工作台组件合同](references/workbench-components.md) 中的 `home`。版本 1 输入继续用于现有标准列表及详情示例复跑。未知 variant 在构建前拒绝。

构建期使用 Node 与 JSON 输入，交付期使用静态 HTML、预编译 Tailwind CSS 和原生 JS。JSON 实例文件不进入交付包；页面首屏在生成期成形。惰性 HTML template 保存同一批记录初值，供业务事件读写，不包含组件 schema 或执行代码。

## 命令

新业务采用 v2；v1 命令保留为历史输入重放。正式 v2 示例从 skill 根目录执行：

```sh
node scripts/review-production.mjs --instance mobile-tailwind/examples/reviewed-basic/instance.json --review mobile-tailwind/examples/reviewed-basic/review-draft.json --out mobile-tailwind/examples/reviewed-basic/production-contract.json
node mobile-tailwind/scripts/build.mjs --instance=mobile-tailwind/examples/reviewed-basic/instance.json --out=/absolute/output/reviewed-basic
bash verify.sh /absolute/output/reviewed-basic
```

agent 先完成原需求和洁净需求的语义审查，填写 `review-draft.json`；命令只校验与绑定材料指纹，不会替 agent 自动理解需求或签发视觉结论。无冲突不增加用户确认步骤；实质冲突的处理依据需要能追溯到需求或已确认材料。`productionContract` 按实例文件所在目录解析，必须指向最终审查输出。

v2 的每个页面显式声明 `fields`、`listFields`、`requiredActions`；审查草稿中的 `definition` 与实际页面定义逐项一致，`fieldEvidence`、`actionEvidence` 引用原始或洁净需求原文。`semanticReview` 包含 `status=complete`、`method=agent`、审查者、findings、rules、unresolved。规则使用 page/field/action、roles/states、when 和 allow/deny；相交条件的互斥规则失败。当前只支持与真实 readonly 配置一致的无条件编辑规则；尚未实现的按角色/状态权限会明确拒绝，不能仅验证规则格式后声称已执行。

构建核对原需求、洁净需求和实例哈希、页面/字段/动作完整性、目标页面及运行支持。`delivery-manifest.json.production` 单独记录协议、审查范围、材料和能力指纹，`parityStatus` 仍为 NOT_RUN。v1 的 production.mode 为 legacy-replay，semanticStatus 为 NOT_ESTABLISHED；历史构建成功不证明新业务审查完成。

以下命令用于兼容 v1 输入：

从 skill 根目录运行：

```sh
node mobile-tailwind/scripts/review-requirement.mjs mobile-tailwind/examples/standard/requirements.md --out mobile-tailwind/examples/standard/review.json
node mobile-tailwind/scripts/build.mjs --instance=mobile-tailwind/examples/standard/instance.json --out=/absolute/output/mobile-standard
bash verify.sh /absolute/output/mobile-standard
```

`instance.json` 中的 `review` 按实例文件所在目录解析，也可用 `--review=<path>` 指定。Review 必须来自真实需求文件，需求哈希、页面名称和模式必须与重新判定一致。每个页面用 `## 页面：页面名称` 单独描述。

构建使用 Tailwind CSS 3.4.17；没有编译器时，必须同时具备 `assets/css/tailwind.css` 和 `assets/css/compiled-source.json`。构建会核对样式、主题、页面/运行代码、实例渲染器及构建器的指纹，源码或缓存被修改后禁止继续复用旧 CSS。安装包内声明的编译器后重新执行上述构建命令，会更新预编译文件和来源记录。已有输出只有在完整生成成功后才替换；缓存错误不会发布为新交付。

## 实例字段

完整示例见 `examples/standard/instance.json`。

| 字段 | 作用 |
|---|---|
| version / name | version=2用于正式审查生产，version=1仅兼容重放；name隔离运行会话 |
| review / productionContract | v1路由审查 / v2正式审查契约，均按实例位置解析 |
| entry / shell | entry 必须在页面范围内；shell=true 且多页时生成应用壳，单页直接作为入口 |
| now | 可选的固定时钟，供基线数据与生成回归使用 |
| datasets | 构建期记录集合；每条记录按recordKey（默认OrderNo）具有唯一非空标识；对象明细须显式声明collections |
| pages | 本次页面清单；key 为输出文件名，reviewPage 对应需求页面名称，mode 必须与 Review 一致 |
| pages[].title / dataset | 页面标题和数据集 |
| pages[].fields | 字段 key、label、type、required、readonly、default、more；picker 有 options 的 value/text |
| pages[].listFields | 列表实际展示的字段与标签 |
| pages[].detailPage / listPage | detailPage指向mobile-detail-edit，listPage指向mobile-list-card；目标须存在且与当前页使用同一数据集 |
| pages[].actions | 列表动作 edit/copy/delete；edit/copy 需要声明关联详情页 |

初始记录从输入写入 HTML 并恢复到运行时时，保留 `null`、空数组、混合基本类型数组、数值、布尔值和字符串的区别。列表展示的空值占位符与生成首屏一致；金额 `0` 和 `false` 不按空值处理。 数据键按对象自身属性读取，`constructor`、`toString` 等同名字段不会读取内置属性；未赋值字段使用声明的初始值、默认值或占位符。

支持 text、number、textarea、picker、datetime、switch、radio、checkbox、selector 字段。switch/checkbox 使用布尔值，false 不当作空值；readonly 或 disabled 时不能操作。radio 对应原 Radio.Control 列表弹层，字符串 options.value/text，mandatorySelection=true 保留重复选中的值，否则重复点击清空；valueShape=array 时保存为至多一个字符串的数组。selector 对应已登记源页的单选标签，值始终为数组，重复点击清空，支持单项 disabled；多选 Selector 尚未列入来源范围，不接受 multiple=true。datetime 可声明 dateMode=day，只显示和保存日期并打开三列日期选择；默认保留原日期时间行为。

页面可显式设置 `requiredOnly: {default:false, label:"只看必填项"}`，同时将 required-only 加入 requiredActions。开启时隐藏非必填行和更多按钮，关闭后保留值；保存并新增恢复该控件默认态。标准详情未声明该选项时不生成新控件。

`collections` 默认声明只读明细集合：key、label、rowKey、fields（key/label/type，type 为 text 或 number 展示提示，保留原值）、required 和 emptyText。初值来自 initialValues[集合键] 或当前记录同名属性。每行必须有唯一非空字符串或数字标识，行内只允许标量值；同数据集关联页面使用一致集合定义。支持展示、空态/必需明细检查、复制隔离和保存回读；任意未声明的对象数组和更深嵌套仍会报错。

编辑页可显式声明 `editable:true` 和 `materials`（code/name/spec/model/image/record）；物料选择复用公共搜索、列表和 Stepper，record 将物料数据映射到声明的明细字段。图片仅引用包内 assets/img，并在构建时检查存在。字段 `stepper:true` 生成数量输入，`precision` 为 0～8；编辑卡片中的 `hidden:true` 字段只保存、不展示。`total` 声明 key/label/precision，按该字段汇总。提供内置复制、删除和数量编辑，不接受任意自定义行 actions；取价、批改等业务服务由 DOM 事件接入。

`picker` 的旧 native 实例（未声明 `pickerMode`）保留既有参照弹层兼容行为，options 保留 value/text，可提供 code/alias；`multiple:true` 保存字符串数组。此 legacy 命名不代表官方滚轮 Picker。明确 `control:reference` 的 list/tree/table 参照仍按其独立数据合同处理；不能将其视觉来源等同于 Picker、Radio 或 Selector。

公共普通 `type:select` 现在显式投影为 native `type:picker, pickerMode:wheel`，用官方 PickerFactory/PickerView/Wheel 源码所定义的单列字符串选择适配。`pickerMode` 是 native 桥接标记，不是新增公共业务字段类型。字段始终保存一个字符串（空值 `''`）；控件内部使用一列 options 和至多一个字符串/null 的值数组，只在确认时解包回填。取消、关闭、打开时的草稿候选归一化均不改业务值；原值不在候选中时也不自动提交第一项。无候选可确认空值，必填保存校验独立执行。

此单列模式拒绝 `multiple:true`、数组/数字字段值、参照/时间混合声明、真实嵌套候选、`disabled:true` 候选及重复编码；错误定位字段并说明原 Picker 缺少相应能力。`disabled:false`、空 children、同名但不同编码的候选均保留。字段 readonly/disabled 沿现有入口规则阻止操作。默认没有搜索、收藏、参照菜单、清空按钮或鼠标滚轮选择；不改成 Radio/Selector，也不复用日期的数字列状态。这里说明来源与适配范围，不表示已完成原厂像素验收。

`datasetOptions.<数据集>.recordKey` 可指定业务主键，默认 OrderNo。自定义主键使用独立的存储命名空间，保留旧 OrderNo 数据，不自动迁移或覆盖旧会话。`pages[].fieldMap` 把 billNo/customer/billDate/tradeType/billStatus/shippingStatus/attachmentCount/materialCode/materialName/amount 映射到业务数据键，仅影响查询和显示，保留原始记录键。需要按任意字段实时搜索且未声明日期筛选的列表可使用 queryMode=fields 与 searchFields，列表字段直接读取原数据；该模式不提供标准排序/筛选操作，声明这些必需动作会失败。

当前不生产工作台；可声明列表和关联详情，或仅构建支撑页。只要列表时不会擅自加入其它页面，但声明浏览/编辑/复制等动作必须提供相应详情目标。上述支持是生成与功能范围，新业务整页视觉仍须单独验证。

未指定 now 时，自动日期字段在页面打开时初始化，产物不固化构建机时间；明确提供的字段初值/默认值仍保留。now 用于固定回归场景，浏览器对照时须给参考页设置相同的时钟。

当前实验室对照实例为 `examples/template-lab/instance.json`，使用九条 CSD 共同数据、客户标题卡片和吸底新增；`examples/standard/` 保留为早期三条 STD 数据的兼容回归输入。当前默认列表结构以新实验室为准。

## 流式布局详情-浏览态（mobile-detail-flow-browse）

- 正式规划 `kind` 与实例 `mode` 均为 `mobile-detail-flow-browse`，注册 ID 为 `bip.mobile.detail-flow-browse.v1`。自然语言明确“流式布局详情”时命中该页型。
- 复用标准只读字段、卡片、导航、弹层及 Token，以连续分组展示；`fields[].group` 按声明组织分组，`collections[].collapsed: true` 可声明初始收起。
- `fieldMap.shippedRate/outboundRate/invoicedRate/receivedRate` 显式绑定四项履约百分比；未声明不显示，零值保留，不自动计算或虚构进度。
- 正式生成支持 `browse/return/expand/print`，只读关联和数据隔离与普通浏览态一致。实验室的订单、审批记录及收款／复制／编辑按钮仅作复刻演示，不会带入业务生成或执行线上操作。

## 独立单据浏览态（mobile-detail-browse）

`mobile-detail-browse` 是独立只读页型，使用标准移动组件与 Design Token；不以编辑表单的禁用态替代浏览布局。

- 正式规划的 `kind` 为 `mobile-detail-browse`，实例 `mode` 同名。自然语言标题中明确“浏览态”“只读详情”或“单据浏览”时可推荐此页型。
- 通过 `fields` 配置只读字段，`fieldMap.customer/billDate/billStatus` 绑定摘要中的客户／日期／状态，主键来自数据集 `recordKey`。未声明的示例字段、状态、图片、附件与审批按钮不进入业务产物。
- `collections` 使用既有集合定义。明细字段 `sum:true` 时按数值计算合计；支持明细计数、空态及只读明细弹层。未声明合计的字段不计算。
- 动作仅支持 `browse/return/expand/print`；打印是浏览器本地打印。没有编辑、创建、复制、保存、上传或后台审批能力。URL 即使带 `mode=edit` 也不生成编辑控件。
- 列表可将 `detailPage` 指向浏览态，同数据集且仅提供浏览；若同时要求 create/edit/copy，关联校验拒绝，必须使用编辑支撑页。
- 运行时复用记录组件读取同源本地记录，通过 `orderNo` 选择记录；编号不存在时显示错误，不回退到另一张单据。字段显示保留 `0`、`false`、空值及枚举标签。
- 实验室销售发票模板保留源页面的视觉和演示入口；其中联查、弃审仅说明未接入服务，不执行线上操作。该示例不构成通用审批业务能力。

## 业务行为

- 当前列表按实验室的编码、客户、交易类型、发货状态、物料编码和物料名称实时搜索，支持清空、空态、整行浏览、编辑、复制与吸底新增；仅显式声明 delete 的兼容输入保留删除动作。
- 详情支持 browse/create/edit/copy、更多字段展开收起、必填校验、取消、保存、保存并新增和保存回读。
- 字段的 readonly 配置在生成与运行时均保留；只读选择字段和日期字段不能通过点击外层容器打开弹层修改，其他可编辑字段保持正常录入。
- 保存成功提示在真实本地状态更新后触发；存储失败显示错误，不冒充成功。会话数据以包名和数据集隔离。
- 业务页通过 core/records.js、core/datetime.js 与 record-actions.js 绑定动作，不重新引入 React、远程请求或页面级 JSON 渲染器。
- list-card 与 detail-edit 保留原版flex壳；不把外部工作台或实验室工具壳算作当前核心模板。

## 验证范围

验证器按 manifest 的 pageSpecs、entry 和 shell 检查实际页面、导航、静态内容、行为引用和资源哈希，核心模板与支撑页按本次声明生成，不增加目录外的运行页。构建不得修改公共模板，不得覆盖普通非空目录或被用户修改过的交付包。

这些是静态与行为契约。严格视觉签核仍需完整原版入口、相同环境、真实交互状态和零 RGBA 像素差证据；不能用静态检查或内存 DOM 单元测试替代浏览器验收。

通用字段可配置 placeholder；datetime 可配置 pickerTitle。datasetOptions.<数据集>.storage 可选择 session（默认）或 local，存储失败保持原有回滚与反馈。标准模板未显式使用这些配置时保持已确认默认行为。

## 标准页面关联校验

审查和构建共用page-relations.mjs检查detailPage/listPage。目标为空、不存在、页型不匹配或跨数据集时，正式v2审查及v1/v2构建都会拒绝；即使旧审查契约哈希完整，也须通过当前关联约束。

标准列表的查看、新增、编辑和复制共用detailPage，具体模式通过URL参数传递。editPage是已外置业务变体的旧参数，标准生成器不消费它，因此明确拒绝，不能留在输入中冒充已配置。

## 正式生产与原模板重放的记录行为

v2正式页由构建器标记data-production-mode=reviewed-production。编辑后保存并新增清理旧编号和编辑上下文；同一秒连续新增分配独立编号；显式重复编号或不存在的编辑目标拒绝保存。复制只清空主键并保留源数据，不加入“复制示例”备注、固定日期或场景标签；更新保留当前表单未覆盖的记录字段。

正式保存前读取最新本地记录，保留其他页面的新记录；目标记录相对进入编辑或上次保存时已变化则阻止覆盖并保留输入。读取失败、坏JSON、非数组或重复/无效编号不会回退种子后写入。有效[]保持为空，恢复后可重试。该机制是本地原型的过期编辑检查，不是服务端事务锁。

v1重放保留原模板的历史编号与连续保存行为：编辑后save-next仍可能沿用旧编号，同秒默认编号可能相同。v1用于原模板运行对照，不作为新需求正式生产入口。旧222状态签核只适用于含补丁的参考副本及该输入，不覆盖v2新业务或任意连续操作。

## 已确认的底栏要求

用户明确“不能裁切”。高级筛选底栏保留当前纵向flex布局，内容超高时内部滚动，取消/重置/确定完整可见且可点击。此项为用户确认的原始布局差异，不恢复原版裁切；其他原始行为差异独立记录。

## 预览宿主与应用入口

preview.html是独立桌面工具壳，不载入移动rem适配或业务组件运行脚本。手机装饰位于iframe之外，三种预设指iframe内容视口的真实宽高。预览直接加载instance.entry的标准页面；shell=true时，index.html仍是声明的应用入口，但预览不再把应用壳套进手机页面。小窗口通过宿主滚动查看完整手机，不缩小或修改内页视口。

预览主题通过父子页面消息同步，HTTP与file离线均可使用。切换主题不重载内页、不写入个人主题存储，未保存表单值保持不变；页面跳转和返回时同步当前预览主题。独立打开业务页面时保留原有系统/存储主题行为。内页只接受直接父窗口发送的light/dark预览主题值。

## 原始目录与参考副本的验收区别

已登记的参考副本包含状态订阅等补丁，不能据此证明原始目录完全一致。用户指定原始目录的tinper-store shim没有同样订阅逻辑；未经修补的实际入口在直接编辑/复制、部分保存后的字段回填和显示上与当前产物不同。新需求必须按当前实例契约与实际交付验收。

## 正式页面默认内容清理（r21）

v2查询标签来自fieldMap对应的声明字段label；billNo默认关联recordKey，同名标准角色可由声明字段推导，其余角色需明确映射。未映射角色不输出对应条件；状态选项取关联字段options或初始数据的真实状态。未映射日期时不显示日期筛选，默认全部时间允许无日期记录；设置日期区间后只匹配有日期记录。默认文本搜索覆盖recordKey和listFields，可用searchFields显式指定。

未声明状态映射时不显示默认开立标签。演示用标准明细不进入v2，声明的collections仍输出。仅在详情页声明 `upload` 时显示模板图片附件控件，支持将图片和名称保存在浏览器本地记录中，并在浏览、编辑、复制时回读；每张图片不超过 1 MiB、每条记录图片合计不超过 2 MiB，实际容量仍受浏览器存储限制；不连接后台，也不支持通用文件。浏览态不可增删，读取未完成或失败时不允许保存，浏览器存储失败会保留当前输入并提示。未声明 `upload` 时不显示附件入口。同一数据集只要有页面声明 `upload`，同一浏览器环境和同源下该数据集所有生成页面的本地写入均使用浏览器 Web Locks；不支持 Web Locks 时拒绝写入并保留输入。未声明图片附件的数据集沿用既有写入行为，其跨页并发不具备同等保护；已打开的旧版本页面也不参与新锁，更新或关闭旧页后再协同编辑。未配置more字段时不显示空的更多开关。浏览态与干净表单返回不确认；字段/集合相对初始或上次保存快照有变化时确认，取消保留输入。删除提示为通用记录名称。v1实验室编辑示例已按用户指定的采购订单页替换公共骨架；新编辑页不沿用旧版详情的视觉签核。

## 移动列表的层级与分屏

同一实体的多级列表用 `hierarchy: {parentField, labelField}` 声明父键和显示列。两列都必须存在于审查后的列表／实体字段；非根记录的父值必须命中同数据集的记录标识，循环与孤立父值将被拒绝。下钻按钮和点击卡片查看详情分开；面包屑、系统返回和页面返回保持层级。H5 自己承载列表和详情时，可在有明确 `detailPage` 的列表上声明 `adaptive: "list-detail"`。同一个详情文档在紧凑屏和展开双栏之间移动视口，目标记录和未保存输入保持；宿主自己提供分栏时沿用宿主导航。

只读详情的基础信息默认前四行可见。声明 `visibleFieldsLimit` 为正整数可调整，为 `"all"` 则全量展开；逐字段已声明的 `more` 保持其范围。短列表不会生成展开控制。编辑态可写范围仍由字段和页面的已审查动作决定。

## 移动仪表板

`mobile-dashboard` 使用其 `dataset` 中的记录，且 `fields` 必须声明所有分组、筛选和度量字段。在 `dashboard` 声明 `filters`、`metrics`、`charts` 三个数组。全局筛选采用 `{key,label}`；指标使用 `{key,label,aggregate,field}`；图表使用 `{key,title,type,dimension,aggregate,measure,filters,detailPage}`。`type` 支持 `bar` 与 `line`，`sum` 要求数值字段，`count` 可省略度量字段。局部 `filters` 是该图独有的字段 key 数组。点选数据点或等价的数据行，携带全局、局部和分组条件打开 `detailPage` 指定的同实体列表，返回后保持原筛选条件。使用筛选或明细时分别声明 `filter`、`drill` 动作。空事实显示“暂无数据”，有事实但求和输入缺失显示“—”，事实为零时显示数值零。

显式表参照单选点行立即回填稳定 ID，多选保留草稿并在确定后一次提交；已选管理与单行详情均不会写回表单。`tree-table` 的 `reference.categories` 只用作过滤范围，实际返回值来自 `options` 列表中的记录（其 `data.category` 绑定类目）。取消或关闭保留原值。
