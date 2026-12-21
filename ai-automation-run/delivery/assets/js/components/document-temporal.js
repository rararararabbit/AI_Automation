(function (UI) {
  const config = field => ({ kind: 'date', range: false, precision: 'minute', minuteStep: 1, secondStep: 1, ...field.temporal });
  const pad = (value, width = 2) => String(value).padStart(width, '0');
  const leap = year => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = (year, month) => [31, leap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] || 0;
  function parse(field, value) {
    if (typeof value !== 'string') return null;
    const settings = config(field), seconds = settings.precision === 'second';
    const pattern = settings.kind === 'month' ? /^(\d{4})-(\d{2})$/ : settings.kind === 'date' ? /^(\d{4})-(\d{2})-(\d{2})$/ : settings.kind === 'time' ? seconds ? /^(\d{2}):(\d{2}):(\d{2})$/ : /^(\d{2}):(\d{2})$/ : seconds ? /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/ : /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;
    const match = pattern.exec(value); if (!match) return null;
    const numbers = match.slice(1).map(Number), parts = { year: 2000, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
    if (settings.kind === 'time') [parts.hour, parts.minute, parts.second = 0] = numbers;
    else {
      [parts.year, parts.month, parts.day = 1] = numbers;
      if (settings.kind === 'datetime') [parts.hour, parts.minute, parts.second = 0] = numbers.slice(3);
    }
    return parts.year >= 1 && parts.year <= 9999 && parts.month >= 1 && parts.month <= 12 && parts.day >= 1 && parts.day <= days(parts.year, parts.month) && parts.hour >= 0 && parts.hour <= 23 && parts.minute >= 0 && parts.minute <= 59 && parts.second >= 0 && parts.second <= 59 ? parts : null;
  }
  function format(field, parts) {
    const settings = config(field), date = pad(parts.year, 4) + '-' + pad(parts.month) + (settings.kind === 'month' ? '' : '-' + pad(parts.day));
    const time = pad(parts.hour) + ':' + pad(parts.minute) + (settings.precision === 'second' ? ':' + pad(parts.second) : '');
    return settings.kind === 'time' ? time : settings.kind === 'datetime' ? date + ' ' + time : date;
  }
  function pattern(field) {
    const settings = config(field), time = settings.precision === 'second' ? 'HH:mm:ss' : 'HH:mm';
    return settings.kind === 'date' ? 'YYYY-MM-DD' : settings.kind === 'month' ? 'YYYY-MM' : settings.kind === 'time' ? time : 'YYYY-MM-DD ' + time;
  }
  function validate(field, value) {
    const settings = config(field), label = field.label || field.key || '日期时间';
    if (settings.range) {
      if (!Array.isArray(value) || value.length !== 0 && value.length !== 2) return label + '须为起止两端数组';
      if (!value.length) return null;
    } else {
      if (typeof value !== 'string') return label + '须为日期时间字符串';
      if (value === '') return null;
    }
    const values = settings.range ? value : [value];
    for (const item of values) {
      const parts = parse(field, item);
      if (!parts) return label + '须符合 ' + pattern(field);
      if ((settings.kind === 'time' || settings.kind === 'datetime') && (parts.minute % settings.minuteStep || settings.precision === 'second' && parts.second % settings.secondStep)) return label + '不符合配置的时间步长';
      if (settings.min && item < settings.min || settings.max && item > settings.max) return label + '超出可选范围';
    }
    if (settings.range && values[0] > values[1]) return label + '的开始不能晚于结束';
    return null;
  }
  function display(field, value) { return Array.isArray(value) ? value.join(' 至 ') : value ?? ''; }
  const blocked = (field, context = {}) => field.disabled || field.readonly || field.editable === false || (context.editing ?? UI.editing) === false;
  // Modal forms own their editing state; a readonly background list must not disable them.
  const editingContext = root => UI.dialogForms?.has(root?.closest?.('[data-dialog-form]')) ? { editing: true } : {};
  const emptyValue = field => config(field).range ? [] : '';
  const valuesOf = (field, value) => config(field).range ? Array.isArray(value) && value.length === 2 ? [...value] : ['', ''] : [typeof value === 'string' ? value : ''];
  const single = field => ({ ...field, temporal: { ...config(field), range: false } });
  const encoded = (field, value) => config(field).range ? JSON.stringify(Array.isArray(value) ? value : []) : String(value ?? '');
  const glyph = (name, fallback) => '<i class="bip-glyph" aria-hidden="true">&#x' + (UI.iconGlyphs?.[name] || fallback) + ';</i>';
  let activePanel = null;
  const typedDrafts = new WeakMap();

  // A selectable unit must have at least one valid completion. In particular a
  // min/max window and a minute/second step cannot expose an impossible hour.
  function candidate(field, base, update = {}) {
    const settings = config(field), item = { ...base, ...update }, one = single(field);
    const valid = parts => { const value = format(one, parts); return validate(one, value) ? null : value; };
    const exact = valid(item); if (exact) return exact;
    if (!['time', 'datetime'].includes(settings.kind)) return null;
    if (!parse(one, format(one, { ...item, hour: 0, minute: 0, second: 0 }))) return null;
    const date = pad(item.year, 4) + '-' + pad(item.month) + '-' + pad(item.day);
    if (settings.kind === 'datetime' && (settings.min && date < settings.min.slice(0, 10) || settings.max && date > settings.max.slice(0, 10))) return null;
    const limit = (value, fallback) => { const parsed = parse(one, value); return parsed ? parsed.hour * 3600 + parsed.minute * 60 + parsed.second : fallback; };
    const lower = settings.kind === 'time' || settings.min?.slice(0, 10) === date ? limit(settings.min, 0) : 0;
    const upper = settings.kind === 'time' || settings.max?.slice(0, 10) === date ? limit(settings.max, 86399) : 86399;
    const prefer = (value, limit, step) => [...new Set([value, ...Array.from({ length: Math.ceil(limit / step) }, (_, i) => i * step)])].filter(n => n >= 0 && n < limit && n % step === 0);
    const hours = 'hour' in update || 'minute' in update || 'second' in update ? [item.hour] : prefer(item.hour, 24, 1);
    const minutes = 'minute' in update || 'second' in update ? [item.minute] : prefer(item.minute, 60, settings.minuteStep);
    const seconds = settings.precision === 'second' ? 'second' in update ? [item.second] : prefer(item.second, 60, settings.secondStep) : [0];
    for (const hour of hours) for (const minute of minutes) {
      const beginning = hour * 3600 + minute * 60; if (beginning > upper || beginning + 59 < lower) continue;
      for (const second of seconds) { if (beginning + second < lower || beginning + second > upper) continue; const value = valid({ ...item, hour, minute, second }); if (value) return value; }
    }
    return null;
  }

  function markup(field, value, id, attributes = '', context = {}) {
    const e = UI.escape, settings = config(field), current = valuesOf(field, value), disabled = blocked(field, context);
    const data = { label: field.label, temporal: settings, disabled: field.disabled, readonly: field.readonly, editable: field.editable };
    const placeholder = index => Array.isArray(field.placeholder) ? field.placeholder[index] ?? '' : field.placeholder ?? '';
    const input = (item, index) => '<input type="text" id="' + e(id + (index ? '-end' : '')) + '" data-temporal-input="' + index + '" data-action="document-temporal-open" ' + attributes + ' value="' + e(item) + '" placeholder="' + e(placeholder(index)) + '" aria-label="' + e(field.label + (settings.range ? index ? '结束' : '开始' : '')) + '" role="combobox" aria-haspopup="dialog" aria-expanded="false" autocomplete="off" ' + (disabled ? 'disabled' : '') + '>';
    return '<span class="bip-temporal-control' + (settings.range ? ' bip-temporal-control-range' : '') + (settings.kind === 'time' && !settings.range ? ' is-time' : '') + (disabled ? ' is-disabled' : '') + '" data-ui="document-temporal" data-temporal-field="' + e(JSON.stringify(data)) + '"><input type="hidden" data-temporal-value ' + (field.key ? 'name="' + e(field.key) + '" ' : '') + attributes + ' value="' + e(encoded(field, value)) + '">' + input(current[0], 0) + (settings.range ? '<span class="bip-temporal-separator" aria-hidden="true">~</span>' + input(current[1], 1) : '') + '<button type="button" class="bip-temporal-clear" data-temporal-trigger-clear aria-label="清除' + e(field.label) + '" ' + (disabled ? 'disabled ' : '') + (current.every(item => !item) ? 'hidden' : '') + '>' + glyph('date-clear', 'e66b') + '</button><button type="button" class="bip-temporal-suffix" data-action="document-temporal-open" ' + attributes + ' aria-label="选择' + e(field.label) + '" ' + (disabled ? 'disabled' : '') + '>' + (settings.kind === 'time' && !settings.range ? glyph('clock', 'e742') : glyph('calendar', 'e646')) + '</button></span>';
  }
  function paint(root, field, value, { pending = false } = {}) {
    if (!root) return;
    const values = valuesOf(field, value), input = root.querySelector('[data-temporal-value]');
    if (!pending && input) input.value = encoded(field, value);
    for (const element of root.querySelectorAll('[data-temporal-input]')) {
      element.value = values[Number(element.dataset.temporalInput)] ?? '';
      element.removeAttribute('aria-invalid');
    }
    const clear = root.querySelector('[data-temporal-trigger-clear]'); if (clear) clear.hidden = values.every(item => !item);
  }
  function rootField(root) { try { return JSON.parse(root.dataset.temporalField); } catch { return null; } }
  function readValue(root, field) {
    const raw = root.querySelector('[data-temporal-value]')?.value || '';
    if (!config(field).range) return raw;
    try { return JSON.parse(raw); } catch { return []; }
  }
  function modalFocusRestorer(root, index = 0, trigger = null) {
    const dialog = root?.closest?.('dialog[open]'), active = document.activeElement;
    const fromTrigger = trigger?.isConnected && root?.contains(trigger) && (active === document.body || active === dialog);
    if (!dialog || !root.contains(active) && active?.closest?.('.bip-temporal-panel')?.control !== root && !fromTrigger) return () => {};
    const input = active?.matches?.('[data-temporal-input]') ? active : root.querySelectorAll('[data-temporal-input]')[index], id = input?.id;
    return () => {
      // A standard form may replace this input on commit. Restore only focus
      // lost by this action, within the same still-open modal and stable field.
      if (id && dialog.isConnected && dialog.open && (document.activeElement === document.body || document.activeElement === dialog))
        [...dialog.querySelectorAll('[data-temporal-input]')].find(node => node.id === id)?.focus({ preventScroll: true });
    };
  }
  function emitValue(root, field, value, trigger = null) {
    if (!field || blocked(field, editingContext(root))) return false;
    const message = validate(field, value);
    if (message) { UI.message?.(message, 'warning'); paint(root, field, readValue(root, field)); return false; }
    const input = root.querySelector('[data-temporal-value]'), previous = readValue(root, field);
    const restoreFocus = modalFocusRestorer(root, 0, trigger);
    activePanel?.close(); paint(root, field, value);
    typedDrafts.delete(root);
    if (encoded(field, previous) !== encoded(field, value)) input.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { source: 'temporal', priorValue: previous, value } }));
    restoreFocus(); return true;
  }
  function acceptInput(root, field, leaving = false) {
    const values = [...root.querySelectorAll('[data-temporal-input]')].map(node => node.value.trim());
    if (config(field).range && values.some(Boolean) && values.some(value => !value)) {
      const message = values.filter(Boolean).map(value => validate(single(field), value)).find(Boolean);
      if (message) { UI.message?.(message, 'warning'); typedDrafts.delete(root); paint(root, field, readValue(root, field)); return false; }
      if (leaving) { typedDrafts.delete(root); paint(root, field, readValue(root, field)); }
      else { typedDrafts.set(root, values); if (activePanel?.control === root) activePanel.updateDraft(values); }
      return false;
    }
    return emitValue(root, field, config(field).range ? values.every(value => !value) ? [] : values : values[0]);
  }
  document.addEventListener('change', event => {
    const input = event.target; if (!input.matches?.('[data-temporal-input]')) return;
    const root = input.closest('[data-ui="document-temporal"]'), field = root && rootField(root); if (!field) return;
    acceptInput(root, field);
  });
  document.addEventListener('focusin', event => {
    const input = event.target; if (!input.matches?.('[data-temporal-input]')) return;
    const root = input.closest('[data-ui="document-temporal"]');
    if (activePanel?.control === root) activePanel.activate(Number(input.dataset.temporalInput));
  });
  document.addEventListener('focusout', event => {
    const input = event.target; if (!input.matches?.('[data-temporal-input]')) return;
    const root = input.closest('[data-ui="document-temporal"]');
    if (!root || !typedDrafts.has(root) || root.contains(event.relatedTarget) || activePanel?.control === root && activePanel.contains(event.relatedTarget)) return;
    typedDrafts.delete(root); const field = rootField(root);
    if (activePanel?.control === root) activePanel.close(); else if (field) paint(root, field, readValue(root, field));
  });
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-temporal-trigger-clear]'); if (!button || button.disabled) return;
    event.preventDefault(); const root = button.closest('[data-ui="document-temporal"]'), field = rootField(root);
    if (field) emitValue(root, field, emptyValue(field), button);
  });
  document.addEventListener('keydown', event => {
    const input = event.target; if (!input.matches?.('[data-temporal-input]')) return;
    if (event.key === 'Enter') { event.preventDefault(); input.dispatchEvent(new Event('change', { bubbles: true })); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); input.click(); }
  });

  function open(field, value, { anchor, onConfirm, required = field.required } = {}) {
    if (!anchor?.getBoundingClientRect) return null;
    const root = anchor.closest?.('[data-ui="document-temporal"]') || null;
    if (blocked(field, editingContext(root || anchor))) return null;
    const hostDialog = anchor.closest?.('dialog[open]') || null;
    if (activePanel?.control === root && root) { activePanel.activate(Number(anchor.dataset.temporalInput || 0)); return activePanel; }
    activePanel?.close();
    const settings = config(field), one = single(field), e = UI.escape;
    const timed = settings.kind === 'time' || settings.kind === 'datetime', confirm = settings.kind === 'datetime' || settings.range && timed;
    const now = new Date(), seed = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate(), hour: 0, minute: 0, second: 0 };
    let committed = settings.range ? [...(Array.isArray(value) ? value : [])] : typeof value === 'string' ? value : '';
    const draft = valuesOf(field, committed);
    const initial = draft.map(item => { const base = parse(one, item) || parse(one, settings.min) || { ...seed }; return parse(one, candidate(one, base)) || base; });
    let endpoint = Math.min(settings.range ? 1 : 0, Number(anchor.dataset.temporalInput || 0)), view = { year: initial[endpoint].year, month: initial[endpoint].month }, header = null, dirty = false, closed = false, focusedEndpoint = -1;
    const panel = document.createElement('div'); panel.className = 'bip-temporal-panel' + (settings.range ? ' is-range' : '') + (settings.kind === 'time' && !settings.range ? ' is-time-only' : '');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', field.label); panel.tabIndex = -1; panel.control = root;
    panel.innerHTML = (settings.range ? '<span class="bip-temporal-range-arrow" data-temporal-range-arrow aria-hidden="true"></span>' : '') + '<div class="bip-temporal-surface"><div class="bip-temporal-panels" data-temporal-panels></div><div data-temporal-footer></div><p class="bip-temporal-error" role="alert" data-temporal-error></p></div>';
    const content = panel.querySelector('[data-temporal-panels]'), footer = panel.querySelector('[data-temporal-footer]'), error = panel.querySelector('[data-temporal-error]');
    const parts = () => parse(one, draft[endpoint]) || { ...initial[endpoint] };
    const result = () => settings.range ? draft.every(item => !item) ? [] : [...draft] : draft[0];
    const dirtyPaint = () => paint(root, field, result(), { pending: true });
    const shifted = (base, amount) => { const index = (base.year - 1) * 12 + base.month - 1 + amount; return { year: Math.floor(index / 12) + 1, month: index % 12 + 1 }; };
    function position(event) {
      if (event?.target?.nodeType && panel.contains(event.target)) return;
      const rect = (root || anchor).getBoundingClientRect();
      const width = window.innerWidth || document.documentElement.clientWidth, height = window.innerHeight || document.documentElement.clientHeight;
      // Measure the reference layout before choosing a compact layout. Limiting
      // only the outer width leaves the fixed calendar/time columns clipped.
      panel.classList.toggle('is-stacked', false);
      panel.classList.toggle('is-stacked', content.scrollWidth > content.clientWidth);
      const size = panel.getBoundingClientRect();
      const inputs = root ? [...root.querySelectorAll('[data-temporal-input]')] : [];
      const arrowLeft = settings.range && endpoint && inputs[1] ? Math.max(0, inputs[1].getBoundingClientRect().left - inputs[0].getBoundingClientRect().left) : 0;
      const shift = arrowLeft > size.width - 20 ? arrowLeft : 0;
      panel.style.left = Math.max(4, Math.min(rect.left + shift, width - size.width - 4)) + 'px';
      const below = rect.bottom + size.height + 4 <= height || rect.top < size.height + 4;
      panel.dataset.placement = below ? 'bottom' : 'top';
      panel.style.top = Math.max(4, Math.min(below ? rect.bottom + 4 : rect.top - size.height - 4, height - size.height - 4)) + 'px';
      const arrow = settings.range && panel.querySelector('[data-temporal-range-arrow]'); if (arrow) arrow.style.left = arrowLeft - shift + 'px';
    }
    function commit(keepOpen = false) {
      const next = result(), message = validate(field, next) || (required && (Array.isArray(next) ? !next.length : next === '') ? '请选择' + field.label : '');
      if (message) { error.textContent = message; position(); return false; }
      const restoreFocus = modalFocusRestorer(root, endpoint);
      if (onConfirm?.(next, { keepOpen }) === false) return false;
      committed = Array.isArray(next) ? [...next] : next; dirty = false; paint(root, field, committed);
      if (!keepOpen) panel.close(); restoreFocus(); return true;
    }
    function activate(index) {
      endpoint = Math.min(settings.range ? 1 : 0, Math.max(0, index)); header = null;
      const current = parts(); view = { year: current.year, month: current.month }; render();
      for (const input of root?.querySelectorAll('[data-temporal-input]') || []) input.setAttribute('aria-expanded', 'true');
    }
    panel.activate = activate;
    panel.updateDraft = values => { values.forEach((item, index) => { draft[index] = item; }); dirty = true; render(); };
    panel.close = () => {
      if (closed) return; closed = true; paint(root, field, committed);
      if (root) typedDrafts.delete(root);
      for (const input of root?.querySelectorAll('[data-temporal-input]') || []) { input.setAttribute('aria-expanded', 'false'); input.removeAttribute('data-temporal-active'); }
      document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', position); window.removeEventListener('scroll', position, true);
      hostDialog?.removeEventListener('close', panel.close);
      if (hostDialog?.open && root?.isConnected && panel.contains(document.activeElement)) root.querySelectorAll('[data-temporal-input]')[endpoint]?.focus();
      panel.remove(); if (activePanel === panel) activePanel = null; panel.dispatchEvent(new Event('close'));
    };
    function outside(event) {
      if (panel.contains(event.target) || (root || anchor).contains(event.target)) return;
      if (root) {
        const entered = [...root.querySelectorAll('[data-temporal-input]')].map(input => input.value.trim());
        if (entered.some((item, index) => item !== draft[index])) { acceptInput(root, field, true); if (!closed) panel.close(); return; }
      }
      if (!settings.range && settings.kind === 'datetime' && dirty) commit(); else panel.close();
    }
    function escape(event) { if (event.key === 'Escape') { event.preventDefault(); panel.close(); } }
    function calendarMarkup(month, index) {
      const isMonth = settings.kind === 'month', current = parse(one, draft[endpoint]), today = pad(seed.year, 4) + '-' + pad(seed.month) + '-' + pad(seed.day);
      const nav = (amount, year) => '<button type="button" data-temporal-nav="' + amount + '" data-temporal-calendar="' + index + '" data-temporal-nav-year="' + year + '" aria-label="' + (amount < 0 ? '上一' : '下一') + (year ? '年' : '月') + '" ' + ((year ? month.year + amount < 1 || month.year + amount > 9999 : (month.year - 1) * 12 + month.month - 1 + amount < 0 || (month.year - 1) * 12 + month.month - 1 + amount >= 9999 * 12) ? 'disabled' : '') + '>' + glyph(year ? amount < 0 ? 'date-year-prev' : 'date-year-next' : amount < 0 ? 'arrow-left' : 'arrow-right', year ? amount < 0 ? 'f64c' : 'f66c' : amount < 0 ? 'e612' : 'e611') + '</button>';
      const head = '<div class="bip-temporal-calendar-head">' + nav(-1, true) + (!isMonth ? nav(-1, false) : '') + '<button type="button" class="bip-temporal-header-view" data-temporal-header="' + index + '">' + month.year + '年' + (!isMonth ? ' &nbsp;' + month.month + '月' : '') + glyph('date-caret', 'e637') + '</button>' + (!isMonth ? nav(1, false) : '') + nav(1, true) + (settings.range && !isMonth ? '<button type="button" class="bip-temporal-today-view" data-temporal-view-today="' + index + '" aria-label="返回今日">' + glyph('date-today', 'e82a') + '</button>' : '') + '</div>';
      const start = draft[0]?.slice(0, isMonth ? 7 : 10), end = settings.range ? draft[1]?.slice(0, isMonth ? 7 : 10) : '';
      const cell = (date, label, outsideMonth = false) => {
        const token = format(one, { ...parts(), ...date }), key = token.slice(0, isMonth ? 7 : 10);
        const selected = settings.range ? !outsideMonth && (key === start || key === end) : !!current && current.year === date.year && current.month === date.month && (isMonth || current.day === date.day);
        const between = settings.range && !outsideMonth && start && end && key > start && key < end;
        const permitted = candidate(one, { ...parts(), ...date });
        return '<td class="' + (outsideMonth ? 'is-outside ' : '') + (selected ? 'is-selected ' : '') + (between ? 'is-in-range ' : '') + (!isMonth && key === today ? 'is-today ' : '') + (!permitted ? 'is-disabled' : '') + '"><button type="button" data-temporal-date="' + e(key) + '" aria-label="' + e(key) + '" aria-pressed="' + selected + '" ' + (!permitted ? 'disabled' : '') + '>' + label + '</button></td>';
      };
      let table;
      if (isMonth) table = '<table class="bip-temporal-months"><tbody>' + Array.from({ length: 4 }, (_, row) => '<tr>' + Array.from({ length: 3 }, (_, col) => { const number = row * 3 + col + 1; return cell({ year: month.year, month: number, day: 1 }, number + '月'); }).join('') + '</tr>').join('') + '</tbody></table>';
      else {
        const first = new Date(0); first.setUTCFullYear(month.year, month.month - 1, 1); first.setUTCHours(0, 0, 0, 0); const offset = (first.getUTCDay() + 6) % 7;
        table = '<table class="bip-temporal-days"><thead><tr>' + [...'一二三四五六日'].map(label => '<th>' + label + '</th>').join('') + '</tr></thead><tbody>' + Array.from({ length: 6 }, (_, row) => '<tr>' + Array.from({ length: 7 }, (_, col) => {
          const instant = new Date(first); instant.setUTCDate(1 + row * 7 + col - offset);
          const date = { year: instant.getUTCFullYear(), month: instant.getUTCMonth() + 1, day: instant.getUTCDate() };
          return date.year < 1 || date.year > 9999 ? '<td></td>' : cell(date, date.day, date.month !== month.month);
        }).join('') + '</tr>').join('') + '</tbody></table>';
      }
      let selector = '';
      if (header?.index === index) {
        const years = Array.from({ length: 400 }, (_, n) => seed.year - 200 + n).filter(year => year > 0 && year <= 9999);
        selector = '<div class="bip-temporal-header-mask" data-temporal-header-mask></div><div class="bip-temporal-header-selector"><div data-temporal-header-years>' + years.map(year => '<button type="button" data-temporal-header-year="' + year + '" aria-pressed="' + (year === header.year) + '">' + year + (year === header.year ? ' 年' : '') + '</button>').join('') + '</div>' + (!isMonth ? '<div data-temporal-header-months>' + Array.from({ length: 12 }, (_, n) => '<button type="button" data-temporal-header-month="' + (n + 1) + '" aria-pressed="' + (n + 1 === month.month) + '">' + (n + 1) + (n + 1 === month.month ? ' 月' : '') + '</button>').join('') + '</div>' : '') + '</div>';
      }
      return '<section class="bip-temporal-calendar">' + head + '<div class="bip-temporal-calendar-body">' + table + '</div>' + selector + '</section>';
    }
    function timeMarkup() {
      const current = parts(), standalone = settings.kind === 'time' && !settings.range;
      const columns = [{ key: 'hour', label: '时', count: 24, step: 1 }, { key: 'minute', label: '分', count: 60, step: settings.minuteStep }, ...(settings.precision === 'second' ? [{ key: 'second', label: '秒', count: 60, step: settings.secondStep }] : [])];
      return '<section class="bip-temporal-time' + (standalone ? ' is-standalone' : '') + '">' + (settings.kind === 'datetime' ? '<div class="bip-temporal-time-head">' + pad(current.hour) + ':' + pad(current.minute) + (settings.precision === 'second' ? ':' + pad(current.second) : '') + '</div>' : '') + '<div class="bip-temporal-time-columns">' + columns.map(column => '<div class="bip-temporal-time-list" data-temporal-time-list="' + column.key + '" role="listbox" aria-label="' + column.label + '"><div>' + Array.from({ length: Math.ceil(column.count / column.step) }, (_, n) => n * column.step).map(number => '<button type="button" role="option" data-temporal-part="' + column.key + '" data-temporal-number="' + number + '" aria-label="' + number + column.label + '" aria-selected="' + (current[column.key] === number) + '" ' + (!candidate(one, current, { [column.key]: number }) ? 'disabled' : '') + '>' + pad(number) + '</button>').join('') + '</div></div>').join('') + '</div></section>';
    }
    function render() {
      view.year = Math.max(1, Math.min(9999, view.year));
      if (settings.range && !timed && settings.kind === 'month') view.year = Math.min(9998, view.year);
      if (settings.range && !timed && settings.kind === 'date' && view.year === 9999) view.month = Math.min(11, view.month);
      panel.dataset.temporalEndpoint = String(endpoint);
      for (const input of root?.querySelectorAll('[data-temporal-input]') || []) input.dataset.temporalActive = String(Number(input.dataset.temporalInput) === endpoint);
      const calendars = settings.kind === 'time' ? '' : calendarMarkup(view, 0) + (settings.range && !timed ? calendarMarkup(settings.kind === 'month' ? { year: Math.min(9999, view.year + 1), month: 1 } : shifted(view, 1), 1) : '');
      content.innerHTML = calendars + (timed ? timeMarkup() : '');
      footer.innerHTML = confirm ? '<div class="bip-temporal-footer"><ul>' + (!settings.range ? '<li><button type="button" class="bip-temporal-now" data-temporal-now>此刻</button></li>' : '') + '<li class="bip-temporal-ok"><button type="button" class="bip-temporal-confirm" data-temporal-confirm>确定</button></li></ul></div>' : '';
      error.textContent = '';
      for (const list of panel.querySelectorAll('[data-temporal-time-list]')) {
        const selected = list.querySelector('[aria-selected="true"]'); if (selected) list.scrollTop = selected.offsetTop - list.firstElementChild.offsetTop;
      }
      const years = panel.querySelector('[data-temporal-header-years]');
      if (header && years) { const selected = years.querySelector('[aria-pressed="true"]'); if (selected) years.scrollTop = selected.offsetTop - years.offsetTop - 80; }
      const months = panel.querySelector('[data-temporal-header-months]');
      if (header && months) { const selected = months.querySelector('[aria-pressed="true"]'); if (selected) months.scrollTop = selected.offsetTop - months.offsetTop - 80; }
      position();
      if (focusedEndpoint !== endpoint && root) { focusedEndpoint = endpoint; root.querySelectorAll('[data-temporal-input]')[endpoint]?.focus(); }
    }
    panel.addEventListener('pointerdown', event => { if (event.target.closest?.('button')) event.preventDefault(); });
    panel.addEventListener('click', event => {
      if (event.target.hasAttribute?.('data-temporal-header-mask')) { header = null; render(); return; }
      const button = event.target.closest('button'); if (!button || button.disabled) return;
      const data = button.dataset;
      if ('temporalNav' in data) {
        view = data.temporalNavYear === 'true' ? { ...view, year: view.year + Number(data.temporalNav) } : shifted(view, Number(data.temporalNav)); header = null;
      } else if ('temporalHeader' in data) {
        const index = Number(data.temporalHeader), month = index ? settings.kind === 'month' ? { year: view.year + 1, month: 1 } : shifted(view, 1) : view;
        header = header?.index === index ? null : { index, year: month.year };
      } else if ('temporalHeaderYear' in data) {
        header.year = Number(data.temporalHeaderYear);
        if (settings.kind === 'month') { view.year = header.year - header.index; header = null; }
      } else if ('temporalHeaderMonth' in data) {
        view = shifted({ year: header.year, month: Number(data.temporalHeaderMonth) }, -header.index); header = null;
      } else if ('temporalViewToday' in data) { view = shifted({ year: seed.year, month: seed.month }, -Number(data.temporalViewToday)); header = null;
      } else if ('temporalDate' in data) {
        const date = data.temporalDate.split('-').map(Number), next = candidate(one, { ...parts(), year: date[0], month: date[1], day: date[2] || 1 }); if (!next) return;
        draft[endpoint] = next; dirty = true; header = null; dirtyPaint();
        if (!settings.range && !timed) { commit(); return; }
        if (settings.range && !timed) { if (endpoint === 0) { endpoint = 1; } else { if (commit()) return; } }
      } else if ('temporalPart' in data) {
        const next = candidate(one, parts(), { [data.temporalPart]: Number(data.temporalNumber) }); if (!next) return;
        draft[endpoint] = next; dirty = true; dirtyPaint();
        if (!settings.range && settings.kind === 'time' && !commit(true)) return;
      } else if ('temporalConfirm' in data) {
        if (settings.range && endpoint === 0) {
          const message = validate(one, draft[0]) || (!draft[0] ? '请选择' + field.label : '');
          if (message) { error.textContent = message; position(); return; }
          if (draft[1] && !commit(true)) return;
          endpoint = 1; const next = parts(); view = { year: next.year, month: next.month }; dirtyPaint();
        } else { commit(); return; }
      } else if ('temporalNow' in data) {
        const current = new Date(), next = { year: current.getFullYear(), month: current.getMonth() + 1, day: current.getDate(), hour: current.getHours(), minute: current.getMinutes(), second: settings.precision === 'second' ? current.getSeconds() : 0 };
        const message = validate(one, format(one, next)); if (message) { error.textContent = message; position(); return; }
        draft[endpoint] = format(one, next); dirty = true; commit(); return;
      } else return;
      const message = error.textContent; render(); if (message) { error.textContent = message; position(); }
    });
    // Reuse the native popover layer already used by standard popovers: transformed
    // modal ancestors must neither shift viewport coordinates nor clip the calendar.
    if (hostDialog) panel.setAttribute('popover', 'manual');
    (hostDialog || document.body).append(panel);
    if (hostDialog) panel.showPopover();
    activePanel = panel; hostDialog?.addEventListener('close', panel.close, { once: true });
    document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', escape, true);
    window.addEventListener('resize', position); window.addEventListener('scroll', position, true);
    activate(endpoint); return panel;
  }
  UI.documentTemporal = { config, days, parse, format, pattern, validate, display, candidate, markup, open };
})(window.DeliveryUI);
