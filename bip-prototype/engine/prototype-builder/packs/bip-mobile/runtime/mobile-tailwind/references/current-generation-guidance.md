# 当前生成指引（mobile-tailwind）— 只含可追溯的当前规范

本文件是 H16 2.4 / ROOT D02 的**当前活动入口**。它不包含任何历史宿主命令，也不给任何工具执行权限；
它的登记依据、范围与排除理由全部在 `packs/bip-mobile/references/current-knowledge-scope.json`（同批具名新增文件）。
本文件里的每个片段都是**按行范围从原件抄出的原文**，摘要可由 scope 逐条重算；
但"活动文档带着这些片段"不等于"运行时已经读取它们"——真实的默认读取入口需要 `packs/bip-mobile/commands/serve.mjs`，
该路径本批未获写权限，因此当前消费状态是待批（见 scope 的 `consumerBoundary`）。

## 当前能力口径（结构化依据见 scope 的 currentTemplateCount）

- 核心模板 1 个：`TinpermStandardListCard`（注册 ID `bip.mobile.list-card.v1`）。
- 必要支撑页 1 个：`StandardDetailEdit`（查看／新增／编辑／复制）。支撑页不另计核心模板。
- 新增标准浏览态：`StandardDetailBrowse`（`mobile-detail-browse`，注册 ID `bip.mobile.detail-browse.v1`），可独立生成只读单据详情。
- `StandardWorkbench` 不在当前 mobile 口径内。
- 这一处的 core/support 说的是**移动产物模板**，不是 `packages/core`／`bip-support` 的制品数或测试数。
- 历史"三模板"叙述属于 upstream-line/README-CURRENT-SCOPE.md 的 2026-09-15 口径，原文保留为历史归因，不作为当前能力。

## 允许采用的规范片段

四个片段块都是**按登记闭区间原样抄入的字节**：行尾空格不剥、所选末行的换行保留（scope 的 snippetSha256 就是对这份字节求的），
核验时把块内正文连同末行换行整体重算即可逐条复现登记值——不只看片段 id 与摘要字符串是否出现。（具名原路径 + 原 SHA + 行范围 + 片段 SHA）

| 片段 | 来源原路径 | 原文件 SHA256（前 12） | 行范围 | 片段 SHA256 | 字节 | 用途 |
|---|---|---|---|---|---|---|
| mobile-token-semantic-variables | packs/bip-mobile/runtime/mobile-tailwind/references/upstream-line/references/design-token-usage.md | `c45f12294264…` | 78-98 | `7f34466a8cb2f6f07b97d2cd90ce1c84ced94fff946cb60ab1c4f9bccca44426` | 783 | GENERATION_INPUT／SPECIFICATION |
| mobile-token-component-variant-mapping | packs/bip-mobile/runtime/mobile-tailwind/references/upstream-line/references/design-token-usage.md | `c45f12294264…` | 47-59 | `6fe68a15abd168938c79be2dfe33a100a6bf66974213b6841ed3dd2f3c900382` | 980 | GENERATION_INPUT／SPECIFICATION |
| mobile-theme-global-colors | packs/bip-mobile/runtime/mobile-tailwind/references/upstream-line/references/tinper-mobile-guide/references/theme.md | `4f1920eb9747…` | 26-48 | `fb6962a019467d6a6ac3395d10c0ef508ddd77b999ac5f056489e1a9d88ccf31` | 1463 | GENERATION_INPUT／SPECIFICATION |
| mobile-api-button-css-variables | packs/bip-mobile/runtime/mobile-tailwind/references/upstream-line/references/tinper-mobile-guide/references/button/API.md | `fd8e514ea9c2…` | 29-40 | `ea458465e9d379c4288baaebddd00bae93bc318879044dd0c55877b95a72d2b9` | 1081 | GENERATION_INPUT／SPECIFICATION |

每个片段的定位按小节标题边界取，只取技术内容，不取宿主命令，也不取"先读某某文件"一类的上下文召回指令。

### mobile-token-semantic-variables — 页面语义变量的真实取值（--page-* 与其回落到 --mui-*/--ynfm-* 的对应）
```markdown
## 推荐语义变量

```less
.page-root {
    --page-color-primary: var(--mui-color-primary);
    --page-color-canvas: var(--mui-color-border);
    --page-color-card: var(--mui-color-background);
    --page-color-title: var(--mui-color-title-text);
    --page-color-body: var(--mui-color-text);
    --page-color-secondary: var(--mui-color-text-secondary);
    --page-color-weak: var(--mui-color-weak);
    --page-color-line: var(--mui-border-color, var(--mui-color-border));
    --page-gap-s: var(--ynfm-spacing-gap-horizontal-space, 0.16rem);
    --page-padding-m: 0.32rem;
    --page-radius-m: var(--ynfm-border-radius-card, 0.16rem);
    --page-font-title: var(--ynfm-font-size-title-navbar, 0.34rem);
    --page-font-module-title: 0.3rem;
    --page-font-body: 0.26rem;
}
```

```

### mobile-token-component-variant-mapping — 场景 → 标准组件 type/mode 变体 → token 作用点的映射表
```markdown
## 组件类型变体映射

| 场景 | 优先组件类型变体 | Token 作用点 |
| --- | --- | --- |
| 主操作 | `Button mode="primary"` | `--color-primary` / `--mui-color-primary` |
| 次操作 | `Button mode="default"` 或组件 API 支持的弱化类型 | 文本色、边框色、背景色 token |
| 状态标签 | `Tag color` + `fill`，如 `start`、`success`、`warning`、`danger`、`inverse`、`signature` | tag CSS 变量和语义色 token |
| 查询 / 筛选回显 | `Dropdown.Item` active / highlight 状态、`Radio.Group` 选中态 | 主色 token、文字 / 箭头 token |
| 多选选择 | `Checkbox type="circle"` | icon size、主色、gap token |
| 空状态 | `Empty mode="noData"` 等组件 mode | Empty 图形、文案颜色 token |
| 弹出层 | `Popup position`、`showCloseButton`、`popupTitle` | 面板背景、标题、遮罩和层级 token |
| 底部工具栏 | `ToolBar placement/mode/direction/maxVisibleNum` | 背景、padding、按钮 token |

```

### mobile-theme-global-colors — 全局主题色 --mui-*／--mui-border-color 的深浅两套默认值
```markdown
## 深色与亮色(默认)DTS变量默认值对照

| 变量             | 默认值(深色)       | 默认值(亮色)        |
| :-------------: | :---------------: | :---------------: |
| --mui-color-primary | #EE2233       | #EE2233           |
| --mui-color-success | #299E46        | #299E46           |
| --mui-color-warning | #CC7700         | #E68600           |
| --mui-color-danger  | #DB0B00         | #F50C00           | 
| --mui-color-info    | #007AFF          | #006FE6           | 
| --mui-color-text    | #B6B6B6             | #404040              | 
| --mui-color-title-text | #DEDEDE          | #171717             | 
| --mui-color-text-secondary | #868686          | #737373             | 
| --mui-color-weak   | #666666          | #BFBFBF             | 
| --mui-color-light | #3B3C3F          | #E5E5E5             | 
| --mui-color-border | #212225          | #F5F5F5             | 
| --mui-color-background-lower | #121518          | #F5F5F5             | 
| --mui-color-background | #1B1D21          | #FFFFFF             | 
| --mui-color-background-higher | #3B3C3F          | #FFFFFF             | 
| --mui-color-highlight | #DB0B00          | #F50C00             | 
| --mui-color-white | #FFFFFF          | #FFFFFF             | 
| --mui-color-primary-text | #FFECEE          | #EE2233             | 
| --mui-color-fill-content | #212225          | #F5F5F5             | 
| --mui-border-color | #212225          | #F5F5F5             | 
```

### mobile-api-button-css-variables — Button 组件 CSS 变量、默认值与对应全局 token（组件 API 真源）
```markdown
### CSS 变量

| 属性                   | 说明                              | 默认值      | 全局变量                             |
| ---------------------- | --------------------------------- | ----------- | ------------------------------------ |
| --text-color-default   | default 模式下文字颜色            | `#171717` | `--ynfm-color-text-stroke-btn`     |
| --text-color-primary   | primary 模式下文字颜色            | `#FFFFFF` | `--ynfm-color-text-fill-btn`       |
| --border-color-replica | default 和 warning 模式下边框颜色 | `#E5E5E5` | `--ynfm-color-border-stroke-btn`   |
| --color-primary        | 主题色                            | `#EE2233` | `--ynfm-color-bg-fill-btn-primary` |
| --border-radius        | 圆角大小                          | `0.08rem` | `--ynfm-border-radius-stroke-btn`  |
| --border-style         | 边框样式                          | `solid`   | `--ynfm-border-style-stroke-btn`   |
| --border-width         | 边框宽度                          | `0.02rem` | `--ynfm-border-width-stroke-btn`   |

```

## 历史来源隔离

四份历史宿主材料和它们的完整逐行审计仍保留在源码溯源面，不进入本技能的活动指引或默认发行。当前运行时只读取上面四个具名、逐字节登记的技术片段；不召回整份来源文件、不执行其历史命令，也不按通配路径提升任何附带材料。原始归档和详细审计由仓库历史保存，不能用作新的生成指令。

- 流式只读模板：`StandardDetailFlowBrowse`（`mobile-detail-flow-browse`，注册 ID `bip.mobile.detail-flow-browse.v1`），复用移动标准组件、Token、记录读取与返回，支持连续分组和折叠。
- 单据附件组件：`data-ui="attachments"`；复用片段、独立 CSS / JS 与接入事件见 [attachments.md](attachments.md)。支持本地选择，不自动扩展正式生成页的上传权限；原图片附件保存契约保持有效。
