# PC 左树右表生成示例

先按[用途与交付](scenario-delivery.md)分别确认用途和明确壳选择，并绑定本任务 `usageIntent`。下方 workbench 示例仅用于已确认带壳的演示／调研，不能替用户确定用途或壳选择；代码用途须有用户明确无壳原句，再使用无壳＋分离文件的正常交付路径。壳选择缺失、无法判断或冲突时先澄清；已有明确用途和有效壳选择的续改不重复问。

仅适用于单个业务对象的 PC 分类树和列表，且原文明确分类节点、父子关系、字段和所需动作。保持原文逐字，示例仅演示 schema 和虚构数据，必须逐项替换，不自动为用户新增浏览、编辑、删除或流程图。若用户要求其他动作或详情，按完整契约审查并加真实页面与路由；分类可编辑时该字段必须是必填选项且值与节点 ID 匹配。

本例只声明查询与分类切换，不创建详情页和编辑动作。数据为模拟主机与模拟配件，不能复制到用户项目。节点 ID 在本例已明确写在需求中，记录字段保存匹配的 ID 而不是标签；树选择父节点时包含子节点记录。

以下是本例需求，保存为 `requirements.md`：

```text
制作物料分类树表，显示编码、名称、分类，支持查询。分类树包含设备(device)和配件(parts)，设备下有主机(main)。模拟记录编码 M-001、名称 模拟主机、分类 主机；编码 M-002、名称 模拟配件、分类 配件。本次不生成业务流程图。
```

以下是对应 `plan.json`。`sourceQuote` 保持原文连续文字；`attested` 只登记无法直接推断的数据及树范围，使用存在的控制键，不代表语义或视觉已验收；不能将示例的 PARTIAL 当作当前用户需求结论。

```json
{
  "version": 1,
  "name": "materials-tree",
  "terminal": "pc",
  "title": "物料分类",
  "requirement": "requirements.md",
  "frame": "workbench",
  "theme": "red",
  "semanticReview": {
    "status": "complete",
    "method": "agent",
    "reviewer": "agent",
    "findings": [],
    "rules": [],
    "unresolved": []
  },
  "entities": {
    "material": {
      "identity": "code",
      "fields": [
        {
          "key": "code",
          "label": "编码",
          "type": "text",
          "sourceQuote": "编码、名称、分类"
        },
        {
          "key": "name",
          "label": "名称",
          "type": "text",
          "sourceQuote": "编码、名称、分类"
        },
        {
          "key": "category",
          "label": "分类",
          "type": "text",
          "sourceQuote": "编码、名称、分类"
        }
      ],
      "records": [
        {
          "code": "M-001",
          "name": "模拟主机",
          "category": "main"
        },
        {
          "code": "M-002",
          "name": "模拟配件",
          "category": "parts"
        }
      ]
    }
  },
  "pages": [
    {
      "key": "MaterialTree",
      "title": "物料分类",
      "kind": "tree-list",
      "entity": "material",
      "actions": [
        "search"
      ],
      "sourceQuote": "制作物料分类树表，显示编码、名称、分类，支持查询",
      "tree": {
        "field": "category",
        "nodes": [
          {
            "id": "device",
            "label": "设备",
            "children": [
              {
                "id": "main",
                "label": "主机"
              }
            ]
          },
          {
            "id": "parts",
            "label": "配件"
          }
        ],
        "selected": "device",
        "expanded": [
          "device"
        ]
      },
      "query": [
        {
          "key": "name",
          "label": "名称",
          "type": "text",
          "filterKeys": [
            "name"
          ]
        }
      ]
    }
  ],
  "businessFlowDiagram": {
    "choice": "skip",
    "sourceQuote": "本次不生成业务流程图"
  },
  "requirementCoverage": {
    "unimplemented": [],
    "approximated": [],
    "attested": [
      {
        "sourceQuote": "分类树包含设备(device)和配件(parts)，设备下有主机(main)",
        "evidence": "page:MaterialTree"
      },
      {
        "sourceQuote": "模拟记录编码 M-001、名称 模拟主机、分类 主机",
        "evidence": "field:MaterialTree.code"
      },
      {
        "sourceQuote": "编码 M-002、名称 模拟配件、分类 配件",
        "evidence": "field:MaterialTree.name"
      }
    ]
  },
  "requirementAttestation": {
    "delivered": "PARTIAL",
    "reason": "待验证分类和查询。"
  }
}
```

执行 `node scripts/requirement-plan.mjs prepare --requirement <需求文件> --terminal pc --memory <项目> --recommend-output <推荐文件>`，然后运行 `node scripts/produce.mjs --plan <计划> --project <项目> --out <新交付目录> --business-flow-diagram skip`。图选择必须按当前需求决定，不得照抄示例的 skip。用浏览器验证设备父节点包含主机、点击配件仅显示配件，以及查询与分类的交集；独立执行 `verify`，如实报告未覆盖项。不要声称提供了未声明的新增、编辑、详情或后台能力。

## 有编码、标签或节点动作时

本例只演示分类过滤与查询，不默认授予树节点维护动作。真实需求提供分类编码和名称时按编码在前、名称在后展示并搜索，不把节点 ID 与显示文本混为一项；原文明示类型/状态标签时，可按节点名称前的状态标签呈现，少数强调内容使用强调标签。编码、标签和颜色均须有业务来源。

需要扩展标题时，上游 Tree 的 `title` / `renderTitle` 与 Tag 仅作为技术依据；本构建器通过受控 JSON 和内部渲染器实现，不能在计划里写函数、HTML 或未经契约支持的字段。按[树组件规范](../packs/bip-web/runtime/bip-tailwind/specs/Tree.spec.md)及[正式树实例契约](../packs/bip-web/runtime/bip-tailwind/INSTANCE-CONTRACT.md#左树右表正式生产)配置。

需求另含新增同级/下级、编辑、复制、删除、启停或日志时，继续读[树表增删改的逐项动作审查](tree-list-crud.md#树节点与右侧工具栏的逐项动作审查)。节点悬停“＋/…”与右侧工具栏需使用同一业务动作及上下文；分类过滤不自动等于分类维护。不能用本例的search-only声明覆盖额外动作，也不能凭布局切换答复删掉业务要求。

### 受控配置落点

真实节点文本可在 `tree.nodes[]` 声明 `code` 与 `tags: [{label, color?}]`，在 `tree.display` 设置 `showCode / showTags`；`label` 仍是安全标题文字。不要把上游title/renderTitle函数或HTML作为JSON值。原文未给出的编码、标签字段和值不能补造。

纯过滤树继续使用上例静态nodes。只有原文明示维护当前实体树，才用 `tree.maintenance` 绑定其已声明字段并从真实records生成；空records保留空树。节点动作逐项进入 `tree.actions` 且与页面actions一致，每项都要sourceQuote。完整结构见[树配置字段与维护模型](../packs/bip-web/runtime/bip-tailwind/INSTANCE-CONTRACT.md#树配置字段与维护模型)。
