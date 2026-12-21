/* 单据附件：标准操作菜单 + 本地文件选择；通过 attachment-change 向业务层交付 File。 */
(function () {
  'use strict';
  const UI = window.MobileUI;
  UI.register('attachments', root => {
    const add = root.querySelector('[data-attachment-add]');
    const list = root.querySelector('[data-attachment-list]');
    const empty = root.querySelector('[data-attachment-empty]');
    let items = [], readOnly = root.hasAttribute('data-readonly');
    const changed = () => UI.emit(root, 'attachment-change', {files:items.map(item => item.file)});
    const paint = () => {
      list.replaceChildren();
      list.hidden = items.length === 0;
      add.hidden = readOnly;
      empty.hidden = !readOnly || items.length > 0;
      for (const item of items) {
        const row = document.createElement('div');
        row.className = 'mt-list-item tma-attachments-file';
        const link = document.createElement('a');
        link.className = 'mt-list-item-content-main';
        link.href = item.url; link.download = item.file.name; link.textContent = item.file.name;
        row.appendChild(link);
        if (!readOnly) {
          const remove = document.createElement('button');
          remove.type = 'button'; remove.className = 'mt-button mt-button-small mt-button-text';
          remove.setAttribute('aria-label', '移除附件 ' + item.file.name);
          remove.innerHTML = '<svg viewBox="0 0 1024 1024" fill="currentColor" aria-hidden="true"><use href="#icon-arcclose"></use></svg>';
          remove.addEventListener('click', () => {
            URL.revokeObjectURL(item.url);
            items = items.filter(candidate => candidate !== item); paint(); changed();
          });
          row.appendChild(remove);
        }
        list.appendChild(row);
      }
      UI.inlineIcons(list);
    };
    const inputs = [
      {text:'拍摄图片', accept:'image/*', capture:'environment'},
      {text:'选择图片', accept:'image/*', multiple:true},
      {text:'iCloud 文件', multiple:true},
    ].map(option => {
      const input = document.createElement('input');
      input.type = 'file'; input.hidden = true;
      input.setAttribute('aria-label', option.text);
      if (option.accept) input.accept = option.accept;
      if (option.capture) input.setAttribute('capture', option.capture);
      input.multiple = Boolean(option.multiple);
      input.addEventListener('change', () => {
        if (!readOnly) {
          for (const file of Array.from(input.files || [])) items.push({file, url:URL.createObjectURL(file)});
          paint(); changed();
        }
        input.value = '';
      });
      root.appendChild(input);
      return {text:option.text, onClick:() => { if (!readOnly) input.click(); }};
    });
    add.addEventListener('click', () => {
      if (readOnly) return;
      const sheet = UI.actionSheet({items:inputs});
      sheet.node.classList.add('mt-popup', 'tma-attachments-sheet');
      const body = document.createElement('div');
      body.className = 'mt-popup-body mt-popup-body-position-bottom';
      const actions = sheet.node.querySelector('.mt-action-sheet-button-list');
      const cancel = actions.lastElementChild;
      const cancelGroup = document.createElement('div');
      cancelGroup.className = 'mt-action-sheet-cancel';
      cancel.querySelector('[data-sheet-cancel]').innerHTML = '<div class="mt-action-sheet-button-item-name">取消</div>';
      cancelGroup.appendChild(cancel);
      body.append(actions, cancelGroup); sheet.node.appendChild(body);
      sheet.node.setAttribute('role', 'dialog');
      sheet.node.setAttribute('aria-label', '添加附件');
      sheet.node.setAttribute('aria-modal', 'true');
      sheet.node.querySelectorAll('[data-sheet-index], [data-sheet-cancel]').forEach(node => {
        node.setAttribute('role', 'button'); node.tabIndex = 0;
        node.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); node.click(); } });
      });
      const restoreFocus = () => add.focus({preventScroll:true});
      sheet.node.onMaskClose = restoreFocus;
      sheet.node.querySelector('[data-sheet-cancel]').addEventListener('click', restoreFocus);
      sheet.node.addEventListener('keydown', event => { if (event.key === 'Escape') { sheet.close(); restoreFocus(); } });
      sheet.node.querySelector('[data-sheet-index]').focus({preventScroll:true});
    });
    root.mobileAttachments = {
      getFiles:() => items.map(item => item.file),
      setReadOnly(value) { readOnly = Boolean(value); paint(); },
      clear() { items.forEach(item => URL.revokeObjectURL(item.url)); items = []; paint(); changed(); },
    };
    window.addEventListener('pagehide', event => { if (!event.persisted) items.forEach(item => URL.revokeObjectURL(item.url)); });
    paint();
  });
})();
