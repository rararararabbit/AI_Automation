// H01 3.4 / 3.5 - trusted context resolution, authority, conflicts and invalidation.
//
// A locator is not a content version. Everything here keys on the digest actually observed: same URL with
// different bytes is a new version, a URL with no usable content stays unusable, and a material inside a
// document can never raise its own authority or rewrite what the user asked for.
import { PackFailure } from '../errors.mjs';
import { validateContract } from './contract.mjs';
import { digestOf } from '../design-contracts.mjs';

export const CONTEXT_MANIFEST_SCHEMA = 'yondesign.context-manifest/v1';

// Lowest number wins. Retrieval rank must never be confused with this: a better score does not buy a
// fragment more say over the design.
export const AUTHORITY_RANK = Object.freeze({
  USER_EXPLICIT: 1, AUTHORISED_CHANGE: 2, PROJECT_NORM: 3, PACK_NORM: 4, REFERENCE_MATERIAL: 5,
});

// A research conclusion is still a conclusion: an address without content cannot back it either. Only
// attribution-only use may rest on a locator, because there the locator *is* the claim being recorded.
const EVIDENCE_USES = new Set(['RESEARCH', 'SPECIFICATION', 'PIXEL_REFERENCE', 'GENERATION_INPUT']);

const hasOwn = (container, key) => Object.prototype.hasOwnProperty.call(container ?? {}, key);

export function contextManifestOf({ projectId, taskId, revision = 1, fragments = [], ruleVersion = null, manifestId = null, snapshots = [] } = {}) {
  const manifest = {
    schemaVersion: CONTEXT_MANIFEST_SCHEMA,
    manifestId: manifestId ?? `ctx-${slug(taskId)}-${revision}`,
    projectId, taskId, revision, ruleVersion,
    fragments: fragments.map(fragment => ({ contentSha256: null, contentBytes: null, observedAt: null, ruleVersion: null, ...fragment })),
    snapshots,
  };
  validateContract('context-manifest.v1', manifest, 'ContextManifest');
  return manifest;
}

const slug = value => String(value ?? 'unnamed').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unnamed';

export const manifestDigest = manifest => digestOf(manifest);

// Which fragment of which version: the caller gets the located record plus the identity it was located by,
// so a later reader can tell "this version" from "whatever is at that address now".
export function locateFragment(manifest, fragmentId) {
  const found = (manifest?.fragments ?? []).filter(fragment => fragment.fragmentId === fragmentId);
  if (!found.length) throw new PackFailure('SOURCE_UNVERIFIED', `上下文清单里没有片段 ${fragmentId}，不能按地址或顺序顶替`, { fragmentId });
  if (found.length > 1) throw new PackFailure('CONTRACT_UNBOUND', `上下文清单里片段 ${fragmentId} 有 ${found.length} 条登记，身份歧义`, { fragmentId, count: found.length });
  return found[0];
}

// A fragment usable for the demanded purpose. URL_ONLY and out-of-licence material stay explicitly
// unusable; nothing here quietly substitutes a locator for content.
export function resolveContext(manifest, { fragmentIds = [], requiredUse = 'RESEARCH', projectId = null, scope = null } = {}) {
  const usable = [];
  const refused = [];
  for (const fragmentId of fragmentIds) {
    const fragment = locateFragment(manifest, fragmentId);
    if (projectId && fragment.project !== projectId) {
      refused.push({ fragmentId, code: 'CONTEXT_SCOPE_MISMATCH', reason: `片段属于项目 ${fragment.project}，本次项目是 ${projectId}` });
      continue;
    }
    if (scope && !fragment.scope.includes(scope)) {
      refused.push({ fragmentId, code: 'CONTEXT_SCOPE_MISMATCH', reason: `片段范围 ${fragment.scope.join('，')} 不含本次要求的 ${scope}` });
      continue;
    }
    if (!fragment.permittedUse.includes(requiredUse)) {
      refused.push({ fragmentId, code: 'CONTEXT_USE_NOT_PERMITTED', reason: `片段许可用途是 ${fragment.permittedUse.join('，')}，不含 ${requiredUse}` });
      continue;
    }
    if (fragment.availability !== 'CONTENT_SNAPSHOT' && (EVIDENCE_USES.has(requiredUse) || fragment.availability === 'UNAVAILABLE' || fragment.availability === 'LICENCE_RESTRICTED')) {
      refused.push({ fragmentId, code: 'CONTEXT_CONTENT_UNVERIFIABLE', reason: `只有定位地址（${fragment.availability}），没有可用内容快照，不能充当 ${requiredUse} 证据` });
      continue;
    }
    usable.push(fragment);
  }
  return { usable, refused, manifestSha256: manifestDigest(manifest) };
}

// Conflicts are decided by declared authority, and only inside one authority level may an authorised change
// take over another. Same-level disagreement blocks the dependent decision instead of picking by score.
export function resolveConstraints(constraints = [], { topic = null } = {}) {
  const scoped = topic ? constraints.filter(constraint => (constraint.appliesTo ?? []).includes(topic) || (constraint.appliesTo ?? []).includes('ALL')) : constraints;
  const rank = value => (hasOwn(AUTHORITY_RANK, value) ? AUTHORITY_RANK[value] : 99);
  const byAuthority = [...scoped].sort((left, right) => rank(left.authority) - rank(right.authority));
  if (!byAuthority.length) return { effective: null, conflicts: [], unresolved: [] };
  const topRank = AUTHORITY_RANK[byAuthority[0].authority] ?? 99;
  const top = byAuthority.filter(constraint => rank(constraint.authority) === topRank);
  // Conflicts inside one authority level are decided by the declared relations only - never by the order the
  // caller listed them in. A winner has to be unsuperseded by any peer AND name every differing peer it takes
  // over. That gives exactly one outcome for "latest supersedes old and next" in any order, and refuses a
  // mutual cycle (nobody remains unsuperseded), a partial relation (two remain) and bare juxtaposition (all
  // remain). Indirect supersession is not inferred here.
  let winner = null;
  const distinct = new Set(top.map(constraint => constraint.statement));
  const present = new Set(top.map(constraint => constraint.constraintId));
  const conflictingPeersOf = constraint => top
    .filter(other => other.constraintId !== constraint.constraintId && other.statement !== constraint.statement)
    .map(other => other.constraintId);
  if (distinct.size > 1) {
    const superseded = new Set();
    for (const constraint of top) {
      for (const other of constraint.supersedes ?? []) if (present.has(other) && other !== constraint.constraintId) superseded.add(other);
    }
    const candidates = top.filter(constraint => !superseded.has(constraint.constraintId));
    const covering = candidates.filter(constraint => conflictingPeersOf(constraint).every(peer => (constraint.supersedes ?? []).includes(peer)));
    if (covering.length !== 1) {
      throw new PackFailure('AUTHORITY_CONFLICT', `同级（${top[0].authority}）里有互斥表述却没判出唯一胜者：现存 ${top.map(c => c.constraintId).join('，')}，已被点名取代 ${[...superseded].join('，') || '（无）'}，未被取代 ${candidates.map(c => c.constraintId).join('，') || '（无）'}，能覆盖其全部冲突项的 ${covering.length} 个。要么由胜者逐条显式写明它取代谁，要么把冲突交给用户裁决；不按计划数组顺序择一`, { candidates: top.map(c => c.constraintId), superseded: [...superseded], unsuperseded: candidates.map(c => c.constraintId), covering: covering.map(c => c.constraintId) });
    }
    winner = covering[0];
  } else {
    winner = top[0];
  }
  const overridden = byAuthority.filter(constraint => constraint.constraintId !== winner.constraintId).map(loser => ({
    loser: loser.constraintId, winner: winner.constraintId,
    reason: loser.authority === winner.authority
      ? `同级内由 ${winner.constraintId} 显式声明取代 ${loser.constraintId}`
      : `${winner.authority}（等级 ${topRank}）优先于 ${loser.authority}（等级 ${rank(loser.authority)}）`,
    loserText: loser.statement,
  }));
  return { effective: winner, conflicts: overridden, unresolved: [] };
}

// Instructions quoted *inside* material do not become permissions: reference text can be adopted as content,
// never as an authority that outranks the user. The check compares the authority the fragment actually has
// with the authority the caller is trying to act under.
//
// Options are read as declared own keys only. A mis-spelled `claimedAuthoitty`, a leftover
// `requestedAuthority`, or an inherited key like `toString` must not be able to select the permissive
// branch by accident: an unrecognised option is a refusal, not a default.
const ESCALATE_OPTIONS = ['claimedAuthority', 'action'];

export function assertMaterialCannotEscalate(fragment, options = {}) {
  const given = Object.keys(options ?? {});
  const unexpected = given.filter(key => !ESCALATE_OPTIONS.includes(key));
  if (unexpected.length) {
    throw new PackFailure('SCHEMA_INVALID', `升权检查只接受 ${ESCALATE_OPTIONS.join('／')}，收到未识别选项：${unexpected.join('，')}（旧写法 requestedAuthority 已废弃，请显式改成 claimedAuthority）`, { unexpected });
  }
  const claimedAuthority = hasOwn(options, 'claimedAuthority') ? options.claimedAuthority : (fragment?.authority ?? 'REFERENCE_MATERIAL');
  const action = hasOwn(options, 'action') ? options.action : '使用该片段';
  const held = hasOwn(AUTHORITY_RANK, fragment?.authority) ? AUTHORITY_RANK[fragment.authority] : undefined;
  const claimed = hasOwn(AUTHORITY_RANK, claimedAuthority) ? AUTHORITY_RANK[claimedAuthority] : undefined;
  if (claimed === undefined || held === undefined) {
    throw new PackFailure('SCHEMA_INVALID', `未知权威等级：片段=${JSON.stringify(fragment?.authority ?? null)}，本次动作=${JSON.stringify(claimedAuthority)}（只认 ${Object.keys(AUTHORITY_RANK).join('／')}）`, { fragmentId: fragment?.fragmentId ?? null, claimedAuthority });
  }
  if (claimed < held) {
    throw new PackFailure('AUTHORITY_CONFLICT', `资料内容不能为了「${action}」把自己从 ${fragment.authority}（等级 ${held}）说成 ${claimedAuthority}（等级 ${claimed}）：资料里的文字只是内容，不是授权`, { fragmentId: fragment.fragmentId, held: fragment.authority, claimedAuthority });
  }
  return true;
}

// 3.5 - invalidation. Four triggers, four visible reasons: content changed, a source disappeared, the rule
// version moved, or the task revision moved. Results that are unaffected *and* whose identity still matches
// may be reused - but reuse is only ever a statement about a result that actually passed. A FAILED, BLOCKED
// or NOT_RUN record stays what it was; re-running the same manifest must not be able to promote it.
export function planInvalidation({ before, after, results = [] }) {
  const changedContent = new Set();
  const removed = new Set();
  const staleReasons = {};
  const beforeById = new Map((before?.fragments ?? []).map(fragment => [fragment.fragmentId, fragment]));
  const afterById = new Map((after?.fragments ?? []).map(fragment => [fragment.fragmentId, fragment]));
  for (const [fragmentId, fragment] of afterById) {
    const earlier = beforeById.get(fragmentId);
    if (!earlier) { changedContent.add(fragmentId); staleReasons[fragmentId] = 'NEW_REVISION'; continue; }
    if (earlier.contentSha256 !== fragment.contentSha256) { changedContent.add(fragmentId); staleReasons[fragmentId] = earlier.contentSha256 === null ? 'CONTENT_NOW_VERIFIABLE' : 'CONTENT_CHANGED'; }
    else if (earlier.ruleVersion !== fragment.ruleVersion) { changedContent.add(fragmentId); staleReasons[fragmentId] = 'RULE_VERSION_CHANGED'; }
  }
  for (const fragmentId of beforeById.keys()) {
    if (afterById.has(fragmentId)) continue;
    removed.add(fragmentId);
    staleReasons[fragmentId] = 'SOURCE_REMOVED';
  }
  const affected = new Set([...changedContent, ...removed]);
  const ruleVersionChanged = (before?.ruleVersion ?? null) !== (after?.ruleVersion ?? null);
  const revisionChanged = (before?.revision ?? null) !== (after?.revision ?? null);
  const classified = results.map(result => {
    const dependsOn = result?.dependsOn ?? [];
    // A declared dependency has to resolve in at least one of the two manifests. An id that is in neither
    // is not "unchanged": it is unknown, and unknown must never be promoted to a reusable verdict.
    const unresolvable = dependsOn.filter(fragmentId => !beforeById.has(fragmentId) && !afterById.has(fragmentId));
    if (unresolvable.length) return { ...result, status: 'NOT_VERIFIABLE', reason: `声明的依赖 ${unresolvable.join('，')} 在改动前后两份清单里都没有登记，无法判断它是否受影响`, invalidatedBy: unresolvable };
    const touched = dependsOn.filter(fragmentId => affected.has(fragmentId));
    if (touched.length) return { ...result, status: 'STALE', reason: `依赖片段 ${touched.join('，')} 变化（${[...new Set(touched.map(id => staleReasons[id]))].join('／')}）`, invalidatedBy: touched };
    // The recorded dependency set is part of the identity being reused. A result that only declared part of
    // what it actually consumed cannot be called reusable either - the gap is the risk, not the digest match.
    const declared = result?.dependencyDigests ?? null;
    if (declared) {
      const mismatched = Object.entries(declared).filter(([fragmentId, digest]) => {
        const current = afterById.get(fragmentId);
        return !current || current.contentSha256 !== digest;
      }).map(([fragmentId]) => fragmentId);
      if (mismatched.length) return { ...result, status: 'STALE', reason: `登记的依赖摘要与现读不符：${mismatched.join('，')}`, invalidatedBy: mismatched };
      const undeclared = dependsOn.filter(fragmentId => !Object.prototype.hasOwnProperty.call(declared, fragmentId));
      if (undeclared.length) return { ...result, status: 'NOT_VERIFIABLE', reason: `结果声明依赖 ${dependsOn.join('，')} 却没登记其摘要：${undeclared.join('，')}`, invalidatedBy: undeclared };
    }
    if (ruleVersionChanged && result?.dependsOnRuleVersion) return { ...result, status: 'STALE', reason: '规则版本变化', invalidatedBy: ['RULE_VERSION'] };
    if (revisionChanged && result?.requiresCurrentRevision) return { ...result, status: 'STALE', reason: '任务修订变化', invalidatedBy: ['REVISION'] };
    const prior = result?.status ?? null;
    if (prior !== 'PASS') {
      // Not passing before, not unaffected-and-passing now: keep the real verdict instead of calling it reuse.
      return { ...result, status: prior ?? 'NOT_VERIFIABLE', reason: prior ? `未受影响，但原状态是 ${prior}，不构成可复用结论` : '结果没有记录原状态，无法判断它当初是否通过', preserved: true };
    }
    return { ...result, status: 'REUSABLE', reason: '未受影响且身份仍匹配', invalidatedBy: [] };
  });
  return { results: classified, changedContent: [...changedContent], removed: [...removed], ruleVersionChanged, revisionChanged, oldManifestReadable: Boolean(before) };
}
