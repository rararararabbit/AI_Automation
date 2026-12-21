# Support Capabilities

本文件只在需要预览、调试、演化或打包时读取。对外复用的核心技能包不依赖这些支撑能力。

## Layering

| 层级 | 目标 | 可携带内容 |
| --- | --- | --- |
| Core skill | 生成移动端业务页面 | `SKILL.md`、核心 `references/`、组件 API 子集、确认 / 复审模板、组件校验脚本 |
| Preview support | 本地视觉调试 | `src/components/PreviewShell.tsx`、源码仓库页面入口、浏览器预览流程 |
| Runtime parity | 跨机运行校验 | `preview-app/`、离线缓存、runtime build 检查；默认只带当前平台 Node runtime |
| Evolution support | 沉淀调试结论 | `memory/`、evolution scripts、决策日志、候选报告 |
| Packaging support | 分发不同权限包 | `builder-bundle/`、Master / Developer / User 打包脚本 |
| Handoff skill package | 向同事传播已调通模板和调试结论 | 核心 skill、稳定调试手册、抽取后的页面模板、包级 manifest |

## Usage Rules

- 生成页面时默认只使用 Core skill。
- 用户要求“打开预览、调试视觉、复刻原页面效果”时，才启用 Preview support。
- 所有移动端预览和视觉调试必须使用手机端竖屏比例，不得用桌面宽屏窗口判断页面高度、间距、吸顶 / 吸底、弹窗或顶部异常提示效果；默认采用约 `390x844`、`430x932` 或同等移动端视口。
- 预览界面默认使用手机外壳展示，并模拟 iOS status bar 与底部 handlebar；验证移动端页面时不得切回桌面比例或无外壳的大画布来判断高度。
- 预览壳必须约束业务临时视图：`Popup`、`Dialog`、`Dropdown`、`Toast`、选择器、日期面板等 portal / fixed 层都应落在手机屏幕边界内，不能跑出手机壳。若发现临时视图越界，先修预览壳容器约束或组件 `getContainer` / `--z-index`，不要通过业务页面随意加全局遮罩。
- 预览壳的通用 Popup 定位规则不得误伤 `Dropdown` 内部结构。`.mui-dropdown-popup` 外层可按手机屏幕边界约束，但其内部 `.mui-dropdown-popup-body`、`.mui-popup-body-position-top`、`.mui-popup-body-position-bottom` 必须在 Dropdown 自身容器内重置为局部坐标，避免查询栏与下拉面板之间出现二次偏移空白。
- 用户要求“跨机可运行、完整 bundle、离线包”时，才启用 Runtime parity 和 Packaging support。
- 打包默认使用当前平台 Node runtime，保持产物体积可控；需要全平台离线分发时设置 `TINPERM_MOBILE_BUILDER_NODE_TARGETS=all`。
- 打包历史默认只保留轻量过程索引（文件名、大小、sha256），避免 `output/history/` 持续膨胀；如需保留完整历史 zip，设置 `TINPERM_MOBILE_BUILDER_HISTORY_MODE=archive`，并用 `TINPERM_MOBILE_BUILDER_HISTORY_KEEP` 控制每类包保留份数。
- 用户要求“沉淀 skill、记录过程、更新规则”时，才启用 Evolution support；稳定结论需回写核心 `references/`，过程日志留在支撑层。
- User / external 包必须保持精简：不携带 `preview-app/`、源码工作区、`builder-bundle/`、`memory/`、creative companion skill 或运行依赖。
- 用户明确要求“调试过程和页面模板务必带上”时，生成 Handoff skill package：携带 `references/debug-playbook-*.md` 和 `templates/page-templates/` 中的抽取模板。模板只放必要页面文件、样式和 store，不打包整个 `src/`、`preview-app/`、`node_modules` 或临时依赖目录。

## Support Paths

- 本地开发预览壳：`src/components/PreviewShell.tsx`
- complete bundle runtime parity：`preview-app/`
- 预览视口：手机端竖屏比例，推荐 `390x844`、`430x932` 或同等比例
- 预览外壳：保留 iOS status bar、5G / 时间区域和底部 handlebar，用于判断顶部通知条、底部工具栏和浮层真实高度
- 演化层：`memory/`
- 打包链：`builder-bundle/`
- 输出目录：`output/packages/`、`output/history/`
- 调试手册：`references/debug-playbook-*.md`
- 页面模板：`templates/page-templates/`

## Package Tiers

- Master：完整源码、核心 skill、支撑能力、打包链和当前平台 runtime cache；全平台离线 runtime 通过环境变量显式生成。
- Developer：隔离调试和预览，可生成候选代码与 handoff，不维护 source truth。
- User：对外复用的核心技能包，只携带生成所需规则、组件 API 子集和校验，不携带预览工程或源码样板页。
- Handoff：在 User 包基础上增加已验证页面模板和调试手册，适合传播给同事学习和复用，不包含 runtime parity 工程和依赖缓存。
