// A dependency-free subset of JSON Schema draft 2020-12: enough to enforce the pilot contracts
// anywhere this repository runs, because the shipped skill carries no node_modules.
// Unsupported keywords are reported rather than ignored — a silently skipped constraint would make
// a green validation mean nothing.
const SUPPORTED = new Set(['$schema', '$id', '$ref', '$defs', 'title', 'description', 'type', 'const', 'enum', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'uniqueItems', 'required', 'properties', 'patternProperties', 'additionalProperties', 'items', 'minItems', 'maxItems', 'minProperties', 'maxProperties', 'allOf', 'anyOf', 'oneOf', 'if', 'then', 'else', 'default', 'format']);
const FORMATS = { 'date-time': value => !Number.isNaN(Date.parse(value)) };
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const typeName = value => Array.isArray(value) ? 'array' : value === null ? 'null' : Number.isInteger(value) ? 'integer' : typeof value;
const equal = (a, b) => a === b || (isObject(a) && isObject(b) ? JSON.stringify(a) === JSON.stringify(b) : false);

function deref(root, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) throw new Error('only local $ref is supported: ' + ref);
  let node = root;
  for (const raw of ref.slice(2).split('/')) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    node = node?.[key];
    if (node === undefined) throw new Error('unresolvable $ref ' + ref);
  }
  return node;
}

function walk(node, root, value, path, errors) {
  if (node === true || node === undefined) return;
  if (node === false) { errors.push({ path, message: 'schema is false here' }); return; }
  for (const keyword of Object.keys(node)) {
    if (!SUPPORTED.has(keyword) && keyword !== '$comment') throw new Error(`unsupported keyword ${keyword} at ${path}`);
  }
  const check = (sub, at = path, target = value) => walk(sub, root, target, at, errors);

  if (node.$ref) check(deref(root, node.$ref));
  if (node.type) {
    const allowed = Array.isArray(node.type) ? node.type : [node.type];
    const actual = typeName(value);
    const ok = allowed.some(t => t === actual || (t === 'number' && (actual === 'integer' || actual === 'number')));
    if (!ok) errors.push({ path, message: `expected type ${allowed.join('|')}, got ${actual}` });
  }
  if ('const' in node && !equal(node.const, value)) errors.push({ path, message: `must equal ${JSON.stringify(node.const)}` });
  if (node.enum && !node.enum.some(option => equal(option, value))) errors.push({ path, message: `must be one of ${node.enum.map(option => JSON.stringify(option)).join(', ')}` });
  if (typeof value === 'string') {
    if (node.pattern && !new RegExp(node.pattern).test(value)) errors.push({ path, message: `must match /${node.pattern}/` });
    if (node.minLength !== undefined && value.length < node.minLength) errors.push({ path, message: `minLength ${node.minLength}` });
    if (node.maxLength !== undefined && value.length > node.maxLength) errors.push({ path, message: `maxLength ${node.maxLength}` });
    if (node.format && FORMATS[node.format] && !FORMATS[node.format](value)) errors.push({ path, message: `invalid ${node.format}` });
  }
  if (typeof value === 'number') {
    if (node.minimum !== undefined && value < node.minimum) errors.push({ path, message: `minimum ${node.minimum}` });
    if (node.maximum !== undefined && value > node.maximum) errors.push({ path, message: `maximum ${node.maximum}` });
    if (node.exclusiveMinimum !== undefined && value <= node.exclusiveMinimum) errors.push({ path, message: `exclusiveMinimum ${node.exclusiveMinimum}` });
    if (node.exclusiveMaximum !== undefined && value >= node.exclusiveMaximum) errors.push({ path, message: `exclusiveMaximum ${node.exclusiveMaximum}` });
  }
  if (Array.isArray(value)) {
    if (node.minItems !== undefined && value.length < node.minItems) errors.push({ path, message: `minItems ${node.minItems}` });
    if (node.maxItems !== undefined && value.length > node.maxItems) errors.push({ path, message: `maxItems ${node.maxItems}` });
    if (node.uniqueItems) {
      const seen = value.map(item => JSON.stringify(item));
      if (new Set(seen).size !== seen.length) errors.push({ path, message: 'items must be unique' });
    }
    if (node.items) value.forEach((item, index) => check(node.items, `${path}[${index}]`, item));
  }
  if (isObject(value)) {
    if (node.minProperties !== undefined && Object.keys(value).length < node.minProperties) errors.push({ path, message: `minProperties ${node.minProperties}` });
    if (node.maxProperties !== undefined && Object.keys(value).length > node.maxProperties) errors.push({ path, message: `maxProperties ${node.maxProperties}` });
    for (const key of node.required || []) {
      if (!(key in value)) errors.push({ path, message: `missing required '${key}'` });
    }
    const matched = new Set();
    for (const [key, sub] of Object.entries(node.properties || {})) {
      if (key in value) { matched.add(key); check(sub, `${path}.${key}`, value[key]); }
    }
    for (const [pattern, sub] of Object.entries(node.patternProperties || {})) {
      for (const key of Object.keys(value)) if (new RegExp(pattern).test(key)) { matched.add(key); check(sub, `${path}.${key}`, value[key]); }
    }
    if (node.additionalProperties === false) {
      for (const key of Object.keys(value)) if (!matched.has(key)) errors.push({ path: `${path}.${key}`, message: 'unsupported property' });
    } else if (isObject(node.additionalProperties)) {
      for (const key of Object.keys(value)) if (!matched.has(key)) check(node.additionalProperties, `${path}.${key}`, value[key]);
    }
  }
  for (const sub of node.allOf || []) check(sub);
  if (node.anyOf) {
    if (!node.anyOf.some(branch => collect(root, branch, value, path).length === 0)) errors.push({ path, message: 'anyOf: no branch matched' });
  }
  if (node.oneOf) {
    const passed = node.oneOf.filter(branch => collect(root, branch, value, path).length === 0).length;
    if (passed !== 1) errors.push({ path, message: `oneOf: ${passed} branches matched, expected exactly 1` });
  }
  if (node.if) {
    const passes = collect(root, node.if, value, path).length === 0;
    if (passes && node.then) check(node.then);
    if (!passes && node.else) check(node.else);
  }
}

function collect(root, node, value, path) {
  const errors = [];
  walk(node, root, value, path, errors);
  return errors;
}

export function validate(schema, value) {
  const errors = [];
  walk(schema, schema, value, '$', errors);
  return { valid: errors.length === 0, errors };
}

export function assertValid(schema, value, label = 'value') {
  const { valid, errors } = validate(schema, value);
  if (!valid) throw new Error(`${label} does not satisfy ${schema.$id || 'the schema'}: ${errors.slice(0, 8).map(error => `${error.path}: ${error.message}`).join('; ')}${errors.length > 8 ? ` (+${errors.length - 8} more)` : ''}`);
  return value;
}
