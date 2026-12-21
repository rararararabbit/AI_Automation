(function(UI){
  const e=UI.escape,icon=name=>`<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[name]};</span>`;
  const state=()=>UI.recordListState;
  const display=(row,key)=>{const fields=(UI.model.groups||[]).flatMap(group=>group.fields||[]),field=fields.find(item=>item.key===key);return field&&UI.documentFields?.rich(field)?UI.documentFields.display(field,row[key],row,fields):row[key]??'';};
  const records=()=>UI.records.filter(row=>(state().scheme==='default'||row.schemeKeys.includes(state().scheme))&&[row.orderNo,row.tradeType,display(row,'partner')].join(' ').toLowerCase().includes(state().query.toLowerCase()));
  const arrange=(root,available)=>{
    if(!root)return;const items=[...root.querySelectorAll('[data-responsive-item]')],groups=[...root.querySelectorAll('[data-responsive-group]')],more=root.querySelector('[data-responsive-menu]').closest('[data-ui="dropdown"]');groups.forEach(g=>g.hidden=false);items.forEach(i=>i.hidden=false);more.hidden=false;
    const widths=items.map(i=>i.getBoundingClientRect().width),fixed=[...root.querySelectorAll('[data-responsive-fixed]')].reduce((sum,n)=>sum+n.getBoundingClientRect().width+8,0);let used=fixed,count=0;
    for(let i=0;i<items.length;i++){const gap=i?(items[i].parentElement===items[i-1].parentElement&&items[i].parentElement.hasAttribute('data-responsive-group')?-1:8):0;const needed=widths[i]+gap+(i<items.length-1?more.offsetWidth+8:0);if(used+needed>available)break;used+=widths[i]+gap;count++;}
    items.forEach((item,index)=>item.hidden=index>=count);groups.forEach(g=>g.hidden=[...g.querySelectorAll('[data-responsive-item]')].every(i=>i.hidden));more.hidden=count===items.length;
    more.querySelector('[data-responsive-menu]').innerHTML=items.slice(count).map(item=>{const original=item.querySelector('button'),button=original.cloneNode(true);button.className='bip-button';button.removeAttribute('aria-controls');button.removeAttribute('aria-expanded');button.innerHTML='';button.textContent=original.textContent.trim();return button.outerHTML;}).join('');
  };
  UI.arrangeRecords=()=>{
    const root=document.querySelector('[data-ui="source-records"]');if(!root)return;
    const header=root.querySelector('.bip-record-header'),identity=header.querySelector('.bip-detail-identity'),natural=[...identity.children].reduce((sum,n)=>sum+Math.max(n.scrollWidth,n.getBoundingClientRect().width)+8,0)-8;
    arrange(root.querySelector('[data-record-header-actions]'),Math.max(150,header.clientWidth-natural-36));
    const shell=root.querySelector('.bip-detail-tabs-shell'),tabWidth=[...shell.querySelectorAll('[role=tab]')].reduce((sum,n)=>sum+n.offsetWidth,0);
    arrange(root.querySelector('[data-record-table-actions]'),Math.max(120,shell.clientWidth-tabWidth-36));
  };
  UI.renderRecordContext=()=>{
    if(!UI.model.sourceRecords||!state())return;const root=document.querySelector('[data-ui="source-records"]'),all=records(),paged=UI.page(all,state().page,state().size);state().page=paged.current;state().visible=paged.rows;
    root.querySelector('[data-source-record-list]').innerHTML=paged.rows.map(row=>`<div class="bip-record-item ${row.id===UI.current.id?'bip-record-item-active':''}" role="button" tabindex="0" data-action="record-pick" data-keydown="record-pick-key" data-id="${e(row.id)}"><span class="bip-record-item-check" data-record-check><input type="checkbox" class="bip-check" aria-label="选择 ${e(row.orderNo)}" data-change="record-check" data-id="${e(row.id)}" ${state().selected.has(row.id)?'checked':''}></span><span class="bip-record-item-body"><span class="bip-record-orderNo">${e(row.orderNo)}</span><span class="bip-record-metaLine"><span>${UI.model.tradeLabel}：</span><strong>${e(row.tradeType)}</strong></span><span class="bip-record-metaLine"><span>${UI.model.partnerLabel}：</span><strong>${e(display(row,'partner'))}</strong></span></span></div>`).join('')||`<div class="bip-record-empty"><strong>暂无匹配的${UI.model.entityLabel}</strong><span>试试切换方案或者清空搜索条件。</span></div>`;
    const checked=paged.rows.filter(row=>state().selected.has(row.id)).length,check=root.querySelector('[data-change="record-select-page"]');check.checked=paged.rows.length>0&&checked===paged.rows.length;check.indeterminate=checked>0&&checked<paged.rows.length;
    root.querySelector('[data-record-footer]').innerHTML=`<div class="bip-record-footer-selection"><span class="bip-record-selection-indicator" aria-hidden="true"><span></span></span><span>已选 ${state().selected.size} 行</span>${state().selected.size?'<button class="bip-record-clear" data-action="record-clear-selection">清空</button>':''}</div><div class="bip-record-footer-pager"><span>共 ${all.length} 条</span><div><button data-action="record-page" data-step="-1" aria-label="上一页订单" ${paged.current===1?'disabled':''}>${icon('arrow-left')}</button><button data-action="record-page" data-step="1" aria-label="下一页订单" ${paged.current===paged.totalPages?'disabled':''}>${icon('arrow-right')}</button>${UI.selectMarkup({label:'每页订单条数',options:['10','20','50']},String(state().size),'record-page-size','data-change="record-size"')}<span>条</span></div></div>`;
    root.querySelectorAll('[data-record-partner]').forEach(n=>n.textContent=display(UI.current,'partner'));root.querySelector('[data-record-secondary-status]').textContent=UI.model.secondaryStatus;root.querySelector('[data-action="record-list-clear"]').hidden=!state().query;UI.mount(root);UI.arrangeRecords();
  };
  UI.applyRecordScheme=id=>{state().scheme=id;state().page=1;UI.activeScheme=id;UI.renderSchemes();UI.renderRecordContext();UI.message(id==='default'?'已切换到 默认方案':'已切换到 方案');};
  function openSubmenu(item){
    const menu=item.closest('#record-list-more');menu.querySelectorAll('.bip-record-menu-item').forEach(node=>{const open=node===item;node.querySelector('[data-submenu-trigger]').setAttribute('aria-expanded',String(open));node.querySelector('.bip-record-submenu-content').hidden=!open;});
    const panel=item.querySelector('.bip-record-submenu-content');item.dataset.side=item.getBoundingClientRect().right+panel.offsetWidth>innerWidth-8?'left':'right';
  }
  UI.on('record-submenu',target=>openSubmenu(target.closest('.bip-record-menu-item')));
  UI.register('source-records',root=>{
    const menu=root.querySelector('#record-list-more');menu.classList.add('bip-record-more-menu');
    menu.addEventListener('mouseover',event=>{const item=event.target.closest('.bip-record-menu-item');if(item)openSubmenu(item);});
    menu.addEventListener('toggle',event=>{if(event.newState==='closed')menu.querySelectorAll('.bip-record-submenu-content').forEach(panel=>panel.hidden=true);});
    menu.addEventListener('keydown',event=>{
      const item=event.target.closest('.bip-record-menu-item'),panel=event.target.closest('.bip-record-submenu-content');
      if(event.key==='ArrowRight'&&item&&!panel){event.preventDefault();event.stopPropagation();openSubmenu(item);item.querySelector('[role=menuitem]').focus();return;}
      if(event.key==='ArrowLeft'&&panel){event.preventDefault();event.stopPropagation();panel.hidden=true;item.querySelector('[data-submenu-trigger]').focus();return;}
      if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;event.preventDefault();event.stopPropagation();const buttons=panel?[...panel.querySelectorAll('button')]:[...menu.querySelectorAll(':scope > button,:scope > .bip-record-menu-item > button')];let i=buttons.indexOf(document.activeElement);i=event.key==='Home'?0:event.key==='End'?buttons.length-1:(i+(event.key==='ArrowDown'?1:buttons.length-1))%buttons.length;buttons[i]?.focus();
    });
    UI.recordListState={scheme:'default',query:'',page:1,size:20,selected:new Set([UI.records[0]?.id]),view:'table',narrowPane:'detail'};UI.renderSchemes();UI.renderRecordContext();
    const responsive=()=>{const narrow=innerWidth<1100;root.dataset.narrow=String(narrow);root.querySelector('.bip-record-narrow').hidden=!narrow;root.dataset.narrowPane=state().narrowPane;root.querySelectorAll('[data-action="record-narrow-pane"]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.pane===state().narrowPane)));UI.arrangeRecords();};new ResizeObserver(responsive).observe(root.querySelector('.bip-record-main'));responsive();window.addEventListener('resize',responsive);document.fonts.ready.then(UI.arrangeRecords);
  });
  UI.on('record-list-search',target=>{const input=target.closest('[data-ui="source-records"]').querySelector('.bip-record-search input');state().query=input.value;state().page=1;UI.renderRecordContext();});
  UI.on('record-list-clear',target=>{const input=target.closest('[data-ui="source-records"]').querySelector('.bip-record-search input');input.value='';state().query='';state().page=1;UI.renderRecordContext();input.focus();});
  UI.on('record-check',target=>{target.checked?state().selected.add(target.dataset.id):state().selected.delete(target.dataset.id);UI.renderRecordContext();});
  UI.on('record-select-page',target=>{state().visible.forEach(row=>target.checked?state().selected.add(row.id):state().selected.delete(row.id));UI.renderRecordContext();});
  UI.on('record-clear-selection',()=>{state().selected.clear();UI.renderRecordContext();});
  function pick(target){const row=UI.records.find(row=>row.id===target.dataset.id);UI.current=JSON.parse(JSON.stringify(row));UI.original=JSON.parse(JSON.stringify(row));UI.refresh();state().narrowPane='detail';const root=document.querySelector('[data-ui="source-records"]');root.dataset.narrowPane='detail';root.querySelectorAll('[data-action="record-narrow-pane"]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.pane==='detail')));UI.renderRecordContext();}
  UI.on('record-pick',(target,event)=>{if(event.target.closest('[data-record-check]'))return;pick(target);});
  UI.on('record-pick-key',(target,event)=>{if(event.target.closest('[data-record-check]'))return;if(event.key==='Enter'||event.key===' '){event.preventDefault();pick(target);}});
  UI.on('record-page',target=>{state().page+=Number(target.dataset.step);UI.renderRecordContext();});
  UI.on('record-size',target=>{state().size=Number(target.value);state().page=1;UI.renderRecordContext();});
  UI.on('record-view',target=>{state().view=target.dataset.view;document.querySelectorAll('[data-action="record-view"]').forEach(button=>{button.setAttribute('aria-pressed',String(button===target));button.classList.toggle('bip-view-active',button===target);});});
  UI.on('record-list-refresh',()=>UI.message('列表已刷新'));
  UI.on('record-list-action',target=>UI.message(target.dataset.parent?`${target.dataset.parent} - ${target.dataset.label}`:target.dataset.label,'info'));
  UI.on('record-scheme-editor',()=>UI.openSchemeEditor(UI.getSchemes().find(s=>s.id===state().scheme)));
  UI.on('record-pane-collapse',target=>{const pane=document.querySelector(`[data-record-pane="${target.dataset.pane}"]`),collapsed=pane.dataset.collapsed!=='true';pane.dataset.collapsed=String(collapsed);pane.querySelector('.bip-record-rail').hidden=!collapsed;target.setAttribute('aria-label',`${collapsed?'展开':'收起'}${target.dataset.pane==='list'?'订单列表':'业务辅助区'}`);target.querySelector('.bip-glyph').innerHTML=`&#x${UI.iconGlyphs[target.dataset.pane==='list'?(collapsed?'arrow-right':'arrow-left'):(collapsed?'arrow-left':'arrow-right')]};`;target.setAttribute('aria-expanded',String(!collapsed));});
  UI.on('record-narrow-pane',target=>{state().narrowPane=target.dataset.pane;const root=target.closest('[data-ui="source-records"]');root.dataset.narrowPane=target.dataset.pane;root.querySelectorAll('[data-action="record-narrow-pane"]').forEach(button=>button.setAttribute('aria-pressed',String(button===target)));});
})(window.DeliveryUI);
