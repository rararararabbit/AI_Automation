# 工作台壳规范

> 工作台壳（kind=frame, layout=frame）≠ 工作台首页（kind=workbench）。
> 壳是「容器」，首页是「容器 + 业务组件」。

## 适用

- `kind ∈ {frame, purchase-frame, document-frame}`
- `layout=frame`
- 典型用途：作为多业务页面的容器，左侧窄轨 + 顶部导航由壳承载，业务页面通过 `target` 字段引用壳。

## 为什么需要壳而不是裸页面

- 多业务页面（列表 / 详情 / 编辑 / 审核 / 风险 / 评估…）需要共享顶栏、窄轨、应用菜单
- 避免每个业务页都重复渲染框架结构
- 让「业务切换」在壳内完成，业务页面专注内容

## 4 个壳模板（按业务场景选）

| 模板 key | kind | 适用场景 | 何时选它 |
|---|---|---|---|
| `WorkbenchPreviewFrame` | frame | 通用工作台壳 | 没有专属业务线、要先快速搭一个工作台容器 |
| `WorkbenchFramePurchaseOrderDemo` | purchase-frame | 采购订单套壳 | 业务以采购订单为主键，菜单/快捷应用围绕 PO |
| `DocumentPreviewFrame` | document-frame | 单据框架 | 业务以单据（合同/订单/凭证）为主体，壳顶部带单据工具条 |
| `SupplierLifecycleWorkbenchShell` | frame | 供应商生命周期业务壳 | 业务以供应商为主键（参见 supplier-lifecycle 场景） |

**没有"通用+业务"四个任选一个合适就用"通用壳" `WorkbenchPreviewFrame`**。本 skill 默认会按 PRD 关键名词匹配业务壳：
- 含"供应商 / 客户 / 物料"→ 业务壳（暂无客户/物料专用壳，临时用 `SupplierLifecycleWorkbenchShell` 复制模板改名）
- 含"采购 / 销售 / 订单"→ `WorkbenchFramePurchaseOrderDemo`
- 含"单据 / 合同 / 凭证"→ `DocumentPreviewFrame`
- 其他 → `WorkbenchPreviewFrame`

## 页面结构

```
1. 全局顶栏（YonBIP logo / 全局搜索 / 消息 / 头像）
2. 业务导航栏（当前应用名称 + 一级菜单） ← 壳自带
3. 左窄轨（应用级菜单）                    ← 壳自带
4. 内容区                                   ← 占位/iframe/路由占位
```

**业务页面嵌在第 4 层**：壳生成器会把内容区空出，业务页面（如 `SupplierLifecycleList.html`、`SupplierLifecycleEdit.html`）通过 `target` 字段被路由进来。

## 关键字段（model.json）

| 字段 | 类型 | 说明 |
|---|---|---|
| `kind` | enum | 必须是 `frame`/`purchase-frame`/`document-frame` 之一，否则拒绝渲染 |
| `layout` | enum | 必须 `frame` |
| `navigation` | array | 左侧导航菜单（每项含 label/target/iconAsset） |
| `topNav` / `topMenus` | object/array | 顶部业务菜单（壳可精简，首页完整） |
| `quickApps` | array | 快捷应用（**壳通常为空数组**，首页才用） |
| `serviceGroups` | array | 服务入口（**壳通常为空数组**，首页才用） |
| `workbenchHome` | object | 可为空 `{}`（壳）或完整首页数据（首页） |
| `routes` | object | `{list, detail, edit, audit, …}` 业务页面路由 |

## 窄轨与导航

- 左侧窄轨：`wb-rail`，通常 56px 宽
- 应用菜单：`wb-nav`，图标 + 文字
- 顶部业务导航：横向 menu 或 tabs

## 壳 vs 首页的关键区别

| | Shell（壳） | Home（首页） |
|---|---|---|
| kind | frame | workbench |
| quickApps | `[]` | 有数据（5-8 项） |
| serviceGroups | `[]` | 有数据（1-3 组） |
| workbenchHome | `{}` 或极简 | 完整（homeKey/hello/profile/...） |
| navigation | 完整（导航是壳的核心） | 完整 |
| 典型产物 | SupplierLifecycleWorkbenchShell.html | SupplierLifecycleWorkbench.html |

**判定口诀**：壳里看不到图标卡片和服务入口，因为壳负责容器、首页负责"装载"业务。

## 行为组件引用

```html
<script defer src="assets/js/components/workbench.js"></script>
<script defer src="assets/js/components/menu.js"></script>
<script defer src="assets/js/components/tabs.js"></script>
```

## 反模式

- ❌ 壳里塞 quickApps/serviceGroups（壳≠首页）
- ❌ 壳和首页内容完全一样（应通过 quickApps/serviceGroups 区分）
- ❌ 业务页面 `target` 指向不存在的壳
- ❌ 顶栏菜单被壳截断导致业务页面无法切换
- ❌ 壳的 kind 写成 `workbench`（会误判为首页）