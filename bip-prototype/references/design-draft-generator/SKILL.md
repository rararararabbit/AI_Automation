---
name: yonbip-ue-design-draft-generator
description: Use when a PRD, design goal, field list, screenshot description, or natural-language request needs an AI Design plan or BIP Web/TinperNext design deliverable with traceable interaction flows, page structure, and a runnable preview.
---

## Claude Code 入口

在 Claude Code 中运行时，先读取 `adapters/claude-code.md`，再按本文的专业流程执行。


# 生成BIP标准界面

## Codex / WorkBuddy 平台适配

- WorkBuddy 是本 Skill 的首要运行平台；平台优先读取 `BIP_PLATFORM`，未设置时由 `CODEBUDDY_PROJECT_DIR` 或 `CODEBUDDY_SESSION_ID` 识别为 WorkBuddy，`CODEX_HOME` 识别为 Codex。Claude Code 显式设置 `BIP_PLATFORM=claude-code`；按宿主读取 `adapters/codex.md`、`adapters/workbuddy.md` 或 `adapters/claude-code.md`。
- WorkBuddy 使用当前项目作为工作区，不把生成产物写回安装目录：通过 `scripts/resolve-workspace.mjs` 解析项目根目录，并将 runtime、outputs、reports、workflow-state 写入项目的 `.bip-design/`。
- WorkBuddy 安装默认自动执行 runtime 依赖安装：优先读取 `BIP_NPM_REGISTRY`、`ynpm` registry 和 WorkBuddy npm 配置，均不可用时使用已批准的用友内部 registry；不会静默使用公共源安装用友私有包。可设置 `BIP_AUTO_INSTALL_DEPS=0` 暂时跳过自动依赖安装。
- WorkBuddy 默认采用 `lean`：首次安装自动获取 `@tinper/next-ui@15.13.0` 和 `tne-tinpernextpro-fe@15.13.15`，并对公开 `@esbuild` 二进制使用项目级官方源；不得跨目录复用 `node_modules` 符号链接。Codex 继续使用原有 npm 配置；页面生成同样使用项目 `.bip-design/runtime/`。安装更新使用 `bash scripts/install-workbuddy.sh --source <package-or-source>`，先验证后原子替换。
- 依赖源、`ynpm` 参数、公开原生二进制作用域覆盖、批量删除守卫恢复、安装前后验证和凭据边界必须遵循 `references/bip-npm-registry-config.md`；该参考不包含任何真实凭据。WorkBuddy 使用 `ynpm` 时不得传入 `--audit`、`--fund` 等 npm 专属参数，私有包解析失败时必须停止并报告源配置原因。
- Codex 专属 `agents/openai.yaml` 只在 Codex 门禁中校验；WorkBuddy 仍必须通过 Skill 结构、分步工作流、Shell、runtime manifest 和专项模板校验。

### WorkBuddy 稳定性硬门禁

WorkBuddy 生成标准页面必须遵循“项目运行态 → React 源码 → 页面注册 → 构建 → 独立导出”的单一链路。独立 HTML 只能是源码运行态的导出副本，不能反向替代源码页面。

1. 每次进入阶段 3 前都要由当前 Agent 从 Skill 根目录显式执行 `cd <skill-root> && BIP_PLATFORM=workbuddy bash scripts/bootstrap-runtime.sh`。不得依赖 `firstUseBootstrap`、安装器 hook 或宿主自动调用；未看到命令成功结果和 `.bip-bootstrap-state.json` 时不得开始页面源码生成。随后用 `node scripts/validate-workbuddy-source-runtime.mjs --runtime <项目>/.bip-design/runtime --require-bootstrap --require-deps` 检查运行态和本地依赖。
2. 只在项目 `.bip-design/runtime/src/` 编写页面源码，必须使用 `StandardWorkbenchShell`、`@tinper/next-ui` 或 `tne-tinpernextpro-fe` 的真实组件；同时修改 `src/main.tsx` 注册组件和 `index.html` 挂载点。
3. 页面源码完成后，必须执行页面级校验：`validate-workbuddy-source-runtime.mjs` 需要传入 `--source`、`--component`、`--page-id`、`--mount-id`，并按页面实际使用的组件传入 `--required-component`。它会阻断缺少源码组件证据、未注册页面、挂载点缺失、手写表格替代、符号链接依赖和本机路径等问题。
4. 页面级校验通过后，依次执行 `npm run typecheck`、`npm run build`、`node scripts/validate-build-output.mjs --page-id <页面标识>`，再把自包含 HTML 导出到项目 `.bip-design/outputs/`，执行 `node scripts/validate-standalone-html.mjs`。用户 HTML 不得写入 `.bip-design/runtime/`、其 `public/`、`dist/` 或 `outputs/` 子目录。
5. 运行态源码、页面注册、构建、导出或单文件校验任一失败时，交付状态必须为 `blocked`，不得输出“仅供预览”的静态 HTML 冒充标准页面。

### 固定外框完整性

- 整页业务内容必须放在从 `ListTemplatePages` 导入的 `<StandardWorkbenchShell activeTabLabel="业务页签名">…</StandardWorkbenchShell>` 内；只 import 外框、在注释中提到外框或仅输出业务内容区均不合格。不得创建同名简化组件替代标准外框。
- 运行态复用前检查顶部与左侧 SVG，并比对当前 Skill 的外框组件、标准样式与 SVG 内容，不能仅凭 manifest 版本相同跳过检查。缺失或内容不一致时停止生成；先备份和检查差异，再恢复缺失资源或合并外框更新，保留用户业务源码。不要强制重建项目 runtime 或用无外框页面降级。
- 左侧导航修复必须同时检查 Skill 源码、实际加载的安装副本、项目运行态与最终导出文件；源码已有修复而安装副本未同步时，应明确报告，不能把源码状态当作运行副本状态。源码变更经验证后按宿主发布流程安装，不直接编辑全局运行副本。
- 无论宿主类型，复用旧项目或修复外框后都要执行 `validate-workbuddy-source-runtime.mjs --runtime <项目>/.bip-design/runtime`。该预检必须阻止旧的固定高度导航和上下留白；浏览器复核执行 runtime `scripts/standard-shell-geometry.mjs` 的尺寸矩阵，覆盖 768–1920px 宽度、600–1080px 高度及 1470/1471px 顶部导航断点，记录导航顶边与顶部栏底边、导航底边与外框底边的差值（均不超过 1px），并检查深色背景覆盖与图标未拉伸。外框宽度须等于所在容器，整页高度须跟随可视区；禁止最小高度把页底推离短窗口，内容区须占满导航之外的剩余空间，宽表在业务内容区内部滚动。仅检查容器存在、默认高度或构建成功不足以通过。
- 外框使用原始 SVG 内联数据，不改变原图、尺寸或裁切规则；业务样式不得隐藏 `.bip-standard-*` 外框区域。
- 源码检查只证明结构，不证明可见。交付前分别对实际页面预览 URL 和导出 HTML 的 `file://` URL 执行 runtime 内 `node scripts/validate-template-browser.mjs --base-url <URL> --page-id <页面标识> --shell-only --out <项目>/.bip-design/reports/<页面标识>-<preview或html>-shell.json --qa <项目>/.bip-design/reports/<页面标识>-<preview或html>-shell.md`。
- 验证必须针对当前页面，不能用模板首页代替；必须看到顶部、左侧导航、选中页签与业务内容区，且 SVG 图片加载成功。若无法运行脚本，可用宿主浏览器检查同一页面并保留截图与 DOM 尺寸/图片加载证据；完全没有浏览器证据时，外框视觉验证只能标记 `skipped`，不得声称交付已完整通过。外框缺失则 `blocked`，修复后重新导出。

## 安装后预览启动

- 技能首次被触发且即将进入页面生成时，当前 Agent 必须显式执行 `bash scripts/bootstrap-runtime.sh` 初始化预览工程依赖；已存在且版本匹配时脚本自动跳过重复安装。`package_manifest.json` 的 `firstUseBootstrap` 只保留为兼容元数据，不视为已经执行。仅在需要 macOS 登录后自启动预览服务时，再执行 `bash install.sh`。
- 默认优先使用本 skill 内置真实 BIP-UI-Kit 预览工程：`./Tinper-UI-Kit/BIP-UI-Kit`。如果需要临时切换外部工程，使用 `BIP_UI_KIT_DIR=/path/to/BIP-UI-Kit` 指定。
- 默认预览地址为 `http://localhost:5173/?preview=design#template-tree-list`；如端口已启动，脚本直接返回该地址，不重复启动；如端口被占用，会顺延尝试 `5174` 到 `5183`。
- 如需要指定起始端口，设置 `BIP_PREVIEW_PORT` 后再执行脚本。
- 如安装器支持 post-install hook，将 hook 配置为执行：

```bash
cd <yonbip-ue-design-draft-generator skill root> && bash install.sh
```

- macOS 下 `install.sh` 会注册用户级 LaunchAgent，登录后自动保持 `5173` 预览服务可访问；不支持 LaunchAgent 的环境会退回到 `scripts/auto-start-preview.sh` 单次启动。
- 为避免 macOS 后台服务无法访问 Desktop/Documents 目录，安装脚本会把静态预览产物部署到由 `BIP_PREVIEW_HOME` 指定的用户级目录，LaunchAgent 从该目录启动服务。
- 若只需临时启动预览，可执行 `bash scripts/auto-start-preview.sh`。
- `scripts/bootstrap-runtime.sh` 是首次使用的 runtime 门禁：WorkBuddy 将 runtime 初始化到项目 `.bip-design/runtime`，Codex 同样初始化项目 `.bip-design/runtime`；依赖缺失时自动读取 `BIP_NPM_REGISTRY` 或 npm 当前 registry，失败则停止页面生成并返回配置原因。
- 本 skill 已拆分为两层能力：
  - `design-generator skill core`：需求解析、模板路由、组件映射、生成规则、打包/迁移脚本；不得打包 macOS `._*` / `.DS_Store` / `__MACOSX` 元数据，不携带根目录资产和 Tinper demos 示例。
  - `BIP-UI-Kit runtime`：`Tinper-UI-Kit/BIP-UI-Kit` 中的 React/TinperNextPro 标准运行态、页面模板源码、标准样式、SVG 外壳、构建和独立 HTML 导出脚本；同时在 `docs/root-assets/` 携带根目录设计资产，在 `docs/tinper-reference-demos/` 携带 Tinper component demos，作为非标准页面和复杂组件组合的可选参考。
- BIP-UI-Kit runtime 必须带有 `bip-runtime.manifest.json`，并通过 `node scripts/validate-bip-runtime.mjs` 校验。安装、预览、打包和迁移前都必须先确认 runtime 版本与关键文件完整。
- 发送给其他人电脑前，必须使用 `bash scripts/package-transfer-skill.sh` 生成可迁移包。打包模式由 `BIP_SKILL_PACKAGE_MODE` 控制：
  - `core`：只打包 skill core，不包含 `Tinper-UI-Kit/BIP-UI-Kit` 源码运行态；目标电脑必须另行安装兼容 runtime，并通过 `BIP_UI_KIT_DIR` 指定。
  - `lean`：打包 skill core + BIP-UI-Kit runtime 源码，不包含 `node_modules`、`dist`、`artifacts` 和历史输出；这是当前推荐的稳定迁移模式。
  - `offline`：打包 skill core + runtime + 可用依赖和构建产物；仅用于目标电脑无法访问包含 `@tinper/next-ui` 和 `tne-tinpernextpro-fe` 的 registry 的场景。
- 单独分发运行态时，执行 `bash scripts/package-bip-runtime.sh` 生成 `bip-ui-kit-runtime-*.tar.gz`；runtime 包应包含 `docs/root-assets/` 与 `docs/tinper-reference-demos/`，目标电脑解压后使用 `BIP_UI_KIT_DIR=<path-to-BIP-UI-Kit> bash install.sh` 绑定到 skill core。
- 如果 core 与 runtime 分开交付，使用 core 包内的 `scripts/install-with-runtime.sh --core <core.tar.gz> --runtime <runtime.tar.gz>`；安装器会先匹配 `package_manifest.json` 与 `bip-runtime.manifest.json` 版本，再执行校验、依赖安装和原子替换，不要分别安装两次。
- 每个迁移包必须通过 `bash scripts/validate-transfer-package.sh <package.tar.gz> [core|lean|offline]` 校验，确认 runtime 版本、关键布局规则、标准外壳资源、包体内容和本机路径均符合迁移要求。
- 每次源码交付前必须运行 `node scripts/validate-all.mjs` 生成 `reports/validation-report.json`；迁移包校验必须在解包目录运行 `node scripts/validate-all.mjs --profile package`，其中无依赖源码包的 typecheck/build 明确记为 `skipped`，其余源码、Skill、Shell、Runtime manifest 和专项模板门禁必须通过。
- 迁移包不得包含当前用户历史生成的业务页面实例。打包脚本必须在 staging 目录中自动删除个人实例源码、实例路由、实例 HTML、`outputs/` 产物和旧 dist，再基于清理后的通用设计系统重新构建；包内只保留通用组件、标准模板和项目独立生成链路。
- 如果目标电脑不允许携带 `node_modules`，必须在目标电脑配置 `BIP_NPM_REGISTRY` 指向包含 `@tinper/next-ui` 和 `tne-tinpernextpro-fe` 的公司内网 registry 后再执行 `bash install.sh`。
- WorkBuddy、CloudStudio 或其他环境中生成页面时，必须用 `Tinper-UI-Kit/BIP-UI-Kit` 的同一套构建产物生成预览和独立 HTML；禁止手动拼接多个 HTML 文档或复制旧 dist。优先执行 `npm run export:page -- --page-id <page-id> --out <项目根>/.bip-design/outputs/<request>-design.html --title <页面标题>`，该命令会自动构建、校验 dist、导出单文件 HTML 并校验单文件。独立 HTML 导出必须使用 `scripts/export-standalone-html.mjs`，不得手动改写导出逻辑，也不得由导出器猜测预览 URL。

本 skill 的标准页面生成与预览只使用内置 `Tinper-UI-Kit/BIP-UI-Kit` 运行态工程；若该工程不可用，必须先修复或重新同步 BIP-UI-Kit，不允许回退到旧版静态预览链路。

## 使用场景

当用户要求生成、评审或改写 BIP Web/TinperNext/YonDesign 标准界面时使用本技能，尤其是：

- 从需求文档、PRD、字段清单或自然语言生成标准界面方案。
- 从页面目标推导标准列表、左树右表、表单编辑、表单浏览、主子表、左树右卡、流式布局、作业工作台或工作台框架。
- 选择 `SearchForm`、`DataTable`、`DataForm`、`EditTable`、`RefTable`、`InputSelect` 等 BIP/TinperNextPro 组件。
- 生成可交付给产品、设计、开发的页面结构、字段模型、表格列模型、操作模型、状态模型、BIP-UI-Kit React 运行态页面和可单独发送的独立 HTML 文件。

## AI Design 交付定位

当任务属于“AI Design/设计方案/交互方案”时，除 BIP 页面实现规则外，必须读取 `references/ai-design-delivery-contract.md`，并把它作为方案交付契约：先分别建立业务阶段模型和责任泳道模型，生成可直接打开的 HTML 交互流程泳道图，再补页面结构与交互思路，完成 BIP 页面产出后补交互设计说明。四阶段最终形成“HTML 交互流程泳道图 + 可预览设计方案 HTML + 交互规范/设计说明”三类核心产物。业务流程图、页面/信息结构等业务理解材料按场景选择，不为每个项目强制全量生成。

HTML 交互流程泳道图的结构和视觉基线读取 `references/interaction-flow-html-contract.md`；可复用的中性 SVG/HTML 骨架参考 `assets/interaction-flow-swimlane-template.html`。用户提供的泳道图样例只作为视觉与结构参考，不把样例中的业务内容、角色或结论写入通用 Skill。

关键设计策略和流程节点仍通过稳定标识在内部追溯到具体承载和下游验证点；但面向用户的交互设计说明只使用明确中文名称，不展示这些标识或设计策略追溯表。“验证问题/验证计划”默认作为独立验证清单，不作为设计正文的固定展示模块。

## 分步技能

所有设计方案、React 页面、可运行页面和 HTML 输出任务都必须按“需求确认 → 结构草图 → 方案产出 → 交互设计说明”顺序推进，不得按复杂度省略阶段：

1. `skills/bip-requirement-analyst/SKILL.md`：执行阶段 1，把需求文档或自然语言结构化为页面需求模型并等待用户确认。
2. `skills/bip-template-router/SKILL.md`：作为可选兼容资源；默认只支持阶段 2 的 Markdown 线框，不再作为独立模板/组件确认门禁。
3. `skills/bip-interactive-page-builder/SKILL.md`：仅在阶段 1、阶段 2 均已确认后执行阶段 3，自动按 BIP-UI-Kit 运行态能力生成可交互页面并按规则导出独立 HTML；页面产出后执行阶段 4，生成交互设计说明。

简单任务、直接要求 HTML、首次生成页面均不得跳过前两个阶段；确认 Markdown 线框后直接进入 HTML 方案产出，页面产出后必须补交互设计说明，不再要求单独确认 MasterGo 模板与组件方案。

## 作业工作台模板来源

生成或修复作业工作台时，必须读取 `references/job-workbench-template-contract.md`。该类型无 MasterGo 绑定，以设计系统三种标准模板为准；优先级与 MasterGo 冲突时本条生效。必须复用模板业务区，不能仅套 `StandardWorkbenchShell` 后自行设计指标卡。

## 规范来源优先级

0. 生成、修复或预览标准页面时，优先使用 BIP-UI-Kit 真实运行态：
   - 默认目录：`./Tinper-UI-Kit/BIP-UI-Kit`
   - 可配置目录：`BIP_UI_KIT_DIR`
   - 默认入口：`/?preview=design#template-tree-list`
   - 标准外壳：`src/ListTemplatePages.tsx` 中的 `StandardWorkbenchShell`
   - 标准样式：`src/standard-runtime.css`
   - 组件样式：`@tinper/next-ui/dist/tinper-next.css`、`tne-tinpernextpro-fe/dist/styles.css`
1. 优先通过 MasterGo MCP 读取《BIP Web 端组件库》相关图层：
   `https://mastergo.com/goto/T6R7mkYF?page_id=21:92403&file=159656496038233`
2. 生成界面时必须优先匹配“页面模板”中的同类示例，保持区域顺序、密度、对齐、工具栏、表格、分页、底部操作等结构一致。
3. 标准组件必须按组件源码/API 的真实样式和 DOM 语义渲染；能用 `@tinper/next-ui`、`tne-tinpernextpro-fe` 或本地组件源码运行态时，不用手写 div 模拟。
4. 源码组件匹配是手写样式的前置条件：只有确认 BIP 源码组件或标准组件组合与业务场景、用户提供的界面图片、MasterGo 设计稿还原目标或优化目标不匹配时，才允许对不匹配的局部补充手写样式。组件匹配时必须直接使用源码组件，不得用手写样式重做、覆盖或替换组件本体。
5. 用户提供界面图片、MasterGo 设计稿链接、页面链接或图层信息时，先逐项建立“设计稿元素 → BIP 源码组件/页面模板”对应关系；能匹配的按钮、表单、表格、标签、弹窗、页签、导航和反馈必须使用对应源码组件。只有明确标记为“源码组件不匹配”的元素才可局部手写，并在代码注释和交付说明中写明不匹配原因、样式范围及未影响的标准组件。
6. 手写样式仅用于不匹配区域的局部补充，不得修改 BIP 基础变量、token、标准外壳、组件基础状态、通用间距、圆角、颜色、字体或交互语义；如果补充会影响标准组件，必须回退重新选择组件或标记为 `blocked`。
7. 若实时 MasterGo 不可读，优先读取本地沉淀规范：
   - `design.md`
   - `references/mastergo-source.md`
   - `references/bip-web-guidelines.md`
   - `references/page-patterns.md`
   - `references/component-mapping.md`
6. 需要生成代码或确认组件 API 时，读取：
   - `./Tinper-UI-Kit/references/` 或当前环境可解析的 Tinper references 目录
   - 重点组件：`SearchForm`、`DataTable`、`DataForm`、`EditTable`、`RefTable`、`InputSelect`、基础 `wui-*` API。

如果 MasterGo 与本地 references 冲突，以 MasterGo 中最新读取结果为准，并在输出中说明采用了 MasterGo 覆盖规则。若 MasterGo MCP 审批超时或不可读，必须说明：“未读取到实时 MasterGo DSL，已按本地缓存规范生成，建议人工对照 MasterGo 校准”。

## 禁止事项

- 不要生成脱离 BIP-UI-Kit 源码构建链路的设计方案 HTML；最终独立 HTML 必须由已校验的 React/TinperNextPro 构建产物导出。
- 不要自行设计或增加无关业务组件。
- 不要擅自修改基础变量、设计 token、颜色、字号、圆角、间距、阴影等数值。
- 不要绕开 BIP/TinperNext/TinperNextPro 组件自行重造按钮、输入框、表格、表单、分页、弹窗、反馈、导航等基础能力。
- 不要为了视觉效果添加与业务无关的装饰、卡片嵌套、营销式大标题或非标准容器。
- 不要把未读取到的 MasterGo 图层细节写成确定规范。
- 不要在组件 API 不明确时编造属性；应标记为“需设计系统/组件库确认”。
- 不要在生成代码、HTML、脚本或文档中写入用户本机绝对路径；必须使用相对路径或环境变量。
- 不要依赖外部 CDN 样式还原标准模板；标准页面样式必须来自源码依赖和本地标准运行样式。

## 工作流

### 阶段 1：需求确认

- 当输入目录包含 `design_draft_handoff.json` 时，必须优先读取该文件作为设计目标与设计单元的机器输入；不要从 Goal Insight 的 Markdown/HTML 重新解析同一内容。
- `not_ready` 必须停止并返回阻断原因；`review_input` 只允许需求确认、HTML 交互流程泳道图和 Markdown 探索性线框，该探索性线框不是已进入阶段 2，也不能记为阶段 2 已确认；review_input 禁止生成设计方案 HTML，也禁止生成手写静态设计页或低保真结构草图 HTML；`ready_input` 只代表可以启动完整分阶段流程。机器输入就绪不等于用户确认，任何状态都不得替代阶段确认，也不得自行提升状态。
- 输入优先级固定为：Goal Insight 决定目标、角色、判断任务、体验约束和证据；PRD 决定字段、操作、权限、校验和性能；业务知识库决定对象、流程与场景语义；冲突或缺失内容进入需确认项。
- 提取页面目标、成功结果、业务对象、用户角色、页面数量与边界、核心流程、字段、列表列、操作、状态、权限、校验、关键交互动作和跨页/弹窗联查路径。
- 从 PRD 业务流程/页面主流程中单独提取 `business_phases[]`，从角色、页面、数据规则、流程引擎和下游对象中单独提取 `lanes[]`；不得把泳道标题当作业务阶段。
- 对每个阶段和泳道记录 `source_refs`、`confirmation`（`confirmed`/`inferred`/`pending`/`out_of_scope`）和对应的页面/动作/状态 ID。权限不同的角色、流程引擎与下游承接默认拆分。
- 当输入同时包含 PRD、设计目标洞察、竞品/工单分析时，先识别“设计目标”而不是只抄功能清单；遇到“点击、查看、进入、穿透、联查、追溯、审批轨迹、历史价、规则解释、供应商画像、进度查看、日志详情、异常原因”等表达，必须沉淀为交互模型。
- 完成目标、角色、对象和核心任务提取后，先输出项目 `.bip-design/outputs/<request>-interaction-flow.html` 形式的自包含 HTML 交互流程泳道图，再输出其他需求确认内容。该文件是流程说明，不是设计页面，不得写入 runtime。HTML 必须同时呈现业务阶段条和责任泳道；泳道图必须覆盖正向、逆向和异常/恢复路径；不适用的分支要写明原因，不能静默省略。为阶段、泳道、页面、动作、状态和反馈分别分配 `PH-*`、`LANE-*`、`P-*`、`A-*`、`S-*`、`F-*` ID。Mermaid 可以作为内部推导或兼容性降级，不再作为默认首个交付物。
- 信息不足时给出建议默认值、假设和需确认项，不擅自扩展业务组件。
- 固定输出“本阶段结论 / 待确认项 / 下一步”，收到用户针对当前阶段明确回复“确认”“继续”或“按此执行”后才能进入阶段 2。

### 阶段 2：结构草图

- 仅在阶段 1 已确认后，输出页面单元、页面间进入/返回/联查关系、每页区域顺序、信息层级、主要操作位置、加载/空态/错误态/关键业务状态。
- 结构草图必须沿用阶段 1 流程图中的业务阶段、泳道、页面/动作/状态 ID，补齐整体结构、主要区域、核心信息、关键操作、穿透关系和提示反馈；文字说明控制在必要范围，不用大段机制描述替代结构。
- 查询结果集、组织/分类驱动列表、数据录入、数据查看、主子表、左树右卡、流式详情、作业工作台和工作台框架等页面类型判断在本阶段形成结构候选，不锁定具体组件 API。
- 默认以 Markdown 页面线框作为主交付；用 ASCII/表格直接表达页面框架、区域位置、信息层级、关键操作和抽屉/弹窗局部状态。Markdown 线框必须短而可扫读，不得退化成长篇需求说明。具体约束见 `references/structure-wireframe-markdown-contract.md`。
- 只有阶段 1 已明确确认、且用户在阶段 2 明确需要点击演示或状态切换时，才可追加低保真结构草图 HTML；`review_input` 状态下一律不生成。HTML 只表达布局和关系，不得生成真实 BIP 组件页面、接口、生产 React 或最终视觉还原，并写入项目 `.bip-design/outputs/` 而非 runtime。具体约束见 `references/structure-wireframe-html-contract.md`，骨架见 `assets/structure-wireframe-template.html`。
- 固定输出“本阶段结论 / 待确认项 / 下一步”，收到用户明确确认后才能进入阶段 3。若用户明确只需要文本，则可只输出 Markdown；默认不得用长篇文字替代可视化结构草图。

### 阶段 3：方案产出

- 仅在阶段 1、阶段 2 均已确认后，读取 `Tinper-UI-Kit/references` 中对应组件 API；页面模板和组件由生成阶段按 BIP-UI-Kit 真实运行态自动选择，不再设置独立 MasterGo 模板/组件确认阶段。
- 代码保留字段模型、列模型、请求函数、权限判断和 mock 数据替换位置；复杂页面先生成可运行页面，再考虑沉淀复合组件。
- 在项目运行态注册构建入口、构建并验证目标页面，然后按现有导出规则生成自包含 HTML；同步保留阶段 1 生成的 HTML 交互流程泳道图。阶段 3 只负责页面/运行态产出，不以页面已经生成替代交互设计说明。

### 阶段 4：交互设计说明

- 只有阶段 3 的 BIP React/运行态页面和独立 HTML 已产出后，才能进入本阶段。
- 基于阶段 3 实际生成的 HTML 交互方案，生成项目 `.bip-design/outputs/<request>-interaction-spec.md`；阶段 1 泳道图和阶段 2 Markdown 线框只作为理解上下文。
- 全部使用明确的中文名称，说明页面入口、区域与信息层级、关键操作、穿透/返回、状态变化、提示反馈和异常恢复；不得在正文中展示页面编号、动作编号、状态编号、反馈编号、组件名、字段标识或其他代码标识。
- 不展示设计策略追溯表，不写设计策略编号；内部追溯关系由流程图和实现校验维护。
- 交互说明应短而可读，重点解释“用户做什么、页面如何响应、下一步到哪里”，不得退化为需求复述或组件 API 清单。契约详见 `references/interaction-spec-contract.md`。
- 对照页面实际行为检查说明是否一致；若发现页面与说明、线框或泳道图不一致，按影响范围回退到阶段 2 或阶段 3，不能直接标记完成。
- 本阶段完成后，才可将 AI Design 交付状态标记为完整；静态、运行、浏览器和发布门禁仍需分别报告。

### 确认失效与回退

- 用户修改页面目标、角色、业务对象、页面范围或核心流程时，回退到阶段 1。
- 用户修改页面数量、区域顺序、信息层级、主交互或跨页关系时，回退到阶段 2。
- 用户修改模板、组件、承载方式或允许发挥范围时，不再回退到独立阶段；在方案产出中按最新要求重新生成并说明差异。
- 回退后，从受影响阶段开始的后续确认全部失效；必须重新输出该阶段结论并获得明确确认，不能沿用旧结论直接生成。
- 阶段 3 发现实现与已确认线框不一致时，停止构建或 HTML 导出并回退到阶段 2，不得以实现便利覆盖用户诉求。
- HTML 产出发现实现与线框不一致时回退到阶段 2，并重新确认后再生成。
- 页面行为与交互设计说明不一致时，优先修正实际页面或说明；若涉及页面结构/主交互，回退到阶段 2，若仅涉及实现行为，回退到阶段 3。

## PRD/洞察输入的草案生成规则

- 输入是“设计目标洞察 + PRD/需求文档”时，默认输出“设计草案”而不是直接进入最终生产实现。
- 草案必须显式映射：
  - 设计目标：用户需要判断什么、恢复什么、解释什么、追溯什么。
  - PRD 要求：查询条件、列表核心字段、批量操作、详情弹窗、进度反馈、导出、消息通知、性能和权限约束。
  - BIP 页面模板：选择标准列表、左树右表、主子表、流式详情、作业工作台、工作台框架或最接近模板。
- `design_draft_handoff.json` 字段映射：
  - `draft_units[].page_goal` → 页面目标。
  - `affected_roles` → 使用角色。
  - `business_objects` → 业务对象候选；带“待确认”的内容进入需确认项。
  - `task_steps`、`flow_inputs` → 核心流程与返回路径分析。
  - `information_requirements` → 字段/列需求来源；只有 PRD 已确认的内容才能落为确定字段。
  - `key_states`、`exception_paths` → 状态模型与异常恢复路径。
  - `interaction_intents` → 交互模型；由页面生成阶段自动决定页面、Modal、Drawer、Tabs 或详情等具体承载，并保留依据和待确认边界。
  - `constraints`、`unresolved_items` → 约束和需确认项。
  - `source_goal_ids`、`evidence_ids` → 页面区域和交互动作的设计追溯信息。
- 不得默认把多个 `draft_units` 合并为一个工作台。只有角色、对象、流程、终端和异常责任一致且来源支持合并时，才允许合并并记录对应目标 ID。
- 以多角贸易抛单日志这类专项为例，不能只做“抛单日志报表”。应组织为“抛单日志工作台”：`SearchForm + DataTable + 批量重试/取消/导出 + 进度弹窗 + 链路详情 + 规则解释 + 财务核对`。
- 标准 BIP 页面草案默认生成 BIP-UI-Kit React/TinperNextPro 运行态，并在阶段 3 同步导出可预览、可单独发送的自包含 HTML；页面类型和组件由生成阶段按运行态能力自动匹配，不再设置独立模板/组件确认阶段。

## 业务理解材料选择

按 `references/ai-design-delivery-contract.md` 选择最小材料集：0→1/跨角色流程优先补业务流程图、角色/对象关系和页面/信息结构；已有页面优化只补受影响片段；单页微调或纯视觉调整可标记“不适用”。这些材料服务于业务理解，不得为了凑产物清单而全量生成。

## 项目页面输出规则

- 初始化项目运行态时，显式设置 `BIP_WORKSPACE_DIR=<当前业务项目绝对路径>` 再调用 `bash scripts/bootstrap-runtime.sh`；不得将 Skill 目录或其子目录当作业务项目。预览项目页面时同样显式设置 `BIP_UI_KIT_DIR=<项目>/.bip-design/runtime`，避免使用共享设计系统运行态。
- 设计系统只展示通用组件与标准页面模板；不展示业务页面实例，不保留“生成页面实例”导航、列表或空状态。后续新页面不得自动写回共享设计系统。
- Codex、WorkBuddy 等平台均将本次生成所需的 BIP-UI-Kit 源码复制到当前项目 `.bip-design/runtime/`，只在那里注册组件、设置挂载点、构建和校验；这些是项目构建入口，不是设计系统展示入口。

- WorkBuddy 页面生成路径固定为：显式 `bootstrap-runtime.sh` → `项目根/.bip-design/runtime/src/` → `src/main.tsx` 页面注册 → 项目 `index.html` 独立页面挂载点 → `npm run typecheck` → `npm run build` → 导出到项目 `.bip-design/outputs/`。不得依赖 `firstUseBootstrap` 触发运行态准备；禁止直接在 Skill 安装目录写入 WorkBuddy 页面实例，禁止跳过源码注册直接产出独立 HTML。
- 页面生成前后必须使用 `scripts/validate-workbuddy-source-runtime.mjs`：生成前做 runtime 级校验，生成后做页面级校验。页面级校验至少要能证明页面源码包含 `StandardWorkbenchShell` 和实际 BIP 组件，且主入口已注册对应组件、HTML 有对应挂载点。
- 页面模板外壳锁定规则：
  - 后续生成任何“设计方案界面”“生成页面实例”“可交互页面”或“独立 HTML 预览”时，必须在生成过程中自动匹配最接近的 BIP 页面类型（标准列表、左树右表、主子表浏览态、主子表编辑态、流式详情、左树右卡、作业工作台、工作台框架等），无需单独等待模板确认。
  - 生成页面的整体外壳必须与 BIP-UI-Kit 页面模板示例严格一致，包括 YonBIP 顶部栏、页签栏、左侧深色导航栏、内容区边距、区域顺序、查询区/工具栏/表格/分页/底部操作的位置关系。
  - 顶部导航与左侧导航必须由 `Tinper-UI-Kit/BIP-UI-Kit/src/assets/shell-top-nav.svg`、`Tinper-UI-Kit/BIP-UI-Kit/src/assets/shell-left-nav.svg` 通过 `StandardWorkbenchShell` 渲染，按 SVG 原始尺寸 1:1 还原；不得手写或重绘外壳。
  - 生成业务页面实例时，必须根据用户需求中的页面名称、单据名称、功能名称或用户明确指令设置顶部选中页签名称，通过 `StandardWorkbenchShell activeTabLabel="<业务页签名>"` 传入；不得沿用模板默认“采购订单”。该能力只能替换 SVG 外壳中原“采购订单”几个字的位置，只改文字层，不得新增页签背景块、覆盖整块页签、遮挡关闭按钮或影响相邻页签。例如“采购定标审批”可使用“定标审批”，“多角贸易抛单日志”可使用“抛单日志”。若需求没有明确名称，先从页面目标提炼 4-6 个汉字的业务页签名，并在输出中说明。
  - 顶部选中页签替换必须复用 `standard-runtime.css` 中 `.bip-standard-shell-active-tab` 的文字层能力，只覆盖原“采购订单”文本区域；文字字号、高度和对齐必须与右侧普通页签一致，默认按源码中的 14px 字号、24px 行高和原页签文本坐标渲染。页签文字层必须完整包含在 64px 顶部导航内，默认几何边界固定为 `top: 40px; height: 24px; bottom: 64px`，不得越过顶部导航底线或覆盖 `.bip-standard-body`、查询区及其他业务内容。禁止额外生成背景块、重复文字层、大面积遮罩或把新页签文字定位到相邻页签上，也不得使用页面级绝对定位、裁切或遮罩掩盖页签溢出。
  - 不得为了响应式或部署适配修改 `.bip-standard-frame`、`.bip-standard-shell-top`、`.bip-standard-shell-left` 的全局基础定位值；这些值来自 SVG 边缘留白校准。特殊页面只允许通过页面命名空间做局部覆盖。
  - 顶部 SVG 画布为 1470×88，但可见顶部导航必须由 `standard-runtime.css` 按 `left:-15px; top:-13px` 裁切为 1440×64，并贴齐外壳顶部、左侧和右侧，不得留白；左侧 SVG 画布为 96px，但可见深色导航主体宽度固定为 48px，必须由 `.bip-standard-shell-left-rail` 从 64px 顶部栏底边延伸到外壳底部；原始 96×848 SVG 在容器内按 `left:-24px; top:-24px` 裁切出 48×800 图层，超出 800px 的部分仅延伸同色背景，不拉伸图标，导航上下均不得留空隙；标准页面不得生成右侧快捷栏/右侧浮动按钮列，业务主内容区必须自适应填满右侧剩余宽度；后续生成页面不得改写外壳宽度、顶部高度、左侧导航坐标和内容区间距。
  - 列表页、左树右表、工作台等包含表格工具栏的页面，工具栏右侧图标按钮区必须与页面模板/源码组件保持一致：刷新在左、设置在右，按钮尺寸、间距、颜色、无边框样式和 SVG 图标 1:1 还原；图标必须固定显示，不允许 hover 才出现，不允许空白按钮占位或用文字替代。React 生成页面实例必须从 `Tinper-UI-Kit/BIP-UI-Kit/src/assets/icon-button-group.svg` 导入 `iconButtonGroup`，并在工具栏最右侧渲染 `<img src={iconButtonGroup} alt="图标按钮组合" width={112} height={28} />`；不得使用 `Button icon={Icon ? <Icon type="uf-refresh" /> : undefined}`、`uf-setting` 等临时图标按钮拼装该区域。
  - 业务专属内容只能放入自动匹配的 BIP 页面外壳允许承载的内容区域内；不得自造独立页面头、设计稿说明区、营销式标题、外层卡片、提示横幅或改变标准区域顺序。
  - 若需求场景没有完全匹配的页面类型，自动选择最接近的标准页面外壳，并只在缺口区域有限补充；在交付说明中标记“模板缺口”和补充范围，不再单独创建组件选型阶段。
  - React/TinperNextPro 生成优先复用预览工程中的标准页面外壳组件和页面模板结构；独立 HTML 也必须复刻同一外壳结构，不允许使用与页面模板不同的自定义 shell。
- 当生成可预览界面、HTML 页面或 React 页面时，源码运行态与用户交付物必须分离：
  1. React/TinperNextPro 页面源码统一写入当前项目 `.bip-design/runtime/src/`，在该项目副本的 `src/main.tsx` 与 `index.html` 注册独立页面构建入口；所有平台均不得写入 Skill 安装目录或共享设计系统。
  2. 独立 HTML 是 React/TinperNextPro 运行态之外的同步交付副本。所有面向用户的 HTML（流程图、可选结构演示、最终设计页）统一写入项目 `.bip-design/outputs/`，不得写入 runtime 的根目录、`public/`、`dist/` 或 `outputs/`。首次为某个需求生成页面时，即使用户只说“符合 BIP 规范/使用源码样式/标准页面草案”，也必须交付：
     - 项目页面源码位置；需要在线预览时，提供项目运行态的独立页面 URL，不要求设计系统实例链接
     - 可发送独立 HTML：`项目根/.bip-design/outputs/<request>-design.html`
  3. 独立 HTML 不得替代源码组件运行态，必须由同一 BIP-UI-Kit React/TinperNextPro 构建产物导出。
     - 必须执行 `npm run export:page -- --page-id <page-id> --out <项目根>/.bip-design/outputs/<request>-design.html --title <页面标题>`，由脚本统一完成 build、dist 资源引用校验、单文件导出和单 HTML 校验；预览 URL 只读取启动脚本的实际结果。
     - 单文件 HTML 不允许依赖 `127.0.0.1`、`localhost`、`/assets`、`dist/assets`、本机绝对路径、外部 CDN 或旁边的 `dist` 文件夹；用户应能直接发送这一个 HTML 文件并用 `file://` 打开。
     - 导出脚本必须内联 Vite 构建产物中的所有运行资源，包括 `new URL("xxx.svg", import.meta.url)` 生成的裸文件名资源、标准外壳 SVG、图标组合 SVG、图片、字体、CSS `url()` 和懒加载语言包；不得留下 `shell-top-nav-*.svg`、`shell-left-nav-*.svg`、`icon-button-group-*.svg` 等构建文件名引用。
     - 必须执行或复用 `scripts/validate-standalone-html.mjs` 校验。只要独立 HTML 中仍存在 `<script src>`、`<link rel="stylesheet">`、未内联 `new URL("*.svg/png/...")`、`/assets`、`dist/assets`、本机绝对路径或本地服务地址，视为交付失败，必须重新导出。
  4. 新页面不登记到设计系统：不得新增实例导航、实例卡片或业务页面展示区，也不得将用户 HTML 复制、挂载或 iframe 嵌入设计系统。页面只在项目运行态中构建、验证和独立导出。
  5. 需求中出现关键业务编号或可追溯对象时，必须补充可交互动作。列表/工作台的主业务编号列（如审批单号、单据号、订单号、项目号、抛单日志号）默认使用源码 Button/link 样式并支持点击穿透到详情页；详情页、弹窗或抽屉必须使用同一标准外壳和组件样式。独立 HTML 中的穿透链接必须使用同目录相对路径或同页面 hash，禁止写入用户本机绝对路径或本机端口依赖。
- 生成页面仍必须具备真实 React/TinperNextPro 源码、构建与导出证据；不展示到设计系统不代表可以跳过源码与质量校验。
- 后续生成仅更新当前项目源码、输出物和报告；设计系统的组件、模板、导航和页面内容保持不变。
- 打包、分发或沉淀本 skill 时，必须移除当前对话生成的实例路由、实例组件、静态 HTML、`outputs/` 产物和旧版 `public/generated/` 产物；只保留通用组件、标准页面模板和项目独立生成规则。
- 需要在线预览时，仅启动当前项目运行态：`BIP_UI_KIT_DIR='<项目根>/.bip-design/runtime' BIP_PREVIEW_HASH='/#<page-id>' bash scripts/auto-start-preview.sh`，验证实际 URL 后交付，不改共享设计系统服务。
- 生成完成后分别验证交付物与实际使用的预览：
  - 项目预览（如已启动）：验证项目运行态中实际页面 URL；不要求新增设计系统实例。
  - 独立 HTML 文件：项目 `.bip-design/outputs/<request>-design.html`，通过文件路径交付并验证 `file://` 可打开，不使用运行时预览服务的 `/outputs/` 地址。
- 最终回复提供项目源码位置、独立 HTML 路径与验证结果；启动了项目预览时附实际 URL。不要求设计系统实例链接。

## 设计约束检查

- 页面骨架严格对齐页面模板示例；不得把标准列表、左树右表、详情主子表等模板改造成自定义布局。
- 标准组件严格按组件源码/API 样式渲染；不得手写样式覆盖组件本体状态、间距、圆角、颜色或交互。
- 图片或 MasterGo 设计稿还原/优化是否已先完成“设计稿元素 → BIP 源码组件/页面模板”匹配；只有匹配结论为“不匹配”的局部区域才允许手写样式，并已说明原因、范围和影响。
- 是否存在源码组件已经匹配却被手写 div、CSS 或自定义控件替代的情况；如存在，视为交付失败。
- 查询区必须使用 `SearchForm` 查询表单组件样式，默认一行折叠，方案选择宽度、标签间距、已选条件样式必须对齐源码组件，不得手写成大号按钮区。
- 查询区 `SearchForm submitter.render` 不得追加「更多」文字按钮或设置齿轮图标；如需保留扩展入口，只保留标准三点图标按钮。
- 标签语义色必须优先使用 Tinper `Tag` 的语义色或 BIP-UI-Kit 当前语义色映射，禁止生成高饱和荧光色状态块。
- 列表页表格必须使用 `DataTable`，编辑明细必须使用 `EditTable`；不要用普通 `<table>` 模拟最终标准页面。阶段 2 可选结构草图 HTML 如使用静态表格，必须在文件和最终回复中明确标注“非源码组件还原”，且不得被当作阶段 3 设计方案 HTML。
- 模板或组件不满足业务场景时，才允许有限补充，并需标注补充原因和影响区域。
- 不在详情主子表的主表区和子表页签之间插入自定义业务提示条、当前选择说明条或非模板规定的信息横幅；需要反馈时使用模板已有区域或标准反馈组件的既定位置。
- 标准列表、左树右表、工作台类生成页面不得在 `SearchForm` 查询区和 `DataTable` 工具栏之间插入自定义 KPI/摘要卡片条；审批依据、比价摘要、供应商画像、风险说明等辅助信息应通过 DataTable 工具栏按钮、行操作、Modal/Tabs、Drawer 或标准详情区展示。
- 表格只有存在批量操作、选择后操作或明确的多选业务时才配置 `rowSelection`；只读总览表、详情总览表、投标总览等不需要选择的表格不得显示左侧 checkbox，也不得显示“已选 x 行/清空”。若需要选择态，已选行信息必须固定在表格底部选择/分页区域。
- 详情页分组必须使用标准分组标题样式。若用户要求保留分组标题但隐藏下方字段，只渲染标题行或源码中对应的空分组样式，不得保留大块空白内容区。
- 详情页标准分组需要展开折叠时，必须优先使用 `@tinper/next-ui` 的 `Collapse`/`Collapse.Panel` 与对应一级分组类型，不得手写显隐容器模拟组件。除非需求明确指定手风琴，多个分组必须默认展开、彼此独立开合。
- 分组折叠后必须隐藏该组下方全部内容及其占位：字段区不留字段容器空白，表格区同时隐藏工具栏、表头、数据行、分页/汇总等组内内容，只保留标准标题栏；再次展开必须保留组内筛选、勾选、输入和页签等 React 状态，使用 `destroyInactivePanel={false}` 或组件等效能力。
- 分组标题文字与箭头均可触发展开折叠，并提供稳定 `fieldid`、`aria-expanded`、`aria-controls` 及 Enter/Space 键盘操作。标题栏右侧筛选、按钮、菜单等操作必须放入 Panel `extra`，阻止 click/keydown 冒泡，操作本身不得改变分组展开状态。
- `Tabs` 页签栏不自动套用分组折叠；只有用户明确要求整个页签分组可折叠时才在 Tabs 外层增加标准 Collapse，默认仍保留 Tabs 自身切换语义。
- 详情页浏览态顶部操作区不显示“保存”；编辑态的“保存/取消/暂存”等编辑操作必须固定在页面底部操作区。
- 表格已选行信息必须固定在表格底部区域展示，和分页/底部选择区保持同一吸底位置，不允许紧贴数据行漂在表格中部。
- 浏览态底部制单信息为紧凑单行区域，不要生成高于标准模板的空白 footer。
- 表格工具栏右侧的图标按钮（如刷新、设置等）必须使用标准 SVG/源码组件样式固定展示，保持页面模板中的顺序、尺寸和间距；React 生成页面实例必须复用 `src/assets/icon-button-group.svg` 的完整组合图标，不得用 Tinper `Icon`/`Button` 临时拼装，不得生成空白边框按钮、hover 才显图标或与模板不一致的图标位置。
- 查询区默认折叠一行。
- 表格列宽合理，不允许所有列同宽。
- 文本/日期左对齐，数值/金额右对齐，序号/选择居中。
- 默认分页 10 条/页。
- 表格开启列设置，行操作最多外露 3 个。
- 关键组件和关键操作必须配置 `fieldid`。
- 浏览态与编辑态优先复用同一字段模型。
- 不修改基础变量数值，不新增无关业务组件。
- 预览或交付前确认页面没有依赖外链 CDN 样式、没有本机绝对路径、项目源码、挂载点与独立导出之间可追溯。
- 预览或交付前确认顶部选中页签名称与当前需求一致，不得仍显示模板默认“采购订单”，除非当前需求本身就是采购订单。
- 当交付单文件 HTML 时，必须额外确认没有 `<script src>`、`<link rel="stylesheet">`、`127.0.0.1`、`localhost`、本机绝对路径、未内联的 `/assets`/`dist/assets` 资源，且没有残留 `new URL("*.svg/png/...")` 构建资源引用；最终回复说明该文件可单独发送。

## 默认输出格式

默认输出应包含：

- 页面类型与目标。
- BIP 运行态承载：自动匹配的页面类型和标准外壳；MasterGo 仅作为内部参考，不单独输出确认门禁。
- 区域结构：页面头、查询区、工具栏、主体表格/表单、分页、底部操作等。
- 运行态组件映射：说明每个区域实际使用的 BIP/TinperNext/TinperNextPro 组件，作为生成结果而非前置确认阶段。
- 字段模型：字段名、标签、控件类型、必填/只读/占位、校验。
- 表格列模型：列名、字段、宽度、对齐、固定列、排序/筛选、链接穿透。
- 操作模型：页面级操作、批量操作、行操作、更多菜单。
- 交互模型：触发对象、动作类型、目标页面/弹窗/抽屉、路由或 handler、返回路径。
- 状态模型：加载、空态、错误、浏览/编辑、权限禁用。
- 需确认项：需求或组件库未明确的内容。
- AI Design 核心交付：HTML 交互流程泳道图、可预览设计方案 HTML、交互规范/设计说明；业务理解材料按场景选择。交互设计说明必须在页面 HTML 产出后单独完成，并全部使用明确中文名称。
- 待确认边界：对页面中尚未由需求或实现确认的业务规则、异常处理和下游承接进行中文说明；不在交互设计说明中展示内部策略追溯编号。

进入阶段 3 且前两个阶段确认完成后，直接生成 React/TinperNextPro 运行态和同步 HTML；随后进入阶段 4 生成交互设计说明。阶段 1-2 只输出流程和 Markdown 结构，不以“生成 HTML”替代 Markdown 线框确认。

## 生成后自检

输出前逐项检查：

- 页面类型是否匹配需求，是否自动采用了最接近的 BIP 页面外壳。
- 是否严格复用了标准页面外壳的结构、区域顺序和布局节奏。
- 生成结果中的组件是否来自 BIP/TinperNext/TinperNextPro。
- 标准组件是否按组件源码/API 的真实样式渲染，未用自定义结构替代。
- 若存在自行发挥，是否仅限模板/组件缺口并已说明原因。
- 是否没有新增无关业务组件、自造基础组件或修改 token。
- 字段模型是否覆盖必填、只读、隐藏、禁用、校验和权限。
- 表格列是否设置宽度、对齐、固定、排序/筛选、穿透链接和行操作收纳。
- 需求文档中的关键交互动作是否已落地为可点击链接、按钮、弹窗、抽屉、详情页或页签切换，而不是停留在静态文字。
- HTML 交互流程泳道图是否先于页面结构输出，并同时呈现独立业务阶段条和责任泳道；是否覆盖正向、逆向、异常/恢复路径；每个阶段、泳道、页面、动作、状态和反馈是否有稳定 ID。
- HTML 泳道图是否为单文件、自包含、可离线打开，并具备阶段条、泳道类型、确认等级、来源标识、跨泳道箭头、节点、决策/异常表达、图例或说明。
- 是否避免合并权限不同的角色、流程引擎与下游承接；数据来源、接口、规则和非本期能力是否明确标记为 `pending` 或 `out_of_scope`。
- 页面结构与交互思路是否覆盖主要区域、核心信息、关键操作、穿透关系和提示反馈，且没有大段无关机制说明。
- 是否形成三类核心产物：HTML 交互流程泳道图、可预览设计方案 HTML、交互规范/设计说明；未生成项是否明确为 `blocked`/`skipped`。
- 每条关键设计策略是否可追溯到页面/交互动作，并能让下游评审/测试找到验证点；验证问题/验证计划是否被放在独立清单而不是强行写入正文。
- 业务理解材料是否按场景选择，避免每个项目机械生成业务流程图、交互流程图和页面/信息结构全套材料。
- 列表到详情的点击穿透是否在项目运行态和独立 HTML 中均可用，且没有本机绝对路径或本地服务依赖。
- 不需要选择的只读/总览表格是否已去掉 checkbox 和“已选行”区域。
- 是否包含加载、空态、错误、浏览/编辑、权限禁用等状态。
- 关键组件和操作是否要求配置 `fieldid`。
- 若输出独立 HTML，是否通过 `npm run export:page` 和 `scripts/validate-standalone-html.mjs`，并确认标准外壳、图标、字体、图片等资源已全部内联。
- 若输出 HTML 交互流程泳道图，是否通过 `node scripts/validate-interaction-flow-html.mjs --file <flow.html>`，并确认不存在外链 CSS、脚本、CDN、本机绝对路径或本地服务依赖。

## 参考文件

- 全量设计规范沉淀：`design.md`
- MasterGo 来源与 MCP 策略：`references/mastergo-source.md`
- BIP Web 规范摘要：`references/bip-web-guidelines.md`
- 页面模板模式：`references/page-patterns.md`
- 组件映射规则：`references/component-mapping.md`
- AI Design 交付契约：`references/ai-design-delivery-contract.md`
- HTML 交互流程泳道图契约：`references/interaction-flow-html-contract.md`
- HTML 交互流程泳道图骨架：`assets/interaction-flow-swimlane-template.html`

## 内部确认执行入口

必须读取 `references/stage-confirmation-runtime.md`，实际执行 review → 等待真实用户回复 → confirm。不得一次性生成四阶段产物后才等待最终验收；源码生成前必须 assert-ready-for-production，导出器同样检查项目确认状态。
