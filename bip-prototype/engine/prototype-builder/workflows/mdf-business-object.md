# BIP 业务对象需求文档

标准 BIP PC、移动生产在 HTML 目录内自动生成 `business-object-requirements/<实体>.md`，每个有内部详情／编辑页的业务对象一份，格式见 [空模板](../assets/runtime/references/mdf-business-object-template.md)。文档与 HTML 一起进入交付清单、哈希、复用和流程图内嵌包，不另走一次页面生成。

## 生成依据

只取最终详情／编辑页绑定的字段及实际存储的明细集合；同实体多页合并。忽略工作台首页、壳、导航、列表列、搜索条件、按钮和表单分组。外部关联列表不是本对象子表；不能从样例数据推断字段、默认值或唯一性。当前标准运行时没有真实孙表交互，未声明孙表时留空说明，不编造层级。

主表字段来自 PC `config.groups[].fields` 或移动 `fields`；子表来自 PC 非 `relatedRecords` 的 `tabs → tables` 或移动 `collections`。字段默认值取新建初始化，不取已有记录。展示金额是数值，禁用／只读不等于隐藏，业务标识不自动等于唯一键。列表由 MDF 后续生成；模板生成后的其它 UI 细节再调整。

## 在计划中填写业务语义

按需求为 `plan.entities.<实体>.mdf` 填名称、业务分类及无法从控件确定的参照／枚举。它随实例摘要封存；不会调用后台或创建平台元数据。示例（仅表示结构，名称与选项须换为本次需求）：

```json
{
  "name": "采购订单",
  "code": "purchase_order",
  "category": "单据类",
  "tableCode": "PurchaseOrder",
  "scenarios": [],
  "publicReference": false,
  "dataAuth": false,
  "fields": {
    "supplier": {"type": "quote", "reference": "供应商"},
    "status": {"type": "singleOption", "reference": "新建:订单状态"}
  },
  "details": {
    "lines": {
      "name": "采购明细",
      "code": "PurchaseOrderLine",
      "fields": {"material": {"type": "quote", "reference": "物料"}}
    }
  },
  "enums": [
    {"name": "订单状态", "options": [
      {"code": "draft", "name": "草稿", "sort": 1},
      {"code": "submitted", "name": "已提交", "sort": 2}
    ]}
  ]
}
```

`category` 只能是“档案类”或“单据类”。业务场景按需求填，不能因为页面有流程页签就自动启用审批流。公共参照缺省按附件规则：档案类是、单据类否；数据权限缺省否。对象编码可留空，填写时用 snake_case；主／子表编码用 PascalCase。字段补充项可填 `type/code/reference/hidden/unique/remarks`；字段编码用 camelCase。元数据键必须对应实际详情字段，`details` 的键必须对应实际明细来源，不能用它补造隐藏字段或表。

`type` 使用附件支持的 MDF 类型（如 text、bigText、int、number、switch、date、dateTime、singleOption、multipleOption、quote、quoteList）或相应中文名称。参照填“部门”等业务名称，本应用参照用“本应用:对象名称”；已有枚举用“已有:名称或编码”；新枚举用“新建:名称”，并在 `enums` 完整列出选项编码、名称和排序。不能把供应商选择器凭空定义为枚举，不能编造平台 ID、参照编码或枚举 URI。

日期、日期时间和纯时间控件按明确的 `temporal.kind` 分别映射为 `date`、`dateTime`、`time`。月份的 `YYYY-MM` 和日期／月份／时间／日期时间范围的 `[开始,结束]`（空值 `[]`）已有原型语义，但本包 MDF 契约尚未定义对应字段映射。此时保留原字段、格式和完整原值，文档以 `NEEDS_REVIEW` 标明转换能力边界；不重复归因为字段语义未声明，不自动改成文本或单日期，也不拆出未声明的字段。仅补填一个已有 MDF 类型不能证明这些值已经获得规范支持。真正缺少 MDF 类型、参照／枚举目标或存在跨页冲突的字段仍须分别列出具体问题。

单字段 `unique:true` 表示全表唯一，须有业务依据；不可把当前单据内去重写成全表唯一。主表或相应 `details` 可填 `uniqueConstraints:[{"fields":["externalNo","businessDate"],"message":"记录不能重复"}]`，字段须真实存在；参照、多选参照、上级表引用不支持唯一约束。平台内置审计字段以及业务场景自动生成的字段不重复声明。

## 交付检查

核对八个章节、十列表格及末尾完整“生成要求”。没有子表、孙表、新枚举或联合唯一约束时写明无，不保留待填的假数据行。文件路径和逐对象状态在 `delivery-manifest.json.businessObjectRequirements`；`READY` 表示声明可按此模板交接，仍不表示平台编译或后台验证通过。`NEEDS_REVIEW` 的具体缺项在 `objects[].issues` 和文档中列明；旧计划仍可产出原型，不自动把缺失分类／参照语义猜成正确定义，也不为此重复逐句审查。没有内部详情页时为 `NOT_APPLICABLE`，说明缺少详情依据，不能拿列表反推模型。
