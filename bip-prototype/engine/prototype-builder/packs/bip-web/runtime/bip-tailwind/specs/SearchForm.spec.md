# SearchForm

- 适用场景：BIP 离线模板的 SearchForm 语义区域。
- 来源映射：`.as-search-form` → `flex flex-wrap gap-4`。
- 实现：`src/js/components/searchform.js`。
- DOM / 动作边界：字段由 queryFields 驱动，方案和条件共用结果模型。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
