#!/usr/bin/env node
/**
 * pre-build-checklist.mjs
 * -----------------------
 * 构建前置 7 项检查（契约来源：原附件 MANIFEST.json 的
 * `workflowContracts.preBuildChecklist`）
 *
 * 新增：跑完检查后会自动把本次检查结果追加到
 *       `bip-tailwind/ref/50-decision-log.md`（追加式决策日志）。
 * 关闭：--append-decisions=false
 *
 * 记录内容：时间、name、theme、template 列表、7 项结果、allPass。
 * 目的：让每次 build 的入口决策都可追溯，不依赖人工记忆。
 *
 *   1) pages              — 至少 1 个目标页面（--template 形参）
 *   2) ui-completion      — 命中的模板在 templates/manifest.json 里存在
 *   3) function-completion — 模板目录含 model.json
 *   4) interaction-completion — 命中的 data-ui 有对应行为 .js 在 src/js/components/
 *   5) dependencies       — assets/css/tokens.css / tailwind.css / app.css、src/js/core/delegate.js、src/js/app.js 都存在
 *   6) output-directory   — --out 目录可写（不存在则给出建议）
 *   7) page-assignment    — 业务名（--name）合法（kebab-case）
 *
 * 用法：
 *   node pre-build-checklist.mjs --skill-root <path> --out <dir> --name <name> --template a,b,c
 *
 * 输出：JSON 列表，每项 { id, label, pass, detail }。
 * 退出码：所有 pass 则 0；任意 fail 则 2。
 */

import fs from 'node:fs';
import path from 'node:path';
import { checkBuildDependencies } from './build-dependencies.mjs';
import {validPackageName} from './build-inputs.mjs';

const argv = parseArgs(process.argv.slice(2));
const skillRoot = path.resolve(argv['skill-root'] || '.');
const outDir = path.resolve(argv.out || '');
const name = (argv.name || '').trim();
const templateArg = (argv.template || '').trim();
const manifestPath = path.join(skillRoot, 'bip-tailwind/templates/manifest.json');
let manifest = [];
if (fs.existsSync(manifestPath)) {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
}
const templates = templateArg === 'all' ? manifest.map(m=>m.key) : templateArg ? templateArg.split(',').map(s => s.trim()).filter(Boolean) : [];
if(argv.instance){
  try{
    if(Object.keys(argv).some(k=>!['instance','out','skill-root','append-decisions'].includes(k)))throw new Error('Instance preflight accepts only instance/out/skill-root/append-decisions');
    const {loadBusinessInstance}=await import('./business-instance.mjs');
    const loaded=await loadBusinessInstance(path.resolve(argv.instance));
    const deps=checkBuildDependencies([...new Set([...loaded.instance.pages.map(p=>p.template),...(loaded.instance.frame==='none'?[]:['WorkbenchPreviewFrame'])])]);
    if(deps.missing.length)throw new Error('Missing build dependencies: '+deps.missing.join(', '));
    console.log(JSON.stringify({allPass:true,mode:'reviewed-production',inputSha256:loaded.receipt.instanceSha256,pages:loaded.models.map(p=>p.key),checks:['requirement-binding','page-field-action-contract','routes-and-datasets','build-dependencies']},null,2));process.exit(0);
  }catch(error){console.log(JSON.stringify({allPass:false,mode:'reviewed-production',error:error.message}));process.exit(2);}
}


let passAll = true;
const items = [];

// 1. pages
items.push(check('pages', '至少 1 个目标页面', templates.length >= 1 && new Set(templates).size===templates.length,
  templates.length >= 1 && new Set(templates).size===templates.length
    ? `${templates.length} 个页面：${templates.join(', ')}`
    : '至少需要 1 个不重复的模板'));

// 2. ui-completion: 每个 template 必须在 manifest 里
const manifestKeys = new Set(manifest.map(m => m.key));
const uiMissing = templates.filter(t => !manifestKeys.has(t));
items.push(check('ui-completion', '命中的模板在 templates/manifest.json 里',
  uiMissing.length === 0,
  uiMissing.length === 0
    ? `${templates.length}/${templates.length} 命中 manifest`
    : `未在 manifest: ${uiMissing.join(', ')}`));

// 3. function-completion: 每个 template 必须有 model.json
const modelMissing = templates.filter(t => !fs.existsSync(path.join(skillRoot, `bip-tailwind/templates/${t}/model.json`)));
items.push(check('function-completion', '每个模板含 model.json',
  modelMissing.length === 0,
  modelMissing.length === 0
    ? `${templates.length}/${templates.length} 含 model.json`
    : `缺 model.json: ${modelMissing.join(', ')}`));

// 4. interaction-completion: data-ui 行为模块就位
const compDir = path.join(skillRoot, 'bip-tailwind/src/js/components');
const compFiles = fs.existsSync(compDir) ? fs.readdirSync(compDir) : [];
const requiredBehaviors = ['datatable', 'searchform', 'dataform', 'tabs', 'modal', 'workbench', 'tree'];
const missingBehaviors = requiredBehaviors.filter(b => !compFiles.includes(`${b}.js`));
items.push(check('interaction-completion', 'data-ui 关键行为 .js 已就位',
  missingBehaviors.length === 0,
  missingBehaviors.length === 0
    ? `${requiredBehaviors.length}/${requiredBehaviors.length} 行为模块就位`
    : `缺: ${missingBehaviors.join(', ')}.js`));

// 5. dependencies: 预编译 CSS、图标及实际构建 JS 源
const depFiles = [
  'bip-tailwind/assets/css/tokens.css',
  'bip-tailwind/assets/css/tailwind.css',
  'bip-tailwind/assets/css/app.css',
  'bip-tailwind/src/js/core/delegate.js',
  'bip-tailwind/src/js/app.js',
  'bip-tailwind/assets/img/icons.svg'
];
const buildDependencies = checkBuildDependencies(argv.frame === 'none' ? templates : [...new Set([...templates,'WorkbenchPreviewFrame'])], {root:path.join(skillRoot,'bip-tailwind'),fixture:!!argv.fixture});
const depMissing = [...depFiles.filter(f => !fs.existsSync(path.join(skillRoot, f))), ...buildDependencies.missing];
items.push(check('dependencies', '预编译资产与实际构建依赖就位',
  depMissing.length === 0,
  depMissing.length === 0
    ? `${depFiles.length}/${depFiles.length} 资产就位`
    : `缺: ${depMissing.join(', ')}`));

// 6. output-directory
let outputOk = false;
let outputDetail = '';
if (!outDir) {
  outputDetail = '未指定 --out';
} else {
  try {
    if (!fs.existsSync(outDir)) {
      outputDetail = `目录不存在（将自动创建）：${outDir}`;
      outputOk = true; // 允许不存在，build.mjs 会创建
    } else {
      const stat = fs.statSync(outDir);
      outputOk = stat.isDirectory();
      outputDetail = outputOk ? `目录可写：${outDir}` : `不是目录：${outDir}`;
    }
  } catch (err) {
    outputDetail = `不可访问：${err.message}`;
  }
}
items.push(check('output-directory', '输出目录可写', outputOk, outputDetail));

// 7. page-assignment: 业务名合法
const nameOk = validPackageName(name);
items.push(check('page-assignment', '业务名合法（kebab-case）',
  nameOk,
  nameOk ? `name=${name}` : `name=${name || '(空)'}，要求：字母/数字/中划线，非空`));

items.forEach(it => { if (!it.pass) passAll = false; });

const shouldAppend = argv['append-decisions'] !== 'false';
const appended = shouldAppend ? appendDecisionLog() : false;

process.stdout.write(JSON.stringify({ allPass: passAll, items, appended }, null, 2) + '\n');
process.exit(passAll ? 0 : 2);

/**
 * 把本次 checklist 结果追加到 ref/50-decision-log.md。
 * 默认插入到 "## 待决策" 章节之前；如果找不到该章节，追加到文件末尾。
 * 返回 true 表示成功追加，false 表示未写入（文件不存在/不可写）。
 */
function appendDecisionLog() {
  const logPath = path.join(skillRoot, 'bip-tailwind/ref/50-decision-log.md');
  if (!fs.existsSync(logPath)) return false;

  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const theme = argv.theme || '(未指定)';
  const resultBadge = passAll ? '✅ 通过' : '❌ 失败';

  // 7 项结果表格
  const tableRows = items.map(it =>
    `| ${it.id} | ${it.label} | ${it.pass ? 'PASS' : 'FAIL'} | ${it.detail.replace(/\|/g, '\\|')} |`
  ).join('\n');

  const entry = `\n### 决策记录：pre-build-checklist — ${now} (${resultBadge})\n\n- **业务名**: \`${name || '(未指定)'}\`\n- **主题**: \`${theme}\`\n- **输出目录**: \`${outDir || '(未指定)'}\`\n- **目标页面**: ${templates.map(t => `\`${t}\``).join(' / ') || '(未指定)'}\n- **检查结果**: ${items.filter(i => i.pass).length}/${items.length} 通过\n\n| 检查项 | 说明 | 结果 | 详情 |\n|---|---|---|---|\n${tableRows}\n\n- **触发原因**: 本次 build 流水线执行了 pre-build-checklist，自动记录入口决策与校验状态。\n- **后续行动**: ${passAll ? '进入 build.mjs 生成交付包' : '修复失败后重跑 checklist'}\n`;

  try {
    const content = fs.readFileSync(logPath, 'utf8');
    const marker = '## 待决策';
    let newContent;
    if (content.includes(marker)) {
      const idx = content.indexOf(marker);
      newContent = content.slice(0, idx) + entry + '\n' + content.slice(idx);
    } else {
      newContent = content + '\n' + entry + '\n';
    }
    fs.writeFileSync(logPath, newContent, 'utf8');
    return true;
  } catch (err) {
    console.warn(`[pre-build-checklist] 决策日志追加失败: ${err.message}`);
    return false;
  }
}

function check(id, label, pass, detail) {
  return { id, label, pass, detail };
}

function parseArgs(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const key = args[i].slice(2);
      const val = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : 'true';
      out[key] = val;
    }
  }
  return out;
}
