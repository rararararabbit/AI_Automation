import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] || process.cwd());
const platformIndex = process.argv.indexOf("--platform");
const platform = platformIndex >= 0 ? process.argv[platformIndex + 1] : "codex";
const files = {
  root: "SKILL.md",
  analyst: "skills/bip-requirement-analyst/SKILL.md",
  router: "skills/bip-template-router/SKILL.md",
  builder: "skills/bip-interactive-page-builder/SKILL.md",
  orchestration: "references/orchestration-contract.json",
  rootAgent: "agents/openai.yaml",
  analystAgent: "skills/bip-requirement-analyst/agents/openai.yaml",
  routerAgent: "skills/bip-template-router/agents/openai.yaml",
  builderAgent: "skills/bip-interactive-page-builder/agents/openai.yaml",
};
const text = Object.fromEntries(
  Object.entries(files)
    .filter(([key]) => platform === "codex" || !key.endsWith("Agent"))
    .map(([key, relative]) => [key, fs.readFileSync(path.join(root, relative), "utf8")])
);
const errors = [];
const requireAll = (key, fragments) => {
  for (const fragment of fragments) {
    if (!text[key].includes(fragment)) errors.push(`${files[key]} missing: ${fragment}`);
  }
};
const forbidAll = (key, fragments) => {
  for (const fragment of fragments) {
    if (text[key].includes(fragment)) errors.push(`${files[key]} forbids staged workflow: ${fragment}`);
  }
};

requireAll("root", [
  "需求确认 → 结构草图 → 方案产出 → 交互设计说明",
  "机器输入就绪不等于用户确认",
  "确认 Markdown 线框后直接进入 HTML 方案产出",
  "页面产出后必须补交互设计说明",
  "阶段 4：交互设计说明",
  "回退到阶段 1",
  "回退到阶段 2",
  "HTML 产出发现实现与线框不一致时回退到阶段 2",
  "页面行为与交互设计说明不一致时",
  "后续确认全部失效",
  "WorkBuddy 稳定性硬门禁",
  "不得依赖 `firstUseBootstrap`",
  "review_input 禁止生成设计方案 HTML",
  "项目 `.bip-design/outputs/`",
  "validate-workbuddy-source-runtime.mjs",
  "源码组件匹配是手写样式的前置条件",
  "设计稿元素 → BIP 源码组件/页面模板",
]);
forbidAll("root", ["简单任务可由本技能直接完成"]);

requireAll("analyst", [
  "阶段 1：需求确认",
  "### 本阶段结论",
  "### 待确认项",
  "### 下一步",
  "收到用户明确回复“确认”“继续”或“按此执行”后",
  "不得进入结构草图、模板路由、组件选型、代码生成或 HTML 导出",
  "review_input` 只能输出结构化需求草案、HTML 交互流程泳道图和 Markdown 探索性线框",
  "项目 `.bip-design/outputs/<request>-interaction-flow.html`",
]);

requireAll("router", [
  "阶段 2：结构草图",
  "组件选型为可选兼容资源",
  "需求确认已获得用户明确确认",
  "结构草图已获得用户明确确认",
  "Markdown 页面线框",
  "当前不是 `review_input`",
  "项目 `.bip-design/outputs/<request>-structure-wireframe.html`",
  "不锁定具体组件 API",
]);

requireAll("builder", [
  "阶段 1、阶段 2 均已获得用户明确确认",
  "ready_input 不等于用户确认",
  "review_input 禁止进入本技能",
  "确认 Markdown 线框后直接进入 HTML 方案产出",
  "阶段 4：交互设计说明",
  "交互设计说明不能被页面 HTML 或最终回复中的几句摘要替代",
  "outputs/<request>-interaction-spec.md",
  "全部使用明确的中文名称",
  "不展示设计策略追溯",
  "WorkBuddy 源码运行态门禁",
  "不得依赖 `firstUseBootstrap`",
  "项目 `.bip-design/outputs/`",
  "页面级校验",
  "用户提供界面图片、MasterGo 设计稿链接、页面链接或图层信息",
  "源码组件选型或标准组件组合与目标场景确实不匹配",
]);

requireAll("orchestration", [
  "需求确认和 Markdown 结构草图均获得当前版本明确确认",
  "组件选型不设置独立确认门禁",
  "历史复用模式只有 ready_input 才能进入可运行页面生成",
]);

if (platform === "codex") {
  requireAll("rootAgent", ["需求确认 → 结构草图 → 方案产出 → 交互设计说明", "逐阶段确认"]);
  requireAll("analystAgent", ["阶段 1", "等待用户明确确认"]);
  requireAll("routerAgent", ["结构草图", "组件选型为可选兼容资源"]);
  requireAll("builderAgent", ["阶段 1、阶段 2 均已明确确认", "阶段 3", "阶段 4", "交互设计说明"]);
}

if (errors.length) {
  console.error("Staged workflow validation failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`[OK] staged workflow valid: ${root}`);
