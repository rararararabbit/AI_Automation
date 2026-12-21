#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Creative asset planning, provider readiness, and placeholders that admit what they are.

  python3 assets.py --providers                     what this machine can actually do, and what is missing
  python3 assets.py --plan <slots.json> [--out dir] one brief's slot list -> an auditable asset plan
  python3 assets.py --compose <plan.json> --out dir local placeholders for the planned slots

What this capability deliberately does NOT do: it never calls a generation service, never runs `npx`, and
never downloads an image. Those actions need credentials, a network and an npm package the artefact does not
carry - so the plan says exactly which provider each slot belongs to and what is missing here, and a slot with
no available provider stays OPEN. A placeholder written by `--compose` is marked as a placeholder both in its
bytes and in the manifest; nothing in this unit can produce a file that reads as if a service had drawn it.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

PACKAGE_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PACKAGE_ROOT / "data"
PROVIDERS_FILE = "providers.json"
SAFE_SEGMENT = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")
SAFE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")


class Refusal(Exception):
    def __init__(self, code, **detail):
        super().__init__(f"{code}: {json.dumps(detail, ensure_ascii=False)}")
        self.code = code
        self.detail = detail


def load_providers():
    path = DATA_DIR / PROVIDERS_FILE
    if not path.exists():
        raise Refusal("DATA_UNAVAILABLE", file=f"data/{PROVIDERS_FILE}",
                      detail="随包 provider 登记表不在安装里：这不是「没有可用服务」，请重装该制品")
    return json.loads(path.read_text(encoding="utf-8"))


# ---- readiness -----------------------------------------------------------------------------------------
def module_available(name):
    # Probing must not execute what it probes: importlib.util.find_spec("google.genai") imports `google` and
    # runs its __init__, so a third-party package could act while this unit is only asking whether it exists.
    parts = name.split(".")
    for entry in sys.path:
        base = Path(entry or ".")
        candidate = base.joinpath(*parts)
        if candidate.is_dir() and (candidate / "__init__.py").is_file():
            return True
        if candidate.with_suffix(".py").is_file():
            return True
    return False


def probe_provider(spec, environ=None):
    """Ask the machine, not the declaration: every requirement gets its own observed answer."""
    environ = os.environ if environ is None else environ
    checks = []
    for requirement in spec["requires"]:
        kind = requirement["kind"]
        if kind == "env":
            present = bool(environ.get(requirement["name"]))
            checks.append({"kind": kind, "name": requirement["name"], "present": present,
                           "how": f"环境变量 {requirement['name']} 是否非空",
                           "detail": requirement["detail"]})
        elif kind == "env-any":
            hit = [name for name in requirement["names"] if environ.get(name)]
            checks.append({"kind": kind, "name": requirement["name"], "present": bool(hit),
                           "how": "任一环境变量非空即可：" + "、".join(requirement["names"]),
                           "observed": hit, "detail": requirement["detail"]})
        elif kind == "licence-review":
            # A review that has not happened cannot be reported as satisfied, and this unit has no record of
            # it: the honest answer is "not proven", which keeps the slot OPEN.
            checks.append({"kind": kind, "name": requirement["name"], "present": None,
                           "how": "本制品内没有该许可的评审记录", "detail": requirement["detail"]})
        elif kind == "program":
            found = shutil.which(requirement["name"])
            checks.append({"kind": kind, "name": requirement["name"], "present": bool(found),
                           "how": f"PATH 里能否找到 {requirement['name']}",
                           "observed": found, "detail": requirement["detail"]})
        elif kind == "python-module":
            present = module_available(requirement["name"])
            checks.append({"kind": kind, "name": requirement["name"], "present": present,
                           "how": f"当前 Python 能否 import {requirement['name']}",
                           "detail": requirement["detail"]})
        elif kind == "network":
            # This unit never dials out, so a network requirement can only ever be reported as unproven
            # here rather than claimed as satisfied.
            checks.append({"kind": kind, "name": requirement["name"], "present": None,
                           "how": "本能力不联网，因此不宣称已验证连通性",
                           "detail": requirement["detail"]})
        elif kind == "not-offline":
            offline = environ.get("YONDESIGN_OFFLINE") == "1"
            checks.append({"kind": kind, "name": "YONDESIGN_OFFLINE", "present": not offline,
                           "how": "离线开关是否为 1", "detail": requirement["detail"]})
        else:
            raise Refusal("DATA_UNUSABLE", provider=spec["id"], unknownKind=kind)
    missing = [check for check in checks if check["present"] is False]
    unproven = [check for check in checks if check["present"] is None]
    status = "UNSUPPORTED" if missing else ("NOT_PROVEN" if unproven else "AVAILABLE")
    return {"provider": spec["id"], "action": spec["action"], "status": status,
            "missing": [f"{check['kind']}:{check['name']}" for check in missing],
            "unproven": [f"{check['kind']}:{check['name']}" for check in unproven],
            "checks": checks, "note": spec["note"]}


def readiness(table, environ=None):
    rows = [probe_provider(spec, environ) for spec in table["providers"]]
    return {name: row for row in rows for name in [row["provider"]]}


# ---- planning ------------------------------------------------------------------------------------------
def read_json(path):
    target = Path(path)
    if not target.exists():
        raise Refusal("INPUT_NOT_FOUND", path=str(target))
    try:
        return json.loads(target.read_text(encoding="utf-8"))
    except json.JSONDecodeError as broken:
        raise Refusal("INPUT_UNUSABLE", path=str(target), detail=f"不是合法 JSON：{broken}")


def normalise_slot(slot, providers, index):
    """Reject a slot that cannot be executed, instead of planning a wish."""
    for field in ("id", "kind", "provider", "targetPath"):
        if not slot.get(field):
            raise Refusal("SLOT_INVALID", index=index, missing=field)
    if not SAFE_ID.match(slot["id"]):
        raise Refusal("SLOT_INVALID", index=index, field="id", value=slot["id"],
                      detail="id 只能用小写字母数字与 _-，它会成为文件名的一部分")
    if slot["provider"] not in providers:
        raise Refusal("PROVIDER_UNDECLARED", index=index, provider=slot["provider"],
                      declared=sorted(providers),
                      detail="未在随包登记表里的 provider 不能被计划：先登记它需要什么，再谈生成")
    segments = slot["targetPath"].replace("\\", "/").split("/")
    if any(part in ("", ".", "..") or not SAFE_SEGMENT.match(part) for part in segments):
        raise Refusal("SLOT_INVALID", index=index, field="targetPath", value=slot["targetPath"],
                      detail="targetPath 必须是干净的相对路径：不得有 ..、空段或绝对前缀")
    if not slot["targetPath"].lower().endswith(tuple(providers[slot["provider"]]["produces"])):
        raise Refusal("SLOT_KIND_MISMATCH", index=index, provider=slot["provider"],
                      targetPath=slot["targetPath"], expected=list(providers[slot["provider"]]["produces"]))
    return {"id": slot["id"], "kind": slot["kind"], "provider": slot["provider"],
            "targetPath": "/".join(segments), "prompt": (slot.get("prompt") or "").strip(),
            "briefRef": slot.get("briefRef"), "size": slot.get("size"),
            "requiresExact": {"provider": slot["provider"],
                              "missing": providers[slot["provider"]]["missingMessage"]}}


def plan_slots(document, table):
    providers = {spec["id"]: spec for spec in table["providers"]}
    slots = document.get("slots")
    if not isinstance(slots, list) or not slots:
        raise Refusal("INPUT_UNUSABLE", detail="输入要带非空 slots 列表", seen=list(document) if isinstance(document, dict) else type(document).__name__)
    planned = [normalise_slot(slot, providers, index) for index, slot in enumerate(slots)]
    ids = [slot["id"] for slot in planned]
    if len(set(ids)) != len(ids):
        raise Refusal("SLOT_DUPLICATE", ids=[item for item in set(ids) if ids.count(item) > 1])
    paths = [slot["targetPath"] for slot in planned]
    if len(set(paths)) != len(paths):
        raise Refusal("SLOT_DUPLICATE_TARGET", paths=[item for item in set(paths) if paths.count(item) > 1],
                      detail="两个槽位写进同一个文件，后一个会静默盖掉前一个")
    # The plan is paired with this machine's real readiness: a slot whose provider cannot run here stays OPEN
    # and says what is missing, rather than being marked planned-as-done.
    available = readiness(table)
    rows = []
    for slot in planned:
        state = available[slot["provider"]]
        rows.append({**slot, "providerStatus": state["status"],
                     "providerMissing": state["missing"], "providerUnproven": state["unproven"],
                     "disposition": "OPEN" if state["status"] != "AVAILABLE" else "READY_TO_EXECUTE_ELSEWHERE",
                     "executedBy": None})
    return {"schemaVersion": "yondesign.creative-asset-plan/v1",
            "planId": document.get("planId") or f"plan-{hashlib.sha256(json.dumps(slots, sort_keys=True).encode()).hexdigest()[:12]}",
            "brief": document.get("brief"), "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "providers": {name: row["status"] for name, row in available.items()},
            "slots": rows,
            "counts": {status: sum(1 for row in rows if row["disposition"] == status)
                       for status in ("OPEN", "READY_TO_EXECUTE_ELSEWHERE")},
            "thisCapabilityNever": ["调用远程生成服务", "运行 npx 或安装 npm 包", "下载外部图片", "把占位图写成生成结果"]}


# ---- placeholders -------------------------------------------------------------------------------------
PLACEHOLDER_LABEL = "PLACEHOLDER — 未生成，仅占位"


def compose_svg(slot):
    width, height = (slot.get("size") or {}).get("width", 640), (slot.get("size") or {}).get("height", 360)
    digest = hashlib.sha256(json.dumps(slot, sort_keys=True).encode("utf-8")).hexdigest()[:12]
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
            f'viewBox="0 0 {width} {height}" data-placeholder="true" data-slot="{slot["id"]}" '
            f'data-provider="{slot["provider"]}" data-digest="{digest}">\n'
            f'  <title>{PLACEHOLDER_LABEL}</title>\n'
            f'  <rect width="100%" height="100%" fill="#f2f4f8" stroke="#c8cfda"/>\n'
            f'  <text x="50%" y="46%" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#4b5566">'
            f'{PLACEHOLDER_LABEL}</text>\n'
            f'  <text x="50%" y="60%" text-anchor="middle" font-family="monospace" font-size="13" fill="#6b7280">'
            f'slot {slot["id"]} · {slot["kind"]} · provider {slot["provider"]} '
            f'({"UNSUPPORTED" if slot["providerMissing"] else slot["providerStatus"]})</text>\n</svg>\n')


def compose(plan_path, out_dir, table):
    plan = read_json(plan_path)
    if plan.get("schemaVersion") != "yondesign.creative-asset-plan/v1":
        raise Refusal("INPUT_UNUSABLE", path=str(plan_path), detail="不是本能力发布的 asset plan")
    destination = Path(out_dir) if out_dir else None
    if destination is None:
        raise Refusal("OUTPUT_REQUIRED", detail="--compose 需要 --out <目录>：不猜该把文件写到哪儿")
    destination.mkdir(parents=True, exist_ok=True)
    root = destination.resolve()
    written = []
    for slot in plan["slots"]:
        if not slot["targetPath"].lower().endswith(".svg"):
            # Only an SVG placeholder is authored here: a raster placeholder would need Pillow, which is one of
            # the missing prerequisites, and writing a fake JPEG would be exactly the deception this forbids.
            written.append({"slot": slot["id"], "status": "SKIPPED",
                            "reason": "本能力只为 .svg 槽位作占位图；栅格占位需要缺失的依赖，伪造位图会被当成生成结果"})
            continue
        target = (root / slot["targetPath"]).resolve()
        if root != target and root not in target.parents:
            raise Refusal("OUTPUT_ESCAPE", slot=slot["id"], target=str(target), root=str(root),
                          detail="槽位目标路径越出 --out 目录：拒绝写出安装之外")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(compose_svg(slot), encoding="utf-8")
        written.append({"slot": slot["id"], "status": "PLACEHOLDER", "path": str(target.relative_to(root)),
                        "bytes": target.stat().st_size, "origin": "PLACEHOLDER",
                        "generated": False, "provider": slot["provider"],
                        "providerStatus": slot["providerStatus"]})
    manifest = {"schemaVersion": "yondesign.creative-asset-manifest/v1", "planId": plan["planId"],
                "root": str(root), "entries": written,
                "counts": {"PLACEHOLDER": sum(1 for row in written if row["status"] == "PLACEHOLDER"),
                           "SKIPPED": sum(1 for row in written if row["status"] == "SKIPPED")},
                "statement": "这些文件是占位图：没有调用任何生成服务，不能当作创意产出交付"}
    manifest_file = root / "creative-asset-manifest.json"
    manifest_file.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return manifest


# ---- CLI ----------------------------------------------------------------------------------------------
def emit(payload, as_json, refuse=False):
    print(json.dumps(payload, indent=2, ensure_ascii=False, sort_keys=True) if as_json else render(payload))
    if refuse:
        sys.exit(2)


def render(payload):
    if payload.get("error"):
        return f"拒绝：{payload['error']} · " + json.dumps(
            {key: value for key, value in payload.items() if key not in ("error", "capability")}, ensure_ascii=False)
    if payload["kind"] == "providers":
        lines = ["provider 就绪状态（按本机实测，不按声明）："]
        for row in payload["providers"]:
            mark = {"AVAILABLE": "可用", "UNSUPPORTED": "缺件", "NOT_PROVEN": "未证实"}[row["status"]]
            missing = ", ".join(row["missing"] + row["unproven"])
            lines.append(f"  {row['provider']}：{mark}" + (f"（缺 {missing}）" if missing else ""))
        return "\n".join(lines)
    if payload["kind"] == "plan":
        plan = payload["plan"]
        lines = [f"素材计划 {plan['planId']}：{len(plan['slots'])} 个槽位，"
                 f"OPEN {plan['counts']['OPEN']}／待执行 {plan['counts']['READY_TO_EXECUTE_ELSEWHERE']}"]
        for slot in plan["slots"]:
            lines.append(f"  {slot['id']} → {slot['targetPath']} [{slot['provider']} / {slot['disposition']}]"
                         + (f" 缺：{', '.join(slot['providerMissing'])}" if slot["providerMissing"] else ""))
        return "\n".join(lines)
    manifest = payload["manifest"]
    lines = [f"占位图写出：{manifest['counts']['PLACEHOLDER']} 张，跳过 {manifest['counts']['SKIPPED']} 个"]
    for entry in manifest["entries"]:
        lines.append(f"  {entry['slot']}：{entry['status']}" + (f" → {entry['path']}" if entry.get("path") else f"（{entry['reason']}）"))
    lines.append(f"声明：{manifest['statement']}")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="创意素材计划／provider 就绪审计／占位图（不联网、不调用服务）")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--providers", action="store_true", help="登记表的每个 provider 在本机的实测就绪状态")
    group.add_argument("--plan", metavar="JSON", help="把一个槽位清单变成可审计的素材计划")
    group.add_argument("--compose", metavar="PLAN_JSON", help="按计划写出明确标注的 SVG 占位图")
    parser.add_argument("--out", metavar="DIR", help="--compose 的输出目录")
    parser.add_argument("--as-generated", action="store_true",
                        help="把写出的文件标成生成结果（本能力永久拒绝该用法）")
    parser.add_argument("--json", action="store_true", help="机器可读输出")
    args = parser.parse_args(argv)
    as_json = bool(args.json)
    try:
        table = load_providers()
        if args.as_generated:
            # The one thing this unit must never do is let a placeholder read as an outcome: the request is
            # refused by name so a caller cannot blame a missing flag later.
            raise Refusal("PLACEHOLDER_NOT_RESULT",
                          detail="本能力写出的一律是占位图：没有调用生成服务，就不能标成生成结果",
                          requiredInstead="由 data/providers.json 里该 provider 的执行方产出，再登记其真实出处")
        if args.providers:
            rows = [row for row in readiness(table).values()]
            emit({"capability": "creative-assets", "kind": "providers", "providers": rows,
                  "counts": {status: sum(1 for row in rows if row["status"] == status)
                             for status in ("AVAILABLE", "NOT_PROVEN", "UNSUPPORTED")},
                  "statement": "状态来自本机实测：缺什么就写缺什么，不写『大概能用』。缺一个 provider 的前置只阻它自己那条路径。"}, as_json)
            return 0
        if args.plan:
            document = read_json(args.plan)
            result = plan_slots(document, table)
            emit({"capability": "creative-assets", "kind": "plan", "source": str(args.plan), "plan": result}, as_json)
            return 0
        if not args.out:
            raise Refusal("OUTPUT_REQUIRED", detail="--compose 需要 --out <目录>")
        manifest = compose(args.compose, args.out, table)
        emit({"capability": "creative-assets", "kind": "compose", "manifest": manifest}, as_json)
        return 0
    except Refusal as refused:
        emit({"capability": "creative-assets", "error": refused.code, **refused.detail}, as_json, True)
    return 2


if __name__ == "__main__":
    sys.exit(main())
