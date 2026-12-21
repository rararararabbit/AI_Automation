# Collapse

- 适用场景：BIP 离线模板的 Collapse 语义区域。
- 来源映射：`.wui-collapse` → `yd-group-title`。
- 实现：`src/js/components/collapse.js`。
- DOM / 动作边界：aria-controls 指向面板；展开状态同步。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
