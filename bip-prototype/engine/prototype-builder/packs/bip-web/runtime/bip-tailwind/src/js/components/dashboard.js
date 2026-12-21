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
  let results={},queryController=null,zoom=null,drillSelection=null;
  const linked=new Map(),displayed=new Map();
  const viewPanel=key=>root.querySelector('[data-db-view="'+key+'"]')?.closest('[role="tabpanel"]');
  function dispose(key){const item=state.charts.get(key);if(item){item.observer.disconnect();if(item.resizeFrame)cancelAnimationFrame(item.resizeFrame);item.chart.dispose();state.charts.delete(key);}}
  const blockState=b=>state.blocks[b.key]||(state.blocks[b.key]={variant:b.variants?.[0]?.key,page:1});
  function selected(b){return b.variants?.find(v=>v.key===blockState(b).variant)||b;}
  const getBlock=key=>config.views.flatMap(v=>v.blocks).find(b=>b.key===key);
  function dataFor(b,variant,comparison=false){
    const definitions=D.filtersFor(config,b.key),local=definitions.some(f=>f.scope);
    const predicates=[];
    for(const [source,value] of linked){
      const target=getBlock(source).linkage.targets.find(t=>t.block===b.key);
      if(target)predicates.push({field:target.field,op:'eq',value});
    }
    const path=blockState(b).path||[],level=path.at(-1)?.target;
    if(!local&&!predicates.length&&!path.length&&!comparison)return results;
    const data={...results};
    const needed=new Set([variant.query,b.sparkline?.query,b.support?.query,...(b.steps||[]).map(step=>step.query),...Object.values(b.bindings||{}).map(bind=>bind.query)].filter(Boolean));
    for(const query of config.queries.filter(q=>needed.has(q.key))){
      const scoped=predicates.filter(p=>Object.hasOwn(config.sources[query.dataset],p.field));
      const q=D.blockQuery(query,query.key===variant.query?path:[],query.key===variant.query?level:null,scoped);
      data[q.key]=D.execute(q,datasets,state.filters,definitions,comparison,limits);
    }
    return data;
  }
  function currentChart(b,variant){
    const level=blockState(b).path?.at(-1)?.target;
    return level?{...variant.chart,x:level}:variant.chart;
  }
  function legendTargets(chart,rows){
    if(chart.legendAction){
      const names=new Map();
      for(const row of rows){const name=String(row[chart.x]);names.set(name,names.has(name)?null:{name,action:chart.legendAction,row});}
      return [...names.values()].filter(Boolean);
    }
    return chart.series.filter(series=>series.legendAction).map(series=>({name:series.label,action:series.legendAction,row:{}}));
  }
  function chartNavigation(card,b,chart,rows){
    let bar=card.querySelector('[data-db-chart-tools]');
    if(!bar){bar=document.createElement('div');bar.dataset.dbChartTools='';card.querySelector('[data-db-content]').before(bar);}
    const ui=blockState(b),path=ui.path||[];
    const crumbs=b.drill&&path.length?`<nav aria-label="钻取路径"><button type="button" data-db-level="0">${C.esc(b.drill.levels[0].label)}</button>${path.map((item,i)=>` / <button type="button" data-db-level="${i+1}" ${i+1===path.length?'aria-current="step"':''}>${C.esc(item.value)} · ${C.esc(b.drill.levels.find(l=>l.key===item.target).label)}</button>`).join('')}</nav>`:'';
    const hasAction=b.drill||b.linkage||b.pointAction||b.action&&b.action.type!=='view'||legendTargets(chart,rows).length;
    bar.innerHTML=crumbs+(hasAction&&rows.length?'<button type="button" class="db-link" data-db-chart-data aria-label="'+C.esc(b.title)+'数据与操作">数据与操作</button>':'')+(linked.has(b.key)?'<button type="button" class="db-link" data-db-unlink>清除联动：'+C.esc(linked.get(b.key))+'</button>':'');
    bar.hidden=!bar.childNodes.length;
  }
  function point(b,row){
    const chart=currentChart(b,selected(b));
    if(b.drill){
      const at=b.drill.levels.findIndex(level=>level.key===chart.x);
      const remaining=b.drill.levels.slice(at+1);
      if(!remaining.length||row[chart.x]==null){show('已到最后一级');return;}
      drillSelection={block:b.key,field:chart.x,value:row[chart.x]};
      modal('选择钻取层级',remaining.map(level=>`<button class="yd-button" type="button" data-db-drill-to="${C.esc(level.key)}">${C.esc(level.label)}</button>`).join(' '));return;
    }
    if(b.linkage){
      const value=row[b.linkage.field];
      if(value==null)return;
      if(linked.has(b.key)&&Object.is(linked.get(b.key),value))linked.delete(b.key);else linked.set(b.key,value);
      for(const target of b.linkage.targets)blockState(getBlock(target.block)).page=1;
      render();return;
    }
    const action=b.pointAction||b.action;if(action)perform(action,row,b);
  }
  function chartData(b){
    const {rows,variant}=displayed.get(b.key),chart=currentChart(b,variant);
    const cols=[...new Map([{field:chart.x,label:chart.xLabel||b.drill?.levels.find(l=>l.key===chart.x)?.label||chart.x},...chart.series,...(chart.size?[{field:chart.size,label:chart.size}]:[])].map(col=>[col.field,col])).values()];
    const canAct=(b.pointAction||b.linkage||b.action&&b.action.type!=='view'||b.drill&&chart.x!==b.drill.levels.at(-1).key);
    const legends=legendTargets(chart,rows);
    const head=cols.map(c=>'<th scope="col">'+C.esc(c.label)+'</th>').join('');
    const body=rows.map((row,i)=>'<tr>'+cols.map(c=>'<td>'+C.esc(typeof row[c.field]==='number'?D.format(row[c.field],c)+(c.unit||''):row[c.field]??'—')+'</td>').join('')+(canAct?'<td><button type="button" class="db-link" data-db-point="'+i+'" aria-label="'+C.esc(row[chart.x])+'操作">'+C.esc(b.drill?'选择层级':b.linkage?'联动':(b.pointAction||b.action).label||'查看')+'</button></td>':'')+'</tr>').join('');
    const links=legends.map((item,i)=>'<button type="button" class="db-link" data-db-legend="'+i+'">'+C.esc(item.name)+'图例跳转</button>').join(' ');
    const el=modal(b.title+' · 数据与操作',links+'<table class="yd-table"><thead><tr>'+head+(canAct?'<th>操作</th>':'')+'</tr></thead><tbody>'+body+'</tbody></table>');
    el.dataset.chartSource=b.key;
  }
  function toggleZoom(b,button){
    if(zoom){zoom.close();return;}
    const card=button.closest('[data-db-block]'),home=document.createComment('dashboard card position');
    const overlay=document.createElement('dialog');overlay.className='db-card-zoom';overlay.setAttribute('aria-label',b.title);
    card.before(home);root.append(overlay);overlay.append(card);zoom=overlay;
    button.setAttribute('aria-expanded','true');button.setAttribute('aria-label','还原'+b.title);button.title='还原'+b.title;
    overlay.addEventListener('close',()=>{home.replaceWith(card);overlay.remove();zoom=null;button.setAttribute('aria-expanded','false');button.setAttribute('aria-label',b.title+'最大化');button.title=b.title+'最大化';button.focus();},{once:true});
    overlay.showModal();button.focus();
  }
  function renderBlock(b){
    const card=root.querySelector('[data-db-block="'+b.key+'"]'),content=card.querySelector('[data-db-content]');
    const variant=selected(b),q=config.queries.find(q=>q.key===variant.query),data=dataFor(b,variant),rows=D.blockRows(b,data,variant);
    displayed.set(b.key,{rows,variant});
    const note=card.querySelector('[data-db-query-note]');note.textContent=q?.note||'';note.hidden=!D.queryNoteVisible(q,b.notePlacement,b.type);
    const previous=b.comparison&&state.comparison!=='off'?dataFor(b,variant,config.comparison?state.comparison:b.comparison)[q.key]:null;
    dispose(b.key);
    content.innerHTML=C.content({...b,comparison:state.comparison==='off'?undefined:(b.comparison?(config.comparison?state.comparison:b.comparison):undefined)},rows,previous,limits,{...blockState(b),results:data,processed:state.processed});
    const health=card.querySelector('[data-db-health]');
    if(health){const indicator=D.thresholdIndicator(rows[0]?.[b.field],limits[b.threshold.key],b.threshold.direction);health.classList.toggle('is-warning',indicator.warning);health.classList.toggle('is-empty',indicator.neutral);health.dataset.dbThresholdState=indicator.state;health.lastChild.textContent=indicator.label;}
    if(b.type==='chart'&&(b.drill||b.linkage||b.pointAction||b.action?.type&&b.action.type!=='view'||variant.chart?.legendAction||variant.chart?.series?.some(s=>s.legendAction)))chartNavigation(card,b,currentChart(b,variant),rows);
    if(b.type==='chart'&&rows.length){
      if(!globalThis.echarts){content.innerHTML='<div class="db-empty" role="alert">图表资源不可用</div>';return;}
      const canvas=document.createElement('div');canvas.className='db-chart';canvas.setAttribute('role','img');canvas.setAttribute('aria-label',b.title+'，'+rows.length+'项数据');content.replaceChildren(canvas);
      let preparedChart;
      try{
        const chart=preparedChart=echarts.init(canvas,null,{renderer:'canvas'});
        const chartRect=canvas.getBoundingClientRect();
        const shape=currentChart(b,variant),option=globalThis.DashboardCharts.option(shape,rows,limits,{width:chartRect.width,height:chartRect.height});
        if(linked.has(b.key))for(const series of option.series||[])for(const item of series.data||[]){
          if(Number.isInteger(item?.rowIndex)&&rows[item.rowIndex]?.[b.linkage.field]!==linked.get(b.key))item.itemStyle={...item.itemStyle,opacity:.26};
        }
        chart.setOption(option);
        if(b.drill||b.linkage||b.pointAction||b.action&&b.action.type!=='view')chart.on('click',event=>{const index=event.data?.rowIndex;if(Number.isInteger(index)&&rows[index])point(b,rows[index]);});
        const legends=legendTargets(shape,rows);
        if(legends.length)chart.on('legendselectchanged',event=>{const item=legends.find(l=>l.name===event.name);if(item){if(!event.selected[event.name])chart.dispatchAction({type:'legendSelect',name:event.name});perform(item.action,item.row,b);}});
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
      }catch(error){if(preparedChart&&!preparedChart.isDisposed())preparedChart.dispose();content.innerHTML='<div class="db-empty" role="alert">图表无法显示</div>';show('图表加载失败：'+error.message);}
    }
  }
  function render(){
    results=D.evaluate(config,datasets,state.filters,false,limits);
    const view=config.views.find(v=>v.key===state.view);
    view.blocks.forEach(renderBlock);
    root.querySelector('[data-db-back]')?.toggleAttribute('hidden',!state.history.length);
  }
  function focusChart(b){root.querySelector('[data-db-block="'+b.key+'"] [data-db-chart-data]')?.focus();}
  function switchView(key){
    if(!config.views.some(v=>v.key===key))return;
    if(state.view!==key){if(scroll)state.scroll[state.view]=scroll.scrollTop;for(const id of [...state.charts.keys()])dispose(id);}
    state.view=key;
    if(tabsController&&tabsController.getActiveKey()!==key)tabsController.setActiveKey(key);
    scroll=viewPanel(key);
    if(!scroll)return;
    render();scroll.scrollTop=state.scroll[key]||0;
  }
  function syncFilters(){
    queryController?.setValues(state.filters,state.comparison);
    for(const input of root.querySelectorAll('[data-db-local-filter]')){
      const value=state.filters[input.dataset.dbLocalFilter];
      input.value=Array.isArray(value)?value[Number(input.dataset.bound)]:value;
    }
  }
  function readFilters(values=queryController?.getValues()){
    const next={...state.filters,...structuredClone(values?.filters||{})};
    for(const f of config.filters.filter(f=>f.type==='dateRange')){
      const v=next[f.key];if(!Array.isArray(v)||!v.every(D.day)||v[0]>v[1]){show('请选择有效且开始不晚于结束的日期范围');return;}
    }
    state.filters=next;state.comparison=values?.comparison||state.comparison;state.history=[];linked.clear();Object.values(state.blocks).forEach(b=>{b.page=1;b.path=[];});show('筛选已应用');syncFilters();render();
  }
  function resetFilters(){
    state.filters={...state.filters,...Object.fromEntries(config.filters.filter(f=>!f.scope).map(f=>[f.key,structuredClone(f.default)]))};linked.clear();Object.values(state.blocks).forEach(b=>{b.path=[];});state.comparison=config.comparison?.default||'period';state.history=[];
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
    if(action.type==='view'||action.type==='filter'){
      const prior={filters:structuredClone(state.filters),view:state.view,scroll:scroll.scrollTop,block:block.key};
      if(action.filter){
      const filter=config.filters.find(f=>f.key===action.filter),value=action.value??row[action.field];
      if(!filter.options.some(o=>o.value===value)){show('当前对象没有可用的下钻目标');return;}
      state.filters[action.filter]=value;syncFilters();
      }
      if(zoom)zoom.close();
      state.history.push(prior);Object.values(state.blocks).forEach(b=>{b.page=1;});
      if(action.type==='view')switchView(action.target);else render();
      show(action.type==='view'?'已打开'+config.views.find(v=>v.key===action.target).title:'已应用下钻筛选');return;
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
    const local=event.target.closest('[data-db-local-filter]');
    if(local){
      const key=local.dataset.dbLocalFilter,def=config.filters.find(f=>f.key===key&&f.scope);
      if(!def)return;
      const value=def.type==='dateRange'?Array.from(local.parentElement.querySelectorAll('[data-bound]'),input=>input.value):local.value;
      if(def.type==='dateRange'&&(!value.every(D.day)||value[0]>value[1])){syncFilters();show('请选择有效日期范围');return;}
      state.filters[key]=value;for(const id of def.scope.blocks){const ui=blockState(getBlock(id));ui.page=1;ui.path=[];}
      syncFilters();render();show(def.label+'已应用');return;
    }
    const select=event.target.closest('[data-db-variant]');if(!select)return;
    const block=getBlock(select.closest('[data-db-block]').dataset.dbBlock);blockState(block).variant=select.value;blockState(block).page=1;renderBlock(block);
  });
  async function handleClick(event){
    const button=event.target.closest('button');if(!button||button.disabled)return;
    try{
      if(button.hasAttribute('data-db-close')){close();return;}
      if(button.dataset.dbJump){const card=button.closest('[data-db-block]'),b=card&&getBlock(card.dataset.dbBlock);if(b)perform(b.link||b.action,{},b);else switchView(button.dataset.dbJump);return;}
      if(button.dataset.dbResetLocal){const key=button.dataset.dbResetLocal,def=config.filters.find(f=>f.key===key&&f.scope);state.filters[key]=structuredClone(def.default);for(const id of def.scope.blocks){const ui=blockState(getBlock(id));ui.page=1;ui.path=[];}syncFilters();render();return;}
      if(button.dataset.dbDrillTo&&drillSelection){
        const {block,field,value}=drillSelection,b=getBlock(block),ui=blockState(b);drillSelection=null;close();
        (ui.path||=[]).push({field,value,target:button.dataset.dbDrillTo});renderBlock(b);focusChart(b);return;
      }
      if(button.hasAttribute('data-db-point')||button.hasAttribute('data-db-legend')){
        const b=getBlock(button.closest('[data-chart-source]').dataset.chartSource),{rows,variant}=displayed.get(b.key);
        close();focusChart(b);
        if(button.hasAttribute('data-db-point'))point(b,rows[Number(button.dataset.dbPoint)]);
        else {const l=legendTargets(currentChart(b,variant),rows)[Number(button.dataset.dbLegend)];if(l)perform(l.action,l.row,b);}return;
      }
      if(button.hasAttribute('data-db-definitions')){definitions();return;}
      if(button.dataset.dbDefinition){definitions(button.dataset.dbDefinition);return;}
      if(button.hasAttribute('data-db-settings')){settings();return;}
      if(button.hasAttribute('data-db-defaults')){config.thresholds.forEach(t=>{dialog.querySelector('[data-db-threshold="'+t.key+'"]').value=t.default??'';});return;}
      if(button.hasAttribute('data-db-save')){
        const next={};for(const t of config.thresholds){const input=dialog.querySelector('[data-db-threshold="'+t.key+'"]');if(!input.reportValidity())return;const value=input.value.trim()===''?null:Number(input.value);if(!D.thresholdValueAccepted(t,value)){show('请输入有效的阈值并遵守已声明的范围');return;}next[t.key]=value;}
        try{localStorage.setItem(storageKey,JSON.stringify(next));}catch{show('配置保存失败，输入已保留；可取消后继续使用');return;}
        Object.assign(limits,next);close();render();show('配置已保存并应用');return;
      }
      if(button.hasAttribute('data-db-back')){const last=state.history.pop();if(last){state.filters=last.filters;syncFilters();if(last.view!==state.view)switchView(last.view);else render();scroll.scrollTop=last.scroll;const origin=root.querySelector('[data-db-block="'+last.block+'"]');(origin?.querySelector('[data-db-chart-data],[data-db-jump],[data-db-column]'))?.focus();}return;}
      if(button.hasAttribute('data-db-refresh')){render();show('已按当前筛选刷新');return;}
      if(button.hasAttribute('data-db-fullscreen')){if(document.fullscreenElement===root)await document.exitFullscreen();else await root.requestFullscreen();return;}
      if(button.hasAttribute('data-db-export')){exportDashboard();return;}
      const card=button.closest('[data-db-block]');if(!card)return;
      const block=getBlock(card.dataset.dbBlock),ui=blockState(block);
      if(button.hasAttribute('data-db-chart-data')){chartData(block);return;}
      if(button.hasAttribute('data-db-maximize')){toggleZoom(block,button);return;}
      if(button.hasAttribute('data-db-level')){ui.path=ui.path.slice(0,Number(button.dataset.dbLevel));renderBlock(block);focusChart(block);return;}
      if(button.hasAttribute('data-db-unlink')){linked.delete(block.key);render();focusChart(block);return;}
      if(button.dataset.dbSort){ui.sort={field:button.dataset.dbSort,direction:ui.sort?.field===button.dataset.dbSort&&ui.sort.direction==='asc'?'desc':'asc'};ui.page=1;renderBlock(block);return;}
      if(button.dataset.dbPage){ui.page=Math.max(1,Number(button.dataset.dbPage));renderBlock(block);return;}
      if(button.hasAttribute('data-db-row')){const action=button.dataset.dbColumn?block.columns.find(c=>c.key===button.dataset.dbColumn)?.action:block.action;const row=displayed.get(block.key)?.rows[Number(button.dataset.dbRow)];if(row&&action)perform(action,row,block);}
    }catch(error){show('操作未完成：'+error.message);}
  }
  function exportDashboard(){
    const rows=[['看板','模块','字段','值']];
    for(const view of config.views)for(const block of view.blocks){
      const variant=selected(block),data=D.blockRows(block,dataFor(block,variant),variant);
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
      config:{...config,filters:config.filters.filter(f=>!f.scope)},initialFilters:state.filters,initialComparison:state.comparison,
      onValuesChange:values=>{if(values.comparison&&values.comparison!==state.comparison){state.comparison=values.comparison;render();}},
      onSearch:readFilters,onReset:resetFilters
    });
    UI.mount();
    Promise.all([queryController?.ready||Promise.resolve(),tabsController.ready]).then(finishBoot).catch(error=>{show('看板初始化失败：'+error.message);document.querySelector('[data-startup]').textContent='看板无法加载';});
  }catch(error){show('看板初始化失败：'+error.message);document.querySelector('[data-startup]').textContent='看板无法加载';}
  // Read-only state snapshots support reproducible acceptance without exposing mutation hooks.
  root.dashboardSnapshot=()=>({view:state.view,...(config.filters.some(f=>f.scope)||linked.size||config.views.some(v=>v.blocks.some(b=>b.drill))?{blockResults:Object.fromEntries([...displayed].map(([key,data])=>[key,structuredClone(data.rows)]))}:{}),filters:structuredClone(state.filters),results:structuredClone(results),thresholds:{...limits},charts:state.charts.size,processed:state.processed.size});
})();
