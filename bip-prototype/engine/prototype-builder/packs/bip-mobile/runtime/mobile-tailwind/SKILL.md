# mobile-tailwind — BIP 移动原型生产线

当前依据用户指定原目录的真实模板实验室注册清单：BIP移动端只有 `TinpermStandardListCard` 一个核心模板，注册ID为 `bip.mobile.list-card.v1`。`StandardDetailEdit` 是查看、新增、编辑、复制所需的详情支撑运行页，不另计核心模板。目录依据见 `references/template-catalog.json`，完整输入约束见 `INSTANCE-CONTRACT.md`。

## 当前生产范围

- 核心内容：`templates/mobile-list-card/index.html`。
- 必要支撑：`templates/mobile-detail-edit/index.html` 及字段partial。
- 运行 mode 为 `mobile-workbench`、`mobile-list-card`、`mobile-detail-edit`、`mobile-detail-browse` 与 `mobile-detail-flow-browse`，variant 仅 standard。详情浏览态可独立生成。
- 标准移动工作台登记为 `bip.mobile.workbench.v1`。组件与约束见 [移动工作台组件合同](references/workbench-components.md)。
- preview.html使用独立桌面宿主，预设尺寸对应iframe内容视口，并直接承载入口标准页面；可选应用壳仍由index.html进入。两者属于工具；不把它们称为原实验室独立核心模板，不宣称外层侧栏/手机框已像素复刻。

## 需求到交付

1. agent确认页面、字段、动作和约束；原需求、洁净需求及冲突处理有来源记录。
2. `scripts/review-requirement.mjs`只提供路由建议，不代替语义审查。明确的工作台需求进入移动工作台草案及审查流程。
3. 按runtime-capabilities.json核对组件真实支持，并核对INSTANCE-CONTRACT.md中的正式生产与重放边界；CSS命中不等于运行能力。v2使用独立编号、连续新增上下文和保存保护，须验证实际保存回读；v1仅保留原模板重放。
4. 正式输入使用v2 instance与agent审查草稿，经根scripts/review-production.mjs生成绑定指纹的契约；v1只用于历史标准输入重放。
5. 通过原生模板生成器build.mjs构建，不能复制带slot的模板直接交付。缺目标、错误目标页型、跨数据集关联、被忽略的editPage、过期哈希、外置variant或缺资源不得放行。
6. 运行verify及浏览器测试，从列表真实进入浏览、新增、编辑、复制，核对保存回读、返回、日期与附件；预览壳同时验证HTTP和file下的主题切换、跳转同步及未保存字段保留。
7. 最后重新出包并验证独立解压、资源闭包与file断网运行。

以下从skill根目录重放实验室v1输入，仅用于原模板回归；新需求走前述v2审查，不能用此路由建议替代：

```sh
node mobile-tailwind/scripts/review-requirement.mjs mobile-tailwind/examples/template-lab/requirements.md --out mobile-tailwind/examples/template-lab/review.json
node mobile-tailwind/scripts/build.mjs --instance=mobile-tailwind/examples/template-lab/instance.json --out=/absolute/output/mobile-lab
bash verify.sh /absolute/output/mobile-lab
```

当前生成指引与允许片段登记见 `references/current-generation-guidance.md` 与 `packs/bip-mobile/references/current-knowledge-scope.json`；upstream-line 的旧宿主命令只作溯源，不作为本包当前执行步骤。正式v2输入示例见examples/reviewed-basic与INSTANCE-CONTRACT.md。支撑页可以独立构建用于录入需求或验证，但不据此增加实验室核心模板计数。

## 视觉与交付约束

CSS按tokens.css、tailwind.css、app.css加载；JS使用本地原生行为模块。保留原移动UA/DPR/rem、字号、表单和按钮样式，不套用PC案例的品牌或尺寸。实例控制字段与记录，首屏在构建期成形，交付不带React或运行时JSON页面schema。

旧参考副本的验证范围为列表132项和详情90项，共222状态；该副本补过状态订阅等运行逻辑。未经修补原目录累计75项已查状态中42项一致、33项不同，其中3项高级筛选底栏差异按用户“不能裁切”要求保留，当前不能声明原始目录完全一致。固定375×812、390×844、430×932、DPR2。原生完整视口RGBA必须0；生成成功或静态检查不代替视觉签核。已签核且来源、环境和哈希一致的双参考可以复用，当前候选须重新采集。

历史工作台记录不是“原实验室提供三套模板”的证据；PC及业务能力90%不在本轮结论内。
