# Modal

- 适用场景：BIP 离线模板的 Modal 语义区域。
- 来源映射：`.wui-modal` → `yd-modal`。
- 实现：`src/js/components/modal.js`。
- DOM / 动作边界：原生 dialog，默认左取消右保存，关闭／取消不提交并归还焦点。二次确认仍用独立 `UI.confirm`；含 required 原生输入的既有复合组件使用取消按钮 `formnovalidate`，不能因此关闭确认校验。
- 标准业务表单使用结构化 `businessDialogs` → `UI.openBusinessDialog` → 同一标准字段 renderer；固定 MDF preset 初始在当前父容器中居中，内容独立滚动、头尾稳定。未知布局／字段／HTML 参数明确拒绝。
- 既有无 preset 的低层及专属复合组件保留原定位契约；默认仍位于单据内容区顶部下方 24px，窗口变化时保持可见。不得用新表单规格覆盖树／表格参照、方案编辑器与草稿专属布局。
- 当前统一几何：标题区 40px、标准关闭图标 16×16px、底部操作区 48px。普通按钮最小宽 60px、水平内边距各 12px，按长文案自适应。确认弹窗使用图标独立列和可伸缩文字列，标题与正文起线一致，正文右侧不重复缩进。
- 来源、内部布局、固定规格、支持边界与正式构建入口见 [Web 弹窗规范](../ref/26-modal-forms.md)。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
