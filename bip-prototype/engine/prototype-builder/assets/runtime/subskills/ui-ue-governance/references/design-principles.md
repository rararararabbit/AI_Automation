# BIP UI/UX 设计原则

> 源规范（技能包根相对）：`packs/bip-web/runtime/bip-tailwind/ref/10-global-ui-ue.md`

## 1. 交付物形态

- 交付物是**纯静态文件**（html/css/js/img）
- 收包方**双击 `index.html` 即可离线打开**
- **零运行时依赖**：Node / npm / React / Vue / webpack / CDN / 远程字体 / 运行时 schema

## 2. 设计令牌

唯一真源：`bip-tailwind/tokens.json`

预编译产物：
- `assets/css/tokens.css` — CSS 变量 + base64 内嵌字体
- `assets/css/tailwind.css` — 538+ 组件类
- `assets/css/app.css` — 原生控件补丁

主题切换：`<body data-theme="red|blue">`，默认 red。

## 3. 类名空间

| 命名空间 | 用途 | 示例 |
|---|---|---|
| `yd-*` | 基础语义类 | `yd-button` / `yd-input` / `yd-table` |
| `bip-*` | 业务组件类 | `bip-datatable` / `bip-query` / `bip-toolbar` |
| `wb-*` | 工作台框架类 | `wb-template` / `wb-rail` / `wb-workspace` |

## 4. 硬性禁止项（0 容忍）

- ❌ Node / npm / package.json / node_modules 进入交付包
- ❌ React / Vue / mobx / webpack 运行时依赖
- ❌ JSON schema（`model.json`/`schema.json`）运行时依赖
- ❌ CDN 资源、远程字体、`fetch` 读相邻 JSON
- ❌ 页面内硬编码 hex 品牌色、字号、间距、圆角、阴影

## 5. 单页 HTML 骨架

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>页面标题</title>
  <link rel="stylesheet" href="assets/css/tokens.css">
  <link rel="stylesheet" href="assets/css/tailwind.css">
  <link rel="stylesheet" href="assets/css/app.css">
</head>
<body data-template="<Key>" data-theme="red">
  <div data-startup class="p-4" role="status">正在加载页面…</div>
  <script type="application/json" id="delivery-data">{...}</script>
  <script defer src="assets/js/core/delegate.js"></script>
  <!-- 按需引入 data-ui 组件 -->
  <script defer src="assets/js/app.js"></script>
</body>
</html>
```

## 6. 组件行为

- `data-ui` 驱动：`datatable` / `searchform` / `dataform` / `tabs` / `tree` / `workbench` / `modal` / `dropdown` / `pagination`
- 事件委托统一由 `delegate.js` 注册
- 数据在生成时内嵌到 `<script id="delivery-data">`，运行时零网络

## 7. 输出结构

```
delivery-<name>/
├── index.html
├── <page-key>.html
├── catalog.html
├── delivery-manifest.json
├── SPEC.md / EXCEPTIONS.md
├── data/mock.json
└── assets/
    ├── css/{tokens,tailwind,app}.css
    ├── js/core/delegate.js
    ├── js/components/*.js
    └── img/
```

## 8. 数据规则

- 每条 mock record 必须有唯一非空字符串 `id`
- 明细 tab 下每行也必须有独立 `id`
- 数据不执行 HTML/JS；插值默认转义
