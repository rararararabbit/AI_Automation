/* 标准详情编辑页逻辑（mobile-detail-edit）
   对应上游 src/pages/standard-detail-edit：
   表单校验（供应商/仓库必填）→ 校验异常 Dialog；查看更多展开；
   附件上传（ImageUploader）；保存后 Toast + 切换只读 */
(function () {
  'use strict';
  const UI = window.MobileUI;

  window.MobileApp = window.MobileApp || {};
  window.MobileApp.start = function () {
    const ctx = UI.dataset('detail-edit');
    if (!ctx) return UI.error(new Error('缺少 detail-edit 数据源'));

    const app = UI.$('.tma-app');
    const record = Object.assign({}, ctx.record);
    const readOnly = app.getAttribute('data-mode') === 'browse';
    let more = false;

    const sources = { orgs: ctx.orgs, stores: ctx.stores, names: ctx.names };
    const textOf = (value, list) => (list.find(x => x.value === value) || {}).text || '';

    /* ---------- 值渲染 ---------- */
    const paint = () => {
      UI.$('[data-field="OrderNo"] .mt-input-box').value = record.OrderNo || '';
      UI.$('[data-field="VenderName"] [data-value-text]').textContent = textOf(record.VenderName, ctx.orgs) || '请选择';
      UI.$('[data-field="PurchaserGroup"] [data-value-text]').textContent = textOf(record.PurchaserGroup, ctx.stores) || '请选择';
      UI.$('[data-field="PurchaserName"] [data-value-text]').textContent = textOf(record.PurchaserName, ctx.names) || '请选择';
      UI.$('[data-field="CreateTime"] [data-value-text]').value = record.CreateTime || '';
      const phone = UI.$('[data-field="PurchaserPhone"] [data-value-input]');
      const remark = UI.$('[data-field="Remark"] [data-value-input]');
      if (phone) phone.value = record.PurchaserPhone || '';
      if (remark) remark.value = record.Remark || '';
      UI.$$('[data-more]').forEach(node => { node.classList.toggle('mt-form-item-hidden', !more); });
      UI.$('[data-more-text]').textContent = more ? '收起更多' : '查看更多';
      const icon = UI.$('[data-action="toggle-more"] use');
      if (icon) icon.setAttribute('xlink:href', more ? '#icon-arcchevron-up' : '#icon-arcchevron-down');
      app.style.setProperty('--tma-bottom-height', readOnly ? '1rem' : '1.24rem');
      const title = UI.$('.mt-navbar-title-text');
      if (title) title.textContent = (ctx.navTitle && ctx.navTitle[app.getAttribute('data-mode') || 'edit']) || '标准详情编辑示例';
    };

    /* ---------- 交互 ---------- */
    UI.on('toggle-more', () => { more = !more; paint(); });

    UI.on('open-picker', node => {
      if (readOnly) return;
      const control = node.closest('[data-source]');
      const field = control.closest('[data-field]').getAttribute('data-field');
      const list = sources[control.getAttribute('data-source')] || [];
      UI.picker({
        title: control.getAttribute('data-title') || '请选择',
        columns: list,
        value: record[field],
        onConfirm: value => {
          record[field] = value;
          paint();
          UI.toast('已选择：' + textOf(value, list));
        },
      });
    });

    UI.on('open-date', () => {
      if (readOnly) return;
      UI.datePicker({
        title: '选择单据日期',
        value: record.CreateTime,
        onConfirm: value => { record.CreateTime = value + ' 00:00:00'; paint(); },
      });
    });

    UI.on('add-material', () => UI.toast('添加物料（示例）'));
    UI.on('scan', () => UI.toast('扫一扫（示例）'));
    UI.on('more-actions', () => UI.actionSheet({
      items: [
        { text: '批量添加', onClick: () => UI.toast('批量添加（示例）') },
        { text: '清空明细', danger: true, onClick: () => UI.confirm('确定清空全部明细吗？', () => UI.toast('已清空', 'success'), { confirmText: '清空', danger: true }) },
      ],
    }));
    UI.on('nav-back', () => {
      if (readOnly) return UI.toast('返回上一页（示例）');
      UI.confirm('离开后未保存的内容将丢失，确定离开吗？', () => UI.toast('已离开（示例）'), { title: '提示', confirmText: '确定' });
    });

    UI.on('cancel', () => UI.confirm('确定放弃当前编辑内容吗？', () => UI.toast('已取消（示例）'), { confirmText: '放弃' }));

    UI.on('save-new', () => UI.toast('保存成功，已新增（示例）', 'success'));

    UI.on('upload', () => UI.toast('上传附件（示例）'));

    UI.on('save', () => {
      const missing = [];
      if (!record.VenderName) missing.push('供应商');
      if (!record.PurchaserGroup) missing.push('仓库');
      if (missing.length) {
        UI.dialog({
          title: '校验异常',
          content: `以下数据项校验失败：${missing.join('、')}`,
          actions: [{ text: '关闭', primary: true }],
        });
        return;
      }
      UI.toast('保存成功', 'success');
      app.setAttribute('data-mode', 'browse');
      paint();
    });

    paint();
    if (readOnly) UI.$$('[data-action="open-picker"],[data-action="open-date"]').forEach(n => n.setAttribute('aria-disabled', 'true'));
  };
})();
