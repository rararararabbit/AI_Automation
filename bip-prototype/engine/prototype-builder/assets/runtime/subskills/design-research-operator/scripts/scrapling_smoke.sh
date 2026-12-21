#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# [tailwind-adapted] 原版为 ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd)" + ".venv-design-research-scrapling"，
# 与 install_scrapling_runtime.sh / scrapling_tool.sh 的 venv 位置不一致会导致误报「未安装」。
# 统一使用与 install/tool 相同的 venv 真源（SCRAPLING_VENV 可覆盖）。
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
PRIMARY_VENV="$DATA_HOME/prototype-builder/venvs/design-research-scrapling"
PREVIOUS_VENV="$DATA_HOME/bip-prototype-builder/venvs/design-research-scrapling"
LEGACY_VENV="$DATA_HOME/ux-yondesign/venvs/design-research-scrapling"
VENV_DIR="${SCRAPLING_VENV:-$PRIMARY_VENV}"
if [[ -z "${SCRAPLING_VENV:-}" && ! -d "$VENV_DIR" && -d "$PREVIOUS_VENV" ]]; then
  VENV_DIR="$PREVIOUS_VENV"
fi
if [[ -z "${SCRAPLING_VENV:-}" && ! -d "$VENV_DIR" && -d "$LEGACY_VENV" ]]; then
  echo "design-research-operator: 兼容读取旧运行时目录 ${LEGACY_VENV}（新默认目录为 ${PRIMARY_VENV}）" >&2
  VENV_DIR="$LEGACY_VENV"
fi
PYTHON_BIN="$VENV_DIR/bin/python"
SCRAPLING_BIN="$VENV_DIR/bin/scrapling"
MCP_PORT="${SCRAPLING_SMOKE_PORT:-8012}"

if [ ! -x "$PYTHON_BIN" ] || [ ! -x "$SCRAPLING_BIN" ]; then
  echo "Scrapling runtime is not installed yet." >&2
  exit 1
fi

echo "[smoke] parser"
"$PYTHON_BIN" - <<'PY'
from scrapling import Selector
page = Selector('<html><body><h1>Alpha</h1><a href="/next">Next</a></body></html>')
assert page.css('h1::text').get() == 'Alpha'
assert page.css('a::attr(href)').get() == '/next'
print('parser=ok')
PY

echo "[smoke] fetcher"
"$PYTHON_BIN" - <<'PY'
from scrapling.fetchers import Fetcher
page = Fetcher.get('https://example.com', timeout=30)
assert page.status == 200
assert 'Example Domain' in page.css('h1::text').get()
print('fetcher=ok')
PY

echo "[smoke] dynamic fetcher"
"$PYTHON_BIN" - <<'PY'
from scrapling.fetchers import DynamicFetcher
page = DynamicFetcher.fetch('https://example.com', headless=True, disable_resources=True, network_idle=True, timeout=30000)
assert page.status == 200
assert 'Example Domain' in page.css('h1::text').get()
print('dynamic=ok')
PY

echo "[smoke] stealthy fetcher"
"$PYTHON_BIN" - <<'PY'
from scrapling.fetchers import StealthyFetcher
page = StealthyFetcher.fetch('https://example.com', headless=True, disable_resources=True, network_idle=True, timeout=30000)
assert page.status == 200
assert 'Example Domain' in page.css('h1::text').get()
print('stealthy=ok')
PY

echo "[smoke] spider"
"$PYTHON_BIN" - <<'PY'
from scrapling.spiders import Spider, Response

class DemoSpider(Spider):
    name = 'demo'
    start_urls = ['https://quotes.toscrape.com']

    async def parse(self, response: Response):
        for quote in response.css('div.quote')[:2]:
            yield {
                'text': quote.css('span.text::text').get(''),
                'author': quote.css('small.author::text').get(''),
            }

result = DemoSpider().start()
assert result.completed is True
assert len(result.items) >= 2
assert result.items[0]['author']
print('spider=ok')
PY

echo "[smoke] cli"
"$SCRAPLING_BIN" --help >/dev/null
"$SCRAPLING_BIN" shell -c "print('shell-ok')" | grep -q "shell-ok"
"$SCRAPLING_BIN" mcp --help >/dev/null
echo "cli=ok"

echo "[smoke] mcp http"
LOG_FILE="$(mktemp)"
HEADERS_FILE="$(mktemp)"
# [tailwind-adapted] scrapling >= 0.4.15 起，MCP over HTTP 无认证会直接拒绝启动：
#   "Refusing to serve the MCP server over HTTP without authentication ..."
# 原版脚本（旧版）不带 --auth-token 启动，在 0.4.15 上进程秒退、断言必挂。
MCP_TOKEN="${SCRAPLING_SMOKE_TOKEN:-smoke-$(date +%s)-$$}"
"$SCRAPLING_BIN" mcp --http --host 127.0.0.1 --port "$MCP_PORT" --auth-token "$MCP_TOKEN" >"$LOG_FILE" 2>&1 &
MCP_PID=$!
cleanup() {
  if kill -0 "$MCP_PID" >/dev/null 2>&1; then
    kill "$MCP_PID" >/dev/null 2>&1 || true
    wait "$MCP_PID" >/dev/null 2>&1 || true
  fi
  rm -f "$LOG_FILE" "$HEADERS_FILE"
}
trap cleanup EXIT
sleep 3
ACCEPT='Accept: application/json, text/event-stream'

# 1) 无凭据必须 401 —— 验证认证确实生效（原版只断言 406，不覆盖安全红线）
code="$(curl -s -o /dev/null -w '%{http_code}' -H "$ACCEPT" "http://127.0.0.1:${MCP_PORT}/mcp")"
if [ "$code" != "401" ]; then
  echo "mcp auth check failed: expected 401, got $code" >&2
  sed -n '1,20p' "$LOG_FILE" >&2
  exit 1
fi

# 2) 带凭据必须返回 mcp-session-id —— 验证端点真的可用
curl -s -D - -o /dev/null \
  -H "Authorization: Bearer $MCP_TOKEN" -H "$ACCEPT" \
  "http://127.0.0.1:${MCP_PORT}/mcp" > "$HEADERS_FILE"
if ! grep -qi "mcp-session-id" "$HEADERS_FILE"; then
  echo "mcp endpoint check failed: no mcp-session-id in response headers" >&2
  sed -n '1,20p' "$HEADERS_FILE" >&2
  exit 1
fi
echo "mcp=ok"

echo "[smoke] all passed"
