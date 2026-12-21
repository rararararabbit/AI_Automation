import { DOMAIN_MEMORY, verifyDomainReference } from './memory-domain-reference.mjs';
// H05（yd-2e2）：真实 RunStore outbox → 项目记忆投影。
// 消费既有 store.mjs 的真实接口（store.db / store.inTransaction / store.seq / commitTransition 写入的
// outbox 与 projection_cursors），不造第二 RunStore、不 mock 存储。
//
// 记账主体（ROOT 复核 yd-2e2 后钉死的三条，对应 recheck-final-three-probes.json 的三个复现）：
// - 本 scope 的 journal 才是"这个投影范围应用过什么"的凭据。outbox.delivered_at 是全局投递标记，
//   别的 scope 确认过就会把它置上，绝不能当本范围已消费——否则新 scope 漏掉早先的消息却报完整水位。
// - 水位 = 本项目消息在本范围 journal 里的连续前缀（同 seq 有未应用项就停在该 seq 之前）；
//   前缀之下的空洞单独具名披露，不折成 lag=0。
// - 当前视图必须是可逐代核对的累积前缀（按 previousGeneration 链回溯）；链上任一代摘要坏/缺都要当场拒，
//   reconcile 与 throughSeq 门禁都不许在没核对代次字节的情况下放行。
// - 同 message_id 同摘要重放只一次可见效果；异摘要冲突保留原事实且水位不前进。
// - 文件发布完成后才进短事务确认；文件 I/O 不占 DB 短写事务。
// - graph/wiki 无可派生输入时具名缺位，不写空文件冒充同代完整。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PackFailure } from '../../core/src/errors.mjs';

export const PROJECTION_VERSION = 'memory-projection/1';
const JOURNAL_DIR = '.journal';
const GENERATIONS_DIR = 'generations';
const STAGING_PREFIX = '.staging-';

// 投影专属结论码：core/src/errors.mjs 的 FAILURE 表没有这些语义，而 PackFailure 会把词表外的码
// 静默折成 SCHEMA_INVALID（"游标被别人动过"和"参数形状不对"就成同一个结论）。沿用本仓
// policy/backend、task-runtime/store 的既有做法：模块自带码表 + 专用 Failure。
export const MEMORY_PROJECTION = Object.freeze({
  BINDING: 'MEMORY_PROJECTION_BINDING_MISMATCH',
  CONFLICT: 'MEMORY_PROJECTION_ID_CONFLICT',
  CURSOR_MOVED: 'MEMORY_PROJECTION_CURSOR_MOVED',
  VIEW_INCOMPLETE: 'MEMORY_PROJECTION_VIEW_INCOMPLETE',
  PUBLISH_IN_TX: 'MEMORY_PROJECTION_PUBLISH_INSIDE_TX',
  DIGEST: 'MEMORY_PROJECTION_DIGEST_MISMATCH',
  INTERRUPTED: 'MEMORY_PROJECTION_INTERRUPTED',
  SNAPSHOT_MISSING: 'MEMORY_PROJECTION_SNAPSHOT_MISSING',
  CHAIN_BROKEN: 'MEMORY_PROJECTION_CHAIN_BROKEN',
});

export class MemoryProjectionFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'MemoryProjectionFailure';
    // 码必须来自本表：拼错或复用别处的码会静默变成 undefined／外来结论，读 code 的脚本就分不清两回事。
    if (!Object.values(MEMORY_PROJECTION).includes(code)) {
      throw new TypeError(`MemoryProjectionFailure 需要 MEMORY_PROJECTION 里登记的码，收到 ${JSON.stringify(code)}`);
    }
    this.code = code;
    this.details = details;
  }
}

const nowIso = () => new Date().toISOString();
const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
const messageDigest = row => sha256(`${row.seq}\u0000${row.kind}\u0000${row.payload_json}`);
const identityOf = list => list.map(item => `${item.messageId}\u0000${item.seq}\u0000${item.kind}`).sort().join('\u0001');

// 派生视图声明：graph/wiki 在输入里没有可派生关系时不得假称同代完整——缺视图是具名事实，不是空白文件。
// json 视图的内容摘要在发布时按落盘字节实测回填。
const deriveViews = ({ injectFailureAtView = null } = {}) => {
  const viewStatus = name => (injectFailureAtView === name
    ? { status: 'FAILED', reason: `夹具注入：${name} 视图派生失败（同代不许声称完整）` }
    : { status: 'NOT_DERIVABLE', reason: `当前输入（outbox 消息）没有可派生的${name === 'graph' ? '来源关系边' : '规范叙述'}：不写空${name === 'graph' ? '图' : '页'}冒充完整` });
  return {
    json: { status: 'DERIVED', digest: null, records: 0 },
    graph: viewStatus('graph'),
    wiki: viewStatus('wiki'),
  };
};

export function createMemoryProjector({
  store,
  memoryRoot,
  projectId,
  scope = 'project-memory',
  projectionVersion = PROJECTION_VERSION,
}) {
  if (!store?.db || typeof store.inTransaction !== 'function') {
    throw new PackFailure('SCHEMA_INVALID', 'createMemoryProjector 需要真实 RunStore 句柄（store.db / store.inTransaction）：不接收假存储');
  }
  if (typeof memoryRoot !== 'string' || !memoryRoot.trim() || !projectId) {
    throw new PackFailure('SCHEMA_INVALID', 'memoryRoot 与 projectId 必填：投影必须落在具名项目根下');
  }
  const root = path.resolve(memoryRoot);
  const cursorName = `memory-projection:${projectId}:${scope}`;
  const filters = { projectId, root, projectionVersion };
  const journalFile = path.join(root, JOURNAL_DIR, `${projectId}-${scope}.journal.json`);

  // outbox 没有项目列：主体只能按 seq 外键到 events 取（outbox.seq → events.seq），
  // 不 join 就会把别的项目的消息读进本项目的记忆，水位与内容一起串。
  const scopeFrom = alias => `FROM outbox o JOIN events e ON e.seq = o.seq WHERE e.project_id = ?${alias ?? ''}`;

  const inScopeRows = () => store.db.prepare(`SELECT o.message_id, o.seq, o.attempt_id, o.kind, o.payload_json, o.delivered_at, o.created_at
    ${scopeFrom('')} ORDER BY o.seq ASC, o.message_id ASC`).all(projectId);

  // ── journal：本范围的消费账 ───────────────────────────────────────────
  const readJournal = () => {
    if (!fs.existsSync(journalFile)) return { projectId, scope, projectionVersion, root, messages: {}, conflicts: [], latest: null };
    const parsed = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
    if (parsed?.projectId !== projectId || parsed?.scope !== scope || parsed?.projectionVersion !== projectionVersion || parsed?.root !== root) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.BINDING,
        `投影 journal 的绑定（${parsed?.projectId}/${parsed?.scope}/${parsed?.projectionVersion}/${parsed?.root}）与本次（${projectId}/${scope}/${projectionVersion}/${root}）不符：不冒用别范围的记账`,
        { journal: journalFile });
    }
    if (!parsed.messages) parsed.messages = {};
    if (!Array.isArray(parsed.conflicts)) parsed.conflicts = [];
    // latest 缺位就是"当前代次未知"，不能退回去按目录名猜（摘要命名的目录按字典序排会把后发布的读成更早的）。
    if (!Object.hasOwn(parsed, 'latest')) parsed.latest = null;
    return parsed;
  };
  const writeJournal = journal => {
    fs.mkdirSync(path.dirname(journalFile), { recursive: true });
    const tmp = `${journalFile}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(journal, null, 2)}\n`);
    fs.renameSync(tmp, journalFile);
  };

  // "本范围已应用"只能看本范围 journal 的确认时间：delivered_at 是全局标记，别的 scope 置上的不算。
  const appliedIds = journal => new Set(Object.entries(journal.messages)
    .filter(([, entry]) => Boolean(entry?.confirmedAt)).map(([messageId]) => messageId));

  const loadCursor = () => {
    const row = store.db.prepare('SELECT name, snapshot_seq, filters_json, seq, updated_at FROM projection_cursors WHERE name = ?').get(cursorName);
    if (!row) return { exists: false, snapshotSeq: 0, filters: null };
    const recorded = row.filters_json ? JSON.parse(row.filters_json) : null;
    if (!recorded || recorded.projectId !== filters.projectId || recorded.root !== filters.root || recorded.projectionVersion !== filters.projectionVersion) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.BINDING,
        `游标 ${cursorName} 的 filters_json 绑定不符（${row.filters_json}）：不按别人的范围继续投影`,
        { recorded, expected: filters });
    }
    return { exists: true, snapshotSeq: Number(row.snapshot_seq), filters: recorded, updatedAt: row.updated_at };
  };

  // 连续前缀按 seq 分组求：同一 seq 上还有本范围未应用的消息时，水位只能停在这个 seq 之前。
  const scopePrefix = (rows, applied) => {
    const groups = new Map();
    for (const row of rows) {
      if (!groups.has(row.seq)) groups.set(row.seq, []);
      groups.get(row.seq).push(row);
    }
    let last = 0;
    for (const seq of [...groups.keys()].sort((a, b) => a - b)) {
      if (groups.get(seq).some(row => !applied.has(row.message_id))) return seq - 1;
      last = seq;
    }
    return last;
  };

  const prefixAfter = (journal, extraAppliedIds) => {
    const applied = appliedIds(journal);
    for (const messageId of extraAppliedIds) applied.add(messageId);
    return scopePrefix(inScopeRows(), applied);
  };

  // 水位之下仍有本范围未应用的消息：这是"记忆其实不完整"的具名缺口，不能折进 lag=0。
  const gapBelowCursor = cursorSeq => {
    const applied = appliedIds(readJournal());
    const rows = inScopeRows().filter(row => row.seq <= cursorSeq && !applied.has(row.message_id)).sort((a, b) => a.seq - b.seq);
    return { cursor: cursorSeq, count: rows.length, minSeq: rows.length ? rows[0].seq : null, messageIds: rows.map(row => row.message_id) };
  };

  // ── 代次文件 ─────────────────────────────────────────────────────────
  // 按 projectId/scope 分目录：共用一个 memory 根的两个项目必须读不到彼此的内容，
  // 只把游标分开会把"A 不串 B"停在数据库这一层。
  const scopeRoot = path.join(root, GENERATIONS_DIR, projectId, scope);
  const generationDir = generation => path.join(scopeRoot, generation);

  // 代次名只由消息身份集算出：同一批内容重放得到同一个目录名，也就天然不会记第二笔账。
  const generationOf = rows => sha256(JSON.stringify(rows.map(row => [row.message_id, row.seq, row.kind, sha256(row.payload_json)])));

  const publishGeneration = (generation, views, records, previousGeneration) => {
    const staging = path.join(scopeRoot, `${STAGING_PREFIX}${generation}`);
    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(staging, { recursive: true });
    try {
      const recordsFile = path.join(staging, 'memory.records.json');
      fs.writeFileSync(recordsFile, `${JSON.stringify(records, null, 2)}\n`);
      const viewsOut = { ...views, json: { ...views.json, records: records.length, digest: sha256(fs.readFileSync(recordsFile, 'utf8')) } };
      const domains = [];
      for (const record of records.filter(record => record.kind === DOMAIN_MEMORY)) {
        const ref = record.payload;
        const owner = store.db.prepare('SELECT task_id,revision FROM stage_attempts WHERE attempt_id=? AND project_id=?').get(record.attemptId, projectId);
        if (!owner || ref.taskId !== owner.task_id || ref.revision !== owner.revision || ref.projectId !== projectId || ref.attemptId !== record.attemptId) throw new MemoryProjectionFailure(MEMORY_PROJECTION.BINDING, 'domain snapshot subject mismatch');
        const verified = verifyDomainReference(ref);
        const prefix = `domain/${sha256(record.messageId)}`;
        for (const file of verified) {
          const target = path.join(staging, prefix, file.path);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, file.bytes);
        }
        domains.push({ messageId: record.messageId, seq: record.seq, generation: ref.generation,
          sourceStoreSha256: ref.sourceStoreSha256, prefix,
          files: verified.map(({ bytes, ...file }) => ({ ...file, bytes: bytes.length })) });
      }
      // Complete coverage is per message: ordinary progress has no invented domain view.
      if (domains.length && domains.length === records.length) {
        viewsOut.wiki = { status: 'DERIVED', domains: domains.map(d => d.messageId) };
        viewsOut.graph = { status: 'DERIVED', domains: domains.map(d => d.messageId) };
      }
      const manifest = {
        domains,
        generation,
        projectId,
        scope,
        projectionVersion,
        cursorName,
        createdAt: nowIso(),
        // 累积链：本代次只含本批事件（结果仅归属实际事件，旧代次永不被改写），
        // 可读的完整前缀靠这条链回溯得到；缺这一环就没有"throughSeq 以下全在视图里"可证。
        previousGeneration: previousGeneration ?? null,
        messages: records.map(record => ({ messageId: record.messageId, seq: record.seq, kind: record.kind })),
        views: viewsOut,
        complete: Object.values(viewsOut).every(view => view.status === 'DERIVED'),
      };
      fs.writeFileSync(path.join(staging, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
      const failing = Object.entries(viewsOut).filter(([, view]) => view.status === 'FAILED');
      if (failing.length) {
        throw new MemoryProjectionFailure(MEMORY_PROJECTION.VIEW_INCOMPLETE,
          `视图派生失败（${failing.map(([name]) => name).join('、')}）：不发布不完整代次，前代与本批 outbox 原样保留`,
          { generation, failing: Object.fromEntries(failing) });
      }
      const target = generationDir(generation);
      if (fs.existsSync(target)) {
        // 同名代次已存在：内容摘要一致才是幂等重放，否则具名冲突，不覆盖已发布快照。
        const existing = JSON.parse(fs.readFileSync(path.join(target, 'manifest.json'), 'utf8'));
        if (existing.views?.json?.digest !== manifest.views.json.digest) {
          throw new MemoryProjectionFailure(MEMORY_PROJECTION.CONFLICT,
            `代次 ${generation} 已存在但记录内容摘要不同：不覆盖已发布快照`,
            { generation, published: existing.views?.json?.digest, attempted: manifest.views.json.digest });
        }
        fs.rmSync(staging, { recursive: true, force: true });
        return { dir: target, manifest: existing, republished: true };
      }
      fs.renameSync(staging, target);
      return { dir: target, manifest, republished: false };
    } catch (error) {
      fs.rmSync(staging, { recursive: true, force: true });
      throw error;
    }
  };

  // 单代次字节核对：绑定、records 落盘摘要、清单与记录本体一致。摘要坏/缺文件一律具名拒。
  const verifyGeneration = generation => {
    const manifestFile = path.join(generationDir(generation), 'manifest.json');
    if (!fs.existsSync(manifestFile)) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.SNAPSHOT_MISSING, `代次 ${generation} 缺 manifest：不按目录名冒充存在`, { generation });
    }
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    if (manifest.projectId !== projectId || manifest.scope !== scope || manifest.projectionVersion !== projectionVersion) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.BINDING, `代次 ${generation} 的绑定不是本范围：不冒读别人的快照`, {
        generation, recorded: { projectId: manifest.projectId, scope: manifest.scope, projectionVersion: manifest.projectionVersion },
      });
    }
    const recordsFile = path.join(generationDir(generation), 'memory.records.json');
    if (!fs.existsSync(recordsFile)) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.DIGEST, `代次 ${generation} 声称 json 视图 DERIVED 却没有 memory.records.json：摘要无从核对`, { generation });
    }
    const actual = sha256(fs.readFileSync(recordsFile, 'utf8'));
    if (manifest.views?.json?.status === 'DERIVED' && manifest.views.json.digest !== actual) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.DIGEST,
        `代次 ${generation} 的记录摘要与 manifest 登记不符（登记 ${manifest.views.json.digest}，实测 ${actual}）：不按坏摘要称同代完整`,
        { generation, recorded: manifest.views.json.digest, observed: actual });
    }
    const records = JSON.parse(fs.readFileSync(recordsFile, 'utf8'));
    if (identityOf(records) !== identityOf(manifest.messages)) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.DIGEST,
        `代次 ${generation} 的 manifest 消息清单与记录本体不一致：不按清单冒充内容`,
        { generation, listed: manifest.messages.length, records: records.length });
    }
    const domainRecords = records.filter(record => record.kind === DOMAIN_MEMORY);
    const domains = manifest.domains ?? [];
    if (!Array.isArray(domains) || domains.length !== domainRecords.length
      || new Set(domains.map(domain => domain.messageId)).size !== domains.length) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.DIGEST, 'domain coverage mismatch');
    }
    for (const record of domainRecords) {
      const ref = record.payload;
      const owner = store.db.prepare('SELECT task_id,revision FROM stage_attempts WHERE attempt_id=? AND project_id=?').get(record.attemptId, projectId);
      if (!owner || ref.projectId !== projectId || ref.attemptId !== record.attemptId
        || ref.taskId !== owner.task_id || ref.revision !== owner.revision) {
        throw new MemoryProjectionFailure(MEMORY_PROJECTION.BINDING, 'domain recovery subject mismatch');
      }
      const verified = verifyDomainReference(ref);
      const expected = { messageId: record.messageId, seq: record.seq, generation: ref.generation,
        sourceStoreSha256: ref.sourceStoreSha256, prefix: `domain/${sha256(record.messageId)}`,
        files: verified.map(({ bytes, ...file }) => ({ ...file, bytes: bytes.length })) };
      const domain = domains.find(row => row.messageId === record.messageId);
      if (JSON.stringify(domain) !== JSON.stringify(expected)) {
        throw new MemoryProjectionFailure(MEMORY_PROJECTION.DIGEST, 'domain manifest binding mismatch');
      }
      for (const file of expected.files) {
        const bytes = fs.readFileSync(path.join(generationDir(generation), expected.prefix, file.path));
        if (sha256(bytes) !== file.sha256 || bytes.length !== file.bytes) throw new MemoryProjectionFailure(MEMORY_PROJECTION.DIGEST, 'domain view bytes changed');
      }
    }
    return { manifest, records };
  };

  // 累积视图：从当前指针沿 previousGeneration 回溯，只统计本范围已确认应用的消息。
  // 累积视图：从当前指针沿 previousGeneration 回溯，只统计本范围已确认应用的消息。
  // 交出去的是核对过的正文本体（payload/attemptId/seq/内容摘要），不是只有身份——否则调用方还得自己绕磁盘。
  // messages 由 records 派生，两个视图不各存一份事实。
  const cumulativeView = ({ journal = readJournal(), cursor = loadCursor().snapshotSeq } = {}) => {
    const applied = appliedIds(journal);
    const generations = [];
    const content = [];
    let legacyTail = false;
    let link = journal.latest?.generation ?? null;
    const seen = new Set();
    while (link) {
      if (seen.has(link)) {
        throw new MemoryProjectionFailure(MEMORY_PROJECTION.CHAIN_BROKEN, `累积链在 ${link} 处成环：不按坏链称完整前缀`, { generation: link });
      }
      seen.add(link);
      // 逐代核对：任何一代摘要坏/缺/绑定不符都在这里抛，坏历史的内容不会被当成可读前缀交出去。
      const { manifest, records } = verifyGeneration(link);
      generations.push(link);
      if (!Object.hasOwn(manifest, 'previousGeneration')) legacyTail = true;
      for (const record of records) {
        if (applied.has(record.messageId)) {
          content.push({ ...record, generation: link, generationRecordsDigest: manifest.views?.json?.digest ?? null });
        }
      }
      link = manifest.previousGeneration ?? null;
    }
    content.sort((a, b) => a.seq - b.seq || a.messageId.localeCompare(b.messageId));
    const messages = content.map(record => ({ messageId: record.messageId, seq: record.seq, kind: record.kind, generation: record.generation }));
    const appliedHere = Object.entries(journal.messages)
      .filter(([messageId, entry]) => applied.has(messageId) && Number(entry.seq) <= cursor)
      .map(([messageId, entry]) => ({ messageId, seq: Number(entry.seq), kind: entry.kind }));
    const inChain = new Set(messages.map(message => message.messageId));
    const missing = appliedHere.filter(entry => !inChain.has(entry.messageId)).sort((a, b) => a.seq - b.seq || a.messageId.localeCompare(b.messageId));
    const unconfirmed = Object.entries(journal.messages)
      .filter(([, entry]) => !entry.confirmedAt)
      .map(([messageId, entry]) => ({ messageId, seq: Number(entry.seq), generation: entry.generation ?? null }));
    const gap = gapBelowCursor(cursor);
    return {
      generations,
      records: content,
      messages,
      throughSeq: cursor,
      applied: appliedHere.length,
      missing,
      unconfirmed,
      legacyTail,
      gapBelowCursor: gap,
      complete: missing.length === 0 && !legacyTail && gap.count === 0,
    };
  };

  // 短事务：核对基线、写全局投递标记、写本范围水位；文件 I/O 全部在事务外已完成。
  const confirmDelivery = (messageIds, { baselineSeq, newCursor }) => store.inTransaction(() => {
    const stored = loadCursor();
    if (stored.snapshotSeq !== baselineSeq) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.CURSOR_MOVED,
        `确认时游标已不是本批基线（库里 ${stored.snapshotSeq}，本批基于 ${baselineSeq}）：不覆盖别人的水位`,
        { cursorName, observed: stored.snapshotSeq, baseline: baselineSeq });
    }
    if (newCursor < stored.snapshotSeq) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.CURSOR_MOVED,
        `新水位 ${newCursor} 低于库里 ${stored.snapshotSeq}：水位不许倒退（本批不确认）`,
        { cursorName, proposed: newCursor, current: stored.snapshotSeq });
    }
    const stamp = nowIso();
    // 全局投递标记：只写空值，别的 scope 标过的不改写（也不据此推断本范围消费过）。
    const mark = store.db.prepare('UPDATE outbox SET delivered_at = ? WHERE message_id = ? AND delivered_at IS NULL');
    for (const messageId of messageIds) mark.run(stamp, messageId);
    store.db.prepare(`INSERT INTO projection_cursors (name, snapshot_seq, filters_json, seq, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET snapshot_seq = excluded.snapshot_seq, filters_json = excluded.filters_json, seq = excluded.seq, updated_at = excluded.updated_at`)
      .run(cursorName, newCursor, JSON.stringify(filters), store.seq(), stamp);
    return { cursor: newCursor, confirmed: messageIds.length, updatedAt: stamp, txDepth: store.txDepth };
  });

  // expectedCursorSeq：调用方声明"我这批是基于哪个水位规划的"，沿用 store 里 expectedRevision／expectedEpoch
  // 的既有身份方式。不传就由本批入口读取的值当基线；传了又不符就在发布前具名拒（旧基线不许覆盖新水位）。
  const projectBatch = ({ maxMessages = 50, injectInterruptAfterPublish = false, injectFailureAtView = null, expectedCursorSeq = null } = {}) => {
    if (!Number.isInteger(maxMessages) || maxMessages <= 0) {
      throw new PackFailure('ARGUMENT_INVALID', `maxMessages 必须是正整数：收到 ${JSON.stringify(maxMessages)}`, { maxMessages });
    }
    if (expectedCursorSeq !== null && (!Number.isInteger(expectedCursorSeq) || expectedCursorSeq < 0)) {
      throw new PackFailure('ARGUMENT_INVALID', `expectedCursorSeq 必须是 null 或非负整数：收到 ${JSON.stringify(expectedCursorSeq)}`, { expectedCursorSeq });
    }
    const cursor = loadCursor();
    if (expectedCursorSeq !== null && cursor.snapshotSeq !== expectedCursorSeq) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.CURSOR_MOVED,
        `本批声明基于水位 ${expectedCursorSeq}，库里已是 ${cursor.snapshotSeq}：不拿旧基线覆盖别人的水位`,
        { cursorName, expected: expectedCursorSeq, observed: cursor.snapshotSeq });
    }

    const journal = readJournal();
    const applied = appliedIds(journal);
    // 本范围待办 = 本项目全部消息里"本范围还没应用"的：既包括全局未投递的，也包括别的 scope
    // 已投递但本范围没应用的（新 scope 起步必须补上早先的消息，不能漏账报完整水位）。
    const rows = inScopeRows();
    // 已确认身份也须核对原摘要：去重不能把持久输入的异内容静默吞掉。
    const changedConfirmed = rows.filter(row => applied.has(row.message_id)
      && journal.messages[row.message_id].digest !== messageDigest(row));
    const page = changedConfirmed.length ? changedConfirmed
      : rows.filter(row => !applied.has(row.message_id)).slice(0, maxMessages);
    if (!page.length) {
      return { projected: 0, reconfirmed: [], skipped: [], conflicts: [], cursor: cursor.snapshotSeq, generation: null, interrupted: false, gapBelowCursor: gapBelowCursor(cursor.snapshotSeq) };
    }

    const accepted = [];
    const reconfirm = [];
    const conflicts = [];
    for (const row of page) {
      const digest = messageDigest(row);
      const known = journal.messages[row.message_id];
      if (known) {
        if (known.digest === digest) reconfirm.push({ row, digest, generation: known.generation });
        else conflicts.push({ messageId: row.message_id, recorded: known.digest, observed: digest, observedSeq: row.seq, observedKind: row.kind, at: nowIso() });
        continue;
      }
      accepted.push({ row, digest });
    }
    if (conflicts.length) {
      // 同身份异内容：原摘要必须留在 journal 里（删掉它就等于下一轮把冲突内容当新事实接受）。
      // 不发布、不确认、水位不前进；只追加冲突台账。
      const knownIds = new Set(journal.conflicts.map(item => `${item.messageId}\u0000${item.observed}`));
      for (const conflict of conflicts) if (!knownIds.has(`${conflict.messageId}\u0000${conflict.observed}`)) journal.conflicts.push(conflict);
      writeJournal(journal);
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.CONFLICT,
        `投影冲突：${conflicts.map(item => item.messageId).join('，')} 同 message_id 异内容；水位不前进，原事实保留`,
        { conflicts, cursor: cursor.snapshotSeq });
    }

    let generation = null;
    let publishTxDepth = null;
    let republished = false;
    if (accepted.length) {
      const rowsForBatch = accepted.map(item => item.row);
      const records = rowsForBatch.map(message => ({
        messageId: message.message_id,
        seq: message.seq,
        attemptId: message.attempt_id,
        kind: message.kind,
        // 内容摘要按发布时读到的库内字节实测：调用方拿到的正文能直接绑回那一刻的 outbox 字节，
        // 不必再绕磁盘重算。
        payloadSha256: sha256(message.payload_json),
        payload: JSON.parse(message.payload_json),
      }));
      const views = deriveViews({ injectFailureAtView });
      generation = generationOf(rowsForBatch);
      // 文件 I/O 在事务外：txDepth 此刻必须是 0（真实句柄上的计数，不是自报）。
      if (store.txDepth !== 0) {
        throw new MemoryProjectionFailure(MEMORY_PROJECTION.PUBLISH_IN_TX,
          `发布时仍处于写事务内（txDepth=${store.txDepth}）：文件 I/O 不许占 DB 短写事务，宁可拒这一批也不在锁内落盘`, { generation });
      }
      const published = publishGeneration(generation, views, records, journal.latest?.generation ?? null);
      republished = published.republished;
      // 当前指针随发布落盘：确认前中断时它已指向真实存在的那一代，恢复后不必猜。
      journal.latest = {
        generation,
        publishedAt: nowIso(),
        maxSeq: rowsForBatch.reduce((max, row) => Math.max(max, row.seq), 0),
        messages: rowsForBatch.length,
      };
      // 实测值：发布完成时真实句柄上的写事务深度（守卫已要求进入前为 0，这里记录落点而不是复述）。
      publishTxDepth = store.txDepth;
      // journal 先记"已发布未确认"，再进 DB 短事务：这一步落盘就是确认前中断的可对账凭据。
      for (const { row, digest } of accepted) journal.messages[row.message_id] = { seq: row.seq, kind: row.kind, digest, generation, confirmedAt: null };
      writeJournal(journal);
      if (injectInterruptAfterPublish) {
        const error = new MemoryProjectionFailure(MEMORY_PROJECTION.INTERRUPTED,
          '夹具注入：文件发布后、数据库确认前中断', { generation, published: accepted.length, cursor: cursor.snapshotSeq, publishTxDepth });
        error.projectionInterrupt = { generation, accepted: accepted.map(item => item.row.message_id) };
        throw error;
      }
    }

    const toConfirm = [...accepted.map(item => item.row.message_id), ...reconfirm.map(item => item.row.message_id)];
    // 水位按"这批落账之后的本范围前缀"算，且只单调前进。
    const proposed = toConfirm.length ? Math.max(prefixAfter(journal, toConfirm), cursor.snapshotSeq) : cursor.snapshotSeq;
    const confirmed = confirmDelivery(toConfirm, { baselineSeq: cursor.snapshotSeq, newCursor: proposed });
    for (const messageId of toConfirm) {
      journal.messages[messageId] = { ...(journal.messages[messageId] ?? { seq: 0, kind: 'unknown', digest: null, generation }), confirmedAt: confirmed.updatedAt };
    }
    writeJournal(journal);
    return {
      projected: accepted.length,
      reconfirmed: reconfirm.map(item => ({ messageId: item.row.message_id, reason: 'SAME_ID_SAME_DIGEST：已发布未确认，只补确认不重复发布' })),
      skipped: [],
      conflicts,
      cursor: confirmed.cursor,
      generation,
      interrupted: false,
      publishTxDepth,
      confirmedTxDepth: confirmed.txDepth,
      gapBelowCursor: gapBelowCursor(confirmed.cursor),
      republished,
    };
  };

  // 重启对账：journal 里已发布未确认的消息，先逐代核对字节再补确认；不重复发布。
  const reconcile = ({ maxMessages = 200, expectedCursorSeq = null } = {}) => {
    const journal = readJournal();
    const cursor = loadCursor();
    if (expectedCursorSeq !== null && cursor.snapshotSeq !== expectedCursorSeq) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.CURSOR_MOVED,
        `对账声明基于水位 ${expectedCursorSeq}，库里已是 ${cursor.snapshotSeq}：不拿旧基线覆盖别人的水位`,
        { cursorName, expected: expectedCursorSeq, observed: cursor.snapshotSeq });
    }
    const pending = Object.entries(journal.messages)
      .filter(([, entry]) => !entry.confirmedAt)
      .map(([messageId, entry]) => ({ messageId, ...entry }))
      .sort((a, b) => a.seq - b.seq || a.messageId.localeCompare(b.messageId))
      .slice(0, maxMessages);
    if (!pending.length) {
      return { reconciled: 0, alreadyDelivered: 0, missing: [], unpublished: [], cursor: cursor.snapshotSeq, gapBelowCursor: gapBelowCursor(cursor.snapshotSeq) };
    }

    const byId = new Map(inScopeRows().map(row => [row.message_id, row]));
    const missing = [];
    const unpublished = [];
    const alreadyDelivered = [];
    const toConfirm = [];
    for (const item of pending) {
      const row = byId.get(item.messageId);
      if (!row) { missing.push({ messageId: item.messageId, reason: '本项目范围内已无该 outbox 行：不静默标记为已同步' }); continue; }
      const digest = messageDigest(row);
      if (digest !== item.digest) {
        throw new MemoryProjectionFailure(MEMORY_PROJECTION.DIGEST,
          `对账失败：${item.messageId} 的 journal 摘要与库内字节不符（journal ${item.digest} vs 库 ${digest}）：不补确认`,
          { messageId: item.messageId, recorded: item.digest, observed: digest });
      }
      // 代次字节必须先过核对：摘要坏就不是"已发布"，坏快照不补确认、水位不前进。
      let verified;
      try {
        verified = verifyGeneration(item.generation);
      } catch (error) {
        if (error?.code === MEMORY_PROJECTION.SNAPSHOT_MISSING) {
          delete journal.messages[item.messageId];
          unpublished.push({ messageId: item.messageId, generation: item.generation ?? null, reason: '代次文件不在盘上：退回未发布，由 projectBatch 重发而不是按 journal 冒充已同步' });
          continue;
        }
        writeJournal(journal);
        throw new MemoryProjectionFailure(MEMORY_PROJECTION.DIGEST,
          `对账失败：${item.messageId} 所在代次 ${item.generation} 未通过字节核对（${error?.code}）：坏快照不补确认，水位不前进`,
          { messageId: item.messageId, generation: item.generation ?? null, observed: error?.code });
      }
      const record = verified.records.find(entry => entry.messageId === item.messageId);
      if (!record || `${record.seq}\u0000${record.kind}\u0000${JSON.stringify(record.payload)}` !== `${row.seq}\u0000${row.kind}\u0000${row.payload_json}`) {
        throw new MemoryProjectionFailure(MEMORY_PROJECTION.DIGEST,
          `对账失败：代次 ${item.generation} 里 ${item.messageId} 的记录与库内字节不符：不补确认`,
          { messageId: item.messageId, generation: item.generation ?? null });
      }
      if (row.delivered_at !== null) alreadyDelivered.push(item.messageId);
      toConfirm.push(item);
    }

    let nextCursor = cursor.snapshotSeq;
    if (toConfirm.length) {
      const proposed = Math.max(prefixAfter(journal, toConfirm.map(item => item.messageId)), cursor.snapshotSeq);
      const confirmed = confirmDelivery(toConfirm.map(item => item.messageId), { baselineSeq: cursor.snapshotSeq, newCursor: proposed });
      nextCursor = confirmed.cursor;
      for (const item of toConfirm) journal.messages[item.messageId].confirmedAt = confirmed.updatedAt;
    }
    writeJournal(journal);
    return {
      reconciled: toConfirm.length,
      alreadyDelivered: alreadyDelivered.length,
      missing,
      unpublished,
      cursor: nextCursor,
      gapBelowCursor: gapBelowCursor(nextCursor),
    };
  };

  const drain = ({ maxRounds = 20, maxMessages = 50 } = {}) => {
    const rounds = [];
    for (let round = 0; round < maxRounds; round += 1) {
      const result = projectBatch({ maxMessages });
      rounds.push(result);
      if (result.projected === 0 && result.reconfirmed.length === 0) break;
      if (result.projected + result.reconfirmed.length < maxMessages) break;
    }
    return rounds;
  };

  const generationNames = () => {
    if (!fs.existsSync(scopeRoot)) return [];
    return fs.readdirSync(scopeRoot).filter(name => !name.startsWith('.')).sort();
  };

  // 读回一律严格逐代核对（没有"跳过核对"的口子：坏摘要只有在被拒时才算被发现）。
  const readProjection = ({ generation = null } = {}) => {
    const names = generationNames();
    const journal = readJournal();
    const pointer = journal.latest;
    if (generation !== null) {
      if (!names.includes(generation)) {
        throw new MemoryProjectionFailure(MEMORY_PROJECTION.SNAPSHOT_MISSING, `代次 ${generation} 不在盘上代次列表里：不按名字冒充存在`, { generation, generations: names });
      }
      const { manifest } = verifyGeneration(generation);
      return { generations: names, current: pointer?.generation ?? null, requested: generation, manifest, view: 'specified-generation' };
    }
    // 指针在、代次却不在盘上：这是"当前视图缺失"，不是"还没有记忆"，必须拒而不是静默报空。
    if (!pointer?.generation) return { generations: names, current: null, manifest: null, cumulative: null };
    if (!names.includes(pointer.generation)) {
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.SNAPSHOT_MISSING,
        `journal 指向的当前代次 ${pointer.generation} 不在盘上代次列表里：不按指针冒充存在的快照`, { pointer, generations: names });
    }
    const { manifest } = verifyGeneration(pointer.generation);
    // 默认视图 = 当前指针那一代（仅含本批事件）＋沿链解出的可读累积前缀。
    return { generations: names, current: pointer.generation, manifest, cumulative: cumulativeView({ journal }) };
  };

  // 状态读数用的降级披露：核对失败时仍交出"指针＋manifest 自称的内容"，并标明未核对，
  // 而不是让整个 status 不可用（水位与缺口还得能被运维看到）。
  const unverifiedProjectionSkeleton = journal => {
    const current = journal.latest?.generation ?? null;
    let manifest = null;
    const manifestFile = current ? path.join(generationDir(current), 'manifest.json') : null;
    if (manifestFile && fs.existsSync(manifestFile)) {
      try { manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); } catch { manifest = null; }
    }
    return { generations: generationNames(), current, manifest, cumulative: null, unverified: true };
  };

  // 门禁/对账前的一致性核验：整个可读前缀必须逐代核对，且覆盖本范围已应用的每条消息。
  const verifySnapshot = () => {
    const snapshot = readProjection({});
    const cumulative = snapshot.cumulative;
    const cursorSeq = loadCursor().snapshotSeq;
    if (!cumulative) {
      return { ok: true, empty: true, throughSeq: cursorSeq, generations: [], messages: [], missing: [], legacyTail: false, gapBelowCursor: gapBelowCursor(cursorSeq) };
    }
    if (!cumulative.complete) {
      const gap = cumulative.gapBelowCursor;
      const reason = cumulative.legacyTail ? '链尾是无 previousGeneration 字段的遗留代次，累积前缀无法回溯'
        : cumulative.missing.length ? `累积视图缺 ${cumulative.missing.map(item => item.messageId).join('、')}`
        : `水位 ${gap.cursor} 之下仍有 ${gap.count} 条本范围未应用消息（最低 seq=${gap.minSeq}）`;
      throw new MemoryProjectionFailure(MEMORY_PROJECTION.CHAIN_BROKEN,
        `可读累积前缀不完整：${reason}：不宣称 throughSeq=${cumulative.throughSeq} 已可用`,
        { throughSeq: cumulative.throughSeq, missing: cumulative.missing, gapBelowCursor: gap, legacyTail: cumulative.legacyTail });
    }
    return {
      ok: true,
      empty: false,
      throughSeq: cumulative.throughSeq,
      generations: cumulative.generations,
      messages: cumulative.messages,
      missing: cumulative.missing,
      legacyTail: cumulative.legacyTail,
      gapBelowCursor: cumulative.gapBelowCursor,
    };
  };

  const status = () => {
    const cursor = loadCursor();
    const journal = readJournal();
    const applied = appliedIds(journal);
    // 项目内事件水位：不取全局 MAX(events.seq)，否则别的项目写一条事件就会把本项目的 lag 永久抬高。
    const taskSeq = store.db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM events WHERE project_id = ?').get(projectId).s;
    const memorySeq = cursor.snapshotSeq;
    const rows = inScopeRows();
    // 两个事实分两个字段：本范围未消费 ≠ 全局未投递标记。折叠就会把别的 scope 投过的消息读成"本范围已同步"。
    const unapplied = rows.filter(row => !applied.has(row.message_id));
    const undeliveredGlobal = rows.filter(row => row.delivered_at === null).length;
    const pending = Object.values(journal.messages).filter(entry => !entry.confirmedAt).length;
    let cumulative = null;
    let snapshotError = null;
    let projection = null;
    try {
      const snapshot = readProjection({});
      cumulative = snapshot.cumulative;
      // status 只带身份级读数：正文本体走 port.query() 的累积视图，不在每次状态读数里复制一份内容。
      projection = { generations: snapshot.generations, current: snapshot.current, manifest: snapshot.manifest, view: snapshot.view ?? 'current' };
    } catch (error) {
      snapshotError = { code: error?.code ?? 'UNKNOWN', message: error?.message };
      projection = unverifiedProjectionSkeleton(journal);
      try { cumulative = journal.latest?.generation ? cumulativeView({ journal, cursor: memorySeq }) : null; } catch { cumulative = null; }
    }
    return {
      projectId,
      scope,
      cursorName,
      projectionVersion,
      taskSeq,
      memorySeq,
      lag: taskSeq - memorySeq,
      unapplied: unapplied.length,
      unappliedMessageIds: unapplied.map(row => row.message_id),
      undeliveredGlobal,
      applied: applied.size,
      pendingJournal: pending,
      journalConflicts: journal.conflicts.length,
      gapBelowCursor: gapBelowCursor(memorySeq),
      cumulative: cumulative ? {
        generations: cumulative.generations.length,
        messages: cumulative.messages.length,
        throughSeq: cumulative.throughSeq,
        complete: cumulative.complete,
        missing: cumulative.missing.length,
        legacyTail: cumulative.legacyTail,
      } : null,
      snapshotError,
      projection,
    };
  };

  return {
    projectId,
    scope,
    cursorName,
    filters,
    root,
    projectBatch,
    reconcile,
    drain,
    status,
    readProjection,
    verifyGeneration,
    verifySnapshot,
    cumulativeView,
    loadCursor,
    gapBelowCursor,
    generationNames,
    inScopeRows,
  };
}
