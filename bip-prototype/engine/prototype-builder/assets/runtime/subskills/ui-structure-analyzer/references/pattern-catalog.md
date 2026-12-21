# 页面模式目录

此表仅描述PC结构；脚本以随包manifest为实际目录。正式v2支持标准列表/浏览/编辑及流式/布局切换详情、左树右表、标准工作台；宿主通过frame配置，其余条目只作参考演示，不能承诺对应新业务已支持。

三层判定顺序：**有无工作台壳 → 左侧结构 → 主区域形态**

## 第一层：有没有工作台壳

信号词：顶栏 / logo / 用户头像 / 一级导航 / 二级菜单 / 页签 / 全局搜索

有壳时优先选：
- `WorkbenchPreviewFrame`
- `DocumentPreviewFrame`

## 第二层：左侧是什么结构

| 左侧 | 模式 | 模板 |
|---|---|---|
| 分类树 / 组织树 / 权限树 | tree-list 或 tree-detail | `TreeListRecipePilot` / `DepartmentTreeDetailTinperTemplate` |
| 单据列表 / 带状态色 | records | `SalesOrderLeftListDetailDryRun` |
| 无左侧结构 | 看主区域 | — |

## 第三层：主区域形态

| 主区域 | 模式 | 模板 |
|---|---|---|
| 表格 + 分页 | list | `StandardListTinperTemplate` |
| 表单 + 保存 | edit | `DetailPageTinperTemplateEdit` |
| 分组 + 页签 + 审计 | detail | `DetailPageTinperTemplate` |
| 锚点长页 | flow | `DetailPageFlowTinperTemplate` |
| 可切换布局 | switch | `DetailPageLayoutSwitchTinperTemplate` |
| 多表并列 | multi | `TableGroupLayoutTinperTemplate` |
| quickApps + serviceGroups | workbench | `StandardWorkbenchTinperTemplate` |

## 结构树参考

见 `analyze.py --desc "..."` 输出，会按模式打印对应结构树。
