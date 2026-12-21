# design-research（可选公共能力制品）

设计方法与基线的**检索**能力：把一个自然语言问题映射到本包内的设计知识表（风格、配色、图表、排版、UX 规则、界面推理、Web 基线、图标、动效、前端性能、Google Fonts 目录），并给出可核对的出处。

状态：实验态（pilot）。它不是产品的一部分，也不是"已经上线的公共能力"：正式对外发布名、版本承诺与 Owner 仍未指派（见变更 `deliver-remaining-platform-capabilities` 的 H1）。

## 它提供什么

- `provides`：`design-method-retrieval`、`style-baseline-lookup`（见 `yondesign-artefact.json` 的 `capability` 段——那份声明是安装器与 reviewer 不执行任何代码就能读到的口径）。
- 入口：`python3 scripts/search.py <query> --json [--domain <domain>] [--max-results 1-20]`；`--design-system` 给出成体系的基线推荐。
- 只读本目录内的表：**不联网、不需要凭据、不装任何 pip 包**（只用 Python 标准库）。前置缺失不会被"降级"成另一种答案。

## 它不提供什么（数据边界）

`data/data-boundary.json` 是本包自带、可被机器核对的边界声明：

- `data/stacks/**`（22 个栈级示例指南表）不随包分发：`--stack <x>` 返回 `DATA_NOT_SHIPPED` 并点名被排除的那一类，**不返回 0 条**。0 条会被读成"查过了，没有结果"，而事实是"这个包不带那份数据"。
- `data/phosphor-icons-upstream.json` 不随包分发：上游快照的文件内未声明许可证、许可评审仍为 `required`（评审记录在 `references/third-party.json`）。图标推荐仍可由 `data/icons.csv` 回答。
- 这些被排除的资料仍留在开发挂载 `assets/runtime/design-intelligence/`；已安装的能力**不会**回头去读它。挂载里的旧入口 `assets/runtime/design-intelligence/scripts/search.py` 现在只是薄转发：找不到本制品时它以 `CAPABILITY_NOT_INSTALLED` 拒绝并说明怎么装，不假装检索过。

## 安装与验证

```bash
node scripts/local-install.mjs --stage <cache>
node scripts/local-install.mjs --install design-research --stage <cache> --into <install>
node scripts/local-install.mjs --uninstall design-research --from <install>
```

本包是 optional：只要没有 Pack 声明依赖它，装任何一个产品 Pack 都不会带上它；带上它也不改变基本流程。逐文件摘要、条目预算与内容摘要见 `yondesign-artefact.json`；知识与素材的来源／许可见 `references/third-party.json`；每条实体的出处／时效／SLA 见 `data/data-provenance.json`。

## 归属边界

这里只有产品无关的检索知识与代码：不出现任何产品的页型枚举、模板名、组件名或字段白名单。产品事实留在各 Pack 的 catalog 里（页型枚举、模板与配方、字段白名单、页面模式规范），由 Pack 自己声明和校验；本包连这些名字都不该知道。
