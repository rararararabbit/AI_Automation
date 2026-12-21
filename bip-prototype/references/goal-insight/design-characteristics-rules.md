# Design Characteristics Rules v0.1

## Purpose

Design characteristics are the step after accurate target positioning. In machine artifacts the historical field names remain `ue_action_breakdown` and `design_characteristics`, but human-facing reports must use the updated labels below.

## Relationship To Goals

The chain is:

```text
source evidence -> user scenario -> user pain -> task failure -> failure mechanism -> goal candidate -> 设计特性与体验指标 -> 交互表现 -> AI Design input -> validation cases
```

If design characteristics cannot be derived, the target is probably still too vague for AI Design.

## Human Report Naming

- `ue_action_breakdown` is displayed as `设计特性与体验指标`.
- `design_characteristics` is not displayed as abstract labels or as a separate section. It must be translated into concrete `交互表现` inside the relevant `设计特性与体验指标` item.
- Company-facing language may call `设计特性与体验指标` a design action, but the report field name must stay `设计特性与体验指标`.

## Interaction Expression Categories

Human-facing interaction expressions must be concrete, drawable, and interactive, and must be merged into the design feature item. Each goal should contain 2-3 design feature items, choosing the most relevant categories below, with at most one item from each category:

| 类别 | 说明 | 句式模板 |
| --- | --- | --- |
| 信息架构 | 如何组织信息 | 在【页面/模块】，通过【方式】呈现【内容】，用户可【动作】。 |
| 交互模式 | 用户如何操作 | 提供【具体操作】，减少【步骤或认知负担】。 |
| 反馈与解释 | 系统如何告知用户 | 在【节点】，以【形式】展示【原因+责任+下一步】。 |
| 工作流嵌入 | 如何融入任务流 | 将【功能】嵌入【任务流的第N步】，用户无需离开页面即可完成【判断/操作】。 |

Rules:

- Each item should be no more than 50 Chinese characters in the description.
- Use format inside `设计特性与体验指标`: `**{feature_name}**：{feature_description}；交互表现：{category} - {short_title}，{description}。指标预设：{metric}`.
- Do not use abstract labels such as `业务对象状态可见性`, `跨角色协同`, or `业务对象建模` in human-facing interaction expressions.
- Do not copy the same design feature expression across different goals.

## Machine Characteristic Types

- `object_state_visibility`: users need to see object status, ownership, lifecycle, or cross-document state.
- `flow_continuity`: users need continuity across steps, modules, organizations, or systems.
- `exception_recovery`: users need a recoverable path when status, rule, approval, or integration fails.
- `role_collaboration`: multiple roles or organizations need shared responsibility and handoff clarity.
- `rule_explainability`: rule, audit, approval, or intelligent result needs explanation.
- `data_intelligence`: data extraction, matching, recommendation, prediction, or anomaly detection should be reviewed.
- `operation_efficiency`: repeated operations need batch, reuse, automation, or reduced switching.
- `trust_and_control`: users need confirmation, override, audit, permission, or risk control.
- `modeling_input`: the goal depends on business objects, fields, relationships, state transitions, or rules that should feed a modeling-table skill.

## Required Shape

```json
{
  "characteristic_id": "goal_001_dc_001",
  "type": "object_state_visibility",
  "name": "跨组织单据状态可见性",
  "intent": "让用户判断多角贸易链路当前处于哪个组织、单据和责任环节。",
  "design_question": "AI Design 需要表达哪些对象状态和责任边界，才能支持用户完成跨组织交易判断？",
  "source_evidence_ids": ["ticket_001", "prd_001", "kb_001"],
  "validation_status": "review_only"
}
```

## 设计特性与体验指标

Each goal should also contain 2-3 design features with experience metrics. These are not page designs or feature commitments; they are design work units that AI Design can act on.

Required action shape:

```json
{
  "action_id": "goal_001_action_001",
  "action": "建立多角贸易链路状态总览，集中呈现组织路径、关键单据、责任环节和下一步动作。",
  "metric_dimension": "status_judgment_efficiency",
  "preset_metric_value": "目标用户在 1 分钟内判断当前卡点、责任组织和下一步动作。",
  "source_evidence_ids": ["ticket_001", "prd_001", "kb_001"],
  "validation_status": "review_only"
}
```

Recommended metric dimensions:

- `status_judgment_efficiency`: 状态判断效率。
- `responsibility_identification_accuracy`: 责任识别准确率。
- `exception_recovery_completion_rate`: 异常恢复推进率。
- `cross_role_handoff_clarity`: 跨角色交接清晰度。
- `rule_understanding_accuracy`: 规则理解准确率。
- `manual_operation_reduction`: 人工操作减少。
- `traceability_completeness`: 链路可追溯完整度。

Human-facing format:

```markdown
- **链路状态总览** : 在销售订单详情页提供贸易链路时间轴。指标预设：可用性测试中，用户能在1分钟内指出当前卡点责任组织。
```

Quality requirements:

- Feature name: 4-6 Chinese characters when possible, using concrete business/design action language.
- Preset metric: measurable or observable. If no baseline exists, write `待建立基线` plus the expected direction.
- Use compact metric language. Prefer `差异定位时间下降30%以上（无基线时先建立基线）`; avoid `并向上提升`, `向下优化`, or other redundant wording.
- Goal-level validation questions must be testable scenario questions that mention the triggering event, observable UI/system behavior, and expected user action.
- Analysis-stage questions can be retained in the appendix only; do not use them as goal-level validation questions.

## Quality Rules

- Use Chinese for human-facing content.
- Keep `characteristic_id`, `type`, and `validation_status` in stable English.
- Do not use page names, button names, or visual layout as characteristic names.
- A characteristic must be traceable to the same evidence set as its goal candidate.
- If the characteristic mentions data intelligence, include a validation question about data source, data quality, explainability, and user control.
- Every `设计特性与体验指标` must include a metric dimension and a preset metric value. Preset values are hypotheses until product reproduction, user research, analytics, or competitor verification confirms them.
- HTML report styling must keep metric presets in a high-contrast text color, not the primary red accent.
