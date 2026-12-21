#!/usr/bin/env node
// Third-party inventory: renders THIRD_PARTY.md / NOTICE.md / sbom.json from
// references/third-party.json and fails closed when a distributed binary has no entry.
// Licence values are only ever copied from what the package itself states; anything the
// package does not state is marked review=required rather than guessed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { FAMILY_ROOT, INSTALL_BOUNDARY, runtimeHome } from '../lib/runtime-home.mjs';

// The scanned mount is the installed runtime (it holds the product trees the inventory declares); the
// inventory itself is family-support data and travels with this package until each Pack carries its own.
// Resolved lazily: a Pack that ships its own closure and inventory must be able to import this scanner
// in an install that has no runtime mount at all, and only the aggregate development check needs it.
const defaultRuntime = () => runtimeHome();
// 许可证扫描的跳过目录必须与发行策略同一份名单。以前这里手抄了四个名字，比 distribution-policy 少
// .yondesign／.smartbuilder／output／generated／.DS_Store／.pytest_cache：留档根里的机器现场会被当成
// "随包的第三方内容"进 SBOM。名单本身在仓内不能反向 import scripts/（家族边界），所以由
// tests/content-boundary.test.mjs 逐段比对两份名单，漂了就红。
const SKIP_DIRECTORY_NAMES = new Set(['node_modules', '.git', 'out', 'output', 'generated', '__pycache__', '.pytest_cache', '.DS_Store', '.yondesign', '.smartbuilder']);
export const licenceScanSkipDirectories = [...SKIP_DIRECTORY_NAMES].sort();
const INVENTORY = path.join(FAMILY_ROOT, 'references/third-party.json');
// Each artefact that owns third-party bytes now carries its own inventory and its own declared scan
// prefixes (`bip-tailwind/**` moved into packs/bip-web with the Web closure). A product build still
// passes its own scope, so an isolated install never scans a product it does not contain; the aggregate
// development gate below reads **every** inventory the install exposes, so splitting the list cannot
// quietly narrow what gets checked - a declared prefix that is missing is an error, not an empty pass.
// The mount now owns only the development assets: the PC and Mobile发布路径各随所属 Pack 声明自己的
// distribution（packs/*/references/third-party.json），聚合校验按安装内发现的清单逐份担保。
export const DEFAULT_DISTRIBUTION = ['creative-studio', 'subskills', 'design-intelligence', 'diagram'];
const BINARY = /\.(woff2?|ttf|otf|eot|png|jpe?g|gif|webp|ico|pdf|zip|node|wasm)$/i;

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const globToRegExp = pattern => new RegExp('^' + pattern.split('**').map(part => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('.*') + '$');

const walk = dir => {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    // `__pycache__` is a local byproduct of running the python checkers, never upstream material: leaving
    // it in made an analyze.cpython-314.pyc render into THIRD_PARTY.md and the SBOM as if it were shipped
    // third-party content. The release distribution policy already skips it, so the licence walk must agree.
    if (entry.isDirectory()) { if (!SKIP_DIRECTORY_NAMES.has(entry.name)) out.push(...walk(full)); }
    else out.push(full);
  }
  return out;
};

const SKILL_ROOT_FROM_PACKAGE = path.resolve(FAMILY_ROOT, '..', '..');

export function loadInventory(file = INVENTORY) {
  const raw = fs.readFileSync(file);
  const doc = JSON.parse(raw.toString());
  // Displayed from the skill root, so the generated notice names the file a reader can actually open
  // (`packages/bip-support/references/…`) instead of a path relative to wherever the scanner lives.
  return { ...doc, sha256: crypto.createHash('sha256').update(raw).digest('hex'), file: path.relative(SKILL_ROOT_FROM_PACKAGE, file) };
}

// Roots and the distribution prefixes that are scanned are passed in, never assumed: after physical
// packaging a Web build sees only Web binaries, and a scan whose prefixes all point at an uninstalled
// product would otherwise report "nothing unregistered" because it looked at nothing.
function scannedFiles(root, distribution) {
  const missing = distribution.filter(dir => !fs.existsSync(path.join(root, dir)));
  if (missing.length) throw new Error(`许可扫描范围不存在：${missing.join('，')}（选中制品必须带上被声明的发布路径）`);
  const found = [];
  for (const dir of distribution) for (const file of walk(path.join(root, dir))) found.push(path.relative(root, file).split(path.sep).join('/'));
  return found;
}

export function expand(inventory, root = defaultRuntime()) {
  const entries = [];
  for (const group of inventory.groups) {
    const matchers = group.paths.map(globToRegExp);
    for (const pattern of group.paths) {
      const wildcard = pattern.indexOf('*');
      const prefix = wildcard < 0 ? pattern : pattern.slice(0, wildcard);
      const basePath = wildcard < 0 ? prefix : prefix.endsWith('/') ? prefix.slice(0, -1) : path.posix.dirname(prefix);
      const base = path.join(root, basePath);
      if (!fs.existsSync(base)) continue;
      const files = fs.statSync(base).isFile() ? [base] : walk(base);
      for (const file of files) {
        const relative = path.relative(root, file).split(path.sep).join('/');
        if (!matchers.some(match => match.test(relative))) continue;
        if (/-OFL\.txt$|\.md$/.test(relative)) continue;
        entries.push({ ...group, artifact: relative, bytes: fs.statSync(file).size, digest: sha256(file) });
      }
    }
  }
  return entries;
}

// Match a path against the inventory's own globs, without touching the filesystem: the claim a group
// makes over a path is a property of the pattern, so deciding "is this registered?" cannot require
// walking or hashing anything outside the scope that was asked about. Used by both the scoped refusal
// check below and the full expansion, so the two can never disagree about what a group covers.
const claimsPath = (group, relative) => group.paths.some(pattern => {
  if (pattern.endsWith('/**')) {
    // `assets/**` claims files under assets/, not a sibling directory whose name merely starts with
    // `assets`. Without the separator, bip-tailwind/src/approval/assets-extra/new.png was treated as
    // covered by the .../approval/assets/** group and an unlicensed binary passed silently.
    const base = pattern.slice(0, -'/**'.length);
    return relative.startsWith(base + '/');
  }
  if (pattern.includes('*')) return globToRegExp(pattern).test(relative);
  return pattern === relative;
});

// Anything binary on a distribution path that no group claims is an unlicensed artefact. Only the
// declared distribution prefixes are enumerated, so a Web build never reads or hashes mobile,
// creative-studio or design-intelligence files - and an unregistered binary in the selected scope is
// still refused.
export function unclaimed(inventory, root = defaultRuntime(), distribution = DEFAULT_DISTRIBUTION) {
  const found = [];
  for (const relative of scannedFiles(root, distribution)) {
    if (!BINARY.test(relative) || /portable-assets\/assets\/workbench\/icons\.svg$/.test(relative)) continue;
    if (!inventory.groups.some(group => claimsPath(group, relative))) found.push(relative);
  }
  return found.sort();
}


/**
 * The licence coverage of one artefact's *own shipped files*.
 *
 * `unclaimed` above answers "is there an unregistered binary in the scanned scope", which is a statement about
 * a mount. This answers the question a release actually has to answer: every file the artefact ships is either
 * claimed by a licence group or declared first-party under `coverage.ownedPrefixes`. Anything else - a copied
 * upstream table, a font manifest, a snippet of third-party code - would otherwise ride along unclaimed simply
 * because it is text rather than a binary.
 */
export function unlistedShippedFiles(inventoryFile) {
  const directory = path.dirname(path.dirname(path.resolve(inventoryFile)));
  const manifestFile = path.join(directory, 'yondesign-artefact.json');
  if (!fs.existsSync(manifestFile)) return { manifest: null, unlisted: [], owned: 0, licensed: 0 };
  const inventory = loadInventory(inventoryFile);
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const owned = (inventory.coverage?.ownedPrefixes ?? []).map(prefix => (prefix.endsWith('/**') ? prefix.slice(0, -3) : prefix));
  const licensed = []; const unlisted = [];
  for (const entry of manifest.files) {
    const relative = entry.path;
    if (inventory.groups.some(group => claimsPath(group, relative))) { licensed.push(relative); continue; }
    if (owned.some(prefix => relative === prefix || relative.startsWith(prefix.endsWith('/') ? prefix : prefix + '/'))) continue;
    unlisted.push(relative);
  }
  return { manifest: path.relative(SKILL_ROOT_FROM_PACKAGE, manifestFile), unlisted, licensed: licensed.length, owned: owned.length };
}

const renderThirdParty = (inventory, entries) => {
  const lines = ['# 第三方与上游素材清单', '',
    `清单来源：\`${inventory.file}\`（版本 ${inventory.version}，sha256 ${inventory.sha256.slice(0, 16)}…）。`,
    '许可值只取自文件或包内已声明的内容；`待评审` 表示包内没有声明，需要许可评审后回填，不代表已确认可用。', '',
    '| 产物 | 来源 | 许可 | 用途 | 是否进入交付 |', '| --- | --- | --- | --- | --- |'];
  for (const group of inventory.groups) {
    const owned = entries.filter(entry => entry.id === group.id);
    const shape = owned.length === 1 ? owned[0].artifact : `${group.paths[0]}（${owned.length} 个文件）`;
    lines.push(`| ${shape} | ${group.origin} | ${group.licence}${group.review === 'required' ? '（待评审）' : ''} | ${group.usedFor} | ${group.inlinedInto.join('；')} |`);
  }
  lines.push('', '## 逐条产物', '', '| 路径 | 组 | 字节 | sha256 |', '| --- | --- | --- | --- |');
  for (const entry of entries) lines.push(`| \`${entry.artifact}\` | ${entry.id} | ${entry.bytes} | ${entry.digest.slice(0, 16)}… |`);
  return lines.join('\n') + '\n';
};

const renderNotice = (inventory, entries) => `# NOTICE

本技能包包含来自上游与第三方的素材与数据。逐条来源、许可与是否进入交付见
\`THIRD_PARTY.md\`（由 \`${inventory.file}\` 生成，请勿手改该文件）。

- 待评审条目：${inventory.groups.filter(g => g.review === 'required').map(g => `${g.id}（${entries.filter(e => e.id === g.id).length} 个文件）`).join('；')}
- 已确认开源：${inventory.groups.filter(g => g.review === 'not-required').map(g => g.id).join('；')}

在许可评审完成前，构建期对未登记的第三方二进制一律失败退出；确需放行时使用
\`--allow-unlicensed\`，放行会写进回执告警与发行清单，不会静默。
`;

// The package's own version is read, never repeated here: a hardcoded copy kept saying "1.0.1"
// after the manifest and package.json had moved on, which is exactly the drift an SBOM exists to
// prevent.
const SKILL_VERSION = (() => {
  // A development package describes the current source; RELEASE_MANIFEST is a prior published
  // snapshot there. Installed bundles without package.json fall back to their release manifest.
  // Read lazily so an install without a runtime mount can still import the scanner.
  try {
    const boundary = path.resolve(defaultRuntime(), '..', '..');
    for (const name of ['package.json', 'RELEASE_MANIFEST.json']) {
      try {
        const version = JSON.parse(fs.readFileSync(path.join(boundary, name), 'utf8')).version;
        if (typeof version === 'string' && version.trim()) return version;
      } catch { /* A missing or invalid candidate does not suppress the next source. */ }
    }
  } catch { /* A package without a runtime mount cannot author an aggregate SBOM. */ }
  return 'unknown';
})();

// 真实调用时刻每次运行都不同；可复现基准必须由调用方显式声明并带来源，否则等于凭空造一个"可重复构建"。
const buildInvocationAt = new Date().toISOString();
const epochArg = (process.argv.find(token => token.startsWith('--epoch=')) ?? '').slice('--epoch='.length).trim();
const reproducibleEpoch = epochArg || null;
const reproducibleEpochSource = epochArg ? '--epoch 显式声明（调用方给出的可复现构建基准）' : null;

const renderSbom = (inventory, entries) => ({
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: 'urn:uuid:' + crypto.createHash('sha1').update(inventory.sha256 + entries.length).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*/, '$1-$2-$3-$4-$5'),
  version: 1,
  metadata: {
    // 2.6：这一格以前固定写 2026-09-20，读起来像"本轮生成时刻"，实际是个装饰性常量。
    // 现在记真实调用时刻；需要可复现基准时由 --epoch 显式声明并另列来源，两个字段不许混写。
    timestamp: buildInvocationAt,
    ...(reproducibleEpoch ? { reproducibleEpoch, reproducibleEpochSource } : {}),
    tools: [{ vendor: 'yondesign', name: 'third-party.mjs', version: inventory.version }],
    component: { 'bom-ref': 'yondesign', type: 'application', name: 'yondesign', version: SKILL_VERSION },
  },
  components: entries.map(entry => ({
    'bom-ref': `${entry.id}:${entry.artifact}`,
    type: entry.artifact.endsWith('.ttf') ? 'font' : 'file',
    name: path.basename(entry.artifact),
    version: inventory.version,
    description: entry.usedFor,
    licenses: entry.review === 'not-required' && /OFL/.test(entry.licence) ? [{ license: { id: 'OFL-1.1' } }] : [{ license: { name: entry.licence } }],
    supplier: { name: entry.origin },
    hashes: [{ alg: 'SHA-256', content: entry.digest }],
    properties: [{ name: 'yondesign:group', value: entry.id }, { name: 'yondesign:inlinedInto', value: entry.inlinedInto.join(';') }, { name: 'yondesign:review', value: entry.review }],
  })),
});

// Every installed artefact that ships third-party bytes declares them in its own
// `references/third-party.json` next to the bytes it covers; the aggregate gate walks the install's packs
// plus this package's inventory so no owned binary falls between two lists.
export function scanScopes(boundary = INSTALL_BOUNDARY) {
  const scopes = [];
  const packs = path.join(boundary, 'packs');
  if (fs.existsSync(packs)) for (const entry of fs.readdirSync(packs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const inventory = path.join(packs, entry.name, 'references/third-party.json');
    if (!entry.isDirectory() || !fs.existsSync(inventory)) continue;
    scopes.push({ label: `packs/${entry.name}`, inventory, root: path.join(packs, entry.name, 'runtime') });
  }
  // An optional capability ships knowledge of its own, so it vouches for those bytes from inside its own
  // directory: the installed unit is then checked against the list that travelled with it, while what the
  // capability deliberately does not carry stays under the mount's inventory. Discovery is keyed on the
  // artefact's `kind`, so a package cannot widen or narrow the licence surface by adding a file.
  const units = path.join(boundary, 'packages');
  if (fs.existsSync(units)) for (const entry of fs.readdirSync(units, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const directory = path.join(units, entry.name);
    const inventory = path.join(directory, 'references/third-party.json');
    const artefact = path.join(directory, 'yondesign-artefact.json');
    if (!fs.existsSync(inventory) || !fs.existsSync(artefact)) continue;
    let kind = null;
    try { kind = JSON.parse(fs.readFileSync(artefact, 'utf8')).kind; } catch { continue; }
    if (kind !== 'capability') continue;
    scopes.push({ label: `packages/${entry.name}`, inventory, root: directory });
  }
  if (fs.existsSync(INVENTORY)) scopes.push({ label: 'packages/bip-support', inventory: INVENTORY, root: defaultRuntime() });
  if (!scopes.length) throw new Error(`找不到任何许可清单：安装边界 ${boundary} 内没有 packs/*/references/third-party.json 或 packages/bip-support/references/third-party.json`);
  return scopes;
}

// Entries and refusals per scope, with paths stated from the install root so a reader can open them and a
// binary in one artefact can never be vouched for by another artefact's list.
export function aggregate(boundary = INSTALL_BOUNDARY) {
  const entries = [], missing = [], checked = [];
  for (const scope of scanScopes(boundary)) {
    const inventory = loadInventory(scope.inventory);
    const distribution = Array.isArray(inventory.distribution) && inventory.distribution.length ? inventory.distribution : DEFAULT_DISTRIBUTION;
    const prefix = path.relative(boundary, scope.root).split(path.sep).join('/');
    for (const entry of expand(inventory, scope.root)) entries.push({ ...entry, artifact: `${prefix}/${entry.artifact}` });
    for (const stray of unclaimed(inventory, scope.root, distribution)) missing.push(`${prefix}/${stray}`);
    checked.push({ label: scope.label, prefix, inventory: inventory.file, inventoryFile: path.resolve(INSTALL_BOUNDARY, inventory.file), inventorySha256: inventory.sha256, groups: inventory.groups.length, distribution, entries: expand(inventory, scope.root).length });
  }
  return { entries: entries.sort((a, b) => a.artifact.localeCompare(b.artifact)), missing: missing.sort(), checked };
}

// The generated notice documents the whole installed skill, so it is rendered from every owned inventory
// at once: one header line per inventory (path and digest) and one combined group table. Dropping the
// other lists when a Pack carries its own would make the shipped notice look complete while it is not.
function mergeInventories(checked) {
  const inventories = checked.map(item => {
    const loaded = loadInventory(path.resolve(INSTALL_BOUNDARY, item.inventory));
    // The overview table quotes the declared patterns; stating them from the install root (which is what
    // a reader or a reviewer can actually open) keeps the two lists distinguishable now that each owning
    // artefact declares its own bytes.
    return { ...loaded, groups: loaded.groups.map(group => ({ ...group, paths: group.paths.map(pattern => `${item.prefix}/${pattern}`) })) };
  });
  const groups = inventories.flatMap(inventory => inventory.groups);
  const files = inventories.map(inventory => inventory.file);
  const digest = crypto.createHash('sha256').update(inventories.map(inventory => `${inventory.file}:${inventory.sha256}`).join('\n')).digest('hex');
  return {
    version: inventories[0]?.version ?? 'unknown',
    groups,
    file: files.length > 1 ? files.join(' ＋ ') : files[0] ?? 'unknown',
    sha256: digest,
    sources: inventories.map(inventory => ({ file: inventory.file, sha256: inventory.sha256, version: inventory.version })),
    note: inventories.map(inventory => inventory.note).filter(Boolean)[0] ?? '',
  };
}

// Both sides are canonicalised: macOS keeps /tmp and /var/folders behind a symlink and Node gives the entry
// module the real path while argv[1] stays as typed, so the literal comparison answered "not run directly" from a
// temp install - the licence gate then printed nothing and exited 0, which reads as "checked, nothing unregistered".
const realPath = value => { try { return fs.realpathSync(value); } catch { return path.resolve(value); } };
const invokedDirectly = process.argv[1] && realPath(process.argv[1]) === realPath(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
// Only this file's own command line: the licence scanner is imported by the recording harnesses, and a guard that
// answers to the importer's flags would refuse every caller that passes one of its own.
// Written out rather than imported: this file ships inside a family artefact and must not reach outside its own
// directory for a helper the installation does not carry.
if (invokedDirectly) {
  const known = new Set(['check', 'write', 'allow-unlicensed', 'json', 'epoch']);
  for (const token of args.filter(item => item.startsWith('--'))) {
    if (!known.has(token.slice(2).split('=')[0])) {
      console.error(`未知选项 ${token}；用法：node third-party.mjs --check | --write | --allow-unlicensed`);
      process.exit(2);
    }
  }
}
const write = args.includes('--write');
const allowUnlicensed = args.includes('--allow-unlicensed');

if (invokedDirectly && (args.includes('--check') || write)) {
  const { entries, missing, checked } = aggregate();
  // Every shipped file of every inventory-owning artefact must be claimed by a licence group or declared
  // first-party. This is the half the binary-only rule could not see: a copied upstream table or a vendored
  // snippet is text, so it passed while nothing read it.
  const inventories = checked.map(item => item.inventoryFile).filter(Boolean);
  const coverage = inventories.map(file => ({ file, ...unlistedShippedFiles(file) }));
  const unlisted = coverage.filter(row => row.unlisted.length);
  if (unlisted.length && !allowUnlicensed) {
    for (const row of unlisted) console.error(`${row.file} 的随包文件既没有许可组覆盖也没声明为自有：${row.unlisted.slice(0, 8).join('、')}${row.unlisted.length > 8 ? ' 等' : ''}`);
    process.exitCode = 1;
  }
  const covered = coverage.reduce((sum, row) => sum + row.licensed, 0);
  console.log(`许可覆盖：${coverage.length} 份制品清单，逐文件核对随包内容（许可组覆盖 ${covered} 个，未覆盖 ${unlisted.reduce((sum, row) => sum + row.unlisted.length, 0)} 个）`);
  if (missing.length && !allowUnlicensed) {
    console.error(`第三方清单缺少条目（${missing.length}）：\n  ${missing.slice(0, 12).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    // One line per owned inventory, so a reader can see which artefact vouches for which bytes and the
    // aggregate gate cannot be narrowed by a split.
    console.log(`第三方清单：${checked.length} 份（${checked.map(item => `${item.inventory} ${item.groups} 组／扫描 ${item.distribution.join('，')}`).join('；')}）/ ${entries.length} 个产物；未登记二进制 ${missing.length}${allowUnlicensed ? '（--allow-unlicensed 放行，需写入回执告警）' : ''}`);
    if (write) {
      // An SBOM whose subject version is "unknown" would describe an unknown release, so say so
      // instead of writing it.
      if (SKILL_VERSION === 'unknown') {
        console.error('读不到包版本（安装根 RELEASE_MANIFEST.json/package.json），SBOM 不能写 unknown');
        process.exitCode = 1;
      } else {
        const merged = mergeInventories(checked);
        const home = defaultRuntime();
        fs.writeFileSync(path.join(home, 'THIRD_PARTY.md'), renderThirdParty(merged, entries));
        fs.writeFileSync(path.join(home, 'NOTICE.md'), renderNotice(merged, entries));
        fs.writeFileSync(path.join(home, 'sbom.json'), JSON.stringify(renderSbom(merged, entries), null, 2) + '\n');
        console.log('已生成 THIRD_PARTY.md / NOTICE.md / sbom.json');
      }
    }
  }
} else if (invokedDirectly) {
  console.log('用法: node third-party.mjs --check | --write | --allow-unlicensed');
}
