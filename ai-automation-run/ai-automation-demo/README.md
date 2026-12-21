# AI 自动化演示原型（AI 工作流节点）

本地演示原型：纯静态 HTML + CSS + 原生 JS，0 远程资源、0 fetch，浏览器直接打开即可操作。数据全部为假数据。

## 怎么打开

| 入口 | 打开后看到什么 |
| --- | --- |
| `ai-workflow-demo.html` | 单文件版，**打开即「AI 工作流」节点**（推荐演示用） |
| `workbench-demo.html` | 单文件版，完整「AI 自动化工作台」，默认落在首页；地址后加 `?deliveryPage=AIWorkflow` 可直达节点 |
| `delivery/index.html` | 多文件版工作台外壳（需通过本地静态服务打开） |
| `delivery/AIWorkflow.html?embedded=1` | 多文件版里单独打开「AI 工作流」页面文件 |

单文件版不依赖任何外部文件，双击即可；多文件版请在项目根目录起一个静态服务，例如
`python3 -m http.server 8794`，然后访问 `http://127.0.0.1:8794/delivery/index.html?deliveryPage=AIWorkflow`。

## 页面清单（delivery/）

- `index.html` / `AutomationHome.html`：工作台外壳与首页
- `AIWorkflow.html`：AI 工作流（本次新增节点）
- `AutomationFlowList.html`、`AutomationFlowEdit.html`、`AutomationFlowDetail.html`：自动化流程
- `AutomationRunList.html`、`RunLogDetail.html`：运行记录与日志详情
- `catalog.html`：页面目录

## 「AI 工作流」页可以演示什么

- **首屏是欢迎页（空状态）**：一句话描述业务规则，四个示例 chip 可一键填充，「开始生成」进入新建流程
- **「我的自动化」列表**：四种状态（已发布 / 草稿 / 异常 / 运行中，运行中有进度条）、状态筛选、搜索与「没有匹配的自动化」空态；每行可「AI 设计 / 流程预览 / 运行日志」
- **新建流程四段对话**：澄清触发时机（三选一）→ 配置摘要 → 试运行 → 发布上线
- 列表行或「AI 设计」进入编辑器后：顶部切换 Editor / Executions / Evaluations，流程下拉切换不同流程；编辑器左上角「我的自动化」回到列表，「首页」返回工作台首页
- 左栏流程结构、中间节点画布、右栏（AI 助手 / 节点配置 / 测试）三栏联动，点日志行或结构项可「定位」到节点
- AI 助手可直接加节点、回答「为什么不能发布」，加完可撤销
- 底部测试抽屉含仿真记录；发布门禁未通过时会阻断并给出原因

## 说明

- 需求与来源见 `docs/requirements.md`、`docs/真实上下文-出处.md`。
- 「AI 工作流」页是按 BIP 页面框架与 tinper 组件风格做的自定义实现，不是引擎内置页型。
- 原型会写入浏览器本地存储来保存草稿与偏好；在不允许本地存储的环境（如部分内嵌预览）会提示改用独立预览地址。
