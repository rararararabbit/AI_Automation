(function (UI) {
  UI.on('collapse', target => {
    const panel = document.getElementById(target.getAttribute('aria-controls'));
    panel.hidden = !panel.hidden;
    target.setAttribute('aria-expanded', String(!panel.hidden));
  });
})(window.DeliveryUI);
