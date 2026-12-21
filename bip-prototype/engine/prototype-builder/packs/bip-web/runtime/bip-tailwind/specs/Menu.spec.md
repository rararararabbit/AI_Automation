# Menu

- 适用场景：BIP 离线模板的 Menu 语义区域。
- 来源映射：`.wui-menu` → `flex / grid + yd-tree-item`。
- 实现：`src/js/components/menu.js`。
- DOM / 动作边界：当前项 aria-current；菜单边界只作用于本容器。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
