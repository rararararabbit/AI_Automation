(function (UI) {
  const schemeMode = () => Boolean(UI.model?.businessProduction || UI.model?.referenceFidelity);
  async function updateSchemeStore(update, isActive = () => true) {
    if (!navigator.locks?.request) throw new Error('当前浏览器不支持安全的并发保存，请在支持 Web Locks 的浏览器中重试');
    const key = `schemes:${UI.model.key}`;
    return navigator.locks.request(`bip-query-schemes:${UI.namespace}:${UI.model.key}`, async () => {
      if (!isActive()) return null;
      let raw;
      try { raw = localStorage.getItem(`${UI.namespace}:${key}`); }
      catch { throw new Error('无法读取查询方案，本次没有保存'); }
      let schemes;
      try { schemes = raw === null ? [] : JSON.parse(raw); }
      catch { throw new Error('查询方案数据已损坏，本次没有覆盖原数据'); }
      if (!Array.isArray(schemes) || schemes.some(item => !item || typeof item !== 'object' || typeof item.id !== 'string' || typeof item.name !== 'string' || !item.values || typeof item.values !== 'object' || Array.isArray(item.values))) {
        throw new Error('查询方案数据格式无效，本次没有覆盖原数据');
      }
      const result = update(schemes);
      if (!result || !isActive()) return null;
      if (!UI.write(key, result.schemes)) throw new Error('无法保存查询方案，请检查本地存储');
      return result;
    });
  }
  UI.getDefaultBusinessScheme = () => {
    const schemes = UI.getSchemes();
    const custom = schemes.filter(item => !(UI.model.schemes || []).some(base => base.id === item.id));
    const defaults = custom.filter(item => item.defaultScheme === true);
    return defaults.length === 1 ? defaults[0] : schemes.find(item => item.id === 'default') || schemes[0];
  };
  function activateSavedScheme(item) {
    UI.setAdvancedConditions?.(item.advancedConditions || [], { apply: false, scheme: item });
    UI.activeScheme = item.id;
    const remembered = UI.write(`active-scheme:${UI.model.key}`, item.id);
    UI.renderSchemes();
    UI.message(remembered ? '查询方案已保存' : '方案已保存，但无法记住当前方案', remembered ? 'success' : 'warning');
  }
  function showSchemeError(error) { UI.message(error?.message || '查询方案操作失败', 'warning'); }
  UI.removeBusinessScheme = scheme => {
    let busy = false;
    const dialog = UI.confirm('删除查询方案', `确定删除${scheme.name}？`, () => {
      if (busy) return false;
      busy = true;
      updateSchemeStore(schemes => {
        const current = schemes.find(item => item.id === scheme.id);
        if (!current || JSON.stringify(current) !== JSON.stringify(scheme)) throw new Error('方案已在其他页面更改，请刷新后重试');
        return { schemes: schemes.filter(item => item.id !== scheme.id) };
      }, () => dialog.open).then(result => {
        if (!result) return;
        const select = document.querySelector('[data-change="search-scheme"]');
        if (select) [...select.options].find(option => option.value === scheme.id)?.remove();
        if (UI.activeScheme === scheme.id) {
          UI.activeScheme = 'default';
          if (select) select.value = 'default';
          const remembered = UI.write(`active-scheme:${UI.model.key}`, 'default');
          UI.setAdvancedConditions?.([], { apply: false, scheme: UI.getSchemes().find(item=>item.id==='default') });
          const form = document.querySelector('[data-ui="searchform"]');
          UI.search.setValues(form, UI.model.defaults); UI.search.apply(form);
          if (!remembered) UI.message('方案已删除，但无法记住当前方案', 'warning');
        } else if (scheme.defaultScheme === true && !UI.write(`active-scheme:${UI.model.key}`, 'default')) {
          UI.message('方案已删除，但无法记住默认方案', 'warning');
        }
        UI.renderSchemes(); dialog.close('confirm');
      }).catch(showSchemeError).finally(() => { busy = false; });
      return false;
    });
  };
  window.addEventListener('storage', event => {
    if (event.key === `${UI.namespace}:schemes:${UI.model?.key}`) UI.renderSchemes?.();
  });
  // Retain the version the user selected; reading the latest store only at save
  // would allow a second window to be silently overwritten.
  document.addEventListener('click', event => {
    if (!schemeMode() || UI.model.templateKey !== 'ApiSupportPublish') return;
    const target = event.target.closest?.('[data-action=source-scheme]');
    if (!target) return;
    const scheme = UI.getSchemes().find(item => item.id === target.dataset.id);
    if (scheme) UI.advancedSchemeBaseline = { id: scheme.id, snapshot: JSON.stringify(scheme) };
  }, true);

  function openSharedEditor(mode) {
    const schemes = UI.getSchemes();
    const scheme = schemes.find(item => item.id === (UI.activeScheme || 'default')) || schemes[0];
    if (scheme) UI.openSchemeEditor(scheme, mode);
  }
  function saveNewScheme(target) {
    const root = target.closest('[data-search-region]');
    if(schemeMode())return UI.saveAdvancedScheme({conditions:UI.readAdvancedDraft?.() || [],autoQuery:!UI.model.businessProduction,saveAs:true});
    const input = document.createElement('input'); input.className = 'yd-input'; input.required = true; input.setAttribute('aria-label', '方案名称'); input.placeholder = '请输入方案名称';
    UI.dialog({ title: '保存查询方案', content: input, onConfirm() {
      const name = input.value.trim(); if (!name) { input.reportValidity(); return false; }
      const schemes = UI.read(`schemes:${UI.model.key}`, []);
      if ([...(UI.model.schemes || []), ...schemes].some(item => item.name === name)) { UI.message('方案名称已存在，请使用其他名称', 'warning'); return false; }
      const item = { id: `scheme-${Date.now()}`, name, values: UI.search.values(root.querySelector('form')) };
      schemes.push(item);
      if (!UI.write(`schemes:${UI.model.key}`, schemes)) { UI.message('浏览器禁止本地存储，无法保存方案', 'warning'); return false; }
      const select=root.querySelector('[data-change="search-scheme"]');
      if(select) select.add(new Option(name,item.id,true,true));
      else {
        const panel=root.querySelector('#list-schemes');
        if(!panel){UI.activeScheme=item.id;UI.renderSchemes();UI.message('查询方案已保存');return;}
        const button=document.createElement('button');button.className='bip-button';button.dataset.action='source-scheme';button.dataset.id=item.id;button.textContent=name;
        panel.append(button);
        root.querySelector('.bip-scheme').innerHTML=UI.escape(name)+`<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs['chevron-down']};</span>`;
      }
      UI.message('查询方案已保存');
    } });
  }
  // Save the editor's current conditions, including changes not yet applied to the table.
  UI.saveAdvancedScheme = ({ conditions = [], autoQuery = !UI.model?.businessProduction, saveAs = false, defaultScheme, onSaved }) => {
    const invalidRange = conditions.find(condition => {
      if (condition.operator !== 'between' || !condition.value || !condition.value2) return false;
      const field = UI.advancedFields?.().find(item => item.key === condition.field), kind = field && UI.advancedKind(field);
      return kind === 'number' ? Number(condition.value) > Number(condition.value2) : kind === 'date' && condition.value > condition.value2;
    });
    if (invalidRange) { UI.message('区间起始值不能大于结束值，请修改后保存', 'warning'); return Promise.resolve(null); }
    const form = document.querySelector('[data-ui="searchform"]');
    if (!form) return;
    const activeId = UI.activeScheme || 'default';
    const baseline = UI.advancedSchemeBaseline?.id === activeId
      ? UI.advancedSchemeBaseline.snapshot
      : JSON.stringify(UI.getSchemes().find(item => item.id === activeId) || null);
    const builtIn = (UI.model.schemes || []).some(item => item.id === activeId);
    const queryDraft = UI.businessQuery?.owns(form) ? UI.businessQuery.snapshot(form) : null;
    const snapshot = { values: queryDraft ? {} : UI.search.values(form), advancedConditions: conditions.map(condition => ({ ...condition })), autoQuery: Boolean(autoQuery), ...(queryDraft ? {queryDraft} : {}) };
    const persist = (name, isActive) => updateSchemeStore(schemes => {
      const current = schemes.find(item => item.id === activeId);
      const base = (UI.model.schemes || []).find(item => item.id === activeId);
      const latest = builtIn ? UI.resolveBusinessScheme(base, current) : current;
      if (!saveAs && (!latest || JSON.stringify(latest) !== baseline)) throw new Error('方案已在其他页面更改，请刷新后重试');
      if ([...(UI.model.schemes || []), ...schemes].some(item => item.name === name && (saveAs || item.id !== activeId))) throw new Error('方案名称已存在，请使用其他名称');
      const id = !saveAs ? activeId : `scheme-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const item = { id, name, ...snapshot };
      if (typeof defaultScheme === 'boolean') item.defaultScheme = defaultScheme;
      else if (!saveAs && current && Object.hasOwn(current, 'defaultScheme')) item.defaultScheme = current.defaultScheme;
      let next = !saveAs && current ? schemes.map(scheme => scheme.id === id ? item : scheme) : [...schemes, item];
      if (item.defaultScheme === true) next = next.map(scheme => scheme.id !== id && scheme.defaultScheme === true ? { ...scheme, defaultScheme: false } : scheme);
      if (next.filter(scheme => scheme.defaultScheme === true).length > 1) throw new Error('查询方案默认状态冲突，本次没有覆盖原数据');
      return { item, schemes: next };
    }, isActive);
    if (!saveAs) {
      const editor = document.querySelector('.bip-business-advanced-query[open],.bip-advanced-dialog[open]');
      return persist(UI.getSchemes().find(item => item.id === activeId)?.name || '', () => !editor || editor.open)
        .then(result => { if (result) { UI.advancedSchemeBaseline = { id: result.item.id, snapshot: JSON.stringify(result.item) }; activateSavedScheme(result.item); onSaved?.(result.item); } })
        .catch(showSchemeError);
    }
    const input = document.createElement('input');
    input.className = 'yd-input'; input.required = true;
    input.setAttribute('aria-label', '方案名称'); input.placeholder = '请输入方案名称';
    let busy = false;
    const editor = document.querySelector('.bip-business-advanced-query[open],.bip-advanced-dialog[open]');
    const dialog = UI.dialog({ title: '保存查询方案', content: input, onConfirm() {
      const name = input.value.trim();
      if (!name) { input.reportValidity(); return false; }
      if (busy) return false;
      busy = true;
      persist(name, () => dialog.open && (!editor || editor.open)).then(result => {
        if (!result) return;
        UI.advancedSchemeBaseline = { id: result.item.id, snapshot: JSON.stringify(result.item) };
        activateSavedScheme(result.item); dialog.close('confirm'); onSaved?.(result.item);
      }).catch(showSchemeError).finally(() => { busy = false; });
      return false;
    } });
  };
  document.addEventListener('DOMContentLoaded', () => setTimeout(() => {
    if (!schemeMode() || !UI.getSchemes) return;
    const id = UI.read(`active-scheme:${UI.model.key}`, null);
    const schemes = UI.getSchemes();
    const custom = schemes.filter(item => !(UI.model.schemes || []).some(base => base.id === item.id));
    const managedDefaults = custom.some(item => Object.hasOwn(item, 'defaultScheme'));
    const saved = UI.read(`schemes:${UI.model.key}`, []);
    const hasSavedDefault = Array.isArray(saved) && saved.some(item => item?.id === 'default' && Object.hasOwn(item, 'advancedConditions'));
    const scheme = managedDefaults ? UI.getDefaultBusinessScheme() : schemes.find(item => item.id === id) || (hasSavedDefault ? schemes.find(item => item.id === 'default') : UI.model.businessProduction ? UI.getDefaultBusinessScheme() : null);
    const form = document.querySelector('[data-ui="searchform"]');
    const baseline = scheme || schemes.find(item => item.id === 'default') || schemes[0];
    if (UI.model.templateKey === 'ApiSupportPublish' && baseline) UI.advancedSchemeBaseline = { id: baseline.id, snapshot: JSON.stringify(baseline) };
    if (!scheme || !form) return;
    if (UI.setAdvancedConditions?.(scheme.advancedConditions ?? [], { apply: false, scheme }) === false) return;
    if (!UI.businessQuery?.owns(form)) UI.search.setValues(form, scheme.values || {});
    UI.activeScheme = scheme.id;
    UI.renderSchemes();
    if (UI.model.businessProduction ? scheme.autoQuery === true : scheme.autoQuery !== false) UI.search.apply(form);
  }, 0), { once: true });
  UI.on('scheme-save', target => {
    if (schemeMode() && UI.model.templateKey === 'ApiSupportPublish') {
      const active = UI.getSchemes().find(item => item.id === (UI.activeScheme || 'default'));
      return UI.saveAdvancedScheme({ conditions: UI.readAdvancedDraft?.() || [], autoQuery: active?.autoQuery ?? false, saveAs: false });
    }
    if (UI.openSchemeSaveDialog) return UI.openSchemeSaveDialog('edit');
    if (!schemeMode() && UI.data?.schemeEditor && UI.openSchemeEditor) return openSharedEditor('edit');
    saveNewScheme(target);
  });
  UI.on('scheme-save-as', target => {
    if (UI.openSchemeSaveDialog) return UI.openSchemeSaveDialog('create');
    if (!schemeMode() && UI.data?.schemeEditor && UI.openSchemeEditor) return openSharedEditor('create');
    saveNewScheme(target);
  });
  UI.on('scheme-delete', target => {
    const select = target.closest('[data-search-region]').querySelector('[data-change="search-scheme"]');
    if (schemeMode()) {
      const scheme = UI.getSchemes().find(item => item.id === select.value);
      if (!scheme || (UI.model.schemes || []).some(item => item.id === scheme.id)) return UI.message('预设方案不能删除', 'warning');
      return UI.removeBusinessScheme(scheme);
    }
    if (!(UI.read(`schemes:${UI.model.key}`, [])).some(item => item.id === select.value)) return UI.message('预设方案不能删除', 'warning');
    UI.confirm('删除查询方案', '确定删除当前自定义方案？', () => {
      if (!UI.write(`schemes:${UI.model.key}`, UI.read(`schemes:${UI.model.key}`, []).filter(item => item.id !== select.value))) return false;
      select.selectedOptions[0].remove(); select.value = 'default'; select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
})(window.DeliveryUI);
