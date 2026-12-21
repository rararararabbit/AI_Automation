# 安装首开与模板实验室展示

安装后首次激活提供模板实验室指引。智能交付当前会话右侧没有预览时，必须在本会话给出经验证的实验室 HTTP 入口；不要求先证明客户端永远没有右侧能力。其他宿主支持右侧时优先在当前任务右侧打开，仅已确认不支持时回退会话链接。先执行根 SKILL 给出的 `template-lab-first-open.mjs status`；按返回的 `nextAction` 执行本页，不需要用户再次提出浏览模板。返回 `VISIBLE_CONFIRMED` 只表示这份安装在当前宿主已经完成过首开，不表示此刻页面仍打开；其他宿主普通新项目直接生成。智能交付当前预览未确认时仍提供本会话入口，不由历史首开回执跳过。模板实验室保留 PC 和移动端全部案例；业务页面按原需求的端约束生成，PC 请求不扩展为移动任务。用户明确要求浏览模板时，无论历史状态如何都打开并核对当前页面。

状态按本机、宿主稳定标识、技能安装真实路径以及发行清单、模板基线和 SKILL 内容摘要隔离。新项目或新任务不改变安装身份；新安装位置、版本或宿主必须重新首开。智能交付的聊天入口记录另绑定真实 taskId，旧会话记录不证明当前会话已经提供入口；任务 ID 无法取得时不编造，仅返回本次 provided 调用的记录，不存可供其他会话复用的完成标记。完成标记默认写入本机用户状态目录，不写入项目目录，不打进技能包。不要复制、预置或手工修改完成标记。

技能 ZIP 本身没有安装时执行的钩子。宿主在安装阶段加载技能时立即执行首开；安装阶段未运行技能时，首次调用执行首开。不能将“已解压／已注册”说成“右侧已打开”。用户明确不打开时本次跳过，状态保留未完成。

收到业务原文时先按[交付计时](delivery-timing.md)保存原文与真实接收时间；已有时间线接续同一 T0。首开命令、等待与可见性验证均计入本次请求，不另造计时样本。只读这份流程及实际回执，不为首开遍历源码或开展业务审查。

## 受管理任务宿主

首次激活先运行 `scripts/template-lab-first-open.mjs status --host <宿主>`。`--right-pane available|unavailable` 只表示已核实的客户端能力。Qoder、WorkBuddy 已有右侧机制，不能因本次工具未发现、调用失败或缺截图而标为 unavailable。其他客户端能力未知时保留 UNKNOWN。智能交付另传 `--current-preview absent|visible|unknown` 描述当前预览，并在可获得真实任务 ID 时传 `--task-id`。当前无预览不降级客户端能力；当前预览未确认时，回执准备本会话链接，仍保留原生可见性 UNCONFIRMED。按返回动作执行。

1. `PROBE_RIGHT_PANE` 时核查一次本次实际右侧网页工具或客户端能力。未找到工具不等于客户端不支持；其他宿主未判定时保留 OPEN_REQUIRED。智能交付当前无预览使用 PROVIDE_LINK 路由。已查明能力后以同一 host 再查询 status。
2. `OPEN_RIGHT_PANE` 时启动或复用当前安装的服务，取得 READY 回执后，立即在当前任务执行 `nativePresentation[host]` 的具名工具和原样参数打开 templateLab；工具延迟加载时按该完整名称查找一次，接着按下文核验本任务右侧。此前给过聊天链接也要打开。具名预览工具暂时失败时保留原因与 OPEN_REQUIRED；智能交付当前无预览时以 current-preview absent 重新取回会话入口路由，其他已支持宿主仍不降级能力。
3. `PROVIDE_LINK` 用于智能交付当前无可见预览，或其他已确认无右侧网页机制的客户端。保留 status 的真实 host、right-pane、current-preview 和 task-id 参数，执行 guide 并附 `--service-receipt <本次READY回执文件>`。只将 `GUIDANCE_READY.message` 原样发在当前会话，不能只把 URL 放在脚本回执里就说已经提供入口。智能交付缺少当前服务回执时返回 `WAITING_FOR_OWNED_SERVICE`：在本任务工作目录以正式后台任务执行 `startCommand`，执行有界 `waitReadyCommand`，将返回的真实 `service.receipt` 路径作为最后一项附到 `guideCommandPrefix` 再运行；已有本安装服务时先用等待命令验证，不重复启动。该状态的 `offlineHtml` 仅用于资源核对，不得把安装缓存文件分享为可用入口。服务失败保留失败，不发送链接或执行 provided。其他宿主省略服务回执时仍准备及核对本机离线 HTML 及其所需资源。将就绪链接作为中途进度消息发送，立即执行带相同能力判定的 `afterProviding`，随后沿已收到的原始需求与同一 T0 继续处理；不能用模板引导结束尚未完成的业务请求，也不要求用户重述已提供的字段或操作。仅浏览模板的请求在完成所要求的浏览动作后结束，不声称生成了业务原型。保留服务供用户点选；HTTP 入口随服务退出失效，服务就绪及发出链接都不证明原生可见。下次获得右侧机制时仍执行原生首开。
4. `CONTINUE` 时普通任务直接处理需求。首开与业务准备可以并行。

用宿主正式后台任务能力启动以下**前台常驻服务**，由同一个受管理 execution attempt 持续承载：

```sh
node "<本技能目录的绝对路径>/assets/runtime/scripts/serve-template-lab.mjs" --managed --port 0
```

服务不会自行 detach，也不应等待它退出。保留宿主返回的后台任务身份，随后用普通有限命令确认就绪：

```sh
node "<本技能目录的绝对路径>/assets/runtime/scripts/serve-template-lab.mjs" --wait-ready --port 0
```

wait-ready 在有界时间内校验同一 root、源码基线、owner/receipt、live health 和页面 HTTP。以当前任务工作目录执行 wait-ready，读取本次 templateLab URL。在支持的宿主先发出就绪回执内的原生打开调用，再进入业务计划审查。后台业务准备不必等待采集及可见性确认；多宿主测试时，前台截图由一处协调，同一时刻仅对当前任务宿主执行打开、采集和人工或可看图模型确认，采集返回前不切换其他应用。若焦点变化或选定模型不能看图，原失败保留；重试使用同任务、仍存活的服务和正确宿主，无法完成时保持 OPEN_REQUIRED，不以 HTTP 就绪替代。随后继续，不再等待长驻任务完成，也不追加固定 sleep、轮询 cat 或重复等待已完成的 READY。超时或失败按该次真实回执处理，不靠固定延时猜测就绪。若已经有本次安装的正式后台服务，直接用 wait-ready 核对，不重复启动。不得移除 broker/沙箱注入、修改执行环境或使用 shell &、nohup、detach 跨越宿主生命周期。旧 READY 回执不能证明服务仍在运行；不要清理身份未知的锁或停止其他服务。

## 普通 CLI

仅在允许子进程于父命令结束后继续访问本地资源的普通 CLI 环境，执行：

```sh
node "<本技能目录的绝对路径>/assets/runtime/scripts/serve-template-lab.mjs" --background --port 0
```

这是有限启动命令，真实 bootstrap、owner health 和 HTTP 检查通过后返回。不要追加 &、nohup 或宿主后台选项。普通 CLI 成功不能代替受管理宿主的生命周期验收。

## 右侧展示与完成登记

1. 读取真实就绪回执中的 templateLab、service.receipt 和后台任务身份，记录 SERVICE_READY。
2. 按根 SKILL 的本次具名宿主工具打开当前任务右侧面板，记录 OPEN_REQUESTED。不使用系统外部浏览器替代右侧展示。客户端已支持而本次打开工具未发现或调用明确失败时，保留 OPEN_REQUIRED 与具体原因；智能交付当前没有预览按 PROVIDE_LINK 在本会话提供入口，其他宿主不降级能力；分别保留 capture／图像查看能力结论，不用采集适配存在代替成功打开，也不无变化反复试探。
3. 实际请求右侧打开后，由当前技能调用下面的原生采集命令。它只采集当前前台宿主窗口，不打开应用、不切换窗口，也不登记可见通过：

```sh
node "<本技能目录的绝对路径>/scripts/template-lab-first-open.mjs" capture --host "<与 status 相同的宿主稳定标识>" --task-id "<实际当前任务标识>" --service-receipt "<实际 service.receipt>"
```

当前原生采集适配支持 macOS 的 WorkBuddy、Qoder、YonCode（host 分别为 `workbuddy`、`qoder`、`yoncode`），核对前台应用 bundle ID 与采集前后窗口身份，用固定系统截图程序保存源图与采集回执。此适配只负责采集，不提供右侧打开工具。taskId 是调用者声明与后续观察的绑定值；采集器不识别窗口中的任务标签，也不判断右侧内容，当前任务与位置必须在下一步实际看图确认。其他平台、宿主、权限不可用或窗口发生变化时返回 OPEN_REQUIRED 和具体原因，保留失败尝试；业务需求可继续，首开按未完成报告。不要通过改宿主名、替换原生程序、拼接 HTTP/previewed 回执或手写采集记录绕过此结果。

4. 返回 CAPTURED 只说明原生采集完成，visibility 仍为 UNCONFIRMED，首开尚未完成。先将回执 image 交给根 `scripts/stage-image-preview.mjs`，使用客户端显示的工作区根；安装状态目录中的源图如在工作区外，指定工作区内的 `--out` 得到同字节副本。保留原采集回执和确认来源，不将回执重绑为副本。用宿主实际可用的图像查看工具打开返回的 `viewImagePath`，亲自检查图中当前任务右侧的模板实验室标题与内容。没有查看图像的能力、图中不是当前任务右侧、页面空白或失败时停止确认，保留 OPEN_REQUIRED；不能把 CAPTURED、HTTP 200、URL、present_files 的 previewed/queued 当作可见通过。
5. 只有实际查看成功后，修改回执自动创建的 observationFile：将 status 写为 VISIBLE_CONFIRMED、placement 写为 right，并填写实际 observer、观察时间 observedAt、看到的 observedTitle。模板默认均为未确认或空值。保留 host、installationKey、taskId、url、sources 和 captureId 原值；不得代写未观察的结论。观察与确认应在采集后 5 分钟内完成，过期则保留旧尝试并重新采集，不改变原请求 T0。
6. 原样执行回执的 confirmCommand。该命令使用短 --capture ID，自动读取本次 observationFile 与服务回执，避免反复手抄长路径。若未填写观察，confirm 必须拒绝。旧 --evidence 和 --service-receipt 参数仍可解析，但来源也必须绑定本次 helper 的原生采集；任意自写 native-ui-state JSON 或未绑定图片不再受理。

confirm 核对安装、宿主窗口、taskId 声明与采集记录的一致性、源图摘要、采集时间、观察声明和实际存活服务后才保存 v2 完成标记，同时保留观察、原生采集回执和图像副本。它不执行图像识别，也不证明同权限文件不能被恶意篡改；实际右侧内容必须由观察者据实判读。禁止手工构造或修改 capture.json、VISIBLE.json。旧弱校验标记和完整旧证据继续保留，新的 status 将它们判为 OPEN_REQUIRED，不能仅靠旧文件哈希升级为已确认。

首开原件由 helper 存在安装与宿主隔离的状态目录。若还需把报告复制到请求目录，使用独立 first-open 子目录；正式 deliver 的 --evidence 必须使用另一个全新目录（如 evidence/delivery-01），不要指向已经存有首开文件的 evidence 根目录。覆盖保护不变。

右侧打开调用、原生采集或图像查看暂不可用，服务失败或页面未可见时，记录具体未完成项并保留 OPEN_REQUIRED，不据此改判客户端不支持。智能交付当前没有预览仍需按上述路由在本会话发送健康 HTTP 入口；服务未就绪时保留 WAITING_FOR_OWNED_SERVICE，不编造入口；不要求其他操作者代确认。已有明确业务需求可继续规划与交付，报告首开限制。同一任务复用已记录的失败，不因再读流程重新启动、采集或探测；实际修复、能力变化或明确新请求才重试，旧尝试与 T0 保留。本次仅请求安装或打开实验室时，如实报告尚未完成。

本次同时生成原型时，原文与用途已明确即可执行独立业务 prepare；服务等待、右侧展示与业务规划可独立推进，不把首开确认串行放在 prepare 之前。PC 数据看板仍走[离线看板流程](../references/dashboard-guide.md)，实验室不作为构建依赖，也不提供业务审查结论。首开成功仍须真实 capture、view、confirm；未完成状态照实保留。保留实验室标签，业务产物另开并在交付时聚焦；不以业务页覆盖实验室。只停止经回执与实际进程确认属于本任务的服务；用户仍在使用时保持可用。
