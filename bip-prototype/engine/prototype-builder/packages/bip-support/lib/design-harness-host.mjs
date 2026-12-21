import { runManagedGenerateFromHost, assertManagedGenerateBundle } from './design-workflow-stages.mjs';
import path from 'node:path';
import {createLegacyEntryBinding,inspectLegacyEntry,inspectLegacyPublication} from './legacy-entry-runtime.mjs';
import { fileURLToPath } from 'node:url';
import { assertDataRootOutsideDistribution, distributionTrees } from '../../core/src/task-runtime/store.mjs';
import { createReviewStore } from '../../core/src/workflow/review-store.mjs';
import { startWorkbenchServer } from '../../core/src/workbench/server.mjs';
import { createMemoryProjector } from './memory-projector.mjs';
import { createMemoryPort } from './memory-port.mjs';
import { synchronizeMemory } from './memory-runtime.mjs';
import { createMemoryRetrievalSource, MemorySourceFailure } from './memory-retrieval-source.mjs';
import { createPreviewInstanceStore } from '../../core/src/preview/instance-store.mjs';
import { createPreviewRetention } from '../../core/src/preview/retention.mjs';
import { createPreviewGateway } from '../../core/src/preview/gateway.mjs';
import { createPreviewEffect, createPublishedEntryResolver } from '../../core/src/workbench/preview-effect.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fail = message => { throw Object.assign(new Error(message), { code: 'AUTHORIZATION_REQUIRED' }); };

// 应用启动时装配；authority来自宿主代码，不从请求正文或资料文件构造。
export function createDesignHarnessHost({ store, projectId, memoryRoot, authority, sources, actions, manifestFor, memoryRequirement, previewAssembly = null, managedAssembly = null }) {
  if (!store?.db || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,120}$/.test(projectId ?? '')
    || !store.db.prepare('SELECT 1 FROM projects WHERE project_id=?').get(projectId)) fail('需要真实RunStore中已登记的项目');
  if (!authority?.subject?.kind || !authority.subject.id || typeof authority.grantFor !== 'function'
    || typeof authority.grantById !== 'function' || typeof authority.sourceRecordFor !== 'function') fail('缺少可信宿主主体或授权提供器');
  assertDataRootOutsideDistribution({ file: path.join(memoryRoot, 'projection.json'), protectedRoots: distributionTrees(root) });
  const subject = Object.freeze({ kind: authority.subject.kind, id: authority.subject.id });
  const sameSubject = candidate => candidate?.kind === subject.kind && candidate?.id === subject.id;
  const boundAuthority = { ...authority, subject,
    grantFor: request => request.candidateScope?.projectId === projectId && sameSubject(request.subject) ? authority.grantFor(request) : null,
    sourceRecordFor: reference => authority.sourceRecordFor(reference),
  };
  const projector = createMemoryProjector({ store, memoryRoot, projectId });
  const memory = createMemoryPort({ projector });
  const review = createReviewStore({ store, memoryPort: memory,
    grantFor: id => {
      const grant = authority.grantById(id);
      return grant?.candidateScope?.projectId === projectId && sameSubject(grant.subject) ? grant : null;
    },
    issuerRegistry: authority.issuers, resolveSourceRef: boundAuthority.sourceRecordFor,
    manifestFor: identity => identity.projectId === projectId && typeof manifestFor === 'function' ? manifestFor(identity) : null,
  });
  // 可信 required-memory 水位策略：只来自宿主配置（可信代码），调用方 payload 无法降低或关闭。
  //   required:false（默认）——memory 可选：SDK 自动路径对操作性滞后宽容，取已验证前缀；不可用只降级不加 memory 源，本地检索不受影响。
  //   required:true ——memory 是可信硬需求：水位阈值取宿主配置的固定 requiredThroughSeq；未配置时锚在"本次调用边界"的
  //     项目事件头（memory.status().taskSeq）——任务操作会推进事件序列，所以阈值来自可信边界，而不是把任何滞后一律硬失败。
  //     滞后/不完整/不可读/跨项目一律具名拒，不经 catch-all 回退：静默丢掉 required memory 等于把硬需求说成可选。
  //     真实 SDK 消费路径（serve → createTaskContextConsumer 读 contextRetrieval.sources）直接抛出该具名错误。
  const requiredMemory = (() => {
    const config = memoryRequirement ?? {};
    if (config.required === undefined || config.required === false) return { required: false, requiredThroughSeq: null };
    if (config.required !== true) fail('memoryRequirement.required 必须是布尔值（可信宿主配置）');
    if (config.requiredThroughSeq !== undefined
      && (!Number.isInteger(config.requiredThroughSeq) || config.requiredThroughSeq < 0)) {
      fail('memoryRequirement.requiredThroughSeq 必须是非负整数（可信宿主配置）');
    }
    return { required: true, requiredThroughSeq: config.requiredThroughSeq ?? null };
  })();
  // 可信边界：宿主配置固定值优先；否则取本次调用边界（sources 读取/显式读取发生时）的项目事件头。
  const requiredBoundary = () => requiredMemory.requiredThroughSeq ?? memory.status().taskSeq;
  // 19.3b（WB-PREVIEW-PRODUCTION-HOST）：预览运行面按任务装配，且只认可信宿主给出的三项能力——
  //   verifyIssued(handle)  → 实例签发快照（证明这个 handle 是本 app 签发的那一个，不是任意对象/克隆）；
  //   verifyOwnership(...)  → 拥有权质询的 HMAC 校验（instanceId＋port 是公开信息，重探必须靠它）；
  //   startInstance(...)    → 真实启动候选实例并返回所有权 handle（retention 只认这条回调返回的东西）。
  // 三者只能来自宿主应用代码：既不从请求正文推断，也不在本文件里现场拼一个"看起来像"的校验器——
  // 那样等于让调用方自带拥有权依据。缺装配时 taskHost 依旧存在（同一主体、同一载荷闸门），但没有 previewEffect：
  // 命令层会以 PREVIEW_EFFECT_NOT_ASSEMBLED 具名拒，而不是提供一个会返回 200 的假按钮。
  if (previewAssembly !== null && (typeof previewAssembly?.verifyIssued !== 'function'
    || typeof previewAssembly?.verifyOwnership !== 'function' || typeof previewAssembly?.startInstance !== 'function')) {
    fail('预览装配必须同时给出可信的 verifyIssued／verifyOwnership／startInstance：缺一项就不提供预览命令');
  }
  // Only host configuration can supply execution authority; call options cannot replace it.
  if (managedAssembly !== null) {
    const bundle = assertManagedGenerateBundle(managedAssembly);
    if (!bundle.ok) fail(`受管装配不完整：${bundle.missing.join('；')}`);
  }
  const previewRuntimes = new Map();
  const previewRuntimeFor = taskId => {
    if (!previewAssembly) return null;
    if (typeof taskId !== 'string' || !taskId.trim()) return null;
    if (previewRuntimes.has(taskId)) return previewRuntimes.get(taskId);
    const previewInstances = createPreviewInstanceStore({ verifyIssued: previewAssembly.verifyIssued, verifyOwnership: previewAssembly.verifyOwnership });
    // budget 可选；候选实例各有自己的候选身份（candidate），一个任务一个 manager（retention 首启后便绑死 project/task）。
    const retention = createPreviewRetention({ startInstance: previewAssembly.startInstance, previewInstances, budget: previewAssembly.budget });
    // 稳定入口的解析器：受授权持久指针驱动的那一个（WB-PREVIEW-BOUNDARY-REPAIR／R2）。
    // 以前直接复用 retention.resolveCandidateForGateway（它按 retention 自己的 current/previous 槽位答），
    // 而 retention.start 会把刚起的实例放进 CURRENT 槽位——于是"把候选起来并登记"这个宿主应用动作，
    // 不等任何推广决定就把已发布入口换了。retention 内部那份既有语义不动（其它调用方不受影响），
    // 宿主对外发货的这一条只认"经批准落库的持久指针 ＋ 此刻仍健康且归本进程所有的实例"：
    // 解析链＝ preview_instances(CURRENT) ⇄ preview_promotions 账本 ⇄ COMMITTED 产物 ⇄ 登记实例 ⇄ 拥有权健康写入。
    const publishedResolver = createPublishedEntryResolver({ store, retention, projectId, taskId });
    const runtime = {
      retention, previewInstances, publishedResolver,
      createGateway: ({ host = '127.0.0.1', port = 0 } = {}) => createPreviewGateway({
        project: projectId, task: taskId, host, port, resolveCurrentCandidate: publishedResolver,
      }),
    };
    previewRuntimes.set(taskId, runtime);
    return runtime;
  };
  const previewEffect = previewAssembly ? createPreviewEffect({ store, verifyLandingPage: previewAssembly.verifyLandingPage, runtimeFor: ({ taskId }) => previewRuntimeFor(taskId) }) : null;
  // 任务命令主体同样只认本宿主的 bound authority：grant 必须属本项目且属本会话主体。
  const taskGrantFor = grantId => {
    const grant = authority.grantById(grantId);
    return grant?.candidateScope?.projectId === projectId && sameSubject(grant.subject) ? grant : null;
  };
  // 真实 SDK 消费路径：serve → createTaskContextConsumer 读 contextRetrieval.sources 自建受控检索。
  const contextSources = () => {
    if (requiredMemory.required) {
      // 必需：按可信边界水位取 memory 源；执行点是 requireThroughSeq 门禁（behind/缺口/逐代核对三层），
      // head 新鲜度由边界选择表达（动态边界=当前事件头即严格；固定边界=配置容忍边界外的未投影事件）。
      const mem = createMemoryRetrievalSource({ port: memory, projectId, requiredThroughSeq: requiredBoundary(), maxLag: Number.POSITIVE_INFINITY });
      if (!mem.connected || !mem.source) {
        throw new MemorySourceFailure('可信宿主声明 memory 为必需来源，但 memory 源未连接：不静默降级为本地检索', 'REQUIRED_MEMORY_UNCONNECTED');
      }
      return [...sources, mem.source];
    }
    // 可选：SDK 自动路径取"已验证前缀"，对操作性滞后宽容；陈旧由 TaskSpec 固定的 contextManifestSha256
    // 在 createTaskContextConsumer 处把关；不可用只降级不加 memory 源，不影响本地检索。
    let extra = [];
    try {
      const mem = createMemoryRetrievalSource({ port: memory, projectId, maxLag: Number.POSITIVE_INFINITY });
      if (mem.connected && mem.source) extra = [mem.source];
    } catch { /* memory 不可用：不加 memory 源，本地检索不受影响 */ }
    return [...sources, ...extra];
  };
  const sdkHost = Object.freeze({ profile: 'protected', authority: boundAuthority, actions: Object.freeze({ ...actions }),
    contextRetrieval: { get sources() { return contextSources(); }, store, requiredUse: 'RESEARCH' } });
  return Object.freeze({ projectId, subject, sdkHost,
    managedGenerate: options => {
      if (!managedAssembly) return { ok: false, stage: 'assembly', code: 'MANAGED_GENERATE_NOT_ASSEMBLED', dispatched: false, spawned: false, reason: '可信宿主未装配受管策略/执行体/资格，不从调用正文取得权限' };
      return runManagedGenerateFromHost({ ...options, store, projectId,
        policy: managedAssembly.policy, executableId: managedAssembly.executableId, lane: managedAssembly.lane ?? 'node',
        runProbe: managedAssembly.runProbe ?? null, qualification: managedAssembly.qualification ?? null,
        env: managedAssembly.env ?? null,
      });
    },
    inspectLegacyPublication: options => inspectLegacyPublication({ ...options, store, projectId, subject }),
    inspectLegacyEntry: options => inspectLegacyEntry({ ...options, store, projectId, subject }),
    bindLegacyEntry: options => createLegacyEntryBinding({ ...options, store, projectId, subject }),
    // 真实记忆端口透出 requireThroughSeq：预览推广门禁用的就是它——端口钉在项目/projector 上，
    // 调用方只能抬高水位阈值不能降低（沿既有可信边界语义），不能拿任意数字冒充水位。
    memory: Object.freeze({ status: memory.status, read: memory.readRecords,
      requireThroughSeq: memory.requireThroughSeq, sync: () => synchronizeMemory({ projector, port: memory, storeFile: store.file }) }),
    // 受控读取入口：把本宿主现有同项目 MemoryPort 的已验证片段/水位/provenance 经来源桥转成检索 source。
    // 可信字段 port/projectId 钉在末尾（...options 之后）：调用方无法用 options 覆盖宿主的可信 port/项目。
    // required 策略同样钉死：调用方只能抬高水位（阈值取较大值），不能降低；水位由 requireThroughSeq 门禁执行。
    memoryRetrievalSource: (options = {}) => {
      if (!requiredMemory.required) return createMemoryRetrievalSource({ ...options, port: memory, projectId });
      const callerSeq = Number.isInteger(options.requiredThroughSeq) ? options.requiredThroughSeq : 0;
      return createMemoryRetrievalSource({ ...options, requiredThroughSeq: Math.max(callerSeq, requiredBoundary()), maxLag: Number.POSITIVE_INFINITY, port: memory, projectId });
    },
    startWorkbench: options => {
      const reviewWrite = review ? {
        review: (record, matrixEventSeq) => review.recordReview(record, matrixEventSeq),
        acceptance: (record, matrixEventSeq) => review.recordAcceptance(record, matrixEventSeq),
      } : null;
      return startWorkbenchServer(store, {
        ...options, projectId,
        reviewHost: { subject, service: review },
        // 19.3b：同一 bound authority／同一 projectId／同一会话主体下的任务命令一侧。
        // options 里即便带了 taskHost 也盖不掉：可信字段钉在末尾——宿主外侧的说法不能替换宿主自己的主体与 store。
        // WB-REVIEW-COMMAND-ENVELOPE：review／accept 的领域写同样只认可信宿主装配的那一个（正在服务本页面评审的
        // ReviewStore），与 previewEffect 同法——命令层拿不到它就 REVIEW_WRITE_NOT_ASSEMBLED 具名拒，而不是自造 service。
        // 预览运行面需要真实记忆端口做"可选可信记忆依赖门"：previewAssembly.expectedFor（可信宿主声明）
        // 给出本预览是否依赖记忆水位，门禁在此端口上逐代核对（钉在项目/projector，不能数值伪造）。
        taskHost: { subject, service: { projectId, store, grantFor: taskGrantFor, issuerRegistry: authority.issuers, resolveSourceRef: boundAuthority.sourceRecordFor, previewEffect, previewExpectedFor: previewAssembly?.expectedFor, memory: memory ? { requireThroughSeq: memory.requireThroughSeq, status: memory.status } : null, reviewWrite } },
      });
    },
    // 预览运行面的受控出口：宿主应用可以为某个任务取得保活/登记对象与稳定入口网关。
    preview: previewAssembly ? Object.freeze({
      runtimeFor: taskId => previewRuntimeFor(taskId),
      compensate: claimId => previewEffect.compensate(claimId),
      createGateway: async (taskId, options = {}) => {
        const runtime = previewRuntimeFor(taskId);
        if (!runtime) throw new Error(`任务 ${taskId} 没有预览运行时装配`);
        return runtime.createGateway(options);
      },
      close: async () => {
        let closed = 0;
        for (const runtime of previewRuntimes.values()) closed += (await runtime.retention.close()).closed;
        return { closed };
      },
    }) : null,
  });
}
