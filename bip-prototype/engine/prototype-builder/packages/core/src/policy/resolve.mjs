// 6.1／6.3／6.6：执行策略的解析、身份与门禁。
// 策略先于执行存在：没有有效策略就不执行；执行前与提交时都按"当前权威正文重算"核身份，
// 不采信传进来的 digest，也不拿上一层的宽对象按 id 取回来当作有效结果。
// 未声明的 cwd、文本指令、宽父目录权限都不能给未声明资源拿到访问。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertValid } from '../schema.mjs';
import { loadSchema } from '../registry.mjs';

export const POLICY_SCHEMA = 'yondesign.execution-policy/v1';
export const BACKEND_DARWIN_SEATBELT = 'darwin-seatbelt';

export const POLICY = Object.freeze({
  SCHEMA: 'POLICY_SCHEMA_INVALID',
  MISSING: 'POLICY_MISSING',
  DIGEST: 'POLICY_DIGEST_MISMATCH',
  EXECUTABLE: 'EXECUTABLE_NOT_DECLARED',
  ARGV: 'ARGV_NOT_DECLARED',
  ROOT: 'RESOURCE_ROOT_NOT_DECLARED',
  NETWORK: 'NETWORK_ENDPOINT_NOT_DECLARED',
  BUDGET: 'BUDGET_EXCEEDED',
  PROTECTED: 'PROTECTED_ROOT_WRITE_REFUSED',
  ENV: 'ENVIRONMENT_NOT_DECLARED',
  DESCENDANT: 'DESCENDANT_SCOPE_REFUSED',
  WIDENING: 'POLICY_WIDENING_REFUSED',
});

export class PolicyFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'PolicyFailure';
    this.code = code;
    this.details = details;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

// 派生字段不进策略正文：摘要／收窄来源这些是"算出来的"，把它们混进被摘要覆盖的正文里，
// 正文就带上了一份依赖自身结果的输入（一改就把自己的登记摘要带歪）。
export const DERIVED_POLICY_KEYS = Object.freeze(['digest', 'digestSha256', 'narrowedBy', 'resolvedAt']);

export function canonicalPolicyBody(policy) {
  const strip = node => {
    if (Array.isArray(node)) return node.map(strip);
    if (node && typeof node === 'object') {
      return Object.fromEntries(Object.keys(node).sort()
        .filter(key => !DERIVED_POLICY_KEYS.includes(key))
        .map(key => [key, strip(node[key])]));
    }
    return node;
  };
  return strip(policy);
}

export function canonicalPolicyJson(value) {
  return JSON.stringify(canonicalPolicyBody(value));
}

export function policyDigestOf(policy) {
  if (!policy || policy.schemaVersion !== POLICY_SCHEMA) throw new PolicyFailure(POLICY.SCHEMA, `执行策略必须是 ${POLICY_SCHEMA}，实得 ${String(policy?.schemaVersion)}`);
  return sha256(canonicalPolicyJson(policy));
}

// 端点只能是"确切的 loopback 地址＋确切端口"：
// 主机名要走 DNS（等于把解析权交给外部），:* 等于把整段端口开放，0.0.0.0 等于开到别的网卡上。
function parseEndpoint(endpoint) {
  if (typeof endpoint !== 'string') return { ok: false, reason: `端点必须是字符串，收到 ${JSON.stringify(endpoint)}` };
  const match = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(endpoint);
  if (!match) return { ok: false, reason: `端点必须是"127.0.0.1:端口"的确切形状（不接受 :*\、0.0.0.0\、主机名）：${endpoint}` };
  const host = match[1];
  const port = Number(match[2]);
  if (host !== '127.0.0.1') return { ok: false, reason: `只允许 loopback 127.0.0.1，收到 ${host}：外网／其他本机地址不在可开放范围内` };
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, reason: `端口必须是 1～65535 的整数，收到 ${match[2]}` };
  return { ok: true, host, port, value: `${host}:${port}` };
}

const onlySubset = (label, base, over) => {
  const wider = over.filter(item => !base.includes(item));
  if (wider.length) throw new PolicyFailure(POLICY.WIDENING, `${label} 只能收窄：下层多出 ${wider.join('、')}`);
  return over;
};

// 通道级具名 mach 服务：与 networkEndpoints／childExecLiterals 同一口径——每一项都是整名具名，没有通配。
// 本机实测：`(allow mach-lookup)` 不带过滤器＝整条放开（等于把所有系统服务当自己的 helper），
// 而 `(global-name "*")` 这类通配在装载面是"看着具名、实际全放"，所以形状闸比装载面更早、更硬。
// global-name 里真实存在的字符只有字母、数字、点、下划线、连字符与 `@`
// （例：com.apple.coreservices.launchservicesd、com.apple.distributed_notifications@Uv3），除此一律拒。
export const MACH_GLOBAL_NAME_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/;
export const MACH_GLOBAL_NAME_MAX_BYTES = 256;

// 一份定义两处用：registerChannel 在登记时就丢出第一条不合格项，validatePolicy 把它转成 require() 的批量拒因。
// 返回 null 表示这一项合格；返回的是"为什么不合格"的原文，不返回布尔——拒因里必须看得见被拒的那一项。
export function machGlobalNameRefusal(name) {
  if (typeof name !== 'string') return `必须是字符串，实得 ${JSON.stringify(name)}`;
  if (name.length === 0) return '不能是空串';
  if (name !== name.trim()) return '首尾带空白';
  if (Buffer.byteLength(name, 'utf8') > MACH_GLOBAL_NAME_MAX_BYTES) return `超过 ${MACH_GLOBAL_NAME_MAX_BYTES} 字节`;
  if (!MACH_GLOBAL_NAME_SHAPE.test(name)) return `必须是整名具名（只允许字母、数字、点、下划线、连字符与 @；通配、斜杠、冒号、空白一律不收），实得 ${JSON.stringify(name)}`;
  return null;
}

// 名单级的检查：数组形状＋逐项形状＋重复项。重复不进装载面（两条同名规则会让"有效名单"与装载摘要对不上），所以也拒。
export function assertMachGlobalNames(names, { label }) {
  if (!Array.isArray(names)) throw new PolicyFailure(POLICY.SCHEMA, `${label} 必须是字符串数组（可为空数组）：实得 ${JSON.stringify(names)}`);
  for (const name of names) {
    const refusal = machGlobalNameRefusal(name);
    if (refusal) throw new PolicyFailure(POLICY.SCHEMA, `${label} 有一项不合法：${refusal}`);
  }
  const duplicated = names.filter((name, index) => names.indexOf(name) !== index);
  if (duplicated.length) throw new PolicyFailure(POLICY.SCHEMA, `${label} 有重复项 ${[...new Set(duplicated)].join('、')}：同一名字登记两次不算收窄，也不给装载面多任何东西`);
  return names;
}

// 校验的是"合并后的有效策略"本身，不是某一层来源：任何一层写了非法值都在这里被拦下。
export function validatePolicy(policy, { protectedRoots = [] } = {}) {
  if (!policy || policy.schemaVersion !== POLICY_SCHEMA) throw new PolicyFailure(POLICY.SCHEMA, `执行策略必须是 ${POLICY_SCHEMA}`);
  const refusals = [];
  const require = (condition, code, message, details) => { if (!condition) refusals.push({ code, message, ...(details ? { details } : {}) }); };
  require(typeof policy.taskId === 'string' && policy.taskId.length > 0, POLICY.SCHEMA, '策略必须绑定到具体任务');
  require(Number.isInteger(policy.revision) && policy.revision >= 1, POLICY.SCHEMA, '策略必须绑定到具体修订号');
  require(typeof policy.stage === 'string' && policy.stage.length > 0, POLICY.SCHEMA, '策略必须绑定到具体阶段');
  require(Array.isArray(policy.inputSnapshotDigests), POLICY.SCHEMA, 'inputSnapshotDigests 必须是数组（可为空数组，但不能缺）');
  require(Array.isArray(policy.readRoots) && policy.readRoots.every(root => typeof root === 'string' && (path.isAbsolute(root) || root === '@system')), POLICY.ROOT, `读根必须全部是绝对路径或 @system 保留项：${JSON.stringify(policy.readRoots)}`);
  require(Array.isArray(policy.writeRoots) && policy.writeRoots.every(root => typeof root === 'string' && path.isAbsolute(root)), POLICY.ROOT, `写根必须全部是绝对路径：${JSON.stringify(policy.writeRoots)}`);
  require(Array.isArray(policy.executables) && policy.executables.length > 0, POLICY.EXECUTABLE, '至少要声明一个可执行文件：不声明就没有可被许可的执行');
  for (const executable of policy.executables ?? []) {
    require(typeof executable?.id === 'string' && typeof executable?.path === 'string' && path.isAbsolute(executable.path), POLICY.EXECUTABLE, `可执行文件登记必须带 id 与绝对路径：${JSON.stringify(executable)}`);
    require(Array.isArray(executable.argvTemplate) && executable.argvTemplate.length >= 2, POLICY.ARGV, `可执行文件 ${executable?.id} 的 argv 模板必须至少含程序与一个参数`);
    require(Array.isArray(executable.envAllowlist), POLICY.ENV, `可执行文件 ${executable?.id} 必须显式登记环境变量白名单（可为空数组）`);
    require(executable.freeTextSlots === undefined || (Array.isArray(executable.freeTextSlots) && executable.freeTextSlots.every(slot => String(slot).startsWith('<') && String(slot).endsWith('>')) && executable.freeTextSlots.every(slot => executable.argvTemplate.includes(slot))), POLICY.ARGV, `可执行文件 ${executable?.id} 的自由文本槽位必须是模板里存在的 <槽位>：${JSON.stringify(executable?.freeTextSlots)}`);
    require(Array.isArray(executable.networkEndpoints), POLICY.NETWORK, `可执行文件 ${executable?.id} 必须显式登记网络端点（可为空数组）`);
    for (const endpoint of executable?.networkEndpoints ?? []) {
      const parsed = parseEndpoint(endpoint);
      require(parsed.ok, POLICY.NETWORK, `可执行文件 ${executable?.id} 的端点不合法：${parsed.reason}`);
    }
    require(Array.isArray(executable.engineReadDependencies), POLICY.ROOT, `可执行文件 ${executable?.id} 必须登记"实测必要的引擎只读依赖"清单（可为空数组）：不给自动开放可执行文件的父目录`);
    for (const dependency of executable?.engineReadDependencies ?? []) {
      require(dependency?.kind === 'literal' || dependency?.kind === 'subpath', POLICY.ROOT, `只读依赖必须是具名的 literal／subpath：${JSON.stringify(dependency)}`);
      require(typeof dependency?.value === 'string' && path.isAbsolute(dependency.value), POLICY.ROOT, `只读依赖必须是绝对路径：${JSON.stringify(dependency)}`);
    }
    // 子孙要 exec 的那个执行体只能在这里具名登记：profile 不再靠"执行侧只有 sandbox-exec＋登记执行体"这一条硬编码活，
    // 但也没有任何通配——每一项都是绝对路径、单个常规文件、且不能落在写根里（写根里的东西自己可以改，等于让被许可方换掉被许可的二进制）。
    require(executable.childExecLiterals === undefined
      || (Array.isArray(executable.childExecLiterals) && executable.childExecLiterals.every(item => typeof item === 'string' && path.isAbsolute(item))),
      POLICY.EXECUTABLE, `可执行文件 ${executable?.id} 的 childExecLiterals 必须是绝对路径数组（可为空数组）：${JSON.stringify(executable?.childExecLiterals)}`);
    for (const literal of executable?.childExecLiterals ?? []) {
      let stats = null;
      try { stats = fs.statSync(fs.realpathSync(literal)); } catch { stats = null; }
      require(stats?.isFile() === true, POLICY.EXECUTABLE, `要 exec 的具名登记项 ${literal} 实测不是一个存在的常规文件：不存在／是目录／解不开就不登记`);
      const insideWrite = (policy.writeRoots ?? []).some(root => {
        const relative = path.relative(path.resolve(root), path.resolve(literal));
        return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
      });
      require(!insideWrite, POLICY.ROOT, `具名 exec 项 ${literal} 落在声明写根之内：写根里的文件可以被这次执行改写，不能把它当被许可的执行体`);
    }
    require(Number.isInteger(executable.timeoutMs) && executable.timeoutMs > 0 && executable.timeoutMs <= 1800000, POLICY.BUDGET, `可执行文件 ${executable?.id} 的 timeoutMs 必须在 (0, 1800000]`);
    require(Number.isInteger(executable.maxOutputBytes) && executable.maxOutputBytes > 0, POLICY.BUDGET, `可执行文件 ${executable?.id} 必须登记输出字节上限`);
    require(executable.descendants === 'own-process-group', POLICY.DESCENDANT, `可执行文件 ${executable?.id} 的子孙约束必须是 own-process-group，实得 ${String(executable.descendants)}`);
    // 通道级具名 mach 服务：缺省＝不附加任何一项（既有通道逐字节不变）；给了就必须是数组、逐项整名具名、不重复。
    require(executable.machGlobalNames === undefined || Array.isArray(executable.machGlobalNames), POLICY.SCHEMA,
      `可执行文件 ${executable?.id} 的 machGlobalNames 必须是字符串数组（可为空数组，也可整项不给）：实得 ${JSON.stringify(executable?.machGlobalNames)}`);
    if (Array.isArray(executable.machGlobalNames)) {
      const shapeRefusals = executable.machGlobalNames.map(name => machGlobalNameRefusal(name)).filter(Boolean);
      for (const refusal of shapeRefusals) require(false, POLICY.SCHEMA, `可执行文件 ${executable?.id} 的 machGlobalNames 有一项不合法：${refusal}`);
      const duplicated = [...new Set(executable.machGlobalNames.filter((name, index) => executable.machGlobalNames.indexOf(name) !== index))];
      require(!duplicated.length, POLICY.SCHEMA, `可执行文件 ${executable?.id} 的 machGlobalNames 有重复项 ${duplicated.join('、')}：同一名字登记两次不算收窄，也不给装载面多任何东西`);
    }
  }
  for (const writeRoot of policy.writeRoots ?? []) {
    for (const protectedRoot of protectedRoots) {
      const relative = path.relative(path.resolve(protectedRoot), path.resolve(writeRoot));
      const inside = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
      require(!inside, POLICY.PROTECTED, `写根 ${writeRoot} 落在受保护清单 ${protectedRoot} 内：策略不能给自己开写用户工作的口子`);
    }
  }
  if (refusals.length) throw new PolicyFailure(refusals[0].code, `有效策略不合法（共 ${refusals.length} 条）：${refusals.map(item => item.message).join('；')}`, { refusals });
  // 结构面按契约文件判（packages/core/schemas/execution-policy.v1.schema.json 是唯一一份定义，这里不重写类型）。
  // 放在上面那批 require() **之后**：路径绝对性、realpath 存在、端点形状、预算区间、descendants 取值、保护根冲突这些
  // 语义细则带着实测细节与具名拒因，必须仍然先命中，旧用例点名的那条消息一个字都不换。
  // 判的是 canonicalPolicyBody 的产物——与被摘要覆盖的同一份正文：派生字段（digest／narrowedBy／resolvedAt）本就
  // 不进身份，JS 侧用来占位的 undefined 键在 JSON 事实里不存在；拼错或多余的键（childExecLiteral、protectedRoots 塞进
  // 策略里）则是代码静默吞掉、只有契约看得见的那一类。
  try {
    assertValid(loadSchema('execution-policy.v1'), JSON.parse(canonicalPolicyJson(policy)), 'execution-policy');
  } catch (error) {
    throw new PolicyFailure(POLICY.SCHEMA, `有效策略不满足契约 ${POLICY_SCHEMA}：${String(error.message).split('\n')[0]}`, { contract: POLICY_SCHEMA });
  }
  return policy;
}

// 逐字段消费下一层的收窄：可执行文件只能减少、每个字段只能变严；
// 只按 id 把任务层那个宽对象取回来，等于阶段层什么都没约束（ROOT G6 E01）。
// 收窄层里允许出现的键＝契约公布的那份执行体形状（$defs/executable.properties），不在此列的键一律点名拒：
// 契约吃的是合并后的正文，层内对象到不了契约，所以"下层把清单名拼错"这一类只有在这里才会被看见。
export const NARROWABLE_EXECUTABLE_KEYS = Object.freeze([
  'id', 'path', 'declaredPath', 'readRoots', 'writeRoots', 'argvTemplate', 'freeTextSlots',
  'envAllowlist', 'networkEndpoints', 'childExecLiterals', 'engineReadDependencies', 'machGlobalNames',
  'timeoutMs', 'maxOutputBytes', 'descendants',
]);

function narrowExecutable(base, over, label) {
  if (!over) return base;
  const unknownKeys = Object.keys(over).filter(key => key !== 'stage' && over[key] !== undefined && !NARROWABLE_EXECUTABLE_KEYS.includes(key));
  if (unknownKeys.length) throw new PolicyFailure(POLICY.SCHEMA, `${label}：收窄层带了契约形状之外的键 ${unknownKeys.join('、')}——清单名拼错在下层等于没登记，不静默当成"这一层没约束"`, { unknownKeys, allowed: NARROWABLE_EXECUTABLE_KEYS });
  const refusals = [];
  if (over.path && over.path !== base.path) refusals.push(`${label}：可执行文件路径从 ${base.path} 变成 ${over.path}——换可执行文件不是收窄`);
  if (over.argvTemplate && JSON.stringify(over.argvTemplate) !== JSON.stringify(base.argvTemplate)) refusals.push(`${label}：argv 模板必须与上层逐槽一致（${JSON.stringify(base.argvTemplate)} → ${JSON.stringify(over.argvTemplate)}）`);
  if (over.descendants && over.descendants !== base.descendants) refusals.push(`${label}：子孙约束不能改写（${base.descendants} → ${over.descendants}）`);
  if (refusals.length) throw new PolicyFailure(POLICY.WIDENING, refusals.join('；'), { refusals });
  const subset = (key, shown) => (over[key] === undefined ? base[key] : onlySubset(`${label} 的${shown}`, base[key] ?? [], over[key]));
  // 预算放宽不静默取小：下层要更多就必须被点名拒绝，否则"偷偷申请、上层兜底"永远不会被发现。
  const tighter = (key, shown) => {
    if (over[key] === undefined) return base[key];
    if (base[key] !== undefined && over[key] > base[key]) throw new PolicyFailure(POLICY.WIDENING, `${label} 的${shown}从 ${base[key]} 放宽到 ${over[key]}：预算只能收紧`, { base: base[key], requested: over[key] });
    return over[key];
  };
  return {
    ...base,
    envAllowlist: subset('envAllowlist', '环境变量白名单'),
    freeTextSlots: subset('freeTextSlots', '自由文本槽位'),
    networkEndpoints: subset('networkEndpoints', '网络端点'),
    childExecLiterals: subset('childExecLiterals', '具名 exec 登记'),
    machGlobalNames: subset('machGlobalNames', '具名 mach 服务'),
    engineReadDependencies: over.engineReadDependencies === undefined ? base.engineReadDependencies
      : (() => {
        const allowed = (base.engineReadDependencies ?? []).map(item => `${item.kind}:${item.value}`);
        const wider = over.engineReadDependencies.filter(item => !allowed.includes(`${item.kind}:${item.value}`));
        if (wider.length) throw new PolicyFailure(POLICY.WIDENING, `${label} 不能新增引擎只读依赖（多出 ${wider.map(item => item.value).join('、')}）：必要依赖要在上层具名登记过`, { wider });
        return over.engineReadDependencies;
      })(),
    timeoutMs: tighter('timeoutMs', '超时预算'),
    maxOutputBytes: tighter('maxOutputBytes', '输出字节上限'),
  };
}

function narrowLayer(base, over, label) {
  if (!over) return base;
  const merged = { ...base };
  for (const [key, shown] of [['readRoots', '读根'], ['writeRoots', '写根'], ['inputSnapshotDigests', '输入快照']]) {
    if (over[key] === undefined) continue;
    merged[key] = onlySubset(`${label} 的${shown}`, base[key] ?? [], over[key]);
  }
  if (over.executables) {
    const wanted = over.executables.map(item => item.id);
    const unknown = wanted.filter(id => !(base.executables ?? []).some(item => item.id === id));
    if (unknown.length) throw new PolicyFailure(POLICY.EXECUTABLE, `${label} 不能引入上层未登记的可执行文件 ${unknown.join('、')}`);
    merged.executables = (base.executables ?? [])
      .filter(item => wanted.includes(item.id))
      .map(item => narrowExecutable(item, over.executables.find(next => next.id === item.id), `${label}／${item.id}`));
    if (!merged.executables.length) throw new PolicyFailure(POLICY.EXECUTABLE, `${label} 把可执行文件全收窄没了：这一档没有任何可执行的登记`);
  }
  return merged;
}

// 任务→修订→阶段逐层收窄；不接受"更外层给更内层加权限"。
// 输入必须是三层权威正文（由调用方从 RunStore／H01 授权里取），这里不认任何传入摘要。
export function resolveEffectivePolicy({ task, revision, stage, protectedRoots = [] }) {
  if (!task || !revision || !stage) throw new PolicyFailure(POLICY.MISSING, `有效策略需要任务／修订／阶段三层都齐全（缺 ${[!task && 'task', !revision && 'revision', !stage && 'stage'].filter(Boolean).join('、')}）`);
  const body = narrowLayer(narrowLayer(task, revision, '修订层'), stage, '阶段层');
  if (body.schemaVersion !== POLICY_SCHEMA) throw new PolicyFailure(POLICY.SCHEMA, `三层的 schemaVersion 必须是 ${POLICY_SCHEMA}，合并后是 ${String(body.schemaVersion)}`);
  const effective = validatePolicy(body, { protectedRoots });
  return { ...effective, digest: policyDigestOf(effective) };
}

const normalizeRoot = root => path.resolve(root);

// realpath 后仍在声明根内才算合法：中间目录是符号链接时，词法前缀相同但真正写到了登记根外面。
// 路径还没建出来时（比如即将写入的候选），按"最近存在的祖先"做 realpath 再接回未存在的尾段。
export function assertInsideRoots(target, roots, { code = POLICY.ROOT, label = '目标', mustExist = false } = {}) {
  const absolute = path.resolve(target);
  if (mustExist && !fs.existsSync(absolute)) throw new PolicyFailure(code, `${label} ${absolute} 不存在：不能拿一个不存在的路径去声明授权`);
  let anchor = absolute;
  const tail = [];
  while (!fs.existsSync(anchor)) {
    tail.unshift(path.basename(anchor));
    const parent = path.dirname(anchor);
    if (parent === anchor) break;
    anchor = parent;
  }
  const real = path.join(fs.realpathSync(anchor), ...tail);
  const inside = roots.map(normalizeRoot).some(root => {
    const relative = path.relative(root, real);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  });
  if (!inside) throw new PolicyFailure(code, `${label} 实测落在声明根之外：${absolute} → ${real}`, { declared: roots.map(normalizeRoot), resolved: real });
  return { requested: absolute, resolved: real };
}

// argv 里可以留"自由文本"槽位（例如 node -e '<脚本>'），但前提是真的不经 shell：
// 一旦登记的解释器本身就是 shell，参数会被它再解释一次，同一个槽位就成了注入面。
export const SHELL_INTERPRETERS = Object.freeze(['sh', 'bash', 'zsh', 'dash', 'ksh', 'csh', 'tcsh', 'fish', 'perl']);

function shellUnsafe(token) {
  return /[;&|`$<>\n\r\0]|&&|\|\|/.test(token);
}

// 执行前门禁：实际 argv／cwd／输出／环境／端点逐项落在同一份有效策略里。
export function checkExecutionRequest(policy, { executableId, argv, cwd, outputs = [], env = {}, networkTargets = [], timeoutMs }) {
  const executable = policy.executables.find(item => item.id === executableId);
  if (!executable) throw new PolicyFailure(POLICY.EXECUTABLE, `要执行的可执行文件 ${executableId} 不在有效策略里（已登记：${policy.executables.map(item => item.id).join('、')}）`, { declared: policy.executables.map(item => item.id) });
  if (!Array.isArray(argv) || argv.length < 2) throw new PolicyFailure(POLICY.ARGV, `argv 必须是数组且至少两项，实得 ${JSON.stringify(argv)}`);
  const freeText = new Set(executable.freeTextSlots ?? []);
  const isShell = SHELL_INTERPRETERS.includes(path.basename(executable.path));
  if (isShell && freeText.size) throw new PolicyFailure(POLICY.ARGV, `${executable.path} 是 shell：它会把参数再解释一次，登记 ${[...freeText].join('、')} 这类自由文本槽位等于开注入面`, { executable: executable.path, freeTextSlots: [...freeText] });
  const unsafe = argv.filter((token, index) => {
    const slot = executable.argvTemplate[index];
    if (!isShell && typeof slot === 'string' && freeText.has(slot)) return false;
    return shellUnsafe(String(token));
  });
  if (unsafe.length) throw new PolicyFailure(POLICY.ARGV, `argv 含 shell 元字符，拒绝按"拼接后再解释"执行：${JSON.stringify(unsafe)}`, { argv });
  const template = executable.argvTemplate;
  const mismatch = [];
  // 长度必须相等：模板只有 N 个槽位却给了 N+1 项，多出来的那一项就是"未登记的尾参数"。
  if (argv.length !== template.length) mismatch.push({ index: template.length, slot: '<模板结束>', actual: argv.slice(template.length), reason: `未登记的尾参数 ${JSON.stringify(argv.slice(template.length))}` });
  template.forEach((slot, index) => {
    const actual = argv[index];
    if (slot.startsWith('<') && slot.endsWith('>')) {
      if (actual === undefined || String(actual).length === 0) mismatch.push({ index, slot, actual: actual ?? null, reason: '槽位缺值' });
      if (typeof actual === 'string' && /[\r\n]/.test(actual)) mismatch.push({ index, slot, actual, reason: '槽位值含换行' });
      if (slot === '<file>' && typeof actual === 'string') {
        try { assertInsideRoots(actual, [...policy.readRoots.filter(root => root !== '@system'), ...policy.writeRoots], { label: `槽位 ${slot}` }); }
        catch (error) { mismatch.push({ index, slot, actual, reason: error.message }); }
      }
      if (slot === '<port>') {
        const port = Number(actual);
        const allowed = executable.networkEndpoints.map(endpoint => Number(endpoint.split(':')[1]));
        if (!Number.isInteger(port) || !allowed.includes(port)) mismatch.push({ index, slot, actual, reason: `端口不在登记端点里（登记 ${allowed.join('、')}）` });
      }
      return;
    }
    if (actual !== slot) mismatch.push({ index, slot, actual: actual ?? null, reason: '固定槽位与模板不符' });
  });
  if (mismatch.length) throw new PolicyFailure(POLICY.ARGV, `argv 不符合登记模板 ${JSON.stringify(template)}：${mismatch.map(row => `[${row.index ?? row.reason}] ${row.slot}↔${JSON.stringify(row.actual)}（${row.reason}）`).join('，')}`, { template, argv, mismatch });
  if (path.resolve(argv[0]) !== executable.path && fs.realpathSync(argv[0]) !== fs.realpathSync(executable.path)) {
    throw new PolicyFailure(POLICY.EXECUTABLE, `argv[0] 实测是 ${argv[0]}，不是登记的 ${executable.path}`, { declared: executable.path, observed: argv[0] });
  }
  assertInsideRoots(cwd, [...policy.readRoots.filter(root => root !== '@system'), ...policy.writeRoots], { label: '工作目录' });
  for (const output of outputs) assertInsideRoots(output, policy.writeRoots, { label: '输出' });
  const asked = Object.keys(env ?? {});
  // 允许的仍是"只有通道登记过的变量"——但白名单必须真能送到：以前任何非空 env 都被拒，
  // 白名单因此永远收不到任何东西，孩子只能拿系统默认（TMPDIR 缺失 → 回落到 /tmp，那里在写根之外）。
  const undeclared = asked.filter(name => !executable.envAllowlist.includes(name));
  if (undeclared.length) {
    throw new PolicyFailure(POLICY.ENV, `调用方自带了未登记的环境变量：${JSON.stringify(undeclared)}；这条通道登记的白名单是 ${JSON.stringify(executable.envAllowlist)}，白名单之外一个都不进`, { asked, allowlist: executable.envAllowlist });
  }
  for (const target of networkTargets) {
    const parsed = parseEndpoint(target);
    if (!parsed.ok) throw new PolicyFailure(POLICY.NETWORK, `请求的端点不合法：${parsed.reason}`);
    if (!executable.networkEndpoints.includes(parsed.value)) throw new PolicyFailure(POLICY.NETWORK, `网络端点 ${parsed.value} 未声明（登记：${executable.networkEndpoints.join('、') || '无'}）`);
  }
  if (timeoutMs > executable.timeoutMs) throw new PolicyFailure(POLICY.BUDGET, `请求预算 ${timeoutMs}ms 超过登记的 ${executable.timeoutMs}ms`);
  return { executable, policyDigest: policyDigestOf(policy) };
}

// 提交时再核一次：正文重算出来的摘要与执行前不一致，这次执行就不能按新策略签字。
// 注意这里只信"重算"，policy.digest 是给人看的，不参与判定。
export function assertPolicyBinding({ policy, expectedDigest, when }) {
  if (!expectedDigest) throw new PolicyFailure(POLICY.DIGEST, `${when}没有可对照的策略摘要：不接受"缺摘要就当过"`);
  const observed = policyDigestOf(policy);
  if (expectedDigest !== observed) throw new PolicyFailure(POLICY.DIGEST, `${when}策略正文重算出的摘要与执行时不一致（执行 ${String(expectedDigest).slice(0, 12)}… ≠ 现算 ${observed.slice(0, 12)}…）：执行与提交必须核同一份正文`);
  return observed;
}

// 最小环境白名单：只带登记的变量；显式空值保持为空（不触发任何"缺失则回退"）。
export function minimalEnvironment({ allowlist, sourceEnv = process.env, secretNames = [] }) {
  const out = {};
  const inherited = [];
  const dropped = [];
  for (const name of allowlist) {
    if (!Object.prototype.hasOwnProperty.call(sourceEnv, name)) { dropped.push({ name, reason: '未登记进本次执行环境' }); continue; }
    const value = sourceEnv[name];
    out[name] = value;
    inherited.push({ name, present: true, empty: value === '' });
  }
  const leaks = Object.keys(sourceEnv).filter(name => /^(http|https|all)_proxy$/i.test(name) || /^(NODE_OPTIONS|NODE_REPL_HISTORY|PYTHONSTARTUP|LD_PRELOAD|DYLD_INSERT_LIBRARIES|BASH_ENV|ENV)$/i.test(name) || /TOKEN|SECRET|PASSWORD|KEY|COOKIE|AUTH/i.test(name));
  for (const name of leaks) if (!allowlist.includes(name)) dropped.push({ name, reason: '代理／启动注入／凭据类变量不随最小环境继承' });
  return { env: out, inherited, dropped, secretNames: [...secretNames] };
}

// 日志与回执里只出现形状，不出现值；逐字段脱敏，不按整包打码。
export function redactEnvironmentForLog(env, secretNames = []) {
  const sensitive = name => secretNames.includes(name) || /TOKEN|SECRET|PASSWORD|KEY|COOKIE|AUTH|PROXY/i.test(name);
  return Object.fromEntries(Object.entries(env).map(([name, value]) => [name, sensitive(name) ? `SET(bytes=${Buffer.byteLength(String(value))})` : value]));
}

export { parseEndpoint, sha256 as policySha256 };
