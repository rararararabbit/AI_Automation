#!/usr/bin/env node
// Read a finished design run back off the disk and check that it still says what it said.
//
// `design-flow.json` used to be write-only: the flow measured the browser report and the snapshot bytes, put the
// digests in the report, and nothing ever re-read them. An attacker who rewrites a PNG *and* every digest that
// describes it in the same directory therefore produces a run that still agrees with itself - and a reviewer had
// no command that would even try. This is that command: it re-hashes what the report names, re-derives the two
// browser bindings from the files, and re-checks every bound original and receipt in `concept-set.json`.
//
// What it cannot do, stated because the last line of a verdict should not have to be inferred: it proves the run
// is internally consistent with bytes on this disk. It does not prove those bytes came from this machine's Chrome
// at the time they claim - that needs a digest from outside the directory (F49/F55).
//
//   node packages/bip-support/scripts/verify-design-run.mjs <run 目录> [--out <报告文件>] [--json]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { evidenceViolations, pageAccountingViolations, pageNotOpenedRows, SEQUENCE_IDS, uncoveredViolations, unassertedViolations } from '../browser/evidence-invariants.mjs';
import { resolveContract } from '../browser/contract.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
for (const token of args.filter(item => item.startsWith('--'))) {
  const name = token.slice(2).split('=')[0];
  if (!['out', 'json'].includes(name)) { console.error(`未知选项 ${token}；可用：--out <报告文件> --json`); process.exit(2); }
}
const runDir = args.find(item => !item.startsWith('--'));
if (!runDir) { console.error('用法：verify-design-run.mjs <run 目录> [--out <报告文件>] [--json]'); process.exit(2); }
const out = path.resolve(runDir);
const reportFile = path.join(out, 'design-flow.json');
if (!fs.existsSync(reportFile)) { console.error(`没有 ${path.relative(ROOT, reportFile)}：这里没有可复核的设计运行`); process.exit(2); }
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const digestOf = file => sha256(fs.readFileSync(file));

// A recorded path may be relative to the run directory (what the flow writes) or absolute (what a Pack's
// evidence carries). Both are honoured, and neither is silently forgiven when missing.
const resolveRecorded = value => {
  if (!value) return null;
  for (const candidate of [path.isAbsolute(value) ? value : path.join(out, value), path.resolve(out, value)]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
};

const problems = [];
const refuse = (conceptId, message) => problems.push({ concept: conceptId, message });

const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
const setFile = path.join(out, 'concept-set.json');
const set = fs.existsSync(setFile) ? JSON.parse(fs.readFileSync(setFile, 'utf8')) : null;
if (!set) refuse('(全局)', '没有 concept-set.json：这份运行没有可对照的结论文档');

// 1. Every bound original and every process receipt has to still be there and still hash to what was declared.
if (set) {
  for (const concept of set.concepts ?? []) {
    const verification = concept.verification ?? {};
    for (const row of [...(verification.originals ?? []), ...(verification.processReceipts ?? [])]) {
      const file = resolveRecorded(row?.file);
      if (!file) { refuse(concept.conceptId, `${row?.file} 登记在 ${row === verification.originals?.[0] ? 'originals' : 'receipts'} 里但不在盘上`); continue; }
      const observed = digestOf(file);
      if (row.sha256 && observed !== row.sha256) refuse(concept.conceptId, `${row.file} 实测 ${observed.slice(0, 12)}… ≠ 登记 ${String(row.sha256).slice(0, 12)}…：字节被改过`);
    }
  }
}

// 2. The two browser bindings, re-derived from the files rather than trusted from the report.
let contentRows = 0;
let uncoveredRows = 0;
let skipRows = 0;
const accountingAnchors = [];
for (const concept of report.concepts ?? []) {
  const bindings = concept.bindings ?? {};
  const browser = bindings.browserProfile ?? {};
  if (browser.status === 'BOUND') {
    const file = resolveRecorded(browser.reportFile);
    if (!file) refuse(concept.conceptId, `浏览器报告 ${browser.reportFile} 不在盘上，而报告写着 BOUND`);
    else {
      if (browser.reportSha256 && digestOf(file) !== browser.reportSha256) refuse(concept.conceptId, '浏览器报告字节与登记的摘要不符');
      const inner = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (inner?.target?.manifestSha256 !== concept.manifestSha256) refuse(concept.conceptId, `浏览器报告针对 ${String(inner?.target?.manifestSha256).slice(0, 12)}…，本方向交付是 ${String(concept.manifestSha256).slice(0, 12)}…`);
      const unasserted = pageNotOpenedRows(inner);
      if (JSON.stringify(unasserted.slice().sort()) !== JSON.stringify([...(browser.unasserted ?? [])].sort())) {
        refuse(concept.conceptId, `报告说未断言 ${browser.unasserted?.length ?? 0} 项，而浏览器自己的结果里是 ${unasserted.length} 项：覆盖面被改写过`);
      }
      // 覆盖面不能只由那份报告自己说：等式两边同源于同一份文件时，"把整批具名跳过删掉再同步两边"永远相等。
      // 所以能找到那份交付时，页集与每页声明的动作一律从字节重读（第 8 路 8-B 的 P1／8-A 的 P1①）。
      // 第 9 路 9-A 又往前逼了两步：
      //   · 锚点不许只钉清单一个文件——页集来自清单里那些 HTML／模板，所以清单自己登记的 `hashes`
      //     要逐条实测（A5 的形状：清单在、内容被换，摘要仍对得上登记值）；
      //   · "降级"不许没有后果——报告写了 target.delivery 却在盘上找不着交付，那是篡改而非缺件，直接拒判（A3 的形状）。
      const deliveryDeclared = String(inner?.target?.delivery ?? '').trim();
      const deliveryDir = resolveRecorded(deliveryDeclared);
      let declaredPages = inner?.target?.pages ?? [];
      let accountingAnchor = '报告自写的页表（本次运行没有登记 target.delivery，锚点降级）';
      if (deliveryDeclared) {
        const manifestFile = deliveryDir ? path.join(deliveryDir, 'delivery-manifest.json') : null;
        if (!manifestFile || !fs.existsSync(manifestFile)) {
          refuse(concept.conceptId, `浏览器报告登记了交付 ${deliveryDeclared}，盘上却找不着它（或没有 delivery-manifest.json）：页集无从重读，这条不许降级成"信报告自写的那份页表"`);
        } else {
          const manifestDigest = digestOf(manifestFile);
          if (manifestDigest !== concept.manifestSha256) {
            refuse(concept.conceptId, `交付清单字节实测 ${manifestDigest.slice(0, 12)}… ≠ 本方向登记的 ${String(concept.manifestSha256).slice(0, 12)}…：报告针对的不是盘上这份交付`);
          }
          const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
          const hashRows = Object.entries(manifest.hashes ?? {});
          if (!hashRows.length) refuse(concept.conceptId, '交付清单里没有 hashes：页集来自哪些字节无法核对，锚点不能算立住');
          const unpinned = [];
          for (const [file, want] of hashRows) {
            const abs = path.join(deliveryDir, file);
            if (!fs.existsSync(abs)) { unpinned.push(`${file}（清单登记了，盘上没有）`); continue; }
            if (digestOf(abs) !== want) { unpinned.push(`${file}（实测 ${digestOf(abs).slice(0, 12)}… ≠ 登记 ${String(want).slice(0, 12)}…）`); continue; }
          }
          if (unpinned.length) refuse(concept.conceptId, `${unpinned.length} 个交付文件的字节与清单登记不符，页集的来源没被钉住：${unpinned.slice(0, 3).join('；')}`);
          const contract = await resolveContract(deliveryDir);
          declaredPages = contract.pages.map(page => ({ key: page.key, role: page.role, required: page.required ?? [] }));
          accountingAnchor = `交付字节重读（${path.relative(out, deliveryDir) || deliveryDir}，清单摘要＋${hashRows.length} 条文件摘要逐条实测）`;
        }
      }
      accountingAnchors.push(`${concept.conceptId}：${accountingAnchor}`);
      // 交付声明过的每一页都必须被交代：有行、被具名跳过、或被具名出局——三选一，缺一样就是静默消失。
      const accounting = pageAccountingViolations(inner, declaredPages);
      if (accounting.length) {
        refuse(concept.conceptId, `${accounting.length} 页没被交代（有行／具名跳过／具名出局三选一都不成立）：${accounting.slice(0, 4).join('；')}${accounting.length > 4 ? '…' : ''}`);
      }
      // 清单与报告逐条相等还不够：报告自己可能把一页真断言过的东西写进"从未打开"（第 7 路复核 F149）。
      const unassertedClaims = unassertedViolations(inner, unasserted, declaredPages);
      if (unassertedClaims.length) {
        refuse(concept.conceptId, `${unassertedClaims.length} 条"从未打开"与交付字节声明的页表／真跑出来的判定行矛盾：${unassertedClaims.slice(0, 4).join('；')}${unassertedClaims.length > 4 ? '…' : ''}`);
      }
      if (!((inner?.browser?.summary?.assertions ?? 0) > 0)) refuse(concept.conceptId, '浏览器报告里断言数为 0，BOUND 不成立');
      if ((inner?.browser?.summary?.fail ?? 0) !== 0) refuse(concept.conceptId, `浏览器报告有 ${inner.browser.summary.fail} 项失败，runtime 层却记 BOUND`);
      // 形状对上了不等于内容对得上：一条 PASS 的交互行如果自己的读数就自相矛盾，那它没断言过任何东西。
      const violations = (inner?.browser?.results ?? []).flatMap(row => evidenceViolations(row));
      if (violations.length) {
        refuse(concept.conceptId, `${violations.length} 条 PASS 的交互断言与它自己带回来的读数不符（改了字节也算：这里核的是内容）：${violations.slice(0, 4).join('；')}${violations.length > 4 ? '…' : ''}`);
      }
      // 未覆盖那一半也要能核：一句"本轮未覆盖"加一个兜底原因码，读起来和"这半段确实没人做过"
      // 一模一样，而这两件事对放行是完全不同的结论（第 5 路复核 W2／F142）。
      const uncoveredClaims = (inner?.browser?.results ?? []).flatMap(row => uncoveredViolations(row));
      if (uncoveredClaims.length) {
        refuse(concept.conceptId, `${uncoveredClaims.length} 条 NOT_COVERED 的交互行没交代是哪一半没做到：${uncoveredClaims.slice(0, 4).join('；')}${uncoveredClaims.length > 4 ? '…' : ''}`);
      }
      // 三个数各自独立，不互相包含：核过内容的 PASS 行（表内 id）、被逐条核的未覆盖交代行（任何 sequence-*）、
      // 以及具名跳过行（覆盖面清单本身）——把它们说成"其中"是假的（第 8 路复核 8-B 的 P2）。
      contentRows += (inner?.browser?.results ?? []).filter(row => row.status === 'PASS' && SEQUENCE_IDS.includes(row.id)).length;
      uncoveredRows += (inner?.browser?.results ?? []).filter(row => String(row.id ?? '').startsWith('sequence-') && row.status === 'NOT_COVERED').length;
      skipRows += pageNotOpenedRows(inner).length;
    }
  }
  // 3. A `supported` interaction claim has to be answered by assertions that really ran. The concept set is
  // re-read here because the flow is not the only writer of that document: hand-ing one in is the oldest
  // forgery this repository has reproduced, and an overall runtime PASS must not be able to sign for it.
  if (set) {
    const byConcept = Object.fromEntries((set.concepts ?? []).map(concept => [concept.conceptId, concept]));
    for (const concept of report.concepts ?? []) {
      const source = byConcept[concept.conceptId];
      if (!source) continue;
      for (const hypothesis of source.hypotheses ?? []) {
        if (hypothesis.judgeBy !== 'runtime' || hypothesis.status === 'untested') continue;
        const needed = (hypothesis.assertedBy ?? []).map(String);
        if (!needed.length) {
          refuse(concept.conceptId, `假设 ${hypothesis.hypothesisId} 记为 ${hypothesis.status} 却没有 assertedBy：整体 runtime 结论不能替具体行为签字`);
          continue;
        }
        const file = resolveRecorded(concept.bindings?.browserProfile?.reportFile);
        if (!file) { refuse(concept.conceptId, `${hypothesis.hypothesisId} 声称被 runtime 回答，但这次运行没有可读的浏览器报告`); continue; }
        const rows = (JSON.parse(fs.readFileSync(file, 'utf8'))?.browser?.results ?? []);
        // 与 design-decisions 同一套标准，但读的是浏览器自己写的报告：判据要能被独立复算，不能只活在生成结论的那段代码里。
        const answerers = rows.filter(row => row.status === 'PASS'
          && !(hypothesis.claimKind === 'interaction' && !String(row.id ?? '').startsWith('sequence-'))
          && row.evidence && Object.keys(row.evidence).length > 0
          // 非空不等于成立：一条 PASS 的交互行若与它自己带回来的读数矛盾，就不能替这条假设签字。
          && evidenceViolations(row).length === 0);
        const passed = new Set(answerers.flatMap(row => [row.id, row.page ? `${row.id}/${row.page}` : null].filter(Boolean)));
        const missing = needed.filter(name => !passed.has(name));
        if (missing.length) refuse(concept.conceptId, `${hypothesis.hypothesisId} 记为 ${hypothesis.status}，但它点名的断言不是 PASS（PASS 也不算：必须是 sequence-* 动作行且带着当次读到的证据，且这些读数之间不自相矛盾）：${missing.join('、')}`);
      }
    }
  }

  const shots = bindings.screenshots ?? {};
  if (shots.status === 'BOUND') {
    const manifest = resolveRecorded(shots.reportFile);
    if (!manifest) refuse(concept.conceptId, `快照清单 ${shots.reportFile} 不在盘上`);
    else {
      if (shots.reportSha256 && digestOf(manifest) !== shots.reportSha256) refuse(concept.conceptId, '快照清单字节与登记的摘要不符');
      const recorded = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      if (recorded?.deliveryManifestSha256 !== concept.manifestSha256) refuse(concept.conceptId, '快照清单读的交付与本方向不是同一份');
      const onDisk = new Set((recorded.shots ?? []).flatMap(row => (row.digests ?? [])));
      for (const image of shots.images ?? []) {
        const file = resolveRecorded(image.file);
        if (!file) { refuse(concept.conceptId, `快照 ${image.file} 不在盘上`); continue; }
        const observed = digestOf(file);
        if (observed !== image.sha256) refuse(concept.conceptId, `快照 ${image.file} 实测 ${observed.slice(0, 12)}… ≠ 登记 ${String(image.sha256).slice(0, 12)}…`);
        // The third copy: the capture tool's own manifest must contain this digest too, so rewriting the PNG
        // plus design-flow.json leaves the capture's list contradicting them.
        if (!onDisk.has(observed)) refuse(concept.conceptId, `快照 ${image.file} 的当前字节不在抓拍工具自己写的清单里：图与清单被一起改过`);
      }
      if ((shots.images ?? []).length !== (recorded.shots ?? []).flatMap(row => row.files ?? []).length) {
        refuse(concept.conceptId, `报告登记 ${shots.images?.length ?? 0} 张图，而清单里有 ${recorded.shots?.length ? recorded.shots.flatMap(row => row.files ?? []).length : 0} 张`);
      }
    }
  }
}

const verdict = problems.length ? 'FAIL' : 'PASS';
const result = {
  recorder: 'yondesign.verify-design-run/v1', verifiedAt: new Date().toISOString(),
  runDir: out, verdict, checks: 2 + (report.concepts ?? []).length * 2,
  // 三个数各自独立可复算，彼此不是子集：核过内容的 PASS 行、逐条核过的未覆盖交代行、具名跳过行。
  contentChecked: { passRowsChecked: contentRows, uncoveredRowsChecked: uncoveredRows, namedSkipRows: skipRows,
    invariants: SEQUENCE_IDS.map(id => id), accountingAnchors },
  // 覆盖面是谁说的要说清：能找着交付时就从字节重读页表，找不到就如实标注锚点降级（8-A 的 P1①）。
  coverageAnchor: accountingAnchors.some(x => x.includes('锚点降级')) ? '部分降级（有方向的交付不在盘上）' : '交付字节',
  problems,
  limit: '本命令只证明目录内的字节仍然互相一致；目录外没有对照物时，一次彻底的同步改写仍只能靠仓库外的摘要锚点发现（F49／F55）',
};
const outArg = option('out', '');
if (outArg) { fs.mkdirSync(path.dirname(path.resolve(outArg)), { recursive: true }); fs.writeFileSync(path.resolve(outArg), `${JSON.stringify(result, null, 2)}\n`); }
if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
else {
  for (const problem of problems) console.log(`FAIL ${problem.concept}: ${problem.message}`);
  console.log(`${verdict} · 复核 ${out} · ${problems.length ? `${problems.length} 项不符` : '全部与登记一致'} · 内容核对 ${result.contentChecked.passRowsChecked} 条 PASS 交互行＋${result.contentChecked.uncoveredRowsChecked} 条未覆盖交代＋${result.contentChecked.namedSkipRows} 条具名跳过（三者互不包含）${outArg ? '' : '（未写报告文件，只出 stdout；要留档加 --out）'}`);
}
process.exitCode = problems.length ? 1 : 0;
