# Design Draft Handoff Contract v1.0

## Purpose

`design_draft_handoff.json` is the machine contract between `yonbip-ue-goal-insight` and `yonbip-ue-design-draft-generator`. It translates project-level design goals into page-template-neutral draft units. It does not select BIP templates, components, routes, button names, or final feature scope.

## Readiness

- `not_ready`: block page generation.
- `review_input`: allow requirement structuring and exploratory drafts only; preserve every unresolved item.
- `ready_input`: allow BIP template routing and runnable draft generation within the recorded constraints.

The downstream consumer must not silently promote a readiness state.

## Source Responsibilities

1. Goal Insight defines goals, roles, decision jobs, experience constraints, and evidence.
2. PRD defines confirmed fields, operations, permissions, validation, and performance requirements.
3. Business-scene knowledge defines object, flow, and scene semantics.
4. Ticket, competitor, and research sources provide evidence and opportunity signals; they do not independently approve features.
5. Missing or conflicting information remains in `unresolved_items`.

## Draft Unit

Each `draft_units[]` item represents one coherent design carrier need without prescribing the carrier. It includes:

- Source goal IDs and evidence IDs.
- Surface and affected roles.
- Positive page goal and decision jobs.
- Business objects, task steps, flow inputs, information requirements, key states, and exception paths.
- Structured interaction intents.
- Constraints, PRD references, unresolved items, confidence, and readiness.

Split project goals into multiple draft units when surface, role, business object, task flow, or exception responsibility differs. Do not collapse a project-wide goal into one workbench unless the source materials explicitly justify that scope.

## Interaction Intent

Each interaction intent contains:

- `intent_id`
- `purpose`
- `trigger_object`
- `trigger_action`
- `target_information`
- `expected_result`
- `carrier_constraints`
- `metric`
- `evidence_ids`

The trigger and result describe interaction semantics. The downstream template router decides whether the implementation uses a page, link, modal, drawer, tabs, or another BIP-standard carrier.

## Missing Information

Goal Insight must not invent confirmed PRD data. When an object, task step, field, state, exception, surface, permission, or operation is not supported by a source, write a transparent placeholder and add a concrete unresolved item identifying the required source.
