import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { PRODUCT_STATE_DIR } from '../../../core/src/product-identity.mjs';

export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const canonical = value => JSON.stringify(sort(value));
function sort(value) {
  if (Array.isArray(value)) return value.map(sort);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sort(value[key])]));
}
export function requireValue(ok, message) { if (!ok) throw new Error(`Diagram: ${message}`); }
export const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value) && !['.', '..', '__proto__', 'constructor', 'prototype'].includes(value);

export async function atomicWrite(file, value) {
  const target = path.resolve(file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, value);
    await fs.rename(temp, target);
  } finally { await fs.rm(temp, { force: true }); }
}

export async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

export async function realProjectFile(root, candidate, { mustExist = true } = {}) {
  const project = await fs.realpath(path.resolve(root));
  const relative = safeRelative(candidate);
  const input = path.resolve(project, relative);
  let probe = input;
  const missing = [];
  for (;;) {
    try { await fs.access(probe); break; }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (mustExist && probe === input) throw error;
      missing.unshift(path.basename(probe));
      const parent = path.dirname(probe);
      requireValue(parent !== probe, `path cannot be resolved: ${candidate}`);
      probe = parent;
    }
  }
  const resolved = path.join(await fs.realpath(probe), ...missing);
  requireValue(resolved === project || resolved.startsWith(project + path.sep), `path escapes project: ${candidate}`);
  return resolved;
}

export async function fileInfo(file) {
  const data = await fs.readFile(file);
  return { bytes: data.length, sha256: sha256(data) };
}

export async function allFiles(root, prefix = '') {
  const result = [];
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    if (entry.isDirectory()) result.push(...await allFiles(path.join(root, entry.name), relative + '/'));
    else if (entry.isFile()) result.push(relative);
  }
  return result.sort();
}

export async function acquireWriterLock(project, diagramId) {
  requireValue(validId(diagramId), 'invalid diagramId');
  const root = await fs.realpath(path.resolve(project));
  const lock = path.join(root, PRODUCT_STATE_DIR, 'diagrams', '.locks', diagramId);
  await fs.mkdir(path.dirname(lock), { recursive: true });
  try { await fs.mkdir(lock); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const owner = await readJson(path.join(lock, 'owner.json')).catch(() => ({}));
    let alive = false;
    if (Number.isInteger(owner.pid) && owner.pid > 0) {
      try { process.kill(owner.pid, 0); alive = true; } catch {}
    }
    requireValue(!alive, `diagram is being updated by pid ${owner.pid}`);
    await fs.rm(lock, { recursive: true, force: true });
    await fs.mkdir(lock, { recursive: false });
  }
  await atomicWrite(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, project: root, diagramId, acquiredAt: new Date().toISOString() }, null, 2) + '\n');
  return { lock, release: () => fs.rm(lock, { recursive: true, force: true }) };
}

export function safeRelative(relative) {
  requireValue(typeof relative === 'string' && relative && !path.isAbsolute(relative), 'relative path required');
  const normalized = relative.split('\\').join('/');
  requireValue(!normalized.split('/').includes('..') && !/^\w+:/.test(normalized), `unsafe relative path: ${relative}`);
  return normalized;
}

export function htmlEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
