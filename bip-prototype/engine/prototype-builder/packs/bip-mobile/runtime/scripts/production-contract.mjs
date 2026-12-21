import {validatePageRelations} from '../mobile-tailwind/scripts/page-relations.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

// This file is the *mobile* production contract: it requires `terminal === 'mobile'` and encodes
// `mobile-list-card` page behaviour, so both it and the page-relations rule above belong to the Mobile
// side. The Web builder used to import `canonical`/`sha256` from here, which dragged those mobile rules
// into every PC build; the PC path defines its own digest helpers now, so nothing on the Web side
// reaches this file.
export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const canonical = value => JSON.stringify(sort(value));
function sort(value) {
  if (Array.isArray(value)) return value.map(sort);
  if (!record(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sort(value[key])]));
}
function requireValue(condition, message) {
  if (!condition) throw new Error(`Production contract: ${message}`);
}
function unique(items, key, label) {
  requireValue(Array.isArray(items), `${label} must be an array`);
  const keys = items.map(item => item?.[key]);
  requireValue(keys.every(value => typeof value === 'string' && value.trim()) && new Set(keys).size === keys.length,
    `${label} require unique nonempty ${key}`);
}
function sourceQuote(item, source) {
  requireValue(typeof item?.sourceQuote === 'string' && item.sourceQuote.trim() && source.includes(item.sourceQuote),
    'source quote is missing or outside the requirement');
}
const overlap = (left, right) => left.includes('*') || right.includes('*') || left.some(value => right.includes(value));

export function validateProductionContract(contract, instance, source, cleaned, capabilities) {
  requireValue(contract.version === 2 && contract.terminal === 'mobile', 'unsupported version or terminal');
  requireValue(Array.isArray(instance.pages) && instance.pages.length, 'instance pages missing');
  requireValue(contract.semanticReview?.status === 'complete' && contract.semanticReview?.method === 'agent',
    'semantic review is incomplete; routing confidence is not approval');
  requireValue(typeof contract.semanticReview.reviewer === 'string' && contract.semanticReview.reviewer.trim(), 'reviewer is required');
  requireValue(Array.isArray(contract.semanticReview.unresolved) && !contract.semanticReview.unresolved.length, 'unresolved requirement rules');
  unique(contract.semanticReview.findings, 'id', 'findings');
  for (const finding of contract.semanticReview.findings) {
    sourceQuote(finding, source);
    requireValue(finding.status === 'resolved' && finding.resolution?.decision?.trim(), `open conflict: ${finding.id}`);
    sourceQuote(finding.resolution, source + '\n' + cleaned);
  }
  unique(contract.pages, 'key', 'pages');
  requireValue(contract.pages.length === instance.pages.length, 'page scope differs from the instance');
  for (const page of contract.pages) {
    sourceQuote(page, source);
    const target = instance.pages.find(item => item.key === page.key);
    requireValue(target && target.mode === page.mode && target.reviewPage === page.reviewPage, `page route differs: ${page.key}`);
    requireValue(canonical(page.definition) === canonical(target), `page definition changed: ${page.key}`);
    unique(page.fieldEvidence, 'key', `${page.key} fields`);
    const fieldKeys = [...new Set([...(target.fields || []).map(item => item.key), ...(target.listFields || []).map(item => item.key),
      ...(target.collections || []).flatMap(collection => (collection.fields || []).map(field => `${collection.key}.${field.key}`))])];
    requireValue(canonical(page.fieldEvidence.map(item => item.key).sort()) === canonical(fieldKeys.sort()), `field coverage differs: ${page.key}`);
    page.fieldEvidence.forEach(item => sourceQuote(item, source + '\n' + cleaned));
    unique(page.actionEvidence, 'key', `${page.key} actions`);
    requireValue(canonical(page.actionEvidence.map(item => item.key).sort()) === canonical((target.requiredActions || []).slice().sort()),
      `action coverage differs: ${page.key}`);
    page.actionEvidence.forEach(item => sourceQuote(item, source + '\n' + cleaned));
    requireValue(Array.isArray(target.requiredActions), `explicit requiredActions missing: ${page.key}`);
    requireValue(Array.isArray(target.fields) && Array.isArray(target.listFields), `explicit field definitions missing: ${page.key}`);
    const modeProfile = capabilities.modes[page.mode];
    requireValue(modeProfile?.generation === true && modeProfile?.behavior === true, `mode is not implemented: ${page.mode}`);
    requireValue(!target.variant || modeProfile.variants?.includes(target.variant), `variant is not implemented: ${target.variant}`);
    const profile=target.variant && target.variant!=='standard'?capabilities.variants?.[target.variant]:modeProfile;
    requireValue(profile?.generation===true && profile?.behavior===true && (!profile.mode || profile.mode===page.mode), `variant runtime is not implemented: ${target.variant}`);
    for (const field of target.fields || []) {
      const supported = capabilities.fields[field.type];
      requireValue(supported?.generation === true && supported?.behavior === true, `field is not implemented: ${field.type}`);
    }
    for (const action of target.requiredActions) requireValue(profile.actions.includes(action), `action is not implemented: ${page.mode}.${action}`);
    if (target.queryMode==='fields') requireValue(!target.requiredActions.some(action=>['sort','filter'].includes(action)), `fields query does not provide standard filter controls: ${page.key}`);
    if (target.requiredOnly) requireValue(profile.actions.includes('required-only') && target.requiredActions.includes('required-only'), `required-only action is not declared: ${page.key}`);
    if (page.mode === 'mobile-list-card') for (const action of target.requiredActions) {
      if (['browse','create','edit','copy'].includes(action)) requireValue(target.detailPage, `action target missing: ${page.key}.${action}`);
      if (['edit','copy','delete'].includes(action)) requireValue(target.actions?.includes(action), `action is not configured: ${page.key}.${action}`);
    }
    requireValue(!target.collections?.length || capabilities.collections.generation && capabilities.collections.behavior,
      'collection runtime is not implemented');
  }
  validatePageRelations(instance.pages);
  unique(contract.semanticReview.rules, 'id', 'rules');
  for (const rule of contract.semanticReview.rules) {
    sourceQuote(rule, source);
    requireValue(['allow','deny'].includes(rule.effect) && typeof rule.action === 'string' && rule.action.trim(), `invalid rule: ${rule.id}`);
    for (const key of ['roles','states']) requireValue(Array.isArray(rule[key]) && rule[key].length && rule[key].every(v => typeof v === 'string' && v.trim()), `missing ${key}: ${rule.id}`);
    requireValue(record(rule.when), `explicit conditions missing: ${rule.id}`);
    requireValue(Object.values(rule.when).every(v => v === null || ['string','number','boolean'].includes(typeof v)), `unresolved condition: ${rule.id}`);
    const page = instance.pages.find(item => item.key === rule.page);
    requireValue(page && (rule.field === '*' || (page.fields || []).some(item => item.key === rule.field)), `unknown rule field: ${rule.id}`);
  }
  const rules = contract.semanticReview.rules;
  for (let i=0; i<rules.length; i++) for (const right of rules.slice(i+1)) {
    const left=rules[i];
    const conditionsOverlap = Object.keys(left.when).every(key => !(key in right.when) || left.when[key] === right.when[key]);
    const sameField=left.field==='*'||right.field==='*'||left.field===right.field;
    requireValue(!(left.page===right.page && sameField && left.action===right.action && left.effect!==right.effect &&
      overlap(left.roles,right.roles) && overlap(left.states,right.states) && conditionsOverlap), `contradictory rules: ${left.id}, ${right.id}`);
  }
  for (const rule of rules) {
    const field=instance.pages.find(page => page.key===rule.page).fields.find(field => field.key===rule.field);
    requireValue(rule.action==='edit' && field && !Object.keys(rule.when).length &&
      canonical(rule.roles) === '["*"]' && canonical(rule.states) === '["*"]' &&
      Boolean(field.readonly)===(rule.effect==='deny'), `rule runtime is not implemented: ${rule.id}`);
  }
  return true;
}

export async function loadProductionContract(file, instance, instanceHash, capabilities) {
  requireValue(typeof file === 'string' && file, 'missing productionContract');
  const location=path.resolve(file), bytes=await fs.readFile(location), contract=JSON.parse(bytes);
  async function material(item, label) {
    requireValue(typeof item?.file === 'string' && item.file && /^[a-f0-9]{64}$/.test(item.sha256 || ''), `${label} source is missing`);
    const text=await fs.readFile(path.resolve(path.dirname(location), item.file), 'utf8');
    requireValue(text.trim() && sha256(text) === item.sha256, `${label} changed`);
    return text;
  }
  const source=await material(contract.requirement,'requirement');
  const cleaned=await material(contract.cleanedRequirement,'cleaned requirement');
  requireValue(contract.instanceSha256 === instanceHash, 'instance changed since review');
  validateProductionContract(contract, instance, source, cleaned, capabilities);
  return {contract, receipt:{version:2, mode:'reviewed-production', semanticStatus:'complete',
    contractSha256:sha256(bytes), requirementSha256:contract.requirement.sha256,
    cleanedRequirementSha256:contract.cleanedRequirement.sha256, instanceSha256:instanceHash,
    capabilitySha256:sha256(canonical(capabilities)), parityStatus:'NOT_RUN'}};
}
