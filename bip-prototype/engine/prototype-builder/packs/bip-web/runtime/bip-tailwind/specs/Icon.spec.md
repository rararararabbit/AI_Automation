# Icon

- 适用场景：BIP 离线模板的 Icon 语义区域。
- 来源映射：`.uf` → `.h-4.w-4 + SVG symbol`。
- 实现：`src/components.mjs`。
- DOM / 动作边界：24 viewBox，1.5 stroke，aria-label 或装饰隐藏。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
