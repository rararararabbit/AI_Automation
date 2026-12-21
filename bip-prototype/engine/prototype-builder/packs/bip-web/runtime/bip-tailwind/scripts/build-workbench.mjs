import fs from 'node:fs/promises';
import path from 'node:path';
import {at} from './paths.mjs';
export async function buildWorkbenchAssets(out){
  const assets=JSON.parse(await fs.readFile(at('src/workbench/assets.json'),'utf8'));
  for(const asset of assets){const target=path.resolve(out,asset.target);if(!target.startsWith(out+path.sep))throw Error('Invalid workbench asset path');await fs.mkdir(path.dirname(target),{recursive:true});await fs.copyFile(at(asset.source),target);}
}
