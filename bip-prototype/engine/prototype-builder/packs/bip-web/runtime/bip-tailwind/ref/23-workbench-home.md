# 工作台首页规范

> 工作台首页（kind=workbench, layout=frame）= 壳（容器）+ 业务组件（quickApps/serviceGroups/workbenchHome）。
> 注意：首页与"壳"是**两种不同的模式**，详见 `ref/22-workbench-shell.md`。

## 适用

- `kind=workbench`
- `layout=frame`
- 典型模板：`StandardWorkbenchTinperTemplate`
- 典型产物：`SupplierLifecycleWorkbench.html`（供应商场景）

## 与"壳"的对比

| | 首页 | 壳 |
|---|---|---|
| kind | workbench | frame |
| layout | frame | frame |
| quickApps | 5-8 项（业务入口卡片） | `[]` |
| serviceGroups | 1-3 组（分组的服务入口） | `[]` |
| workbenchHome | 完整数据 | `{}` |
| 入口角色 | 应用打开时第一个展示 | 作为容器承载其他业务页 |

## 页面结构

```
1. 全局顶栏（YonBIP logo / 全局搜索 / 消息 / 头像）
2. 业务导航栏（当前应用名称 + 一级菜单）
3. 左窄轨（应用级菜单）
4. 内容区
   ├─ 欢迎语 + 角色信息（hello / profile）
   ├─ 数据卡（待办 / 预警 / 通知 → messageMetrics / focusMetrics）
   ├─ 快捷应用区 quickApps（5-8 项）
   ├─ 服务入口 serviceGroups（1-3 组）
   ├─ 图表 / 日程 / 公告
   └─ 帮助中心
```

## 快捷应用 quickApps

- 容器：`wb-card`
- 每个入口：图标（SVG）+ 标题 + 跳转 `target`
- 图标颜色：允许使用主题色（`#1677ff` 等），但优先用 iconColor 字段
- target 必须能在交付包中找到对应 html（用 `SupplierLifecycleXxx.html` 而非裸 key）
- 示例字段：
  ```json
  {
    "title": "供应商列表",
    "iconAsset": "assets/workbench/ty/ty_a1.svg",
    "iconColor": "#1677ff",
    "target": "SupplierLifecycleWorkbenchList"
  }
  ```

## 服务入口 serviceGroups

- 分组标题：`yd-group-title`
- 每个分组下：若干文字入口或按钮
- 两种 tone：
  - `collabService`：协作服务，柔和按钮
  - `actionService`：强操作，实心按钮
- 示例：
  ```json
  {
    "title": "供应商准入服务",
    "tone": "collabService",
    "items": [
      { "label": "供应商列表", "target": "SupplierLifecycleWorkbenchList" },
      { "label": "准入审核中心", "target": "SupplierAdmissionAuditCenter" }
    ]
  }
  ```

## workbenchHome 完整字段

| 字段 | 类型 | 含义 |
|---|---|---|
| `homeKey` | string | 工作台主页 key |
| `homeTitle` | string | 工作台主页标题 |
| `hello` | string | 欢迎语（"你好，xxx"） |
| `profile` | object | 角色信息（角色名/头像/部门） |
| `messageMetrics` | array | 待办/消息指标卡 |
| `focusTitle` | string | 关注指标区标题 |
| `focusMetrics` | array | 关注指标卡数据 |
| `regionalTitle` | string | 区域/行业指标区标题 |
| `regionalMetrics` | array | 区域指标 |

## 行为组件引用

```html
<script defer src="assets/js/components/workbench.js"></script>
<script defer src="assets/js/components/menu.js"></script>
<script defer src="assets/js/components/tabs.js"></script>
<script defer src="assets/js/components/cards.js"></script>
```

## 反模式

- ❌ quickApps 图标用远程 URL
- ❌ quickApps.target 指向不存在的 html（导致点击 404）
- ❌ 工作台入口和目标页不一致
- ❌ 顶部导航与服务入口重复冗余
- ❌ 把"壳"内容（quickApps/serviceGroups 为空）当首页交付