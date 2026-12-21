import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const STATIC_DEMO_STORAGE_SCHEMA = 'prototype-builder.static-demo-resource-storage/v1';
export const STATIC_DEMO_STORAGE_DIRECTORY = 'assets/runtime/static-demo-resources';
export const STATIC_DEMO_STORAGE_MANIFEST = STATIC_DEMO_STORAGE_DIRECTORY + '/manifest.json';
export const STATIC_DEMO_STORAGE_CONTRACT = STATIC_DEMO_STORAGE_DIRECTORY + '/encoded-storage.json';
export const STATIC_DEMO_STORAGE_BUNDLE = STATIC_DEMO_STORAGE_DIRECTORY + '/resources.br';
export const STATIC_DEMO_STORAGE_MAX_DECODED_BYTES = 30_000_000;
const MAX_ENCODED_BYTES = 30_000_000;
const MAX_MANIFEST_BYTES = 4_000_000;
const MAX_CONTRACT_BYTES = 1_000_000;
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const inside = (root, target) => target === root || target.startsWith(root + path.sep);
const integer = (value, max, minimum = 0) => Number.isSafeInteger(value) && value >= minimum && value <= max;
const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
function reject(code, message) {
  const error = new Error('STATIC_DEMO_STORAGE_' + code + ': ' + message);
  error.code = 'STATIC_DEMO_STORAGE_' + code;
  throw error;
}
function need(condition, code, message) { if (!condition) reject(code, message); }
function shape(value, keys, label) {
  need(value && typeof value === 'object' && !Array.isArray(value) &&
    JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort()), 'CONTRACT', label);
}
function relative(value) {
  need(typeof value === 'string' && value && !value.startsWith('/') &&
    !/[\\:\x00-\x1f\x7f]/.test(value) &&
    value.split('/').every(part => part && part !== '.' && part !== '..'), 'PATH', String(value));
  return value;
}
function statMaybe(file) {
  try { return fs.lstatSync(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function boundary(value) {
  need(typeof value === 'string' && path.isAbsolute(value), 'BOUNDARY', 'absolute installation root required');
  const root = path.resolve(value), stat = statMaybe(root);
  need(stat?.isDirectory() && !stat.isSymbolicLink(), 'BOUNDARY', root);
  return fs.realpathSync(root);
}
function directory(root, name, {optional = false, create = false} = {}) {
  let current = root;
  if (name === '.') return current;
  relative(name);
  for (const part of name.split('/')) {
    current = path.join(current, part);
    let stat = statMaybe(current);
    if (!stat && create) {
      try { fs.mkdirSync(current, {mode: 0o755}); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      stat = statMaybe(current);
    }
    if (!stat && optional) return null;
    need(stat?.isDirectory() && !stat.isSymbolicLink(), 'DIRECTORY', name);
    need(inside(root, fs.realpathSync(current)), 'OUTSIDE', name);
  }
  return current;
}
function plain(root, name, expected = null, {optional = false, limit = MAX_ENCODED_BYTES} = {}) {
  relative(name);
  const parent = directory(root, path.posix.dirname(name), {optional});
  if (!parent) return null;
  const target = path.join(root, name), stat = statMaybe(target);
  if (!stat && optional) return null;
  need(stat?.isFile() && !stat.isSymbolicLink(), stat ? 'FILE' : 'MISSING', name);
  need(inside(root, fs.realpathSync(target)), 'OUTSIDE', name);
  need(stat.size <= limit, 'LIMIT', name);
  if (expected) need(stat.size === expected.bytes, 'IDENTITY', name);
  const fd = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(fd);
    need(opened.isFile() && opened.dev === stat.dev && opened.ino === stat.ino &&
      opened.size === stat.size, 'CHANGED', name);
    const bytes = fs.readFileSync(fd), after = fs.fstatSync(fd);
    need(after.size === opened.size && after.mtimeMs === opened.mtimeMs &&
      bytes.length === opened.size, 'CHANGED', name);
    if (expected) need(bytes.length === expected.bytes && hash(bytes) === expected.sha256, 'IDENTITY', name);
    return bytes;
  } finally { fs.closeSync(fd); }
}
function parse(bytes, label) {
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { reject('JSON', label); }
}
function manifestMembers(manifest) {
  need(manifest?.schemaVersion === 'prototype-builder.static-demo-resources/v1' &&
    Array.isArray(manifest.resources), 'MANIFEST', 'unsupported resource manifest');
  const ids = new Set(), paths = new Set(), rows = [];
  for (const row of manifest.resources) {
    need(row && hex(row.id) && integer(row.bytes, STATIC_DEMO_STORAGE_MAX_DECODED_BYTES) &&
      ['unique-plain-resource', 'existing-default-member'].includes(row.source), 'MANIFEST', 'invalid resource');
    relative(row.path);
    need(!ids.has(row.id) && !paths.has(row.path), 'MANIFEST', 'duplicate resource');
    ids.add(row.id); paths.add(row.path);
    if (row.source !== 'unique-plain-resource') continue;
    const prefix = STATIC_DEMO_STORAGE_DIRECTORY + '/resources/' + row.id;
    need(row.path.startsWith(prefix) && /^\.[a-z0-9]+$/.test(row.path.slice(prefix.length)),
      'PATH', 'noncanonical unique resource: ' + row.path);
    rows.push({path: row.path, id: row.id, bytes: row.bytes});
  }
  need(rows.length > 0 && rows.length <= 2000, 'MANIFEST', 'invalid unique resource count');
  return rows.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
function binding(value, expectedPath, max, label) {
  shape(value, ['path', 'bytes', 'sha256'], label);
  need(value.path === expectedPath && integer(value.bytes, max, 1) && hex(value.sha256), 'CONTRACT', label);
}
function decode(encoded, contract) {
  let result;
  try { result = zlib.brotliDecompressSync(encoded, {info: true, maxOutputLength: contract.decoded.bytes}); }
  catch (error) { reject('DECODE', error.message); }
  need(result.engine.bytesWritten === encoded.length, 'TRAILING', 'encoded bytes were not fully consumed');
  need(result.buffer.length === contract.decoded.bytes && hash(result.buffer) === contract.decoded.sha256,
    'IDENTITY', 'decoded archive');
  for (const row of contract.members) {
    const member = result.buffer.subarray(row.offset, row.offset + row.bytes);
    need(member.length === row.bytes && hash(member) === row.id, 'IDENTITY', row.path);
  }
  return result.buffer;
}
function load(rootValue) {
  const root = boundary(rootValue);
  const contractBytes = plain(root, STATIC_DEMO_STORAGE_CONTRACT, null, {optional: true, limit: MAX_CONTRACT_BYTES});
  if (!contractBytes) {
    const orphan = plain(root, STATIC_DEMO_STORAGE_BUNDLE, null, {optional: true});
    need(!orphan, 'ORPHAN', 'bundle exists without storage contract');
    return null;
  }
  const contract = parse(contractBytes, 'storage contract');
  shape(contract, ['schema', 'manifest', 'encoded', 'decoded', 'members'], 'storage contract');
  need(contract.schema === STATIC_DEMO_STORAGE_SCHEMA, 'CONTRACT', 'unsupported storage version');
  binding(contract.manifest, STATIC_DEMO_STORAGE_MANIFEST, MAX_MANIFEST_BYTES, 'manifest binding');
  shape(contract.encoded, ['codec', 'path', 'bytes', 'sha256'], 'encoded binding');
  need(contract.encoded.codec === 'brotli' && contract.encoded.path === STATIC_DEMO_STORAGE_BUNDLE &&
    integer(contract.encoded.bytes, MAX_ENCODED_BYTES, 1) && hex(contract.encoded.sha256), 'CONTRACT', 'encoded binding');
  shape(contract.decoded, ['bytes', 'sha256'], 'decoded binding');
  need(integer(contract.decoded.bytes, STATIC_DEMO_STORAGE_MAX_DECODED_BYTES, 1) &&
    hex(contract.decoded.sha256), 'LIMIT', 'decoded binding');
  const manifestBytes = plain(root, STATIC_DEMO_STORAGE_MANIFEST, contract.manifest, {limit: MAX_MANIFEST_BYTES});
  const expected = manifestMembers(parse(manifestBytes, 'resource manifest'));
  need(Array.isArray(contract.members) && contract.members.length === expected.length, 'MEMBERS', 'resource set mismatch');
  let offset = 0;
  for (let index = 0; index < expected.length; index++) {
    const row = contract.members[index], original = expected[index];
    shape(row, ['path', 'id', 'bytes', 'offset'], 'member ' + index);
    need(row.path === original.path && row.id === original.id && row.bytes === original.bytes &&
      integer(row.offset, STATIC_DEMO_STORAGE_MAX_DECODED_BYTES) && row.offset === offset, 'MEMBERS', 'resource mapping mismatch: ' + index);
    offset += row.bytes;
    need(offset <= STATIC_DEMO_STORAGE_MAX_DECODED_BYTES, 'LIMIT', 'member bounds');
  }
  need(offset === contract.decoded.bytes, 'MEMBERS', 'decoded length differs from contiguous member set');
  const encoded = plain(root, STATIC_DEMO_STORAGE_BUNDLE, contract.encoded);
  const decoded = decode(encoded, contract);
  // Exclusion is valid only if every existing original is already exact.
  const existing = contract.members.map(row => ({
    path: row.path,
    exists: plain(root, row.path, {bytes: row.bytes, sha256: row.id}, {optional: true, limit: row.bytes}) !== null,
  }));
  return {root, contract, contractBytes, decoded, existing};
}
function publicInspection(state) {
  if (!state) return null;
  const {contract, contractBytes, existing} = state;
  return {
    status: 'VERIFIED',
    manifestPath: STATIC_DEMO_STORAGE_MANIFEST,
    contractPath: STATIC_DEMO_STORAGE_CONTRACT,
    contractSha256: hash(contractBytes),
    encoded: {...contract.encoded},
    decoded: {...contract.decoded},
    members: contract.members.map(row => ({...row})),
    exclusions: contract.members.map(row => row.path),
    existingCount: existing.filter(row => row.exists).length,
    missingCount: existing.filter(row => !row.exists).length,
  };
}
/** A legacy installation has neither sidecar nor bundle. Every other state is verified or rejected. */
export function inspectStaticDemoResourceStorage(root, {verify = true} = {}) {
  need(verify === true, 'VERIFICATION', 'storage verification cannot be disabled');
  return publicInspection(load(root));
}
function publish(root, row, bytes) {
  directory(root, path.posix.dirname(row.path), {create: true});
  const expected = {bytes: row.bytes, sha256: row.id};
  if (plain(root, row.path, expected, {optional: true, limit: row.bytes})) return 'VERIFIED_EXISTING';
  const target = path.join(root, row.path);
  const temporary = target + '.storage-' + crypto.randomUUID() + '.tmp';
  let fd, owned;
  try {
    fd = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL |
      (fs.constants.O_NOFOLLOW || 0), 0o644);
    owned = fs.fstatSync(fd);
    directory(root, path.posix.dirname(row.path));
    need(inside(root, fs.realpathSync(temporary)), 'OUTSIDE', row.path);
    fs.writeFileSync(fd, bytes);
    if (process.platform !== 'win32') fs.fchmodSync(fd, 0o644);
    fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    directory(root, path.posix.dirname(row.path));
    try { fs.linkSync(temporary, target); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    plain(root, row.path, expected, {limit: row.bytes});
    return 'RESTORED_MISSING';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    const stat = statMaybe(temporary);
    if (owned && stat?.isFile() && stat.dev === owned.dev && stat.ino === owned.ino &&
      inside(root, fs.realpathSync(temporary))) fs.unlinkSync(temporary);
  }
}
/** Validate all inputs before publishing; an incorrect existing original is never overwritten. */
export function restoreStaticDemoResourceStorage(root) {
  const state = load(root);
  if (!state) return {status: 'ABSENT', restoredCount: 0, members: []};
  const results = state.contract.members.map(row => ({
    path: row.path, id: row.id, bytes: row.bytes,
    status: publish(state.root, row, state.decoded.subarray(row.offset, row.offset + row.bytes)),
  }));
  const restoredCount = results.filter(row => row.status === 'RESTORED_MISSING').length;
  return {...publicInspection(state), status: restoredCount ? 'RESTORED_MISSING' : 'VERIFIED_EXISTING', existingCount: results.length, missingCount: 0, restoredCount, results};
}
/** Restore just one named member with the same manifest, stream and file verification as a full restore. */
export function restoreStaticDemoResourceMember(root, name) {
  const state = load(root);
  const row = state?.contract.members.find(item => item.path === name);
  if (!row) return null;
  return publish(state.root, row, state.decoded.subarray(row.offset, row.offset + row.bytes));
}

/** Build-only, deterministic encoding. This function does not write or remove any file. */
export function buildStaticDemoResourceStorage(rootValue) {
  const root = boundary(rootValue);
  const manifestBytes = plain(root, STATIC_DEMO_STORAGE_MANIFEST, null, {limit: MAX_MANIFEST_BYTES});
  const rows = manifestMembers(parse(manifestBytes, 'resource manifest'));
  let offset = 0;
  const chunks = [], members = rows.map(row => {
    const bytes = plain(root, row.path, {bytes: row.bytes, sha256: row.id}, {limit: row.bytes});
    chunks.push(bytes);
    const member = {...row, offset}; offset += row.bytes;
    need(offset <= STATIC_DEMO_STORAGE_MAX_DECODED_BYTES, 'LIMIT', 'decoded archive');
    return member;
  });
  need(offset > 0, 'LIMIT', 'empty decoded archive');
  const decoded = Buffer.concat(chunks);
  const encoded = zlib.brotliCompressSync(decoded, {params: {
    [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
    [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
    [zlib.constants.BROTLI_PARAM_SIZE_HINT]: decoded.length,
  }});
  need(encoded.length <= MAX_ENCODED_BYTES, 'LIMIT', 'encoded archive');
  const contract = {
    schema: STATIC_DEMO_STORAGE_SCHEMA,
    manifest: {path: STATIC_DEMO_STORAGE_MANIFEST, bytes: manifestBytes.length, sha256: hash(manifestBytes)},
    encoded: {codec: 'brotli', path: STATIC_DEMO_STORAGE_BUNDLE, bytes: encoded.length, sha256: hash(encoded)},
    decoded: {bytes: decoded.length, sha256: hash(decoded)},
    members,
  };
  decode(encoded, contract);
  return {contract, contractBytes: jsonBytes(contract), encoded};
}
