// Product identity is deliberately separate from Pack ids and historical evidence ids.
// It is the one place that states what newly created prototype-builder records
// are called, while callers may still read predecessor records through legacy-compat.
import path from 'node:path';

export const PRODUCT_ID = 'prototype-builder';
export const PRODUCT_DISPLAY_NAME = '原型构建师';
export const PRODUCT_ENGLISH_NAME = 'prototype-builder';
export const PRODUCT_INVOCATION = '$prototype-builder';
export const PRODUCT_PROTOCOL_PREFIX = `${PRODUCT_ID}.`;
export const PRODUCT_STATE_DIR = `.${PRODUCT_ID}`;

// Order is important: a new run always writes PRODUCT_STATE_DIR, and readers
// probe its immediate predecessor before the older SmartBuilder evidence root.
export const LEGACY_PRODUCT_IDS = Object.freeze(['bip-prototype-builder', 'yondesign', 'smartbuilder']);
export const LEGACY_PROTOCOL_PREFIXES = Object.freeze(['bip-prototype-builder.', 'yondesign.', 'smartbuilder.']);
export const LEGACY_STATE_DIRS = Object.freeze(['.bip-prototype-builder', '.yondesign', '.smartbuilder']);

export const productIdentity = Object.freeze({
  id: PRODUCT_ID,
  displayName: PRODUCT_DISPLAY_NAME,
  englishName: PRODUCT_ENGLISH_NAME,
  invocation: PRODUCT_INVOCATION,
  protocolPrefix: PRODUCT_PROTOCOL_PREFIX,
  stateDirectory: PRODUCT_STATE_DIR,
  legacyIds: LEGACY_PRODUCT_IDS,
  legacyStateDirectories: LEGACY_STATE_DIRS,
});

export function stateDirectoryCandidates(projectDirectory) {
  const root = path.resolve(projectDirectory);
  return [PRODUCT_STATE_DIR, ...LEGACY_STATE_DIRS].map((name, index) => ({
    name,
    directory: path.join(root, name),
    legacy: index > 0,
  }));
}

export function productEnvironmentName(suffix) {
  return `PROTOTYPE_BUILDER_${suffix}`;
}
