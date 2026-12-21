#!/usr/bin/env node
// Rebuild the seven current PC previews through the official builder.
// Historical reference-fidelity snapshots remain byte-for-byte unchanged.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {collectPreviewSource,previewSourcePaths,comparePreviewPaths} from '../packages/bip-support/lib/template-preview-contract.mjs';
import {validateOriginalPreviewCss,createPreviewCssContract,previewExecutionEnvironment} from '../packages/bip-support/lib/template-preview-precompiled.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const PROFILE = 'scripts/template-lab-preview-config.json';
const GENERATOR = 'scripts/refresh-template-lab-previews.mjs';
const SOURCE_ROOTS = ['packs/bip-web', 'packages/bip-support', 'packages/core'];
// The baseline lock attests generated previews; hashing it here would create a rebuild/lock cycle.
// It is never a rendering input for this template-demo build.
const NON_RENDER_INPUTS = new Set(['packages/bip-support/template-baseline.lock.json']);
const BUILDER = 'packs/bip-web/runtime/bip-tailwind/scripts/build.mjs';
const SCHEMA = 'prototype-builder.template-lab-source/v1';
const OMIT = new Set(['.git', 'node_modules', '.DS_Store', '__pycache__', '.prototype-builder']);
const posix = value => value.split(path.sep).join('/');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJSON = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

function filesIn(directory) {
  const result = [];
  for (const entry of fs.readdirSync(directory, {withFileTypes:true}).sort((a,b) => comparePreviewPaths(a.name,b.name))) {
    if (OMIT.has(entry.name)) continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...filesIn(file));
    else if (entry.isFile()) result.push(file);
    else throw new Error('Preview source must be a regular file: ' + file);
  }
  return result;
}

export function sourceInventory(root = ROOT) {
  return collectPreviewSource(root,'pc-current');
}

function profileAt(root) {
  const profile = readJSON(path.join(root, PROFILE));
  if (profile.schemaVersion !== 1 || profile.pages.length !== 7 ||
      profile.output !== 'assets/runtime/examples/template-demos/pc-current') throw new Error('Invalid template lab profile');
  if (new Set(profile.pages.map(page => page.template)).size !== profile.pages.length) throw new Error('Duplicate preview template');
  return profile;
}

function previewEntry(page) {
  const base = 'examples/template-demos/pc-current/';
  // The workbench template is already a shell. Business examples need the host,
  // including inside the laboratory's modal iframe where shell redirects do not run.
  return base + (page.template === 'StandardWorkbenchTinperTemplate'
    ? page.template + '.html' : 'index.html?deliveryPage=' + encodeURIComponent(page.template));
}

function compatibilityRoutes(profile) {
  const routes = {...profile.httpAliases};
  for (const page of profile.pages) {
    const target = '/' + previewEntry(page);
    const previous = '/examples/template-demos/' + page.legacyDirectory + '/';
    routes[previous.slice(0,-1)] = target;
    for (const file of ['', 'index.html', 'catalog.html', page.template + '.html']) routes[previous + file] = target;
  }
  return {schemaVersion:1, kind:'template-lab-http-aliases', routes};
}

function galleryWithCurrentPages(root, profile) {
  let html = fs.readFileSync(path.join(root, 'assets/runtime/template-lab.html'), 'utf8');
  for (const page of profile.pages) {
    const target = previewEntry(page);
    html = html.replaceAll('examples/template-demos/pc-current/' + page.template + '.html', target);
    for (const file of ['index.html', page.template + '.html']) {
      html = html.replaceAll('examples/template-demos/' + page.legacyDirectory + '/' + file, target);
    }
  }
  for (const [from,to] of Object.entries(profile.httpAliases || {})) html = html.replaceAll('href="' + from.slice(1) + '"', 'href="' + to.slice(1) + '"');
  return html.replaceAll('查看现有数据看板示例', '查看看板组件示例');
}

function checkGallery(root, profile) {
  const html = fs.readFileSync(path.join(root, 'assets/runtime/template-lab.html'), 'utf8');
  const errors = [];
  for (const page of profile.pages) {
    const url = previewEntry(page);
    const card = html.match(new RegExp('<a\\b[^>]*data-tpl="' + page.card + '"[^>]*>[\\s\\S]*?</a>'))?.[0] || '';
    if (!card.includes('href="' + url + '"') || !card.includes('src="' + url + '"')) errors.push('Gallery card/thumbnail drift: ' + page.card);
    const start = html.indexOf('var templates =');
    const registry = vm.runInNewContext(html.slice(start, html.indexOf('var modal =', start)) + ';templates;', Object.create(null), {timeout:1000});
    if (registry[page.card]?.url !== url) errors.push('Gallery modal drift: ' + page.card);
  }
  for (const legacy of Object.keys(compatibilityRoutes(profile).routes)) {
    if (html.includes('href="' + legacy.slice(1) + '"') || html.includes('src="' + legacy.slice(1) + '"')) errors.push('Historical preview exposed in gallery: ' + legacy);
  }
  return errors;
}

export function checkPreview({root = ROOT, output, gallery = true} = {}) {
  const profile = profileAt(root), directory = output || path.join(root, profile.output), errors = [];
  let provenance, manifest;
  try {
    provenance = readJSON(path.join(directory, 'source-provenance.json'));
    manifest = readJSON(path.join(directory, 'delivery-manifest.json'));
  } catch (error) { return {status:'FAIL', errors:['Missing rebuilt preview: ' + error.message]}; }
  const current = sourceInventory(root);
  if (provenance.schemaVersion !== SCHEMA || provenance.source?.fingerprint !== current.fingerprint) errors.push('SOURCE_STALE: rebuild the PC preview from the current official sources');
  if (provenance.build?.manifestSha256 !== hash(fs.readFileSync(path.join(directory, 'delivery-manifest.json')))) errors.push('Generated delivery manifest drift');
  if (manifest.inputType !== 'template-demo' || manifest.parityStatus !== 'NOT_RUN' || manifest.frame !== 'workbench') errors.push('Unexpected build contract');
  if (JSON.stringify(manifest.templates) !== JSON.stringify(profile.pages.map(page => page.template))) errors.push('Generated template selection drift');
  for (const file of manifest.files || []) {
    if (path.isAbsolute(file) || file.split(/[\\/]/).includes('..')) { errors.push('Unsafe generated member: ' + file); continue; }
    const full = path.join(directory, file);
    if (!fs.existsSync(full) || hash(fs.readFileSync(full)) !== manifest.hashes[file]) errors.push('Generated file drift: ' + file);
  }
  try {
    const preview = readJSON(path.join(directory, 'preview-manifest.json'));
    if (preview.schemaVersion !== 'prototype-builder.skill-preview/v1' || preview.demo !== 'pc-current' || preview.root !== 'skill' || preview.memberCount !== preview.members.length) errors.push('Preview closure contract drift');
    const declared = new Set();
    for (const member of preview.members) {
      if (!member.path.startsWith(profile.output + '/') || member.path.split(/[\\/]/).includes('..')) { errors.push('Unsafe preview member'); continue; }
      const relative = member.path.slice(profile.output.length + 1), full = path.join(directory, relative);
      if (declared.has(relative)) errors.push('Duplicate preview member: ' + relative);
      declared.add(relative);
      if (!fs.existsSync(full) || fs.statSync(full).size !== member.bytes || hash(fs.readFileSync(full)) !== member.sha256) errors.push('Preview closure drift: ' + relative);
    }
    for (const file of filesIn(directory)) {
      const relative = posix(path.relative(directory, file));
      if (relative !== 'preview-manifest.json' && !declared.has(relative)) errors.push('Undeclared preview member: ' + relative);
    }
  } catch (error) { errors.push('Invalid preview closure: ' + error.message); }
  const aliases = path.join(directory, 'legacy-routes.json');
  if (!fs.existsSync(aliases) || JSON.stringify(readJSON(aliases)) !== JSON.stringify(compatibilityRoutes(profile))) errors.push('Legacy HTTP route map drift');
  const expected = new Set([...(manifest.files || []), 'delivery-manifest.json', 'source-provenance.json', 'legacy-routes.json', 'preview-manifest.json']);
  for (const file of filesIn(directory)) if (!expected.has(posix(path.relative(directory, file)))) errors.push('Unregistered generated file: ' + file);
  if (gallery) errors.push(...checkGallery(root, profile));
  return {status:errors.length ? 'FAIL' : 'PASS', sourceFingerprint:current.fingerprint, sourceFiles:current.files.length, generatedFiles:manifest.files?.length || 0, templates:profile.pages.length, errors};
}

function publishDirectory(source, destination) {
  fs.mkdirSync(path.dirname(destination), {recursive:true});
  if (fs.existsSync(destination)) {
    const provenance = readJSON(path.join(destination, 'source-provenance.json'));
    if (provenance.schemaVersion !== SCHEMA) throw new Error('Refusing to replace an unowned output directory');
  }
  const suffix = '.refresh-' + crypto.randomUUID(), staged = destination + suffix, backup = destination + suffix + '-previous';
  fs.cpSync(source, staged, {recursive:true});
  let moved = false;
  try {
    if (fs.existsSync(destination)) { fs.renameSync(destination, backup); moved = true; }
    fs.renameSync(staged, destination);
  } catch (error) {
    if (moved && !fs.existsSync(destination)) fs.renameSync(backup, destination);
    throw error;
  } finally {
    fs.rmSync(staged, {recursive:true, force:true});
  }
  if (moved) fs.rmSync(backup, {recursive:true, force:true});
}

export async function refreshPreview({root = ROOT, output} = {}) {
  await validateOriginalPreviewCss({root,terminal:'pc'});
  const profile = profileAt(root), inventory = sourceInventory(root);
  const destination = output ? path.resolve(output) : path.join(root, profile.output);
  if (destination !== path.join(root, profile.output) && (destination === root || destination.startsWith(root + path.sep))) throw new Error('Use the owned pc-current directory or an output outside the repository');
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'template-lab-refresh-'));
  const stagedRoot = path.join(temporary, 'source'), rendered = path.join(temporary, 'rendered');
  try {
    for (const relative of previewSourcePaths(inventory)) {
      const target = path.join(stagedRoot, relative);
      fs.mkdirSync(path.dirname(target), {recursive:true});
      fs.copyFileSync(path.join(root, relative), target);
    }
    // Keep the complete official package available without treating its attestation as source.
    for (const relative of NON_RENDER_INPUTS) if (fs.existsSync(path.join(root, relative))) fs.copyFileSync(path.join(root, relative), path.join(stagedRoot, relative));
    for (const [template, override] of Object.entries(profile.modelOverrides || {})) {
      if (!profile.pages.some(page => page.template === template)) throw new Error('Overlay is outside preview selection');
      const modelFile = path.join(stagedRoot, 'packs/bip-web/runtime/bip-tailwind/templates', template, 'model.json');
      writeJSON(modelFile, {...readJSON(modelFile), ...override});
    }
    const cssContract=path.join(temporary,'preview-css-contract.json');
    writeJSON(cssContract,await createPreviewCssContract({root,id:'pc-current'}));
    const args = [path.join(stagedRoot, BUILDER), '--precompiled-only', 'true', '--preview-css-contract', cssContract, '--template', profile.pages.map(page => page.template).join(','), '--frame', 'workbench', '--name', 'template-lab-pc', '--out', rendered, '--workdir', path.join(temporary, 'work')];
    const result = spawnSync(process.execPath, args, {cwd:stagedRoot, encoding:'utf8'});
    if (result.status !== 0) throw new Error('Official preview build failed:\n' + result.stdout + result.stderr);
    if (sourceInventory(root).fingerprint !== inventory.fingerprint) throw new Error('Source changed during build; retry without publishing mixed inputs');
    const manifestBytes = fs.readFileSync(path.join(rendered, 'delivery-manifest.json')), manifest = JSON.parse(manifestBytes);
    writeJSON(path.join(rendered, 'legacy-routes.json'), compatibilityRoutes(profile));
    writeJSON(path.join(rendered, 'source-provenance.json'), {
      schemaVersion:SCHEMA, kind:'current-template-lab-preview', generatedBy:GENERATOR,
      source:{...inventory},
      input:{profile:PROFILE, modelOverrides:profile.modelOverrides, mock:'packs/bip-web/runtime/bip-tailwind/data/mock.json'},
      build:{builder:BUILDER, nodeRuntime:'Node.js >=22', templates:manifest.templates, inputType:manifest.inputType, parityStatus:manifest.parityStatus, manifestSha256:hash(manifestBytes), generatedFiles:manifest.files.length},
      compatibility:{mode:'http-redirect', aliases:'legacy-routes.json', historicalReferenceFidelityBaselinesPreserved:true, fileProtocol:'Use current template-lab.html cards; old file URLs retain their historical baseline.'}
    });
    const members = filesIn(rendered).map(file => {
      const bytes = fs.readFileSync(file), relative = posix(path.relative(rendered, file));
      return {path:profile.output + '/' + relative, bytes:bytes.length, sha256:hash(bytes), role:relative.endsWith('.html') ? 'page' : 'demo-owned', refBasis:'official-build'};
    });
    writeJSON(path.join(rendered, 'preview-manifest.json'), {
      schemaVersion:'prototype-builder.skill-preview/v1', kind:'skill-preview', root:'skill', demo:'pc-current',
      entry:profile.output + '/StandardWorkbenchTinperTemplate.html', pageCount:manifest.templates.length,
      memberCount:members.length, sourceManifestSha256:hash(manifestBytes), generatedBy:GENERATOR, members
    });
    const stagedCheck = checkPreview({root, output:rendered, gallery:false});
    if (stagedCheck.status !== 'PASS') throw new Error(stagedCheck.errors.join('\n'));
    publishDirectory(rendered, destination);
    if (!output) fs.writeFileSync(path.join(root, 'assets/runtime/template-lab.html'), galleryWithCurrentPages(root, profile));
    const checked = checkPreview({root, output:destination, gallery:!output});
    if (checked.status !== 'PASS') throw new Error(checked.errors.join('\n'));
    return {...checked, output:destination,execution:previewExecutionEnvironment(root)};
  } finally {
    fs.rmSync(temporary, {recursive:true, force:true});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.some((arg, i) => arg !== '--check' && arg !== '--out' && args[i-1] !== '--out')) throw new Error('Usage: node scripts/refresh-template-lab-previews.mjs [--check] [--out DIRECTORY]');
    const index = args.indexOf('--out'), output = index < 0 ? undefined : args[index+1];
    if (index >= 0 && (!output || output.startsWith('--'))) throw new Error('--out requires a directory');
    const result = args.includes('--check') ? checkPreview({output, gallery:!output}) : await refreshPreview({output});
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'PASS') process.exitCode = 1;
  } catch (error) {
    console.error(error.message); process.exitCode = 1;
  }
}
