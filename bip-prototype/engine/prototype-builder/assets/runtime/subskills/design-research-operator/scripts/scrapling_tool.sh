#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SKILL_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
# venv 放 XDG 数据目录（可用 SCRAPLING_VENV 覆盖），不依赖 skill 的挂载目录结构。
# 新写入使用 原型构建师目录；已有旧目录只读兼容，避免重装一个大运行时。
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
SCRAPLING_BIN="$VENV_DIR/bin/scrapling"
PYTHON_BIN="$VENV_DIR/bin/python"
SMOKE_SCRIPT="$SCRIPT_DIR/scrapling_smoke.sh"

if [ ! -x "$SCRAPLING_BIN" ] || [ ! -x "$PYTHON_BIN" ]; then
  echo "Scrapling runtime is not installed yet. Run:" >&2
  echo "  bash $SCRIPT_DIR/install_scrapling_runtime.sh" >&2
  exit 1
fi

COMMAND="${1:-}"

case "$COMMAND" in
  cli)
    shift
    exec "$SCRAPLING_BIN" "$@"
    ;;
  mcp)
    shift
    exec "$SCRAPLING_BIN" mcp "$@"
    ;;
  shell)
    shift
    exec "$SCRAPLING_BIN" shell "$@"
    ;;
  python)
    shift
    exec "$PYTHON_BIN" "$@"
    ;;
  smoke)
    shift
    exec "$SMOKE_SCRIPT" "$@"
    ;;
  *)
    cat >&2 <<'EOF'
Usage:
  bash $SCRIPT_DIR/scrapling_tool.sh cli --help
  bash $SCRIPT_DIR/scrapling_tool.sh shell -c "print('ok')"
  bash $SCRIPT_DIR/scrapling_tool.sh mcp --http --host 127.0.0.1 --port 8012
  bash $SCRIPT_DIR/scrapling_tool.sh python script.py
  bash $SCRIPT_DIR/scrapling_tool.sh smoke

Env:
  SCRAPLING_VENV=<path>   覆盖默认 venv 位置（默认 XDG 数据目录下 prototype-builder/venvs/）
EOF
    exit 1
    ;;
esac
