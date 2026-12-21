import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { INSTALL_BOUNDARY } from './runtime-home.mjs';
import { digest } from './page-graph-contract.mjs';
import {PREVIEW_REQUIRED_FILES,assertPreviewContractSources,capturePreviewContract,assertPreviewClosure} from './template-preview-contract.mjs';
import {STATIC_DEMO_RESOURCE_DIRECTORY,STATIC_DEMO_MANIFEST,assertStaticDemoSources,captureStaticDemoContract} from './template-static-demo-contract.mjs';

export const TEMPLATE_BASELINE_LOCK_FILE = 'template-baseline.lock.json';
const sha256File = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const inside = (root, file) => file === root || file.startsWith(root + path.sep);

// Lock the sources and shipped reference pages that can change the rendered
// template, not just the entry-point builder. A matching digest establishes a
// consistent package revision; it is not a visual parity certification.
export const REQUIRED_TEMPLATE_TREES = Object.freeze({
  pc: [
    'packages/bip-support/scripts', 'packages/bip-support/lib', 'packages/bip-support/browser', 'packages/bip-support/office-input', 'packages/core/src', 'workflows', 'assets/runtime/references', 'assets/runtime/template-lab',
    'assets/runtime/scripts/diagram', 'assets/runtime/scripts/browser', 'assets/runtime/diagram',
    'packs/bip-web/runtime/scripts',
    'packs/bip-web/runtime/bip-tailwind/src', 'packs/bip-web/runtime/bip-tailwind/scripts',
    'packs/bip-web/runtime/bip-tailwind/templates', 'packs/bip-web/runtime/bip-tailwind/assets',
    'assets/runtime/examples/template-demos',
  ],
  mobile: [
    'packages/bip-support/scripts', 'packages/bip-support/lib', 'packages/bip-support/browser', 'packages/bip-support/office-input', 'packages/core/src', 'workflows', 'assets/runtime/references', 'assets/runtime/template-lab',
    'assets/runtime/scripts/diagram', 'assets/runtime/scripts/browser', 'assets/runtime/diagram',
    'packs/bip-mobile/runtime/mobile-tailwind/src', 'packs/bip-mobile/runtime/mobile-tailwind/scripts',
    'packs/bip-mobile/runtime/mobile-tailwind/templates', 'packs/bip-mobile/runtime/mobile-tailwind/assets',
    'packs/bip-mobile/runtime/mobile-tailwind/workbench',
    'assets/runtime/examples/template-demos/mobile-template-preview',
  ],
});
export const REQUIRED_TEMPLATE_FILES = Object.freeze([
  'SKILL.md', 'assets/runtime/SKILL.md', 'assets/runtime/template-lab.html',
  'assets/runtime/scripts/serve-template-lab.mjs', 'assets/runtime/scripts/content-scan.mjs',
  'assets/runtime/scripts/resolve-family.mjs', 'assets/runtime/scripts/resolve-pack.mjs', 'scripts/requirement-plan.mjs',
  'scripts/produce.mjs', 'scripts/deliver.mjs', 'scripts/export-static.mjs', 'scripts/export-code.mjs', 'scripts/verify.mjs', 'scripts/serve-delivery.mjs', 'scripts/diagram.mjs', 'scripts/delivery-timing.mjs', 'scripts/parse-requirement-input.mjs', 'scripts/build-document-demo.mjs', 'scripts/build-dashboard-demo.mjs',
]);
export const REQUIRED_TERMINAL_TEMPLATE_FILES = Object.freeze({
  pc: ['packs/bip-web/runtime/resolve-support.mjs', 'packs/bip-web/runtime/verify.sh', 'scripts/verify-required.mjs'],
  mobile: ['packs/bip-mobile/runtime/resolve-support.mjs'],
});

const rebuildablePreviewTrees=new Set([
  'assets/runtime/examples/template-demos',
  'assets/runtime/examples/template-demos/mobile-template-preview'
]);
// V3 replaces exactly the historical/generated preview trees with the separate
// offline reconstruction contract. Every existing required source tree remains.
export const REQUIRED_TEMPLATE_SOURCE_TREES=Object.freeze(Object.fromEntries(
  Object.entries(REQUIRED_TEMPLATE_TREES).map(([terminal,trees])=>[terminal,Object.freeze([...trees.filter(tree=>!rebuildablePreviewTrees.has(tree)),STATIC_DEMO_RESOURCE_DIRECTORY])])
));
const V3_ENTRYPOINTS=Object.freeze({
  pc:{adapterFile:'packs/bip-web/runtime/bip-tailwind/scripts/product.mjs',builderFile:'packs/bip-web/runtime/bip-tailwind/scripts/build.mjs'},
  mobile:{adapterFile:'packs/bip-mobile/runtime/mobile-tailwind/scripts/product.mjs',builderFile:'packs/bip-mobile/runtime/mobile-tailwind/scripts/build.mjs'}
});

const ignoredSegments = new Set(['.DS_Store', '__pycache__', 'node_modules', '.git', 'out', 'output', 'generated']);
const historicalDemoManifests = new Set(['detail-edit', 'detail-flow', 'detail-layout-switch', 'detail-view', 'mobile-template-preview', 'standard-list', 'tree-list', 'workbench']
  .map(name => `assets/runtime/examples/template-demos/${name}/delivery-manifest.json`));
const ignoredTemplateFile = relative => relative === 'assets/runtime/examples/template-demos/README.md' || historicalDemoManifests.has(relative);

export function templateTreeDigest(root, relative) {
  const boundary = path.resolve(root), directory = path.resolve(boundary, relative);
  if (!inside(boundary, directory) || !fs.existsSync(directory) || !fs.lstatSync(directory).isDirectory()) throw new Error(`TEMPLATE_BASELINE_TREE_MISSING：${relative}`);
  const files = [];
  const visit = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ignoredSegments.has(entry.name)) continue;
      const file = path.join(dir, entry.name), name = path.relative(boundary, file).split(path.sep).join('/');
      if (entry.isSymbolicLink()) throw new Error(`TEMPLATE_BASELINE_TREE_SYMLINK：${name}`);
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile() && !ignoredTemplateFile(name)) files.push(name);
      else if (!entry.isFile()) throw new Error(`TEMPLATE_BASELINE_TREE_INVALID：${name}`);
    }
  };
  visit(directory);
  const hash = crypto.createHash('sha256');
  for (const file of files.sort()) hash.update(file + '\0' + sha256File(path.join(boundary, file)) + '\n');
  return hash.digest('hex');
}

export function assertTemplateBaseline({ terminal, adapterFile, builder, root = INSTALL_BOUNDARY, lockFile = path.join(root, TEMPLATE_BASELINE_LOCK_FILE) }) {
  const boundary = path.resolve(root);
  const lockPath = path.resolve(lockFile);
  const lockLabel = path.relative(boundary, lockPath) || TEMPLATE_BASELINE_LOCK_FILE;
  if (!inside(boundary, lockPath)) throw new Error(`TEMPLATE_BASELINE_LOCK_OUTSIDE_BOUNDARY：${lockLabel}`);
  if (!fs.existsSync(lockPath)) throw new Error(`TEMPLATE_BASELINE_LOCK_MISSING：缺少 ${lockLabel}；拒绝使用无法证明模板基线的旧技能副本生成页面`);
  let lock;
  try { lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')); } catch (error) { throw new Error(`TEMPLATE_BASELINE_LOCK_INVALID：无法读取 ${lockLabel}：${error.message}`); }
  if (![2,3].includes(lock?.version)) throw new Error(`TEMPLATE_BASELINE_LOCK_VERSION：${lockLabel} 缺少完整渲染源码与模板预览覆盖；请使用当前完整技能包`);
  const expected = lock?.terminals?.[terminal];
  if (!expected || !Array.isArray(expected.files) || !expected.files.length) throw new Error(`TEMPLATE_BASELINE_LOCK_INVALID：${lockLabel} 未登记 ${terminal} 的模板基线`);
  const requiredFiles = [...REQUIRED_TEMPLATE_FILES, ...(REQUIRED_TERMINAL_TEMPLATE_FILES[terminal] || []), ...(lock.version===3?[...PREVIEW_REQUIRED_FILES,STATIC_DEMO_MANIFEST]:[])];
  if (new Set(expected.files.map(file => file?.path)).size !== expected.files.length || requiredFiles.some(required => !expected.files.some(file => file?.path === required))) {
    throw new Error(`TEMPLATE_BASELINE_COVERAGE_MISSING：${terminal} 未完整锁定技能入口、实验室服务与生产命令`);
  }
  const actualAdapter = path.resolve(adapterFile);
  const expectedAdapter = path.resolve(boundary, expected.adapterFile);
  if (actualAdapter !== expectedAdapter) throw new Error(`TEMPLATE_BASELINE_ADAPTER_MISMATCH：${terminal} 实际适配器 ${actualAdapter}，锁定适配器 ${expectedAdapter}`);
  const actualBuilder = path.resolve(path.dirname(adapterFile), '..', '..', builder);
  const expectedBuilder = path.resolve(boundary, expected.builderFile);
  if (actualBuilder !== expectedBuilder) throw new Error(`TEMPLATE_BASELINE_BUILDER_PATH_MISMATCH：${terminal} 实际构建器 ${actualBuilder}，锁定构建器 ${expectedBuilder}`);
  const requiredTrees = (lock.version===3?REQUIRED_TEMPLATE_SOURCE_TREES:REQUIRED_TEMPLATE_TREES)[terminal];
  if (!requiredTrees || !Array.isArray(expected.trees) || new Set(expected.trees.map(tree => tree?.path)).size !== expected.trees.length || requiredTrees.some(required => !expected.trees.some(tree => tree?.path === required))) {
    throw new Error(`TEMPLATE_BASELINE_COVERAGE_MISSING：${terminal} 未完整锁定渲染源码、模板、缓存和实验室预览`);
  }
  const verified = [];
  for (const entry of expected.files) {
    if (!entry?.path || !/^[a-f0-9]{64}$/.test(entry.sha256 ?? '')) throw new Error(`TEMPLATE_BASELINE_LOCK_INVALID：${terminal} 基线项格式无效`);
    const file = path.resolve(boundary, entry.path);
    if (!inside(boundary, file) || !fs.existsSync(file)) throw new Error(`TEMPLATE_BASELINE_FILE_MISSING：${entry.path}`);
    const actual = sha256File(file);
    if (actual !== entry.sha256) throw new Error(`TEMPLATE_BASELINE_SHA_MISMATCH：${entry.path} 的 SHA-256 与锁定调优模板不一致`);
    verified.push({ path: entry.path, sha256: actual });
  }
  const verifiedTrees = [];
  for (const tree of expected.trees) {
    if (!tree?.path || !/^[a-f0-9]{64}$/.test(tree.sha256 ?? '')) throw new Error(`TEMPLATE_BASELINE_LOCK_INVALID：${terminal} 基线目录项格式无效`);
    const actual = templateTreeDigest(boundary, tree.path);
    if (actual !== tree.sha256) throw new Error(`TEMPLATE_BASELINE_TREE_MISMATCH：${tree.path} 的文件集合或内容与锁定模板不一致`);
    verifiedTrees.push({ path: tree.path, sha256: actual });
  }
  // This is a logical lock identity recorded in the delivery receipt, not its installation path. Keeping it
  // stable lets the package own the physical lock without changing frozen delivery bytes merely for storage.
  const previews=lock.version===3?assertPreviewContractSources({root:boundary,contract:lock.previewContract,terminal}):null;
  const staticDemos=lock.version===3?assertStaticDemoSources({root:boundary,contract:lock.staticDemoContract}):null;
  const baseline = { lockFile: TEMPLATE_BASELINE_LOCK_FILE, version: lock.version, terminal, adapterFile: expected.adapterFile, builderFile: expected.builderFile, files: verified, trees: verifiedTrees,
    ...(staticDemos?{staticDemoReconstruction:staticDemos}:{}),
    ...(previews?{previewReconstruction:{mode:'offline-precompiled',state:'SOURCE_VERIFIED_RECONSTRUCTIBLE',recipes:previews}}:{}) };
  return { ...baseline, baselineSha256: digest(baseline) };
}


// Used by the lab before any recipe executes. This verifies the published lock;
// it never creates, shrinks, repairs or writes a lock at runtime.
export function assertTemplateBaselineSources({root=INSTALL_BOUNDARY,lockFile=path.join(root,'packages/bip-support',TEMPLATE_BASELINE_LOCK_FILE)}={}){
  const lock=JSON.parse(fs.readFileSync(lockFile,'utf8')),terminals={};
  for(const terminal of ['pc','mobile']){
    const entry=lock.terminals?.[terminal];
    if(!entry)throw Error('TEMPLATE_BASELINE_COVERAGE_MISSING: '+terminal);
    const adapterFile=path.resolve(root,entry.adapterFile),builderFile=path.resolve(root,entry.builderFile);
    terminals[terminal]=assertTemplateBaseline({terminal,root,lockFile,adapterFile,
      builder:path.relative(path.resolve(path.dirname(adapterFile),'../..'),builderFile)});
  }
  return {version:lock.version,lockFile:path.resolve(lockFile),lockSha256:sha256File(lockFile),terminals,previewContract:lock.previewContract,staticDemoContract:lock.staticDemoContract};
}

// Release-authoring API only: callers explicitly inspect this value and choose
// where to save it. Neither produce nor bootstrap calls this capture function.
export async function captureTemplateBaselineV3({root=INSTALL_BOUNDARY,previewOutputs={}}={}){
  const boundary=path.resolve(root),terminals={};
  for(const terminal of ['pc','mobile']){
    const entry=V3_ENTRYPOINTS[terminal];
    const names=[...new Set([entry.adapterFile,entry.builderFile,...REQUIRED_TEMPLATE_FILES,...REQUIRED_TERMINAL_TEMPLATE_FILES[terminal],...PREVIEW_REQUIRED_FILES,STATIC_DEMO_MANIFEST])].sort();
    const files=names.map(relative=>{
      const file=path.join(boundary,relative);
      if(!fs.existsSync(file)||!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink())throw Error('TEMPLATE_BASELINE_FILE_MISSING: '+relative);
      return {path:relative,sha256:sha256File(file)};
    });
    const trees=REQUIRED_TEMPLATE_SOURCE_TREES[terminal].map(relative=>({path:relative,sha256:templateTreeDigest(boundary,relative)}));
    terminals[terminal]={...entry,files,trees};
  }
  const staticDemoContract=await captureStaticDemoContract({root:boundary});
  const previewContract=capturePreviewContract({root:boundary,outputs:previewOutputs});
  assertPreviewContractSources({root:boundary,contract:previewContract});
  for(const recipe of previewContract.recipes)assertPreviewClosure({root:boundary,contract:previewContract,id:recipe.id,output:previewOutputs[recipe.id]});
  return {version:3,description:'完整必需源码与离线可重建实验室闭包的一致性锁；生成/哈希通过不代表浏览器或像素验收',terminals,previewContract,staticDemoContract};
}
