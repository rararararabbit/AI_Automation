#!/usr/bin/env bash
# run.sh — 端到端跑 purchase-order-minimal 示例（4 步串联）
#
# 用法：
#   bash examples/purchase-order-minimal/run.sh <输出目录>
#
# 默认输出目录：./output/purchase-order-mini-demo

set -e
# 旧模板演示入口：PRD仅解析路径。正式业务使用bip-tailwind/INSTANCE-CONTRACT.md的v2实例。
# 示例随 assets/runtime 发布；构建器随 BIP Web Pack 发布。两者不能再假定为同一目录。
RUNTIME_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
EXAMPLE_ROOT="$RUNTIME_ROOT/examples/purchase-order-minimal"
# PC 构建器随 BIP Web Pack 发布（packs/bip-web/runtime/bip-tailwind），不再假设它在挂载目录里。
PC_RUNTIME="$(cd "$RUNTIME_ROOT/../../packs/bip-web/runtime" && pwd)"
OUT_DIR="${1:-$EXAMPLE_ROOT/output/purchase-order-mini-demo}"

# 左表右详情是当前工作台内的列表/详情组合，不是可独立构建的公开模板 key。
PAGES="WorkbenchPreviewFrame,StandardListTinperTemplate,DetailPageTinperTemplate,DetailPageTinperTemplateEdit"

echo "==> [1/4] 解析 PRD"
node "$PC_RUNTIME/bip-tailwind/scripts/resolve-requirement-doc.mjs" \
  --workspace "$EXAMPLE_ROOT"

echo
echo "==> [2/4] 跑 preBuildChecklist"
node "$PC_RUNTIME/bip-tailwind/scripts/pre-build-checklist.mjs" \
  --skill-root "$PC_RUNTIME" \
  --out "$OUT_DIR" \
  --name purchase-order-mini \
  --theme red \
  --template "$PAGES" --append-decisions false

echo
echo "==> [3/4] 跑 build 生成交付包"
node "$PC_RUNTIME/bip-tailwind/scripts/build.mjs" \
  --theme red \
  --name purchase-order-mini \
  --template "$PAGES" \
  --out "$OUT_DIR"

echo
echo "==> [4/4] 验证：verify.sh 硬约束校验"
bash "$RUNTIME_ROOT/verify.sh" "$OUT_DIR"

echo
echo "==> 完成。打开：file://$OUT_DIR/index.html"
