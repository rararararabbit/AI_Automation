(function(UI){
  // Flat standard-list singleFind state. Automatic misses deliberately retain
  // the current key/index, as the original class does when msg is false.
  UI.createNativeFind=rows=>{
    const state={rows,inputValue:{},filterKey:'',searchKey:'',shown:false,msg:false,matches:[],indexes:[],currentKey:'',currentIndex:-1,index:0,hasMatch:false};
    state.open=key=>{state.filterKey=key;state.msg=true;state.shown=true;};
    state.close=()=>{state.filterKey='';state.shown=false;};
    state.change=value=>{state.inputValue[state.filterKey]=value;};
    state.search=()=>{
      if(state.msg)state.searchKey=state.filterKey;
      const value=state.inputValue[state.searchKey];state.matches=[];state.indexes=[];
      state.rows.forEach((row,index)=>{if(value&&((row[state.searchKey]===0?'0':row[state.searchKey])||{}).toString().toLowerCase().includes(value.toLowerCase())){state.matches.push(row);state.indexes.push(index);}});
      state.hasMatch=!!state.matches.length;
      if(state.hasMatch){state.currentKey=state.matches[0].id;state.currentIndex=state.indexes[0];state.index=0;}
      else if(state.msg){state.currentKey='';state.currentIndex=-1;return '未搜索到匹配的行！';}
    };
    state.receive=next=>{if(next===state.rows)return;state.rows=next;if(state.searchKey){state.msg=false;state.search();}};
    state.next=direction=>{
      if(!state.matches.length)return;
      const next=state.index+direction;
      if(next<0||next>=state.matches.length)return direction<0?'已经是匹配的第一行！':'已经是匹配的最后一行！';
      state.index=next;state.currentIndex=state.indexes[next];state.currentKey=state.matches[next].id;
    };
    return state;
  };
  UI.nativeFindState=table=>{
    const data=UI.nativeListData?.(table);if(!data)return null;
    return table.nativeFindState ||= UI.createNativeFind(data.pageRows);
  };
  UI.paintNativeFind=table=>{
    const state=table.nativeFindState;if(!state)return;
    const keys=new Set(state.matches.map(row=>row.id));
    table.root.querySelectorAll('tr[data-row]').forEach(row=>{row.classList.toggle('bip-find-match',keys.has(row.dataset.row));row.classList.toggle('bip-find-current',row.dataset.row===state.currentKey);});
    table.root.querySelectorAll('[data-action="column-find"]').forEach(button=>{
      const active=state.searchKey===button.dataset.key&&state.hasMatch||state.shown&&state.filterKey===button.dataset.key;
      button.dataset.nativeFindActive=String(active);button.setAttribute('aria-pressed',String(active));
      const glyph=button.querySelector('.bip-glyph');if(glyph)glyph.innerHTML=`&#x${UI.iconGlyphs[active?'find-active':'find']};`;
    });
  };
})(window.DeliveryUI);
