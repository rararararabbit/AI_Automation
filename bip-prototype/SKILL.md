---
name: bip-prototype
description: 把自然语言或需求文档解析成结构化需求，匹配 BIP 页面模式，生成符合 BIP/TinperNext 规范的可交互原型（PC 列表、详情、编辑、左树右表、工作台、看板、移动卡片列表）。当用户要求“按 BIP 规范做设计稿/可交互原型/界面原型”，或给出 PRD、字段清单、需求说明要做页面时使用。
---

# BIP 原型生成（需求 → 设计稿 → 可交互原型）

本技能把三份来源整合成一条链路：**需求解析与 BIP 设计规范**（`references/design-draft-generator`）、**BIP 规范生成引擎**（`engine/prototype-builder`）、**UE 页面规范自检**（`references/ue-check`）。

生成阶段的完整契约（计时、模板实验室、浏览器门禁、交付格式）以 `engine/prototype-builder/SKILL.md` 为准；本文件负责需求解析、模式匹配、BIP 约束、已实测命令和踩坑清单。

## 目录

| 路径 | 作用 |
| --- | --- |
| `engine/prototype-builder/` | BIP 原型引擎：plan → review → produce → verify → export |
| `references/design-draft-generator/` | BIP 设计规范：需求分析、页面模式、组件与 Demo、UI Kit、设计变量 |
| `references/ue-check/` | 11 份 UE 页面规范（单据列表、报表、卡片详情、移动端等）+ 按钮间距规则 |
| `references/goal-insight/` | 目标洞察 → 设计输入的交接契约 |
| `examples/purchase-order/` | 已跑通的端到端样例（需求、用途声明、修订计划、审查答案脚本、单文件原型） |

## 环境

Node.js 22+、Python 3、bash。构建使用包内预编译 CSS，**不需要 npm 安装，也不联网**。浏览器实测用宿主浏览器或 `python3 -m http.server`（`file://` 会被浏览器工具拒绝）。

## 主流程

### ① 需求解析

1. 原样保存用户原文（聊天里的一句话就逐字存成 `.txt`/`.md`，不改写、不补业务规则）。Office 原文先用 `node engine/prototype-builder/scripts/parse-requirement-input.mjs --input <原件> --out <新文件>` 读取；prepare 仍传原件路径。
2. 按 `references/design-draft-generator/skills/bip-requirement-analyst/SKILL.md` 结构化，输出：业务对象、页面类型候选、字段、列表列、明细列、查询条件、页面/行/批量操作、状态、校验、交互动作、需确认项。
3. 原文没声明的（必填、精度、唯一、公式、合计、删除、参照来源）一律进“需确认项”，**不推定**。

### ② 页面模式匹配

读 `references/design-draft-generator/references/page-patterns.md`，把需求映射到引擎支持的模式：

- 支持：标准列表、左树右表、左表右卡、详情浏览态、详情编辑态、流式详情、工作台、数据看板、移动卡片列表。
- **不支持**：左树右表单、左侧分类树 + 右侧分类维护表单等。遇到时逐字给用户三项选择：切换为标准左树右表 / 切换为左表右卡 / 不同意，停止构建。**没有真实答复就不能继续**，不得默认第一项。

### ③ 计划与审查（正式流程）

```sh
E=<技能目录>/engine/prototype-builder
node $E/scripts/requirement-plan.mjs prepare \
  --requirement <原文> --usage-intent <用途声明.json> --terminal pc \
  --memory <项目目录> --draft-output <新目录>/plan.json --brief \
  --review-guide-output <新目录>/guide.json
```

- 缺用途声明时返回 `USAGE_ASSESSMENT_REQUIRED`（exit 2）：按 `engine/prototype-builder/workflows/scenario-delivery.md` 询问用途/外壳/交付格式，写 `status/scenario/frame/deliveryFormat/sourceQuotes/assessment`，引文逐字取自原文。
- prepare 只产出**骨架草案**（列表字段、动作、详情/编辑页为空）。要改配置，必须写独立修订稿再 `refresh-review`，不能直接改草案包：

```sh
node $E/scripts/requirement-plan.mjs refresh-review \
  --packet <新目录>/plan.json.packet.json --plan <修订稿.json> --out <新目录>/review1
```

- 修订稿**不能改** `semanticReview`、`requirementCoverage`、`requirementAttestation`，否则报 “refresh-review cannot change …”。
- 完整读 `<out>/review.entry.json`（含 `reviewSummary.sourceText`、`pending`、`controls`、`actionScopeSurfaces`），用 `refresh-receipt.json` 的 `continuation.authoring.template` 生成 `review.answers.json`，再执行回执里的 `continuation.nextCommand`（apply-review）。样例脚本见 `examples/purchase-order/author-review.py`。

答案硬规则：

- 每个 pending 决策一条，`status` 只能是 `resolved`/`unimplemented`；`sourceQuote` 必须逐字出现在 `sourceText`；`deliveredBy` 只能是 `reviewSummary.controls` 里的精确 ControlId。
- `pageScopes.<页面>.sourceQuotes` 是补充引文，必须与该页面主引文**互不相同**、非空、逐字在原文中。
- `actionScopes` 只能用 `actionScopeSurfaces` 已列出的动作与位置（`toolbar`/`row`/`footer`）；查询与高级查询不写 actionScopes。
- 有真实缺口就写 `requirementCoverage.unimplemented` + `requirementAttestation: PARTIAL`，不要靠签 FULL 掩盖。

### ④ 生产

```sh
node $E/scripts/produce.mjs --plan <reviewed-plan.json> --project <项目目录> \
  --out <交付目录> --business-flow-diagram skip
```

PARTIAL 计划需要加 `--partial-preview` 才是可预览产物。

### ⑤ 验收与交付

```sh
bash $E/packs/bip-web/runtime/verify.sh <交付目录>          # 9 项静态检查
node $E/scripts/export-static.mjs --delivery <交付目录> --out <交付目录外>.html   # 单文件交付
```

- 浏览器实操：查询、链接进详情、编辑、增删行、保存跳转，逐项点一遍。
- 对照 `references/ue-check/` 的页面规范做 UE 自检（列表、单据、报表、卡片详情、移动端各有规范）。
- 需要分离代码目录时用 `scripts/export-code.mjs`；浏览器门禁用 `scripts/verify.mjs pc <交付目录> --browser`（首次要装 playwright，需联网）。

## 快速通道（只看模板/结构，不做需求审查）

```sh
node $E/packs/bip-web/runtime/bip-tailwind/scripts/build.mjs \
  --template StandardListTinperTemplate,DetailPageTinperTemplate --frame workbench \
  --name demo --out <新目录>
```

模板清单见 `packs/bip-web/runtime/bip-tailwind/templates/manifest.json`（标准列表、详情浏览/编辑、流式详情、左树右表、左树右详情、左表右详情、工作台、多表、6 个看板）。快速通道产物**不是**需求交付，不能当审查过的原型交付。

## BIP 规范硬约束

提炼自 `references/design-draft-generator/references/bip-web-guidelines.md` 与 `Tinper-UI-Kit/BIP-UI-Kit/docs/ai-rules.md`：

- 列表页顺序：页面头 → 查询区 → 工具栏 → 表格 → 分页（左下汇总区可选）；表单页：页面头 → 主表单分组 → 明细表 → 底部操作。
- 查询区默认折叠一行，高频条件前置；查询/重置用标准 submitter。
- 表格：默认 10 条/页、开启列设置与高度自适应、列宽按内容配置（不能等宽）、关键列固定、单号/参照列可穿透、数值金额右对齐、文本日期左对齐、序号与勾选居中、行操作最多外露 3 个。
- 表单：浏览态与编辑态复用同一套字段结构；长文本、附件、明细表独占整行；录入类字段配必填校验。
- 危险操作要有二次确认；关键组件必须配 `fieldid`。
- 不改基础设计变量（`--wui-*` / `--ynfw-*`）、颜色、字号、圆角、间距；不用自定义 div/CSS 替代表格、查询区、分页、按钮、页签等标准组件。

引擎已按上述规范产出模板；手写页面或拼 CSS 冒充交付一律不合格。

## 实测踩坑清单

- 计划顶层字段是**白名单**（`version/name/terminal/title/requirement/semanticReview/entities/pages/entry/frame/theme/businessFlowDiagram/requirementCoverage/shellScope/requirementAttestation/usageIntent/...`）。加 `requirementSha256` 之类的字段会在 apply-review 的 materialize 阶段报 `unsupported plan.<字段>`。
- 演示/业务数据必须在**原文里显式声明**（例如“初始2条业务记录如下：…”+ 条目行），否则属于捏造，`LIST_SOURCE_DATA_REVIEW` 无法核销。
- 原文里的 Markdown 标题（如 `## 初始演示数据`）会被当成未归属句子，导致 STRICT 覆盖校验失败；纯标题可写成 `requirementCoverage.contextDeclarations`（需 PARTIAL），或在原文里去掉。
- 页面主引文与 `pageScopes.sourceQuotes` 重复会报 “sourceQuotes require distinct nonblank strings, including the primary source quote”。
- 审查与产物目录用**真实路径**；macOS 的 `/tmp` 是符号链接，在 `/tmp` 下跑 apply-review 会报 “Reviewed plan source would leave its allowed directory”。
- `--draft-output`、`--out` 必须是**新文件/新目录**，覆盖已有文件会报 “must be a new file”。
- 工作台外壳把业务页放在 iframe 里：外部元素工具点不到 iframe 内部，用截图坐标点击；iframe 内的确认弹窗按钮对坐标点击可能无反应，用 `Tab` + `Enter` 键盘确认。
- 标准列表默认带小计/合计与“已选 N 行”统计，编辑页底部自带“保存为草稿/保存并新增”；这是模板内置能力，原文未声明时不要当成业务规则写进需求。

## 参考索引

| 什么时候读 | 文件 |
| --- | --- |
| 结构化需求 | `references/design-draft-generator/skills/bip-requirement-analyst/SKILL.md` |
| 页面模式与区域结构 | `references/design-draft-generator/references/page-patterns.md` |
| BIP Web 规范摘要 | `references/design-draft-generator/references/bip-web-guidelines.md` |
| 组件选型与表格规范 | `references/design-draft-generator/Tinper-UI-Kit/BIP-UI-Kit/docs/ai-rules.md`、`component-usage.md` |
| 组件 Demo 与示例页 | `references/design-draft-generator/Tinper-UI-Kit/BIP-UI-Kit/`（`showcase/`、`tinper-reference-demos/`、`starter/`） |
| UE 页面规范自检 | `references/ue-check/供应链云/页面规范/*.md`、`references/ue-check/button_spacing_rules.md` |
| 目标洞察交接 | `references/goal-insight/*.md` |
| 用途/外壳/交付格式 | `engine/prototype-builder/workflows/scenario-delivery.md` |
| 明细行、公式、合计 | `engine/prototype-builder/workflows/document-line-items.md` |
| 标准列表细节 | `engine/prototype-builder/workflows/simple-list.md`、`standard-list-summary.md` |
| 引擎完整流程 | `engine/prototype-builder/SKILL.md`、`workflows/production.md`、`rules/delivery.md` |

## 已验证与未验证

已实测通过（2026-12-16，采购订单样例）：prepare → 修订稿 → refresh-review → 审查答案 → apply-review → produce（PASS、需求完成度 FULL）→ `verify.sh` 9 项全过 → `export-static.mjs` 单文件导出；浏览器实操验证了列表渲染、查询过滤、链接进详情、编辑、增行、删行（确认弹窗）、保存跳转详情；`examples/purchase-order/reproduce.sh` 从零复现成功。

未验证：浏览器门禁 `verify.mjs pc --browser`（需联网装 playwright）、像素级还原、`export-code.mjs` 分离代码导出、移动端与看板模板的正式流程、Office 原文解析。

## 禁止事项

- 不手写 HTML/CSS 冒充引擎交付，不用快速通道产物当需求交付。
- 不补造枚举、状态、字段、必填、精度、公式、合计和业务数据。
- 不把默认、推荐项或自己的推测写成用户选择；不支持的布局必须等真实答复。
- 不在 `/tmp` 下跑审查与生产；不改引擎包内文件。
- 不签 FULL 掩盖未实现条款；未实现就写 `unimplemented` + PARTIAL。
