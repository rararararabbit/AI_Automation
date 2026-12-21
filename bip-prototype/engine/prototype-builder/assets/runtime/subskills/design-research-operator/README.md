# design-research-operator

`design-research-operator` 是随 原型构建师技能包分发的离线 companion skill；当前使用与运行根边界以本技能内相对路径为准。
它不负责最终策略、优先级或页面实现，只负责在 `creative-brain-vscode` 已经定义好 brief 之后，补一层有边界的公网证据研究。

> **[prototype-builder-bundle]** 本目录随 原型构建师技能包分发，作为其子 skill，
> 包内安装位为 `assets/runtime/subskills/design-research-operator/`。
> 下文 `<skill-root>` 一律指本 skill 所在目录（包内即 `subskills/design-research-operator/`），
> 不再依赖特定宿主仓库约定。

最适合的放置位置（独立分发时）：

```text
{workspace}/<skill-root>/
```

## 它解决什么问题

当用户的问题已经不是“先发散几个方向”，而是：

- 候选方向已经有了，但想看竞品或公开资料怎么做
- 一个 B 端 SaaS 流程已经定义了，但想拆解外部产品的工作流
- 方向不是靠灵感卡住，而是缺公开证据来压测假设
- 需要把外部资料整理成能交还给上游 brain 的 evidence pack

这时可以先由 `creative-brain-vscode` 把 brief 定清，再调用 `design-research-operator`。

## 在工作区里的位置

推荐链路：

```text
用户输入
-> creative-brain-vscode
-> design-research-operator（可选证据分支）
-> creative-brain-vscode
-> AGENTS.md
-> ui-ue-governance
-> ref/*
-> 原型构建师运行时（模板命中 + 页面生成）
```

约束：

- `design-research-operator` 只能消费已定义好的 brief
- 输出必须先回给 `creative-brain-vscode`
- 不能直接替代治理入口
- 不能直接决定最终方向
- 不能直接进入页面实现

## 输入与输出契约

### 输入

接受以下任一形式：

- 完整 markdown research brief
- 简短 YAML `research_brief`
- 已结构化的 delegation brief

最少应包含：

- `context`
- `target users`
- `target scenarios`
- `research goal`
- `key questions`
- `boundaries`
- `expected outputs`
- `decision criteria`

### 输出

默认输出 evidence pack，并至少显式给出：

- `brief_quality`
- `evidence_confidence`
- `decision_blockers`
- `handoff_status`

如果剩余问题已经变成战略取舍、产品哲学或优先级判断，应立即交还给 `creative-brain-vscode`。

## 安装方式

这个技能当前来自单文件 zip 包，推荐直接安装到项目工作区：

```text
{your-project}/<skill-root>/
```

如果工作区带有 source 登记、wiki / graph 刷新或 bundle 打包链，复制目录后再补对应刷新步骤。

## 已接入的 Scrapling 运行时

当前工作区已经把 `D4Vinci/Scrapling` 的完整运行时接到了 `design-research-operator` 身上，包含：

- 解析与选择
- 静态 / 动态 / 隐身抓取
- Spider
- CLI
- MCP Server
- 交互 Shell

统一入口：

```bash
bash <skill-root>/scripts/scrapling_tool.sh cli --help
bash <skill-root>/scripts/scrapling_tool.sh smoke
```

安装 / 更新入口：

```bash
bash <skill-root>/scripts/install_scrapling_runtime.sh
```

详细说明见：

```text
<skill-root>/references/scrapling-runtime.md
```
