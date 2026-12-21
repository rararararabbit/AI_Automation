import { fileURLToPath, pathToFileURL } from 'node:url';
import { familyFile } from '../../resolve-support.mjs';
import path from 'node:path';

export const root = fileURLToPath(new URL('../', import.meta.url));
const {restorePCDerivedResources,restoreStoredPCVendor,PC_RUNTIME} = await import(pathToFileURL(familyFile('lib/derived-template-resources.mjs')).href);
const installationRoot=path.resolve(root,'../../../..');
if(PC_RUNTIME&&path.join(installationRoot,PC_RUNTIME)===path.resolve(root))await restoreStoredPCVendor?.(installationRoot);
restorePCDerivedResources(root);
export const workspace = path.resolve(root, '..');
export const at = (...parts) => path.join(root, ...parts);
