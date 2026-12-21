// What a PASS interaction row has to have read, not just that it read something.
//
// `verify-design-run.mjs` used to ask only "is `evidence` non-empty" (评审 B 路 P2-2), so `{fabricated:true}`
// satisfied it, and so did a row that claims the cancel worked while its own numbers say the record changed.
// The browser suite checks these same fields by hand, but a hand-written check inside a test file is not
// something an independent verifier can re-run - so the invariants live here and both consumers read this table.
//
// A rule names the fields it compares and shows their observed values when it fails, so a refusal can be
// checked by eye instead of by trusting the predicate.
import {businessDialogGeometryValid,businessDialogRegionsStable} from './business-dialog-geometry.mjs';
import {inlineAlertEvidenceValid} from './inline-alert-evidence.mjs';
export function businessDialogCheckboxEvidenceValid(e){
 const declared=e.expected?.fields?.filter(field=>field.type==='checkbox')||[],layout=e.expected?.checkboxFields||[],items=e.checkboxEvidence;
 if(!declared.length)return (items===undefined||Array.isArray(items)&&items.length===0)&&Array.isArray(layout)&&layout.length===0;
 if(!Array.isArray(items)||items.length!==declared.length||!Array.isArray(layout)||layout.length!==declared.length)return false;
 const snapshot=value=>value&&typeof value.present==='boolean'&&(value.present?typeof value.value==='boolean':!Object.hasOwn(value,'value'));
 const equal=(a,b)=>snapshot(a)&&snapshot(b)&&a.present===b.present&&a.value===b.value;
 return declared.every((field,index)=>{
  const item=items[index],expected=layout[index];
  if(!item||item.key!==field.key||expected?.key!==field.key||typeof expected.disabled!=='boolean'||typeof expected.required!=='boolean'||item.writable!==!expected.disabled||item.required!==expected.required)return false;
  if(!snapshot(item.before)||!equal(item.before,item.cancel)||!snapshot(item.formInitial)||item.formInitial.present!==true||item.before.present&&item.before.value!==item.formInitial.value)return false;
  if(!item.saved?.present||typeof item.expectedSaved!=='boolean'||item.saved.value!==item.expectedSaved||!equal(item.saved,item.reloaded))return false;
  if(!Array.isArray(item.operations))return false;
  if(!item.writable)return item.operations.length===0&&item.saved.value===item.formInitial.value;
  if(!item.operations.every(op=>['cancel','save'].includes(op.phase)&&op.method==='setChecked'&&op.inputType==='checkbox'&&typeof op.before==='boolean'&&typeof op.value==='boolean'&&op.checked===op.value&&op.collected===op.value&&op.disabled===false))return false;
  if(!['cancel','save'].every(phase=>[false,true].every(value=>item.operations.some(op=>op.phase===phase&&op.before===!value&&op.value===value))))return false;
  return !item.required||(item.falseValidation?.value===false&&item.falseValidation.valid===true&&item.falseValidation.error==='');
 });
}
export const EVIDENCE_RULES = [
  {id:'sequence-inline-alert',rules:[{name:'每条声明的平面提示匹配官方样式、持续显示、真实关闭和业务隔离',fields:['expected','observed','afterWait','waitedMs','businessBefore','businessAfter','close','layoutBefore','layoutAfter','requireFooter'],ok:inlineAlertEvidenceValid}]},

  {id:'sequence-business-dialog',rules:[
    {name:'声明的业务弹窗身份、字段和布局均实际匹配',fields:['expected','key','title','fields','preset','columns','appearance'],ok:e=>e.expected?.key===e.key&&e.expected?.title===e.title&&JSON.stringify(e.expected?.fields)===JSON.stringify(e.fields)&&e.expected?.preset===e.preset&&e.expected?.columns===e.columns&&e.expected?.appearance===e.appearance},
    {name:'取消关闭且没有改写存储或父状态',fields:['cancelClosed','cancelUnchanged'],ok:e=>e.cancelClosed===true&&e.cancelUnchanged===true},
    {name:'每个单值 checkbox 真实双向操作、取消隔离、保存重开仍为 boolean，必填 false 合法',fields:['checkboxEvidence','expected'],ok:businessDialogCheckboxEvidenceValid},
    {name:'逐个可写非 boolean 必填字段执行空值保存并被阻止',fields:['requiredDeclared','requiredFields'],ok:e=>Array.isArray(e.requiredDeclared)&&Array.isArray(e.requiredFields)&&JSON.stringify(e.requiredDeclared)===JSON.stringify(e.requiredFields.map(field=>field.key))&&e.requiredFields.every(field=>field.blocked===true&&Boolean(field.error))},
    {name:'保存具名记录所有实际表单值',fields:['storeKey','savedId','savedFields','expectedFields'],ok:e=>Boolean(e.storeKey)&&Boolean(e.savedId)&&e.expectedFields?.length>0&&JSON.stringify(e.savedFields)===JSON.stringify(e.expectedFields)},
    {name:'保存数量正确并与父状态、其他记录隔离',fields:['countCorrect','parentUnchanged','otherRowsUnchanged'],ok:e=>e.countCorrect===true&&e.parentUnchanged===true&&e.otherRowsUnchanged===true},
    {name:'实际框体、字段边框、分区和页脚符合preset且错误与滚动不破坏布局',fields:['geometry','expected'],ok:e=>businessDialogGeometryValid(e.geometry?.initial,e.expected)&&businessDialogGeometryValid(e.geometry?.scrolled,e.expected)&&businessDialogRegionsStable(e.geometry?.initial,e.geometry?.scrolled)&&Array.isArray(e.geometry?.invalid)&&e.geometry.invalid.every(g=>businessDialogGeometryValid(g,e.expected)&&businessDialogRegionsStable(e.geometry.initial,g))},
    {name:'从真实文档或外层离线HTML重开同页后持久记录相同',fields:['reloadPersisted','reloadVia','reopenedPageKey','expected'],ok:e=>e.reloadPersisted===true&&['native-document-navigation','offline-host-reload'].includes(e.reloadVia)&&e.reopenedPageKey===e.expected?.page}
  ]},
  {
    id: 'sequence-cancel-switch',
    rules: [
      { name: '取消后还是那条记录', fields: ['recordIdBefore', 'recordIdAfterCancel'], ok: e => Boolean(e.recordIdBefore) && e.recordIdAfterCancel === e.recordIdBefore },
      { name: '取消前确实是脏态', fields: ['dirtyBeforeGuard'], ok: e => e.dirtyBeforeGuard === true },
      { name: '取消后输入还在', fields: ['token', 'valueAfterCancel'], ok: e => Boolean(e.token) && e.valueAfterCancel === e.token },
      { name: '确认框真的关了，不是不再响应', fields: ['dialogGone'], ok: e => e.dialogGone === true },
      { name: '取消按钮是真点到的', fields: ['cancelClicked'], ok: e => Boolean(e.cancelClicked && Object.keys(e.cancelClicked).length) },
    ],
  },
  {
    id: 'sequence-confirm-switch',
    rules: [
      { name: '确定前就知道要换到哪条', fields: ['wantedRecordId'], ok: e => Boolean(e.wantedRecordId) },
      { name: '确定后换到了另一条记录', fields: ['recordIdBefore', 'recordIdAfterConfirm'], ok: e => Boolean(e.recordIdBefore) && Boolean(e.recordIdAfterConfirm) && e.recordIdAfterConfirm !== e.recordIdBefore },
      { name: '换到的正是想要的那条', fields: ['recordIdAfterConfirm', 'wantedRecordId'], ok: e => e.recordIdAfterConfirm === e.wantedRecordId },
      { name: '被放弃的输入没留在页面上', fields: ['abandonedTokenStillVisible'], ok: e => e.abandonedTokenStillVisible === false },
      { name: '确定按钮是真点到的', fields: ['confirmed'], ok: e => Boolean(e.confirmed && Object.keys(e.confirmed).length) },
    ],
  },
  {
    id: 'sequence-input-protection',
    rules: [
      { name: '点同一条记录不该弹确认', fields: ['dialogAppearedForSameRecord'], ok: e => e.dialogAppearedForSameRecord === false },
      { name: '同一条记录点击后还是那条', fields: ['recordIdBefore', 'recordIdAfterSameRecordClick'], ok: e => e.recordIdAfterSameRecordClick === e.recordIdBefore },
      { name: '被拒绝时确认框仍开着', fields: ['guardStillOpen'], ok: e => e.guardStillOpen === true },
      { name: '被拒绝的那次切换没吃掉输入', fields: ['token', 'valueWhileGuardOpen'], ok: e => Boolean(e.token) && e.valueWhileGuardOpen === e.token },
      { name: '守卫期间记录身份没换', fields: ['recordIdBefore', 'recordIdWhileGuard'], ok: e => e.recordIdWhileGuard === e.recordIdBefore },
      { name: '写进去的就是这次要的 token', fields: ['token', 'wroteValue'], ok: e => e.wroteValue === e.token },
      { name: '状态条这一半要自陈观测到没有', fields: ['hostStatusObserved'], ok: e => typeof e.hostStatusObserved === 'boolean' },
      { name: '状态条结论要与自己声明的观测范围一致', fields: ['hostStatusObserved', 'hostStatusBasis'], ok: e => (e.hostStatusObserved === true ? /非空文本|矛盾|拒绝说明/.test(String(e.hostStatusBasis)) : /未观测/.test(String(e.hostStatusBasis))) },
      { name: '声明未观测时要说清是控件不在还是控件没说话', fields: ['hostStatusObserved', 'hostStatusWidget', 'hostStatusBasis'], ok: e => e.hostStatusObserved === true || (e.hostStatusWidget === 'present' ? /控件在页面上存在/.test(String(e.hostStatusBasis)) : /控件不存在|unreadable/.test(String(e.hostStatusBasis))) },
      { name: '声称读到拒绝说明时，等待与读数要留痕', fields: ['hostStatusRefusalText', 'hostStatusWaitedMs', 'hostStatusSawText'], ok: e => e.hostStatusRefusalText !== true || (typeof e.hostStatusWaitedMs === 'number' && e.hostStatusSawText === true) },
      { name: '说未观测，两次读取里就得真有一次是空的', fields: ['hostStatusObserved', 'hostStatus', 'hostStatusBefore'], ok: e => e.hostStatusObserved === true || !String(e.hostStatus ?? '').trim() || !String(e.hostStatusBefore ?? '').trim() },
    ],
  },
  {
    id: 'sequence-save-persist',
    rules: [
      { name: '保存真的落进存储', fields: ['persistedInStore'], ok: e => e.persistedInStore === true },
      { name: '核的是页面里真读到过那个值', fields: ['typedSave', 'savedValue'], ok: e => Boolean(e.savedValue) && e.typedSave === e.savedValue },
      { name: '落盘的存储键要具名', fields: ['storeKey'], ok: e => Boolean(e.storeKey) },
    ],
  },
  {
    id: 'sequence-cancel-discard',
    rules: [
      { name: '丢弃前真的看到过确认框', fields: ['guardAppearedForDiscard'], ok: e => e.guardAppearedForDiscard === true },
      { name: '被放弃的输入没进存储', fields: ['storeLeakedDiscarded'], ok: e => e.storeLeakedDiscarded === false },
      { name: '保存过的那个值还在存储里', fields: ['storeHasSaved', 'savedValue'], ok: e => e.storeHasSaved === true && Boolean(e.savedValue) },
      { name: '要丢弃的值是这次真写进去的', fields: ['discardedValue'], ok: e => Boolean(e.discardedValue) },
    ],
  },
  // 移动形状（评审 F112）：守卫发生在"离开这一页"那一刻，所以核的字段与 PC 的换记录不同。
  {
    id: 'sequence-mobile-leave-guard',
    rules: [
      { name: '未保存时离开必须真的弹框', fields: ['guardAppeared'], ok: e => e.guardAppeared === true },
      { name: '弹框说的必须是未保存会丢', fields: ['guardText'], ok: e => /未保存|丢/.test(String(e.guardText)) },
      { name: '再次离开不许把输入吃掉', fields: ['token', 'valueWhileGuardOpen'], ok: e => Boolean(e.token) && e.valueWhileGuardOpen === e.token },
      { name: '守卫期间确认框还在', fields: ['guardStillOpen'], ok: e => e.guardStillOpen === true },
      { name: '写进去的就是这次要的 token', fields: ['token', 'wroteValue'], ok: e => e.wroteValue === e.token },
    ],
  },
  {
    id: 'sequence-mobile-cancel-keep',
    rules: [
      { name: '取消按钮是真点到的', fields: ['cancelClicked'], ok: e => Boolean(e.cancelClicked && e.cancelClicked.via) },
      { name: '取消后确认框要真的关掉', fields: ['dialogGone'], ok: e => e.dialogGone === true },
      { name: '取消后还停在同一份编辑文档', fields: ['editorFile', 'stayedFile'], ok: e => Boolean(e.editorFile) && e.stayedFile === e.editorFile },
      { name: '取消后输入还在', fields: ['token', 'valueAfterCancel'], ok: e => Boolean(e.token) && e.valueAfterCancel === e.token },
    ],
  },
  {
    id: 'sequence-mobile-confirm-leave',
    rules: [
      { name: '确认前真的看到过守卫', fields: ['guardAppearedForDiscard'], ok: e => e.guardAppearedForDiscard === true },
      { name: '确定按钮是真点到的', fields: ['confirmed'], ok: e => Boolean(e.confirmed && e.confirmed.via) },
      { name: '确认后真的离开了编辑文档', fields: ['editorFile', 'leftFile', 'leftEditor'], ok: e => e.leftEditor === true && Boolean(e.editorFile) && e.leftFile !== e.editorFile },
      { name: '被丢弃的值没进存储', fields: ['storeLeakedDiscarded'], ok: e => e.storeLeakedDiscarded === false },
      { name: '存储是真读过的', fields: ['storeKeys', 'storeCheckedVia'], ok: e => Array.isArray(e.storeKeys) && Boolean(e.storeCheckedVia) },
      // 阳性对照（交叉复核 NF-2／F133）：空存储不能同时当"没落盘"的证据和"读得到"的证据。
      { name: '同会话先有一次保存真的落了盘', fields: ['controlLanded', 'storeHasSaved', 'savedValue'], ok: e => e.controlLanded === true && e.storeHasSaved === true && Boolean(e.savedValue) },
      { name: '存储里至少有一条键', fields: ['storeKeys'], ok: e => Array.isArray(e.storeKeys) && e.storeKeys.length >= 1 },
      { name: '要丢弃的值是这次真写进去的', fields: ['discardedValue', 'typedDiscard'], ok: e => Boolean(e.discardedValue) && e.typedDiscard === e.discardedValue },
    ],
  },
];

// 动作序列行（查询／新增／编辑／复制／联动／壳层页签）也是 PASS 行，也得能被独立复算。
// 交叉复核 NF-3 的洞就在这之前并不存在：表是白名单，"没登记规则"被当成"没有违规"，
// 于是一条新造的行带着 {fabricated:true} 也能过验证器。现在缺规则本身就是违规（见 evidenceViolations 末尾）。
const ARR_EMPTY = value => Array.isArray(value) && value.length === 0;
const NOT_EMPTY_ARRAY = value => Array.isArray(value) && value.length >= 1;
EVIDENCE_RULES.push(
  {
    id: 'sequence-search',
    rules: [
      { name: '查询词是这次真写进去的值', fields: ['field', 'value'], ok: e => Boolean(e.field) && Boolean(e.value) },
      { name: '筛选确实把列表收窄了', fields: ['rowsBefore', 'rowsAfter'], ok: e => Number(e.rowsBefore) > Number(e.rowsAfter) },
      { name: '没有留下不匹配的行', fields: ['unmatched'], ok: e => ARR_EMPTY(e.unmatched) },
    ],
  },
  {
    id: 'sequence-create',
    rules: [
      { name: '新记录真的落进存储', fields: ['persisted'], ok: e => e.persisted === true },
      { name: '只多出这一条新记录', fields: ['newIds'], ok: e => NOT_EMPTY_ARRAY(e.newIds) && e.newIds.length === 1 && ((typeof e.newIds[0] === 'string' && e.newIds[0].trim() !== '') || (typeof e.newIds[0] === 'number' && Number.isFinite(e.newIds[0]))) },
      { name: '写入的字段都在页面上读到了', fields: ['written', 'notVisible'], ok: e => NOT_EMPTY_ARRAY(e.written) && ARR_EMPTY(e.notVisible) },
      { name: '落盘的存储键要具名', fields: ['storageKey', 'identityField'], ok: e => Boolean(e.storageKey) && Boolean(e.identityField) },
    ],
  },
  {
    id: 'sequence-edit',
    rules: [
      { name: '编辑的是既有那条记录', fields: ['id', 'identityField'], ok: e => Boolean(e.id) && Boolean(e.identityField) },
      { name: '保存动作真的落盘', fields: ['saved'], ok: e => e.saved === true },
      { name: '改的就是这个字段且写进了值', fields: ['field', 'value'], ok: e => Boolean(e.field) && Boolean(e.value) },
      { name: '别的字段不许被顺手清空', fields: ['clearedFields'], ok: e => ARR_EMPTY(e.clearedFields) },
    ],
  },
  {
    id: 'sequence-copy',
    rules: [
      { name: '复制出新的一条而不是原条', fields: ['sourceId', 'newId'], ok: e => Boolean(e.sourceId) && Boolean(e.newId) && e.newId !== e.sourceId },
      { name: '新记录真的落进存储', fields: ['persisted'], ok: e => e.persisted === true },
      { name: '该重算的字段没被原样搬过来', fields: ['fieldsNotCarried'], ok: e => ARR_EMPTY(e.fieldsNotCarried) },
      { name: '落地页在交付声明的范围内', fields: ['carriedBack', 'declaredSurface'], ok: e => Array.isArray(e.declaredSurface) && e.declaredSurface.includes(e.carriedBack) },
    ],
  },
  {
    id: 'sequence-composition-linkage',
    rules: [
      { name: '联动关系与源记录要具名', fields: ['relationship', 'rowId'], ok: e => Boolean(e.relationship) && Boolean(e.rowId) },
      { name: '目标窗格真的读到了那条记录的值', fields: ['token', 'targetText'], ok: e => Boolean(e.token) && String(e.targetText ?? '').includes(String(e.token)) },
      { name: '点击真的落在某个元素上', fields: ['clicked'], ok: e => Boolean(e.clicked && (e.clicked.tag || e.clicked.via)) },
    ],
  },
  {
    id: 'sequence-shell-tabs',
    rules: [
      { name: '壳层页签不是空的', fields: ['tabs'], ok: e => NOT_EMPTY_ARRAY(e.tabs) },
      { name: '交付声明的页集要读得到', fields: ['declaredPages'], ok: e => NOT_EMPTY_ARRAY(e.declaredPages) },
      { name: '声明过的页都能从壳层到达', fields: ['unreachable'], ok: e => ARR_EMPTY(e.unreachable) },
    ],
  },
  // 第 5 路复核 W4：这条会发 PASS／FAIL（shellSequence 逐页签一条），但表里没有它的判据——
  // 一旦有带壳的交付让它 PASS，闭集规则就会把"核不到"判成违规，浏览器套件与验证器同时红。
  // 判据按它自己带回的读数写，而不是让它继续当表外 id。
  {
    id: 'sequence-shell-navigation',
    rules: [
      { name: '页签要具名', fields: ['tab'], ok: e => Boolean(e.tab) },
      { name: '落地页就是页签声明的那一页', fields: ['expects', 'identity'], ok: e => Boolean(e.expects) && String(e.identity) === String(e.expects).replace(/\.html$/, '') },
      { name: '这一条真的等过阶段帧并留下帧清单', fields: ['waitedMs', 'frames'], ok: e => typeof e.waitedMs === 'number' && Array.isArray(e.frames) },
    ],
  },
);

export const SEVID = EVIDENCE_RULES.map(row => row.id);
export const SEQUENCE_IDS = SEVID;
// PC 工作台与移动离开守卫是同一句承诺的两种形状：套件的逐条要求只能按形状分头发，
// 否则 PC 报告会因为没有 sequence-mobile-* 而红（那不代表承诺没验）。
export const PC_SEQUENCE_IDS = SEVID.filter(id => !id.startsWith('sequence-mobile-'));
export const MOBILE_SEQUENCE_IDS = SEVID.filter(id => id.startsWith('sequence-mobile-'));
// "逐条必须在报告里露面"的要求要按档分头发，否则是拿某一档的形态当契约的保证：
// · 切换／保存／丢弃那半段——smoke 档也由 uncoveredSwitchSequences 具名（NO_COMPOSITION_HOST／NO_PANES），
//   所以任何档位都该看得到这五行，PASS 或带原因码的 NOT_COVERED；
// · 查询／新增／编辑／复制／联动这些动作序列行在 interaction 和 full 档真的点击（runner.mjs 在 profile!=='smoke'
//   跑 runPageSequences），smoke 档里它们的缺席由 page-not-opened-* 行与流程的 notCovered 具名；
// · 壳层页签只有交付自己声明了 app-shell 页时才存在，没有壳就不该被要求露面。
const PC_SWITCH_HALF = ['sequence-cancel-switch', 'sequence-confirm-switch', 'sequence-input-protection', 'sequence-save-persist', 'sequence-cancel-discard'];
export const PC_SWITCH_HALF_SEQUENCE_IDS = PC_SEQUENCE_IDS.filter(id => PC_SWITCH_HALF.includes(id));
export const PC_SHELL_SEQUENCE_IDS = PC_SEQUENCE_IDS.filter(id => id.startsWith('sequence-shell-'));
export const PC_ACTION_SEQUENCE_IDS = PC_SEQUENCE_IDS.filter(id => !PC_SWITCH_HALF.includes(id) && !PC_SHELL_SEQUENCE_IDS.includes(id));
export const rulesFor = id => EVIDENCE_RULES.find(candidate => candidate.id === id)?.rules ?? null;

const show = value => {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text === undefined ? '缺席' : text.length > 40 ? `${text.slice(0, 40)}…` : text;
};

// Returns violation strings for one browser result row: [] when the row makes no claim this table covers.
export function evidenceViolations(row) {
  if (!row || row.status !== 'PASS') return [];
  const rules = rulesFor(row.id);
  if (!rules) {
    // 白名单不再是掩体：一条自称成功的序列行如果没有可复算的判据，就等于没人核过它。
    return String(row.id ?? '').startsWith('sequence-')
      ? [`${row.id} 记为 PASS，但内容不变量表里没有它的任何判据（核不到＝没核过，不许算进通过）`]
      : [];
  }
  const evidence = row.evidence;
  if (!evidence || typeof evidence !== 'object' || !Object.keys(evidence).length) {
    return [`${row.id} 记为 PASS 却没带任何读数（evidence 为空）`];
  }
  return rules.filter(rule => !rule.ok(evidence)).map(rule =>
    `${row.id}·${rule.name}不成立（${rule.fields.map(field => `${field}=${show(evidence[field])}`).join('，')}）`);
}

// 第 5 路复核 W2（登记为 F142）：一句"要说清是哪一半没做到"的措辞判据原本只挂在 PC 那五条半段上，
// 动作序列行的 NOT_COVERED 只剩"reason 凑够 8 个字符"——于是 `{"reason":"本轮未覆盖"}` 这种话
// 对新增／编辑／复制行也算交代了。这里把措辞判据按 id 登记，与 PASS 判据同源：
// 每个会发 NOT_COVERED 的序列 id 都要点名它缺的是哪个前提，验证器与浏览器套件读同一张表。
const ABSENCE_CLAIM = /未|无|没有|缺|不是|少于|收起|未展开|已被换掉|不成立|拒绝|读不到|不存在|场所/;
export const UNCOVERED_MENTIONS = {
  'sequence-cancel-switch': /取消|确认|输入|丢弃|Pane|场所/,
  'sequence-confirm-switch': /确认|切换|记录|Pane|场所/,
  'sequence-input-protection': /输入|保护|状态条|Pane|场所/,
  'sequence-save-persist': /保存|落盘|编辑文档|Pane|场所/,
  'sequence-cancel-discard': /取消丢弃|丢弃|未验证|不成立|Pane|场所|存储|写不进/,
  'sequence-search': /查询框|筛选值|未渲染行/,
  'sequence-create': /新增控件|编辑路由|可写字段|对照/,
  'sequence-edit': /编辑路由|既有记录|编辑页|编辑文档/,
  'sequence-copy': /复制入口|记录|落地页/,
  'sequence-composition-linkage': /Pane|来源列表|文本标识|文档已不可读/,
  'sequence-shell-tabs': /页签|声明|到达|未启用/,
  'sequence-shell-navigation': /页签|阶段|落地|文档/,
  'sequence-external-assistant': /外置|未纳入|首版/,
  'sequence-mobile-shell-navigation': /未启用|app 壳|无契约|声明/,
  'sequence-mobile-leave-guard': /离开|守卫|保存|输入|场所|页面/,
  'sequence-mobile-cancel-keep': /取消|输入|保留|离开|场所|页面/,
  'sequence-mobile-confirm-leave': /确认|离开|存储|对照|落盘|场所|页面|写不进|脏态/,
};

// 第 7 路复核攻击②（登记为 F149）：浏览器套件原来先按 role/required 筛过一遍页表，再把"真断言过的页
// 不许出现在'从未打开'里"挂在这个筛过的集合上。工作台宿主 required 为空、恰恰是 smoke 唯一真断过
// sequence-* 的那一页，于是那条断言永远跑不到（注入 `LocationWorkspace·save` 时 exit 0）。
// 判据搬到这里：只读报告自己写下的页表与行，不做任何形态假设，验证器与套件因此走同一段代码。
// "(未声明动作)" 这个占位是 runner 对"required 为空的页"的写法（`runner.mjs` 发具名跳过行时用它），
// 判据要认这个占位，但绝不该自己再抄一遍字面量——两边各写一份就迟早对不上。
export const UNDECLARED_ACTION = '(未声明动作)';

export const pageNotOpenedRows = report => [...new Set((report?.browser?.results ?? [])
  .filter(row => row.status === 'NOT_COVERED' && String(row.id ?? '').startsWith('page-not-opened-'))
  .map(row => `${row.page}·${row.action}`))];

// 这一档"真的打开过这一页"的信号不能只看序列行：把宿主的 5 条序列行改成 NOT_COVERED，
// 页就被判成"从没来过"（第 8 路复核 8-A 的 P2②）。所以任何一条真跑出来的行都算——
// 具名跳过／具名出局那两类是"没打开"的自述，不参与反向证明。
const NEVER_OPENED_ROW = /^page-(?:not-opened|out-of-scope)-/;
export const openedPages = report => new Set((report?.browser?.results ?? [])
  .filter(row => ['PASS', 'FAIL'].includes(row.status) && !NEVER_OPENED_ROW.test(String(row.id ?? '')))
  .map(row => row.page).filter(Boolean));

export function unassertedViolations(report, unasserted = pageNotOpenedRows(report), declaredPages = null) {
  const judged = openedPages(report);
  const pages = Array.isArray(declaredPages) ? declaredPages : (report?.target?.pages ?? []);
  const problems = [];
  for (const entry of unasserted ?? []) {
    const [page, action] = String(entry).split('·');
    if (judged.has(page)) {
      problems.push(`${entry} 被列进"从未打开"，而 ${page} 这一档真有跑出来的 PASS／FAIL 行（把验过的说成没验）`);
      continue;
    }
    const declared = pages.find(item => item.key === page);
    if (!declared) {
      problems.push(`${entry} 指向这份交付根本没声明的页面「${page}」（凭空造覆盖面）`);
      continue;
    }
    const required = declared.required ?? [];
    // 宿主页只承载 Pane、动作在子文档判定，所以它声明的动作集是空的；那种页只能以"(未声明动作)"露面。
    if (required.length) {
      if (!required.includes(action)) problems.push(`${entry} 不是 ${page} 声明过的动作（它声明的是 ${required.join('/') || '（无）'}）`);
    } else if (action !== UNDECLARED_ACTION) {
      problems.push(`${entry} 里的 ${page} 什么都没声明，报告只能写"${UNDECLARED_ACTION}"，写一个具体动作就是凭空造覆盖面`);
    }
  }
  return problems;
}

// 第 8 路复核（8-B 的 P1／8-A 的 P2②）：`pageNotOpenedRows` 与 `unassertedViolations` 都从**同一份报告**派生，
// 所以"删掉整批具名跳过行再把摘要与绑定同步"这种全盘改写，在独立复算命令里是看不见的——
// 等式两边同时变短，永远相等。能咬"少一条"的那半此前只写在浏览器套件里，没搬进表，因此也没进命令。
// 这条把它搬进来：交付声明过的每一页都必须被交代——有行、被具名跳过、或被具名出局，三选一；
// 同时报告的页表必须与交付字节声明的页集一致（缩小或凭空加页都是改覆盖面）。
export function pageAccountingViolations(report, declaredPages) {
  const results = report?.browser?.results ?? [];
  const pages = Array.isArray(declaredPages) ? declaredPages : (report?.target?.pages ?? []);
  // "被交代过"就是报告里有这一页的一行——判定行、具名跳过行或具名出局行都算；一行都没有才算静默消失。
  const accounted = new Set(results.map(row => row.page).filter(Boolean));
  const judged = openedPages(report);
  const reported = report?.target?.pages ?? [];
  const reportedKeys = new Set(reported.map(page => page.key));
  const declaredKeys = new Set(pages.map(page => page.key));
  const problems = [];
  for (const page of pages) {
    if (!reportedKeys.has(page.key)) problems.push(`交付声明了页面 ${page.key}，报告的页表里没有它（页集被缩小，覆盖面就此说不清）`);
    if (!accounted.has(page.key)) {
      problems.push(`${page.key} 在报告里一行都没有（既没被判定，也没被具名跳过或具名出局）——静默消失不许被读成"这页覆盖过了"`);
      continue;
    }
    // 第 9 路 9-A 的 Q2：只到页粒度是不够的——那一页有一行"整页出局"就算交代过了，
    // 于是"把 6 行逐动作具名跳过删成 1 行 page-out-of-scope"能走过去（A4／A8 实测 exit 0）。
    // 具名出局只在**这一页本来就没有动作可跳**时才成立：普通页声明过动作又没被判定，就必须逐动作具名跳过。
    // 角色豁免留着，但它不再是"报告自写的一句话"：页集与 role／required 都来自交付字节重读的那份契约，
    // 要把 catalog／窗格／宿主伪装成"整页出局"就得改交付本身，那是另一件可查的事（F149 当年红的是
    // 拿报告自写的 role 去豁免判定，方向不同）。
    const required = (page.required ?? []).filter(Boolean);
    if (judged.has(page.key)) {
      if (results.some(row => String(row.id ?? '') === `page-out-of-scope-${page.key}`)) {
        problems.push(`${page.key} 既有真跑出来的判定行，又有一行"整页出局"——同一页不能既算判定过又算本轮不算它`);
      }
      continue;
    }
    const skipped = new Set(results.filter(row => String(row.id ?? '').startsWith(`page-not-opened-${page.key}`))
      .map(row => String(row.action ?? '')));
    const outOfScope = results.some(row => String(row.id ?? '') === `page-out-of-scope-${page.key}`);
    if (!required.length || page.role !== 'page') {
      if (!skipped.size && !outOfScope) problems.push(`${page.key}（${page.role}）没被判定，也没有一行交代（具名跳过或整页出局）`);
      continue;
    }
    const missing = required.filter(action => !skipped.has(action));
    if (missing.length) {
      problems.push(`${page.key} 声明过 ${required.join('/')} 这些动作，本档既没判定，具名跳过也只写了 ${skipped.size} 行——缺 ${missing.join('/')}：整页出局不许顶替逐动作的具名跳过`);
    }
  }
  for (const key of reportedKeys) {
    if (!declaredKeys.has(key)) problems.push(`报告的页表里有 ${key}，交付字节声明的页集里没有这一页（凭空多出来的一页）`);
  }
  return problems;
}

// Violations for a row that claims "this half was not covered this run".
export function uncoveredViolations(row) {
  if (!row || row.status !== 'NOT_COVERED') return [];
  const id = String(row.id ?? '');
  if (!id.startsWith('sequence-')) return [];
  const problems = [];
  const code = String(row.code ?? '');
  if (!code) problems.push(`${id} 记为 NOT_COVERED 却没有原因码`);
  else if (code === 'NOT_COVERED') problems.push(`${id} 的原因码还是兜底的 NOT_COVERED（核不到是哪一半）`);
  const reason = String(row.evidence?.reason ?? '');
  if (reason.trim().length < 8) problems.push(`${id} 未覆盖却没写出缺的是哪个前提（reason 空或过短：${JSON.stringify(reason)}）`);
  const mentions = UNCOVERED_MENTIONS[id];
  if (mentions) {
    if (!mentions.test(reason)) problems.push(`${id} 未覆盖的理由没点到这张表为它登记的那一半（要匹配 ${mentions.source}）：${JSON.stringify(reason).slice(0, 120)}`);
  } else if (!ABSENCE_CLAIM.test(reason)) {
    // 第 6 路复核 NEW-1：表外 id（如 `sequence-external-assistant`）过去走进一条进不去的分支，
    // 等于"只要不给它登记判据，未覆盖就永远不被核"。没登记的那些至少要声明缺了什么，不许沉默滑过。
    problems.push(`${id} 既没在表里登记措辞判据，理由也没指明缺的是哪个前提：${JSON.stringify(reason).slice(0, 120)}`);
  }
  return problems;
}
