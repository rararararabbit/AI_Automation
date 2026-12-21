---
name: tinper-debug-process
description: tinper / BIP 离线页面问题排查。白屏、样式丢失、事件不触发、数据不渲染、图标不显示、主题不对等典型故障的分步定位流程与修复动作。
version: 1.1.0
---

# Tinper Debug Process — 故障定位流程

> 当用户报告"页面打不开"、"按钮点了没反应"、"表格没数据"、"样式乱了"时，用本 Skill 按流程定位，不要凭猜测改代码。

## 何时使用

- 交付包双击打开异常（白屏 / 报错 / 样式丢失）
- 交互无响应（点击、输入、切换、翻页）
- 数据不显示或显示错行
- 图标空白、SVG 不渲染
- 主题色不对（该红不红、该蓝不蓝）

## 定位流程（按顺序，不要跳步）

### Step 1 — 确定故障面

先判断是**渲染问题**还是**行为问题**：

| 现象 | 归属 |
|---|---|
| 结构看得见但没样式 | 样式链路 |
| 完全空白 | 脚本报错 / 数据缺失 |
| 有样式但点了没反应 | 事件委托 |
| 有结构有样式但无数据 | 数据注入 |
| 图标位置空白 | SVG sprite / 类名 |

### Step 2 — 样式链路

```
assets/css/tokens.css   ← 令牌（主题色来源）
assets/css/tailwind.css ← 预编译工具类
assets/css/app.css      ← 组件层
```

检查项：
1. 三个文件是否都在 `<head>` 里按此顺序引入
2. `tokens.css` 是否有 `--brand-*` 变量；没有说明主题令牌没注入
3. 主题类是否挂在对的元素上（`data-theme="red"|"blue"` 在 `<body>` 或 `<html>`）
4. 是否页面内硬编码了色值覆盖了令牌

### Step 3 — 脚本链路

```
assets/js/core/delegate.js   ← 必须先加载
assets/js/components/*.js    ← 行为模块
assets/js/app.js             ← 启动
```

检查项：
1. `delegate.js` 是否第一个加载（其他模块依赖它）
2. 控制台是否有 404（说明文件路径大小写不对，macOS 本地能过、Linux 会挂）
3. `data-ui` 属性值拼写是否与注册的模块名一致
4. `<script>` 是否有 `type="module"` 但用 `file://` 打开（会被 CORS 拦截 → 必须去掉 module 或用本地服务）

### Step 4 — 数据注入

```html
<script id="delivery-data" type="application/json">{ ... }</script>
```

检查项：
1. `delivery-data` 是否存在且 id 拼对
2. JSON 是否合法（尾逗号、单引号都会挂）
3. 数据键名是否与模板 `model.json` 的 `dataset` 一致
4. 每条 record 是否有唯一非空字符串 `id`（缺 id 会渲染错行）

### Step 5 — 图标链路

1. SVG sprite 是否内联在 HTML 里（离线包不能外链）
2. `<use href="#icon-xxx">` 的 id 是否与 sprite 中 `<symbol id>` 一致
3. 装饰性图标是否漏了 `aria-hidden`（不影响显示，影响无障碍校验）

## 常见故障速查表

| 症状 | 最可能原因 | 修复 |
|---|---|---|
| 白屏 + 控制台 CORS 报错 | `type="module"` + `file://` | 去掉 module 或起本地服务 |
| 有结构无样式 | CSS 404（路径大小写） | 修正文件名大小写 |
| 主按钮是灰色 | 硬编码色值覆盖令牌 | 改用令牌变量 |
| 点击无反应 | `data-action` 未注册 / delegate 未加载 | 检查注册与加载顺序 |
| 表格空 | dataset 键名不匹配 | 对齐 `model.json` 的 `dataset` |
| 行错乱 | record 缺 id 或 id 重复 | 补唯一 id |
| 图标空白 | sprite id 不匹配 | 对齐 `<symbol id>` |
| 主题色不对 | `data-theme` 挂错元素 | 挂到 `<body>` |
| 分页越界 | 切换数据源未重置页码 | 重置到第一页 |

## 用法

```bash
# 按症状查排查步骤
python3 "<skill-root>/scripts/diagnose.py" --symptom "点击无反应"

# 对交付包做静态自检（不打开浏览器）
python3 "<skill-root>/scripts/diagnose.py" --package <交付包目录>
```

## 参考索引（按需加载）

| 文件 | 内容 |
|---|---|
| `references/symptom-playbook.md` | 症状速查手册（10 类症状 → 原因 → 修复） |
| `references/link-checks.md` | 四链路检查项（样式 / 脚本 / 数据 / 图标） |

## 与校验脚本的关系

| 工具 | 职责 |
|---|---|
| 本 Skill | 故障定位与修复 |
| `assets/runtime/verify.sh`（本包运行根随包校验脚本） | 交付前硬约束校验（L1-L5） |
| `ui-ue-governance/scripts/check.py` | 治理合规扫描 |
| `ui-restore-guard` | 视觉还原度校验 |
