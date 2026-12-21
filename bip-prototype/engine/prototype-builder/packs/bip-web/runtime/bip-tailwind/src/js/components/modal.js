(function (UI) {
  UI.placeDialog = (dialog, { center = false } = {}) => {
    const align = () => {
      if (center) {
        Object.assign(dialog.style, { position: 'fixed', top: '50%', left: '50%', right: 'auto', bottom: 'auto', margin: '0', transform: 'translate(-50%, -50%)', maxHeight: 'calc(100dvh - 48px)' });
        return;
      }
      const main = document.querySelector('body > main') || document.querySelector('main');
      const top = Math.max(24, Math.round((main?.getBoundingClientRect().top || 0) + (main ? parseFloat(getComputedStyle(main).paddingTop) || 0 : 0) + 24));
      Object.assign(dialog.style, { position: 'fixed', top: `${top}px`, left: '50%', right: 'auto', bottom: 'auto', margin: '0', transform: 'translateX(-50%)', maxHeight: `calc(100dvh - ${top + 24}px)` });
    };
    align();
    window.addEventListener('resize', align);
    dialog.addEventListener('close', () => window.removeEventListener('resize', align), { once: true });
  };
  let sequence = 0;
  UI.dialogForms = new WeakMap();
  UI.dialogFieldOriginals = new WeakMap();
  function appearanceMode(appearance, source) {
    if (appearance === undefined) return 'linear';
    if (!appearance || typeof appearance !== 'object' || Array.isArray(appearance) ||
        Object.keys(appearance).some(key => !['mode','sourceQuote'].includes(key)) ||
        !['linear','boxed'].includes(appearance.mode)) throw new Error('DIALOG_APPEARANCE_INVALID: expected linear or boxed');
    if (appearance.mode === 'boxed' && (typeof appearance.sourceQuote !== 'string' || !appearance.sourceQuote.trim() ||
        typeof source !== 'string' || !source.includes(appearance.sourceQuote)))
      throw new Error('DIALOG_APPEARANCE_INVALID: boxed requires its explicit current requirement quotation');
    return appearance.mode;
  }
  function fieldLayout(layout, fields) {
    if (layout === undefined) return null;
    only(layout, ['preset','columns'], 'DIALOG_LAYOUT_INVALID', 'layout');
    if (!Array.isArray(fields) || !fields.length || !['mdf-400','mdf-600','mdf-800','mdf-1100'].includes(layout.preset) || ![1,2].includes(layout.columns)) throw new Error('DIALOG_LAYOUT_INVALID: a standard form requires an explicit MDF preset and column count');
    if (layout.preset === 'mdf-400' && fields.length > 3 || layout.columns === 2 && !['mdf-800','mdf-1100'].includes(layout.preset)) throw new Error('DIALOG_LAYOUT_INVALID: MDF 400 accepts up to three fields; two columns require MDF 800 or 1100');
    return {...layout};
  }
  const types = new Set(['text','textarea','number','money','date','select','checkbox','checkbox-group','radio']);
  const controls = new Set(['period','reference','temporal']);
  const choiceTypes = new Set(['checkbox','checkbox-group','radio']);
  const invalidField = message => { throw new Error('DIALOG_FIELDS_INVALID: ' + message); };
  const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const only = (value, keys, code, label) => {
    if (!plainObject(value)) throw new Error(code + ': ' + label + ' must be an object');
    for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(code + ': unsupported ' + label + ' option ' + key);
  };
  const fieldKeys = ['key','label','type','options','required','readonly','disabled','editable','min','exclusiveMin','control','reference','referenceObject','referenceScenario','temporal','showSearch','optionFilterProp','precision','unit','unitSource','percentage','optionSource','backfill','source','sourceRef'];
  const optionKey = option => String(option && typeof option === 'object' ? option.value : option);
  const optionText = option => String(option && typeof option === 'object' ? option.label ?? option.value : option);
  function validateField(field) {
    only(field, fieldKeys, 'DIALOG_FIELDS_INVALID', 'field');
    for (const key of ['required','readonly','disabled','editable']) if (field[key] !== undefined && typeof field[key] !== 'boolean') invalidField(field.key + ': ' + key + ' must be boolean');
    const type = Object.hasOwn(field,'type') ? field.type : 'text';
    if (!types.has(type)) invalidField(field.key + ': unsupported type ' + type);
    if (field.control !== undefined && !controls.has(field.control)) invalidField(field.key + ': unsupported control ' + field.control);
    if (choiceTypes.has(type) && field.control !== undefined) invalidField(field.key + ': choice fields do not accept another control');
    if (field.reference !== undefined && field.control !== 'reference') invalidField(field.key + ': reference configuration requires control=reference');
    if (field.temporal !== undefined && field.control !== 'temporal' && type !== 'date') invalidField(field.key + ': temporal configuration requires the standard date/time control');
    if (field.control === 'reference' && field.reference?.kind !== undefined && !['list','tree','table','tree-table'].includes(field.reference.kind)) invalidField(field.key + ': unsupported reference kind');
    const optionsRequired = ['select','radio','checkbox-group'].includes(type) || ['period','reference'].includes(field.control) || field.options !== undefined;
    if (optionsRequired && !Array.isArray(field.options)) invalidField(field.key + ': selection requires an explicit candidate array');
    if (['radio','checkbox-group'].includes(type) && !field.options.length) invalidField(field.key + ': choice groups require declared nonempty options');
    if (type === 'checkbox') for (const key of ['options','control','reference','referenceObject','temporal','showSearch','optionFilterProp','precision','unit','unitSource','percentage','backfill','optionSource','min','exclusiveMin']) if (field[key] !== undefined) invalidField(field.key + ': checkbox does not accept ' + key);
    if (field.options && (field.options.some(option => option == null || typeof option === 'object' && (option.value === undefined || option.value === null) || !optionKey(option).trim()) || new Set(field.options.map(optionKey)).size !== field.options.length)) invalidField(field.key + ': option values must be nonempty and unique');
  }
  function choiceMarkup(field, value, inputId, errorId) {
    const radio = field.type === 'radio', template = document.getElementById('bip-standard-' + (radio ? 'radio' : 'checkbox') + '-template');
    if (!template?.content?.firstElementChild) throw new Error('DIALOG_COMPONENTS_MISSING: standard choice renderer templates are required');
    const options = field.type === 'checkbox' ? [{value:'true',label:field.label}] : field.options;
    const selected = field.type === 'checkbox-group' ? value : [String(value)];
    const choices = options.map((option,index) => {
      const label = template.content.firstElementChild.cloneNode(true), input = label.querySelector('input');
      if (!input || input.type !== (radio ? 'radio' : 'checkbox')) throw new Error('DIALOG_COMPONENTS_MISSING: invalid standard choice renderer');
      input.id = inputId + '-' + index; input.name = field.key; input.value = optionKey(option);
      input.toggleAttribute('checked',field.type === 'checkbox' ? value === true : selected.includes(optionKey(option)));
      input.disabled = Boolean(field.disabled || field.readonly || field.editable === false || option?.disabled);
      input.setAttribute('aria-describedby',errorId);
      label.append(document.createTextNode(optionText(option)));
      return label.outerHTML;
    }).join('');
    return `<div id="${UI.escape(inputId)}" role="${radio?'radiogroup':'group'}" aria-labelledby="${UI.escape(inputId)}-label" class="flex flex-wrap gap-3">${choices}</div>`;
  }
  // Header forms and dialogs clone the same published single-checkbox template.
  UI.standardCheckboxMarkup = (field,value,inputId,errorId) => {
    if (field.type !== 'checkbox' || typeof value !== 'boolean') invalidField(field.key + ': checkbox value must be boolean');
    return choiceMarkup(field,value,inputId,errorId);
  };
  function choiceError(field,value,original) {
    if (field.type === 'checkbox') return typeof value === 'boolean' ? null : '请选择有效的' + field.label;
    const selected = field.type === 'checkbox-group' ? value : value === '' ? [] : [value];
    if (!Array.isArray(selected) || selected.some(item => typeof item !== 'string') || new Set(selected).size !== selected.length) return '请选择有效的' + field.label;
    const prior = field.type === 'checkbox-group' ? original || [] : [original];
    if (field.required && !selected.length) return '请选择' + field.label;
    if (selected.some(key => !field.options.some(option => optionKey(option) === key && (!option?.disabled || prior.includes(key))))) return '请选择有效的' + field.label;
    if (field.type === 'checkbox-group' && field.options.some(option => option?.disabled && prior.includes(optionKey(option)) && !selected.includes(optionKey(option)))) return field.label + '的禁用已选项须保留';
    return null;
  }
  function mountFields(body, fields, values, id, cardRecord) {
    if (!Array.isArray(fields) || !fields.length || fields.some(field => !field || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(field.key) ||
        ['__proto__','constructor','prototype'].includes(field.key) || typeof field.label !== 'string' || !field.label.trim()) ||
        new Set(fields.map(field => field.key)).size !== fields.length) throw new Error('DIALOG_FIELDS_INVALID: unique named standard fields required');
    fields.forEach(validateField);
    if (values !== undefined && (!values || typeof values !== 'object' || Array.isArray(values))) invalidField('values must be a record object');
    if (!UI.basicFieldMarkup || !UI.documentFields || !UI.validateFields) throw new Error('DIALOG_COMPONENTS_MISSING: load the standard form components');
    const schema = structuredClone(fields), record = structuredClone(values || {});
    // The displayed detail owns field order. Only the declared update schema is collected or saved.
    const detailFields = cardRecord ? UI.model.cardDetailFields || [] : [];
    const controlKeys = new Set(schema.map(field => field.key));
    const displayRows = new Map(detailFields.map(field => [field.key, field]));
    for (const field of schema) displayRows.set(field.key, field);
    for (const field of schema.filter(field => choiceTypes.has(field.type))) {
      if (record[field.key] === undefined) record[field.key] = field.type === 'checkbox' ? false : field.type === 'checkbox-group' ? [] : '';
      const value = record[field.key];
      if (field.type === 'checkbox' && typeof value !== 'boolean' || field.type === 'checkbox-group' && !Array.isArray(value) || field.type === 'radio' && typeof value !== 'string') invalidField(field.key + ': wrong choice value type');
      const error = choiceError({...field,required:false},value,value); if (error) invalidField(error);
    }
    const declared = new Set([...Object.keys(record), ...schema.map(field => field.key)]);
    body.dataset.dialogForm = ''; body.classList.add('bip-dialog-form');
    UI.dialogFieldOriginals.set(record, structuredClone(record));
    const form = {
      fields:schema, record,
      collect() {
        const next = Object.fromEntries(Object.entries(record).filter(([key]) => declared.has(key)));
        for (const field of schema) {
          if (field.readonly || field.disabled || field.editable === false) continue;
          const inputs = [...body.querySelectorAll('[name]')].filter(node => node.name === field.key), input = inputs[0];
          if (field.type === 'checkbox') next[field.key] = Boolean(input?.checked);
          else if (field.type === 'checkbox-group') next[field.key] = inputs.filter(node => node.checked).map(node => node.value);
          else if (field.type === 'radio') next[field.key] = inputs.find(node => node.checked)?.value ?? '';
          else if (input) next[field.key] = UI.documentFields.parse(field, input.value);
        }
        return next;
      },
      render() {
        const inlineAlerts=[...body.children].find(node=>UI.inlineAlertRegions?.has(node));
        const renderIndexes = new Map();
        body.innerHTML = [...displayRows.values()].map(field => {
          if (!controlKeys.has(field.key)) {
            const shown = UI.documentFields.display(field, cardRecord[field.key], cardRecord, detailFields, renderIndexes);
            return `<div class="yd-field" data-card-readonly="${UI.escape(field.key)}"><span>${UI.escape(field.label)}</span><span class="bip-form-value">${UI.escape(shown)}</span></div>`;
          }
          const inputId = id + '-' + field.key, errorId = inputId + '-error', value = record[field.key] ?? '';
          const choice = choiceTypes.has(field.type), tag = choice ? 'div' : 'label';
          const control = choice ? field.type === 'checkbox' ? UI.standardCheckboxMarkup(field,value,inputId,errorId) : choiceMarkup(field,value,inputId,errorId) : field.readonly ? `<span id="${UI.escape(inputId)}" class="bip-form-value">${UI.escape(UI.documentFields.display(field,value,record,schema))}</span>` :
            UI.documentFields.control(field,value,inputId,record,{fields:schema,editing:true}) ?? UI.basicFieldMarkup({...field,disabled:field.disabled || field.editable === false},value,inputId,{errorId});
          const caption=(field.required&&!field.readonly?'<b class="text-danger">* </b>':'')+UI.escape(field.label);
          const labelMarkup=field.readonly?caption:`<span class="bip-edit-field-caption" title="${UI.escape(field.label)}">${caption}</span>`;
          return `<${tag} class="yd-field"${choice?'':` for="${UI.escape(inputId)}"`}><span id="${UI.escape(inputId)}-label">${labelMarkup}</span><span>${control}<span class="yd-error block" id="${UI.escape(errorId)}" data-error="${UI.escape(field.key)}"></span></span></${tag}>`;
        }).join('');
        if(inlineAlerts)body.prepend(inlineAlerts);
        UI.mount(body);
      },
      validate() {
        const next = this.collect();
        UI.dialogFieldOriginals.set(next, UI.dialogFieldOriginals.get(record));
        const editable = schema.filter(field => !field.readonly && !field.disabled && field.editable !== false);
        const errors = UI.validateFields(editable.filter(field => !choiceTypes.has(field.type)), next);
        for (const field of editable.filter(field => choiceTypes.has(field.type))) {
          const error = choiceError(field,next[field.key],UI.dialogFieldOriginals.get(record)?.[field.key]);
          if (error) errors[field.key] = error;
        }
        body.querySelectorAll('[data-error]').forEach(node => { node.textContent = errors[node.dataset.error] || ''; });
        body.querySelectorAll('[name]').forEach(input => {
          const control = input.closest('[data-ui="select"]')?.querySelector('.bip-form-select-trigger') || input.closest('[data-ui="document-temporal"]')?.querySelector('[data-temporal-input]') || input.closest('.bip-document-control')?.querySelector('button') || input;
          control.setAttribute('aria-invalid', String(Boolean(errors[input.name])));
          control.setAttribute('aria-describedby', id + '-' + input.name + '-error');
        });
        const invalid = body.querySelector('[aria-invalid="true"]');
        invalid?.focus();
        return Object.keys(errors).length ? null : next;
      }
    };
    UI.dialogForms.set(body,form);
    body.addEventListener('input', event => {
      if (event.target.name) UI.documentFields.markManual(record,event.target.name,schema);
    });
    form.render(); return form;
  }
  function focusReturnTarget(target) {
    if (target?.isConnected && typeof target.focus === 'function' && !target.disabled && target.getAttribute('aria-disabled') !== 'true' && !target.closest('[inert],[hidden]') && target.getClientRects().length) target.focus({preventScroll:true});
  }
  function checkReturnFocus(returnFocus) {
    if (returnFocus != null && typeof returnFocus !== 'function') throw new Error('DIALOG_FOCUS_INVALID: runtime opener must be a resolver');
  }
  function finishDialog(dialog, previous, returnFocus) {
    const active = document.activeElement;
    dialog.remove();
    const target = returnFocus ? returnFocus() : previous;
    const parent = target?.closest('dialog[open]');
    // A rerendered parent form can leave native focus on the parent dialog.
    // That fallback is lost control focus; a different live control is not.
    const lost = !active || active === document.body || active === document.documentElement || dialog.contains(active) || active === parent;
    const top = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (lost && (!top || top === parent)) focusReturnTarget(target);
  }
  function createDialog(options, component = null, returnFocus = null, card = null) {
    checkReturnFocus(returnFocus);
    only(options, ['title','content','fields','values','confirm','onConfirm','center','appearance','appearanceSource','layout','inlineAlerts'], 'DIALOG_OPTIONS_INVALID', 'dialog');
    const {title,content,fields,values,onConfirm,center=false,appearance,appearanceSource,layout,inlineAlerts} = options;
    const confirm = options.confirm ?? (fields === undefined ? '确定' : '保存');
    if (typeof title !== 'string' || !title.trim() || typeof confirm !== 'string' || !confirm.trim() || typeof center !== 'boolean' || onConfirm !== undefined && typeof onConfirm !== 'function') throw new Error('DIALOG_OPTIONS_INVALID: title, confirm, center or onConfirm is invalid');
    const mode = appearanceMode(appearance, appearanceSource);
    const formLayout = fieldLayout(layout, fields);
    if (fields !== undefined && content !== undefined) throw new Error('DIALOG_FIELDS_INVALID: use fields or existing component content');
    if (fields === undefined && values !== undefined) invalidField('values require standard fields');
    if(inlineAlerts!==undefined&&(fields===undefined||!UI.renderInlineAlerts||!UI.inlineAlertRegions))throw new Error('DIALOG_ALERT_INVALID: typed alerts require the shipped standard form component');
    if (content !== undefined && typeof content !== 'string' && !(content instanceof Node)) throw new Error('DIALOG_CONTENT_INVALID: use text or an existing component node');
    const editableContent = 'input:not([type="hidden"]),select,textarea,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="checkbox"],[role="radio"]';
    if (!component && content instanceof Node && (content.matches?.(editableContent) || content.querySelector?.(editableContent))) throw new Error('DIALOG_CONTENT_INVALID: business forms require standard fields');
    // WebKit pointer clicks need not focus a button. Bind native dialog return
    // focus to the actual business trigger before the dialog takes focus.
    if (returnFocus) focusReturnTarget(returnFocus());
    const previous = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'yd-modal'; dialog.dataset.ui = 'modal';
    dialog.dataset.dialogFieldAppearance = mode;
    if (component) dialog.dataset.dialogComponent = component;
    if (fields !== undefined) {
      dialog.dataset.standardDialogForm = '';
      if (formLayout) dialog.dataset.dialogPreset = formLayout.preset;
      dialog.dataset.dialogColumns = String(formLayout?.columns || 1);
    }
    const titleId = 'delivery-dialog-title-' + (++sequence);
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.innerHTML = `<form method="dialog"><header class="yd-title"><h2 id="${titleId}" class="font-semibold">${UI.escape(title)}</h2><button class="yd-icon-button" value="cancel" formnovalidate aria-label="关闭">${UI.standardIcon('close')}</button></header><div class="p-4" data-dialog-body></div><footer class="flex justify-end gap-2 border-t border-line p-4"><button class="yd-button yd-secondary" value="cancel" formnovalidate>取消</button><button class="yd-button yd-primary" value="confirm">${UI.escape(confirm)}</button></footer></form>`;
    const body = dialog.querySelector('[data-dialog-body]');
    const form = fields === undefined ? null : mountFields(body,fields,values,'dialog-field-' + (++sequence),card?.record);
    if(inlineAlerts!==undefined){const template=document.createElement('template');template.innerHTML=UI.renderInlineAlerts(inlineAlerts);const region=template.content.firstElementChild;UI.inlineAlertRegions.add(region);body.prepend(region);}
    if (!form) { if (typeof content === 'string') body.textContent = content; else if (content) body.append(content); }
    if (form) dialog.querySelector('form').noValidate = true;
    dialog.addEventListener('close', () => finishDialog(dialog, previous, returnFocus));
    dialog.querySelector('form').addEventListener('submit', event => {
      if (event.submitter?.value !== 'confirm') return;
      try {
        const next = form?.validate();
        if ((form && next === null) || onConfirm?.(body, next) === false) event.preventDefault();
      } catch (error) { event.preventDefault(); UI.error(error); }
    });
    (card?.pane || document.body).append(dialog);
    UI.mount(body);
    if (card) {
      dialog.dataset.cardEditor = '';
      dialog.show();
    } else {
      dialog.showModal();
      UI.placeDialog(dialog, { center: options.center ?? Boolean(formLayout) });
    }
    return dialog;
  }
  // Adapt only the two shipped legacy input shapes; render new standard fields, never append the old input.
  function legacyFieldDialog(options) {
    if (!options || typeof options.title !== 'string' || options.fields !== undefined || options.layout !== undefined || typeof options.onConfirm !== 'function') return null;
    const content = options.content, input = content?.tagName === 'INPUT' ? content : content?.children?.length === 1 ? content.firstElementChild : null;
    if (!input?.matches?.('input.yd-input') || input.type !== 'text' || input.disabled || input.readOnly || input.getAttributeNames().some(key => !['class','type','required','aria-label','placeholder','value'].includes(key))) return null;
    let key, label, component;
    if (content === input && input.className === 'yd-input' && options.title === '保存查询方案' && input.required && input.getAttribute('aria-label') === '方案名称' && input.placeholder === '请输入方案名称') {
      key = 'schemeName'; label = '方案名称'; component = 'scheme-name';
    } else if (content?.tagName === 'LABEL' && !content.attributes.length && input.className === 'yd-input mt-2' && !input.required && !input.placeholder && content.childNodes.length === 2 && content.firstChild.nodeType === 3) {
      const mode = options.title?.startsWith('筛选 ') ? 'filter' : options.title?.startsWith('定位 ') ? 'find' : null;
      const text = mode === 'filter' ? '包含以下内容（留空清除筛选）' : '查找内容';
      if (!mode || content.firstChild.textContent !== text || input.getAttribute('aria-label') !== options.title.slice(3) + '条件') return null;
      key = 'condition'; label = text; component = 'column-' + mode;
    } else return null;
    const dialog = createDialog({...options,content:undefined,fields:[{key,label,type:'text',required:input.required}],values:{[key]:input.value},layout:{preset:'mdf-400',columns:1},confirm:options.confirm ?? '确定',onConfirm(body,values) { input.value = values[key]; return options.onConfirm(body,values); }}, component);
    const control = dialog.querySelector('[name="' + key + '"]');
    control.setAttribute('aria-label',input.getAttribute('aria-label')); if (input.placeholder) control.placeholder = input.placeholder;
    return dialog;
  }
  UI.dialog = options => {
    if (options?.fields === undefined && options.content?.matches?.('.db-dialog-body') && options.confirm === '关闭' && options.center === true) return UI.componentDialog('dashboard',options);
    return legacyFieldDialog(options) || createDialog(options);
  };
  // Existing compound widgets own their internal structure; this is not a business-form authoring entry.
  UI.componentDialog = (component, options, returnFocus = null) => {
    const selector = {reference:'.bip-reference-picker',dashboard:'.db-dialog-body','draft-name':'input.yd-input[aria-label="草稿名称"]','draft-picker':'select.yd-input[aria-label="选择草稿"]'}[component];
    if (!selector || !options?.content?.matches?.(selector) || options.fields !== undefined || options.layout !== undefined) throw new Error('DIALOG_COMPONENT_INVALID: unknown or mismatched standard component');
    const dialog = createDialog(options, component, returnFocus); dialog.dataset.dialogComponent = component; return dialog;
  };
  UI.openBusinessDialog = (spec, context, card = null) => {
    only(spec, ['key','title','fields','layout','appearance','appearanceSource','inlineAlerts'], 'BUSINESS_DIALOG_INVALID', 'view');
    only(context, ['values','onConfirm','returnFocus'], 'BUSINESS_DIALOG_INVALID', 'context');
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(spec.key) || ['__proto__','constructor','prototype'].includes(spec.key) || !Array.isArray(spec.fields) || !spec.layout || typeof context.onConfirm !== 'function' || context.returnFocus !== undefined && typeof context.returnFocus !== 'function') throw new Error('BUSINESS_DIALOG_INVALID: named fields, explicit layout and bound runtime handlers are required');
    const dialog = createDialog({title:spec.title,fields:spec.fields,values:context.values,layout:spec.layout,appearance:spec.appearance,appearanceSource:spec.appearanceSource,inlineAlerts:spec.inlineAlerts,onConfirm:context.onConfirm}, null, context.returnFocus, card);
    dialog.dataset.businessDialog = spec.key; return dialog;
  };
  UI.confirm = (title, content, callback, returnFocus = null) => {
    checkReturnFocus(returnFocus);
    if (returnFocus) focusReturnTarget(returnFocus());
    const previous = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'bip-confirm'; dialog.setAttribute('aria-labelledby', 'confirmation-title');
    dialog.innerHTML = `<form method="dialog"><div class="bip-confirm-body"><span class="bip-glyph bip-confirm-warning" aria-hidden="true">&#x${UI.iconGlyphs['confirm-warning']};</span><div class="bip-confirm-copy"><div class="bip-confirm-title"><strong id="confirmation-title">${UI.escape(title)}</strong></div><p class="bip-confirm-content">${UI.escape(content)}</p></div></div><footer class="bip-confirm-footer"><button class="bip-button bip-confirm-cancel" value="cancel">取消</button><button class="bip-button bip-primary" value="confirm">确定</button></footer></form>`;
    dialog.addEventListener('close', () => finishDialog(dialog, previous, returnFocus));
    dialog.querySelector('form').addEventListener('submit', event => {
      if(event.submitter?.value !== 'confirm') return;
      try { if(callback?.() === false) event.preventDefault(); } catch(error) { event.preventDefault(); UI.error(error); }
    });
    document.body.append(dialog); dialog.showModal(); UI.placeDialog(dialog);
    return dialog;
  };
})(window.DeliveryUI);
