import fs from 'node:fs';
import path from 'node:path';
import {previewHash,comparePreviewPaths} from './template-preview-contract.mjs';
import {verifyStaticDemoResources} from './static-demo-resources.mjs';

export const STATIC_DEMO_RESOURCE_DIRECTORY='assets/runtime/static-demo-resources';
export const STATIC_DEMO_MANIFEST=STATIC_DEMO_RESOURCE_DIRECTORY+'/manifest.json';
export const STATIC_DEMO_OUTPUTS=Object.freeze([
  'assets/runtime/examples/template-demos/document-dashboard-current/dashboard.html',
  'assets/runtime/examples/template-demos/document-dashboard-current/document.html',
  'assets/runtime/examples/template-demos/document-fields-current/prototype.html'
]);
export const STATIC_DEMO_ALIASES=Object.freeze(Object.fromEntries(STATIC_DEMO_OUTPUTS.map(name=>[
  '/'+name.replace(/^assets\/runtime\//,'').replace('document-dashboard-current/','document-dashboard/').replace('document-fields-current/','document-fields/'),
  '/'+name.replace(/^assets\/runtime\//,'')
])));
const SCHEMA='prototype-builder.static-demo-baseline/v1';
const need=(ok,message)=>{if(!ok)throw Error('STATIC_DEMO_BASELINE_'+message);};
const safe=name=>typeof name==='string'&&name&&!name.startsWith('/')&&!/[\\:\x00-\x1f\x7f]/.test(name)&&name.split('/').every(part=>part&&part!=='.'&&part!=='..');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sorted=rows=>[...rows].sort((a,b)=>comparePreviewPaths(a.path,b.path));
function plain(root,name,expected){
  need(safe(name),'PATH_INVALID: '+name);
  let current=path.resolve(root);
  for(const part of name.split('/')){current=path.join(current,part);need(!fs.lstatSync(current).isSymbolicLink(),'SYMLINK: '+name);}
  need(fs.statSync(current).isFile(),'PLAIN_FILE_REQUIRED: '+name);
  const bytes=fs.readFileSync(current);
  if(expected)need(bytes.length===expected.bytes&&previewHash(bytes)===expected.sha256,'SOURCE_CHANGED: '+name);
  return bytes;
}
export function staticDemoConfig(root,contract){
  return {root,manifestPath:STATIC_DEMO_MANIFEST,manifestSha256:contract.manifest.sha256};
}
/** Synchronous source check used by normal production; it does not hydrate or
 * launch the lab. Each reused plain resource is verified even outside the
 * generated-resource directory's required tree. */
export function assertStaticDemoSources({root,contract}){
  need(contract?.schemaVersion===SCHEMA&&contract.manifest?.path===STATIC_DEMO_MANIFEST,'CONTRACT_INVALID');
  need(Number.isSafeInteger(contract.manifest.bytes)&&/^[a-f0-9]{64}$/.test(contract.manifest.sha256||''),'MANIFEST_BINDING_INVALID');
  const manifest=JSON.parse(plain(root,STATIC_DEMO_MANIFEST,contract.manifest));
  need(manifest.schemaVersion==='prototype-builder.static-demo-resources/v1'&&Array.isArray(manifest.recipes)&&Array.isArray(manifest.resources),'MANIFEST_INVALID');
  const outputs=sorted(manifest.recipes.map(recipe=>recipe.output));
  need(same(outputs.map(file=>file.path),STATIC_DEMO_OUTPUTS),'OUTPUT_COVERAGE_MISSING');
  need(same(contract.outputs,outputs)&&same(contract.outputDirectories,manifest.outputDirectories),'OUTPUT_BINDING_CHANGED');
  need(same(contract.outputDirectories,[...new Set(STATIC_DEMO_OUTPUTS.map(name=>path.posix.dirname(name)))].sort()),'DIRECTORY_COVERAGE_MISSING');
  for(const recipe of manifest.recipes)plain(root,recipe.path,recipe);
  for(const resource of manifest.resources)plain(root,resource.path,{bytes:resource.bytes,sha256:resource.id});
  return {manifest:contract.manifest,outputs,outputDirectories:contract.outputDirectories,resources:manifest.resources.length,state:'SOURCE_VERIFIED_RECONSTRUCTIBLE'};
}
/** Release-authoring only; validates exact whole HTML reconstruction in memory.
 * It never writes source, output directories or a baseline lock. */
export async function captureStaticDemoContract({root}){
  const bytes=plain(root,STATIC_DEMO_MANIFEST),manifest={path:STATIC_DEMO_MANIFEST,bytes:bytes.length,sha256:previewHash(bytes)};
  const verified=await verifyStaticDemoResources({root,manifestPath:manifest.path,manifestSha256:manifest.sha256});
  const contract={schemaVersion:SCHEMA,manifest,outputs:sorted(verified.outputs),outputDirectories:verified.outputDirectories};
  assertStaticDemoSources({root,contract});return contract;
}
