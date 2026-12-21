import fs from 'node:fs';
import { escape as e, icon as svgIcon } from './components.mjs';
const glyphs = JSON.parse(fs.readFileSync(new URL('./icon-glyphs.json', import.meta.url), 'utf8'));
const icon = name => glyphs[name] ? `<span class="bip-glyph" aria-hidden="true">&#x${glyphs[name]};</span>` : svgIcon(name);

const action = (label, name, cls = '', attrs = '') => `<button type="button" class="bip-button ${cls}" data-action="${name}" ${attrs}>${label}</button>`;
const iconAction = (name, label, handler, cls = '', attrs = '') => action(icon(name), handler, `bip-icon ${cls}`, `aria-label="${label}" title="${label}" ${attrs}`);
function menu(id, trigger, items) {
  return `<div data-ui="dropdown" class="bip-dropdown">${trigger.replace('<button ', `<button aria-expanded="false" aria-controls="${id}" `)}<div popover="auto" id="${id}" data-menu class="bip-menu">${items}</div></div>`;
}
const split = (label, handler, id, items) => `<div class="bip-split">${action(label, handler)}${menu(id, iconAction('chevron-down', `${label}选项`, 'dropdown'), items)}</div>`;
// Reference 20-list-page.md:115 keeps every query label on one line and solves
// density with a single shared labelWidth, never by squeezing or wrapping labels.
const queryLabelWidth = labels => Math.min(160, Math.max(72, ...labels.map(label =>
  [...String(label)].reduce((width, char) => width + (/[\u2e80-\ua4cf\uf900-\ufaff\uff00-\uffef]/.test(char) ? 13 : 7), 0) + 1)));
const templateQueryMoreMenu=() => menu('list-query-more', action(icon('more'), 'dropdown', 'bip-icon bip-query-utility', 'aria-label="更多查询设置" title="更多查询设置"'), action('重置', 'source-reset') + action('保存方案', 'scheme-save') + action('另存为新方案', 'scheme-save-as'));

export const sourceQueryReference = field => `<div class="bip-query-reference" data-query-reference-control="${e(field.key)}"><input type="hidden" name="${e(field.key)}" data-query-reference="${e(field.key)}" data-change="source-instant" value="${field.reference.multiple?'[]':''}"><button type="button" class="bip-input bip-query-reference-trigger" data-action="query-reference-open" aria-label="选择${e(field.label)}" aria-haspopup="dialog"><span data-query-reference-label>${e(field.placeholder||'请选择')}</span>${icon('list')}</button><button type="button" class="bip-query-reference-clear" data-action="query-reference-clear" aria-label="清空${e(field.label)}" hidden>${icon('close')}</button></div>`;

const businessQueryField = (field,index) => {
  const label=e(field.label),key=e(field.key);
  let control;
  if(field.control==='reference')control=sourceQueryReference(field);
  else if(field.type==='dateRange')control=`<div class="bip-date-range" data-ui="date-range"><div class="bip-date-inputs"><input id="list-date-${index}-from" name="${key}:from" aria-label="${label}开始日期" placeholder="开始"><span>~</span><input name="${key}:to" aria-label="${label}结束日期" placeholder="结束"></div>${iconAction('calendar',`选择${label}范围`,'source-date')}</div>`;
  else if(field.options){
    const choice=option=>{const value=typeof option==='object'?option.value:option,text=typeof option==='object'?option.label:option;return `<label class="bip-choice"><input type="checkbox" name="${key}" aria-label="${e(text)}" value="${e(value)}" data-change="source-instant"><span>${e(text)}</span></label>`;};
    control=`<div class="bip-query-options">${field.options.slice(0,2).map(choice).join('')}${field.options.length>2?menu(`list-status-${index}-more`,iconAction('chevron-down',`更多${label}`,'dropdown','bip-status-more'),field.options.slice(2).map(choice).join('')):''}</div>`;
  }else control=`<input class="bip-input" data-input="source-instant" name="${key}" aria-label="${label}" placeholder="${e(field.placeholder||`请输入${field.label}`)}">`;
  return `<div class="bip-query-field" data-business-query-field="${key}"><span>${label}</span>${control}</div>`;
};

export function sourceListSearch(model) {
  if(model.businessProduction&&!model.queryFields.length&&!model.requiredActions?.includes('advanced-search'))return '';
  const native=(model.templateKey||model.key)==='StandardListTinperTemplate';
  const scheme = menu('list-schemes', action(`<span class="bip-scheme-wrap"><span class="bip-scheme-name">默认方案</span><span class="bip-scheme-caret">${icon('chevron-down')}</span></span>`, 'dropdown', 'bip-scheme'), model.schemes.map(s => action(e(s.name), 'source-scheme', '', `data-id="${s.id}"`)).join('') + '<hr>' + action('保存当前方案', 'scheme-save'));
  const textField = model.queryFields.find(f => (!f.type||f.type==='text') && !f.options) || model.queryFields.find(f => f.key === 'billNo') || { key: 'billNo', label: '编码' };
  const dateField = model.queryFields.find(f => f.type === 'dateRange') || { key: 'billDate', label: '单据日期' };
  const statusField = model.queryFields.find(f => f.options && f.control!=='reference') || { key: 'statusFilter', label: '单据状态', options: [] };
  const options = statusField.options || [];
  const textMarkup=(!model.businessProduction||model.queryFields.some(f=>(!f.type||f.type==='text')&&!f.options))?`<label class="bip-query-field"><span>${e(textField.label)}</span><input class="bip-input" ${model.sourceList?'data-input="source-instant"':''} name="${e(textField.key)}" aria-label="${e(textField.label)}" placeholder="${e(textField.placeholder || `请输入${textField.label}`)}"></label>`:'';
  const dateMarkup=(!model.businessProduction||model.queryFields.some(f=>f.type==='dateRange'))?`<div class="bip-query-field"><label for="list-date-from">${e(dateField.label)}</label><div class="bip-date-range" data-ui="date-range"><div class="bip-date-inputs"><input id="list-date-from" name="${e(dateField.key)}:from" aria-label="开始日期" placeholder="开始"><span>~</span><input name="${e(dateField.key)}:to" aria-label="结束日期" placeholder="结束"></div>${iconAction('calendar', '选择日期范围', 'source-date')}</div></div>`:'';
  const statusMarkup=(!model.businessProduction||model.queryFields.some(f=>f.options&&f.control!=='reference'))?`<div class="bip-query-field"><span>${e(statusField.label)}</span><div class="bip-query-options">${options.map(option=>{const value=typeof option==='object'?option.value:option,label=typeof option==='object'?option.label:option;return `<label class="bip-choice"><input type="checkbox" name="${e(statusField.key)}" aria-label="${e(label)}" value="${e(value)}" data-change="source-instant"><span>${e(label)}</span></label>`;}).join('')}${menu('list-status-more', iconAction('chevron-down', `更多${e(statusField.label)}`, 'dropdown', 'bip-status-more'), '')}</div></div>`:'';
  const references=model.queryFields.filter(field=>field.control==='reference');
  const queryMarkup=model.businessProduction?model.queryFields.map(businessQueryField).join(''):references.length?model.queryFields.map(field=>field.control==='reference'?`<div class="bip-query-field"><span>${e(field.label)}</span>${sourceQueryReference(field)}</div>`:field.type==='dateRange'?dateMarkup:field.options?statusMarkup:textMarkup).join(''):textMarkup+dateMarkup+statusMarkup;
  const labels=model.businessProduction?model.queryFields.map(field=>field.label):[textField.label,dateField.label,statusField.label,...references.map(field=>field.label)];
  const markup = `<section data-search-region class="bip-query"${model.businessProduction?' data-business-query':''}${references.length?' data-reference-query':''}${!model.businessProduction&&(native||model.sourceApi)?' data-query-sync':''} style="--bip-query-label:${queryLabelWidth(labels)}px"><div class="bip-query-scheme">${scheme}</div><form${model.businessProduction?' id="list-search"':''} data-ui="searchform" data-target="main-table" data-submit="search" class="bip-query-form"><div class="bip-query-fields">${queryMarkup}</div><div class="bip-query-selected"><span>已选条件:</span><div data-selected-filters></div></div></form><div class="bip-query-actions"><button type="submit" form="list-search" class="bip-button bip-icon bip-query-submit" aria-label="查询" title="查询" data-action="source-query">${icon('search')}</button>${iconAction('advanced-query', '高级查询', 'advanced-search', 'bip-query-utility', 'aria-expanded="false"')}${model.businessProduction?queryMoreMenu():(native||model.sourceApi)?templateQueryMoreMenu():menu('list-query-more', action(icon('more'),'dropdown','bip-icon bip-query-utility','aria-label="查询设置"'), action('重置', 'source-reset') + action('保存方案', 'scheme-save') + '<a href="catalog.html">模板目录</a>')}</div><section data-advanced-panel hidden data-ui="advanced-search" class="bip-advanced" aria-label="高级查询条件"></section></section>`;
  return model.businessProduction && native ? `<div class="bip-business-query-shell">${markup}</div>` : markup;
}
// Production gets the same menu, minus the template-catalog link that only
// makes sense in the demo gallery. Both items have live handlers.
// 保存方案 lives in the scheme switcher's own panel, so repeating it here would
// offer the same command twice; these two are the query-area-only actions.
const queryMoreMenu=() => menu('list-query-more', action(icon('more'),'dropdown','bip-icon bip-query-utility','aria-label="更多查询设置" title="更多查询设置"'), action('重置查询条件','source-reset')+action('清空全部条件','source-clear'));
// Declared lifecycle transitions stay clickable. The runtime checks the current
// selection and explains a rejected transition without mutating the records.
const lifecycleActions = model => (model.lifecycle?.transitions || []).map((move, index) =>
  action(e(move.label), 'record-transition', move.danger ? 'bip-danger' : '', `data-transition="${index}"`)).join('');

export function sourceListToolbar(model = {}) {
  const config = model.toolbar || {};
  const createLabel = config.createLabel || '新增';
  const createItems = Array.isArray(config.createItems) ? config.createItems : [];
  const groups = config.groups || [
    { label: '提交', items: ['提交', '撤回'] },
    { label: '审核', items: ['审核', '弃审', '驳回'] },
    { label: '下推', items: ['下推发货单', '下推销售发票'] },
    { label: '收款', items: ['直接收款', '余额支付'] }
  ];
  const plain = config.plain || ['打印', '导入', '导出'];
  const danger = model.businessProduction?(config.danger??''):config.danger || '删除';
  const actionGroups = config.actionGroups || [...(config.groups?[groups]:[groups.slice(0,2),groups.slice(2)]),plain.map(label=>label==='打印'?{label,items:['打印预览','直接打印']}:{label})];
  let splitIndex=0;
  const groupHtml=actionGroups.map(items=>`<div class="bip-button-group">${items.map(item=>{
    if(item.items){const index=splitIndex++,isPrint=item.label==='打印';return split(e(item.label),isPrint?'print':index===1?'source-review':'source-batch',`list-action-${index}`,item.items.map(label=>action(e(label),isPrint?'print':'source-batch','',`data-label="${e(item.label)}"`)).join(''));}
    return action(e(item.label),item.label==='导入'?'import':item.label==='导出'?'export':item.label==='打印'?'print':'source-batch','',`data-label="${e(item.label)}"`);
  }).join('')}</div>`).join('');
  const supportsCreate = !model.businessProduction || model.requiredActions.includes('create');
  // The laboratory baseline uses a true split control when users can choose a
  // creation source. A lone create action is intentionally just one primary
  // button: adding a chevron without a menu makes it look like a broken dropdown.
  const create = !supportsCreate ? '' : (!model.businessProduction || createItems.length > 1
    ? sourceCreateSplit('list-create', createLabel, 'record-create', '', !model.businessProduction ? createSources : createItems)
    : action(e(createLabel), 'record-create', 'bip-primary'));
  return `<div class="bip-toolbar" data-ui="source-toolbar"><div class="bip-dimension"><label><input type="radio" name="dimension" value="header" checked data-change="source-dimension"><span>表头</span></label><label><input type="radio" name="dimension" value="detail" data-change="source-dimension"><span>表头+明细</span></label></div><div class="bip-toolbar-actions"><div class="bip-toolbar-business">${create}${groupHtml}${(config.actions||[]).map(name=>action(e(config.actionLabels?.[name]||name),config.actionHandlers?.[name]||name,'')).join('')}${danger?action(e(danger),'record-delete'):''}${lifecycleActions(model)}</div><div class="bip-toolbar-utility"><div class="bip-button-group">${iconAction('grid','卡片视图','source-view','','data-view="cards" aria-pressed="false"')}${iconAction('list','列表视图','source-view','bip-view-active','data-view="table" aria-pressed="true"')}</div>${iconAction('refresh','刷新列表','refresh','bip-borderless')}</div></div></div>`;
}
export function sourceListTable() {
  return '<div id="main-table" data-ui="datatable" data-source="records" data-view="table" class="bip-datatable"><div data-table-scroll class="bip-table-scroll"></div><div data-cards class="bip-card-grid"></div><div data-table-summary class="bip-table-summary"></div><footer data-pagination data-ui="pagination" class="bip-pagination"></footer></div>';
}

// The detail, layout-switch and API headers all ship the same 新增 split button and the same query-area
// actions; the published demo pages fix the byte shape these helpers have to reproduce.
const createSources = ['智能录入', '手工新增', '参照商机新增', '参照销售合同新增', '参照销售报价新增', '参照销售退货生单', '参照信用未还新增', '参照协同采购订单生单'];
export function sourceCreateSplit(id, label = '新增', handler = 'record-create', attrs = '', sources = createSources) {
  const items = sources.map(source => {
    const item = typeof source === 'string' ? { key: source, label: source } : source;
    return action(`${item.label === '智能录入' ? '<span class="bip-glyph bip-create-ai" aria-hidden="true">&#xe6e9;</span><span class="bip-create-ai-text">智能录入</span>' : e(item.label)}`, handler, '', `data-create-source="${e(item.key)}" data-label="${e(item.label)}"`);
  }).join('');
  return `<div class="bip-split bip-create-split">${action(e(label), handler, 'bip-primary', attrs)}${menu(id, iconAction('chevron-down', `${e(label)}选项`, 'dropdown', 'bip-primary'), items)}</div>`;
}
export function sourceQueryActions() {
  return `<button type="button" class="bip-button bip-icon bip-query-submit" aria-label="查询" title="查询" data-action="source-query">${icon('search')}</button>${action(icon('advanced-query'), 'advanced-search', 'bip-icon bip-query-utility', 'aria-label="高级查询" title="高级查询"')}${templateQueryMoreMenu()}`;
}

export const sourceAdvancedPanel = () => '<section data-advanced-panel hidden data-ui="advanced-search" class="bip-advanced" aria-label="高级查询条件"></section>';

export const sourcePageHeader = (identity, actions='', {headerClass='', identityClass='', actionsClass=''}={}) => `<header class="bip-detail-header${headerClass?` ${headerClass}`:''}"><div class="bip-detail-identity${identityClass?` ${identityClass}`:''}">${identity}</div><div class="bip-detail-actions${actionsClass?` ${actionsClass}`:''}">${actions}</div></header>`;
export const sourceAnalyticsPageHeader = (title, actions='') => sourcePageHeader(`<span class="bip-analytics-page-icon" aria-hidden="true">${icon('document')}</span><strong class="bip-analytics-page-title">${e(title)}</strong>`, actions, {headerClass:'bip-analytics-page-header', identityClass:'bip-analytics-page-head-l', actionsClass:'bip-toolbar-utility bip-analytics-page-head-r'});
export const sourceQueryArea = ({scheme='', fields, actions='', formAttributes='', selected='', footer='', formMarkup=''}) => `<section data-search-region class="bip-query"><div class="bip-query-scheme">${scheme}</div>${formMarkup||`<form data-ui="searchform" ${formAttributes} class="bip-query-form"><div class="bip-query-fields">${fields}</div><div class="bip-query-selected"><span>已选条件:</span><div data-selected-filters>${selected}</div></div></form>`}<div class="bip-query-actions">${actions}</div>${footer}</section>`;
export { icon as sourceIcon, action as sourceAction, split as sourceSplit };

export {menu as sourceMenu};
