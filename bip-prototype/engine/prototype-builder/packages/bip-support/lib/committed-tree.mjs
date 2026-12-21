// 发行报告的信任根（本地可完成的那一半）：把"这堆字节属于哪个提交、哪个树对象"写成可对号的事实。
//
// 为什么单独一个模块：verifier 与 build 两侧如果各算各的，就会出现"报告说已核对、其实是两份自证"。
// 这里只做仓库内可核验的事——磁盘字节 vs HEAD 已提交的 blob OID，以及树 OID 本身可读；
// 它证明的是"与提交一致"，不是"这个提交值得信任"。后者需要目录外的根（受保护分支、签名、外部时间戳），
// 没有那一样时报告必须写 authenticated:false，不许把 git 一致性念成独立可信。
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

// 中文与带空格的路径在 git 默认配置下会被引用成 `\344\270\255…`，那样列出来的名字和档案里的名字对不上，
// 对账就会把完好无损的文件报成"未跟踪"。所有调用都关掉路径引用，两侧才是同一串名字。
const git = (root, args, input) => execFileSync('git', ['-C', root, '-c', 'core.quotePath=false', ...args], { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });

export function hasRepository(root) {
  try { return git(root, ['rev-parse', '--is-inside-work-tree']).trim() === 'true'; } catch { return false; }
}

export function commitOid(root) {
  try { return git(root, ['rev-parse', 'HEAD']).trim() || null; } catch { return null; }
}

// 树 OID 是关键：commit 只说"哪一次提交"，树说"这一批字节整体是哪一份快照"。
// 有人事后改写工作树不改提交时，树 OID 与 disk 上的 blob 对照会立刻露馅。
export function treeOid(root, revision = 'HEAD') {
  try { return git(root, ['rev-parse', `${revision}^{tree}`]).trim() || null; } catch { return null; }
}

export function treeIsReadable(root, oid) {
  if (!oid) return false;
  try { return git(root, ['cat-file', '-t', oid]).trim() === 'tree'; } catch { return false; }
}

// HEAD 的树，不是索引：`git ls-files -s` 读的是暂存区，"改了但还没 add"能躲过去，而"add 了但没提交"
// 会伪装成已提交（评审实测过：staged 的篡改被报成 matches:true，同时报告还指着那个没变的 commit）。
// 所以这里取 `git ls-tree -r HEAD`，磁盘侧的 blob 直接按 git 的算法算，不再起第二个进程。
export function committedBlobs(root, files) {
  if (!files.length || !hasRepository(root)) return { tracked: new Map(), disk: new Map() };
  let listing = '';
  try { listing = git(root, ['ls-tree', '-r', 'HEAD', '--', ...files]); } catch { return { tracked: new Map(), disk: new Map() }; }
  const tracked = new Map();
  for (const line of listing.split('\n').filter(Boolean)) {
    // `<mode> blob <oid>\t<path>`
    const match = /^(\d{6}) blob ([0-9a-f]{40})\t(.*)$/.exec(line);
    if (!match) continue;
    tracked.set(match[3], { mode: match[1], oid: match[2] });
  }
  const disk = new Map();
  for (const file of tracked.keys()) {
    const absolute = path.join(root, file);
    let content = null;
    try { content = fs.readFileSync(absolute); } catch { content = null; }
    // 读不到就记成 null：让"文件被删了"变成一次不匹配，而不是让整批对账崩掉。
    disk.set(file, content === null ? null : gitBlobOid(content));
  }
  return { tracked, disk };
}

// 报告要能被人独立读回来核：给他一份"哪些文件与提交不一致"的清单，而不是只给一个 PASS 字样。
export function compareWithCommit(root, files) {
  const { tracked, disk } = committedBlobs(root, files);
  const untracked = files.filter(file => !tracked.has(file));
  const missing = [...tracked.keys()].filter(file => disk.get(file) === null);
  const mismatched = [...tracked.keys()].filter(file => disk.get(file) !== null && disk.get(file) !== tracked.get(file).oid);
  return {
    repository: hasRepository(root),
    commit: commitOid(root),
    tree: treeOid(root),
    treeReadable: treeIsReadable(root, treeOid(root)),
    checked: tracked.size,
    untracked,
    missing,
    mismatched,
    matches: tracked.size > 0 && mismatched.length === 0 && untracked.length === 0 && missing.length === 0,
    trustLimit: '这只证明磁盘字节等于该提交里的 blob，属于目录内一致性；把该提交搬到机器之外的根（受保护分支／签名／外部时间戳）没有接入时，authenticated 必须为 false',
    authenticated: false,
  };
}

export const relativeTo = (root, file) => path.relative(root, file).split(path.sep).join('/');

// 报告行由这里产出，不由调用方手抄：交叉复核 F98/XR-02 实测过两份"自己说的"——
// 一行把 trustLimit 改名成 limit，另一行的 method 还在描述已经被换掉的两次子进程实现。
// 字段名与方法文本只有一个来源，改实现时报告行跟着变，才不会出现"代码做 A、证据写着 B"。
export const COMMIT_IDENTITY_METHOD = '一次 git ls-tree -r HEAD 取该提交里每个文件的 blob OID，磁盘字节在本进程内按 git 的算法（sha1("blob <长度>\\0"+内容)）重算后逐一对账，不再起第二个子进程';

export function checkoutIdentityRow(committed) {
  return {
    basis: 'git ls-tree -r HEAD（提交树，不是暂存区）',
    checked: committed.checked,
    untracked: committed.untracked.slice(0, 5), untrackedCount: committed.untracked.length,
    missing: committed.missing.slice(0, 5), missingCount: committed.missing.length,
    mismatched: committed.mismatched.slice(0, 5), mismatchedCount: committed.mismatched.length,
    method: COMMIT_IDENTITY_METHOD,
    authenticated: committed.authenticated,
    trustLimit: committed.trustLimit,
  };
}

// git 的 blob OID = sha1("blob <字节数>\NUL" + 内容)。能自己算，才能拿"档案里的字节"去和提交对，
// 而不是只拿磁盘上的工作树对——工作树对了不代表发出去的那份 zip 对。
export function gitBlobOid(content) {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
  const hash = crypto.createHash('sha1');
  hash.update(`blob ${buffer.length}\0`, 'utf8');
  hash.update(buffer);
  return hash.digest('hex');
}

// 档案侧对账：entries 是 [{ name, content }]，来自 archive 自己的解码结果。
// 与 compareWithCommit 的差别不是"少一项"：档案里没有"磁盘读不到"这一类，条目要么在提交树里、要么不在；
// 所以要报的是 untracked（档案带了提交里没有的名字）与 mismatched（同名但字节不同）两种失配。
export function compareEntriesWithCommit(root, entries) {
  const names = entries.map(entry => entry.name);
  const { tracked } = committedBlobs(root, names);
  const untracked = names.filter(name => !tracked.has(name));
  const mismatched = [];
  for (const entry of entries) {
    const committed = tracked.get(entry.name);
    if (!committed) continue;
    const observed = gitBlobOid(entry.content);
    if (observed !== committed.oid) mismatched.push({ name: entry.name, archiveBlob: observed, committedBlob: committed.oid });
  }
  return {
    repository: hasRepository(root),
    commit: commitOid(root),
    tree: treeOid(root),
    checked: tracked.size,
    untracked,
    mismatched,
    matches: entries.length > 0 && tracked.size === entries.length && mismatched.length === 0 && untracked.length === 0,
    trustLimit: '档案字节与该提交里的 blob 一致，仍属目录内可复核的一致性；没有机器外的根时不构成独立可信',
    authenticated: false,
  };
}
