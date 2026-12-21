#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ui-restore-guard 还原度守卫。

两层：
  L1 structure —— 纯 stdlib，结构级比对（区域/节点数/关键属性/文本/资源）
  L2 pixel     —— Playwright + 系统 Chrome 渲染后像素差分（需额外依赖）

用法：
  python3 guard.py --source A.html --target B.html --level structure
  python3 guard.py --source A.html --target B.html --level pixel --viewport 1280,1440
  python3 guard.py --source A.html --target B.html --level pixel --threshold 0.005
"""
import argparse
import json
import re
import sys
from pathlib import Path

# 严格零差异
THRESHOLD_PASS = 0.0

REGIONS = [
    ("查询区", r'data-ui="searchform"|class="[^"]*search[^"]*"'),
    ("工具栏", r'data-ui="toolbar"|class="[^"]*toolbar[^"]*"'),
    ("表格", r'<table[^>]*|data-ui="datatable"'),
    ("分页", r'data-ui="pagination"'),
    ("页签", r'role="tablist"|data-ui="tabs"'),
    ("树", r'data-ui="tree"'),
    ("审计", r'创建人|创建时间|修改人'),
]


# ---------------- L1 结构级 ----------------

def extract_features(html):
    t = html
    feats = {}
    for name, pat in REGIONS:
        feats[f"region:{name}"] = len(re.findall(pat, t, re.I))
    feats["nodes:table"] = len(re.findall(r"<table", t, re.I))
    feats["nodes:tr"] = len(re.findall(r"<tr", t, re.I))
    feats["nodes:th"] = len(re.findall(r"<th", t, re.I))
    feats["nodes:button"] = len(re.findall(r"<button", t, re.I))
    feats["nodes:input"] = len(re.findall(r"<input", t, re.I))
    feats["nodes:tab"] = len(re.findall(r'role="tab"', t, re.I))
    feats["attr:data-ui"] = len(re.findall(r"data-ui=", t))
    feats["attr:data-id"] = len(re.findall(r"data-id=", t))
    feats["text:title"] = (re.search(r"<title>(.*?)</title>", t, re.S) or [None, ""])[1].strip() if re.search(r"<title>(.*?)</title>", t, re.S) else ""
    feats["css:links"] = len(re.findall(r'<link[^>]+href="([^"]+\.css)"', t))
    feats["js:scripts"] = len(re.findall(r'<script[^>]+src="([^"]+)"', t))
    feats["img:refs"] = len(re.findall(r'<img[^>]+src="([^"]+)"', t))
    feats["remote:urls"] = len(re.findall(r"https?://", t))
    return feats


def compare_structure(src_html, tgt_html):
    a = extract_features(src_html)
    b = extract_features(tgt_html)
    print("\n📐 结构比对")
    same, diff = 0, []
    for k in sorted(set(a) | set(b)):
        va, vb = a.get(k, 0), b.get(k, 0)
        ok = va == vb
        same += ok
        if not ok:
            diff.append((k, va, vb))
        mark = "✅" if ok else "❌"
        show_a = va if not isinstance(va, str) else (va[:40] or "(空)")
        show_b = vb if not isinstance(vb, str) else (vb[:40] or "(空)")
        print(f"   {mark} {k:<18} 基准={show_a}  生成={show_b}")
    print(f"\n   结构一致项：{same}/{len(set(a) | set(b))}")
    return diff


def check_resources(pkg_dir):
    p = Path(pkg_dir)
    missing = []
    html = ""
    for f in p.glob("*.html"):
        html += f.read_text("utf-8", errors="ignore")
    refs = re.findall(r'(?:href|src)="((?!https?://|#|data:)([^"]+))"', html)
    for ref, _ in refs:
        if not ref.strip():
            continue
        if not (p / ref).exists():
            missing.append(ref)
    if missing:
        print(f"\n   ❌ 缺失资源 {len(missing)} 个")
        for m in missing[:10]:
            print(f"      - {m}")
    else:
        print(f"\n   ✅ 资源引用完整（{len(refs)} 个本地引用均存在）")
    return missing


# ---------------- L2 像素级 ----------------

def find_python_with_playwright():
    """在本机常见解释器里找一个装了 playwright 的，返回其路径。"""
    import glob
    import subprocess

    import os
    candidates = []
    for name in ("PROTOTYPE_BUILDER_PYTHON", "PROTOTYPE_BUILDER_PY", "BIP_PROTOTYPE_BUILDER_PYTHON", "BIP_PROTOTYPE_BUILDER_PY", "YONDESIGN_PYTHON", "UXSMART_PY"):
        env_py = os.environ.get(name)
        if env_py:
            candidates.append(env_py)
    candidates += [sys.executable, "/usr/bin/python3", "/opt/homebrew/bin/python3", "/usr/local/bin/python3"]

    seen = set()
    for py in candidates:
        if py in seen or not Path(py).exists():
            continue
        seen.add(py)
        try:
            r = subprocess.run(
                [py, "-c", "import playwright, PIL"],
                capture_output=True, timeout=20,
            )
            if r.returncode == 0:
                return py
        except Exception:
            continue
    return None


def pixel_compare(source, target, viewports, threshold, outdir):
    if threshold != 0:
        print('❌ 当前验收仅允许 --threshold 0（严格 RGBA 零差异）')
        return 2
    sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'scripts'))
    from parity import compare_images
    try:
        from playwright.sync_api import sync_playwright
        from PIL import Image, ImageChops
    except ImportError as e:
        print(f"\n❌ 像素级比对需要依赖：{e}")
        alt = find_python_with_playwright()
        if alt:
            print(f"   本机已装在别处，改用该解释器即可：")
            print(f"   {alt} {Path(__file__).resolve()} --source ... --target ... --level pixel")
        else:
            print("   准备方式见 references/offline-runtime.md：本包不内置远程安装，需在有软件源的机器上离线打包 playwright/pillow 与浏览器内核后安装")
        print("\n   降级建议：先跑 --level structure（纯 stdlib，无依赖）")
        return 2

    chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    launch_kwargs = {}
    if Path(chrome).exists():
        launch_kwargs["executable_path"] = chrome

    out = Path(outdir)
    out.mkdir(parents=True, exist_ok=True)
    results = []

    with sync_playwright() as pw:
        browser = pw.chromium.launch(**launch_kwargs)
        for w in viewports:
            shots = {}
            for tag, page_path in (("source", source), ("target", target)):
                ctx = browser.new_context(viewport={"width": w, "height": 1000}, device_scale_factor=1)
                pg = ctx.new_page()
                pg.goto(f"file://{Path(page_path).resolve()}", wait_until="load", timeout=20000)
                pg.wait_for_timeout(3000)
                pg.evaluate("window.dispatchEvent(new Event('resize'))")
                pg.wait_for_timeout(500)
                png = out / f"{tag}-{w}.png"
                pg.screenshot(path=str(png), full_page=False)
                shots[tag] = png
                ctx.close()

            diff_png = out / f"diff-{w}.png"
            try:
                measurement = compare_images(shots["source"], shots["target"], diff_png)
                ratio = measurement['diffPixels'] / measurement['totalPixels']
                verdict = measurement['status']
            except (OSError, ValueError) as error:
                print(f"   ❌ 视口 {w}: {error}")
                ratio, verdict = 1.0, 'FAIL'
            results.append((w, ratio, verdict, diff_png))

        browser.close()

    print("\n🖼 像素比对")
    for w, ratio, verdict, dp in results:
        mark = {"PASS": "✅", "NEAR": "⚠️", "FAIL": "❌"}[verdict]
        print(f"   {mark} @{w:<6} 差异 {ratio * 100:.2f}%  ({verdict})")
        print(f"      差分图：{dp}")

    passed = sum(1 for r in results if r[2] == "PASS")
    print(f"\n   通过视口：{passed}/{len(results)}")
    return 0 if passed == len(results) and results else 2


# ---------------- 归因 ----------------

ATTRIBUTION = [
    (r"remote:urls", "存在远程 URL → 离线包会缺资源，导致整页样式/字体回退"),
    (r"nodes:table", "表格数量不同 → 模板命中错误或数据为空"),
    (r"nodes:tr", "表格行数不同 → 数据集 records 条数不一致"),
    (r"nodes:th", "列头数不同 → 列定义（columns）顺序或数量不一致"),
    (r"attr:data-ui", "data-ui 数量不同 → 行为模块注册缺失，交互会失效"),
    (r"attr:data-id", "data-id 数量不同 → 记录 id 缺失或行未渲染"),
    (r"region:页签", "页签缺失 → 详情页 tabs 配置未生效"),
    (r"region:审计", "审计字段缺失 → 详情页未走标准详情模板"),
]


def attribute(diff):
    if not diff:
        print("\n🔍 差异定位：无结构差异")
        return
    print("\n🔍 差异定位")
    for k, va, vb in diff:
        reason = "数量/内容不一致"
        for pat, desc in ATTRIBUTION:
            if re.search(pat, k):
                reason = desc
                break
        print(f"   - {k}：基准={va} 生成={vb}")
        print(f"     → {reason}")


def main():
    ap = argparse.ArgumentParser(description="还原度守卫")
    ap.add_argument("--source", required=True, help="基准 HTML")
    ap.add_argument("--target", required=True, help="生成 HTML")
    ap.add_argument("--level", default="structure", choices=["structure", "pixel"])
    ap.add_argument("--viewport", default="1280,1440", help="像素级视口，逗号分隔")
    ap.add_argument("--threshold", type=float, default=THRESHOLD_PASS, help="严格模式，必须为 0")
    ap.add_argument("--outdir", default="/tmp/ui-restore-guard", help="差分图输出目录")
    args = ap.parse_args()

    src, tgt = Path(args.source), Path(args.target)
    if not src.exists() or not tgt.exists():
        print("❌ --source / --target 文件不存在")
        return 1

    src_html = src.read_text("utf-8", errors="ignore")
    tgt_html = tgt.read_text("utf-8", errors="ignore")

    diff = compare_structure(src_html, tgt_html)
    missing = check_resources(tgt.parent)
    attribute(diff)

    if args.level == "structure":
        ok = not diff and not missing
        print(f"\n🎯 还原判定：{'PASS' if ok else 'FAIL'}（结构级）")
        if ok:
            print("   提示：结构级通过不等于像素级通过，建议再跑 --level pixel")
        return 0 if ok else 2

    vps = [int(v) for v in args.viewport.split(",") if v.strip()]
    rc = pixel_compare(src, tgt, vps, args.threshold, args.outdir)
    # Source HTML counts are diagnostic: a framework migration can render the same pixels.
    ok = (rc == 0) and not missing
    print(f"\n🎯 还原判定：{'PASS' if ok else 'FAIL'}")
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
