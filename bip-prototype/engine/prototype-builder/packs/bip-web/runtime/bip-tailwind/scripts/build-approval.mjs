import fs from 'node:fs/promises';
import path from 'node:path';
import {at} from './paths.mjs';
// The two flowchart state images are not in assets.json, so pre-build dependency checks have to read them
// from here rather than keep a second copy of the list that could drift from what is actually copied.
export const approvalFixedFiles = ['index.html','controls.css','flowchart.html','flowchart.css','flowchart-modal.css','工作流普通环节.svg','工作流普通环节-已挂起.svg'];
export async function buildApproval(out){
  const folder=path.join(out,'assets/approval');await fs.mkdir(folder,{recursive:true});
  await fs.copyFile(at('vendor/tinper-query/69736aa55fcd5b800bfd4e8f8d7911a2.woff2'),path.join(out,'assets/tinper-icons.woff2'));
  for(const file of approvalFixedFiles)await fs.copyFile(at('src/approval',file),path.join(folder,file));
  const assets=JSON.parse(await fs.readFile(at('src/approval/assets.json'),'utf8'));
  for(const file of assets){if(file.includes('..')||path.isAbsolute(file))throw Error('Invalid approval asset');await fs.copyFile(at('src/approval/assets',file),path.join(folder,file));}
}
