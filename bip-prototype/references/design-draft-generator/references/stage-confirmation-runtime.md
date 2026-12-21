# AI Design 内部确认与恢复

需求和结构草图必须分别展示、分别等待当前用户回复。总控最终验收不能替代这两个确认。四份文件生成齐全不是四阶段已确认。

状态固定在当前项目 `.bip-design/workflow-state.json`。使用 Skill `scripts/workflow-state.mjs`（项目 runtime 同名脚本使用相同实现）：

1. 首次运行 `init --state <状态文件> --request <初始用户消息ID>`；已存在则读取，禁止重新初始化覆盖记录。旧版本状态不自动补签，保留并重新展示当前产物后按新协议记录。
2. 阶段产物展示给用户后执行 `review --state <状态文件> --stage requirement --artifact <需求文件>`，向用户说明本阶段结果并结束当前执行，等待真实回复。结构草图同理使用 `wireframe`；需求未确认不能进入线框。
3. 收到明确确认后，由宿主提供用户消息记录 JSON：`role=user`、`id`、`actor`、`text`、`createdAt`、`decision=confirm`、本次 `reviewId`。使用 `confirm --state <状态文件> --stage <阶段> --review <本次reviewId> --message <消息记录JSON>`。必须回读并核验当前会话的真实消息；禁止 Agent 编造引用、将工具/team 消息当作用户回复或复用初始授权。宿主无法提供可核验消息时保持等待，不以占位值通过。
4. 写页面源码前执行 `assert-ready-for-production --state <状态文件>`。页面级源码校验、`export:page` 和直接独立 HTML 导出也读取项目同一状态并强制检查；缺失确认时停止。bootstrap、通用模板构建不代表业务页面获准生成。
5. 导出并验证页面后执行 `complete-production --state <状态文件> --artifact <最终HTML>`，再写交互说明。总控最终验收按总控协议处理。
6. 修改已确认内容时使用 `invalidate --state <状态文件> --from <阶段> --reason <原因>`；重新展示并 review，旧回复不能批准新版本。修订只影响当前及下游阶段。

确认状态绑定 review ID、产物哈希与独立用户消息；本地 JSON 不提供宿主身份认证。脚本检查通过只能证明输入记录符合协议，WorkBuddy 必须核验消息来源且不得绕过脚本直接继续分派或写入最终产物。
