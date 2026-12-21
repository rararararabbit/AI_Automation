/**
 * mobile-tailwind 令牌编译器
 * 输入：tokens.json（--mui-* / --ynfm-* 真值，亮色 + 暗色）
 * 输出：assets/css/tokens.css（CSS 自定义属性）+ generated/tailwind.theme.js（theme.extend 映射）
 *
 * 与 bip-tailwind 的差异：移动端令牌为「组件级扁平变量」，键名直接就是完整变量名去 -- 前缀，
 * 因此 CSS 变量名为 `--${name}`，不做 yd- 前缀拼接。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { at } from './paths.mjs';

const cssVar = (name) => `--${name}`;

function assertValue(name, value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`令牌 ${name} 的值为空或非字符串`);
  if (/[;{}<>]/.test(value)) throw new Error(`令牌 ${name} 的值包含非法字符: ${value}`);
  if (/url\s*\(/i.test(value)) throw new Error(`令牌 ${name} 的值包含 url()，违反离线约束: ${value}`);
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`令牌名不符合规范: ${name}`);
}

function pushBlock(lines, selector, values) {
  lines.push(`${selector} {`);
  for (const [name, value] of Object.entries(values)) {
    assertValue(name, value);
    lines.push(`  ${cssVar(name)}: ${value};`);
  }
  lines.push('}', '');
}

/** 暗色主题在移动端既有 data-prefers-color-scheme（真组件行为），也兼容 data-theme（PC 约定） */
function themeSelector(key) {
  if (key === 'dark') return `html[data-prefers-color-scheme="dark"], :root[data-theme="dark"]`;
  return `:root[data-theme="${key}"]`;
}

export function compileTokens(tokens) {
  const themes = tokens.themes || {};
  const values = tokens.values;
  if (!values || !Object.keys(values).length) throw new Error('tokens.json 缺少 values');

  const lines = [
    '/* 自动生成，请勿手改 —— 源: tokens.json（preview-app 移动端真组件令牌） */',
    '',
  ];
  pushBlock(lines, ':root', values);

  const themeKeys = Object.keys(themes);
  for (const key of themeKeys) {
    const theme = themes[key];
    if (!theme || !theme.values) throw new Error(`主题 ${key} 缺少 values`);
    pushBlock(lines, themeSelector(key), theme.values);
  }

  const extend = {};
  for (const [group, entries] of Object.entries(tokens.theme || {})) {
    extend[group] = {};
    for (const [key, name] of Object.entries(entries)) {
      if (!(name in values) && !themeKeys.some((t) => name in (themes[t].values || {}))) {
        throw new Error(`theme.${group}.${key} 指向了不存在的令牌: ${name}`);
      }
      extend[group][key] = `var(${cssVar(name)})`;
    }
  }

  return {
    css: `${lines.join('\n').trimEnd()}\n`,
    extend,
    themes: themeKeys,
    tokenCount: Object.keys(values).length,
  };
}

export async function buildTokens(genDir = at('generated')) {
  const tokens = JSON.parse(await fs.readFile(at('tokens.json'), 'utf8'));
  const { css, extend, tokenCount, themes } = compileTokens(tokens);

  // 只在内容真的变化时写入，使只读挂载的技能包不会被无谓地要求可写。
  const writeIfChanged = async (dest, content) => {
    const current = await fs.readFile(dest).catch(() => null);
    if (current && current.equals(Buffer.from(content))) return false;
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, content, 'utf8');
    return true;
  };

  await fs.mkdir(genDir, { recursive: true });
  await writeIfChanged(at('assets/css/tokens.css'), css);
  await writeIfChanged(
    path.join(genDir, 'tailwind.theme.js'),
    `/* 自动生成，请勿手改 —— 源: tokens.json */\nmodule.exports = ${JSON.stringify(extend, null, 2)};\n`,
  );

  return { tokenCount, themes, css, extend };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { tokenCount, themes } = await buildTokens();
  console.log(`[tokens] 已生成 assets/css/tokens.css（亮色 ${tokenCount} 个令牌，主题: ${['light', ...themes].join(' / ')}）`);
}
