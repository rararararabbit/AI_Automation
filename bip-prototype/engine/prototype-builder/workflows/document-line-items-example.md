# PC 表头与明细最小结构示例

仅用于理解结构，以下需求、单据和字段均为模拟示例，不代表用户业务。先逐字保存用户自己的需求，逐项审查后再改写自己的计划。字段、动作和示例记录应以本次真实需求为依据。不要把实例中的 PARTIAL 或空的 unimplemented 复制为用户需求已实现的证明。

明细只示范文本和数字输入以及增删行，不支持由此推断金额自动计算、字段数值范围、条件禁用或用户实际要求的状态规则；如这些规则尚未实现，应如实登记未实现并停止声称完整交付。详情页 tab `detail` 与编辑页 tab `material` 都使用 source `detail`，行数据存于记录的 `details.detail`。编辑页表的 editable 是列属性；明细表不要写 pagination。若要求保存后进详情，必须额外配置已存在的同实体 `routes.detail` 和带真实原文依据的 `saveNavigation`；本示例沿用默认保存去向。

以下是示例需求 `requirements.md`：

```text
制作采购订单列表页，字段有订单号、供应商、金额、状态、下单日期，要能查询、新增、编辑、删除和高级查询。本次不生成业务流程图。
详情和编辑展示物料明细，包含物料编码和数量，编辑支持增行、删行。
```

以下是与上面示例需求配套的完整 `plan.json`：

```json
{
  "version": 1,
  "name": "purchase-order-list",
  "terminal": "pc",
  "title": "采购订单列表",
  "requirement": "requirements.md",
  "frame": "workbench",
  "theme": "red",
  "semanticReview": {
    "status": "complete",
    "method": "agent",
    "reviewer": "agent",
    "findings": [
      {
        "id": "identity-entry",
        "title": "核对本实体编码和名称入口",
        "summary": "订单号是采购订单编码，供应商是关联对象；原文未列出订单名称。",
        "sourceQuote": "订单号、供应商、金额、状态、下单日期",
        "status": "resolved",
        "resolution": {
          "decision": "订单号打开同一订单详情，保留模板默认的同实体编辑入口；供应商保持普通文本，不虚构订单名称。",
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        },
        "deliveredBy": [
          "field:PurchaseOrderList.orderNo",
          "action:PurchaseOrderList.browse",
          "page:PurchaseOrderDetail"
        ]
      }
    ],
    "rules": [],
    "unresolved": []
  },
  "entities": {
    "purchaseOrder": {
      "identity": "orderNo",
      "fields": [
        {
          "key": "orderNo",
          "label": "订单号",
          "type": "text",
          "display": "link",
          "linkTarget": {
            "entity": "purchaseOrder",
            "page": "PurchaseOrderDetail",
            "relation": "same-record",
            "sourceQuote": "订单号"
          },
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        },
        {
          "key": "supplier",
          "label": "供应商",
          "type": "text",
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        },
        {
          "key": "amount",
          "label": "金额",
          "type": "money",
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        },
        {
          "key": "status",
          "label": "状态",
          "type": "text",
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        },
        {
          "key": "orderDate",
          "label": "下单日期",
          "type": "date",
          "sourceQuote": "订单号、供应商、金额、状态、下单日期"
        }
      ],
      "records": [
        {
          "orderNo": "PO-DEMO-001",
          "supplier": "模拟供应商甲",
          "amount": 100,
          "status": "",
          "orderDate": "2026-01-01",
          "details": {
            "detail": [
              {
                "id": "d1",
                "itemCode": "DEMO-101",
                "quantity": 2
              }
            ]
          }
        },
        {
          "orderNo": "PO-DEMO-002",
          "supplier": "模拟供应商乙",
          "amount": 200,
          "status": "",
          "orderDate": "2026-01-02",
          "details": {
            "detail": [
              {
                "id": "d2",
                "itemCode": "DEMO-102",
                "quantity": 3
              }
            ]
          }
        }
      ]
    }
  },
  "pages": [
    {
      "key": "PurchaseOrderList",
      "title": "采购订单列表",
      "kind": "list",
      "entity": "purchaseOrder",
      "actions": [
        "search",
        "advanced-search",
        "browse",
        "create",
        "edit",
        "delete"
      ],
      "sourceQuote": "制作采购订单列表页，字段有订单号、供应商、金额、状态、下单日期，要能查询、新增、编辑、删除和高级查询",
      "config": {
        "linkNavigationRequired": true
      },
      "routes": {
        "detail": "PurchaseOrderDetail",
        "edit": "PurchaseOrderEdit"
      },
      "query": [
        {
          "key": "orderNo",
          "label": "订单号或供应商",
          "type": "text",
          "filterKeys": [
            "orderNo",
            "supplier"
          ]
        }
      ]
    },
    {
      "key": "PurchaseOrderDetail",
      "title": "采购订单详情",
      "kind": "detail",
      "entity": "purchaseOrder",
      "detailEditPolicy": {
        "mode": "editable",
        "sourceQuote": "订单号"
      },
      "actions": [
        "edit",
        "return"
      ],
      "sourceQuote": "制作采购订单列表页，字段有订单号、供应商、金额、状态、下单日期，要能查询、新增、编辑、删除和高级查询",
      "routes": {
        "list": "PurchaseOrderList",
        "edit": "PurchaseOrderEdit"
      },
      "config": {
        "tabs": [
          {
            "key": "detail",
            "label": "物料明细",
            "source": "detail"
          }
        ],
        "tables": {
          "detail-detail": {
            "columns": [
              {
                "key": "itemCode",
                "label": "物料编码",
                "type": "text",
                "width": 150
              },
              {
                "key": "quantity",
                "label": "数量",
                "type": "number",
                "width": 100
              }
            ]
          }
        }
      }
    },
    {
      "key": "PurchaseOrderEdit",
      "title": "采购订单编辑",
      "kind": "edit",
      "entity": "purchaseOrder",
      "actions": [
        "save",
        "cancel",
        "return",
        "add-row",
        "delete-row"
      ],
      "sourceQuote": "详情和编辑展示物料明细，包含物料编码和数量，编辑支持增行、删行。",
      "routes": {
        "list": "PurchaseOrderList"
      },
      "config": {
        "tabs": [
          {
            "key": "material",
            "label": "物料明细",
            "source": "detail"
          }
        ],
        "tables": {
          "detail-material": {
            "columns": [
              {
                "key": "itemCode",
                "label": "物料编码",
                "type": "text",
                "width": 150,
                "editable": true
              },
              {
                "key": "quantity",
                "label": "数量",
                "type": "number",
                "width": 100,
                "editable": true
              }
            ]
          }
        }
      }
    }
  ],
  "businessFlowDiagram": {
    "choice": "skip",
    "sourceQuote": "本次不生成业务流程图"
  },
  "requirementCoverage": {
    "unimplemented": [],
    "approximated": []
  },
  "requirementAttestation": {
    "delivered": "PARTIAL",
    "reason": "待浏览器验证查询、新增、编辑、删除和高级查询。"
  }
}
```

```sh
node scripts/requirement-plan.mjs prepare --requirement "/项目/requirements.md" --terminal pc --memory "/项目" --recommend-output "/项目/recommendation.json"
node scripts/produce.mjs --plan "/项目/plan.json" --project "/项目" --out "/项目/delivery" --business-flow-diagram skip
```

原例声明的流程图选择为 skip；实际用户没有明确选择时不能照搬，必须按真实选择执行。生成成功不等于完整业务验收，需独立检查明细增删、保存、浏览以及需求中特别声明的规则。
