# Empty

- 适用场景：BIP 离线模板的 Empty 语义区域。
- 来源映射：`.wui-empty` → `assets/workbench/shared/noData.png` + `bip-table-empty`。
- 实现：`src/js/components/source-list.js`、`src/js/components/datatable.js` 与 `src/css/app.css`。
- DOM / 动作边界：表格无数据及搜索无结果时显示空状态，不提供虚假操作；状态使用 `role="status"`。
- 布局：插图和说明文字在表格内容区水平、垂直居中；无数据时隐藏小计、合计和分页区域。
- 令牌：文本颜色继承 tokens.json；插图取自 Tinper Next UI 默认空状态，不在页面内重绘。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
- 通用空组件默认文案：整块无数据列表、卡片等使用“暂无数据”，依据官网空状态规范；领域可按明确业务场景配置覆盖。专用无明细、草稿、无候选和指标状态文案按各自既有语义保留，禁止全局替换。
- 空值分域：Web 表单浏览态空字段使用 ASCII `--`，按官网浏览态示例双短横选定实现；官网文字未限定字符码点。仅投影视图，不写回数据；`0`/`false` 是真实值。编辑控件仍为空白，表格只读单元格和条件不适用格保持各自规则。
