import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';

export const workbenchMode = 'mobile-workbench';
export const workbenchActions = ['switch-tab', 'search', 'navigate'];
const template = new URL('../workbench/index.html', import.meta.url);
const icons = new Set([...readFileSync(template,'utf8').matchAll(/<symbol id="([^"]+)"/g)].map(match=>match[1]));
const glyph = value => icons.has(value);
const themes = ['', 'purchase', 'sales', 'finance', 'seller', 'employee'];
const tones = ['', 'blue', 'gold', 'green', 'purple', 'red'];
const text = value => typeof value === 'string' && value.trim().length > 0;
const value = item => text(item) || Number.isFinite(item);
const optional = check => item => item == null || check(item);
const tuples = (items, checks) => Array.isArray(items) && items.every(item =>
  Array.isArray(item) && item.length <= checks.length && checks.every((check, index) => check(item[index])));
const shape = (item, keys) => item && typeof item === 'object' && !Array.isArray(item) &&
  Object.keys(item).every(key => keys.includes(key));

export function validateWorkbench(home, pages, entry, requiredActions) {
  const fail = label => { throw new Error('Mobile workbench: ' + label); };
  if (!shape(home, ['organization','tabs']) || !text(home.organization) || !Array.isArray(home.tabs) || !home.tabs.length) fail('organization and at least one tab are required');
  const pageTarget = (key,modes) => typeof key === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(key) && key !== entry &&
    pages.some(page => page.key === key && modes.includes(page.mode || page.kind));
  const target = key => pageTarget(key,['mobile-list-card']);
  const analysisTarget = key => pageTarget(key,['mobile-list-card','mobile-dashboard']);
  const metricOptions = options => shape(options,['icon','target']) &&
    optional(glyph)(options.icon) && optional(analysisTarget)(options.target);
  const share = value => typeof value === 'string' && /^(?:100(?:\.0+)?|[0-9]{1,2}(?:\.[0-9]+)?)%$/.test(value);
  const tabNames = new Set();
  for (const tab of home.tabs) {
    if (!shape(tab, ['label','theme','title','description','promo','appsTitle','appsRows','apps','tasksTitle','tasks','analytics','opportunities','notices','inbox','finance']) ||
      !text(tab.label) || tabNames.has(tab.label)) fail('tab labels must be unique and tab properties must be supported');
    tabNames.add(tab.label);
    if (!themes.includes(tab.theme ?? '') || (tab.appsRows != null && ![1,2].includes(tab.appsRows)) ||
      ['title','description','promo','appsTitle','tasksTitle'].some(key => tab[key] != null && typeof tab[key] !== 'string')) fail('invalid tab presentation: ' + tab.label);
    if (!tuples(tab.apps, [text,glyph,optional(tone => tones.includes(tone)),optional(glyph),target]) ||
      new Set((tab.apps || []).map(item => item[0])).size !== tab.apps.length) fail('every application must have a unique name, registered icon and existing business page target: ' + tab.label);
    if (!tuples(tab.tasks ?? [], [text,value,optional(target)]) ||
      !tuples(tab.analytics ?? [], [text, metrics => tuples(metrics, [text,value,optional(share),optional(metricOptions)]),optional(analysisTarget),optional(columns=>Number.isInteger(columns)&&columns>=1&&columns<=4)]) ||
      !tuples(tab.opportunities ?? [], [text,text,optional(target)]) ||
      !tuples(tab.notices ?? [], [text,value,glyph,optional(target)]) ||
      !tuples(tab.inbox ?? [], [text, items => tuples(items,[text,text,text,optional(flag => typeof flag === 'boolean'),optional(target)])])) fail('invalid component data or undeclared target: ' + tab.label);
    if (tab.finance != null && (!shape(tab.finance,['title','metrics','daily']) || !optional(text)(tab.finance.title) ||
      !tuples(tab.finance.metrics,[text,value,notes => tuples(notes,[text,optional(tone => ['up','down'].includes(tone))]),optional(target)]) ||
      !tuples(tab.finance.daily,[text,value]))) fail('invalid finance data or undeclared target: ' + tab.label);
  }
  const hasApps = home.tabs.some(tab => tab.apps.length);
  const hasNavigation=hasApps||home.tabs.some(tab=>(tab.analytics||[]).some(([,metrics,groupTarget])=>groupTarget||metrics.some(([, , ,options])=>options?.target)));
  if ((!Array.isArray(requiredActions)) || requiredActions.some(action => !workbenchActions.includes(action) ||
      (action === 'switch-tab' ? home.tabs.length < 2 : action==='navigate'?!hasNavigation:!hasApps))) fail('declared actions require corresponding controls');
}

export async function renderWorkbenchPage(page) {
  const html = await fs.readFile(template, 'utf8');
  const {organization, tabs} = page.home;
  const workspaces = Object.fromEntries(tabs.map(({label, ...tab}) => [label, {tasks:[], analytics:[], ...tab}]));
  const data = {organization, order:tabs.map(tab => tab.label), workspaces};
  return html.replace(/{{(title|pageKey|actions|workbenchData)}}/g, (_, key) => ({
    title: page.title.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
    pageKey: page.key,
    actions: page.requiredActions.join(','),
    workbenchData: JSON.stringify(data).replaceAll('<', '\\u003c')
  })[key]);
}
