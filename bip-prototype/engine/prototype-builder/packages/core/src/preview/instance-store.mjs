// RunStore 持久预览实例登记（11.2/11.6）——隔离副本。
// 信任边界：Core 不 import Pack。可信宿主在创建服务时一次注入 verifyIssued(handle)->不可变快照、
// 以及 verifyOwnership({ instanceId, challenge, proof })->boolean；register/recordHealth 请求不得自带/替换校验器。
// 只有真实 startBoundPreviewInstance 成功路径登记的原对象才有快照；任意对象/克隆/自述 health/改字段一律拒绝。
// 网络健康打在已签发 loopback URL 上，不信任 handle.health()。
// 拥有权（本次修复）：instanceId 与 port 都是公开信息（库与事件里可见），单靠它们不能证明「此刻在端口上的是当初签发的那一个」。
// 因此每次重探都现生成一个随机质询，只接受经可信签发方可校验的 HMAC 应答；重放旧应答、照抄质询串一律不成立。
import crypto from 'node:crypto';
import http from 'node:http';
import { withWriteTransaction, insertEvent, readTask } from '../task-runtime/store.mjs';

export const PREVIEW_INSTANCE_RUN_STATES = Object.freeze(['STARTING', 'HEALTHY', 'UNHEALTHY', 'INSTANCE_LOST', 'CLOSED']);

// 健康协议常量（Core 定契约、Pack 实现，避免两边各写一份而漂移）。
export const OWNERSHIP_CHALLENGE_PARAM = '__yd_ownership_challenge';

export class InstanceStoreFailure extends Error {
  constructor(code, message, detail = null) {
    super(message);
    this.name = 'InstanceStoreFailure';
    this.code = code;
    this.detail = detail;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const nowIso = () => new Date().toISOString();

function bodyDigest({ project, task, candidate, revision, manifestSha256, rootPath, port }) {
  return sha256(JSON.stringify({ project, task, candidate, revision, manifestSha256, rootPath, port }));
}

// 只探测已签发快照里的 loopback URL；校验 healthz 200 + ok:true + instance===快照 instanceId，
// 并在同一次请求里完成拥有权质询-应答：本次现生成随机质询，只接受经可信签发方校验通过的 HMAC 证明。
// 为什么必须多这一步：instanceId 与 port 在库与事件里都是公开信息，任何占用了该端口的进程都能照抄出来；
// 「答对这一串」只证明读到了这些公开信息，不证明它是当初签发的那一个实例。
function probeOwnedHealth({ base, healthPath, instanceId, verifyOwnership }) {
  const challenge = crypto.randomBytes(32).toString('hex');
  const target = `${base}${healthPath}?${OWNERSHIP_CHALLENGE_PARAM}=${encodeURIComponent(challenge)}`;
  return new Promise(resolve => {
    const req = http.get(target, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve({ alive: false, reason: `healthz ${res.statusCode}` });
        let parsed; try { parsed = JSON.parse(Buffer.concat(chunks).toString()); } catch { return resolve({ alive: false, reason: 'healthz 非 JSON' }); }
        if (parsed.ok !== true) return resolve({ alive: false, reason: 'healthz 缺 ok:true' });
        if (parsed.instance !== instanceId) return resolve({ alive: false, reason: 'healthz 实例标识与登记不符' });
        // 质询必须是本次刚下发的这一个：换了质询的旧应答不可复用（重放无效）。
        if (parsed.challenge !== challenge) return resolve({ alive: false, reason: 'healthz 质询不是本次下发（重放旧应答不成立）' });
        if (typeof parsed.proof !== 'string' || parsed.proof === '') return resolve({ alive: false, reason: 'healthz 未给出拥有权证明' });
        if (verifyOwnership({ instanceId, challenge, proof: parsed.proof }) !== true) {
          return resolve({ alive: false, reason: '拥有权证明未通过可信签发校验（端口上的响应者不是当初签发的实例）' });
        }
        resolve({ alive: true });
      });
    });
    req.on('error', err => resolve({ alive: false, reason: err.code ?? err.message }));
    req.setTimeout(1500, () => { req.destroy(); resolve({ alive: false, reason: 'healthz 超时' }); });
  });
}

// 拥有权依据缺失时必须明确失败：没有可信签发依据就重探，等于把认领权交给任何占用该端口的人。
function assertOwnershipVerifier(verifyOwnership) {
  if (typeof verifyOwnership !== 'function') {
    throw new InstanceStoreFailure('OWNERSHIP_UNVERIFIABLE', '缺少可信拥有权校验器（verifyOwnership）：instanceId+port 属公开信息，不能据此授予 HEALTHY');
  }
}

function assertRealSubject(store, { project, task, revision }) {
  if (!readTask(store.db, task, project)) throw new InstanceStoreFailure('SUBJECT_NOT_FOUND', `任务 ${task}/${project} 未登记`);
  if (!store.db.prepare('SELECT 1 AS hit FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(task, project, revision)) {
    throw new InstanceStoreFailure('SUBJECT_NOT_FOUND', `修订 ${project}/${task}@${revision} 未登记规格`);
  }
}

function maybeOutbox(store, { attemptId, seq, kind, payload }) {
  if (!attemptId) return;
  const messageId = `run-${seq}-${nowIso()}`;
  store.db.prepare('INSERT INTO outbox (message_id, seq, attempt_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(messageId, seq, attemptId, kind, JSON.stringify(payload), nowIso());
}

function publicRow(row) {
  if (!row) return null;
  return {
    instanceId: row.instance_id, projectId: row.project_id, taskId: row.task_id, revision: row.revision,
    candidate: row.candidate, manifestSha256: row.manifest_sha256, rootPath: row.root_path, port: row.port,
    state: row.state, healthCheckedAt: row.health_checked_at, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

// 可信宿主一次注入；请求侧 register/recordHealth 不接受/替换校验器。
export function createPreviewInstanceStore({ verifyIssued, verifyOwnership = null } = {}) {
  if (typeof verifyIssued !== 'function') {
    throw new InstanceStoreFailure('VERIFIER_REQUIRED', 'instance-store 必须由可信宿主注入 verifyIssued；请求不得自带/替换');
  }
  return {
    register: (store, args = {}) => registerPreviewInstanceRun(store, { ...args, verifyIssued, verifyOwnership }),
    get: (store, args = {}) => getPreviewInstanceRun(store, args),
    list: (store, args = {}) => listPreviewInstanceRuns(store, args),
    recordHealth: (store, args = {}) => recordPreviewInstanceRunHealth(store, { ...args, verifyOwnership }),
  };
}

// 取快照并核现场绑定一致；快照是唯一事实来源。
function resolveIssued(handle, verifyIssued) {
  const snap = verifyIssued(handle);
  if (!snap || typeof snap !== 'object') {
    throw new InstanceStoreFailure('HANDLE_NOT_ISSUED', 'handle 不在可信启动已签发记录中：任意对象/克隆/自述 health 均拒绝');
  }
  if (handle.instanceId !== snap.instanceId || handle.root !== snap.root || handle.port !== snap.port ||
      handle.base !== snap.base || handle.manifestDigest !== snap.manifestSha256 ||
      handle.identity?.project !== snap.project || handle.identity?.task !== snap.task ||
      handle.identity?.revision !== snap.revision || handle.identity?.candidate !== snap.candidate) {
    throw new InstanceStoreFailure('HANDLE_TAMPERED', 'handle 现场绑定字段与已签发快照不一致');
  }
  return snap;
}

export async function registerPreviewInstanceRun(store, { handle, attemptId = null, verifyIssued, verifyOwnership = null } = {}) {
  if (typeof verifyIssued !== 'function') {
    throw new InstanceStoreFailure('VERIFIER_REQUIRED', 'register 必须经 createPreviewInstanceStore 注入校验器；请求不得自带');
  }
  assertOwnershipVerifier(verifyOwnership);
  const snap = resolveIssued(handle, verifyIssued);
  const subject = { project: snap.project, task: snap.task, revision: snap.revision, candidate: snap.candidate };
  assertRealSubject(store, subject);
  const probe = await probeOwnedHealth({ base: snap.base, healthPath: snap.healthPath, instanceId: snap.instanceId, verifyOwnership });
  if (!probe.alive) throw new InstanceStoreFailure('HEALTH_PROBE_FAILED', `登记前真实网络探测失败：${probe.reason}`);
  const healthCheckedAt = nowIso();
  const digest = bodyDigest({ project: snap.project, task: snap.task, candidate: snap.candidate, revision: snap.revision, manifestSha256: snap.manifestSha256, rootPath: snap.root, port: snap.port });

  return withWriteTransaction(store, () => {
    assertRealSubject(store, subject);
    const existing = store.db.prepare('SELECT instance_id, body_digest, state, health_checked_at FROM preview_instance_runs WHERE instance_id = ?').get(snap.instanceId);
    if (existing) {
      if (existing.body_digest !== digest) {
        throw new InstanceStoreFailure('INSTANCE_BODY_CONFLICT', `同一启动身份 ${snap.instanceId} 绑定正文变了`);
      }
      const orig = store.db.prepare("SELECT seq FROM events WHERE kind = 'preview.instance.registered' AND json_extract(payload_json, '$.instanceId') = ? ORDER BY seq ASC LIMIT 1").get(snap.instanceId);
      return { instanceId: snap.instanceId, state: existing.state, healthCheckedAt: existing.health_checked_at, seq: orig?.seq ?? null, idempotent: true };
    }
    store.db.prepare(`INSERT INTO preview_instance_runs (instance_id, task_id, project_id, revision, candidate, manifest_sha256, root_path, port, state, health_checked_at, body_digest, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(snap.instanceId, snap.task, snap.project, snap.revision, snap.candidate, snap.manifestSha256, snap.root, snap.port, 'HEALTHY', healthCheckedAt, digest, nowIso(), nowIso());
    const seq = insertEvent(store, { attemptId, projectId: snap.project, taskId: snap.task, revision: snap.revision, kind: 'preview.instance.registered', payload: { instanceId: snap.instanceId, candidate: snap.candidate, manifestSha256: snap.manifestSha256, rootPath: snap.root, port: snap.port, state: 'HEALTHY', healthCheckedAt } });
    maybeOutbox(store, { attemptId, seq, kind: 'preview.instance.registered', payload: { instanceId: snap.instanceId, state: 'HEALTHY' } });
    return { instanceId: snap.instanceId, state: 'HEALTHY', healthCheckedAt, seq, idempotent: false };
  }, { label: 'registerPreviewInstanceRun' });
}

export function getPreviewInstanceRun(store, { instanceId } = {}) {
  if (!instanceId) throw new InstanceStoreFailure('INSTANCE_REQUIRED', 'get 需要 instanceId');
  const row = store.db.prepare('SELECT * FROM preview_instance_runs WHERE instance_id = ?').get(instanceId);
  return { present: Boolean(row), ...(publicRow(row) ?? {}) };
}

export function listPreviewInstanceRuns(store, { projectId, taskId, revision } = {}) {
  if (!projectId || !taskId || !Number.isInteger(revision)) throw new InstanceStoreFailure('SUBJECT_REQUIRED', 'list 需要完整 project/task/revision');
  const rows = store.db.prepare('SELECT * FROM preview_instance_runs WHERE project_id = ? AND task_id = ? AND revision = ? ORDER BY created_at ASC, instance_id ASC').all(projectId, taskId, revision);
  return rows.map(publicRow);
}

export async function recordPreviewInstanceRunHealth(store, { instanceId, attemptId = null, health: suppliedHealth, verifyOwnership = null } = {}) {
  if (!instanceId) throw new InstanceStoreFailure('INSTANCE_REQUIRED', 'recordHealth 需要 instanceId');
  if (suppliedHealth !== undefined) throw new InstanceStoreFailure('HEALTH_INPUT_FORBIDDEN', '健康结果必须由登记实例的真实探测产生');
  // 拥有权依据先行：拿不到可信签发校验器就明确失败，绝不退化成「 whoever answers the port 」。
  assertOwnershipVerifier(verifyOwnership);
  const before = store.db.prepare('SELECT * FROM preview_instance_runs WHERE instance_id = ?').get(instanceId);
  if (!before) throw new InstanceStoreFailure('INSTANCE_NOT_FOUND', `启动身份 ${instanceId} 未登记`);
  const health = await probeOwnedHealth({
    base: `http://127.0.0.1:${before.port}`, healthPath: '/__yd_preview_health__', instanceId, verifyOwnership,
  });
  const alive = Boolean(health.alive);
  const state = alive ? 'HEALTHY' : 'INSTANCE_LOST';
  const healthCheckedAt = health.healthCheckedAt ?? nowIso();
  const kind = alive ? 'preview.instance.health' : 'preview.instance.lost';
  return withWriteTransaction(store, () => {
    const existing = store.db.prepare('SELECT * FROM preview_instance_runs WHERE instance_id = ?').get(instanceId);
    if (!existing) throw new InstanceStoreFailure('INSTANCE_NOT_FOUND', `启动身份 ${instanceId} 未登记`);
    if (JSON.stringify(existing) !== JSON.stringify(before)) throw new InstanceStoreFailure('INSTANCE_CHANGED', '健康探测期间实例登记发生变化，拒绝使用旧结果');
    assertRealSubject(store, { project: existing.project_id, task: existing.task_id, revision: existing.revision });
    store.db.prepare('UPDATE preview_instance_runs SET state = ?, health_checked_at = ?, updated_at = ? WHERE instance_id = ?')
      .run(state, healthCheckedAt, nowIso(), instanceId);
    const seq = insertEvent(store, { attemptId, projectId: existing.project_id, taskId: existing.task_id, revision: existing.revision, kind, payload: { instanceId, state, reason: health.reason ?? null, healthCheckedAt } });
    maybeOutbox(store, { attemptId, seq, kind, payload: { instanceId, state, reason: health.reason ?? null } });
    return { instanceId, state, healthCheckedAt, seq, reason: health.reason ?? null };
  }, { label: 'recordPreviewInstanceRunHealth' });
}
