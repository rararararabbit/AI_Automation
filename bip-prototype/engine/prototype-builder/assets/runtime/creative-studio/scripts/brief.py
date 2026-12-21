#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
brief.py — 创意资产「设计规格 + 生图提示词」生成器（零 API 依赖）

背景：原版 ui-ux-pro-max 的 logo/icon/CIP generate.py 硬依赖 Gemini API
      （需 GEMINI_API_KEY）。本脚本提供等价的**无依赖通道**：
      复用同一套 BM25 数据与检索结果，输出结构化设计规格 + 可直接投喂
      任意生图模型（ImageGen / SD / MJ）的 prompt。
      有 key 时仍可用原 generate.py 直出图片。

用法：
  python3 brief.py --type logo --brand "TechFlow" --industry tech --style minimalist
  python3 brief.py --type icon --query "settings gear" --style outlined
  python3 brief.py --type cip  --brand "Acme" --industry finance --deliverable "business card"
  python3 brief.py --type logo --brand "X" --json

输出：Markdown 规格卡 + IMAGE PROMPT 段（--json 时输出结构化 JSON）
"""

import argparse
import importlib.util
import json
import sys
from pathlib import Path

HERE = Path(__file__).parent
STUDIO = HERE.parent


def load_core(module):
    """动态载入 logo/icon/cip 的 core.py（BM25 引擎）"""
    path = STUDIO / module / "scripts" / "core.py"
    if not path.exists():
        raise SystemExit(f"未找到引擎：{path}")
    spec = importlib.util.spec_from_file_location(f"core_{module}", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def search(core, domain, query, max_results=2):
    """原版 core 签名：search(query, domain=None, max_results=3) —— 注意 query 在前"""
    try:
        return core.search(query, domain, max_results)
    except TypeError:
        pass
    try:
        return core.search(query, domain)
    except TypeError:
        pass
    return core.search(query)


def norm(res):
    """统一结果为 list[dict]"""
    if res is None:
        return []
    if isinstance(res, dict):
        if "results" in res:
            return res["results"]
        if "error" in res:
            return []
        return [res]
    if isinstance(res, list):
        return res
    return []


def kv(rows, *keys):
    out = []
    for r in rows:
        for k in keys:
            v = r.get(k)
            if v:
                out.append(f"{k}: {v}")
        break  # 只取首条，避免刷屏
    return out


def build_logo(args):
    core = load_core("logo")
    style_rows = norm(search(core, "style", f"{args.style or ''} {args.query or ''}".strip()))
    color_rows = norm(search(core, "color", args.industry or args.query or "modern"))
    ind_rows = norm(search(core, "industry", args.industry or args.query or "technology"))

    s = style_rows[0] if style_rows else {}
    c = color_rows[0] if color_rows else {}
    i = ind_rows[0] if ind_rows else {}

    brand = args.brand or "the brand"
    prompt = (
        f"Professional logo for \"{brand}\". "
        f"Style: {s.get('Style Name', args.style or 'minimalist')} "
        f"({s.get('Keywords', 'clean, modern')}). "
        f"Colors: {c.get('Primary Hex', '')} {c.get('Secondary Hex', '')} {c.get('Accent Hex', '')}".strip()
        + f". Background: {c.get('Background Hex', 'transparent')}. "
        f"Typography: {s.get('Typography', 'geometric sans-serif')}. "
        f"Effects: {s.get('Effects', 'flat, no gradient')}. "
        "Vector, centered composition, generous whitespace, white background, "
        "high contrast, scalable, no text errors, 4K."
    )
    return {
        "type": "logo",
        "brand": brand,
        "spec": {
            "style": s.get("Style Name"), "style_keywords": s.get("Keywords"),
            "typography": s.get("Typography"), "effects": s.get("Effects"),
            "best_for": s.get("Best For"), "avoid_for": s.get("Avoid For"),
            "palette": {
                "primary": c.get("Primary Hex"), "secondary": c.get("Secondary Hex"),
                "accent": c.get("Accent Hex"), "background": c.get("Background Hex"),
                "text": c.get("Text Hex"), "psychology": c.get("Psychology"),
            },
            "industry": i.get("Industry"), "recommended_styles": i.get("Recommended Styles"),
        },
        "prompt": prompt,
        "avoid": [s.get("Avoid For"), c.get("Avoid For")],
    }


def build_icon(args):
    q = args.query or args.style or "settings"
    styles_csv = STUDIO / "icon" / "data" / "styles.csv"
    style_hint = args.style or "outlined"
    if styles_csv.exists():
        import csv as _csv
        with styles_csv.open(encoding="utf-8") as f:
            rows = list(_csv.DictReader(f))
        for r in rows:
            if args.style and args.style.lower() in (r.get("Style Name", "") + r.get("Keywords", "")).lower():
                style_hint = r.get("Style Name", style_hint)
                break
        else:
            if rows:
                style_hint = args.style or rows[0].get("Style Name", style_hint)
    prompt = (
        f"Icon of {q}. Style: {style_hint}. "
        f"Color: {args.color or 'monochrome #111827'}. "
        "Single glyph, centered, 24px grid, 2px consistent stroke weight, "
        "rounded caps, flat, no shadows, no gradients, no background, "
        "pixel-aligned, minimal, SVG-clean silhouette."
    )
    return {
        "type": "icon",
        "query": q,
        "spec": {"style": style_hint, "color": args.color or "#111827",
                 "sizes": "16/24/32/48", "format": "SVG"},
        "prompt": prompt,
        "avoid": ["no text", "no 3D", "no photorealism"],
    }


def build_cip(args):
    core = load_core("cip")
    q = args.deliverable or args.query or "business card"
    deliv = norm(search(core, "deliverable", q))
    style_rows = norm(search(core, "style", args.style or args.industry or "corporate"))
    ind = norm(search(core, "industry", args.industry or "corporate"))

    d = deliv[0] if deliv else {}
    s = style_rows[0] if style_rows else {}

    brand = args.brand or "the brand"
    prompt = (
        f"Corporate identity mockup: {d.get('Deliverable', q)} for \"{brand}\". "
        f"Style: {s.get('Style Name', 'corporate')} ({s.get('Keywords', 'professional, clean')}). "
        f"Colors: {s.get('Primary Colors', '')} {s.get('Secondary Colors', '')}".strip()
        + f". Materials: {s.get('Materials', 'premium matte paper')}. "
        f"Finishes: {s.get('Finishes', 'matte laminate')}. "
        f"Mockup context: {d.get('Mockup Context', 'studio shot, soft shadow')}. "
        "Photorealistic product photography, 3/4 angle, soft studio lighting, "
        "neutral background, high detail, 4K."
    )
    return {
        "type": "cip",
        "brand": brand,
        "spec": {
            "deliverable": d.get("Deliverable"), "dimensions": d.get("Dimensions"),
            "file_format": d.get("File Format"), "logo_placement": d.get("Logo Placement"),
            "color_usage": d.get("Color Usage"), "typography": d.get("Typography Notes"),
            "style": s.get("Style Name"), "materials": s.get("Materials"),
            "finishes": s.get("Finishes"),
            "best_practices": d.get("Best Practices"),
        },
        "prompt": prompt,
        "avoid": [d.get("Avoid"), s.get("Avoid For")],
    }


def render_md(b):
    L = [f"## {b['type'].upper()} Design Brief"
         + (f" — {b.get('brand')}" if b.get("brand") else "")]
    L.append("")
    L.append("### Spec")
    for k, v in (b.get("spec") or {}).items():
        if isinstance(v, dict):
            L.append(f"- **{k}**")
            for k2, v2 in v.items():
                if v2:
                    L.append(f"  - {k2}: {v2}")
        elif v:
            L.append(f"- **{k}:** {v}")
    av = [a for a in (b.get("avoid") or []) if a]
    if av:
        L.append("")
        L.append("### Avoid")
        for a in av:
            L.append(f"- {a}")
    L.append("")
    L.append("### IMAGE PROMPT")
    L.append("```")
    L.append(b["prompt"])
    L.append("```")
    L.append("")
    L.append("> 无 Gemini key 也能用：把上面的 IMAGE PROMPT 交给任意生图工具即可。")
    L.append("> 有 GEMINI_API_KEY 时，可直接跑原版 `generate.py` 出图。")
    return "\n".join(L)


def main():
    ap = argparse.ArgumentParser(description="创意资产生成规格（零 API 依赖）")
    ap.add_argument("--type", "-t", required=True, choices=["logo", "icon", "cip"])
    ap.add_argument("--query", "-q")
    ap.add_argument("--brand")
    ap.add_argument("--industry")
    ap.add_argument("--style")
    ap.add_argument("--deliverable")
    ap.add_argument("--color")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    if not (a.query or a.brand or a.industry or a.style or a.deliverable):
        print("请至少提供 --query / --brand / --industry / --style 之一")
        return 1

    b = {"logo": build_logo, "icon": build_icon, "cip": build_cip}[a.type](a)
    print(json.dumps(b, ensure_ascii=False, indent=2) if a.json else render_md(b))
    return 0


if __name__ == "__main__":
    sys.exit(main())
