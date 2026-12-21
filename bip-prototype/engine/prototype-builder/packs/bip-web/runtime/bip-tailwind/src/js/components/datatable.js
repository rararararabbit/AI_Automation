(function (UI) {
  const e = UI.escape;
  const headerIcon = name => name === 'sort' ? '<span class="bip-sort-arrows"><i class="bip-glyph">&#xe638;</i><i class="bip-glyph">&#xe639;</i></span>' : `<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[name]};</span>`;
  // Text queries may name a reference by its displayed label while records keep IDs.
  // Resolve only declared options; candidate metadata is not searchable business text.
  const queryDisplay = (row, key) => {
    const raw = row[key];
    if (!UI.model?.businessProduction) return String(raw ?? '');
    const field = (UI.model.tables?.['main-table']?.columns || []).find(item => item.key === key)
      || (UI.model.groups || []).flatMap(group => group.fields || []).find(item => item.key === key);
    if (!field?.options) return String(raw ?? '');
    const options = [];
    const visit = list => { for (const option of list || []) { options.push(option); if (option && typeof option === 'object') visit(option.children); } };
    visit(field.options);
    const labels = (Array.isArray(raw) ? raw : [raw]).map(value => {
      const option = options.find(item => String(typeof item === 'object' ? item.value : item) === String(value));
      return option == null ? String(value ?? '') : String(typeof option === 'object' ? option.label ?? option.text ?? option.value : option);
    });
    return labels.join(' ');
  };
  const referenceMatch = (field, stored, value) => {
    if (field.reference?.multiple ? !Array.isArray(value) : typeof value !== 'string') return false;
    const selected = Array.isArray(value) ? value : value === '' ? [] : [value];
    if (!selected.length) return true;
    const known = new Set(), visit = options => { for (const option of options || []) { known.add(typeof option === 'string' ? option : option.value); if (option && typeof option === 'object') visit(option.children); } };
    visit(field.options);
    if (!selected.every(id => typeof id === 'string' && known.has(id)) || new Set(selected).size !== selected.length) return false;
    return (Array.isArray(stored) ? stored : [stored]).some(id => selected.includes(id));
  };
  const dateField = (key, field = {}) => {
    const column = (UI.model?.tables?.['main-table']?.columns || []).find(item => item.key === key)
      || (UI.model?.groups || []).flatMap(group => group.fields || []).find(item => item.key === key) || {};
    const query = (UI.model?.queryFields || []).find(item => item.key === key) || {};
    return { ...column, ...query, ...field, temporal: field.temporal || query.temporal || column.temporal };
  };
  const dateInterval = (raw, field) => {
    if (Array.isArray(raw)) {
      if (field?.control !== 'temporal' || field.temporal?.kind !== 'date' || field.temporal.range !== true || raw.length !== 2) return null;
      const dates = raw.map(value => typeof value === 'string' ? UI.dates.parse(value) : null);
      if (dates.some(value => !value)) return null;
      const bounds = dates.map(value => UI.dates.iso(value));
      return bounds[0] <= bounds[1] ? bounds : null;
    }
    const text = typeof raw === 'string' ? (UI.model?.businessProduction ? raw : raw.replaceAll('/', '-')) : '';
    const date = UI.dates.parse(text.slice(0, 10));
    return date ? [UI.dates.iso(date), UI.dates.iso(date)] : null;
  };
  const dateBounds = (from, to) => {
    const parse = value => typeof value === 'string' && UI.dates.parse(value);
    const start = from ? parse(from) : null, end = to ? parse(to) : null;
    if (from && !start || to && !end) return null;
    const bounds = [start ? UI.dates.iso(start) : '', end ? UI.dates.iso(end) : ''];
    return bounds[0] && bounds[1] && bounds[0] > bounds[1] ? null : bounds;
  };
  const overlapsDates = (stored, bounds) => !!stored && !!bounds
    && (!bounds[0] || stored[1] >= bounds[0]) && (!bounds[1] || stored[0] <= bounds[1]);
  UI.matchReferenceQuery = referenceMatch;
  UI.filterRows = (rows, filters) => rows.filter(row => Object.entries(filters).every(([key, value]) => {
    if (value === '' || value == null || (Array.isArray(value) && !value.length)) return true;
    if (value && typeof value==='object' && value.operator==='native-in') return UI.model?.businessProduction?value.values.some(item=>(item==null||item===''?undefined:item)===(row[key]==null||row[key]===''?undefined:row[key])):value.values.includes(row[key]);
    if (value && typeof value==='object' && value.operator==='in') return value.values.includes(String(row[key]??''));
    if (value && typeof value==='object' && value.operator==='includes') return Array.isArray(row[key])&&row[key].includes(value.value);
    if (UI.model?.businessProduction && (key.endsWith(':from') || key.endsWith(':to'))) {
      const fieldKey = key.slice(0, key.endsWith(':from') ? -5 : -3);
      return overlapsDates(dateInterval(row[fieldKey], dateField(fieldKey)), dateBounds(filters[fieldKey + ':from'], filters[fieldKey + ':to']));
    }
    if (key.endsWith(':from')) return String(row[key.slice(0, -5)] || '').replaceAll('/','-').slice(0,10) >= value;
    if (key.endsWith(':to')) return String(row[key.slice(0, -3)] || '').replaceAll('/','-').slice(0,10) <= value;
    const queryField=UI.model?.queryFields?.find(field=>field.key===key);
    if(queryField?.control==='reference'&&queryField.reference)return referenceMatch(queryField,row[key],value);
    if(queryField?.filterKeys){const keyword=(queryField.trimQuery?String(value).trim():String(value)).toLowerCase(),raw=queryField.filterKeys.map(name=>String(row[name]??'')),display=queryField.filterKeys.map(name=>queryDisplay(row,name));return queryField.trimQuery?[...raw,...display].some(text=>text.toLowerCase().includes(keyword)):[raw.join(' '),display.join(' ')].some(text=>text.toLowerCase().includes(keyword));}
    if(queryField?.statusMatchers){const options=queryField.options.map(option=>UI.model.businessProduction?UI.optionValue(option):option.value),selected=[...new Set((Array.isArray(value)?value:[value]).filter(item=>options.includes(item)))];return (UI.model.businessProduction?false:!selected.length||selected.length===options.length)||selected.some(item=>(queryField.statusMatchers[item]||[]).some(match=>row[match.field]===match.equals));}
    if (key === 'statusFilter' && !UI.model?.businessProduction) return value.some(status => row.billStatus === status || row.shippingStatus === status);
    if (Array.isArray(value)) return value.includes(String(row[key]));
    return String(row[key] ?? '').toLowerCase().includes(String(value).toLowerCase());
  }));
  UI.tableScopeRows = table => UI.advancedRows(UI.filterRows(UI.filterRows(UI.filterRows(table.rows, table.contextFilters || {}),table.relationshipFilters||{}), table.query), table.advanced);
  // Advanced query exposes every declared query field and list column.
  const advKind = field => field.control === 'reference' && field.reference ? 'reference' : field.options ? 'options'
    : field.type === 'dateRange' || field.type === 'date' || field.control === 'temporal' && field.temporal?.kind === 'date' ? 'date'
    : field.type === 'number' || field.type === 'money' ? 'number' : 'text';
  UI.advancedOperators = {
    text: [['contains', '包含'], ['eq', '等于'], ['ne', '不等于'], ['startsWith', '开头为']],
    number: [['eq', '等于'], ['ne', '不等于'], ['gt', '大于'], ['ge', '大于等于'], ['lt', '小于'], ['le', '小于等于'], ['between', '介于']],
    date: [['on', '等于'], ['after', '晚于'], ['before', '早于'], ['between', '介于']],
    options: [['in', '属于']],
    reference: [['in', '属于']],
  };
  UI.advancedKind = advKind;
  UI.advancedFields = () => {
    const model = UI.model || {}, fields = new Map();
    for (const field of model.queryFields || []) if (field && typeof field.key === 'string') fields.set(field.key, field);
    for (const column of model.tables?.['main-table']?.columns || []) if (column && typeof column.key === 'string' && !fields.has(column.key)) fields.set(column.key, column);
    return [...fields.values()].filter(field => field.key && typeof field.label === 'string' && field.label.trim());
  };
  const advStored = (row, field) => {
    const raw = row[field.key];
    if (advKind(field) === 'number') return raw === '' || raw == null ? NaN : Number(raw);
    if (advKind(field) === 'date') return dateInterval(raw, dateField(field.key, field));
    if (advKind(field) === 'text' && field.filterKeys) return field.filterKeys.map(name => String(row[name] ?? '')).join(' ');
    return String(raw ?? '');
  };
  UI.matchAdvanced = (row, condition, field) => {
    const kind = advKind(field), stored = advStored(row, field), operator = condition.operator;
    if (kind === 'reference') return operator === 'in' && referenceMatch(field, row[field.key], condition.value);
    if (kind === 'number') {
      const value = Number(condition.value), limit = Number(condition.value2);
      if (operator === 'between') return (condition.value === undefined || condition.value === '' || (!Number.isFinite(stored) ? false : stored >= value))
        && (condition.value2 === undefined || condition.value2 === '' || (!Number.isFinite(stored) ? false : stored <= limit));
      if (!Number.isFinite(stored) || !Number.isFinite(value)) return false;
      return operator === 'eq' ? stored === value : operator === 'ne' ? stored !== value
        : operator === 'gt' ? stored > value : operator === 'ge' ? stored >= value
        : operator === 'lt' ? stored < value : operator === 'le' ? stored <= value : false;
    }
    if (kind === 'date') {
      if (operator === 'between') return overlapsDates(stored, dateBounds(condition.value, condition.value2));
      const bounds = dateBounds(condition.value, condition.value);
      if (!stored || !condition.value || !bounds) return false;
      return operator === 'on' ? overlapsDates(stored, bounds) : operator === 'after' ? stored[0] > bounds[0] : operator === 'before' ? stored[1] < bounds[0] : false;
    }
    if (kind === 'options') {
      return (Array.isArray(condition.value) ? condition.value : [condition.value]).some(selected => {
        const option = (field.options || []).find(item => UI.optionValue?.(item) === String(selected));
        return stored === String(selected) || (option ? stored === UI.optionLabel(option) : false);
      });
    }
    const text = String(stored).toLowerCase(), needle = String(condition.value).toLowerCase();
    return operator === 'eq' ? text === needle : operator === 'ne' ? text !== needle
      : operator === 'startsWith' ? text.startsWith(needle) : text.includes(needle);
  };
  // A condition only participates once it names a field, an operator and at least
  // one bound; `between` deliberately accepts a half-open range.
  UI.advancedUsable = condition => Boolean(condition?.field && condition.operator && (String(condition.value ?? '') !== '' || String(condition.value2 ?? '') !== ''));
  UI.advancedRows = (rows, conditions) => {
    const active = (conditions || []).filter(UI.advancedUsable);
    if (!active.length) return rows;
    const fields = UI.advancedFields();
    return rows.filter(row => active.reduce((result, condition, index) => {
      const matched = UI.matchAdvanced(row, condition, fields.find(field => field.key === condition.field) || { key: condition.field, label: condition.field });
      return index ? (condition.logic === 'or' ? result || matched : result && matched) : matched;
    }, false));
  };
  UI.sortRows = (rows, sort) => !sort ? [...rows] : [...rows].sort((a, b) => {
    const left = a[sort.key], right = b[sort.key];
    const result = typeof left === 'number' && typeof right === 'number' ? left - right : String(left ?? '').localeCompare(String(right ?? ''), 'zh-CN', { numeric: true });
    return result * sort.direction;
  });
  UI.register('datatable', root => {
    const definition = UI.model.tables[root.id];
    const table = {
      root, columns: definition.columns, selected: new Set(definition.selected || []), page: 1, size: definition.pageSize || 10,
      filters: {}, query: {}, contextFilters: {...definition.contextFilters}, sort: null, onlySelected: false, locked: null,
      get rows() { return UI.getRows(root.dataset.source); },
      render(options) {
        if (UI.model.key === 'StandardListTinperTemplate' || UI.model.sourceList || UI.model.sourceDetail || UI.model.sourceFlow || UI.model.sourceTables || UI.model.sourcePurchase) return UI.renderStandardTable(this,options);
        const filtered = UI.filterRows(UI.tableScopeRows(this), this.filters).filter(row => !this.onlySelected || this.selected.has(row.id));
        const ordered = UI.sortRows(filtered, this.sort);
        const paged = UI.page(ordered, this.page, this.size); this.page = paged.current; this.visible = paged.rows;
        const editable = root.dataset.editable === 'true' && UI.editing;
        const columns = this.columns.filter(column => column.visible !== false && (!UI.model.businessProduction || UI.detailColumnVisible(column)));
        const rowLabel = row => UI.model.businessProduction ? UI.recordLabel(row, {table: this, fields: columns}) : row.id;
        const numeric = column => column.type === 'number' || column.type === 'money' || column.type === 'percent' || column.align === 'right' || /(金额|单价|税费|税额|数量|税率|占比|百分比|比例)/.test(column.label || '');
        const number = column => column.type === 'number' || column.type === 'money';
        const referenceIndexes=new Map();
        const value = (row, column) => {
          const raw=row[column.key];
          if(UI.model.businessProduction){
            if(UI.isEmptyValue(raw))return '空';
            if(UI.documentFields?.rich(column))return e(UI.documentFields.display(column,raw,row,this.columns,referenceIndexes));
            if(column.options)return e(UI.optionLabel(column.options.find(option=>UI.optionValue(option)===String(raw))??raw));
            if(column.type==='money')return e(UI.amountText(raw));
            if(typeof raw==='boolean')return e(raw);
          }
          return number(column)?Number(raw||0).toLocaleString('zh-CN',{minimumFractionDigits:column.type==='money'?2:0,maximumFractionDigits:2}):e(raw);
        };
        const cell = (row, column,view='') => {
          if (UI.model.businessProduction && !UI.detailColumnVisible(column, row)) return '<span data-condition-inactive aria-label="当前行不适用">—</span>';
          if (editable && column.editable !== false && !column.readonly) {
            const attributes = `data-change="cell-edit" data-row="${e(row.id)}" data-key="${e(column.key)}" aria-label="${e(column.label)} ${e(rowLabel(row))}"`;
            const hint=UI.documentFields?.rich(column)?'':UI.documentFields?.hint(column,row,{tableId:root.id,rowId:row.id})||'';
            if (column.options) return UI.selectMarkup({...column,key:undefined,label:column.label+' '+rowLabel(row)},row[column.key]??'',root.id+(view?'-'+view:'')+'-'+row.id+'-'+column.key,attributes)+hint;
            return `<input class="yd-input" ${attributes} type="${column.editorType==='number' ? 'number' : 'text'}" ${column.required ? 'required' : ''} ${column.min != null ? `min="${column.min}"` : ''} step="any" value="${e(row[column.key])}">`+hint;
          }
          if (UI.model.businessProduction && UI.isEmptyValue(row[column.key])) return '空';
          if (column.type === 'link' && UI.model.businessProduction && definition.rowActions && (!UI.canOpenListLink?.(column,row))) return value(row, column);
          if (column.type === 'link') return `<button type="button" class="yd-link" data-action="record-open" data-id="${e(row.id)}" data-key="${e(column.key)}">${value(row, column)}</button>`;
          if (column.type === 'status') return `<span class="yd-tag" data-tone="${UI.declaredStatusTone?.(column, row[column.key], value(row, column)) || (/完成|通过|启用/.test(row[column.key]) ? 'success' : /待|提醒/.test(row[column.key]) ? 'warning' : /停用|拒绝/.test(row[column.key]) ? 'danger' : 'info')}">${value(row, column)}</span>`;
          return value(row, column);
        };
        root.querySelector('[data-table-scroll]').innerHTML = `<table class="yd-table"><thead><tr><th data-select><input type="checkbox" class="accent-primary" data-change="select-page" aria-label="选择当前页" ${this.visible.length && this.visible.every(row => this.selected.has(row.id)) ? 'checked' : ''}></th>${columns.map(column => `<th ${numeric(column) ? 'data-number data-align="right"' : 'data-align="left"'} ${this.locked === column.key ? 'data-locked="true"' : ''} aria-sort="${this.sort?.key === column.key ? (this.sort.direction === 1 ? 'ascending' : 'descending') : 'none'}"><div class="bip-header-content"><span>${e(column.label)}</span><span class="bip-column-tools">${column.sortable === false ? '' : `<button data-action="sort" data-key="${e(column.key)}" aria-label="排序 ${e(column.label)}">${headerIcon('sort')}</button>`}<button data-action="column-filter" data-key="${e(column.key)}" aria-label="筛选 ${e(column.label)}">${headerIcon('filter')}</button><button data-action="column-find" data-key="${e(column.key)}" aria-label="定位 ${e(column.label)}">${headerIcon('find')}</button><button data-action="column-lock" data-key="${e(column.key)}" aria-label="锁定 ${e(column.label)}" aria-pressed="${this.locked === column.key}">${headerIcon('lock')}</button></span></div></th>`).join('')}${definition.rowActions ? '<th aria-label="操作"></th>' : ''}</tr></thead><tbody>${this.visible.length ? this.visible.map(row => `<tr data-row="${e(row.id)}" aria-selected="${this.selected.has(row.id)}"><td data-select><input type="checkbox" class="accent-primary" aria-label="选择 ${e(rowLabel(row))}" data-change="select-row" data-id="${e(row.id)}" ${this.selected.has(row.id) ? 'checked' : ''}></td>${columns.map(column => `<td ${numeric(column) ? 'data-number data-align="right"' : 'data-align="left"'} ${this.locked === column.key ? 'data-locked="true"' : ''}>${cell(row, column)}</td>`).join('')}${definition.rowActions ? `<td><button class="yd-link mr-2" data-action="record-edit" data-id="${e(row.id)}">编辑</button><button class="yd-link" data-action="record-copy" data-id="${e(row.id)}">复制</button></td>` : ''}</tr>`).join('') : `<tr><td colspan="${columns.length + (definition.rowActions ? 2 : 1)}"><div class="bip-table-empty" data-ui="empty" role="status"><img src="assets/workbench/shared/noData.png" alt=""><span>暂无数据</span></div></td></tr>`}</tbody>${filtered.length && columns.some(c => c.sum) ? `<tfoot>${[['小计', this.visible], ['合计', filtered]].map(([label, rows]) => `<tr><td>${label}</td>${columns.map(c => `<td ${numeric(c) ? 'data-number data-align="right"' : 'data-align="left"'}>${c.sum ? rows.reduce((sum, row) => sum + Number(row[c.key] || 0), 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>`).join('')}${definition.rowActions ? '<td></td>' : ''}</tr>`).join('')}</tfoot>` : ''}</table>`;
        const pageCheck = root.querySelector('[data-change="select-page"]');
        pageCheck.indeterminate = this.visible.some(row => this.selected.has(row.id)) && !this.visible.every(row => this.selected.has(row.id));
        root.querySelector('[data-cards]').innerHTML = this.visible.map(row => `<article class="border border-line p-4">${columns.slice(0, 6).map(column => `<div class="mb-2 flex justify-between gap-3"><span class="text-tertiary">${e(column.label)}</span><span>${cell(row, column,'card')}</span></div>`).join('')}</article>`).join('') || '<div class="bip-card-empty" role="status"><img src="assets/workbench/shared/noData.png" alt=""><span>暂无数据</span></div>';
        root.querySelector('[data-pagination]').innerHTML = `<div class="flex items-center gap-2"><span>已选 ${this.selected.size} 条</span><button class="yd-switch" role="switch" aria-label="只看已选" aria-checked="${this.onlySelected}" data-action="switch" data-table-selected></button><span>只看已选</span><button class="yd-link" data-action="clear-selection">清空</button></div><div class="flex items-center gap-2"><span data-total>共 ${filtered.length} 条</span><select class="yd-input w-24" aria-label="每页条数" data-change="page-size">${[10, 20, 50].map(size => `<option ${size === this.size ? 'selected' : ''} value="${size}">${size} 条/页</option>`).join('')}</select><button class="yd-button" data-action="page" data-step="-1" aria-label="上一页" ${this.page === 1 ? 'disabled' : ''}>‹</button><span data-current-page>${this.page} / ${paged.totalPages}</span><button class="yd-button" data-action="page" data-step="1" aria-label="下一页" ${this.page === paged.totalPages ? 'disabled' : ''}>›</button></div>`;
        root.querySelector('[data-pagination]').hidden = definition.pagination === false || !filtered.length;
        if(editable)UI.syncCellValidation?.(this);
        UI.emit(root, 'ui:table-render', { total: filtered.length });
      },
    };
    UI.tables.set(root.id, table);
    root.addEventListener('ui:switch', event => { if (!event.target.hasAttribute('data-table-selected')) return; table.onlySelected = event.detail.checked; table.page = 1; table.render(); });
    table.render();
  });
  const owner = target => UI.tables.get(target.closest('[data-ui="datatable"]').id);
  UI.on('sort', (target,event) => {
    const table = owner(target), key = target.dataset.key;
    if(UI.templateActions?.phase()==='list'&&UI.nativeListSort){let direction=Number(event?.target?.closest('[data-sort-direction]')?.dataset.sortDirection||target.dataset.sortDirection);if(UI.model.businessProduction){const box=target.querySelector('.bip-sort-arrows').getBoundingClientRect();direction=event?.detail?event.clientY<box.top+box.height/2?1:-1:table.sort?.key===key?-1:1;}if(![1,-1].includes(direction))return;UI.nativeListSort(table,key,direction);table.render();return;}
    table.sort = table.sort?.key !== key ? { key, direction: 1 } : table.sort.direction === 1 ? { key, direction: -1 } : null;
    table.render();
  });
  UI.on('select-row', target => { const table = owner(target); target.checked ? table.selected.add(target.dataset.id) : table.selected.delete(target.dataset.id); if(UI.model.sourceGroup)UI.groupSelectionChanged(table);else table.render(); });
  UI.on('select-page', target => { const table = owner(target); table.visible.forEach(row => target.checked ? table.selected.add(row.id) : table.selected.delete(row.id)); if(UI.model.sourceGroup)UI.groupSelectionChanged(table);else table.render(); });
  UI.on('clear-selection', target => { const table = owner(target); table.selected.clear(); table.onlySelected = false;if(UI.templateActions?.phase()==='list')table.page=1; table.render(); });
  UI.on('column-lock', target => { const table = owner(target);if(UI.templateActions?.phase()==='list'){const state=UI.nativeColumnSettings(table);if(!state.lock(target.dataset.key,true))return UI.warnColumnLock();table.columns=state.columns;UI.saveNativeColumnMetadata(table);}else table.locked = table.locked === target.dataset.key ? null : target.dataset.key; table.render(); });
  for (const mode of ['filter', 'find']) UI.on(`column-${mode}`, target => {
    const table = owner(target), key = target.dataset.key;
    if(UI.model.key==='StandardListTinperTemplate' || UI.model.sourceList || UI.model.sourceDetail || UI.model.sourceTables || UI.model.sourcePurchase) return mode==='filter'?UI.openColumnFilter(target,table):UI.openColumnFind(target,table);
    const label = table.columns.find(column => column.key === key).label;
    const content = document.createElement('label'); content.textContent = mode === 'filter' ? '包含以下内容（留空清除筛选）' : '查找内容';
    const input = document.createElement('input'); input.className = 'yd-input mt-2'; input.setAttribute('aria-label', `${label}条件`); input.value = table.filters[key] || ''; content.append(input);
    UI.dialog({ title: `${mode === 'filter' ? '筛选' : '定位'} ${label}`, content, onConfirm() {
      if (mode === 'filter') { table.filters[key] = input.value; table.page = 1; table.render(); }
      else {
        const rows = UI.sortRows(UI.filterRows(UI.filterRows(table.rows, table.query), table.filters).filter(row => !table.onlySelected || table.selected.has(row.id)), table.sort);
        const index = rows.findIndex(row => String(row[key] ?? '').includes(input.value));
        if (index < 0) { UI.message('未找到匹配数据，请调整条件', 'warning'); return false; }
        table.page = Math.floor(index / table.size) + 1; table.render();
        const row = table.root.querySelector(`tr[data-row="${CSS.escape(rows[index].id)}"]`); row?.scrollIntoView({ block: 'nearest' }); row?.classList.add('bg-selected');
      }
    } });
  });
  UI.on('table-view', target => { const root = document.getElementById(target.dataset.target); root.dataset.view = root.dataset.view === 'cards' ? 'table' : 'cards'; target.setAttribute('aria-pressed', String(root.dataset.view === 'cards')); });
})(window.DeliveryUI);
