// 原型构建师的新身份只写 prototype-builder；旧身份仅在这里
// 显式兼容读取，并留下“走了兼容入口”的痕迹，不能让旧名散回正常文档或让缺失折成默认值。
// 历史证据逐字节不改，靠本模块承接。
import fs from 'node:fs';
import path from 'node:path';
import { LEGACY_STATE_DIRS, PRODUCT_PROTOCOL_PREFIX, PRODUCT_STATE_DIR, stateDirectoryCandidates } from './product-identity.mjs';

// Core's Pack schemas are an established internal protocol. Their migration is
// independently versioned, so retain this value while BIP-facing receipts use
// BIP_PROTOCOL_PREFIX. Changing it here would make every installed v1 manifest
// unreadable before the compat reader can run.
export const PROTOCOL_PREFIX = 'yondesign.';
export const BIP_PROTOCOL_PREFIX = PRODUCT_PROTOCOL_PREFIX;
export const LEGACY_PROTOCOL_PREFIX = 'smartbuilder.';
// 当前包主名从产品名 YonWork 改为 YonDesign 后，协议 id 里不再带产品词；
// 改名过程中先后存在过的两种旧形状都要能承接：`smartbuilder.yonwork-x/v1` 与 `yondesign.yonwork-x/v1`。
export const LEGACY_PROTOCOL_PRODUCT_TOKEN = 'yonwork-';

// 旧协议 id 升成新主名；不是旧前缀的值原样返回，绝不"顺手规范化"别的东西。
// 命中要记账：C04 的口径是"能读"与"能解释走了哪条兼容入口"必须同时成立。
export function upgradeProtocolId(value) {
  if (typeof value !== 'string') return value;
  let upgraded = value;
  if (upgraded.startsWith('bip-prototype-builder.')) upgraded = PRODUCT_PROTOCOL_PREFIX + upgraded.slice('bip-prototype-builder.'.length);
  if (upgraded.startsWith(LEGACY_PROTOCOL_PREFIX)) upgraded = `${PROTOCOL_PREFIX}${upgraded.slice(LEGACY_PROTOCOL_PREFIX.length)}`;
  if (upgraded.startsWith(`${PROTOCOL_PREFIX}${LEGACY_PROTOCOL_PRODUCT_TOKEN}`)) {
    upgraded = `${PROTOCOL_PREFIX}${upgraded.slice(PROTOCOL_PREFIX.length + LEGACY_PROTOCOL_PRODUCT_TOKEN.length)}`;
  }
  if (upgraded !== value) recordAdoptedProtocol(value, upgraded);
  return upgraded;
}

export const legacyCompat = { adoptedManifests: [], adoptedProtocols: [], adoptedEnvironment: [] };

function recordAdoptedProtocol(before, after) {
  if (!legacyCompat.adoptedProtocols.some(row => row.before === before)) {
    legacyCompat.adoptedProtocols.push({ before, after });
  }
}

// 兼容命中的可读汇总：只含名字与旧新映射，不含任何路径值或环境变量值。
export function legacyCompatSummary() {
  return {
    used: legacyCompat.adoptedManifests.length + legacyCompat.adoptedProtocols.length + legacyCompat.adoptedEnvironment.length > 0,
    manifests: legacyCompat.adoptedManifests.map(row => ({ name: row.name, legacyName: row.legacyName })),
    protocols: legacyCompat.adoptedProtocols.map(row => ({ before: row.before, after: row.after })),
    environment: legacyCompat.adoptedEnvironment.map(row => ({ current: row.current, legacy: row.legacy })),
  };
}

// 深一层升 schemaVersion：兼容读取点在"读入外部 JSON"这一层，而不是在每个比较点。
// 旧包标识：当前 Pack 主名从产品名 yonwork 改为 yondesign（2026-10-20），
// 改名前写下的计划/证据里 packId 与 routingPackId 是旧值。字节核验在前、内存升名在后，摘要仍取原始文件字节。
export const LEGACY_PACK_IDS = { yondesign: 'yonwork' };

export function upgradePackId(value) {
  if (typeof value !== 'string') return value;
  const current = Object.keys(LEGACY_PACK_IDS).find(id => LEGACY_PACK_IDS[id] === value);
  if (!current) return value;
  if (!legacyCompat.adoptedProtocols.some(row => row.before === `packId:${value}`)) legacyCompat.adoptedProtocols.push({ before: `packId:${value}`, after: `packId:${current}` });
  return current;
}

export function upgradeSchemaIds(payload, seen = []) {
  if (Array.isArray(payload)) { for (const item of payload) upgradeSchemaIds(item, seen); return payload; }
  if (payload && typeof payload === 'object') {
    if (typeof payload.schemaVersion === 'string') {
      const upgraded = upgradeProtocolId(payload.schemaVersion);
      if (upgraded !== payload.schemaVersion) { seen.push({ before: payload.schemaVersion, after: upgraded }); payload.schemaVersion = upgraded; }
    }
    for (const field of ['packId', 'routingPackId']) {
      if (typeof payload[field] === 'string') {
        const upgraded = upgradePackId(payload[field]);
        if (upgraded !== payload[field]) { seen.push({ before: `${field}:${payload[field]}`, after: `${field}:${upgraded}` }); payload[field] = upgraded; }
      }
    }
    for (const value of Object.values(payload)) upgradeSchemaIds(value, seen);
  }
  return payload;
}

export const readLegacyCompatJson = file => upgradeSchemaIds(JSON.parse(fs.readFileSync(file, 'utf8')));

// 清单文件名：目录里同时存在两种时以新名为准；只有旧名时按兼容读取并回报，不做"猜"。
export const LEGACY_MANIFEST_FILES = {
  'yondesign-pack.json': 'smartbuilder-pack.json',
  'yondesign-artefact.json': 'smartbuilder-artefact.json',
  'yondesign-install.json': 'smartbuilder-install.json',
  'yondesign.lock.json': 'smartbuilder.lock.json',
};

// 主名常量：读取方（Core registry 与 Pack SDK）共用一份，兼容范围不由两处各自发明。
export const PACK_MANIFEST_FILE = 'yondesign-pack.json';
export const ARTEFACT_MANIFEST_FILE = 'yondesign-artefact.json';

export function resolveManifestFile(directory, name) {
  const preferred = path.join(directory, name);
  if (fs.existsSync(preferred)) return { directory, name, file: preferred, legacy: false };
  const legacy = LEGACY_MANIFEST_FILES[name];
  if (legacy) {
    const legacyFile = path.join(directory, legacy);
    if (fs.existsSync(legacyFile)) return { directory, name, file: legacyFile, legacy: true, legacyName: legacy };
  }
  return { directory, name, file: preferred, legacy: false, missing: true };
}

// 目录发现用：新名或旧名任一存在都算"这里有一个 Pack"，具体读哪一份仍由 resolveManifestFile 定。
export function hasManifestFile(directory, name) {
  if (fs.existsSync(path.join(directory, name))) return true;
  const legacy = LEGACY_MANIFEST_FILES[name];
  return legacy ? fs.existsSync(path.join(directory, legacy)) : false;
}

// 兼容入口的命中记录统一在第 20 行的 legacyCompat；这里只保留写入器。

// 记账一次兼容读取（只在真命中旧名时记），并去重：同一目录同一旧名不重复计。
export function recordAdoptedManifest(directory, located) {
  if (!located?.legacy) return legacyCompat.adoptedManifests;
  const key = `${directory}|${located.legacyName}`;
  if (!legacyCompat.adoptedManifests.some(row => row.key === key)) {
    legacyCompat.adoptedManifests.push({ key, directory, name: located.name, legacyName: located.legacyName });
  }
  return legacyCompat.adoptedManifests;
}

// 环境变量：新名优先，旧名只在"新名没设"时读，并把命中的别名回报出来（供 doctor/证据留痕）。
// 值本身永不被本模块打印或写入证据件。
export const HISTORIC_ENV_ALIASES = {
  YONDESIGN_PACKAGES_ROOT: 'SMARTBUILDER_PACKAGES_ROOT',
  YONDESIGN_BASELINE: 'SMARTBUILDER_BASELINE',
  YONDESIGN_TEST_MODULES: 'SMARTBUILDER_TEST_MODULES',
  YONDESIGN_MOBILE_LAB: 'SMARTBUILDER_MOBILE_LAB',
  YONDESIGN_OUTPUT: 'SMARTBUILDER_OUTPUT',
  YONDESIGN_BASELINE_REGISTER: 'SMARTBUILDER_BASELINE_REGISTER',
  YONDESIGN_PYTHON: 'SMARTBUILDER_PYTHON',
  YONDESIGN_YONWORK_MATERIAL: 'SMARTBUILDER_YONWORK_MATERIAL',
  YONDESIGN_RUNTIME_ROOT: 'SMARTBUILDER_RUNTIME_ROOT',
  YONDESIGN_PILOT_REAL_DUAL_RUN: 'SMARTBUILDER_PILOT_REAL_DUAL_RUN',
  YONDESIGN_BIP_SUPPORT: 'SMARTBUILDER_BIP_SUPPORT',
  YONDESIGN_OFFLINE: 'SMARTBUILDER_OFFLINE',
  YONDESIGN_PACKS_DIR: 'SMARTBUILDER_PACKS_DIR',
  YONDESIGN_DIAGRAM_RUNTIME: 'SMARTBUILDER_DIAGRAM_RUNTIME',
  YONDESIGN_DIAGRAM_LIVE: 'SMARTBUILDER_DIAGRAM_LIVE',
  YONDESIGN_BASELINE_REPORT: 'SMARTBUILDER_BASELINE_REPORT',
  YONDESIGN_REFERENCE_MODULES: 'SMARTBUILDER_REFERENCE_MODULES',
  YONDESIGN_CSS_CACHE: 'SMARTBUILDER_CSS_CACHE',
  YONDESIGN_ACCEPTANCE_HOME: 'SMARTBUILDER_ACCEPTANCE_HOME',
  YONDESIGN_MOBILE_PRECOMPILED_CACHE: 'SMARTBUILDER_MOBILE_PRECOMPILED_CACHE',
};

export const LEGACY_ENV_ALIASES = {
  BIP_PROTOTYPE_BUILDER_PACKAGES_ROOT: 'YONDESIGN_PACKAGES_ROOT',
  BIP_PROTOTYPE_BUILDER_BASELINE: 'YONDESIGN_BASELINE',
  BIP_PROTOTYPE_BUILDER_TEST_MODULES: 'YONDESIGN_TEST_MODULES',
  BIP_PROTOTYPE_BUILDER_MOBILE_LAB: 'YONDESIGN_MOBILE_LAB',
  BIP_PROTOTYPE_BUILDER_OUTPUT: 'YONDESIGN_OUTPUT',
  BIP_PROTOTYPE_BUILDER_BASELINE_REGISTER: 'YONDESIGN_BASELINE_REGISTER',
  BIP_PROTOTYPE_BUILDER_PYTHON: 'YONDESIGN_PYTHON',
  BIP_PROTOTYPE_BUILDER_YONWORK_MATERIAL: 'YONDESIGN_YONWORK_MATERIAL',
  BIP_PROTOTYPE_BUILDER_RUNTIME_ROOT: 'YONDESIGN_RUNTIME_ROOT',
  BIP_PROTOTYPE_BUILDER_PILOT_REAL_DUAL_RUN: 'YONDESIGN_PILOT_REAL_DUAL_RUN',
  BIP_PROTOTYPE_BUILDER_BIP_SUPPORT: 'YONDESIGN_BIP_SUPPORT',
  BIP_PROTOTYPE_BUILDER_OFFLINE: 'YONDESIGN_OFFLINE',
  BIP_PROTOTYPE_BUILDER_MEMORY_VIEWS: 'YONDESIGN_MEMORY_VIEWS',
  BIP_PROTOTYPE_BUILDER_PACKS_DIR: 'YONDESIGN_PACKS_DIR',
  BIP_PROTOTYPE_BUILDER_DIAGRAM_RUNTIME: 'YONDESIGN_DIAGRAM_RUNTIME',
  BIP_PROTOTYPE_BUILDER_DIAGRAM_LIVE: 'YONDESIGN_DIAGRAM_LIVE',
  BIP_PROTOTYPE_BUILDER_BASELINE_REPORT: 'YONDESIGN_BASELINE_REPORT',
  BIP_PROTOTYPE_BUILDER_REFERENCE_MODULES: 'YONDESIGN_REFERENCE_MODULES',
  BIP_PROTOTYPE_BUILDER_CSS_CACHE: 'YONDESIGN_CSS_CACHE',
  BIP_PROTOTYPE_BUILDER_ACCEPTANCE_HOME: 'YONDESIGN_ACCEPTANCE_HOME',
  BIP_PROTOTYPE_BUILDER_MOBILE_PRECOMPILED_CACHE: 'YONDESIGN_MOBILE_PRECOMPILED_CACHE',
  YD_YONWORK_CHROME: 'SB_YONWORK_CHROME',
  YD_YONWORK_ZIP: 'SB_YONWORK_ZIP',
  YD_YONWORK_NPM_REGISTRY: 'SB_YONWORK_NPM_REGISTRY',
  YD_YONWORK_NPM_OFFLINE: 'SB_YONWORK_NPM_OFFLINE',
  YD_YONWORK_REFERENCE_DEMO_FILE: 'SB_YONWORK_REFERENCE_DEMO_FILE',
  YD_YONWORK_WITNESS_OUT: 'SB_YONWORK_WITNESS_OUT',
  YD_PREVIEW_SHAPE: 'SB_PREVIEW_SHAPE',
  YD_OUT: 'SB_OUT',
  YD_CI_CANDIDATE: 'SB_CI_CANDIDATE',
  YD_CI_FAILURE_ARTIFACTS: 'SB_CI_FAILURE_ARTIFACTS',
  YD_BROWSER_PROFILE: 'SB_BROWSER_PROFILE',
  YD_CASE: 'SB_CASE',
  YD_PROBE_EVENTS: 'SB_PROBE_EVENTS',
  YD_FINDING_REPLAY_NESTED: 'SB_FINDING_REPLAY_NESTED',
};

export function adoptLegacyEnvironment(env = process.env) {
  const adopted = [];
  for (const [current, legacy] of Object.entries(LEGACY_ENV_ALIASES)) {
    if (env[current] === undefined && env[legacy] !== undefined) {
      env[current] = env[legacy];
      adopted.push({ current, legacy });
      if (!legacyCompat.adoptedEnvironment.some(row => row.current === current && row.legacy === legacy)) {
        legacyCompat.adoptedEnvironment.push({ current, legacy });
      }
    }
  }
  // SmartBuilder is one generation further back. Preserve the YonDesign
  // intermediate alias too while old callers still read it, then surface the
  // same value under the new prototype-builder variable.
  for (const [yondesign, smartbuilder] of Object.entries(HISTORIC_ENV_ALIASES)) {
    const current = `BIP_PROTOTYPE_BUILDER_${yondesign.slice('YONDESIGN_'.length)}`;
    if (env[yondesign] === undefined && env[smartbuilder] !== undefined) {
      env[yondesign] = env[smartbuilder];
      adopted.push({ current: yondesign, legacy: smartbuilder });
      if (!legacyCompat.adoptedEnvironment.some(row => row.current === yondesign && row.legacy === smartbuilder)) {
        legacyCompat.adoptedEnvironment.push({ current: yondesign, legacy: smartbuilder });
      }
    }
    if (env[current] === undefined && env[yondesign] !== undefined) {
      env[current] = env[yondesign];
      adopted.push({ current, legacy: yondesign });
      if (!legacyCompat.adoptedEnvironment.some(row => row.current === current && row.legacy === yondesign)) {
        legacyCompat.adoptedEnvironment.push({ current, legacy: yondesign });
      }
    }
  }
  return adopted;
}

// 独立入口（不走 Core CLI 的支持层/Pack 命令）在自己的读取点之前调用一次：
// 兼容不能只在主入口成立，否则绕开主入口的那条路就把旧设置静默丢了。
export function adoptLegacyEnvironmentAtEntry(where) {
  const adopted = adoptLegacyEnvironment();
  if (adopted.length) console.error(`${where} 兼容读取旧环境变量：${adopted.map(row => `${row.legacy}→${row.current}`).join('、')}（请改设新名）`);
  return adopted;
}

// 项目留档目录：新运行只写新名；读取历史证据时两条都要看，顺序固定，不合并成"任一天算数"。
// 登记件里的路径引用映射：`<repo>/…` 是当前写法（换机器/换 worktree 目录都不用改登记件），
// 绝对路径按历史登记原样接受，其余按仓库根相对解析。解析不出来的文件必须由调用方显式拒绝，不许静默跳过。
export function resolveRecordedEvidencePath(value, repoRoot) {
  const text = String(value ?? '');
  if (!text) return null;
  if (text.startsWith('<repo>/')) return path.resolve(repoRoot, text.slice('<repo>/'.length));
  if (text === '<repo>') return path.resolve(repoRoot);
  if (path.isAbsolute(text)) return path.resolve(text);
  return path.resolve(repoRoot, text);
}


export const STATE_DIR = PRODUCT_STATE_DIR;
export const LEGACY_STATE_DIR = LEGACY_STATE_DIRS[0];
export const HISTORIC_STATE_DIR = LEGACY_STATE_DIRS[2];

export function stateDirectories(projectDir) {
  return stateDirectoryCandidates(projectDir)
    .filter(entry => fs.existsSync(entry.directory));
}

// 一次运行的工作目录绑定：新名是当前写法，旧名只用于承接改名前写下的回执，两条都是"绝对路径候选"，
// 由调用方逐条比对，不做模糊匹配。
export function stateWorkCandidates(projectDir, runId) {
  return [STATE_DIR, ...LEGACY_STATE_DIRS].map(name => path.resolve(projectDir, name, String(runId)));
}
