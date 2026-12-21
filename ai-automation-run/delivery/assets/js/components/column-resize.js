(function(UI){
  const clientX=event=>'touches' in event?(event.touches.length?event.touches[0]:event.changedTouches[0]).clientX:event.clientX;
  const stop=event=>{event.stopPropagation();if('touches' in event)event.preventDefault();};
  const bounds=(table,column)=>{const definition=UI.model.tables[table.root.id],minimum=definition.minColumnWidth===undefined?(column.key==='_select'?40:column.tip?108:90):definition.minColumnWidth;return {min:column.minWidth||minimum,max:column.maxWidth||definition.maxColumnWidth};};
  function resizeColumns(table){
    const definition=UI.model.tables[table.root.id];
    return [...(definition.selectable===false?[]:[{key:'_select',width:table.nativeSelectionWidth??40,fixed:'left'}]),...(definition.sequence===false?[]:[{key:'_sequence',width:definition.sequenceWidth||UI.standardListSequenceWidth||46,fixed:'left',dragborder:false}]),...table.columns.filter(c=>c.visible!==false&&UI.detailColumnVisible(c)),...(table.nativeOperationColumn?[table.nativeOperationColumn]:[])];
  }
  UI.cancelNativeColumnResize=table=>{
    if(!table.nativeResize)return;
    table.nativeResize.layer.remove();table.nativeResize=null;
    table.root.style.cursor='';table.root.style.userSelect='';
  };
  UI.mountNativeColumnResize=table=>{
    const root=table.root;
    if(root.dataset.view==='cards'){UI.cancelNativeColumnResize(table);return;}
    const headers=[...root.querySelectorAll('[data-table-scroll] > table > thead > tr > th')];
    for(const [index,header] of headers.entries()){
      const column=resizeColumns(table).find(c=>c.key===(header.hasAttribute('data-operation')?'_operation':header.dataset.columnKey));
      if(!column||column.dragborder===false||column.colSpan!=null&&column.colSpan!==1)continue;
      const gap=document.createElement('div');gap.className='bip-column-resize-gap'+(column.fixed?' '+(column.fixed===true?'right':column.fixed):'')+(index===headers.length-1?' last':'');gap.dataset.columnResize=column.key;gap.setAttribute('aria-hidden','true');gap.innerHTML='<div class="bip-column-resize-online"></div>';header.append(gap);
    }
    if(table.nativeResizeBound)return;table.nativeResizeBound=true;
    function down(event){
      if(event.target.closest('[data-pagination]'))return;
      const gap=event.target.closest('[data-column-resize]');
      if(!gap){if(table.nativeResize){table.nativeResize.move=0;table.nativeResize.x=clientX(event);stop(event);}return;}
      const column=resizeColumns(table).find(c=>c.key===gap.dataset.columnResize),header=gap.closest('th');
      const rect=root.getBoundingClientRect(),gapRect=event.target.getBoundingClientRect(),scroll=root.querySelector('[data-table-scroll]').getBoundingClientRect(),summary=root.querySelector('[data-table-summary]');
      UI.cancelNativeColumnResize(table);
      const layer=document.createElement('div');layer.className='bip-column-resizer-layer';
      const line=document.createElement('div');line.className='bip-column-resizer';line.innerHTML='<div class="bip-column-resizer-line"></div>';
      const left=gapRect.right-rect.left-parseInt(gapRect.width/2)+1;
      const height=scroll.height+(summary.hidden?0:summary.getBoundingClientRect().height);
      layer.style.top=(scroll.top-rect.top)+'px';layer.style.height=height+'px';line.style.left=left+'px';line.style.height=height+'px';layer.append(line);root.append(layer);
      table.nativeResize={key:column.key,x:clientX(event),move:0,left,line,layer,defaultWidth:header.getBoundingClientRect().width,min:parseFloat(bounds(table,column).min)};
      root.style.userSelect='none';stop(event);
    }
    function move(event){
      if(event.target.closest('[data-pagination]'))return;
      const state=table.nativeResize;if(!state)return;
      const x=clientX(event);let delta=state.move+x-state.x;
      if(state.defaultWidth&&state.min&&state.defaultWidth+delta<state.min)delta=state.min-state.defaultWidth;
      state.x=x;state.move=delta;state.line.style.left=(state.left+delta)+'px';root.style.cursor='col-resize';stop(event);
    }
    function up(event){
      const state=table.nativeResize;if(!state)return;
      if(event.target.closest('[data-pagination]'))return UI.cancelNativeColumnResize(table);
      const column=resizeColumns(table).find(c=>c.key===state.key),{min,max}=bounds(table,column);
      // The measured header already includes the elastic fill and settings gutter.
      let width=state.defaultWidth+state.move;width=width<min?min:width>max?max:width;
      UI.cancelNativeColumnResize(table);
      if(column.key==='_select'&&!UI.nativeControlsIncluded(table)){
        // Original useSelect adds this column below singleFind. Until a prior
        // successful width callback passes it up, singleFind cannot receive it.
        table.nativeSelectionWidth=width;table.render({preserveSelectionWidth:true});
        throw new TypeError("Cannot set properties of undefined (setting 'width')");
      }
      if(column.key==='_operation')table.nativeOperationWidth=width;
      else UI.resizeNativeColumn(table,column.key,width);
      table.render();
    }
    for(const type of ['mousedown','touchstart'])root.addEventListener(type,down,{passive:false});
    for(const type of ['mousemove','touchmove'])root.addEventListener(type,move,{passive:false});
    for(const type of ['mouseup','touchend'])root.addEventListener(type,up);
    root.addEventListener('touchcancel',()=>UI.cancelNativeColumnResize(table));
    for(const type of ['mouseup','touchend','touchcancel'])document.body.addEventListener(type,()=>UI.cancelNativeColumnResize(table));
  };
})(window.DeliveryUI);
