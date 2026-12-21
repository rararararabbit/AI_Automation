# 独立审批工作台与详情页导航设计

## 目标

为两个独立 HTML 补全列表到详情、详情返回列表的双向导航，同时保持完整源码预览中的现有 Hash 路由行为。

## 文件契约

- 列表页：`purchase-bid-approval-workbench.html`
- 详情页：`purchase-bid-approval-bip-draft.html`
- 两个文件必须放在同一目录。

## 导航规则

### 列表进入详情

- 触发入口：审批工作台列表中的单据编号。
- 完整源码预览：继续将 Hash 设置为 `purchase-bid-approval-detail-page`。
- 独立 HTML：跳转到相对路径 `./purchase-bid-approval-bip-draft.html#purchase-bid-approval-detail-page`。

### 详情返回列表

- 触发入口：详情页右上角返回按钮、审批完成后的“关闭”按钮。
- 完整源码预览：继续将 Hash 设置为 `purchase-bid-approval-page`。
- 独立 HTML：跳转到相对路径 `./purchase-bid-approval-workbench.html#purchase-bid-approval-page`。

## 环境识别

通过导出器已写入的 `document.body.dataset.standalone === "true"` 判断是否处于独立 HTML。导航逻辑集中为可复用函数，页面组件不直接重复环境判断与文件名。

## 约束

- 当前窗口跳转，不打开新标签页。
- 不修改列表、详情内容和样式。
- 不改变源码预览路由。
- 不把两个页面合并为单个 HTML。
- 保留列表页其他弹窗与筛选交互。

## 验收标准

- 独立列表页点击任一单据编号后，进入独立详情页并正常渲染。
- 独立详情页点击返回或审批完成后的关闭按钮，返回独立列表页并正常渲染。
- 完整源码预览中的列表与详情仍通过 Hash 切换。
- 两个独立 HTML 均通过校验，浏览器控制台无错误。
