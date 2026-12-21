#!/usr/bin/env bash
# verify.sh — BIP 离线交付包硬约束校验（QA / 收包方视角）
# 用法：bash verify.sh <交付包目录> [<reference 包目录>]
# 退出码：
#   0 = 全通过；非零 = 至少一项失败
#
# 校验项（按顺序）：
#   L1 包结构：必备 7 类文件存在
#   L2 0 远程依赖：HTML/CSS/JS 内无 http:// / https:// / fetch / CDN / @import 远程
#   L3 0 重型依赖：无 node_modules / package.json / react / vue / angular
#   L4 资源引用完整：HTML 内所有 href/src 路径本地存在
#   L5 图标/JS 完整：icons.svg 非空；所有 data-ui 引用的 JS 存在
#   L6 字节级对比（可选）：与 reference 包做 md5 对比

set -euo pipefail

PKG="${1:-}"
REF="${2:-}"

if [[ -z "$PKG" ]]; then
  echo "用法：bash verify.sh <交付包目录> [<reference 包目录>]"
  exit 1
fi

if [[ ! -d "$PKG" ]]; then
  echo "❌ 目录不存在：$PKG"
  exit 1
fi

PKG="$(cd "$PKG" && pwd)"
echo "🔍 校验包：$PKG"

# ── 本 Pack 只判 PC 契约：不探测、不转交移动端 ──
# 共享挂载里的 verify.sh 以前会自动把移动包转给 verify-mobile.sh；Pack 内的副本必须拒绝判移动包，
# 否则同一个交付会被两套契约先后"通过"，而移动契约的真源属于 BIP Mobile Pack。
PLATFORM=$(python3 - "$PKG" <<'PYKIND'
import json,pathlib,sys
p=pathlib.Path(sys.argv[1]);m=p/'delivery-manifest.json'
declared=json.loads(m.read_text()).get('platform') if m.is_file() else None
if declared not in (None,'pc','mobile'):
    raise ValueError('Unknown delivery platform: '+str(declared))
mobile=(p/'assets/js/components/mobile-frame.js').is_file()
if declared=='pc' and mobile:
    raise ValueError('Conflicting PC manifest and mobile assets')
print(declared or ('mobile' if mobile else 'pc'))
PYKIND
)
if [[ "$PLATFORM" == "mobile" ]]; then
  echo "❌ platform=mobile 的交付不属于 BIP Web Pack 的 PC 契约；请由 BIP Mobile Pack 自带的校验器执行"
  exit 1
fi

# ── 混合包（PC + 移动同目录）提示：移动页需各自独立目录或单独校验 ──
if [[ -f "$PKG/assets/css/mobile-components.css" ]] && [[ -f "$PKG/assets/css/tailwind.css" ]]; then
  echo "ℹ️ 同时含 PC 与移动资产，按 PC 契约校验；移动页请用 verify-mobile.sh 单独校验"
fi

if [[ -n "$REF" ]]; then
  REF="$(cd "$REF" && pwd)"
  echo "📚 reference 包：$REF"
fi
echo "──────────────────────────────────────────"

FAILED=0
CHECKED=0
report() {
  local name="$1" status="$2" detail="${3:-}"
  CHECKED=$((CHECKED+1))
  if [[ "$status" == "PASS" ]]; then
    echo "  ✅ $name"
  else
    echo "  ❌ $name — $detail"
    FAILED=$((FAILED+1))
  fi
}

# 离线引用闭包检查器与内容边界扫描器住在已声明的公共制品 packages/bip-support 里，因此按安装布局解析，
# 而不是写死相对层级；解析不到就把对应硬约束记为 FAIL，绝不静默跳过。
RUNTIME_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# 公共制品按本 Pack 的安装边界解析（resolve-support.mjs 不会越过本安装去上层借目录）。
FAMILY_SCRIPTS="$(node "$RUNTIME_ROOT/resolve-support.mjs" family scripts 2>/dev/null || true)"
if [[ -z "$FAMILY_SCRIPTS" ]]; then
  echo "ℹ️ 未找到公共制品 packages/bip-support：离线资源闭包与内容边界两项将记为 FAIL"
fi

# L1 包结构
echo ""
echo "[L1] 包结构校验"
VERIFY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if MANIFEST_DETAIL=$(python3 "$VERIFY_ROOT/scripts/check-pc-manifest.py" "$PKG" 2>&1); then
  report "L1 PC manifest 文件集合与哈希一致" PASS
else
  report "L1 PC manifest 文件集合与哈希一致" FAIL "$MANIFEST_DETAIL"
fi
MISSING=()
for f in index.html assets/css/tokens.css assets/css/tailwind.css assets/css/app.css assets/js/core/delegate.js assets/js/app.js; do
  [[ -f "$PKG/$f" ]] || MISSING+=("$f")
done
if (( ${#MISSING[@]} == 0 )); then
  SPRITE_COUNT=$(grep -hoE '<symbol id="[^"]*"' "$PKG"/*.html 2>/dev/null | wc -l | tr -d ' ' || true)
  report "L1 包结构完整（必备 6 类 + HTML 内嵌 sprite ${SPRITE_COUNT} 个）" PASS
else
  report "L1 包结构完整" FAIL "缺 ${#MISSING[@]} 个：${MISSING[*]}"
fi

# L2 已知显式静态远程引用（不代表穷尽 JS 或运行时网络行为）
echo ""
echo "[L2] 显式静态远程引用扫描"
# Never exclude an entire line because another part contains a namespace URL.
# These are intentionally bounded syntactic patterns, not a JavaScript parser.
REMOTE_RE="(url\\([[:space:]]*['\\\"]?|fetch\\([[:space:]]*['\\\"]?|@import[[:space:]]+['\\\"]?|src[[:space:]]*=[[:space:]]*['\\\"]|href[[:space:]]*=[[:space:]]*['\\\"]|import[[:space:]]+([^;]*[[:space:]]+from[[:space:]]*)?['\\\"]|new[[:space:]]+(Shared)?Worker[[:space:]]*\\([[:space:]]*['\\\"]|<object[^>]*[[:space:]]data[[:space:]]*=[[:space:]]*['\\\"]|<meta[^>]*content[[:space:]]*=[[:space:]]*['\\\"][^>]*[Uu][Rr][Ll][[:space:]]*=[[:space:]]*['\\\"]?)((https?|wss?|ftp)://|//)"
set +e
REMOTE_FILES=$(grep -rilE "$REMOTE_RE" "$PKG" \
  --include="*.html" --include="*.css" --include="*.js" --include="*.mjs" --include="*.cjs" --include="*.json" 2>&1)
REMOTE_SCAN_EXIT=$?
set -e
if [[ "$REMOTE_SCAN_EXIT" -eq 1 ]]; then
  report "L2 已识别的显式静态远程引用" PASS
elif [[ "$REMOTE_SCAN_EXIT" -eq 0 ]]; then
  report "L2 已识别的显式静态远程引用" FAIL "至少一个文件匹配，须人工区分注释、字符串与真实引用"
else
  report "L2 已识别的显式静态远程引用" FAIL "静态扫描无法完成（grep exit $REMOTE_SCAN_EXIT）"
fi
echo "  ⚠️ 动态和未识别语法的网络行为：NOT_VERIFIABLE；需在隔离浏览器中阻断并观察实际请求，覆盖范围仍有限。"

# SVG is parsed separately: namespace URIs and comments are not fetches, but
# external/internal DTD, active elements and unsafe resource references fail.
if SVG_DETAIL=$(python3 "$RUNTIME_ROOT/scripts/check-svg-offline.py" "$PKG" 2>&1); then
  report "L2 SVG 离线与安全引用" PASS
else
  report "L2 SVG 离线与安全引用" FAIL "$SVG_DETAIL"
fi

# L3 0 重型依赖
echo ""
echo "[L3] 重型依赖扫描"
HEAVY=()
[[ -d "$PKG/node_modules" ]] && HEAVY+=("node_modules/")
[[ -f "$PKG/package.json" ]] && HEAVY+=("package.json")
[[ -d "$PKG/dist" ]] && HEAVY+=("dist/")
# A dashboard may carry the fixed browser builds. The offline closure check
# below separately authenticates their bytes against the reviewed hashes.
REACT=0
while IFS= read -r react_file; do
  case "${react_file#"$PKG/"}" in
    assets/vendor/tinper-query/react-dom.production.min.js|assets/vendor/tinper-query/tinper-next.min.js) continue ;;
  esac
  REACT=$((REACT+1))
done < <(grep -lrE "from ['\"]react['\"]|require\(['\"]react['\"]\)" "$PKG" --include="*.js" 2>/dev/null || true)
VUE=$(grep -lrE "from ['\"]vue['\"]|require\(['\"]vue['\"]\)" "$PKG" --include="*.js" 2>/dev/null | wc -l | tr -d ' ' || true)
if (( ${#HEAVY[@]} == 0 )) && (( REACT == 0 )) && (( VUE == 0 )); then
  report "L3 无外置框架依赖；看板使用固定版本本地组件" PASS
else
  report "L3 0 重型依赖" FAIL "重型=${HEAVY[*]:-无}, react=$REACT 处, vue=$VUE 处"
fi

# L4 资源引用完整
echo ""
echo "[L4] HTML 资源引用完整性"
# Keep this bounded lexical check separate from the full offline closure below.
# Scan once instead of spawning sed/grep for every reference. Preserve grep's LF
# record boundary, exact double-quote syntax and legacy local-prefix matching.
if L4_REF_SCAN_OUT=$(python3 - "$PKG" 2>&1 <<'PYREF'
import os,pathlib,re,stat,sys

root=pathlib.Path(sys.argv[1])
reference=re.compile(r'(?:href|src)="([^"\n]+)"')
local=re.compile(r'^(?:assets/|catalog\.html|data/|types/)')
missing=[]
try:
    with os.scandir(root) as entries:
        names=sorted(entry.name for entry in entries
                     if not entry.name.startswith('.') and entry.name.endswith('.html'))
    if not names:
        raise ValueError('未找到可扫描的顶层 *.html')
    for name in names:
        file=root/name
        if not stat.S_ISREG(file.stat().st_mode):
            raise ValueError('HTML 条目不是普通文件：'+name)
        data=file.read_bytes()
        if b'\0' in data:
            raise ValueError('HTML 含 NUL 字节：'+name)
        text=data.decode('utf-8')
        for match in reference.finditer(text):
            rel=match.group(1)
            if not local.match(rel):
                continue
            rel_clean=re.split(r'[?#]',rel,maxsplit=1)[0]
            try:
                os.stat(os.path.join(str(root),rel_clean))
            except (FileNotFoundError,NotADirectoryError):
                missing.append(rel)
    # Keep original references, including query/hash, for the inherited-locale
    # sort -u below. Do not collapse distinct spellings of the same clean path.
    if missing:
        sys.stdout.write('\n'.join(missing)+'\n')
except (OSError,UnicodeError,ValueError) as error:
    print('HTML 引用扫描无法完成：'+str(error),file=sys.stderr)
    sys.exit(2)
PYREF
); then
  # 去重：继续使用调用方 locale 的 sort，保留计数和前五项的既有输出。
  if [[ -n "$L4_REF_SCAN_OUT" ]]; then
    UNIQUE_MISSING=$(printf "%s\n" "$L4_REF_SCAN_OUT" | sort -u)
    CNT=$(echo "$UNIQUE_MISSING" | wc -l | tr -d ' ')
    report "L4 HTML 资源引用完整" FAIL "缺 $CNT 个资源不存在"
    echo "$UNIQUE_MISSING" | head -5 | sed 's/^/      - /'
  else
    report "L4 HTML 资源引用完整（无悬空引用）" PASS
  fi
else
  report "L4 HTML 资源引用完整" FAIL "$L4_REF_SCAN_OUT"
fi

if [[ -z "$FAMILY_SCRIPTS" ]]; then
  report "L4 全目录离线资源闭包" FAIL "缺少已声明的公共制品 packages/bip-support，无法执行离线引用闭包检查"
elif python3 "$FAMILY_SCRIPTS/check-offline-resources.py" "$PKG"; then
  report "L4 全目录离线资源闭包" PASS
else
  report "L4 全目录离线资源闭包" FAIL "缺失引用或远程运行依赖"
fi

# L5 图标/JS 完整
echo ""
echo "[L5] 图标 / 行为 JS 完整性"
SPRITE_SYMBOLS=$(grep -hoE '<symbol id="[^"]*"' "$PKG"/*.html 2>/dev/null | wc -l | tr -d ' ' || true)
DATA_UI=$(grep -hoE 'data-ui="[^"]+"' "$PKG"/*.html 2>/dev/null | sort -u | wc -l | tr -d ' ' || true)
COMPONENTS_COUNT=$(find "$PKG/assets/js/components" -name "*.js" 2>/dev/null | wc -l | tr -d ' ' || true)
# 关键校验：delegate.js 存在（事件委托核心） + components/ 至少 10 个 JS
if [[ -f "$PKG/assets/js/core/delegate.js" ]] && [[ "$COMPONENTS_COUNT" -ge 10 ]]; then
  report "L5 HTML sprite ${SPRITE_SYMBOLS} 个 symbol + delegate.js 存在 + components/ $COMPONENTS_COUNT 个 JS" PASS
else
  detail=""
  [[ ! -f "$PKG/assets/js/core/delegate.js" ]] && detail+="delegate.js 缺失; "
  [[ "$COMPONENTS_COUNT" -lt 10 ]] && detail+="components/ 过少($COMPONENTS_COUNT 个); "
  report "L5 图标/JS 完整" FAIL "$detail"
fi

# L6 字节级对比（比较执行完成与比较通过分开）
if [[ -n "$REF" ]]; then
  echo ""
  echo "[L6] 字节级 SHA-256 对比"
  # 参考包逐字节比较需要开发侧工具链（挂载里的 scripts/compare-packages.py＋parity.py）和一份参考交付，
  # 两者都不是产品前提：拿不到就点名失败，绝不把这一项算过。
  DEV_SCRIPTS="$(cd "$(dirname "$RUNTIME_ROOT")/.." 2>/dev/null && pwd)/assets/runtime/scripts"
  if [[ ! -f "$DEV_SCRIPTS/compare-packages.py" || ! -f "$DEV_SCRIPTS/parity.py" ]]; then
    report "L6 文件集合与内容一致" FAIL "参考比较需要 runtime 挂载里的 scripts/{compare-packages,parity}.py（开发侧工具），本次不可用"
  elif python3 "$DEV_SCRIPTS/compare-packages.py" "$PKG" "$REF"; then
    report "L6 文件集合与内容一致" PASS
  else
    report "L6 文件集合与内容一致" FAIL "文件缺失、内容不同或比较未完成"
  fi
fi

# [L7] 内容边界：交付目录内不得出现真实姓名、IM 账号、内部源或客户项目标识。
# 规则在 packages/bip-support/references/content-rules.json，按作用域分级：交付级 FAIL，包级/仓库级 WARN。
echo ""
echo "[L7] 内容边界扫描（交付级判定）"
if [[ -z "$FAMILY_SCRIPTS" ]]; then
  report "L7 内容边界" FAIL "缺少已声明的公共制品 packages/bip-support，无法执行内容边界扫描"
else
  set +e
  CONTENT_OUT="$(node "$FAMILY_SCRIPTS/content-scan.mjs" "$PKG" --scope delivery 2>&1)"
  CONTENT_CODE=$?
  set -e
  if [[ $CONTENT_CODE -eq 0 ]]; then
    report "L7 内容边界" PASS
  elif [[ $CONTENT_CODE -eq 1 ]]; then
    report "L7 内容边界" FAIL "$(printf '%s\n' "$CONTENT_OUT" | sed -n '2,4p' | tr '\n' ' ')"
  else
    report "L7 内容边界" FAIL "扫描器或规则不可用：$(printf '%s' "$CONTENT_OUT" | head -1)"
  fi
fi

# 总结
echo ""
echo "──────────────────────────────────────────"
TOTAL="$CHECKED"
if (( FAILED == 0 )); then
  echo "✅ 已配置检查全部通过（$TOTAL 项）；动态和未识别语法的网络行为 NOT_VERIFIABLE"
  exit 0
else
  echo "❌ 失败 $FAILED / $TOTAL 项"
  exit 1
fi
