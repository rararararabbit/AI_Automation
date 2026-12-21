import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const SCHEMA = 'prototype-builder.static-demo-resources/v1';
const RECIPE = 'prototype-builder.static-demo-recipe/v1';
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const inside = (root, value) => value === root || value.startsWith(root + path.sep);
const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const scriptJSON = value => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sortText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function need(condition, message) { if (!condition) throw Error('Static demo resources: ' + message); }
function relative(value) {
  need(typeof value === 'string' && value && !value.startsWith('/') && !/[\\:\x00-\x1f\x7f]/.test(value) && value.split('/').every(part => part && part !== '.' && part !== '..'), 'unsafe relative path: ' + value);
  return value;
}
function item(value, label = 'file') {
  need(value && typeof value === 'object' && hex(value.sha256) && Number.isSafeInteger(value.bytes) && value.bytes >= 0, 'invalid ' + label + ' binding');
  relative(value.path); return value;
}
async function plain(root, name, expected = null) {
  relative(name);
  const target = path.join(root, ...name.split('/'));
  const stat = await fs.lstat(target);
  need(stat.isFile() && !stat.isSymbolicLink(), 'expected plain file: ' + name);
  need(inside(root, await fs.realpath(target)), 'file escapes installation: ' + name);
  const bytes = await fs.readFile(target);
  if (expected) need(bytes.length === expected.bytes && hash(bytes) === expected.sha256, 'file hash/size mismatch: ' + name);
  return bytes;
}
async function canonicalTarget(value) {
  let current = path.resolve(value); const suffix = [];
  for (;;) {
    try { return path.join(await fs.realpath(current), ...suffix); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const parent = path.dirname(current); if (parent === current) throw error;
      suffix.unshift(path.basename(current)); current = parent;
    }
  }
}
async function newExternalDirectory(root, output) {
  const target = await canonicalTarget(output);
  need(!inside(root, target) && !inside(target, root), 'output must be outside the source installation');
  try { await fs.lstat(target); throw Error('Static demo resources: output already exists: ' + target); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await fs.mkdir(path.dirname(target), {recursive: true});
  await fs.mkdir(target);
  return target;
}
function checkBundle(bundle) {
  need(bundle && equal(Object.keys(bundle), ['schemaVersion','entry','sourceManifestSha256','files','contents','dashboardOnly']), 'unsupported export payload shape/order');
  need(bundle.schemaVersion === 1 && hex(bundle.sourceManifestSha256) && typeof bundle.dashboardOnly === 'boolean', 'unsupported export payload identity');
  relative(bundle.entry);
  need(bundle.files && !Array.isArray(bundle.files) && bundle.contents && !Array.isArray(bundle.contents), 'invalid export members');
  need(Object.hasOwn(bundle.files, bundle.entry), 'export entry absent');
  const ids = new Set();
  for (const [name, value] of Object.entries(bundle.files)) {
    relative(name);
    need(value && hex(value.id) && typeof value.mime === 'string' && value.mime, 'invalid export file: ' + name);
    ids.add(value.id);
  }
  need(equal([...ids].sort(), Object.keys(bundle.contents).sort()), 'export content/file set mismatch');
}
/** Parse data only. Never evaluate the exported HTML or its JavaScript wrapper. */
export function parseStaticDemoHtml(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const text = bytes.toString('utf8');
  need(Buffer.from(text).equals(bytes), 'export is not exact UTF-8');
  const marker = ')({"schemaVersion":1,"entry":';
  const markerAt = text.indexOf(marker), end = text.lastIndexOf(');</script></body></html>');
  need(markerAt >= 0 && markerAt === text.lastIndexOf(marker) && end > markerAt, 'official single-file export envelope not found');
  const start = markerAt + 2, encoded = text.slice(start, end);
  const bundle = JSON.parse(encoded);
  checkBundle(bundle);
  need(scriptJSON(bundle) === encoded, 'export payload is not the canonical official serialization');
  const resources = new Map();
  for (const [id, encodedBytes] of Object.entries(bundle.contents)) {
    need(typeof encodedBytes === 'string', 'non-base64 export member');
    const value = Buffer.from(encodedBytes, 'base64');
    need(value.toString('base64') === encodedBytes && hash(value) === id, 'export member hash/base64 mismatch: ' + id);
    resources.set(id, value);
  }
  return {prefix: text.slice(0, start), suffix: text.slice(end), bundle, resources, sha256: hash(bytes), bytes: bytes.length};
}

/** Development/release preparation: reuse only explicitly supplied default-install members.
 * outputDir is fresh and external; installDirectory is where the resulting plain tree is later staged.
 * No source HTML, installation, historical proof, or production identity is changed.
 */
export async function compactStaticDemos({root, demos, availableFiles, outputDir, installDirectory = 'assets/runtime/static-demo-resources'}) {
  root = await fs.realpath(path.resolve(root)); relative(installDirectory);
  need(Array.isArray(demos) && demos.length && Array.isArray(availableFiles), 'demos and explicit default-install member list required');
  const byHash = new Map(), resourceRows = new Map(), unique = new Map(), recipes = [];
  const sources = [...new Map(availableFiles.map(value => [relative(typeof value === 'string' ? value : value.path), value])).entries()].sort(([a], [b]) => sortText(a, b));
  for (const [name, binding] of sources) {
    // A rebuilt resource tree must never refer back to a previous copy of itself.
    if (name === installDirectory || name.startsWith(installDirectory + '/')) continue;
    const expected = typeof binding === 'object' && binding.sha256 ? item(binding) : null;
    const bytes = await plain(root, name, expected), id = hash(bytes);
    if (!byHash.has(id)) byHash.set(id, {id, path: name, bytes: bytes.length, source: 'existing-default-member'});
  }
  const seenIds = new Set(), seenOutputs = new Set();
  for (const demo of [...demos].sort((a, b) => sortText(a.id, b.id))) {
    need(typeof demo.id === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(demo.id) && !seenIds.has(demo.id), 'invalid or duplicate demo id');
    relative(demo.outputPath); need(!seenOutputs.has(demo.outputPath), 'duplicate output');
    seenIds.add(demo.id); seenOutputs.add(demo.outputPath);
    const source = await fs.readFile(demo.file), parsed = parseStaticDemoHtml(source);
    const output = {path: demo.outputPath, sha256: parsed.sha256, bytes: parsed.bytes};
    for (const [id, bytes] of parsed.resources) {
      if (resourceRows.has(id)) continue;
      let row = byHash.get(id);
      if (!row) {
        const logical = Object.keys(parsed.bundle.files).find(name => parsed.bundle.files[name].id === id);
        const extension = path.posix.extname(logical).toLowerCase();
        need(/^\.[a-z0-9]+$/.test(extension), 'plain resource requires its original extension: ' + logical);
        const local = 'resources/' + id + extension;
        row = {id, path: installDirectory + '/' + local, bytes: bytes.length, source: 'unique-plain-resource'};
        unique.set(local, bytes);
      }
      resourceRows.set(id, row);
    }
    const recipe = {schemaVersion: RECIPE, output, prefix: parsed.prefix, suffix: parsed.suffix, bundle: {...parsed.bundle, contents: null}, contentOrder: [...parsed.resources.keys()]};
    const bytes = jsonBytes(recipe), local = 'recipes/' + demo.id + '.json';
    recipes.push({local, bytes, reference: {path: installDirectory + '/' + local, sha256: hash(bytes), bytes: bytes.length, output}});
  }
  const outputDirectories = [...new Set(recipes.map(row => path.posix.dirname(row.reference.output.path)))].sort(sortText);
  need(outputDirectories.every((a, i) => outputDirectories.every((b, j) => i === j || !b.startsWith(a + '/'))), 'output directories cannot nest');
  const manifest = {schemaVersion: SCHEMA, outputDirectories, recipes: recipes.map(row => row.reference), resources: [...resourceRows.values()].sort((a, b) => sortText(a.id, b.id))};
  const bytes = jsonBytes(manifest), target = await newExternalDirectory(root, outputDir);
  await fs.mkdir(path.join(target, 'recipes')); await fs.mkdir(path.join(target, 'resources'));
  for (const [name, value] of unique) await fs.writeFile(path.join(target, name), value, {flag: 'wx'});
  for (const recipe of recipes) await fs.writeFile(path.join(target, recipe.local), recipe.bytes, {flag: 'wx'});
  await fs.writeFile(path.join(target, 'manifest.json'), bytes, {flag: 'wx'});
  return {status: 'COMPACTED_EXACT_STATIC_EXPORTS', outputDir: target, installDirectory, manifest: {path: installDirectory + '/manifest.json', sha256: hash(bytes), bytes: bytes.length}, outputs: recipes.map(row => row.reference.output), outputDirectories, uniqueFiles: unique.size, uniqueBytes: [...unique.values()].reduce((sum, value) => sum + value.length, 0), recipeBytes: recipes.reduce((sum, row) => sum + row.bytes.length, 0), indexBytes: bytes.length, totalAddedBytes: [...unique.values()].reduce((sum, value) => sum + value.length, 0) + recipes.reduce((sum, row) => sum + row.bytes.length, 0) + bytes.length, reusedResources: resourceRows.size - unique.size};
}
async function loadManifest({root, manifestPath, manifestSha256}) {
  root = await fs.realpath(path.resolve(root));
  need(hex(manifestSha256), 'a separately frozen manifest SHA is required');
  const bytes = await plain(root, relative(manifestPath));
  need(hash(bytes) === manifestSha256, 'resource manifest hash mismatch');
  const manifest = JSON.parse(bytes);
  need(manifest.schemaVersion === SCHEMA && Array.isArray(manifest.recipes) && manifest.recipes.length && Array.isArray(manifest.resources), 'unsupported resource manifest');
  const outputs = [], seen = new Set();
  for (const ref of manifest.recipes) {
    item(ref, 'recipe'); item(ref.output, 'output');
    need(!seen.has(ref.output.path), 'duplicate manifest output'); seen.add(ref.output.path); outputs.push(ref.output);
  }
  const directories = [...new Set(outputs.map(row => path.posix.dirname(row.path)))].sort(sortText);
  need(equal(directories, manifest.outputDirectories) && directories.every(name => name !== '.') && directories.every((a, i) => directories.every((b, j) => i === j || !b.startsWith(a + '/'))), 'invalid output directory contract');
  const resources = new Map();
  for (const row of manifest.resources) {
    need(hex(row.id) && Number.isSafeInteger(row.bytes) && row.bytes >= 0 && !resources.has(row.id), 'invalid/duplicate plain resource');
    relative(row.path); need(['existing-default-member','unique-plain-resource'].includes(row.source), 'unknown resource source');
    resources.set(row.id, row);
  }
  return {root, manifest, outputs, resources, manifestRef: {path: manifestPath, sha256: manifestSha256, bytes: bytes.length}};
}
async function renderAll(config) {
  const loaded = await loadManifest(config), buffers = new Map(), rendered = [], used = new Set();
  for (const row of loaded.resources.values()) buffers.set(row.id, await plain(loaded.root, row.path, {sha256: row.id, bytes: row.bytes}));
  for (const reference of loaded.manifest.recipes) {
    const recipe = JSON.parse(await plain(loaded.root, reference.path, reference));
    need(recipe.schemaVersion === RECIPE && equal(recipe.output, reference.output) && typeof recipe.prefix === 'string' && typeof recipe.suffix === 'string' && recipe.bundle?.contents === null && Array.isArray(recipe.contentOrder), 'recipe differs from frozen output contract');
    const contents = {};
    for (const id of recipe.contentOrder) {
      need(hex(id) && buffers.has(id) && !Object.hasOwn(contents, id), 'missing/duplicate recipe resource: ' + id);
      contents[id] = buffers.get(id).toString('base64'); used.add(id);
    }
    const bundle = {...recipe.bundle, contents}; checkBundle(bundle);
    const bytes = Buffer.from(recipe.prefix + scriptJSON(bundle) + recipe.suffix);
    need(bytes.length === reference.output.bytes && hash(bytes) === reference.output.sha256, 'rehydrated whole HTML hash/size mismatch: ' + reference.output.path);
    rendered.push({output: reference.output, bytes});
  }
  need(equal([...used].sort(), [...loaded.resources.keys()].sort()), 'resource manifest includes unused content');
  return {...loaded, rendered};
}
export async function verifyStaticDemoResources(config) {
  const loaded = await renderAll(config);
  return {status: 'VERIFIED_EXACT_STATIC_DEMO_RESOURCES', manifest: loaded.manifest, manifestRef: loaded.manifestRef, outputs: loaded.outputs, outputDirectories: loaded.manifest.outputDirectories, resources: loaded.resources.size};
}
export async function materializeStaticDemos(config) {
  const loaded = await renderAll(config);
  const directory = await newExternalDirectory(loaded.root, config.outDir);
  for (const row of loaded.rendered) {
    const target = path.join(directory, ...row.output.path.split('/'));
    await fs.mkdir(path.dirname(target), {recursive: true});
    await fs.writeFile(target, row.bytes, {flag: 'wx'});
  }
  return {status: 'MATERIALIZED_EXACT_STATIC_DEMOS', directory, manifestRef: loaded.manifestRef, outputs: loaded.outputs, outputDirectories: loaded.manifest.outputDirectories};
}
async function listPlainFiles(root, relativeDirectory) {
  const result = [];
  async function walk(relativeName) {
    const absolute = path.join(root, ...relativeName.split('/')), stat = await fs.lstat(absolute);
    need(!stat.isSymbolicLink() && inside(root, await fs.realpath(absolute)), 'non-plain materialized path: ' + relativeName);
    if (stat.isFile()) result.push(relativeName);
    else if (stat.isDirectory()) for (const name of (await fs.readdir(absolute)).sort(sortText)) await walk(relativeName + '/' + name);
    else need(false, 'unexpected materialized member: ' + relativeName);
  }
  await walk(relativeDirectory); return result.sort(sortText);
}
/** Existing output is never repaired. allowMissing only accepts an entirely absent output directory. */
export async function verifyMaterializedStaticDemos({...config}) {
  const loaded = await loadManifest(config), directory = await fs.realpath(path.resolve(config.directory));
  const groups = [];
  for (const name of loaded.manifest.outputDirectories) {
    const expected = loaded.outputs.filter(row => path.posix.dirname(row.path) === name);
    const target = path.join(directory, ...name.split('/'));
    let exists = true; try { await fs.lstat(target); } catch (error) { if (error.code !== 'ENOENT') throw error; exists = false; }
    if (!exists) { need(config.allowMissing === true, 'materialized directory missing: ' + name); groups.push({directory: name, status: 'MISSING', outputs: expected}); continue; }
    const actual = await listPlainFiles(directory, name);
    need(equal(actual, expected.map(row => row.path).sort(sortText)), 'partial or extra materialized files: ' + name);
    for (const row of expected) await plain(directory, row.path, row);
    groups.push({directory: name, status: 'VERIFIED', outputs: expected});
  }
  return {status: groups.some(row => row.status === 'MISSING') ? 'MISSING_COMPLETE_DIRECTORIES' : 'VERIFIED_MATERIALIZED_STATIC_DEMOS', groups, manifestRef: loaded.manifestRef, outputs: loaded.outputs, outputDirectories: loaded.manifest.outputDirectories};
}
