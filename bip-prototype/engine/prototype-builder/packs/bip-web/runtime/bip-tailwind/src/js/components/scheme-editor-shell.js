(function (UI) {
  const e = UI.escape;
  UI.createSchemeEditorShell = ({ title, titleId, closeAction, closeLabel, side, main, footer, dialogClass = '', closeClass = '' }) => {
    const dialog = document.createElement('dialog');
    dialog.className = `bip-editor-editorModal ${dialogClass}`.trim();
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.innerHTML = `<div class="bip-editor-content"><header class="bip-editor-header"><h2 class="bip-editor-title" id="${e(titleId)}">${e(title)}</h2><button type="button" class="bip-editor-close ${e(closeClass)}" data-action="${e(closeAction)}" aria-label="${e(closeLabel)}">${UI.standardIcon('close')}</button></header><div class="bip-editor-body"><div class="bip-editor-editorLayout"><aside class="bip-editor-editorSide">${side}</aside><div class="bip-editor-editorMain">${main}</div></div></div><footer class="bip-editor-footer"><div class="bip-editor-modalFooter">${footer}</div></footer></div>`;
    return dialog;
  };
  // The laboratory and generated PC pages share this advanced-query component.
  // Callers supply their own field metadata and query/save handlers; this shell
  // never substitutes template demo fields or simulated persistence.
  UI.createAdvancedQueryShell = options => UI.createSchemeEditorShell({
    ...options, title: '高级查询',
    dialogClass: 'bip-editor-source-scheme bip-editor-source-advanced' + (options.business ? ' bip-business-advanced-query' : ''),
  });
  UI.advancedQueryCandidate = ({label,selected=false,attributes=''}) => `<button type="button" class="bip-editor-candidateItem ${selected?'bip-editor-candidateItemMuted':''}" ${attributes} ${selected?'disabled':''}><span>${e(label)}</span>${selected?'<i class="bip-glyph" data-query-chosen aria-hidden="true">&#xe658;</i>':''}</button>`;
  UI.advancedQueryRowContent = ({label,required=false,captionExtra='',drag='',operator='',value='',tools=''}) =>
    `<span class="bip-editor-dragHandle" draggable="true" aria-label="拖动排序${e(label)}">${drag}</span><div class="bip-advanced-caption">${required?'<span class="bip-advanced-required">*</span>':''}${e(label)}${captionExtra}</div><div class="bip-editor-operatorSelect">${operator}</div><div class="bip-editor-conditionValue">${value}</div><div class="bip-editor-conditionTools">${tools}</div>`;
  UI.advancedQueryFooter = ({save='editor-save',saveAs='editor-save-as',query='',queryAttributes='' }={}) =>
    `<button type="button" class="bip-button" data-action="${e(save)}">保存方案</button><button type="button" class="bip-button" data-action="${e(saveAs)}">另存为新方案</button><button type="button" class="bip-button bip-primary" ${query?`data-action="${e(query)}"`:''} ${queryAttributes}>查询</button>`;
  UI.bindAdvancedQuerySearch = dialog => {
    const search=dialog.querySelector('.bip-editor-candidateSearch');
    dialog.querySelector('[data-editor-search-toggle]').addEventListener('click',()=>{search.hidden=!search.hidden;if(!search.hidden)search.focus();else{search.value='';search.dispatchEvent(new Event('input'));}});
    search.addEventListener('input',()=>{const query=search.value.trim().toLocaleLowerCase();dialog.querySelectorAll('[data-candidate-label]').forEach(item=>item.hidden=!item.dataset.candidateLabel.toLocaleLowerCase().includes(query));});
  };
  UI.bindAdvancedQueryReorder = (dialog,{rowSelector,onMove}) => {
    const canvas=dialog.querySelector('.bip-editor-conditionCanvas');let dragged=null;
    const clearDrop=()=>canvas.querySelectorAll('[data-editor-drop]').forEach(row=>delete row.dataset.editorDrop);
    canvas.addEventListener('dragstart',event=>{
      const handle=event.target.closest('.bip-editor-dragHandle');if(!handle)return;
      dragged=handle.closest(rowSelector);if(!dragged)return;
      event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',dragged.dataset.editorRow||dragged.dataset.advancedRow);event.dataTransfer.setDragImage(dragged,0,0);dragged.classList.add('bip-editor-rowDragging');
    });
    canvas.addEventListener('dragover',event=>{
      if(!dragged)return;const target=event.target.closest(rowSelector);clearDrop();
      if(!target||target===dragged)return;event.preventDefault();event.dataTransfer.dropEffect='move';
      const rect=target.getBoundingClientRect();target.dataset.editorDrop=event.clientY<rect.top+rect.height/2?'before':'after';
    });
    canvas.addEventListener('drop',event=>{
      if(!dragged)return;event.preventDefault();const target=event.target.closest(rowSelector);
      if(target&&target!==dragged){const after=target.dataset.editorDrop==='after';canvas.insertBefore(dragged,after?target.nextSibling:target);onMove?.(dragged,target,after);}
      clearDrop();
    });
    canvas.addEventListener('dragend',()=>{dragged?.classList.remove('bip-editor-rowDragging');dragged=null;clearDrop();});
  };
})(window.DeliveryUI);
