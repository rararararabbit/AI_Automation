# Tree

- 适用场景：BIP 离线模板的 Tree 语义区域。
- 来源映射：`.wui-tree` → `yd-tree-item`。
- 实现：基础树为 `src/js/components/tree.js`；正式左树右表使用 `src/tree-components.mjs` 与 `src/js/components/source-tree.js`。以下正式维护契约不表示基础树或树参照自动具备业务动作。
- DOM / 动作边界：节点编码/名称/标签呈现、搜索、展开、选中，以及明确声明的节点操作和对应右侧入口；字段与行为需由正式契约和运行时共同支持。
- 令牌：颜色、密度和焦点继承 tokens.json；不在页面内硬编码品牌。
- 验证：离线包中结构、可见状态、ARIA 与行为一致；交互验收见 scripts/verify.mjs；视觉终验见 EXCEPTIONS.md。

## 节点呈现与扩展

- 节点身份、显示文本、业务编码分别审查。原文明示编码与名称时按“编码在前、名称在后”展示并同时支持搜索；不把展示标题当作稳定 ID，不从缺失字段编造编码。
- 标签为选配，放在节点名称前。按业务类型或状态区分时采用状态标签，少数需要强调的节点可用强调标签；只有明确的业务依据才显示标签，不用颜色发明状态。
- 上游 Tree 的 `title` / `renderTitle` 与 Tag 组合展示说明节点标题可以扩展。本构建器使用经过契约校验的受控 JSON 描述和内部渲染器，不在计划里注入函数、HTML 或可执行脚本。具体字段以本构建器正式契约为准，不把上游 React 写法直接复制为计划参数。

## 节点操作与对应工具栏

- 先明确动作对象是树节点、列表选中记录还是全局数据。单纯分类过滤树不自动获得业务维护权限；只保留需求声明、实现可达的动作。
- 节点右侧操作推荐“1+N”：主要动作通常用“＋”，其余放入“…”；允许按明确业务需要全部显示，但不得遮挡标题。各动作在悬停时出现，键盘聚焦可到达对应入口；选中态不等于按钮常驻。
- “＋”展开明确的新增同级/新增下级选项。仅支持一种新增层级时也需明确点选。两种新增是不同业务动作，不能以一个无上下文的通用新增代替。
- 树上的业务动作需要在对应右卡或右侧列表工具栏保留同义入口和同一业务上下文。已声明的编辑、复制、删除、启停、日志不能只依附有数据时才出现的行内入口；没有可操作对象时保留应有入口并说明禁用原因，不填造记录来显示按钮。
- 点击动作菜单不应误触节点选择、展开或导航。取消动作不提交；成功后同步树、右侧内容与选中状态。现有字段校验、业务权限、用途、外壳和支持布局边界继续生效。

## 规范来源与验收边界

- 当前设计与基础组件依据：[YonDesign Tree](https://yondesign.yonyoucloud.com/website/#/detail/component/wui-tree/bip) 的设计指南、API及相关示例；节点操作见设计第4节，标签见第7.2节。
- 生成指导见 [左树右表规范](../ref/24-left-tree-right-table.md) 与 [实例契约](../INSTANCE-CONTRACT.md#左树右表正式生产)。逐项核对动作身份、位置、上下文、执行结果及对应右侧入口；文档、静态按钮存在或上游组件支持均不能代替本构建器实际行为验收。

## 构建器可序列化契约

- 静态节点接受 `id / label / code? / tags? / children?`，标签为 `{label, color?}`；树 `display` 仅提供 `showCode? / showTags?`。上游 `title/renderTitle` 不作为可执行计划参数。
- 业务动作在 `tree.actions` 中逐项给出 `key / sourceQuote`，可选label及enableLabel，并同时在页面actions声明。七个key为 `create-sibling / create-child / edit / copy / delete / toggle-status / view-log`。
- 可维护树使用正式 `tree.maintenance` 绑定实体已声明的name/parent及可选code/order/status字段，从真实records和模型identity生成节点。空记录保持空树；无maintenance的静态树仍沿用原校验。
- 同级/下级/编辑/复制可用 `businessDialogs` 的tree触发；fieldKeys仍复用实体字段。三种创建走create并保留必填、默认值和identity检查；编辑走update。完整结构和复制/标签规则见实例契约，不能凭视觉功能授权业务数据。
