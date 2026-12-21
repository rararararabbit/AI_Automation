#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""uxmaster-adversarial-review 对审工具。

用法：
  python3 review.py --init --unit <页面单元> --pattern <模式> [-o 输出文件]
  python3 review.py --check <review.md>      校验 7 要素完整性
  python3 review.py --gate <review.md>       交付门禁判定
"""
import argparse
import re
import sys
from pathlib import Path

SEVERITIES = ("高", "中", "低")
FIELDS = ("严重度", "问题点", "依据", "修改建议", "影响范围", "验证口径", "关闭条件")

TEMPLATE = """# UXMaster 复审记录

## 审查输入

- 页面单元：`{unit}`
- 当前页面产物：{artifacts}
- 依赖记录：{deps}
- 命中的模式规范：`{pattern}`

## 问题列表

<!-- 每个问题必须包含 7 个字段，缺一不可：
     严重度 / 问题点 / 依据 / 修改建议 / 影响范围 / 验证口径 / 关闭条件
     注意：验证口径 = 怎么验（方法）；关闭条件 = 什么算过（判据） -->

### 问题 1

- 严重度：
- 问题点：
- 依据：
- 修改建议：
- 影响范围：
- 验证口径：
- 关闭条件：

## 回改结论

- 已关闭问题：
- 未关闭问题：
- 是否允许进入交付：
"""


def parse_review(text):
    """解析复审记录，返回问题列表。"""
    problems = []
    for m in re.finditer(r"^###\s+(问题\s*\d+)\s*$(.*?)(?=^###\s+问题|\Z)", text, re.M | re.S):
        title = m.group(1).strip()
        body = m.group(2)
        fields = {}
        for fm in re.finditer(r"^-\s*(严重度|问题点|依据|修改建议|影响范围|验证口径|关闭条件)\s*[:：]\s*(.*)$",
                              body, re.M):
            fields[fm.group(1)] = fm.group(2).strip()
        problems.append({"title": title, "fields": fields})
    return problems


def parse_closed(text):
    """解析回改结论里的已关闭问题。"""
    closed = set()
    m = re.search(r"^-\s*已关闭问题\s*[:：]\s*(.*?)(?=^-\s*未关闭问题|\Z)", text, re.M | re.S)
    if m:
        for pm in re.finditer(r"问题\s*(\d+)", m.group(1)):
            closed.add(int(pm.group(1)))
    return closed


def cmd_init(unit, pattern, artifacts, deps, out):
    body = TEMPLATE.format(
        unit=unit,
        pattern=pattern,
        artifacts=artifacts or "（待填：如 index.html / assets/ / data/mock.json）",
        deps=deps or "（待填：如 无构建依赖，纯静态原型）",
    )
    if out:
        Path(out).write_text(body, encoding="utf-8")
        print(f"✅ 已生成对审骨架：{out}")
    else:
        print(body)
    return 0


def cmd_check(path):
    p = Path(path)
    if not p.exists():
        print(f"❌ 文件不存在：{path}")
        return 1
    text = p.read_text(encoding="utf-8")
    problems = parse_review(text)

    if not problems:
        print("⚠️ 未解析到任何问题条目（格式需为 `### 问题 N`）")
        return 2

    print(f"\n🔍 问题条目完整性校验：{len(problems)} 条\n")
    bad = 0
    for pr in problems:
        missing = [f for f in FIELDS if not pr["fields"].get(f)]
        sev = pr["fields"].get("严重度", "")
        notes = []
        if sev and sev not in SEVERITIES:
            notes.append(f"严重度取值异常：{sev}（应为 高/中/低）")
        if missing:
            bad += 1
            print(f"  ❌ {pr['title']}：缺 {len(missing)} 项 → {', '.join(missing)}")
        else:
            print(f"  ✅ {pr['title']}：7 要素齐全（严重度={sev}）")
        for n in notes:
            print(f"     ⚠️ {n}")

    print(f"\n   完整 {len(problems) - bad}/{len(problems)}")
    if bad:
        print("   💡 缺「关闭条件」的问题无法判定关闭，会阻塞门禁")
    return 0 if bad == 0 else 2


def cmd_gate(path):
    p = Path(path)
    if not p.exists():
        print(f"❌ 文件不存在：{path}")
        return 1
    text = p.read_text(encoding="utf-8")
    problems = parse_review(text)
    if not problems:
        print("❌ 无问题条目，无法判定门禁")
        return 2

    closed = parse_closed(text)
    # 判定"接受此风险"
    risk_accepted = bool(re.search(r"接受此风险|接受风险|risk.?accepted", text, re.I))

    print(f"\n🚦 交付门禁判定\n")
    blockers, unresolved_mid, incomplete = [], [], []

    for i, pr in enumerate(problems, start=1):
        fields = pr["fields"]
        sev = fields.get("严重度", "")
        missing = [f for f in FIELDS if not fields.get(f)]
        n = int(re.search(r"\d+", pr["title"]).group()) if re.search(r"\d+", pr["title"]) else i

        if missing:
            incomplete.append((n, missing))
            print(f"  ⛔ 问题 {n}：字段不全（缺 {', '.join(missing)}）→ 无法判定")
            continue
        if n in closed:
            print(f"  ✅ 问题 {n}（{sev}）：已关闭")
            continue
        if sev == "高":
            blockers.append(n)
            print(f"  ⛔ 问题 {n}（高）：未关闭 → 阻塞")
        elif sev == "中":
            unresolved_mid.append(n)
            print(f"  ⚠️ 问题 {n}（中）：未关闭")
        else:
            print(f"  ⚠️ 问题 {n}（低）：未关闭（可带病交付，需记录）")

    print()
    if incomplete or blockers:
        verdict = "阻塞"
    elif unresolved_mid and not risk_accepted:
        verdict = "阻塞（中严重度未关闭且未记录接受风险）"
    elif unresolved_mid and risk_accepted:
        verdict = "有条件允许"
    else:
        verdict = "允许"

    print(f"🎯 是否允许进入交付：**{verdict}**")
    if blockers:
        print(f"   阻塞项：高严重度未关闭 → 问题 {', '.join(map(str, blockers))}")
    if incomplete:
        print(f"   阻塞项：字段不全 → 问题 {', '.join(str(n) for n, _ in incomplete)}")
    if unresolved_mid:
        print(f"   中严重度未关闭 → 问题 {', '.join(map(str, unresolved_mid))}")
        if not risk_accepted:
            print("   提示：显式写明「接受此风险」后可转为有条件允许")

    return 0 if verdict == "允许" else 2


def main():
    ap = argparse.ArgumentParser(description="UXMaster 对审工具")
    ap.add_argument("--init", action="store_true", help="生成对审骨架")
    ap.add_argument("--check", help="校验问题条目完整性")
    ap.add_argument("--gate", help="交付门禁判定")
    ap.add_argument("--unit", help="页面单元名")
    ap.add_argument("--pattern", help="命中的模式规范")
    ap.add_argument("--artifacts", help="当前页面产物")
    ap.add_argument("--deps", help="依赖记录")
    ap.add_argument("-o", "--out", help="输出文件")
    args = ap.parse_args()

    if args.init:
        if not args.unit:
            print("❌ --init 需要 --unit")
            return 1
        return cmd_init(args.unit, args.pattern or "（待填）", args.artifacts, args.deps, args.out)
    if args.check:
        return cmd_check(args.check)
    if args.gate:
        return cmd_gate(args.gate)
    ap.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
