(function(UI){
  const active=()=>UI.tables.get(document.querySelector('[data-tabs="detail"] > [role="tabpanel"]:not([hidden]) [data-ui="datatable"]')?.id);
  for(const [name,action,insert] of [['detail-row-add','row-add',false],['detail-row-insert','row-add',true],['detail-row-delete','row-delete',false]])UI.on(name,target=>{const table=active();target.dataset.target=table.root.id;target.dataset.insert=String(insert);UI.actions.get(action)(target);});
  UI.on('detail-maximize',()=>UI.message(UI.templateActions?.phase()==='edit'?'已触发 最大化子表工作区':'已触发 最大化明细工作区'));
  UI.on('detail-notify',target=>{const label=target.dataset.label||target.textContent.trim();if(label==='审批流'||label==='审批流程'){const assistant=document.querySelector('.bip-detail-page [data-ui="assistant"]');if(assistant?.dataset.collapsed==='true')assistant.querySelector('[data-action="assistant-toggle"]')?.click();assistant?.querySelector('[data-tabs="assistant"] [data-tab="approval"]')?.click();}if(UI.templateActions?.phase()&&target.closest('.bip-detail-header')){const split=target.closest('.bip-split'),parent=split?.querySelector(':scope > button')?.textContent.trim();return UI.templateActions.toolbar(parent||label,parent&&target.closest('[data-menu]')?label:undefined);}UI.message(`已触发 ${label}`);});
  UI.on('assistant-card-toggle',target=>{const expanded=target.getAttribute('aria-expanded')!=='true';target.setAttribute('aria-expanded',String(expanded));target.setAttribute('aria-label',`${expanded?'收起':'展开'}${target.dataset.title}`);target.title=target.getAttribute('aria-label');target.closest('.bip-assistant-card')?.classList.toggle('bip-assistant-card-collapsed',!expanded);const glyph=target.querySelector('.bip-glyph');if(glyph)glyph.innerHTML=`&#x${UI.iconGlyphs[expanded?'chevron-down':'arrow-right']};`;document.getElementById(target.getAttribute('aria-controls')).hidden=!expanded;});
  UI.on('assistant-card-action',target=>UI.message(`${target.dataset.title}${['browse','edit'].includes(UI.templateActions?.phase())?' - ':'：'}${target.dataset.label}`));
  UI.on('detail-cell',target=>{if(UI.model.sourceApi&&!UI.model.businessProduction){const row=UI.records.find(item=>item.id===target.dataset.id);if(row)return UI.message(`${target.dataset.label}：${row[target.dataset.key]??target.textContent.trim()}`);return;}if(UI.model.sourceGroup && target.closest('[data-source]').dataset.source==='group-primary' && (!UI.sourceGroupVariant || UI.sourceGroupVariant.includes('parent')))UI.chooseGroupParent(target.dataset.id);});
  UI.on('detail-previous',()=>UI.templateActions?.phase()==='browse'?UI.templateActions.toolbar('上一张'):UI.message('已是第一张单据'));
  UI.on('detail-next',()=>UI.templateActions?.phase()==='browse'?UI.templateActions.toolbar('下一张'):UI.message('已是最后一张单据'));
  document.addEventListener('ui:tab',event=>{if(event.target.dataset.tabs!=='detail')return;document.querySelectorAll('[data-tab-toolbar]').forEach(node=>node.hidden=node.dataset.tabToolbar!==event.detail.key);});
  window.addEventListener('message',event=>{
    if(event.data?.type!=='approval-flowchart:open')return;
    const frame=document.querySelector('.bip-detail-page .bip-approval-frame');
    if(!frame||event.source!==frame.contentWindow||document.querySelector('.approval-flowchart-dialog'))return;
    if(!document.querySelector('[data-approval-flowchart-style]')){
      const style=document.createElement('link');
      style.rel='stylesheet';
      style.href=new URL('assets/approval/flowchart-modal.css?canvas=1',location.href).href;
      style.dataset.approvalFlowchartStyle='';
      document.head.append(style);
    }
    const dialog=document.createElement('dialog');
    dialog.className='approval-flowchart-dialog';
    dialog.setAttribute('aria-label','查看流程流程图');
    dialog.innerHTML='<header class="approval-flowchart-dialog-header"><div class="approval-flowchart-title"><strong>查看流程流程图</strong><span>流程名称：msc低代码审批</span><span>流程版本：</span><button class="approval-flowchart-version" type="button" aria-label="当前流程版本 4，点击切换到下一个版本">4</button></div><button class="approval-flowchart-close" type="button" aria-label="关闭流程图">'+UI.standardIcon('close')+'</button></header><iframe title="标准模式流程图" src="'+new URL('assets/approval/flowchart.html?view=16',location.href).href+'"></iframe>';
    dialog.querySelector('.approval-flowchart-close').addEventListener('click',()=>dialog.close());
    dialog.querySelector('.approval-flowchart-version').addEventListener('click',event=>{
      const button=event.currentTarget;
      button.textContent=Number(button.textContent)>=6?'4':String(Number(button.textContent)+1);
      button.setAttribute('aria-label',`当前流程版本 ${button.textContent}，点击切换到下一个版本`);
    });
    dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
  });
})(window.DeliveryUI);

(function(UI){
  function initDetailActionOverflow(toolbar,index){
    const shell=toolbar.closest('.bip-detail-tabs-shell');if(!shell)return;
    let more=[...toolbar.children].find(node=>node.matches('[data-ui="dropdown"]')&&node.querySelector(':scope > button')?.textContent.trim().startsWith('更多'));
    const created=!more;
    if(created){
      more=document.createElement('div');more.className='bip-dropdown bip-detail-overflow';more.dataset.ui='dropdown';
      const id=`detail-actions-more-${index}`;
      more.innerHTML=`<button type="button" class="bip-button" data-action="dropdown" aria-label="更多子表操作" aria-expanded="false" aria-controls="${id}">更多<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs['chevron-down']};</span></button><div popover="auto" id="${id}" data-menu class="bip-menu bip-detail-overflow-menu"></div>`;
      toolbar.insertBefore(more,toolbar.querySelector(':scope > [data-action="detail-maximize"]'));UI.mount(more);
    }
    more.classList.add('bip-detail-overflow');
    const panel=more.querySelector(':scope > [data-menu]');panel.classList.add('bip-detail-overflow-menu');
    const entry=node=>({node,parent:node.parentNode,next:node.nextSibling});
    const items=node=>node.matches('.bip-button-group')?[...node.children]:[node];
    const entries=[...toolbar.children].filter(node=>node!==more&&!node.matches('[data-action="detail-maximize"]')).flatMap(node=>node.matches('.bip-detail-tab-actions')?[...node.children].flatMap(items):items(node)).map(entry);
    const maximize=toolbar.querySelector(':scope > [data-action="detail-maximize"]');if(maximize)entries.push(entry(maximize));
    const restore=()=>{if(panel.matches(':popover-open'))panel.hidePopover();for(const {node,parent,next} of [...entries].reverse())if(node.parentNode!==parent)parent.insertBefore(node,next?.parentNode===parent?next:null);};
    const reflow=()=>{
      restore();more.hidden=created;
      if(created&&toolbar.scrollWidth<=toolbar.clientWidth+1)return;
      more.hidden=false;
      const active=entries.filter(({parent})=>!parent.closest('[data-tab-toolbar][hidden]'));
      const candidates=[...active.filter(({node})=>node!==maximize).reverse(),...active.filter(({node})=>node===maximize)];
      for(const {node} of candidates){
        if(toolbar.scrollWidth<=toolbar.clientWidth+1)break;
        if(node===maximize)panel.append(node);else panel.insertBefore(node,panel.firstChild);
      }
    };
    let queued=false;const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;reflow();});};
    let width=shell.clientWidth;new ResizeObserver(()=>{if(shell.clientWidth!==width){width=shell.clientWidth;schedule();}}).observe(shell);
    document.addEventListener('ui:tab',event=>{if(event.target.dataset.tabs==='detail')schedule();});
    document.addEventListener('click',event=>{if(event.target.closest('[data-action="source-layout-mode"]'))schedule();});
    document.fonts.ready.then(schedule);schedule();
  }
  document.addEventListener('DOMContentLoaded',()=>document.querySelectorAll('[data-ui="detail-layout"] .bip-detail-table-actions').forEach(initDetailActionOverflow));
  function initHeaderActionOverflow(header,index){
    if(header.closest('[data-ui="source-records"]'))return;
    const toolbar=header.querySelector(':scope > .bip-detail-actions');if(!toolbar)return;
    const more=document.createElement('div');more.className='bip-dropdown bip-detail-header-overflow';more.dataset.ui='dropdown';
    const id=`detail-header-more-${index}`;
    more.innerHTML=`<button type="button" class="bip-button" data-action="dropdown" aria-label="更多标题操作" aria-expanded="false" aria-controls="${id}">更多<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs['chevron-down']};</span></button><div popover="auto" id="${id}" data-menu class="bip-menu bip-detail-overflow-menu bip-detail-header-overflow-menu"></div>`;
    toolbar.insertBefore(more,toolbar.lastElementChild);UI.mount(more);
    const panel=more.querySelector('[data-menu]');
    const entries=[...toolbar.children].filter(node=>node!==more).flatMap(node=>node.matches('.bip-button-group,.bip-primary-group')?[...node.children]:[node]).map(node=>({node,parent:node.parentNode,next:node.nextSibling}));
    const create=entries.find(({node})=>node.matches('.bip-create-split'));
    const createAction=create?.node.querySelector(':scope > button')?.cloneNode(true);
    if(createAction){createAction.className='bip-button';createAction.removeAttribute('data-page-node-id');}
    const print=document.body.dataset.template==='DetailPageLayoutSwitchTinperTemplate'?entries.find(({node})=>node.querySelector('#switch-print')):null;
    const printActions=print?[...print.node.querySelectorAll('#switch-print > button')].map((button,index)=>{const item=button.cloneNode(true);item.textContent=index===0?'打印预览':'直接打印';return item;}):[];
    const stash=document.createDocumentFragment();
    const restore=()=>{if(panel.matches(':popover-open'))panel.hidePopover();createAction?.remove();printActions.forEach(button=>button.remove());for(const {node,parent,next} of [...entries].reverse())if(node.parentNode!==parent)parent.insertBefore(node,next?.parentNode===parent?next:null);};
    const overflow=()=>{
      const visible=[...toolbar.children].filter(node=>!node.hidden&&getComputedStyle(node).display!=='none');
      const gap=parseFloat(getComputedStyle(toolbar).columnGap)||0;
      const needed=visible.reduce((width,node)=>width+node.getBoundingClientRect().width,Math.max(0,visible.length-1)*gap);
      return needed>toolbar.clientWidth+1||header.scrollWidth>header.clientWidth+1||toolbar.scrollWidth>toolbar.clientWidth+1;
    };
    const reflow=()=>{
      restore();more.hidden=true;if(!overflow())return;
      more.hidden=false;
      const isRefresh=({node})=>node.matches('[data-action="refresh"],[aria-label^="刷新"]');
      const movable=entries.filter(({node})=>!node.hasAttribute('data-detail-primary-create')&&!node.hasAttribute('data-detail-header-persistent'));
      const candidates=[...movable.filter(item=>!isRefresh(item)).reverse(),...movable.filter(isRefresh)];
      for(const {node} of candidates){if(!overflow())break;if(node===create?.node&&createAction){node.querySelector('[data-menu]:popover-open')?.hidePopover();stash.append(node);panel.append(createAction);}else if(node===print?.node&&printActions.length){node.querySelector('[data-menu]:popover-open')?.hidePopover();stash.append(node);panel.append(...printActions);}else panel.append(node);}
      for(const {node} of entries){if(node===create?.node&&createAction?.parentNode===panel)panel.append(createAction);else if(node===print?.node&&printActions[0]?.parentNode===panel)panel.append(...printActions);else if(node.parentNode===panel)panel.append(node);}
    };
    let queued=false;const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;reflow();});};
    new ResizeObserver(schedule).observe(header);
    document.fonts.ready.then(schedule);schedule();
  }
  document.addEventListener('DOMContentLoaded',()=>document.querySelectorAll('.bip-detail-header').forEach(initHeaderActionOverflow));
})(window.DeliveryUI);
