---
name: creative-brain
description: 当用户需要从自然语言关键词获取视觉方向（风格、配色、字体、UX 指南、图表、动效）时触发。输入 2-5 个关键词（如"供应商管理 B2B 企业 沉稳"），输出结构化方向建议（pattern / style / colors / typography / anti-patterns）。可用于设计稿落地前的方向对齐、跨设计语言迁移、可视化方案参考。桥接 原型构建师运行时的 design-intelligence 子模块，可在交付前收敛视觉方向。注意：本 skill 只输出方向参考，不直接生成页面。
version: 1.0.0
---

# Creative Brain — 视觉方向检索

> 关键词 → 视觉方向建议。基于包内 `assets/runtime/design-intelligence/` 数据集与 search.py 检索引擎。

## 何时使用

- 用户说："我要做 XX 系统，风格要 XX"、"有什么合适的配色建议"、"调研竞品视觉风格"
- 场景：设计落地前的方向对齐、跨设计语言迁移、可视化方案参考
- 不使用时机：已经决定走 BIP 标准令牌时（直接用 原型构建师默认红/蓝主题）

## 输入

- **必填**：2-5 个关键词（中文 / 英文均可，建议混用）
- **可选**：
  - `--design-system`：BIP 标准设计系统风格
  - `--domain <style|color|typography|ux|chart|gsap>`：限定检索域
  - `--stack <react|vue|...>`：限定技术栈
  - `-p <project>`：项目命名空间（影响 catalog 推荐）

## 命令

> `<bip-runtime>` 指 原型构建师运行根：本技能包内为 `assets/runtime/`（从本目录相对即 `../../`）；独立安装时设环境变量 `PROTOTYPE_BUILDER_RUNTIME_ROOT` 指向解压后的运行根。旧环境变量只读兼容。

```bash
python3 "<bip-runtime>/design-intelligence/scripts/search.py" \
  "<关键词1> <关键词2> ..." \
  --design-system -p "<项目名>"
```

## 输出结构

```
🎯 Pattern      <模式名>
🎨 Style        <风格描述>
🌈 Colors       <主色/辅色 hex>
🔤 Typography   <字体方案>
⚠️  Anti-patterns  <应避免的反模式>
```

## 示例

```bash
python3 "<bip-runtime>/design-intelligence/scripts/search.py" \
  "供应商管理 B2B 企业 沉稳 蓝色" --design-system -p "supplier-lifecycle"
```

## 与 原型构建师运行时的协作

| 阶段 | 工具 |
|---|---|
| 视觉方向 | **creative-brain**（本 skill） → 输出方向建议 |
| 模式识别 / 页面生成 | 原型构建师运行时（本包主入口） → 输出 BIP 离线交付包 |

**重要**：creative-brain 的输出只作为"视觉方向参考"，最终落地仍以 BIP 令牌（红/蓝主题）为准；不把泛化配色硬编码进页面。

## 数据来源

依赖 `<bip-runtime>/design-intelligence/data/` 下的 12 个 CSV：
- `app-interface.csv` — 应用界面分类
- `catalog-summary.json` — 目录总览
- `charts.csv` — 图表推荐
- `colors.csv` — 配色方案
- `icons.csv` — 图标分类
- `landing.csv` — 着陆页样式
- `motion.csv` — 动效方案
- `google-fonts.csv` / `google-font-licenses.json` — 字体
- `data-provenance.json` — 数据来源溯源

## 失败回退

找不到 原型构建师运行根目录时，`creative-brain` 桥接脚本以退出码 2 提示：
```
❌ 原型构建师运行根目录未找到
已尝试 $PROTOTYPE_BUILDER_RUNTIME_ROOT 与随包分发位置（脚本上两级）。
请安装完整 原型构建师技能包，或 export PROTOTYPE_BUILDER_RUNTIME_ROOT=<解压目录>/assets/runtime
```
旧环境变量 `UX_YONDESIGN_TAILWIND_ROOT`、`UX_SMARTBUILDER_TAILWIND_ROOT` 继续兼容读取（命中时 stderr 提示），登记见技能根迁移说明。
