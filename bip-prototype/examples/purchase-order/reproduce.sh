#!/usr/bin/env bash
# 从零复现采购订单样例：prepare → 修订稿 → refresh-review → 审查答案 → apply-review → produce → 静态校验 → 单文件导出
# 用法：bash reproduce.sh [工作目录]   （缺省用 mktemp 新建；不要放在 /tmp 下，审查门禁按真实路径比较目录边界）
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL="$(cd "$HERE/../.." && pwd)"
ENGINE="$SKILL/engine/prototype-builder"
WORK="${1:-$(mktemp -d)}"
mkdir -p "$WORK/project"
WORK="$(cd "$WORK" && pwd)"
cp "$HERE/requirements.md" "$HERE/usage-intent.json" "$WORK/"

# 修订稿里的需求引用与用途声明摘要必须指向本次 prepare 登记的原件
python3 - "$HERE/plan-revised.json" "$WORK/plan-revised.json" "$WORK/requirements.md" <<'PY'
import hashlib, json, sys
src, dst, requirement = sys.argv[1:4]
sha = hashlib.sha256(open(requirement, 'rb').read()).hexdigest()
plan = json.load(open(src, encoding='utf-8'))
plan['requirement'] = '.prototype-builder-inputs/%s/requirements.md' % sha
plan['usageIntent']['requirementSha256'] = sha
json.dump(plan, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
PY

cd "$WORK"
node "$ENGINE/scripts/requirement-plan.mjs" prepare \
  --requirement "$WORK/requirements.md" \
  --usage-intent "$WORK/usage-intent.json" \
  --terminal pc \
  --memory "$WORK/project" \
  --draft-output "$WORK/plan.json" \
  --brief \
  --review-guide-output "$WORK/guide.json"

python3 "$HERE/author-review.py" --work "$WORK" --engine "$ENGINE" --out review1

node "$ENGINE/scripts/produce.mjs" \
  --plan "$WORK/review1.reviewed-plan.json" \
  --project "$WORK/project" \
  --out "$WORK/delivery" \
  --business-flow-diagram skip

bash "$ENGINE/packs/bip-web/runtime/verify.sh" "$WORK/delivery"

node "$ENGINE/scripts/export-static.mjs" \
  --delivery "$WORK/delivery" \
  --out "$WORK/purchase-order.html"

echo "完成。交付目录：$WORK/delivery   单文件原型：$WORK/purchase-order.html"
