#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""tinper-debug-process 故障定位脚本。

用法：
  python3 diagnose.py --symptom "点击无反应"
  python3 diagnose.py --package <交付包目录>
  python3 diagnose.py --list
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path

SYMPTOMS = {
    "白屏": {
        "cause": "脚本报错 / type=module 被 file:// 拦截 / 数据缺失",
        "steps": [
            "打开控制台看是否有 CORS 报错 → 若有，去掉 <script type=\"module\">",
            "确认 assets/js/core/delegate.js 存在且第一个加载",
            "确认 <script id=\"delivery-data\"> 存在",
        ],
        "fix": "去掉 module 类型或起本地服务；补齐 delegate.js；补 delivery-data",
    },
    "样式丢失": {
        "cause": "CSS 404（路径大小写）/ 令牌未注入",
        "steps": [
            "确认 tokens.css → tailwind.css → app.css 三者按序引入",
            "确认 tokens.css 里有 --brand-* 变量",
            "确认 data-theme 挂在 <body> 或 <html>",
        ],
        "fix": "修正文件名大小写；注入主题令牌；把 data-theme 挂到 body",
    },
    "点击无反应": {
        "cause": "data-action 未注册 / delegate.js 未加载 / 属性拼写错",
        "steps": [
            "确认 delegate.js 已加载且第一个",
            "确认 data-ui 值拼写与注册模块名一致",
            "确认 data-action 的值在动作表里已注册",
        ],
        "fix": "检查注册与加载顺序；对齐 data-ui / data-action 拼写",
    },
    "表格空": {
        "cause": "dataset 键名不匹配 / JSON 非法",
        "steps": [
            "确认 delivery-data 的 JSON 合法（无尾逗号、无单引号）",
            "确认数据键名与模板 model.json 的 dataset 一致",
        ],
        "fix": "修复 JSON；对齐 dataset 键名",
    },
    "行错乱": {
        "cause": "record 缺 id 或 id 重复",
        "steps": ["遍历 records，确认每条有唯一非空字符串 id"],
        "fix": "补齐唯一 id",
    },
    "图标空白": {
        "cause": "SVG sprite id 不匹配 / 外链被拦截",
        "steps": [
            "确认 sprite 内联在 HTML 里（离线包不能外链）",
            "确认 <use href=\"#icon-xxx\"> 与 <symbol id> 一致",
        ],
        "fix": "内联 sprite；对齐 symbol id",
    },
    "主题色不对": {
        "cause": "data-theme 挂错元素 / 硬编码色值覆盖令牌",
        "steps": [
            "确认 data-theme=\"red\"|\"blue\" 挂到 <body>",
            "搜页面内是否有硬编码色值（#xxx / rgb(）",
        ],
        "fix": "挂到 body；改用令牌变量",
    },
    "分页越界": {
        "cause": "切换数据源未重置页码",
        "steps": ["切换树节点/查询条件时确认重置到第一页"],
        "fix": "重置 page 到 1",
    },
}


# 中英别名：支持用英文描述查症状（原版只有中文 key）
ALIASES = {
    "白屏":     ["white screen", "blank", "blank page", "空白", "打不开", "白屏"],
    "样式丢失": ["style", "styles lost", "no css", "css missing", "没样式", "样式丢失", "乱了"],
    "点击无反应": ["click", "no response", "not working", "click not working", "点不动", "点击无反应", "交互失效"],
    "表格空":   ["empty table", "no data", "table empty", "表格没数据", "表格空", "无数据"],
    "行错乱":   ["row mismatch", "wrong row", "row disorder", "错行", "行错乱", "行错位"],
    "图标空白": ["icon missing", "no icon", "icon blank", "图标不显示", "图标空白"],
    "主题色不对": ["wrong theme", "theme color", "color wrong", "主题不对", "主题色不对", "颜色不对"],
    "分页越界": ["pagination", "page out of range", "分页错误", "分页越界", "页码越界"],
}


def match_symptom(q):
    raw = q.strip()
    low = raw.lower()
    # 1) 精确匹配中文 key
    if raw in SYMPTOMS:
        return raw
    # 2) 英文/中文别名匹配（子串，双向）
    for key, aliases in ALIASES.items():
        for a in aliases:
            al = a.lower()
            if al == low or al in low or low in al:
                return key
    # 3) 字符级模糊（中文场景）
    best, score = None, 0
    for k in SYMPTOMS:
        s = sum(1 for ch in raw if ch in k)
        if s > score:
            best, score = k, s
    return best


def show_symptom(q):
    key = match_symptom(q)
    if not key:
        print(f"❌ 未匹配到症状：{q}")
        print(f"   可用症状：{', '.join(SYMPTOMS)}")
        return 1
    s = SYMPTOMS[key]
    print(f"\n🔍 症状：{key}")
    print(f"   最可能原因：{s['cause']}\n")
    print("📋 定位步骤")
    for i, st in enumerate(s["steps"], 1):
        print(f"   {i}. {st}")
    print(f"\n🔧 修复：{s['fix']}")
    return 0


def check_package(pkg):
    p = Path(pkg)
    if not p.is_dir():
        print(f"❌ 目录不存在：{pkg}")
        return 1

    print(f"\n🩺 静态自检：{pkg}\n")
    issues = 0

    htmls = list(p.glob("*.html"))
    if not htmls:
        print("   ❌ 无 HTML 入口")
        return 1
    entry = p / "index.html"
    if not entry.exists():
        entry = htmls[0]
    text = entry.read_text("utf-8", errors="ignore")

    # 1 CSS 三件套
    for css in ["tokens.css", "tailwind.css", "app.css"]:
        ok = css in text
        if not ok:
            issues += 1
        print(f"   {'✅' if ok else '❌'} CSS 引入 {css}")

    # 2 delegate.js 位置
    m_delegate = re.search(r'<script[^>]*delegate\.js', text)
    m_first = re.search(r'<script[^>]*src="([^"]+)"', text)
    ok = bool(m_delegate and m_first and "delegate" in m_first.group(1))
    if not ok:
        issues += 1
    print(f"   {'✅' if ok else '❌'} delegate.js 首个加载")

    # 3 type=module
    has_module = 'type="module"' in text or "type='module'" in text
    if has_module:
        issues += 1
    print(f"   {'✅' if not has_module else '❌'} 无 type=module（file:// 会被 CORS 拦截）")

    # 4 delivery-data
    m = re.search(r'<script[^>]*id="delivery-data"[^>]*>(.*?)</script>', text, re.S)
    if not m:
        issues += 1
        print("   ❌ 缺 delivery-data 脚本块")
    else:
        try:
            data = json.loads(m.group(1).strip())
            keys = list(data.keys())
            print(f"   ✅ delivery-data 合法（键：{', '.join(keys[:5])}）")
            # id 唯一性
            for k in keys:
                recs = (data[k] or {}).get("records") if isinstance(data[k], dict) else None
                if isinstance(recs, list) and recs:
                    ids = [r.get("id") for r in recs if isinstance(r, dict)]
                    bad = len(ids) - len(set(ids))
                    empty = sum(1 for i in ids if not i)
                    if bad or empty:
                        issues += 1
                        print(f"   ❌ 数据集 {k}：重复 id {bad} 个 / 空 id {empty} 个")
                    else:
                        print(f"   ✅ 数据集 {k}：{len(ids)} 条记录 id 唯一")
        except Exception as e:
            issues += 1
            print(f"   ❌ delivery-data JSON 非法：{e}")

    # 5 远程 URL
    remote = [u for u in re.findall(r'https?://', text)]
    if remote:
        issues += 1
    print(f"   {'✅' if not remote else '❌'} 无远程 URL（发现 {len(remote)} 处）")

    # 6 node_modules
    has_nm = (p / "node_modules").exists()
    if has_nm:
        issues += 1
    print(f"   {'✅' if not has_nm else '❌'} 无 node_modules")

    print(f"\n{'✅ 自检通过' if issues == 0 else f'❌ 发现 {issues} 个问题'}")
    return 0 if issues == 0 else 2


def main():
    ap = argparse.ArgumentParser(description="tinper 故障定位")
    ap.add_argument("--symptom", help="症状描述，如“点击无反应”")
    ap.add_argument("--package", help="交付包目录，做静态自检")
    ap.add_argument("--list", action="store_true", help="列出所有症状")
    args = ap.parse_args()

    if args.list:
        print("\n📚 可诊断症状")
        for k, v in SYMPTOMS.items():
            print(f"   {k:<12} {v['cause']}")
        return 0
    if args.symptom:
        return show_symptom(args.symptom)
    if args.package:
        return check_package(args.package)
    ap.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
