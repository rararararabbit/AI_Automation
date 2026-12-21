#!/usr/bin/env bash
# design-research-operator 的 Scrapling 运行时准备说明。
#
# 本脚本**不下载、不安装、不执行任何远程代码**：技能包声明离线可用，
# 远程脚本直接喂给 shell、克隆外部仓库、由脚本自行装包，这三件事都会让
# "不连公网"成为假陈述，也在内网环境里静默失败。历史宿主脚本曾采用这种做法，
# 移植时改为只给离线步骤。
#
# 需要 Scrapling 的联网调研能力时，由使用者在自己的环境里显式执行下面步骤，
# 并把产出的虚拟环境路径交给本技能：
#
#   1. 准备一个 Python 3.10+ 虚拟环境（示例路径，可自选）
#        python3 -m venv ~/.local/share/prototype-builder/venvs/design-research-scrapling
#   2. 在**能访问软件源**的机器上离线下载 wheel，再拷入内网安装：
#        pip download scrapling[fetchers] -d ./wheels
#        pip install --no-index --find-links ./wheels 'scrapling[fetchers]'
#   3. 让本技能找到它：
#        export SCRAPLING_VENV=~/.local/share/prototype-builder/venvs/design-research-scrapling
#      （或写入 .env 的 SCRAPLING_VENV=…）
#   4. 未准备该运行时不影响主流程：`scripts/research.py` 的本地数据集通道
#      （1070 条离线证据）照常工作；只有需要实时抓取的模式会返回
#      {"status":"DISABLED","reason":"Scrapling 运行时未准备（需外网/离线 wheel）"}。
#
# 用法：bash install_scrapling_runtime.sh [--print-env]
#   --print-env  只打印建议的 SCRAPLING_VENV 路径，便于写入 .env
set -euo pipefail

VENV_DIR="${SCRAPLING_VENV:-${XDG_DATA_HOME:-$HOME/.local/share}/prototype-builder/venvs/design-research-scrapling}"

if [[ "${1:-}" == "--print-env" ]]; then
  printf 'SCRAPLING_VENV=%s\n' "$VENV_DIR"
  exit 0
fi

cat <<EOF
本脚本不执行任何安装动作（技能包声明离线可用，不内置远程下载执行）。

目标虚拟环境：$VENV_DIR
$( [[ -x "$VENV_DIR/bin/python" ]] && echo "状态：已存在，可直接使用。" || echo "状态：尚未准备。按下面步骤在可联网机器上离线打包后安装。" )

步骤摘要（完整说明见本文件头部注释）：
  1) python3 -m venv "$VENV_DIR"
  2) 在可联网机器：pip download scrapling[fetchers] -d ./wheels
     拷入后：        "$VENV_DIR/bin/pip" install --no-index --find-links ./wheels 'scrapling[fetchers]'
  3) export SCRAPLING_VENV="$VENV_DIR"

未准备该运行时的影响：仅实时抓取模式返回 DISABLED；本地 1070 条数据集检索不受影响。
EOF
