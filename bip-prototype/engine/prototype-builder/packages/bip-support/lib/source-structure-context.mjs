import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {normalizeStructureProof,validateStructureBindings} from './source-structure-bindings.mjs';
import {normalizeBipDetailListCarriers} from './document-list-carrier.mjs';

const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const own=(value,key)=>Object.hasOwn(value,key);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const need=(condition,message)=>{if(!condition)throw Error('Source structure context: '+message);};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const reviewed=value=>value?.status==='complete'&&value?.method==='agent'&&typeof value.reviewer==='string'&&value.reviewer.trim()&&Array.isArray(value.unresolved||[])&&!(value.unresolved||[]).length;

function relativeMaterial(baseDir,reference,label){
  need(typeof baseDir==='string'&&baseDir.trim(),label+' requires its current material directory');
  need(typeof reference==='string'&&reference.trim()&&!path.isAbsolute(reference)&&!reference.includes('\\')&&!reference.includes('\0')&&!reference.split('/').includes('..'),label+' must be a contained relative file');
  const root=fs.realpathSync(baseDir),file=path.resolve(root,reference);
  need(file.startsWith(root+path.sep),label+' must stay inside its material directory');
  const stat=fs.lstatSync(file);
  need(stat.isFile()&&!stat.isSymbolicLink(),label+' must be a regular file');
  const real=fs.realpathSync(file);
  need(real.startsWith(root+path.sep),label+' cannot escape through a symlink');
  return {file:real,bytes:fs.readFileSync(real)};
}

/**
 * Re-read the current parent plan and its actual original requirement at each consumer.
 * No saved verification report is authority; the normalized proof is process-local.
 */
export function resolveStructureContext({source,plan,contract,instance,baseDir,ownerFile}={}){
  const owner=plan||contract;
  need(object(owner),'current plan or contract required');
  const coverage=owner.requirementCoverage;
  const bindings=coverage&&own(coverage,'structureBindings')?coverage.structureBindings:[];
  need(Array.isArray(bindings),'structureBindings must be an array');
  const hasParent=own(owner,'sourceStructureParent');
  if(!bindings.length){need(!hasParent,'sourceStructureParent requires nonempty structureBindings');return null;}
  need(owner.terminal==='pc'&&!owner.layout&&owner.deliveryProfile!=='reference-fidelity','structure bindings support standard PC production only');
  need(typeof source==='string'&&reviewed(owner.semanticReview),'structure bindings require the current explicit agent review');
  const normalizedPlan=plan?structuredClone(plan):null;
  if(normalizedPlan)normalizeBipDetailListCarriers(normalizedPlan,{source});
  const proof=normalizeStructureProof(normalizedPlan?{plan:normalizedPlan}:{contract,instance});
  let parentProof,parentMaterial,parentReference;
  if(hasParent){
    const ref=owner.sourceStructureParent;
    need(object(ref)&&Object.keys(ref).length===4&&Object.keys(ref).every(key=>['file','sha256','requirementSha256','childKind'].includes(key)),'sourceStructureParent has an invalid shape');
    need(hex(ref.sha256)&&hex(ref.requirementSha256)&&['document','dashboard'].includes(ref.childKind),'parent SHA and one child kind required');
    need(ref.requirementSha256===hash(source),'parent requirement SHA differs from the current original source');
    const material=relativeMaterial(baseDir,ref.file,'parent plan');
    if(ownerFile)need(material.file!==fs.realpathSync(ownerFile),'parent plan cannot reference its owner');
    need(hash(material.bytes)===ref.sha256,'parent plan bytes changed');
    const parentPlan=JSON.parse(material.bytes);
    need(!own(parentPlan,'sourceStructureParent'),'nested parent inheritance is not supported');
    need(parentPlan.terminal==='pc'&&!parentPlan.layout&&parentPlan.deliveryProfile!=='reference-fidelity'&&reviewed(parentPlan.semanticReview),'parent must be an actual reviewed standard PC plan');
    need(isDeepStrictEqual(parentPlan.requirementCoverage?.structureBindings,bindings),'parent and child structureBindings differ');
    const requirement=relativeMaterial(path.dirname(material.file),parentPlan.requirement,'parent requirement');
    need(requirement.file!==material.file,'parent plan cannot also be its requirement');
    need(hash(requirement.bytes)===ref.requirementSha256&&requirement.bytes.equals(Buffer.from(source)),'actual parent requirement bytes differ from the current original source');
    normalizeBipDetailListCarriers(parentPlan,{source});
    parentProof=normalizeStructureProof({plan:parentPlan});
    parentReference={...ref};
    parentMaterial={...material,requirement:{...requirement,reference:parentPlan.requirement}};
  }
  const verification=validateStructureBindings({source,bindings,proof,...(parentProof?{parentProof,childKind:parentReference.childKind}:{})});
  return {verification,...(parentMaterial?{parentMaterial,parentReference}:{})};
}

function containedDirectory(directory,root){
  const target=path.resolve(directory);
  need(target===root||target.startsWith(root+path.sep),'archive directory must stay inside its output');
  let current=root;
  for(const part of path.relative(root,target).split(path.sep).filter(Boolean)){
    current=path.join(current,part);
    try{fs.mkdirSync(current);}catch(error){if(error.code!=='EEXIST')throw error;}
    const stat=fs.lstatSync(current);need(stat.isDirectory()&&!stat.isSymbolicLink(),'archive directories cannot be symlinks');
  }
}
function preserveFile(file,bytes,root){
  containedDirectory(path.dirname(file),root);
  try{fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});}
  catch(error){
    if(error.code!=='EEXIST')throw error;
    const stat=fs.lstatSync(file);
    need(stat.isFile()&&!stat.isSymbolicLink()&&fs.readFileSync(file).equals(bytes),'existing archived source material differs: '+file);
  }
}

/** Preserve exact parent bytes plus its real source at the same safe relative path. */
export function stageStructureParent(context,outDir){
  if(!context?.parentMaterial)return null;
  const root=fs.realpathSync(outDir),directory=path.join(root,'source-structure-parent');
  containedDirectory(directory,root);
  const planFile=path.join(directory,'plan.json'),requirementFile=path.resolve(directory,context.parentMaterial.requirement.reference);
  need(requirementFile!==planFile&&requirementFile.startsWith(path.resolve(directory)+path.sep),'archived parent requirement conflicts with the parent plan');
  preserveFile(planFile,context.parentMaterial.bytes,root);
  preserveFile(requirementFile,context.parentMaterial.requirement.bytes,root);
  // Validate both resulting paths; pre-existing directory symlinks cannot redirect reads.
  relativeMaterial(directory,'plan.json','archived parent plan');
  relativeMaterial(directory,context.parentMaterial.requirement.reference,'archived parent requirement');
  return {...context.parentReference,file:'source-structure-parent/plan.json'};
}
