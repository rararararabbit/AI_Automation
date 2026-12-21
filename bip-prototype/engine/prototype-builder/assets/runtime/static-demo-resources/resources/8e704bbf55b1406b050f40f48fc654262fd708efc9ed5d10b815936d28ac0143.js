(function(UI){
  const e=UI.escape;
  const flat=nodes=>nodes.flatMap(node=>[node,...flat(node.children||[])]);
  function filter(nodes,query){return nodes.flatMap(node=>{const children=filter(node.children||[],query);return !query||node.label.toLowerCase().includes(query)||children.length?[{...node,children}]:[];});}
  UI.register('source-tree',root=>{
    const tree=UI.model.businessTree?.nodes||UI.data.tree;const saved=UI.model.businessTree?UI.read(`tree-selection:${UI.model.key}`,UI.model.treeSelected):UI.model.treeSelected;
    const state={selected:flat(tree).some(n=>n.id===saved)?saved:UI.model.treeSelected,expanded:new Set(UI.model.treeExpanded),query:''};root.treeState=state;
    root.setCollapsed=collapsed=>{root.dataset.collapsed=String(collapsed);root.querySelector('.bip-source-tree-content').hidden=collapsed;const rail=root.querySelector('.bip-source-tree-rail');rail.hidden=!collapsed;rail.setAttribute('aria-label',collapsed?'展开左侧分类树':'收起左侧分类树');rail.setAttribute('aria-expanded',String(!collapsed));rail.innerHTML=collapsed?`<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs['arrow-right']};</span>`:'分类';const button=root.querySelector('.bip-source-tree-header [data-action="source-tree-collapse"]');button.setAttribute('aria-label',collapsed?'展开左侧分类树':'收起左侧分类树');const glyph=button.querySelector('.bip-glyph');if(glyph)glyph.innerHTML=`&#x${UI.iconGlyphs[collapsed?'arrow-right':'arrow-left']};`;};
    root.renderTree=()=>{
      const nodes=filter(tree,state.query);
      if(state.query)flat(nodes).filter(n=>n.children?.length).forEach(n=>state.expanded.add(n.id));
      const render=(nodes,depth=0)=>`<ul class="${depth?'bip-tree-children':'bip-source-tree'}" role="${depth?'group':'tree'}">${nodes.map(node=>{const open=state.expanded.has(node.id),children=node.children?.length;const text=node.label,index=state.query?text.toLowerCase().indexOf(state.query):-1,label=index<0?e(text):`${e(text.slice(0,index))}<mark>${e(text.slice(index,index+state.query.length))}</mark>${e(text.slice(index+state.query.length))}`;return `<li role="treeitem" aria-level="${depth+1}" aria-selected="${node.id===state.selected}" ${children?`aria-expanded="${open}"`:''}><div class="bip-tree-row" data-selected="${node.id===state.selected}">${children?`<button type="button" class="bip-tree-toggle" data-action="source-tree-toggle" data-key="${e(node.id)}" aria-label="${open?'收起':'展开'} ${e(node.label)}"><span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[open?'triangle-down':'arrow-right']};</span></button>`:'<span class="bip-tree-leaf"></span>'}<button type="button" class="bip-tree-node" data-action="source-tree-select" data-key="${e(node.id)}" aria-current="${node.id===state.selected}">${label}</button></div>${children?`<div ${open?'':'hidden'}>${render(node.children,depth+1)}</div>`:''}</li>`;}).join('')}</ul>`;
      root.querySelector('[data-source-tree-items]').innerHTML=nodes.length?render(nodes):'<div class="bip-tree-empty">暂无数据</div>';root.querySelector('.bip-tree-clear').hidden=!state.query;
    };root.renderTree();
    const page=root.closest('.bip-api-page');
    if(UI.model.sourceApi&&page){
      const narrow=matchMedia('(max-width: 1100px)');
      const syncResponsiveWidth=()=>{
        if(narrow.matches&&root.dataset.collapsed!=='true'){root.setCollapsed(true);root.dataset.autoCollapsed='true';}
        else if(!narrow.matches&&root.dataset.autoCollapsed==='true'){root.setCollapsed(false);delete root.dataset.autoCollapsed;}
      };
      narrow.addEventListener('change',syncResponsiveWidth);syncResponsiveWidth();
    }
    const bar=root.querySelector('.bip-source-tree-resizer');if(!bar)return;
    let width=UI.read(`tree-width:${UI.model.key}`,280);root.style.setProperty('--tree-width',`${width}px`);
    const set=value=>{width=Math.max(200,Math.min(360,value));root.style.setProperty('--tree-width',`${width}px`);UI.write(`tree-width:${UI.model.key}`,width);};
    bar.addEventListener('pointerdown',event=>{event.preventDefault();bar.setPointerCapture(event.pointerId);const start=event.clientX,initial=width;const move=e=>set(initial+e.clientX-start);const up=()=>{bar.removeEventListener('pointermove',move);bar.removeEventListener('pointerup',up);};bar.addEventListener('pointermove',move);bar.addEventListener('pointerup',up);});bar.addEventListener('dblclick',()=>set(280));bar.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();set(event.key==='Home'?200:event.key==='End'?360:width+(event.key==='ArrowLeft'?-16:16));});
  });
  const owner=target=>target.closest('[data-ui="source-tree"]');
  UI.on('source-tree-search',target=>{const root=owner(target);root.treeState.query=root.querySelector('input').value.trim().toLowerCase();if(UI.model.sourceApi&&!root.treeState.query)root.treeState.expanded=new Set(UI.model.treeExpanded);root.renderTree();});
  UI.on('source-tree-clear',target=>{const root=owner(target);root.querySelector('input').value='';root.treeState.query='';root.renderTree();root.querySelector('input').focus();});
  UI.on('source-tree-toggle',target=>{const root=owner(target),expanded=root.treeState.expanded;expanded.has(target.dataset.key)?expanded.delete(target.dataset.key):expanded.add(target.dataset.key);root.renderTree();});
  UI.on('source-tree-select',target=>{const root=owner(target);root.treeState.selected=target.dataset.key;if(UI.model.businessTree)UI.write(`tree-selection:${UI.model.key}`,target.dataset.key);root.renderTree();UI.emit(root,'ui:tree',{key:target.dataset.key});});
  UI.on('source-tree-expand',target=>{const root=owner(target),tree=UI.model.businessTree?.nodes||UI.data.tree;root.treeState.expanded=new Set(target.dataset.mode==='all'?flat(tree).map(n=>n.id):target.dataset.mode==='first'?tree.map(n=>n.id):target.dataset.mode==='first-deep'?tree.flatMap(n=>[n.id,...(n.children||[]).map(c=>c.id)]):[]);root.renderTree();});
  UI.on('source-tree-collapse',target=>{const root=owner(target),collapsed=root.dataset.collapsed!=='true';delete root.dataset.autoCollapsed;root.setCollapsed(collapsed);});
  UI.on('source-tree-notify',target=>UI.message(target.dataset.message||(target.textContent.trim()==='新增'?'已触发新增部门':'已触发'+target.textContent.trim())));
})(window.DeliveryUI);
