(function () {
  const themes = new Set(['red', 'blue', 'summer-red', 'winter-blue', 'spring-green', 'autumn-yellow', 'willow-green', 'lotus-green', 'star-gray', 'continent-blue', 'bureau-blue']);
  const normalized = value => value === 'default-light' || value === 'default-dark' ? 'red' : themes.has(value) ? value : null;
  const initial = document.body?.dataset.theme || document.documentElement.dataset.theme || 'red';

  function send(frame, theme) {
    frame.contentWindow?.postMessage({ type: 'delivery:set-theme', theme }, '*');
  }

  function apply(value) {
    const theme = normalized(value);
    if (!theme) return false;
    document.documentElement.dataset.theme = theme;
    if (document.body) document.body.dataset.theme = theme;
    document.querySelectorAll('iframe').forEach(frame => send(frame, theme));
    return true;
  }

  window.DeliveryTheme = { apply, current: () => document.documentElement.dataset.theme || initial, initial };
  window.addEventListener('message', event => {
    if (event.source === window.parent && event.data?.type === 'delivery:set-theme') apply(event.data.theme);
  });
  document.addEventListener('load', event => {
    if (event.target?.tagName === 'IFRAME') send(event.target, window.DeliveryTheme.current());
  }, true);
  const requested = new URLSearchParams(location.search).get('theme');
  if (requested) apply(requested);
})();
