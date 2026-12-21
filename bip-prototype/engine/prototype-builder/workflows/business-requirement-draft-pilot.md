# 自然话术草案试点（需显式调用）

保持现有正式生产入口不变。以下示例是从已授权本机目录运行的 opt-in 方法：

1. `node scripts/business-requirement.mjs inspect --id r1 --source <原始.txt/.md/.docx/.xlsx/.html> --out <新目录>`：生成独立快照、来源哈希和行索引。正式 Office 解析结果绑定原件、规范化文本和段落／单元格位置。
2. 本机先用 `node scripts/business-requirement.mjs preflight --intake <intake.json>`。若返回操作范围问询（退出码 2），直接把问题给业务方，不先调用提取模型。否则本机返回允许的字段、类别和引文规则，不输出原文。随后读取原文及索引。将实际提取出的 `{ title, facts: [...] }` 写进独立的新文件；事实拥有 `key, kind, text, state, anchors`。定位用 `{ source, line, quote, occurrence? }`；同一行重复文字要指定准确 occurrence。(只在答案独立得到时记录用户澄清。)
3. `draft --intake <intake.json> --facts <facts.json> --out <新目录>` 输出同源 JSON/Markdown，状态待业务审阅。未知、矛盾、建议分开保留；输出档不是审查签名。
4. 真正补充用户原话后，另作一次 inspect，把它和原 intake 一起交给 `patch`。patch 要含 `id, baseRevision, baseSha256, operations`，每个操作以稳定 `key` 指向目标并附新 `evidence`。旧版拒绝，原样重放幂等，不编辑先前档案。
5. `project --draft ... [--plan ... --mappings ...] --out ...` 只对照既有计划。未定位、未支持、权限或记录不一致都保留。投影没有批准能力。
6. 一源、单实体、明确只读的简单列表可 `compile-readonly-list --intake ... --draft ... --out ...` 生成未签署 plan。支持有限字段、文本／日期查询与明确初始数据；复杂动作、布局、公式、多实体及未决项不自动转换。合格输出仍须现有用途、语义与生产检查，不把未经审查的计划传给产物验收。

仅截取原话能提供的业务事实。示例、默认值、字典、初始记录、明确为空和未提及分别登记，不能彼此推断。不得以评分、闸门豁免或猜测代替原件与实际用户答复。

模型提取仅是草稿建议。结构化初始行的显式值不能只留在散文；旧方案与现行差异、同一期相互矛盾要分开。即使契约通过，有歧义的业务口径或已陈述但缺字段的数据仍需独立逐条检查，不能自动进入交付。
