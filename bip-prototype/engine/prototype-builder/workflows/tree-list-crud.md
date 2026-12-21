# 左树右表：详情与增删改示例

先按[用途与交付](scenario-delivery.md)分别确认用途和明确壳选择，并绑定本任务 `usageIntent`。下方 workbench 示例仅用于已确认带壳的演示／调研；代码用途须有用户明确无壳原句，再使用无壳＋分离文件。壳选择缺失、无法判断或冲突时先澄清；已有明确用途和有效壳选择的续改不重复问。业务字段、动作与关系仍按本次原文审查。

仅当原文明确要求详情、创建、编辑和删除时使用；示例是独立模拟数据，必须按用户原文逐项替换。详情与编辑均须同实体；若显式写 routes，应完整写 detail、edit，编辑页返回列表不得推断跨实体。分类字段应必填，text 或 select 均须提供与树节点 ID 一致的选项。未声明的动作不得复制；用户未指定保存去向时不要编造 saveNavigation。流程图按用户选择处理。

以下需求示例（不要照搬到用户业务）：

```text
请使用 $prototype-builder 制作物料分类管理原型，采用模板实验室的左侧分类树、右侧列表。分类树包含紧固件、工具两个分类，分别使用分类编码 CAT-A、CAT-B；列表显示物料编码、物料名称、分类，支持按分类筛选、查询和高级查询，点击物料编码或名称进入详情，支持新增、编辑、删除。模拟数据：M-101 螺栓属于紧固件，M-102 扳手属于工具。本次不生成业务流程图。
```

对应的 plan.json：

```json
{
  "version": 1,
  "name": "material-classification",
  "terminal": "pc",
  "title": "物料分类管理",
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
          "label": "物料编码",
          "type": "text",
          "display": "link",
          "linkTarget": {
            "entity": "material",
            "page": "MaterialDetail",
            "relation": "same-record",
            "sourceQuote": "点击物料编码或名称进入详情"
          },
          "sourceQuote": "列表显示物料编码、物料名称、分类"
        },
        {
          "key": "name",
          "label": "物料名称",
          "type": "text",
          "display": "link",
          "linkTarget": {
            "entity": "material",
            "page": "MaterialDetail",
            "relation": "same-record",
            "sourceQuote": "点击物料编码或名称进入详情"
          },
          "sourceQuote": "列表显示物料编码、物料名称、分类"
        },
        {
          "key": "category",
          "label": "分类",
          "type": "select",
          "required": true,
          "options": [
            {
              "value": "CAT-A",
              "label": "紧固件"
            },
            {
              "value": "CAT-B",
              "label": "工具"
            }
          ],
          "sourceQuote": "列表显示物料编码、物料名称、分类"
        }
      ],
      "records": [
        {
          "id": "M-101",
          "code": "M-101",
          "name": "螺栓",
          "category": "CAT-A"
        },
        {
          "id": "M-102",
          "code": "M-102",
          "name": "扳手",
          "category": "CAT-B"
        }
      ]
    }
  },
  "pages": [
    {
      "key": "MaterialTree",
      "title": "物料分类管理",
      "kind": "tree-list",
      "entity": "material",
      "actions": [
        "search",
        "advanced-search",
        "create",
        "edit",
        "delete",
        "browse"
      ],
      "sourceQuote": "制作物料分类管理原型，采用模板实验室的左侧分类树、右侧列表。分类树包含紧固件、工具两个分类，分别使用分类编码 CAT-A、CAT-B；列表显示物料编码、物料名称、分类，支持按分类筛选、查询和高级查询，点击物料编码或名称进入详情，支持新增、编辑、删除",
      "tree": {
        "field": "category",
        "nodes": [
          {
            "id": "CAT-A",
            "label": "紧固件"
          },
          {
            "id": "CAT-B",
            "label": "工具"
          }
        ],
        "selected": "CAT-A",
        "expanded": [
          "CAT-A",
          "CAT-B"
        ]
      },
      "query": [
        {
          "key": "name",
          "label": "物料编码或名称",
          "type": "text",
          "filterKeys": [
            "code",
            "name"
          ],
          "trimQuery": true
        }
      ],
      "config": {
        "linkNavigationRequired": true
      },
      "routes": {
        "detail": "MaterialDetail",
        "edit": "MaterialEdit"
      }
    },
    {
      "key": "MaterialDetail",
      "title": "物料详情",
      "kind": "detail",
      "entity": "material",
      "actions": [
        "edit"
      ],
      "sourceQuote": "点击物料编码或名称进入详情",
      "detailEditPolicy": {
        "mode": "editable",
        "sourceQuote": "点击物料编码或名称进入详情"
      },
      "routes": {
        "list": "MaterialTree",
        "edit": "MaterialEdit"
      }
    },
    {
      "key": "MaterialEdit",
      "title": "物料编辑",
      "kind": "edit",
      "entity": "material",
      "actions": [
        "save",
        "cancel",
        "return"
      ],
      "sourceQuote": "支持新增、编辑、删除",
      "routes": {
        "list": "MaterialTree"
      }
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
        "sourceQuote": "分类树包含紧固件、工具两个分类，分别使用分类编码 CAT-A、CAT-B",
        "evidence": "page:MaterialTree"
      },
      {
        "sourceQuote": "模拟数据：M-101 螺栓属于紧固件，M-102 扳手属于工具",
        "evidence": "field:MaterialTree.code"
      },
      {
        "sourceQuote": "列表显示物料编码、物料名称、分类",
        "evidence": "field:MaterialTree.name"
      },
      {
        "sourceQuote": "支持按分类筛选、查询和高级查询",
        "evidence": "action:MaterialTree.search"
      },
      {
        "sourceQuote": "点击物料编码或名称进入详情",
        "evidence": "action:MaterialTree.browse"
      }
    ]
  },
  "requirementAttestation": {
    "delivered": "PARTIAL",
    "reason": "左树右表、查询、高级查询、详情链接、行内编辑与删除已生成；工具栏“新增”为原型抽屉（离线包仅校验入口与表单状态，写入由宿主承接）。"
  }
}
```

## 树节点与右侧工具栏的逐项动作审查

先区分对树节点的维护、对右表选中记录的操作与全局操作，确认对象、关联键及需求来源。上例仅演示通用列表增删改；原文明示下列七类动作时，每项单独映射和核验，不以一条create/edit概括。下面描述动作语义和布局，不引入未经本构建器契约支持的新参数。

| 原文动作 | 节点位置及右侧对应入口 | 必须保留的业务语义 |
|---|---|---|
| 新增同级 | 节点悬停“＋”菜单内的独立选项；右侧新增入口提供同级选项 | 基于目标节点确定上级与同级上下文，字段默认值、排序按原文，不让用户通过猜选上级代替同级语义 |
| 新增下级 | 同一“＋”菜单内的另一独立选项；右侧新增入口提供下级选项 | 基于目标节点确定父级，遵守原文层级/叶子/排序约束；不能合并成无层级含义的通用新增 |
| 编辑 | 节点“…”及右侧对应编辑入口 | 编辑同一对象、保留身份与字段约束；取消不提交 |
| 复制 | 节点“…”及右侧对应复制入口 | 产生新对象并保留原记录，字段继承、编码及唯一性按原文，不自动用编辑替代复制 |
| 删除 | 节点“…”及右侧对应删除入口 | 显示确认与取消，执行原文明示的引用/下级约束；成功后同步树、右表和选择 |
| 启用/停用 | 节点“…”及右侧对应启停入口 | 文案随当前对象状态变化，按原文执行状态变化与限制；编辑弹窗中的状态枚举不等于独立启停动作 |
| 查看日志 | 节点“…”及右侧对应日志入口，可按工具栏布局进入更多 | 打开对应对象的实际本地操作记录并提供关闭；空日志显示空态，不以toast或预造日志冒充结果 |

节点按钮按悬停显示，推荐主要动作加更多，不要求七个按钮同时平铺在节点行；主要新增使用“＋”菜单明确选择同级/下级。已声明节点动作须在对应右卡/列表工具栏保留，右侧入口和节点入口使用同一对象及业务规则。键盘需能到达入口；动作点击不应意外改变选中或展开。

空表或未选择时，右侧工具栏仍保留应有动作位置，依实际上下文禁用并说明原因；不靠造记录出现行内按钮。删除、复制、启停、日志有独立入口及结果，不可因改用标准左树右表而静默省略。动作尚未实现时如实保留缺口和相应部分交付状态，禁止放宽用途、外壳、布局或编辑策略门槛。

节点编码在名称前，标签按业务需要放在名称前。上游 Tree `title` / `renderTitle` 与 Tag 可作扩展佐证，本构建器使用受控 JSON 描述而不接受函数/原始HTML。最终参数以[正式树实例契约](../packs/bip-web/runtime/bip-tailwind/INSTANCE-CONTRACT.md#左树右表正式生产)为准，呈现与操作规则见[Tree规范](../packs/bip-web/runtime/bip-tailwind/specs/Tree.spec.md)。

### 动作、维护与弹窗配置

- `tree.actions[]` 使用 `{key, label?, enableLabel?, sourceQuote}`，七个key按上表逐一对应为 `create-sibling / create-child / edit / copy / delete / toggle-status / view-log`，页面actions也要逐项声明。一个宽泛引用不能代替对每个动作、对象和规则的审查。
- `tree.maintenance` 使用 `sourceQuote / fields / rootValue` 绑定真实树：fields只引用实体已声明的 `name / parent / code? / order? / status?`。启停值、可选actor、复制规则与标签映射须有真实依据。复制规则的 `copy.sourceQuote` 不能省略；配置项并不授权生成示例行。
- `businessDialogs` 继续用 `fieldKeys` 引用实体字段，`trigger: {scope: "tree", action: ...}` 只支持同级新增、下级新增、编辑、复制。对应submit为create/create/update/create；前两者和复制均保留identity、required/requiredOnCreate、readonly/disabled与default校验。动态父级、排序上下文不豁免这些校验。
- 空records的维护树可使用 `nodes: []`，由当前记录生成实际节点；无maintenance的静态树仍需通过原非空节点及分类关联检查。右侧入口在空态的可用性由动作上下文决定，不能靠追加模板数据取得可点击结果。

精确结构见[实例契约](../packs/bip-web/runtime/bip-tailwind/INSTANCE-CONTRACT.md#树配置字段与维护模型)。本示例原有通用CRUD JSON保持原范围，不以示例缺少七动作来缩减用户原需求。
