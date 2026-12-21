# 移动工作台组件合同

页型 `mobile-workbench`，注册 ID `bip.mobile.workbench.v1`。模板、样式、交互和离线图片在 `workbench/`。模板实验室使用同一组件脚本和样式，样例数据单独保存。生成时组件只读取已审查的 `page.home`。

`home.organization` 是组织名称，`home.tabs` 是有序数组，首项为默认页签。页签名称唯一。没有数据的区块隐藏，数量 `0` 正常显示。

| 区块 | 页签配置 | 交互 |
| --- | --- | --- |
| 业务页签 | `label`、`theme` | 切换内容，保留页签顺序。主题可选 `sales`、`purchase`、`finance`、`seller`、`employee` |
| 导语与横幅 | `title`、`description`、`promo` | 展示业务概述和提醒 |
| 常用应用 | `appsTitle`、`appsRows`（1 或 2）、`apps: [[名称, 图标ID, 色调, 角标图标ID, 列表页key]]` | 四列分页。搜索、全部应用和快捷操作共用目标。可省略色调或角标，保留元组位置时写 `null` |
| 待办与跟进 | `tasksTitle`、`tasks: [[名称, 数值, 可选列表页key]]` | 有目标时打开列表，否则查看数值说明 |
| 分析看板 | `analytics: [[组名, [[指标, 值, 可选百分比]], 可选列表页key]]` | 有目标时打开列表，否则查看组内指标 |
| 财税指标 | `finance: {title, metrics: [[名称, 值, [[说明, 可选up或down]], 可选列表页key]], daily: [[名称, 值]]}` | 汇总指标、指标说明和日报 |
| 商机列表 | `opportunities: [[名称, 截止时间, 可选列表页key]]` | 打开列表或查看已声明的商机内容 |
| 员工通知 | `notices: [[名称, 数值, 图标ID, 可选列表页key]]` | 打开列表或查看通知数量 |
| 员工事项 | `inbox: [[分组, [[名称, 说明, 日期, 可选未读布尔值, 可选列表页key]]]]` | 切分组，打开目标列表或查看事项说明 |

可用图标 ID 取自 `workbench/index.html` 中的 `symbol`，例如 `wb-icon-doc`、`wb-icon-checklist`、`wb-icon-app-box` 和 `wb-icon-chart`。色调取 `blue`、`gold`、`green`、`purple` 或 `red`。

正式计划把工作台设为 `entry`，采用 `frame: "none"`。工作台没有记录数据集。应用必须绑定包内已声明的 `mobile-list-card`，列表可以进一步用原生单据路由打开同实体详情。列表提供返回工作台入口。需要按事项过滤、编辑、写入或调用后端时，应针对相应业务页另行审查其已支持的能力。可声明的工作台动作是 `switch-tab`、`search`、`navigate`。
