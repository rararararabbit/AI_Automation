(function(UI){
  const esc=UI.escape;
  const names={approval:'审批办理',collaboration:'协作助手',combined:'审批与协作'};
  let activeId=null,drawer=null;
  function state(){
    const spec=UI.model.documentSupport||{};
    const id=UI.current?.id;
    const row=Object.hasOwn(spec.records||{},id)?spec.records[id]:{};
    return {row,id,business:row.business??spec.business,approval:row.approval??spec.approval,
      collaboration:row.collaboration??spec.collaboration,combined:spec.combined};
  }
  function facts(items){
    return (items||[]).map(({label,value})=>`<div class="bip-assistant-assistantKeyValueItem"><span>${esc(label)}</span><strong>${esc(UI.displayFieldValue(value))}</strong></div>`).join('');
  }
  const list=items=>items?.length?`<ul>${items.map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`:'<p>暂无记录</p>';
  function closeDrawer(){
    if(drawer){drawer.close();drawer.remove();drawer=null;}
  }
  function panels(s){
    if(s.approval&&s.collaboration&&s.combined)return ['combined'];
    return ['approval','collaboration'].filter(k=>s[k]);
  }
  function available(){
    return UI.current && (UI.editing||UI.records?.some(row=>row.id===UI.current.id));
  }
  function button(key){
    const glyph=key==='collaboration'?'协':'审';
    return `<button type="button" class="bip-icon" data-document-trigger="${key}" data-action="document-support-open" aria-label="${names[key]}" title="${names[key]}" aria-haspopup="dialog"><span aria-hidden="true">${glyph}</span></button>`;
  }
  UI.updateDocumentSupport=()=>{
    const s=state(),present=available(),tpl=document.querySelector('template[data-document-business-template]');
    if(activeId!==s.id||!present){closeDrawer();activeId=s.id;}
    if(tpl){
      let aside=tpl.parentElement.querySelector('[data-document-support="business"]');
      if(present&&(s.business||tpl.hasAttribute('data-explicit-pane'))){
        if(!aside){aside=tpl.content.firstElementChild.cloneNode(true);tpl.after(aside);}
        aside.querySelector('[data-document-facts]').innerHTML=facts(s.row.facts);
      }else aside?.remove();
    }
    const anchor=document.querySelector('template[data-document-tools]');
    if(!anchor)return;
    const keys=present?panels(s):[];
    let tools=anchor.parentElement.querySelector('[data-document-launchers]');
    if(!keys.length){tools?.remove();closeDrawer();return;}
    if(!tools){tools=document.createElement('div');tools.className='bip-detail-actions';tools.dataset.documentLaunchers='';anchor.after(tools);}
    if(tools.dataset.modes!==keys.join(' ')){tools.innerHTML=keys.map(button).join('');tools.dataset.modes=keys.join(' ');}
    if(drawer)renderDrawer(drawer.dataset.documentSupport);
  };
  function renderDrawer(mode){
    const s=state(),id=UI.current?.[UI.model.identity]??'';
    let content='';
    if(mode==='approval'||mode==='combined'){
      const moves=UI.editing?[]:(UI.lifecycleMovesFor?.(UI.model,UI.current)||[]).filter(({move})=>/审批|审核|同意|驳回|拒绝|退回/.test(move.label));
      content+=`<section><h3>审批办理</h3><p>${esc(UI.statusDisplay(UI.model,UI.current)||'')}</p>${facts(s.row.approvalHistory)}${moves.map(({move,index})=>`<button type="button" class="bip-button" data-action="record-transition" data-id="${esc(s.id)}" data-transition="${index}">${esc(move.label)}</button>`).join('')}${moves.length||s.row.approvalHistory?.length?'':'<p>当前记录无可办理步骤</p>'}</section>`;
    }
    if(mode==='collaboration'||mode==='combined'){
      content+=`<section><h3>评论</h3>${list(s.row.comments)}</section><section><h3>附件</h3>${list(s.row.attachments)}</section>`;
    }
    drawer.querySelector('[data-support-record]').textContent=UI.displayFieldValue(id);
    drawer.querySelector('[data-support-body]').innerHTML=content;
  }
  UI.on('document-support-open',target=>{
    const mode=target.dataset.documentTrigger;
    if(!available()||!panels(state()).includes(mode))return;
    closeDrawer();drawer=document.createElement('dialog');drawer.className='bip-document-support-drawer';
    drawer.dataset.documentSupport=mode;drawer.setAttribute('aria-label',names[mode]);
    drawer.innerHTML=`<header><h2>${names[mode]}</h2><button type="button" aria-label="关闭" autofocus>×</button></header><strong data-support-record></strong><div data-support-body></div>`;
    const node=drawer;node.querySelector('button').onclick=closeDrawer;
    node.addEventListener('close',()=>{node.remove();if(drawer===node)drawer=null;},{once:true});
    document.body.append(node);renderDrawer(mode);node.showModal();
  });
})(window.DeliveryUI);
