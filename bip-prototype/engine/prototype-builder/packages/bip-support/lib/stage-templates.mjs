// YonDesign 13.1「design-workflow-stages」阶段模板（repo-stage-contract 唯一工作根新增文件）。
// 纯模板层：STAGE_TEMPLATES 给每个阶段声明依赖 / 输入 / 产物 / 质量条件；defaultWorkflowTemplate 给完整流程构图。
// 业务流程图 generate/skip 不重建询问、不覆盖已有图稿：flowchartChoiceFor 只读既有
// business-flow-diagram-choice 的选择记录（同 task/revision 绑定），模板层不做任何写入。
//
// 13.1 首批元数据（本单加的声明都只说"要求什么"，不声称"已经发生什么"）：
// · 声明（进契约、进重放摘要，改一条就不能复用旧成功）：deps / inputs / artifacts / quality / gates /
//   source（来源种类＋绑到的输入名）/ applicability（条件适用由哪个事实决定）/ recovery（旧完成可复用的条件）。
// · 运行事实（不进模板，只能由执行结果与库内登记＋盘上字节核出来）：输入文件的真实字节摘要、
//   已 COMMITTED 的产物、门禁所引用的那份产物、不适用时"复用了哪一次 attempt 的哪个产物"。
// 因此模板里绝不出现 fileExists/validated 这类布尔：那是要 Core 去证的结论，不是声明。
import { choiceFileFor } from './business-flow-diagram-choice.mjs';

export const STAGE_TEMPLATES = Object.freeze({
  research: Object.freeze({
    id: 'research', label: '研究',
    deps: [], inputs: ['requirementFile'], artifacts: ['research-notes'],
    quality: '研究结论须注明来源分类（官方/媒体/学术/实测），无来源的结论不得进入后续阶段',
    gates: ['source-classified'],
    source: { ref: 'requirementFile', kind: 'user-provided' },
    recovery: '只有 requirementFile 的真实字节摘要与声明身份都未变时才可复用旧完成；来源变化必须重做研究，不补造既有结论',
  }),
  ia: Object.freeze({
    id: 'ia', label: '信息架构',
    deps: ['research'], inputs: ['researchNotes', 'terminal'], artifacts: ['information-architecture'],
    quality: '页面结构与入口可验证：每个页面都有可追溯的需求出处',
    gates: ['page-origin-traceable'],
    source: { ref: 'researchNotes', kind: 'derived-artifact' },
    recovery: '上游研究产物被替换或摘要漂移时旧 IA 完成失效；复用必须指向仍有效的研究产物本体',
  }),
  flow: Object.freeze({
    id: 'flow', label: '业务流程', contentVerifier: 'business-flow-checkpoint.v1',
    deps: ['ia'], inputs: ['informationArchitecture', 'flowchartChoice'], artifacts: ['business-flow-diagram'],
    quality: '按 flowchartChoice 记录：generate 要求图稿产物真实存在并绑定本 task/revision；skip 保留既有图稿一字节不动',
    gates: ['diagram-bound-or-reused'],
    source: { ref: 'flowchartChoice', kind: 'user-choice-record' },
    // 唯一条件适用的阶段：是否重绘由本修订的真实选择记录决定；不适用必须指向仍有效的图稿本体与检查点。
    applicability: { conditional: true, decidedBy: 'flowchartChoice' },
    recovery: 'skip 只沿用仍适用同业务范围的有效图稿版本与检查点；选择记录或图稿字节变化后旧完成不可复用',
  }),
  prototype: Object.freeze({
    id: 'prototype', label: '原型',
    deps: ['flow'], inputs: ['businessFlowDiagram', 'terminal'], artifacts: ['design-plan', 'build-plan'],
    quality: '设计产物可验证业务内容：引证能在产物旁原始资料找到，否则不得进入评审',
    gates: ['content-citeable'],
    source: { ref: 'businessFlowDiagram', kind: 'derived-artifact' },
    recovery: '流程新增必需分支后受影响原型与验收过期：新分支没有产物及复验前不得以旧原型完成当前修订',
  }),
  review: Object.freeze({
    id: 'review', label: '评审', contentVerifier: 'review-record.v1',
    deps: ['prototype'], inputs: ['designPlan'], artifacts: ['review-record'],
    quality: '评审结论逐条引用产物行号/字段，且评审记录挂本 attempt',
    gates: ['findings-cited'],
    source: { ref: 'designPlan', kind: 'derived-artifact' },
    recovery: '被评审的设计计划变化即过期：旧评审记录只能在其引用仍指向同一份字节时复用',
  }),
  revision: Object.freeze({
    id: 'revision', label: '修订',
    deps: ['review'], inputs: ['reviewRecord'], artifacts: ['revision-record'],
    quality: '修订只按评审意见收口，不新增评审未要求的业务内容；无评审记录不得进入修订',
    gates: ['no-new-scope'],
    source: { ref: 'reviewRecord', kind: 'derived-artifact' },
    recovery: '没有仍有效的评审记录就没有可复用的修订：不从当前文件猜测上一次评审结论',
  }),
});

// 完整设计流程默认构图：research → ia → flow → prototype → review → revision（串行链）。
// 默认模板必须把模板里已声明的义务整体带进契约（13.1 的"显式声明"缺口就在这里收口）：
// 旧实现只挑 {id,label,deps}，inputs/artifacts/quality 在传给 Core 的那一刻就被丢掉，
// 于是契约、执行与事件都无从核对声明——现在整份声明原样带过去，数组/对象都拷一层防止外部改动契约。
const DEFAULT_TEMPLATE_CARRIED = ['deps', 'inputs', 'artifacts', 'gates'];
export function defaultWorkflowTemplate() {
  return Object.values(STAGE_TEMPLATES).map(template => {
    const stage = { ...template };
    for (const key of DEFAULT_TEMPLATE_CARRIED) if (Array.isArray(template[key])) stage[key] = [...template[key]];
    if (template.source) stage.source = { ...template.source };
    if (template.applicability) stage.applicability = { ...template.applicability };
    return Object.freeze(stage);
  });
}

// 只读沿用既有 business-flow-diagram-choice 绑定：同 task/revision 的选择记录。
// 返回 { choice: 'generate'|'skip'|null, source, recordFile }；不写选择、不询问、不覆盖图稿。
export async function flowchartChoiceFor({ dir, fs, taskId, revision }) {
  const record = await (async () => {
    try { return JSON.parse(await fs.readFile(choiceFileFor(dir, { taskId, revision }), 'utf8')); } catch { return null; }
  })();
  if (!record || !['generate', 'skip'].includes(record.choice) || String(record.taskId) !== String(taskId) || Number(record.revision) !== Number(revision)) {
    return { choice: null, source: 'not-specified', recordFile: choiceFileFor(dir, { taskId, revision }) };
  }
  return { choice: record.choice, source: record.decidedVia ?? 'reused-same-revision', recordFile: choiceFileFor(dir, { taskId, revision }) };
}

// flow 阶段决策：生成 → 必须存在图稿产物（diagramPresent），否则 flow 阶段不得记为完成；
// skip → 不要求新图稿，已有图稿保留。仅决策，不落盘。
export function flowStageDecision(choice, { diagramPresent } = {}) {
  if (choice === 'generate') return diagramPresent ? { ok: true, flowNote: 'generate：图稿产物已绑定本修订' } : { ok: false, reason: 'generate 已选但图稿产物缺失：flow 阶段未完成' };
  if (choice === 'skip') return { ok: true, flowNote: 'skip：已有图稿原样保留，不重绘' };
  return { ok: false, reason: '未获得本修订的业务流程图选择（flowchartChoice 为空）：按 13.1 不得替用户决定生成或不生成' };
}
