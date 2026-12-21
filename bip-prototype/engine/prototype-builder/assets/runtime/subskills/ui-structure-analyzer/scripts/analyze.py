#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ui-structure-analyzer 页面模式识别。

用法：
  python3 analyze.py --desc "左侧是分类树，右侧是供应商列表表格"
  python3 analyze.py --html <file.html>
  python3 analyze.py --list
"""
import argparse
import json
import re
import sys
from pathlib import Path

# 特征词 -> 信号
SIGNALS = {
    "shell": ["顶栏", "logo", "用户头像", "一级导航", "二级菜单", "页签", "工作台", "全局搜索",
              "topbar", "sidebar", "avatar"],
    "tree": ["分类树", "组织树", "权限树", "左侧树", "树形", "可展开", "父子层级", "tree"],
    "records": ["单据列表", "左侧列表", "状态色", "小红点", "records"],
    "table": ["表格", "列表", "分页", "查询区", "工具栏", "列头", "datatable", "table"],
    "form": ["表单", "字段", "输入框", "必填", "保存", "提交", "edit", "form"],
    "detail": ["详情", "分组", "审计", "创建人", "操作日志", "关联单据", "detail"],
    "tabs": ["页签", "标签页", "明细", "tab", "tabpanel"],
    "flow": ["锚点", "长页", "分段", "滚动跳转", "流式", "anchor"],
    "switch": ["布局切换", "标准/流式", "切换布局"],
    "multi": ["多表", "主从", "并列", "对比", "pane"],
    "workbench": ["quickapps", "servicegroups", "快捷应用", "服务分组", "待办", "标准工作台", "工作台首页", "应用首页"],
    "pagination": ["分页", "翻页", "上一页", "下一页", "pagination"],
}

PATTERN_RULES = [
    # (模式, 需要的信号, 排除的信号)；模板从随包目录按kind读取。
    ("workbench", ["workbench"], ["table", "form", "detail"]),
    ("tree-list", ["tree", "table"], []),
    ("tree-detail", ["tree", "detail"], ["table"]),
    ("records", ["records", "detail"], []),
    ("multi", ["multi"], []),
    ("switch", ["switch"], []),
    ("flow", ["flow"], []),
    ("list", ["table", "pagination"], ["form"]),
    ("edit", ["form"], []),
    ("detail", ["detail", "tabs"], []),
]

PRODUCTION_TEMPLATES = {"StandardWorkbenchTinperTemplate", "ApiSupportPublish", "StandardListTinperTemplate", "DetailPageTinperTemplate", "DetailPageTinperTemplateEdit", "DetailPageFlowTinperTemplate", "DetailPageLayoutSwitchTinperTemplate"}

PRODUCTION_RECIPES = {
    "records": "record-workspace-left-list-detail.v1",
    "tree-detail": "tree-detail-workspace.v1",
    "multi": "table-group-workspace.v1",
}

# PC 模板目录随 BIP Web Pack 走（packs/bip-web/runtime/bip-tailwind），不在 runtime 挂载里：
# 这里按安装根布局解析，挂载被单独复制时读不到就明确报错，不会退回别处。
INSTALL_ROOT = Path(__file__).resolve().parents[5]
CATALOG = INSTALL_ROOT / "packs/bip-web/runtime/bip-tailwind/templates/manifest.json"


def load_catalog():
    catalog = json.loads(CATALOG.read_text("utf-8"))
    if not isinstance(catalog, list) or not catalog or any(
        not isinstance(item, dict) or not isinstance(item.get("key"), str)
        or not item["key"] or not isinstance(item.get("kind"), str)
        for item in catalog
    ):
        raise ValueError("模板目录结构无效")
    return catalog


def templates_for(pattern, catalog):
    return [item["key"] for item in catalog if item["kind"] == pattern]


PATTERN_DESC = {
    "frame": "工作台宿主（承载已声明的业务页）",
    "workbench": "工作台首页（顶栏 + 窄轨 + 页签 + quickApps + serviceGroups）",
    "tree-list": "左树右表（左侧分类树决定右侧查询表格）",
    "tree-detail": "左树右详情（左侧分类树决定右侧详情）",
    "records": "左表右详情（左侧单据列表 + 右侧标准详情）",
    "multi": "多表并列 / 主从对比页",
    "switch": "布局可切换详情页（标准 / 流式）",
    "flow": "流式布局详情页（锚点导航 + 长页分段）",
    "list": "标准列表页（查询区 + 工具栏 + 表格 + 分页）",
    "edit": "标准编辑页（表单录入 + 保存提交 + 字段校验）",
    "detail": "标准详情页（标题栏 + 分组表单 + 页签明细 + 审计）",
}

AMBIGUITY = {
    ("tree-list", "records"): "左侧是分类层级还是业务单据？分类层级 → tree-list，业务单据 → records",
    ("detail", "edit"): "页面是可读展示还是可录入提交？只读 → detail，可录入 → edit",
    ("detail", "flow"): "需要锚点长浏览还是分组短浏览？长浏览 → flow，分组 → detail",
    ("list", "tree-list"): "左侧是否有独立的分类树？有 → tree-list，无 → list",
}

STRUCTURE_TREES = {
    "list": """Page
├── SearchForm（查询区）
│   ├── 字段组（3-4 列栅格）
│   └── 操作（查询 / 重置 / 高级）
├── Toolbar（工具栏）
│   ├── 主操作（新增 / 导入 / 导出）
│   └── 批量操作（选中后出现）
├── DataTable
│   ├── 选择列（checkbox）
│   ├── 业务列（可排序）
│   ├── 操作列（行内按钮）
│   └── 汇总行（可选）
└── Pagination""",
    "detail": """Page
├── TitleBar（标题 + 编号 + 状态 Tag）
├── ActionBar（编辑 / 删除 / 更多）
├── FormSection（分组表单，可折叠）
│   ├── 基础信息
│   └── 业务信息
├── Tabs
│   ├── 明细（DataTable / EditTable）
│   ├── 操作日志
│   └── 关联单据
└── Audit（创建人 / 创建时间 / 修改人 / 修改时间）""",
    "tree-list": """Page
├── Tree（左侧固定宽度）
│   └── 节点（data-id 唯一）
└── Right
    ├── SearchForm（受树节点约束）
    ├── DataTable
    └── Pagination""",
    "workbench": """Page
├── TopBar（Logo / 全局搜索 / 用户菜单）
├── Rail（一级导航 / 二级菜单）
├── Tabs（多页签）
└── Content
    ├── quickApps
    └── serviceGroups""",
}


def detect_signals(text):
    low = text.lower()
    hits = {}
    for sig, words in SIGNALS.items():
        n = sum(1 for w in words if w.lower() in low)
        if n:
            hits[sig] = n
    return hits


def match_pattern(hits):
    for pattern, need, avoid in PATTERN_RULES:
        if all(s in hits for s in need) and not any(s in hits for s in avoid):
            return pattern
    # 兜底：按信号强度
    if "table" in hits:
        return "list"
    if "form" in hits:
        return "edit"
    if "detail" in hits:
        return "detail"
    if "shell" in hits:
        return "frame"
    return None


def analyze(text, source, catalog):
    hits = detect_signals(text)
    pattern = match_pattern(hits)
    templates = templates_for(pattern, catalog)
    recipe = PRODUCTION_RECIPES.get(pattern)
    has_shell = "shell" in hits

    print(f"\n🧭 模式判定：{pattern or '未识别'}")
    if pattern:
        print(f"   {PATTERN_DESC.get(pattern, '')}")
    if has_shell:
        print("   带工作台壳 → 正式PC实例设置frame=workbench；宿主模板：" + ', '.join(templates_for('frame', catalog)))

    print(f"\n📡 命中信号")
    for k, v in sorted(hits.items(), key=lambda x: -x[1]):
        print(f"   {k:<12} x{v}")

    if pattern and pattern in STRUCTURE_TREES:
        print(f"\n📐 结构树（形态参考，具体动作须核对生产契约）")
        for line in STRUCTURE_TREES[pattern].splitlines():
            print(f"   {line}")

    print(f"\n🎯 建议命中模板")
    for t in templates:
        print(f"   - {t}")

    if not templates and not recipe:
        print("   未找到可用模板；不回退为工作台或已外置的业务模板")
        return 2
    production = [template for template in templates if template in PRODUCTION_TEMPLATES]
    if production:
        print("   正式v2基础模板：" + ", ".join(production) + "；按bip-tailwind/INSTANCE-CONTRACT.md审查后生成")
        if len(production) != len(templates):
            print("   其余候选仅作参考演示，不作为正式v2模板")
    elif recipe and (INSTALL_ROOT / "scripts/produce.mjs").is_file():
        print("   该结构没有单页基础模板；正式生成使用组合配方：" + recipe)
        print("   入口：scripts/requirement-plan.mjs → scripts/produce.mjs；见references/production-workflow.md")
    elif pattern == "frame":
        print("   正式v2宿主配置：frame=workbench；宿主不作为业务pages中的模板")
    else:
        print("   仅登记为参考演示；当前正式v2不支持此业务页型，不能以模板演示代替需求完成")

    # 歧义
    cands = [p for p, need, _ in PATTERN_RULES if all(s in hits for s in need)]
    shown = False
    for (a, b), q in AMBIGUITY.items():
        if a in cands and b in cands:
            if not shown:
                print(f"\n⚠️ 歧义提示（先核对需求及已确认上下文，仅未解决时询问）")
                shown = True
            print(f"   - {q}")
    if not shown:
        print(f"\n⚠️ 歧义提示：无")
    return 0


def main():
    ap = argparse.ArgumentParser(description="页面模式识别")
    ap.add_argument("--desc", help="页面描述文本")
    ap.add_argument("--html", help="HTML 文件路径")
    ap.add_argument("--list", action="store_true", help="列出所有模式")
    args = ap.parse_args()

    if not (args.list or args.html or args.desc):
        ap.print_help()
        return 0
    try:
        catalog = load_catalog()
    except (OSError, ValueError) as error:
        print(f"❌ 无法读取当前模板目录：{error}", file=sys.stderr)
        return 1

    if args.list:
        print("\n📚 已登记的页面模式（不代表全部支持正式v2）")
        for k, v in PATTERN_DESC.items():
            templates = templates_for(k, catalog)
            recommendation = ', '.join(templates) or (f"组合配方 {PRODUCTION_RECIPES[k]}" if k in PRODUCTION_RECIPES else '当前目录未登记')
            print(f"   {k:<14} {v} → {recommendation}")
        return 0
    if args.html:
        p = Path(args.html)
        if not p.exists():
            print(f"❌ 文件不存在：{args.html}")
            return 1
        return analyze(p.read_text("utf-8", errors="ignore"), str(p), catalog)
    if args.desc:
        return analyze(args.desc, "desc", catalog)
    ap.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
