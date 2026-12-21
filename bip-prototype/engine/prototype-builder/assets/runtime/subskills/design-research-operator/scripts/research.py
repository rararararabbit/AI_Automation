#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""design-research-operator 离线证据检索。

**不发起任何网络请求**，只读本地 design-intelligence 数据集。

用法：
  python3 research.py --query "enterprise color"
  python3 research.py --query "sans-serif" --dataset typography
  python3 research.py --catalog
  python3 research.py --query "card vs table" --evidence
"""
import argparse
import csv
import json
import os
import re
import sys
from pathlib import Path

# 候选搜索根：BIP环境变量 > 旧变量兼容 > 随包分发形态
#              > 本 skill 同级旧目录兼容。
SKILL_ROOT_CANDIDATES = [
    Path(__file__).resolve().parents[3],
    Path(__file__).resolve().parents[2] / "ux-yondesign-tailwind",
]

DATASETS = [
    "colors", "typography", "charts", "icons", "motion", "landing",
    "products", "app-interface", "ui-reasoning", "ux-guidelines", "styles",
]


def find_data_dir():
    """按优先级定位 design-intelligence/data：
    1) 环境变量 PROTOTYPE_BUILDER_RUNTIME_ROOT
    2) 旧变量 BIP_PROTOTYPE_BUILDER_RUNTIME_ROOT / YONDESIGN_RUNTIME_ROOT / UXSMART_SKILL_ROOT（只读兼容）
    3) 随包及历史目录
    """
    roots = []
    for name in ("PROTOTYPE_BUILDER_RUNTIME_ROOT", "BIP_PROTOTYPE_BUILDER_RUNTIME_ROOT", "YONDESIGN_RUNTIME_ROOT", "UXSMART_SKILL_ROOT"):
        env_root = os.environ.get(name)
        if env_root:
            roots.append(Path(env_root))
    roots.extend(SKILL_ROOT_CANDIDATES)

    for root in roots:
        d = root / "design-intelligence" / "data"
        if d.is_dir():
            return d
    return None


def read_csv(path, limit=None):
    rows = []
    try:
        with open(path, newline="", encoding="utf-8", errors="ignore") as f:
            for r in csv.DictReader(f):
                rows.append(r)
                if limit and len(rows) >= limit:
                    break
    except Exception:
        pass
    return rows


def show_catalog(data_dir):
    print(f"\n📚 本地数据集：{data_dir}\n")
    print(f"   {'数据集':<20} {'条目数':>8}")
    total = 0
    for name in DATASETS:
        p = data_dir / f"{name}.csv"
        if not p.exists():
            continue
        n = len(read_csv(p))
        total += n
        print(f"   {name:<20} {n:>8}")
    print(f"   {'---':<20} {'---':>8}")
    print(f"   {'TOTAL':<20} {total:>8}")
    print("\n   注：本 Skill 不联网，证据仅来自以上本地文件。")
    return 0


def search(data_dir, query, dataset=None, evidence=False, limit=8):
    names = [dataset] if dataset else DATASETS
    q = query.lower()
    tokens = [t for t in re.split(r"[\s,，、]+", q) if t]

    all_hits = []
    for name in names:
        p = data_dir / f"{name}.csv"
        if not p.exists():
            continue
        for idx, row in enumerate(read_csv(p), start=2):  # 1 是表头
            blob = " ".join(str(v) for v in row.values()).lower()
            score = 0
            for t in tokens:
                if t in blob:
                    score += 1
            if score:
                all_hits.append((score, name, idx, row))

    if not all_hits:
        print(f"\n⚠️ 本地数据集无此条目：「{query}」")
        print("   建议：")
        print("   1) 换更通用的关键词重试")
        print(f"   2) 或由人工补充到 {data_dir}")
        print("   3) 本 Skill 不会联网抓取")
        return 0

    all_hits.sort(key=lambda x: -x[0])
    hits = all_hits[:limit]

    print(f"\n🔍 检索命中：{len(all_hits)} 条（显示前 {len(hits)} 条）")
    print(f"   关键词：{query}\n")

    for score, name, idx, row in hits:
        # 取前几个非空字段做摘要
        items = [(k, v) for k, v in row.items() if v and str(v).strip()]
        head = " | ".join(f"{k}={v}" for k, v in items[:4])
        if len(head) > 160:
            head = head[:157] + "..."
        print(f"   [{name}#{idx}] {head}")

    if evidence:
        print(f"\n📎 证据来源（可人工核对）")
        seen = set()
        for _, name, idx, _ in hits:
            if name in seen:
                continue
            seen.add(name)
            print(f"   {data_dir}/{name}.csv  行 {idx}")
    else:
        print(f"\n   加 --evidence 可输出来源文件与行号。")

    return 0


def main():
    ap = argparse.ArgumentParser(description="离线设计调研（不联网）")
    ap.add_argument("--query", help="检索关键词")
    ap.add_argument("--dataset", choices=DATASETS, help="限定数据集")
    ap.add_argument("--catalog", action="store_true", help="列出数据集与条目数")
    ap.add_argument("--evidence", action="store_true", help="输出证据来源文件与行号")
    ap.add_argument("--limit", type=int, default=8, help="显示条数（默认 8）")
    args = ap.parse_args()

    data_dir = find_data_dir()
    if not data_dir:
        print("❌ 未找到 原型构建师运行时（design-intelligence 数据集）")
        print("   请安装完整 原型构建师技能包，或设置 PROTOTYPE_BUILDER_RUNTIME_ROOT 指向运行根（随包形态为 assets/runtime/）")
        return 1

    if args.catalog:
        return show_catalog(data_dir)
    if args.query:
        return search(data_dir, args.query, args.dataset, args.evidence, args.limit)
    ap.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
