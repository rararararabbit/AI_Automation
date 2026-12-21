// H01 3.6 - ActionGrant, checked where the action actually happens.
//
// What mints a grant: a control service, an explicit user authorisation, a policy, or the legacy adapter that
// carries an already-valid authorisation forward. What never mints one: a tool's own output text, a client
// that announces an owner name, or an engineering PASS. Those claims are kept as claims, and the check below
// does not read them as permission.
import { PackFailure } from '../errors.mjs';
import { validateContract } from './contract.mjs';
import { canonicalDigest } from './input-identity.mjs';

export const ACTION_GRANT_SCHEMA = 'yondesign.action-grant/v1';

// 登记条目必须自己带受信的 kind：registry 里只出现同一个 id 字符串（甚至 kind 写 TOOL_OUTPUT）
// 不算可信——否则客户端可以自己造一份同名 registry 来自证。
const trustedRegistryEntry = (entry, issuer) => {
  if (!issuer || typeof issuer !== 'object') return false;
  if (typeof entry === 'string') return false;
  if (!entry || typeof entry !== 'object') return false;
  return TRUSTED_ISSUERS.has(entry.kind) && entry.kind === issuer.kind && entry.id === issuer.id;
};

const TRUSTED_ISSUERS = new Set(['CONTROL_SERVICE', 'USER_EXPLICIT_AUTHORISATION', 'POLICY', 'LEGACY_COMPAT_ADAPTER']);

// 授权动作词表与 schema 同源的一份显式登记：有测试逐字比对 action-grant.v1 的 enum，换名字或加一项却不同步会红。
// 宿主映射 capability→action 时先按这张表判：CATALOG/ADAPT 之类的 capability 名本来就不在动作枚举里，
// 不能靠 capability.toUpperCase() 现编一个动作去比（那会把"没定义映射"读成"范围不符"）。
export const GRANT_ACTIONS = new Set(['GENERATE', 'VALIDATE', 'PREVIEW_PROMOTE', 'PREVIEW_ROLLBACK', 'ARTIFACT_READ', 'TASK_WRITE', 'PRODUCTION_RELEASE', 'REVIEW', 'ACCEPT']);

// 回调/解析器返回的东西必须是**明确的判决**：Promise 或任意 truthy 值都不算通过。
// 原写法按 truthy 处理（约 90/92/134 三处），一份异步返回会被当成"已核验"，那是把"我不知道"读成"允许"。
const refusedThenable = value => Boolean(value) && typeof value.then === 'function';
const SHA256_HEX = /^[a-f0-9]{64}$/;

// Actions that only a production-environment grant may carry. A preview grant promoting to a stable preview
// is one thing; releasing to production is another, and the environment field is not decorative.
export const PRODUCTION_ONLY_ACTIONS = new Set(['PRODUCTION_RELEASE']);

export function grantOf(grant = {}, { issuerRegistry = null, resolveSourceRef = null } = {}) {
  if (!TRUSTED_ISSUERS.has(grant?.issuer?.kind)) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', `签发者类型 ${grant?.issuer?.kind ?? '未声明'} 不能签发授权：工具输出、客户端自报 Owner 与工程 PASS 都不产生 grant`, { issuerKind: grant?.issuer?.kind ?? null });
  }
  // The enum alone is not provenance: any caller can type CONTROL_SERVICE into a payload. The broker has to
  // say it recognises this issuer, and it has to be able to point at the source the grant came from.
  if (!issuerRegistry) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', '没有提供可信签发者登记（issuerRegistry），grant 的自报 issuer.kind 不构成来源，拒收而不是默认放行', { issuerId: grant?.issuer?.id ?? null });
  }
  const known = typeof issuerRegistry === 'function' ? issuerRegistry(grant.issuer) : [...issuerRegistry].some(entry => (typeof entry === 'string' ? entry === grant.issuer.id : entry?.kind === grant.issuer.kind && entry?.id === grant.issuer.id));
  if (!known) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', `签发者 ${grant.issuer.kind}:${grant.issuer.id} 不在可信登记里；payload 自称CONTROL_SERVICE不等于被登记`, { issuer: grant.issuer });
  }
  if (!resolveSourceRef) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', '没有提供 sourceRef 解析器（resolveSourceRef），无法证明授权来源真实存在，拒收', { sourceRef: grant.sourceRef ?? null });
  }
  const resolved = resolveSourceRef(grant.sourceRef);
  if (!resolved) {
    throw new PackFailure('SOURCE_UNVERIFIED', `grant 登记的来源 ${grant.sourceRef} 解析不到实际材料，不能作为授权凭据`, { sourceRef: grant.sourceRef ?? null });
  }
  const built = { conditions: [], ...grant, candidateScope: { routeTaskId: null, candidateIds: [], ...grant.candidateScope } };
  validateContract('action-grant.v1', built, 'ActionGrant');
  if (PRODUCTION_ONLY_ACTIONS.has(built.action) && built.environment !== 'PRODUCTION') {
    throw new PackFailure('GRANT_ENVIRONMENT_MISMATCH', `动作 ${built.action} 只能由 PRODUCTION 环境授权执行，本 grant 的环境是 ${built.environment}`, { action: built.action, environment: built.environment });
  }
  return { ...built, sourceResolvedAs: typeof resolved === 'object' ? (resolved.sha256 ?? null) : null };
}

// Dates are claims too. A grant that expires "tomorrow" is not open-ended - it is unreadable, and an
// unreadable validity window must not default to "still fine".
const parseInstant = (value, field, grantId) => {
  if (value === null || value === undefined) return null;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) throw new PackFailure('SCHEMA_INVALID', `授权 ${grantId} 的 ${field} 不是可解析的时间（实得 ${JSON.stringify(value)}），有效期无法判定即视为不可用`, { grantId, field, value });
  return at;
};

// A claim about who owns something, arriving from a tool result or a client, is recorded as a claim. This
// function exists so callers cannot accidentally feed it into the authority path.
export function recordUntrustedOwnerClaim(claim = {}, { source = 'tool-output' } = {}) {
  return { kind: 'UNTRUSTED_OWNER_CLAIM', acceptedAsGrant: false, source, subject: claim?.owner ?? claim ?? null, note: '自报 Owner 不产生授权；需要授权时必须由可信签发者签发 grant' };
}

const sameOrBroader = (granted, requested) => {
  if (!Array.isArray(granted) || granted.length === 0) return false;
  if (granted.includes('*') || granted.includes('ALL')) return true;
  return requested.every(entry => granted.includes(entry));
};

// The single use-point. `now` is passed in so a revoked or expired grant can be demonstrated without
// waiting for a clock. Missing grant is AUTHORIZATION_REQUIRED - never a default-allow.
export function checkGrant(grant, { subject, action, scope = [], candidateScope = {}, now = new Date().toISOString(), satisfiedConditions = null, conditionJudge = null, issuerRegistry = null, resolveSourceRef = null } = {}) {
  if (!grant || grant.schemaVersion !== ACTION_GRANT_SCHEMA) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', `动作 ${action} 没有可用授权；缺失授权不能靠"没提到就是允许"通过`, { action, subject: subject?.id ?? null });
  }
  // 使用时再核一遍来源：一份没走签发路径的裸对象（自己填 issuer.kind、甚至填 sourceResolvedAs）
  // 不算授权。这里只看调用方给的可信登记与解析器，payload 里的自述字段一律不参与判定。
  if (!issuerRegistry || !resolveSourceRef) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', `使用动作 ${action} 需要在使用点提供可信签发者登记与来源解析器；缺任一侧即视为无授权，不采信载荷自述`, { action, grantId: grant.grantId ?? null, issuerRegistry: Boolean(issuerRegistry), resolveSourceRef: Boolean(resolveSourceRef) });
  }
  // 使用点自己再验一次完整 schema：调用端先 validate 过不能代替这里独立验（一份被改过字段的对象
  // 不该因为"之前有人看过"就通过）。这里验的是**原始载荷**——不再补 `conditions: []`、也不再补
  // `candidateScope` 的缺字段：合同把 conditions/candidateScope 列为 required，缺字段就该以schema违例拒；
  // 先补默认值再验等于替缺字段编一个值，实测 D5「删掉 required conditions 仍 ok:true」就是这么漏的。
  validateContract('action-grant.v1', grant, 'ActionGrant（使用点复验原始载荷）');
  const known = typeof issuerRegistry === 'function' ? issuerRegistry(grant.issuer) : [...issuerRegistry].some(entry => trustedRegistryEntry(entry, grant.issuer));
  if (refusedThenable(known)) {
    throw new PackFailure('AUTHORIZATION_REQUIRED', `授权 ${grant.grantId} 的可信签发者登记返回了 Promise：使用点是同步判决，异步未落地不等于已登记`, { grantId: grant.grantId });
  }
  if (known !== true) throw new PackFailure('AUTHORIZATION_REQUIRED', `授权 ${grant.grantId} 的签发者 ${grant.issuer?.kind ?? '未声明'}:${grant.issuer?.id ?? '未声明'} 不在可信登记里（或登记项没有自带受信 kind），使用时拒`, { grantId: grant.grantId ?? null });
  const sourceEvidence = resolveSourceRef(grant.sourceRef);
  if (refusedThenable(sourceEvidence)) {
    throw new PackFailure('SOURCE_UNVERIFIED', `授权 ${grant.grantId} 的来源解析器返回了 Promise：使用点拿不到已落地的受控记录，不能当作来源存在`, { grantId: grant.grantId, sourceRef: grant.sourceRef });
  }
  if (!sourceEvidence) throw new PackFailure('SOURCE_UNVERIFIED', `授权 ${grant.grantId} 的登记来源 ${grant.sourceRef} 在使用点解析不到实际材料`, { grantId: grant.grantId ?? null, sourceRef: grant.sourceRef ?? null });
  // 来源解析必须交回一份**受控记录**（带合法 sha256），不是任意 truthy：`true`／一段文本都不证明材料身份。
  if (typeof sourceEvidence !== 'object' || !SHA256_HEX.test(String(sourceEvidence.sha256 ?? ''))) {
    throw new PackFailure('SOURCE_UNVERIFIED', `授权 ${grant.grantId} 的来源解析结果不是带合法 sha256 的受控记录（实得 ${JSON.stringify(sourceEvidence).slice(0, 80)}）：truthy 不等于来源已核`, { grantId: grant.grantId, sourceRef: grant.sourceRef });
  }
  const issuedAt = parseInstant(grant.issuedAt, 'issuedAt', grant.grantId);
  const expiresAt = parseInstant(grant.expiresAt, 'expiresAt', grant.grantId);
  const revokedAt = parseInstant(grant.revokedAt, 'revokedAt', grant.grantId);
  const at = parseInstant(now, 'now', grant.grantId) ?? new Date();
  if (issuedAt && at < issuedAt) throw new PackFailure('GRANT_SCOPE_MISMATCH', `授权 ${grant.grantId} 的签发时刻是 ${grant.issuedAt}，早于本次使用时刻 ${at.toISOString()} 的使用不成立`, { grantId: grant.grantId });
  if (revokedAt) throw new PackFailure('GRANT_REVOKED', `授权 ${grant.grantId} 已于 ${grant.revokedAt} 撤销，动作 ${action} 不得使用`, { grantId: grant.grantId });
  if (expiresAt && expiresAt <= at) {
    throw new PackFailure('GRANT_EXPIRED', `授权 ${grant.grantId} 已在 ${grant.expiresAt} 到期，动作 ${action} 需要重新授权`, { grantId: grant.grantId, expiresAt: grant.expiresAt, now: at.toISOString() });
  }
  if (subject && (grant.subject.kind !== subject.kind || grant.subject.id !== subject.id)) {
    throw new PackFailure('GRANT_SCOPE_MISMATCH', `授权 ${grant.grantId} 的主体是 ${grant.subject.kind}:${grant.subject.id}，本次是 ${subject.kind}:${subject.id}`, { grantId: grant.grantId });
  }
  if (grant.action !== action) {
    throw new PackFailure('GRANT_SCOPE_MISMATCH', `授权 ${grant.grantId} 允许的动作是 ${grant.action}，本次请求 ${action}`, { grantId: grant.grantId, action, granted: grant.action });
  }
  if (scope.length && !sameOrBroader(grant.scope, scope)) {
    throw new PackFailure('GRANT_SCOPE_MISMATCH', `授权 ${grant.grantId} 的范围 ${grant.scope.join('，')} 不覆盖本次要求的 ${scope.join('，')}`, { grantId: grant.grantId });
  }
  for (const field of ['projectId', 'taskId', 'revision']) {
    const wanted = candidateScope?.[field];
    if (wanted === undefined || wanted === null) continue;
    if (grant.candidateScope[field] !== wanted) {
      throw new PackFailure('GRANT_SCOPE_MISMATCH', `授权 ${grant.grantId} 绑定的是 ${field}=${grant.candidateScope[field]}，本次请求 ${field}=${wanted}`, { field, grantId: grant.grantId });
    }
  }
  if (candidateScope?.routeTaskId && grant.candidateScope.routeTaskId && grant.candidateScope.routeTaskId !== candidateScope.routeTaskId) {
    throw new PackFailure('GRANT_SCOPE_MISMATCH', `授权 ${grant.grantId} 只覆盖路由 ${grant.candidateScope.routeTaskId}，本次请求 ${candidateScope.routeTaskId}`, { grantId: grant.grantId });
  }
  if (candidateScope?.candidateId && Array.isArray(grant.candidateScope.candidateIds) && grant.candidateScope.candidateIds.length && !grant.candidateScope.candidateIds.includes(candidateScope.candidateId)) {
    throw new PackFailure('GRANT_SCOPE_MISMATCH', `授权 ${grant.grantId} 的候选范围内没有候选 ${candidateScope.candidateId}`, { grantId: grant.grantId, candidateId: candidateScope.candidateId });
  }
  if (PRODUCTION_ONLY_ACTIONS.has(action) && grant.environment !== 'PRODUCTION') {
    throw new PackFailure('GRANT_ENVIRONMENT_MISMATCH', `动作 ${action} 需要 PRODUCTION 授权，实得 ${grant.environment}`, { action, environment: grant.environment });
  }
  // Conditions are part of the grant, not decoration under it. A conditional grant is only usable once each
  // condition has actually been judged satisfied; "the request didn't mention them" is not satisfaction.
  const conditions = grant.conditions ?? [];
  if (conditions.length) {
    if (!satisfiedConditions && !conditionJudge) {
      throw new PackFailure('AUTHORIZATION_REQUIRED', `授权 ${grant.grantId} 带条件 ${conditions.join('，')}，本次使用点没有给出条件判定结果，不得按"没提到就算满足"执行`, { grantId: grant.grantId, conditions });
    }
    // 判定必须是逐条明确的 true。Promise／缺判定来源／其它 truthy 形状都不算"这条条件已满足"。
    const unmet = [];
    for (const condition of conditions) {
      const judgement = conditionJudge
        ? conditionJudge(condition, grant)
        : (Array.isArray(satisfiedConditions) ? satisfiedConditions.includes(condition) : null);
      if (refusedThenable(judgement)) {
        throw new PackFailure('AUTHORIZATION_REQUIRED', `授权 ${grant.grantId} 的条件 ${condition} 判定返回了 Promise：使用点是同步判决，异步未落地不能当作已满足`, { grantId: grant.grantId, condition });
      }
      if (judgement !== true) unmet.push({ condition, judgement: judgement === null ? 'NO_JUDGEMENT_SOURCE（既没有布尔 judge，satisfiedConditions 也不是数组）' : String(judgement) });
    }
    if (unmet.length) {
      throw new PackFailure('AUTHORIZATION_REQUIRED', `授权 ${grant.grantId} 的条件尚未满足：${unmet.map(row => `${row.condition}（实得 ${row.judgement}）`).join('；')}`, { grantId: grant.grantId, unmetConditions: unmet.map(row => row.condition) });
    }
  }
  return { ok: true, grantId: grant.grantId, unmetConditions: [], conditionsSatisfied: conditions, sourceRef: grant.sourceRef, sourceSha256: sourceEvidence.sha256 };
}

// Real, in-scope, still-valid authorisations may be reused - that is the point of having a grant instead of a
// per-step prompt. Reuse still goes through the same check.
// 候选筛选与使用时校验是两件事：主体/动作/范围/候选身份对不上的那份只是"不是它的候选"，
// 必须继续往下找（评审 WB R03 的 H7：一份 action 不符的 grant 排在前面时，旧写法当场抛出
// GRANT_SCOPE_MISMATCH，后面真正匹配的 grant 永远没机会被看）。
// 一旦身份匹配上了，撤销／过期／未满足条件这类真实拒绝原样抛出，不许被另一份授权盖掉。
const identityMatches = (grant, request) => {
  if (!grant || grant.schemaVersion !== ACTION_GRANT_SCHEMA) return false;
  if (request.action && grant.action !== request.action) return false;
  if (request.subject && (grant.subject?.kind !== request.subject.kind || grant.subject?.id !== request.subject.id)) return false;
  if (Array.isArray(request.scope) && request.scope.length && !sameOrBroader(grant.scope, request.scope)) return false;
  for (const field of ['projectId', 'taskId', 'revision']) {
    const wanted = request.candidateScope?.[field];
    if (wanted !== undefined && wanted !== null && grant.candidateScope?.[field] !== wanted) return false;
  }
  if (request.candidateScope?.routeTaskId && grant.candidateScope?.routeTaskId && grant.candidateScope.routeTaskId !== request.candidateScope.routeTaskId) return false;
  if (request.candidateScope?.candidateId && Array.isArray(grant.candidateScope?.candidateIds) && grant.candidateScope.candidateIds.length && !grant.candidateScope.candidateIds.includes(request.candidateScope.candidateId)) return false;
  return true;
};

export function reuseGrant(library = [], request = {}) {
  const candidates = [];
  const refused = [];
  for (const grant of library) {
    if (!identityMatches(grant, request)) continue;
    candidates.push(grant.grantId ?? null);
    // 只对"这份授权已经不能为本次动作所用"（过期/撤销/条件未满足）继续找下一条同名范围内的有效授权；
    // schema、信任边界与范围不符一类错误不吞：它们要么是本条就该拒，要么是候选根本不匹配（已在上面筛掉）。
    try {
      return { grant: checkGrant(grant, request), reused: true };
    } catch (error) {
      if (error.code !== 'GRANT_EXPIRED' && error.code !== 'GRANT_REVOKED') throw error;
      refused.push({ grantId: grant.grantId ?? null, code: error.code, reason: error.message });
      continue;
    }
  }
  // D4：身份匹配过、只是自身失效了的那些候选，拒因原样留着。只有过期／撤销授权在场时，读到的必须是
  // GRANT_EXPIRED／GRANT_REVOKED，而不是被折成一句通用"缺授权"——两者是不同的事实，
  // 前者说"这份授权存在但已失效，需要重新授权"，后者说"根本没人授过"。
  if (refused.length) {
    const first = refused[0];
    throw new PackFailure(first.code, `覆盖该动作与范围的授权全部自身失效：${refused.map(row => `${row.grantId}=${row.code}（${row.reason}）`).join('；')}`, { grantId: first.grantId, candidates, refused });
  }
  throw new PackFailure('AUTHORIZATION_REQUIRED', `现有 ${library.length} 份授权里没有覆盖该动作与范围的有效授权（身份匹配的候选 ${candidates.length} 份）`, { candidates, request: { action: request.action, scope: request.scope } });
}

// 宿主受保护使用点（H01 3.6 的真实接入面）：策略、当前主体、受信签发者登记、受控授权记录与条件判定
// 全部来自宿主代码交来的接口，绝不取 request.context 的自述。缺任一项就是拒，不是"没提到就允许"；
// 同一 protected 实例里删 h01、删 grant、请求自称 legacy 都只得到拒，没有降级路径。
export function assertHostAuthorized({ host, action, capability = null, request = null, now = null } = {}) {
  const refusal = (code, message, details = {}) => ({ mode: 'protected', authorization: null, refusal: { code, message, details: { capability, action, ...details } } });
  const at = now ?? host?.now ?? new Date().toISOString();
  const subject = host?.subject;
  if (!subject || typeof subject.kind !== 'string' || !subject.kind || typeof subject.id !== 'string' || !subject.id) {
    return refusal('AUTHORIZATION_REQUIRED', '宿主 authority 没有完整的当前主体（subject.kind/id）：缺主体就不比范围，直接拒而不是把这一项跳过');
  }
  if (!GRANT_ACTIONS.has(action)) {
    return refusal('AUTHORIZATION_REQUIRED', `宿主把 capability '${capability ?? '(未给)'}' 映射成 ${action}，但 ${action} 不在 ActionGrant 的动作枚举里：映射本身不合法，不能拿去比范围`);
  }
  const identity = request?.context?.taskIdentity ?? null;
  if (!identity || !identity.projectId || !identity.taskId || !Number.isInteger(identity.revision) || !Array.isArray(identity.routeBindingKeys) || !identity.routeBindingKeys.length) {
    return refusal('AUTHORIZATION_REQUIRED', '受保护动作要求本次请求带完整的 H01 任务身份（projectId/taskId/revision/routeBindingKeys）：删掉 h01 不减少必须比较项，只得到拒');
  }
  if (typeof host.grantFor !== 'function') {
    return refusal('AUTHORIZATION_REQUIRED', '宿主 authority 没有 grantFor 提供者：受控授权记录必须来自宿主自己的具名映射，请求携带的 grant 对象不参与判定');
  }
  const candidateScope = { projectId: identity.projectId, taskId: identity.taskId, revision: identity.revision };
  const record = host.grantFor({ action, subject, candidateScope, capability });
  if (refusedThenable(record)) return refusal('SOURCE_UNVERIFIED', '宿主 grantFor 返回了 Promise：受控授权记录必须在使用点同步落地，异步未当成"有授权"');
  if (!record) {
    return refusal('AUTHORIZATION_REQUIRED', `宿主登记里没有覆盖动作 ${action}、主体 ${subject.kind}:${subject.id}、任务 ${candidateScope.taskId}@${candidateScope.revision} 的授权记录`, { candidateScope });
  }
  const issuers = host.issuers ?? null;
  const sourceRecordFor = typeof host.sourceRecordFor === 'function' ? host.sourceRecordFor : null;
  if (!issuers || !sourceRecordFor) {
    return refusal('AUTHORIZATION_REQUIRED', '宿主 authority 缺受信 issuer 登记或受控来源解析器：缺一就不构成可信授权，不按默认放行处理');
  }
  const conditions = typeof host.conditionsFor === 'function' ? host.conditionsFor(record) : (host.conditionsSatisfied ?? null);
  if (refusedThenable(conditions)) return refusal('AUTHORIZATION_REQUIRED', '宿主条件证据返回了 Promise：使用点要的是同步判决');
  let checked;
  try {
    checked = checkGrant(record, {
      subject, action, scope: [identity.projectId], candidateScope, now: at,
      satisfiedConditions: conditions, issuerRegistry: issuers, resolveSourceRef: sourceRecordFor,
    });
  } catch (error) {
    if (!(error instanceof PackFailure)) throw error;
    return refusal(error.code ?? 'AUTHORIZATION_REQUIRED', `宿主受保护动作 ${action} 的授权核验未通过：${error.message}`, { grantId: record.grantId ?? null, usePointDetails: error.details ?? null });
  }
  return {
    mode: 'protected',
    refusal: null,
    // 同一份核验结果随后交给 handler：handler 看到的就是这里绑定的那一次判定，不再自己判一遍。
    // 记录身份也在这里钉住（canonical 摘要），否则"某同名文件存在"就能冒充授权记录本身。
    authorization: {
      trusted: true,
      source: 'host-authority',
      grantId: checked.grantId,
      grantRecordSha256: canonicalDigest(record),
      action,
      capability,
      issuer: record.issuer,
      subject: record.subject,
      scope: record.scope,
      candidateScope: record.candidateScope,
      issuedAt: record.issuedAt ?? null,
      expiresAt: record.expiresAt ?? null,
      revokedAt: record.revokedAt ?? null,
      sourceRef: checked.sourceRef,
      sourceSha256: checked.sourceSha256,
      conditionsSatisfied: checked.conditionsSatisfied,
      verifiedAt: at,
    },
  };
}

export const revokeGrant = (grant, at = new Date().toISOString()) => ({ ...grant, revokedAt: at });
