// 8.2／8.3／8.4：真实读取接口的路由层。
// 这一层的立场：所有数字都从 RunStore 现读，空库就返回真实空列表；
// 一次快照固定在同一事件水位上，不跨修订拼接，也不拿"路由数"冒充"任务数"；
// 读取不产生任何写：不建任务、不重试、不接受、不推广。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readSnapshot } from '../task-runtime/store.mjs';

export const READ_SCHEMA = 'yondesign.workbench-read/v1';

export const WORKBENCH = Object.freeze({
  ORIGIN: 'WORKBENCH_ORIGIN_REFUSED',
  HOST: 'WORKBENCH_HOST_REFUSED',
  SESSION: 'WORKBENCH_SESSION_UNKNOWN',
  NOT_FOUND: 'WORKBENCH_NOT_FOUND',
  PATH: 'WORKBENCH_PATH_REJECTED',
  WRITE: 'WORKBENCH_READ_ONLY',
  SNAPSHOT: 'WORKBENCH_SNAPSHOT_UNPROJECTABLE',
  OWNERSHIP: 'WORKBENCH_ATTEMPT_OWNERSHIP_MISMATCH',
});

export class WorkbenchFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'WorkbenchFailure';
    this.code = code;
    this.details = details;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
// 19.4：SSE 接管分支与 dispatch 用同一枚参数闸（路径 id 的形状判定不能一处一份 regex）。
export const ROUTE_PARAM = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,120}$/;

// 固定水位的读法：状态、修订、attempt、矩阵、预览与分页都必须投影到同一个 seq。
// 规则：snapshotSeq 已到库头 → 当前表就是那次水位的事实；否则只能按事件往回投影，
// 绝不"事件取旧快照、状态查当前表"那样拼接——那等于在一次固定水位的读里塞进两个现在。
// scope 必须是完整身份：任务主键允许不同项目用同一个 taskId，只按 task_id 回放会把别的项目的事件读成这一条的。
function stateAtSeq(store, { scope, key, projectIds, beforeColumn, afterColumn, snapshotSeq, head, current }) {
  if (snapshotSeq >= head) return { value: current, projectedFrom: 'head' };
  const subject = projectIds ? `${scope} = ? AND project_id = ?` : `${scope} = ?`;
  const bind = projectIds ? [key, projectIds] : [key];
  const newer = store.db.prepare(`SELECT seq, json_extract(payload_json, '$.${beforeColumn}') AS state FROM events
    WHERE ${subject} AND seq > ? AND json_extract(payload_json, '$.${beforeColumn}') IS NOT NULL ORDER BY seq ASC LIMIT 1`).get(...bind, snapshotSeq);
  if (newer) return { value: newer.state, projectedFrom: `event@${newer.seq}.before` };
  const prior = store.db.prepare(`SELECT seq, json_extract(payload_json, '$.${afterColumn}') AS state FROM events
    WHERE ${subject} AND seq <= ? AND json_extract(payload_json, '$.${afterColumn}') IS NOT NULL ORDER BY seq DESC LIMIT 1`).get(...bind, snapshotSeq);
  if (prior) return { value: prior.state, projectedFrom: `event@${prior.seq}.after` };
  return { value: null, projectedFrom: null, unprojectable: `seq ${snapshotSeq} 那次水位里，${scope}=${key}（项目 ${projectIds ?? '任意'}）没有任何带状态的提交可回投影（库里已有更新的提交）：宁可具名拒绝，也不返回当前表的状态冒充那一次` };
}

// 写侧序列见证折成"S 那一刻的主体事实"：存在性、当前修订与 updatedAt 只认Witness，
// 不拿当前表冒充旧水位，也不拿 created_at 那类墙上时间排序（同毫秒会换序，本机实测过）。
function foldTaskWitness(store, { projectId, taskId, snapshotSeq }) {
  const rows = store.db.prepare(`SELECT seq, kind, revision, payload_json AS payload FROM events
    WHERE project_id = ? AND task_id = ? AND seq <= ?
      AND (kind IN ('task.registered','revision.registered','revision.current') OR json_extract(payload_json, '$.updatedAtAfter') IS NOT NULL)
    ORDER BY seq ASC`).all(projectId, taskId, snapshotSeq);
  const fold = { exists: false, currentRevision: null, updatedAt: null, revisions: new Set(), lastSeq: null };
  for (const row of rows) {
    const payload = JSON.parse(row.payload);
    if (row.kind === 'task.registered') { fold.exists = true; fold.currentRevision = row.revision; fold.updatedAt = payload.updatedAt ?? null; }
    if (row.kind === 'revision.registered') fold.revisions.add(row.revision);
    if (row.kind === 'revision.current') { fold.currentRevision = payload.revisionAfter ?? fold.currentRevision; fold.updatedAt = payload.updatedAt ?? fold.updatedAt; }
    if (payload.updatedAtAfter !== undefined) { fold.currentRevision = payload.revisionCurrentAfter ?? fold.currentRevision; fold.updatedAt = payload.updatedAtAfter; }
    fold.lastSeq = row.seq;
  }
  return fold;
}

function taskFactsAt(store, { projectId, taskId, snapshotSeq, head }) {
  const current = store.db.prepare(`SELECT t.project_id AS projectId, t.task_id AS taskId, t.current_revision AS currentRevision, t.state, t.updated_at AS updatedAt,
      r.spec_digest AS specDigest
    FROM tasks t LEFT JOIN revisions r ON r.task_id = t.task_id AND r.project_id = t.project_id AND r.revision = t.current_revision
    WHERE t.task_id = ? AND t.project_id = ?`).get(taskId, projectId);
  if (!current) throw new WorkbenchFailure(WORKBENCH.NOT_FOUND, `库里没有 ${projectId}/${taskId}：不返回演示任务，也不凭空造一条`);
  const projected = stateAtSeq(store, { scope: 'task_id', key: taskId, projectIds: projectId, beforeColumn: 'taskStateBefore', afterColumn: 'taskStateAfter', snapshotSeq, head, current: current.state });
  // 没有可回投影的状态见证＝同一类具名不可核：给一致的 NOT_VERIFIABLE 标记，调用方不必再猜是哪一种缺件。
  if (projected.unprojectable) return { ...current, snapshot: { available: false, state: 'NOT_VERIFIABLE', reason: projected.unprojectable, snapshotSeq } };
  if (snapshotSeq >= head) return { ...current, state: projected.value, snapshot: { available: true, projectedFrom: 'head', snapshotSeq } };
  // 旧水位：主体字段必须由见证恢复。缺见证就是 NOT_VERIFIABLE——既不把新表冒作旧快照，也不顺手拒掉有见证的合法正例。
  const fold = foldTaskWitness(store, { projectId, taskId, snapshotSeq });
  if (!fold.exists) {
    return { ...current, snapshot: { available: false, state: 'NOT_VERIFIABLE', snapshotSeq, reason: `S=${snapshotSeq} 那次水位里没有 ${projectId}/${taskId} 的登记见证：这条任务是在那之后登记的，或那部分历史来自没有见证的旧库。当前表不能冒充那一次水位。` } };
  }
  if (fold.currentRevision === null || fold.updatedAt === null) {
    return { ...current, snapshot: { available: false, state: 'NOT_VERIFIABLE', snapshotSeq, reason: `S=${snapshotSeq} 以内有登记见证，但没有能恢复 currentRevision／updatedAt 的那一条：宁可具名不可核，也不回落到当前表` } };
  }
  const specDigest = store.db.prepare('SELECT spec_digest AS specDigest FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, fold.currentRevision)?.specDigest ?? null;
  return {
    ...current,
    currentRevision: fold.currentRevision,
    updatedAt: fold.updatedAt,
    specDigest,
    state: projected.value,
    snapshot: { available: true, projectedFrom: projected.projectedFrom, witnessedFrom: `witness@${fold.lastSeq}`, snapshotSeq, witnessedRevisions: [...fold.revisions].sort((a, b) => a - b) },
  };
}

// attempt 的存在性与可变字段同样按 S 恢复：opened 是存在的见证，claim／提交／接受／晋升各自带前后值。
function foldAttemptWitness(store, { attemptId, snapshotSeq, opened }) {
  const rows = store.db.prepare(`SELECT seq, kind, payload_json AS payload FROM events WHERE attempt_id = ? AND seq <= ? ORDER BY seq ASC`).all(attemptId, snapshotSeq);
  const fold = { epoch: opened.epoch ?? null, owner: opened.owner ?? null, verified: false, ownerAccepted: false, previewVisible: false, lastSeq: null };
  for (const row of rows) {
    const payload = JSON.parse(row.payload);
    if (row.kind === 'attempt.claimed') { fold.epoch = payload.epoch ?? fold.epoch; fold.owner = payload.worker ?? fold.owner; }
    if (payload.epochAfter !== undefined) fold.epoch = payload.epochAfter;
    if (row.kind === 'verification.recorded') fold.verified = true;
    if (row.kind === 'acceptance.recorded') fold.ownerAccepted = true;
    if (row.kind === 'preview.promoted') fold.previewVisible = true;
    if (row.kind === 'preview.visibility' && payload.visibility === 'CURRENT') fold.previewVisible = true;
    fold.lastSeq = row.seq;
  }
  return fold;
}

function attemptsAt(store, { projectId, taskId, snapshotSeq, head }) {
  const rows = store.db.prepare(`SELECT attempt_id AS attemptId, run_id AS runId, revision, stage, state, epoch, owner, verified, owner_accepted AS ownerAccepted, preview_visible AS previewVisible,
      accepted_seq AS acceptedSeq, output_root AS outputRoot, started_at AS startedAt
    FROM stage_attempts WHERE task_id = ? AND project_id = ? ORDER BY started_at`).all(taskId, projectId);
  return rows.filter(row => {
    if (snapshotSeq >= head) return !row.acceptedSeq || row.acceptedSeq <= snapshotSeq;
    // S 之后才开的 attempt 不出现在旧水位里——旧写法靠 accepted_seq 默认 0 放行，把"没登记"折成"已存在"。
    return Boolean(store.db.prepare("SELECT seq FROM events WHERE attempt_id = ? AND kind = 'attempt.opened' AND seq <= ?").get(row.attemptId, snapshotSeq));
  }).map(row => {
    const projected = stateAtSeq(store, { scope: 'attempt_id', key: row.attemptId, beforeColumn: 'attemptStateBefore', afterColumn: 'attemptStateAfter', snapshotSeq, head, current: row.state });
    // 状态不可回投影时仍从事件恢复标记，不把当前接受/可见标记泄漏到旧水位。
    if (snapshotSeq >= head) return { ...row, state: projected.value, snapshot: { available: true, projectedFrom: projected.projectedFrom } };
    const opened = JSON.parse(store.db.prepare("SELECT payload_json AS payload FROM events WHERE attempt_id = ? AND kind = 'attempt.opened'").get(row.attemptId).payload);
    const fold = foldAttemptWitness(store, { attemptId: row.attemptId, snapshotSeq, opened });
    return {
      ...row,
      state: projected.value,
      epoch: fold.epoch,
      owner: fold.owner,
      verified: fold.verified ? 1 : 0,
      ownerAccepted: fold.ownerAccepted ? 1 : 0,
      previewVisible: fold.previewVisible ? 1 : 0,
      snapshot: { available: !projected.unprojectable, projectedFrom: projected.projectedFrom, witnessedFrom: `witness@${fold.lastSeq}`, ...(projected.unprojectable ? { reason: projected.unprojectable } : {}) },
    };
  });
}

// 任务列表与详情同水位：列表在 S 上取一次，详情再取一次就会看到"两个现在"。
export function taskList(store, { snapshotSeq = null, projectId = null } = {}) {
  const filters = projectId ? 'WHERE t.project_id = ?' : '';
  const head = store.seq();
  const atSeq = snapshotSeq ?? head;
  const rows = store.db.prepare(`SELECT t.project_id AS projectId, t.task_id AS taskId
    FROM tasks t ${filters} ORDER BY t.task_id`).all(...(projectId ? [projectId] : []));
  const withRoutes = rows.map(row => {
    const facts = taskFactsAt(store, { projectId: row.projectId, taskId: row.taskId, snapshotSeq: atSeq, head });
    const routeEvents = readSnapshot(store, { projectId: row.projectId, taskId: row.taskId, snapshotSeq: atSeq, pageSize: 500 });
    const routeTaskIds = [...new Set(routeEvents.rows.map(event => event.payload?.routeTaskId).filter(Boolean))];
    return { ...facts, routeTaskIds, routeCount: routeTaskIds.length, eventsThroughSeq: routeEvents.rows.length };
  });
  // 旧水位上不在场的任务不进列表也不进 total：S 之后才登记的那一条不能出现在这一次读里。
  // 被挡掉的数量与原因单独报出来，不静默丢弃——"少了几个"本身是要能被读到的事实。
  const present = withRoutes.filter(row => row.snapshot?.available !== false);
  const excluded = withRoutes.filter(row => row.snapshot?.available === false)
    .map(row => ({ projectId: row.projectId, taskId: row.taskId, state: row.snapshot.state ?? 'UNPROJECTABLE', reason: row.snapshot.reason }));
  return { schemaVersion: READ_SCHEMA, snapshotSeq: atSeq, headSeq: head, total: present.length, tasks: present, excludedUnprojectable: excluded.length, excludedTasks: excluded };
}

export function taskDetail(store, { projectId, taskId, snapshotSeq }) {
  const head = store.seq();
  const atSeq = snapshotSeq ?? head;
  const task = taskFactsAt(store, { projectId, taskId, snapshotSeq: atSeq, head });
  // 修订集合也按水位给：S 之后登记的修订不进旧 S 的列表（total／详情都要停在同一刻）。
  const witnessed = task.snapshot?.witnessedRevisions ?? null;
  const revisions = store.db.prepare('SELECT revision, spec_digest AS specDigest, created_at AS createdAt FROM revisions WHERE task_id = ? AND project_id = ? AND revision <= ? ORDER BY revision')
    .all(taskId, projectId, task.currentRevision)
    .filter(row => witnessed === null || witnessed.includes(row.revision));
  const attempts = attemptsAt(store, { projectId, taskId, snapshotSeq: atSeq, head });
  const snapshot = readSnapshot(store, { projectId, taskId, snapshotSeq: atSeq, pageSize: 500 });
  return {
    schemaVersion: READ_SCHEMA,
    snapshotSeq: atSeq,
    headSeq: head,
    task,
    revisions,
    attempts: attempts.map(row => ({ ...row, flags: { verified: Boolean(row.verified), ownerAccepted: Boolean(row.ownerAccepted), previewVisible: Boolean(row.previewVisible) } })),
    events: snapshot.rows,
    truncated: snapshot.nextCursor !== null,
    // 路由数是路由数，任务数是任务数：两者混在一栏就是历史上那种"看着很多"的假繁荣。
    counts: { tasks: 1, revisions: revisions.length, attempts: attempts.length, routes: new Set(snapshot.rows.map(row => row.payload?.routeTaskId).filter(Boolean)).size },
  };
}

export function attemptTimeline(store, { attemptId, afterSeq = 0, pageSize = 50, snapshotSeq, projectId = null, taskId = null, revision = null }) {
  // 归属先核：URL 里那一段是谁就是谁，查不到或项目不符一律具名拒——不然别的项目的同名 id 就能读到别人的事件。
  const attempt = store.db.prepare('SELECT attempt_id AS attemptId, task_id AS taskId, project_id AS projectId, revision FROM stage_attempts WHERE attempt_id = ?').get(attemptId);
  if (!attempt) throw new WorkbenchFailure(WORKBENCH.NOT_FOUND, `库里没有 attempt ${attemptId}：时间线不返回一份没发生过的执行`);
  if (projectId && attempt.projectId !== projectId) throw new WorkbenchFailure(WORKBENCH.OWNERSHIP, `attempt ${attemptId} 属于项目 ${attempt.projectId}，请求带的是 ${projectId}：跨项目读别人的时间线不放行`, { observed: attempt });
  if (taskId && attempt.taskId !== taskId) throw new WorkbenchFailure(WORKBENCH.OWNERSHIP, `attempt ${attemptId} 属于任务 ${attempt.taskId}，请求带的是 ${taskId}`, { observed: attempt });
  if (revision !== null && revision !== undefined && String(attempt.revision) !== String(revision)) throw new WorkbenchFailure(WORKBENCH.OWNERSHIP, `attempt ${attemptId} 的修订是 ${attempt.revision}，请求带的是 ${revision}`, { observed: attempt });
  const page = readSnapshot(store, { attemptId, sinceSeq: afterSeq, snapshotSeq, pageSize });
  const rows = page.rows;
  return { schemaVersion: READ_SCHEMA, snapshotSeq, attemptId, owner: { projectId: attempt.projectId, taskId: attempt.taskId, revision: attempt.revision }, rows, nextCursor: page.nextCursor, empty: rows.length === 0 };
}

// 产物读取：只认"注册在 attempt 私有根里、且已 COMMITTED"的那一些；
// 任何路径越出登记根、跨项目身份、以及"文件存在但没提交"都拒，并且不把它显示成可用预览。
export function artifactRead(store, { artifactId, projectId }) {
  const row = store.db.prepare(`SELECT a.artifact_id AS artifactId, a.attempt_id AS attemptId, a.root_path AS rootPath, a.logical_path AS logicalPath,
      a.intent, a.digest, a.bytes, a.receipt_path AS receiptPath, a.committed_seq AS committedSeq, a.epoch,
      s.project_id AS ownerId, s.task_id AS taskId
    FROM artifact_refs a JOIN stage_attempts s ON s.attempt_id = a.attempt_id WHERE a.artifact_id = ?`).get(artifactId);
  if (!row) return { state: 'UNREGISTERED', artifactId, available: false, reason: '库里没有这条产物身份：不接任意路径' };
  if (projectId && row.ownerId !== projectId) return { state: 'CROSS_PROJECT', artifactId, available: false, reason: `产物属于 ${row.ownerId}，请求带的项目是 ${projectId}` };
  if (row.intent !== 'COMMITTED') return { state: 'NOT_COMMITTED', artifactId, available: false, reason: `登记意图是 ${row.intent}：文件存在不等于可展示` };
  const absolute = path.resolve(row.rootPath, row.logicalPath);
  const relative = path.relative(path.resolve(row.rootPath), absolute);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return { state: 'PATH_ESCAPE', artifactId, available: false, reason: `登记路径解析越出产物根：${absolute}` };
  if (!fs.existsSync(absolute)) return { state: 'LOST', artifactId, available: false, reason: '登记在案但盘上没有：这是缺件，不是空产物' };
  const bytes = fs.readFileSync(absolute);
  if (sha256(bytes) !== row.digest || bytes.length !== row.bytes) return { state: 'CORRUPT', artifactId, available: false, reason: `盘上字节与登记摘要不符（登记 ${String(row.digest).slice(0, 12)}…／${row.bytes}B）` };
  return { state: 'AVAILABLE', ...row, contentType: contentTypeFor(absolute), bytes: bytes.length, sha256: sha256(bytes) };
}

function contentTypeFor(file) {
  const extension = path.extname(file).toLowerCase();
  return { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' }[extension] ?? 'application/octet-stream';
}

// 8.4：共用状态投影。七个面各自如实说，未做的下游能力给出真实不可用原因，
// 也不把 COMPLETED 翻译成"已验收"。每一个面都只看这次水位以内的东西：
// 状态/修订/attempt 来自事件回放，矩阵与接受与预览都按 seq 卡，翻页共享同一水位。
function projectMatrixIdentity(value, kind) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (kind === 'digest' && !/^[0-9a-f]{64}$/.test(trimmed)) return null;
  return value;
}

// 11.6 预览实例活体事实：只读，且只允许按「水位见证」投影。
// 与上面的 preview 面是两件事，不许互相冒充：preview 说的是"这一修订晋升过可见"（一次写的历史事实，按 receipt_seq 卡水位），
// previewInstance 说的是"那个实例现在还在不在"（登记/健康/失联这三条事件才是它的见证）。
// 为什么必须单独投影：preview_instances 那一行只能证明"登记过"，而 preview_instance_runs 当前表里的 state
// 是此时此刻的表值——直接拿它回答"第 S 次水位上的实例是什么状态"，等于把未来揉进历史读里。
const PREVIEW_INSTANCE_WITNESS_KINDS = Object.freeze(['preview.instance.registered', 'preview.instance.health', 'preview.instance.lost']);

// 一次固定水位以内的实例事实：只认这次水位以内的登记回执与健康/失联见证。
// 缺见证就是"那次水位上没有这件事实"，既不合成，也不拿当前表补位。
function foldPreviewInstanceRuns(store, { projectId, taskId, revision, snapshotSeq }) {
  const rows = store.db.prepare(`SELECT seq, kind, payload_json AS payload FROM events
    WHERE project_id = ? AND task_id = ? AND revision = ? AND kind IN (${PREVIEW_INSTANCE_WITNESS_KINDS.map(() => '?').join(', ')})
      AND seq <= ? ORDER BY seq ASC`).all(projectId, taskId, revision, ...PREVIEW_INSTANCE_WITNESS_KINDS, snapshotSeq);
  const order = [];
  const facts = new Map();
  for (const row of rows) {
    let payload = null;
    try { payload = JSON.parse(row.payload); } catch { continue; }
    const instanceId = payload?.instanceId;
    if (typeof instanceId !== 'string' || instanceId === '') continue;
    let entry = facts.get(instanceId);
    if (!entry) {
      entry = { instanceId, receiptSeq: null, stateSeq: null, state: null, healthCheckedAt: null, reason: null, registered: null, lastSeq: null };
      facts.set(instanceId, entry);
      order.push(instanceId);
    }
    if (row.kind === 'preview.instance.registered') {
      entry.receiptSeq ??= row.seq; // 回执＝首次登记那一条；同实例重复登记不再发第二张回执
      entry.registered ??= payload;
    } else {
      // 同一条时间线上后写的那条才是更靠近这一水位的活体结论（先健康后失联＝失联）。
      entry.stateSeq = row.seq;
      entry.state = payload.state ?? null;
      entry.healthCheckedAt = payload.healthCheckedAt ?? null;
      entry.reason = payload.reason ?? null;
    }
    entry.lastSeq = row.seq;
  }
  return order.map(id => facts.get(id));
}

function witnessFace(store, entry, { projectId, taskId, revision, snapshotSeq, head }) {
  const atHead = snapshotSeq >= head;
  const row = store.db.prepare('SELECT instance_id AS instanceId, project_id AS projectId, task_id AS taskId, revision, candidate, manifest_sha256 AS manifestSha256, root_path AS rootPath, port, state, health_checked_at AS healthCheckedAt FROM preview_instance_runs WHERE instance_id = ?').get(entry.instanceId);
  if (row && (row.projectId !== projectId || row.taskId !== taskId || Number(row.revision) !== Number(revision))) {
    // 错主体隔离：登记行若属别的主体，即便有人在水位里冒用这个 instanceId，也不拼进这一条主体的读面。
    return { excluded: true, instanceId: entry.instanceId, owner: `${row.projectId}/${row.taskId}@${row.revision}`, reason: `登记行属于主体 ${row.projectId}/${row.taskId}@${row.revision}，不是 ${projectId}/${taskId}@${revision}：错主体的实例事实不进这条读面` };
  }
  const registered = entry.registered ?? {};
  // 状态只从见证来：登记 health 事件里的 state 或登记事件里的 state；
  // 只有在"这一次水位就是库头"时，当前表那一行才等于这一刻的事实。旧水位宁可给 NOT_VERIFIABLE，也不回填。
  const state = entry.state ?? (typeof registered.state === 'string' ? registered.state : null) ?? (atHead ? row?.state ?? null : null);
  const healthCheckedAt = entry.healthCheckedAt ?? registered.healthCheckedAt ?? (atHead ? row?.healthCheckedAt ?? null : null);
  return {
    instanceId: entry.instanceId,
    candidate: row?.candidate ?? registered.candidate ?? null,
    port: row?.port ?? registered.port ?? null,
    manifestSha256: row?.manifestSha256 ?? registered.manifestSha256 ?? null,
    rootPath: row?.rootPath ?? registered.rootPath ?? null,
    state: state ?? 'NOT_VERIFIABLE',
    available: state === 'HEALTHY',
    healthCheckedAt: healthCheckedAt ?? null,
    reason: entry.reason ?? (state === null ? `水位 ${snapshotSeq} 以内没有这次实例的存活结论见证：不给这个名字拼一个状态` : null),
    rowPresent: Boolean(row),
    receipt: {
      registeredSeq: entry.receiptSeq,
      stateSeq: entry.stateSeq,
      witnessedFrom: `witness@${entry.lastSeq}`,
      projectedFrom: entry.stateSeq === null ? (atHead ? 'head' : `event@${entry.receiptSeq}.registered`) : `event@${entry.stateSeq}`,
    },
  };
}

function projectPreviewInstance(store, { projectId, taskId, revision, snapshotSeq, head }) {
  const witnessed = foldPreviewInstanceRuns(store, { projectId, taskId, revision, snapshotSeq });
  if (!witnessed.length) {
    return { present: false, count: 0, instances: [], excludedForeign: [], refreshedByRead: false, reason: `这一修订在水位 ${snapshotSeq} 以内没有预览实例的登记回执：没有回执就没有"这个实例还活着"这件事` };
  }
  const faces = witnessed.map(entry => witnessFace(store, entry, { projectId, taskId, revision, snapshotSeq, head }));
  const instances = faces.filter(face => !face.excluded).sort((a, b) => (b.receipt?.registeredSeq ?? 0) - (a.receipt?.registeredSeq ?? 0));
  const excludedForeign = faces.filter(face => face.excluded);
  const current = instances[0] ?? null;
  return {
    present: Boolean(current),
    count: instances.length,
    instanceId: current?.instanceId ?? null,
    candidate: current?.candidate ?? null,
    port: current?.port ?? null,
    manifestSha256: current?.manifestSha256 ?? null,
    rootPath: current?.rootPath ?? null,
    state: current?.state ?? null,
    available: current?.available ?? false,
    healthCheckedAt: current?.healthCheckedAt ?? null,
    reason: current?.reason ?? null,
    // 读取不刷新的凭证：这一次读没有走一次健康探测，也就没有把"上一刻的状态"写成"这一刻"。
    refreshedByRead: false,
    receipt: current?.receipt ?? null,
    instances,
    excludedForeign,
  };
}

export function stateProjection(store, { projectId, taskId, snapshotSeq }) {
  const head = store.seq();
  const atSeq = snapshotSeq ?? head;
  const detail = taskDetail(store, { projectId, taskId, snapshotSeq: atSeq });
  if (detail.task.snapshot?.available === false) {
    throw new WorkbenchFailure(WORKBENCH.SNAPSHOT, detail.task.snapshot.reason, { projectId, taskId, snapshotSeq: atSeq });
  }
  const attempts = detail.attempts.filter(row => row.state !== null);
  const latest = attempts.at(-1) ?? null;
  // 矩阵判据：只认这次水位以内的那条 verification 事件。
  const verification = latest ? store.db.prepare("SELECT seq, payload_json FROM events WHERE attempt_id = ? AND kind = 'verification.recorded' AND seq <= ? ORDER BY seq DESC LIMIT 1").get(latest.attemptId, atSeq) : null;
  // 接受记录：evidence_seq 就是它被记下的那次事件号，按它卡水位。
  const acceptance = store.db.prepare('SELECT acceptance_id AS acceptanceId, attempt_id AS attemptId, actor, grant_id AS grantId, evidence_seq AS evidenceSeq, created_at AS createdAt FROM acceptance_records WHERE project_id = ? AND task_id = ? AND revision = ? AND COALESCE(evidence_seq, 0) <= ? ORDER BY created_at DESC LIMIT 1').get(projectId, taskId, detail.task.currentRevision, atSeq) ?? null;
  // 预览可见性：晋升是一次有收据的写，按 receipt_seq 卡；没有那次晋升就不算可见。
  const promotion = store.db.prepare('SELECT promotion_id AS promotionId, preview_id AS previewId, attempt_id AS attemptId, artifact_id AS artifactId, from_visibility AS fromVisibility, to_visibility AS toVisibility, receipt_seq AS receiptSeq FROM preview_promotions WHERE project_id = ? AND task_id = ? AND revision = ? AND COALESCE(receipt_seq, 0) <= ? ORDER BY receipt_seq DESC LIMIT 1').get(projectId, taskId, detail.task.currentRevision, atSeq) ?? null;
  const previewRow = store.db.prepare('SELECT preview_id AS preview_id, visibility, artifact_id FROM preview_instances WHERE project_id = ? AND task_id = ? AND revision = ?').get(projectId, taskId, detail.task.currentRevision) ?? null;
  // 预览实例本身没有创建序列，所以它的"存在"改由创建它的那次写事件（visibility／promoted）在水位以内证明：
  // 没有那条事件就不说它在这一刻存在，也不把当前表那行冒作 S 的事实。
  const previewWitness = store.db.prepare(`SELECT e.seq FROM events e JOIN stage_attempts s ON s.attempt_id = e.attempt_id
    WHERE s.project_id = ? AND s.task_id = ? AND s.revision = ? AND e.kind IN ('preview.visibility','preview.promoted') AND e.seq <= ? ORDER BY e.seq DESC LIMIT 1`)
    .get(projectId, taskId, detail.task.currentRevision, atSeq);
  const previewInstance = previewRow && previewWitness ? previewRow : null;
  // 活体产物有效性：预览晋升是历史事实（按 receipt_seq 卡水位），产物文件是否当前可读是活体事实
  // （artifactRead 现读盘上字节与登记摘要）。两者分开标注：历史可见性保留，活体有效性不许冒充可用。
  const liveArtifact = promotion ? artifactRead(store, { artifactId: promotion.artifactId, projectId }) : null;
  const liveState = liveArtifact?.state ?? 'UNREGISTERED';
  const memory = memoryWatermark(store, { projectId, atSeq });
  // 评审记录：evidence_seq 就是它被记下的那次事件号，按它卡水位；只读当前修订（不跨修订借旧记录）。
  const reviewRow = store.db.prepare(`SELECT review_id AS reviewId, attempt_id AS attemptId, verdict AS recordedVerdict, reviewer AS reviewerId,
    grant_id AS grantId, evidence_seq AS evidenceSeq, created_at AS createdAt, record_json AS recordJson, binding_json AS bindingJson
    FROM review_records WHERE project_id = ? AND task_id = ? AND revision = ? AND COALESCE(evidence_seq, 0) <= ?
    ORDER BY evidence_seq DESC LIMIT 1`).get(projectId, taskId, detail.task.currentRevision, atSeq) ?? null;
  // 见证：行里那条 evidence_seq 必须真的存在一条 review.recorded 事件（同 revision、seq 逐字相符），
  // 否则记录只是残缺行，不冒充"已评审"。payload 的 recordId/candidateId 与行一致才不算跨事件拼字段。
  const reviewWitness = reviewRow ? store.db.prepare(`SELECT seq, attempt_id AS attemptId, created_at AS createdAt, payload_json FROM events WHERE kind = 'review.recorded' AND project_id = ? AND task_id = ? AND revision = ? AND seq = ?`)
    .get(projectId, taskId, detail.task.currentRevision, reviewRow.evidenceSeq) : null;
  const vPayload = verification ? JSON.parse(verification.payload_json) : null;
  const verdict = vPayload ? vPayload.verdict : null;
  const cid = projectMatrixIdentity(vPayload?.candidateId, 'string');
  const ver = projectMatrixIdentity(vPayload?.matrixVersion, 'string');
  const dig = projectMatrixIdentity(vPayload?.matrixDigest, 'digest');
  return {
    schemaVersion: READ_SCHEMA,
    snapshotSeq: atSeq,
    headSeq: head,
    execution: latest ? { attemptId: latest.attemptId, state: latest.state, epoch: latest.epoch, owner: latest.owner, projectedFrom: latest.snapshot?.projectedFrom ?? null } : { state: 'NONE', reason: attempts.length ? '这次水位以内的 attempt 状态无法回投影' : '还没有一次阶段尝试' },
    matrix: verdict ? {
      verdict,
      seq: verification.seq,
      candidateId: cid,
      matrixVersion: ver,
      matrixDigest: dig,
      identityComplete: cid !== null && ver !== null && dig !== null,
      cases: vPayload.cases ?? [],
    } : { verdict: null, reason: latest ? '这次水位以内没有矩阵判据事件：跑完不等于已验收' : '没有 attempt，谈不上矩阵' },
    acceptance: acceptance ? { acceptanceId: acceptance.acceptanceId, actor: acceptance.actor, grantId: acceptance.grantId, evidenceSeq: acceptance.evidenceSeq } : { accepted: false, reason: '这次水位以内没有接受记录' },
    preview: promotion ? { visibility: promotion.toVisibility, artifactId: promotion.artifactId, promotion: promotion.promotionId, receiptSeq: promotion.receiptSeq, artifactState: liveState, artifactAvailable: liveState === 'AVAILABLE', artifactStateReason: liveArtifact?.reason ?? null }
      : previewInstance ? { present: true, visibility: 'NONE', reason: '预览实例在，但这次水位以内没有把它晋升成可见的收据' }
        : { present: false, reason: '这一修订在这次水位以内还没有预览实例' },
    // 活体与历史分开：上面 preview 是"晋升过"的历史事实，这里是"那个实例现在还在不在"。
    previewInstance: projectPreviewInstance(store, { projectId, taskId, revision: detail.task.currentRevision, snapshotSeq: atSeq, head }),
    memory,
    // 评审面：水位内真实 review_records 的具名摘要 + review.recorded 见证。
    // 历史记录可读 ≠ 当前授权/条件/生产资格已重新评估：recordedVerdict 是那次评审写下的结论，
    // 不把它直接写成当前资格通过（资格要经受信查询 createReviewStore.qualification 重判）。
    review: reviewProjection(store, { reviewRow, reviewWitness, atSeq, projectId, taskId, revision: detail.task.currentRevision }),
    conditionalAcceptance: { available: false, reason: '条件接受记录后端已存在但尚未接入此投影：资格需经受信资格查询，这里不谎称整个能力不存在' },
    productionQualification: { available: false, reason: '此投影未装配受信生产资格查询：不把工程验证冒充发布许可' },
  };
}

// 本面只读默认项目记忆范围的登记水位；内容及当前有效性仍由记忆读取端核验。
function memoryWatermark(store, { projectId, atSeq }) {
  const scope = 'project-memory';
  const name = `memory-projection:${projectId}:${scope}`;
  const row = store.db.prepare('SELECT name, snapshot_seq AS throughSeq, seq AS recordedAtSeq, filters_json AS filtersJson, updated_at AS updatedAt FROM projection_cursors WHERE name = ?').get(name);
  const unavailable = reason => ({ available: false, projectId, scope, reason });
  if (!row) return unavailable('本项目的 project-memory 范围尚无登记水位');
  let filters;
  try { filters = JSON.parse(row.filtersJson); } catch { return unavailable('记忆游标的项目/范围绑定不是合法 JSON，无法核对归属'); }
  if (!filters || Array.isArray(filters) || filters.projectId !== projectId || typeof filters.root !== 'string' || !path.isAbsolute(filters.root)
    || typeof filters.projectionVersion !== 'string' || !filters.projectionVersion.trim()) {
    return unavailable('记忆游标的项目/范围绑定不完整或不符，不借用其他范围水位');
  }
  if (!Number.isInteger(row.throughSeq) || row.throughSeq < 0 || !Number.isInteger(row.recordedAtSeq) || row.recordedAtSeq < row.throughSeq) {
    return unavailable('记忆游标水位形状不合法，不能投影');
  }
  if (row.recordedAtSeq > atSeq || row.throughSeq > atSeq) {
    return unavailable(`当前记忆游标登记于水位 ${row.recordedAtSeq}，晚于请求水位 ${atSeq}；未保存当时的历史游标，不以当前值回填`);
  }
  return { available: true, name, projectId, scope, throughSeq: row.throughSeq, snapshotSeq: row.throughSeq, recordedAtSeq: row.recordedAtSeq, updatedAt: row.updatedAt };
}

// 评审投影：只有行且行有完整 record/binding、事件见证逐字相符、payload 身份与行一致才算可用。
// 其余情形（无记录／缺见证／遗留缺 record_json/binding_json／见证与行不一致）一律给真实不可用原因，
// 不把残缺行或历史结论冒充"当前已评审通过"。
// 行与见证的一致性核验：写侧（review-store.recordReview/recordAcceptance）在同一条
// review.recorded/acceptance.recorded 事件里既存完整 payload.record/payload.binding，又序列化同值进
// 行的 record_json/binding_json（一事务同源）。事件不可事后改写，所以行与事件 payload 逐字不符
// ＝行被事后改动。按 JSON 内容深度比较，不用 stringify 碰键序。
function witnessJsonEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(k => Object.hasOwn(b, k) && witnessJsonEqual(a[k], b[k]));
}

function reviewProjection(store, { reviewRow, reviewWitness, atSeq, projectId, taskId, revision }) {
  if (!reviewRow) return { available: false, reason: '这次水位以内（修订 ' + revision + '）没有评审记录' };
  if (!reviewWitness) return { available: false, reason: `评审记录 ${reviewRow.reviewId} 存在但没有 review.recorded 见证事件：缺见证不冒充已评审` };
  if (!reviewRow.recordJson || !reviewRow.bindingJson) return { available: false, reason: `评审记录 ${reviewRow.reviewId} 缺少 record_json/binding_json（遗留不完整行）：不作为可信评审摘要` };
  let record = null;
  let binding = null;
  let witnessPayload = null;
  try { record = JSON.parse(reviewRow.recordJson); } catch { return { available: false, reason: `评审记录 ${reviewRow.reviewId} 的 record_json 不是合法 JSON：不可信` }; }
  try { binding = JSON.parse(reviewRow.bindingJson); } catch { return { available: false, reason: `评审记录 ${reviewRow.reviewId} 的 binding_json 不是合法 JSON：不可信` }; }
  try { witnessPayload = JSON.parse(reviewWitness.payload_json); } catch { return { available: false, reason: `评审记录 ${reviewRow.reviewId} 的见证事件 payload 不是合法 JSON：不可信` }; }
  // 残缺形状（合法 JSON 但是 null/数组/标量）同样不可信：给具名不可用面，
  // 不在属性访问上塌错把整个读接口击穿成 500——那会让"没有评审"和"评审坏了"混成一种故障。
  const isPlainJson = value => typeof value === 'object' && value !== null && !Array.isArray(value);
  if (!isPlainJson(record)) return { available: false, reason: `评审记录 ${reviewRow.reviewId} 的 record_json 形状残缺（不是 JSON 对象）：不作为可信评审摘要` };
  if (!isPlainJson(binding)) return { available: false, reason: `评审记录 ${reviewRow.reviewId} 的 binding_json 形状残缺（不是 JSON 对象）：不作为可信评审摘要` };
  if (!isPlainJson(witnessPayload)) return { available: false, reason: `评审记录 ${reviewRow.reviewId} 的见证事件 payload 形状残缺（不是 JSON 对象）：不作为可信评审摘要` };
  // 不跨事件拼字段：见证里的 recordId/candidateId 必须与行及记录本体一致。
  if (witnessPayload.recordId !== reviewRow.reviewId) return { available: false, reason: `评审见证 recordId ${witnessPayload.recordId} 与记录 ${reviewRow.reviewId} 不一致：不跨事件拼字段` };
  if (witnessPayload.candidateId !== (record.candidateId ?? null)) return { available: false, reason: `评审见证候选 ${witnessPayload.candidateId ?? null} 与记录候选 ${record.candidateId ?? null} 不一致：不跨事件拼字段` };
  // 行的 record/binding 必须与这条 review.recorded 见证事件的完整 payload.record/payload.binding
  // 逐字一致：只改行 JSON（如把矩阵绑定 seq 改成 999999、digest 换成全 f）而动不了不可变事件，
  // 行与见证分叉就具名不可用——伪绑定不许当可信摘要透出。这里只核一致性，不做当前资格重判。
  if (!witnessJsonEqual(witnessPayload.record, record)) return { available: false, reason: `评审记录 ${reviewRow.reviewId} 的 record_json 与 review.recorded 见证事件 payload.record 不一致：行与见证分叉，不作为可信评审摘要` };
  if (!witnessJsonEqual(witnessPayload.binding, binding)) return { available: false, reason: `评审记录 ${reviewRow.reviewId} 的 binding_json 与 review.recorded 见证事件 payload.binding 不一致：行与见证分叉，不作为可信评审摘要` };
  // 汇总列同样必须属于见证中的原记录；只比较 JSON 会放过 verdict/grant 等列的分叉。
  if (record.reviewId !== reviewRow.reviewId || record.projectId !== projectId || record.taskId !== taskId || record.revision !== revision
    || record.verdict !== reviewRow.recordedVerdict || record.reviewer?.id !== reviewRow.reviewerId || record.grantId !== reviewRow.grantId
    || binding.matrixEventAttemptId !== reviewRow.attemptId || reviewWitness.attemptId !== reviewRow.attemptId) {
    return { available: false, reason: `评审记录 ${reviewRow.reviewId} 的汇总列或主体与 review.recorded 见证不一致：不跨字段拼接可信摘要` };
  }
  const reviewer = record.reviewer ?? null;
  return {
    available: true,
    reviewId: reviewRow.reviewId,
    reviewer: reviewer ? { id: reviewer.id, kind: reviewer.kind, role: reviewer.role } : { id: reviewRow.reviewerId },
    recordedVerdict: reviewRow.recordedVerdict,
    candidateId: record.candidateId ?? null,
    generatorId: record.generatorId ?? null,
    matrixEventSeq: binding.matrixEventSeq ?? null,
    matrixEventAttemptId: binding.matrixEventAttemptId ?? null,
    matrixDigest: binding.matrixDigest ?? null,
    matrixVerdict: binding.matrixVerdict ?? null,
    matrixCases: binding.matrixCases ?? null,
    evidenceSeq: reviewRow.evidenceSeq,
    evidenceState: binding.evidenceState ?? null,
    grantState: binding.grantState ?? null,
    grantId: reviewRow.grantId,
    // 写侧 recordedAt 不在事件 payload 中；对外时间采用可追溯的事件见证时间。
    createdAt: reviewWitness.createdAt,
    createdAtSource: 'review.recorded',
    reviewedAt: record.reviewedAt ?? null,
    qualification: { rejudged: false, reason: '历史评审记录可读不等于当前授权/条件/生产资格已重新评估：资格需经受信资格查询' },
  };
}

// 路由表：一处登记，供 server 与自检共用；method 一律 GET（写请求在读接口上没有位置）。
// `param` 说清 URL 那一段到底是长期 task 还是某次 attempt——派发只按 name 取处理器，
// 登记名与派发条件不再各写一份（那就是"第二份权威"：/state 会被派发到产物分支上）。
export const WORKBENCH_ROUTES = Object.freeze([
  { name: 'tasks', method: 'GET', pattern: /^\/api\/tasks$/, param: null },
  { name: 'task', method: 'GET', pattern: /^\/api\/tasks\/([^/]+)$/, param: 'taskId' },
  { name: 'timeline', method: 'GET', pattern: /^\/api\/tasks\/([^/]+)\/timeline$/, param: 'taskId' },
  { name: 'artifact', method: 'GET', pattern: /^\/api\/artifacts\/([^/]+)$/, param: 'artifactId' },
  { name: 'projection', method: 'GET', pattern: /^\/api\/tasks\/([^/]+)\/state$/, param: 'taskId' },
]);

export function dispatch(store, { url, method = 'GET', projectId = null, snapshotSeq = null, sessionId = null, identity = null }) {
  if (method !== 'GET') throw new WorkbenchFailure(WORKBENCH.WRITE, `读接口只接 GET，收到 ${method}：读一次不该改库里的任何事实`);
  const target = new URL(url, `http://${identity?.host ?? '127.0.0.1'}`);
  const pathName = decodeURIComponent(target.pathname);
  // 旧水位协议走 URL：?snapshotSeq=S。以前只认函数参数，HTTP 上那个 query 是被静默忽略的，
  // "传参测通"于是冒充了"真实 HTTP 读旧水位测通"——两件事。参数与 URL 同时给且不一致也拒：一次读只有一个水位。
  const querySeq = target.searchParams.get('snapshotSeq');
  const head = store.seq();
  let seqFromQuery = null;
  if (querySeq !== null) {
    if (!/^(0|[1-9][0-9]*)$/.test(querySeq)) throw new WorkbenchFailure(WORKBENCH.SNAPSHOT, `snapshotSeq 必须是十进制非负整数，收到 ${JSON.stringify(querySeq)}：不猜、也不按当前水位蒙一次`);
    seqFromQuery = Number(querySeq);
    if (seqFromQuery > head) throw new WorkbenchFailure(WORKBENCH.SNAPSHOT, `要读的水位 ${seqFromQuery} 比库头 ${head} 还新：未来水位上没有事实，不返回"当前"冒充`, { snapshotSeq: seqFromQuery, headSeq: head });
  }
  if (seqFromQuery !== null && snapshotSeq !== null && seqFromQuery !== snapshotSeq) {
    throw new WorkbenchFailure(WORKBENCH.SNAPSHOT, `URL 要读 ${seqFromQuery}，调用参数却给了 ${snapshotSeq}：一次读只能有一个水位，两个来源不一致就拒`, { fromQuery: seqFromQuery, fromArgument: snapshotSeq, headSeq: head });
  }
  const seq = seqFromQuery ?? snapshotSeq ?? head;
  if (pathName === '/api/health') return { status: 200, body: { schemaVersion: READ_SCHEMA, ok: true, port: identity?.port ?? null, headSeq: store.seq() } };
  for (const route of WORKBENCH_ROUTES) {
    const match = route.pattern.exec(pathName);
    if (!match) continue;
    const id = match[1] ? decodeURIComponent(match[1]) : null;
    if (id !== null && !ROUTE_PARAM.test(id)) throw new WorkbenchFailure(WORKBENCH.PATH, `路径参数 ${JSON.stringify(id)} 不在登记的形状里：不接目录穿越也不接空白身份`);
    const handler = READ_HANDLERS[route.name];
    if (!handler) throw new WorkbenchFailure(WORKBENCH.PATH, `路由 ${route.name} 登记了但没有对应处理器：这份表是派发与登记共用的那一份，缺一个就当场拒`, { route });
    return handler(store, { id, projectId, target, seq });
  }
  throw new WorkbenchFailure(WORKBENCH.NOT_FOUND, `没有登记过 ${pathName} 这个读路由：不在名单里就不返回数据`);
}

// 每个面一份处理器，名字就是登记表里的那个 name。
const READ_HANDLERS = {
  tasks: (store, { projectId, seq }) => ({ status: 200, body: taskList(store, { snapshotSeq: seq, projectId }) }),
  task: (store, { id, projectId, seq }) => ({ status: 200, body: taskDetail(store, { projectId: projectId ?? 'p1', taskId: id, snapshotSeq: seq }) }),
  projection: (store, { id, projectId, seq }) => ({ status: 200, body: stateProjection(store, { projectId: projectId ?? 'p1', taskId: id, snapshotSeq: seq }) }),
  timeline: (store, { id, projectId, target, seq }) => {
    // URL 那一段登记的就是长期 task；attempt 由查询参数点名，两者归属一起核。
    const taskId = id;
    const requestedAttempt = target.searchParams.get('attempt');
    const detail = taskDetail(store, { projectId: projectId ?? 'p1', taskId, snapshotSeq: seq });
    const scoped = requestedAttempt ? detail.attempts.filter(row => row.attemptId === requestedAttempt) : detail.attempts;
    if (!scoped.length) {
      return { status: 404, body: { schemaVersion: READ_SCHEMA, state: requestedAttempt ? 'CROSS_OWNERSHIP' : 'NO_ATTEMPT', taskId, projectId: projectId ?? 'p1', attemptId: requestedAttempt ?? null, rows: [], empty: true, reason: requestedAttempt ? `任务 ${taskId}（项目 ${projectId ?? 'p1'}）在这次水位以内没有 attempt ${requestedAttempt}：不把别人的或别的任务的执行读成这条时间线` : '这次水位以内这个任务还没有阶段尝试' } };
    }
    const attemptId = requestedAttempt ?? scoped.at(-1).attemptId;
    const afterSeq = Number(target.searchParams.get('afterSeq') ?? 0);
    const pageSize = Number(target.searchParams.get('pageSize') ?? 50);
    if (!Number.isInteger(afterSeq) || afterSeq < 0) throw new WorkbenchFailure(WORKBENCH.PATH, `afterSeq 必须是非负整数，收到 ${JSON.stringify(target.searchParams.get('afterSeq'))}`);
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 500) throw new WorkbenchFailure(WORKBENCH.PATH, `pageSize 必须在 1..500，收到 ${JSON.stringify(target.searchParams.get('pageSize'))}`);
    return { status: 200, body: attemptTimeline(store, { attemptId, afterSeq, pageSize, snapshotSeq: seq, projectId: projectId ?? 'p1', taskId, revision: detail.task.currentRevision }) };
  },
  artifact: (store, { id, projectId }) => {
    const artifact = artifactRead(store, { artifactId: id, projectId });
    return { status: artifact.available === false && ['UNREGISTERED', 'CROSS_PROJECT', 'PATH_ESCAPE'].includes(artifact.state) ? 404 : 200, body: artifact };
  },
};

export { sha256 };


// 8.5：读取命令的共用登记。CLI 的 COMMANDS 条目、help 文本、这里的 dispatch 与自检读的都是这一份，
// 目的只有一个：不出现"第二份状态权威"——参数在 CLI 里一个名字、读接口里另一个名字，
// 或者 help 写了、解析没登记（那就退化成"表外参数被静默收下、exit 0 收场"）。
export const RUNNER_READ_SCHEMA = 'yondesign.runner-read/v1';

export const READ_COMMANDS = Object.freeze([
  {
    command: 'task inspect', handler: 'taskInspect', route: 'task',
    options: Object.freeze(['store', 'project', 'task', 'at-seq']), flags: Object.freeze(['json']),
    description: '按一次快照水位读一个任务的当前修订、尝试与事件（只读，不改任何事实）',
  },
  {
    command: 'task history', handler: 'taskHistory', route: 'timeline',
    options: Object.freeze(['store', 'project', 'task', 'attempt', 'after-seq', 'page-size']), flags: Object.freeze(['json']),
    description: '分页读一次尝试的时间线（固定水位，翻页不混入之后的提交）',
  },
  {
    command: 'task artifacts', handler: 'taskArtifacts', route: 'artifact',
    options: Object.freeze(['store', 'project', 'task', 'artifact']), flags: Object.freeze(['json']),
    description: '按登记的产物身份读产物：越出登记根与未提交的一律不显示为可用',
  },
]);

export const READ_COMMAND_NAMES = Object.freeze(READ_COMMANDS.map(row => row.command));
export const readCommandFor = command => READ_COMMANDS.find(row => row.command === command) ?? null;

// help 文本由这份登记生成：手写第二份说明迟早会和解析器不一致。
export function readCommandsHelpText() {
  return READ_COMMANDS.map(row => `  ${row.command}  ${row.options.map(name => `--${name} <值>`).join(' ')} ${row.flags.filter(flag => !row.options.includes(flag)).map(flag => `--${flag}`).join(' ')}\n      ${row.description}`).join('\n');
}

export function absoluteStorePath({ store, root }) {
  if (!store) throw new Error('读取接口必须指向一份真实的 RunStore 文件：不接"内存里的一份状态"');
  return path.isAbsolute(store) ? store : path.resolve(root ?? process.cwd(), store);
}
