---
name: prototype-builder
description: 根据自然语言或需求文档，使用 BIP 标准模板生成业务原型和离线页面；PC 按客户演示／需求调研或代码生成用途交付工作台页面或分离代码目录。当用户要求制作企业业务列表、详情、编辑页或工作台时使用，例如“做一个采购订单列表页，包含订单号、供应商、金额，支持查询、新增、编辑和删除”。支持 PC 列表、详情、编辑、树表、工作台、离线数据看板、组合布局及移动工作台、标准卡片列表、独立只读详情与详情编辑支撑页；也用于查看模板实验室、修改和验证已有原型。
---

# 原型构建师

使用当前技能随包的 plan → instance → build 生成标准业务原型。运行环境为 Node.js 22+、Python 3、bash；普通生成使用随包缓存，无需 npm 安装。先执行公开命令，只有真实诊断指向某处时才读对应实现；不预先遍历源码、模板、测试或其他安装。

按 BIP 标准生产 PC 普通业务详情时，即使客户只要求详情页，也附带同实体的标准列表作为承载入口；列表列取自详情实际显示的“基本信息”，不把明细行或其他信息分组混入。点击列表中的单据记录打开该记录详情，列标题保持标准排序、筛选等交互。已有列表沿用其已审字段和路由，不重复生成；只读详情仍只读，不借补列表增加编辑、审核等业务。空数据和单条记录都保留列表。此规则独立于工作台有无，移动端、受控组合、树型维护与 reference-fidelity 沿用各自契约；原文明示排除列表等真实冲突保留待审，不能伪造批准。

## 0. 调用入口与不支持的模式

已安装的四文件技能目录含 `prototype-bootstrap/restore.mjs` 与 `payload.br`，仅在该安装目录执行还原。返回的 `skillRoot` 是已还原运行目录，含 `scripts/requirement-plan.mjs`，不含 `prototype-bootstrap/`；直接读取其 SKILL 并执行公开 prepare，不再在还原树上运行 restore。`invocation` 回执给出运行目录、prepare 命令前缀及必须执行的流程。还原树只用于本地执行，不是上传包；需要安装时仅用正式四文件 ZIP，不上传展开后的 cache、assets 或 packs。

技能流程只在宿主实际调用本技能后生效。YonWork 主智能体未调用或读取技能时，本包无法阻止其自行 write HTML，也不能修复宿主绑定或分派。`HOST_SKILL_DISPATCH_UNAVAILABLE` 只记录调用受阻，不证明宿主问题已修好；沿用已安装技能入口，不用新的调用方式或手写页面绕过。手写页面、拼接脚本、template-router 或 yonwork_format 产物不属于本技能交付。进入技能后，所有业务生成均由当前版本 prepare → review → produce → deliver 执行，保留本轮回执和产物身份。

先由公开 prepare 检查布局是否支持，再处理用途、外壳和业务字段。遇到“左树右表单”“左边分类树、右边分类树维护表单”等需求，必须明确告诉用户：**当前不支持这个模式**；逐字提供三项：**切换为标准左树右表 / 切换为左表右卡 / 不同意，停止构建**。**不同意则无法继续构建**。等待本轮真实选择；标准左树右表走 tree-list / tree-list-crud，左表右卡走[标准列表的卡片视图](workflows/simple-list.md#标准列表的卡片视图)。在同一张列表页点“卡片视图”，左边选记录，右边显示该记录的详情，点“列表视图”切回。布局选择不等于用途或外壳已确认。未真实选择支持的布局时不得审查放行、produce、导出 TreeRecordWorkspace，不能自动改成无壳或补造上级分类控件形态。不得用历史“树形参照、选节点”代替本次答复。缺失、拒绝或不可核验的答复保持阻断，不默认推荐项或第一项。

## 1. 保留原文和同一请求计时

首次激活执行第 3 节的宿主首开动作。支持右侧网页的宿主在当前任务右侧打开模板实验室；智能交付当前会话没有可见预览时，必须在本会话的进度或澄清消息给出经验证的模板实验室 HTTP 入口。其他宿主仅已确认没有右侧网页机制时回退会话链接。有业务原文时先登记收件时间，首开与需求处理并行。

本地运行先核对工作台显示的工作区根和本次原件的可读性。工作区外的原件若读取超时或被系统拒绝，用工作台的本地文件选择器或由提交方将同一文件放进可读工作区，核对文件身份后沿用原计时继续。已能读取的原件直接使用。

将截图交给宿主图像查看工具（如 `view_image`）、图片预览或 Markdown 显示前，先用根 `scripts/stage-image-preview.mjs --source <截图绝对路径> --workspace-root <客户端显示的工作区根> [--out <工作区内图片绝对路径>]` 核验展示入口。自写 Playwright、额外视觉检查与正式 PNG 均适用；工作区外的 /tmp、/private/tmp 或安装缓存截图必须指定工作区内 `--out`，按原字节暂存，之后只用返回的 `viewImagePath` 或 `markdownImage`。工作区根取宿主当前界面，不用 shell cwd 替代；原始路径仅保留在 provenance，不再作为查看目标。保留原采集回执，图片暂存成功不等于已经看图或原生验收通过；失败保留原记录并修正合法路径，不放宽宿主边界。详见[图片展示路径](workflows/static-html.md#图片展示路径)。

先按用户意图区分输入，不凭扩展名代选。Markdown 或 HTML **需求文档**直接将原件传给下文的 prepare；Excel 业务明细用 --attachment，不重抄成提示词或 CSV。一句话没有明确用途和外壳时走第 2 节，真实补充另存附件，在原时间线上继续。

明确要求**复刻已有页面**时，不把参考 HTML 当需求说明。对本地筛选／编辑表格参考，使用 `scripts/replicate-reference.mjs prepare --reference <原始HTML或PNG> --viewport <宽x高> --out <新的审查目录>`；截图的真实交互说明另用 --interactions 传入。先核对观察结果、确认能由原件支持的字段和交互，再用 build --reference、--review 和新 --out 生成。详细输入范围、审查字段和重放方法见[本地参考页复刻](workflows/reference-replica.md)。不能从静态像素猜出未说明的业务规则，未知或不支持的页面如实标未覆盖，不用原件 iframe 或静态截图冒充交付。对方没有说清 HTML 是需求还是参考页时，只问用途，不先走两个流程。

聊天中只有一句需求时，将该条用户消息逐字保存为主需求 .txt，begin 与 prepare 的 --requirement 都指向它。保存真实澄清答复后用 --attachment 加入同一请求。宿主给出的技能路径和工作目录仅用于定位文件。已有需求文件保留原路径和字节。T0 取宿主真实接收回执；不可核验时省略 received-at。

移动列表或移动单据走移动目录入口：`node scripts/requirement-plan.mjs prepare --terminal mobile --requirement <原始需求文件> --attachment <用户原始.xlsx> --memory <本次项目> --draft-output <新目录/draft.json> --brief`。没有附件时省略 --attachment，已有时间线时沿用 --timing-file。直接审查本次公开入口生成的移动草案，再执行 produce 和 verify mobile。下文的 --usage-intent 属于 PC 工作台与导出格式设置。

```sh
node "<技能绝对目录>/scripts/delivery-timing.mjs" begin --project "<本次project>" --file "<本次timelinePath>" --requirement "<原始需求文件>" --received-at "<真实receivedAt>" --request-id "<本次requestId>" --origin "<实际宿主>" --kind raw-requirement
```

使用实际宿主 origin 保留收件时间。普通生成使用 --verification-scope operation。用户明确要求在某客户端内完成具名操作验收时才采用 --verification-scope native-host 并登记相应门禁。报告 T1 时同时给出 verificationScope 和对应操作证据。

已有时间线只 report 一次，核对 requestId、T0 和原文身份后续接，不重复 begin。明确的请求、技能和项目根目录直接复用；不扫描父目录、全局技能或别的工具的证据找路径。每个独立 shell 调用重新声明相同已核对的任务局部变量，不依赖上一调用状态。

已有真实门禁时仅在 begin 附加 --gate；之后用 delivery-timing.mjs gate 登记。prepare 不接受 --gate。首开、澄清等待、审查、重试和交付都计入同一请求，长阶段报告累计用时。只在计时诊断或登记真实操作时读[交付计时](workflows/delivery-timing.md)。

## 2. 布局支持后判断用途和工作台壳

PC 分别判断用途、外壳和交付格式。壳必须有本任务用户明确原句；“只做这个页面”“生成 HTML”、演示用途、代码用途和旧默认值都不能代替选择。已有有效决定直接继承，不重复问。

用途或壳缺失、含糊或冲突时，先读[用途与交付](workflows/scenario-delivery.md)并保存 needs_clarification 声明，调用一次第 4 节 prepare 取得阻断回执，随即询问实际缺失项并停止。两项都缺失合成一次提问。首次引导按第 3 节与业务澄清并行，收到答复再准备业务草案。回执有 options 时逐字配对呈现 label/description，不代选或改写。

自动权限、无法显示问卷、工具缺少提问入口都不提供业务确认；改用普通对话提问并等待真实答复。问卷仍为未作答、确认按钮禁用、静态选项文案、第一项或“（推荐）”都不是用户选择。不得把执行者默认、建议、推测的 User: 内容或代答写入“真实上下文”。用途和外壳只引用真实答句；问句与“只要 PC 端，不要移动端”分别是问题和端约束，均不是用途或壳的答案。

收到真实答复后逐字另存，以 --attachment 合并；原文、原 T0 和等待记录不变。所有影响配置的后续答复也必须绑定到有效来源，不能只写进审查决定。

填写 --usage-intent 时使用顶层 status、scenario、frame、deliveryFormat、sourceQuotes；resolved 另填 assessment，内部固定为 purpose、frame、deliveryFormat。例如原文“用于客户演示，带工作台”对应 purpose 为 `{"value":"customer-demo","sourceQuotes":["用于客户演示"]}`，frame 为 `{"value":"workbench","sourceQuotes":["带工作台"]}`，未声明格式对应 deliveryFormat 为 `{"value":null,"sourceQuotes":[]}`。按本次原文替换引文和判定。未知用途的 needs_clarification 省略 assessment，填写 reason 和 question；用途已明确时按[声明样例](workflows/scenario-delivery.md)保留已知维度。引文保留原文空格及标点。

用途和壳均明确后：客户演示／需求调研按已确认的 workbench 交付，默认 single-html；客户演示明确无壳例外按来源处理。代码接入维护必须明确 none + split-files。双用途各自选择明确后分别交付。用途、壳、格式分别保留 assessment 和连续原句；未指定格式可以采用相应用途的既定默认，不能把默认写成用户要求。移动沿用原契约。

## 3. 首次启动提供模板实验室指引

先区分客户端是否支持右侧网页与本次工具是否已发现、可调用，再分别记录右侧打开、原生截图及查看、点击输入、关闭重开的 AVAILABLE／UNAVAILABLE／UNKNOWN。Qoder、WorkBuddy 已有右侧打开机制；未列出工具、调用失败或没有截图能力都不能把客户端判为 UNAVAILABLE。其他宿主能力未知时，先核查一次实际工具或客户端能力，工具无变化时复用结论，不循环探测。

```sh
node "<技能绝对目录>/scripts/template-lab-first-open.mjs" status --host "<实际宿主稳定标识>"
```

按回执的 `nextAction` 执行[首次打开流程](workflows/template-lab-start.md)。智能交付当前右侧没有预览时，以 `--host smart-delivery --current-preview absent` 查询，并在可获得真实任务 ID 时传 `--task-id`；不能用历史首开记录代替当前会话入口。`current-preview` 表示当前可见状态，`right-pane` 仍表示客户端能力，两者不要混用。智能交付未确认当前可见预览时可返回 PROVIDE_LINK；其他宿主仍需已确认 unavailable。只发送 GUIDANCE_READY.message，命令输出不代表消息已经发出。

- `PROBE_RIGHT_PANE`：其他宿主能力未知时核查一次实际工具或客户端机制，保留未判定状态；不能把未找到工具直接当成客户端不支持。智能交付当前没有预览时使用上述会话入口路由，不把它卡在能力探测。
- `OPEN_RIGHT_PANE`：立即准备模板实验室，收到 READY 后先执行 `nativePresentation[host]` 的工具调用，再进入详细业务审查。工具按需暴露时使用回执的完整工具名获取，其他宿主调用当前任务的右侧网页预览。若 WorkBuddy 提供 `present_files`，用当前任务工作目录展示唯一的 templateLab URL；Codex 提供 `open_in_codex` 时选择 right browser。保留实验室标签，业务另开。按 capture → 实际 view → confirm 核验。历史 LINK_PROVIDED 仍须打开；临时调用失败保留 OPEN_REQUIRED 与原因。智能交付当前没有预览时重新以 current-preview absent 查询，按会话入口路由处理；其他已支持宿主不改为 unavailable。业务准备可继续。
- `PROVIDE_LINK`：智能交付当前没有预览，或其他已确认没有右侧网页机制的客户端。以回执保留的同一 host、current-preview、task-id 和真实 right-pane 参数执行 guide；第一条进度或澄清消息提供其验证的可看地址，说明点模板卡片查看示例。智能交付只使用当前健康服务的 HTTP 入口；收到 `WAITING_FOR_OWNED_SERVICE` 时按回执的启动、等待及再次 guide 命令取得 `GUIDANCE_READY`，不分享安装缓存文件。其他宿主无可用服务时仍可提供已准备的离线 HTML。链接是中途进度消息，不能作为未完成业务请求的最终答复；发出后立即执行 `afterProviding`，保留相同能力判定，再沿原需求和同一 T0 继续，不要求用户重述已有字段或操作。仅浏览模板时完成该请求的浏览动作即可，不声称生成业务原型。服务存续期间保留该后台任务，链接不代表原生页面已可见。
- `CONTINUE`：其他宿主同安装、同宿主已完成对应首开动作后，普通新任务直接处理业务；智能交付的入口提供记录绑定当前真实 taskId，不能沿用别的会话记录。无法取得实际 taskId 时，provided 只承认本次发送调用，不保存可供下一会话复用的记录。用户明确要求浏览时重新打开。status 的 `--right-pane available|unavailable` 表示已核实的客户端能力；已支持的客户端不能被 unavailable 覆盖，打开调用报错或缺少截图只记录该步骤失败。

**宿主打开工具：**WorkBuddy、Qoder、YonCode 的稳定标识分别为 `workbuddy`、`qoder`、`yoncode`。WorkBuddy 优先使用当前任务右侧浏览器预览；Qoder 使用就绪回执提供的具名右侧内置浏览器调用；YonCode 及其他宿主核实本次右侧能力后使用其真实入口。Codex 有右侧浏览器面板时在该面板打开。原生采集适配存在不代表客户端打开工具可用；客户端已支持而本次调用未完成，也不等于客户端不支持。

受管理宿主用正式后台任务承载 --managed 服务，再独立有界 --wait-ready；普通 CLI 才用 --background。不要等待长驻服务退出，不用固定 sleep、反复轮询、nohup 或修改沙箱替代管理。用途与原文明确后，业务 prepare 可与首开等待并行；保留实验室标签，业务另开聚焦。

## 4. 一次准备，一次完整审查

只选择匹配本需求的入口，不整读所有专题：

| 需求 | 读取 |
|---|---|
| PC 表头／明细、字段、数值、本地数据 | [字段单据快速流程](workflows/field-list-quickstart.md) |
| 纯 PC 看板 | [看板快速流程](workflows/dashboard-quickstart.md) |
| 简单 PC 列表 | [简明列表](workflows/simple-list.md)；跨实体再读[关联实体](workflows/foreign-key-list.md) |
| 左树右表 | [树表](workflows/tree-list.md)；增删改再读[树表增删改](workflows/tree-list-crud.md) |
| 左树右记录表单、分类／目录维护表单 | 当前不支持；先由公开 prepare 给出第 0 节三选硬性引导。真实选择标准左树右表后读[树表](workflows/tree-list.md)与[树表增删改](workflows/tree-list-crud.md)；选择左表右卡后读[标准列表的卡片视图](workflows/simple-list.md#标准列表的卡片视图)；不同意则停止，不自行造上级分类参照 |
| 单据与看板联合 | [联合交付](workflows/joint-document-dashboard.md) |
| 移动、多对象、组合布局 | [规划契约](assets/runtime/references/production-workflow.md)；组合再读[组合流程](workflows/composition.md) |

涉及业务对象、枚举／状态、期间、日期时间，必读[业务选择、参照与日期时间](workflows/reference-and-temporal.md)，不等用户写出控件名称。业务对象、候选结构、展开方式及单多选分别判断；字段名和演示记录条数不能决定档案结构。保留 referenceScenario 与字段绑定来源；缺选型依据不靠填 kind=list 消除待审。高级参照能力未支持时记录缺口，不降级冒称完成。

明确明细计算／跨页规则再读[明细速查](workflows/document-line-items.md)，确需示例才读[完整示例](workflows/document-line-items-example.md)；收货、状态等按该流程的具名诊断展开。日期、期间含义、公式、候选、必填、自动编号未知时保留待审，不猜。普通档案无来源保持空态；已有版本化能源演示字典仅按明细流程的适用条件使用，不覆盖用户候选、空数组、枚举或禁止演示要求。

```sh
node "<技能绝对目录>/scripts/requirement-plan.mjs" prepare --requirement "<原始需求文件>" --usage-intent "<用途声明.json>" --terminal pc --memory "<本次project>" --draft-output "<本次新目录>/draft.json" --brief --timing-file "<同一timelinePath>"
```

专门评估「自然话术到可审核业务草案」时，可使用试点入口 `node scripts/business-requirement.mjs inspect|draft|patch|project|compile-readonly-list`。默认生产流程不切换。输入和原件快照只保存在任务目录；详见 [业务草案试点](workflows/business-requirement-draft-pilot.md)。草案、投影、未签署 plan 均不表示语义批准、原型已生成或原生验收。委托外部工具前确认其数据范围，未授权不发送原件。

真实上下文附 --attachment。Office 自动解析并保留原件哈希、单元格和原格引文；用途判断前确需读取时用公开 parse-requirement-input.mjs 一次，后续仍传原件。审查必须覆盖完整正文、所有字段表及嵌图；读取解析后的图片并核对布局和可见字段。图片未读、表格待审或来源未解析均保留缺口，不能以自行摘要替换原件，也不能因为表格漏列而删除正文明示字段。

先读 continuation.status；输出丢失按 receipt.readCommand 恢复原回执，不能重跑 prepare：

- OPERATION_SCOPE_CLARIFICATION_REQUIRED：将 question 和 options 交给当前用户，例如无主语的「不新增、不编辑、不删除」。不要从相邻的「详情页只读」推定三项动作限制的身份。答复未明确前停止，不写草案或产物；按实际回复范围逐字保存为 --attachment，继续同一任务和计时。选项必须带完整限制句；若答复仍只包含序号或简称且无法绑定到完整选项，补问范围，不自行扩写为用户原话。
- DRAFT_REVISION_REQUIRED：只读当前草案、原文和 revision。配置确有错误才改独立副本并 refresh-review。缺少参照结构或期间含义等业务依据时，一次合并询问缺失事项；不能靠默认控件让结构校验通过。旧 entry 和 answers 此时不审。
- AUTHOR_CURRENT_REVIEW：有文件读取工具且回执提供 fileReadRanges 时，一批读取 entryFile 的全部连续行段，按 firstLine（从 1 计）和 lineCount 定位。上下文中直接审查这些内容，无需写分片、合并副本、美化 JSON 或另查源码。文件读取截断、缺少该能力或回执没有行段时，按 continuation.reading.nextReadCommand 开始，完整消费每个片段，然后只跟随返回的 nextReadCommand。v2 的 endOffset 是片段末尾，nextOffset=-1、complete=true 或 null 命令表示完成。非零立即停止并保留 stderr；不自写 while、不吞错、不读空片、不用 head 或 [:N] 截断契约。拼接哈希一致不等于执行者已经读过完整内容。
- REFRESHED_DRAFT_BLOCKED：保留真实阻断，不猜控制 ID、不试签 FULL、不循环刷新。

完整审原文、planContext、reviewSummary、decisionContract 和 authoring 一次。 原 Word 含图时，按 source.visuals 的原图路径和章节位置逐张使用 scripts/stage-image-preview.mjs 后打开 viewImagePath；未查看、无法打开或识别不完整时保留 SOURCE_VISUAL_REVIEW，不能将提取成功当作需求已核销。用当前最小 template 写新的 answersFile；保留 entrySha256、id/code，原 decisionsFile 不改。有了完整形状和控制列表，下一步直接填写实际决定并 apply-review，不再读 guide、produce、usage-intent 或测试来确认已给契约。旧回执无 authoring 时按原工作单形状处理。

常规单据先用当前 reviewSummary 完成决策：字段与精度看 fieldMapping、entities 和 tables；列表、保存位置与编辑路由看 pages、controls 和 actionScopeSurfaces；初始单据和候选对照 data 与 sourceText。需调整配置时只修改原文要求的差异并使用 refresh-review。当前契约能回答的字段、草稿、控件和操作规则在此完成审查。其余诊断由正式命令给出，只有该命令报出具体问题时再打开它指向的实现。

碰到会改变产物的原文前后冲突，或需求与当前适用规范有明确冲突，必须在当前任务实际问客户，不能用审查意见、默认模板或历史答案代选。并列给出原文两处和位置；若是规范冲突，给出实际规范入口、具体条款及受影响的页面或动作。一次合并尚未解决的问题，列出可选方案和各自影响；若某选项当前不可实现或不允许，明确说明并保留停止路径，不承诺绕过规范。客户未明确选择前，不得为冲突范围签审、生成或改写交付状态。仅表达不同但业务含义一致，或已有本轮明确答复时，不重复问。

逐项核对字段顺序、控件、精度、单位、数据、动作、计算、关系、否定与冲突；pending 不是全部需求。每项决定使用连续原句和实际承担该项的 deliveredBy。未实现／未知保留 PARTIAL、NEEDS_REVIEW 和 coverage 缺口；字段局部不可取消不能使用整记录 editStatePolicy 代替。原文勾选控件不改成是／否下拉并宣称等价，公开契约缺能力时明确记录。只有完整原文要求均实现才可 FULL。用途判断不等于审查通过，引用登记不等于实现或操作证明。0 与空分开，用户数据和显式空数组优先。

每版有效来源只 prepare 一次、真实审查一次，apply-review 后立即生产。真实答复增加或改变来源时保留为附件，按同一 T0 重新绑定；不能把新答复只塞进旧 answers。只有实际配置改变才允许一次 refresh-review；同哈希或 changedSections 为空不得再审。具体命令失败才读相关实现。服务明确 retryable=false、429 或 USER_QUOTA_EXHAUSTED 时停止，不内部重发。

## 5. 连续生产，按真实结果交付

单产物 PC 用字段／看板流程的 deliver.mjs，连续执行 produce → interaction verify → 对应导出 → 离线复验；不手工重复 materialize/build。沿用已定流程图选择，明确 generate 才读[制图流程](workflows/diagram.md)。PARTIAL 显式 --partial-preview，不为导出改签 FULL；STRICT、STRUCTURE_V2 和来源门禁保持。部分预览的回复首段必须保留“未完整交付”及缺项说明，资料包使用“部分预览”名称，不能改称完整交付；即使预览可打开、通用浏览器检查通过也不改变该状态。

**文件交付时机。** 将 `--out` 直接设为用户指定的最终目录和文件名，正式 ZIP 会生成在旁边。按以下顺序处理：

1. 检查 finalReply.status。READY_TO_SHARE 按正式回执交付；GENERATED_PENDING_VERIFICATION 必须立即发回执的 finalReply.markdown 中的待验证链接，不等预览、截图或浏览器实操，不包装成正式交付 ZIP。
2. WorkBuddy 与 Kimi Code 使用对应的 `--host workbuddy`／`--host kimi-code`。单 HTML 首次返回 `WAITING_FOR_BOUND_SERVICE` 时，立即执行 `presentation.preview.command`，作为一个受管理后台任务。服务真正就绪并绑定同一 HTML/ZIP 后，取服务回执的 `finalReply`。
3. **下一条可见消息立即原样发送 `finalReply.markdown`，再调用右侧呈现或继续原生检查。最终回复也保留这些可点击入口。** WorkBuddy／Kimi Code 应包含 HTTP 预览、离线 HTML 下载、完整 ZIP 下载三个链接。只说“已在右侧打开”、列文件名、`present_files` 成功或反引号地址，都不能替代链接消息。

链接之后说明原 FULL/PARTIAL 及待核验项；服务启动或链接分享不升级原件 SHA、离线与原生状态。HTTP 链接仅在服务存续期间有效，下载后的 HTML 与 ZIP 可离线使用。Qoder 与智能交付保留正式回执中的离线文件入口。客户只要求生成时，完成可用的右侧呈现后结束；明确要求客户端实操或已有具名原生门禁时，在分享链接后完成该操作。复用本次独立离线回执，不重复建包、搬移、扫描或重做相同检查。

智能交付首次交付回复以本次验收回执为准：
- PC 单据、看板从 `deliver.mjs --host smart-delivery` 取包；移动端从 `verify.mjs mobile` 的浏览器门禁及 `--report` 取包。命令中的 `--workspace-root` 取客户端显示的工作区根目录。业务子目录、output 和命令工作目录可以与它不同。
- 智能交付没有右侧网页预览，不查右侧或抽屉。会话区有真实截图可以附上，但不是交付前提；发送可点击的业务链接后让用户自行打开，不代点或重复其他工具的验收。待验证链接仅适用于本次生成成功、静态校验通过、浏览器未启动；原需求仍不明确、静态验证或浏览器实际断言失败时，不走该分支。
- 成功时第一段直接粘贴 `handoffPackage.finalReply.markdown` 的完整 Markdown，保留两个可点击目标及其原文。正文和补充文件清单中的每个文件引用，只能复用本次验证的规范 Markdown 链接，或写成“离线原型”“完整资料包”等无路径、无扩展名的普通标签；不要输出裸文件名、相对路径、裸绝对路径或反引号路径／文件名，宿主仍可能把它们自动转成指向另一工作区的错误链接。完整 ZIP 只用该回执的 path 与 SHA；其中已包含本次生成的需求基线、AI 接手说明、业务对象 MD 和验收原件。文件入口用于查看或下载，不代表业务页面已在宿主可见。目录型产物提醒用户整包解压后打开包内入口。独立页面复刻直接用 `presentation.workspaceFile.markdown`。
- 工作台对大 HTML 会提供下载；下载单 HTML 后用浏览器打开。需要现场预览时才启动绑定服务，并在服务运行期间单独提供临时链接。交付后的重开从原回复的文件或 ZIP 进入。详见[展示回执](workflows/static-html.md)。

原生目录、导出路径、证据目录全新且相互分离；evidence 不混首开文件，重试另编号并保留旧失败。普通生成传 --timing-file 沿用原请求计时；原时间线已有具名门禁时再传对应 --artifact-id。用户要求页面支持编辑、保存、刷新是业务要求，先由正式生成与离线验收验证。只有明确要求客户端内实操才另做宿主验证。没有真实 T0 保留缺失，不登记自动 T1/T2。

浏览器在当前沙箱不能启动时，保留本次失败及未验证状态；不要自动申请沙箱外 Chrome、zsh 或另写 driver 来获得 PASS，也不读取旧报告充当本次结果。该回执只描述技能调用后的结果，本包不能阻止宿主另行启动 Chrome、发起 Shell 或弹出权限请求，不能据此宣称宿主问题已修好。脚本中的 FULL 仅表示该份计划声明与技术检查的范围，不证明真实用户答复或原生 T1；同时报告实际 verificationStatus、nativeAcceptance 和 T1。模型自述“交付成功／FULL”不是验收证据。

只读最终回执及其具名失败证据。工作台单 HTML 单据用 offline-check document，看板用 dashboard；manual 即 NOT_RUN。FAIL 保留原退出码，先定位实际失败项；移除错误配置后仍缺原业务规则，只能报告该故障消除和新增未实现项，不能报告需求已修复。浏览器 PASS、未覆盖数、需求覆盖和交付状态分别列明。不得吞退出码、删断言或重跑同输入来消除失败。修改测试器也须保留原 FAIL 并独立复核。移动、联合和其他范围走[生产流程](workflows/production.md)。

产物绑定及离线结果允许呈现后，立即打开主业务产物，后续文档不覆盖它。PREVIEW_READY／ARTIFACTS_READY、文件存在、截图和首显都不等于原生通过。复用 nativeVerificationNext 和既有工具能力，执行可覆盖的实际动作；缺能力立即携原 gate、timeline、产物与 NOT_COVERED 交接，不再循环阅读长文确认工具缺口。

- WorkBuddy 与 Kimi Code 的单 HTML 原生预览优先使用回执给出的绑定 HTTP 命令，不能把 `file://` 在右侧打开等同于可用预览。服务 `finalReply` 就绪后先原样分享；右侧打开同一 `normalEntry.href`。WorkBuddy 直接执行服务回执的 `normalEntry.presentation.workbuddy.toolCall`：使用原任务 cwd，`present_files.files` 严格只有该回执的一个 HTTP URL，作为本次最后一次展示调用。离线 HTML、MD 和 JSON 仅作聊天下载，不拼入 files，也不随后单独展示。核对工具返回只有同一 URL 的一个 previewed、files 为空；否则保留焦点覆盖错误并只重新呈现该 URL，不重新生成原型。分离目录沿用正式预览命令；Qoder 单 HTML 保持文件优先、实际受阻后再用绑定预览。操作能力可用时才按[宿主展示闭环](workflows/static-html.md#宿主预览与交付入口)执行冻结门禁并留证；已确认缺能力时携带 actual artifact、原 gate、timeline、缺工具原因及未覆盖项交接。保留 PARTIAL、INCOMPLETE、原生未测和离线状态；可见、保存及关闭后重开必须实际后验，服务就绪不自动登记任何里程碑。

- 实际验收哪个可恢复入口，就提供该入口及实测打开位置。使用服务预览时按真实回执的 `normalEntry.href` 提供访问链接；WorkBuddy 的普通 URL 不代表可从当前任务右侧重开，`reopenEntry` 在尚未观察到具名宿主卡片、历史项或其他受支持控件时保持 `NOT_COVERED`。单 HTML 必须核对 `normalEntry.servedArtifact` 的路径与 SHA 对应登记的导出本体，入口实际返回同一 HTML 字节，同源独立页不能代替。离线 HTML 下载另列；HTTP 与 file／内嵌入口存储独立，不承诺保存值互通。发现真实可恢复宿主入口后，须实际关闭业务标签，再点击同一已观察入口重开，核对当前任务右侧、同一宿主、交付和保存数据；反引号 URL、手输地址、重复展示工具调用或另一文件卡都不能替代该动作。Markdown 外开浏览器、HTTP 200、queued/previewed 或临时内存保存都不代表当前宿主已通过。缺少可恢复入口时如实保留未完成，不承诺右侧重开，不改宿主权限／存储策略。

分离代码搬移整个目录后复验资源和路由；保留本次实际宿主的权限及存储策略。

必要操作实际通过才登记 T1；完整范围和文档满足才登记 T2。首文件时间、脚本耗时、用户等待分别报告；原生、离线、资源和像素结果分开，未测像素为 NOT_RUN。

## 6. 页面与交付约束

- 外壳、导航、按钮及默认保存并新增遵守[PC 外壳与控件约束](workflows/pc-shell-and-controls.md)。列表复用标准查询区、工具栏和表格，不编造顶部标题、面包屑、说明或统计卡片。
- 单据清单按真实表头提供可审查的列与查询，明确的列／查询配置优先；不能交付只有按钮的空查询栏，也不能沿用样板的状态默认值。实际验证匹配、空结果与重置，搜索只筛选当前记录。
- 列表操作区保持标准主／次按钮；表格行操作使用默认文字按钮，模板实验室与业务产物一致，不能把两种区域混改。
- 普通主／次按钮最小宽 60px、左右 padding 各 12px，长文案自动增宽；行操作文字按钮和纯图标按钮保持各自变体。标准业务弹窗标题区 40px、关闭图标 16px、底部操作区 48px。确认提示的标题和正文共用可伸缩文字列，图标独立，不重复缩进正文右侧。
- 弹窗使用标准组件，表单默认线性；只有本次明确框式要求才切换。参照搜索、子表编辑遵守各自标准，不将表单默认强套进去。
- 页面或弹窗需要常驻平面提示时读[平面提示](workflows/inline-alerts.md)，按原文选择常规／警告／错误／成功，复用标准组件及预置图标；默认不可关闭、不自动消失。普通操作完成反馈不自动升级为常驻提示。
- 原文明确录入／编辑时，主入口应直接可录入；泛业务单据和明确只读／查询保持对应语义。保留合法的详情、编辑、返回与样例路径。
- 简单 PC 演示应用复用标准首页和单层工作台；常用与快捷应用各列一次，列表服务默认只开主列表，详情／编辑／新增归属服务。代码用途正常无壳路由，不先造壳再隐藏。
- 有内部详情／编辑依据的实体各交付一份 business-object-requirements 文档，另附 DELIVERY.md、需求基线、AI 接手说明和原回执。用实际路径、哈希、状态及 issues；内嵌不等于独立提供。MDF 未知保留 NEEDS_REVIEW，不造档案、不阻塞已有合法预览；确需定义时读[业务对象文档](workflows/mdf-business-object.md)。
- 用户要求演示来源仅放配套说明时，按[看板来源说明](workflows/dashboard-quickstart.md#演示事实的来源说明)处理，不在业务页额外加泛泛提示。

## 按需扩展

当前明确索要可编辑 Axure/RP 才读[原生导出](references/native-document-export.md)，历史、否定或未成立条件不触发，不默认探测安装依赖。具体契约错误查[PC 契约](packs/bip-web/runtime/bip-tailwind/INSTANCE-CONTRACT.md)、[PC 例外](packs/bip-web/runtime/bip-tailwind/EXCEPTIONS.md)或[移动契约](packs/bip-mobile/runtime/mobile-tailwind/INSTANCE-CONTRACT.md)的对应部分。项目续改和记忆按[运行时](assets/runtime/SKILL.md)、[项目记忆](workflows/memory.md)处理，复用既有身份校验，不改旧记录伪造新运行。
