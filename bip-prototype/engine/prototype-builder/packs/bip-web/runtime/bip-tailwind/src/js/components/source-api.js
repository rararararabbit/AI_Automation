(function(UI){
  const icon=name=>`<i class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[name]};</i>`;
  UI.renderApiFooter=(table,filtered,paged)=>{
    const selected=UI.tableScopeRows(table).filter(row=>table.selected.has(row.id)).length;
    table.root.querySelector('[data-pagination]').innerHTML=`<div class="bip-api-selection"><button class="yd-switch" role="switch" aria-label="只看已选" aria-checked="${table.onlySelected}" data-action="switch" data-table-selected ${selected?'':'disabled'}></button><span>已选 ${selected} 行</span>${selected?'<span class="bip-api-selection-divider"></span><button class="bip-cell-link" data-action="clear-selection">清空</button>':''}</div><div class="bip-api-pager" ${table.onlySelected&&!UI.model.businessProduction?'hidden':''}><span data-total>共 ${filtered.length} 条</span><div class="bip-page-buttons"><button data-action="source-page" data-page="1" aria-label="首页" ${table.page===1?'disabled':''}>${icon('double-left')}</button><button data-action="page" data-step="-1" aria-label="上一页" ${table.page===1?'disabled':''}>${icon('arrow-left')}</button>${Array.from({length:paged.totalPages},(_,i)=>`<button data-action="source-page" data-page="${i+1}" aria-current="${table.page===i+1?'page':'false'}">${i+1}</button>`).join('')}<button data-action="page" data-step="1" aria-label="下一页" ${table.page===paged.totalPages?'disabled':''}>${icon('arrow-right')}</button><button data-action="source-page" data-page="${paged.totalPages}" aria-label="尾页" ${table.page===paged.totalPages?'disabled':''}>${icon('double-right')}</button></div><div class="bip-page-size" data-ui="dropdown"><button type="button" class="bip-select-control" role="combobox" aria-label="每页条数" aria-haspopup="listbox" aria-controls="page-size-options" aria-expanded="false" data-action="dropdown" data-keydown="source-size-key"><span>${table.size}</span>${icon('chevron-down')}</button><div id="page-size-options" popover="auto" data-menu class="bip-size-options" role="listbox">${[10,20,50].map(size=>`<button role="option" aria-selected="${size===table.size}" data-action="source-size" data-size="${size}">${size}</button>`).join('')}</div></div><span>条</span><span>跳至</span><input type="text" inputmode="numeric" aria-label="跳转页码" data-change="source-jump"><span>页</span></div>`;
  };

  UI.on('tree-list-drawer',()=>{
    UI.dialog({title:'新增规则对象',layout:{preset:'mdf-400',columns:1},fields:[{key:'code',label:'编码',type:'text',required:true},{key:'name',label:'名称',type:'text',required:true}],values:{code:'OBJ-NEW',name:'新建规则对象'},onConfirm(){UI.message('已提交新增规则对象','info',2000);}});
  });
  UI.on('tree-list-pane',target=>{
    const root=document.querySelector('.bip-tree-list-page');
    if(!root)return;
    root.dataset.narrowPane=target.dataset.pane;
    root.querySelectorAll('[data-action="tree-list-pane"]').forEach(button=>{
      const active=button===target;
      button.classList.toggle('bip-primary',active);
      button.setAttribute('aria-pressed',String(active));
    });
    UI.message(target.dataset.pane==='navigation'?(UI.model.sourceApi?'已切换到分类视图':'已切换到规则视图'):'已切换到列表视图','info',1200);
  });
  UI.on('api-demo',target=>{if(['启用','停用','删除'].includes(target.textContent.trim())&&!UI.tables.get('main-table')?.selected.size)return UI.message('请至少选择一条数据','warning');if(target.dataset.message){const table=UI.tables.get('main-table');table.page=1;table.render();}UI.message(target.dataset.message||`已触发“${target.dataset.label||target.textContent.trim()}”示例动作。`,target.dataset.tone||'info',2000);});
})(window.DeliveryUI);
