# 标准列表页规范

## 适用

- `kind=list`
- `layout=content`
- 典型模板：`StandardListTinperTemplate`

## 页面结构（自上而下）

```
1. 查询区（queryFields + 方案 + 高级查询）
2. 已选条件
3. 工具栏（新增 / 编辑 / 删除 / 导入 / 导出 / 刷新 / 更多）
4. DataTable（含行操作）
5. 分页
6. 页签明细（可选）
```

- 列表内容默认从标准查询区开始，不增加面包屑、页面大标题、介绍文案或顶部标题卡片。业务名称用于工作台服务页签和文档标题，不据此新造列表内容标题区。
- 只有用户明确要求且有对应标准模板依据时才增加标题；不确定时先澄清。工作台导航/页签以及详情页原有标题保持其各自标准结构。
- 标准列表和左树右表的操作区保持原标准主/次按钮；表格行操作使用默认文字按钮，模板实验室与正确业务生成页保持一致。行操作常态透明背景、无可见边框，悬停与键盘焦点保留标准反馈；不要将此规则扩展到顶部工具栏。查询图标、列表/卡片切换、弹窗底部与详情操作区仍使用各自标准组件。

## 查询区

- 容器：`bip-query yd-panel`
- 字段默认 3 列：`grid-cols-1 md:grid-cols-3`
- 每个字段：`yd-input` / `yd-select` / `yd-date-range` 等
- 方案切换：`search-scheme-editor.js` 驱动
- 高级查询入口：超过 3 个字段时折叠到「高级」
- 查询区图标按钮尺寸按参考**实现值**对齐：高级查询 30×28、更多查询设置 28×28（`BipAdvancedSearchPanel.module.less`）。上游规范文字写的是 36×28，与参考自身渲染不一致，不采用。

## 表格

- 容器：`bip-datatable yd-table`
- 表头：可排序列带 sort icon；操作列右固定
- 启停状态列用完整显示名识别稳定状态。「已启用」用绿色，「已停用」用中性灰。枚举编码先按选项解析，这两个标准标签即使遇到冲突的 `statusColors` 仍按规范渲染。其他状态的显式配色先按存储值、其次按显示名匹配。
- 行：斑马纹；hover 高亮；选中态
- 行操作：「编辑 / 查看 / 更多」
- 空态：`wui-empty` 无数据图（内嵌 noData.png）

## 分页

- 容器：`bip-pagination`
- 默认页大小：20 / 50 / 100
- 总记录数、当前页、跳转输入

## model.json 字段约定

```json
{
  "queryFields": [...],
  "tables": { "main": { "columns": [...] } },
  "tabs": [...],
  "schemes": [...],
  "defaults": { "pageSize": 20 }
}
```

## 行为组件引用

HTML 中按需引入：
```html
<script defer src="assets/js/components/searchform.js"></script>
<script defer src="assets/js/components/datatable.js"></script>
<script defer src="assets/js/components/pagination.js"></script>
<script defer src="assets/js/components/tabs.js"></script>
```

## 反模式

- ❌ 给标准列表额外添加面包屑、顶部标题区或介绍卡片
- ❌ 将表格行操作的默认文字按钮改为实心或描边按钮，或把行操作文字按钮规则扩展到顶部工具栏

- ❌ 表格宽度不固定导致横向滚动
- ❌ 查询区字段超过 5 个仍平铺（应折叠或高级）
- ❌ 分页缺少总页数/跳转
