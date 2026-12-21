# BIP 页面模式速查

> 源规范（技能包根相对）：`packs/bip-web/runtime/bip-tailwind/ref/00-index.md`

## 模式决策流

```
用户输入
   ├─ 创意稿/方向稿 ──→ ../../../../../packs/bip-web/runtime/bip-tailwind/CREATIVE_HANDOFF.md
   └─ PRD/截图/原型 ──→ 00-index.md
                         ↓
             10-global-ui-ue.md（全局规则）
                         ↓
             20/21/22/23/24（按页面模式命中其一）
               ├─ 20 标准列表
               ├─ 21 详情/编辑
               ├─ 22 工作台壳
               ├─ 23 工作台首页
               └─ 24 左树右表/左树右详情
                         ↓
             30-validation.md（验证验收）
```

## 模式速查表

| 需求词 | kind | layout | 对应模板 |
|---|---|---|---|
| 查询表格、标准列表 | list | content | StandardListTinperTemplate |
| 浏览态详情 | detail | detail | DetailPageTinperTemplate |
| 编辑态表单 | edit | detail | DetailPageTinperTemplateEdit |
| 锚点长页 | flow | content | DetailPageFlowTinperTemplate |
| 标准/流式切换 | switch | detail | DetailPageLayoutSwitchTinperTemplate |
| 左树右表 | tree-list | split | ApiSupportPublish / TreeListRecipePilot |
| 左树右详情 | tree-detail | split | DepartmentTreeDetailTinperTemplate |
| 单据左列表右详情 | records | split | SalesOrderLeftListDetailDryRun / PurchaseOrderLeftListDetailDryRun |
| 工作台壳（容器） | frame | frame | WorkbenchPreviewFrame / DocumentPreviewFrame / WorkbenchFramePurchaseOrderDemo / SupplierLifecycleWorkbenchShell |
| 工作台首页（壳+内容） | workbench | frame | StandardWorkbenchTinperTemplate |

## 各类页面核心结构

### 标准列表页（kind=list, layout=content）

| 区域 | 组件 |
|---|---|
| 查询区 | SearchForm / BipAdvancedSearchPanel |
| 已选条件 | Tag |
| 工具栏 | Button / ButtonGroup |
| 浏览表格 | DataTable |
| 分页 | Pagination |

### 详情页（kind=detail, layout=detail）

| 区域 | 组件 |
|---|---|
| 标题栏 | DetailPageTitleBar / Tag / Button |
| 分组表单 | DataForm / Collapse |
| 页签明细 | Tabs + DataTable / EditTable |
| 审计信息 | AuditInfoBar |

### 编辑页（kind=edit, layout=detail）

| 区域 | 组件 |
|---|---|
| 标题栏 | DetailPageTitleBar |
| 分组表单 | DataForm / Input / Checkbox / Radio |
| 页签编辑表 | Tabs + EditTable |
| 底部保存区 | ButtonGroup（保存 / 保存并新增 / 取消） |

### 工作台壳（kind=frame, layout=frame）

- 顶栏：Logo / 全局搜索 / 用户菜单
- 左侧窄轨：一级导航 / 二级菜单
- 中间页签：多页签切换
- 内容区：空或嵌入子页
- `quickApps`/`serviceGroups` 为 `[]`

### 工作台首页（kind=workbench, layout=frame）

- 同工作台壳结构
- `quickApps`/`serviceGroups` 有完整数据

### 左树右表（kind=tree-list, layout=split）

- 左侧：Tree / Menu（按分类展开）
- 右侧：SearchForm + DataTable + Pagination
- 左侧树节点决定右侧查询条件

### 左树右详情（kind=tree-detail, layout=split）

- 左侧：Tree / Menu
- 右侧：DataForm + Tabs

### 左表右详情（kind=records, layout=split）

- 左侧：单据列表（小红点 / 状态色 / 摘要）
- 右侧：标准详情
- 点左侧单据切换右侧内容
