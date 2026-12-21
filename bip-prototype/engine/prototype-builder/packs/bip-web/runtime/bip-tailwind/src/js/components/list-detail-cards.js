(function(UI){
  'use strict';
  const e=UI.escape;
  const referenceList=()=>!UI.model.businessProduction && UI.model.key==='StandardListTinperTemplate';
  let table,page,panel,activeId,query='',editor=false,pending=null,sequence=0,externalDetail=false,compositionPending=null,fallbackNotice=null;
  let cardEdit=null,cardEditButton=null;
  const inComposition=new URLSearchParams(location.search).get('composition')==='1';
  const frame=()=>panel.querySelector('[data-card-detail]');
  // file: documents have opaque message origins; pin the sender frame and path below.
  const targetOrigin=()=>location.protocol==='file:'?'*':location.origin;
  const paramNames=new Set(['id','mode','returnPage','createSource','createSourceLabel','lookupToken','lookupKey','lookupValue','lookupId','lookupLabelKey','lookupLabelValue','page','preview','theme','embedded','seed','sourceId','documentName']);
  function permittedURL(route,base=location.href){
    let url;try{url=new URL(route,base);}catch{return null;}
    const current=new URL(location.href),dir=current.pathname.slice(0,current.pathname.lastIndexOf('/')+1);
    const pages=new Set((UI.model.navigation||[]).map(item=>item.key+'.html'));
    if(url.origin!==current.origin||!url.pathname.startsWith(dir)||url.pathname.slice(dir.length).includes('/')||!pages.has(url.pathname.slice(dir.length)))return null;
    if([...url.searchParams].some(([key,value])=>!paramNames.has(key)||value.length>4096))return null;
    return url;
  }
  function safeParams(params){
    if(params==null)return {};
    if(typeof params!=='object'||Array.isArray(params))return null;
    const entries=Object.entries(params);
    if(entries.some(([key,value])=>!paramNames.has(key)||!['string','number','boolean'].includes(typeof value)||String(value).length>4096))return null;
    return Object.fromEntries(entries.map(([key,value])=>[key,String(value)]));
  }

  function leaveCardEdit(commit,cancel){
    const session=cardEdit;
    if(!session)return commit();
    if(UI.businessBusy||session.confirming)return cancel();
    const discard=()=>{session.dialog.close('cancel');cardEdit=null;commit();};
    if(!session.dirty())return discard();
    session.confirming=true;
    let confirmed=false;
    const prompt=UI.confirm('放弃未保存修改','尚有未保存修改，确定放弃？',()=>{confirmed=true;discard();});
    prompt.addEventListener('close',()=>{session.confirming=false;if(!confirmed)cancel();},{once:true});
  }
  function leave(url,commit,cancel=()=>{}){
    if(cardEdit)return leaveCardEdit(commit,cancel);
    if(pending)return cancel();
    if(!editor)return commit();
    const requestId=++sequence;pending={requestId,commit,cancel};
    frame().contentWindow.postMessage({type:'delivery:request-leave',requestId,operation:'replace',url},targetOrigin());
  }
  function detailURL(id){
    const route=UI.model.routes?.detail;
    if(!id||!route||(!referenceList()&&!UI.model.requiredActions?.includes('browse')))return null;
    const url=permittedURL(route);if(!url)return null;
    url.searchParams.set('id',id);url.searchParams.set('embedded','1');
    const theme=new URLSearchParams(location.search).get('theme');if(theme)url.searchParams.set('theme',theme);
    return url.href;
  }
  function showDetail(id,leftHasRecords=false){
    const url=detailURL(id),view=frame(),empty=panel.querySelector('[data-card-empty-detail]');
    view.hidden=!url;empty.hidden=!!url;editor=false;
    if(url)view.src=url;else{view.removeAttribute('src');empty.textContent=id?'当前页面未配置可用的详情':leftHasRecords?'请从左侧选择记录':'暂无单据详情';}
  }
  const visibleColumns=()=>table.columns.filter(column=>column.visible!==false);
  function display(column,row,referenceIndexes){
    const raw=row[column.key];if(UI.isEmptyValue?UI.isEmptyValue(raw):raw==null||typeof raw==='string'&&!raw.trim()||Array.isArray(raw)&&!raw.length)return UI.model.businessProduction?'空':'';
    if(column.protectedDisplay&&!UI.safeMaskedValue(column.protectedDisplay.format,raw))return '••••';
    if(column.reference?.selfLabel)return UI.documentReference.display(column,raw,referenceIndexes);
    if(column.options){const option=column.options.find(item=>UI.optionValue(item)===String(raw));if(option!=null)return UI.optionLabel(option);}
    return column.type==='money'?UI.amountText(raw):String(raw);
  }
  function proposeComposition(record,commit,cancel,validate,focus=false){
    if(compositionPending){cancel();return;}
    const requestId=++sequence,waiting={requestId,commit,cancel,validate,timer:null};
    waiting.timer=setTimeout(()=>{if(compositionPending!==waiting)return;compositionPending=null;cancel();UI.message('组合工作区未响应，已保留当前选择','warning');},6000);
    compositionPending=waiting;
    window.parent.postMessage({type:'delivery:composition-card-propose',requestId,record:record||null,focus},targetOrigin());
  }
  function transitionComposition(mutate,cancel=()=>{},requestedId,force=false,after=()=>{},focus=false){
    if(compositionPending){cancel();return;}
    const snapshot=()=>({page:table.page,size:table.size,onlySelected:table.onlySelected,selected:[...table.selected],query,activeId});
    const restore=state=>{table.page=state.page;table.size=state.size;table.onlySelected=state.onlySelected;table.selected.clear();state.selected.forEach(id=>table.selected.add(id));query=state.query;activeId=state.activeId;UI.resetNativeList(table);};
    const preview=()=>{const state=snapshot();try{mutate();UI.resetNativeList(table);const result=UI.page(rows(),table.page,table.size),target=requestedId===undefined?(result.rows.some(row=>row.id===activeId)?activeId:result.rows[0]?.id):requestedId;return result.rows.find(row=>row.id===target)||null;}finally{restore(state);}};
    const previous=snapshot(),record=preview(),signature=JSON.stringify(record);
    if(requestedId!==undefined&&!record){cancel();UI.message('该记录已不存在，请刷新后重试','warning');return;}
    const commit=()=>{mutate();UI.resetNativeList(table);activeId=record?.id;UI.compositionCurrent=record;render();after();};
    if(!force&&record?.id===previous.activeId)return commit();
    proposeComposition(record,commit,cancel,()=>JSON.stringify(preview())===signature,focus);
  }
  function rows(referenceIndexes=new Map()){
    const source=UI.nativeListData(table)?.outerRows||[];
    const value=query.trim().toLocaleLowerCase();
    return value?source.filter(row=>visibleColumns().some(column=>display(column,row,referenceIndexes).toLocaleLowerCase().includes(value))):source;
  }
  function render(update=false){
    const referenceIndexes=new Map();
    const all=rows(referenceIndexes),result=UI.page(all,table.page,table.size);table.page=result.current;
    if(!externalDetail&&!result.rows.some(row=>row.id===activeId)){activeId=result.rows[0]?.id;update=true;}
    const visible=visibleColumns(),titleColumn=visible.find(column=>column.key===UI.model.identity)||visible[0],others=visible.filter(column=>column!==titleColumn),columns=referenceList()?['tradeType','customer'].map(key=>visible.find(column=>column.key===key)).filter(Boolean):others.slice(0,2);
    for(const column of others)if(column.linkTarget?.relation==='foreign-key'&&!columns.includes(column))columns.push(column);
    const checked=result.rows.filter(row=>table.selected.has(row.id)).length;
    panel.querySelector('[data-card-rows]').innerHTML=result.rows.map(row=>{
      const title=titleColumn?display(titleColumn,row,referenceIndexes):'',detail=columns.map(column=>{if(column.protectedDisplay)return '<span class="bip-record-metaLine"><span>'+e(column.label)+'：</span>'+UI.protectedDisplayMarkup(column,row[column.key],row.id)+'</span>';const value=e(display(column,row,referenceIndexes)),foreign=column.linkTarget?.relation==='foreign-key'&&UI.canOpenListLink?.(column,row);return `<span class="bip-record-metaLine"><span>${e(column.label)}：</span>${foreign?`<button type="button" class="bip-cell-link" data-action="record-open" data-id="${e(row.id)}" data-key="${e(column.key)}">${value}</button>`:`<strong>${value}</strong>`}</span>`;}).join('');
      return `<div class="bip-record-item ${row.id===activeId?'bip-record-item-active':''}" data-card-pick="${e(row.id)}" ${(externalDetail||detailURL(row.id))?`role="button" tabindex="0" aria-label="查看 ${e(title)}"`:'aria-disabled="true"'}><span class="bip-record-item-check"><input type="checkbox" class="bip-check" data-card-check="${e(row.id)}" aria-label="选择 ${e(title)}" ${table.selected.has(row.id)?'checked':''}></span><span class="bip-record-item-body"><span class="bip-record-orderNo">${e(title)}</span>${detail}</span></div>`;
    }).join('')||'<div class="bip-record-empty" role="status">'+(UI.records?.length?'当前条件下没有匹配的单据':'暂无单据')+'</div>';
    const allBox=panel.querySelector('[data-card-select-all]');allBox.checked=result.rows.length>0&&checked===result.rows.length;allBox.indeterminate=checked>0&&checked<result.rows.length;
    panel.querySelector('[data-card-count]').textContent=`已选 ${table.selected.size} 行`;panel.querySelector('[data-card-total]').textContent=`共 ${all.length} 条`;
    panel.querySelector('[data-card-prev]').disabled=result.current<=1;panel.querySelector('[data-card-next]').disabled=result.current>=result.totalPages;
    panel.querySelector('[data-card-page]').textContent=`${result.current} / ${result.totalPages}`;panel.querySelector('[data-card-size]').value=String(table.size);
    if(cardEditButton){
      cardEditButton.parentElement.hidden=!detailURL(activeId);
      cardEditButton.dataset.id=activeId||'';
      const reason=UI.businessEditBlockReason(result.rows.find(row=>row.id===activeId));
      cardEditButton.disabled=Boolean(reason);cardEditButton.title=reason;
    }
    if(update&&!externalDetail)showDetail(activeId,result.rows.length>0);
  }
  function init(){
    if(!referenceList()&&(!UI.model.businessProduction||!UI.model.sourceList))return;
    if(inComposition){
      window.addEventListener('message',event=>{
        if(event.source!==window.parent||(location.protocol==='file:'?event.origin!=='null':event.origin!==location.origin))return;
        const data=event.data||{};
        if(data.type==='delivery:composition-connect'&&data.cardDetailExternal===true&&!panel&&!fallbackNotice){mount(true);return;}
        if(data.type==='delivery:composition-connect'&&data.cardDetailExternal===false&&!panel&&!fallbackNotice){
          const original=UI.actions.get('source-view'),source=document.querySelector('[data-source-list-page]');if(!original||!source)return;
          fallbackNotice=document.createElement('p');fallbackNotice.className='bip-composition-card-notice';fallbackNotice.setAttribute('role','status');fallbackNotice.textContent='当前组合未声明与列表对应的同实体详情窗格，保留原卡片视图，暂未还原左卡右详情。';fallbackNotice.hidden=true;source.before(fallbackNotice);
          UI.actions.set('source-view',(target,event)=>{fallbackNotice.hidden=target.dataset.view!=='cards';return original(target,event);});return;
        }
        if(data.type==='delivery:composition-card-ack'&&compositionPending?.requestId===data.requestId){clearTimeout(compositionPending.timer);return;}
        if(data.type==='delivery:composition-card-revalidate'&&compositionPending?.requestId===data.requestId){let valid=false;try{valid=compositionPending.validate()===true;}catch{}window.parent.postMessage({type:'delivery:composition-card-revalidated',requestId:data.requestId,valid},targetOrigin());return;}
        if(data.type==='delivery:composition-card-result'&&compositionPending?.requestId===data.requestId){const next=compositionPending;compositionPending=null;clearTimeout(next.timer);return data.committed===true?next.commit():next.cancel();}
        if(panel&&['delivery:composition-filter','delivery:composition-selection-rollback'].includes(data.type))setTimeout(()=>{activeId=UI.compositionCurrent?.id;UI.resetNativeList(table);render();},0);
      });return;
    }
    mount(false);
  }
  function mountCardEdit(){
    const spec=UI.model.businessDialogs?.find(item=>item.cardPresentation==='inline'&&item.trigger.scope==='row'&&item.trigger.action==='edit'&&item.submit.action==='update');
    if(!spec||!UI.model.businessProduction||!UI.model.requiredActions?.includes('edit')||
       !UI.model.requiredActions.includes('browse')||!permittedURL(UI.model.routes?.detail))return;
    const pane=panel.querySelector('.list-detail-main'),bar=document.createElement('div');
    bar.dataset.cardEditBar='';
    cardEditButton=document.createElement('button');
    cardEditButton.type='button';cardEditButton.className='bip-button';cardEditButton.dataset.cardEdit='';
    cardEditButton.textContent=spec.title;bar.append(cardEditButton);pane.prepend(bar);
    cardEditButton.addEventListener('click',()=>{
      if(cardEdit||!detailURL(activeId)||!UI.openPlannedBusinessDialog('edit',cardEditButton,pane))return;
      const dialog=pane.querySelector('dialog[data-card-editor][open]');if(!dialog)return;
      const form=UI.dialogForms.get(dialog.querySelector('[data-dialog-form]')),initial=structuredClone(form.collect());
      const session={dialog,dirty:()=>!UI.sameBusinessRecord(initial,form.collect()),confirming:false};
      cardEdit=session;
      dialog.querySelector('form').addEventListener('submit',event=>{
        if(event.submitter?.value==='cancel'&&session.dirty()){
          event.preventDefault();
          leaveCardEdit(()=>{UI.resetNativeList(table);render(true);},()=>{});
        }
      });
      dialog.addEventListener('close',()=>{
        if(cardEdit!==session)return;
        cardEdit=null;UI.resetNativeList(table);render(true);
      },{once:true});
    });
    window.addEventListener('beforeunload',event=>{
      if(cardEdit?.dirty()){event.preventDefault();event.returnValue='';}
    });
    if(window.parent!==window){
      window.addEventListener('message',event=>{
        if(event.source!==window.parent||(location.protocol==='file:'?event.origin!=='null':event.origin!==location.origin))return;
        const request=event.data;
        if(request?.type!=='delivery:request-leave'||!['replace','close'].includes(request.operation))return;
        const reply=decision=>window.parent.postMessage({type:'delivery:leave-response',requestId:request.requestId,decision},targetOrigin());
        leaveCardEdit(()=>reply('proceed'),()=>reply('cancel'));
      });
      window.parent.postMessage({type:'delivery:edit-ready'},targetOrigin());
    }
  }
  function mount(useExternalDetail){
    externalDetail=useExternalDetail;
    table=UI.tables.get('main-table');page=document.querySelector('[data-source-list-page]');if(!table||!page)return;
    panel=document.createElement('section');panel.className='bip-record-workspace list-detail-cards';panel.hidden=true;if(externalDetail)panel.dataset.compositionDetail='external';
    panel.innerHTML=`<aside class="bip-record-list-pane"><div class="bip-record-list-content"><div class="bip-record-query"><div class="bip-record-scheme-row"><strong>单据列表</strong></div><div class="bip-record-search"><input type="search" data-card-search aria-label="搜索单据" placeholder="搜索单据"></div></div><div class="bip-record-operation"><div class="bip-button-group"><button type="button" class="bip-button bip-icon" data-card-table aria-label="返回列表视图" title="列表视图"><span class="bip-glyph">&#xe6be;</span></button><button type="button" class="bip-button bip-icon bip-view-active" aria-label="卡片视图" aria-pressed="true"><span class="bip-glyph">&#xe6a1;</span></button></div><button type="button" class="bip-button" data-card-refresh aria-label="刷新列表" title="刷新列表">刷新</button><div data-ui="dropdown" class="bip-dropdown" data-card-more><button type="button" class="bip-button bip-icon bip-borderless" data-action="dropdown" aria-label="更多列表操作" title="更多列表操作" aria-haspopup="menu" aria-expanded="false" aria-controls="card-list-more"><span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs.more};</span></button><div popover="auto" id="card-list-more" data-menu class="bip-menu" role="menu"><button type="button" class="bip-button" data-card-search-clear role="menuitem">清空搜索</button><button type="button" class="bip-button" data-card-clear role="menuitem">清空选择</button></div></div></div><div class="bip-record-selection"><label><input class="bip-check" type="checkbox" data-card-select-all>本页全选</label></div><div class="bip-record-list-viewport" data-card-rows></div><footer class="bip-record-footer"><div class="bip-record-footer-selection"><span data-card-count></span><button type="button" class="bip-record-clear" data-card-clear>清空</button></div><div class="bip-record-footer-pager"><span data-card-total></span><div><button type="button" data-card-prev aria-label="上一页">‹</button><span data-card-page></span><button type="button" data-card-next aria-label="下一页">›</button><select data-card-size aria-label="每页条数"><option>10</option><option>20</option><option>50</option></select><span>条</span></div></div></footer></div></aside>${externalDetail?'':'<div class="list-detail-main"><iframe data-card-detail title="单据详情"></iframe><div data-card-empty-detail hidden>暂无单据</div></div>'}`;
    page.after(panel);UI.mount(panel.querySelector('[data-card-more]'));
    // Keep one query form; the responsive table toolbar owns its own create element.
    const shared=[];
    const create=page.querySelector('[data-action="record-create"]');
    function share(control,host){
      if(!control)return;
      const origin=document.createComment('standard list control');
      control.before(origin);shared.push({control,origin,host});
    }
    if(create&&(!UI.model.businessProduction||UI.model.requiredActions?.includes('create'))){
      const control=(create.closest('.bip-create-split')||create).cloneNode(true);
      for(const menu of control.querySelectorAll('[id]')){
        const id=menu.id;menu.id='card-'+id;
        for(const trigger of control.querySelectorAll('[aria-controls]'))if(trigger.getAttribute('aria-controls')===id)trigger.setAttribute('aria-controls',menu.id);
      }
      control.hidden=false;panel.querySelector('[data-card-refresh]').before(control);UI.mount(control);
    }
    const queryPanel=(!UI.model.businessProduction||UI.model.queryFields?.length||UI.model.requiredActions?.includes('advanced-search'))&&(page.querySelector('.bip-business-query-shell')||page.querySelector('[data-search-region]'));
    if(queryPanel){
      const filters=document.createElement('details'),summary=document.createElement('summary');
      filters.className='bip-card-filters';summary.textContent='筛选与查询方案';filters.append(summary);
      panel.querySelector('.bip-record-query').append(filters);share(queryPanel,filters);
    }
    const viewKey='list-view:'+UI.model.key;
    function visibleView(cards){
      if(!externalDetail)for(const {control,origin,host} of shared){
        if(cards)host.append(control);else origin.after(control);
      }
      page.hidden=cards;panel.hidden=!cards;
      if(!externalDetail)UI.write?.(viewKey,cards?'cards':'table');
    }
    table.cardsDidRender=()=>{if(!panel.hidden&&!externalDetail&&!cardEdit&&!editor)render();};

    if(!externalDetail)mountCardEdit();
    window.addEventListener('message',event=>{
      if(externalDetail||cardEdit)return;
      if(event.source!==frame().contentWindow||(location.protocol==='file:'?event.origin!=='null':event.origin!==location.origin))return;
      if(event.data?.type==='delivery:edit-ready'){editor=true;return;}
      if(event.data?.type==='delivery:leave-response'&&pending?.requestId===event.data.requestId){const request=pending;pending=null;return ['proceed','reuse'].includes(event.data.decision)?request.commit():request.cancel();}
      if(event.data?.type!=='delivery:navigate'||typeof event.data.file!=='string')return;
      const url=permittedURL(event.data.file,frame().src),params=safeParams(event.data.params);if(!url||!params)return;
      if(event.data.id!=null&&(typeof event.data.id!=='string'||event.data.id.length>4096))return;
      if(event.data.mode!=null&&(typeof event.data.mode!=='string'||event.data.mode.length>4096))return;
      if(event.data.tabAction!=null&&!['edit','create','copy'].includes(event.data.tabAction))return;
      if(event.data.documentCode!=null&&(typeof event.data.documentCode!=='string'||event.data.documentCode.length>4096))return;
      const notice=event.data.notice;
      if(notice!=null&&(typeof notice!=='object'||typeof notice.text!=='string'||notice.text.length>4096||notice.type!=null&&typeof notice.type!=='string'||notice.duration!=null&&!Number.isFinite(notice.duration)))return;
      if(new URLSearchParams(location.search).get('embedded')==='1'&&window.parent!==window){window.parent.postMessage({type:'delivery:navigate',file:url.href,params,id:event.data.id,mode:event.data.mode,tabAction:event.data.tabAction,documentCode:event.data.documentCode,notice:notice?{text:notice.text,type:notice.type,duration:notice.duration}:undefined},targetOrigin());return;}
      for(const [key,value] of Object.entries(params))url.searchParams.set(key,value);
      if(event.data.id)url.searchParams.set('id',event.data.id);if(event.data.mode)url.searchParams.set('mode',event.data.mode);
      url.searchParams.delete('embedded');location.assign(url.href);
    });
    // The app refreshes records on storage events; redraw after its handler, without
    // replacing a potentially dirty embedded editor.
    window.addEventListener('storage',event=>{
      if(event.key!==null&&event.key!==`${UI.namespace}:records:${UI.model.dataset}`)return;
      setTimeout(()=>{if(!panel.hidden&&!editor&&!cardEdit){if(externalDetail)transitionComposition(()=>{},()=>{},undefined,true);else{UI.resetNativeList(table);render();}}},0);
    });
    const oldView=UI.actions.get('source-view');
    UI.actions.set('source-view',(target,event)=>{if(target.dataset.view!=='cards')return oldView(target,event);if(externalDetail){activeId=UI.compositionCurrent?.id;return transitionComposition(()=>{query='';},()=>{},undefined,false,()=>{visibleView(true);table.root.dataset.view='table';panel.querySelector('[data-card-search]').value='';});}visibleView(true);table.root.dataset.view='table';activeId=undefined;query='';panel.querySelector('[data-card-search]').value='';render(true);});
    panel.addEventListener('click',event=>{
      if(event.target.closest('[data-action="protected-reveal"]'))return;
      const createButton=event.target.closest('[data-action="record-create"]');
      if(createButton&&(cardEdit||editor)){
        event.stopPropagation();leave(location.href,()=>UI.actions.get('record-create')(createButton,event));return;
      }
      const link=event.target.closest('[data-action="record-open"]');
      if(link){
        if(cardEdit){event.stopPropagation();leaveCardEdit(()=>UI.actions.get('record-open')(link,event),()=>{});}
        return;
      }
      if(externalDetail){
        if(event.target.closest('[data-card-table]')){visibleView(false);oldView(page.querySelector('[data-action="source-view"][data-view="table"]'),event);table.render();return;}
        if(event.target.closest('[data-card-refresh]'))return transitionComposition(()=>{table.page=1;},()=>{},undefined,true);
        if(event.target.closest('[data-card-search-clear]'))return transitionComposition(()=>{query='';table.page=1;},()=>{},undefined,false,()=>{panel.querySelector('[data-card-search]').value='';});
        if(event.target.closest('[data-card-clear]'))return transitionComposition(()=>{table.selected.clear();table.onlySelected=false;});
        if(event.target.closest('[data-card-prev]')||event.target.closest('[data-card-next]'))return transitionComposition(()=>{table.page+=event.target.closest('[data-card-prev]')?-1:1;});
        if(event.target.closest('input,select'))return;
        const card=event.target.closest('[data-card-pick]');if(card)return transitionComposition(()=>{},()=>{},card.dataset.cardPick,card.dataset.cardPick===activeId,()=>{},true);
        return;
      }
      if(event.target.closest('[data-card-table]'))return leave(location.href,()=>{visibleView(false);oldView(page.querySelector('[data-action="source-view"][data-view="table"]'),event);table.render();});
      if(event.target.closest('[data-card-refresh]'))return leave(detailURL(activeId)||location.href,()=>{table.page=1;UI.resetNativeList(table);render(true);});
      if(event.target.closest('[data-card-search-clear]'))return leave(detailURL(activeId)||location.href,()=>{query='';table.page=1;panel.querySelector('[data-card-search]').value='';render(true);});
      if(event.target.closest('[data-card-clear]'))return leave(location.href,()=>{table.selected.clear();table.onlySelected=false;UI.resetNativeList(table);render();});
      if(event.target.closest('[data-card-prev]')||event.target.closest('[data-card-next]'))return leave(location.href,()=>{table.page+=event.target.closest('[data-card-prev]')?-1:1;render(true);});
      if(event.target.closest('input,select'))return;
      const item=event.target.closest('[data-card-pick]');if(item&&detailURL(item.dataset.cardPick)&&item.dataset.cardPick!==activeId)leave(detailURL(item.dataset.cardPick)||location.href,()=>{activeId=item.dataset.cardPick;render(true);});
    });
    panel.addEventListener('keydown',event=>{const item=event.target.closest('[data-card-pick]');if(item&&event.target===item&&(event.key==='Enter'||event.key===' ')){event.preventDefault();item.click();}});
    panel.addEventListener('change',event=>{const target=event.target;
      if(externalDetail){
        if(target.matches('[data-card-check]')){const checked=target.checked;return transitionComposition(()=>{checked?table.selected.add(target.dataset.cardCheck):table.selected.delete(target.dataset.cardCheck);},()=>{target.checked=!checked;});}
        if(target.matches('[data-card-select-all]')){const checked=target.checked;return transitionComposition(()=>{UI.page(rows(),table.page,table.size).rows.forEach(row=>checked?table.selected.add(row.id):table.selected.delete(row.id));},()=>render());}
        if(target.matches('[data-card-size]')){const size=Number(target.value);return transitionComposition(()=>{table.size=size;table.page=1;},()=>{target.value=String(table.size);});}
        return;
      }
      if(target.matches('[data-card-check]')){const checked=target.checked;leave(location.href,()=>{checked?table.selected.add(target.dataset.cardCheck):table.selected.delete(target.dataset.cardCheck);UI.resetNativeList(table);render();},()=>{target.checked=!checked;});}
      else if(target.matches('[data-card-select-all]')){const checked=target.checked;leave(location.href,()=>{UI.page(rows(),table.page,table.size).rows.forEach(row=>checked?table.selected.add(row.id):table.selected.delete(row.id));UI.resetNativeList(table);render();},()=>render());}
      else if(target.matches('[data-card-size]')){const value=Number(target.value),old=table.size;leave(location.href,()=>{table.size=value;table.page=1;render(true);},()=>{target.value=String(old);});}
    });
    const search=panel.querySelector('[data-card-search]');
    const applySearch=()=>{const next=search.value;if(externalDetail)return transitionComposition(()=>{query=next;table.page=1;},()=>{search.value=query;});leave(location.href,()=>{query=next;table.page=1;render(true);},()=>{search.value=query;});};
    search.addEventListener('input',()=>{if(!editor&&!cardEdit)applySearch();});
    search.addEventListener('change',()=>{if(search.value!==query)applySearch();});
    if(!externalDetail&&UI.read?.(viewKey,'table')==='cards'){
      const trigger=page.querySelector('[data-action="source-view"][data-view="cards"]');
      if(trigger)UI.actions.get('source-view')(trigger);
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})(window.DeliveryUI);
