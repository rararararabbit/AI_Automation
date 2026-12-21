# 从移动工作台需求生成交付

1. 保存原始 Markdown，使用公开入口识别工作台与关联业务页。提供了页签、应用目标、字段和模拟数据的完整例子见 [仓配协同模拟需求](../packs/bip-mobile/runtime/mobile-tailwind/examples/workbench/requirements.md)。
2. 在草案审查中逐项核对组织、页签、组件、指标值、记录字段、列表详情关联、流程图节点及跳转。草案保持待审查。对缺项补充需求或通过审查后的计划明确结构。已人工确认或实际完成语义审查后，将计划另存到同目录，保留需求与流程图相对路径。
3. 选择生成流程图的需求，使用本机锁定编辑器，通过 `produce` 同时生成原型与可点击流程导航。图稿或页面关系变化时同步更新 `.drawio` 和绑定。环境安装及图稿合同见 [流程图工作流](diagram.md)。
4. 检查生成回执、流程导航、浏览器交互和离线资源。原型入口为 `delivery/index.html`，可点击图入口为 `delivery-business-flow/index.html`。对外归档时一起保留两个目录。流程图视图带可编辑图稿和节点绑定。

```sh
node scripts/requirement-plan.mjs prepare --terminal mobile --requirement "$project/requirements.md" \
  --memory "$project" --draft-output "$project/draft.json" --brief
node scripts/produce.mjs --plan "$project/reviewed-plan.json" --project "$project" \
  --out "$project/delivery" --business-flow-diagram generate
```

将生成回执中的 `receiptFile` 和 `output` 分别作为下一步的 `$receiptFile` 和 `$delivery`。

自动草案读取 `## 页面：名称` 和 `### 页签：名称` 的结构。首个页签之前写 `组织：`。页签内可写 `主标题：`、`简介：`、`横幅：`、`应用：名称 → 列表页名`、`待办：名称 = 值 [→ 列表页名]`、`指标：名称 = 值 [→ 列表页名]`。列表字段表前三列依次填写字段 key、显示名及类型（文本、日期、金额或数字），并注明 `记录标识：`、可选的 `搜索字段：`、`打开详情：` 和 `模拟记录：`。只读详情声明 `返回列表：`。自由表述保留在逐页原文，在草案审查中转换为实际组件和行为。完整组件配置见 [移动工作台组件合同](../packs/bip-mobile/runtime/mobile-tailwind/references/workbench-components.md)。

当原文单独写明 `本次生成业务流程图。` 且已解析需求中没有待补项目时，草案同时落盘初始图稿和绑定。若原文写明 `本次不生成业务流程图。` 则交付移动原型。流程图选择缺失会记录待审项。浏览器门禁复查页签、应用搜索及无匹配状态、生成的列表目标与返回入口。

移动项目的正式交付入口如下。将 `--coverage-audit` 指向本次 `produce` 实际返回的生成回执；成品与项目不在同一目录树时也可据此绑定。若宿主提供显示根，追加 `--workspace-root "<实际显示根>"`。

```sh
node scripts/verify.mjs mobile "$delivery" --coverage-audit "$receiptFile" \
  --browser --browser-profile full --browser-gate
```

成功后直接把返回的 `finalReply.markdown` 交给用户；没有显示根时给出 `handoffPackage.path` 和 `handoffPackage.sha256`。默认正式包在成品目录旁的 `<成品目录名>-完整交付.zip`，其绑定回执在同处。包中包含正常移动入口、各业务对象的原始 MD、原需求基线、AI 接手说明、生成和验收回执。对象待审或不适用状态随原件保留。无壳页面按清单的业务入口打开。

重复上述命令会核对并复用已发布的包。仅恢复资料返还时运行 `node scripts/delivery-bundle.mjs --report "<已有移动验收报告>"`，使用同一返回值即可；旧报告已通过浏览器门禁但未绑定生产回执时可追加 `--receipt "<原始 produce receipt.json>"`。来源或包内容发生变化会报告具体冲突。需要重新生成的新版成品使用独立交付位置。

工作台的分析卡可以指定 1 至 4 列。每个指标保留实际给出的值，支持零值、登记图标及可选的列表或移动仪表板目标。四列时收起图标。旧指标数组沿用已有排版；未指定跳转的指标仍可由卡头查看说明。例如在页签中写入“指标组：销售指标｜4列”，随后逐行写入“指标：待发订单 = 0 → 销售订单列表”。目标页应在同一计划中声明。

独立移动列表、浏览详情及其关联可以直接用公开 `prepare --terminal mobile --draft-output` 草拟；正文写明“只读详情”时沿用浏览模板。字段、事实、主键或目标不明确的项目会列入待审清单。层级列表的“上级字段”和“名称字段”对应同一事实实体；移动仪表板的“看板配置”引用实际字段及已声明的明细列表。草案保留原文约束，须经业务审查后才进入生产。
