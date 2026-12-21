# 组件内部交互验收清单

> 以下是历史组件回归记录，包含已外置的模板和旧候选；不直接把历史通过项当作当前原始附件能力完全一致。

本轮范围为 15 个公开模板实际使用的组件入口和内部状态；`TreeListRecipePilot` 已按用户后续要求纳入公开构建和行为验收，但因无可运行原版，不宣称原版像素签核。`WorkbenchFramePurchaseOrderDemo` 的私有 `PurchaseOrderList` iframe 已纳入工作台行为验收，但不作为独立公开模板。行为与视觉分别验收；行为 43/43 已通过，严格像素对照仍未签核。

|组件|需实际操作的状态|结果断言|行为|视觉|
|---|---|---|---|---|
|Button/ButtonGroup|点击主次按钮、展开分组菜单、hover/focus/disabled|真实动作或导航；禁用不触发；菜单动作不重复执行|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|Tag|移除查询条件、操作后状态更新|查询结果/总数同步；标签文本与颜色同步|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|Empty/Icon|空查询结果、图标按钮触发|空态白底；图标可访问名称和实际动作相符|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|Input/Checkbox/Radio|输入、清空、键盘、单选/多选/半选|值和选中状态正确；禁用不可编辑；原样式状态一致|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|Tabs|鼠标、方向键、返回原页签|活动指示器与内容一致；切换不丢输入或行选择|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|Collapse|收起再展开、嵌套分组|内容可见性与箭头同步；数据保留|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|Dropdown/Menu|展开、选项、外部点击、Escape、键盘|浮层不裁剪；动作只执行一次；关闭后焦点归还|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|Modal|确定、取消、关闭、Escape、校验失败、重复打开|确认只提交一次；取消无副作用；焦点约束与恢复；失败不关闭|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|Message|成功/预警触发、自动消失、手动关闭|顶部位置、图标/颜色/文案准确；不重复堆叠|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|Switch/Pagination|切换、页码、首尾页、条数、跳页、空态边界|实际结果分页；总数/汇总同步；边界禁用|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|Tree|编码/名称搜索、展开、节点切换、清空搜索|高亮与父子节点可见性正确；右表/详情联动|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|TreeListRecipePilot|树搜索、展开/收起、节点选择、查询叠加、表格筛选、选择/只看已选、卡片切换、新增弹窗、左树折叠、窄屏规则/列表切换|树节点筛选与查询条件共同生效；表格和弹层状态可恢复；窄屏切换写入页面状态|通过：`interactions-after-scheme-close-polish-final/report.json`|无原版运行页，不能做原版像素签核；行为证据在最新 43/43 报告中通过，后续仅做规范化视觉检查|
|DataTable|排序循环、筛选/清除、定位、锁列/解锁、列设置、翻页/跨页选择/清空、卡片切换、StandardList 行操作编辑/复制/更多/删除确认|行数据、汇总和选择模型一致；各浮层视觉单独对照|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|SearchForm|查询/即时查询、重置、条件移除、方案切换|条件与结果同源；默认值恢复；分页回第一页|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|DataForm|字段编辑、选择、只读、必填/数值校验、取消/保存|错误就近显示；无效值阻断；保存后浏览态正确回填|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|EditTable|单元格编辑、选项、增行/插行、删除确认/取消、跨tab、合计|只影响当前tab；无效单元格阻断；明细保存后可读回|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|高级查询/方案编辑器|展开、条件组合过滤（字段×操作符×值，且/或依次组合、半开区间）、普通方案新增/重名/切换/删除/取消/刷新|E01只豁免复杂规则编辑功能；展开后的视觉仍须对照|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|业务辅助面板/卡片/审批|面板展开收起、3页签、卡片展开和局部动作|不遮挡主内容；状态/对象跟随；服务外能力明确登记|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|布局/工作台页签|拖拽、折叠、模式切换、对象联动、开页/复用/关闭/首页|布局状态持久化；同对象数据不丢；无框架嵌套|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|
|页面动作/数据导入导出|新增/编辑/复制/删除、草稿、保存、新增下一单、导入合法/非法文件、导出后重载|确认/取消闭环；数据与UI同步；离线失败可见；不执行mock中的HTML/JS|通过：`interactions-after-scheme-close-polish-final/report.json`|未签核：严格 RGBA 仍失败，见 `list-after-row-action-polish-final` / `component-states-after-scheme-close-polish-final`|

E01 仅豁免复杂筛选规则编辑功能，不豁免展开面板的像素对照。E08 源分页缺陷由用户明确允许修复。E09 记录 `TreeListRecipePilot` 已从 schema-only 补成可运行页，但无原版像素对照。证据索引由 `interaction-matrix.json` 管理。
