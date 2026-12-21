# Mode Catalog

## v1 支持模式

### 1. `mobile-workbench`

- 页面目标：入口聚合、角色工作台、状态摘要
- 骨架：入口区 / 轮播或摘要区 / 应用磁贴区
- 当前样板：`src/pages/workbench/Workbench.tsx`
- 默认落点：同步 `Applications` 与首页磁贴可见入口

### 2. `mobile-list-card`

- 页面目标：查询、筛选、浏览、发起一个高频主操作
- 骨架：`NavBar -> SearchBar -> 快捷筛选(可选) -> List/Card -> ToolBar/FloatingBubble`
- 当前样板：`src/pages/purchase-inventory/PurchaseInventory.tsx`
- 约束：主操作一个，外露动作最多 `3`

### 3. `mobile-detail-edit`

- 页面目标：查看 / 编辑单个对象
- 骨架：`NavBar -> 分组表单 -> 展开/收起 -> Tabs/附件 -> 固定底部 ToolBar`
- 当前样板：`src/pages/purchase-inventory-detail/PurchaseInventoryDetail.tsx`
- 约束：默认支持 `browse/edit` 双态

## 模式判断顺序

1. 先判断业务目标：入口聚合、集合浏览还是单对象查看 / 编辑。
2. 再判断结构证据：工作台磁贴、列表卡片、主子表 / 表单 / Tabs。
3. 再判断交互闭环：入口跳转、查询筛选、浏览编辑、保存取消。
4. 再判断组件类型能否映射到 `@tinper/m` 或 TinperM-Pro 标准组件。
5. 再判断操作是否能收敛到移动端工具栏和底部动作区。
6. 不能稳定收敛时，停止当前链路并给出 redirect recommendation。

## 组件匹配顺序

1. 从页面任务抽取组件类型：导航、搜索、筛选、列表、卡片、状态标签、表单、选择器、日期、附件、Tabs、操作栏、浮层、空态。
2. 按 `references/tinperm-component-standards.md` 映射到标准 `@tinper/m` / TinperM-Pro 组件。
3. 命中组件后读取 `references/tinper-mobile-guide/references/<component>/API.md` 和必要 demo，确认真实 API 与来源。
4. 若出现待确认组件，先阻断并补充规范，不直接进入代码生成。
5. 不允许手写标准组件职责，也不允许编造 `@tinper/m` 或 TinperM-Pro API。
