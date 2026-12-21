#!/usr/bin/env bash
# [PLACEHOLDER] examples/real-pages/verify.sh — 薄壳，转发到根 verify.sh（L1-L5 硬约束）
SKILL_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
exec bash "$SKILL_ROOT/verify.sh" "$@"
