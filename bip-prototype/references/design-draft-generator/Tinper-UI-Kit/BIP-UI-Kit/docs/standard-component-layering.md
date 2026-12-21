# 标准组件分层还原方案

## 为什么之前仍有差异

1. 页面层先行，组件层缺失  
   之前直接手写列表页、编辑页、浏览页，虽然布局接近 C1 标准单据，但按钮、输入框、表格、工具栏、底部栏、业务助手没有先逐个还原。

2. 缺少真实 CSS 来源  
   C1 页面同时依赖 YonDesign token、TinperNext CSS、元数据表单引擎、固定表格引擎、业务助手容器样式。只写本地 CSS 会遗漏很多状态与嵌套选择器。

3. DOM 结构不一致  
   标准按钮不仅是 `button`，还包含 `wui-button`、`wui-button-text-wrap`、`wui-dropdown-button-left/right`。标准表格也不是普通 `table`，而是 `meta-table`、`fixedDataTable*`、`headerName`、`textCol` 等组合。

4. 状态样式没有独立建模  
   标准单据存在草稿、开立、浏览态、编辑态、只看必填、暂存中、空态、右侧助手、底部固定工具条等状态。状态没有组件化时，页面样式容易漂移。

## 分层顺序

1. Token 层  
   颜色、字号、圆角、边框、间距、密度、页面背景。

2. 基础组件层  
   Button、DropdownButton、Input、Select、Radio、Switch、Tabs、Empty、Upload。

3. 高级组件层  
   SearchForm、DataForm、DataTable、EditTable、Toolbar、Pagination。

4. 单据区块层  
   筛选区、展开数据区、列表工具栏、元数据表格、单据头、附件区、明细区、底部保存栏、业务助手。

5. 页面模板层  
   标准列表页、表单浏览态、表单编辑态。

## 当前已落地

- `index.html` 引入 YonDesign token 和 TinperNext CSS。
- `#standard` 标准组件区已改为 React 真实运行态挂载点。
- `#components` 组件库区也已改为 React 真实组件预览优先，静态 HTML 只作为 `assets/app.js` 的 fallback。
- `src/main.tsx` 按 YonDesign 示例直接引入 `@tinper/next-ui` 与 `tne-tinpernextpro-fe`。
- `src/main.tsx` 显式引入 `@tinper/next-ui/dist/tinper-next.css` 与 `tne-tinpernextpro-fe/dist/styles.css`，避免只靠远程 CSS 或本地 fallback。
- `src/standard-runtime.css` 只负责运行态容器、tabs、演示舞台，不替代组件内部样式。
- `package.json`、`vite.config.ts`、`tsconfig.json` 已补齐，支持 Vite 启动。

## 与 YonDesign 示例的对照结论

> 参考对象：基础组件 `https://yondesign.yonyoucloud.com/website/#/detail/start`，高级组件 `https://yondesign.yonyoucloud.com/website/#/pro/start`，以及 C1 云领集团标准销售订单列表页、编辑态。

| 层级 | UI Kit 当前状态 | 是否一致 | 原因 |
| --- | --- | --- | --- |
| Token | 继续引入 YonDesign token CSS 与 TinperNext CSS | 待运行验证 | 需要在 Vite 运行态下核对 token 覆盖顺序 |
| Button | 由 `@tinper/next-ui` 的 `Button` 渲染 | 真实组件 | 样式由组件包与官方 CSS 决定 |
| Input/Radio/Switch | 由 `DataForm.Item`、`SearchForm.Item` 与 `Radio` 间接渲染 | 真实组件 | 需运行后核对不同状态 |
| SearchForm | 由 `tne-tinpernextpro-fe` 的 `SearchForm` 渲染 | 真实组件 | 已按官方 submitter 示例接入 |
| DataForm | 由 `tne-tinpernextpro-fe` 的 `DataForm` 渲染 | 真实组件 | 已按官方基础数据表单示例接入 |
| DataTable | 由 `tne-tinpernextpro-fe` 的 `DataTable` 渲染 | 真实组件 | 已按官方 Column 示例接入 |
| EditTable | 仅模拟明细表工具条与可编辑单元格 | 不一致 | 未接入 EditTable 的编辑、校验、行操作、批改、二维表能力 |
| PageGuide/StepGuide | 由 `tne-tinpernextpro-fe` 的 `PageGuide`、`StepGuide` 渲染 | 真实组件 | 已按官方 show/data/callBack 示例接入 |
| 标准单据列表页 | 已模拟筛选区、展开数据区、工具栏、表格空态 | 页面近似 | 真实页面由元数据容器、权限、工具栏引擎、表格引擎共同生成 |
| 标准单据编辑态 | 已模拟单据头、表单、附件、明细、底部栏、业务助手 | 页面近似 | 真实编辑态包含元数据运行时、暂存、校验、右侧业务组件联动 |

## 重要判断

当前 `#standard` 已从“标准 DOM/class 标本库”升级为 React 运行态入口：

- 工程入口：`src/main.tsx`
- 基础组件包：`@tinper/next-ui`
- 高级组件包：`tne-tinpernextpro-fe`
- 全局配置：`ProConfigProvider`
- 已接入真实组件：`SearchForm`、`DataForm`、`DataTable`、`PageGuide`、`StepGuide`

需要注意：`tne-tinpernextpro-fe` 是用友内部二方包，参考文档推荐通过 TNS 或 `ynpm` 获取。只有依赖安装成功并由 Vite 启动后，`#standard` 才是可验证的真实组件运行效果；如果仍用静态 HTTP 服务打开，只能看到页面外壳，不能编译 TSX 与 React 组件。

当前运行阻塞点已处理：工程已从 Vite 8 降到 Vite 5.4.21，避免依赖 `@rolldown/binding-darwin-x64` 原生包；同时通过 Vite 插件补齐 `tne-tinpernextpro-fe` lib 产物所需的 `@babel/runtime-corejs3` 虚拟模块。

本地启动命令：

```bash
cd BIP-UI-Kit
ynpm install
ynpm run dev
```

访问：

```text
http://127.0.0.1:5173/#standard
```

若要让 Starter 与 Showcase 也达到完全一致，还需要继续把页面模板从静态 HTML/CSS 升级为真实 React 工程，并安装/接入：

- `@tinper/next-ui`
- `tne-tinpernextpro-fe`
- YonDesign token
- C1 单据所用元数据/固定表格运行时，或至少以真实 `DataForm`、`SearchForm`、`DataTable`、`EditTable` 组件替代静态 DOM

## 后续推进规则

每次调整页面模板前，先在 `#standard` 区用真实组件补齐对应运行态；组件运行态验证后，再组合到 Starter 与 Showcase。
