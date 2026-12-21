# 预生成确认清单（Pre-Build Confirmation）

> 供agent填写的构建前审查清单；正式v2生产以INSTANCE-CONTRACT.md及production-contract.json为准。需求明确时不新增用户确认步骤。
> 与 `references/generation-pipeline.md` 互指；`verify-mobile.sh` L8 强制本文件存在且非空。

## 0. 基本信息

| 项 | 内容 |
| --- | --- |
| 需求来源 | <文件绝对路径 / 截图 / 历史页面> |
| 交付包名 | `delivery-mobile-<scene>` |
| 生成时间 | <yyyy-mm-dd HH:MM> |
| 链路版本 | `references/generation-pipeline.md`（11 步） |

## 1. 页面单元

| # | 页面单元 | 业务目标 | 是否生成 | 备注 |
| --- | --- | --- | --- | --- |
| 1 | <名称> | 集合浏览 / 单对象查看编辑 | 是 / 否 | 核心列表 / 详情支撑 |

## 2. 模板类型与命中证据

| 页面单元 | 命中模式 | 命中证据（业务目标 / 结构证据 / 交互闭环） | 置信度 |
| --- | --- | --- | --- |
| <列表名称> | `mobile-list-card` | TinpermStandardListCard核心模板；集合浏览与列表到详情动作 | 高 / 中 |
| <详情名称> | `mobile-detail-edit` | StandardDetailEdit支撑页；查看/新增/编辑/复制 | 高 / 中 |

## 3. 组件类型与标准组件清单

| 语义 | `mt-*` 类 | `mui-*` 对应 | 组件来源 | API / demo 依据 |
| --- | --- | --- | --- | --- |
| 导航栏 | `mt-navbar` | `mui-navbar` | `@tinper/m` | `references/upstream-line/references/tinper-mobile-guide/references/navbar/API.md` |

## 4. 设计 token

| 项 | 内容 |
| --- | --- |
| 风格意图 | <显式 / 隐式> |
| 页面语义 token | `--mui-*`（列出新增语义 token 及其指向上游 token 的关系） |
| 组件类型变体选择 | <type / mode / color / fill / size> |
| 硬编码 fallback 说明 | 仅限：壳层（`tma-*` / 预览壳）、1px 发丝线、品牌色 / 渐变、token 缺失 fallback；逐条说明 |

## 5. BIP 移动端单据法规

| 项 | 结论 |
| --- | --- |
| 命中范围 | 主题适配 / 查询预置 / 操作按钮 / 列表与子表卡片 / 编辑态详情 / 浏览态详情 / 审批辅助面板 / 操作反馈 / 业务组件语义 / 单位与国际化 |
| 通过项 | <逐条列> |
| 风险项 | <逐条列，含无法确认或需平台统一处理者> |
| 阻断项 | <逐条列；非空即不得进入 Build> |
| **单据状态五态结论** | 已收敛为 `开立 / 审批中 / 已驳回 / 已审核 / 已取消`（列出落点：列表筛选 / 状态标签 / 详情状态 / 复制新增默认状态 / mock 数据） |

## 6. 待确认组件

| 语义 | 检索方式 | 结论 |
| --- | --- | --- |
| <语义> | `node scripts/match-components.mjs <语义>` | 无命中 → 待确认（**阻断 Build**） |

## 7. 完成项

- **界面完成项**：<列表>
- **功能完成项**：<列表>
- **关键交互完成项**：<下拉刷新 / 弹层 / 选择器 / Tabs 切换 / 表单校验 / 上传 / 悬浮球>

## 8. 依赖与改写文件

| 类型 | 文件 | 说明 |
| --- | --- | --- |
| 新增 | `layouts/mobile-shell.html` | 应用壳 |
| 改写 | `src/js/components/mobile-frame.js` | iframe 装载分支（无 `[data-shell-stage]` 时行为不变） |
| 只读 | `references/upstream-line/**` | 禁止修改 |

## 9. 本次不生成的页面单元

| 页面单元 | 原因 | redirect 建议 |
| --- | --- | --- |
| <名称> | 不属于当前核心列表或详情支撑范围 / 需求未明确 | 工作台及场景模板外置，不自动加入主生产线 |
