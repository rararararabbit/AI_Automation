# BipSearchSchemeEditor

- 适用场景：BIP 离线模板的 BipSearchSchemeEditor 语义区域。
- 来源映射：`shared.BipSearchSchemeEditor` → `yd-modal / yd-input`。
- 实现：`src/js/components/search-scheme-editor.js`。
- DOM / 动作边界：普通方案保存、切换、删除；复杂编辑按 E01。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
