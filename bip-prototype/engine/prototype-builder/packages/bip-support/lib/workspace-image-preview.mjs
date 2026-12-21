import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {displayWorkspace,workspaceFileLink} from './smart-delivery-presentation.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function need(ok,message){if(!ok)throw Error(message);}
function within(root,file){
  const relative=path.relative(root,file);
  return relative!=='' && relative!=='..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative);
}
function imageType(file,bytes){
  const ext=path.extname(file).toLowerCase();
  if(ext==='.png' && bytes.length>=33 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) &&
      bytes.toString('ascii',12,16)==='IHDR' && bytes.readUInt32BE(16)>0 && bytes.readUInt32BE(20)>0 &&
      bytes.toString('ascii',bytes.length-8,bytes.length-4)==='IEND')return 'image/png';
  if(['.jpg','.jpeg'].includes(ext) && bytes.length>=4 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255 &&
      bytes[bytes.length-2]===255 && bytes[bytes.length-1]===217)return 'image/jpeg';
  if(ext==='.webp' && bytes.length>=16 && bytes.toString('ascii',0,4)==='RIFF' &&
      bytes.toString('ascii',8,12)==='WEBP' && bytes.readUInt32LE(4)===bytes.length-8)return 'image/webp';
  throw Error('A complete PNG, JPEG or WebP screenshot with its matching file extension is required');
}
function readSource(source){
  const stat=fs.lstatSync(source);need(stat.isFile()&&!stat.isSymbolicLink(),'Image source must be a regular non-symlink file');
  const fd=fs.openSync(source,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0));
  try{
    const before=fs.fstatSync(fd,{bigint:true});need(before.isFile(),'Image source must be a regular file');
    const bytes=fs.readFileSync(fd),after=fs.fstatSync(fd,{bigint:true});
    need(before.ino===after.ino && before.size===after.size && before.mtimeNs===after.mtimeNs &&
      before.ctimeNs===after.ctimeNs && after.size===BigInt(bytes.length),'Image source changed while being read');
    return bytes;
  }finally{fs.closeSync(fd);}
}
function destination(root,workspace,out){
  need(typeof out==='string'&&path.isAbsolute(out),'An explicit absolute --out file inside the displayed workspace is required for an external image');
  const absolute=path.resolve(out),declared=path.resolve(root);
  const base=within(declared,absolute)?declared:within(workspace,absolute)?workspace:null;
  need(base,'Image destination is outside the displayed workspace');
  const parts=path.relative(base,absolute).split(path.sep);let parent=workspace;
  for(const part of parts.slice(0,-1)){
    const next=path.join(parent,part);
    let stat;try{stat=fs.lstatSync(next);}catch(error){if(error.code!=='ENOENT')throw error;fs.mkdirSync(next,{mode:0o700});stat=fs.lstatSync(next);}
    const real=fs.realpathSync(next);
    need((real===workspace||within(workspace,real)) && fs.statSync(real).isDirectory(),'Image destination parent escapes the displayed workspace or is not a directory');
    parent=real;
  }
  const target=path.join(parent,parts.at(-1));
  need(within(workspace,target),'Image destination is outside the displayed workspace');
  return target;
}

/** Stage bytes for a host viewer. The caller supplies the actual displayed root;
 * filesystem containment does not prove which workspace the host currently shows. */
export function stageWorkspaceImage({source,workspaceRoot,out}={}){
  need(typeof workspaceRoot==='string'&&path.isAbsolute(workspaceRoot),'The client displayed workspace root is required; shell cwd is not a substitute');
  const workspace=displayWorkspace(workspaceRoot);
  need(typeof source==='string'&&path.isAbsolute(source),'An explicit absolute image source is required');
  const absolute=path.resolve(source),bytes=readSource(absolute),mimeType=imageType(absolute,bytes),digest=sha(bytes);
  const originalLink=workspaceFileLink(workspaceRoot,absolute,digest,'查看截图');
  need(out!==undefined || originalLink,'Image is outside the displayed workspace; supply --out inside that workspace before viewing it');
  const target=out===undefined?originalLink.path:destination(workspaceRoot,workspace,out);
  need(imageType(target,bytes)===mimeType,'Image destination extension must match the source image');
  let disposition='REUSED';
  let stat;try{stat=fs.lstatSync(target);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(stat){
    need(stat.isFile()&&!stat.isSymbolicLink(),'Image destination must be a regular non-symlink file');
    need(sha(fs.readFileSync(target))===digest,'Image destination contains different bytes; choose a new output file');
  }else{
    const fd=fs.openSync(target,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|(fs.constants.O_NOFOLLOW??0),0o600);
    try{fs.writeFileSync(fd,bytes);}finally{fs.closeSync(fd);}
    disposition='COPIED';
  }
  const link=workspaceFileLink(workspaceRoot,target,digest,'查看截图');
  need(link,'Staged image is outside the displayed workspace');
  // The host checks its displayed lexical root before opening a file. Preserve
  // that spelling (for example /tmp rather than /private/tmp) after byte checks.
  const declaredWorkspace=path.resolve(workspaceRoot);
  const viewImagePath=path.join(declaredWorkspace,path.relative(workspace,link.path));
  need(within(declaredWorkspace,viewImagePath)&&fs.realpathSync(viewImagePath)===link.path,
    'Image display path no longer resolves to the verified workspace target');
  const href=pathToFileURL(viewImagePath).href.replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
  const image={...link,path:viewImagePath,realpath:link.path,href,markdown:'[查看截图]('+href+')',mimeType,bytes:bytes.length};
  return {schemaVersion:'prototype-builder.workspace-image-preview/v1',status:'READY_TO_VIEW',disposition,
    displayWorkspace:declaredWorkspace,workspaceRealPath:workspace,workspaceBasis:'CALLER_OBSERVED_CLIENT_DISPLAY_ROOT',
    provenance:{source:{path:absolute,realpath:fs.realpathSync(absolute),sha256:digest,bytes:bytes.length},sourceRole:'PROVENANCE_ONLY'},
    image,viewImagePath,markdownImage:'!'+image.markdown,
    visibility:'UNCONFIRMED',nativeAcceptance:'NOT_RUN',
    nextAction:'Use viewImagePath with the available host image-viewing tool, or markdownImage in a supported Markdown preview. Keep the original capture provenance. A staged file is not evidence that the image was viewed or that native business checks passed.'};
}
