// 4.5：产物意图（PREPARED→COMMITTED）与不可变摘要关联，以及对账。
// 规则是"单纯文件存在不算成功"：COMMITTED 必须同时有库内登记与逐字节相符的盘上文件；
// 半写、回执已落盘但库未提交、孤立输出、磁盘满都要各自被对账认出，且清理不动别人的文件。
//
// ROOT G4 早审 G07／G08 纠偏：
// · 先写本次私有的候选（'wx' 独占创建），写满并 fsync、按盘上读回字节算摘要，摘要一致才发布；
//   重复登记同一路径时在动任何字节之前就拒绝，已提交的字节不会被后一次 prepare 覆盖。
// · 根、路径、摘要、代次与回执事件序号都持久绑在 attempt 上；对账只动本作用域内的行。
// · 读文件与算摘要全部在写事务之外，事务里只有 SQL。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { StoreFailure, STORE, attemptRow, withWriteTransaction } from './store.mjs';

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const nowIso = () => new Date().toISOString();

export const ARTIFACT = Object.freeze({
  STATE: 'ARTIFACT_STATE',
  DIGEST_DRIFT: 'ARTIFACT_DIGEST_DRIFT',
  UNCOMMITTED_RECEIPT: 'ARTIFACT_UNCOMMITTED_RECEIPT',
  ORPHAN_OUTPUT: 'ARTIFACT_ORPHAN_OUTPUT',
  STORAGE_FULL: 'ARTIFACT_STORAGE_FULL',
  UNKNOWN_ATTEMPT: 'ARTIFACT_UNKNOWN_ATTEMPT',
  PATH_TAKEN: 'ARTIFACT_PATH_TAKEN',
  ROOT_UNBOUND: 'ARTIFACT_ROOT_UNBOUND',
  ROOT_ESCAPE: 'ARTIFACT_ROOT_ESCAPE',
  WRITE_INCOMPLETE: 'ARTIFACT_WRITE_INCOMPLETE',
  RECEIPT_EVENT_MISMATCH: 'ARTIFACT_RECEIPT_EVENT_MISMATCH',
});

export class ArtifactFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'ArtifactFailure';
    this.code = code;
    this.details = details;
  }
}

const COLUMNS = 'artifact_id, attempt_id, root_path, logical_path, intent, digest, bytes, candidate_path, receipt_path, receipt_sha256, epoch, receipt_event_seq, committed_seq, created_at, updated_at';
const readArtifact = (db, artifactId) => db.prepare(`SELECT ${COLUMNS} FROM artifact_refs WHERE artifact_id = ?`).get(artifactId) ?? null;

function digestOfFile(file) {
  if (!fs.existsSync(file)) return null;
  const bytes = fs.readFileSync(file);
  return { sha256: sha256(bytes), bytes: bytes.length };
}

// 产物根必须登记在 attempt 上，而且这个根只能属于这一个 attempt：
// 共享根加固定文件名会让两次执行写同一个逻辑路径（ROOT G5-E09 点名的形状）。
// 落盘目标要按 realpath 核归属：中间目录是符号链接时，词法前缀相同但真正写到了登记根外面。
function assertInsideRealRoot(root, target, label) {
  const realRoot = fs.realpathSync(root);
  let ancestor = path.dirname(path.resolve(target));
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const realAncestor = fs.realpathSync(ancestor);
  if (realAncestor !== realRoot && !realAncestor.startsWith(realRoot + path.sep)) {
    throw new ArtifactFailure(ARTIFACT.ROOT_ESCAPE, `${label} 经符号链接落到登记根之外：${target} → ${realAncestor}，登记根 ${realRoot}`, { root: realRoot, target });
  }
  return realAncestor;
}

function bindRoot(store, attemptId, root) {
  const attempt = attemptRow(store, attemptId);
  if (!attempt) throw new ArtifactFailure(ARTIFACT.UNKNOWN_ATTEMPT, `attempt ${attemptId} 不在库里：产物必须挂在真实 attempt 上`);
  const requested = fs.realpathSync(path.resolve(root));
  if (!attempt.output_root) {
    throw new ArtifactFailure(ARTIFACT.ROOT_UNBOUND, `attempt ${attemptId} 没有登记输出根：产物根不能由调用方临时给一个字符串`);
  }
  const registered = fs.realpathSync(attempt.output_root);
  if (requested !== registered) {
    throw new ArtifactFailure(ARTIFACT.ROOT_UNBOUND, `attempt ${attemptId} 登记的输出根是 ${registered}，本次给的是 ${requested}：不接受别的根`, { registered, requested });
  }
  return { attempt, rootPath: registered };
}

// 完整写入：循环写满、fsync、按盘上读回字节算摘要；没写满就单码点名，不叫"成功"。
function writeCandidate(candidate, content, { faultAfterBytes = null } = {}) {
  const buffer = Buffer.from(content);
  fs.mkdirSync(path.dirname(candidate), { recursive: true });
  const handle = fs.openSync(candidate, 'wx');
  let writtenBytes = 0;
  try {
    const limit = faultAfterBytes === null ? buffer.length : Math.min(faultAfterBytes, buffer.length);
    while (writtenBytes < limit) {
      const step = fs.writeSync(handle, buffer, writtenBytes, limit - writtenBytes);
      if (step <= 0) break;
      writtenBytes += step;
    }
    if (faultAfterBytes !== null && faultAfterBytes < buffer.length) {
      const error = new Error('No space left on device (fixture-injected)');
      error.code = 'ENOSPC';
      error.partialBytes = writtenBytes;
      throw error;
    }
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  if (writtenBytes !== buffer.length) {
    const error = new Error(`候选文件只写了 ${writtenBytes}／${buffer.length} 字节`);
    error.code = ARTIFACT.WRITE_INCOMPLETE;
    error.partialBytes = writtenBytes;
    throw error;
  }
  return digestOfFile(candidate);
}

// PREPARED：私有候选 → 独占创建 → 写满＋fsync → 读回算摘要 → 库内登记（绑定根/路径/摘要/代次/候选路径）。
// 重复同一路径时在任何写入之前就拒，已提交或被登记的字节不被后一次覆盖。
export function prepareArtifact(store, { attemptId, root, logicalPath, content, receiptName = null, faultAfterBytes = null, epoch = null }) {
  const { attempt, rootPath } = bindRoot(store, attemptId, root);
  const absolute = path.resolve(rootPath, logicalPath);
  const relative = path.relative(rootPath, absolute);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new ArtifactFailure(ARTIFACT.ROOT_ESCAPE, `产物路径越出本 attempt 输出根：${logicalPath}`, { rootPath, absolute });
  }
  if (fs.existsSync(absolute)) throw new ArtifactFailure(ARTIFACT.PATH_TAKEN, `目标路径上已经有字节：${absolute}。发布协议要求先私有候选、核验后才进最终路径，重复 prepare 不许覆盖已有内容`, { absolute, existing: digestOfFile(absolute) });
  const existingRow = store.db.prepare('SELECT artifact_id, intent, digest FROM artifact_refs WHERE root_path = ? AND attempt_id = ? AND logical_path = ?').get(rootPath, attemptId, logicalPath);
  if (existingRow) throw new ArtifactFailure(ARTIFACT.PATH_TAKEN, `同一 attempt/根/路径已有登记（${existingRow.artifact_id}，意图 ${existingRow.intent}）：不重复准备`, { existing: existingRow });
  const artifactId = `art-${crypto.randomBytes(8).toString('hex')}`;
  assertInsideRealRoot(rootPath, absolute, '产物目标');
  const candidate = path.join(rootPath, '.candidates', `${artifactId}.bin`);
  assertInsideRealRoot(rootPath, candidate, '私有候选');
  if (fs.existsSync(candidate)) throw new ArtifactFailure(ARTIFACT.STATE, `私有候选路径已存在：${candidate}`);
  let written = null;
  try {
    written = writeCandidate(candidate, content, { faultAfterBytes });
  } catch (error) {
    if (error?.code === 'ENOSPC' || error?.code === ARTIFACT.WRITE_INCOMPLETE) {
      const onDisk = digestOfFile(candidate);
      // 磁盘满／半写也要留下可核对的登记行：没有摘要的 PREPARED 就是对账要认的那一形。
      withWriteTransaction(store, () => {
        store.db.prepare(`INSERT INTO artifact_refs (artifact_id, attempt_id, root_path, logical_path, intent, digest, bytes, candidate_path, epoch, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'PREPARED', NULL, ?, ?, ?, ?, ?)`)
          .run(artifactId, attemptId, rootPath, logicalPath, onDisk?.bytes ?? 0, candidate, epoch ?? attempt.epoch, nowIso(), nowIso());
      }, { label: 'prepareArtifact(partial)' });
      throw new ArtifactFailure(ARTIFACT.STORAGE_FULL, `候选写入被截断（${String(error.code)}）：${logicalPath} 只落了 ${onDisk?.bytes ?? 0} 字节，登记为 PREPARED 但未发布`, { artifactId, candidate, partial: onDisk });
    }
    throw error;
  }
  // receiptName 只许当后缀用：带路径分隔符就能把"回执"写到别的位置，覆盖别人的字节。
  if (receiptName !== null && !/^[A-Za-z0-9._-]+$/.test(String(receiptName))) {
    throw new ArtifactFailure(ARTIFACT.STATE, `receiptName 只能是单段安全字符（收到 ${JSON.stringify(receiptName)}）`);
  }
  const receiptPath = receiptName ? path.resolve(rootPath, `${logicalPath}.${receiptName}.receipt.json`) : null;
  let receiptSha256 = null;
  if (receiptPath) {
    assertInsideRealRoot(rootPath, receiptPath, '回执');
    // 回执落在逻辑路径的同一目录里：那个目录要到 publish 才建，回执却要先写，
    // 所以这里按登记根内的形状把它补出来（越界的 dirname 已经被上一行挡住了）。
    fs.mkdirSync(path.dirname(receiptPath), { recursive: true });
    if (path.resolve(receiptPath) === absolute) throw new ArtifactFailure(ARTIFACT.STATE, '回执路径与产物路径相同：那会让"保护已登记字节"失去对象');
    const receipt = { recorder: 'yondesign.artifact-intent/v2', artifactId, attemptId, rootPath, logicalPath, digest: written.sha256, bytes: written.bytes, intent: 'PREPARED', candidate, writtenAt: nowIso() };
    // 回执也独占创建：同名既有字节要么就是我们刚写的（读回一致），要么拒，不覆盖。
    let handle = null;
    try { handle = fs.openSync(receiptPath, 'wx'); } catch (error) { if (error?.code !== 'EEXIST') throw error; }
    if (handle !== null) {
      try { fs.writeFileSync(handle, `${JSON.stringify(receipt, null, 2)}\n`); fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
    } else {
      let parsed = null;
      try { parsed = JSON.parse(fs.readFileSync(receiptPath, 'utf8')); } catch { /* 不是本形状的字节，按冲突处理 */ }
      if (parsed?.artifactId !== artifactId || parsed?.digest !== written.sha256) {
        throw new ArtifactFailure(ARTIFACT.PATH_TAKEN, `回执路径上已有别人的字节：${receiptPath}`, { receiptPath, existing: digestOfFile(receiptPath) });
      }
    }
    receiptSha256 = sha256(fs.readFileSync(receiptPath));
  }
  withWriteTransaction(store, () => {
    store.db.prepare(`INSERT INTO artifact_refs (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(artifactId, attemptId, rootPath, logicalPath, 'PREPARED', written.sha256, written.bytes, candidate, receiptPath, receiptSha256, epoch ?? attempt.epoch, null, null, nowIso(), nowIso());
  }, { label: 'prepareArtifact' });
  return { artifactId, intent: 'PREPARED', logicalPath, rootPath, file: absolute, candidate, digest: written.sha256, bytes: written.bytes, receiptPath, receiptSha256 };
}

// 发布：候选核验过之后原子改名进最终路径；改名后再读回一次，字节不符就不是同一份东西。
export function publishArtifact(store, { artifactId }) {
  const row = readArtifact(store.db, artifactId);
  if (!row) throw new ArtifactFailure(ARTIFACT.UNKNOWN_ATTEMPT, `产物 ${artifactId} 不在库里`);
  if (!row.candidate_path || !fs.existsSync(row.candidate_path)) throw new ArtifactFailure(ARTIFACT.ORPHAN_OUTPUT, `产物 ${artifactId} 的私有候选不在盘上：没有候选就没有可发布的东西`, { candidate: row.candidate_path });
  const candidateDigest = digestOfFile(row.candidate_path);
  if (candidateDigest.sha256 !== row.digest || candidateDigest.bytes !== row.bytes) {
    throw new ArtifactFailure(ARTIFACT.DIGEST_DRIFT, `候选字节与登记摘要不符（登记 ${row.digest}／${row.bytes} B，实得 ${candidateDigest.sha256}／${candidateDigest.bytes} B）：不发布`, { artifactId });
  }
  const absolute = path.resolve(row.root_path, row.logical_path);
  assertInsideRealRoot(row.root_path, absolute, '发布目标');
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  // "先看一眼再 rename"挡不住并发：中间别人创建的文件会被 rename 覆盖。
  // 用硬链接抢位——同名已存在时内核给 EEXIST，谁的字节都不会被动。
  try { fs.linkSync(row.candidate_path, absolute); }
  catch (error) {
    if (error?.code === 'EEXIST') throw new ArtifactFailure(ARTIFACT.PATH_TAKEN, `最终路径已被占用（link 抢位失败），发布让位而不覆盖：${absolute}`, { absolute, existing: digestOfFile(absolute) });
    throw error;
  }
  fs.rmSync(row.candidate_path, { force: true });
  const published = digestOfFile(absolute);
  if (!published || published.sha256 !== row.digest) throw new ArtifactFailure(ARTIFACT.DIGEST_DRIFT, `改名后读回的字节与登记摘要不符：${absolute}`, { artifactId, published });
  return { artifactId, file: absolute, digest: published.sha256, bytes: published.bytes };
}

// COMMITTED：与状态事件同事务边界；先做所有盘上核验（事务外），提交时核真实事件的归属与当代次。
export function commitArtifacts(store, { attemptId, artifactIds, seq, epoch = null, projectId = null, taskId = null, revision = null, injectFailureAt = null }) {
  const prepared = [];
  for (const artifactId of artifactIds) {
    const row = readArtifact(store.db, artifactId);
    if (!row) throw new ArtifactFailure(ARTIFACT.UNKNOWN_ATTEMPT, `要提交的产物 ${artifactId} 不在库里`);
    if (row.attempt_id !== attemptId) throw new ArtifactFailure(ARTIFACT.STATE, `产物 ${artifactId} 属于 attempt ${row.attempt_id}，不能由 ${attemptId} 提交`);
    if (row.intent !== 'PREPARED') throw new ArtifactFailure(ARTIFACT.STATE, `产物 ${artifactId} 的意图是 ${row.intent}，只有 PREPARED 能被提交`);
    if (row.digest === null || row.bytes === null) throw new ArtifactFailure(ARTIFACT.STORAGE_FULL, `产物 ${artifactId} 没有可信摘要（写入被截断）：不能提交`);
    const onDisk = digestOfFile(path.resolve(row.root_path, row.logical_path));
    if (!onDisk) throw new ArtifactFailure(ARTIFACT.ORPHAN_OUTPUT, `PREPARED 登记的 ${row.logical_path} 在盘上不存在：文件缺失时更谈不上提交`, { artifactId, rootPath: row.root_path });
    if (onDisk.sha256 !== row.digest || onDisk.bytes !== row.bytes) {
      throw new ArtifactFailure(ARTIFACT.DIGEST_DRIFT, `${row.logical_path} 盘上字节与登记摘要不符（登记 ${row.digest}／${row.bytes} B，实得 ${onDisk.sha256}／${onDisk.bytes} B）：半写或事后被改的文件不能进提交集`, { artifactId, onDisk, registered: row });
    }
    prepared.push({ row, onDisk });
  }
  // 回执事件必须真属于同一 attempt／项目／任务／修订：随便给一个存在的 seq 不算绑定。
  const event = store.db.prepare('SELECT seq, attempt_id, task_id, project_id, revision, kind FROM events WHERE seq = ?').get(seq);
  if (!event) throw new ArtifactFailure(ARTIFACT.RECEIPT_EVENT_MISMATCH, `回执事件序号 ${seq} 在库里不存在：COMMITTED 必须绑定真实事件`);
  if (event.attempt_id !== attemptId) throw new ArtifactFailure(ARTIFACT.RECEIPT_EVENT_MISMATCH, `回执事件 ${seq} 属于 attempt ${event.attempt_id}，不是 ${attemptId}：产物不能挂到别人的事件上`);
  if (projectId !== null && (event.project_id !== projectId || event.task_id !== taskId || event.revision !== revision)) {
    throw new ArtifactFailure(ARTIFACT.RECEIPT_EVENT_MISMATCH, `回执事件 ${seq} 的主体是 ${event.project_id}/${event.task_id}@${event.revision}，与声明的 ${projectId}/${taskId}@${revision} 不一致`);
  }
  const attempt = attemptRow(store, attemptId);
  if (epoch !== null && attempt.epoch !== epoch) throw new ArtifactFailure(STORE.REVISION_CONFLICT, `提交产物需要当代次（库里 ${attempt.epoch}，声明 ${epoch}）`);
  // 代次核验不能只核"调用方自愿声明的那一份"：省略 epoch 时，上一代 worker 准备的产物会被直接提交成
  // COMMITTED（盘上字节确实相符，围栏却从未生效）。每一行的登记代次都必须等于 attempt 的当代次，
  // 且这一核必须在写事务之外——混批里只要有一条旧代次就整批拒，不做部分提交。
  for (const item of prepared) {
    if (item.row.epoch !== attempt.epoch) {
      throw new ArtifactFailure(STORE.REVISION_CONFLICT,
        `产物 ${item.row.artifact_id}（${item.row.logical_path}）的登记代次是 ${item.row.epoch}，attempt ${attemptId} 当代次已是 ${attempt.epoch}：旧代次 worker 准备的产物不能提交`,
        { artifactId: item.row.artifact_id, registeredEpoch: item.row.epoch, currentEpoch: attempt.epoch });
    }
  }
  return withWriteTransaction(store, () => {
    // 拿到写锁之后必须再核一次代次：锁之前的那一遍与真正落盘之间，另一座连接可以提交一次 claimAttempt
    // （实测：旧代次 worker 准备的产物会被写成 COMMITTED，且 committed_seq 指向的还是推进前那条事件）。
    // 事务内的这一遍读的是本写事务自己的快照，而 WAL 下没有别的写者能在本事务提交前插进来，所以它才是"提交时的核对"。
    const lockedAttempt = attemptRow(store, attemptId);
    if (epoch !== null && lockedAttempt.epoch !== epoch) throw new ArtifactFailure(STORE.REVISION_CONFLICT, `提交产物需要当代次（库里 ${lockedAttempt.epoch}，声明 ${epoch}）`);
    for (const item of prepared) {
      if (item.row.epoch !== lockedAttempt.epoch) {
        throw new ArtifactFailure(STORE.REVISION_CONFLICT,
          `产物 ${item.row.artifact_id}（${item.row.logical_path}）的登记代次是 ${item.row.epoch}，attempt ${attemptId} 当代次已是 ${lockedAttempt.epoch}：核验之后代次又被推进过，这一次提交让位`,
          { artifactId: item.row.artifact_id, registeredEpoch: item.row.epoch, currentEpoch: lockedAttempt.epoch, revalidatedUnderWriteLock: true });
      }
    }
    const committed = [];
    for (const item of prepared) {
      if (injectFailureAt === 'before-update') throw new ArtifactFailure(ARTIFACT.STATE, '夹具在核验后、意图更新前中断', { injected: true });
      const touched = store.db.prepare(`UPDATE artifact_refs SET intent = 'COMMITTED', committed_seq = ?, receipt_event_seq = ?, updated_at = ?
        WHERE artifact_id = ? AND attempt_id = ? AND root_path = ? AND intent = 'PREPARED' AND digest = ?`)
        .run(seq, seq, nowIso(), item.row.artifact_id, attemptId, item.row.root_path, item.row.digest);
      if (touched.changes !== 1) throw new ArtifactFailure(ARTIFACT.STATE, `产物 ${item.row.artifact_id} 的意图在这一瞬被别处改动或摘要已不符，提交让位`);
      committed.push({ artifactId: item.row.artifact_id, logicalPath: item.row.logical_path, rootPath: item.row.root_path, ...item.onDisk, committedSeq: seq });
    }
    return { committed, count: committed.length };
  }, { label: 'commitArtifacts' });
}

// 对账：作用域限定在"这个根（可选这个 attempt）"，只把自己范围内的坏形状分类，孤立输出按 (root,path) 登记。
export function reconcileArtifacts(store, { rootPath = null, attemptId = null, quarantine = false } = {}) {
  if (!rootPath) throw new ArtifactFailure(ARTIFACT.ROOT_UNBOUND, '对账必须指明产物根：全库扫一遍会把别的 attempt／别的根的文件当成自己的范围');
  const root = fs.realpathSync(path.resolve(rootPath));
  // G10：范围先过门禁，再谈扫描与隔离。旧实现把 rootPath 直接当"就是登记根"用：
  // 传父目录或别人的登记根时登记行取不到（examined=0），可盘扫描照跑，
  // 于是把合法产物点成孤立输出，quarantine 还会把这份错范围登记进 artifact_orphans。
  const scope = assertReconcileScope(store, { root, attemptId });
  const filters = ['root_path = ?'];
  const args = [root];
  if (attemptId) { filters.push('attempt_id = ?'); args.push(attemptId); }
  const rows = store.db.prepare(`SELECT ${COLUMNS} FROM artifact_refs WHERE ${filters.join(' AND ')} ORDER BY created_at`).all(...args);
  const findings = { halfWritten: [], uncommittedReceipt: [], orphans: [], storageFull: [], committedOk: [], drifted: [], outsideScope: [], outOfEpoch: [], stalePrepared: [], rolledBack: [] };
  const known = new Set(rows.map(row => path.resolve(row.root_path, row.logical_path)));
  // 代次是"行 vs 它自己的 attempt"的关系，不是全局一个数：对账按根取行，一个根里可能挂着别的 attempt 的行，
  // 所以逐行取它归属 attempt 的当代次（按 attemptId 缓存一次，不在循环里反复查库）。
  const epochByAttempt = new Map();
  const currentEpochOf = id => {
    if (!epochByAttempt.has(id)) { const attempt = attemptRow(store, id); epochByAttempt.set(id, attempt ? attempt.epoch : null); }
    return epochByAttempt.get(id);
  };
  for (const row of rows) {
    const absolute = path.resolve(row.root_path, row.logical_path);
    const onDisk = digestOfFile(absolute);
    const receiptExists = row.receipt_path ? fs.existsSync(row.receipt_path) : false;
    const receiptMatches = row.receipt_path && receiptExists ? sha256(fs.readFileSync(row.receipt_path)) === row.receipt_sha256 : null;
    if (row.intent === 'ROLLED_BACK') {
      // G12：被隔离过的登记以前会从读数里彻底消失（字节匹配的那一形哪个桶都不进），
      // 于是"已经处置过"与"什么都没发生"分不开。这里只补一份只诊断：
      // 登记身份、盘上是否还在、观察到的状态；不改既有分桶（这一行也照旧按形状进半写/截断），
      // 不算成功、不进 quarantine 写集、也不授权重提交或清理。
      findings.rolledBack.push({
        artifactId: row.artifact_id, attemptId: row.attempt_id, logicalPath: row.logical_path, rootPath: row.root_path,
        registered: { digest: row.digest, bytes: row.bytes },
        disk: onDisk ? { present: true, sha256: onDisk.sha256, bytes: onDisk.bytes, matchesRegistration: onDisk.sha256 === row.digest && onDisk.bytes === row.bytes } : { present: false },
        candidatePresent: row.candidate_path ? fs.existsSync(row.candidate_path) : false,
        receipt: row.receipt_path ? { path: row.receipt_path, present: receiptExists, matches: receiptMatches } : null,
        registeredEpoch: row.epoch, attemptEpoch: currentEpochOf(row.attempt_id),
        committedSeq: row.committed_seq, status: row.intent,
        reason: '隔离过的登记：只诊断不处置——既不算成功，也不授权清理或重提交（意图只能经既有 API 再变）',
      });
    }
    // 先认"登记了意图但没有摘要"这一形：磁盘满时盘上往往真留着半截候选，只看"文件在不在"会把它误判成半写。
    if (row.digest === null || row.bytes === null) {
      findings.storageFull.push({ artifactId: row.artifact_id, attemptId: row.attempt_id, logicalPath: row.logical_path, partialBytes: digestOfFile(row.candidate_path)?.bytes ?? 0, reason: 'PREPARED 但没有摘要：写入被存储上限截断' });
      continue;
    }
    if (!onDisk) {
      findings.halfWritten.push({ artifactId: row.artifact_id, attemptId: row.attempt_id, logicalPath: row.logical_path, reason: row.candidate_path && fs.existsSync(row.candidate_path) ? '候选仍在但最终路径没有字节：发布未发生' : '登记了摘要但盘上文件不在', registered: { digest: row.digest, bytes: row.bytes } });
      continue;
    }
    if (onDisk.sha256 !== row.digest || onDisk.bytes !== row.bytes) {
      findings.halfWritten.push({ artifactId: row.artifact_id, attemptId: row.attempt_id, logicalPath: row.logical_path, reason: '盘上字节与登记摘要不符（半写或事后被改）', registered: { digest: row.digest, bytes: row.bytes }, onDisk });
      findings.drifted.push(row.artifact_id);
      continue;
    }
    if (row.intent === 'COMMITTED' && row.receipt_path && receiptMatches !== true) {
      // 声称成功的那一条必须能回到它登记的回执字节：算了 receiptMatches 却不使用等于没核。
      findings.outsideScope.push({ artifactId: row.artifact_id, reason: `COMMITTED 的回执 ${row.receipt_path} 与登记摘要不符（receiptMatches=${String(receiptMatches)}）`, receiptPath: row.receipt_path });
      continue;
    }
    if (row.intent === 'PREPARED' && receiptExists && row.committed_seq === null) {
      findings.uncommittedReceipt.push({ artifactId: row.artifact_id, attemptId: row.attempt_id, logicalPath: row.logical_path, receiptPath: row.receipt_path, receiptMatches, reason: '回执已落盘但库未提交：不算成功' });
    }
    if (row.intent === 'COMMITTED') {
      if (row.committed_seq === null) { findings.halfWritten.push({ artifactId: row.artifact_id, logicalPath: row.logical_path, reason: 'COMMITTED 却没有回执事件序号' }); continue; }
      const event = store.db.prepare('SELECT seq, attempt_id, task_id, project_id, revision FROM events WHERE seq = ?').get(row.committed_seq);
      const attempt = attemptRow(store, row.attempt_id);
      if (!event || event.attempt_id !== row.attempt_id) { findings.outsideScope.push({ artifactId: row.artifact_id, reason: `回执事件 ${row.committed_seq} 不存在或不属于本 attempt`, event: event ?? null }); continue; }
      if (attempt.epoch !== row.epoch) { findings.outOfEpoch.push({ artifactId: row.artifact_id, reason: `登记代次 ${row.epoch} 与库里当代次 ${attempt.epoch} 不一致：旧代次的产物不能当本轮成功`, observedEpoch: attempt.epoch }); continue; }
      findings.committedOk.push({ artifactId: row.artifact_id, logicalPath: row.logical_path, bytes: onDisk.bytes, committedSeq: row.committed_seq, eventSubject: `${event.project_id}/${event.task_id}@${event.revision}` });
    }
    if (row.intent === 'PREPARED') {
      const attemptEpoch = currentEpochOf(row.attempt_id);
      if (attemptEpoch !== row.epoch) {
        // 被围栏那一代留下的未提交登记：字节确实相符、路径也确实登记，所以它不进半写／截断／孤立，
        // 也不进只针对 COMMITTED 的 outOfEpoch——修前它在对账读数里是完全静默的。
        // 只诊断，不处置：quarantine 不改它的意图（它不是"坏字节"），更不移动或删除任何代次的产物。
        findings.stalePrepared.push({
          artifactId: row.artifact_id, attemptId: row.attempt_id, logicalPath: row.logical_path,
          registeredEpoch: row.epoch, attemptEpoch,
          bytes: onDisk.bytes, digest: row.digest, receiptPath: row.receipt_path ?? null,
          reason: `PREPARED 的登记代次 ${String(row.epoch)} 与库里 attempt ${row.attempt_id} 当代次 ${String(attemptEpoch)} 不符：旧代次 worker 留下的未提交登记，不算成功，也不由对账移动或删除`,
        });
      }
    }
  }
  if (fs.existsSync(root)) {
    // 回执是不是"自己的回执"，只能看登记关系：本作用域各行登记的 receipt_path 才是合法回执。
    // 旧实现按 *.receipt.json 后缀整批跳过，于是任何一个没登记、却起了回执名字的文件都成了隐形的孤立输出。
    const registeredReceipts = new Set(rows.map(row => row.receipt_path).filter(Boolean).map(p => path.resolve(p)));
    for (const file of walkOutputs(root, registeredReceipts)) {
      if (known.has(file)) continue;
      const registered = registeredReceipts.has(file);
      findings.orphans.push({
        file, rootPath: root,
        // 登记回执不可能同时"有登记行"又"不在 known 里"（known 由各行本体路径组成），
        // 这里仍按登记关系判一次，是为了让形状变化时理由不说谎：宁可写"未登记"也不会把后缀当凭据。
        reason: registered
          ? '盘上有回执字节且该路径在登记行里，但对应产物本体不在本作用域：登记与磁盘不一致'
          : '盘上有输出但库里本作用域没有对应登记：孤立输出（含无登记行的 *.receipt.json 命名文件）',
      });
    }
  }
  if (quarantine) {
    withWriteTransaction(store, () => {
      for (const item of [...findings.halfWritten, ...findings.storageFull]) {
        store.db.prepare("UPDATE artifact_refs SET intent = 'ROLLED_BACK', updated_at = ? WHERE artifact_id = ? AND root_path = ?").run(nowIso(), item.artifactId, root);
      }
      for (const item of findings.orphans) {
        // 孤立输出按定义没有归属 attempt：登记进 artifact_orphans，不塞进带外键的 artifact_refs 表。
        store.db.prepare('INSERT OR IGNORE INTO artifact_orphans (root_path, logical_path, bytes, digest, first_seen_at, note) VALUES (?, ?, ?, ?, ?, ?)')
          .run(root, path.relative(root, item.file), fs.statSync(item.file).size, sha256(fs.readFileSync(item.file)), nowIso(), '盘上有输出但库里没有对应登记');
      }
    }, { label: 'reconcileArtifacts(quarantine)' });
  }
  findings.scope = { rootPath: root, attemptId: attemptId ?? null, examined: rows.length, rootScope: scope.rootScope, rootOwnerAttemptId: scope.ownerAttemptId };
  findings.successOnlyFromCommitted = findings.committedOk.length;
  // "文件在／回执在"但不算成功的所有形状合起来计数：半写、截断、孤立、错归属、旧代次（COMMITTED 与 PREPARED 两形）、
  // 隔离过的登记，以及回执已落盘但库没提交——那一形正是"磁盘上有东西，库里没说成功"。
  // 合计按"身份"数而不是各桶长度相加：一条行可以被两个桶同时点名（既旧代次又有未提交回执），
  // 但"这条行的存在不等于成功"只发生一次。各桶互不相交时两种口径同值（既有档位数字不变，D4 用反例钉住）。
  const notSuccessIdentities = new Set();
  for (const item of [...findings.halfWritten, ...findings.storageFull, ...findings.outsideScope,
    ...findings.outOfEpoch, ...findings.uncommittedReceipt, ...findings.stalePrepared, ...findings.rolledBack]) {
    notSuccessIdentities.add(`artifact:${item.artifactId}`);
  }
  for (const item of findings.orphans) notSuccessIdentities.add(`file:${item.file}`);
  findings.fileExistenceIsNotSuccess = notSuccessIdentities.size;
  return findings;
}

// 对账范围的门禁：这个 root 必须是库里真登记过的输出根，并且归属与声明的 attempt 对得上。
// 两个来源都要看，缺一不可：
// · stage_attempts.output_root ＝当代登记根，带写权语义（bindRoot 认的就是它）；
// · artifact_refs.root_path ＝该 attempt 历史登记过的根，只用来做代次/孤立诊断（刚认领、还没登记任何产物的空根
//   只能靠前一个来源认，所以不能只看 artifact_refs）。
// 历史根不因这次对账拿到写权：写侧仍只认 stage_attempts.output_root，本函数不碰它。
function assertReconcileScope(store, { root, attemptId }) {
  const currentRows = attemptId === null
    ? store.db.prepare('SELECT attempt_id, output_root FROM stage_attempts WHERE output_root IS NOT NULL').all()
    : store.db.prepare('SELECT attempt_id, output_root FROM stage_attempts WHERE attempt_id = ? AND output_root IS NOT NULL').all(attemptId);
  const historyRows = attemptId === null
    ? store.db.prepare('SELECT DISTINCT attempt_id, root_path FROM artifact_refs').all()
    : store.db.prepare('SELECT DISTINCT attempt_id, root_path FROM artifact_refs WHERE attempt_id = ?').all(attemptId);
  const current = new Map(currentRows.map(row => [path.resolve(row.output_root), row.attempt_id]));
  const historical = new Map(historyRows.map(row => [path.resolve(row.root_path), row.attempt_id]));
  if (current.has(root)) return { rootScope: 'current-attempt-root', ownerAttemptId: current.get(root) };
  if (historical.has(root)) return { rootScope: 'historical-attempt-root', ownerAttemptId: historical.get(root) };
  const registeredRoots = [...new Set([...current.keys(), ...historical.keys()])].sort();
  // 这根到底归谁：只有声明了 attempt 才需要区分（省略 attempt 时按根对账本来就跨归属）
  const ownerOfRequestedRoot = attemptId === null ? []
    : store.db.prepare('SELECT attempt_id AS a FROM stage_attempts WHERE output_root = ?').all(root)
      .concat(store.db.prepare('SELECT DISTINCT attempt_id AS a FROM artifact_refs WHERE root_path = ?').all(root))
      .map(row => row.a);
  throw new ArtifactFailure(ARTIFACT.ROOT_UNBOUND,
    `对账范围必须是本作用域真登记过的输出根：${root} 既不是当前登记根，也不是登记过的历史根`
    + `（${attemptId ? `attempt ${attemptId}` : '本库'}已登记的根是：${registeredRoots.join('／') || '还没有'}）`
    + (ownerOfRequestedRoot.length ? `；这根其实归 ${ownerOfRequestedRoot.join('／')} 管，不接受跨归属扫别人的范围` : '')
    + `：扫描与隔离登记都不做`,
    { root, attemptId: attemptId ?? null, registeredRoots, ownerOfRequestedRoot });
}

// registeredReceipts：本作用域各行登记的回执绝对路径集合。只有"确实是登记回执"的文件才不进气息清单，
// 后缀本身不再是免检理由。
function walkOutputs(root, registeredReceipts = new Set()) {
  const out = [];
  const walk = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        // 私有候选区由登记行自己负责（半写／磁盘满那一形在那里），不当"孤立输出"重复计一次。
        if (entry.name === '.candidates') continue;
        walk(full);
        continue;
      }
      if (/\.receipt\.json$/.test(entry.name) && registeredReceipts.has(path.resolve(full))) continue;
      out.push(full);
    }
  };
  walk(root);
  return out;
}

// 一次 attempt 一个私有输出根：登记在 attempt 上，路径由 attemptId 组成，不接受临时字符串。
export function attemptOutputRoot(store, { attemptId, artifactRoot, epoch = null }) {
  const attempt = attemptRow(store, attemptId);
  if (!attempt) throw new ArtifactFailure(ARTIFACT.UNKNOWN_ATTEMPT, `attempt ${attemptId} 不在库里`);
  // 认领已经把根绑到 <父作用域>/epochs/e<代次>，这里不再拼第二次 attemptId：
  // 多拼一层会让产物落在登记根之外。
  const root = path.resolve(artifactRoot);
  fs.mkdirSync(path.join(root, '.candidates'), { recursive: true });
  const real = fs.realpathSync(root);
  if (attempt.output_root && fs.realpathSync(attempt.output_root) !== real) {
    throw new ArtifactFailure(ARTIFACT.ROOT_ESCAPE, `attempt ${attemptId} 的输出根已经登记为 ${attempt.output_root}，不能换到 ${real}：换根等于换归属`, { registered: attempt.output_root, requested: real });
  }
  if (!attempt.output_root) {
    withWriteTransaction(store, () => {
      store.db.prepare('UPDATE stage_attempts SET output_root = ? WHERE attempt_id = ? AND output_root IS NULL').run(real, attemptId);
    }, { label: 'attemptOutputRoot' });
  }
  return { attemptId, outputRoot: real, epoch: epoch ?? attempt.epoch };
}
