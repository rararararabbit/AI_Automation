#!/usr/bin/env bash
# mobile-tailwind 离线交付包校验（L1-L10）
# L1 结构 / L2 0 远程 / L3 0 重型 / L4 引用可达 / L5 图标 / L6 类名对齐
# L7 壳链路 / L8 生成契约（链路资产 + 单据状态五态） / L9 预览外壳
# L10 静态同构（静态 DOM 承载业务 + 零运行时数据注入 + 页型模板契约）
# 用法: bash scripts/verify-mobile.sh [交付目录或技能根]
set -u
command -v python3 >/dev/null 2>&1 || { echo '[FAIL] python3 is required for complete verification'; exit 1; }
TARGET="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
SKILL_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PACK_RUNTIME="$(cd "$SKILL_ROOT/.." && pwd)"   # packs/bip-mobile/runtime：Pack 自己的运行闭包根
# 离线引用闭包检查器与内容边界扫描器住在已声明的公共制品 packages/bip-support 里：按本 Pack 的安装
# 边界解析（不越过本安装去上层借目录），解析不到就把对应检查记为失败，而不是跳过一条硬约束。
FAMILY_SCRIPTS="$(node "$PACK_RUNTIME/resolve-support.mjs" family scripts 2>/dev/null || true)"
PASS=0; FAIL=0
ok(){ echo "  [PASS] $1"; PASS=$((PASS+1)); }
ng(){ echo "  [FAIL] $1"; FAIL=$((FAIL+1)); }

echo "== mobile-tailwind verify =="
echo "target: $TARGET"
echo "skill : $SKILL_ROOT"

echo "-- L1 结构完整性 --"
for f in assets/css/tokens.css assets/css/tailwind.css assets/css/app.css \
         assets/js/core/delegate.js assets/js/app.js \
         assets/js/components/mobile-frame.js \
         assets/img/icons.svg; do
  if [ -s "$TARGET/$f" ]; then ok "$f"; else ng "$f 缺失或为空"; fi
done
[ -d "$TARGET/assets/js/components" ] && ok "assets/js/components/（组件层）" || ng "assets/js/components/ 缺失"
# 壳源（技能根）/ 壳产物（交付包）二选一存在即可
for pair in "layouts/mobile-shell.html:index.html" "templates/preview-shell.html:preview.html"; do
  a="${pair%%:*}"; b="${pair##*:}"
  if [ -s "$TARGET/$a" ] || [ -s "$TARGET/$b" ]; then ok "壳文件: $a | $b"; else ng "壳文件缺失: $a 与 $b 均不存在"; fi
done

echo "-- L1b 结构类型同构（与 PC 产物一致，仅约束类型不约束命名） --"
for bad in assets/js/pages assets/js/layouts assets/js/core/icon-glyphs.js; do
  if [ -e "$TARGET/$bad" ]; then ng "存在非同类结构: $bad"; else ok "无 $bad"; fi
done
for h in "$TARGET"/*.html; do
  [ -e "$h" ] || continue
  b=$(basename "$h")
  if grep -q 'assets/js/core/icon-glyphs.js' "$h"; then ng "$b 外链图标脚本（应改为内嵌 sprite）"; fi
  if grep -qE '<symbol[^>]+id="icon-' "$h"; then ok "$b 内嵌 SVG sprite"; fi
done

echo "-- L2 远程依赖（应为 0） --"
REMOTE=$(grep -rInE "https?://|//cdn\.|@import[[:space:]]+url\(" "$TARGET/assets" "$TARGET/templates" "$TARGET/layouts" 2>/dev/null \
  | grep -vE "sourceMappingURL|xlink:href=\"#|http://www\.w3\.org" | wc -l | tr -d ' ')
if [ "$REMOTE" = "0" ]; then ok "无远程 URL / CDN / @import"; else ng "发现 $REMOTE 处远程引用"; grep -rInE "https?://|//cdn\.|@import[[:space:]]+url\(" "$TARGET/assets" "$TARGET/templates" "$TARGET/layouts" 2>/dev/null | grep -vE "sourceMappingURL|xlink:href=\"#|http://www\.w3\.org" | head -5; fi

echo "-- L3 重型依赖（应为 0） --"
# 技能根模式下 node_modules 属构建期依赖（不进交付包），只校验交付资产目录；
# 交付包模式下必须整包为 0。
if [ -f "$TARGET/scripts/build.mjs" ]; then
  HEAVY=$(find "$TARGET/assets" "$TARGET/templates" "$TARGET/layouts" "$TARGET/src" \( -name node_modules -o -name "*.jsx" -o -name "*.tsx" \) 2>/dev/null | wc -l | tr -d ' ')
else
  HEAVY=$(find "$TARGET" \( -name node_modules -o -name "*.jsx" -o -name "*.tsx" \) 2>/dev/null | wc -l | tr -d ' ')
fi
REACT=$(grep -rIl "require(['\"]react\|from ['\"]react" "$TARGET/assets/js" 2>/dev/null | wc -l | tr -d ' ')
if [ "$HEAVY" = "0" ] && [ "$REACT" = "0" ]; then ok "无 node_modules / react / tsx"; else ng "存在重型依赖（目录 ${HEAVY} / react 文件 ${REACT}）"; fi

echo "-- L4 资源引用可达 --"
# 注：应用壳/预览壳内的 <iframe src> 指向交付包根页面（build 时由 rewriteAssetRefs 归一化），
#     与源文件所在目录不同层级，因此按标签整行排除，其可达性由 L7 单独校验。
MISS=0
for page in "$TARGET"/templates/*/index.html "$TARGET"/layouts/*.html; do
  [ -f "$page" ] || continue
  DIR=$(dirname "$page")
  while IFS= read -r ref; do
    [ -z "$ref" ] && continue
    case "$ref" in http*|\#*|data:*) continue;; esac
    [ -e "$DIR/$ref" ] || { echo "    -> $page 引用缺失: $ref"; MISS=$((MISS+1)); }
  done < <(grep -vE '<iframe' "$page" | grep -oE '(href|src)="[^"]+"' | sed -E 's/.*="//; s/"$//')
done
if [ "$MISS" = "0" ]; then ok "模板/布局内相对引用全部可达"; else ng "$MISS 处引用不可达"; fi

if [ ! -f "$TARGET/scripts/build.mjs" ]; then
  if [ -z "$FAMILY_SCRIPTS" ]; then
    ng "缺少已声明的公共制品 packages/bip-support，无法执行交付包离线检查"
  elif python3 "$FAMILY_SCRIPTS/check-offline-resources.py" "$TARGET"; then
    ok "交付包全目录资源与离线检查"
  else
    ng "交付包含不可达引用或远程运行依赖"
  fi
fi

echo "-- L5 图标完整性 --"
if command -v python3 >/dev/null 2>&1; then
  python3 - "$TARGET" <<'PY'
import json,re,sys,os
root=sys.argv[1]
glyphs=json.load(open(os.path.join(root,"assets/img/icon-glyphs.json"),encoding="utf-8"))
used=set(); n=0
for dp,_,fs in os.walk(root):
    for f in fs:
        if f.endswith(".html"):
            n+=1
            used|=set(re.findall(r'#icon-([a-zA-Z0-9_-]+)', open(os.path.join(dp,f),encoding="utf-8",errors="ignore").read()))
missing=sorted(u for u in used if u not in glyphs)
print("  [PASS] %d 个页面共引用图标 %d 个，全部命中 sprite" % (n,len(used)) if not missing else "  [FAIL] sprite 缺失: %s" % ", ".join(missing))
sys.exit(1 if missing else 0)
PY
  [ $? = 0 ] && PASS=$((PASS+1)) || FAIL=$((FAIL+1))
else
  echo "  [SKIP] 未检测到 python3"
fi

echo "-- L6 类名对齐（页面 mt-* 类名须已在组件层/壳层定义） --"
if command -v python3 >/dev/null 2>&1; then
  SKILL_ROOT="$(cd "$(dirname "$0")/.." && pwd)" python3 - "$TARGET" <<'PY'
import re,sys,os,json
root=sys.argv[1]
skill_root=os.environ.get("SKILL_ROOT","")
known=set()
for css in ["assets/css/tailwind.css","assets/css/app.css"]:
    p=os.path.join(root,css)
    if os.path.isfile(p):
        known|=set(re.findall(r'\.(mt-[a-zA-Z0-9_-]+)', open(p,encoding="utf-8",errors="ignore").read()))
# 上游组件源真值：用于区分“被编译链路丢弃”与“上游本就无定义的语义标记类”
upstream=set()
up=os.path.join(skill_root,"src/css/components.css")
if os.path.isfile(up):
    upstream=set(re.findall(r'\.(mt-[a-zA-Z0-9_-]+)', open(up,encoding="utf-8",errors="ignore").read()))
markers=os.path.join(skill_root,"references/semantic-classes.json")
if os.path.isfile(markers):
    known.update(json.load(open(markers,encoding="utf-8")).get("classes",{}))
used=set()
missing=set()
for dp,_,fs in os.walk(root):
    for f in fs:
        if f.endswith(".html"):
            t=open(os.path.join(dp,f),encoding="utf-8",errors="ignore").read()
            inline=set(re.findall(r'\.(mt-[a-zA-Z0-9_-]+)', '\n'.join(re.findall(r'<style\b[^>]*>([\s\S]*?)</style>', t, re.I))))
            for attr in re.findall(r'class="([^"]*)"', t):
                for c in attr.split():
                    if c.startswith("mt-") and not ("{{" in c and os.path.isfile(os.path.join(root,"scripts/build.mjs"))):
                        used.add(c)
                        if c not in known and c not in inline: missing.add(c)
missing=sorted(missing)
lost=sorted(c for c in missing if c in upstream)
marker=[c for c in missing if c not in upstream]
if marker:
    lost.extend(marker)
    print("  [INFO] 未登记且无定义的类 %d 个: %s" % (len(marker), ", ".join(marker)))
print("  [PASS] 页面使用 %d 个 mt-* 类名全部已定义" % len(used) if not lost else "  [FAIL] 产物丢失定义: %s" % ", ".join(lost))
sys.exit(1 if lost else 0)
PY
  [ $? = 0 ] && PASS=$((PASS+1)) || FAIL=$((FAIL+1))
else
  echo "  [SKIP] 未检测到 python3"
fi

run_contract() {
  local result
  result=$(python3 "$SKILL_ROOT/scripts/check-mobile-contract.py" "$TARGET" "$SKILL_ROOT" "$1" 2>&1)
  local status=$?
  while IFS=$'\t' read -r verdict detail; do
    if [ "$verdict" = "PASS" ]; then ok "$detail"; else ng "${detail:-$verdict}"; fi
  done <<< "$result"
  [ "$status" = 0 ] || ng "静态契约检查未通过"
}
echo "-- L7 按声明范围校验壳与入口 --"
run_contract shell

echo "-- L8 生成契约（链路资产 + 单据状态机） --"
for f in references/generation-pipeline.md templates/pre-build-confirmation.md \
         references/bip-mobile-voucher-regulations.md \
         references/voucher-status-machine.json \
         scripts/review-requirement.mjs scripts/match-components.mjs \
         scripts/check-voucher-status.py; do
  if [ -s "$SKILL_ROOT/$f" ]; then ok "$f"; else ng "$f 缺失或为空"; fi
done
# 单据状态机（真源驱动，取代硬编码关键字 grep）：状态机结构自洽 + 页面状态可追溯
if command -v python3 >/dev/null 2>&1; then
  while IFS=$'\t' read -r st msg; do
    [ -z "$st" ] && continue
    if [ "$st" = "PASS" ]; then ok "$msg"; else ng "$msg"; fi
  done < <(python3 "$SKILL_ROOT/scripts/check-voucher-status.py" "$TARGET" "$SKILL_ROOT" 2>&1)
else
  echo "  [SKIP] 未检测到 python3，回退关键字校验"
  BAD=0
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    echo "    -> $line"
    BAD=$((BAD+1))
  done < <(grep -rInE '待审批|执行中|已完成|已关闭' "$TARGET" --include='*.html' 2>/dev/null)
  [ "$BAD" = "0" ] && ok "单据状态文案全部落在五态白名单（开立/审批中/已驳回/已审核/已取消）" || ng "$BAD 处非标准单据状态文案"
fi

echo "-- L9 预览外壳 --"
PREVIEW="$TARGET/preview.html"; [ -s "$PREVIEW" ] || PREVIEW="$TARGET/templates/preview-shell.html"
if [ -s "$PREVIEW" ]; then
  ok "预览壳存在"
  N=0
  for d in "390x844" "430x932" "375x812"; do grep -q "$d" "$PREVIEW" && N=$((N+1)); done
  [ "$N" -ge 2 ] && ok "设备预设命中 $N/3（390x844 / 430x932 / 375x812）" || ng "设备预设不足（命中 $N/3）"
  R=$(grep -nE "https?://|@import[[:space:]]+url\(" "$PREVIEW" 2>/dev/null | grep -vE "www\.w3\.org|xlink:href=\"#" | wc -l | tr -d ' ')
  [ "$R" = "0" ] && ok "预览壳 0 远程依赖" || ng "预览壳存在 $R 处远程引用"
else
  ng "预览壳缺失（preview.html / templates/preview-shell.html）"
fi

echo "-- L10 静态页与原版壳结构（不代表视觉通过） --"
run_contract pages

echo "-- L11 内容边界（交付级判定：真实姓名/IM 账号/内部源/客户标识） --"
if [ -z "$FAMILY_SCRIPTS" ]; then
  ng "缺少已声明的公共制品 packages/bip-support，无法执行内容边界扫描"
else
  CONTENT_OUT="$(node "$FAMILY_SCRIPTS/content-scan.mjs" "$TARGET" --scope delivery 2>&1)"; CONTENT_CODE=$?
  if [ "$CONTENT_CODE" = 0 ]; then ok "内容边界扫描零阻断命中"
  elif [ "$CONTENT_CODE" = 1 ]; then ng "内容边界命中：$(printf '%s\n' "$CONTENT_OUT" | sed -n '2,4p' | tr '\n' ' ')"
  else ng "内容扫描器或规则不可用：$(printf '%s' "$CONTENT_OUT" | head -1)"; fi
fi

echo "== 结果: PASS=$PASS FAIL=$FAIL =="
[ "$FAIL" = "0" ] && { echo "verify-mobile: ALL GREEN"; exit 0; } || { echo "verify-mobile: FAILED"; exit 1; }
