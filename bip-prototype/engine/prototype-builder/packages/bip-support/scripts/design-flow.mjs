#!/usr/bin/env node
// The design comparison flow, as a command a reviewer can name.
//
//   node packages/bip-support/scripts/design-flow.mjs --packs packs --pack bip-web \
//     --requirement <brief.md> --plan <legacy-plan.json> --directions <kit.json> --out <fresh dir> \
//     [--browser-profile none|smoke|full] [--json]
//
// Every path is an argument and nothing is inferred from a developer checkout: the same command run from an
// install directory is the same flow. The kit file names the directions and the method queries; the Pack's own
// module turns a legacy plan into a design plan, because Core does not know what a page kind is.
import fs from 'node:fs';
import {attachLegacyEntry} from '../lib/legacy-entry-runtime.mjs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { capabilityRunner, identityFromBytes, retrievalRunner, screenshotCapturer } from '../lib/design-runners.mjs';
import { compareDirections } from '../lib/design-workflow.mjs';
import { throughDagFromBinding, policyEnforcementFact, runPrototypeConsumerDag } from '../lib/design-workflow-stages.mjs';
import { resolveEffectivePolicy } from '../../core/src/policy/resolve.mjs';
import { choiceDirFor } from '../lib/business-flow-diagram-choice.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const usage = '用法：design-flow.mjs --packs <目录> --pack <id> --requirement <md> --plan <json> --directions <kit.json> --out <新目录> [--knowledge <能力目录>] [--anchor auto|none] [--engine legacy|modular] [--browser-profile none|smoke|full] [--json]\n'
  + '     阶段流分支：design-flow.mjs --stage-flow prototype --packs <目录> --pack <id> --requirement <md> --plan <json>\n'
  + '       --runtime-binding <绑定文件> --task-policy <策略文档> --artefact-dir <真实上游产物目录> --project <项目目录> --out <新目录> [--json]\n'
  + '     --stage-flow 只接受 prototype（模板 DAG 的原型格：五步链经既有 runDesignChain 跑一次并登记产物）；\n'
  + '     它与方向比较链**互斥**——选了就不再执行 compareDirections。六阶段 template 的 research/ia/review/revision\n'
  + '     仍无生产者，所以这个值不叫 template：不声称完整六阶段已实现。\n'
  + '     选项归属是双向互斥的：--directions/--knowledge/--engine/--anchor/--browser-profile 只属默认方向比较链，\n'
  + '     --artefact-dir/--project/--flow-artifact 只属 prototype 分支；带错模式一律具名拒，不静默收下当一个字节都不读的摆设。\n'
  + '     每个 --xx 都必须跟一个真实值（只有 --json 是无值开关）：值写成另一个选项、或作为最后一个参数根本没跟值，\n'
  + '     都按缺值具名拒——显式写了却缺值不等于没写这一项，不许被折成默认值而静默改走另一条链。';
const ALLOWED = ['packs', 'pack', 'requirement', 'plan', 'directions', 'out', 'knowledge', 'engine', 'anchor', 'browser-profile', 'runtime-binding', 'task-policy', 'stage-flow', 'artefact-dir', 'project', 'flow-artifact', 'json'];
// --stage-flow 分支专属选项：只在该分支有意义，默认方向模式下带它们就拒（不静默收下当没用）。
// flow-artifact 是 <attemptId>:<logicalPath> 形式的**已登记产物引用**——它不是信任来源：
// Core 会经既有 artifactRead 现读（COMMITTED＋盘上逐字节＋不越根＋归属核），指错就点名缺项。
const STAGE_FLOW_ONLY = ['artefact-dir', 'project', 'flow-artifact'];
// 镜像方向的同一条规则：这五个只属于默认方向比较链，prototype 分支体内一次也不读它们
// （实测 reads_in_branch=0）。收下了却一个字节不读，等于让调用方以为 --browser-profile full 生效了、
// 以为这次运行锚定过知识——所以具名拒，不默默忽略。
// 注意 --requirement／--out／--runtime-binding／--task-policy 虽然在分支体内也读不到，
// 但它们在分支之前就被消费（required 表、attachLegacyEntry、stageScheduling），不属于被忽略的一类。
const DEFAULT_FLOW_ONLY = ['directions', 'knowledge', 'engine', 'anchor', 'browser-profile'];
const STAGE_FLOW_VALUES = ['prototype'];
// Unknown and repeated options are both refused before anything runs. `option()` reads the first occurrence, so
// a caller who typed `--directions a --directions b` would get a run measured against a kit they did not mean -
// and the report would still look like a comparison of the second one.
const seen = new Map();
for (const token of args.filter(item => item.startsWith('--'))) {
  const name = token.slice(2);
  if (!ALLOWED.includes(name)) {
    console.error(`未知选项 ${token}；${usage}`);
    process.exit(2);
  }
  seen.set(name, (seen.get(name) ?? 0) + 1);
}
for (const [name, count] of seen) {
  if (count > 1) {
    console.error(`选项 --${name} 出现了 ${count} 次：一次运行只能有一套输入，请去掉重复的 ${name}`);
    process.exit(2);
  }
}
// A value that is itself a flag means the caller left the value out: `--pack --json` would otherwise read as a
// Pack named "--json" and report about a module path nobody typed.
// The last argument has no neighbour at all, which is the same mistake wearing a different shape: `option()`
// returns its fallback when `args[i + 1]` is undefined, so a trailing `--stage-flow` used to read as "no stage
// flow selected" and the run silently went down the default direction chain. An explicitly typed option with no
// value is not the same as an option nobody typed, and must not be folded into the default.
const VALUELESS_OPTIONS = ['json'];
for (let i = 0; i < args.length; i += 1) {
  if (!args[i].startsWith('--') || VALUELESS_OPTIONS.includes(args[i].slice(2))) continue;
  const value = args[i + 1];
  if (value === undefined) {
    console.error(`${args[i]} 是最后一个参数，后面没有值：每个 --xx 都要跟一个真实值（显式写了却缺值不等于没写这一项，也不许被读成默认值）`);
    console.error(usage);
    process.exit(2);
  }
  if (String(value).startsWith('--')) {
    console.error(`${args[i]} 的值是 ${value}，看起来是另一个选项：每个 --xx 都要跟一个真实值`);
    console.error(usage);
    process.exit(2);
  }
}
const stageFlow = option('stage-flow', '');
if (stageFlow && !STAGE_FLOW_VALUES.includes(stageFlow)) {
  console.error(`--stage-flow 只能是 ${STAGE_FLOW_VALUES.join('、')}（收到 ${JSON.stringify(stageFlow)}）：这个名字只覆盖模板 DAG 的原型格，不声称完整六阶段 template 已实现；${usage}`);
  process.exit(2);
}
// 分支专属选项不许在默认方向模式下出现：静默收下等于让调用方以为它生效了，其实一个字节都没被读。
// 反方向同一条规则：默认链专属选项不许在 prototype 分支出现。b7 只做了单方向守卫，
// 于是 `--stage-flow prototype --browser-profile full` 会被收下然后一个字节不读——那就是默默忽略。
if (!stageFlow) {
  const stray = STAGE_FLOW_ONLY.filter(name => args.includes(`--${name}`));
  if (stray.length) {
    console.error(`${stray.map(name => `--${name}`).join('、')} 只属于 --stage-flow prototype 分支：默认方向比较链不消费它们`);
    console.error(usage);
    process.exit(2);
  }
} else {
  const stray = DEFAULT_FLOW_ONLY.filter(name => args.includes(`--${name}`));
  if (stray.length) {
    console.error(`${stray.map(name => `--${name}`).join('、')} 只属于默认方向比较链：--stage-flow ${stageFlow} 分支一个字节都不读它们，收下就是默默忽略`);
    console.error(usage);
    process.exit(2);
  }
}
const required = {
  packs: option('packs', ''), pack: option('pack', ''), requirement: option('requirement', ''),
  plan: option('plan', ''), out: option('out', ''),
  // directions 是方向比较链的输入；prototype 分支不比较方向，所以不要求它（要求了就得编一个 kit）。
  // prototype 分支反过来要求真实上游产物目录与项目目录——两者都必须**已经存在**，本入口不替它们造内容。
  ...(stageFlow
    ? { 'artefact-dir': option('artefact-dir', ''), project: option('project', '') }
    : { directions: option('directions', '') }),
};
for (const [name, value] of Object.entries(required)) {
  if (!value) { console.error(`缺 --${name}`); console.error(usage); process.exit(2); }
  if (!['out', 'packs', 'pack'].includes(name) && !fs.existsSync(path.resolve(value))) { console.error(`--${name} 指向的文件不存在：${value}`); process.exit(2); }
}
const runtimeInputs=option('runtime-binding')?{plan:fs.readFileSync(required.plan),requirement:fs.readFileSync(required.requirement)}:null;
const runtime=runtimeInputs?attachLegacyEntry({file:path.resolve(option('runtime-binding')),entry:'design-flow',inputs:runtimeInputs,outputs:{out:path.resolve(required.out)}}):null;
const out = path.resolve(required.out);
if (fs.existsSync(out) && fs.readdirSync(out).length) { console.error(`拒绝写入已存在且非空的目录：${out}`); process.exit(2); }
// 有真实运行绑定时，这次比较的每方向能力链走既有 StageContract/DAG 调度（同一个 broker 接口，不另起执行器）。
// 但既有 broker 面要**真实策略身份**：缺它 executeAttempt 直接 BROKER_BYPASS_REFUSED
// （原文：「策略身份缺失时受影响动作是 BLOCKED，而不是按"应该会过"跑」）。运行绑定里没有策略层，
// 所以这里只接一个最窄显式输入 `--task-policy <真实策略文档>`：由既有 resolveEffectivePolicy 做三层合并
// ＋schema 校验后取 digest，文档声明的主体必须与本次绑定同一个 task/revision，否则那是别的任务的策略。
// 没有策略身份就不进阶段调度——但这必须写进回执（stageScheduling.entered=false＋reason），
// 不许静默退回直调链、让读报告的人以为调度过。任何拒绝都发生在能力调用之前。
let throughDag = null;
let policyDigest = null;
let policyEnforcement = null;
let stageScheduling = null;
const refuseBeforeCapability = (payload) => {
  console.error(JSON.stringify({ ...payload, refusedBeforeCapabilityCall: true }, null, 2));
  runtime?.complete({ exitCode: 2 });
  process.exit(2);
};
const policyFile = option('task-policy', '');
if (runtime) {
  if (!policyFile) {
    stageScheduling = {
      entered: false, reason: 'POLICY_IDENTITY_MISSING',
      detail: '运行绑定不含策略层且未给 --task-policy：既有 broker 面缺策略身份即 BLOCKED，故本次不进阶段调度，仍走既有直调链（这不是通过，是缺口）',
    };
  } else {
    const policyPath = path.resolve(policyFile);
    if (!fs.existsSync(policyPath)) {
      refuseBeforeCapability({ error: 'POLICY_FILE_MISSING', detail: `--task-policy 指向的文件不存在：${policyFile}` });
    }
    let document = null;
    try {
      document = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
    } catch (error) {
      refuseBeforeCapability({ error: 'POLICY_INVALID', detail: `--task-policy 不是可解析的策略文档：${String(error?.message ?? error).split('\n')[0]}` });
    }
    const taskLayer = document?.task ?? {};
    if (String(taskLayer.taskId ?? '') !== String(runtime.binding.taskId) || Number(taskLayer.revision ?? NaN) !== Number(runtime.binding.revision)) {
      refuseBeforeCapability({
        error: 'POLICY_SUBJECT_MISMATCH',
        detail: `策略文档声明的主体是 ${String(taskLayer.taskId ?? '缺')}@${String(taskLayer.revision ?? '缺')}，本次运行绑定是 ${runtime.binding.taskId}@${runtime.binding.revision}：别的任务的策略不给这次运行签字`,
      });
    }
    try {
      // 留住策略**正文**，不只留摘要：digest 只是登记值，正文才说得出登记了哪些执行体、
      // 也就才说得出这条链有没有可能真受管投递（见 policyEnforcementFact 的实测结论）。
      const resolvedPolicy = resolveEffectivePolicy(document);
      policyDigest = resolvedPolicy.digest;
      policyEnforcement = policyEnforcementFact({ policy: resolvedPolicy });
    } catch (error) {
      refuseBeforeCapability({ error: 'POLICY_INVALID', detail: String(error?.message ?? error).split('\n')[0] });
    }
    try {
      throughDag = throughDagFromBinding({ binding: runtime.binding, store: runtime.store, outputRoot: runtime.outputRoot, out, policyDigest });
      stageScheduling = {
        entered: true, reason: null, runIdBase: throughDag.runIdBase, policyDigest,
        artifactRoot: throughDag.artifactRoot, sourceDigest: throughDag.sourceDigest, worker: throughDag.worker,
        policyEnforcement,
        // 终态归属照实写出来：本入口的 legacy.execution.completed 不是任务/attempt 终态的证明。
        taskClosure: throughDag.taskClosure, terminalState: throughDag.terminalState ?? null,
      };
    } catch (error) {
      refuseBeforeCapability({
        error: error?.code ?? 'RUNTIME_BINDING_REFUSED',
        detail: String(error?.message ?? error).split('\n')[0],
        missing: Array.isArray(error?.missing) ? error.missing : [],
      });
    }
  }
}
// ── --stage-flow prototype：与方向比较链**互斥**的分支 ──────────────────────────────
// 选了它就只走模板 DAG 的原型格（runPrototypeConsumerDag → runPrototypeStage → 既有 runDesignChain），
// 并且**不再执行 compareDirections**：两边都会在同一个 plan/build-plan 上跑五步，并置就是重复执行。
// 信任身份只来自既有运行绑定与既有策略校验（上面那道门），不从普通参数造；
// managed 执行未接线这个缺口照实带进回执，不因为换了分支就消失。
if (stageFlow === 'prototype') {
  if (!runtime) {
    refuseBeforeCapability({
      error: 'RUNTIME_BINDING_REQUIRED',
      detail: '--stage-flow prototype 只接受真实运行绑定：project/task/revision/attempt/worker 与私有输出根全部来自绑定，不从普通参数造信任身份',
    });
  }
  if (!stageScheduling || stageScheduling.entered !== true) {
    refuseBeforeCapability({
      error: stageScheduling?.reason ?? 'POLICY_IDENTITY_MISSING',
      detail: `--stage-flow prototype 复用既有策略校验，不另开一条：${stageScheduling?.detail ?? '缺 --task-policy，没有真实策略身份就不进阶段调度'}`,
    });
  }
  const artefactDirectory = path.resolve(required['artefact-dir']);
  const projectDirectory = path.resolve(required.project);
  const prototypePackModule = path.resolve(required.packs, required.pack, 'lib/legacy.mjs');
  if (!fs.existsSync(prototypePackModule)) {
    refuseBeforeCapability({ error: 'PACK_ADAPTER_MISSING', detail: `${required.pack} 没有可用来解析声明产物名的适配模块（期待 ${prototypePackModule}）` });
  }
  const packAdapter = (await import(pathToFileURL(prototypePackModule).href)).pack ?? null;
  // 上游图稿产物：只接"某次 attempt 已登记的逻辑路径"，由 Core 现读现核；不给就不绑，
  // 于是 Core 在零写之前具名点名缺 businessFlowDiagram——不造 research/IA 那样的占位上游。
  const flowArtifactOption = option('flow-artifact', '');
  const upstreamArtifacts = {};
  if (flowArtifactOption) {
    const separator = flowArtifactOption.lastIndexOf(':');
    const attemptId = separator > 0 ? flowArtifactOption.slice(0, separator) : '';
    const logicalPath = separator > 0 ? flowArtifactOption.slice(separator + 1) : '';
    if (!attemptId || !logicalPath) {
      refuseBeforeCapability({ error: 'FLOW_ARTIFACT_INVALID', detail: `--flow-artifact 要 <attemptId>:<logicalPath> 形状，收到 ${JSON.stringify(flowArtifactOption)}` });
    }
    upstreamArtifacts.businessFlowDiagram = { attemptId, logicalPath };
  }
  fs.mkdirSync(out, { recursive: true });
  const chainOut = path.join(out, 'prototype-chain');
  const fiveStep = { executions: 0, refused: 0 };
  const receiptFile = path.join(out, 'stage-flow-prototype.json');
  let dag = null;
  let thrown = null;
  try {
    dag = await runPrototypeConsumerDag({
      store: runtime.store, projectId: runtime.binding.projectId, taskId: runtime.binding.taskId,
      revision: runtime.binding.revision, expectedRevision: runtime.binding.revision,
      runId: runtime.binding.bindingId,
      pack: packAdapter, packId: required.pack, artefactDirectory,
      legacyPlanFile: path.resolve(required.plan), chainOut, chainEvidence: path.join(chainOut, 'evidence'),
      // 与构建前门的写侧共用同一条目录约定（choiceDirFor＝<project>/.yondesign）。
      // 过去这里传 project 根，门写 <project>/.yondesign，两条生产键从来没相交过。
      flowDir: choiceDirFor(projectDirectory), flowFs: fs.promises,
      inputFiles: { terminal: path.resolve(required.plan) },
      upstreamArtifacts,
      artifactRoot: path.join(runtime.outputRoot, 'prototype-dag'),
      fiveStep,
    });
  } catch (error) { thrown = error; }
  const detail = dag?.results?.prototype?.detail ?? null;
  const ok = thrown === null && dag?.ok === true;
  const blocking = [];
  if (thrown) blocking.push(`阶段编排抛出：${String(thrown?.message ?? thrown).split('\n')[0]}`);
  else if (!ok) blocking.push(dag?.results?.prototype?.reason ?? `原型格未通过（failed=${JSON.stringify(dag?.failed ?? [])}）`);
  const notCovered = [
    // 这两条沿用 b4 的既有措辞：换分支不让缺口消失。
    policyEnforcement && policyEnforcement.wired === false
      ? `本次阶段执行没有走受管通道（${policyEnforcement.code}）：policyDigest 只是调度登记身份，不构成执行约束；策略正文登记了 ${policyEnforcement.executablesRegistered === null ? '未知（本层只拿到摘要）' : `${policyEnforcement.executablesRegistered} 个执行体`}，但这条链一次也没有经 runManaged 投递`
      : null,
    stageScheduling?.terminalState?.establishedHere === false
      ? `本次运行没有确立任务／宿主 attempt 的终态（终态归 ${stageScheduling.terminalState.owner}，用 ${stageScheduling.terminalState.realFinishers.join('＋')}）：${stageScheduling.terminalState.reason}；legacy.execution.completed 只是入口回执，不是终态证明`
      : null,
    '--stage-flow prototype 只实现模板 DAG 的原型格：research／information-architecture／review-record／revision-record 仍无生产者，本入口不跑它们也不造占位',
    '浏览器与视觉还原：本分支不接 --browser-profile，runtime 层 NOT_RUN',
  ].filter(Boolean);
  const receipt = {
    recorder: 'yondesign.design-flow/stage-flow-prototype/v1', capturedAt: new Date().toISOString(),
    stageFlow: 'prototype',
    // 互斥是可核的：这条回执存在就意味着方向比较链没有跑（下面 explicitlyNotRun 把它写死）。
    conclusion: ok ? 'PASS' : 'FAIL', blocking,
    compareDirectionsExecuted: false,
    explicitlyNotRun: ['compareDirections（方向比较链）：--stage-flow prototype 与它互斥，本轮一次也没执行'],
    stageScheduling,
    prototype: {
      ok, fiveStepExecutions: dag?.fiveStepExecutions ?? fiveStep.executions,
      upstreamRefusals: dag?.upstreamRefusals ?? fiveStep.refused,
      implementation: detail?.chain?.implementation ?? null,
      secondImplementation: false,
      chain: detail?.chain ?? null,
      terminal: detail?.terminal ?? null,
      flowChoice: detail?.flowChoice ?? null,
      artefactFiles: detail?.artefactFiles ?? null,
      registered: detail?.registered ?? null,
      gates: detail?.gates ?? null, gateProvenance: detail?.gateProvenance ?? null,
      missing: detail?.missing ?? null, code: detail?.code ?? null, status: detail?.status ?? null,
      reason: dag?.results?.prototype?.reason ?? (thrown ? String(thrown?.message ?? thrown).split('\n')[0] : null),
      dagOk: dag?.ok ?? null, failedStages: dag?.failed ?? null, dagClose: dag?.dagClose ?? null,
    },
    notCovered,
  };
  fs.writeFileSync(receiptFile, `${JSON.stringify(receipt, null, 2)}\n`);
  process.exitCode = ok ? 0 : 1;
  runtime.complete({ exitCode: process.exitCode, receiptFile });
  if (args.includes('--json')) console.log(JSON.stringify(receipt, null, 2));
  else console.log(`stage-flow=prototype 结论 ${receipt.conclusion} · 五步链投递 ${receipt.prototype.fiveStepExecutions} 次 · 证据 ${receiptFile}`);
  process.exit(process.exitCode);
}

const knowledge = path.resolve(option('knowledge', path.join(ROOT, 'packages/design-research')));
if (!fs.existsSync(path.join(knowledge, 'yondesign-artefact.json'))) {
  console.error(JSON.stringify({ error: 'CAPABILITY_NOT_INSTALLED', capability: 'design-research', detail: `方法检索能力不在 ${knowledge}：本入口不回到其它检出借文件` }));
  process.exit(2);
}
// The thing being asked has to be a capability, measured from its own bytes: pointing --knowledge at Core or
// at a Pack would otherwise let a run claim it consulted the installed knowledge while citing some other
// artefact's digest.
// The kind is read from the manifest before the bytes are measured: a non-capability artefact is not laid out
// the way that measurement expects, and a crash would say less than a refusal that names what was wrong.
// The knowledge has to be the knowledge *this repository shipped*, not merely a self-consistent folder: a copied
// unit with an edited table and a recomputed manifest passes every internal digest check. `commit` compares each
// file with git's committed object; `none` skips that and is recorded as such in the report, because a run
// without an anchor makes a weaker claim and must not read as if it made the stronger one.
const anchor = option('anchor', 'auto');
if (!['auto', 'none'].includes(anchor)) {
  console.error(`--anchor 只能是 auto 或 none（当前 ${anchor}）；${usage}`);
  process.exit(2);
}
const declaredArtefact = JSON.parse(fs.readFileSync(path.join(knowledge, 'yondesign-artefact.json'), 'utf8'));
let knowledgeIdentity = null;
if (declaredArtefact.kind === 'capability') {
  try {
    knowledgeIdentity = identityFromBytes(knowledge, { anchor });
  } catch (error) {
    console.error(JSON.stringify({ error: 'KNOWLEDGE_NOT_ANCHORED', anchor, detail: String(error?.message ?? error).split('\n')[0] }));
    process.exit(2);
  }
} else {
  console.error(JSON.stringify({
    error: 'NOT_A_CAPABILITY', path: path.relative(ROOT, knowledge), artefact: declaredArtefact.id ?? null,
    detail: `${declaredArtefact.id ?? knowledge} 是 ${declaredArtefact.kind ?? '未声明种类'} 制品，不是可问的能力包：方法检索只能指向随包分发的能力`,
  }));
  process.exit(2);
}
const kitFile = path.resolve(required.directions);
const kit = JSON.parse(fs.readFileSync(kitFile, 'utf8'));
if (!Array.isArray(kit.queries) || !kit.queries.length) {
  console.error(`套件文件 ${path.basename(kitFile)} 需要非空的 queries：检索问题属于这次比较，不由入口替作者编造`);
  process.exit(2);
}
// A comparison needs at least two directions, and that is a fact about the kit rather than about the run, so it
// is refused here with the usage instead of halfway through the flow.
if (!Array.isArray(kit.directions) || kit.directions.length < 2) {
  console.error(`套件文件 ${path.basename(kitFile)} 需要至少两个方向（当前 ${Array.isArray(kit.directions) ? kit.directions.length : '没有'} 个）：一个方向不构成比较`);
  process.exit(2);
}
const deriveModule = path.resolve(required.packs, required.pack, 'lib/legacy.mjs');
if (!fs.existsSync(deriveModule)) {
  console.error(`${required.pack} 没有可用来推导设计产物的模块（期待 ${path.relative(ROOT, deriveModule)}）：换一个已声明该入口的 Pack`);
  process.exit(2);
}

const describeOut = directory => {
  const relative = path.relative(ROOT, directory);
  // A path that climbs out of the package root is named in full: a reader in an install directory cannot open
  // "../../../../tmp/x" and find their own evidence.
  return !relative || relative.startsWith('..') || path.isAbsolute(relative) ? directory : relative;
};
const engine = option('engine', 'legacy');
// The runtime layer is only answered by a browser that actually ran, so the choice is made here and carried in
// the argv of the validate call a reviewer can read back. `none` is the honest default: a flow that did not
// start Chrome must not report a runtime verdict it obtained from static checks.
// `option()` falls back when the value is empty, which would make `--browser-profile ""` indistinguishable from
// never asking for a browser - so the flag's own position is read here, and an absent or blank value is refused
// rather than defaulted.
const profileIndex = args.indexOf('--browser-profile');
const browserProfileFlag = profileIndex >= 0 ? (args[profileIndex + 1] ?? '') : null;
if (browserProfileFlag !== null && !String(browserProfileFlag).trim()) {
  console.error(`--browser-profile 的值是空的：跑不跑浏览器要由调用方说清楚，空值会被读成 none 就等于把"没跑"写成一次选择；${usage}`);
  process.exit(2);
}
const browserProfileOption = browserProfileFlag ?? 'none';
if (!['none', 'smoke', 'full'].includes(browserProfileOption)) {
  console.error(`--browser-profile 只能是 none、smoke 或 full（当前 ${browserProfileOption}）；${usage}`);
  process.exit(2);
}
const browserProfile = browserProfileOption === 'none' ? null : browserProfileOption;
const runCapability = capabilityRunner({ packs: path.resolve(required.packs), out, engine, browserProfile });
const captureScreenshots = browserProfile ? screenshotCapturer({ out, profile: browserProfile }) : null;
const { retrieval, identity } = retrievalRunner({ unitDirectory: knowledge, out, queries: kit.queries, anchor });
// A refusal from the flow or from Core's contracts is this run's verdict, not a usage error and not a stack
// trace: the reason is printed whole and the exit code says the comparison did not stand.
let result;
try {
  result = await compareDirections({
    packId: required.pack, packsDirectory: path.resolve(required.packs),
    requirementFile: path.resolve(required.requirement), legacyPlanFile: path.resolve(required.plan),
    directions: kit.directions, out, deriveModule,
    legacyPlanBytes: runtimeInputs?.plan ?? null, requirementBytes: runtimeInputs?.requirement ?? null,
    runCapability, runRetrieval: () => retrieval, identities: { [identity.id]: identity.contentDigest },
    knowledgeAnchor: knowledgeIdentity.anchor,
    browserProfile, captureScreenshots,
    setId: kit.setId, recordId: kit.recordId,
    throughDag,
  });
} catch (error) {
  const reason = String(error?.message ?? error).split('\n')[0];
  // A directory left half-written must not read as a passing run: the concept set written before the refusal
  // still says CANDIDATE_DELIVERED about directions that never got a decision. So the refusal is written down
  // next to them, with its reason and the fact that no decision was made.
  const refusal = {
    recorder: 'yondesign.design-flow/v1', capturedAt: new Date().toISOString(),
    conclusion: 'FAIL', blocking: [reason], refusedBeforeDecision: true, out: describeOut(out),
    engine: { requested: engine, fromEvidence: null }, browserProfile: browserProfileOption,
    knowledge: { id: knowledgeIdentity.id, version: knowledgeIdentity.version, contentDigest: knowledgeIdentity.contentDigest, anchor: knowledgeIdentity.anchor },
    writtenBefore: fs.existsSync(out) ? fs.readdirSync(out).sort() : [],
  };
  fs.writeFileSync(path.join(out, 'design-flow.json'), `${JSON.stringify(refusal, null, 2)}\n`);
  if (args.includes('--json')) console.log(JSON.stringify(refusal, null, 2));
  console.error(`设计比较未完成：${reason}`);
  runtime?.complete({exitCode:1,receiptFile:path.join(out,'design-flow.json')});
  process.exit(1);
}
// Anything weaker than the repository anchor is stated in the run's own list of what it did not cover, so a
// reader of the report cannot mistake a self-consistent tree for an authenticated one.
const anchorCaveat = knowledgeIdentity.anchor?.authenticated ? null
  : `方法知识只与${knowledgeIdentity.anchor?.mode ?? '无'}比对（未认证）：${knowledgeIdentity.anchor?.caveat ?? '没有可比对的已提交字节'}`;
// 没进阶段调度就照实写进"本次没覆盖"的清单：缺口留在报告里，而不是靠沉默变成一次看起来正常的运行。
const schedulingCaveat = stageScheduling && stageScheduling.entered === false
  ? `本次运行没有进入既有阶段调度（${stageScheduling.reason}）：${stageScheduling.detail}`
  : null;
// 进了调度 ≠ 执行受策略管着。这条链的能力调用是注入 call（executor.mjs:126 禁止它与 managed 并存），
// 实际执行由 capabilityRunner 裸 spawnSync 完成、不经 runManaged。把这件事具名写进"本次没覆盖"，
// 读报告的人就不会把 policyDigest 读成 enforcement；executablesRegistered 为 null 时表示本层没拿到正文、无从测量。
const enforcementCaveat = policyEnforcement && policyEnforcement.wired === false
  ? `本次阶段执行没有走受管通道（${policyEnforcement.code}）：policyDigest 只是调度登记身份，不构成执行约束；策略正文登记了 ${policyEnforcement.executablesRegistered === null ? '未知（本层只拿到摘要）' : `${policyEnforcement.executablesRegistered} 个执行体`}，但这条链一次也没有经 runManaged 投递`
  : null;
// 进了调度、写了 legacy 回执，都不等于任务／宿主 attempt 已到终态：这条链 taskClosure:false、
// 每格能力 closesTask:false，而 finish() 只 append 事件后关库（既不 releaseAttempt 也不迁任务状态）。
// 终态归外层宿主，用的是既有原语；把这件事写进"本次没覆盖"，回执就不会被读成终态证明。
const closureCaveat = stageScheduling && stageScheduling.terminalState && stageScheduling.terminalState.establishedHere === false
  ? `本次运行没有确立任务／宿主 attempt 的终态（终态归 ${stageScheduling.terminalState.owner}，用 ${stageScheduling.terminalState.realFinishers.join('＋')}）：${stageScheduling.terminalState.reason}；legacy.execution.completed 只是入口回执，不是终态证明`
  : null;
const report = {
  recorder: 'yondesign.design-flow/v1', capturedAt: new Date().toISOString(),
  conclusion: result.blocking.length ? 'FAIL' : 'PASS', blocking: result.blocking,
  engine: result.engine, browserProfile: browserProfileOption, browser: result.browser,
  knowledge: { id: identity.id, version: identity.version, contentDigest: identity.contentDigest, anchor: identity.anchor },
  out: describeOut(out), concepts: result.concepts.map(entry => ({
    conceptId: entry.conceptId, executionMode: entry.concept.executionMode, rejectedBeforeBuild: Boolean(entry.concept.rejected),
    violations: entry.concept.violations ?? [],
    status: entry.concept.status, deliveryEligible: entry.concept.deliveryEligible ?? false,
    gates: entry.verificationGates ?? null, gateProvenance: entry.gateProvenance ?? null,
    manifestSha256: entry.manifestSha256 ?? null, builderRefusal: entry.steps?.find(step => step.stage === 'generate')?.refusal ?? null,
    hypotheses: entry.concept.hypotheses ?? [], steps: entry.steps?.map(step => ({ stage: step.stage, exit: step.exitCode, status: step.status })),
    bindings: entry.bindings ?? null,
  })),
  brief: result.brief, catalogue: result.catalogue, conceptSet: result.conceptSet, pack: result.pack,
  citedCards: result.citedCards,
  chosenConceptId: result.chosenConceptId, decision: result.decision,
  delivered: result.delivered, distinct: result.distinct,
  // 承诺清单的计数要跟着结论走：notCovered 里那句"没人断言的行为"必须能对回同一份数字。
  promises: result.promises ?? null,
  // 阶段调度要么记清进了哪一次调度（runIdBase＋真实策略摘要），要么记清为什么没进——
  // "没进"是缺口不是通过，所以它同时进 notCovered，读报告的人不会把直调链读成已调度。
  stageScheduling,
  notCovered: [...result.notCovered, ...[anchorCaveat, schedulingCaveat, enforcementCaveat, closureCaveat].filter(Boolean)],
};
fs.writeFileSync(path.join(out, 'design-flow.json'), `${JSON.stringify(report, null, 2)}\n`);
// The exit code follows the computed verdict: a flow that always exits 0 would make `blocking` decoration.
process.exitCode = report.blocking.length ? 1 : 0;
runtime?.complete({exitCode:process.exitCode,receiptFile:path.join(out,'design-flow.json')});
if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
else {
  for (const concept of report.concepts) {
    console.log(`${concept.conceptId}\t${concept.executionMode}\t${concept.status}\t${Object.entries(concept.gates ?? {}).map(([name, gate]) => `${name}:${gate.status}`).join(' ') || '未构建'}`);
  }
  console.log(`结论 ${report.conclusion} · 交付 ${report.delivered} 个方向（${report.distinct} 种摘要）· 证据 ${out}`);
}
