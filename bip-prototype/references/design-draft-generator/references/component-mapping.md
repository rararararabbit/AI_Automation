# 组件映射规则

组件映射优先覆盖需求。只有基础/高级组件组合无法表达、且同一交互组合会跨多个模板复用时，才在模板准入记录中选择 `add_composite_component`。

## 页面级映射

| 需求描述 | 优先组件 | MasterGo 优先图层 | 说明 |
| --- | --- | --- | --- |
| 查询列表、数据列表、结果集 | `SearchForm + DataTable` | 标准列表 + 表格 + 分页 + 按钮 + 表单/输入类组件 | 标准列表页组合 |
| 左树右表、组织分类列表 | `Tree`/`TreeSelect` + `SearchForm + DataTable` | 左树右表标准列表 + 树形控件/树选择 + 表格 + 分页 | 左侧树筛选，右侧查询和结果集 |
| 新增、编辑、数据录入 | `DataForm formMode="edit"` | 标准详情页主子表编辑态 + 表单 + 输入框 + 按钮 | 统一字段模型 |
| 浏览、详情、只读查看 | `DataForm formMode="browse"` | 标准详情页主子表浏览态 + 表单 + 标签 + 时间轴 | 与编辑态复用字段 |
| 主子表、明细维护 | `DataForm + EditTable` | 标准详情页主子表编辑态 + 表单 + 表格 + 数字框 + 日期 | 编辑态明细 |
| 明细浏览 | `DataForm + DataTable` | 标准详情页主子表浏览态 + 表单 + 表格 | 浏览态明细 |
| 左树右卡浏览 | `Tree` + `DataForm formMode="browse"` | 标准详情页左树右卡浏览态 + 树形控件 + 表单 | 树节点驱动的只读详情 |
| 左树右卡编辑 | `Tree` + `DataForm formMode="edit"` | 标准详情页左树右卡编辑态 + 树形控件 + 表单 | 树节点驱动的维护详情 |
| 流式详情页 | `DataForm` + 标准区块 | 标准详情页流式布局 + 栅格布局 + 表单 | 字段或区域随容器自然流动 |
| 工作台框架 | 标准框架组件 + 菜单/页签/面包屑 | 工作台框架 + 菜单 + 页签 + 面包屑 | 工作台和应用框架 |
| 作业工作台、集中作业处理 | `SearchForm + DataTable + Radio + Button` | 作业工作台 + 查询方案 + 作业快捷入口 + 表格 + 合计 + 分页 | 工作台内集中处理作业与数据，区别于仅提供导航外框的工作台框架 |
| 人员、客户、供应商、物料选择 | `RefTable` / `InputSelect` | 输入框组 + 选择框/下拉框 + 表格 | 按复杂度选择 |
| 组织、部门、项目树 | `TreeSelect` / `RefTree` / `GroupCascader` | 树选择 + 树形控件 + 级联菜单 | 树或分组级联 |
| 弹窗确认或二次录入 | `Modal` | 模态框 + 按钮 + 表单 | 不重造弹层 |
| 侧边辅助编辑 | `Drawer` 或右侧栏折叠组件 | 右侧栏折叠组件 + 表单 | 适合轻量补充信息 |
| 步骤引导 | `StepGuide` / `PageGuide` | 步骤条 + 文字提示 | 使用标准引导组件 |

## 字段级映射

| 需求字段 | DataForm inputType 或组件 | MasterGo 优先图层 | 说明 |
| --- | --- | --- | --- |
| 名称、标题、编码、文本 | `input` | 输入框 | 普通文本输入 |
| 组合文本、前后缀输入 | `inputgroup` | 输入框组 | 组合输入 |
| 数量、年龄、件数 | `number` | 数字框 | 数值输入 |
| 金额、单价、税额 | `number` | 数字框 | 右对齐，必要时格式化 |
| 描述、备注、说明 | `textarea` | 多行文本 | 通常 `colSpan: 24` |
| 日期 | `date` | 日期 | 单日期 |
| 日期范围、起止日期 | `rangepicker` | 日期 | 查询区常用 |
| 时间 | `time` | 时间 | 时间选择 |
| 状态、类型、枚举 | `select` | 选择框/下拉框 | 枚举下拉 |
| 单选 | `radiogroup` | 单选 radio | 少量互斥选项 |
| 多选 | `checkboxgroup` | 多选 checkbox | 多选项 |
| 开关、启用停用 | `switch` | 开关 | 布尔状态 |
| 组织、部门、项目 | `treeselect` / `reftree` | 树选择 / 树形控件 | 层级数据 |
| 分类、区域、层级选项 | `cascader` | 级联菜单 | 多级级联选择 |
| 客户、供应商、物料、人员 | `reftable` / `inputselect` | 输入框组 + 表格 + 选择框/下拉框 | 主数据参照 |
| 附件、文件 | `fileupload` | 上传 | 附件独占整行 |
| 图片 | `imageupload` | 上传 / 头像 | 图片上传或头像 |
| 邮箱 | `Email` | 邮箱 | TinperPro 高级表单组件 |
| 手机号 | `Mobile` | 手机号 | TinperPro 高级表单组件 |
| 电话 | `Phone` | 电话 | TinperPro 高级表单组件 |
| 评分 | `rate` | 评分 | 评分录入或展示 |
| 富文本 | `Editor` | 需查 Tinper | 组件库图层未列出时需确认 |

## 操作映射

| 操作描述 | 组件/位置 | MasterGo 优先图层 | 规则 |
| --- | --- | --- | --- |
| 新增、保存、提交 | 页面头或底部 `Button type="primary"` | 按钮 | 页面主操作 |
| 刷新、导出、打印 | 工具栏 `Button` | 按钮 / 下拉按钮 | 高频外露 |
| 删除、作废、撤回 | `Button` + `Popconfirm` | 按钮 + 气泡弹窗/模态框 | 危险操作需确认 |
| 批量审批、批量删除 | 表格工具栏 | 表格 + 按钮 | 依赖 `rowSelection` |
| 浏览、编辑、删除 | `DataTable operationItems` | 表格 + 下拉按钮 | 行操作最多外露 3 个 |
| 更多操作 | `Dropdown` / 行操作更多菜单 | 下拉按钮 / 菜单 | 低频动作收纳 |
| 加载、提交中 | `Loading` / 标准加载态 | 加载提示 | 不手写加载样式 |
| 成功、错误、警告反馈 | `Message` / `Toast` / `Notification` | 反馈提示 / 文字提示 | 使用标准反馈 |

## 导入建议

基础组件通常来自：

```tsx
import { Button, Space, Modal, Drawer, Dropdown, Popconfirm } from "@tinper/next-ui";
```

高级业务组件通常来自：

```tsx
import { SearchForm, DataTable, DataForm, EditTable, RefTable, InputSelect } from "tne-tinpernextpro-fe";
```

具体 API 必须以 MasterGo MCP 或本地组件文档为准，不确定时不要编造属性。

## MasterGo 图层索引使用提示

- 具体链接和 `layer_id` 见 `references/mastergo-source.md`。
- 页面生成优先读页面示例图层，再读涉及的组件图层。
- 如果 MCP 未返回 DSL，不要把图层内部视觉细节写成确定规则；使用本地规范并列入需确认项。

作业工作台：上述基础组件清单不能替代页面模板。必须先按 `job-workbench-template-contract.md` 选取标准变体，再复用其指标/作业入口、工具栏、数据区及底部结构；不创建自定义指标卡。
