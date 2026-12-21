# 采购订单管理 — Mini PRD

> 这是 **examples/purchase-order-minimal/** 配套的极简版 PRD 节选。
> 用于验证 `ux-yondesign-tailwind` 在供应商生命周期之外的第二个标准 BIP 场景能否跑通。

## 1. 业务范围

管理企业采购订单从「创建 → 审批 → 执行 → 关闭」的全流程。

## 2. 关键场景

| 场景 | 性质 |
|---|---|
| 采购订单工作台 | 一站式入口 |
| 订单列表 | 采购员浏览、筛选、查询订单 |
| 订单详情 | 查看订单明细、供应商、物料、金额 |
| 订单编辑 | 新建 / 修改采购订单 |

## 3. 页面清单

| 模板 key | title | kind | layout |
|---|---|---|---|
| WorkbenchPreviewFrame | 采购订单工作台 | frame | frame |
| StandardListTinperTemplate | 采购订单列表 | list | content |
| DetailPageTinperTemplate | 采购订单详情 | detail | detail |
| DetailPageTinperTemplateEdit | 采购订单编辑 | edit | detail |
| 标准列表 + 标准详情 | 采购订单左表右详情 | workbench | 由工作台中的已生成页面组合 |

## 4. 主题与视觉

- 主色：#ee2233（红色，data-theme="red"）
- 模式：B2B 沉稳
- 输出：离线交付包（html + css + js + image），不带 Node / React / CDN

## 5. 落盘要求

- 离线交付包：html + css + js + image
- 不带 Node / React / CDN / 远程字体
- 不带运行时 schema
- 通过 `verify.sh` L1-L5 硬约束

> 用法：见本目录 `run.sh`，执行 `bash run.sh` 即可跑通 4 步链路。
