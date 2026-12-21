# 字段单据快速流程

适用于 PC 表头、明细、日期、月份、参照、本地记录与精度。用途判断和本次必要首开按根 SKILL 处理；原文与用途已明确即可 prepare，不串行等待独立的实验室展示。首开受阻时保留未完成状态并按该流程继续，正常生产只走本流程一次。脚本组装和校验已有声明，业务审查仍由执行者依据完整原文完成。

## 1. 一次准备本次材料

用途或壳未明确时，先按根 SKILL 的前置澄清分支停止；本流程在真实答复后执行，不提前读取整套字段规则或启动实验室等待答复。

逐字保存原文及真实上下文，沿用本次 requestId 和 T0。未有时间线时执行根 SKILL 的 `delivery-timing.mjs begin`；已有时间线先 report 核对后续接。`--gate` 仅属于 `delivery-timing.mjs begin` 或 `delivery-timing.mjs gate`，不能传给 prepare。没有可核验 receivedAt 时保留 T0 缺失。

用途与输入已明确后直接执行；真实上下文另用 `--attachment "<上下文.md>"`，不为参数填写检查内部库或测试代码：

```sh
node scripts/requirement-plan.mjs prepare --requirement "<原文.md>" --usage-intent "<用途声明.json>" --terminal pc --memory "<项目目录>" --draft-output "<本次新目录>/draft.json" --brief --timing-file "<同一计时文件>"
```

上述短形式自动补齐 catalog、recommendation、guide、完整 packet、短 entry 和待填写 decisions，显式路径优先。成功输出前，完整回执以新文件独占保存到 `<draft-output>.prepare-receipt.json`；`--receipt-output <全新文件>` 可指定路径。没有 draft 时默认放在 recommend 输出旁，未指定该输出时放在项目 `.prototype-builder/prepare-receipts/`。回执开头保留 `receipt.path`／`readCommand` 与简短 `continuation`，其中 `nextCommand` 与 `review.nextCommand` 完全相同；先按 continuation.status 路由，不能一律当作已可 apply 的命令。stdout 被截断或丢失时，执行 `node scripts/requirement-plan.mjs read-receipt --file "<已保存的回执路径>"` 恢复原始完整字节；这不重跑 prepare，不接受 timing 参数，不改时间线或决定。回执只记录当次输出，apply-review 仍核验当前绑定；不能将恢复当作审查通过。packet 顶层没有 nextCommand，不遍历 packet 或重跑准备寻找它。只有旧式显式 `--review-packet-output` 才须给齐 draft、guide、catalog 和 recommend 路径。使用实际回执的 `review.entryFile`、`packetFile`、`decisionsFile`、`nextCommand`，不猜旧文件名。完整原件及其 SHA／字节保留；Office 输入同时核对 inputManifest 中附件、位置和冲突。

先处理公开 continuation 的当前状态：

- `DRAFT_REVISION_REQUIRED`：先区分配置错误与缺少业务依据。已有原文足以判断时，完整读取当前草案和 revision 指引，只修独立副本的实际配置并执行绑定的 refresh-review。若结构阻断来自参照展示方式、期间含义等缺少依据，合并成一次针对缺失事项的澄清；不能为了继续生成而把公司、部门、人员一律改成 list。未阻断结构的未知业务口径保留 PARTIAL／NEEDS_REVIEW。原 pending／coverage／attestation 保留，旧 entry 和 answers 不提前审。
- `AUTHOR_CURRENT_REVIEW`：进入下一节，完整审当前 entry 与 authoring 后直接写本次 answers。
- `REFRESHED_DRAFT_BLOCKED`：保留实际阻断并交接，不猜控制 ID、试签 FULL 或循环刷新。

## 2. 完整阅读一次，作出实际决定

FULL 前逐项核对完整 sourceText 的业务要求、实际配置和合法来源覆盖，不能只签 pending 或凭 findings 条数认定完整；真实未实现项继续保留 PARTIAL／NEEDS_REVIEW。

完整读取 `entryFile` 一次。`planContext`、`reviewSummary` 和 `decisionContract` 须完整保留原文、独有配置与业务数据、诊断、控制 ID、待审项和合法答案形状。重复结构可用显式、可解析的共享引用去重，完整 packet 保留可恢复原件；不能截断独有数据或业务语义。回执 `review.reading` 给出字节、行数及单次读取预算；输出截断只续读缺失部分，不能把未读部分当作已审。优先执行 `continuation.reading.nextReadCommand`，随后只跟随每片的 `nextReadCommand`；`complete=true`、`nextOffset=-1` 或命令为 null 时终止。v2 的 `endOffset` 仅表示本片末尾，不能用它启动新读取。读命令非零立即停止并保留 stderr；不写 while 循环、不吞错误、不在 EOF 重试。直接消费每片完整内容，不用 head 或字符串切片二次截断后声称读完；拼接 SHA 一致只证明文件完整，不证明契约已完整进入模型上下文。

有 `review.authoring` 时，以回执里的最小 `template` 写全新的 `answersFile`，保留其 schemaVersion、entrySha256 和各项 id/code，填写实际 reviewer、逐项原句、承担本项的 deliveredBy 与具体决定；未审完保持 pending。可选声明仍按 entry 的 decisionContract 形状填写，省略项保留原草案状态与缺口。entry 与 authoring 已齐全时，本轮直接写 answers 并继续公开命令，不再额外 Read decisions、guide 或源码确认形状；原 `decisionsFile` 必须保持未签署原样，不能把完整工作单当 answers。没有 authoring 的旧回执仍按原方式读取并 patch decisionsFile，只改允许声明且保留原 schemaVersion／binding。两条入口均执行相同语义、来源与控制门禁。

不重新拼整份 plan，不为确认枚举、控制键或声明形状读 guide／实现。完整 entry 已列出 Decision、Finding、Attestation 等合法形状时，下一步直接完成本轮 answers 并 apply-review；不能再读 produce、usage-intent 或测试代码确认已经给出的契约。具体缺项或真实命令诊断才展开对应原件；未提供的业务答案不能靠源码搜索得到。

| 核对范围 | 本次必须判断的内容 |
|---|---|
| 用途与交付 | `USAGE_INTENT_REVIEW` 仍核对用途、frame、格式和原句，使用入口已有 `shell:frame=workbench` 或 `shell:frame=none` 控制；用途评估不等于审查通过 |
| 字段与页面 | 标签、顺序、表头／明细范围、稳定 key、控件、精度、单位；字段后的说明不是新增列 |
| 数据与空值 | 用户数据及空数组优先，稳定行身份，0 与空分别保留；既有记录不是新建默认值 |
| 参照与字典 | 本地搜索、选择、取消及来源；税率、回填、单位仅依据真实规则，保留当前行作用域和手动覆盖语义 |
| 动作与持久化 | 编辑、保存、刷新、正常入口重开、草稿、取消、否定及条件限制是否由实际配置承担 |
| 完整原文 | 标题、正文、数据说明及 pending 之外的规则均核对；背景、引文登记不等于实现 |
| 文档与流程图 | MDF 名称／分类／参照有无依据；沿用本次已确定的流程图选择 |

待审项已有 sourceQuote 时逐字复用；其他引用来自 `reviewSummary.sourceText` 的连续原文，或现有 sourcePolicies 的原句。写回前用原文 includes 核对，每个不同条款独立登记。填写真实 reviewer，完成实际审查后才设 reviewStatus=complete。每个 resolved 决定须有真实原句、具体 decision 和入口中确实承担本项的 deliveredBy；未知项保持未解决，不猜键或机械清空 pending。

pending 之外的实际判断放入 additionalFindings。来源归属与 findings 分别填写：用途外壳来自 usageIntent，其余 shellScope 只用真实外壳要求；pageScopes 只用已有页面 key 和连续正文，标题必须完整且唯一匹配本页。需要动作／展示来源时按 entry 的合法形状和 actionScopeSurfaces 填写；普通查询不伪装成 row/toolbar 动作，来源声明不能创建动作或作为操作证明。

requirementCoverage、requirementAttestation 为 null 时保留原草案状态及缺口；真实更新也不得用空对象擦除缺口。真正不支持的条款使用匹配的 unimplemented coverage 和 PARTIAL，不以无关控制、引文改写或反复试签 FULL 通过。原文只读、禁止新增、显式空表、禁用回填和空单价均保留。未知税率、参照、枚举和 MDF 语义保持 NEEDS_REVIEW；本地示例明确标注，不能为文档 READY 造数据。高级 MDF／结构来源需要时只读[业务对象文档](mdf-business-object.md)或[规划详细规则](planning-details.md)相关部分。

## 3. 改配置时刷新绑定，然后组装新计划

无需改业务配置时直接使用真实回执的 `review.nextCommand`：

```sh
node scripts/requirement-plan.mjs apply-review --packet "<完整packetFile>" --decisions "<未改的decisionsFile>" --answers "<本次已审answersFile>" --out "<本次新reviewed-plan.json>"
```

使用回执的完整 `nextCommand`，不要自行删参数。`--packet` 必须指向完整 packet，不能传 entry。`--answers` 仅组装该文件明确提供的决定，检查当前 entry 哈希和未修改的原工作单；旧的已填写工作单仍可省略 `--answers`。陈旧绑定、漏项、重复／未知项、假引文和不存在的控制继续拒绝。`REVIEW_APPLIED_UNBUILT` 不是生成或操作通过，原草案、原文和 packet 保留。FULL 仍须真实完整审查并通过正常 STRICT、STRUCTURE_V2 和来源门禁。

**仅在字段、数据、关系或页面配置确需变化时**，复制草案为同目录的新文件，只改该副本的受影响配置，然后：

```sh
node scripts/requirement-plan.mjs refresh-review --packet "<当前完整packetFile>" --plan "<原草案旁的修订副本.json>" --out "<全新审查目录>"
```

刷新只接受同一原文和终端；原 pending、未签署状态和完成度保留。命令在新目录封存输入，绑定原位置的修订草案，生成新 entry／packet 和全 pending 决定表；按新回执审查及 apply-review，旧决定不能套用新绑定。新计划写在修订草案同目录，附件和相对引用保持含义；prior preparation 注记仅是旧准备依据，当前配置以修订副本为准。原文或真实上下文有变则重新 prepare，沿用同一请求计时，不用 refresh-review 隐藏来源变化；新澄清不能只写进 answers 而漏出有效输入清单。refresh-review／apply-review 不接受 timing 参数，也不重置 T0。

refresh-review 的完整成功回执（包括仍被阻断的 REFRESHED_DRAFT_BLOCKED）在 stdout 前独占保存到本次全新审查目录的 `refresh-receipt.json`，开头给出 `receipt.path` 和 `receipt.readCommand`。输出截断或丢失时，按该命令只读恢复同一回执的原始完整字节；刷新后的 authoring／entrySha256／nextCommand 以这份当前回执为准，不读取旧 prepare 回执替代，也不再次 refresh、重新生成模板或重置计时。恢复不签审、不 apply，blocked 原样保留；若材料已生成但回执保存失败，保留该目录和失败状态并交接，不重跑 refresh-review。

## 4. 连续生成、验证和导出

沿用本次已定流程图选择。已确定 skip 且原文无生成要求时，`businessFlowDiagram` 可仅为 `{"choice":"skip"}`；有真实合法来源声明时照实保留。generate 按[制图流程](diagram.md)提供真实图稿与绑定，不能用其他范围的引文替代。普通生成仅传原 --timing-file。有明确的宿主操作验收要求且尚未登记时用 `delivery-timing.mjs gate --file "<同一计时文件>" --gate "<真实门禁.json>"`。artifact ID 取该门禁已有项，不猜 ID，不重建 T0。

按本次回执 `deliveryChecks.offlineCheckArgs` 选择已有 checker；它是范围指引，`manual` 仍是 NOT_RUN。工作台单 HTML 的已审计划可运行以下连续入口。例中使用已定 skip；PARTIAL 计划显式附加 `--partial-preview`，FULL 不附加，不能为进入该命令改签完整状态：

```sh
S='<已核对的本次技能绝对目录>'
R='<已核对的本次请求绝对目录>'
node "$S/scripts/deliver.mjs" --plan "$R/project/prepare/reviewed-plan.json" --project "$R/project" --delivery "$R/delivery/native" --out "$R/output/prototype.html" --evidence "$R/evidence/pipeline-01" --offline-check "<实际 deliveryChecks 所选值>" --business-flow-diagram skip --timing-file "$R/timeline.json" --artifact-id "<本门禁实际产物ID>"
```

以上 R 布局仅在每个相对路径已与本次真实回执逐字核对一致时使用；其他布局保留实际绑定路径。S/R 在每次独立 shell 调用内重新赋已核对值；skip 只用于已定 skip 的本次请求。原生目录、导出路径和证据目录均须全新且互不包含，evidence 不使用存有首开文件的根目录；重试改用新的 pipeline 编号与必要的新产物路径，已有结果保留。普通生成省略示例里的 --artifact-id；已有具名门禁时传其真实 id。未使用时间线时两者一并省略。该命令依次执行公开 produce、interaction verify、export-static、verify-static，并重核当前回执、清单、浏览器 run 和字节绑定；不新增业务判断或接受陈旧 PASS。只读最终回执和其指向的必要结果：

| 回执 | 如何继续 |
|---|---|
| `status=FAIL`／非零退出 | 按 failure、reportFile 的本次失败阶段及日志修具体问题；保留原状态与计时，仅配置或实现改变才重新生成 |
| `PREVIEW_READY` | 当前允许导出的 PARTIAL 预览；INCOMPLETE、UNAUDITED、未覆盖和 MDF NEEDS_REVIEW 原样保留 |
| `ARTIFACTS_READY` | 当前产物通过相应阶段；仍不是实际宿主验收或完整交付声明 |
| `artifact`、`verificationReport`、`offline` | 核对实际导出路径、报告和逐项范围；NOT_COVERED 的本次必要动作补验，不把通用 PASS 代替未测门禁 |
| `identity` | 一次核对当前安装根、plan／input、run receipt／build、产物／manifest 的真实路径与 SHA，以及原有验证状态；`sourceCommitStatus=UNKNOWN` 沿用已核验的安装 PIN 上下文，不用 release baseHead 或目录名猜提交。只有身份缺项或错配时再沿具名证据排查；旧回执仍可按原字段读取 |
| `identity.input` | 只有验证原件到派生需求的 manifest 链才标 `BOUND_ORIGINAL`；CLI 仅登记有效需求或无原件链时保留 `EFFECTIVE_REQUIREMENT_ONLY` |
| `nativeVerificationNext` | 按实际工具能力立即执行可覆盖的原生门禁或交接未覆盖项；不生成通过结果或重置计时 |
| `businessObjectRequirements`、`deliveryDescription` | 使用实际独立 MD 路径、哈希、状态与 issues，不从旧运行猜文件 |

独立离线复验隔离唯一 HTML、断网并实际操作字段、参照、明细、精度、保存刷新及草稿；按报告的真实范围复用，不再重写相同探针。`nativeAcceptance=NOT_RUN`、`milestonesRegistered=false` 明确保留下一节宿主操作及 T1/T2 登记。未接真实后台本身不是本地原型缺口，报告真正未覆盖的业务。

**分离代码及其他范围：**单据 split-files／无工作台不使用 document 离线 profile；可用同一连续入口的 `--offline-check manual` 自动完成公开生产、验证和 export-code，但其 `offline.status=NOT_RUN` 必须保持，随后搬移**整个目录**做专项资源与真实业务操作验收。代码用途保持无工作台，演示明确拆分时保留工作台；入口按整个目录的 manifest 登记产物，不能拿入口 HTML、DOM 存在或单文件检查代替。移动、联合及不支持的范围继续[生产流程](production.md)。

### 仅排错或扩展时使用分步入口

原公开命令仍可独立执行：`produce --brief` → `verify` → 对应导出 → 对应离线验收，不手工重复 materialize/build。verify 使用实际生产回执作 coverage-audit，报告必须在交付、flow、原 run 和 browser-out 目录之外且尚不存在：

```sh
node scripts/verify.mjs pc "<原生目录>" --browser --browser-profile interaction --browser-gate --coverage-audit "<本次实际生产回执.json>" --report "<全新验证回执.json>"
```

只有绑定本次实际文件及进程结果的 `fullDeliveryExport.eligible=true`／exit 0，或显式 PARTIAL 的 `partialPreviewExport.eligible=true`／exit 1 才允许相应导出。PARTIAL 例外只覆盖 INCOMPLETE 回执的唯一来源拒绝，当前静态、流程、一致性及浏览器证据仍须满足全部条件；其他阻断停止，不手工忽略 exit 1。保持原认证状态，具体 blockingReasons 才展开原件。

single-html 用 `export-static --delivery <原生目录> --out <独立HTML>`，有计时则成对附 timing-file/artifact-id；工作台单据再用 `verify-static --html <该HTML> --delivery <原生目录> --plan <已审计划> --out <全新证据目录>`。split-files 用 `export-code --delivery <原生目录> --out <全新完整目录>`，该分步命令不接受 timing 参数，按[计时规则](delivery-timing.md)登记真实 manifestFile 并验证整个搬移目录。需要多视口才补 full；来源、离线和本次必要动作均不能省略。

## 5. 先呈现主产物，再补验与提供文档

成功回执的 `finalReply.markdown` 直接用于当前会话的下一条可见消息。沿用两份原件的位置，完成本次要求的呈现。对具名的客户端验收再处理本次 deliver 回执的 `nativeVerificationNext`，复用开始时实际核对的原生观察与操作能力。缺点击／输入时仍单独核对 capture／图像查看；首开不能因此跳过或由他人代确认。若已确认缺少本次门禁所需操作工具，呈现当前能打开的产物后立即带原 gate、timeline 和绑定回执交接，未执行必要项保持 NOT_COVERED，不为确认无工具继续阅读下面长清单。UNKNOWN 不推断为可用或不可用；已有失败和已执行结果照实保留。具备操作能力才继续对应实际验收。

离线复验成功且绑定一致后，立即单独打开并聚焦实际使用者宿主中的业务主产物，核对标题、表头／明细及记录，并完成首个关键动作。额外补充探针、计时组装与 T1/T2 登记不阻塞首次呈现；首次呈现不是验收通过。

按[宿主展示闭环](static-html.md#宿主预览与交付入口)验真实业务链：查询指定记录→详情→返回，支持编辑时再验保存／取消后的落点和数据。分离目录用官方 serve-delivery；单 HTML 内嵌不兼容时主动预览与导出绑定的原生目录，核对真实 URL／manifest 和业务动作，保持本次服务存活。正常入口重开须实际关闭后点击最新回复入口并核对保存值；手输 URL、外部浏览器或临时内存状态不能替代。宿主、离线、资源和像素分别记录，原失败和未确认保留。

MD、计划与计时资料随后另列，避免替换主预览焦点。从 produce／export 读取 `business-object-requirements/` 的实际路径、哈希、逐对象状态和 issues，一实体一份独立 Markdown；连同 DELIVERY.md、需求基线、AI 接手说明及原回执提供。复用结构化回执已经逐项核对的八章节、十列表格；未覆盖的真实主子表字段语义仍须核对，列表／外壳／外部关联不算对象字段；DELIVERY.md 的本地演示说明照实保留，可按原字节复制为交付说明.md。文件嵌入 HTML 不等于独立提供。

MDF 未知保持 NEEDS_REVIEW，不阻塞已有 HTML，也不重新遍历全部来源；缺少内部详情／编辑依据才是 NOT_APPLICABLE。最后重新聚焦主业务画面。只有冻结门禁的必要动作真实通过才登记 T1；完整交付及文档条件满足才登记 T2。firstArtifactAt 另列，命令耗时不能代替用户等待。
