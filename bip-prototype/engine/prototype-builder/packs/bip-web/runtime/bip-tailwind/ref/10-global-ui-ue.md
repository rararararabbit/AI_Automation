# 全局规则：BIP Tailwind 离线交付包

## 1. 设计哲学

交付物是**纯静态文件**（html/css/js/img），收包方**双击 index.html 即可离线打开**。

**硬性禁止项（0 容忍）**：
- ❌ Node / npm / package.json / node_modules 进入交付包
- ❌ React / Vue / mobx / webpack 运行时依赖
- ❌ JSON schema（`model.json`/`schema.json`）运行时依赖
- ❌ CDN 资源、远程字体、`fetch`/`XMLHttpRequest` 读取相邻 JSON
- ❌ 页面内硬编码 hex 品牌色、字号、间距、圆角、阴影

## 2. 令牌系统

唯一真源：`bip-tailwind/tokens.json`

已预编译进：
- `bip-tailwind/assets/css/tokens.css`（CSS 变量 + base64 内嵌 bip-icons 字体）
- `bip-tailwind/assets/css/tailwind.css`（538+ 组件类 + safelist）
- `bip-tailwind/assets/css/app.css`（原生控件补丁）

主题切换：`<body data-theme="red|blue">`，默认 red。

三类类名空间：
- `yd-*`：基础语义类（yd-button / yd-input / yd-table / yd-tag / yd-toolbar / yd-tab…）
- `bip-*`：业务组件类（bip-datatable / bip-query / bip-toolbar / bip-pagination / bip-detail-page…）
- `wb-*`：工作台框架类（wb-template / wb-rail / wb-nav / wb-workspace / wb-card…）

## 3. 单页 HTML 骨架

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>供应商准入审核中心</title>
  <link rel="stylesheet" href="assets/css/tokens.css">
  <link rel="stylesheet" href="assets/css/tailwind.css">
  <link rel="stylesheet" href="assets/css/app.css">
</head>
<body data-template="SupplierAdmissionAuditCenter" data-theme="blue">
  <div data-startup class="p-4" role="status">正在加载页面…</div>
  <script type="application/json" id="delivery-data">
    {"namespace":"delivery:<name>","theme":"blue","model":{...},"mock":{"version":1,"datasets":{...}}}
  </script>
  <script defer src="assets/js/core/delegate.js"></script>
  <script defer src="assets/js/components/datatable.js"></script>
  <!-- 按需引入其它 data-ui 组件 -->
  <script defer src="assets/js/app.js"></script>
</body>
</html>
```

要点：
- `delivery-data` 在生成时内嵌，运行时零网络。
- 每条 mock record 必须有唯一非空字符串 `id`；明细 tab 下每行也独立 `id`。
- 图标用内嵌 SVG sprite（复制 `assets/img/icons.svg` 内容）。
- 字体来自 `tokens.css` base64 内嵌，无外链。

## 4. 组件行为

`data-ui` 驱动行为模块：`datatable`/`searchform`/`dataform`/`tabs`/`tree`/`workbench`/`modal`/`dropdown`/`pagination`。

事件委托统一由 `assets/js/core/delegate.js` 注册，重复 mount 不叠加监听。

## 5. 输出结构

```
delivery-<name>/
├── index.html                    # 首页 = 第一个模板
├── <page-key>.html               # 各业务页面
├── catalog.html                  # 离线目录
├── delivery-manifest.json        # 元数据
├── SPEC.md / EXCEPTIONS.md       # 契约说明
├── data/mock.json                # 仅当页面需要 mock 数据时
└── assets/
    ├── css/{tokens,tailwind,app}.css
    ├── js/core/delegate.js
    ├── js/components/*.js
    ├── js/app.js
    └── img/icons.svg + 其它图片
```

## 6. 业务名规范

包名必须为 `kebab-case`：
```
^[a-z0-9][a-z0-9-]{1,63}$
```

错误示例：`Supplier_Lifecycle`（下划线）、`supplier lifecycle`（空格）、`SupplierLifecycle`（camelCase）。
