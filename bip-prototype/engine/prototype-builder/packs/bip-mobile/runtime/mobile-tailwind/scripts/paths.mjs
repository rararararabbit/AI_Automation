import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { familyFile } from '../../resolve-support.mjs';

export const root = fileURLToPath(new URL('../', import.meta.url));
// Direct builds and external staged builds share the installed adapter's exact
// missing-resource recovery, before any template, cache or baseline is consumed.
const {restoreMobileDerivedResources} = await import(pathToFileURL(familyFile('lib/derived-template-resources.mjs')).href);
restoreMobileDerivedResources(root);
export const workspace = path.resolve(root, '../../../..');
export const at = (...parts) => path.join(root, ...parts);
