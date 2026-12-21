// 7.1／7.2／7.7：一份验收矩阵、七个状态、逐项身份与失效传播。
// 立起来的规矩：
// · 判据身份是"任务/修订/路由/页面/状态/视口/DPR/数据/动作/参考/候选/检查器"的合键——
//   跨任务同名路由、同名旧页面、不同状态都不能共享证据；
// · 七态各有自己的成因，缺执行、缺场景、探针没输出、来源过期是四件不同的事，不许折成一个；
// · 聚合只认逐条判据，没有第二份"总体 PASS"。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertValid } from '../schema.mjs';
import { loadSchema } from '../registry.mjs';
// 字节锚复用 7.4／7.7 那份证据读取（它自己会 MISSING／DRIFT 具名），不在这里新造一套文件核验。
import { readEvidence } from './evidence-index.mjs';

export const MATRIX_SCHEMA = 'yondesign.acceptance-matrix/v1';
export const MATRIX_STATES = Object.freeze(['PASS', 'FAIL', 'NOT_RUN', 'NOT_COVERED', 'NOT_VERIFIABLE', 'STALE', 'NOT_APPLICABLE']);
export const VERDICTS = Object.freeze(['PASS', 'FAIL', 'BLOCKED']);

// 7.5：像素比较的合同面。Core 不算像素、不认任何 Pack 的路径或报告键名——它只判"这次像素读数
// 是不是踩着事先登记的合同出来的"。六格各有成因，互不折算：
// · 环境对不齐／缺原件＝不可核（不是失败，更不能记通过）；
// · 参考不是那份不可变参考（含"候选把自己的图当参考"）＝不可核；
// · 阈值没有事先登记、或运行时用的值与登记值不同＝不可核；
// · 授权品牌区域与原始差异没有分开保存＝不可核；
// · 遮罩来源不是登记的区域、分母不是事先登记的那张帧、面积超上限、或有像素没被比过＝不可核；
// · 上面都成立而引擎自己判了 DIFF＝FAIL（红留在具名判据上）。
export const PIXEL = Object.freeze({
  COMPARABILITY: 'PIXEL_NOT_COMPARABLE',
  REFERENCE: 'PIXEL_REFERENCE_NOT_IMMUTABLE',
  ENVIRONMENT: 'PIXEL_ENVIRONMENT_NOT_ALIGNED',
  THRESHOLD: 'PIXEL_THRESHOLD_NOT_PREREGISTERED',
  REGION: 'PIXEL_BRAND_REGION_NOT_SEPARATE',
  MASK: 'PIXEL_MASK_TOO_WIDE',
  OUTSIDE_REGION: 'PIXEL_DIFF_OUTSIDE_AUTHORIZED_REGION',
});
// 只有"这一档根本没法比"的几格能折成不可核；OUTSIDE_REGION 是实测到的回归，必须红。
export const PIXEL_UNVERIFIABLE = Object.freeze([PIXEL.COMPARABILITY, PIXEL.REFERENCE, PIXEL.ENVIRONMENT, PIXEL.THRESHOLD, PIXEL.REGION, PIXEL.MASK]);
export const PIXEL_REGISTER_SCHEMA = 'yondesign.pixel-threshold-register/v1';

// 登记件是内容寻址的一份文档：摘要进证据绑定的 sourceDigests，运行后改一个字都会被判 STALE。
export function pixelRegisterDigest(register = {}) {
  return sha256(canonical({ schema: PIXEL_REGISTER_SCHEMA, ...register }));
}

// 逐格核，返回每个不成立的格子＋具体期望／实测；不返回"总体 bool"就完事——一句"像素通过"必须能被拆开看。
// 读数字段的规矩（ROOT-PIXEL-READING-VALIDATION-20261023 复现过的洞）：
// "缺字段"、NaN、负数、把 0/负数当分母，都不许被折成"没有差异"——每一个必要计数都要真实存在、类型正确、
// 有限、非负（分母严格正），且彼此自洽；时刻必须能被 Date.parse 解析并真比时序，不靠字典序。
const isCount = value => Number.isInteger(value) && value >= 0;
const isPositiveCount = value => Number.isInteger(value) && value > 0;
const isFraction = value => Number.isFinite(value) && value > 0 && value <= 1;
const parseInstant = value => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};
const show = value => JSON.stringify(value === undefined ? '(缺)' : value);
// N/A 的理由与版本要"说了话"：与 caseIdentity 对身份各格的口径一致，纯空白不算内容。
const saysSomething = value => typeof value === 'string' && value.trim().length > 0;

// ROOT-V15-REVIEW-CORRECTIONS-20261023：对齐比较不许用 String()——它把数字 1 与字符串 "1"、把两份形状完全不同的对象
// 都折成同一个串（LightVela A 包 F1/F2/F3 与我在真消费者上复现的 A1/A2 同一形）。
// 规矩：登记值与读数值必须**同类型且同值**；登记侧本身不是有限数（NaN／Infinity）也一律不过——
// 不靠"两侧同为 NaN 时 String 相等"混过去。契约在登记入口已挡住对象／非数值（A3/A4 实测 entry=refused），
// 这里是不绕开登记入口的纵深，不是另造一套类型系统。
const typeOf = value => (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value);
const sameValue = (expected, observed) => {
  if (typeOf(expected) !== typeOf(observed)) return false;
  if (typeof expected === 'number') return Number.isFinite(expected) && Number.isFinite(observed) && expected === observed;
  if (expected && typeof expected === 'object') return canonical(expected) === canonical(observed);
  return expected === observed;
};
const alignNote = (expected, observed) => `登记 ${show(expected)}（${typeOf(expected)}）vs 实测 ${show(observed)}（${typeOf(observed)}）`;
// 路径写法层面的归一化（折叠 ./..、多重分隔符、尾斜杠）：Core 不 resolve 真实 inode（那要读文件系统），
// 所以"写法不同但归一化后同一个"必须拒，"只差大小写"则按不可核处理——判不了是不是同一个文件就不折成"路径不同"。
const normalizePath = value => {
  const text = String(value ?? '');
  const absolute = text.startsWith('/');
  const parts = [];
  for (const segment of text.split(/[\\/]+/)) {
    if (!segment || segment === '.') continue;
    if (segment === '..') { if (parts.length && parts.at(-1) !== '..') parts.pop(); else parts.push('..'); continue; }
    parts.push(segment);
  }
  return (absolute ? '/' : '') + parts.join('/');
};

export function inspectPixelEvidence({ register = null, reading = null } = {}) {
  const problems = [];
  const push = (code, detail) => problems.push({ code, detail });
  if (!register) { push(PIXEL.THRESHOLD, '这一档声明了像素判据，却没有事先登记的阈值／环境／参考／品牌区域登记件：没有登记就没有可比性'); return { ok: false, problems, verdictState: 'NOT_VERIFIABLE' }; }
  if (!reading) { push(PIXEL.COMPARABILITY, '矩阵说这是像素必验，但这次没有给出任何像素读数：没有读数不等于比过了'); return { ok: false, problems, verdictState: 'NOT_VERIFIABLE' }; }

  if (reading.aligned !== true) push(PIXEL.COMPARABILITY, `两侧位图不可比（aligned=${show(reading.aligned)}）：把尺寸错位的缓冲区当差异计数是一种假读数`);

  const ref = reading.reference;
  if (!ref || typeof ref !== 'object') push(PIXEL.COMPARABILITY, '读数没报 reference 段：参考是谁给的、有没有被本次运行写过，全都没记');
  else {
    if (!/^[0-9a-f]{64}$/.test(String(register.reference?.digest ?? ''))) push(PIXEL.REFERENCE, `登记件里的参考摘要不是 64 位十六进制（${show(register.reference?.digest)}）：拿它当"不可变参考"没有意义`);
    if (!/^[0-9a-f]{64}$/.test(String(ref.digest ?? ''))) push(PIXEL.REFERENCE, `读数报的参考摘要不是 64 位十六进制（${show(ref.digest)}）`);
    else if (String(ref.digest) !== String(register.reference?.digest)) push(PIXEL.REFERENCE, `参考摘要与登记的不可变参考不符（实测 ${String(ref.digest).slice(0, 12)}…，登记 ${String(register.reference?.digest ?? '').slice(0, 12)}…）：改参考来迎合输出不算像素通过`);
    if (!isPositiveCount(ref.bytes)) push(PIXEL.REFERENCE, `参考字节没报或不是正整数（${show(ref.bytes)}）：换一份长度的参考就当同一份，看不出来`);
    else if (!isPositiveCount(register.reference?.bytes)) push(PIXEL.REFERENCE, `登记件的参考字节不是正整数（${show(register.reference?.bytes)}）`);
    else if (ref.bytes !== register.reference?.bytes) push(PIXEL.REFERENCE, `参考字节与登记值不符（实测 ${ref.bytes}，登记 ${register.reference?.bytes}）`);
    if (typeof ref.writtenByThisAttempt !== 'boolean') push(PIXEL.REFERENCE, `没报"参考是不是本次运行写出来的"这一格（${show(ref.writtenByThisAttempt)}）：缺它就不能排除候选自图为参考`);
    else if (ref.writtenByThisAttempt === true) push(PIXEL.REFERENCE, '这次的参考是本次运行自己写出来的图：候选把自己的交付当参考，差异恒为零，不算验证');
    if (typeof ref.provenance !== 'string' || !ref.provenance.trim()) push(PIXEL.REFERENCE, `参考来源没报（provenance=${show(ref.provenance)}）：说不出参考从哪来，就无法排除"自图为参考"这一形`);
    else if (ref.provenance !== register.reference?.provenance) push(PIXEL.REFERENCE, `读数报的参考来源与事先登记的不是同一串（实测 ${show(ref.provenance)}，登记 ${show(register.reference?.provenance)}）：来源不许这次现编，只能沿用被登记摘要钉住的那一份`);
  }

  const envKeys = Object.keys(register.environment ?? {});
  if (!envKeys.length) push(PIXEL.ENVIRONMENT, '登记件没固定视口／DPR／字体／状态中任何一项：那就没有"对齐"可言');
  for (const field of envKeys) {
    const expected = register.environment[field];
    const observed = reading.environment?.[field];
    if (!sameValue(expected, observed)) push(PIXEL.ENVIRONMENT, `环境这一格没对齐：${field} ${alignNote(expected, observed)}——视口／DPR／字体／状态任一缺失、类型不同或值不同都不许出像素 PASS`);
  }
  const thresholdKeys = Object.keys(register.thresholds ?? {});
  if (!thresholdKeys.length) push(PIXEL.THRESHOLD, '登记件没有一项阈值：没有事先登记的比较口径，就不存在"事先登记"这件事');
  for (const field of thresholdKeys) {
    const expected = register.thresholds[field];
    const observed = reading.thresholds?.[field];
    if (!sameValue(expected, observed)) push(PIXEL.THRESHOLD, `运行时用的阈值与事先登记的不是同一值同一类型：${field} ${alignNote(expected, observed)}——登记侧是 NaN／非数，或读数换了类型，都算没踩着登记的口径跑`);
  }
  const maskCap = register.thresholds?.maxMaskAreaFraction;
  if (!(typeof maskCap === 'number' && Number.isFinite(maskCap) && maskCap > 0 && maskCap <= 1)) {
    push(PIXEL.THRESHOLD, `登记件没有可用的遮罩面积上限（maxMaskAreaFraction=${show(maskCap)}）：上限缺位或不是 (0,1] 里的有限数时，宽遮罩这一格无人把关，必须按不可核处理而不是"跳过不查"`);
  }
  const registeredAtMs = parseInstant(register.registeredAt), generatedAtMs = parseInstant(reading.generatedAt);
  if (registeredAtMs === null) push(PIXEL.THRESHOLD, `登记时刻不是可解析的时刻（${show(register.registeredAt)}）：拿任意字符串比字典序证不了"事先"`);
  if (generatedAtMs === null) push(PIXEL.COMPARABILITY, `运行时刻不是可解析的时刻（${show(reading.generatedAt)}）：时序无从比较，不能默认它在登记之后`);
  if (registeredAtMs !== null && generatedAtMs !== null) {
    if (generatedAtMs < registeredAtMs) push(PIXEL.THRESHOLD, `登记时刻（${register.registeredAt}）晚于运行时刻（${reading.generatedAt}）：先看结果再定线不叫事先登记`);
    else if (generatedAtMs === registeredAtMs) push(PIXEL.THRESHOLD, `登记与运行落在同一瞬间（${register.registeredAt}）：这一格证不出先后，"事先"不能只靠自报时刻`);
  }

  const registeredRegions = (register.brandRegions ?? []);
  // 遮罩占比的分母是**预登记量**，不是这次读数自己挑的数：登记件用 frame.pixels 给出这次比较所用帧的像素总数，
  // 而这份登记文档的内容摘要经 pixelRegisterDigest 进了这次绑定的 sourceDigests——运行后改一个数都会让旧 PASS 失效。
  // 契约（$defs.pixelRegister）在登记入口就要求 frame 必填；这里是"不绕开登记入口时"的纵深，且一次读数只报一次，
  // 不在每个区域上重复刷同一条成因。真正量出这个数的是引擎（Core 不算像素），对外契约要它回填帧像素总数。
  const framePixels = register.frame?.pixels;
  const frameUsable = isPositiveCount(framePixels);
  if (!frameUsable) push(PIXEL.MASK, `登记件没有预登记的帧像素基数（frame.pixels=${show(framePixels)}）：遮罩占比的分母必须由登记钉住并随 pixelRegisterDigest 进这次绑定的 sourceDigests，它缺位／不是正整数时这一次读数根本没有可核的分母——任何宽遮罩都能挑一个足够大的分母把自己报成"只遮了一小格"`);

  const regionIds = new Set(registeredRegions.map(region => region?.id));
  if (!regionIds.size) push(PIXEL.REGION, '没有具名授权品牌区域：整屏都算"允许差异"等于没有判据');
  // 登记面也要有读数面那样的重复检测：两条同 id 被 Set 折成一条＝登记了两个区域、只核了一个（A 包 F8）。
  const idCounts = new Map(registeredRegions.map(region => [String(region?.id ?? '(缺 id)'), 0]));
  for (const region of registeredRegions) idCounts.set(String(region?.id ?? '(缺 id)'), (idCounts.get(String(region?.id ?? '(缺 id)')) ?? 0) + 1);
  for (const [id, count] of idCounts) if (count > 1) push(PIXEL.REGION, `登记件里区域 ${id} 出现 ${count} 次：一份区域定义不能替两条授权签字，折成一条就是少一档证据`);
  for (const region of registeredRegions) if (typeof region?.id !== 'string' || !region.id.trim()) push(PIXEL.REGION, `登记件里有区域的 id 是空白／缺位（${show(region?.id)}）：匿名区域无法授权，也无法与读数里的区域对上`);
  if (Object.prototype.hasOwnProperty.call(register, 'schema') && register.schema !== PIXEL_REGISTER_SCHEMA) {
    push(PIXEL.THRESHOLD, `登记件自带 schema 键（${show(register.schema)}）而它不是合同常量 ${PIXEL_REGISTER_SCHEMA}：内容寻址的标签被这份文档自己改写过，摘要就不再指向这一类登记件（契约在登记入口已拒此形，这里是不要绕开入口时的纵深）`);
  }
  if (!Array.isArray(reading.regions) || reading.regions.length === 0) push(PIXEL.COMPARABILITY, `读数没有非空的 regions 数组（${show(reading.regions)}）：逐区域的计数全缺`);
  const seenRegions = new Set();
  let duplicateRegion = false;
  // 一次读数只有一张画布：各区域声明的遮罩基数必须同值（基数不一致⇒至少一个区域的占比不是对这一帧算的）。
  const declaredBases = new Map();
  // "分开保存"是**整份读数**的要求，不是"每个区域自己 internally 分开"：区域 B 的 rawDiff 可以正好是区域 A 的
  // brandRegion 那份文件（同一条路径、同一串摘要），于是两个格子由同一份字节签字，而逐区域各查各的看不出这一形。
  // 这里按归一化路径把整份读数的每个 (区域, 角色) 制品槽位收集起来，跨区域两两核（写法不同不豁免）。
  const artifactSlots = new Map();
  const referenceDigests = new Set([String(register.reference?.digest ?? ''), String(reading.reference?.digest ?? '')].filter(digest => /^[0-9a-f]{64}$/.test(digest)));
  for (const region of reading.regions ?? []) {
    if (!region || typeof region !== 'object') { push(PIXEL.COMPARABILITY, `regions 里有一项不是对象：${show(region)}`); continue; }
    if (typeof region.id !== 'string' || !region.id.trim()) { push(PIXEL.REGION, `regions 里有一项没报 id（${show(region.id)}）：不能把匿名区域当授权区域`); continue; }
    if (seenRegions.has(region.id)) duplicateRegion = true;
    seenRegions.add(region.id);
    if (!regionIds.has(region.id)) push(PIXEL.REGION, `读数里出现没登记的区域 ${region.id}：授权范围由登记件给出，不由这次运行扩大`);
    // 槽位收集放在角色核之前：这份区域**提供**的每个 (角色→路径, 摘要) 都要进整份读数的两两核，
    // 包括登记里没有的角色（消费点按提供的键逐条核字节，两侧口径保持一致）。
    for (const [role, artifact] of Object.entries(region.artifacts ?? {})) {
      const slotPath = String(artifact?.path ?? '');
      if (!slotPath) continue;
      const slotDigest = String(artifact?.sha256 ?? '');
      const slotKey = normalizePath(slotPath);
      const owners = artifactSlots.get(slotKey) ?? [];
      owners.push({ owner: `${region.id}／${role}`, regionId: region.id, path: slotPath });
      artifactSlots.set(slotKey, owners);
      // 制品字节不得就是参考那份字节：差异图与参考同为一串摘要时，"分开保存"里根本没有独立的差异字节。
      if (/^[0-9a-f]{64}$/.test(slotDigest) && referenceDigests.has(slotDigest)) {
        push(PIXEL.REGION, `区域 ${region.id} 的 ${role} 制品与参考是同一份字节（摘要同为 ${slotDigest.slice(0, 12)}…）：差异图就是参考本身时，这份读数没有单独保存的原始差异，比出零差异是自证而不是验证`);
      }
    }

    // 两份制品必须按登记件声明的角色各存一份：角色少一档、路径重合、字节重合，都是"原始差异没被单独保存"。
    const roles = Object.entries(register.artifacts ?? {});
    if (!roles.length) { push(PIXEL.REGION, '登记件没声明要分开保存的制品角色（授权品牌范围／原始差异）：这一档无从判起'); continue; }
    const provided = region.artifacts ?? {};
    const missingRoles = roles.filter(([role]) => !provided[role]?.path || !/^[0-9a-f]{64}$/.test(String(provided[role]?.sha256 ?? ''))).map(([role]) => role);
    if (missingRoles.length) { push(PIXEL.REGION, `区域 ${region.id} 缺这些必须分开保存的制品（缺路径或 64 位摘要）：${missingRoles.join('、')}（登记角色＝${roles.map(([role]) => role).join('、')}）`); continue; }
    const rolePaths = roles.map(([role]) => String(provided[role].path));
    if (new Set(rolePaths).size !== roles.length) push(PIXEL.REGION, `区域 ${region.id} 的 ${roles.length} 份制品落在同一批路径上：分开保存只是说说`);
    // 路径写法不同不等于不是同一个文件：`/a/b/../b/x.png` 归一化后就是 `/a/b/x.png`（A 包 F6）。
    const normalizedPaths = new Set(rolePaths.map(normalizePath));
    if (normalizedPaths.size !== roles.length) push(PIXEL.REGION, `区域 ${region.id} 的 ${roles.length} 份制品路径归一化（折叠 ./..、多重分隔符）后是同一个：写不同不算分开保存`);
    else if (new Set(rolePaths.map(path => normalizePath(path).toLowerCase())).size !== roles.length) {
      push(PIXEL.REGION, `区域 ${region.id} 的两份制品路径只差大小写：在大小写不敏感的文件系统上它们就是同一个文件，而 Core 不去 resolve 真实路径——判不了是不是分开保存就按不可核，不折成"路径不同"`);
    }
    if (new Set(roles.map(([role]) => provided[role].sha256)).size !== roles.length) push(PIXEL.REGION, `区域 ${region.id} 的两份制品是同一份字节：原始差异被品牌图顶替了`);

    const coverage = region.coverage;
    const coverageProblemsBefore = problems.length;
    if (!coverage || typeof coverage !== 'object') push(PIXEL.COMPARABILITY, `区域 ${region.id} 没报 coverage 段：区域内有多少像素、比了多少、还剩多少没比，全都没记`);
    else {
      const absent = ['regionPixels', 'comparedPixels', 'uncoveredPixels'].filter(field => !Number.isFinite(coverage[field]));
      const notInt = ['regionPixels', 'comparedPixels', 'uncoveredPixels'].filter(field => Number.isFinite(coverage[field]) && !Number.isInteger(coverage[field]));
      const negative = ['regionPixels', 'comparedPixels', 'uncoveredPixels'].filter(field => Number.isInteger(coverage[field]) && coverage[field] < 0);
      if (absent.length) push(PIXEL.COMPARABILITY, `区域 ${region.id} 的覆盖计数缺位或不是有限数：${absent.map(field => `${field}=${show(coverage[field])}`).join('、')}——缺字段不等于 0`);
      else if (notInt.length) push(PIXEL.COMPARABILITY, `区域 ${region.id} 的像素计数不是整数：${notInt.map(field => `${field}=${coverage[field]}`).join('、')}`);
      else if (negative.length) push(PIXEL.COMPARABILITY, `区域 ${region.id} 的像素计数是负数：${negative.map(field => `${field}=${coverage[field]}`).join('、')}——负数不是"没有未覆盖像素"`);
      else if (!isPositiveCount(coverage.regionPixels)) push(PIXEL.COMPARABILITY, `区域 ${region.id} 的 regionPixels=${coverage.regionPixels} 不是严格正的分母：0 当分母会让"整档都比过了"自动成立`);
      else if (coverage.comparedPixels + coverage.uncoveredPixels !== coverage.regionPixels) push(PIXEL.MASK, `区域 ${region.id} 的覆盖计数不自洽：比过 ${coverage.comparedPixels}＋没比过 ${coverage.uncoveredPixels} ≠ 区域内 ${coverage.regionPixels}`);
      else if (coverage.uncoveredPixels !== 0) push(PIXEL.MASK, `区域 ${region.id} 有 ${coverage.uncoveredPixels} 个像素没进比较：没比过的像素不许算作相同`);
    }

    const mask = region.mask;
    if (!mask || typeof mask !== 'object') push(PIXEL.COMPARABILITY, `区域 ${region.id} 没报 mask 段：免检区从哪来、多大，都没记`);
    else {
      if (typeof mask.origin !== 'string' || !mask.origin.trim()) push(PIXEL.MASK, `区域 ${region.id} 没报遮罩来源 origin（${show(mask.origin)}）：默认它"由登记区域推得"就是把免检区白送`);
      else if (mask.origin !== 'REGISTERED_BRAND_REGION') push(PIXEL.MASK, `区域 ${region.id} 的免检区来源是 ${JSON.stringify(mask.origin)}：遮罩只能由登记的授权区域推得，由差异集反推遮罩就是把未知差异涂白`);
      if (!isCount(mask.area) || mask.area === 0) push(PIXEL.MASK, `区域 ${region.id} 的遮罩面积不是正整数（${show(mask.area)}）`);
      if (!isFraction(mask.areaFraction)) push(PIXEL.MASK, `区域 ${region.id} 的遮罩面积占比不在 (0,1] 的有限数里（${show(mask.areaFraction)}）：缺分母、0、负数或大于整屏都不是"量过的占比"`);
      // 占比只有对**已定义的基数**才算得出，而且这个基数必须是预登记的那一个：基数缺位／非正整数／不等于
      // 登记件里的 frame.pixels ⇒ 具名不可核（拒因同时给读数报的数与登记的数）。
      // 换了分母就不是对这次真正比过的那张帧算占比：area=20,000,000／base=10^9／fraction=0.02 三个数自相勾稽，
      // 却把 1,296,000 像素帧上盖了大半屏的免检区报成 2%——这一格封的就是"读数自己挑分母"。
      const basePixels = mask.basePixels;
      if (!isPositiveCount(basePixels)) {
        push(PIXEL.MASK, `区域 ${region.id} 的遮罩占比没有已定义的基数（basePixels=${show(basePixels)}，预登记的帧像素数是 ${frameUsable ? framePixels : show(framePixels)}）：面积与占比无从勾稽，缺必要基数就按不可核处理，不由读数自证`);
      } else if (frameUsable && basePixels !== framePixels) {
        push(PIXEL.MASK, `区域 ${region.id} 的遮罩基数 ${basePixels} 不等于预登记的帧像素数 ${framePixels}（差 ${Math.abs(basePixels - framePixels)}）：占比的分母由登记件钉住并随 pixelRegisterDigest 进这次绑定的 sourceDigests，读数自己放大或缩小分母就不是对这次比过的那张帧算占比——${show(mask.areaFraction)} 这一格随之失去含义，宽遮罩会被折成一个很小的占比`);
      } else if (isCount(mask.area) && mask.area > basePixels) {
        push(PIXEL.MASK, `区域 ${region.id} 的遮罩面积 ${mask.area} 大于基数 ${basePixels}：面积超出它所占比的那张图，说明两格里至少一格不是量出来的`);
      } else if (isFraction(mask.areaFraction) && Math.abs(mask.area / basePixels - mask.areaFraction) > 1 / basePixels) {
        push(PIXEL.MASK, `区域 ${region.id} 的遮罩面积与占比不勾稽：${mask.area}/${basePixels}＝${(mask.area / basePixels).toFixed(6)}，读数却写 ${mask.areaFraction}（容差只有一个像素）：互相矛盾的两个数不能一起进合同`);
      } else if (isCount(mask.area) && mask.area === basePixels) {
        push(PIXEL.MASK, `区域 ${region.id} 的遮罩铺满整个基数（${mask.area}＝${basePixels}）：整屏免检就没有任何像素被比较，同档里的 comparedPixels／uncoveredPixels 只能是自相矛盾的读数`);
      } else if (Number.isFinite(maskCap) && maskCap > 0 && isFraction(mask.areaFraction) && mask.areaFraction > maskCap) {
        push(PIXEL.MASK, `区域 ${region.id} 的遮罩占基数 ${(mask.areaFraction * 100).toFixed(1)}%，超过登记的 ${(maskCap * 100).toFixed(1)}% 上限：宽遮罩会掩盖布局／会话回归`);
      }
      // 基数上界锚 (a)：占比的分母至少要不小于它自己要免检的那块区域。coverage 那一段已经报过任何问题
      // （缺段、计数非整数／负数／零分母、覆盖不自洽、有像素没比过）时这一档就不再另起拒因——那一形已被具名拒掉，
      // 这里只在"区域像素数是量出来的合法正整数"时做交叉核，避免同一次不过出两条不同成因。
      // "分母必须等于这次比过的那张帧的像素总数"这一格现在由登记件里的 frame.pixels 承担（上面那条具名核），
      // 残留的是它的**取值**：Core 不猜画布尺寸、不量像素，帧像素数必须由引擎回填登记并由 sourceDigests 钉住（对外契约）。
      const coverageMeasured = problems.length === coverageProblemsBefore && isPositiveCount(coverage?.regionPixels);
      if (coverageMeasured && isPositiveCount(basePixels) && basePixels < coverage.regionPixels) {
        push(PIXEL.MASK, `区域 ${region.id} 的遮罩基数 ${basePixels} 小于它自己登记的区域像素数 ${coverage.regionPixels}：免检区的分母不能比它要免检的区域还小——基数不是这张画布的像素总数时，报出来的 ${mask.areaFraction} 就不是这块区域占整屏的比例，宽遮罩会被折成一个很小的占比`);
      }
      if (isPositiveCount(basePixels)) {
        const owner = declaredBases.get(basePixels) ?? [];
        owner.push(region.id);
        declaredBases.set(basePixels, owner);
      }
    }

    if (!Number.isFinite(region.outsideRegionDiffPixels)) push(PIXEL.COMPARABILITY, `区域 ${region.id} 没报授权范围之外的差异像素数（${show(region.outsideRegionDiffPixels)}）：缺这一格不能当"区域之外零差异"`);
    else if (!Number.isInteger(region.outsideRegionDiffPixels) || region.outsideRegionDiffPixels < 0) push(PIXEL.COMPARABILITY, `区域 ${region.id} 的区域外差异计数不是非负整数（${region.outsideRegionDiffPixels}）：负数不是"没有回归"`);
    else if (region.outsideRegionDiffPixels > 0) push(PIXEL.OUTSIDE_REGION, `区域 ${region.id} 的授权范围之外还有 ${region.outsideRegionDiffPixels} 个差异像素：只有指定品牌区域能解释差异，其余按回归判红`);

    const regression = region.layoutOrSessionRegression;
    if (regression === undefined || regression === null) push(PIXEL.COMPARABILITY, `区域 ${region.id} 没报布局／会话回归这一格（${show(regression)}）：宽遮罩有没有把它盖住，无从判起`);
    else if (typeof regression !== 'boolean' && !(Number.isInteger(regression) && regression >= 0)) push(PIXEL.COMPARABILITY, `区域 ${region.id} 的布局／会话回归字段类型不对（${show(regression)}）`);
    else if (regression === true || regression > 0) push(PIXEL.OUTSIDE_REGION, `区域 ${region.id} 报出布局／会话状态回归（${JSON.stringify(regression)}）：这类差异不享有品牌免检`);
  }
  if (duplicateRegion) push(PIXEL.REGION, '读数里同一个区域 id 出现多次：一份区域观测不能替两个区域签字');
  // 整份读数的制品分离核：同一条归一化路径被两个**不同区域**的槽位使用（区域 B 的 rawDiff 写成区域 A 的
  // brandRegion 文件那一形），与只差大小写的那一形，都不是"分开保存"。同区域两格重合已由上面逐区域那格点名，
  // 这里只在跨区域之间补核，避免同一成因在一个区域内部再刷一遍。
  const ownersAcrossRegions = owners => new Set(owners.map(row => row.regionId)).size > 1;
  const sharedPathSlots = [...artifactSlots.entries()].filter(([, owners]) => ownersAcrossRegions(owners));
  for (const [slotKey, owners] of sharedPathSlots) {
    push(PIXEL.REGION, `一次读数里这些制品槽位落在同一条路径上：${owners.map(row => `${row.owner}＝${row.path}`).join(' 与 ')}（归一化后都是 ${slotKey}）：一份字节不能同时替两个区域／两个角色签字，"授权品牌区域与原始差异分开保存"是整份读数的要求，不是每个区域内部自说自话`);
  }
  if (!sharedPathSlots.length) {
    const caseFoldedSlots = new Map();
    for (const [slotKey, owners] of artifactSlots) for (const row of owners) {
      const folded = slotKey.toLowerCase();
      const bucket = caseFoldedSlots.get(folded) ?? [];
      bucket.push(row);
      caseFoldedSlots.set(folded, bucket);
    }
    for (const [folded, owners] of caseFoldedSlots) {
      if (!ownersAcrossRegions(owners)) continue;
      push(PIXEL.REGION, `一次读数里这些制品槽位的路径只差大小写：${owners.map(row => `${row.owner}＝${row.path}`).join(' 与 ')}（折叠大小写后都是 ${folded}）：在大小写不敏感的文件系统上它们就是同一个文件，而 Core 不去 resolve 真实 inode——判不了是不是分开保存就按不可核，不折成"路径不同"`);
    }
  }
  // 基数上界锚 (b)：同一次读数里各区域必须报同一个基数。一次运行只有一张画布，两个不同的分母意味着
  // 至少一个区域的 areaFraction 是拿别处（或凭空放大）的像素数算的——放大分母就能把 77% 的遮罩报成 0.1%。
  if (declaredBases.size > 1) {
    const listed = [...declaredBases.entries()].sort((a, b) => a[0] - b[0]).map(([base, owners]) => `${base}（${owners.join('、')}）`);
    push(PIXEL.MASK, `这次读数里各区域声明的遮罩基数不一致：${listed.join(' vs ')}——一次运行只有一张画布，占比的分母必须同值。两个基数并存就说明至少一个区域的免检面积不是对这次真正比过的那帧像素算出来的，把这一格折成"占比很小"就是把宽遮罩洗白`);
  }
  for (const id of regionIds) if (!seenRegions.has(id)) push(PIXEL.REGION, `登记的授权区域 ${id} 在这次读数里根本没有：少一档就是少一份证据，不能折成"没有差异"`);

  const verdictState = problems.length ? (problems.some(row => PIXEL_UNVERIFIABLE.includes(row.code)) ? 'NOT_VERIFIABLE' : 'FAIL') : null;
  return { ok: !problems.length, problems, verdictState, regionIds: [...regionIds], regionsMeasured: [...seenRegions] };
}

// 逐条判据里真正咬住像素这一族的地方：合同不过 ⇒ 不许 PASS；DIFF ⇒ 具名红。
// "事先登记"的不可变性不靠自报时刻：锚是**现有真实调用链**——证据绑定要形状可核（inspectBinding 重算自摘要）、
// 它的 attempt 必须落在库里的真实归属里（classifyCase 之后的 shapeAttribution 管），且阈值登记件的摘要必须出现在这份绑定的 sourceDigests 里。
// 时刻那一格只是必要条件（可解析＋真时序），不是那把锚。
function classifyPixelCase(entry, observed, context = null) {
  const check = inspectPixelEvidence({ register: entry.pixel, reading: observed?.pixel ?? null });
  if (check.ok && String(observed?.verdict ?? '') === 'FAIL') return { state: 'FAIL', reason: `像素比较自己判了红：${observed.reason ?? '引擎给出 DIFF'}`, pixel: check };
  if (!check.ok) {
    const state = check.verdictState ?? 'NOT_VERIFIABLE';
    return { state, reason: `7.5 的像素合同不过：${check.problems.map(row => `${row.code}——${row.detail}`).join('；')}`, pixelProblems: check.problems };
  }
  if (!observed?.binding) return { state: 'NOT_VERIFIABLE', reason: '像素合同过了，但这条 PASS 没有证据绑定：登记件没被任何一次真实执行钉住，等于谁都能事后补一份' };
  const shape = inspectBinding(observed.binding);
  if (!shape.ok) {
    return { state: 'NOT_VERIFIABLE', reason: `像素合同过了，但承载它的证据绑定不成立：${shape.missing.length ? `缺 ${shape.missing.join('、')}` : ''}${shape.mismatched.length ? `；${shape.mismatched.join('、')}与重算值不符` : ''}——登记摘要不能挂在一份核不动的绑定上`, missing: shape.missing, mismatched: shape.mismatched };
  }
  const registerDigest = pixelRegisterDigest(entry.pixel);
  const sources = (observed.binding.sourceDigests ?? []).map(String);
  if (!sources.includes(registerDigest)) {
    return {
      state: 'NOT_VERIFIABLE',
      reason: `像素判据的证据绑定里没带阈值登记件的摘要（${registerDigest.slice(0, 12)}…）：登记必须被这次执行钉住，否则运行后改阈值／改区域不会让旧 PASS 失效`,
      registerDigest,
    };
  }
  // 字节锚（消费点做，不在比较函数里读文件系统）：制品与参考都走 7.4／7.7 那份现成的 readEvidence，
  // 它按登记的路径重读并重算摘要，缺文件报 MISSING、字节变了报 DRIFT。形状合法不等于文件在盘上、更不等于没被换过。
  const reading = observed.pixel ?? {};
  // 绑定的 files 是一份**逐条清单**，不是一本后写覆盖前写的 Map：`new Map(files.map(...))` 会把同一路径的前一条
  // 摘要静默丢掉，于是"读数与绑定不符"那一格就能被藏在重复登记后面（§9.5 第 5 条）。
  // 所以先按归一化路径查重（写法不同也算同一条路径），点名这条路径与两份摘要，再进逐制品核；
  // 同一条路径两份**相同**摘要也拒——一份清单里重复登记同一件文件本身就不是合法清单，留着它没人能说出钉的是哪一条。
  const declaredRows = new Map();
  const duplicatedPaths = [];
  for (const file of observed.binding.files ?? []) {
    const filePath = String(file?.path ?? '');
    const fileKey = normalizePath(filePath);
    const declaredRow = { path: filePath, sha256: String(file?.sha256 ?? '') };
    const priorRow = declaredRows.get(fileKey);
    if (priorRow) { duplicatedPaths.push({ key: fileKey, first: priorRow, second: declaredRow }); continue; }
    declaredRows.set(fileKey, declaredRow);
  }
  if (duplicatedPaths.length) {
    return {
      state: 'NOT_VERIFIABLE',
      reason: `这次绑定的 files 把同一条路径登记了两次（${duplicatedPaths.map(row => `${row.key}${row.first.path === row.second.path ? '' : `（写法 ${row.first.path} vs ${row.second.path}）}`}：前一条 ${row.first.sha256.slice(0, 12)}… 与 后一条 ${row.second.sha256.slice(0, 12)}…${row.first.sha256 === row.second.sha256 ? '（两份摘要相同，仍是重复登记）' : '（两份摘要不同）'}`).join('；')}）：绑定清单要逐条核，不许"后者覆盖前者"——同一路径两份摘要时说不清这次交付钉住的是哪一份字节，前一条被丢掉等于那处不符再没人查`,
      duplicatePaths: duplicatedPaths.map(row => ({ path: row.first.path, normalizedPath: row.key, firstSha256: row.first.sha256, secondSha256: row.second.sha256 })),
    };
  }
  const declared = new Map([...declaredRows.values()].map(row => [row.path, row.sha256]));
  const wanted = [];
  for (const region of reading.regions ?? []) {
    for (const [role, artifact] of Object.entries(region?.artifacts ?? {})) {
      if (artifact?.path) wanted.push({ label: `${region?.id}／${role}`, path: String(artifact.path), sha256: String(artifact.sha256 ?? '') });
    }
  }
  const unbound = wanted.filter(row => !declared.has(row.path));
  if (unbound.length) {
    return { state: 'NOT_VERIFIABLE', reason: `像素证据里这些文件没进这次绑定的 files（${unbound.map(row => row.label).join('、')}）：绑定没钉住它们，路径与摘要就只是读数自己写的`, unbound: unbound.map(row => row.label) };
  }
  const split = wanted.filter(row => declared.get(row.path) !== row.sha256);
  if (split.length) {
    return { state: 'NOT_VERIFIABLE', reason: `像素证据的摘要与绑定 files 里同一路径那份不符（${split.map(row => `${row.label}：读数 ${row.sha256.slice(0, 12)}… vs 绑定 ${String(declared.get(row.path)).slice(0, 12)}…`).join('；')}）：一处一个摘要就不是同一份证据`, split: split.map(row => row.label) };
  }
  const verified = readEvidence({ files: wanted.map(row => ({ path: row.path, sha256: row.sha256 })) });
  const unresolved = verified.checked.filter(row => row.state !== 'VERIFIED');
  if (verified.state !== 'VERIFIED' || unresolved.length) {
    return {
      state: 'NOT_VERIFIABLE',
      reason: `像素证据回到字节时不成立（${unresolved.length ? unresolved.map(row => `${String(row.path).split('/').pop()}→${row.state}`).join('、') : `整体 ${verified.state}`}）：readEvidence 现读重算不过就是这份证据没在盘上，或已漂移`,
      evidenceState: verified.state,
      unresolved: unresolved.map(row => ({ path: row.path, state: row.state })),
    };
  }
  // 参考的锚沿真实入口核，不再让读数多报一个字符串来自证：这条工作线在库里登记过的产物摘要（artifact_refs，
  // 同 project／task／revision 下**所有** attempt，COMMITTED／PREPARED／ROLLED_BACK／ORPHANED 一律算，不按 intent 过滤）
  // 里若有参考那份字节，"不可变参考"就是候选自己的输出。归属由 execute.mjs 从库里取，与 writtenByThisAttempt 的自报无关。
  // 为什么不按 intent 收窄：兄弟 attempt 提交同一份字节、提交后又回滚的字节、被对账标成孤立的字节，都还是这条工作线
  // 真产出过的字节；把它们排除在外就等于"换个 attempt 或换个意图再产一次"能绕开这把锚。
  // 台账锚缺位的三种调用方必须分开（各有成因，不折成同一种"跳过"）：
  // · 根本没给 context（classifyCase 的兼容直调形）：这一格维持既有行为，由 shapeAttribution 那一档自己去判——本轮不悄悄加宽；
  // · 给了 context 却没给 producedDigests：调用方自己放弃了这把锚，而合同已经过了，不许因此静默放行，具名不可核；
  // · 给了空数组（这条工作线在库里确实没有任何在册产物字节）：这一格沉默，它是真实核过的"没有产物"，不是缺位。
  const refDigest = String(reading.reference?.digest ?? '');
  if (context && typeof context === 'object' && !Array.isArray(context.producedDigests)) {
    return { state: 'NOT_VERIFIABLE', reason: `消费上下文只给了半个：context 在位但 producedDigests 缺位或不是数组（收到 ${show(context?.producedDigests)}）——这条工作线的在册产物摘要清单（artifact_refs：同 project／task／revision 下所有 attempt，不按 intent 过滤）是"参考不得是本次运行自己产出的字节"那把台账锚，锚没交付就不许把这条记成 PASS。绕过 execute.mjs 的调用方等于自己放弃这把锚：那份清单只能由库里取，不由读数自报`, referenceDigest: refDigest };
  }
  if (Array.isArray(context?.producedDigests) && context.producedDigests.map(String).includes(refDigest)) {
    return { state: 'NOT_VERIFIABLE', reason: `参考摘要 ${refDigest.slice(0, 12)}… 正是这条工作线登记在册的产物字节（artifact_refs：同 project／task／revision 下所有 attempt 的 COMMITTED／PREPARED／ROLLED_BACK／ORPHANED，不按 intent 过滤）：这次工作产出过的图不能同时当不可变参考，读数把 writtenByThisAttempt 写成 false、或换一条 attempt／换一个意图再登记同一份字节，都不改这一格`, referenceDigest: refDigest };
  }
  return null;
}


// 7.1 追溯性只描述"这一格登记的来源是什么、追不追得到"：值一律取登记项本身（观测/结果里自报的一律不认），
// 空白不算追得到；它是附加的如实说明，不改变任何判据状态，也不参与阻断规则。
const hasTraceableLeaf = value => {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasTraceableLeaf);
  if (value && typeof value === 'object') return Object.values(value).some(hasTraceableLeaf);
  return value !== null && value !== undefined;
};
export function sourceLineage(source) {
  const value = source ?? null;
  return { source: value, lineage: hasTraceableLeaf(value) ? 'TRACED' : 'UNTRACEABLE' };
}

export const MATRIX = Object.freeze({
  IDENTITY: 'MATRIX_IDENTITY_INCOMPLETE',
  STATE: 'MATRIX_STATE_INVALID',
  DUPLICATE: 'MATRIX_CASE_DUPLICATED',
  REQUIRED: 'MATRIX_REQUIRED_UNMET',
  APPLICABILITY: 'MATRIX_NOT_APPLICABLE_UNJUSTIFIED',
  BINDING: 'MATRIX_EVIDENCE_BINDING_MISSING',
});

export class MatrixFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'MatrixFailure';
    this.code = code;
    this.details = details;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const canonical = value => {
  const sort = node => {
    if (Array.isArray(node)) return node.map(sort);
    if (node && typeof node === 'object') return Object.fromEntries(Object.keys(node).sort().map(key => [key, sort(node[key])]));
    return node;
  };
  return JSON.stringify(sort(value));
};

// 每一项都必须"说了话"：空串、null、undefined 都不算身份，也不许被折成默认值。
export const CASE_IDENTITY_FIELDS = Object.freeze([
  'projectId', 'taskId', 'revision', 'routeTaskId', 'pageId', 'stateKey', 'viewport', 'dpr',
  'dataDigest', 'actionDigest', 'referenceDigest', 'candidateId', 'checkerId',
]);

export function caseIdentity(values = {}) {
  const missing = CASE_IDENTITY_FIELDS.filter(field => {
    const value = values[field];
    return value === undefined || value === null || (typeof value === 'string' && !value.trim());
  });
  if (missing.length) throw new MatrixFailure(MATRIX.IDENTITY, `矩阵 case 身份缺 ${missing.join('、')}：少一项就能让两次不同的验收共用同一份证据`, { missing });
  const identity = Object.fromEntries(CASE_IDENTITY_FIELDS.map(field => [field, typeof values[field] === 'string' ? values[field].trim() : values[field]]));
  if (!Number.isInteger(identity.revision) || identity.revision < 1) throw new MatrixFailure(MATRIX.IDENTITY, `revision 必须是 ≥1 的整数，收到 ${JSON.stringify(values.revision)}`);
  if (!Number.isFinite(identity.dpr) || identity.dpr <= 0) throw new MatrixFailure(MATRIX.IDENTITY, `DPR 必须是正数，收到 ${JSON.stringify(values.dpr)}`);
  return { identity, key: sha256(canonical({ schema: 'yondesign.acceptance-case-identity/v1', ...identity })) };
}

// 证据绑定：一条 PASS 必须指回"哪次执行、哪条事件、哪个文件摘要"，否则只是自我声明。
export function evidenceBinding({ attemptId, eventSeq, files = [], toolDigest, policyDigest, inputDigest, sourceDigests = [] }) {
  if (!attemptId || !Number.isInteger(eventSeq)) throw new MatrixFailure(MATRIX.BINDING, '证据绑定需要真实 attempt 与事件序号：缺任一项都不能登记 PASS');
  for (const file of files) {
    if (!file?.path || !/^[0-9a-f]{64}$/.test(String(file.sha256 ?? ''))) throw new MatrixFailure(MATRIX.BINDING, `证据文件要带路径与 64 位摘要：${JSON.stringify(file)}`);
    if (!path.isAbsolute(file.path)) throw new MatrixFailure(MATRIX.BINDING, `证据文件路径必须是绝对路径（相对路径会随工作目录改含义）：${file.path}`);
  }
  const missing = [['toolDigest', toolDigest], ['policyDigest', policyDigest], ['inputDigest', inputDigest]].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) throw new MatrixFailure(MATRIX.BINDING, `证据绑定缺 ${missing.join('、')}：改工具／改策略／改输入之后旧 PASS 要能被判失效，前提是把这三样钉进绑定`, { missing });
  return { attemptId, eventSeq, files, toolDigest, policyDigest, inputDigest, sourceDigests, digest: bindingDigest({ attemptId, eventSeq, files, toolDigest, policyDigest, inputDigest, sourceDigests }) };
}

// 摘要只由这份字段重算——绑定进门时要能被消费方独立重算，不然"带个对象"就等于"有证据"。
export function bindingDigest({ attemptId, eventSeq, files = [], toolDigest, policyDigest, inputDigest, sourceDigests = [] }) {
  return sha256(canonical({ schema: 'yondesign.acceptance-binding/v1', attemptId, eventSeq, files, toolDigest, policyDigest, inputDigest, sourceDigests }));
}

// 消费处的严格重核：不是判"有没有 binding"，而是逐字段核它是否还成立。
// 空对象、假 attempt、非整数事件号、缺摘要、相对路径、缺工具/策略/输入身份、自摘要对不上重算值，
// 任一条都返回具名缺件清单——PASS 不能只靠"声明了一个绑定"。
export function inspectBinding(binding) {
  const missing = [];
  if (!binding || typeof binding !== 'object' || Array.isArray(binding)) return { ok: false, missing: ['binding'], mismatched: [] };
  if (!binding.attemptId || !/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,120}$/.test(String(binding.attemptId))) missing.push('attemptId');
  if (!Number.isInteger(binding.eventSeq)) missing.push('eventSeq');
  if (!Array.isArray(binding.files) || !binding.files.length) missing.push('files');
  else binding.files.forEach((file, index) => {
    if (!file?.path || !path.isAbsolute(file.path)) missing.push(`files[${index}].path`);
    if (!/^[0-9a-f]{64}$/.test(String(file.sha256 ?? ''))) missing.push(`files[${index}].sha256`);
  });
  for (const field of ['toolDigest', 'policyDigest', 'inputDigest']) {
    if (!/^[0-9a-f]{64}$/.test(String(binding[field] ?? ''))) missing.push(field);
  }
  const recomputed = bindingDigest(binding);
  const mismatched = [];
  if (missing.length === 0 && binding.digest !== recomputed) mismatched.push('digest');
  return { ok: missing.length === 0 && mismatched.length === 0, missing, mismatched, recomputed };
}

// V5：普通（非像素）档凡在绑定里**真的声明了**证据文件，就把这份声明交回既有 readEvidence 现读重算——
// 复用它的状态与成因词（MISSING／DRIFT／MALFORMED），不新造一档，也不要求任意文件带图像元数据。
// 边界：清单为空或没声明 files 的，由 inspectBinding 既有那一格先拒（缺 files），这里不替谁补一份证据、也不冒"盘上没有"的说法。
function verifyDeclaredEvidence(bound) {
  const files = bound?.files;
  if (!Array.isArray(files) || !files.length) return null;
  const result = readEvidence({ files });
  const unresolved = (result.checked ?? []).filter(row => row.state !== 'VERIFIED');
  if (result.state === 'VERIFIED' && !unresolved.length) return null;
  const listed = unresolved.length
    ? unresolved.map(row => `${String(row.path).split('/').pop()}→${row.state}${row.reason ? `（${row.reason}）` : ''}`).join('、')
    : `整体 ${result.state}`;
  return {
    reason: `这条 PASS 声明的证据回到字节时不成立（${listed}）：readEvidence 现读重算不过就是那份证据没在盘上，或已与登记摘要不符——路径写进绑定不等于文件真的在那儿`,
    unresolved: unresolved.map(row => ({ path: row.path, state: row.state })),
  };
}

// 13.2：PASS 声明的证据回到字节后还要"说了话"才算数——readEvidence 的 bytes 只是**数量**不是正文，
// 空文档、纯空白、仅标题（ATX/Setext/空标题）都能带着合法 64-hex 摘要走完全链。
// 本函数**亲读字节、亲核盘上摘要与声明摘要一致**（不信任任何一层的读数）：
// 缺失／读错／两次核验之间被替换一律**具名拒**，绝不 continue 跳过——第一次核验过的内容
// 不能背书"此刻已经不在/已经不是它"的字节。只对文本文档档位收紧；二进制截图等按原契约
// 仍只核摘要（verifyDeclaredEvidence），不加语义判据。
const TEXT_DOC_EXTENSIONS = new Set(['.md', '.markdown', '.txt']);

// Markdown 正文判定（CommonMark 语义的最小确定子集）：
// · ATX 标题：行首 ≤3 空格 + 1-6 个 # + 空白或行尾——**空标题（只有 #）也算标题行**；
//   4 空格缩进是代码块（`#` 后不带空白是段落文本），都不能当标题剔掉；
// · Setext 标题：下划线行升为标题的是**紧邻的整个段落**（CommonMark 吸收全部段落行，
//   不是盲 pop 最后一行——否则多行段落标题会漏吃首行被误判成正文）；段落/缩进代码状态
//   显式跟踪：下划线只吃段落、绝不吞代码行；下划线与段落之间隔了空行/代码/围栏时按
//   水平线处理，前面已见的正文保持为正文；
// · 缩进代码（4 空格起）：代码正文；已开段落里的缩进行按懒续行算段落（CommonMark：
//   缩进代码块不能打断段落）；
// · 围栏代码块（```／~~~）：围栏内是代码正文——里面的 # 注释不是标题，代码行算正文；
//   闭合围栏必须同字符且**长度 ≥ 开启围栏**（短围栏不得提前闭合长围栏）。
function markdownBodyLines(text) {
  const out = [];
  let fence = null;       // 围栏字符 '`' 或 '~'
  let fenceLen = 0;       // 开启围栏长度（闭合围栏须 ≥ 此长度）
  let paragraph = false;  // 上一行属于开段落（Setext 下划线的候选宿主）
  let paraStart = -1;     // 开段落首行在 out 中的下标（Setext 需吸收整段）
  for (const line of text.split('\n')) {
    if (fence !== null) {
      const close = new RegExp(`^ {0,3}\\${fence}{${fenceLen},}\\s*$`).exec(line);
      if (close) { fence = null; paragraph = false; paraStart = -1; continue; }
      out.push(line); // 围栏内：代码正文
      continue;
    }
    const fenceOpen = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceOpen) { fence = fenceOpen[1][0]; fenceLen = fenceOpen[1].length; paragraph = false; paraStart = -1; continue; }
    if (line.trim() === '') { paragraph = false; paraStart = -1; continue; } // 空行断段（断 Setext）
    if (/^ {4,}/.test(line)) {
      out.push(line); // 懒续行或缩进代码，都是正文；都不做 Setext 宿主
      paragraph = false; paraStart = -1;
      continue;
    }
    if (/^ {0,3}#{1,6}(?:\s|$)/.test(line)) { paragraph = false; paraStart = -1; continue; } // ATX 标题（含空标题）
    if (/^ {0,3}(?:=+|-+)\s*$/.test(line)) {
      if (paragraph && paraStart >= 0) out.length = paraStart; // 整段升为 Setext 标题
      paragraph = false; paraStart = -1;
      continue;
    }
    if (!paragraph) { paraStart = out.length; paragraph = true; }
    out.push(line);
  }
  return out;
}
function markdownHasBody(text) {
  return markdownBodyLines(text).join('\n').trim().length > 0;
}

function verifyEvidenceSubstance(bound) {
  const files = bound?.files;
  if (!Array.isArray(files) || !files.length) return null;
  const hollow = [];
  for (const [index, entry] of files.entries()) {
    if (!entry?.path) continue;
    let bytes = null;
    try {
      bytes = fs.existsSync(entry.path) ? fs.readFileSync(entry.path) : null;
    } catch (error) {
      // 读错误（EACCES/ENOENT 竞态等）不许逃逸、更不许跳过：具名拒。
      hollow.push(`files[${index}] ${path.basename(String(entry.path))}→读取失败（${String(error?.code ?? error?.message)}）：两次核验之间文件不可读不能当作已核过`);
      continue;
    }
    if (bytes === null) {
      // 两次核验之间被删除：第一次核验在册不代表此刻仍在——具名拒，不跳过。
      hollow.push(`files[${index}] ${path.basename(String(entry.path))}→两次核验之间被删除（第一次核验在册不代表此刻仍在）`);
      continue;
    }
    if (sha256(bytes) !== entry.sha256) {
      // 两次核验之间字节被替换：第一次核验过的内容不能背书现在的字节——具名拒，不跳过。
      hollow.push(`files[${index}] ${path.basename(String(entry.path))}→两次核验之间字节被替换（现读摘要≠声明摘要）`);
      continue;
    }
    const extension = path.extname(String(entry.path)).toLowerCase();
    if (!TEXT_DOC_EXTENSIONS.has(extension)) continue; // 二进制等非文本文档：原契约，不加语义格
    if (bytes.length === 0) { hollow.push(`files[${index}] ${path.basename(String(entry.path))}→空文档（0 字节）`); continue; }
    const text = bytes.toString('utf8');
    if (text.trim() === '') { hollow.push(`files[${index}] ${path.basename(String(entry.path))}→纯空白（无任何非空白字符）`); continue; }
    if (extension !== '.txt' && !markdownHasBody(text)) hollow.push(`files[${index}] ${path.basename(String(entry.path))}→仅标题（剔除 ATX/Setext 标题行后无正文；围栏/缩进代码算正文）`);
  }
  if (!hollow.length) return null;
  return {
    reason: `这条 PASS 声明的证据文件没有实质内容（${hollow.join('、')}）：字节在盘≠内容在页，摘要自洽不能替"说了话"签字`,
    hollow,
  };
}

export function registerMatrix(document = {}) {
  const { version, cases = [], required = [] } = document;
  if (!version) throw new MatrixFailure(MATRIX.IDENTITY, '矩阵必须带版本：读侧要与写侧核同一版本');
  // 结构面按契约文件判（packages/core/schemas/acceptance-matrix.v1.schema.json 是唯一一份定义，这里不重写类型）：
  // 顶层缺键、cases 为空、状态不在七态词表里、身份形状不合、以及**拼错的键**——以前 `requird: true`
  // 只会静默当成"这条不必验"、顶层多一个错名键也没人管。因此核的是**调用方给的那份文档本身**，
  // 不是解构后重建的对象（重建会把错名键丢掉，那一档就成了白判）。
  // 兼容照旧：身份的嵌套形与历史平铺形都收（anyOf），不把任何一种既有写法改成新的拒因。
  // 跨字段与跨库的判断仍留在这段代码里，两边不并立成两套定义：身份唯一性、一个 id 承载两份身份、
  // N/A 的版本化理由、required 点名必须存在、基线四项锁定（execute.mjs）、attempt／候选归属与聚合结论。
  try {
    assertValid(loadSchema('acceptance-matrix.v1'), document, 'acceptance-matrix');
  } catch (error) {
    throw new MatrixFailure(MATRIX.IDENTITY, `矩阵文档不满足 ${MATRIX_SCHEMA}：${String(error.message).split('\n')[0]}`, { version, cases: cases.length, required: required.length });
  }
  const seen = new Map();
  const idOwners = new Map();
  const registered = cases.map(entry => {
    const { identity, key } = caseIdentity(entry.identity ?? entry);
    if (seen.has(key)) throw new MatrixFailure(MATRIX.DUPLICATE, `同一份身份被登记了两次：${seen.get(key)} 与 ${entry.id ?? '(无 id)'}`, { key, identity });
    seen.set(key, entry.id ?? key);
    const caseId = entry.id ?? `case-${key.slice(0, 10)}`;
    // 同一个 id 承载两份不同身份：一条观测就能同时"证明"两个候选/页面/状态。
    // 身份键才是判据归属，id 只是标签——要么 id 与身份一一对应，要么这矩阵不能用。
    const prior = idOwners.get(caseId);
    if (prior && prior !== key) throw new MatrixFailure(MATRIX.DUPLICATE, `case id ${caseId} 被用于两份不同身份（${prior} 与 ${key}）：一条结果会替两个候选/页面/状态签字，登记阶段就拒`, { caseId, firstIdentity: prior, secondIdentity: key });
    if (!prior) idOwners.set(caseId, key);
    const state = entry.state ?? 'NOT_RUN';
    if (!MATRIX_STATES.includes(state)) throw new MatrixFailure(MATRIX.STATE, `case 状态 ${state} 不在七态里`, { allowed: MATRIX_STATES });
    if (state === 'NOT_APPLICABLE' && !(saysSomething(entry.applicability?.reason) && saysSomething(entry.applicability?.version))) {
      throw new MatrixFailure(MATRIX.APPLICABILITY, `case ${entry.id} 判 N/A 必须给"版本化的适用理由"：删除失败项不是一种判据`, { reason: entry.applicability?.reason ?? null, version: entry.applicability?.version ?? null });
    }
    // 登记件里的品牌区域：契约表达不了"按 id 唯一"，这条跨字段规矩留在代码里（与身份唯一性同一档，不在两处各写一遍）。
    if (entry.pixel?.brandRegions?.length) {
      const regionIdList = entry.pixel.brandRegions.map(region => String(region?.id ?? ''));
      const duplicated = [...new Set(regionIdList.filter((id, index) => id && regionIdList.indexOf(id) !== index))];
      if (duplicated.length) throw new MatrixFailure(MATRIX.DUPLICATE, `case ${caseId} 的像素登记件里区域 ${duplicated.join('、')} 登记了多次：折成一条授权就少一份证据，却看着像齐的`, { caseId, duplicated });
      if (regionIdList.some(id => !id.trim())) throw new MatrixFailure(MATRIX.IDENTITY, `case ${caseId} 的像素登记件里有区域 id 是空白／缺位：匿名区域既无法授权，也无法与读数里的区域对上`, { caseId });
    }
    return { id: caseId, key, identity, state, required: Boolean(entry.required) || required.includes(entry.id), evidence: entry.evidence ?? null, reason: entry.reason ?? null, applicability: entry.applicability ?? null, source: entry.source ?? null, pixel: entry.pixel ?? null };
  });
  const unknownRequired = required.filter(id => !registered.some(row => row.id === id));
  if (unknownRequired.length) throw new MatrixFailure(MATRIX.IDENTITY, `required 点名了不存在的 case ${unknownRequired.join('、')}：不能拿一个没登记的项充数`);
  return { schemaVersion: MATRIX_SCHEMA, version, cases: registered, matrixDigest: sha256(canonical(registered)) };
}

// 单条判据的分类：四种"没做成"各归各的，不折成一团。
// context.attempts：消费方给的真实 attempt 归属表（attemptId → {projectId,taskId,revision,candidateId,maxEventSeq}），
// 传了就要核"这条绑定指的 attempt 真在这次验收的范围里"；没传也不能只判"binding 存在"。
export function classifyCase(entry, { observed, currentBinding = null, context = null } = {}) {
  if (entry.state === 'NOT_APPLICABLE') return { id: entry.id, state: 'NOT_APPLICABLE', reason: `适用理由（${entry.applicability.version}）：${entry.applicability.reason}` };
  if (!observed) return { id: entry.id, state: 'NOT_COVERED', reason: '这一档没有任何观测：矩阵里对应的必验项没有被场景覆盖，而不是"跑过了没结果"' };
  if (observed.executed === false) return { id: entry.id, state: 'NOT_RUN', reason: `场景登记了但没执行：${observed.reason ?? '执行器没给出这次运行'}` };
  if (observed.verifiable === false) return { id: entry.id, state: 'NOT_VERIFIABLE', reason: `已有结果但缺可核判据／证据：${observed.reason ?? '探针没有输出'}` };
  if (currentBinding && observed.binding && currentBinding.digest !== observed.binding.digest) {
    const changed = ['toolDigest', 'policyDigest', 'inputDigest', 'sourceDigests']
      .filter(field => canonical(currentBinding[field]) !== canonical(observed.binding[field]));
    return { id: entry.id, state: 'STALE', reason: `依据已失效（${changed.join('、') || '绑定摘要'}变了）：旧 PASS 不能替这一次说话`, changed };
  }
  // 7.5：这一档声明了像素合同，就先按像素合同判——绑定形状完好不代表像素可比。
  if (entry.pixel) {
    const pixel = classifyPixelCase(entry, observed, context);
    if (pixel) return { id: entry.id, ...pixel };
  }
  if (observed.verdict === 'FAIL') return { id: entry.id, state: 'FAIL', reason: observed.reason ?? '判据不通过' };
  if (observed.verdict === 'PASS') {
    if (!observed.binding) return { id: entry.id, state: 'NOT_VERIFIABLE', reason: '说是 PASS 但没有证据绑定：没有 attempt／事件／摘要的结论不入库' };
    const shape = inspectBinding(observed.binding);
    if (!shape.ok) {
      return {
        id: entry.id, state: 'NOT_VERIFIABLE',
        reason: `说是 PASS 但证据绑定不成立：${shape.missing.length ? `缺 ${shape.missing.join('、')}` : ''}${shape.mismatched.length ? `；${shape.mismatched.join('、')}与按绑定正文重算的摘要不符` : ''}——判"绑定这个字段在不在"不等于判"这条证据能不能核"`,
        missing: shape.missing, mismatched: shape.mismatched,
      };
    }
    const owned = context?.attempts ? shapeAttribution(entry, observed.binding, context) : null;
    if (owned) return owned;
    // 归属与形状都过了，才轮到字节：缺文件／漂移按既有词落 NOT_VERIFIABLE，不许留在 PASS。
    // 证据核验里的任何读取错误都在这里折成具名 NOT_VERIFIABLE，不逃逸 classifyCase。
    let physical = null;
    try {
      physical = verifyDeclaredEvidence(observed.binding);
    } catch (error) {
      return { id: entry.id, state: 'NOT_VERIFIABLE', reason: `说是 PASS 但证据字节核验读取失败（${String(error?.code ?? error?.message)}）：读不到的字节不能被当作已核过的证据`, readError: true };
    }
    if (physical) return { id: entry.id, state: 'NOT_VERIFIABLE', reason: physical.reason, unresolved: physical.unresolved };
    // 字节在场且与声明一致，还要"说了话"：空文档/纯空白/仅标题的文本文档不能替实质证据签字（13.2）；
    // 两次核验之间被删除/替换/读不了的同样具名拒，不跳过。
    let hollow = null;
    try {
      hollow = verifyEvidenceSubstance(observed.binding);
    } catch (error) {
      return { id: entry.id, state: 'NOT_VERIFIABLE', reason: `说是 PASS 但证据内容核验读取失败（${String(error?.code ?? error?.message)}）：读不到的字节不能被当作已核过的证据`, readError: true };
    }
    if (hollow) return { id: entry.id, state: 'NOT_VERIFIABLE', reason: hollow.reason, hollow: hollow.hollow };
    return { id: entry.id, state: 'PASS', reason: null, binding: observed.binding };
  }
  return { id: entry.id, state: 'NOT_RUN', reason: observed.reason ?? '这次执行没有给出结论' };
}

// 绑定声称的 attempt 必须在这次验收的真实归属里，且与 case 身份的 project/task/revision/candidate 对得上。
function shapeAttribution(entry, binding, context) {
  const record = context.attempts.get(binding.attemptId) ?? null;
  if (!record) return { id: entry.id, state: 'NOT_VERIFIABLE', reason: `证据绑定指的 attempt ${binding.attemptId} 不在这次验收的真实归属里：一条不在库里的执行不能签字`, attemptId: binding.attemptId };
  const mismatched = [['projectId', entry.identity.projectId], ['taskId', entry.identity.taskId], ['revision', entry.identity.revision], ['candidateId', entry.identity.candidateId]]
    .filter(([field, expected]) => record[field] !== undefined && record[field] !== null && String(record[field]) !== String(expected))
    .map(([field]) => field);
  if (mismatched.length) return { id: entry.id, state: 'NOT_VERIFIABLE', reason: `证据绑定的 attempt 与 case 身份不符（${mismatched.join('、')}）：跨任务／跨修订／跨候选的证据不能互相顶替`, mismatched, attempt: record };
  if (Number.isInteger(record.maxEventSeq) && binding.eventSeq > record.maxEventSeq) return { id: entry.id, state: 'NOT_VERIFIABLE', reason: `证据绑定的事件序号 ${binding.eventSeq} 在这条 attempt 的真实水位（${record.maxEventSeq}）之外：绑定不能指向一条还没发生的事件`, attemptId: binding.attemptId };
  return null;
}

// 聚合：required 全部 PASS 或"有版本化理由的 N/A"才算通过；其余状态一律阻断并各自留原因。
export function aggregateMatrix({ matrix, results }) {
  const byId = new Map();
  for (const row of results) {
    // 一条观测只能归一个 case：同一个 id 出现两次结果，说明有人拿一份证据替多项签字。
    if (byId.has(row.id)) throw new MatrixFailure(MATRIX.DUPLICATE, `结果里 case ${row.id} 出现了 ${byId.get(row.id).length + 1} 份观测：聚合要求一对一，多份观测要各自带自己的身份`, { id: row.id });
    byId.set(row.id, row);
  }
  const usedBindings = new Map();
  const rows = matrix.cases.map(entry => {
    const row = byId.get(entry.id);
    if (!row) throw new MatrixFailure(MATRIX.STATE, `case ${entry.id} 没有分类结果：缺判据不等于通过`);
    const merged = { ...row, required: entry.required, identityKey: entry.key, ...sourceLineage(entry.source) };
    if (row.identityKey && row.identityKey !== entry.key) {
      merged.state = 'NOT_VERIFIABLE';
      merged.reason = `这份结果自称身份 ${String(row.identityKey).slice(0, 12)}…，与登记的 case ${entry.id} 身份 ${entry.key.slice(0, 12)}… 不符：结果不能挂到别的身份上`;
      merged.claimedIdentityKey = row.identityKey;
    }
    // 同一份证据绑定被复用到第二个 case：后面那条一律不可核。
    const bindingKey = merged.binding?.digest ?? null;
    if (bindingKey) {
      if (usedBindings.has(bindingKey)) {
        merged.state = 'NOT_VERIFIABLE';
        merged.reason = `这份证据绑定已被 ${usedBindings.get(bindingKey)} 使用：一次执行的记录不能同时替两个 case 签字`;
      } else usedBindings.set(bindingKey, entry.id);
    }
    return merged;
  });
  const blocking = rows.filter(row => row.required && !['PASS', 'NOT_APPLICABLE'].includes(row.state));
  const verdict = blocking.length ? 'BLOCKED' : rows.some(row => row.state === 'FAIL') ? 'FAIL' : 'PASS';
  return {
    verdict,
    matrixDigest: matrix.matrixDigest,
    matrixVersion: matrix.version,
    counts: MATRIX_STATES.reduce((sum, state) => ({ ...sum, [state]: rows.filter(row => row.state === state).length }), {}),
    blocking: blocking.map(row => ({ id: row.id, state: row.state, reason: row.reason ?? null, source: row.source, lineage: row.lineage })),
    rows,
  };
}
