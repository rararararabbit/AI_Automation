#!/usr/bin/env bash
# [PLACEHOLDER] examples/real-pages/build-all.sh
# 根 SKILL.md 声明：一键批量产出 23 个完整 BIP 交付包（覆盖 10 种 kind/layout 组合）。
# v2.1-core 压缩包未携带 23 包真实页面清单与模板组合，本脚本仅为占位框架。
#
# 用法（待补全清单后启用）：
#   bash examples/real-pages/build-all.sh <out-parent>
#
# 真实实现应参考 examples/supplier-lifecycle-minimal/run.sh 的 4 步流水线：
#   1) resolve-requirement-doc.mjs --workspace <pkg>
#   2) pre-build-checklist.mjs --skill-root <root> --out <pkg-out> ...
#   3) build.mjs --theme <t> --name <n> --template <keys> --out <pkg-out>
#   4) <root>/verify.sh <pkg-out>
SKILL_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
echo "[PLACEHOLDER] real-pages/build-all.sh frame: SKILL_ROOT=$SKILL_ROOT"
echo "[PLACEHOLDER] 23 个真实交付包清单未随 v2.1-core 分发，请维护方补充页面清单后实现本脚本（见 README.md）。"
exit 2
