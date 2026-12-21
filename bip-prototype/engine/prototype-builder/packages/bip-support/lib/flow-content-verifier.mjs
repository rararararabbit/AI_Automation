import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { verifiedStageArtifacts } from '../../core/src/workflow/stages.mjs';
import { LEGACY_STATE_DIRS, PRODUCT_STATE_DIR } from '../../core/src/product-identity.mjs';
import { verifyBusinessFlowCheckpoint } from './business-flow-diagram-choice.mjs';
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// Host assembly only; runner result cannot select the checker or provide its conclusion.
export async function verifyFlowStageContent({ store, projectId, taskId, revision, attemptId, notApplicable, artifacts }) {
  if (notApplicable) {
    const owner = store.db.prepare('SELECT attempt_id FROM artifact_refs WHERE artifact_id=?').get(artifacts?.['business-flow-diagram']?.artifactId ?? '');
    if (!owner) throw new Error('复用flow checkpoint缺可信产物登记');
    attemptId = owner.attempt_id;
  }
  const read = verifiedStageArtifacts(store, { attemptId, projectId, subject: { taskId, revision } });
  const descriptor = read.verified['business-flow-diagram'];
  if (!descriptor) throw new Error('flow checkpoint描述符没有当前attempt COMMITTED登记');
  const doc = JSON.parse(fs.readFileSync(path.join(read.root, 'business-flow-diagram'), 'utf8'));
  if (typeof doc.diagramId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(doc.diagramId) || typeof doc.sourceRevision !== 'string' || !/^[A-Za-z0-9_-]+$/.test(doc.sourceRevision)) throw new Error('flow checkpoint描述符缺有效diagramId/sourceRevision');
  const prefixes = [PRODUCT_STATE_DIR, ...LEGACY_STATE_DIRS].map(state => `${state}/diagrams/${doc.diagramId}/revisions/${doc.sourceRevision}`);
  const prefix = prefixes.find(candidate => read.verified[`${candidate}/source-manifest.json`]);
  if (!prefix) throw new Error('checkpoint manifest缺当前attempt COMMITTED登记');
  const manifestPath = `${prefix}/source-manifest.json`;
  const manifest = JSON.parse(fs.readFileSync(path.join(read.root, manifestPath), 'utf8'));
  const required = ['diagram.drawio','bindings.json','graph.json','source-check.json'];
  const allowed = new Set([...required,'evidence.private.json']);
  if (!Array.isArray(manifest.files) || required.some(name => !manifest.files.includes(name)) || manifest.files.some(name => !allowed.has(name)) || new Set(manifest.files).size !== manifest.files.length) throw new Error('checkpoint manifest文件集合与真实图稿闭包不符');
  const facts = {};
  for (const name of [...manifest.files,'source-manifest.json']) {
    const logical = `${prefix}/${name}`;
    const fact = read.verified[logical];
    if (!fact) throw new Error(`flow checkpoint文件缺当前attempt COMMITTED登记：${logical}`);
    const bytes = fs.readFileSync(path.join(read.root, logical));
    if (sha256(bytes) !== fact.sha256) throw new Error(`flow checkpoint文件在核验中漂移：${logical}`);
    facts[name] = fact;
  }
  const { loaded, vertices, bound } = await verifyBusinessFlowCheckpoint({ project: read.root, diagramId: doc.diagramId, sourceRevision: doc.sourceRevision });
  for (const [name,fact] of Object.entries(facts)) if (sha256(fs.readFileSync(path.join(read.root,prefix,name))) !== fact.sha256) throw new Error('checkpoint核验后字节漂移');
  return { ok: true, diagramId: doc.diagramId, sourceRevision: doc.sourceRevision, descriptor, files: facts, manifestSha256: loaded.manifestSha256, businessVertices: vertices.size, boundBusinessNodes: bound.length };
}
async function verifyFlowChoice({ store, projectId, taskId, revision, attemptId, preFacts }) {
  const read = verifiedStageArtifacts(store, { attemptId, projectId, subject: { taskId, revision } });
  const fact = read.verified['flow-choice'];
  if (!fact || fact.sha256 !== preFacts?.source?.sha256) throw new Error('skip决策产物与可信当前选择来源不同');
  const choice = JSON.parse(fs.readFileSync(path.join(read.root,'flow-choice'),'utf8'));
  if (choice.choice !== 'skip' || choice.taskId !== taskId || Number(choice.revision) !== revision) throw new Error('skip不是当前任务修订的显式选择');
  return { ok:true, diagramApplicable:false, reason:'本修订用户显式skip；不生成、不声称已有图稿', choice:fact };
}
export const flowCompletionVerifiers = Object.freeze({ 'business-flow-checkpoint.v1': verifyFlowStageContent, 'business-flow-choice.v1': verifyFlowChoice });
