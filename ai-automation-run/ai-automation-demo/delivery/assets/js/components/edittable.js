(function (UI) {
  const owner = target => UI.tables.get(target.closest('[data-ui="datatable"]')?.id || target.dataset.target);
  const cellInputs=table=>[...table.root.querySelectorAll('[data-change="cell-edit"],input[type="hidden"][data-document-field]')].filter(input=>input.matches('input,select,textarea')&&input.closest('[data-ui="datatable"]')===table.root);
  const visibleCellControl=input=>input.closest('[data-ui="select"]')?.querySelector('.bip-form-select-trigger')||input.closest('[data-ui="document-temporal"]')?.querySelector('[data-temporal-input]')||input.closest('.bip-document-control')?.querySelector('button')||input;
  const ruleRendering=new WeakSet();
  function renderWithCellFocus(table,input){
    if(ruleRendering.has(table))return;
    const active=document.activeElement,restore=input===active||input.closest('.bip-detail-cell-editor')?.contains(active);
    const row=input.dataset.documentRow??input.dataset.row,key=input.dataset.documentField??input.dataset.key,start=input.selectionStart,end=input.selectionEnd,direction=input.selectionDirection;
    ruleRendering.add(table);
    try{
      table.render();
      if(!restore)return;
      let next=cellInputs(table).find(node=>(node.dataset.documentRow??node.dataset.row)===row&&(node.dataset.documentField??node.dataset.key)===key);
      if(!next)return;
      if(active===input&&input.matches('input:not([type="hidden"]),textarea')&&next.tagName===input.tagName&&next.type===input.type){next.replaceWith(input);next=input;}
      const control=visibleCellControl(next);control.focus({preventScroll:true});
      if(control===next&&typeof start==='number')try{next.setSelectionRange(start,end,direction);}catch{}
    }finally{ruleRendering.delete(table);}
  }
  function cellError(input,error,{focus=false,report=false}={}){
    const control=visibleCellControl(input),invalid=String(!!error);input.setAttribute('aria-invalid',invalid);input.setCustomValidity?.(error||'');control.setAttribute('aria-invalid',invalid);
    if(control!==input){
      let message=input.cellErrorMessage;
      if(error&&!message?.isConnected){
        message=document.createElement('span');message.className='yd-error block';message.id=control.id+'-error';message.dataset.cellError='';
        const wrapper=input.closest('[data-ui="select"],[data-ui="document-temporal"],.bip-document-control');wrapper.after(message);input.cellErrorMessage=message;
      }
      if(message){
        message.textContent=error||'';message.hidden=!error;
        for(const node of [input,control]){
          const ids=new Set((node.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));
          error?ids.add(message.id):ids.delete(message.id);
          ids.size?node.setAttribute('aria-describedby',[...ids].join(' ')):node.removeAttribute('aria-describedby');
        }
      }
    }
    if(focus||error&&report&&control!==input){control.focus();control.scrollIntoView({block:'nearest'});}
    if(error&&report&&control===input)input.reportValidity?.();
    return control;
  }
  UI.syncCellValidation=table=>{
    const errors=new Map();if(!UI.model.businessProduction)return errors;
    const rows=new Map(table.rows.map(row=>[row.id,row]));
    for(const input of cellInputs(table)){
      const rowId=input.dataset.documentRow??input.dataset.row,key=input.dataset.documentField??input.dataset.key,row=rows.get(rowId);
      if(!row)continue;const fields=UI.detailValidationFields(table,row);if(!fields.some(field=>field.key===key))continue;
      if(!errors.has(rowId))errors.set(rowId,UI.validateFields(fields,row));
      cellError(input,errors.get(rowId)[key]||'');
    }
    return errors;
  };
  UI.on('cell-edit', (target,event) => {
    if(UI.standardEdit?.native())return UI.standardEdit.editCell(owner(target),target);
    const table = owner(target);if(!table||ruleRendering.has(table))return;
    const column = table.columns.find(c => c.key === target.dataset.key);
    const row = table.rows.find(item => item.id === target.dataset.row);
    if(!column||!row||!UI.detailColumnVisible(column,row)||!UI.detailColumnEditable(column,row))return;
    let value = target.value;
    if(UI.model.businessProduction){
      const numeric=['number','money'].includes(column.type);
      const sourceRules=(UI.model.experimentalFormulaRules||[]).filter(rule=>rule.source===table.root.dataset.source);
      const formulaRules=sourceRules.filter(rule=>UI.detailRuleOperands(rule.formula).includes(column.key)||UI.detailFormulaController(rule.formula,column.key));
      const previous=row[column.key];
      row[column.key]=numeric&&(sourceRules.some(rule=>UI.detailRuleOperands(rule.formula).includes(column.key)||rule.formula.op==='case-sum'&&rule.target===column.key)||UI.detailConditionField('row',column.key,table.root.dataset.source))?value:(UI.documentFields?.rich(column)?UI.documentFields.parse(column,value):numeric&&value.trim()!==''&&Number.isFinite(Number(value))?Number(value):value);
      UI.documentFields?.markManual(row,column.key,table.columns);
      if(formulaRules.length){
        for(const rule of formulaRules){
          if(rule.formula.op==='case-sum'&&rule.formula.field===column.key&&previous!==row[column.key]&&(UI.detailFormulaBranch(rule.formula,{[column.key]:previous})||!rule.formula.manualValues.includes(row[column.key])))row[rule.target]='';
          try{row[rule.target]=UI.experimentalComputeFormula(row,rule);}catch(error){row[rule.target]='';}
        }
        for(const rule of formulaRules){const cell=table.root.querySelector(`[data-computed-row="${CSS.escape(row.id)}"][data-computed-key="${CSS.escape(rule.target)}"]`);if(cell)cell.textContent=UI.isEmptyValue(row[rule.target])?'空':UI.experimentalFormatAmount(row[rule.target],rule.formula.scale);}
      }
      UI.refreshDetailTotal();UI.dirty=true;
      const error=UI.validateFields([UI.detailValidationField(column)],row)[column.key];
      cellError(target,error,{report:event?.type==='change'});
      if(!event?.isComposing&&(previous!==row[column.key]||event?.type==='compositionend')&&(table.columns.some(field=>field.visibleWhen?.scope==='row'&&field.visibleWhen.field===column.key)||formulaRules.some(rule=>UI.detailFormulaController(rule.formula,column.key))))renderWithCellFocus(table,target);
      return;
    }
    if ((column.required && value === '') || ((column.type === 'number' || column.type === 'money') && value !== '' && (!Number.isFinite(Number(value)) || (column.min != null && Number(value) < column.min)))) {
      cellError(target,`请填写有效的${column.label}`,{report:true}); return;
    }
    cellError(target,''); row[column.key] = value;
    UI.documentFields?.markManual(row,column.key,table.columns);
    UI.dirty = true; table.render();
  });
  document.addEventListener('compositionend',event=>{if(UI.model?.businessProduction&&event.target.matches?.('[data-change="cell-edit"]'))UI.actions.get('cell-edit')(event.target,event);});
  UI.on('row-add', target => {
    if(UI.standardEdit?.native())return UI.standardEdit.addRow(owner(target),target.dataset.insert==='true');
    const table = owner(target); const row = { ...Object.fromEntries(table.columns.map(column => [column.key, column.default ?? ''])), ...UI.model.tables[table.root.id].defaultRow };
    row.id = `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const index = target.dataset.insert === 'true' ? table.rows.findIndex(item => table.selected.has(item.id)) : -1;
    const rows = [...table.rows]; rows.splice(index < 0 ? rows.length : index, 0, row); UI.setRows(table.root.dataset.source, rows);
    table.query = {}; table.filters = {}; table.sort = null; table.onlySelected = false;
    table.page = Math.floor((index < 0 ? rows.length - 1 : index) / table.size) + 1; table.render(); UI.dirty = true; if(UI.model.sourceDetail)UI.message(target.dataset.insert==='true'?'已插入一行':'已新增一行');
  });
  UI.on('row-delete', target => {
    if(UI.standardEdit?.native())return UI.standardEdit.deleteRows(owner(target));
    const table = owner(target); if (!table.selected.size) return UI.message('请至少选择一条数据', 'warning');
    UI.confirm(UI.model.sourceDetail?'确认删除':'删除明细', UI.model.sourceDetail?'确认删除选中的明细行？':`确定删除已选的 ${table.selected.size} 条明细？`, () => {
      UI.setRows(table.root.dataset.source, table.rows.filter(row => !table.selected.has(row.id))); table.selected.clear(); table.render(); UI.dirty = true;
    });
  });
  let errorOpener=null,errorRecord=null,errorDialog=null;
  function documentIssues(){
    const issues=[];
    for(const [id,form] of UI.forms){
      const root=document.getElementById(id);if(!root)continue;
      const values=form.collect();
      for(const group of UI.model.groups||[]){
        const fields=group.fields.filter(field=>!field.readonly&&!field.disabled);
        const errors=UI.validateFields(fields,values);
        for(const field of fields)if(errors[field.key])issues.push({
          label:[group.title,field.label,errors[field.key]].join(' · '),
          focus(){
            const input=[...root.querySelectorAll('[name]')].find(node=>node.name===field.key);
            if(input){const grid=input.closest('.yd-form-grid');if(grid?.hidden)grid.previousElementSibling.querySelector('[aria-expanded]')?.click();visibleCellControl(input).focus();visibleCellControl(input).scrollIntoView({block:'nearest'});}
          }
        });
      }
    }
    for(const table of UI.tables.values()){
      if(table.root.dataset.editable!=='true')continue;
      const panel=table.root.closest('[role="tabpanel"]');
      const tab=panel?.parentElement.querySelector('[data-tab="'+CSS.escape(panel.dataset.panel)+'"]');
      const rows=table.rows;
      for(const [index,row] of rows.entries()){
        const fields=UI.detailValidationFields(table,row),errors=UI.validateFields(fields,row);
        for(const field of fields)if(errors[field.key])issues.push({
          label:[tab?.textContent.trim()||'明细','第 '+(index+1)+' 行',field.label,errors[field.key]].join(' · '),
          focus(){
            if(panel?.hidden)tab?.click();
            const find=()=>cellInputs(table).find(input=>(input.dataset.documentRow??input.dataset.row)===row.id&&(input.dataset.documentField??input.dataset.key)===field.key&&visibleCellControl(input).getClientRects().length);
            let input=find();
            if(!input){const position=table.rows.findIndex(r=>r.id===row.id);if(position<0)return;table.page=Math.floor(position/table.size)+1;table.render();input=find();}
            if(input)cellError(input,errors[field.key],{focus:true});
          }
        });
      }
    }
    return issues;
  }
  function openErrorSummary(){
    if(!UI.editing||errorRecord!==UI.current?.id)return UI.clearDocumentErrors();
    const issues=documentIssues();if(!issues.length)return UI.clearDocumentErrors();
    const list=document.createElement('ul');list.className='bip-validation-list';
    for(const issue of issues){
      const item=document.createElement('li'),button=document.createElement('button');
      button.type='button';button.textContent=issue.label;
      button.addEventListener('click',()=>{errorDialog.close();requestAnimationFrame(issue.focus);});
      item.append(button);list.append(item);
    }
    errorDialog=UI.dialog({title:'校验错误',content:list,confirm:'关闭'});
    errorDialog.addEventListener('close',()=>{errorDialog=null;},{once:true});
  }
  UI.clearDocumentErrors=()=>{
    errorDialog?.close();errorDialog=null;errorOpener?.remove();errorOpener=null;errorRecord=null;
  };
  UI.reportDocumentErrors=()=>{
    if(!UI.model.businessProduction||!UI.editing)return;
    const issues=documentIssues();if(!issues.length)return;
    errorRecord=UI.current?.id;
    if(!errorOpener){
      errorOpener=document.createElement('button');errorOpener.type='button';errorOpener.className='bip-validation-reopen';
      errorOpener.dataset.validationSummary='';errorOpener.addEventListener('click',openErrorSummary);
      const cancel=[...document.querySelectorAll('[data-cancel-action],footer[data-edit-only] [data-action="record-back"]')].find(button=>button.getClientRects().length);
      if(cancel){errorOpener.classList.add('bip-validation-inline');cancel.before(errorOpener);}else document.body.append(errorOpener);
    }
    errorOpener.textContent='查看校验错误（'+issues.length+'）';
    if(issues.length>1&&!errorDialog)requestAnimationFrame(()=>{if(errorOpener&&!errorDialog)openErrorSummary();});
  };
  document.addEventListener('change',()=>{
    if(!errorOpener||errorDialog)return;
    queueMicrotask(()=>{if(!errorOpener)return;const count=UI.editing&&errorRecord===UI.current?.id?documentIssues().length:0;
      if(!count)UI.clearDocumentErrors();else errorOpener.textContent='查看校验错误（'+count+'）';});
  });
  UI.validateDetails = () => {
    for (const table of UI.tables.values()) {
      if (table.root.dataset.editable !== 'true') continue;
      if(UI.model.businessProduction){
        const renderedErrors=UI.syncCellValidation(table);
        for(const row of table.rows){
          const errors=renderedErrors.get(row.id)||UI.validateFields(UI.detailValidationFields(table,row),row),key=Object.keys(errors)[0];
          if(!key)continue;
          const panel=table.root.closest('[role="tabpanel"]');
          if(panel?.hidden)panel.parentElement.querySelector(`[data-tab="${CSS.escape(panel.dataset.panel)}"]`)?.click();
          const inputs=cellInputs(table).filter(input=>(input.dataset.documentRow??input.dataset.row)===row.id&&(input.dataset.documentField??input.dataset.key)===key);
          const input=inputs.find(input=>visibleCellControl(input).getClientRects().length)||inputs[0];
          if(input)cellError(input,errors[key],{focus:true});
          UI.message(`明细 ${row.id}：${errors[key]}`,'warning');return false;
        }
        continue;
      }
      if (table.root.querySelector('[aria-invalid="true"]')) { UI.message('请先修正明细中的无效输入', 'warning'); return false; }
      for (const row of table.rows) {
        const errors = UI.validateFields(UI.detailValidationFields(table,row), row);
        if (Object.keys(errors).length) { UI.message(`明细 ${row.id}：${Object.values(errors)[0]}`, 'warning'); return false; }
      }
    }
    return true;
  };
})(window.DeliveryUI);
