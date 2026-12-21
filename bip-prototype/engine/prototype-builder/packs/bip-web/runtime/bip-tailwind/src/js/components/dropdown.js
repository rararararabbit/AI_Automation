(function (UI) {
  function positionDropdown(panel, anchor, gap = 4) {
    const bounds = anchor.getBoundingClientRect();
    const rect = panel.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth || innerWidth;
    const viewportHeight = document.documentElement.clientHeight || innerHeight;
    const left = Math.max(8, Math.min(bounds.left, viewportWidth - rect.width - 8));
    const preferredTop = bounds.bottom + gap;
    const maxTop = viewportHeight - rect.height - 8;
    const top = preferredTop <= maxTop
      ? preferredTop
      : bounds.top - rect.height - gap >= 8
        ? bounds.top - rect.height - gap
        : Math.max(8, maxTop);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  UI.positionDropdown = positionDropdown;
  UI.on('dropdown', target => {
    const panel = document.getElementById(target.getAttribute('aria-controls'));
    if (!panel) return;
    const detailCreate = !!target.closest('.bip-create-split');
    const dropdown = target.closest('[data-ui="dropdown"]');
    const anchor = target.dataset.dropdownAnchor ? dropdown?.querySelector(target.dataset.dropdownAnchor) : target;
    const positionAnchor = detailCreate ? target.closest('.bip-split') : anchor || target;
    const gap = Number.isFinite(Number(target.dataset.dropdownGap)) && target.hasAttribute('data-dropdown-gap')
      ? Number(target.dataset.dropdownGap)
      : 4;
    const bounds = positionAnchor.getBoundingClientRect();
    if(detailCreate)panel.style.minWidth = `${Math.ceil(bounds.width)}px`;
    panel.style.position = 'fixed';
    panel.style.inset = 'auto';
    panel.style.margin = '0';
    panel.togglePopover();
    if (panel.matches(':popover-open')) positionDropdown(panel, positionAnchor, detailCreate ? 4 : gap);
  });
  UI.register('dropdown', root => {
    const panel = root.querySelector('[data-menu]');
    panel.addEventListener('toggle', event => {root.querySelector('[data-action="dropdown"]').setAttribute('aria-expanded', String(event.newState === 'open'));if(panel.id==='list-schemes')UI.refreshNativeList?.();});
    panel.addEventListener('click', event => { if (event.target.closest('button,a') && !event.target.closest('[data-action="dropdown"],[data-submenu-trigger]')) panel.hidePopover(); });
    root.addEventListener('keydown',event=>{
      // A handled child-menu key must not also move or close the parent menu.
      if(event.defaultPrevented)return;
      const trigger=root.querySelector('[data-action="dropdown"]');
      if(event.target===trigger&&['ArrowDown','ArrowUp'].includes(event.key)){
        event.preventDefault();if(!panel.matches(':popover-open'))trigger.click();
        const items=[...panel.querySelectorAll('button:not(:disabled),a,input')].filter(n=>n.getClientRects().length);(event.key==='ArrowDown'?items[0]:items.at(-1))?.focus();return;
      }
      if(!panel.contains(event.target))return;
      if(event.key==='Escape'){event.preventDefault();panel.hidePopover();trigger.setAttribute('aria-expanded','false');trigger.focus();return;}
      const items=[...panel.querySelectorAll('button:not(:disabled),a,input')].filter(n=>n.getClientRects().length);let index=items.indexOf(document.activeElement);
      if(event.key==='ArrowDown')index=(index+1)%items.length;else if(event.key==='ArrowUp')index=(index+items.length-1)%items.length;else if(event.key==='Home')index=0;else if(event.key==='End')index=items.length-1;else return;
      event.preventDefault();items[index]?.focus();
    });
  });
})(window.DeliveryUI);
