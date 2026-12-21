# bip-support

BIP 产品家族的共用库与共用脚本。它不是 Core（不含产品无关契约），也不是 Pack（不发布页型词表）：
它装配所选 Pack 自己声明的东西，并把结论写成 Core 的契约文档。

## 设计比较：一条可命名的命令

```
node packages/bip-support/scripts/design-flow.mjs \
  --packs packs --pack bip-web \
  --requirement tests/fixtures/record/requirements.md \
  --plan tests/fixtures/record/plan.json \
  --directions tests/fixtures/design-loop/record-directions.json \
  --out <新目录> [--json]
```

- 流程本身在 `lib/design-workflow.mjs`（检索 → ≥2 方向 → adapt/generate/validate → 逐层读结论 →
  概念集 → 决策），外部触达在 `lib/design-runners.mjs`（起 Core 的 `capability run`、问方法知识、
  由字节量出制品身份）。`packages/test-harness/design-decision-loop.mjs` 只是这套流程的验收消费者，
  额外留每命令回执并检验"单次运行不足以晋升规则"。
- `--packs/--pack` 决定谁的规则来判定：页型与布局配方只能取该 Pack 的 `catalog`，推导模块必须是该
  Pack 目录里的 `lib/legacy.mjs`。同一份 Brief 换个 `--pack` 就是换一套词表来裁决它。
- `--directions` 指向的套件要含 `queries`（向已装知识提的问题）与至少两个方向：入口不替作者编问题，
  也不给单方向一个 PASS。
- `--knowledge` 必须指向 `kind: capability` 的制品；`--anchor auto`（默认）把它逐文件与 git 已提交对象
  比对，无仓库时退回随包的 `RELEASE_MANIFEST.json`（此时报告会明写 `authenticated: false`）；
  `--anchor none` 是显式放弃该比对。
- 结论是算出来的：方向少于两个真交付、交付字节相同、没有方向引用检索到的方法卡、或某条假设被未执行
  的层判定，都会进 `blocking` 并让退出码为 1。被拒的运行同样写 `design-flow.json`
  （`conclusion: "FAIL"`、`refusedBeforeDecision`），不会留下一个看起来全过的半成品目录。

## 一份结论要能被别人重算

写出的 `concept-set.json` 里，每条门禁结论都要绑定原件（文件＋摘要＋runId），而每份原件又要有调用者自留的
进程读数（`evidence/<调用 id>.stdout.log`）：两者的整体结论、逐层回答、runId 必须一致，出现两份互相矛盾的
读数即拒。这条设计针对的是"把汇总文档、Pack 的 stdout 和调用记录一起改写并互相重绑"的伪造；它与被绑定的
字节同源，因此只提高伪造成本，不构成仓库之外的信任根。

## 验收命令

```
node --test tests/pilot-design-flow-entry.test.mjs tests/pilot-design-loop.test.mjs
```
