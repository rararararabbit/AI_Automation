(function(){
  'use strict';
  const root=document.querySelector('[data-ui="dashboard"]');
  if(!root)return;
  const D=globalThis.DashboardData,C=globalThis.DashboardContent,UI=window.DeliveryUI;
  const boot=JSON.parse(document.getElementById('delivery-data').textContent),config=boot.model.dashboard,datasets=boot.mock.datasets;
  UI.model=boot.model;UI.namespace=boot.namespace;UI.bundle=boot.mock;UI.data=boot.mock.datasets[boot.model.dataset];
  if(new URLSearchParams(location.search).get('embedded')==='1')document.body.dataset.embedded='true';
  UI.model.datePresets=config.filters.find(f=>f.presets)?.presets.map((p,i)=>({key:'range'+i,label:p.label,range:p.value}))||[];
  const defaults=Object.fromEntries(config.filters.map(f=>[f.key,structuredClone(f.default)]));
  const state={filters:structuredClone(defaults),view:config.initialView||config.views[0].key,blocks:{},scroll:{},history:[],processed:new Set(),charts:new Map(),comparison:config.comparison?.default||'period'};
  const limits=Object.fromEntries(config.thresholds.map(t=>[t.key,t.default]));
  const storageKey=boot.namespace+':'+boot.model.key+':thresholds';
  const status=root.querySelector('[data-db-status]');
  let scroll=null,dialog=null,tabsController=null;
  const show=message=>{status.textContent=message;};
  try{const saved=JSON.parse(localStorage.getItem(storageKey)||'{}');for(const t of config.thresholds)if(Object.hasOwn(saved,t.key)&&D.thresholdValueAccepted(t,saved[t.key]))limits[t.key]=saved[t.key];}catch{show('本地配置不可用，当前会话仍可操作');}
  let results={},queryController=null;
  const viewPanel=key=>root.querySelector('[data-db-view="'+key+'"]')?.closest('[role="tabpanel"]');
  function dispose(key){const item=state.charts.get(key);if(item){item.observer.disconnect();if(item.resizeFrame)cancelAnimationFrame(item.resizeFrame);item.chart.dispose();state.charts.delete(key);}}
  const blockState=b=>state.blocks[b.key]||(state.blocks[b.key]={variant:b.variants?.[0]?.key,page:1});
  function selected(b){return b.variants?.find(v=>v.key===blockState(b).variant)||b;}
  const getBlock=key=>config.views.flatMap(v=>v.blocks).find(b=>b.key===key);
  function renderBlock(b){
    const card=root.querySelector('[data-db-block="'+b.key+'"]'),content=card.querySelector('[data-db-content]');
    const variant=selected(b),q=config.queries.find(q=>q.key===variant.query),rows=D.blockRows(b,results,variant);
    const note=card.querySelector('[data-db-query-note]');note.textContent=q?.note||'';note.hidden=!D.queryNoteVisible(q,b.notePlacement,b.type);
    const previous=b.comparison&&state.comparison!=='off'?D.execute(q,datasets,state.filters,config.filters,config.comparison?state.comparison:b.comparison,limits):null;
    dispose(b.key);
    content.innerHTML=C.content({...b,comparison:state.comparison==='off'?undefined:(b.comparison?(config.comparison?state.comparison:b.comparison):undefined)},rows,previous,limits,{...blockState(b),results,processed:state.processed});
    const health=card.querySelector('[data-db-health]');
    if(health){const indicator=D.thresholdIndicator(rows[0]?.[b.field],limits[b.threshold.key],b.threshold.direction);health.classList.toggle('is-warning',indicator.warning);health.classList.toggle('is-empty',indicator.neutral);health.dataset.dbThresholdState=indicator.state;health.lastChild.textContent=indicator.label;}
    if(b.type==='chart'&&rows.length){
      if(!globalThis.echarts){content.innerHTML='<div class="db-empty" role="alert">图表资源不可用</div>';return;}
      const canvas=document.createElement('div');canvas.className='db-chart';canvas.setAttribute('role','img');canvas.setAttribute('aria-label',b.title+'，'+rows.length+'项数据');content.replaceChildren(canvas);
      try{
        const chart=echarts.init(canvas,null,{renderer:'canvas'});
        const chartRect=canvas.getBoundingClientRect();
        chart.setOption(globalThis.DashboardCharts.option(variant.chart,rows,limits,{width:chartRect.width,height:chartRect.height}));
        if(b.action&&b.action.type!=='view')chart.on('click',event=>{const index=event.data?.rowIndex;if(Number.isInteger(index)&&rows[index])perform(b.action,rows[index],b);});
        const item={chart,observer:null,resizeFrame:0};
        item.observer=new ResizeObserver(()=>{
          const rect=canvas.getBoundingClientRect();
          if(!rect.width||!rect.height||item.resizeFrame)return;
          item.resizeFrame=requestAnimationFrame(()=>{
            item.resizeFrame=0;
            const current=canvas.getBoundingClientRect();
            if(!chart.isDisposed()&&current.width&&current.height)chart.resize();
          });
        });
        item.observer.observe(canvas);
        state.charts.set(b.key,item);
      }catch(error){content.innerHTML='<div class="db-empty" role="alert">图表无法显示</div>';show('图表加载失败：'+error.message);}
    }
  }
  function render(){
    results=D.evaluate(config,datasets,state.filters,false,limits);
    const view=config.views.find(v=>v.key===state.view);
    view.blocks.forEach(renderBlock);
    root.querySelector('[data-db-back]')?.toggleAttribute('hidden',!state.history.length);
  }
  function switchView(key){
    if(!config.views.some(v=>v.key===key))return;
    if(state.view!==key){if(scroll)state.scroll[state.view]=scroll.scrollTop;for(const id of [...state.charts.keys()])dispose(id);}
    state.view=key;
    if(tabsController&&tabsController.getActiveKey()!==key)tabsController.setActiveKey(key);
    scroll=viewPanel(key);
    if(!scroll)return;
    render();scroll.scrollTop=state.scroll[key]||0;
  }
  function syncFilters(){queryController?.setValues(state.filters,state.comparison);}
  function readFilters(values=queryController?.getValues()){
    const next=structuredClone(values?.filters||state.filters);
    for(const f of config.filters.filter(f=>f.type==='dateRange')){
      const v=next[f.key];if(!v.every(D.day)||v[0]>v[1]){show('请选择有效且开始不晚于结束的日期范围');return;}
    }
    state.filters=next;state.comparison=values?.comparison||state.comparison;state.history=[];Object.values(state.blocks).forEach(b=>{b.page=1;});show('筛选已应用');syncFilters();render();
  }
  function resetFilters(){
    state.filters=structuredClone(defaults);state.comparison=config.comparison?.default||'period';state.history=[];
    Object.values(state.blocks).forEach(b=>{b.page=1;});syncFilters();render();
  }
  function close(){dialog?.close();}
  function modal(title,body,footer){
    const node=document.createElement('div');node.className='db-dialog-body';node.innerHTML=body;
    dialog=UI.dialog({title,content:node,confirm:'关闭',center:true});
    const actions=dialog.querySelector('footer');actions.innerHTML=footer||'<button class="yd-button" type="button" data-db-close>关闭</button>';
    actions.querySelectorAll('button').forEach(button=>{button.classList.add('yd-button');if(button.hasAttribute('data-db-save')||button.hasAttribute('data-db-confirm-local'))button.classList.add('yd-primary');});
    dialog.addEventListener('click',handleClick);
    return dialog;
  }
  function definitions(id){
    const defs=id?config.definitions.filter(d=>d.key===id):config.definitions;
    modal('指标口径',defs.map(d=>'<section class="db-definition"><h3>'+C.esc(d.title)+'</h3><p>'+C.esc(d.text)+'</p></section>').join(''));
  }
  function settings(){
    const fields=config.thresholds.map(t=>{
      const required=t.nullable===true?' placeholder="未配置"':' required';
      const minimum=Number.isFinite(t.min)?' min="'+t.min+'"':'';
      const maximum=Number.isFinite(t.max)?' max="'+t.max+'"':'';
      return '<label class="db-setting"><span>'+C.esc(t.label)+'</span><input class="yd-input" type="number"'+required+minimum+maximum+' step="any" data-db-threshold="'+t.key+'" value="'+C.esc(limits[t.key]??'')+'"><span>'+C.esc(t.unit||'')+'</span></label>';
    }).join('');
    modal('目标与阈值配置',fields,'<button type="button" data-db-close>取消</button><button type="button" data-db-defaults>恢复默认</button><button type="button" class="db-primary" data-db-save>保存并应用</button>');
  }
  function perform(action,row,block){
    if(action.type==='view'){switchView(action.target);return;}
    if(action.type==='filter'){
      const filter=config.filters.find(f=>f.key===action.filter),value=row[action.field];
      if(!filter.options.some(o=>o.value===value)){show('当前对象没有可用的下钻目标');return;}
      state.history.push({filters:structuredClone(state.filters),view:state.view,scroll:scroll.scrollTop});
      state.filters[action.filter]=value;syncFilters();Object.values(state.blocks).forEach(b=>{b.page=1;});render();show('已下钻至 '+filter.options.find(o=>o.value===value).label);return;
    }
    const body=C.detailContent(config,block,row,selected(block));
    if(action.type==='detail')modal(block.title+' · 明细',body);
    if(action.type==='local'){
      const id=block.key+':'+JSON.stringify(row);
      modal(action.label,body+'<p>操作仅保留在当前会话。</p>','<button type="button" data-db-close>取消</button><button type="button" class="db-primary" data-db-confirm-local>'+C.esc(state.processed.has(id)?'已处理':action.label)+'</button>');
      const confirm=dialog.querySelector('[data-db-confirm-local]');confirm.disabled=state.processed.has(id);confirm.onclick=()=>{state.processed.add(id);close();renderBlock(block);show(action.label+'已在当前会话记录');};
    }
  }
  root.addEventListener('change',event=>{
    const select=event.target.closest('[data-db-variant]');if(!select)return;
    const block=getBlock(select.closest('[data-db-block]').dataset.dbBlock);blockState(block).variant=select.value;blockState(block).page=1;renderBlock(block);
  });
  async function handleClick(event){
    const button=event.target.closest('button');if(!button||button.disabled)return;
    try{
      if(button.hasAttribute('data-db-close')){close();return;}
      if(button.dataset.dbJump){switchView(button.dataset.dbJump);return;}
      if(button.hasAttribute('data-db-definitions')){definitions();return;}
      if(button.dataset.dbDefinition){definitions(button.dataset.dbDefinition);return;}
      if(button.hasAttribute('data-db-settings')){settings();return;}
      if(button.hasAttribute('data-db-defaults')){config.thresholds.forEach(t=>{dialog.querySelector('[data-db-threshold="'+t.key+'"]').value=t.default??'';});return;}
      if(button.hasAttribute('data-db-save')){
        const next={};for(const t of config.thresholds){const input=dialog.querySelector('[data-db-threshold="'+t.key+'"]');if(!input.reportValidity())return;const value=input.value.trim()===''?null:Number(input.value);if(!D.thresholdValueAccepted(t,value)){show('请输入有效的阈值并遵守已声明的范围');return;}next[t.key]=value;}
        try{localStorage.setItem(storageKey,JSON.stringify(next));}catch{show('配置保存失败，输入已保留；可取消后继续使用');return;}
        Object.assign(limits,next);close();render();show('配置已保存并应用');return;
      }
      if(button.hasAttribute('data-db-back')){const last=state.history.pop();if(last){state.filters=last.filters;syncFilters();if(last.view!==state.view)switchView(last.view);else render();scroll.scrollTop=last.scroll;}return;}
      if(button.hasAttribute('data-db-refresh')){render();show('已按当前筛选刷新');return;}
      if(button.hasAttribute('data-db-fullscreen')){if(document.fullscreenElement===root)await document.exitFullscreen();else await root.requestFullscreen();return;}
      if(button.hasAttribute('data-db-export')){exportDashboard();return;}
      const card=button.closest('[data-db-block]');if(!card)return;
      const block=getBlock(card.dataset.dbBlock),ui=blockState(block);
      if(button.dataset.dbSort){ui.sort={field:button.dataset.dbSort,direction:ui.sort?.field===button.dataset.dbSort&&ui.sort.direction==='asc'?'desc':'asc'};ui.page=1;renderBlock(block);return;}
      if(button.dataset.dbPage){ui.page=Math.max(1,Number(button.dataset.dbPage));renderBlock(block);return;}
      if(button.hasAttribute('data-db-row')&&block.action){const row=results[selected(block).query]?.[Number(button.dataset.dbRow)];if(row)perform(block.action,row,block);}
    }catch(error){show('操作未完成：'+error.message);}
  }
  function exportDashboard(){
    const rows=[['看板','模块','字段','值']];
    for(const view of config.views)for(const block of view.blocks){
      const variant=selected(block),data=D.blockRows(block,results,variant);
      if(!data.length)continue;
      const columns=block.columns||Object.keys(data[0]).filter(key=>!key.startsWith('__')).map(key=>({key,label:key}));
      for(const row of data)for(const column of columns){
        const value=D.format(row[column.key],column),suffix=column.unit||'';
        rows.push([view.title,block.title,column.label||column.key,value==='—'?value:value+suffix]);
      }
    }
    const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
    const csv='\ufeff'+rows.map(row=>row.map(quote).join(',')).join('\r\n');
    const date=config.filters.find(filter=>filter.type==='dateRange')?.default||[];
    const from=state.filters[config.filters.find(filter=>filter.type==='dateRange')?.key]||date;
    const title = String(boot.model.title || '看板').replace(/[\\/:*?"<>|]/g, '-');
    const filename=title+(from.length===2&&from.every(Boolean)?'-'+from[0]+'至'+from[1]:'')+'.csv';
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');
    link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),0);
    show('已导出当前筛选范围的指标与明细');
  }
  root.addEventListener('click',handleClick);
  document.addEventListener('fullscreenchange',()=>{const button=root.querySelector('[data-db-fullscreen]');if(button){const active=document.fullscreenElement===root;button.setAttribute('aria-pressed',String(active));button.setAttribute('aria-label',active?'退出全屏':'全屏');}});
  window.addEventListener('pagehide',()=>{for(const id of [...state.charts.keys()])dispose(id);});
  const finishBoot=()=>{scroll=viewPanel(state.view);if(!scroll)throw new Error('Tinper dashboard tabs did not render the active panel');syncFilters();render();document.querySelector('[data-startup]')?.remove();document.body.dataset.ready='true';};
  try{
    const tabsNode=root.querySelector('[data-dashboard-tabs-mount]');
    if(!window.DashboardTabs)throw new Error('Tinper dashboard tabs runtime is unavailable');
    tabsController=window.DashboardTabs.mount({mountNode:tabsNode,initialView:state.view,hideNavigation:config.views.length<2,onChange:switchView});
    const formNode=root.querySelector('[data-dashboard-query-mount]');
    if(formNode)queryController=window.DashboardQuery.mount({
      formNode,presetNode:root.querySelector('[data-dashboard-preset-mount]'),
      config,initialFilters:state.filters,initialComparison:state.comparison,
      onValuesChange:values=>{if(values.comparison&&values.comparison!==state.comparison){state.comparison=values.comparison;render();}},
      onSearch:readFilters,onReset:resetFilters
    });
    UI.mount();
    Promise.all([queryController?.ready||Promise.resolve(),tabsController.ready]).then(finishBoot).catch(error=>{show('看板初始化失败：'+error.message);document.querySelector('[data-startup]').textContent='看板无法加载';});
  }catch(error){show('看板初始化失败：'+error.message);document.querySelector('[data-startup]').textContent='看板无法加载';}
  // Read-only state snapshots support reproducible acceptance without exposing mutation hooks.
  root.dashboardSnapshot=()=>({view:state.view,filters:structuredClone(state.filters),results:structuredClone(results),thresholds:{...limits},charts:state.charts.size,processed:state.processed.size});
})();
