# 结构比对维度

L1 结构级比对的全部特征维度（纯 stdlib，无需浏览器）。

## 区域存在性

| 区域 | 匹配模式 |
|---|---|
| 查询区 | `data-ui="searchform"` / class 含 search |
| 工具栏 | `data-ui="toolbar"` / class 含 toolbar |
| 表格 | `<table` / `data-ui="datatable"` |
| 分页 | `data-ui="pagination"` |
| 页签 | `role="tablist"` / `data-ui="tabs"` |
| 树 | `data-ui="tree"` |
| 审计 | 创建人 / 创建时间 / 修改人 |

## 节点数量

`nodes:table` / `nodes:tr` / `nodes:th` / `nodes:button` / `nodes:input` / `nodes:tab`

## 关键属性

- `attr:data-ui`：行为模块注册数量
- `attr:data-id`：记录 id 数量

## 文本一致性

- `text:title`：`<title>` 内容

## 资源完整性

- `css:links` / `js:scripts` / `img:refs` / `remote:urls`
- 并逐条检查本地引用文件是否真实存在

## 判定

**结构差异 = 0 才算通过**，任一维缺即为结构性还原失败。
