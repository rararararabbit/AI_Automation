# PC 数据看板生产

PC 生产线支持 `dashboard` 正式页型。先按[用途与交付](../workflows/scenario-delivery.md)判断并绑定场景：演示／调研带工作台，默认单 HTML；代码用途无工作台且分离 HTML/CSS/JS/images。图表使用随包 ECharts 6.1.0，筛选与页签使用本地 Tinper 组件。生成环境需要 Node.js 22+、Python 3、bash；普通生成无需安装 npm 依赖。

## 生成入口与按需目录

普通业务需求先用[看板快速流程](../workflows/dashboard-quickstart.md)：短 prepare 生成草案和真实审查工作单，按 entry/decisions/nextCommand 完成审查，再用连续入口生产、验证和导出。不要使用无 `--draft-output` 的旧 prepare 再从空文件拼 plan。本页保留配置、范围和视觉契约，只在本次需求或具体诊断涉及该部分时读取。

- [页面与范围](#页面与范围)
- [配置契约](#配置契约)：数据源、筛选、查询、内容块、动作与状态
- [组件与视觉硬规则](#看板组件与视觉硬规则)
- [样式与资源维护](#样式与资源维护)
- [验证与宿主展示](#验证)
- [总览组件扩展](#总览组件扩展2026-11-17)

## 从已审规格生成实验室离线示例

纯看板入口与单据/联合入口共用正式 prepare → produce → export。输出目录必须是源码目录外的新目录；输入必须是本次已审 PC 计划，明确流程图选择。以下命令使用同一请求已建立、尚未登记操作结果的时间线：

```sh
node scripts/build-dashboard-demo.mjs --plan "<已审看板plan.json>" --out "<新示例目录>" --timing-file "<本次已有时间线.json>"
```

纯看板输出 `dashboard.html`。旧 `node scripts/build-document-demo.mjs --plan ... --out ...` 和 `buildDocumentDemo` API 保持兼容：单据输出 `prototype.html`，联合交付输出 `prototype.html` 与 `dashboard.html`。需要同请求计时时也传入同一个 `--timing-file`；它的质量门禁须准确列出本次 document/dashboard 产物及必验动作。未知 T0 保持 null，不从 builder 启动时刻补造宿主提交时间。无需计时时省略该选项。

入口保留原计划的审查人和 PARTIAL/FULL 状态，正常生产门禁不变。原 PARTIAL 计划仍只得到相应预览，不会因脚本成功而升级；该生成脚本本身不启动 HTTP 服务，最终宿主展示另按下述验证闭环处理。`demo-manifest.json` 记录各步骤命令、起止时间、原始日志、实际生产回执和 HTML 摘要，生成结束为 `EXPORTED_REQUIRES_BROWSER_ACCEPTANCE`、`browserAcceptance=NOT_RUN`。随后把新单文件复制到空目录实测，按实际动作证据登记 T1/T2，不能拿 builder 的 elapsedMs 代替它们。

联合 FULL 交付须分别审查单据与看板，并绑定完整原文的职责范围，详见[单据与看板联合交付](../workflows/joint-document-dashboard.md)。

## 页面与范围

一个正式看板页面包含若干 `views`，每个 view 是一个内容页签。view 顺序决定底部页签顺序；只有一个 view 时隐藏页签导航。顶部标题栏复用单据详情的 BIP 公共标题组件（44px 高、`#edf4fe` 底色），其后是工具栏及筛选；内容区独立滚动。页签栏贴齐看板自身内容区底边，不增加页签组件自身的下边距；BIP 工作台 `.wb-main` 外侧的 8px 底部留白必须保留。图表或卡片内部的维度切换不移到页面底部。

演示／调研看板使用标准 BIP 工作台（`frame=workbench`），导航与窄轨由宿主承载；代码用途由源绑定的 `usageIntent` 使用 `frame=none`，正式入口直接生成看板内容，页面级页签贴齐自身视口底部，不先生成工作台再隐藏导航。未知用途不得默认工作台。既有纯看板 standalone 维护继续核验原文、审阅及来源绑定，不用旧 frame 代替当前用途判断。联合需求可以从共享规格和初始事实快照生成单据、看板两份独立 HTML；两份文件的本地编辑不会自动互相同步。把两种页型混装到同一个交付 HTML、组合容器、移动看板、服务端接口和权限仍不在此范围，声明不支持的参数或动作会拒绝。

## 配置契约

### 图卡分析与操作

- `filters[].scope.blocks` 列出订阅该条件的卡片 key。省略 scope 的筛选为全局。两个区域可把各自的筛选 key 绑定到同一事实字段，查询按卡片的作用范围计算，各自重置。
- 对按首层维度聚合的分类图，`block.drill.levels` 按顺序声明原始事实维度和显示名，例如 `[{"key":"region","label":"区域"},{"key":"city","label":"城市"},{"key":"store","label":"门店"}]`。选择数据点后可选后续层级，路径按钮返回并重算当前范围，零值保留。分箱、币种和多单位等不确定口径须先审查。
- 分类图使用 `block.linkage={field:"region",targets:[{block:"amountCard",field:"region"}]}` 可将一条原始维度传给指定卡片。再次点同值或清除联动时还原。钻取与联动都占用点选区，应在该卡上选择一种。
- `block.maximizable:true` 为指定图卡增加放大与还原；整页 fullscreen 另行声明。卡头 `block.link`、图点 `block.pointAction`、笛卡尔图的 `chart.series[].legendAction`、扇区图的 `chart.legendAction` 和 `table.columns[].action` 各自归属其触发区域。目标视图使用 `{type:"view",target:"details"}`，可单独声明合法 filter 与行维度 field 或已提供的固定 value。配置校验拒绝未知字段、未知目标和未提供的选项。
- 有交互的图卡提供可聚焦的“数据与操作”，供键盘用户查看每条数据、数值和可执行动作。散点关联分析须明确横纵轴，气泡大小须再有独立的数值字段；分布统计须明确分箱与计数口径。
- 看板浏览器验收对实例声明的合计比率单独检查加权比、零分子、零分母、单条分子或分母缺失以及整组无事实。没有可验证的独立期望时保留 NOT_COVERED。远程重试、后台权限等另由实际业务接入验证。


必须显式提供以下六项；空列表也要写出：

| 配置 | 含义 |
| --- | --- |
| `sources` | `{数据集名:{字段名:"text\|number\|date"}}`，引用 plan.entities 中已声明的实体与字段；记录使用唯一字符串 id |
| `filters` | 有序筛选定义，支持 select、organization 和 dateRange |
| `queries` | 有序声明式查询，用于关联组件和数据 |
| `views` | `{key,title,blocks:[]}` 内容页签 |
| `definitions` | `{key,title,text}` 指标口径 |
| `thresholds` | `{key,label,default,min,max,unit?,nullable?}` 数值阈值；显式可空规则见下文 |

未声明 `nullable:true` 时沿用原契约：`default/min/max` 均为有限数值，且默认值在范围内。需求明确要求配置入口、但未提供阈值数值时，可由本次审查采用 `{"key":"amountLimit","label":"金额阈值","nullable":true,"default":null,"unit":"元"}`；仅填写原文确实声明的有限 `min/max`，不补造行业数值或范围。选择哪个指标、使用 above 还是 below 仍须依据原文审查，不能因为支持空值就自动清除待确认项或签署 FULL。

显式可空阈值目前只支持指标卡的 `block.threshold`。未配置且有指标值时显示中性的“未配置”，没有指标数据时显示“暂无数据”；有限的 0 是有效阈值。留空保存为 null，取消保持原值，恢复默认须保存后生效，重开保留已保存的 null 或有限数值。查询谓词、指标聚合谓词、bucket、普通图表和卡片变体的 target/xTarget/yTarget 均拒绝可空阈值，即便其初始默认值为数值也不能绕过；这些用途必须继续提供不可空的明确配置。

可选 `initialView` 指定默认页签；`comparison:{default:"period\|year\|off"}` 打开公共环比/同比/关闭切换。

### 筛选

- 日期：`{key,label,type:"dateRange",default:["YYYY-MM-DD","YYYY-MM-DD"],presets?:[{label,value:[开始,结束]}]}`。日期按日处理、边界包含，避免依赖构建机时区。
- 分类：`{key,label,type:"select",default:"",options:[{value,label}]}`。空字符串为全部。
- 组织：type 为 organization，options 可声明 parent。选中父组织时包含其后代；循环组织会拒绝。
- 每个 query 必须显式声明每个筛选的字段映射，或使用 false 表示不适用；不适用时必须提供可见的 query.note。不能静默忽略筛选。
- 重置只恢复默认筛选值、重算结果并同步已选条件，不显示成功 toast、状态条或其他“已恢复默认筛选”提示。

### 页面提示与数据来源

- 看板页面禁止出现演示/模拟数据说明横幅、说明卡片、备注、副标题、页脚或免责声明，包括“演示数据说明”“以下数据为离线模拟数据”“仅用于样式与交互验证”“不连接生产系统”等同义表述。
- 离线样例或模拟数据的来源信息保留在交付清单、验证记录或内部项目资料中，不渲染进看板页面。业务摘要、风险预警和查询限制说明仍按各自规则生成，不得借此插入数据来源声明。

### 查询

基础查询：

```json
{
  "key":"summary", "dataset":"orders",
  "filters":{"time":"date","region":"region"},
  "groupBy":[],
  "metrics":[
    {"key":"revenue","op":"sum","field":"amount"},
    {"key":"profit","op":"sum","field":"profit"}
  ],
  "calculate":[{"key":"margin","expression":{"op":"divide","args":["profit","revenue"]}}]
}
```

- `where:[{field,op,value}]` 支持 eq/in/gte/lte；所有条件按且组合。
- `metrics` 支持 sum/count/distinct/avg/min/max，可分别声明 where。count 可省略 field；其他聚合必须指定字段。
- 取明细使用 `select:[字段...]`，与 groupBy/metrics/cumulative 互斥。
- calculate 使用有序的 `{key,expression}`；表达式只支持数字、已存在结果字段以及 add/subtract/multiply/divide 二元表达式，不接受 JavaScript、函数或 eval。分母为零返回缺失值。
- `orderBy:[{field,direction:"asc\|desc"}]`、`limit` 控制排序及 Top N；空值在查询排序中置后。
- `cumulative:{field,key}` 按 orderBy 的结果顺序累计，再应用 limit。
- `lastDays` 将日期筛选收窄为截至结束日的最后 N 天，可表达 DAU、WAU 或结束日存量快照；不与 window 共用。
- `window:{start,end}` 表示预计算结果的精确观察窗口，必须提供可见 note。筛选窗口不匹配时返回空态，不按比例推算。
- where 的值可用 `{threshold:"配置键"}` 引用 gte/lte 阈值。`bucket:{key,field,minimum,threshold,labels:[低,中,高]}` 可对数字字段按下限和阈值分三层，再进行分组统计；阈值下限必须不小于 minimum。
- 每项比率从本次筛选下的分子与分母重算；不得直接平均已经算好的百分比，也不得对同一存量跨日期求和。
- 复杂口径缺少事实明细时，应补充有明确窗口、粒度和适用维度的预计算数据；不能复制源项目模拟系数冒充通用计算。

### 内容块

每个 block 必须有唯一 key、type、title、sourceQuote。sourceQuote 必须是需求中的连续原文。普通图表/表格/其他内容卡的 `span=1..4` 表示桌面四栏栅格中占用的列数，缺省 `span=2`；指标卡另走独立 24 栏栅格。

| type | 主要配置 |
| --- | --- |
| metric | query、field、unit/precision/scale；可选 comparison=period/year、trend=higher/lower/neutral、threshold:{key,direction:above/below}、ring:true（仅 unit="%"） |
| chart | query、chart:{type,x,series:[{field,label,kind?,axis?,unit?,precision?}],horizontal?,size?,labelField?,target?,xTarget?,yTarget?,xLabel?,yLabel?,y2Label?}；必填 height=260..800（卡片总高，px） |
| table | query、columns:[{key,label,unit?,precision?,scale?,secondaryField?,format?:rank/growth/status}]、pageSize（默认8）；可选 height=260..800（卡片总高，px） |
| heatmap | query、rowField、columnField、valueField、unit、precision |
| funnel | query、labelField、valueField；或 steps:[{label,query,field}] 聚合不同查询的指标，steps 模式固定 labelField=label、valueField=value |
| organization | query、labelField、valueField、action |
| ledger / notice | query、columns；用于账本、摘要和预警 |
| text | text；只呈现转义后的纯文本 |

图表 type 支持 line/area/bar/stacked/combo/pie/donut/scatter/pareto。双轴通过 series.axis=1 声明。散点图使用 x 和第一个 series.field 作为坐标，可用 size 设置气泡大小、labelField 标注实体名称；名称标签自动避让。设置 size 时，大小为 0 或无效的观测不绘制，避免无活动对象把坐标范围拉到原点。气泡直径按参考看板公式 `sqrt(size) / 2.2` 计算并限制在 8–32px，避免把样本量较大的点画成互相遮挡的大圆。散点图横纵轴名称居中放置，分别预留轴名、刻度和底部图例空间；不能把轴名留在坐标轴末端导致裁切。`scaleAxes:true` 可令散点两轴按有效数据域留白、不强制从零起；启用前须确认零点不承载业务语义，且象限阈值仍落在可视范围内。普通散点的 `target` 仍表示单条 X 轴目标线；象限图必须成对声明 `xTarget` 和 `yTarget`，两者均引用已登记阈值，并通过 `labelField` 标明每个点对应的业务实体。分界线使用浅灰虚线，不凭空猜测目标值。

除 `metric` 外的卡片均可用 block 的 `height=260..800` 指定卡片总高；`chart` 必须指定。其他卡片未指定时按内容自然撑高；指定后统一由实际卡头/可见说明占位，内容区填满剩余高度。`metric` 保持独立的紧凑高度规则。

chart 可用 `variants:[{key,label,query,chart}]` 替代块上的 query/chart，在卡片内切换维度。description 是可选说明；definition 引用已登记口径，未经需求授权不追加说明或免责声明。

`query.note` 仅在筛选不适用、预计算窗口或固定观察窗口等必须说明的场景自动显示；普通查询的可选备注默认不显示，确需展示时，在对应非指标 block 声明 `notePlacement:"card"`。**指标卡不在卡面展示 `query.note` 或说明文案，`notePlacement:"card"` 对指标卡无效且必须拒绝。**指标口径通过右上角口径按钮承载；必要的筛选限制或时间窗口信息应在口径说明或查询区清楚呈现，不能静默丢失。

指标比较的箭头只表示数值上涨或下降。显式 `trend:"higher"` 表示越高越好（涨绿、跌橙），`trend:"lower"` 表示越低越好（涨橙、跌绿），`trend:"neutral"` 为灰色；未声明 trend 的旧计划保留涨橙、跌绿。无变化显示中性且无方向箭头。缺少前期或百分比比较的基期为零时显示“—”，不能造 0%；`comparisonMode:"points"` 的合法零基期仍可计算百分点差。

### 动作与状态

pages[].actions / requiredActions 必须声明实际用到的 search、switch-tab、switch-card、drill、detail、definitions、thresholds、refresh、fullscreen、sort、paginate、local-action。未登记动作拒绝。

block.action 支持：

- `{type:"view",target:"viewKey",label?}`：卡片右上角穿透到看板内页签。
- `{type:"filter",filter:"org",field:"结果字段",label?}`：按行或图表数据下钻，记录返回栈。
- `{type:"detail",label?}`：打开对象明细弹窗。
- `{type:"local",label:"标记已处理"}`：确认后只记录本地会话状态，不能宣称调用工作流或服务成功。

筛选跨页签共享，卡片维度、表格排序分页、滚动位置分别保留；更改筛选重置分页。阈值取消不生效，恢复默认在保存后应用；持久保存失败保留输入并提示。存储不可用时浏览和筛选仍可在当前会话操作。刷新重新计算当前筛选结果；全屏使用浏览器能力并反馈拒绝原因。

## 看板组件与视觉硬规则

### 指标、图表与表格卡片

- 所有指标、图表和表格卡片共用一套卡面：8px 圆角、`1px solid rgba(255,255,255,.74)` 描边、从顶端半透明白色过渡到纯白的 56px 渐变，以及 `0 8px 22px -12px rgb(15 23 42 / .12)` 轻阴影。桌面鼠标悬停时上移 2px 并加深阴影；键盘焦点保持可见，触屏不依赖 hover，减少动态效果设置需关闭过渡。
- **看板卡片栅格：** 每个页签内容使用独立 `.db-grid`。桌面（视口宽度大于 900px）为 4 列等宽网格，行列间距均为 8px；普通内容卡按 DOM 顺序从左到右、从上到下排列，卡片宽度铺满其跨度，`span=1/2/3/4` 分别占 1/4、1/2、3/4、整行，缺省占 2 列。视口不超过 900px 时普通卡片改为一张卡占整行；不超过 600px 时切为单列，卡片顺序不变。每行按该行内容或显式卡片总高伸展，不能以固定像素宽度或固定视口截图尺寸定位。指标组作为完整一行嵌入主栅格，再按后续的独立 24 栏指标规则排布；不允许图表/表格插入指标组内部。
- `metric` 连续成组渲染到独立 24 栏栅格，不与图表/表格共用四栏主栅格。默认 `span=1` 占 6/24 栏；沿用 `span=1..4` 的宽度比例。组宽大于 1200px 时默认四列，宽度 900–1200px 且组内不少于 5 项时每项占 8/24 栏，末行剩 1 项占满、剩 2 项各占半行；宽度不超过 900px 时两列，窄于 560px 时单列。恰有 3 项的组在桌面宽度铺成三列。
- 指标卡不设统一固定总高或 132px 最小高度；卡片上下内边距固定 12px，左右内边距沿用当前值。标题行使用 20×20px 实色图标块、6px 图标/标题间距；标题 13px、700 字重。指标卡面只显示标题、主值、比较值以及明确配置的主值辅助字段；**不显示说明、副标题或 `query.note`，不得因备注参与卡片自然高度计算**。必要的计算口径通过右上角口径按钮承载，查询限制在查询区提示。标题、主值和比较行按内容顺序自上而下排列，不使用弹性上下留白做垂直居中；标题行下方留 8px，主值与比较行间隔 4px，无比较行时主值下方不留额外空槽。高度由实际内容和固定内边距自然撑开；72px 圆环须计入高度，含圆环的卡片总高至少 96px，其他内容较高时按实际内容增高。同一指标栅格行仍由最高卡片决定行高并保持等高。宽度和 24 栏响应式自适应规则保持不变。指标口径按钮使用 28×28px BIP 图标按钮（SVG 18×18px、字体图标 16px），固定在卡片右上角（上 8px、右 10px），脱离标题行排版，避免受标题行垂直对齐影响。指标值 24px、700 字重、1.3 行高，单位 15px、600 字重、左间距 2px。比较行使用 12px 灰色“环比/同比”标签和 13px 趋势值；三角表示数值方向，颜色按显式 trend 的好坏语义显示；未声明 trend 时保留原涨橙、跌绿。差值按百分比或配置的 `pp` 显示，不额外展示正号。微趋势线或圆环在卡面中部垂直居中，主内容区为其留出空间；指标标题或微趋势不可因图标、单位而重叠。
- `icon`、`tone`、`comparison`、`trend`、`threshold` 和 `support` 描述指标卡的语义与强调方式，不绑定业务指标名。阈值状态显示在标题行：健康状态带绿色圆点，关注状态带橙色圆点；未配置和暂无数据使用中性灰色圆点，不能显示为健康。`support` 作为主值旁的次级灰字显示。定义和穿透操作在卡片 hover/键盘聚焦时显现，触屏直接显示。
- 微趋势只在 `sparkline:{query,field,tone?}` 明确绑定查询数据时绘制；`tone` 可独立于指标图标指定折线色。只有 `ring:true` 且 `unit:"%"` 才绘制 72px 圆环，圆环轨迹使用 BIP 蓝 `#3293fb`。百分号本身不会自动触发圆环。微趋势和圆环都从业务数据计算，不能写入固定 SVG 数值或页面专属业务文案。
- 标准非指标内容卡（图表、表格、热力表、漏斗、组织、账本、预警、文本）共用 `6px 12px 8px` 卡面内边距和“卡头 → 可选查询说明 → 内容区”纵向结构。卡头按内容占高：仅标题时最小 32px；有副标题时增加实际的 `18px` 副标题行，不因没有副标题而预留空行；卡头后留 4px。标题与副标题不占用右侧操作区，标题空间不足时单行省略，不换行撑高卡头。摘要提示卡保留图标、标题、正文和穿透链接组成的横向提示样式，但其内容容器仍填满卡片可用主体区域。
- 图表/表格卡标题左侧标记为 `3×14px` 蓝色竖条，距卡头上沿 9px；标题文字从标记右侧 10px 处起，使用 `14px/32px`、600 字重、`#303946`。副标题紧跟标题下方，文字左缘与标题文字对齐，使用 `12px/18px`、`#87909e`，单行省略；没有副标题时不保留空占位。
- 卡头操作区固定在右上角，不压缩；非指标卡按钮相对卡头下移 2px，与标题文字基线对齐，标题区和操作区间距 12px，多个操作按钮间距 4px。定义/穿透按钮使用无边框 BIP `bip-icon bip-borderless`：按钮 `28×28px`，SVG `18×18px`、BIP 字体图标 `16px`；口径说明使用圆形 i SVG（`stroke-width:1.8`），定义图标默认色 `var(--yd-control-text)`（当前 `#505766`），穿透图标为 `#0033cc`。按钮默认透明底，直接悬停时保持无边框并显示 `var(--yd-control-hover)`（当前 `#f3f5f9`）浅灰底；定义图标 hover 色为 `var(--yd-control-text-hover)`（当前 `#373c47`），穿透图标保持 `#0033cc`。键盘 `focus-visible` 使用 2px 主色轮廓、2px 外偏移。操作图标桌面默认隐藏，卡片悬停或键盘焦点进入时以 140ms opacity 过渡显示，触屏始终显示；维度选择器始终可见。
- 内容区位于卡头和可见查询说明之后，宽度占满卡片内容宽度并允许缩小到 0，避免内容撑破卡片。指定 `height` 时，所有非指标卡都按总卡高布局，内容区填满扣除实际卡头、可见说明及卡片四周内边距后的剩余空间；图表卡必须指定 `height`，绘图区不设默认像素高度或最小高度。卡面内边距固定为上 6px、左右 12px、下 8px，小屏沿用相同规则。
- **ECharts 样式沿用企业 AI 治理与运营看板的 AI 主题：** 生成器本地内置参考项目 `AI_PALETTE`、`BoardPages.chrome` 与 `BP.bar/line` 的可复用样式，不在交付运行时引用参考项目文件。图表背景透明；色板顺序为 `#3293FB`、`#737CFD`、`#82DF2B`、`#32C4FA`、`#FCB530`、`#FB6832`、`#1CD46B`、`#B972FC`、`#77D83F`、`#FBA344`、`#F6BD4C`。卡片标题/副标题仅由卡头承载，ECharts 内部不重复放标题。笛卡尔绘图区不套用一组固定内边距：从每边 `8px` 安全边距起，按实际存在的轴名、图例、目标线文字及绘图区外侧的数据标签增加空间，并启用 `containLabel:true` 让坐标刻度标签完整留在画布内；坐标轴名称居中，侧向轴名与刻度标签的间距按最长刻度文字宽度、标签间距和轴名字号计算，横向轴名的默认间距为 `30px`。网格边距只补轴名文字、图例或系列标签尚未由 `containLabel` 收纳的空间，不能把刻度标签宽度重复算入固定留白；标签过密时启用避让/隐藏重叠，不能遮住图例或被卡头、卡片边界裁切。底部图例默认单行，文字 `12px`、色块 `12×12px`、项间距 `16px`，底部留 `8px`；图例项超出卡片内容宽度时启用单行横向滚动，不得压入绘图区。笛卡尔绘图区与图例之间统一至少留 `16px`；有横向轴名时，按轴名 `nameGap` 与实际字高完整预留标题槽后，再保留这段间距，不能让轴刻度、轴名与图例互相挤压；外置柱形数值标签按最宽格式化结果和标签距离计算右侧/上方空间。参考项目的 `24/24/18/42` 与横向排行 `8/48/28/56` 是特定页面的布局值，不是生成器通用固定值；只有实际轴名、刻度、目标线与标签占用需要时才保留相应空间，避免压缩绘图区。ECharts 常规文字统一读取图表文字令牌：坐标轴刻度与轴名、散点实体标签、柱/饼/环图数据标签及图例文字统一为 `12px / #667085`；看板 CSS 通过 `--db-chart-label-size`、`--db-chart-label-color` 提供该令牌，ECharts 主题读取同一令牌。漏斗阶段名称、右侧比例和图例复用相同字号与颜色，漏斗色块内部数值保留其阶段对比色。目标线本身保留 `#FB6832` 语义色，其文字标签仍使用统一的 `12px / #667085`；系列线、柱、点及图例色块继续使用系列调色板。轴刻度隐藏，轴线 `#E5E7EB`，数值轴网格线为 `#F1F5F9`。单系列柱状图显示避让重叠的数据标签；水平柱采用从主色 70% 透明度过渡到实色的渐变、`[0,3,3,0]` 圆角和 `18px` 最大宽度，纵向柱采用相反方向渐变、`[3,3,0,0]` 圆角、最大宽度 `40px`。折线平滑、空心圆点 `4px`、线宽 `1px`；面积填充透明度 `0.3`。类别项超过实际绘图区可读容量时启用可见的 ECharts `dataZoom` 滑块，容量按卡片当前可用宽/高和类别标签宽度估算；横向条形图绑定纵向类目轴并把滑块放在右侧，其余分类图绑定横向类目轴并把滑块放在底部，滑块轨道尺寸计入同一绘图区预算。日期类目优先使用坐标标签避让，不加类目滑块；散点连续数值轴不使用类目缩放。目标线用 `#FB6832` 虚线与同色 `11px` 标签，标签位置及画布留白按横/纵向目标线实际方向计算。散点图与折线、柱形、组合图共用同一 `cartesianGrid` 自适应边距规则，轴名居中；实体标签不增加左右网格边距，默认放在点上方，点接近绘图区左、右、上边界时分别移到右、左、下侧，随后由 `labelLayout` 垂直避让并隐藏仍冲突的标签。只有确实存在上方标签时才保留顶部标签槽，避免对称预留标签宽度压缩绘图区；气泡尺寸和标签不得溢出卡片或遮挡图例。饼/环图不套笛卡尔网格，使用外置标签、碰撞避让、白色 `2px` 分隔线和参考项目的半径/居中规则。笛卡尔图 tooltip 按轴触发，散点与饼/环图按数据项触发；统一使用富文本格式并设 `confine:true`，展示类别/实体名、系列、精度和单位，不得被卡片边界裁切。
- 所有图表共用 `100%` 填充卡头、说明和卡面内边距扣除后的内容区；统一布局预算为内容区减去实际轴刻度/轴名、图例、目标线文字、数据标签及必要的数据缩放控件，绘图区填满剩余区域。由 `ResizeObserver` 监听实际宽高并调用 `chart.resize()`；忽略零尺寸并合并同一帧内的重复尺寸回调。页签激活后按可见尺寸调整，卡片或视图销毁/重绘时断开观察器并释放图表。折线、柱形、组合图、帕累托和散点统一使用同一个笛卡尔网格边距计算器；饼/环图不套笛卡尔网格，但共用容器和尺寸观察规则，半径与外置标签在可用画布内自适应。空数据占位、图表资源不可用和渲染失败分别在同一内容区给出明确且可访问的状态，不留空白画布；图表容器带有可读的 `role=img`/`aria-label`，ECharts 启用无障碍描述。禁止固定图表像素宽度、依赖视口截图尺寸或把图表内容溢出到卡面之外。
- 表格卡沿用共用卡面和卡头，不额外覆盖底部内边距。紧凑多列表宽度填满卡片内容区，最小宽度 `660px`；空间不足时仅表格内部滚动，滚动视口左右不加额外内边距，底部留 `10px`。表头为 `#f7f8fa` 浅灰底、约 `38px` 高，`12px/500`、`#8a9099`，左对齐，单元格内边距 `10px 8px`；不加额外表头底线。紧凑表格的表头和数据单元格不换行。正文默认 `12px`、`#1f2329`，内边距 `7px 8px`，用 `1px #f2f3f5` 细线分隔，末行取消底线；行高由单元格内容自然撑开，不给所有行强设统一高度：单行值保持紧凑，主副两行字段按 `13px/20px` 主字段加粗、`11px/16px` 辅助字段 `#9aa0a8` 紧贴排列。与参考产物相同，默认不加整行 hover 底色，操作项自身仍有状态。排名列居中，前两名为 `#e6a23c`、其余为 `#6b7280`，均为纯文字，不加徽章底。`format=status` 状态列使用 6px 状态点、点与文字间距 6px；明确成功/通过/正常/健康状态及百分比成功率使用 `#1cd46b`，关注/预警使用 `#fba344`，失败/异常/风险使用 `#fb6832`，空值或无法识别的状态使用中性灰。操作列使用 `#0033cc` 纯文字按钮，无背景、边框、固定按钮高度或额外左右内边距；悬停时保持文字蓝色。增长类字段使用 `12px` 方向箭头图形，箭头红色，数值沿用正文色。
- 表格分页固定在内容区底部，高至少 36px，顶部留白 6px；总数为 `12px #8a9099`。分页控件高度 20px、最小宽度 20px、控件间距 4px、圆角 3px；普通页白底细边框，当前页使用 BIP 主色白字，hover 使用 `#edf1f7`，禁用态透明浅灰。图表、热力表和其他非标准内容继续共用卡片剩余空间布局；表格超长内容只在卡内滚动，不能裁切到卡面之外。

### 工作台、标题与整体背景

- **外壳规则：** 根据已绑定用途选择：演示／调研 `frame=workbench`，代码用途 `frame=none`＋`split-files`。缺少用途声明先判断，不以裸模板命令绕过审查。既有 standalone 的维护仍保留其原有来源与审阅核验。
- 标题使用 `sourceAnalyticsPageHeader/sourcePageHeader` 公共组件，高度 44px、背景 `#edf4fe`，不另加外框。标题右侧的导出和全屏按钮使用从参考看板核对并保存在 `packs/bip-web/runtime/bip-tailwind/src/dashboard-toolbar-icons.mjs` 的原 SVG；不得换成近似图标或依赖参考项目运行时文件。按钮尺寸为 28px，图标为 18px，组内间距为 8px。
- 标题区下沿到看板内容区底部使用连续的浅蓝灰纯色 `#d8e5f5`。底色保留蓝色层次，并为白色卡片顶端的半透明渐变提供足够对比；不沿用与 BIP 外层渐变混在一起的蓝紫渐变。查询折叠分割区下方、透明的页签内容区都显示该底色；嵌入工作台时，看板根节点必须覆盖宿主对 `main` 的透明背景规则，不得透出工作台渐变，也不得修改宿主工作台背景。
- 查询组件和页签组件叠放在页面背景上，并保留各自的组件表面：查询项使用 Tinper/BIP 公共组件表面；页签栏复用顶部标题区的浅蓝色 `#edf4fe`，比内容底色 `#d8e5f5` 更亮，保持视觉统一并与内容区区分；当前选中页签保持白底。

### 查询区

- 查询外壳复用 `sourceQueryArea`；实际筛选控件必须使用本地固定版本的 TinperSearchForm 和 TinperNextPro SearchForm 示例中的 `SearchForm.Item`，分类/组织使用 `inputType: 'select'`，日期使用 `inputType: 'rangepicker'`。不得用 `DeliverySelectMarkup`、`sourceDateRange`、原生 input/select 或自绘控件代替。
- 查询布局必须设置 `formLayout: 'auto'`，不为筛选项写死 `span` / `colSpan`；第一项仍是普通 SearchForm 条件，不因日期快捷周期而增加独立色块、查询方案槽或外置筛选项。快捷周期使用 RangePicker 原生 `presets`。
- 查询、重置、已选条件、折叠和展开均由 SearchForm 原生结构提供；已选条件在折叠控件上方，折叠按钮在分割线上左右居中。查询区横向铺满，不增加标题下色带或额外外框底线。

### 内容页签、间距与滚动

- 多视图必须使用实际 `TinperNext.Tabs`、`type: 'fade'`、`tabPosition: 'bottom'` 和 `TinperNext.Tabs.TabPane`；禁止用 `tabs()`、`yd-tab` 或自绘导航替代。视图区填满剩余高度，单视图隐藏页签导航。
- 页签栏与顶部标题区使用相同背景色 `#edf4fe`；内容区保持蓝色纯色 `#d8e5f5`，两者形成轻微色差，选中页签白底。内容面板透明以显示页面底色。标题区和页签区都不得增加外框描边。
- `--db-gap` 固定为 8px。视图内容区上、下内边距各为 8px，左、右内边距为 0；卡片/内容块彼此之间的间距保持 8px。不得因左右边距归零而改动垂直内边距或卡片间距。
- 页签栏自身不添加额外下边距，但 BIP 工作台内容容器 `.wb-main` 的底部 8px 留白不得取消。两者分别属于看板内部页签布局和外层工作台间距。
- 看板滚动区域隐藏滚动条轨道但保留滚动操作；折叠分割线下方保持透明，显示统一页面背景。

## 样式与资源维护

正式可配置看板的样式集中在 `packs/bip-web/runtime/bip-tailwind/src/css/configurable-dashboard.css` 的 db 命名空间。页面背景、页签栏背景和内容间距分别由 `--db-page-background`、`--db-tabs-background`、`--db-gap` 集中管理；BIP 标题和工作台外侧留白继续沿用共享组件/工作台规则。后续细调优先修改这些组件级规则，不在业务数据或页面实例中重复写样式值。文档页与看板共用标题/外壳实现；弹窗使用 UI.dialog，表格使用 yd-table。

源码、模板或渲染器变更后，使用已有的 Tailwind CSS 3.4.17 构建说明真实刷新缓存，不手工伪造指纹。ECharts 与 Tinper 查询运行时只加入看板包，许可证随包分发；不携带参考项目的私有业务组件或 CDN 依赖。

## 验证

使用本机已安装的验收浏览器可运行 `node scripts/verify-dashboard-browser.mjs "<交付目录或单 HTML>" "<新的验收目录>"`。该命令只打开本地文件。

在独立浏览器环境中直接打开导出的 HTML，核对默认视图、筛选与重置后的统计结果、页签切换和配置过的明细等操作。验收时阻断网络并检查实际请求、图表绘制和控制台，不依赖本地 HTTP 地址。

完成离线验证后，在实际使用者的宿主中单独呈现并聚焦本次看板，MD、计划和计时文件另列。确认业务标题、指标数值及图表真实绘制，进入实际看板业务页后执行首个关键动作，例如筛选并核对统计变化；只有工作台外壳、HTTP 成功或工具返回 `previewed` 不能算通过。

内嵌展示不兼容时，主动按[产物展示闭环](../workflows/static-html.md#宿主预览与交付入口)用官方 `scripts/serve-delivery.mjs` 打开与单 HTML 导出绑定的真实原生目录，分离文件则打开最终代码目录；核对真实 URL 与清单身份，保持本次服务在预览期间运行，复验业务画面和操作。此步骤不启动模板实验室，不替代上述断网离线验收，也不能仅把本地 URL 交给其他机器上的客户。仍须提供经搬移实测的单 HTML 或完整代码目录。

宿主实际可见／操作、离线验收、资源和视觉检查分别记录；无法证实的宿主状态保留未确认，不承诺所有浏览器兼容，也不因预览通过升级 PARTIAL 或 MDF NEEDS_REVIEW。功能通过不自动等于原项目逐像素一致。

## 总览组件扩展（2026-11-17）

- metric 支持 icon/tone、sparkline:{query,field,tone?}、support:{query,field,label,unit,precision}；comparisonMode=points 对百分率使用 pp 差值。微趋势必须绑定真实查询结果，折线 tone 与指标 icon tone 可独立设置。
- summary 使用 text 的 `{键}` 和 bindings:{键:{query,field,unit,precision,scale}} 引用计算结果，不在渲染器嵌入业务数字。
- chart.series 支持 scale（显示缩放），chart.scaleAxes=true 可按值域留白；累计 AU 通过查询 cumulative 计算。
- table 可配置 ranked=true 显示当前排序序号；列支持 secondaryField 展示对象类型/来源，format=rank/status/growth 分别展示纯文字排名、状态点和增长箭头。
- block.link 为独立的 view 穿透入口，行 action 仍可打开明细。
- notePlacement=definition 需要绑定独立业务口径；不可静默隐藏筛选限制和预计算窗口。

验收需分别验证框架、公共组件调用、逐块参考结构和实际视觉，不能把功能 PASS 作为参考效果验收。

- 多个已核定去重窗口使用 query.windows:[{start,end}]，须提供映射日期字段和独立说明；每次仅接受完全匹配的窗口，再按该窗口过滤记录。其他窗口为空，禁止按比例估算。
