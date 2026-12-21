#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// Verify the current React template catalog, not generated-page visual fidelity.
const root = fs.realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('src/ListTemplatePages.tsx');
const css = read('src/standard-runtime.css');
const index = read('index.html');
const main = read('src/main.tsx');
const errors = [], checks = [];
const expect = (name, condition) => (condition ? checks : errors).push(name);
const templates = [
 ['template-job-workbench','templateJobWorkbenchPreview','JobWorkbenchTemplatePage','assistant'],
 ['template-job-workbench-full-width','templateJobWorkbenchFullWidthPreview','JobWorkbenchFullWidthTemplatePage','fullWidth'],
 ['template-job-workbench-analysis','templateJobWorkbenchAnalysisPreview','JobWorkbenchAnalysisTemplatePage','analysis'],
 ['template-job-workbench-reconciliation','templateJobWorkbenchReconciliationPreview','JobWorkbenchReconciliationTemplatePage','reconciliation'],
];
for (const [route,mount,component,variant] of templates) {
 expect(`${route}: catalog and navigation`, index.includes(`id="${route}"`) && index.includes(`href="#${route}"`));
 expect(`${route}: mount exists`, index.includes(`id="${mount}"`));
 const binding = main.match(new RegExp(`const (\\w+) = document\\.querySelector\\("#${mount}"\\)`));
 expect(`${route}: runtime registration`, Boolean(binding && new RegExp(`hashes: \\["${route}"\\][\\s\\S]*?node: ${binding[1]},[\\s\\S]*?render: \\(\\) => <${component} ?/>`).test(main)));
 expect(`${route}: exported component`, source.includes(`export function ${component}(`));
 expect(`${route}: variant`, source.includes(`"${variant}"`));
}
expect('no dangling legacy workbench iframe', !/src="\.\/templates\/job-workbench\//.test(index));
const body = source.slice(source.indexOf('type JobWorkbenchTemplatePageProps'), source.indexOf('function OpportunityListPane'));
expect('no stale MasterGo binding', !/data-mastergo-layer|0:4906|0:4923/.test(body));
for (const name of ['bip-job-workbench-groups','bip-job-workbench-analysis-cell','bip-job-workbench-scope','bip-job-workbench-table','bip-job-workbench-summary','bip-job-workbench-smart']) {
 expect(`${name}: source and style`, body.includes(name) && css.includes(`.${name}`));
}
expect('native data table', body.includes('<DataTable'));
expect('computed metric layout', body.includes('metricsVertical') && body.includes('bip-job-workbench-groups--metrics-vertical'));
console.log(JSON.stringify({valid:errors.length===0,scope:'React catalog and source only; browser verification required separately',checks,errors},null,2));
if(errors.length) process.exitCode=1;
