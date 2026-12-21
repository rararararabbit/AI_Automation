import treeCore from '../src/js/core/tree-record-tree.js';
const fail = message => { throw new Error('Tree record: ' + message); };
const ensure = (value, message) => { if (!value) fail(message); };
const identifier = value => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]*$/.test(value) && !['constructor','prototype','__proto__'].includes(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const only = (value, keys, name) => { ensure(object(value), name + ' must be an object'); for (const key of Object.keys(value)) ensure(keys.includes(key), 'unknown ' + name + '.' + key); };
export const treeRecordActions = ['create-sibling','create-child','edit','copy','delete','toggle-status','view-log'];
export function validateTreeRecord(config, page, dataset) {
  only(config, ['sourceQuote','entityLabel','fields','rootValue','rootLabel','enabledValue','disabledValue','actor','labels','logPageSize','logs','editableFields','fieldRules'], 'config');
  ensure(page.template === 'DetailPageTinperTemplateEdit', 'requires the native editor');
  ensure(!page.config.tabs.length, 'record maintenance cannot claim a detail table');
  ensure(typeof config.sourceQuote === 'string' && config.sourceQuote.trim(), 'sourceQuote required');
  ensure(typeof config.entityLabel === 'string' && config.entityLabel.trim(), 'entityLabel required');
  const roles = ['id','name','code','parent','order','status','remark','createdBy','createdAt','modifiedBy','modifiedAt'];
  only(config.fields, roles, 'fields');
  const fields = page.config.groups.flatMap(group => group.fields), declared = new Map(fields.map(field => [field.key,field]));
  for (const role of ['name','code','parent','order','status']) ensure(identifier(config.fields[role]), 'missing ' + role + ' field');
  ensure(Object.entries(config.fields).every(([role,key]) => identifier(key) && (declared.has(key) || role === 'id' && key === page.config.identity)), 'field mappings must name displayed fields');
  ensure(new Set(Object.values(config.fields)).size === Object.values(config.fields).length, 'field roles must be distinct');
  for (const role of ['createdBy','createdAt','modifiedBy','modifiedAt']) if (config.fields[role]) ensure(declared.get(config.fields[role]).readonly === true, 'audit fields must be readonly');
  ensure(declared.get(config.fields.order).type === 'number', 'order must be numeric');
  for (const key of ['rootValue','rootLabel','enabledValue','disabledValue']) ensure(typeof config[key] === 'string' && config[key].trim(), key + ' required');
  ensure(config.enabledValue !== config.disabledValue, 'enabled and disabled values must differ');
  const states = declared.get(config.fields.status).options || [];
  ensure([config.enabledValue,config.disabledValue].every(value => states.some(option => (typeof option === 'string' ? option : option.value) === value)), 'status values must be declared field options');
  const parent = declared.get(config.fields.parent);
  ensure(parent.control === 'reference' && parent.reference?.kind === 'tree' && parent.reference?.multiple !== true, 'parent must use a single tree reference');
  only(config.actor, ['id','name'], 'actor');
  ensure(['id','name'].every(key => typeof config.actor[key] === 'string' && config.actor[key].trim()), 'local actor identity required');
  if (config.labels) { only(config.labels, ['createSibling','createChild','edit','copy','delete','enable','disable','logs'], 'labels'); ensure(Object.values(config.labels).every(value => typeof value === 'string' && value.trim()), 'labels must be nonempty'); }
  if (config.editableFields) ensure(Array.isArray(config.editableFields) && new Set(config.editableFields).size === config.editableFields.length && config.editableFields.every(key => declared.has(key) && !declared.get(key).readonly), 'editableFields must be writable declared fields');
  if (config.logPageSize != null) ensure(Number.isInteger(config.logPageSize) && config.logPageSize >= 1 && config.logPageSize <= 100, 'logPageSize must be 1..100');
  if (config.logs) { ensure(Array.isArray(config.logs), 'logs must be an array'); const ids = new Set(); for (const log of config.logs) { only(log, ['id','recordId','time','actorId','actorName','content'], 'log'); ensure(Object.values(log).every(value => typeof value === 'string' && value.trim()) && ['id','recordId','time','actorId','actorName','content'].every(key => log[key]) && !ids.has(log.id), 'invalid/duplicate log'); ids.add(log.id); ensure(dataset.records.some(row => row.id === log.recordId), 'log record missing'); } }
  if (config.fieldRules) { ensure(object(config.fieldRules), 'fieldRules must be object'); for (const [key,rule] of Object.entries(config.fieldRules)) { ensure(key === 'id' || key === config.fields.id || declared.has(key), 'field rule not declared'); only(rule, ['maxLength','integer','required'], 'field rule'); if (rule.maxLength != null) ensure(Number.isInteger(rule.maxLength) && rule.maxLength > 0 && rule.maxLength <= 100000, 'invalid maximum length'); for (const flag of ['integer','required']) if (rule[flag] != null) ensure(typeof rule[flag] === 'boolean', 'invalid ' + flag); } }
  ensure(!fields.some(field => field.key === 'prototypeOperationLog'), 'reserved operation log metadata field');
  ensure(page.requiredActions.every(action => [...treeRecordActions,'create','save','cancel'].includes(action)), 'unsupported record maintenance action');
  ensure(!page.requiredActions.some(action => ['create','create-sibling','create-child','edit','copy'].includes(action)) || page.requiredActions.includes('save'), 'mutating editor actions require save');
  treeRecordNodes(dataset.records, {nameField:config.fields.name,parentField:config.fields.parent,codeField:config.fields.code,orderField:config.fields.order,statusField:config.fields.status,disabledValue:config.disabledValue,rootValue:config.rootValue});
  return config;
}
export function treeRecordNodes(records, mapping) {
  try { return treeCore.treeRecordNodes(records, mapping); }
  catch (error) { fail(error.message); }
}
export function validateTreeRecordBinding(binding, targetPage, dataset) {
  const mapping = binding.records;
  only(mapping, ['nameField','parentField','codeField','orderField','statusField','disabledValue','rootValue'], 'tree records');
  ensure(targetPage?.config.treeRecord, 'record tree target requires treeRecord editor');
  const config = targetPage.config.treeRecord;
  for (const [key,role] of [['nameField','name'],['parentField','parent'],['codeField','code'],['orderField','order'],['statusField','status']]) ensure(mapping[key] === config.fields[role], 'tree/editor mapping mismatch: ' + key);
  ensure(mapping.rootValue === config.rootValue && mapping.disabledValue === config.disabledValue, 'tree/editor root/status mismatch');
  return treeRecordNodes(dataset.records, mapping);
}

export function treeRecordReferenceOptions(records, config) {
  const byId = new Map(records.map(row => [row.id,row]));
  const nodes = treeRecordNodes(records, {nameField:config.fields.name,parentField:config.fields.parent,orderField:config.fields.order,rootValue:config.rootValue});
  const options = nodes => nodes.map(node => ({value:node.recordId,label:String(byId.get(node.recordId)[config.fields.name]),children:options(node.children)}));
  return [{value:config.rootValue,label:config.rootLabel,children:options(nodes)}];
}
