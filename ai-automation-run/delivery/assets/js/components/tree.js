(function (UI) {
  const render = (nodes, query = '') => nodes.map(node => {
    const match = `${node.code} ${node.name}`.toLowerCase().includes(query);
    const children = render(node.children || [], query);
    if (query && !match && !children) return '';
    const text = `${node.code} ${node.name}`;
    const index = query ? text.toLowerCase().indexOf(query) : -1;
    const label = index < 0 ? UI.escape(text) : `${UI.escape(text.slice(0, index))}<mark>${UI.escape(text.slice(index, index + query.length))}</mark>${UI.escape(text.slice(index + query.length))}`;
    return `<li>${children ? `<details open><summary class="yd-tree-item">${label}</summary><button class="yd-tree-item" data-action="tree-select" data-key="${UI.escape(node.id)}">选择本级</button><ul class="pl-4">${children}</ul></details>` : `<button class="yd-tree-item" data-action="tree-select" data-key="${UI.escape(node.id)}">${label}</button>`}</li>`;
  }).join('');
  UI.register('tree', root => { root.querySelector('[data-tree-items]').innerHTML = render(UI.data.tree || []); });
  UI.on('tree-search', target => { const root=target.closest('[data-ui="tree"]');root.querySelector('[data-tree-items]').innerHTML = render(UI.data.tree || [], target.value.trim().toLowerCase());root.querySelectorAll('[data-action="tree-select"]').forEach(node=>node.setAttribute('aria-current',String(node.dataset.key===root.dataset.selected))); });
  UI.on('tree-select', target => {
    const root = target.closest('[data-ui="tree"]');
    root.dataset.selected=target.dataset.key;
    root.querySelectorAll('[data-action="tree-select"]').forEach(node => node.setAttribute('aria-current', String(node === target)));
    UI.emit(root, 'ui:tree', { key: target.dataset.key });
  });
})(window.DeliveryUI);
