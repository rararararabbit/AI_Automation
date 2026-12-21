// Native tree + record maintenance. Field roles come from the reviewed instance.
(function (UI) {
  'use strict';
  const copy = value => JSON.parse(JSON.stringify(value));
  const config = () => UI.model.treeRecord;
  const fields = () => config().fields;
  const label = key => config().labels?.[key] || ({createSibling:'新增同级',createChild:'新增下级',edit:'编辑',copy:'复制',delete:'删除',enable:'启用',disable:'停用',logs:'查看日志'})[key];
  const now = () => { const d=new Date(),p=n=>String(n).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  const newId = () => 'r'+Date.now().toString(36)+Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,'0')).join('');
  const metadata = 'prototypeOperationLog';
  let selectedId = null, fieldState;
  function selected(verb) {
    const row = UI.latestBusinessRows().find(row => row.id === selectedId);
    if (!row) { UI.message(`请选择要${verb}的${config().entityLabel}`, 'warning'); return null; }
    return row;
  }
  function leave(task) { if (UI.editing && UI.dirty) UI.confirm('放弃未保存修改', '当前修改尚未保存，确定放弃并继续？', task); else task(); }
  function stamp(row, creating) {
    const f=fields(),time=now(),actor=config().actor;if(f.id)row[f.id]=row.id;
    if(creating){if(f.createdBy)row[f.createdBy]=actor.id;if(f.createdAt)row[f.createdAt]=time;}
    if(f.modifiedBy)row[f.modifiedBy]=actor.id;if(f.modifiedAt)row[f.modifiedAt]=time;
  }
  function prepareNewRow(row) {
    const f=fields();if(f.id)row[f.id]=row.id;
    // Audit values belong to a saved record, not an unsaved create/copy draft.
    for(const key of [f.createdBy,f.createdAt,f.modifiedBy,f.modifiedAt].filter(Boolean))row[key]='';
  }
  function logsFor(row) {
    if (!row) return [];
    if (!row[metadata]) return copy((config().logs || []).filter(log => log.recordId === row.id));
    let logs;try{logs=JSON.parse(row[metadata]);}catch{throw Error('操作日志数据损坏，未执行修改');}
    if(!Array.isArray(logs)||logs.some(log=>!log||log.recordId!==row.id||!['id','time','actorId','actorName','content'].every(key=>typeof log[key]==='string')))throw Error('操作日志数据无效，未执行修改');
    return logs;
  }
  function withLog(row, content, creating=false) {
    const actor=config().actor,logs=creating?[]:logsFor(row);
    logs.unshift({id:newId(),recordId:row.id,time:now(),actorId:actor.id,actorName:actor.name,content});
    row[metadata]=JSON.stringify(logs);return row;
  }
  function parentOptions(rows) {
    const f=fields(),nodes=new Map(rows.map(row=>[row.id,{value:row.id,label:String(row[f.name]),children:[]}])) ,roots=[];
    for(const row of rows){const parent=row[f.parent];(parent===config().rootValue?roots:nodes.get(parent)?.children||roots).push(nodes.get(row.id));}
    return [{value:config().rootValue,label:config().rootLabel,children:roots}];
  }
  function prepareFields() {
    if(!config())return;
    const f=fields(),all=UI.model.groups.flatMap(group=>group.fields),parents=parentOptions(UI.records);
    for(const field of all){const original=fieldState.get(field.key);field.readonly=original.readonly||(!UI.businessCreating&&config().editableFields&&!config().editableFields.includes(field.key));
      if(field.key===f.parent)field.options=parents;
      if([f.createdBy,f.modifiedBy].includes(field.key)){const options=copy(original.options||[]);if(!options.some(option=>UI.optionValue(option)===config().actor.id))options.push({value:config().actor.id,label:config().actor.name});field.options=options;}
    }
  }
  function announce() {
    if(window.parent!==window)window.parent.postMessage({type:'delivery:tree-record-snapshot',records:UI.records,selectedId,view:{page:UI.model.key,url:location.href,recordId:UI.current?.id||null,creating:!!UI.businessCreating}},'*');
  }
  function refresh() {
    const row=UI.records.find(row=>row.id===selectedId),f=fields();
    document.querySelectorAll('[data-record-title]').forEach(node=>node.textContent=row?String(row[f.name]):UI.model.title);
    document.querySelectorAll('[data-record-code]').forEach(node=>{node.textContent=row?String(row[f.code]):'';node.hidden=!row;});
    document.querySelectorAll('[data-record-status]').forEach(node=>{node.hidden=!row;});
    const toggle=document.querySelector('[data-action="record-toggle-status"]');if(toggle)toggle.textContent=row?.[f.status]===config().disabledValue?label('enable'):label('disable');
    const empty=document.querySelector('[data-tree-record-empty]');if(empty)empty.hidden=!!row||UI.businessCreating;
    const form=document.getElementById('main-form');if(form)form.hidden=!row&&!UI.businessCreating;
    document.querySelectorAll('[data-tree-record-action]').forEach(button=>{
      button.dataset.editing=String(UI.editing);
      button.disabled=!!UI.businessStartupFailed||(!row&&!['record-create-sibling','record-create-child'].includes(button.dataset.action));
      button.setAttribute('aria-label',button.textContent.trim());
      if(button.disabled){
        button.setAttribute('aria-disabled','true');button.dataset.actionUnavailable=UI.businessStartupFailed?UI.businessStartupError:`请先选择${config().entityLabel}`;button.title=button.dataset.actionUnavailable;
      }else{
        button.removeAttribute('aria-disabled');button.removeAttribute('data-action-unavailable');button.removeAttribute('title');
      }
    });
    document.querySelectorAll('[data-ui="assistant"]').forEach(node=>{node.hidden=true;});
    const auditKeys=[f.createdBy,f.createdAt,f.modifiedBy,f.modifiedAt].filter(Boolean);
    for(const group of UI.model.groups){const section=[...document.querySelectorAll('#main-form section')][UI.model.groups.indexOf(group)],grid=section?.querySelector('.yd-form-grid');if(!grid||group.columns!=null)continue;if(group.fields.every(field=>auditKeys.includes(field.key)))grid.style.gridTemplateColumns=`repeat(${Math.min(4,group.fields.length)},minmax(0,1fr))`;if(group.fields.length===1&&group.fields[0].key===f.remark)grid.style.gridTemplateColumns='minmax(0,1fr)';}
    announce();
  }
  function start(row, mode) {
    UI.current=copy(row);UI.original=copy(row);UI.editIntent={mode,id:mode==='copy'?selectedId:mode==='edit'?row.id:'',returnPage:''};UI.businessCreating=mode!=='edit';UI.editing=true;UI.dirty=false;UI.refresh();
  }
  function create(kind) {
    leave(()=>{const f=fields(),rows=UI.latestBusinessRows(),source=rows.find(row=>row.id===selectedId),parent=source?(kind==='child'?source.id:source[f.parent]):config().rootValue;
      const siblings=rows.filter(row=>row[f.parent]===parent),order=source?Math.max(0,...siblings.map(row=>Number(row[f.order])||0))+1:1;
      const row={...copy(UI.model.recordDefaults||{}),id:newId(),details:{},[f.parent]:parent,[f.order]:order,[f.status]:config().enabledValue,[f.code]:'',[f.name]:''};if(f.remark)row[f.remark]='';prepareNewRow(row);start(row,'create');UI.treeRecord.pendingOperation=kind==='child'?label('createChild'):label('createSibling');
    });
  }
  function edit() { const row=selected('编辑');if(row)leave(()=>start(row,'edit')); }
  function duplicate() {
    const row=selected('复制');if(!row)return;
    leave(()=>{const f=fields(),next=copy(row),match=String(row[f.code]).match(/^(.*?)(\d+)$/);
      next.id=newId();delete next[metadata];delete next[UI.recordCreationKey()];next[f.order]=Number(row[f.order])+1;next[f.name]=String(row[f.name])+'1';
      next[f.code]=match?match[1]+String(BigInt(match[2])+1n).padStart(match[2].length,'0'):String(row[f.code])+'1';prepareNewRow(next);start(next,'copy');UI.treeRecord.pendingOperation=label('copy');
    });
  }
  function validate(row, rows) {
    const f=fields(),c=config(),all=UI.model.groups.flatMap(group=>group.fields);
    // Audit options translate identities; they are not a complete user directory.
    const auditIds=new Set([f.createdBy,f.modifiedBy].filter(Boolean));
    const errors=UI.validateFields(all.map(field=>auditIds.has(field.key)&&field.readonly?{...field,options:undefined}:field),row);
    if(Object.keys(errors).length)throw Error(Object.values(errors)[0]);
    if(!Number.isSafeInteger(row[f.order]))throw Error('排序须为有效整数');
    if(![c.enabledValue,c.disabledValue].includes(row[f.status]))throw Error('请选择有效的启用状态');
    if(row[f.parent]!==c.rootValue&&!rows.some(item=>item.id===row[f.parent]))throw Error('上级记录不存在，请重新选择');
    let parent=row[f.parent];const seen=new Set([row.id]);while(parent!==c.rootValue){if(seen.has(parent))throw Error('上级不能是自身或下级记录');seen.add(parent);parent=rows.find(item=>item.id===parent)?.[f.parent];if(parent==null)throw Error('上级层级无效');}
    if(rows.some(item=>item.id!==row.id&&String(item[f.code]).trim()===String(row[f.code]).trim()))throw Error((all.find(field=>field.key===f.code)?.label||'业务编码')+'重复，请调整后保存');
    for(const[key,rule]of Object.entries(c.fieldRules||{})){const value=row[key],caption=all.find(field=>field.key===key)?.label||key;if(rule.required&&(value==null||String(value).trim()===''))throw Error(caption+'不能为空');if(rule.maxLength!=null&&String(value??'').length>rule.maxLength)throw Error(caption+'不能超过'+rule.maxLength+'个字符');if(rule.integer&&value!==''&&value!=null&&!Number.isSafeInteger(value))throw Error(caption+'须为有效整数');}
  }
  function save() {
    if(!UI.editing)return UI.message('请先进入编辑或新增状态','warning');
    const values=UI.forms.get('main-form')?.validate();if(!values)return false;
    return UI.withBusinessWrite(()=>{const rows=UI.latestBusinessRows(),creating=UI.businessCreating,current=rows.find(row=>row.id===UI.current.id);
      if(!creating&&!UI.sameBusinessRecord(current,UI.original))throw Error('记录已在其他页面更新或删除，未覆盖最新数据');
      if(creating&&current)throw Error('新记录标识冲突，请重新新增');
      const row={...copy(UI.current),...values};const f=fields();
      if(!creating){for(const role of ['createdBy','createdAt'])if(f[role])row[f[role]]=current[f[role]];if(config().editableFields)for(const field of UI.model.groups.flatMap(group=>group.fields))if(!config().editableFields.includes(field.key))row[field.key]=current[field.key];}
      stamp(row,creating);validate(row,rows);withLog(row,creating?UI.treeRecord.pendingOperation||'新增':'编辑',creating);
      if(creating)row[UI.recordCreationKey()]=new Date().toISOString();
      UI.writeBusinessRows(creating?[row,...rows]:rows.map(item=>item.id===row.id?row:item));selectedId=row.id;UI.current=copy(row);UI.original=copy(row);UI.businessCreating=false;UI.editing=false;UI.dirty=false;UI.refresh();UI.message('保存成功','success');UI.emit(document,'ui:tree-record-operation',{operation:creating?'create':'edit',recordId:row.id});return true;
    });
  }
  function cancel() { leave(()=>{UI.records=UI.latestBusinessRows();const row=UI.records.find(row=>row.id===selectedId);UI.current=copy(row||{id:'',details:{}});UI.original=copy(UI.current);UI.businessCreating=false;UI.editing=false;UI.dirty=false;UI.refresh();}); }
  function remove() {
    const row=selected('删除');if(!row)return;
    leave(()=>{const dialog=UI.confirm('删除确认',`确认删除${config().entityLabel}“${row[fields().name]}”吗？删除后不可恢复。`,()=>UI.withBusinessWrite(()=>{
      const rows=UI.latestBusinessRows(),current=rows.find(item=>item.id===row.id);if(!UI.sameBusinessRecord(row,current))throw Error('记录已更新或删除，请重新选择');
      if(rows.some(item=>item[fields().parent]===row.id))throw Error('当前记录存在下级，请先删除或调整下级');
      UI.writeBusinessRows(rows.filter(item=>item.id!==row.id));selectedId=null;UI.current={id:'',details:{}};UI.original=copy(UI.current);UI.editing=false;UI.businessCreating=false;UI.dirty=false;UI.refresh();UI.message('删除成功','success');UI.emit(document,'ui:tree-record-operation',{operation:'delete',recordId:row.id,simulated:true});
    }));const confirm=dialog.querySelector('[data-confirm],.yd-button-primary,.bip-primary');if(confirm)confirm.textContent='删除';});
  }
  function toggle() {
    const row=selected('停用');if(!row)return;
    leave(()=>UI.withBusinessWrite(()=>{const rows=UI.latestBusinessRows(),current=rows.find(item=>item.id===row.id);if(!UI.sameBusinessRecord(row,current))throw Error('记录已更新或删除，请重新选择');const next=copy(current),f=fields(),enabled=next[f.status]===config().disabledValue;next[f.status]=enabled?config().enabledValue:config().disabledValue;stamp(next,false);withLog(next,enabled?label('enable'):label('disable'));UI.writeBusinessRows(rows.map(item=>item.id===next.id?next:item));UI.current=copy(next);UI.original=copy(next);UI.businessCreating=false;UI.editing=false;UI.dirty=false;UI.refresh();UI.message(enabled?'启用成功':'停用成功','success');UI.emit(document,'ui:tree-record-operation',{operation:enabled?'enable':'disable',recordId:next.id});}));
  }
  function viewLogs() {
    const row=selected('查看');if(!row)return;
    const logs=logsFor(row),rows=UI.latestBusinessRows(),f=fields(),path=[],seen=new Set();let cursor=row;
    while(cursor&&!seen.has(cursor.id)){seen.add(cursor.id);path.unshift(String(cursor[f.name]));cursor=rows.find(item=>item.id===cursor[f.parent]);}
    const previous=document.activeElement,dialog=document.createElement('dialog');dialog.className='bip-tree-record-log';dialog.setAttribute('aria-label','操作日志');
    dialog.innerHTML='<header class="bip-draft-header"><h2>操作日志</h2><button type="button" class="bip-draft-close" aria-label="关闭" data-log-close>'+UI.standardIcon('close')+'</button></header><div class="bip-tree-record-log-body"><p data-log-path></p><table class="bip-draft-table"><thead><tr><th>序号</th><th>操作时间</th><th>操作人</th><th>操作内容</th></tr></thead><tbody data-log-rows></tbody></table><p data-log-empty hidden>暂无操作日志</p><nav class="bip-draft-pagination" aria-label="日志分页"><span data-log-total></span><button type="button" data-log-prev aria-label="上一页">上一页</button><span data-log-page></span><button type="button" data-log-next aria-label="下一页">下一页</button></nav></div><footer class="bip-draft-footer"><button type="button" class="bip-button" data-log-close>关闭</button></footer>';
    dialog.querySelector('[data-log-path]').textContent=config().rootLabel+' / '+path.join(' / ');let page=1;const size=config().logPageSize||10,total=Math.max(1,Math.ceil(logs.length/size));
    const render=()=>{dialog.querySelector('[data-log-rows]').innerHTML=logs.slice((page-1)*size,page*size).map((log,index)=>`<tr><td>${(page-1)*size+index+1}</td><td>${UI.escape(log.time)}</td><td>${UI.escape(log.actorName)}</td><td>${UI.escape(log.content)}</td></tr>`).join('');dialog.querySelector('[data-log-empty]').hidden=logs.length>0;dialog.querySelector('[data-log-total]').textContent='共 '+logs.length+' 条';dialog.querySelector('[data-log-page]').textContent=page+' / '+total;dialog.querySelector('[data-log-prev]').disabled=page===1;dialog.querySelector('[data-log-next]').disabled=page===total;};
    dialog.querySelectorAll('[data-log-close]').forEach(button=>button.addEventListener('click',()=>dialog.close()));dialog.querySelector('[data-log-prev]').addEventListener('click',()=>{if(page>1){page--;render();}});dialog.querySelector('[data-log-next]').addEventListener('click',()=>{if(page<total){page++;render();}});dialog.addEventListener('close',()=>{dialog.remove();previous?.focus();});document.body.append(dialog);render();UI.placeDialog(dialog,{center:true});dialog.showModal();
  }
  UI.treeRecord={create,edit,copy:duplicate,save,cancel,remove,toggle,viewLogs,prepareFields,refresh,announce,init(params){
    if(!config())return;
    fieldState=new Map(UI.model.groups.flatMap(group=>group.fields).map(field=>[field.key,{readonly:!!field.readonly,options:copy(field.options||[])}]));selectedId=params.get('id')||null;const row=UI.records.find(row=>row.id===selectedId);if(!row)selectedId=null;UI.current=copy(row||{id:'',details:{}});UI.original=copy(UI.current);UI.editIntent={mode:'edit',id:selectedId||'',returnPage:''};UI.businessCreating=false;UI.editing=false;UI.dirty=false;prepareFields();
    window.addEventListener('message',event=>{if(event.source===window.parent&&event.data?.type==='delivery:composition-connect')announce();});
  }};
})(window.DeliveryUI);
