// H01 3.3 - input identity that keeps "absent" and "explicit empty" apart.
//
// The fold this module exists to prevent: `value ?? fallback` reads a missing field and an explicit null
// the same way, so a caller who deliberately said "none" ends up with a default, and the digest recorded
// downstream no longer describes what was actually sent. Raw bytes and the normalised structure get
// separate identities, so a normalisation step can be explained without erasing what it started from.
import crypto from 'node:crypto';
import { PackFailure } from '../errors.mjs';
import { digestOf } from '../design-contracts.mjs';

export const PRESENCE = Object.freeze({
  ABSENT: 'ABSENT',
  NULL: 'NULL',
  EMPTY_STRING: 'EMPTY_STRING',
  ZERO: 'ZERO',
  FALSE: 'FALSE',
  EMPTY_ARRAY: 'EMPTY_ARRAY',
  VALUE: 'PRESENT',
});

const hasOwn = (container, key) => Object.prototype.hasOwnProperty.call(container, key);

// One value, one presence claim. `0`, `false`, `''` and `[]` are three different answers, not three
// spellings of "nothing given".
export function presenceOf(container, key) {
  if (!container || typeof container !== 'object' || !hasOwn(container, key)) return PRESENCE.ABSENT;
  const value = container[key];
  if (value === null) return PRESENCE.NULL;
  if (value === '') return PRESENCE.EMPTY_STRING;
  if (value === 0 || value === -0) return PRESENCE.ZERO;
  if (value === false) return PRESENCE.FALSE;
  if (Array.isArray(value) && value.length === 0) return PRESENCE.EMPTY_ARRAY;
  return PRESENCE.VALUE;
}

export const isExplicitEmpty = presence => presence !== PRESENCE.ABSENT && presence !== PRESENCE.VALUE;

// Walk a structure and record the presence of every leaf, so a task can be re-read later and the
// distinction survives. Objects and arrays are descended into; a leaf is anything else.
export function valueFactsOf(structure, { prefix = '', maxPaths = 2000 } = {}) {
  const facts = [];
  const walk = (node, at) => {
    if (facts.length >= maxPaths) throw new PackFailure('SCHEMA_INVALID', `值事实超过 ${maxPaths} 条，请缩小声明范围而不是加大上限`, { at });
    if (Array.isArray(node)) {
      if (node.length === 0) { facts.push({ path: at, presence: PRESENCE.EMPTY_ARRAY }); return; }
      node.forEach((item, index) => walk(item, `${at}[${index}]`));
      return;
    }
    if (node && typeof node === 'object') {
      const keys = Object.keys(node);
      if (keys.length === 0) { facts.push({ path: at, presence: PRESENCE.VALUE, valueSha256: digestOf(node) }); return; }
      for (const key of keys.sort()) {
        const child = `${at}.${key}`;
        const presence = presenceOf(node, key);
        if (presence !== PRESENCE.VALUE) { facts.push({ path: child, presence }); continue; }
        walk(node[key], child);
      }
      return;
    }
    const presence = node === undefined ? PRESENCE.ABSENT : node === null ? PRESENCE.NULL : node === '' ? PRESENCE.EMPTY_STRING
      : node === 0 ? PRESENCE.ZERO : node === false ? PRESENCE.FALSE : PRESENCE.VALUE;
    facts.push({ path: at, presence, ...(presence === PRESENCE.VALUE ? { valueSha256: digestOf(node) } : {}) });
  };
  walk(structure, prefix || '$');
  return facts;
}

const sha256Hex = buffer => crypto.createHash('sha256').update(buffer).digest('hex');

// Raw bytes are the identity the caller sent; the normalised digest is a claim about a derived structure
// and can never replace it. `normalized` is optional on purpose: a caller that normalises nothing must not
// be forced to invent a second digest that is just a copy of the first.
export function inputIdentityOf({ inputId, sourceRef, raw, normalized = null, derivation = null, rawBytesDeclared = null }) {
  if (!inputId || !sourceRef) throw new PackFailure('SCHEMA_INVALID', '输入绑定必须同时给出 inputId 与 sourceRef', { inputId: inputId ?? null });
  const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(typeof raw === 'string' ? raw : JSON.stringify(raw ?? null), 'utf8');
  const rawSha256 = sha256Hex(buffer);
  if (rawBytesDeclared !== null && rawBytesDeclared !== undefined && rawBytesDeclared !== buffer.length) {
    throw new PackFailure('IDENTITY_MISMATCH', `输入 ${inputId} 声明的字节数 ${rawBytesDeclared} 与实得 ${buffer.length} 不符`, { inputId, expected: rawBytesDeclared, observed: buffer.length });
  }
  return {
    inputId,
    sourceRef,
    rawSha256,
    rawBytes: buffer.length,
    normalizedSha256: normalized === null || normalized === undefined ? null : digestOf(normalized),
    derivation: derivation === null || derivation === undefined ? null : String(derivation),
    valueFacts: valueFactsOf(normalized === null || normalized === undefined ? tryJson(buffer) : normalized),
  };
}

const tryJson = buffer => { try { return JSON.parse(buffer.toString('utf8')); } catch { return buffer.toString('utf8'); } };

// Compare a fresh read against a recorded identity. A changed digest is a new content version: the old
// snapshot stays readable, but it cannot keep supporting the new claim.
//
// Missing observations are refusals, not skipped comparisons. A checker that silently passed a field it
// could not see would let "我不知道" be read as "已核可读" - which is worse than an empty listing, because
// it leaves a signed-looking report behind.
export function assertInputIdentity(claimed, observed, { label = '输入' } = {}) {
  const problems = [];
  for (const field of ['rawSha256', 'rawBytes']) {
    if (claimed?.[field] === undefined || claimed?.[field] === null) problems.push({ code: 'IDENTITY_MISMATCH', field, reason: '登记侧没有这一项，无法核验', expected: null, observed: observed?.[field] ?? null });
    else if (observed?.[field] === undefined || observed?.[field] === null) problems.push({ code: 'SOURCE_UNVERIFIED', field, reason: '本次没有取得这一项，不能当作已核', expected: claimed[field], observed: null });
    else if (String(claimed[field]) !== String(observed[field])) problems.push({ code: 'IDENTITY_MISMATCH', field, reason: '与登记摘要不符', expected: claimed[field], observed: observed[field] });
  }
  // The normalised claim is a separate fact: a record that says the structure was normalised to one digest
  // while the re-read says another must not pass on the strength of the raw match alone.
  if (claimed?.normalizedSha256 !== undefined && claimed?.normalizedSha256 !== null) {
    if (observed?.normalizedSha256 === undefined || observed?.normalizedSha256 === null) problems.push({ code: 'SOURCE_UNVERIFIED', field: 'normalizedSha256', reason: '登记声明过规范化摘要，本次没有可比的规范化结果', expected: claimed.normalizedSha256, observed: null });
    else if (String(claimed.normalizedSha256) !== String(observed.normalizedSha256)) problems.push({ code: 'IDENTITY_MISMATCH', field: 'normalizedSha256', reason: '规范化结构摘要与登记不符', expected: claimed.normalizedSha256, observed: observed.normalizedSha256 });
  } else if (observed?.normalizedSha256 !== undefined && observed?.normalizedSha256 !== null) {
    problems.push({ code: 'SOURCE_UNVERIFIED', field: 'normalizedSha256', reason: '本次产出了规范化摘要，但登记侧没有这份声明，无法确认它是同一派生', expected: null, observed: observed.normalizedSha256 });
  }
  if (problems.length) throw new PackFailure(problems[0].code ?? 'IDENTITY_MISMATCH', `${label}身份核验未通过：${problems.map(p => `${p.field}（${p.reason}：期望 ${p.expected}／实得 ${p.observed}）`).join('；')}`, { label, problems });
  return true;
}

// Only an absent field may take a declared default. Anything the caller actually typed - including the
// empty forms - passes through untouched, and every substitution is recorded.
//
// The caller's structure is never written to: a shallow spread shares nested objects, so `structure.a.c = 9`
// used to appear inside the caller's own input. Defaults belong to the derived copy only.
const deepClone = value => (value === null || typeof value !== 'object' ? value : Array.isArray(value) ? value.map(deepClone) : Object.fromEntries(Object.entries(value).map(([key, child]) => [key, deepClone(child)])));

export function applyDeclaredDefaults(structure, defaults = {}) {
  const applied = [];
  const refusals = [];
  const out = deepClone(structure ?? {});
  for (const [path, spec] of Object.entries(defaults)) {
    const segments = path.split('.');
    const last = segments.pop();
    let holder = out;
    let reached = true;
    for (const segment of segments) {
      if (!holder || typeof holder !== 'object' || !hasOwn(holder, segment)) { reached = false; break; }
      holder = holder[segment];
    }
    if (!reached || !holder || typeof holder !== 'object') { refusals.push({ path, code: 'DEFAULT_TARGET_UNREACHABLE' }); continue; }
    const presence = presenceOf(holder, last);
    if (presence === PRESENCE.ABSENT) {
      holder[last] = deepClone(spec.value);
      applied.push({ path, value: holder[last], source: 'DECLARED_DEFAULT', reason: spec.source ?? 'declared default' });
    } else {
      // The caller said something. Recording it as a default would make an explicit "none" look like silence.
      applied.push({ path, value: holder[last], source: 'CALLER_EXPLICIT', presence });
    }
  }
  if (refusals.length) throw new PackFailure('SCHEMA_INVALID', `默认值声明指向不存在的字段：${refusals.map(r => r.path).join('，')}`, { refusals });
  return { structure: out, applied, defaultsApplied: applied.filter(entry => entry.source === 'DECLARED_DEFAULT') };
}

// A required, non-nullable field given an explicit empty form is a field-level failure, not a missing
// field. Folding the two together is exactly how an invalid payload gets "corrected" into a valid one.
export function assertFieldAccepts({ structure, path, nullable = false, allowEmpty = false, label = '字段' }) {
  const segments = path.split('.');
  const last = segments.pop();
  let holder = structure;
  for (const segment of segments) {
    if (!holder || typeof holder !== 'object' || !hasOwn(holder, segment)) throw new PackFailure('FIELD_MISSING', `${label} ${path} 缺失，无法建立任务身份`, { path });
    holder = holder[segment];
  }
  const presence = presenceOf(holder, last);
  if (presence === PRESENCE.ABSENT) throw new PackFailure('FIELD_MISSING', `${label} ${path} 缺失，无法建立任务身份`, { path, presence });
  if (presence === PRESENCE.NULL && !nullable) throw new PackFailure('FIELD_REJECTS_EXPLICIT_VALUE', `${label} ${path} 显式为 null，而该字段不允许 null（缺失与显式空值是两件事，不能互相顶替）`, { path, presence });
  if ((presence === PRESENCE.EMPTY_STRING || presence === PRESENCE.EMPTY_ARRAY) && !allowEmpty) {
    throw new PackFailure('FIELD_REJECTS_EXPLICIT_VALUE', `${label} ${path} 显式为${presence === PRESENCE.EMPTY_STRING ? '空字符串' : '空数组'}，该字段要求非空`, { path, presence });
  }
  return presence;
}

export { digestOf as canonicalDigest };
