(function (UI) {
  const e=UI.escape;
  const glyph=name=>`<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[name]};</span>`;
  const search=(label,action)=>`<div class="bip-pop-search"><input type="search" aria-label="${e(label)}" data-input="${action}"><button aria-label="搜索" data-action="${action}">${glyph('search-light')}</button></div>`;
  const footer='<button class="bip-pop-cancel" data-action="popover-cancel">取消</button><button class="bip-pop-apply" data-action="popover-apply">确定</button>';
  function restore(table,key,action) {
    const trigger=table.root.querySelector(`[data-key="${CSS.escape(key)}"][data-action="${action}"]`);
    if(!trigger)return; const th=trigger.closest('th');th.tabIndex=-1;th.focus();trigger.focus();
  }
  function resetSelectionWidth(target,table){
    if(table.nativeSelectionWidth===undefined)return target;
    const {action,key}=target.dataset;table.render();
    return table.root.querySelector(`[data-action="${CSS.escape(action)}"]${key?`[data-key="${CSS.escape(key)}"]`:''}`)||target;
  }
  UI.openColumnFilter=(target,table)=>{
    target=resetSelectionWidth(target,table);
    const key=target.dataset.key,column=table.columns.find(c=>c.key===key);
    const label=value=>UI.model.businessProduction&&UI.isEmptyValue(value)?'空':value==null?'空值':column.options?UI.optionLabel(column.options.find(option=>UI.optionValue(option)===String(value))??value):String(value);
    UI.nativeListData?.(table);
    const otherFilters=Object.fromEntries(Object.entries(table.filters).filter(([name])=>name!==key));
    const standard=UI.templateActions?.phase()==='list';
    const rows=standard&&!UI.model.businessProduction?UI.tableScopeRows(table).filter(row=>!table.onlySelected||table.selected.has(row.id)):UI.filterRows(UI.tableScopeRows(table).filter(row=>!table.onlySelected||table.selected.has(row.id)),otherFilters);
    let native;
    if(standard){const scope=JSON.stringify(rows.map(row=>[row.id,typeof row[key],row[key]]));table.nativeFilterDrafts ||= {};let cached=table.nativeFilterDrafts[key];if(!cached||cached.scope!==scope)cached=table.nativeFilterDrafts[key]={scope,state:UI.createNativeColumnFilter(rows,key,!!UI.model.businessProduction,label)};native=cached.state;if(UI.model.businessProduction)native.originSelected=table.filters[key]?.operator==='native-in'?native.items.filter(item=>table.filters[key].values.some(value=>(value==null||value===''?undefined:value)===item.value)):[...native.items];native.reopen();}
    const options=new Map();if(native){for(const item of native.items)options.set(item.value,item.num);}else for(const row of rows){const value=String(row[key]??'');options.set(value,(options.get(value)||0)+1);}
    const draft=new Set(table.filters[key]?.operator==='in'?table.filters[key].values:[...options.keys()]);
    const content=document.createElement('div');content.className='bip-filter-panel';if(native)content.dataset.nativeFilter='true';
    content.innerHTML=search(`搜索${column.label}筛选项`,'filter-options-search')+'<div class="bip-filter-options"></div><div class="bip-filter-scrollbar"><span></span></div><footer class="bip-pop-footer"><label class="bip-filter-count"><input class="bip-check" type="checkbox" aria-label="全选筛选项" data-change="filter-options-all"><span data-filter-count></span></label><span class="bip-pop-buttons">'+footer+'</span></footer>';
    const pop=UI.popover(target.querySelector('.bip-glyph')||target,content,{width:262,label:`筛选 ${column.label}`,restore:()=>restore(table,key,'column-filter')});
    const render=()=>{
      const query=content.querySelector('input[type=search]').value.toLowerCase();
      const visible=native?native.visible.map(item=>[item.value,item.num]):[...options].filter(([value])=>value.toLowerCase().includes(query));
      const selected=native?new Set(native.selected.map(item=>item.value)):draft;pop.visible=visible.map(([value])=>value);
      content.querySelector('.bip-filter-options').innerHTML=visible.map(([value,count])=>`<div class="bip-filter-option"><label><input type="checkbox" class="bip-check" data-change="filter-option" data-value="${e(value)}" data-option-index="${native?native.items.findIndex(item=>Object.is(item.value,value)||item.value===value):''}" ${selected.has(value)?'checked':''}><span>${e(UI.model.businessProduction?label(value):native?(value===undefined?'空值':value):(value||'(空白)'))}</span></label><span class="bip-filter-option-count">（${count}）</span><button class="bip-filter-only" data-action="filter-only" data-value="${e(value)}" data-option-index="${native?native.items.findIndex(item=>Object.is(item.value,value)||item.value===value):''}">仅筛选此项</button></div>`).join('')||(native?'':'<p class="p-3 text-tertiary">暂无数据</p>');
      content.querySelector('[data-filter-count]').innerHTML=`<span>${native?native.count():draft.size}</span> / ${native?native.visible.length:options.size}`;
      const all=content.querySelector('[data-change="filter-options-all"]');all.checked=native?!!native.checkAll:options.size>0&&draft.size===options.size;all.indeterminate=native?!!native.indeterminate:draft.size>0&&draft.size<options.size;
      if(native){content.querySelector('.bip-filter-tags')?.remove();const shown=table.nativeFilterTagsShown&&native.selected.length;if(shown){const panel=document.createElement('div');panel.className='bip-filter-tags';panel.innerHTML=`<div class="bip-filter-tags-body">${native.selected.map(item=>`<span class="yd-tag bip-filter-tag"><span class="bip-filter-tag-text">${e(UI.model.businessProduction?label(item.value):item.value)}</span><span data-action="filter-tag-remove" data-option-index="${native.items.indexOf(item)}">${glyph('close')}</span></span>`).join('')}</div><footer><button type="button" class="bip-button bip-secondary" data-action="filter-tags-clear">${glyph('filter-clear')} 清除筛选</button></footer>`;content.append(panel);}pop.resize?.(shown?522:262);}
    };
    const scroller=content.querySelector('.bip-filter-options'),track=content.querySelector('.bip-filter-scrollbar'),thumb=track.firstElementChild;
    const updateScroll=()=>{const height=scroller.clientHeight,total=scroller.scrollHeight;track.hidden=total<=height;const size=Math.floor(height*height/total);thumb.style.height=`${size}px`;thumb.style.top=`${scroller.scrollTop/(total-height||1)*(height-size)}px`;};
    scroller.addEventListener('scroll',updateScroll);
    thumb.addEventListener('pointerdown',event=>{event.preventDefault();thumb.setPointerCapture(event.pointerId);const start=event.clientY,scroll=scroller.scrollTop;const move=event=>{scroller.scrollTop=scroll+(event.clientY-start)*(scroller.scrollHeight-scroller.clientHeight)/(scroller.clientHeight-thumb.offsetHeight);};const up=()=>{thumb.removeEventListener('pointermove',move);thumb.removeEventListener('pointerup',up);};thumb.addEventListener('pointermove',move);thumb.addEventListener('pointerup',up);});
    pop.native=native;pop.filterTable=table;pop.draft=draft;pop.options=options;
    if(native){content.querySelector('[data-filter-count]').dataset.action='filter-tags-toggle';content.querySelector('.bip-pop-search').hidden=!options.size;pop.addEventListener('toggle',event=>{if(event.newState==='closed')native.cancel();});content.querySelector('input').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();pop.apply();}});}pop.render=()=>{render();updateScroll();};
    pop.apply=()=>{if(native){native.apply();UI.applyNativeListFilter?.(table,key,native.selected.map(item=>item.value));if(UI.model.businessProduction){if(!native.isFilter)delete table.filters[key];UI.resetNativeList(table);}else{table.filters={[key]:{operator:'native-in',values:native.selected.map(item=>item.value)}};if(native.isFilter)table.nativeFilterDrafts={[key]:table.nativeFilterDrafts[key]};}}else{if(draft.size===options.size)delete table.filters[key];else table.filters[key]={operator:'in',values:[...draft]};table.page=1;}table.render();pop.close();};
    render();content.querySelector('input[type=search]').focus();scroller.scrollTop=!native&&scroller.scrollHeight>scroller.clientHeight?4:0;updateScroll();
  };
  UI.on('filter-tags-toggle',(target,event)=>{event.preventDefault();const pop=target.closest('[data-ui="popover"]');pop.filterTable.nativeFilterTagsShown=!pop.filterTable.nativeFilterTagsShown;pop.render();});
  UI.on('filter-tag-remove',(target,event)=>{event.preventDefault();const pop=target.closest('[data-ui="popover"]');pop.native.remove(Number(target.dataset.optionIndex));if(!pop.native.selected.length)pop.filterTable.nativeFilterTagsShown=false;pop.render();});
  UI.on('filter-tags-clear',target=>{const pop=target.closest('[data-ui="popover"]');pop.native.clear();pop.filterTable.nativeFilterTagsShown=false;pop.render();});
  UI.on('filter-options-search',(target,event)=>{const pop=target.closest('[data-ui="popover"]');if(pop.native){if(event.type==='input'){pop.native.search(target.value);pop.render();}else pop.apply();}else pop.render();});
  UI.on('filter-option',target=>{const pop=target.closest('[data-ui="popover"]');if(pop.native)pop.native.check(Number(target.dataset.optionIndex),target.checked);else target.checked?pop.draft.add(target.dataset.value):pop.draft.delete(target.dataset.value);pop.render();});
  UI.on('filter-options-all',target=>{const pop=target.closest('[data-ui="popover"]');if(pop.native)pop.native.all(target.checked);else pop.visible.forEach(value=>target.checked?pop.draft.add(value):pop.draft.delete(value));pop.render();});
  UI.on('filter-only',target=>{const pop=target.closest('[data-ui="popover"]');if(pop.native)pop.native.only(Number(target.dataset.optionIndex));else{pop.draft.clear();pop.draft.add(target.dataset.value);}pop.apply();});
  UI.openColumnFind=(target,table)=>{
    target=resetSelectionWidth(target,table);
    const key=target.dataset.key,column=table.columns.find(c=>c.key===key);
    const current=table.nativeFindState;
    if(current?.shown&&current.filterKey===key&&current.popup?.matches(':popover-open')){current.msg=true;current.popup.close();return;}
    const content=document.createElement('div');content.className='bip-find-panel';
    content.innerHTML=search(`定位${column.label}`,'find-search')+`<button class="bip-find-arrow" data-action="find-previous" aria-label="上一个匹配">${glyph('find-previous')}</button><button class="bip-find-arrow" data-action="find-next" aria-label="下一个匹配">${glyph('find-next')}</button><button class="bip-find-arrow" data-action="popover-cancel" aria-label="关闭定位">${glyph('close')}</button>`;
    const pop=UI.popover(target.querySelector('.bip-glyph')||target,content,{width:284,placement:'top',label:`定位 ${column.label}`,restore:()=>restore(table,key,'column-find')});
    const native=UI.nativeFindState?.(table);
    if(native){
      native.open(key);native.popup=pop;pop.nativeFind=native;content.querySelector('input').value=native.inputValue[key]||'';
      Object.defineProperties(pop,{findMatches:{get:()=>native.matches},index:{get:()=>native.index}});
      const feedback=message=>{if(message){UI.clearMessages?.();UI.message(message,'warning',1500);}UI.paintNativeFind(table);};
      pop.search=()=>{native.change(content.querySelector('input').value);feedback(native.search());};
      pop.next=direction=>feedback(native.next(direction));
      pop.addEventListener('toggle',event=>{if(event.newState==='closed'&&native.popup===pop){native.close();native.popup=null;UI.paintNativeFind(table);}});
      content.querySelector('input').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();pop.search();}});
      UI.paintNativeFind(table);return;
    }
    pop.findMatches=[];pop.index=-1;
    const jump=()=>{
      const row=pop.findMatches[pop.index];if(!row)return;
      const rows=UI.nativeListFindRows?.(table)||UI.sortRows(UI.filterRows(UI.tableScopeRows(table),table.filters).filter(row=>!table.onlySelected||table.selected.has(row.id)),table.sort);
      if(!UI.nativeListFindRows?.(table))table.page=Math.floor(rows.findIndex(item=>item.id===row.id)/table.size)+1;table.render();
      const node=table.root.querySelector(`tr[data-row="${CSS.escape(row.id)}"]`);node?.classList.add('bip-found-row');node?.scrollIntoView({block:'nearest'});
    };
    const warn=text=>{UI.clearMessages?.();UI.message(text,'warning',1500);};
    pop.search=()=>{
      table.root.querySelectorAll('.bip-found-row').forEach(row=>row.classList.remove('bip-found-row'));
      const query=content.querySelector('input').value.toLowerCase();
      const rows=UI.nativeListFindRows?.(table)||UI.sortRows(UI.filterRows(UI.tableScopeRows(table),table.filters).filter(row=>!table.onlySelected||table.selected.has(row.id)),table.sort);
      pop.findMatches=query?rows.filter(row=>((row[key]===0?'0':row[key])||{}).toString().toLowerCase().includes(query)):[];pop.index=pop.findMatches.length?0:-1;
      if(!pop.findMatches.length)warn('未搜索到匹配的行！');else jump();
    };
    pop.next=direction=>{if(!pop.findMatches.length)return;const next=pop.index+direction;if(next<0||next>=pop.findMatches.length)return warn(direction<0?'已经是匹配的第一行！':'已经是匹配的最后一行！');pop.index=next;jump();};
    content.querySelector('input').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();pop.search();}});
  };
  UI.on('find-search',(target,event)=>{const pop=target.closest('[data-ui="popover"]');if(event.type==='input'){pop.nativeFind?.change(target.value);}else pop.search();});
  UI.on('find-next',target=>target.closest('[data-ui="popover"]').next(1));
  UI.on('find-previous',target=>target.closest('[data-ui="popover"]').next(-1));
  function openNativeColumnSettings(target,table){
    const state=UI.nativeColumnSettings(table);state.open();
    const content=document.createElement('div');content.className='bip-columns-panel';
    content.innerHTML=search('搜索列','columns-search')+'<div class="bip-columns-list"></div><footer class="bip-pop-footer"><span class="flex gap-3"><button class="bip-cell-link" data-action="columns-all">全选</button><button class="bip-cell-link" data-action="columns-reset">重置</button></span><span class="bip-pop-buttons">'+footer+'</span></footer>';
    const pop=UI.popover(target,content,{width:250,placement:'bottomRight',label:'列设置',restore:()=>table.root.querySelector('.bip-column-setting')?.focus()});
    pop.style.left=`${parseFloat(pop.style.left)+11}px`;pop.style.top=`${parseFloat(pop.style.top)-2}px`;
    pop.table=table;pop.nativeSettings=state;Object.defineProperty(pop,'draft',{get:()=>state.draft});
    const render=()=>{
      const query=content.querySelector('input').value.toLocaleLowerCase(),groups=state.groups();
      const item=(c,index,group)=>`<div class="bip-column-option" data-column="${e(c.key)}" data-column-group="${group}" data-drag-index="${index}"><span class="bip-column-drag" draggable="${group==='free'}">${glyph('drag')}</span><label><input type="checkbox" class="bip-check" data-change="column-visible" data-key="${e(c.key)}" ${c.visible!==false?'checked':''} ${c.fixed?'disabled':''}><span>${e(c.label)}</span></label><button data-action="column-draft-lock" data-key="${e(c.key)}" aria-label="${c.fixed?'解锁':'锁定'} ${e(c.label)}" aria-pressed="${!!c.fixed}">${glyph(c.fixed?'locked':'lock')}</button></div>`;
      content.querySelector('.bip-columns-list').innerHTML=['left','free','right'].map(group=>`<div data-column-region="${group}">${groups[group].filter(c=>c.label.toLocaleLowerCase().includes(query)).map((c,index)=>item(c,index,group)).join('')}</div>`).join('');
    };
    pop.render=render;pop.reset=()=>{state.reset();content.querySelector('input').value='';render();};
    pop.setLock=key=>{state.lock(key);render();};
    pop.apply=()=>{if(!state.save())return UI.warnColumnLock();table.columns=state.columns;UI.saveNativeColumnMetadata(table);table.locked=null;table.render();pop.close();};
    content.addEventListener('dragstart',event=>{
      const handle=event.target.closest('.bip-column-drag'),row=handle?.closest('[data-column]');
      if(!row||row.dataset.columnGroup!=='free'){event.preventDefault();return;}
      pop.dragIndex=Number(row.dataset.dragIndex);event.dataTransfer?.setData('text/plain',row.dataset.column);
    });
    content.addEventListener('dragover',event=>{if(event.target.closest('[data-column-group="free"]'))event.preventDefault();});
    content.addEventListener('drop',event=>{
      event.preventDefault();const row=event.target.closest('[data-column-group="free"]');
      if(row&&pop.dragIndex!=null)state.move(pop.dragIndex,Number(row.dataset.dragIndex));pop.dragIndex=null;render();
    });
    content.addEventListener('dragend',()=>{pop.dragIndex=null;});
    render();
  }
  UI.openColumnSettings=(target,table)=>{
    target=resetSelectionWidth(target,table);
    if(UI.templateActions?.phase()==='list')return openNativeColumnSettings(target,table);
    const draft=table.columns.map(c=>({...c}));let locked=table.locked;
    const content=document.createElement('div');content.className='bip-columns-panel';
    content.innerHTML=search('搜索列','columns-search')+'<div class="bip-columns-list"></div><footer class="bip-pop-footer"><span class="flex gap-3"><button class="bip-cell-link" data-action="columns-all">全选</button><button class="bip-cell-link" data-action="columns-reset">重置</button></span><span class="bip-pop-buttons">'+footer+'</span></footer>';
    const pop=UI.popover(target,content,{width:250,placement:'bottomRight',label:'列设置',restore:()=>table.root.querySelector('.bip-column-setting')?.focus()});
    if(table.root?.closest('[data-template="StandardListTinperTemplate"]')){
      pop.style.left=`${parseFloat(pop.style.left)+11}px`;
      pop.style.top=`${parseFloat(pop.style.top)-2}px`;
    }
    const render=()=>{
      const query=content.querySelector('input[type=search]').value.toLowerCase();
      content.querySelector('.bip-columns-list').innerHTML=draft.filter(c=>c.label.toLowerCase().includes(query)).map(c=>`<div class="bip-column-option" draggable="true" data-column="${e(c.key)}"><span class="bip-column-drag">${glyph('drag')}</span><label><input type="checkbox" class="bip-check" data-change="column-visible" data-key="${e(c.key)}" ${c.visible!==false?'checked':''}><span>${e(c.label)}</span></label><button data-action="column-draft-lock" data-key="${e(c.key)}" aria-label="${locked===c.key?'解锁':'锁定'} ${e(c.label)}" aria-pressed="${locked===c.key}">${glyph('lock')}</button></div>`).join('');
    };
    pop.table=table;pop.draft=draft;pop.render=render;pop.reset=()=>{draft.splice(0,draft.length,...UI.model.tables[table.root.id].columns.map(c=>({...c})));locked=null;content.querySelector('input').value='';render();};pop.setLock=key=>{locked=locked===key?null:key;render();};
    pop.apply=()=>{if(!draft.some(c=>c.visible!==false))return UI.message('至少保留一列','warning');table.columns=draft;table.locked=locked;table.render();pop.close();};
    content.addEventListener('dragstart',event=>{pop.dragKey=event.target.closest('[data-column]')?.dataset.column;event.dataTransfer?.setData('text/plain',pop.dragKey||'');});
    content.addEventListener('dragover',event=>event.preventDefault());
    content.addEventListener('drop',event=>{event.preventDefault();const key=event.target.closest('[data-column]')?.dataset.column;const from=draft.findIndex(c=>c.key===pop.dragKey),to=draft.findIndex(c=>c.key===key);if(from<0||to<0||from===to)return;draft.splice(to,0,draft.splice(from,1)[0]);render();});
    render();
  };
  UI.on('columns-search',target=>target.closest('[data-ui="popover"]').render());
  UI.on('column-visible',target=>{const pop=target.closest('[data-ui="popover"]');if(pop.nativeSettings){pop.nativeSettings.toggle(target.dataset.key);pop.render();return;}const column=pop.draft.find(c=>c.key===target.dataset.key);if(!target.checked&&pop.draft.filter(c=>c.visible!==false).length<=1){target.checked=true;return;}column.visible=target.checked;});
  UI.on('column-draft-lock',target=>target.closest('[data-ui="popover"]').setLock(target.dataset.key));
  UI.on('columns-all',target=>{const pop=target.closest('[data-ui="popover"]');const query=pop.querySelector('input[type=search]').value.toLowerCase();if(pop.nativeSettings)pop.nativeSettings.all(query);else pop.draft.filter(c=>c.label.toLowerCase().includes(query)).forEach(c=>c.visible=true);pop.render();});
  UI.on('columns-reset',target=>{const pop=target.closest('[data-ui="popover"]');pop.reset();});
})(window.DeliveryUI);
