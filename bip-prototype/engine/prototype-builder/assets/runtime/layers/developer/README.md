# Developer Layer — 构建层

> 回答「怎么造出来」。本层实现 Master 定义的规范，**不改变规范本身**。

## 职责

| 职责 | 说明 |
|---|---|
| 实现生成链路 | 解析需求 → 前置检查 → 构建 → 产出交付包 |
| 维护模板 | PC目录14个参考/价值条目；正式v2业务可用标准列表/浏览/编辑及流式/布局切换详情 |
| 维护组件规格 | 24 个组件 spec（DOM 契约 / 类名 / 行为脚本） |
| 维护预编译资产 | CSS / JS / 图片，保证零运行时依赖 |

## 不做什么

- ❌ 不改 `ref/*.md`（归 Master）
- ❌ 不自定义品牌色值（一律引 `tokens.json`）
- ❌ 不产出面向最终用户的文档（归 User）

## 使用者

- Skill 开发者：改生成脚本、加模板、加组件
- 模板维护者：调整模板结构与字段

## 目录清单

| 路径 | 内容 | 数量 |
|---|---|---|
| `bip-tailwind/scripts/build.mjs` | 主构建入口 | 1 |
| `bip-tailwind/scripts/pre-build-checklist.mjs` | 构建前置 7 项检查 + 决策日志追加 | 1 |
| `bip-tailwind/scripts/resolve-requirement-doc.mjs` | 需求文档解析（3 种模式） | 1 |
| `bip-tailwind/scripts/build-tokens.mjs` | 令牌编译 | 1 |
| `bip-tailwind/scripts/build-workbench.mjs` | 工作台构建 | 1 |
| `bip-tailwind/scripts/build-approval.mjs` | 审批页构建 | 1 |
| `bip-tailwind/scripts/render.mjs` | 渲染辅助 | 1 |
| `bip-tailwind/scripts/paths.mjs` | 路径工具 | 1 |
| `bip-tailwind/templates/` | 当前登记的参考/价值条目 | 14 |
| `bip-tailwind/specs/` | 组件规格 | 24 |
| `bip-tailwind/src/` | 生成逻辑源码 | — |
| `bip-tailwind/layouts/` | 布局定义 | — |
| `bip-tailwind/assets/` | 预编译资产（css / js / img） | 3 类 |
| `bip-tailwind/data/` | 数据集 | — |
| `bip-tailwind/component-map.json` | 组件映射表 | 1 |
| `design-intelligence/scripts/` | 视觉方向脚本 | 5 |

## 正式生产链

agent按本次需求填写v2实例和审查草稿，再通过根 `scripts/review-production.mjs` 绑定材料。PC走 `packs/bip-web/runtime/bip-tailwind/INSTANCE-CONTRACT.md`（批次 8C 起 PC 闭包随 BIP Web Pack 发布）的预检与构建；移动走 `mobile-tailwind/INSTANCE-CONTRACT.md` 的构建。生成后执行根verify、真实浏览器业务操作及本次视觉验收。

`resolve-requirement-doc.mjs`只定位材料；`analyze.py`只识别结构。旧示例和 `--template/--fixture` 是演示/回归，不会自动消费PRD。正式实例一次声明全部页面及关系；输入材料变化后重新审查。

## 关键实现约束

| 约束 | 说明 |
|---|---|
| 单次构建 | 正式实例一次声明完整pages；模板演示一次选择全部模板。构建使用暂存目录，已有目录须通过清单与哈希校验才能替换，不能逐页覆盖同一输出 |
| Tailwind 回退 | 无编译器时核对源码与预编译指纹；指纹一致才复用缓存，变化后须重新编译，不能无条件回退 |
| 令牌引用 | 颜色一律引 `tokens.json`，禁止页面内硬编码 |
| 数据注入 | 通过 `<script id="delivery-data">` 内嵌 JSON，运行时 0 fetch |
| 离线保证 | 0 CDN / 0 远程字体 / 0 node_modules / 0 package.json |

## 新增模板流程

```
仅在用户要求扩展通用模板时采用；具体业务实例和专用逻辑保存在项目外置验证目录。

1. 在 bip-tailwind/templates/<NewKey>/ 建 model.json + index.html
2. 在 templates/manifest.json 注册 key / title / kind / layout
3. 若引入新组件 → 在 specs/ 加 spec，并更新 component-map.json
4. 跑 examples/*/run.sh 回归，确认已有产物 md5 不受影响
5. 在 ref/50-decision-log.md 记录（通过 pre-build-checklist 自动追加）
```

## 边界提醒

- 改实现前先查 `SPEC.md`，那是与 Master 的唯一契约
- 任何"看起来像规范问题"的改动，先确认是不是该由 Master 层处理
