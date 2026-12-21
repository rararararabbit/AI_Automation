# examples/real-pages（占位声明）

> **状态：v2.1-core 占位。**
> 根 `SKILL.md` 声明本目录包含「23 个完整 BIP 交付包（覆盖 10 种 kind/layout 组合），由 build-all.sh
> 一键批量产出，每包 44-102 文件，已通过 verify.sh L1-L5 硬约束」。
> 该 23 个交付包属于**生成产物**，原始压缩包未携带（体积大，不适合随源码包分发）。

## 本包内提供

- `build-all.sh`：占位批处理脚本（说明见脚本头部注释）——真实页面清单需维护方按需补齐后填入。
- `verify.sh`：薄壳，转发到根 `verify.sh`。

## 若要恢复 23 包交付库

1. 从维护方取得 23 个真实业务页面清单（模板 key + 页面组合 + theme）。
2. 在 `build-all.sh` 中按 supplier-lifecycle-minimal 的 4 步流水线逐个构建。
3. 每包运行根 `verify.sh <包目录>` 通过 L1-L5 后，在本目录登记。

（当前包内的 `examples/supplier-lifecycle-minimal` 为可运行的端到端示例，可作为单包构建蓝本。）

当前 build-all.sh 返回退出码 2，表示历史业务清单缺失、批处理未完成。不得把此返回值作为成功。
