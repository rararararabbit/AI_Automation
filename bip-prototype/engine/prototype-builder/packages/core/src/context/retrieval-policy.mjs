// H12 14.3 — 最小可信授权桥（与原通过版检索适配器共存的独立接入面）。
//
// 这份模块不重写检索；它把"可信宿主身份 / 项目 / 阶段 / 授权"接到既有 search-adapter 的 policy 接点上，
// 并补齐所有公开返回路径（search / index / getIndex / getIndexDigest / 旧结果复用）在使用时重判。
// 真正的授权判定全部复用 H01 3.6 的 checkGrant（ARTIFACT_READ），不新造 ACL 数据库，也不做第二份 grant 权威。
//
// 信任边界（与任务书一致）：
// - 主体 / 签发者登记 / 受控来源解析 / 当前阶段 / 资料允许用途，全部由可信宿主代码交来，绝不信 request.context 的自述，
//   也不信来源正文里写的角色。
// - 缺任一必需可信上下文即拒绝——"没提到"不等于"允许"。
// - 保留 search-adapter 无 policy 时的既有本地检索语义；但那一路不被称作"已授权/受控"，正式入口必须走本桥。
// - 权限失败保持 ACCESS_DENIED / GRANT_REVOKED / GRANT_EXPIRED 等具名结局，绝不折成 NO_MATCH。
import { PackFailure } from '../errors.mjs';
import { checkGrant, ACTION_GRANT_SCHEMA, GRANT_ACTIONS } from './action-grant.mjs';
import { createSearchAdapter, AVAILABILITY, contextFragmentFromHit, isControlledResult, assertManifestable, assertBindingIntact } from './search-adapter.mjs';
import { contextManifestOf } from './context-manifest.mjs';

// 复用 H01 3.6 既有的 ARTIFACT_READ 动作：读资料内容这一动作本就在码表里，不扩表、不另立动作。
export const RETRIEVAL_GRANT_ACTION = 'ARTIFACT_READ';
export const RETRIEVAL_POLICY_ID = 'yondesign.retrieval-authorization/v1';

// 受信宿主契约（全部由宿主代码交来，绝不取 request.context 自述）：
//   subject: { kind, id }                                         当前可信主体
//   issuers: issuerRegistry                                       ｜ 受信签发者登记（Set/数组/函数，条目须自带受信 kind）
//   sourceRecordFor(ref): { sha256 } | null                       ｜ 受控来源解析器（必须回带合法 sha256 的受控记录）
//   grantFor({ action, subject, candidateScope, capability })     ｜ 受控授权记录提供器（返回 action-grant.v1 对象或 null）
//   projectStageFor(projectId): string | null                    ｜ 可信"当前阶段"（research/review/release…）
//   materialUsePolicy: { isPermittedUse } | function              ｜ 资料允许用途判定（可信宿主当前策略）
//   now(): string                                                 ｜ 当前时刻（可选，默认 new Date().toISOString()）
// 缺任一项必需项即拒绝——不按"没提到就允许"处理。
// 必需可信上下文含：当前主体、受信签发者登记、受控来源解析器、受控授权记录提供器，
// 以及"当前阶段判定 projectStageFor"与"资料允许用途判定 materialUsePolicy"——后两者是受控检索的
// 授权门禁的一部分（阶段/用途决定这份资料本轮能否被承重引用），缺任一都不构成"允许"，必须在读取前拒。
const hasTrustedContext = (host) => {
  if (!host || typeof host !== 'object') return false;
  const subject = host.subject;
  if (!subject || typeof subject.kind !== 'string' || !subject.kind || typeof subject.id !== 'string' || !subject.id) return false;
  if (!Array.isArray(host.issuers) && typeof host.issuers !== 'function' && typeof host.issuers !== 'string') return false;
  if (typeof host.sourceRecordFor !== 'function') return false;
  if (typeof host.grantFor !== 'function') return false;
  // 必需可信上下文：当前阶段与资料允许用途判定缺失即拒绝（ROOT-158 #1）。
  if (typeof host.projectStageFor !== 'function') return false;
  if (!host.materialUsePolicy || (typeof host.materialUsePolicy !== 'function' && (typeof host.materialUsePolicy !== 'object' || typeof host.materialUsePolicy.isPermittedUse !== 'function'))) return false;
  return true;
};

// 单个声明来源在"当前"授权下是否可读。每次使用都重判；返回结构化具名结论，不抛"没权限 = 空结果"。
export function resolveSourceAuthorization({ host, source, request = {} } = {}) {
  if (!hasTrustedContext(host)) {
    return { ok: false, code: 'AUTHORIZATION_REQUIRED', reason: '缺受信宿主上下文（subject/issuers/sourceRecordFor/grantFor 至少其一缺失）：授权桥不采信请求自述或来源正文' };
  }
  const subject = host.subject;
  if (!GRANT_ACTIONS.has(RETRIEVAL_GRANT_ACTION)) {
    // 防御：动作枚举必须含 ARTIFACT_READ；缺则属接入配置错误，不是可放行状态。
    return { ok: false, code: 'AUTHORIZATION_REQUIRED', reason: `检索授权动作 ${RETRIEVAL_GRANT_ACTION} 不在 ActionGrant 动作枚举里` };
  }

  // 1) 资料允许用途 + 当前阶段门禁（可信宿主当前策略）。本桥要求 host 必提供 materialUsePolicy（见
  //    hasTrustedContext）——"未声明用途策略"是接入缺失，不是"允许一切"。用途/阶段不符复用既有的
  //    GRANT_SCOPE_MISMATCH：资料允许的用途与本轮承重引用的用途/阶段不在同一授权范围，不得按同名近似放行。
  const stage = typeof host.projectStageFor === 'function' ? host.projectStageFor(source.project) : null;
  const usePolicy = host.materialUsePolicy;
  if (usePolicy) {
    const verdict = typeof usePolicy === 'function'
      ? usePolicy(source, request, { stage })
      : (typeof usePolicy.isPermittedUse === 'function' ? usePolicy.isPermittedUse(source, request, { stage }) : null);
    if (typeof verdict !== 'boolean') {
      return { ok: false, code: 'AUTHORIZATION_REQUIRED', reason: 'materialUsePolicy 必须返回布尔判决，非布尔判决不能当成放行' };
    }
    if (!verdict) {
      return { ok: false, code: 'GRANT_SCOPE_MISMATCH', reason: `资料 ${source.id} 的允许用途与可信宿主当前阶段 ${stage ?? '未声明'} 下的策略不符，不在本次授权范围` };
    }
  }

  // 2) ARTIFACT_READ grant（真实 subject/action/scope/candidateScope/issuerRegistry/sourceRef/过期撤销）。
  //    scope/candidateScope 以"请求要求的 projectId/任务修订/路由/候选"为准；请求未给任务修订时回落到来源声明项目
  //    ——但不回落到"无项目"。任务修订/路由/候选身份一并交 checkGrant 比对，错任务修订不得 HIT（ROOT-158 #2）。
  const candidateScope = {
    projectId: request.projectId ?? source.project,
    taskId: request.taskId ?? null,
    revision: request.revision ?? null,
    routeTaskId: request.routeTaskId ?? null,
    candidateId: request.candidateId ?? null,
  };
  const record = host.grantFor({ action: RETRIEVAL_GRANT_ACTION, subject, candidateScope, capability: 'retrieval' });
  if (!record) {
    return { ok: false, code: 'AUTHORIZATION_REQUIRED', reason: `宿主登记里没有覆盖动作 ${RETRIEVAL_GRANT_ACTION}、主体 ${subject.kind}:${subject.id}、项目 ${candidateScope.projectId} 的授权记录` };
  }
  try {
    checkGrant(record, {
      subject,
      action: RETRIEVAL_GRANT_ACTION,
      scope: [candidateScope.projectId],
      candidateScope,
      now: typeof host.now === 'function' ? host.now() : undefined,
      issuerRegistry: host.issuers,
      resolveSourceRef: host.sourceRecordFor,
    });
  } catch (error) {
    if (!(error instanceof PackFailure)) throw error;
    // 撤销/过期/范围不符/未登记签发者/假来源——原样保留 checkGrant 的具名 code，不折成通用缺授权。
    return { ok: false, code: error.code ?? 'AUTHORIZATION_REQUIRED', reason: `检索授权核验未通过：${error.message}` };
  }
  return { ok: true, grantId: record.grantId ?? null, sourceRef: record.sourceRef ?? null, stage };
}

// 把上面的解析包成 search-adapter 的 policy 接点：返回布尔，但把每次具名判决写进独立可核日志，
// 使"未读"可由排除项+决策日志证明，而不是靠空结果推断。
export function createRetrievalPolicy({ host, action = RETRIEVAL_GRANT_ACTION, onDecision = null, policyId = RETRIEVAL_POLICY_ID } = {}) {
  const record = (entry) => { if (typeof onDecision === 'function') onDecision(entry); };
  return {
    id: policyId,
    // isAllowed 读内容之前执行；被排除的来源一个字节都不读（selectSources 只把通过的来源交给 buildSourceIndex）。
    isAllowed: (source, request = {}) => {
      const { ok, code, reason } = resolveSourceAuthorization({ host, source, request });
      record({
        sourceId: source?.id ?? null,
        project: source?.project ?? null,
        allowed: ok,
        code: ok ? null : code,
        reason: ok ? null : reason,
        at: typeof host?.now === 'function' ? host.now() : null,
      });
      return ok;
    },
  };
}

// 受控检索封装：拥有可信宿主，所有公开入口按当前授权重判。search / getIndex / getIndexDigest 经本次
// search-adapter 修复后每次重建（撤权后不再返回旧缓存）；consumeResult 对"旧结果引用"在消费 H01 桥前
// 按当前授权重核，撤权/过期则具名拒绝而非复用旧正文。
export function createControlledRetrieval({ sources, host, action = RETRIEVAL_GRANT_ACTION, engineId = 'controlled-retrieval' } = {}) {
  const decisions = [];
  const policy = createRetrievalPolicy({ host, action, onDecision: (entry) => decisions.push(entry) });
  // ROOT-181：受控模式适配器在 finalize 时直接把结果签入 issuedControlled（不经任何"重新认领"能力），
  // 因此即便底层 adapter 被暴露（controlled.adapter.search），其结果也走受控门禁、公开桥认不出——
  // 关闭"公开 adapter.search 仍签发 local"的旁路。不再设置/依赖任何可篡改载荷布尔。
  const adapter = createSearchAdapter({ sources, policy, engineId, mode: 'controlled' });
  const issuedResults = new WeakSet();
  const search = adapter.search.bind(adapter);
  return {
    engineId: adapter.engineId,
    // 独立可核决策日志：每次 isAllowed 的具名判决都在这里，配合"被排除来源不进索引"即可证明未读。
    decisions,
    adapter,
    // 受控检索：受控模式适配器在 finalize 时直接签发受控结果（见上面的 mode），公开桥认不出。
    search: (query, options = {}) => {
      const result = search(query, options);
      issuedResults.add(result);
      return result;
    },
    getIndex: (request = {}) => adapter.getIndex(request),
    getIndexDigest: (request = {}) => adapter.getIndexDigest(request),
    // 旧结果引用重用：消费 search() 结果进 H01 承重清单前，按"当前"授权对每个内容命中重判——
    // 撤权/过期复用 checkGrant 既有的具名码拒绝，不折 NO_MATCH、不复用旧正文。目标清单身份完全由调用方
    // 显式 options 给出，并作为 candidateScope 交 checkGrant 比对本轮"当前"授权；不以结果载荷上任何可被
    // 调用方篡改的字段（__authIdentity/__revalidated/__controlled）作为信任锚或身份凭据（ROOT-165）。
    // 因此：删 __authIdentity 也跨不了项目（候选身份来自 options+当前授权）；撤权后同选项再消费即 GRANT_REVOKED；
    // 成功消费不留下任何永久通行标（不再写 __revalidated），公开桥也不再据此放行。
    consumeResult: (result, options = {}) => {
      if (!result || !Array.isArray(result.hits)) {
        throw new PackFailure('ARGUMENT_INVALID', 'consumeResult 只接受 search() 返回的结果对象', { result: typeof result });
      }
      // 结果必须由当前实例签发；模块级受控身份不能证明结果属于本实例。
      // clone/未知/伪造对象不在登记中→明确拒；绝不采信任何可篡改载荷布尔（__controlled/__authIdentity 等）。
      if (!issuedResults.has(result) || !isControlledResult(result)) {
        throw new PackFailure('AUTHORIZATION_REQUIRED', 'consumeResult 仅接受本受控检索真实签发的受控结果（clone/未知/伪造对象拒，不采信任何载荷标记）', { controlled: result && result.__controlled === true });
      }
      // 内容绑定校验（ROOT-181）：受控结果在消费前必须仍是 finalize 时签发的原始命中/来源/授权实例，
      // 命中被替换或摘要被篡改一律拒（IDENTITY_MISMATCH），不再有"重分类后改摘要绕过"的路径。
      assertBindingIntact(result);
      // 目标清单身份由调用方显式给出；缺项目即无法绑定身份→拒。绝不从结果载荷推断身份。
      const targetProject = options.projectId ?? null;
      const targetTask = options.taskId ?? null;
      const targetRevision = options.revision ?? null;
      if (typeof targetProject !== 'string' || !targetProject.trim()) {
        throw new PackFailure('ARGUMENT_INVALID', 'consumeResult 必须由调用方显式给出 projectId：受控清单身份不可从结果载荷推断', { projectId: targetProject });
      }
      const denied = [];
      for (const hit of result.hits) {
        if (hit.availability !== AVAILABILITY.CONTENT_SNAPSHOT) continue;
        const declared = sources.find(candidate => candidate.id === hit.sourceId);
        if (!declared) {
          denied.push({ sourceId: hit.sourceId, code: 'SOURCE_UNVERIFIED', reason: `命中来源 ${hit.sourceId} 不在本次声明集合` });
          continue;
        }
        // 每次消费都按"当前"授权重判：候选身份取调用方显式 options（项目/任务/修订/路由/候选），
        // 复用 checkGrant 既有的具名码。错项目/任务/修订或撤权/过期都会在这里被本轮回授权拒掉。
        const { ok, code, reason } = resolveSourceAuthorization({
          host, source: declared, request: {
            projectId: targetProject,
            scope: options.scope ?? null,
            taskId: targetTask,
            revision: targetRevision,
            routeTaskId: options.routeTaskId ?? null,
            candidateId: options.candidateId ?? null,
          },
        });
        if (!ok) denied.push({ sourceId: hit.sourceId, code, reason });
      }
      if (denied.length) {
        // 复用 checkGrant 既有的具名码（GRANT_REVOKED/GRANT_EXPIRED/GRANT_SCOPE_MISMATCH/SOURCE_UNVERIFIED…），
        // 不新造码；ROOT-158 #4 要求不扩共享错误名册。
        throw new PackFailure(denied[0].code, `旧结果引用「${result.query?.text ?? ''}」的 ${denied.length} 个内容来源当前授权已失效，不得复用其旧正文：${denied.map(row => `${row.sourceId}=${row.code}`).join('；')}`, { denied, priorStatus: result.status });
      }
      // 受保护内部格式化：成功通过"当前"授权重判后，用本模块私有 assertManifestable + H01 既有
      // contextFragmentFromHit / contextManifestOf 生成承重清单。不暴露任何可直接吃受控结果造清单的
      // 公开后门——受控结果绝不从 buildContextManifest（本地专用、门禁 issuedLocal）放行。
      assertManifestable(result);
      const observedAt = options.observedAt ?? null;
      const ruleVersion = options.ruleVersion ?? null;
      const fragments = result.hits.map(hit => contextFragmentFromHit(hit, { observedAt, ruleVersion }));
      const duplicate = fragments.map(fragment => fragment.fragmentId).filter((id, index, all) => all.indexOf(id) !== index);
      if (duplicate.length) {
        throw new PackFailure('CONTRACT_UNBOUND', `同一批命中产生重复 fragmentId：${[...new Set(duplicate)].join('，')}；身份歧义即拒绝，不按顺序择一`, { duplicate: [...new Set(duplicate)] });
      }
      return contextManifestOf({ projectId: targetProject, taskId: targetTask, revision: targetRevision, ruleVersion, manifestId: options.manifestId ?? null, fragments });
    },
  };
}
