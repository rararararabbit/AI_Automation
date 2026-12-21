# BIP Mobile Pack

移动标准范围（列表卡／详情浏览／详情编辑）的原生生成 Pack。运行闭包在本包 `runtime/` 里：
`runtime/mobile-tailwind/**`（模板、规范、构建器、`verify-mobile.sh`、移动契约检查脚本）与
`runtime/scripts/production-contract.mjs`（移动生产契约）。许可清单在 `references/third-party.json`，
按本包自己的发布路径声明范围。

- 能力：`catalog`／`adapt`／`generate`／`validate`／`preview`，走 Core 的能力协议；能力行为与 BIP Web Pack
  共用 `packages/bip-support/lib/` 里的同一实现，本包只提供移动侧事实（terminal=mobile、
  `bip-mobile.product-build-plan/v1`、`verify-mobile.sh`）。
- 依赖：`packages/core`、`packages/pack-sdk`、`packages/bip-support`（编排与浏览器验收层）。缺任一声明制品时
  按安装边界点名拒绝，不向上层目录借文件。
- 不做什么：不承载 PC 模板或令牌，不把移动标准范围之外的场景借拆包加入；像素还原 parity 仍 `NOT_RUN`
  （缺外部真源）；`validate` 的静态结论不等于浏览器行为结论，Runtime Gate 需显式 `--browser-profile`。
- Owner 未指派：报告记 `OWNER_UNDECLARED`，不由实现者代签。

当前生成入口：`runtime/mobile-tailwind/references/current-generation-guidance.md`（登记见 `references/current-knowledge-scope.json`）。upstream-line 内的旧宿主操作命令只作历史溯源，不随默认 runtime／aggregate 发行，也不授予任何执行权限。

- 新增流式布局详情-浏览态：`mobile-detail-flow-browse`，按声明展示履约进度、连续分组、折叠与只读明细；生成页复用记录与返回链路，演示订单数据不进入生成结果。
- 新增标准浏览态：`mobile-detail-browse`，支持只读字段、明细卡片与合计、展开收起、列表返回和本地打印；不提供编辑、保存、上传或后台审批。模板实验室的销售发票页是原页复刻示例，业务生成仅使用计划中声明的数据和动作。
