// Reviewed standard tree-list operations. Never constructs initial business rows.
(function (UI) {
  'use strict';
  const copy=value=>structuredClone(value),metadata='prototypeOperationLog';
  const labels={'create-sibling':'新增同级','create-child':'新增下级',edit:'编辑',copy:'复制',delete:'删除','toggle-status':'停用','view-log':'查看日志'};
  const creators=new Set(['create-sibling','create-child','copy']);
  let activeDialog=null,initialized=false;
  const config=()=>UI.model?.businessTree?.maintenance;
  const root=()=>document.querySelector('[data-ui="source-tree"]');
  const declared=key=>!!config()&&UI.model.businessProduction===true&&UI.model.kind==='tree-list'&&(UI.model.requiredActions||[]).includes(key)&&(UI.model.businessTree.actions||[]).some(action=>action.key===key);
  const definition=key=>(UI.model.businessTree?.actions||[]).find(action=>action.key===key);
  const internalId=()=>{
    if(!globalThis.crypto?.getRandomValues)throw Error('当前浏览器无法生成安全的内部行标识');
    return 'tree-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),value=>value.toString(16).padStart(2,'0')).join('');
  };
  const error=problem=>{UI.message(problem?.message||String(problem),'warning');return false;};
  const identity=row=>row?.[UI.model.identity];
  const rowLabel=row=>String(row?.[config().fields.name]??identity(row)??'');
  function locate(target,rows){
    const data=target?.dataset||{},nodeKey=data.treeNodeId??(target?.recordId?target.id:undefined),recordId=data.recordId||data.id;
    if(recordId){
      const row=rows.find(item=>item.id===recordId);
      if(nodeKey!==undefined&&row&&identity(row)!==nodeKey)throw Error('节点与记录标识不一致，请重新选择');
      return row||null;
    }
    const key=nodeKey??(target&&!target.dataset?target.id:undefined)??root()?.treeState?.selected??UI.model.treeSelected;
    return rows.find(row=>identity(row)===key)||null;
  }
  function requireContext(action,target,rows){
    const row=locate(target,rows),explicit=target?.dataset?.treeNodeId!=null||target?.dataset?.recordId!=null||target?.dataset?.id!=null;
    const selected=root()?.treeState?.selected??UI.model.treeSelected;
    if(!row&&(explicit||selected||!['create-sibling','create-child'].includes(action)))throw Error('当前节点已删除或尚未选择，请重新选择');
    if(row){
      const check=['edit','delete','toggle-status'].includes(action)?UI.guardBusinessEdit:UI.guardBusinessRecord;
      if(typeof check!=='function'||!check(row.id))return false;
    }
    return row;
  }
  function logsFor(row){
    if(row?.[metadata]===undefined||row?.[metadata]===null||row?.[metadata]==='')return [];
    let logs;try{logs=JSON.parse(row[metadata]);}catch{throw Error('操作日志格式无效，未执行写入');}
    if(!Array.isArray(logs)||logs.some(log=>!log||log.recordId!==row.id||!['id','time','actorId','actorName','content'].every(key=>typeof log[key]==='string')))throw Error('操作日志内容无效，未执行写入');
    return copy(logs);
  }
  function appendLog(row,content,creating){
    if(!declared('view-log'))return;
    const actor=config().actor;
    if(!actor||typeof actor.id!=='string'||!actor.id.trim()||typeof actor.name!=='string'||!actor.name.trim())throw Error('未提供实际操作人，不能写入操作日志');
    const logs=creating?[]:logsFor(row);
    logs.unshift({id:internalId(),recordId:row.id,time:new Date().toISOString(),actorId:actor.id,actorName:actor.name,content});
    row[metadata]=JSON.stringify(logs);
  }
  function validateRows(rows){
    const c=config(),f=c.fields,byKey=new Map(),internal=new Set();
    for(const row of rows){
      const key=identity(row);
      if(typeof row.id!=='string'||!row.id.trim()||internal.has(row.id))throw Error('内部行标识为空或重复');
      if(typeof key!=='string'||!key.trim()||key===c.rootValue||byKey.has(key))throw Error('业务标识为空、重复或与根值冲突');
      if(typeof row[f.name]!=='string'||!row[f.name].trim())throw Error('节点名称不能为空');
      if(f.order&&row[f.order]!==undefined&&row[f.order]!==''&&!Number.isSafeInteger(row[f.order]))throw Error('节点排序必须是有效整数');
      internal.add(row.id);byKey.set(key,row);
    }
    for(const row of rows){
      const seen=new Set([identity(row)]);let parent=row[f.parent];
      while(parent!==c.rootValue){
        if(seen.has(parent))throw Error('上级节点不能是自身或下级');
        const next=byKey.get(parent);if(!next)throw Error('上级节点不存在，请重新选择');
        seen.add(parent);parent=next[f.parent];
      }
    }
    return byKey;
  }
  function project(rows){
    validateRows(rows);
    const c=config(),f=c.fields,nodes=new Map(),roots=[];
    for(const row of rows){
      const tags=(c.tags||[]).flatMap(tag=>{
        const option=(tag.values||[]).find(item=>item.value===row[tag.field]);
        return option?[{label:option.label,...(option.color?{color:option.color}:{})}]:[];
      });
      nodes.set(identity(row),{id:identity(row),recordId:row.id,label:String(row[f.name]),...(f.code?{code:String(row[f.code]??'')}:{}),...(tags.length?{tags}:{}),children:[]});
    }
    const ordered=f.order?rows.map((row,index)=>({row,index})).sort((a,b)=>(Number(a.row[f.order])||0)-(Number(b.row[f.order])||0)||a.index-b.index).map(item=>item.row):rows;
    for(const row of ordered)(row[f.parent]===c.rootValue?roots:nodes.get(row[f.parent]).children).push(nodes.get(identity(row)));
    return roots;
  }
  function actionLabel(action,node){
    const key=typeof action==='string'?action:action.key,spec=definition(key)||action;
    if(key!=='toggle-status')return spec?.label||labels[key]||key;
    const row=locate(node,UI.records||[]),f=config()?.fields;
    return row&&f?.status&&row[f.status]===config().disabledValue?(spec?.enableLabel||'启用'):(spec?.label||'停用');
  }
  function actionState(action,node){
    const key=typeof action==='string'?action:action.key;
    if(!declared(key))return {disabled:true,reason:'该动作未在当前页面与树中同时声明'};
    if(UI.businessStartupFailed)return {disabled:true,reason:UI.businessStartupError||'业务数据不可用'};
    if(activeDialog||UI.businessBusy)return {disabled:true,reason:'请先完成当前操作'};
    let row;try{row=locate(node,UI.records||[]);}catch(problem){return {disabled:true,reason:problem.message};}
    if(!row&&!['create-sibling','create-child'].includes(key))return {disabled:true,reason:'请先选择节点'};
    if(row&&['edit','delete','toggle-status'].includes(key)){
      const reason=UI.businessEditBlockReason?.(row);if(reason)return {disabled:true,reason};
    }
    return {disabled:false,reason:''};
  }
  function updateButtons(){
    document.querySelectorAll('[data-tree-action-key]').forEach(button=>{
      const key=button.dataset.treeActionKey,state=actionState(key,button);
      button.disabled=state.disabled;button.setAttribute('aria-disabled',String(state.disabled));
      if(state.disabled){button.dataset.actionUnavailable=state.reason;button.title=state.reason;}
      else{delete button.dataset.actionUnavailable;button.removeAttribute('title');}
      if(key==='toggle-status')button.textContent=actionLabel(key,button);
    });
  }
  function focusable(node){
    if(!node?.isConnected||typeof node.focus!=='function'||node.disabled||node.getAttribute?.('aria-disabled')==='true'||node.closest?.('[inert],[hidden]')||!node.getClientRects?.().length)return false;
    const popover=node.closest?.('[popover]');if(popover&&!popover.matches(':popover-open'))return false;
    for(let parent=node;parent;parent=parent.parentElement){
      const style=window.getComputedStyle?.(parent);if(style&&(style.display==='none'||['hidden','collapse'].includes(style.visibility)||style.opacity==='0'))return false;
    }
    return true;
  }
  function logicalOpener(target,action,source){
    const data=target?.dataset||{},surface=data.treeNodeId!=null?'node':data.id!=null||data.nativeRowOperation||data.rowAction?'row':'toolbar';
    const key=data.treeNodeId??identity(source),recordId=data.recordId||data.id||source?.id;
    const menuTrigger=target?.closest?.('[data-ui="dropdown"]')?.querySelector('[data-action="dropdown"]')||target?.closest?.('[data-native-row-menu]')?.querySelector('[data-native-menu-trigger]');
    const quote=value=>CSS.escape(String(value)),toolbar=()=>document.querySelector('[data-ui="api-toolbar"] [data-tree-action-key="'+quote(action)+'"]');
    return ()=>{
      const candidates=[],add=value=>{if(value)candidates.push(value);};
      const node=key!=null?root()?.querySelector('[data-action="source-tree-select"][data-key="'+quote(key)+'"]'):null,nodeRow=node?.closest('.bip-tree-row');
      if(surface==='toolbar'){add(target);add(toolbar());add(menuTrigger);}
      else if(surface==='row'){
        if(!target?.closest?.('[popover]'))add(target);
        const row=recordId?document.querySelector('tr[data-row="'+quote(recordId)+'"]'):null;
        row?.querySelectorAll('[data-native-row-operation="'+quote(action)+'"],[data-row-action="'+quote(action)+'"]').forEach(add);
        row?.querySelectorAll('[data-native-menu-trigger]').forEach(add);
        add(menuTrigger);add(node);
      }else{
        add(menuTrigger);
        const item=nodeRow?.querySelector('[data-tree-action-key="'+quote(action)+'"]');
        add(item?.closest('[data-ui="dropdown"]')?.querySelector('[data-action="dropdown"]'));add(node);
      }
      const selected=root()?.treeState?.selected??UI.model.treeSelected;
      if(selected)add(root()?.querySelector('[data-action="source-tree-select"][data-key="'+quote(selected)+'"]'));
      add(toolbar());document.querySelectorAll('[data-ui="api-toolbar"] [data-tree-action-key]').forEach(add);
      return candidates.find(focusable)||null;
    };
  }
  function finishDialog(dialog,returnFocus){
    if(activeDialog===dialog)activeDialog=null;updateButtons();
    const current=document.activeElement,lost=!current||current===document.body||current===document.documentElement||!current.isConnected||dialog.contains?.(current);
    if(lost&&!document.querySelector('dialog[open]'))returnFocus()?.focus({preventScroll:true});
  }
  function setSelection(key){
    UI.model.treeSelected=key;
    if(root()?.treeState)root().treeState.selected=key;
    UI.write('tree-selection:'+UI.model.key,key);
  }
  function refresh(){
    if(!config())return;
    const nodes=project(UI.records||[]),tree=root();
    UI.model.businessTree.nodes=nodes;
    if(tree?.setTreeNodes)tree.setTreeNodes(nodes);
    const selected=tree?.treeState?.selected??UI.model.treeSelected;
    UI.model.treeSelected=(UI.records||[]).some(row=>identity(row)===selected)?selected:'';
    updateButtons();
  }
  function afterWrite(row,selection){
    UI.current=copy(row||{id:'',details:{}});UI.original=copy(UI.current);
    setSelection(selection||'');refresh();
    const tree=root();if(tree)UI.emit(tree,'ui:tree',{key:tree.treeState.selected});
    UI.tables.forEach(table=>table.render());UI.refreshNativeList?.();
  }
  function usesCreateOrder(){
    const rule=config().createOrder;if(!rule)return false;
    if(rule.mode!=='sibling-max-plus-one'||typeof rule.sourceQuote!=='string'||!rule.sourceQuote.trim())throw Error('新增排序规则未明确声明');
    return true;
  }
  function defaultOrder(rows,parent){
    const key=config().fields.order;if(!key)return undefined;
    const values=rows.filter(row=>row[config().fields.parent]===parent).map(row=>row[key]);
    if(values.some(value=>!Number.isSafeInteger(value)))throw Error('已有同级排序无效，不能计算新增排序');
    const value=Math.max(0,...values)+1;if(!Number.isSafeInteger(value))throw Error('新增排序超出有效整数范围');return value;
  }
  function initialValues(action,source,rows,spec){
    const c=config(),f=c.fields,creating=creators.has(action);
    if(!creating)return copy(source);
    const initial=copy(UI.model.recordDefaults||{});
    if(action==='copy'){
      if(!c.copy||typeof c.copy.sourceQuote!=='string'||!c.copy.sourceQuote.trim())throw Error('复制规则未声明，未生成替代规则');
      for(const field of spec.fields)if(!field.readonly&&!field.disabled&&source[field.key]!==undefined)initial[field.key]=copy(source[field.key]);
      if(typeof c.copy.nameSuffix!=='string')throw Error('复制名称规则未声明');
      initial[f.name]=String(source[f.name])+c.copy.nameSuffix;
      if(f.code){
        if(c.copy.code!=='increment-suffix')throw Error('复制编码规则未声明');
        const match=/^(.*?)(\d+)$/u.exec(String(source[f.code]??''));
        if(!match)throw Error('来源编码没有可递增的数字后缀');
        initial[f.code]=match[1]+String(BigInt(match[2])+1n).padStart(match[2].length,'0');
      }
      if(f.order){
        if(!Number.isSafeInteger(c.copy.orderOffset)||!Number.isSafeInteger(source[f.order]))throw Error('复制排序规则或来源排序无效');
        initial[f.order]=source[f.order]+c.copy.orderOffset;
      }
      if(UI.model.identity!==f.code)delete initial[UI.model.identity];
    }
    const parent=source?(action==='create-child'?identity(source):source[f.parent]):c.rootValue;
    initial[f.parent]=parent;
    if(f.order&&action!=='copy'&&usesCreateOrder())initial[f.order]=defaultOrder(rows,parent);
    delete initial.id;delete initial[metadata];delete initial[UI.recordCreationKey()];
    return initial;
  }
  function parentOptions(rows,source,action,spec){
    const c=config(),f=c.fields,blocked=new Set();
    if(action==='edit'&&source){
      blocked.add(identity(source));let changed=true;
      while(changed){changed=false;for(const row of rows)if(blocked.has(row[f.parent])&&!blocked.has(identity(row))){blocked.add(identity(row));changed=true;}}
    }
    const field=spec.fields.find(item=>item.key===f.parent),rootOption=(field?.options||[]).find(item=>UI.optionValue(item)===c.rootValue);
    return [rootOption?copy(rootOption):{value:c.rootValue,label:String(c.rootValue)},...rows.filter(row=>!blocked.has(identity(row))).map(row=>({value:identity(row),label:rowLabel(row),...(f.code?{code:String(row[f.code]??'')}: {})}))];
  }
  function validateCandidate(candidate,original,creating,spec,initial,rows){
    for(const field of spec.fields){
      if((field.readonly||field.disabled)&&!UI.sameBusinessRecord(candidate[field.key],initial[field.key]))throw Error(field.label+'不可修改');
    }
    const issues=UI.validateFields(spec.fields,candidate);if(Object.keys(issues).length)throw Error(Object.values(issues)[0]);
    if(!creating&&identity(candidate)!==identity(original))throw Error('树节点业务标识不能在编辑时改变');
    if(!creating&&UI.model.businessKeyPolicy&&candidate[UI.model.businessKeyPolicy.field]!==original[UI.model.businessKeyPolicy.field])throw Error('编辑时不允许修改业务编码');
    if(typeof UI.validateBusinessCandidate==='function')UI.validateBusinessCandidate(candidate,{original:original||{},creating});
    else if(UI.model.foreignEditBindings?.length)throw Error('关联字段校验不可用，未写入记录');
    UI.experimentalApplyFormulas?.(candidate,false);
    validateRows(creating?[candidate,...rows]:rows.map(row=>row.id===candidate.id?candidate:row));
  }
  function openForm(action,target,source,rows){
    const spec=(UI.model.businessDialogs||[]).find(item=>item.trigger?.scope==='tree'&&item.trigger.action===action);
    if(!spec)throw Error('未声明该树动作的标准业务弹窗');
    const creating=creators.has(action);
    if(spec.submit?.action!==(creating?'create':'update'))throw Error('树动作与弹窗保存类型不一致');
    const original=source?copy(source):null,initial=initialValues(action,source,rows,spec),viewFields=copy(spec.fields);
    const parent=viewFields.find(field=>field.key===config().fields.parent);
    if(parent&&(parent.type==='select'||parent.control==='reference'))parent.options=parentOptions(rows,source,action,spec);
    const view={key:spec.key,title:spec.title,fields:viewFields,layout:copy(spec.layout),...(spec.inlineAlerts?{inlineAlerts:copy(spec.inlineAlerts)}:{}),...(spec.appearance?{appearance:copy(spec.appearance),appearanceSource:spec.appearance.sourceQuote||''}:{})};
    const values=Object.fromEntries(viewFields.filter(field=>initial[field.key]!==undefined).map(field=>[field.key,copy(initial[field.key])]));
    const recordId=creating?internalId():source.id,returnFocus=logicalOpener(target,action,original);
    let dialog,saving=false,active=true;
    const commit=next=>{
      if(!active||!dialog?.open)return false;
      const latest=UI.latestBusinessRows(),current=original?latest.find(row=>row.id===original.id):null;
      if(original&&!UI.sameBusinessRecord(current,original))throw Error('来源节点已更新或删除，请取消后重新打开');
      if(original){const guard=action==='edit'?UI.guardBusinessEdit:UI.guardBusinessRecord;if(!guard(original.id))return false;}
      if(creating&&latest.some(row=>row.id===recordId))throw Error('内部行标识冲突，请重新新增');
      const fields=new Set(viewFields.map(field=>field.key));
      if(Object.keys(next).some(key=>!fields.has(key)))throw Error('弹窗提交了未声明字段');
      const candidate=creating?{...copy(initial),id:recordId,details:copy(UI.data.emptyDetails||UI.data.defaultDetails||{}),...copy(next)}:{...copy(current),...copy(next)};
      if(creating&&action!=='copy'&&config().fields.order&&usesCreateOrder()&&candidate[config().fields.order]===initial[config().fields.order]&&defaultOrder(latest,candidate[config().fields.parent])!==initial[config().fields.order])throw Error('同级排序已更新，请重新打开后确认');
      validateCandidate(candidate,current,creating,{...spec,fields:viewFields},initial,latest);
      if(creating)candidate[UI.recordCreationKey()]=new Date().toISOString();
      appendLog(candidate,actionLabel(action,source?{id:identity(source),recordId:source.id}:null),creating);
      UI.writeBusinessRows(creating?[candidate,...latest]:latest.map(row=>row.id===candidate.id?candidate:row));
      afterWrite(candidate,identity(candidate));UI.message('保存成功','success');return true;
    };
    // The shared close listener runs before this action unlocks its opener.
    // Resolve fallback focus only in finishDialog after activeDialog is cleared.
    dialog=UI.openBusinessDialog(view,{values,returnFocus:()=>activeDialog===dialog?null:returnFocus(),onConfirm(body,next){
      if(saving)return false;saving=true;
      try{
        const pending=UI.withBusinessWrite(()=>commit(next));
        if(pending&&typeof pending.then==='function'){
          pending.then(ok=>{if(ok===true&&dialog.open)dialog.close('confirm');}).catch(error).finally(()=>{saving=false;});return false;
        }
        saving=false;return pending===true;
      }catch(problem){saving=false;return error(problem);}
    }});
    activeDialog=dialog;updateButtons();
    dialog.addEventListener('close',()=>{active=false;finishDialog(dialog,returnFocus);},{once:true});
    return true;
  }
  function remove(target,source){
    const original=copy(source),returnFocus=logicalOpener(target,'delete',source);let dialog,saving=false;
    returnFocus()?.focus({preventScroll:true});
    dialog=UI.confirm('删除确认','确认删除“'+rowLabel(source)+'”？删除后不可恢复。',()=>{
      if(saving)return false;saving=true;
      const commit=()=>{
        const rows=UI.latestBusinessRows(),current=rows.find(row=>row.id===original.id);
        if(!UI.sameBusinessRecord(current,original))throw Error('该节点已更新或删除，请重新选择');
        if(!UI.guardBusinessEdit(current.id))return false;
        if(rows.some(row=>row[config().fields.parent]===identity(current)))throw Error('当前节点仍有下级，不能留下无上级节点');
        const next=rows.filter(row=>row.id!==current.id),parent=next.find(row=>identity(row)===current[config().fields.parent]);
        validateRows(next);UI.writeBusinessRows(next);afterWrite(parent,identity(parent));UI.message('删除成功','success');return true;
      };
      try{
        const pending=UI.withBusinessWrite(commit);
        if(pending&&typeof pending.then==='function'){pending.then(ok=>{if(ok===true&&dialog.open)dialog.close('confirm');}).catch(error).finally(()=>{saving=false;});return false;}
        saving=false;return pending===true;
      }catch(problem){saving=false;return error(problem);}
    });
    activeDialog=dialog;updateButtons();
    const confirm=dialog.querySelector('.bip-primary');if(confirm)confirm.textContent='删除';
    dialog.addEventListener('close',()=>finishDialog(dialog,returnFocus),{once:true});
    return true;
  }
  function toggle(source){
    const original=copy(source),c=config(),field=c.fields.status;
    if(!field||![c.enabledValue,c.disabledValue].includes(source[field]))throw Error('启用状态或状态映射无效');
    return UI.withBusinessWrite(()=>{
      const rows=UI.latestBusinessRows(),current=rows.find(row=>row.id===original.id);
      if(!UI.sameBusinessRecord(current,original))throw Error('该节点已更新或删除，请重新选择');
      if(!UI.guardBusinessEdit(current.id))return false;
      const next=copy(current),label=actionLabel('toggle-status',{id:identity(current),recordId:current.id});
      next[field]=current[field]===c.disabledValue?c.enabledValue:c.disabledValue;
      appendLog(next,label,false);UI.writeBusinessRows(rows.map(row=>row.id===next.id?next:row));afterWrite(next,identity(next));UI.message(label+'成功','success');return true;
    });
  }
  function viewLogs(target,source){
    const returnFocus=logicalOpener(target,'view-log',source),logs=logsFor(source),rows=UI.latestBusinessRows(),parts=[],seen=new Set();let cursor=source;
    while(cursor&&!seen.has(cursor.id)){seen.add(cursor.id);parts.unshift(rowLabel(cursor));cursor=rows.find(row=>identity(row)===cursor[config().fields.parent]);}
    const dialog=document.createElement('dialog');dialog.className='bip-tree-record-log bip-tree-node-log';dialog.setAttribute('aria-label','操作日志');
    dialog.innerHTML='<header class="bip-draft-header"><h2>操作日志</h2><button type="button" class="bip-draft-close" aria-label="关闭" data-log-close>'+UI.standardIcon('close')+'</button></header><div class="bip-tree-record-log-body"><p data-log-path></p><table class="bip-draft-table"><thead><tr><th>序号</th><th>操作时间</th><th>操作人</th><th>操作内容</th></tr></thead><tbody data-log-rows></tbody></table><p data-log-empty hidden>暂无操作日志</p><nav class="bip-draft-pagination" aria-label="日志分页"><span data-log-total></span><button type="button" data-log-prev aria-label="上一页">上一页</button><span data-log-page></span><button type="button" data-log-next aria-label="下一页">下一页</button></nav></div><footer class="bip-draft-footer"><button type="button" class="bip-button" data-log-close>关闭</button></footer>';
    dialog.querySelector('[data-log-path]').textContent=parts.join(' / ');let page=1;const size=10,total=Math.max(1,Math.ceil(logs.length/size));
    const render=()=>{
      dialog.querySelector('[data-log-rows]').innerHTML=logs.slice((page-1)*size,page*size).map((log,index)=>'<tr><td>'+((page-1)*size+index+1)+'</td><td>'+UI.escape(log.time)+'</td><td>'+UI.escape(log.actorName)+'</td><td>'+UI.escape(log.content)+'</td></tr>').join('');
      dialog.querySelector('[data-log-empty]').hidden=logs.length>0;dialog.querySelector('[data-log-total]').textContent='共 '+logs.length+' 条';dialog.querySelector('[data-log-page]').textContent=page+' / '+total;dialog.querySelector('[data-log-prev]').disabled=page===1;dialog.querySelector('[data-log-next]').disabled=page===total;
    };
    dialog.querySelectorAll('[data-log-close]').forEach(button=>button.addEventListener('click',()=>dialog.close()));
    dialog.querySelector('[data-log-prev]').addEventListener('click',()=>{if(page>1){page--;render();}});
    dialog.querySelector('[data-log-next]').addEventListener('click',()=>{if(page<total){page++;render();}});
    dialog.addEventListener('close',()=>{dialog.remove();finishDialog(dialog,returnFocus);},{once:true});
    document.body.append(dialog);render();dialog.showModal();UI.placeDialog(dialog,{center:true});return true;
  }
  function execute(action,target){
    try{
      if(!declared(action))throw Error('该动作未在当前页面与树中同时声明');
      if(activeDialog||UI.businessBusy)throw Error('请先完成当前操作');
      const rows=UI.latestBusinessRows();validateRows(rows);
      const source=requireContext(action,target,rows);if(source===false)return false;
      if(creators.has(action)||action==='edit')return openForm(action,target,source,rows);
      if(action==='delete')return remove(target,source);
      if(action==='view-log')return viewLogs(target,source);
      if(action==='toggle-status'){
        let pending;try{pending=toggle(source);}catch(problem){updateButtons();throw problem;}
        if(pending&&typeof pending.then==='function')return pending.catch(error).finally(updateButtons);
        updateButtons();return pending;
      }
      throw Error('树动作未实现');
    }catch(problem){return error(problem);}
  }
  function init(){
    if(!config())return false;
    if(!UI.model.businessProduction||UI.model.kind!=='tree-list')throw Error('节点维护仅属于标准左树右表业务页');
    UI.model.businessTree.nodes=project(UI.records||[]);
    const valid=new Set((UI.records||[]).map(identity));
    if(!valid.has(UI.model.treeSelected))UI.model.treeSelected='';
    if(initialized)return true;initialized=true;
    return true;
  }
  UI.treeNodeActions={init,refresh,execute,actionLabel,actionState,refreshActionState:updateButtons};
  UI.on('tree-node-action',(target,event)=>{event?.preventDefault();event?.stopPropagation();return execute(target.dataset.treeActionKey,target);});
  UI.on('tree-toolbar-action',(target,event)=>{event?.preventDefault();event?.stopPropagation();return execute(target.dataset.treeActionKey,target);});
})(window.DeliveryUI);
