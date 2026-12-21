# 单据与看板联合交付

先按[用途与交付](scenario-delivery.md)分别确认用途和用户明确的壳选择；“单据＋看板”只描述业务产物，不能代替用途或壳选择。缺失、无法判断或冲突先澄清。下面的单文件批次用于已确认带壳的演示／调研场景：当本次原文明示同时生成业务单据和分析看板时，使用同一已审计划、字段定义和初始快照，分别生成 `document.html` 与 `dashboard.html`。只录入或只分析继续使用各自入口。两份离线文件的本地修改不自动同步；更新初始快照后需要重新生成。

## 从原文准备

先保存完整原文并沿用本次真实接收时间线。没有宿主接收时间时，T0 保持空值，只记录已观测阶段。标准 PC 字段单据可以运行：

```sh
node scripts/requirement-plan.mjs prepare --requirement "<项目>/requirements.md" --usage-intent "<用途声明.json>" --terminal pc --memory "<项目>" --draft-output "<项目>/draft-plan.json" --review-guide-output "<项目>/review-guide.json"
```

草案与指南均未签署。先核对原文、字段名称和顺序、单据页与看板页的实际范围、数据来源、单位、空值、明细关联及已有流程图选择。已有单据仅作为分析来源时，不因此新增录入交付。

明确为普通统计年月的字段沿用 `temporal.kind:month`，可作为共享快照、筛选和趋势的时间维度；会计期间保持原有 `control:period` 合同。只有“所属期间”等名称而没有业务含义时继续待审，不推定为财务期间或月份。该映射不补事实、不签署审查，也不改变 PARTIAL 状态。

## 分别审查两份产物

1. 在尚未签署的组合计划上，用 `packages/bip-support/lib/dashboard-metric-planning.mjs` 的 `splitDeliveryPlans(plan)` 取得两个结构投影，分别写入新的临时计划文件。两者保留同一份实体与初始记录；投影本身不完成审查。
2. 对每个临时计划执行 `node scripts/requirement-plan.mjs review-guide --plan <子计划.json> --output <新指南.json>`，读取当前实际控件键。配置变化后重新生成指南；不能使用另一产物的控件来承担本产物要求。
3. 根据本次原文亲自填写父计划 `semanticReview`，以及 `deliveryReviews.document`、`deliveryReviews.dashboard` 各自的 `semanticReview` 和 `requirementAttestation`。每份 finding 保留相同的父 finding ID 和原始引文，明确本产物自己的处理决定与实际 `deliveredBy`。所有父 finding 的控件必须分配完整；共享字段、快照和单位由两边实际承担时，分别登记。
4. 为每个子产物写明范围理由。子声明保留父计划的 FULL/PARTIAL 状态；不能在拆分时清除缺项、删除待审规则或将 PARTIAL 升级。FULL 只是构建前的范围声明，真实页面操作仍需后续验证。

页面、字段、动作及补充 `sourceQuotes` 应引用本产物承担的原文。不要将整份组合需求挂到每一个页面；单据不承担看板的筛选与分析，看板不承担单据的录入与保存。

## 绑定完整原文的职责范围

正常 FULL 联合生成还需要 `deliverySourceScope`，明确每个原文必验片段由谁承担。`packages/bip-support/lib/delivery-review-context.mjs` 的 `requiredDeliverySegments(source)` 只定位片段，返回行号、UTF-16 起止位置、原文及 UTF-8 SHA-256；它不推断责任归属，也不签署审查。

`deliverySourceScope` 使用以下结构：

```js
{
  version: 1,
  requirementSha256: "完整原文的 SHA-256",
  segments: [
    { lineNumber, start, end, sourceQuote, sha256,
      owners: [{ kind: "document", deliveredBy: ["实际控件键"] }] }
  ]
}
```

保留 helper 返回的全部片段、位置与顺序，包括重复出现的相同文字；仅按实际审查补 `owners`。每段可由 document、dashboard 或双方承担。每个 owner 必须有自己实际存在的控件和覆盖该段的审查引文。共享要求不能只分配给一方后宣称双方完成。

当前 v1 仅支持普通原文、标准 PC 联合计划和独立完整的 agent 审查；不支持嵌套批次、结构化必填包装、条件规则、追加确认、逐句撤回、覆盖豁免、reference-fidelity 或组合布局。结构标题元数据的 `sourceStructureParent` 不能替代正文职责划分。不支持的输入必须保留真实待审项或沿用相应预览路径，不得删除要求以通过校验。

## 正常生成与操作验证

代码用途或明确分离资源的交付，按已审各自产物计划分别走正常生产和 `export-code --delivery <各自原生目录> --out <各自新代码目录>`；不能把本节单文件批次结果冒充代码包。各计划保持用户已明确且受对应产物路径支持的壳选择，不能因导出格式变化重置；代码用途须有明确无壳依据，调研须已确认带壳。客户演示的无壳例外只走实际支持该范围的原生路径，不能据此扩展联合交付能力。用途与业务产物是两个维度；两种用途及各自壳选择均明确时，分别绑定具名用途计划，不能复用跨用途外壳或签名。

使用本次已确认的流程图选择。当前联合入口不支持把生成图计划直接合入两个产物；验收案例已选择 skip 时：

```sh
node scripts/produce.mjs --plan "<项目>/reviewed-plan.json" --project "<项目>" --out "<新交付目录>" --business-flow-diagram skip --brief
node scripts/verify.mjs pc "<新交付目录>/document" --browser --coverage-audit "<项目>/.prototype-builder"
node scripts/verify.mjs pc "<新交付目录>/dashboard" --browser --coverage-audit "<项目>/.prototype-builder"
```

输出目录必须全新；完整联合范围要求 STRICT 并保留原始材料。已声明正文职责的批次不接受 `--partial-preview` 或 `--no-retain`。普通预览不因此获得完整范围认证。

入口会归档原始父计划、完整原文、整理稿及各自产物计划，输出两份独立 HTML、共享快照和实际批次回执。物化、封存、构建及认证均重新读取这些材料并核对当前子计划；归档路径或历史“已验证”对象不能替代真实文件。不要手动修改本次归档材料或输出；业务变化应使用新目录重新生成。

单文件分支把两份 HTML 分别复制到独立空目录；分离文件分支搬移各自完整目录并核对相对资源与路由。使用 `file://` 实测且不启动交付服务，不能用单文件测试代替目录验收。单据检查原始记录、字段、编辑、保存、刷新恢复和新增；看板检查全部与筛选后的卡片、趋势、明细、下钻、重置、刷新、全屏以及空集。记录 HTTP/WebSocket 请求和脚本错误。未知单价和税口径保持未知，零费用、零用量与无数据分别核对。

例如受控甲乙快照为 100 kWh／50 元和 20 kWh／30 元时，全部为 120 kWh／80 元／0.6667 元每 kWh，筛乙为 20／30／1.5000。用原始明细独立求和再计算比率，不能平均两家单位成本。该受控案例不能代替其他用户资料的实测。

回执和简报中的 `attestationScope: ARTIFACT`、外部职责及 `batchCompletion: NOT_ASSESSED` 必须完整保留。单份产物通过不能说明整个批次操作完成；T1/T2 只在两份实际质量动作满足后登记。CLI 使用异步认证重读父材料；代码调用方使用 `certifyCoverageAsync` / `requirementOwnershipAsync`，旧同步 API 会拒绝带职责范围的输入。
