# Repo Map

## 真源位置

- 页面生成目录：`src/pages/`
- 页面入口真源：`src/.tinper/Routes.js`
- 工作台入口真源：`src/constants/UserMocks.ts`
- 多语真源：`src/i18n/*.ts`
- 本地开发预览壳：`src/components/PreviewShell.tsx`
- complete bundle 运行校验工程：`preview-app/`
- 规范真源：`ref/`
- 演化层：`memory/`
- 打包链：`builder-bundle/`

## Skill 分层

- 核心入口：`SKILL.md`，只保留生成执行链、模式边界和硬阻断。
- 核心规范：`references/mobile-foundations.md`、`mode-catalog.md`、三类模板、`tinperm-component-standards.md`、`design-token-usage.md`、`bip-mobile-voucher-regulations.md`。
- 组件真源：`references/tinper-mobile-guide/`，承接 TinperM / TinperM-Pro 的真实 API 与 demo；对外精简包只携带常用组件 API 子集。
- 核心校验：`scripts/verify-tinperm-components.mjs`、`templates/pre-build-confirmation.md`、`templates/uxmaster-review.md`、`tests/case-matrix.md`。
- 支撑能力：`references/support-capabilities.md`、`preview-app/`、`memory/`、evolution scripts、`builder-bundle/`；默认不进入对外核心包。

## 当前 v1 样板页

- `mobile-workbench`：`src/pages/workbench/Workbench.tsx`
- `mobile-list-card`：`src/pages/purchase-inventory/PurchaseInventory.tsx`
- `mobile-detail-edit`：`src/pages/purchase-inventory-detail/PurchaseInventoryDetail.tsx`
- 可传播 handoff 模板：`templates/page-templates/purchase-order-standard/`
- 当前源码仓库不再保留 `src/pages/demos/`、`src/pages/home/`、`src/pages/comps/`、`src/pages/user/` 入口分支

## 仓库约定

- `@tinper/m` 通过 vendor 全局脚本运行，不依赖公开 npm 包安装
- 当前根仓库开发态通过 Tinper 工具链启动
- `PreviewShell` 只服务源码仓库本地入口联调，不属于对外核心技能能力
- `preview-app/` 只服务 complete bundle runtime parity，不进入 User / external core package
- 支撑层不能反向污染核心 skill：预览、打包、memory 规则必须先沉淀为稳定 `references/` 规则，才能影响生成链

## 生成时必须同步的文件

- 页面文件
- 样式文件
- store 文件
- 页面入口配置
- workbench `Applications`
- i18n 标签
