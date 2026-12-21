(function (UI) {
  let overflowIndex=0;
  function activate(root, key) {
    root.dataset.active = key;
    root.querySelectorAll(':scope > [role="tablist"] [role="tab"]').forEach(tab => {
      const active = tab.dataset.tab === key;
      tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active ? 0 : -1;
    });
    root.querySelectorAll(':scope > [role="tabpanel"]').forEach(panel => { panel.hidden = panel.dataset.panel !== key; });
    UI.emit(root, 'ui:tab', { key });
  }
  function initDetailTabOverflow(root){
    if(root.dataset.tabs!=='detail')return;
    const list=root.querySelector(':scope > [role="tablist"]');if(!list)return;
    const tabs=[...list.querySelectorAll(':scope > [role="tab"]')];if(!tabs.length)return;
    const more=document.createElement('div');more.className='bip-dropdown bip-detail-tabs-overflow';more.dataset.ui='dropdown';more.hidden=true;
    const id=`detail-tabs-more-${++overflowIndex}`;
    more.innerHTML=`<button type="button" class="bip-button bip-icon bip-borderless" data-action="dropdown" aria-label="更多子表页签" aria-expanded="false" aria-controls="${id}"><span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs.more};</span></button><div popover="auto" id="${id}" data-menu class="bip-menu bip-detail-overflow-menu bip-detail-tabs-overflow-menu"></div>`;
    list.append(more);UI.mount(more);
    const panel=more.querySelector(':scope > [data-menu]');
    const reflow=()=>{
      if(panel.matches(':popover-open'))panel.hidePopover();
      tabs.forEach(tab=>tab.hidden=false);more.hidden=true;panel.replaceChildren();
      const overflows=()=>list.scrollWidth>list.clientWidth+1;
      if(!overflows())return;
      more.hidden=false;
      const active=tabs.find(tab=>tab.getAttribute('aria-selected')==='true');
      const hidden=[];
      for(const tab of [...tabs].reverse()){
        if(!overflows())break;
        if(tab===active)continue;
        tab.hidden=true;hidden.unshift(tab);
      }
      for(const tab of hidden){
        const item=document.createElement('button');item.type='button';item.className='bip-button';item.dataset.action='detail-tab-overflow';item.dataset.tabKey=tab.dataset.tab;item.setAttribute('role','menuitem');item.setAttribute('aria-current',String(tab===active));item.textContent=tab.textContent.trim();panel.append(item);
      }
    };
    let queued=false;const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;reflow();});};
    new ResizeObserver(schedule).observe(list);root.addEventListener('ui:tab',schedule);document.fonts.ready.then(schedule);schedule();
  }
  UI.register('tabs', root => {activate(root, root.dataset.active || root.querySelector('[data-tab]')?.dataset.tab);initDetailTabOverflow(root);});
  UI.on('tab', target => activate(target.closest('[data-ui="tabs"]'), target.dataset.tab));
  UI.on('detail-tab-overflow',target=>{const root=target.closest('[data-ui="tabs"][data-tabs="detail"]'),tab=[...root.querySelectorAll(':scope > [role="tablist"] > [role="tab"]')].find(item=>item.dataset.tab===target.dataset.tabKey);tab?.click();target.closest('[data-menu]')?.hidePopover();});
  UI.on('tab-key', (target, event) => {
    const tabs = [...target.closest('[role="tablist"]').querySelectorAll('[role="tab"]')];
    let index = tabs.indexOf(target);
    if (event.key === 'ArrowRight') index = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') index = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = tabs.length - 1;
    else return;
    event.preventDefault(); tabs[index].click(); tabs[index].focus();
  });
  function initFlowNavOverflow(nav,index){
    const items=[...nav.querySelectorAll(':scope > button[data-action="flow-anchor"]')];if(!items.length)return;
    const more=document.createElement('div');more.className='bip-dropdown bip-flow-nav-overflow';more.dataset.ui='dropdown';more.hidden=true;
    const id=`flow-nav-more-${index}`;
    more.innerHTML=`<button type="button" class="bip-button bip-icon bip-borderless" data-action="dropdown" aria-label="更多分组" aria-expanded="false" aria-controls="${id}"><span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs.more};</span></button><div popover="auto" id="${id}" data-menu class="bip-menu bip-flow-nav-overflow-menu"></div>`;
    nav.append(more);UI.mount(more);
    const panel=more.querySelector(':scope > [data-menu]');
    const reflow=()=>{
      if(panel.matches(':popover-open'))panel.hidePopover();items.forEach(item=>item.hidden=false);more.hidden=true;panel.replaceChildren();
      const overflows=()=>nav.scrollWidth>nav.clientWidth+1;if(!overflows())return;more.hidden=false;
      const hidden=[];for(const item of [...items].reverse()){if(!overflows())break;item.hidden=true;hidden.unshift(item);}
      for(const item of hidden){const choice=document.createElement('button');choice.type='button';choice.className='bip-button';choice.dataset.action='flow-anchor';choice.dataset.key=item.dataset.key;choice.setAttribute('role','menuitem');choice.setAttribute('aria-current',item.getAttribute('aria-current')||'false');choice.textContent=item.textContent.trim();panel.append(choice);}
    };
    let queued=false;const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;reflow();});};
    new ResizeObserver(schedule).observe(nav);document.fonts.ready.then(schedule);schedule();
  }
  document.addEventListener('DOMContentLoaded',()=>document.querySelectorAll('.bip-flow-nav').forEach((nav,index)=>initFlowNavOverflow(nav,index+1)));
})(window.DeliveryUI);
