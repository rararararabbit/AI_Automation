// Compatibility forwarder: the browser acceptance layer now ships as the BIP-family package
// `packages/bip-support/browser`, a declared install dependency rather than a repository layout
// assumption. Old paths keep importing working; the implementation lives in one place.
export * from '../../../../packages/bip-support/browser/judgements.mjs';
