// One generic transition handler for every declared lifecycle. The state machine
// itself comes from the plan; nothing here knows a specific business status.
(function (UI) {
  const statusField = model => model.lifecycle?.statusField;
  const currentStatus = (model, row) => String(row?.[statusField(model)] ?? '');

  UI.lifecycleMovesFor = (model, row) => {
    if (!model?.lifecycle || !row) return [];
    const status = currentStatus(model, row);
    return model.lifecycle.transitions
      .map((move, index) => ({ move, index }))
      .filter(({ move }) => move.from.map(String).includes(status));
  };

  const stateLabel = (model, value) => UI.optionLabel((model.lifecycle.states || []).find(state => String(state.value) === String(value)) ?? value) || '空';
  const blockedReason = (model, move, rows) => {
    if (!rows.length) return `请先选择记录，再执行「${move.label}」`;
    const current = [...new Set(rows.map(row => stateLabel(model, currentStatus(model, row))))].join('、');
    const allowed = move.from.map(value => stateLabel(model, value)).join('、');
    return `所选记录当前状态为${current}，不能执行「${move.label}」；仅${allowed}状态可执行`;
  };

  function transition(target) {
    const model = UI.model;
    if (!model.lifecycle) return UI.message('当前页面未声明状态流转', 'warning');
    const index = Number(target.dataset.transition);
    const move = model.lifecycle.transitions[index];
    if (!move) return UI.message('该流转已从规划中移除，请重新生成交付', 'warning');
    const table = UI.tables.get('main-table');
    const ids = target.dataset.id ? [target.dataset.id] : [...(table?.selected || [])];
    const rows = ids.map(id => UI.records.find(row => row.id === id));
    const candidates = rows.filter(Boolean);
    if (ids.length && candidates.length !== ids.length) return UI.message('所选记录已更新或删除，请刷新后重新选择', 'warning');
    if (!candidates.length) return UI.message(blockedReason(model, move, candidates), 'warning');
    const applicable = candidates.filter(row => move.from.map(String).includes(currentStatus(model, row)));
    if (!applicable.length) {
      return UI.message(blockedReason(model, move, candidates), 'warning');
    }
    if (applicable.length !== candidates.length) {
      const rejected = candidates.filter(row => !applicable.includes(row)).map(row => `${UI.recordLabel(row)}（${stateLabel(model, currentStatus(model, row))}）`).join('、');
      const allowed = move.from.map(value => stateLabel(model, value)).join('、');
      return UI.message(`「${move.label}」未执行：${rejected}不符合条件；仅${allowed}状态可执行，请调整所选记录`, 'warning');
    }
    const expected=applicable.map(row=>JSON.parse(JSON.stringify(row)));
    const apply = () => UI.withBusinessWrite(() => {
      try {
        const latest = model.businessProduction ? UI.latestBusinessRows() : UI.records;
        for (const old of expected) if (!UI.sameBusinessRecord(latest.find(row => row.id === old.id), old)) throw new Error('选中记录已更新或删除，请刷新后重试');
        const applicableIds = new Set(expected.map(row => row.id));
        const next = latest.map(row => applicableIds.has(row.id) ? { ...row, [statusField(model)]: move.to } : row);
        if (model.businessProduction) UI.writeBusinessRows(next);
        else {
          const previous = UI.records; UI.records = next;
          if (!UI.persist()) { UI.records = previous; throw new Error('状态更新失败：无法保存数据，原状态已保留'); }
        }
        if (target.closest?.('[data-document-support]') && !UI.editing && applicableIds.has(UI.current?.id)) {
          UI.current=structuredClone(next.find(row=>row.id===UI.current.id));
          UI.original=structuredClone(UI.current);
          UI.refresh();
        }
        if (table) { table.render(); syncToolbar(); }
        UI.message(`「${move.label}」已更新 ${applicable.length} 条记录状态`);
      } catch (error) { UI.message(error.message, 'warning'); }
    });
    if (move.danger) return UI.confirm(move.label, `确定对 ${applicable.length} 条记录执行「${move.label}」？`, apply);
    return apply();
  }

  // Keep commands clickable while deriving their tooltip from the same
  // all-records state guard used by the click handler.
  function syncToolbar() {
    if (!UI.model?.lifecycle) return;
    const buttons = document.querySelectorAll('.bip-toolbar [data-action="record-transition"]');
    if (!buttons.length) return;
    const table = UI.tables?.get('main-table');
    // Before the table exists, clicks explain that a selection is required.
    const selected = table ? [...table.selected].map(id => UI.records.find(row => row.id === id)).filter(Boolean) : [];
    for (const button of buttons) {
      const move = UI.model.lifecycle.transitions[Number(button.dataset.transition)];
      if (!move) continue;
      const available = selected.length > 0 && selected.every(row => move.from.map(String).includes(currentStatus(UI.model, row)));
      // Business commands remain discoverable and clickable. The same state
      // guard explains the actual restriction when the user activates one.
      button.disabled = false;
      button.removeAttribute('aria-disabled');
      button.title = available ? move.label : blockedReason(UI.model, move, selected);
    }
  }
  UI.syncLifecycleToolbar = syncToolbar;

  UI.on('record-transition', target => transition(target));
  // No target test here: selecting a row re-renders the table, so by the time a
  // bubbled change event reaches the document its target has been detached.
  // syncToolbar is a no-op on pages without a declared lifecycle.
  document.addEventListener('change', () => syncToolbar());
  // Synchronize the initial tooltip without disabling the commands.
  syncToolbar();
  document.addEventListener('DOMContentLoaded', syncToolbar);
})(window.DeliveryUI);
