(function (UI) {
  let active = null;
  const opened = new Map();
  function activate(key) {
    active = key;
    document.querySelector('[data-frame-home]').hidden = key !== null;
    document.querySelector('[data-frame-content]').hidden = key === null;
    document.querySelector('[data-action="frame-home"]').setAttribute('aria-selected', String(key === null));
    opened.forEach((entry, id) => { entry.iframe.hidden = id !== key; entry.button.setAttribute('aria-selected', String(id === key)); });
  }
  UI.on('frame-home', () => activate(null));
  UI.on('frame-open', target => {
    const key = target.dataset.key;
    const page = UI.model.navigation.find(item => item.key === key); if (!page) return;
    if (!opened.has(key)) {
      const iframe = document.createElement('iframe'); iframe.src = `${page.key}.html`; iframe.title = page.title; iframe.className = 'w-full h-[calc(100vh-88px)] border-0';
      const group = document.createElement('div'); group.className = 'inline-flex items-center';
      const button = document.createElement('button'); button.className = 'yd-tab'; button.textContent = page.title; button.onclick = () => activate(key);
      const close = document.createElement('button'); close.className = 'yd-icon-button'; close.innerHTML = UI.standardIcon('close'); close.setAttribute('aria-label', `关闭 ${page.title}`);
      close.onclick = () => { const keys = [...opened.keys()]; const index = keys.indexOf(key); iframe.remove(); group.remove(); opened.delete(key); if (active === key) activate(keys[index - 1] || keys[index + 1] || null); };
      group.append(button, close); document.querySelector('[data-frame-tabs]').append(group); document.querySelector('[data-frame-content]').append(iframe); opened.set(key, { iframe, button });
    }
    activate(key);
  });
  UI.on('workbench-edit', target => {
    const root = document.querySelector('[data-workbench-cards]'); const edit = root.dataset.edit !== 'true'; root.dataset.edit = String(edit); target.setAttribute('aria-pressed', String(edit));
    root.querySelectorAll('[data-card-toggle]').forEach(node => { node.hidden = !edit; });
  });
  UI.on('card-toggle', target => { target.closest('[data-workbench-card]').querySelector('[data-card-body]').hidden = !target.checked; });
  UI.on('calendar', target => {
    const label = document.querySelector('[data-calendar-date]');
    const date = new Date(label.dataset.date); date.setDate(date.getDate() + Number(target.dataset.step));
    label.dataset.date = date.toISOString(); label.textContent = date.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });
  });
})(window.DeliveryUI);
