# ConfigProvider

- 适用场景：BIP 离线模板的 ConfigProvider 语义区域。
- 来源映射：`@tinper/next-ui` → `body font-sans + semantic tokens`。
- 实现：`tokens.json`。
- DOM / 动作边界：无需运行时转译，上下文沉淀到 token 和 model。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
