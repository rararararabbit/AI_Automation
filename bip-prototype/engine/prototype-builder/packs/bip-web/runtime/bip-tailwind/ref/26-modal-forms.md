# Web 弹窗：标准布局、组件与线性默认

适用：列表页的新增、编辑、发布设置等业务表单弹窗。生成时复用当前 PC runtime 的标准组件，不自行拼装另一套输入框、下拉框、日期或参照组件。

## 正式生成与运行时入口

正式业务生成按[业务弹窗计划](../../../../../workflows/business-dialogs.md)声明 `page.businessDialogs`，复用同实体字段并绑定实际列表新增／编辑及本地提交。规划、原生构建、浏览器与离线导出验收使用同一声明；不得在生成后的 HTML 中另加脚本或手写表单冒充正式链路。布局是规划器依据规范作出的技术选择，不增加用户确认门禁，也不得将该技术选择伪造为用户原话。

以下低层入口供标准 runtime 与组件维护使用。在正常构建产物已加载标准组件的页面中调用 `DeliveryUI.dialog({title, fields, values, onConfirm})`。`fields` 使用与文档表单相同的字段定义，`values` 是弹窗自己的初始值。确认回调第二个参数为经过标准校验的值；回调返回 `false` 会保留弹窗。取消、关闭和校验失败都不提交，不改动列表当前记录。

```js
DeliveryUI.dialog({
  title: '新增设置',
  layout: {preset: 'mdf-600', columns: 1},
  fields: [
    {key: 'code', label: '编码', type: 'text', required: true},
    {key: 'name', label: '名称', type: 'text', required: true},
    {key: 'category', label: '类型', type: 'select',
      options: [{value: 'service', label: '服务'}, {value: 'application', label: '应用'}]},
    {key: 'date', label: '生效日期', type: 'date'},
    {key: 'department', label: '部门', type: 'text', control: 'reference',
      reference: {kind: 'tree'},
      options: [{value: 'department-demo', label: '示例部门'}]}
  ],
  values: {code: '', name: '', category: 'service', date: '', department: ''},
  onConfirm(body, values) {
    // 在这里执行已明确的保存/发布动作；失败时 return false。
    saveSettings(values);
  }
});
```

示例候选仅用于演示写法；实际字段、候选、默认值和操作语义必须来自本次需求及已确认数据。不得把示例业务内容加入无关页面。

## 组件与作用域

- 文本、数字、金额、textarea 使用数据表单同一 `basicFieldMarkup`；Select 复用 `selectMarkup`。
- 期间使用 `control: 'period'` 与已声明期间候选；日期/时间/区间使用现有 `documentTemporal`；参照使用现有 `documentReference`，组织/部门依语义配置树参照，不换成普通文本输入。
- 弹窗默认 `linear`，独立于背后页面的编辑状态和外观。表单数据留在弹窗作用域，打开、取消和嵌套参照选择不能意外修改背后列表记录。
- 参照弹层的搜索框保持原标准框式；子表编辑单元格仍保持既定框式。不要用全局 input CSS 抹平这些例外。
- `content` 保留纯文本与非表单说明；普通调用直接传入含 input、select、textarea 或可编辑角色的 DOM 会报 `DIALOG_CONTENT_INVALID`。仅现有方案名称、旧列筛选／定位的严格已知形状会先转换成标准 `fields`，再将确认值交回原回调，不会直接挂载旧输入框；新业务不使用该兼容路径。新业务表单必须使用 `fields`，不得借手写 HTML 绕过标准 renderer。`fields` 与 `content` 不能同时提供。已有参照、看板内容与草稿使用具名的内部 `componentDialog` 兼容入口并核对组件根节点，该入口不开放给业务计划；参照搜索和草稿的原功能与专属布局保留。查询方案名称及旧列筛选／定位已复用 `fields`。
- 二次确认继续使用 `DeliveryUI.confirm`。需要填写字段的业务弹窗使用 `DeliveryUI.dialog`，不把有输入的发布设置塞入二次确认组件。

## 支持的字段与选择值

未知弹窗参数、字段参数与布局参数明确拒绝；不接受 `html`、`style` 或自造布局键，也不把未知属性静默忽略。缺少布局的既有低层调用仍兼容单列；正式业务计划必须给出受支持的显式布局。

`fields` 明确支持 `text`、`textarea`、`number`、`money`、`date`、`select`、`checkbox`、`checkbox-group`、`radio`。未写 `type` 时按标准文本字段处理。增强控件仅支持 `control: 'period' | 'reference' | 'temporal'`；未知类型或控件返回 `DIALOG_FIELDS_INVALID`，不会悄悄降为文本。

`select`、`checkbox-group`、`radio` 以及候选型 `period/reference` 必须声明非空、值唯一的 `options`；单值 `checkbox` 不接受 `options`，保存布尔值。缺候选时先澄清数据来源，不编造选项，也不换成普通文本框。`reference` 支持 `list/tree/table`，`temporal` 沿用标准日期时间配置。

- `checkbox`：单个布尔值，未传值默认为 `false`。
- `checkbox-group`：选项值数组，未传值默认为 `[]`；`required: true` 至少选择一项。
- `radio`：同组排他的选项值字符串，未传值默认为 `''`；`required: true` 必须选择一项。

```js
DeliveryUI.dialog({
  title: '发布设置',
  layout: {preset: 'mdf-400', columns: 1},
  fields: [
    {key: 'enabled', label: '允许再次发布', type: 'checkbox'},
    {key: 'targets', label: '发布终端', type: 'checkbox-group', required: true,
      options: [{value: 'web', label: 'PC端'}, {value: 'mobile', label: '移动端'}]},
    {key: 'mode', label: '发布范围', type: 'radio', required: true,
      options: [{value: 'service', label: '仅发布为服务'}, {value: 'application', label: '发布为应用'}]}
  ],
  values: {enabled: false, targets: [], mode: ''},
  onConfirm(body, values) { publishSettings(values); }
});
```

选项文字与业务动作仍以实际需求为准。复选/单选由 `src/components.mjs` 的既有 `checkbox()` renderer 生成隐藏组件模板，运行时克隆使用同一原生 input 和 `accent-primary` 标准样式；不另画选择框或更换视觉样式。上述类型是弹窗运行时字段支持集，不代表需求计划 DSL 新增了任意页型或业务动作。

## 内部布局与构建规格

来源：[YonDesign Web《模态框 Modal》设计指导](https://yondesign.yonyoucloud.com/website/#/detail/component/wui-modal/design)，线上文档版本 22；2026-11-25 已在 Safari 直接阅读正文与构成、固定规格示意图。

规范将弹窗分为标题、内容、整体操作区及可选扩展区。标题须明确；内容保持一致的对齐规则；默认主操作在最右。关闭与取消不提交草稿，遮罩不能触发背后页面。当前结构化表单入口生成标题／关闭、标准字段内容、取消／保存三块；附加扩展区、最大化、拖动与可伸缩尺寸不在本轮业务表单 DSL 支持范围，不能传未实现参数后宣称已完成。

正式声明的 `layout` 必填，且只接受 `preset` 与 `columns`。固定规格直接来自上述组件规范：

| preset | 固定宽 × 高 | 适用建议与实际支持 |
|---|---|---|
| `mdf-400` | 400 × 252px | 最多 3 个字段项，单列。 |
| `mdf-600` | 600 × 480px | 约 10 项的适量内容，单列。 |
| `mdf-800` | 800 × 560px | 较多内容，建议用于 10 项以上；支持一列或两列。 |
| `mdf-1100` | 1100 × 640px | 更多内容，建议用于 20 项以上；支持一列或两列。 |

400 的三项上限及两列仅限 800／1100 是本入口的校验；其他项数是选型建议，不编造硬上限。官方树参照 480 × 560、其他参照自适应 80%、整页自适应 95% 由相应标准复合组件契约处理，不混成通用表单 preset。官方允许定制尺寸，但本轮业务表单 DSL 明确不支持自定义宽高或任意 CSS；复杂表格、地图与编辑器也不能通过未知字段静默降级。

实现保留固定框体和头尾，内容区独立滚动。各列的标签与控件起线一致，长标签可换行；错误说明显示在对应字段下方，不挤动底部按钮。正常短标签的 400 三项场景不应出现多余滚动。2026-11-26 本轮用户明确了当前工程的统一尺寸：标题区高 40px、关闭图标 16×16px、底部操作区高 48px；普通文字按钮最小宽 60px、左右内边距各 12px，长文案按内容增长。图标按钮和列表行文字操作保留各自标准 variant，不套普通文字按钮最小宽。内容垂直 12px／字段间距 8px及既有 100px 标签列继续使用标准密度。二次确认的图标占独立列，标题和正文放在可伸缩的同一文字列；正文不再重复叠加左右缩进，保留原文换行并可自然折行。窄视口在现有左右 16px、上下 24px 安全范围内收缩；宽度不足完整 800px 框体时，两列折为一列。日期、Select 与参照仍使用原标准浮层，不能被内容滚动区裁切。

## 新增场景指导与固定规格的区别

来源：[YonDesign Web《数据新增与录入》](https://yondesign.yonyoucloud.com/homepage/#/designlang?tab=design&menu=a881a9d8-6bd0-4922-82b5-4757de425be1)，2026-11-25 从当前 Safari 页面实际阅读。

下列是数据新增场景的选型建议，与上方 MDF 固定规格的命名不同，不能把两篇文档的“小／中”直接互换；正式计划仍使用具名 `preset`。

- 小弹窗用于 1–3 个操作、无需复杂展现的场景；推荐宽 500–600px，字段单列流式。原文说的是操作数，不得机械等同为字段数。
- 中弹窗适合简单字段录入；推荐宽 600–1000px、最小高 450px。10 个字段以内使用一列；超过 10 个字段可在宽度足够时配置两列。
- 大文本、地图、复杂编辑器和子表等复杂内容使用页面。普通短备注不因 `textarea` 类型就被当成大文本；先按实际内容与交互判断。
- 默认按钮为取消、保存；按钮整体右对齐，次操作在左、主操作在右。保存成功关闭弹窗、回到原列表，并沿列表已有排序刷新记录；保存失败保留输入。

## 明确要求框式时

只有当前需求明确要求该弹窗采用框式时，才传入 `appearance: {mode: 'boxed', sourceQuote: '需求中的连续原文'}`，并同时提供包含该原文的 `appearanceSource`。未传外观始终线性；无证据、过期或不匹配的证据拒绝创建框式弹窗。

```js
// 仅示例：两个值都必须取自实际需求，不得由生成器补造。
DeliveryUI.dialog({title, fields, values, onConfirm,
  appearance: {mode: 'boxed', sourceQuote: explicitQuote},
  appearanceSource: actualRequirementText
});
```

真实模板入口：`TreeListRecipePilot` 的列表“新增”按钮通过 `tree-list-drawer` 动作打开“新增规则对象”，已使用该标准字段入口。`ApiSupportPublish` 的“新增”目前是示例动作提示，不是这个业务表单弹窗入口。验证时必须从 `TreeListRecipePilot` 实际列表按钮打开弹窗，检查默认态、聚焦态、必填校验、选择/日期/参照交互、取消与确认，不能仅凭源码或静态截图判定通过。
