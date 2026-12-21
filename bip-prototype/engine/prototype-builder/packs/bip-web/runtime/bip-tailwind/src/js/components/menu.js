(function (UI) {
  UI.on('menu', target => {
    const menu = target.closest('[data-ui="menu"]');
    menu.querySelectorAll('[data-action="menu"]').forEach(item => item.setAttribute('aria-current', String(item === target)));
    UI.emit(menu, 'ui:menu', { key: target.dataset.key });
  });
})(window.DeliveryUI);
