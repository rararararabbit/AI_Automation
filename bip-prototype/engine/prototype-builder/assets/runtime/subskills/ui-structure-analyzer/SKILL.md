---
name: ui-structure-analyzer
description: UI 结构分析。输入页面描述、HTML 片段或截图结构，识别页面模式（标准列表/详情/编辑/左树右表/工作台/多表并列），输出结构树、区域切分、组件清单与应命中的 BIP 模板 key。
version: 1.1.0
---

# UI Structure Analyzer — 页面模式识别

> 拿到一个页面（描述 / HTML / 截图结构），先做结构分析再动手生成。避免"看着像列表就套列表模板"导致的返工。

## 何时使用

- 用户给一段 HTML 或页面描述，问"这是什么页面模式"
- 生成前需要确认该命中哪个 BIP 模板
- 用户说"照着这个页面做一个"，需要先拆解结构
- 页面模式判断有歧义（比如左树右表 vs 左表右详情）

## 识别顺序（先看骨架，再看细节）

### 第一层：有没有工作台壳

判断特征：顶部有全局 Logo + 搜索 + 用户头像，左侧有一级/二级导航轨，中间有页签。

| 有壳 | 无壳 |
|---|---|
| 走 `kind=frame` 模板：WorkbenchPreviewFrame / DocumentPreviewFrame；正式v2通过frame=workbench承载业务页 | 进入第二层 |

### 第二层：左侧有没有导航结构

| 左侧结构 | 模式 |
|---|---|
| 分类树（可展开、有父子层级） | `tree-list` / `tree-detail` |
| 单据列表（每行是条记录、有状态） | `records`（左表右详情） |
| 无左侧结构 | 进入第三层 |

### 第三层：主区域是表格还是表单

| 主区域 | 模式 |
|---|---|
| 有查询区 + 工具栏 + 表格 + 分页 | `list` |
| 有分组表单 + 页签明细 + 审计 | `detail` |
| 有可编辑表单 + 底部保存区 | `edit` |
| 有锚点导航 + 长页分段 | `flow` |
| 同一对象可切换标准/流式 | `switch` |
| 多张表并列或主从对比 | `multi` |
| quickApps + serviceGroups 卡片 | `workbench` |

## 输出结构

```
🧭 模式判定
📐 结构树（区域 → 子组件 → 关键字段）
🧩 组件清单（DataTable / SearchForm / Tree / Tabs ...）
🎯 建议命中的模板 key
⚠️ 歧义提示与确认项
```

## 结构树骨架模板

### 标准列表页

```
Page
├── SearchForm（查询区）
│   ├── 字段组（3-4 列栅格）
│   └── 操作（查询 / 重置 / 高级）
├── Toolbar（工具栏）
│   ├── 主操作（新增 / 导入 / 导出）
│   └── 批量操作（选中后出现）
├── DataTable
│   ├── 选择列（checkbox）
│   ├── 业务列（可排序）
│   ├── 操作列（行内按钮）
│   └── 汇总行（可选）
└── Pagination
```

### 标准详情页

```
Page
├── TitleBar（标题 + 编号 + 状态 Tag）
├── ActionBar（编辑 / 删除 / 更多）
├── FormSection（分组表单，可折叠）
│   ├── 基础信息
│   └── 业务信息
├── Tabs
│   ├── 明细（DataTable / EditTable）
│   ├── 操作日志
│   └── 关联单据
└── Audit（创建人 / 创建时间 / 修改人 / 修改时间）
```

### 左树右表

```
Page
├── Tree（左侧固定宽度）
│   └── 节点（data-id 唯一）
└── Right
    ├── SearchForm（受树节点约束）
    ├── DataTable
    └── Pagination
```

## 歧义处理

先核对当前需求与已确认的会话决定；只有影响输出且尚未解决的实质歧义才询问，不因同时命中关键词重复确认。

| 歧义 | 确认问题 |
|---|---|
| 左树右表 vs 左表右详情 | 左侧是分类层级还是业务单据？ |
| 详情页 vs 编辑页 | 页面是可读展示还是可录入提交？ |
| 标准 vs 流式 | 需要锚点长浏览还是分组短浏览？ |
| 工作台壳 vs 独立页 | 要带全局导航壳还是只做内容区？ |

## 用法

```bash
# 从描述识别
python3 "<skill-root>/scripts/analyze.py" --desc "左侧是分类树，右侧是供应商列表表格"

# 从 HTML 文件识别
python3 "<skill-root>/scripts/analyze.py" --html <file.html>

# 列出所有支持的模式
python3 "<skill-root>/scripts/analyze.py" --list
```

## 下游衔接

脚本从包内 `bip-tailwind/templates/manifest.json` 按kind读取可用模板，不依赖当前工作目录。正式v2业务模板支持标准列表、浏览、编辑、流式详情和布局切换详情；工作台壳是frame配置，其他登记模式仅为参考演示。未知描述或无对应模板返回非零，不自动回退工作台。结构树中的组件/动作是形态参考，实际字段动作须通过生产契约，不能以识别结果签发完成。

本子skill面向PC结构识别。移动需求直接按父skill的 `mobile-tailwind/INSTANCE-CONTRACT.md` 和template-catalog.json处理，不使用PC模板key。

识别完成后按正式支持范围交给 `prototype-builder`（本包运行时主入口）：

```
ui-structure-analyzer（模式识别）
  → 原型构建师运行时（模板命中 + 生成）
    → ui-restore-guard（还原校验）
    → tinper-debug-process（异常排查）
```

## 参考索引（按需加载）

| 文件 | 内容 |
|---|---|
| `references/pattern-catalog.md` | 页面模式目录 + 三层判定规则 |
| `references/ambiguity-guide.md` | 歧义消解问法（二选一确认句式） |
