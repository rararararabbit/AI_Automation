---
name: creative-brain-vscode
description: 编辑器与开发者工具场景的视觉方向。覆盖 VSCode 风格配色、终端主题、CLI 输出、代码高亮、IDE 面板布局、深色/浅色并行方案，产出可直接落地的令牌集。
version: 1.1.0
---

# Creative Brain VSCode — 开发者工具视觉方向

> `creative-brain` 处理通用产品视觉；本 Skill 专攻**开发者工具场景**（IDE / CLI / 终端 / 控制台 / 代码展示），这类场景的配色逻辑和业务后台完全不同。

## 何时使用

- 用户问："CLI 界面怎么配色？"、"终端主题怎么定？"
- 设计 IDE 面板、代码编辑器、日志控制台
- 需要深色/浅色并行方案（布局内容一致，仅令牌不同）
- 参考主流 CLI / 终端配色（Oh My Zsh / iTerm2 / Windows Terminal 等）

## 开发者工具场景的三个特殊性

| 特殊性 | 影响 |
|---|---|
| 长时间注视 | 需低对比度背景（纯黑 #000 反而更累，推荐 #1E1E1E 类深灰） |
| 语义色彩密集 | 代码高亮同时要区分 8-12 类 token，色相必须拉开 |
| 信息密度极高 | 行高/间距可压缩，但不能牺牲可扫描性 |

## 语义色板（必须区分的 token 类别）

| 类别 | 语义 | 深色建议 | 浅色建议 |
|---|---|---|---|
| 关键字 | keyword | 蓝紫 #C586C0 | 蓝 #0000FF |
| 字符串 | string | 橙绿 #CE9178 | 棕 #A31515 |
| 注释 | comment | 灰绿 #6A9955 | 绿 #008000 |
| 数字 | number | 浅绿 #B5CEA8 | 深绿 #098658 |
| 函数名 | function | 黄 #DCDCAA | 紫 #795E26 |
| 变量名 | variable | 浅蓝 #9CDCFE | 蓝 #001080 |
| 类型 | type | 青 #4EC9B0 | 青 #267F99 |
| 错误 | error | 红 #F14C4C | 红 #E51400 |
| 警告 | warning | 黄 #CCA700 | 黄 #BF8803 |
| 成功 | success | 绿 #89D185 | 绿 #388A34 |

## 深色/浅色并行规范

用户偏好**两套并行、布局和内容完全一致**，只换令牌。

| 规则 | 说明 |
|---|---|
| 布局不动 | 两套方案的区域划分、间距、字号完全相同 |
| 只换令牌 | 通过 `data-theme="dark"|"light"` 切换 |
| 对比度双达标 | 两套都要满足 WCAG AA（正文 4.5:1） |
| 语义色各自调 | 不是简单反色，深/浅需各调一遍色值 |
| 截图对齐 | 输出时左右并排，方便逐区域对比 |

## CLI / 终端配色要点

| 项 | 约定 |
|---|---|
| 背景 | 深色 #1E1E1E ~ #2D2A2E，浅色 #FFFFFF ~ #F5F5F5 |
| 提示符 | 用语义色区分（成功绿 / 错误红 / 路径青） |
| 日志分级 | ERROR 红 / WARN 黄 / INFO 默认 / DEBUG 灰 |
| 进度条 | 主色填充 + 低对比轨道 |
| 表格输出 | 边框用低对比线，表头加粗 |
| 可点击 | 链接用主色 + 下划线，hover 加强 |

## 面板布局模式

### IDE 三区布局

```
┌─────────────────────────────────────┐
│ 顶栏（菜单 / 命令面板 / 状态）        │
├──────┬──────────────────────┬───────┤
│ 活动栏 │  编辑区（页签 + 代码）  │ 侧边栏 │
│ (窄轨) │                      │ (面板) │
├──────┴──────────────────────┴───────┤
│ 状态栏（分支 / 错误数 / 行号 / 编码）  │
└─────────────────────────────────────┘
```

### CLI 输出布局

```
$ command --flag value
  ├─ 状态行（图标 + 语义色 + 文案）
  ├─ 数据表（可选）
  └─ 汇总行（耗时 / 数量）
```

## 输出结构

```
🎯 场景判定（IDE / CLI / 终端 / 控制台）
🎨 令牌集（深 + 浅各一套，可直接复制）
📐 布局模式
🖼 深色 | 浅色 并排说明
⚠️ 无障碍与可读性检查
```

## 用法

```bash
# 按场景拿令牌
python3 "<skill-root>/scripts/vscode.py" --scenario cli --mode dark,light

# 查语义色板
python3 "<skill-root>/scripts/vscode.py" --semantic keyword --mode dark

# 对比度自检
python3 "<skill-root>/scripts/vscode.py" --contrast "#1E1E1E" "#D4D4D4"
```

## 参考索引（按需加载）

| 文件 | 内容 |
|---|---|
| `references/semantic-palette.md` | 10 类语义色板（深/浅） |
| `references/scenario-tokens.md` | 四套场景令牌集（IDE / CLI / 终端 / 控制台） |
| `references/accessibility.md` | 长时间注视场景的可读性要求 |

## 兄弟 Skill

| 需求 | Skill |
|---|---|
| 通用产品视觉方向 | `creative-brain` |
| 开发者工具视觉方向 | **creative-brain-vscode**（本 Skill） |
| 落 BIP 令牌 | `prototype-builder`（本包运行时主入口） |
| 找证据 | `design-research-operator` |
