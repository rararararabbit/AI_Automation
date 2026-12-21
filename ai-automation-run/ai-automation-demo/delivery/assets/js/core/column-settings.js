(function (UI) {
  const clone=columns=>columns.map(column=>({...column}));
  const visible=column=>column.visible!==false;
  // Native queryFiltersRef.sort distinguishes never sorted from cleared [].
  const sortSignature=table=>JSON.stringify(table.sort||(table.nativeSortTouched?[]:null));
  // The standard page regenerates its column renderers when totalAmount changes.
  const columnTotal=table=>UI.tableScopeRows(table).filter(row=>!table.onlySelected||table.selected.has(row.id)).reduce((sum,row)=>sum+row.amount,0);
  // Flat standard-list columns; filterColumn.js keeps applied and draft arrays separate.
  UI.createNativeColumnSettings=columns=>{
    const original=clone(columns);
    const state={columns:clone(columns),draft:clone(columns)};
    state.open=()=>{state.draft=clone(state.columns);};
    state.groups=()=>({left:state.draft.filter(c=>c.fixed===true||c.fixed==='left'),free:state.draft.filter(c=>!c.fixed),right:state.draft.filter(c=>c.fixed==='right')});
    state.toggle=key=>{const column=state.draft.find(c=>c.key===key);if(column.fixed||visible(column)&&state.draft.filter(c=>!c.fixed&&visible(c)).length<=1)return;column.visible=!visible(column);};
    state.all=query=>{state.draft.forEach(c=>{if(!c.fixed&&c.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()))c.visible=true;});};
    state.reset=()=>{state.draft=clone(original);};
    state.valid=columns=>columns.some(c=>visible(c)&&!c.fixed);
    state.lock=(key,header=false)=>{
      const source=header?state.columns:state.draft,index=source.findIndex(c=>c.key===key),fixed=source[index].fixed;
      const next=header?clone(state.draft):state.draft;
      next.forEach((column,i)=>{
        if(fixed&&i>=index)column.fixed=header?(column.fixed==='right'?'right':undefined):(fixed==='right'?'right':undefined);
        if(!fixed&&i<=index)column.fixed='left';
      });
      if(header){if(!state.valid(next))return false;state.columns=next;}
      return true;
    };
    state.save=()=>{if(!state.valid(state.draft))return false;state.columns=clone(state.draft);return true;};
    state.move=(from,to)=>{
      const {left,free,right}=state.groups();
      if(from<0||to<0||from>=free.length||to>=free.length||from===to)return;
      free.splice(to,0,free.splice(from,1)[0]);state.draft=[...left,...free,...right];
    };
    return state;
  };
  UI.nativeColumnSettings=table=>table.nativeColumnSettings ||= UI.createNativeColumnSettings(table.columns);
  function parentColumns(table){
    const source=UI.model.tables[table.root.id].columns;
    if(table.nativeParentColumns?.source!==source)table.nativeParentColumns={source,columns:clone(source),saved:new Map(),sort:sortSignature(table),total:columnTotal(table),controlsIncluded:false};
    return table.nativeParentColumns;
  }
  // Native afterFilter stores metadata by field; it does not replace the parent
  // column order. A subsequent parent render supplies fresh columns to the HOCs.
  UI.saveNativeColumnMetadata=table=>{const parent=parentColumns(table);table.columns.forEach(column=>parent.saved.set(column.key,{...column}));};
  UI.receiveNativeColumns=table=>{
    const parent=parentColumns(table);
    const sort=sortSignature(table),total=columnTotal(table);if(parent.sort!==sort||!Object.is(parent.total,total)){parent.columns=clone(parent.source);parent.sort=sort;parent.total=total;parent.controlsIncluded=false;}
    table.columns=parent.columns.map(column=>{const saved=parent.saved.get(column.key)||{};return {...saved,...column,visible:saved.visible!==undefined?saved.visible:column.visible,width:saved.width||column.width};});
    table.nativeColumnSettings=UI.createNativeColumnSettings(table.columns);
  };
  UI.resizeNativeColumn= (table,key,width)=>{
    const parent=parentColumns(table);
    parent.controlsIncluded=true;
    parent.saved.set(key,{...parent.saved.get(key),width});
    parent.columns=table.columns.map(column=>({...column,...(column.key===key?{width}:{})}));
    UI.receiveNativeColumns(table);
  };
  UI.nativeControlsIncluded=table=>parentColumns(table).controlsIncluded;
  UI.warnColumnLock=()=>{UI.clearMessages?.();UI.message('锁定区域超出屏幕范围, 已为您临时取消锁定','warning',1500);};
})(window.DeliveryUI);
