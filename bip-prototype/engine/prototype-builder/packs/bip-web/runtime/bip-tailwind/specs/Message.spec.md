# Message

- 适用场景：BIP 离线模板的 Message 语义区域。
- 来源映射：`.wui-message` → `yd-message`。
- 实现：`src/js/components/message.js`。
- DOM / 动作边界：白底卡片顶部提醒。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 跨页反馈：`UI.carryMessage(text, file)` 把提示寄存给目标页（`saveNavigation=list／detail`、工作台壳内切页属跨文档跳转，本页提示会随文档销毁）；只有 `file` 对得上的那次加载取走，取走即清除，8 秒后不再显示，存储不可写时退回本页直接弹。寄存内容只有文案／语气／时长，不含业务字段值。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
