# BIP Tailwind 离线交付规范索引

> 本目录是 `ux-smartbuilder-tailwind` Skill 的规范真源（source of truth）。
> 页面生成 Agent 应按本目录 + `component-map.json` + `templates/manifest.json` 核对原生结构。正式新业务先读 `../INSTANCE-CONTRACT.md`，当前支持标准列表/浏览/编辑及流式/布局切换详情、左树右表、标准工作台；其他登记模式是参考演示，不是正式v2业务能力。

## 文件导航

| 编号 | 文件 | 内容 |
|---|---|---|
| 00 | `00-index.md` | 本索引 |
| 10 | `10-global-ui-ue.md` | 全局规则：令牌、依赖禁令、页面骨架、图标/字体、输出结构 |
| 20 | `20-list-page.md` | 标准列表页规范：查询区、工具栏、表格、分页、已选条件 |
| 21 | `21-detail-edit-page.md` | 详情/编辑页规范：标题栏、分组、页签、底部保存、审计 |
| 22 | `22-workbench-shell.md` | 工作台壳规范：历史壳结构 + 容器/导航/路由；实际登记以manifest为准 |
| 23 | `23-workbench-home.md` | 工作台首页规范：quickApps/serviceGroups/workbenchHome 完整字段 |
| 24 | `24-left-tree-right-table.md` | 左树右表/左树右详情规范 |
| 30 | `30-validation.md` | 验证与验收：字节级 md5、像素级、离线打开、交付物清单 |
| 40 | `../CREATIVE_HANDOFF.md` | 创意稿 → handoff 桥接契约 |
| 50 | `50-decision-log.md` | 决策日志与已知差异（追加式） |

## 快速决策流

```
用户输入
   ├─ 创意稿/方向稿 ──→ ../CREATIVE_HANDOFF.md
   └─ PRD/截图/原型 ──→ 00-index.md
                         ↓
             10-global-ui-ue.md（全局规则）
                         ↓
             20/21/22/23/24（按页面模式命中其一）
               ├─ 20 标准列表
               ├─ 21 详情/编辑
               ├─ 22 工作台壳（正式v2用frame=workbench配置）
               ├─ 23 工作台首页（quickApps/serviceGroups 完整数据）
               └─ 24 左树右表/左树右详情
                         ↓
             30-validation.md（验证验收）
```

## 命名约定

- 业务包名：非空字母/数字/中划线，与 `scripts/build-inputs.mjs` 校验一致；建议使用可读的小写中划线名称
- 模板 key：PascalCase，与 `templates/manifest.json` 严格一致
- 输出目录：`delivery-<name>/` 或按 `--out` 参数

## 紧急求助

遇到以下情况先查本目录再查 `EXCEPTIONS.md` / `CORRECTION.md`：
- 模板不在 manifest → 先查 00-index 的"模式速查"
- 颜色/字号/间距不符合 BIP → 查 10-global-ui-ue
- 不知道验收阈值 → 查 30-validation

---

## 模式速查（包含参考演示，正式范围见INSTANCE-CONTRACT.md）

| 需求词 | kind | layout | 对应模板 |
|---|---|---|---|
| 查询表格、标准列表 | list | content | StandardListTinperTemplate |
| 浏览态详情 | detail | detail | DetailPageTinperTemplate |
| 编辑态表单 | edit | detail | DetailPageTinperTemplateEdit |
| 锚点长页 | flow | content | DetailPageFlowTinperTemplate |
| 标准/流式切换 | switch | detail | DetailPageLayoutSwitchTinperTemplate |
| 左树右表 | tree-list | split | TreeListRecipePilot |
| 左树右详情 | tree-detail | split | DepartmentTreeDetailTinperTemplate |
| 单据左列表右详情 | records | split | SalesOrderLeftListDetailDryRun / PurchaseOrderLeftListDetailDryRun |
| 工作台壳（容器） | frame | frame | WorkbenchPreviewFrame / DocumentPreviewFrame |
| 工作台首页（壳+内容） | workbench | frame | StandardWorkbenchTinperTemplate |
