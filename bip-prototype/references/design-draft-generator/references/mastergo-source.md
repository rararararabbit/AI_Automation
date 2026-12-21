# MasterGo 规范来源

## 权威文件

- 文件名：《BIP Web 端组件库》
- 链接：`https://mastergo.com/goto/T6R7mkYF?page_id=21:92403&file=159656496038233`
- `page_id`: `21:92403`
- `file`: `159656496038233`
- 文件 ID：`159656496038233`

## 读取策略

生成 BIP 标准界面前，优先使用已配置的 MasterGo MCP 读取此文件中的：

- 设计变量和基础 token。
- BIP Web 端组件规范。
- 页面模板、标准布局和示例页面。
- 组件状态、尺寸、间距、对齐和交互说明。

当前 skill 不写死 MCP server name 或 URL。运行环境若提供 MasterGo MCP，应按环境实际资源名读取。

读取时按任务相关性选择少量图层：

1. 先读取最匹配的页面示例图层。
2. 再读取页面中涉及的基础组件或 TinperPro 高级组件图层。
3. 不要一次性读取全部链接，避免上下文过载和 MCP 超时。
4. 若 MCP 工具列表中没有 MasterGo 资源，或 MasterGo MCP 权限审批超时/不可读，使用本地 references，并在输出中说明“未读取到实时 MasterGo DSL，已按本地缓存规范生成，建议人工对照 MasterGo 校准”。

## 外链限制

此 MasterGo 链接在无登录态或无协作权限的普通 HTTP 请求下可能不可读。此前只读请求返回 `404`，因此不能把外链当作稳定的离线文档源。

## Tinper 基础组件图层索引

| 组件 | page_id | layer_id | MasterGo 链接 |
| --- | --- | --- | --- |
| 按钮 | `21:92403` | `1180:336701` | `https://mastergo.com/goto/T6Up1zJ7?page_id=21:92403&layer_id=1180:336701&file=159656496038233` |
| 栅格布局 | `1244:219335` | `1292:154659` | `https://mastergo.com/goto/T6UsmmzX?page_id=1244:219335&layer_id=1292:154659&file=159656496038233` |
| 右侧栏折叠组件 | `1244:219335` | `1244:219440` | `https://mastergo.com/goto/T6Uvpyln?page_id=1244:219335&layer_id=1244:219440&file=159656496038233` |
| 级联菜单 | `21:92836` | `1244:152225` | `https://mastergo.com/goto/T6UwxWUY?page_id=21:92836&layer_id=1244:152225&file=159656496038233` |
| 多选 checkbox | `21:92836` | `1244:159387` | `https://mastergo.com/goto/T6UxTxQH?page_id=21:92836&layer_id=1244:159387&file=159656496038233` |
| 日期 | `21:92836` | `1244:162135` | `https://mastergo.com/goto/T6UyT8Ph?page_id=21:92836&layer_id=1244:162135&file=159656496038233` |
| 表单 | `21:92836` | `1244:171278` | `https://mastergo.com/goto/T6UzwJT1?page_id=21:92836&layer_id=1244:171278&file=159656496038233` |
| 输入框 | `21:92836` | `1244:172579` | `https://mastergo.com/goto/T6UAj8vM?page_id=21:92836&layer_id=1244:172579&file=159656496038233` |
| 输入框组 | `21:92836` | `1244:173011` | `https://mastergo.com/goto/T6UB18lF?page_id=21:92836&layer_id=1244:173011&file=159656496038233` |
| 多行文本 | `21:92836` | `1244:174518` | `https://mastergo.com/goto/T6UC9wU5?page_id=21:92836&layer_id=1244:174518&file=159656496038233` |
| 数字框 | `21:92836` | `1244:175958` | `https://mastergo.com/goto/T6UCIJbC?page_id=21:92836&layer_id=1244:175958&file=159656496038233` |
| 单选 radio | `21:92836` | `1244:176751` | `https://mastergo.com/goto/T6UDqJ2g?page_id=21:92836&layer_id=1244:176751&file=159656496038233` |
| 评分 | `21:92836` | `1244:177165` | `https://mastergo.com/goto/T6UE8ISw?page_id=21:92836&layer_id=1244:177165&file=159656496038233` |
| 选择框/下拉框 | `21:92836` | `1244:179777` | `https://mastergo.com/goto/T6UEMjVP?page_id=21:92836&layer_id=1244:179777&file=159656496038233` |
| 开关 | `21:92836` | `1244:180913` | `https://mastergo.com/goto/T6UFUIuj?page_id=21:92836&layer_id=1244:180913&file=159656496038233` |
| 时间 | `21:92836` | `1244:182265` | `https://mastergo.com/goto/T6UGyjyi?page_id=21:92836&layer_id=1244:182265&file=159656496038233` |
| 穿梭框 | `21:92836` | `1244:183501` | `https://mastergo.com/goto/T6UHPvFl?page_id=21:92836&layer_id=1244:183501&file=159656496038233` |
| 树选择 | `21:92836` | `1490:93182` | `https://mastergo.com/goto/T6UIoHVR?page_id=21:92836&layer_id=1490:93182&file=159656496038233` |
| 上传 | `21:92836` | `1244:183568` | `https://mastergo.com/goto/T6UJb6y6?page_id=21:92836&layer_id=1244:183568&file=159656496038233` |
| 头像 | `21:92861` | `1244:183809` | `https://mastergo.com/goto/T6UKFv1v?page_id=21:92861&layer_id=1244:183809&file=159656496038233` |
| 标记 | `21:92861` | `1244:184018` | `https://mastergo.com/goto/T6ULNTzu?page_id=21:92861&layer_id=1244:184018&file=159656496038233` |
| 日历 | `21:92861` | `1244:184163` | `https://mastergo.com/goto/T6UMn5Q4?page_id=21:92861&layer_id=1244:184163&file=159656496038233` |
| 折叠组件 | `21:92861` | `1244:184546` | `https://mastergo.com/goto/T6UNdTgd?page_id=21:92861&layer_id=1244:184546&file=159656496038233` |
| 进度条 | `21:92861` | `1244:185337` | `https://mastergo.com/goto/T6UO95sz?page_id=21:92861&layer_id=1244:185337&file=159656496038233` |
| 表格 | `21:92861` | `1244:194607` | `https://mastergo.com/goto/T6UOZSS5?page_id=21:92861&layer_id=1244:194607&file=159656496038233` |
| 标签 | `21:92861` | `1244:198606` | `https://mastergo.com/goto/T6UPz59I?page_id=21:92861&layer_id=1244:198606&file=159656496038233` |
| 时间轴 | `21:92861` | `1244:198870` | `https://mastergo.com/goto/T6UQ3SEx?page_id=21:92861&layer_id=1244:198870&file=159656496038233` |
| 树形控件 | `21:92861` | `1244:202775` | `https://mastergo.com/goto/T6UQLSuK?page_id=21:92861&layer_id=1244:202775&file=159656496038233` |
| 锚点定位 | `21:92846` | `1180:409176` | `https://mastergo.com/goto/T6USCgTX?page_id=21:92846&layer_id=1180:409176&file=159656496038233` |
| 回到顶部 | `21:92846` | `1244:203554` | `https://mastergo.com/goto/T6UTfRYx?page_id=21:92846&layer_id=1244:203554&file=159656496038233` |
| 面包屑 | `21:92846` | `1244:203753` | `https://mastergo.com/goto/T6UU2gBi?page_id=21:92846&layer_id=1244:203753&file=159656496038233` |
| 下拉按钮 | `21:92846` | `1244:203952` | `https://mastergo.com/goto/T6UUKgrQ?page_id=21:92846&layer_id=1244:203952&file=159656496038233` |
| 菜单 | `21:92846` | `1244:204389` | `https://mastergo.com/goto/T6UVwF4q?page_id=21:92846&layer_id=1244:204389&file=159656496038233` |
| 分页 | `21:92846` | `1244:204847` | `https://mastergo.com/goto/T6UW5Rlo?page_id=21:92846&layer_id=1244:204847&file=159656496038233` |
| 步骤条 | `21:92846` | `1244:205455` | `https://mastergo.com/goto/T6UWNRbA?page_id=21:92846&layer_id=1244:205455&file=159656496038233` |
| 页签 | `21:92846` | `1244:206040` | `https://mastergo.com/goto/T6UXvR20?page_id=21:92846&layer_id=1244:206040&file=159656496038233` |
| 反馈提示 | `1180:348864` | `1180:414305` | `https://mastergo.com/goto/T6V04fgo?page_id=1180:348864&layer_id=1180:414305&file=159656496038233` |
| 模态框 | `1180:348864` | `1244:214541` | `https://mastergo.com/goto/T6V1cDOA?page_id=1180:348864&layer_id=1244:214541&file=159656496038233` |
| 气泡弹窗 | `1180:348864` | `1244:215290` | `https://mastergo.com/goto/T6V2tPVF?page_id=1180:348864&layer_id=1244:215290&file=159656496038233` |
| 加载提示 | `1180:348864` | `1244:215826` | `https://mastergo.com/goto/T6V3tqUN?page_id=1180:348864&layer_id=1244:215826&file=159656496038233` |
| 文字提示 | `1180:348864` | `1244:216059` | `https://mastergo.com/goto/T6V4bqLg?page_id=1180:348864&layer_id=1244:216059&file=159656496038233` |

## TinperPro 高级组件图层索引

| 组件 | page_id | layer_id | MasterGo 链接 |
| --- | --- | --- | --- |
| 邮箱 | `21:92830` | `2213:018792` | `https://mastergo.com/goto/T6V7F1cR?page_id=21:92830&layer_id=2213:018792&file=159656496038233` |
| 手机号 | `21:92830` | `1777:013719` | `https://mastergo.com/goto/T6V8J0Yq?page_id=21:92830&layer_id=1777:013719&file=159656496038233` |
| 电话 | `21:92830` | `2213:019432` | `https://mastergo.com/goto/T6V9idfZ?page_id=21:92830&layer_id=2213:019432&file=159656496038233` |

## 页面示例图层索引

| 页面示例 | page_id | layer_id | MasterGo 链接 |
| --- | --- | --- | --- |
| 工作台框架 | `89:85825` | `647:031656` | `https://mastergo.com/goto/T6VbV0iT?page_id=89:85825&layer_id=647:031656&file=159656496038233` |
| 作业工作台 | 不适用 | 不适用 | 无 MasterGo 绑定；使用 `job-workbench-template-contract.md` 指定的设计系统标准模板 |
| 标准列表 | `89:88184` | `np1190:162295` | `https://mastergo.com/goto/T6VfToiL?page_id=89:88184&layer_id=np1190:162295&file=159656496038233` |
| 左树右表标准列表 | `89:88184` | `np1190:161225` | `https://mastergo.com/goto/T6VgKbHy?page_id=89:88184&layer_id=np1190:161225&file=159656496038233` |
| 标准详情页主子表浏览态 | `89:88185` | `941:231567` | `https://mastergo.com/goto/T6Vkvnjz?page_id=89:88185&layer_id=941:231567&file=159656496038233` |
| 标准详情页主子表编辑态 | `89:88185` | `941:226712` | `https://mastergo.com/goto/T6VlDLQY?page_id=89:88185&layer_id=941:226712&file=159656496038233` |
| 标准详情页左树右卡浏览态 | `89:88185` | `941:285522` | `https://mastergo.com/goto/T6Vncz6v?page_id=89:88185&layer_id=941:285522&file=159656496038233` |
| 标准详情页左树右卡编辑态 | `89:88185` | `941:354377` | `https://mastergo.com/goto/T6VnYXJY?page_id=89:88185&layer_id=941:354377&file=159656496038233` |
| 标准详情页流式布局 | `89:88185` | `941:242296` | `https://mastergo.com/goto/T6VpC9Ln?page_id=89:88185&layer_id=941:242296&file=159656496038233` |

## 更新规则

- 新模板提案必须先填写 `docs/template-intake.md` 定义的准入记录；`mastergo_sources` 只登记实际读取或已有可信索引的图层。
- 如果后续通过 MCP、PDF、图片、标注导出获得真实组件库内容，应把关键页面模板和变量说明补充到本 skill 的 references。
- MasterGo 与本地 references 冲突时，以 MasterGo 中的最新规范为准。
- 不得根据截图主观改写基础变量数值；只能记录组件库中明确给出的变量。
- 不得把 MasterGo 图层中尚未读取到的内容写成确定规则。
