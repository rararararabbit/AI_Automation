# 左树右表 / 左树右详情规范

## 适用

- `kind=tree-list` 或 `kind=tree-detail`
- `layout=split`
- 典型模板：`TreeListRecipePilot`

## 页面结构

```
┌─────────────────┬───────────────────────────────┐
│                 │                               │
│   左树面板       │      右内容区                  │
│   (tree)        │      (list / detail)          │
│                 │                               │
└─────────────────┴───────────────────────────────┘
```

## 左树

- 正式左树右表容器：`bip-tree-row` / `data-ui="source-tree"`；基础树的 `data-ui="tree"` 是另一实现入口。
- 宽度：默认 240-280px
- 支持：展开/折叠、选中态、搜索过滤、showLine
- 正式静态节点字段：`id`, `label`, 可选 `code`, `tags`, `children`；维护树按实例契约绑定实体字段。

## 右内容区

- `kind=tree-list`：标准列表页（查询区 + 表格 + 分页）
- 右表启停标签沿用标准列表规范。「已启用」为稳定态，「启用中」仅表示业务声明的过程态。
- `kind=tree-detail`：详情页（标题栏 + 分组 + 页签）

## 联动规则

- 点击左树节点 → 右侧根据 `treeNode.id` 过滤/加载
- 数据驱动：静态节点属于页面 `tree.nodes`，以 `tree.field` 关联 records 的分类值；maintenance树按声明的实体字段与模型identity从真实records生成。
- 初始态：默认选中第一个节点，右侧展示对应数据

## 正式页面 tree 配置片段

以下仅演示配置结构，不是完整计划或用户业务数据；真实分类字段、节点、编码与记录关系均须来自当前需求。

```json
{
  "tree": {
    "field": "category",
    "nodes": [{"id": "CAT-A", "label": "分类甲", "code": "CAT-A"}],
    "display": {"showCode": true, "showTags": true},
    "selected": "CAT-A",
    "expanded": []
  }
}
```

## 行为组件引用

```html
<script defer src="assets/js/components/source-tree.js"></script>
<script defer src="assets/js/components/searchform.js"></script>
<script defer src="assets/js/components/datatable.js"></script>
<script defer src="assets/js/components/pagination.js"></script>
```

## 反模式

- ❌ 左树太宽（>320px）导致右侧空间不足
- ❌ 点击树节点后右侧不反馈 loading/空态
- ❌ 树节点没有唯一 `id`

## 节点文字与标签

节点身份与显示内容分开：有明确业务编码和名称时，编码在前、名称在后，搜索覆盖两者；不能为了显示编码改动分类关联 ID 或将缺失字段补成虚构值。可按原文选配类型/状态标签，标签位于节点名称前；按类型区分优先状态标签，仅少数强调信息使用强调标签。

上游 Tree 的 `title`、`renderTitle` 与 Tag 是标题扩展的依据。本构建器采用经过校验的受控 JSON 描述，禁止把 React 函数或原始 HTML 直接写入计划。上面的数据字段示意不代表任意扩展字段已被正式实例契约接受。

## 节点右侧动作与右侧入口

普通树节点操作遵循[当前 Tree 设计指南](https://yondesign.yonyoucloud.com/website/#/detail/component/wui-tree/bip)：悬停显示，推荐主要动作“＋”与“…”更多；“＋”的菜单逐项列明新增同级/新增下级，其他动作按声明进入更多。选中态不代替悬停规则；键盘也须能到达动作。展开、选中、动作菜单分别响应，动作点击不应意外切换节点。

右卡或右侧列表工具栏同步保留同一业务动作，并使用相同对象与权限。先区分分类过滤树与可维护业务树，不把右表行操作直接赋给左树，也不把树参照的选择/移除动作混入业务维护。原文要求的新增同级、新增下级、编辑、复制、删除、启用/停用、查看日志应逐项审查；缺少能力时报告缺口，不把两种新增并为通用新增，不以状态字段编辑代替启停，不以占位提示代替日志。

空数据、未选择或无权限时，已声明且应常驻工具栏的入口保留并给出禁用原因；不制造示例记录填满页面。完整行为和参数见正式实例契约，布局支持范围仍沿用现有门禁。

## 正式生成配置的补充

正式配置仍位于页面 `tree`：静态节点可保留 `code` 和 `tags: [{label, color?}]`，`display` 可声明showCode/showTags。动作使用 `actions: [{key, label?, enableLabel?, sourceQuote}]`，并与页面actions一致；每个动作须有原文依据。

需要维护真实树数据时使用 `maintenance`，其fields绑定当前实体的name/parent以及可选code/order/status；由真实records按模型identity生成树，空records对应空树。无maintenance的静态分类树不因此获得维护行为或空节点豁免。`maintenance.copy` 的名称/编码/排序规则需要sourceQuote，标签映射的field和values需要业务依据。该配置不是旧treeRecord布局的通行证。

`businessDialogs` 的tree触发仅接受create-sibling/create-child/edit/copy；前两者和copy提交create，edit提交update。fieldKeys引用实体字段，创建缺少必填或identity时仍拒绝。所有精确字段及约束以[实例契约](../INSTANCE-CONTRACT.md#树配置字段与维护模型)为准。
