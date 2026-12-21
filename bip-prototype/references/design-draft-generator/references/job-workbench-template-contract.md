# 作业工作台标准模板契约

作业工作台没有 MasterGo 绑定。来源固定为 BIP-UI-Kit 设计系统目录当前展示的四个标准模板；不查询、填写或猜测其 MasterGo fileId/pageId/layerId，也不输出“需人工对照 MasterGo 校准”。其他页面类型仍遵循各自来源规则。

| 变体 | 设计系统路由 | React 挂载点（runtime index.html） | React 模板 |
| --- | --- | --- | --- |
| 右侧智能区 | `#template-job-workbench` | `templateJobWorkbenchPreview` | `JobWorkbenchTemplatePage`，`variant="assistant"` |
| 通栏作业 | `#template-job-workbench-full-width` | `templateJobWorkbenchFullWidthPreview` | `JobWorkbenchFullWidthTemplatePage` / `variant="fullWidth"` |
| 数据分析通栏 | `#template-job-workbench-analysis` | `templateJobWorkbenchAnalysisPreview` | `JobWorkbenchAnalysisTemplatePage` / `variant="analysis"` |

| 分组汇总分析 | `#template-job-workbench-reconciliation` | `templateJobWorkbenchReconciliationPreview` | `JobWorkbenchReconciliationTemplatePage`，`variant="reconciliation"` |

只有需求包含智能辅助区时选择右侧智能区；以订单处理、数量入口和表格为主且无智能区时选择通栏作业；需要标准分析指标区域时选择数据分析通栏。不要因为“指标卡”三个字自行创建一套卡片。

## 生成方式

0. 数据区（指标区）详细设计规则以同目录 `workbench-rules.md` 为唯一详细来源，机器可读规格见 `job-workbench-templates.json`。其中数据区布局按总指标数自动切换：**≤7 个横向（label 左、值右），>7 个上下布局（label 上、值下）**；判定逻辑必须显式写在页面源码中。
1. 进入方案产出时读取所选标准 React 路由实际 DOM/截图和 `src/ListTemplatePages.tsx` 对应变体，以及 `src/standard-runtime.css` 的 `.bip-job-workbench-*` 样式。模板来源由 `index.html` 挂载点、`src/main.tsx` 路由和当前 React/CSS 源码共同校验；不依赖旧独立 HTML 或旧 manifest；不能以旧缓存或过往 QA 代替当前参考。
2. 从对应 React 模板提取并复用区域结构到项目页面，以真实 `SearchForm`、`DataTable`、`Button` 等组件实现。保留标准查询、作业入口/分析指标、工具栏、数据、汇总/分页区域的视觉结构，按已确认需求替换字段、分组、数量和事件。标准模板中的示例业务名称和演示数量不是生成约束。
3. `StandardWorkbenchShell` 只负责公共导航。仅套用外框后手写业务区不能视为标准工作台。不得用自定义按钮卡片或其他模板的 `metric-grid`、`template-data-card`、`status-tag` 拼装替代标准作业区域；这些类是否出现在打包 JS 中不能证明它们在当前页实际渲染。
4. 标准区域已覆盖的布局、字重、颜色、间距、图标和交互状态沿用标准源码与样式。用户要求的业务点击筛选、状态计数、批量动作等由页面数据模型驱动，不通过改造标准样式实现。
5. 如果项目运行态仍只有旧单一模板、缺失变体或与当前标准源码不一致，先按现有运行态差异合并流程更新；保留项目业务源码及加固后的导航。不能用自定义样式补齐来源缺口，也不能强制覆盖整个 runtime。

## 验收证据

- 生成前执行 runtime `node scripts/validate-job-workbench-operation-entry.mjs`。失败时先修复模板来源；不得降级为旧 MasterGo 入口带。
- 在项目 `.bip-design/reports/` 记录所选变体、模板源码相对路径及 SHA256、生成页源码位置，以及每个区域对应的标准源码/实际组件。该记录与页面源码共同审查，不能单凭记录声明通过。
- 生成后对比标准参考和实际业务页的 DOM/截图，重点检查指标/入口分组、工具栏、表格和固定底部。数据和业务文案可以不同；区域外观、层级与布局必须有对照证据。
- 外框、源码、构建、导出与业务区视觉是独立检查项。无浏览器条件时，视觉检查记为 `skipped`，不能声称与标准模板完全一致。无需为修复既有偏差再次要求用户选择“标准版/自定义版”。
