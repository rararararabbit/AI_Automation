# 四链路检查项

按顺序检查，不要跳步。

## 1. 样式链路

```
assets/css/tokens.css   ← 令牌（主题色来源）
assets/css/tailwind.css ← 预编译工具类
assets/css/app.css      ← 组件层
```

- [ ] 三个文件都引入，且顺序为 tokens → tailwind → app
- [ ] `tokens.css` 有 `--brand-*` 变量
- [ ] `data-theme="red"|"blue"` 挂在对的元素（`<body>` 或 `<html>`）
- [ ] 页面内无硬编码色值覆盖令牌

## 2. 脚本链路

```
assets/js/core/delegate.js   ← 必须先加载
assets/js/components/*.js    ← 行为模块
assets/js/app.js             ← 启动
```

- [ ] `delegate.js` 第一个加载
- [ ] 控制台无 404（大小写问题在 macOS 本地能过、Linux 会挂）
- [ ] `data-ui` 属性值与注册模块名一致
- [ ] `<script>` 无 `type="module"`（file:// 会被 CORS 拦）

## 3. 数据注入

```html
<script id="delivery-data" type="application/json">{ ... }</script>
```

- [ ] `delivery-data` 存在且 id 拼对
- [ ] JSON 合法（尾逗号、单引号都会挂）
- [ ] 数据键名与 `model.json` 的 `dataset` 一致
- [ ] 每条 record 有唯一非空字符串 `id`

## 4. 图标链路

- [ ] SVG sprite 内联在 HTML 里（离线包不能外链）
- [ ] `<use href="#icon-xxx">` 与 `<symbol id>` 一致
- [ ] 装饰性图标有 `aria-hidden`
