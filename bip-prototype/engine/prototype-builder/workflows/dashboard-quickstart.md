# PC 看板快速流程

用于纯 PC 看板的原文→草案→真实审查→离线产物。先按根 SKILL 完成用途判断和原文／T0 登记，并处理本次必要首开；首开受阻时保留未完成状态，按该流程继续业务。已提供有效用途声明时直接使用；原文与用途明确即可 prepare，不串行等待独立的实验室展示。首次安装展示仍保留，实验室不作为看板构建依赖。

普通生成读取本页、实际 prepare／refresh 回执与当前 review.entryFile。原生草案已经支持看板，不从空文件重新拼 plan；图表、口径或动作确需修改时按[看板配置契约](../references/dashboard-guide.md#配置契约)查对应小节。联合单据＋看板使用[联合流程](joint-document-dashboard.md)，移动看板或不支持的混装范围保留缺口。

## 1. 准备短工作单

原文、真实上下文及用途已明确后执行；有额外真实上下文时附 `--attachment "<上下文.md>"`。已有时间线直接续接，不重新 begin。`--gate` 只给 delivery-timing 的 begin/gate 命令，不能给 prepare：

```sh
node scripts/requirement-plan.mjs prepare --requirement "<原文.md>" --usage-intent "<用途声明.json>" --terminal pc --memory "<本次项目>" --draft-output "<本次新目录>/draft.json" --brief --timing-file "<同一计时文件>"
```

使用回执里的真实 `review.entryFile`、`decisionsFile`、`packetFile`、authoring 和完整 `nextCommand`。先按 continuation.status 路由：DRAFT_REVISION_REQUIRED 时读取原文、草案与 revision 指引，修独立副本并执行其 refresh-review，不先审将被替换的 entry 或填旧 answers；REFRESHED_DRAFT_BLOCKED 保留阻断。AUTHOR_CURRENT_REVIEW 才进入下面的完整审查。完整 packet 留作机械组装输入，不展开完整 catalog/recommendation 或先读测试实现。没有可核验收到时间时 T0 仍为空，只报告已观测阶段。

## 2. 审查实际范围和数据

完整读取当前 entryFile 与回执 authoring 一次，核对 planContext、reviewSummary、decisionContract。有 authoring 时，以未签署 template 写新的 answersFile，保留 entrySha256、id/code；原 decisionsFile 保持未改，不再另读工作单或源码确认形状。旧回执没有 authoring 时才读取并 patch 原决定表，保留 binding。填写真实 reviewer，仅在完成实际审查后提交；逐项核对完整原文，pending 不是全部需求清单。FULL 前逐项核对完整 sourceText、实际配置与合法来源覆盖；pending 全 resolved 或 findings 条数不能替代完整性，未实现项保留 PARTIAL／NEEDS_REVIEW：

| 范围 | 核对内容 |
|---|---|
| 用途与结构 | 场景、frame、格式及对应原句；处理 `USAGE_INTENT_REVIEW`；纯看板只有实际需要的 dashboard 页面 |
| 事实数据 | 数据集、字段类型、稳定唯一行 id、明确本地样例与用户数据；每条事实只计一次，空数组不被样例覆盖 |
| 指标与筛选 | 默认值、字段映射、粒度和期间；合计与原始事实可核对；比率按当前分子/分母重新求，不平均已算百分比 |
| 0 与无数据 | 有事实的 0、无事实空态、缺失值、零分母分别保留，不能用空查询冒充有事实的零分母 |
| 视图与动作 | 当前查询事实驱动各视图、趋势和明细；声明的查询、重置、刷新、切换、排序、分页、钻取/返回确有配置承担 |
| 不明确项 | 未给出的阈值、窗口、口径或业务语义保留 NEEDS_REVIEW/PARTIAL，不造系数和平台定义 |
| 来源与文档 | 逐字引文及真实控制归属；检查独立业务对象 MD 的实际适用范围和状态，纯看板无内部详情/编辑依据时才为 NOT_APPLICABLE |

reviewSummary 中当前页面、实体、事实和 query 配置是本次审查对象。决定的 sourceQuote 必须为原文连续片段，deliveredBy 取实际 controls；其他源条款写 additionalFindings，来源声明与动作通过分别记录。发现不支持项按真实 unimplemented/PARTIAL 保留，不能只清空 pending 或试签 FULL。

### 演示事实的来源说明

原文明示某些事实为本地演示数据，且要求来源仅保留在配套说明时，在新草案的相应实体记录上使用已有 `prototypeDataSource:"demo"` 契约。只标记有连续原文证据的记录，保留原 id、业务字段和值；真实用户记录或来源未知的记录不推定为演示。该标记作为记录元数据保留，不增加业务字段或展示列；按正常 `refresh-review` 生成新绑定并实际审查，旧计划和决定保持原样。

主业务页面呈现后，读取本次回执的 `deliveryDescription.path` 指向的实际 `DELIVERY.md`，核对数据来源说明确已覆盖本次演示事实，并将该文件独立交付。`semanticReview.findings` 中的承诺、原文引文或计划 `FULL` 声明均不能代替实际文档；文档缺失时保留未覆盖，补齐后才判断完整交付。页面遵守原文，不增加“未连后台／本地演示”等泛泛提示。

本次流程图选择已明确 skip、且原文无生成要求时可仅填 `businessFlowDiagram:{"choice":"skip"}`；已有真实合法引文则保留，不要求改写或删除用户原话。generate 必须按[制图流程](diagram.md)准备真实输入，不以其他范围说明替代流程图依据。尚未选择时按正常流程处理，脚本不代选。

实际配置无需改动时直接运行回执 nextCommand：

```sh
node scripts/requirement-plan.mjs apply-review --packet "<完整packetFile>" --decisions "<未改的decisionsFile>" --answers "<本次已审answersFile>" --out "<本次新reviewed-plan.json>"
```

需要改字段、数据、query、视图或动作时，先复制草案到同目录新文件、仅修改受影响配置，再执行 `refresh-review --packet <当前packet> --plan <修订副本> --out <全新审查目录>`，按新回执状态完整审当前 entry 与 authoring，写新的 answers；旧回执没有 authoring 时仍按原工作单路径处理。原输入和旧材料保留，旧决定不套新绑定；输入改变则重新 prepare。机械组装不代表完整语义或浏览器通过，不重置 T0。

## 3. 生成、验证、按用途导出

纯工作台看板直接用连续入口。流程图参数取本次已定选择，下面示例为 skip；PARTIAL 计划显式附加 `--partial-preview`，FULL 不附加，不为导出改签完整状态。计时须使用同一已有时间线及其已冻结的实际门禁 ID；没有门禁时先用 delivery-timing 的 gate 子命令登记，不给 prepare 传 gate：

```sh
node scripts/deliver.mjs --plan "<本次reviewed-plan.json>" --project "<本次项目>" --delivery "<全新原生目录>" --out "<原生目录外>/dashboard.html" --evidence "<全新证据目录>" --offline-check dashboard --business-flow-diagram skip --timing-file "<同一计时文件>" --artifact-id "<本门禁实际看板ID>"
```

原生、导出、证据三处必须全新且互不包含；无时间线时 timing-file 与 artifact-id 一并省略。已明确 split-files 且保留工作台时，out 填全新代码目录，继续使用 dashboard profile；入口按真实 usage 选择 export-code，搬移整个目录并核对成员哈希后离线验收，不只测试入口 HTML。它不创建 T0、不代选业务范围、不自动登记 T1/T2。

连续入口依次执行现有 produce、interaction verify、按格式导出与看板离线检查。它消费结构化 verify 回执并复核本次文件、原生产回执和真实浏览器 run；FULL／PARTIAL 只在各自严格 eligible 条件满足时导出，不让模型凭 exit 1 猜例外。只读最终回执及其实际指向：

- `FAIL`／非零退出：按 failure、reportFile 中本次阶段和日志修具体问题；保留原失败及同一 T0，仅配置或实现改变才重新生成。
- `PREVIEW_READY`／`ARTIFACTS_READY`：当前阶段产物就绪，按 artifact 路径马上进入下一节宿主展示。PARTIAL、INCOMPLETE、UNAUDITED、来源状态与 MDF NEEDS_REVIEW 均保留，状态名不等于完整交付。
- `verificationReport`、`offline`：读逐项 checks、errors 和 outOfScope；按本次原始事实核对必要指标、筛选值、无数据和零分母。通用操作通过不代表全部口径已测，必要缺项如实补验，不照固定样例答案填写计划或证据。
- `businessObjectRequirements`、`deliveryDescription`：使用实际独立文档路径、哈希和原状态。`nativeAcceptance=NOT_RUN`、`milestonesRegistered=false` 保留后续真实操作与计时责任。

代码用途的无工作台看板不能套 dashboard profile。单产物 PC 可用 `--offline-check manual` 连续完成生产、验证和 export-code，其 `offline.status=NOT_RUN` 仍须专项验证：搬移完整目录，检查真实无工作台业务、资源、事实口径及操作，不能拿强制工作台的检查代替。联合、移动及其他不支持范围走各自原流程。

只有排错或扩展需要才退回原公开分步：`produce --brief` → `verify --report` → `export-static`／`export-code` → 相应离线检查。验证报告为全新文件，置于交付、flow、原 run 和 browser-out 目录之外；FULL 须当前 `fullDeliveryExport.eligible=true`／exit 0，显式 PARTIAL 须当前 `partialPreviewExport.eligible=true`／exit 1，其他阻断停止且状态不升级。看板分步复验仍用 `node scripts/verify-dashboard-browser.mjs "<单HTML或隔离后的完整看板目录>" "<全新证据目录>"`；split-files 先搬移整个目录并核对真实 manifest 和成员哈希。分步 export-code 不支持 timing 参数，按[计时流程](delivery-timing.md)登记实际 manifestFile。

## 4. 立即呈现业务，再完成交付闭环

成功回执的 `finalReply.markdown` 直接用于当前会话的下一条可见消息。沿用两份原件的位置，完成本次要求的呈现。对具名的客户端验收再处理本次 deliver 回执的 `nativeVerificationNext`，复用开始时实际核对的原生观察与操作能力。缺点击／输入时仍单独核对 capture／图像查看；首开不能因此跳过或由他人代确认。若已确认缺少本次门禁所需操作工具，呈现当前能打开的产物后立即带原 gate、timeline 和绑定回执交接，未执行必要项保持 NOT_COVERED，不为确认无工具继续阅读下面长清单。UNKNOWN 不推断为可用或不可用；已有失败和已执行结果照实保留。具备操作能力才继续对应实际验收。

离线检查通过且身份一致后，单独呈现并聚焦实际宿主中的看板，先确认业务标题、指标值和图表，再实际筛选并核对结果变化。MD、计划和计时随后另列；额外探针及 T1/T2 登记不阻塞首次呈现，首显也不是业务就绪通过。

分离目录直接用官方 `serve-delivery --delivery <最终代码目录>`；单 HTML 内嵌不兼容时，按[宿主展示闭环](static-html.md#宿主预览与交付入口)预览与导出绑定的原生目录。核对清单与真实 deliveryPreview URL，保持当前任务服务存活，复验实际右侧页面及操作。普通 Markdown 外开、HTTP 200、queued/previewed、仅外壳均不代替；不得改宿主权限或用内存保存冒充持久化。

约定可恢复入口时，实际关闭业务标签再点最新回复的正常入口重开，核对同一交付及本次约定状态。仍须交付实测可搬移的离线 HTML 或完整目录，不能只给本机 URL。独立提供实际业务对象 MD、DELIVERY.md、需求基线、AI 接手说明和原回执，保留 MDF NEEDS_REVIEW/NOT_APPLICABLE 的真实含义。最后聚焦业务画面。

宿主、离线、资源、像素各按真实证据报告。失败、超时、重试、未覆盖均计入原 T0；所有必要动作通过才登记 T1，完整交付及验证满足才登记 T2，不把文件形成或命令耗时当成端到端完成。
