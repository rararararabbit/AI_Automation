// 5.4 就绪领取的生产侧装配：三类条件的读取器住在生产模块，取的都是已经存在的可信配置——
// 盘上的 Pack manifest（registry.loadPack 实测内容摘要）、manifest.requires.programs 的宿主实查、
// RunStore 登记的 TaskSpec 与已提交产物——不是测试夹具，也不是调用方递进来的布尔或自述对象。
// 装配按 (RunStore, projectId/taskId/revision) 作用域交给 coordinator；取不到可核来源的那一类
// 明确报"没有可实现的权威来源"（认领因此阻断），不写成 READY，也不静默放行。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { declaredPrograms, discoverPacks, findPack, loadPack } from '../registry.mjs';
import {
  FENCE_READINESS, READINESS_KINDS, READINESS_FACT_SCHEMA,
  attachClaimReadiness, claimReadinessAuthority, claimDependencyVersion, evaluateClaimReadiness, recordClaimReadinessFact,
} from './coordinator.mjs';
import { StoreFailure } from './store.mjs';

const DIGEST = /^[0-9a-f]{64}$/;

function refusal(kind, reason) {
  return { [kind]: () => ({ noAuthority: true, reason }) };
}

// Pack 描述只有能从盘上复核时才算权威：重读 manifest、重算内容摘要，并和声明值逐字比。
// 非摘要形态的声明值（例如夹具自造的字符串）不参与比对，只在 source 里点名为"非声明摘要"。
export function verifyPackForReadiness(pack, { packsRoot = null } = {}) {
  if (!pack || typeof pack !== 'object' || typeof pack.dir !== 'string' || !pack.manifest?.id || !pack.manifest?.version) {
    throw new StoreFailure(FENCE_READINESS.AUTHORITY, `Pack 描述不足以复核（要 dir＋manifest.id＋manifest.version），收到 ${pack ? JSON.stringify({ dir: pack.dir, id: pack.manifest?.id ?? null }) : 'null'}`);
  }
  if (!fs.existsSync(pack.dir)) throw new StoreFailure(FENCE_READINESS.AUTHORITY, `Pack 目录不在盘上：${pack.dir}`);
  const dir = fs.realpathSync(pack.dir);
  if (packsRoot) {
    const root = fs.realpathSync(packsRoot);
    if (dir !== root && !dir.startsWith(root + path.sep)) {
      throw new StoreFailure(FENCE_READINESS.AUTHORITY, `Pack 目录 ${dir} 越出受信 packs 根 ${root}：不接受从别处捡来的 Pack`, { dir, root });
    }
    const located = findPack(discoverPacks(root), pack.manifest.id);
    if (fs.realpathSync(located.dir) !== dir) {
      throw new StoreFailure(FENCE_READINESS.AUTHORITY, `同一个 pack id 在 ${root} 下解析到 ${located.dir}，与声明的 ${dir} 不是同一份`, { declared: dir, located: located.dir });
    }
  }
  const loaded = loadPack(dir);
  if (loaded.manifest.id !== pack.manifest.id || loaded.manifest.version !== pack.manifest.version) {
    throw new StoreFailure(FENCE_READINESS.AUTHORITY, `盘上 manifest 与声明身份不符：盘 ${loaded.manifest.id}@${loaded.manifest.version}／声明 ${pack.manifest.id}@${pack.manifest.version}`, { declared: pack.manifest, observed: loaded.manifest });
  }
  if (!DIGEST.test(String(loaded.contentDigest))) {
    throw new StoreFailure(FENCE_READINESS.AUTHORITY, `盘上实测内容摘要不是 64 位十六进制：${String(loaded.contentDigest).slice(0, 20)}…`);
  }
  if (typeof pack.contentDigest === 'string' && DIGEST.test(pack.contentDigest) && pack.contentDigest !== loaded.contentDigest) {
    throw new StoreFailure(FENCE_READINESS.AUTHORITY, `Pack 摘要漂移：声明 ${pack.contentDigest.slice(0, 12)}…，盘上实测 ${loaded.contentDigest.slice(0, 12)}…`, { declared: pack.contentDigest, observed: loaded.contentDigest });
  }
  return loaded;
}

const programPresent = program => program === 'node'
  ? fs.existsSync(process.execPath)
  : (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).some(dir => fs.existsSync(path.join(dir, program)));

// 依赖这一类的权威来源是 RunStore 自己的两份登记：这一档修订声明的 inputs，和已提交（COMMITTED）的产物行。
// 三种情形分开说，不折成同一个"依赖不满足"：
// · 库里没有这一档修订的规格登记＝没有可实现的来源，明确阻断（不按"应该没有依赖"交出写权）；
// · 规格里没有 inputs 这个键＝这条任务不声明依赖，空集天然成立（source 里点明是空集成立，不是已核交付）；
// · 显式声明了 inputs（含空数组）却没有对应已提交产物＝条件不成立，逐条点名 inputId。
export function buildTaskDependencyReader(store) {
  return context => {
    const source = 'RunStore revisions.task_spec_json 声明的 inputs ↔ artifact_refs COMMITTED';
    const registered = store.db.prepare('SELECT task_spec_json FROM revisions WHERE project_id = ? AND task_id = ? AND revision = ?')
      .get(context.projectId, context.taskId, context.revision);
    if (!registered) {
      return { noAuthority: true, reason: `库里没有 ${context.projectId}/${context.taskId}@${context.revision} 的规格登记：没有可实现的依赖权威来源，拒绝按"应该没有依赖"交出写权` };
    }
    const spec = JSON.parse(registered.task_spec_json);
    if (!Object.prototype.hasOwnProperty.call(spec, 'inputs')) {
      return { available: true, source: 'RunStore revisions.task_spec_json：这一档修订没有声明 inputs（空依赖集天然成立，不是"已核过交付"）', detail: null };
    }
    const declared = (spec.inputs ?? []).map(input => ({ inputId: input.inputId, sourceRef: input.sourceRef }));
    if (declared.length === 0) {
      return { available: false, source, detail: '登记的 TaskSpec 显式声明了空 inputs：TaskSpec 合同本身不接受空输入，既不能当"依赖已满足"，也不能当"没有依赖"放行' };
    }
    const delivered = store.db.prepare(`SELECT r.logical_path FROM artifact_refs r
      JOIN stage_attempts a ON a.attempt_id = r.attempt_id
      WHERE r.intent = 'COMMITTED' AND a.project_id = ? AND a.task_id = ? AND a.revision = ? AND r.attempt_id <> ?`).all(
        context.projectId, context.taskId, context.revision, context.attemptId).map(row => row.logical_path);
    const missing = declared.filter(input => !delivered.includes(input.sourceRef)).map(input => input.inputId);
    return { available: missing.length === 0, source, detail: missing.length ? `声明的输入没有对应的已提交上游产物：${missing.join('、')}（本主体已交付 ${delivered.length} 份）` : null };
  };
}

// 能力与资源两类都在"每次认领当场重读盘上 manifest"：装配时读一次然后把快照用到天荒地老，
// 就等于允许领取前发生的真实变更（换 Pack、删 capability）不被发现。
// 盘上身份与装配绑定不一致时按"没有可实现的来源"阻断——那已经不是装配时核的那份 Pack 了。
function reloadPack(packRef) {
  const loaded = loadPack(packRef.dir);
  if (loaded.manifest.id !== packRef.packId || loaded.manifest.version !== packRef.packVersion) {
    const error = new Error(`盘上 Pack 身份与装配时的绑定不符：现 ${loaded.manifest.id}@${loaded.manifest.version}／绑定 ${packRef.packId}@${packRef.packVersion}`);
    error.code = 'PACK_REFUSED_UNNAMED';
    throw error;
  }
  return loaded;
}

export function buildPackCapabilityReader(packRef) {
  return context => {
    const loaded = reloadPack(packRef);
    const source = `loadPack(${loaded.dir})@${loaded.contentDigest.slice(0, 12)} 的 manifest.capabilities`;
    // 认领要跑的是哪一档能力由认领自己带（worker 的 job.capability／executeAttempt 的 capability）；
    // 没带就退回 attempt 的 stage——两者都没有时算"没得核"，不写 READY。
    const wanted = context.capability ?? context.stage;
    if (typeof wanted !== 'string' || !wanted) return { noAuthority: true, reason: '认领既没带 capability 也没有可核的 stage：不知道要核哪一档能力，就不算核过' };
    const declared = Object.keys(loaded.manifest.capabilities ?? {});
    return { available: declared.includes(wanted), source, detail: declared.includes(wanted) ? null : `Pack ${loaded.manifest.id} 的盘上 manifest 未声明 capability '${wanted}'（已声明：${declared.join('、') || '（无）'}）` };
  };
}

export function buildResourceReader(packRef) {
  return () => {
    const loaded = reloadPack(packRef);
    const programs = [...declaredPrograms(loaded)];
    const source = `manifest.requires.programs（registry.declaredPrograms）＝${JSON.stringify(programs)}＋宿主 PATH／execPath 实查`;
    if (programs.length === 0) return { available: false, source, detail: `Pack ${loaded.manifest.id} 的 requires.programs 是空的：没有可核的资源声明` };
    const absent = programs.filter(program => !programPresent(program));
    return { available: absent.length === 0, source, detail: absent.length ? `声明的程序在宿主上查不到：${absent.join('、')}` : null };
  };
}

// 入口装配：复核 Pack → 造三类读取器 → 按作用域挂到这座库这一次主体上。
// Pack 复核不过（夹具自造的描述、目录越根、摘要漂移）时，装配一份"每类都没有权威来源"的读取器：
// 认领因此落在 FENCE_CLAIM_AUTHORITY_MISSING，不交写权，也不冒充已核。
export function assembleClaimReadiness(store, { scope, pack, packsRoot = null }) {
  let loaded = null;
  let refusalReason = null;
  try {
    loaded = verifyPackForReadiness(pack, { packsRoot });
  } catch (error) {
    // 复核失败就是"这一类没有可实现的权威来源"：把它变成认领期的具名阻断，
    // 而不是让入口带着一个没核过的 Pack 继续跑，也不是让它冒一份别的错误码。
    refusalReason = `Pack 无法从受信配置复核（${error?.code ?? error?.name ?? 'Error'}）：${String(error?.message ?? error).split('\n')[0]}`;
  }
  const binding = loaded
    ? { packId: loaded.manifest.id, packVersion: loaded.manifest.version, packContentDigest: loaded.contentDigest, packDir: loaded.dir, packRefused: false }
    : { packId: pack?.manifest?.id ?? null, packVersion: pack?.manifest?.version ?? null, packContentDigest: null, packDir: pack?.dir ?? null, packRefused: true, refusalReason };
  const authority = loaded
    ? {
      taskDependencies: buildTaskDependencyReader(store),
      packCapability: buildPackCapabilityReader({ dir: loaded.dir, packId: loaded.manifest.id, packVersion: loaded.manifest.version }),
      resources: buildResourceReader({ dir: loaded.dir, packId: loaded.manifest.id, packVersion: loaded.manifest.version }),
    }
    : Object.assign({}, ...READINESS_KINDS.map(kind => refusal(kind, refusalReason)));
  return { authority, binding, scope };
}

export function attachEntryClaimReadiness(store, { scope, pack, packsRoot = null, replace = false }) {
  const { authority, binding } = assembleClaimReadiness(store, { scope, pack, packsRoot });
  const state = attachClaimReadiness(store, scope, authority, binding, { replace });
  return { ...state, binding };
}

// 4.3 的分工：这一函数是"事务外的探测"——装载 Pack（哈希整个目录）、在宿主上逐个查程序、读库里的依赖登记，
// 都在这里做完，然后形成一份带主体／修订／代次／Pack 绑定／依赖版本／检查版本的事实。
// claimAttempt 在写事务里只核这份事实与当前库状态有没有漂移（纯 SQL，一次盘读都没有），核过才交写权；
// 事实被消费一次就作废，所以旧探测结果永远不等于实时 READY。
export function probeClaimReadiness(store, { scope, attemptId, capability, pack = null, packsRoot = null, checkVersion = 1 }) {
  if (!store?.db) throw new StoreFailure(FENCE_READINESS.AUTHORITY, '探测必须对着已打开的 RunStore：没有库就没有可核的主体');
  if (pack !== null) attachEntryClaimReadiness(store, { scope, pack, packsRoot, replace: true });
  const target = { projectId: scope.projectId, taskId: scope.taskId, revision: scope.revision };
  const evaluated = evaluateClaimReadiness(store, { ...target, attemptId, capability, stage: capability });
  const subject = store.db.prepare(`SELECT a.epoch AS epoch, a.state AS attemptState, t.current_revision AS currentRevision
    FROM stage_attempts a JOIN tasks t ON t.task_id = a.task_id AND t.project_id = a.project_id
    WHERE a.attempt_id = ? AND a.project_id = ? AND a.task_id = ? AND a.revision = ?`).get(attemptId, target.projectId, target.taskId, target.revision);
  if (!subject) throw new StoreFailure(FENCE_READINESS.AUTHORITY, `探测找不到 ${attemptId}（${target.projectId}/${target.taskId}@${target.revision}）：没有真实 attempt 就没有可核的事实`);
  const attached = claimReadinessAuthority(store, target);
  // 这一档作用域根本没装来源：不产生事实（没有可核的东西就不留"看起来已核过"的痕迹），
  // 认领因此落到 NOT_ENFORCED —— 与"装了来源但还没探测"（FACT_MISSING，阻断）是两回事。
  if (evaluated.verdict === 'NOT_ENFORCED') {
    return { recorded: false, factId: null, verdict: 'NOT_ENFORCED', scope: target, checks: evaluated.checks, reason: evaluated.note ?? null };
  }
  const fact = {
    schema: READINESS_FACT_SCHEMA,
    factId: `crf-${crypto.randomBytes(6).toString('hex')}`,
    checkVersion: `probe@${checkVersion}`,
    scope: target, attemptId, capability: capability ?? null,
    subject: { epoch: subject.epoch, currentRevision: subject.currentRevision, attemptState: subject.attemptState },
    dependencyVersion: claimDependencyVersion(store, { ...target, attemptId }),
    packBinding: attached.binding ?? { packId: null, packVersion: null, packContentDigest: null, packDir: null, packRefused: true },
    probedAt: new Date().toISOString(),
    verdict: evaluated.verdict, checks: evaluated.checks, missing: evaluated.missing ?? [], blocked: evaluated.blocked ?? [],
    authorityAttachmentId: attached.attachmentId ?? null,
  };
  const recorded = recordClaimReadinessFact(store, fact);
  return { ...recorded, fact, checks: evaluated.checks, blocked: fact.blocked, missing: fact.missing };
}
