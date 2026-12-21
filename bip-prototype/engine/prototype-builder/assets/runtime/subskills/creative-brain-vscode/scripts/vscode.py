#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""creative-brain-vscode 开发者工具视觉方向。

用法：
  python3 vscode.py --scenario cli --mode dark,light
  python3 vscode.py --semantic keyword --mode dark
  python3 vscode.py --contrast "#1E1E1E" "#D4D4D4"
  python3 vscode.py --list
"""
import argparse
import sys

SEMANTIC = {
    "keyword":  ("关键字", "#C586C0", "#0000FF"),
    "string":   ("字符串", "#CE9178", "#A31515"),
    "comment":  ("注释",   "#6A9955", "#008000"),
    "number":   ("数字",   "#B5CEA8", "#098658"),
    "function": ("函数名", "#DCDCAA", "#795E26"),
    "variable": ("变量名", "#9CDCFE", "#001080"),
    "type":     ("类型",   "#4EC9B0", "#267F99"),
    "error":    ("错误",   "#F14C4C", "#E51400"),
    "warning":  ("警告",   "#CCA700", "#BF8803"),
    "success":  ("成功",   "#89D185", "#388A34"),
}

SCENARIOS = {
    "ide": {
        "name": "IDE 编辑器",
        "bg":   {"dark": "#1E1E1E", "light": "#FFFFFF"},
        "fg":   {"dark": "#D4D4D4", "light": "#1E1E1E"},
        "line": {"dark": "#2D2D2D", "light": "#E5E5E5"},
        "accent": {"dark": "#0E639C", "light": "#007ACC"},
        "notes": [
            "背景不用纯黑，深灰更护眼",
            "行高 1.5-1.6，行号列右对齐",
            "当前行高亮用极低对比背景",
        ],
    },
    "cli": {
        "name": "CLI 命令行",
        "bg":   {"dark": "#1E1E1E", "light": "#F5F5F5"},
        "fg":   {"dark": "#CCCCCC", "light": "#333333"},
        "line": {"dark": "#333333", "light": "#DDDDDD"},
        "accent": {"dark": "#4EC9B0", "light": "#267F99"},
        "notes": [
            "提示符用语义色区分状态",
            "日志分级 ERROR 红 / WARN 黄 / INFO 默认 / DEBUG 灰",
            "进度条主色填充 + 低对比轨道",
            "可点击链接主色 + 下划线",
        ],
    },
    "terminal": {
        "name": "终端主题",
        "bg":   {"dark": "#2D2A2E", "light": "#FAFAFA"},
        "fg":   {"dark": "#FCFCFA", "light": "#2D2A2E"},
        "line": {"dark": "#403E41", "light": "#E0E0E0"},
        "accent": {"dark": "#A9DC76", "light": "#3F8F3F"},
        "notes": [
            "16 色 ANSI 调色板需全部定义",
            "目录、可执行文件、压缩包各有独立色",
            "背景与前景对比度 >= 7:1（长时间注视）",
        ],
    },
    "console": {
        "name": "日志控制台",
        "bg":   {"dark": "#181818", "light": "#FFFFFF"},
        "fg":   {"dark": "#B0B0B0", "light": "#404040"},
        "line": {"dark": "#282828", "light": "#EEEEEE"},
        "accent": {"dark": "#569CD6", "light": "#1A73E8"},
        "notes": [
            "等宽字体，禁止比例字体",
            "日志等级色块左置，可扫读",
            "时间戳统一灰色低对比",
        ],
    },
}


def srgb(c):
    c = c / 255
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def luminance(hexcolor):
    h = hexcolor.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    return 0.2126 * srgb(r) + 0.7152 * srgb(g) + 0.0722 * srgb(b)


def contrast(c1, c2):
    l1, l2 = luminance(c1), luminance(c2)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def show_scenario(key, modes):
    s = SCENARIOS.get(key)
    if not s:
        print(f"❌ 未找到场景：{key}")
        print(f"   可用：{', '.join(SCENARIOS)}")
        return 1
    print(f"\n🎯 场景：{s['name']}\n")
    for m in modes:
        print(f"   [{m}] 令牌集")
        for k in ("bg", "fg", "line", "accent"):
            v = s[k].get(m)
            if v:
                print(f"      --vscode-{k:<8} {v}")
        if m == "dark":
            c = contrast(s["bg"]["dark"], s["fg"]["dark"])
        else:
            c = contrast(s["bg"]["light"], s["fg"]["light"])
        flag = "✅ AA" if c >= 4.5 else ("✅ AA-large" if c >= 3 else "❌ 不足")
        print(f"      正文对比度 {c:.2f}:1  {flag}")
        print()
    print("📐 布局要点")
    for n in s["notes"]:
        print(f"   - {n}")
    return 0


def show_semantic(key, mode):
    if key and key not in SEMANTIC:
        print(f"❌ 未找到语义色：{key}")
        print(f"   可用：{', '.join(SEMANTIC)}")
        return 1
    print(f"\n🎨 语义色板（mode={mode}）\n")
    print(f"   {'类别':<10} {'名称':<10} {'深色':<10} {'浅色':<10}")
    for k, (name, dark, light) in SEMANTIC.items():
        if key and k != key:
            continue
        print(f"   {k:<10} {name:<10} {dark:<10} {light:<10}")
    return 0


def main():
    ap = argparse.ArgumentParser(description="开发者工具视觉方向")
    ap.add_argument("--scenario", choices=list(SCENARIOS), help="场景")
    ap.add_argument("--semantic", nargs="?", const="", help="语义色（可指定类别）")
    ap.add_argument("--mode", default="dark,light", help="模式，逗号分隔")
    ap.add_argument("--contrast", nargs=2, metavar=("FG", "BG"), help="对比度计算")
    ap.add_argument("--list", action="store_true")
    args = ap.parse_args()

    if args.list:
        print("\n📚 场景清单")
        for k, v in SCENARIOS.items():
            print(f"   {k:<12} {v['name']}")
        return 0
    if args.contrast:
        fg, bg = args.contrast
        c = contrast(fg, bg)
        flag = "✅ AA（正文 4.5:1）" if c >= 4.5 else ("✅ AA-large（3:1）" if c >= 3 else "❌ 不足")
        print(f"\n   对比度 {fg} on {bg} = {c:.2f}:1")
        print(f"   判定：{flag}")
        return 0
    if args.scenario:
        return show_scenario(args.scenario, [m.strip() for m in args.mode.split(",")])
    if args.semantic is not None:
        return show_semantic(args.semantic, args.mode.split(",")[0])
    ap.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
