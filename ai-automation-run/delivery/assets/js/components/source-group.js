(function(UI){
  const clone=value=>JSON.parse(JSON.stringify(value));
  const variant=()=>UI.model.variants.find(v=>v.key===UI.sourceGroupVariant)||UI.model.variants[0];
  UI.sourceGroupRows=source=>{
    UI.sourceCandidates ||= clone(UI.data.candidates);UI.sourceTargets ||= clone(UI.data.targets);
    const relation=variant().relationType;
    if(source==='group-primary')return relation==='selection-transfer'?UI.sourceCandidates:relation==='parallel-compare'?UI.data.planRows:UI.data.records;
    if(source==='group-secondary')return relation==='selection-transfer'?UI.sourceTargets:relation==='parallel-compare'?UI.data.compareRows:UI.data.groupRows.filter(row=>row.parentId===(UI.groupParent||UI.data.records[0].id));
    return[];
  };
  UI.updateGroupLabels=()=>{
    if(!UI.model.sourceGroup)return;const v=variant();
    document.querySelector('[data-group-description]').textContent=v.description;document.querySelector('[data-group-title]').textContent=v.title;document.querySelector('[data-group-relation]').textContent={'parent-child':'父子联动','parallel-compare':'并列对比','selection-transfer':'选择穿梭'}[v.relationType];
    document.querySelectorAll('[data-group-pane]').forEach((pane,index)=>{
      pane.querySelector('[data-pane-title]').textContent=v.relationType==='selection-transfer'?(index?'目标表':'候选表'):v.relationType==='parallel-compare'?(index?'执行表':'计划表'):`列表${index+1}`;
      pane.querySelector('[data-pane-meta]').textContent=v.relationType==='parent-child'&&index?UI.data.records.find(r=>r.id===(UI.groupParent||UI.data.records[0].id)).code:`${UI.sourceGroupRows(index?'group-secondary':'group-primary').length} 行`;
      pane.querySelector('[data-group-transfer]').hidden=v.relationType!=='selection-transfer';
    });
  };
  const rerender=()=>{UI.tables.forEach(table=>table.render());UI.updateGroupLabels();};
  UI.groupSelectionChanged=table=>{
    if(variant().relationType==='parent-child'&&table.root.id==='main-table'){UI.groupParent=[...table.selected][0]||UI.groupParent||UI.data.records[0].id;table.selected=new Set([UI.groupParent]);rerender();}else table.render();
  };
  UI.chooseGroupParent=id=>{UI.groupParent=id;UI.tables.get('main-table').selected=new Set([id]);rerender();};
  const resize=()=>{const root=document.querySelector('.bip-group-panes'),ratio=UI.read(`group-sizes:${variant().key}`,50);root.querySelector('[data-group-pane="0"]').style.flexBasis=`${ratio}%`;};
  UI.on('group-variant',target=>{
    UI.sourceGroupVariant=target.dataset.key;const v=variant(),relation=v.relationType;UI.groupRelation=relation;
    document.querySelector('.bip-group-panes').dataset.direction=v.direction;document.querySelector('.bip-group-panes').removeAttribute('data-maximized');
    document.querySelectorAll('[data-action="group-variant"]').forEach(button=>button.setAttribute('aria-pressed',String(button===target)));
    for(const[index,id]of['main-table','secondary-table'].entries()){
      const table=UI.tables.get(id),set=relation==='parent-child'?(index?'detail':'master'):relation==='parallel-compare'?'compare':'transfer';
      table.columns=clone(UI.model.columnSets[set]);UI.model.tables[id].columns=clone(UI.model.columnSets[set]);UI.model.tables[id].selectable=relation==='selection-transfer'||(relation==='parent-child'&&!index);table.selected=new Set(relation==='parent-child'&&!index?[UI.groupParent||UI.data.records[0].id]:relation==='selection-transfer'&&!index&&UI.sourceCandidates.some(r=>r.id==='candidate-1')?['candidate-1']:[]);table.filters={};table.sort=null;table.query={};
    }
    resize();rerender();
  });
  UI.on('group-transfer',target=>{
    const back=target.dataset.groupTransfer==='1',table=UI.tables.get(back?'secondary-table':'main-table');const rows=(back?UI.sourceTargets:UI.sourceCandidates).filter(row=>table.selected.has(row.id));
    if(!rows.length)return UI.message(back?'请先选择目标表数据':'请先选择候选数据','warning');
    if(back){UI.sourceTargets=UI.sourceTargets.filter(row=>!table.selected.has(row.id));UI.sourceCandidates.push(...rows.map(row=>({...row,status:'可加入'})));}
    else{UI.sourceCandidates=UI.sourceCandidates.filter(row=>!table.selected.has(row.id));UI.sourceTargets.push(...rows.map(row=>({...row,status:'已加入'})));}
    table.selected.clear();rerender();UI.message(back?'已移出目标表':'已加入目标表');
  });
  UI.on('group-maximize',target=>{const root=document.querySelector('.bip-group-panes');root.dataset.maximized=root.dataset.maximized===target.dataset.pane?'':target.dataset.pane;target.setAttribute('aria-pressed',String(root.dataset.maximized===target.dataset.pane));});
  UI.register('source-group',root=>{
    resize();UI.updateGroupLabels();const container=root.querySelector('.bip-group-panes'),bar=root.querySelector('.bip-group-resizer');
    bar.addEventListener('pointerdown',event=>{event.preventDefault();bar.setPointerCapture(event.pointerId);const vertical=variant().direction==='vertical',bounds=container.getBoundingClientRect(),size=vertical?bounds.height:bounds.width,min=vertical?180:280;
      const move=event=>{const point=(vertical?event.clientY-bounds.y:event.clientX-bounds.x),clamped=Math.min(size-min,Math.max(min,point));container.querySelector('[data-group-pane="0"]').style.flexBasis=`${clamped/size*100}%`;};
      const up=()=>{UI.write(`group-sizes:${variant().key}`,parseFloat(container.querySelector('[data-group-pane="0"]').style.flexBasis));bar.removeEventListener('pointermove',move);bar.removeEventListener('pointerup',up);};bar.addEventListener('pointermove',move);bar.addEventListener('pointerup',up);
    });
    root.addEventListener('click',event=>{const row=event.target.closest('#main-table tr[data-row]');if(!row||event.target.closest('button,input')||variant().relationType!=='parent-child')return;UI.chooseGroupParent(row.dataset.row);});
  });
})(window.DeliveryUI);
