(function(UI){
  const e=UI.escape,glyph=name=>`<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[name]};</span>`;
  // Only declared, visible actions participate in the layout. Key semantics,
  // not their labels, define the stable edit/copy -> state -> other -> delete order.
  UI.orderedRowActions=items=>(items||[]).filter(item=>!item.hidden).map((item,index)=>({item,index})).sort((a,b)=>{
    const rank=key=>key==='edit'?0:key==='copy'?1:key==='delete'?4:/^transition-\d+$/.test(key)?2:3;
    return rank(a.item.key)-rank(b.item.key)||a.index-b.index;
  }).map(({item})=>item);
  UI.rowActionLayout=(items,mode='text')=>{
    items=UI.orderedRowActions(items);
    const text=mode==='text'||mode===true&&items.length===1,isFolded=mode===true;
    const count=text?(items.length<=6?items.length:5):isFolded?0:2;
    return {items,text,isFolded,inline:items.slice(0,count),menu:items.slice(count)};
  };
  // Measure the actual rendered controls with the current page's fonts, gaps
  // and trigger. One measured value drives cells, colgroups and resize bounds.
  UI.rowActionColumnMetrics=(table,htmls)=>{
    const present=htmls.filter(Boolean);
    if(!present.length)return {width:0,minWidth:0};
    const probe=document.createElement('div');
    probe.setAttribute('aria-hidden','true');
    probe.style.cssText='position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;display:flex;flex-direction:column;align-items:flex-start;width:max-content;max-width:none';
    probe.innerHTML=present.join('');table.root.append(probe);
    const content=Math.max(...[...probe.children].map(node=>node.getBoundingClientRect().width));
    probe.remove();
    const minWidth=Math.max(40,Math.ceil(content+24));
    return {width:Math.max(minWidth,table.nativeOperationWidth||0),minWidth};
  };
  const actions=table=>UI.orderedRowActions(UI.model.tables[table.root.id].rowActions||[]);
  UI.nativeRowActionsHTML=(table,row,mode=false)=>{
    const {items,text,isFolded,inline,menu}=UI.rowActionLayout(actions(table),mode);
    if(!items.length)return '';
    const itemHTML=(item,inMenu)=>`<button type="button" ${inMenu?'role="menuitem"':`class="${text?'bip-row-link':'bip-native-row-button'}"`} data-native-row-operation="${e(item.key)}" data-row-action="${e(item.key)}" data-id="${e(row.id)}" aria-label="${e(item.text)} ${e(UI.recordLabel(row,{table}))}" ${!UI.model.businessProduction&&item.otherProps?.disabled?'disabled':''}>${e(item.text)}</button>`;
    const tip=isFolded?'展开为悬停按钮':'收起为常驻按钮';
    const trigger=text
      ? `<button type="button" class="bip-row-more-trigger" aria-label="更多操作 ${e(UI.recordLabel(row,{table}))}" aria-expanded="false" data-native-menu-trigger>更多${glyph('chevron-down')}</button>`
      : `<button type="button" class="bip-native-row-button ${isFolded?'bip-native-row-icon':''}" aria-label="${isFolded?'行操作':'更多操作'} ${e(UI.recordLabel(row,{table}))}" aria-expanded="false" data-native-menu-trigger>${isFolded?'':'更多 '}${glyph('row-menu-down')}</button>`;
    return `<span data-native-row-controls class="bip-native-row-controls${text?' bip-row-actions':''}" data-folded="${isFolded}"${text?' data-row-action-style="text"':''}>${inline.map(item=>itemHTML(item,false)).join('')}${menu.length?`<span class="bip-native-row-menu${text?' bip-dropdown':''}" data-native-row-menu>${trigger}<span popover="manual" role="menu" class="bip-menu bip-native-row-menu-panel${text?' bip-row-action-menu':''}" data-native-menu-panel data-placement="${isFolded?'bottomLeft':'bottomRight'}">${menu.map(item=>itemHTML(item,true)).join('')}</span></span>`:''}${text?'':`<button type="button" class="bip-native-row-button bip-native-row-icon" data-native-row-fold aria-label="${tip}" data-native-row-tip="${tip}">${glyph(isFolded?'row-unfold':'row-fold')}</button>`}</span>`;
  };
  UI.paintNativeRowActive=table=>table.root.querySelectorAll('tr[data-row]').forEach(row=>row.classList.toggle('bip-native-row-active',row.dataset.row===table.nativeActiveRowKey));
  function closeMenus(table){table.root.querySelectorAll('[data-native-menu-panel],[data-native-row-tooltip]').forEach(panel=>{if(panel.matches(':popover-open'))panel.hidePopover();});}
  UI.closeNativeOperationMenus=closeMenus;
  function prepareMenus(table,container){
    container.querySelectorAll('[data-native-row-tip]').forEach(button=>{
      const tip=document.createElement('div');tip.className='bip-native-row-tooltip';tip.dataset.nativeRowTooltip='';tip.setAttribute('popover','manual');tip.setAttribute('role','tooltip');tip.textContent=button.dataset.nativeRowTip;button.after(tip);let timer;
      button.addEventListener('mouseenter',()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!tip.isConnected)return;tip.showPopover();const anchor=button.getBoundingClientRect(),box=tip.getBoundingClientRect();tip.style.left=(anchor.right-box.width)+'px';tip.style.top=(anchor.top-box.height-8)+'px';},500);});
      button.addEventListener('mouseleave',()=>{clearTimeout(timer);timer=setTimeout(()=>{if(tip.isConnected&&tip.matches(':popover-open'))tip.hidePopover();},100);});
      tip.addEventListener('mouseenter',()=>clearTimeout(timer));tip.addEventListener('mouseleave',()=>{timer=setTimeout(()=>{if(tip.isConnected&&tip.matches(':popover-open'))tip.hidePopover();},100);});
    });
    container.querySelectorAll('[data-native-row-menu]').forEach(wrapper=>{
      const panel=wrapper.querySelector('[data-native-menu-panel]'),trigger=wrapper.querySelector('[data-native-menu-trigger]');let timer;
      const show=()=>{
        clearTimeout(timer);if(panel.matches(':popover-open'))return;closeMenus(table);panel.showPopover();
        const anchor=trigger.getBoundingClientRect(),box=panel.getBoundingClientRect();
        const maxX=Math.max(0,innerWidth-box.width),maxY=Math.max(0,innerHeight-box.height);let left=panel.dataset.placement==='bottomLeft'?anchor.left:anchor.right-box.width,top=anchor.bottom+4;
        if(left<0||left>maxX)left=panel.dataset.placement==='bottomLeft'?anchor.right-box.width:anchor.left;
        if(top>maxY)top=anchor.top-box.height-4;
        panel.style.left=Math.max(0,Math.min(left,maxX))+'px';panel.style.top=Math.max(0,Math.min(top,maxY))+'px';trigger.setAttribute('aria-expanded','true');
      };
      wrapper.addEventListener('mouseenter',show);
      wrapper.addEventListener('mouseleave',()=>{timer=setTimeout(()=>{if(panel.isConnected&&panel.matches(':popover-open'))panel.hidePopover();},100);});
      panel.addEventListener('toggle',event=>trigger.setAttribute('aria-expanded',String(event.newState==='open')));
    });
  }
  UI.showNativeRowHover=(table,rowNode,cell)=>{
    if(table.nativeActionsFolded||table.root.querySelector('[data-native-operation]'))return;
    const row=table.visible.find(row=>row.id===rowNode.dataset.row),overlay=table.root.querySelector('[data-native-row-hover]');
    if(!row||!overlay)return;
    if(overlay.dataset.rowId!==row.id){closeMenus(table);overlay.innerHTML=UI.nativeRowActionsHTML(table,row);overlay.dataset.rowId=row.id;prepareMenus(table,overlay);}
    if(!overlay.innerHTML)return;
    const bounds=cell.getBoundingClientRect(),rootBounds=table.root.getBoundingClientRect();
    overlay.style.top=(bounds.top-rootBounds.top)+'px';overlay.style.height=((cell.offsetHeight||bounds.height)/(cell.rowSpan||1)-1)+'px';overlay.style.lineHeight=((cell.offsetHeight||bounds.height)/(cell.rowSpan||1)-3)+'px';overlay.hidden=false;
    table.nativeHoveredRowId=row.id;
  };
  UI.hideNativeRowHover=table=>{const overlay=table.root.querySelector('[data-native-row-hover]');if(overlay)overlay.hidden=true;table.nativeHoveredRowId=null;};
  UI.nativeRowScroll=table=>{
    const scroll=table.root.querySelector('[data-table-scroll]'),id=table.nativeHoveredRowId;clearTimeout(table.nativeHoverTimer);
    if(scroll.scrollLeft!==table.nativeScrollLeft){table.nativeScrollLeft=scroll.scrollLeft;UI.hideNativeRowHover(table);closeMenus(table);return;}
    if(!id)return;table.root.querySelector('[data-native-row-hover]').hidden=true;
    table.nativeHoverTimer=setTimeout(()=>{const row=table.root.querySelector(`tr[data-row="${CSS.escape(id)}"]`);if(row&&table.nativeHoveredRowId===id)UI.showNativeRowHover(table,row,row.querySelector('td'));},100);
  };
  // Capture logical identity before a row action redraws. Never fall through
  // to another record, table, or an arbitrary first action after deletion.
  UI.rowActionReturnFocus=(table,id,key,anchor)=>{
    const root=table?.root||anchor?.closest('[data-ui="datatable"]');
    return ()=>{
      if(!root)return anchor?.isConnected?anchor:null;
      if(!root.isConnected)return null;
      const visible=node=>node?.isConnected&&!node.closest('[hidden],[inert]')&&node.getClientRects().length;
      const matches=[...root.querySelectorAll('[data-row-action],[data-action="source-row-delete"]')].filter(node=>node.closest('[data-ui="datatable"]')===root&&node.dataset.id===id&&(node.dataset.rowAction||(node.dataset.action==='source-row-delete'?'delete':''))===key);
      if(matches.includes(anchor)&&visible(anchor))return anchor;
      const shown=matches.filter(visible);
      if(shown.length)return shown.length===1?shown[0]:null;
      // A closed action menu returns to its own row's menu trigger.
      const menus=[...new Set(matches.map(node=>node.closest('[data-native-row-menu],.bip-dropdown')?.querySelector('[data-native-menu-trigger],[data-action="dropdown"]')).filter(visible))];
      return menus.length===1?menus[0]:null;
    };
  };
  UI.mountNativeRowActions=table=>{
    clearTimeout(table.nativeHoverTimer);table.nativeHoveredRowId=null;table.nativeScrollLeft=table.root.querySelector('[data-table-scroll]').scrollLeft;
    closeMenus(table);table.root.querySelector('[data-native-row-hover]')?.remove();
    if(table.root.dataset.view!=='cards'&&!table.nativeActionsFolded&&!table.root.querySelector('[data-native-operation]')&&actions(table).length){const overlay=document.createElement('div');overlay.className='bip-native-row-hover';overlay.dataset.nativeRowHover='';overlay.hidden=true;table.root.append(overlay);overlay.addEventListener('mouseleave',event=>{if(!event.relatedTarget?.closest('[data-native-menu-panel]'))UI.hideNativeRowHover(table);});}
    prepareMenus(table,table.root);UI.paintNativeRowActive(table);
    if(table.nativeRowActionsMounted)return;table.nativeRowActionsMounted=true;
    table.root.addEventListener('mouseover',event=>{const row=event.target.closest('tr[data-row]'),cell=event.target.closest('td');if(row&&cell)UI.showNativeRowHover(table,row,cell);});
    table.root.addEventListener('mouseout',event=>{const row=event.target.closest('tr[data-row]');if(row&&!row.contains(event.relatedTarget)&&!event.relatedTarget?.closest('[data-native-row-hover],[data-native-menu-panel]'))UI.hideNativeRowHover(table);});
    table.root.addEventListener('mouseleave',()=>UI.hideNativeRowHover(table));
    table.root.addEventListener('click',event=>{
      const controls=event.target.closest('[data-native-row-controls]');if(!controls)return;event.stopPropagation();
      if(event.target.closest('[data-native-row-fold]')){closeMenus(table);table.nativeActionsFolded=!table.nativeActionsFolded;table.render();return;}
      const button=event.target.closest('[data-native-row-operation]');if(!button)return;
      event.stopImmediatePropagation();if(button.getAttribute('role')==='menuitem')event.preventDefault();
      const item=actions(table).find(item=>item.key===button.dataset.nativeRowOperation),row=table.visible.find(row=>row.id===button.dataset.id);
      if(!item||!row)return;
      if(!UI.model.businessProduction&&(item.disabled||item.otherProps?.disabled))return;
      const returnFocus=UI.rowActionReturnFocus(table,row.id,item.key,button);
      closeMenus(table);
      // Original Operations reads record[rowKey] even when rowKey is the
      // standard page's function. Its parent still rerenders for [undefined].
      if(item.rowActivable!==false){table.nativeActiveRowKey=undefined;UI.receiveNativeColumns(table);table.render();}
      UI.templateActions.row(row,item.key,item.text,item,returnFocus);
    });
  };
})(window.DeliveryUI);
