// 19.3b（WB-PREVIEW-PRODUCTION-HOST）：预览命令的真实生效侧 —— 只由可信宿主从既有 preview 领域装配。
// 之前几批（19.3 预览命令、并发围栏）的实现里 previewEffect 由测试现场注入，生产侧 createDesignHarnessHost
// 既没装 taskHost 也没把预览动作接到真实登录的实例/保活/网关上；而 test-only 的 POST /__yd_preview_switch__
// 不是任何产品能力（Core 里没有这条路），把它当成"生产生效侧"就是把假成功钉进 authority 链。这一份补上真实接线：
//
// 生效 ＝ retention 把某个"已登记且此刻仍归本进程拥有"的实例真正提为 CURRENT（旧 CURRENT 降 PREVIOUS），
//         于是既有 resolveCandidateForGateway／createPreviewGateway 的真实稳定入口把请求引到那个实例。
// 凭证 ＝ 一次真实拥有权健康探测在库里写下的见证序号（instance-store 现发随机质询、只接受可信签发方可校验的
//         HMAC 应答）——这不看請求正文怎么说，等于"此刻端口上还是当初签发的那一个"。
// 校验 ＝ 生效后当场走稳定入口解析一次，并按需抓取该产物的真实字节比对其登记摘要。
//
// 三条硬边界：
// ① 不从请求正文构造 effectReceipt／authority／健康结论：这里的验证器与启动回调全是宿主注入的可信能力；
// ② 只提"retention 真拥有"的实例：retention 明确认领“未知实例＝UNKNOWN_INSTANCE”，本文件也不去找别的线索替它认领；
// ③ 目标不可用/内容不符/稳定入口不指向它 → 一律具名拒由命令层落成 UNCONFIRMED 对账行，不伪报成功、不静默换 directions。
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';

export class PreviewEffectFailure extends Error {
  constructor(code, message, detail = null) {
    super(message);
    this.name = 'PreviewEffectFailure';
    this.code = code;
    this.detail = detail;
  }
}

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

// 登记实例的真实归属证据：preview.instance.registered 事件把 instanceId/candidate 与 attempt_id 绑在一起
// （库里的 preview_instance_runs 行没存 attempt_id，所以这条事件是 attempt→实例 的唯一持久依据，不能靠自报）。
export function registeredInstanceForAttempt(store, { attemptId, projectId, taskId, revision }) {
  const event = store.db.prepare(`SELECT seq, json_extract(payload_json, '$.instanceId') AS instanceId,
      json_extract(payload_json, '$.candidate') AS candidate
    FROM events WHERE kind = 'preview.instance.registered' AND attempt_id = ? AND task_id = ? AND project_id = ? AND revision = ?
    ORDER BY seq DESC LIMIT 1`).get(attemptId, taskId, projectId, revision);
  if (!event?.instanceId) {
    throw new PreviewEffectFailure('PREVIEW_INSTANCE_NOT_REGISTERED', `attempt ${attemptId} 名下没有任何"已登记预览实例"的事实：实例必须是把自己登记进库的那个，凭 attempt 自述不成立`, { attemptId });
  }
  const row = store.db.prepare('SELECT instance_id, task_id, project_id, revision, candidate, root_path, port, state FROM preview_instance_runs WHERE instance_id = ?').get(event.instanceId);
  if (!row) {
    throw new PreviewEffectFailure('PREVIEW_INSTANCE_NOT_REGISTERED', `登记事件 seq=${event.seq} 指向的实例 ${event.instanceId} 不在 preview_instance_runs 里：登记事实被抹就等于没有实例`, { instanceId: event.instanceId });
  }
  if (row.task_id !== taskId || row.project_id !== projectId || row.revision !== revision) {
    throw new PreviewEffectFailure('PREVIEW_INSTANCE_SUBJECT_MISMATCH', `实例 ${row.instance_id} 登记在 ${row.project_id}/${row.task_id}@${row.revision}，本次命令的目标是 ${projectId}/${taskId}@${revision}：不替别的主体点亮预览`, { instanceId: row.instance_id });
  }
  return { instanceId: row.instance_id, candidate: row.candidate, rootPath: row.root_path, port: row.port, state: row.state, registrationSeq: event.seq };
}

// 产物与目标实例的落盘绑定：实例服务的目录必须就是该产物登记的根（realpath 归一后比对）。
// WB-PREVIEW-BOUNDARY-REPAIR（R1）：顺带把"内容待核验字段"一次钉死——摘要与字节数这两个必须核验的字段，
// 缺任何一个都具名拒。以前 SELECT 没取 bytes，而下游一句 `if (artifact.bytes === undefined) return {verified:false}`
// 让"该核验的字段没取到"静默跳过整段比对：等于把"没校验"伪装成"校验过了"。
function assertInstanceServesArtifact(store, { artifactId, attemptId, instance }) {
  const artifact = store.db.prepare('SELECT artifact_id, attempt_id, root_path, logical_path, intent, digest, bytes FROM artifact_refs WHERE artifact_id = ?').get(artifactId);
  if (!artifact || artifact.attempt_id !== attemptId) {
    throw new PreviewEffectFailure('PREVIEW_ARTIFACT_NOT_BOUND', `产物 ${artifactId} 不在库里或不属于 attempt ${attemptId}`, { artifactId });
  }
  if (artifact.intent !== 'COMMITTED') {
    throw new PreviewEffectFailure('PREVIEW_ARTIFACT_NOT_COMMITTED', `产物 ${artifactId} 的意图是 ${artifact.intent}：未提交的输出不配对外可见`, { artifactId });
  }
  if (typeof artifact.digest !== 'string' || artifact.digest === '') {
    throw new PreviewEffectFailure('PREVIEW_ARTIFACT_DIGEST_MISSING', `产物 ${artifactId} 没有登记内容摘要：不知道要点亮的是哪一份字节就没有可核验的目标，缺内容字段一律拒绝，不跳到"省了校验"的分支`, { artifactId, digest: artifact.digest ?? null });
  }
  if (!Number.isInteger(artifact.bytes) || artifact.bytes < 0) {
    throw new PreviewEffectFailure('PREVIEW_ARTIFACT_BYTES_MISSING', `产物 ${artifactId} 没有登记字节数：长度核对缺少基准，字节数缺失一律拒绝（这正是旧实现里被静默跳过的那个字段）`, { artifactId, bytes: artifact.bytes ?? null });
  }
  let realRoot = instance.rootPath;
  try { realRoot = fs.realpathSync(instance.rootPath); } catch { /* 根不存在：原值参与比较，自然不相等 → 具名拒 */ }
  if (artifact.root_path !== '__UNBOUND_ROOT__' && artifact.root_path !== realRoot) {
    throw new PreviewEffectFailure('PREVIEW_INSTANCE_ROOT_MISMATCH', `实例 ${instance.instanceId} 服务的目录 ${realRoot} 与产物 ${artifactId} 登记的根 ${artifact.root_path} 不是同一处：不是同一个交付就别冒充同一份`, { instanceId: instance.instanceId, artifactRoot: artifact.root_path, instanceRoot: realRoot });
  }
  return artifact;
}

// 真实字节核对：按审理的相对路径从实例的 loopback origin 取回字节，与库里登记的摘要比对。
// 这一步把"推广成功"钉在实际服务的字节上，而不是钉在某次切换动作的返回码上。
function fetchThroughInstance({ port, logicalPath }) {
  return new Promise(resolve => {
    const target = `/${String(logicalPath).replace(/^\/+/, '')}`;
    const request = http.get({ host: '127.0.0.1', port, path: target }, response => {
      const chunks = [];
      response.on('data', c => chunks.push(c));
      response.on('end', () => resolve({ status: response.statusCode, bytes: Buffer.concat(chunks), headers: response.headers }));
    });
    request.on('error', error => resolve({ status: 0, bytes: Buffer.alloc(0), error: String(error?.code ?? error?.message ?? error) }));
    request.setTimeout(3000, () => { request.destroy(); resolve({ status: 0, bytes: Buffer.alloc(0), error: 'timeout' }); });
  });
}

// 真实字节核对：按登记的相对路径从实例的 loopback origin 取回字节，与库里登记的字节数＋摘要比对。
// 这一步把"推广成功"钉在实际服务的字节上，而不是钉在某次切换动作的返回码上。
// WB-PREVIEW-BOUNDARY-REPAIR：这里不再有任何"字段缺失就跳过"的分支——能走到这一步，说明待核验字段
// （digest／bytes）已在 assertInstanceServesArtifact 里被检查过；缺字段在那边就已经具名拒了。
async function assertServingBytes({ instance, artifact, phase }) {
  const fetched = await fetchThroughInstance({ port: instance.port, logicalPath: artifact.logical_path });
  if (fetched.status !== 200) {
    throw new PreviewEffectFailure('PREVIEW_INSTANCE_CONTENT_UNREACHABLE', `实例 ${instance.instanceId} 上没有取到产物 ${artifact.artifact_id}（HTTP ${fetched.status}${fetched.error ? `／${fetched.error}` : ''}）：页面上没这部分字节就不算达标`, { instanceId: instance.instanceId, status: fetched.status, phase });
  }
  const served = sha256(fetched.bytes);
  if (fetched.bytes.length !== artifact.bytes) {
    throw new PreviewEffectFailure('PREVIEW_INSTANCE_CONTENT_LENGTH_MISMATCH', `实例 ${instance.instanceId} 实际服务的字节数 ${fetched.bytes.length} 与产物 ${artifact.artifact_id} 登记的 ${artifact.bytes} 不符：长度都对不上就别谈内容一致`, { instanceId: instance.instanceId, servedBytes: fetched.bytes.length, expectedBytes: artifact.bytes, phase });
  }
  if (served !== artifact.digest) {
    throw new PreviewEffectFailure('PREVIEW_INSTANCE_CONTENT_MISMATCH', `实例 ${instance.instanceId} 实际服务的字节摘要 ${served.slice(0, 16)}… 与产物 ${artifact.artifact_id} 登记的 ${artifact.digest.slice(0, 16)}… 不一致：稳定入口不该吃这份`, { instanceId: instance.instanceId, served, expected: artifact.digest, phase });
  }
  return { phase, verified: true, served, bytes: fetched.bytes.length };
}

// 上面几步的复核全部落在"真实解析结果＋真实字节"上。

// Observe the target instance through the trusted entry before changing any role.
// Core validates transport and registered bytes; only the Pack callback interprets HTML.
async function assertLanding({ instance, artifact, expected, verifyLandingPage }) {
  const refuse = message => { throw new PreviewEffectFailure('PREVIEW_LANDING_REFUSED', message); };
  if (typeof verifyLandingPage !== 'function') refuse('缺可信 Pack 落地页身份校验装配');
  const origin = `http://127.0.0.1:${instance.port}`;
  const endAt = Date.now() + 3000;
  const checkedUrl = value => {
    const url = new URL(value, origin);
    if (url.origin !== origin || url.username || url.password || url.hash) refuse('落地重定向越出本次登记实例');
    return url;
  };
  let url = checkedUrl(expected.entryPath);
  const finalExpected = checkedUrl(expected.finalPath);
  const hops = [];
  for (let count = 0; count < 6; count += 1) {
    const remaining = endAt - Date.now();
    if (remaining <= 0) refuse('落地页读取超过总时限');
    const result = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, result) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(result); };
      const request = http.get(url, response => {
        const status = response.statusCode;
        if ([301,302,303,307,308].includes(status)) {
          const location = response.headers.location; response.resume();
          finish(null, { status, location }); request.destroy(); return;
        }
        let size = 0; const chunks = [];
        response.on('data', chunk => { size += chunk.length; if (size > artifact.bytes) { finish(new PreviewEffectFailure('PREVIEW_LANDING_REFUSED', '落地响应超过登记字节上限')); request.destroy(); } else chunks.push(chunk); });
        response.on('end', () => finish(null, { status, bytes: Buffer.concat(chunks), mime: response.headers['content-type'] ?? '' }));
        response.on('error', error => finish(error));
        response.on('aborted', () => finish(new Error('落地响应提前断开')));
      });
      const timer = setTimeout(() => { finish(new PreviewEffectFailure('PREVIEW_LANDING_REFUSED', '落地读取超时')); request.destroy(); }, remaining);
      request.on('error', error => finish(error));
    });
    hops.push({ url: url.href, status: result.status });
    if ([301,302,303,307,308].includes(result.status)) {
      if (!result.location) refuse('重定向缺 Location');
      url = checkedUrl(new URL(result.location, url).href); continue;
    }
    if (result.status !== 200 || url.href !== finalExpected.href) refuse('真实重定向最终页与可信落地路径不符');
    if (!/^text\/html(?:;|$)/i.test(result.mime)) refuse('落地页 MIME 不是 HTML');
    if (result.bytes.length !== artifact.bytes || sha256(result.bytes) !== artifact.digest) refuse('真实落地页字节与当前已提交产物不符');
    const identity = await verifyLandingPage({ bytes: result.bytes, expected });
    if (identity?.pageId !== expected.pageId || identity?.contractDigest !== expected.contractDigest) refuse('Pack 未返回本次登记的页身份');
    return { finalUrl: url.href, sha256: artifact.digest, hops, pageId: identity.pageId, contractDigest: identity.contractDigest };
  }
  refuse('落地重定向超过有界跳数');
}

// ── 已发布入口解析器（WB-PREVIEW-BOUNDARY-REPAIR／R2）────────────────────────
// 反例：A 已推广（持久指针指 A、决策账本一行），宿主应用只是把候选 B 起来并登记（retention.start），
// 没发任何 promote／rollback——此时 gateway 已经在把 B 的字节发出去。原因不是有谁发出了授权决定，而是
//   retention.start 会把新实例摆进它自己的内部 CURRENT 槽位（这是它给其它既有用例的语义，保留不改），
//   宿主 gateway 的 resolver 直接跟随那个槽位，于是"启动"这个动作绕过了推广决定这道闸。
//
// 修法（宿主适配最小修）：对外的稳定入口不再跟着 retention 的内部槽位走，只能跟着**受授权持久指针**走：
//   preview_instances 上 visibility='CURRENT' 那一行，只由一次带回执、并经写事务登记的 previewPromotion
//   （promote／rollback 都走它）写过；没有这一行就等于没有任何决定授权过"对外可见"，候选就算在跑也不发货。
// 指针不是自报的证据：这里额外要求它在决策账本 preview_promotions 上对得上最新一次决定（同一产物、指向 CURRENT），
// 并把这次解析一路钉到"产物 COMMITTED → 该 attempt 名下真实登记的实例 → 此刻仍归本进程保活所有 →
// 现发质询的健康写入通过"，任一条不成立都答具名不可用（gateway 据此 404/503，不跳过关口去服务别的实例）。
export function createPublishedEntryResolver({ store, retention, projectId, taskId }) {
  const fail = (code, reason, detail = null) => ({ ok: false, code, reason, detail });

  async function resolvePublished() {
    const task = store.db.prepare('SELECT current_revision FROM tasks WHERE task_id = ? AND project_id = ?').get(taskId, projectId);
    if (!task) return fail('PREVIEW_SUBJECT_UNKNOWN', `任务 ${projectId}/${taskId} 不在库里：没有主体的预览入口谈不上发布`);
    const revision = task.current_revision;
    const previewId = `prev-${taskId}-${projectId}-${revision}`;
    const pointer = store.db.prepare('SELECT preview_id, visibility, artifact_id FROM preview_instances WHERE preview_id = ?').get(previewId);
    if (!pointer || pointer.visibility !== 'CURRENT' || !pointer.artifact_id) {
      return fail('NO_PUBLISHED_POINTER', `预览指针 ${previewId} 上没有受授权持久指针（visibility=${pointer?.visibility ?? '无此行'}）：候选实例就算正在跑也不是被发布的那一版——启动／登记不驱动已发布入口`, { previewId, revision });
    }
    // 指针必须与决策账本上最新一次决定一致：两者对不上说明指针被非决定路径改写过，或者决定被抹掉了。
    const ledger = store.db.prepare('SELECT promotion_id, attempt_id, artifact_id, to_visibility FROM preview_promotions WHERE preview_id = ? ORDER BY rowid DESC LIMIT 1').get(previewId);
    if (!ledger || ledger.to_visibility !== 'CURRENT' || ledger.artifact_id !== pointer.artifact_id) {
      return fail('PUBLISHED_POINTER_UNWITNESSED', `持久指针 ${previewId} 指向产物 ${pointer.artifact_id}，但决策账本最新一行是 ${ledger ? `${ledger.promotion_id}→${ledger.artifact_id}（${ledger.to_visibility}）` : '空'}：指针没有对应的推广决定就不当作发布依据`, { previewId, pointerArtifactId: pointer.artifact_id, ledger: ledger ?? null });
    }
    const artifact = store.db.prepare('SELECT artifact_id, attempt_id, intent FROM artifact_refs WHERE artifact_id = ?').get(pointer.artifact_id);
    if (!artifact || artifact.attempt_id !== ledger.attempt_id) {
      return fail('PUBLISHED_ARTIFACT_NOT_BOUND', `已发布产物 ${pointer.artifact_id} 不属于决定 ${ledger.promotion_id} 记录的 attempt ${ledger.attempt_id}`, { artifactId: pointer.artifact_id });
    }
    if (artifact.intent !== 'COMMITTED') {
      return fail('PUBLISHED_ARTIFACT_NOT_COMMITTED', `已发布产物 ${pointer.artifact_id} 的意图是 ${artifact.intent}：不再是 COMMITTED 的那一版不许继续对外在服`, { artifactId: pointer.artifact_id, intent: artifact.intent });
    }
    let instance;
    try {
      instance = registeredInstanceForAttempt(store, { attemptId: ledger.attempt_id, projectId, taskId, revision });
    } catch (error) {
      return fail(error?.code ?? 'PREVIEW_INSTANCE_NOT_REGISTERED', `已发布目标 ${ledger.attempt_id} 名下的实例不可用：${String(error?.message ?? error)}`, { attemptId: ledger.attempt_id });
    }
    const owned = retention.list().find(record => record.candidate === instance.candidate);
    if (!owned) {
      return fail('PREVIEW_INSTANCE_NOT_OWNED', `已发布目标的实例 ${instance.instanceId}（候选 ${instance.candidate}）不在本进程保活管理名下：没有所有权就不替它应答`, { instanceId: instance.instanceId, candidate: instance.candidate });
    }
    if (owned.state === 'EXPIRED' || owned.state === 'CLOSE_FAILED') {
      return fail('PREVIEW_INSTANCE_UNUSABLE', `已发布目标的实例 ${instance.instanceId} 处于 ${owned.state}：未确认存活的实例不能作为稳定入口的答案`, { instanceId: instance.instanceId, state: owned.state });
    }
    let receipt;
    try {
      receipt = await retention.refreshHealth({ identity: { project: projectId, task: taskId, revision, candidate: instance.candidate }, store, attemptId: ledger.attempt_id });
    } catch (error) {
      return fail('PUBLISHED_INSTANCE_HEALTH_REFUSED', `已发布目标的健康写入没能落下：${String(error?.message ?? error)}`, { instanceId: instance.instanceId, causedBy: error?.code ?? null });
    }
    if (receipt.state !== 'HEALTHY') {
      return fail('PUBLISHED_INSTANCE_UNHEALTHY', `本次拥有权健康探测未通过（${receipt.reason ?? receipt.state}）：失联的那一版不许带着上一次的见证继续在服`, { instanceId: instance.instanceId, reason: receipt.reason ?? null });
    }
    return {
      ok: true,
      // 答案来自受授权持久指针，不是来自"谁刚被启动"。
      answeredBy: 'published-pointer',
      pointer: { previewId, revision, promotionId: ledger.promotion_id, attemptId: ledger.attempt_id, artifactId: pointer.artifact_id },
      instance: { instanceId: instance.instanceId, candidate: instance.candidate },
      healthSeq: receipt.seq,
      candidate: {
        origin: receipt.origin ?? `http://127.0.0.1:${instance.port}`,
        identity: { project: projectId, task: taskId, revision, candidate: instance.candidate },
        health: {
          alive: true, state: receipt.state, healthCheckedAt: receipt.healthCheckedAt,
          witnessedBy: 'write-side-refresh-before-answer', refreshSeq: receipt.seq,
        },
      },
    };
  }

  // 签名沿用 gateway 的 resolver 契约（project, task）：绑定身份不符一律拒，解析过程中的任何异常
  // 都要落成具名不可用，不能让 gateway 走"没答上来就跳过关口继续服务"的默认分支。
  return async (project, task) => {
    if (project !== projectId || task !== taskId) return fail('SUBJECT_MISMATCH', `已发布入口解析器绑定的是 ${projectId}/${taskId}，本次问的是 ${project}/${task}`);
    try {
      return await resolvePublished();
    } catch (error) {
      return fail(error?.code ?? 'PUBLISHED_ENTRY_RESOLVE_FAILED', `已发布入口解析失败：${String(error?.message ?? error)}`);
    }
  };
}

// 宿主为某个任务装配/取得运行时：retention（保活与 prod/previous 角色）＋ previewInstances（登记与真实健康写入）。
// runtimeFor 由可信宿主提供；它返回 null 就说明这条宿主没装配预览一侧——命令层会具名拒，不留假按钮。
export function createPreviewEffect({ store, runtimeFor, verifyLandingPage = null }) {
  const runtimeOf = context => {
    if (typeof runtimeFor !== 'function') {
      throw new PreviewEffectFailure('PREVIEW_EFFECT_NOT_ASSEMBLED', '此宿主没有预览运行时装配入口：没有真实生效侧就不提供 promote／rollback');
    }
    const runtime = runtimeFor(context);
    if (!runtime?.retention || !runtime?.previewInstances) {
      throw new PreviewEffectFailure('PREVIEW_EFFECT_NOT_ASSEMBLED', `此宿主未为 ${context.projectId}/${context.taskId} 装配预览运行时（retention＋instance store）：不带真实生效侧的 promote／rollback 一律拒绝`);
    }
    return runtime;
  };

  // In-process capabilities: a caller supplies only an issued claim id, never a restoration target.
  const operations = new Map();
  function decisionSnapshot(context) {
    const previewId = `prev-${context.taskId}-${context.projectId}-${context.revision}`;
    const task = store.db.prepare('SELECT current_revision FROM tasks WHERE project_id=? AND task_id=?').get(context.projectId, context.taskId);
    const version = store.db.prepare('SELECT COUNT(*) AS n FROM preview_promotions WHERE preview_id=?').get(previewId).n;
    const pointer = store.db.prepare('SELECT artifact_id,visibility FROM preview_instances WHERE preview_id=?').get(previewId) ?? null;
    const ledger = store.db.prepare('SELECT promotion_id,attempt_id,artifact_id,to_visibility FROM preview_promotions WHERE preview_id=? ORDER BY rowid DESC LIMIT 1').get(previewId) ?? null;
    return { revision: task?.current_revision, version, pointer, ledger };
  }
  async function compensate(claimId) {
    const op = operations.get(claimId);
    if (!op) return { status: 'UNKNOWN_OPERATION', claimId };
    const current = () => decisionSnapshot(op.context);
    const unchanged = () => JSON.stringify(current()) === JSON.stringify(op.before);
    const claim = store.db.prepare('SELECT project_id,task_id,revision,effect_state,result_json FROM task_commands WHERE command_id=?').get(claimId);
    const declared = claim ? JSON.parse(claim.result_json ?? '{}').previewDecision : null;
    if (op.before.revision !== op.context.revision || op.before.version !== op.context.expectedPromotionRevision) return { status: 'SUPERSEDED', claimId };
    if (!claim || claim.project_id !== op.context.projectId || claim.task_id !== op.context.taskId || claim.revision !== op.context.revision
      || !['PENDING','UNCONFIRMED'].includes(claim.effect_state) || declared?.expectedPromotionRevision !== op.context.expectedPromotionRevision
      || declared?.attemptId !== op.context.attemptId || !unchanged()) return { status: 'SUPERSEDED', claimId };
    if (op.completed) return op.completed;
    if (!op.started || op.busy) return { status: 'UNCONFIRMED', claimId };
    const prior = op.before.ledger;
    if (!prior || prior.to_visibility !== 'CURRENT' || prior.artifact_id !== op.before.pointer?.artifact_id) return { status: 'NO_TARGET', claimId, failedTarget: op.target };
    op.busy = true;
    try {
      const { retention } = runtimeOf(op.context);
      const failed = registeredInstanceForAttempt(store, { ...op.context, attemptId: op.target.attemptId });
      const ownsEffect = () => retention.list().some(row => row.candidate === failed.candidate && row.state === 'CURRENT');
      if (!ownsEffect()) return { status: 'EFFECT_OWNERSHIP_LOST', claimId };
      const restore = registeredInstanceForAttempt(store, { ...op.context, attemptId: prior.attempt_id });
      const artifact = assertInstanceServesArtifact(store, { artifactId: prior.artifact_id, attemptId: prior.attempt_id, instance: restore });
      const pre = await assertServingBytes({ instance: restore, artifact, phase: 'before-compensation' });
      const health = await retention.refreshHealth({ identity: { project: op.context.projectId, task: op.context.taskId, revision: op.context.revision, candidate: restore.candidate }, store, attemptId: prior.attempt_id });
      if (health.state !== 'HEALTHY') throw new PreviewEffectFailure('COMPENSATION_TARGET_UNHEALTHY', 'Previous target is not healthy');
      // No asynchronous gap between this ownership/version check and the role mutation.
      if (!unchanged() || !ownsEffect()) return { status: 'SUPERSEDED', claimId };
      await retention.promote({ identity: { project: op.context.projectId, task: op.context.taskId, revision: op.context.revision, candidate: restore.candidate } });
      const published = await createPublishedEntryResolver({ store, retention, projectId: op.context.projectId, taskId: op.context.taskId })(op.context.projectId, op.context.taskId);
      if (!unchanged() || !published.ok || published.candidate.identity.candidate !== restore.candidate) throw new PreviewEffectFailure('COMPENSATION_ENTRY_UNVERIFIED', 'Restored entry does not match the retained decision');
      const post = await assertServingBytes({ instance: restore, artifact, phase: 'after-compensation' });
      op.completed = { status: 'RESTORED', claimId, expectedPromotionRevision: op.context.expectedPromotionRevision, failedTarget: op.target,
        restoredTarget: { attemptId: prior.attempt_id, artifactId: prior.artifact_id, candidate: restore.candidate },
        verifiedCurrent: { ...published.pointer, origin: published.candidate.origin }, healthSeq: health.seq, content: { before: pre, after: post }, verifiedAt: new Date().toISOString() };
      return op.completed;
    } catch (error) {
      return { status: 'RESTORE_FAILED', claimId, failedTarget: op.target, reason: String(error?.message ?? error), code: error?.code ?? null };
    } finally { op.busy = false; }
  }

  // 把某个 attempt 名下登记的实例真正提为 CURRENT，并拿回"此刻它确实健康"的库内见证。
  // WB-PREVIEW-BOUNDARY-REPAIR：整个函数外面套一层"这次到底动没动过预览角色"的如实记账。
  // retention.promote 之前的所有步骤（拥有权、根绑定、内容核对、健康写入）都不改变任何版本角色，
  // 之后的每一步都已经对外产生了影响。这个区分必须落在错误事实里交给命令层：
  // 否则"内容不符被拒"会被当成"效果是否发生不可知"，活围栏一直挂着，这条指针之后再也做不了任何合法决定。
  async function promoteToCurrent(context, target, requireLanding = true) {
    let started = false;
    const op = { context, target, before: decisionSnapshot(context), started: false, busy: false, completed: null };
    if (context.claimId) operations.set(context.claimId, op);
    try {
      return await runPromotion(context, target, () => { started = true; op.started = true; }, requireLanding);
    } catch (error) {
      if (error && typeof error === 'object' && error.effectStarted === undefined) error.effectStarted = started;
      throw error;
    }
  }

  async function runPromotion(context, target, markStarted, requireLanding) {
    const { retention, previewInstances } = runtimeOf(context);
    const instance = registeredInstanceForAttempt(store, {
      attemptId: target.attemptId, projectId: context.projectId, taskId: context.taskId, revision: context.revision,
    });
    const qualification = context.assertQualification?.();
    if (qualification && qualification.candidateId !== instance.candidate) throw new PreviewEffectFailure('PREVIEW_CANDIDATE_MISMATCH', '资格候选与真实实例身份不符');
    const owned = retention.list().find(record => record.candidate === instance.candidate);
    if (!owned) {
      throw new PreviewEffectFailure('PREVIEW_INSTANCE_NOT_OWNED', `实例 ${instance.instanceId}（候选 ${instance.candidate}）不在本进程保活管理名下：retention 不认领外部 handle，没有所有权就不能替它点亮`, { instanceId: instance.instanceId, candidate: instance.candidate });
    }
    if (owned.state === 'EXPIRED' || owned.state === 'CLOSE_FAILED') {
      throw new PreviewEffectFailure('PREVIEW_INSTANCE_UNUSABLE', `实例 ${instance.instanceId} 处于 ${owned.state}：未确认存活/已关闭的实例不能作为稳定入口的答案`, { instanceId: instance.instanceId, state: owned.state });
    }
    const artifact = assertInstanceServesArtifact(store, { artifactId: target.artifactId, attemptId: target.attemptId, instance });
    // 内容校验在动任何角色之前就先走一遍：字节不符压根不该把别的版本挤下去，"切过去再发现不对"
    // 会让被拒的那一版在窗口期里戴着"已被点亮"的帽子（受影响的是已发布入口，不是本进程的一个变量）。
    const preContent = await assertServingBytes({ instance, artifact, phase: 'before-effect' });
    // 真实拥有权健康写入：现发随机质询＋HMAC，链路所需注水/service 都在库里留落脚点。
    const health = await retention.refreshHealth({
      identity: { project: context.projectId, task: context.taskId, revision: context.revision, candidate: instance.candidate },
      store, attemptId: target.attemptId,
    });
    if (health.state !== 'HEALTHY') {
      throw new PreviewEffectFailure('PREVIEW_INSTANCE_UNHEALTHY', `实例 ${instance.instanceId} 本次健康探测未通过（${health.reason ?? health.state}）：失联的实例不点亮`, { instanceId: instance.instanceId, reason: health.reason ?? null });
    }
    // WB-PREVIEW-BOUNDARY-REPAIR：这一步才是"动到了预览角色"的分界线——它之前的所有拒绝都是一次都没碰。
    if (requireLanding && !qualification?.landingPage) throw new PreviewEffectFailure('PREVIEW_LANDING_REFUSED', '缺可信落地页资格装配');
    const preLanding = requireLanding ? await assertLanding({ instance, artifact, expected: qualification.landingPage, verifyLandingPage }) : null;
    // Recheck immediately before the externally visible role change, after asynchronous health/content reads.
    if (JSON.stringify(context.assertQualification?.()) !== JSON.stringify(qualification)) throw new PreviewEffectFailure('PREVIEW_QUALIFICATION_CHANGED', '落地读取期间资格身份改变，切换前拒绝');
    markStarted();
    await retention.promote({
      identity: { project: context.projectId, task: context.taskId, revision: context.revision, candidate: instance.candidate },
    });
    // 生效复核：稳定入口此刻是否真的把这个候选答出来（失联候选不许带着上一次见证的 HEALTHY 出门）。
    const stable = await retention.resolveCandidateForGateway({ project: context.projectId, task: context.taskId, store, attemptId: target.attemptId });
    if (!stable?.ok || stable.candidate?.identity?.candidate !== instance.candidate) {
      throw new PreviewEffectFailure('PREVIEW_STABLE_ENTRY_MISMATCH', `生效后走既有稳定入口解析，答案不是实例 ${instance.instanceId}（候选 ${instance.candidate}）而是 ${stable?.candidate?.identity?.candidate ?? `不可用：${stable?.code ?? '未知'}`}`, { instanceId: instance.instanceId, resolved: stable?.candidate?.identity?.candidate ?? null, code: stable?.code ?? null });
    }
    const postContent = await assertServingBytes({ instance, artifact, phase: 'after-effect' });
    const postLanding = requireLanding ? await assertLanding({ instance, artifact, expected: qualification.landingPage, verifyLandingPage }) : null;
    return {
      ok: true,
      kind: 'store',
      receiptSeq: health.seq,
      landing: { before: preLanding, after: postLanding },
      receiptPath: null,
      instanceId: instance.instanceId,
      candidate: instance.candidate,
      origin: health.origin ?? `http://127.0.0.1:${instance.port}`,
      attemptId: target.attemptId,
      artifactId: target.artifactId,
      stableEntry: { answeredBy: stable.answeredBy, candidate: stable.candidate.identity.candidate, origin: stable.candidate.origin },
      // 内容核验：事前（未动任何角色之前）与事后（角色已切换之后）各一次，两次都落在真实字节上。
      content: { before: preContent, after: postContent, verified: preContent.verified && postContent.verified },
    };
  }

  const effect = {
    'preview-promote': context => promoteToCurrent(context, { attemptId: context.attemptId, artifactId: context.artifactId }),
    // rollback 的目标由命令层从"指针决策账本"解析（前一合法目标），生效侧只负责把那个目标真的点亮，
    // 不再接受"把 CURRENT 标成 CANDIDATE 就叫回退"那种把指标当结果的写法。
    'preview-rollback': context => {
      const target = context.target ?? null;
      if (!target?.attemptId || !target?.artifactId) {
        throw new PreviewEffectFailure('PREVIEW_ROLLBACK_TARGET_MISSING', '回退没有给出由账本解析出的前一合法目标：生效侧不接受悬空回退');
      }
      return promoteToCurrent(context, target, false);
    },
  };
  effect['preview-promote'].compensate = compensate;
  effect['preview-rollback'].compensate = compensate;
  effect.compensate = compensate;
  return effect;
}
