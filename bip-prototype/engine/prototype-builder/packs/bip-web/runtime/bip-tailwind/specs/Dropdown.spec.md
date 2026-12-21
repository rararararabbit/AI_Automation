# Dropdown

- 适用场景：BIP 离线模板的 Dropdown 语义区域。
- 来源映射：`.wui-dropdown` → `z-overlay border border-line bg-surface shadow-md`。
- 实现：`src/js/components/dropdown.js`。
- DOM / 动作边界：原生 popover 顶层承载；组件自行清除 UA 默认 inset/margin，统一按触发器视口坐标定位，空间不足时自动翻转；点击外部/Escape 收起。特殊布局可用 `data-dropdown-anchor` 指定定位锚点，用 `data-dropdown-gap` 调整间距。
- 宽度与结构：`bip-dropdown` 触发区随内容自适应，不把 `bip-menu` 的最小宽度加到触发器上；展开面板使用 `bip-menu` 标准边框、背景、阴影及菜单项悬停样式。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
