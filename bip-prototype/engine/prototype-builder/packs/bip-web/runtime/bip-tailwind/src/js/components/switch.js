(function (UI) {
  UI.on('switch', target => {
    const checked = target.getAttribute('aria-checked') !== 'true';
    target.setAttribute('aria-checked', String(checked)); UI.emit(target, 'ui:switch', { checked });
  });
})(window.DeliveryUI);
