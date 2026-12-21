# User Layer — 使用层

> 回答「怎么拿去用」。本层面向**拿到交付包的人**，只读，不改规范也不改构建。

## 职责

| 职责 | 说明 |
|---|---|
| 生成交付包 | 按需求完成v2审查、原生构建与实际验收 |
| 交付与安装 | 一键打开、离线可用 |
| 校验 | 硬约束校验、还原度校验、故障排查 |
| 示例 | 提供可复制的端到端样例与模板预览 |

## 不做什么

- ❌ 不改 `ref/*.md`（归 Master）
- ❌ 不改 `scripts/` `templates/`（归 Developer）
- ❌ 不自定义品牌色值（一律引 `tokens.json`）

## 使用者

- 业务设计 / 产品：生成页面、拿交付包
- 收包方：双击打开、离线使用、自行校验

## 入口清单

| 入口 | 用途 |
|---|---|
| `bip-tailwind/INSTANCE-CONTRACT.md` | PC正式v2输入与范围 |
| `mobile-tailwind/INSTANCE-CONTRACT.md` | 移动正式v2输入与范围 |
| `scripts/review-production.mjs` | 为agent审查绑定需求与实例指纹 |
| `verify.sh` | 资源、结构与哈希检查，不代替业务或视觉验收 |
| `examples/purchase-order-minimal/`、`examples/expense-report-minimal/` | 旧固定模板演示，不自动实例化PRD |
| `examples/real-pages/` | 历史占位资料，未随包提供23个实际交付，不计验收 |

## PC正式生成

从skill根执行，instance/review由agent按需求填写，保存在项目自身目录：

```sh
node scripts/review-production.mjs --instance /absolute/input/instance.json --review /absolute/input/review-draft.json --out /absolute/input/production-contract.json
node bip-tailwind/scripts/pre-build-checklist.mjs --instance /absolute/input/instance.json --out /absolute/output/project --append-decisions false
node bip-tailwind/scripts/build.mjs --instance /absolute/input/instance.json --out /absolute/output/project
bash verify.sh /absolute/output/project
```

移动端使用同一审查入口，然后调用`mobile-tailwind/scripts/build.mjs --instance=/absolute/input/instance.json --out=/absolute/output/project`。原始材料变化后重新审查。业务操作和截图另行验证。

## 交付包保证

| 保证 | 说明 |
|---|---|
| 双击可开 | `index.html` 直接打开，无需起服务 |
| 0 网络 | 0 CDN / 0 远程字体 / 0 fetch |
| 0 依赖 | 无 node_modules / 无 package.json / 无需 Node |
| 可自验 | 收包方跑 `verify.sh` 自行确认 |

## 出问题了怎么办

| 问题 | 去哪 |
|---|---|
| 页面打不开 / 交互失效 | `tinper-debug-process` |
| 和参考稿不一样 | `ui-restore-guard` |
| 不确定该用什么页面模式 | `ui-structure-analyzer` |

| 想确认是否符合 BIP 规范 | `ui-ue-governance` |

包内包含9个子skill，可用 `node scripts/list-subskills.mjs` 检查实际入口和版本。结构识别结果还须核对正式v2范围，不能把参考演示模式视为完整业务支持。

## 边界提醒

- 使用层发现规范问题 → 记到 `ref/50-decision-log.md`，由 Master 裁决，**不要自行改 ref/**
- 交付包内不允许手改色值，会破坏与 Master 令牌的一致性
