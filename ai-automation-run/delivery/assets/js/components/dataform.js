(function (UI) {
  const numeric = type => type === 'number' || type === 'money';
  // Business amounts use the same grouped, two-decimal display across views.
  UI.amountText = value => {
    if (value == null || typeof value === 'string' && value.trim() === '') return UI.model.businessProduction ? '空' : String(value ?? '');
    if (typeof value === 'boolean') return String(value);
    const number = Number(value);
    return Number.isFinite(number) ? number.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: Boolean(UI.model.businessProduction) }) : String(value);
  };
  // One basic control renderer is shared by document forms and modal forms.
  UI.basicFieldMarkup = (field, value, inputId, { required = field.required, errorId = 'error-' + field.key } = {}) => {
    if (field.type === 'checkbox') {
      if (!UI.standardCheckboxMarkup) throw new Error('CHECKBOX_COMPONENT_MISSING: load the standard checkbox renderer');
      return UI.standardCheckboxMarkup(field,value === undefined ? false : value,inputId,errorId);
    }
    if (field.options) return UI.selectMarkup({...field, required}, value, inputId);
    if (field.type === 'textarea') return `<textarea class="yd-input" id="${UI.escape(inputId)}" name="${UI.escape(field.key)}" ${required?'required':''} ${field.disabled?'disabled':''} style="height:72px">${UI.escape(value)}</textarea>`;
    return `<input class="yd-input" id="${UI.escape(inputId)}" name="${UI.escape(field.key)}" value="${UI.escape(value)}" type="${numeric(field.type) ? 'number' : field.type === 'date' ? 'date' : 'text'}" ${field.type === 'money' ? 'step="0.01"' : ''} ${required ? 'required' : ''} ${field.disabled?'disabled':''} ${field.min != null ? `min="${field.min}"` : ''} aria-describedby="${UI.escape(errorId)}">`;
  };
  const isRequired = field => field.required || (field.requiredOnCreate && UI.model?.businessProduction && UI.businessCreating);
  UI.validateFields = (fields, data) => Object.fromEntries(fields.flatMap(field => {
    const value = data[field.key];
    if (field.type === 'checkbox') return typeof value === 'boolean' || value === undefined && !isRequired(field) ? [] : [[field.key, `请选择有效的${field.label}`]];
    const documentError=UI.documentFields?.validate(field,value,data);if(documentError)return [[field.key,documentError]];
    if (isRequired(field) && (value == null || String(value).trim() === '')) return [[field.key, `请填写${field.label}`]];
    if (numeric(field.type) && value !== '' && value != null && (!Number.isFinite(Number(value)) || (field.min != null && Number(value) < field.min) || (field.exclusiveMin != null && Number(value) <= field.exclusiveMin))) return [[field.key, `${field.label}须为${field.min != null ? `不小于 ${field.min} 的` : field.exclusiveMin != null ? `大于 ${field.exclusiveMin} 的` : ''}有效${field.type === 'money' ? '金额' : '数字'}`]];
    if(UI.model?.businessProduction&&value!=null&&value!==''){
      if(field.type==='date'){const date=new Date(String(value)+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==value)return [[field.key,`${field.label}须为有效日期（YYYY-MM-DD）`]];}
      if(field.options&&!['period','reference','temporal'].includes(field.control)){
        const option=field.options.find(item=>UI.optionValue(item)===String(value));
        if(option===undefined)return [[field.key,`请选择有效的${field.label}`]];
        const original=UI.dialogFieldOriginals?.get(data)||(data.id===UI.original?.id?UI.original:Object.values(UI.original?.details||{}).flat().find(row=>row.id===data.id));
        if(option?.disabled&&String(original?.[field.key]??'')!==String(value))return [[field.key,`请选择可用的${field.label}；原禁用值可保留`]];
      }
    }
    return [];
  }));
  UI.register('dataform', root => {
    // A composite Select uses a span so its tag buttons remain valid children.
    // Forward only the field title; clicks inside the control keep their target.
    root.addEventListener('click',event=>{
      const title=event.target.closest?.('label.yd-field > span:first-child');
      if(!title||!root.contains(title))return;
      const control=root.ownerDocument.getElementById(title.parentElement.htmlFor);
      if(!control?.matches('.bip-form-select-trigger')||!root.contains(control)||control.tabIndex<0)return;
      event.preventDefault();control.focus();
    });
    const focusControl=input=>input.closest('[data-ui="select"]')?.querySelector('.bip-form-select-trigger')||input.closest('[data-ui="document-temporal"]')?.querySelector('[data-temporal-input]')||input.closest('.bip-document-control')?.querySelector('button')||input;
    const form = {
      render() {
        const groups = UI.model.groups || [];
        root.innerHTML = groups.map((group, index) => `<section data-ui="collapse"${UI.model.businessProduction&&UI.model.sourceFlow?` class="bip-flow-section" data-section-key="${UI.escape(group.key)}"`:""}><h2 class="yd-group-title"><button type="button" class="flex w-full items-center gap-2 text-left" data-action="collapse" aria-expanded="${group.expanded !== false}" aria-controls="form-group-${index}">${UI.escape(group.title)}${group.kindLabel?`<span class="bip-master-kind">${UI.escape(group.kindLabel)}</span>`:''}<span class="bip-collapse-arrow" aria-hidden="true"></span></button></h2><div class="yd-form-grid"${group.columns!=null?` data-form-columns="${group.columns}"`:''} id="form-group-${index}" ${group.expanded === false ? 'hidden' : ''}>${group.fields.map(field => {
          const value = UI.current[field.key] === undefined && field.type === 'checkbox' ? false : UI.current[field.key] ?? '';
          const effectiveRequired = isRequired(field);
          const auditField = UI.model.treeRecord && ['createdBy','createdAt','modifiedBy','modifiedAt'].some(role => UI.model.treeRecord.fields[role] === field.key);
          const inputId = `field-${field.key}`;
          const binding=(UI.model.foreignEditBindings||[]).find(item=>item.displayKey===field.key&&item.targetLabelKey);
          const boundSource=(UI.model.foreignEditBindings||[]).find(item=>item.sourceKey===field.key&&item.displayKey!==field.key&&item.targetLabelKey);
          const locked=UI.model.businessKeyPolicy?.readonlyOnEdit&&UI.model.businessKeyPolicy.field===field.key&&!UI.businessCreating;
          const editable = UI.editing && !field.readonly && !locked && !boundSource;
          let foreignSelect='';
          if(binding&&editable){
            let options=[];try{options=UI.foreignOptions(binding);}catch(error){}
            const selected=UI.current[binding.sourceKey]??'', display=UI.current[field.key]??'';
            const selectedOption=options.find(option=>option.value===selected);
            const caption=selected&&(!selectedOption||selectedOption.foreignLabel!==display)?`${display}（${selected}，请重新选择）`:undefined;
            foreignSelect=UI.selectMarkup({...field,required:effectiveRequired,key:binding.sourceKey,options,caption},selected,inputId,`data-foreign-display="${UI.escape(field.key)}"`)+(binding.sourceKey===field.key?'':`<input type="hidden" name="${UI.escape(field.key)}" value="${UI.escape(display)}">`);
          }
          const documentControl=editable?UI.documentFields?.control(field,value,inputId,UI.current)??null:null;
          const browseEmpty = !UI.editing && UI.isEmptyValue(value);
          const displayValue=UI.documentFields?.rich(field)?UI.documentFields.display(field,value,UI.current,groups.flatMap(group=>group.fields||[])):field.options?UI.optionLabel(field.options.find(option=>UI.optionValue(option)===String(value))??value):value;
          const readonlyText=field.type==='checkbox'&&typeof displayValue==='boolean'?(displayValue?'是':'否'):UI.model.businessProduction?UI.displayFieldValue(displayValue):UI.templateActions?.phase()==='edit'?(displayValue??''):UI.isEmptyValue(displayValue)?'—':displayValue;
          const ordinaryHint=editable&&documentControl===null?(UI.documentFields?.hint(field,UI.current)||''):'';
          const link=UI.model.businessProduction&&!UI.editing&&field.readonly&&UI.canOpenListLink?.(field,UI.current);
          const fieldTag=field.type==='checkbox'?'div':'label';
          const caption=(effectiveRequired && (editable || UI.model.treeRecord && !auditField) ? '<b class="text-danger">* </b>' : '')+UI.escape(field.label);
          const labelMarkup=UI.editing ? `<span class="bip-edit-field-caption" title="${UI.escape(field.label)}">${caption}</span>` : caption;
          return `<${fieldTag} class="yd-field" data-field-type="${UI.escape(field.type||'text')}"${fieldTag==='label'?` for="${UI.escape(inputId)}"`:''}><span${field.type==='checkbox'?` id="${UI.escape(inputId)}-label"`:''}>${labelMarkup}</span><span>${editable ? binding ? foreignSelect : documentControl!==null ? documentControl : UI.basicFieldMarkup(field,value,inputId,{required:effectiveRequired}) : field.protectedDisplay&&!browseEmpty?UI.protectedDisplayMarkup(field,value,UI.current?.id): `<span id="${UI.escape(inputId)}" ${boundSource?`data-foreign-source-display="${UI.escape(field.key)}"`:''} class="bip-form-value block min-h-8 border-b border-subtle py-1">${browseEmpty?'--':link?`<button type="button" class="yd-link" data-action="record-open" data-field-link="true" data-id="${UI.escape(UI.current.id)}" data-key="${UI.escape(field.key)}">${UI.escape(readonlyText)}</button>`:UI.model.sourceDepartment&&field.type==='checked'?(value?'<span class="bip-department-checked"><i class="bip-glyph" aria-hidden="true">&#xe677;</i></span>':'--'):UI.model.sourceDepartment&&field.type==='status'?`<span class="bip-department-status">${UI.escape(value)}</span>`:UI.escape(UI.documentFields?.rich(field)?readonlyText:field.type === 'money' ? UI.amountText(readonlyText) : readonlyText)}</span>`}${ordinaryHint}<span class="yd-error block" id="error-${UI.escape(field.key)}" data-error="${UI.escape(field.key)}"></span></span></${fieldTag}>`;
        }).join('')}</div></section>`).join('');
      },
      collect() {
        const values={...UI.current},fields=(UI.model.groups||[]).flatMap(group=>group.fields);
        for(const [key,value] of new FormData(root)){
          const field=fields.find(item=>item.key===key);if(field?.type==='checkbox')continue;
          values[key]=numeric(field?.type)&&UI.detailConditionField('header',key)?value:field&&UI.documentFields?.rich(field)?UI.documentFields.parse(field,value):UI.model.businessProduction&&numeric(field?.type)&&value!==''?Number(value):value;
        }
        const choices=[...root.querySelectorAll('input[type="checkbox"][name]')];
        for(const field of fields.filter(field=>field.type==='checkbox'&&!field.readonly&&!field.disabled)){
          const input=choices.find(input=>input.name===field.key);if(input&&!input.disabled)values[field.key]=input.checked;
        }
        return values;
      },
      validate() {
        const values = this.collect();
        const errors = UI.validateFields((UI.model.groups || []).flatMap(group => group.fields).filter(f => !f.readonly), values);
        root.querySelectorAll('[data-error]').forEach(node => { node.textContent = errors[node.dataset.error] || ''; });
        root.querySelectorAll('[name]').forEach(input => {const invalid=String(Boolean(errors[input.name]));input.setAttribute('aria-invalid',invalid);const control=focusControl(input);control.setAttribute('aria-invalid',invalid);control.setAttribute('aria-describedby','error-'+input.name);});
        const invalid = root.querySelector('[aria-invalid="true"]');
        if (invalid) { const group = invalid.closest('.yd-form-grid'); group.hidden = false; group.previousElementSibling.querySelector('button').setAttribute('aria-expanded', 'true'); focusControl(invalid).focus(); }
        return Object.keys(errors).length ? null : values;
      },
    };
    const ruleValues=new Map();
    const refreshRules=event=>{if(event.isComposing)return;const input=event.target;if(!UI.model.businessProduction||!UI.editing||!input.name||input.closest('[data-ui="dataform"]')!==root)return;const value=form.collect()[input.name];if(ruleValues.has(input.name)&&Object.is(ruleValues.get(input.name),value))return;ruleValues.set(input.name,value);UI.refreshDetailRules(input.name);};
    root.addEventListener('input',refreshRules);root.addEventListener('change',refreshRules);root.addEventListener('compositionend',refreshRules);
    root.addEventListener('change',event=>{
      const input=event.target;
      if(!UI.model.businessProduction||!UI.editing||!input.name||input.closest('[data-ui="dataform"]')!==root)return;
      const field=(UI.model.groups||[]).flatMap(group=>group.fields).find(item=>item.key===input.name);
      if(!field||field.readonly)return;
      const error=UI.validateFields([field],form.collect())[field.key]||'',invalid=String(Boolean(error));
      root.querySelectorAll('[data-error]').forEach(node=>{if(node.dataset.error===field.key)node.textContent=error;});
      root.querySelectorAll('[name]').forEach(node=>{
        if(node.name!==field.key)return;
        node.setAttribute('aria-invalid',invalid);const control=focusControl(node);
        control.setAttribute('aria-invalid',invalid);control.setAttribute('aria-describedby','error-'+field.key);
      });
    });

    UI.forms.set(root.id, form); form.render();
  });
  UI.on('form-ignore-submit', () => {});
})(window.DeliveryUI);
