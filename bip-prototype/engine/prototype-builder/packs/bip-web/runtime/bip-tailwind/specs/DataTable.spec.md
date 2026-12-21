# DataTable

- 适用场景：BIP 离线模板的 DataTable 语义区域。
- 来源映射：`.as-table/.wui-table` → `yd-table`。
- 实现：`src/js/components/datatable.js`；新 Web 业务表格优先使用标准列表的 `source-list.js` 渲染和列宽拖动机制。
- DOM / 动作边界：行 id 稳定，排序、筛选、定位、锁定、分页、汇总、选择。表头四个工具仅在悬停或键盘聚焦时出现；普通列贴标题右侧，右对齐数值列贴标题左侧。列表页和详情子表中的金额、数量、百分比/比例等数值列与其表头、汇总值统一右对齐。业务列可从表头右缘拖动调整列宽，表头、明细和汇总同步；仅在页面有行操作时显示操作列。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。
