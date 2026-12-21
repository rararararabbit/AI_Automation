# 作业工作台模板验证范围

result: superseded

旧版入口带的固定数量、1376px 几何与历史视觉通过结果不适用于当前三种标准模板，不得用于新页面验收。

当前基准：`public/templates/job-workbench/manifest.json` 中的三种设计系统标准模板，无 MasterGo 绑定。选择规则见 Skill `references/job-workbench-template-contract.md`。

源码门禁：`node scripts/validate-job-workbench-operation-entry.mjs` 校验模板资产、目录注册、源码变体及标准样式。此命令不证明业务生成页视觉一致。

页面验收：针对所选模板和生成页分别读取实际 DOM、截图，对照查询区、指标/入口区、工具栏、数据区、底部汇总/分页及可选智能区。记录实际 URL、变体、差异与通过/失败/未执行状态；不得复用历史通过结论。
