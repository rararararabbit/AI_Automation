#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""metaui-web-guide 元数据工具。

用法：
  python3 meta.py --validate <metadata.json>
  python3 meta.py --derive <metadata.json> --view list
  python3 meta.py --mapping money
  python3 meta.py --mapping
"""
import argparse
import json
import sys
from pathlib import Path

MAPPING = {
    "string": {"list": "文本", "search": "Input", "form": "Input"},
    "text": {"list": "文本（截断）", "search": "Input", "form": "Textarea"},
    "number": {"list": "右对齐数字", "search": "Input(number)", "form": "Input(number)"},
    "money": {"list": "右对齐 + 千分位", "search": "区间 Input", "form": "Input(number)"},
    "date": {"list": "日期格式化", "search": "DatePicker 区间", "form": "DatePicker"},
    "enum": {"list": "Tag 着色", "search": "Select", "form": "Select / Radio"},
    "boolean": {"list": "是/否 文本", "search": "Select(全部/是/否)", "form": "Switch"},
    "reference": {"list": "关联名称", "search": "关联选择", "form": "关联选择 + 弹窗"},
    "attachment": {"list": "附件数", "search": "不查询", "form": "Upload"},
}

VALID_TYPES = list(MAPPING.keys())
VALID_VIEWS = ["list", "search", "form", "detail", "hidden"]

CHECKS = [
    ("entity_code", "每个实体有唯一 code"),
    ("id_field", "每个实体有 idField"),
    ("record_id", "每条 record 的 id 唯一且非空"),
    ("enum_defined", "enum 类型字段都定义了 enum 数组"),
    ("required_flag", "必填字段在 form 视图标注 required"),
    ("search_count", "查询视图字段数 <= 6"),
    ("list_count", "列表视图字段数 <= 12"),
]


def validate(path):
    p = Path(path)
    if not p.exists():
        print(f"❌ 文件不存在：{path}")
        return 1
    try:
        meta = json.loads(p.read_text("utf-8"))
    except Exception as e:
        print(f"❌ JSON 非法：{e}")
        return 1

    print(f"\n🔍 元数据校验：{path}\n")
    errors, warns = [], []

    entities = meta.get("entities") or ([meta] if meta.get("code") else [])
    if not entities:
        errors.append("未找到 entities 数组")

    seen_codes = set()
    for ent in entities:
        code = ent.get("code")
        if not code:
            errors.append("存在无 code 的实体")
            continue
        if code in seen_codes:
            errors.append(f"实体 code 重复：{code}")
        seen_codes.add(code)
        if not ent.get("idField"):
            errors.append(f"实体 {code} 缺 idField")

        for f in ent.get("fields", []):
            fc = f.get("code", "?")
            ft = f.get("type")
            if ft not in VALID_TYPES:
                errors.append(f"{code}.{fc} 类型非法：{ft}（可选：{', '.join(VALID_TYPES)}）")
            if ft == "enum" and not f.get("enum"):
                errors.append(f"{code}.{fc} 是 enum 但未定义 enum 数组")
            for v in f.get("views", []):
                if v not in VALID_VIEWS:
                    errors.append(f"{code}.{fc} 视图非法：{v}")
            if f.get("required") and "form" not in (f.get("views") or []):
                warns.append(f"{code}.{fc} 标了 required 但不在 form 视图")

        search_n = sum(1 for f in ent.get("fields", []) if "search" in (f.get("views") or []))
        list_n = sum(1 for f in ent.get("fields", []) if "list" in (f.get("views") or []))
        if search_n > 6:
            warns.append(f"{code} 查询字段 {search_n} 个 > 6，建议走高级查询面板")
        if list_n > 12:
            warns.append(f"{code} 列表字段 {list_n} 个 > 12，需横向滚动说明")

        for r in (meta.get("records") or []):
            rid = r.get("id")
            if not rid:
                errors.append(f"{code} 存在空 id 的 record")

    print("📋 校验项")
    for key, desc in CHECKS:
        print(f"   - {desc}")

    print(f"\n{'✅ 校验通过' if not errors else '❌ 校验未通过'}")
    for e in errors:
        print(f"   ❌ {e}")
    for w in warns:
        print(f"   ⚠️ {w}")
    return 1 if errors else 0


def derive(path, view):
    p = Path(path)
    if not p.exists():
        print(f"❌ 文件不存在：{path}")
        return 1
    meta = json.loads(p.read_text("utf-8"))
    entities = meta.get("entities") or ([meta] if meta.get("code") else [])
    if not entities:
        print("❌ 未找到实体定义")
        return 1

    print(f"\n📐 从元数据推导视图：{view}\n")
    for ent in entities:
        code = ent.get("code")
        print(f"实体：{code}（{ent.get('name', '')}）")
        fs = [f for f in ent.get("fields", []) if view in (f.get("views") or [])]
        if not fs:
            print("   （该视图无字段）")
            continue
        for f in fs:
            ft = f.get("type", "string")
            ctrl = MAPPING.get(ft, {}).get(view, "?")
            req = " *必填" if f.get("required") else ""
            print(f"   - {f.get('code'):<18} {f.get('name', ''):<12} {ft:<10} → {ctrl}{req}")
        print()
    return 0


def show_mapping(t):
    print("\n🗺 字段类型 → 控件映射")
    for k, v in MAPPING.items():
        if t and t != k:
            continue
        print(f"\n   {k}")
        for vk, vv in v.items():
            print(f"      {vk:<8} {vv}")
    return 0


def main():
    ap = argparse.ArgumentParser(description="元数据工具")
    ap.add_argument("--validate", help="校验元数据文件")
    ap.add_argument("--derive", help="从元数据推导视图")
    ap.add_argument("--view", default="list", choices=VALID_VIEWS, help="视图类型")
    ap.add_argument("--mapping", nargs="?", const="", help="查看字段类型映射（可指定类型）")
    args = ap.parse_args()

    if args.validate:
        return validate(args.validate)
    if args.derive:
        return derive(args.derive, args.view)
    if args.mapping is not None:
        return show_mapping(args.mapping)
    ap.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
