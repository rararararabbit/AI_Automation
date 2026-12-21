# 项目经验复用

所有操作显式传 `--root <项目目录>`，不得写共享技能目录。

生成前仍须通过 recommend 检索项目记忆，并按计划评审适用或过期规则。`produce` 已自动登记自身构建运行及其真实校验证据，并构建记忆视图；仅有在 `produce --browser` 执行的浏览器检查才会随该次生成自动登记。独立 `verify --browser` 的报告保存在其输出路径，应保留并引用，不自动声称已登记到项目记忆。

对已检查规则、没有新增可复用经验的简单一次性任务，完成实际验证后直接报告并保留生成回执、浏览器报告，不必再手写重复运行记录或重复构建视图。若发现可复用经验或新的项目问题、需要关联浏览器证据供未来检索，或用户要求额外留档，再使用下列命令按真实证据登记。不能省略生成、验证或已有规则审查。

```sh
node scripts/memory.mjs register --root <项目目录> --source <来源文件> --title <来源标题>
node scripts/memory.mjs record --root <项目目录> --run <验收记录.json>
node scripts/memory.mjs build --root <项目目录>
node scripts/memory.mjs query --root <项目目录> --text <问题> --mode edit --hops 2
node scripts/memory.mjs lint --root <项目目录>
node scripts/memory.mjs promote --root <项目目录> --issue <问题ID> --review <规则评审.json>
node scripts/memory.mjs prune --root <项目目录> --rule <规则ID>
node scripts/memory.mjs prune --root <项目目录> --stale-all true
```

记录和评审 JSON 格式见 [记忆契约](../assets/runtime/references/production-workflow.md)。每次运行必须有唯一 run id、真实 taskId 和对应证据。至少两个不同任务的有效证据及明确通用性评审后才允许晋升。测试使用的合成证据只证明机制，不能作为真实项目验收。下次生成先检索并在 plan.memoryReview 逐项评审有效规则；来源、证据或规则变化后必须重新核验。

## 证据格式

`evidence` 指向的 JSON MUST 是校验器输出：除 `status` 外还须有非空 `generator`（产出者标识）与非空 `checks`/`results`/`items` 数组。手写 `{"status":"PASS"}` 会被 `record` 拒绝。这是**形式门槛，不是信任根**——它挡住随手自证，挡不住蓄意伪造；真正的浏览器证据仍须来自实际验收。

## 规则过期与重新基线

`taskId` 由规划文件**内容**哈希得出，复制同一份规划到别处不再算作新任务。

已晋升规则的证据过期时，生成不再被硬阻断：`plan.memoryReview.rules` 必须对该条给出 `decision: acknowledge-stale` 与非空 `reason`，回执随之携带 `STALE_PROJECT_RULE` 告警。缺该处置时生成被拒，并给出出路命令。

确认历史证据无需保全时执行 `prune`：它按当前磁盘内容重新计算来源、证据与规则校验和，使规则重新生效，并在 `memory/store.json` 的事件流中留痕。`--rule` 同时接受存储裸 ID 与 `recommend` 报出的 `rule:` 前缀节点 ID。

**迁移提示**：`taskId` 改为内容哈希后，既有 run 的"跨任务复现"统计按新标识重新累积；依赖晋升判断前先跑一次 `prune --stale-all true`，再确认 `lint` 为 PASS。
