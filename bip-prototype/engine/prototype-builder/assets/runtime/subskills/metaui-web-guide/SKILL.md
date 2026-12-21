---
name: metaui-web-guide
description: MetaUI Web 指南。元数据驱动 UI 的建模方式：实体/字段/视图三层模型、字段类型到控件的映射规则、元数据校验，以及元数据如何落到 BIP 离线交付包。
version: 1.1.0
---

# MetaUI Web Guide — 元数据驱动 UI

> MetaUI 的核心主张：**页面不该手写，应由元数据推导**。本 Skill 说明如何定义元数据、如何映射到控件、以及如何把元数据落进 BIP 离线交付包的 `model.json`。

## 何时使用

- 用户问："元数据怎么定义？"、"字段类型怎么映射控件？"
- 用户提供了字段清单，需要推导页面结构
- 需要把一个实体模型转成可用的列表页 + 详情页 + 编辑页
- `model.json` 不确定该写什么

## 三层模型

```
Entity（实体：业务对象，如 Supplier）
  └── Field（字段：实体的属性，如 supplierName / status / riskLevel）
        └── View（视图：字段在某页面如何呈现，如列表列 / 查询条件 / 表单项）
```

### Entity

| 属性 | 说明 | 示例 |
|---|---|---|
| `code` | 实体编码，全局唯一 | `supplier` |
| `name` | 实体名称 | 供应商 |
| `dataset` | 数据集键名（对应 mock.json 的键） | `supplierLifecycle` |
| `idField` | 主键字段 | `id` |

### Field

| 属性 | 说明 |
|---|---|
| `code` | 字段编码 |
| `name` | 字段显示名 |
| `type` | 数据类型（见映射表） |
| `required` | 是否必填 |
| `enum` | 枚举值（type=enum 时必填） |
| `width` | 列表列宽（可选） |
| `sortable` | 列表是否可排序 |

### View

| 视图 | 说明 |
|---|---|
| `list` | 出现在列表列 |
| `search` | 出现在查询区 |
| `form` | 出现在详情/编辑表单 |
| `detail` | 详情页只读展示 |
| `hidden` | 不出现 |

## 字段类型 → 控件映射

| type | 列表列 | 查询条件 | 表单控件 |
|---|---|---|---|
| `string` | 文本 | Input | Input |
| `text` | 文本（截断） | Input | Textarea |
| `number` | 右对齐数字 | Input(number) | Input(number) |
| `money` | 右对齐 + 千分位 | 区间 Input | Input(number) |
| `date` | 日期格式化 | DatePicker 区间 | DatePicker |
| `enum` | Tag 着色 | Select | Select / Radio |
| `boolean` | 是/否 文本 | Select(全部/是/否) | Switch |
| `reference` | 关联名称 | 关联选择 | 关联选择 + 弹窗 |
| `attachment` | 附件数 | 不查询 | Upload |

## 元数据校验清单

生成前必须确认：

- [ ] 每个实体有唯一 `code` 与 `idField`
- [ ] 每条 mock record 的 `id` 唯一且非空
- [ ] `enum` 类型字段都定义了 `enum` 数组
- [ ] 必填字段在表单视图标注 `required`
- [ ] 查询视图字段数 ≤ 6（超过走高级查询面板）
- [ ] 列表视图字段数 ≤ 12（超过需要横向滚动说明）

## 落到 BIP 交付包

元数据的落地位置是模板的 `model.json`：

```
bip-tailwind/templates/<TemplateKey>/model.json
  ├── dataset        ← Entity.dataset
  ├── columns        ← 所有 view 含 list 的 Field
  ├── searchFields   ← 所有 view 含 search 的 Field
  ├── formFields     ← 所有 view 含 form 的 Field
  └── tabs           ← 明细页签（子实体）
```

## 用法

```bash
# 校验一份元数据
python3 "<skill-root>/scripts/meta.py" --validate <metadata.json>

# 从元数据推导页面结构
python3 "<skill-root>/scripts/meta.py" --derive <metadata.json> --view list

# 查看字段类型映射
python3 "<skill-root>/scripts/meta.py" --mapping money
```

## 与生成链路的关系

```
元数据（Entity/Field/View）
  → metaui-web-guide 推导页面结构
    → ui-structure-analyzer 确认模式
      → prototype-builder（本包运行时）生成 model.json + HTML
```

## 反模式

- ❌ 元数据里塞页面布局信息（布局归模板，不归元数据）
- ❌ 一个字段同时是 `enum` 又给了自由文本值
- ❌ 查询视图放 10 个字段（用户根本不会用）
- ❌ 列表视图导出所有字段（列太多等于没有列）

## 参考索引（按需加载）

| 文件 | 内容 |
|---|---|
| `references/field-type-mapping.md` | 9 类字段类型 → 控件映射 |
| `references/metadata-validation.md` | 7 项元数据校验规则 |
