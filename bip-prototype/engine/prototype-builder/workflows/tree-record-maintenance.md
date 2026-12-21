# 左树右表单：停止并询问切换

左边分类树、右边分类维护表单（包括“左树右编辑”“左树右记录表单”）不是当前支持的 BIP 页面模式。先在当前会话明确给出：

> 当前不支持这个模式。是否切换为标准左树右表或左表右卡？不同意则无法继续构建。

逐字提供三个单选项：**切换为标准左树右表** / **切换为左表右卡** / **不同意，停止构建**。等待真实点击或用户原文答复。单独“同意”没有确定两个目标中的哪一个，不能替用户选。

已安装技能的 `node scripts/requirement-plan.mjs prepare` 对自然语言与 Word 规范化原文执行同一布局门禁。字段表为空、审计字段只读、旧计划已签署、外壳选择和 `--partial-preview` 均不能绕过。

- `LAYOUT_SWITCH_REQUIRED`：尚无确定目标的真实选择，保留原文并等待。
- `LAYOUT_SWITCH_DECLINED`：真实拒绝，停止本次构建。
- `LAYOUT_SWITCH_NOT_APPLIED`：计划与用户所选目标不符，重新按实际选择规划。
- `LAYOUT_SWITCH_ACCEPTED`：只允许继续规划；`decision.target` 记录真实目标，`productionApproved:false`，不能替代独立用途、外壳和业务审查。

真实选择标准左树右表后，使用[树表增删改](tree-list-crud.md)，草案为 `tree-list`。树节点、过滤字段和值按原文审查。选择左表右卡后，使用[标准列表的卡片视图](simple-list.md#标准列表的卡片视图)。列表为入口，`routes.detail` 指向同实体详情。

通过新的 `prepare --attachment` 保留实际答复，原始需求保持原样。用途和外壳均需独立确认。选项、推荐、问句、助手复述和 PC 端约束均不能代替答复。

上级字段依原文确定。原文明示普通参照时保留列表参照，候选、稳定值和数据绑定须有依据。只有字段名时保留待审。旧 TreeRecordWorkspace／TreeRecordEdit／treeRecord／tree-edit-workspace.v1 限于历史资源。原生 T1 须由实际宿主操作验证。
