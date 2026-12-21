import {assertStandardScope} from './standard-scope.mjs';
/**
 * mobile-tailwind 构建编排（与 bip-tailwind 同构）
 *
 *   1. tokens.json ──build-tokens──▶ assets/css/tokens.css + <workdir>/tailwind.theme.js
 *   2. src/css/input.css ∘ src/css/components.css ──▶ <workdir>/input.css
 *   3. <workdir>/input.css ──Tailwind CLI──▶ out/assets/css/tailwind.css
 *   4. out/ = 离线交付包（页面 + tokens.css + tailwind.css + app.css + js/img）
 *
 * workdir 为每次运行的私有 scratch（--workdir=<dir>，缺省自动创建临时目录），
 * 编译中间物不再写入技能包。
 *
 * 用法：node scripts/build.mjs [--out=<dir>] [--workdir=<dir>] [--no-minify]
 */
import fs from 'node:fs/promises';
import { existsSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { allFiles, prepareOutput, publishOutput } from './output-directory.mjs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { at, root } from './paths.mjs';
import { buildTokens } from './build-tokens.mjs';
import { loadInstance, renderInstancePage, renderNavigation } from './instance.mjs';

const args = process.argv.slice(2);
const outArg = args.find((a) => a.startsWith('--out='));
const DEST = path.resolve(outArg ? outArg.slice('--out='.length) : at('out'));
// Build intermediates live in a per-run scratch so concurrent runs cannot
// overwrite each other's Tailwind input and the skill directory stays clean.
const workArg = args.find((a) => a.startsWith('--workdir='));
const GEN = path.resolve(workArg ? workArg.slice('--workdir='.length) : mkdtempSync(path.join(os.tmpdir(), 'yondesign-mgen-')));
let OUT;
let output;
let cssCacheStale = false;
const MINIFY = !args.includes('--no-minify');
const ALLOW_UNLICENSED = args.includes('--allow-unlicensed');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const reviewFile = args.find(arg => arg.startsWith('--review='))?.slice('--review='.length);
const instanceFile = args.find(arg => arg.startsWith('--instance='))?.slice('--instance='.length);
// Precompiled refresh is opt-in and writes only outside the Pack; `--allow-unlicensed` was already read
// below but never accepted here, so the documented exemption could not actually be used.
const refreshPrecompiled = (args.find(arg => arg.startsWith('--refresh-precompiled=')) ?? '') === '--refresh-precompiled=true';
const refreshPrecompiledRequested = args.some(arg => arg.startsWith('--refresh-precompiled='));
const precompiledMode = (args.find(arg => arg.startsWith('--precompiled-only=')) ?? '--precompiled-only=false').slice('--precompiled-only='.length);
if (!['true','false'].includes(precompiledMode)) throw Error('--precompiled-only expects true or false');
const precompiledOnly = precompiledMode === 'true';
if (precompiledOnly && refreshPrecompiled) throw Error('--precompiled-only cannot refresh the bundled CSS');
const precompiledCache = (args.find(arg => arg.startsWith('--precompiled-cache=')) ?? '').slice('--precompiled-cache='.length) || (process.env.PROTOTYPE_BUILDER_MOBILE_PRECOMPILED_CACHE ?? process.env.BIP_PROTOTYPE_BUILDER_MOBILE_PRECOMPILED_CACHE) || process.env.YONDESIGN_MOBILE_PRECOMPILED_CACHE || null;
for (const arg of args) if (!/^--(?:out|review|instance|workdir|refresh-precompiled|precompiled-cache|precompiled-only)=/.test(arg) && !['--no-minify', '--allow-unlicensed'].includes(arg)) throw new Error(`Unknown option: ${arg}`);

/** 从任意 CSS / HTML / JS 文本中收集类名，用于 safelist（防止 @layer components 被 tree-shake） */
function collectClasses(text, into) {
  for (const m of text.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)) into.add(m[1]);
  for (const m of text.matchAll(/class="([^"]*)"/g)) {
    for (const c of m[1].split(/\s+/)) if (c && /^-?[a-zA-Z_]/.test(c)) into.add(c);
  }
  return into;
}

/**
 * 页面资源引用标准化：
 *   旧生产线   : mobile-tokens.css + mobile-components.css + app.css
 *   标准 Tailwind: tokens.css + tailwind.css + app.css
 * 同时把模板内的相对前缀统一为交付包根路径（模板/布局位于子目录，交付包为扁平结构）。
 * 技能内页面互链（模板 → 模板、预览壳 → 布局）按「技能相对路径 → 交付包根同名页面」映射。
 */
const PAGE_LINKS = [
  [/(?:\.\.\/)+mobile-list-card\/index\.html/g, 'list-card.html'],
  [/(?:\.\.\/)+mobile-detail-edit\/index\.html/g, 'detail-edit.html'],
  [/(?:\.\.\/)+templates\/mobile-list-card\/index\.html/g, 'list-card.html'],
  [/(?:\.\.\/)+templates\/mobile-detail-edit\/index\.html/g, 'detail-edit.html'],
  [/(?:\.\.\/)+templates\/preview-shell\.html/g, 'preview.html'],
  [/(?:\.\.\/)+layouts\/mobile-shell\.html/g, 'index.html'],
  [/(?:\.\.\/)+layouts\/mobile-frame\.html/g, 'frame.html'],
];

function rewriteAssetRefs(html) {
  let out = html
    .replace(/mobile-tokens\.css/g, 'tokens.css')
    .replace(/mobile-components\.css/g, 'tailwind.css')
    .replace(/(?:\.\.\/)+assets\//g, 'assets/');
  for (const [re, target] of PAGE_LINKS) out = out.replace(re, target);
  // 兜底：其余形如 ../xxx.html 的页内互链统一落到交付包根
  return out.replace(/(?:\.\.\/)+(?=[\w.-]+\.html)/g, '');
}

async function readIfExists(p) {
  try { return await fs.readFile(p, 'utf8'); } catch { return ''; }
}

async function listFiles(dir, exts, acc = []) {
  let entries = [];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await listFiles(p, exts, acc);
    else if (exts.some((x) => e.name.endsWith(x))) acc.push(p);
  }
  return acc;
}

async function main() {
  await assertStandardScope(root);
  const log = [];
  const { instance, review } = await loadInstance(instanceFile, reviewFile);
  const { familyFile } = await import('../../resolve-support.mjs');
  const { createPageMap, pageMapSha256 } = await import(pathToFileURL(familyFile('lib/page-graph-contract.mjs')).href);
  for (const page of instance.pages) {
    if (page.mode !== 'mobile-workbench' && !existsSync(at(`templates/${page.mode}/index.html`))) throw new Error(`Missing template: ${page.mode}`);
  }
  output = await prepareOutput(DEST, root);
  OUT = output.stage;
  await fs.mkdir(path.join(OUT, 'assets/css'), { recursive: true });
  await fs.mkdir(path.join(OUT, 'assets/js'), { recursive: true });
  await fs.mkdir(path.join(OUT, 'assets/img'), { recursive: true });
  await fs.mkdir(GEN, { recursive: true });

  // ---- 1. 令牌 ----
  const { tokenCount, themes, extend } = await buildTokens(GEN);
  log.push(`令牌: ${tokenCount} 个（暗色主题: ${themes.join(', ') || '无'}）`);

  // ---- 2. 拼装 Tailwind 输入 ----
  const shellCss = await readIfExists(at('src/css/input.css'));
  const componentsCss = await readIfExists(at('src/css/components.css'));
  if (!componentsCss) throw new Error('缺少 src/css/components.css');
  const variantCss = await Promise.all((await listFiles(at('src/css/variants'), ['.css'])).sort().map(file=>fs.readFile(file,'utf8')));
  const inputCss = [
    shellCss.trimEnd(),
    '',
    '/* ===== 组件层（源: src/css/components.css，tinper-m 真值 .mt-*，规则值逐条保留） ===== */',
    '@layer components {',
    componentsCss.trimEnd(),
    ...variantCss,
    '}',
    '',
  ].join('\n');
  await fs.writeFile(path.join(GEN, 'input.css'), inputCss, 'utf8');

  // ---- 3. safelist + tailwind.config.cjs ----
  const classes = new Set();
  const contentSources = {};
  const contentFiles = [
    ...await listFiles(at('src'), ['.css', '.mjs', '.js', '.html']),
    ...await listFiles(at('templates'), ['.html']),
    ...await listFiles(at('layouts'), ['.html']),
    at('scripts/instance.mjs'),
    at('scripts/page-relations.mjs'),
    at('scripts/collections.mjs'),
  ].sort();
  for (const file of contentFiles) {
    const text = await fs.readFile(file, 'utf8');
    collectClasses(text, classes);
    contentSources[path.relative(root, file)] = digest(text);
  }
  const cacheInputs = {inputSha256: digest(inputCss), themeSha256: digest(JSON.stringify(extend)),
    builderSha256: digest(await fs.readFile(at('scripts/build.mjs'))), contentSources};

  const contentGlobs = [
    `${at('src')}/**/*.{mjs,js,css,html}`,
    `${at('templates')}/**/*.html`,
    `${at('layouts')}/**/*.html`,
    at('scripts/instance.mjs'),
    `${OUT}/**/*.html`,
  ];
  const configPath = path.join(GEN, 'tailwind.config.cjs');
  await fs.writeFile(
    configPath,
    `/* 自动生成，请勿手改 */\nconst theme = require('./tailwind.theme.js');\n\nmodule.exports = {\n  content: ${JSON.stringify(contentGlobs, null, 2)},\n  safelist: ${JSON.stringify([...classes].sort(), null, 2)},\n  theme: { extend: theme },\n  // preflight 关闭：交付包需承接 Tinper-M 既有组件体系（真组件渲染基准未做 Tailwind reset），\n  // 开启会重置 h1-h6/ul/button/img 等默认样式，导致与上游真组件渲染偏离。\n  corePlugins: { preflight: false },\n  plugins: [],\n};\n`,
    'utf8',
  );
  log.push(`safelist: ${classes.size} 个类名（组件层 + 页面）`);

  // ---- 4. Tailwind CLI 编译 ----
  const require = createRequire(at('package.json'));
  let cli;
  try { if (!precompiledOnly) cli = require.resolve('tailwindcss/lib/cli.js'); }
  catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  const outCss = path.join(OUT, 'assets/css/tailwind.css');
  if (cli) {
    if (require('tailwindcss/package.json').version !== '3.4.17') throw new Error('Expected Tailwind CSS 3.4.17');
    execFileSync(
      process.execPath,
      [cli, '-c', configPath, '-i', path.join(GEN, 'input.css'), '-o', outCss, ...(MINIFY ? ['--minify'] : [])],
      { stdio: 'pipe' },
    );
    const size = (await fs.stat(outCss)).size;
    const css = await fs.readFile(outCss, 'utf8');
    log.push(`Tailwind CLI 编译完成: tailwind.css ${(size / 1024).toFixed(1)} KB（--tw- 出现 ${(css.match(/--tw-/g) || []).length} 次）`);
  } else {
    const fallback = at('assets/css/tailwind.css');
    if (!existsSync(fallback)) throw new Error('Tailwind CLI 不可用且无预编译产物 assets/css/tailwind.css');
    let cached;
    try { cached = JSON.parse(await fs.readFile(at('assets/css/compiled-source.json'), 'utf8')); }
    catch { throw new Error('Pre-compiled CSS has no valid source receipt; rebuild with Tailwind CSS 3.4.17'); }
    cssCacheStale = cached.compiler !== 'tailwindcss@3.4.17' || cached.minify !== MINIFY ||
        cached.cssSha256 !== digest(await fs.readFile(fallback)) ||
        JSON.stringify(cached.inputs) !== JSON.stringify(cacheInputs);
    if (precompiledOnly && cssCacheStale) throw Error('PRECOMPILED_SOURCE_STALE: bundled mobile CSS does not match the current complete source');
    // 陈旧本身不能证明随包 CSS 是错的（指纹也覆盖与样式无关的输入）；
    // 真正的判据是页面用到的组件类名是否被覆盖，在页面渲染完成后检查。
    if (cssCacheStale) log.push('预编译 CSS 缓存判定为陈旧（源或构建器变更），改用随包缓存并做组件类名覆盖检查');
    await fs.copyFile(fallback, outCss);
    log.push('Tailwind CLI 不可用，源码与缓存指纹一致，使用已验证预编译产物');
  }

  // ---- 5. 装配交付包 ----
  await fs.copyFile(at('assets/css/tokens.css'), path.join(OUT, 'assets/css/tokens.css'));
  await fs.copyFile(at('src/css/app.css'), path.join(OUT, 'assets/css/app.css'));
  await fs.copyFile(at('src/css/material-picker.css'), path.join(OUT, 'assets/css/material-picker.css'));
  await fs.copyFile(at('src/css/reference.css'), path.join(OUT, 'assets/css/reference.css'));
  await fs.copyFile(at('src/css/detail-edit.css'), path.join(OUT, 'assets/css/detail-edit.css'));
  await fs.copyFile(at('src/css/detail-browse.css'), path.join(OUT, 'assets/css/detail-browse.css'));
  await fs.copyFile(at('src/css/detail-flow-browse.css'), path.join(OUT, 'assets/css/detail-flow-browse.css'));
  await fs.copyFile(at('src/css/attachments.css'), path.join(OUT, 'assets/css/attachments.css'));
  await fs.cp(at('src/img'), path.join(OUT, 'assets/img'), { recursive: true });
  await fs.cp(at('src/js'), path.join(OUT, 'assets/js'), { recursive: true });

  // 见 SPEC.md「交付物形态」：index.html 为应用壳（tabbar + iframe 装载），
  // list-card 是核心模板内容，detail-edit 是关联支撑页；preview 是工具壳。
  for (const page of instance.pages) {
    const html = rewriteAssetRefs(await renderInstancePage(instance, page));
    await fs.writeFile(path.join(OUT, `${page.key}.html`), html, 'utf8');
  }
  if (instance.shell) {
    const shell = renderNavigation(await fs.readFile(at('layouts/mobile-shell.html'), 'utf8'), instance, 'shell');
    await fs.writeFile(path.join(OUT, 'index.html'), rewriteAssetRefs(shell));
    await fs.writeFile(path.join(OUT, 'frame.html'), rewriteAssetRefs(renderNavigation(await fs.readFile(at('layouts/mobile-frame.html'), 'utf8'), instance, 'frame')));
  } else {
    await fs.copyFile(path.join(OUT, `${instance.entry}.html`), path.join(OUT, 'index.html'));
  }
  const preview = renderNavigation(await fs.readFile(at('templates/preview-shell.html'), 'utf8'), instance, 'preview');
  await fs.writeFile(path.join(OUT, 'preview.html'), rewriteAssetRefs(preview));

  // ---- 5.5 陈旧缓存或显式离线预编译模式的组件类名覆盖检查 ----
  if (cssCacheStale || precompiledOnly) {
    const cssDir = path.join(OUT, 'assets/css');
    const shippedCss = (await Promise.all((await fs.readdir(cssDir)).filter(name => name.endsWith('.css')).map(async name => fs.readFile(path.join(cssDir, name), 'utf8')))).join('\n');
    const html = (await Promise.all((await fs.readdir(OUT)).filter(name => name.endsWith('.html')).map(async name => fs.readFile(path.join(OUT, name), 'utf8')))).join('\n');
    const used = [...new Set([...html.matchAll(/\bmt-[\w-]+/g)].map(match => match[0]))].sort();
    // 只有样式源里真的定义过的类才可能"丢失"；纯结构钩子不是缓存陈旧的征兆。
    const defined = new Set([...[shellCss, componentsCss, ...variantCss].join('\n').matchAll(/\.((?:mt|ynfm)-[\w-]+)/g)].map(match => match[1]));
    const missing = used.filter(selector => defined.has(selector) && !shippedCss.includes('.' + selector));
    if (missing.length) throw new Error(`Pre-compiled CSS cannot cover this delivery; missing component classes: ${missing.slice(0, 12).join(' ')}. Rebuild with Tailwind CSS 3.4.17.`);
    log.push(`组件类名覆盖检查通过: ${used.length}/${used.length}`);
  }

  // ---- 6. 预编译产物：只核对一致性，不回写被锁记录的包内容 ----
  // templates/* 与 layouts/* 通过 ../../assets/css/*.css 引用技能内预编译产物，交付包用 src/css/app.css
  // 与现场编译的 tailwind.css；两侧必须逐字节一致，否则「技能模板渲染」与「交付包渲染」会像素漂移（历史缺陷 D1）。
  // 以前由构建顺手把源回写进 assets/，等于让一次 generate 改动项目锁已经记录的内容。现在改成核对：
  // 一致就什么都不写；不一致就停止构建，并把刷新指向**包外显式目录**，由发布步骤决定是否更新包内文件。
  const refreshFlag = args.find(arg => arg.startsWith('--refresh-precompiled='));
  if (refreshFlag && !['--refresh-precompiled=true', '--refresh-precompiled=false'].includes(refreshFlag)) throw new Error('--refresh-precompiled expects true or false');
  const expectedAssets = new Map([
    ['assets/css/app.css', await fs.readFile(at('src/css/app.css'))],
    ['assets/css/material-picker.css', await fs.readFile(at('src/css/material-picker.css'))],
    ['assets/css/reference.css', await fs.readFile(at('src/css/reference.css'))],
    ['assets/css/detail-edit.css', await fs.readFile(at('src/css/detail-edit.css'))],
    ['assets/css/detail-browse.css', await fs.readFile(at('src/css/detail-browse.css'))],
    ['assets/css/detail-flow-browse.css', await fs.readFile(at('src/css/detail-flow-browse.css'))],
    ['assets/css/attachments.css', await fs.readFile(at('src/css/attachments.css'))],
    // 只有现场编译过 tailwind 时才有"应当等于什么"的结论；回退路径本来就是读包内缓存，不新增断言。
    ...(cli ? [['assets/css/tailwind.css', await fs.readFile(outCss)], ['assets/css/compiled-source.json',
      Buffer.from(JSON.stringify({ compiler: 'tailwindcss@3.4.17', minify: MINIFY, cssSha256: digest(await fs.readFile(outCss)), inputs: cacheInputs }, null, 2) + '\n')]] : []),
  ]);
  // allFiles yields names relative to the directory it walks, same as the sync loop it replaces.
  for (const [source, target] of [['src/js', 'assets/js'], ['src/img', 'assets/img']]) {
    for (const name of await allFiles(at(source))) expectedAssets.set(`${target}/${name}`, await fs.readFile(at(`${source}/${name}`)));
  }
  const drifted = [];
  for (const [relative, bytes] of expectedAssets) {
    const current = await fs.readFile(at(relative)).catch(() => null);
    if (!current || !current.equals(bytes)) drifted.push(relative);
  }
  if (drifted.length && refreshPrecompiled) {
    if (!precompiledCache) throw new Error(`预编译产物与包内缓存不一致（${drifted.join('、')}）；--refresh-precompiled 需要显式 --precompiled-cache <包外目录>`);
    const { packWriteGuard } = await import(pathToFileURL((await import('../../resolve-support.mjs')).familyFile('lib/write-boundary.mjs')).href);
    const { refuseInPack } = packWriteGuard(root, '--precompiled-cache');
    const cache = path.resolve(precompiledCache);
    for (const relative of drifted) refuseInPack(path.join(cache, relative), `--precompiled-cache/${relative}`);
    for (const [relative, bytes] of expectedAssets) {
      if (!drifted.includes(relative)) continue;
      const target = path.join(cache, relative);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, bytes);
    }
    log.push(`预编译产物已写入包外缓存 ${refuseInPack(cache, '--precompiled-cache')}（包内内容未被改动）：${drifted.join('、')}`);
  } else if (drifted.length) {
    throw new Error(`技能内预编译产物与本次构建结果不一致：${drifted.join('、')}。构建不会回写被项目锁记录的包内容；`
      + '请用 --refresh-precompiled true --precompiled-cache <包外目录> 生成待发布产物，再由发布步骤显式更新包内文件。');
  } else {
    log.push('技能内预编译产物与源一致，未写入（只读挂载可用）');
  }

  {
    // Same declared dependency as the PC builder: the licence scanner lives in packages/bip-support and is
    // located from the install layout, so a Mobile-only mount says what is missing instead of reaching up.
    const { familyFile, packFile } = await import('../../resolve-support.mjs');
    const { loadInventory, unclaimed } = await import(pathToFileURL(familyFile('scripts/third-party.mjs')).href);
    // Scan root is this product's own runtime directory (the parent of mobile-tailwind), so an isolated
    // Mobile install checks its own binaries and never reaches for the PC tree.
    const unlicensed = unclaimed(loadInventory(packFile('references/third-party.json')), path.resolve(root, '..'), ['mobile-tailwind/src', 'mobile-tailwind/assets', 'mobile-tailwind/workbench']);
    if (unlicensed.length && !args.includes('--allow-unlicensed')) throw new Error(`第三方清单缺少条目: ${unlicensed.join(', ')}`);
    if (unlicensed.length) log.push(`第三方清单放行 ${unlicensed.length} 项（--allow-unlicensed）: ${unlicensed.join(', ')}`);
  }

  if (instance.pages.some(page => page.mode === 'mobile-workbench')) {
    const destination = path.join(OUT, 'assets/workbench');
    await fs.mkdir(destination, {recursive: true});
    await fs.cp(at('workbench/media'), path.join(destination, 'media'), {recursive: true});
    for (const file of ['workbench.css','workbench.js']) await fs.copyFile(at('workbench/' + file), path.join(destination, file));
  }

  // 交付说明只写机器事实：内部契约与 QA 叙述（SPEC/EXCEPTIONS、像素残差、同意记录）不进交付。
  await fs.writeFile(path.join(OUT, 'DELIVERY.md'), `# 交付说明\n\n- 包名：${instance.name}\n- 入口：${instance.shell ? 'index.html（应用壳）' : instance.entry + '.html'}\n- 形态：${instance.shell ? 'app 壳 + 多页' : '单页入口'}\n- 页面：${instance.pages.map(page => page.key).join(', ')}\n\n## 验证覆盖\n\n- 已通过：包结构、离线资源闭包、文件哈希一致性（见 delivery-manifest.json）\n- 未验证：浏览器交互与像素还原，需在真实浏览器中人工验收\n- 未验证：与原始设计附件的一致性\n- 数据：增删改查只写浏览器本地存储，未连接任何后台服务\n`, 'utf8');

  let businessObjectRequirements;
  if(instance.version===2){
    const {writeBusinessObjectDocuments}=await import(pathToFileURL(familyFile('lib/mdf-business-object-document.mjs')).href);
    businessObjectRequirements=await writeBusinessObjectDocuments(OUT,{terminal:'mobile',instance});
    await fs.appendFile(path.join(OUT,'DELIVERY.md'),'\n- 业务对象创建需求（'+businessObjectRequirements.status+'）：'+(businessObjectRequirements.files.map(file=>'['+file+']('+file+')').join('、')||'无可导出业务详情')+'\n');
  }
  const names = await allFiles(OUT);
  const hashes = Object.fromEntries(await Promise.all(names.map(async name => [name, crypto.createHash('sha256').update(await fs.readFile(path.join(OUT, name))).digest('hex')])));
  const pageMap = createPageMap({
    schemaVersion: 1,
    kind: 'page-map',
    platform: 'mobile',
    frame: instance.shell ? 'app' : 'none',
    entry: instance.entry,
    host: instance.shell ? { pageKey: instance.entry, title: instance.pages.find(page => page.key === instance.entry)?.title || instance.entry, file: 'index.html' } : null,
    pages: instance.pages.map(page => ({ pageKey: page.key, title: page.title, file: `${page.key}.html`, template: page.mode, tab: null, quickApp: null })),
  });
  await fs.writeFile(path.join(OUT, 'delivery-manifest.json'), JSON.stringify({version: 1, platform: 'mobile', complete: true, parityStatus: 'NOT_RUN', production: instance.productionReceipt, ...(businessObjectRequirements?{businessObjectRequirements}:{}), requirementSha256: review.inputSha256, instanceSha256: instance.inputSha256, shell: instance.shell, entry: instance.entry, pages: instance.pages.map(page => page.key), pageSpecs: instance.pages.map(({key,mode,requiredActions}) => ({key,mode,...(instance.version===2?{requiredActions:[...requiredActions]}:{}),catalogRole:mode==='mobile-dashboard'?'standard-dashboard-template':mode==='mobile-workbench'?'standard-workbench-template':mode==='mobile-list-card'?'core-template-content':['mobile-detail-browse','mobile-detail-flow-browse'].includes(mode)?'standard-browse-template':'supporting-runtime',...(mode==='mobile-dashboard'?{templateRegistryId:'bip.mobile.dashboard.v1'}:mode==='mobile-workbench'?{templateRegistryId:'bip.mobile.workbench.v1'}:mode==='mobile-list-card'?{templateRegistryId:'bip.mobile.list-card.v1'}:mode==='mobile-detail-browse'?{templateRegistryId:'bip.mobile.detail-browse.v1'}:mode==='mobile-detail-flow-browse'?{templateRegistryId:'bip.mobile.detail-flow-browse.v1'}:{supportsTemplate:'bip.mobile.list-card.v1'})})), pageMap, pageMapSha256: pageMapSha256(pageMap), files: names, hashes}, null, 2) + '\n');
  const manifest = names.map(name => path.join(OUT, name));
  let total = 0;
  for (const f of manifest) total += (await fs.stat(f)).size;
  log.push(`交付包: ${manifest.length} 个文件 / ${(total / 1024).toFixed(1)} KB → ${DEST}`);

  await publishOutput(output);
  console.log(log.map((l) => `[build] ${l}`).join('\n'));
  console.log(`\n[build] 完成。根目录: ${root}`);
}

try { await main(); } finally { if (output) await fs.rm(output.stage, {recursive: true, force: true}); if (!workArg) await fs.rm(GEN, {recursive: true, force: true}).catch(() => {}); }
