/* State owned by an explicitly configured mobile list. Browser history keeps each level's query, position and focus. */
(function (UI) {
  'use strict';
  UI.mountListContext = function({body,store,idKey,state,refresh,setKeyword}) {
    const hierarchy=body.dataset.parentField, labelKey=body.dataset.hierarchyLabel;
    const adaptive=body.dataset.adaptive==='list-detail', root=body.querySelector('[data-record-list]');
    const scroll=body.querySelector('.standard-list-card__list .mt-list-body')||root;
    const search=body.querySelector('[data-ui="search"] input');
    const home=body.dataset.titleEdit, owner=body.dataset.mobileKey;
    const breadcrumbs=document.createElement('nav');
    breadcrumbs.className='mobile-list-breadcrumbs';
    breadcrumbs.setAttribute('aria-label','层级导航');
    if(hierarchy)body.querySelector('.standard-list-card__list').before(breadcrumbs);
    const pane=adaptive?document.createElement('aside'):null;
    const wide=adaptive?matchMedia('(min-width:840px), (horizontal-viewport-segments:2)'):null;
    const listShell=body.querySelector('.tma-app');
    function syncPaneFocus(){
      if(!adaptive)return;
      listShell.inert=Boolean(current?.pane)&&!wide.matches;
      if(listShell.inert&&listShell.contains(document.activeElement))frame?.focus();
    }
    wide?.addEventListener('change',syncPaneFocus);
    let frame=null, current, lock=null, seq=0;
    const defaults={sortKey:state.sortKey,statusFilter:state.statusFilter,advancedFilters:structuredClone(state.advancedFilters),timeRangeValue:structuredClone(state.timeRangeValue)};
    const origin=location.protocol==='file:'?'*':location.origin;
    if(pane) {
      pane.className='mobile-adaptive-pane';pane.setAttribute('aria-label','所选记录详情');
      body.append(pane);
    }
    const fresh=()=>({owner,category:'',selected:'',pane:'',top:0,search:'',filter:null,depth:0});
    const load=()=>history.state?.mobileList?.owner===owner?history.state.mobileList:fresh();
    const replace=()=>history.replaceState({...history.state,mobileList:current},'');
    const save=()=>{
      current.top=scroll.scrollTop;current.search=state.searchText;
      current.filter={sortKey:state.sortKey,statusFilter:state.statusFilter,advancedFilters:state.advancedFilters,timeRangeValue:state.timeRangeValue};
      replace();
    };
    const records=()=>new Map(store.getAll().map(row=>[row[idKey],row]));
    function ancestors(key,rows) {
      const chain=[],seen=new Set();
      while(key&&rows.has(key)&&!seen.has(key)) {
        seen.add(key);chain.unshift(rows.get(key));key=rows.get(key)[hierarchy];
      }
      return chain;
    }
    function changeLevel(key) {
      if(key===current.category)return;
      if(current.pane){guard(()=>{current.pane='';showPane();changeLevel(key);});return;}
      save();const rows=records(),chain=ancestors(current.category,rows);
      if(!key||chain.some(row=>row[idKey]===key)){
        const depth=key?chain.findIndex(row=>row[idKey]===key)+1:0;
        if(current.depth>depth){history.go(depth-current.depth);return;}
      }
      const u=new URL(location.href);key?u.searchParams.set('category',key):u.searchParams.delete('category');
      current={...fresh(),category:key,depth:current.depth+1};
      history.pushState({mobileList:current},'',u);restore();
    }
    function drawTrail() {
      if(!hierarchy)return;
      const chain=ancestors(current.category,records());
      breadcrumbs.replaceChildren();
      for(const [key,title] of [['',home],...chain.map(row=>[row[idKey],row[labelKey]||row[idKey]])]){
        const b=document.createElement('button');b.type='button';b.textContent=title;
        if(key===current.category)b.setAttribute('aria-current','page');else b.onclick=()=>changeLevel(key);
        breadcrumbs.append(b);
      }
      const back=body.querySelector('.mt-navbar-back');
      if(back&&current.category){back.hidden=false;back.removeAttribute('title');back.disabled=false;back.dataset.action='record-back';back.setAttribute('aria-label','返回上一级');}
      else if(back&&!body.dataset.listPage&&!back.matches('a')){back.hidden=true;back.disabled=true;delete back.dataset.action;back.setAttribute('aria-label','当前为入口页面');}
    }
    function showPane() {
      if(!pane)return;
      body.toggleAttribute('data-detail-active',Boolean(current.pane));pane.hidden=!current.pane;
      if(!current.pane){
        const hadFrame=!!frame;
        pane.replaceChildren();frame=null;syncPaneFocus();
        if(hadFrame&&current.selected)root.querySelector('[data-record-id="'+CSS.escape(current.selected)+'"] [data-action="record-browse"]')?.focus({preventScroll:true});
        return;
      }
      if(frame?.dataset.destination===current.pane)return;
      const u=new URL(current.pane,location.href);
      // Only pages linked by the reviewed list may appear in the split surface.
      if(u.pathname!==new URL(body.dataset.detailPage,location.href).pathname||u.origin!==location.origin){current.pane='';showPane();return;}
      frame=document.createElement('iframe');frame.title='记录详情';frame.dataset.destination=current.pane;u.searchParams.set('adaptiveDetail','1');frame.src=u.href;
      pane.replaceChildren(frame);syncPaneFocus();
    }
    function restore() {
      current=load();
      if(!history.state?.mobileList && hierarchy)current.category=new URLSearchParams(location.search).get('category')||'';
      if(hierarchy&&current.category&&!records().has(current.category))current.category='';
      Object.assign(state,structuredClone(defaults),current.filter||{});state.searchText=current.search;
      if(search)search.value=current.search;setKeyword(current.search);
      drawTrail();showPane();refresh();scroll.scrollTop=current.top;
    }
    function guard(proceed,deny) {
      if(!frame||!current.pane)return proceed();
      if(lock)return deny?.();
      const id=++seq;
      const timer=setTimeout(()=>{if(lock?.id===id){lock=null;deny?.();UI.toast('详情未响应，已保留当前记录');}},120000);
      lock={id,proceed,deny,timer};
      frame.contentWindow.postMessage({type:'mobile-shell-request-leave',requestId:id},origin);
    }
    window.addEventListener('message',event=>{
      if(!frame||event.source!==frame.contentWindow||event.origin!==(location.protocol==='file:'?'null':location.origin))return;
      if(event.data?.type==='mobile-adaptive-back'){history.back();return;}
      if(event.data?.type==='mobile-shell-leave-response'&&event.data.requestId===lock?.id){
        const tx=lock;clearTimeout(tx.timer);lock=null;
        if(event.data.decision==='proceed')tx.proceed();else tx.deny?.();
      }
    });
    window.addEventListener('popstate',()=>{
      if(!adaptive||!current?.pane||load().pane===current.pane)return restore();
      const previous=current;guard(restore,()=>{history.pushState({mobileList:previous},'',location.href);current=previous;});
    });
    window.addEventListener('pagehide',save);
    current=load();
    return {
      restore,save,
      filter(rows){return hierarchy?rows.filter(row=>String(row[hierarchy]??'')===current.category):rows;},
      decorate(node,row,parents){
        node.classList.toggle('is-current-record',row[idKey]===current.selected);
        const browse=node.querySelector('[data-action="record-browse"]');
        if(browse){
          browse.tabIndex=0;browse.setAttribute('aria-label','查看 '+(row[labelKey]||row[idKey]));
          browse.onkeydown=event=>{if(event.target===browse&&['Enter',' '].includes(event.key)){event.preventDefault();browse.click();}};
        }
        if(!hierarchy)return;
        let down=node.querySelector('[data-child-list]');
        if(parents.has(row[idKey])){
          if(!down){down=document.createElement('button');down.type='button';down.dataset.childList='';down.textContent='下钻';node.append(down);}
          down.setAttribute('aria-label','下钻 '+(row[labelKey]||row[idKey]));down.onclick=()=>{current.selected=row[idKey];changeLevel(row[idKey]);};
        }else down?.remove();
      },
      open(action,id,url){
        if(!adaptive){current.selected=id;save();return false;}
        guard(()=>{
          const update=Boolean(current.pane);current.selected=id;save();current={...current,pane:url};
          if(update)replace();else history.pushState({mobileList:current},'',location.href);
          showPane();refresh();
        });
        return true;
      },
      back(){if(current.pane){history.back();return true;}if(current.category){const r=records().get(current.category);changeLevel(r?.[hierarchy]||'');return true;}return false;}
    };
  };
})(window.MobileUI);
