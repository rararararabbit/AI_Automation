# AI Design Input Contract v0.1

## Purpose

AI Design receives a project insight package, not a source report. The input should tell AI Design what business goal, task, constraints, and validation boundaries to serve. It should not ask AI Design to infer goals from raw tickets, PRD paragraphs, or competitor notes.

After goal positioning is accurate, the input must include design characteristics. These characteristics translate goals into designable concerns without prescribing page layout, button names, or feature scope.

## Required AI Design Input

For each eligible goal candidate, provide:

- `goal_id`
- `goal_title`
- `affected_roles`
- `business_scene`
- `business_task`
- `target_outcome`
- `current_failure`
- `failure_mechanism`
- `business_impact`
- `design_characteristics`
- `constraints`
- `object_modeling_inputs`
- `flow_inputs`
- `exception_paths`
- `non_goals`
- `validation_questions`
- `source_evidence_ids`

`target_outcome` must state the positive capability or result. It must not copy `failure_mechanism`.

`object_modeling_inputs`, `flow_inputs`, and `exception_paths` must be non-empty for every eligible goal. Pending-confirmation values must be explicit and mirrored into the design-draft handoff's `unresolved_items`.

`goal_title` must be a positive target overview, not a problem description or pain-point label. Problem wording should be carried by `current_failure`, `failure_mechanism`, or `user_pain_points`, not by the title consumed by AI Design.

## Allowed Content

- Business task and role context.
- Flow and exception path context.
- Object, state, permission, rule, and data constraints.
- Target outcome phrased as user/business capability.
- Design characteristics phrased as capability, behavior, object-state, flow, exception, collaboration, intelligence, or validation concerns.
- Validation questions and evidence gaps.

## Prohibited Content

- Final page structure.
- Required button names.
- Visual style instructions.
- Approved feature scope.
- Claims such as `must build`, `confirmed defect`, or `best solution` without validation.

## Handoff States

- `not_ready`: no AI Design handoff should happen.
- `review_input`: AI Design may be used for exploration after human review.
- `ready_input`: AI Design may generate design options within the stated constraints.

The same state is copied to `design_draft_handoff.json`. Consumers must not silently promote it.
