// Workbench collections use the common menu's service membership, labels and order.
// Gallery settings supply appearance only, through the Pack's own `workbenchQuickApp` renderer.
//
// A directory that is not a published workbench collection is a NOOP with a stated reason, and only files
// that already carry the grid are rewritten, so an unrelated output path is never touched.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RUNTIME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK = path.join(RUNTIME, 'bip-tailwind');
const GRID_OPEN = '<div class="wb-quickGrid" data-wb-quick-grid>';
const GRID_CLOSE = '</div></section>';
const DATA_BLOCK = /(<script type="application\/json" id="delivery-data">)([\s\S]*?)(<\/script>)/;
const readBoot = html => {
  const match = html.match(DATA_BLOCK);
  if (!match) return null;
  return JSON.parse(match[2].replaceAll('\\u003c', '<').replaceAll('\\u003e', '>').replaceAll('\\u0026', '&'));
};
const writeBoot = (html, boot) => html.replace(DATA_BLOCK, (_, open, __, close) =>
  open + JSON.stringify(boot).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026') + close);

function pagesIn(destination) {
  const pages = new Map();
  for (const name of fs.readdirSync(destination)) {
    if (!name.endsWith('.html') || name === 'catalog.html') continue;
    const file = path.join(destination, name);
    if (!fs.lstatSync(file).isFile()) continue;
    const html = fs.readFileSync(file, 'utf8');
    const key = (html.match(/data-page-key="([^"]+)"/) || [])[1] || name.slice(0, -'.html'.length);
    const boot = readBoot(html);
    pages.set(key, { key, file, name, title: boot?.model?.title ?? key, mtimeMs: fs.statSync(file).mtimeMs });
  }
  return pages;
}

// The grid's own closing tag: the quick card ends `</div></section>`, and the renderer emits the grid as
// the last child of that section, so the first closing pair after the opening tag is the boundary.
function gridRange(html) {
  const start = html.indexOf(GRID_OPEN);
  if (start < 0) return null;
  const body = start + GRID_OPEN.length;
  const end = html.indexOf(GRID_CLOSE, body);
  return end < 0 ? null : { body, end };
}

function writeInside(destination, file, html) {
  // Both sides are canonicalised: macOS hides /tmp and /var/folders behind a symlink, so comparing the
  // literal path would refuse a legitimate output directory. Realpathing the existing file is also what
  // exposes a symlink that points out of the package.
  const root = fs.realpathSync(destination);
  if (!fs.lstatSync(file).isFile()) throw new Error(`收录刷新拒绝写非普通文件：${file}`);
  const target = fs.realpathSync(file);
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error(`收录刷新拒绝写包外路径：${target}`);
  const tmp = `${file}.gallery.tmp`;
  fs.writeFileSync(tmp, html);
  fs.renameSync(tmp, file);
}

export async function refreshWorkbenchGallery(destination) {
  if (!destination || !fs.existsSync(destination) || !fs.statSync(destination).isDirectory()) {
    return { status: 'NOOP', reason: 'destination-missing', destination: destination ?? null, hosts: [], entries: 0 };
  }
  const data = JSON.parse(fs.readFileSync(path.join(PACK, 'src/workbench/data.json'), 'utf8'));
  const { workbenchQuickApp } = await import(pathToFileURL(path.join(PACK, 'src/workbench-components.mjs')).href);
  const pages = pagesIn(destination);
  const hosts = [...pages.values()].filter(page => gridRange(fs.readFileSync(page.file, 'utf8')));
  if (!hosts.length) {
    return { status: 'NOOP', reason: 'no-workbench-host', destination, hosts: [], entries: 0, pages: pages.size };
  }

  const labelled = new Map((data.railCommonApps || []).map(app => [app.target || app.pageKey, app]));
  const changed = [];
  const skipped = [];
  let entries = 0;
  for (const host of hosts) {
    const boot = readBoot(fs.readFileSync(host.file, 'utf8'));
    // A business workbench owns its routes: its quick apps come from the instance's workbenchHome, so the
    // template label table must never overwrite them.
    const custom = boot?.model?.workbenchHome?.quickApps;
    if (boot?.model?.businessProduction || (Array.isArray(custom) && custom.length)) {
      skipped.push({ host: path.basename(host.file), reason: 'business-owned' });
      continue;
    }
    const appearance = new Map((data.galleryQuickApps || []).map(app => [app.target || app.pageKey, app]));
    const apps = [...labelled].filter(([key]) => pages.has(key)).map(([key, app]) => {
      const visual = appearance.get(key);
      return { ...app, pageKey: key, ...(visual?.iconAsset ? { iconAsset: visual.iconAsset } : {}),
        ...(visual?.iconColor ? { iconColor: visual.iconColor } : {}) };
    });
    const markup = apps.length ? apps.map(workbenchQuickApp).join('') : null;
    if (!markup) { skipped.push({ host: path.basename(host.file), reason: 'no-labelled-pages' }); continue; }
    const html = fs.readFileSync(host.file, 'utf8');
    const range = gridRange(html);
    let next = html.slice(0, range.body) + markup + html.slice(range.end);
    if (boot?.model?.workbench) {
      boot.model.workbench.quickApps = apps;
      // Tab targets and 左侧最近使用 are both filtered against this list by the runtime, so it has to name
      // only files that really sit in this directory.
      boot.model.workbench.pages = [...pages.values()].map(page => ({ key: page.key, title: page.title, file: page.name }));
      next = writeBoot(next, boot);
    }
    if (next !== html) { writeInside(destination, host.file, next); changed.push(path.basename(host.file)); entries = apps.length; }
  }
  const unlabeled = [...pages.keys()].filter(key => !labelled.has(key) && key !== 'index');
  // Both lists are stated instead of silently dropped: a page with no declared label stays out of the
  // grid, and a host the instance owns is left alone.
  if (unlabeled.length) console.warn(`[yondesign] 收录清单跳过无 gallery 标签的页面：${unlabeled.join('，')}（data.json 的 railCommonApps 未登记）`);
  if (skipped.length) console.warn(`[yondesign] 收录清单保留业务自带工作台数据：${skipped.map(item => `${item.host}(${item.reason})`).join(' ')}`);
  return { status: changed.length ? 'REFRESHED' : 'NOOP', reason: changed.length ? 'collection-updated'
    : skipped.length ? 'business-owned' : 'no-labelled-pages', destination, hosts: changed, entries, skipped, unlabeled };
}
