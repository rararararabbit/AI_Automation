(function (UI) {
  UI.page = (rows, page, size) => {
    const totalPages = Math.max(1, Math.ceil(rows.length / size));
    const current = Math.min(Math.max(1, page), totalPages);
    return { rows: rows.slice((current - 1) * size, current * size), current, totalPages };
  };
  UI.on('page', target => {
    const table = UI.tables.get(target.closest('[data-ui="datatable"]').id);
    table.page += Number(target.dataset.step); table.render();
  });
  UI.on('page-size', target => {
    const table = UI.tables.get(target.closest('[data-ui="datatable"]').id);
    table.size = Number(target.value); table.page = 1; table.render();
  });
})(window.DeliveryUI);
