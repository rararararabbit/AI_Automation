(function(root){
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const format=(v,s)=>root.DashboardData.format(v,s);
  // Detail dialogs reuse declared presentation only when the source computation agrees.
  // Grouping, ordering and limits change the displayed population, not a field's format.
  const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  function detailContent(config,block,row,variant=block) {
    const render=(columns,preserveUnspecified)=>'<dl class="db-object">'+columns.map(column=>{
      const value=row[column.key];
      const text=preserveUnspecified&&!Object.hasOwn(column,'precision')&&typeof value==='number'&&Number.isFinite(value)?String(value/(column.scale||1)):format(value,column);
      return '<div><dt>'+esc(column.label||column.key)+'</dt><dd>'+esc(text)+esc(column.unit||'')+'</dd></div>';
    }).join('')+'</dl>';
    // Explicit table/detail columns remain authoritative.
    if(block.columns)return render(block.columns,false);
    const queryByKey=new Map((config.queries||[]).map(query=>[query.key,query]));
    const signature=query=>{
      if(!query)return null;
      const {key,groupBy,orderBy,limit,note,...computation}=query;
      return canonical(computation);
    };
    const selectedSignature=signature(queryByKey.get(variant.query));
    const direct=new Map(),shared=new Map();
    const declare=(target,key,spec)=>{
      if(typeof key!=='string')return;
      const column={key,label:spec.label||spec.title||key};
      for(const name of ['unit','scale','precision'])if(Object.hasOwn(spec,name))column[name]=spec[name];
      if(!target.has(key))target.set(key,[]);
      target.get(key).push(column);
    };
    for(const spec of variant.chart?.series||[])declare(direct,spec.field,spec);
    for(const view of config.views||[])for(const candidate of view.blocks||[]){
      for(const presentation of candidate.variants||[candidate]){
        if(selectedSignature===null||signature(queryByKey.get(presentation.query))!==selectedSignature)continue;
        if(candidate.type==='metric')declare(shared,candidate.field,candidate);
        for(const column of presentation.columns||[])declare(shared,column.key,column);
        for(const series of presentation.chart?.series||[])declare(shared,series.field,series);
      }
    }
    const columns=Object.keys(row).filter(key=>!key.startsWith('__')).map(key=>{
      const candidates=direct.get(key)||shared.get(key)||[];
      // Conflicting labels, units or precision are not a license to guess semantics.
      return candidates.length&&candidates.every(spec=>canonical(spec)===canonical(candidates[0]))?candidates[0]:{key,label:key};
    });
    return render(columns,true);
  }
  function content(block,rows,previous,thresholds,ui={}) {
    const empty='<div class="db-empty" role="status">暂无数据</div>';
    if(block.type==='summary'){
      const text=block.text.replace(/\{([A-Za-z][A-Za-z0-9_-]*)\}/g,(_,key)=>{const spec=block.bindings[key];return spec?format(ui.results?.[spec.query]?.[0]?.[spec.field],spec)+(spec.unit||''):'—';});
      return '<div class="db-summary"><span class="db-summary-icon" aria-hidden="true">✦</span><div><strong>'+esc(block.title)+'</strong><p>'+esc(text)+'</p></div>'+(block.action?.type==='view'?'<button class="bip-button bip-borderless db-link" data-db-jump="'+esc(block.action.target)+'">'+esc(block.action.label||'查看详情')+' →</button>':'')+'</div>';
    }
    if(block.type==='text')return '<p class="db-text">'+esc(block.text)+'</p>';
    if(!rows.length)return empty;
    if(block.type==='metric'){
      const value=rows[0][block.field],last=previous?.[0]?.[block.field];
      const delta=block.comparisonMode==='points'&&typeof value==='number'&&typeof last==='number'?value-last:typeof value==='number'&&typeof last==='number'&&last!==0?(value-last)/Math.abs(last)*100:null;
      const support=block.support,supportValue=support?ui.results?.[support.query]?.[0]?.[support.field]:null;
      const series=block.sparkline?ui.results?.[block.sparkline.query]?.map(r=>r[block.sparkline.field]).filter(Number.isFinite):[];
      const lo=Math.min(...series),hi=Math.max(...series),points=series.map((v,i)=>(i/Math.max(1,series.length-1)*90).toFixed(1)+','+(30-(v-lo)/Math.max(1,hi-lo)*26).toFixed(1)).join(' ');
      const ringValue=Math.max(0,Math.min(100,Number(value)||0));
      const visual=series.length>1?'<svg class="db-spark" viewBox="0 0 90 34" aria-hidden="true"><polyline points="'+points+'"/></svg>':block.ring&&value!=null?'<svg class="db-ring" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="30"/><circle cx="36" cy="36" r="30" style="stroke-dasharray:'+(ringValue/100*188.5)+' 188.5"/></svg>':'';
      // Keep the numeric arrow independent from the metric's good/bad direction.
      const direction=delta==null||delta===0?'flat':delta<0?'down':'up';
      const meaning=block.trend?(delta==null||delta===0||block.trend==='neutral'?'neutral':((block.trend==='higher')===(delta>0)?'good':'bad')):null;
      const trendClasses='db-trend--'+direction+(meaning?' db-trend--'+meaning:'');
      const trend=block.comparison?'<div class="db-trend-row"><span class="db-trend-label">'+(block.comparison==='year'?'同比':'环比')+'</span><strong class="db-trend '+trendClasses+'">'+(delta==null?'—':delta===0?format(0,{precision:1})+(block.comparisonMode==='points'?'pp':'%'):'<i aria-hidden="true"></i>'+format(Math.abs(delta),{precision:1})+(block.comparisonMode==='points'?'pp':'%'))+'</strong></div>':'';
      const supportMarkup=support?'<span class="db-metric-support"><span>'+esc(support.label)+'</span><strong>'+esc(format(supportValue,support))+esc(support.unit||'')+'</strong></span>':'';
      return '<div class="db-metric-main'+(trend?' has-trend':'')+'"><div class="db-metric-value">'+esc(format(value,block))+'<small>'+esc(block.unit||'')+'</small></div>'+supportMarkup+'</div>'+trend+visual;
    }
    if(block.type==='chart')return '<div class="db-chart-summary">'+rows.length+' 项数据</div>';
    if(block.type==='table'){
      const sort=ui.sort;
      rows=rows.map((row,index)=>({...row,__index:index}));
      if(sort)rows.sort((a,b)=>{const av=a[sort.field],bv=b[sort.field];return(av==null?1:bv==null?-1:typeof av==='number'&&typeof bv==='number'?av-bv:String(av).localeCompare(String(bv),'zh-CN'))*(sort.direction==='desc'?-1:1);});
      const size=block.pageSize||8,total=Math.max(1,Math.ceil(rows.length/size)),page=Math.min(ui.page||1,total);
      const visiblePages=total<=7?Array.from({length:total},(_,i)=>i+1):page<=4?[1,2,3,4,5,'…',total]:page>=total-3?[1,'…',total-4,total-3,total-2,total-1,total]:[1,'…',page-1,page,page+1,'…',total];
      const pagerButton=(target,label,content,classes='',disabled=false,current=false)=>'<button type="button" class="db-pager-button'+(classes?' '+classes:'')+(current?' is-active':'')+'" data-db-page="'+target+'" aria-label="'+esc(label)+'"'+(current?' aria-current="page"':'')+((disabled||current)?' disabled':'')+'>'+content+'</button>';
      const pagesMarkup=visiblePages.map(n=>typeof n==='number'?pagerButton(n,'第 '+n+' 页',String(n),'',false,n===page):'<span class="db-pager-ellipsis" aria-hidden="true">…</span>').join('');
      const pageControls='<div class="db-pager-controls">'+pagerButton(page-1,'上一页','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m14 5-7 7 7 7"/></svg>','db-pager-arrow',page===1)+pagesMarkup+pagerButton(page+1,'下一页','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m10 5 7 7-7 7"/></svg>','db-pager-arrow',page===total)+'</div>';
      const cellValue=(r,c)=>{
        const unit=r[c.key]==null?'':esc(c.unit||'');
        if(c.format==='rank'){const rank=Number(r[c.key]);return '<span class="db-rank'+(rank<=2?' top':'')+'">'+esc(format(r[c.key],c))+'</span>';}
        if(c.format==='status'){
          const value=r[c.key],label=String(value??'').trim().toLowerCase();
          const tone=value==null?'neutral':/未通过|不通过|未完成|失败|异常|风险|停用|禁用|关闭|error|fail|risk|disabled|inactive/.test(label)?'risk':/待处理|关注|预警|告警|warning|warn|pending/.test(label)?'warning':/成功|正常|通过|健康|启用|完成|success|normal|passed|active|healthy|completed|ok/.test(label)||/%/.test(label)||(String(c.unit||'').includes('%')&&Number.isFinite(Number(value)))?'success':'neutral';
          return '<span class="db-table-status" data-tone="'+tone+'"><i aria-hidden="true"></i><span>'+esc(format(value,c))+unit+'</span></span>';
        }
        if(c.format==='growth'){
          if(r[c.key]==null)return esc(format(r[c.key],c));
          const negative=Number(r[c.key])<0,path=negative?'M4 5 19 19m0 0v-8m0 8h-8':'M4 19 19 5m0 0h-8m8 0v8';
          return '<span class="db-table-growth"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="'+path+'"/></svg><span>'+esc(format(r[c.key],c))+unit+'</span></span>';
        }
        return esc(format(r[c.key],c))+unit;
      };
      const rowsMarkup=rows.slice((page-1)*size,page*size).map((r,i)=>{
        const rank=(page-1)*size+i+1;
        const rankCell=block.ranked?'<td class="db-table-rank"><span class="db-rank'+(rank<=2?' top':'')+'">'+String(rank).padStart(2,'0')+'</span></td>':'';
        const cells=block.columns.map(c=>{
          const value=cellValue(r,c);
          const primary=c.action?'<button type="button" class="db-table-action" data-db-column="'+esc(c.key)+'" data-db-row="'+r.__index+'">'+value+'</button>':value;
          return '<td>'+(c.secondaryField?'<span class="db-cell-primary--secondary">'+primary+'</span>':primary)+(c.secondaryField?'<small class="db-cell-secondary">'+esc(r[c.secondaryField])+'</small>':'')+'</td>';
        }).join('');
        const action=block.action?'<td><button class="db-table-action" type="button" data-db-row="'+r.__index+'">'+esc(block.action.label||'查看')+'</button></td>':'';
        return '<tr>'+rankCell+cells+action+'</tr>';
      }).join('');
      return '<div class="db-table-scroll"><table class="yd-table db-table"><thead><tr>'+(block.ranked?'<th>排名</th>':'')+block.columns.map(c=>'<th><button type="button" data-db-sort="'+esc(c.key)+'">'+esc(c.label)+(sort?.field===c.key?(sort.direction==='asc'?' ↑':' ↓'):'')+'</button></th>').join('')+(block.action?'<th>操作</th>':'')+'</tr></thead><tbody>'+rowsMarkup+'</tbody></table></div><div class="db-pager" role="navigation" aria-label="'+esc(block.title||'表格')+'分页"><span class="db-pager-total">共 '+rows.length+' 条</span>'+pageControls+'</div>';
    }
    if(block.type==='heatmap'){
      const rowKeys=[...new Set(rows.map(r=>r[block.rowField]))],cols=[...new Set(rows.map(r=>r[block.columnField]))];
      const max=Math.max(1,...rows.map(r=>r[block.valueField]||0));
      return '<div class="db-table-scroll"><table class="db-heatmap"><thead><tr><th></th>'+cols.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+rowKeys.map(label=>'<tr><th>'+esc(label)+'</th>'+cols.map(col=>{const index=rows.findIndex(r=>r[block.rowField]===label&&r[block.columnField]===col),value=rows[index]?.[block.valueField];return '<td style="--db-intensity:'+Math.max(.06,(value||0)/max*.8)+'"><button type="button" '+(block.action?'data-db-row="'+index+'"':'disabled')+' title="'+esc(label+' · '+col)+'">'+esc(format(value,block))+(value==null?'':esc(block.unit||''))+'</button></td>';}).join('')+'</tr>').join('')+'</tbody></table></div>';
    }
    if(block.type==='funnel'){
      const max=rows[0][block.valueField];
      const colors=['#e8f1fe','#c8ddfc','#94bdf8','#6593f0','#3d60cd'];
      const bar=(r,i)=>{const value=r[block.valueField],ratio=max>0&&value!=null?value/max*100:null;return '<div class="db-funnel-stage"><span>'+esc(r[block.labelField])+'</span><div class="db-funnel-track"><div style="width:'+Math.max(8,ratio||0)+'%;background:'+colors[Math.min(i,4)]+';color:'+(i<3?'#24406a':'white')+'">'+esc(format(value,block))+'</div></div><strong>'+esc(format(ratio,{precision:1}))+'%</strong></div>';};
      const converted=rows[1]?.[block.valueField]>0&&rows[2]?.[block.valueField]!=null?rows[2][block.valueField]/rows[1][block.valueField]*100:null;
      const insight=rows.length>=3?'<p class="db-funnel-insight">'+esc(rows[1][block.labelField])+' → '+esc(rows[2][block.labelField])+'转化率 '+(converted==null?'—':format(converted,{precision:1})+'%')+'</p>':'';
      return '<div class="db-funnel">'+rows.map(bar).join('')+'</div><div class="db-funnel-legend">'+rows.map((r,i)=>'<span><i style="background:'+colors[Math.min(i,4)]+'"></i>'+esc(r[block.labelField])+'</span>').join('')+'</div>'+insight;
    }
    if(block.type==='notice')return '<div class="db-alert-list">'+rows.map((r,i)=>{const id=block.key+':'+JSON.stringify(r),done=ui.processed?.has(id);return '<div class="db-alert"><span class="db-alert-icon" data-level="'+esc(r.level)+'">!</span><div><strong>'+esc(r.title)+'</strong><p>'+esc(r.description||'')+'</p><small>'+esc(r.time||'')+(r.time?' · ':'')+esc(r.department)+'</small></div>'+(block.action?'<button type="button" class="bip-button bip-borderless db-link" data-db-row="'+i+'" '+(done?'disabled':'')+'>'+(done?'已处理':esc(block.action.label||'查看'))+'</button>':'')+'</div>';}).join('')+'</div><div class="db-alert-foot"><span>● 运营风险持续关注</span></div>';
    if(block.type==='organization')return '<div class="db-organizations">'+rows.map((r,i)=>'<button type="button" data-db-row="'+i+'"><strong>'+esc(r[block.labelField])+'</strong><span>'+esc(format(r[block.valueField],block))+esc(block.unit||'')+'</span></button>').join('')+'</div>';
    return '<div class="db-'+block.type+'">'+rows.map((r,i)=>'<div class="db-detail-row">'+block.columns.map(c=>'<span><small>'+esc(c.label)+'</small><strong>'+esc(format(r[c.key],c))+esc(c.unit||'')+'</strong></span>').join('')+(block.action?'<button type="button" class="db-link" data-db-row="'+i+'">'+esc(block.action.label||'查看')+'</button>':'')+'</div>').join('')+'</div>';
  }
  root.DashboardContent={content,esc,detailContent};
})(globalThis);
