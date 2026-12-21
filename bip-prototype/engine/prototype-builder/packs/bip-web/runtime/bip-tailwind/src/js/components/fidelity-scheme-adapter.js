(function (UI) {
  // Reference-fidelity copies the laboratory shell; replace only its query
  // actions in the generated business page, never in the laboratory itself.
  for (const action of ['source-query', 'source-reset', 'source-instant', 'source-scheme']) UI.actions.delete(action);
  const form = () => document.querySelector('[data-ui="searchform"]');
  UI.on('source-query', () => UI.search.apply(form()));
  UI.on('source-reset', () => { UI.resetAdvanced?.(); UI.search.setValues(form(), UI.model.defaults || {}); UI.search.apply(form()); });
  UI.on('source-instant', target => {
    const scheme = UI.getSchemes().find(item => item.id === (UI.activeScheme || 'default'));
    if (scheme?.autoQuery === false) return;
    UI.search.apply(target.closest('form'));
  });
  UI.on('source-scheme', target => {
    const scheme = UI.getSchemes().find(item => item.id === target.dataset.id);
    if (!scheme || UI.setAdvancedConditions?.(scheme.advancedConditions || [], { apply: false, scheme }) === false) return;
    UI.search.setValues(form(), scheme.values || {});
    UI.activeScheme = scheme.id;
    if (!UI.write(`active-scheme:${UI.model.key}`, scheme.id)) UI.message('方案已切换，但无法记住当前方案', 'warning');
    UI.renderSchemes();
    if (scheme.autoQuery !== false) UI.search.apply(form());
  });
})(window.DeliveryUI);
