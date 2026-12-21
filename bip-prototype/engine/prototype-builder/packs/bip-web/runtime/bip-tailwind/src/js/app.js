(function (UI) {
  'use strict';
  const copy = data => JSON.parse(JSON.stringify(data));
  const normalizeStatus = rows => rows.map(row => row.billStatus === '审批中' ? { ...row, billStatus: '审核中' } : row);
  // This metadata is written only when a new record is first saved. Existing
  // rows without a known creation time keep their relative order; edits and
  // lifecycle transitions must never manufacture or refresh creation times.
  UI.recordCreationKey = () => {
    const declaredKey=UI.recordSchemas?.[UI.model.dataset]?.creationMetadataKey||UI.data?.recordSchema?.creationMetadataKey;
    if(declaredKey)return declaredKey;
    const fields = UI.recordSchemas?.[UI.model.dataset]?.fields || UI.data?.recordSchema?.fields || (UI.model.groups || []).flatMap(group => group.fields || []);
    const claimed = new Set(fields.map(field => field.key));
    let key = 'prototypeCreatedAt', suffix = 2;
    while (claimed.has(key)) key = 'prototypeCreatedAtMeta' + suffix++;
    return key;
  };
  UI.orderBusinessRecords = rows => !UI.model?.businessProduction ? rows : rows.map((row, index) => {
    const value = row[UI.recordCreationKey()], time = typeof value === 'string' ? Date.parse(value) : NaN;
    return { row, index, time: Number.isFinite(time) ? time : -Infinity };
  }).sort((left, right) => right.time - left.time || left.index - right.index).map(item => item.row);
  function sameRecord(left,right){
    if(left===right)return true;
    if(!left||!right||typeof left!=='object'||typeof right!=='object'||Array.isArray(left)!==Array.isArray(right))return false;
    const keys=Object.keys(left);return keys.length===Object.keys(right).length&&keys.every(key=>Object.hasOwn(right,key)&&sameRecord(left[key],right[key]));
  }
  function saveLinkedSnapshot(page,record,key,value){
    if(!globalThis.crypto?.getRandomValues)throw new Error('无法安全保存关联快照，请在支持安全随机数的浏览器重试');
    const bytes=crypto.getRandomValues(new Uint8Array(16)),token=Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
    const storageKey='bip-pc-linked-snapshot:'+token;try{const encoded=JSON.stringify({namespace:UI.namespace,page,record,key,value,verified:false});sessionStorage.setItem(storageKey,encoded);if(sessionStorage.getItem(storageKey)!==encoded)throw new Error('snapshot readback failed');}catch{try{sessionStorage.removeItem(storageKey);}catch{}throw new Error('无法保存关联快照，请检查浏览器会话存储');}
    return token;
  }
  function readLinkedSnapshot(token,page){
    if(!/^[a-f0-9]{32}$/.test(token||''))throw new Error('关联快照缺失，请从列表重新打开');
    let snapshot;try{snapshot=JSON.parse(sessionStorage.getItem('bip-pc-linked-snapshot:'+token)||'null');}catch{throw new Error('无法读取关联快照，请从列表重新打开');}
    if(!snapshot||snapshot.namespace!==UI.namespace||snapshot.page!==page||typeof snapshot.key!=='string'||typeof snapshot.value!=='string')throw new Error('关联快照失效，请从列表重新打开');
    return snapshot;
  }
  function confirmLinkedSnapshot(token,snapshot,record){
    if(snapshot.verified===true){if(record.id!==snapshot.id)throw new Error('关联记录已变化，请从列表重新打开');return;}
    if(!sameRecord(snapshot.record,record))throw new Error('关联记录已变化，请从列表重新打开');
    try{sessionStorage.setItem('bip-pc-linked-snapshot:'+token,JSON.stringify({namespace:snapshot.namespace,page:snapshot.page,key:snapshot.key,value:snapshot.value,id:record.id,verified:true}));}catch{throw new Error('无法确认关联快照，请检查浏览器会话存储');}
  }
  const templateDemo=()=>!UI.model?.businessProduction && UI.templateActions?.phase();
  const hydrate = data => data.records.map(row => ({ ...data.recordDefaults, ...row, details: copy(row.details || data.defaultDetails || {}) }));
  // Local POC only: saved receipt lines are the source of received quantities.
  // Derived totals are recomputed, so editing a receipt never increments twice.
  UI.applyReceiptLinks=(dataset,records)=>{
    for(const row of records)UI.applyDetailTotal(row,dataset);
    const read=name=>(name===dataset?records:UI.readRecords(`records:${name}`,hydrate(UI.bundle.datasets[name])).records).map(row=>UI.applyDetailTotal(row,name));
    const quantity=(value,label)=>{const number=Number(value);if(value==null||String(value).trim()===''||!Number.isFinite(number)||number<0)throw new Error(label+'须为非负数');return number;};
    // Compare decimal quantities exactly: 0.1 + 0.2 must fill an order of 0.3.
    const decimal=value=>{const [digits,exponent='0']=String(value).split('e'),[integer,fraction='']=digits.split('.');return {units:BigInt(integer+fraction),scale:fraction.length-Number(exponent)};};
    const add=(a,b)=>{const scale=Math.max(a.scale,b.scale);return {units:a.units*10n**BigInt(scale-a.scale)+b.units*10n**BigInt(scale-b.scale),scale};};
    const numeric=value=>Number(String(value.units)+'e'+(-value.scale));
    for(const rule of UI.model.receiptLinks||[]){
      const orders=read(rule.orderEntity),receipts=read(rule.receiptEntity),orderMap=new Map(),totals=new Map();
      for(const order of orders){
        const key=order[rule.orderKey];if(typeof key!=='string'||!key.trim()||orderMap.has(key))throw new Error('来源采购订单编号缺失或重复');
        orderMap.set(key,order);
        for(const line of order.details?.[rule.orderDetails]||[])quantity(line[rule.orderQuantity],'订单数量');
      }
      for(const receipt of receipts){
        const order=orderMap.get(receipt[rule.receiptOrderKey]);if(!order)throw new Error('来源采购订单不存在，请重新选择');
        for(const line of receipt.details?.[rule.receiptDetails]||[]){
          const orderLine=(order.details?.[rule.orderDetails]||[]).find(item=>item.id===line[rule.receiptLineKey]);
          if(!orderLine)throw new Error('收货行 '+line.id+' 不属于所选采购订单，请修正来源订单行');
          const accepted=quantity(line[rule.acceptedQuantity],'本次合格数量');quantity(line[rule.rejectedQuantity],'本次拒收数量');
          const key=JSON.stringify([order[rule.orderKey],orderLine.id]);totals.set(key,add(totals.get(key)||decimal(0),decimal(accepted)));
        }
      }
      for(const order of orders){
        let ordered=decimal(0),received=decimal(0);
        for(const line of order.details?.[rule.orderDetails]||[]){
          const amount=quantity(line[rule.orderQuantity],'订单数量'),total=totals.get(JSON.stringify([order[rule.orderKey],line.id]))||decimal(0),remaining=add(decimal(amount),{units:-total.units,scale:total.scale});
          if(remaining.units<0n)throw new Error('合格收货累计超过订单行订购数量，请减少本次合格数量');
          line[rule.receivedQuantity]=numeric(total);line[rule.remainingQuantity]=numeric(remaining);ordered=add(ordered,decimal(amount));received=add(received,total);
        }
        const summary=rule.orderSummary||{};
        if(summary.received)order[summary.received]=numeric(received);
        if(summary.remaining)order[summary.remaining]=numeric(add(ordered,{units:-received.units,scale:received.scale}));
        if(summary.progress)order[summary.progress]=numeric(received)+' / '+numeric(ordered);
      }
      for(const receipt of receipts){
        const order=orderMap.get(receipt[rule.receiptOrderKey]);
        const summary=rule.receiptSummary||{},lines=receipt.details?.[rule.receiptDetails]||[];
        if(summary.accepted)receipt[summary.accepted]=numeric(lines.reduce((sum,line)=>add(sum,decimal(quantity(line[rule.acceptedQuantity],'本次合格数量'))),decimal(0)));
        if(summary.rejected)receipt[summary.rejected]=numeric(lines.reduce((sum,line)=>add(sum,decimal(quantity(line[rule.rejectedQuantity],'本次拒收数量'))),decimal(0)));
        for(const line of lines){
          const orderLine=order.details[rule.orderDetails].find(item=>item.id===line[rule.receiptLineKey]);
          line[rule.receiptOrderQuantity]=quantity(orderLine[rule.orderQuantity],'订单数量');
          line[rule.receivedQuantity]=orderLine[rule.receivedQuantity];line[rule.remainingQuantity]=orderLine[rule.remainingQuantity];
        }
      }
    }
    return records;
  };

  UI.canOpenListLink=(column,row)=>{
    const target=column?.linkTarget,value=row?.[column?.key];
    if(!target||!String(value??'').trim()||!UI.model.requiredActions?.includes('browse')||!target.sourceQuote?.trim())return false;
    if(target.relation==='same-record')return target.entity===UI.model.dataset&&target.page+'.html'===UI.model.routes?.detail;
    const key=row?.[target.sourceKey];
    return target.relation==='foreign-key'&&target.entity!==UI.model.dataset&&typeof key==='string'&&!!key.trim()&&!!target.sourceKey&&!!target.targetKey&&!!target.page;
  };
  function findForeignRecord(records,key,value){
    const keys=records.map(row=>row[key]);
    if(!keys.every(item=>typeof item==='string'&&item.trim())||new Set(keys).size!==keys.length)throw new Error('关联数据的唯一键缺失或重复');
    const matches=records.filter(row=>row[key]===value);
    if(matches.length!==1)throw new Error('关联记录不存在或不唯一');
    return matches[0];
  }
  UI.foreignOptions = binding => {
    const data=UI.bundle.datasets[binding.entity];
    if(!data)throw new Error('关联目标不可用');
    const records=UI.readRecords(`records:${binding.entity}`,hydrate(data)).records;
    const keys=records.map(row=>row[binding.targetKey]);
    if(!keys.every(key=>typeof key==='string'&&key.trim())||new Set(keys).size!==keys.length)throw new Error('关联数据的唯一键缺失或重复');
    return records.map(row=>{const label=row[binding.targetLabelKey];if(typeof label!=='string'||!label.trim())throw new Error('关联数据的名称缺失');return {value:row[binding.targetKey],label:`${label}（${row[binding.targetKey]}）`,foreignLabel:label};});
  };
  function validateForeignBindings(values,{original=UI.original,creating=UI.businessCreating}={}){
    for(const binding of UI.model.foreignEditBindings||[]){
      const code=values[binding.sourceKey]??'',label=values[binding.displayKey]??'';
      if(!binding.targetLabelKey){
        if(creating ? !!(code||label) : code!==(original[binding.sourceKey]??'')||label!==(original[binding.displayKey]??''))throw new Error('关联字段缺少可靠的选择配置，无法保存关联修改');
        continue;
      }
      if(!code&&!label)continue;
      if(!code&&!creating&&!(original[binding.sourceKey]??'')&&label===(original[binding.displayKey]??''))continue;
      const item=UI.foreignOptions(binding).find(option=>option.value===code);
      if(!item)throw new Error('关联记录不存在，请重新选择');
      if(item.foreignLabel!==label)throw new Error('关联名称与目标不一致，请重新选择');
    }
  }
  UI.validateBusinessCandidate=(values,context)=>validateForeignBindings(values,context);
  function readStaticRecords(fallback){const stored=UI.read(`records:${UI.model.dataset}`,fallback);return normalizeStatus(Array.isArray(stored)?stored:fallback);}
  function readBusinessRecords(){
    const result=UI.readRecords(`records:${UI.model.dataset}`,hydrate(UI.data),{requireStored:!!UI.businessStoreSeen});
    checkDetailMinimums({[UI.model.dataset]:{records:result.records}});
    UI.businessStoreSeen||=result.stored;
    let records=result.records;const targets=new Map();
    for(const binding of UI.model.foreignEditBindings||[]){
      if(!binding.targetLabelKey)continue;
      // The stable code identifies the target; its current name is a read projection.
      // Read raw target rows, so reciprocal relations never recurse or write cascades.
      records=records.map(row=>{
        const value=row[binding.sourceKey];if(value==null||value==='')return row;
        if(!targets.has(binding.entity)){
          const data=UI.bundle.datasets[binding.entity];if(!data)throw new Error('关联目标不可用');
          targets.set(binding.entity,UI.readRecords(`records:${binding.entity}`,hydrate(data)).records);
        }
        const target=findForeignRecord(targets.get(binding.entity),binding.targetKey,value),label=target[binding.targetLabelKey];
        if(typeof label!=='string'||!label.trim())throw new Error('关联数据的名称缺失');
        return {...row,[binding.displayKey]:label};
      });
    }
    for(const row of records)UI.experimentalApplyFormulas(row,true);UI.recordReadNotice?.remove();UI.recordReadNotice=null;
    return UI.orderBusinessRecords(normalizeStatus(UI.applyReceiptLinks(UI.model.dataset,records)));
  }
  function editBlockReason(row) {
    if (!row) return '当前记录已删除或不存在，请刷新后重新选择';
    const policy = UI.model.editStatePolicy;
    if (!policy || canEditState(row)) return '';
    const field = (UI.model.groups || []).flatMap(group => group.fields || []).find(item => item.key === policy.field);
    const options = field?.options || UI.model.lifecycle?.states || [];
    const label = value => UI.isEmptyValue(value) ? '空' : UI.optionLabel(options.find(option => UI.optionValue(option) === String(value)) ?? value);
    return `当前${field?.label || '单据状态'}为${label(row[policy.field])}，不能编辑；仅${policy.allowedValues.map(label).join('、')}状态可编辑`;
  }
  UI.businessEditBlockReason=editBlockReason;
  UI.guardBusinessEdit=id=>{try{const reason=editBlockReason(readBusinessRecords().find(row=>row.id===id));if(!reason)return true;UI.message(reason,'warning');}catch(error){UI.message(error.message,'warning');}return false;};
  UI.guardBusinessRecord=id=>{try{if(readBusinessRecords().some(row=>row.id===id))return true;UI.message('当前记录已删除或不存在，请刷新后重新选择','warning');}catch(error){UI.message(error.message,'warning');}return false;};
  UI.withBusinessWrite = task => {
    if(!UI.model.foreignTransaction)return task();
    if(UI.businessBusy){UI.message('正在保存，请稍候','warning');return false;}
    if(!navigator.locks?.request){UI.message('当前浏览器不支持安全并发保存，输入已保留','warning');return false;}
    UI.businessBusy=true;document.body.inert=true;document.body.setAttribute('aria-busy','true');
    return Promise.resolve().then(()=>navigator.locks.request(`bip-pc-datasets:${UI.namespace}`,async()=>{UI.businessLockHeld=true;try{return await task();}finally{UI.businessLockHeld=false;}})).catch(error=>{UI.message((error?.message||'保存失败')+'；输入已保留','warning');return false;}).finally(()=>{UI.businessBusy=false;document.body.inert=false;document.body.removeAttribute('aria-busy');});
  };
  UI.latestBusinessRows=()=>readBusinessRecords();
  UI.sameBusinessRecord=sameRecord;
  function validateIncomingMutation(previous,next){
    for(const relation of UI.model.foreignIncomingRelations||[]){
      const data=UI.bundle.datasets[relation.sourceDataset];if(!data)throw new Error('无法读取关联来源，未修改目标记录');
      const keys=next.map(row=>row[relation.targetKey]);if(!keys.every(key=>typeof key==='string'&&key.trim())||new Set(keys).size!==keys.length)throw new Error('关联目标唯一键不能为空或重复');
      const sources=UI.readRecords(`records:${relation.sourceDataset}`,hydrate(data)).records;
      for(const key of new Set(sources.map(row=>row[relation.sourceKey]).filter(value=>typeof value==='string'&&value.trim()))){
        const before=previous.filter(row=>row[relation.targetKey]===key).map(row=>row.id).sort(),after=next.filter(row=>row[relation.targetKey]===key).map(row=>row.id).sort();
        if(!sameRecord(before,after))throw new Error('关联目标仍被来源记录引用或来源关联已失效，请先解除或重新选择关联');
      }
    }
  }
  function validateBusinessKeys(rows){const p=UI.model.businessKeyPolicy;if(!p)return;const keys=rows.map(row=>row[p.field]);if(!keys.every(x=>typeof x==='string'&&x.trim())||new Set(keys.map(x=>x.trim())).size!==keys.length)throw Error('业务编码不能为空或重复');}
  UI.writeBusinessRows=rows=>{const ordered=UI.orderBusinessRecords(rows);UI.applyReceiptLinks(UI.model.dataset,ordered);validateBusinessKeys(ordered);if(UI.model.foreignIncomingRelations?.length)validateIncomingMutation(readBusinessRecords(),ordered);if(!UI.write(`records:${UI.model.dataset}`,ordered))throw new Error('无法保存数据，原记录已保留');UI.records=ordered;UI.businessStoreSeen=true;};
  window.addEventListener('beforeunload',event=>{if(UI.businessBusy){event.preventDefault();event.returnValue='';}});
  function recordReadError(error,context){UI.recordReadNotice?.remove();UI.recordReadNotice=UI.message(`${error.message}；${context}`,'warning',0);}
  function refreshBusinessRecords(){
    try{
      const records=readBusinessRecords();
      if(UI.foreignLookup&&findForeignRecord(records,UI.foreignLookup.key,UI.foreignLookup.value).id!==UI.foreignLookup.id)throw new Error('关联记录已变化，请从列表重新打开');
      UI.records=records;if(UI.editing)return;const current=UI.records.find(row=>row.id===UI.current.id);if(current){UI.current=copy(current);UI.original=copy(current);}UI.refresh();UI.refreshNativeList?.();
    }catch(error){if(UI.foreignLookup){UI.records=[];UI.refresh();}throw error;}
  }
  // Display-only mapping for the status badge: declared field options win, then
  // lifecycle state labels, then the raw value. The stored status value itself
  // is never rewritten, so transitions keep comparing raw values.
  UI.statusDisplay = (model, row) => {
    const raw = row?.[model.statusField];
    if (!model.businessProduction) return raw || row?.billStatus || row?.objectStatus || '开立';
    if (UI.isEmptyValue(raw)) return '空';
    const field = (model.groups || []).flatMap(group => group.fields || []).find(item => item.key === model.statusField);
    const option = (field?.options || []).find(item => UI.optionValue(item) === String(raw));
    if (option) return UI.optionLabel(option);
    const state = (model.lifecycle?.states || []).find(item => UI.optionValue(item) === String(raw));
    if (state) return UI.optionLabel(state);
    return String(raw);
  };
  const recordDisplayIdentity = row => UI.recordDisplayIdentity(row);
  const recordDisplayCode = row => recordDisplayIdentity(row)?.value;
  function renderBusinessAssistant(values = UI.current) {
    UI.updateDocumentSupport?.();
    const business = document.querySelector('[data-assistant-business]');
    const audit = document.querySelector('[data-assistant-audit]');
    if (!business && !audit) return;
    if (UI.model.businessProduction && UI.model.kind !== 'edit' && !UI.records.some(row => row.id === UI.current?.id)) {
      if (business) business.innerHTML = '<div class="bip-assistant-assistantHint">空</div>';
      if (audit) audit.innerHTML = '<div class="bip-assistant-assistantHint">暂无可检查单据</div>';
      return;
    }
    if (!UI.model.businessProduction || UI.model.kind !== 'edit') {
      if (business) {
        const identity = recordDisplayIdentity(UI.current), rows = identity ? [[identity.label, UI.displayFieldValue(identity.value)]] : [];
        if (!UI.model.businessProduction || UI.model.tabs?.length) rows.push(['明细行数', Object.values(UI.current.details || {}).reduce((sum, items) => sum + items.length, 0)]);
        business.innerHTML = rows.length ? `<details open><summary class="font-semibold">单据摘要</summary><dl class="space-y-3 py-3">${rows.map(([label, value]) => `<dt>${UI.escape(label)}</dt><dd>${UI.escape(value)}</dd>`).join('')}</dl></details>` : '<div class="bip-assistant-assistantHint">空</div>';
      }
      if (audit) {
        const fields = (UI.model.groups || []).flatMap(g => g.fields);
        const text = UI.model.businessProduction && !fields.some(field => field.required || (field.requiredOnCreate && UI.businessCreating)) ? '未配置必填字段' : Object.keys(UI.validateFields(fields, UI.current)).length ? '存在待补全字段' : '必填字段完整';
        audit.innerHTML = `<details open><summary class="font-semibold">数据检查</summary><p class="py-3">${text}</p></details>`;
      }
      return;
    }
    const fields = (UI.model.groups || []).flatMap(group => group.fields);
    if (business) {
      const identity = recordDisplayIdentity(values);
      const rows = identity ? [[identity.label, UI.displayFieldValue(identity.value)]] : [];
      if (UI.model.tabs?.length) rows.push(['明细行数', Object.values(UI.current.details || {}).reduce((sum, items) => sum + items.length, 0)]);
      business.innerHTML = rows.length ? `<div class="bip-assistant-assistantKeyValueList">${rows.map(([label, text]) => `<div class="bip-assistant-assistantKeyValueItem"><span>${UI.escape(label)}</span><strong>${UI.escape(text)}</strong></div>`).join('')}</div>` : '<div class="bip-assistant-assistantHint">空</div>';
    }
    if (audit) {
      const errors = Object.keys(UI.validateFields(fields, values)).length;
      const text = errors ? '存在待补全或无效字段' : fields.some(field => field.required || (field.requiredOnCreate && UI.businessCreating)) ? '必填字段完整' : '未配置必填字段';
      audit.innerHTML = `<div class="bip-assistant-assistantHint">${text}</div>`;
    }
  }
  function isRecordSelectionFooter(node) {
    return UI.recordSelectionRequired&&!UI.businessStartupFailed&&node.matches('footer.bip-detail-footer')&&!!node.querySelector('[data-action="record-save-new"]');
  }
  function renderIdentity() {
    document.querySelectorAll('[data-document-edit-appearance]').forEach(node => { node.dataset.editing = String(UI.editing); });
    document.querySelectorAll('[data-record-title]').forEach(node => { node.textContent = UI.model.businessProduction ? UI.model.title : UI.model.detailHeader?.title ?? (UI.model.sourceDetail && UI.editing ? '采购订单新增' : UI.current[UI.model.identity] || UI.model.title); });
    document.querySelectorAll('[data-record-value]').forEach(node=>{const field=(UI.model.groups||[]).flatMap(g=>g.fields).find(f=>f.key===node.dataset.recordValue),value=UI.current[node.dataset.recordValue];node.textContent=UI.isEmptyValue(value)?UI.displayFieldValue(value)||'—':field?.options?UI.optionLabel(field.options.find(o=>UI.optionValue(o)===String(value))??value):field?.type==='money'?UI.amountText(value):String(value);});
    document.querySelectorAll('[data-record-status]').forEach(node => { node.textContent = UI.statusDisplay(UI.model, UI.current); });
    document.querySelectorAll('[data-edit-only]').forEach(node => { node.hidden = !UI.editing && !isRecordSelectionFooter(node); });
    document.querySelectorAll('[data-browse-only]').forEach(node => { node.hidden = UI.editing; });
    document.querySelectorAll('[data-ui="audit-info"]').forEach(node => { node.innerHTML = (UI.model.audit || UI.data.audit || []).map(item => `<span>${UI.escape(item.label)}<strong>${UI.escape(UI.displayFieldValue(item.value))}</strong></span>`).join(''); });
    const approval = document.querySelector('[data-assistant-approval]');
    if (approval) approval.innerHTML = `<h2 class="mb-3 font-semibold">审批记录</h2><ol class="space-y-4"><li>创建 · ${UI.escape(UI.model.businessProduction?UI.displayFieldValue(UI.current.handler):UI.current.handler || '待指定')}</li><li>当前状态 · ${UI.escape(UI.model.businessProduction?UI.statusDisplay(UI.model,UI.current):UI.current.billStatus || '开立')}</li></ol>`;
    renderBusinessAssistant();
    UI.announcePageContext?.();
    const empty=document.querySelector('[data-record-empty]');
    if(empty){
      const missing=!UI.records.some(row=>row.id===UI.current.id);empty.hidden=!missing;
      document.querySelectorAll('[data-ui="detail-layout"],[data-ui="assistant"],[data-business-record-content]').forEach(node=>node.hidden=missing);
      document.querySelectorAll('[data-record-status]').forEach(node=>node.hidden=missing);
      document.querySelectorAll('[data-action="record-edit"],[data-action="record-copy"]').forEach(button=>{
        button.disabled=missing||!!UI.businessStartupFailed||button.hasAttribute('data-action-unavailable');
        if(button.disabled)button.setAttribute('aria-disabled','true');else button.removeAttribute('aria-disabled');
        button.title=button.dataset.actionUnavailable||(UI.businessStartupFailed?UI.businessStartupError:missing?'当前记录已删除或不存在，请刷新后重新选择':'');
      });
    }
    const sourceNotice=document.querySelector('[data-create-source-notice]'),sourceKey=UI.editIntent?.mode==='create'?UI.editIntent.createSource:'';
    if(sourceNotice){const sourceLabel=UI.editIntent.createSourceLabel||sourceKey,reference=/requisition|请购/i.test(`${sourceKey} ${sourceLabel}`);sourceNotice.hidden=!sourceKey;if(sourceKey){sourceNotice.dataset.createSource=sourceKey;sourceNotice.querySelector('[data-create-source-title]').textContent=`来源：${sourceLabel}`;sourceNotice.querySelector('[data-create-source-copy]').textContent=reference?'请录入请购单号后继续新增。':'本次新增将记录所选来源。';const referenceRow=sourceNotice.querySelector('[data-create-source-reference-row]'),referenceInput=sourceNotice.querySelector('[data-create-source-reference]');referenceRow.hidden=!reference;if(referenceInput)referenceInput.value=UI.current.referenceDocumentNo||'';}}
  }
  UI.refresh = () => { if(UI.model.treeRecord)UI.treeRecord.prepareFields();renderIdentity(); UI.forms.forEach(form => form.render()); UI.tables.forEach(table => table.render()); renderRecords(); if(UI.model.businessProduction&&UI.model.sourceSwitch)UI.refreshSourceSwitch?.(); if(UI.model.sourceRecords)UI.renderRecordContext();if(UI.model.treeRecord)UI.treeRecord.refresh();if(UI.model.businessTree?.maintenance){UI.treeNodeActions.refresh();applyBusinessTree(UI.model.treeSelected);} };
  function renderRecords(query = '') {
    const root = document.querySelector('[data-record-list]'); if (!root) return;
    const rows = UI.records.filter(row => Object.values(row).some(value => typeof value !== 'object' && String(value).toLowerCase().includes(query.toLowerCase())));
    root.innerHTML = rows.map(row => `<button type="button" class="block w-full border-b border-subtle p-3 text-left ${row.id === UI.current.id ? 'bg-selected' : 'hover:bg-muted'}" data-action="record-select" data-id="${UI.escape(row.id)}" aria-current="${row.id === UI.current.id}"><strong class="block text-sm text-link">${UI.escape(recordDisplayIdentity(row) ? UI.displayFieldValue(recordDisplayCode(row)) : UI.model.title)}</strong><span class="mt-1 block text-xs text-secondary">${UI.escape(row.customer || row.supplier || row.tradeType || '')}</span></button>`).join('') || `<p class="p-4 text-tertiary">${UI.model.businessProduction ? '空' : '暂无数据'}</p>`;
  }
  UI.persist = () => { const ordered=UI.orderBusinessRecords(UI.records),stored=UI.write(`records:${UI.model.dataset}`,ordered);if(stored)UI.records=ordered;return stored; };
  UI.getRows = source => {
    const relation=UI.model.tabs?.find(tab=>(tab.source||tab.key)===source)?.relatedRecords;
    if(relation){const data=UI.bundle.datasets[relation.entity],rows=UI.applyReceiptLinks(relation.entity,UI.readRecords(`records:${relation.entity}`,hydrate(data)).records);return rows.filter(row=>UI.current[relation.sourceKey]!=null&&row[relation.targetKey]===UI.current[relation.sourceKey]);}
    return UI.model.sourceGroup && source.startsWith('group-') ? UI.sourceGroupRows(source) : source === 'records' ? UI.records : source === 'group-secondary' ? (UI.groupRelation === 'parent-child' ? (UI.data.groupRows || []).filter(row => !UI.groupParent || row.parentId === UI.groupParent) : UI.groupRelation === 'selection-transfer' ? UI.transferRows : UI.data.compareRows || []) : source === 'group-primary' ? (UI.groupRelation === 'selection-transfer' ? UI.data.records.filter(row => !UI.transferRows.some(item => item.id === row.id)) : UI.data.records) : UI.current.details?.[source] || [];
  };
  UI.setRows = (source, rows) => { if (source === 'records') UI.records = rows; else { UI.current.details ||= {}; UI.current.details[source] = rows; UI.refreshDetailTotal(); if(UI.model.businessProduction&&UI.model.kind==='edit')renderBusinessAssistant(UI.forms.get('main-form')?.collect() || UI.current); } };
  const relatedOriginParams=()=>Object.fromEntries(['relatedOriginPage','relatedOriginId','relatedOriginTab'].map(key=>[key,new URLSearchParams(location.search).get(key)]).filter(([,value])=>value));
  function navigateRelated(route,params){
    if(new URLSearchParams(location.search).get('embedded')==='1'&&window.parent!==window){window.parent.postMessage({type:'delivery:navigate',file:route,params},'*');return;}
    const url=new URL(route,location.href);for(const [key,value]of Object.entries(params))url.searchParams.set(key,value);if(new URLSearchParams(location.search).get('embedded')==='1')url.searchParams.set('embedded','1');location.href=url.href;
  }
  UI.on('related-record-open',target=>{
    const tab=UI.model.tabs.find(tab=>'detail-'+tab.key===target.closest('[data-ui="datatable"]')?.id),relation=tab?.relatedRecords;if(!relation)return;
    const open=()=>{
      const latest=readBusinessRecords().find(row=>row.id===UI.current.id);if(!latest||!sameRecord(latest,UI.current))throw Error('来源订单已变化，请刷新后重试');
      const row=UI.getRows(tab.source||tab.key).find(row=>row.id===target.dataset.id);if(!row||row[relation.targetKey]!==latest[relation.sourceKey])throw Error('收货记录不属于当前订单');
      const route=relation.page+'.html',token=saveLinkedSnapshot(route,row,relation.identity,row[relation.identity]);return {route,params:{lookupToken:token,relatedOriginPage:UI.model.key,relatedOriginId:UI.current.id,relatedOriginTab:tab.key}};
    };
    const result=UI.withBusinessWrite(open);if(result&&typeof result.then==='function')return result.then(value=>value&&navigateRelated(value.route,value.params));if(result)navigateRelated(result.route,result.params);
  });
  function returnToRelatedOrder(){
    const params=relatedOriginParams(),origin=UI.model.relatedRecordOrigins?.find(item=>item.page===params.relatedOriginPage&&item.tab===params.relatedOriginTab);
    if(!origin||!params.relatedOriginId)throw Error('关联返回入口无效，请从订单重新打开');
    const data=UI.bundle.datasets[origin.entity],record=UI.applyReceiptLinks(origin.entity,UI.readRecords('records:'+origin.entity,hydrate(data)).records).find(row=>row.id===params.relatedOriginId);
    if(!record||record[origin.sourceKey]!==UI.current[origin.targetKey])throw Error('收货来源已变化，无法返回原订单');
    navigateRelated(origin.page+'.html',{id:record.id,detailTab:origin.tab});
  }
  function select(id) {
    const record = UI.records.find(row => row.id === id); if (!record) return;
    UI.current = copy(record); UI.original = copy(record); UI.dirty = false;
    UI.tables.forEach(table => { table.selected.clear(); table.page = 1; }); UI.refresh();
  }
  // 返回值＝这一跳会不会离开当前文档：没有路由、或壳内是 postMessage 交给父页时，本文档还在，
  // 寄存给目标页的提示就必须当场取用，否则用户什么都看不到。
  function navigate(kind, id, mode, createSource = '', createSourceLabel = '', preferOriginDetail = false) {
    const origin=UI.editIntent?.returnPage||Object.keys(UI.model.detailReturnRoutes||{}).length===1&&Object.keys(UI.model.detailReturnRoutes)[0];
    const route = kind==='detail'&&preferOriginDetail&&origin?UI.model.detailReturnRoutes?.[origin]||UI.model.routes?.[kind]:UI.model.routes?.[kind],returnToDetail=UI.model.businessProduction&&kind==='edit'&&['detail','flow','switch'].includes(UI.model.kind)&&mode!=='copy'&&mode!=='create';
    if (!route) { if(UI.model.businessProduction)return UI.message('当前页面未配置可用的同实体路由','warning');if (kind === 'edit') { UI.editIntent={mode:mode||'create',id:'',createSource,createSourceLabel}; UI.editing = true; create(); if(createSource){UI.current.creationSource=createSource;UI.current.creationSourceLabel=createSourceLabel||createSource;UI.original=copy(UI.current);} UI.refresh(); } else select(id); return false; }
    if(new URLSearchParams(location.search).get('embedded')==='1' && window.parent!==window){
      // 壳里这一跳只是父页换活动页签，本文档还在（随后被隐藏），提示留在这里用户看不见；
      // 所以把寄存给目标页的那条反馈随消息一起交给父页弹一次，并在这里取消寄存避免重复。
      const pendingNotice = UI.read('pending-message', null);
      const relay = pendingNotice && String(pendingNotice.text || '').trim() && String(pendingNotice.file || '') === String(route) ? (UI.clearPendingMessage ? UI.clearPendingMessage() : UI.write('pending-message', null), pendingNotice) : null;
      const record=UI.records.find(row=>row.id===id),params=kind==='list'?{}:relatedOriginParams();if(id)params.id=id;if(mode)params.mode=mode;if(returnToDetail)params.returnPage=UI.model.key;if(createSource)params.createSource=createSource;if(createSourceLabel)params.createSourceLabel=createSourceLabel;window.parent.postMessage({type:'delivery:navigate',file:route,id:UI.model.businessProduction?(id||undefined):id,mode,params,tabAction:kind==='edit'?(mode==='copy'?'copy':mode==='create'?'create':'edit'):undefined,documentCode:recordDisplayCode(record),...(new URLSearchParams(location.search).get('composition')==='1'?{record:UI.records.find(row=>row.id===(id||UI.current.id))||null}:{}),...(relay?{notice:relay}:{})},'*');return false;}
    const url = new URL(route, location.href); if(kind!=='list')for(const [key,value]of Object.entries(relatedOriginParams()))url.searchParams.set(key,value); if (new URLSearchParams(location.search).get('embedded')==='1') url.searchParams.set('embedded','1'); if (id) url.searchParams.set('id', id); if (mode) url.searchParams.set('mode', mode); if(returnToDetail)url.searchParams.set('returnPage',UI.model.key); if(createSource)url.searchParams.set('createSource',createSource);if(createSourceLabel)url.searchParams.set('createSourceLabel',createSourceLabel);location.href = url.href;
    return true;
  }
  UI.on('record-select', target => {
    if (UI.editing && UI.dirty) UI.confirm('切换单据', '尚有未保存修改，确定放弃并切换？', () => { UI.editing = false; select(target.dataset.id); });
    else select(target.dataset.id);
  });
  UI.on('record-search', target => renderRecords(target.value));
  UI.on('record-open', target => {
    if(templateDemo()==='list'){if(target.dataset.rowAction==='detail'||target.dataset.key===UI.model.identity||target.dataset.label==='编码')return UI.templateActions.row(UI.records.find(row=>row.id===target.dataset.id),'detail');return;}
    const headerLink=target.dataset.fieldLink==='true',column=(headerLink?(UI.model.groups||[]).flatMap(g=>g.fields||[]):UI.model.tables?.['main-table']?.columns||[]).find(item=>item.key===target.dataset.key),link=column?.linkTarget;
    if(headerLink&&(!UI.model.businessProduction||UI.model.templateKey!=='DetailPageTinperTemplate'||UI.model.kind!=='detail'||UI.editing||UI.dirty||!column?.readonly||link?.relation!=='foreign-key'||target.dataset.id!==UI.current?.id))return;
    if(UI.model.businessProduction&&link?.relation==='foreign-key'){
      const shown=copy(headerLink?UI.current:UI.records.find(item=>item.id===target.dataset.id)||null);
      const openLinked=()=>{
       const row=readBusinessRecords().find(item=>item.id===target.dataset.id),value=row?.[link.sourceKey],data=UI.bundle.datasets[link.entity];
       if(!sameRecord(shown,row))throw new Error('来源记录已变化，请刷新后重试');
       if(!UI.canOpenListLink(column,row)||!data)throw new Error('关联目标不可用');
       const record=findForeignRecord(normalizeStatus(UI.applyReceiptLinks(link.entity,UI.readRecords(`records:${link.entity}`,hydrate(data)).records)),link.targetKey,value);if(link.targetLabelKey&&record[link.targetLabelKey]!==row[column.key])throw new Error('关联名称与目标不一致，请重新选择');
       const route=link.page+'.html',token=saveLinkedSnapshot(route,record,link.targetKey,value);return {route,params:{lookupToken:token}};
      };
      const navigateLinked=result=>{if(!result)return;const {route,params}=result;if(new URLSearchParams(location.search).get('embedded')==='1'&&window.parent!==window){window.parent.postMessage({type:'delivery:navigate',file:route,params},'*');return;}const url=new URL(route,location.href);for(const [key,item]of Object.entries(params))url.searchParams.set(key,item);if(new URLSearchParams(location.search).get('embedded')==='1')url.searchParams.set('embedded','1');location.href=url.href;};
      if(navigator.locks?.request){const pending=UI.withBusinessWrite(openLinked);return pending&&typeof pending.then==='function'?pending.then(navigateLinked):navigateLinked(pending);}
      try{return navigateLinked(openLinked());}catch(error){return UI.message(error.message,'warning');}
    }
    if (target.closest('[data-ui="datatable"]')?.dataset.source === 'group-primary') { UI.groupParent = target.dataset.id; UI.tables.get('secondary-table').render(); return; }
    if (['records', 'purchase-frame'].includes(UI.model.kind)) select(target.dataset.id); else navigate('detail', target.dataset.id);
  });
  function canEditState(row){const p=UI.model.editStatePolicy;return !p||!!row&&p.allowedValues.includes(row[p.field]);}
  function openPlannedBusinessDialog(action,target,cardPane=null) {
    const scope=action==='create'?'toolbar':'row';
    const spec=UI.model.businessProduction&&(UI.model.businessDialogs||[]).find(item=>item.trigger.action===action&&item.trigger.scope===scope);
    if(!spec)return false;
    if(cardPane&&(action!=='edit'||spec.cardPresentation!=='inline'))return false;
    if(document.querySelector('dialog[data-business-dialog][open]')||UI.businessBusy)return true;
    const creating=spec.submit.action==='create',id=target.dataset.id;
    let original;
    try{
      if(!creating){original=copy(readBusinessRecords().find(row=>row.id===id)||null);const reason=editBlockReason(original);if(reason)throw Error(reason);}
      if(creating&&!businessCreateAllowed())throw Error('当前业务未开放新增');
    }catch(error){UI.message(error.message,'warning');return true;}
    const initial=creating?UI.model.recordDefaults||{}:original;
    const values=Object.fromEntries(spec.fields.filter(field=>initial[field.key]!==undefined).map(field=>[field.key,copy(initial[field.key])]));
    const view={key:spec.key,title:spec.title,fields:spec.fields,layout:spec.layout,...(spec.inlineAlerts?{inlineAlerts:spec.inlineAlerts}:{}),...(spec.appearance?{appearance:spec.appearance,appearanceSource:spec.appearance.sourceQuote||''}:{})};
    // Row actions may redraw before this binding runs, and save redraws again.
    // Keep the action/record identity within its original table, not a stale node.
    const triggerSelector=creating?'[data-action="record-create"]':'[data-native-row-operation="edit"],[data-action="record-edit"]';
    const findTrigger=root=>{const matches=[...root.querySelectorAll(triggerSelector)].filter(node=>creating||node.dataset.id===id);return matches.length===1?matches[0]:null;};
    const opener=target.isConnected?target:findTrigger(document),openerRoot=opener?.closest('[data-ui="datatable"]')||document;
    const returnFocus=()=>opener?.isConnected?opener:findTrigger(openerRoot);
    let dialog,saving=false,active=true;
    const commit=values=>{
      if(!active||!dialog?.open)return false;
      const rows=readBusinessRecords(),latest=creating?null:rows.find(row=>row.id===id);
      if(!creating){
        const reason=editBlockReason(latest);if(reason)throw Error(reason);
        if(!sameRecord(latest,original))throw Error('该记录已更新或删除，请取消弹窗后重新打开');
      }
      const candidate=creating?{...copy(UI.model.recordDefaults||{}),...newBusinessIdentity({fields:spec.fields}),details:copy(UI.data.emptyDetails||UI.data.defaultDetails||{}),...values}:{...copy(latest),...values};
      if(typeof candidate[UI.model.identity]!=='string'||!candidate[UI.model.identity].trim())throw Error('记录标识不能为空');
      if(!creating&&UI.model.businessKeyPolicy&&candidate[UI.model.businessKeyPolicy.field]!==original[UI.model.businessKeyPolicy.field])throw Error('编辑时不允许修改业务编码');
      validateForeignBindings(candidate,{original:original||{},creating});
      UI.experimentalApplyFormulas(candidate,false);
      if(creating)candidate[UI.recordCreationKey()]=new Date().toISOString();
      const next=creating?[candidate,...rows]:rows.map(row=>row.id===id?candidate:row);
      UI.writeBusinessRows(next);
      UI.tables.forEach(table=>table.render());UI.refreshNativeList?.();
      UI.message('保存成功','success');
      return true;
    };
    try{
      dialog=UI.openBusinessDialog(view,{values,returnFocus,onConfirm(body,next){
        if(saving)return false;saving=true;
        try{
          const result=UI.withBusinessWrite(()=>commit(next));
          if(result&&typeof result.then==='function'){
            result.then(ok=>{if(ok===true&&dialog.open)dialog.close('confirm');}).catch(error=>UI.message(error.message+'；输入已保留','warning')).finally(()=>{saving=false;});
            return false;
          }
          saving=false;return result===true;
        }catch(error){saving=false;UI.message(error.message+'；输入已保留','warning');return false;}
      }},cardPane?{pane:cardPane,record:original}:null);
      dialog.addEventListener('close',()=>{active=false;},{once:true});
    }catch(error){UI.message(error.message,'warning');}
    return true;
  }
  UI.openPlannedBusinessDialog=openPlannedBusinessDialog;
  UI.on('record-edit', target => {if(UI.model.treeRecord)return UI.treeRecord.edit();if(UI.model.businessTree?.maintenance)return UI.treeNodeActions.execute('edit',target);if(templateDemo()==='list')return UI.templateActions.row(UI.records.find(row=>row.id===target.dataset.id),'edit');if(templateDemo())return UI.templateActions.toolbar('编辑');const id=target.dataset.id||UI.current.id;if(UI.model.businessProduction&&!UI.guardBusinessEdit(id))return;if(openPlannedBusinessDialog('edit',target))return;navigate('edit',id);});
  UI.on('record-copy', target => {if(UI.model.treeRecord)return UI.treeRecord.copy();if(UI.model.businessTree?.maintenance)return UI.treeNodeActions.execute('copy',target);if(templateDemo()==='list')return UI.templateActions.row(UI.records.find(row=>row.id===target.dataset.id),'copy');if(templateDemo())return UI.templateActions.toolbar('复制');const id=target.dataset.id||UI.current.id;if(UI.model.businessProduction&&!UI.guardBusinessRecord(id))return;navigate('edit',id,'copy');});
  UI.on('record-create-sibling',target=>UI.model.treeRecord?UI.treeRecord.create('sibling'):UI.treeNodeActions?.execute('create-sibling',target));
  UI.on('record-create-child',target=>UI.model.treeRecord?UI.treeRecord.create('child'):UI.treeNodeActions?.execute('create-child',target));
  UI.on('record-toggle-status',target=>UI.model.treeRecord?UI.treeRecord.toggle():UI.treeNodeActions?.execute('toggle-status',target));
  UI.on('record-view-log',target=>UI.model.treeRecord?UI.treeRecord.viewLogs():UI.treeNodeActions?.execute('view-log',target));
  UI.on('record-create', target => {if(UI.model.treeRecord)return UI.treeRecord.create('sibling');if(templateDemo())return UI.templateActions.toolbar('新增');if(UI.model.businessProduction&&!businessCreateAllowed())return UI.message('当前业务未开放新增','warning');if(openPlannedBusinessDialog('create',target))return;navigate('edit', '', 'create',target.dataset.createSource||'',target.dataset.label||'');});
  const confirmEditCancel=go=>{const dialog=UI.confirm('确定退出此页面吗？若有未保存数据将丢失','',go);dialog.classList.add('bip-exit-confirm');return dialog;};
  UI.on('record-back', target => {
    if(UI.model.treeRecord)return UI.treeRecord.cancel();
    const standardCancel=!UI.model.businessProduction&&templateDemo()==='edit'&&!!target.closest('.bip-detail-footer');
    if(new URLSearchParams(location.search).get('from')==='template-lab' && !UI.model?.businessProduction && location.pathname.includes('/examples/template-demos/')){
      const go=()=>location.assign(new URL('../../../template-lab.html',location.href));
      if(standardCancel)return confirmEditCancel(go);
      if(UI.editing && UI.dirty) UI.confirm('离开编辑', '尚有未保存修改，确定放弃？', go); else go();
      return;
    }
    if(UI.businessStartupFailed||UI.recordSelectionRequired){if(UI.model.routes?.list)navigate('list');return;}
    if(templateDemo())return standardCancel?confirmEditCancel(()=>UI.templateActions.toolbar('返回')):UI.templateActions.toolbar('返回');
    if(UI.model.businessProduction&&UI.model.kind==='detail'&&new URLSearchParams(location.search).has('relatedOriginPage')){try{return returnToRelatedOrder();}catch(error){UI.message(error.message,'warning');return;}}
    const go = () => {
      if(UI.model.businessProduction){UI.current=copy(UI.original);UI.dirty=false;UI.refresh();}
      const toDetail=UI.model.businessProduction&&UI.model.kind==='edit'&&!(UI.model.returnNavigation==='list'&&target.hasAttribute('data-required-return'))&&!(UI.model.cancelNavigation==='list'&&target.hasAttribute('data-cancel-action'))&&(UI.editIntent?.returnPage||!UI.model.routes?.list)&&(UI.model.routes?.detail||Object.keys(UI.model.detailReturnRoutes||{}).length);
      // A discarded create/copy draft has no persisted detail of its own.
      // Keep a saved current record, or return a copy to its still-present source.
      const detailId=UI.businessCreating
        ? UI.records.find(row=>row.id===UI.current.id)?.id || (UI.editIntent?.mode==='copy'?UI.records.find(row=>row.id===UI.editIntent.id)?.id:undefined)
        : UI.current.id;
      return toDetail?navigate('detail',detailId,undefined,'','',true):UI.model.routes?.list ? navigate('list') : (UI.editing = false, UI.current = copy(UI.original), UI.refresh());
    };
    if(standardCancel)return confirmEditCancel(go);
    if (UI.editing && UI.dirty) UI.confirm('离开编辑', '尚有未保存修改，确定放弃？', () => { go(); }); else go();
  });
  UI.on('record-delete', target => {
    if(UI.model.treeRecord)return UI.treeRecord.remove();
    if(UI.model.businessTree?.maintenance)return UI.treeNodeActions.execute('delete',target);
    const table = UI.tables.get('main-table'); if ((templateDemo()==='list'||['list','tree-list'].includes(UI.model.kind)||UI.model.sourceList)&&!table?.selected.size) return UI.message('请至少选择一条数据', 'warning');
    if(templateDemo())return UI.templateActions.toolbar('删除');
    if(!UI.model.businessProduction&&(UI.model.key==='StandardListTinperTemplate'||UI.model.sourceList))return UI.confirm('确认删除','确认删除当前选中的记录？模板预览仅模拟删除结果。',()=>UI.message('已删除选中记录'));
    if (!table?.selected.size) return UI.message('请先选择记录', 'warning');
    const selectedLabels = UI.records.filter(row => table.selected.has(row.id)).map(row => UI.recordLabel(row));
    const selectedRecords=UI.records.filter(row=>table.selected.has(row.id)).map(copy);
    UI.confirm('确认删除', `确认删除选中的记录：${selectedLabels.join('、')}？`, () => {
      if(UI.model.foreignTransaction)return UI.withBusinessWrite(()=>{const latest=readBusinessRecords();for(const old of selectedRecords)if(!sameRecord(latest.find(row=>row.id===old.id),old))throw new Error('选中记录已更新或删除，请刷新后重试');const ids=new Set(selectedRecords.map(row=>row.id));UI.writeBusinessRows(latest.filter(row=>!ids.has(row.id)));table.selected.clear();table.render();UI.message('记录已删除');});
      UI.records = UI.records.filter(row => !table.selected.has(row.id)); table.selected.clear(); UI.persist(); table.render(); UI.message('记录已删除');
    });
  });
  function businessCreateAllowed(){return UI.model.recordCreateAllowed??(UI.model.kind==='edit'?UI.model.allowedRecordModes?.includes('create'):UI.model.requiredActions?.includes('create'));}
  // Validation runs while the transactional document is inert. Retry only the
  // roots actually validated by this save, after the transaction has unlocked.
  function focusInvalidSaveControl(roots) {
    if(window.frameElement&&!window.frameElement.getClientRects().length)return;
    if([...document.querySelectorAll('dialog[open],[role="dialog"]')].some(node=>node.getClientRects().length))return;
    for(const root of roots) {
      if(!root?.isConnected||!root.getClientRects().length)continue;
      const controls=[...root.querySelectorAll('[aria-invalid="true"]')].map(input=>
        input.closest('[data-ui="select"]')?.querySelector('.bip-form-select-trigger')||
        input.closest('[data-ui="document-temporal"]')?.querySelector('[data-temporal-input]')||
        input.closest('.bip-document-control')?.querySelector('button')||input);
      const control=controls.find(node=>root.contains(node)&&node.isConnected&&node.type!=='hidden'&&!node.disabled&&
        node.getAttribute('aria-disabled')!=='true'&&node.tabIndex>=0&&node.getClientRects().length);
      if(control){control.focus();control.scrollIntoView({block:'nearest'});return;}
    }
  }
  function save(newRecord = false) {
    if(UI.recordSelectionRequired){UI.message('请先选择要编辑的记录，或点击新增后再保存','warning');return false;}
    if(UI.model.businessProduction&&newRecord&&(!businessCreateAllowed()||!UI.model.allowedRecordModes?.includes('create'))){UI.message('当前业务未开放新增，请使用保存；输入已保留','warning');return false;}
    if(!UI.model.foreignTransaction)return UI.withBusinessWrite(()=>saveLocked(newRecord));
    let afterCommit, invalidRoots=[];
    const pending=UI.withBusinessWrite(()=>saveLocked(newRecord,callback=>{afterCommit=callback;},roots=>{invalidRoots=roots;}));
    if(!pending||typeof pending.then!=='function')return pending;
    return pending.then(result=>{if(result===true&&afterCommit)afterCommit();else if(result===false&&invalidRoots.length)focusInvalidSaveControl(invalidRoots);return result;});
  }
  function saveLocked(newRecord = false, deferAfterCommit = null, deferInvalidFocus = null) {
    if(templateDemo()==='edit')return UI.templateActions.edit(newRecord?'保存并新增':'保存');
    if(UI.model.businessProduction&&UI.model.kind==='edit'){
      const mode=UI.editIntent?.mode,allowed=UI.model.allowedRecordModes||[];
      if(!allowed.includes(mode)||(UI.businessCreating&&!['create','copy'].includes(mode))||(!UI.businessCreating&&mode==='create')){UI.message('当前页面不支持此保存操作，请从相应入口重新打开','warning');return false;}
    }
    const [formId,form] = [...UI.forms.entries()][0]||[]; const values = form?.validate();
    if (!values || !UI.validateDetails()) {
      UI.reportDocumentErrors?.();
      deferInvalidFocus?.(!values?[document.getElementById(formId)]:[...UI.tables.values()].filter(table=>table.root.dataset.editable==='true').map(table=>table.root));
      return false;
    }
    UI.clearDocumentErrors?.();
    try{if(UI.model.businessProduction)validateForeignBindings(values);}catch(error){UI.message(error.message+'；当前输入已保留','warning');return false;}
    const pendingRecord = { ...UI.current, ...values };
    try{UI.experimentalApplyFormulas(pendingRecord,false);}catch(error){UI.message('公式计算失败：'+error.message+'；输入已保留','warning');return false;}
    try{checkDetailMinimums({[UI.model.dataset]:{records:[pendingRecord]}});}catch(error){UI.message('保存失败：'+error.message+'；输入已保留','warning');return false;}
    UI.current = pendingRecord;
    if (!UI.model.businessProduction && UI.model.dataset === 'orders') UI.current.billNo = UI.current.documentNo;
    const previousRecords=UI.records;
    if(UI.model.businessProduction){
      try{UI.records=readBusinessRecords();}catch(error){UI.records=previousRecords;UI.dirty=true;recordReadError(error,'保存已停止，当前输入已保留');return false;}
      if(UI.businessCreating&&UI.records.some(row=>row.id===UI.current.id))Object.assign(UI.current,newBusinessIdentity());
      if(!UI.businessCreating){const latest=UI.records.find(row=>row.id===UI.current.id);if(UI.model.businessKeyPolicy&&UI.current[UI.model.businessKeyPolicy.field]!==UI.original[UI.model.businessKeyPolicy.field]){UI.records=previousRecords;UI.dirty=true;UI.message('编辑时不允许修改业务编码；输入已保留','warning');return false;}const reason=editBlockReason(latest);if(reason){UI.records=previousRecords;UI.dirty=true;UI.message(reason+'；输入已保留','warning');return false;}if(!sameRecord(latest,UI.original)){UI.records=previousRecords;UI.dirty=true;UI.message('该记录已在其他页面更新或删除，未覆盖最新数据；当前输入已保留','warning');return false;}const creationKey=UI.recordCreationKey();if(Object.hasOwn(latest,creationKey))UI.current[creationKey]=latest[creationKey];else delete UI.current[creationKey];}
    }
    const beforeMutation=UI.model.foreignIncomingRelations?.length?copy(UI.records):null;
    const index = UI.records.findIndex(row => row.id === UI.current.id);
    if (index < 0) {
      if(UI.model.businessProduction){UI.current[UI.recordCreationKey()]=new Date().toISOString();UI.records.unshift(copy(UI.current));}
      else UI.records.push(copy(UI.current));
    } else UI.records[index] = copy(UI.current);
    try{validateBusinessKeys(UI.records);checkDetailMinimums({[UI.model.dataset]:{records:UI.records}});}catch(error){UI.records=previousRecords;UI.dirty=true;UI.message(error.message+'；输入已保留','warning');return false;}
    if(beforeMutation){try{validateIncomingMutation(beforeMutation,UI.records);}catch(error){UI.records=previousRecords;UI.dirty=true;UI.message(error.message+'；当前输入已保留','warning');return false;}}
    if(UI.model.receiptLinks?.length)try{UI.applyReceiptLinks(UI.model.dataset,UI.records);UI.current=copy(UI.records.find(row=>row.id===UI.current.id));}catch(error){UI.records=previousRecords;UI.dirty=true;UI.message(error.message+'；输入已保留','warning');return false;}
    const stored = UI.persist();
    if(UI.model.businessProduction&&!stored){UI.records=previousRecords;UI.dirty=true;UI.message('保存失败：无法写入本地数据，输入已保留','warning');return false;}
    if(UI.model.businessProduction){UI.businessStoreSeen=!!stored;}
    UI.businessCreating=false;UI.original = copy(UI.current); UI.dirty = false;
    if (!stored) { UI.download('mock.json', { ...UI.bundle, datasets: { ...UI.bundle.datasets, [UI.model.dataset]: { ...UI.data, records: UI.records } } }); UI.message('浏览器禁止存储，已导出数据文件', 'warning'); }
    const afterCommit=()=>{if (newRecord) { create(); UI.refresh(); if (UI.model.businessProduction) UI.message('保存成功', 'success'); }
    else {
      // 保存去向是显式三值：模型声明 saveNavigation 说了算；未声明时保持 v1 行为
      // （声明了 routes.detail 就跳详情，否则留在编辑页），"存在即跳转"不再隐式扩大。
      const fromDetail=!!UI.editIntent?.returnPage;
      const nav = UI.model.saveNavigation || (fromDetail||UI.model.routes?.detail ? 'detail' : 'stay');
      // 提示的文案与该页本来会弹的那条保持一致；要跳转时寄存给目标页，留在本页时直接弹。
      // 业务生产模式在写入成功后已经弹过一条（见上面 businessProduction 分支），
      // 留在本页的情况不再补第二条，避免同一动作叠出两条成功提示。
      const successText = UI.model.businessProduction ? '保存成功' : '已保存';
      if (nav === 'list' && stored) { UI.editing = false; UI.refresh(); UI.carryMessage(successText, UI.model.routes?.list); if (!navigate('list')) UI.drainCarriedMessage({ force: true }); }
      else if (nav === 'detail' && stored) { const originRoute=fromDetail&&!UI.model.saveNavigation?UI.model.detailReturnRoutes?.[UI.editIntent.returnPage]:null;UI.carryMessage(successText, originRoute||UI.model.routes?.detail); if (!navigate('detail', UI.current.id, undefined, '', '', fromDetail&&!UI.model.saveNavigation)) UI.drainCarriedMessage({ force: true }); }
      else { UI.editing = false; UI.refresh(); UI.message(successText, 'success'); }
    }};
    if(deferAfterCommit)deferAfterCommit(afterCommit);else afterCommit();
    return true;
  }
  UI.on('record-save', () => UI.model.treeRecord?UI.treeRecord.save():save());
  UI.on('record-save-new', () => save(true));
  UI.on('record-submit', () => templateDemo()?UI.templateActions.toolbar('提交'):UI.confirm('提交单据', '确定将当前单据提交审批？', () => { UI.current.billStatus = '审核中'; return save(); }));
  UI.on('batch-submit', () => {
    const table = UI.tables.get('main-table'); if (!table?.selected.size) return UI.message('请至少选择一条数据', 'warning');
    if(UI.model.key==='StandardListTinperTemplate')return UI.message('已触发 提交');
    const selected=UI.records.filter(row=>table.selected.has(row.id)).map(copy);
    UI.confirm('提交单据', `确定提交已选的 ${table.selected.size} 条记录？`, () => { if(UI.model.foreignTransaction)return UI.withBusinessWrite(()=>{const latest=readBusinessRecords();for(const old of selected)if(!sameRecord(latest.find(row=>row.id===old.id),old))throw new Error('选中记录已更新，请刷新后重试');const ids=new Set(selected.map(row=>row.id));UI.writeBusinessRows(latest.map(row=>ids.has(row.id)?{...row,billStatus:'审核中'}:row));table.render();UI.message('单据状态已更新为审核中');});UI.records.forEach(row => { if (table.selected.has(row.id)) row.billStatus = '审核中'; }); UI.persist(); table.render(); UI.message('单据状态已更新为审核中'); });
  });
  // Business drafts are separate local snapshots. They never enter records:<entity>
  // and do not introduce a business status or bypass the declared editor modes.
  const businessDraftKey=()=>`business-drafts:v1:${UI.model.dataset}:${UI.model.key}`;
  const draftFieldKey=key=>/^[A-Za-z][A-Za-z0-9_-]*$/.test(key)&&!['__proto__','constructor','prototype'].includes(key);
  const draftScalar=value=>value==null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value);
  function draftArrayValue(field,value){
    if(field?.control==='reference'&&field.reference?.multiple===true)return UI.documentReference?.validate(field,value,value)===null;
    if(field?.control==='temporal'&&field.temporal?.range===true)return UI.documentTemporal?.validate(field,value)===null;
    return false;
  }
  function draftRecord(value,details=true,fields=(UI.model.groups||[]).flatMap(group=>group.fields||[])){
    return !!value&&typeof value==='object'&&!Array.isArray(value)&&typeof value.id==='string'&&!!value.id.trim()&&Object.entries(value).every(([key,item])=>{
      if(!draftFieldKey(key))return false;
      if(key==='details'&&details)return !!item&&typeof item==='object'&&!Array.isArray(item)&&Object.entries(item).every(([source,rows])=>{
        const tab=UI.model.tabs?.find(tab=>!tab.relatedRecords&&(tab.source||tab.key)===source),columns=UI.model.tables?.['detail-'+tab?.key]?.columns||[];
        return draftFieldKey(source)&&Array.isArray(rows)&&rows.every(row=>draftRecord(row,false,columns))&&new Set(rows.map(row=>row.id)).size===rows.length;
      });
      const field=fields.find(field=>field.key===key);
      if(field?.control==='reference'&&field.reference?.multiple===true||field?.control==='temporal'&&field.temporal?.range===true)return item==null||draftArrayValue(field,item);
      return draftScalar(item);
    });
  }
  function decodeDraftInputs(values,previous){
    for(const field of (UI.model.groups||[]).flatMap(group=>group.fields||[])){
      const key=field.key,raw=values[key];
      if(typeof raw!=='string')continue;
      const numeric=field.type==='number'||field.type==='money';
      // A rounded display (e.g. a percentage) can still represent the unchanged original.
      if(numeric&&typeof previous[key]==='number'&&UI.documentFields.inputValue(field,previous[key])===raw){
        values[key]=previous[key];
      }else{
        // Decimal rule operands retain the exact text used by the form collector.
        if(numeric&&UI.detailConditionField('header',key))continue;
        values[key]=UI.documentFields.parse(field,raw);
      }
    }
    return values;
  }
  function collectBusinessDraft(form){
    const inputs=form?Object.fromEntries(new FormData(form)):{};
    return {...copy(UI.current),...decodeDraftInputs(inputs,UI.current)};
  }
  function requireBusinessDraftEditor(){
    if(UI.model.kind!=='edit'||!UI.editing||UI.businessStartupFailed||!(UI.model.requiredActions||[]).some(action=>action==='save'||action==='save-next'))throw new Error('当前页面未开放草稿保存');
    const mode=UI.editIntent?.mode;
    if(!UI.model.allowedRecordModes?.includes(mode)||(UI.businessCreating?!['create','copy'].includes(mode):mode!=='edit'))throw new Error('当前编辑入口不支持草稿操作');
  }
  function readBusinessDrafts(){
    let drafts;
    try{const raw=localStorage.getItem(`${UI.namespace}:${businessDraftKey()}`);drafts=raw===null?[]:JSON.parse(raw);}catch{throw new Error('无法读取草稿，原有草稿未被覆盖');}
    if(!Array.isArray(drafts)||drafts.some(item=>!item||item.schemaVersion!==1||typeof item.id!=='string'||!item.id||typeof item.name!=='string'||!item.name.trim()||item.page!==UI.model.key||item.dataset!==UI.model.dataset||!item.intent||typeof item.intent.mode!=='string'||typeof item.intent.id!=='string'||typeof item.creating!=='boolean'||!draftRecord(item.record)||!draftRecord(item.original))||new Set(drafts.map(item=>item.id)).size!==drafts.length)throw new Error('草稿数据格式无效，原有草稿未被覆盖');
    return drafts;
  }
  function validateBusinessDraft(draft){
    requireBusinessDraftEditor();
    const mode=draft.intent.mode,creating=draft.creating;
    if(draft.page!==UI.model.key||draft.dataset!==UI.model.dataset||!UI.model.allowedRecordModes?.includes(mode)||(creating?!['create','copy'].includes(mode):mode!=='edit')||draft.record.id!==draft.original.id)throw new Error('草稿不属于当前页面允许的编辑范围');
    if(mode==='create'&&!businessCreateAllowed())throw new Error('当前业务未开放新增，不能恢复新增草稿');
    if(mode==='create'&&draft.intent.id||mode!=='create'&&!draft.intent.id)throw new Error('草稿的记录入口无效');
    const latest=readBusinessRecords();
    if(!creating){const stored=latest.find(row=>row.id===draft.intent.id);if(draft.record.id!==draft.intent.id||!stored||!sameRecord(stored,draft.original))throw new Error('草稿对应记录已更新或删除，未覆盖最新数据');if(!canEditState(stored))throw new Error('当前单据状态不允许恢复编辑草稿');if(UI.model.businessKeyPolicy&&draft.record[UI.model.businessKeyPolicy.field]!==stored[UI.model.businessKeyPolicy.field])throw new Error('草稿不能修改原记录的业务编码');}
    else{if(latest.some(row=>row.id===draft.record.id))throw new Error('草稿记录已保存或与现有记录冲突');if(mode==='copy'&&!latest.some(row=>row.id===draft.intent.id))throw new Error('草稿的复制来源已删除');}
    return latest;
  }
  function sameDraftContext(draft){return draft.intent.mode===UI.editIntent?.mode&&draft.intent.id===(UI.editIntent?.id||'');}
  function applyBusinessDraft(draft,refresh=true){
    const latest=validateBusinessDraft(draft);
    UI.records=latest;UI.current=decodeDraftInputs(copy(draft.record),draft.original);UI.original=copy(draft.original);UI.editIntent=copy(draft.intent);UI.businessCreating=draft.creating;UI.editing=true;UI.dirty=true;
    if(refresh){UI.refresh();UI.message('草稿已恢复，尚未保存到业务记录','success');}
  }
  function draftFailure(error){UI.message((error?.message||'草稿操作失败')+'；当前输入已保留','warning',0);return false;}
  function openBusinessDraftSave(){
    try{requireBusinessDraftEditor();}catch(error){return draftFailure(error);}
    const input=document.createElement('input');input.className='yd-input';input.required=true;input.maxLength=120;input.setAttribute('aria-label','草稿名称');
    const dialog=UI.componentDialog('draft-name',{title:'保存草稿',content:input,confirm:'保存',onConfirm(){
      if(!input.value.trim()){input.reportValidity();return false;}
      const persist=()=>{
        requireBusinessDraftEditor();const drafts=readBusinessDrafts(),form=document.querySelector('[data-ui="dataform"]'),record=collectBusinessDraft(form);
        if(!draftRecord(record)||record.id!==UI.current.id)throw new Error('当前记录无法完整保存为草稿');
        const base='draft-'+Date.now();let id=base,n=0;while(drafts.some(item=>item.id===id))id=base+'-'+(++n);
        drafts.push({schemaVersion:1,id,name:input.value.trim(),savedAt:new Date().toISOString(),page:UI.model.key,dataset:UI.model.dataset,intent:copy(UI.editIntent),creating:!!UI.businessCreating,original:copy(UI.original),record});
        if(!UI.write(businessDraftKey(),drafts)||!sameRecord(readBusinessDrafts(),drafts))throw new Error('草稿保存失败，无法确认本地写入');
        UI.current=copy(record);UI.dirty=false;UI.refresh();UI.message('草稿已保存，业务记录未修改','success');return true;
      };
      try{const result=UI.withBusinessWrite(persist);Promise.resolve(result).then(ok=>{if(ok===true&&dialog.open)dialog.close('confirm');}).catch(draftFailure);}catch(error){draftFailure(error);}return false;
    }});
    return dialog;
  }
  function navigateToBusinessDraft(draft){
    const params={mode:draft.intent.mode,draftId:draft.id};if(draft.intent.id)params.id=draft.intent.id;
    if(Object.hasOwn(UI.model.detailReturnRoutes||{},draft.intent.returnPage))params.returnPage=draft.intent.returnPage;
    if(draft.intent.createSource)params.createSource=draft.intent.createSource;if(draft.intent.createSourceLabel)params.createSourceLabel=draft.intent.createSourceLabel;
    const route=UI.model.key+'.html';
    if(new URLSearchParams(location.search).get('embedded')==='1'&&window.parent!==window){window.parent.postMessage({type:'delivery:navigate',file:route,id:params.id,mode:params.mode,params,tabAction:params.mode==='copy'?'copy':params.mode==='create'?'create':'edit',documentCode:recordDisplayCode(draft.record)},'*');return;}
    const url=new URL(route,location.href);for(const [key,value]of Object.entries(params))url.searchParams.set(key,value);location.href=url.href;
  }
  function openBusinessDraftBox(){
    let drafts;try{requireBusinessDraftEditor();drafts=readBusinessDrafts();}catch(error){return draftFailure(error);}
    if(!drafts.length)return UI.message('暂无草稿','warning');
    const select=document.createElement('select');select.className='yd-input';select.setAttribute('aria-label','选择草稿');drafts.forEach(draft=>select.add(new Option(draft.name,draft.id)));
    const dialog=UI.componentDialog('draft-picker',{title:'草稿箱',content:select,confirm:'恢复',onConfirm(){
      const restore=()=>{
        try{const draft=readBusinessDrafts().find(item=>item.id===select.value);if(!draft)throw new Error('草稿不存在');validateBusinessDraft(draft);if(sameDraftContext(draft)){applyBusinessDraft(draft);dialog.close('confirm');}else{UI.dirty=false;dialog.close('confirm');navigateToBusinessDraft(draft);}return true;}catch(error){return draftFailure(error);}
      };
      if(UI.dirty)UI.confirm('恢复草稿','尚有未保存修改，确定放弃当前修改并恢复所选草稿？',restore);else restore();
      return false;
    }});
    return dialog;
  }
  UI.on('draft-save', () => {
    if(UI.model.businessProduction)return openBusinessDraftSave();
    if(UI.standardEdit?.native())return UI.standardEdit.openDraftSave();
    const input = document.createElement('input'); input.className = 'yd-input'; input.required = true; input.setAttribute('aria-label', '草稿名称');
    UI.componentDialog('draft-name',{ title: '保存草稿', content: input, onConfirm() {
      if (!input.value.trim()) { input.reportValidity(); return false; }
      const drafts = UI.read(`drafts:${UI.model.dataset}`, []);
      drafts.push({ name: input.value.trim(), record: [...UI.forms.values()][0].collect() });
      if (!UI.write(`drafts:${UI.model.dataset}`, drafts)) { UI.message('无法保存草稿，请导出数据', 'warning'); return false; }
      UI.dirty = false; UI.message('草稿已保存');
    } });
  });
  UI.on('draft-open', () => {
    if(UI.model.businessProduction)return openBusinessDraftBox();
    if(UI.standardEdit?.native())return UI.standardEdit.openDraftBox();
    const drafts = UI.read(`drafts:${UI.model.dataset}`, []); if (!drafts.length) return UI.message('暂无草稿', 'warning');
    const select = document.createElement('select'); select.className = 'yd-input'; select.setAttribute('aria-label', '选择草稿'); drafts.forEach((draft, i) => select.add(new Option(draft.name, i)));
    UI.componentDialog('draft-picker',{ title: '草稿箱', content: select, onConfirm() { UI.current = copy(drafts[Number(select.value)].record); UI.editing = true; UI.dirty = true; UI.refresh(); } });
  });
  UI.on('refresh', () => {if(templateDemo())return UI.templateActions.toolbar('刷新');if(UI.model.businessProduction){try{refreshBusinessRecords();UI.message(UI.editing?'记录已读取，编辑输入已保留':UI.model.sourceFlow||UI.model.sourceSwitch?'当前记录已刷新':'列表数据已刷新');}catch(error){recordReadError(error,UI.editing?'当前输入已保留':'当前页面保留上次成功读取的内容');}return;}UI.tables.forEach(table => table.render()); UI.message('列表数据已刷新'); });
  UI.on('print', target => templateDemo()?UI.templateActions.toolbar('打印',target.closest('[data-menu]')?target.textContent.trim():undefined):window.print());
  UI.on('export', () => templateDemo()?UI.templateActions.toolbar('导出'):UI.download('mock.json', { ...UI.bundle, datasets: { ...UI.bundle.datasets, [UI.model.dataset]: { ...UI.data, records: UI.editing ? UI.records.map(row => row.id === UI.current.id ? [...UI.forms.values()][0].collect() : row) : UI.records } } }));
  UI.on('import', () => templateDemo()?UI.templateActions.toolbar('导入'):document.querySelector('[data-import-file]').click());
  function checkDetailMinimums(datasets) {
    for (const [name, schema] of Object.entries(UI.recordSchemas || {})) {
      const bounds = schema.readonlyNonnegativeDetails;
      if (!bounds || !Object.hasOwn(datasets, name)) continue;
      const data = datasets[name];
      if (!Array.isArray(data?.records)) throw Error('导入记录格式无效：' + name);
      function checkDetails(details) {
        if (details == null) return;
        if (typeof details !== 'object' || Array.isArray(details)) throw Error('导入明细格式无效：' + name);
        for (const [collection, keys] of Object.entries(bounds)) {
          if (!Object.hasOwn(details, collection)) continue;
          const lines = details[collection];
          if (!Array.isArray(lines)) throw Error('导入明细格式无效：' + collection);
          for (const line of lines) {
            if (!line || typeof line !== 'object' || Array.isArray(line)) throw Error('导入明细行无效：' + collection);
            for (const key of keys) {
              const value = line[key];
              if (value == null || value === '') continue;
              if (typeof value === 'string') {
                const scale = schema.readonlyDecimalScales?.[collection]?.[key];
                if (!UI.validNonnegativeDecimalString(value, scale)) {
                  throw Error(collection + '.' + key + ' 的十进制字符串无效、为负或超出声明精度');
                }
              } else if (!Number.isFinite(value) || value < 0) {
                throw Error(collection + '.' + key + ' 须为不小于 0 的有限数值');
              }
            }
          }
        }
      }
      checkDetails(data.defaultDetails);
      for (const record of data.records) checkDetails(record.details);
    }
  }
  UI.on('import-file', async target => {
    if (!target.files[0]) return;
    try {
      const bundle = JSON.parse(await target.files[0].text());
      const data = bundle.datasets?.[UI.model.dataset];
      if (bundle.version !== 1 || !data || !Array.isArray(data.records) || data.records.some(row => typeof row.id !== 'string') || new Set(data.records.map(row => row.id)).size !== data.records.length) throw new Error('数据格式不正确，请使用本包 data/mock.json 契约');
      checkDetailMinimums(bundle.datasets);
      const checkedRows=hydrate(data);for(const row of checkedRows)UI.experimentalApplyFormulas(row,true);
      const before=copy(UI.records);
      UI.confirm('导入数据', '导入将替换本页数据和未保存修改，确定继续？', () => { if(UI.model.foreignTransaction)return UI.withBusinessWrite(()=>{const latest=readBusinessRecords();if(!sameRecord(latest,before))throw new Error('数据已更新，请刷新后重新导入');const rows=hydrate(data);for(const original of latest)if(!canEditState(original)&&!sameRecord(original,rows.find(row=>row.id===original.id)))throw new Error('导入包含不允许编辑的单据变更或移除');for(const row of rows){const original=latest.find(item=>item.id===row.id);if(original&&UI.model.businessKeyPolicy&&row[UI.model.businessKeyPolicy.field]!==original[UI.model.businessKeyPolicy.field])throw Error('编辑时不允许修改业务编码');validateForeignBindings(row,{original:original||{},creating:!original});}UI.writeBusinessRows(rows);target.value='';UI.bundle={...UI.bundle,...bundle,datasets:{...UI.bundle.datasets,...bundle.datasets}};UI.data=data;UI.current=copy(rows[0]||{id:'empty',details:{}});UI.original=copy(UI.current);UI.dirty=false;UI.refresh();UI.message('数据已导入');});UI.bundle = bundle; UI.data = data; UI.records = hydrate(data); UI.persist(); UI.current = copy(UI.records[0] || { id: 'empty', details: {} }); UI.original = copy(UI.current); UI.dirty = false; UI.refresh(); UI.message('数据已导入'); });
    } catch(error) { UI.message(`导入失败：${error.message}`, 'warning'); } finally { if(!UI.model.foreignTransaction)target.value = ''; }
  });
  UI.on('transfer', target => {
    if (UI.groupRelation !== 'selection-transfer') return UI.message('请先切换为穿梭关系', 'warning');
    const source = UI.tables.get(target.dataset.direction === 'back' ? 'secondary-table' : 'main-table');
    if (target.dataset.direction === 'back') UI.transferRows = UI.transferRows.filter(row => !source.selected.has(row.id));
    else UI.transferRows.push(...UI.getRows('group-primary').filter(row => source.selected.has(row.id)));
    source.selected.clear(); UI.tables.forEach(table => table.render());
  });
  function newIdentity(){const base=`record-${Date.now()}`;let id=base,n=1;while(UI.records.some(row=>row.id===id))id=base+'-'+(++n);return id;}
  function newBusinessIdentity({fields=(UI.model.groups||[]).flatMap(group=>group.fields||[]),resetManual=false}={}){
    const id=newIdentity(),key=UI.model.identity;if(key==='id')return {id};
    const field=fields.find(field=>field.key===key),defaults=UI.model.recordDefaults||{};
    // The existing readonly/disabled identity contract declares template numbering.
    // Editable business values come from declared defaults or actual user input.
    // Internal id collision repair must never replace that input.
    if(field?.readonly===true||field?.disabled===true)return {id,[key]:Object.hasOwn(defaults,key)?copy(defaults[key]):'DJ'+id.slice(7)};
    if(resetManual&&field)return {id,[key]:Object.hasOwn(defaults,key)?copy(defaults[key]):''};
    return {id};
  }
  function create() {
    if(templateDemo()){
      UI.businessCreating=false;
      UI.current=copy(UI.model.sampleRecord||UI.current);
      UI.original=copy(UI.current);UI.editing=true;UI.dirty=false;
      return;
    }
    UI.businessCreating=!!UI.model.businessProduction;
    if(UI.model.businessProduction)UI.editIntent={...UI.editIntent,mode:'create',id:'',returnPage:''};
    UI.current = { ...UI.model.recordDefaults, ...(UI.model.businessProduction?newBusinessIdentity():{id:`record-${Date.now()}`}), details: copy(UI.data.emptyDetails || {}) };
    if(!UI.model.businessProduction){UI.current.documentNo = `DJ${Date.now()}`; UI.current[UI.model.identity] = UI.current.documentNo;}
    UI.original = copy(UI.current); UI.editing = true; UI.dirty = false;
  }
  document.addEventListener('input', event => { if(event.target.matches('[data-create-source-reference]'))UI.current.referenceDocumentNo=event.target.value;if (event.target.closest('[data-ui="dataform"]')||event.target.matches('[data-create-source-reference]')) { UI.dirty = true; if(UI.model.businessProduction&&UI.model.kind==='edit')renderBusinessAssistant(UI.forms.get('main-form')?.collect() || UI.current); } });
  function applyBusinessTree(key){
    const config=UI.model.businessTree,table=UI.tables.get('main-table');if(!config||!table)return;
    const flat=nodes=>nodes.flatMap(n=>[n,...flat(n.children||[])]),node=flat(config.nodes).find(n=>n.id===key);
    table.contextFilters=(key===config.allKey||config.maintenance&&!node)?{}:{[config.field]:{operator:'native-in',values:node?flat([node]).map(n=>n.id):[]}};table.page=1;UI.resetNativeList?.(table);table.render();
  }
  UI.applyBusinessTree=applyBusinessTree;
  document.addEventListener('ui:tree', event => {
    if(UI.model.businessTree){applyBusinessTree(event.detail.key);UI.treeNodeActions?.refreshActionState?.();return;}
    if (UI.model.kind === 'tree-detail') {
      const rows = []; const walk = nodes => nodes.forEach(node => { rows.push(node); walk(node.children || []); }); walk(UI.data.tree);
      const node = rows.find(row => row.id === event.detail.key);
      if (node) { UI.current = { ...node, ...(UI.data.nodeDetails?.[node.id] || {}) }; UI.refresh(); }
    } else { const table = UI.tables.get('main-table'); table.contextFilters = { ...(UI.model.tables['main-table'].contextFilters||{}), ...(event.detail.key==='all'?{}:{treePath:{operator:'includes',value:event.detail.key}}) }; table.page = 1; table.render(); }
  });
  function requireRecordSelection(){
    const reason='请先选择要编辑的记录，再执行操作';
    UI.recordSelectionRequired=true;UI.editing=false;UI.dirty=false;UI.current={id:'',details:{}};UI.original=copy(UI.current);
    document.querySelectorAll('[data-ui="detail-layout"],[data-ui="assistant"],[data-business-record-content],[data-edit-only]').forEach(node=>{const show=isRecordSelectionFooter(node);node.hidden=!show;node.style.display=show?'':'none';});
    document.querySelectorAll('[data-action-unavailable],[data-action="record-edit"],[data-action="record-copy"],[data-action="record-save"]').forEach(node=>{node.disabled=true;node.setAttribute('aria-disabled','true');node.title=node.dataset.actionUnavailable||reason;});
    const panel=document.querySelector('[data-startup]');panel.textContent='请先选择要编辑的记录。';panel.dataset.recordSelectionRequired='';
    if(UI.model.routes?.list){const button=document.createElement('button');button.type='button';button.className='bip-button bip-primary';button.dataset.action='record-back';button.textContent='前往列表选择记录';panel.append(document.createTextNode(' '),button);}
    else for(const row of UI.records){const link=document.createElement('a'),url=new URL(location.href);url.searchParams.set('id',row.id);url.searchParams.set('mode','edit');link.href=url.href;link.className='bip-button';link.textContent=String(UI.model.businessProduction?(recordDisplayIdentity(row)?UI.displayFieldValue(recordDisplayCode(row)):UI.model.title):row[UI.model.identity]||row.id);panel.append(document.createTextNode(' '),link);}
    document.body.dataset.ready='true';document.body.dataset.recordSelectionRequired='true';
    if(window.parent!==window){window.addEventListener('message',event=>{if(event.source===window.parent&&event.data?.type==='delivery:request-leave')window.parent.postMessage({type:'delivery:leave-response',requestId:event.data.requestId,decision:'proceed'},'*');});window.parent.postMessage({type:'delivery:edit-ready'},'*');}
  }
  try {
    const boot = JSON.parse(document.getElementById('delivery-data').textContent);
    UI.model = boot.model; UI.bundle = boot.mock; UI.namespace = boot.namespace;
    UI.recordSchemas = Object.fromEntries(Object.entries(boot.mock.datasets).filter(([,data])=>data.recordSchema).map(([name,data])=>[name,copy(data.recordSchema)]));
    UI.data = UI.bundle.datasets[UI.model.dataset]; UI.records = UI.model.businessProduction?readBusinessRecords():templateDemo()?normalizeStatus(hydrate(UI.data)):readStaticRecords(hydrate(UI.data));
    UI.groupRelation = 'parent-child'; UI.transferRows = []; UI.editing = UI.model.kind === 'edit';
    const params = new URLSearchParams(location.search);
    if(UI.model.businessProduction&&params.get('embedded')==='1'&&window.parent!==window)UI.announcePageContext=()=>{
      const editor=UI.model.kind==='edit',creating=editor&&!!UI.businessCreating;
      // Publish the current page role, not an entry intent left over after browsing or saving.
      const mode=editor?(creating?(UI.editIntent?.mode==='copy'?'copy':'create'):'edit'):'';
      window.parent.postMessage({type:'delivery:page-context',page:UI.model.key,recordId:UI.current?.id,documentCode:recordDisplayCode(UI.current),creating,mode,kind:UI.model.kind},'*');
    };
    if(params.has('lookupToken')||params.has('lookupKey')||params.has('lookupValue')){
      const token=params.get('lookupToken');
      if(token&&(params.has('lookupKey')||params.has('lookupValue')||params.has('lookupId')||params.has('lookupLabelKey')||params.has('lookupLabelValue')))throw new Error('关联记录参数无效');
      const snapshot=token?readLinkedSnapshot(token,UI.model.key+'.html'):null;
      const key=snapshot?.key||params.get('lookupKey'),value=snapshot?.value||params.get('lookupValue');
      if(!UI.model.businessProduction||!['DetailPageTinperTemplate','DetailPageFlowTinperTemplate','DetailPageLayoutSwitchTinperTemplate'].includes(UI.model.templateKey)||key!==UI.model.identity||!value?.trim()||params.has('id'))throw new Error('关联记录参数无效');
      const linked=findForeignRecord(UI.records,key,value);if(snapshot)confirmLinkedSnapshot(token,snapshot,linked);UI.foreignLookup={key,value,id:linked.id};params.set('id',linked.id);
    }
    UI.editIntent={mode:params.get('mode')||(params.get('id')?'edit':'create'),id:params.get('id')||'',returnPage:Object.hasOwn(UI.model.detailReturnRoutes||{},params.get('returnPage'))?params.get('returnPage'):'',createSource:params.get('createSource')||'',createSourceLabel:params.get('createSourceLabel')||''};
    const theme = params.get('theme') || boot.theme;
    if(theme)document.body.dataset.theme=theme;
    if(params.get('embedded')==='1')document.body.dataset.embedded='true';
    if(params.get('composition')==='1'){document.body.dataset.compositionContent='true';document.body.dataset.compositionAssistant=params.get('assistant')||'external';}
    if(UI.model.businessProduction&&params.get('id')&&!UI.records.some(row=>row.id===params.get('id')))throw new Error('记录不存在：'+params.get('id'));
    if(UI.model.businessProduction&&UI.model.kind==='edit'&&!UI.model.treeRecord){
      if(!params.get('id')&&((!params.get('mode')&&!UI.model.allowedRecordModes?.includes('create'))||params.get('mode')==='edit')){requireRecordSelection();return;}
      const mode=UI.editIntent.mode;
      if(!['create','edit','copy'].includes(mode)||!UI.model.allowedRecordModes?.includes(mode))throw new Error(mode==='create'?'此页面不支持新增，请从详情选择记录':'当前页面不支持此操作');
      if(mode==='create'&&params.get('id'))throw new Error('新增不能指定已有记录');
    }
    if(UI.model.businessProduction&&!UI.model.treeRecord&&params.get('mode')==='edit'&&!params.get('id'))throw new Error('编辑需要记录');
    if(UI.model.businessProduction&&params.get('mode')==='copy'&&!params.get('id'))throw new Error('复制需要源记录');
    const compositionEmpty=params.get('composition')==='1'&&params.get('composition-empty')==='1';
    UI.current = compositionEmpty?{id:'__composition-empty__',details:{}}:copy(UI.records.find(row => row.id === params.get('id')) || (templateDemo() && UI.model.sampleRecord) || (!params.has('id') && UI.model.sampleRecord) || UI.records[0] || { id: 'empty', details: {} });
    UI.original = copy(UI.current); UI.dirty = false;
    if(UI.model.businessProduction&&UI.model.kind==='edit'&&UI.editIntent.mode==='edit'&&!canEditState(UI.current))throw new Error(editBlockReason(UI.current));
    if (!compositionEmpty && (params.get('mode') === 'create'||!templateDemo()&&UI.model.businessProduction&&UI.model.kind==='edit'&&!params.get('id'))) create();
    if(UI.businessCreating&&UI.editIntent.createSource){UI.current.creationSource=UI.editIntent.createSource;UI.current.creationSourceLabel=UI.editIntent.createSourceLabel||UI.editIntent.createSource;UI.original=copy(UI.current);}
    if (!compositionEmpty && params.get('mode') === 'copy') { UI.businessCreating=!!UI.model.businessProduction;if(UI.model.businessProduction){Object.assign(UI.current,newBusinessIdentity({resetManual:true}));delete UI.current[UI.recordCreationKey()];UI.original=copy(UI.current);}else if(!templateDemo()){UI.current.id=`record-${Date.now()}`;UI.current.documentNo=`DJ${Date.now()}`;UI.current[UI.model.identity]=UI.current.documentNo;} }
    if(compositionEmpty){UI.editing=false;UI.businessCreating=false;}
    if(UI.model.businessProduction&&UI.model.kind==='edit'&&params.has('draftId')){try{const draft=readBusinessDrafts().find(item=>item.id===params.get('draftId'));if(!draft)throw new Error('草稿不存在');if(!sameDraftContext(draft))throw new Error('草稿与当前编辑入口不匹配');applyBusinessDraft(draft,false);UI.businessDraftNotice='草稿已恢复，尚未保存到业务记录';}catch(error){UI.businessDraftNotice=error.message+'；未恢复草稿，当前记录未被覆盖';}}
    if(UI.model.treeRecord)UI.treeRecord.init(params);
    if(UI.model.businessTree?.maintenance)UI.treeNodeActions.init(params);
    UI.mount(); if(params.get('composition')==='1'&&params.get('assistant')==='internal'){const helper=document.querySelector('[data-ui=assistant]');if(helper){let manual=false;const toggle=helper.querySelector('[data-action=assistant-toggle]');toggle?.addEventListener('click',()=>manual=true);const fit=()=>{if(manual)return;const collapsed=innerWidth<760;helper.dataset.collapsed=String(collapsed);const rail=helper.querySelector('[data-assistant-rail]');if(rail)rail.setAttribute('aria-hidden',String(!collapsed));if(toggle){toggle.title=collapsed?'展开业务辅助区':'收起业务辅助区';toggle.setAttribute('aria-label',toggle.title);const glyph=toggle.querySelector('.bip-glyph');if(glyph)glyph.innerHTML='&#x'+UI.iconGlyphs[collapsed?'arrow-left':'arrow-right']+';';}};window.addEventListener('resize',fit);fit();}} if(UI.model.businessTree)applyBusinessTree(document.querySelector('[data-ui="source-tree"]').treeState.selected);renderIdentity(); renderRecords();if(UI.model.treeRecord)UI.treeRecord.refresh();if(UI.model.businessTree?.maintenance)UI.treeNodeActions.refresh();
    if(UI.model.businessProduction&&params.get('composition')==='1'&&window.parent!==window){
      const announce=()=>{const current=Object.hasOwn(UI,'compositionCurrent')?UI.compositionCurrent:UI.current,draft=UI.businessCreating&&!UI.records.some(row=>row.id===current?.id);window.parent.postMessage({type:'delivery:composition-context',record:draft||!UI.records.some(row=>row.id===current?.id)?null:current,draft},'*');};
      window.addEventListener('message',event=>{if(event.source!==window.parent)return;if(event.data?.type==='delivery:composition-connect'){announce();announceReady();return;}if(event.data?.type==='delivery:composition-selection-rollback'){UI.compositionCurrent=UI.records.find(row=>row.id===event.data.id)||UI.current;document.querySelectorAll('tr[data-row]').forEach(row=>row.dataset.currentRecord=String(row.dataset.row===UI.compositionCurrent.id));return;}if(['delivery:composition-propose-filter','delivery:composition-filter'].includes(event.data?.type)){const table=UI.tables.get('main-table'),fields=event.data.fields||[{field:event.data.field,value:event.data.value}],columns=UI.model.tables['main-table']?.columns||[];if(!table||fields.some(f=>!columns.some(c=>c.key===f.field)))return;const proposed={...table.relationshipFilters,...Object.fromEntries(fields.map(f=>[f.field,{operator:'native-in',values:f.value==null?[]:[f.value]}]))};const scope=UI.filterRows(UI.filterRows(UI.filterRows(table.rows,table.contextFilters||{}),proposed),table.query),selected=scope.filter(row=>table.selected.has(row.id)),rows=UI.sortRows(UI.filterRows(table.onlySelected&&selected.length?selected:scope,table.filters),table.sort);const record=rows.find(row=>row.id===(UI.compositionCurrent||UI.current)?.id)||rows[0]||null;if(event.data.type==='delivery:composition-propose-filter'){window.parent.postMessage({type:'delivery:composition-filter-proposal',requestId:event.data.requestId,record},'*');return;}table.relationshipFilters=proposed;UI.compositionCurrent=rows.find(row=>row.id===event.data.selectionId)||record;const index=rows.findIndex(row=>row.id===UI.compositionCurrent?.id);table.page=index<0?1:Math.floor(index/table.size)+1;UI.resetNativeList?.(table);table.render();document.querySelectorAll('#main-table tr[data-row]').forEach(row=>row.dataset.currentRecord=String(row.dataset.row===UI.compositionCurrent?.id));window.parent.postMessage({type:'delivery:composition-context',record:UI.compositionCurrent,filtered:true},'*');}});
      document.addEventListener('click',event=>{const row=event.target.closest('tr[data-row]');if(!row||row.closest('[data-ui=datatable]')?.id!=='main-table'||event.target.closest('button,input,a'))return;const record=UI.records.find(r=>r.id===row.dataset.row);if(record){UI.compositionCurrent=record;document.querySelectorAll('tr[data-row]').forEach(row=>row.dataset.currentRecord=String(row.dataset.row===record.id));window.parent.postMessage({type:'delivery:composition-context',record,selection:true},'*');}});announce();
      // Boot is finished only now. Readiness is re-assertable rather than a single
      // post the parent might miss while its own listener is still installing.
      const announceReady=()=>window.parent.postMessage({type:'delivery:composition-ready',page:UI.model.key,template:UI.model.templateKey||UI.model.kind,records:UI.records.length},'*');
      announceReady();
    }
    if((UI.model.businessProduction||templateDemo()==='edit')&&UI.model.kind==='edit'&&window.parent!==window){
      window.addEventListener('message',event=>{
        if(event.source!==window.parent||event.data?.type!=='delivery:request-leave')return;
        const request=event.data;if(!['replace','close'].includes(request.operation))return;
        const reply=decision=>window.parent.postMessage({type:'delivery:leave-response',requestId:request.requestId,decision},'*');
        if(UI.businessBusy){reply('cancel');return;}
        if(!UI.editing||!UI.dirty){reply('proceed');return;}
        if(request.operation==='replace'){
          const next=new URL(request.url),id=next.searchParams.get('id')||'',mode=next.searchParams.get('mode')||(id?'edit':'create');
          const same=UI.businessCreating?mode===UI.editIntent.mode&&id===UI.editIntent.id:mode==='edit'&&id===UI.current.id;
          if(next.pathname===location.pathname&&same){reply('reuse');return;}
        }
        let confirmed=false;const dialog=UI.confirm('放弃未保存修改',request.operation==='close'?'尚有未保存修改，确定放弃并关闭页签？':'尚有未保存修改，确定放弃并打开其他单据？',()=>{UI.current=copy(UI.original);UI.dirty=false;UI.refresh();confirmed=true;reply('proceed');});
        if(params.get('composition')==='1')window.parent.postMessage({type:'delivery:leave-pending',requestId:request.requestId},'*');
        dialog.addEventListener('close',()=>{if(!confirmed)reply('cancel');},{once:true});
      });
      window.parent.postMessage({type:'delivery:edit-ready'},'*');
    }
    if(UI.model.businessProduction)window.addEventListener('storage',event=>{
      const datasets=new Set([UI.model.dataset,...(UI.model.receiptLinks||[]).flatMap(rule=>[rule.orderEntity,rule.receiptEntity]),...(UI.model.foreignEditBindings||[]).filter(binding=>binding.targetLabelKey).map(binding=>binding.entity)]);
      if(event.key!==null&&![...datasets].some(name=>event.key===`${UI.namespace}:records:${name}`)||UI.editing)return;
      try{refreshBusinessRecords();}catch(error){recordReadError(error,UI.foreignLookup?'关联记录已失效，详情已隐藏':'当前页面保留上次成功读取的内容');}
    });
    document.querySelectorAll('[data-change="search-scheme"]').forEach(select => UI.read(`schemes:${UI.model.key}`, []).forEach(scheme => select.add(new Option(scheme.name, scheme.id))));
    if(compositionEmpty&&!UI.model.treeRecord){document.querySelectorAll('[data-ui=detail-layout],[data-record-empty],[data-ui=assistant],[data-edit-only]').forEach(node=>node.hidden=true);const message=document.createElement('p');message.dataset.compositionEmpty='';message.setAttribute('role','status');message.textContent='暂无匹配记录';const area=document.querySelector('[data-pane=content]')||document.querySelector('main');area.append(message);}
    const detailTab=params.get('detailTab');if(UI.model.tabs?.some(tab=>tab.key===detailTab))document.querySelector('[data-tabs="detail"] [data-tab="'+CSS.escape(detailTab)+'"]')?.click();
    document.querySelector('[data-startup]').remove(); document.body.dataset.ready = 'true';
    UI.announcePageContext?.();
    if(UI.businessDraftNotice)UI.message(UI.businessDraftNotice,'warning',0);
    UI.drainCarriedMessage?.();   // 上一页寄存给这一页的成功反馈，在页面就绪后取用一次
  } catch (error) {
    if(UI.model?.businessProduction){
      UI.businessStartupFailed=true;UI.businessStartupError=error.message+'；请从列表重新打开';
      if(['detail','flow','switch','edit'].includes(UI.model.kind)){
        document.querySelectorAll('[data-ui="detail-layout"],[data-ui="assistant"],[data-business-record-content],[data-edit-only]').forEach(node=>{node.hidden=true;node.style.display='none';});
        document.querySelectorAll('[data-action="record-edit"],[data-action="record-copy"],[data-action="record-create"],[data-action="record-save"],[data-action="record-save-new"],[data-tree-record-action],[data-action="draft-open"],[data-action="refresh"],[data-action-unavailable]').forEach(node=>{
          node.disabled=true;node.setAttribute('aria-disabled','true');node.title=node.dataset.actionUnavailable||UI.businessStartupError;
        });
      }
    }
    UI.error(error);
  }
})(window.DeliveryUI);
