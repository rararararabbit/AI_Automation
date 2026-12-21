import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
export const validPackageName=value=>typeof value==='string'&&/^[a-zA-Z0-9-]+$/.test(value);
export async function contentFingerprint(root){
  const result={};
  async function walk(dir){for(const e of (await fs.readdir(path.join(root,dir),{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){const name=dir+'/'+e.name;if(e.isDirectory())await walk(name);else if(/\.(html|mjs|js|json)$/.test(name))result[name]=crypto.createHash('sha256').update(await fs.readFile(path.join(root,name))).digest('hex');}}
  for(const dir of ['src','templates','layouts'])await walk(dir);
  for(const name of ['scripts/build.mjs','scripts/render.mjs'])result[name]=crypto.createHash('sha256').update(await fs.readFile(path.join(root,name))).digest('hex');
  return result;
}
