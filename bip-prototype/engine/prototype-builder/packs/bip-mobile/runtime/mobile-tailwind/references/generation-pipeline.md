# 移动端生成链路

当前可执行参数及产物契约见 `../INSTANCE-CONTRACT.md`。

| 阶段 | 输入与动作 | 阻断条件 |
|---|---|---|
| Input | 需求文件及页面单元 | 来源缺失 |
| Review | agent审查原需求、洁净需求、字段/动作和真实能力边界；review-requirement.mjs仅给路由建议 | 未解决冲突、未满足必需能力、来源缺失 |
| Template Match | 按 mode-catalog 选择已有页型 | 无受支持模式 |
| Component Match | 组件映射、API、demo | 无实际组件实现 |
| Token Match | 同源变量与 CSS | 非预期硬编码或缺令牌 |
| BIP Regulation Match | 单据标签与任务摘要分开核对 | 非法单据状态或业务规则冲突 |
| Confirm | agent核对v2实例和review-draft，经根scripts/review-production.mjs绑定指纹；明确需求不增加用户确认 | 范围不明确、未满足必需能力或材料过期 |
| Build | build.mjs --instance=<instance.json> --out=<dir> | 缺模板、越界关联、无效身份、输出覆盖风险 |
| Preview | 固定环境中的实际运行页 | 页面不可访问或资源失败 |
| UXMaster Review | 原版完整入口与同状态对照 | 布局、动作或数据结果不同 |
| Verify | 静态校验、业务测试、严格像素报告 | 必测项未完成或任一失败 |

运行时无 React、Node、CDN 或 fetch。首屏静态，操作后的业务状态更新由原生 JS 完成。无运行时 schema 不代表可以移除搜索、保存、导航等业务事件。
