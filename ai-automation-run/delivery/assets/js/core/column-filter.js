// Flat primitive filter state from the original wui-table useFilter (single mode).
(function(UI){
  UI.createNativeColumnFilter=(rows,key,business=false,label=value=>String(value??''))=>{
    const map=new Map();
    for(const row of rows){const value=business&&(row[key]==null||row[key]==='')?undefined:row[key];if(!(business?['number','string','undefined','boolean']:['number','string','undefined']).includes(typeof value))continue;if(map.has(value))map.get(value).num++;else map.set(value,{key:value,value,num:1});}
    const items=[...map.values()];
    const state={items,visible:items,selected:[...items],originSelected:[...items],query:'',checkAll:true,indeterminate:false,isFilter:false};
    const flags=()=>{const selected=new Set(state.selected.map(item=>item.key)),count=state.visible.filter(item=>selected.has(item.key)).length;state.checkAll=count===state.visible.length&&count!==0;state.indeterminate=count>0;};
    state.count=()=>state.visible.filter(item=>state.originSelected.some(selected=>Object.is(selected.key,item.key)||selected.key===item.key)).length;
    state.search=value=>{state.query=value;if(value.trim()||value==='0'){state.visible=items.filter(item=>item.value&&String(item.value).includes(value));state.selected=state.visible;}else{state.visible=items;state.selected=state.originSelected;}flags();};
    state.check=(index,checked)=>{const item=items[index];state.selected=checked?[...state.selected,item]:state.selected.filter(selected=>selected.key!==item.key);state.originSelected=state.selected;flags();};
    state.all=checked=>{state.checkAll=checked;state.indeterminate=checked;state.selected=checked?items:[];state.originSelected=[...items];};
    state.only=index=>{state.selected=[items[index]];state.originSelected=state.selected;flags();};
    state.remove=index=>{state.selected=state.selected.filter(item=>item.key!==items[index].key);state.originSelected=[...state.selected];flags();};
    state.clear=()=>{state.selected=[];state.originSelected=[];flags();};
    state.cancel=()=>{state.selected=state.originSelected;state.query='';state.checkAll=state.selected.length&&state.visible.length===state.selected.length;state.indeterminate=state.selected.length;};
    state.reopen=()=>{state.query='';state.visible=items;};
    state.apply=()=>{state.isFilter=state.selected.length!==items.length;state.originSelected=state.selected;return rows.filter(row=>state.selected.some(item=>Object.is(item.value,row[key])||item.value===row[key]));};
    if(business){
      const update=()=>{const count=state.visible.filter(item=>state.selected.includes(item)).length;state.checkAll=state.visible.length>0&&count===state.visible.length;state.indeterminate=count>0&&count<state.visible.length;};
      state.count=()=>state.visible.filter(item=>state.selected.includes(item)).length;
      state.search=value=>{state.query=value;const query=value.trim().toLowerCase();state.visible=query?items.filter(item=>label(item.value).toLowerCase().includes(query)||String(item.value??'').toLowerCase().includes(query)):items;state.selected=query?[...state.visible]:[...state.originSelected];update();};
      state.check=(index,checked)=>{state.selected=checked?[...new Set([...state.selected,items[index]])]:state.selected.filter(item=>item!==items[index]);update();};
      state.all=checked=>{state.selected=checked?[...state.visible]:[];update();};
      state.only=index=>{state.selected=[items[index]];update();};
      state.remove=index=>{state.selected=state.selected.filter(item=>item!==items[index]);update();};
      state.clear=()=>{state.selected=[...items];state.visible=items;state.query='';update();};
      state.cancel=()=>{state.selected=[...state.originSelected];state.visible=items;state.query='';update();};
      state.reopen=state.cancel;
      state.apply=()=>{state.isFilter=state.selected.length!==items.length;state.originSelected=[...state.selected];update();return rows.filter(row=>state.selected.some(item=>item.value===(row[key]==null||row[key]===''?undefined:row[key])));};
    }
    return state;
  };
})(window.DeliveryUI);
