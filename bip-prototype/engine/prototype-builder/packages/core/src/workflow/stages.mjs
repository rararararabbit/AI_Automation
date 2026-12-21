// YonDesign 13.1「design-workflow-stages」最小阶段契约 / DAG 编排（repo-stage-contract 唯一工作根新增文件）。
// 纯契约层：defineStageContract（缺依赖 / 环 / 重复定义 / 非法顺序拒绝）+ nextReady + blockedStages；
// 执行层 executeStageDag：只做编排，实际执行委托现有 RunStore 的 openAttempt / commitTransition / insertEvent
// （attempt 状态机、expectedRevision 写权、owner 领取、event_id 唯一即事件重放防重），不新建执行器/数据库/schema。
import crypto from 'node:crypto';
import fs from 'node:fs';
import { openAttempt, commitTransition, insertEvent, attemptRow, StoreFailure } from '../task-runtime/store.mjs';
import { attemptOutputRoot } from '../task-runtime/artifact-store.mjs';
import { artifactRead } from '../workbench/routes.mjs';

export const STAGE_CONTRACT_SCHEMA = 'yondesign.stage-contract/v1';

// ── 13.1 阶段声明（通用义务种类，Core 不认任何产品阶段名）────────────────
// 声明只说"这个阶段要求什么"；是否满足必须由执行结果＋库内登记＋盘上字节核出来。
// 六类义务沿用规范术语：inputs 必需输入 / artifacts 必需产物 / source 来源 /
// gates 质量门禁（quality 是人读陈述，gates 才是可机器核的那一份）/
// applicability 适用性（条件适用必须给理由与所复用的有效前置）/ recovery 恢复条件。
export const STAGE_DECLARATION_KEYS = Object.freeze(['inputs', 'artifacts', 'quality', 'gates', 'source', 'applicability', 'recovery', 'contentVerifier']);
const DECL_NAME = /^[A-Za-z0-9._-]{1,80}$/;
const DECL_LOGICAL_PATH = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._/\-]{1,300}$/;

function declFail(stageId, key, reason) {
  return new StageContractFailure('DECLARATION_INVALID', `阶段 ${stageId} 的声明 ${key} 不合法：${reason}`);
}

function requireNameList(stageId, key, value) {
  if (!Array.isArray(value)) throw declFail(stageId, key, '必须是数组');
  return value.map(item => {
    if (typeof item !== 'string') throw declFail(stageId, key, `条目必须是字符串（收到 ${JSON.stringify(item)}）`);
    if (key === 'artifacts' ? !DECL_LOGICAL_PATH.test(item) : !DECL_NAME.test(item)) {
      throw declFail(stageId, key, key === 'artifacts'
        ? `产物逻辑路径必须是登记根内的相对安全路径（收到 ${JSON.stringify(item)}）`
        : `条目必须是安全名（收到 ${JSON.stringify(item)}）`);
    }
    return item;
  });
}

function requireProse(stageId, key, value) {
  if (typeof value !== 'string' || !value.trim()) throw declFail(stageId, key, '必须是非空文本陈述');
  return value.trim();
}

// 只规范化已出现的键：一个都没出现 → null，该阶段保持旧行为（旧纯 id/deps 契约不被强制升级）。
function normalizeDeclarations(stageId, stage) {
  const present = STAGE_DECLARATION_KEYS.filter(key => stage[key] !== undefined);
  if (present.length === 0) return null;
  const out = {};
  for (const key of present) {
    if (key === 'inputs' || key === 'artifacts' || key === 'gates') out[key] = requireNameList(stageId, key, stage[key]);
    else if (key === 'quality' || key === 'recovery' || key === 'contentVerifier') out[key] = requireProse(stageId, key, stage[key]);
    else if (key === 'source') {
      const value = stage[key];
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw declFail(stageId, 'source', '必须是 { ref, kind } 对象');
      const extra = Object.keys(value).filter(k => k !== 'ref' && k !== 'kind');
      if (extra.length) throw declFail(stageId, 'source', `不接受额外键 ${extra.join('／')}（来源摘要属运行事实，不进声明）`);
      if (typeof value.ref !== 'string' || !DECL_NAME.test(value.ref)) throw declFail(stageId, 'source', `ref 必须是安全名（收到 ${JSON.stringify(value.ref)}）`);
      if (typeof value.kind !== 'string' || !value.kind.trim()) throw declFail(stageId, 'source', 'kind 必须是非空来源种类');
      out.source = { ref: value.ref, kind: value.kind.trim() };
    } else if (key === 'applicability') {
      const value = stage[key];
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw declFail(stageId, 'applicability', '必须是 { conditional, decidedBy } 对象');
      const extra = Object.keys(value).filter(k => k !== 'conditional' && k !== 'decidedBy');
      if (extra.length) throw declFail(stageId, 'applicability', `不接受额外键 ${extra.join('／')}（理由与复用凭据属运行事实）`);
      if (value.conditional !== true) throw declFail(stageId, 'applicability', 'conditional 只能是 true：无条件适用的阶段不必声明它');
      if (typeof value.decidedBy !== 'string' || !value.decidedBy.trim()) throw declFail(stageId, 'applicability', 'decidedBy 必须点名由哪一份事实决定适用性');
      out.applicability = { conditional: true, decidedBy: value.decidedBy.trim() };
    }
  }
  return Object.freeze(out);
}

// 哪些声明会真的改变运行：空数组/无该键就不加对应核验（"声明为空"绕过的是本批义务，模板完整声明已挡住）。
function obligationsOf(declarations) {
  if (!declarations) return null;
  const pre = {
    inputs: [...(declarations.inputs ?? [])],
    source: declarations.source ?? null,
    applicability: declarations.applicability ?? null,
  };
  const post = { artifacts: [...(declarations.artifacts ?? [])], gates: [...(declarations.gates ?? [])] };
  return {
    needsFacts: pre.inputs.length > 0 || pre.source !== null || pre.applicability !== null,
    needsCompletion: post.artifacts.length > 0 || post.gates.length > 0 || Boolean(declarations.contentVerifier),
    pre, post,
  };
}

// Core 亲自核出来的事实里，事件正文里这几个键只能由编排写：执行体在 detail 里同名的键先剥掉，
// 不然"自称 notApplicable:true / __factsDigest:…"就能把编排的见证换成自己的说法。
const CORE_RESERVED_DETAIL_KEYS = Object.freeze(['__inputDigest', '__factsDigest', '__declarations', '__verifiedFacts', 'notApplicable', 'completionRefusals']);
function stripReserved(detail) {
  const source = detail && typeof detail === 'object' ? detail : {};
  const rest = { ...source };
  for (const key of CORE_RESERVED_DETAIL_KEYS) delete rest[key];
  return rest;
}

const sha256Hex = value => crypto.createHash('sha256').update(value).digest('hex');
// 重放摘要按"键序无关"的稳定序列哈希：事实包由不同构造路径拼出来时键序可能不同，
// 直接 JSON.stringify 会让同字节同登记身份的重放假报漂移。
function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalJson);
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalJson(value[key])]));
}
// 摘要里只留内容身份与登记身份，绝不留绝对路径：临时根换位置不该把合法重放顶成漂移，
// 也不该把一次性路径钉进 durable 见证。
const FACT_PATH_KEYS = new Set(['file', 'rootPath', 'root_path', 'candidate', 'receiptPath']);
function factsProjection(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(factsProjection);
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (FACT_PATH_KEYS.has(key)) continue;
    out[key] = factsProjection(item);
  }
  return out;
}
function readInputBytes(file) {
  if (typeof file !== 'string' || !file) return null;
  try { const bytes = fs.readFileSync(file); return { bytes, sha256: sha256Hex(bytes) }; } catch { return null; }
}

// 可信产物读取：按 (本 attempt, 登记根, 逻辑路径) 取登记身份，再交给既有 artifactRead 现读盘上字节
// ——COMMITTED 意图、路径不越根、字节与登记摘要逐字相符、归属项目对得上，任一不符都不算已交付。
// subject 是**本次运行**的主体 { taskId, revision }：给了就要核引用 attempt 属于同一 task 与同一 revision。
// 只核 projectId 不够——同一项目里另一个任务的产物、或同一任务旧修订的产物，都能顶着"已交付"过输入门
// （spec design-task-context:30「不得跨任务拼接证据」；跨修订沿 workflow/review.mjs 的 REVISION_MISMATCH 先例）。
// 注意这道门核的是 task/revision，**不是** attemptId：同一任务同一修订下引用另一个上游 attempt 是合法复用，
// 收紧成"必须当前 attempt"会把正常的阶段间上游引用一起拒掉。
// subject 为 null 表示调用点读的就是本次运行自己那个 attempt（主体由构造保证），无跨主体可言。
export function verifiedStageArtifacts(store, { attemptId, projectId, logicalPaths = null, subject = null }) {
  const attempt = attemptRow(store, attemptId);
  // 这两条形如"整次读取无从发生"的缺项没有具体逻辑路径可指：logicalPath 明确留 null，
  // 由逐名核验那一段按阶段声明点名，别让调用方把 name:null 读成"缺一个叫 undefined 的产物"。
  if (!attempt) return { root: null, verified: {}, refused: [{ logicalPath: null, reason: 'ARTIFACT_ATTEMPT_MISSING' }] };
  if (subject) {
    const wantedTask = String(subject.taskId ?? '');
    const wantedRevision = Number(subject.revision);
    const gotTask = String(attempt.task_id ?? '');
    const gotRevision = Number(attempt.revision);
    // 主体缺项本身就是缺项：拿不到本次 task/revision 就无从比对，不能当成"比对通过"。
    if (!wantedTask || !Number.isFinite(wantedRevision)) {
      return { root: null, verified: {}, refused: [{ logicalPath: null, reason: 'ARTIFACT_SUBJECT_UNBOUND',
        detail: { wantedTaskId: wantedTask || null, wantedRevision: Number.isFinite(wantedRevision) ? wantedRevision : null } }] };
    }
    if (gotTask !== wantedTask) {
      return { root: null, verified: {}, refused: [{ logicalPath: null, reason: 'ARTIFACT_SUBJECT_TASK_MISMATCH',
        detail: { attemptId, attemptTaskId: gotTask, attemptRevision: gotRevision, wantedTaskId: wantedTask, wantedRevision, projectId: attempt.project_id ?? null } }] };
    }
    if (gotRevision !== wantedRevision) {
      return { root: null, verified: {}, refused: [{ logicalPath: null, reason: 'ARTIFACT_SUBJECT_REVISION_MISMATCH',
        detail: { attemptId, attemptTaskId: gotTask, attemptRevision: gotRevision, wantedTaskId: wantedTask, wantedRevision } }] };
    }
  }
  if (!attempt.output_root) return { root: null, verified: {}, refused: [{ logicalPath: null, reason: 'ARTIFACT_ROOT_UNBOUND' }] };
  const wanted = logicalPaths === null ? null : new Set(logicalPaths);
  const rows = store.db.prepare(
    'SELECT artifact_id AS artifactId, logical_path AS logicalPath FROM artifact_refs WHERE attempt_id = ? AND root_path = ?'
  ).all(attemptId, attempt.output_root);
  const verified = {};
  const refused = [];
  for (const row of rows) {
    if (wanted && !wanted.has(row.logicalPath)) continue;
    const read = artifactRead(store, { artifactId: row.artifactId, projectId });
    if (read.state !== 'AVAILABLE' || read.attemptId !== attemptId || read.ownerId !== projectId) {
      refused.push({ logicalPath: row.logicalPath, artifactId: row.artifactId, state: read.state ?? 'UNREADABLE', reason: read.reason ?? '产物未通过既有读取核验' });
      continue;
    }
    verified[row.logicalPath] = { artifactId: row.artifactId, sha256: read.sha256, bytes: read.bytes, committedSeq: read.committedSeq };
  }
  return { root: attempt.output_root, verified, refused };
}

// 一条"输入／来源"事实的核验：调用方只能指出字节在哪（盘上文件，或某次 attempt 登记过的逻辑路径），
// 摘要必须由 Core 自己现算；它给的期望值只当对照，不符即点名——不把 fileExists/validated 这类自报布尔当证据。
// artifact 形走既有可信读取（库内 COMMITTED 登记＋盘上逐字节＋不越根＋归属核），上游阶段的产物因此
// 不需要有人先知道它在哪个绝对路径上——那正是"路径进摘要"会造成假漂移的地方。
function resolveExpected(store, { projectId, subject = null }, name, given, kind, missing) {
  const point = (reason) => { missing.push({ kind, name, reason }); return null; };
  if (!given || typeof given !== 'object') {
    return point(kind === 'input' ? '缺必需输入：没有给出文件，也没有给出已登记产物的引用，不调用执行体' : '缺有效来源：没有给出文件，也没有给出已登记产物的引用');
  }
  const unexpected = Object.keys(given).filter(key => !['file', 'sha256', 'artifact'].includes(key));
  if (unexpected.length) return point(`事实只许给 file／sha256（对照）／artifact，多出 ${unexpected.join('／')}：自报布尔与结论不进事实`);
  const expected = given.sha256;
  if (expected !== undefined && typeof expected !== 'string') return point(`期望摘要必须是字符串，收到 ${JSON.stringify(expected)}`);
  if (given.artifact !== undefined) {
    const ref = given.artifact;
    if (!ref || typeof ref !== 'object' || typeof ref.attemptId !== 'string' || !ref.attemptId || typeof ref.logicalPath !== 'string' || !ref.logicalPath) {
      return point('artifact 引用必须给 { attemptId, logicalPath }：没有登记身份就没有可核的字节');
    }
    const read = verifiedStageArtifacts(store, { attemptId: ref.attemptId, projectId, logicalPaths: [ref.logicalPath], subject });
    const fact = read.verified[ref.logicalPath];
    if (!fact) {
      const refusal = read.refused?.[0] ?? null;
      const why = refusal?.reason ?? (read.root === null ? '登记根不在库里' : '未同时通过库内登记与盘上字节核验');
      // 主体不符是**另一种**缺项，不能被折进"文件存在不等于已交付"那句通用文案里：
      // 它说的是"这份产物确实是已交付的，但属于别的任务／别的修订"，把实测身份写进拒因，
      // 读报告的人才分得清这是身份门拦下的，还是字节／登记门拦下的。
      const detail = refusal?.detail ?? null;
      if (why === 'ARTIFACT_SUBJECT_TASK_MISMATCH' && detail) {
        return point(`引用的产物属于同一项目下的另一个任务：attempt ${ref.attemptId} 绑 task ${detail.attemptTaskId}／revision ${detail.attemptRevision}，本次运行是 task ${detail.wantedTaskId}／revision ${detail.wantedRevision}；跨任务不得拼接证据（${why}）`);
      }
      if (why === 'ARTIFACT_SUBJECT_REVISION_MISMATCH' && detail) {
        return point(`引用的产物属于任务 ${detail.attemptTaskId} 的旧修订：attempt ${ref.attemptId} 绑 revision ${detail.attemptRevision}，本次运行是 revision ${detail.wantedRevision}；旧修订的产物不默认共享给新修订（${why}）`);
      }
      if (why === 'ARTIFACT_SUBJECT_UNBOUND') {
        return point(`本次运行没有可比对的 task／revision 主体，无法核验引用的 attempt 属于谁：不拿"没主体"当"主体相符"（${why}）`);
      }
      return point(`引用的登记产物未通过既有读取核验（${why}）：文件存在不等于已交付`);
    }
    if (expected !== undefined && expected !== fact.sha256) {
      return point(`期望摘要 ${String(expected).slice(0, 12)}… 与 Core 现读的 ${fact.sha256.slice(0, 12)}… 不符`);
    }
    return { logicalPath: ref.logicalPath, fromAttemptId: ref.attemptId, ...fact };
  }
  const read = readInputBytes(given.file);
  if (!read) return point('文件缺失或不可读：缺必需输入／有效来源，不调用执行体');
  if (expected !== undefined && expected !== read.sha256) {
    return point(`期望摘要 ${String(expected).slice(0, 12)}… 与 Core 现算的 ${read.sha256.slice(0, 12)}… 不符`);
  }
  return { file: given.file, sha256: read.sha256, bytes: read.bytes };
}

// 声明义务的核验：调用方只能指出字节在哪、复用了哪一次 attempt 的哪个逻辑路径；
// 摘要、COMMITTED 意图与盘上字节一致性一律由 Core 现读现算。缺任一项就点名缺项（不猜、不补造）。
function checkDeclaredFacts(store, { projectId, taskId, revision, stageId, declarations, obligations, facts }) {
  const missing = [];
  // 本次运行的主体：只往下传 Core 自己就有的 task/revision（RunStore 的列），不掺任何产品字段，
  // 适配层与 Core 的边界不动。引用别的 attempt 的产物时必须属于同一主体。
  const subject = { taskId, revision };
  const given = facts && typeof facts === 'object' ? facts : null;
  if (!given) {
    return { ok: false, verified: null, missing: [{ kind: 'facts', name: stageId, reason: 'resolveStageFacts 没返回事实包：声明不能被自报布尔替代' }] };
  }
  const verified = { inputs: {}, source: null, applicability: null };
  for (const name of obligations.pre.inputs) {
    const row = resolveExpected(store, { projectId, subject }, name, given.inputs?.[name], 'input', missing);
    if (row) verified.inputs[name] = row;
  }
  const sourceDecl = obligations.pre.source;
  if (sourceDecl) {
    if (given.source?.ref !== sourceDecl.ref) {
      missing.push({ kind: 'source', name: sourceDecl.ref, reason: `声明要求来源种类 ${sourceDecl.kind}，事实没给出同一 ref 指向的字节` });
    } else {
      const { ref: _declaredRef, ...sourcePoint } = given.source;
      const row = resolveExpected(store, { projectId, subject }, sourceDecl.ref, sourcePoint, 'source', missing);
      if (row) verified.source = { ref: sourceDecl.ref, kind: sourceDecl.kind, ...row };
    }
  }
  const applicabilityDecl = obligations.pre.applicability;
  if (applicabilityDecl) {
    const givenApp = given.applicability;
    if (!givenApp || typeof givenApp.applicable !== 'boolean') {
      missing.push({ kind: 'applicability', name: applicabilityDecl.decidedBy, reason: '条件适用阶段没给出 applicable 布尔：Core 不替调用方决定适用与否' });
    } else if (givenApp.applicable === true) {
      verified.applicability = { applicable: true };
    } else {
      const reason = typeof givenApp.reason === 'string' ? givenApp.reason.trim() : '';
      if (!reason) missing.push({ kind: 'applicability', name: 'reason', reason: '标为不适用必须给理由：空理由不构成跳过依据' });
      const byName = new Map((Array.isArray(givenApp.reuses) ? givenApp.reuses : [])
        .filter(row => row && typeof row.artifact === 'string').map(row => [row.artifact, row]));
      const reuses = {};
      for (const artifact of (declarations.artifacts ?? [])) {
        const reuse = byName.get(artifact);
        if (typeof reuse?.attemptId !== 'string' || !reuse.attemptId) {
          missing.push({ kind: 'reuse', name: artifact, reason: '不适用必须点名所复用的有效前置产物（attemptId＋逻辑路径）' });
          continue;
        }
        const read = verifiedStageArtifacts(store, { attemptId: reuse.attemptId, projectId, logicalPaths: [artifact], subject });
        const fact = read.verified[artifact];
        if (!fact) {
          // 先看有没有具体拒因：主体不符时 read.root 也是 null，若按旧写法直接落到
          // "attempt 或登记根不在库里"，就把身份门的拒绝错记成"库里没这条"——归错账。
          const refusal = read.refused?.[0] ?? null;
          const why = refusal?.reason ?? (read.root === null ? '复用凭据的 attempt 或登记根不在库里' : '未同时通过库内登记与盘上字节核验');
          const d = refusal?.detail ?? null;
          const subjectNote = d && (why === 'ARTIFACT_SUBJECT_TASK_MISMATCH' || why === 'ARTIFACT_SUBJECT_REVISION_MISMATCH')
            ? `（该 attempt 绑 task ${d.attemptTaskId}／revision ${d.attemptRevision}，本次运行是 task ${d.wantedTaskId}／revision ${d.wantedRevision}）`
            : '';
          missing.push({ kind: 'reuse', name: artifact, reason: `复用凭据未通过既有产物读取：${why}${subjectNote}` });
          continue;
        }
        reuses[artifact] = { fromAttemptId: reuse.attemptId, ...fact };
      }
      // 不适用不豁免声明门禁：每条门禁都要引用上面已核过的复用产物，缺 PASS 事实或缺引用即点名。
      const gateFacts = Array.isArray(givenApp.gates) ? givenApp.gates : [];
      const gateRows = [];
      for (const gate of (declarations.gates ?? [])) {
        const row = gateFacts.find(item => item?.name === gate && item?.status === 'PASS');
        if (!row) { missing.push({ kind: 'gate', name: gate, reason: '不适用不能绕过已声明的门禁：没有 PASS 的门禁事实' }); continue; }
        if (!row.artifact || !reuses[row.artifact]) {
          missing.push({
            kind: 'gate', name: gate,
            reason: row.artifact
              ? `门禁引用的 ${row.artifact} 不是已核验的复用产物：自报不算证据`
              : '门禁事实没点名所引用的复用产物：没有引用对象就无从核对它是不是已核验的那一份',
          });
          continue;
        }
        // status 一起带上：完成核验读的就是这一份，省掉"前核说 PASS、后核只看 {name,artifact} 再判缺 PASS"的自相矛盾。
        gateRows.push({ name: gate, artifact: row.artifact, status: 'PASS' });
      }
      verified.applicability = { applicable: false, reason, reuses, gates: gateRows };
    }
  }
  return { ok: missing.length === 0, verified, missing };
}

// 完成核验：声明的必需产物必须经既有 artifactRead 双核（登记 COMMITTED＋盘上逐字节相符）；
// 声明的门禁必须由执行结果给出 PASS，且引用的产物是 Core 自己核过的那一份。
async function checkCompletionFacts(store, { projectId, taskId, revision, attemptId, declarations, obligations, preFacts, outcome, notApplicable, completionVerifiers }) {
  const missing = [];
  const artifacts = {};
  if (notApplicable) {
    for (const name of obligations.post.artifacts) {
      const fact = preFacts?.applicability?.reuses?.[name];
      if (!fact) { missing.push({ kind: 'artifact', name, reason: '不适用阶段没有已核验的复用产物可顶替必需产物' }); continue; }
      artifacts[name] = fact;
    }
  } else {
    const read = verifiedStageArtifacts(store, { attemptId, projectId, logicalPaths: obligations.post.artifacts });
    // logicalPath 为 null 的两条形（缺 attempt／缺登记根）不指名任何产物：逐名那一段会按声明点名，
    // 免得缺项清单里冒出一条 name 缺失的"artifact:undefined"。
    for (const row of (read.refused ?? [])) {
      if (!row.logicalPath) continue;
      missing.push({ kind: 'artifact', name: row.logicalPath, reason: `登记存在但未通过既有读取核验（${row.state}）：${row.reason}` });
    }
    const unboundReason = (read.refused ?? []).find(row => !row.logicalPath)?.reason ?? null;
    for (const name of obligations.post.artifacts) {
      const fact = read.verified[name];
      if (!fact) {
        if (!missing.some(row => row.kind === 'artifact' && row.name === name)) {
          missing.push({ kind: 'artifact', name, reason: read.root === null
            ? `${unboundReason ?? 'ARTIFACT_ROOT_UNBOUND'}：本阶段 attempt 没有可核的登记，产物无处可验，文件存在也不等于已交付`
            : '没有 COMMITTED 登记＋盘上字节相符的这份产物' });
        }
        continue;
      }
      artifacts[name] = fact;
    }
  }
  const reportedGates = notApplicable ? (preFacts?.applicability?.gates ?? []) : (outcome?.detail?.gates ?? []);
  const gates = [];
  for (const gate of obligations.post.gates) {
    if (!Array.isArray(reportedGates)) { missing.push({ kind: 'gate', name: gate, reason: '执行结果没带门禁事实' }); continue; }
    const row = reportedGates.find(item => item?.name === gate);
    if (!row) { missing.push({ kind: 'gate', name: gate, reason: '声明的门禁没有对应事实：不接受 validated:true 这类自报布尔' }); continue; }
    if (!notApplicable) {
      const extra = Object.keys(row).filter(key => !['name', 'artifact', 'status'].includes(key));
      if (extra.length) { missing.push({ kind: 'gate', name: gate, reason: `门禁事实只许给 {name, artifact, status}，多出 ${extra.join('／')}：自报布尔与结论不当作证据` }); continue; }
    }
    if (row.status !== 'PASS') { missing.push({ kind: 'gate', name: gate, reason: `门禁状态是 ${JSON.stringify(row.status)}，不是 PASS` }); continue; }
    if (typeof row.artifact !== 'string' || !row.artifact) {
      missing.push({ kind: 'gate', name: gate, reason: '门禁事实没点名所引用的产物：没有引用对象就无从核对它是不是已核验的那一份' });
      continue;
    }
    if (!artifacts[row.artifact]) { missing.push({ kind: 'gate', name: gate, reason: `门禁引用的 ${row.artifact} 不在已核验产物里：引用不匹配` }); continue; }
    gates.push({ name: gate, artifact: row.artifact, status: 'PASS' });
  }
  let content = null;
  if (declarations.contentVerifier) {
    const verifier = completionVerifiers?.[declarations.contentVerifier];
    if (typeof verifier !== 'function') missing.push({ kind: 'content', name: declarations.contentVerifier, reason: '可信宿主未装配必需内容校验器，runner PASS不能替代' });
    else if (!missing.length) {
      try {
        content = await verifier({ store, projectId, taskId, revision, attemptId, artifacts, notApplicable, preFacts });
        if (!content || content.ok !== true) missing.push({ kind: 'content', name: declarations.contentVerifier, reason: content?.reason ?? '内容校验未通过' });
      } catch (error) { missing.push({ kind: 'content', name: declarations.contentVerifier, reason: String(error?.message ?? error) }); }
    }
  }
  return { ok: missing.length === 0, missing, verified: { artifacts, gates, ...(content ? { content } : {}) } };
}

// 声明身份＋已核事实一起进的重放摘要：pre 是输入/来源/适用性，post 是产物与门禁引用。
// 哈希前先做路径无关投影＋键序规范化：同字节换临时根必须仍能合法幂等，反之内容或登记身份一变就必然漂移。
const factsDigestOf = (pre, post) => sha256Hex(JSON.stringify(canonicalJson({
  pre: factsProjection(pre ?? null), post: factsProjection(post ?? null),
})));


export class StageContractFailure extends Error {
  constructor(code, message, detail = null) {
    super(message);
    this.name = 'StageContractFailure';
    this.code = code;
    this.detail = detail;
  }
}

function detectCycle(stagesById, stageId, visiting, visited, chain) {
  if (visiting.has(stageId)) {
    const cut = chain.indexOf(stageId);
    const cycle = cut >= 0 ? [...chain.slice(cut), stageId] : [...chain, stageId];
    throw new StageContractFailure('CYCLE', `阶段依赖成环：${cycle.join(' → ')}`);
  }
  if (visited.has(stageId)) return;
  visiting.add(stageId);
  const deps = stagesById.get(stageId).deps;
  for (const dep of deps) {
    detectCycle(stagesById, dep, visiting, visited, [...chain, stageId]);
  }
  visiting.delete(stageId);
  visited.add(stageId);
}

// 契约校验：阶段非空、id 唯一（重复定义拒绝）、依赖必须引用已声明阶段（缺依赖拒绝）、
// 依赖不得自引（自环拒绝）、整体无环（依赖成环拒绝）。全部不满足即抛具名 StageContractFailure。
// 13.1 补充：出现声明键就按声明的形状校验并把规范化后的声明记在契约的 stage 记录上（可核对）；
// 一个声明都没有的旧通用契约保持原样，不被强制升级成全字段契约。
export function defineStageContract({ stages }) {
  if (!Array.isArray(stages) || stages.length === 0) throw new StageContractFailure('EMPTY_CONTRACT', '阶段契约不能为空：至少声明一个阶段');
  const byId = new Map();
  for (const stage of stages) {
    if (!stage || typeof stage.id !== 'string' || !stage.id.trim()) throw new StageContractFailure('STAGE_ID_INVALID', '每个阶段必须有非空字符串 id');
    if (byId.has(stage.id)) throw new StageContractFailure('DUPLICATE_STAGE', `阶段 id 重复定义：${stage.id}`);
    if (stage.deps !== undefined && !Array.isArray(stage.deps)) throw new StageContractFailure('DEPS_INVALID', `阶段 ${stage.id} 的 deps 必须是数组`);
    byId.set(stage.id, { ...stage, deps: [...(stage.deps ?? [])], declarations: normalizeDeclarations(stage.id, stage) });
  }
  for (const [id, stage] of byId) {
    for (const dep of stage.deps) {
      if (dep === id) throw new StageContractFailure('CYCLE', `阶段 ${id} 依赖自身：自环拒绝`);
      if (!byId.has(dep)) throw new StageContractFailure('MISSING_DEPENDENCY', `阶段 ${id} 依赖不存在的阶段 ${dep}：缺依赖拒绝`);
    }
  }
  const visiting = new Set();
  const visited = new Set();
  for (const id of byId.keys()) detectCycle(byId, id, visiting, visited, []);
  return Object.freeze({
    schema: STAGE_CONTRACT_SCHEMA,
    stages: byId,
    ids: Object.freeze([...byId.keys()]),
  });
}

// 就绪 = 依赖全部已完成（成功）且自身未处理；依赖链上有失败的阶段永不就绪（失败仅阻断依赖后继），
// 无关阶段不受影响（无关就绪继续）。
export function nextReadyStages(contract, { done = new Set(), failed = new Set() } = {}) {
  const ready = [];
  for (const id of contract.ids) {
    if (done.has(id) || failed.has(id)) continue;
    const stage = contract.stages.get(id);
    const blocked = stage.deps.some(dep => failed.has(dep));
    if (blocked) continue;
    if (stage.deps.every(dep => done.has(dep))) ready.push(stage);
  }
  return ready;
}

// 被失败依赖阻断的阶段（含传递）——用于把"没被执行的被阻断阶段"与"失败"分开报告。
export function blockedStages(contract, failed = new Set()) {
  const blocked = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of contract.ids) {
      if (failed.has(id) || blocked.has(id)) continue;
      if (contract.stages.get(id).deps.some(dep => failed.has(dep) || blocked.has(dep))) {
        blocked.add(id);
        changed = true;
      }
    }
  }
  return [...blocked];
}

// 显式执行顺序校验：调用方若给出 executionOrder，必须是依赖约束的拓扑子序（依赖必先于依赖者）；
// 违反（依赖者排在依赖之前 / 出现未声明 id / 遗漏阶段）→ 具名拒绝（顺序拒绝）。不给 order 时由 DAG 决定顺序。
export function validateExecutionOrder(contract, order) {
  if (order === undefined || order === null) return true;
  if (!Array.isArray(order)) throw new StageContractFailure('ORDER_INVALID', 'executionOrder 必须是阶段 id 数组');
  const declared = new Set(contract.ids);
  const seen = new Set();
  for (const id of order) {
    if (!declared.has(id)) throw new StageContractFailure('ORDER_UNDECLARED', `executionOrder 出现未声明阶段 ${id}`);
    if (seen.has(id)) throw new StageContractFailure('ORDER_DUPLICATE', `executionOrder 重复出现 ${id}`);
    const stage = contract.stages.get(id);
    for (const dep of stage.deps) {
      if (!seen.has(dep)) throw new StageContractFailure('ORDER_VIOLATES_DEPS', `executionOrder 中 ${id} 排在依赖 ${dep} 之前：违反依赖约束`);
    }
    seen.add(id);
  }
  if (seen.size !== declared.size) throw new StageContractFailure('ORDER_INCOMPLETE', `executionOrder 遗漏阶段：${[...declared].filter(id => !seen.has(id)).join('、')}`);
  return true;
}

const STAGE_ATTEMPT_OWNER = runId => `stage-contract:${runId}`;

// claimToken 是本轮认领凭据，只用于内存内收尾授权校验，绝不落事件/持久化——
// 持久化里出现 token 等于把认领权写进任何人都能读的见证。事件 payload 统一过这道剥离。
function stripClaimToken(obj) {
  if (!obj || typeof obj !== 'object') return obj ?? {};
  const { claimToken: _omit, ...rest } = obj;
  return rest;
}
// stage_attempts.run_id 有 UNIQUE 约束（一次运行一个 attempt）：每个阶段用子 runId（<runId>::<stageId>），
// 整次编排的 runId 只作前缀，不违反 store 语义；attempt_id 全局唯一（含 runId）。
const stageRunIdFor = (runId, stageId) => `${runId}::${stageId}`;
const attemptIdFor = (runId, stageId) => `stage-${runId}-${stageId}`;
// 产品适配层要把上游阶段的已登记产物绑成本阶段的输入事实（{artifact:{attemptId, logicalPath}}），
// 它需要知道编排给每个阶段用的 attempt id。形状属于 Core，所以在这里导出这一个 id，
// 而不是让调用方自己复制字符串格式（复制了就跟实现脱钩）。
export const stageAttemptIdFor = (runId, stageId) => attemptIdFor(runId, stageId);
const eventIdFor = (runId, stageId, outcome) => `stage:${runId}:${stageId}:${outcome}`;

// 重放防重：同 runId + 同完整主体（project/task/revision）+ stage 已有终结 attempt → 返回既有结果（replayed:true）。
// 关键：run_id 不是身份——必须同时按 project_id/task_id/revision 过滤，否则同 runId 换项目/换 task/换修订会
// 错误复用旧成功。二次防线：event_id 唯一（store 的 events.event_id UNIQUE）。
function completedStageAttempt(store, { runId, stageId, projectId, taskId, revision }) {
  const stageRunId = stageRunIdFor(runId, stageId);
  const row = store.db.prepare(
    "SELECT attempt_id, state, output_root, fingerprint FROM stage_attempts WHERE run_id = ? AND project_id = ? AND task_id = ? AND revision = ? AND state IN ('SUCCEEDED','FAILED') ORDER BY finished_at DESC LIMIT 1"
  ).get(stageRunId, projectId, taskId, revision);
  if (!row) return null;
  const eventRow = store.db.prepare("SELECT seq, kind, payload_json FROM events WHERE attempt_id = ? AND kind IN ('stage.completed','stage.failed') ORDER BY seq DESC LIMIT 1").get(row.attempt_id);
  return { attemptId: row.attempt_id, state: row.state, eventKind: eventRow?.kind ?? null, event: eventRow ? JSON.parse(eventRow.payload_json) : null };
}

// DAG 编排：逐批就绪阶段执行。两种执行面：
// ① stageRunner 注入面（stageRunner(stage, ctx) → {ok, reason?, detail?}）：阶段执行由调用方交给既有能力；
// ② stageBroker 注入面（stageBroker(stage, ctx) → {ok, reason?, detail?}）：阶段执行**委托既有 broker 权威**——
//    stageBroker 内部必须经 runThroughBroker(store, {entry, ...}) → executeAttempt（认领/命令收据/执行面事件/落定/产物登记/代次提交），
//    编排层不再自行 commitTransition attempt（attempt 生命周期由 executor 管），只落阶段结果见证事件（确定性 eventId 防重放）。
// 两种面都必须返回 { ok }；阶段 attempt 先由编排开（PREPARED，stage=<stageId>），任务侧先迁 RUNNING。
export async function executeStageDag({
  contract, runId, store, projectId, taskId, revision, expectedRevision, stageRunner = null, stageBroker = null, executionOrder = null, epoch = 0,
  // 任务侧收尾开关：broker 面默认收尾任务（COMPLETED/FAILED）。多 DAG 编排（如每方向一个子 DAG）时，
  // 仅流程尾的 DAG 应迁移任务终态（taskClosure=false 的 DAG 只补 dag.* 事件、任务保持 RUNNING）。
  taskClosure = true,
  // 输入身份（产品适配器传入的不透明对象：sourceDigest/candidateId/policyDigest/packContentDigest/输入字节摘要等）。
  // Core 不算其业务语义，只规范成 digest 落事件并在重放时比对——异输入同 runId 不得复用旧结果。
  inputIdentity = null,
  // 13.1 最窄显式事实入口：契约里有阶段声明了义务（必需输入/来源/条件适用）时，调用方必须给出
  // async (stage, ctx) => facts 的可信来源，facts 只提供"字节在哪"（file 路径，或某次 attempt 登记过的
  // 逻辑路径引用）与复用凭据（attemptId＋逻辑路径），摘要与有效性一律由 Core 现读现算。
  // 缺这道入口＝Core 得凭声明猜输入，整轮在零写之前具名拒。纯 id/deps 的旧契约不需要它（不给也不改行为）。
  resolveStageFacts = null,
  // 13.1 完成核验要能在库内把产物核成 COMMITTED：声明了必需产物的阶段，注入面必须能把真字节登记到
  // 本 attempt 自己的输出根上。这里只接"根在哪"这一个参数（函数或字符串），根的绑定与登记全走
  // 既有 production 入口（attemptOutputRoot／prepareArtifact／publishArtifact／commitArtifacts），
  // 不新建执行器、库或 schema。不给这个参数的旧契约行为逐字节不变。
  artifactRootFor = null, completionVerifiers = null,
}) {
  completionVerifiers = Object.freeze({ ...(completionVerifiers ?? {}) });
  if (!contract || contract.schema !== STAGE_CONTRACT_SCHEMA) throw new StageContractFailure('CONTRACT_INVALID', 'executeStageDag 需要 defineStageContract 的产物');
  if (!store?.db) throw new StageContractFailure('STORE_REQUIRED', '执行必须经 RunStore：缺库即缺 attempt/事件，不接旁路');
  if (typeof stageRunner !== 'function' && typeof stageBroker !== 'function') throw new StageContractFailure('RUNNER_REQUIRED', '必须注入既有阶段执行能力（stageRunner）或既有 broker 执行面（stageBroker），不接受内建执行器替代');
  if (stageRunner && stageBroker) throw new StageContractFailure('RUNNER_REQUIRED', 'stageRunner 与 stageBroker 不能同时给：一次编排只有一条执行面');
  if (!runId || typeof runId !== 'string') throw new StageContractFailure('RUNID_REQUIRED', 'runId 必填：阶段 attempt 与事件都挂在它下面');
  validateExecutionOrder(contract, executionOrder); // 显式顺序与依赖冲突 → 具名拒（顺序拒绝）

  // 有阶段把义务声明进契约，就必须有可信事实入口——否则"按声明校验"只能变成相信调用方自报。
  // 这道门禁放在任何领取/事件之前：零 attempt、零事件。
  const obligationStages = contract.ids
    .map(sid => contract.stages.get(sid))
    .filter(s => s.declarations && obligationsOf(s.declarations).needsFacts)
    .map(s => s.id);
  if (obligationStages.length > 0 && typeof resolveStageFacts !== 'function') {
    throw new StageContractFailure('FACTS_RESOLVER_REQUIRED',
      `阶段 ${obligationStages.join('／')} 声明了必需输入／来源／条件适用，但没有 resolveStageFacts：`
      + 'Core 不接受把声明当成事实、也不接受自报布尔（fileExists/validated）替代真实字节，整轮在任何写入之前拒（零写）');
  }

  // 主体前置核验（在命中任何阶段/整DAG重放之前）：任务必须存在，且 expectedRevision 必须等于任务当前修订。
  // 同 runId 被异 project/task/revision 复用时，绝不能先返回旧 stage 结果再到收尾补核——这里直接拒，零写。
  if (typeof projectId !== 'string' || !projectId || typeof taskId !== 'string' || !taskId) {
    throw new StageContractFailure('SUBJECT_REQUIRED', 'projectId/taskId 必填：重放核验必须绑定完整主体，不能只靠 runId');
  }
  const taskRow = store.db.prepare('SELECT state, current_revision AS currentRevision FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
  if (!taskRow) {
    throw new StageContractFailure('SUBJECT_MISMATCH', `任务 ${taskId}@${projectId} 不存在：同 runId 不得跨主体复用既有阶段结果（零写）`);
  }
  if (expectedRevision !== taskRow.currentRevision) {
    throw new StageContractFailure('SUBJECT_MISMATCH', `请求 expectedRevision=${expectedRevision}，任务 ${taskId}@${projectId} 当前 revision=${taskRow.currentRevision}：同 runId 跨修订复用既有结果被拒（零写）`);
  }

  // 输入身份 digest：把 Core 自己的契约指纹（阶段/依赖＋**已声明的义务**）与产品传入的 opaque inputIdentity
  // 一起规范化哈希。落 stage/dag 事件 payload 的 __inputDigest；重放时同 runId 但 digest 不符 → 具名拒，不返回旧成功。
  // 声明进指纹＝改一条必需产物/来源/质量/门禁/适用性/恢复声明，旧成功就不能被忽略复用（13.1 的"声明入重放摘要"）。
  // 没有声明的 stage 这一格与改动前逐字节相同（{deps}），旧纯 id/deps 契约的既有 digest 不被扰动。
  const contractFingerprint = JSON.stringify({
    schema: contract.schema, ids: contract.ids,
    stages: Object.fromEntries([...contract.stages].map(([id, s]) => [id, s.declarations
      ? { deps: s.deps, declarations: s.declarations }
      : { deps: s.deps }])),
  });
  const inputDigest = crypto.createHash('sha256').update(JSON.stringify({ contract: contractFingerprint, input: inputIdentity ?? null })).digest('hex');

  const done = new Set();
  const failed = new Set();
  const results = {};
  const owner = STAGE_ATTEMPT_OWNER(runId);
  // 重放阶段的**事实身份不符**（输入换了、来源换了、登记产物漂了）不是结构故障，
  // 它说的是"这一格本轮不可信"。按 13.1 协作补充与 13.5 已授权的同一分档把它归成本一格的具名阶段失败并 continue：
  // 只阻断它的依赖后继，无关就绪阶段照旧复用；整轮仍 ok=false，原始 code／reason 原样留在失败事实里，
  // 不把旧 PASS 当本次结果，也不新写失败事件／迁移／task 终态（与 :604 的发布前拒同形：库内零新增）。
  // 见证本身不可用（缺阶段结果事件、旧事件缺合法摘要）不在这里——那仍然由下方各具名 throw 中止整轮。
  const refuseReplay = ({ stageId, code, reason, attemptId, missing = null }) => {
    results[stageId] = { stageId, ok: false, state: 'REPLAY_REFUSED', code, replayed: false, dispatched: false, attemptId, missing, reason };
    failed.add(stageId);
  };
  for (;;) {
    const ready = nextReadyStages(contract, { done, failed });
    if (ready.length === 0) break;
    for (const stage of ready) {
      const id = stage.id;
      const declarations = stage.declarations ?? null;
      const obligations = declarations ? obligationsOf(declarations) : null;
      // 13.1 声明阶段的执行前核验，位置在领 attempt／落任何事件之前：
      // 缺必需输入、有效来源或可核的复用依据 → 不调用执行体（执行体调用数保持 0）、零 attempt、零事件，
      // 具名点名缺项，并且只阻断本阶段的依赖后继（无关就绪阶段照旧继续）。
      let preFacts = null;
      if (obligations?.needsFacts) {
        const facts = await resolveStageFacts(stage, { runId, projectId, taskId, revision, store });
        const checked = checkDeclaredFacts(store, { projectId, taskId, revision, stageId: id, declarations, obligations, facts });
        if (!checked.ok) {
          const named = checked.missing.map(row => `${row.kind}:${row.name}（${row.reason}）`);
          results[id] = {
            stageId: id, ok: false, state: 'REFUSED_BEFORE_DISPATCH', code: 'STAGE_FACTS_MISSING',
            dispatched: false, attemptId: null, missing: checked.missing,
            reason: `声明的义务未满足，未调用执行体：${named.join('／')}`,
          };
          failed.add(id);
          continue;
        }
        preFacts = checked.verified;
      }
      // 重放：同 runId + 同完整主体 + stage 已有终结 attempt → 直接采用既有结果，不重新领取。
      // detail 从已落库的 stage.completed/failed 事件 payload 恢复（那是当时登记的真实结果见证），
      // 不读库当前 owner/token 代填；事件里的 claimToken 早已被剥离，重放分支也拿不到凭据——
      // 收尾幂等由 dag 事件是否已存在判定（见 DAG-CLOSE），不靠重放凑 token。
      // 输入身份：恢复前先比对事件里存的 __inputDigest 与本次 digest——异输入（sourceDigest/contract/字节变）具名拒。
      const existing = completedStageAttempt(store, { runId, stageId: id, projectId, taskId, revision });
      if (existing) {
        // 终结判定跟阶段见证（编排自己写的 stage.completed／stage.failed）走，不只看 attempt 行状态：
        // broker 面里执行体可以自认成功（行是 SUCCEEDED）而阶段被声明完成核验拒掉（见证是 stage.failed），
        // 按行状态复用就会把那次拒绝翻回成旧成功——正是 13.1 禁止的"叙述完整当完成"。
        // 顺序：先问"有没有可判定的见证"，再问"见证里的输入身份对不对"。
        // 没有见证时把拒因写成 INPUT_DIGEST_MISSING 是归错账——缺的是见证本身，不是摘要格式。
        const storedKind = existing.eventKind ?? null;
        if (storedKind !== 'stage.completed' && storedKind !== 'stage.failed') {
          throw new StageContractFailure('STAGE_WITNESS_MISSING', `阶段 ${id} 的既有 attempt ${existing.attemptId} 没有可判定的阶段结果事件：没有见证就不复用（零写）`);
        }
        // fail-closed：事件里的 __inputDigest 必须存在、非空、64 位 hex，且等于本次 digest。
        // 缺摘要/空/不合法 → 旧产物无法证明输入一致，具名拒且不复用，绝不借本次输入补写旧事件。
        const storedDigest = existing.event?.__inputDigest ?? null;
        if (typeof storedDigest !== 'string' || !/^[0-9a-f]{64}$/.test(storedDigest)) {
          throw new StageContractFailure('INPUT_DIGEST_MISSING', `阶段 ${id} 的既有结果事件缺合法 __inputDigest（旧产物格式）：无法证明输入一致，拒绝复用，不补写旧事件（零写）`);
        }
        if (storedDigest !== inputDigest) {
          refuseReplay({
            stageId: id, code: 'INPUT_MISMATCH', attemptId: existing.attemptId,
            reason: `阶段 ${id} 的既有结果输入身份摘要 ${storedDigest.slice(0,12)}… 与本次 ${inputDigest.slice(0,12)}… 不符：同 runId 异输入不得复用旧结果（零写）`,
          });
          continue;
        }
        if (obligations) {
          // 恢复/复用仍核来源及声明身份：本轮重读输入/来源/复用凭据＋重读已登记产物，
          // 与当初落见证的 __factsDigest 逐字比对——文件换字节、产物漂移、门禁引用变都具名拒，不自行补造事实。
          const storedFacts = existing.event.__factsDigest ?? null;
          if (typeof storedFacts !== 'string' || !/^[0-9a-f]{64}$/.test(storedFacts)) {
            throw new StageContractFailure('STAGE_FACTS_DIGEST_MISSING', `阶段 ${id} 的既有结果事件缺合法 __factsDigest：声明过义务的旧成功没有可核对的事实身份，拒绝复用（零写）`);
          }
          const storedVerified = existing.event.__verifiedFacts ?? null;
          const replayNotApplicable = preFacts?.applicability?.applicable === false;
          let replayPost = null;
          // 只对"旧见证说完成"的重放重跑完成核验：被完成核验拒掉的那一次（stage.failed）本来就没有
          // 已核验的 post 可核，再跑一遍只会把"如实复用那次失败"变成 STAGE_FACTS_DRIFTED 假报漂移。
          if (obligations.needsCompletion && storedKind === 'stage.completed') {
            const checked = await checkCompletionFacts(store, {
              projectId, taskId, revision, completionVerifiers, attemptId: existing.attemptId, declarations, obligations, preFacts,
              outcome: { detail: { gates: storedVerified?.post?.gates ?? [] } }, notApplicable: replayNotApplicable,
            });
            if (!checked.ok) {
              const named = checked.missing.map(row => `${row.kind}:${row.name}（${row.reason}）`);
              const reason = `阶段 ${id} 声称可复用旧成功，但本轮重核未过：${named.join('／')}——来源或产物已不有效，旧完成不能顶替本次（零写）`;
              // 归类边界：只有**登记字节／产物身份／门禁引用**这一类身份不符才归成本格阶段失败；
              // 内容校验器给出的判断（`kind:'content'`，含使用点的活授权复核）不是"事实漂移"，
              // 它仍按原样具名中止整轮——授权故障被折进普通阶段失败就等于放宽它。
              if (checked.missing.some(row => row.kind === 'content')) {
                throw new StageContractFailure('STAGE_FACTS_DRIFTED', reason);
              }
              refuseReplay({ stageId: id, code: 'STAGE_FACTS_DRIFTED', reason, attemptId: existing.attemptId, missing: checked.missing });
              continue;
            }
            replayPost = checked.verified;
          }
          const digestNow = factsDigestOf(preFacts, replayPost);
          if (digestNow !== storedFacts) {
            refuseReplay({
              stageId: id, code: 'STAGE_FACTS_MISMATCH', attemptId: existing.attemptId,
              reason: `阶段 ${id} 的既有事实摘要 ${storedFacts.slice(0,12)}… 与本轮重核的 ${digestNow.slice(0,12)}… 不符：同 runId 异来源／异声明身份不得复用旧结果（零写）`,
            });
            continue;
          }
        }
        const restoredDetail = existing.event ? stripClaimToken(existing.event) : {};
        const replayOk = storedKind === 'stage.completed';
        results[id] = { stageId: id, ok: replayOk, state: replayOk ? 'SUCCEEDED' : 'FAILED', replayed: true, attemptId: existing.attemptId, attemptState: existing.state, detail: restoredDetail };
        if (replayOk) done.add(id); else failed.add(id);
        continue;
      }
      const attempt = openAttemptSafe(store, {
        projectId, taskId, revision, runId: stageRunIdFor(runId, id), attemptId: attemptIdFor(runId, id), stage: id, epoch,
        // broker 面：不预占 owner——认领权交给 executor 内部 claimAttempt（一次认领贯穿执行链）；
        // runner 面：owner 由编排持有并用于自身 commitTransition 校验。
        ...(stageBroker ? {} : { owner }),
        expectedRevision: expectedRevision ?? revision, fingerprint: `stage-contract:${runId}:${id}`,
      });
      // 声明了必需产物的阶段要能在库内被核成 COMMITTED，产物必须先落在"本 attempt 自己的登记根"上。
      // 根的绑定与写入全走既有 production 入口（attemptOutputRoot 一次 attempt 一个私有根，换根即拒），
      // Core 不新建持久层；不给 artifactRootFor 的旧契约这里什么都不发生（行为逐字节不变）。
      const rootSpec = typeof artifactRootFor === 'function'
        ? artifactRootFor(stage, { runId, projectId, taskId, revision, store })
        : (typeof artifactRootFor === 'string' && artifactRootFor ? artifactRootFor : null);
      const boundRoot = rootSpec
        ? attemptOutputRoot(store, { attemptId: attempt.attemptId, artifactRoot: rootSpec }).outputRoot
        : null;
      const attemptForCtx = boundRoot ? { ...attempt, outputRoot: boundRoot } : attempt;
      // 阶段执行前任务侧必须已 RUNNING：broker 面 executeAttempt 的闭环语义以 RUNNING 为前提。
      // 只在任务还不是 RUNNING 时迁移一次（READY→RUNNING），已 RUNNING 的后续阶段不重复迁移。
      // runner 面保持既有语义：任务状态由既有消费者自己管理，编排不迁移任务状态。
      const taskStateNow = stageBroker ? (store.db.prepare('SELECT state FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId)?.state ?? null) : 'RUNNING';
      // runner 面：编排代管 attempt（PREPARED→RUNNING→SUCCEEDED/FAILED），先迁 RUNNING（stage.started 见证）。
      // 条件适用且本轮判为"不适用"：不调执行体（执行体计数保持 0），但已声明的产物必须由已核验的复用凭据
      // 顶替、门禁照样要 PASS 且引用那份复用产物——不适用不是跳过必需条件的通道（见下方完成核验）。
      const notApplicable = obligations ? preFacts?.applicability?.applicable === false : false;
      // broker 面派发的 attempt 终态仍归 executor（认领贯穿执行链，编排只补见证事件）；
      // 但"不适用"这一支没有任何 executor 参与——这条 attempt 从开到终态只有编排一方当事人，
      // 所以两面都由编排走真终态，不再留下挂着阶段结果的 PREPARED 行。
      // 迁移仍只经既有 commitTransition：库里 ATTEMPT_TRANSITIONS 规定 PREPARED 不能直落 SUCCEEDED，
      // 所以是 PREPARED→RUNNING→SUCCEEDED/FAILED 两步，不是新造一种生命周期。
      const orchestrationOwnsAttempt = !stageBroker || notApplicable;
      let startedSeq = null;
      if (orchestrationOwnsAttempt) {
        const started = commitTransitionSafe(store, {
          projectId, taskId, revision, attemptId: attempt.attemptId, expectedRevision: expectedRevision ?? revision,
          expectedEpoch: epoch, owner: stageBroker ? null : owner,
          attemptTransition: { from: 'PREPARED', to: 'RUNNING' }, eventType: 'stage.started',
          eventId: eventIdFor(runId, id, 'started'), eventPayload: { stageId: id, runId },
        });
        // 既有 commitArtifacts 要求回执绑定本 attempt 的真实事件序号：把编排刚写的那一条交给注入面，
        // 它就不必为了登记产物去自造一种事件。
        startedSeq = started?.seq ?? null;
      }
      if (stageBroker && taskStateNow !== 'RUNNING') {
        // 协调者发起的任务迁移：不主张 attempt 持有（owner:null / expectedEpoch:null 是既有权威语义，
        // cli-governance fixture 同款；库仍校验任务状态与 revision，误传 owner/epoch 一样被拒）。
        commitTransitionSafe(store, {
          projectId, taskId, revision, attemptId: attempt.attemptId, expectedRevision: expectedRevision ?? revision,
          owner: null, expectedEpoch: null, taskTransition: { to: 'RUNNING' }, eventType: 'task.started',
          eventId: eventIdFor(runId, id, 'task-started'), eventPayload: { stageId: id, runId },
        });
      }
      let outcome = null;
      if (!notApplicable) {
        try {
          outcome = stageBroker
            ? await stageBroker(stage, { runId, projectId, taskId, revision, store, attempt, owner, epoch })
            : await stageRunner(stage, { runId, projectId, taskId, revision, store, attempt: attemptForCtx, receiptSeq: startedSeq });
        } catch (error) {
          process.stderr.write('STAGE-ERR ' + JSON.stringify({ id, runId, err: String(error?.message ?? error).slice(0, 300) }) + '\n');
          outcome = { ok: false, reason: error?.message ?? String(error) };
        }
      }
      // 旧自报 ok 不能绕声明门禁：先剥掉执行体在 detail 里伪造的编排保留键，再由 Core 拿
      // 库内登记＋盘上字节做完成核验；未过就写 stage.failed 并点名缺项，绝不落完成。
      const selfReportedOk = outcome ? outcome.ok === true : false;
      const eventDetail = stripReserved(stripClaimToken(outcome?.detail ?? {}));
      const completion = obligations?.needsCompletion && (selfReportedOk || notApplicable)
        ? await checkCompletionFacts(store, {
          projectId, taskId, revision, completionVerifiers, attemptId: attempt.attemptId, declarations, obligations, preFacts,
          outcome: { detail: eventDetail }, notApplicable,
        })
        : null;
      const completionRefusals = completion && !completion.ok ? completion.missing : null;
      const ok = notApplicable ? !completionRefusals : (selfReportedOk && !completionRefusals);
      // 写侧与读侧成对：编排把"依哪份声明、核过哪些事实、事实身份摘要"一起落进见证，
      // 重放才有可比对的东西（缺 __factsDigest 的旧成功一律拒复用）。
      const witnessPost = ok && completion ? completion.verified : null;
      const stageEventPayload = {
        stageId: id, runId,
        ...eventDetail,
        ...(notApplicable ? { dispatched: false } : {}),
        ...(obligations ? {
          __declarations: declarations,
          __verifiedFacts: factsProjection({ pre: preFacts ?? null, post: witnessPost }),
          __factsDigest: factsDigestOf(preFacts, witnessPost),
        } : {}),
        ...(notApplicable ? { notApplicable: factsProjection(preFacts.applicability) } : {}),
        ...(completionRefusals ? { code: 'STAGE_COMPLETION_REFUSED', completionRefusals } : {}),
        __inputDigest: inputDigest,
      };
      // broker 面派发出去的阶段：attempt 终态由 executor（claim/commitTransition/releaseAttempt）落定，
      // 编排只补阶段结果见证事件；runner 面与"不适用"分流由编排自己落终态（见上方 orchestrationOwnsAttempt）。
      let terminalAttemptState = null;
      if (orchestrationOwnsAttempt) {
        const stateTo = ok ? 'SUCCEEDED' : 'FAILED';
        const terminal = commitTransitionSafe(store, {
          projectId, taskId, revision, attemptId: attempt.attemptId, expectedRevision: expectedRevision ?? revision,
          expectedEpoch: epoch, owner: stageBroker ? null : owner,
          attemptTransition: { from: 'RUNNING', to: stateTo }, eventType: ok ? 'stage.completed' : 'stage.failed',
          eventId: eventIdFor(runId, id, ok ? 'done' : 'failed'),
          eventPayload: stageEventPayload,
        });
        terminalAttemptState = terminal?.attemptState ?? null;
      } else {
        insertEvent(store, {
          attemptId: attempt.attemptId, projectId, taskId, revision, kind: ok ? 'stage.completed' : 'stage.failed',
          eventId: eventIdFor(runId, id, ok ? 'done' : 'failed'), payload: stageEventPayload,
        });
      }
      results[id] = {
        stageId: id, ok, state: ok ? 'SUCCEEDED' : 'FAILED', attemptId: attempt.attemptId,
        reason: ok ? null : (completionRefusals
          ? `执行体自称 ok 但完成核验未过，未标完成：${completionRefusals.map(row => `${row.kind}:${row.name}（${row.reason}）`).join('／')}`
          : (outcome?.reason ?? null)),
        // 只在新出现的"broker 面＋不适用"这一形上补 attemptState：runner 面的既有 results 形状一字不动。
        ...(stageBroker && notApplicable ? { attemptState: terminalAttemptState } : {}),
        ...(notApplicable ? { dispatched: false, notApplicable: true } : {}),
        ...(completionRefusals ? { code: 'STAGE_COMPLETION_REFUSED', completionRefusals } : {}),
        ...(outcome?.detail ? { detail: outcome.detail } : {}),
      };
      if (ok) done.add(id); else failed.add(id);
    }
  }
  // DAG 收尾：任务侧统一落闭环（无失败 → COMPLETED；有失败 → FAILED），挂在任一阶段 attempt 上（既有 store 语义）。
  // broker 面：只有"本轮 broker 执行返回的真实认领"能授权收尾提交——stageBroker 必须返回
  // detail.claimToken（本轮 claimAttempt 写入的认领 token）+ detail.claimOwner/claimEpoch（本次认领的身份/代次）。
  // 缺失即明确阻断（任务零变化），绝不回读库中现有 owner/epoch 代为取得提交权（那会把后来重领者的身份当成自己的权威）。
  // 重放幂等：dag 事件（确定性 eventId）已在先前运行落定 → 直接判定已收尾，不要求新认领、不新增任何副作用。
  // 收尾授权三重校验（既有权威，不新建执行器/迁移）：anchor attempt 行必须存在；其 owner/epoch 与本轮声明一致；
  // 其 claim_token 与本轮声明的 claimToken 字面值一致——任一不符即拒，零事件、零状态变化。
  // runner 面任务状态由既有消费者管理，不做收尾迁移。
  if (stageBroker && contract.ids.length) {
    // 收尾锚点优先取"本轮真跑过执行体并带回认领"的阶段：不适用分流那一支只开 attempt 不调执行体，
    // 拿它当锚点会把 CLAIM_TOKEN_MISSING 推到本来有真实认领的运行上。纯 id/deps 契约每阶段都有 detail，
    // 首选结果与"第一个有 attempt 的阶段"同形，既有收尾路径不被扰动。
    const anchorId = [...contract.ids].find(id => results[id]?.detail?.claimToken)
      ?? [...contract.ids].find(id => results[id]?.attemptId) ?? null;
    const anchor = anchorId ? results[anchorId].attemptId : null;
    if (anchor) {
      const dagEventId = `stage:${runId}:dag:${failed.size ? 'failed' : 'completed'}`;
      // 幂等第一关：dag 事件已存在（先前运行已收尾）→ 重放，不补认领、不写事件、不改任务。
      // 但 event_id 命中本身不是授权：必须同完整主体（project/task/revision）且同输入 digest 才算旧成功的重放。
      const existingDagEvent = store.db.prepare(
        'SELECT seq, payload_json FROM events WHERE event_id = ? AND project_id = ? AND task_id = ? AND revision = ?'
      ).get(dagEventId, projectId, taskId, revision);
      if (existingDagEvent) {
        const ev = JSON.parse(existingDagEvent.payload_json);
        // fail-closed：dag 事件缺合法 __inputDigest → 旧产物无法证明输入一致，具名拒且不复用，不补写旧事件。
        const evDigest = ev.__inputDigest ?? null;
        if (typeof evDigest !== 'string' || !/^[0-9a-f]{64}$/.test(evDigest)) {
          results._dagClose = { ok: false, code: 'INPUT_DIGEST_MISSING', reason: `dag 事件缺合法 __inputDigest（旧产物格式）：无法证明同输入，拒绝复用旧成功，不补写旧事件（零写）` };
        } else if (evDigest !== inputDigest) {
          results._dagClose = { ok: false, code: 'INPUT_MISMATCH', reason: `dag 事件输入身份摘要 ${evDigest.slice(0,12)}… 与本次 ${inputDigest.slice(0,12)}… 不符：同 runId 异输入不得复用旧成功（零写）` };
        } else {
          results._dagClose = { ok: true, replayed: true, eventId: dagEventId, reason: 'dag 事件已在先前运行落定（同主体同输入）：重放不重复收尾、不要求新认领、零副作用' };
        }
      } else {
        const detail = results[anchorId]?.detail ?? {};
        const { claimOwner, claimEpoch, claimToken } = detail;
        if (!claimToken || claimOwner === null || claimOwner === undefined || claimEpoch === null || claimEpoch === undefined) {
          results._dagClose = {
            ok: false, code: 'CLAIM_TOKEN_MISSING',
            reason: 'stageBroker 未返回本轮真实认领（claimToken/claimOwner/claimEpoch 缺失）：缺失认领不得用库中现有身份取得收尾提交权，任务保持 RUNNING 零变化',
            anchor,
          };
        } else {
          // 既有权威校验：anchor attempt 行必须存在，且 owner/epoch/claim_token 与本轮声明逐项一致。
          const row = attemptRow(store, anchor);
          if (!row) {
            results._dagClose = { ok: false, code: 'COMMIT_REFUSED', reason: `anchor attempt ${anchor} 不在库里：缺 attempt 不得补 dag 事件（零事件）` };
          } else if (row.owner !== claimOwner || row.epoch !== claimEpoch) {
            results._dagClose = { ok: false, code: 'COMMIT_REFUSED', reason: `库里持有者是 ${row.owner}（代次 ${row.epoch}），本次声明 ${claimOwner}（代次 ${claimEpoch}）：只有当前持有者能收尾` };
          } else if (row.claim_token !== claimToken) {
            results._dagClose = { ok: false, code: 'CLAIM_TOKEN_MISMATCH', reason: '声明 claimToken 与库里当前 claim_token 字面值不符：仅 owner/epoch 正确不足以收尾（零事件）' };
          } else if (taskClosure) {
            // 收尾：本轮真实认领在场且通过权威三重校验。taskClosure=true 迁移任务终态（COMPLETED/FAILED）。
            // eventPayload 剥离 claimToken——token 不落事件。
            try {
              commitTransitionSafe(store, {
                projectId, taskId, revision, attemptId: anchor, expectedRevision: expectedRevision ?? revision,
                owner: claimOwner, expectedEpoch: claimEpoch, taskTransition: { to: failed.size ? 'FAILED' : 'COMPLETED' },
                eventType: failed.size ? 'dag.failed' : 'dag.completed',
                eventId: dagEventId, eventPayload: { ...stripClaimToken({ runId, stages: contract.ids.length, failed: [...failed] }), __inputDigest: inputDigest },
              });
            } catch (error) {
              results._dagClose = { ok: false, code: error?.code ?? 'COMMIT_REFUSED', reason: error?.message ?? String(error) };
            }
          } else {
            // 中间 DAG（taskClosure=false）：不迁移任务终态，只补 dag.* 事件；权威三重校验已过，token 不落 payload。
            insertEvent(store, {
              attemptId: anchor, projectId, taskId, revision,
              kind: failed.size ? 'dag.failed' : 'dag.completed',
              eventId: dagEventId,
              payload: { ...stripClaimToken({ runId, stages: contract.ids.length, failed: [...failed] }), __inputDigest: inputDigest },
            });
          }
        }
      }
    }
  }
  // 顶层结论必须如实反映收尾：阶段全过但收尾被拒（如陈旧/缺失认领）不算完成——
  // ok=false，拒因保持具名在 results._dagClose，任务侧仍停留 RUNNING（零副作用）。
  const closeOk = !results._dagClose || results._dagClose.ok === true;
  return { runId, ok: failed.size === 0 && closeOk, results, failed: [...failed], blocked: blockedStages(contract, failed), dagClose: results._dagClose ?? null };
}

function openAttemptSafe(store, params) {
  try {
    return openAttempt(store, params);
  } catch (error) {
    // 并发/重放竞态：同 attempt_id（或 run_id）已存在 → 视为重放，不得重复领取。
    const message = String(error?.message ?? '');
    if (message.includes('UNIQUE constraint failed: stage_attempts.attempt_id') || message.includes('UNIQUE constraint failed: stage_attempts.run_id')) {
      throw new StageContractFailure('REPLAY_CONFLICT', `阶段 ${params.stage} 的 attempt ${params.attemptId} 已存在：重放不得重复领取`);
    }
    throw error;
  }
}

function commitTransitionSafe(store, params) {
  return commitTransition(store, params);
}
