# Mode Match Example

## 输入

- 页面 A：角色入口首页，展示应用磁贴和状态摘要
- 页面 B：入库单列表，带搜索、卡片、浮动新增
- 页面 C：入库单详情，带表单、附件和底部保存
- 页面 D：多区块综合总览页

## 期望输出

- 页面 A -> `mobile-workbench`
- 页面 B -> `mobile-list-card`
- 页面 C -> `mobile-detail-edit`
- 页面 D -> 阻断，退出当前链路并给出 redirect recommendation
