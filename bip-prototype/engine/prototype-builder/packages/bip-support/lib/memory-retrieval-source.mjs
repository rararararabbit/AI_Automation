// MemoryPort → 检索来源桥（managed-entry-launcher 8.4→14.5 返修后续项）。
// 依据 14.5 差距报告与 output/memory-retrieval-plan.json：把现有 MemoryPort 的"已验证片段/水位/provenance"
// 转换成 search-adapter 兼容的检索 source，只返回允许用途的数据；旧资料内容不产生执行授权。
//
// 信任与边界：
//   - 复用现有 createMemoryPort({projector})，不建第二库；port/投影仍是唯一权威，物化目录只是派生的只读索引缓存。
//   - authority 固定为 REFERENCE_MATERIAL（AUTHORITY_RANK 最低）——H01 assertMaterialCannotEscalate 禁把低权威
//     历史记忆升成执行/生产权威；permittedUse 仅研究/规范用途；grantsExecution 恒为 false。
//   - 跨项目、滞后（不完整记忆冒充当前）都在产出 source 之前具名拒；未接 memory（port 为空）返回 connected:false，
//     不影响本地检索。
//   - 不调用 ps、不写 RunStore、不改检索 policy/host/投影/冻结文件。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PERMITTED_USE_DEFAULT = Object.freeze(['RESEARCH', 'SPECIFICATION']);
const slug = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';

export class MemorySourceFailure extends Error {
  constructor(message, code = 'MEMORY_SOURCE_REFUSED') {
    super(message);
    this.name = 'MemorySourceFailure';
    this.code = code;
  }
}
const fail = (message, code) => { throw new MemorySourceFailure(message, code); };

// 从现有 MemoryPort 读已验证片段，转换为 search-adapter 兼容 source。
// port 为空 → { connected:false, source:null }（未接 memory，本地检索不受影响）。
export function createMemoryRetrievalSource({
  port,
  projectId,
  requiredThroughSeq = null,
  maxLag = 0,
  authority = 'REFERENCE_MATERIAL',
  permittedUse = PERMITTED_USE_DEFAULT,
  scope = ['memory'],
  sourceId = 'project-memory',
  root = null,
} = {}) {
  if (typeof projectId !== 'string' || !projectId.trim()) fail('必须给出目标项目 projectId', 'ARGUMENT_INVALID');
  // 历史资料恒为 REFERENCE_MATERIAL（AUTHORITY_RANK 最低）：禁升权，拒绝调用方传任何其他/更高权威。
  if (authority !== 'REFERENCE_MATERIAL') {
    fail(`memory 来源桥只承认为 REFERENCE_MATERIAL（旧资料最低权威，禁升权）；收到 ${JSON.stringify(authority)}：不得冒用更高权威`, 'AUTHORITY_ESCALATION_REFUSED');
  }
  const uses = (Array.isArray(permittedUse) ? permittedUse : [permittedUse]).map(String).filter(Boolean);
  if (!uses.length) fail('必须显式给出允许用途 permittedUse（空集合不构成放行）', 'ARGUMENT_INVALID');

  // 未接 memory：明确告知，不抛、不加 source。
  if (!port) return { connected: false, source: null, grantsExecution: false };

  // 跨项目：port 必须属于目标项目，绝不读他项目记忆。
  const status = port.status();
  if (status?.projectId !== projectId) {
    fail(`MemoryPort 属于项目 ${String(status?.projectId)}，请求项目 ${projectId}：不读其他项目的记忆`, 'CROSS_PROJECT');
  }
  // 滞后：不用滞后/不完整记忆冒充当前来源。
  const lag = Number(status?.lag ?? 0);
  if (Number.isFinite(maxLag) && lag > maxLag) {
    fail(`记忆滞后 lag=${lag} 超过允许 ${maxLag}：不用滞后记忆冒充当前来源`, 'MEMORY_LAG');
  }
  // 可选：要求 memory 到指定水位（滞后/不可核验 → 具名拒）。
  if (requiredThroughSeq !== null) {
    if (!Number.isInteger(requiredThroughSeq) || requiredThroughSeq < 0) fail('requiredThroughSeq 必须是非负整数', 'ARGUMENT_INVALID');
    try {
      port.requireThroughSeq(requiredThroughSeq, { action: 'retrieval-materialization', allowLag: false });
    } catch (error) {
      fail(`记忆未到要求水位 throughSeq=${requiredThroughSeq}：${String(error?.message ?? error)}`, error?.code ?? 'MEMORY_LAG');
    }
  }

  // 读已验证累积片段（port 为唯一权威）。
  let read;
  try {
    read = port.readRecords({ throughSeq: requiredThroughSeq ?? null });
  } catch (error) {
    fail(`无法从 MemoryPort 读取已验证片段：${String(error?.message ?? error)}`, error?.code ?? 'MEMORY_UNREADABLE');
  }
  const records = Array.isArray(read?.records) ? read.records : [];
  const complete = Boolean(read?.complete);

  // 物化到受控临时目录：派生只读索引缓存（非第二库）；每次调用从 port 重读，不跨调用缓存。
  // 物化目录只管理"本人创建的缓存"：root 仅作为父目录（默认系统临时目录），每次调用在其下新建独立子目录，
  // 因此新水位重建是全新物化，绝不复用/追加旧目录内容，也不会去清理或改写非本人创建的缓存。
  const parent = root ? path.resolve(root) : os.tmpdir();
  fs.mkdirSync(parent, { recursive: true });
  const materialRoot = fs.mkdtempSync(path.join(parent, 'yd-mem-src-'));
  const provenanceHeader = record => [
    '# 项目记忆片段（历史参考，不构成执行授权）',
    '',
    '- provenance: memory-port',
    `- seq: ${record.seq}`,
    `- kind: ${record.kind}`,
    `- messageId: ${record.messageId}`,
    `- attemptId: ${record.attemptId ?? 'null'}`,
    `- generation: ${record.generation ?? 'null'}`,
    `- payloadSha256: ${record.payloadSha256}`,
    `- authority: ${authority}`,
    `- permittedUse: ${uses.join(',')}`,
    '- grantsExecution: false',
    '',
  ].join('\n');
  records.forEach((record, index) => {
    const name = `${String(record.seq).padStart(12, '0')}-${slug(record.messageId || record.kind || index)}.md`;
    const body = typeof record.payload === 'string' ? record.payload : JSON.stringify(record.payload ?? {}, null, 2);
    fs.writeFileSync(path.join(materialRoot, name), `${provenanceHeader(record)}${body}\n`, { mode: 0o600 });
  });

  const source = {
    id: sourceId,
    kind: 'markdown',
    root: materialRoot,
    authority,
    project: projectId,
    scope: [...scope],
    permittedUse: [...uses],
  };
  return {
    connected: true,
    source,
    authority,
    permittedUse: [...uses],
    grantsExecution: false,
    watermark: { taskSeq: status?.taskSeq ?? null, memorySeq: status?.memorySeq ?? null, lag },
    throughSeq: read?.throughSeq ?? null,
    verified: complete,
    incompleteReason: complete ? null : `投影累积尚未完整（records=${records.length}）：不谎报全量已验证，承重前看 verified/incompleteReason`,
    fragmentCount: records.length,
    root: materialRoot,
  };
}
