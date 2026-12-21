# 从用户提供的本地页面或截图复刻交互

用户明确要求「按这张截图／这个 HTML 复刻」时，用 `scripts/replicate-reference.mjs`。仅把 HTML 当作需求文档时走常规需求解析和规划。已有 `reference-fidelity` 的四个随包 Demo 保留各自的原入口。

本入口支持一张有标题和顶部横线的本地清单：一处状态筛选、一个规则矩形表格、末列行操作，弹窗编辑一项必填文本和一项状态。保存修改当前行并重新应用筛选。截图须展示表头、至少两行完整记录及可辨识文字；截图文字观察目前使用 macOS Vision、Swift 和本地浏览器引擎。HTML 先用现有离线 HTML 需求解析器读取表格，再在禁用脚本、断开网络的浏览器里测量初始布局。HTML 内的代码只可作为静态行为证据供审阅。动态加载数据、分页、后台写入、权限、跨会话持久化或无法辨识的控件，需要单列为未覆盖。

## 原始文件直接进入

宿主从这次会话取得用户原始 PNG 和交互文字，或本地 HTML 和复刻要求，放入同一测试格。目标和对照端分别运行，原页截图、阈值、期望数据、验收脚本和另一格的审查稿只留在验收侧。对照截图须来自已审核、受控的原件。

```sh
node scripts/replicate-reference.mjs prepare --reference ./用户截图.png --interactions ./交互说明.txt --out ./准备
node scripts/replicate-reference.mjs prepare --reference ./用户参考.html --interactions ./复刻要求.txt --viewport 1280x800 --out ./准备HTML
```

每条命令各自生成 `observations.json` 和 `behavior-review.json`。读前者核对列、行、筛选、可见标签及源文件身份。PNG 的行值来自 OCR 的文字位置，HTML 的行值由同一原件的静态表格提取。低置信度业务文字、缺少表格数据、多表、不受支持的布局须按失败原因收口；不要用旧答案填上。HTML 视口使用用户给定的值，未指定时默认 1280 × 800。

## 宿主只审行为

用原始交互说明或静态 HTML 文本填写本次 `behavior-review.json` 的空槽。用户无需编写 JSON。实际审查者填写自己的标识，从已观察列中指定记录标识列和可编辑文本列，注明弹窗标题、取消及保存按钮原文。截图未展开的选项必须由用户的文字支持；HTML 选项由实际控件读取。逐项引用支持筛选、当前行弹窗预填、取消、保存、必填和保存后重新筛选的原文。HTML 的动作需要事件与效果的静态证据，单独一个按钮名不足以说明执行效果。对于仅有外部脚本、授权、付费或删除等未能确认的行为，不执行原脚本或猜测后端；如缺少本模板所需语义，保留未完成并请求必要说明。

审查只负责语义。不要增填记录、列顺序、颜色、控件坐标、间距或截图作为背景。build 会重新读取同一原件，拒绝数据或布局覆盖、来源漂移及缺少的行为引用。审查者的判断仍需用实操复验，绑定摘要本身不证明交互一致。

```sh
node scripts/replicate-reference.mjs build --reference ./用户截图.png --interactions ./交互说明.txt --review ./准备/behavior-review.json --out ./新成品
```

HTML 路线使用该格同一对原文件和自己的 `behavior-review.json`。新目录中产生独立 `index.html` 和 `receipt.json`；源码、参考截图、参考脚本及验收脚本不进入 HTML。生成完成的状态是 `GENERATED_REPLAY_REQUIRED`。用同一组可见操作分别复放可信原件和新页，比较初始表格、筛选结果、弹窗预填、取消、拒绝空值、修改保存以及重开编辑窗读回；按给定视口另算几何和像素偏差。没有相应证据的视觉、离线或宿主项保持未覆盖。

智能交付的 build 附加 `--host smart-delivery`，使用工作台显示根目录作为 `--workspace-root`。最终回复原样给出 `presentation.workspaceFile.markdown`，下载后可在浏览器打开同一独立 HTML。需要现场演示时再运行绑定预览命令，服务以本次 receipt 与 index.html 的 SHA 核对版本。
