---
name: ui-restore-guard
description: UI 还原守卫。校验生成页与参考源（截图 / 基准 HTML / 设计稿）的还原度，支持像素级差分与结构级比对，输出差异定位与是否通过的判定。
version: 1.1.0
---

# UI Restore Guard — 还原度守卫

> 生成不等于还原。"生成成功"只说明跑通了，"还原一致"才说明做对了。本 Skill 负责后者。

## 何时使用

- 用户问："和参考稿一样吗？"、"还原度多少？"
- 有基准截图或基准 HTML，需要比对生成结果
- 改动模板/令牌后需要回归验证
- 交付前做最终视觉把关

## 两层校验

### L1 结构级（快，无浏览器）

比对维度：

| 维度 | 说明 |
|---|---|
| 区域存在性 | 查询区 / 工具栏 / 表格 / 分页 / 页签是否都在 |
| 节点数量 | 表格行数、表头列数、页签数、树节点数 |
| 关键属性 | `data-ui` / `data-id` / `class` 是否一致 |
| 文本一致性 | 标题、列头、按钮文案 |
| 资源完整性 | CSS/JS/图片引用无缺失 |

结构结果用于定位问题。不同实现的源码标签或脚本数量不同，不应替代运行页面的结构与像素判断。

### L2 像素级（慢，需浏览器）

用 Playwright + 系统 Chrome 渲染，多视口截图后差分。

| 参数 | 约定 |
|---|---|
| 视口 | 默认 1280 / 1440 两档 |
| 阈值 | RGBA 任一通道不同即计为差异像素 |
| 判定 | 差异像素数为 0 才 PASS；任意非零差异为 FAIL |

**环境差异来源**（必须统一环境，不能豁免）：
- 字体抗锯齿（macOS vs Linux 渲染差异）
- SVG 亚像素渲染
- 图片解码器版本差异

## 输出结构

```
🎯 还原判定
📐 结构比对（逐项 ✅/❌）
🖼 像素比对（每视口差异占比）
🔍 差异定位（区域 + 可能原因）
📎 差分图路径
```

## 差异归因速查

| 差异位置 | 可能原因 |
|---|---|
| 整页偏色 | 主题令牌没注入 / `data-theme` 挂错元素 |
| 表格内容错位 | 列定义顺序不一致 |
| 局部缺失 | 模板字段引用缺失（如 serviceGroups 少一项） |
| 间距不一致 | 密度令牌不同（compact / default / loose） |
| 图标缺失 | sprite id 不匹配 |
| 字体不同 | 参考用了远程字体，离线包回退系统字体 |

## 用法

```bash
# 结构级比对（纯 stdlib，无依赖，任何 python3 都能跑）
python3 "<skill-root>/scripts/guard.py" --source <基准.html> --target <生成.html> --level structure

# 像素级比对（需要 playwright + pillow + Chrome）
python3 "<skill-root>/scripts/guard.py" --source <基准.html> --target <生成.html> \
    --level pixel --viewport 1280,1440

# 指定阈值（默认 0.005）
python3 "<skill-root>/scripts/guard.py" --source A.html --target B.html --level pixel --threshold 0.005
```

> **像素级依赖提示**：`playwright` 常不在默认 `python3` 里。若报 `No module named 'playwright'`，
> 脚本会自动扫描本机并**打印可用的解释器完整命令**，直接复制重跑即可。
> 依赖确实缺失时安装：
> ```bash
> pip install playwright pillow && playwright install chromium
> ```
> 脚本会自动探测系统 Chrome（`/Applications/Google Chrome.app/...`），通常无需额外下载 Chromium。

## 实测记录

| 用例 | 结果 |
|---|---|
| 同页自比 | 差异 0.00% → PASS |
| 详情页 vs 编辑页 | 差异 51.56% → FAIL（结构级同步报 5 项差异） |

判定非恒真，可放心用于回归。

## 判定输出示例

```
🎯 还原判定：PASS（13/14 视口通过）

📐 结构比对
  ✅ 区域存在性：6/6
  ✅ 表格行数：28/28
  ✅ 列头文本：9/9
  ✅ 资源引用：38/38

🖼 像素比对
  ✅ Workbench@1280   0.12%
  ✅ Workbench@1440   0.09%
  ⚠️ WorkbenchShell@1280  0.53% (NEAR)
  ...

🔍 差异定位
  WorkbenchShell@1280：serviceGroups 少一项 → 模板字段引用缺失
```

## 参考索引（按需加载）

| 文件 | 内容 |
|---|---|
| `references/structure-dimensions.md` | L1 结构比对的全部维度 |
| `references/pixel-methodology.md` | L2 像素级方法、噪声源、实测基线 |
| `references/attribution-playbook.md` | 差异归因手册 |

## 与相邻工具的分工

| 工具 | 职责 | 阶段 |
|---|---|---|
| `ui-structure-analyzer` | 生成前识别模式 | 前置 |
| `prototype-builder`（本包运行时） | 生成 | 中置 |
| **ui-restore-guard** | **生成后校验还原度** | **后置** |
| `tinper-debug-process` | 还原失败后排查 | 兜底 |
| `ui-ue-governance` | 合规性（不是还原度） | 并行 |

> 注意：还原度 ≠ 合规性。一个页面可以 100% 还原一个不符合规范的参考稿。两者都要查。
