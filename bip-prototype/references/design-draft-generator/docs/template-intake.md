# 模板准入与扩展门禁

本文件用于判断一个新需求应当“复用现有模板、扩展模板、新增复合组件或暂不支持”。任何新增模板编码前，先填写 `schemas/template-intake.schema.json` 对应的 JSON，并保留需求与设计来源。

## 必填证据

| 字段 | 要求 |
| --- | --- |
| business_task | 用一句话描述用户要完成的业务任务，不写技术方案 |
| user_roles | 列出实际使用角色 |
| page_skeleton | 按页面区域顺序记录骨架 |
| closest_template | 从现有九模板中选最接近者；确实无匹配时写 `none` |
| structural_differences | 只记录骨架、区域顺序或主交互差异，不把字段差异算成模板差异 |
| mastergo_sources | 记录已读取图层；未读取时使用空数组并将 evidence_status 设为 pending |
| component_gaps | 记录标准组件无法覆盖的能力，禁止先造组件再补理由 |
| expected_reuse_count | 给出预计可复用场景数量及依据 |
| validation_plan | 至少覆盖源码契约、类型/构建、浏览器与迁移包 |

## 决策门禁

| 决策 | 允许条件 |
| --- | --- |
| reuse_existing | 现有模板骨架和主交互可覆盖，仅字段、列、操作或文案变化 |
| extend_existing | 保持原模板身份，存在稳定且可选的区域级扩展，不破坏默认结构 |
| add_composite_component | 多个模板反复需要同一交互组合，且基础组件无法直接表达 |
| add_template | 页面骨架、区域顺序或主交互存在稳定、可复用且有来源证据的差异，预计至少复用 2 次 |
| not_supported | 来源不足、组件能力不明、仅单次定制，或会破坏平台规范 |

字段、列、按钮数量、示例数据和单一客户文案的变化，一律优先 `reuse_existing`。没有可核验 MasterGo/需求证据时不得把 proposal 写成现行模板规则。

## 新模板交付闭环

新增模板必须同时交付：路由 anchor、React 源码、namespaced CSS、MasterGo 来源登记、本地规范更新、静态/构建契约、1440 视口浏览器 QA、console 门禁、独立 HTML 导出复验和最新迁移包复验。任一层未完成，发布状态保持 candidate。
