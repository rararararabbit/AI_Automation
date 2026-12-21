const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const TYPES = {
  trigger:{tag:'触发', bg:'#fdf3e0', fg:'#a8690a'},
  data:{tag:'数据', bg:'#eef4ff', fg:'#2560d8'},
  logic:{tag:'逻辑', bg:'#f1eefe', fg:'#7a5af8'},
  ai:{tag:'AI', bg:'#e6f6f4', fg:'#0e9384'},
  write:{tag:'写入', bg:'#fdeef0', fg:'#c0293b'}
};

const JOBS = [
  {id:'j1', name:'员工任职自动分角色', featured:true,
   desc:'入职按职务分配角色；职务变动只收回原职务带来的角色',
   trigger:'任职变更单 · 审核通过后', status:'已发布', last:'12/20 09:12', runs:128, ok:'99.2%',
   ico:'人', color:'#2560d8'},
  {id:'j2', name:'员工离职权限回收',
   desc:'离职生效后回收名下全部角色并停用账号',
   trigger:'离职单 · 生效后', status:'已发布', last:'12/20 08:40', runs:64, ok:'100%',
   ico:'离', color:'#0e9384'},
  {id:'j3', name:'合同到期提醒',
   desc:'合同到期前 30 天提醒 HR 与直属主管',
   trigger:'每天 09:00', status:'草稿', last:'—', runs:0, ok:'—',
   ico:'合', color:'#7a5af8'},
  {id:'j4', name:'库存低于安全库存自动补货',
   desc:'命中安全库存时生成补货申请并推送采购',
   trigger:'库存变动', status:'异常', last:'12/20 07:05', runs:212, ok:'94.3%',
   ico:'库', color:'#c0293b'},
  {id:'j5', name:'试用期到期转正提醒',
   desc:'试用期结束前 7 天推送待办给直属主管',
   trigger:'每天 08:00', status:'已发布', last:'12/20 08:00', runs:96, ok:'100%',
   ico:'试', color:'#b8730a'},
  {id:'j6', name:'月度考勤异常汇总',
   desc:'每月汇总迟到与缺卡，生成月报发给各部门',
   trigger:'每月 1 日 10:00', status:'运行中', last:'正在运行', runs:12, ok:'100%',
   ico:'考', color:'#2f6bff'},
  {id:'j7', name:'采购申请超时催办',
   desc:'审批超 24 小时自动催办并逐级升级',
   trigger:'每小时', status:'已发布', last:'12/20 10:00', runs:340, ok:'98.8%',
   ico:'采', color:'#475569'}
];

const NODES = {
  trigger:{name:'任职单据生效', type:'trigger', sub:'HR 人事 · 任职变更单'},
  read:{name:'读取员工信息', type:'data', sub:'HR · 员工信息表'},
  branch:{name:'判断事件类型', type:'logic', sub:'入职 / 职务变动'},
  calc_entitle:{name:'计算应得角色', type:'data', sub:'权限 · 角色规则表'},
  grant:{name:'分配角色', type:'write', sub:'权限 · 角色成员表'},
  calc_diff:{name:'计算角色差集', type:'data', sub:'权限 · 角色来源'},
  adjust:{name:'调整角色', type:'write', sub:'权限 · 角色成员表'},
  merge:{name:'汇合分支', type:'logic', sub:'两条支路收口'},
  archive:{name:'写入档案并通知', type:'ai', sub:'档案 + 消息'},
  end:{name:'结束', type:'logic', sub:'返回执行结果'},
  approve:{name:'主管审批', type:'logic', sub:'直属主管确认'}
};

const NODE_TEXT = {
  trigger:'流程起点。任职单据生效的这一刻把流程叫醒。',
  read:'按工号读取这个人当前的组织、部门、职务与人员状态，后面所有判断都基于这份快照。',
  branch:'入职和职务变动两件事动作完全不同，在这里分叉。',
  calc_entitle:'用「正式员工 + 采购部部长」去匹配规则表，得到岗位天生该带的角色。',
  grant:'把缺的角色补上，以「工号+角色」做幂等键，重复执行不会写第二条。',
  calc_diff:'关键一步：先算哪些角色现在不再成立，而不是把旧职务的角色全收掉。',
  adjust:'只动差集里的角色。「员工报销」来自在职规则，不在差集内，不会被碰。',
  merge:'入职走上面、变动走下面，到这里收口继续。',
  archive:'把变更写进档案并通知本人与主管，失败不影响前面的授权结果。',
  end:'交出结果：授予了什么、收回了什么、跳过了什么。',
  approve:'归档前插一道人工确认，职务变动涉及权限收回，让人点头更稳妥。'
};

let GROUPS = [
  {label:'任职信息确认', nodes:['trigger','read']},
  {nodes:['branch']},
  {lanes:[['calc_entitle','grant'],['calc_diff','adjust']]},
  {nodes:['merge']},
  {label:'归档与通知', nodes:['archive','end']}
];
let EDGES = [
  ['trigger','read'],['read','branch'],['branch','calc_entitle'],['branch','calc_diff'],
  ['calc_entitle','grant'],['calc_diff','adjust'],['grant','merge'],['adjust','merge'],
  ['merge','archive'],['archive','end']
];

const RUN_OK = [
  {id:'trigger', st:'ok', ms:11, note:'单据 HR-20261220-0117 生效',
   in:{billNo:'HR-20261220-0117', reason:'职务变动'}, out:{employeeNo:'E1002', reason:'职务变动'}},
  {id:'read', st:'ok', ms:174, note:'命中 1 条',
   in:{employeeNo:'E1002'},
   out:{姓名:'周岚', 工号:'E1002', 任职组织:'上海制造公司', 任职部门:'采购部', 职务:'无管理职务', 岗位:'采购专员', 人员状态:'正式'}},
  {id:'branch', st:'ok', ms:4, note:'判定：职务变动', in:{reason:'职务变动'}, out:{route:'职务变动'}},
  {id:'calc_entitle', st:'skip', note:'未走这条分支'},
  {id:'grant', st:'skip', note:'未走这条分支'},
  {id:'calc_diff', st:'ok', ms:131, note:'待收回 1，待新增 0',
   in:{工号:'E1002', 原职务:'采购部部长', 新职务:'无管理职务', 当前角色:['员工报销','采购部长']},
   out:{原职务带来的:['采购部长'], 现在仍成立的:['员工报销'], 待收回:['采购部长'], 待新增:[], 保留:['员工报销']}},
  {id:'adjust', st:'ok', ms:228, note:'收回 1，新增 0',
   in:{工号:'E1002', 待收回:['采购部长'], 待新增:[]},
   out:{收回:['采购部长'], 新增:[], 保留:['员工报销'], 写入记录:1}},
  {id:'merge', st:'ok', ms:3, note:'收口', in:{route:'职务变动'}, out:{授予:0, 收回:1, 保留:1}},
  {id:'archive', st:'ok', ms:296, note:'档案已更新，通知已发',
   in:{工号:'E1002', 收回:['采购部长'], 保留:['员工报销']},
   out:{档案更新:true, 通知对象:['周岚','采购部主管']}},
  {id:'end', st:'ok', ms:2, note:'成功', in:{}, out:{status:'success', 收回:['采购部长'], 保留:['员工报销']}}
];

const RUN_FAIL = [
  {id:'trigger', st:'ok', ms:10, note:'单据 HR-20261221-0042 生效',
   in:{billNo:'HR-20261221-0042'}, out:{employeeNo:'E1003'}},
  {id:'read', st:'bad', ms:6204, note:'重试 3 次仍失败',
   in:{employeeNo:'E1003'}, err:{code:'504 Gateway Timeout', msg:'HR 人事服务响应超时，已按节点策略重试 3 次',
     attempts:3, strategy:'重试 3 次，间隔 2 秒', then:'终止流程，并触发错误处理：执行「异常处置」子流程与告警',
     raw:'POST https://hr.internal/api/employee/query\nstatus: 504\nx-request-id: 7f3a-9c21-4b8e\nduration: 6204ms\nattempts: 3'}},
  {id:'branch', st:'skip', note:'上游失败，未执行'},
  {id:'calc_entitle', st:'skip', note:'上游失败，未执行'},
  {id:'grant', st:'skip', note:'上游失败，未执行'},
  {id:'calc_diff', st:'skip', note:'上游失败，未执行'},
  {id:'adjust', st:'skip', note:'上游失败，未执行'},
  {id:'merge', st:'skip', note:'上游失败，未执行'},
  {id:'archive', st:'skip', note:'上游失败，未执行'},
  {id:'end', st:'skip', note:'未执行'}
];

const S = {
  filter:'all', keyword:'', chatJobId:null, runId:'RUN-8821', logSel:null, detailTab:'ai',
  runFilter:'all', runKeyword:'',
  newStage:null, newJob:null, addedApprove:false
};

function toast(msg){
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('on'), 2000);
}

/* ---------------- 列表 ---------------- */
function statusClass(s){
  return s === '已发布' ? 's-pub' : s === '草稿' ? 's-draft' : s === '异常' ? 's-err' : 's-run';
}

function renderJobs(flashId){
  const kw = S.keyword.trim();
  const list = JOBS.filter(j => (S.filter === 'all' || j.status === S.filter)
    && (!kw || (j.name + j.desc).indexOf(kw) >= 0));
  $('#jobCount').textContent = JOBS.length;
  const box = $('#jobs');
  if (!list.length) {
    box.innerHTML = '<div style="padding:40px;text-align:center;color:#8b97a8;font-size:12.5px">没有匹配的自动化</div>';
    return;
  }
  box.innerHTML = list.map(j => {
    const loading = j.status === '运行中';
    return '<div class="job' + (flashId === j.id ? ' fresh' : '') + '" data-id="' + j.id + '">'
      + '<div class="job-ico" style="background:' + j.color + '">' + j.ico + '</div>'
      + '<div class="job-main"><div class="job-name">' + j.name + '</div>'
      + '<div class="job-desc">' + j.desc + '</div></div>'
      + '<div class="job-trigger"><span>触发</span>' + j.trigger + '</div>'
      + '<div><span class="status ' + statusClass(j.status) + '"><i></i>' + j.status + '</span></div>'
      + '<div class="job-last"><span>最近运行</span>' + j.last + '</div>'
      + '<div class="job-actions">'
      + '<button class="act main" data-act="chat">AI 设计</button>'
      + '<button class="act" data-act="preview">流程预览</button>'
      + '<button class="act" data-act="logs">运行日志</button>'
      + '<button class="act" data-act="code">运行代码</button>'
      + '</div>'
      + (loading ? '<div class="bar"><i></i></div>' : '')
      + '</div>';
  }).join('');

  box.querySelectorAll('.job').forEach(row => {
    const id = row.dataset.id;
    row.addEventListener('click', e => {
      const act = e.target.closest('[data-act]');
      if (act) {
        e.stopPropagation();
        const a = act.dataset.act;
        if (a === 'chat') openChat(id);
        if (a === 'preview') openPreview(id);
        if (a === 'logs') openLogs(id);
        if (a === 'code') openCode(id);
        return;
      }
      openChat(id);
    });
  });
}

/* ---------------- 只读流程预览 ---------------- */
function flowFor(jobId){
  if (jobId === 'j1' || !jobId) return {groups:GROUPS};
  if (jobId === 'new') jobId = S.newJob ? S.newJob.id : '';
  const j = JOBS.find(x => x.id === jobId) || S.newJob
    || {trigger:'单据提交后触发', desc:'由对话生成'};
  return {groups:[
    {label:'触发', nodes:['t']},
    {nodes:['q']},
    {nodes:['w']},
    {label:'收尾', nodes:['n']}
  ], custom:{
    t:{name:j.trigger.split(' · ')[0], type:'trigger', sub:j.trigger},
    q:{name:'读取业务数据', type:'data', sub:'按条件筛选'},
    w:{name:'执行处理', type:'write', sub:j.desc.slice(0, 14)},
    n:{name:'通知并归档', type:'ai', sub:'消息 + 记录'}
  }};
}

function nodeMeta(id, custom){
  return (custom && custom[id]) || NODES[id] || {name:id, type:'data', sub:''};
}

function buildPreview(jobId){
  const f = flowFor(jobId);
  const custom = f.custom;
  const arrow = '<span class="pv-arrow"><svg width="14" height="10" viewBox="0 0 14 10">'
    + '<path d="M1 5h9M7 1.5L11 5l-4 3.5" fill="none" stroke="#b7c3d4" stroke-width="1.4" '
    + 'stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  const node = id => {
    const m = nodeMeta(id, custom);
    const t = TYPES[m.type] || TYPES.data;
    return '<div class="pv-node"><span class="tp" style="background:' + t.bg + ';color:' + t.fg + '">'
      + t.tag + '</span><b>' + m.name + '</b><small>' + m.sub + '</small></div>';
  };
  let html = '';
  f.groups.forEach((g, i) => {
    if (i) html += arrow;
    if (g.lanes) {
      html += '<div class="pv-col">'
        + '<div class="pv-group" style="padding:20px 8px 8px">'
        + '<span>条件分支</span>'
        + '<div class="lane-tag">入职</div><div style="display:flex;gap:8px">' + g.lanes[0].map(node).join('') + '</div>'
        + '<div class="lane-tag" style="margin-top:6px">职务变动</div><div style="display:flex;gap:8px">' + g.lanes[1].map(node).join('') + '</div>'
        + '</div></div>';
    } else if (g.label) {
      html += '<div class="pv-col"><div class="pv-group"><span>' + g.label + '</span>'
        + g.nodes.map(node).join('') + '</div></div>';
    } else {
      html += '<div class="pv-col">' + g.nodes.map(node).join('') + '</div>';
    }
  });
  return html;
}

function openPreview(jobId){
  let id = jobId || S.chatJobId || 'j1';
  if (id === 'new') id = S.newJob ? S.newJob.id : 'new';
  const job = JOBS.find(j => j.id === id) || (S.newJob && S.newJob.id === id ? S.newJob : null);
  $('#previewBody').innerHTML = '<div class="pv-note"><b>只读预览。</b>'
    + '这条流程由对话生成，节点与连线是结果，不可在这里拖拽或修改。要调整就说一句话。</div>'
    + '<div class="pv-flow">' + buildPreview(id) + '</div>'
    + '<div style="margin-top:18px;font-size:11.5px;color:#8b97a8">'
    + (job ? job.name + ' · 共 ' + countNodes(id) + ' 个节点' : '') + '</div>';
  $('#maskPreview').classList.add('on');
}

function countNodes(id){
  if (id === 'j1' || !id) return GROUPS.reduce((a, g) => g.lanes
    ? a + g.lanes.reduce((x, l) => x + l.length, 0) : a + g.nodes.length, 0);
  return 4;
}

/* ---------------- 运行日志 ---------------- */
const RUNS = [
  {id:'RUN-8821', at:'12/20 09:12', st:'ok',  ms:861,  src:'任职变更单 HR-20261220-0117', steps:RUN_OK},
  {id:'RUN-8790', at:'12/20 08:40', st:'ok',  ms:842,  src:'任职变更单 HR-20261220-0114', steps:RUN_OK},
  {id:'RUN-8654', at:'12/19 07:05', st:'bad', ms:6214, src:'任职变更单 HR-20261219-0089', steps:RUN_FAIL}
];

function runsOf(jobId){
  if (jobId === 'j1' || !jobId) return RUNS.map(r => Object.assign({jobId:'j1'}, r));
  const j = JOBS.find(x => x.id === jobId)
    || {id:'new', last:'—', status:'草稿', trigger:'—', name:'新建自动化'};
  const bad = j.status === '异常';
  return [{id:'RUN-' + (6100 + j.id.length * 37), at:j.last || '—', st: bad ? 'bad' : 'ok',
    ms: bad ? 3120 : 366, src:j.trigger, jobId:j.id, steps: bad ? RUN_FAIL : null}];
}

const SIMPLE_NAMES = {t:'触发条件满足', q:'读取业务数据', w:'执行处理', n:'通知并归档'};

function genericSteps(jobId){
  const j = JOBS.find(x => x.id === jobId)
    || {id:'new', trigger:'—', desc:'对话生成的自动化', status:'草稿'};
  const bad = j.status === '异常';
  return [
    {id:'t', st:'ok', ms:8, note:'触发：' + j.trigger, in:{trigger:j.trigger}, out:{ok:true}},
    {id:'q', st: bad ? 'bad' : 'ok', ms: bad ? 3120 : 145,
     note: bad ? '接口超时，重试 2 次仍失败' : '命中 3 条',
     in:{condition:(j.desc || '').slice(0, 16)}, out: bad ? null : {matched:3},
     err: bad ? {code:'504 Gateway Timeout', msg:'上游接口响应超时', attempts:2,
       strategy:'重试 2 次，间隔 2 秒', then:'终止流程并告警',
       raw:'POST /api/query\nstatus: 504\nduration: 3120ms'} : null},
    {id:'w', st: bad ? 'skip' : 'ok', ms: bad ? 0 : 260,
     note: bad ? '上游失败，未执行' : '写入 3 条', in:{rows:3}, out: bad ? null : {written:3}},
    {id:'n', st: bad ? 'skip' : 'ok', ms: bad ? 0 : 190,
     note: bad ? '未执行' : '通知已发', in:{to:['主管']}, out:{sent:true}}
  ];
}

function logName(id, jobId){
  if (jobId === 'j1' || !jobId) return NODES[id] ? NODES[id].name : id;
  return SIMPLE_NAMES[id] || id;
}

function openLogs(jobId, runId){
  S._logJob = jobId || S.chatJobId || 'j1';
  if (S._logJob === 'new') S._logJob = S.newJob ? S.newJob.id : 'j1';
  const runs = runsOf(S._logJob);
  S.runId = runId || (runs.filter(r => r.st === 'ok')[0] || runs[0]).id;
  const job = JOBS.find(j => j.id === S._logJob) || (S.newJob || {});
  $('#logsSub').textContent = job.name || '';

  const picker = $('#runPicker');
  picker.innerHTML = runs.map(r => '<option value="' + r.id + '">' + r.at + ' · '
    + (r.st === 'bad' ? '失败' : '成功') + ' · ' + r.id + '</option>').join('');
  picker.value = S.runId;
  picker.disabled = runs.length < 2;
  picker.onchange = () => { S.runId = picker.value; paintRun(); };

  paintRun();
  $('#maskLogs').classList.add('on');
}

function currentRun(){
  const runs = runsOf(S._logJob);
  return runs.filter(r => r.id === S.runId)[0] || runs[0];
}

function paintRun(){
  const run = currentRun();
  const steps = (S._logJob === 'j1') ? (run.steps || RUN_OK) : genericSteps(S._logJob);
  S._steps = steps;
  S.logSel = (steps.filter(x => x.st === 'bad')[0]
    || steps.filter(x => x.st !== 'skip')[0] || steps[0]).id;
  S.detailTab = 'ai';
  $('#btnLogAsk').textContent = run.st === 'bad' ? '让 AI 分析这次失败' : '让 AI 看看这次运行';
  renderLogList(steps, S._logJob);
  renderLogDetail(steps, S._logJob, S.logSel);
}

function renderLogList(run, jobId){
  $('#logList').innerHTML = run.map(l => {
    const cls = l.st === 'ok' ? 'ok' : (l.st === 'bad' ? 'bad' : 'sk');
    return '<button class="log-item' + (S.logSel === l.id ? ' on' : '') + '" data-id="' + l.id + '">'
      + '<span class="dot ' + cls + '"></span>'
      + '<span class="log-main"><b>' + logName(l.id, jobId) + '</b><small>' + (l.note || '') + '</small></span>'
      + '<span class="log-ms">' + (l.ms ? l.ms + 'ms' : '跳过') + '</span></button>';
  }).join('');
  $('#logList').querySelectorAll('.log-item').forEach(b => b.addEventListener('click', () => {
    S.logSel = b.dataset.id;
    renderLogList(run, jobId);
    renderLogDetail(run, jobId, b.dataset.id);
  }));
}

function jstr(o){
  return JSON.stringify(o, null, 2).replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

function renderLogDetail(run, jobId, id){
  const step = run.filter(x => x.id === id)[0];
  if (!step) return;
  const nm = logName(id, jobId);
  let h = '<div style="font-size:13px;font-weight:500">' + nm + '</div>'
    + '<div style="font-size:11px;color:#8b97a8;margin:2px 0 10px">'
    + ((NODES[id] && NODES[id].sub) || '') + ' · ' + (step.ms ? step.ms + 'ms' : '未执行') + '</div>'
    + '<div class="dt-tabs"><button class="' + (S.detailTab === 'ai' ? 'on' : '') + '" data-tab="ai">AI 解读</button>'
    + '<button class="' + (S.detailTab === 'raw' ? 'on' : '') + '" data-tab="raw">原始数据</button></div>';

  if (S.detailTab === 'ai') {
    if (step.st === 'bad' && step.err) {
      h += '<div class="err-note"><b>' + step.err.code + '</b><br/>' + step.err.msg + '</div>'
        + '<div class="ai-note"><b>为什么停下：</b>这个节点设为「重试 ' + step.err.attempts
        + ' 次，间隔 2 秒」，仍未成功就按策略终止，没有把脏数据带到下一步。<br/><br/>'
        + '<b>接下来：</b>' + step.err.then + '</div>';
    } else if (step.st === 'skip') {
      h += '<div class="ai-note">这一支没有命中，运行时被跳过，不占耗时、不产生写操作。</div>';
    } else {
      h += '<div class="ai-note"><b>它做了什么：</b>' + (NODE_TEXT[id] || '按配置完成了这一步。') + '</div>';
      if (id === 'calc_diff') {
        h += '<div class="ai-note" style="background:#e9f7ee;border-color:#c9e8d4;color:#14532d">'
          + '<b>差集结果：</b>原职务带来的 采购部长；现在仍成立的 员工报销<br/>'
          + '→ 待收回 采购部长；待新增 无；保留 员工报销</div>';
      }
    }
  } else {
    if (step.in) h += '<div class="io-t">节点输入</div><pre class="code">' + jstr(step.in) + '</pre>';
    if (step.out) h += '<div class="io-t">节点输出</div><pre class="code">' + jstr(step.out) + '</pre>';
    if (step.err) h += '<div class="io-t">异常原始响应</div><pre class="code">' + jstr(step.err.raw) + '</pre>';
    if (!step.in && !step.out) h += '<div style="font-size:12px;color:#8b97a8;padding:10px 0">该节点未执行，没有输入输出</div>';
  }
  $('#logDetail').innerHTML = h;
  $('#logDetail').querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
    S.detailTab = b.dataset.tab;
    renderLogDetail(run, jobId, id);
  }));
}

/* ---------------- 全局运行记录 ---------------- */
function allRuns(){
  const list = RUNS.map(r => ({jobId:'j1', job:'员工任职自动分角色', id:r.id, at:r.at,
    st:r.st, ms:r.ms, src:r.src, steps:r.steps}));
  JOBS.filter(j => j.id !== 'j1' && j.runs > 0).forEach((j, i) => {
    list.push({jobId:j.id, job:j.name, id:'RUN-' + (7100 + i * 23), at:j.last,
      st: j.status === '异常' ? 'bad' : (j.status === '运行中' ? 'run' : 'ok'),
      ms: 260 + i * 91, src: j.trigger, steps:null});
  });
  return list;
}

function renderRuns(){
  const all = allRuns().filter(r => S.runFilter === 'all' || r.st === S.runFilter)
    .filter(r => !S.runKeyword || (r.job + r.id).indexOf(S.runKeyword) >= 0);
  $('#runCount').textContent = allRuns().length;
  $('#runList').innerHTML = all.map(r => {
    const cls = r.st === 'bad' ? 's-err' : (r.st === 'run' ? 's-run' : 's-pub');
    const label = r.st === 'bad' ? '失败' : (r.st === 'run' ? '运行中' : '成功');
    return '<div class="run-row" data-job="' + r.jobId + '" data-run="' + r.id + '">'
      + '<div class="run-job">' + r.job + '<small>' + r.src + '</small></div>'
      + '<div class="run-id">' + r.id + '</div>'
      + '<div class="run-at">' + r.at + '</div>'
      + '<div><span class="status ' + cls + '"><i></i>' + label + '</span></div>'
      + '<div class="run-ms">' + r.ms + 'ms</div>'
      + '<div class="job-actions"><button class="act">看日志</button></div></div>';
  }).join('') || '<div style="padding:40px;text-align:center;color:#8b97a8;font-size:12.5px">没有匹配的运行</div>';
  $('#runList').querySelectorAll('.run-row').forEach(row => row.addEventListener('click', () => {
    openLogs(row.dataset.job, row.dataset.run);
  }));
}

/* ---------------- 运行代码 ---------------- */
function flowJson(){
  const nodes = [];
  const push = id => {
    const m = NODES[id];
    if (!m) return;
    nodes.push({id:id, type:m.type, name:m.name, source:m.sub});
  };
  GROUPS.forEach(g => g.lanes ? g.lanes.forEach(l => l.forEach(push)) : g.nodes.forEach(push));
  return {
    code:'hr.position.role.auto', name:'员工任职自动分角色', version:'1.0.0',
    trigger:{type:'form_submit', app:'HR 人事', form:'任职变更单', when:'审核通过后', identity:'creator'},
    nodes:nodes,
    edges:EDGES.map(e => ({from:e[0], to:e[1]})),
    errorHandling:{workflow:'异常处置', notify:['HR 系统管理员','流程创建者'], dedupMinutes:10}
  };
}

function hlJson(s){
  const esc = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(/("(?:\\.|[^"\\])*")(\s*:)?/g, (m, p1, p2) => p2
      ? '<span class="json-key">' + p1 + '</span>' + p2
      : '<span class="json-str">' + p1 + '</span>')
    .replace(/(:\s*)(-?\d+(?:\.\d+)?)/g, '$1<span class="json-num">$2</span>')
    .replace(/\b(true|false|null)\b/g, '<span class="json-bool">$1</span>');
}

const JAVA = [
'package com.honyue.automation.hr;',
'',
'/** 员工任职自动分角色 —— 由对话生成，可读可核对 */',
'@Component',
'public class PositionRoleWorkflow {',
'',
'    private final RoleRuleService rules;',
'    private final RoleMemberService members;',
'    private final ArchiveService archive;',
'',
'    public PositionRoleWorkflow(RoleRuleService rules, RoleMemberService members, ArchiveService archive) {',
'        this.rules = rules; this.members = members; this.archive = archive;',
'    }',
'',
'    public ExecutionResult handle(PositionEvent event) {',
'        Employee emp = load(event.employeeNo());',
'',
'        if (event.isOnboard()) {',
'            List<String> entitled = rules.match(emp.position(), emp.status());',
'            List<String> toGrant = difference(entitled, members.of(emp.employeeNo()));',
'            members.grant(emp.employeeNo(), toGrant);',
'            archive.write(emp, toGrant, List.of());',
'            return ExecutionResult.ok(toGrant, List.of());',
'        }',
'',
'        // 职务变动：先算差集，再只动差集',
'        List<String> fromOld = rules.match(event.oldPosition(), emp.status());',
'        List<String> stillValid = rules.matchAll(emp);',
'        List<String> toRevoke = difference(fromOld, stillValid);',
'        List<String> toGrant = difference(rules.match(emp.position(), emp.status()),',
'                                          members.of(emp.employeeNo()));',
'',
'        members.revoke(emp.employeeNo(), toRevoke);',
'        members.grant(emp.employeeNo(), toGrant);',
'        archive.write(emp, toGrant, toRevoke);',
'        return ExecutionResult.ok(toGrant, toRevoke);',
'    }',
'',
'    private List<String> difference(List<String> left, List<String> right) {',
'        return left.stream().filter(r -> !right.contains(r)).toList();',
'    }',
'}'
].join('\n');

const CAPS = [
'本流程用到 5 个能力（能力与实现分离，换实现不动流程）',
'',
'1. hr.employee.load       读取员工与任职    -> HR 人事 · 员工信息表',
'2. role.rule.match       按职务匹配角色    -> 权限中心 · 角色规则表',
'3. role.source.diff      计算角色差集      -> 权限中心 · 角色来源表',
'4. role.member.apply     授予 / 收回角色   -> 权限中心 · 角色成员表（幂等写入）',
'5. hr.archive.notify     写档案并通知      -> HR 人事 / 消息中心',
'',
'契约示例（role.member.apply）：',
'{',
'  "input":  { "employeeNo": "E1002", "grant": [], "revoke": ["采购部长"] },',
'  "output": { "granted": 0, "revoked": 1, "skipped": 0 }',
'}'
].join('\n');

function openCode(jobId){
  $('#codeJson').innerHTML = hlJson(JSON.stringify(flowJson(), null, 2));
  $('#codeJava').textContent = JAVA;
  $('#codeCaps').textContent = CAPS;
  $('#maskCode').classList.add('on');
}
/* ---------------- 对话 ---------------- */
function addMsg(role, html){
  const w = document.createElement('div');
  w.className = 'msg ' + (role === 'me' ? 'me' : 'ai');
  w.innerHTML = '<div class="who">' + (role === 'me' ? '周' : 'A') + '</div>'
    + '<div>' + html + '</div>';
  $('#chatBody').appendChild(w);
  $('#chatBody').scrollTop = $('#chatBody').scrollHeight;
  return w;
}

function typing(){
  if ($('#typing')) return;
  const w = document.createElement('div');
  w.className = 'msg ai';
  w.id = 'typing';
  w.innerHTML = '<div class="who">A</div><div class="bubble"><div class="typing"><i></i><i></i><i></i></div></div>';
  $('#chatBody').appendChild(w);
  $('#chatBody').scrollTop = $('#chatBody').scrollHeight;
}
function stopTyping(){ const t = $('#typing'); if (t) t.remove(); }

function renderSugg(items){
  $('#sugg').innerHTML = items.map(t => '<button>' + t + '</button>').join('');
  $('#sugg').querySelectorAll('button').forEach(b => b.addEventListener('click', () => send(b.textContent)));
}

function openChat(jobId, seedText){
  S.chatJobId = jobId;
  $('#chatBody').innerHTML = '';
  $('#scrim').classList.add('on');
  $('#drawer').classList.add('on');
  const isNew = jobId === 'new';
  const job = isNew ? null : JOBS.find(j => j.id === jobId);

  if (isNew) {
    $('#chatTitle').textContent = '新建自动化';
    $('#chatSub').textContent = '描述规则，我生成并试跑';
    S.newStage = 'clarify';
  S.newSeed = seedText || '';
    addMsg('ai', '<div class="bubble">好，我们把这件事变成一条能跑的自动化。'
      + '<br/><br/>为了不生成一条“看起来对、实际跑不通”的流程，我需要确认两点：<b>什么时候触发</b>、以及<b>要动哪个系统的数据</b>。</div>');
    if (seedText) addMsg('me', '<div class="bubble">' + esc(seedText) + '</div>');
    setTimeout(() => askTrigger(seedText), 620);
    renderSugg(['我要改需求', '这类流程有模板吗']);
    return;
  }

  $('#chatTitle').textContent = job.name;
  $('#chatSub').textContent = job.status + ' · 已运行 ' + job.runs + ' 次 · 成功率 ' + job.ok;

  if (job.id === 'j1') {
    addMsg('me', '<div class="bubble">员工入职后按职务自动分配角色；职务变动时，只收回原职务带来的角色，保留其他仍符合条件的</div>');
    addMsg('ai', '<div class="bubble">我按两段拆：<b>入职按职务给角色</b>，<b>变动按来源收角色</b>。'
      + '关键是第二步不能把旧职务的角色全收掉，得先算差集。</div>' + summaryCard('j1'));
    addMsg('ai', '<div class="bubble">试跑通过了：12/01 入职授予「员工报销」「采购部长」；12/20 卸任只收回「采购部长」，'
      + '「员工报销」因为在职规则仍命中而保留。已发布，正在监听任职变更单。</div>');
    addMsg('ai', '<div class="evt"><span class="evt-dot"></span>'
      + '<span><b>12/20 09:12</b> 自动运行成功 · 861ms · 收回「采购部长」，保留「员工报销」'
      + ' <button class="evt-link" data-card="logs">看日志</button></span></div>');
    bindCardActions();
    renderSugg(['加一步主管审批', '最近失败变多了，帮我看看', '为什么保留员工报销', '看最近一次运行']);
  } else {
    addMsg('ai', '<div class="bubble">这条流程当前是 <b>' + job.status + '</b>，触发方式：' + job.trigger
      + (job.runs ? '，已运行 ' + job.runs + ' 次。' : '。') + '<br/><br/>你想调整什么？直接说规则就行，不用找节点。</div>');
    renderSugg(['帮我看看最近运行情况', '加一条失败告警', '改一下触发时间', '看流程结构']);
  }
}

function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

function summaryCard(id){
  const nodes = id === 'j1' ? countNodes('j1') : 4;
  return '<div class="card">'
    + '<div class="card-h">配置摘要<span class="tag">待确认</span></div>'
    + '<div class="card-b">'
    + '<div class="kv"><span class="k">触发</span><span class="v"><b>任职变更单 · 审核通过后</b></span></div>'
    + '<div class="kv"><span class="k">步骤</span><span class="v">读取 → 判断 → 分支计算 → 授权 → 归档（' + nodes + ' 个节点）</span></div>'
    + '<div class="kv"><span class="k">涉及</span><span class="v">HR 人事、权限中心、消息通知</span></div>'
    + '<div class="kv"><span class="k">写操作</span><span class="v">2 处，均以「工号+角色」幂等</span></div>'
    + '</div>'
    + '<div class="card-f">'
    + '<button class="mini p" data-card="preview">流程预览</button>'
    + '<button class="mini" data-card="code">运行代码</button>'
    + '<button class="mini" data-card="test">试运行</button>'
    + '</div></div>';
}

function bindCardActions(){
  $$('#chatBody [data-card]').forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.card;
    if (a === 'preview') openPreview(S.chatJobId);
    if (a === 'code') openCode(S.chatJobId);
    if (a === 'test') runTest();
    if (a === 'gen') generateNew();
    if (a === 'publish') publishNew();
    if (a === 'logs') openLogs(S.chatJobId, 'RUN-8654');
    if (a === 'apply') applyFix();
  }));
}

/* --- 新建流程：澄清 → 生成 → 试跑 → 发布 --- */
function askTrigger(seedText){
  stopTyping();
  const txt = seedText || '你描述的这件事';
  addMsg('ai', '<div class="bubble">明白了。要把「' + esc(txt.slice(0, 26)) + (txt.length > 26 ? '…' : '')
    + '」做成自动化，先定<b>触发时机</b>——这决定流程什么时候醒过来。</div>'
    + '<div class="opt">'
    + '<button data-trig="单据提交后触发"><b>某张单据提交或审核通过后</b><small>最常见：入职、调岗、离职这类业务动作</small></button>'
    + '<button data-trig="每天定时触发"><b>按时间自动跑</b><small>每天 / 每周 / 每月，例如到期提醒</small></button>'
    + '<button data-trig="手动触发"><b>我手动点一下才跑</b><small>批量处理、一次性任务</small></button>'
    + '</div>');
  $$('#chatBody [data-trig]').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.trig;
    S.newTrigger = t;
    addMsg('me', '<div class="bubble">' + t + '</div>');
    setTimeout(() => afterTrigger(t, seedText), 520);
  }));
}

function afterTrigger(trig, seedText){
  stopTyping();
  S.newStage = 'generated';
  const steps = trig.indexOf('单据') >= 0
    ? '读取 → 校验 → 写入 → 通知'
    : '筛选对象 → 执行 → 通知';
  addMsg('ai', '<div class="bubble">可以了。我按「' + trig + '」生成一条流程，结构是这样：</div>'
    + '<div class="card"><div class="card-h">配置摘要<span class="tag">待确认</span></div>'
    + '<div class="card-b">'
    + '<div class="kv"><span class="k">触发</span><span class="v"><b>' + trig + '</b></span></div>'
    + '<div class="kv"><span class="k">步骤</span><span class="v">' + steps + '</span></div>'
    + '<div class="kv"><span class="k">涉及</span><span class="v">推测为 2 个应用，可在预览里核对</span></div>'
    + '<div class="kv"><span class="k">写操作</span><span class="v">1 处，按业务主键幂等</span></div>'
    + '</div><div class="card-f">'
    + '<button class="mini p" data-card="gen">生成到我的自动化</button>'
    + '<button class="mini" data-card="preview">先看流程结构</button>'
    + '</div></div>');
  bindCardActions();
}

function generateNew(){
  if (S.newJob) { toast('已经生成过了'); return; }
  const name = (document.querySelector('#chatBody .bubble') ? '新建自动化' : '新建自动化');
  const raw = (S.newSeed || '新建自动化').replace(/[，。；、,.;]/g, '');
  const nm = raw.length > 12 ? raw.slice(0, 12) + '…' : raw;
  S.newJob = {
    id: 'j' + (JOBS.length + 1), name: nm, desc: '由对话生成，等待试跑验证',
    trigger: S.newTrigger || '单据提交后触发', status: '草稿', last: '—', runs: 0, ok: '—',
    ico: nm.slice(0, 1), color: '#2f6bff'
  };
  JOBS.unshift(S.newJob);
  renderJobs(S.newJob.id);
  S.newStage = 'generated';
  addMsg('ai', '<div class="bubble">已放到列表第一位，当前是<b>草稿</b>。别急着上线——先试跑一次看结果对不对。</div>'
    + '<div class="card"><div class="card-h">下一步<span class="tag warn">未验证</span></div>'
    + '<div class="card-b"><div class="line"><span class="mk">·</span><span>用样例数据试跑，确认写入结果</span></div>'
    + '<div class="line"><span class="mk">·</span><span>试跑通过后再发布，流程才会开始监听</span></div></div>'
    + '<div class="card-f"><button class="mini p" data-card="test">试运行</button>'
    + '<button class="mini" data-card="preview">看流程</button>'
    + '<button class="mini" data-card="code">看代码</button></div></div>');
  bindCardActions();
}

function runTest(){
  typing();
  setTimeout(() => {
    stopTyping();
    addMsg('ai', '<div class="bubble">用一条样例数据跑完了。</div>'
      + '<div class="card"><div class="card-h">试运行结果<span class="tag ok">通过</span></div>'
      + '<div class="card-b">'
      + '<div class="line"><span class="mk">✓</span><span>4 个节点全部执行，耗时 1.2s</span></div>'
      + '<div class="line"><span class="mk">✓</span><span>写入 1 条记录，幂等键校验通过</span></div>'
      + '<div class="line"><span class="mk">·</span><span>通知已发送给 2 人（实测未发，仅模拟）</span></div>'
      + '</div><div class="card-f">'
      + '<button class="mini" data-card="logs">看运行日志</button>'
      + '<button class="mini p" data-card="publish">发布上线</button>'
      + '</div></div>');
    bindCardActions();
  }, 1100);
}

function publishNew(){
  if (!S.newJob) return;
  S.newJob.status = '已发布';
  S.newJob.desc = '由对话生成，已通过试运行';
  renderJobs(S.newJob.id);
  addMsg('ai', '<div class="bubble">已发布，从现在起会自动触发。列表里状态变成<b>已发布</b>，之后每一次运行都能在「运行日志」里回看。</div>');
  toast('已发布');
}

function applyFix(){
  addMsg('ai', '<div class="bubble">已经改了：把「读取员工信息」的重试从 3 次提到 5 次、间隔 2 秒，'
    + '并加了一条降级——连续失败时先用上一次快照继续，不再直接终止。<br/><br/>'
    + '这类调整只会影响这一次配置，不需要你去找节点。</div>');
  toast('已按建议调整配置');
}

/* --- 对话路由 --- */
function send(text){
  const v = (text || '').trim();
  if (!v) return;
  addMsg('me', '<div class="bubble">' + esc(v) + '</div>');
  $('#chatInput').value = '';
  typing();
  setTimeout(() => handle(v), 760);
}

function handle(v){
  stopTyping();
  const isNew = S.chatJobId === 'new';

  if (isNew) {
    if (/模板/.test(v)) {
      addMsg('ai', '<div class="bubble">有几类常见模板：<b>单据动作类</b>（入职/调岗/离职）、'
        + '<b>到期提醒类</b>（合同、试用期、证照）、<b>阈值预警类</b>（库存、额度）、<b>超时催办类</b>。'
        + '<br/><br/>你说业务规则就行，模板只是我生成时的参照。</div>');
      renderSugg(['按单据动作生成', '按到期提醒生成']);
      return;
    }
    if (/改需求|换/.test(v)) {
      addMsg('ai', '<div class="bubble">那直接说新的规则，我重新生成一版。旧草稿会保留在列表里。</div>');
      return;
    }
    addMsg('ai', '<div class="bubble">收到。那还需要确认触发方式——上面那三个选项点一个，我就往下走。</div>');
    askTrigger(v);
    return;
  }

  if (/审批/.test(v)) {
    if (S.addedApprove) { addMsg('ai', '<div class="bubble">已经在归档前有「主管审批」了，同一位置不重复加。</div>'); return; }
    S.addedApprove = true;
    const mg = GROUPS.filter(g => g.nodes && g.nodes.indexOf('merge') >= 0)[0];
    if (mg) mg.nodes.push('approve');
    const i = EDGES.findIndex(e => e[0] === 'merge' && e[1] === 'archive');
    if (i >= 0) EDGES.splice(i, 1, ['merge','approve'], ['approve','archive']);
    addMsg('ai', '<div class="bubble">加好了，放在<b>汇合之后、归档之前</b>——两条分支都算完、确认要改权限了，再请直属主管点头。'
      + '24 小时没处理会挂起，不会悄悄跳过。</div>'
      + '<div class="card"><div class="card-h">变更记录<span class="tag">已应用</span></div>'
      + '<div class="card-b"><div class="line"><span class="mk">+</span><span>新增节点：主管审批（直属主管）</span></div>'
      + '<div class="line"><span class="mk">·</span><span>节点数 10 → 11</span></div>'
      + '<div class="line"><span class="mk">·</span><span>影响：职务变动会多一步人工确认</span></div></div>'
      + '<div class="card-f"><button class="mini" data-card="preview">看现在的流程</button></div></div>');
    bindCardActions();
    renderSugg(['试跑一下这次改动', '为什么放在这一步']);
    return;
  }

  if (/失败|异常|分析|看看/.test(v)) {
    addMsg('ai', '<div class="bubble">我看了最近 3 天：运行 <b>42 次</b>，失败 <b>4 次</b>（9.5%）。'
      + '四次失败全部集中在同一个节点——<b>读取员工信息</b>，都是 HR 服务 504 超时，且都在 07:00–08:00 之间。'
      + '<br/><br/>不是规则错了，是那个时段 HR 网关有抖动。建议这样调：</div>'
      + '<div class="card"><div class="card-h">调整建议<span class="tag warn">3 条</span></div>'
      + '<div class="card-b">'
      + '<div class="line"><span class="mk">1</span><span>把该节点重试 3 次 → <b>5 次</b>，间隔 2 秒</span></div>'
      + '<div class="line"><span class="mk">2</span><span>连续失败时先用上一次快照继续，不直接终止</span></div>'
      + '<div class="line"><span class="mk">3</span><span>告警合并为 10 分钟一条，避免刷屏</span></div>'
      + '</div><div class="card-f">'
      + '<button class="mini p" data-card="apply">按建议调整</button>'
      + '<button class="mini" data-card="logs">看失败样本</button>'
      + '</div></div>');
    bindCardActions();
    renderSugg(['调整后会影响正在跑的实例吗', '看最近一次成功运行']);
    return;
  }

  if (/为什么|保留/.test(v)) {
    addMsg('ai', '<div class="bubble">因为「员工报销」不是职务给的，是<b>“正式员工且在职”</b>这条规则给的。'
      + '周岚卸任部长后仍然是正式员工、仍在采购部任职，这条规则依然成立，所以必须保留。'
      + '<br/><br/>如果直接把「采购部部长」名下的角色全收回，就会把她还在享受的报销权限一起收掉——这是这个场景最容易踩的坑。</div>');
    return;
  }

  if (/日志|运行记录|最近一次/.test(v)) {
    addMsg('ai', '<div class="bubble">最近一次是 12/20 09:12，成功。我打开给你看，左边点节点能看输入输出。</div>');
    openLogs(S.chatJobId);
    return;
  }

  if (/预览|结构|流程/.test(v)) {
    addMsg('ai', '<div class="bubble">这是只读预览，节点和连线是生成结果，不能在这里改。</div>');
    openPreview(S.chatJobId);
    return;
  }

  if (/代码/.test(v)) {
    addMsg('ai', '<div class="bubble">生成物在这里：定义 JSON、运行代码、用到的能力清单。</div>');
    openCode(S.chatJobId);
    return;
  }

  if (/告警/.test(v)) {
    addMsg('ai', '<div class="bubble">加上了：流程级错误处理，失败时通知<b>HR 系统管理员</b>与<b>你</b>，'
      + '同一流程 10 分钟内合并为一条。写操作重试前会先校验幂等。</div>');
    return;
  }

  if (/触发时间|改一下/.test(v)) {
    addMsg('ai', '<div class="bubble">现在的触发是「任职变更单 · 审核通过后」。你想改成什么？'
      + '<br/><br/>可选：<b>提交即触发</b>（更快，但可能捕到未生效单据）或 <b>生效日当天 08:00</b>（更稳）。</div>'
      + '<div class="opt"><button data-trig="提交即触发"><b>提交即触发</b><small>时效更快，需容忍草稿单据</small></button>'
      + '<button data-trig="生效日当天 08:00"><b>生效日 08:00 触发</b><small>只在真正生效时执行</small></button></div>');
    $$('#chatBody [data-trig]').forEach(b => b.addEventListener('click', () => {
      addMsg('me', '<div class="bubble">' + b.dataset.trig + '</div>');
      setTimeout(() => {
        addMsg('ai', '<div class="bubble">已改为「' + b.dataset.trig + '」。下次生效的单据会按新触发走。</div>');
        toast('触发条件已更新');
      }, 520);
    }));
    return;
  }

  if (/改|调整|加|改规则/.test(v)) {
    addMsg('ai', '<div class="bubble">可以。常见三种改法，你说一句我就改：</div>'
      + '<div class="opt">'
      + '<button data-say="加一步主管审批"><b>加一步人工确认</b><small>例如归档前让主管点头</small></button>'
      + '<button data-say="改一下触发时间"><b>改触发条件</b><small>什么时候开始跑</small></button>'
      + '<button data-say="加一条失败告警"><b>加失败告警</b><small>出问题通知谁</small></button>'
      + '</div>');
    $$('#chatBody [data-say]').forEach(b => b.addEventListener('click', () => send(b.dataset.say)));
    return;
  }

  addMsg('ai', '<div class="bubble">收到。我可以直接改规则、加步骤、查日志、分析失败原因。'
    + '你也可以点上面的快捷问题试试。</div>');
}

/* ---------------- 初始化 ---------------- */
function init(){
  renderJobs();
  renderSugg([]);

  $('#heroSend').addEventListener('click', () => {
    const v = $('#heroInput').value.trim();
    if (!v) { $('#heroInput').focus(); return; }
    $('#heroInput').value = '';
    openChat('new', v);
  });
  $('#heroInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#heroSend').click(); }
  });
  $$('#heroChips button').forEach(b => b.addEventListener('click', () => {
    $('#heroInput').value = b.dataset.fill;
    $('#heroInput').focus();
  }));

  $('#filters').querySelectorAll('.f').forEach(b => b.addEventListener('click', () => {
    $('#filters').querySelectorAll('.f').forEach(x => x.classList.remove('on'));
    b.classList.add('on');
    S.filter = b.dataset.f;
    renderJobs();
  }));
  $('#jobSearch').addEventListener('input', e => { S.keyword = e.target.value; renderJobs(); });
  $('#runFilters').querySelectorAll('.f').forEach(b => b.addEventListener('click', () => {
    $('#runFilters').querySelectorAll('.f').forEach(x => x.classList.remove('on'));
    b.classList.add('on');
    S.runFilter = b.dataset.rf;
    renderRuns();
  }));
  $('#runSearch').addEventListener('input', e => { S.runKeyword = e.target.value; renderRuns(); });
  renderRuns();

  $('#chatSend').addEventListener('click', () => send($('#chatInput').value));
  $('#chatInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send($('#chatInput').value); }
  });
  $('#chatMenuBtn').addEventListener('click', e => {
    e.stopPropagation();
    $('#chatMenu').classList.toggle('on');
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#chatMenu') && e.target.id !== 'chatMenuBtn') {
      $('#chatMenu').classList.remove('on');
    }
  });
  $$('#chatMenu [data-m]').forEach(b => b.addEventListener('click', () => {
    const m = b.dataset.m;
    $('#chatMenu').classList.remove('on');
    if (S.chatJobId === 'new' && !S.newJob) { toast('先生成流程，再看它长什么样'); return; }
    if (m === 'preview') openPreview(S.chatJobId);
    if (m === 'code') openCode(S.chatJobId);
    if (m === 'logs') openLogs(S.chatJobId);
    if (m === 'version') toast('版本与变更对比在下一版提供');
  }));

  $('#chatClose').addEventListener('click', () => {
    $('#drawer').classList.remove('on');
    $('#scrim').classList.remove('on');
  });
  $('#scrim').addEventListener('click', () => {
    $('#drawer').classList.remove('on');
    $('#scrim').classList.remove('on');
  });

  $$('[data-close]').forEach(b => b.addEventListener('click', () => {
    $('#' + b.dataset.close).classList.remove('on');
  }));
  $$('.mask').forEach(m => m.addEventListener('click', e => { if (e.target === m) m.classList.remove('on'); }));
  $$('.code-tabs button').forEach(b => b.addEventListener('click', () => {
    $$('.code-tabs button').forEach(x => x.classList.remove('on'));
    b.classList.add('on');
    $$('.code-pane').forEach(p => p.classList.remove('on'));
    $('#pane' + b.dataset.code.charAt(0).toUpperCase() + b.dataset.code.slice(1)).classList.add('on');
  }));
  $('#btnCopyCode').addEventListener('click', () => {
    const txt = JSON.stringify(flowJson(), null, 2);
    if (navigator.clipboard) navigator.clipboard.writeText(txt);
    toast('流程定义已复制');
  });
  $('#btnLogAsk').textContent = '让 AI 看看这次运行';
  $('#btnLogAsk').addEventListener('click', () => {
    $('#maskLogs').classList.remove('on');
    openChat('j1');
    setTimeout(() => send('最近失败变多了，帮我看看'), 420);
  });
  $('#nav') && null;
  document.querySelectorAll('.nav-item').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach(x => x.classList.remove('on'));
    b.classList.add('on');
    const name = b.textContent.trim();
    if (name === '运行记录') {
      $('#jobsPage').style.display = 'none';
      $('#runsPage').style.display = '';
      document.querySelector('.hero').style.display = 'none';
      renderRuns();
    } else if (name === '自动化任务') {
      $('#runsPage').style.display = 'none';
      $('#jobsPage').style.display = '';
      document.querySelector('.hero').style.display = '';
    } else {
      toast('原型只实现了「自动化任务」与「运行记录」两页');
    }
  }));
}

init();