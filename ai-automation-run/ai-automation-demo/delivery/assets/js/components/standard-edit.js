// Page-local draft and detail-row behavior from DetailPageTinperTemplateEdit.
(function(UI){
  const state=()=>UI.standardEditState||(UI.standardEditState={draftSeed:1,rowSeed:2});
  const copy=value=>JSON.parse(JSON.stringify(value));
  const draftKey=()=>`drafts:${UI.model.dataset}`;
  const draftLabel=()=>document.querySelectorAll('[data-action="draft-open"]').forEach(button=>button.textContent='草稿箱');
  const native=()=>!UI.model.businessProduction&&(UI.model.templateKey||UI.model.key)==='DetailPageTinperTemplateEdit';
  function modal(title,width,content,confirm,onConfirm,box=false,save=false){
    const previous=document.activeElement,dialog=document.createElement('dialog');
    dialog.dataset.dialogFieldAppearance='linear';dialog.className='bip-draft-modal'+(box?' bip-draft-box':'')+(save?' bip-draft-save':'');dialog.style.width=width+'px';dialog.setAttribute('aria-labelledby','draft-dialog-title');
    dialog.innerHTML=`<header class="bip-draft-header"><h2 id="draft-dialog-title">${UI.escape(title)}</h2><button type="button" class="bip-draft-close" aria-label="关闭" data-draft-cancel><i class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs.close};</i></button></header><div class="bip-draft-body">${content}</div>${box?'':`<footer class="bip-draft-footer"><button type="button" class="bip-button" data-draft-cancel>取消</button><button type="button" class="bip-button bip-primary" data-draft-confirm>${UI.escape(confirm)}</button></footer>`}`;
    dialog.querySelectorAll('[data-draft-cancel]').forEach(button=>button.addEventListener('click',()=>dialog.close()));
    dialog.querySelector('[data-draft-confirm]')?.addEventListener('click',()=>onConfirm?onConfirm(dialog):dialog.close());
    dialog.addEventListener('close',()=>{dialog.remove();if(!document.querySelector('.bip-draft-modal[open]'))previous?.focus();});
    document.body.append(dialog);dialog.showModal();return dialog;
  }
  function openDraftBox(){
    const drafts=UI.read(draftKey(),[]),dialog=modal('草稿箱',760,'',null,null,true),body=dialog.querySelector('.bip-draft-body');
    let page=1,size=10;
    const render=()=>{
      const pages=Math.max(1,Math.ceil(drafts.length/size));page=Math.min(page,pages);
      body.innerHTML=`<table class="bip-draft-table"><thead><tr><th>序号</th><th>草稿名称</th><th>创建时间</th><th aria-label="操作"></th></tr></thead><tbody>${drafts.length?drafts.slice((page-1)*size,page*size).map((draft,index)=>{const position=(page-1)*size+index;return `<tr><td>${position+1}</td><td>${UI.escape(draft.name)}</td><td>${UI.escape(draft.createdAt||draft.savedAt||'—')}</td><td><button type="button" data-draft-use="${position}">使用</button><button type="button" data-draft-delete="${position}">删除</button></td></tr>`;}).join(''):''}</tbody></table>${drafts.length?'':'<div class="bip-draft-empty" role="status"><img src="assets/workbench/shared/noData.png" alt=""><span>暂时没有数据哦~</span></div>'}<div class="bip-draft-pagination"><span>共 ${drafts.length} 条</span><button type="button" data-draft-page="first" aria-label="第一页">«</button><button type="button" data-draft-page="previous" aria-label="上一页">‹</button><span class="bip-draft-current">${page}</span><button type="button" data-draft-page="next" aria-label="下一页">›</button><button type="button" data-draft-page="last" aria-label="最后一页">»</button><select data-draft-size aria-label="每页条数"><option value="10" ${size===10?'selected':''}>10</option><option value="20" ${size===20?'selected':''}>20</option><option value="50" ${size===50?'selected':''}>50</option></select><span>条</span></div>`;
    };
    body.addEventListener('click',event=>{
      const button=event.target.closest('button');if(!button)return;
      if(button.hasAttribute('data-draft-use')){const draft=drafts[Number(button.dataset.draftUse)];if(!draft?.record)return UI.message('该草稿无法使用','warning');const record=copy(draft.record);UI.current={...UI.current,...record,details:record.details||UI.current.details||{}};UI.editing=true;UI.dirty=true;UI.refresh();dialog.close();UI.message('已使用草稿');return;}
      if(button.hasAttribute('data-draft-delete')){const index=Number(button.dataset.draftDelete),next=drafts.filter((_,position)=>position!==index);if(!UI.write(draftKey(),next))return UI.message('删除草稿失败','warning');drafts.splice(index,1);draftLabel();render();UI.message('已删除草稿');return;}
      if(button.hasAttribute('data-draft-page')){const next={first:1,previous:page-1,next:page+1,last:Math.max(1,Math.ceil(drafts.length/size))}[button.dataset.draftPage];if(next===page||next<1||next>Math.max(1,Math.ceil(drafts.length/size)))return UI.message(next<page?'已是第一页':'已是最后一页');page=next;render();}
    });
    body.addEventListener('change',event=>{if(event.target.matches('[data-draft-size]')){size=Number(event.target.value);page=1;render();}});
    render();return dialog;
  }
  function openDraftSave(){
    const now=new Date(),pad=value=>String(value).padStart(2,'0');
    const name=`${UI.model.draftDefaultName||'标准模板草稿'} ${pad(now.getMonth()+1)}/${pad(now.getDate())}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    return modal('保存草稿',450,`<div class="bip-draft-field"><label for="standard-template-draft-name">草稿名称</label><input class="bip-input" id="standard-template-draft-name" placeholder="请输入草稿名称" value="${UI.escape(name)}"></div>`,'确定',dialog=>{
      const name=dialog.querySelector('input').value.trim();
      if(!name){UI.message('请输入草稿名称','warning');return;}
      const current=state(),seed=current.draftSeed++,drafts=UI.read(draftKey(),[]);
      const record=copy({...UI.current,...UI.forms.get('main-form')?.collect(),details:UI.current.details||{}});
      drafts.unshift({id:`draft-${Date.now()}-${seed}`,name,createdAt:new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date()),record});
      if(!UI.write(draftKey(),drafts))return UI.message('无法保存草稿','warning');
      draftLabel();
      dialog.close();openDraftBox();UI.message('已保存到草稿箱');
    },false,true);
  }
  function addRow(table,insert){
    const key=table.root.id.replace(/^detail-/,''),row={id:key+'-'+state().rowSeed++,...UI.model.tables[table.root.id].defaultRow};
    const target=[...table.selected][0],rows=[...table.rows],index=insert&&target?rows.findIndex(row=>row.id===target):-1;
    if(!insert||!target)rows.push(row);else if(index>=0)rows.splice(index,0,row);
    UI.setRows(table.root.dataset.source,rows);table.render();UI.dirty=true;UI.message(insert?'已插入一行':'已新增一行');
  }
  function deleteRows(table){
    if(!table.selected.size){UI.message('请选择需要删除的行');return;}
    const keys=new Set(table.selected);
    UI.confirm('确认删除','确认删除选中的明细行？',()=>{
      UI.setRows(table.root.dataset.source,table.rows.filter(row=>!keys.has(row.id)));table.selected.clear();table.render();UI.dirty=true;UI.message('已删除选中行');
    });
  }
  function editCell(table,target){
    const column=table.columns.find(column=>column.key===target.dataset.key);
    if(column?.editable===false)return;
    const row=table.rows.find(row=>row.id===target.dataset.row);
    row[column.key]=target.value;UI.documentFields?.markManual(row,column.key,table.columns);UI.dirty=true;
  }
  UI.standardEdit={native,openDraftBox,openDraftSave,addRow,deleteRows,editCell};
})(window.DeliveryUI);
