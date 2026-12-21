(function(UI){
  const native=table=>((UI.model.templateKey||UI.model.key)==='StandardListTinperTemplate'||UI.model.businessProduction&&UI.model.businessTree)&&table.root.id==='main-table';
  const signature=table=>JSON.stringify([table.query,table.contextFilters,table.relationshipFilters,table.page,table.size,table.onlySelected,[...table.selected],table.rows,table.advanced,...(UI.model.businessProduction?[table.filters,table.sort]:[])]);
  const sorted=(rows,sort,columns)=>{
    if(!sort)return [...rows];const column=columns.find(c=>c.key===sort.key);
    return [...rows].sort((a,b)=>{
      let left=a[sort.key],right=b[sort.key],result;
      if(sort.direction===-1)[left,right]=[right,left];
      if(column?.fieldType==='number'){left=parseFloat(left);right=parseFloat(right);}
      if(column?.fieldType==='stringChinese')result=left.localeCompare(right,'zh-Hans-CN',{sensitivity:'accent'});
      else result=left>=right?1:-1;
      return result;
    });
  };
  UI.nativeListData=table=>{
    if(!native(table))return null;
    const key=signature(table);
    if(table.nativeListData?.signature===key)return table.nativeListData;
    UI.receiveNativeColumns(table);
    const scope=UI.tableScopeRows(table),selected=scope.filter(row=>table.selected.has(row.id));
    if(!selected.length)table.onlySelected=false;
    if(UI.model.businessProduction){const ordered=UI.sortRows(UI.filterRows(table.onlySelected?selected:scope,table.filters),table.sort),page=UI.page(ordered,table.page,table.size);table.page=page.current;table.nativeFindState?.receive(page.rows);return table.nativeListData={signature:signature(table),outerRows:ordered,visible:page.rows,pageRows:page.rows,sortOriginal:[...page.rows],coupled:true,totalPages:page.totalPages};}
    const outerRows=table.onlySelected?selected:scope,page=UI.page(outerRows,table.page,table.size);table.page=page.current;
    // Original default sorter callbacks belong to rendered column copies. After
    // an outer refresh the arrow remains set, but the new page slice is unsorted.
    const pageRows=[...page.rows];
    table.filters={};table.nativeFilterDrafts={};
    table.nativeFindState?.receive(pageRows);
    return table.nativeListData={signature:signature(table),outerRows:[...outerRows],visible:pageRows,pageRows,sortOriginal:[...page.rows],coupled:true,totalPages:page.totalPages};
  };
  UI.resetNativeList=table=>{if(native(table))table.nativeListData=null;};
  UI.refreshNativeList=()=>{const table=UI.tables.get('main-table');if(table&&native(table)){UI.resetNativeList(table);table.render();}};
  UI.nativeListSort=(table,key,direction)=>{
    const state=UI.nativeListData(table);if(!state)return false;
    table.nativeSortTouched=true;
    table.sort=table.sort?.key===key&&table.sort.direction===direction?null:{key,direction};
    if(UI.model.businessProduction){table.page=1;UI.resetNativeList(table);return true;}
    const next=sorted(table.sort?state.pageRows:state.sortOriginal,table.sort,table.columns);
    state.pageRows.splice(0,state.pageRows.length,...next);
    if(state.coupled)state.visible=state.pageRows;
    return true;
  };
  UI.applyNativeListFilter=(table,key,values)=>{
    if(UI.model.businessProduction){table.filters={...table.filters,[key]:{operator:'native-in',values}};table.page=1;UI.resetNativeList(table);return;}
    const state=UI.nativeListData(table);if(!state)return;
    state.visible=state.outerRows.filter(row=>values.includes(row[key]));
    state.pageRows=state.visible;state.sortOriginal=[...state.visible];state.coupled=true;
    table.nativeFindState?.receive(state.pageRows);
  };
  UI.nativeListFindRows=table=>UI.nativeListData(table)?.pageRows;
})(window.DeliveryUI);
