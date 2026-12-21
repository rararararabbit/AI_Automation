# 从需求到可编辑图稿与真实页面导航

仅在用户明确请求流程图、架构图、页面关系图或图页导航时使用。图稿是设计资料，不是业务页面代码或需求真源。

## 1. 环境检查

```sh
node scripts/diagram.mjs doctor --project <项目目录> --runtime <固定制图运行目录> --drawio-base-url <企业或本地编辑器地址>
```

doctor 默认只检查配置与本地运行时，不请求画布；即使返回 PASS，也不能证明编辑器可达或导出可用。要同时验证本机回环地址的 HTTP 连通性，可在上述命令加 `--check-editor`；它仍不能代替实际画布身份、导出与导航验证。doctor 不安装、不修改全局 npm 配置。正式运行目录由固定上游源码和 `assets/runtime/diagram/upstream.lock.json` 构建。公共 `embed.diagrams.net` 只用于经用户选择的非敏感演示；localhost 桥接不等于完全离线创作。

首次缺少本地制图资源，且允许联网取得依赖时，先执行一次：

```bash
node scripts/diagram.mjs prepare-local --online --user
```

项目隔离时改用 `node scripts/diagram.mjs prepare-local --online --project <项目目录>`，默认资源位于该项目的 `.prototype-builder/diagram-resources-v1`，配置位于同目录的 `diagram-local.json`；也可显式指定 `--out <不存在的新资源目录>`。`--user` 默认仍使用用户级目录。已有配置或资源目录均不覆盖：先用 `doctor --project <项目目录>` 检查已有配置；配置已存在时不能靠更换 `--out` 绕过，需保留已有配置或使用新项目。若仅资源目标被占用而配置不存在，可显式选用不存在的 `--out` 目录；不要删除其他项目资源。浏览器驱动仍使用共享用户缓存（或 `PROTOTYPE_BUILDER_ACCEPTANCE_HOME` 指定缓存）。

**先等准备完成再生成**：若宿主返回运行中的进程或会话，继续等待该次命令结束；须核对退出码为 0 且结果状态为 `CONFIGURED`，然后执行 `node scripts/diagram.mjs doctor --project <项目目录>` 检查配置。尚在运行、失败或结果不明时不要并发启动依赖它的 `produce ... generate`；可并行审查需求和准备图稿。已有配置时先检查配置，无需反复安装。doctor 通过仍不代表画布可用，最终须验收真实导出和导航。

这会从 GitHub 获取并校验固定 commit 的 MCP 源码归档，按技能补丁构建；从 npm 获取固定版本的第三方裁剪编辑器和 Playwright 驱动并校验 SHA-512，保留依赖包内许可材料；不会把用户图稿发送给这些来源。构建可能访问 npm，网络阻断或安装失败时如实失败，不自动改成公共画布。编辑器包含不同许可和用途限制，详见安装后的 `editor/LICENSE`、`NOTICE` 与各子目录许可证；运行时依赖的用途和再分发条件也须逐项核验，个别上游包可能未附完整许可文本；不得以顶层 Apache 许可证概括所有资产。系统 Chrome/Edge 仍须另行具备。此命令显式联网，不声称离线安装或自动认证作者；后续日常生成使用本地资源。失败时仅在配置目录写入不含需求原文的阶段/原因码诊断；网络及构建命令限时，macOS/Linux 超时会立即终止同进程组，强制杀死主进程或子进程自行脱离进程组时不保证完全清理。Windows 新自动准备暂不支持；旧 `prepare-runtime` 保持原有执行方式，其超时及进程树清理未在 Windows 验证。

若已自行取得本地编辑器、已锁定构建的 MCP 运行时及 Playwright 驱动，按 `runtime/`、`editor/editor/`、`browser/node_modules/playwright-core/` 组织到新的本地目录（保留各自许可材料），在技能目录执行：

```bash
node scripts/diagram.mjs install-local --bundle <本地依赖目录> --user
```

命令离线检查本地资源并固定其指纹，浏览器驱动需匹配技能锁定摘要；运行时与编辑器复制到 `~/.prototype-builder/diagram-resources-v1`，配置写入 `~/.prototype-builder/diagram-local.json`。Playwright 驱动写入共享用户目录 `~/.prototype-builder/acceptance/node_modules/playwright-core`，包括项目模式；若已显式设置 `PROTOTYPE_BUILDER_ACCEPTANCE_HOME`，写入该指定缓存。已有相同驱动复用，不同驱动、已有资源目标或已有配置均不覆盖。系统仍需安装可用 Chrome 或 Edge；驱动不包含浏览器内核，缺内核时会如实失败，不自动下载。随后正常 `produce --business-flow-diagram generate` 自动读取配置、临时启动本机回环编辑器并在结束后关闭，无需手工设置环境变量。也可用 `--project <项目目录>` 将配置及默认资源限定在该项目，或用 `--out <新资源目录>` 指定资源位置。设置了旧有环境变量时仍优先使用显式值。资源缺失或摘要不匹配时明确 NOT_DELIVERED，不自动下载；重新安装须使用新目录并处理现有配置。配置和摘要不能认证作者或对抗同权限篡改，仍以实际画布往返、导出和导航验收决定状态。编辑器由调用方自行提供，其来源与许可未自动认证；若选择裁剪版可能缺专业图库。目前验证平台为 macOS，其他系统需另测。运行时以离线参数关闭云集成，并对识别出的 Google/Dropbox 脚本引用提供本地禁用存根；原编辑器文件不被修改。只允许本次画布和会话的 origin，其他外连请求会阻断并记录；不能保证覆盖所有非 HTTP/WebSocket 通道，也不等于操作系统级断网。

业务页面需要可点击流程图时，自动交付使用本机编辑器和技能外的锁定运行目录。先取得 `assets/runtime/diagram/upstream.lock.json` 中仓库的固定 commit `027cd88c9088ad5b2d6deff4641dc47ded06afd2`（也可使用相同 commit 的离线源码副本），再执行 `node scripts/diagram.mjs prepare-runtime --source <固定源码目录> --out <新运行目录>`；也可手工配置 `PROTOTYPE_BUILDER_DIAGRAM_RUNTIME` 指向该目录，`DRAWIO_BASE_URL` 指向可访问的本机编辑器根地址。旧名 `YONDESIGN_DIAGRAM_RUNTIME` 保持兼容；若同时设置，以新名为准。自动导出只接受回环地址；技能 ZIP 不包含完整编辑器或运行时。`produce --business-flow-diagram generate` 会从当前源修订现场导出、绑定并验证导航；失败时记录 `NOT_DELIVERED`，整体 `INCOMPLETE`，不把源图 `COMPLETED` 当作可点击导航已完成。`skip` 不需要上述环境。

技能更新后若流程图运行目录的补丁校验不一致，需要按以上步骤在新目录重新准备运行时并更新 `PROTOTYPE_BUILDER_DIAGRAM_RUNTIME`；不要覆盖原目录或跳过校验。

## 2. 生成与编辑

宿主通过以下持续 MCP 入口连接；不要使用一次性命令期待内存会话跨进程保留：

```sh
node scripts/diagram.mjs serve-mcp --project <项目目录> --runtime <固定制图运行目录>
```

一个连接绑定一个项目和一个活动图稿。Agent 创建 XML，用户在画布修改；AI 接续修改前必须先建立输入屏障并读取新鲜版本。同步超时、版本冲突或无法可靠阻止边界输入时，保存并结束人工会话后再接续。

## 2.1 从需求到图页导航

保存原文并准备本次 plan、图稿与 bindings：`pageId/cellId` 对应 XML ID，`pageKey` 对应计划页面。original 来源须用项目根相对路径、真实 SHA 和连续原文；`grounded` 须有依据。

画布只用本机回环地址；绝无外联须在运行环境中阻断并核查。HTTP 200 不证明画布身份或离线。

连线标签默认会落在边线上。新绘水平直线时可在 `mxGeometry` 中设置 `<mxPoint x="0" y="-14" as="offset"/>`，让标签先离开线；同一对节点的反向水平边分别用 `y=-14` 和 `y=14`，并设置不同出入点。垂直边应按横向偏移调整 `x`，斜线、折线和密集图需根据实际走线调整偏移或节点间距；数值只是起点，不保证任意图避碰。不要批量覆盖已有人工调整。导出后在实际视口检查每条标签与线、节点及其他标签均不重叠；保留节点 ID、方向与页面绑定，不把节点点击通过当作图形可读性通过。

以下为全新模拟项目，在技能根目录运行并填本机地址和锁定运行时：

```sh
set -e
skillRoot="$PWD"
caseDir="$(mktemp -d "${TMPDIR:-/tmp}/prototype-flow-demo.XXXXXX")"
editorUrl="http://127.0.0.1:替换为本地编辑器端口/"
diagramRuntime="/替换为锁定运行时目录"
node --input-type=module - "$skillRoot" "$caseDir" <<'NODE'
import fs from 'node:fs';import crypto from 'node:crypto';
const [root,dir]=process.argv.slice(2),g=fs.readFileSync(root+'/workflows/simple-list.md','utf8');
const q='列表进入详情，详情进入编辑，保存后返回详情，点击节点打开页面。';
const req=g.match(/```text\n([\s\S]*?)\n```/)[1].replace('本次不生成业务流程图','本次生成业务流程图')+'\n'+q+'\n';
const plan=JSON.parse(g.match(/```json\n([\s\S]*?)\n```/)[1]);
plan.businessFlowDiagram={choice:'generate',diagramId:'demo-flow',xmlFile:'flow.drawio',metadataFile:'bindings.json',sourceQuote:'本次生成业务流程图'};
const edit=plan.pages.find(p=>p.key==='PurchaseOrderEdit');edit.routes.detail='PurchaseOrderDetail';edit.saveNavigation={target:'detail',sourceQuote:'保存后返回详情'};
plan.requirementCoverage.attested=[{sourceQuote:q,evidence:'page:PurchaseOrderList'}];
plan.requirementAttestation={delivered:'PARTIAL',reason:'示例须另验业务与交互。'};
const ns=[['list','列表','PurchaseOrderList'],['detail','详情','PurchaseOrderDetail'],['edit','编辑','PurchaseOrderEdit']];
const vs=ns.map(([id,label],i)=>`<mxCell id="${id}" value="${label}" vertex="1" parent="1"><mxGeometry x="${80+i*280}" y="80" width="140" height="60" as="geometry"/></mxCell>`).join('');
const es=[['e1','list','detail','查看','exitX=1;exitY=0.5;entryX=0;entryY=0.5;',-14],['e2','detail','edit','编辑','exitX=1;exitY=0.25;entryX=0;entryY=0.25;',-14],['e3','edit','detail','保存返回','exitX=0;exitY=0.75;entryX=1;entryY=0.75;',14]].map(([id,a,b,label,style,dy])=>`<mxCell id="${id}" value="${label}" style="${style}html=0;" edge="1" parent="1" source="${a}" target="${b}"><mxGeometry relative="1" as="geometry"><mxPoint x="0" y="${dy}" as="offset"/></mxGeometry></mxCell>`).join('');
const xml=`<mxfile><diagram id="page-1" name="示例流程"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${vs}${es}</root></mxGraphModel></diagram></mxfile>`;
const bindings={schemaVersion:1,kind:'bindings',diagramId:'demo-flow',baseRevision:'initial',metadataVersion:1,sourceInputs:[{id:'req',kind:'original',locator:'requirements.md',sha256:crypto.createHash('sha256').update(req).digest('hex'),sourceQuote:q}],nodes:ns.map(([id,label,pageKey])=>({pageId:'page-1',cellId:id,label,reviewStatus:'grounded',targets:[{prototypeId:'pc-main',terminal:'pc',pageKey,label,purpose:id==='edit'?'edit':id==='detail'?'detail':'browse'}]}))};
for(const [name,body] of Object.entries({'requirements.md':req,'plan.json':JSON.stringify(plan,null,2),'flow.drawio':xml,'bindings.json':JSON.stringify(bindings,null,2)}))fs.writeFileSync(dir+'/'+name,body,{flag:'wx'});
NODE
node scripts/requirement-plan.mjs prepare --requirement "$caseDir/requirements.md" --terminal pc --memory "$caseDir"
DRAWIO_BASE_URL="$editorUrl" PROTOTYPE_BUILDER_DIAGRAM_RUNTIME="$diagramRuntime" \
  node scripts/produce.mjs --plan "$caseDir/plan.json" --project "$caseDir" --out "$caseDir/delivery" --business-flow-diagram generate
```

回执须分别核对 `status`、`diagramStage.status`、`navigationDelivery.status`，以及节点点击和返回；仅 PASS/COMPLETED/DELIVERED 可称导航交付。SHA 不证身份或语义；PARTIAL 和 semantics:NOT_RUN 不等于完整通过。

## 3. 保存来源与关联

checkpoint 同时保存完整 `.drawio`、节点／页面关联、来源分类与源清单。图节点使用 `(diagramPageId, cellId)`；页面目标使用 `(prototypeId, terminal, pageKey)`，并应提供面向用户的 `label`、`description` 与 `purpose`。主阶段存在多个页面任务时，应先在图中展开可理解的子节点；多目标浮层用于快速选择，不能代替业务逻辑表达。图标签与精确原文分开保存。

页面生成前先准备以下三个输入，避免依赖其他项目的历史样例：

1. 在 `plan.json` 中声明 `businessFlowDiagram`，例如 `{"choice":"generate","diagramId":"business-flow","xmlFile":"flow.drawio","metadataFile":"bindings.json"}`。图稿和绑定文件相对于 **plan 所在目录**解析，且必须在该目录内。
2. 绑定文件顶层使用 `schemaVersion: 1`、`kind: "bindings"`、与计划相同的 `diagramId`、首次创建时的 `baseRevision: "initial"`、正整数 `metadataVersion`、`sourceInputs` 和 `nodes`。节点的 `pageId`、`cellId` 必须对应实际图稿的页 ID 和节点 ID；每个目标提供 `prototypeId`、`terminal`、`pageKey`，其中 `pageKey` 必须与本次计划生成的页面 key 一致。同一原型内目标保持相同 `prototypeId`，不要按标题猜页面。
3. 引用原始需求时，`sourceInputs` 条目使用 `kind: "original"`，`locator` 相对于 **项目根目录**，`sha256` 是该需求文件实际字节的 SHA-256，`sourceQuote` 是文件中的连续原文。例如需求在项目根的 `input/requirements.md`，locator 就写 `input/requirements.md`，即使 plan 和图稿位于 `input/` 内也不能写成 `requirements.md`。修改需求后必须重新计算摘要。`kind: "authored"` 表示新绘制图稿，不得把图稿标签冒充需求原文。

以下仅展示绑定结构，尖括号中的值必须按本次项目替换，不能原样用于生成：

```json
{
  "schemaVersion": 1,
  "kind": "bindings",
  "diagramId": "business-flow",
  "baseRevision": "initial",
  "metadataVersion": 1,
  "sourceInputs": [{"id":"requirement","kind":"original","locator":"input/requirements.md","sha256":"<需求文件的实际 SHA-256>","sourceQuote":"<需求文件中的连续原文>"}],
  "nodes": [{"pageId":"<图稿页 ID>","cellId":"<图稿节点 ID>","label":"<节点名称>","reviewStatus":"grounded","targets":[{"prototypeId":"pc-main","terminal":"pc","pageKey":"<本次计划的页面 key>","label":"<页面名称>","description":"<打开的页面>","purpose":"browse","primary":true}]}]
}
```

图先于页面时只保存关联意图。图中新增业务步骤不直接修改 plan；先形成文字变更并按生产流程完成语义审查。

## 4. 导出与验证

正式导出从不可变源版本在独立只读画布中逐页进行，产生独立 exportId；验证产生 validationId。源、导出和报告不互相改写。导航用 SVG 必须保留可核验 cell ID，并移除脚本、事件、远程资源和任意用户元数据；PNG 只作为普通预览。

## 5. 解析真实页面

页面生成后，resolve 读取每份原型的实际 `delivery-manifest.json`，核对 `pageSpecs`、`files` 与 `hashes`，再为关联节点生成包内相对地址。一个组合包的原型分别放入 `prototypes/<prototypeId>/`，避免 PC、移动或多项目同名页面冲突。

状态必须如实展示：resolved、planned、unmapped、not-applicable、missing、stale、unsupported-manifest。只有 resolved 启用跳转；应已生成但缺失的目标阻断完整导航发布。

## 6. 交付

默认导航在流程图外壳内打开页面，顶部固定提供返回流程图、同阶段分支切换和显式新窗口入口。多目标主阶段必须指定至多一个 `primary` 默认目标；点击主阶段直接进入该目标，子页面仍可在外壳顶部切换。导航通过 `returnTo` 将返回上下文传给PC工作台壳和移动App壳；只有从流程图进入时产品壳才显示“返回流程图”，正常独立入口保持原样。返回流程图只隐藏预览并保留iframe，避免破坏未保存输入；替换编辑页时继续执行受支持的离开契约，取消、超时或未知状态保留旧页。首期仅支持页面级定位，不自动执行删除／提交／审批，也不承诺字段、记录、原生壳内部页签或线上系统深链。

导航组合包是外层交付，`prototype` 子包原字节及原清单保持不变。交付前实际点击代表性节点，验证页面身份和启动状态；仅检查 href 或 iframe load 不足以签发通过。

## 7. 业务流程图选择门

`produce` 在构建前解析 `businessFlowDiagram`。选择、`NOT_SPECIFIED`、checkpoint 与四态回执以 [生成流程](production.md)「业务流程图选择与回执」为准。

本页的 doctor / serve-mcp / checkpoint / resolve / package 独立制图链继续保留；外部 Draw.io MCP 制作/编辑、本地 checkpoint 和离线导航是不同能力，完成凭据不得混用。模板实验室页面预览是另一独立能力，不因该门取消。


### 安全准备新版资源配置

旧配置已存在且运行时指纹过期时，先准备符合本技能锁定要求的本地完整 bundle，然后运行 `node scripts/diagram.mjs migrate-local --bundle <bundle目录> --project <项目目录> --out <全新资源目录> --expected-config-sha256 <旧配置文件SHA-256>`。此命令校验新运行时、浏览器驱动和本机画布，输出候选配置路径并保留旧配置的备份；不会覆盖旧配置或删除旧资源。需要本次进程使用新配置时，显式设置 `PROTOTYPE_BUILDER_DIAGRAM_CONFIG` 为输出的候选配置绝对路径，再运行 `doctor --project <项目目录> --check-editor` 和真实导航验证。新资源准备失败或旧配置摘要变化均停止；保留的新目录须由用户核实后处理。该方法不自动下载或伪造旧资源身份，也不证明跨进程用户确认或来源身份。
