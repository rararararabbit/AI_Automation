import fs from 'node:fs';
import path from 'node:path';

const dir = path.dirname(new URL(import.meta.url).pathname);
const requirement = fs.readFileSync(path.join(dir, 'requirements.md'), 'utf8');
const lines = requirement.split('\n');
const line = prefix => {
  const found = lines.filter(item => item.startsWith(prefix));
  if (found.length !== 1) throw new Error('requirement line not unique: ' + prefix + ' -> ' + found.length);
  return found[0];
};
const bullets = prefix => lines.filter(item => item.startsWith(prefix));

const L = {
  readonly: line('运行日志详情为只读。'),
  home: line('制作 AI 自动化工作台首页'),
  focus: line('首页关注指标包括'),
  quick: line('首页快捷应用包括'),
  service: line('首页服务入口包括'),
  homeDemo: line('首页的欢迎语'),
  flowList: line('制作自动化流程列表页'),
  flowStatus: line('流程状态包括'),
  domain: line('业务域包括'),
  flowDetail: line('制作自动化流程详情页'),
  tabs: line('自动化流程详情页的页签包括'),
  nodeCols: line('节点清单的列有'),
  issueCols: line('问题清单的列有'),
  simCols: line('仿真记录的列有'),
  versionCols: line('版本与变更的列有'),
  edit: line('自动化流程详情页支持编辑'),
  runList: line('制作运行记录列表页'),
  runStatus: line('运行状态包括'),
  logDetail: line('运行日志详情页展示基本信息'),
  logCols: line('节点日志的列有'),
  flowRecords: line('初始8条自动化流程记录如下'),
  runRecords: line('初始4条运行记录如下'),
  demo: line('各条记录的自动化契约'),
};
const flowRecordLines = bullets('- AF-');
const runRecordLines = bullets('- RUN-');
if (flowRecordLines.length !== 8 || runRecordLines.length !== 4) throw new Error('unexpected record bullet count');
const quote = text => { if (!requirement.includes(text)) throw new Error('quote missing: ' + text); return text; };

const flowFields = [
  { key: 'flowCode', label: '流程编号', type: 'text', display: 'link', linkTarget: { entity: 'automationFlow', page: 'AutomationFlowDetail', relation: 'same-record', sourceQuote: quote('流程编号') }, sourceQuote: quote('流程编号') },
  { key: 'flowName', label: '流程名称', type: 'text', sourceQuote: quote('流程名称') },
  { key: 'businessDomain', label: '业务域', type: 'select', options: ['采购管理', '人力资源', '库存管理', '合同管理', '考勤管理'], sourceQuote: quote(L.domain) },
  { key: 'triggerDesc', label: '触发方式', type: 'text', sourceQuote: quote('触发方式') },
  { key: 'status', label: '流程状态', type: 'select', options: ['已发布', '草稿', '异常', '运行中'], display: 'status', statusColors: { '已发布': 'success', '草稿': 'blue', '异常': 'invalid', '运行中': 'warning' }, sourceQuote: quote(L.flowStatus) },
  { key: 'runCount', label: '运行次数', type: 'number', sourceQuote: quote('运行次数') },
  { key: 'successRate', label: '成功率', type: 'text', sourceQuote: quote('成功率') },
  { key: 'lastRunAt', label: '最近运行时间', type: 'text', sourceQuote: quote('最近运行时间') },
  { key: 'owner', label: '负责人', type: 'text', sourceQuote: quote('负责人') },
  { key: 'description', label: '流程说明', type: 'textarea', sourceQuote: quote('流程说明') },
  { key: 'runIdentity', label: '运行身份', type: 'text', group: '自动化契约', sourceQuote: quote('运行身份') },
  { key: 'dataScope', label: '数据范围', type: 'text', group: '自动化契约', sourceQuote: quote('数据范围') },
  { key: 'triggerObject', label: '触发对象', type: 'text', group: '自动化契约', sourceQuote: quote('触发对象') },
  { key: 'writeCount', label: '写操作数量', type: 'number', group: '自动化契约', sourceQuote: quote('写操作数量') },
  { key: 'idempotentKey', label: '幂等键', type: 'text', group: '自动化契约', sourceQuote: quote('幂等键') },
  { key: 'simPassRate', label: '仿真通过率', type: 'text', group: '自动化契约', sourceQuote: quote('仿真通过率') },
  { key: 'gateConclusion', label: '发布门禁结论', type: 'text', group: '自动化契约', sourceQuote: quote('发布门禁结论') },
];

const runFields = [
  { key: 'runNo', label: '运行编号', type: 'text', display: 'link', linkTarget: { entity: 'automationRun', page: 'RunLogDetail', relation: 'same-record', sourceQuote: quote('运行编号') }, sourceQuote: quote('运行编号') },
  { key: 'flowName', label: '所属流程', type: 'text', sourceQuote: quote('所属流程') },
  { key: 'triggerSource', label: '触发来源', type: 'text', sourceQuote: quote('触发来源') },
  { key: 'status', label: '运行状态', type: 'select', options: ['成功', '失败', '运行中'], display: 'status', statusColors: { '成功': 'success', '失败': 'invalid', '运行中': 'warning' }, sourceQuote: quote(L.runStatus) },
  { key: 'startedAt', label: '开始时间', type: 'text', sourceQuote: quote('开始时间') },
  { key: 'durationMs', label: '耗时', type: 'text', sourceQuote: quote('耗时') },
  { key: 'runIdentity', label: '运行身份', type: 'text', sourceQuote: quote('运行身份') },
];

const node = (seq, name, type, desc, basis) => ({ nodeSeq: seq, nodeName: name, nodeType: type, nodeDesc: desc, nodeBasis: basis });
const issue = (no, type, desc, scope, status) => ({ issueNo: no, issueType: type, issueDesc: desc, issueScope: scope, issueStatus: status });
const sim = (batch, sample, result, boundary, duration) => ({ simBatch: batch, simSample: sample, simAssert: result, simBoundary: boundary, simDuration: duration });
const version = (no, type, desc, by, at) => ({ versionNo: no, changeType: type, changeDesc: desc, changeBy: by, changeAt: at });

const flows = [
  {
    id: 'flow-1', flowCode: 'AF-2026-001', flowName: '采购高风险订单复核', businessDomain: '采购管理', triggerDesc: '采购订单提交后', status: '草稿', runCount: 0, successRate: '—', lastRunAt: '—', owner: '周敏',
    description: '采购订单提交后自动识别高风险订单，生成风险摘要并提交采购经理审批。',
    runIdentity: '发起人', dataScope: '采购管理·本人及本部门订单', triggerObject: '采购订单', writeCount: 2, idempotentKey: '订单编号+节点序号', simPassRate: '4/4', gateConclusion: '存在 3 项待处理问题，暂不可发布',
    nodes: [
      node(1, '采购订单提交', '触发', '监听采购订单提交事件', '采购订单提交后触发'),
      node(2, '金额与风险判定', '判断', '校验订单金额与风险等级', '高风险订单判定规则'),
      node(3, '生成风险摘要', '处理', '汇总风险项与订单金额', '风险摘要生成规则'),
      node(4, '采购经理审批', '人工', '高风险订单提交采购经理审批', '采购经理审批要求'),
      node(5, '审批结果通知', '通知', '向发起人发送审批结果', '审批结果通知要求'),
      node(6, '异常通知与日志', '兜底', '异常时通知负责人并记录日志', '异常处理要求'),
    ],
    issues: [
      issue('ISS-001', '占位', '风险摘要中的供应商名称取不到值时显示占位符', '生成风险摘要节点', '待处理'),
      issue('ISS-002', '边界', '订单金额等于阈值时是否判定为高风险未明确', '金额与风险判定节点', '待处理'),
      issue('ISS-003', '权限', '采购经理审批人取不到时流程中断', '采购经理审批节点', '待处理'),
    ],
    sims: [
      sim('SIM-001', '订单 PO-2026-1201 金额 180000', '通过', '正常', '1.2 秒'),
      sim('SIM-002', '订单 PO-2026-1202 金额 12000', '通过', '条件不满足', '0.8 秒'),
      sim('SIM-003', '订单 PO-2026-1203 供应商名称为空', '通过', '空值', '1.5 秒'),
      sim('SIM-004', '订单 PO-2026-1204 无审批人', '通过', '无审批人', '1.1 秒'),
    ],
    versions: [
      version('V0.1', '新建', '建立流程骨架与节点清单', '周敏', '2026-12-10 10:20'),
      version('V0.2', '调整', '增加异常通知与日志节点', '周敏', '2026-12-14 16:05'),
      version('V0.3', '调整', '补充仿真记录与门禁结论', '周敏', '2026-12-18 09:30'),
    ],
  },
  {
    id: 'flow-2', flowCode: 'AF-2026-002', flowName: '员工任职自动分角色', businessDomain: '人力资源', triggerDesc: '任职变更单审核通过后', status: '已发布', runCount: 128, successRate: '99.2%', lastRunAt: '2026-12-20 09:12', owner: '林岚',
    description: '任职变更单审核通过后，按岗位计算应得角色并调整角色，写入档案并通知发起人。',
    runIdentity: '发起人', dataScope: '权限中心·本人角色', triggerObject: '任职变更单', writeCount: 2, idempotentKey: '工号+角色', simPassRate: '2/2', gateConclusion: '门禁通过，可发布',
    nodes: [
      node(1, '任职单据生效', '触发', '监听任职变更单审核通过事件', '任职变更单审核通过后触发'),
      node(2, '读取员工信息', '查询', '按工号读取员工姓名、岗位与部门', '员工信息读取规则'),
      node(3, '判断事件类型', '判断', '区分入职、岗位调整与离职事件', '事件类型判断规则'),
      node(4, '计算应得角色', '计算', '按岗位映射计算应得角色集合', '岗位角色映射规则'),
      node(5, '分配角色', '处理', '分配应得角色中尚未拥有的角色', '角色分配规则'),
      node(6, '计算角色差集', '计算', '计算现有角色与应得角色的差集', '角色差集规则'),
      node(7, '调整角色', '处理', '收回差集角色并保留应得角色', '角色调整规则'),
      node(8, '汇合分支', '控制', '汇合分配与调整两条分支结果', '分支汇合规则'),
      node(9, '写入档案并通知', '处理', '写入任职档案并通知发起人', '档案写入与通知规则'),
      node(10, '结束', '结束', '释放流程上下文', '流程结束规则'),
    ],
    issues: [
      issue('ISS-001', '权限', '收回差集角色时未校验是否为管理员角色', '调整角色节点', '待处理'),
      issue('ISS-002', '边界', '员工同时命中多个岗位时角色合并规则未明确', '计算应得角色节点', '已处理'),
    ],
    sims: [
      sim('SIM-001', '任职变更单 HR-20261220-0117', '通过', '正常', '0.9 秒'),
      sim('SIM-002', '任职变更单 HR-20261219-0089', '未通过', '接口超时', '6.2 秒'),
    ],
    versions: [
      version('V1.0', '新建', '建立任职自动分角色流程', '林岚', '2026-11-02 09:30'),
      version('V1.1', '调整', '增加角色差集收回', '林岚', '2026-11-20 16:40'),
      version('V1.2', '调整', '补充读取失败重试与日志', '林岚', '2026-12-05 11:15'),
    ],
  },
  {
    id: 'flow-3', flowCode: 'AF-2026-003', flowName: '员工离职权限回收', businessDomain: '人力资源', triggerDesc: '离职单生效后', status: '已发布', runCount: 64, successRate: '100%', lastRunAt: '2026-12-20 08:40', owner: '林岚',
    description: '离职单生效后收回该员工全部角色，并通知人事与部门负责人。',
    runIdentity: '发起人', dataScope: '权限中心·本人角色', triggerObject: '离职单', writeCount: 2, idempotentKey: '工号+角色', simPassRate: '2/2', gateConclusion: '门禁通过，可发布',
    nodes: [
      node(1, '离职单生效', '触发', '监听离职单生效事件', '离职单生效后触发'),
      node(2, '收回全部角色', '处理', '收回该员工当前全部角色', '角色回收规则'),
      node(3, '通知人事与负责人', '通知', '向人事与部门负责人发送通知', '离职通知要求'),
    ],
    issues: [issue('ISS-001', '权限', '收回角色时未校验是否为系统管理员角色', '收回全部角色节点', '待处理')],
    sims: [sim('SIM-001', '离职单 HR-20261120-0032', '通过', '正常', '0.8 秒')],
    versions: [version('V1.0', '新建', '建立离职权限回收流程', '林岚', '2026-10-12 09:20')],
  },
  {
    id: 'flow-4', flowCode: 'AF-2026-004', flowName: '合同到期提醒', businessDomain: '合同管理', triggerDesc: '每天 09:00', status: '草稿', runCount: 0, successRate: '—', lastRunAt: '—', owner: '陈默',
    description: '每天 09:00 扫描合同到期日，提前 30 天提醒合同负责人。',
    runIdentity: '系统', dataScope: '合同管理·全部合同', triggerObject: '合同', writeCount: 0, idempotentKey: '合同编号+提醒日期', simPassRate: '0/0', gateConclusion: '未仿真，暂不可发布',
    nodes: [
      node(1, '定时扫描合同', '触发', '每天 09:00 扫描合同到期日', '每天 09:00 触发'),
      node(2, '判断到期天数', '判断', '判断合同是否进入提醒窗口', '到期提醒窗口规则'),
      node(3, '发送到期提醒', '通知', '向合同负责人发送到期提醒', '到期提醒通知要求'),
    ],
    issues: [issue('ISS-001', '边界', '合同到期日为空时提醒日期无法计算', '判断到期天数节点', '待处理')],
    sims: [sim('SIM-001', '合同 HT-2024-0912 到期日 2027-01-19', '通过', '正常', '0.6 秒')],
    versions: [version('V0.1', '新建', '建立合同到期提醒流程', '陈默', '2026-12-11 14:10')],
  },
  {
    id: 'flow-5', flowCode: 'AF-2026-005', flowName: '库存低于安全库存自动补货', businessDomain: '库存管理', triggerDesc: '库存变动', status: '异常', runCount: 212, successRate: '94.3%', lastRunAt: '2026-12-20 07:05', owner: '陈默',
    description: '库存变动后判断是否低于安全库存，低于时生成补货申请。',
    runIdentity: '系统', dataScope: '库存管理·本仓库物料', triggerObject: '库存变动', writeCount: 2, idempotentKey: '物料编码+仓库编码', simPassRate: '1/3', gateConclusion: '存在越权写入问题，暂不可发布',
    nodes: [
      node(1, '库存变动触发', '触发', '监听库存变动事件', '库存变动触发'),
      node(2, '判断是否低于安全库存', '判断', '比较当前库存与安全库存', '安全库存判断规则'),
      node(3, '生成补货申请', '处理', '按差额生成补货申请', '补货申请生成规则'),
    ],
    issues: [issue('ISS-001', '权限', '生成补货申请时当前身份无写入权限', '生成补货申请节点', '待处理')],
    sims: [sim('SIM-001', '物料 M-2041 当前库存 12 安全库存 50', '未通过', '越权写入', '3.1 秒')],
    versions: [version('V1.3', '调整', '补充安全库存判断与补货申请', '陈默', '2026-12-16 11:45')],
  },
  {
    id: 'flow-6', flowCode: 'AF-2026-006', flowName: '试用期到期转正提醒', businessDomain: '人力资源', triggerDesc: '每天 08:00', status: '已发布', runCount: 96, successRate: '100%', lastRunAt: '2026-12-20 08:00', owner: '林岚',
    description: '每天 08:00 扫描试用期到期员工，提醒直接主管办理转正。',
    runIdentity: '系统', dataScope: '人力资源·全部员工', triggerObject: '员工', writeCount: 0, idempotentKey: '工号+提醒日期', simPassRate: '2/2', gateConclusion: '门禁通过，可发布',
    nodes: [
      node(1, '定时扫描员工', '触发', '每天 08:00 扫描试用期到期员工', '每天 08:00 触发'),
      node(2, '判断试用期是否到期', '判断', '判断试用期到期日是否已到', '试用期到期判断规则'),
      node(3, '发送转正提醒', '通知', '向直接主管发送转正提醒', '转正提醒通知要求'),
    ],
    issues: [issue('ISS-001', '占位', '员工直接主管为空时提醒对象显示占位符', '发送转正提醒节点', '已处理')],
    sims: [sim('SIM-001', '员工 E10305 试用期到期 2026-12-21', '通过', '正常', '0.7 秒')],
    versions: [version('V1.0', '新建', '建立试用期转正提醒流程', '林岚', '2026-11-08 10:05')],
  },
  {
    id: 'flow-7', flowCode: 'AF-2026-007', flowName: '月度考勤异常汇总', businessDomain: '考勤管理', triggerDesc: '每月 1 日 10:00', status: '运行中', runCount: 12, successRate: '100%', lastRunAt: '正在运行', owner: '周敏',
    description: '每月 1 日 10:00 汇总上月考勤异常记录并推送部门负责人。',
    runIdentity: '系统', dataScope: '考勤管理·本部门', triggerObject: '考勤记录', writeCount: 1, idempotentKey: '部门编码+月份', simPassRate: '1/1', gateConclusion: '门禁通过，可发布',
    nodes: [
      node(1, '定时汇总启动', '触发', '每月 1 日 10:00 启动汇总', '每月 1 日 10:00 触发'),
      node(2, '汇总考勤异常', '处理', '汇总上月考勤异常记录', '考勤异常汇总规则'),
      node(3, '推送部门负责人', '通知', '向部门负责人推送汇总结果', '汇总推送要求'),
    ],
    issues: [issue('ISS-001', '边界', '跨月补录的考勤记录未纳入汇总', '汇总考勤异常节点', '待处理')],
    sims: [sim('SIM-001', '部门 D-07 2026-11 考勤记录', '通过', '正常', '1.4 秒')],
    versions: [version('V1.1', '调整', '增加跨月补录记录处理', '周敏', '2026-12-02 15:30')],
  },
  {
    id: 'flow-8', flowCode: 'AF-2026-008', flowName: '采购申请超时催办', businessDomain: '采购管理', triggerDesc: '每小时', status: '已发布', runCount: 340, successRate: '98.8%', lastRunAt: '2026-12-20 10:00', owner: '周敏',
    description: '每小时扫描超时未处理的采购申请，向审批人发送催办通知。',
    runIdentity: '系统', dataScope: '采购管理·全部申请', triggerObject: '采购申请', writeCount: 1, idempotentKey: '申请编号+催办轮次', simPassRate: '3/3', gateConclusion: '门禁通过，可发布',
    nodes: [
      node(1, '每小时扫描申请', '触发', '每小时扫描超时未处理的采购申请', '每小时触发'),
      node(2, '判断是否超时', '判断', '判断申请是否超过处理时限', '超时判断规则'),
      node(3, '发送催办通知', '通知', '向审批人发送催办通知', '催办通知要求'),
    ],
    issues: [issue('ISS-001', '条件', '催办轮次上限未在需求中明确', '发送催办通知节点', '待处理')],
    sims: [sim('SIM-001', '申请 PA-20261218-0042 超时 48 小时', '通过', '正常', '0.5 秒')],
    versions: [version('V2.0', '调整', '增加催办轮次与通知模板', '周敏', '2026-12-09 17:20')],
  },
];

const logRow = (seq, name, type, status, duration, input, output, error) => ({ logSeq: seq, logNodeName: name, logNodeType: type, logStatus: status, logDuration: duration, logInput: input, logOutput: output, logError: error });
const skippedRows = (from, to, reason) => Array.from({ length: to - from + 1 }, (_, index) => logRow(from + index, ['读取员工信息', '判断事件类型', '计算应得角色', '分配角色', '计算角色差集', '调整角色', '汇合分支', '写入档案并通知'][index + 1] || '结束', ['查询', '判断', '计算', '处理', '计算', '处理', '控制', '处理'][index] || '结束', '跳过', '0 毫秒', '—', '—', reason));

const runs = [
  {
    id: 'run-1', runNo: 'RUN-8821', flowName: '员工任职自动分角色', triggerSource: '任职变更单 HR-20261220-0117', status: '成功', startedAt: '2026-12-20 09:12', durationMs: '861 毫秒', runIdentity: '发起人',
    nodeLog: [
      logRow(1, '任职单据生效', '触发', '成功', '32 毫秒', '任职变更单 HR-20261220-0117', '单据已生效', '—'),
      logRow(2, '读取员工信息', '查询', '成功', '118 毫秒', '工号 E10237', '姓名、岗位、部门', '—'),
      logRow(3, '判断事件类型', '判断', '成功', '45 毫秒', '任职变更单', '事件类型=岗位调整', '—'),
      logRow(4, '计算应得角色', '计算', '成功', '86 毫秒', '岗位=采购主管', '应得角色=采购主管、员工报销', '—'),
      logRow(5, '分配角色', '处理', '成功', '142 毫秒', '应得角色 2 项', '已分配 2 项', '—'),
      logRow(6, '计算角色差集', '计算', '成功', '77 毫秒', '现有角色 3 项', '差集=采购部长', '—'),
      logRow(7, '调整角色', '处理', '成功', '165 毫秒', '差集=采购部长', '已收回采购部长，保留员工报销', '—'),
      logRow(8, '汇合分支', '控制', '成功', '21 毫秒', '分支结果', '汇合完成', '—'),
      logRow(9, '写入档案并通知', '处理', '成功', '154 毫秒', '角色结果', '档案已写入，已通知发起人', '—'),
      logRow(10, '结束', '结束', '成功', '21 毫秒', '流程上下文', '流程结束', '—'),
    ],
  },
  {
    id: 'run-2', runNo: 'RUN-8790', flowName: '员工任职自动分角色', triggerSource: '任职变更单 HR-20261220-0114', status: '成功', startedAt: '2026-12-20 08:40', durationMs: '842 毫秒', runIdentity: '发起人',
    nodeLog: [
      logRow(1, '任职单据生效', '触发', '成功', '30 毫秒', '任职变更单 HR-20261220-0114', '单据已生效', '—'),
      logRow(2, '读取员工信息', '查询', '成功', '115 毫秒', '工号 E10237', '姓名、岗位、部门', '—'),
      logRow(3, '判断事件类型', '判断', '成功', '44 毫秒', '任职变更单', '事件类型=岗位调整', '—'),
      logRow(4, '计算应得角色', '计算', '成功', '84 毫秒', '岗位=采购主管', '应得角色=采购主管、员工报销', '—'),
      logRow(5, '分配角色', '处理', '成功', '139 毫秒', '应得角色 2 项', '已分配 2 项', '—'),
      logRow(6, '计算角色差集', '计算', '成功', '75 毫秒', '现有角色 3 项', '差集=采购部长', '—'),
      logRow(7, '调整角色', '处理', '成功', '162 毫秒', '差集=采购部长', '已收回采购部长，保留员工报销', '—'),
      logRow(8, '汇合分支', '控制', '成功', '20 毫秒', '分支结果', '汇合完成', '—'),
      logRow(9, '写入档案并通知', '处理', '成功', '152 毫秒', '角色结果', '档案已写入，已通知发起人', '—'),
      logRow(10, '结束', '结束', '成功', '21 毫秒', '流程上下文', '流程结束', '—'),
    ],
  },
  {
    id: 'run-3', runNo: 'RUN-8654', flowName: '员工任职自动分角色', triggerSource: '任职变更单 HR-20261219-0089', status: '失败', startedAt: '2026-12-19 07:05', durationMs: '6214 毫秒', runIdentity: '发起人',
    nodeLog: [
      logRow(1, '任职单据生效', '触发', '成功', '31 毫秒', '任职变更单 HR-20261219-0089', '单据已生效', '—'),
      logRow(2, '读取员工信息', '查询', '失败', '6183 毫秒', '工号 E10237', '—', '504 Gateway Timeout，重试 3 次后仍失败'),
      ...skippedRows(3, 10, '上游节点失败，未执行'),
    ],
  },
  {
    id: 'run-4', runNo: 'RUN-8702', flowName: '库存低于安全库存自动补货', triggerSource: '库存变动 20261220-0705', status: '失败', startedAt: '2026-12-20 07:05', durationMs: '3120 毫秒', runIdentity: '发起人',
    nodeLog: [
      logRow(1, '库存变动触发', '触发', '成功', '28 毫秒', '库存变动 20261220-0705', '事件已接收', '—'),
      logRow(2, '判断是否低于安全库存', '判断', '成功', '34 毫秒', '物料 M-2041 当前库存 12 安全库存 50', '低于安全库存', '—'),
      logRow(3, '生成补货申请', '处理', '失败', '3058 毫秒', '补货数量 38', '—', '403 Forbidden，当前身份无补货申请写入权限'),
    ],
  },
];

const withDetails = (rows, key) => rows.map((row, index) => ({ id: key + '-' + (index + 1), ...row }));
const flowRecords = flows.map(flow => {
  const { nodes, issues, sims, versions, ...fields } = flow;
  return { ...fields, details: { nodes: withDetails(nodes, 'n'), issues: withDetails(issues, 'i'), sims: withDetails(sims, 's'), versions: withDetails(versions, 'v') } };
});
const runRecords = runs.map(run => {
  const { nodeLog, ...fields } = run;
  return { ...fields, details: { nodeLog: withDetails(nodeLog, 'l') } };
});

const column = (key, label, type, width, extra = {}) => ({ key, label, type, width, ...extra });
const nodeColumns = editable => [
  column('nodeSeq', '节点序号', 'number', 90, editable ? { editable: true } : {}),
  column('nodeName', '节点名称', 'text', 160, editable ? { editable: true } : {}),
  column('nodeType', '节点类型', 'text', 100, editable ? { editable: true } : {}),
  column('nodeDesc', '节点说明', 'text', 260, editable ? { editable: true } : {}),
  column('nodeBasis', '需求依据', 'text', 220, editable ? { editable: true } : {}),
];
const issueColumns = editable => [
  column('issueNo', '问题编号', 'text', 110, editable ? { editable: true } : {}),
  column('issueType', '问题类型', 'text', 100, editable ? { editable: true } : {}),
  column('issueDesc', '问题描述', 'text', 300, editable ? { editable: true } : {}),
  column('issueScope', '影响范围', 'text', 160, editable ? { editable: true } : {}),
  column('issueStatus', '处理状态', 'text', 100, editable ? { editable: true } : {}),
];
const simColumns = [
  column('simBatch', '仿真批次', 'text', 110),
  column('simSample', '样例数据', 'text', 260),
  column('simAssert', '断言结果', 'text', 100),
  column('simBoundary', '覆盖边界', 'text', 140),
  column('simDuration', '耗时', 'text', 90),
];
const versionColumns = [
  column('versionNo', '版本号', 'text', 90),
  column('changeType', '变更类型', 'text', 100),
  column('changeDesc', '变更说明', 'text', 280),
  column('changeBy', '变更人', 'text', 90),
  column('changeAt', '变更时间', 'text', 150),
];
const logColumns = [
  column('logSeq', '节点序号', 'number', 90),
  column('logNodeName', '节点名称', 'text', 150),
  column('logNodeType', '节点类型', 'text', 90),
  column('logStatus', '执行状态', 'text', 90),
  column('logDuration', '耗时', 'text', 100),
  column('logInput', '输入摘要', 'text', 240),
  column('logOutput', '输出摘要', 'text', 240),
  column('logError', '错误信息', 'text', 260),
];

const weekNames = ['日', '一', '二', '三', '四', '五', '六'];
const today = new Date(Date.UTC(2026, 11, 20));
const weekDays = Array.from({ length: 7 }, (_, index) => {
  const day = new Date(today.getTime() - (6 - index) * 86400000);
  return { week: weekNames[day.getUTCDay()], date: String(day.getUTCDate()), lunar: '' };
});
const todayWeek = weekNames[today.getUTCDay()];

const home = {
  hello: '你好，林岚',
  profile: { name: '林岚', org: '流程治理中心', date: '2026-12-20 周' + todayWeek },
  messageMetrics: [
    { label: '待处理问题', value: '3' },
    { label: '待确认契约', value: '2' },
    { label: '未仿真流程', value: '1' },
  ],
  focusTitle: '流程概况',
  focusMetrics: [
    { label: '自动化流程总数', source: { dataset: 'automationFlow', fn: 'count' }, icon: 'a1' },
    { label: '已发布流程数', source: { dataset: 'automationFlow', fn: 'count', where: { field: 'status', equals: '已发布' } }, icon: 'a2' },
    { label: '草稿流程数', source: { dataset: 'automationFlow', fn: 'count', where: { field: 'status', equals: '草稿' } }, icon: 'a3' },
    { label: '异常流程数', source: { dataset: 'automationFlow', fn: 'count', where: { field: 'status', equals: '异常' } }, icon: 'a4' },
    { label: '今日运行成功率', value: '98.6%', icon: 'b1' },
  ],
  regionalTitle: '各业务域流程分布',
  regionalKpis: [
    { label: '业务域数', source: { dataset: 'automationFlow', fn: 'groupCount', field: 'businessDomain' }, tone: 'kpiBlue', meta: [{ label: '流程总数', source: { dataset: 'automationFlow', fn: 'count' } }] },
    { label: '运行中流程', source: { dataset: 'automationFlow', fn: 'count', where: { field: 'status', equals: '运行中' } }, tone: 'kpiGreen', meta: [] },
  ],
  regions: [
    { name: '采购管理', sales: 25, stock: 13 },
    { name: '人力资源', sales: 38, stock: 38 },
    { name: '库存管理', sales: 13, stock: 0 },
    { name: '合同管理', sales: 13, stock: 0 },
    { name: '考勤管理', sales: 13, stock: 0 },
  ],
  regionalLegend: ['流程数占比', '已发布占比'],
  trendTitle: '近 7 日流程触发次数（演示数据）',
  trendFilters: ['运行日期', '至', '运行日期'],
  trendKpis: [
    { label: '运行记录数', source: { dataset: 'automationRun', fn: 'count' }, tone: 'kpiBlue', meta: [{ label: '成功', source: { dataset: 'automationRun', fn: 'count', where: { field: 'status', equals: '成功' } } }] },
    { label: '失败运行', source: { dataset: 'automationRun', fn: 'count', where: { field: 'status', equals: '失败' } }, tone: 'kpiGreen', meta: [] },
  ],
  trendBars: [62, 48, 70, 55, 83, 40, 100],
  trendMonths: ['12-14', '12-15', '12-16', '12-17', '12-18', '12-19', '12-20'],
  serviceGroups: [
    { title: '流程治理服务', tone: 'collabService', items: [
      { title: '采购高风险订单复核', target: 'AutomationFlowDetail', recordId: 'flow-1' },
      { title: '员工任职自动分角色', target: 'AutomationFlowDetail', recordId: 'flow-2' },
      { title: '库存低于安全库存自动补货', target: 'AutomationFlowDetail', recordId: 'flow-5' },
    ] },
    { title: '运行监控服务', tone: 'financeService', items: [
      { title: '运行记录列表', target: 'AutomationRunList' },
      { title: '失败运行日志', target: 'RunLogDetail', recordId: 'run-3' },
    ] },
  ],
  quickApps: [
    { title: '自动化流程', target: 'AutomationFlowList', icon: 'a2' },
    { title: '运行记录', target: 'AutomationRunList', icon: 'b3' },
  ],
  scheduleTitle: '运行日程',
  scheduleDate: '12月20日',
  weekDays,
  activeDay: '20',
  scheduleEmpty: '今日无运行计划',
  noticeTitle: '公告',
  noticeEmpty: '暂无公告',
  helpTitle: '帮助中心',
  helpText: '流程治理与运行监控说明见自动化流程列表与运行记录列表。',
};

const plan = {
  version: 1,
  name: 'ai-automation',
  terminal: 'pc',
  title: 'AI 自动化',
  requirement: 'requirements.md',
  frame: 'workbench',
  theme: 'red',
  entry: 'AutomationHome',
  semanticReview: {
    status: 'complete',
    method: 'agent',
    reviewer: 'agent:kimi-code',
    findings: [],
    rules: [],
    unresolved: [],
  },
  businessFlowDiagram: { choice: 'skip', sourceQuote: quote('本次不生成业务流程图') },
  shellScope: { sourceQuote: quote('本次保留 BIP 工作台外壳，使用工作台外壳交付。') },
  requirementCoverage: { unimplemented: [], approximated: [] },
  requirementAttestation: {
    delivered: 'FULL',
    reason: '六个页面、两条流程主线、首页指标与入口、明细页签与演示数据均按需求原文逐句登记并出包；语义与页面效果仍需人工与浏览器验收。',
  },
  usageIntent: JSON.parse(fs.readFileSync(path.join(dir, 'usage-intent.json'), 'utf8')),
  entities: {
    automationHome: { identity: 'id', fields: [], records: [] },
    automationFlow: { identity: 'flowCode', fields: flowFields, records: flowRecords },
    automationRun: { identity: 'runNo', fields: runFields, records: runRecords },
  },
  pages: [
    {
      key: 'AutomationHome',
      title: 'AI 自动化工作台',
      kind: 'workbench',
      entity: 'automationHome',
      actions: ['open-page', 'recent'],
      sourceQuote: L.home,
      sourceQuotes: [L.focus, L.quick, L.service, L.homeDemo],
      home,
    },
    {
      key: 'AutomationFlowList',
      title: '自动化流程列表',
      kind: 'list',
      entity: 'automationFlow',
      fieldKeys: ['flowCode', 'flowName', 'businessDomain', 'triggerDesc', 'status', 'runCount', 'successRate', 'lastRunAt', 'owner'],
      actions: ['search', 'advanced-search', 'browse'],
      sourceQuote: L.flowList,
      sourceQuotes: [L.flowStatus, L.domain, L.flowRecords, ...flowRecordLines],
      routes: { detail: 'AutomationFlowDetail' },
      config: { linkNavigationRequired: true },
      query: [
        { key: 'flowCode', label: '流程编号', type: 'text', filterKeys: ['flowCode'] },
        { key: 'flowName', label: '流程名称', type: 'text', filterKeys: ['flowName'] },
        { key: 'status', label: '流程状态', options: ['已发布', '草稿', '异常', '运行中'] },
      ],
    },
    {
      key: 'AutomationFlowDetail',
      title: '自动化流程详情',
      kind: 'detail',
      entity: 'automationFlow',
      detailEditPolicy: { mode: 'editable', sourceQuote: quote('自动化流程详情页支持编辑') },
      actions: ['edit', 'return'],
      sourceQuote: L.flowDetail,
      sourceQuotes: [L.tabs, L.nodeCols, L.issueCols, L.simCols, L.versionCols, L.demo],
      routes: { list: 'AutomationFlowList', edit: 'AutomationFlowEdit' },
      config: {
        tabs: [
          { key: 'nodes', label: '节点清单' },
          { key: 'issues', label: '问题清单' },
          { key: 'sims', label: '仿真记录' },
          { key: 'versions', label: '版本与变更' },
        ],
        tables: {
          'detail-nodes': { columns: nodeColumns(false) },
          'detail-issues': { columns: issueColumns(false) },
          'detail-sims': { columns: simColumns },
          'detail-versions': { columns: versionColumns },
        },
      },
    },
    {
      key: 'AutomationFlowEdit',
      title: '自动化流程编辑',
      kind: 'edit',
      entity: 'automationFlow',
      fieldKeys: ['flowCode', 'flowName', 'businessDomain', 'triggerDesc', 'status', 'runCount', 'successRate', 'lastRunAt', 'owner', 'description'],
      actions: ['save', 'cancel', 'return', 'add-row', 'delete-row'],
      sourceQuote: L.edit,
      routes: { list: 'AutomationFlowList', detail: 'AutomationFlowDetail' },
      saveNavigation: { target: 'detail', sourceQuote: quote('保存后跳转到详情页') },
      config: {
        tabs: [
          { key: 'nodes', label: '节点清单' },
          { key: 'issues', label: '问题清单' },
        ],
        tables: {
          'detail-nodes': { columns: nodeColumns(true) },
          'detail-issues': { columns: issueColumns(true) },
        },
      },
    },
    {
      key: 'AutomationRunList',
      title: '运行记录列表',
      kind: 'list',
      entity: 'automationRun',
      fieldKeys: ['runNo', 'flowName', 'triggerSource', 'status', 'startedAt', 'durationMs', 'runIdentity'],
      actions: ['search', 'advanced-search', 'browse'],
      sourceQuote: L.runList,
      sourceQuotes: [L.runStatus, L.runRecords, ...runRecordLines],
      routes: { detail: 'RunLogDetail' },
      config: { linkNavigationRequired: true },
      query: [
        { key: 'runNo', label: '运行编号', type: 'text', filterKeys: ['runNo'] },
        { key: 'flowName', label: '所属流程', type: 'text', filterKeys: ['flowName'] },
        { key: 'status', label: '运行状态', options: ['成功', '失败', '运行中'] },
      ],
    },
    {
      key: 'RunLogDetail',
      title: '运行日志详情',
      kind: 'detail',
      entity: 'automationRun',
      detailEditPolicy: { mode: 'readonly', sourceQuote: quote('运行日志详情为只读') },
      actions: ['return'],
      sourceQuote: L.logDetail,
      sourceQuotes: [L.logCols, L.readonly],
      routes: { list: 'AutomationRunList' },
      config: {
        tabs: [{ key: 'nodeLog', label: '节点日志' }],
        tables: { 'detail-nodeLog': { columns: logColumns } },
      },
    },
  ],
};

fs.writeFileSync(path.join(dir, 'plan-authored.json'), JSON.stringify(plan, null, 2) + '\n');
console.log('wrote plan-authored.json', JSON.stringify(plan).length, 'bytes');
