# Changelog

## 2026.09.03

- WorkBuddy 页面生成不再依赖宿主执行 `firstUseBootstrap`，进入阶段 3 前由 Agent 显式执行并验证 bootstrap 状态。
- `review_input` 仅允许需求、交互流程和 Markdown 线框，禁止生成设计方案 HTML 或手写静态设计页。
- 所有用户 HTML 统一输出到项目 `.bip-design/outputs/`，禁止写入或嵌入 runtime 设计系统；新增交付路径与 bootstrap 自动化门禁。
- runtime 校验、构建与导出脚本统一使用 `fileURLToPath` 和真实路径解析，修复中文目录及 macOS 临时符号链接下的路径编码错误；runtime 版本同步提升为 `2026.09.03`。

## 2026.08.21

### Packaging

- 主包与 BIP 运行态包拆分发布，主包不包含运行态源码依赖，运行态包单独承载 BIP-UI-Kit 页面运行工程。
- 主包与运行态包版本统一为 `2026.08.21`，支持通过 `scripts/install-with-runtime.sh` 组合安装。
- 清理运行态中的历史业务页面实例、实例挂载点和业务导航残留，保留标准模板与“生成页面实例”空入口；同步更新双包和校验清单。

## Unreleased - 2026-08-19

### Changed

- AI Design 阶段 1 的默认交互流程交付改为自包含 HTML 纵向泳道图，Mermaid 降级为可选内部源。
- 增加 HTML 泳道图契约、中性 SVG/HTML 模板和 `validate-interaction-flow-html.mjs` 校验门禁。
- 统一验证入口新增泳道图模板校验。
- 将业务阶段与责任泳道拆成两个独立模型，增加 `PH-*`、`LANE-*`、确认等级和来源标识，避免把业务阶段误画成系统/角色泳道。
- 明确不同权限角色、流程引擎与后置合同/订单下游的拆分规则，并将待确认的数据、规则和接口保留为显式边界。
- 阶段 2 结构草图默认增加低保真、可点击的自包含 HTML 主交付，Markdown 调整为精简辅助说明；新增结构草图契约、模板和校验门禁。
- 阶段 2 默认主交付调整为短篇 Markdown 页面线框；低保真 HTML 改为用户明确需要点击演示时的可选产物。
- 移除 MasterGo 模板与组件选型的独立必经阶段；Markdown 线框确认后直接进入阶段 3 HTML/运行态方案产出，模板与组件改为生成时自动匹配。
- 增加阶段 4“交互设计说明”：页面 HTML/运行态产出后，必须基于实际页面、泳道图和 Markdown 线框补充交互说明、状态反馈、异常恢复及策略追溯；页面行为与说明不一致时按影响范围回退。
- 调整交互设计说明表达：仅面向 HTML 交互方案使用明确中文名称，不展示组件名、字段标识、内部编号或设计策略追溯表。

## 2026.08.05-candidate.1 - 2026-08-05

### Added

- 增加统一验证入口、机器可读验证报告及 JSON Schema 校验器。
- 增加九模板浏览器回归矩阵、构建预算报告和发布清单格式。
- 增加作业工作台入口带专项 DOM、几何和交互门禁。

### Changed

- React 运行态改为按 hash 延迟挂载，模板、组件总览与业务实例改为动态加载。
- lean 包默认使用发布版本命名，并继续排除依赖、构建产物、历史输出和 macOS 元数据。
- 独立 HTML 导出器同时支持顶层 section 与嵌套 article 模板容器。

### Fixed

- 修复 TinperNext form 与 colorpicker 中文语料未在首次挂载前注册导致的 console error。
- 修复迁移包校验通过但缺少统一验证入口的问题。
- 修复 macOS `/tmp` 软链接导致验证器 CLI 入口判断失效的问题。

### Validation

- 九个模板 mount、标准壳层、主交互与 console 回归通过。
- 类型检查、Runtime manifest、Vite 构建、作业入口带专项验证通过。
- 标准列表、作业工作台、主子表编辑态独立 HTML 导出与验证通过。

### Known Issues

- TinperNext/TinperNextPro 基础依赖使初始 JS 与 CSS 仍超过 Vite 默认 500 kB 提示阈值；当前实际值受 `reports/bundle-budget.json` 预算门禁约束。
- 当前桌面沙箱禁止终端启动 Chromium；普通本机或 CI 可使用 Playwright 命令，本次浏览器报告由应用内浏览器生成。
