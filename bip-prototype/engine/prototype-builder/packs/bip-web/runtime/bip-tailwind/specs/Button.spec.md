# Button

- 适用场景：BIP 离线模板的 Button 语义区域。
- 来源映射：`.wui-button` → `yd-button / yd-primary / yd-secondary`。
- 实现：`src/components.mjs`。
- DOM / 动作边界：原生 button，type=button；主按钮白字，hover 与 disabled 态。
- 普通文字按钮默认 min-width:60px、左右 padding 各 12px、width:auto；长文案随内容增长。分割按钮主操作遵循文字按钮尺寸；独立图标按钮、分割箭头和列表行文字操作保留标准紧凑 variant。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
