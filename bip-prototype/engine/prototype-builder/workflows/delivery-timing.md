# 生成进度与交付计时

一次需求使用一个 requestId 和一份计时文件，贯穿需求读取、规划、生成、导出和实际操作验证。宿主收到原始需求时记录 T0；缺少可核验的宿主接收时间时只报告已观测阶段，不从 build 的起点推算端到端时间。

## 正常宿主入口

在接到用户原文或附件时保存实际接收时间，页面／代码目录＋MD 任务先建立计时并按[用途与交付](scenario-delivery.md)判断，明确后进入规划；必要的安装首开按根 SKILL 的状态指引执行，已完成首开的普通任务仅在本次明确请求模板浏览或实验室时启动对应服务。时间应来自宿主消息记录或本次实测的提交事件，不能事后猜测。已提供接收回执时直接取 receivedAt、requestId、timelinePath 和本次路径执行以下命令，无需先读 CONFIG、内部计时库、导出实现或发行审计。原文保存后立即建立记录：

```sh
node scripts/delivery-timing.mjs begin --project "<项目目录>" --file "<本次计时文件>" --requirement "<需求原文>" --received-at "<实际收到需求的ISO时间>" --request-id "<本次请求ID>" --origin "<实际宿主标识>" --kind "raw-requirement"
```

宿主回执已提供 requestId 和 timelinePath 时，首次 begin 直接使用对应 --request-id 和 --file，不另猜编号或路径。已有本次公开操作清单时，只在上述 begin 命令附加 --gate "<实际门禁JSON>" 一次登记；prepare 不接受该参数。已有时间线需新增门禁时使用本页的 gate 子命令；没有这些已知值时可省略相应可选参数，并以真实输出为准。已有计时文件先 report 核对请求ID、T0与原文身份后续接，不重复 begin、覆盖或重置时间。

按实际使用的原生宿主分别记录独立验收，origin 填写本次真实宿主标识；直接 CLI 写为 cli。输出的 file 是后续命令共同使用的计时文件。仅给出已准备计划时省略 received-at，明确标记缺少原始需求接收和规划用时。不能把 CLI 命令开始时间冒充宿主更早收到消息的时间。

已知原生宿主 qoder、workbuddy、yoncode（包括对应 bundle ID）默认使用 native-host 验收范围；普通 CLI 默认 operation。其他原生宿主在 begin 时显式附加 --verification-scope native-host。只有本次本来就是独立浏览器专项时才使用 --verification-scope independent-browser；该结果不能称为原生宿主通过。范围在建立请求时确定，不通过改旧时间线切换范围。旧文件没有此字段时按原 origin 保守推定，不能靠 runner 文案把旧离线报告升级为原生证据。

以下以用途已明确的 PC 演示／调研字段单据、单 HTML、本次已明确跳过独立流程图为例；移动等场景使用根 SKILL 对应入口。原文保存后立即 begin，必要首开按根 SKILL 独立执行并计入本次 T0；用途、原文与参数已确定后直接 prepare，已有时间线不重复 begin：

```sh
node scripts/requirement-plan.mjs prepare --requirement "<需求原文>" --usage-intent "<用途声明.json>" --terminal pc --memory "<项目目录>" --draft-output "<本次新目录>/draft.json" --brief --timing-file "<计时文件>"
```

prepare 已先将完整回执保存到 `<draft-output>.prepare-receipt.json`；stdout 截断时用回执开头的 receipt.readCommand（公共 read-receipt --file）只读恢复，不重跑准备或重置计时。完整读取实际 review.entryFile 的 planContext、reviewSummary、decisionContract 一次，并核对 review.reading。遵从该 entry 固定的 authoringMode：新回执有 review.authoring 时使用未签署 answersTemplate 写新的 answersFile，填写真实决定，保留 entrySha256、id/code，原 decisionsFile 保持未改；旧回执仍读取并 patch 原工作单且保留 binding。真实审查后原样执行 review.nextCommand。packetFile 留给 apply-review，不重复读原件或实现源码。本时间线已有实际操作门禁后，按[字段快速流程](field-list-quickstart.md)连续生成、验证、导出和离线复验：

```sh
node scripts/deliver.mjs --plan "<本次已审计划>" --project "<项目目录>" --delivery "<全新原生目录>" --out "<独立HTML>" --evidence "<全新证据目录>" --offline-check document --business-flow-diagram skip --timing-file "<同一计时文件>" --artifact-id "<本门禁实际产物ID>"
```

PARTIAL 计划显式附加 `--partial-preview`，generate 沿用其既定选择及真实输入；不为执行命令改签 FULL。连续入口沿用公开命令及同一 T0，阻断即停；只有结构化回执允许的严格 PARTIAL 例外可继续，并保留 verify 原退出码和来源状态。它只登记本次 artifact 摘要，不登记 T1/T2。看板改用[看板快速流程](dashboard-quickstart.md)的 dashboard profile；`manual` 表示离线专项操作未执行，不能登记其通过。

PC 代码用途可用该连续入口的 manual profile 按实际 split-files 自动导出并登记完整 manifest，仍须独立验收整个搬移目录。排错或扩展才独立调用 `export-code --delivery <原生目录> --out <全新代码目录>`，该分步命令不接受 timing 参数。读取其真实 `manifestFile`，它指向新 `delivery-manifest.json`，源清单另存为 `source-delivery-manifest.json`；新清单包含全部输出文件哈希，使用现有计时入口登记它，不能把入口 HTML 等同完整目录：

```sh
node scripts/delivery-timing.mjs artifact --file "<同一计时文件>" --id "<本次已登记的代码包artifact ID>" --path "<export-code回执的manifestFile>"
```

登记前核对该清单与整个目录一致，后续操作证据绑定同一清单版本。不套用上面的单文件导出命令或臆造 timing 参数。真实场景澄清的等待保留在同一时间线，答复通过真实上下文附件续接，不能重新 begin 或把等待移出统计。分离文件验证整个搬移目录和真实操作，产物摘要必须绑定完整交付，不能用入口 HTML 的摘要替代整个目录；未取得与本次格式匹配的合格证据时不登记 T1／T2。

连续入口已经运行相应 interaction 与离线验收，不再重复相同命令。分步排错时用 `verify.mjs pc <交付目录> --browser --browser-profile interaction --browser-gate --coverage-audit <本次生产回执> --report <全新验证回执.json>`；报告放在交付、flow、原 run 和 browser-out 之外。PARTIAL 严格例外按快速流程处理，原退出码和来源状态保留。smoke 只覆盖其实际范围，不先运行 smoke 再当作保存、刷新通过；需要多视口才选 full。独立 HTML 的 PC 工作台单据复验使用 `verify-static.mjs --html <该HTML> --delivery <原目录> --plan <本次已审计划> --out <新证据目录>`；它提供真实逐项操作与文件绑定报告，不写计时里程碑。只将本次确已执行并有证据的动作登记到原门禁，未覆盖的必要项补验；不把通用 PASS 映射为未测动作。修改草案配置时按快速流程 refresh-review；refresh-review 和 apply-review 不接受 timing 参数，不重建 T0。

正式实测使用本次原文审查后的 FULL 计划与正常生产入口；待审草案或显式预览应保持 PARTIAL，不能记为完整交付。上面的单文件计时导出必须先为同一时间线声明质量门禁，并传入准确的 artifact-id（单据 document、看板 dashboard）；它只登记本次 HTML 摘要并继续等待操作验证。组合交付沿用批量入口维护的两份产物计时，不重复登记。普通文本 recommend 如需接续同一请求，也必须传 --timing-file；无该参数的旧式调用不追加计时输出。

生成器在 stderr 持续输出当前阶段和累计用时。宿主使用可继续读取输出的进程会话；在阶段变化或长阶段中向用户展示“正在生成页面，累计 42 秒”这样的实际进度。prepare、produce、export 等有限命令尚未结束时继续读取输出，不能只等最终结果。安装首开状态为 OPEN_REQUIRED，或本次明确请求模板浏览／实验室时，按打开流程选择路线：受管理任务宿主由正式后台任务承载 --managed 前台服务，再单独执行有限的 --wait-ready；普通 CLI 用 --background。有限命令验证真实 READY 后立即打开实际 templateLab URL，不对长驻后台任务反复执行“等待完成”；已完成首开的普通离线生成不为计时或验收额外启动实验室。不使用 &、nohup，不移除 broker/沙箱环境或把跨 attempt 的 detached 子进程当作持续服务。本次必要安装首开或明确请求的实验室打开，以及规划、澄清等待、失败重试、资源检查、导出及操作验证均属于同一请求。

等待与重试必须保留：

```sh
node scripts/delivery-timing.mjs event --file "<计时文件>" --type waiting-start --label "澄清期间规则"
node scripts/delivery-timing.mjs event --file "<计时文件>" --type waiting-end --label "已收到期间规则"
node scripts/delivery-timing.mjs event --file "<计时文件>" --type retry --label "修复保存后复测"
```

重试沿用 requestId、T0 和全部失败记录。修复后同一产物可登记新的字节版本，旧版本摘要与操作失败证据保留；不同原始需求必须建立新请求。

## T1 和 T2

- T1：本次范围内所有约定产物均已通过首版可操作的必要动作，记录真实验证结束时间。
- T2：所有约定交付及完整验证已完成。完整验证可要求比 T1 更多的动作。
- 生成成功、文件存在、截图或 PREVIEW_READY 都不能单独建立 T1。
- PARTIAL／INCOMPLETE 回执保持原状态；未完成的范围不能登记为完整交付 T2。

在验证前冻结操作门禁 JSON。例如单据需要保存刷新，看板需要筛选对账；完整交付还需要独立空目录离线重开：

```json
[
  {"artifactId":"document","checks":["period-reference","save-reload"],"completeChecks":["period-reference","save-reload","offline-reopen"]},
  {"artifactId":"dashboard","checks":["filter-reconcile"],"completeChecks":["filter-reconcile","offline-reopen"]}
]
```

```sh
node scripts/delivery-timing.mjs gate --file "<计时文件>" --gate "<门禁JSON>"
node scripts/delivery-timing.mjs artifact --file "<计时文件>" --id document --path "<单据HTML>"
node scripts/delivery-timing.mjs artifact --file "<计时文件>" --id dashboard --path "<看板HTML>"
```

实际浏览器测试结束后，由测试驱动输出操作证据：

```json
{
  "schemaVersion":"prototype-builder.operation-verification/v1",
  "requestId":"本次实际requestId",
  "artifactId":"document",
  "artifactSha256":"本次实测HTML的SHA256",
  "runner":"实际驱动及版本",
  "finishedAt":"实际操作结束的ISO时间",
  "deliveryStatus":"PARTIAL",
  "checks":[{"id":"save-reload","status":"PASS"}]
}
```

checks 必须来自真实操作且 ID 不重复。失败写 FAIL，缺测写 NOT_COVERED；不能用手工编造的报告补里程碑。所有证据按内容摘要保留副本，后续覆盖原报告也不会抹去首次失败。

```sh
node scripts/delivery-timing.mjs verify --file "<计时文件>" --evidence "<实测操作证据>" --milestone ready
node scripts/delivery-timing.mjs report --file "<计时文件>"
```

只有完整范围已验证、原始交付状态允许且所有记录动作通过时，报告才可声明 deliveryStatus 为 COMPLETE，再以 milestone complete 登记。双文件请求必须分别验证两份文件，不能用单据的操作结果代表看板。

### 原生右侧证据

只有已取得真实原生操作证据并准备登记时才使用本节；缺操作工具的结论直接依据本次具名能力检查和 deliver.nativeVerificationNext 交接，不为组装不存在的 PASS 再读本节。无法操作与无法 capture／看图分开声明；首开仍按自己的流程处理。原 T0、FAIL、NOT_COVERED 和已有历史结果不改。

原生门禁报告额外记录 execution。presentationPlan、URL、文件卡发送成功和 NOT_RUN 回执都不等于页面实际显示；presentedAt 必须来自本次真实打开交付产物后的观察。每个 PASS 还要给出实际动作、动作时间以及可读取的证据文件摘要，例如：

```json
{
  "schemaVersion":"prototype-builder.operation-verification/v1",
  "requestId":"本次实际requestId",
  "artifactId":"document",
  "artifactSha256":"本次实测产物的SHA256",
  "runner":"实际原生驱动及版本",
  "finishedAt":"实际本次验证结束ISO时间",
  "deliveryStatus":"PARTIAL",
  "execution":{
    "scope":"native-host",
    "status":"OBSERVED",
    "host":"Qoder",
    "surface":"native-right-pane",
    "presentedAt":"实际右侧交付页面可见ISO时间",
    "presentationEvidence":[{"path":"/绝对路径/原生可见性证据.json","sha256":"该证据文件SHA256"}]
  },
  "checks":[{
    "id":"save-reload",
    "status":"PASS",
    "operation":"实际保存、刷新并从交付入口重开，核对持久化值",
    "observedAt":"实际该组动作完成ISO时间",
    "evidence":[{"path":"/绝对路径/保存重开操作证据.json","sha256":"该证据文件SHA256"}]
  }]
}
```

原生动作时间不得早于实际页面展示，也不得晚于 finishedAt。证据文件须为有匹配 SHA256 的绝对路径普通文件，持续保留；截图单独存在不代表保存或筛选已经操作，记录必须指向相应动作和观察。不接受通过填写当前时间代替过去未记录的事件。门禁与文件绑定检查只能验证报告一致性，不能代替实际操作本身。

必要的独立离线完整性检查与原生操作分别声明。例如在冻结门禁的 completeChecks 中包含 offline-reopen，同时设置 checkScopes: {"offline-reopen":"independent-browser"}；该项报告使用 execution: {"scope":"independent-browser","status":"OBSERVED"}，并保留自己的 operation、observedAt 与证据 SHA。原生必需动作仍须原生证据；单纯 CLI 的 operation 范围保留原格式兼容。没有当前范围的证据时，报告保留但不建立对应里程碑；FAIL、NOT_COVERED 不能改签为 PASS。

### 按实际业务范围判定操作证据

冻结的 requiredChecks／completeChecks 由本次原文、已审计划和交付范围决定。字段数、精度、记录数、框架壳及计算值属于当前项目配置；不得把某个业务用例的 11 项、七加三字段或八位精度变成所有 PC 项目的硬门禁。已有冻结门禁保持 ID 与来源映射，修正错误口径时追加更正与原因，保留旧证据；展示补充检查独立列出，不冒充已经执行的原门禁。

普通 PC 按 [单据展示与数据边界](document-line-items.md#展示与数据验收的边界)和 [逐字段必填核验](required-rules.md#条件必填零值和保存证据)解释对应结果；MDF 等业务对象产物按 [实际字段绑定](mdf-business-object.md)核对。结构验证、代码回归和独立浏览器证据仍属于各自范围，不会自动登记原生 T1。

原生验证绑定当前候选版本及包 SHA、实际交付 HTML／目录摘要、项目、宿主和页面模式。新候选不能继承旧包原生通过结论；只读详情、编辑草稿与查询各自观察，已审 `frame` 依用途和宿主交付契约核对，不从另一个宿主的显示推定本端成功。

门禁要求正常关闭后重开时，在保存成功后通过可见产品入口关闭本次页面，再从同一原会话的当前主交付链接重新打开，核对同一产物、记录身份和持久化值。保留打开前后 URL／origin 与产物摘要，以区分存储边界变化和数据丢失。刷新、另开独立浏览器或控制台导航不能代替这项原生步骤；工具不支持正常关闭／原会话重开时，该步骤保留 NOT_COVERED。其他只要求保存刷新的项目不擅自增加关闭重开门禁。

## 用户可读的结果

交付时同时列首版可用耗时、完整交付耗时、实际阶段、重试次数和未测范围。T0 缺失时写“已观测阶段 X 秒；宿主收到原文至开始规划的时间未记录”。T1／T2 缺失时明确写“尚未通过对应验证”，不填 0 秒。

### 历史端点与当前资格

report 是只读核对：原 T0/T1/T2 和旧报告保留，qualifiedT1、qualifiedT2、qualifiedFirstOperableMs、qualifiedCompleteDeliveryMs 才表示当前产物与当前证据范围仍合格的端点。currentStatus/currentPhase 和 qualification 给出当前判断及缺口。旧原生报告没有明确范围、展示时间或逐项动作证据时，不追认通过；可以用已有真实原始证据编制新报告，但不能补造动作或倒填原端点。

新的负向验证会把当前状态转为 VERIFICATION_PENDING、阶段转为等待操作验证，即使历史 T1/T2 仍非空也不会继续显示“完整交付通过”。后续恢复验证另有当前合格时间，原端点和全部失败仍留存。交付、规划与导出回执的 timing 摘要中 T1/T2 使用当前合格值，旧值置于 historicalMilestones；做统计不要读取 historicalMilestones 当作当前成功。

宿主真实错误终止须由能观察终态的协调者记录同请求 failure 事件并引用真实错误；技能不能直接观察或控制宿主自身的 API 重试。没有实际终态证据时不凭等待时长伪写失败，不因旧 timeline 为 RUNNING 就断言宿主还在生成。

简单单据、复杂单据、简单看板、复杂看板分组统计。探索每组至少三次；正式每组至少十次冷启动。记录硬件、宿主、模型、输入与字典／模板／快照摘要、缓存状态和每一次失败或超时。简单 T1 的 P90 目标不超过 180 秒，复杂不超过 480 秒；不得把预制计划、暖缓存或只有机器构建的耗时称为原始需求端到端达标。失败、超时、未送达和未通过原生验证的请求必须计入该组分母，不得只对成功样本计算 P90。没有合格原生 T1 的请求不能用宿主自报时间、离线探针或早于实际呈现的时间点替代。混用模型、并发或未冷启动的批次不能作为正式 P90。联合 HTML、Office 和 RP 分列实际阶段及各自验收耗时。

智能交付使用 `--origin smart-delivery` 或 `--origin com.yonyou.bridge` 创建计时请求，两者均按 native-host 核验。同一请求的原始 origin 和 T0 保留。文件查看、下载、HTTP 字节核对及独立浏览器操作均不登记为宿主内业务操作。
