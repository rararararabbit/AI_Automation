// Shared mechanical contract for agent-authored reviews. These checks establish
// shape, exact quotation and control identity only; they never approve semantics.
export const FINDING_CONTROL_PREFIXES = Object.freeze([
  'page', 'field', 'action', 'dialog', 'alert', 'display', 'lifecycle', 'audit', 'create-source', 'shell'
]);
const prefixPattern = '^(?:' + FINDING_CONTROL_PREFIXES.join('|') + '):';
const prefix = new RegExp(prefixPattern);
export const isFindingControlKey = value => typeof value === 'string' && prefix.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && Boolean(value.trim());

function registryData(value) {
  if (value == null) return {available: false, valid: true, keys: []};
  const items = Array.isArray(value) ? value : value instanceof Set ? [...value] : null;
  if (!items || items.some(item => typeof item !== 'string')) return {available: false, valid: false, keys: []};
  return {available: true, valid: true, keys: [...new Set(items)].sort()};
}

export function reviewMechanicsSchema({controlKeys = null, requireDeliveredBy = true} = {}) {
  const registry = registryData(controlKeys);
  if (!registry.valid) throw new TypeError('controlKeys must be an array or Set of actual string control keys');
  const available = registry.keys.filter(isFindingControlKey);
  const keySchema = registry.available ? (available.length ? {type: 'string', enum: available} : false) :
    {type: 'string', pattern: prefixPattern};
  const text = () => ({type: 'string', minLength: 1, pattern: '\\S'});
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Completed PC agent review mechanical shape; not semantic approval',
    type: 'object',
    required: ['status', 'method', 'reviewer', 'findings', 'rules', 'unresolved'],
    properties: {
      status: {const: 'complete'}, method: {const: 'agent'}, reviewer: text(),
      findings: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'sourceQuote', 'status', 'resolution', ...(requireDeliveredBy ? ['deliveredBy'] : [])],
          properties: {
            id: text(), sourceQuote: text(), status: {const: 'resolved'},
            deliveredBy: {type: 'array', minItems: 1, items: keySchema},
            resolution: {
              type: 'object', required: ['decision', 'sourceQuote'],
              properties: {decision: text(), sourceQuote: text()}
            }
          }
        }
      },
      rules: {type: 'array', maxItems: 0},
      unresolved: {type: 'array', maxItems: 0}
    },
    'x-controlRegistryAvailable': registry.available,
    'x-additionalChecks': [
      'Finding IDs are unique nonempty strings.',
      'Finding sourceQuote is copied verbatim from the current original source.',
      'Resolution sourceQuote is copied verbatim from the original source or current cleaned text.',
      'deliveredBy is a sibling of resolution, not a property inside resolution.',
      'Control identity, quoted text and this schema do not establish semantic correctness or operation acceptance.'
    ]
  };
}

/**
 * Collect all mechanical failures without changing the caller's review.
 * requireDeliveredBy=false retains the non-STRICT legacy presence/membership path.
 * validateControlPrefixes=false retains direct PC-contract registry semantics;
 * the public plan/guide path continues to enforce the original eight prefixes.
 */
export function inspectReviewMechanics({
  review, source, cleaned = source, controlKeys = null,
  requireDeliveredBy = true, validateControlPrefixes = true
} = {}) {
  const diagnostics = [];
  const add = (code, path, message, details = {}, severity = 'error') =>
    diagnostics.push({code, path, message, severity, ...details});
  const registry = registryData(controlKeys), actual = new Set(registry.keys);
  if (!registry.valid) add('CONTROL_REGISTRY_INVALID', 'controlKeys', 'Actual control registry must be an array or Set of string keys');
  if (typeof source !== 'string') add('SOURCE_UNAVAILABLE', 'source', 'Original source text is required to verify evidence quotes');
  if (typeof cleaned !== 'string') add('CLEANED_SOURCE_UNAVAILABLE', 'cleaned', 'Cleaned source text must be a string');
  const original = typeof source === 'string' ? source : '';
  const resolutionText = original + '\n' + (typeof cleaned === 'string' ? cleaned : '');
  if (!object(review) || review.status !== 'complete' || review.method !== 'agent' || !nonempty(review.reviewer)) {
    add('REVIEW_NOT_COMPLETE', 'semanticReview', 'Agent semantic review required');
  }
  if (!Array.isArray(review?.unresolved) || review.unresolved.length) {
    add('UNRESOLVED_REQUIREMENT', 'semanticReview.unresolved', 'Unresolved requirement');
  }
  if (!Array.isArray(review?.findings)) {
    add('FINDINGS_ARRAY_REQUIRED', 'semanticReview.findings', 'findings must be an array');
  }
  const seen = new Set();
  for (const [index, entry] of (Array.isArray(review?.findings) ? review.findings : []).entries()) {
    const at = 'semanticReview.findings[' + index + ']', item = object(entry) ? entry : {};
    const id = nonempty(item.id) ? item.id : String(index);
    if (!nonempty(item.id)) add('FINDING_ID_REQUIRED', at + '.id', 'findings keys must be unique identifiers: nonempty finding id required');
    else if (seen.has(item.id)) add('FINDING_ID_DUPLICATE', at + '.id', 'findings keys must be unique identifiers: duplicate ' + item.id);
    else seen.add(item.id);
    if (!nonempty(item.sourceQuote) || !original.includes(item.sourceQuote)) {
      add('FINDING_SOURCE_QUOTE_MISSING', at + '.sourceQuote', 'Evidence quote missing from requirements: semanticReview.findings.' + id + '；请从需求原文逐字复制该处引文，不要改写或补造');
    }
    if (item.status !== 'resolved') add('FINDING_NOT_RESOLVED', at + '.status', 'Unresolved finding: ' + id);
    const resolution = object(item.resolution) ? item.resolution : {};
    if (!nonempty(resolution.decision)) add('RESOLUTION_DECISION_MISSING', at + '.resolution.decision', 'Unresolved finding: ' + id + ' (resolution.decision required)');
    if (!nonempty(resolution.sourceQuote) || !resolutionText.includes(resolution.sourceQuote)) {
      add('RESOLUTION_SOURCE_QUOTE_MISSING', at + '.resolution.sourceQuote', 'Evidence quote missing from requirements: semanticReview.findings.' + id + '.resolution；请从需求原文逐字复制该处引文，不要改写或补造');
    }
    const declared = item.deliveredBy != null, array = Array.isArray(item.deliveredBy);
    const requiredNow = requireDeliveredBy && item.status === 'resolved';
    if (requiredNow && (!array || !item.deliveredBy.length)) {
      add('FINDING_DELIVERED_BY_MISSING', at + '.deliveredBy', 'Finding ' + id + ' is marked resolved under requirement audit, so it must name the controls that deliver it (deliveredBy)');
    } else if ((validateControlPrefixes || requiredNow) && declared && (!array || !item.deliveredBy.length)) {
      add('FINDING_DELIVERED_BY_INVALID', at + '.deliveredBy', 'semanticReview.findings[].deliveredBy must name at least one control key: ' + id);
    }
    if (!declared && Object.hasOwn(resolution, 'deliveredBy')) {
      add('DELIVERED_BY_WRONG_LOCATION', at + '.resolution.deliveredBy', 'Finding ' + id + ' must put deliveredBy beside resolution; resolution.deliveredBy does not name finding controls', {}, requireDeliveredBy ? 'error' : 'warning');
    }
    for (const [keyIndex, key] of (array ? item.deliveredBy : []).entries()) {
      const keyPath = at + '.deliveredBy[' + keyIndex + ']';
      if (validateControlPrefixes && !isFindingControlKey(key)) {
        add('PREFIX_NOT_ACCEPTED', keyPath, 'deliveredBy entries must be control keys (page:/field:/action:/display:/lifecycle:/audit:/create-source:/shell/): ' + id, {key, existsInRegistry: registry.available && actual.has(key)});
      } else if (requiredNow && registry.available && !actual.has(key)) {
        add('CONTROL_NOT_PRESENT', keyPath, 'Finding ' + id + ' names controls that are not delivered: ' + String(key), {key});
      }
    }
  }
  if (!Array.isArray(review?.rules)) add('RULES_ARRAY_REQUIRED', 'semanticReview.rules', 'semanticReview.rules must be an array; use [] when no conditional permission rules are required');
  else if (review.rules.length) add('CONDITIONAL_RULES_UNSUPPORTED', 'semanticReview.rules', 'Conditional permission rules are not implemented for PC production');
  return {
    valid: !diagnostics.some(item => item.severity === 'error'),
    diagnostics,
    registryAvailable: registry.available,
    controlMembership: requireDeliveredBy ? (registry.available ? 'CHECKED_AGAINST_REGISTRY' : 'NOT_CHECKED') : 'LEGACY_NOT_REQUIRED',
    approval: 'NOT_ASSESSED'
  };
}
