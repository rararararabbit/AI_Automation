// 候选预览注册描述符（不可变）构造与资源读取验证 —— 11.1 第二段基础（返修）。
// 只做 descriptor 绑定与只读验证：无监听、无业务写入、不触碰任何持久注册/实例生命周期。
// 四项返修：
//   1) resources 深冻结：每个 { sha256 } 记录也 Object.freeze，调用方不得改期望摘要；
//   2) manifest 单载荷：只信 manifestBytes（或 manifestPath）同一份字节——摘要由该字节算出、正文由该字节解析，
//      不接受 manifestBody 与 manifestSha256 两份独立载荷，杜绝"空 files＋真实摘要"骗过 verify；
//   3) verify 必须核查 manifest：未提供 manifest 路径时 ok=false 且 manifest='UNVERIFIED'（明确不可用），不省略通过；
//   4) revision 对齐 RunStore 正整数契约（INTEGER NOT NULL）：必须正整数，字符串/0/负数/小数均拒，不用 String 转换绕过。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const PREVIEW_REGISTRY_SCHEMA = 'yondesign.preview-registry/v1';
export const HEX64 = /^[0-9a-f]{64}$/;
// 实际现行交付清单 schema（对应 packs/yondesign/lib/production.mjs 的 DELIVERY_SCHEMA 现行值）。
// 只认现行版本：历史/未知版本给出具名 SCHEMA_UNSUPPORTED，不做猜测别名解析。
export const SUPPORTED_DELIVERY_SCHEMAS = Object.freeze(['yondesign.delivery/v5']);

export class PreviewRegistryFailure extends Error {
  constructor(code, message, detail = null) {
    super(message);
    this.name = 'PreviewRegistryFailure';
    this.code = code;
    this.detail = detail;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

// 绑定时刻对 manifest 原文字节的摘要：同路径换任何内容（含只改 header）都会使摘要变化，不能靠同路径认领。
export function manifestDigest(manifestBytes) {
  return sha256(manifestBytes);
}

// 候选根必须是真实目录且不是符号链接：否则 --root 与真实读取的目录可以是两处。
// 返回 realpath 归一后的根；非法时抛 PreviewRegistryFailure（ROOT_INVALID），不自行退出。
export function resolveRoot(rootPath) {
  if (!fs.existsSync(rootPath) || !fs.lstatSync(rootPath).isDirectory() || fs.lstatSync(rootPath).isSymbolicLink()) {
    throw new PreviewRegistryFailure('ROOT_INVALID', `候选根必须是真实目录且不是符号链接：${rootPath}`);
  }
  return fs.realpathSync(rootPath);
}

// 从真实 manifest 构造资源映射：消费 manifest.files 对象（路径 → { sha256 }）。
// 路径必须为候选根内相对路径：绝对路径或 .. 会让"登记的都在盘上"变成一句空话。
// 现有真实清单若 files 不是对象（如仓库 fixture 的数组形状），给出具名 MANIFEST_INVALID，不静默接受。
export function resourceMapFromManifest(manifestBody, { root } = {}) {
  const files = manifestBody && typeof manifestBody === 'object' ? manifestBody.files : null;
  if (!files || typeof files !== 'object' || Array.isArray(files)) {
    throw new PreviewRegistryFailure('MANIFEST_INVALID', '清单的 files 必须是对象（路径 → { sha256 }）');
  }
  const resources = new Map();
  for (const [name, record] of Object.entries(files)) {
    if (path.isAbsolute(name) || name.split('/').includes('..')) {
      throw new PreviewRegistryFailure('MANIFEST_PATH_INVALID', `清单登记的路径越出候选根：${name}`);
    }
    const digest = record && typeof record === 'object' ? record.sha256 : undefined;
    if (typeof digest !== 'string' || !HEX64.test(digest)) {
      throw new PreviewRegistryFailure('MANIFEST_INVALID', `清单为 ${name} 登记的摘要不合法：${digest}`);
    }
    resources.set(name, { sha256: digest });
  }
  return resources;
}

// 身份校验：project/task/candidate 非空字符串；revision 必须为正整数（RunStore INTEGER 契约）。
function assertIdentity({ project, task, revision, candidate }) {
  for (const [name, value] of Object.entries({ project, task, candidate })) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new PreviewRegistryFailure('IDENTITY_INVALID', `候选身份 ${name} 必须是非空字符串`);
    }
  }
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision <= 0) {
    throw new PreviewRegistryFailure('IDENTITY_INVALID', `候选身份 revision 必须是对齐 RunStore 的正整数（INTEGER NOT NULL），收到：${JSON.stringify(revision)}`);
  }
}

// 构造不可变候选预览注册描述符：manifest 必须来自同一份字节（manifestBytes 或 manifestPath），
// 摘要由该字节算出、正文由该字节解析，不信任两份独立载荷。返回深冻结对象；不写任何盘上状态。
export function buildCandidateDescriptor({ project, task, revision, candidate, manifestBytes, manifestPath, root }) {
  assertIdentity({ project, task, revision, candidate });
  let bytes;
  if (manifestBytes !== undefined) {
    bytes = Buffer.isBuffer(manifestBytes) ? manifestBytes : Buffer.from(String(manifestBytes));
  } else if (manifestPath !== undefined && manifestPath !== null) {
    if (!fs.existsSync(manifestPath)) throw new PreviewRegistryFailure('MANIFEST_MISSING', `清单文件缺失：${manifestPath}`);
    bytes = fs.readFileSync(manifestPath);
  } else {
    throw new PreviewRegistryFailure('MANIFEST_INVALID', '构造必须提供 manifest 正文（manifestBytes 或 manifestPath），不能只传摘要');
  }
  let manifestBody;
  try {
    manifestBody = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    throw new PreviewRegistryFailure('MANIFEST_INVALID', `manifest 不是合法 JSON：${error.message}`);
  }
  // 版本识别：只认实际现行交付 schema；历史/未知版本具名拒绝，不做猜测别名解析。
  const schemaVersion = manifestBody && typeof manifestBody === 'object' ? manifestBody.schemaVersion : undefined;
  if (typeof schemaVersion !== 'string' || !SUPPORTED_DELIVERY_SCHEMAS.includes(schemaVersion)) {
    throw new PreviewRegistryFailure('SCHEMA_UNSUPPORTED', `不支持的交付清单版本：${JSON.stringify(schemaVersion ?? null)}（现行支持：${SUPPORTED_DELIVERY_SCHEMAS.join('、')}）`);
  }
  const digest = manifestDigest(bytes);
  const realRoot = resolveRoot(root);
  const resources = resourceMapFromManifest(manifestBody, { root: realRoot });
  // 深冻结：顶层与每个 { sha256 } 记录都不可改写。
  const frozenResources = Object.freeze(Object.fromEntries(
    [...resources].map(([name, record]) => [name, Object.freeze({ sha256: record.sha256 })]),
  ));
  return Object.freeze({
    schema: PREVIEW_REGISTRY_SCHEMA,
    identity: Object.freeze({ project, task, revision, candidate }),
    manifest: Object.freeze({ sha256: digest, fileCount: resources.size }),
    root: realRoot,
    resources: frozenResources,
  });
}

// 资源读取验证：按 descriptor 绑定的 manifest 摘要与资源摘要核对盘上真实字节。
// manifest 核查不可省略：未提供 manifestPath 时 ok=false 且 manifest='UNVERIFIED'（明确不可用），不省略通过。
// 换 manifest（同路径含只改 header）→ manifest='MANIFEST_CHANGED'；资源字节与绑定不符 → changed 列名；
// 缺文件 → missing；符号链接/越界/读失败 → errors（具名 code）。全部结论来自盘上真实字节（不 mock）。
export function verifyCandidateResources(descriptor, { manifestPath } = {}) {
  let manifest;
  if (manifestPath === undefined || manifestPath === null) {
    manifest = 'UNVERIFIED';
  } else {
    if (!fs.existsSync(manifestPath)) {
      throw new PreviewRegistryFailure('MANIFEST_MISSING', `清单文件缺失：${manifestPath}`);
    }
    manifest = sha256(fs.readFileSync(manifestPath)) === descriptor.manifest.sha256 ? 'UNCHANGED' : 'MANIFEST_CHANGED';
  }
  const changed = [];
  const missing = [];
  const errors = [];
  for (const [name, expected] of Object.entries(descriptor.resources)) {
    const wanted = path.normalize(path.join(descriptor.root, name));
    if (!wanted.startsWith(descriptor.root + path.sep)) {
      errors.push({ name, code: 'OUT_OF_ROOT', message: '资源路径越出候选根' });
      continue;
    }
    try {
      if (!fs.existsSync(wanted)) {
        missing.push(name);
        continue;
      }
      const stat = fs.lstatSync(wanted);
      if (stat.isSymbolicLink()) {
        errors.push({ name, code: 'SYMLINK_NOT_ALLOWED', message: '交付内不允许符号链接' });
        continue;
      }
      if (!stat.isFile()) {
        errors.push({ name, code: 'RESOURCE_NOT_FILE', message: '登记的资源不是文件' });
        continue;
      }
      const real = fs.realpathSync(wanted);
      if (!real.startsWith(descriptor.root + path.sep)) {
        errors.push({ name, code: 'OUT_OF_ROOT', message: '资源 realpath 越出候选根' });
        continue;
      }
      const digest = sha256(fs.readFileSync(real));
      if (digest !== expected.sha256) changed.push(name);
    } catch (error) {
      errors.push({ name, code: 'READ_FAILED', message: String(error.message ?? error) });
    }
  }
  const ok = manifest === 'UNCHANGED' && changed.length === 0 && missing.length === 0 && errors.length === 0;
  return { ok, manifest, changed, missing, errors };
}
