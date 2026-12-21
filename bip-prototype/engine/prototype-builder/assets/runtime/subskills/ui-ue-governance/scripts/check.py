#!/usr/bin/env python3
"""ui-ue-governance check.py

用法：
  python3 check.py --topic rules
  python3 check.py --topic pattern --kind list
  python3 check.py --topic validation
  python3 check.py --topic handoff
  python3 check.py --package <交付包目录>
  python3 check.py --list
"""
import json, os, sys, argparse, re
from pathlib import Path

SKILL_ROOT = Path(__file__).resolve().parents[1]
def _find_ux_skill():
    """定位 原型构建师运行时：新环境变量 > 旧变量兼容 > 随包分发 > 历史目录兼容。"""
    for name in ("PROTOTYPE_BUILDER_RUNTIME_ROOT", "BIP_PROTOTYPE_BUILDER_RUNTIME_ROOT", "YONDESIGN_RUNTIME_ROOT", "UXSMART_SKILL_ROOT"):
        env = os.environ.get(name)
        if env and (Path(env) / "SKILL.md").exists():
            return Path(env)
    # 随包分发形态：<package-root>/subskills/<skill>/scripts/... -> parents[3] 即包根
    bundle_root = Path(__file__).resolve().parents[3]
    if (bundle_root / "SKILL.md").exists() and (bundle_root / "subskills").is_dir():
        return bundle_root
    sibling = Path(__file__).resolve().parents[2] / "ux-yondesign-tailwind"  # 历史目录兼容，不作为当前指引
    if (sibling / "SKILL.md").exists():
        return sibling
    return None

UX_SKILL = _find_ux_skill()
# PC 规范文本住在 BIP Web Pack 的运行闭包里，而不是 runtime 挂载里。
# 随包形态：UX_SKILL 即 assets/runtime，其 parents[1]（技能包根）下的 packs/ 即规范位置（原推导多退一级，已修正）。
PC_RUNTIME = UX_SKILL.parents[1] / "packs/bip-web/runtime" if UX_SKILL else None


def fail(msg):
    print(f"❌ {msg}")
    sys.exit(2)


def topic_rules():
    path = SKILL_ROOT / "references" / "design-principles.md"
    print(path.read_text("utf-8"))


def topic_pattern(kind=None):
    path = SKILL_ROOT / "references" / "page-patterns.md"
    text = path.read_text("utf-8")
    if kind:
        # 简单按 kind 关键字过滤
        lines = text.splitlines()
        out = []
        capture = False
        for line in lines:
            if line.startswith("## "):
                capture = kind.lower() in line.lower()
            if capture:
                out.append(line)
        print("\n".join(out) if out else f"未找到 kind={kind} 的详细说明，完整速查见 {path}")
    else:
        print(text)


def topic_validation():
    path = PC_RUNTIME / "bip-tailwind" / "ref" / "30-validation.md"
    if path.exists():
        print(path.read_text("utf-8"))
    else:
        path = SKILL_ROOT / "references" / "governance-checklist.md"
        print(path.read_text("utf-8"))


def topic_handoff():
    path = PC_RUNTIME / "bip-tailwind" / "ref" / "40-creative-handoff.md"
    if path.exists():
        print(path.read_text("utf-8"))
    else:
        print("创意 handoff 源规范在 packs/bip-web/runtime/bip-tailwind/ref/40-creative-handoff.md（技能包根相对，可离线查阅）")


def list_topics():
    print("可用主题：")
    print("  rules      — 全局规则 / 设计原则")
    print("  pattern    — 页面模式速查（可 --kind list/detail/edit/...）")
    print("  validation — 验收规范")
    print("  handoff    — 创意 handoff 桥接契约")
    print("  package    — 对交付包做治理检查")


def check_package(pkg_dir):
    pkg = Path(pkg_dir)
    if not pkg.exists():
        fail(f"目录不存在：{pkg}")

    total = 0
    passed = 0
    issues = []

    def check(name, condition, detail):
        nonlocal total, passed
        total += 1
        if condition:
            passed += 1
            print(f"  ✅ {name}")
        else:
            print(f"  ❌ {name} — {detail}")
            issues.append(f"{name}: {detail}")

    print(f"\n🔍 治理检查：{pkg.absolute()}")

    check("index.html 存在", (pkg / "index.html").exists(), "缺少入口")
    check("tokens.css 存在", (pkg / "assets" / "css" / "tokens.css").exists(), "缺少 tokens.css")
    check("tailwind.css 存在", (pkg / "assets" / "css" / "tailwind.css").exists(), "缺少 tailwind.css")
    check("delegate.js 存在", (pkg / "assets" / "js" / "core" / "delegate.js").exists(), "缺少 delegate.js")
    check("无 node_modules", not (pkg / "node_modules").exists(), "发现 node_modules")
    check("无 package.json", not (pkg / "package.json").exists(), "发现 package.json")

    # 远程依赖（排除 xmlns/namespace 等协议声明）
    remote_hits = 0
    remote_samples = []
    namespace_hosts = {"w3.org", "json-schema.org", "adobe.com", "tailwindcss.com"}
    for root, _, files in os.walk(pkg):
        for fn in files:
            if not fn.endswith((".html", ".css", ".js", ".json")):
                continue
            fp = Path(root) / fn
            try:
                text = fp.read_text("utf-8", errors="ignore")
                for m in re.finditer(r"https?://([^/\"'\s]+)", text):
                    host = m.group(1).lower().removeprefix("www.")
                    if host in namespace_hosts or any(h in host for h in namespace_hosts):
                        continue
                    remote_hits += 1
                    if len(remote_samples) < 3:
                        remote_samples.append(f"{fp.name}: {m.group(0)[:60]}")
            except Exception:
                pass
    remote_detail = "; ".join(remote_samples) if remote_samples else ""
    check("无远程 URL", remote_hits == 0, f"发现 {remote_hits} 处真实远程引用（{remote_detail}）" if remote_hits else "")

    # 数据 id 校验（delivery-data）
    html_files = list(pkg.glob("*.html"))
    data_ok = True
    for html in html_files:
        text = html.read_text("utf-8", errors="ignore")
        m = re.search(r'<script type="application/json" id="delivery-data">(.*?)</script>', text, re.S)
        if m:
            try:
                data = json.loads(m.group(1))
                if "mock" in data and "datasets" in data["mock"]:
                    for ds_name, ds in data["mock"]["datasets"].items():
                        records = ds.get("records", [])
                        ids = [r.get("id") for r in records]
                        if not all(isinstance(i, str) and i for i in ids):
                            data_ok = False
                            issues.append(f"{html.name}: mock {ds_name} 存在 id 为空或非字符串")
                        if len(set(ids)) != len(ids):
                            data_ok = False
                            issues.append(f"{html.name}: mock {ds_name} 存在重复 id")
            except Exception as e:
                data_ok = False
                issues.append(f"{html.name}: delivery-data JSON 解析失败: {e}")
    check("delivery-data 数据合法", data_ok, "mock 数据 id 异常")

    print(f"\n治理评分：{passed}/{total}")
    if issues:
        print("\n风险项：")
        for i in issues:
            print(f"  - {i}")
        return False
    return True


def main():
    parser = argparse.ArgumentParser(description="BIP UI/UX 治理检查")
    parser.add_argument("--topic", choices=["rules", "pattern", "validation", "handoff"])
    parser.add_argument("--kind", help="页面模式子类型，如 list/detail/edit")
    parser.add_argument("--package", help="交付包目录，做治理检查")
    parser.add_argument("--list", action="store_true", help="列出主题")
    args = parser.parse_args()

    if UX_SKILL is None:
        print("❌ 未找到 原型构建师运行时（主技能）")
        print("请安装完整 原型构建师技能包（运行根为 assets/runtime/），或设置 PROTOTYPE_BUILDER_RUNTIME_ROOT 指向运行根；")
        print("同级历史技能目录仅作兼容回退，当前入口不依赖特定宿主目录")
        sys.exit(2)

    if args.list:
        list_topics()
        return

    if args.topic == "rules":
        topic_rules()
    elif args.topic == "pattern":
        topic_pattern(args.kind)
    elif args.topic == "validation":
        topic_validation()
    elif args.topic == "handoff":
        topic_handoff()
    elif args.package:
        ok = check_package(args.package)
        sys.exit(0 if ok else 1)
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
