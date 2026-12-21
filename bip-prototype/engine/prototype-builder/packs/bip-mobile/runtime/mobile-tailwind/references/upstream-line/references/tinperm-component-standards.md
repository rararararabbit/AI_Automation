# TinperM Component Standards

本文件定义 Tinper-M 移动 builder 的模板类型与组件类型硬约束。业务界面必须先完成 Template Match、Component Match 和 Token Match，再进入代码生成。

## Unit Rules

- 移动端单据还必须完成 BIP Regulation Match：读取 `references/bip-mobile-voucher-regulations.md`，将 `移动端单据` 法规中的查询预置、按钮外露 / 顺序、单据模板、公共交互、业务组件语义和国际化要求纳入 Confirm 与 UXMaster Review。
- 最基础约束：生成页面必须优先匹配 TinperM-Pro 高级组件和 `@tinper/m` 基础组件，再使用组件 API 支持的 `type` / `mode` / `color` / `fill` / `size` 等类型变体和 design token 实现界面状态、语义和风格。不得先通过硬编码 CSS 复刻截图外观，再用 `div/span` 反向模拟标准组件。
- 所有移动页面必须先建立固定页面骨架：导航区固定在视口顶部，底部按钮工具栏固定在视口底部，并在基础页面层级中最高；中间内容区独立滚动，不得让 `NavBar` 或底部 `ToolBar` 随列表、表单、详情内容一起滚动，也不得被业务模块、底部助手面板或普通固定块覆盖。临时浮层仍按后打开者最高处理。
- 固定 `NavBar` 必须作为页面根节点下的 `position: fixed; top: 0; left: 0; right: 0` 层输出，固定层 `z-index` 使用导航 / fixed 层 token 或不低于 `1000`；内容滚动容器必须预留 `0.88rem` 顶部空间，浏览态头图区可通过 `hero padding-top: 0.88rem` 预留。仅给 header / 查询区设置低层级 `sticky` 不等同于固定导航。
- 固定 `NavBar` 和底部 `ToolBar` 不得放进低层级内容容器、头图区、卡片区或任何会创建 stacking context 的父级里；优先作为页面根节点下的同级固定层输出，避免子元素 `z-index` 被父级层级限制。
- 移动端页面主体滚动容器必须隐藏原生滚动条但保留触摸滚动能力；标准实现为滚动容器设置 `scrollbar-width: none`、`-ms-overflow-style: none`，并隐藏 `::-webkit-scrollbar`。不得通过禁用滚动、裁剪内容或缩短内容高度来隐藏滚动条。
- 所有颜色、字号、间距、圆角、阴影和组件 CSS 变量必须先做 Design Token Match：组件 API CSS 变量 > `theme.md` 全局 token > 页面语义 token > 有说明的 fallback。
- Design Token Match 必须先识别用户风格意图，再定义 token 和组件类型变体策略；输出链路为“风格意图 -> token 定义 -> 组件 type / mode / color / fill / size -> 全局主题效果”。
- 整体风格调整必须通过主题 / 页面语义 token 覆盖和标准组件类型变体共同实现，例如蓝色主题可将 `--page-color-primary` 映射到 `--mui-color-info` 或业务蓝色 token，同时为 Button、Tag、Tabs、Dropdown、Checkbox 等选择 API 支持的 `mode` / `color` / `fill` / `type` / `size`；不得逐个选择器硬改色，也不得选错 type 后用 CSS 强行模拟。
- 页面样式不得直接散落硬编码视觉值；统一在页面根类声明语义 token，再由业务选择器消费。
- 规范沟通可用 `px` 描述间距、尺寸和对齐；代码实现优先转换为 `rem`，换算基准为 `1rem = 50px`。
- 高频换算：`8px = 0.16rem`、`15px = 0.3rem`、`16px = 0.32rem`、`20px = 0.4rem`。
- `1px` 发丝线、边框线和移动预览壳可保留 `px`。
- 规则文本中出现 `8px`、`15px`、`16px`、`20px` 时代表语义尺寸；生成 Less / CSS 时应使用对应 rem，除非组件 CSS 变量或第三方 API 明确要求 px。
- 页面大模块存在独立标题时，标题字号语义值必须是 `15px`，代码实现为 `0.3rem`；例如子表模块标题、附件模块标题、独立信息分组标题。
- 浏览态只读表单字段字号语义值必须是 `14px`，代码实现为 `0.28rem`，并通过页面语义 token（如 `--*-browse-form-font-size`）映射 design token；浏览态字号应小于编辑态录入表单，不得直接沿用编辑态字段字号。
- 仅录入类表单字段标题适用 `6` 字折行规则：`Form/Form.Item`、`FormItemWrapper` 等编辑态录入字段的 label 一行最多显示 `6` 个中文字；超过时是 label 文本自身在标题列内折行，value / 控件仍保持在右侧同一字段行，不改成 label/value 上下布局。列表卡片、子表行卡片、浏览态主表只读字段、合计区和子表行只读详情浮层不适用该折行规则。

## Template Match

模板类型只允许落入当前 v1 三种移动模式下的细分模板。

### `mobile-workbench`

- 模板信号：角色工作台、入口聚合、指标磁贴、应用宫格、轮播 / 摘要区。
- 业务目标：为角色或高频业务提供首开入口、任务摘要和快速跳转。
- 样板依据：`src/pages/workbench/Workbench.tsx`。
- 标准组件：`Swiper`、`Image`、`Grid`。

### `mobile-list-card`

- 模板信号：标准列表页、订单 / 业务对象查询页、卡片列表、快捷筛选、列表操作栏。
- 业务目标：查询、筛选、浏览一组对象，并继续进入详情或执行一个高频主操作。
- 样板依据：`src/pages/purchase-inventory/PurchaseInventory.tsx`。
- 标准组件：`NavBar`、`SearchBar`、`Dropdown`、`Popup`、`Form`、`Input`、`Selector`、`DateTimePicker`、`Icon`、`List`、`Card`、`Tag`、`Button`、`ToolBar`、`Dialog`、`Empty`。仅批量操作模式增加 `Checkbox` / `Checkbox.Group`。
- 条件组件：当业务明确存在状态页签、分类视图或多视图切换时，才使用 `Tabs`、`Tabs.Tab` 承接；默认列表页不主动生成顶部页签。当页面只有单一高频主动作时，可使用 `FloatingBubble` 承接。

### `mobile-detail-edit`

- 模板信号：主子表详情、单卡详情、多分组流式详情、浏览 / 编辑双态表单。
- 业务目标：查看或编辑单个对象，承接字段分组、明细、附件和固定底部动作。
- 样板依据：`src/pages/purchase-inventory-detail/PurchaseInventoryDetail.tsx`、`templates/page-templates/purchase-order-standard/PurchaseOrderDetail.tsx`；新增 / 编辑 / 复制闭环按 `references/mobile-detail-edit.md` 的已验证新增态条款执行。
- 标准组件：浏览态至少使用 `NavBar`、`Card`、`Tag`、`Icon`、`ImageUploader`、`ToolBar`、`Button`、`Dialog`；有子表行详情时还必须使用 `Popup`、`Form`、`Input` 承接只读详情字段。编辑态至少使用 `NavBar`、`Form`、`Input`、`TextArea`、`Radio.Control`、`DateTimePicker`、`Switch`、`ImageUploader`、`ToolBar`、`Button`、`Dialog`。
- 条件组件：当存在多子表、多视图切换或原型明确用页签承接明细 / 附件时，使用 `Tabs`、`Tabs.Tab`；原型是纵向明细 / 附件分组时，不强制生成 Tabs。

## Template Priority

1. 先判业务目标：入口聚合、集合浏览、单对象查看 / 编辑。
2. 再判结构证据：工作台磁贴、列表卡片、主子表 / 表单 / Tabs。
3. 最后判交互闭环：入口跳转、查询筛选、浏览编辑、保存取消。
4. 任一页面单元无法稳定判定模板类型时，停止当前链路，不进入 Build。

## Component Match

组件类型先从页面任务抽取，再优先匹配 `tne-tinpermpro-fe` / TinperM-Pro 高级业务组件；无合适高级组件时，再映射到 `@tinper/m` 基础组件。组件 API 与 demo 以 `references/tinper-mobile-guide/` 为准。

组件完成映射后必须继续做 Design Token Match：读取组件 API 的 props 类型、CSS 变量表和 `references/tinper-mobile-guide/references/theme.md`，先选择正确 type / mode / color / fill / size，再将颜色、字号、间距、圆角、阴影映射到 `--mui-*` / `--ynfm-*` 或页面语义 token。

## Component Source

| 来源 | 包 / 运行方式 | 组件定位 | 使用要求 |
| --- | --- | --- | --- |
| Base | `@tinper/m` | 基础移动 UI 组件 | 生成前读取 `references/tinper-mobile-guide/references/<component>/API.md` |
| Pro | `tne-tinpermpro-fe` / TinperM-Pro | 高级业务组件 | 生成前读取 `references/tinper-mobile-guide/references/<component>/API.md` 和 demo，并说明依赖、TNS、模块联邦或运行时加载方案 |

Pro 组件包括 `Table`、`Email`、`Mobile`、`Phone`、`Identity`、`TimeRangeOptions`。业务场景存在 Pro 组件封装时优先分析是否适用；若运行依赖或 API 无法确认，必须列为待确认组件，不得用外观模拟。

| 组件类型 | 标准组件 | 来源 | 适用模式 |
| --- | --- | --- | --- |
| 导航 | `NavBar` | Base | `mobile-list-card`、`mobile-detail-edit` |
| 搜索 | `SearchBar` | Base | `mobile-list-card`：设置 `rightIcon={null}` 去掉默认扫码入口，设置 `showCancelButton` 聚焦显示取消，并拦截组件内部 form 的回车默认提交 |
| 查询下拉 | `Dropdown`、`Dropdown.Item` | Base | `mobile-list-card` |
| 排序单选 | `Radio.Group`、`Radio` | Base | `mobile-list-card` |
| 时间区间选项 | `TimeRangeOptions` | Pro | `mobile-list-card` |
| 高级查询入口 | `Button`、`Icon` | Base | `mobile-list-card` |
| 高级查询面板 | `Popup` | Base | `mobile-list-card` |
| 高级查询表单 | `Form`、`Form.Item` | Base | `mobile-list-card` |
| 高级查询文本条件 | `Input` | Base | `mobile-list-card` |
| 高级查询枚举条件 | `Selector` | Base | `mobile-list-card` |
| 高级查询日期条件 | `DateTimePicker` | Base | `mobile-list-card` |
| 列表 | `List` | Base | `mobile-list-card` |
| 卡片 | `Card` | Base | `mobile-list-card` |
| 浏览态详情卡片 | `Card` | Base | `mobile-detail-edit` 浏览态 |
| 状态标签 / 状态签章 | `Tag` | Base | `mobile-list-card`、`mobile-detail-edit`；浏览态详情若源页面是圆形签章，可优先使用 `Tag fill="signature"` |
| 图标 | `Icon` | Base | `mobile-list-card`、`mobile-detail-edit`；上传、筛选、空白图片、主表内部收敛行等图标从 TinperM 图标中取 |
| 折叠分组 | `Accordion`、`Accordion.Panel` | Base | `mobile-detail-edit` 浏览态纵向子表 / 协议 / 执行明细分组 |
| 子表行详情浮层 | `Popup` | Base | `mobile-detail-edit` 浏览态子表行点击查看详情 |
| 子表行详情字段 | `Form`、`Form.Item`、`Input readOnly` | Base | `mobile-detail-edit` 浏览态子表行详情浮层；只读表单用于承接全字段查看，不套用编辑态必填 / 录入规则 |
| 辅助信息区容器 | `FloatingPanel` | Base | 仅 `mobile-detail-edit` 浏览态且存在业务助手 / 审批 / 协作等辅助内容时生成；作为辅助能力的外层容器，必须用同一 FloatingPanel 实例完成吸底、展开和嵌入 |
| 辅助信息区页签 | `Tabs`、`Tabs.Tab` | Base | 仅 `mobile-detail-edit` 浏览态辅助模块；业务助手 / 审批 / 协作等辅助能力通过页签切换，单据未进入审批环节前不显示审批页签 |
| 多选 / 全选 | `Checkbox`、`Checkbox.Group` | Base | 仅 `mobile-list-card` 批量操作模式 |
| 表单 | `Form`、`Form.Item` | Base | `mobile-detail-edit` |
| 文本录入 | `Input` | Base | `mobile-detail-edit` |
| 多行文本 | `TextArea` | Base | `mobile-detail-edit` |
| 选择器 | `Radio.Control` | Base | `mobile-detail-edit` |
| 日期时间 | `DateTimePicker` | Base | `mobile-detail-edit` |
| 必填项收敛开关 | `Switch` | Base | `mobile-detail-edit` |
| 附件 | `ImageUploader` | Base | `mobile-detail-edit` |
| 页签 | `Tabs`、`Tabs.Tab` | Base | 条件组件：`mobile-list-card` 仅在业务明确需要状态分组 / 分类视图时使用；`mobile-detail-edit` 仅在多子表 / 多视图或原型明确使用时生成 |
| 操作按钮 | `Button` | Base | `mobile-list-card`、`mobile-detail-edit` |
| 操作栏 | `ToolBar` | Base | `mobile-list-card`、`mobile-detail-edit` |
| 浮动主动作 | `FloatingBubble` | Base | `mobile-list-card` |
| 确认弹窗 | `Dialog` | Base | `mobile-list-card`、`mobile-detail-edit` |
| 空态 | `Empty` | Base | `mobile-list-card` |
| 工作台轮播 | `Swiper`、`Swiper.Item` | Base | `mobile-workbench` |
| 图片 / 图标资源 | `Image` | Base | `mobile-workbench` |
| 应用宫格 | `Grid`、`Grid.Item` | Base | `mobile-workbench` |

## Allowed Custom Markup

- `div`、`span` 只允许作为布局容器、文本包裹、字段行内部结构或局部样式挂载点。
- Less / CSS 只允许处理布局、间距、字号、颜色、状态视觉和响应式稳定性。
- 页面滚动容器只能承载主体内容；导航区和底部按钮工具栏必须作为基础页面最高固定层处理，主体内容需要预留顶部 / 底部空间避免被固定层遮挡；业务助手、浮动摘要等普通页面固定块层级必须低于 `NavBar` 和底部 `ToolBar`。
- 若滚动时内容覆盖导航，必须优先检查固定层是否被包在较低的 stacking context 中；不得只继续提高子元素 `z-index`。
- 自定义结构不得承担标准组件职责。
- 标准列表页基线优先读取当前 skill 中最近一次通过校验并已抽取到 `templates/page-templates/` 的可传播标准模板；当前源码常驻页只作为运行样例，不再反向依赖外部调试源码路径。
- `mobile-list-card` 的列表行卡片到屏幕左右边缘语义值必须是 `8px` / 实现 `0.16rem`，第一张卡片距上方区域语义值必须是 `8px` / 实现 `0.16rem`，卡片之间的垂直间距语义值必须是 `8px` / 实现 `0.16rem`；这些间距必须由列表行容器承接，`List.Item` / `.mui-list-item-content-main` / `Card` 自身不得叠加 padding 或 margin。
- `mobile-list-card` 若存在 `共计N条` 统计行，统计行到第一张卡片的距离必须与上方节奏一致，通常只由列表行容器的 `8px / 0.16rem` top padding 承接；统计行自身不得再叠加额外 bottom padding。
- `mobile-list-card` 的顶部 header 与底部 toolbar 左右 padding 语义值必须是 `16px` / 实现 `0.32rem`；卡片类容器自身与屏幕边缘 `8px / 0.16rem`，卡片内部元素与卡片边缘 `8px / 0.16rem`。状态标签与操作按钮组必须右对齐，且最右内容距卡片右边缘 `8px / 0.16rem`。
- `mobile-list-card` 查询区必须使用标准组件链路：排序和时间区间必须由 `Dropdown` 承载；排序使用标准单选组件，时间区间必须使用 pro 标准组件 `TimeRangeOptions`，包含快捷枚举和自定义区间，并将选中值接入列表筛选逻辑。外观只能用于识别组件类型，不允许用 Button / div / `Selector` 模拟查询组件。顶部快捷筛选条件宽度必须随内容自适应，不做均分撑满；每个条件最大宽度不超过视图 `1/3`，推荐 `Dropdown.Item` 使用 `flex: 0 1 auto`、`max-width: calc(100vw / 3)`，超长标题在条件内部省略。
- `mobile-list-card` 高级查询必须作为查询区最右侧独立漏斗入口出现，不归入普通 `Dropdown.Item`；入口使用标准 `Button` 承接但视觉为纯图标按钮，不显示灰色背景；漏斗图标必须使用 `Icon`，建议 `arcfunnel` 或规范确认的 TinperM 图标，尺寸语义值固定 `20px` / 实现 `0.4rem`；选中任一高级条件后入口图标必须回显主题色。
- `mobile-list-card` 高级查询面板必须使用 `Popup position="bottom"` 承接，并开启 `showCloseButton` 与 `popupTitle`；交互形态为从下往上展开的 action sheet，不允许使用右侧抽屉；面板内使用 `Form` / `Form.Item` 组织完整查询条件；文本条件使用 `Input`，枚举条件使用 `Selector`，日期条件必须按 TinperM Form 标准示例使用 `DateTimePicker` 直接作为 `Form.Item` 子控件（`mode="day"`、`placeholder`、`popTitle`、`onOk`），由组件自身呈现日期触发区和右侧日历图标，不得只渲染普通文本或手写日历入口。条件确认后必须接入列表筛选逻辑，重置必须清空高级查询条件。
- 高级查询 `Popup` 高度应占屏幕 `90%`；底部 `取消 / 重置 / 确定` 工具栏必须在面板内吸底显示，内容区独立滚动，不得随字段列表滚出屏幕。
- 高级查询面板本质是编辑态表单：字段必须平铺在白色画布中，左右字段边界到物理屏幕边缘始终为 `16px`；面板内容区不得使用卡片容器、圆角卡片或左右灰色背景露出。
- 临时视图层级必须遵循“后打开的视图始终最高”：基础页面 < header / toolbar < Dropdown / Popover < 高级查询 `Popup` < 高级查询内继续打开的 `DateTimePicker` / 选择面板 / Dialog。若组件默认层级不满足，必须通过组件支持的 `className` / `getContainer` / CSS 变量 `--z-index` 提升后打开视图，不得让后打开面板被前序面板遮挡。移动端预览壳层存在模拟 status bar / handle bar 时，不通过单独变色或动画模拟遮罩；除非能由同一整块遮罩自然覆盖系统区，否则保持 status bar / handle bar 原样。
- `mobile-list-card` 的 `Dropdown.Item` 选中 / 高亮回显必须让文字和箭头同时显示主题色；真实 class 优先覆盖 `.mui-dropdown-item-active`、`.mui-dropdown-item-highlight`、`.mui-dropdown-item-title-arrow-active`。
- `TimeRangeOptions` 必须按 `references/tinper-mobile-guide/references/time-range-options/API.md` 与 `demos/Demo0.md` 实现；至少确认 `ranges`、`value` / `defaultValue`、`onChange`、`onOptionChange`、`fieldid` 的真实 API。
- `TimeRangeOptions` 下拉面板顶部空白必须压缩，外层面板和 `.mui-time-range-options` 不得叠加大块 top padding；压缩间距不得破坏快捷枚举和自定义区间。
- `mobile-list-card` 默认不启用批量操作，不生成卡片多选、底部全选、已选数量或批量按钮；默认列表只提供浏览闭环、行级 `编辑 / 复制` 和底部“新增”。
- `mobile-list-card` 批量操作模式允许使用 checkbox 语义控件承接多选状态；移动端视觉必须是圆形 checkbox，尺寸 `20px / 0.4rem`，卡片内左间距 `8px / 0.16rem`，右侧到标题 / 字段内容 `8px / 0.16rem`，不得做成单选 radio 的实心圆态。
- `mobile-list-card` 批量操作模式优先使用 TinperM `Checkbox type="circle"` 承接卡片多选和底部全选；可用 CSS 变量设置 `--icon-size: 0.4rem`、`--gap: 0.16rem`，不得用 Radio 或纯文本按钮替代。只有需求、原型或样板明确存在批量选择 / 批量操作时才进入此模式。
- `mobile-list-card` 卡片默认字段必须优先选择业务关键字段；主标题计入默认可见字段数量，标题 + 正文辅助字段总数不得超过 `6`，因此正文辅助字段通常不超过 `5` 个。卡片辅助字段每行只显示一个字段，label 与 value 必须使用相同颜色。
- `mobile-list-card` 标准单据列表必须形成“列表 -> 浏览态详情”的默认闭环：整行卡片点击进入对应单据浏览态详情页，路由携带单据主键 / 编码；行内默认按钮为 `编辑`、`复制`，由 `ToolBar + Button` 承接，按钮区必须 `stopPropagation`，不得让行按钮触发行详情跳转。业务没有编辑态或复制能力时，必须在 Confirm 中标记待确认或替换为有明确依据的业务动作；不得默认用“查看”按钮替代整行点击。
- `mobile-list-card` 卡片主标题优先选择名称类字段（如供应商、客户、物料、项目、人员），标题颜色必须使用标题文本 token，不使用主题色或链接色。业务主键（如单据编号、订单编码、合同号）应在字段区作为进入浏览态详情的文字链接，优先使用 `Button mode="text" size="small"` 和标准链接色 token；若主题主色为红色，主键链接不得直接跟随红色主题色，缺少链接 token 时 fallback 到信息蓝 token。点击主键链接时必须 `stopPropagation` 后进入同一路由，整行点击仍保留。只有业务没有稳定名称类字段时，才允许主键作为标题。不得使用手写 `button`、普通文本、Toast 或默认“查看”按钮替代主键链接入口。
- 当补充列表行点击详情能力时，必须同步生成或复用符合 `mobile-detail-edit` 浏览态基线的详情页；不得只生成能跳转的最小骨架、白底字段页或临时详情页。浏览态详情仍需执行 Template Match、Component Match、Token Match 和 BIP Regulation Match，并对齐关键信息区、滚动导航、模块间距、Accordion 子表、附件、底部 ToolBar 和子表行详情 Popup 等标准约束。
- `Button` 必须保留 TinperM 按 `size` 定义的最小宽度：`small >= 1.28rem`、`middle >= 1.4rem`、`large >= 3.8rem`；业务样式可以增加宽度或调整布局间距，但不得把按钮压缩到低于组件尺寸下限。
- `mobile-list-card` 无数据时必须使用 `Empty` 组件，展示 `Empty mode="noData"` 的标准空态插图和 `暂无数据~` 文案；不得显示自定义解释卡片、说明副文案或 `共计0条` 统计行。
- `Empty` 空态图形使用组件内置图形，不传自绘 `image` 替代；样式只负责内容视图定位，空态图形顶部到上方查询区 / 上方模块底部的距离为整个页面视图高度的 `10%`，推荐使用 `padding-top: 10vh`。
- `Empty` 样式必须覆盖组件真实输出类名 `.mui-empty`、`.mui-empty-image-container`、`.mui-empty-image`、`.mui-empty-description`；不要依赖 `className` 透传到组件根节点。
- `mobile-list-card` 的状态标签必须使用标准 `Tag` 组件的文字标签形态，并使用符合业务状态的语义色；文字需加粗，建议 `font-weight: 600`；不得使用无语义实底标签。
- `mobile-list-card` 标准单据列表的增强基线以 `references/mobile-list-card.md` 中已验证的查询链、状态五态、复制新增和批量模式条款为准：查询区必须有排序 `Dropdown`、TinperM-Pro `TimeRangeOptions`、高级查询 `Popup + Form`；列表卡片必须使用 `List/Card/Tag/ToolBar/Button`；批量操作模式额外使用 `Checkbox`；空态必须使用 `Empty mode="noData"` 且图形距离查询区下沿 `10vh`。业务未明确要求状态分组时，不默认生成顶部 `Tabs`；业务未明确要求批量操作时，不默认生成 `Checkbox` / 全选。
- `mobile-list-card` 底部操作栏无明确业务要求时默认仅提供“新增”。`下推`、`审核`、`提交`、`删除`、`关闭` 等流程动作必须来自需求、原型或样板依据，不得作为标准默认能力生成。
- `mobile-detail-edit` 新增 / 编辑 / 复制以 `references/mobile-detail-edit.md` 中的已验证新增态条款为当前基线：页面先判单对象新增 / 编辑，表头必须使用 `Form/Form.Item`；必填收敛使用 `Switch`；选择字段使用 `Radio.Control`；日期字段使用 `DateTimePicker`；备注使用 `TextArea`；附件使用 `ImageUploader`；底部使用 `ToolBar + Button`，默认 `取消 / 保存并新增 / 保存`。保存必须先做必填校验，失败时在 `NavBar` 下方显示紧凑异常汇总条，高度为 `0.56rem`，文案为 `以下数据项校验失败：`，右侧两个文字按钮为 `查看异常` 和 `详情`，两者均用标准链接色的 `Button mode="text"`；`查看异常` 只按从上到下顺序定位异常字段，不打开弹窗，`详情` 打开标准 `Dialog` 按 `表头 / 明细子表` 分组列出失败字段标题名称，不能用失败 Toast、系统级 `ErrorMessage` 或 TinperM 默认 `Notice` 高度替代；成功 Toast `保存成功`，普通保存进入浏览态详情且返回落列表，保存并新增清空表单继续录入，取消按脏状态用 Dialog 二次确认。
- `mobile-detail-edit` 浏览态以当前已验证的浏览子模板规则为基线：页面先判单对象查看，浏览态主表字段不得用编辑表单模拟；对象摘要、主信息、子表明细、附件等只读大模块使用 `Card` 承接；子表 / 协议 / 执行明细等纵向折叠分组使用 `Accordion / Accordion.Panel`，且必须补齐来源页分组内容，不得生成空分组头；状态使用 `Tag` 语义色或 `fill="signature"` 签章；上传、辅助视觉图标使用 `Icon`；附件入口仍由 `ImageUploader.children` 承接；底部操作使用 `ToolBar + Button`，按钮顺序按源页面或业务依据，不生成无依据流程动作。
- `mobile-detail-edit` 浏览态的顶部可按源页面使用业务色头图承接 `NavBar + 摘要 Card`；头部关键信息卡片为默认标准样式：左侧标题 + 单据编码 + 辅助字段，右上角 `Tag fill="signature"` 或同等标准签章展示单据状态，单据编码后默认跟随复制功能。左侧字段纵向间距必须紧凑，复制按钮不得撑高编码行；标题、编码、辅助字段必须分别接入 design token，辅助字段优先使用描述类 `--ynfm-*` / `--mui-*` token，不得硬编码颜色和字号。复制入口优先使用 `Button mode="text" size="small"`、`Icon type="arccopy"` 和 `Toast` 反馈，不得手写图标或无反馈复制。浏览态主表字段展示以只读行平铺为主，默认折叠只显示排序靠前的 `4` 个字段，主表卡片自身清掉 `Card` 默认 padding，内容区顶部保留 `4px / 0.08rem` 内部 padding、左右保留 `8px / 0.16rem`；字段较多时用“查看更多 / 收起更多”在原卡片内展开 / 收起剩余字段，不得用弹窗替代。
- `mobile-detail-edit` 编辑态 `Form/Form.Item` / `FormItemWrapper` 字段标题需遵守最多 `6` 字宽规则；标题较长时仅 label 文本自身折行，字段值 / 控件仍保持在右侧同一行区域。浏览态主表只读字段、列表卡片、子表行卡片、合计区和子表行只读详情浮层不适用该折行规则。
- `mobile-detail-edit` 浏览态若顶部 `NavBar` 透明叠加在业务色头图上，必须随页面滚动切换为白底深色状态：标题、返回图标和导航文字使用标题文本 token，背景使用卡片 / 页面背景 token，并通过约 `180ms` 动画过渡；滚动后不得继续透明覆盖内容导致文字不可读。
- `mobile-detail-edit` 浏览态的业务色头图必须作为灰色画布上的底层背景层实现，层级低于摘要卡、主信息卡、子表卡、附件卡等模块；源页面若呈现垂直渐变，则必须使用 `to bottom` 方向。销售合同详情基线渐变为 `linear-gradient(to bottom, var(--brand-300, #f57a85), rgba(238, 34, 51, 0))`。
- `mobile-detail-edit` 浏览态头部关键信息区卡片内部上下左右边距固定为 `8px / 0.16rem`；卡片背景必须使用 `linear-gradient(to bottom, var(--ynfm-color-bg-level2-global, hsla(0, 0%, 100%, .64)), var(--ynfm-color-bg-level3-global, #fff))`，边框必须使用 `0.03rem solid var(--ynfm-color-bg-level2-global, #fff)`。未定义的 `--ynfm-color-bg-level2-global` 只能通过 fallback 承接。
- `mobile-detail-edit` 浏览态所有信息模块之间的语义间距固定为 `8px / 0.16rem`，不得由头部容器额外 padding / min-height 造成不一致留白。
- `mobile-detail-edit` 浏览态适用“模块到屏幕 `8px` + 模块内 `8px`”规则，代码实现为外层 `0.16rem`、内部 `0.16rem`；编辑态详情仍使用“模块贴屏 + 字段内边距 `16px / 0.32rem`”规则。
- `mobile-detail-edit` 浏览态的纵向子表明细若源页面不是 Tabs，不强制改为 Tabs；明细 / 协议 / 执行明细等折叠分组必须使用 `Accordion / Accordion.Panel` 承接标准标题、箭头和展开动画，标题使用 `15px / 0.3rem`，明细卡片标题加粗，辅助字段默认不超过 `6` 个。不得用手写 `button + Icon` 模拟折叠分组头。
- `mobile-detail-edit` 浏览态子表 / 协议 / 执行明细分组内容不得直接复用主表两列只读字段行；每条子表记录按列表行卡片规则使用 `Card` 承接，记录卡片与物理屏幕保持 `8px / 0.16rem` 边距。若外层分组已经占据这个卡片通道，记录卡片不再叠加横向缩进；卡片内部 `8px / 0.16rem`，标题加粗。类型 / 状态标签仅在源页面或业务字段明确存在时生成，并右对齐。若源页面为流式明细，字段仍使用 `字段名: 值` 单行文本、同色 label/value；浏览态只读字段 value 为空时必须显示占位 `--`，不得留空。
- `mobile-detail-edit` 浏览态子表行若存在图片 / 商品图，图片只能作为左侧固定媒体位，且必须使用 TinperM `Image` 组件。无图片地址时优先使用 `Image` 内置缺省占位，不传自定义 `Icon`；只有业务明确提供占位图资源时，才可通过 `Image.placeholder` / `Image.fallback` 传入图片资源。不得用 `div + Icon` 手写图片框。右侧内容列承接标题、编码、标签和辅助字段；图片不得插入字段列表或侵入字段行布局。无图片行继续使用普通列表卡片结构。
- `mobile-detail-edit` 浏览态子表分组的合计 / 汇总字段必须独立为合计区，位于分组标题下、子表行卡片上方；不得作为普通子表行标题或字段混入 `Card`。合计区必须有独立醒目背景，优先使用页面语义 token 映射设计 token，销售合同基线可 fallback 到浅黄色 `#fef4d0`。合计区默认展示前两项，超过两项时使用标准 `Button mode="text"` + `Icon` 展开 / 收起全部合计字段。
- `mobile-detail-edit` 浏览态子表行默认支持查看详情：每条子表行卡片可点击 / 可键盘触发，使用标准 `Popup position="bottom"` 上推展示全量字段。浮层需显示关闭按钮，点击遮罩可关闭，内容高度使用 `minHeight: 50vh`、`maxHeight: 80vh` 自适应并允许内部滚动；不得用 `Dialog` 或手写 fixed 面板替代。浮层内容必须使用 `Form/Form.Item + Input readOnly` 承接只读字段清单，允许使用只读 Form 组件，但不套用编辑态必填、校验和录入标签折行规则；只读 Form 的 label/value 字号统一为 `14px / 0.28rem`，需小于编辑态录入表单；不得用 `div/span` 自绘详情字段行替代标准表单字段。
- 子表行详情浮层字段必须优先读取源页面行详情 / 编辑行浮层中的字段；源页面无独立行详情时，才使用当前分组可见的完整字段。不得只展示摘要卡片上露出的少数字段。销售合同浏览态基线的 `合同明细` 详情必须包含行详情里的行号、商品编码、自由项、商品名称、销售单位、销售数量、税率等字段。
- `mobile-detail-edit` 浏览态辅助信息区按公共规范“信息辅助(审批/业务助手)”处理；标准情况下仅浏览态详情页显示，编辑态详情不默认生成。若需求、原型、单据状态或业务数据中没有辅助信息内容，可不显示此模块。
  - 审批流程：长单据审批流默认以浮层形式显示在操作栏上方，受容器交互控制，单据滑到底后容器跟随展开；点击浮层可查看审批历史；底部 `ToolBar` 直接暴露审批流功能按钮。短单据审批流嵌入单据内容下方并随内容滚动，底部 `ToolBar` 仍直接暴露审批按钮。
  - 业务助手及容器扩展：内容区信息大于等于一屏时，辅助信息区外层必须使用标准 `FloatingPanel` 单实例吸底在 `ToolBar` 上方，外露高度固定 `46px`，只露出组件中间把手和 `Tabs` 选中红线，不露出页签内容。外露区背景加在 FloatingPanel 容器背景上，使用 `linear-gradient(to bottom, var(--ynfm-color-bg-group-selector-selected, #ffe8e8), var(--ynfm-color-bg-level2-global, #fff)) top / 100% 46px no-repeat` 叠加白底，顶部边线为 `0.02rem solid var(--ynfm-color-line-level2-global, #fff)`；FloatingPanel header、Tabs header 和 Tabs 自身保持透明，不得形成两层渐变。中间把手图标颜色按原页面色值还原，使用页面语义 token 映射 `--mui-color-weak`，fallback 为 `#bfbfbf`。点击中间把手可展开 / 收起，点击页签默认展开并聚焦到被点击页签。展开高度固定为视图高度 `80%`；需隐藏 TinperM 默认 `arcfloating-arrow` 把手，复刻原页面 `#shangtuijiantou` 图标；收起态使用 `icon-shangtuijiantou`，展开态在同一 SVG 上增加 `down-icon`，通过 CSS `transform: rotate(180deg)` 立即切换为向下箭头，不添加 transform 动画。展开态顶部投影按原页面 `business-shadow` 方式还原为面板上方固定渐变层。长内容滑到底部后，同一 `FloatingPanel` 根据最后一个业务卡片下方 `8px / 0.16rem` 的几何位置自动嵌入内容区并随内容滚动；嵌入态只隐藏顶部把手图标，不改变 header / Tabs / 内容定位，点击辅助区或页签不再触发展开，只作为内容模块正常滑动浏览。短内容直接以嵌入模块呈现。不能使用普通 fixed/sticky `div` 手写面板，不能用两个辅助区节点切换来模拟嵌入；页面应使用内部内容滚动容器，避免标准浮层锁定 `body` 后导致页面内容无法滚动。当需要展示多项辅助信息时，面板导航区必须使用标准 `Tabs / Tabs.Tab` 横向扩展并切换展示。移动端辅助区页签保留 `Tabs` 默认非均分布局（`stretch` 默认 `false`），不得为了铺满容器而显式设置 `stretch` 或手写均分 tab。默认辅助内容候选为 `业务助手 / 审批 / 协作`，其中业务助手用于显示单据综合分析、预警和关联详细信息；单据未进入审批环节前不显示 `审批` 页签，单据状态为审批中时默认聚焦 `审批` 页签；普通浏览或无审批态优先聚焦 `业务助手`，若仅有协作内容则聚焦 `协作`。
  - 辅助提示：重要提示信息（稽核、辅助审核结果、直接影响用户决策的信息）优先显示在关键信息区或关联字段位置；若详细信息属于某个辅助模块，点击提示后联动打开辅助面板并定位到对应页签 / 内容；若页面无默认辅助浮层或编辑态不承载辅助面板，则使用独立浮层展示详细辅助信息。
  - 辅助信息区不替代底部操作栏，底部按钮仍由 `ToolBar + Button` 承接；长单据浮层层级低于固定 `NavBar` 和底部 `ToolBar`，后续浮层仍遵循“后打开视图最高”原则。
- `mobile-detail-edit` 的“只看必填项”只控制主表字段，作为页面顶部独立控制区显示；该区域不使用白色卡片背景，不参与主表圆角模块，开关上下语义间距均为 `8px`，代码实现为 `0.16rem`。
- `mobile-detail-edit` 附件横向入口不强行套用 `ImageUploader` 默认方形上传格；可使用 `ImageUploader.children` 这一官方 API 承接“+ 添加附件”，但入口必须是 `ImageUploader` 子节点，并保留组件上传按钮类名，避免组件外手写上传区。
- `mobile-detail-edit` 附件入口若源页面为整行居中样式，必须在 `ImageUploader` 内覆盖为白底整行入口，不保留默认灰色上传按钮背景；图标语义约 `16px / 0.32rem`，文字语义 `15px / 0.3rem`，图文间距约 `5px / 0.1rem`。
- `mobile-detail-edit` 的明细 / 附件可按原型采用纵向分组，不强制 Tabs；只有多子表、多视图或原型明确使用页签时才生成 `Tabs`。
- `mobile-detail-edit` 编辑态表单的视觉节奏以 TinperM 表单行为基础：普通单行字段约 `0.88rem`，备注 / 多行字段使用 `TextArea` 并保留更高行高；“只看必填项”浅灰控制区约 `0.84rem`；“收起更多 / 展开更多”行约 `0.72rem`，不得把这些结构压缩成窄提示条。
- `mobile-detail-edit` 底层画布必须是浅灰背景；主表、子表、附件等大录入模块必须是同级纵向白色圆角模块，模块圆角语义值 `8px` / 实现 `0.16rem`，模块间距语义值 `8px` / 实现 `0.16rem`。列表页 / 浏览态详情适用“模块到屏幕 `8px` + 模块内 `8px`”规则；编辑态详情的大录入模块左右与物理屏幕无外间距，字段 / 标题左右内边距语义值 `16px` / 实现 `0.32rem`。不得用 `border-top`、伪分隔线或紧贴白底块替代模块结构。明细操作必须使用 `Button size="small"` 承接填充式按钮视觉，附件入口必须由 `ImageUploader` 承接，底部固定操作必须由 `ToolBar + Button` 承接。

## Forbidden Replacements

- 不允许手写搜索框代替 `SearchBar`。
- 不允许保留 `SearchBar` 默认扫码入口，或用手写按钮模拟聚焦取消。
- 不允许手写卡片列表代替 `List` / `Card`。
- 不允许手写表单代替 `Form` / `Form.Item`。
- 不允许手写开关代替 `Switch`，也不允许用普通文本模拟“只看必填项”状态。
- 不允许手写弹窗代替 `Dialog`。
- 不允许手写高级查询抽屉代替 `Popup`，也不允许只用静态外观展示查询项而不接入筛选逻辑。
- 不允许手写 SVG / 字体字符临时模拟 TinperM 已提供的图标；业务图标优先从 `Icon` 或 TinperM 图标库中取。
- 不允许手写 Tabs 代替 `Tabs` / `Tabs.Tab`；但不应在业务未出现页签时强行生成 Tabs。
- 不允许手写上传区代替 `ImageUploader`。
- 不允许手写按钮组或底部操作栏代替 `ToolBar`。
- 不允许在浏览态详情主表 / 摘要区用 `Form/Form.Item` 模拟普通只读字段；子表行点击后的全量详情浮层是例外，必须使用 `Form/Form.Item + Input readOnly` 承接只读字段。
- 不允许手写空态容器或文案卡代替 `Empty`；自定义空态图片只能作为 `Empty.image` 的资源入参。
- 标准列表空态不允许传 `Empty.image`，也不允许残留自绘 SVG 类名如 `tinperm-list-empty-image`。
- 批量操作模式的多选不允许用 `Radio`、实心圆或纯按钮模拟，优先使用 `Checkbox type="circle"`；默认列表模式不得无依据生成多选。
- 不允许编造 `@tinper/m` 不存在的 API。
- 不允许编造 TinperM-Pro API 或把 Pro 组件当作 `@tinper/m` 基础组件导入。
- 不允许使用桌面端组件替代移动端组件。
- 不允许未说明地硬编码颜色、字号、间距、圆角和阴影来绕过 design token；专属品牌色 / 渐变和 token fallback 必须集中声明并说明来源。
- 不允许选错 TinperM 组件 type / mode / color / fill / size 后再用 CSS 改成另一种组件形态。

## Confirmation Requirements

生成前确认清单必须列出：

- 页面单元。
- 模板类型。
- 模板命中证据。
- 组件类型。
- 对应 `@tinper/m` / TinperM-Pro 标准组件。
- 组件来源：Base / Pro。
- 组件 API 文档路径与 demo 依据。
- Design token 来源、页面语义 token、允许 fallback。
- 组件 type / mode / color / fill / size 变体选择依据。
- 样板依据。
- 待确认组件。
- 不生成原因或阻断项。

若存在待确认组件，必须先确认或补规范，再进入 Build。
