# UI/UX 治理检查清单

> 用于设计评审、生成前检查、收包验收三个阶段。

## 阶段 A：设计输入治理

| 检查项 | 通过标准 |
|---|---|
| PRD 完整性 | 有业务范围、关键场景、页面清单、主题诉求 |
| 页面清单字段 | 每页有模板 key / title / kind / layout |
| 视觉方向 | 如有风格诉求，走 creative-brain 输出方向参考 |
| handoff 字段 | 如提供创意稿，7 字段桥接完整（见 ../../../../../packs/bip-web/runtime/bip-tailwind/CREATIVE_HANDOFF.md） |

## 阶段 B：生成前治理

| 检查项 | 通过标准 |
|---|---|
| 模板命中 | 每个模板 key 在 manifest.json 中存在 |
| kind/layout 一致 | 页面清单与模板声明的 kind/layout 一致 |
| 主题选择 | 默认 red，明确可选 blue |
| 命名合法 | 业务名 kebab-case，2-63 字符 |
| 依赖预检 | tokens.css / tailwind.css / app.css / delegate.js / app.js 就位 |

## 阶段 C：生成后治理

| 检查项 | 通过标准 |
|---|---|
| 0 Node / React | 包内无 node_modules / package.json / React 引用 |
| 0 远程依赖 | 无 http/https/fetch/CDN/远程字体 |
| 令牌合规 | 品牌色/字号/间距/圆角/阴影全部来自 tokens |
| data-ui 注册 | 命中的 data-ui 组件脚本已按需引入 |
| delivery-data | 每个 HTML 内嵌 `delivery-data` JSON |
| mock 数据 | record 有唯一非空字符串 id；明细行有独立 id |
| 资源引用 | 所有 href/src 路径本地存在 |

## 阶段 D：验收治理

| 检查项 | 通过标准 |
|---|---|
| L1 包结构 | 必备 6 类文件齐全 |
| L2 0 远程 | 0 远程 URL / fetch / CDN |
| L3 0 重型依赖 | 0 node_modules / 0 React / 0 Vue |
| L4 资源完整 | 无悬空引用 |
| L5 图标/JS 完整 | icons.svg / delegate.js / components/*.js 就位 |
| L6 字节级对比（可选） | 与 reference 包 md5 一致 |
| 像素级对比（推荐） | <0.5% 视为 PASS，<1.0% 视为 NEAR |
| 离线打开 | 双击 index.html 无白屏、无控制台报错 |

## 治理输出模板

```markdown
## 治理评审结果

- 业务名：{name}
- 模板数：{n}
- 主题：{theme}
- 通过：{pass}/{total}
- 关键风险：{risks}
- 下一步：{next}
```
