// H07 构建入口「业务流程图：生成／不生成」：两段分开，顺序有约束。
// 第一段 resolveBusinessFlowDiagramChoice＝构建前门：只解析选择（CLI／plan／同修订复用）、只判合法性、只写这一条选择记录；
//   它绝不调用图能力，也必须在 materialize/build/publish 之前跑完——交互态拿不到选择时当场拒，交付目录一字节都不该动。
// 第二段 executeBusinessFlowDiagramStage＝图环节执行与页面回执：只吃门给出的 decision，把 generate 分支的制图跑完并把四态如实记账；
//   它留在原位置（页面已生成、回执组装之前），因为图要绑真实页面与操作状态；skip／未选择在这里只记档不调用。
// 相对 LV 候选（/private/tmp/lvbatch01/impl-repo/…produce.mjs :67-69）的三点纠正仍在同一处模块里做：
// ① 全仓一个选项名 --business-flow-diagram；旧名 --diagram-choice 不静默接受，具名指引到规范名；
// ② 没拿到选择时不许折成 SKIPPED（那等于替用户选了"不生成"）⇒ 如实 NOT_SPECIFIED／legacy，且不调用图能力；
// ③ 复用记录必须绑 task/revision：同修订才复用，换修订要点名 revision-mismatch（不是"没记录"）。
// ④ 身份只有两档，不许猜：受绑运行由宿主交来的 runtime.binding 主体定 task/revision，
//   门自己再核一次"这份身份说的就是这个修订"，不符就在构建前具名拒；独立运行只按 plan 身份运行，
//   它拿不到任何可信上下文，所以不宣称能发现某个没传给它的修订，也不去读库、不自造绑定。
// ⑤ 写侧目录与 DAG 读侧目录必须是同一个约定（choiceDirFor），否则门记的那条选择永远没人能读到。
import fs from 'node:fs/promises';
import path from 'node:path';
import { STATE_DIR } from '../../core/src/legacy-compat.mjs';
import { LEGACY_STATE_DIRS } from '../../core/src/product-identity.mjs';
import { currentRevision, loadRevision } from './diagram-runtime/store.mjs';
import { parseDrawio } from './diagram-runtime/xml.mjs';
import { assertFlowTargetBinding, bindFlowTarget, createPageGraph, digest, pageGraphDifferences, pageMapSha256, validatePageMap } from './page-graph-contract.mjs';

const CHOICES = ['generate', 'skip'];
const DIRECTORY = 'business-flow-diagram';
// 新选择记录只写入当前 BIP 状态根；读取仍显式承接 YonDesign 与
// SmartBuilder 的既有记录，且命中旧记录后会在本次新根写一条可审计的复用记录。
// 复用图环节输入：门的记录只存选择是不够的——第二次运行没写 plan.businessFlowDiagram 时，
// 光沿用 choice 会让图环节拿不到任何输入，只能报「缺少 xmlFile」。所以登记那一次顺手把
// 「这一次到底用了哪份图稿/绑定」按内容摘要记进同一条选择记录；复用时按摘要重核，
// 字节变了、文件没了、路径越界都对不上账，一律照实落 NOT_COMPLETED，绝不拿旧图冒充新图。
function flowSpecFromPlan(plan) {
  const spec = plan?.businessFlowDiagram;
  if (!spec || typeof spec.xmlFile !== 'string' || !spec.xmlFile.trim()) return null;
  return {
    diagramId: typeof spec.diagramId === 'string' && spec.diagramId.trim() ? spec.diagramId : 'business-flow',
    xmlFile: spec.xmlFile,
    metadataFile: typeof spec.metadataFile === 'string' && spec.metadataFile.trim() ? spec.metadataFile : null,
    baseRevision: spec.baseRevision ?? null,
    // 计划自己带的 project 是 checkpoint 的落点之一（独立跑法就靠它），归一化时不能丢掉。
    project: typeof spec.project === 'string' && spec.project.trim() ? spec.project : null,
  };
}

function insidePlan(planDirectory, rel, label) {
  if (typeof rel !== 'string' || !rel.trim()) return null;
  if (path.isAbsolute(rel)) return { ok: false, reason: `登记/复用的 ${label} 必须是计划目录内的相对路径（拿到绝对路径 ${rel}）` };
  const abs = path.resolve(planDirectory, rel);
  const root = path.resolve(planDirectory);
  if (abs !== root && !abs.startsWith(root + path.sep)) return { ok: false, reason: `登记/复用的 ${label} 越出计划目录：${rel}` };
  return { ok: true, abs };
}

// 只在门能真读到输入时登记摘要；读不到或越界就不写 inputs（宁可之后如实报缺，也不记一份核不了的凭据）。
async function captureFlowInputs({ plan, readInput, planDirectory }) {
  const spec = flowSpecFromPlan(plan);
  if (!spec || typeof readInput !== 'function' || typeof planDirectory !== 'string' || !planDirectory) return null;
  const xml = insidePlan(planDirectory, spec.xmlFile, 'xmlFile');
  if (!xml?.ok) return null;
  const captured = { ...spec, xmlSha256: null, metadataSha256: null, capturedAt: new Date().toISOString() };
  try { captured.xmlSha256 = digest(await readInput(spec.xmlFile, 'xmlFile')); } catch { return null; }
  if (spec.metadataFile) {
    const meta = insidePlan(planDirectory, spec.metadataFile, 'metadataFile');
    if (!meta.ok) return null;
    try { captured.metadataSha256 = digest(await readInput(spec.metadataFile, 'metadataFile')); } catch { return null; }
  }
  return captured;
}

// 指针字段＝「这一跑用的是哪一份输入」。沿用记录时这些字段必须逐项相符，
// 改任一项都是换输入，换输入必须走一次显式重选，不能让隐式沿用悄悄带走核对。
const POINTER_FIELDS = ['diagramId', 'xmlFile', 'metadataFile', 'baseRevision'];
const pointerSnapshot = inputs => inputs ? Object.fromEntries(POINTER_FIELDS.map(field => [field, inputs[field] ?? null])) : null;
function pointerDifferences(recorded, declared) {
  if (!declared) return [];
  if (!recorded) return ['登记里没有可比对的输入凭据，换输入必须先显式重选'];
  const left = pointerSnapshot(recorded), right = pointerSnapshot(declared);
  return Object.keys(right).filter(field => String(left[field]) !== String(right[field]))
    .map(field => field + ': 登记 ' + JSON.stringify(left[field]) + ' ≠ 本次 ' + JSON.stringify(right[field]));
}

export function choiceDirFor(projectDirectory) {
  if (typeof projectDirectory !== 'string' || !projectDirectory) throw new Error('choiceDirFor 需要一个真实项目目录：不拿空值凑出默认路径');
  return path.join(projectDirectory, STATE_DIR);
}

export function legacyChoiceDirsFor(projectDirectory) {
  if (typeof projectDirectory !== 'string' || !projectDirectory) throw new Error('legacyChoiceDirsFor 需要一个真实项目目录');
  return LEGACY_STATE_DIRS.map(name => path.join(projectDirectory, name));
}

// 受绑身份的自核：身份来源、taskId/revision 与本次门的键必须逐项相符。
// 这一处故意放在门里而不是调用方——调用方"算了两遍各用一套"正是这类缺陷的成因。
function assertIdentity({ identity, taskId, revision }) {
  if (identity === null || identity === undefined) return { source: 'plan-identity', attemptId: null };
  if (typeof identity !== 'object' || !('source' in identity)) throw new Error('传入的身份形状不认识：' + JSON.stringify(identity));
  if (identity.source === 'plan-identity') return { source: 'plan-identity', attemptId: identity.attemptId ?? null };
  if (identity.source !== 'runtime-binding') throw new Error('身份来源只承认 runtime-binding 或 plan-identity（实得 ' + JSON.stringify(identity.source) + '）：不认的来源不配当可信上下文');
  if (!identity.attemptId) throw new Error('受绑身份缺 attemptId：没有真实尝试就没有可核的主体');
  if (String(identity.taskId) !== String(taskId) || Number(identity.revision) !== Number(revision)) {
    throw new Error('业务流程图选择的身份与本次运行不符：门要记的是 ' + String(taskId) + '／r' + String(revision)
      + '，运行绑定给的是 ' + String(identity.taskId) + '／r' + Number(identity.revision) + '（attempt ' + String(identity.attemptId) + '）'
      + '：受绑运行只认 runtime.binding 的 task/revision，plan 正文里的修订与它不符就不能把选择记下去（构建前拒，不落任何选择记录）');
  }
  return { source: 'runtime-binding', attemptId: identity.attemptId };
}

export function choiceFileFor(dir, { taskId, revision }) {
  return dir + '/' + DIRECTORY + '/' + String(taskId) + '__r' + String(revision) + '.json';
}

async function readRecord(file, fs) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; }
}

// 同一 task 的既有记录（按修订倒序）：换修订时要能点名"上一条是哪一修订"，不能只说没记录。
async function recordsForTask({ dir, legacyDirs = [], fs, taskId }) {
  const rows = [];
  for (const root of [...new Set([dir, ...legacyDirs])]) {
    let names = [];
    try { names = await fs.readdir(root + '/' + DIRECTORY); } catch { continue; }
    for (const name of names.filter(entry => entry.startsWith(taskId + '__r') && entry.endsWith('.json'))) {
      const record = await readRecord(root + '/' + DIRECTORY + '/' + name, fs);
      if (record) rows.push({ file: root + '/' + DIRECTORY + '/' + name, legacy: root !== dir, ...record });
    }
  }
  return rows.sort((a, b) => Number(b.revision) - Number(a.revision));
}

// 解析优先级：CLI > 当前 plan 的 businessFlowDiagram.choice > 同 task 同修订的复用记录。
// 交互且三处都没有 ⇒ 当场拒绝并显示两个可选值（把选择留给用户，不替他决定）。
export async function resolveBusinessFlowDiagramChoice({ argv, plan, fs, dir, legacyDirs = [], taskId, revision, interactive = false, identity = null, readInput = null, planDirectory = null }) {
  const checkedIdentity = assertIdentity({ identity, taskId, revision });
  if (argv.includes('--diagram-choice')) throw new Error('--diagram-choice 已并入 --business-flow-diagram generate|skip：请改用规范名（一次运行只允许有一套图选择）');
  const flagIndex = argv.indexOf('--business-flow-diagram');
  if (flagIndex >= 0) {
    const cli = argv[flagIndex + 1];
    if (cli === undefined || String(cli).startsWith('--') || !CHOICES.includes(String(cli))) {
      throw new Error('--business-flow-diagram 只能是 generate 或 skip（当前 ' + JSON.stringify(cli === undefined ? '(缺值)' : cli) + '）：缺值不等于没写这一项，也不许被读成另一个选项');
    }
  }
  const cli = flagIndex >= 0 ? argv[flagIndex + 1] : undefined;
  const fromPlan = plan?.businessFlowDiagram?.choice;
  if (fromPlan !== undefined && !CHOICES.includes(String(fromPlan))) throw new Error('plan.businessFlowDiagram.choice 只能是 generate 或 skip（当前 ' + JSON.stringify(fromPlan) + '）');
  let resolved = null;
  let source = null;
  let mismatch = null;
  let reusedInputs = null;
  if (CHOICES.includes(String(cli))) { resolved = String(cli); source = 'cli'; }
  else if (CHOICES.includes(String(fromPlan))) { resolved = String(fromPlan); source = 'plan'; }
  const file = choiceFileFor(dir, { taskId, revision });
  if (!resolved) {
    const sameRevision = await readRecord(file, fs);
    if (sameRevision && CHOICES.includes(sameRevision.choice) && sameRevision.taskId === taskId && Number(sameRevision.revision) === Number(revision)) {
      resolved = sameRevision.choice; source = 'reused-same-revision'; reusedInputs = sameRevision.inputs ?? null;
    } else {
      const legacySameRevision = (await Promise.all([...new Set(legacyDirs)].map(async legacyDir => ({ legacyDir, record: await readRecord(choiceFileFor(legacyDir, { taskId, revision }), fs) })))).find(row => row.record && CHOICES.includes(row.record.choice) && row.record.taskId === taskId && Number(row.record.revision) === Number(revision));
      if (legacySameRevision) {
        resolved = legacySameRevision.record.choice;
        source = 'reused-legacy-state';
        reusedInputs = legacySameRevision.record.inputs ?? null;
      }
      const prior = (await recordsForTask({ dir, legacyDirs, fs, taskId }))[0] ?? null;
      if (prior) {
        // 有更早修订的记录：只记线索，不提前返回——否则交互用户换修订就被静默跳过提问。
        if (!resolved) {
          source = 'revision-mismatch';
          mismatch = { cacheRevision: prior.revision ?? null, cachedChoice: prior.choice ?? null };
        }
      }
    }
  }
  if (!resolved) {
    // 交互态：不管有没有别的修订记录过，都必须像第一次一样把选择摆到用户面前。
    if (interactive) throw new Error('构建入口必须先做业务流程图选择：--business-flow-diagram generate（生成，复用既有 Drawio checkpoint 能力）｜skip（不生成，已有图稿原样保留）');
    return { choice: null, source: mismatch ? 'revision-mismatch' : 'not-specified', file, ...(mismatch ? { cacheRevision: mismatch.cacheRevision, cachedChoice: mismatch.cachedChoice, wantedRevision: revision } : {}) };
  }
  await fs.mkdir(dir + '/' + DIRECTORY, { recursive: true });
  // 同修订同选择：这条记录里的 decidedVia／decidedAt 记的是"这一选择当初经何途径、于何时定下"。
  // 后一次运行只是复用它，就不该把凭据改成自己这一跑的解析路径；
  // 决策确实变了才重写，并重写沿用既有语义：新选择带自己这一跑的 decidedVia／decidedAt。
  const existing = await readRecord(file, fs);
  const sameDecision = existing && CHOICES.includes(existing.choice) && String(existing.taskId) === String(taskId)
    && Number(existing.revision) === Number(revision) && String(existing.choice) === resolved;
  const explicitChoice = source === 'cli' || source === 'plan';
  const planFlow = flowSpecFromPlan(plan);
  // 只有"这一跑自己做了选择"才允许写凭据：沿用记录的跑法一个字都不改，recordUnchanged 才是事实。
  const capturedInputs = explicitChoice ? await captureFlowInputs({ plan, readInput, planDirectory }) : null;
  if (sameDecision) {
    if (!explicitChoice) {
      const drift = pointerDifferences(existing.inputs, planFlow);
      if (drift.length) throw new Error('业务流程图选择是本修订沿用来的（' + source + '），但计划同时改了图环节输入：' + drift.join('；')
        + '。沿用不改记录也不按新输入出图；要换图稿/绑定/diagram 请先显式重选（--business-flow-diagram generate 或在 plan 里写 choice）');
      return { choice: existing.choice, source, file, recordUnchanged: true, decidedVia: existing.decidedVia ?? null, decidedAt: existing.decidedAt ?? null, identitySource: checkedIdentity.source, attemptId: checkedIdentity.attemptId, inputs: existing.inputs ?? null };
    }
    const inputsMoved = !!capturedInputs && (JSON.stringify(pointerSnapshot(capturedInputs)) !== JSON.stringify(pointerSnapshot(existing.inputs))
      || capturedInputs.xmlSha256 !== existing.inputs?.xmlSha256 || capturedInputs.metadataSha256 !== existing.inputs?.metadataSha256);
    if (inputsMoved) {
      // 显式重选且输入（指针或字节）真的变了：更新凭据，并把 decidedVia/decidedAt 重写为这一次。
      await fs.writeFile(file, JSON.stringify({ ...existing, inputs: capturedInputs, decidedVia: source, decidedAt: new Date().toISOString() }, null, 2) + '\n');
      return { choice: existing.choice, source, file, recordUnchanged: false, inputsUpdated: true, decidedVia: source, decidedAt: existing.decidedAt ?? null, identitySource: checkedIdentity.source, attemptId: checkedIdentity.attemptId, inputs: capturedInputs };
    }
    return { choice: existing.choice, source, file, recordUnchanged: true, decidedVia: existing.decidedVia ?? null, decidedAt: existing.decidedAt ?? null, identitySource: checkedIdentity.source, attemptId: checkedIdentity.attemptId, inputs: existing.inputs ?? null };
  }
  // 没做过选择的写记录（旧状态根沿用）时，把沿用到的那一份凭据原样搬进来，
  // 新根这条记录才不会声称"可复用"却拿不出可比对的字节。
  const recordedInputs = capturedInputs ?? reusedInputs ?? null;
  await fs.writeFile(file, JSON.stringify({ choice: resolved, taskId, revision, decidedVia: source, decidedAt: new Date().toISOString(), identitySource: checkedIdentity.source, attemptId: checkedIdentity.attemptId, ...(recordedInputs ? { inputs: recordedInputs } : {}) }, null, 2) + '\n');
  return { choice: resolved, source, file, recordUnchanged: false, identitySource: checkedIdentity.source, attemptId: checkedIdentity.attemptId, inputs: recordedInputs };
}

// 门没拿到选择时的四态之一：非交互旧调用走 NOT_SPECIFIED，页面路径不变，已有图稿不动。
function notSpecifiedFromDecision(decision) {
  const reason = decision.source === 'revision-mismatch'
    ? '构建入口未获得本修订的业务流程图选择：同一任务在修订 ' + (decision.cacheRevision ?? '?') + ' 记录过 \'' + (decision.cachedChoice ?? '?') + '\'，按修订隔离不自动继承；本次非交互调用按未选择记录，页面构建继续，已有图稿不动'
    : '构建入口未获得业务流程图选择（这个任务／修订没有任何记录）：本次非交互调用按未选择记录，页面构建继续，已有图稿不动';
  return { status: 'NOT_SPECIFIED', diagramInvoked: false, reason, reuseFile: decision.file, reuseSource: decision.source, cacheRevision: decision.cacheRevision ?? null, cachedChoice: decision.cachedChoice ?? null };
}

// 第二段：图环节执行与页面回执。只接受第一段门的产物；不接受"还没解析"的输入。
// COMPLETED 的判据是盘上事实（生产 loadRevision 读回：目录存在、manifest 身份相符、逐文件 SHA-256 一致），
// 不是 checkpoint 的自报字段；登记成功也不等于完成——还须有至少一个业务顶点（vertex:true，root cell 0/1 不算）
// 和至少一条指向真实业务顶点的绑定。缺任一形状都抛进既有 catch，按 NOT_COMPLETED 如实落 reason，不开绕过开关。
function flowInputs({ planSha256, templateBaselineSha256 }) {
  return {
    schemaVersion: 1,
    kind: 'business-flow-inputs',
    planSha256,
    templateBaselineSha256,
  };
}

// `delivery-manifest.json` does not hash itself, so this is the only safe point
// to add run-specific plan/baseline provenance without invalidating its file set.
// The page map itself is emitted by the product builder from the real page models
// and workbench host; this function refuses to invent or repair one downstream.
export async function prepareBusinessFlowPageContext({ delivery, planSha256, templateBaselineSha256, diagramChoice = null }) {
  if (typeof delivery !== 'string' || !delivery) throw new Error('页面图合同需要已构建的 delivery 目录');
  const manifestFile = path.join(delivery, 'delivery-manifest.json');
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8')); }
  catch (error) { throw new Error(`读取交付清单失败：${error.message}`); }
  const pageMap = validatePageMap(manifest.pageMap);
  const actualPageMapSha256 = pageMapSha256(pageMap);
  if (manifest.pageMapSha256 !== actualPageMapSha256) throw new Error('交付清单 pageMapSha256 与页面映射实际字节不一致');
  const inputs = flowInputs({ planSha256, templateBaselineSha256 });
  if (diagramChoice != null && !['generate', 'skip'].includes(diagramChoice)) throw new Error('业务流程图选择必须为 generate 或 skip');
  if (diagramChoice != null) manifest.businessFlowIntent = { schemaVersion: 1, choice: diagramChoice };
  if (JSON.stringify(manifest.businessFlowInputs) !== JSON.stringify(inputs)) {
    manifest.businessFlowInputs = inputs;
    await fs.writeFile(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  } else if (diagramChoice != null) {
    await fs.writeFile(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  }
  const manifestBytes = await fs.readFile(manifestFile);
  const pageGraph = createPageGraph({
    planSha256,
    pageMapSha256: actualPageMapSha256,
    templateBaselineSha256,
    deliveryManifestSha256: digest(manifestBytes),
    pageMap,
  });
  return { delivery, manifestFile, manifestSha256: pageGraph.deliveryManifestSha256, pageMap, pageGraph };
}

function bindMetadataToPageContext(metadata, pageContext) {
  if (!pageContext) return metadata;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new Error('业务流程图 metadata 必须是对象，才能绑定页面图合同');
  return {
    ...metadata,
    pageGraph: pageContext.pageGraph,
    nodes: (metadata.nodes || []).map(node => ({
      ...node,
      targets: (node.targets || []).map(target => bindFlowTarget(target, pageContext.pageMap)),
    })),
  };
}

// A current page graph proves both the generated workbench entry and the
// delivery provenance.  Old standalone diagram bindings deliberately remain
// LEGACY rather than being retroactively rejected.
export function assessBusinessFlowPageGraph({ bindings, pageContext }) {
  if (!pageContext) return { status: 'LEGACY', reasons: [] };
  const recorded = bindings?.pageGraph;
  if (!recorded) return { status: 'STALE', reasons: [{ field: 'pageGraph', reason: '流程图未记录页面图合同' }] };
  try {
    const differences = pageGraphDifferences(recorded, pageContext.pageGraph);
    if (differences.length) return { status: 'STALE', reasons: differences };
    for (const node of bindings.nodes || []) for (const target of node.targets || []) assertFlowTargetBinding(target, pageContext.pageMap);
    return { status: 'CURRENT', reasons: [] };
  } catch (error) {
    return { status: 'STALE', reasons: [{ field: 'binding', reason: error?.message ?? String(error) }] };
  }
}

function withPageGraph(stage, pageContext) {
  return pageContext ? { ...stage, pageGraph: pageContext.pageGraph } : stage;
}

export async function executeBusinessFlowDiagramStage({ decision, plan, checkpoint, readDiagramInput, project, pageContext = null, planDirectory = null }) {
  if (!decision || typeof decision !== 'object' || !('choice' in decision)) throw new Error('executeBusinessFlowDiagramStage 需要构建前门返回的 decision（{choice,…}）：不能拿未解析的输入直接跑图环节');
  if (decision.choice === null) return withPageGraph(notSpecifiedFromDecision(decision), pageContext);
  if (decision.choice === 'skip') return withPageGraph({ status: 'SKIPPED', choice: 'skip', diagramInvoked: false, reason: '用户显式选择不生成：不启动制图，已有图稿与 checkpoint 原样保留', reuseFile: decision.file, decidedVia: decision.source }, pageContext);
  if (decision.choice !== 'generate') throw new Error('门返回了词表外的选择 ' + JSON.stringify(decision.choice) + '：图环节不猜这是什么');
  // 计划这一跑自己写了输入就以计划为准；只有计划没写、而门拿得到同修订的登记输入时，才按登记复用。
  const planSpec = flowSpecFromPlan(plan);
  const spec = planSpec ?? decision.inputs ?? {};
  // 是不是沿用，看来路而不是看这次计划有没有写路径：隐式来路一律按登记凭据核，
  // 想靠带路径的计划字段绕过核对，在门那里就被要求先显式重选。
  const implicitReuse = decision.source !== 'cli' && decision.source !== 'plan';
  const reusedInputs = implicitReuse && decision.inputs ? decision.inputs : null;
  const diagramId = spec.diagramId ?? 'business-flow';
  try {
    if (implicitReuse && planSpec && reusedInputs) {
      // 只在"决策里真的带着登记凭据"时做指针核对：模板 DAG 那条来路（flowchartChoiceFor）只把选择带过来、
      // 没有凭据，那份计划字段就是它自己的输入，按原有形状核（顶点＋绑定＋盘上摘要），不能在这里当成"沿用"拒掉。
      const drift = pointerDifferences(reusedInputs, planSpec);
      if (drift.length) throw new Error('沿用的图环节输入与本次计划点名的不一致：' + drift.join('；')
        + '（隐式沿用不改输入也不换图，请先显式重选）');
    }
    // 没显式声明父修订时一律接盘上当头版本：空盘就是 null（正常新图不变），
    // 已有修订则续链，不伪装成"无父修订"的第一版。
    const headProject = project ?? spec.project;
    const headForBase = spec.baseRevision == null && typeof headProject === 'string' && headProject
      ? await currentRevision(headProject, diagramId) : null;   // 没有可用项目目录时不猜父修订，交给 checkpoint 自己具名拒
    let baseRevision = spec.baseRevision ?? headForBase?.sourceRevision ?? null;
    if (reusedInputs) {
      // 登记时 captureFlowInputs 只会在真读到 xmlFile 的情况下写凭据，所以这里 xml 是硬要求；
      // metadataFile 按计划一样是可选的（没有绑定时后面的绑定核对会自己拒），不能在这里凭空要求。
      if (!reusedInputs.xmlFile) throw new Error('复用记录里没有可复用的图稿输入（xmlFile 缺失）：不能凭空造一份图');
      if (typeof readDiagramInput !== 'function') throw new Error('没有读输入的句柄，无法核过再复用登记的那一份图稿');
    }
    const xml = await readDiagramInput(spec.xmlFile, reusedInputs ? '复用的 xmlFile' : 'xmlFile');
    if (reusedInputs?.xmlSha256) {
      const actual = digest(xml);
      if (actual !== reusedInputs.xmlSha256) throw new Error('复用的图稿字节与登记那一次不符（登记 ' + String(reusedInputs.xmlSha256).slice(0, 12) + '…，本次 ' + actual.slice(0, 12) + '…）：不能拿改动过的图冒充登记的那一份');
    }
    const metadata = bindMetadataToPageContext(spec.metadataFile ? JSON.parse(await (async () => {
      const text = await readDiagramInput(spec.metadataFile, reusedInputs ? '复用的 metadataFile' : 'metadataFile');
      if (reusedInputs?.metadataSha256) {
        const actual = digest(text);
        if (actual !== reusedInputs.metadataSha256) throw new Error('复用的绑定字节与登记那一次不符（登记 ' + String(reusedInputs.metadataSha256).slice(0, 12) + '…，本次 ' + actual.slice(0, 12) + '…）');
      }
      return text;
    })()) : null, pageContext);
    // 计划目录是图稿作者写 locator 的基准（图稿与绑定通常同目录）；没有它时 store 只按项目根解析，
    // 传了它才不会把作者的合法相对路径当成"越界/读不到"误拒。
    const out = await checkpoint({ project: project ?? spec.project, diagramId, xml, metadata, baseRevision, authoredSourceRoot: planDirectory ?? null });
    const sourceRevision = out?.sourceRevision ?? null;
    if (!sourceRevision) throw new Error('checkpoint 没返回 sourceRevision：这一格不能写成已完成');
    if (!project && !spec.project) throw new Error('缺 project：checkpoint 必须落在本次构建的项目目录里');
    const { loaded, vertices, bound, freshness, sourceProvenance } = await verifyBusinessFlowCheckpoint({ project: project ?? spec.project, diagramId, sourceRevision, pageContext });
    if (freshness.status === 'STALE') return withPageGraph({ status: 'STALE', choice: 'generate', diagramId, sourceRevision, diagramInvoked: true, reason: '页面图合同已过期：' + freshness.reasons.map(item => item.reason || item.field).join('；'), decidedVia: decision.source, manifestSha256: loaded.manifestSha256, drawioSha256: loaded.manifest.drawioSha256, businessVertices: vertices.size, boundBusinessNodes: bound.length, freshness, sourceProvenance }, pageContext);
    return withPageGraph({ status: 'COMPLETED', choice: 'generate', diagramId, sourceRevision, diagramInvoked: true, decidedVia: decision.source, manifestSha256: loaded.manifestSha256, drawioSha256: loaded.manifest.drawioSha256, businessVertices: vertices.size, boundBusinessNodes: bound.length, freshness, sourceProvenance }, pageContext);
  } catch (error) {
    return withPageGraph({ status: 'NOT_COMPLETED', choice: 'generate', diagramId, diagramInvoked: true, sourceRevision: null, reason: '图环节未完成：' + (error?.message ?? String(error)), decidedVia: decision.source, sourceProvenance: { status: 'NOT_MEASURED', note: '图环节未完成，修订记录没落盘，来源核验无从谈起' } }, pageContext);
  }
}

// 修订记录里的来源核验结论（盘上那份 source-check.json 才是事实源，不是这一跑"打算核过"）。
// NOT_MEASURED 与 NOT_VERIFIABLE 是两个事实：前者=根本没有这份记录（旧包/迁移前的图存），
// 后者=有记录但里面的来源对不上任何可比对字节，不许混成一格。
function sourceProvenanceOf(loaded) {
  const audit = loaded?.sourceCheck?.sourceAudit;
  if (!audit) return { status: 'NOT_MEASURED', note: '该修订没有 source-check.json 或其中没有来源核验结论（迁移前的历史图存）：既不能称已核，也不能称未核' };
  return { status: audit.status, declared: audit.declared, verified: audit.verified, mechanicalOnly: audit.mechanicalOnly === true,
    claimsSourceVerification: audit.status === 'VERIFIED', note: audit.note, entries: audit.entries,
    fromStore: loaded.sourceCheck?.generator ?? null };
}

export async function verifyBusinessFlowCheckpoint({ project, diagramId, sourceRevision, pageContext = null }) {
    const loaded = await loadRevision(project, diagramId, sourceRevision);
    // 业务顶点必须从盘上 diagram.drawio 的实字节重新解析取（生产现成 parseDrawio），
    // 不能直接信 checkpoint 写的 graph.json——回调可以在 checkpoint 落盘后改写 graph.json
    // 并同步刷新 source-manifest 的 hashes.bindingsSha256，令 loadRevision 的逐文件哈希与
    // 自报 graph 双双自洽（独立验收反例 forgery.mjs 实测如此）。parseDrawio 与 checkpoint 登记
    // graph.json 用的是同一函数（store.mjs:24→:44），所以正例盘上 graph≡重解析、口径不变。
    const vertices = new Set();
    for (const page of parseDrawio(loaded.xml).pages ?? []) for (const cell of page.cells ?? []) if (cell.vertex === true) vertices.add(`${page.id}\u0000${cell.id}`);
    if (vertices.size === 0) throw new Error(`盘上修订 ${sourceRevision} 的业务顶点为 0（root cell 0/1 是结构件，不算业务图形）：登记成功不等于图环节完成，空骨架不能写成 COMPLETED`);
    const bound = (loaded.bindings?.nodes ?? []).filter(node => vertices.has(`${node.pageId}\u0000${node.cellId}`));
    if (bound.length === 0) throw new Error(`盘上修订 ${sourceRevision} 没有任何绑定指向真实业务顶点（业务顶点 ${vertices.size} 个，nodes 绑定命中 0 条）：不能写成 COMPLETED`);
    const freshness = assessBusinessFlowPageGraph({ bindings: loaded.bindings, pageContext });
    return { loaded, vertices, bound, freshness, sourceProvenance: sourceProvenanceOf(loaded) };
}
