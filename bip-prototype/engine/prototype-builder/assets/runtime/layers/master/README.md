# Master Layer — 治理层

> 回答「应该是什么样」。本层只定义规范，**不产出任何可交付物**。

## 职责

| 职责 | 说明 |
|---|---|
| 定义规范真源 | 页面模式、全局 UI/UE 规则、组件契约、验证口径 |
| 维护设计令牌 | 品牌色、间距、字阶、密度的唯一出处 |
| 记录决策 | 每次争议与例外都落决策日志，可追溯 |
| 裁决例外 | 什么样的差异算缺陷、什么样的算可接受噪声 |

## 不做什么

- ❌ 不生成页面（归 Developer）
- ❌ 不写构建脚本（归 Developer）
- ❌ 不产出交付包（归 User）

## 使用者

- 设计系统维护者：新增/修订规范
- 治理评审：判断某个产物是否符合规范
- Skill 开发者：改实现前来这里查"应该是什么样"

## 真源清单

| 文件 | 作用 | 改动的后果 |
|---|---|---|
| `bip-tailwind/ref/00-index.md` | 原生规范与正式v2范围索引 | 区分7类正式业务模板和其他参考演示 |
| `bip-tailwind/ref/10-global-ui-ue.md` | 全局 UI/UE 规则 | 影响所有页面模式 |
| `bip-tailwind/ref/20-list-page.md` | 标准列表页规范 | 影响 list / tree-list |
| `bip-tailwind/ref/21-detail-edit-page.md` | 详情/编辑页规范 | 影响 detail / edit / flow / switch |
| `bip-tailwind/ref/22-workbench-shell.md` | 工作台壳规范 | 壳结构参考；当前登记以manifest为准 |
| `bip-tailwind/ref/23-workbench-home.md` | 工作台首页规范 | 影响 workbench 模板 |
| `bip-tailwind/ref/24-left-tree-right-table.md` | 左树右表规范 | 影响 tree-* 模板 |
| `bip-tailwind/ref/30-validation.md` | 验证规范 | **影响 verify.sh 的判定口径** |
| `../../../../packs/bip-web/runtime/bip-tailwind/CREATIVE_HANDOFF.md` | 创意 handoff 契约 | 影响 creative-brain 衔接 |
| `bip-tailwind/ref/50-decision-log.md` | 决策日志（自动追加） | 只增不改 |
| `bip-tailwind/tokens.json` | 设计令牌 | 影响全部产物配色 |
| `bip-tailwind/EXCEPTIONS.md` | 例外口径 | 决定差异算不算缺陷 |
| `bip-tailwind/CORRECTION.md` | 更正记录 | 历史修正留痕 |
| `bip-tailwind/INTERACTION_MATRIX.md` | 交互矩阵 | 影响行为模块注册 |
| `bip-tailwind/CREATIVE_HANDOFF.md` | 创意交接 | 影响视觉方向落地 |
| `bip-tailwind/SPEC.md` | **Master ↔ Developer 契约** | 两边都要同步 |
| `design-intelligence/data/` | 视觉方向数据集（1070 条） | 影响 creative-brain 输出 |

## 变更流程

```
1. 在对应 ref/*.md 修改规范
2. 若影响构建实现 → 同步 SPEC.md
3. 在 ref/50-decision-log.md 追加一条决策（说明改了什么、为什么）
4. 通知 Developer 层对齐实现
5. 由 User 层的 verify.sh 回归验证
```

## 决策日志的自动追加

`bip-tailwind/scripts/pre-build-checklist.mjs` 会在每次构建前置检查时，
自动向 `ref/50-decision-log.md` 追加一条记录（时间戳 / 业务名 / 主题 / 页面 / 7 项检查结果）。

- 默认开启，可用 `--append-decisions=false` 关闭
- 插入位置固定在 `## 待决策` 之前，保证该章节永远在末尾
- 失败场景同样记录（便于回溯"哪次卡在哪"）

## 边界提醒

- 规范改动**必须**留决策日志，不允许静默修改
- 例外（EXCEPTIONS.md）只描述差异，**不**作为放宽标准的理由
- 令牌值不允许在页面内硬编码，这是 Master 与 Developer 的硬边界
