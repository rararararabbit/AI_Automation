// 浏览态沿用同一静态模板；业务字段与明细在构建时物化，不携带示例单据或可编辑控件。
const own = (record, key) => Object.hasOwn(record, key) ? record[key] : undefined;
export function renderBrowsePage(html, page, records, escape) {
  const initial = page.initialValues || records[0] || {};
  const map = page.fieldMap || {};
  const flow = page.mode === 'mobile-detail-flow-browse';
  const progressRoles = ['shippedRate','outboundRate','invoicedRate','receivedRate'];
  const groupTitle = (title, id, expanded, count = '') => `<h2 class="browse-details-title flow-group-title"><button type="button" data-action="flow-toggle" aria-controls="${id}" aria-expanded="${expanded}"><span>${escape(title)}${count}</span><svg class="browse-icon" viewBox="0 0 1024 1024" aria-hidden="true"><use href="#icon-arcchevron-${expanded ? 'up' : 'down'}"></use></svg></button></h2>`;
  const text = (field, value) => {
    if (value == null || value === '') return '--';
    if (typeof value === 'boolean') return value ? '是' : '否';
    const label = item => field?.options?.find(option => String(option.value) === String(item))?.text ?? item;
    return Array.isArray(value) ? value.map(label).join('、') : String(label(value));
  };
  const bound = (key, field, value, unit) => {
    const suffix = unit && value != null && value !== '' ? ' '+unit : '';
    return `<span data-browse-field="${escape(key)}"${unit ? ` data-browse-unit="${escape(unit)}"` : ''}>${escape(text(field, value)+suffix)}</span>`;
  };
  const row = (field, record) => `<div class="mt-list-item browse-field"${field.more ? ' data-browse-more hidden' : ''}><dt>${escape(field.label)}</dt><dd>${bound(field.key, field, own(record, field.key), field.unit)}</dd></div>`;
  const field = key => page.fields.find(item => item.key === key);
  const identity = bound(page.recordKey, field(page.recordKey), own(initial, page.recordKey));
  const title = map.customer ? bound(map.customer, field(map.customer), own(initial, map.customer)) : escape(page.title);
  const statusTone = ({已审核:'success',开立:'start',审批中:'warning',已驳回:'danger',已取消:'invalid'})[text(field(map.billStatus), own(initial, map.billStatus))];
  const status = map.billStatus ? `<span data-browse-status class="mt-tag mt-tag-fill-solid${statusTone ? ' mt-tag-color-'+statusTone : ''}">${bound(map.billStatus, field(map.billStatus), own(initial, map.billStatus))}</span>` : '';
  const date = map.billDate ? `<div class="browse-date">${escape(field(map.billDate)?.label || '单据日期')} ${bound(map.billDate, field(map.billDate), own(initial, map.billDate))}</div>` : '';
  const progress = flow && progressRoles.some(role => map[role]) ? `<div class="mt-card flow-progress" aria-label="履约进度">${progressRoles.filter(role => map[role]).map(role => `<div class="flow-progress-item"><span>${escape(field(map[role])?.label || role)}</span><div><strong>${bound(map[role], field(map[role]), own(initial, map[role]))}</strong><small>%</small></div></div>`).join('')}</div>` : '';
  const summary = `<section class="mt-card browse-summary" aria-label="单据摘要"><div class="browse-summary-content"><h1 class="browse-customer">${title}</h1><div class="browse-document-number"><span data-browse-number>${identity}</span></div>${date}</div>${status}${progress}</section>`;
  const basic = page.fields.filter(item => (!flow && item.group) || ![page.recordKey, map.customer, map.billStatus, map.billDate, ...(flow ? progressRoles.map(role => map[role]) : [])].includes(item.key));
  const basicRows = (fields,id) => {
    const declared = fields.some(field => Object.hasOwn(field,'more'));
    const limit = page.visibleFieldsLimit ?? 4;
    const projected = fields.map((field,index) => ({...field,more:limit !== 'all' && (declared ? field.more === true : index >= limit)}));
    const more = projected.some(field=>field.more);
    return `<dl id="${id}" class="mt-list browse-fields">${projected.map(item=>row(item,initial)).join('')}</dl>${more ? `<button type="button" class="browse-more" data-action="browse-more" aria-expanded="false" aria-controls="${id}"><span>查看更多</span><svg class="browse-icon" viewBox="0 0 1024 1024" aria-hidden="true"><use href="#icon-arcchevron-down"></use></svg></button>` : ''}`;
  };
  let info = `<section class="mt-card browse-info" aria-label="基本信息">${basicRows(basic,'browse-fields')}</section>`;
  if (flow || basic.some(item => item.group)) {
    const groups = new Map();
    for (const item of basic) { const label = item.group || '基本信息'; if (!groups.has(label)) groups.set(label, []); groups.get(label).push(item); }
    info = [...groups].map(([label, fields], index) => {
      const id = `flow-fields-${index}`;
      const explicit = fields.some(field => field.group === label);
      const heading = flow ? (label !== '基本信息' ? groupTitle(label, id, true) : '') : explicit ? `<h2 class="browse-details-title">${escape(label)}</h2>` : '';
      return `<section class="mt-card browse-info" aria-label="${escape(label)}">${heading}<div id="${id}">${basicRows(fields,id+'-rows')}</div></section>`;
    }).join('');
  }
  const collections = (page.collections || []).map(collection => {
    const titleField = collection.fields[0];
    const numeric = collection.fields.filter(item => item.type === 'number' && item.sum);
    const line = record => {
      const label = text(titleField, own(record, titleField.key));
      const detail = collection.fields.map(item => `<div class="mt-list-item browse-field"><dt>${escape(item.label)}</dt><dd data-browse-line-field="${escape(item.key)}">${escape(text(item, own(record, item.key)))}</dd></div>`).join('');
      return `<article data-browse-line-record><button type="button" class="mt-list-item browse-line" data-action="browse-line" aria-label="查看${escape(label)}明细"><span class="browse-line-content"><strong class="browse-product-name" data-browse-line-field="${escape(titleField.key)}">${escape(label)}</strong>${collection.fields.slice(1).map(item => `<span class="browse-line-field">${escape(item.label)}: <span data-browse-line-field="${escape(item.key)}">${escape(text(item, own(record, item.key)))}</span></span>`).join('')}</span></button><template data-browse-line-detail><header class="browse-popup-head${flow ? ' flow-popup-head' : ''}">${flow ? '' : `<strong data-browse-line-field="${escape(titleField.key)}">${escape(label)}</strong>`}<button type="button" class="browse-icon-button browse-popup-close" data-browse-close aria-label="关闭明细"><svg class="browse-icon" viewBox="0 0 1024 1024" aria-hidden="true"><use href="#icon-arcclose"></use></svg></button></header><dl class="mt-list browse-fields">${detail}</dl></template></article>`;
    };
    const rows = own(initial, collection.key) || [];
    const totals = numeric.length ? `<div class="mt-notice browse-totals">${numeric.map(item => `<span class="browse-total">${escape(item.label)}合计 : <strong data-browse-sum="${escape(item.key)}">${escape(rows.reduce((total, record) => typeof own(record, item.key) === 'number' ? total + own(record, item.key) : total, 0))}</strong></span>`).join('')}</div>` : '';
    const id = `flow-collection-${collection.key}`, count = ` (<span data-browse-count>${rows.length}</span>)`;
    const heading = flow ? groupTitle(collection.label, id, collection.collapsed !== true, count) : `<h2 class="browse-details-title">${escape(collection.label)}${count}</h2>`;
    const empty = flow ? `<div class="flow-empty" data-browse-empty${rows.length ? ' hidden' : ''}><div class="mt-empty"><div class="mt-empty-image-container"><img class="mt-empty-image" src="../../assets/img/empty-no-data.svg" alt=""></div><div class="mt-empty-description">${escape(collection.emptyText || '暂无明细')}</div></div></div>` : `<p data-browse-empty${rows.length ? ' hidden' : ''}>${escape(collection.emptyText || '暂无明细')}</p>`;
    return `<section class="mt-card browse-details" data-browse-collection="${escape(collection.key)}">${heading}${flow ? `<div id="${id}"${collection.collapsed ? ' hidden' : ''}>` : ''}${totals}<div class="mt-list browse-lines" data-browse-rows>${rows.map(line).join('')}</div>${empty}<template data-browse-row>${line({})}</template>${flow ? '</div>' : ''}</section>`;
  }).join('');
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escape(page.title)}</title>`).replace(/>(销售发票详情|标准详情浏览态示例|销售订单详情|流式布局详情浏览态示例)</, `>${escape(page.title)}<`);
  html = html.replace(/<main\b[\s\S]*?<\/main>/, `<main class="tma-body browse-scroll" aria-label="单据详情"><div class="browse-background" aria-hidden="true"></div>${summary}${info}${collections}</main>`);
  html = html.replace(/<footer\b[\s\S]*?<\/footer>/, page.requiredActions.includes('print') ? '<footer class="tma-bottom mt-toolbar mt-toolbar-wrapper browse-footer"><div class="mt-toolbar-item"><button type="button" class="mt-button mt-button-middle mt-button-default" data-action="browse-print"><span>打印</span></button></div></footer>' : '');
  html = html.replace(/<template id="browse-line-\d+">[\s\S]*?<\/template>/g, '');
  if (flow) html = html.replace(' flow-has-assistant', '').replace(/<template\b[^>]*data-flow-demo[^>]*>[\s\S]*?<\/template>/g, '');
  if (!page.requiredActions.includes('return')) html = html.replace('data-action="browse-back"', 'hidden');
  return html;
}
