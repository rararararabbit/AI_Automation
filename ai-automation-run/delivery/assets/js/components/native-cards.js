(function(UI){
  const e=UI.escape,glyph=name=>`<span class="bip-glyph" aria-hidden="true">&#x${UI.iconGlyphs[name]};</span>`;
  const text=value=>value==null||typeof value==='boolean'&&!UI.model.businessProduction?'':Array.isArray(value)?value.map(text).join(''):e(value);
  const recordLabel = (table,row) => UI.model.businessProduction ? UI.recordLabel(row,{table}) : row.billNo || row.id;
  function value(column,row,image=false){
    if(column&&UI.model.businessProduction&&!UI.detailColumnVisible(column,row))return {html:'—',element:false,raw:undefined};
    if(column&&UI.model.businessProduction&&UI.isEmptyValue(row[column.key]))return {html:'空',element:!!column.cardRenderer,raw:row[column.key]};
    const raw=column?(row[column.key]===undefined?'':row[column.key]):'',resolved=image&&UI.model.businessProduction?UI.resolveOfflineImage(raw):{src:raw},imageHTML=image?(UI.model.businessProduction&&(!column||resolved.src==='')?'':resolved.error?`<span role="status" class="bip-native-card-image-unavailable">${e(resolved.error)}</span>`:`<img class="bip-native-card-image"${resolved.src==null||typeof resolved.src==='boolean'?'':` src="${e(resolved.src)}"`}>`):null;
    const choice=UI.model.businessProduction&&column?.options,display=choice?UI.optionLabel(column.options.find(option=>UI.optionValue(option)===String(raw))??raw):raw;
    const child=imageHTML??text(display),renderer=column?.cardRenderer;
    if(renderer==='money')return {html:`<span class="bip-native-card-amount">${choice?e(display):UI.model.businessProduction?e(UI.amountText(raw)):Number((image?{}:raw)||0).toFixed(2)}</span>`,element:true,raw};
    if(renderer==='status'){
      const tone=column.cardStatusColors?.[image?'[object Object]':raw]||'light';
      return {html:`<span class="bip-native-card-tag" data-tone="${e(tone)}">${child}</span>`,element:true,raw};
    }
    if(renderer==='attachment'||renderer==='image')return {element:true,raw,html:`<button type="button" class="bip-native-card-metric" data-native-card-feedback data-id="${e(row.id)}" data-key="${e(column.key)}" data-value="${e(image?'[object Object]':raw)}">${renderer==='image'?`<span class="bip-native-card-swatch" data-image-tone="${e(row.imageTone||'')}"></span>`:glyph('card-attachment')}<span>(${child})</span></button>`};
    if(column?.type==='link'&&UI.model.businessProduction&&UI.canOpenListLink?.(column,row))return {html:`<button type="button" class="bip-cell-link" data-action="record-open" data-id="${e(row.id)}" data-key="${e(column.key)}">${child}</button>`,raw,element:image};
    return {html:child,raw,element:image};
  }
  function actions(table,row){
    const items=(UI.model.tables[table.root.id].rowActions||[]).filter(item=>!item.hidden);
    const button=(item,menu)=>`<button type="button" ${menu?'role="menuitem"':'class="bip-native-card-button"'} data-native-card-action="${e(item.key)}" data-row-action="${e(item.key)}" data-id="${e(row.id)}" aria-label="${e(item.text)} ${e(recordLabel(table,row))}" ${!UI.model.businessProduction&&item.otherProps?.disabled?'disabled':''}>${e(item.text)}</button>`;
    // Original CardItem renders the action container even for an empty array.
    return `<div class="bip-native-card-footer"><div data-native-card-controls class="bip-native-card-actions"><span>${items.slice(0,2).map(item=>button(item,false)).join('')}</span>${items.length>2?`<span class="bip-native-row-menu" data-native-row-menu><button type="button" class="bip-native-card-button bip-native-card-icon" aria-label="更多操作 ${e(recordLabel(table,row))}" aria-expanded="false" data-native-menu-trigger>${glyph('card-more')}</button><span popover="manual" role="menu" class="bip-menu bip-native-row-menu-panel" data-native-menu-panel data-placement="bottomLeft">${items.slice(2).map(item=>button(item,true)).join('')}</span></span>`:''}</div></div>`;
  }
  UI.renderNativeCards=table=>{
    const container=table.root.querySelector('[data-cards]');container.dataset.nativeCards='';
    if(table.root.dataset.view!=='cards'){table.nativeCardResize?.disconnect();table.nativeCardResize=null;container.innerHTML='';return;}
    const rows=UI.nativeListFindRows(table),columns=UI.model.businessProduction?table.columns.filter(column=>column.visible!==false&&UI.detailColumnVisible(column)):table.columns;
    container.dataset.empty=String(!rows.length);
    if(!rows.length){const picture=UI.model.businessProduction?(UI.deliveryEmptyCardImage?`<img class="bip-native-card-empty-img" alt="" style="content:normal" src="${e(UI.deliveryEmptyCardImage)}">`:''):'<img class="bip-native-card-empty-img">';container.innerHTML=`<div class="bip-native-card-empty" role="status"><div class="bip-native-card-empty-image">${picture}</div><div>暂无数据</div></div>`;}
    else container.innerHTML=`<div class="bip-native-card-list"><div class="bip-native-card-row">${rows.map(row=>{
      const slot=index=>value(columns.find(column=>column.cardIndex===index),row,index===2),tag=slot(0),title=slot(1),image=slot(2);
      const details=columns.filter(column=>column.cardIndex&&column.cardIndex>0&&![1,2].includes(column.cardIndex)).sort((a,b)=>a.cardIndex-b.cardIndex);
      const fields=details.map(column=>{const label=column.cardTitle===false?false:column.cardTitle||column.label,field=value(column,row);return `<div class="bip-native-card-info" data-card-field="${e(column.key)}"><div class="bip-native-card-label">${label?e(label)+':':''}</div><div class="bip-native-card-value" title="${e(column.cardRenderer?'[object Object]':field.raw)}">&nbsp;${field.html}</div></div>`;}).join('');
      // StandardList passes a function rowKey. Original CardItem indexes data[rowKey],
      // which is undefined for the canonical business records. Keep that behavior.
      return `<div class="bip-native-card-col"><article class="bip-native-card" data-card-id="${e(row.id)}">${tag.element||tag.raw?`<div class="bip-native-card-badge">${tag.html}</div>`:tag.raw===0?'0':''}<div class="bip-native-card-horizontal">${image.html}<div class="bip-native-card-content"><div class="bip-native-card-title"><span>${title.html}</span><div class="bip-native-card-select"><input type="checkbox" class="bip-check" data-change="native-card-select" data-id="${e(row.id)}" aria-label="选择 ${e(recordLabel(table,row))}" ${table.selected.has(UI.model.businessProduction?row.id:undefined)?'checked':''}></div></div><div>${fields}</div></div></div>${actions(table,row)}</article></div>`;
    }).join('')}</div></div>`;
    if(UI.model.businessProduction)container.querySelectorAll('.bip-native-card-image').forEach(img=>{const fail=()=>{const notice=document.createElement('span');notice.className='bip-native-card-image-unavailable';notice.setAttribute('role','status');notice.textContent='图片资源缺失或无法读取';img.replaceWith(notice);};img.addEventListener('error',fail,{once:true});if(img.complete&&img.naturalWidth===0)fail();});
    container.querySelectorAll('.bip-native-card-tag').forEach(node=>{if(!['light','dark','success','warning','info','danger','invalid','start'].includes(node.dataset.tone)){node.style.backgroundColor=node.dataset.tone;node.style.color='#fff';}});
    const resize=()=>{const list=container.querySelector('.bip-native-card-list');if(list&&container.offsetWidth)list.style.width=(container.offsetWidth-8)+'px';};
    resize();if(!table.nativeCardResize){table.nativeCardResize=new ResizeObserver(resize);table.nativeCardResize.observe(container);}
    if(table.nativeCardEvents)return;table.nativeCardEvents=true;
    table.root.addEventListener('click',event=>{
      const controls=event.target.closest('[data-native-card-controls]');
      if(controls){event.stopPropagation();const button=event.target.closest('[data-native-card-action]');if(!button||button.disabled)return;
        const row=UI.nativeListFindRows(table).find(row=>row.id===button.dataset.id),item=(UI.model.tables[table.root.id].rowActions||[]).find(item=>item.key===button.dataset.nativeCardAction);
        if(row&&item&&(UI.model.businessProduction||!item.otherProps?.disabled)){UI.closeNativeOperationMenus?.(table);UI.templateActions.row(row,item.key,item.text,item,UI.rowActionReturnFocus(table,row.id,item.key,button));}return;
      }
      const metric=event.target.closest('[data-native-card-feedback]');if(metric){const column=table.columns.find(column=>column.key===metric.dataset.key);UI.message(`查看${column.cardFeedbackLabel||column.label} ${metric.dataset.value} ${column.cardRenderer==='image'?'张':'个'}`,'success',1200);}
    });
  };
  UI.on('native-card-select',target=>{
    const table=UI.tables.get(target.closest('[data-ui="datatable"]').id),focused=document.activeElement===target,id=target.dataset.id;
    const key=UI.model.businessProduction?id:undefined;target.checked?table.selected.add(key):table.selected.delete(key);table.render();
    if(focused)table.root.querySelector(`[data-change="native-card-select"][data-id="${CSS.escape(id)}"]`)?.focus();
  });
})(window.DeliveryUI);
