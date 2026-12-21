---
name: tinpernext-ui-gen
description: 使用用友BIP企业级设计系统（TinperNext）生成标准化UI界面。将自然语言映射为TinperNext组件，生成与设计规范完全一致的React代码，并在 BIP-UI-Kit 真实预览工程中打开标准设计系统预览。
metadata:
  type: skill
  layers: 7
  components_covered: 80+
  base_packages:
    - "@tinper/next-ui"
    - "tne-tinpernextpro-fe"
---

生成业务页面遵循上层 SKILL.md 的项目页面输出规则：只写入当前项目 `.bip-design/runtime/` 和 `.bip-design/outputs/`，不写回共享设计系统，不登记页面实例。


# TinperNext UI 生成器

使用 TinperNext（用友BIP）设计系统生成企业级 React UI 界面。此技能通过读取组件 API 参考文档，将自然语言映射到组件，生成符合规范的标准代码，并优先在 BIP-UI-Kit 真实预览工程中预览。

## 触发条件

以下情况应调用此技能：
- 用户要求生成页面、表单、表格、弹窗等 TinperNext/BIP/用友 组件界面
- 用户提及 TinperNext、@tinper/next-ui、tne-tinpernextpro-fe 或 BIP 设计系统
- 用户要求创建企业应用界面（表单、数据表格、查询区域等）
- 用户要求为 TinperNext 界面生成 HTML 预览

---

## BIP 标准预览工程（必须优先使用）

生成或修复标准页面时，必须优先使用本技能目录内的真实预览工程，不能默认生成脱离源码样式的独立 HTML。

- 组件参考文档：`./references/`
- 真实预览工程：`./BIP-UI-Kit/`
- 运行态声明：`./BIP-UI-Kit/bip-runtime.manifest.json`
- 运行态校验：`cd ./BIP-UI-Kit && npm run validate:runtime`
- 标准运行样式：`./BIP-UI-Kit/src/standard-runtime.css`
- 标准页面外壳：`./BIP-UI-Kit/src/ListTemplatePages.tsx` 中的 `StandardWorkbenchShell`
- runtime 示例参考：单独 runtime 包中位于 `./BIP-UI-Kit/docs/tinper-reference-demos/`，只用于复杂组件组合、非标准页面和少见交互的代码范例补充，不作为运行依赖。
- 默认预览地址：`http://localhost:5173/?preview=design#template-tree-list`
- 标准模板锚点：`#template-standard-list`、`#template-tree-list`、`#template-master-detail-edit`、`#template-master-detail-browse`、`#template-tree-card`、`#template-flow-detail`

预览命令：

```bash
cd BIP-UI-Kit
ynpm install
ynpm run dev:design
```

如果目标机器端口冲突，允许通过 `PORT` 指定端口：

```bash
PORT=5174 ynpm run dev:design
```

关键规则：

1. 标准列表、左树右表、主子表、流式详情等页面，必须复用 BIP-UI-Kit 的 React 源码组件、`SearchForm`、`DataTable`、`DataForm`、`Button`、`Select`、`Tag` 与 `standard-runtime.css`。
2. 不要默认输出独立 HTML 预览。只有用户明确要求“独立 HTML 文件”时，才允许生成独立 HTML，并且必须说明它不是标准页面的最终还原入口。
3. 不要在生成结果中写入用户本机绝对路径。路径必须相对当前 Skill 根目录解析，保证打包到其他电脑仍可使用。
4. 后续生成页面时，页面外壳必须保持一致：顶部导航与左侧导航由 `BIP-UI-Kit/src/assets/shell-top-nav.svg`、`BIP-UI-Kit/src/assets/shell-left-nav.svg` 通过 `StandardWorkbenchShell` 统一渲染，按 SVG 原始尺寸 1:1 还原；顶部 SVG 画布 1470×88，必须由 `standard-runtime.css` 按 `left:-15px; top:-13px` 裁切为可见 1440×64 并贴齐外壳顶部、左侧和右侧；左侧 SVG 画布 96px 但可见深色导航主体宽度 48px，必须由 `.bip-standard-shell-left-rail` 从 64px 顶部栏底边延伸到外壳底部；原始 96×848 SVG 在容器内按 `left:-24px; top:-24px` 裁切出 48×800 图层，超出 800px 的部分仅延伸同色背景，不拉伸图标，导航上下均不得留空隙；顶部选中页签只允许通过 `StandardWorkbenchShell activeTabLabel` 替换“采购订单”文字层，不得新增页签背景块或重绘页签区域；标准页面不得生成右侧快捷栏/右侧浮动按钮列，业务主内容区必须自适应填满右侧剩余宽度。表格工具栏右侧图标按钮区必须复用 `BIP-UI-Kit/src/assets/icon-button-group.svg` 完整 SVG 组合，按 `<img width="112" height="28">` 1:1 渲染，不得用 `Button` + `Icon` 临时拼装刷新、设置等图标。
5. 查询区必须使用 `SearchForm` 查询表单组件样式；`submitter.render` 不得追加「更多」文字按钮或设置齿轮图标，如需扩展入口只保留标准三点图标按钮；标签语义色必须使用 Tinper 源码组件或当前标准运行样式中的语义色映射，不得自造高饱和色块。
6. Skill 打包到其他电脑后，默认仍应打开 BIP-UI-Kit 真实预览工程的 `/?preview=design#template-tree-list`，不要默认打开组件索引、独立 HTML 或未加载 `standard-runtime.css` 的页面。
7. 标准模板样式不得依赖外部 CDN。基础组件样式由 `src/main.tsx` 导入的 `@tinper/next-ui/dist/tinper-next.css`、`tne-tinpernextpro-fe/dist/styles.css` 与本地 `standard-runtime.css` 共同提供。

---

## 架构：7层流水线

```
用户自然语言描述
    ↓
第1层：意图解析 → 组件映射
    ↓
第2层：API解析 → 读取组件API文档
    ↓
第3层：设计令牌 → 主题与CSS变量
    ↓
第4层：图标系统 → UF图标字体映射与内联SVG
    ↓
第5层：布局引擎 → Grid、Row/Col、响应式
    ↓
第6层：代码生成 → JSX/TSX输出 + .tsx文件
    ↓
第7层：预览生成 → BIP-UI-Kit真实运行态（显式要求时才生成独立HTML）
```

---

## 第1层：意图 → 组件映射

将用户的自然语言描述映射到具体的 TinperNext 组件。生成任何代码前必须先阅读此层。

### 1.1 页面级意图映射

| 用户描述 | 对应组件 | 来源包 |
|---------|---------|--------|
| "表单页", "编辑表单", "详情表单", "数据录入", "form page", "edit form" | `DataForm` | tne-tinpernextpro-fe |
| "查询区域", "搜索表单", "筛选区域", "search area", "query form" | `SearchForm` | tne-tinpernextpro-fe |
| "数据表格", "列表页", "数据列表", "data table", "list page" | `DataTable` | tne-tinpernextpro-fe |
| "可编辑表格", "行内编辑表格", "editable table" | `EditTable` | tne-tinpernextpro-fe |
| "参照选择", "人员选择", "reference selector" | `RefTable` | tne-tinpernextpro-fe |
| "弹窗", "模态框", "modal dialog", "popup" | `Modal` | @tinper/next-ui |
| "抽屉", "侧滑面板", "drawer" | `Drawer` | @tinper/next-ui |
| "页面布局", "layout" | `Layout` + `LeftMenu` | @tinper/next-ui + tne-tinpernextpro-fe |
| "标签页", "tabs page" | `Tabs` | @tinper/next-ui |
| "步骤引导", "steps wizard" | `Steps` 或 `StepGuide` | @tinper/next-ui 或 tne-tinpernextpro-fe |
| "卡片列表", "card list" | `Card` + `Row/Col` | @tinper/next-ui |
| "通知", "消息提醒", "notification", "message" | `Notification` 或 `Message` | @tinper/next-ui |

### 1.2 字段级意图映射

将用户描述的表单字段映射到 DataForm.Item 的 inputType：

| 用户描述 | inputType | 对应组件 |
|---------|-----------|---------|
| "输入框", "文本", "名称", "标题", "text input", "name" | `input` | Input |
| "数字", "数量", "年龄", "number", "age", "quantity" | `number` | InputNumber |
| "数字区间", "价格区间", "number range" | `inputNumberGroup` | InputNumberGroup |
| "文本域", "描述", "备注", "textarea", "description" | `textarea` | Input.TextArea |
| "日期", "日期选择", "date", "date picker" | `date` | DatePicker |
| "日期区间", "开始/结束日期", "date range" | `rangepicker` | RangePicker |
| "时间", "time" | `time` | TimePicker |
| "下拉", "下拉选择", "dropdown", "select" | `select` | Select |
| "级联", "级联选择", "cascader" | `cascader` | Cascader |
| "树选择", "tree select" | `treeselect` | TreeSelect |
| "单选", "单选组", "radio group" | `radiogroup` | Radio.Group |
| "多选", "复选组", "checkbox group" | `checkboxgroup` | Checkbox.Group |
| "开关", "switch", "toggle" | `switch` | Switch |
| "图片上传", "image upload" | `imageupload` | Upload |
| "文件上传", "附件", "file upload" | `fileupload` | Upload |
| "密码", "password" | `password` | Input.Password |
| "搜索框", "search box" | `search` | Input.Search |
| "邮箱", "email" | 使用 `Email` 组件 | tne-tinpernextpro-fe |
| "电话", "固定电话", "phone" | 使用 `Phone` 组件 | tne-tinpernextpro-fe |
| "手机号", "mobile" | 使用 `Mobile` 组件 | tne-tinpernextpro-fe |
| "证件", "身份证", "identity" | 使用 `Identity` 组件 | tne-tinpernextpro-fe |
| "富文本", "编辑器", "rich text", "editor" | 使用 `Editor` 组件 | tne-tinpernextpro-fe |
| "多语", "多语言", "multi-language" | 使用 `InputMultilang` 组件 | tne-tinpernextpro-fe |
| "自定义组件", "custom component" | `custom` + render prop | Custom |

### 1.3 操作级意图映射

| 用户描述 | 对应组件 | 来源包 |
|---------|---------|--------|
| "按钮", "提交", "保存", "button", "submit", "save" | `Button` | @tinper/next-ui |
| "链接", "超链接", "link" | `Link` | tne-tinpernextpro-fe |
| "图标", "icon" | `Icon` 或 `SvgIcon` | @tinper/next-ui |
| "下拉菜单", "dropdown menu" | `Dropdown` + `Menu` | @tinper/next-ui |
| "气泡确认", "确认操作", "popconfirm" | `Popconfirm` | @tinper/next-ui |
| "提示", "文字提示", "tooltip" | `Tooltip` | @tinper/next-ui |
| "气泡卡片", "popover" | `Popover` | @tinper/next-ui |
| "进度条", "progress" | `Progress` | @tinper/next-ui |
| "标签", "徽标", "tag", "badge" | `Tag` / `Badge` | @tinper/next-ui |
| "面包屑", "breadcrumb" | `Breadcrumb` | @tinper/next-ui |
| "分页", "pagination" | `Pagination` | @tinper/next-ui |

---

## 第2层：API解析器

在为任何组件生成代码之前，**必须**先阅读其API文档。参考文档目录位于：

```
./references/
```

### 2.1 参考目录结构

```
references/
├── README.md              ← 组件总览指南（必须首先阅读）
├── component.md           ← 组件元数据表
├── theme.md               ← 设计令牌与CSS变量
│
├── wui-*/api.md           ← 基础组件API（@tinper/next-ui）
│   ├── wui-button/api.md
│   ├── wui-input/api.md
│   ├── wui-form/api.md
│   ├── wui-table/api.md
│   ├── wui-modal/api.md
│   ├── wui-select/api.md
│   ├── wui-layout/api.md
│   ├── wui-tabs/api.md
│   ├── wui-steps/api.md
│   ├── wui-menu/api.md
│   ├── wui-tree/api.md
│   ├── wui-datepicker/api.md
│   ├── wui-timepicker/api.md
│   ├── wui-upload/api.md
│   ├── wui-dropdown/api.md
│   ├── wui-card/api.md
│   ├── wui-tag/api.md
│   ├── wui-badge/api.md
│   ├── wui-breadcrumb/api.md
│   ├── wui-pagination/api.md
│   ├── wui-alert/api.md
│   ├── wui-empty/api.md
│   ├── wui-skeleton/api.md
│   ├── wui-spin/api.md
│   ├── wui-progress/api.md
│   ├── wui-tooltip/api.md
│   ├── wui-popover/api.md
│   ├── wui-popconfirm/api.md
│   ├── wui-notification/api.md
│   ├── wui-message/api.md
│   ├── wui-drawer/api.md
│   ├── wui-divider/api.md
│   ├── wui-space/api.md
│   ├── wui-avatar/api.md
│   ├── wui-anchor/api.md
│   ├── wui-affix/api.md
│   ├── wui-backtop/api.md
│   ├── wui-calendar/api.md
│   ├── wui-carousel/api.md
│   ├── wui-checkbox/api.md
│   ├── wui-collapse/api.md
│   ├── wui-colorpicker/api.md
│   ├── wui-list/api.md
│   ├── wui-slider/api.md
│   ├── wui-switch/api.md
│   ├── wui-timeline/api.md
│   ├── wui-transfer/api.md
│   ├── wui-rate/api.md
│   ├── wui-image/api.md
│   ├── wui-typography/api.md
│   ├── wui-clipboard/api.md
│   ├── wui-radio/api.md
│   ├── wui-svgicon/api.md
│   ├── wui-autocomplete/api.md
│   ├── wui-cascader/api.md
│   ├── wui-treeselect/api.md
│   ├── wui-input-number/api.md
│   ├── wui-input-group/api.md
│   └── wui-locale/api.md
│
├── DataForm/readme.md     ← 业务组件API（tne-tinpernextpro-fe）
├── SearchForm/readme.md
├── DataTable/readme.md
├── EditTable/readme.md
├── RefTable/readme.md
├── Email/readme.md
├── Phone/readme.md
├── Mobile/readme.md
├── Identity/readme.md
├── Editor/readme.md
├── InputSelect/readme.md
├── GroupCascader/readme.md
├── LeftMenu/readme.md
├── Link/readme.md
├── PageGuide/readme.md
├── StepGuide/readme.md
├── TableTransfer/readme.md
├── InputMultilang/readme.md
└── ProConfigProvider/readme.md
```

### 2.2 API读取协议

对于生成UI中使用的每个组件：

1. **使用Read工具阅读组件的API文档**
2. **提取必需的props**：`value`、`onChange`、`dataSource` 等
3. **提取与用户意图相关的关键可选props**
4. **记录验证模式**：`required`、`rules`、`validator`
5. **记录TypeScript代码的类型定义**

### 2.3 导入规范

```javascript
// 基础组件（@tinper/next-ui）
import { Button, Input, Table, Form, Modal, Select,
         Layout, Row, Col, Tabs, Steps, DatePicker,
         TimePicker, Upload, Menu, Dropdown, Card,
         Tag, Badge, Breadcrumb, Pagination, Alert,
         Empty, Skeleton, Spin, Progress, Tooltip,
         Popover, Popconfirm, Notification, Message,
         Drawer, Divider, Space, Avatar, Icon,
         Checkbox, Radio, Switch, Tree, Cascader,
         TreeSelect, InputNumber } from '@tinper/next-ui';

// 业务组件（tne-tinpernextpro-fe）
import { DataForm, SearchForm, DataTable, EditTable,
         RefTable, Email, Phone, Mobile, Identity,
         Editor, InputSelect, GroupCascader,
         LeftMenu, Link, PageGuide, StepGuide,
         TableTransfer, InputMultilang,
         ProConfigProvider } from 'tne-tinpernextpro-fe';
```

---

## 第3层：设计令牌与主题

应用 `references/theme.md` 中的设计令牌以确保视觉输出一致性。

### 3.1 核心设计令牌

| 令牌 | CSS变量 | 默认值 | 用途 |
|-------|-------------|---------------|-------|
| 主色 | `--wui-primary-color` | `rgb(238, 34, 51)` | 品牌色、主按钮、选中状态 |
| 主色悬停 | `--wui-primary-color-hover` | `rgb(190, 27, 40)` | 按钮悬停状态 |
| 文字颜色 | `--wui-base-text-color` | `#111` | 主要文字颜色 |
| 禁用文字 | `--wui-base-text-color-disabled` | `#999` | 禁用状态文字 |
| 边框颜色 | `--wui-base-border-color` | `#d9d9d9` | 默认边框 |
| 禁用背景 | `--wui-base-bg-color-disabled` | `#f7f7f7` | 禁用状态背景 |
| 输入框高度 | `--wui-base-input-md-height` | `28px` | 默认输入框高度 |
| 输入框边框色 | `--wui-input-border-color` | `rgba(80, 87, 102, 0.35)` | 输入框边框 |
| 输入框聚焦边框 | `--wui-input-border-color-focus` | `#0091ff` | 输入框聚焦状态 |
| 输入框字号 | `--wui-input-font-size` | `12px` | 输入框文字大小 |
| 按钮高度 | `--wui-button-default-height` | `28px` | 默认按钮高度 |
| 按钮圆角 | `--wui-button-border-radius` | `4px` | 按钮圆角半径 |
| 基础字号 | — | `12px` | 通用文字大小 |
| 成功色 | `--wui-success-color` | `#18b681` | 成功状态 |
| 警告色 | `--wui-warning-color` | `#ffa600` | 警告状态 |
| 危险色 | `--wui-danger-color` | `#ff5735` | 错误/危险状态 |
| 信息色 | `--wui-info-color` | `#588ce9` | 信息提示状态 |

### 3.2 间距系统

| 令牌 | 值 | 用途 |
|-------|-------|-------|
| 基础间距 | 8px | 标准间距单位 |
| 表单项下边距 | 16px | 表单行之间的间距 |
| 卡片内边距 | 16px | 卡片内容内边距 |
| 页面内容内边距 | 24px | 页面级内边距 |
| 弹窗内边距 | 24px | 弹窗内容内边距 |

### 3.3 表单布局断点（DataForm自动）

| 屏幕宽度 | 列数 | 标签宽度 |
|-------------|---------|-------------|
| ≥1920px | 5 cols | 90px |
| ≥1360px | 4 cols | 90px |
| ≥1080px | 3 cols | 90px |
| ≥600px | 2 cols | 90px |
| <600px | 1 col | 90px |

---

## 第4层：图标系统

TinperNext 使用 **UF（用友）图标字体系统**。图标通过 `<Icon type="uf-xxx" />` 或 `<SvgIcon type="xxx" />` 渲染。对于HTML预览，由于字体文件仅限内部使用，我们使用内联SVG替代。

### 4.1 React代码中的图标用法

```jsx
import { Icon } from '@tinper/next-ui';

// Font-based icon (primary method)
<Icon type="uf-search" />
<Icon type="uf-eye" />
<Icon type="uf-3dot-h" />
<Icon type="uf-plus" />

// Custom size and color
<Icon type="uf-close" style={{ fontSize: 16, color: '#999' }} />

// SvgIcon for SVG-based icons (requires manual import of iconfont.js)
import iconfont from '@tinper/next-ui/lib/wui-svgicon/src/iconfont.js';
<SvgIcon type="success" fontFamily={iconfont} />
```

### 4.2 图标类型命名规范

图标遵循 `uf-{name}` 模式，其中：
- `uf-` 是图标库前缀
- 常用后缀：`-o` 表示线框变体，`-h` 表示水平方向
- 示例：`uf-eye` / `uf-eye-o`、`uf-search`、`uf-3dot-h`、`uf-close`

### 4.3 图标到SVG的预览映射

由于UF图标字体仅限内部使用，HTML预览使用内联SVG定义。预览嵌入一个 `<defs>` SVG精灵表，并通过 `<svg><use href="#icon-xxx"/></svg>` 渲染图标。

**常见TinperNext图标类型到SVG路径的映射：**

```
uf-search    → magnifying glass SVG
uf-close     → X mark SVG
uf-eye       → open eye SVG
uf-eye-o     → eye with slash SVG
uf-plus      → plus sign SVG
uf-minus     → minus sign SVG
uf-3dot-h    → horizontal three dots SVG
uf-3dot-v    → vertical three dots SVG
uf-arrow-up  → chevron up SVG
uf-arrow-down→ chevron down SVG
uf-arrow-left→ chevron left SVG
uf-arrow-right→ chevron right SVG
uf-calendar  → calendar SVG
uf-clock     → clock SVG
uf-user      → user/avatar SVG
uf-setting   → gear SVG
uf-delete    → trash can SVG
uf-edit      → pencil SVG
uf-check     → checkmark SVG
uf-info      → info circle SVG
uf-warning   → warning triangle SVG
uf-success   → success checkmark SVG
uf-error     → error X circle SVG
uf-download  → download arrow SVG
uf-upload    → upload arrow SVG
uf-refresh   → refresh arrows SVG
uf-copy      → copy/documents SVG
uf-filter    → filter funnel SVG
uf-sort      → sort arrows SVG
uf-home      → home/house SVG
uf-menu      → hamburger menu SVG
uf-bell      → bell/notification SVG
uf-lock      → padlock SVG
uf-star      → star SVG
uf-star-o    → outlined star SVG
uf-phone     → phone SVG
uf-email     → envelope SVG
uf-link      → link chain SVG
uf-image     → image/picture SVG
uf-file      → file document SVG
uf-folder    → folder SVG
uf-map       → map/location SVG
uf-help      → question circle SVG
```

### 4.4 HTML预览的图标精灵表

每个生成的HTML预览**必须**在 `<body>` 中作为第一个元素包含此SVG精灵表（使用 `style="display:none"` 隐藏）：

```html
<svg xmlns="http://www.w3.org/2000/svg" style="display:none">
  <defs>
    <!-- Actions -->
    <symbol id="icon-search" viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></symbol>
    <symbol id="icon-close" viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></symbol>
    <symbol id="icon-plus" viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></symbol>
    <symbol id="icon-minus" viewBox="0 0 24 24"><path d="M19 13H5v-2h14v2z"/></symbol>
    <symbol id="icon-eye" viewBox="0 0 24 24"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></symbol>
    <symbol id="icon-eye-o" viewBox="0 0 24 24"><path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"/></symbol>
    <symbol id="icon-dot-h" viewBox="0 0 24 24"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></symbol>
    <symbol id="icon-dot-v" viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></symbol>
    <!-- Navigation arrows -->
    <symbol id="icon-chevron-up" viewBox="0 0 24 24"><path d="M12 8l-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z"/></symbol>
    <symbol id="icon-chevron-down" viewBox="0 0 24 24"><path d="M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z"/></symbol>
    <symbol id="icon-chevron-left" viewBox="0 0 24 24"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></symbol>
    <symbol id="icon-chevron-right" viewBox="0 0 24 24"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></symbol>
    <symbol id="icon-double-left" viewBox="0 0 24 24"><path d="M17.59 18L19 16.59 14.42 12 19 7.41 17.59 6l-6 6zm-6 0L13 16.59 8.42 12 13 7.41 11.59 6l-6 6z"/></symbol>
    <symbol id="icon-double-right" viewBox="0 0 24 24"><path d="M5.59 7.41L7 6l6 6-6 6-1.41-1.41L10.17 12zm6 0L13 6l6 6-6 6-1.41-1.41L16.17 12z"/></symbol>
    <!-- Common -->
    <symbol id="icon-calendar" viewBox="0 0 24 24"><path d="M19 3h-1V1h-2v2H8V1H6v2H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V8h14v11zM9 10H7v2h2v-2zm4 0h-2v2h2v-2zm4 0h-2v2h2v-2z"/></symbol>
    <symbol id="icon-clock" viewBox="0 0 24 24"><path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z"/></symbol>
    <symbol id="icon-user" viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></symbol>
    <symbol id="icon-setting" viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 00-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></symbol>
    <symbol id="icon-delete" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></symbol>
    <symbol id="icon-edit" viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></symbol>
    <symbol id="icon-check" viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></symbol>
    <symbol id="icon-info" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></symbol>
    <symbol id="icon-warning" viewBox="0 0 24 24"><path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/></symbol>
    <symbol id="icon-success" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></symbol>
    <symbol id="icon-error" viewBox="0 0 24 24"><path d="M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2zm5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12 17 15.59z"/></symbol>
    <!-- File / Data -->
    <symbol id="icon-download" viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></symbol>
    <symbol id="icon-upload" viewBox="0 0 24 24"><path d="M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z"/></symbol>
    <symbol id="icon-refresh" viewBox="0 0 24 24"><path d="M17.65 6.35A7.958 7.958 0 0012 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0112 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></symbol>
    <symbol id="icon-copy" viewBox="0 0 24 24"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></symbol>
    <symbol id="icon-filter" viewBox="0 0 24 24"><path d="M10 18h4v-2h-4v2zM3 6v2h18V6H3zm3 7h12v-2H6v2z"/></symbol>
    <symbol id="icon-sort" viewBox="0 0 24 24"><path d="M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z"/></symbol>
    <symbol id="icon-home" viewBox="0 0 24 24"><path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></symbol>
    <symbol id="icon-menu" viewBox="0 0 24 24"><path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z"/></symbol>
    <symbol id="icon-bell" viewBox="0 0 24 24"><path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.89 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/></symbol>
    <symbol id="icon-lock" viewBox="0 0 24 24"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1v2z"/></symbol>
    <symbol id="icon-star" viewBox="0 0 24 24"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></symbol>
    <symbol id="icon-star-o" viewBox="0 0 24 24"><path d="M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z"/></symbol>
    <symbol id="icon-phone" viewBox="0 0 24 24"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></symbol>
    <symbol id="icon-email" viewBox="0 0 24 24"><path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></symbol>
    <symbol id="icon-link" viewBox="0 0 24 24"><path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"/></symbol>
    <symbol id="icon-image" viewBox="0 0 24 24"><path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/></symbol>
    <symbol id="icon-file" viewBox="0 0 24 24"><path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></symbol>
    <symbol id="icon-folder" viewBox="0 0 24 24"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></symbol>
    <symbol id="icon-map" viewBox="0 0 24 24"><path d="M20.5 3l-.16.03L15 5.1 9 3 3.36 4.9c-.21.07-.36.25-.36.48V20.5c0 .28.22.5.5.5l.16-.03L9 18.9l6 2.1 5.64-1.9c.21-.07.36-.25.36-.48V3.5c0-.28-.22-.5-.5-.5zM15 19l-6-2.11V5l6 2.11V19z"/></symbol>
    <symbol id="icon-help" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 17h-2v-2h2v2zm2.07-7.75l-.9.92C13.45 12.9 13 13.5 13 15h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H8c0-2.21 1.79-4 4-4s4 1.79 4 4c0 .88-.36 1.68-.93 2.25z"/></symbol>
  </defs>
</svg>
```

### 4.5 预览中的图标渲染

```html
<!-- Render an icon in preview HTML -->
<svg class="wui-icon" width="16" height="16"><use href="#icon-search"/></svg>
<svg class="wui-icon" width="14" height="14"><use href="#icon-close"/></svg>
```

```css
/* Icon styles for preview */
.wui-icon { display: inline-block; fill: currentColor; vertical-align: -0.125em; flex-shrink: 0; }
.wui-icon-sm { width: 12px; height: 12px; }
.wui-icon-md { width: 16px; height: 16px; }
.wui-icon-lg { width: 20px; height: 20px; }
```

### 4.6 图标类型映射函数（用于生成代码）

生成React代码时使用 `<Icon type="uf-xxx" />`。生成HTML预览时转换为 `<svg><use href="#icon-xxx"/></svg>`：

```javascript
// Mapping TinperNext icon type → preview sprite ID
// uf-search → icon-search
// uf-3dot-h → icon-dot-h
// uf-arrow-down → icon-chevron-down
// uf-trash → icon-delete
// uf-pencil → icon-edit
```

---

## 第5层：布局引擎

### 5.1 页面布局模板

```jsx
import { Layout, Row, Col } from '@tinper/next-ui';
import { ProConfigProvider } from 'tne-tinpernextpro-fe';

function PageLayout() {
  return (
    <ProConfigProvider>
      <Layout fillSpace>
        <Layout.Sider width={220}>
          {/* LeftMenu 导航 */}
        </Layout.Sider>
        <Layout>
          <Layout.Content style={{ padding: 24 }}>
            {/* 页面内容 */}
          </Layout.Content>
        </Layout>
      </Layout>
    </ProConfigProvider>
  );
}
```

### 5.2 网格系统（24列）

```jsx
// 带间距的行
<Row gutter={16}>
  <Col span={12}>Half width</Col>
  <Col span={12}>Half width</Col>
</Row>

// 响应式列
<Row gutter={16}>
  <Col xs={24} sm={24} md={12} lg={8} xl={6}>Responsive</Col>
</Row>
```

### 5.3 常用布局模式

**搜索+表格页面（最常见的企页模式）**：
```
┌──────────────────────────────────────────┐
│  SearchForm（折叠，显示1行）             │
│  [查询] [重置]                           │
├──────────────────────────────────────────┤
│  工具栏：[新增] [删除] [导出]            │
├──────────────────────────────────────────┤
│  DataTable（fillSpace）                  │
│  ├ 表头                                  │
│  ├ 行1                                   │
│  ├ 行2                                   │
│  └ 分页                                  │
└──────────────────────────────────────────┘
```

**表单页面模式**：
```
┌──────────────────────────────────────────┐
│  卡片标题                                │
├──────────────────────────────────────────┤
│  DataForm（自动布局）                    │
│  ┌────────┬────────┬────────┐           │
│  │ Field1 │ Field2 │ Field3 │           │
│  ├────────┴────────┴────────┤           │
│  │ Field4（文本域，全宽）    │           │
│  └──────────────────────────┘           │
│  [提交] [取消]                           │
└──────────────────────────────────────────┘
```

---

## 第6层：代码生成器（React + .tsx文件输出）

### 6.1 生成流水线

对于每个用户请求，按照以下精确流水线执行：

```
步骤1：解析意图 → 确定所需组件
步骤2：阅读每个组件的API文档
步骤3：确定布局结构
步骤4：生成完整的JSX/TSX代码
步骤5：添加数据绑定、事件处理、验证
步骤6：生成导入语句
步骤7：将.tsx文件写入 BIP-UI-Kit 工程或更新现有标准模板源码
步骤8：启动 BIP-UI-Kit 真实预览工程并打开对应模板锚点
```

### 6.1.1 文件输出规范

**默认输出到真实预览工程：**

| 文件 | 路径模式 | 内容 |
|------|-------------|---------|
| React组件或模板源码 | `./BIP-UI-Kit/src/{ComponentName}.tsx` 或现有模板文件 | 完整的React + TypeScript组件，复用 Tinper 源码组件 |
| 标准运行样式 | `./BIP-UI-Kit/src/standard-runtime.css` | 仅维护标准页面外壳、布局和必要运行态样式 |
| 预览入口 | `http://127.0.0.1:5173/?preview=design#{template-id}` | BIP-UI-Kit 真实运行态预览 |

只有用户明确要求独立 HTML 时，才可额外输出 `./BIP-UI-Kit/previews/{component-name}-preview.html`。

### 6.1.2 .tsx文件要求

每个生成的 `.tsx` 文件必须：
- 是一个**完整、可运行**的React函数组件
- 在顶部包含**所有必要的导入语句**
- 包含props和state的**TypeScript类型注解**
- 包含**模拟数据**（导入或内联），使组件能立即渲染
- 包含带有 `console.log` 占位符的**事件处理函数**用于API调用
- 导出一个**默认组件**，可被导入和使用
- 在底部以注释形式包含一个**使用示例**

示例 .tsx文件结构：
```tsx
import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Button, Space, Message, Modal, Row, Col } from '@tinper/next-ui';
import { SearchForm, DataTable } from 'tne-tinpernextpro-fe';

// 类型定义
interface RecordType {
  id: string;
  name: string;
  status: string;
  createDate: string;
}

interface ListPageProps {
  onEdit?: (record: RecordType) => void;
}

// 模拟数据
const mockData: RecordType[] = [
  { id: '1', name: '示例数据1', status: '1', createDate: '2024-01-15' },
  { id: '2', name: '示例数据2', status: '0', createDate: '2024-02-20' },
  // ... 至少5行以确保预览真实
];

const ListPage: React.FC<ListPageProps> = ({ onEdit }) => {
  // ... 组件实现
};

export default ListPage;

/*
 * Usage:
 * import ListPage from './ListPage';
 * <ListPage onEdit={(record) => console.log('edit', record)} />
 */
```

### 6.2 代码生成规则

1. **始终使用带hooks的函数组件**（不使用类组件）
2. **使用 `useRef` 管理表单/表格实例**，而非使用state管理命令式API
3. **使用 `useState` 管理数据**，`useEffect` 处理副作用
4. **DataForm** 默认使用 `formLayout="auto"` 实现响应式表单
5. **SearchForm** 默认使用 `defaultCollapsed={true}` 和 `collapsedNumber={1}`
6. **DataTable** 使用 `fillSpace` 实现自动高度填充
7. **Modal** 默认使用 `destroyOnClose={true}`
8. **所有 fieldid 属性**应为测试自动化提供
9. **TypeScript类型**应在适用时导入和使用

### 6.3 代码生成模板

#### 模板：搜索+表格列表页

```jsx
import React, { useRef, useState, useEffect } from 'react';
import { Button, Modal, Space, Message } from '@tinper/next-ui';
import { SearchForm, DataTable } from 'tne-tinpernextpro-fe';

export default function ListPage() {
  const searchRef = useRef();
  const tableRef = useRef();
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({
    current: 1, pageSize: 20, total: 0
  });

  const columns = [
    { title: '序号', dataIndex: 'index', width: 60 },
    // ... 根据用户需求配置
  ];

  const handleSearch = (values, errors, { isReset }) => {
    setLoading(true);
    // 使用values调用API
    setLoading(false);
  };

  return (
    <div style={{ padding: 24, height: '100%' }}>
      <SearchForm
        ref={searchRef}
        formLayout="auto"
        defaultCollapsed={true}
        collapsedNumber={1}
        submitter={{
          onSearch: handleSearch,
          searchConfig: { submitText: '查询', resetText: '重置' }
        }}
      >
        {/* SearchForm.Item 字段 */}
      </SearchForm>

      <div style={{ marginBottom: 16, marginTop: 16 }}>
        <Space>
          <Button type="primary" onClick={handleAdd}>新增</Button>
          <Button onClick={handleDelete}>删除</Button>
        </Space>
      </div>

      <DataTable
        ref={tableRef}
        rowKey="id"
        columns={columns}
        dataSource={data}
        loading={loading}
        fillSpace
        pagination={pagination}
        rowSelection={{
          type: 'checkbox',
          onChange: (keys, rows) => setSelectedRows(rows)
        }}
        onFilterChange={(field, value, condition) => {
          // 处理筛选
        }}
      />
    </div>
  );
}
```

#### 模板：DataForm编辑页

```jsx
import React, { useRef, useEffect } from 'react';
import { Button, Card, Space, Message, Row, Col } from '@tinper/next-ui';
import { DataForm } from 'tne-tinpernextpro-fe';

export default function EditPage({ id, onClose }) {
  const formRef = useRef();
  const isEdit = !!id;

  useEffect(() => {
    if (isEdit) {
      // 获取数据并通过 formRef.current.setFieldsValue(data) 设置
    }
  }, [id]);

  const handleSubmit = async () => {
    try {
      const values = await formRef.current.validateFields();
      // 保存API调用
      Message.success(isEdit ? '编辑成功' : '新增成功');
      onClose?.();
    } catch (errors) {
      Message.error('请检查表单填写');
    }
  };

  return (
    <Card title={isEdit ? '编辑' : '新增'}>
      <DataForm
        ref={formRef}
        formLayout="auto"
        labelWidth={100}
        initialValues={{ status: '1' }}
      >
        {/* DataForm.Item 字段 */}
      </DataForm>
      <div style={{ textAlign: 'right', marginTop: 24 }}>
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" onClick={handleSubmit}>保存</Button>
        </Space>
      </div>
    </Card>
  );
}
```

#### 模板：EditTable（行内编辑）

```jsx
import React, { useRef } from 'react';
import { Button, Space, Message } from '@tinper/next-ui';
import { EditTable } from 'tne-tinpernextpro-fe';

export default function EditTablePage() {
  const tableRef = useRef();

  const columns = [
    {
      title: '名称', dataIndex: 'name', width: 200,
      editType: 'input', editAbled: true, required: true,
      validator: (value, record, data, callback) => {
        callback(value ? undefined : '名称不能为空');
      }
    },
    {
      title: '数量', dataIndex: 'quantity', width: 120,
      editType: 'number', editAbled: true,
      editOptions: { min: 1, max: 9999, precision: 0 }
    },
    {
      title: '状态', dataIndex: 'status', width: 120,
      editType: 'select', editAbled: true,
      editOptions: {
        options: [
          { label: '启用', value: '1' },
          { label: '禁用', value: '0' }
        ]
      }
    }
  ];

  const handleAdd = () => {
    tableRef.current.addRow({
      rowData: [{ id: Date.now(), name: '', quantity: 1, status: '1' }]
    });
  };

  const handleSave = () => {
    tableRef.current.validate({
      callback: (errors) => {
        if (errors && Object.keys(errors).length > 0) {
          Message.error('请检查数据');
          return;
        }
        const allData = tableRef.current.getAllData();
        // 保存API调用
        Message.success('保存成功');
      }
    });
  };

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <Space>
          <Button onClick={handleAdd}>新增行</Button>
          <Button type="primary" onClick={handleSave}>保存</Button>
        </Space>
      </div>
      <EditTable
        ref={tableRef}
        rowKey="id"
        columns={columns}
        dataSource={[]}
        type="inline"
        fillSpace
        operationItems={(record, index, isEdit, innerOps) =>
          isEdit ? innerOps : [
            { key: 'edit', text: '编辑' },
            { key: 'delete', text: '删除' }
          ]
        }
      />
    </div>
  );
}
```

#### 模板：Modal表单

```jsx
import React, { useRef } from 'react';
import { Modal, Button, Message } from '@tinper/next-ui';
import { DataForm } from 'tne-tinpernextpro-fe';

export default function FormModal({ visible, onCancel, record }) {
  const formRef = useRef();

  const handleOk = async () => {
    try {
      const values = await formRef.current.validateFields();
      // 保存API
      Message.success('保存成功');
      onCancel();
    } catch (errors) {
      Message.error('请检查表单');
    }
  };

  return (
    <Modal
      title={record ? '编辑' : '新增'}
      visible={visible}
      width={600}
      destroyOnClose
      onCancel={onCancel}
      onOk={handleOk}
      okText="保存"
      cancelText="取消"
    >
      <DataForm ref={formRef} formLayout="auto" labelWidth={100}>
        {/* DataForm.Item 字段 */}
      </DataForm>
    </Modal>
  );
}
```

### 6.4 字段生成规则

根据用户描述生成 DataForm.Item 或 SearchForm.Item 字段时：

```javascript
// 文本输入（最常见的默认类型）
<DataForm.Item
  label="用户名"
  name="username"
  inputType="input"
  required
  editOptions={{ placeholder: '请输入用户名', maxLength: 50 }}
/>

// 数字输入
<DataForm.Item
  label="数量"
  name="quantity"
  inputType="number"
  required
  editOptions={{ min: 1, max: 9999, precision: 0, placeholder: '请输入数量' }}
/>

// 下拉选择
<DataForm.Item
  label="状态"
  name="status"
  inputType="select"
  required
  editOptions={{
    placeholder: '请选择状态',
    options: [
      { label: '启用', value: '1' },
      { label: '禁用', value: '0' }
    ]
  }}
/>

// 日期选择
<DataForm.Item
  label="创建日期"
  name="createDate"
  inputType="date"
  editOptions={{ placeholder: '请选择日期', format: 'YYYY-MM-DD' }}
/>

// 日期区间
<DataForm.Item
  label="日期区间"
  name="dateRange"
  inputType="rangepicker"
  editOptions={{ placeholder: ['开始日期', '结束日期'] }}
/>

// 文本域（全宽）
<DataForm.Item
  label="备注"
  name="remark"
  inputType="textarea"
  colSpan={24}
  editOptions={{ rows: 3, maxLength: 500, placeholder: '请输入备注' }}
/>

// 单选组
<DataForm.Item
  label="性别"
  name="gender"
  inputType="radiogroup"
  editOptions={{
    options: [
      { label: '男', value: 'male' },
      { label: '女', value: 'female' }
    ]
  }}
/>

// 多选组
<DataForm.Item
  label="权限"
  name="permissions"
  inputType="checkboxgroup"
  editOptions={{
    options: [
      { label: '查看', value: 'view' },
      { label: '编辑', value: 'edit' },
      { label: '删除', value: 'delete' }
    ]
  }}
/>

// 开关
<DataForm.Item
  label="启用"
  name="enabled"
  inputType="switch"
  valuePropName="checked"
/>

// 图片上传
<DataForm.Item
  label="图片"
  name="image"
  inputType="imageupload"
  editOptions={{
    action: '/api/upload',
    maxCount: 1,
    accept: 'image/*'
  }}
/>

// 树选择
<DataForm.Item
  label="所属部门"
  name="deptId"
  inputType="treeselect"
  editOptions={{
    placeholder: '请选择部门',
    treeData: [
      { title: '总公司', value: '0-0', key: '0-0', children: [
        { title: '技术部', value: '0-0-1', key: '0-0-1' }
      ]}
    ]
  }}
/>

// 级联选择
<DataForm.Item
  label="地区"
  name="region"
  inputType="cascader"
  editOptions={{
    placeholder: '请选择地区',
    options: [
      { label: '北京', value: 'beijing', children: [
        { label: '朝阳区', value: 'chaoyang' }
      ]}
    ]
  }}
/>

// SearchForm 带比较逻辑（区间查询）
<SearchForm.Item
  label="金额"
  name="amount"
  inputType="inputNumberGroup"
  compareLogic="between"
  placeholder={['最小值', '最大值']}
/>

// SearchForm 带选择和选中渲染
<SearchForm.Item
  label="状态"
  name="status"
  inputType="select"
  editOptions={{
    options: [
      { label: '全部', value: '' },
      { label: '启用', value: '1' },
      { label: '禁用', value: '0' }
    ]
  }}
  selectedRender={(val, info) => `状态: ${val === '1' ? '启用' : '禁用'}`}
/>
```

### 6.5 表格列生成规则

根据用户描述生成表格列时：

```javascript
const columns = [
  // 文本列
  { title: '名称', dataIndex: 'name', width: 150, fieldType: 'string' },

  // 数字列（带格式化）
  { title: '金额', dataIndex: 'amount', width: 120, fieldType: 'currency',
    currencyConfig: { thousand: true, precision: 2, preSymbol: '¥' } },

  // 日期列
  { title: '创建日期', dataIndex: 'createDate', width: 160, fieldType: 'date',
    dateConfig: { format: 'YYYY-MM-DD' } },

  // 布尔列
  { title: '状态', dataIndex: 'status', width: 100, fieldType: 'bool',
    boolConfig: { trueText: '启用', falseText: '禁用' } },

  // 链接列
  { title: '名称', dataIndex: 'name', width: 150, fieldType: 'link',
    linkConfig: { linkType: '_blank', linkColor: '#0073E1', underline: true } },

  // 选择枚举列
  { title: '类型', dataIndex: 'type', width: 100, fieldType: 'select',
    selectConfig: { options: { '1': '类型A', '2': '类型B' } } },

  // 带排序列
  { title: '数量', dataIndex: 'quantity', width: 100, sorter: true },

  // 带筛选下拉的列
  { title: '状态', dataIndex: 'status', width: 100,
    filterType: 'dropdown', filterDropdownData: [
      { key: '启用', value: '1' }, { key: '禁用', value: '0' }
    ] },

  // 固定列
  { title: '操作', dataIndex: 'action', width: 150, fixed: 'right',
    render: (text, record, index) => (
      <Space>
        <Button type="text" onClick={() => handleEdit(record)}>编辑</Button>
        <Button type="text" danger onClick={() => handleDelete(record)}>删除</Button>
      </Space>
    ) }
];
```

---

## 第7层：预览生成器（真实运行态优先）

默认在 `BIP-UI-Kit` 真实工程中预览。标准页面模板必须像最终业务页面一样加载 Tinper 源码组件、内部二方包样式和 `standard-runtime.css`。独立 HTML 只作为用户明确要求时的附加产物，不能替代标准还原入口。

### 7.1 预览生成协议

1. 生成或修改 React 组件代码并写入 `BIP-UI-Kit/src/` 中的对应源码文件
2. 确认页面由 `StandardWorkbenchShell` 或既有标准模板外壳承载
3. 确认查询区、表格、按钮、标签、树、表单等均复用 Tinper 源码组件
4. 启动 `ynpm run dev:design` 或 `ynpm run preview:design`
5. 打开 `http://127.0.0.1:5173/?preview=design#{template-id}`
6. 对照标准截图检查页面外壳、查询区、标签语义色、表格、分页和左右栏宽度
7. 清楚输出修改文件路径、预览地址和验证结果

### 7.2 独立HTML预览CSS基础（仅显式要求时使用）

以下 CSS 仅用于用户明确要求独立 HTML 的情况。标准页面模板不得把这段作为最终还原样式，必须回到 `BIP-UI-Kit/src/standard-runtime.css` 和源码组件样式。

```css
/* ====== TinperNext Design Tokens ====== */
:root {
  --wui-primary: rgb(238, 34, 51);
  --wui-primary-hover: rgb(190, 27, 40);
  --wui-primary-light: rgba(238, 34, 51, 0.1);
  --wui-text: #111;
  --wui-text-secondary: #505766;
  --wui-text-disabled: #999;
  --wui-text-placeholder: #ccc;
  --wui-border: #d9d9d9;
  --wui-border-input: rgba(80, 87, 102, 0.35);
  --wui-border-hover: rgba(80, 87, 102, 0.8);
  --wui-border-focus: #0091ff;
  --wui-border-light: #f0f0f0;
  --wui-bg: #fff;
  --wui-bg-page: #f0f2f5;
  --wui-bg-disabled: #f7f7f7;
  --wui-bg-hover: #F3F5F9;
  --wui-bg-selected: rgba(238, 34, 51, 0.08);
  --wui-bg-header: #fafafa;
  --wui-success: #18b681;
  --wui-warning: #ffa600;
  --wui-danger: #ff5735;
  --wui-info: #588ce9;
  --wui-dark: #505766;
  --wui-font-size: 12px;
  --wui-font-size-lg: 14px;
  --wui-font-size-xl: 16px;
  --wui-input-height: 28px;
  --wui-btn-height: 28px;
  --wui-table-row-height: 35px;
  --wui-radius: 4px;
  --wui-radius-lg: 8px;
  --wui-shadow: 0 2px 4px rgba(0,0,0,0.16);
  --wui-shadow-modal: 0 0 10px rgba(0,0,0,0.2);
  --wui-transition: 0.2s ease;
}

* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
               "Microsoft YaHei", "Hiragino Sans GB", sans-serif;
  font-size: var(--wui-font-size); color: var(--wui-text);
  background: var(--wui-bg-page); line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}

/* ====== Icon ====== */
.wui-icon { display: inline-block; fill: currentColor; vertical-align: -0.125em; flex-shrink: 0; }
.wui-icon-sm { width: 12px; height: 12px; }
.wui-icon-md { width: 16px; height: 16px; }
.wui-icon-lg { width: 20px; height: 20px; }

/* ====== Button ====== */
.wui-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  height: var(--wui-btn-height); padding: 0 16px; font-size: 12px;
  border-radius: var(--wui-radius); cursor: pointer; white-space: nowrap;
  border: 1px solid var(--wui-border); background: var(--wui-bg);
  color: var(--wui-text-secondary); transition: all var(--wui-transition);
  font-family: inherit; line-height: 1; user-select: none; outline: none;
}
.wui-btn:hover { border-color: var(--wui-border-hover); background: var(--wui-bg-hover); }
.wui-btn:active { transform: scale(0.97); }
.wui-btn-primary { background: var(--wui-primary); border-color: var(--wui-primary); color: #fff; }
.wui-btn-primary:hover { background: var(--wui-primary-hover); border-color: var(--wui-primary-hover); }
.wui-btn-danger { color: var(--wui-danger); border-color: var(--wui-danger); }
.wui-btn-danger:hover { color: #fff; background: var(--wui-danger); }
.wui-btn-text { border-color: transparent; background: transparent; color: #0033cc; }
.wui-btn-text:hover { color: #0066ff; background: transparent; border-color: transparent; }
.wui-btn-sm { height: 26px; padding: 0 12px; font-size: 12px; }
.wui-btn-lg { height: 32px; padding: 0 24px; font-size: 14px; }
.wui-btn:disabled, .wui-btn.disabled { opacity: 0.5; cursor: not-allowed; pointer-events: none; }
.wui-btn-group { display: inline-flex; }
.wui-btn-group .wui-btn { border-radius: 0; margin-left: -1px; }
.wui-btn-group .wui-btn:first-child { border-radius: var(--wui-radius) 0 0 var(--wui-radius); margin-left: 0; }
.wui-btn-group .wui-btn:last-child { border-radius: 0 var(--wui-radius) var(--wui-radius) 0; }

/* ====== Input ====== */
.wui-input, .wui-select-trigger {
  height: var(--wui-input-height); padding: 0 8px; font-size: 12px; font-family: inherit;
  border: 1px solid var(--wui-border-input); border-radius: var(--wui-radius);
  color: var(--wui-text); background: var(--wui-bg); outline: none; width: 100%;
  transition: border-color var(--wui-transition), box-shadow var(--wui-transition);
}
.wui-input:focus { border-color: var(--wui-border-focus); box-shadow: 0 0 0 2px rgba(0,145,255,0.1); }
.wui-input:disabled, .wui-input.disabled { background: var(--wui-bg-disabled); color: var(--wui-text-disabled); cursor: not-allowed; }
.wui-input::placeholder { color: var(--wui-text-placeholder); }
textarea.wui-input { height: auto; padding: 6px 8px; resize: vertical; line-height: 20px; min-height: 56px; }
.wui-input-group { display: flex; align-items: center; }
.wui-input-group .wui-input { border-radius: 0; flex: 1; min-width: 0; }
.wui-input-group .wui-input:first-child { border-radius: var(--wui-radius) 0 0 var(--wui-radius); }
.wui-input-group .wui-input:last-child { border-radius: 0 var(--wui-radius) var(--wui-radius) 0; }
.wui-input-group-sep { padding: 0 8px; color: var(--wui-text-disabled); flex-shrink: 0; }

/* ====== Select (custom dropdown) ====== */
.wui-select { position: relative; display: inline-block; width: 100%; }
.wui-select-trigger {
  display: flex; align-items: center; justify-content: space-between; cursor: pointer; gap: 4px;
  padding-right: 28px; position: relative;
}
.wui-select-trigger::after {
  content: ''; position: absolute; right: 8px; top: 50%; transform: translateY(-50%);
  width: 0; height: 0; border-left: 4px solid transparent; border-right: 4px solid transparent;
  border-top: 5px solid var(--wui-text-secondary); transition: transform var(--wui-transition);
}
.wui-select.open .wui-select-trigger::after { transform: translateY(-50%) rotate(180deg); }
.wui-select-trigger .placeholder { color: var(--wui-text-placeholder); }
.wui-select-dropdown {
  position: absolute; top: 100%; left: 0; right: 0; z-index: 100;
  background: var(--wui-bg); border: 1px solid var(--wui-border); border-radius: var(--wui-radius);
  box-shadow: var(--wui-shadow); margin-top: 4px; display: none; max-height: 256px;
  overflow-y: auto; min-width: 100%;
}
.wui-select.open .wui-select-dropdown { display: block; }
.wui-select-option {
  padding: 5px 12px; cursor: pointer; font-size: 12px; transition: background var(--wui-transition);
}
.wui-select-option:hover { background: var(--wui-bg-hover); }
.wui-select-option.selected { background: var(--wui-bg-selected); color: var(--wui-primary); font-weight: 500; }
.wui-select-search { padding: 4px 8px; border-bottom: 1px solid var(--wui-border-light); position: sticky; top: 0; background: var(--wui-bg); }
.wui-select-search input { width: 100%; height: 26px; border: 1px solid var(--wui-border-input); border-radius: var(--wui-radius); padding: 0 6px; font-size: 12px; outline: none; }
.wui-select-tags { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px 4px; align-items: center; }
.wui-select-tag { display: inline-flex; align-items: center; gap: 2px; padding: 1px 6px; background: var(--wui-bg-hover); border-radius: 2px; font-size: 12px; }
.wui-select-tag .wui-icon { cursor: pointer; color: var(--wui-text-disabled); }
.wui-select-tag .wui-icon:hover { color: var(--wui-text); }

/* ====== Table ====== */
.wui-table-wrap { border: 1px solid var(--wui-border); border-radius: var(--wui-radius); overflow: hidden; background: var(--wui-bg); flex: 1; display: flex; flex-direction: column; }
.wui-table-scroll { overflow: auto; flex: 1; }
.wui-table { width: 100%; border-collapse: collapse; font-size: 12px; table-layout: fixed; }
.wui-table th {
  background: var(--wui-bg-header); border-bottom: 1px solid var(--wui-border);
  padding: 8px 12px; text-align: left; font-weight: 500; color: var(--wui-text-secondary);
  height: var(--wui-table-row-height); white-space: nowrap; position: sticky; top: 0; z-index: 1;
}
.wui-table td {
  padding: 8px 12px; border-bottom: 1px solid var(--wui-border-light);
  height: var(--wui-table-row-height); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wui-table tr:hover td { background: var(--wui-bg-hover); }
.wui-table tr.selected td { background: var(--wui-bg-selected); }
.wui-table th.sortable { cursor: pointer; user-select: none; }
.wui-table th.sortable:hover { background: #f0f0f0; }
.wui-table th .sort-icon { display: inline-block; margin-left: 4px; color: var(--wui-text-disabled); }
.wui-table th.sorted .sort-icon { color: var(--wui-primary); }
.wui-table .checkbox-cell { width: 40px; text-align: center; }
.wui-checkbox { width: 14px; height: 14px; cursor: pointer; accent-color: var(--wui-primary); }
.wui-table-pagination { display: flex; align-items: center; justify-content: flex-end; padding: 8px 16px; gap: 8px; border-top: 1px solid var(--wui-border-light); font-size: 12px; color: var(--wui-text-secondary); }
.wui-table-pagination button { height: 26px; padding: 0 8px; border: 1px solid var(--wui-border); background: var(--wui-bg); border-radius: var(--wui-radius); cursor: pointer; font-size: 12px; color: var(--wui-text-secondary); display: inline-flex; align-items: center; gap: 2px; }
.wui-table-pagination button:hover { border-color: var(--wui-primary); color: var(--wui-primary); }
.wui-table-pagination button:disabled { opacity: 0.4; cursor: not-allowed; }
.wui-table-pagination button.active { background: var(--wui-primary); border-color: var(--wui-primary); color: #fff; }
.wui-table-pagination select { height: 26px; border: 1px solid var(--wui-border); border-radius: var(--wui-radius); padding: 0 4px; font-size: 12px; }
.wui-table-pagination .page-jump { width: 40px; text-align: center; height: 26px; border: 1px solid var(--wui-border-input); border-radius: var(--wui-radius); padding: 0 4px; font-size: 12px; outline: none; }

/* ====== Modal / Drawer ====== */
.wui-modal-mask {
  position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 1000;
  display: none; align-items: center; justify-content: center;
}
.wui-modal-mask.show { display: flex; }
.wui-modal {
  background: var(--wui-bg); border-radius: var(--wui-radius); box-shadow: var(--wui-shadow-modal);
  min-width: 420px; max-width: 90vw; max-height: 85vh; display: flex; flex-direction: column; animation: modalIn 0.2s ease;
}
@keyframes modalIn { from { opacity: 0; transform: scale(0.95) translateY(-10px); } to { opacity: 1; transform: scale(1) translateY(0); } }
.wui-modal-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 16px 24px; border-bottom: 1px solid var(--wui-border-light);
  font-size: var(--wui-font-size-lg); font-weight: 600;
}
.wui-modal-close { cursor: pointer; padding: 4px; color: var(--wui-text-secondary); background: none; border: none; display: flex; }
.wui-modal-close:hover { color: var(--wui-text); }
.wui-modal-body { padding: 24px; overflow-y: auto; flex: 1; }
.wui-modal-footer { padding: 12px 24px; border-top: 1px solid var(--wui-border-light); display: flex; justify-content: flex-end; gap: 8px; }

/* ====== Tabs ====== */
.wui-tabs { display: flex; flex-direction: column; }
.wui-tabs-nav { display: flex; border-bottom: 1px solid var(--wui-border); gap: 0; }
.wui-tab-item {
  padding: 8px 16px; cursor: pointer; font-size: 14px; color: var(--wui-text-secondary);
  border-bottom: 2px solid transparent; transition: all var(--wui-transition); margin-bottom: -1px;
  white-space: nowrap; background: none; border-top: none; border-left: none; border-right: none; font-family: inherit;
}
.wui-tab-item:hover { color: var(--wui-primary); }
.wui-tab-item.active { color: var(--wui-primary); border-bottom-color: var(--wui-primary); font-weight: 500; }
.wui-tab-panel { display: none; padding: 16px 0; }
.wui-tab-panel.active { display: block; }

/* ====== Form Layout ====== */
.wui-form-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 0 16px; }
.wui-form-item { display: flex; align-items: flex-start; margin-bottom: 16px; min-width: 0; }
.wui-form-label { flex-shrink: 0; width: 90px; line-height: var(--wui-input-height); color: var(--wui-text-secondary); text-align: right; padding-right: 8px; }
.wui-form-label.required::before { content: '*'; color: var(--wui-danger); margin-right: 4px; }
.wui-form-control { flex: 1; min-width: 0; position: relative; }
.wui-form-error { color: var(--wui-danger); font-size: 12px; margin-top: 4px; display: none; }
.wui-form-item.has-error .wui-input { border-color: var(--wui-danger); }
.wui-form-item.has-error .wui-form-error { display: block; }
.wui-form-full { grid-column: 1 / -1; }

/* ====== DatePicker ====== */
.wui-datepicker { position: relative; }
.wui-datepicker-input { cursor: pointer; padding-right: 30px; }
.wui-datepicker-icon { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); pointer-events: none; color: var(--wui-text-secondary); }
.wui-datepicker-panel {
  position: absolute; top: 100%; left: 0; z-index: 100; margin-top: 4px;
  background: var(--wui-bg); border: 1px solid var(--wui-border); border-radius: var(--wui-radius);
  box-shadow: var(--wui-shadow); padding: 12px; display: none; width: 280px;
}
.wui-datepicker.open .wui-datepicker-panel { display: block; }
.wui-datepicker-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.wui-datepicker-header button { background: none; border: none; cursor: pointer; padding: 4px; color: var(--wui-text-secondary); display: flex; }
.wui-datepicker-header button:hover { color: var(--wui-primary); }
.wui-datepicker-month { font-size: 14px; font-weight: 500; }
.wui-datepicker-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; text-align: center; }
.wui-datepicker-day-header { font-size: 11px; color: var(--wui-text-disabled); padding: 4px 0; }
.wui-datepicker-day {
  height: 28px; display: flex; align-items: center; justify-content: center;
  cursor: pointer; border-radius: var(--wui-radius); font-size: 12px; transition: all var(--wui-transition);
}
.wui-datepicker-day:hover { background: var(--wui-bg-hover); }
.wui-datepicker-day.selected { background: var(--wui-primary); color: #fff; }
.wui-datepicker-day.today { border: 1px solid var(--wui-primary); }
.wui-datepicker-day.other-month { color: var(--wui-text-disabled); cursor: default; }
.wui-datepicker-day.other-month:hover { background: transparent; }

/* ====== Cascader ====== */
.wui-cascader { position: relative; }
.wui-cascader-input { cursor: pointer; padding-right: 30px; }
.wui-cascader-panel {
  position: absolute; top: 100%; left: 0; z-index: 100; margin-top: 4px;
  background: var(--wui-bg); border: 1px solid var(--wui-border); border-radius: var(--wui-radius);
  box-shadow: var(--wui-shadow); display: none; white-space: nowrap;
}
.wui-cascader.open .wui-cascader-panel { display: flex; }
.wui-cascader-column {
  min-width: 140px; max-height: 204px; overflow-y: auto; border-right: 1px solid var(--wui-border-light);
}
.wui-cascader-column:last-child { border-right: none; }
.wui-cascader-option {
  display: flex; align-items: center; justify-content: space-between;
  padding: 6px 12px; cursor: pointer; font-size: 12px; transition: background var(--wui-transition);
}
.wui-cascader-option:hover { background: var(--wui-bg-hover); }
.wui-cascader-option.selected { color: var(--wui-primary); background: var(--wui-bg-selected); }
.wui-cascader-option .arrow { color: var(--wui-text-disabled); font-size: 10px; }

/* ====== Tree ====== */
.wui-tree { list-style: none; padding: 0; }
.wui-tree-node { user-select: none; }
.wui-tree-node-content { display: flex; align-items: center; gap: 4px; padding: 4px 8px; cursor: pointer; border-radius: var(--wui-radius); }
.wui-tree-node-content:hover { background: var(--wui-bg-hover); }
.wui-tree-switcher { width: 16px; height: 16px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; transition: transform var(--wui-transition); }
.wui-tree-switcher.expanded { transform: rotate(90deg); }
.wui-tree-children { padding-left: 20px; display: none; }
.wui-tree-children.expanded { display: block; }

/* ====== Card ====== */
.wui-card { background: var(--wui-bg); border-radius: var(--wui-radius); border: 1px solid var(--wui-border); }
.wui-card-header { padding: 16px 24px; border-bottom: 1px solid var(--wui-border-light); font-size: var(--wui-font-size-lg); font-weight: 600; display: flex; align-items: center; justify-content: space-between; }
.wui-card-body { padding: 24px; }

/* ====== Tag / Badge ====== */
.wui-tag { display: inline-block; padding: 2px 8px; font-size: 12px; border-radius: var(--wui-radius); border: 1px solid var(--wui-border); background: #fafafa; color: var(--wui-text-secondary); }
.wui-tag-success { border-color: var(--wui-success); color: var(--wui-success); background: rgba(24,182,129,0.1); }
.wui-tag-warning { border-color: var(--wui-warning); color: var(--wui-warning); background: rgba(255,166,0,0.1); }
.wui-tag-danger { border-color: var(--wui-danger); color: var(--wui-danger); background: rgba(255,87,53,0.1); }
.wui-tag-info { border-color: var(--wui-info); color: var(--wui-info); background: rgba(88,140,233,0.1); }

/* ====== Alert ====== */
.wui-alert { padding: 8px 16px; border-radius: var(--wui-radius); display: flex; align-items: flex-start; gap: 8px; font-size: 12px; margin-bottom: 16px; }
.wui-alert-info { background: rgba(88,140,233,0.1); border: 1px solid rgba(88,140,233,0.3); color: #3d6bc0; }
.wui-alert-success { background: rgba(24,182,129,0.1); border: 1px solid rgba(24,182,129,0.3); color: #139167; }
.wui-alert-warning { background: rgba(255,166,0,0.1); border: 1px solid rgba(255,166,0,0.3); color: #cc8400; }
.wui-alert-error { background: rgba(255,87,53,0.1); border: 1px solid rgba(255,87,53,0.3); color: #cc452a; }

/* ====== Notification / Message toast ====== */
.wui-toast-container { position: fixed; top: 24px; right: 24px; z-index: 2000; display: flex; flex-direction: column; gap: 8px; }
.wui-toast {
  display: flex; align-items: flex-start; gap: 8px; padding: 10px 16px;
  background: var(--wui-bg); border-radius: var(--wui-radius); box-shadow: var(--wui-shadow-modal);
  min-width: 280px; max-width: 420px; animation: toastIn 0.3s ease; font-size: 12px;
}
@keyframes toastIn { from { opacity: 0; transform: translateX(100%); } to { opacity: 1; transform: translateX(0); } }
.wui-toast.removing { animation: toastOut 0.2s ease forwards; }
@keyframes toastOut { to { opacity: 0; transform: translateX(100%); } }
.wui-toast-icon { flex-shrink: 0; margin-top: 1px; }
.wui-toast-success .wui-toast-icon { color: var(--wui-success); }
.wui-toast-error .wui-toast-icon { color: var(--wui-danger); }
.wui-toast-warning .wui-toast-icon { color: var(--wui-warning); }
.wui-toast-info .wui-toast-icon { color: var(--wui-info); }
.wui-toast-close { margin-left: auto; cursor: pointer; color: var(--wui-text-disabled); background: none; border: none; padding: 2px; }
.wui-toast-close:hover { color: var(--wui-text); }

/* ====== SearchForm ====== */
.wui-search-area { background: var(--wui-bg); border-radius: var(--wui-radius); }
.wui-search-form { padding: 16px 16px 0; }
.wui-search-actions { padding: 8px 16px 16px; display: flex; gap: 8px; align-items: center; }
.wui-search-collapse-btn { color: #0033cc; cursor: pointer; background: none; border: none; font-size: 12px; display: flex; align-items: center; gap: 4px; font-family: inherit; padding: 0; }
.wui-search-collapse-btn:hover { color: #0066ff; }
.wui-search-hidden { display: none; }
.wui-search-row { display: flex; flex-wrap: wrap; gap: 0 16px; margin-bottom: 16px; }

/* ====== Steps ====== */
.wui-steps { display: flex; align-items: flex-start; }
.wui-step { flex: 1; display: flex; align-items: center; gap: 8px; position: relative; }
.wui-step:not(:last-child)::after { content: ''; flex: 1; height: 1px; background: var(--wui-border); margin: 0 8px; }
.wui-step-number { width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 12px; border: 1px solid var(--wui-border); background: var(--wui-bg); color: var(--wui-text-secondary); flex-shrink: 0; }
.wui-step.active .wui-step-number { background: var(--wui-primary); border-color: var(--wui-primary); color: #fff; }
.wui-step.done .wui-step-number { background: var(--wui-success); border-color: var(--wui-success); color: #fff; }
.wui-step-content { font-size: 12px; }
.wui-step-title { font-weight: 500; }
.wui-step-desc { color: var(--wui-text-disabled); font-size: 12px; }

/* ====== Page Layout ====== */
.wui-page { height: 100vh; display: flex; flex-direction: column; }
.wui-page-header { background: var(--wui-bg); padding: 0 24px; height: 48px; display: flex; align-items: center; border-bottom: 1px solid var(--wui-border-light); }
.wui-page-content { flex: 1; padding: 0; display: flex; flex-direction: column; overflow: hidden; }
.wui-page-inner { padding: 24px; flex: 1; display: flex; flex-direction: column; overflow: hidden; gap: 16px; }
.wui-toolbar { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; }
.wui-toolbar-left, .wui-toolbar-right { display: flex; gap: 8px; align-items: center; }
.wui-table-area { flex: 1; overflow: hidden; display: flex; flex-direction: column; }

/* ====== Spin / Loading ====== */
.wui-spin-overlay { display: none; position: absolute; inset: 0; background: rgba(255,255,255,0.6); z-index: 10; align-items: center; justify-content: center; }
.wui-spin-overlay.show { display: flex; }
.wui-spin { width: 28px; height: 28px; border: 3px solid var(--wui-border-light); border-top-color: var(--wui-primary); border-radius: 50%; animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* ====== Empty ====== */
.wui-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 48px; color: var(--wui-text-disabled); gap: 8px; }
.wui-empty-icon { font-size: 48px; opacity: 0.4; }

/* ====== Divider ====== */
.wui-divider { border: none; border-top: 1px solid var(--wui-border-light); margin: 16px 0; }

/* ====== Space ====== */
.wui-space { display: inline-flex; gap: 8px; align-items: center; }
.wui-space-vertical { flex-direction: column; }

/* ====== Skeleton ====== */
.wui-skeleton { background: linear-gradient(90deg, #f0f0f0 25%, #e0e0e0 50%, #f0f0f0 75%); background-size: 200% 100%; animation: skeleton-loading 1.5s infinite; border-radius: var(--wui-radius); }
@keyframes skeleton-loading { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

/* ====== Dropdown ====== */
.wui-dropdown { position: relative; display: inline-block; }
.wui-dropdown-menu {
  position: absolute; top: 100%; left: 0; z-index: 200; min-width: 120px;
  background: var(--wui-bg); border: 1px solid var(--wui-border); border-radius: var(--wui-radius);
  box-shadow: var(--wui-shadow); padding: 4px 0; display: none;
}
.wui-dropdown.open .wui-dropdown-menu { display: block; }
.wui-dropdown-item { padding: 6px 12px; cursor: pointer; font-size: 12px; display: flex; align-items: center; gap: 8px; }
.wui-dropdown-item:hover { background: var(--wui-bg-hover); }
.wui-dropdown-item.danger { color: var(--wui-danger); }

/* ====== Popconfirm ====== */
.wui-popconfirm { position: relative; display: inline-block; }
.wui-popconfirm-bubble {
  position: absolute; top: 100%; left: 50%; transform: translateX(-50%); margin-top: 4px; z-index: 300;
  background: var(--wui-bg); border-radius: var(--wui-radius); box-shadow: var(--wui-shadow-modal);
  padding: 12px 16px; min-width: 200px; display: none; font-size: 12px;
}
.wui-popconfirm.open .wui-popconfirm-bubble { display: block; }
.wui-popconfirm-text { margin-bottom: 8px; }
.wui-popconfirm-actions { display: flex; gap: 8px; justify-content: flex-end; }

/* ====== Tooltip ====== */
.wui-tooltip { position: relative; display: inline-block; }
.wui-tooltip-content {
  position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); margin-bottom: 4px; z-index: 400;
  background: var(--wui-dark); color: #fff; padding: 4px 8px; border-radius: var(--wui-radius);
  font-size: 12px; white-space: nowrap; display: none; pointer-events: none;
}
.wui-tooltip:hover .wui-tooltip-content { display: block; }

/* ====== Utility ====== */
.wui-text-center { text-align: center; }
.wui-text-right { text-align: right; }
.wui-mt-md { margin-top: 16px; }
.wui-mb-md { margin-bottom: 16px; }
.wui-flex { display: flex; }
.wui-flex-between { display: flex; align-items: center; justify-content: space-between; }
```

### 7.3 交互式JavaScript模块

每个预览HTML**必须**包含此完整的JS框架。仅省略未在预览中使用的组件对应的模块。

```javascript
// ====== TinperNext Preview Interactive Framework ======

// ----- Utility -----
function $(sel, ctx) { return (ctx||document).querySelector(sel); }
function $$(sel, ctx) { return Array.from((ctx||document).querySelectorAll(sel)); }
function on(el, evt, fn) { el.addEventListener(evt, fn); }
function delegate(parent, sel, evt, fn) {
  on(parent, evt, function(e) { const t = e.target.closest(sel); if (t && parent.contains(t)) fn.call(t, e); });
}

// ----- Icon helper -----
function icon(name, size) {
  return '<svg class="wui-icon wui-icon-'+(size||'md')+'" width="'+(size==='sm'?12:size==='lg'?20:16)+'" height="'+(size==='sm'?12:size==='lg'?20:16)+'"><use href="#icon-'+name+'"/></svg>';
}

// ====== Select Component ======
function initSelect(container) {
  delegate(container || document, '.wui-select-trigger', 'click', function(e) {
    e.stopPropagation();
    const select = this.closest('.wui-select');
    const wasOpen = select.classList.contains('open');
    $$('.wui-select.open').forEach(s => s.classList.remove('open'));
    if (!wasOpen) select.classList.add('open');
  });
  delegate(container || document, '.wui-select-option', 'click', function() {
    const select = this.closest('.wui-select');
    const trigger = $('.wui-select-trigger', select);
    const isMultiple = select.classList.contains('multiple');
    const value = this.dataset.value;
    const label = this.textContent;

    if (isMultiple) {
      this.classList.toggle('selected');
      updateMultiSelectTags(select);
    } else {
      $$('.wui-select-option', select).forEach(o => o.classList.remove('selected'));
      this.classList.add('selected');
      trigger.innerHTML = label;
      trigger.classList.remove('placeholder');
    }
    select.classList.remove('open');
    // Fire change event
    const evt = new CustomEvent('select-change', { detail: { value, label, select } });
    select.dispatchEvent(evt);
  });
  // Search filter
  delegate(container || document, '.wui-select-search input', 'input', function() {
    const keyword = this.value.toLowerCase();
    const options = $$('.wui-select-option', this.closest('.wui-select'));
    options.forEach(opt => {
      opt.style.display = opt.textContent.toLowerCase().includes(keyword) ? '' : 'none';
    });
  });
}

function updateMultiSelectTags(select) {
  const trigger = $('.wui-select-trigger', select);
  const selected = $$('.wui-select-option.selected', select);
  if (selected.length === 0) {
    trigger.innerHTML = '<span class="placeholder">请选择</span>';
  } else {
    trigger.innerHTML = selected.map(s =>
      '<span class="wui-select-tag">'+s.textContent+
      '<svg class="wui-icon wui-icon-sm" width="12" height="12" data-value="'+s.dataset.value+'"><use href="#icon-close"/></svg></span>'
    ).join('');
  }
}

// Close selects on outside click
on(document, 'click', function() {
  $$('.wui-select.open').forEach(s => s.classList.remove('open'));
});

// ====== Modal Component ======
function initModal() {
  // Open modal
  delegate(document, '[data-modal]', 'click', function() {
    const id = this.dataset.modal;
    $('#'+id).classList.add('show');
  });
  // Close modal
  delegate(document, '.wui-modal-close, .wui-modal-mask', 'click', function(e) {
    if (e.target === this || this.classList.contains('wui-modal-close')) {
      const modal = this.closest('.wui-modal-mask');
      if (modal) modal.classList.remove('show');
    }
  });
  // ESC key
  on(document, 'keydown', function(e) {
    if (e.key === 'Escape') {
      $$('.wui-modal-mask.show').forEach(m => m.classList.remove('show'));
    }
  });
  // Stop propagation on modal body
  delegate(document, '.wui-modal', 'click', function(e) {
    e.stopPropagation();
  });
}

// ====== Tabs Component ======
function initTabs() {
  delegate(document, '.wui-tab-item', 'click', function() {
    const tabs = this.closest('.wui-tabs');
    const index = $$('.wui-tab-item', tabs).indexOf(this);
    $$('.wui-tab-item', tabs).forEach(t => t.classList.remove('active'));
    $$('.wui-tab-panel', tabs).forEach(p => p.classList.remove('active'));
    this.classList.add('active');
    const panels = $$('.wui-tab-panel', tabs);
    if (panels[index]) panels[index].classList.add('active');
  });
}

// ====== DatePicker Component ======
function initDatePicker() {
  const months = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'];
  const weekDays = ['日','一','二','三','四','五','六'];

  function renderCalendar(panel, year, month) {
    const header = $('.wui-datepicker-month', panel);
    const grid = $('.wui-datepicker-grid', panel);
    const current = $('.wui-datepicker-input', panel.closest('.wui-datepicker'));
    const selectedVal = current ? current.dataset.value : '';

    header.textContent = year + '年 ' + months[month];

    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = new Date();
    let html = weekDays.map(d => '<div class="wui-datepicker-day-header">'+d+'</div>').join('');

    for (let i = 0; i < firstDay; i++) {
      html += '<div class="wui-datepicker-day other-month"></div>';
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = year+'-'+String(month+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
      let cls = 'wui-datepicker-day';
      if (dateStr === selectedVal) cls += ' selected';
      if (year === today.getFullYear() && month === today.getMonth() && d === today.getDate()) cls += ' today';
      html += '<div class="'+cls+'" data-date="'+dateStr+'">'+d+'</div>';
    }
    grid.innerHTML = html;
  }

  // Init each datepicker
  $$('.wui-datepicker').forEach(dp => {
    const input = $('.wui-datepicker-input', dp);
    const panel = $('.wui-datepicker-panel', dp);
    const today = new Date();
    let viewYear = today.getFullYear();
    let viewMonth = today.getMonth();

    renderCalendar(panel, viewYear, viewMonth);

    // Open
    on(input, 'click', function(e) {
      e.stopPropagation();
      $$('.wui-datepicker.open').forEach(d => { if (d !== dp) d.classList.remove('open'); });
      dp.classList.toggle('open');
      if (dp.classList.contains('open')) {
        const sel = input.dataset.value;
        if (sel) { viewYear = parseInt(sel.substring(0,4)); viewMonth = parseInt(sel.substring(5,7))-1; }
        renderCalendar(panel, viewYear, viewMonth);
      }
    });

    // Navigation
    on($('.wui-datepicker-prev', panel), 'click', function(e) {
      e.stopPropagation();
      viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; }
      renderCalendar(panel, viewYear, viewMonth);
    });
    on($('.wui-datepicker-next', panel), 'click', function(e) {
      e.stopPropagation();
      viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; }
      renderCalendar(panel, viewYear, viewMonth);
    });

    // Select day
    delegate(panel, '.wui-datepicker-day:not(.other-month)', 'click', function() {
      const dateStr = this.dataset.date;
      input.value = dateStr;
      input.dataset.value = dateStr;
      input.classList.remove('placeholder');
      dp.classList.remove('open');
    });
  });

  // Close on outside click
  on(document, 'click', function() {
    $$('.wui-datepicker.open').forEach(d => d.classList.remove('open'));
  });
}

// ====== Cascader Component ======
function initCascader() {
  $$('.wui-cascader').forEach(cas => {
    const input = $('.wui-cascader-input', cas);
    const panel = $('.wui-cascader-panel', cas);

    on(input, 'click', function(e) {
      e.stopPropagation();
      $$('.wui-cascader.open').forEach(c => { if (c !== cas) c.classList.remove('open'); });
      cas.classList.toggle('open');
    });

    delegate(panel, '.wui-cascader-option', 'click', function() {
      const col = this.closest('.wui-cascader-column');
      const colIndex = $$('.wui-cascader-column', panel).indexOf(col);
      const children = JSON.parse(this.dataset.children || '[]');

      // Mark selected in this column
      $$('.wui-cascader-option', col).forEach(o => o.classList.remove('selected'));
      this.classList.add('selected');

      // Remove subsequent columns
      const cols = $$('.wui-cascader-column', panel);
      for (let i = cols.length - 1; i > colIndex; i--) cols[i].remove();

      // Build selected path
      const path = [];
      $$('.wui-cascader-column', panel).forEach(c => {
        const sel = $('.wui-cascader-option.selected', c);
        if (sel) path.push(sel.textContent.replace(/\s+/g,'').replace('›','').trim());
      });

      if (children.length > 0) {
        // Create next column
        const newCol = document.createElement('div');
        newCol.className = 'wui-cascader-column';
        newCol.innerHTML = children.map(c =>
          '<div class="wui-cascader-option" data-children=\''+JSON.stringify(c.children||[])+'\' data-value="'+c.value+'">'+c.label+(c.children&&c.children.length?' <span class="arrow">›</span>':'')+'</div>'
        ).join('');
        panel.appendChild(newCol);
      } else {
        input.value = path.join(' / ');
        input.classList.remove('placeholder');
        cas.classList.remove('open');
      }
    });
  });

  on(document, 'click', function() {
    $$('.wui-cascader.open').forEach(c => c.classList.remove('open'));
  });
}

// ====== Table Selection & Sort ======
function initTable() {
  // Row selection (checkbox)
  delegate(document, '.wui-table .checkbox-cell input[type="checkbox"]', 'change', function() {
    const row = this.closest('tr');
    if (this.classList.contains('select-all')) {
      const table = this.closest('table');
      const checked = this.checked;
      $$('tbody .checkbox-cell input[type="checkbox"]', table).forEach(cb => {
        cb.checked = checked;
        cb.closest('tr').classList.toggle('selected', checked);
      });
    } else {
      row.classList.toggle('selected', this.checked);
      // Update select-all state
      const table = this.closest('table');
      const allCbs = $$('tbody .checkbox-cell input[type="checkbox"]', table);
      const selectAll = $('.select-all', table);
      if (selectAll) selectAll.checked = allCbs.every(cb => cb.checked);
    }
  });

  // Sort
  delegate(document, '.wui-table th.sortable', 'click', function() {
    const th = this;
    const table = th.closest('table');
    const colIndex = $$('th', table.closest('.wui-table-wrap').querySelector('thead tr')).indexOf(th);
    const tbody = table.querySelector('tbody');
    const rows = $$('tr', tbody);

    // Toggle sort direction
    const currentDir = th.dataset.sort || '';
    const newDir = currentDir === 'asc' ? 'desc' : 'asc';

    // Clear other sorts
    $$('th.sortable', table).forEach(h => { h.dataset.sort = ''; h.classList.remove('sorted'); });
    th.dataset.sort = newDir;
    th.classList.add('sorted');

    // Sort rows
    const sorted = rows.sort((a, b) => {
      const aVal = ($('td', a)[colIndex]?.textContent || '').trim();
      const bVal = ($('td', b)[colIndex]?.textContent || '').trim();
      const aNum = parseFloat(aVal.replace(/[^0-9.-]/g,''));
      const bNum = parseFloat(bVal.replace(/[^0-9.-]/g,''));
      if (!isNaN(aNum) && !isNaN(bNum)) {
        return newDir === 'asc' ? aNum - bNum : bNum - aNum;
      }
      return newDir === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
    });
    sorted.forEach(r => tbody.appendChild(r));
  });
}

// ====== Pagination ======
function initPagination() {
  delegate(document, '.wui-table-pagination button:not(.active):not([disabled])', 'click', function() {
    const pag = this.closest('.wui-table-pagination');
    const pageBtns = $$('button.page-num', pag);
    const current = $('button.active', pag);

    let target;
    if (this.classList.contains('prev-page')) {
      target = current ? current.previousElementSibling : pageBtns[0];
    } else if (this.classList.contains('next-page')) {
      target = current ? current.nextElementSibling : pageBtns[pageBtns.length-1];
    } else if (this.classList.contains('page-num')) {
      target = this;
    }

    if (target && target.classList.contains('page-num')) {
      pageBtns.forEach(b => b.classList.remove('active'));
      target.classList.add('active');
      updatePaginationState(pag);
    }
  });

  // Page jump
  delegate(document, '.wui-table-pagination .page-jump', 'keydown', function(e) {
    if (e.key === 'Enter') {
      const pag = this.closest('.wui-table-pagination');
      const page = parseInt(this.value);
      const pageBtns = $$('button.page-num', pag);
      if (page >= 1 && page <= pageBtns.length) {
        pageBtns.forEach(b => b.classList.remove('active'));
        pageBtns[page-1].classList.add('active');
        updatePaginationState(pag);
      }
    }
  });
}

function updatePaginationState(pag) {
  const pageBtns = $$('button.page-num', pag);
  const current = $('button.active', pag);
  const idx = pageBtns.indexOf(current);
  $('.prev-page', pag).disabled = idx <= 0;
  $('.next-page', pag).disabled = idx >= pageBtns.length - 1;
}

// ====== Toast / Notification ======
function showToast(type, message, duration) {
  duration = duration || 3000;
  let container = $('.wui-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'wui-toast-container';
    document.body.appendChild(container);
  }

  const iconMap = { success: 'icon-success', error: 'icon-error', warning: 'icon-warning', info: 'icon-info' };
  const iconName = iconMap[type] || 'icon-info';

  const toast = document.createElement('div');
  toast.className = 'wui-toast wui-toast-'+type;
  toast.innerHTML = '<span class="wui-toast-icon">'+icon(iconName.replace('icon-',''))+'</span>'+
    '<span>'+message+'</span>'+
    '<button class="wui-toast-close">'+icon('close','sm')+'</button>';
  container.appendChild(toast);

  var timer = setTimeout(function() { removeToast(toast); }, duration);

  on($('.wui-toast-close', toast), 'click', function() { clearTimeout(timer); removeToast(toast); });

  function removeToast(t) {
    t.classList.add('removing');
    setTimeout(function() { if (t.parentNode) t.parentNode.removeChild(t); }, 200);
  }
}

// ====== Form Validation ======
function initFormValidation() {
  delegate(document, '.wui-form-item input[required], .wui-form-item select[required]', 'blur', function() {
    validateField(this.closest('.wui-form-item'));
  });
  delegate(document, '.wui-form-item input[required], .wui-form-item select[required]', 'input', function() {
    const item = this.closest('.wui-form-item');
    if (item.classList.contains('has-error')) validateField(item);
  });
}

function validateField(item) {
  const input = $('input, select, textarea', item);
  if (!input) return;
  const value = input.value.trim();
  const required = input.hasAttribute('required');
  const pattern = input.dataset.pattern;

  item.classList.remove('has-error');
  if (required && !value) {
    item.classList.add('has-error');
    $('.wui-form-error', item).textContent = '该字段为必填项';
    return false;
  }
  if (pattern && value) {
    try {
      const regex = new RegExp(pattern);
      if (!regex.test(value)) {
        item.classList.add('has-error');
        $('.wui-form-error', item).textContent = input.dataset.patternMsg || '格式不正确';
        return false;
      }
    } catch(e) {}
  }
  return true;
}

function validateForm(form) {
  const items = $$('.wui-form-item', form);
  let valid = true;
  items.forEach(item => { if (!validateField(item)) valid = false; });
  return valid;
}

// ====== SearchForm Collapse ======
function initSearchForm() {
  delegate(document, '.wui-search-collapse-btn', 'click', function() {
    const area = this.closest('.wui-search-area');
    const hiddenRows = $$('.wui-search-row.wui-search-hidden', area);
    const isExpanded = hiddenRows.length > 0 && !hiddenRows[0].classList.contains('wui-search-hidden');
    hiddenRows.forEach(row => row.classList.toggle('wui-search-hidden', isExpanded));
    this.innerHTML = isExpanded ?
      icon('chevron-down','sm')+' 展开' : icon('chevron-up','sm')+' 收起';
  });
}

// ====== Dropdown Menu ======
function initDropdown() {
  delegate(document, '.wui-dropdown > .wui-btn', 'click', function(e) {
    e.stopPropagation();
    const dd = this.closest('.wui-dropdown');
    const wasOpen = dd.classList.contains('open');
    $$('.wui-dropdown.open').forEach(d => d.classList.remove('open'));
    if (!wasOpen) dd.classList.add('open');
  });
  on(document, 'click', function() {
    $$('.wui-dropdown.open').forEach(d => d.classList.remove('open'));
  });
}

// ====== Popconfirm ======
function initPopconfirm() {
  delegate(document, '.wui-popconfirm > .wui-btn', 'click', function(e) {
    e.stopPropagation();
    const pc = this.closest('.wui-popconfirm');
    $$('.wui-popconfirm.open').forEach(p => p.classList.remove('open'));
    pc.classList.add('open');
  });
  delegate(document, '.wui-popconfirm-cancel', 'click', function() {
    this.closest('.wui-popconfirm').classList.remove('open');
  });
  delegate(document, '.wui-popconfirm-ok', 'click', function() {
    const pc = this.closest('.wui-popconfirm');
    pc.classList.remove('open');
    // Trigger confirm action
    if (pc.dataset.onConfirm) {
      try { new Function(pc.dataset.onConfirm)(); } catch(e) {}
    }
  });
  on(document, 'click', function() {
    $$('.wui-popconfirm.open').forEach(p => p.classList.remove('open'));
  });
}

// ====== Tree Component ======
function initTree() {
  delegate(document, '.wui-tree-switcher', 'click', function() {
    this.classList.toggle('expanded');
    const children = this.closest('.wui-tree-node').querySelector('.wui-tree-children');
    if (children) children.classList.toggle('expanded');
  });
  delegate(document, '.wui-tree-node-content .wui-checkbox', 'click', function(e) {
    e.stopPropagation();
    // Toggle child checkboxes
    const node = this.closest('.wui-tree-node');
    const childCbs = $$('.wui-tree-children .wui-checkbox', node);
    childCbs.forEach(cb => { cb.checked = this.checked; });
  });
}

// ====== Initialize All ======
document.addEventListener('DOMContentLoaded', function() {
  initSelect();
  initModal();
  initTabs();
  initDatePicker();
  initCascader();
  initTable();
  initPagination();
  initFormValidation();
  initSearchForm();
  initDropdown();
  initPopconfirm();
  initTree();
  console.log('TinperNext Preview initialized');
});
```

### 7.4 组件交互模式

生成HTML内容时，为每个组件使用以下模式：

#### Select 下拉选择
```html
<div class="wui-select">
  <div class="wui-select-trigger wui-input"><span class="placeholder">请选择</span></div>
  <div class="wui-select-dropdown">
    <div class="wui-select-search"><input type="text" placeholder="搜索..."></div>
    <div class="wui-select-option" data-value="1">选项一</div>
    <div class="wui-select-option" data-value="2">选项二</div>
    <div class="wui-select-option" data-value="3">选项三</div>
  </div>
</div>
```

#### DatePicker
```html
<div class="wui-datepicker">
  <input class="wui-input wui-datepicker-input" readonly placeholder="请选择日期" data-value="">
  <span class="wui-datepicker-icon"><svg class="wui-icon wui-icon-md"><use href="#icon-calendar"/></svg></span>
  <div class="wui-datepicker-panel">
    <div class="wui-datepicker-header">
      <button class="wui-datepicker-prev"><svg class="wui-icon"><use href="#icon-chevron-left"/></svg></button>
      <span class="wui-datepicker-month"></span>
      <button class="wui-datepicker-next"><svg class="wui-icon"><use href="#icon-chevron-right"/></svg></button>
    </div>
    <div class="wui-datepicker-grid"></div>
  </div>
</div>
```

#### Modal
```html
<!-- Trigger button -->
<button class="wui-btn wui-btn-primary" data-modal="modal-demo">打开弹窗</button>

<!-- Modal -->
<div class="wui-modal-mask" id="modal-demo">
  <div class="wui-modal" style="width:600px;">
    <div class="wui-modal-header">
      <span>弹窗标题</span>
      <button class="wui-modal-close"><svg class="wui-icon"><use href="#icon-close"/></svg></button>
    </div>
    <div class="wui-modal-body">弹窗内容</div>
    <div class="wui-modal-footer">
      <button class="wui-btn" onclick="this.closest('.wui-modal-mask').classList.remove('show')">取消</button>
      <button class="wui-btn wui-btn-primary" onclick="this.closest('.wui-modal-mask').classList.remove('show')">确定</button>
    </div>
  </div>
</div>
```

#### Tabs
```html
<div class="wui-tabs">
  <div class="wui-tabs-nav">
    <button class="wui-tab-item active">选项卡1</button>
    <button class="wui-tab-item">选项卡2</button>
    <button class="wui-tab-item">选项卡3</button>
  </div>
  <div class="wui-tab-panel active">内容1</div>
  <div class="wui-tab-panel">内容2</div>
  <div class="wui-tab-panel">内容3</div>
</div>
```

#### 表格与分页
```html
<div class="wui-table-wrap">
  <div class="wui-table-scroll">
    <table class="wui-table">
      <thead>
        <tr>
          <th class="checkbox-cell"><input type="checkbox" class="wui-checkbox select-all"></th>
          <th class="sortable" data-sort="">名称 <span class="sort-icon">↕</span></th>
          <th>状态</th>
          <th>日期</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="checkbox-cell"><input type="checkbox" class="wui-checkbox"></td>
          <td>数据行1</td>
          <td><span class="wui-tag wui-tag-success">启用</span></td>
          <td>2024-01-15</td>
        </tr>
        <!-- more rows -->
      </tbody>
    </table>
  </div>
  <div class="wui-table-pagination">
    <span>共 100 条</span>
    <select><option>20</option><option>50</option><option>100</option></select>
    <span>条/页</span>
    <button class="prev-page" disabled><svg class="wui-icon wui-icon-sm"><use href="#icon-chevron-left"/></svg></button>
    <button class="page-num active">1</button>
    <button class="page-num">2</button>
    <button class="page-num">3</button>
    <button class="next-page"><svg class="wui-icon wui-icon-sm"><use href="#icon-chevron-right"/></svg></button>
    <span>跳至</span>
    <input class="page-jump" type="number" value="1">
    <span>页</span>
  </div>
</div>
```

#### TreeSelect / Tree 树形组件
```html
<ul class="wui-tree">
  <li class="wui-tree-node">
    <div class="wui-tree-node-content">
      <span class="wui-tree-switcher"><svg class="wui-icon wui-icon-sm"><use href="#icon-chevron-right"/></svg></span>
      <input type="checkbox" class="wui-checkbox">
      <span>父节点</span>
    </div>
    <ul class="wui-tree-children">
      <li class="wui-tree-node">
        <div class="wui-tree-node-content">
          <span style="width:16px;flex-shrink:0;"></span>
          <input type="checkbox" class="wui-checkbox">
          <span>子节点1</span>
        </div>
      </li>
    </ul>
  </li>
</ul>
```

#### Toast 消息提示（测试用）
```html
<button class="wui-btn" onclick="showToast('success','操作成功')">成功提示</button>
<button class="wui-btn" onclick="showToast('error','操作失败')">错误提示</button>
<button class="wui-btn" onclick="showToast('warning','请注意')">警告提示</button>
<button class="wui-btn" onclick="showToast('info','提示信息')">信息提示</button>
```

### 7.5 预览文件模板

每个生成的预览HTML必须遵循以下完整结构：

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{Page Title} - TinperNext Preview</title>
  <style>
    /* FULL CSS from Section 7.2 above */
    /* Plus any page-specific custom styles */
  </style>
</head>
<body>
  <!-- FULL SVG Icon Sprite Sheet from Layer 4.4 -->
  <svg xmlns="http://www.w3.org/2000/svg" style="display:none">
    <defs>...</defs>
  </svg>

  <!-- App Container -->
  <div id="app" class="wui-page">
    <!-- Generated UI -->
  </div>

  <script>
    /* FULL Interactive JS from Section 7.3 */
  </script>
</body>
</html>
```

### 7.6 预览生成检查清单

在最终确定HTML预览之前，请验证：
- [ ] 图标精灵表中的所有图标均使用正确
- [ ] Select组件具有搜索筛选和选项选择功能
- [ ] DatePicker具有日历面板和月份导航
- [ ] Modal可以通过按钮触发和ESC键打开/关闭
- [ ] Tabs可以切换内容面板
- [ ] 表格具有可排序列（如指定）和复选框选择
- [ ] 分页具有页面导航和跳转输入
- [ ] 表单在失焦时验证必填字段
- [ ] SearchForm折叠/展开切换功能正常
- [ ] Cascader渲染多级列
- [ ] Toast通知可以触发
- [ ] 下拉菜单点击打开/关闭
- [ ] 所有模拟数据真实可信（表格5行以上）
- [ ] 设计令牌匹配：颜色、字号、间距、圆角
- [ ] 如用户要求发给别人或单独 HTML，文件必须完全自包含：CSS、JS、SVG、图片、字体和动态 chunk 均已内联，无外部 CDN、本机端口、assets 目录或 dist 目录依赖

---

## 输出规范

### 当用户要求生成UI时

1. **分析**需求并确定所有需要的组件
2. **阅读** references/ 目录中相关API文档
3. **生成或修改** BIP-UI-Kit 内的 React 组件/模板源码，优先复用已有源码组件
4. **构建并导出** 自包含独立 HTML：执行 `npm run build` 后执行 `npm run export:standalone -- --page-id <page-id> --out <page>.html --title <页面标题> --preview-base http://localhost:<port>`
5. **启动** BIP-UI-Kit 真实预览工程，并打开对应标准模板锚点
6. **清晰输出**修改文件路径、项目独立预览链接（如已启动）、独立 HTML 文件路径和验证结果

### 必需输出文件

每个UI生成请求默认必须进入真实预览工程：

| 文件 | 路径 | 说明 |
|------|------|------|
| React 组件/模板 | `BIP-UI-Kit/src/{ComponentName}.tsx` 或现有模板源码 | 完整的、可运行的 React + TypeScript 组件，包含模拟数据 |
| 标准运行样式 | `BIP-UI-Kit/src/standard-runtime.css` | 只补充标准外壳、页面布局、源码组件适配所需样式 |
| 预览入口 | `http://127.0.0.1:5173/?preview=design#{template-id}` | 真实 Tinper 组件运行态 |

独立 HTML 预览只在用户明确要求时生成，不能作为标准页面还原的默认交付物。

### 回复格式

```
## 组件分析
- 使用的组件: DataForm, DataTable, Button, Modal, ...
- 布局: SearchForm + Toolbar + DataTable
- 图标使用: uf-search, uf-plus, uf-edit, uf-delete

## 修改的文件

### React 组件
`BIP-UI-Kit/src/{ComponentName}.tsx` — 完整的 React + TypeScript 组件

### 预览地址
`http://127.0.0.1:5173/?preview=design#{template-id}` — 在 BIP-UI-Kit 真实运行态中预览

预览包含完整的交互功能：下拉选择、日期选择、表格排序/选择、分页、弹窗、表单验证等
```

---

## 组件快速参考

### 基础组件 (@tinper/next-ui)

| 组件名 | 核心属性 | 常用场景 |
|--------|---------|---------|
| Button | type, size, icon, loading, disabled, danger, colors, shape | 操作按钮 |
| Input | value, onChange, placeholder, disabled, allowClear, maxLength, size, bordered, prefix, suffix | 文本输入 |
| Input.Search | onSearch, enterButton, loading | 搜索框 |
| Input.TextArea | autoSize, rows, maxLength, showMaxLabel | 多行文本 |
| Input.Password | visibilityToggle, passwordVisible | 密码输入 |
| InputNumber | min, max, precision, step | 数字输入 |
| Select | options, mode('multiple'/'tags'), showSearch, allowClear, virtual, placeholder | 下拉选择 |
| DatePicker | format, placeholder, disabled, showTime | 日期选择 |
| TimePicker | format, placeholder | 时间选择 |
| Table | columns, data, rowKey, pagination, scroll, fillSpace, loading, bordered, rowSelection | 数据展示 |
| Form | form, layout, initialValues, onFinish, onFinishFailed | 表单容器 |
| Form.Item | name, label, rules, required, hidden | 表单字段 |
| Modal | visible, title, width, onOk, onCancel, destroyOnClose, draggable, centered | 弹窗对话框 |
| Drawer | visible, title, placement, width, onClose | 侧滑面板 |
| Tabs | activeKey, onChange, items | 标签页内容 |
| Steps | current, items, direction | 进度步骤 |
| Menu | items, mode('inline'/'horizontal'), selectedKeys, openKeys | 导航菜单 |
| Layout | fillSpace | 页面布局 |
| Layout.Sider | collapsed, collapsible, width, theme | 侧边导航 |
| Row | gutter, align, justify, wrap | 栅格行 |
| Col | span, xs, sm, md, lg, xl, offset | 栅格列 |
| Card | title, extra, bordered | 内容容器 |
| Tag | color, closable | 标签 |
| Badge | count, dot, color | 徽标 |
| Breadcrumb | items, separator | 导航路径 |
| Pagination | current, pageSize, total, onChange | 表格分页 |
| Spin | spinning, tip, size | 加载遮罩 |
| Skeleton | loading, avatar, paragraph | 加载占位 |
| Empty | description, image | 空状态 |
| Alert | type, message, closable, showIcon | 通知提醒 |
| Progress | percent, type('line'/'circle'), status | 进度展示 |
| Tooltip | title, placement, trigger | 悬停提示 |
| Popover | content, title, trigger, placement | 气泡卡片 |
| Popconfirm | title, onConfirm, onCancel, okText | 确认对话框 |
| Space | direction, size, wrap | 间距容器 |
| Divider | type('horizontal'/'vertical'), dashed | 视觉分隔 |
| Switch | checked, onChange, disabled | 开关切换 |
| Checkbox | checked, indeterminate | 多选 |
| Radio | value, checked | 单选 |
| Tree | treeData, checkable, selectable, expandedKeys | 树形数据 |
| Cascader | options, placeholder, changeOnSelect | 级联选择 |
| TreeSelect | treeData, placeholder, showSearch | 树形下拉 |
| Upload | action, fileList, onChange, maxCount | 文件上传 |
| Dropdown | overlay, trigger, placement | 下拉菜单 |
| Icon | type ('uf-xxx'), fontName ('uf'), style | 字体图标（UF图标库） |
| SvgIcon | type, component, fontFamily | SVG图标（需引入iconfont.js） |
| Avatar | src, size, shape | 用户头像 |
| Timeline | items | 时间轴列表 |
| Collapse | items, accordion | 折叠面板 |
| Carousel | autoplay, dots | 图片轮播 |
| Rate | value, count, allowHalf | 星级评分 |
| Transfer | dataSource, targetKeys, onChange | 双栏穿梭 |
| Image | src, preview, fallback | 图片展示 |
| Typography | type, copyable, ellipsis | 文本格式化 |
| Anchor | items, offset | 页内导航 |
| Affix | offsetTop | 固钉元素 |
| BackTop | target, visibilityHeight | 回到顶部 |
| Calendar | value, onSelect | 日历视图 |
| Clipboard | text, onSuccess | 复制到剪贴板 |

### 业务组件 (tne-tinpernextpro-fe)

| 组件名 | 核心属性 | 常用场景 |
|--------|---------|---------|
| DataForm | formLayout, formMode, labelWidth, hiddenKeys, requiredKeys, disabledKeys, values | 表单页面 |
| DataForm.Item | inputType, colSpan, rowBreak, required, pattern, editOptions, render | 表单字段 |
| SearchForm | formLayout, collapsedNumber, defaultCollapsed, submitter, instant, showSelected | 查询区域 |
| SearchForm.Item | compareLogic, selectedRender, selectClosable | 查询字段 |
| DataTable | columns, dataSource, fillSpace, pagination, rowSelection, onFilterChange | 数据列表 |
| EditTable | type('inline'/'inlineForm'), columns, dataSource, operationItems, isBigData, fillSpace | 可编辑表格 |
| RefTable | type('radio'/'checkbox'), columns, data, targetKeys, showSearch, pagination, fieldNames | 参照选择器 |
| Email | check, pattern, emailDomainList, browser | 邮箱输入 |
| Phone | cityCode, noExtension, hideCityCode, browser, domesticSource | 电话输入 |
| Mobile | countryCode, hideCountryCode, browser, countryList, displayFormat | 手机号输入 |
| Identity | idTypes, showSelect, check, browser | 证件号输入 |
| Editor | init, onUpload, readonly | 富文本编辑 |
| InputSelect | columns, dataSource, multiple, rowKey, labelKey, onSearch | 表格下拉选择 |
| GroupCascader | options, showSearch, separator, loadDataFlag | 分组级联选择 |
| LeftMenu | (菜单配置) | 侧边导航 |
| Link | (链接配置) | 超链接 |
| ProConfigProvider | locale, theme | 全局配置 |
| PageGuide | (引导配置) | 页面功能引导 |
| StepGuide | (引导配置) | 步骤引导 |
| TableTransfer | (穿梭配置) | 表格穿梭 |
| InputMultilang | (多语配置) | 多语言输入 |

---

## 最佳实践

### 应该做
- 生成代码前必须先读取组件 API 文档
- 业务表单使用 `DataForm` 而非原生 `Form` + `Form.Item`
- 查询区域使用 `SearchForm`（而非 DataForm）
- DataTable 使用 `fillSpace` 实现自动填满高度
- 表单弹窗的 Modal 设置 `destroyOnClose`
- DataForm 使用 `formLayout="auto"` 实现响应式
- 提供 `fieldid` 便于自动化测试
- 所有表格使用 `rowKey="id"`
- 生成组件代码的同时生成 HTML 预览
- 尽可能使用 TypeScript 类型

### 不要做
- 不应该在需要用 DataForm.Item 时使用原生 Form.Item
- 不要硬编码颜色 — 使用设计令牌引用
- 不要跳过读取组件 API 文档
- 不要使用 class 组件 — 始终使用函数组件 + hooks
- 不要在未检查 API 文档的情况下生成代码
- 不要忘记表单字段的 `name` 属性
- 不要使用 npm 安装 TinperNext 包（内网环境需使用 ynpm）

---

## 使用流程

当用户请求生成 UI 时的完整流程：

```
用户: "生成一个客户管理列表页，有查询区域和客户表格"

1. 解析意图:
   - 页面类型: 列表页 → SearchForm + DataTable
   - 字段: 客户名称、状态、联系人等
   - 操作: 查询、重置、新增、编辑、删除
   - 图标: uf-search, uf-plus, uf-edit, uf-delete

2. 读取API文档:
   → 读取 references/SearchForm/readme.md
   → 读取 references/wui-table/api.md
   → 读取 references/wui-button/api.md

3. 设计布局:
   - 顶部: SearchForm（折叠模式，显示1行）
   - 中部: 工具栏（操作按钮）
   - 底部: DataTable（fillSpace 自动填满）

4. 生成或修改 .tsx 文件:
   → 写入 BIP-UI-Kit/src/CustomerListPage.tsx，或更新现有标准模板源码
   - 完整的 @tinper/next-ui 和 tne-tinpernextpro-fe 导入
   - 数据类型的 TypeScript 接口定义
   - Mock 数据（5+ 行）
   - useRef 管理 search/table 实例
   - 带占位 API 调用的事件处理器
   - 列定义包含 fieldType、sort、filter

5. 启动真实预览:
   → 打开 http://127.0.0.1:5173/?preview=design#template-standard-list
   - 使用 BIP-UI-Kit 已引入的 Tinper 源码组件样式
   - 使用 StandardWorkbenchShell 保持标准页面外壳一致
   - 交互式能力由真实 React 组件承载：Select、DatePicker、Table排序/选择、Pagination、Modal、Toast
   - SearchForm 展开/折叠行为
   - 5+ 行真实感 mock 数据

6. 输出:
   → 展示两个文件路径
   → 组件属性汇总表
```
