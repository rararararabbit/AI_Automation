# M19 业务字段及标识改名实例

终端：mobile。本需求属于原目录能力复刻；保持原版真实结构、数据和动作，不新增后台能力。

## 页面：业务字段及标识改名实例

从原可支持的标准列表/详情生成同一新业务；修改业务编号键、普通字段键、金额/布尔/空值，不改公共模板，验证静态显示、查询及编辑回读。。

必须保留输入 inputs/M19.json 中的冻结源数据、字段、可见标签、默认值、页面关系和相关模块。业务替换数据以 input.business 为准，原版和候选分别通过需求生成，不改生产公共模板。

字段保护：OrderNo、VenderName、PurchaserGroup、PurchaserName、CreateTime、PurchaserPhone、Remark

## 原行为与输入

- 共同输入：inputs/M19.json
- 原入口：/standard-list-card/StandardListCard、/standard-detail-edit/StandardDetailEdit
- 所有已绑定处理器逐项按共同输入中的 file/line/expression 对照；没有处理器的按钮保持原可见表现，不伪造业务成功。
- 只在原版实际保存时验证保存；模拟反馈按原文案、时序和跳转验证。
- 固定时钟 2026-09-13 09:30:00（Asia/Shanghai），空存储；动态值双方同源。

## 验收

逐项记录审查、生成、行为、完整视口 RGBA 零差异和离线交付。375×812、390×844、430×932，DPR 2。

本文件冻结需求范围；当前状态 NOT_RUN，不将源码存在、静态提取或计划有效作为运行通过。
