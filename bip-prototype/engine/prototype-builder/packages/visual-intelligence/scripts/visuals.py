#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Product-agnostic visual baseline validation.

  python3 visuals.py --contrast <#hex> <#hex>   one pair: WCAG ratio and the levels it clears
  python3 visuals.py --check <file.html|dir>    a delivered page: structure, labels, declared colours
  python3 visuals.py --baseline <palette.json>  a palette's own pairwise contrast

It never renders and never measures a pixel: it reads the bytes a delivery is made of and reports
contrast between *declared* colours, the heading hierarchy actually present, images without
alternatives, controls without a programmatically associated label, and links with no accessible
name. A missing input is a named refusal with a non-zero exit, never an empty result - an empty
result reads as "checked, nothing found", which is a different claim about the page.
"""
import argparse
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PACKAGE_ROOT / "data"
CONTRAST_FILE = "contrast-baseline.json"

HEADING_TAGS = ("h1", "h2", "h3", "h4", "h5", "h6")
LANDMARKS = ("header", "nav", "main", "aside", "footer", "section", "form")
TEXT_INPUTS = ("input", "textarea", "select")
NON_LABELLED_TYPES = ("hidden", "submit", "button", "reset", "image")


class Refusal(Exception):
    """Raised before any answer could be half-written, so no caller sees a partial report."""

    def __init__(self, code, **detail):
        super().__init__(f"{code}: {json.dumps(detail, ensure_ascii=False)}")
        self.code = code
        self.detail = detail


def load_baseline():
    path = DATA_DIR / CONTRAST_FILE
    if not path.exists():
        raise Refusal("DATA_UNAVAILABLE", file=f"data/{CONTRAST_FILE}",
                      detail="随包基线表不在安装里：这不是「没有命中」，请重装该制品")
    with path.open(encoding="utf-8") as handle:
        return json.loads(handle.read())


def require_file(target, expected):
    path = Path(target)
    if not path.exists():
        raise Refusal("INPUT_NOT_FOUND", path=str(path))
    if path.is_dir():
        return path
    if path.suffix.lower() not in expected:
        raise Refusal("INPUT_UNUSABLE", path=str(path), expected=list(expected))
    return path


# ---- colour --------------------------------------------------------------------------------------------
# sRGB relative luminance and the WCAG contrast ratio, computed here rather than pulled from a
# dependency: the unit's whole claim is that its answer comes from bytes it can show.
NAMED_COLOURS = {
    "white": "#ffffff", "black": "#000000", "red": "#ff0000", "blue": "#0000ff", "green": "#008000",
    "gray": "#808080", "grey": "#808080", "yellow": "#ffff00", "orange": "#ffa500", "purple": "#800080",
    "pink": "#ffc0cb", "brown": "#a52a2a",
}
UNRESOLVED = ("transparent", "currentcolor", "inherit", "initial", "unset", "none")


def parse_colour(value):
    text = (value or "").strip().lower()
    if not text or text in UNRESOLVED:
        return None
    if text in NAMED_COLOURS:
        text = NAMED_COLOURS[text]
    if text.startswith("#"):
        digits = text[1:]
        if len(digits) in (3, 4):
            digits = "".join(character * 2 for character in digits)
        if len(digits) in (6, 8):
            try:
                return tuple(int(digits[index:index + 2], 16) for index in (0, 2, 4))
            except ValueError:
                return None
        return None
    match = re.match(r"(rgba?|hsla?)\(([^)]*)\)", text)
    if not match:
        return None
    parts = [piece.strip() for piece in re.split(r"[,/]", match.group(2)) if piece.strip()]
    if match.group(1).startswith("rgb"):
        if len(parts) < 3:
            return None
        channels = []
        for piece in parts[:3]:
            channels.append(round(float(piece.rstrip("%")) * 255 / 100) if piece.endswith("%") else round(float(piece)))
        return tuple(channels)
    if len(parts) >= 3:
        try:
            hue = float(parts[0].replace("deg", "")) % 360
            saturation = float(parts[1].rstrip("%")) / 100
            lightness = float(parts[2].rstrip("%")) / 100
        except ValueError:
            return None
        return hsl_to_rgb(hue, saturation, lightness)
    return None


def hsl_to_rgb(hue, saturation, lightness):
    chroma = (1 - abs(2 * lightness - 1)) * saturation
    second = chroma * (1 - abs(((hue / 60) % 2) - 1))
    match = {
        0: (chroma, second, 0), 1: (second, chroma, 0), 2: (0, chroma, second),
        3: (0, second, chroma), 4: (second, 0, chroma), 5: (chroma, 0, second),
    }[int(hue // 60) % 6]
    offset = lightness - chroma / 2
    return tuple(round((channel + offset) * 255) for channel in match)


def luminance(rgb):
    def channel(value):
        linear = value / 255
        return linear / 12.92 if linear <= 0.03928 else ((linear + 0.055) / 1.055) ** 2.4
    red, green, blue = (channel(component) for component in rgb)
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


def contrast_ratio(first, second):
    foreground, background = parse_colour(first), parse_colour(second)
    if foreground is None or background is None:
        return None
    high, low = luminance(foreground), luminance(background)
    return round((max(high, low) + 0.05) / (min(high, low) + 0.05), 2)


def grade(ratio, baseline, large=False):
    """The levels this ratio clears, read out of the shipped table rather than remembered here."""
    if ratio is None:
        return []
    wanted = "large" if large else "normal"
    return [row["level"] for row in baseline["levels"] if row.get("size") == wanted and ratio >= row["min"]]


# ---- markup --------------------------------------------------------------------------------------------
class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.headings = []
        self.images = []
        self.controls = []
        self.links = []
        self.landmarks = []
        self.label_for = []
        self.inline_styles = []
        self.style_blocks = []
        self.stylesheet_hrefs = []
        self._current = None
        self._buffer = []
        self._in_style = False
        self._style_text = []
        self._label_depth = 0

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        line = self.getpos()[0]
        if attributes.get("style"):
            self.inline_styles.append({"tag": tag, "style": attributes["style"], "line": line})
        if tag == "style":
            self._in_style = True
            self._style_text = []
        elif tag == "link" and (attributes.get("rel") or "").lower() == "stylesheet" and attributes.get("href"):
            self.stylesheet_hrefs.append(attributes["href"])
        elif tag in HEADING_TAGS:
            self.headings.append({"level": int(tag[1]), "text": "", "line": line})
            self._start("heading", self.headings[-1])
        elif tag in LANDMARKS:
            self.landmarks.append({"tag": tag, "role": attributes.get("role"), "label": attributes.get("aria-label")})
        elif tag == "img":
            self.images.append({"src": attributes.get("src"), "alt": attributes.get("alt"), "line": line})
        elif tag == "label":
            if attributes.get("for"):
                self.label_for.append(attributes["for"])
            self._label_depth += 1
        elif tag in TEXT_INPUTS:
            self.controls.append({
                "tag": tag, "type": attributes.get("type", "text"), "id": attributes.get("id"),
                "name": attributes.get("name"), "ariaLabel": attributes.get("aria-label"),
                "ariaLabelledBy": attributes.get("aria-labelledby"), "placeholder": attributes.get("placeholder"),
                "insideLabel": self._label_depth > 0, "line": line,
            })
        elif tag == "a":
            self.links.append({"href": attributes.get("href"), "ariaLabel": attributes.get("aria-label"),
                               "title": attributes.get("title"), "text": "", "line": line,
                               "style": attributes.get("style", "")})
            self._start("link", self.links[-1])

    def _start(self, kind, record):
        self._current = record
        self._buffer = []

    def handle_data(self, data):
        if self._in_style:
            self._style_text.append(data)
        if self._current is not None:
            self._buffer.append(data.strip())

    def handle_endtag(self, tag):
        if tag == "style":
            self._in_style = False
            self.style_blocks.append("".join(self._style_text))
        elif tag == "label":
            self._label_depth = max(0, self._label_depth - 1)
        elif self._current is not None and tag in ("a", "h1", "h2", "h3", "h4", "h5", "h6"):
            self._current["text"] = " ".join(piece for piece in self._buffer if piece)[:80]
            self._current = None


def size_is_large(body):
    """WCAG's own large-text line, judged from what the rule declares rather than from its name.

    18pt (24px) at any weight, or 14pt (18.66px) when the rule also declares a bold weight. rem is taken at
    the browser default of 16px and said so in the pair, because a page that redefines the root size has not
    told this checker anything.
    """
    size = re.search(r"(?:^|;|\s)\s*font-size\s*:\s*([0-9.]+)(px|pt|rem)?", body or "", re.IGNORECASE)
    if not size:
        return False, None
    value = float(size.group(1))
    unit = size.group(2) or "px"
    pixels = value * (16 / 12 if unit == "pt" else 16 if unit == "rem" else 1)
    weight = re.search(r"(?:^|;|\s)\s*font-weight\s*:\s*([0-9]+|bold|bolder)", body, re.IGNORECASE)
    numeric = 700 if weight and weight.group(1).lower().startswith("bold") else (int(weight.group(1)) if weight and weight.group(1).isdigit() else 400)
    large = pixels >= 24 or (pixels >= 18.66 and numeric >= 700)
    return large, f"{round(pixels, 2)}px/{numeric}"


def declared_pairs(css, scope, selector_hint=None):
    """Every foreground/background pair one stylesheet declares, in source order."""
    pairs = []
    for rule in re.finditer(r"([^{}]+)\{([^{}]*)\}", css or ""):
        selector, body = rule.group(1).strip(), rule.group(2)
        if selector.startswith("@") or selector.lower() == "from":
            continue
        foreground = re.search(r"(?:^|;|\s)\s*color\s*:\s*([^;]+)", body, re.IGNORECASE)
        background = re.search(r"(?:^|;|\s)\s*background(?:-color)?\s*:\s*([^;]+)", body, re.IGNORECASE)
        if foreground and background:
            large, declared_size = size_is_large(body)
            pairs.append({"selector": selector, "foreground": foreground.group(1).strip(),
                          "background": background.group(1).strip(), "scope": scope,
                          "sheet": selector_hint, "largeText": large, "declaredSize": declared_size})
    return pairs


def inline_pairs(records):
    pairs = []
    for record in records:
        foreground = re.search(r"(?:^|;)\s*color\s*:\s*([^;]+)", record["style"], re.IGNORECASE)
        background = re.search(r"(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)", record["style"], re.IGNORECASE)
        if foreground and background:
            large, declared_size = size_is_large(record["style"])
            pairs.append({"selector": f"<{record['tag']}>", "foreground": foreground.group(1).strip(),
                          "background": background.group(1).strip(), "scope": "inline", "line": record["line"],
                          "largeText": large, "declaredSize": declared_size})
    return pairs


def resolve_css(base_dir, parsed):
    sheets = [("inline <style>", css) for css in parsed.style_blocks]
    for href in parsed.stylesheet_hrefs:
        if href.startswith(("http://", "https://", "//")):
            sheets.append((href, ""))
            continue
        candidate = (base_dir / href.split("?")[0]).resolve()
        if candidate.exists():
            sheets.append((href, candidate.read_text(encoding="utf-8", errors="replace")))
        else:
            sheets.append((href, None))
    return sheets


def collect_html(target):
    path = require_file(target, expected=(".html", ".htm"))
    if path.is_dir():
        files = sorted(item for item in path.rglob("*") if item.suffix.lower() in (".html", ".htm"))
        if not files:
            raise Refusal("INPUT_UNUSABLE", path=str(path), expected=[".html"],
                          detail="这个交付目录里没有可解析的页面")
        return files
    return [path]


def check_page(path, baseline):
    text = path.read_text(encoding="utf-8", errors="replace")
    parsed = Page()
    parsed.feed(text)
    findings = []

    levels = [heading["level"] for heading in parsed.headings]
    if not levels:
        findings.append({"check": "heading-hierarchy", "status": "WARN",
                         "detail": "页面没有任何标题层级：屏幕阅读器用户没有可跳转的结构"})
    else:
        skipped = [f"h{previous}->h{current}" for previous, current in zip(levels, levels[1:]) if current - previous > 1]
        if levels[0] != 1 or skipped:
            findings.append({"check": "heading-hierarchy", "status": "WARN",
                             "detail": f"首个标题是 h{levels[0]}（应为 h1）" if levels[0] != 1 else "标题层级跳级",
                             "levels": levels, "skipped": skipped})

    for index, image in enumerate(parsed.images):
        if image.get("alt") is None:
            findings.append({"check": "image-alternative", "status": "WARN",
                             "detail": f"第 {index + 1} 张 <img> 没有 alt 属性", "src": image.get("src"),
                             "line": image.get("line")})

    labelled_ids = set(parsed.label_for)
    for control in parsed.controls:
        if control["type"] in NON_LABELLED_TYPES:
            continue
        has_label = (control.get("ariaLabel") or control.get("ariaLabelledBy") or control.get("insideLabel")
                     or (control.get("id") in labelled_ids))
        if has_label:
            continue
        if control.get("placeholder"):
            findings.append({"check": "control-label", "status": "WARN",
                             "detail": f"<{control['tag']} name={control.get('name')}> 只有 placeholder："
                                       "输入后提示消失，它不是持久标签", "line": control.get("line")})
        else:
            findings.append({"check": "control-label", "status": "FAIL",
                             "detail": f"<{control['tag']} name={control.get('name')}> 没有任何可编程标签",
                             "line": control.get("line")})

    for link in parsed.links:
        if not link.get("ariaLabel") and not link.get("text") and not link.get("title"):
            findings.append({"check": "link-name", "status": "FAIL",
                             "detail": f"<a href={link.get('href')}> 没有可见文字也没有可编程名称",
                             "line": link.get("line")})

    pairs = inline_pairs(parsed.inline_styles)
    unresolved_sheets = []
    for name, css in resolve_css(path.parent, parsed):
        if css is None:
            unresolved_sheets.append(name)
            continue
        pairs.extend(declared_pairs(css, "stylesheet", name))
    measured = []
    for pair in pairs:
        ratio = contrast_ratio(pair["foreground"], pair["background"])
        if ratio is None:
            measured.append({**pair, "ratio": None, "levels": [],
                             "note": "颜色值无法静态解析（变量、渐变或跨继承），未判定"})
            continue
        passed = grade(ratio, baseline, large=bool(pair.get("largeText")))
        measured.append({**pair, "ratio": ratio, "levels": passed})
        if not passed:
            findings.append({"check": "contrast", "status": "FAIL",
                             "detail": f"{pair['foreground']} on {pair['background']} 对比度 {ratio}:1，"
                                       f"低于随包基线最低门槛", "ratio": ratio, "selector": pair.get("selector"),
                             "scope": pair.get("scope"), "sheet": pair.get("sheet")})
        elif "AA" not in passed:
            findings.append({"check": "contrast", "status": "WARN",
                             "detail": f"{pair['foreground']} on {pair['background']} 对比度 {ratio}:1，"
                                       f"只达到 {','.join(passed) or '无等级'}，未到 AA", "ratio": ratio,
                             "selector": pair.get("selector"), "scope": pair.get("scope"), "sheet": pair.get("sheet")})

    return {
        "source": str(path), "headings": len(levels), "images": len(parsed.images),
        "controls": len(parsed.controls), "links": len(parsed.links),
        "landmarks": [row["tag"] for row in parsed.landmarks],
        "externalStylesheets": unresolved_sheets,
        "declaredColourPairs": measured, "findings": findings,
    }


def check_palette(path, baseline):
    document = json.loads(path.read_text(encoding="utf-8"))
    tokens = document.get("tokens") if isinstance(document, dict) else None
    if tokens is None:
        tokens = document
    if not isinstance(tokens, dict) or not tokens:
        raise Refusal("INPUT_UNUSABLE", detail="调色板文件要是一个 { 名称: 颜色 } 对象，或带 tokens 字段的对象")
    rows = []
    names = list(tokens)
    for index, first in enumerate(names):
        for second in names[index + 1:]:
            ratio = contrast_ratio(tokens[first], tokens[second])
            if ratio is None:
                continue
            rows.append({"pair": f"{first}/{second}", "ratio": ratio, "levels": grade(ratio, baseline)})
    worst = min(rows, key=lambda row: row["ratio"]) if rows else None
    return {"source": str(path), "tokens": len(names), "pairs": len(rows), "worst": worst, "rows": rows,
            "thresholds": {row["level"]: row["min"] for row in baseline["levels"] if row.get("size") == "normal"}}


def thresholds_of(baseline):
    return {row["level"]: row["min"] for row in baseline["levels"] if row.get("size") == "normal"}


def render(payload):
    """Human-readable lines, in the same words the JSON carries: two output shapes, one set of facts."""
    if payload.get("error"):
        return f"拒绝：{payload['error']} · " + json.dumps(
            {key: value for key, value in payload.items() if key not in ("error", "capability")}, ensure_ascii=False)
    if payload["kind"] == "contrast":
        return (f"{payload['foreground']} on {payload['background']}：{payload['ratio']}:1 · "
                f"达到 {', '.join(payload['levels']) or '无等级（低于最低门槛）'}")
    if payload["kind"] == "palette-baseline":
        worst = payload.get("worst") or {}
        return (f"{payload['tokens']} 个色板成对对比：{payload['pairs']} 对，"
                f"最低 {worst.get('ratio', '无')}（{worst.get('pair', '无')}）")
    lines = [f"页面校验：{payload['pages']} 个页面，结论 {payload['conclusion']}"
             f"（FAIL {payload['counts']['FAIL']}／WARN {payload['counts']['WARN']}）"]
    for report in payload["reports"]:
        for finding in report["findings"]:
            lines.append(f"  [{finding['status']}] {Path(report['source']).name} {finding['check']}：{finding['detail']}")
        for href in report.get("externalStylesheets", []):
            lines.append(f"  [SKIP] {Path(report['source']).name} stylesheet：{href} 不在安装里，未判定其中的颜色对")
    lines.append("  未覆盖：" + "；".join(payload["notCovered"]))
    return "\n".join(lines)


def emit(payload, as_json, refuse=False):
    print(json.dumps(payload, indent=2, ensure_ascii=False, sort_keys=True) if as_json else render(payload))
    if refuse:
        sys.exit(2)


def main(argv=None):
    parser = argparse.ArgumentParser(description="产品无关的视觉基线校验（静态，不渲染）")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--contrast", nargs=2, metavar=("FOREGROUND", "BACKGROUND"), help="一对颜色的 WCAG 比值")
    group.add_argument("--check", metavar="PATH", help="校验一个页面或一个交付目录")
    group.add_argument("--baseline", metavar="JSON", help="校验一份调色板的成对对比度")
    parser.add_argument("--json", action="store_true", help="机器可读输出")
    args = parser.parse_args(argv)
    as_json = bool(args.json)

    try:
        baseline = load_baseline()
        if args.contrast:
            foreground, background = args.contrast
            ratio = contrast_ratio(foreground, background)
            if ratio is None:
                raise Refusal("INPUT_UNUSABLE", foreground=foreground, background=background,
                              detail="颜色值无法静态解析：不猜测，也不给结论")
            emit({"capability": "visual-intelligence", "kind": "contrast", "foreground": foreground,
                  "background": background, "ratio": ratio, "levels": grade(ratio, baseline),
                  "thresholds": thresholds_of(baseline),
                  "scope": "静态计算声明的颜色对，不代表浏览器里的实际合成结果"}, as_json)
            return 0
        if args.baseline:
            path = require_file(args.baseline, expected=(".json",))
            if path.is_dir():
                raise Refusal("INPUT_UNUSABLE", path=str(path), detail="调色板要是一个 JSON 文件，不是目录")
            emit({"capability": "visual-intelligence", "kind": "palette-baseline",
                  **check_palette(path, baseline)}, as_json)
            return 0
        files = collect_html(args.check)
        reports = [check_page(item, baseline) for item in files]
        counts = {status: sum(1 for report in reports for row in report["findings"] if row["status"] == status)
                  for status in ("FAIL", "WARN")}
        conclusion = "FAIL" if counts["FAIL"] else ("WARN" if counts["WARN"] else "PASS")
        emit({"capability": "visual-intelligence", "kind": "page-check", "pages": len(reports),
              "reports": reports, "counts": counts, "conclusion": conclusion,
              "thresholds": thresholds_of(baseline),
              "notCovered": ["未启动浏览器：布局、换行、实际渲染后的颜色合成与像素还原都没有被测量"]}, as_json)
        return 1 if counts["FAIL"] else 0
    except Refusal as refused:
        emit({"capability": "visual-intelligence", "error": refused.code, **refused.detail}, as_json, True)
    except json.JSONDecodeError as broken:
        emit({"capability": "visual-intelligence", "error": "INPUT_UNUSABLE", "detail": f"不是合法 JSON：{broken}"}, as_json, True)
    return 2


if __name__ == "__main__":
    sys.exit(main())
