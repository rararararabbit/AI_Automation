#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给 AI 工作流页补欢迎页/空状态与多状态（草稿 → 触发 → 生成 → 试跑 → 发布）。"""
import io
import sys

SRC = 'ai-workflow-page.src.html'
text = io.open(SRC, encoding='utf-8').read()


def rep(old, new):
    global text
    count = text.count(old)
    if count != 1:
        sys.stderr.write('ANCHOR NOT UNIQUE (%d): %s\n' % (count, old[:90].replace('\n', '\\n')))
        sys.exit(1)
    text = text.replace(old, new, 1)


def rep_between(start, end, new):
    global text
    if text.count(start) != 1:
        sys.stderr.write('START NOT UNIQUE (%d): %s\n' % (text.count(start), start[:90]))
        sys.exit(1)
    if text.count(end) != 1:
        sys.stderr.write('END NOT UNIQUE (%d): %s\n' % (text.count(end), end[:90]))
        sys.exit(1)
    a = text.index(start)
    b = text.index(end)
    if b <= a:
        sys.stderr.write('ORDER ERROR: %s\n' % start[:60])
        sys.exit(1)
    text = text[:a] + new + text[b:]


# ---------------------------------------------------------------- 1. CSS
CSS = r'''.aw-top-title{display:flex;align-items:baseline;gap:8px;min-width:0}
.aw-top-title strong{font-size:14px;font-weight:600;white-space:nowrap}
.aw-top-title span{font-size:12px;color:var(--yd-tertiary,#6b7280);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aw-menu-sep{height:1px;margin:4px;background:var(--yd-line,#d1d5db)}
.aw-work[hidden],.aw-drawer[hidden]{display:none}
.aw-welcome{flex:1;min-height:0;overflow:auto;padding:32px 24px 48px}
.aw-welcome[hidden]{display:none}
.aw-hero{text-align:center;padding:6px 0 26px}
.aw-hero h1{margin:0;font-size:20px;font-weight:500;letter-spacing:-.2px}
.aw-hero p{margin:7px 0 0;font-size:12px;color:var(--yd-tertiary,#6b7280)}
.aw-composer{margin:18px auto 0;max-width:760px;padding:12px 14px 10px;border:1px solid var(--yd-control-line,#bbb);border-radius:var(--yd-radius-md,8px);background:var(--yd-surface,#fff);box-shadow:0 2px 10px rgba(15,23,42,.05)}
.aw-composer:focus-within{border-color:var(--yd-control-focus,#3b82f6);box-shadow:0 0 0 4px rgba(59,130,246,.09)}
.aw-composer textarea{display:block;width:100%;min-height:52px;padding:0;border:0;outline:0;resize:none;background:transparent;color:var(--yd-ink,#111827);font:inherit;font-size:13px;line-height:1.6}
.aw-composer textarea::placeholder{color:var(--yd-tertiary,#6b7280)}
.aw-composer-foot{display:flex;align-items:center;gap:8px;margin-top:6px}
.aw-composer-foot .aw-spacer{flex:1}
.aw-composer-foot .aw-hint{margin:0}
.aw-chips{display:flex;flex-wrap:wrap;gap:7px;justify-content:center;margin-top:14px}
.aw-chips button{height:26px;padding:0 11px;border:1px solid var(--yd-control-line,#bbb);border-radius:999px;background:var(--yd-surface,#fff);color:var(--yd-control-text,#505766);font-size:12px;cursor:pointer}
.aw-chips button:hover{border-color:var(--yd-control-line-hover,#888);color:var(--yd-control-text-hover,#373c47)}
.aw-list{margin:14px auto 0;max-width:1120px}
.aw-list-head{display:flex;align-items:center;gap:12px;margin-bottom:10px;flex-wrap:wrap}
.aw-list-head h2{display:flex;align-items:center;gap:7px;margin:0;font-size:14px;font-weight:500}
.aw-list-tools{margin-left:auto;display:flex;align-items:center;gap:10px}
.aw-filters{display:flex;padding:2px;border-radius:var(--yd-radius-md,8px);background:#eef1f6}
.aw-filters button{height:26px;padding:0 11px;border:0;border-radius:var(--yd-radius-sm,4px);background:transparent;color:var(--yd-secondary,#374151);font-size:12px;cursor:pointer}
.aw-filters button[aria-pressed=true]{background:var(--yd-surface,#fff);color:var(--yd-ink,#111827);font-weight:600;box-shadow:0 1px 2px rgba(15,23,42,.07)}
.aw-search{width:180px;height:30px;padding:0 10px;font-size:12px}
.aw-rows{border:1px solid var(--yd-line,#d1d5db);border-radius:var(--yd-radius-md,8px);background:var(--yd-surface,#fff);overflow:hidden}
.aw-row{display:grid;grid-template-columns:36px minmax(220px,1fr) 168px 92px 132px auto;align-items:center;gap:14px;padding:14px 18px;border-bottom:1px solid var(--yd-line,#d1d5db);cursor:pointer}
.aw-row:last-child{border-bottom:0}
.aw-row:hover{background:var(--yd-control-hover,#f3f5f9)}
.aw-row-ico{display:grid;place-items:center;width:36px;height:36px;border-radius:var(--yd-radius-md,8px);background:var(--yd-control-focus,#3b82f6);color:#fff;font-size:12px;font-weight:600}
.aw-row-ico[data-tone=success]{background:var(--yd-success,#10b981)}
.aw-row-ico[data-tone=warning]{background:var(--yd-warning,#f59e0b)}
.aw-row-ico[data-tone=danger]{background:var(--yd-danger,#ff3b30)}
.aw-row-ico[data-tone=muted]{background:var(--yd-tertiary,#6b7280)}
.aw-row-main{min-width:0}
.aw-row-name{font-size:13px;font-weight:600;line-height:1.4}
.aw-row-desc{margin-top:3px;font-size:12px;color:var(--yd-tertiary,#6b7280);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aw-row-cell{font-size:12px;color:var(--yd-secondary,#374151);line-height:1.5}
.aw-row-cell span{display:block;font-size:12px;color:var(--yd-tertiary,#6b7280)}
.aw-row-status{display:flex}
.aw-row-actions{display:flex;gap:6px;justify-content:flex-end}
.aw-row-bar{grid-column:1/-1;height:2px;margin-top:-4px;border-radius:2px;background:#eef1f6;overflow:hidden}
.aw-row-bar i{display:block;width:38%;height:100%;border-radius:2px;background:var(--yd-control-focus,#3b82f6);animation:aw-slide 1.6s ease-in-out infinite}
@keyframes aw-slide{0%{margin-left:-30%}100%{margin-left:100%}}
.aw-list-foot{margin-top:12px;font-size:12px;color:var(--yd-tertiary,#6b7280);text-align:center}
.aw-node[data-status=run]{border-color:var(--yd-control-focus,#3b82f6)}
.aw-node-state[data-tone=info]{color:var(--yd-control-focus,#3b82f6)}
.aw-opt{display:flex;flex-direction:column;gap:6px;margin-top:8px}
.aw-opt button{padding:8px 11px;border:1px solid var(--yd-control-line,#bbb);border-radius:var(--yd-radius-sm,4px);background:var(--yd-surface,#fff);color:var(--yd-secondary,#374151);font-size:12px;text-align:left;cursor:pointer}
.aw-opt button:hover{border-color:var(--yd-control-focus,#3b82f6);color:var(--yd-control-focus,#3b82f6);background:var(--yd-control-selected,#eff6ff)}
.aw-opt button b{display:block;margin-bottom:2px;font-size:12px;font-weight:600;color:var(--yd-ink,#111827)}
.aw-opt button small{font-size:12px;color:var(--yd-tertiary,#6b7280)}
@media (max-width:1180px){
  .aw-row{grid-template-columns:36px minmax(0,1fr) auto;row-gap:8px}
  .aw-row-cell{display:none}
  .aw-row-actions{grid-column:2 / 4;justify-content:flex-start}
}
'''
rep('@keyframes aw-blink{0%,80%,100%{opacity:.25}40%{opacity:1}}',
    CSS + '@keyframes aw-blink{0%,80%,100%{opacity:.25}40%{opacity:1}}')

# ---------------------------------------------------------------- 2. 列表字段
rep("status: '草稿', online: null, draft: true, owner: '周敏',",
    "status: '草稿', online: null, draft: true, owner: '周敏',\n"
    "    desc: '金额超过 10 万的高风险订单先由采购经理复核，通过后通知发起人', icon: '采', iconTone: 'info', runCount: 0, okRate: '—', lastRun: '—',")
rep("status: '已发布', online: 'V1.2', draft: false, owner: '林岚',",
    "status: '已发布', online: 'V1.2', draft: false, owner: '林岚',\n"
    "    desc: '入职按职务分配角色；职务变动只收回原职务带来的角色', icon: '人', iconTone: 'success', runCount: 128, okRate: '99.2%', lastRun: '12/20 09:12',")

# ---------------------------------------------------------------- 3. 流程工厂 + 新流程
FLOWS = r'''  function makeFlow(spec) {
    var steps = spec.steps;
    var nodes = steps.map(function (step, index) {
      var prev = index > 0 ? steps[index - 1] : null;
      var inputs = prev ? [{ label: step.input || prev.outputs[0], from: 'n' + index, field: prev.outputs[0] }] : [];
      return makeNode('n' + (index + 1), index + 1, step.name, step.type, step.desc, step.basis, step.text || step.desc, step.outputs, inputs);
    });
    var edges = [];
    for (var i = 0; i < nodes.length - 1; i++) {
      var edge = { from: nodes[i].id, to: nodes[i + 1].id };
      if (spec.edgeLabels && spec.edgeLabels[i]) edge.label = spec.edgeLabels[i];
      edges.push(edge);
    }
    return {
      key: spec.key, code: spec.code, name: spec.name, domain: spec.domain,
      status: spec.status, online: spec.online || null, draft: spec.status === '草稿', owner: spec.owner,
      desc: spec.desc, icon: spec.icon, iconTone: spec.iconTone || 'info',
      runCount: spec.runCount || 0, okRate: spec.okRate || '—', lastRun: spec.lastRun || '—',
      trigger: spec.trigger, runIdentity: spec.runIdentity, dataScope: spec.dataScope,
      writeCount: spec.writeCount, idempotentKey: spec.idempotentKey,
      contract: spec.contract, contractConfirmed: !!spec.contractConfirmed,
      nodes: nodes,
      columns: nodes.map(function (n) { return [n.id]; }),
      edges: edges,
      groups: spec.groups || [
        { title: '触发器', nodes: ['n1'] },
        { title: '业务处理', nodes: ['n2', 'n3'] },
        { title: '通知与归档', nodes: ['n4'] }
      ],
      issues: spec.issues || [],
      sims: spec.sims || [],
      simQueue: spec.simQueue || [],
      versions: spec.versions,
      runs: spec.runs || [],
      changes: [],
      suggestions: spec.suggestions || ['确认自动化契约', '跑一遍仿真', '看流程结构', '看最近一次运行']
    };
  }

  var flow3 = makeFlow({
    key: 'flow-3', code: 'AF-2026-003', name: '库存低于安全库存自动补货', domain: '供应链',
    status: '异常', online: 'V1.4', owner: '周敏',
    desc: '命中安全库存时生成补货申请并推送采购', icon: '库', iconTone: 'danger',
    runCount: 212, okRate: '94.3%', lastRun: '12/20 07:05',
    trigger: '库存变动后', runIdentity: '发起人', dataScope: '库存管理·本仓库物料',
    writeCount: 1, idempotentKey: '物料编码+仓库',
    contract: { need: '库存低于安全库存时自动生成补货申请', condition: '可用库存 < 安全库存', boundary: '安全库存为空 / 补货申请已存在' },
    contractConfirmed: true,
    steps: [
      { name: '库存变动触发', type: '触发', desc: '监听库存变动事件', basis: '库存变动后触发', text: '流程起点。库存数量变化的这一刻把流程叫醒。', outputs: ['物料编码', '仓库', '可用库存'] },
      { name: '读取安全库存', type: '查询', desc: '按物料与仓库读取安全库存', basis: '安全库存读取规则', text: '按物料编码和仓库读取安全库存；取不到时不猜，直接记为待处理问题。', outputs: ['安全库存', '缺口数量'], input: '物料编码' },
      { name: '判断是否补货', type: '判断', desc: '可用库存低于安全库存才继续', basis: '补货判定规则', text: '可用库存小于安全库存才生成补货申请；等于阈值按边界处理。', outputs: ['是否补货', '缺口数量'], input: '可用库存' },
      { name: '生成补货申请', type: '处理', desc: '生成补货申请并推送采购', basis: '补货申请生成规则', text: '按缺口数量生成补货申请，以「物料编码+仓库」幂等，重复执行不会写第二条。', outputs: ['补货申请编号', '通知状态'], input: '缺口数量' }
    ],
    issues: [{ id: 'i-1', no: 'ISS-001', type: '边界', desc: '安全库存为空时未定义处理方式', scope: '读取安全库存节点', status: '待处理' }],
    sims: [{ batch: 'SIM-001', sample: '物料 M-2041 可用 12 / 安全 30', boundary: '正常', assert: '通过', duration: '1.1 秒', io: '缺口 18 → 补货申请 PR-2026-0881 → 已推送采购', cover: ['n1', 'n2', 'n3', 'n4'], audit: 'SIM-001 · 周敏 · 2026-12-18 15:20' }],
    simQueue: [{ batch: 'SIM-002', sample: '物料 M-2041 安全库存为空', boundary: '空值', assert: '未通过', duration: '0.7 秒', io: '安全库存为空 → 判定规则未定义（ISS-001）', cover: ['n1', 'n2'], audit: 'SIM-002 · 当前用户 · 刚刚' }],
    versions: [
      { no: 'V1.0', type: '新建', desc: '建立库存补货流程', by: '周敏', at: '2026-10-18 09:30' },
      { no: 'V1.4', type: '发布', desc: '增加幂等键与通知', by: '周敏', at: '2026-12-02 14:10' }
    ],
    runs: [
      { no: 'RUN-8702', status: '失败', startedAt: '2026-12-20 07:05', duration: '6204 毫秒', source: '库存变动 M-2041', identity: '发起人', logs: [
        { name: '库存变动触发', type: '触发', status: '成功', duration: '28 毫秒', input: '库存变动 M-2041', output: '物料编码、仓库、可用库存', error: '—' },
        { name: '读取安全库存', type: '查询', status: '失败', duration: '6176 毫秒', input: '物料编码 M-2041', output: '—', error: '504 Gateway Timeout，重试 3 次后仍失败' },
        { name: '判断是否补货', type: '判断', status: '跳过', duration: '0 毫秒', input: '—', output: '—', error: '上游节点失败，未执行' },
        { name: '生成补货申请', type: '处理', status: '跳过', duration: '0 毫秒', input: '—', output: '—', error: '上游节点失败，未执行' }
      ] },
      { no: 'RUN-8690', status: '成功', startedAt: '2026-12-20 06:40', duration: '912 毫秒', source: '库存变动 M-2041', identity: '发起人', logs: [
        { name: '库存变动触发', type: '触发', status: '成功', duration: '26 毫秒', input: '库存变动 M-2041', output: '可用库存 12', error: '—' },
        { name: '读取安全库存', type: '查询', status: '成功', duration: '131 毫秒', input: '物料编码 M-2041', output: '安全库存 30', error: '—' },
        { name: '判断是否补货', type: '判断', status: '成功', duration: '18 毫秒', input: '可用库存 12', output: '需要补货，缺口 18', error: '—' },
        { name: '生成补货申请', type: '处理', status: '成功', duration: '737 毫秒', input: '缺口 18', output: '补货申请 PR-2026-0881', error: '—' }
      ] }
    ],
    suggestions: ['最近失败变多了，帮我看看', '跑一遍仿真', '看最近一次运行', '确认自动化契约']
  });

  var flow4 = makeFlow({
    key: 'flow-4', code: 'AF-2026-004', name: '月度考勤异常汇总', domain: '人力资源',
    status: '运行中', online: 'V2.0', owner: '林岚',
    desc: '每月汇总迟到与缺卡，生成月报发给各部门', icon: '考', iconTone: 'info',
    runCount: 12, okRate: '100%', lastRun: '正在运行',
    trigger: '每月 1 日 10:00', runIdentity: '系统', dataScope: '考勤管理·全公司',
    writeCount: 1, idempotentKey: '月份+部门',
    contract: { need: '每月汇总迟到与缺卡并生成月报', condition: '每月 1 日 10:00', boundary: '考勤数据未归档 / 部门为空' },
    contractConfirmed: true,
    steps: [
      { name: '定时触发', type: '触发', desc: '每月 1 日 10:00 触发', basis: '定时触发规则', text: '流程起点。到点把流程叫醒，不需要人点。', outputs: ['月份', '部门范围'] },
      { name: '汇总迟到与缺卡', type: '计算', desc: '按部门汇总迟到与缺卡记录', basis: '考勤汇总规则', text: '按部门把迟到与缺卡记录汇总成一张表；考勤数据未归档时显式记为待处理。', outputs: ['异常记录数', '部门汇总'], input: '月份' },
      { name: '生成月报', type: '处理', desc: '生成月度考勤异常月报', basis: '月报生成规则', text: '把部门汇总写成月报，以「月份+部门」幂等，重跑不会写第二份。', outputs: ['月报编号'], input: '部门汇总' },
      { name: '发送月报', type: '通知', desc: '把月报发给各部门负责人', basis: '月报发送规则', text: '通知失败不影响月报结论，重试后仍失败会告警。', outputs: ['通知状态'], input: '月报编号' }
    ],
    issues: [],
    sims: [{ batch: 'SIM-001', sample: '2026-11 考勤数据', boundary: '正常', assert: '通过', duration: '1.4 秒', io: '迟到 23 条、缺卡 6 条 → 月报 AR-2026-11', cover: ['n1', 'n2', 'n3', 'n4'], audit: 'SIM-001 · 林岚 · 2026-11-30 16:40' }],
    simQueue: [],
    versions: [
      { no: 'V1.0', type: '新建', desc: '建立考勤汇总流程', by: '林岚', at: '2026-09-28 10:00' },
      { no: 'V2.0', type: '发布', desc: '按部门拆分月报', by: '林岚', at: '2026-11-25 17:20' }
    ],
    runs: [
      { no: 'RUN-8899', status: '运行中', startedAt: '2026-12-20 10:00', duration: '进行中', source: '定时触发 2026-12', identity: '系统', logs: [
        { name: '定时触发', type: '触发', status: '成功', duration: '12 毫秒', input: '月份 2026-12', output: '部门范围 14 个', error: '—' },
        { name: '汇总迟到与缺卡', type: '计算', status: '运行中', duration: '进行中', input: '月份 2026-12', output: '已汇总 9 / 14 个部门', error: '—' },
        { name: '生成月报', type: '处理', status: '未开始', duration: '—', input: '—', output: '—', error: '等待上游节点' },
        { name: '发送月报', type: '通知', status: '未开始', duration: '—', input: '—', output: '—', error: '等待上游节点' }
      ] },
      { no: 'RUN-8801', status: '成功', startedAt: '2026-11-01 10:00', duration: '1420 毫秒', source: '定时触发 2026-11', identity: '系统', logs: [
        { name: '定时触发', type: '触发', status: '成功', duration: '11 毫秒', input: '月份 2026-11', output: '部门范围 14 个', error: '—' },
        { name: '汇总迟到与缺卡', type: '计算', status: '成功', duration: '903 毫秒', input: '月份 2026-11', output: '迟到 23 条、缺卡 6 条', error: '—' },
        { name: '生成月报', type: '处理', status: '成功', duration: '388 毫秒', input: '部门汇总', output: '月报 AR-2026-11', error: '—' },
        { name: '发送月报', type: '通知', status: '成功', duration: '118 毫秒', input: '月报 AR-2026-11', output: '已通知 14 个部门', error: '—' }
      ] }
    ],
    suggestions: ['看最近一次运行', '跑一遍仿真', '看流程结构', '确认自动化契约']
  });

  var flow5 = makeFlow({
    key: 'flow-5', code: 'AF-2026-005', name: '员工离职权限回收', domain: '人力资源',
    status: '已发布', online: 'V1.1', owner: '林岚',
    desc: '离职生效后回收名下全部角色并停用账号', icon: '离', iconTone: 'success',
    runCount: 64, okRate: '100%', lastRun: '12/20 08:40',
    trigger: '离职单生效后', runIdentity: '发起人', dataScope: '权限中心·本人角色',
    writeCount: 2, idempotentKey: '工号+角色',
    contract: { need: '离职生效后回收名下全部角色并停用账号', condition: '离职单生效后', boundary: '账号已停用 / 角色正在被引用' },
    contractConfirmed: true,
    steps: [
      { name: '离职单生效', type: '触发', desc: '监听离职单生效事件', basis: '离职单生效后触发', text: '流程起点。离职单生效的这一刻把流程叫醒。', outputs: ['离职单编号', '工号'] },
      { name: '读取名下角色', type: '查询', desc: '按工号读取名下角色与账号状态', basis: '角色读取规则', text: '按工号读取这个人名下的全部角色与账号状态，作为回收依据。', outputs: ['角色清单', '账号状态'], input: '工号' },
      { name: '回收角色并停用账号', type: '处理', desc: '回收全部角色并停用账号', basis: '角色回收规则', text: '以「工号+角色」幂等回收，重复执行不会写第二条；账号已停用时跳过不报错。', outputs: ['回收角色数', '账号状态'], input: '角色清单' },
      { name: '通知并归档', type: '通知', desc: '通知 HR 与直属主管并归档', basis: '通知与归档规则', text: '把回收结果写进档案并通知相关人；通知失败不影响回收结论。', outputs: ['通知状态', '归档编号'], input: '回收角色数' }
    ],
    issues: [],
    sims: [{ batch: 'SIM-001', sample: '离职单 HR-20261218-0031', boundary: '正常', assert: '通过', duration: '1.0 秒', io: '回收 3 个角色 → 账号已停用 → 已归档', cover: ['n1', 'n2', 'n3', 'n4'], audit: 'SIM-001 · 林岚 · 2026-12-18 11:05' }],
    simQueue: [],
    versions: [
      { no: 'V1.0', type: '新建', desc: '建立离职权限回收流程', by: '林岚', at: '2026-10-08 09:20' },
      { no: 'V1.1', type: '发布', desc: '增加账号已停用的跳过分支', by: '林岚', at: '2026-11-12 15:30' }
    ],
    runs: [
      { no: 'RUN-8810', status: '成功', startedAt: '2026-12-20 08:40', duration: '842 毫秒', source: '离职单 HR-20261220-0027', identity: '发起人', logs: [
        { name: '离职单生效', type: '触发', status: '成功', duration: '29 毫秒', input: '离职单 HR-20261220-0027', output: '工号 E10251', error: '—' },
        { name: '读取名下角色', type: '查询', status: '成功', duration: '121 毫秒', input: '工号 E10251', output: '角色 3 个，账号正常', error: '—' },
        { name: '回收角色并停用账号', type: '处理', status: '成功', duration: '512 毫秒', input: '角色清单 3 项', output: '回收 3 项，账号已停用', error: '—' },
        { name: '通知并归档', type: '通知', status: '成功', duration: '180 毫秒', input: '回收 3 项', output: '已通知 HR 与直属主管', error: '—' }
      ] }
    ],
    suggestions: ['看最近一次运行', '跑一遍仿真', '看流程结构', '确认自动化契约']
  });

  var flow6 = makeFlow({
    key: 'flow-6', code: 'AF-2026-006', name: '合同到期提醒', domain: '人力资源',
    status: '草稿', online: null, owner: '周敏',
    desc: '合同到期前 30 天提醒 HR 与直属主管', icon: '合', iconTone: 'warning',
    runCount: 0, okRate: '—', lastRun: '—',
    trigger: '每天 09:00', runIdentity: '系统', dataScope: '人事合同·全公司',
    writeCount: 1, idempotentKey: '合同编号+提醒批次',
    contract: { need: '合同到期前 30 天提醒 HR 与直属主管', condition: '到期日 − 今天 ≤ 30 天', boundary: '到期日为空 / 合同已续签' },
    contractConfirmed: false,
    steps: [
      { name: '定时触发', type: '触发', desc: '每天 09:00 触发', basis: '定时触发规则', text: '流程起点。每天 09:00 把流程叫醒。', outputs: ['批次日期'] },
      { name: '筛选到期合同', type: '查询', desc: '筛出 30 天内到期的合同', basis: '到期筛选规则', text: '按到期日筛出 30 天内到期的合同；到期日为空时显式记为待处理。', outputs: ['合同清单', '到期天数'], input: '批次日期' },
      { name: '生成提醒', type: '处理', desc: '生成提醒待办', basis: '提醒生成规则', text: '按合同生成提醒待办，以「合同编号+提醒批次」幂等。', outputs: ['提醒编号'], input: '合同清单' },
      { name: '通知 HR 与主管', type: '通知', desc: '把提醒推给 HR 与直属主管', basis: '提醒通知规则', text: '通知失败会重试，仍失败则告警，不静默丢弃。', outputs: ['通知状态'], input: '提醒编号' }
    ],
    issues: [{ id: 'i-1', no: 'ISS-001', type: '边界', desc: '合同到期日为空时未定义处理方式', scope: '筛选到期合同节点', status: '待处理' }],
    sims: [],
    simQueue: [{ batch: 'SIM-001', sample: '合同 C-2024-1187 到期日 2027-01-05', boundary: '正常', assert: '通过', duration: '0.9 秒', io: '到期天数 16 → 提醒 RM-2026-1201 → 已通知 2 人', cover: ['n1', 'n2', 'n3', 'n4'], audit: 'SIM-001 · 当前用户 · 刚刚' }],
    versions: [{ no: 'V0.1', type: '新建', desc: '建立合同到期提醒草稿', by: '周敏', at: '2026-12-19 16:40' }],
    runs: [],
    suggestions: ['确认自动化契约', '跑一遍仿真', '为什么不能发布', '看流程结构']
  });

  var FLOWS = { 'flow-1': flow1, 'flow-2': flow2, 'flow-3': flow3, 'flow-4': flow4, 'flow-5': flow5, 'flow-6': flow6 };

  function makeDraftFlow(seed, key) {
    var clean = String(seed || '').replace(/[，。；、,.;！!？?\s]/g, '');
    var name = clean.length > 12 ? clean.slice(0, 12) + '…' : (clean || '新建自动化');
    var no = Object.keys(FLOWS).length + 1;
    var draft = makeFlow({
      key: key, code: 'AF-2026-' + String(100 + no).slice(1), name: name, domain: '待确认',
      status: '草稿', online: null, owner: '当前用户',
      desc: '由对话生成，等待试跑验证', icon: name.slice(0, 1), iconTone: 'info',
      runCount: 0, okRate: '—', lastRun: '—',
      trigger: '待确认触发时机', runIdentity: '发起人', dataScope: '待确认',
      writeCount: 1, idempotentKey: '业务主键',
      contract: { need: String(seed || ''), condition: '待确认', boundary: '待确认' },
      contractConfirmed: false,
      steps: [
        { name: '业务事件触发', type: '触发', desc: '监听触发事件', basis: '触发时机', text: '流程起点。触发条件满足的这一刻把流程叫醒。', outputs: ['业务主键', '触发来源'] },
        { name: '读取业务数据', type: '查询', desc: '按业务主键读取相关数据', basis: '数据读取规则', text: '按业务主键读取相关数据；取不到值时显式占位，不猜。', outputs: ['业务数据'], input: '业务主键' },
        { name: '执行处理', type: '处理', desc: '按业务规则执行处理并写入结果', basis: '业务处理规则', text: '按业务规则执行处理并写入结果，以业务主键幂等。', outputs: ['处理结果'], input: '业务数据' },
        { name: '通知并归档', type: '通知', desc: '通知相关人并归档执行结果', basis: '通知与归档规则', text: '通知相关人并归档执行结果；通知失败不影响处理结论。', outputs: ['通知状态'], input: '处理结果' }
      ],
      issues: [],
      sims: [],
      simQueue: [{ batch: 'SIM-001', sample: '样例数据（原型模拟）', boundary: '正常', assert: '通过', duration: '1.2 秒', io: '4 个节点全部执行 → 写入 1 条记录 → 幂等键校验通过', cover: ['n1', 'n2', 'n3', 'n4'], audit: 'SIM-001 · 当前用户 · 刚刚' }],
      versions: [{ no: 'V0.1', type: '新建', desc: '由对话生成流程骨架', by: '当前用户', at: '刚刚' }],
      runs: [],
      suggestions: ['确认自动化契约', '跑一遍仿真', '为什么不能发布', '看流程结构']
    });
    draft.isNewFlow = true;
    draft.generated = false;
    return draft;
  }'''
rep("  var FLOWS = { 'flow-1': flow1, 'flow-2': flow2 };", FLOWS)

rep("    chats: { 'flow-1': [], 'flow-2': [] }\n  };",
    "    view: 'welcome',\n"
    "    welcomeFilter: 'all',\n"
    "    welcomeKeyword: '',\n"
    "    chats: {}\n"
    "  };\n"
    "  Object.keys(FLOWS).forEach(function (key) { state.chats[key] = []; });")

# ---------------------------------------------------------------- 4. renderTop
rep("""  function renderTop() {
    var f = flow(), g = gate(), latest = latestVersion();
    var canPublish = f.draft && !g.blocked;
    var publishLabel = !f.draft ? '已发布' : '发布';""",
    """  function renderTop() {
    if (state.view === 'welcome') {
      root.querySelector('[data-region=top]').innerHTML =
        '<div class="aw-top-left"><div class="aw-top-title"><strong>AI 工作流</strong><span>用一句话描述业务规则，我来生成流程、试跑验证并持续维护</span></div></div>' +
        '<div class="aw-top-mid"></div>' +
        '<div class="aw-top-right"><span class="aw-code">运行身份 · 周敏</span></div>';
      return;
    }
    var f = flow(), g = gate(), latest = latestVersion();
    var canPublish = f.draft && !g.blocked;
    var publishLabel = !f.draft ? (f.status === '已发布' ? '已发布' : '线上 ' + (f.online || latestVersion().no)) : '发布';""")

rep("""    }).join('');
    root.querySelector('[data-region=top]').innerHTML =
      '<div class="aw-top-left">' +
        '<div class="aw-flowpick">' +""",
    """    }).join('');
    flowItems = '<button type="button" class="aw-menu-item" data-act="welcome-new"><strong>＋ 新建自动化</strong><span>回到欢迎页，用一句话描述业务规则</span></button><div class="aw-menu-sep"></div>' + flowItems;
    root.querySelector('[data-region=top]').innerHTML =
      '<div class="aw-top-left">' +
        '<button type="button" class="bip-button aw-mini" data-act="welcome-back">我的自动化</button>' +
        '<div class="aw-flowpick">' +""")

rep("""        '<span class="yd-tag" data-tone="' + (f.status === '已发布' ? 'success' : 'warning') + '">' + esc(f.status) + '</span>' +""",
    """        '<span class="yd-tag" data-tone="' + statusTone(f.status) + '">' + esc(f.status) + '</span>' +""")

# ---------------------------------------------------------------- 5. renderAll + 欢迎页
RENDER_ALL = r'''  function renderAll() {
    var welcome = state.view === 'welcome';
    var welcomeBox = root.querySelector('[data-region=welcome]');
    var workBox = root.querySelector('[data-region=work]');
    var drawerBox = root.querySelector('[data-region=drawer]');
    if (welcomeBox) welcomeBox.hidden = !welcome;
    if (workBox) workBox.hidden = welcome;
    if (drawerBox) drawerBox.hidden = welcome;
    renderTop();
    if (welcome) { renderWelcome(); return; }
    renderDrawer();
    renderStructure();
    renderCanvas();
    renderSide();
  }

  /* ---------- 欢迎页 / 我的自动化 ---------- */
  var WELCOME_CHIPS = [
    { label: '任职自动分角色', text: '员工入职后按职务自动分配角色；职务变动时，只收回原职务带来的角色，保留其他仍符合条件的' },
    { label: '离职权限回收', text: '员工离职生效后，回收他名下所有角色并停用账号' },
    { label: '合同到期提醒', text: '合同到期前 30 天，提醒 HR 和直属主管' },
    { label: '库存补货', text: '库存低于安全库存时，自动生成补货申请并推给采购' }
  ];
  var WELCOME_FILTERS = ['all', '已发布', '草稿', '异常'];

  function statusTone(status) {
    return status === '已发布' ? 'success' : status === '草稿' ? 'warning' : status === '异常' ? 'danger' : 'info';
  }

  function flowList() {
    var keyword = (state.welcomeKeyword || '').trim();
    return Object.keys(FLOWS).map(function (key) { return FLOWS[key]; }).filter(function (f) {
      var passFilter = state.welcomeFilter === 'all' || f.status === state.welcomeFilter;
      var passKeyword = !keyword || (f.name + (f.desc || '')).indexOf(keyword) >= 0;
      return passFilter && passKeyword;
    });
  }

  function welcomeRowsHtml() {
    var list = flowList();
    if (!list.length) return '<div class="aw-empty">没有匹配的自动化</div>';
    return list.map(function (f) {
      var running = f.status === '运行中';
      return '<div class="aw-row" data-act="welcome-open" data-key="' + esc(f.key) + '" data-open="ai">' +
        '<div class="aw-row-ico" data-tone="' + esc(f.iconTone || 'info') + '">' + esc(f.icon || f.name.slice(0, 1)) + '</div>' +
        '<div class="aw-row-main"><div class="aw-row-name">' + esc(f.name) + '</div><div class="aw-row-desc">' + esc(f.desc || '') + '</div></div>' +
        '<div class="aw-row-cell"><span>触发</span>' + esc(f.trigger) + '</div>' +
        '<div class="aw-row-status"><span class="yd-tag" data-tone="' + statusTone(f.status) + '">' + esc(f.status) + '</span></div>' +
        '<div class="aw-row-cell"><span>最近运行</span>' + esc(running ? '正在运行' : (f.lastRun || '—')) + '</div>' +
        '<div class="aw-row-actions">' +
          '<button type="button" class="bip-button aw-mini bip-primary" data-act="welcome-open" data-key="' + esc(f.key) + '" data-open="ai">AI 设计</button>' +
          '<button type="button" class="bip-button aw-mini" data-act="welcome-open" data-key="' + esc(f.key) + '" data-open="canvas">流程预览</button>' +
          '<button type="button" class="bip-button aw-mini" data-act="welcome-open" data-key="' + esc(f.key) + '" data-open="logs">运行日志</button>' +
        '</div>' +
        (running ? '<div class="aw-row-bar"><i></i></div>' : '') +
        '</div>';
    }).join('');
  }

  function renderWelcome() {
    var box = root.querySelector('[data-region=welcome]');
    if (!box) return;
    var keep = box.scrollTop;
    box.innerHTML =
      '<div class="aw-hero">' +
        '<h1>告诉我想自动完成什么</h1>' +
        '<p>描述业务规则即可，我来生成流程、试跑验证、并持续帮你维护</p>' +
        '<div class="aw-composer">' +
          '<textarea data-region="welcome-input" rows="2" placeholder="例如：员工入职后按职务自动分配角色" aria-label="描述你想自动完成的业务规则"></textarea>' +
          '<div class="aw-composer-foot"><span class="aw-hint">Enter 发送 · Shift + Enter 换行</span><span class="aw-spacer"></span>' +
            '<button type="button" class="bip-button bip-primary" data-act="welcome-generate">开始生成</button></div>' +
        '</div>' +
        '<div class="aw-chips">' + WELCOME_CHIPS.map(function (chip) {
          return '<button type="button" data-act="welcome-fill" data-text="' + esc(chip.text) + '">' + esc(chip.label) + '</button>';
        }).join('') + '</div>' +
      '</div>' +
      '<div class="aw-list">' +
        '<div class="aw-list-head"><h2>我的自动化<span class="aw-count">' + Object.keys(FLOWS).length + '</span></h2>' +
          '<div class="aw-list-tools">' +
            '<div class="aw-filters" role="group" aria-label="状态筛选">' + WELCOME_FILTERS.map(function (filter) {
              return '<button type="button" data-act="welcome-filter" data-filter="' + esc(filter) + '" aria-pressed="' + (state.welcomeFilter === filter) + '">' + esc(filter === 'all' ? '全部' : filter) + '</button>';
            }).join('') + '</div>' +
            '<input class="bip-input aw-search" data-region="welcome-search" placeholder="搜索自动化" aria-label="搜索自动化" value="' + esc(state.welcomeKeyword) + '">' +
          '</div>' +
        '</div>' +
        '<div class="aw-rows" data-region="welcome-rows">' + welcomeRowsHtml() + '</div>' +
        '<div class="aw-list-foot">列表只展示结果与状态；新增、修改、排查都通过右侧对话完成</div>' +
      '</div>';
    box.scrollTop = keep;
  }

  function updateWelcomeList() {
    var rows = root.querySelector('[data-region=welcome-rows]');
    if (rows) rows.innerHTML = welcomeRowsHtml();
    $$('.aw-filters button', root).forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === state.welcomeFilter));
    });
  }

  function openFlow(key, open) {
    var f = FLOWS[key];
    if (!f) return;
    state.flowKey = key;
    state.view = 'workspace';
    state.canvasReset = true;
    state.flowMenuOpen = false;
    state.publishOpen = false;
    state.viewVersion = null;
    state.mode = 'editor';
    state.sideTab = 'ai';
    state.drawerOpen = true;
    state.selectedNode = f.nodes[0].id;
    state.runNo = (f.runs[0] || {}).no || '';
    if (open === 'canvas') state.sideTab = 'node';
    if (open === 'logs') {
      if (f.runs.length) { state.mode = 'executions'; state.sideTab = 'test'; }
      else toast('草稿尚未发布，暂无运行记录');
    }
    renderAll();
  }

  function startNewFlow(seed) {
    var value = (seed || '').trim();
    if (!value) {
      var box = root.querySelector('[data-region=welcome-input]');
      if (box) box.focus();
      toast('先描述一句业务规则');
      return;
    }
    var key = 'flow-' + (Object.keys(FLOWS).length + 1);
    var draft = makeDraftFlow(value, key);
    FLOWS[key] = draft;
    state.chats[key] = [];
    state.flowKey = key;
    state.view = 'workspace';
    state.mode = 'editor';
    state.sideTab = 'ai';
    state.drawerOpen = true;
    state.canvasReset = true;
    state.viewVersion = null;
    state.publishOpen = false;
    state.flowMenuOpen = false;
    state.selectedNode = draft.nodes[0].id;
    state.runNo = '';
    renderAll();
    addMsg('me', esc(value));
    var short = value.length > 26 ? value.slice(0, 26) + '…' : value;
    typingThen(function () {
      addMsg('ai', '明白了。要把「' + esc(short) + '」做成自动化，先定<b>触发时机</b>——这决定流程什么时候醒过来。' +
        '<div class="aw-opt">' +
          '<button type="button" data-act="new-trigger" data-text="单据提交后触发"><b>某张单据提交或审核通过后</b><small>最常见：入职、调岗、离职这类业务动作</small></button>' +
          '<button type="button" data-act="new-trigger" data-text="每天定时触发"><b>按时间自动跑</b><small>每天 / 每周 / 每月，例如到期提醒</small></button>' +
          '<button type="button" data-act="new-trigger" data-text="手动触发"><b>我手动点一下才跑</b><small>批量处理、一次性任务</small></button>' +
        '</div>');
    });
  }

  function chooseTrigger(value) {
    var f = flow();
    f.trigger = value;
    var first = f.nodes[0];
    if (first) { first.name = value; first.basis = value + '时触发'; first.desc = '监听' + value; }
    renderAll();
    var steps = /单据/.test(value) ? '读取 → 校验 → 写入 → 通知' : '筛选对象 → 执行 → 通知';
    addMsg('me', esc(value));
    typingThen(function () {
      addMsg('ai', '可以了。我按「' + esc(value) + '」生成一条流程，结构是这样：' +
        card('配置摘要', '待确认', 'warning',
          kv('触发', value) + kv('步骤', steps + '（' + f.nodes.length + ' 个节点）') + kv('涉及', '推测为 2 个应用，可在流程预览里核对') + kv('写操作', f.writeCount + ' 处，按业务主键幂等'),
          '<button type="button" class="bip-button aw-mini bip-primary" data-act="new-generate">生成到我的自动化</button><button type="button" class="bip-button aw-mini" data-act="new-preview">先看流程结构</button>'));
    });
  }

  function generateNew() {
    var f = flow();
    if (f.generated) { toast('已经生成过了'); return; }
    f.generated = true;
    f.contractConfirmed = true;
    f.desc = '由对话生成，等待试跑验证';
    renderAll();
    addMsg('ai', '已生成到我的自动化，当前是<b>草稿</b>。别急着上线——先试跑一次看结果对不对。' +
      card('下一步', '未验证', 'warning',
        line('add', '用样例数据试跑，确认写入结果') + line('add', '试跑通过后再发布，流程才会开始监听'),
        '<button type="button" class="bip-button aw-mini bip-primary" data-act="test">试运行</button><button type="button" class="bip-button aw-mini" data-act="new-preview">看流程</button>'));
  }

'''
rep_between('  function renderAll() {', '  /* ---------- 交互 ---------- */', RENDER_ALL)

# ---------------------------------------------------------------- 6. 种子对话
rep("""          '<button type="button" class="bip-button aw-mini" data-act="view-run" data-run="RUN-8821">看日志</button>') }
    ];
  }""",
    """          '<button type="button" class="bip-button aw-mini" data-act="view-run" data-run="RUN-8821">看日志</button>') }
    ];
    state.chats['flow-3'] = [
      { role: 'ai', html: '最近一次运行失败了，问题集中在「读取安全库存」。' +
        card('失败回流', 'RUN-8702', 'danger',
          kv('时间', '2026-12-20 07:05') + kv('节点', '读取安全库存') + kv('原因', '504 Gateway Timeout，重试 3 次后仍失败'),
          '<button type="button" class="bip-button aw-mini" data-act="view-run" data-run="RUN-8702">看日志</button><button type="button" class="bip-button aw-mini" data-act="chat-sugg" data-text="最近失败变多了，帮我看看">让 AI 分析</button>') }
    ];
    state.chats['flow-4'] = [
      { role: 'ai', html: '这个月的一次运行正在跑：定时触发已完成，考勤汇总进行中。' +
        card('运行中', 'RUN-8899', 'info',
          kv('开始', '2026-12-20 10:00') + kv('进度', '已汇总 9 / 14 个部门') + kv('身份', '系统'),
          '<button type="button" class="bip-button aw-mini" data-act="view-run" data-run="RUN-8899">看日志</button>') }
    ];
    state.chats['flow-5'] = [
      { role: 'ai', html: '最近一次运行成功：回收 3 个角色，账号已停用。' +
        card('运行回流', 'RUN-8810', 'info',
          kv('时间', '2026-12-20 08:40') + kv('来源', '离职单 HR-20261220-0027') + kv('耗时', '842 毫秒'),
          '<button type="button" class="bip-button aw-mini" data-act="view-run" data-run="RUN-8810">看日志</button>') }
    ];
    state.chats['flow-6'] = [
      { role: 'ai', html: '这条还是草稿，生成前先确认契约：' +
        card('自动化契约', '待确认', 'warning',
          kv('需求', flow6.contract.need) + kv('条件', flow6.contract.condition) + kv('边界', flow6.contract.boundary) + kv('写操作', flow6.writeCount + ' 处，幂等键「' + flow6.idempotentKey + '」'),
          '<button type="button" class="bip-button aw-mini bip-primary" data-act="contract-confirm">确认契约</button><button type="button" class="bip-button aw-mini" data-act="test">试运行</button>') }
    ];
  }""")

# ---------------------------------------------------------------- 7. 试运行（新流程）
rep("""    f.sims.push(next);
    state.mode = 'evaluations';""",
    """    f.sims.push(next);
    if (f.isNewFlow) {
      renderAll();
      addMsg('ai', '用一条样例数据跑完了。' + card('试运行结果', next.assert, next.assert === '通过' ? 'success' : 'danger',
        line('add', f.nodes.length + ' 个节点全部执行，耗时 ' + next.duration) + line('add', '写入 1 条记录，幂等键校验通过') + line('del', '通知已发送给 2 人（实测未发，仅模拟）'),
        '<button type="button" class="bip-button aw-mini" data-act="sim-select" data-batch="' + esc(next.batch) + '">在抽屉中查看</button>' +
        (next.assert === '通过' ? '<button type="button" class="bip-button aw-mini bip-primary" data-act="publish-confirm">发布上线</button>' : '')));
      toast(next.assert === '通过' ? '试运行通过' : '试运行未通过');
      return;
    }
    state.mode = 'evaluations';""")

# ---------------------------------------------------------------- 8. 通用化建议应用
APPLY_FIX = r'''  function applyRetryFix() {
    var f = flow();
    var failedRun = f.runs.filter(function (r) { return r.status === '失败'; })[0];
    var badLog = failedRun ? failedRun.logs.filter(function (l) { return l.status === '失败'; })[0] : null;
    var target = badLog ? nodeByName(badLog.name) : null;
    if (!target) { addMsg('ai', '这条流程没有可调整的失败节点。'); return; }
    if (target.config && target.config.retry) { addMsg('ai', '这条建议已经应用过了。'); return; }
    var before = { config: JSON.parse(JSON.stringify(target.config)), draft: f.draft, versions: JSON.parse(JSON.stringify(f.versions)), changes: f.changes.slice() };
    target.config = { retry: '5 次', interval: '2 秒', fallback: '连续失败先用上一次快照继续', alert: '10 分钟合并为一条' };
    ensureDraft(target.name + '重试与降级调整');
    pushChange(target.name + '策略调整', '重试 3 → 5 次、失败降级为上次快照、告警 10 分钟合并', function () {
      target.config = before.config; f.draft = before.draft; f.versions = before.versions; f.changes = before.changes;
    });
    state.selectedNode = target.id;
    state.sideTab = 'node';
    renderAll();
    revealNode(target.id);
    addMsg('ai', '已经改了：把「' + esc(target.name) + '」的重试从 3 次提到 5 次、间隔 2 秒，并加了一条降级——连续失败时先用上一次快照继续，不再直接终止。' +
      card('变更记录', '已应用', 'success',
        line('add', '重试 3 次 → 5 次，间隔 2 秒') + line('add', '连续失败先用上一次快照继续') + line('add', '告警合并为 10 分钟一条'),
        '<button type="button" class="bip-button aw-mini" data-act="select-node" data-node="' + esc(target.id) + '">看节点配置</button><button type="button" class="bip-button aw-mini" data-act="change-undo">撤销</button>'));
    toast('已按建议调整配置');
  }

'''
rep_between('  function applyRetryFix() {', '  function changeTrigger(option) {', APPLY_FIX)

# ---------------------------------------------------------------- 9. 通用化对话路由
HANDLE = r'''  function handle(text) {
    var f = flow();
    if (isHistory()) {
      addMsg('ai', '当前查看的是历史版本 ' + esc(state.viewVersion) + '，只读。' + card('恢复历史', '需确认', 'warning', line('add', '恢复会生成新草稿，不覆盖线上版本'), '<button type="button" class="bip-button aw-mini bip-primary" data-act="version-restore">恢复为新草稿</button>'));
      return;
    }
    if (/契约/.test(text)) {
      addMsg('ai', (f.contractConfirmed ? '契约已确认，内容如下：' : '生成前先确认契约，避免“看起来对、实际跑不通”：') +
        card('自动化契约', f.contractConfirmed ? '已确认' : '待确认', f.contractConfirmed ? 'success' : 'warning',
          kv('需求', f.contract.need) + kv('业务域', f.domain) + kv('运行身份', f.runIdentity + '（继承发起人权限）') + kv('数据范围', f.dataScope) + kv('条件', f.contract.condition) + kv('边界', f.contract.boundary) + kv('写操作', f.writeCount + ' 处，幂等键「' + f.idempotentKey + '」'),
          f.contractConfirmed ? '' : '<button type="button" class="bip-button aw-mini bip-primary" data-act="contract-confirm">确认契约</button>'));
      return;
    }
    if (/占位/.test(text)) {
      var ph = f.issues.filter(function (i) { return i.type === '占位'; })[0];
      if (!ph) { addMsg('ai', '这条流程目前没有占位问题。取不到值的字段会显式标成占位符并记进问题清单，不会被“看起来合理”的值掩盖。'); return; }
      var phNode = f.nodes.filter(function (n) { return ph.scope.indexOf(n.name) === 0; })[0];
      addMsg('ai', '占位不会被悄悄填上「看起来合理」的值。' + esc(ph.desc) + '，发布前必须替换或显式声明。' +
        card(ph.no + ' · 占位', ph.status, ph.status === '待处理' ? 'danger' : 'success',
          kv('范围', ph.scope) + kv('处理', '补齐字段来源，或声明该字段允许为空'),
          (phNode ? '<button type="button" class="bip-button aw-mini" data-act="select-node" data-node="' + esc(phNode.id) + '">定位到节点</button>' : '') +
          (ph.status === '待处理' ? '<button type="button" class="bip-button aw-mini" data-act="issue-resolve" data-issue="' + esc(ph.id) + '">标记已处理</button>' : '')));
      return;
    }
    if (/仿真|试运行|试跑/.test(text)) { runSimulation(); return; }
    if (/发布/.test(text)) {
      var g = gate();
      if (!f.draft) { addMsg('ai', '当前没有未发布的变更，线上 ' + esc(f.online || latestVersion().no) + ' 正在运行。'); return; }
      if (g.blocked) {
        state.publishOpen = true;
        renderTop();
        addMsg('ai', '现在还不能发布：' + esc(g.summary) + '。' + card('阻断原因', '可解释', 'danger',
          g.reasons.map(function (r) { return line('del', r.title + '：' + r.detail); }).join(''),
          '<button type="button" class="bip-button aw-mini" data-act="publish">逐项处理</button>'));
        return;
      }
      publish();
      return;
    }
    if (/审批/.test(text)) {
      var human = f.nodes.filter(function (n) { return n.type === '人工'; })[0];
      if (human) { addMsg('ai', '这条流程里已经有人工审批节点「' + esc(human.name) + '」了。'); return; }
      if (state.flowKey !== 'flow-2') {
        addMsg('ai', '这条流程目前没有人工节点。需要人工确认时，我会把它插在写入之前并生成新草稿，不动线上版本。' +
          card('当前结构', f.nodes.length + ' 个节点', 'info',
            f.nodes.map(function (n) { return line('add', n.seq + ' · ' + n.name + '（' + n.type + '）'); }).join(''),
            '<button type="button" class="bip-button aw-mini" data-act="select-node" data-node="' + esc(f.nodes[f.nodes.length - 1].id) + '">看最后一个节点</button>'));
        return;
      }
      addApproveNode();
      return;
    }
    if (/失败|异常|分析/.test(text)) {
      var failedRun = f.runs.filter(function (r) { return r.status === '失败'; })[0];
      if (!failedRun) {
        addMsg('ai', f.runs.length
          ? '这条流程最近没有失败运行。' + (f.runs[0].status === '运行中' ? '当前有一次运行还在跑：' + esc(f.runs[0].no) + '。' : '')
          : '这条流程还没有运行记录，先跑一遍仿真看看规则对不对。');
        return;
      }
      var badLog = failedRun.logs.filter(function (l) { return l.status === '失败'; })[0];
      addMsg('ai', '我看了最近一次失败运行 ' + esc(failedRun.no) + '：问题集中在<b>' + esc(badLog ? badLog.name : '未知节点') + '</b>——' + esc(badLog ? badLog.error : '') + '。不是规则错了，是这个节点在抖动。建议这样调：' +
        card('调整建议', '3 条', 'warning',
          line('add', '把该节点重试 3 次 → 5 次，间隔 2 秒') + line('add', '连续失败时先用上一次快照继续，不直接终止') + line('add', '告警合并为 10 分钟一条，避免刷屏'),
          '<button type="button" class="bip-button aw-mini bip-primary" data-act="apply-fix">按建议调整</button><button type="button" class="bip-button aw-mini" data-act="view-run" data-run="' + esc(failedRun.no) + '">看失败样本</button>'));
      return;
    }
    if (/为什么|保留/.test(text)) {
      if (state.flowKey !== 'flow-2') {
        addMsg('ai', '这条流程没有“保留角色”这类规则。AI 只会按契约里的条件执行，边界情况会显式记进问题清单，不会悄悄跳过。' +
          card('自动化契约', f.contractConfirmed ? '已确认' : '待确认', f.contractConfirmed ? 'success' : 'warning',
            kv('条件', f.contract.condition) + kv('边界', f.contract.boundary) + kv('写操作', f.writeCount + ' 处，幂等键「' + f.idempotentKey + '」'), ''));
        return;
      }
      addMsg('ai', '因为「员工报销」不是岗位给的，是<b>“正式员工且在职”</b>这条规则给的。卸任部长后仍然是正式员工、仍在采购部任职，这条规则依然成立，所以必须保留。<br><br>如果直接把「采购部部长」名下的角色全收回，就会把她还在享受的报销权限一起收掉——这是这个场景最容易踩的坑。');
      return;
    }
    if (/结构|节点/.test(text)) {
      state.sideTab = 'node';
      renderAll();
      revealNode(state.selectedNode);
      addMsg('ai', '已切到节点配置：左侧是流程结构，画布上是节点链路，右侧是当前节点的输入输出与问题。');
      return;
    }
    if (/运行|日志|最近一次/.test(text)) {
      if (!f.runs.length) { addMsg('ai', '这条流程还是草稿，没有运行记录。先跑仿真，发布后每次运行都会回流到这里。'); return; }
      state.mode = 'executions';
      state.sideTab = 'test';
      state.runNo = f.runs[0].no;
      state.drawerOpen = true;
      var firstLog = f.runs[0].logs[0];
      var firstNode = firstLog ? nodeByName(firstLog.name) : null;
      if (firstNode) state.selectedNode = firstNode.id;
      renderAll();
      addMsg('ai', '最近一次是 ' + esc(f.runs[0].startedAt) + '，' + esc(f.runs[0].status) + '。已经切到 Executions：画布高亮执行路径，底部抽屉里点日志行可以反定位节点。');
      return;
    }
    if (/触发/.test(text)) {
      addMsg('ai', '现在的触发是「' + esc(f.trigger) + '」。你想改成什么？' +
        card('可选触发', '二选一', 'info', line('add', '提交即触发：时效更快，需容忍草稿单据') + line('add', '生效日当天 08:00：只在真正生效时执行'),
          '<button type="button" class="bip-button aw-mini" data-act="chat-opt" data-text="提交即触发">提交即触发</button><button type="button" class="bip-button aw-mini" data-act="chat-opt" data-text="生效日当天 08:00">生效日 08:00</button>'));
      return;
    }
    addMsg('ai', '收到。我可以直接改规则、加步骤、查日志、分析失败原因；也可以点下面的快捷问题。');
  }

'''
rep_between('  function handle(text) {', '  function send(text) {', HANDLE)

# ---------------------------------------------------------------- 10. 交互
rep("    if (act === 'flow-switch') { state.flowKey = target.dataset.key; state.canvasReset = true;",
    "    if (act === 'flow-switch') { state.flowKey = target.dataset.key; state.view = 'workspace'; state.canvasReset = true;")

rep("    if (act === 'chat-opt') { if (/触发/.test(target.dataset.text) || target.dataset.text) { if (state.flowKey === 'flow-2' && /提交即触发|生效日/.test(target.dataset.text)) { changeTrigger(target.dataset.text); return; } } send(target.dataset.text); return; }",
    "    if (act === 'chat-opt') { changeTrigger(target.dataset.text); return; }")

rep("    if (act === 'version-restore') { restoreVersion(); return; }",
    """    if (act === 'version-restore') { restoreVersion(); return; }
    if (act === 'welcome-fill') {
      var fillBox = root.querySelector('[data-region=welcome-input]');
      if (fillBox) { fillBox.value = target.dataset.text; fillBox.focus(); }
      return;
    }
    if (act === 'welcome-generate') {
      var genBox = root.querySelector('[data-region=welcome-input]');
      startNewFlow(genBox ? genBox.value : '');
      return;
    }
    if (act === 'welcome-filter') { state.welcomeFilter = target.dataset.filter; updateWelcomeList(); return; }
    if (act === 'welcome-open') { openFlow(target.dataset.key, target.dataset.open); return; }
    if (act === 'welcome-new' || act === 'welcome-back') {
      state.flowMenuOpen = false;
      state.publishOpen = false;
      state.view = 'welcome';
      renderAll();
      return;
    }
    if (act === 'new-trigger') { chooseTrigger(target.dataset.text); return; }
    if (act === 'new-generate') { generateNew(); return; }
    if (act === 'new-preview') {
      var previewFlow = flow();
      state.sideTab = 'node';
      state.selectedNode = (previewFlow.nodes[1] || previewFlow.nodes[0]).id;
      renderAll();
      revealNode(state.selectedNode);
      return;
    }""")

rep("  function onKeydown(event) {",
    """  function onInput(event) {
    var target = event.target;
    if (!target || !target.dataset) return;
    if (target.dataset.region === 'welcome-search') {
      state.welcomeKeyword = target.value;
      updateWelcomeList();
    }
  }

  function onKeydown(event) {""")

rep("""    if (event.key === 'Enter' && event.target && event.target.dataset && event.target.dataset.region === 'chat-input') {
      event.preventDefault();
      send(event.target.value);
    }""",
    """    if (event.key === 'Enter' && !event.shiftKey && event.target && event.target.dataset && event.target.dataset.region === 'welcome-input') {
      event.preventDefault();
      startNewFlow(event.target.value);
      return;
    }
    if (event.key === 'Enter' && event.target && event.target.dataset && event.target.dataset.region === 'chat-input') {
      event.preventDefault();
      send(event.target.value);
    }""")

rep("  root.addEventListener('change', onChange);",
    "  root.addEventListener('change', onChange);\n  root.addEventListener('input', onInput);")

rep("""    '<header class="aw-top" data-region="top"></header>' +
    '<div class="aw-work">' +""",
    """    '<header class="aw-top" data-region="top"></header>' +
    '<section class="aw-welcome" data-region="welcome" aria-label="欢迎页" hidden></section>' +
    '<div class="aw-work" data-region="work">' +""")

# ---------------------------------------------------------------- 11. 运行中状态映射
rep("      var statusAttr = log ? (log.status === '成功' ? 'ok' : log.status === '失败' ? 'fail' : 'skip') : (node.isNew ? 'new' : '');",
    "      var statusAttr = log ? (log.status === '成功' ? 'ok' : log.status === '失败' ? 'fail' : log.status === '运行中' ? 'run' : 'skip') : (node.isNew ? 'new' : '');")

rep("""data-tone="' + (log && log.status === '失败' ? 'danger' : log && log.status === '成功' ? 'success' : '') + '">' + esc(stateText) + '</span>' : '') + '</span>' +""",
    """data-tone="' + (log && log.status === '失败' ? 'danger' : log && log.status === '成功' ? 'success' : log && log.status === '运行中' ? 'info' : '') + '">' + esc(stateText) + '</span>' : '') + '</span>' +""")

rep("        if (from === '成功' && (to === '成功' || to === '失败')) cls += to === '失败' ? ' aw-edge--runfail' : ' aw-edge--run';",
    "        if (from === '成功' && (to === '成功' || to === '失败' || to === '运行中')) cls += to === '失败' ? ' aw-edge--runfail' : ' aw-edge--run';")

rep("""<span class="yd-tag" data-tone="' + (run.status === '成功' ? 'success' : 'danger') + '">' + esc(run.status) + '</span></div>' +""",
    """<span class="yd-tag" data-tone="' + (run.status === '成功' ? 'success' : run.status === '失败' ? 'danger' : 'info') + '">' + esc(run.status) + '</span></div>' +""")

rep("""      '<div class="aw-group"><div class="aw-group-title"><b>问题清单</b><span class="aw-count">' + pendingIssues().length + ' 待处理</span></div>' + issues + '</div>' +""",
    """      '<div class="aw-group"><div class="aw-group-title"><b>问题清单</b><span class="aw-count">' + pendingIssues().length + ' 待处理</span></div>' + (f.issues.length ? issues : '<p class="aw-hint">暂无问题</p>') + '</div>' +""")

io.open(SRC, 'w', encoding='utf-8').write(text)
print('patched ok: %d chars' % len(text))
