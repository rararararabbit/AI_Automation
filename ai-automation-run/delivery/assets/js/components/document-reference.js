(function (UI) {
  const optionValue = option => String(typeof option === 'object' ? option.value : option);
  const optionLabel = option => String(typeof option === 'object' ? option.label ?? option.value : option);
  const config = field => ({ kind: 'list', multiple: false, checkStrictly: false, checkedStrategy: 'child', pageSize: 20, ...field.reference });
  function flatten(options, parent = null, depth = 0, out = []) {
    for (const raw of options || []) {
      const option = typeof raw === 'object' ? raw : { value: raw, label: raw };
      const node = { value: optionValue(option), label: optionLabel(option), option, parent, depth, children: [] };
      out.push(node);
      flatten(option.children, node, depth + 1, out);
      if (parent) parent.children.push(node);
    }
    return out;
  }
  const keys = value => Array.isArray(value) ? value.map(String) : value == null || value === '' ? [] : [String(value)];
  function createState(field, value) {
    const settings = config(field), nodes = flatten(field.options), byId = new Map(nodes.map(node => [node.value, node]));
    const initial = keys(value), selected = new Set(initial), locked = new Set(initial.filter(id => byId.get(id)?.option.disabled));
    const cascade = settings.kind === 'tree' && settings.multiple && !settings.checkStrictly;
    const children = node => node.children.filter(child => !child.option.disabled);
    function visit(node, checked) {
      if (node.option.disabled) return;
      if (checked) selected.add(node.value); else selected.delete(node.value);
      for (const child of node.children) visit(child, checked);
    }
    function reconcile() {
      if (!cascade) return;
      for (const node of [...nodes].reverse()) {
        if (node.option.disabled) continue;
        const active = children(node);
        if (!active.length) continue;
        if (active.every(child => selected.has(child.value))) selected.add(node.value);
        else selected.delete(node.value);
      }
    }
    if (cascade) {
      for (const id of initial) { const node = byId.get(id); if (node && !node.option.disabled) visit(node, true); }
      reconcile();
    }
    function checked(id) { return selected.has(String(id)); }
    function mixed(id) {
      const node = byId.get(String(id));
      if (!cascade || !node || node.option.disabled || checked(id)) return false;
      return children(node).some(child => checked(child.value) || mixed(child.value));
    }
    function toggle(id, state) {
      id = String(id); const node = byId.get(id);
      if (!node || node.option.disabled) return false;
      const next = state == null ? !checked(id) : Boolean(state);
      if (!settings.multiple) {
        if (locked.size) return false;
        selected.clear();
        if (next) selected.add(id);
      } else if (cascade) visit(node, next);
      else if (next) selected.add(id); else selected.delete(id);
      reconcile(); return true;
    }
    function clear() {
      for (const id of selected) if (!locked.has(id)) selected.delete(id);
      reconcile();
    }
    function remove(id) {
      id = String(id); if (locked.has(id)) return false;
      if (!byId.has(id)) { selected.delete(id); return true; }
      return toggle(id, false);
    }
    function values() {
      let chosen = nodes.filter(node => selected.has(node.value));
      if (cascade && settings.checkedStrategy !== 'all') chosen = chosen.filter(node => {
        if (locked.has(node.value)) return true;
        if (settings.checkedStrategy === 'child') return !children(node).some(child => selected.has(child.value));
        let parent = node.parent;
        while (parent) {
          if (parent.option.disabled) break;
          if (selected.has(parent.value)) return false;
          parent = parent.parent;
        }
        return true;
      });
      return [...chosen.map(node => node.value), ...[...selected].filter(id => !byId.has(id))];
    }
    return { settings, nodes, byId, checked, mixed, toggle, clear, remove, values, locked };
  }
  // Only records already present in this page's dataset can supply a display name.
  // Duplicate identities are ambiguous even if both records happen to have the same name.
  function selfLabels(field, renderIndexes) {
    const identity = UI.model?.identity, key = field.reference?.selfLabel?.targetLabelKey;
    if (!key || !identity) return new Map();
    if (renderIndexes?.has(key)) return renderIndexes.get(key);
    const labels = new Map();
    for (const record of UI.records || []) {
      const id = record[identity], label = record[key];
      if (typeof id !== 'string' || !id.trim()) continue;
      labels.set(id, !labels.has(id) && typeof label === 'string' && label.trim() ? label : null);
    }
    renderIndexes?.set(key, labels);
    return labels;
  }
  function displayOptions(field) {
    const labels = selfLabels(field);
    return (field.options || []).map(option => {
      const value = optionValue(option), label = labels.get(value);
      return label == null ? option : typeof option === 'object' ? {...option, label} : {value, label};
    });
  }
  function display(field, value, renderIndexes) {
    if (field.reference?.selfLabel) {
      const label = selfLabels(field, renderIndexes).get(value);
      if (label != null) return label;
    }
    const byId = new Map(flatten(field.options).map(node => [node.value, node.label]));
    return keys(value).map(id => byId.get(id) ?? id).join('、');
  }
  function validate(field, value, original = value) {
    const settings = config(field), caption = field.label || field.key || '参照';
    if (settings.multiple ? !Array.isArray(value) || value.some(id => typeof id !== 'string' || id === '') : typeof value !== 'string') return caption + (settings.multiple ? '须保存编码数组' : '须保存单个编码');
    const chosen = keys(value), known = new Map(flatten(field.options).map(node => [node.value, node])), prior = new Set(keys(original));
    if (new Set(chosen).size !== chosen.length || chosen.some(id => !known.has(id))) return '请选择有效的' + caption;
    if (chosen.some(id => known.get(id).option.disabled && !prior.has(id))) return caption + '含不可新选的禁用项';
    if ([...prior].some(id => known.get(id)?.option.disabled && !chosen.includes(id))) return caption + '的禁用已选项须保留';
    return null;
  }
  function cell(option, key) {
    return ['value', 'label', 'code', 'alias'].includes(key) ? option[key] ?? (key === 'label' ? option.value : '') : option.data?.[key] ?? '';
  }
  function tableWindow(dialog) {
    // RefTable's Pro Modal enables maximize/drag/resize; NextUI keeps 100px/40px visible after drag.
    const header = dialog.querySelector('.yd-title'), close = dialog.querySelector('.yd-title .yd-icon-button');
    const maximize = document.createElement('button');
    maximize.type = 'button'; maximize.className = 'yd-icon-button bip-reference-maximize';
    maximize.setAttribute('data-reference-maximize', ''); header.insertBefore(maximize, close);
    const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
    const initial = viewport(), width = Math.min(800, initial.width), height = Math.min(560, initial.height);
    let rect = { left: Math.floor((initial.width - width) / 2), top: Math.min(100, Math.max(0, initial.height - 40)), width, height };
    let restored = null, operation = null, maximized = false;
    const handles = ['right', 'bottom', 'left', 'bottomRight', 'bottomLeft'].map(direction => {
      const handle = document.createElement('div'); handle.className = 'bip-reference-resize';
      handle.dataset.referenceResize = direction; handle.setAttribute('aria-hidden', 'true'); dialog.append(handle); return handle;
    });
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    function keepVisible(value) {
      const view = viewport(), width = Math.min(value.width, view.width), height = Math.min(value.height, view.height);
      return { width, height, left: clamp(value.left, 100 - width, Math.max(0, view.width - 100)), top: clamp(value.top, 0, Math.max(0, view.height - 40)) };
    }
    function paint() {
      const view = viewport(), shown = maximized ? { left: 0, top: 0, ...view } : rect;
      Object.assign(dialog.style, { position: 'fixed', left: shown.left + 'px', top: shown.top + 'px', right: 'auto', bottom: 'auto',
        width: shown.width + 'px', height: shown.height + 'px', margin: '0', transform: 'none', maxWidth: view.width + 'px', maxHeight: view.height + 'px' });
      dialog.dataset.referenceMaximized = String(maximized);
      maximize.setAttribute('aria-label', maximized ? '还原' : '最大化'); maximize.setAttribute('title', maximized ? '还原' : '最大化');
      maximize.setAttribute('aria-pressed', String(maximized));
      // Original uf-maxmize / uf-minimize in the existing tinpericon font, not the unrelated maximize token.
      maximize.innerHTML = '<span class="bip-glyph" aria-hidden="true">&#x' + (maximized ? 'e9da' : 'e9d9') + ';</span>';
      for (const handle of handles) handle.hidden = maximized;
    }
    function finish() {
      if (operation?.direction === 'drag') rect = keepVisible(rect);
      if (operation?.target.hasPointerCapture?.(operation.pointerId)) operation.target.releasePointerCapture(operation.pointerId);
      operation = null; delete dialog.dataset.referenceWindowActive;
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', finish); document.removeEventListener('pointercancel', finish);
      paint();
    }
    function move(event) {
      if (!operation || event.pointerId !== operation.pointerId) return;
      event.preventDefault();
      const { origin, direction } = operation, dx = event.clientX - operation.x, dy = event.clientY - operation.y;
      if (direction === 'drag') rect = { ...origin, left: origin.left + dx, top: origin.top + dy };
      else {
        const view = viewport(), west = direction.includes('Left') || direction === 'left', east = direction.includes('Right') || direction === 'right';
        const bottom = direction.startsWith('bottom'), right = origin.left + origin.width;
        const maxWidth = Math.max(200, Math.min(view.width, west ? right : view.width - origin.left));
        const width = west || east ? clamp(origin.width + (west ? -dx : dx), 200, maxWidth) : origin.width;
        const height = bottom ? clamp(origin.height + dy, 150, Math.max(150, view.height - origin.top)) : origin.height;
        rect = { left: west ? right - width : origin.left, top: origin.top, width, height };
      }
      paint();
    }
    function begin(event, direction, target) {
      if (maximized || (event.button != null && event.button !== 0) || operation) return;
      event.preventDefault(); event.stopPropagation?.();
      operation = { direction, target, pointerId: event.pointerId, x: event.clientX, y: event.clientY, origin: { ...rect } };
      dialog.dataset.referenceWindowActive = direction; target.setPointerCapture?.(event.pointerId);
      document.addEventListener('pointermove', move); document.addEventListener('pointerup', finish); document.addEventListener('pointercancel', finish);
    }
    header.addEventListener('pointerdown', event => { if (!event.target.closest('button')) begin(event, 'drag', header); });
    for (const handle of handles) handle.addEventListener('pointerdown', event => begin(event, handle.dataset.referenceResize, handle));
    maximize.addEventListener('click', () => {
      finish();
      if (maximized) rect = keepVisible(restored); else restored = { ...rect };
      maximized = !maximized; paint();
    });
    const resized = () => { finish(); if (!maximized) rect = keepVisible(rect); paint(); };
    window.addEventListener('resize', resized);
    dialog.addEventListener('close', () => { finish(); window.removeEventListener('resize', resized); }, { once: true });
    paint();
  }
  function open(field, value, { onConfirm, required = field.required, anchor, returnFocus } = {}) {
    if (field.disabled || field.readonly || field.editable === false) return null;
    const state = createState(field, value), settings = state.settings, e = UI.escape;
    const isClassified = settings.kind === 'tree-table', isTable = settings.kind === 'table' || isClassified, isTree = settings.kind === 'tree', selectedFilter = isTable && settings.multiple;
    const content = document.createElement('div'); content.className = 'bip-reference-picker bip-reference-' + settings.kind;
    // Source metadata stays in the bound field/model; it is not business copy inside the picker.
    if (field.optionSource) content.setAttribute('data-reference-source', JSON.stringify(field.optionSource));
    if (field.referenceObject) content.setAttribute('data-reference-object', field.referenceObject);
    const glyph = name => '<span class="bip-glyph" aria-hidden="true">&#x' + UI.iconGlyphs[name] + ';</span>';
    content.innerHTML = '<div class="bip-reference-tools"><div class="bip-reference-search"><input type="search" data-reference-search aria-label="搜索' + e(field.label) + '" placeholder="' + (isTable ? '请输入关键字' : '请输入内容') + '"><button type="button" data-reference-search-clear aria-label="清空搜索" hidden>' + glyph('date-clear') + '</button><button type="button" data-reference-search-submit aria-label="搜索">' + glyph('search-light') + '</button></div>' + (isTree ? (settings.multiple ? '<button type="button" class="bip-reference-tool-button" data-reference-select-all>全部选择</button>' : '') : '') + '</div><div class="bip-reference-candidates" data-reference-candidates></div><div class="bip-reference-bottom"><div class="bip-reference-selection" data-reference-selection></div><div class="bip-reference-pagination" data-reference-pagination></div></div><p class="yd-error" role="alert" data-reference-error></p>';
    const search = content.querySelector('[data-reference-search]'), list = content.querySelector('[data-reference-candidates]');
    const expanded = new Set(state.nodes.filter(node => !node.parent).map(node => node.value));
    const pageSizes = [...new Set([settings.pageSize, 10, 20, 30, 50, 80, 100, 200, 500, 1000])].sort((a, b) => a - b);
    let page = 1, pageSize = settings.pageSize, selectedOnly = false;
    // Column preferences belong to this picker, never to the business table/model.
    const columnState = isTable ? UI.createNativeColumnSettings(settings.columns || []) : null;
    let columnsPopover;
    function guardFixedColumns() {
      const viewport = Number(list.clientWidth) || list.getBoundingClientRect().width;
      if (!columnState || viewport <= 1) return false;
      let remaining = viewport - 40, changed = false;
      for (const column of columnState.columns.filter(column => column.visible !== false)) {
        remaining -= Number(column.width) || 200;
        if (column.fixed && remaining <= 0) { column.fixed = undefined; changed = true; }
      }
      if (changed) { columnState.open(); columnsPopover?.render?.(); UI.warnColumnLock(); }
      return changed;
    }
    // Only the table contains returnable values. Categories filter records and their descendants.
    const children=new Map();
    for(const item of settings.categories||[]){
      const parent=item.parent||'';
      if(!children.has(parent))children.set(parent,[]);
      children.get(parent).push(item);
    }
    let activeCategory='',categoryIds=null;
    function changeCategory(id){
      activeCategory=id;categoryIds=id?new Set([id]):null;
      if(categoryIds)for(const value of categoryIds)for(const child of children.get(value)||[])categoryIds.add(child.value);
      page=1;render();
    }
    if(isClassified||settings.selectedPanel){
      const body=document.createElement('div');body.className='bip-reference-columns';list.before(body);
      if(isClassified){
        const nav=document.createElement('nav');nav.setAttribute('aria-label','分类筛选');
        const stack=[...(children.get('')||[])].reverse().map(item=>({item,depth:0})),buttons=[];
        while(stack.length){
          const {item,depth}=stack.pop();
          buttons.push('<li><button type="button" data-reference-category="'+e(item.value)+'" style="padding-inline-start:'+Math.min(depth,9)+'em">'+e(item.label)+'</button></li>');
          for(const child of [...(children.get(item.value)||[])].reverse())stack.push({item:child,depth:depth+1});
        }
        nav.innerHTML='<button type="button" data-reference-category="">全部</button><ul>'+buttons.join('')+'</ul>';body.append(nav);
      }
      body.append(list);
      if(settings.selectedPanel){const aside=document.createElement('aside');aside.dataset.referenceChosen='';aside.setAttribute('aria-label','已选记录');body.append(aside);}
    }
    const text = node => [node.value, node.label, node.option.code, node.option.alias, ...(settings.columns || []).map(column => cell(node.option, column.key))].filter(value => value != null).join(' ').toLowerCase();
    const matching = () => {
      const query = search.value.trim().toLowerCase(), chosen = new Set(state.values());
      return state.nodes.filter(node => (!selectedOnly || chosen.has(node.value)) && (!categoryIds || selectedOnly || categoryIds.has(node.option.data?.category)) && text(node).includes(query));
    };
    const choice = markup => isTable ? '<label class="bip-reference-choice">' + markup + '<span aria-hidden="true"></span></label>' : markup;
    const input = node => choice('<input type="' + (settings.multiple ? 'checkbox' : 'radio') + '"' + (isTree && !settings.multiple ? ' class="bip-reference-tree-single-choice"' : '') + ' name="document-reference-choice" data-reference-value="' + e(node.value) + '" value="' + e(node.value) + '" aria-label="选择 ' + e(node.label) + '（' + e(node.value) + '）" ' + (state.checked(node.value) ? 'checked ' : '') + (node.option.disabled ? 'disabled' : '') + '>');
    const caption = node => (isTree ? '' : '<span class="bip-document-option-code">' + e(node.option.code ?? node.value) + '</span>') + '<span class="bip-reference-node-label" title="' + e(node.label + '（' + node.value + '）') + '">' + e(node.label) + '</span>';
    function pager(total, count) {
      const arrow = (action, label, disabled) => '<button type="button" class="bip-reference-page-arrow" data-reference-nav="' + action + '" aria-label="' + label + '" ' + (disabled ? 'disabled' : '') + '>' + glyph({first:'double-left',prev:'arrow-left',next:'arrow-right',last:'double-right'}[action]) + '</button>';
      const pages = new Set([1, total]);
      for (let number = Math.max(1, page - 2); number <= Math.min(total, page + 2); number++) pages.add(number);
      let previous = 0, numbers = '';
      for (const number of [...pages].sort((a, b) => a - b)) {
        if (number - previous > 1) numbers += '<span class="bip-reference-page-gap" aria-hidden="true">…</span>';
        numbers += '<button type="button" data-reference-page-number="' + number + '" aria-label="第' + number + '页"' + (number === page ? ' aria-current="page"' : '') + '>' + number + '</button>'; previous = number;
      }
      const sizeSelect = UI.selectMarkup({ label: '每页条数', allowEmpty: false, options: pageSizes.map(size => ({ value: String(size), label: String(size) })) }, String(pageSize), 'document-reference-page-size', 'data-reference-page-size');
      return '<span class="bip-reference-page-total">共<span>' + count + '</span>条</span><div class="bip-reference-page-list">' + arrow('first', '首页', page <= 1) + arrow('prev', '上一页', page <= 1) + numbers + arrow('next', '下一页', page >= total) + arrow('last', '末页', page >= total) + '</div><span class="bip-reference-page-size">' + sizeSelect + '<span>条</span></span><label class="bip-reference-page-jump"><span>跳至</span><input type="text" inputmode="numeric" data-reference-page-input aria-label="跳转页码" value=""><span>页</span></label>';
    }
    function openColumns(target) {
      columnState.open();
      const panel = document.createElement('div'); panel.className = 'bip-columns-panel'; panel.setAttribute('data-reference-columns', '');
      panel.innerHTML = '<div class="bip-pop-search"><input type="search" aria-label="搜索列" placeholder=""><button type="button" data-reference-columns-search aria-label="搜索列">' + glyph('search-light') + '</button></div><div class="bip-columns-list"></div><footer class="bip-pop-footer"><span class="flex gap-3"><button type="button" class="bip-cell-link" data-reference-columns-all>全选</button><button type="button" class="bip-cell-link" data-reference-columns-reset>重置</button></span><span class="bip-pop-buttons"><button type="button" class="bip-pop-cancel" data-reference-columns-cancel>取消</button><button type="button" class="bip-pop-apply" data-reference-columns-apply>确定</button></span></footer>';
      const anchor = target.querySelector('.bip-glyph') || target;
      const pop = UI.popover(anchor, panel, { width: 250, placement: 'bottomRight', label: '列设置', restore: () => list.querySelector('[data-reference-column-settings]')?.focus() });
      columnsPopover = pop;
      pop.addEventListener('toggle', event => { if (event.newState === 'closed' && columnsPopover === pop) columnsPopover = null; });
      pop.classList.add('bip-reference-columns-popover');
      // NextUI bottomRight/arrowPointAtCenter: bottom centre + (16 + 5, 4).
      const bounds = anchor.getBoundingClientRect();
      pop.style.left = Math.floor(Math.max(8, Math.min(bounds.left + bounds.width / 2 + 21 - 250, window.innerWidth - 258))) + 'px';
      pop.querySelector('.bip-popover-arrow').style.left = 'auto';
      const searchColumns = panel.querySelector('input');
      const paint = () => {
        const query = searchColumns.value.toLocaleLowerCase(), groups = columnState.groups();
        panel.querySelector('.bip-columns-list').innerHTML = ['left', 'free', 'right'].map(group => '<div data-column-region="' + group + '">' + groups[group].filter(column => column.label.toLocaleLowerCase().includes(query)).map(column => '<div class="bip-column-option" data-column="' + e(column.key) + '" data-column-group="' + group + '"><span class="bip-column-drag" draggable="' + (group === 'free') + '">' + glyph('drag') + '</span><label><input type="checkbox" class="bip-check" data-reference-column-visible="' + e(column.key) + '" ' + (column.visible !== false ? 'checked ' : '') + (column.fixed ? 'disabled' : '') + '><span>' + e(column.label) + '</span></label><button type="button" data-reference-column-draft-lock="' + e(column.key) + '" aria-label="' + (column.fixed ? '解锁' : '锁定') + ' ' + e(column.label) + '" aria-pressed="' + Boolean(column.fixed) + '">' + glyph(column.fixed ? 'locked' : 'lock') + '</button></div>').join('') + '</div>').join('');
      };
      pop.render = paint;
      searchColumns.addEventListener('input', paint);
      searchColumns.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); paint(); } });
      panel.addEventListener('change', event => { const target = event.target; if (target.matches('[data-reference-column-visible]') && !target.disabled) { columnState.toggle(target.dataset.referenceColumnVisible); paint(); } });
      panel.addEventListener('click', event => {
        const target = event.target.closest('button'); if (!target || target.disabled) return;
        if (target.hasAttribute('data-reference-column-draft-lock')) columnState.lock(target.dataset.referenceColumnDraftLock);
        else if (target.hasAttribute('data-reference-columns-all')) columnState.all(searchColumns.value);
        else if (target.hasAttribute('data-reference-columns-reset')) { columnState.reset(); searchColumns.value = ''; }
        else if (target.hasAttribute('data-reference-columns-cancel')) { pop.close(); return; }
        else if (target.hasAttribute('data-reference-columns-apply')) {
          if (!columnState.save()) { UI.warnColumnLock(); return; }
          render(); pop.close(); return;
        } else if (!target.hasAttribute('data-reference-columns-search')) return;
        paint();
      });
      let dragKey;
      panel.addEventListener('dragstart', event => {
        const handle = event.target.closest('.bip-column-drag'), row = handle?.closest('[data-column]');
        if (!row || row.dataset.columnGroup !== 'free') { event.preventDefault(); return; }
        dragKey = row.dataset.column; event.dataTransfer?.setData('text/plain', dragKey);
      });
      panel.addEventListener('dragover', event => { if (event.target.closest('[data-column-group="free"]')) event.preventDefault(); });
      panel.addEventListener('drop', event => {
        event.preventDefault(); const row = event.target.closest('[data-column-group="free"]'), free = columnState.groups().free;
        if (row && dragKey != null) columnState.move(free.findIndex(column => column.key === dragKey), free.findIndex(column => column.key === row.dataset.column));
        dragKey = null; paint();
      });
      panel.addEventListener('dragend', () => { dragKey = null; });
      paint();
    }
    function render() {
      const query = search.value.trim().toLowerCase(), matches = matching();
      const pagination = content.querySelector('[data-reference-pagination]');
      content.querySelector('[data-reference-search-clear]').hidden = !search.value;
      const emptyText = selectedOnly ? '没有匹配的已选项' : !state.nodes.length && field.emptyMessage ? field.emptyMessage : state.nodes.length && query ? '未找到匹配结果，请调整关键词' : '空';
      const empty = '<div class="bip-table-empty bip-reference-empty" data-ui="empty" role="status"><span>' + e(emptyText) + '</span></div>';
      if (isTree) {
        const visible = new Set(matches.map(node => node.value));
        for (const node of matches) { let parent = node.parent; while (parent) { visible.add(parent.value); parent = parent.parent; } }
        const branch = node => {
          if (!visible.has(node.value)) return '';
          const hasChildren = node.children.length > 0, showChildren = Boolean(query) || expanded.has(node.value);
          return '<li role="treeitem" aria-level="' + (node.depth + 1) + '" ' + (hasChildren ? 'aria-expanded="' + showChildren + '" ' : '') + '><div class="bip-reference-tree-row"><button type="button" class="bip-reference-expand" data-reference-expand="' + e(node.value) + '" aria-label="' + (showChildren ? '收起' : '展开') + e(node.label) + '" ' + (!hasChildren ? 'disabled aria-hidden="true"' : '') + '>' + (hasChildren ? showChildren ? '−' : '+' : '') + '</button><label class="bip-document-option" aria-disabled="' + Boolean(node.option.disabled) + '">' + input(node) + caption(node) + '</label></div>' + (hasChildren && showChildren ? '<ul role="group">' + node.children.map(branch).join('') + '</ul>' : '') + '</li>';
        };
        list.innerHTML = '<ul class="bip-reference-tree" role="tree" aria-label="' + e(field.label) + '" aria-multiselectable="' + settings.multiple + '">' + state.nodes.filter(node => !node.parent).map(branch).join('') + '</ul>';
        pagination.innerHTML = '';
      } else if (isTable) {
        guardFixedColumns();
        const total = Math.max(1, Math.ceil(matches.length / pageSize)); page = Math.max(1, Math.min(page, total));
        const shown = selectedOnly ? matches : matches.slice((page - 1) * pageSize, page * pageSize), columns = columnState.columns.filter(column => column.visible !== false);
        const widths = columns.map(column => Number(column.width) || 200), lastFree = columns.findLastIndex(column => !column.fixed);
        let offset = 40;
        const fixed = columns.map((column, index) => { if (!column.fixed) return ''; const attributes = ' data-reference-fixed="true" style="left:' + offset + 'px"'; offset += widths[index]; return attributes; });
        // NextUI gives spare space to the last non-fixed column, retaining all declared widths.
        const colgroup = '<colgroup><col style="width:40px">' + widths.map((width, index) => '<col' + (index === lastFree ? '' : ' style="width:' + width + 'px"') + '>').join('') + '</colgroup>';
        list.innerHTML = '<table class="yd-table bip-reference-table" style="min-width:' + (40 + widths.reduce((sum, width) => sum + width, 0)) + 'px">' + colgroup + '<thead><tr><th data-reference-fixed="true" style="left:0">' + (settings.multiple ? choice('<input type="checkbox" data-reference-page-all aria-label="选择本页可选行" ' + (shown.some(node => !node.option.disabled) && shown.filter(node => !node.option.disabled).every(node => state.checked(node.value)) ? 'checked' : '') + '>') : '') + '</th>' + columns.map((column, index) => '<th data-reference-column="' + e(column.key) + '"' + fixed[index] + '><span class="bip-reference-header-label">' + e(column.label) + '</span><button type="button" class="bip-reference-column-lock" data-reference-column-lock="' + e(column.key) + '" aria-label="' + (column.fixed ? '解锁' : '锁定') + ' ' + e(column.label) + '" aria-pressed="' + Boolean(column.fixed) + '">' + glyph(column.fixed ? 'locked' : 'lock') + '</button>' + (index === columns.length - 1 ? '<button type="button" class="bip-reference-column-settings" data-reference-column-settings aria-label="列设置">' + glyph('column-settings') + '</button>' : '') + '</th>').join('') + '</tr></thead><tbody>' + shown.map(node => '<tr data-reference-row="' + e(node.value) + '" aria-selected="' + state.checked(node.value) + '" aria-disabled="' + Boolean(node.option.disabled) + '"><td data-reference-fixed="true" style="left:0">' + input(node) + '</td>' + columns.map((column, index) => '<td' + fixed[index] + '>' + e(cell(node.option, column.key)) + '</td>').join('') + '</tr>').join('') + (shown.length ? '' : '<tr><td colspan="' + (columns.length + 1) + '">' + empty + '</td></tr>') + '</tbody></table>';
        pagination.innerHTML = selectedOnly ? '' : pager(total, matches.length);
        const pageAll = list.querySelector('[data-reference-page-all]');
        if (settings.multiple && pageAll) { const enabled = shown.filter(node => !node.option.disabled); pageAll.indeterminate = enabled.some(node => state.checked(node.value)) && !enabled.every(node => state.checked(node.value)); pageAll.setAttribute('aria-checked', pageAll.indeterminate ? 'mixed' : String(pageAll.checked)); }
      } else {
        list.innerHTML = matches.map(node => '<label class="bip-document-option" aria-disabled="' + Boolean(node.option.disabled) + '">' + input(node) + caption(node) + '</label>').join('');
        pagination.innerHTML = '';
      }
      if (!isTable && !matches.length) list.insertAdjacentHTML('beforeend', empty);
      for (const node of list.querySelectorAll('[data-reference-value]')) {
        node.indeterminate = state.mixed(node.dataset.referenceValue);
        node.setAttribute('aria-checked', node.indeterminate ? 'mixed' : String(node.checked));
      }
      const chosen = state.values();
      if(isClassified)for(const button of content.querySelectorAll('[data-reference-category]'))button.setAttribute('aria-pressed',String(button.dataset.referenceCategory===activeCategory));
      if(settings.selectedPanel)content.querySelector('[data-reference-chosen]').innerHTML='<strong>已选 '+chosen.length+' 项</strong>'+chosen.map(id=>'<div><span>'+e(state.byId.get(id)?.label||id)+'</span><button type="button" data-reference-remove="'+e(id)+'" '+(state.locked.has(id)?'disabled':'')+' aria-label="移除 '+e(state.byId.get(id)?.label||id)+'">移除</button></div>').join('');
      content.querySelector('[data-reference-selection]').innerHTML = selectedFilter ? '<button type="button" class="bip-reference-switch" role="switch" aria-label="只看已选" aria-checked="' + selectedOnly + '" data-reference-selected-only></button><span data-reference-count>已选 ' + chosen.length + ' 行</span>' + (chosen.length ? '<span class="bip-reference-selection-divider" aria-hidden="true"></span><button type="button" class="bip-reference-clear" data-reference-clear>清空</button>' : '') : '';
      content.querySelector('[data-reference-error]').textContent = !settings.multiple && state.locked.size ? '当前已选项已禁用，不能替换或清空；可保留原值。' : '';
    }
    function updateSearch() { page = 1; render(); }
    function jump(target) {
      const raw = target.value.trim(), total = Math.max(1, Math.ceil(matching().length / pageSize));
      if (!raw) return;
      if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) > total) {
        target.value = ''; content.querySelector('[data-reference-error]').textContent = '请输入 1 至 ' + total + ' 的整数页码'; return;
      }
      page = Number(raw); render();
    }
    search.addEventListener('input', updateSearch);
    search.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); updateSearch(); } });
    content.addEventListener('keydown', event => { if (event.target.matches('[data-reference-page-input]') && event.key === 'Enter') { event.preventDefault(); jump(event.target); } });
    content.addEventListener('focusout', event => { if (event.target.matches('[data-reference-page-input]')) jump(event.target); });
    content.addEventListener('change', event => {
      const target = event.target;
      if (target.matches('[data-reference-value]') && !target.disabled) state.toggle(target.dataset.referenceValue, target.checked);
      else if (target.matches('[data-reference-page-all]') && !target.disabled) {
        const rows = matching(), shown = selectedOnly ? rows : rows.slice((page - 1) * pageSize, page * pageSize);
        for (const node of shown) state.toggle(node.value, target.checked);
      } else if (target.matches('[data-reference-page-size]')) {
        const size = Number(target.value); if (!pageSizes.includes(size)) return;
        pageSize = size; page = 1;
      } else return;
      render();
    });
    content.addEventListener('click', event => {
      const target = event.target.closest('button'); if (!target || target.disabled) return;
      if(target.hasAttribute('data-reference-category'))return changeCategory(target.dataset.referenceCategory);
      if(target.hasAttribute('data-reference-remove')){state.remove(target.dataset.referenceRemove);render();return;}
      if (target.hasAttribute('data-reference-column-settings')) { openColumns(target); return; }
      if (target.hasAttribute('data-reference-column-lock')) { columnState.open(); if (!columnState.lock(target.dataset.referenceColumnLock, true)) { UI.warnColumnLock(); return; } }
      else if (target.hasAttribute('data-reference-expand')) { const id = target.dataset.referenceExpand; if (expanded.has(id)) expanded.delete(id); else expanded.add(id); }
      else if (target.hasAttribute('data-reference-select-all')) { for (const node of state.nodes) state.toggle(node.value, true); }
      else if (target.hasAttribute('data-reference-clear')) { state.clear(); if (selectedFilter) { selectedOnly = false; search.value = ''; page = 1; } }
      else if (target.hasAttribute('data-reference-remove')) state.remove(target.dataset.referenceRemove);
      else if (target.hasAttribute('data-reference-selected-only')) { selectedOnly = !selectedOnly; search.value = ''; page = 1; }
      else if (target.hasAttribute('data-reference-search-clear')) { search.value = ''; updateSearch(); search.focus(); return; }
      else if (target.hasAttribute('data-reference-search-submit')) { updateSearch(); return; }
      else if (target.hasAttribute('data-reference-page-number')) page = Number(target.dataset.referencePageNumber);
      else if (target.hasAttribute('data-reference-nav')) {
        const action = target.dataset.referenceNav, total = Math.max(1, Math.ceil(matching().length / pageSize));
        page = action === 'first' ? 1 : action === 'last' ? total : page + (action === 'prev' ? -1 : 1);
      } else return;
      render();
    });
    const dialog = UI.componentDialog('reference', { title: field.label, content, onConfirm() {
      const chosen = state.values(), next = settings.multiple ? chosen : chosen[0] || '';
      const error = validate(field, next, value) || (required && !chosen.length ? '请选择' + field.label : '');
      if (error) { content.querySelector('[data-reference-error]').textContent = error; return false; }
      return onConfirm?.(next);
    } }, returnFocus ?? (anchor ? () => anchor : null));
    dialog.classList.add('bip-reference-dialog', 'bip-reference-dialog-' + settings.kind);
    if(isClassified)dialog.classList.add('bip-reference-dialog-table');
    // A native dialog retargets backdrop input to itself. Cancel only a complete
    // primary outside click; padding clicks and drags from inside keep the draft.
    let outsidePress = null;
    const outside = event => {
      const rect = dialog.getBoundingClientRect();
      return event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom);
    };
    dialog.addEventListener('pointerdown', event => {
      outsidePress = event.isPrimary && event.button === 0 && outside(event) ? { id: event.pointerId, releasedOutside: false } : null;
    });
    dialog.addEventListener('pointerup', event => {
      if (outsidePress?.id === event.pointerId && event.isPrimary && event.button === 0 && outside(event)) outsidePress.releasedOutside = true;
      else outsidePress = null;
    });
    dialog.addEventListener('pointercancel', () => { outsidePress = null; });
    dialog.addEventListener('click', event => {
      const cancel = outsidePress?.releasedOutside && event.button === 0 && event.detail > 0 &&
        (typeof event.pointerId !== 'number' || event.pointerId === outsidePress.id) && outside(event);
      outsidePress = null;
      if (cancel) { event.preventDefault(); event.stopPropagation(); dialog.close('cancel'); }
    });
    dialog.addEventListener('close', () => { outsidePress = null; if (columnsPopover?.isConnected && columnsPopover.matches(':popover-open')) columnsPopover.close(); columnsPopover = null; });
    dialog.querySelector('.yd-title .yd-icon-button').innerHTML = glyph('close');
    if (isTable) tableWindow(dialog);
    if (isTable && window.ResizeObserver) {
      const observer = new window.ResizeObserver(() => { if (guardFixedColumns()) render(); });
      observer.observe(list); dialog.addEventListener('close', () => observer.disconnect());
    }
    render(); dialog.setAttribute('tabindex', '-1'); dialog.focus(); return dialog;
  }

  UI.documentReference = { config, flatten, createState, display, displayOptions, validate, cell, open };
})(window.DeliveryUI);
