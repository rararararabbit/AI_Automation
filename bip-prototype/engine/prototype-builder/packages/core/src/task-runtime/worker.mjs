// 5.5：可被协调器拉起／中断的 worker 子进程入口。
// 启动即写控制文件（pid、进程组、ps 报的启动时间、认领到的代次），协调器只按这份身份终止进程；
// 取消只有一个持有者写终态：worker 只登记"收到了取消"，实际结局由执行器在它自己那一代次里写，
// 避免两处各写一次把同一个 attempt 的状态说成两样。
// 5.4 就绪领取在本入口认领之前装配（claim-readiness.mjs）：拿不到可核来源就没有写权，也就没有执行。
// 用法：node packages/core/src/task-runtime/worker.mjs --job <job.json> --control <control.json>
import fs from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { openStore, currentRevisionOf } from './store.mjs';
import { claimAttempt, heartbeat, processIdentity } from './coordinator.mjs';
import { probeClaimReadiness } from './claim-readiness.mjs';
import { emit } from './events.mjs';
import { runThroughBroker } from './broker.mjs';

const args = process.argv.slice(2);
const option = name => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : null;
};
const jobFile = option('job');
const controlFile = option('control');

if (!jobFile || !controlFile) {
  console.error('用法：node packages/core/src/task-runtime/worker.mjs --job <job.json> --control <control.json>');
  process.exitCode = 2;
} else {
  process.exitCode = await runJob(JSON.parse(fs.readFileSync(jobFile, 'utf8')), controlFile);
}

async function runJob(job, controlFile) {
  const writeControl = row => fs.writeFileSync(controlFile, `${JSON.stringify(row, null, 2)}\n`);
  const store = openStore({ file: job.storeFile });
  const identity = processIdentity(process.pid);
  if (!identity || !identity.startedAt) {
    console.error(`拿不到本次 worker 的启动身份（pid ${process.pid}）：不受控的执行不认领 attempt，也不留下"以后按 PID 处理"的把柄`);
    return 3;
  }
  const managedProcess = { pid: process.pid, pgid: process.pid, startedAt: identity.startedAt, state: identity.state, argv: process.argv.slice(1), controlFile };
  const base = { pid: process.pid, pgid: process.pid, startedAt: identity.startedAt, attemptId: job.attemptId, capability: job.capability };
  writeControl({ ...base, state: 'starting' });
  // 认领之前在事务外探测：装载 Pack（哈希目录）、宿主程序实查、库里的依赖登记都做完后形成一份事实；
  // 认领的写事务里只核这份事实与当前库状态有没有漂移（4.3：文件 I/O 与 Pack 调用不占写事务）。
  // 作用域只有这座库里这一条 task/revision；事实一次一用，隔了一代再来复用会被具名拒。
  // 探测本身失败（作用域不合法、库没打开等）也走同一条具名拒绝路径：入口不许留一个"没写控制件就死了"的子进程。
  const scope = { projectId: job.projectId, taskId: job.taskId, revision: job.revision };
  let claimed = null;
  let probed = null;
  try {
    probed = probeClaimReadiness(store, { scope, attemptId: job.attemptId, capability: job.capability, pack: job.pack, packsRoot: job.packsRoot ?? null });
    // 认领一次，贯穿整条链：执行器拿到的是这一代，控制文件报的也是这一代。
    // expectedRevision 由 worker 自己从库里读，缺它就不认领——不拿"应该会过"当写权。
    claimed = claimAttempt(store, {
      attemptId: job.attemptId, worker: job.worker, projectId: job.projectId, taskId: job.taskId, revision: job.revision,
      expectedRevision: job.expectedRevision ?? currentRevisionOf(store, { projectId: job.projectId, taskId: job.taskId }),
      expectedEpoch: job.expectedEpoch ?? null, outputRoot: job.artifactRoot ?? null, managedProcess, revocation: job.revocation ?? null, capability: job.capability,
    });
  } catch (error) {
    const refusedByReadiness = String(error?.code ?? '').startsWith('FENCE_CLAIM_');
    if (!refusedByReadiness) throw error;
    // 就绪领取被拒：不认领、不执行、不改任务状态，只把拒因原样留给协调器读；退出码与"执行失败"分开。
    writeControl({
      ...base, state: 'claim-refused', code: error.code, reason: String(error.message).split('\n')[0],
      blocked: error.details?.blocked ?? null, missingAuthority: error.details?.missing ?? null,
      readinessFact: error.details?.factId ?? probed?.factId ?? null, readinessPack: probed?.fact?.packBinding?.packId ?? null,
    });
    console.error(`就绪领取被拒（${error.code}）：${String(error.message).split('\n')[0]}`);
    store.close();
    return 5;
  }
  writeControl({
    ...base, state: 'claimed', epoch: claimed.epoch, outputRoot: claimed.outputRoot,
    readiness: claimed.readiness, readinessFact: claimed.readinessFact,
    readinessPack: probed.fact.packBinding.packId ?? null, readinessPackDigest: probed.fact.packBinding.packContentDigest ?? null,
  });
  fs.mkdirSync(claimed.outputRoot, { recursive: true });
  const controller = new AbortController();
  let cancelled = false;
  let heartbeatTick = 0;
  const onSignal = signal => {
    cancelled = true;
    controller.abort();
    try {
      emit(store, { attemptId: job.attemptId, kind: 'cancel.requested', payload: { pid: process.pid, signal, epoch: claimed.epoch, worker: job.worker } });
    } catch (error) {
      console.error(`取消登记失败：${String(error.message ?? error).split('\n')[0]}`);
    }
    // 兜底退出：调用迟迟不回报也要停手；留足时间让执行器的取消分支把事实落库。
    setTimeout(() => process.exit(1), 4000).unref();
  };
  process.on('SIGTERM', () => onSignal('SIGTERM'));
  process.on('SIGINT', () => onSignal('SIGINT'));
  const timer = job.heartbeatIntervalMs ? setInterval(() => {
    try { heartbeat(store, { attemptId: job.attemptId, worker: job.worker, epoch: claimed.epoch }); heartbeatTick += 1; }
    catch (error) { console.error(`心跳被拒，停止续租：${String(error.message ?? error).split('\n')[0]}`); clearInterval(timer); }
  }, job.heartbeatIntervalMs) : null;
  if (timer) timer.unref();
  const handler = await import(pathToFileURL(job.handler).href);
  let outcome = null;
  let failure = null;
  try {
    outcome = await runThroughBroker(store, {
      entry: job.entry ?? 'internal',
      projectId: job.projectId,
      taskId: job.taskId,
      revision: job.revision,
      attemptId: job.attemptId,
      worker: job.worker,
      capability: job.capability,
      pack: job.pack,
      packsRoot: job.packsRoot ?? null,
      request: job.request,
      evidenceDir: job.evidenceDir,
      artifactRoot: job.artifactRoot,
      sourceDigest: job.sourceDigest,
      candidateId: job.candidateId,
      policyDigest: job.policyDigest,
      fingerprintSpec: job.fingerprintSpec ?? {},
      notApplicable: job.notApplicable ?? [],
      claim: { worker: job.worker, epoch: claimed.epoch },
      call: handler.call,
      cancel: controller.signal,
      maxRounds: job.maxRounds ?? 1,
    });
  } catch (error) {
    failure = error;
  } finally {
    if (timer) clearInterval(timer);
  }
  writeControl({
    ...base,
    state: 'settled',
    epoch: claimed.epoch,
    heartbeatTicks: heartbeatTick,
    readiness: claimed.readiness,
    readinessFact: claimed.readinessFact,
    readinessPack: probed.fact.packBinding.packId ?? null,
    readinessPackDigest: probed.fact.packBinding.packContentDigest ?? null,
    resultStatus: outcome?.status ?? null,
    code: outcome?.code ?? null,
    cancelled,
    error: failure ? String(failure.message ?? failure).split('\n')[0] : null,
  });
  store.close();
  if (failure) console.error(String(failure.stack ?? failure.message ?? failure));
  return failure ? 4 : (cancelled || (outcome?.status !== 'PASS' && outcome?.status !== 'REUSED' && outcome?.status !== 'ALREADY_APPLIED' && outcome?.status !== 'SUCCEEDED')) ? 1 : 0;
}
