---
name: bip-interactive-page-builder
description: 基于内置 BIP-UI-Kit React/TinperNextPro 运行态、BIP Web 规范和组件 API，生成使用源码样式的可运行标准页面与独立 HTML。适用于需求结构化和 Markdown 线框已确认后的标准列表、左树右表、详情页、主子表、左树右卡、流式页面和作业工作台生成；当用户要求“符合 BIP 规范”“使用源码样式”“标准页面草案”时默认生成 BIP-UI-Kit React/TinperNextPro 运行态页面。
---

# BIP Interactive Page Builder

作业工作台生成/修复必须先读取 `../../references/job-workbench-template-contract.md`，按所选设计系统模板复用业务区并保留实际页面对照证据。该类型没有 MasterGo 绑定；公共外框通过不能替代业务区符合标准。

## 使用场景

本技能负责阶段 3：方案产出，以及页面产出后的阶段 4：交互设计说明。当用户明确要求“可交互界面”“React 页面”“HTML 预览”“代码骨架”或“可运行页面”，且阶段 1、阶段 2 均已确认时使用。页面类型和组件由本技能按 BIP-UI-Kit 真实运行态自动匹配，不再要求独立的 MasterGo 模板/组件确认；首次生成页面实例时，同时导出可单独发送的自包含 HTML 文件，并在阶段 4 生成交互设计说明。

AI Design 方案由阶段 3 和阶段 4 共同闭合三类核心产物：HTML 交互流程泳道图、可预览设计方案 HTML、交互规范/设计说明。交互设计说明不能被页面 HTML 或最终回复中的几句摘要替代；说明面向 HTML 方案阅读者，必须全部使用明确的中文名称，不展示内部编号、组件名、字段标识或设计策略追溯。业务流程图、页面/信息结构等业务理解材料按当前场景选择，不机械全量生成；验证问题/验证计划默认作为独立清单。

即使用户直接要求 HTML、页面简单或属于首次生成页面，也必须返回最早未确认阶段；确认 Markdown 线框后直接进入 HTML 方案产出，页面生成后继续完成交互设计说明，不再追加组件选型确认。

## 阶段 3：方案产出

### 前置要求

生成前必须具备：

- 当前会话中，阶段 1、阶段 2 均已获得用户明确确认；每个确认都必须针对对应阶段的当前版本。
- 结构化需求模型。
- 阶段 1 已生成、且通过 `scripts/validate-interaction-flow-html.mjs` 的 HTML 交互流程泳道图；它同时包含独立业务阶段条、责任泳道、正向/逆向/异常路径及稳定 `PH-*`/`LANE-*`/`P-*`/`A-*`/`S-*`/`F-*` ID。
- 已确认的结构草图。
- 已确认的 Markdown 页面线框；页面类型和组件在本阶段自动匹配并记录。
- 字段模型、表格列模型、操作模型、状态模型。
- 关键设计策略到页面/动作/状态及下游验证点的追溯表。

`ready_input 不等于用户确认`，只能说明机器输入可启动完整分阶段流程；`review_input 禁止进入本技能`，最多输出需求草案、HTML 交互流程泳道图和 Markdown 探索性线框，禁止生成设计方案 HTML、手写静态设计页或低保真结构草图 HTML。如果缺失任一输入或确认，停止生成并返回对应的最早未确认阶段。

### WorkBuddy 源码运行态门禁

当 `BIP_PLATFORM=workbuddy`，或检测到 `CODEBUDDY_PROJECT_DIR` / `CODEBUDDY_SESSION_ID` 时，按以下顺序生成，不能把独立 HTML 作为替代路径：

1. 由当前 Agent 从 Skill 根目录显式执行 `cd <skill-root> && BIP_PLATFORM=workbuddy bash scripts/bootstrap-runtime.sh`，将运行态固定到项目 `.bip-design/runtime`，并确认 `.bip-bootstrap-state.json` 已生成；不得依赖 `firstUseBootstrap` 或宿主自动 hook。然后执行 `node scripts/validate-workbuddy-source-runtime.mjs --runtime <项目>/.bip-design/runtime --require-bootstrap --require-deps`。
2. 在该 runtime 的 `src/` 编写 React 页面源码，使用 `StandardWorkbenchShell` 和真实的 `@tinper/next-ui`、`tne-tinpernextpro-fe` 组件；在同一 runtime 的 `src/main.tsx` 注册页面组件，在 `index.html` 的生成页面区域提供挂载点。
3. 源码完成后执行页面级校验：`node scripts/validate-workbuddy-source-runtime.mjs --runtime <runtime> --source <源码相对路径> --component <组件名> --page-id <页面标识> --mount-id <挂载点> --required-component <组件名> --require-deps`。`--required-component` 按实际使用的标准组件逐项填写。
4. 页面级校验通过后，才执行 `npm run typecheck`、`npm run build`、`node scripts/validate-build-output.mjs --page-id <页面标识>`，再用 `npm run export:page -- --out <项目>/.bip-design/outputs/<request>-design.html ...` 导出独立 HTML，并执行 `node scripts/validate-standalone-html.mjs`。
5. 任一源码、注册、依赖、构建或导出门禁失败，必须停止交付并标记为 `blocked`；禁止输出手写静态 HTML、复制旧版 HTML 或依赖另一个目录的 `node_modules` 符号链接。

## 阶段 4：交互设计说明

阶段 3 的 BIP React/运行态页面和独立 HTML 产出后，必须继续完成本阶段：

- 基于阶段 3 实际生成的 HTML 交互方案生成项目 `.bip-design/outputs/<request>-interaction-spec.md`；阶段 1 HTML 泳道图和阶段 2 Markdown 页面线框只作为理解上下文。
- 全部使用明确的中文名称，说明页面入口、区域与信息层级、核心操作、穿透/返回关系、状态变化、提示反馈、异常恢复和用户可观察结果。
- 不在正文中展示页面编号、动作编号、状态编号、反馈编号、组件名、字段标识或其他代码标识，不展示设计策略追溯表。
- 逐项对照页面实际行为；页面与说明不一致时，涉及结构/主交互则回退阶段 2，涉及实现行为则回退阶段 3。
- 交互设计说明遵循 `../../references/interaction-spec-contract.md`，完成后才能把 AI Design 方案标记为完整。

## API 查询规则

代码生成前必须读取 skill 内置 `../../Tinper-UI-Kit/references/` 中涉及组件文档：

- 高级组件：`SearchForm/readme.md`、`DataTable/readme.md`、`DataForm/readme.md`、`EditTable/readme.md`、`RefTable/readme.md`、`InputSelect/readme.md`。
- 基础组件：`wui-button/api.md`、`wui-table/api.md`、`wui-form/api.md`、`wui-input/api.md`、`wui-select/api.md`、`wui-modal/api.md`、`wui-popconfirm/api.md`、`wui-pagination/api.md` 等。

不确定的 API 不编造，写成 TODO 或“需组件库确认”。

## 生成规则

- 优先使用 `@tinper/next-ui` 和 `tne-tinpernextpro-fe`。
- 基础组件如 `Button`、`Icon`、`Modal`、`Tabs`、`Tag`、`Space`、`Radio` 必须从 `@tinper/next-ui` 获取；高级业务组件如 `SearchForm`、`DataTable`、`DataForm`、`EditTable` 才从 `tne-tinpernextpro-fe` 导入。不得从 Pro 包中导入其未导出的基础组件。
- 生成任何“设计方案界面”“生成页面实例”“React 页面”或“独立 HTML 预览”时，必须自动选择最接近的标准页面外壳；整体 shell 必须与 BIP-UI-Kit 页面示例严格一致，包括 SVG 顶部导航、SVG 左侧导航、内容区边距、区域顺序、查询区/工具栏/表格/分页/底部操作的位置关系；标准页面不得生成右侧快捷栏/右侧浮动按钮列。
- 生成业务页面实例时，顶部选中页签名称必须跟随用户需求指令或页面业务对象变化。React 页面必须使用 `StandardWorkbenchShell activeTabLabel="<业务页签名>"`，不得沿用模板默认“采购订单”；页签名优先取用户明确指定名称，其次取页面名称/单据名称/功能名称，并压缩为 4-6 个汉字以适配标准外壳。页签名替换只能作用于 SVG 外壳中原“采购订单”文字区域，不得新增整块覆盖层、遮挡关闭按钮或影响相邻页签。
- 顶部选中页签只允许通过 `StandardWorkbenchShell activeTabLabel` 和 `.bip-standard-shell-active-tab` 文字层替换原“采购订单”文本；文字字号、高度、行高和位置必须与右侧普通页签一致。页签文字层必须完整包含在 64px 顶部导航内，默认几何边界固定为 `top: 40px; height: 24px; bottom: 64px`，不得越过顶部导航底线或覆盖 `.bip-standard-body`、查询区及其他业务内容。禁止在页签上额外插入背景块、重复标题、全宽遮罩或自定义绝对定位块，也不得使用页面级绝对定位、裁切或遮罩掩盖页签溢出。
- 业务内容只能替换模板内容区内的字段、列、数据、状态和操作；不得新增独立设计说明头部、非模板标题区、外层展示卡片、自定义提示横幅或改变模板区域顺序。
- React/TinperNextPro 生成必须优先复用 `../../Tinper-UI-Kit/BIP-UI-Kit` 中的标准页面外壳和模板组件；独立 HTML 仅作同步交付副本，也必须复刻同一外壳结构，不允许使用与标准页面外壳不一致的自定义 shell。
- `../../Tinper-UI-Kit/BIP-UI-Kit/vite.config.ts` 必须保持 `build.rollupOptions.treeshake: false`，防止 WorkBuddy/CloudStudio 生产构建时把通过页面挂载点渲染的实例组件裁掉。
- `StandardWorkbenchShell` 的基础外壳定位来自 SVG 资源校准，不得修改 `.bip-standard-frame`、`.bip-standard-shell-top`、`.bip-standard-shell-left` 的全局尺寸、overflow 和负偏移；如需特殊页面高度或滚动，只能通过页面命名空间局部覆盖。
- 列表页、左树右表、工作台等表格工具栏右侧图标按钮区必须复用模板/源码组件样式：刷新在左、设置在右，按钮无边框，图标固定显示，SVG 尺寸、颜色、间距和对齐保持一致；React 生成页面实例必须从 `../../Tinper-UI-Kit/BIP-UI-Kit/src/assets/icon-button-group.svg` 所在的页面源码相对路径导入 `iconButtonGroup`，并在工具栏最右侧渲染 `<img src={iconButtonGroup} alt="图标按钮组合" width={112} height={28} />`；不得使用 Tinper `Button` + `Icon` 临时拼装刷新、设置、列表/卡片等图标按钮，不得输出空白按钮、hover 后才显示图标或用文本/占位框模拟图标。
- 页面骨架必须严格贴合自动匹配的标准页面示例；列表页、左树右表、详情主子表、流式详情等不得脱离标准结构自造页面。
- 标准组件必须按组件源码/API 的真实样式和交互渲染。查询区、表格、表单、分页、按钮、标签、折叠、页签等能用源码组件时必须使用源码组件运行态，不用手写 div 或 CSS 模拟。
- 用户提供界面图片、MasterGo 设计稿链接、页面链接或图层信息，或要求按设计稿还原/优化时，先建立“设计稿元素 → BIP 源码组件/页面模板”的对应关系；能匹配的元素必须使用对应源码组件，不能用手写样式替代源码组件。
- 只有在源码组件选型或标准组件组合与目标场景确实不匹配时，才允许对不匹配的局部补充手写样式。必须在代码注释中标记“源码组件不匹配”的原因，并在交付说明中写明补充范围；不得借此修改标准外壳、基础 token、组件本体状态或通用视觉参数。
- 查询区 `SearchForm submitter.render` 不得追加「更多」文字按钮或设置齿轮图标；需要扩展入口时只保留标准三点图标按钮。
- 只有 BIP-UI-Kit 标准组件或页面外壳与目标场景确实不匹配时，才允许补充业务专属结构；补充部分必须局部使用 BIP token、组件密度和标准节奏，并在代码注释或输出说明中标记“源码组件不匹配”的原因，不能替代已经匹配的标准组件。
- 详情主子表不得在主表区和子表页签之间插入自定义业务提示条、当前选择说明条或非模板信息横幅。
- 标准列表、左树右表、工作台类生成页面不得在 `SearchForm` 查询区和 `DataTable` 工具栏之间插入自定义 KPI/摘要卡片条；审批依据、比价摘要、供应商画像、风险说明等辅助信息应通过 DataTable 工具栏按钮、行操作、Modal/Tabs、Drawer 或标准详情区展示。
- 需求模型中的交互模型是必填输入。列表/工作台的主业务编号列（审批单号、单据号、订单号、项目号、日志号、来源单号等）默认实现点击穿透；历史价、审批轨迹、定标依据、规则解释、异常原因、供应商画像、进度查看等动作优先使用标准 Button/link 触发 Modal、Drawer、Tabs 或详情页，不得做成不可点击的摘要块。
- 生成前后都要核对 HTML 泳道图中的业务阶段、责任泳道、页面/动作/状态 ID 是否在实现中有对应承载；正向、逆向和异常/恢复路径不得只留在文档中而无法在预览中观察。`pending` 或 `out_of_scope` 内容不得被实现成已确认能力。
- 生成列表到详情穿透时，React 预览中使用 hash 路由或当前工程注册页面；独立 HTML 中使用同目录相对路径或同文件 hash。禁止写入用户本机绝对路径、`127.0.0.1` 或 `localhost` 作为交互跳转目标。
- 若交互模型指向详情页但目标详情页尚未存在，必须同步生成一个最小标准详情页外壳，或在交付说明中列为未完成交互，不能让链接样式字段没有动作。
- 所有可点击 Button、link、行操作和弹窗/抽屉触发器必须配置稳定 `fieldid`。
- 浏览态详情页顶部操作区不显示“保存”；编辑态保存类操作必须固定在底部操作区，不放在顶部工具栏。
- DataTable 已选行组件必须固定在表格底部选择/分页区域，不能出现在表格数据行下方的中间位置。
- 只有存在批量操作、选择后操作或明确多选业务时才配置 DataTable `rowSelection`；只读总览表、详情总览表和投标/物料总览等查看型表格不得显示左侧 checkbox，也不得显示“已选 x 行/清空”。
- 详情分组必须复用源码分组标题样式。若保留分组标题但隐藏字段，只输出标题行或源码空分组样式，不得保留空白白色内容块。
- 详情页标准分组需要展开折叠时，必须使用 `@tinper/next-ui` 的 `Collapse`/`Collapse.Panel` 和一级分组类型；除非需求明确要求手风琴，多个分组默认展开并独立开合。
- 折叠后必须隐藏该组全部字段或表格内容及其占位，只保留标准标题栏；表格分组的工具栏、表头、数据行、分页/汇总均属于组内内容。再次展开必须保留筛选、勾选、输入和内部页签状态，设置 `destroyInactivePanel={false}` 或组件等效能力。
- 标题文字与箭头都要支持切换，并配置稳定 `fieldid`、`aria-expanded`、`aria-controls` 及 Enter/Space。标题栏右侧筛选、按钮、菜单放入 Panel `extra`，阻止 click/keydown 冒泡，不得误触分组折叠。
- `Tabs` 页签区默认只执行页签切换，不自动套用分组折叠；仅在用户明确要求整个页签区可折叠时，才在 Tabs 外层使用标准 Collapse。
- 保留 mock 数据、请求函数、权限判断、字段模型和列模型的替换位置。
- 关键组件和操作配置 `fieldid`。
- 页面结构遵循 BIP-UI-Kit 标准外壳、`../../design.md` 和已确认 Markdown 线框；MasterGo 不再作为独立前置门禁。
- 不修改基础变量、token、颜色、字号、圆角、间距和阴影。
- 不新增无关业务组件；复杂页面先生成可运行页面，再考虑抽取复合组件。
- 所有平台的页面源码均写入当前项目 `.bip-design/runtime/src/`，只在项目副本的 `src/main.tsx` 和 `index.html` 注册独立页面构建入口。设计系统不保留“生成页面实例”入口，也不登记新生成的业务页面。
- 独立 HTML 是 React/TinperNextPro 运行态之外的同步交付副本。在阶段 3 首次为某个需求生成页面时，必须写入项目 `.bip-design/outputs/<request>-design.html`；用户 HTML 不得写入 runtime 的根目录、`public/`、`dist/` 或 `outputs/`，也不得作为最终源码样式交付或替代 React/TinperNextPro 运行态。
- 独立 HTML 必须是真正自包含的单文件：在 runtime 中执行 `npm run export:page -- --page-id <page-id> --out <项目>/.bip-design/outputs/<request>-design.html --title <页面标题>`，由脚本统一完成 BIP-UI-Kit 构建、dist 校验、单文件导出和 HTML 校验；不得手工拼接 HTML，不得跳转到 `dist/index.html`，不得依赖旁边的 `dist` 文件夹或预览服务，预览 URL 只读取启动脚本的实际结果。
- 独立 HTML 导出必须使用 `../../Tinper-UI-Kit/BIP-UI-Kit/scripts/export-standalone-html.mjs`。该脚本必须内联所有 Vite 构建资源，包括 CSS `url()`、字体、图片、语言包，以及 `new URL("xxx.svg", import.meta.url)` 生成的裸文件名资源。标准外壳 SVG、左侧导航 SVG、顶部导航 SVG 和 `icon-button-group.svg` 不允许以构建文件名或相对路径残留在单文件中。
- 单文件 HTML 生成后必须检查没有 `<script src>`、`<link rel="stylesheet">`、`127.0.0.1`、`localhost`、本机绝对路径、未内联的 `/assets`/`dist/assets` 资源或未内联的 `new URL("*.svg/png/...")` 构建资源引用。必须通过 `node scripts/validate-standalone-html.mjs --file <项目>/.bip-design/outputs/<request>-design.html --page-id <page-id>`，否则不得交付。
- 设计系统只展示通用组件与标准模板；不展示业务页面实例，不把新页面或用户 HTML 写回、登记或嵌入设计系统。独立 HTML 保存在项目 `.bip-design/outputs/`。
- 新页面只维护项目运行态中的构建注册和挂载点，不修改 Skill 自带的 `src/main.tsx`、共享导航或页面模板。
- 打包或分发 skill 时，生成页面实例属于运行时上下文，必须从包中清空；包内仅保留通用组件、标准模板和项目独立生成规则。
- 需要在线预览时，用 `BIP_UI_KIT_DIR='<项目>/.bip-design/runtime' BIP_PREVIEW_HASH='/#<page-id>' bash ../../scripts/auto-start-preview.sh` 启动项目独立预览，验证后返回实际 URL；不要求设计系统实例链接。
- 阶段 3 同步保留 HTML 交互流程泳道图并生成页面 HTML；阶段 4 另行输出交互规范/设计说明。交互规范至少包含页面结构、核心信息、关键操作、穿透/返回关系、提示反馈和待确认边界，全部使用明确中文名称。三类核心产物任一缺失时，交付状态必须是 `blocked` 或 `skipped`，不能标记为完整。

## 输出选择

- React/TinperNextPro：默认输出；适用于 BIP 标准页面草案、源码样式还原、组件真实 API 验证和后续开发。
- 独立 HTML：阶段 3 首次生成页面实例时同步输出；用于离线分享或发给别人，必须是所有资源内联的单文件，不依赖本机端口、assets 目录或 dist 目录。

## 验收清单

- 页面类型和模板匹配。
- 整体外壳是否与自动匹配的标准页面示例一致，未使用自定义 shell、说明头部或非标准外层容器。
- 页面结构、区域顺序、密度和对齐严格参考 BIP-UI-Kit 标准页面示例。
- 查询区、表格、表单、分页、弹窗、反馈均使用标准组件。
- 标准组件按源码/API 真实样式渲染，没有用自定义结构替代组件本体。
- 若模板或组件不满足业务场景，已先完成源码组件匹配，并仅对不匹配的局部补充手写样式，说明了不匹配原因、补充范围和影响，且未影响标准组件样式。
- 无自定义业务提示条破坏详情主子表模板结构。
- 浏览态无顶部保存按钮；编辑态保存按钮在底部固定操作区。
- 关键交互动作已从需求模型落地，主业务编号可点击穿透，历史价/审批轨迹/规则解释/供应商画像等动作有标准弹窗、抽屉或详情承载。
- 独立 HTML 中的交互跳转使用相对路径或 hash，不依赖本机绝对路径、本地端口或旁边 dist 目录。
- 仅有批量/选择业务的表格才出现 checkbox 和已选行区域；查看型总览表无 checkbox。
- 已选行组件如存在，位于表格底部吸底区域。
- 空字段分组没有保留大块空白内容区。
- 字段、列、操作、状态、权限完整。
- 文本/日期左对齐，数值/金额右对齐，序号/选择居中。
- 行操作最多外露 3 个，低频操作进入更多。
- 未修改基础变量或自造基础控件。
- 若交付单文件 HTML，文件可通过 `file://` 直接打开，且所有运行资源已内联。
- 若交付单文件 HTML，顶部选中页签必须显示当前业务页签名，不得保留模板默认“采购订单”。
- 若交付单文件 HTML，确认标准外壳 SVG、图标 SVG、字体和图片都已内联，不残留 `shell-top-nav-*.svg`、`shell-left-nav-*.svg`、`icon-button-group-*.svg` 等构建文件名引用。
- 最终回复包含项目源码位置、独立 HTML 文件路径与验证结果；项目在线预览按需附上。

## 内部确认执行入口

必须读取 `../../references/stage-confirmation-runtime.md`，实际执行 review → 等待真实用户回复 → confirm。不得一次性生成四阶段产物后才等待最终验收；源码生成前必须 assert-ready-for-production，导出器同样检查项目确认状态。
