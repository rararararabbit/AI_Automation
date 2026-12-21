(function (UI) {
  const schemeMode = () => Boolean(UI.model?.businessProduction || UI.model?.referenceFidelity);
  const referenceField = input => (input.closest('[data-advanced-row]') ? UI.advancedFields?.() : UI.model.queryFields || [])?.find(field => field.key === input.dataset.queryReference && field.control === 'reference');
  const referenceEmpty = field => field.reference?.multiple ? [] : '';
  const listReference = field => field.reference?.kind === 'list';
  let referenceSequence = 0;
  const listMarkup = (field, value, attributes = '', id = 'query-reference-list-' + (++referenceSequence)) => UI.selectMarkup(
    { ...field, placeholder:field.placeholder??'请选择', key:undefined, readonly:false, readOnly:false, disabled:false, editable:true, required:false }, value, id,
    `data-query-reference="${UI.escape(field.key)}" ${attributes}`,
  );
  // Keep the standard Select inside its query slot; its own multiple tags may wrap.
  const fitListReference = control => {
    const select = control.querySelector('[data-ui="select"]'); if (!select) return;
    select.style.flex = '1 1 auto'; select.style.width = '100%';
    const search = select.querySelector('.bip-form-select-search');
    if (search) search.style.outline = '0'; // The Select trigger retains the visible focus border.
    const field = control.closest('.bip-query-field');
    if (field) { field.style.height = 'auto'; field.style.minHeight = '28px'; }
  };
  UI.register('query-reference-list', fitListReference);
  const referenceRead = (input, field = referenceField(input)) => {
    if (!field?.reference?.multiple) return input.value;
    try { return JSON.parse(input.value || '[]'); } catch { return input.value; }
  };
  const referenceWrite = (input, field, value) => {
    const next = value == null || value === '' ? referenceEmpty(field) : value;
    input.value = field.reference?.multiple ? JSON.stringify(next) : Array.isArray(next) ? JSON.stringify(next) : String(next);
    const control = input.closest('[data-query-reference-control]'), text = UI.documentReference.display(field, next);
    if (control) {
      control.dataset.hasValue = String(Boolean(text));
      if (listReference(field)) {
        const select = control.querySelector('[data-ui="select"]'), id = select?.querySelector('[role="combobox"]')?.id;
        select?.panel?.close(); select?.morePanel?.close();
        // Rebuild only on programmatic restore/reset. User selection stays in the
        // standard Select, whose own change event updates the query draft.
        const attributes = [...input.attributes].filter(({name}) => !['type','value','data-query-reference','data-select-multiple','data-select-previous-value'].includes(name))
          .map(({name,value}) => `${name}="${UI.escape(value)}"`).join(' ');
        control.innerHTML = listMarkup(field, next, attributes, id);
        fitListReference(control);
        return;
      }
      control.querySelector('[data-query-reference-label]').textContent = text || field.placeholder || '请选择';
      control.querySelector('[data-action="query-reference-open"]').title = text;
      control.querySelector('[data-action="query-reference-clear"]').hidden = !text;
    }
  };
  // Query selection owns only the draft filter. It never calls document-field
  // commit/backfill or changes a record, even when the picker is shared.
  UI.queryReference = {
    read: referenceRead,
    write: referenceWrite,
    markup(field, value, attributes = '') {
      const next = value == null || value === '' ? referenceEmpty(field) : value;
      const text = UI.documentReference.display(field, next), e = UI.escape;
      if (listReference(field)) return `<div class="bip-query-reference" data-ui="query-reference-list" data-query-reference-control="${e(field.key)}" data-has-value="${Boolean(text)}">${listMarkup(field, next, attributes)}</div>`;
      return `<div class="bip-query-reference" data-query-reference-control="${e(field.key)}" data-has-value="${Boolean(text)}"><input type="hidden" data-query-reference="${e(field.key)}" value="${e(field.reference?.multiple ? JSON.stringify(next) : next)}" ${attributes}><button type="button" class="bip-input bip-query-reference-trigger" data-action="query-reference-open" aria-label="选择${e(field.label)}" aria-haspopup="dialog" title="${e(text)}"><span data-query-reference-label>${e(text || field.placeholder || '请选择')}</span><span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs.list};</span></button><button type="button" class="bip-query-reference-clear" data-action="query-reference-clear" aria-label="清空${e(field.label)}"${text ? '' : ' hidden'}><span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs.close};</span></button></div>`;
    },
  };
  UI.on('query-reference-open', target => {
    const input = target.closest('[data-query-reference-control]')?.querySelector('[data-query-reference]');
    const field = input && referenceField(input);
    if (!field) return;
    UI.documentReference.open({ ...field, readonly:false, readOnly:false, disabled:false, editable:true, required:false }, referenceRead(input, field), { anchor:target, required:false, onConfirm(value) {
      referenceWrite(input, field, value);
      input.dispatchEvent(new Event('change', { bubbles:true }));
    } });
  });
  UI.on('query-reference-clear', target => {
    const input = target.closest('[data-query-reference-control]')?.querySelector('[data-query-reference]');
    const field = input && referenceField(input);
    if (!field) return;
    referenceWrite(input, field, referenceEmpty(field));
    input.dispatchEvent(new Event('change', { bubbles:true }));
  });
  function values(root) {
    if (UI.businessQuery?.owns(root)) return UI.businessQuery.values(root);
    const result = {};
    for (const [key, value] of new FormData(root)) {
      const field = root.elements.namedItem(key);
      if (field?.type === 'checkbox' || (field?.length && field[0]?.type === 'checkbox')) { (result[key] ||= []).push(value); }
      else result[key] = value;
    }
    for (const input of root.querySelectorAll('[data-query-reference]')) {
      const field = referenceField(input);
      if (field && input.name) result[field.key] = referenceRead(input, field);
    }
    return result;
  }
  function setValues(root, data = {}) {
    if (UI.businessQuery?.owns(root)) return UI.businessQuery.setValues(root,data);
    root.querySelectorAll('[name]').forEach(input => {
      const range=input.name.match(/^(.*):(from|to)$/);
      const value = range&&Array.isArray(data[range[1]])?data[range[1]][range[2]==='from'?0:1]:data[input.name];
      if (input.hasAttribute('data-query-reference')) { const field = referenceField(input); if (field) referenceWrite(input, field, value); }
      else if (input.type === 'checkbox' || input.type === 'radio') input.checked = Array.isArray(value) ? value.includes(input.value) : value === input.value;
      else input.value = value ?? '';
    });
  }
  function apply(root) {
    if (UI.businessQuery?.owns(root)) return UI.businessQuery.apply(root);
    const query = values(root);
    if(schemeMode()){
      let error='';root.querySelectorAll('[name]').forEach(input=>{input.setAttribute('aria-invalid','false');input.setCustomValidity('');});
      for (const input of root.querySelectorAll('[data-query-reference]')) {
        const field = referenceField(input); if (!field) continue;
        const invalid = UI.documentReference.validate(field, query[field.key], query[field.key]);
        input.setAttribute('aria-invalid', String(Boolean(invalid)));
        const control = input.closest('[data-query-reference-control]');
        (control?.querySelector('[role="combobox"]') || control?.querySelector('[data-action="query-reference-open"]'))?.setAttribute('aria-invalid', String(Boolean(invalid)));
        if (invalid) error ||= field.label + invalid;
      }
      for(const field of UI.model.queryFields.filter(field=>field.type==='dateRange')){const from=root.elements.namedItem(field.key+':from'),to=root.elements.namedItem(field.key+':to');for(const input of [from,to]){const date=UI.dates.parse(input.value);if(input.value&&!date){input.setAttribute('aria-invalid','true');input.setCustomValidity('请输入有效日期');error||=`${field.label}请输入有效日期`; }else if(date){input.value=UI.dates.iso(date);query[input.name]=input.value;}}
        if(from.value&&to.value&&UI.dates.parse(from.value)&&UI.dates.parse(to.value)&&from.value>to.value){to.setAttribute('aria-invalid','true');to.setCustomValidity('结束日期不能早于开始日期');error||=`${field.label}结束日期不能早于开始日期`;}}
      root.queryErrorNotice?.remove();root.queryErrorNotice=null;if(error){root.queryErrorNotice=UI.message(error+'，保留上次查询结果','warning',0);return false;}
    }
    const table = UI.tables.get(root.dataset.target);
    const advanced=UI.prepareAdvancedQuery?.(root);
    if(advanced===false)return false;
    if(!schemeMode()&&Object.values(table.filters||{}).some(filter=>filter?.operator==='native-in')){table.filters={};table.nativeFilterDrafts={};}
    if(advanced)table.advanced=advanced.conditions;
    table.query = query; table.page = 1; UI.resetNativeList?.(table); table.render();
    UI.commitAdvancedQuery?.(advanced);
    const tags=UI.model.queryFields.flatMap(field=>{
      if(field.type==='dateRange'){const from=query[field.key+':from']||'',to=query[field.key+':to']||'';return from||to?[{key:field.key,text:`${field.label}: ${from} ~ ${to}`,range:true}]:[];}
      const selected=query[field.key];
      if (field.control === 'reference') { const label = UI.documentReference.display(field, selected); return label ? [{key:field.key,text:`${field.label}: ${label}`}] : []; }
      const labels=Array.isArray(selected)?selected.map(value=>schemeMode()?UI.optionLabel(field.options?.find(option=>UI.optionValue(option)===value)??value):field.options?.find(option=>option.value===value)?.label??value):selected;
      const text=Array.isArray(labels)?(field.allLabel&&selected.length===field.options.length?field.allLabel:labels.join(field.separator||',')):labels;
      return selected&&String(selected)?[{key:field.key,text:`${field.label}: ${text}`}]:[];
    });
    root.filterOrder=(root.filterOrder||[]).filter(key=>tags.some(tag=>tag.key===key));
    tags.forEach(tag=>{if(!root.filterOrder.includes(tag.key))root.filterOrder.push(tag.key);});
    tags.sort((a,b)=>root.filterOrder.indexOf(a.key)-root.filterOrder.indexOf(b.key));
    // Reference 20-list-page.md: the selected-condition bar states "空" rather than
    // collapsing to nothing, so the row never reads as a missing component.
    root.filterTags = tags;
    root.basicFilterTags = tags;
    root.querySelector('[data-selected-filters]').innerHTML = (tags.length ? tags.map(({key,text,range}) => {
      const attrs=`data-action="remove-filter" data-key="${UI.escape(key)}" ${range?'data-range="true"':''}`;
      if((UI.model.templateKey||UI.model.key)==='StandardListTinperTemplate')return `<span class="yd-tag" data-tag-key="${UI.escape(key)}"><span>${UI.escape(text)}</span><span class="bip-tag-close" ${attrs}><i class="bip-tag-close-icon" aria-hidden="true">&#x${UI.iconGlyphs.close};</i></span></span>`;
      const content=(UI.model.key==='StandardListTinperTemplate'||UI.model.sourceList||UI.model.sourceApi) ? `<span>${UI.escape(text)}</span><span class="bip-tag-close"><i class="bip-tag-close-icon" aria-hidden="true">&#x${UI.iconGlyphs.close};</i></span>` : UI.escape(text)+' '+UI.standardIcon('close');
      return `<button type="button" class="yd-tag" data-tag-key="${UI.escape(key)}" ${attrs}>${content}</button>`;
    }).join('') : '<span class="bip-selected-empty">空</span>');
    UI.arrangeSelectedFilters?.(root);
    if((UI.model.templateKey||UI.model.key)==='StandardListTinperTemplate')root.querySelectorAll('[data-selected-filters] .yd-tag > span:first-child').forEach((node,index)=>{
      const tag=tags[index],label=UI.model.queryFields.find(field=>field.key===tag.key).label;
      node.replaceChildren(label,': ',tag.text.slice(label.length+2));
    });
    root.querySelectorAll('[data-ui="date-range"]').forEach(node=>UI.refreshDateRange?.(node));
    UI.syncAdvancedSelected?.(root);
    return true;
  }
  // Reference 20-list-page.md:166 folds tags that exceed one row into a "+N"
  // dropdown instead of letting the bar run past the query shoulder.
  const hiddenMenu = list => `<span data-ui="dropdown" class="bip-dropdown" data-selected-overflow><button type="button" class="yd-tag" data-action="dropdown" aria-expanded="false" aria-controls="selected-filters-overflow" aria-label="更多已选条件">+${list.length}</button><span popover id="selected-filters-overflow" data-menu class="bip-menu">${list.map(({key,text}) => key === '__advanced__' ? `<button type="button" data-action="remove-advanced-filter" aria-label="清除所有高级条件">${UI.escape(text)} ${UI.standardIcon('close')}</button>` : `<span class="bip-selected-hidden">${UI.escape(text)}</span>`).join('')}</span></span>`;
  UI.arrangeSelectedFilters = root => {
    const box = root.querySelector('[data-selected-filters]');
    if (!box) return;
    box.querySelector('[data-selected-overflow]')?.remove();
    const tags = [...box.querySelectorAll('[data-tag-key]')];
    if (!tags.length) return;
    tags.forEach(tag => { tag.hidden = false; });
    const available = box.clientWidth;
    const widths = tags.map(tag => tag.getBoundingClientRect().width);
    const total = widths.reduce((sum, width) => sum + width, 0) + (widths.length - 1) * 4;
    if (total <= available) return;
    const fold = Math.max(1, widths.findIndex((width, index) => widths.slice(0, index + 1).reduce((sum, w) => sum + w, 0) + index * 4 + 44 > available));
    box.insertAdjacentHTML('beforeend', hiddenMenu((root.filterTags || []).slice(fold)));
    tags.forEach((tag, index) => { if (index >= fold) tag.hidden = true; });
    UI.mount(box);
  };
  UI.syncAdvancedSelected = root => {
    if (!schemeMode() || !root) return;
    const box = root.querySelector('[data-selected-filters]');
    if (!box) return;
    box.querySelector('[data-advanced-filter]')?.remove();
    const conditions = UI.tables.get(root.dataset.target)?.advanced || [];
    const empty = box.querySelector('.bip-selected-empty');
    if (empty) empty.hidden = conditions.length > 0;
    root.filterTags = [...(root.basicFilterTags || [])];
    if (conditions.length) {
      const fields = UI.advancedFields();
      const description = conditions.map((condition, index) => {
        const field = fields.find(item => item.key === condition.field);
        const operator = (UI.advancedOperators[UI.advancedKind(field || { type: 'text' })] || []).find(([key]) => key === condition.operator)?.[1] || condition.operator;
        const option = field?.options?.find(item => UI.optionValue(item) === String(condition.value));
        const value = field?.control === 'reference' ? UI.documentReference.display(field, condition.value) : option ? UI.optionLabel(option) : condition.value;
        return `${index ? (condition.logic === 'or' ? '或 ' : '且 ') : ''}${field?.label || condition.field} ${operator} ${value}${condition.value2 ? ` ~ ${condition.value2}` : ''}`;
      }).join('；');
      const text = `高级条件：${description}`;
      const tag = document.createElement('button');
      tag.type = 'button';
      tag.className = 'yd-tag';
      tag.dataset.advancedFilter = '';
      tag.dataset.tagKey = '__advanced__';
      tag.dataset.action = 'remove-advanced-filter';
      tag.setAttribute('aria-label', '清除所有高级条件');
      tag.title = text;
      const label = document.createElement('span');
      label.textContent = text;
      const close = document.createElement('span');
      close.className = 'bip-tag-close';
      close.setAttribute('aria-hidden', 'true');
      close.innerHTML = UI.standardIcon('close');
      tag.append(label, close);
      box.append(tag);
      root.filterTags.push({ key: '__advanced__', text });
    }
    UI.arrangeSelectedFilters(root);
  };
  UI.search = { values, setValues, apply };
  // Keep the official slot count, but put fields on their own row when the
  // fixed shoulders and the shared label would leave less than 120px to type.
  // Observe this query box, never the physical screen or host window.
  const arrangeStandardQuery = root => {
    const query = root.closest?.('.bip-query');
    if (!query?.matches('[data-business-query]') || !query.closest('[data-template="StandardListTinperTemplate"] [data-source-list-page="true"]')) return;
    const fields = query.querySelector('.bip-query-fields');
    const arrange = () => {
      const width = query.getBoundingClientRect().width;
      if (!width || !fields) return;
      const queryStyle = getComputedStyle(query), fieldsStyle = getComputedStyle(fields);
      const px = value => parseFloat(value) || 0;
      const columns = Math.max(1,fieldsStyle.gridTemplateColumns.split(/\s+/).filter(Boolean).length);
      const label = px(queryStyle.getPropertyValue('--bip-query-label')) || 72;
      const schemeWidth = query.querySelector('.bip-query-scheme')?.getBoundingClientRect().width || 0;
      const actionsWidth = query.querySelector('.bip-query-actions')?.getBoundingClientRect().width || 0;
      const fieldGap = fields.firstElementChild ? px(getComputedStyle(fields.firstElementChild).columnGap) : 0;
      // Read the actual laboratory-aligned shoulders and insets. A fixed copy
      // of their previous dimensions leaves narrow panes in the wrong layout.
      const slot = (width - px(queryStyle.paddingLeft) - px(queryStyle.paddingRight)
        - px(queryStyle.borderLeftWidth) - px(queryStyle.borderRightWidth)
        - schemeWidth - actionsWidth - 2 * px(queryStyle.columnGap)
        - (columns - 1) * px(fieldsStyle.columnGap)) / columns;
      const compact = String(slot - label - fieldGap < 120);
      if (query.dataset.queryCompact !== compact) query.dataset.queryCompact = compact;
    };
    new ResizeObserver(arrange).observe(query); arrange();
  };

  // The expanded panel floats until pinned. Persist only presentation state,
  // under the artifact namespace and page key already owned by UI.read/write.
  const businessLayouts = new WeakMap();
  UI.layoutBusinessQuery = form => businessLayouts.get(form)?.layout();
  function initBusinessQueryLayout(form) {
    const shell = form.closest('.bip-business-query-shell'), query = form.closest('.bip-query');
    if (!shell || businessLayouts.has(form)) return;
    const key = 'query-panel:' + UI.model.key, remembered = UI.read(key,{});
    const state = {expanded:remembered?.expanded === true,pinned:remembered?.pinned === true};
    if (state.pinned) state.expanded = true;
    const controls = document.createElement('div'); controls.className = 'bip-business-query-expand';
    controls.innerHTML = '<button type="button" class="bip-button" data-action="business-query-expand" aria-label="展开全部查询条件"></button>'
      + '<button type="button" class="bip-button" data-action="business-query-pin" aria-label="钉住查询条件"></button>';
    query.append(controls);
    const expand = controls.querySelector('[data-action="business-query-expand"]'), pin = controls.querySelector('[data-action="business-query-pin"]');
    const layout = () => {
      const fields = form.querySelector('.bip-query-fields');
      if (!fields || !shell.getBoundingClientRect().width) return;
      const rows = [...fields.children], columns = Math.max(1,getComputedStyle(fields).gridTemplateColumns.split(/\s+/).filter(Boolean).length);
      const overflow = rows.length > columns, expanded = overflow && state.expanded;
      controls.hidden = !overflow; expand.hidden = expanded && state.pinned; pin.hidden = !expanded;
      expand.setAttribute('aria-label',expanded ? '收起查询条件' : '展开全部查询条件');
      expand.title = expanded ? '收起' : '展开';
      expand.setAttribute('aria-expanded',String(expanded)); expand.innerHTML = UI.queryPanelIcon?.(expanded ? 'arrow-down' : 'xiangxia-copy') || UI.standardIcon('chevron-down');
      expand.dataset.expanded = String(expanded);
      pin.setAttribute('aria-label',state.pinned ? '取消钉住查询条件' : '钉住查询条件');
      pin.title = state.pinned ? '取消固定' : '固定';
      pin.setAttribute('aria-pressed',String(state.pinned)); pin.innerHTML = UI.queryPanelIcon?.(state.pinned ? 'budingzhu_xiao' : 'dingzhu_xiao') || UI.standardIcon('lock');
      shell.dataset.floating = 'false'; shell.style.height = '';
      rows.forEach((row,index) => { row.hidden = index >= columns; });
      const collapsedHeight = query.getBoundingClientRect().height;
      if (expanded) rows.forEach(row => { row.hidden = false; });
      if (expanded && !state.pinned) { shell.style.height = collapsedHeight + 'px'; shell.dataset.floating = 'true'; }
      shell.dataset.expanded = String(expanded); shell.dataset.pinned = String(expanded && state.pinned);
      UI.arrangeSelectedFilters?.(form);
    };
    businessLayouts.set(form,{layout,state,key});
    let lastWidth = -1;
    new ResizeObserver(() => {
      const width = shell.getBoundingClientRect().width;
      if (width !== lastWidth) { lastWidth = width; requestAnimationFrame(layout); }
    }).observe(shell);
    layout();
  }
  UI.on('business-query-expand', target => {
    const form = target.closest('[data-search-region]').querySelector('form'), item = businessLayouts.get(form);
    if (!item) return; item.state.expanded = !item.state.expanded;
    if (!item.state.expanded) item.state.pinned = false;
    UI.write(item.key,item.state); item.layout();
  });
  UI.on('business-query-pin', target => {
    const form = target.closest('[data-search-region]').querySelector('form'), item = businessLayouts.get(form);
    if (!item) return; item.state.pinned = !item.state.pinned; item.state.expanded = true;
    UI.write(item.key,item.state); item.layout();
  });

  UI.register('searchform', root => {
    arrangeStandardQuery(root);
    initBusinessQueryLayout(root);
    if (!UI.businessQuery?.mount(root)) { setValues(root, UI.model.defaults || {}); apply(root); }
    const box = root.querySelector('[data-selected-filters]');
    if (box) new ResizeObserver(() => UI.arrangeSelectedFilters(root)).observe(box);
  });
  UI.on('search', root => apply(root));
  UI.on('search-reset', target => { if (UI.businessQuery?.owns(target.closest('form'))) return UI.businessQuery.resetScheme(target.closest('form')); UI.resetAdvanced?.(); const root = target.closest('form'); setValues(root, UI.model.defaults || {}); apply(root); });
  UI.on('remove-filter', target => { const root = target.closest('form'); const data = values(root); if(target.dataset.range){delete data[target.dataset.key+':from'];delete data[target.dataset.key+':to'];}else delete data[target.dataset.key]; setValues(root, data); apply(root); });
  UI.on('search-scheme', target => {
    const root = target.closest('[data-search-region]').querySelector('form');
    const schemes = schemeMode() && UI.getSchemes ? UI.getSchemes() : [...(UI.model.schemes || []), ...UI.read(`schemes:${UI.model.key}`, [])];
    const scheme = schemes.find(item => item.id === target.value);
    if (schemeMode()) {
      if (UI.setAdvancedConditions?.(scheme?.advancedConditions ?? [], { apply: false, scheme }) === false) { target.value = UI.activeScheme || 'default'; return; }
      if (!UI.businessQuery?.owns(root)) setValues(root, scheme?.values || UI.model.defaults || {});
      UI.activeScheme = scheme?.id || 'default';
      UI.write(`active-scheme:${UI.model.key}`, UI.activeScheme);
      if (UI.model.businessProduction ? scheme?.autoQuery === true : scheme?.autoQuery !== false) apply(root);
    } else { setValues(root, scheme?.values || UI.model.defaults || {}); apply(root); }
  });
})(window.DeliveryUI);
