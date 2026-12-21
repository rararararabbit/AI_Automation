// This runtime closure is package-owned so an unpacked BIP install does not borrow aggregate assets.
import { canonical, isObject, requireValue, sha256, validId } from './common.mjs';

const SOURCE_KINDS = new Set(['original', 'cleaned', 'interpretation', 'authored']);
const REVIEW = new Set(['grounded', 'interpretation', 'unresolved', 'not-applicable']);
const TARGET_STATES = new Set(['resolved', 'planned', 'unmapped', 'not-applicable', 'missing', 'stale', 'unsupported-manifest']);
const SHA256 = /^[a-f0-9]{64}$/;

function validatePageGraph(input) {
  if (input === undefined) return;
  requireValue(isObject(input) && input.schemaVersion === 1 && input.kind === 'business-flow-page-graph', 'pageGraph v1 required');
  requireValue(['pc', 'mobile'].includes(input.platform) && typeof input.frame === 'string' && input.frame, 'pageGraph platform/frame invalid');
  for (const key of ['planSha256', 'pageMapSha256', 'templateBaselineSha256', 'deliveryManifestSha256']) requireValue(SHA256.test(input[key] || ''), `pageGraph ${key} invalid`);
}

export function validateBindings(input) {
  requireValue(isObject(input) && input.schemaVersion === 1 && input.kind === 'bindings', 'bindings v1 required');
  requireValue(validId(input.diagramId) && validId(input.baseRevision), 'bindings diagramId/baseRevision invalid');
  requireValue(Number.isInteger(input.metadataVersion) && input.metadataVersion > 0, 'metadataVersion invalid');
  requireValue(Array.isArray(input.nodes), 'bindings.nodes must be an array');
  const seen = new Set();
  for (const node of input.nodes) {
    requireValue(isObject(node) && validId(node.pageId) && validId(node.cellId), 'node pageId/cellId invalid');
    const key = `${node.pageId}\0${node.cellId}`;
    requireValue(!seen.has(key), `duplicate node binding ${node.pageId}/${node.cellId}`);
    seen.add(key);
    requireValue(REVIEW.has(node.reviewStatus), `invalid reviewStatus for ${node.cellId}`);
    requireValue(Array.isArray(node.targets || []), `node.targets must be an array for ${node.cellId}`);
    for (const target of node.targets || []) {
      requireValue(isObject(target) && validId(target.prototypeId) && ['pc', 'mobile'].includes(target.terminal) && validId(target.pageKey), `invalid target for ${node.cellId}`);
      requireValue(target.availability === undefined || ['expected', 'planned'].includes(target.availability), `invalid target availability for ${node.cellId}`);
      if (target.label !== undefined) requireValue(typeof target.label === 'string' && target.label.trim(), `invalid target label for ${node.cellId}`);
      if (target.description !== undefined) requireValue(typeof target.description === 'string' && target.description.trim(), `invalid target description for ${node.cellId}`);
      if (target.purpose !== undefined) requireValue(validId(target.purpose), `invalid target purpose for ${node.cellId}`);
      if (target.primary !== undefined) requireValue(typeof target.primary === 'boolean', `invalid target primary flag for ${node.cellId}`);
      if (target.tab !== undefined && target.tab !== null) requireValue(isObject(target.tab) && validId(target.tab.key) && typeof target.tab.title === 'string' && target.tab.title.trim(), `invalid target tab for ${node.cellId}`);
      if (target.quickApp !== undefined && target.quickApp !== null) requireValue(isObject(target.quickApp) && validId(target.quickApp.target) && typeof target.quickApp.title === 'string' && target.quickApp.title.trim(), `invalid target quickApp for ${node.cellId}`);
    }
    requireValue((node.targets || []).filter(target => target.primary).length <= 1, `multiple primary targets for ${node.cellId}`);
    if (node.reviewStatus === 'not-applicable') requireValue((node.targets || []).length === 0 && typeof node.reason === 'string' && node.reason.trim(), `not-applicable node needs reason: ${node.cellId}`);
  }
  validatePageGraph(input.pageGraph);
  requireValue(Array.isArray(input.sourceInputs || []), 'sourceInputs must be an array');
  for (const source of input.sourceInputs || []) {
    requireValue(isObject(source) && validId(source.id) && SOURCE_KINDS.has(source.kind) && /^[a-f0-9]{64}$/.test(source.sha256 || ''), `invalid source input ${source?.id || ''}`);
    if (source.sourceQuote !== undefined) requireValue(typeof source.sourceQuote === 'string' && source.sourceQuote.trim(), `empty sourceQuote ${source.id}`);
  }
  return structuredClone(input);
}

export function publicBindings(bindings, retain) {
  const value = structuredClone(bindings);
  value.sourceInputs = value.sourceInputs.map(source => retain === 'private' ? source : ({ id: source.id, kind: source.kind, sha256: source.sha256, locator: source.locator, historicalQuoteAudit: 'NOT_VERIFIABLE' }));
  delete value.privateEvidence;
  return value;
}

export function validateNavigation(input) {
  requireValue(isObject(input) && input.schemaVersion === 1 && input.kind === 'navigation', 'navigation v1 required');
  requireValue(validId(input.navigationId) && validId(input.diagramId), 'navigation identity invalid');
  requireValue(/^[a-f0-9]{64}$/.test(input.sourceManifestSha256 || '') && /^[a-f0-9]{64}$/.test(input.bindingsSha256 || ''), 'navigation source digests invalid');
  requireValue(Array.isArray(input.prototypes) && Array.isArray(input.nodes), 'navigation prototypes/nodes required');
  const prototypes = new Set();
  const roots = new Set();
  for (const item of input.prototypes) {
    requireValue(validId(item.prototypeId) && ['pc', 'mobile'].includes(item.terminal), 'prototype identity invalid');
    requireValue(!prototypes.has(item.prototypeId), `duplicate prototype ${item.prototypeId}`);
    requireValue(typeof item.relativeRoot === 'string' && item.relativeRoot === `prototypes/${item.prototypeId}`, `invalid prototype root ${item.prototypeId}`);
    requireValue(!roots.has(item.relativeRoot), `duplicate prototype root ${item.relativeRoot}`);
    requireValue(/^[a-f0-9]{64}$/.test(item.manifestSha256 || ''), `prototype digest invalid ${item.prototypeId}`);
    prototypes.add(item.prototypeId); roots.add(item.relativeRoot);
  }
  for (const node of input.nodes) {
    requireValue(validId(node.pageId) && validId(node.cellId) && TARGET_STATES.has(node.status), 'navigation node invalid');
    requireValue(Array.isArray(node.targets), `navigation node targets required: ${node.cellId}`);
    for (const target of node.targets) {
      requireValue(TARGET_STATES.has(target.status), `invalid navigation target state: ${node.cellId}`);
      if (target.status === 'resolved') {
        requireValue(prototypes.has(target.prototypeId), `unknown resolved navigation prototype: ${target.prototypeId}`);
        requireValue(typeof target.href === 'string' && target.href.startsWith(`prototypes/${target.prototypeId}/`), `resolved target href invalid: ${node.cellId}`);
      }
      else requireValue(!target.href, `unresolved target must not have href: ${node.cellId}`);
    }
  }
  return structuredClone(input);
}

export function contentId(prefix, value) { return `${prefix}-${sha256(canonical(value)).slice(0, 16)}`; }
