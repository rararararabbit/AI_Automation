import crypto from 'node:crypto';
import {businessObjectDocuments} from './mdf-business-object-document.mjs';
import {
  FINDING_CONTROL_PREFIXES, isFindingControlKey,
  reviewMechanicsSchema, inspectReviewMechanics
} from './review-mechanics.mjs';

const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const ordered = value => Array.isArray(value) ? value.map(ordered) :
  object(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value;
const canonical = value => JSON.stringify(ordered(value));

function exactPlanBytes(plan, supplied) {
  if (supplied == null) return {bytes: Buffer.from(canonical(plan)), encoding: 'canonical-json-utf8'};
  if (typeof supplied !== 'string' && !Buffer.isBuffer(supplied) && !(supplied instanceof Uint8Array)) throw new TypeError('planBytes must contain the exact UTF-8 JSON bytes of plan');
  const bytes = Buffer.from(supplied);
  let parsed;
  try { parsed = JSON.parse(bytes.toString('utf8')); } catch { throw new Error('planBytes must be valid JSON matching plan'); }
  if (canonical(parsed) !== canonical(plan)) throw new Error('planBytes do not match the provided plan');
  return {bytes, encoding: 'supplied-exact-utf8'};
}

// Describe IDs already returned by the real registry. This function never
// generates control IDs from plan labels, column names or guessed namespaces.
function describeControl(id, projection) {
  const separator = id.indexOf(':'), kind = id.slice(0, separator), name = id.slice(separator + 1);
  const dot = name.indexOf('.'), pageKey = dot === -1 ? name : name.slice(0, dot);
  const page = projection.instance.pages.find(item => item.key === pageKey);
  const model = projection.models.find(item => item.key === pageKey);
  const base = {id, kind, page: page?.key ?? null, label: null, surface: kind, evidence: 'STRUCTURAL_IDENTITY_ONLY'};
  if (kind === 'page') return {...base, label: page?.title ?? name, surface: 'page'};
  if (kind === 'field' && page) {
    const fieldName = name.slice(page.key.length + 1);
    for (const group of page.config.groups || []) {
      const field = (group.fields || []).find(item => item.key === fieldName);
      if (field) return {...base, label: field.label, surface: 'header', group: group.key, field: field.key, type: field.type, control: field.control ?? null, ...(field.reference ? {reference: structuredClone(field.reference)} : {}), ...(field.temporal ? {temporal: structuredClone(field.temporal)} : {})};
    }
    const main = page.config.tables?.['main-table']?.columns?.find(item => item.key === fieldName);
    if (main) return {...base, label: main.label, surface: 'main-table', field: main.key, type: main.type, ...(main.control ? {control: main.control} : {}), ...(main.reference ? {reference: structuredClone(main.reference)} : {}), ...(main.temporal ? {temporal: structuredClone(main.temporal)} : {})};
    for (const [tableKey, table] of Object.entries(page.config.tables || {})) {
      const tablePrefix = tableKey + '.';
      if (!fieldName.startsWith(tablePrefix)) continue;
      const field = (table.columns || []).find(item => item.key === fieldName.slice(tablePrefix.length));
      if (field) return {...base, label: field.label, surface: tableKey, field: field.key, type: field.type, control: field.control ?? null, ...(field.reference ? {reference: structuredClone(field.reference)} : {}), ...(field.temporal ? {temporal: structuredClone(field.temporal)} : {})};
    }
    if (page.config.dashboard) {
      const split = fieldName.indexOf('.'), dataset = fieldName.slice(0, split), key = fieldName.slice(split + 1);
      if (split > 0 && Object.hasOwn(page.config.dashboard.sources?.[dataset] || {}, key)) {
        const field = projection.normalizedPlan.entities?.[dataset]?.fields?.find(item => item.key === key);
        return {...base, label: field?.label ?? key, surface: 'dataset:' + dataset, field: key, type: page.config.dashboard.sources[dataset][key]};
      }
    }
    return {...base, label: fieldName, surface: 'field-metadata-unavailable'};
  }
  if (kind === 'action' && page) {
    const action = name.slice(page.key.length + 1);
    const toolbar = model?.toolbar?.actions;
    const item = Array.isArray(toolbar) ? toolbar.find(value => value?.key === action) : null;
    return {...base, label: item?.text ?? item?.label ?? action, surface: 'declared-action', action};
  }
  if (kind === 'display' && page) return {...base, label: name.slice(page.key.length + 1), surface: name.slice(page.key.length + 1)};
  return {...base, label: name, ...(page ? {} : {entityOrScope: name})};
}

// Reuse the already computed production projection; never edit or approve the draft.
function projectedReadiness(projection, plan, source) {
  if (projection.status !== 'AVAILABLE_UNREVIEWED') return {status:'UNAVAILABLE', approval:'NOT_ASSESSED', reason:projection.reason};
  if (Object.keys(projection.instance.datasets).some(key => !object(plan.entities?.[key]))) return {status:'UNAVAILABLE', approval:'NOT_ASSESSED', reason:'Projected dataset has no current plan entity'};
  const datasets = Object.fromEntries(Object.entries(projection.instance.datasets).map(([key, data]) => {
    const audit = projection.demoSnapshots.find(item => item.entity === key), entity = plan.entities[key];
    const provided = Object.hasOwn(entity, 'records'), matches = provided && canonical(entity.records) === canonical(data.records);
    return [key, {origin:provided ? 'provided' : audit?.source || 'projection',
      recordCount:data.records.length, recordsSha256:sha(canonical(data.records)),
      ...(provided ? {recordsSource:{kind:'current-plan-entity', entity:key, property:'records', sha256:sha(canonical(entity.records)), matchesProjection:matches},
        ...(!matches ? {recordsPreview:structuredClone(data.records.slice(0, 3)), previewTruncated:data.records.length > 3} : {})} : {records:structuredClone(data.records)}),
      newRecordDetails:structuredClone(data.defaultDetails || {}),
      ...(audit ? {source:structuredClone(audit)} : {})}];
  }));
  let businessObjectRequirements;
  try {
    const documents = businessObjectDocuments({terminal:'pc', instance:projection.instance, source});
    businessObjectRequirements = {status:!documents.length ? 'NOT_APPLICABLE' : documents.some(item => item.status === 'NEEDS_REVIEW') ? 'NEEDS_REVIEW' : 'READY',
      objects:documents.map(({dataset, name, status, issues}) => ({dataset, name, status, issues}))};
  } catch (error) {
    businessObjectRequirements = {status:'INVALID', issues:[error.message], objects:[]};
  }
  return {status:'AVAILABLE_UNREVIEWED', approval:'NOT_ASSESSED', datasets,
    pageRecordDefaults:Object.fromEntries(projection.instance.pages.filter(page => object(page.config) && Object.hasOwn(page.config, 'recordDefaults')).map(page => [page.key, structuredClone(page.config.recordDefaults)])),
    businessObjectRequirements,
    limits:'Projected data and MDF diagnostics only; no semantic approval, source-coverage verdict, written document or browser acceptance.'};
}

/**
 * Produce unsigned, read-only review guidance for the exact current inputs.
 * File creation, path resolution and overwrite protection belong to the CLI.
 * No semantic status, finding, scope declaration or review author is filled in.
 */
export async function buildReviewGuide({
  plan, source, cleaned = source, planFile, planBytes, requirementFile
} = {}) {
  if (!object(plan)) throw new TypeError('review guide requires a plan object');
  if (typeof source !== 'string' || typeof cleaned !== 'string') throw new TypeError('review guide requires original source and cleaned text strings');
  if (planFile != null && typeof planFile !== 'string') throw new TypeError('planFile must be a string');
  if (requirementFile != null && typeof requirementFile !== 'string') throw new TypeError('requirementFile must be a string');
  const input = exactPlanBytes(plan, planBytes);
  // Dynamic import avoids a core -> mechanics -> guide -> core evaluation cycle.
  const {projectUnsignedReviewPlan} = await import('../scripts/requirement-plan.mjs');
  let projection;
  try {
    projection = await projectUnsignedReviewPlan({plan, source, cleaned, requirementFile});
    if (projection.status === 'AVAILABLE_UNREVIEWED' &&
      (!Array.isArray(projection.registry) || projection.registry.some(key => typeof key !== 'string'))) {
      throw new Error('Shared projection did not return an actual string control registry');
    }
  } catch (error) {
    projection = {status: 'UNAVAILABLE', approval: 'NOT_ASSESSED', reason: error.message};
  }
  const available = projection.status === 'AVAILABLE_UNREVIEWED';
  const registry = available ? [...new Set(projection.registry)].sort() : null;
  const controlIds = available ? registry.filter(isFindingControlKey) : null;
  const schema = reviewMechanicsSchema({controlKeys: registry});
  const mechanics = inspectReviewMechanics({review: plan.semanticReview, source, cleaned, controlKeys: registry});
  const unresolved = Array.isArray(plan.semanticReview?.unresolved) ? structuredClone(plan.semanticReview.unresolved) : [];
  const skeletonPending = unresolved.length ? structuredClone(unresolved) :
    ['The actual agent must independently review the current original requirement, scope, fields, data and behavior.'];
  return {
    schemaVersion: 'prototype-builder.review-guide/v1',
    status: available ? 'UNSIGNED_REVIEW_GUIDANCE' : 'GUIDANCE_UNAVAILABLE',
    approval: 'NOT_ASSESSED',
    semanticReviewRequired: true,
    controlRegistryStatus: available ? 'STRUCTURALLY_RESOLVED_UNBUILT' : 'UNAVAILABLE',
    binding: {
      planFile: planFile ?? null, planSha256: sha(input.bytes), planHashEncoding: input.encoding,
      requirementFile: requirementFile ?? null, requirementSha256: sha(source),
      cleanedRequirementSha256: sha(cleaned), terminal: plan.terminal ?? null,
      projectionSha256: available ? sha(canonical(projection.instance)) : null,
      registrySha256: registry ? sha(canonical(registry)) : null,
      findingControlIdsSha256: controlIds ? sha(canonical(controlIds)) : null,
      schemaSha256: sha(canonical(schema)), digestEncoding: 'canonical-json-utf8-except-exact-inputs'
    },
    projection: {
      status: projection.status, approval: 'NOT_ASSESSED',
      method: projection.projection ?? null, reason: projection.reason ?? null,
      warnings: projection.warnings || []
    },
    readiness: projectedReadiness(projection, plan, source),
    ...(projection.sourceBindingSuggestions?{sourceBindingSuggestions:structuredClone(projection.sourceBindingSuggestions)}:{}),
    inputReviewStatus: plan.semanticReview?.status ?? null,
    originalPending: unresolved,
    semanticReviewSkeleton: {
      status: 'pending', method: 'agent', reviewer: '', findings: [], rules: [], unresolved: skeletonPending
    },
    findingTemplate: {
      id: '', sourceQuote: '', status: 'pending', deliveredBy: [],
      resolution: {decision: '', sourceQuote: ''}
    },
    templateNotice: 'This is an incomplete guide-only skeleton. Complete it only after independent semantic review; it cannot pass production as generated.',
    completedReviewSchema: schema,
    allowedFindingPrefixes: [...FINDING_CONTROL_PREFIXES],
    availableControlIds: controlIds,
    actionScopeSurfaces: available ? structuredClone(projection.actionScopeSurfaces) : null,
    controls: available ? controlIds.map(id => describeControl(id, projection)) : [],
    registryKeysNotAllowedInFinding: registry ? registry.filter(key => !isFindingControlKey(key)) : [],
    mechanicalDiagnostics: mechanics.diagnostics,
    mechanics: {
      valid: mechanics.valid, registryAvailable: mechanics.registryAvailable,
      controlMembership: mechanics.controlMembership, approval: 'NOT_ASSESSED'
    },
    limits: [
      'actionScopeSurfaces uses toolbar for available system document header actions and footer for available editor footer actions. Record-state guards still apply; custom toolbar actions require separate support.',
      'Control identity, schema validity and exact quotations do not establish semantic correctness or operation acceptance.',
      'The guide does not edit the input plan, clear pending scope, select flow delivery, create a contract or sign FULL.',
      'Rebuild this guide after changing the original source, plan or runtime registry.',
      'Unsupported or structurally invalid projections have no available control-ID list; do not guess page-level ownership.'
    ]
  };
}
