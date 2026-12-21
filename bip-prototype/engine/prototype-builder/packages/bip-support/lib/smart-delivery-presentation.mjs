import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const isSmartDelivery=host=>['smart-delivery','com.yonyou.bridge'].includes(String(host??'').trim().toLowerCase());

export function isSmartDeliveryEnvironment(env=process.env){
  // This host-issued trace marker selects presentation only; it grants no file access.
  return Boolean(env.YONYOU_BRIDGE_TRACE_ID?.trim());
}

export function displayWorkspace(root){
  if(!path.isAbsolute(root)||!fs.statSync(root).isDirectory())throw Error('An explicit absolute display workspace directory is required');
  return fs.realpathSync(root);
}

function inside(root,file){
  const relative=path.relative(root,file);
  return relative!=='' && relative!=='..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative);
}

// A supplied directory limits which files may be linked. The host can resolve an
// absolute file URL even when its own display root is above that directory.
export function workspaceFileLink(root,file,expectedSha,label='离线 HTML 文件（查看或下载）'){
  if(root===undefined||!file)return null;
  const workspace=displayWorkspace(root),absolute=path.resolve(file);
  if(!inside(path.resolve(root),absolute)&&!inside(workspace,absolute))return null;
  const target=fs.realpathSync(absolute);
  if(!inside(workspace,target))return null;
  if(!fs.lstatSync(absolute).isFile()||!fs.statSync(target).isFile()||
    createHash('sha256').update(fs.readFileSync(target)).digest('hex')!==expectedSha)throw Error('Workspace file differs from the bound HTML');
  const href=pathToFileURL(target).href.replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
  // Hosts may auto-link path-looking prose against a different task root.
  // The basename is metadata only; user-facing file references reuse markdown.
  return {name:path.basename(target),path:target,href,markdown:'['+label+']('+href+')',sha256:expectedSha};
}
