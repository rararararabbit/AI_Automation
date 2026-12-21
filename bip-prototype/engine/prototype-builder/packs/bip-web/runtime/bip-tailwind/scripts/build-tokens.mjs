import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { at } from './paths.mjs';

const tokenReference = value => value.replace(/\{([\w-]+)\}/g, 'var(--yd-$1)');

export function compileTokens(tokens, options = {}) {
  const selectedTheme = options.theme || tokens.defaultTheme || 'red';
  const themes = tokens.themes || {};
  if (selectedTheme && themes[selectedTheme] === undefined && Object.keys(themes).length) throw new Error(`Unknown theme: ${selectedTheme}`);
  const themeValues = themeName => ({ ...tokens.values, ...(themes[themeName]?.values || {}) });
  const activeValues = themeValues(selectedTheme);
  const names = new Set(Object.keys(tokens.values));
  const resolve = (name, trail = [], values = activeValues) => {
    if (!names.has(name)) throw new Error(`Unknown token: ${name}`);
    if (trail.includes(name)) throw new Error(`Token cycle: ${[...trail, name].join(' -> ')}`);
    const value = values[name];
    if (typeof value !== 'string' || /[;{}<>]|url\s*\(/i.test(value.replace(/\{[\w-]+\}/g, ''))) throw new Error(`Invalid token: ${name}`);
    return value.replace(/\{([\w-]+)\}/g, (_, ref) => resolve(ref, [...trail, name], values));
  };
  const css = [];
  const pushCssBlock = (selector, values) => {
    css.push(`${selector} {`);
    for (const [name, value] of Object.entries(values)) {
      if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`Invalid token name: ${name}`);
      resolve(name, [], values);
      css.push(`  --yd-${name}: ${tokenReference(value)};`);
    }
    css.push('}', '');
  };
  pushCssBlock(':root', activeValues);
  for (const themeName of Object.keys(themes)) pushCssBlock(`:root[data-theme="${themeName}"], body[data-theme="${themeName}"]`, themeValues(themeName));
  const extend = {};
  for (const [group, entries] of Object.entries(tokens.theme)) {
    extend[group] = Object.fromEntries(Object.entries(entries).map(([key, name]) => {
      resolve(name);
      return [key, `var(--yd-${name})`];
    }));
  }
  const tokenUnion = Object.keys(tokens.values).map(name => JSON.stringify(name)).join(' | ') || 'never';
  const themeUnion = (Object.keys(themes).length ? Object.keys(themes) : [selectedTheme]).map(name => JSON.stringify(name)).join(' | ');
  const types = `// Generated from tokens.json; do not edit.\nexport type DeliveryThemeName = ${themeUnion};\nexport type DeliveryTokenName = ${tokenUnion};\nexport type DeliveryTokenValue = string;\nexport type DeliveryTokenMap = Record<DeliveryTokenName, DeliveryTokenValue>;\nexport type DeliveryThemeOverride = Partial<DeliveryTokenMap>;\nexport interface DeliveryTokenContract {\n  version: 1;\n  defaultTheme?: DeliveryThemeName;\n  values: DeliveryTokenMap;\n  themes?: Record<DeliveryThemeName, { label?: string; values: DeliveryThemeOverride }>;\n}\nexport declare const tokens: DeliveryTokenContract;\n`;
  return { css: css.join('\n').trimEnd() + '\n', theme: `// Generated from tokens.json; do not edit.\nmodule.exports = ${JSON.stringify(extend, null, 2)};\n`, types };
}

export async function buildTokens(file = at('tokens.json'), out = at('generated'), options = {}) {
  const result = compileTokens(JSON.parse(await fs.readFile(file, 'utf8')), options);
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(path.join(out, 'tokens.css'), result.css);
  await fs.writeFile(path.join(out, 'tailwind.theme.js'), result.theme);
  await fs.writeFile(path.join(out, 'tokens.d.ts'), result.types);
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const themeIndex = args.indexOf('--theme');
  const positionalTheme = args.find((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--theme');
  const theme = themeIndex >= 0 ? args[themeIndex + 1] : positionalTheme;
  if (themeIndex >= 0 && (!theme || theme.startsWith('--'))) throw new Error('Missing value for --theme');
  await buildTokens(at('tokens.json'), at('generated'), { theme });
  console.log('Built tokens.css, tailwind.theme.js and tokens.d.ts');
}
