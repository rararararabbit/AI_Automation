// Visible action semantics from the original shared/templateActionRuntime.jsx.
// The original templates demonstrate navigation and feedback; they do not save records.
(function(UI){
  const keys={list:'StandardListTinperTemplate',browse:'DetailPageTinperTemplate',edit:'DetailPageTinperTemplateEdit'};
  const quiet=new Set(['打印','导出','联查','二维','关闭','查询存量','最新价查询','查询价表','查看汇总','汇总设置','预算查询','业务追踪','最大化明细工作区','最大化子表工作区','上一条','下一条','上一张','下一张']);
  const phase=()=>UI.model.businessProduction&&UI.model.kind==='tree-list'?'list':UI.model.businessProduction&&['flow','switch'].includes(UI.model.kind)?'browse':Object.keys(keys).find(phase=>keys[phase]===(UI.model.templateKey||UI.model.key));
  function navigate(target,options={}){
    const route=UI.model.routes?.[target==='browse'?'detail':target];
    if(!route){UI.message('该页面未包含在当前交付范围内','info');return;}
    const url=new URL(location.href);
    const next=new URL(route,url);next.search=UI.model.businessProduction?'':url.search;if(UI.model.businessProduction)for(const key of ['embedded','theme'])if(url.searchParams.has(key))next.searchParams.set(key,url.searchParams.get(key));
    next.searchParams.set('page',keys[target]);next.searchParams.set('preview',next.searchParams.get('preview')||'1');
    for(const [key,value] of Object.entries(options.params||{})){
      if(value==null)next.searchParams.delete(key);else next.searchParams.set(key,value);
    }
    if(options.message)UI.message(options.message);
    const delay=options.delay??(options.message?180:0);
    setTimeout(()=>{
      if(url.searchParams.get('embedded')==='1'&&window.parent!==window){
        const message={type:'delivery:navigate',file:route,params:Object.fromEntries(next.searchParams)};
        if(options.tabAction)message.tabAction=options.tabAction;
        if(options.documentCode!=null&&options.documentCode!=='')message.documentCode=String(options.documentCode);
        window.parent.postMessage(message,'*');
      }else location.assign(next.href);
    },delay);
  }
  // 业务可读名：优先模型声明的 identity 字段，其次旧演示键，最后内部 id；缺失时不输出 undefined。
  UI.recordLabel=record=>{const pick=key=>{const value=record?.[key];return typeof value==='string'&&value.trim()?value.trim():typeof value==='number'&&Number.isFinite(value)?String(value):null;};return pick(UI.model?.identity)||pick('billNo')||pick('code')||pick('name')||pick('id')||'';};
  function row(record,key,label,configuration){
    if(UI.model.businessProduction){
      if(configuration?.disabled||configuration?.otherProps?.disabled)return UI.message(configuration.disabledReason||configuration.otherProps?.disabledReason||`当前页面未开放「${label||key}」操作`,'warning');
      if(!record?.id)return UI.message('当前记录已删除或不存在，请刷新后重新选择','warning');
      if(key==='detail')return navigate('browse',{params:{id:record?.id}});
      if(key==='edit'||key==='copy'){if(key==='edit'&&!UI.guardBusinessEdit?.(record?.id)||key==='copy'&&!UI.guardBusinessRecord?.(record?.id))return;if(key==='edit'&&UI.openPlannedBusinessDialog?.('edit',{dataset:{id:record.id}}))return;return navigate('edit',{params:{id:record?.id,mode:key},tabAction:key,documentCode:UI.recordLabel(record)});}
      if(key==='delete'){
        const id=record?.id, name=UI.recordLabel(record);
        if(!id)return UI.message('当前记录缺少可删除标识','warning');
        return UI.confirm('确认删除',`确定删除 ${name}？`,()=>{
          if(UI.model.foreignTransaction)return UI.withBusinessWrite(()=>{const latest=UI.latestBusinessRows(),current=latest.find(item=>item.id===id);if(!current||!UI.sameBusinessRecord(current,record))throw new Error('该记录已更新或删除，请刷新后重试');UI.writeBusinessRows(latest.filter(item=>item.id!==id));const table=UI.tables.get('main-table');table?.selected.delete(id);table?.render();UI.message(`已删除 ${name}`);});
          const before=UI.records,table=UI.tables.get('main-table');
          UI.records=UI.records.filter(item=>item.id!==id);
          const stored=UI.persist();
          if(!stored){UI.records=before;UI.message('删除失败：无法写入本地数据，当前记录已保留','warning');return;}
          table?.selected.delete(id);table?.render();UI.message(`已删除 ${name}`);
        });
      }
      return UI.message(`当前页面未配置「${label||key}」操作`,'warning');
    }

    const documentCode=record?.billNo||record?.code||record?.name||record?.[UI.model.identity]||'';
    if(key==='edit'||key==='copy')return navigate('edit',{params:{id:record?.id||'',mode:key,sourceId:record?.id||'',seed:Date.now()},tabAction:key,documentCode});
    if(key==='detail')return navigate('browse',{params:{id:record?.id||'',sourceId:record?.id||''},documentCode});
    if(key==='trace'||quiet.has(label))return;
    UI.message(`${record?.billNo?record.billNo+' - ':''}${label||'操作'}`);
  }
  function edit(label){
    if(label==='返回'||label==='取消'){navigate('browse');return true;}
    if(label==='保存'){navigate('browse',{message:'保存成功'});return true;}
    if(label==='保存并新增'){navigate('edit',{message:'保存成功',params:{mode:'create',id:null,sourceId:null,seed:Date.now()},tabAction:'create'});return true;}
    return false;
  }
  function toolbar(label,menuLabel){
    const current=phase();
    if(current==='edit'){
      if(!edit(label))UI.message(menuLabel?`${label}：${menuLabel}`:`已触发 ${label}`);
      return;
    }
    if(current==='browse'&&label==='返回')return navigate('list');
    if(label==='新增')return navigate('edit',{params:{mode:'create',id:null,sourceId:null,seed:Date.now()},tabAction:'create'});
    if(current==='browse'&&(label==='编辑'||label==='复制')){const record=UI.current||{};return navigate('edit',{params:{id:record.id||'',mode:label==='编辑'?'edit':'copy',seed:Date.now()},tabAction:label==='编辑'?'edit':'copy',documentCode:record.billNo||record.code||record.name||record[UI.model.identity]||''});}
    if(label==='删除')return UI.confirm('确认删除',current==='list'?'确认删除当前选中的记录？模板预览仅模拟删除结果。':'确认删除当前单据？模板预览仅模拟删除结果。',()=>UI.message(current==='list'?'已删除选中记录':'当前单据已删除'));
    if(label==='刷新')return UI.message(current==='list'?'列表数据已刷新':'当前单据已刷新');
    if(quiet.has(label))return;
    UI.message(menuLabel?`${label}：${menuLabel}`:`已触发 ${label}`);
  }
  UI.templateActions={phase,navigate,row,edit,toolbar};
})(window.DeliveryUI);
