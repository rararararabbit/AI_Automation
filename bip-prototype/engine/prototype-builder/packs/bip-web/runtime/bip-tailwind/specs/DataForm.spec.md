# DataForm

- 适用场景：BIP 离线模板的 DataForm 语义区域。
- 来源映射：`.as-data-form` → `yd-form-grid / yd-field`。
- 实现：`src/js/components/dataform.js`。
- DOM / 动作边界：横向标签，分组、必填、数值、错误就近。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
