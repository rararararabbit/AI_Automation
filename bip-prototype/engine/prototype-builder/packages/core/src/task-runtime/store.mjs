// H02 RunStore：受限 node:sqlite 适配器、带版本/摘要的迁移、状态+事件+外发同事务提交与统一 seq 快照。
// 这一层是运行事实的唯一权威：没有 JSON 降级分支，也不把"驱动不支持的配置"读成通过。
//
// 事务契约（ROOT G4 早审 G01／G06 纠偏）：
// 1) 生产写入口一律经 withWriteTransaction：最外层 BEGIN IMMEDIATE，内层用 SAVEPOINT 组合，任何普通异常都回滚；
// 2) 读文件、算摘要、起进程这些外部动作留在写事务之外，事务里只有 SQL；
// 3) 命令先在一个事务里原子登记（PENDING），效果在事务外执行，结论再由 settle 落定；
//    同一幂等键的第二个客户端只能拿到"同正文重放"或"正文／主体冲突"，不会二次执行效果。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { assertValid } from '../schema.mjs';
import { loadSchema } from '../registry.mjs';

const requireModule = createRequire(import.meta.url);
const sqliteModule = requireModule('node:sqlite');

export const RUNSTORE_SCHEMA_ID = 'yondesign.run-store/v1';
export const BUSY_TIMEOUT_CAP_MS = 5000;
export const MAX_BUSY_RETRIES = 8;

// D04：任务状态与阶段 attempt 状态是两套集合，不共用一套词。
// COMPLETED 只表示 TaskSpec 要求的执行闭环完成，不等于用户接受或正式发布——接受／晋升另有记录。
export const TASK_STATES = Object.freeze(['DRAFT', 'READY', 'RUNNING', 'WAITING', 'BLOCKED', 'FAILED', 'CANCELLED', 'COMPLETED']);
// 写侧序列见证的事件类型：存在性与字段只能由这些"随事实同事务落下的记录"恢复，
// 不看墙上时间、不回填伪造历史。缺见证的旧数据在 S 上就是 NOT_VERIFIABLE，不是"当作没变"。
export const TASK_REGISTERED = 'task.registered';
export const REVISION_REGISTERED = 'revision.registered';
export const REVISION_CURRENT = 'revision.current';
export const ATTEMPT_OPENED = 'attempt.opened';
export const TASK_CANCELLED = 'task.cancelled';
// 19.1b 任务级 start/resume 的序列见证：命令的落点是 READY（已排队／已恢复可领取），不是伪造 RUNNING。
export const TASK_READY = 'task.ready';
export const TASK_RESUMED = 'task.resumed';
export const WITNESS_KINDS = Object.freeze([TASK_REGISTERED, REVISION_REGISTERED, REVISION_CURRENT, ATTEMPT_OPENED, TASK_CANCELLED, TASK_READY, TASK_RESUMED]);
export const ATTEMPT_STATES = Object.freeze(['PREPARED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'STALE']);
export const TASK_TRANSITIONS = Object.freeze({
  DRAFT: ['READY', 'RUNNING', 'WAITING', 'BLOCKED', 'CANCELLED', 'FAILED'],
  READY: ['RUNNING', 'WAITING', 'BLOCKED', 'CANCELLED', 'FAILED'],
  RUNNING: ['WAITING', 'BLOCKED', 'FAILED', 'CANCELLED', 'COMPLETED'],
  WAITING: ['READY', 'RUNNING', 'BLOCKED', 'CANCELLED', 'FAILED'],
  BLOCKED: ['READY', 'RUNNING', 'CANCELLED', 'FAILED'],
  FAILED: ['READY', 'RUNNING', 'CANCELLED'],
  CANCELLED: [],
  COMPLETED: [],
});
export const ATTEMPT_TRANSITIONS = Object.freeze({
  PREPARED: ['RUNNING', 'CANCELLED', 'FAILED', 'STALE'],
  RUNNING: ['SUCCEEDED', 'FAILED', 'CANCELLED', 'STALE'],
  SUCCEEDED: ['STALE'],
  FAILED: [],
  CANCELLED: [],
  STALE: [],
});
export const ATTEMPT_TERMINAL_STATES = Object.freeze(['SUCCEEDED', 'FAILED', 'CANCELLED', 'STALE']);
// 1910：resume 的合法源状态不手抄清单——从迁移表派生："有 READY 出边、且不是 DRAFT（start 专属）"的全部状态。
// 现表派生结果恰为 WAITING／BLOCKED／FAILED（:42-44 三行的 READY 出边，D04 承认的可恢复态）；
// 将来表若变动，命令面自动跟随唯一权威，不存在"清单比表宽"的顺手扩空间。
export const TASK_RESUME_STATES = Object.freeze(TASK_STATES.filter(state => state !== 'DRAFT' && TASK_TRANSITIONS[state].includes('READY')));
export const ACCEPTED_SYNCHRONOUS = Object.freeze({ 2: 'FULL', 3: 'EXTRA' });

// 运行存储自己的码表：Core 的 FAILURE 词表被证据契约逐项钉住，往里塞新码会让写证据时先崩成 SCHEMA_INVALID，
// 而未知码也绝不折叠成"看起来合法"的既有码。
export const STORE = Object.freeze({
  UNSUPPORTED: 'STORE_UNSUPPORTED',
  PATH_REJECTED: 'STORE_PATH_REJECTED',
  PRECONDITION: 'STORE_PRECONDITION',
  REVISION_CONFLICT: 'STORE_REVISION_CONFLICT',
  IDEMPOTENCY_CONFLICT: 'STORE_IDEMPOTENCY_CONFLICT',
  BUSY: 'STORE_BUSY',
  INTERRUPTED: 'STORE_COMMIT_INTERRUPTED',
  SCHEMA_DRIFT: 'STORE_SCHEMA_DRIFT',
  UNAVAILABLE: 'STORE_UNAVAILABLE',
  STATE_INVALID: 'STORE_STATE_TRANSITION_INVALID',
});

export class StoreFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'StoreFailure';
    // 码原样带出去：把没在本表登记过的结论折成 STORE_UNSUPPORTED，读 code 的脚本就会把两种不同的事当成一种
    // （broker／policy 那些模块各自带自己的码表，这里不该吞掉它们）。只有形状不对的才当场抛。
    if (typeof code !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(code)) throw new TypeError(`StoreFailure 需要一个 SCREAMING_SNAKE 码，收到 ${JSON.stringify(code)}`);
    this.code = code;
    this.details = details;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const nowIso = () => new Date().toISOString();
const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// 4.1：核的是"这一版 Node 真的提供了本产品要调用的方法"，不是只把版本号抄一遍。
const REQUIRED_SQLITE_API = Object.freeze({
  module: ['DatabaseSync', 'backup'],
  database: ['prepare', 'exec', 'close'],
  statement: ['run', 'get', 'all'],
});

function checkSqliteApi() {
  const missing = [];
  for (const name of REQUIRED_SQLITE_API.module) if (typeof sqliteModule[name] !== 'function') missing.push(`node:sqlite.${name}`);
  const dbProto = sqliteModule.DatabaseSync?.prototype ?? {};
  for (const name of REQUIRED_SQLITE_API.database) if (typeof dbProto[name] !== 'function') missing.push(`DatabaseSync#${name}`);
  const stProto = sqliteModule.StatementSync?.prototype ?? {};
  for (const name of REQUIRED_SQLITE_API.statement) if (typeof stProto[name] !== 'function') missing.push(`StatementSync#${name}`);
  if (missing.length) return { ok: false, missing, reason: `本 Node 的 node:sqlite 缺少产品实际调用的入口：${missing.join('、')}` };
  return { ok: true, missing: [], checked: REQUIRED_SQLITE_API };
}

function nodeVersionSupported(pinnedMajor) {
  const match = /^v(\d+)\.(\d+)\.(\d+)/.exec(process.version);
  if (!match) return { ok: false, reason: `版本号形状不认识：${process.version}` };
  if (Number(match[1]) !== pinnedMajor) return { ok: false, reason: `RunStore 钉在 Node ${pinnedMajor}.x（design.md D03），实得 ${process.version}：不自动升级 Node 之后直接换 API` };
  return { ok: true, major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

// 数据根必须与源码／发行树分开：运行库、私有控制材料与大型产物字节都不许落在被打包的那棵树里。
export const distributionTrees = root => ['packages', 'packs', 'scripts', 'assets', 'tests'].map(part => path.join(root, part));

// G11：词法比较不够——符号链接可以把声明外的树接进来，所以按 realpath 比边界。
// 顺序也重要：先核边界再建目录，被拒的路径不能顺手在受保护树里创建任何东西。
export function assertDataRootOutsideDistribution({ file, protectedRoots }) {
  const absolute = path.resolve(file);
  const parent = path.dirname(absolute);
  let ancestor = parent;
  const created = [];
  while (!fs.existsSync(ancestor)) {
    created.push(ancestor);
    ancestor = path.dirname(ancestor);
  }
  const realAncestor = fs.realpathSync(ancestor);
  const relativeBelow = path.relative(ancestor, parent);
  const realParent = relativeBelow === '' ? realAncestor : path.join(realAncestor, relativeBelow);
  const realFile = fs.existsSync(absolute) ? fs.realpathSync(absolute) : path.join(realParent, path.basename(absolute));
  const hits = [];
  for (const root of protectedRoots) {
    if (!fs.existsSync(root)) continue;
    const realRoot = fs.realpathSync(root);
    for (const candidate of [realParent, realFile]) {
      const relative = path.relative(realRoot, candidate);
      if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) hits.push({ root: realRoot, candidate, declared: root });
    }
  }
  if (hits.length) throw new StoreFailure(STORE.PATH_REJECTED, `运行数据根不能落在源码／发行树里：${hits.map(hit => `${hit.candidate} 位于 ${hit.root} 之下`).join('；')}`, { hits, protectedRoots });
  fs.mkdirSync(parent, { recursive: true });
  return { root: realParent, realParent, outsideProtectedRoots: true, createdDirectories: created.length, probe: localFilesystemProbe(realParent) };
}

// G11：本地文件系统条件用可观察能力证明，不靠猜挂载名。
// 独占探针（'wx'）已存在就失败，绝不覆盖同名文件的字节；fsync 后读回；再同目录 rename 验证原子改名可用。
// 这三条是 WAL 与"先写私有候选再发布"协议的物理前提，网络盘上通常拿不到。
function localFilesystemProbe(directory) {
  const token = crypto.randomBytes(8).toString('hex');
  const probe = path.join(directory, `.yondesign-runstore-probe-${token}`);
  const moved = `${probe}-renamed`;
  const payload = `probe-${token}`;
  const steps = [];
  try {
    const statfs = typeof fs.statfsSync === 'function' ? (() => { const row = fs.statfsSync(directory); return { type: row.type, bsize: row.bsize, blocks: row.blocks }; })() : null;
    if (statfs && !(statfs.bsize > 0)) throw new Error('statfs 给不出正常块大小');
    steps.push({ step: 'statfs', statfs });
    const fd = fs.openSync(probe, 'wx');
    try { fs.writeFileSync(fd, payload); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    steps.push({ step: 'exclusive-create+fsync' });
    if (fs.readFileSync(probe, 'utf8') !== payload) throw new Error('写回内容不一致');
    let refusal = null;
    try { fs.openSync(probe, 'wx'); } catch (error) { refusal = error.code; }
    if (refusal !== 'EEXIST') throw new Error(`独占创建没有拒绝已存在的同名文件（实得 ${String(refusal)}）`);
    steps.push({ step: 'exclusive-refuses-existing', observed: refusal });
    fs.renameSync(probe, moved);
    if (!fs.existsSync(moved)) throw new Error('同目录 rename 之后目标不可见');
    steps.push({ step: 'same-directory-rename' });
    fs.rmSync(moved, { force: true });
    return { ok: true, directory, steps, leftover: fs.existsSync(probe) || fs.existsSync(moved) };
  } catch (error) {
    for (const candidate of [probe, moved]) { try { if (fs.existsSync(candidate)) fs.rmSync(candidate, { force: true }); } catch { /* 保留原始失败原因优先 */ } }
    throw new StoreFailure(STORE.UNAVAILABLE, `运行数据根的本地文件系统条件不成立：${directory}（${String(error.message ?? error).split('\n')[0]}）`, { directory, steps });
  }
}

export function probeStoreEnvironment({ file = null, busyTimeoutMs = 2000, supportedPlatforms = ['darwin', 'linux', 'win32'], pinnedNodeMajor = 22 } = {}) {
  const version = nodeVersionSupported(pinnedNodeMajor);
  if (!version.ok) return { ok: false, code: STORE.UNSUPPORTED, reason: version.reason, node: process.version };
  const api = checkSqliteApi();
  if (!api.ok) return { ok: false, code: STORE.UNSUPPORTED, reason: api.reason, missing: api.missing, node: process.version };
  if (!supportedPlatforms.includes(process.platform)) {
    return { ok: false, code: STORE.UNSUPPORTED, reason: `平台 ${process.platform} 不在本存储声明支持的环境里`, platform: process.platform };
  }
  if (file && fs.existsSync(file) && !fs.statSync(file).isFile()) return { ok: false, code: STORE.PATH_REJECTED, reason: `${file} 存在但不是普通文件` };
  if (!(busyTimeoutMs > 0 && busyTimeoutMs <= BUSY_TIMEOUT_CAP_MS)) {
    return { ok: false, code: STORE.UNSUPPORTED, reason: `busy_timeout 必须在 (0, ${BUSY_TIMEOUT_CAP_MS}] ms 之间：请求 ${busyTimeoutMs} 属于无界等待`, requested: busyTimeoutMs };
  }
  return {
    ok: true,
    node: process.version,
    nodePinnedMajor: pinnedNodeMajor,
    apiChecked: REQUIRED_SQLITE_API,
    sqliteVersion: (() => { try { return sqliteModule.constants?.sqlite_version ?? null; } catch { return null; } })(),
    platform: process.platform,
    fileKind: file && fs.existsSync(file) ? 'existing-database-file' : 'new-or-none',
    extensionLoading: 'disabled-by-option',
    isolationLevelNote: '不适用：node:sqlite 交的是 SQLite 本身，没有 DB-API 的 isolation_level 可读回；这一项不当通过条件（design.md:105）。',
  };
}

function readPragma(db, name) {
  try {
    const rows = db.prepare(`PRAGMA ${name}`).all();
    return rows.length ? Object.values(rows[0])[0] : null;
  } catch (error) {
    return { unreadable: String(error.message ?? error).split('\n')[0] };
  }
}

function extensionGuard(db) {
  const method = typeof db.enableLoadExtension === 'function' ? 'enableLoadExtension' : typeof db.enableExtension === 'function' ? 'enableExtension' : null;
  if (!method) return { api: 'absent', note: '该 Node 没有开放扩展入口，加载扩展本来就不可达' };
  try {
    db[method](true);
    return { api: 'accepted', method, note: 'allowExtension:false 下仍被接受——这条必须当不支持处理' };
  } catch (error) {
    return { api: 'refused', method, reason: String(error.message ?? error).split('\n')[0] };
  }
}

// ── 迁移序列（4.2）──────────────────────────────────────────────────────────
// version 1 是 ROOT 早审过正文的那一版，正文冻结；
// version 2 按 D03／D04 把形状搬正：表名（projects／stage_attempts／artifact_refs／projection_cursors／
// review_records／acceptance_records／preview_instances／preview_promotions）、两套状态集合的 CHECK、
// events.event_id 唯一键、产物的 root_path 绑定、orphan 的 (root,path) 主键。
// 有了真实的多版本序列，"写入口逐版核名称／摘要／必需表"这件事才有可核的对象。
export const MIGRATIONS = Object.freeze([
  {
    version: 1,
    name: 'run-store-base',
    requiredTables: ['schema_migrations', 'tasks', 'revisions', 'attempts', 'commands', 'events', 'outbox', 'cursors', 'artifacts', 'issues', 'reviews', 'acceptances', 'previews', 'grants', 'artifact_orphans'],
    sql: `
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  digest TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  actor TEXT NOT NULL
);
CREATE TABLE tasks (
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  current_revision INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('DRAFT','RUNNING','WAITING','BLOCKED','FAILED','CANCELLED','COMPLETED','ACCEPTED')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (task_id, project_id)
);
CREATE TABLE revisions (
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  spec_digest TEXT NOT NULL,
  task_spec_json TEXT NOT NULL,
  fingerprint TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (task_id, project_id, revision),
  FOREIGN KEY (task_id, project_id) REFERENCES tasks (task_id, project_id) ON DELETE CASCADE
);
CREATE TABLE attempts (
  attempt_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL UNIQUE,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('RUNNING','WAITING','BLOCKED','FAILED','CANCELLED','COMPLETED')),
  epoch INTEGER NOT NULL,
  owner TEXT,
  heartbeat_at TEXT,
  accepted_seq INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0,1)),
  owner_accepted INTEGER NOT NULL DEFAULT 0 CHECK (owner_accepted IN (0,1)),
  preview_visible INTEGER NOT NULL DEFAULT 0 CHECK (preview_visible IN (0,1)),
  UNIQUE (task_id, project_id, revision, attempt_id),
  FOREIGN KEY (task_id, project_id, revision) REFERENCES revisions (task_id, project_id, revision) ON DELETE CASCADE
);
CREATE TABLE commands (
  command_id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  capability TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  request_sha256 TEXT NOT NULL,
  expected_revision INTEGER NOT NULL,
  effect_state TEXT NOT NULL CHECK (effect_state IN ('PENDING','APPLIED','UNCONFIRMED')),
  result_json TEXT,
  recorded_at TEXT NOT NULL,
  FOREIGN KEY (attempt_id) REFERENCES attempts (attempt_id) ON DELETE CASCADE
);
CREATE TABLE events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  attempt_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (attempt_id) REFERENCES attempts (attempt_id) ON DELETE CASCADE
);
CREATE TABLE outbox (
  message_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  attempt_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  delivered_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (seq) REFERENCES events (seq) ON DELETE CASCADE
);
CREATE TABLE cursors (
  name TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE artifacts (
  artifact_id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  logical_path TEXT NOT NULL,
  intent TEXT NOT NULL CHECK (intent IN ('PREPARED','COMMITTED','ORPHANED','ROLLED_BACK')),
  digest TEXT,
  bytes INTEGER,
  receipt_path TEXT,
  receipt_sha256 TEXT,
  committed_seq INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (attempt_id, logical_path),
  FOREIGN KEY (attempt_id) REFERENCES attempts (attempt_id) ON DELETE CASCADE
);
CREATE TABLE issues (
  issue_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  state TEXT NOT NULL,
  evidence_seq INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE reviews (
  review_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  verdict TEXT NOT NULL,
  reviewer TEXT NOT NULL,
  evidence_seq INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (task_id, project_id, revision, reviewer)
);
CREATE TABLE acceptances (
  acceptance_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  scope TEXT NOT NULL,
  granted_by TEXT NOT NULL,
  evidence_seq INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE previews (
  preview_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('NONE','CANDIDATE','CURRENT')),
  artifact_id TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE grants (
  grant_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  action TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('ACTIVE','REVOKED','EXPIRED')),
  granted_at TEXT NOT NULL,
  expires_at TEXT,
  UNIQUE (task_id, project_id, revision, action)
);
CREATE INDEX idx_events_task_revision ON events (task_id, project_id, revision, seq);
CREATE INDEX idx_events_attempt ON events (attempt_id, seq);
CREATE INDEX idx_outbox_undelivered ON outbox (delivered_at, seq);
CREATE INDEX idx_artifacts_intent ON artifacts (attempt_id, intent);
CREATE TABLE artifact_orphans (
  logical_path TEXT PRIMARY KEY,
  bytes INTEGER,
  first_seen_at TEXT NOT NULL,
  note TEXT NOT NULL
);
`,
  },
  {
    version: 2,
    name: 'run-store-d03-d04-shape',
    requiredTables: ['schema_migrations', 'projects', 'tasks', 'revisions', 'stage_attempts', 'commands', 'events', 'outbox', 'projection_cursors', 'artifact_refs', 'issues', 'review_records', 'acceptance_records', 'preview_instances', 'preview_promotions', 'grants', 'artifact_orphans'],
    // v2 的职责就是把 v1 那批名字搬正：这些旧名在 head 形状里不该再出现，历史核对到 v2 之后不再要求它们存在。
    // 少了这份清单，"逐版核必需表"会把正常的重命名当成缺表，也会让改名绕过检查。
    supersedesTables: ['attempts', 'cursors', 'artifacts', 'reviews', 'acceptances', 'previews'],
    sql: `
CREATE TABLE projects (
  project_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  note TEXT
);
INSERT INTO projects (project_id, created_at, note)
  SELECT project_id, MIN(updated_at), 'MIGRATED_FROM_V1' FROM tasks GROUP BY project_id;
CREATE TABLE tasks_v2 (
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  current_revision INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('DRAFT','READY','RUNNING','WAITING','BLOCKED','FAILED','CANCELLED','COMPLETED')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (task_id, project_id)
);
-- v1 把"已接受"混进了任务状态；D04 里接受是另一张记录表，迁移时把 ACCEPTED 落回它真正表示的闭环完成。
INSERT INTO tasks_v2 (task_id, project_id, current_revision, state, updated_at)
  SELECT task_id, project_id, current_revision, CASE WHEN state = 'ACCEPTED' THEN 'COMPLETED' ELSE state END, updated_at FROM tasks;
DROP TABLE tasks;
ALTER TABLE tasks_v2 RENAME TO tasks;
CREATE TABLE stage_attempts (
  attempt_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL UNIQUE,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  stage TEXT NOT NULL DEFAULT 'execute',
  state TEXT NOT NULL CHECK (state IN ('PREPARED','RUNNING','SUCCEEDED','FAILED','CANCELLED','STALE')),
  epoch INTEGER NOT NULL DEFAULT 0,
  owner TEXT,
  claim_token TEXT,
  revoked_at TEXT,
  heartbeat_at TEXT,
  managed_process_json TEXT,
  fingerprint TEXT,
  output_root TEXT,
  accepted_seq INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0,1)),
  owner_accepted INTEGER NOT NULL DEFAULT 0 CHECK (owner_accepted IN (0,1)),
  preview_visible INTEGER NOT NULL DEFAULT 0 CHECK (preview_visible IN (0,1)),
  UNIQUE (task_id, project_id, revision, attempt_id),
  FOREIGN KEY (task_id, project_id, revision) REFERENCES revisions (task_id, project_id, revision) ON DELETE CASCADE
);
INSERT INTO stage_attempts (attempt_id, run_id, task_id, project_id, revision, state, epoch, owner, heartbeat_at, accepted_seq, started_at, finished_at, verified, owner_accepted, preview_visible)
  SELECT attempt_id, run_id, task_id, project_id, revision,
    CASE state WHEN 'COMPLETED' THEN 'SUCCEEDED' WHEN 'WAITING' THEN 'PREPARED' WHEN 'BLOCKED' THEN 'PREPARED' ELSE state END,
    epoch, owner, heartbeat_at, accepted_seq, started_at, finished_at, verified, owner_accepted, preview_visible
  FROM attempts;
DROP TABLE attempts;
CREATE TABLE commands_v2 (
  command_id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  capability TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  request_sha256 TEXT NOT NULL,
  expected_revision INTEGER NOT NULL,
  effect_state TEXT NOT NULL CHECK (effect_state IN ('PENDING','APPLIED','UNCONFIRMED')),
  result_json TEXT,
  redo_count INTEGER NOT NULL DEFAULT 0,
  recorded_at TEXT NOT NULL,
  FOREIGN KEY (attempt_id) REFERENCES stage_attempts (attempt_id) ON DELETE CASCADE
);
INSERT INTO commands_v2 (command_id, attempt_id, capability, idempotency_key, request_sha256, expected_revision, effect_state, result_json, recorded_at)
  SELECT command_id, attempt_id, capability, idempotency_key, request_sha256, expected_revision, effect_state, result_json, recorded_at FROM commands;
DROP TABLE commands;
ALTER TABLE commands_v2 RENAME TO commands;
CREATE TABLE events_v2 (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT,
  attempt_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (attempt_id) REFERENCES stage_attempts (attempt_id) ON DELETE CASCADE
);
-- 历史事件的 seq 逐条原样搬：seq 是事实水位，重排就等于改写已登记的历史绑定。
INSERT INTO events_v2 (seq, attempt_id, task_id, project_id, revision, kind, payload_json, created_at)
  SELECT seq, attempt_id, task_id, project_id, revision, kind, payload_json, created_at FROM events;
DROP TABLE events;
ALTER TABLE events_v2 RENAME TO events;
CREATE UNIQUE INDEX idx_events_event_id ON events (event_id) WHERE event_id IS NOT NULL;
CREATE TABLE outbox_v2 (
  message_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  attempt_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  delivered_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (seq) REFERENCES events (seq) ON DELETE CASCADE
);
INSERT INTO outbox_v2 SELECT message_id, seq, attempt_id, kind, payload_json, delivered_at, created_at FROM outbox;
DROP TABLE outbox;
ALTER TABLE outbox_v2 RENAME TO outbox;
CREATE TABLE artifact_refs (
  artifact_id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  root_path TEXT NOT NULL,
  logical_path TEXT NOT NULL,
  intent TEXT NOT NULL CHECK (intent IN ('PREPARED','COMMITTED','ORPHANED','ROLLED_BACK')),
  digest TEXT,
  bytes INTEGER,
  candidate_path TEXT,
  receipt_path TEXT,
  receipt_sha256 TEXT,
  epoch INTEGER,
  receipt_event_seq INTEGER,
  committed_seq INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (root_path, attempt_id, logical_path),
  FOREIGN KEY (attempt_id) REFERENCES stage_attempts (attempt_id) ON DELETE CASCADE
);
-- v1 没把产物根持久化；搬过来的行标记成未绑定，对账只能动绑定过根的行，不能拿它当"哪个根都算"的通行证。
INSERT INTO artifact_refs (artifact_id, attempt_id, root_path, logical_path, intent, digest, bytes, receipt_path, receipt_sha256, committed_seq, created_at, updated_at)
  SELECT artifact_id, attempt_id, '__UNBOUND_ROOT__', logical_path, intent, digest, bytes, receipt_path, receipt_sha256, committed_seq, created_at, created_at FROM artifacts;
DROP TABLE artifacts;
CREATE TABLE projection_cursors (
  name TEXT PRIMARY KEY,
  snapshot_seq INTEGER NOT NULL,
  filters_json TEXT,
  seq INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO projection_cursors (name, snapshot_seq, seq, updated_at) SELECT name, seq, seq, updated_at FROM cursors;
DROP TABLE cursors;
CREATE TABLE review_records (
  review_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  attempt_id TEXT,
  verdict TEXT NOT NULL,
  reviewer TEXT NOT NULL,
  grant_id TEXT,
  evidence_seq INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (task_id, project_id, revision, reviewer)
);
INSERT INTO review_records (review_id, task_id, project_id, revision, verdict, reviewer, evidence_seq, created_at)
  SELECT review_id, task_id, project_id, revision, verdict, reviewer, evidence_seq, created_at FROM reviews;
DROP TABLE reviews;
CREATE TABLE acceptance_records (
  acceptance_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  attempt_id TEXT,
  scope TEXT NOT NULL,
  actor TEXT NOT NULL,
  grant_id TEXT NOT NULL,
  evidence_seq INTEGER,
  created_at TEXT NOT NULL
);
INSERT INTO acceptance_records (acceptance_id, task_id, project_id, revision, scope, actor, grant_id, evidence_seq, created_at)
  SELECT acceptance_id, task_id, project_id, revision, scope, granted_by, '__UNBOUND_GRANT__', evidence_seq, created_at FROM acceptances;
DROP TABLE acceptances;
CREATE TABLE preview_instances (
  preview_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('NONE','CANDIDATE','CURRENT')),
  artifact_id TEXT,
  updated_at TEXT NOT NULL
);
INSERT INTO preview_instances SELECT preview_id, task_id, project_id, revision, visibility, artifact_id, updated_at FROM previews;
DROP TABLE previews;
CREATE TABLE preview_promotions (
  promotion_id TEXT PRIMARY KEY,
  preview_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  attempt_id TEXT,
  artifact_id TEXT,
  from_visibility TEXT NOT NULL,
  to_visibility TEXT NOT NULL,
  receipt_seq INTEGER,
  receipt_path TEXT,
  promoted_at TEXT NOT NULL,
  FOREIGN KEY (preview_id) REFERENCES preview_instances (preview_id) ON DELETE CASCADE
);
CREATE TABLE artifact_orphans_v2 (
  root_path TEXT NOT NULL,
  logical_path TEXT NOT NULL,
  bytes INTEGER,
  digest TEXT,
  first_seen_at TEXT NOT NULL,
  note TEXT NOT NULL,
  PRIMARY KEY (root_path, logical_path)
);
INSERT INTO artifact_orphans_v2 (root_path, logical_path, bytes, first_seen_at, note)
  SELECT '__UNBOUND_ROOT__', logical_path, bytes, first_seen_at, note FROM artifact_orphans;
DROP TABLE artifact_orphans;
ALTER TABLE artifact_orphans_v2 RENAME TO artifact_orphans;
CREATE INDEX idx_stage_attempts_state ON stage_attempts (state, heartbeat_at);
CREATE INDEX idx_artifact_refs_scope ON artifact_refs (root_path, attempt_id, intent);
`,
  },
  {
    version: 3,
    name: 'run-store-task-scope-witness',
    requiredTables: ['schema_migrations', 'projects', 'tasks', 'revisions', 'stage_attempts', 'commands', 'events', 'outbox', 'projection_cursors', 'artifact_refs', 'issues', 'review_records', 'acceptance_records', 'preview_instances', 'preview_promotions', 'grants', 'artifact_orphans'],
    // 任务级／修订级见证必须能进同一条序列：events.attempt_id 以前 NOT NULL 且外键到 stage_attempts，
    // 于是"登记一个任务/修订"这类还没有 attempt 的事实无处可记，读侧只能拿当前表冒充旧水位（feedback-04 的①②③）。
    // 这一版把它改成可空，任务级见证带完整 project/task/revision 主体，attempt_id 留 NULL——不拿别的 attempt 顶名。
    // 历史行的 seq 逐条原样搬：seq 是事实水位，重排就等于改写已登记的历史绑定。
    sql: `
CREATE TABLE events_v3 (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT,
  attempt_id TEXT,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (attempt_id) REFERENCES stage_attempts (attempt_id) ON DELETE CASCADE
);
INSERT INTO events_v3 (seq, event_id, attempt_id, task_id, project_id, revision, kind, payload_json, created_at)
  SELECT seq, event_id, attempt_id, task_id, project_id, revision, kind, payload_json, created_at FROM events;
DROP TABLE events;
ALTER TABLE events_v3 RENAME TO events;
CREATE UNIQUE INDEX idx_events_event_id ON events (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX idx_events_task_revision ON events (task_id, project_id, revision, seq);
CREATE INDEX idx_events_attempt ON events (attempt_id, seq);
`,
  },
  {
    version: 4,
    name: 'run-store-complete-review-records',
    requiredTables: ['review_records', 'acceptance_records'],
    sql: `
CREATE TABLE review_records_v4 (
  review_id TEXT PRIMARY KEY, task_id TEXT NOT NULL, project_id TEXT NOT NULL,
  revision INTEGER NOT NULL, attempt_id TEXT, verdict TEXT NOT NULL, reviewer TEXT NOT NULL,
  grant_id TEXT, evidence_seq INTEGER, created_at TEXT NOT NULL,
  record_json TEXT, binding_json TEXT
);
INSERT INTO review_records_v4 (review_id, task_id, project_id, revision, attempt_id, verdict, reviewer, grant_id, evidence_seq, created_at)
  SELECT review_id, task_id, project_id, revision, attempt_id, verdict, reviewer, grant_id, evidence_seq, created_at FROM review_records;
DROP TABLE review_records;
ALTER TABLE review_records_v4 RENAME TO review_records;
CREATE INDEX idx_review_subject ON review_records (project_id, task_id, revision);
ALTER TABLE acceptance_records ADD COLUMN record_json TEXT;
ALTER TABLE acceptance_records ADD COLUMN binding_json TEXT;
`,
  },
  {
    version: 5,
    name: 'preview-instance-runs',
    requiredTables: ['preview_instance_runs'],
    sql: `
CREATE TABLE preview_instance_runs (
  instance_id        TEXT PRIMARY KEY,
  task_id            TEXT NOT NULL,
  project_id         TEXT NOT NULL,
  revision           INTEGER NOT NULL CHECK (revision > 0),
  candidate          TEXT NOT NULL,
  manifest_sha256    TEXT NOT NULL,
  root_path          TEXT NOT NULL,
  port               INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
  state              TEXT NOT NULL CHECK (state IN ('STARTING','HEALTHY','UNHEALTHY','INSTANCE_LOST','CLOSED')),
  health_checked_at  TEXT,
  body_digest        TEXT NOT NULL,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  FOREIGN KEY (task_id, project_id, revision) REFERENCES revisions (task_id, project_id, revision) ON DELETE CASCADE
);
CREATE INDEX idx_preview_instance_runs_subject ON preview_instance_runs (task_id, project_id, revision, state);
`,
  },
  {
    // 19.1：任务级写命令的持久收据。它不复用 commands 表——那一表的每一行都必须挂在一个真 attempt 上，
    // 而"创建一个任务"在创建之前没有任何 attempt 可挂：造一条假 attempt 去塞命令表，等于用伪造的主体给事实签字。
    version: 6,
    name: 'task-commands',
    requiredTables: ['task_commands'],
    sql: `
CREATE TABLE task_commands (
  command_id        TEXT PRIMARY KEY,
  idempotency_key   TEXT NOT NULL UNIQUE,
  project_id        TEXT NOT NULL,
  task_id           TEXT NOT NULL,
  revision          INTEGER NOT NULL CHECK (revision > 0),
  spec_digest       TEXT NOT NULL,
  request_sha256    TEXT NOT NULL,
  expected_revision TEXT NOT NULL,
  actor_kind        TEXT NOT NULL,
  actor_id          TEXT NOT NULL,
  grant_id          TEXT,
  effect_state      TEXT NOT NULL CHECK (effect_state IN ('PENDING','APPLIED','UNCONFIRMED')),
  event_seq         INTEGER,
  result_json       TEXT,
  recorded_at       TEXT NOT NULL,
  settled_at        TEXT,
  FOREIGN KEY (task_id, project_id, revision) REFERENCES revisions (task_id, project_id, revision) ON DELETE CASCADE
);
CREATE INDEX idx_task_commands_subject ON task_commands (project_id, task_id, revision);
`,
  },
]);

export const migrationDigest = migration => sha256(migration.sql);

const tableSet = db => new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name));

// G04：写入口核的是"完整的预期版本序列"，不是只比 user_version 一个数：
// 每一版都要有登记行、名称与摘要相符、必需表齐；缺行、多行、摘要不符、缺表一律具名拒绝，并把诊断带回去。
export function verifyMigrationHistory(store) {
  const db = store.db;
  const present = tableSet(db);
  const problems = [];
  const userVersion = Number(readPragma(db, 'user_version'));
  if (!present.has('schema_migrations')) {
    return { checked: 0, expectedVersions: MIGRATIONS.map(row => row.version), userVersion, tables: [...present].sort(), indexes: [], problems: ['库里没有 schema_migrations：还没迁移就要求核对历史'] };
  }
  const rows = db.prepare('SELECT version, name, digest FROM schema_migrations ORDER BY version').all();
  // 必需表按"到当前版本为止的形状"算：后面的版本声明它替掉的旧名就不再要求存在。
  const expected = new Set();
  for (const migration of MIGRATIONS) {
    if (migration.version > userVersion) continue;
    for (const table of migration.requiredTables ?? []) expected.add(table);
    for (const table of migration.supersedesTables ?? []) expected.delete(table);
  }
  for (const migration of MIGRATIONS) {
    if (migration.version > userVersion) continue;
    const row = rows.find(item => item.version === migration.version);
    if (!row) { problems.push(`user_version 到 ${userVersion}，但 version ${migration.version}（${migration.name}）没有登记行`); continue; }
    if (row.name !== migration.name) problems.push(`version ${migration.version} 名称不符（登记 ${row.name}，本代码 ${migration.name}）`);
    if (row.digest !== migrationDigest(migration)) problems.push(`version ${migration.version} 的 SQL 摘要与登记不符（登记 ${String(row.digest).slice(0, 12)}…，本次算得 ${migrationDigest(migration).slice(0, 12)}…）：迁移正文被就地改过`);
    const stillRequired = (migration.requiredTables ?? []).filter(table => expected.has(table));
    for (const table of stillRequired) if (!present.has(table)) problems.push(`version ${migration.version} 声明的必需表缺失：${table}`);
  }
  for (const row of rows) {
    if (!MIGRATIONS.some(migration => migration.version === row.version)) problems.push(`库里登记了本代码不认识的 version ${row.version}（${row.name}）`);
    else if (row.version > userVersion) problems.push(`version ${row.version} 有登记行但 user_version 只有 ${userVersion}：半升级库`);
  }
  let foreignKeyViolations = [];
  try { foreignKeyViolations = db.prepare('PRAGMA foreign_key_check').all(); } catch { /* 自检不可读时保留原 problems */ }
  if (foreignKeyViolations.length) problems.push(`外键自检有 ${foreignKeyViolations.length} 条违例（首条 ${JSON.stringify(foreignKeyViolations[0])}）`);
  return {
    checked: rows.length,
    expectedVersions: MIGRATIONS.map(row => row.version),
    userVersion,
    tables: [...present].sort(),
    indexes: db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name").all().map(row => row.name),
    problems,
  };
}

function assertWritable(store, label) {
  const history = verifyMigrationHistory(store);
  if (history.userVersion < MIGRATIONS.length || history.problems.length) {
    throw new StoreFailure(STORE.SCHEMA_DRIFT, `${label} 被拒：迁移历史不完整（user_version=${history.userVersion}，期望 ${MIGRATIONS.length}；${history.problems.slice(0, 4).join('；') || '缺登记行或必需表'}）`, { label, ...history });
  }
  return history;
}

// 组合式写事务：最外层 BEGIN IMMEDIATE，内层 SAVEPOINT；任何异常都回滚到本层再原样上抛。
function withWriteTransaction(store, work, { label = 'write', admit = true } = {}) {
  if (admit && !store.writableAdmitted) {
    assertWritable(store, label);
    store.writableAdmitted = true;
  }
  if (store.txDepth > 0) {
    const name = `sp_${store.txCounter}`;
    store.txCounter += 1;
    store.db.exec(`SAVEPOINT ${name}`);
    try {
      const result = work();
      store.db.exec(`RELEASE ${name}`);
      return result;
    } catch (error) {
      try { store.db.exec(`ROLLBACK TO ${name}`); store.db.exec(`RELEASE ${name}`); } catch { /* 回滚语句自身失败时保留原错误 */ }
      throw error;
    }
  }
  store.db.exec('BEGIN IMMEDIATE');
  store.txDepth = 1;
  try {
    const result = work();
    store.db.exec('COMMIT');
    store.txDepth = 0;
    return result;
  } catch (error) {
    store.txDepth = 0;
    try { store.db.exec('ROLLBACK'); } catch { /* 事务已经不活动 */ }
    throw error;
  }
}

// 打开即核实际设置：WAL、外键、synchronous FULL、有上限的 busy_timeout、扩展加载关闭、不受控升级拒绝。
// 读回值与设置请求都进 settings，报告里看得见"这台机器上真的生效的是什么"。
export function openStore({ file, busyTimeoutMs = 2000, expectedUserVersion = null, protectedRoots = [], requireMigrated = false } = {}) {
  const probe = probeStoreEnvironment({ file, busyTimeoutMs });
  if (!probe.ok) throw new StoreFailure(probe.code, probe.reason, probe);
  const rootCheck = protectedRoots.length ? assertDataRootOutsideDistribution({ file, protectedRoots }) : null;
  const absolute = path.resolve(file);
  const db = new sqliteModule.DatabaseSync(absolute, { enableForeignKeyConstraints: true, allowExtension: false, timeout: busyTimeoutMs });
  const found = { journalMode: String(readPragma(db, 'journal_mode')).toLowerCase(), foreignKeys: Number(readPragma(db, 'foreign_keys')), synchronous: Number(readPragma(db, 'synchronous')), busyTimeout: Number(readPragma(db, 'busy_timeout')), userVersion: Number(readPragma(db, 'user_version')) };
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA synchronous = FULL');
  if (Number(readPragma(db, 'busy_timeout')) !== busyTimeoutMs) db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs}`);
  const settings = {
    requested: { busyTimeoutMs, journalMode: 'wal', foreignKeys: 1, synchronous: 'FULL' },
    foundBeforeSet: found,
    journalMode: String(readPragma(db, 'journal_mode')).toLowerCase(),
    foreignKeys: Number(readPragma(db, 'foreign_keys')),
    synchronous: Number(readPragma(db, 'synchronous')),
    synchronousLabel: ACCEPTED_SYNCHRONOUS[Number(readPragma(db, 'synchronous'))] ?? String(readPragma(db, 'synchronous')),
    busyTimeout: Number(readPragma(db, 'busy_timeout')),
    userVersion: Number(readPragma(db, 'user_version')),
    extensionLoading: extensionGuard(db),
    isolationLevel: 'NOT_APPLICABLE(node:sqlite 无此配置)',
  };
  if (settings.journalMode !== 'wal') throw new StoreFailure(STORE.UNSUPPORTED, `设置后 journal_mode 仍是 ${settings.journalMode}：这台机器／这个文件系统上拿不到 WAL，本存储拒绝降级运行`, settings);
  if (settings.foreignKeys !== 1) throw new StoreFailure(STORE.UNSUPPORTED, `foreign_keys 实际是 ${settings.foreignKeys}，外键约束不许关闭`, settings);
  if (!(settings.synchronous in ACCEPTED_SYNCHRONOUS)) throw new StoreFailure(STORE.UNSUPPORTED, `synchronous 实际是 ${settings.synchronous}（要求 FULL=2 或更强），非持久提交配置不接受`, settings);
  if (!(settings.busyTimeout > 0 && settings.busyTimeout <= BUSY_TIMEOUT_CAP_MS)) {
    throw new StoreFailure(STORE.UNSUPPORTED, `busy_timeout 实际是 ${settings.busyTimeout}，要求在 (0, ${BUSY_TIMEOUT_CAP_MS}] ms 之间有界`, settings);
  }
  if (settings.extensionLoading.api === 'accepted') {
    throw new StoreFailure(STORE.UNSUPPORTED, '这个 Node 在 allowExtension:false 下仍允许开启扩展加载：本存储拒绝在可扩展加载的驱动上运行', settings);
  }
  if (settings.userVersion > MIGRATIONS.length) {
    throw new StoreFailure(STORE.SCHEMA_DRIFT, `库的 user_version=${settings.userVersion} 高于本代码支持的 ${MIGRATIONS.length}：不受控升级被拒绝，先把代码升到对应版本再打开写路径`, settings);
  }
  if (expectedUserVersion !== null && settings.userVersion !== expectedUserVersion) {
    throw new StoreFailure(STORE.PRECONDITION, `要求 user_version=${expectedUserVersion}，实际 ${settings.userVersion}`, settings);
  }
  const handle = {
    file: absolute,
    db,
    settings,
    environment: probe,
    rootCheck,
    schemaId: RUNSTORE_SCHEMA_ID,
    txDepth: 0,
    txCounter: 1,
    writableAdmitted: false,
    tables: () => [...tableSet(db)].sort(),
    // G03：水位每次实时查，不在 open 时定死——新库 open→migrate→写事件之后，同一句柄要看得见自己的写入。
    seq: () => (tableSet(db).has('events') ? Number(db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM events').get().s) : 0),
    identity: () => ({ ...storeIdentity(absolute), userVersion: Number(readPragma(db, 'user_version')), journalMode: String(readPragma(db, 'journal_mode')) }),
    migrationHistory: () => verifyMigrationHistory(handle),
    inTransaction: work => withWriteTransaction(handle, work, { label: 'caller' }),
    close: () => db.close(),
  };
  if (requireMigrated) {
    if (settings.userVersion < MIGRATIONS.length) {
      throw new StoreFailure(STORE.SCHEMA_DRIFT, `要求已迁移到 ${MIGRATIONS.length}，实际 ${settings.userVersion}：半升级库不接受写操作`, settings);
    }
    assertWritable(handle, 'openStore(requireMigrated)');
  }
  return handle;
}

export function storeIdentity(file) {
  const absolute = path.resolve(file);
  if (!fs.existsSync(absolute)) return { file: absolute, exists: false };
  const bytes = fs.readFileSync(absolute);
  const sidecars = ['wal', 'shm'].map(suffix => {
    const candidate = `${absolute}-${suffix}`;
    const exists = fs.existsSync(candidate);
    return { suffix, exists, bytes: exists ? fs.statSync(candidate).size : 0, sha256: exists ? sha256(fs.readFileSync(candidate)) : null };
  });
  return { file: absolute, exists: true, bytes: bytes.length, sha256: sha256(bytes), sidecars };
}

// WAL 的帧数从文件头算：不调用会推进检查点的 wal_checkpoint()，观测不该改变被观测的现场。
export function walState(file) {
  const wal = `${path.resolve(file)}-wal`;
  if (!fs.existsSync(wal)) return { exists: false, bytes: 0, frames: null, pageSize: null, sha256: null };
  const buffer = fs.readFileSync(wal);
  const pageSize = buffer.length >= 12 ? buffer.readUInt32BE(8) : null;
  const frames = pageSize ? Math.max(0, Math.floor((buffer.length - 32) / (pageSize + 24))) : null;
  return { exists: true, bytes: buffer.length, pageSize, frames, sha256: sha256(buffer) };
}

// 迁移要重建被外键引用的父表，按 SQLite 的在线迁移做法在整个批次外临时关掉外键、结束后恢复并自证：
// 事务内改这个 PRAGMA 是空操作，所以只能在 BEGIN 之前设、批处理结束后复原，并且必须核回 1。
export function migrateStore(store, { targetVersion = MIGRATIONS.length, injectFailureVersion = null, actor = 'run-store' } = {}) {
  if (!(Number.isInteger(targetVersion) && targetVersion >= 0 && targetVersion <= MIGRATIONS.length)) {
    throw new StoreFailure(STORE.UNSUPPORTED, `迁移目标 ${targetVersion} 超出本代码支持范围（0～${MIGRATIONS.length}）`);
  }
  const baseline = tableSet(store.db);
  const applied = [];
  if (Number(readPragma(store.db, 'foreign_keys')) === 1) store.db.exec('PRAGMA foreign_keys = OFF');
  try {
    for (const migration of MIGRATIONS.filter(row => row.version > Number(readPragma(store.db, 'user_version')) && row.version <= targetVersion)) {
      store.db.exec('BEGIN IMMEDIATE');
      try {
        store.db.exec(migration.sql);
        store.db.prepare('INSERT INTO schema_migrations (version, name, digest, applied_at, actor) VALUES (?, ?, ?, ?, ?)').run(migration.version, migration.name, migrationDigest(migration), nowIso(), actor);
        if (injectFailureVersion === migration.version) throw new StoreFailure(STORE.INTERRUPTED, `夹具在 version ${migration.version} 提交前中断迁移`, { injected: true, version: migration.version });
        store.db.exec(`PRAGMA user_version = ${migration.version}`);
        store.db.exec('COMMIT');
        applied.push({ version: migration.version, name: migration.name, digest: migrationDigest(migration) });
      } catch (error) {
        try { store.db.exec('ROLLBACK'); } catch { /* 已经回滚 */ }
        const residual = [...tableSet(store.db)].filter(name => !baseline.has(name));
        const userVersion = Number(readPragma(store.db, 'user_version'));
        store.writableAdmitted = false;
        throw new StoreFailure(error.code ?? STORE.INTERRUPTED, `迁移在 version ${migration.version} 失败并整体回滚：user_version=${userVersion}，残留表=${residual.length ? residual.join('，') : '无'}`, { version: migration.version, residualTables: residual, userVersion });
      }
    }
  } finally {
    store.db.exec('PRAGMA foreign_keys = ON');
  }
  store.settings.userVersion = Number(readPragma(store.db, 'user_version'));
  store.settings.foreignKeys = Number(readPragma(store.db, 'foreign_keys'));
  store.writableAdmitted = false;
  const history = verifyMigrationHistory(store);
  if (store.settings.userVersion === MIGRATIONS.length && history.problems.length) {
    throw new StoreFailure(STORE.SCHEMA_DRIFT, `迁移到 ${MIGRATIONS.length} 之后历史核对仍不通过：${history.problems.join('；')}`, history);
  }
  if (store.settings.foreignKeys !== 1) throw new StoreFailure(STORE.UNSUPPORTED, `迁移结束后 foreign_keys 仍是 ${store.settings.foreignKeys}：外键必须复原`, store.settings);
  return { applied, userVersion: store.settings.userVersion, foreignKeys: store.settings.foreignKeys, migrationRows: store.db.prepare('SELECT version, name, digest FROM schema_migrations ORDER BY version').all(), history };
}

// ── 事实写入（4.3）──────────────────────────────────────────────────────────
export const readTask = (db, taskId, projectId) => db.prepare('SELECT task_id, project_id, current_revision, state FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId) ?? null;
export const attemptRow = (store, attemptId) => store.db.prepare(`SELECT attempt_id, run_id, task_id, project_id, revision, stage, state, epoch, owner, claim_token, revoked_at, heartbeat_at, managed_process_json,
  fingerprint, output_root, accepted_seq, started_at, finished_at, verified, owner_accepted, preview_visible FROM stage_attempts WHERE attempt_id = ?`).get(attemptId) ?? null;

export const currentRevisionOf = (store, { projectId, taskId }) => readTask(store.db, taskId, projectId)?.current_revision ?? null;

export function ensureProject(store, { projectId, note = null }) {
  return withWriteTransaction(store, () => {
    store.db.prepare('INSERT OR IGNORE INTO projects (project_id, created_at, note) VALUES (?, ?, ?)').run(projectId, nowIso(), note);
    return { projectId, present: true };
  }, { label: 'ensureProject' });
}

export function upsertTask(store, { projectId, taskId, revision, state = 'DRAFT', spec = {}, fingerprint = null }) {
  return withWriteTransaction(store, () => {
    ensureProject(store, { projectId });
    const existing = readTask(store.db, taskId, projectId);
    if (!existing) {
      if (!TASK_STATES.includes(state)) throw new StoreFailure(STORE.STATE_INVALID, `任务初始状态 ${state} 不在 D04 集合里（可用：${TASK_STATES.join('、')}）`);
      store.db.prepare('INSERT INTO tasks (task_id, project_id, current_revision, state, updated_at) VALUES (?, ?, ?, ?, ?)').run(taskId, projectId, revision, state, nowIso());
    }
    // 登记新修订不推进 current_revision：当前写权由带 expectedRevision 的那次状态迁移交出，
    // 否则"登记＝立刻获得当前写权"会让双连接竞争失去意义。
    const digest = sha256(JSON.stringify(spec));
    const hasRevision = store.db.prepare('SELECT spec_digest FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
    if (!hasRevision) {
      store.db.prepare('INSERT INTO revisions (task_id, project_id, revision, spec_digest, task_spec_json, fingerprint, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(taskId, projectId, revision, digest, JSON.stringify(spec), fingerprint, nowIso());
      // 序列见证：存在性与字段都得进同一条序列，否则固定 S 之后新登记的 task/revision 会渗进旧 S 的集合与详情
      // （feedback-04 的①②）。这里记的是"这一次写确实发生了"的那一条，不带 attempt——主体不全时宁可不记。
      if (!existing) {
        insertEvent(store, { attemptId: null, projectId, taskId, revision, kind: TASK_REGISTERED, payload: { state, currentRevision: revision, specDigest: digest, updatedAt: store.db.prepare('SELECT updated_at AS u FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId).u } });
      }
      insertEvent(store, { attemptId: null, projectId, taskId, revision, kind: REVISION_REGISTERED, payload: { specDigest: digest, taskExistsBefore: Boolean(existing), ...(existing ? {} : { createdAtTask: true }) } });
    } else if (hasRevision.spec_digest !== digest) {
      throw new StoreFailure(STORE.SCHEMA_DRIFT, `同一 task/revision 的规格摘要不同：${taskId}@${revision}（登记 ${hasRevision.spec_digest}，本次 ${digest}）`);
    }
    return readTask(store.db, taskId, projectId);
  }, { label: 'upsertTask' });
}

// D04：attempt 从 PREPARED 起，写权由带 expectedRevision／expectedEpoch 的 claim 交出；这里不递增代次。
export function openAttempt(store, { projectId, taskId, revision, runId, attemptId = `att-${crypto.randomBytes(6).toString('hex')}`, stage = 'execute', epoch = 0, owner = null, fingerprint = null, outputRoot = null, expectedRevision = null }) {
  return withWriteTransaction(store, () => {
    const task = readTask(store.db, taskId, projectId);
    if (!task) throw new StoreFailure(STORE.PRECONDITION, `任务 ${taskId}（项目 ${projectId}）还没登记：attempt 不能凭空挂在不存在的任务上`);
    if (expectedRevision !== null && task.current_revision !== expectedRevision) {
      throw new StoreFailure(STORE.REVISION_CONFLICT, `开 attempt 声明 expectedRevision=${expectedRevision}，实际 ${task.current_revision}`);
    }
    const revisionRow = store.db.prepare('SELECT 1 AS hit FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
    if (!revisionRow) throw new StoreFailure(STORE.PRECONDITION, `attempt 引用的 ${taskId}@${revision} 还没有登记规格`);
    store.db.prepare(`INSERT INTO stage_attempts (attempt_id, run_id, task_id, project_id, revision, stage, state, epoch, owner, heartbeat_at, fingerprint, output_root, started_at)
      VALUES (?, ?, ?, ?, ?, ?, 'PREPARED', ?, ?, NULL, ?, ?, ?)`)
      .run(attemptId, runId, taskId, projectId, revision, stage, epoch, owner, fingerprint, outputRoot, nowIso());
    // attempt 的存在性也要进序列：以前 accepted_seq 默认 0 通不过任何"S≤它"的判断，
    // 而只看当前表就会让 S 之后新建的 attempt 被反投进旧水位（feedback-04 的③）。
    insertEvent(store, { attemptId, projectId, taskId, revision, kind: ATTEMPT_OPENED, payload: { stage, state: 'PREPARED', epoch, owner: owner ?? null, runId } });
    return { attemptId, runId, stage, epoch, owner, state: 'PREPARED' };
  }, { label: 'openAttempt' });
}

// 推进"当前修订"是一次显式的、带前置的写操作，不是登记的副作用。
export function setCurrentRevision(store, { projectId, taskId, revision, expectedRevision }) {
  return withWriteTransaction(store, () => {
    const registered = store.db.prepare('SELECT 1 AS hit FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
    if (!registered) throw new StoreFailure(STORE.PRECONDITION, `把当前修订切到 ${revision} 之前，该修订的规格还没登记：不能切到一个不存在于库里的修订`);
    const touched = store.db.prepare('UPDATE tasks SET current_revision = ?, updated_at = ? WHERE task_id = ? AND project_id = ? AND current_revision = ?')
      .run(revision, nowIso(), taskId, projectId, expectedRevision);
    if (touched.changes !== 1) throw new StoreFailure(STORE.REVISION_CONFLICT, `把当前修订切到 ${revision} 没命中：声明的 expectedRevision=${expectedRevision} 与库里不一致`);
    // 切修订是一次有事实的写：留下 before/after 见证，读侧才能把旧 S 的 currentRevision／updatedAt 恢复成那一份，
    // 而不是拿切换后的当前表冒充旧水位（feedback-04 的①）。
    insertEvent(store, { attemptId: null, projectId, taskId, revision, kind: REVISION_CURRENT, payload: { revisionBefore: expectedRevision, revisionAfter: revision, updatedAt: store.db.prepare('SELECT updated_at AS u FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId).u } });
    return { projectId, taskId, currentRevision: revision };
  }, { label: 'setCurrentRevision' });
}

function validateTransition(allowed, from, toState, collection, label) {
  if (!collection.includes(toState)) throw new StoreFailure(STORE.STATE_INVALID, `${label}目标状态 ${toState} 不在正式集合里（可用：${collection.join('、')}）`, { allowed: collection });
  if (from !== null && from !== undefined) {
    if (!collection.includes(from)) throw new StoreFailure(STORE.STATE_INVALID, `${label}前置状态 ${from} 不在正式集合里`, { allowed: collection });
    if (!allowed[from].includes(toState)) throw new StoreFailure(STORE.STATE_INVALID, `${label} ${from}→${toState} 不是合法迁移（${from} 的出边：${allowed[from].join('、') || '终态，无出边'}）`, { from, to: toState, legal: allowed[from] });
  }
}

// 4.3：任务状态、阶段状态、事件与外发在同一条短事务里，每一步都是带完整身份的条件更新。
export function commitTransition(store, {
  projectId, taskId, revision, attemptId, expectedRevision, expectedEpoch = null, owner = null,
  taskTransition = null, attemptTransition = null, eventType, eventId = null, eventPayload = {}, outbox: outboxRows = [], injectFailureAt = null, holdMarkerFile = null, holdMs = 4000,
}) {
  if (!Array.isArray(outboxRows)) throw new StoreFailure(STORE.PRECONDITION, 'outbox 必须是数组：把单条对象当列表写进来会丢掉投递计数');
  if (outboxRows.some(row => !row?.kind || row.payload === undefined)) throw new StoreFailure(STORE.PRECONDITION, '外发条目必须带 kind 与 payload，空记录不算投递');
  if (typeof eventType !== 'string' || !eventType.trim()) throw new StoreFailure(STORE.PRECONDITION, '事件类型必须是非空字符串：空类型的事件没法追溯');
  if (typeof attemptId !== 'string' || !attemptId.trim()) throw new StoreFailure(STORE.PRECONDITION, '状态迁移必须挂在具体 attempt 上');
  if (!Number.isInteger(expectedRevision)) throw new StoreFailure(STORE.PRECONDITION, `迁移必须带 expectedRevision（整数），收到 ${JSON.stringify(expectedRevision)}：省略它就证明不了这次提交拥有当前写权`);
  if (!taskTransition && !attemptTransition) throw new StoreFailure(STORE.PRECONDITION, '至少要声明一个状态迁移（任务或阶段）；只写事件请走 emit');
  return withWriteTransaction(store, () => {
    const current = readTask(store.db, taskId, projectId);
    if (!current) throw new StoreFailure(STORE.PRECONDITION, `任务 ${taskId} 在项目 ${projectId} 下没有登记：先写 revisions 再迁状态`);
    if (current.current_revision !== expectedRevision) {
      throw new StoreFailure(STORE.REVISION_CONFLICT, `期望 current_revision=${expectedRevision}，实际 ${current.current_revision}：这一次提交不拥有当前写权`, { observed: current.current_revision });
    }
    const attempt = store.db.prepare('SELECT attempt_id, task_id, project_id, revision, state, epoch, owner FROM stage_attempts WHERE attempt_id = ?').get(attemptId);
    if (!attempt) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里：状态迁移不能凭空造执行记录`);
    if (attempt.project_id !== projectId || attempt.task_id !== taskId || attempt.revision !== revision) {
      throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 真实属于 ${attempt.project_id}/${attempt.task_id}@${attempt.revision}，本次声明 ${projectId}/${taskId}@${revision}：事件归属取库里的那份`, { observed: { projectId: attempt.project_id, taskId: attempt.task_id, revision: attempt.revision } });
    }
    if (expectedEpoch !== null && attempt.epoch !== expectedEpoch) {
      throw new StoreFailure(STORE.REVISION_CONFLICT, `期望代次 ${expectedEpoch}，库里已是 ${attempt.epoch}：旧代次不能提交`, { observed: attempt.epoch });
    }
    if (owner !== null && attempt.owner !== owner) {
      throw new StoreFailure(STORE.REVISION_CONFLICT, `库里持有者是 ${String(attempt.owner)}，本次声明 ${owner}：只有当前持有者能提交`, { observed: attempt.owner });
    }
    // 出边合法性按"库里实测的前置"核：调用方省略 from 时不能用跳过校验的口子把一个非法迁移说成合法。
    if (taskTransition) validateTransition(TASK_TRANSITIONS, taskTransition.from ?? current.state, taskTransition.to, TASK_STATES, '任务状态');
    if (attemptTransition) validateTransition(ATTEMPT_TRANSITIONS, attemptTransition.from ?? attempt.state, attemptTransition.to, ATTEMPT_STATES, '阶段状态');
    // 改之前的两处状态：读侧要能按 seq 往回投影（只查当前表就会把"两个现在"混进一次固定水位）。
    const stateWitness = { taskStateBefore: current.state, attemptStateBefore: attempt.state };
    if (taskTransition) {
      const from = taskTransition.from ?? current.state;
      const touched = store.db.prepare('UPDATE tasks SET state = ?, updated_at = ? WHERE task_id = ? AND project_id = ? AND state = ? AND current_revision = ?')
        .run(taskTransition.to, nowIso(), taskId, projectId, from, expectedRevision);
      if (touched.changes !== 1) throw new StoreFailure(STORE.REVISION_CONFLICT, `任务状态条件更新没命中（声明 ${from}→${taskTransition.to}）：并发里已有别人改过当前状态`);
    }
    if (attemptTransition) {
      const from = attemptTransition.from ?? attempt.state;
      const isTerminal = ATTEMPT_TERMINAL_STATES.includes(attemptTransition.to) ? 1 : 0;
      const touched = store.db.prepare(`UPDATE stage_attempts SET state = ?, finished_at = ?, heartbeat_at = CASE WHEN ? = 1 THEN NULL ELSE heartbeat_at END
        WHERE attempt_id = ? AND task_id = ? AND project_id = ? AND revision = ? AND state = ? AND epoch = ? AND COALESCE(owner, '') = ?`)
        .run(attemptTransition.to, isTerminal ? nowIso() : null, isTerminal,
          attemptId, taskId, projectId, revision, from, attempt.epoch, attempt.owner ?? '');
      if (touched.changes !== 1) throw new StoreFailure(STORE.PRECONDITION, `阶段状态条件更新没命中：${attemptId} 的前置 ${from}／代次 ${attempt.epoch}／持有者与库里不一致——worker 只能写自身 attempt 的当代次`, { attemptId, from, epoch: attempt.epoch, owner: attempt.owner });
    }
    // 状态投影要能被"按 seq 回放"：读侧若只能查当前表，固定水位就会被写成"两个现在"（ROOT 的 G8-SNAPSHOT-DRIFT）。
    // 所以这次提交改完之后的两处状态、修订与代次，随事件正文一起落进 payload——
    // 调用方给的 eventPayload 不能覆盖这几个键（覆盖等于伪造历史状态）。
    const stateAfter = {
      taskStateBefore: stateWitness.taskStateBefore,
      taskStateAfter: readTask(store.db, taskId, projectId).state,
      attemptStateBefore: stateWitness.attemptStateBefore,
      attemptStateAfter: store.db.prepare('SELECT state FROM stage_attempts WHERE attempt_id = ?').get(attemptId).state,
      revisionAfter: revision,
      epochAfter: attempt.epoch,
      // 主体字段也随同一次提交落见证：读侧按 S 回放时要恢复的是"那一刻的当前修订与更新时间"，
      // 只看当前表就会把 S 之后切修订／改时间的结果读成旧水位的事实（feedback-04 的①）。
      revisionCurrentAfter: readTask(store.db, taskId, projectId).currentRevision,
      updatedAtAfter: store.db.prepare('SELECT updated_at AS updatedAt FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId).updatedAt,
    };
    const seq = insertEvent(store, { attemptId, projectId, taskId, revision, kind: eventType, payload: { ...eventPayload, ...stateAfter }, eventId });
    // 注入点上的"事务内读回"：证明这一次确实把任务与阶段两处状态都改过（而不是只改了任务、
    // 阶段本来就停在原值）。回滚之后两处都要一起消失，才叫整有整无。
    const inTxWitness = () => ({
      taskState: readTask(store.db, taskId, projectId).state,
      attemptState: store.db.prepare('SELECT state FROM stage_attempts WHERE attempt_id = ?').get(attemptId).state,
      // 事务内读回只看"这一次提交落的那条事件本身"（按 attempt＋事件类型）：登记／开 attempt／认领的见证是别人的事实，
      // 拿全表或全 attempt 计数会把它们混成一个数，整有整无的判据也就失去指向。
      eventRows: store.db.prepare('SELECT COUNT(*) AS n FROM events WHERE attempt_id = ? AND kind = ?').get(attemptId, eventType).n,
      outboxRows: store.db.prepare('SELECT COUNT(*) AS n FROM outbox WHERE attempt_id = ?').get(attemptId).n,
    });
    if (injectFailureAt === 'after-event') throw new StoreFailure(STORE.INTERRUPTED, '夹具在事件写入后中断提交', { point: 'after-event', inTx: inTxWitness() });
    // 生产事务里的真实暂停点：只由显式参数进入，父侧在标记落盘后 SIGKILL 这一份子进程，
    // 用来证"状态／事件／外发要么全有要么全无"，而不是用手写 SQL 模仿一次事务。
    if (injectFailureAt === 'hold-for-kill') {
      if (!holdMarkerFile) throw new StoreFailure(STORE.PRECONDITION, 'hold-for-kill 需要 holdMarkerFile：注入点必须能被父进程观察到');
      fs.writeFileSync(holdMarkerFile, `${JSON.stringify({ point: 'after-event', seq, pid: process.pid, attemptId, at: nowIso(), inTx: inTxWitness() })}\n`);
      sleepSync(holdMs);
    }
    for (const row of outboxRows) {
      store.db.prepare('INSERT INTO outbox (message_id, seq, attempt_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(row.messageId ?? `msg-${seq}-${crypto.randomBytes(6).toString('hex')}`, seq, attemptId, row.kind, JSON.stringify(row.payload), nowIso());
    }
    if (injectFailureAt === 'before-commit') throw new StoreFailure(STORE.INTERRUPTED, '夹具在 COMMIT 之前中断提交', { point: 'before-commit', inTx: inTxWitness() });
    return {
      seq,
      eventId,
      state: readTask(store.db, taskId, projectId).state,
      attemptState: store.db.prepare('SELECT state FROM stage_attempts WHERE attempt_id = ?').get(attemptId).state,
      event: store.db.prepare('SELECT seq, event_id, attempt_id, task_id, project_id, revision, kind, payload_json FROM events WHERE seq = ?').get(seq),
      outbox: store.db.prepare('SELECT message_id, seq, kind FROM outbox WHERE seq = ?').all(seq),
    };
  }, { label: 'commitTransition' });
}

// G5-E09：事件主体只从库里的 attempt 取；调用方给的 project/task/revision 只用于核对，不给就用真实值。
// 4.2：两个分支都经 withWriteTransaction——半升级／迁移失败／还没获写资格的句柄在这里被同一道 assertWritable 具名拒，
// 直写 db.prepare 会绕过那道闸，把"版本落后却已被写入"的库留给下一次迁移原样搬走。
// 已在事务里的调用方由 withWriteTransaction 走 SAVEPOINT，外层回滚照样带走这一笔，嵌套形状不变。
export function insertEvent(store, { attemptId, projectId = null, taskId = null, revision = null, kind, payload = {}, eventId = null }) {
  if (typeof kind !== 'string' || !kind.trim()) throw new StoreFailure(STORE.PRECONDITION, '事件类型必须是非空字符串');
  return withWriteTransaction(store, () => {
    if (attemptId === null || attemptId === undefined) {
      // 任务级／修订级见证：主体只能来自调用方声明＋库里的真实修订行，绝不借别人的 attempt 顶名。
      if (!projectId || !taskId || !Number.isInteger(revision)) {
        throw new StoreFailure(STORE.PRECONDITION, `不带 attempt 的事件必须给完整主体（project/task/revision）：收到 ${JSON.stringify({ projectId, taskId, revision })}——主体不全就没有可回投影的水位`);
      }
      const revisionRow = store.db.prepare('SELECT spec_digest AS specDigest, created_at AS createdAt FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
      if (!revisionRow) throw new StoreFailure(STORE.PRECONDITION, `任务级见证指向还没登记的规格 ${projectId}/${taskId}@${revision}：不能把见证挂在不存在的主写上`);
      const inserted = store.db.prepare('INSERT INTO events (event_id, attempt_id, task_id, project_id, revision, kind, payload_json, created_at) VALUES (?, NULL, ?, ?, ?, ?, ?, ?)')
        .run(eventId, taskId, projectId, revision, kind, JSON.stringify(payload), nowIso());
      return Number(inserted.lastInsertRowid);
    }
    const attempt = store.db.prepare('SELECT attempt_id, task_id, project_id, revision FROM stage_attempts WHERE attempt_id = ?').get(attemptId);
    if (!attempt) throw new StoreFailure(STORE.PRECONDITION, `事件必须挂在真实 attempt 上：${attemptId} 不存在`);
    if (projectId !== null && attempt.project_id !== projectId) throw new StoreFailure(STORE.PRECONDITION, `事件声明的项目 ${projectId} 与 attempt 真实的 ${attempt.project_id} 不一致：不能把事件挂到别的主体上`);
    if (taskId !== null && attempt.task_id !== taskId) throw new StoreFailure(STORE.PRECONDITION, `事件声明的任务 ${taskId} 与 attempt 真实的 ${attempt.task_id} 不一致`);
    if (revision !== null && attempt.revision !== revision) throw new StoreFailure(STORE.PRECONDITION, `事件声明的修订 ${revision} 与 attempt 真实的 ${attempt.revision} 不一致`);
    const inserted = store.db.prepare('INSERT INTO events (event_id, attempt_id, task_id, project_id, revision, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(eventId, attemptId, attempt.task_id, attempt.project_id, attempt.revision, kind, JSON.stringify(payload), nowIso());
    return Number(inserted.lastInsertRowid);
  }, { label: 'insertEvent' });
}

// ── 命令收据（4.4）────────────────────────────────────────────────────────
// 一个事务里原子登记：完整主体（attempt→project/task/revision）＋ expectedRevision ＋ 幂等键唯一约束。
// 两个客户端同时到时后者只能拿到"同正文重放"或"正文／主体冲突"；效果不在锁内跑，也就不会被跑两遍。
export function admitCommand(store, { attemptId, capability, idempotencyKey, requestText, expectedRevision, effectState = 'PENDING', busyRetries = 3, injectBusyAttempts = 0 }) {
  if (!Number.isInteger(expectedRevision)) throw new StoreFailure(STORE.PRECONDITION, `命令必须带 expectedRevision（整数），收到 ${JSON.stringify(expectedRevision)}`);
  // 有界退让本身必须有界：给 Infinity 就是无界等待，读起来像"很稳健"其实会挂死调用方。
  if (!(Number.isInteger(busyRetries) && busyRetries >= 0 && busyRetries <= MAX_BUSY_RETRIES)) {
    throw new StoreFailure(STORE.PRECONDITION, `busyRetries 必须是 0～${MAX_BUSY_RETRIES} 的整数（收到 ${JSON.stringify(busyRetries)}）：退让上限不能无限`);
  }
  const requestSha256 = sha256(String(requestText));
  let backoffs = 0;
  let injected = 0;
  for (;;) {
    try {
      return withWriteTransaction(store, () => {
        if (injected < injectBusyAttempts) {
          injected += 1;
          return busier();
        }
        const subject = store.db.prepare(`SELECT a.attempt_id, a.task_id, a.project_id, a.revision, a.epoch, a.owner, t.current_revision
          FROM stage_attempts a JOIN tasks t ON t.task_id = a.task_id AND t.project_id = a.project_id WHERE a.attempt_id = ?`).get(attemptId);
        if (!subject) throw new StoreFailure(STORE.PRECONDITION, `attempt ${attemptId} 不在库里：命令不能凭空调用`);
        if (expectedRevision !== subject.current_revision) {
          throw new StoreFailure(STORE.REVISION_CONFLICT, `命令声明 expectedRevision=${expectedRevision}，实际 ${subject.current_revision}`, { observed: subject.current_revision, attemptId });
        }
        const commandId = `cmd-${crypto.randomBytes(8).toString('hex')}`;
        try {
          store.db.prepare(`INSERT INTO commands (command_id, attempt_id, capability, idempotency_key, request_sha256, expected_revision, effect_state, result_json, recorded_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`).run(commandId, attemptId, capability, idempotencyKey, requestSha256, subject.current_revision, effectState, nowIso());
        } catch (error) {
          if (!/UNIQUE constraint failed: commands\.idempotency_key/.test(String(error.message ?? error))) throw error;
          const existing = store.db.prepare('SELECT command_id, attempt_id, capability, request_sha256, expected_revision, effect_state, result_json FROM commands WHERE idempotency_key = ?').get(idempotencyKey);
          if (!existing) throw new StoreFailure(STORE.PRECONDITION, `幂等键 ${idempotencyKey} 报冲突却查不到登记行：库里的事实在动，这次不算完成`);
          if (existing.request_sha256 !== requestSha256) {
            throw new StoreFailure(STORE.IDEMPOTENCY_CONFLICT, `幂等键 ${idempotencyKey} 已登记另一份正文（已有 ${existing.request_sha256}，本次 ${requestSha256}）：不重做副作用`, { commandId: existing.command_id });
          }
          if (existing.attempt_id !== attemptId || existing.capability !== capability) {
            throw new StoreFailure(STORE.IDEMPOTENCY_CONFLICT, `幂等键 ${idempotencyKey} 已绑在 ${existing.attempt_id}/${existing.capability}，本次却是 ${attemptId}/${capability}：同键不同主体不算重放`, { commandId: existing.command_id });
          }
          return { replayed: true, commandId: existing.command_id, effectState: existing.effect_state, result: existing.result_json ? JSON.parse(existing.result_json) : null, recordedRevision: existing.expected_revision, attemptId, capability, busyBackoffs: backoffs };
        }
        return { replayed: false, commandId, effectState, attemptId, capability, recordedRevision: subject.current_revision, busyBackoffs: backoffs };
      }, { label: 'admitCommand' });
    } catch (error) {
      if (error && error.busyInjected === true) {
        backoffs += 1;
        if (backoffs > busyRetries) throw new StoreFailure(STORE.BUSY, `命令在 ${busyRetries} 次有界退让后仍拿不到写锁：状态保持未确认，不伪报已完成`, { idempotencyKey, backoffs });
        sleepSync(Math.min(BUSY_TIMEOUT_CAP_MS, 10 * 2 ** backoffs));
        continue;
      }
      if (error instanceof StoreFailure) throw error;
      if (isBusy(error)) {
        if (backoffs >= busyRetries) throw new StoreFailure(STORE.BUSY, `命令在 ${busyRetries} 次有界退让后仍拿不到写锁：状态保持未确认，不伪报已完成`, { idempotencyKey, backoffs });
        backoffs += 1;
        sleepSync(Math.min(BUSY_TIMEOUT_CAP_MS, 10 * 2 ** backoffs));
        continue;
      }
      throw new StoreFailure(STORE.PRECONDITION, `命令登记失败：${String(error.message ?? error).split('\n')[0]}`, { idempotencyKey });
    }
  }
}

// 注入的忙与真实的忙要能分开：注入只让本轮事务回滚重来，不伪装成产品结论。
function busier() {
  const error = new Error('夹具注入：这一轮拿不到写锁');
  error.busyInjected = true;
  throw error;
}

// node:sqlite 在不同小版本里给的名字不完全一致（code 或 message），所以两种都认，且只认这两种形状。
export function isBusy(error) {
  return /SQLITE_BUSY|database is locked/i.test(`${error?.code ?? ''} ${error?.message ?? ''}`);
}

// 4.4：登记 → 事务外执行效果 → 落定。效果抛错时收据停在 UNCONFIRMED（可能已对外部世界留下痕迹），
// 下一轮必须先探实际效果再决定，不盲目重做。
export function recordCommand(store, { attemptId, capability, idempotencyKey, requestText, expectedRevision, effect = () => ({ status: 'PASS' }), busyRetries = 3, injectBusyAttempts = 0 }) {
  const admission = admitCommand(store, { attemptId, capability, idempotencyKey, requestText, expectedRevision, effectState: 'PENDING', busyRetries, injectBusyAttempts });
  if (admission.replayed) return admission;
  let outcome = null;
  let failure = null;
  try {
    outcome = effect();
  } catch (error) {
    failure = error;
  }
  const effectState = failure ? 'UNCONFIRMED' : (outcome?.effectState ?? 'APPLIED');
  settleCommand(store, { commandId: admission.commandId, attemptId, result: failure ? { error: String(failure.message ?? failure) } : outcome, effectState, expectedFromEffectState: 'PENDING' });
  if (failure) throw failure;
  return { ...admission, effectState, result: outcome };
}

// 19.1：任务级写命令。同一条写事务里落"命令收据＋任务/修订登记＋事件见证"，
// 所以任何一步失败都不会留下"命令说有这个任务、库里没有"的半截事实。
// 幂等：同键先查已有收据——同主体同正文返回重放（不重做副作用），异正文或异主体一律具名冲突。
// 新操作：expectedRevision 必须是字面 "ABSENT"，且同事务内确证目标不存在；已存在就拒，不覆盖。
export const TASK_COMMAND_ABSENT = 'ABSENT';

export function recordTaskCommand(store, {
  idempotencyKey, projectId, taskId, revision, requestText, actor, grantId = null,
  expectedRevision = TASK_COMMAND_ABSENT, effect,
}) {
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new StoreFailure(STORE.PRECONDITION, `任务命令必须带非空 idempotencyKey，收到 ${JSON.stringify(idempotencyKey)}`);
  }
  if (!projectId || !taskId) throw new StoreFailure(STORE.PRECONDITION, `任务命令必须带完整主体（project/task），收到 ${JSON.stringify({ projectId, taskId })}`);
  if (!Number.isInteger(revision) || revision < 1) throw new StoreFailure(STORE.PRECONDITION, `任务命令的 revision 必须是 ≥1 的整数，收到 ${JSON.stringify(revision)}`);
  if (!actor?.kind || !actor?.id) throw new StoreFailure(STORE.PRECONDITION, '任务命令的主体必须来自宿主会话（kind＋id）：不接受载荷自述的署名');
  if (expectedRevision !== TASK_COMMAND_ABSENT) {
    throw new StoreFailure(STORE.PRECONDITION, `创建命令的 expectedRevision 必须是字面 "ABSENT"（实得 ${JSON.stringify(expectedRevision)}）：创建没有"当前修订"可比`, { expectedRevision });
  }
  const requestSha256 = sha256(String(requestText));
  return withWriteTransaction(store, () => {
    const existing = store.db.prepare('SELECT command_id, project_id, task_id, revision, actor_kind, actor_id, request_sha256, spec_digest, effect_state, event_seq, result_json FROM task_commands WHERE idempotency_key = ?').get(idempotencyKey);
    if (existing) {
      if (existing.project_id !== projectId || existing.task_id !== taskId || existing.revision !== revision || existing.actor_kind !== actor.kind || existing.actor_id !== actor.id) {
        throw new StoreFailure(STORE.IDEMPOTENCY_CONFLICT, `幂等键 ${idempotencyKey} 已登记在 ${existing.project_id}/${existing.task_id}@${existing.revision}（主体 ${existing.actor_kind}:${existing.actor_id}），本次却是 ${projectId}/${taskId}@${revision}（主体 ${actor.kind}:${actor.id}）：同键不同主体不算重放`, { commandId: existing.command_id });
      }
      if (existing.request_sha256 !== requestSha256) {
        throw new StoreFailure(STORE.IDEMPOTENCY_CONFLICT, `幂等键 ${idempotencyKey} 已登记另一份正文（已有 ${existing.request_sha256}，本次 ${requestSha256}）：不重做副作用`, { commandId: existing.command_id });
      }
      return { replayed: true, commandId: existing.command_id, effectState: existing.effect_state, eventSeq: existing.event_seq, specDigest: existing.spec_digest, created: existing.result_json ? JSON.parse(existing.result_json) : null };
    }
    const target = store.db.prepare('SELECT 1 AS one FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
    if (target) {
      throw new StoreFailure(STORE.REVISION_CONFLICT, `创建声明 expectedRevision:"ABSENT"，但 ${projectId}/${taskId} 已在库里：新操作不能覆盖既有任务`, { projectId, taskId, revision });
    }
    const commandId = `tcmd-${crypto.randomBytes(8).toString('hex')}`;
    // 收据的外键指向 revisions，所以先登记任务/修订与事件见证、再落这张收据——两步仍在同一条写事务里：
    // 任何一步抛错都整体回滚，既不会出现"有收据没任务"，也不会出现"有任务没收据"。
    // 这里不复制 commands 表那套 PENDING→落定：这条命令的效果就是本次库内写入本身，没有"外部已生效、库里未确认"的窗口要记。
    const outcome = effect();
    // 摘要由库里那一行给，不由调用方声明：登记路径用的是 revisions.spec_digest，而合同侧还有另一条规范化摘要算法。
    // 收据里只存库里这一条，收据与修订行才可逐字比；把调用方算的那份写进来等于让同一任务并存两个身份。
    const registered = store.db.prepare('SELECT spec_digest AS digest FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
    if (!registered?.digest || !SHA256_HEX_RE.test(registered.digest)) {
      throw new StoreFailure(STORE.PRECONDITION, `创建命令找不到本次登记的修订规格摘要（${projectId}/${taskId}@${revision}）：库里没有这份事实，收据就不落`);
    }
    const specDigest = registered.digest;
    const witness = store.db.prepare(`SELECT seq FROM events WHERE project_id = ? AND task_id = ? AND revision = ? AND kind = 'task.registered' ORDER BY seq DESC LIMIT 1`).get(projectId, taskId, revision);
    if (!witness) {
      throw new StoreFailure(STORE.PRECONDITION, `创建命令找不到本次 task.registered 事件见证（${projectId}/${taskId}@${revision}）：没有见证就不算创建完成，收据也不落`);
    }
    const eventSeq = witness.seq;
    const settled = store.db.prepare(`INSERT INTO task_commands (command_id, idempotency_key, project_id, task_id, revision, spec_digest, request_sha256, expected_revision, actor_kind, actor_id, grant_id, effect_state, event_seq, result_json, recorded_at, settled_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPLIED', ?, ?, ?, ?)`).run(commandId, idempotencyKey, projectId, taskId, revision, specDigest, requestSha256, TASK_COMMAND_ABSENT, actor.kind, actor.id, grantId, eventSeq, JSON.stringify(outcome ?? null), nowIso(), nowIso());
    if (settled.changes !== 1) throw new StoreFailure(STORE.REVISION_CONFLICT, `创建收据 ${commandId} 没落下去：同事务里这张行没写成功`);
    // created 而不是 result：收据本身才是 result，再套一层同名键会让读的人分不清哪一层是那次创建。
    return { replayed: false, commandId, effectState: 'APPLIED', eventSeq, specDigest, created: outcome };
  }, { label: 'recordTaskCommand' });
}

// 19.1 typed cancel：DRAFT/WAITING→CANCELLED 合法；只允许这两状态且没有任何未终态 attempt（PREPARED/RUNNING 均拒）。
// RUNNING 必须明确拒，不伪造进程已停。幂等先比 type/subject/body 再判断状态——原键重放不因任务已 CANCELLED 误拒。
// type 入 reqhash 防跨命令重放（cancel 和 create 不能用同一个键）。任务状态、task.cancelled 事件、命令收据同事务。
export function recordCancelTaskCommand(store, {
  idempotencyKey, projectId, taskId, revision, requestText, actor, grantId = null,
}) {
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new StoreFailure(STORE.PRECONDITION, `取消命令必须带非空 idempotencyKey，收到 ${JSON.stringify(idempotencyKey)}`);
  }
  if (!projectId || !taskId) throw new StoreFailure(STORE.PRECONDITION, `取消命令必须带完整主体（project/task），收到 ${JSON.stringify({ projectId, taskId })}`);
  if (!Number.isInteger(revision) || revision < 1) throw new StoreFailure(STORE.PRECONDITION, `取消命令的 revision 必须是 ≥1 的整数，收到 ${JSON.stringify(revision)}`);
  if (!actor?.kind || !actor?.id) throw new StoreFailure(STORE.PRECONDITION, '取消命令的主体必须来自宿主会话（kind＋id）');
  const requestSha256 = sha256(String(requestText));
  return withWriteTransaction(store, () => {
    const existing = store.db.prepare('SELECT command_id, project_id, task_id, revision, actor_kind, actor_id, request_sha256, effect_state, event_seq, result_json FROM task_commands WHERE idempotency_key = ?').get(idempotencyKey);
    if (existing) {
      if (existing.project_id !== projectId || existing.task_id !== taskId || existing.revision !== revision || existing.actor_kind !== actor.kind || existing.actor_id !== actor.id) {
        throw new StoreFailure(STORE.IDEMPOTENCY_CONFLICT, `幂等键 ${idempotencyKey} 已登记在 ${existing.project_id}/${existing.task_id}@${existing.revision}（主体 ${existing.actor_kind}:${existing.actor_id}），本次却是 ${projectId}/${taskId}@${revision}（主体 ${actor.kind}:${actor.id}）：同键不同主体不算重放`, { commandId: existing.command_id });
      }
      if (existing.request_sha256 !== requestSha256) {
        throw new StoreFailure(STORE.IDEMPOTENCY_CONFLICT, `幂等键 ${idempotencyKey} 已登记另一份正文（已有 ${existing.request_sha256}，本次 ${requestSha256}）：不重做副作用`, { commandId: existing.command_id });
      }
      return { replayed: true, commandId: existing.command_id, effectState: existing.effect_state, eventSeq: existing.event_seq, cancelled: existing.result_json ? JSON.parse(existing.result_json) : null };
    }
    // 新操作：先读当前状态与 attempt，再决定能否取消。
    const task = store.db.prepare('SELECT current_revision, state, updated_at FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
    if (!task) {
      throw new StoreFailure(STORE.PRECONDITION, `取消声明 target ${taskId}（项目 ${projectId}）不存在：没有可取消的任务`);
    }
    if (task.state === 'RUNNING') {
      throw new StoreFailure(STORE.STATE_INVALID, `取消目标 ${taskId} 当前是 RUNNING：必须明确拒绝，不能伪造进程已停`);
    }
    if (task.state !== 'DRAFT' && task.state !== 'WAITING') {
      throw new StoreFailure(STORE.STATE_INVALID, `取消目标 ${taskId} 当前是 ${task.state}：只有 DRAFT/WAITING 允许取消`);
    }
    // 检查是否有未终态 attempt（PREPARED/RUNNING 均拒）
    const nonTerminalAttempts = store.db.prepare(`
      SELECT COUNT(*) AS cnt FROM stage_attempts WHERE task_id = ? AND project_id = ?
      AND state NOT IN ('SUCCEEDED', 'FAILED', 'CANCELLED', 'STALE')
    `).get(taskId, projectId).cnt;
    if (nonTerminalAttempts > 0) {
      throw new StoreFailure(STORE.STATE_INVALID, `取消目标 ${taskId}@${revision} 有未终态 attempt（${nonTerminalAttempts} 个 PREPARED/RUNNING）：不允许取消`);
    }
    // 当前 revision 前置检查
    if (task.current_revision !== revision) {
      throw new StoreFailure(STORE.REVISION_CONFLICT, `取消声明 expectedRevision=${revision}，实际 ${task.current_revision}`);
    }
    // cancel 收据没有自己的 spec，但 task_commands.spec_digest 是 NOT NULL：填目标修订在 revisions 表里的规格摘要。
    const targetRevision = store.db.prepare('SELECT spec_digest AS digest FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
    if (!targetRevision) throw new StoreFailure(STORE.PRECONDITION, `取消目标 ${taskId}@${revision} 没有修订登记：revision 前置已对上却查不到 revisions 行，状态不一致`);
    // 更新任务状态为 CANCELLED
    store.db.prepare('UPDATE tasks SET state = ?, updated_at = ? WHERE task_id = ? AND project_id = ?').run('CANCELLED', nowIso(), taskId, projectId);
    // 序列见证：task.cancelled
    const cancelledEventSeq = insertEvent(store, { attemptId: null, projectId, taskId, revision, kind: TASK_CANCELLED, payload: { fromState: task.state, currentRevision: revision, updatedAt: task.updated_at } });
    // 落收据
    const commandId = `tcmd-${crypto.randomBytes(8).toString('hex')}`;
    const cancelledOutcome = { task: { projectId, taskId, revision }, fromState: task.state };
    const settled = store.db.prepare(`INSERT INTO task_commands (command_id, idempotency_key, project_id, task_id, revision, spec_digest, request_sha256, expected_revision, actor_kind, actor_id, grant_id, effect_state, event_seq, result_json, recorded_at, settled_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPLIED', ?, ?, ?, ?)`).run(commandId, idempotencyKey, projectId, taskId, revision, targetRevision.digest, requestSha256, String(revision), actor.kind, actor.id, grantId, cancelledEventSeq, JSON.stringify(cancelledOutcome), nowIso(), nowIso());
    if (settled.changes !== 1) throw new StoreFailure(STORE.REVISION_CONFLICT, `取消收据 ${commandId} 没落下去：同事务里这张行没写成功`);
    return { replayed: false, commandId, effectState: 'APPLIED', eventSeq: cancelledEventSeq, cancelled: cancelledOutcome };
  }, { label: 'recordCancelTaskCommand' });
}

// 19.1b 任务级 start/resume 命令：与 recordCancelTaskCommand 同形状的一条具名最小函数——
// 同键幂等先比主体与请求摘要（type 已在 requestText 里，跨命令不能互重放）→ 读库里的真实源状态 →
// 修订前置 → 条件状态迁移 → task.ready／task.resumed 见证与命令收据落在同一条写事务里，任何一步失败整笔回滚。
// 语义钉死四条：start 只从 DRAFT 排队；resume 只从 WAITING／BLOCKED／FAILED 续跑——这三态是 TASK_TRANSITIONS 里有 READY 出边
// 且 D04/spec 承认"可核验恢复"的集合（BLOCKED→READY 见 :40、FAILED→READY 见 :41；design.md:115-129 恢复保留 taskId、
// 新尝试用新 attemptId）；CANCELLED/COMPLETED 无出边、RUNNING 归执行链，命令面一律拒。目标都是 READY（不是 RUNNING，
// RUNNING 归执行链 claim 所有）；有未终态 attempt（不分 revision）时命令面不代排队／不代恢复——"不允许多个活动 attempt 排队"
// 在任务级命令面的形态＝任何执行侧仍持有就拒，跨 revision 的活动 attempt 也算（下面的计数故意不按 revision 过滤）；
// 合法迁移以既有 TASK_TRANSITIONS 为唯一权威，终态旧 attempt 与历史事件一步都不动（不重置、不清理、不新建）。
export function recordLifecycleTaskCommand(store, {
  idempotencyKey, projectId, taskId, revision, requestText, actor, grantId = null, command,
}) {
  const LIFECYCLE = Object.freeze({
    'start-task': { outcomeKey: 'started', fromStates: ['DRAFT'], eventKind: TASK_READY },
    'resume-task': { outcomeKey: 'resumed', fromStates: TASK_RESUME_STATES, eventKind: TASK_RESUMED },
  });
  const semantics = LIFECYCLE[command];
  if (!semantics) throw new StoreFailure(STORE.PRECONDITION, `start/resume 入口只认 ${Object.keys(LIFECYCLE).join('／')}，收到 ${JSON.stringify(command)}`);
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new StoreFailure(STORE.PRECONDITION, `${command} 必须带非空 idempotencyKey，收到 ${JSON.stringify(idempotencyKey)}`);
  }
  if (!projectId || !taskId) throw new StoreFailure(STORE.PRECONDITION, `${command} 必须带完整主体（project/task），收到 ${JSON.stringify({ projectId, taskId })}`);
  if (!Number.isInteger(revision) || revision < 1) throw new StoreFailure(STORE.PRECONDITION, `${command} 的 revision 必须是 ≥1 的整数，收到 ${JSON.stringify(revision)}`);
  if (!actor?.kind || !actor?.id) throw new StoreFailure(STORE.PRECONDITION, `${command} 的主体必须来自宿主会话（kind＋id）：不接受载荷自述的署名`);
  const requestSha256 = sha256(String(requestText));
  return withWriteTransaction(store, () => {
    const existing = store.db.prepare('SELECT command_id, project_id, task_id, revision, actor_kind, actor_id, request_sha256, effect_state, event_seq, result_json FROM task_commands WHERE idempotency_key = ?').get(idempotencyKey);
    if (existing) {
      if (existing.project_id !== projectId || existing.task_id !== taskId || existing.revision !== revision || existing.actor_kind !== actor.kind || existing.actor_id !== actor.id) {
        throw new StoreFailure(STORE.IDEMPOTENCY_CONFLICT, `幂等键 ${idempotencyKey} 已登记在 ${existing.project_id}/${existing.task_id}@${existing.revision}（主体 ${existing.actor_kind}:${existing.actor_id}），本次却是 ${projectId}/${taskId}@${revision}（主体 ${actor.kind}:${actor.id}）：同键不同主体不算重放`, { commandId: existing.command_id });
      }
      if (existing.request_sha256 !== requestSha256) {
        throw new StoreFailure(STORE.IDEMPOTENCY_CONFLICT, `幂等键 ${idempotencyKey} 已登记另一份正文（已有 ${existing.request_sha256}，本次 ${requestSha256}）：不重做副作用`, { commandId: existing.command_id });
      }
      return { replayed: true, commandId: existing.command_id, effectState: existing.effect_state, eventSeq: existing.event_seq, [semantics.outcomeKey]: existing.result_json ? JSON.parse(existing.result_json) : null };
    }
    // 新操作：源状态、修订与 attempt 全部读库里的当前事实，载荷里声明的状态一律不算。
    const task = store.db.prepare('SELECT current_revision, state, updated_at FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
    if (!task) {
      throw new StoreFailure(STORE.PRECONDITION, `${command} 目标 ${taskId}（项目 ${projectId}）不存在：没有可迁移的任务状态`);
    }
    if (task.state === 'RUNNING') {
      throw new StoreFailure(STORE.STATE_INVALID, `${command} 目标 ${taskId} 当前是 RUNNING：排队／续跑不能宣称接管进行中的执行，伪造进程状态的事不在命令层做`);
    }
    if (!semantics.fromStates.includes(task.state)) {
      throw new StoreFailure(STORE.STATE_INVALID, `${command} 目标 ${taskId} 当前是 ${task.state}:本命令只允许源状态 ${semantics.fromStates.join('／')}（start=DRAFT 排队；resume 源状态=从迁移表 READY 出边派生的 WAITING／BLOCKED／FAILED 续跑；RUNNING 归执行链、CANCELLED/COMPLETED 终态无出边，命令面一律拒）`);
    }
    // 未终态 attempt 在场＝执行侧还持有着陆点：命令层翻状态会和 claim/commit 的围栏打架，一律拒、零写入（cancel 同形）。
    const nonTerminalAttempts = store.db.prepare(`
      SELECT COUNT(*) AS cnt FROM stage_attempts WHERE task_id = ? AND project_id = ?
      AND state NOT IN ('SUCCEEDED', 'FAILED', 'CANCELLED', 'STALE')
    `).get(taskId, projectId).cnt;
    if (nonTerminalAttempts > 0) {
      throw new StoreFailure(STORE.STATE_INVALID, `${command} 目标 ${taskId}@${revision} 有未终态 attempt（${nonTerminalAttempts} 个 PREPARED/RUNNING）：执行侧仍持有该任务，命令层不代排队也不代恢复`);
    }
    if (task.current_revision !== revision) {
      throw new StoreFailure(STORE.REVISION_CONFLICT, `${command} 声明 expectedRevision=${revision}，实际 ${task.current_revision}`);
    }
    // 收据外键指向 revisions：目标修订必须已有登记行，spec_digest 取库里那一行，不由调用方声明（create/cancel 同规矩）。
    const targetRevision = store.db.prepare('SELECT spec_digest AS digest FROM revisions WHERE task_id = ? AND project_id = ? AND revision = ?').get(taskId, projectId, revision);
    if (!targetRevision) throw new StoreFailure(STORE.PRECONDITION, `${command} 目标 ${taskId}@${revision} 没有修订登记：revision 前置已对上却查不到 revisions 行，状态不一致`);
    // 命令许可集是台账授权子集，合法迁移本身以既有 TASK_TRANSITIONS 为唯一权威（表改了这里会真拒）。
    validateTransition(TASK_TRANSITIONS, task.state, 'READY', TASK_STATES, '任务状态');
    const transitioned = store.db.prepare('UPDATE tasks SET state = ?, updated_at = ? WHERE task_id = ? AND project_id = ? AND state = ? AND current_revision = ?')
      .run('READY', nowIso(), taskId, projectId, task.state, revision);
    if (transitioned.changes !== 1) {
      throw new StoreFailure(STORE.REVISION_CONFLICT, `${command} 条件状态更新没命中（期望 ${task.state}→READY @rev${revision}）：并发里当前状态或写权已经移动`);
    }
    const after = store.db.prepare('SELECT state, updated_at, current_revision FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
    // 序列见证：带命令语义，也带固定水位读认的四列投影字段；attempt_id 为 NULL——任务级事实不借别人的 attempt 顶名。
    const lifecycleEventSeq = insertEvent(store, { attemptId: null, projectId, taskId, revision, kind: semantics.eventKind, payload: {
      command, taskStateBefore: task.state, taskStateAfter: after.state, updatedAtAfter: after.updated_at, revisionCurrentAfter: after.current_revision,
      fromState: task.state, toState: 'READY', currentRevision: revision,
    } });
    const commandId = `tcmd-${crypto.randomBytes(8).toString('hex')}`;
    const lifecycleOutcome = { task: { projectId, taskId, revision, state: after.state }, fromState: task.state, toState: 'READY' };
    const settled = store.db.prepare(`INSERT INTO task_commands (command_id, idempotency_key, project_id, task_id, revision, spec_digest, request_sha256, expected_revision, actor_kind, actor_id, grant_id, effect_state, event_seq, result_json, recorded_at, settled_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPLIED', ?, ?, ?, ?)`).run(commandId, idempotencyKey, projectId, taskId, revision, targetRevision.digest, requestSha256, String(revision), actor.kind, actor.id, grantId, lifecycleEventSeq, JSON.stringify(lifecycleOutcome), nowIso(), nowIso());
    if (settled.changes !== 1) throw new StoreFailure(STORE.REVISION_CONFLICT, `${command} 收据 ${commandId} 没落下去：同事务里这张行没写成功`);
    return { replayed: false, commandId, effectState: 'APPLIED', eventSeq: lifecycleEventSeq, [semantics.outcomeKey]: lifecycleOutcome };
  }, { label: 'recordLifecycleTaskCommand' });
}

// 落定收据。redo:true 只用于"对账确认外部没留下效果、允许按原命令身份重做"的那一次：
export function settleCommand(store, { commandId, attemptId = null, epoch = null, result, effectState, expectedFromEffectState = null, redo = false }) {
  if (!['APPLIED', 'UNCONFIRMED', 'PENDING'].includes(effectState)) {
    throw new StoreFailure(STORE.PRECONDITION, `收据状态 ${effectState} 不在登记集合（PENDING／APPLIED／UNCONFIRMED）里`, { allowed: ['PENDING', 'APPLIED', 'UNCONFIRMED'] });
  }
  return withWriteTransaction(store, () => {
    const row = store.db.prepare('SELECT command_id, attempt_id, effect_state FROM commands WHERE command_id = ?').get(commandId);
    if (!row) throw new StoreFailure(STORE.PRECONDITION, `命令 ${commandId} 不在库里：落定收据不能凭空写`);
    if (attemptId !== null && row.attempt_id !== attemptId) throw new StoreFailure(STORE.PRECONDITION, `命令 ${commandId} 属于 ${row.attempt_id}，来落定的却是 ${attemptId}：不能替别的 attempt 落定`, { observed: row.attempt_id });
    if (expectedFromEffectState !== null && row.effect_state !== expectedFromEffectState) {
      throw new StoreFailure(STORE.REVISION_CONFLICT, `收据 ${commandId} 当前是 ${row.effect_state}，本次声明的前置是 ${expectedFromEffectState}：已经有别人落定过`, { observed: row.effect_state });
    }
    if (epoch !== null) {
      const attempt = store.db.prepare('SELECT epoch FROM stage_attempts WHERE attempt_id = ?').get(row.attempt_id);
      if (!attempt || attempt.epoch !== epoch) throw new StoreFailure(STORE.REVISION_CONFLICT, `落定收据需要当代次（库里 ${attempt?.epoch}，声明 ${epoch}）：旧代次的结论不能改写命令`, { observed: attempt?.epoch ?? null });
    }
    const touched = store.db.prepare(`UPDATE commands SET effect_state = ?, result_json = ?, redo_count = redo_count + ?
      WHERE command_id = ? AND attempt_id = ? AND effect_state = ?`)
      .run(effectState, JSON.stringify(result ?? null), redo ? 1 : 0, commandId, row.attempt_id, row.effect_state);
      if (touched.changes !== 1) throw new StoreFailure(STORE.REVISION_CONFLICT, `收据 ${commandId} 的条件落定没命中：并发里它的状态已经变了`);
    return { commandId, effectState, attemptId: row.attempt_id, fromEffectState: row.effect_state };
  }, { label: 'settleCommand' });
}

// 持久效果预算：同一 attempt/capability 已经重做过几次，库里说几号就是几号。
export function effectBudget(store, { attemptId, capability }) {
  const row = store.db.prepare('SELECT COALESCE(MAX(redo_count), 0) AS redos, COUNT(*) AS receipts FROM commands WHERE attempt_id = ? AND capability = ?').get(attemptId, capability);
  return { attemptId, capability, redos: Number(row.redos), receipts: Number(row.receipts) };
}

export function readCommand(store, { commandId = null, idempotencyKey = null }) {
  if (!commandId && !idempotencyKey) throw new StoreFailure(STORE.PRECONDITION, '读收据要带 commandId 或 idempotencyKey');
  const row = commandId
    ? store.db.prepare('SELECT * FROM commands WHERE command_id = ?').get(commandId)
    : store.db.prepare('SELECT * FROM commands WHERE idempotency_key = ?').get(idempotencyKey);
  if (!row) return null;
  return { ...row, result: row.result_json ? JSON.parse(row.result_json) : null };
}

// ── 快照读（4.7）──────────────────────────────────────────────────────────
// 在一个读事务里先取水位再取行，并强制 seq<=snapshotSeq；翻页必须把同一水位带回来，
// 否则并发提交会把另一修订的事实混进"同一页"。空串过滤器不当"无过滤"用，直接拒。
// 读投影交出去的那份文档要过 runtime-state.v1 的结构契约（packages/core/schemas/runtime-state.v1.schema.json）。
// 这与 SQL 迁移是两份契约、各判各的：表结构／列约束／user_version 的历史仍由 MIGRATIONS 与 verifyMigrationHistory 判，
// 状态机迁移、水位不倒退、未来水位、分页区间等语义细则也仍留在下面的 PRECONDITION 里——本函数不重写它们，
// 只补它们看不见的那一格：文档缺键、类型不合、多带一个没人读的键。
export const RUNTIME_STATE_SCHEMA = 'yondesign.runtime-state/v1';

export function assertRuntimeStateDocument(document, label = 'runtime-state') {
  try {
    assertValid(loadSchema('runtime-state.v1'), document, label);
  } catch (error) {
    throw new StoreFailure(STORE.SCHEMA_DRIFT, `运行态文档不满足契约 ${RUNTIME_STATE_SCHEMA}：${String(error.message).split('\n')[0]}`, { contract: RUNTIME_STATE_SCHEMA, label });
  }
  return document;
}
export function readSnapshot(store, { projectId = null, taskId = null, revision = null, routeTaskId = null, attemptId = null, sinceSeq = 0, snapshotSeq = null, pageSize = 50 } = {}) {
  if (!(Number.isInteger(pageSize) && pageSize >= 1 && pageSize <= 500)) throw new StoreFailure(STORE.PRECONDITION, `分页大小必须在 1～500 之间，收到 ${pageSize}`);
  for (const [name, value] of [['projectId', projectId], ['taskId', taskId], ['routeTaskId', routeTaskId], ['attemptId', attemptId]]) {
    if (value !== null && value !== undefined && (typeof value !== 'string' || !value.trim())) throw new StoreFailure(STORE.PRECONDITION, `${name} 给了 ${JSON.stringify(value)}：空值不是"无过滤"，会被当成条件缺失而漏过滤`);
  }
  if (revision !== null && !Number.isInteger(revision)) throw new StoreFailure(STORE.PRECONDITION, `revision 必须是整数或 null，收到 ${JSON.stringify(revision)}`);
  if (!Number.isInteger(sinceSeq) || sinceSeq < 0) throw new StoreFailure(STORE.PRECONDITION, `sinceSeq 必须是非负整数，收到 ${JSON.stringify(sinceSeq)}`);
  if (snapshotSeq !== null && (!Number.isInteger(snapshotSeq) || snapshotSeq < sinceSeq)) throw new StoreFailure(STORE.PRECONDITION, `snapshotSeq(${JSON.stringify(snapshotSeq)}) 必须是不小于 sinceSeq(${sinceSeq}) 的整数：快照水位不能倒退`);
  if (!tableSet(store.db).has('events')) return assertRuntimeStateDocument({ schemaVersion: RUNTIME_STATE_SCHEMA, snapshotSeq: 0, headAtRead: 0, pageSize, rows: [], distinctRevisions: [], distinctTasks: [], nextCursor: null, empty: true }, 'runtime-state（库里还没有 events 表）');
  return withReadSnapshot(store, head => {
    const bound = snapshotSeq === null ? head : snapshotSeq;
    // "固定水位"只能是已经发生过的水位：给了未来值就等于允许后来的新行混进同一页。
    if (bound > head) throw new StoreFailure(STORE.PRECONDITION, `snapshotSeq ${bound} 高于本读事务看到的水位 ${head}：未来水位不能当固定边界`);
    const filters = ['seq > ?', 'seq <= ?'];
    const args = [sinceSeq, bound];
    if (projectId) { filters.push('project_id = ?'); args.push(projectId); }
    if (taskId) { filters.push('task_id = ?'); args.push(taskId); }
    if (revision !== null) { filters.push('revision = ?'); args.push(revision); }
    if (routeTaskId) { filters.push("json_extract(payload_json, '$.routeTaskId') = ?"); args.push(routeTaskId); }
    if (attemptId) { filters.push('attempt_id = ?'); args.push(attemptId); }
    const rows = store.db.prepare(`SELECT seq, event_id, attempt_id, task_id, project_id, revision, kind, payload_json, created_at FROM events WHERE ${filters.join(' AND ')} ORDER BY seq ASC LIMIT ?`).all(...args, pageSize);
    return assertRuntimeStateDocument({
      schemaVersion: RUNTIME_STATE_SCHEMA,
      snapshotSeq: bound,
      headAtRead: head,
      pageSize,
      rows: rows.map(row => ({ ...row, payload: JSON.parse(row.payload_json) })),
      distinctRevisions: [...new Set(rows.map(row => row.revision))],
      distinctTasks: [...new Set(rows.map(row => row.task_id))],
      nextCursor: rows.length === pageSize ? Number(rows[rows.length - 1].seq) : null,
      empty: rows.length === 0,
    }, `runtime-state（snapshotSeq=${bound} headAtRead=${head} rows=${rows.length}）`);
  });
}

// BEGIN DEFERRED 之后本连接的读快照固定；WAL 下别的连接在这期间提交的新事实，这个事务里看不见。
function withReadSnapshot(store, work) {
  if (store.txDepth > 0) return work(Number(store.db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM events').get().s));
  store.db.exec('BEGIN DEFERRED');
  store.txDepth = 1;
  try {
    const head = Number(store.db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM events').get().s);
    const result = work(head);
    store.db.exec('COMMIT');
    store.txDepth = 0;
    return result;
  } catch (error) {
    store.txDepth = 0;
    try { store.db.exec('COMMIT'); } catch { /* 事务已经不活动 */ }
    throw error;
  }
}

const COUNTABLE = new Set(['projects', 'tasks', 'revisions', 'stage_attempts', 'commands', 'events', 'outbox', 'projection_cursors', 'artifact_refs', 'artifact_orphans', 'issues', 'review_records', 'acceptance_records', 'preview_instances', 'preview_promotions', 'grants', 'schema_migrations']);

export function countRows(store, table) {
  if (!COUNTABLE.has(table)) throw new StoreFailure(STORE.PRECONDITION, `不允许统计表 ${table}：可枚举清单写在代码里，不靠拼 SQL`);
  if (!tableSet(store.db).has(table)) return null;
  return Number(store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);
}

export const openAnother = store => openStore({ file: store.file, busyTimeoutMs: store.settings.busyTimeout, protectedRoots: [] });

// 4.6 用一致备份接口：同一个驱动入口交出去，不在别处再开一套 SQLite 用法。
export const sqliteBackup = (db, destination) => sqliteModule.backup(db, destination);
export const sqliteDriverName = 'node:sqlite';

export { sha256 as runStoreDigest, tableSet, withWriteTransaction, assertWritable, nowIso, sleepSync, readPragma };
