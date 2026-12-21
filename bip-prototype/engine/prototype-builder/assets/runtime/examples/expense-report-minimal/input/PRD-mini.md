# 费用报销管理 — Mini PRD

> 这是 **examples/expense-report-minimal/** 配套的极简版 PRD 节选。
> 用于验证 `ux-yondesign-tailwind` 在费用报销场景的横向通用性（非差旅报销）。

## 1. 业务范围

员工提交日常费用报销单，财务审批后付款。

## 2. 关键场景

| 场景 | 性质 |
|---|---|
| 单据框架 | 费用报销单据容器 |
| 报销列表 | 员工查看自己的报销单列表 |
| 报销详情 | 查看报销单明细、发票、金额 |
| 报销编辑 | 填写报销单、提交 |
| 流式详情 | 长页分段展示审批轨迹 |

## 3. 页面清单

| 模板 key | title | kind | layout |
|---|---|---|---|
| DocumentPreviewFrame | 费用报销单据框架 | document-frame | frame |
| StandardListTinperTemplate | 费用报销列表 | list | content |
| DetailPageTinperTemplate | 费用报销详情 | detail | detail |
| DetailPageTinperTemplateEdit | 费用报销编辑 | edit | detail |
| DetailPageFlowTinperTemplate | 费用报销审批轨迹 | flow | content |

## 4. 主题与视觉

- 主色：#1677ff（蓝色，data-theme="blue"）
- 模式：B2B 沉稳
- 输出：离线交付包（html + css + js + image），不带 Node / React / CDN

## 5. 落盘要求

- 离线交付包：html + css + js + image
- 不带 Node / React / CDN / 远程字体
- 不带运行时 schema
- 通过 `verify.sh` L1-L5 硬约束

> 用法：见本目录 `run.sh`，执行 `bash run.sh` 即可跑通 4 步链路。