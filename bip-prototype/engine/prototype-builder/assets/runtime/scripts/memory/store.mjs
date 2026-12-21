#!/usr/bin/env node
// Compatibility forwarder for the project-memory store, which moved to packages/bip-support/scripts/memory/store.mjs
// with the BIP-family package. It is a library, so a plain re-export is enough - and it resolves the family package
// from the install layout instead of a fixed number of `../`, which is what lets this mount be copied on its own.
export * from '../../../../packages/bip-support/scripts/memory/store.mjs';
