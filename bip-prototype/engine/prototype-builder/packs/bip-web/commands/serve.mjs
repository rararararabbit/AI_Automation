#!/usr/bin/env node
// BIP Web entry over the capability protocol. Everything product-specific is the spec below; the
// capability behaviour itself is the shared family implementation, so Web and Mobile cannot grow apart in
// how they prove what they ran.
import { serve } from '../../../packages/pack-sdk/index.mjs';
import { createCapabilityHandler } from '../../../packages/bip-support/lib/pack-service.mjs';
import { pack, PACK_DIR } from '../lib/legacy.mjs';

const handler = createCapabilityHandler({
  pack,
  // The legacy planner returns one namespaced table per installed product; this Pack reads its own slice.
  catalogView: table => ({
    entries: Object.entries(table.pcTemplates ?? {}).map(([kind, template]) => ({ id: kind, template, maturity: 'stable' })),
    fieldTypes: table.fieldTypes ?? table.pcFieldTypes ?? null,
    // Controlled layout recipes are part of what this Pack publishes: a design direction may only name a
    // composition that is listed here, and a reviewer can check that from the catalogue alone.
    layoutRecipes: table.layoutRecipes ?? {},
  }),
  // Every mode in `design.executionModes` of this Pack's manifest has been driven through this Pack for real:
  // conform and extend each delivered their own bytes, and the explore direction was refused by this Pack's own
  // build rule. Declaring a mode is therefore evidence, not an aspiration - and a mode left out of that
  // declaration is refused rather than answered. The declaration is read from the manifest, not passed in here,
  // so the listing Core publishes and the answer this Pack gives cannot drift apart.
  hardConstraints: ['字段类型受 legacy PC 白名单限制', '页型只能取本包 catalog 中的模式'],
  verifierLabels: { script: 'verify.sh', static: 'verify.sh' },
});

await serve({ packDir: PACK_DIR, handler });
