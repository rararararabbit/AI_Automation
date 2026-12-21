(function(UI){
  const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
  const e=value=>UI.escape(value??'');
  const numeric=field=>['number','money'].includes(field.type);
  const temporal=field=>field.control==='temporal'||field.type==='date';
  const precision=field=>field.precision??(field.type==='money'?field.scale:undefined);
  const fixedMoney=field=>field.type==='money'&&!field.percentage&&precision(field)===2;
  const rich=field=>field.control||temporal(field)||precision(field)!=null||field.percentage||field.unit||field.unitSource;
  const empty=value=>value==null||typeof value==='string'&&value.trim()===''||Array.isArray(value)&&value.length===0;
  const arrayField=field=>field.reference?.multiple===true||field.temporal?.range===true;
  const usesSelect=field=>field.control==='period'||field.control==='reference'&&(!field.reference?.kind||field.reference.kind==='list');
  const findOption=(field,value)=>(UI.documentReference?.flatten(field.options).map(node=>node.option)||field.options||[]).find(option=>optionValue(option)===String(value));
  const optionValue=option=>String(typeof option==='object'?option.value:option);
  const optionLabel=option=>String(typeof option==='object'?option.label??option.value:option);
  const states=record=>{try{const value=JSON.parse(record.prototypeFieldState||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}};
  const saveStates=(record,value)=>{record.prototypeFieldState=JSON.stringify(value);};
  function style(){
    if(document.getElementById('bip-document-field-style'))return;
    const node=document.createElement('style');node.id='bip-document-field-style';
    node.textContent='.bip-document-control{display:flex;align-items:center;gap:4px;min-width:0;width:100%}.bip-document-control>input:not([type=hidden]){min-width:0;width:100%}.bip-document-reference{width:100%;text-align:left;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px;background:#fff;border:1px solid #d9d9d9;border-radius:4px;padding:4px 10px;color:#333}.bip-document-reference:focus-visible{outline:2px solid var(--color-primary,#e60012);outline-offset:1px}.bip-document-reference>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.bip-document-unit{flex:none;color:#666;font-size:12px}.bip-document-hint{display:block;white-space:normal;overflow-wrap:anywhere;color:#986000;font-size:11px;line-height:18px}.bip-document-hint button{color:var(--color-primary,#e60012);border:0;background:transparent;padding:0 3px;cursor:pointer}.bip-document-control .bip-detail-cell-input{min-height:28px}';
    document.head.append(node);
  }
  function plainDisplay(field,value,renderIndexes){
    if(empty(value))return UI.model?.businessProduction?'空':'';
    if(field.control==='reference'&&UI.documentReference)return UI.documentReference.display(field,value,renderIndexes);
    if(temporal(field)&&UI.documentTemporal)return UI.documentTemporal.display(field,value);
    if(field.options){const item=findOption(field,value);return item?optionLabel(item):field.control==='period'?String(value)+'（历史值）':String(value);}
    if(typeof value!=='boolean'&&field.percentage&&Number.isFinite(Number(value))){const amount=Number(value)*(field.percentage.storage==='ratio'?100:1);return amount.toLocaleString('en-US',{maximumFractionDigits:field.percentage.decimals??2,useGrouping:false})+'%';}
    if(numeric(field)&&typeof value==='string'&&!field.percentage&&Number.isInteger(precision(field))){
      try{const shown=UI.experimentalFormatAmount(value,precision(field));return field.type==='money'?shown:shown.replaceAll(',','');}catch{return value;}
    }
    if(typeof value!=='boolean'&&numeric(field)&&precision(field)!=null&&Number.isFinite(Number(value)))return Number(value).toLocaleString('en-US',{minimumFractionDigits:field.type==='money'||field.readonly===true||field.editable===false?precision(field):0,maximumFractionDigits:precision(field),useGrouping:field.type==='money'});
    return value;
  }
  const scopeFields=context=>context.fields|| (context.tableId?UI.tables.get(context.tableId)?.columns||[]:(UI.model.groups||[]).flatMap(group=>group.fields||[]));
  function unitStatus(field,record,fields){
    if(!field.unitSource)return {unit:field.unit||''};
    const source=field.unitSource,reference=(fields||[]).find(item=>item.key===source.reference),selected=record?.[source.reference];
    if(empty(selected))return {unit:source.mode==='fixed'?field.unit||'':''};
    const option=reference?findOption(reference,selected):undefined,value=option?.data?.[source.from],provided=typeof value==='string'?value:'';
    if(!provided)return {unit:source.mode==='fixed'?field.unit||'':'',warning:'候选未配置单位，待确认'};
    if(source.mode==='per-row')return {unit:provided,source:reference.optionSource?.label||'配置的行级单位'};
    return provided===field.unit?{unit:field.unit}:{unit:field.unit,warning:'单位待确认：候选为 '+provided+'，原字段为 '+field.unit,provided};
  }
  function display(field,value,record,fields,renderIndexes){
    const shown=plainDisplay(field,value,renderIndexes);
    if(!field.unitSource||empty(value))return shown;
    const state=unitStatus(field,record,fields);
    return shown+(state.unit?' '+state.unit:'')+(state.warning?'（单位待确认）':'');
  }
  // Pad the edit text without rounding excess digits or converting decimal strings through Number.
  function moneyInputValue(value){
    const text=String(value);
    const match=/^([+-]?)(\d*)(?:\.(\d{0,2}))?$/.exec(text);
    if(!match||(!match[2]&&!match[3]))return text;
    return match[1]+(match[2]||'0')+'.'+(match[3]||'').padEnd(2,'0');
  }
  function inputValue(field,value){
    if(arrayField(field))return JSON.stringify(empty(value)?[]:value);
    if(empty(value))return '';
    if(field.percentage&&Number.isFinite(Number(value)))return String(Number((Number(value)*(field.percentage.storage==='ratio'?100:1)).toFixed(field.percentage.decimals??2)));
    return fixedMoney(field)?moneyInputValue(value):String(value);
  }
  function parse(field,value){
    if(arrayField(field)){if(Array.isArray(value))return [...value];try{const parsed=JSON.parse(value);return Array.isArray(parsed)?parsed:value;}catch{return value;}}
    if(!numeric(field))return value;
    if(value==null||String(value).trim()==='')return '';
    const result=Number(value);if(!Number.isFinite(result))return value;
    if(fixedMoney(field)&&/\.\d{3,}$/.test(String(value).trim()))return value;
    return field.percentage?.storage==='ratio'?Number((result/100).toPrecision(15)):result;
  }
  function original(record){
    if(!record)return {};
    if(UI.dialogFieldOriginals?.has(record))return UI.dialogFieldOriginals.get(record);
    if(record.id===UI.original?.id)return UI.original;
    return Object.values(UI.original?.details||{}).flat().find(row=>row.id===record.id)||{};
  }
  function validate(field,value,record){
    if(value!=null&&field.control==='reference'&&UI.documentReference){const error=UI.documentReference.validate(field,value,original(record)?.[field.key]);if(error)return error;}
    if(value!=null&&temporal(field)&&UI.documentTemporal){const error=UI.documentTemporal.validate(field,value);if(error)return error;}
    if(empty(value))return null;
    if(field.control==='period'){
      const option=field.options?.find(option=>optionValue(option)===String(value));
      if((!option||option.disabled)&&String(original(record)?.[field.key]??'')!==String(value))return '请选择开放的'+field.label+'；历史值可保留但不能新选';
    }
    if(numeric(field)&&typeof value==='string'&&!field.percentage&&Number.isInteger(precision(field))){
      if(!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value))return field.label+'请输入有效的十进制数字';
      if((value.split('.')[1]||'').length>precision(field))return field.label+'最多保留'+precision(field)+'位小数';
      try{UI.experimentalFormatAmount(value,precision(field));}catch{return field.label+'超出支持的数值范围';}
      return null;
    }
    if(fixedMoney(field)&&typeof value==='string'&&/\.\d{3,}$/.test(value.trim()))return field.label+'最多保留2位小数';
    if(numeric(field)&&Number.isFinite(Number(value))&&precision(field)!=null){
      const scaled=Number(value)*10**precision(field);
      if(Number.isFinite(scaled)&&Math.abs(scaled-Math.round(scaled))>Math.max(1e-7,Math.abs(scaled)*Number.EPSILON*4)){
        const decimals=precision(field)-(field.percentage?.storage==='ratio'?2:0);
        return decimals<0?field.label+'请输入'+10**(-decimals)+'%的整数倍':field.label+'最多保留'+decimals+'位小数';
      }
    }
    return null;
  }
  function scope(target){
    const key=target.dataset.documentField,tableId=target.dataset.documentTable,rowId=target.dataset.documentRow;
    if(tableId){const table=UI.tables.get(tableId),row=table?.rows.find(item=>item.id===rowId),fields=table?.columns||[];return {field:fields.find(item=>item.key===key),fields,record:row,table};}
    const form=UI.dialogForms?.get(target.closest('[data-dialog-form]'));
    if(form)return {field:form.fields.find(item=>item.key===key),fields:form.fields,record:form.record,table:null,form};
    const fields=(UI.model.groups||[]).flatMap(group=>group.fields||[]);
    return {field:fields.find(item=>item.key===key),fields,record:UI.current,table:null};
  }
  function attrs(field,context={}){
    return 'data-document-field="'+e(field.key)+'"'+(context.tableId?' data-document-table="'+e(context.tableId)+'" data-document-row="'+e(context.rowId)+'"':'');
  }
  function hint(field,record,context={}){
    const state=states(record)[field.key],messages=[];
    if(state?.kind==='manual'&&own(state,'suggestion'))messages.push('<span class="bip-document-hint">已保留手改值'+(!field.disabled&&!field.readonly&&field.editable!==false&&UI.editing!==false?'<button type="button" data-action="document-use-default" '+attrs(field,context)+'>采用新默认</button>':'')+'</span>');
    if(state?.kind==='missing')messages.push('<span class="bip-document-hint">候选未配置此值，请补充</span>');
    const unit=unitStatus(field,record,scopeFields(context));if(unit.warning)messages.push('<span class="bip-document-hint" data-unit-conflict="true">'+e(unit.warning)+'</span>');
    return messages.join('');
  }
  function control(field,value,id,record,context={}){
    if(!rich(field))return null;style();
    const attributes=attrs(field,context),label=e(field.label);
    if(usesSelect(field)){
      const caption=field.control==='period'&&!empty(value)&&!findOption(field,value)?String(value)+'（历史值）':field.caption;
      return UI.selectMarkup({...field,key:context.tableId?undefined:field.key,label:field.label+(context.rowId?' '+context.rowId:''),caption},value,id,attributes)+hint(field,record,context);
    }
    if(field.control==='reference'&&['table','tree-table'].includes(field.reference?.kind))return UI.referenceInputMarkup({...field,key:context.tableId?undefined:field.key,label:field.label+(context.rowId?' '+context.rowId:'')},value,id,attributes)+hint(field,record,context);
    if(temporal(field))return UI.documentTemporal.markup({...field,key:context.tableId?undefined:field.key,label:field.label+(context.rowId?' '+context.rowId:'')},value,id,attributes,context)+hint(field,record,context);
    if(field.control==='reference'){
      const shown=empty(value)?field.placeholder??'':display(field,value);
      return '<span class="bip-document-control"><input type="hidden" '+(!context.tableId?'name="'+e(field.key)+'" ':'')+'value="'+e(inputValue(field,value))+'" '+attributes+'><button type="button" id="'+e(id)+'" class="bip-document-reference" data-action="'+(field.control==='temporal'?'document-temporal-open':'document-reference-open')+'" '+attributes+' role="combobox" aria-expanded="false" aria-haspopup="dialog" aria-label="选择'+label+'" '+(field.disabled||field.readonly||field.editable===false?'disabled':'')+'><span>'+e(shown)+'</span><span class="bip-glyph" aria-hidden="true">&#xe609;</span></button></span>'+hint(field,record,context);
    }
    if(numeric(field)){
      const moneyFormat=fixedMoney(field)?' data-money-scale="2"':'';
      const events=context.tableId?' data-input="cell-edit" data-change="cell-edit" data-row="'+e(context.rowId)+'" data-key="'+e(field.key)+'"':' name="'+e(field.key)+'"';
      const unit=field.percentage?'%':unitStatus(field,record,scopeFields(context)).unit;
      return '<span class="bip-document-control"><input class="'+(context.tableId?'bip-detail-cell-input':'yd-input')+'" id="'+e(id)+'" type="text" inputmode="decimal" aria-label="'+label+(context.rowId?' '+e(context.rowId):'')+'" value="'+e(inputValue(field,value))+'" '+attributes+events+moneyFormat+(field.disabled?' disabled':'')+'>'+ (unit?'<span class="bip-document-unit">'+e(unit)+'</span>':'')+'</span>'+hint(field,record,context);
    }
    return null;
  }
  function markManual(record,key,fields){
    if(!fields.some(field=>(field.backfill||[]).some(rule=>rule.to===key)))return;
    const state=states(record);state[key]={kind:'manual'};saveStates(record,state);
  }
  function applyBackfill(record,field,option,fields,previous){
    const state=states(record),prior=findOption(field,previous),notes=[];
    for(const rule of field.backfill||[]){
      const target=fields.find(item=>item.key===rule.to);if(!target)continue;
      const found=!!option?.data&&own(option.data,rule.from),next=found?option.data[rule.from]:'';
      const existing=state[rule.to],priorHas=!!prior?.data&&own(prior.data,rule.from);
      const manual=existing?.kind==='manual'||(!existing&&!empty(record[rule.to])&&(!priorHas||String(record[rule.to])!==String(prior.data[rule.from])));
      const provenance={reference:field.key,option:option?optionValue(option):'',source:field.optionSource?.label||'声明的候选数据',from:rule.from};
      if(manual&&rule.policy!=='always'&&!target.readonly&&target.editable!==false){state[rule.to]={kind:'manual',suggestion:next,suggestionMissing:!found,...provenance};notes.push(target.label+'已保留手改值');continue;}
      record[rule.to]=next;state[rule.to]={kind:found?'auto':'missing',...provenance};if(!found)notes.push(target.label+'未配置，旧自动值已清除');
    }
    saveStates(record,state);return notes;
  }
  function rerender(context){
    if(context.form){context.form.render();return;}
    if(context.table)context.table.render();
    else UI.forms.get('main-form')?.render();
    UI.refreshDetailTotal?.();UI.dirty=true;
  }
  function commitControl(context,value,previous=context.record[context.field.key],{keepOpen=false}={}){
    const {field,record}=context;if(!context.table)Object.assign(record,context.form?.collect()||UI.forms.get('main-form')?.collect()||{});
    record[field.key]=value;
    const notes=field.control==='reference'&&!field.reference?.multiple?applyBackfill(record,field,findOption(field,value),context.fields,previous):[];
    markManual(record,field.key,context.fields);
    notes.push(...context.fields.map(item=>unitStatus(item,record,context.fields).warning).filter(Boolean));
    if(keepOpen){if(!context.form){UI.refreshDetailTotal?.();UI.dirty=true;}}else rerender(context);
    if(notes.length)UI.message(notes.join('；'),'warning');
  }
  function openControl(target,kind){
    const context=scope(target),{field,record}=context;if(!field||!record||field.disabled||field.readonly||field.editable===false||!context.form&&UI.editing===false)return null;
    target.setAttribute('aria-expanded','true');
    const root=target.closest?.('[data-dialog-form],[data-ui="dataform"],[data-ui="datatable"]')||context.table?.root,id=target.id;
    const returnFocus=()=>{
      const next=target.isConnected?target:id&&root?.querySelector('#'+CSS.escape(id));
      const current=next&&scope(next);
      return current?.record===record&&current.field?.key===field.key?next:null;
    };
    const picker=kind==='temporal'?UI.documentTemporal:UI.documentReference;
    const dialog=picker?.open(field,record[field.key]??(arrayField(field)?[]:''),{anchor:target,returnFocus,required:field.required||field.requiredOnCreate&&UI.businessCreating,onConfirm(value,options){commitControl(context,value,record[field.key],options);}});
    dialog?.addEventListener('close',()=>{target.setAttribute('aria-expanded','false');returnFocus()?.setAttribute('aria-expanded','false');});return dialog;
  }
  function openPicker(target){
    const {field}=scope(target);
    if(field?.control==='reference'&&!usesSelect(field)&&UI.documentReference)return openControl(target,'reference');
  }
  document.addEventListener('focusout',event=>{
    const input=event.target;
    if(input.matches?.('input[data-money-scale="2"]'))input.value=moneyInputValue(input.value);
  });
  document.addEventListener('change',event=>{
    const target=event.target;
    if(!target.matches?.('input[type="hidden"][data-document-field]')||!target.closest('[data-ui="select"],[data-ui="document-temporal"]'))return;
    const context=scope(target),{field,record}=context;
    if(!field||!record||!(usesSelect(field)||field.control==='reference'&&['table','tree-table'].includes(field.reference?.kind)||temporal(field))||field.disabled||field.readonly||field.editable===false||!context.form&&UI.editing===false)return;
    let previous=record[field.key];
    if(['select','reference-input','temporal'].includes(event.detail?.source))previous=event.detail.priorValue;
    else if(target.dataset.selectPreviousValue!=null){try{previous=JSON.parse(target.dataset.selectPreviousValue);}catch{}}
    const value=parse(field,target.value),error=validate(field,value,record);
    if(error){target.value=inputValue(field,previous);UI.message(error,'warning');return;}
    commitControl(context,value,previous,{keepOpen:usesSelect(field)&&field.reference?.multiple===true});
  });
  function disclosureHost(){
    if(!window.isSecureContext||!['https:','http:'].includes(location.protocol))return null;
    try{return window.PrototypeBuilderDisclosure||(window.parent!==window&&window.parent.location.origin===location.origin?window.parent.PrototypeBuilderDisclosure:null);}
    catch{return null;}
  }
  let concealDisclosure=null,disclosureSequence=0;
  const eye=visible=>'<span class="bip-glyph" aria-hidden="true">&#x'+(visible?'e692':'e69c')+';</span>';
  UI.protectedDisplayMarkup=(field,raw,id)=>{
    const policy=field.protectedDisplay,shown=UI.safeMaskedValue(policy.format,raw)?raw||'空':'••••';
    const label='申请查看'+field.label+'原值';
    const trigger=policy.reveal==='host'&&raw&&id&&typeof disclosureHost()?.read==='function'
      ?'<button type="button" class="bip-cell-link bip-disclosure-eye" data-action="protected-reveal" aria-pressed="false" data-field="'+e(field.key)+'" data-id="'+e(id)+'" aria-label="'+e(label)+'" title="'+e(label)+'">'+eye(false)+'</button>':'';
    return '<span data-protected-value>'+e(shown)+'</span>'+trigger;
  };
  UI.on('protected-reveal',async target=>{
    if(target.getAttribute('aria-pressed')==='true'){concealDisclosure?.();return;}
    const host=disclosureHost();if(typeof host?.read!=='function'||target.disabled)return;
    const key=target.dataset.field,id=target.dataset.id,cell=target.previousElementSibling;
    const fields=[...(UI.model.groups||[]).flatMap(g=>g.fields||[]),...(UI.model.tables?.['main-table']?.columns||[])];
    const field=fields.find(f=>f.key===key&&f.protectedDisplay?.reveal==='host');
    if(!field||!cell?.hasAttribute('data-protected-value')||!UI.records?.some(row=>row.id===id))return;
    concealDisclosure?.();const sequence=++disclosureSequence,masked=cell.textContent,label=target.getAttribute('aria-label');target.disabled=true;
    try{
      const request={dataset:UI.model.dataset,recordId:id,fieldKey:key},answer=await host.read(request);
      if(sequence!==disclosureSequence||!target.isConnected||!target.getClientRects().length||document.hidden)return;
      if(!answer||answer.dataset!==request.dataset||answer.recordId!==id||answer.fieldKey!==key||typeof answer.value!=='string'||!answer.value||answer.value.length>4096)throw Error();
      cell.textContent=answer.value;target.innerHTML=eye(true);target.setAttribute('aria-pressed','true');target.setAttribute('aria-label','隐藏'+field.label+'原值');target.title='隐藏'+field.label+'原值';
      const conceal=()=>{
        cell.textContent=masked;target.innerHTML=eye(false);target.setAttribute('aria-pressed','false');target.setAttribute('aria-label',label);target.title=label;
        observer.disconnect();document.removeEventListener('visibilitychange',check);window.removeEventListener('pagehide',conceal);concealDisclosure=null;
      };
      const check=()=>{if(document.hidden||!target.isConnected||!target.getClientRects().length)conceal();};
      const observer=new MutationObserver(check);
      observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class']});
      document.addEventListener('visibilitychange',check);window.addEventListener('pagehide',conceal);concealDisclosure=conceal;
    }catch{if(sequence===disclosureSequence)UI.message('当前无法查看原值，已保留脱敏显示','warning');}
    finally{target.disabled=false;}
  });
  UI.on('document-reference-open',openPicker);
  UI.on('document-reference-key',(target,event)=>{if(['Enter',' ','ArrowDown'].includes(event.key)){event.preventDefault();openPicker(target);}});
  UI.on('document-temporal-open',target=>openControl(target,'temporal'));
  UI.on('document-use-default',target=>{
    const context=scope(target);if(!context.field||!context.record||context.field.disabled||context.field.readonly||context.field.editable===false||!context.form&&UI.editing===false)return;
    if(!context.table)Object.assign(context.record,context.form?.collect()||UI.forms.get('main-form')?.collect()||{});
    const state=states(context.record),item=state[context.field.key];if(!item||!own(item,'suggestion'))return;
    context.record[context.field.key]=item.suggestion;state[context.field.key]={...item,kind:item.suggestionMissing?'missing':'auto'};delete state[context.field.key].suggestion;delete state[context.field.key].suggestionMissing;saveStates(context.record,state);rerender(context);
  });
  document.addEventListener('input',event=>{
    const target=event.target;if(!target.closest('[data-ui="dataform"]')||!target.name)return;
    const fields=(UI.model.groups||[]).flatMap(group=>group.fields||[]),field=fields.find(item=>item.key===target.name);if(field)markManual(UI.current,field.key,fields);
  });
  style();
  UI.documentFields={rich,fixedMoney,usesSelect,display,unitStatus,inputValue,parse,validate,control,markManual,applyBackfill,hint};
})(window.DeliveryUI);
