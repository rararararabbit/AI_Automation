# 标准业务弹窗生成

当原始需求明确要求列表新增或行编辑在弹窗完成时，在该列表页声明 `businessDialogs`。弹窗是页面的受控动作，不增加自定义 page kind，也不在生成产物中追加 HTML 或脚本。

## 公开链路

先执行现有用途与外壳门禁。未知用途、外壳或动作意图仍需澄清；弹窗配置不替代这些门禁。

```sh
node scripts/requirement-plan.mjs prepare --requirement requirements.md --terminal pc --memory project --usage-intent usage-intent.json --catalog-output catalog.json --recommend-output recommendation.json
node scripts/requirement-plan.mjs review-guide --plan plan.json --output review-guide.json
node scripts/produce.mjs --plan plan.json --project project --out delivery --business-flow-diagram skip --brief
node scripts/verify.mjs pc delivery --browser --browser-profile full --browser-gate --browser-out browser-evidence --coverage-audit "<本次 produce 的 evidenceFile 所在 run 目录>" --report verification.json
node scripts/export-static.mjs --delivery delivery --out prototype.html
node scripts/verify-static.mjs --html prototype.html --delivery delivery --plan plan.json --out offline-evidence
```

将验收命令中的占位路径替换为本次 `produce --brief` 返回的 `evidenceFile` 所在 run 目录；核对该回执的 `output` 正好指向本次交付，不能在多个失败或历史 run 中猜测 latest。失败 run 与旧报告保留，每次重新生成或验收使用新的输出路径。`--coverage-audit` 使用现有公开入口绑定原回执；`--report` 独立写在交付及浏览器证据目录之外，不能代替 `--browser-gate`。

`prepare`读取真实输入、用途、目录与项目记忆。当前简单列表弹窗不会自动草拟完整计划；agent须依据当前原文作者 plan 并完成实际评审。review-guide只列当前控制键和机械问题，不批准业务语义。仅当公开生成、覆盖、浏览器和离线门禁均通过，才能把对应测试范围报告为通过；`--partial-preview`只用于明确标记的调试范围。

## 正式计划声明

以下结构是契约示例；引文必须换成当前需求中的逐字文本。字段定义与候选均来自同一实体，不在弹窗中复制第二套字段。

```json
{
  "key": "MaterialList",
  "kind": "list",
  "entity": "materials",
  "actions": ["create", "edit"],
  "businessDialogs": [{
    "key": "createMaterial",
    "title": "新增物料",
    "sourceQuote": "顶部新增打开新增物料弹窗",
    "trigger": {"scope": "toolbar", "action": "create"},
    "fieldKeys": ["code", "name"],
    "layout": {"preset": "mdf-400", "columns": 1},
    "submit": {"action": "create", "sourceQuote": "保存后新增记录"}
  }, {
    "key": "editMaterial",
    "title": "编辑物料",
    "sourceQuote": "列表行编辑打开编辑物料弹窗",
    "trigger": {"scope": "row", "action": "edit"},
    "fieldKeys": ["code", "name"],
    "layout": {"preset": "mdf-400", "columns": 1},
    "submit": {"action": "update", "sourceQuote": "保存后修改当前记录"}
  }]
}
```

同页每种触发最多一个弹窗。触发动作须出现在页面 actions 中。新增只能配 create，行编辑只能配 update；不能声明任意回调、外部提交或 JS。编译会拒绝未知键、未知实体字段、重复字段、伪造引文、缺失布局与不支持的类型。

新增必须展示同实体的可写文本标识。运行时保留独立内部记录 id；`id`、`details`和原型属性不作为弹窗字段。遗漏的必填字段必须有已声明默认值；必填只读/禁用字段也须有默认值。新增取实体默认值，编辑取目标记录，不复用父页面草稿。创建专属必填规则投影为新增弹窗的有效 required，不泄漏到编辑弹窗。

## 组件、布局与边界

正式 PC 实体字段类型为 text、textarea、number、money、date、select、checkbox；已有 period、reference、temporal 语义及候选仍按标准字段规则校验。单值 checkbox 从实体字段投影到表头和新增/编辑弹窗，复用标准勾选组件；存储 true/false，默认未声明时控件先显示未勾选，显式 default:false 必须保留。它不接受 options，不需要编造“是/否”枚举；原文明确勾选时不能降成 select。required 只要求有效布尔值，false 是合法值，不表示必须选中。列表以只读“是/否”显示，不增加行内勾选操作。静态 readonly/disabled 保留当前值；这不实现“勾选后不可取消”等动态字段锁规则。checkbox-group、radio 和明细可编辑 checkbox 尚未接通正式 PC 实体计划。主子表、复杂表格、树专用选择器不能用普通表单字段伪造；需要相应正式页型或已实现复合组件。

默认头部高 40px、关闭图标 16×16px、底部操作区高 48px；普通文字按钮 min-width 60px、水平 padding 各 12px，长文案按内容增长。标题、正文保持一致的起线；确认弹窗的图标与可伸缩文字列分开，不能给正文重复增加右缩进。验收按真实尺寸和点击结果判断。

默认线性。仅真实原文明确要求框式时，可声明 `appearance: {"mode":"boxed","sourceQuote":"原文中的明确要求"}`。编译与封存都核对当前原文，清洗文本和评审自撰结论不能替代引文。

layout必填，是规划器依据规范作出的技术选择，不增设用户确认门禁，也不编造布局引文。MDF WEB固定尺寸预设：

| preset | 标准宽×高 | 列数边界 |
| --- | --- | --- |
| mdf-400 | 400×252 | 单列，最多3个录入项 |
| mdf-600 | 600×480 | 单列 |
| mdf-800 | 800×560 | 单列或双列 |
| mdf-1100 | 1100×640 | 单列或双列 |

约10项、超过10项、超过20项是选型建议，不额外编造硬性数量上限。480×560属于树参照专用组件。普通弹窗不接受任意宽高、CSS、动态 HTML 或旧 small/medium 名称。固定框保留头尾，内容独立滚动；窄视口由组件约束，不静默切换到任意自定义结构。尺寸与内部布局依据见 [WEB Modal 设计指导](https://yondesign.yonyoucloud.com/website/#/detail/component/wui-modal/design)，组件实现与来源见 [弹窗约束](../packs/bip-web/runtime/bip-tailwind/ref/26-modal-forms.md)。

## 原文归属与完成度

先逐项判断当前正式配置实际实现了什么，再填写引文与完成度。`semanticReview.findings` 的 `sourceQuote`、`resolution` 和 `deliveredBy` 记录评审判断；即使 finding 为 resolved、控制键存在，也不会自动变成生产合同中的具名引文，更不能替代真实操作验收。`review-guide` 用于查看实际控制键和机械问题，不批准业务语义。

弹窗定义的 `sourceQuote` 应逐字引用该弹窗的真实需求，`submit.sourceQuote` 引用对应提交要求；字段仍使用同实体字段的 `sourceQuote`。可引用原文中连续、且确实由该弹窗承担的相关子句，不得拼接非连续原句、挂靠无关动作，或把整份需求塞入页面引文以消除未归属提示。原文在多处提出要求时，逐条核对现有契约能表达的归属；无法准确表达的部分保留限制，不虚构配置键。

当前 PC 标准列表的正式 `businessDialogs` 链路已承担下列行为，不能仅因页面 `actions` 没有额外列出 cancel、close 或 save，就把它们认定为未实现：取消、右上关闭以及在弹窗层生效的 Escape 丢弃未提交草稿；打开控件浮层时 Escape 先按该控件规则收起浮层；表单使用独立状态，不修改父页面的 `editing/current/original/dirty`；本地校验或持久化失败时保留弹窗和输入；成功保存后关闭并刷新列表；排队提交在获得写锁后仍检查弹窗是否有效。这些是该正式组件与业务绑定的既有行为，不代表任意自定义弹窗或后端提交已获支持。逐项将原文归到真正承担它的弹窗，并用对应路径验证；不能为满足 `attested` 的证据唯一性，改挂无关 create/edit 动作。

固定布局由同一弹窗的 `layout.preset` 与 `columns` 承担。原文明确指定尺寸时，应核对该 preset 与要求一致，并引用相关原句；原文没有指定时，按规范选型，不补造用户的布局要求。实际宽高、内容滚动、头尾可见、窄视口约束及默认线性须由真实页面量测确认，存在一个新增按钮不是布局证据。

样本数据要区分“原文声明了数据”与“当前产物确实交付了这些数据”。逐条核对同实体 `records` 的全部字段、顺序含义和类型，并核对实际交付中的值；只有页面或字段名称存在不能证明样本正确。确已交付且逐值核对的样本，可记录其真实页面、字段与数据归属；仍只有声明、未核对或存在缺口时，保留 `attested` 或对应未实现说明。页面 `sourceQuote/sourceQuotes` 仅记录页面来源，报告中的 `pageOnly` 仍须保留，不能改称具名数据正确性证明，也不能发明 `data:` 控制键。

`FULL` 的覆盖声明必须满足 `STRICT`，且 `unimplemented`、`approximated`、`attested`、`contextDeclarations` 均为空；其他公开门禁仍然有效。`contextDeclarations` 是待人工核对的背景声明，非空时也必须保持 `PARTIAL`。这些是构建前声明条件，不是清空数组的操作目标。不得删除需求、隐藏未知项或只改完成度字段来取得 `FULL`。原 `PARTIAL` 计划、失败日志和回执保持原样；之后取得的浏览器与离线结果单独报告，不自动升级旧回执，也不必只为 `FULL` 标签重建。真正需要新的计划修订时，重新评审并生成新的产物，仍按实际缺口声明完成度。未实现或不确定的部分不能靠补引文变成已实现。

## 真实动作与验证归属

模型编译为标准 fields 后，仅视图字段传入 `UI.openBusinessDialog`。业务提交绑定现有记录校验、写入与刷新流程。编辑再次读取最新记录并拒绝陈旧快照；写入失败保留输入。异步保存返回 false 保持弹窗，只有成功持久化才关闭。取消或关闭使草稿失效，排队中的提交获得写锁后仍须核对弹窗活跃状态。

评审控制键为 `dialog:<pageKey>.<dialogKey>`，字段归同页 `field:` 控制键。浏览器逐弹窗核对身份、字段、preset、外观、真实必填空值阻止、取消不写入、保存、其他记录及父状态隔离和重载持久化。缺失任何声明弹窗的实际序列，会产生 BUSINESS_DIALOG_NOT_VERIFIED，不能由其他弹窗的成功替代。

离线 verify-static 当前增加单个工作台标准列表的声明弹窗检查：从正式导出 HTML 找到真实业务 frame，复用同一真实操作序列，并阻断联网。多个业务入口或混合文档页仍明确报告不支持，不冒充离线全覆盖。
