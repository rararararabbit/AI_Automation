# WorkBuddy 适配入口

- WorkBuddy 是本 Skill 的首要运行平台。所有页面生成以项目内 `.bip-design/runtime` 的 BIP-UI-Kit 源码运行态为唯一事实来源；安装目录只读，不能直接在安装目录生成页面或把独立 HTML 当作源码页面。
- 运行平台标识：`BIP_PLATFORM=workbuddy`，或由 `CODEBUDDY_PROJECT_DIR` / `CODEBUDDY_SESSION_ID` 自动识别。
- 安装目录只作为只读技能入口；生成过程的工作区、runtime、outputs 和 reports 放在项目目录下的 `.bip-design/`。
- 默认使用 `lean` 包模式。首次安装时自动优先读取 `BIP_NPM_REGISTRY`、`ynpm` 的 registry 或 WorkBuddy 的 npm 配置；都没有时使用已批准的用友内部 registry 地址。该自动配置只作用于 WorkBuddy 当前安装进程，不修改 Codex 的 npm 配置，也不跨目录复用 `node_modules` 符号链接。
- WorkBuddy 安装必须使用 `bash scripts/install-workbuddy.sh --source <package-or-source>`，脚本先在临时目录执行 `validate-all --profile package --platform workbuddy`，通过后再原子替换目标目录。
- 每次首次进入页面生成前，当前 Agent 必须从 Skill 根目录显式执行 `cd <skill-root> && BIP_PLATFORM=workbuddy bash scripts/bootstrap-runtime.sh`；不得依赖 `firstUseBootstrap` 或宿主自动 hook。脚本把 runtime 放入项目 `.bip-design/runtime`，并在需要时自动使用 `ynpm` 安装 `@tinper/next-ui@15.13.0` 和 `tne-tinpernextpro-fe@15.13.15`，依赖已存在且版本匹配时跳过安装，不要求用户手动打开终端。
- WorkBuddy 首次安装会在项目级 `.npmrc` 补充公开 `@esbuild` 二进制的官方 npm 源；不写入账号、Token 或全局 npm 配置。若遇到 WorkBuddy 批量删除守卫导致 `ynpm install` 中断，安装器只对该次依赖安装执行受控重试，不改变 Codex 行为。
- WorkBuddy 不读取 Codex 专属 `agents/openai.yaml`，但仍执行 Skill frontmatter、分步工作流、Shell、runtime manifest 和专项模板门禁。

## 契约、输入与交接

- `references/orchestration-contract.json` 是输入、输出、质量门禁和业务语义的唯一权威；本适配器不得改变业务语义、契约或责任人状态。
- 历史交接模式必须同时提供 `goal_insight_package` 和 `design_draft_handoff`，并校验两者的范围、版本、`content_hash` 和 `review_input` 或 `ready_input` 状态；缺少任一输入不得进入生成。
- 直接 AI Design 模式必须提供 `design_instruction`；可附加 PRD/需求文档或知识库检索上下文，但不得以原始工单、竞品截图或报告 HTML 替代明确的设计指令和人工取舍。
- 上游交接包可从项目内 `.yonbip-ue-workflow/` 读取，但只读；本 Skill 的 runtime、页面源码、导出物和报告继续写入项目内 `.bip-design/`，不得写入安装目录或全局包。
- 交接 `design_artifact`、`design_interaction_flow` 和 `design_interaction_spec`，同时保留合同要求的输入版本、哈希和门禁状态。

## 确认、状态与恢复

- 需求确认、结构草图和方案产出按阶段进行；需求确认与 Markdown 结构草图必须取得当前版本的明确人工确认。`review_input` 只能输出需求、HTML 流程图和 Markdown 线框，禁止生成设计方案 HTML；只有阶段 1、阶段 2 均明确确认后才能进入可运行页面生成。
- 缺少必需输入、输入状态/哈希不匹配、运行态或页面门禁失败时标记 `blocked`，说明首个未满足门禁；未执行或环境不可用的验证标记 `skipped`，不得视为通过。
- 恢复时保留已验证的项目内 `.bip-design/` 产物与有效输入，从首个未满足的确认或技术门禁继续；不得绕过人工确认，也不得把 `skipped` 自动升级为通过。

## 稳定生成顺序

1. 解析项目根目录，由当前 Agent 从 Skill 根目录显式执行 `cd <skill-root> && BIP_PLATFORM=workbuddy bash scripts/bootstrap-runtime.sh`，确认 `.bip-design/runtime/.bip-bootstrap-state.json` 与当前 runtime 匹配，且 runtime 有完整 BIP-UI-Kit 源码和本地依赖。
2. 生成前执行 `node scripts/validate-workbuddy-source-runtime.mjs --runtime <项目>/.bip-design/runtime --require-bootstrap --require-deps`。失败时只能修复运行态，不能降级为静态 HTML。
3. 先在 runtime 的 `src/` 编写 React 页面源码，使用 `StandardWorkbenchShell` 和 `@tinper/next-ui`、`tne-tinpernextpro-fe` 的真实组件；同步在 `src/main.tsx` 注册页面组件，并在项目 `index.html` 提供独立页面构建挂载点，不添加设计系统实例入口。
4. 源码完成后执行页面级门禁，至少传入 `--source`、`--component`、`--page-id`、`--mount-id`，并按需求传入 `--required-component`。门禁会检查源码组件证据、页面注册、挂载点、绝对路径和手写表格替代等问题。
5. 依次执行 `npm run typecheck`、`npm run build`、`node scripts/validate-build-output.mjs --page-id <页面标识>`，通过后才能执行 `npm run export:page -- --out <项目>/.bip-design/outputs/<request>-design.html ...` 生成独立 HTML。
6. 导出后执行 `node scripts/validate-standalone-html.mjs --file <项目>/.bip-design/outputs/<request>-design.html --page-id <页面标识>`。用户 HTML 只能留在项目 `.bip-design/outputs/`，不得写入 `.bip-design/runtime/`、`runtime/public/`、`runtime/dist/` 或 `runtime/outputs/`；设计系统不登记业务页面源码或用户 HTML，只展示通用组件和标准模板。浏览器预览、源码运行态、独立 HTML 分别报告为 `passed`、`skipped` 或 `blocked`。

## 禁止降级

- 固定外框执行 `SKILL.md` 的“固定外框完整性”门禁。页面级源码检查必须包含实际外框 JSX；预览与独立 HTML 分别执行带 `--page-id` 和 `--shell-only` 的浏览器校验。只导入外框、仅在 DOM 中挂载空节点、沿用模板首页截图均不算外框通过。资源缺失时保留项目业务源码，停止生成并恢复缺失资源，不清空 runtime。

- 不得只生成手写 HTML、Markdown 转 HTML、静态截图或脱离 BIP-UI-Kit 的临时页面作为标准页面交付。
- 不得复制 Codex 目录的 `node_modules`，不得创建跨目录依赖符号链接；WorkBuddy 依赖必须安装在项目 `.bip-design/runtime/node_modules`。
- 源码页面、页面注册、构建校验或独立 HTML 校验任一失败时，交付状态必须为 `blocked`，并明确指出失败门禁。

## 内部确认执行入口

必须读取 `../references/stage-confirmation-runtime.md`，实际执行 review → 等待真实用户回复 → confirm。不得一次性生成四阶段产物后才等待最终验收；源码生成前必须 assert-ready-for-production，导出器同样检查项目确认状态。
