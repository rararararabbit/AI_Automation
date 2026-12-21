// 7.3／7.6／7.7：把一次真实执行灌进同一份矩阵，并把结论落回 RunStore。
// 只有一份矩阵：报告与 CLI 门禁读的是同一份聚合结果与同一份证据索引，
// 不在别处再算一个"总体 PASS"——两处各判一次就是历史上那些"报告说过了、门禁说没跑"的来源。
import { MATRIX, MATRIX_STATES, aggregateMatrix, classifyCase, registerMatrix } from './matrix.mjs';
import { EVIDENCE, assertTrustworthy, indexRequests, readEvidence } from './evidence-index.mjs';
import { recordMatrixVerdict } from '../task-runtime/events.mjs';

export const EXECUTE_SCHEMA = 'yondesign.acceptance-execute/v1';

export const EXECUTE = Object.freeze({
  ATTEMPT: 'ACCEPTANCE_ATTEMPT_REQUIRED',
  CANDIDATE: 'ACCEPTANCE_CANDIDATE_MISMATCH',
  VERSION: 'ACCEPTANCE_MATRIX_VERSION_MISMATCH',
  BASELINE: 'ACCEPTANCE_BASELINE_CASES_LOCKED',
});

export class ExecuteFailure extends Error {
  constructor(code, message, details = null) {
    super(`${code}: ${message}`);
    this.name = 'ExecuteFailure';
    this.code = code;
    this.details = details;
  }
}

// 原首页与原会话 P4 的必验项：按冻结反馈登记为"待真实修复"，来源映射到页族／控件／状态。
// 这一份清单的意义是"不许因为通用规则来源没补齐就免验或改判 N/A"，所以它被锁成常量。
export const BASELINE_P4_CASES = Object.freeze([
  { id: 'baseline-home-session-input', source: '原首页会话输入（冻结反馈）', mapsTo: { family: 'home', control: 'Input', state: '输入后未提交' }, required: true },
  { id: 'baseline-home-session-submit', source: '原首页会话提交（冻结反馈）', mapsTo: { family: 'home', control: 'Button', state: '提交反馈' }, required: true },
  { id: 'baseline-session-menu-esc', source: '原会话菜单 Esc（冻结反馈）', mapsTo: { family: 'session', control: 'Menu', state: '弹层打开' }, required: true },
  { id: 'baseline-session-dialog-esc', source: '原会话弹层 Esc（冻结反馈）', mapsTo: { family: 'session', control: 'Dialog', state: '父层不关' }, required: true },
]);

// 冻结反馈的四项必验项在消费处强制：调用方既不能把它们降级，也不能干脆不登记。
// · 取消 required / 改判 N/A / 换来源映射 / 没带来源映射 / 漏注册 → 各自具名阻断（都走既有 EXECUTE.BASELINE 一档码）；
// · 别的页面跑绿不算这几项过了：它们的身份只能来自这份常量。
export function withBaselineCases(matrix) {
  const locked = new Map(BASELINE_P4_CASES.map(row => [row.id, row]));
  const missingMapping = [];
  for (const entry of matrix.cases) {
    const baseline = locked.get(entry.id);
    if (!baseline) continue;
    if (entry.state === 'NOT_APPLICABLE') throw new ExecuteFailure(EXECUTE.BASELINE, `基线必验项 ${entry.id} 不许改判 NOT_APPLICABLE：它的来源映射是 ${JSON.stringify(baseline.mapsTo)}，缺的是真实修复与判据，不是"不适用"`, { baseline });
    if (entry.source && entry.source.mapsTo && JSON.stringify(entry.source.mapsTo) !== JSON.stringify(baseline.mapsTo)) {
      throw new ExecuteFailure(EXECUTE.BASELINE, `基线必验项 ${entry.id} 的来源映射被改写（${JSON.stringify(entry.source.mapsTo)} ≠ ${JSON.stringify(baseline.mapsTo)}）：换来源不能把它从必验里摘出去`);
    }
    if (entry.required !== true) throw new ExecuteFailure(EXECUTE.BASELINE, `基线必验项 ${entry.id} 被调用方取消了 required（收到 ${JSON.stringify(entry.required)}）：必验属性来自冻结反馈，不由这次调用决定`, { baseline });
    const mapping = entry.source && typeof entry.source === 'object' ? entry.source.mapsTo : null;
    if (!mapping || typeof mapping !== 'object' || !Object.keys(mapping).length) missingMapping.push(entry.id);
  }
  // 部分登记＝漏注册：只要矩阵认领了这批基线里的一项，其余三项就不能被悄悄摘掉。
  // （完全不涉及这几项的窄范围矩阵由各自的适用范围判定，这里不冒充产品验收。）
  const present = BASELINE_P4_CASES.filter(row => matrix.cases.some(entry => entry.id === row.id));
  if (present.length && present.length < BASELINE_P4_CASES.length) {
    const absent = BASELINE_P4_CASES.filter(row => !matrix.cases.some(entry => entry.id === row.id)).map(row => row.id);
    throw new ExecuteFailure(EXECUTE.BASELINE, `矩阵认领了基线项却漏注册 ${absent.join('、')}：没登记不等于不适用，这几项的适用范围按原计划判定`, { absent, present: present.map(row => row.id) });
  }
  // 漏注册那条优先（既有语义保持原样）；四项齐备却没带冻结映射的，这一格才响：
  // "没写来源"不是"不适用"，也不能被当成追溯得到——7.1 要求逐项能追溯要求来源，冻结项的来源就是这份常量映射。
  if (missingMapping.length) {
    throw new ExecuteFailure(EXECUTE.BASELINE, `基线必验项 ${missingMapping.join('、')} 没带上冻结来源映射（source.mapsTo）：这几项的要求来自冻结反馈，缺映射就等于把来源摘掉，也不许由系统替它编一份`, { missingMapping, expected: BASELINE_P4_CASES.filter(row => missingMapping.includes(row.id)).map(row => row.mapsTo) });
  }
  return matrix;
}

// 这次 attempt 的真实归属：case 身份／绑定指的 attempt／候选都得对得上它。
// 只从库里读，不接受调用方自报的身份。
function attemptAttribution(store, attemptId) {
  const attempt = store.db.prepare('SELECT attempt_id AS attemptId, task_id AS taskId, project_id AS projectId, revision, state, run_id AS runId FROM stage_attempts WHERE attempt_id = ?').get(attemptId);
  if (!attempt) throw new ExecuteFailure(EXECUTE.ATTEMPT, `attempt ${attemptId} 不在库里：验收不能给一次没发生的执行签字`);
  const boundCandidate = store.db.prepare(`SELECT json_extract(payload_json, '$.candidateId') AS candidateId, seq FROM events
    WHERE attempt_id = ? AND json_extract(payload_json, '$.candidateId') IS NOT NULL ORDER BY seq DESC LIMIT 1`).get(attemptId);
  const maxEventSeq = store.db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM events WHERE attempt_id = ?').get(attemptId)?.seq ?? 0;
  const task = store.db.prepare('SELECT current_revision AS currentRevision, state FROM tasks WHERE project_id = ? AND task_id = ?').get(attempt.projectId, attempt.taskId) ?? null;
  // 这条工作线的台账锚：同一 project／task／revision 下**所有 attempt** 登记过的产物字节（artifact_refs），
  // 且**不按 intent 过滤**——COMMITTED／PREPARED／ROLLED_BACK／ORPHANED 都是这条线真产出过的字节，
  // 换一条 attempt 或换一个意图再落同一份内容，不能反过来被当成"不可变参考"（§9 第 2／3 条、§10 第 3 条）。
  // 只看这次 attemptId 会把兄弟 attempt 提交过的字节留在锚之外；只认 COMMITTED 会把提交前／回滚后的字节留在锚之外。
  // 归属与台账都只从库里读，不接受调用方自报。
  const producedDigests = store.db.prepare(`SELECT DISTINCT r.digest AS digest FROM artifact_refs r
    JOIN stage_attempts a ON a.attempt_id = r.attempt_id
    WHERE a.project_id = ? AND a.task_id = ? AND a.revision = ? AND r.digest IS NOT NULL AND r.digest <> ''
    ORDER BY digest`).all(attempt.projectId, attempt.taskId, attempt.revision).map(row => String(row.digest));
  return {
    attempt,
    boundCandidate: boundCandidate ?? null,
    attempts: new Map([[attemptId, {
      projectId: attempt.projectId, taskId: attempt.taskId, revision: attempt.revision,
      candidateId: boundCandidate?.candidateId ?? null, maxEventSeq: Number(maxEventSeq),
    }]]),
    producedDigests,
    task,
  };
}

// 一次执行 → 逐条分类 → 聚合 → 落回 RunStore。observed 里没给的 case 一律 NOT_COVERED，
// 而不是"没写就是过了"。record=false 只关持久化：校验一项都不能少。
export function runAcceptanceMatrix(store, { matrix, attemptId, candidateId, observations = [], currentBinding = null, record = true } = {}) {
  if (!store?.db) throw new ExecuteFailure(EXECUTE.ATTEMPT, '验收要写回 RunStore：没有库就没有可追溯的结论');
  if (!attemptId) throw new ExecuteFailure(EXECUTE.ATTEMPT, '验收必须指到一次真实 attempt：没有 attemptId 就没有可核的归属');
  const owned = attemptAttribution(store, attemptId);
  const { attempt, boundCandidate, attempts, producedDigests, task } = owned;
  if (boundCandidate?.candidateId && candidateId && boundCandidate.candidateId !== candidateId) {
    throw new ExecuteFailure(EXECUTE.CANDIDATE, `这次 attempt 的事件里绑的候选是 ${boundCandidate.candidateId}（事件 ${boundCandidate.seq}），来验收的是 ${candidateId}：换候选的结论不能贴过来`, { boundAt: boundCandidate.seq });
  }
  const registered = withBaselineCases(registerMatrix(matrix));
  const byId = new Map(observations.map(row => [row.id, row]));
  const context = { attempts, producedDigests };
  const results = registered.cases.map(entry => {
    // case 自己声称的候选必须就是这次验收的候选：跨候选/跨任务/跨修订的同名 case 一律不给过。
    const crossIdentity = [['projectId', entry.identity.projectId], ['taskId', entry.identity.taskId], ['revision', entry.identity.revision]]
      .filter(([field, expected]) => String(expected) !== String(attempt[field]))
      .map(([field]) => field);
    if (crossIdentity.length) {
      return { id: entry.id, state: 'NOT_VERIFIABLE', reason: `case 身份与这次 attempt（${attemptId}｜project ${attempt.projectId}／task ${attempt.taskId}／修订 ${attempt.revision}）不符（${crossIdentity.join('、')}）：同名路由/同名旧页面不能跨任务顶替`, crossIdentity };
    }
    if (entry.identity.candidateId !== (candidateId ?? boundCandidate?.candidateId)) {
      return { id: entry.id, state: 'NOT_VERIFIABLE', reason: `case 身份里的候选是 ${entry.identity.candidateId}，这次验收的是 ${String(candidateId ?? boundCandidate?.candidateId)}：换候选的证据不贴过来`, caseCandidate: entry.identity.candidateId };
    }
    return classifyCase(entry, { observed: byId.get(entry.id) ?? null, currentBinding: entry.required ? currentBinding : null, context });
  });
  const aggregated = aggregateMatrix({ matrix: registered, results });
  if (record) {
    // 事件里的逐项结论是"验收结果"的那一份：后面的 verified／接受／可见都要绑它。
    // 7.7 证据新鲜度闭合：把 classifyCase 已经核过的逐 case 证据绑定（含声明文件清单与摘要）一并落库，
    // 后续 acceptanceGate 在读取时才能用既有 readEvidence 重新核这些真实登记文件——
    // 只保留 caseId/state/reason 不保留 binding，是历史缺这一环的根因。
    // 历史事件（没有 binding 字段）天然向后兼容：读取侧见不到 binding.files 就跳过复核。
    const emitted = recordMatrixVerdict(store, {
      attemptId, candidateId, verdict: aggregated.verdict,
      cases: aggregated.rows.map(row => ({ caseId: row.id, state: row.state, reason: row.reason ?? null, required: row.required, identityKey: row.identityKey, source: row.source ?? null, lineage: row.lineage ?? 'UNTRACEABLE', binding: row.binding ?? null })),
      matrixDigest: aggregated.matrixDigest, matrixVersion: aggregated.matrixVersion,
    });
    return { ...aggregated, schemaVersion: EXECUTE_SCHEMA, attemptId, candidateId, recordedSeq: emitted.seq };
  }
  return { ...aggregated, schemaVersion: EXECUTE_SCHEMA, attemptId, candidateId, recordedSeq: null };
}

// 报告与 CLI 共用的门禁：任何出口读同一份聚合结果与同一份证据索引，输出必须一致。
export function acceptanceGate(store, { attemptId, matrixVersion } = {}) {
  const event = store.db.prepare("SELECT seq, payload_json FROM events WHERE attempt_id = ? AND kind = 'verification.recorded' ORDER BY seq DESC LIMIT 1").get(attemptId);
  if (!event) return { verdict: 'BLOCKED', reason: '这一档没有矩阵判据事件：没有结论不等于通过', blocking: [] };
  const payload = JSON.parse(event.payload_json);
  if (matrixVersion && payload.matrixVersion !== matrixVersion) {
    return { verdict: 'BLOCKED', reason: `报告要读的矩阵版本是 ${matrixVersion}，库里那次是 ${String(payload.matrixVersion)}：版本不一致时旧结论自动失效`, blocking: [], stale: true };
  }
  // 7.7 读取时证据新鲜度复核（本次闭合）：报告与 CLI 共用本门禁，逐 case 把"已经登记过的证据文件"
  // 再交给既有 readEvidence 现读重算——字节被改（DRIFT）或已删（MISSING）即"这一份 PASS 的凭据不在了"，
  // 不能继续判 PASS。只复核"已经声明过文件"的 case：没声明文件的纯判据不新加要求（ROOT：
  // 不要求本来不声明文件的 case 额外提供文件），也不把外部未登记的临时对象当成当前权威。
  // 历史事件（payload.cases 无 binding）天然跳过：报告／CLI 字节不受影响。
  const freshnessFailures = [];
  for (const row of (payload.cases ?? [])) {
    const files = row.binding?.files;
    if (!Array.isArray(files) || !files.length) continue; // 没声明证据文件 → 无对照物，不必现读
    const recheck = readEvidence({ files });
    if (recheck.state !== 'VERIFIED') {
      const bad = (recheck.checked ?? []).filter(f => f.state !== 'VERIFIED');
      freshnessFailures.push({ id: row.caseId, state: recheck.state, files: bad.map(f => ({ path: f.path, state: f.state, reason: f.reason ?? null })) });
    }
  }
  const failuresByCase = new Map(freshnessFailures.map(failure => [failure.id, failure]));
  const currentCases = (payload.cases ?? []).map(row => {
    const failure = failuresByCase.get(row.caseId);
    return failure ? { ...row, state: 'NOT_VERIFIABLE', reason: `已登记证据当前不可核（${failure.state}）`, evidence: failure.files } : row;
  });
  const blocking = currentCases.filter(row => failuresByCase.has(row.caseId) || (row.required && !['PASS', 'NOT_APPLICABLE'].includes(row.state)));
  let verdict = blocking.length ? 'BLOCKED' : currentCases.some(row => row.state === 'FAIL') ? 'FAIL' : 'PASS';
  // 已声明证据文件在读取时不再可核（删除/漂移）⇒ 整份验收不得判 PASS：不替旧 PASS 背书消失的凭据。
  if (freshnessFailures.length && verdict === 'PASS') verdict = 'BLOCKED';
  return {
    verdict,
    seq: event.seq,
    matrixVersion: payload.matrixVersion ?? null,
    matrixDigest: payload.matrixDigest ?? null,
    counts: MATRIX_STATES.reduce((sum, state) => ({ ...sum, [state]: currentCases.filter(row => row.state === state).length }), {}),
    blocking: blocking.map(row => ({ id: row.caseId, state: row.state, reason: row.reason ?? null, source: row.source ?? null, lineage: row.lineage ?? 'UNTRACEABLE', ...(row.evidence ? { evidence: row.evidence } : {}) })),
    freshness: {
      checked: (payload.cases ?? []).filter(row => Array.isArray(row.binding?.files) && row.binding.files.length).length,
      failures: freshnessFailures,
    },
    evidenceStale: freshnessFailures.length > 0,
    evidenceLocator: { attemptId, eventSeq: event.seq },
  };
}

export { assertTrustworthy, indexRequests, readEvidence, MATRIX, EVIDENCE };
