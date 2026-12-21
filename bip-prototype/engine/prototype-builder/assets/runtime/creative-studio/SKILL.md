# Creative Studio — 创意资产与品牌设计能力

> 移植自社区原版 `ui-ux-pro-max v2.5.0`（NextLevelBuilder / MIT），路径已适配本 skill。
> 这层与 BIP 生产链路（`bip-tailwind/`）**解耦**：BIP 页面生成不经过这里。

## 边界（重要）

| 规则 | 说明 |
|---|---|
| **Canvas 文字字体不进 BIP 页面包** | `canvas/fonts/` 54 个 WOFF2 字体款式（含 29 份 OFL 许可）随 skill 分发、是 canvas 海报/视觉稿的创意生成端素材；**生成的 BIP 页面交付包**不得远程或本地引用文字字体。此规则与 BIP 合法内嵌图标字体无关：`tinper-icons.woff2`（base64 进 tokens.css）与 bip-icons 属交付包正常内容，下游不得据此误删 |
| **shadcn 仅作参考** | BIP 链路用 tinper-next，不用 shadcn；此目录仅供通用 Web 项目参考 |
| **令牌真源单一** | 本层令牌在 `assets/design-tokens.{json,css}`；BIP 链路用 `bip-tailwind/assets/` 的令牌，互不覆盖 |

---

## 能力路由

| 需求 | 入口 | 命令 |
|---|---|---|
| Logo 设计 | `logo/` | `python3 scripts/brief.py --type logo --brand "X" --industry tech` |
| 图标设计 | `icon/` | `python3 scripts/brief.py --type icon --query "cloud upload" --style outlined` |
| 企业形象 CIP | `cip/` | `python3 scripts/brief.py --type cip --brand "X" --deliverable "business card"` |
| 横幅/社媒图 | `banner/` | 读 `banner/SKILL.md` + `banner/banner-sizes-and-styles.md` |
| 演示文稿 | `slides/` | `python3 slides/scripts/search-slides.py "<主题>"`<br>`python3 slides/scripts/generate-slide.py --demo` |
| 品牌治理 | `brand/` | 读 `brand/SKILL.md`，脚本见 `brand/scripts/*.cjs` |
| 设计令牌 | `tokens/` | `node tokens/scripts/generate-tokens.cjs -c <tokens.json> -o tokens.css`<br>`python3 tokens/scripts/html-token-validator.py` |
| Canvas 视觉稿 | `canvas/` | 54 个 WOFF2 字体款式 + `canvas/canvas-design-system.md` |
| shadcn/ui 参考 | `shadcn/` | 6 份 references + `tailwind_config_gen.py` / `shadcn_add.py` |

---

## 两个通道：有 key / 无 key

原版 `logo|icon|cip/scripts/generate.py` 依赖 **Gemini API**（需 `GEMINI_API_KEY`），原样保留：

```bash
export GEMINI_API_KEY=...
python3 logo/scripts/generate.py --brand "TechFlow" --style minimalist --pro
```

**无 key 时用零依赖通道**（推荐，输出规格 + 生图 prompt，可投喂任意生图工具）：

```bash
python3 scripts/brief.py --type logo --brand "TechFlow" --industry tech --style minimalist
```

`brief.py` 复用同一套 BM25 数据和检索结果，只是不调 API——**不是降级版，是同一数据源的另一种出口**。

---

## 本地检索（无需任何 Key）

```bash
# Logo：55 styles / 配色 / 行业
python3 logo/scripts/search.py "tech startup minimalist" --max-results 3

# CIP：50 deliverables / 风格 / 行业 / 场景
python3 cip/scripts/search.py "business card" --max 3

# 演示策略：10+ 套牌
python3 slides/scripts/search-slides.py "quarterly business review"

# CIP HTML 提案渲染
python3 cip/scripts/render-html.py --help
```

---

## 令牌体系（三层架构）

`tokens/references/` 提供完整方法论：

- `token-architecture.md` — primitive → semantic → component 三层
- `primitive-tokens.md` / `semantic-tokens.md` / `component-tokens.md`
- `states-and-variants.md` — 交互态与变体
- `tailwind-integration.md` — 与 Tailwind 集成
- `component-specs.md` — 组件规格模板

校验器（可接入 `verify.sh` 作为第 4 道门禁）：

```bash
python3 tokens/scripts/html-token-validator.py        # 扫 HTML 硬编码色值
python3 tokens/scripts/slide-token-validator.py       # 扫 slide HTML
node  tokens/scripts/validate-tokens.cjs              # 校验 tokens.json 结构
node  tokens/scripts/generate-tokens.cjs -c in.json -o out.css
```

---

## 数据规模

| 模块 | 数据 |
|---|---|
| logo | styles / colors / industries（55 styles） |
| icon | styles（15 styles） |
| cip | deliverables（50 项）/ styles / industries / mockup-contexts |
| slides | layouts / strategies / charts / copy / color-logic / typography / backgrounds（8 CSV） |
| tokens | `assets/design-tokens.json`（primitive + semantic + component） |
| canvas | 54 个 WOFF2 字体款式（含 OFL 许可） |
