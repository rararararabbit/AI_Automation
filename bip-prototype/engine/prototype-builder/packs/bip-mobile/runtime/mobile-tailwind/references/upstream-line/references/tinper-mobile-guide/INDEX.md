# Tinper Mobile Guide 1.0.1

本目录来自公司最新 `tinper-mobile-guide@1.0.1`，作为 Tinper-M 移动生成链唯一的组件 API 与 demo 真源。

组件说明不在本索引重复维护，避免与上游技能包产生两份信息。需要组件细节时直接读取 `references/<component>/API.md` 和 `references/<component>/demos/*.md`。

## 使用原则

- 生成业务界面前，必须先完成模板类型和组件类型分析。
- 组件职责能由标准组件承接时，必须读取本目录对应 `API.md` 或 demo 后再实现。
- Base / Pro 组件来源、业务模板映射和禁止替代项只在 `../tinperm-component-standards.md` 维护。
- `package.json` 保留上游技能包名称、版本和描述；不再复制上游 `SKILL.md`，避免引入重复流程和无关激活统计逻辑。
- 不确定组件来源时，在生成前确认清单中标记为“待确认组件”，不得先用外观模拟。

## 查找方式

- 组件 API：`references/<component>/API.md`
- 组件 demo：`references/<component>/demos/*.md`
- Pro 快速开始：`references/quickstart.md`
- 主题、国际化、升级说明：`references/theme.md`、`references/globalization.md`、`references/upgradeinstructions.md`
