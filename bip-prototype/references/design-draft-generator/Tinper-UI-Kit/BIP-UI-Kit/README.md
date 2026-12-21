# BIP UI Kit

BIP UI Kit 是一套面向 BIP 企业级业务系统的设计系统网站与工程参考。

它基于 `Tinper-UI-Kit/references` 中的组件源码与文档整理，覆盖：

- 真实组件 API 与使用方式索引
- 统一主题、密度、圆角、卡片、表格、表单等视觉基础
- 面向业务页面的复合组件规则
- AI 组页面、选组件、写模板的使用规则
- Starter 起步模板
- 可交互 Showcase

运行态只保留通用组件与标准页面模板，不内置任何历史业务页面实例；不提供“生成页面实例”入口。新页面仅在当前项目运行态中构建和导出，不写回共享设计系统。

## 预览

标准页面模板必须通过 Vite 运行，不能直接打开静态 `index.html`。Vite 会把 Tinper 源码组件样式、`tne-tinpernextpro-fe` 样式和本工程的 `src/standard-runtime.css` 一起加载，避免打包到其他电脑后丢失标准页面样式。

```bash
ynpm install
ynpm run dev:design
```

默认入口为：

```text
http://localhost:5173/?preview=design#template-tree-list
```

如需预览构建产物：

```bash
ynpm run preview:design
```

如果目标机器的 `5173` 端口已被占用，可以显式指定端口：

```bash
PORT=5174 ynpm run dev:design
PORT=5174 ynpm run preview:design
```

`#template-tree-list`、`#template-standard-list`、`#template-master-detail-edit`、`#template-master-detail-browse`、`#template-tree-card`、`#template-flow-detail` 直接按 YonDesign 示例引入 `@tinper/next-ui` 与 `tne-tinpernextpro-fe`，渲染 `SearchForm`、`DataForm`、`DataTable`、`Button`、`Select`、`Tag` 等真实组件。由于 `tne-tinpernextpro-fe` 是用友内部二方包，依赖需要通过 TNS 或 `ynpm` 获取。

分发到其他电脑时，请携带完整 `BIP-UI-Kit` 工程并在目标机器执行 `ynpm install && ynpm run build`。如果目标机器无法安装内部依赖，需要同时分发已经构建好的 `dist/`，并用 `ynpm run preview:design` 或等价静态服务预览。

跨电脑样式一致性依赖以下约束：

- 不直接打开源代码目录里的 `index.html`，统一通过 Vite dev/preview 服务访问。
- 不依赖外部 CDN 样式；Tinper 基础样式来自 `@tinper/next-ui/dist/tinper-next.css`，Pro 组件样式来自 `tne-tinpernextpro-fe/dist/styles.css`，标准模板补充样式来自 `src/standard-runtime.css`。
- `package.json` 中 `@tinper/next-ui`、`tne-tinpernextpro-fe`、`react`、`react-dom` 版本需要保持一致。
- 默认模板入口始终为 `/?preview=design#template-tree-list`，避免切换机器后打开到组件索引页或静态说明页。

## 目录

```text
BIP-UI-Kit/
  package.json
  vite.config.ts
  tsconfig.json
  index.html
  assets/
    styles.css
    app.js
  src/
    main.tsx
    standard-runtime.css
  docs/
    component-usage.md
    ai-rules.md
  starter/
    README.md
    templates/
      StandardListPage.tsx
      FormBrowsePage.tsx
      FormEditPage.tsx
  showcase/
    README.md
```
