---
name: ui-ue-governance
description: BIP UI/UX 治理入口。回答全局规则、页面模式、设计令牌、验证规范、创意 handoff 等问题；提供治理检查清单，可被其他 skill 引用做 UI/UX 评审。
version: 1.1.0
---

# UI/UX Governance — BIP 设计治理

> 本 Skill 是 原型构建师运行时的治理侧入口，回答「这个设计是否符合 BIP 规范」「页面该用哪种模式」「验收要注意什么」这类问题。
>
> 被 原型构建师运行时在生成阶段引用，也可以独立使用做设计评审。

## 何时使用

- 用户问："BIP 页面有什么全局规则？"
- 用户问："列表页和详情页有什么区别？"
- 用户问："这个页面模式该怎么选？"
- 用户问："验收要检查哪些项？"
- 用户问："创意稿怎么 handoff 给生成链路？"
- 生成 BIP 页面时需要确认设计符合规范
- 做 UI/UX 对审 / 治理评审

## 输入

- **关键词**：如 "全局规则"、"列表页"、"工作台"、"验收"、"handoff"
- **问题类型**（可选）：`rules` / `pattern` / `validation` / `handoff` / `checklist`

## 输出结构

```
📜 规范来源
🎯 核心规则
📐 页面模式
✅ 验收清单
🎨 创意 handoff
📎 参考文件
```

## 用法

```bash
# 查全局规则
python3 "<skill-root>/scripts/check.py" --topic rules

# 查页面模式
python3 "<skill-root>/scripts/check.py" --topic pattern --kind list

# 查验收规范
python3 "<skill-root>/scripts/check.py" --topic validation

# 查 handoff 契约
python3 "<skill-root>/scripts/check.py" --topic handoff

# 对某个交付包做治理检查
python3 "<skill-root>/scripts/check.py" --package <交付包目录>
```

## 与 原型构建师运行时的关系

| 阶段 | Skill |
|---|---|
| 视觉方向 | creative-brain |
| 页面生成 | 原型构建师运行时（本包 `SKILL.md` 主入口） |
| **UI/UX 治理** | **ui-ue-governance**（本 Skill） |

## 核心规范索引

以下 `packs/` 路径以技能包根为基准：

| 主题 | 文件 |
|---|---|
| 全局规则 | `references/design-principles.md` |
| 页面模式 | `references/page-patterns.md` |
| 治理检查清单 | `references/governance-checklist.md` |
| 源规范 | `packs/bip-web/runtime/bip-tailwind/ref/10-global-ui-ue.md` |
| 列表页规范 | `packs/bip-web/runtime/bip-tailwind/ref/20-list-page.md` |
| 详情/编辑规范 | `packs/bip-web/runtime/bip-tailwind/ref/21-detail-edit-page.md` |
| 工作台壳规范 | `packs/bip-web/runtime/bip-tailwind/ref/22-workbench-shell.md` |
| 工作台首页规范 | `packs/bip-web/runtime/bip-tailwind/ref/23-workbench-home.md` |
| 左树右表规范 | `packs/bip-web/runtime/bip-tailwind/ref/24-left-tree-right-table.md` |
| 验证规范 | `packs/bip-web/runtime/bip-tailwind/ref/30-validation.md` |
| 创意 handoff | `../../../../packs/bip-web/runtime/bip-tailwind/CREATIVE_HANDOFF.md` |
| 决策日志 | `packs/bip-web/runtime/bip-tailwind/ref/50-decision-log.md` |

## 失败回退

未找到 原型构建师运行时（主技能）时，`scripts/check.py` 返回（与脚本输出一致）：

```
❌ 未找到 原型构建师运行时（主技能）
请安装完整 原型构建师技能包（运行根为 assets/runtime/），或设置 PROTOTYPE_BUILDER_RUNTIME_ROOT 指向运行根；
同级历史技能目录仅作兼容回退；当前使用 原型构建师运行根。
```

核心规范索引表中的 `packs/...` 路径以技能包根为基准；
`--topic validation|handoff` 直接读取真实 `packs/bip-web/runtime/bip-tailwind/ref/`，缺文件时回落本 Skill `references/` 摘要。
