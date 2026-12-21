(function (UI) {
  const e = value => UI.escape(value);
  // 展示级实例复用模板数据表时没有正式生产线的高级筛选辅助函数。
  if (!UI.advancedFields) {
    UI.optionValue ||= option => String(typeof option === 'string' ? option : option.value);
    UI.optionLabel ||= option => String(typeof option === 'string' ? option : option.label ?? option.text ?? option.value);
    const advKind = field => field.control === 'reference' && field.reference ? 'reference' : field.options ? 'options'
      : field.type === 'dateRange' || field.type === 'date' ? 'date'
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
      if (advKind(field) === 'date') return String(raw ?? '').replaceAll('/', '-').slice(0, 10);
      if (advKind(field) === 'text' && field.filterKeys) return field.filterKeys.map(name => String(row[name] ?? '')).join(' ');
      return String(raw ?? '');
    };
    UI.matchAdvanced = (row, condition, field) => {
      const kind = advKind(field), stored = advStored(row, field), operator = condition.operator;
      if (kind === 'reference') {
        if (operator !== 'in' || UI.documentReference.validate(field, condition.value, condition.value)) return false;
        const selected = Array.isArray(condition.value) ? condition.value : [condition.value];
        return (Array.isArray(row[field.key]) ? row[field.key] : [row[field.key]]).some(value => selected.includes(value));
      }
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
        if (!stored) return false;
        if (operator === 'between') return (!condition.value || stored >= condition.value) && (!condition.value2 || stored <= condition.value2);
        return operator === 'on' ? stored === condition.value : operator === 'after' ? stored > condition.value : operator === 'before' ? stored < condition.value : false;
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
    const originalScope = UI.tableScopeRows;
    UI.tableScopeRows = table => UI.advancedRows(originalScope(table), table.advanced);
    UI.actions.delete('advanced-search');
  }
  const useModal = () => Boolean(UI.model?.businessProduction || UI.model?.referenceFidelity);
  const glyph = (name,fallback) => `<i class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[name]||fallback};</i>`;
  const panelOf = node => node.closest('[data-search-region]')?.querySelector('[data-advanced-panel]');
  const tableOf = root => UI.tables.get(root.closest('[data-search-region]')?.querySelector('[data-target]')?.dataset.target || 'main-table');
  const pendingAdvanced = new WeakMap();
  const draftSettings = new WeakMap();
  const rowsOf = root => [...root.querySelectorAll('[data-advanced-row]')];
  const indexOf = (root, node) => rowsOf(root).indexOf(node.closest('[data-advanced-row]'));
  const valueMarkup = (field, operator, condition, index) => {
    const kind = UI.advancedKind(field);
    if (kind === 'reference') return UI.queryReference.markup(field, condition.value, 'data-advanced-value');
    if (kind === 'options' && Array.isArray(condition.value)) return '<span class="bip-query-options" data-query-options>' + (field.options || []).map(option => '<label class="bip-choice"><input type="checkbox" value="' + e(UI.optionValue(option)) + '" aria-label="' + e(UI.optionLabel(option)) + '"' + (condition.value.includes(UI.optionValue(option)) ? ' checked' : '') + '><span>' + e(UI.optionLabel(option)) + '</span></label>').join('') + '</span>';
    if (kind === 'options' && useModal()) return UI.selectMarkup({ label: '条件值', options: field.options || [] }, condition.value ?? '', `advanced-value-${index}`, 'data-advanced-value');
    if (kind === 'options') return `<select class="bip-input" data-change="advanced-value" data-advanced-value aria-label="条件值"><option value="">请选择</option>${(field.options || []).map(option => {
      const value = UI.optionValue(option);
      return `<option value="${e(value)}"${String(condition.value ?? '') === value ? ' selected' : ''}>${e(UI.optionLabel(option))}</option>`;
    }).join('')}</select>`;
    if(kind==='date'&&operator==='between'&&useModal())return `<div class="bip-date-range" data-ui="date-range" data-date-draft="true"><input class="bip-input" name="advanced-date-${index}:from" data-advanced-value aria-label="${e(field.label)}开始日期" placeholder="开始" value="${e(condition.value||'')}"><span>~</span><input class="bip-input" name="advanced-date-${index}:to" data-advanced-value2 aria-label="${e(field.label)}结束日期" placeholder="结束" value="${e(condition.value2||'')}"><button type="button" class="bip-button bip-borderless" data-action="advanced-date-open" aria-label="选择${e(field.label)}日期范围">${glyph('calendar','e646')}</button></div>`;
    const type = kind === 'date' ? 'date' : kind === 'number' ? 'number' : 'text';
    const input = (value, marker, label) => `<input class="bip-input" data-advanced-value${marker} type="${type}" ${kind === 'number' ? 'step="any"' : ''} aria-label="${label}" value="${e(value ?? '')}">`;
    return operator === 'between'
      ? `${input(condition.value, '', '起始值')}<span>~</span>${input(condition.value2, '2', '结束值')}`
      : input(condition.value, '', '条件值');
  };

  const rowMarkup = (index, condition = {}) => {
    const fields = UI.advancedFields();
    const field = fields.find(item => item.key === condition.field) || fields[0];
    const list = UI.advancedOperators[UI.advancedKind(field)] || UI.advancedOperators.text;    const operator = list.some(([value]) => value === condition.operator) ? condition.operator : list[0][0];
    const logic = condition.logic === 'or' ? 'or' : 'and';
    if (useModal()) {
      const select = (label, options, value, key) => `<div data-advanced-select="${key}">${UI.selectMarkup({ label, options, allowEmpty: false }, value, `advanced-${key}-${index}`, `data-change="advanced-${key}" data-advanced-previous="${e(value)}"`)}</div>`;
      const logicControl = index ? select('与前一个条件的关系', [{ value: 'and', label: '且' }, { value: 'or', label: '或' }], logic, 'logic') : `<input type="hidden" data-change="advanced-logic" value="${logic}">`;
      return UI.advancedQueryRowContent({label:field.label,required:field.required,
        captionExtra:`<input type="hidden" data-change="advanced-field" value="${e(field.key)}">`,drag:glyph('drag','e805'),
        operator:select(field.label+'运算符',list.map(([value,label])=>({value,label})),operator,'operator'),
        value:`<div class="bip-advanced-value">${valueMarkup(field,operator,condition,index)}</div>`,
        tools:logicControl+(UI.businessQuery?.owns(document.querySelector('[data-ui="searchform"]')) ? '<label class="bip-query-value-change" title="修改条件并离开输入框后自动查询"><input type="checkbox" class="bip-check" data-query-value-change' + (condition.valueChange ? ' checked' : '') + '>值改变查询</label>' : '')+`<button type="button" class="bip-button bip-borderless" data-action="advanced-visibility" aria-label="显示或隐藏${e(field.label)}条件" aria-pressed="${condition.visible!==false}">${glyph('scheme-eye','e692')}</button><button type="button" class="bip-button bip-borderless" data-action="advanced-remove" aria-label="删除${e(field.label)}条件">${glyph('scheme-delete','e654')}</button>`,
      });
    }
    const controls = `<select class="bip-input" data-change="advanced-logic" aria-label="与前一个条件的关系" ${index ? '' : 'hidden'}><option value="and"${logic === 'and' ? ' selected' : ''}>且</option><option value="or"${logic === 'or' ? ' selected' : ''}>或</option></select>`
      + `<select class="bip-input" data-change="advanced-field" aria-label="查询字段">${fields.map(item => `<option value="${e(item.key)}"${item.key === field.key ? ' selected' : ''}>${e(item.label)}</option>`).join('')}</select>`
      + `<select class="bip-input" data-change="advanced-operator" aria-label="条件">${list.map(([value, label]) => `<option value="${value}"${value === operator ? ' selected' : ''}>${label}</option>`).join('')}</select>`
      + valueMarkup(field, operator, condition, index)
      + `<button type="button" class="bip-button${useModal() ? ' bip-advanced-remove' : ''}" data-action="advanced-remove" aria-label="删除该条件">${useModal() ? UI.standardIcon('close') : '删除'}</button>`;
    return controls;
  };

  const addRow = (root, condition, index) => {
    const node = document.createElement('div');
    node.dataset.advancedRow = String(index);
    if (draftOf(root)) { node.dataset.conditionId = condition.id || freshConditionId(new Set([...draftOf(root).conditions.map(item=>item.id),...rowsOf(root).map(row=>row.dataset.conditionId)])); node.dataset.conditionOrigin = condition.origin || 'advanced'; }
    if (useModal()) node.className = 'bip-editor-conditionRow'+(condition?.visible===false?' bip-advanced-hidden':'');
    node.innerHTML = rowMarkup(index, condition);
    root.querySelector('[data-advanced-rows]').append(node);
    UI.mount(node);
    if (draftOf(root)) node.querySelectorAll('[data-ui="date-range"]').forEach(range => { range.onDraftChange = () => UI.businessQuery.syncAdvanced(root); });
    return node;
  };
  const render = (root, conditions, {useDefaults=true}={}) => {
    if (!UI.advancedFields().length) return;
    root.querySelector('[data-advanced-rows]').replaceChildren();
    const defaults = useModal() ? (UI.model.queryFields || []).map(field => ({ field: field.key,...(field.type==='dateRange'?{operator:'between'}:{}) })) : [{}];
    (conditions.length ? conditions : useDefaults ? defaults : []).forEach((condition, index) => addRow(root, condition, index));
    syncCandidates(root);
    if (draftOf(root) && !root.hidden) UI.businessQuery.syncAdvanced(root);
  };
  const syncCandidates = root => {
    const selected = new Set(rowsOf(root).map(row => row.querySelector('[data-change="advanced-field"]')?.value));
    root.querySelectorAll('[data-action="advanced-add-field"]').forEach(button => {
      const active = !draftOf(root) && selected.has(button.dataset.field);
      button.classList.toggle('bip-editor-candidateItemMuted', active);
      button.disabled=active;
      button.setAttribute('aria-label', `${button.dataset.label}${active ? '，已选' : '，添加条件'}`);
      button.querySelector('[data-query-chosen]')?.remove();
      if(active)button.insertAdjacentHTML('beforeend','<i class="bip-glyph" data-query-chosen aria-hidden="true">&#xe658;</i>');
    });
  };
  const readRows = root => rowsOf(root).map(node => ({
    ...(draftOf(root) ? {id:node.dataset.conditionId,origin:node.dataset.conditionOrigin,valueChange:node.querySelector('[data-query-value-change]')?.checked === true} : {}),
    logic: node.querySelector('[data-change="advanced-logic"]')?.value || 'and',
    field: node.querySelector('[data-change="advanced-field"]')?.value || '',
    operator: node.querySelector('[data-change="advanced-operator"]')?.value || '',
    value: readCondition(node).value,
    value2: normalizeDate(node,node.querySelector('[data-advanced-value2]')?.value ?? ''),
    ...(node.classList?.contains('bip-advanced-hidden')?{visible:false}:{}),
  }));
  function normalizeDate(node,value){const field=UI.advancedFields().find(item=>item.key===node.querySelector('[data-change="advanced-field"]')?.value);return field&&UI.advancedKind(field)==='date'?String(value).replaceAll('/','-'):value;}
  const focusRow = (root, index) => {
    const field = root.querySelectorAll('[data-advanced-row]')[index]?.querySelector('[data-change="advanced-field"]');
    (root.querySelectorAll('[data-advanced-row]')[index]?.querySelector('.bip-editor-operatorSelect .bip-form-select-trigger')||field)?.focus();
  };
  const summary = (root, count) => { root.querySelector('[data-advanced-summary]').textContent = count ? `已应用 ${count} 个条件` : ''; };

  // Basic and advanced conditions are validated before either applied query is
  // changed. The search form commits both together and renders the table once.
  UI.prepareAdvancedQuery = form => {
    const root=form.closest('[data-search-region]')?.querySelector('[data-advanced-panel]');
    if(!root||root.hidden&&!pendingAdvanced.has(root))return undefined;
    const conditions=normalizeConditions((root.hidden?pendingAdvanced.get(root):readRows(root)).filter(UI.advancedUsable));
    if(!conditions){UI.message('高级查询条件无效，请检查参照、日期或区间后查询','warning');return false;}
    return {root,conditions};
  };
  UI.commitAdvancedQuery = prepared => {
    if(!prepared)return;
    const {root,conditions}=prepared;pendingAdvanced.delete(root);summary(root,conditions.length);
    for(const trigger of root.closest('[data-search-region]').querySelectorAll('[data-action="advanced-search"]'))trigger.toggleAttribute('data-advanced-active',Boolean(conditions.length));
  };
  function refresh(root) {
    if(!tableOf(root))return false;
    const form=root.closest('[data-search-region]')?.querySelector('form');
    if(!form)return false;
    return UI.search.apply(form)!==false;
  }
  UI.resetAdvanced = () => {
    for (const table of UI.tables.values()) table.advanced = [];
    for (const root of document.querySelectorAll('[data-advanced-panel]')) { pendingAdvanced.delete(root); if (root.querySelector('[data-advanced-rows]')) { render(root, []); summary(root, 0); } }
    for (const trigger of document.querySelectorAll('[data-action="advanced-search"]')) trigger.removeAttribute('data-advanced-active');
    document.querySelectorAll('[data-search-region] form').forEach(root => UI.syncAdvancedSelected?.(root));
  };

  function renderSchemeBar(root){
    const bar=root.querySelector('[data-advanced-schemes]');if(!bar)return;
    const schemes=UI.getSchemes?.()||UI.model.schemes||[],active=UI.activeScheme||'default';
    bar.innerHTML=`<span>查询方案</span>${schemes.map(scheme=>`<button type="button" class="bip-button" data-action="advanced-scheme" data-id="${e(scheme.id)}" aria-pressed="${scheme.id===active}">${e(scheme.name)}</button>`).join('')}<button type="button" class="bip-button bip-advanced-schemes-more" data-action="advanced-schemes-more" aria-label="更多查询方案">${glyph('date-caret','e637')}</button>`;
  }
  function bindDraftScheme(root,scheme){
    const state={baseline:{id:scheme?.id||UI.activeScheme||'default',snapshot:JSON.stringify(scheme||null)},autoQuery:UI.model.businessProduction?scheme?.autoQuery===true:scheme?.autoQuery!==false,defaultScheme:(UI.getDefaultBusinessScheme?.()?.id||'default')===(scheme?.id||'default')};
    draftSettings.set(root,state);UI.advancedSchemeBaseline={...state.baseline};return state;
  }
  function syncSchemeSettings(root){
    const active=UI.activeScheme||'default';
    let state=draftSettings.get(root);
    if(!state||state.baseline.id!==active)state=bindDraftScheme(root,UI.getSchemes?.().find(item=>item.id===active));
    UI.advancedSchemeBaseline={...state.baseline};
    const auto=root.querySelector('[data-advanced-auto-query]');if(auto)auto.checked=state.autoQuery;
    const selected=root.querySelector('[data-advanced-default-scheme]');if(selected)selected.checked=state.defaultScheme;
    renderSchemeBar(root);
  }
  function selectScheme(root,id){
    const scheme=UI.getSchemes?.().find(item=>item.id===id);if(!scheme)return;
    if(!UI.setAdvancedConditions(scheme.advancedConditions||[],{apply:false,scheme}))return;
    const form=root.closest('[data-search-region]')?.querySelector('form');if(form && !UI.businessQuery?.owns(form))UI.search.setValues(form,scheme.values);
    UI.activeScheme=scheme.id;UI.write(`active-scheme:${UI.model.key}`,scheme.id);UI.renderSchemes?.();syncSchemeSettings(root);
    if((UI.model.businessProduction?scheme.autoQuery===true:scheme.autoQuery!==false)&&form)UI.search.apply(form);
  }

  // Built on first use rather than only at mount, so the panel works in hosts that
  // re-render the search region without replaying UI.mount().
  const build = root => {
    if (root.querySelector('[data-advanced-rows]')) return root;
    if (useModal()) {
      const candidates = UI.advancedFields().map(field => UI.advancedQueryCandidate({label:field.label,attributes:`data-action="advanced-add-field" data-field="${e(field.key)}" data-label="${e(field.label)}" data-candidate-label="${e(field.label)}"`})).join('');
      const dialog = UI.createAdvancedQueryShell({
        business: true, titleId: 'advanced-search-title', closeAction: 'advanced-dismiss', closeLabel: '关闭高级查询', closeClass: 'yd-icon-button',
        side: `<div class="bip-editor-sideHeader"><span>候选条件</span><button type="button" class="bip-button bip-borderless bip-editor-search-icon" aria-label="搜索候选条件" data-editor-search-toggle>${glyph('search','e603')}</button></div><input class="bip-input bip-editor-candidateSearch" placeholder="请输入关键字" aria-label="候选条件关键字" hidden><div class="bip-editor-candidateList">${candidates}</div>`,
        main: `<div class="bip-advanced-schemes" data-advanced-schemes></div><div class="bip-editor-metaBar"><span data-advanced-summary hidden></span><label class="bip-advanced-auto-query" title="切换或重新打开方案时自动执行查询"><input type="checkbox" class="bip-check" data-advanced-auto-query><span>自动查询</span></label><label class="bip-advanced-default-scheme"><input type="checkbox" class="bip-check" data-advanced-default-scheme><span>设为默认方案</span></label></div><div class="bip-editor-conditionCanvas" data-advanced-rows></div>`,
        footer: UI.advancedQueryFooter({save:'advanced-save',saveAs:'advanced-save-as',query:'advanced-apply'}),
      });
      if (draftOf(root)) dialog.dataset.sharedQuery = 'true';
      root.replaceChildren(dialog);
      renderSchemeBar(root);
      UI.bindAdvancedQuerySearch(dialog);
      for (const event of ['input','change']) dialog.addEventListener(event, event => {
        if (dialog.open && draftOf(root) && event.target.closest('[data-advanced-row]') && !event.target.matches('[data-change="advanced-operator"],[data-change="advanced-field"]')) UI.businessQuery.syncAdvanced(root);
      });
      UI.bindAdvancedQueryReorder(dialog,{rowSelector:'[data-advanced-row]',onMove:()=>render(root,readRows(root),{useDefaults:false})});
      dialog.querySelectorAll('[data-action="advanced-save"],[data-action="advanced-save-as"]').forEach(button=>button.addEventListener('click',()=>{
        const conditions=normalizeConditions(UI.readAdvancedDraft());
        if(!conditions)return UI.message('高级查询条件无效，请检查参照、日期或区间后保存','warning');
        UI.saveAdvancedScheme?.({conditions,autoQuery:dialog.querySelector('[data-advanced-auto-query]').checked,
          defaultScheme:dialog.querySelector('[data-advanced-default-scheme]').checked,saveAs:button.dataset.action==='advanced-save-as',
          onSaved:()=>dialog.close('saved')});
      }));
      dialog.addEventListener('close',()=>{
        const handled = UI.businessQuery.close(root,dialog.returnValue);
        if(!handled&&dialog.returnValue!=='applied'&&dialog.returnValue!=='saved')pendingAdvanced.set(root,readRows(root));
        const state=draftSettings.get(root);if(!handled&&state&&dialog.returnValue!=='saved'){state.autoQuery=dialog.querySelector('[data-advanced-auto-query]').checked;state.defaultScheme=dialog.querySelector('[data-advanced-default-scheme]').checked;}
        root.hidden=true;root.closest('[data-search-region]')?.querySelector('[data-action="advanced-search"]')?.setAttribute('aria-expanded','false');
      });
    } else root.innerHTML = `<header><h2>高级条件</h2><span data-advanced-hint>条件自上而下依次组合，留空的条件不参与查询</span><span data-advanced-summary></span></header><div data-advanced-rows></div><footer><button type="button" class="bip-button" data-action="advanced-add">添加条件</button><button type="button" class="bip-button bip-primary" data-action="advanced-apply">查询</button><button type="button" class="bip-button" data-action="advanced-clear">清空条件</button></footer>`;
    if (UI.advancedFields().length) render(root, []);
    else { root.querySelector('[data-advanced-rows]').innerHTML = '<p>当前列表没有可参与高级查询的字段。</p>'; root.querySelector('footer').hidden = true; }
    return root;
  };
  UI.register('advanced-search', build);

  UI.readAdvancedDraft = () => {
    const root = document.querySelector('[data-advanced-panel]');
    if (!root) return [];
    if (draftOf(root)) return UI.businessQuery.conditions(businessForm(root)).filter(UI.advancedUsable);
    if (root.querySelector('[data-advanced-rows]') && !root.hidden) return readRows(root).filter(UI.advancedUsable);
    return (pendingAdvanced.get(root) || tableOf(root)?.advanced || []).filter(UI.advancedUsable);
  };
  function normalizeConditions(conditions) {
    const fields = UI.advancedFields();
    const normalized = [];
    const valid = Array.isArray(conditions) && conditions.every(condition => {
      const field = fields.find(item => item.key === condition?.field);
      if (!field || !(UI.advancedOperators[UI.advancedKind(field)] || []).some(([operator]) => operator === condition.operator) || !UI.advancedUsable(condition)) return false;
      if (condition.logic != null && condition.logic !== '' && !['and', 'or'].includes(condition.logic)) return false;
      if (condition.visible != null && typeof condition.visible !== 'boolean') return false;
      const kind = UI.advancedKind(field);
      let value = kind === 'reference' || kind === 'options' && Array.isArray(condition.value) ? condition.value : String(condition.value ?? '');
      const value2 = String(condition.value2 ?? '');
      if (condition.operator !== 'between' && (!String(value ?? '') || value2)) return false;
      if (kind === 'reference' && UI.documentReference.validate(field, value, value)) return false;
      if (kind === 'number' || kind === 'date') {
        const input = document.createElement('input');
        input.type = kind;
        input.step = 'any';
        for (const candidate of [value, value2].filter(Boolean)) {
          input.value = candidate;
          if (input.value !== candidate || !input.validity.valid || (kind === 'number' && !Number.isFinite(Number(candidate)))) return false;
        }
      }
      if (condition.operator === 'between' && value && value2 && (kind === 'number' ? Number(value)>Number(value2) : kind === 'date' && value>value2)) return false;
      if (kind === 'options') {
        const options = field.options || [];
        const selected = Array.isArray(value) ? value : [value], resolved = [];
        for (const candidate of selected) {
          const matchingValues = options.filter(option => UI.optionValue(option) === candidate);
          const matchingLabels = options.filter(option => UI.optionLabel(option) === candidate);
          const matches = matchingValues.length ? matchingValues : matchingLabels;
          if (matches.length !== 1) return false;
          resolved.push(UI.optionValue(matches[0]));
        }
        value = Array.isArray(value) ? resolved : resolved[0];
      }
      normalized.push({ logic: condition.logic === 'or' ? 'or' : 'and', field: condition.field, operator: condition.operator, value: Array.isArray(value) ? [...value] : value, value2, ...(condition.visible===false?{visible:false}:{}) });
      return true;
    });
    return valid ? normalized : null;
  }

  // A standard business list has one editable query draft. Basic and advanced
  // views edit that draft; the table receives an independently validated copy.
  const businessDrafts = new WeakMap();
  let conditionSequence = 0;
  const cloneDraft = value => structuredClone(value);
  const freshConditionId = used => { let id; do { id = 'condition:' + (++conditionSequence); } while (used.has(id)); return id; };
  const businessForm = root => root?.matches?.('form[data-ui="searchform"]') ? root : root?.closest?.('[data-search-region]')?.querySelector('form[data-ui="searchform"]');
  const draftOf = root => businessDrafts.get(businessForm(root));
  const defaultOperator = field => field.type === 'dateRange' ? 'between' : (UI.advancedOperators[UI.advancedKind(field)] || UI.advancedOperators.text)[0][0];
  const baseDraft = (values = {}) => (UI.model.queryFields || []).map(field => ({
    id:'basic:' + field.key, origin:'basic', logic:'and', field:field.key, operator:defaultOperator(field),
    value:field.type === 'dateRange' ? (values[field.key + ':from'] ?? values[field.key]?.[0] ?? '') : cloneDraft(values[field.key] ?? (field.options && field.control !== 'reference' ? [] : field.reference?.multiple ? [] : '')),
    value2:field.type === 'dateRange' ? (values[field.key + ':to'] ?? values[field.key]?.[1] ?? '') : '', valueChange:false,
  }));
  function identifyDraft(conditions) {
    const seen = new Set(), reserved = new Set(conditions.map(condition=>condition.id).filter(id=>typeof id==='string' && id));
    return conditions.map(condition => {
      let id = typeof condition.id === 'string' && condition.id ? condition.id : freshConditionId(reserved);
      if (seen.has(id)) id = freshConditionId(reserved);
      seen.add(id); reserved.add(id);
      return {...cloneDraft(condition),id,origin:condition.origin === 'basic' ? 'basic' : 'advanced',valueChange:condition.valueChange === true};
    });
  }
  function readCondition(node, seed = {}) {
    const input = node.querySelector('[data-advanced-value]'), options = node.querySelector('[data-query-options]');
    let value = options ? [...options.querySelectorAll('input:checked')].map(input => input.value)
      : input?.hasAttribute('data-query-reference') ? UI.queryReference.read(input)
      : input?.value ?? '';
    const field = UI.advancedFields().find(field => field.key === (node.querySelector('[data-change="advanced-field"]')?.value || seed.field));
    if (field && UI.advancedKind(field) === 'date') value = String(value).replaceAll('/','-');
    return {...seed,value,value2:String(node.querySelector('[data-advanced-value2]')?.value ?? '').replaceAll('/','-')};
  }
  function mainDraftMarkup(condition, index) {
    const field = UI.advancedFields().find(field => field.key === condition.field);
    if (!field) return '';
    const name = condition.origin === 'basic' ? field.key : condition.id;
    let markup = valueMarkup(field,condition.operator,condition,index).replace('data-advanced-value','name="' + e(name) + '" data-advanced-value');
    if (UI.advancedKind(field) !== 'reference' && UI.advancedKind(field) !== 'options') {
      markup = markup.replace('aria-label="条件值"','aria-label="' + e(field.label) + '"');
      if (UI.advancedKind(field) === 'text') markup = markup.replace('type="text"','type="text" placeholder="' + e(field.placeholder || '请输入' + field.label) + '"');
    }
    if (field.type === 'dateRange' && condition.operator === 'between') {
      markup = '<div class="bip-date-range" data-ui="date-range" data-date-draft="true"><div class="bip-date-inputs">'
        + '<input name="' + e(name) + ':from" data-advanced-value aria-label="' + e(field.label) + '开始日期" placeholder="开始" value="' + e(condition.value || '') + '"><span>~</span>'
        + '<input name="' + e(name) + ':to" data-advanced-value2 aria-label="' + e(field.label) + '结束日期" placeholder="结束" value="' + e(condition.value2 || '') + '"></div>'
        + '<button type="button" class="bip-button bip-borderless" data-action="advanced-date-open" aria-label="选择' + e(field.label) + '日期范围">' + glyph('calendar','e646') + '</button></div>';
    }
    const operator = (UI.advancedOperators[UI.advancedKind(field)] || []).find(([key]) => key === condition.operator)?.[1] || '';
    const hint = condition.operator !== defaultOperator(field) ? '（' + operator + '）' : '';
    return '<div class="bip-query-field" data-business-query-field="' + e(field.key) + '" data-query-condition-id="' + e(condition.id) + '" data-advanced-row>'
      + '<span title="' + e(field.label + hint) + '">' + e(field.label + hint) + '</span>'
      + '<input type="hidden" data-change="advanced-field" value="' + e(condition.field) + '">' + markup + '</div>';
  }
  function renderMainDraft(state) {
    const fields = state.form.querySelector('.bip-query-fields');
    fields.innerHTML = state.conditions.filter(condition => condition.visible !== false).map(mainDraftMarkup).join('');
    UI.mount(fields);
    fields.querySelectorAll('[data-ui="date-range"]').forEach(node => { node.onDraftChange = () => captureMainDraft(state,node); });
    UI.layoutBusinessQuery?.(state.form);
  }
  function captureMainDraft(state, target) {
    const row = target?.closest?.('[data-query-condition-id]');
    if (!row) return;
    const index = state.conditions.findIndex(condition => condition.id === row.dataset.queryConditionId);
    if (index >= 0) state.conditions[index] = readCondition(row,state.conditions[index]);
  }
  function scheduleValueQuery(state, target) {
    const row = target?.closest?.('[data-query-condition-id]');
    if (!row) return;
    setTimeout(() => {
      if (!row.isConnected || row.contains(document.activeElement)) return;
      captureMainDraft(state,row);
      const condition = state.conditions.find(condition => condition.id === row.dataset.queryConditionId);
      const signature = JSON.stringify([condition?.value,condition?.value2]);
      if (condition?.valueChange && state.blurValues.get(condition.id) !== signature) {
        if (UI.businessQuery.apply(state.form)) state.blurValues.set(condition.id,signature);
      }
    },0);
  }
  function applyBusinessDraft(form) {
    const state = draftOf(form), table = UI.tables.get(form.dataset.target);
    if (!state || !table) return false;
    form.querySelectorAll('[data-query-condition-id]').forEach(row => captureMainDraft(state,row));
    const conditions = normalizeConditions(state.conditions.filter(UI.advancedUsable));
    if (!conditions) { UI.message('查询条件无效，请检查参照、日期或区间；保留上次查询结果','warning'); return false; }
    table.query = {}; table.advanced = conditions; table.page = 1;
    UI.resetNativeList?.(table); table.render();
    state.applied = cloneDraft(state.conditions);
    state.blurValues = new Map(state.conditions.map(condition => [condition.id,JSON.stringify([condition.value,condition.value2])]));
    form.basicFilterTags = []; form.filterTags = [];
    form.querySelector('[data-selected-filters]').innerHTML = '<span class="bip-selected-empty">空</span>';
    UI.syncAdvancedSelected?.(form);
    const root = panelOf(form);
    if (root?.querySelector('[data-advanced-summary]')) { pendingAdvanced.delete(root); summary(root,conditions.length); }
    root?.closest('[data-search-region]')?.querySelectorAll('[data-action="advanced-search"]').forEach(trigger => trigger.toggleAttribute('data-advanced-active',conditions.length > 0));
    return true;
  }
  UI.businessQuery = {
    owns:form => businessDrafts.has(form),
    mount(form) {
      if (!UI.model.businessProduction || (UI.model.templateKey || UI.model.key) !== 'StandardListTinperTemplate' || !form.querySelector('.bip-query-fields')) return false;
      if (businessDrafts.has(form)) return true;
      const state = {form,conditions:baseDraft(UI.model.defaults),applied:[],blurValues:new Map()};
      businessDrafts.set(form,state); renderMainDraft(state);
      form.addEventListener('input',event => captureMainDraft(state,event.target));
      form.addEventListener('change',event => { captureMainDraft(state,event.target); scheduleValueQuery(state,event.target); });
      form.addEventListener('focusout',event => scheduleValueQuery(state,event.target));
      form.addEventListener('focusin',event => {
        const row = event.target.closest('[data-query-condition-id]');
        const condition = row && state.conditions.find(condition => condition.id === row.dataset.queryConditionId);
        if (condition && !state.blurValues.has(condition.id)) state.blurValues.set(condition.id,JSON.stringify([condition.value,condition.value2]));
      });
      const table = UI.tables.get(form.dataset.target);
      table.query = {}; table.advanced = []; table.page = 1; UI.resetNativeList?.(table); table.render();
      state.blurValues = new Map(state.conditions.map(condition=>[condition.id,JSON.stringify([condition.value,condition.value2])]));
      form.basicFilterTags=[]; form.querySelector('[data-selected-filters]').innerHTML='<span class="bip-selected-empty">空</span>';
      return true;
    },
    values(form) {
      const state = draftOf(form), result = {};
      form.querySelectorAll('[data-query-condition-id]').forEach(row => captureMainDraft(state,row));
      for (const condition of state.conditions.filter(item => item.origin === 'basic')) {
        if (condition.operator === 'between') { result[condition.field + ':from'] = condition.value; result[condition.field + ':to'] = condition.value2; }
        else result[condition.field] = cloneDraft(condition.value);
      }
      return result;
    },
    setValues(form,values = {}) {
      const state = draftOf(form), replacement = new Map(baseDraft(values).map(condition => [condition.field,condition]));
      state.conditions = state.conditions.map(condition => condition.origin === 'basic' && replacement.has(condition.field) ? {...condition,value:replacement.get(condition.field).value,value2:replacement.get(condition.field).value2} : condition);
      renderMainDraft(state);
    },
    apply:applyBusinessDraft,
    snapshot(form) { return cloneDraft(draftOf(form).conditions); },
    load(form,conditions,scheme) {
      const state = draftOf(form);
      const next = scheme?.queryDraft ?? [...baseDraft(scheme?.values ?? UI.model.defaults),...conditions.map(condition => ({...condition,origin:'advanced'}))];
      if (!Array.isArray(next) || next.length > 100 || next.some(condition => !condition || !UI.advancedFields().some(field => field.key === condition.field && UI.advancedOperators[UI.advancedKind(field)].some(([operator]) => operator === condition.operator)) || condition.valueChange != null && typeof condition.valueChange !== 'boolean' || condition.visible != null && typeof condition.visible !== 'boolean') || !normalizeConditions(next.filter(UI.advancedUsable))) {
        UI.message('方案条件已不适用于当前字段，请重新设置后再查询','warning'); return false;
      }
      state.conditions = identifyDraft(next); state.blurValues = new Map(state.conditions.map(condition => [condition.id,JSON.stringify([condition.value,condition.value2])])); renderMainDraft(state); return true;
    },
    syncAdvanced(root,conditions = readRows(root)) {
      const state = draftOf(root); if (!state) return;
      state.conditions = identifyDraft(conditions); renderMainDraft(state);
    },
    open(root) {
      const state = draftOf(root); if (!state) return;
      state.form.querySelectorAll('[data-query-condition-id]').forEach(row => captureMainDraft(state,row));
      const table = tableOf(root);
      state.modalSnapshot = {conditions:cloneDraft(state.conditions),applied:cloneDraft(state.applied),blurValues:[...state.blurValues],activeScheme:UI.activeScheme,settings:cloneDraft(draftSettings.get(root) || null),query:cloneDraft(table.query),advanced:cloneDraft(table.advanced || []),page:table.page};
      render(root,state.conditions,{useDefaults:false});
    },
    close(root,reason) {
      const state = draftOf(root); if (!state) return false;
      const before = state.modalSnapshot;
      if (before && reason !== 'applied' && reason !== 'saved') {
        state.conditions = before.conditions; state.applied = before.applied; state.blurValues = new Map(before.blurValues); UI.activeScheme = before.activeScheme;
        if (before.settings) draftSettings.set(root,before.settings);
        UI.write('active-scheme:' + UI.model.key,UI.activeScheme || 'default'); UI.renderSchemes?.();
        const table = tableOf(root);
        if (table.page !== before.page || JSON.stringify(table.query) !== JSON.stringify(before.query) || JSON.stringify(table.advanced) !== JSON.stringify(before.advanced)) {
          table.query = before.query; table.advanced = before.advanced; table.page = before.page; UI.resetNativeList?.(table); table.render(); UI.syncAdvancedSelected?.(state.form);
        }
        renderMainDraft(state);
      }
      state.modalSnapshot = null; return true;
    },
    reset(form,values = {}) { const state = draftOf(form); state.conditions = baseDraft(values); renderMainDraft(state); return applyBusinessDraft(form); },
    resetScheme(form) { const scheme=UI.getSchemes().find(item=>item.id===(UI.activeScheme||'default')); return scheme ? UI.businessQuery.load(form,scheme.advancedConditions||[],scheme) && applyBusinessDraft(form) : UI.businessQuery.reset(form,UI.model.defaults||{}); },
    conditions:form => cloneDraft(draftOf(form).conditions),
  };

  UI.setAdvancedConditions = (conditions, { apply = false, scheme } = {}) => {
    const root = document.querySelector('[data-advanced-panel]');
    if (!root) return true;
    const normalized = normalizeConditions(conditions);
    if (!normalized) {
      UI.message('方案中的高级条件已不适用于当前字段，请重新设置后再查询', 'warning');
      return false;
    }
    const form = businessForm(root);
    if (UI.businessQuery.owns(form) && !UI.businessQuery.load(form,normalized,scheme)) return false;
    build(root);
    render(root, UI.businessQuery.owns(form) ? UI.businessQuery.conditions(form) : normalized,{useDefaults:false});
    pendingAdvanced.set(root, normalized);
    if(scheme)bindDraftScheme(root,scheme);
    if (apply) return refresh(root);
    return true;
  };
  UI.applyPendingAdvanced = () => {
    const root = document.querySelector('[data-advanced-panel]');
    return root && pendingAdvanced.has(root) ? refresh(root) : true;
  };

  UI.on('advanced-search', target => {
    if (!UI.model.businessProduction && UI.data?.schemeEditor?.ADVANCED_FILTER && UI.openSchemeEditor) {
      const schemes=UI.getSchemes(),scheme=schemes.find(item=>item.id===(UI.activeScheme||'default'))||schemes[0];
      return UI.openSchemeEditor(scheme,'advanced');
    }
    const root = panelOf(target);
    if (!root) return;
    build(root);
    if (useModal()) {
      if (!root.hidden) { root.querySelector('dialog').close(); return; }
      if (draftOf(root)) UI.businessQuery.open(root);
      else render(root, pendingAdvanced.has(root) ? pendingAdvanced.get(root) : tableOf(root)?.advanced || [],{useDefaults:!pendingAdvanced.has(root)});
      syncSchemeSettings(root);
      root.hidden = false;
      root.querySelector('dialog').returnValue='';
      root.querySelector('dialog').showModal();
      UI.placeDialog(root.querySelector('dialog'));
      root.querySelector('dialog').style.top='var(--yd-scheme-editor-top)';
      target.setAttribute('aria-expanded', 'true');
      focusRow(root, 0);
      return;
    }
    root.hidden = !root.hidden;
    target.setAttribute('aria-expanded', String(!root.hidden));
    if (!root.hidden) focusRow(root, 0);
  });
  UI.on('advanced-add', target => { const root = panelOf(target); addRow(root, {}, rowsOf(root).length); syncCandidates(root); if (draftOf(root)) UI.businessQuery.syncAdvanced(root); focusRow(root, rowsOf(root).length - 1); });
  UI.on('advanced-add-field', target => { const root = panelOf(target),existing=rowsOf(root).findIndex(row=>row.querySelector('[data-change="advanced-field"]')?.value===target.dataset.field);if(existing>=0&&!draftOf(root))return focusRow(root,existing);const field=UI.advancedFields().find(item=>item.key===target.dataset.field);if(!field)return;addRow(root, { field: field.key,...(field.type==='dateRange'?{operator:'between'}:{}) }, rowsOf(root).length); syncCandidates(root); if (draftOf(root)) UI.businessQuery.syncAdvanced(root); focusRow(root, rowsOf(root).length - 1); });
  UI.on('advanced-scheme',target=>selectScheme(panelOf(target),target.dataset.id));
  UI.on('advanced-schemes-more',target=>{
    const root=panelOf(target),content=document.createElement('div');content.className='bip-advanced-scheme-menu';
    content.innerHTML=(UI.getSchemes?.()||[]).map(scheme=>`<button type="button" class="bip-button" data-advanced-choice="${e(scheme.id)}">${e(scheme.name)}</button>`).join('');
    const pop=UI.popover(target,content,{width:180,placement:'bottomRight',label:'查询方案'});
    content.addEventListener('click',event=>{const item=event.target.closest('[data-advanced-choice]');if(item){selectScheme(root,item.dataset.advancedChoice);pop.close();}});
  });
  UI.on('advanced-date-open',target=>UI.openDateRange(target.closest('[data-ui="date-range"]')));
  UI.on('advanced-visibility',target=>{const row=target.closest('[data-advanced-row]');row.classList.toggle('bip-advanced-hidden');target.setAttribute('aria-pressed',String(!row.classList.contains('bip-advanced-hidden'))); if (draftOf(panelOf(target))) UI.businessQuery.syncAdvanced(panelOf(target));});
  UI.on('advanced-dismiss', target => target.closest('dialog')?.close());
  UI.on('advanced-remove', target => {
    const root = panelOf(target), conditions = readRows(root), index = indexOf(root, target);
    conditions.splice(index, 1); render(root, conditions,{useDefaults:false}); focusRow(root, Math.max(0, index - 1));
  });
  function restoreChoice(target, previous, options) {
    target.value = previous;
    const label = options.find(([value]) => value === previous)?.[1];
    const labelNode = target.closest('[data-ui=select]')?.querySelector('.bip-form-select-label');
    if (labelNode && label != null) labelNode.textContent = label;
  }
  UI.on('advanced-field', target => {
    const root = panelOf(target), conditions = readRows(root), index = indexOf(root, target);
    const next = target.value, previous = target.dataset.advancedPrevious;
    if (previous != null && previous === next) return;
    const apply = () => { conditions[index] = { logic: conditions[index].logic, field: next }; render(root, conditions); focusRow(root, index); };
    if (useModal() && previous != null && previous !== next && UI.advancedUsable(conditions[index])) {
      restoreChoice(target, previous, UI.advancedFields().map(field => [field.key, field.label]));
      return UI.confirm('切换查询字段', '切换字段会清除当前条件值，确定继续？', apply);
    }
    apply();
  });
  UI.on('advanced-operator', target => {
    const root = panelOf(target), conditions = readRows(root), index = indexOf(root, target), current = conditions[index];
    const next = target.value, previous = target.dataset.advancedPrevious;
    const apply = () => { conditions[index] = { ...current, operator: next, value: current.value || current.value2 || '', value2: next === 'between' ? current.value2 : '' }; render(root, conditions); focusRow(root, index); };
    if (useModal() && previous === 'between' && next !== 'between' && current.value && current.value2) {
      const field = UI.advancedFields().find(item => item.key === current.field);
      restoreChoice(target, previous, UI.advancedOperators[UI.advancedKind(field)] || []);
      return UI.confirm('切换查询条件', '切换条件会清除区间结束值，确定继续？', apply);
    }
    apply();
  });
  UI.on('advanced-logic', target => { const root = panelOf(target), conditions = readRows(root); conditions[indexOf(root, target)].logic = target.value; });
  UI.on('advanced-apply', target => { const root=panelOf(target);if(!tableOf(root))return UI.message('高级查询需要当前页面存在列表', 'warning');if(refresh(root)&&useModal())target.closest('dialog')?.close('applied'); });
  UI.on('remove-advanced-filter', target => {
    const form = target.closest('form');
    if (UI.businessQuery.owns(form)) return UI.businessQuery.reset(form,{});
    const table = UI.tables.get(form?.dataset.target);
    UI.resetAdvanced();
    if (table) { table.page = 1; UI.resetNativeList?.(table); table.render(); }
  });
  UI.on('advanced-clear', target => { const root = panelOf(target); render(root, [],{useDefaults:false}); if (!refresh(root)) UI.message('高级查询需要当前页面存在列表', 'warning'); });
})(window.DeliveryUI);
