/*!
 * AIWorkflow tinper-next 组件岛：查询控件、批量栏、业务表格、分页、按钮/标签槽位。
 */
(function () {
  'use strict';

  function depsReady() {
    return !!(window.React && window.ReactDOM && window.TinperNext && window.TinperNext.Select && window.TinperNext.Table);
  }

  var TAG_COLORS = { start: 'info', success: 'success', info: 'info', blue: 'info', warning: 'warning', danger: 'danger', invalid: 'invalid', muted: 'light' };
  var roots = new WeakMap();

  function getRoot(slot) {
    var r = roots.get(slot);
    if (!r) { r = window.ReactDOM.createRoot(slot); roots.set(slot, r); }
    return r;
  }

  function valueOf(input, fallback) {
    if (typeof input === 'string' || typeof input === 'number') return String(input);
    if (input && input.target) return String(input.target.value || '');
    return fallback == null ? '' : String(fallback);
  }

  function checkedOf(input, fallback) {
    if (typeof input === 'boolean') return input;
    if (input && input.target) return !!input.target.checked;
    return !!fallback;
  }

  function actionButton(spec, bridge, fallbackType) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    return e(TN.Button, {
      key: spec.fieldid || spec.label,
      size: spec.size || undefined,
      type: spec.type || fallbackType || 'default',
      danger: !!spec.danger,
      disabled: !!spec.disabled,
      title: spec.title || undefined,
      className: spec.className,
      fieldid: spec.fieldid,
      onClick: function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (ev && ev.preventDefault) ev.preventDefault();
        if (spec.onClick) spec.onClick();
        else bridge.act(spec.act, spec.key, spec.open);
      }
    }, spec.label);
  }

  function linkButton(spec, bridge) {
    spec = Object.assign({}, spec, { type: 'link', size: spec.size, className: 'aw-tn-cell-link' });
    return actionButton(spec, bridge, 'link');
  }

  function statusTag(text, tone, fieldid) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    return e(TN.Tag, { colors: TAG_COLORS[tone] || 'light', fieldid: fieldid }, text);
  }

  function simpleSelect(props) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    return e(TN.Select, {
      value: props.value,
      allowClear: true,
      style: props.style || { width: 160 },
      dropdownMatchSelectWidth: false,
      fieldid: props.fieldid,
      onChange: props.onChange
    }, props.options.map(function (opt) {
      return e(TN.Select.Option, { key: opt.value, value: opt.value }, opt.label);
    }));
  }

  function BulkView(props) {
    var e = window.React.createElement;
    var b = props.bulk;
    if (!b) return null;
    var bridge = window.AWTinperBridge;
    var text = b.confirm
      ? ['删除后不可恢复，确认删除选中的 ', e('b', { key: 'n' }, String(b.count)), ' 条自动化？']
      : null;
    return e('div', { className: 'aw-bulk', 'data-tone': b.confirm ? 'danger' : undefined },
      text ? e('span', { className: 'aw-bulk-count' }, text) : null,
      e('div', { className: 'aw-bulk-actions' }, b.actions.map(function (a, i) {
        var disabled = typeof a.disabled === 'boolean' ? a.disabled : (!b.confirm && (i === 0 ? b.toggleDisabled : i === 1 ? b.deleteDisabled : false));
        var title = a.title !== undefined ? a.title : (disabled ? '请先选择自动化' : undefined);
        return actionButton(Object.assign({}, a, {
          fieldid: 'flow-bulk-action-' + i,
          type: a.primary ? 'primary' : 'default',
          disabled: disabled,
          title: title
        }), bridge);
      })));
  }

  function QueryField(label, control, extraClass) {
    var e = window.React.createElement;
    return e(window.TinperNext.Form.Item, { label: label, className: 'aw-tn-form-item' + (extraClass ? ' ' + extraClass : ''), key: label }, control);
  }

  function qSvg(kind, size) {
    var e = window.React.createElement;
    var s = size || 14;
    var props = { width: s, height: s, viewBox: '0 0 24 24', style: { display: 'block' }, 'aria-hidden': 'true' };
    if (kind === 'search') {
      return e('svg', Object.assign({}, props, { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' }),
        e('circle', { cx: 11, cy: 11, r: 7 }), e('line', { x1: 16.5, y1: 16.5, x2: 21, y2: 21 }));
    }
    if (kind === 'save') {
      return e('svg', Object.assign({}, props, { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round' }),
        e('path', { d: 'M5 3h11l3 3v15H5z' }), e('path', { d: 'M8 3v5h7V3' }), e('path', { d: 'M8 21v-7h8v7' }));
    }
    if (kind === 'more') {
      return e('svg', Object.assign({}, props, { fill: 'currentColor' }),
        e('circle', { cx: 5, cy: 12, r: 1.9 }), e('circle', { cx: 12, cy: 12, r: 1.9 }), e('circle', { cx: 19, cy: 12, r: 1.9 }));
    }
    var up = kind === 'up';
    return e('svg', Object.assign({}, props, { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      e('polyline', { points: up ? '6 15 12 9 18 15' : '6 9 12 15 18 9' }));
  }

  function qbarField(label, control, gridPos) {
    var e = window.React.createElement;
    return e('div', { key: label, className: 'aw-qbar-field', style: gridPos || undefined },
      e('span', { className: 'aw-qbar-label' }, label),
      e('div', { className: 'aw-qbar-ctrl' }, control));
  }

  function TqQueryBar(props) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    var bridge = window.AWTinperBridge;
    var kind = props.kind;
    var st = window.React.useState(true);
    var folded = st[0], setFolded = st[1];
    var m = kind === 'flow' ? bridge.flowQuery() : (kind === 'todo' ? bridge.todoQuery() : bridge.runQuery());

    function Field(label, control) {
      return e('label', { className: 'tq-field', key: label },
        e('span', { className: 'tq-label' }, label),
        e('span', { className: 'tq-control' }, control));
    }
    function sel(value, options, onChange, extra) {
      return e(TN.Select, Object.assign({
        value: value,
        allowClear: false,
        showArrow: true,
        style: { width: '100%' },
        onChange: onChange
      }, extra || {}), (options || []).map(function (opt) {
        return e(TN.Select.Option, { key: opt.value, value: opt.value }, opt.label);
      }));
    }
    function searchSvg() {
      return e('svg', { className: 'tq-sousuo', viewBox: '0 0 1024 1024', width: 14, height: 14, 'aria-hidden': 'true' },
        e('path', { fill: 'currentColor', d: 'M466.24 133.12a332.8 332.8 0 0 1 263.68 533.76l161.28 161.28a38.4 38.4 0 0 1-54.272 54.272l-161.28-161.28A332.8 332.8 0 1 1 466.24 133.12z m0 76.8a256 256 0 1 0 0 512 256 256 0 0 0 0-512z' }));
    }

    var fields = [];
    var schemeMenu, searchAct, resetAct, saveAct, removeChip, chips;
    if (kind === 'flow') {
      fields.push(Field('自动化名称', e(TN.Input, {
        value: m.keyword, placeholder: '请输入自动化名称', style: { width: '100%' }, fieldid: 'flow-query-keyword',
        onChange: function (v) { bridge.setFlowKeyword(valueOf(v)); },
        onKeyDown: function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); bridge.act('flow-query'); } }
      })));
      fields.push(Field('状态', sel(m.statusValue, m.statusOptions, function (v) { bridge.setStatus(valueOf(v)); })));
      fields.push(Field('排序', sel(m.sortValue, m.sorts, function (v) { bridge.setSort(valueOf(v)); })));
      fields.push(Field('负责人', sel(m.ownerValue, m.ownerOptions, function (v) { bridge.setFlowOwner(valueOf(v)); })));
      fields.push(Field('分类', sel(m.sceneValue, m.sceneOptions, function (v) { bridge.setFlowScene(valueOf(v)); })));
      searchAct = function () { bridge.act('flow-query'); };
      resetAct = function () { bridge.act('flow-reset'); };
      saveAct = function () { bridge.act('flow-scheme-add'); };
      removeChip = function (field) { bridge.removeFlowChip(field); };
      chips = m.chips || [];
    } else if (kind === 'todo') {
      fields.push(Field('自动化名称', e(TN.Input, {
        value: m.keyword, placeholder: '请输入自动化名称', style: { width: '100%' }, fieldid: 'todo-query-keyword',
        onChange: function (v) { bridge.setTodoKeyword(valueOf(v)); },
        onKeyDown: function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); bridge.act('todo-query'); } }
      })));
      fields.push(Field('类型', sel(m.kindValue, m.kindOptions, function (v) { bridge.setTodoKind(valueOf(v)); })));
      searchAct = function () { bridge.act('todo-query'); };
      resetAct = function () { bridge.act('todo-reset'); };
      saveAct = function () { bridge.act('flow-scheme-add'); };
      removeChip = function (field) { bridge.removeTodoChip(field); };
      chips = m.chips || [];
    } else {
      var q = m.q || { no: '', flow: '', source: '', status: [] };
      function runInput(key, placeholder) {
        return e(TN.Input, {
          value: q[key] || '', placeholder: placeholder, style: { width: '100%' }, fieldid: 'run-query-' + key,
          onChange: function (v) { bridge.setRunField(key, valueOf(v)); },
          onKeyDown: function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); bridge.act('run-query'); } }
        });
      }
      fields.push(Field('运行编号', runInput('no', '请输入运行编号')));
      fields.push(Field('自动化', runInput('flow', '请输入自动化名称')));
      fields.push(Field('触发来源', runInput('source', '请输入触发来源')));
      fields.push(Field('运行状态', sel(q.status || [], ['成功', '失败', '运行中'].map(function (s) { return { value: s, label: s }; }), function (v) { bridge.setRunStatuses(v); }, { mode: 'multiple', placeholder: '全部' })));
      searchAct = function () { bridge.act('run-query'); };
      resetAct = function () { bridge.act('run-reset'); };
      saveAct = function () { bridge.act('run-scheme-add'); };
      removeChip = function (field) { bridge.removeRunChip(field); };
      chips = m.chips || [];
    }

    schemeMenu = e(TN.Menu, { onClick: function (info) { if (info && info.key === 'save') saveAct(); else resetAct(); } },
      e(TN.Menu.Item, { key: 'default' }, '默认方案'),
      e(TN.Menu.Item, { key: 'save' }, '保存当前方案'));
    var schemeNode = e('div', { className: 'tq-scheme-wrap' },
      e(TN.Dropdown, { overlay: schemeMenu, trigger: ['click'] },
        e(TN.Button, { type: 'default', className: 'tq-scheme', fieldid: kind + '-query-scheme' },
          e('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } }, '默认方案', e(TN.Icon, { type: 'uf-arrow-down' })))));

    var moreMenu = e(TN.Menu, { onClick: function (info) { if (info && info.key === 'save') saveAct(); else resetAct(); } },
      e(TN.Menu.Item, { key: 'reset' }, '重置查询条件'),
      e(TN.Menu.Item, { key: 'clear' }, '清空全部条件'),
      e(TN.Menu.Item, { key: 'save' }, '保存当前方案'));

    var tagChips = chips.length
      ? chips.map(function (c) {
        return e(TN.Tag, {
          key: c.field, closable: true, fieldid: kind + '-chip-' + c.field,
          onClose: function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); removeChip(c.field); }
        }, c.label + ': ' + c.value);
      })
      : e('span', { className: 'tq-empty' }, '空');

    return e('div', { className: 'aw-tq-wrap' + (folded ? ' query-fold' : '') },
      e('div', { className: 'tq' },
        e('div', { className: 'tq-top' },
          schemeNode,
          e('div', { className: 'tq-fields' }, fields),
          e('div', { className: 'tq-actions' },
            e(TN.Button, { className: 'tq-search', title: '查询', 'aria-label': '查询', fieldid: kind + '-query-submit', onClick: searchAct }, searchSvg()),
            e('span', { className: 'tq-tool', title: folded ? '展开筛选条件' : '收起筛选条件', onClick: function () { setFolded(!folded); } },
              e(TN.Icon, { type: 'uf-gaojichaxun' })),
            e(TN.Dropdown, { overlay: moreMenu, trigger: ['click'] },
              e('span', { className: 'tq-tool', title: '更多查询设置', 'aria-label': '更多查询设置' },
                e(TN.Icon, { type: 'uf-ellipsis' }))))),
        e('div', { className: 'tq-selected' },
          e('span', { className: 'tq-selected-label' }, '已选条件:'),
          tagChips),
        e('div', { className: 'tq-fold-line' },
          e(TN.Button, {
            className: 'tq-fold' + (folded ? '' : ' is-open'),
            title: folded ? '展开' : '收起',
            'aria-label': folded ? '展开筛选条件' : '收起筛选条件',
            onClick: function () { setFolded(!folded); }
          }, e(TN.Icon, { type: 'uf-arrow-down' })))));
  }

  function FlowSideMenuView(props) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    var bridge = window.AWTinperBridge;
    var m = bridge.flowSideMenu();
    var kwPair = window.React.useState('');
    var kw = kwPair[0], setKw = kwPair[1];
    var colPair = window.React.useState(false);
    var collapsed = colPair[0], setCollapsed = colPair[1];
    var actPair = window.React.useState('all');
    var activeKey = actPair[0], setActiveKey = actPair[1];
    var sortPair = window.React.useState('default');
    var sortBy = sortPair[0], setSortBy = sortPair[1];
    var openPair = window.React.useState(false);
    var modalOpen = openPair[0], setModalOpen = openPair[1];
    var namePair = window.React.useState(['']);
    var names = namePair[0], setNames = namePair[1];
    var errPair = window.React.useState('');
    var formErr = errPair[0], setFormErr = errPair[1];
    var editPair = window.React.useState(null);
    var editingCat = editPair[0], setEditingCat = editPair[1];
    var enPair = window.React.useState('');
    var editName = enPair[0], setEditName = enPair[1];

    var handle = e('button', {
      type: 'button',
      className: 'aw-flow-side-handle' + (collapsed ? ' is-open' : ''),
      title: collapsed ? '展开左侧菜单' : '收起左侧菜单',
      'aria-label': collapsed ? '展开左侧菜单' : '收起左侧菜单',
      'aria-expanded': collapsed ? 'false' : 'true',
      onClick: function () { setCollapsed(!collapsed); }
    }, e('svg', { width: 10, height: 10, viewBox: '0 0 10 10', fill: 'none', 'aria-hidden': true },
      e('path', { d: collapsed ? 'M4 2.2L6.8 5L4 7.8' : 'M6 2.2L3.2 5L6 7.8', stroke: '#4b5563', strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round' })));

    if (collapsed) return e('div', { className: 'aw-flow-side-wrap is-collapsed' }, handle);

    var kwTrim = kw.trim();
    var items = m.items.filter(function (it) { return !kwTrim || it.label.indexOf(kwTrim) >= 0; });
    if (sortBy === 'name') {
      items = items.slice().sort(function (x, y) {
        if (x.key === 'all') return -1;
        if (y.key === 'all') return 1;
        return x.label.localeCompare(y.label, 'zh-Hans-CN');
      });
    }

    var schemeMenu = e(TN.Menu, { onClick: function (info) {
      if (info && info.key === 'clear') setKw('');
      else bridge.setFlowSideCats([]);
    } },
      e(TN.Menu.Item, { key: 'default' }, '默认方案'),
      e(TN.Menu.Item, { key: 'clear' }, '清空搜索'));
    var filterMenu = e(TN.Menu, { onClick: function (info) {
      if (info && info.key) setSortBy(info.key);
    } },
      e(TN.Menu.Item, { key: 'default', selected: sortBy === 'default' }, '默认顺序'),
      e(TN.Menu.Item, { key: 'name', selected: sortBy === 'name' }, '按分类名称排序'));
    function closeModal() { setModalOpen(false); setFormErr(''); }
    function submitCat() {
      var res = bridge.addFlowCategories(names);
      if (res && res.ok) { setModalOpen(false); setFormErr(''); }
      else setFormErr((res && res.msg) || '新增失败');
    }
    var moreMenu = e(TN.Menu, { onClick: function (info) {
      if (!info) return;
      if (info.key === 'add') { setNames(['']); setFormErr(''); setModalOpen(true); return; }
      if (info.key === 'all') bridge.setFlowSideCats([]);
      else if (info.key === 'selectAll') bridge.setFlowSideCats(m.allCats);
      else if (info.key === 'clearKw') setKw('');
    } },
      e(TN.Menu.Item, { key: 'add' }, '新增'),
      e(TN.Menu.Item, { key: 'all' }, '全部分类'),
      e(TN.Menu.Item, { key: 'selectAll' }, '全选所有分类'),
      e(TN.Menu.Item, { key: 'clearKw' }, '清空搜索'));

    var list = items.length ? e('div', { className: 'aw-flow-side-list' }, items.map(function (item) {
      var isActive = activeKey === item.key && !item.checked;
      var cls = 'aw-flow-side-item' + (isActive ? ' is-active' : '') + (item.checked ? ' is-checked' : '');
      var rowChildren = [
        e('span', { key: 'chk', className: 'aw-flow-side-check', onClick: function (ev) { ev.stopPropagation(); } },
          e(TN.Checkbox, {
            checked: !!item.checked,
            onChange: function (v) { bridge.toggleFlowSideCategory(item.key, checkedOf(v, !item.checked)); }
          })),
        e('div', { key: 'title', className: 'aw-flow-side-title', title: item.label }, item.label)
      ];
      if (item.key !== 'all') {
        rowChildren.push(e('button', {
          key: 'edit', type: 'button', className: 'aw-flow-side-edit-btn', title: '编辑分类', 'aria-label': '编辑分类 ' + item.label,
          onClick: function (ev) { ev.stopPropagation(); setEditingCat(item.key); setEditName(item.label); setFormErr(''); }
        }, e(TN.Icon, { type: 'uf-pencil-s' })));
      }
      return e('div', {
        key: item.key,
        className: cls,
        onClick: function () { setActiveKey(item.key); }
      }, rowChildren);
    })) : e('div', { className: 'aw-flow-side-empty' }, '暂无匹配的分类');

    var panelNode = e('div', { className: 'aw-flow-side-wrap' },
      handle,
      e('div', { className: 'aw-flow-side' },
        e('div', { className: 'aw-flow-side-top' },
          e(TN.Dropdown, { overlay: schemeMenu, trigger: ['click'] },
            e('button', { type: 'button', className: 'aw-flow-side-scheme-btn' },
              '默认方案', e('span', { className: 'bip-glyph', style: { fontSize: 10 }, 'aria-hidden': true }, ''))),
          e(TN.Dropdown, { overlay: filterMenu, trigger: ['click'] },
            e('button', { type: 'button', className: 'aw-flow-side-filter-btn', title: '分类排序', 'aria-label': '分类排序' },
              e('span', { className: 'bip-glyph', 'aria-hidden': true }, '')))),
        e('div', { className: 'aw-flow-side-search' },
          e('input', { type: 'text', value: kw, placeholder: '请输入分类名称', 'aria-label': '搜索分类', onChange: function (ev) { setKw(ev.target.value); } }),
          e('span', { className: 'bip-glyph', 'aria-hidden': true }, '')),
        e('div', { className: 'aw-flow-side-ops' },
          e('div', { className: 'aw-flow-side-ops-r' },
            e('button', { type: 'button', className: 'aw-flow-side-tool', title: '重置分类', 'aria-label': '重置分类筛选', onClick: function () { setKw(''); setSortBy('default'); bridge.setFlowSideCats([]); } },
              e(TN.Icon, { type: 'uf-shuaxin' })),
            e(TN.Dropdown, { overlay: moreMenu, trigger: ['click'] },
              e('button', { type: 'button', className: 'aw-flow-side-tool', title: '更多', 'aria-label': '更多菜单操作' },
                e('span', { className: 'bip-glyph', 'aria-hidden': true }, ''))))),
        list));

    function updateRow(idx, val) {
      setNames(function (prev) { return prev.map(function (x, i) { return i === idx ? val : x; }); });
      if (formErr) setFormErr('');
    }
    function removeRow(idx) {
      setNames(function (prev) { return prev.filter(function (_, i) { return i !== idx; }); });
      if (formErr) setFormErr('');
    }
    function addRow() { setNames(function (prev) { return prev.concat(['']); }); }

    var rowNodes = names.map(function (val, idx) {
      var children = [
        idx === 0
          ? e('label', { key: 'lbl', className: 'aw-add-cat-label', htmlFor: 'aw-new-cat-input-' + idx }, '新增分类')
          : e('span', { key: 'sp', className: 'aw-add-cat-label', 'aria-hidden': true }),
        e(TN.Input, {
          key: 'inp', id: 'aw-new-cat-input-' + idx, fieldid: 'new-category-input-' + idx, value: val,
          placeholder: '请输入分类名称', style: { flex: 1, minWidth: 0 }, autoFocus: idx === 0,
          onChange: function (v) { updateRow(idx, valueOf(v)); },
          onKeyDown: function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); submitCat(); } }
        })
      ];
      if (idx === 0) children.push(e('span', { key: 'slot', className: 'aw-add-cat-del-space', 'aria-hidden': true }));
      if (idx > 0) {
        children.push(e('button', {
          key: 'del', type: 'button', className: 'aw-add-cat-del', title: '删除该行', 'aria-label': '删除第' + (idx + 1) + '行分类',
          onClick: function () { removeRow(idx); }
        }, e(TN.Icon, { type: 'uf-close' })));
      }
      return e('div', { key: 'row-' + idx, className: 'aw-add-cat-row' }, children);
    });
    var modalNode = modalOpen ? e(TN.Modal, {
      key: 'add-cat-modal', visible: true, show: true, centered: true, width: 480,
      title: '新增分类', okText: '确定', cancelText: '取消',
      className: 'aw-add-cat-modal', fieldid: 'add-category-modal',
      getContainer: function () { return document.querySelector('#awRoot') || document.body; },
      onOk: submitCat, onCancel: closeModal, onClose: closeModal, onHide: closeModal
    },
      rowNodes,
      formErr ? e('div', { key: 'err', className: 'aw-add-cat-err' }, formErr) : null,
      e('div', { key: 'more', className: 'aw-add-cat-more-wrap' },
        e(TN.Button, { type: 'link', className: 'aw-add-cat-more-btn', fieldid: 'add-more-category-row', onClick: addRow }, '添加更多'))
    ) : null;
    function closeEditModal() { setEditingCat(null); setFormErr(''); }
    function submitEditModal() {
      var res = bridge.renameFlowCategory(editingCat, editName);
      if (res && res.ok) { setEditingCat(null); setFormErr(''); }
      else setFormErr((res && res.msg) || '修改失败');
    }
    var editModalNode = editingCat !== null ? e(TN.Modal, {
      key: 'edit-cat-modal', visible: true, show: true, centered: true, width: 400,
      title: '编辑分类', okText: '确定', cancelText: '取消',
      className: 'aw-add-cat-modal aw-edit-cat-modal', fieldid: 'edit-category-modal',
      getContainer: function () { return document.querySelector('#awRoot') || document.body; },
      onOk: submitEditModal, onCancel: closeEditModal, onClose: closeEditModal, onHide: closeEditModal
    },
      e('div', { className: 'aw-add-cat-row' },
        e('label', { className: 'aw-add-cat-label', htmlFor: 'aw-edit-cat-input' }, '分类名称'),
        e(TN.Input, {
          id: 'aw-edit-cat-input', fieldid: 'edit-category-input', value: editName, placeholder: '请输入分类名称',
          style: { flex: 1, minWidth: 0 }, autoFocus: true,
          onChange: function (v) { setEditName(valueOf(v)); if (formErr) setFormErr(''); },
          onKeyDown: function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); submitEditModal(); } }
        })),
      formErr ? e('div', { className: 'aw-add-cat-err' }, formErr) : null
    ) : null;
    return e(window.React.Fragment, null, panelNode, modalNode, editModalNode);
  }

  function FlowQueryView() {
    return window.React.createElement(TqQueryBar, { kind: 'flow' });
  }

  function flowActions(row, bridge) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    var visible = row.actions.map(function (a, i) {
      return linkButton(Object.assign({}, a, { fieldid: 'flow-row-' + row.key + '-action-' + i }), bridge);
    });
    if (row.confirming) {
      return [
        actionButton({ label: '确认删除', type: 'primary', danger: true, fieldid: 'flow-delete-confirm-' + row.key, onClick: function () { bridge.act('welcome-delete-confirm', row.key); } }, bridge, 'primary'),
        actionButton({ label: '取消', fieldid: 'flow-delete-cancel-' + row.key, onClick: function () { bridge.act('welcome-delete-cancel', row.key); } }, bridge)
      ];
    }
    if (row.moreActions.length === 1) {
      visible.push(linkButton(Object.assign({}, row.moreActions[0], { fieldid: 'flow-row-' + row.key + '-extra' }), bridge));
    } else if (row.moreActions.length) {
      var items = row.moreActions.map(function (a) {
        return e(TN.Menu.Item, { key: a.act, onClick: function (ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          bridge.act(a.act, a.key, a.open);
        } }, a.label);
      });
      visible.push(e(TN.Dropdown, { key: 'more', overlay: e(TN.Menu, null, items), trigger: ['click'] },
        e(TN.Button, { type: 'link', className: 'aw-tn-cell-link', fieldid: 'flow-more-' + row.key }, '更多')));
    }
    return visible;
  }

  function FlowInfoEditForm(props) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    var bridge = window.AWTinperBridge;
    var m = props.m;
    var np = window.React.useState(m.name);
    var name = np[0], setName = np[1];
    var sp = window.React.useState(m.scene);
    var scene = sp[0], setScene = sp[1];
    var ep = window.React.useState('');
    var err = ep[0], setErr = ep[1];
    function close() { bridge.closeFlowInfoEdit(); }
    function submit() {
      var res = bridge.saveFlowInfoEdit(m.flowKey, name, scene);
      if (!res.ok) setErr(res.msg || '保存失败');
    }
    return e(TN.Modal, {
      key: 'flow-info-edit-modal', visible: true, show: true, centered: true, width: 480,
      title: '编辑自动化', okText: '确定', cancelText: '取消',
      className: 'aw-add-cat-modal aw-edit-flow-modal', fieldid: 'flow-info-edit-modal',
      getContainer: function () { return document.querySelector('#awRoot') || document.body; },
      onOk: submit, onCancel: close, onClose: close, onHide: close
    },
      e('div', { key: 'r1', className: 'aw-add-cat-row' },
        e('label', { className: 'aw-add-cat-label', htmlFor: 'aw-edit-flow-name' }, e('span', { className: 'aw-req-star', 'aria-hidden': true }, '*'), '自动化名称'),
        e(TN.Input, {
          id: 'aw-edit-flow-name', fieldid: 'edit-flow-name-input', value: name, placeholder: '请输入自动化名称',
          style: err ? { flex: 1, minWidth: 0, borderColor: '#e60012' } : { flex: 1, minWidth: 0 }, autoFocus: true,
          onChange: function (v) { setName(valueOf(v)); if (err) setErr(''); },
          onKeyDown: function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); submit(); } }
        })),
      e('div', { key: 'r2', className: 'aw-add-cat-row' },
        e('label', { className: 'aw-add-cat-label', htmlFor: 'aw-edit-flow-cat' }, '分类'),
        e(TN.Select, {
          value: scene, allowClear: false, style: { flex: 1, minWidth: 0 },
          fieldid: 'edit-flow-category-select', placeholder: '请选择分类',
          onChange: function (v) { setScene(valueOf(v, scene)); if (err) setErr(''); }
        }, m.categories.map(function (c) {
          return e(TN.Select.Option, { key: c.value, value: c.value }, c.label);
        }))),
      err ? e('div', { key: 'err', className: 'aw-add-cat-err' }, err) : null);
  }

  function FlowInfoEditModalView(props) {
    var m = window.AWTinperBridge.flowInfoEditModal();
    if (!m.open) return null;
    return window.React.createElement(FlowInfoEditForm, { m: m });
  }

  function FlowTableView(props) {
    var e = window.React.createElement;
    var bridge = window.AWTinperBridge;
    var m = bridge.flowTable();
    var col = window.TinperNext.Table.Column;
    var cols = [
      e(col, { key: 'name', dataIndex: 'name', title: '自动化名称', width: 200, fixed: 'left', render: function (value, row) {
        return linkButton({ label: value, fieldid: 'flow-name-' + row.key, onClick: function () { bridge.act('welcome-open', row.key, 'canvas'); } }, bridge);
      } }),
      e(col, { key: 'desc', dataIndex: 'desc', title: '描述', width: 360, render: function (v) { return e('span', { className: 'aw-tn-desc' }, v); } }),
      e(col, { key: 'trigger', dataIndex: 'trigger', title: '触发方式', width: 190 }),
      e(col, { key: 'scene', dataIndex: 'scene', title: '分类', width: 128 }),
      e(col, { key: 'flowStatus', dataIndex: 'flowStatus', title: '流程状态', width: 104, render: function (v, row) { return statusTag(v, row.flowStatusTone); } }),
      e(col, { key: 'switchStatus', dataIndex: 'switchText', title: '启停状态', width: 96, render: function (v, row) { return v === '—' ? e('span', { className: 'aw-tn-muted' }, '—') : statusTag(v, row.switchTone); } }),
      e(col, { key: 'perm', dataIndex: 'permText', title: '权限', width: 108 }),
      e(col, { key: 'recent', dataIndex: 'recent', title: '最近运行', width: 144 }),
      e(col, { key: 'owner', dataIndex: 'owner', title: '负责人', width: 108 }),
      e(col, { key: 'actions', title: '操作', width: 236, fixed: 'right', align: 'left', render: function (_, row) {
        return e('div', { className: 'aw-tn-row-actions', onClick: function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); } }, flowActions(row, bridge));
      } })
    ];
    return e('div', { className: 'aw-tn-table-block' },
      e(window.TinperNext.Table, {
        data: m.rows,
        rowKey: 'key',
        columns: undefined,
        pagination: false,
        size: 'sm',
        rowSelection: {
          selectedRowKeys: m.selectedKeys,
          onChange: function (keys) { bridge.setFlowSelectedKeys(keys); },
          columnWidth: 36,
          fixed: 'left'
        },
        scroll: { x: 1710 },
        locale: { emptyText: e(window.TinperNext.Empty, { description: '暂无数据' }) }
      }, cols),
      m.total ? e('footer', {
        className: 'bip-pagination aw-flow-pager',
        'data-ui': 'pagination',
        'data-template': 'StandardListTinperTemplate',
        dangerouslySetInnerHTML: { __html: m.pagerHtml || '' }
      }) : null);
  }

  function RunQueryView(props) {
    var e = window.React.createElement;
    var bridge = window.AWTinperBridge;
    var m = bridge.runQuery();
    function inputField(key, placeholder, fieldid) {
      return e(window.TinperNext.Input, {
        value: m.q[key] || '',
        style: { width: 180 },
        placeholder: placeholder,
        fieldid: fieldid,
        onChange: function (v) { bridge.setRunField(key, valueOf(v)); },
        onKeyDown: function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); bridge.act('run-query'); } }
      });
    }
    var checks = m.statuses.map(function (s) {
      return e(window.TinperNext.Checkbox, {
        key: s,
        checked: m.q.status.indexOf(s) >= 0,
        fieldid: 'run-query-status-' + s,
        onChange: function (v) { bridge.setRunStatus(s, checkedOf(v, m.q.status.indexOf(s) >= 0)); }
      }, s);
    });
    return e(window.TinperNext.Form, { className: 'aw-tn-form', layout: 'horizontal', labelAlign: 'left', colon: false, fieldid: 'run-query-form', 'aria-label': '运行记录查询条件', onSubmit: function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); } },
      QueryField('运行编号', inputField('no', '请输入运行编号', 'run-query-no')),
      QueryField('自动化', inputField('flow', '请输入自动化名称', 'run-query-flow')),
      QueryField('触发来源', inputField('source', '请输入触发来源', 'run-query-source')),
      QueryField('运行状态', e('div', { className: 'aw-tn-check-group' }, checks)),
      e('div', { className: 'aw-tn-query-actions' },
        actionButton({ label: '查询', type: 'primary', fieldid: 'run-query-submit', onClick: function () { bridge.act('run-query'); } }, bridge, 'primary'),
        actionButton({ label: '重置', fieldid: 'run-query-reset', onClick: function () { bridge.act('run-reset'); } }, bridge)));
  }

  function RunTableView(props) {
    var e = window.React.createElement;
    var bridge = window.AWTinperBridge;
    var m = bridge.runTable();
    var col = window.TinperNext.Table.Column;
    var menuItems = m.columns.map(function (c) {
      return e(window.TinperNext.Menu.Item, { key: c.key, onClick: function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        bridge.setRunColumn(c.key, !c.visible);
      } }, (c.visible ? '✓ ' : '　') + c.label);
    });
    var cols = m.columns.filter(function (c) { return c.visible; }).map(function (c) {
      return e(col, { key: c.key, dataIndex: c.key, title: c.label, width: c.width, fixed: c.key === 'no' ? 'left' : undefined,
        align: c.key === 'duration' ? 'right' : 'left',
        render: function (value, row) {
          if (c.key === 'no') return linkButton({ label: value, fieldid: 'run-no-' + row.key, onClick: function () { bridge.act('welcome-open', row.flowKey, 'logs'); } }, bridge);
          if (c.key === 'status') return statusTag(value, row.statusTone);
          return value;
        } });
    });
    cols.push(e(col, { key: 'ops', title: '操作', width: 88, fixed: 'right', align: 'right', render: function (_, row) {
      return linkButton({ label: '查看', fieldid: 'run-view-' + row.key, onClick: function () { bridge.act('welcome-open', row.flowKey, 'logs'); } }, bridge);
    } }));
    return e('div', { className: 'aw-tn-table-block' },
      e('div', { className: 'aw-tn-table-toolbar' },
        e('span', { className: 'aw-tn-table-title' }, '运行记录'),
        e('div', { className: 'aw-tn-row-actions' },
          actionButton({ label: '刷新', fieldid: 'run-refresh-btn', onClick: function () { bridge.act('run-refresh'); } }, bridge),
          e(window.TinperNext.Dropdown, { overlay: e(window.TinperNext.Menu, null, menuItems), trigger: ['click'] },
            e(window.TinperNext.Button, { type: 'default', fieldid: 'run-column-settings' }, '列设置')))),
      e(window.TinperNext.Table, {
        data: m.rows,
        rowKey: 'key',
        pagination: false,
        size: 'sm',
        locale: { emptyText: e(window.TinperNext.Empty, { description: '暂无数据' }) }
      }, cols),
      m.total ? e('div', { className: 'aw-tn-pager' },
        e(window.TinperNext.Pagination, {
          current: m.page,
          pageSize: m.pageSize,
          total: m.total,
          maxButtons: 5,
          noBorder: true,
          boundaryLinks: false,
          first: false,
          last: false,
          showQuickJumper: false,
          fieldid: 'run-pagination',
          onChange: function (page) { bridge.setRunPage(page); }
        })) : null);
  }

  function useTableWidth() {
    var pair = window.React.useState(1200);
    var w = pair[0], setW = pair[1];
    var ref = window.React.useRef(null);
    window.React.useEffect(function () {
      var el = ref.current;
      if (!el) return;
      function update() { var cw = el.clientWidth; if (cw > 0) setW(function (prev) { return Math.abs(prev - cw) > 1 ? cw : prev; }); }
      update();
      if (window.ResizeObserver) {
        var ro = new ResizeObserver(update);
        ro.observe(el);
        return function () { ro.disconnect(); };
      }
    }, []);
    return [ref, w];
  }

  function TodoCardsView(props) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    var bridge = window.AWTinperBridge;
    var m = bridge.todoCards();
    var selPair = window.React.useState(null);
    var selKey = selPair[0], setSelKey = selPair[1];
    var viewPair = window.React.useState('card');
    var view = viewPair[0], setView = viewPair[1];
    var tw = useTableWidth();
    var bar = e('div', { className: 'aw-todo-view-bar' },
      e(TN.Radio.Group, {
        className: 'aw-todo-view-switch',
        selectedValue: view,
        fieldid: 'todo-view-switch',
        onChange: function (v) {
          var val = typeof v === 'string' ? v : (v && v.target ? v.target.value : '');
          if (val === 'card' || val === 'table') setView(val);
        }
      },
        e(TN.Radio.Button, { value: 'card', title: '卡片视图', 'aria-label': '卡片视图' },
          e('span', { className: 'bip-glyph', 'aria-hidden': true }, '\ue6a1')),
        e(TN.Radio.Button, { value: 'table', title: '表格视图', 'aria-label': '表格视图' },
          e('span', { className: 'bip-glyph', 'aria-hidden': true }, '\ue6be'))
      ));
    if (!m.items.length) {
      return e('div', { className: 'aw-todo-view', ref: tw[0] }, bar, e(TN.Empty, { description: '暂无待处理事项' }));
    }
    var content = null;
    if (view === 'table') {
      var tcol = TN.Table.Column;
      var descW = Math.max(180, Math.round(tw[1] - 220 - 120 - 176));
      var tcols = [
        e(tcol, { key: 'title', dataIndex: 'title', title: '自动化名称', width: 220, render: function (v, row) {
          return linkButton({ label: v, fieldid: 'todo-row-name-' + row.key, onClick: function () { bridge.act('welcome-open', row.key, 'canvas'); } }, bridge);
        } }),
        e(tcol, { key: 'kind', dataIndex: 'kind', title: '类型', width: 120, render: function (v, row) { return statusTag(v, row.tone); } }),
        e(tcol, { key: 'desc', dataIndex: 'desc', title: '说明', width: descW, render: function (v) { return e('span', { className: 'aw-tn-desc', title: v }, v); } }),
        e(tcol, { key: 'ops', title: '操作', width: 176, align: 'left', render: function (_, row) {
          var acts = (row.actions && row.actions.length ? row.actions : [{ label: row.cta, act: row.act, open: row.open }]);
          return e('div', { className: 'aw-tn-row-actions' }, acts.map(function (ba, bi) {
            return linkButton({ key: bi, label: ba.label, fieldid: 'todo-row-action-' + row.key + '-' + bi, onClick: function () { bridge.act(ba.act, row.key, ba.open); } }, bridge);
          }));
        } })
      ];
      content = e('div', { className: 'aw-tn-table-wrap' },
        e(TN.Table, { data: m.items, rowKey: 'key', pagination: false, size: 'sm', locale: { emptyText: e(TN.Empty, { description: '暂无待处理事项' }) } }, tcols));
    } else {
      content = e('div', { className: 'aw-tn-card-grid' }, m.items.map(function (item) {
        var isSel = selKey === item.key;
        var tagTone = TAG_COLORS[item.tone] || 'light';
        return e('div', {
          key: item.key,
          className: 'aw-spec-card' + (isSel ? ' is-selected' : ''),
          role: 'button',
          tabIndex: 0,
          fieldid: 'todo-card-' + item.key,
          onClick: function () { bridge.act('welcome-open', item.key, 'canvas'); }
        },
          e('div', { className: 'aw-spec-card-main' },
            e('div', { className: 'aw-spec-card-head aw-spec-card-head-lead' },
              e(TN.Tag, { colors: tagTone }, item.kind),
              e('span', { className: 'aw-spec-card-title' }, item.title)),
            e('div', { className: 'aw-spec-card-meta' },
              e('span', { className: 'aw-spec-card-line', title: item.desc }, item.desc))),
          e('div', { className: 'aw-spec-card-foot', onClick: function (ev) { ev.stopPropagation(); } },
            e('div', { className: 'aw-spec-card-btns' },
              (item.actions || [{ label: item.cta, act: item.act, open: item.open }]).map(function (ba, bi) {
                return e('button', {
                  key: bi,
                  type: 'button',
                  className: 'aw-spec-card-btn',
                  fieldid: 'todo-card-action-' + item.key + '-' + bi,
                  onClick: function (ev) { ev.preventDefault(); bridge.act(ba.act, item.key, ba.open); }
                }, ba.label);
              })),
            (item.actions && item.actions.length > 1) ? null :
            e('span', { className: 'aw-spec-card-arrow', 'aria-hidden': true },
              e('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none' },
                e('path', { d: 'M6 3.5L10.5 8L6 12.5', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round'})))));
      }));
    }
    return e('div', { className: 'aw-todo-view', ref: tw[0] }, bar, content);
  }

  function TrySectionView(props) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    var bridge = window.AWTinperBridge;
    var m = bridge.tryExamples();
    var selPair = window.React.useState(null);
    var selKey = selPair[0], setSelKey = selPair[1];
    function onFill(item) {
      setSelKey(item.id);
      bridge.fillWelcomePrompt(item.prompt);
    }
    if (!m.items.length) return e(TN.Empty, { description: '暂无示例' });
    return e('div', { className: 'aw-try-card-grid' }, m.items.map(function (item) {
      return e('div', {
        key: item.id,
        className: 'aw-spec-card' + (selKey === item.id ? ' is-selected' : ''),
        role: 'button',
        tabIndex: 0,
        fieldid: 'try-card-' + item.id,
        onClick: function () { onFill(item); }
      },
        e('div', { className: 'aw-spec-card-main' },
          e('div', { className: 'aw-spec-card-head aw-spec-card-head-lead' },
            e('span', { className: 'yw-cap-tag', 'data-tone': item.tone }, item.kind),
            e('span', { className: 'aw-spec-card-title' }, item.title)),
          e('div', { className: 'aw-spec-card-meta' },
            e('span', { className: 'aw-spec-card-line', title: item.desc }, item.desc))),
        e('div', { className: 'aw-spec-card-foot', onClick: function (ev) { ev.stopPropagation(); } },
          e('div', { className: 'aw-spec-card-btns' },
            e('button', {
              type: 'button',
              className: 'aw-spec-card-btn',
              fieldid: 'try-card-fill-' + item.id,
              onClick: function (ev) { ev.preventDefault(); onFill(item); }
            }, '填入需求'))));
    }));
  }

  function BtnView(props) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    var iconOnly = !!props.iconType && !!TN.Icon;
    var spec = {
      type: props.btype === 'primary' ? 'primary' : 'default',
      danger: props.btype === 'danger',
      disabled: !!props.disabled,
      fieldid: props.fieldid || undefined,
      className: iconOnly ? ((props.className || '') + ' aw-tn-icon-btn').trim() : (props.className || undefined),
      title: props.title || undefined,
      'aria-label': iconOnly ? (props.title || props.label) : undefined,
      onClick: function (ev) { if (ev && typeof ev.preventDefault === 'function') ev.preventDefault(); }
    };
    if (props.size) spec.size = props.size;
    if (props.minWidth) spec.style = { minWidth: Number(props.minWidth), padding: '0 6px' };
    if (iconOnly) {
      spec.style = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, minWidth: 28, height: 28, padding: 0 };
      return e(TN.Button, spec, e(TN.Icon, { type: props.iconType }));
    }
    return e(TN.Button, spec, props.label);
  }

  function TagView(props) {
    var e = window.React.createElement;
    var TN = window.TinperNext;
    return e(TN.Tag, { colors: TAG_COLORS[props.tone] || 'light', fieldid: props.fieldid || undefined }, props.label);
  }

  window.AWTinperIslands = {
    refresh: function (scope) {
      if (!depsReady()) return;
      var bridge = window.AWTinperBridge;
      var e = window.React.createElement;
      var host = scope && scope.querySelectorAll ? scope : document;
      var slots = host.querySelectorAll('[data-region=tinper-status-select],[data-region=tinper-sort-select],[data-region=tinper-run-select],[data-region=tinper-flow-select],[data-region=tinper-bulk],[data-region=tn-btn],[data-region=tn-tag],[data-region=tinper-flow-query],[data-region=run-tq-query],[data-region=tinper-flow-table],[data-region=tinper-run-query],[data-region=tinper-run-table],[data-region=tinper-todo-cards],[data-region=tinper-try-section],[data-region=tinper-todo-query],[data-region=tinper-empty],[data-region=tinper-flow-side-menu],[data-region=tinper-flow-info-modal]');
      Array.prototype.forEach.call(slots, function (slot) {
        var region = slot.getAttribute('data-region');
        var el = null;
        if (region === 'tinper-status-select' || region === 'tinper-sort-select') {
          if (bridge && typeof bridge.tools === 'function') {
            var tools = bridge.tools();
            if (region === 'tinper-status-select') {
              el = simpleSelect({ value: tools.statusValue, options: tools.statusOptions, onChange: function (value) { bridge.setStatus(value); } });
            } else {
              el = simpleSelect({ value: tools.sortValue, options: tools.sorts, onChange: function (value) { bridge.setSort(value); } });
            }
          }
        } else if (region === 'tinper-run-select' && bridge && typeof bridge.runLogPick === 'function') {
          var pick = bridge.runLogPick();
          el = e(window.TinperNext.Select, {
            value: pick.value,
            allowClear: false,
            showArrow: true,
            style: { width: '100%' },
            dropdownMatchSelectWidth: false,
            dropdownStyle: { minWidth: 304, maxWidth: 440 },
            getPopupContainer: function (trigger) { return trigger.closest('dialog') || document.body; },
            fieldid: 'runlog-run-select',
            onChange: function (v) { bridge.setRunLogRun(valueOf(v, pick.value)); }
          }, pick.options.map(function (opt) {
            return e(window.TinperNext.Select.Option, { key: opt.value, value: opt.value }, opt.label);
          }));
        } else if (region === 'tinper-flow-select' && bridge && typeof bridge.flowSelect === 'function') {
          var fs = bridge.flowSelect();
          el = e(window.TinperNext.Select, {
            value: fs.value,
            optionLabelProp: 'label',
            allowClear: false,
            showArrow: true,
            className: 'aw-tn-flow-select',
            dropdownClassName: 'custom-options',
            style: { width: '100%' },
            dropdownMatchSelectWidth: false,
            dropdownStyle: { minWidth: 288, maxWidth: 380 },
            fieldid: 'flow-switch-select',
            onChange: function (v) { bridge.switchFlow(valueOf(v, fs.value)); }
          }, fs.options.map(function (opt) {
            return e(window.TinperNext.Select.Option, { key: opt.value, value: opt.value, label: opt.label },
              [e('h3', { key: 'title' }, opt.label), e('span', { key: 'sub' }, opt.sub)]);
          }));
        } else if (region === 'tinper-bulk' && bridge && typeof bridge.bulk === 'function') {
          el = e(BulkView, { bulk: bridge.bulk() });
        } else if (region === 'tinper-flow-query' && bridge && typeof bridge.flowQuery === 'function') {
          el = e(FlowQueryView, {});
        } else if (region === 'run-tq-query' && bridge && typeof bridge.runQuery === 'function') {
          el = e(TqQueryBar, { kind: 'run' });
        } else if (region === 'tinper-flow-table' && bridge && typeof bridge.flowTable === 'function') {
          el = e(FlowTableView, {});
        } else if (region === 'tinper-run-query' && bridge && typeof bridge.runQuery === 'function') {
          el = e(RunQueryView, {});
        } else if (region === 'tinper-run-table' && bridge && typeof bridge.runTable === 'function') {
          el = e(RunTableView, {});
        } else if (region === 'tinper-todo-cards' && bridge && typeof bridge.todoCards === 'function' && window.TinperNext.Card) {
          el = e(TodoCardsView, {});
        } else if (region === 'tinper-try-section' && bridge && typeof bridge.tryExamples === 'function') {
          el = e(TrySectionView, {});
        } else if (region === 'tinper-todo-query') {
          el = e(TqQueryBar, { kind: 'todo' });
        } else if (region === 'tinper-flow-side-menu' && bridge && typeof bridge.flowSideMenu === 'function') {
          el = e(FlowSideMenuView, {});
        } else if (region === 'tinper-flow-info-modal') {
          el = e(FlowInfoEditModalView, {});
        } else if (region === 'tinper-empty' && window.TinperNext.Empty) {
          var ep = { description: slot.getAttribute('data-empty-desc') || '暂无数据' };
          if (slot.getAttribute('data-empty-image')) ep.image = slot.getAttribute('data-empty-image');
          el = e(window.TinperNext.Empty, ep);
        } else if (region === 'tn-btn') {
          el = e(BtnView, {
            btype: slot.getAttribute('data-btype') || 'secondary',
            disabled: slot.hasAttribute('data-disabled'),
            size: slot.getAttribute('data-size') || undefined,
            minWidth: slot.getAttribute('data-min-width') || undefined,
            className: slot.getAttribute('data-cls') || undefined,
            iconType: slot.getAttribute('data-icon') || undefined,
            title: slot.getAttribute('title') || slot.getAttribute('aria-label') || undefined,
            fieldid: slot.getAttribute('fieldid') || (slot.getAttribute('data-act') ? 'tn-btn-' + slot.getAttribute('data-act') : undefined),
            label: (slot.textContent || '').trim()
          });
        } else if (region === 'tn-tag') {
          el = e(TagView, {
            tone: slot.getAttribute('data-tone'),
            fieldid: slot.getAttribute('fieldid') || undefined,
            label: (slot.textContent || '').trim()
          });
        }
        if (el || region === 'tinper-bulk') getRoot(slot).render(el);
      });
    }
  };
})();
