# 详情/编辑页规范

## 适用

- `kind=detail`（浏览态）或 `kind=edit`（编辑态）
- `layout=detail`
- 典型模板：`DetailPageTinperTemplate` / `DetailPageTinperTemplateEdit`

## 页面结构

```
1. 标题栏（标题 + 副标题 + 返回按钮 + 操作按钮）
2. 摘要卡（关键字段）
3. 分组表单（若干 field group）
4. 页签明细 / 编辑表
5. 底部保存区（编辑态）
6. 审计信息（可选）
7. 业务助手分栏（右侧，可选）
```

## 标题栏

- 左侧：返回箭头 + 页面标题 + 状态 tag
- 右侧：浏览态「编辑 / 删除 / 更多」；编辑态「保存 / 取消」

## 分组表单

- 容器：`bip-detail-page yd-panel`
- 每组标题：`yd-group-title`
- 字段布局：2 列或 3 列（密集场景用 3 列）
- 浏览态：label + value；编辑态：label + input/select
- 必填项：label 前红星 `*`（编辑态）
- 编辑态标题按分配宽度自然折行，最多两行，超出通过悬停查看全文。YonBIP [表单 §9.1](https://yondesign.yonyoucloud.com/homepage/#/designlang?tab=design&menu=59629134-cb3a-4cdc-afce-7615720f05a2) 的原生数字配置为 `ILabelNum`（默认 6，范围 4–12）；独立 HTML 不注入原生配置。

## 页签明细

- 容器：`data-ui="tabs"`
- 每个 tab 对应 `details.<tabKey>[]` 数据
- 编辑态：用 `edittable.js` 支持行内增删改
- 浏览态：用 `datatable.js` 只读展示

## 底部保存区（仅编辑态）

```
┌────────────────────────────────────────┐
│ [暂存]      [取消]            [保存]   │
└────────────────────────────────────────┘
```

- 固定在视口底部
- 保存按钮使用 `yd-primary`

## model.json 字段约定

```json
{
  "title": "供应商详情",
  "groups": [
    { "title": "基本信息", "fields": [...] },
    { "title": "资质信息", "fields": [...] }
  ],
  "tabs": [
    { "key": "contacts", "title": "联系人", "columns": [...] },
    { "key": "banks", "title": "银行账户", "columns": [...] }
  ],
  "audit": { "createdBy": "...", "createdAt": "..." }
}
```

## 行为组件引用

```html
<script defer src="assets/js/components/tabs.js"></script>
<script defer src="assets/js/components/dataform.js"></script>
<script defer src="assets/js/components/edittable.js"></script>
<script defer src="assets/js/components/datatable.js"></script>
```

## 反模式

- ❌ 浏览态和编辑态混在一起不区分 kind
- ❌ 表单字段没有分组导致信息密度过高
- ❌ 编辑态缺少底部保存/取消
- ❌ tabs 数据没有独立 `id`
