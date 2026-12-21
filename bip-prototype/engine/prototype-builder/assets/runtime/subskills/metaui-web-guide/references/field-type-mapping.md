# 字段类型 → 控件映射

元数据驱动的核心映射表。改元数据即改页面，不需要改生成链路。

| 类型 | 列表视图 | 查询视图 | 表单视图 |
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

## 视图取值

`list` / `search` / `form` / `detail` / `hidden`

## 派生规则

- 表单控件由 `type` 自动推导，不需要手写
- `enum` 字段必须定义 `enum` 数组，否则校验报错
- `money` 自动右对齐 + 千分位，不需要额外配置
