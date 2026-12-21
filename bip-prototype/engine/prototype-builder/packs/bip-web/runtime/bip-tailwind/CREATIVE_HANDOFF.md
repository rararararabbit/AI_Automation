# 创意 Handoff 契约（Creative → UX-Builder）

> **目的**：把"创意稿 → 标准 BIP 页面生成"的中间桥梁固化下来，避免每次凭感觉。
> **对接**：`design-research` 能力制品（`packages/design-research`）的 `scripts/search.py --design-system` 输出（视觉方向）+ `bip-tailwind/` 的模板体系（具体页面）。

---

## 何时使用

用户给的不是 PRD/截图/原型图，而是：
- 创意想法：「我想做一个供应商管理系统」/「做个订单工作台」
- 页面概念：「有没有像 Notion 那种块编辑器」
- 方向稿：「参考 Linear 但走稳重蓝调」
- 模糊 brief：「我的客户想要一个企业 XXX」

→ **必须先做 handoff**，再交给 `bip-tailwind/` 生成。

---

## Handoff 必须输出的 7 个字段

| # | 字段 | 类型 | 必填 | 例子 |
|---|---|---|---|---|
| 1 | `product` | string | ✅ | "供应商全生命周期管理" |
| 2 | `industry` | string | ✅ | "B2B 企业 SaaS" |
| 3 | `coreScenes` | string[] | ✅ | ["准入审核", "风险质量监控", "综合评估"] |
| 4 | `pagePatterns` | string[] | ✅ | ["list", "detail", "edit", "workbench"] |
| 5 | `styleDirection` | { pattern, tone, density, motion } | ✅ | `{ pattern: "B2B 沉稳", tone: "冷色调-蓝", density: 0.6, motion: "minimal" }` |
| 6 | `referenceUrlOrImage` | string? |  | "https://xxxxx" 或本地相对路径 |
| 7 | `constraint` | string? |  | "需要 1280 + 1440 双视口" / "必须支持 hover 效果" |

---

## Handoff 工作流

```
[1] 用户创意稿（自然语言）
   ↓
[2] 扫一遍 handoff 7 字段，能填就填、不能填就问
   ↓
[3] 调用 design-research 能力制品的 scripts/search.py 锁定视觉方向
   $ python3 <install>/packages/design-research/scripts/search.py "<product> <industry> <styleDirection.pattern>" --design-system -p "<project>"
   ↓
[4] 把 handoff + search.py 输出合并成 "桥接表"
   ↓
[5] 把桥接表丢给 bip-tailwind 阶段 B 的「治理层」识别页面模式
   → 命中 templates/manifest.json 23 个里的若干个
   ↓
[6] 进入标准五层生成（详见 SKILL.md §三）
```

---

## Handoff 桥接表（最小实例）

```yaml
product: 供应商全生命周期管理
industry: B2B 企业 SaaS
coreScenes:
  - 准入审核
  - 风险质量监控
  - 综合评估
  - 工作台首页
  - 列表/详情/编辑
pagePatterns: [list, detail, edit, workbench, workbench-shell]
styleDirection:
  pattern: B2B 沉稳
  tone: 冷色调-蓝（#1677ff 主色）
  density: 0.6（中密度）
  motion: minimal（hover 仅颜色变化，无大动效）
referenceUrlOrImage: ./reference/blue-workbench.png
constraint: 必须 1280 + 1440 双视口像素级一致

# 由 search.py 自动填充 ↓
visualDirection:
  pattern: B2B SaaS
  style_refs: [Linear, Notion]
  color_primary: #1677ff
  color_secondary: #4096ff
  typography: "思源黑体 13px 正文"
  anti_patterns: ["花哨渐变", "3D 插画", "动效卡片"]

# 由治理层自动填充 ↓
bipPatterns:
  matched:
    - key: StandardListTinperTemplate
      reason: 命中标准列表语义
    - key: DetailPageTinperTemplate
      reason: 浏览态详情
    - key: WorkbenchFramePurchaseOrderDemo
      reason: 工作台框架已具备
  missing:
    - 用户补：自定义考核计分卡页面（需新建模板）
  action: 进入阶段 B 5 层生成
```

---

## 收尾：交付什么？

给最终用户的产物**永远是 BIP 离线交付包**：
```
delivery-<name>/
├── index.html
├── <page-key>.html（各业务页面）
├── catalog.html（可选，多页时建议）
└── assets/{css, js, img}
```

不要把 handoff 表/桥接表/视觉方向稿放进交付包——它们是「生成过程的中间态」。

---

## 边界（不做什么）

- ❌ 不强制要求用户提供参考图——可以全靠文本驱动
- ❌ 不接外部 API 拉公网证据——用 search.py 内部库
- ❌ 不生成 React/JSX 工程——一律 BIP 离线交付包
- ❌ 不做需求修复/对审——走 `pre-build-checklist.mjs` 自动校验

---

## 与 preBuildChecklist 的关系

handoff 完成后，进入构建时**必须先跑**：
```bash
node <skill_root>/bip-tailwind/scripts/pre-build-checklist.mjs \
  --skill-root <skill_root> \
  --out <delivery_dir> \
  --name <delivery_name> \
  --template <page1,page2,...>
```

7 项全 PASS 才进 `build.mjs`。任一 FAIL 必须修复再继续。
