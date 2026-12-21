# 本地数据集通道（离线）

> 本 skill 保留历史迁移边界，公网能力见 SKILL.md。
> 本文件说明**附加的本地数据集通道**（原版没有），用于公网不可达时降级。

## 数据集位置（按技能包根解析）

```
assets/runtime/design-intelligence/data/
```

| 数据集 | 条目数 | 覆盖 |
|---|---|---|
| colors | 192 | 配色方案 |
| typography | 74 | 字体搭配 |
| charts | 25 | 图表选型 |
| icons | 105 | 图标风格 |
| motion | 17 | 动效参数 |
| landing | 34 | 落地页模式 |
| products | 192 | 产品风格 |
| app-interface | 32 | 应用界面模式 |
| ui-reasoning | 192 | UI 推理依据 |
| ux-guidelines | 119 | UX 指南 |
| styles | 88 | 风格总表 |
| **TOTAL** | **1070** | |

## 用法

```bash
python3 <skill-root>/scripts/research.py --query "enterprise" --limit 5 --evidence
python3 <skill-root>/scripts/research.py --catalog
```

## 定位逻辑

按优先级：`PROTOTYPE_BUILDER_RUNTIME_ROOT` 环境变量 → 旧 `BIP_PROTOTYPE_BUILDER_RUNTIME_ROOT`、`YONDESIGN_RUNTIME_ROOT`、`UXSMART_SKILL_ROOT` 兼容变量 → 随包分发形态（脚本目录上溯三级即运行根 `assets/runtime/`）→ 同级历史目录兼容回退；兼容回退不作为当前随包路径指引。

## 与公网证据的关系

- 本地证据：离线可用、条目固定、覆盖通用模式
- 公网证据：实时、覆盖具体竞品、受可达性限制
- **两者可互补**：先用本地建立基线，再用公网验证具体假设
- 无论哪种，证据都只用于**决策输入**，不进交付包
