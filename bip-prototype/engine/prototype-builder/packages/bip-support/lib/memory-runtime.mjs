import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, distributionTrees, assertDataRootOutsideDistribution } from '../../core/src/task-runtime/store.mjs';
import { createMemoryProjector } from './memory-projector.mjs';
import { createMemoryPort } from './memory-port.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

export function runMemoryRuntime(command, args) {
  const allowed = command === 'read' ? ['root', 'store', 'project', 'through-seq'] : ['root', 'store', 'project'];
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i]?.slice(2), value = args[i + 1];
    if (!args[i]?.startsWith('--') || !allowed.includes(key) || key in options || !value || value.startsWith('--')) fail('ARGUMENT_INVALID', '选项未知、重复或缺值');
    options[key] = value;
  }
  for (const key of ['root', 'store', 'project']) if (!options[key]) fail('ARGUMENT_INVALID', `缺 --${key}`);
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,120}$/.test(options.project)) fail('ARGUMENT_INVALID', '项目标识格式不合法');
  const throughSeq = options['through-seq'] === undefined ? null : Number(options['through-seq']);
  if (throughSeq !== null && (!/^\d+$/.test(options['through-seq']) || !Number.isSafeInteger(throughSeq))) fail('ARGUMENT_INVALID', 'through-seq 必须是非负安全整数');
  const storeFile = path.resolve(options.store), memoryRoot = path.resolve(options.root);
  const protectedRoots = distributionTrees(root);
  assertDataRootOutsideDistribution({ file: path.join(memoryRoot, 'projection.json'), protectedRoots });
  if (!fs.existsSync(storeFile)) fail('STORE_MISSING', 'RunStore 不存在；此入口不创建任务库');
  const store = openStore({ file: storeFile, protectedRoots, requireMigrated: true });
  try {
    if (!store.db.prepare('SELECT 1 FROM projects WHERE project_id = ?').get(options.project)) fail('PROJECT_MISSING', '项目不在 RunStore 中');
    const projector = createMemoryProjector({ store, memoryRoot, projectId: options.project });
    const port = createMemoryPort({ projector });
    if (command === 'status') return { source: 'run-store', ...port.status() };
    if (command === 'read') return { source: 'run-store', projectId: options.project, ...port.readRecords({ throughSeq }) };
    return synchronizeMemory({ projector, port, storeFile });
  } finally {
    store.close();
  }
}

// CLI和可信宿主共享同一发布锁，不另建一套同步协议。
export function synchronizeMemory({ projector, port, storeFile }) {
  const memoryRoot = projector.root;
  let lock = null;
  try {
    // 同一发布根只容许一个 CLI 同步进程；异常残锁不按年龄自动夺取。
    fs.mkdirSync(memoryRoot, { recursive: true });
    const lockPath = path.join(memoryRoot, '.runtime-sync-lock');
    try { fs.mkdirSync(lockPath); } catch (error) {
      if (error.code === 'EEXIST') fail('MEMORY_SYNC_BUSY', '已有同步锁；保留现有发布，核实持有者后再处理');
      throw error;
    }
    lock = lockPath;
    fs.writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, projectId: projector.projectId, store: storeFile }));
    const recovery = projector.reconcile();
    const rounds = projector.drain();
    const status = port.status();
    return { source: 'run-store', projectId: projector.projectId, recovery, rounds,
      complete: status.unapplied === 0 && status.lag === 0 && status.pendingJournal === 0
        && status.journalConflicts === 0 && !status.snapshotError && status.gapBelowCursor.count === 0,
      status };
  } finally {
    if (lock) { fs.unlinkSync(path.join(lock, 'owner.json')); fs.rmdirSync(lock); }
  }
}
