import {assertSupportedLayout} from './layout-support-policy.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha256,fileRef} from './current-template-dom-capture.mjs';
import {validateCurrentDocumentSource} from './current-template-document-contract.mjs';
import {decodeCurrentStaticHtml} from './current-native-html-binding.mjs';
import {resolveRequirementPath} from '../scripts/requirement-plan.mjs';

export const NATIVE_SOURCE_ROOT=fileURLToPath(new URL('../../../',import.meta.url));
export const REVIEWED_WRITER_SHA256='cc0ef6421163e65ca9309f6933375daa414d2f610a15b197e824b2a8797c9a89';
export const REVIEWED_CODEC_SHA256='76a7623890e9b968941ac7166c7ddf600198946ca953f4b8b5cda41942de5ada';
export const OWNED_SEED_SHA256='b41064c7a71e5377c4443e31bbfbbca7d4246728dd58647ad665c89e0794f28d';
export const CURRENT_NATIVE_TEMPLATES={edit:'DetailPageTinperTemplateEdit',detail:'DetailPageTinperTemplate',list:'StandardListTinperTemplate'};
const need=(ok,message)=>{if(!ok)throw Error('Current native export: '+message);};
export const canonical=value=>JSON.stringify(value,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export const same=(a,b)=>canonical(a)===canonical(b);
export const reference=({raw,...ref})=>ref;
export const contained=(parent,child)=>child===parent||child.startsWith(parent+path.sep);
export async function input(file) {
  need(typeof file==='string'&&file,'input path required');
  const absolute=await fs.realpath(file),stat=await fs.stat(absolute);need(stat.isFile(),'regular input file required');
  const raw=await fs.readFile(absolute);return {path:absolute,sha256:sha256(raw),bytes:raw.length,raw};
}
export async function verifyBoundFile(ref) {
  need(ref&&typeof ref.path==='string'&&/^[a-f0-9]{64}$/.test(ref.sha256)&&Number.isSafeInteger(ref.bytes)&&ref.bytes>0,'complete path/hash/bytes binding required');
  const got=await input(ref.path);need(got.sha256===ref.sha256&&got.bytes===ref.bytes,'bound file changed: '+ref.path);return got;
}
export async function verifyCurrentNativeBackend(binding) {
  need(binding?.schemaVersion==='prototype-builder.current-native-backend-binding/v1'&&binding.format==='RP 11'&&binding.sourceStylePolicy==='current-template-primitives-only','reviewed current-style RP 11 backend required');
  need(binding.review?.status==='reviewed'&&binding.review.reviewer?.trim(),'identified backend review required');
  need(binding.codec&&binding.seed&&binding.writer,'codec, owned primitive seed and writer bindings required');
  const writer=await input(path.join(NATIVE_SOURCE_ROOT,'scripts/native-document-backend.py'));
  need(writer.sha256===REVIEWED_WRITER_SHA256&&binding.writer.sha256===writer.sha256&&binding.writer.bytes===writer.bytes,'writer differs from reviewed v4 bytes');
  need(binding.codec.sha256===REVIEWED_CODEC_SHA256&&binding.seed.sha256===OWNED_SEED_SHA256,'codec/seed differs from explicitly reviewed dependencies');
  const codec=await verifyBoundFile(binding.codec),seed=await verifyBoundFile(binding.seed);
  need(path.basename(codec.path)==='rp_codec.py','explicit codec must have its actual module filename');
  need(binding.seed.provenance==='owned-client-created-primitive-RP11','owned RP 11 primitive seed provenance required');
  return {writer,codec,seed};
}
export async function prepareNativeInputs(options) {
  const inputs={};
  for(const key of ['plan','snapshot','html','batchManifest','batchReceipt','backendManifest'])inputs[key]=await input(options[key]);
  const plan=JSON.parse(inputs.plan.raw),snapshot=JSON.parse(inputs.snapshot.raw);
  inputs.requirement=await input(await resolveRequirementPath(inputs.plan.path,plan.requirement));
  assertSupportedLayout({source:inputs.requirement.raw.toString('utf8'),plan,stage:'native-export'});
  const mapping=validateCurrentDocumentSource({plan,snapshot,entityKey:options.entity,pageKey:options.page,recordIds:options.recordIds,source:inputs.requirement.raw.toString('utf8')});
  const batch=JSON.parse(inputs.batchManifest.raw);
  for(const key of ['snapshotId','specSha256','dataSha256','entitySha256'])need(batch[key]===mapping[key],'HTML batch differs from source '+key);
  const entries=batch.artifacts?.filter(x=>x.kind==='document');
  need(entries?.length===1&&entries[0].exitCode===0,'one successful document HTML artifact required');
  const entry=entries[0];need(await fs.realpath(entry.html)===inputs.html.path&&entry.sha256===inputs.html.sha256,'HTML artifact path/hash mismatch');
  const receipt=JSON.parse(inputs.batchReceipt.raw);
  need(receipt.schemaVersion==='prototype-builder.delivery-batch/v1'&&receipt.status==='GENERATED_AWAITING_OPERATION_VERIFICATION'&&receipt.originalPlan?.sha256===inputs.plan.sha256&&await fs.realpath(receipt.originalPlan.path)===inputs.plan.path,'production receipt does not bind exact reviewed parent plan');
  const children=receipt.children?.filter(x=>x.kind==='document'),child=children?.[0];
  need(children?.length===1&&child.exitCode===0&&child.export?.exitCode===0&&child.planSha256===entry.planSha256&&child.export.sha256===inputs.html.sha256&&await fs.realpath(child.export.html)===inputs.html.path,'document production child/export binding mismatch');
  inputs.htmlChildPlan=await input(child.plan);need(inputs.htmlChildPlan.sha256===entry.planSha256,'original child plan changed');
  for(const key of ['snapshotId','specSha256','dataSha256'])need(entry[key]===mapping[key],'HTML artifact snapshot differs: '+key);
  for(const field of [...mapping.headerFields,...mapping.lineColumns])need(field.source?.documentSha256===inputs.requirement.sha256,'field does not bind exact original requirement bytes: '+field.key);
  const backendBinding=JSON.parse(inputs.backendManifest.raw),backend=await verifyCurrentNativeBackend(backendBinding);
  const runtimeRoot=await fs.realpath(options.runtimeRoot||NATIVE_SOURCE_ROOT),bundle=decodeCurrentStaticHtml(inputs.html.raw),pages=[];
  for(const role of ['edit','detail','list']){
    const found=plan.pages.filter(p=>p.kind===role&&p.entity===options.entity);
    need(found.length===1&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(found[0].key),'one unambiguous source '+role+' page required');
    const page=found[0],name=page.key+'.html',html=bundle.files.get(name);
    need(html&&html.toString('utf8').includes('data-template="'+CURRENT_NATIVE_TEMPLATES[role]+'"'),'actual HTML page/template mismatch: '+name);
    pages.push({role,key:page.key,title:page.title,filename:name,template:CURRENT_NATIVE_TEMPLATES[role],sha256:sha256(html)});
  }
  const currentRefs=[],styleEquality=[];
  const currentBase=path.join(runtimeRoot,'assets/runtime/examples/template-demos/pc-current');
  const gallery=await input(path.join(runtimeRoot,'assets/runtime/template-lab.html'));
  currentRefs.push({...reference(gallery),role:'current-template-laboratory'});
  for(const page of pages){
    const target='examples/template-demos/pc-current/'+page.template+'.html';
    need(gallery.raw.toString('utf8').includes(target),'current laboratory does not expose canonical '+page.template);
    currentRefs.push(await fileRef(path.join(currentBase,page.template+'.html'),'current-canonical-'+page.role));
    currentRefs.push(await fileRef(path.join(runtimeRoot,'packs/bip-web/runtime/bip-tailwind/templates',page.template,'index.html'),'current-source-template-'+page.role));
  }
  // The existing complete HTML must use the current laboratory's actual render assets.
  for(const [name,bytes] of bundle.files){
    if(!/^assets\/(?:css|js)\//.test(name))continue;
    const ref=await fileRef(path.join(currentBase,name),'current-render-asset:'+name);
    need(ref.sha256===sha256(bytes),'existing HTML has stale current-template asset: '+name);
    currentRefs.push(ref);styleEquality.push({relativePath:name,sha256:ref.sha256,bytes:bytes.length});
  }
  need(styleEquality.length>0,'no current render assets bound');
  for(const rel of ['vendor/tinper-query/69736aa55fcd5b800bfd4e8f8d7911a2.woff2','src/icons.svg','src/detail-components.mjs','src/list-components.mjs','src/css/detail-components.css','src/css/list-components.css'])
    currentRefs.push(await fileRef(path.join(runtimeRoot,'packs/bip-web/runtime/bip-tailwind',rel),'current-template-source:'+rel));
  const font=currentRefs.find(x=>x.role==='current-template-source:vendor/tinper-query/69736aa55fcd5b800bfd4e8f8d7911a2.woff2');
  return {inputs,plan,snapshot,mapping,bundle,pages,backendBinding,backend,runtimeRoot,currentRefs,styleEquality,font};
}
export async function verifyInputsUnchanged(prepared) {
  for(const ref of [...Object.values(prepared.inputs),...Object.values(prepared.backend),...prepared.currentRefs])await verifyBoundFile(ref);
  await verifyCurrentNativeBackend(prepared.backendBinding);
}
