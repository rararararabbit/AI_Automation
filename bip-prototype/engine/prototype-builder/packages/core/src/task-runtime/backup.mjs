// 4.6：RunStore 的一致备份／恢复／迁移失败回退。
// ROOT G4 早审 G09／G10 纠偏：
// · 捕获走 SQLite 的一致在线备份接口（node:sqlite 的模块级 backup），不是把活跃主库＋WAL＋shm 顺序拷一遍——
//   三次独立拷贝之间别人还能提交，拼不出一个一致时刻。
// · "已提交但尚未 checkpoint"这一形用可观察的差别来证：同一时刻物理主库文件的字节里没有那一条，
//   一致备份里必须有；两者不许互换，也不许用干净关闭／空 WAL 代替样本。
// · 恢复默认落到一个新建的、自己拥有的隔离目标；替换已存在目标必须证明全程独占、核过全库事实身份、
//   保留差异导出，并且不删活跃 WAL。
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StoreFailure, STORE, openStore, storeIdentity, assertDataRootOutsideDistribution, sqliteBackup, MIGRATIONS, walState as liveWalState } from './store.mjs';

export const BACKUP = Object.freeze({
  PRECONDITION: 'BACKUP_PRECONDITION',
  EMPTY_WAL: 'BACKUP_EMPTY_WAL',
  UNVERIFIED: 'BACKUP_UNVERIFIED',
  REPLACE_UNAVAILABLE: 'BACKUP_REPLACE_UNAVAILABLE',
  NEWER_TARGET: 'BACKUP_TARGET_HAS_NEWER_EVENTS',
  DRIFT: 'BACKUP_IDENTITY_DRIFT',
  LOCK_HELD: 'BACKUP_TARGET_LOCKED',
  NOT_EXCLUSIVE: 'BACKUP_NOT_EXCLUSIVE',
  INCONSISTENT: 'BACKUP_NOT_CONSISTENT_SNAPSHOT',
});

export class BackupFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'BackupFailure';
    this.code = code;
    this.details = details;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const nowIso = () => new Date().toISOString();
const fileRow = file => ({ name: path.basename(file), bytes: fs.statSync(file).size, sha256: sha256(fs.readFileSync(file)) });
const filesOf = directory => fs.readdirSync(directory).sort().map(name => fileRow(path.join(directory, name)));

const tableSet = db => new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name));
const eventKey = row => sha256(JSON.stringify({ kind: row.kind, payload_json: row.payload_json, created_at: row.created_at, attempt_id: row.attempt_id, task_id: row.task_id, project_id: row.project_id, revision: row.revision }));
const eventRows = db => (tableSet(db).has('events')
  ? db.prepare('SELECT seq, attempt_id, task_id, project_id, revision, kind, payload_json, created_at FROM events ORDER BY seq').all()
  : null);
// 一次真实返回的行集派生所有字段：分多次查询取行数／水位／末条正文，活源在两次查询之间追加就会让
// 索引与长度来自不同的行集（越界拿到 undefined），登记出来的事实就不是同一时刻的那一份。
const factsOf = db => {
  const rows = eventRows(db);
  if (rows === null) return { eventsTable: false, maxSeq: null, eventRows: null, keys: null, lastPayload: null };
  const last = rows.length === 0 ? null : rows[rows.length - 1];
  // 零事件库是一份合法的空事实面，不是一次异常：以前这里 `last?.payload_json === undefined` 对 null 也成立，
  // 于是抛错那句话自己去解引用 last.seq，把一次正常读库变成裸 TypeError（WB-G4-C01 实测）。
  if (last !== null && last.payload_json === undefined) throw new BackupFailure(BACKUP.INCONSISTENT, `事件行缺少 payload_json（seq=${String(last.seq)}）：不能拿默认值补一份"看起来有"的事实`);
  return {
    eventsTable: true,
    maxSeq: rows.reduce((max, row) => Math.max(max, row.seq), 0),
    eventRows: rows.length,
    keys: rows.map(eventKey),
    lastPayload: last ? last.payload_json : null,
  };
};

// 捕获时的现场：物理主库、WAL（字节＋从文件头算出的帧数）、journal_mode、以及本连接能看到的事实水位。
// 绝不调用 wal_checkpoint：把 WAL 压掉就等于把要验收的那一形替换掉了。
export function captureState(store) {
  const facts = factsOf(store.db);
  return {
    main: fileRow(store.file),
    wal: liveWalState(store.file),
    shm: fs.existsSync(`${store.file}-shm`) ? { bytes: fs.statSync(`${store.file}-shm`).size } : { bytes: 0, missing: true },
    journalMode: store.settings.journalMode,
    synchronous: store.settings.synchronousLabel,
    maxSeq: facts.maxSeq,
    eventRows: facts.eventRows,
    lastPayload: facts.lastPayload,
  };
}

// 一致备份：目标是一个新目录，先落私有临时名，写完 fsync 再改名进位置。
// injectMethod='raw-main-file-copy' 是故障注入钩子：它把"生产里那种顺序拷主库文件"的做法真跑一遍，
// 让下面的一致性判据自己去抓，而不是由测试另写一份判据猜。除这一个取值外，任何注入请求都当场拒。
export async function captureBackup(store, { directory, requireLiveWal = true, protectedRoots = [], injectMethod = null } = {}) {
  if (injectMethod !== null && injectMethod !== 'raw-main-file-copy') {
    throw new BackupFailure(BACKUP.PRECONDITION, `未知注入方法 ${injectMethod}：注入钩子只认 raw-main-file-copy，拼错不许静默退回正常在线备份路径`);
  }
  const before = captureState(store);
  // 反 raw-copy 要的那组"捕获前已提交的事实"必须在备份开始之前就取到：
  // 备份期间源上本来就可能合法追加提交，拿备份结束后再读一遍的键集去要求"全进镜像"会误拒一份一致镜像。
  const beforeFacts = factsOf(store.db);
  if (!beforeFacts.eventsTable) throw new BackupFailure(BACKUP.PRECONDITION, '源库没有 events 表：这不是一份 RunStore 库，不产出备份件', { file: store.file });
  if (requireLiveWal && !(before.wal.exists && before.wal.bytes > 0)) {
    throw new BackupFailure(BACKUP.EMPTY_WAL, `WAL 是 ${before.wal.bytes} 字节：这不是"已提交但未 checkpoint"的活库，捕获无意义（干净关闭／空 WAL 替代都算这一档失败）`, before);
  }
  const target = path.resolve(directory);
  // 先核边界再建目录，核的是"这个备份目录本身要在受保护树之外"：
  // 拿目录里的文件路径去核，探针会顺手把目录建出来，后面的独占 mkdir 就变成自己跟自己抢。
  if (protectedRoots.length) assertDataRootOutsideDistribution({ file: target, protectedRoots });
  // 目录由本次调用自己建：非空历史目录不构成本次所有权（两个 capture 互相盖对方的产物就是这个形状）。
  try { fs.mkdirSync(target); }
  catch (error) {
    if (error?.code === 'EEXIST') throw new BackupFailure(BACKUP.PRECONDITION, `备份目录已存在，不是本次独占新建的产物，拒绝写入：${target}`, { target });
    throw error;
  }
  const staging = path.join(target, `.backup-${crypto.randomBytes(6).toString('hex')}.sqlite.part`);
  if (injectMethod === 'raw-main-file-copy') fs.copyFileSync(store.file, staging);
  else await sqliteBackup(store.db, staging);
  const handle = fs.openSync(staging, 'r+');
  try { fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
  const image = path.join(target, 'backup.sqlite');
  // 发布用 link（已存在即 EEXIST），不用 rename 覆盖：并发出现的第二个 capture 只会拿到拒绝，不会互相盖。
  try { fs.linkSync(staging, image); }
  catch (error) {
    if (error?.code === 'EEXIST') throw new BackupFailure(BACKUP.PRECONDITION, `备份目录里已经有 backup.sqlite，不是本次独占产出的镜像：${image}`, { image });
    throw error;
  }
  fs.unlinkSync(staging);
  fsyncDirectory(target);
  const after = captureState(store);

  // 反替换核验：一致备份必须含"本连接已提交、但物理主库文件还没吸收"的那条事实。
  // 这一步把"顺序拷三个文件"和"一致快照"分开：只拷主库文件的产物在这里必然读不到那一条。
  // 镜像事实来自"完成之后对镜像的一次一致读取"：备份期间源上还能提交新事务，
  // 所以边界要写清"镜像自己停在哪"，不能拿捕获前的水位当要求相等的判据。
  // 镜像用"不要求已迁移"的读法打开：注入进来的原始拷贝可能连表都还没吸收，
  // 那种形状要由"缺事实"这条判据自己抓掉，而不是被打开环节抢先报成别的错。
  const probe = openStore({ file: image, protectedRoots });
  const imageFacts = factsOf(probe.db);
  const imageUserVersion = probe.settings.userVersion;
  probe.close();
  if (!imageFacts.eventsTable) {
    throw new BackupFailure(BACKUP.INCONSISTENT, '镜像里读不到 events 表：这不是一份能自证一致性的备份', { image, before: beforeFacts });
  }
  if (imageFacts.eventRows < beforeFacts.eventRows || imageFacts.maxSeq < beforeFacts.maxSeq) {
    throw new BackupFailure(BACKUP.INCONSISTENT, `一致备份少了捕获前已提交的事实（镜像 ${imageFacts.eventRows} 条／水位 ${imageFacts.maxSeq}，捕获前 ${beforeFacts.eventRows} 条／水位 ${beforeFacts.maxSeq}）`, { before: beforeFacts, imageFacts });
  }
  const missingFromImage = beforeFacts.keys.filter(key => !imageFacts.keys.includes(key));
  if (missingFromImage.length) {
    throw new BackupFailure(BACKUP.INCONSISTENT, `捕获前已提交的 ${missingFromImage.length} 条事实没进镜像：一致备份的判据不是"文件存在"，缺一条就不算这一档通过`, { missingFromImage: missingFromImage.slice(0, 5), before: beforeFacts, imageFacts });
  }
  if (imageUserVersion < MIGRATIONS.length) {
    throw new BackupFailure(BACKUP.INCONSISTENT, `镜像读回的 user_version 是 ${imageUserVersion}，低于本次要求的 ${MIGRATIONS.length}：一致备份必须带全结构`, { imageUserVersion });
  }
  const manifest = {
    recorder: 'yondesign.run-store-backup/v2',
    capturedAtUtc: nowIso(),
    method: injectMethod ?? 'sqlite-online-backup-api',
    driver: 'node:sqlite',
    source: storeIdentity(store.file),
    // snapshot* 是"这份镜像实际包含到哪"；源侧 before/after 只是现场记录。
    snapshotSeq: imageFacts.maxSeq,
    snapshotEventRows: imageFacts.eventRows,
    snapshotLastPayload: imageFacts.lastPayload,
    maxSeqAtCapture: imageFacts.maxSeq,
    eventRowsAtCapture: imageFacts.eventRows,
    lastPayloadAtCapture: imageFacts.lastPayload,
    sourceBoundary: { before, after },
    // 反 raw-copy 的期望集合来自"备份开始之前"的那一次读取，事后源侧读数只做诊断，不当要求相等的判据。
    expectedFromBeforeCapture: { eventRows: beforeFacts.eventRows, maxSeq: beforeFacts.maxSeq, keyCount: beforeFacts.keys.length },
    publish: { directory: 'mkdir-exclusive', image: 'link-exclusive-no-overwrite' },
    boundaryNote: '一致备份落在镜像自己的读取时刻；捕获期间源库可能又提交了新事务，那些不属于这一份镜像。',
    journalMode: before.journalMode,
    image: fileRow(image),
    checkpointPerformed: false,
    // WAL/shm 的原始字节另存一份只作现场观察：恢复不用它，一致备份也不需要物理 WAL。
    walObservation: { ...before.wal, copy: fs.existsSync(`${store.file}-wal`) ? fileRowCopyTo(`${store.file}-wal`, path.join(target, 'wal-observation.bin')) : null, usedForRestore: false },
    missingFromImage,
  };
  fs.writeFileSync(path.join(target, 'backup-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  manifest.files = filesOf(target).filter(row => row.name !== 'backup-manifest.json');
  fs.writeFileSync(path.join(target, 'backup-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { directory: target, image, manifest };
}

function fileRowCopyTo(source, destination) {
  fs.copyFileSync(source, destination);
  return fileRow(destination);
}

function fsyncDirectory(directory) {
  let handle = null;
  try { handle = fs.openSync(directory, 'r'); fs.fsyncSync(handle); } catch { /* 有的系统不允许 fsync 目录：不是正确性前提 */ } finally { if (handle !== null) fs.closeSync(handle); }
}

export function verifyBackup({ directory }) {
  const manifestPath = path.join(directory, 'backup-manifest.json');
  if (!fs.existsSync(manifestPath)) throw new BackupFailure(BACKUP.PRECONDITION, `备份目录里没有 backup-manifest.json：${directory}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.method !== 'sqlite-online-backup-api') throw new BackupFailure(BACKUP.UNVERIFIED, `这份备份不是由一致在线备份接口产出的（method=${manifest.method}）：顺序拷贝主库＋WAL 不算一致快照`, { manifest });
  const image = path.join(directory, 'backup.sqlite');
  if (!fs.existsSync(image)) throw new BackupFailure(BACKUP.PRECONDITION, `备份目录里没有 backup.sqlite：${directory}`);
  const actual = fileRow(image);
  if (actual.sha256 !== manifest.image.sha256 || actual.bytes !== manifest.image.bytes) {
    throw new BackupFailure(BACKUP.DRIFT, `备份镜像与登记摘要不符（登记 ${String(manifest.image.sha256).slice(0, 12)}…，实得 ${actual.sha256.slice(0, 12)}…）`, { expected: manifest.image, actual });
  }
  // 核验是只读的一档：不 requireMigrated（那会顺带做一次写探针），也不给镜像留 WAL／SHM。
  // 结构与事实的缺件由下面的具名判据自己说，而不是被打开环节抢先报成别的错。
  const handle = openStore({ file: image });
  let facts;
  let userVersion;
  try { facts = factsOf(handle.db); userVersion = handle.settings.userVersion; } finally { handle.close(); }
  if (!facts.eventsTable) throw new BackupFailure(BACKUP.UNVERIFIED, `镜像 ${image} 里没有 events 表：这份备份件不能自证事实面`, { image });
  if (userVersion < MIGRATIONS.length) throw new BackupFailure(BACKUP.UNVERIFIED, `镜像的 user_version 是 ${userVersion}，低于本批要求的 ${MIGRATIONS.length}：结构不完整，不能当已验证备份`, { userVersion });
  if (facts.eventRows !== manifest.snapshotEventRows || facts.maxSeq !== manifest.snapshotSeq) {
    throw new BackupFailure(BACKUP.UNVERIFIED, `镜像读回的事实与镜像自身登记不一致（读回 ${facts.eventRows} 条／水位 ${facts.maxSeq}，登记 ${manifest.snapshotEventRows} 条／水位 ${manifest.snapshotSeq}）`, { facts, manifest });
  }
  if (!manifest.sourceBoundary?.before) throw new BackupFailure(BACKUP.UNVERIFIED, '备份件没留下源侧捕获前／后的现场：无法说明这份镜像停在哪', { manifest });
  const observation = manifest.walObservation?.copy ? fileRow(path.join(directory, manifest.walObservation.copy.name)) : null;
  if (observation && observation.sha256 !== manifest.walObservation.copy.sha256) throw new BackupFailure(BACKUP.DRIFT, `WAL 观察件与登记不符：${observation.name}`, { observation });
  return { ok: true, manifest, image, facts, files: filesOf(directory).filter(row => row.name !== 'backup-manifest.json') };
}

// 恢复：默认新建一个自己拥有的隔离目标，绝不覆盖既有运行时。
// 替换已存在目标这一档本批不交付：全程真实独占证明不了（锁文件与一次 checkpoint 都不许可移动活 WAL/SHM，
// 那会连别人的连接一起骗过去），所以带齐 token 也只走到"拒"，原库一字节不动、保持可读。
// 差集仍然算出来并导出：那是"目标比备份新"这一形的可核现场，不是放行的前提。
export async function restoreBackup({ directory, targetFile, protectedRoots = [], replaceExisting = false, ownership = null }) {
  const verified = verifyBackup({ directory });
  const absoluteTarget = path.resolve(targetFile);
  const exists = fs.existsSync(absoluteTarget);
  if (exists && !replaceExisting) {
    throw new BackupFailure(BACKUP.PRECONDITION, `目标已存在且没有声明替换：${absoluteTarget}。默认恢复只落到新的隔离目标，不覆盖有效事实`, { absoluteTarget });
  }
  if (exists) {
    if (!ownership?.token) throw new BackupFailure(BACKUP.NOT_EXCLUSIVE, '替换现有目标必须给出本次独占所有权凭据（token）：没有凭据就不能宣布这个库归我改');
    const lock = acquireTargetLock(absoluteTarget, ownership.token);
    let targetFacts = null;
    let extraRows = [];
    let exportPath = null;
    let targetWal = null;
    let targetShmPresent = null;
    try {
      const probe = openStore({ file: absoluteTarget, protectedRoots });
      try {
        targetFacts = factsOf(probe.db);
        if (!targetFacts.eventsTable) throw new BackupFailure(BACKUP.PRECONDITION, `目标库 ${absoluteTarget} 里没有 events 表：不是可核对的 RunStore 库，不做替换`);
        const backupKeys = new Set(verified.facts.keys);
        extraRows = eventRows(probe.db).filter(row => !backupKeys.has(eventKey(row)));
      } finally { probe.close(); }
      targetWal = liveWalState(absoluteTarget);
      targetShmPresent = fs.existsSync(`${absoluteTarget}-shm`);
      if (extraRows.length) {
        exportPath = `${absoluteTarget}.newer-events.export.jsonl`;
        fs.writeFileSync(exportPath, `${extraRows.map(row => JSON.stringify(row)).join('\n')}\n`);
        throw new BackupFailure(BACKUP.NEWER_TARGET, `目标库里已有 ${extraRows.length} 条备份中没有的事件：保留可读运行时并导出差集，不强行降级覆盖`, { exportPath, targetMaxSeq: targetFacts.maxSeq, backupMaxSeq: verified.facts.maxSeq, extraCount: extraRows.length, wal: targetWal });
      }
      throw new BackupFailure(BACKUP.REPLACE_UNAVAILABLE, `本批不交付"替换已存在的库"：目标 ${absoluteTarget} 的原字节与 WAL/SHM 全部保持不动，请把恢复落到新的隔离目标`, {
        absoluteTarget,
        targetMaxSeq: targetFacts.maxSeq,
        targetEventRows: targetFacts.eventRows,
        extraCount: extraRows.length,
        exportPath,
        targetWal,
        targetShmPresent,
        missingProof: ['全程真实独占（无其它连接可在任意时刻提交）', '活跃 WAL/SHM 的兼容移动（本批不实现）', '替换中途失败后原库仍可写'],
      });
    } finally {
      releaseTargetLock(lock);
    }
  }
  // 新的隔离目标：任何写盘之前先把"保护根之外"这条边界核完（含 realpath 后的归属），
  // 发布走 link（已存在就 EEXIST），所以并发冒出来的同名目标会原样保留而不是被我们盖掉。
  if (protectedRoots.length) assertDataRootOutsideDistribution({ file: absoluteTarget, protectedRoots });
  const directoryOfTarget = path.dirname(absoluteTarget);
  const realDirectory = fs.existsSync(directoryOfTarget) ? fs.realpathSync(directoryOfTarget) : null;
  if (realDirectory) assertDataRootOutsideDistribution({ file: path.join(realDirectory, path.basename(absoluteTarget)), protectedRoots });
  fs.mkdirSync(directoryOfTarget, { recursive: true });
  const staging = `${absoluteTarget}.staging-${crypto.randomBytes(6).toString('hex')}.part`;
  const stagingHandle = fs.openSync(staging, 'wx');
  fs.closeSync(stagingHandle);
  fs.copyFileSync(verified.image, staging);
  const staged = fileRow(staging);
  if (staged.sha256 !== verified.manifest.image.sha256) {
    fs.rmSync(staging, { force: true });
    throw new BackupFailure(BACKUP.DRIFT, `暂存镜像与登记摘要不符，放弃恢复：${staged.sha256.slice(0, 12)}…`, { staged, manifest: verified.manifest.image });
  }
  const handle = fs.openSync(staging, 'r+');
  try { fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
  try { fs.linkSync(staging, absoluteTarget); }
  catch (error) {
    fs.rmSync(staging, { force: true });
    if (error?.code === 'EEXIST') throw new BackupFailure(BACKUP.PRECONDITION, `目标在本次恢复进行中已经出现：${absoluteTarget} 保持原样，不覆盖别人正在用的库`, { absoluteTarget });
    throw error;
  }
  fs.unlinkSync(staging);
  fsyncDirectory(path.dirname(absoluteTarget));
  const restored = openStore({ file: absoluteTarget, protectedRoots, requireMigrated: true });
  try {
    const after = factsOf(restored.db);
    const ok = after.maxSeq >= verified.manifest.maxSeqAtCapture && after.eventRows >= verified.manifest.eventRowsAtCapture && after.lastPayload === verified.manifest.lastPayloadAtCapture;
    return {
      ok,
      mode: 'fresh-isolated-target',
      restored: storeIdentity(absoluteTarget),
      after,
      manifest: verified.manifest,
      journalMode: restored.settings.journalMode,
    };
  } finally {
    restored.close();
  }
}

// 独占凭据用 'wx' 拿：已经存在就有别人在写，直接拒；拿到之后文件里带 token＋pid＋时间，释放也只认自己那一份。
function acquireTargetLock(targetFile, token) {
  const lockFile = `${targetFile}.restore.lock`;
  try {
    const handle = fs.openSync(lockFile, 'wx');
    fs.writeFileSync(handle, `${JSON.stringify({ token, pid: process.pid, at: nowIso() })}\n`);
    fs.closeSync(handle);
    return { lockFile, token };
  } catch (error) {
    if (error?.code === 'EEXIST') {
      let holder = null;
      try { holder = JSON.parse(fs.readFileSync(lockFile, 'utf8')); } catch { /* 读不到就把形状原样带上 */ }
      throw new BackupFailure(BACKUP.LOCK_HELD, `目标已有恢复锁，拿不到独占：${lockFile}`, { lockFile, holder });
    }
    throw error;
  }
}

function releaseTargetLock(lock) {
  if (!lock?.lockFile) return;
  let holder = null;
  try { holder = JSON.parse(fs.readFileSync(lock.lockFile, 'utf8')); } catch { /* 已经不在了 */ }
  if (holder?.token !== lock.token) throw new BackupFailure(BACKUP.NOT_EXCLUSIVE, `恢复锁的内容已经不是本次的 token（${String(holder?.token)} ≠ ${lock.token}）：不释放别人的锁`, { lock });
  fs.rmSync(lock.lockFile, { force: true });
}

// 迁移失败回退的正面形状：半升级库必须拒写、可诊断，且不会被当成升级版使用。
export function assertNotHalfUpgraded(store) {
  const history = store.migrationHistory();
  if (history.userVersion < 1) return { usable: false, reason: '库还没有任何已提交迁移：这一档不算半升级，也不算可用', history };
  if (history.problems.length) {
    throw new StoreFailure(STORE.SCHEMA_DRIFT, `半升级或不完整的库拒用：user_version=${history.userVersion}，登记 ${history.checked} 行；${history.problems.join('；')}`, history);
  }
  return { usable: history.userVersion >= MIGRATIONS.length, latest: MIGRATIONS.length, history, problems: history.problems };
}
