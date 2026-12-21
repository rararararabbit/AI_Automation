(function () {
  'use strict';
  const UI = window.MobileUI;
  UI.on('record-collection-toggle', button => {
    const expanded = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(expanded));
    button.closest('[data-collection]').querySelector('[data-collection-content]').hidden = !expanded;
  });
  // 批改与批量选择由业务适配层提供，静态预览明确反馈未接入状态。
  for (const action of ['batch', 'select']) UI.on('record-collection-' + action, button => {
    const panel = button.closest('[data-collection]');
    UI.emit(panel, 'collection-' + action, {key:panel.dataset.collection});
    UI.toast(action === 'batch' && !panel.querySelector('[data-collection-rows]').children.length ? '请先添加采购明细' : '静态模板预览，尚未接入此业务操作', 'info');
  });
  UI.on('record-collection-more', button => {
    const panel = button.closest('[data-collection]');
    const items = [['stock', '存量查询'], ['latest-price', '最新价查询'], ['price-list', '价表查询'], ['delete', '删除']];
    const menu = UI.popup({body: `<div class="mt-action-sheet"><div class="mt-action-sheet-button-list">${items.map(([action, text]) => `<div class="mt-action-sheet-button-item-wrapper"><button type="button" class="mt-button mt-action-sheet-button-item" data-collection-menu-action="${action}"><span class="mt-action-sheet-button-item-name">${text}</span></button></div>`).join('')}</div><div class="mt-safe-area mt-safe-area-position-bottom"></div></div>`});
    menu.node.classList.add('mt-action-sheet-popup', 'mobile-collection-menu');
    menu.node.setAttribute('role', 'dialog');
    menu.node.setAttribute('aria-label', '采购明细操作');
    menu.node.querySelectorAll('[data-collection-menu-action]').forEach(item => item.addEventListener('click', () => {
      menu.close();
      UI.emit(panel, 'collection-menu-action', {key: panel.dataset.collection, action: item.dataset.collectionMenuAction});
    }));
    UI.emit(panel, 'collection-more', {key: panel.dataset.collection});
  });
  document.addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-action="record-more"],[data-action="record-pick"]')) {
      event.preventDefault(); event.target.click();
    }
  });
})();
