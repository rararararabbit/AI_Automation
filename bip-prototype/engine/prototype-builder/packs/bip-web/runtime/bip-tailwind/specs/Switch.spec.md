# Switch

- 适用场景：BIP 离线模板的 Switch 语义区域。
- 来源映射：`.wui-switch` → `yd-switch`。
- 实现：`src/js/components/switch.js`。
- DOM / 动作边界：role=switch 与 aria-checked 同步。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
