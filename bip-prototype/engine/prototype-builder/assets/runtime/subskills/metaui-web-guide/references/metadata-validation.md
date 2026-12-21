# 元数据校验规则

`meta.py --validate <metadata.json>` 的 7 项校验。

| 校验项 | 规则 | 级别 |
|---|---|---|
| entity_code | 每个实体有唯一 `code` | error |
| id_field | 每个实体有 `idField` | error |
| record_id | 每条 record 的 id 唯一且非空 | error |
| enum_defined | `enum` 类型字段都定义了 `enum` 数组 | error |
| required_flag | 必填字段必须在 `form` 视图 | error |
| search_count | 查询视图字段数 ≤ 6 | warn |
| list_count | 列表视图字段数 ≤ 12 | warn |

## error 与 warn 的区别

- **error**：必须修，否则生成会出问题
- **warn**：建议修，超限时体验会下降
  - 查询字段 > 6 → 建议走高级查询面板
  - 列表字段 > 12 → 需横向滚动，建议精简

