import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { insertEvent, withWriteTransaction } from '../../core/src/task-runtime/store.mjs';
export const DOMAIN_MEMORY = 'memory.domain-snapshot';
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const requireValue = (ok, message) => { if (!ok) throw Object.assign(new Error(message), { code: 'MEMORY_DOMAIN_REFERENCE_INVALID' }); };
function bytesAt(file) {
  requireValue(fs.realpathSync(file) === path.resolve(file) && fs.lstatSync(file).isFile(), 'domain reference must resolve to an ordinary file');
  return fs.readFileSync(file);
}
// Captured from the real builder's immutable generation, never from a progress payload.
export function captureDomainReference({ project, built, projectId, taskId, revision, attemptId }) {
  const directory = path.resolve(built.directory);
  const manifestBytes = bytesAt(path.join(directory, 'manifest.json'));
  requireValue(hash(manifestBytes) === built.generation, 'domain generation manifest changed');
  const manifest = JSON.parse(manifestBytes);
  const snapshotBytes = bytesAt(path.join(directory, 'source-store.json'));
  requireValue(hash(snapshotBytes) === manifest.sourceStoreSha256, 'domain snapshot digest mismatch');
  requireValue(hash(bytesAt(path.join(project, 'memory/store.json'))) === manifest.sourceStoreSha256, 'domain source changed during closeout');
  const snapshot = JSON.parse(snapshotBytes);
  const dependencies = new Map();
  const capture = (file, expected) => {
    const resolved = path.resolve(project, file), bytes = bytesAt(resolved);
    requireValue(hash(bytes) === expected, 'domain source/evidence digest mismatch: ' + file);
    dependencies.set(resolved, { file: resolved, sha256: hash(bytes) });
    return bytes;
  };
  for (const source of snapshot.sources) capture(source.locator, source.checksum);
  for (const run of snapshot.runs) {
    for (const key of run.sources) requireValue(snapshot.sources.find(s => s.id === key)?.checksum === run.sourceChecksums[key], 'run source binding mismatch');
    for (const evidence of run.evidence) {
      capture(evidence.file, evidence.checksum);
      if (evidence.manifestSha256) {
        const file = evidence.deliveryManifest || evidence.artifactManifest;
        const artifact = JSON.parse(capture(file, evidence.manifestSha256));
        for (const [rel, digest] of Object.entries(artifact.hashes || {})) capture(path.resolve(project, path.dirname(file), rel), digest);
      }
    }
  }
  for (const rule of snapshot.rules) capture('ref/learned/' + rule.id + '.md', rule.fileChecksum);
  const reference = { projectId, taskId, revision, attemptId, directory, generation: built.generation,
    sourceStoreSha256: manifest.sourceStoreSha256, dependencies: [...dependencies.values()] };
  verifyDomainReference(reference);
  return reference;
}
export function verifyDomainReference(reference) {
  const manifestBytes = bytesAt(path.join(reference.directory, 'manifest.json'));
  requireValue(hash(manifestBytes) === reference.generation, 'domain manifest digest mismatch');
  const manifest = JSON.parse(manifestBytes);
  requireValue(manifest.sourceStoreSha256 === reference.sourceStoreSha256, 'domain snapshot binding mismatch');
  const files = [];
  for (const row of manifest.files) {
    requireValue(!path.isAbsolute(row.path) && !row.path.split('/').includes('..'), 'domain file path invalid');
    const bytes = bytesAt(path.join(reference.directory, row.path));
    requireValue(hash(bytes) === row.sha256 && bytes.length === row.bytes, 'domain file digest mismatch: ' + row.path);
    files.push({ ...row, bytes });
  }
  requireValue(hash(files.find(f => f.path === 'source-store.json')?.bytes ?? '') === reference.sourceStoreSha256, 'domain source bytes mismatch');
  requireValue(files.some(f => f.path === 'wiki/index.md') && files.some(f => f.path === 'graph/nodes.json'), 'domain views missing');
  const summary = JSON.parse(files.find(f => f.path === 'graph/summary.json')?.bytes ?? '{}');
  requireValue(summary.validation?.status === 'PASS', 'domain builder validation not PASS');
  for (const dep of reference.dependencies) requireValue(hash(bytesAt(dep.file)) === dep.sha256, 'domain dependency changed: ' + dep.file);
  return files;
}
export function recordDomainReference(store, reference) {
  return withWriteTransaction(store, () => {
    const prior = store.db.prepare('SELECT o.seq,o.message_id,o.payload_json FROM outbox o JOIN events e ON e.seq=o.seq WHERE o.kind=? AND o.attempt_id=? AND e.project_id=?').all(DOMAIN_MEMORY, reference.attemptId, reference.projectId)
      .find(row => JSON.parse(row.payload_json).generation === reference.generation);
    if (prior) {
      requireValue(prior.payload_json === JSON.stringify(reference), 'domain repeated generation reference changed');
      return { seq: prior.seq, messageId: prior.message_id, generation: reference.generation, replayed: true };
    }
    const seq = insertEvent(store, { attemptId: reference.attemptId, projectId: reference.projectId,
      taskId: reference.taskId, revision: reference.revision, kind: DOMAIN_MEMORY, payload: reference });
    store.db.prepare('INSERT INTO outbox (message_id,seq,attempt_id,kind,payload_json,created_at) VALUES (?,?,?,?,?,?)')
      .run('memory-domain-' + seq, seq, reference.attemptId, DOMAIN_MEMORY, JSON.stringify(reference), new Date().toISOString());
    return { seq, messageId: 'memory-domain-' + seq, generation: reference.generation };
  });
}
