---
name: prototype-builder-runtime
description: 原型构建师运行时：从自然语言直接构建 BIP 标准页面的离线交付包（html/js/css/image）。融合「设计智能（视觉方向）」与「BIP Tailwind 离线生成链路」，输出双击 index.html 即可离线打开的自包含包，收包方双击即可预览，样式、字体和脚本随包提供。PC 看板使用随包的 ECharts 与 Tinper 查询组件。触发词：原型构建师、原型搭建、BIP 页面、标准列表、详情页、编辑页、左树右表、工作台、订单、合同、供应商、费用报销、生成离线页面、交付包、做成 HTML 包、tailwind 页面。
---

# 原型构建师运行时

PC 先按根入口的[用途与交付](../../workflows/scenario-delivery.md)判断并声明实际用途，明确场景的续改不重复问，未知或冲突先澄清一次。演示／调研带工作台，代码用途无工作台且 HTML/CSS/JS/images 分离；默认 frame 不是用途证据。

PC 单据含表头和明细时，先按技能根目录的 [单据明细规划速查](../../workflows/document-line-items.md) 确认数据映射与能力边界；不得把未实现的业务规则标为已完成。

截图交给宿主图像工具、图片预览或 Markdown 前，使用技能根 `scripts/stage-image-preview.mjs` 和客户端实际显示的 `--workspace-root` 核验。自写 Playwright、额外视觉检查、正式 PNG 都遵守同一[图片展示路径](../../workflows/static-html.md#图片展示路径)：工作区外截图用显式 `--out` 暂存同字节副本，只用返回的 `viewImagePath` 或 `markdownImage`，不要把 /tmp 或安装缓存的原始路径传给查看工具，也不要用命令 cwd 推断宿主工作区。原采集回执保持不变；可读副本不代表图像已看过或原生验收通过。

PC 数据看板按[正式离线看板流程](../../references/dashboard-guide.md)生成、导出并用本地浏览器打开，跳过模板实验室服务首开。只有本次明确请求浏览模板或打开实验室时才通过服务启动，按根[实验室流程](../../workflows/template-lab-start.md)运行；普通生成不附带首开。实际需要服务时运行 `node assets/runtime/scripts/serve-template-lab.mjs --port 0`，服务就绪后立即在当前任务的右侧内置浏览器或网页预览中打开返回的 `templateLab` URL，并核实页面确实显示；仅输出地址或 HTTP 成功不算打开。保留实验室标签，交付页面另开标签；只有客户端确实没有右侧网页机制时，才按根流程验证并提供会话链接；工具尚未发现、打开调用失败或缺少截图能力均不能作为链接回退依据。旧 [template-lab/index.html](template-lab/index.html) 只跳转旧书签；[使用指南](template-lab/使用指南.md) 说明选模板、准备需求、可复制话术、两端正式生成命令与交付说明。实际生成仍按下述契约。

> **移动端支持五种页面模式**，包括移动工作台、标准列表、标准详情浏览态、标准详情编辑态和流式布局详情浏览态。移动工作台走[需求、草案、流程图与交付](../../workflows/mobile-workbench.md)。历史签核不能代替当前候选的实际验收。

> **路径口径（批次 8C 起）**：本文里的 `bip-tailwind/…` 与 `mobile-tailwind/…` 指各产品 Pack 自带的运行闭包，实际位置分别是
> `packs/bip-web/runtime/bip-tailwind/…` 与 `packs/bip-mobile/runtime/mobile-tailwind/…`；移动生产契约在
> `packs/bip-mobile/runtime/scripts/production-contract.mjs`。`scripts/…`、`references/…`、`layers/…`、`tests/…` 等开发资产仍在
> 本挂载目录 `assets/runtime/` 下。命令请照抄带 `packs/…` 的写法，别按本文旧简称去挂载目录找文件。
> PC新业务必须使用bip-tailwind/INSTANCE-CONTRACT.md的v2契约和多页实例；模板演示包不能当作新需求已完成。

> PC 重建使用独立暂存目录；已有交付的文件集合与哈希必须仍和 manifest 一致，才能替换。发现未登记副本、缺失文件或用户改动时，应保留目录并改用新的输出路径。根校验也会检查该清单，不能把混入的旧文件登记为当前产物。

> 原版 PC 标准列表/详情/编辑模板中的保存、方案等动作包含模拟反馈，详情也不按 sourceId 回填业务记录。迁移时按指定原包真实行为对照，不擅自追加持久化后宣称一致；通用业务实例的能力单独验收。详见 `bip-tailwind/SPEC.md` 的“原版标准模板的动作边界”。

把一句自然语言需求，直接收敛成一份 **BIP 标准的离线交付包**。交付物是纯静态文件（`html + css + js + image`），收包方**双击 `index.html` 即可打开**，不需要 Node、不需要 React、不需要 HTTP 服务、不需要互联网，也不携带任何运行时 schema。

本技能 = 四个子模块：

| 子模块 | 目录 | 职责 |
|---|---|---|
| 设计智能 | `design-intelligence/`（薄转发；引擎与知识表已随 `packages/design-research` 能力制品分发） | 自然语言 → 视觉方向建议（风格/配色/字体/UX 指南） |
| BIP Tailwind 链路（PC 端） | `bip-tailwind/` | 需求语义审查 → v2实例 → 原生标准模板 → 静态页面与离线交付 |
| 移动端生产线 | `mobile-tailwind/` | 需求语义审查 → 真实运行能力匹配 → 业务实例 → 静态页面与离线交付 |
| 创意资产 | `creative-studio/` | Logo / 图标 / CIP / 横幅 / 演示 / 品牌 / 设计令牌 / 多平台安装 |

另有按需启用的**流程图／架构图与页面导航适配**：入口见 `template-lab/diagram.html`，公共命令为技能根 `scripts/diagram.mjs`。`produce` 已接入 `businessFlowDiagram` 选择：构建前按 CLI、plan、同任务同修订记录解析 generate/skip；交互未选择阻断，非交互未选择记 `NOT_SPECIFIED`。页面生成后对指定 XML/metadata 执行本地 checkpoint，回执分别报告 `COMPLETED`、`NOT_COMPLETED`、`SKIPPED`、`NOT_SPECIFIED`，不把页面成功当作图成功，完整规则见技能根 `workflows/production.md`。外部交互绘图、同步与导出仍使用包外固定 Next AI Draw.io MCP 运行环境；已有 XML 的本地保存核验与已有导出的离线导航不因未安装编辑器而删除。导航是外层交付，原生页面目录保持独立。详情页审批流程和模板实验室完整预览继续保留，完整六阶段自动化尚未全验。

**PC 端与移动端并列，同一交付形态**：两条生产线都产出「0 远程依赖、0 重型依赖、双击即开」的静态包，
两端分别使用各自的令牌、组件、壳和模板。两端产物放入独立子目录，不能直接叠加到同一个 assets 目录；当前构建器分别交付，不自动合并跨端目录。

| 维度 | PC 端（bip-tailwind） | 移动端（mobile-tailwind） |
|---|---|---|
| 类名前缀 | `yd-*` / `bip-*` / `wb-*` | `mt-*` |
| 令牌 | `--yd-*`（tokens.json） | `--mui-*` / `--ynfm-*`（mobile-tokens.css，亮/暗双主题） |
| 壳 | `layouts/{content,detail,split,frame}.html` | `layouts/mobile-frame.html`（顶栏 + 内容区 + 底部 tabbar） |
| 页面模板 | `templates/<Key>/index.html` | `templates/mobile-list-card/index.html` + `templates/mobile-detail-edit/index.html`（支撑）+ `templates/mobile-detail-browse/index.html`（只读浏览）+ `templates/mobile-detail-flow-browse/index.html`（流式只读浏览） |
| 数据嵌入 | `<script type="application/json" id="delivery-data">` | 生成期静态 DOM 与惰性 template 初值 |
| 校验 | `verify.sh`（L1-L6） | `mobile-tailwind/scripts/verify-mobile.sh`（L1-L6） |
| 还原基线 | BIP 标准页（templates/manifest.json） | 原TinpermStandardListCard核心入口 + StandardDetailEdit支撑页；来源见template-catalog.json |


`bip-tailwind/` 的规范真源是 `bip-tailwind/SPEC.md`（「BIP Tailwind 离线交付契约」）。`design-intelligence/` 的检索脚本是 `design-intelligence/scripts/search.py`。

> **`creative-studio/` 与 BIP 链路解耦**：BIP 页面生成不经过该模块。
> 仅当需求是「Logo / 图标 / 企业形象 / 横幅 / 演示 / 品牌规范 / 设计令牌 / 装到其他 AI 平台」时才进入，
> 详见 `creative-studio/SKILL.md`。**字体边界三分**：`creative-studio/canvas/fonts/` 的 54 个 Canvas 文字字体（连同 29 份 OFL 许可）是**随 skill 分发的生成端素材**，供海报/视觉稿渲染，但**不得**进入生成的 BIP 页面交付物；这与 **BIP 合法内嵌图标字体**是三类不同对象——tinper-icons.woff2 base64 进每份交付的 `assets/css/tokens.css`、bip-icons 属交付包正常内容，不得被误删。既有业务链路规则不变。

---

## 一、总流程（自然语言 → 交付包）

新 PC 需求先确定用途，再使用[统一规划与经验复用流程](references/production-workflow.md)：运行公开 `scripts/requirement-plan.mjs prepare --requirement <原文> --usage-intent <用途声明.json> --terminal pc --memory <项目>` 拆解页面并检索项目记忆，Agent依据原文编写规划和语义审查，再运行 `scripts/produce.mjs --plan ... --project ... --out ...`。移动继续原公开 prepare 与生产契约，不使用 PC 工作台或新 export-code 出口。该入口物化并调用下述真实PC/移动构建器；组合布局也必须从已审查的原生工作区产生。已有v2实例的维护可继续使用原实例契约，不要求为了换入口重写已有业务。

对复杂布局，读取同一文档中的九类原语、插槽、配方及关系契约。左树右编辑、左表右详情、多表联动不得用业务专用页面替代通用组合能力。未实现的参数、未填槽位、循环关联和过期审查必须在发布前报告。

每次真实浏览器验收后，将当前任务ID、来源、问题和验证JSON通过 `scripts/memory.mjs record` 记录到**项目目录**，再生成wiki/graph/报告。资源校验不是浏览器证据。下次任务先检索并逐项评审有效项目规则；候选只有在不同任务重复验证、证据未变化且明确去业务化评审后才能晋升。记忆和附件不能覆盖用户当前要求，也不能自动授权额外操作。

新 PC 需求必须先走根入口的用途判断 → `scripts/requirement-plan.mjs prepare` → `scripts/produce.mjs`，由正式生产链落实 `bip-tailwind/INSTANCE-CONTRACT.md` 的 v2 审查与实例构建。当前正式页型为标准列表、标准浏览、标准编辑、流式详情、布局切换详情、左树右表、标准工作台；其他PC目录条目仅供参考演示。模板推荐脚本识别形态，不自动完成需求审查。

移动新业务首先执行 `mobile-tailwind/INSTANCE-CONTRACT.md` 的 v2 生产流程：agent 保存字段、动作、页面关系、约束及冲突处理依据，运行 `scripts/review-production.mjs` 绑定材料指纹，再交给构建器。`review-requirement.mjs` 只提供模式建议，不完成语义审查；`match-components.mjs --require-runtime` 区分样式命中与运行支持。实质冲突未解决、必需字段或动作未实现时，不发布为已完成需求。已有会话决定可以引用，无实质歧义时不重复确认。v1 入口用于兼容重放，不能自动升级成新业务完整验收结论。

```
自然语言需求
   │
   ├─[含视觉/风格诉求时]→ 阶段 A：search.py --design-system 生成视觉方向
   │
   ▼
阶段 B（核心五层生成）：
   1 治理   识别页面模式 kind + 布局 layout + 业务范围
   2 令牌   选定主题（默认 red，可选 blue），引用 bip-tailwind/tokens.json
   3 组件   按 component-map.json 选组件，用其 yd-*/bip-*/wb-* 类名
   4 布局   套 layouts/{content|detail|split|frame}.html 骨架
   5 页面   构建器读取已确认模板和数据，生成 index.html 与静态资产
   │
   ▼
输出交付包：delivery-<name>/  （html + assets/css + assets/js + assets/img）
```

**硬约束（贯穿全程）**：

- 交付包内**不得**出现 Node、npm、React、Vue、Tailwind CDN、远程字体、`fetch` 读相邻 JSON、`schema.json`/`model.json` 运行时依赖。
- 原生生成阶段的数据通过 `<script type="application/json" id="delivery-data">` 绑定页面；最终按用途走单文件或分离文件导出。分离代码目录允许正式出口产生的本地 data 资源，不以大 HTML 耦合代替资源分离，也不增加远程运行依赖。
- 原生模板使用本地图标 sprite 和合法图标字体；分离交付由正式出口处理 images／fonts 引用，不改成远程资源，也不因单文件模板采用内嵌而要求代码包继续内嵌。
- 组件样式、品牌色、字号、间距、圆角、阴影**一律来自 `bip-tailwind/tokens.json`**，页面内不硬编码品牌值。
- 交付包内的 vanilla JS（事件委托 + 行为模块）由 `bip-tailwind/src/js/` 复制到交付目录 `assets/js/`，其中 delegate 再附加本次 glyph 映射；开发侧不再保留另一份过期 JS 缓存。

---

## 二、阶段 A：视觉方向（可选）

仅当需求里出现「风格 / 配色 / 字体 / 质感」这类视觉诉求时走这一步。否则直接进阶段 B，用 BIP 标准令牌。

完整 handoff 流程见 `../../packs/bip-web/runtime/bip-tailwind/CREATIVE_HANDOFF.md`。

```bash
python3 "<skill_root>/design-intelligence/scripts/search.py" "<产品类型 行业 风格关键词>" --design-system -p "项目名"
```

- 输入 2–5 个关键词（如 `"供应商管理 B2B 企业 沉稳"`），输出 pattern / style / colors / typography / anti-patterns。
- 输出只作为「视觉方向参考」，最终落地仍以 BIP 令牌（红/蓝主题）为准；不把泛化配色硬编码进页面。
- 更细的查询用 `--domain <style|color|typography|ux|chart|gsap|...>`，或 `--stack <react|vue|...>`；详见 `design-intelligence/references/quick-reference.md`。

---

## 三、阶段 B：BIP 五层生成

> 详细规范与模式速查见 `bip-tailwind/ref/00-index.md`；页面级约束见 `20/21/22/23`；验收见 `30-validation.md`。

### 第 1 层 · 治理：识别模式

从需求里判断页面模式 `kind` 与布局 `layout`，再核对正式生产支持范围。下表含参考演示模式；kind命中不代表已支持该类新业务，不得绕过v2契约用演示模板代替。

| 需求特征 | kind | layout | 典型结构 |
|---|---|---|---|
| 查询区 + 工具栏 + 浏览表格 + 无左树 | `list` | `content` | 查询区/已选条件/工具栏/DataTable/分页 |
| 标题摘要 + 分组静态详情 + 浏览态操作 | `detail` | `detail` | 标题栏 + 分组表单 + 页签明细 + 审计 |
| 表单录入 + 保存提交 + 字段校验 | `edit` | `detail` | 标题栏 + 分组表单 + 页签编辑表 + 底部保存区 |
| 锚点导航 + 长页分段浏览 | `flow` | `content` | 顶部锚点 nav + 分段详情 |
| 同一对象标准/流式详情切换 | `switch` | `detail` | 布局切换按钮 + 两种形态 |
| 多表并列/主从对比 | `multi` | `content` | 关联方式 + 双表 pane |
| 左树决定右侧查询表格 | `tree-list` | `split` | 左树 + 右查询表格 |
| 左树决定右侧详情 | `tree-detail` | `split` | 左树 + 右详情 |
| 左侧结果列表 + 右侧标准详情 | `records` | `split` | 左单据列表 + 右详情 |
| 明确要求工作台/首页/框架壳 | `workbench` / `frame` | `frame` | 顶栏 + 窄轨 + 页签 + 内容区 |

- 完整模式清单见 `bip-tailwind/templates/manifest.json`（正式 v2 开放标准列表、标准浏览、标准编辑、流式详情、布局切换详情、左树右表、标准工作台及数据看板）。
- 单据清单的默认列与查询只映射真实表头；明确配置优先，空查询不显示伪可用栏，业务默认条件不继承模板演示状态。验收匹配、空结果、组合与重置，并确认搜索不改记录或导航。
- 每个模式的字段语义模板见 `bip-tailwind/templates/<Key>/model.json`（groups / queryFields / tables / tabs / schemes / routes / defaults）。
- 单页直接把页面名当一级菜单；两页及以上自动生成「业务功能」一级分组（仅宿主/目录层，业务页自身不生成产品级导航）。

### 第 2 层 · 令牌

- 令牌真源：`bip-tailwind/tokens.json`（`--yd-*` CSS 变量，源自 yondesign.css + ref/10 13px 表格字号覆盖）。
- 默认红色主色（`--yd-brand-500: #ee2233`）；可选蓝色主题（`?theme=blue` 或 `data-theme="blue"`，蓝值已在 tokens.json 的 `themes.blue`）。
- 页面 `<body>` 用 `data-theme="red|blue"` 声明主题；品牌色一律写 `bg-primary` / `text-primary` / `hover:bg-primary-hover` 等令牌类，**不写裸 hex**。
- 预编译的 `tokens.css` 已把变量 + 内嵌字体固化在 `bip-tailwind/assets/css/tokens.css`，生成时直接复制，不重新编译。

### 第 3 层 · 组件

- 组件清单：`bip-tailwind/component-map.json`（24 个组件，P0/P1/P2 优先级，含 source class → 目标类 → 契约）。
- 组件规格（DOM/动作边界/令牌约束）：`bip-tailwind/specs/<Component>.spec.md`。
- 类名分三套命名空间，**均已预编译进 `assets/css/tailwind.css`**：
  - `yd-*`：基础语义类（`yd-button` / `yd-primary` / `yd-input` / `yd-tag` / `yd-table` / `yd-toolbar` / `yd-tab` / `yd-panel` / `yd-title` / `yd-group-title`…）
  - `bip-*`：业务组件类（`bip-datatable` / `bip-query` / `bip-toolbar` / `bip-pagination` / `bip-tree-row` / `bip-detail-page` / `bip-records-page` / `bip-flow-page` / `bip-api-page` / `bip-group-page` / `bip-switch-page` / `bip-tree-page`…）
  - `wb-*`：工作台框架类（`wb-template` / `wb-rail` / `wb-nav` / `wb-workspace` / `wb-card` / `wb-tab`…）
- 列表和详情子表统一使用标准表格 CSS 与渲染器。列设置按钮须沿用标准 top 7px、right 18px、透明背景及 56×29px 表头遮罩；排序双箭头使用 CSS 三角样式。通用规则落在 `bip-tailwind/src/css/` 并刷新预编译 CSS，不要只在单个示例或业务的 `app.css` 中覆盖。
- 行为模块由 `data-ui` 驱动（`data-ui="tabs|datatable|searchform|dataform|edittable|modal|message|tree|workbench|dropdown|pagination"`），事件委托统一走 `assets/js/core/delegate.js`，重复 mount 不叠加监听。
- 组件源码（供 agent 参考 HTML 组装方式）：`bip-tailwind/src/components.mjs`（构建器函数）、`bip-tailwind/src/js/components/*.js`（行为）、`bip-tailwind/src/css/*.css`（样式源）。

### 第 4 层 · 布局

套 `bip-tailwind/layouts/` 里的骨架，slot 白名单：

| layout | 文件 | 结构 | 接收 slot |
|---|---|---|---|
| `content` | `content.html` | 单内容区 | `content` |
| `detail` | `detail.html` | 内容区 + 业务助手分栏 | `content` / `assistant` |
| `split` | `split.html` | 选择器 + 内容区 | `selector` / `content` / `assistant` |
| `frame` | `frame.html` | 工作台框架（顶栏 + 窄轨 + 页签 + 内容） | `selector` / `content` |

页面模板 `bip-tailwind/templates/<Key>/index.html` 只填 `header/content/footer` 三个 slot；布局只接收白名单 slot。

### 第 5 层 · 页面 + 打包

下列底层实例流程用于契约说明、已存在的 v2 实例维护与受控回归，不是新 PC 需求入口，不能替代根入口的用途判断、prepare 与 produce。维护时按`bip-tailwind/INSTANCE-CONTRACT.md`准备v2实例和agent审查草稿，经根`scripts/review-production.mjs`绑定需求，再用`bip-tailwind/scripts/build.mjs --instance /absolute/input/instance.json --out /absolute/output/project`构建。页面关系、字段、动作或需求变化后必须重新审查。下方`--template`命令用于旧模板演示和回归，不会自动将PRD转成字段。

PC 正式交付按源绑定的用途决定外壳：演示／调研保留单层 BIP 外壳；代码用途为 `frame: none`、`split-files`，使用正常生产和 `export-code`。以下标准首页与页签规则只用于工作台分支，不能移植到无壳代码包。简单业务应用复用模板实验室标准首页，左侧仅“常用”、默认动态展开；只初开主列表，其他业务页保留路由、按操作打开，不自动加入菜单或快捷应用。仅明确要求自定义首页／导航时才单独规划工作台页面；模板演示保持原展示方式。代码用途由已审 `usageIntent` 承担无壳选择，不伪造 standalone 原句；既有 standalone／受控组合维护仍核验其原来源，不据此默认新任务用途。`--frame none` 仅用于模板演示命令。在 skill 根目录执行：

```sh
node ../../packs/bip-web/runtime/bip-tailwind/scripts/build.mjs --template StandardListTinperTemplate --name orders --out /absolute/output/orders
bash ../../packs/bip-web/runtime/verify.sh /absolute/output/orders
```

移动端使用 `mobile-tailwind/examples/template-lab/instance.json` 作为构建期输入格式参考，先审查需求，再运行 `node mobile-tailwind/scripts/build.mjs --instance=/path/instance.json --out=/path/output`。页面和字段在生成期写入 HTML；搜索、编辑、保存等行为由 `core/records.js` 和 `record-actions.js` 承接。详见 `mobile-tailwind/SKILL.md`。

**交付包结构**（由构建器生成；下面的 HTML 用于理解契约）：

```
delivery-<name>/
├── index.html                # 按 entry 与 frame/shell 生成入口或宿主
├── <page-key>.html           # 各业务页面
├── catalog.html              # 离线页面目录（可选，多页时建议）
├── assets/
│   ├── css/tokens.css        # 复制：预编译令牌 + 内嵌字体
│   ├── css/tailwind.css      # 复制：预编译全量（538 组件类 + 常用工具类）
│   ├── css/app.css           # 复制：补丁（原生控件/拖拽/打印）
│   ├── js/core/delegate.js   # 复制：事件委托 + iconGlyphs
│   ├── js/components/*.js    # 复制：31 个行为模块
│   ├── js/app.js             # 复制：应用主逻辑
│   └── img/                  # 图片（如需求含配图/截图）
└── SPEC.md                   # 附交付契约说明（可选）
```

**单页 HTML 骨架参考**（实际出包由构建器完成）：

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>页面标题</title>
  <link rel="stylesheet" href="assets/css/tokens.css">
  <link rel="stylesheet" href="assets/css/tailwind.css">
  <link rel="stylesheet" href="assets/css/app.css">
</head>
<body data-template="<page-key>" data-theme="red">
  <!-- 内嵌 SVG sprite（复制 assets/img/icons.svg 的内容） -->
  <div data-startup class="p-4" role="status">正在加载页面…</div>
  <!-- 页面 body：套布局骨架 + 组件类 -->
  <script type="application/json" id="delivery-data">
    {"namespace":"delivery:<name>","theme":"red","model":{...},"mock":{"version":1,"datasets":{...}}}
  </script>
  <script defer src="assets/js/core/delegate.js"></script>
  <script defer src="assets/js/components/tabs.js"></script>
  <!-- ... 按命中的 data-ui 引入对应组件脚本 ... -->
  <script defer src="assets/js/app.js"></script>
</body>
</html>
```

**要点**：

- `<script type="application/json" id="delivery-data">` 里放 `{ namespace, theme, model, mock }`，其中 `model` 是页面模型（groups/queryFields/tables/tabs/schemes/routes/defaults），`mock` 是数据集（`{ version:1, datasets:{ <名>: { records:[], audit:[] } } }`）。每条 record 必须有唯一非空字符串 `id`；明细放 `details.<tabKey>[]`，每行也有独立 `id`。
- `data-ui` 驱动行为：`datatable`/`searchform`/`dataform`/`tabs`/`tree`/`workbench`/`modal` 等，事件委托由 `delegate.js` 统一注册。
- 插值默认转义，mock 数据**不能**执行 HTML/JS；`data-action/data-change/data-input/data-submit/data-keydown` 只映射到已注册动作。
- 从 `assets/js/components/` 里按需引入脚本：命中 `data-ui="datatable"` → 引 `datatable.js`，命中 `tabs` → 引 `tabs.js`，以此类推；`core/delegate.js` 与 `app.js` 必引。
- 图片/配图放 `assets/img/`，用相对路径引用，不得用远程 URL。

---

## 四、可运行参考

- 规范真源索引：`bip-tailwind/ref/00-index.md`
  - 全局规则：`10-global-ui-ue.md`
  - 列表页：`20-list-page.md`；详情/编辑：`21-detail-edit-page.md`
  - 工作台壳：`22-workbench-shell.md`（含历史壳结构参考；当前登记宿主以manifest为准，正式v2使用frame配置）；工作台首页：`23-workbench-home.md`
  - 左树右表：`24-left-tree-right-table.md`
  - 验证与验收：`30-validation.md`
  - 创意 handoff：`../../packs/bip-web/runtime/bip-tailwind/CREATIVE_HANDOFF.md`
  - 决策日志：`50-decision-log.md`
- 交付契约全文：`bip-tailwind/SPEC.md`（五层顺序、数据契约、行为契约、视觉基线、验收）。
- 交互矩阵：`bip-tailwind/INTERACTION_MATRIX.md`；异常口径：`bip-tailwind/EXCEPTIONS.md`。
- 创意稿 → handoff：`../../packs/bip-web/runtime/bip-tailwind/CREATIVE_HANDOFF.md`（7 字段桥接表 + search.py + 治理层自动匹配）。
- 需求路径解析：`bip-tailwind/scripts/resolve-requirement-doc.mjs`（input-default / user-relative-path / user-absolute-path）。
- 构建前置检查：`bip-tailwind/scripts/pre-build-checklist.mjs`。正式 `--instance` 检查需求绑定、页面字段动作、路由数据集和依赖；旧 `--template` 使用7项静态预检。均不代替浏览器业务验收，最终输出保护由构建器执行。
- 渲染规则参考实现：`bip-tailwind/scripts/render.mjs`（model → HTML 的映射逻辑）、`bip-tailwind/scripts/build.mjs`（打包结构）。这两个是构建期 Node 脚本，生成交付包时运行；接收方打开产物不需要 Node。
- 正式PC入口：`bip-tailwind/INSTANCE-CONTRACT.md`（需求审查 → v2多页实例 → 原生渲染 → 真实记录交互）。固定供应商场景已外置，不再作为主生产入口。
- 横向复用示例：`examples/purchase-order-minimal/` 与 `examples/expense-report-minimal/`（旧模板演示与回归，不自动将PRD转为业务配置）。
- 跨模板 Demo 库：`examples/template-demos/`（5 个独立 demo：standard-list / detail-view / detail-edit / tree-list / workbench，双击 index.html 离线打开）。
- 历史真实页目录：`examples/real-pages/`（业务页面清单未随包提供；批处理明确返回未完成，不能作为交付成功证据）。
  > v2.1-core 包说明：23 个交付包为生成产物、未随压缩包分发；当前包仅含 `examples/real-pages/` 占位脚本与 README（含 build-all.sh / verify.sh 占位）。
- 独立视觉方向子 Skill：`subskills/creative-brain/`（关键词 → 视觉方向，桥接 design-intelligence 子模块）。
  > 子 Skill 合并说明：以下子 Skill 的完整实现随包分发在 `<skill-root>/subskills/<id>/`；引用统一走包内相对结构，不依赖特定 AI 宿主的安装位置，父技能定位也不依赖本目录。
- UI/UX 治理子 Skill：`subskills/ui-ue-governance/`（全局规则、页面模式、治理检查清单、交付包治理扫描）。
- 故障排查子 Skill：`subskills/tinper-debug-process/`（白屏 / 样式丢失 / 交互失效 / 数据不渲染 的分步定位 + 交付包静态自检）。
- 结构分析子 Skill：`subskills/ui-structure-analyzer/`（页面描述 / HTML → 模式识别 + 结构树 + 建议模板 key）。
- 还原守卫子 Skill：`subskills/ui-restore-guard/`（结构级 + 像素级双层还原度校验）。
- 元数据指南子 Skill：`subskills/metaui-web-guide/`（实体/字段/视图三层建模、字段类型 → 控件映射、元数据校验）。
- 离线调研子 Skill：`subskills/design-research-operator/`（基于本地 1070 条数据集的离线证据检索；**本包不含任何远程下载执行**，实时抓取模式需按 [离线运行时准备](references/offline-runtime.md) 显式准备 Scrapling 运行时，未准备时该模式返回 `DISABLED`，本地检索不受影响）。
- 开发者工具视觉子 Skill：`subskills/creative-brain-vscode/`（IDE / CLI / 终端 / 控制台配色，深色浅色并行令牌）。
- 组件构建器参考：`bip-tailwind/src/components.mjs`（button/icon/table/tabs/search/tree/assistant/audit 等函数，直接展示了类名与 DOM 组合方式）。

## 四之二、三层能力边界（Master / Developer / User）

本 Skill 按三层组织，详见 **`CAPABILITY-LAYER.md`**（三层总纲）与 `layers/{master,developer,user}/`：

| 层 | 回答 | 入口 | 谁在改 |
|---|---|---|---|
| **Master** 治理 | 应该是什么样 | `layers/master/README.md` | 设计系统维护者 |
| **Developer** 构建 | 怎么造出来 | `layers/developer/README.md` | Skill 开发者 |
| **User** 使用 | 怎么拿去用 | `layers/user/README.md` | 只读 |

铁律：下层不得改上层；`bip-tailwind/SPEC.md` 是 Master 与 Developer 之间唯一的契约文件。每层 `manifest.json` 记录真实文件清单（生成时校验过 0 缺失）。

## 五、重新预编译静态资产（仅维护时）

`assets/css/tokens.css` + `tailwind.css` 已固化，正常生成**不需要**这一步。当修改令牌、样式，或模板、布局、渲染器、运行脚本等缓存指纹覆盖的内容后，需要重新编译并更新来源记录；仅修改说明文档不要求重编译：

```bash
# 构建期使用 Tailwind CSS 3.4.17；完整编译后更新缓存及来源哈希
node ../../packs/bip-web/runtime/bip-tailwind/scripts/build.mjs --template all --refresh-css-cache true --name css-refresh --out /absolute/output/css-refresh
```

---

## 六、交付前自查

- [ ] 正式新业务已完成两端各自v2契约要求的agent审查，并由 `scripts/review-production.mjs` 绑定本次需求、实例和动作。
- [ ] PC正式实例通过 `bip-tailwind/scripts/pre-build-checklist.mjs --instance`；路径解析工具仅定位材料，不能证明需求已进入页面。
- [ ] 交付包内无 `node_modules`、无 `package.json`、无 CDN/远程字体或外部请求。PC 看板可使用随包校验的 ECharts、Tinper 及其固定浏览器依赖；普通模板继续使用原生 JS。
- [ ] 每个页面 `<body>` 带 `data-template` 与 `data-theme`，内嵌了 icons sprite 与 `delivery-data` JSON。
- [ ] 品牌色/字号/间距/圆角/阴影全部来自令牌类，无裸 hex。
- [ ] 命中的 `data-ui` 组件脚本已在 HTML 里按需引入。
- [ ] 双击 `index.html` 可离线打开，页面正常渲染、无白屏、无控制台报错。

## 原实验室核心模板范围（2026-09-15 用户确认）

移动端仅以原实验室的 `TinpermStandardListCard`（mobile-list-card）为核心模板，`StandardDetailEdit`（mobile-detail-edit）为必要支撑页；通用字段、明细、查询和记录关联能力保留。mobile-workbench不是该实验室独立核心模板，已外置。入库、请购、合同、订单、入职等具体还原场景和专用代码仅保存在工作区外部验证实验室，不得自动加入主 skill、默认构建或发布包。不得把这些外置场景的截图计为主生产线能力覆盖；不以移动证据签核PC或整体90%能力。
