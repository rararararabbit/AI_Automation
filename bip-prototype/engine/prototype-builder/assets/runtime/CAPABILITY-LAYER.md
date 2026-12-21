# CAPABILITY-LAYER — 三层能力边界

> 本 Skill 按 **Master / Developer / User** 三层组织。分层的目的不是增加流程，而是**让"改规范""改实现""用产物"三件事互不污染**。

## 一、三层定义

| 层 | 回答的问题 | 谁在用 | 产物 | 能不能改别的层 |
|---|---|---|---|---|
| **Master**（治理） | 应该是什么样？ | 设计系统维护者、治理评审 | 规范真源、令牌、决策日志、例外口径 | ❌ 不产出可交付物 |
| **Developer**（构建） | 怎么造出来？ | Skill 开发者、模板维护者 | 脚本、模板、组件规格、预编译资产 | ❌ 不改规范，只实现它 |
| **User**（使用） | 怎么拿去用？ | 业务设计 / 产品 / 收包方 | 交付包、示例、安装与校验脚本 | ❌ 不改规范也不改构建 |

## 二、目录映射

```
ux-smartbuilder-tailwind/
├── CAPABILITY-LAYER.md        ← 本文件（三层总纲）
├── layers/
│   ├── master/                ← 治理层入口
│   │   ├── README.md
│   │   └── manifest.json
│   ├── developer/             ← 构建层入口
│   │   ├── README.md
│   │   └── manifest.json
│   └── user/                  ← 使用层入口
│       ├── README.md
│       └── manifest.json
├── bip-tailwind/
│   ├── ref/                   ← Master 真源
│   ├── tokens.json            ← Master 真源
│   ├── EXCEPTIONS.md          ← Master 真源
│   ├── CORRECTION.md          ← Master 真源
│   ├── INTERACTION_MATRIX.md  ← Master 真源
│   ├── CREATIVE_HANDOFF.md    ← Master 真源
│   ├── SPEC.md                ← Master ↔ Developer 契约
│   ├── specs/                 ← Developer
│   ├── templates/             ← Developer
│   ├── scripts/               ← Developer
│   ├── src/ layouts/ assets/  ← Developer
│   └── component-map.json     ← Developer
├── mobile-tailwind/           ← 移动端并列生产线（原实验室1核心列表 + 1详情支撑）
│   ├── SKILL.md               ← 移动端生产线说明（当前范围 + v2契约）
│   ├── SPEC.md                ← 移动端交付契约（DOM/数据/行为/类名）
│   ├── component-map.json     ← 839 类 .mui-* → .mt-* 映射（含 mq 反向索引）
│   ├── assets/css|js|img/     ← 令牌 / 组件 / 壳层 / sprite（0 远程依赖）
│   ├── templates/             ← mobile-list-card / mobile-detail-edit（支撑）
│   ├── layouts/mobile-frame.html
│   ├── references/            ← 上游知识、真实模板目录与运行能力清单；引用资料不等于正式支持
│   └── scripts/               ← verify-mobile.sh + upstream/ 维护脚本
├── design-intelligence/       ← 视觉方向数据源（被 creative-brain 引用）
├── examples/                  ← User
├── install.sh                 ← User
└── verify.sh                  ← User（校验规则本身来自 Master/ref/30-validation.md）
```

## 三、流转关系（单向，不可逆行）

```
        ┌──────────────────────────────────┐
        │  Master  规范真源                  │
        │  ref/ · tokens.json · EXCEPTIONS  │
        └───────────────┬──────────────────┘
                        │ 约束（向下）
                        ▼
        ┌──────────────────────────────────┐
        │  Developer  构建实现               │
        │  scripts/ · templates/ · specs/   │
        └───────────────┬──────────────────┘
                        │ 产出（向下）
                        ▼
        ┌──────────────────────────────────┐
        │  User  交付与使用                  │
        │  交付包 · examples/ · verify.sh    │
        └───────────────┬──────────────────┘
                        │ 反馈（向上，只提问题不改文件）
                        └──────────────────▶
```

**铁律**：

1. **下层不得改上层**。User 层发现规范问题 → 记录到 Master 的 `50-decision-log.md`，由 Master 决定改不改。
2. **上层不得越级产出**。Master 只写规范，不生成页面；生成的活归 Developer。
3. **契约唯一**。`SPEC.md` 是 Master 与 Developer 之间唯一的契约文件，两边都只认它。

## 四、冲突升级路径

| 冲突 | 判定依据 | 归属层 |
|---|---|---|
| 页面该长什么样 | `bip-tailwind/ref/*.md` | Master |
| 生成结果对不对 | `bip-tailwind/SPEC.md` | Developer |
| 这个差异算不算缺陷 | `bip-tailwind/EXCEPTIONS.md` | Master |
| 视觉方向怎么定 | `design-intelligence/` + creative-brain | Master（数据源） |
| 交付包能不能用 | `verify.sh` | User |
| 历史为什么这么定 | `bip-tailwind/ref/50-decision-log.md` | Master |

## 五、每层的进入条件

| 层 | 进入条件（我该从哪层开始） |
|---|---|
| Master | 要新增/修改规范、要裁决争议、要查"为什么这么定" |
| Developer | 要新增模板、要改生成脚本、要加组件规格 |
| User | 要生成页面、要交付、要校验、要给别人用 |

## 六、与其他 Skill 的对应

| 外部 Skill | 对应本 Skill 的层 |
|---|---|
| `ui-ue-governance` | Master（治理规则查询） |
| `design-research-operator` | Master（证据检索） |
| `ui-structure-analyzer` | User（生成前识别） |
| `ui-restore-guard` | User（生成后校验） |
| `tinper-debug-process` | User（故障排查） |
| `creative-brain` | Master（视觉方向） |

## 七、`creative-studio/` 的分层定位（旁路模块）

`creative-studio/`（Logo / 图标 / CIP / 横幅 / 演示 / 品牌 / 设计令牌 / 多平台安装）
**不属于三层链路**，是旁路能力模块：

- 不进入 `layers/master/manifest.json` 的 Master 源集合 —— 因此**不触发 BIP 重建告警**。
  理由：改 Logo 规范，不该让已生成的 BIP 交付包显示「需重建」。
- 它的规范真源是自身的 `creative-studio/SKILL.md`；令牌真源是
  `creative-studio/assets/design-tokens.{json,css}`，与 `bip-tailwind/tokens.json` **互不覆盖**。
- 硬边界：`creative-studio/canvas/fonts/`（54 个 ttf）**仅供 canvas 视觉稿渲染，不得进入 BIP 交付包**
  （违反离线契约的「0 远程/本地字体」）。
