# 组件使用摘要

> 组件 API 和 Demo 来源：`references` 目录。设计规范参考：[YonDesign 设计规范](https://yondesign.yonyoucloud.com/homepage/#/designlang)。

## SearchForm

用于列表页查询区域，继承 DataForm。

关键能力：
- `defaultCollapsed`、`collapsedNumber` 控制查询条件折叠，**默认折叠一行**（⭐️设计规范）。
- `showSelected` 展示已选查询条件。
- `instant` 开启实时搜索。
- `submitter` 控制查询、重置、自定义操作区。
- `SearchForm.Item` 继承 `DataForm.Item`，额外支持 `compareLogic`、`selectedRender`、`selectClosable`。

## DataTable

用于业务数据列表，继承基础 Table。

关键能力：
- `showModeSwitch` 表格/卡片模式切换。
- `searchContent` 挂载自定义查询区域。
- `renderToolBar` 自定义工具栏。
- **`request`、`pagination` 支持远程分页，默认 10 条/页**（⭐️YonDesign 规范）。
- `operationItems`、`operationClick`、`operationTypeProps` 管理行操作（**maxCount 默认 3** ⭐️）。
- `isSingleFind`、`isDragColumn`、`isFilterColumn`、`isSort` 提供高阶表格能力（**⭐️列设置必须开启**）。
- `fillSpace` 表格高度自适应（**⭐️默认开启**）。
- `showRowNum` 序号列（列表页通常不显示 ⭐️）。
- `rowSelection` 行选择，支持单选/多选，底部已选过滤默认显示。

**YonDesign 表格列规范**：
- **列宽必须预置合理宽度**，不能所有列同宽。
- **列锁定**：固定前几列（编码、名称），`column.fixed: 'left'`。
- **对齐方式**：文字左对齐、数值右对齐、序号居中。
- **可穿透**：参照类字段、单号类字段配置为可点击链接。
- **数据汇总**：业务单据建议配置合计区和小计区。

## DataForm

用于业务表单，继承基础 Form。

关键能力：
- `formMode="edit" | "browse"` 统一编辑态和浏览态（⭐️设计规范要求一致字段结构）。
- `formLayout="auto" | number` 支持自动或固定列布局（**默认 auto，3-4 列** ⭐️）。
- `requiredKeys`、`disabledKeys`、`hiddenKeys`、`invisibleKeys` 管理字段状态。
- `labelWidth` 控制标签宽度。
- `DataForm.Item` 使用 `inputType` 描述控件类型。

常用 `inputType`：
- `input`、`number`、`textarea`、`search`
- `select`、`cascader`、`radiogroup`、`checkboxgroup`
- `date`、`time`、`rangepicker`
- `switch`、`treeselect`、`imageupload`
- `reftree`、`reftable`、`reftabletree`
- `custom`

**YonDesign 表单规范**：
- 长文本 `textarea`、附件 `upload`、明细表独占整行（`colSpan: 24`）。
- 顶部面包屑 + 标题 + 主操作，查询区不承担页面标题职责。
- 底部固定操作区（保存、取消、保存并新增等）。

## Button

用于业务动作。

关键能力：
- `type`: `primary`、`ghost`、`dashed`、`link`、`text`、`default`
- `size`: `lg`、`md`、`sm`
- `danger`、`loading`、`disabled`
- `icon`
- **`fieldid`**（⭐️必须设置）

**YonDesign 按钮规范**：
- SplitButton：主操作 + 下拉展开（新增、提交、审核等）。
- 工具栏按钮组优先级：主操作(primary) → 高频操作(default) → 低频动作(更多下拉)。

## PageGuide

用于页面级能力升级说明，采用轮播式引导。

关键能力：
- `show` 控制展示状态。
- `data.title` 设置引导标题。
- `data.guideList` 设置每页的 `desc` 与 `img`。
- `gapTime` 设置滚动间隔。
- `callBack` 在步骤完成后关闭或执行业务回调。

## StepGuide

用于定位页面元素的步骤引导。

关键能力：
- `data` 为步骤数组。
- `el` 使用选择器定位目标元素。
- `title`、`content` 设置浮层内容。
- `direction` 控制浮层方向。
- `crossPage` 支持跨页面引导。
- `index` 支持当前步骤受控。

## ProConfigProvider / ConfigProvider

用于通用配置。

关键能力：
- `locale`、`pack`、`groupCode` 管理多语。
- `layout` 控制表单布局，中文语系默认 horizontal，其他语系可使用 vertical。
- `size` 统一组件密度。
- `readOnly`、`disabled`、`bordered` 控制表单与输入类组件全局状态。
- `table` 可设置 Table 组件通用属性。

## 参照组件

常见档案参照：
- `RefTable` — 表格参照，用于供应商、客户、物料等。
- `RefTree` — 树参照，用于组织、项目等树形数据。
- `InputSelect` — 轻量下拉搜索选择。
- `GroupCascader` — 分组级联选择。
