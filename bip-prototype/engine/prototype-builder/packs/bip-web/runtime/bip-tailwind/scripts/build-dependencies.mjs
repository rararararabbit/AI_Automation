import fs from 'node:fs';
import path from 'node:path';
import { at } from './paths.mjs';
import { approvalFixedFiles } from './build-approval.mjs';

export function checkBuildDependencies(keys, options = {}) {
  const resolve = (...parts) => options.root ? path.join(options.root,...parts) : at(...parts);
  const required = new Set(['tokens.json', 'templates/manifest.json', 'templates/source-metadata.json',
    'data/mock.json', 'src/return-arrow.png', 'src/card-empty.png', 'src/ai-mark.svg', 'vendor/tinper-query/69736aa55fcd5b800bfd4e8f8d7911a2.woff2', 'src/icons.svg',
    'src/icon-glyphs.json', 'src/js/core/template-actions.js', 'src/js/core/column-filter.js', 'src/js/core/column-settings.js', 'src/js/core/list-state.js', 'src/js/core/find-state.js', 'src/js/components/row-actions.js','src/js/components/column-resize.js', 'src/js/components/native-cards.js', 'src/js/components/standard-edit.js','src/js/components/document-support.js', 'assets/css/tailwind.css', 'assets/css/compiled-source.json', 'SPEC.md', 'EXCEPTIONS.md']);
  for (const folder of ['src', 'src/js', 'src/js/core', 'src/js/components', 'src/css']) {
    for (const name of fs.readdirSync(resolve(folder))) {
      if (/\.(mjs|js|css)$/.test(name)) required.add(`${folder}/${name}`);
    }
  }
  if (options.fixture) {
    if(keys.includes('DetailPageTinperTemplateEdit')) { required.add('references/adapters/detail-edit.mjs'); required.add('scripts/edit-fixture-input.mjs'); }
    else { required.add('references/adapters/standard-list.mjs'); required.add('scripts/fixture-input.mjs'); required.add('src/scheme-editor.json'); }
  }
  if (keys.includes('StandardDashboardTinperTemplate')) {
    for (const file of ['scripts/dashboard-instance.mjs','vendor/echarts/echarts.min.js','vendor/echarts/LICENSE','vendor/echarts/NOTICE','vendor/tinper-query/tinper-next.css','vendor/tinper-query/787.min.js','vendor/tinper-query/tinper-next.min.js','vendor/tinper-query/tinper-search-form.min.js']) required.add(file);
  }
  const models = [];
  for (const key of keys) {
    required.add(`templates/${key}/model.json`);
    required.add(`templates/${key}/index.html`);
    if (fs.existsSync(resolve(`templates/${key}/model.json`))) {
      const model = JSON.parse(fs.readFileSync(resolve(`templates/${key}/model.json`), 'utf8'));
      models.push(model);
      required.add(`layouts/${model.layout}.html`);
    }
  }
  // The shared precompiled CSS refers to workbench imagery even for content-only packages.
  const workbench = JSON.parse(fs.readFileSync(resolve('src/workbench/assets.json'), 'utf8'));
  for (const asset of workbench) required.add(asset.source);
  if (models.some(model => model.sourceDetail && model.kind !== 'edit')) {
    for (const file of [...approvalFixedFiles, 'assets.json']) required.add(`src/approval/${file}`);
    for (const file of JSON.parse(fs.readFileSync(resolve('src/approval/assets.json'), 'utf8'))) {
      required.add(`src/approval/assets/${file}`);
    }
  }
  const files = [...required].sort();
  const missing = files.filter(file => path.isAbsolute(file) || file.split('/').includes('..') ||
    !fs.existsSync(resolve(file)) || !fs.statSync(resolve(file)).isFile() || fs.statSync(resolve(file)).size === 0);
  return { files, missing };
}
