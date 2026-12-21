(function (UI) {
  UI.popover = (anchor, content, { width, placement = 'bottom', label, restore } = {}) => {
    document.querySelectorAll('[data-ui="popover"]').forEach(node => { if (!node.contains(anchor)) node.hidePopover(); });
    const node = document.createElement('div');
    node.className = 'bip-popover'; node.dataset.ui = 'popover'; node.dataset.placement = placement;
    node.setAttribute('popover', 'auto'); node.setAttribute('role', 'dialog'); node.setAttribute('aria-label', label);
    node.style.width = `${width}px`;
    node.innerHTML = '<span class="bip-popover-arrow"></span><div class="bip-popover-inner"></div>';
    node.querySelector('.bip-popover-inner').append(content);
    (anchor.closest('[data-ui="popover"], dialog[open], [data-synced-query]') || document.body).append(node); node.showPopover();
    node.resize = nextWidth => {
      width=nextWidth;node.style.width=`${width}px`;
    const bounds = anchor.getBoundingClientRect(), box = node.getBoundingClientRect();
    const x = placement === 'bottomRight' ? bounds.right - width : placement === 'bottomLeft' ? bounds.left : bounds.left + bounds.width / 2 - width / 2;
    const y = placement === 'top' ? bounds.top - box.height - 4 : bounds.bottom + 4;
    node.style.left = `${Math.floor(Math.max(8, Math.min(x, innerWidth - width - 8)))}px`;
    node.style.top = `${Math.floor(Math.max(8, Math.min(y, innerHeight - box.height - 8)))}px`;
    node.querySelector('.bip-popover-arrow').style.left = `${Math.max(12, Math.min(bounds.left + bounds.width / 2 - parseFloat(node.style.left), width - 12))}px`;
    };
    node.resize(width);
    node.close = () => node.hidePopover();
    node.addEventListener('toggle', event => {
      if (event.newState !== 'closed') return;
      node.remove(); if (restore) restore(); else if (anchor.isConnected) anchor.focus();
    });
    UI.mount(node);
    return node;
  };
  UI.on('popover-cancel', target => target.closest('[data-ui="popover"]').close());
  UI.on('popover-apply', target => target.closest('[data-ui="popover"]').apply());
})(window.DeliveryUI);
