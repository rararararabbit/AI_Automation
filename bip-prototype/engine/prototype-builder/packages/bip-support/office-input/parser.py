#!/usr/bin/env python3
"""Read-only OOXML requirement extraction. No Office automation or formula execution."""
from __future__ import annotations
import argparse
import datetime as dt
import decimal
import hashlib
from html.parser import HTMLParser
import io
import json
import math
import posixpath
import re
import sys
import zipfile
from pathlib import Path
import xml.etree.ElementTree as ET

VERSION = "bip-office-input/1.0.4"
LIMITS = {"inputBytes": 32 * 1024 * 1024, "expandedBytes": 64 * 1024 * 1024,
          "partBytes": 16 * 1024 * 1024, "entries": 10000, "cells": 200000}
BUILTIN_FORMATS = {0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00",
                   9: "0%", 10: "0.00%", 11: "0.00E+00", 14: "mm-dd-yy",
                   15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM",
                   19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss",
                   22: "m/d/yy h:mm", 49: "@"}
FIELD_NAMES = {"字段名", "字段名称", "字段", "field", "field name", "name"}
METRIC_NAMES = {"指标", "指标名", "指标名称", "metric", "metric name"}
PROPERTY_NAMES = {"规则": "rule", "约束": "rule", "说明": "rule",
                  "选择方式": "selectionMode", "单多选": "selectionMode",
                  "类型": "type", "字段类型": "type", "数据类型": "type", "控件": "type",
                  "必填": "required", "是否必填": "required", "是否必录": "required", "单位": "unit",
                  "精度": "precision", "小数位": "precision", "枚举": "options",
                  "选项": "options", "默认值": "default", "口径": "basis",
                  "统计口径": "basis", "公式": "formula", "计算公式": "formula",
                  "聚合": "aggregation", "聚合方式": "aggregation",
                  "范围": "population", "对象": "object", "所属对象": "object",
                  "来源字段": "field", "计算字段": "field", "分子": "numerator", "分母": "denominator"}
def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
def sha(value):
    return hashlib.sha256(value if isinstance(value, bytes) else str(value).encode()).hexdigest()
def local(tag):
    return tag.rsplit("}", 1)[-1]
def kids(node, name):
    return [x for x in node if local(x.tag) == name] if node is not None else []
def child(node, name):
    return next(iter(kids(node, name)), None)
def attr(node, name, default=None):
    if node is None:
        return default
    return next((v for k, v in node.attrib.items() if local(k) == name), default)
def xml_text(node):
    return "".join(n.text or "" for n in node.iter() if local(n.tag) == "t") if node is not None else ""
def loc_key(source):
    return {k: source[k] for k in ["kind", "part", "paragraph", "table", "row", "cell", "sheet", "address", "start", "end"] if k in source}
def issue(doc, code, reason, source=None, severity="review"):
    entry = {"code": code, "severity": severity, "reason": reason, "source": source or doc["source"]}
    doc["issues"].append(entry)
    return entry
def source(doc, **where):
    return {"kind": doc["kind"], "documentSha256": doc["documentSha256"], "inputId": doc["inputId"],
            "path": doc["path"], **where}
def extraction(doc, text, raw, value, status, where, **extra):
    if len(doc["extractions"]) >= LIMITS["cells"]: raise ValueError("Document exceeds extraction cell limit")
    src = source(doc, **where)
    payload = {"text": text, "raw": raw, "value": value, "valueStatus": status, **extra}
    cell_sha = sha(canonical(payload))
    out = {**payload, "source": {**src, "cellSha256": cell_sha},
           "evidenceId": "ev_" + sha(canonical([src, cell_sha]))[:24]}
    doc["extractions"].append(out)
    return out
def read_xml(z, name):
    data = z.read(name)
    if b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper():
        raise ValueError("XML declarations with entities/DOCTYPE are unsupported: " + name)
    return ET.fromstring(data)
def safe_zip(data):
    z = zipfile.ZipFile(io.BytesIO(data))
    infos = z.infolist()
    if len(infos) > LIMITS["entries"] or sum(i.file_size for i in infos) > LIMITS["expandedBytes"]:
        raise ValueError("Office archive exceeds extraction limits")
    seen = set()
    for i in infos:
        if i.filename in seen:
            raise ValueError("Duplicate Office part: " + i.filename)
        seen.add(i.filename)
        if i.flag_bits & 1 or i.file_size > LIMITS["partBytes"]:
            raise ValueError("Encrypted or oversized Office part: " + i.filename)
        if i.file_size > 1024 * 1024 and i.file_size > max(1, i.compress_size) * 250:
            raise ValueError("Excessive Office compression ratio: " + i.filename)
        if i.filename.startswith("/") or ".." in i.filename.split("/"):
            raise ValueError("Invalid Office part path: " + i.filename)
    return z
def word_image_format(data):
    if (len(data) >= 33 and data[:8] == bytes.fromhex("89504e470d0a1a0a") and data[12:16] == b"IHDR"
            and int.from_bytes(data[16:20], "big") > 0 and int.from_bytes(data[20:24], "big") > 0
            and data[-8:-4] == b"IEND"):
        return "png", "image/png"
    if len(data) >= 4 and data[:3] == bytes.fromhex("ffd8ff") and data[-2:] == bytes.fromhex("ffd9"):
        return "jpg", "image/jpeg"
    if (len(data) >= 16 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
            and int.from_bytes(data[4:8], "little") == len(data) - 8):
        return "webp", "image/webp"
    return None, None

def word_images(doc, z, element, where, section):
    """Record occurrences; available bytes are not recognized image content."""
    links = [(attr(n, "embed") or attr(n, "link") or attr(n, "id"), local(n.tag))
             for n in element.iter() if local(n.tag) in {"blip", "svgBlip", "imagedata"}]
    if not links:
        return
    relationships = {}
    rel_part = "word/_rels/document.xml.rels"
    if rel_part in z.namelist():
        for rel in read_xml(z, rel_part):
            rid = attr(rel, "Id")
            relationships.setdefault(rid, []).append(rel)
    images = doc.setdefault("images", [])
    for index, (rid, tag) in enumerate(links, 1):
        location = source(doc, **where, image=index)
        row = {"id": "word-image-" + sha(canonical([doc["documentSha256"], loc_key(location), where.get("block"),
                                                   where.get("paragraphInCell"), index, rid]))[:24],
               "relationshipId": rid, "source": location,
               "section": [{"paragraph": h["paragraph"], "level": h["level"], "text": h["text"]} for h in section],
               "reviewStatus": "NOT_REVIEWED", "recognition": "NOT_PERFORMED"}
        try:
            matches = relationships.get(rid, [])
            if len(matches) != 1:
                raise ValueError("Missing or duplicate image relationship")
            rel = matches[0]
            if attr(rel, "TargetMode") == "External":
                raise ValueError("External image is retained as an unresolved reference; it is not fetched")
            if not str(attr(rel, "Type", "")).endswith("/image"):
                raise ValueError("Drawing relationship is not an image")
            target = attr(rel, "Target", "")
            if not target or target.startswith("/") or chr(92) in target or re.search(r"[:?#%]", target):
                raise ValueError("Unsupported image target path")
            member = posixpath.normpath(posixpath.join("word", target))
            if not member.startswith("word/media/") or ".." in target.split("/"):
                raise ValueError("Image target must stay in word/media")
            info = z.getinfo(member)
            if info.is_dir() or ((info.external_attr >> 16) & 0o170000) == 0o120000:
                raise ValueError("Image target is not a regular package member")
            data = z.read(member)
            extension, media_type = word_image_format(data)
            row.update({"member": member, "sha256": sha(data), "bytes": len(data)})
            if extension is None:
                raise ValueError("Image format is not a complete PNG, JPEG or WebP; review the original document")
            row.update({"availability": "LOCAL_MEDIA", "extension": extension, "mimeType": media_type})
        except (KeyError, ValueError) as exc:
            row.update({"availability": "UNAVAILABLE", "reason": str(exc)})
            issue(doc, "WORD_IMAGE_UNAVAILABLE", str(exc), location)
        images.append(row)

def write_word_images(result, directory):
    """Copy only validated package image bytes into a caller-owned output."""
    destination = Path(directory).expanduser().absolute()
    destination.mkdir(parents=True, exist_ok=True)
    if destination.is_symlink() or not destination.is_dir():
        raise ValueError("Image output must be a non-symlink directory")
    for doc in result["documents"]:
        images = [row for row in doc.get("images", []) if row["availability"] == "LOCAL_MEDIA"]
        if not images:
            continue
        original = Path(doc["path"]).read_bytes()
        if sha(original) != doc["documentSha256"]:
            raise ValueError("Original document changed before image extraction")
        with safe_zip(original) as z:
            for row in images:
                data = z.read(row["member"])
                if sha(data) != row["sha256"] or len(data) != row["bytes"]:
                    raise ValueError("Image bytes differ from the parsed document")
                target = destination / (row["sha256"] + "." + row["extension"])
                if target.is_symlink():
                    raise ValueError("Image output cannot be a symlink")
                if target.exists():
                    if not target.is_file() or target.read_bytes() != data:
                        raise ValueError("Image output already contains different bytes")
                else:
                    with target.open("xb") as f:
                        f.write(data)

def normalized_scope(label, object_name="document", fallback="default"):
    label = (label or "").strip()
    if re.search(r"表头|主表|header", label, re.I):
        return {"object": object_name, "section": "header", "table": "header"}
    if re.search(r"表体|明细|子表|detail|lines", label, re.I):
        table = "lines" if label in {"表体", "明细", "子表", "detail", "lines"} else label
        return {"object": object_name, "section": "detail", "table": table}
    return {"object": object_name, "section": "unspecified", "table": fallback}
def paragraph_text(p):
    bits = []
    for n in p.iter():
        tag = local(n.tag)
        if tag == "t": bits.append(n.text or "")
        elif tag == "tab": bits.append("\t")
        elif tag in {"br", "cr"}: bits.append("\n")
    return "".join(bits)
def paragraph_unsupported(doc, p, src):
    for tag, code in [("ins", "TRACKED_CHANGE"), ("del", "TRACKED_CHANGE"),
                      ("drawing", "DRAWING_NOT_PARSED"), ("object", "EMBEDDED_OBJECT_NOT_PARSED"),
                      ("txbxContent", "TEXT_BOX_NOT_PARSED"), ("fldChar", "WORD_FIELD_NOT_EVALUATED")]:
        if any(local(n.tag) == tag for n in p.iter()):
            issue(doc, code, "Content requires independent review; it is not a confirmed field value", src)
def declared_word_table_scope(doc, element, inherited, table_index):
    """Only a merged metadata row can declare the whole field table scope."""
    declarations = []
    marker = re.compile(r"^(表头|主表|表体|明细|子表)\s*[：:]\s*([^。；;\n]*)$")
    for ri, row in enumerate(kids(element, "tr")[:20], 1):
        cells = kids(row, "tc")
        texts = ["\n".join(paragraph_text(p) for p in kids(cell, "p")).strip() for cell in cells]
        nonempty = [text for text in texts if text]
        # Data rows and quoted prose are never table-scope declarations.
        if not nonempty or not all(marker.fullmatch(text) or re.fullmatch(r"表名\s*[：:]\s*[^。；;\n]*", text) for text in nonempty):
            continue
        for ci, (cell, text) in enumerate(zip(cells, texts), 1):
            if not marker.fullmatch(text) or int(attr(child(child(cell, "tcPr"), "gridSpan"), "val", "1")) <= 1:
                continue
            declarations.append((normalized_scope(text, inherited["object"], inherited["table"]), ri, ci))
    sections = {value["section"] for value, _, _ in declarations}
    conflict = len(sections) > 1 or sections and inherited["section"] != "unspecified" and inherited["section"] not in sections
    if conflict:
        issue(doc, "TABLE_SCOPE_CONFLICT", "Merged table scope declarations conflict with each other or the preceding heading", source(doc, part="word/document.xml", table=table_index))
        return inherited
    return declarations[0][0] if declarations and inherited["section"] == "unspecified" else inherited

def word_outline(element, styles):
    """Resolve real OOXML outline levels, including style inheritance."""
    prop = child(element, "pPr")
    style_id = attr(child(prop, "pStyle"), "val")
    level = attr(child(prop, "outlineLvl"), "val")
    chain, seen, current = [], set(), style_id
    while current is not None:
        if current in seen: raise ValueError("Cyclic Word paragraph style inheritance")
        seen.add(current)
        style = styles.get(current)
        if style is None: break
        chain.append(current)
        if level is None: level = attr(child(child(style, "pPr"), "outlineLvl"), "val")
        current = attr(child(style, "basedOn"), "val")
    if level is None: return None
    if not str(level).isdigit() or not 0 <= int(level) <= 9: raise ValueError("Invalid Word outline level")
    if int(level) == 9: return None
    return {"level": int(level) + 1, "styleId": style_id, "styleChain": chain}

def parse_docx(doc, z, options):
    root = read_xml(z, "word/document.xml")
    if local(root.tag) != "document": raise ValueError("Invalid Word document root")
    body = child(root, "body")
    if body is None: raise ValueError("Word document body is missing")
    styles = {attr(style, "styleId"): style for style in read_xml(z, "word/styles.xml")
              if local(style.tag) == "style" and attr(style, "type") == "paragraph"} if "word/styles.xml" in z.namelist() else {}
    structure = {"version": 1, "headings": [], "blocks": []}
    doc["wordStructure"] = structure
    ancestors = []
    heading, pi, ti = "", 0, 0
    for block_index, element in enumerate(body, 1):
        tag = local(element.tag)
        if tag == "p":
            pi += 1
            text = paragraph_text(element)
            e = extraction(doc, text, text, text, "value" if text else "empty-string",
                           {"part": "word/document.xml", "paragraph": pi}, category="paragraph")
            outline = word_outline(element, styles)
            if outline and text.strip():
                while ancestors and ancestors[-1]["level"] >= outline["level"]: ancestors.pop()
                item = {**outline, "paragraph": pi, "text": text.strip(), "source": e["source"], "evidenceId": e["evidenceId"]}
                structure["headings"].append(item)
                ancestors.append(item)
            structure["blocks"].append({"index": block_index, "kind": "paragraph", "paragraph": pi,
                                        "section": [item["paragraph"] for item in ancestors],
                                        "drawings": [attr(n, "embed") for n in element.iter() if local(n.tag) == "blip" and attr(n, "embed")]})
            paragraph_unsupported(doc, element, e["source"])
            word_images(doc, z, element, {"part": "word/document.xml", "paragraph": pi, "block": block_index}, ancestors)
            if re.search(r"表头|表体|明细|主表|子表|指标|事实", text): heading = text
        elif tag == "tbl":
            ti += 1
            structure["blocks"].append({"index": block_index, "kind": "table", "table": ti,
                                        "section": [item["paragraph"] for item in ancestors]})
            table_scope = normalized_scope(heading, options.get("object", "document"), "table:" + str(ti))
            table_scope = declared_word_table_scope(doc, element, table_scope, ti)
            table_scope.update(options.get("scope", {}))
            rows, anchors = [], {}
            for ri, row in enumerate(kids(element, "tr"), 1):
                cells = []
                before = child(child(row, "trPr"), "gridBefore")
                logical = int(attr(before, "val", "0")) + 1
                for ci, cell in enumerate(kids(row, "tc"), 1):
                    prop = child(cell, "tcPr")
                    span = int(attr(child(prop, "gridSpan"), "val", "1"))
                    vm = child(prop, "vMerge")
                    merge = attr(vm, "val", "continue") if vm is not None else None
                    where = {"part": "word/document.xml", "table": ti, "row": ri, "cell": ci}
                    merge_anchor = anchors.get(logical) if merge == "continue" else None
                    if merge == "restart":
                        merge_anchor = {"table": ti, "row": ri, "cell": ci, "logicalColumn": logical}
                    if merge is None:
                        for col in range(logical, logical + span): anchors.pop(col, None)
                    elif merge_anchor:
                        for col in range(logical, logical + span): anchors[col] = merge_anchor
                    text = "\n".join(paragraph_text(p) for p in kids(cell, "p"))
                    e = extraction(doc, text, text, text, "value" if text else "empty-string", where,
                                   category="cell", logicalColumn=logical, gridSpan=span,
                                   verticalMerge=merge, mergeAnchor=merge_anchor,
                                   inherited=merge == "continue", scope=table_scope)
                    if merge == "continue" and not merge_anchor:
                        issue(doc, "UNRESOLVED_MERGE_ANCHOR", "Vertical continuation has no restart anchor", e["source"])
                    for ci_p, p in enumerate(kids(cell, "p"), 1):
                        paragraph_unsupported(doc, p, e["source"])
                        word_images(doc, z, p, {**where, "block": block_index, "paragraphInCell": ci_p}, ancestors)
                    if kids(cell, "tbl"):
                        issue(doc, "NESTED_TABLE_NOT_PARSED", "Nested table is excluded; parent physical cell is located", e["source"])
                    if child(prop, "hMerge") is not None:
                        issue(doc, "LEGACY_HORIZONTAL_MERGE", "Legacy hMerge requires review; gridSpan is preserved", e["source"])
                    cells.append(e); logical += span
                rows.append(cells)
            doc["tables"].append({"source": source(doc, part="word/document.xml", table=ti),
                                  "label": heading, "scope": table_scope, "rows": rows})
        elif tag not in {"sectPr"}:
            issue(doc, "UNSUPPORTED_WORD_BLOCK", "Unsupported body block: " + tag,
                  source(doc, part="word/document.xml", block=tag))
    for name in sorted(z.namelist()):
        if re.match(r"word/(header|footer|footnotes|endnotes|comments)\d*\.xml$", name):
            issue(doc, "WORD_PART_NOT_PARSED", "Part is retained in original file and excluded from confirmed extraction",
                  source(doc, part=name))
        if name.endswith(".rels"):
            for rel in read_xml(z, name):
                if attr(rel, "TargetMode") == "External":
                    issue(doc, "EXTERNAL_RELATIONSHIP", "External target is not fetched", source(doc, part=name, relationship=attr(rel, "Id")))

def col_index(letters):
    n = 0
    for c in letters: n = n * 26 + ord(c) - 64
    return n
def col_letters(n):
    out = ""
    while n:
        n, r = divmod(n - 1, 26); out = chr(65 + r) + out
    return out
def address_parts(address):
    m = re.fullmatch(r"\$?([A-Z]+)\$?([1-9]\d*)", address)
    if not m: raise ValueError("Invalid cell address: " + str(address))
    return int(m.group(2)), col_index(m.group(1))
def range_parts(ref):
    a, _, b = ref.partition(":")
    r1, c1 = address_parts(a); r2, c2 = address_parts(b or a)
    if r2 < r1 or c2 < c1: raise ValueError("Invalid cell range: " + ref)
    return r1, c1, r2, c2
def numeric_value(raw):
    n = decimal.Decimal(raw)
    if not n.is_finite(): raise ValueError("Non-finite cell number")
    return int(n) if n == n.to_integral_value() else float(n)
def date_display(raw, fmt, epoch):
    n = decimal.Decimal(raw)
    whole = int(n.to_integral_value(rounding=decimal.ROUND_FLOOR))
    fraction = n - whole
    leap = epoch == "1900" and whole == 60
    if leap:
        date = dt.datetime(1900, 2, 28)
        year, month, day = 1900, 2, 29
    else:
        offset = whole - (1 if epoch == "1900" and whole > 60 else 0)
        base = dt.datetime(1904, 1, 1) if epoch == "1904" else dt.datetime(1899, 12, 31)
        date = base + dt.timedelta(days=offset)
        year, month, day = date.year, date.month, date.day
    seconds = int((fraction * 86400).quantize(decimal.Decimal("1"), rounding=decimal.ROUND_HALF_UP))
    hour, minute, second = (seconds // 3600) % 24, (seconds // 60) % 60, seconds % 60
    iso = f"{year:04}-{month:02}-{day:02}" + (f"T{hour:02}:{minute:02}:{second:02}" if fraction else "")
    formats = {"yyyy-mm-dd": f"{year:04}-{month:02}-{day:02}",
               "yyyy/mm/dd": f"{year:04}/{month:02}/{day:02}",
               "yyyy/m/d": f"{year}/{month}/{day}", "m/d/yy": f"{month}/{day}/{year % 100:02}",
               "mm-dd-yy": f"{month:02}-{day:02}-{year % 100:02}",
               "mm/dd/yyyy": f"{month:02}/{day:02}/{year:04}",
               "yyyy-mm": f"{year:04}-{month:02}", "yyyy/mm": f"{year:04}/{month:02}",
               "h:mm": f"{hour}:{minute:02}", "hh:mm": f"{hour:02}:{minute:02}",
               "h:mm:ss": f"{hour}:{minute:02}:{second:02}",
               "hh:mm:ss": f"{hour:02}:{minute:02}:{second:02}",
               "yyyy-mm-dd hh:mm:ss": f"{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}:{second:02}",
               "m/d/yy h:mm": f"{month}/{day}/{year % 100:02} {hour}:{minute:02}"}
    return formats.get(fmt.lower()), iso, leap
def format_number(raw, fmt, epoch):
    n = decimal.Decimal(raw)
    if fmt in {"General", "@"}: return raw, None, False
    if re.search(r"[ydhs]", re.sub(r'"[^"]*"|\\.', "", fmt), re.I):
        return date_display(raw, fmt, epoch)
    if re.fullmatch(r"0{2,}", fmt) and n == n.to_integral_value():
        return ("-" if n < 0 else "") + str(abs(int(n))).zfill(len(fmt)), None, False
    m = re.fullmatch(r"(#,##)?0(?:\.(0+))?(%)?", fmt)
    if m:
        precision = len(m.group(2) or "")
        value = n * 100 if m.group(3) else n
        q = value.quantize(decimal.Decimal(1).scaleb(-precision), rounding=decimal.ROUND_HALF_UP)
        return format(q, ("," if m.group(1) else "") + "." + str(precision) + "f") + ("%" if m.group(3) else ""), None, False
    return None, None, False
def parse_xlsx(doc, z, options):
    book = read_xml(z, "xl/workbook.xml")
    if local(book.tag) != "workbook": raise ValueError("Invalid workbook root")
    epoch = "1904" if attr(child(book, "workbookPr"), "date1904", "0") in {"1", "true"} else "1900"
    doc["dateSystem"] = epoch
    rels = {attr(x, "Id"): x for x in read_xml(z, "xl/_rels/workbook.xml.rels")}
    strings = []
    if "xl/sharedStrings.xml" in z.namelist():
        for item in read_xml(z, "xl/sharedStrings.xml"):
            strings.append("".join((n.text or "") for n in kids(item, "t")) +
                           "".join(xml_text(r) for r in kids(item, "r")))
    formats, styles = dict(BUILTIN_FORMATS), [0]
    if "xl/styles.xml" in z.namelist():
        style_root = read_xml(z, "xl/styles.xml")
        for x in kids(child(style_root, "numFmts"), "numFmt"):
            formats[int(attr(x, "numFmtId"))] = attr(x, "formatCode", "")
        styles = [int(attr(x, "numFmtId", "0")) for x in kids(child(style_root, "cellXfs"), "xf")] or [0]
    for sheet in kids(child(book, "sheets"), "sheet"):
        name, state = attr(sheet, "name"), attr(sheet, "state", "visible")
        rel = rels.get(attr(sheet, "id"))
        if rel is None: raise ValueError("Missing worksheet relationship: " + str(name))
        if attr(rel, "TargetMode") == "External":
            issue(doc, "EXTERNAL_SHEET_NOT_PARSED", "External worksheet is not fetched", source(doc, sheet=name)); continue
        target = attr(rel, "Target", "")
        part = target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join("xl", target))
        if part.startswith("../") or part not in z.namelist(): raise ValueError("Invalid worksheet target: " + target)
        root = read_xml(z, part)
        if local(root.tag) != "worksheet":
            issue(doc, "UNSUPPORTED_SHEET_TYPE", "Only worksheet cells are supported", source(doc, sheet=name, part=part)); continue
        scope = normalized_scope(name, options.get("object", "document"), "sheet:" + name)
        scope.update(options.get("scope", {}))
        columns = [{"min": int(attr(c, "min")), "max": int(attr(c, "max")),
                    "hidden": attr(c, "hidden", "0") in {"1", "true"}}
                   for c in kids(child(root, "cols"), "col")]
        merges = [attr(m, "ref") for m in kids(child(root, "mergeCells"), "mergeCell")]
        merge_map = {}
        for ref in merges:
            r1, c1, r2, c2 = range_parts(ref)
            if (r2 - r1 + 1) * (c2 - c1 + 1) > LIMITS["cells"]: raise ValueError("Merge range exceeds cell limit")
            for rr in range(r1, r2 + 1):
                for cc in range(c1, c2 + 1):
                    key = (rr, cc)
                    if key in merge_map: issue(doc, "OVERLAPPING_MERGES", "Overlapping merged ranges", source(doc, sheet=name, address=f"{col_letters(cc)}{rr}"))
                    merge_map[key] = {"range": ref, "anchor": f"{col_letters(c1)}{r1}"}
        rows_xml = kids(child(root, "sheetData"), "row")
        raw_cells, hidden_rows = {}, {}
        for rx in rows_xml:
            ri = int(attr(rx, "r", "0"))
            if not ri: raise ValueError("Row without numeric coordinate")
            hidden_rows[ri] = attr(rx, "hidden", "0") in {"1", "true"}
            for cx in kids(rx, "c"):
                address = attr(cx, "r", "")
                rr, cc = address_parts(address)
                if rr != ri or (rr, cc) in raw_cells: raise ValueError("Duplicate or inconsistent cell coordinate: " + address)
                raw_cells[(rr, cc)] = cx
        keys = set(raw_cells) | set(merge_map)
        if not keys:
            doc["tables"].append({"source": source(doc, sheet=name), "label": name, "scope": scope, "rows": [], "state": state}); continue
        min_r, max_r = min(r for r, c in keys), max(r for r, c in keys)
        min_c, max_c = min(c for r, c in keys), max(c for r, c in keys)
        if (max_r - min_r + 1) * (max_c - min_c + 1) > LIMITS["cells"]: raise ValueError("Used worksheet rectangle exceeds cell limit: " + name)
        rows = []
        if state != "visible": issue(doc, "HIDDEN_SHEET", "Hidden sheet is retained but requires input-scope selection", source(doc, sheet=name))
        for ri, hidden in hidden_rows.items():
            if hidden: issue(doc, "HIDDEN_ROW", "Hidden row requires input-scope selection", source(doc, sheet=name, row=ri))
        for col in columns:
            if col["hidden"]: issue(doc, "HIDDEN_COLUMN", "Hidden columns require input-scope selection", source(doc, sheet=name, range=f"{col_letters(col['min'])}:{col_letters(col['max'])}"))
        for ri in range(min_r, max_r + 1):
            row = []
            for ci in range(min_c, max_c + 1):
                cx, addr = raw_cells.get((ri, ci)), f"{col_letters(ci)}{ri}"
                t = attr(cx, "t", "n")
                style = int(attr(cx, "s", "0"))
                num_fmt_id = styles[style] if 0 <= style < len(styles) else None
                fmt = formats.get(num_fmt_id)
                v, f = child(cx, "v"), child(cx, "f")
                raw = v.text if v is not None else None
                formula = None if f is None else {"text": f.text or "", "attributes": {local(k): a for k, a in f.attrib.items()}}
                cache_present = f is not None and v is not None and v.text is not None
                value, display, iso, leap = None, None, None, False
                cell_error = None
                status = "missing" if cx is None else "blank"
                if f is not None and not cache_present: status = "formula-uncached"
                elif t == "inlineStr" and child(cx, "is") is not None:
                    raw = xml_text(child(cx, "is")); value = raw; display = raw
                    status = "value" if raw else "empty-string"
                elif raw is not None:
                    status = "value"
                    try:
                        if t == "s":
                            si = int(raw)
                            if si < 0: raise ValueError("Negative shared string index")
                            value = strings[si]; display = value
                        elif t in {"str", "d"}: value = raw; display = raw
                        elif t == "b":
                            if raw not in {"0", "1"}: raise ValueError("Invalid boolean lexeme")
                            value = raw == "1"; display = "TRUE" if value else "FALSE"
                        elif t == "e": value = raw; display = raw; status = "error"
                        elif t == "n":
                            value = numeric_value(raw)
                            display, iso, leap = format_number(raw, fmt or "", epoch)
                        else: status = "unsupported-type"
                    except (ValueError, IndexError, OverflowError, decimal.InvalidOperation) as exc:
                        value, display, status, cell_error = None, None, "invalid-value", str(exc)
                hidden = {"sheet": state != "visible", "row": hidden_rows.get(ri, False),
                          "column": any(c["hidden"] and c["min"] <= ci <= c["max"] for c in columns)}
                merged = merge_map.get((ri, ci))
                e = extraction(doc, display if display is not None else (str(value) if value is not None else ""),
                               raw, value, status, {"part": part, "sheet": name, "address": addr},
                               category="cell", dataType=t, row=ri, column=ci, display=display,
                               numberFormat=fmt, numberFormatId=num_fmt_id, styleIndex=style,
                               dateSystem=epoch, dateValue=iso, formula=formula,
                               cachedRaw=raw if f is not None else None, cachePresent=cache_present,
                               hidden=hidden, merge=merged, mergedContinuation=bool(merged and merged["anchor"] != addr),
                               scope=scope)
                if cell_error: issue(doc, "INVALID_CELL_VALUE", "Stored value preserved; typed value is unknown: " + cell_error, e["source"])
                if status == "formula-uncached": issue(doc, "FORMULA_WITHOUT_CACHE", "Formula is preserved; result is unknown and is not recalculated", e["source"])
                if status == "unsupported-type": issue(doc, "UNSUPPORTED_CELL_TYPE", "Cell type is unsupported: " + t, e["source"])
                if status == "error": issue(doc, "CELL_ERROR", "Source cell contains an Excel error: " + str(raw), e["source"])
                if t == "n" and value is not None and display is None:
                    issue(doc, "UNSUPPORTED_NUMBER_FORMAT", "Raw value preserved; display format needs review: " + str(fmt), e["source"])
                if leap: issue(doc, "EXCEL_1900_LEAP_DAY", "Excel serial 60 is its non-Gregorian 1900-02-29 compatibility date", e["source"], "info")
                if t == "n" and isinstance(value, int) and abs(value) > 2 ** 53 - 1:
                    issue(doc, "NUMBER_EXCEEDS_JS_PRECISION", "Use raw decimal text; JavaScript number cannot preserve this integer", e["source"])
                if f is not None and attr(f, "t", "normal") != "normal":
                    issue(doc, "SHARED_OR_ARRAY_FORMULA", "Formula attributes and cache preserved; formula expansion is unsupported", e["source"])
                row.append(e)
            rows.append(row)
        doc["tables"].append({"source": source(doc, sheet=name, part=part), "label": name,
                              "scope": scope, "rows": rows, "state": state, "merges": merges,
                              "hiddenRows": [r for r, h in hidden_rows.items() if h], "columns": columns})
        for n in root:
            if local(n.tag) in {"drawing", "legacyDrawing", "oleObjects", "extLst"}:
                issue(doc, "UNSUPPORTED_SHEET_CONTENT", "Worksheet content not parsed: " + local(n.tag), source(doc, sheet=name, part=part, element=local(n.tag)))
    for name in sorted(z.namelist()):
        if name.startswith("xl/externalLinks/") or "vbaProject" in name:
            issue(doc, "EXTERNAL_OR_MACRO_PART", "External link or macro is never executed or fetched", source(doc, part=name))

def structured_options(text):
    """Strict literal candidate data; never repair JSON or manufacture hierarchy."""
    def unique_object(pairs):
        result = {}
        for key, value in pairs:
            if key in result: raise ValueError("Duplicate JSON property: " + key)
            result[key] = value
        return result
    def constant(token):
        raise ValueError("Non-finite JSON number: " + token)
    try:
        value = json.loads(text, object_pairs_hook=unique_object, parse_constant=constant)
        seen = set()
        allowed = {"value", "label", "code", "alias", "disabled", "data", "children"}
        def visit(items, depth=0):
            if not isinstance(items, list): raise ValueError("options/children must be arrays")
            if depth > 40: raise ValueError("Reference options exceed depth 40")
            for item in items:
                if len(seen) >= 10000: raise ValueError("Reference options exceed 10000 nodes")
                identity = item if isinstance(item, str) else item.get("value") if isinstance(item, dict) else None
                if not isinstance(identity, str) or not identity.strip(): raise ValueError("Candidate IDs must be nonempty strings")
                if identity in seen: raise ValueError("Duplicate candidate ID: " + identity)
                seen.add(identity)
                if isinstance(item, str): continue
                if set(item) - allowed: raise ValueError("Unknown candidate property: " + sorted(set(item) - allowed)[0])
                if not isinstance(item.get("label"), str) or not item["label"].strip(): raise ValueError("Candidate objects require a nonempty label")
                for key in ("code", "alias"):
                    if key in item and not isinstance(item[key], str): raise ValueError(key + " must be a string")
                if "disabled" in item and type(item["disabled"]) is not bool: raise ValueError("disabled must be boolean")
                if "data" in item:
                    if not isinstance(item["data"], dict): raise ValueError("Candidate data must be an object")
                    for key, data in item["data"].items():
                        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", key) or key in {"__proto__", "constructor", "prototype", "prototypeFieldState"}: raise ValueError("Invalid candidate data key")
                        if not (data is None or isinstance(data, (str, bool)) or type(data) in (int, float) and math.isfinite(data) and (type(data) is float and not data.is_integer() or abs(data) <= 2 ** 53 - 1)): raise ValueError("Candidate data must contain losslessly supported finite scalar values")
                if "children" in item: visit(item["children"], depth + 1)
        visit(value)
        return value
    except (ValueError, RecursionError, OverflowError) as error:
        return {"$invalidStructuredOptions": str(error)}

def candidate_value(prop, text):
    if prop == "selectionMode":
        return {"单选": "single", "多选": "multiple", "single": "single", "multiple": "multiple"}.get(text, text)
    if prop == "required":
        return {"是": True, "必填": True, "必录": True, "true": True, "y": True, "yes": True, "否": False, "非必填": False, "false": False, "n": False, "no": False}.get(text.lower(), text)
    if prop == "precision" and re.fullmatch(r"\d+", text): return int(text)
    if prop == "options":
        if text.startswith(("[", "{", "```")): return structured_options(text)
        return [s.strip() for s in re.split(r"[,，;；、|]", text) if s.strip()]
    return text
def properties_from(prop, e):
    text = e["text"].strip()
    if not text: return []
    if prop != "rule": return [(prop, candidate_value(prop, text))]
    out, remaining = [], text
    for token, key, value in [("非必填", "required", False), ("必填", "required", True),
                              ("单选", "selectionMode", "single"), ("多选", "selectionMode", "multiple")]:
        if token in remaining:
            out.append((key, value)); remaining = remaining.replace(token, "")
    remaining = remaining.strip(" ，,、;；。")
    if remaining: out.append(("rule", remaining))
    return out
def eligible(doc, e, options):
    if e.get("inherited") or e.get("mergedContinuation"): return False
    if e["valueStatus"] not in {"value", "empty-string", "blank", "missing"}: return False
    if any(e.get("hidden", {}).values()) and not options.get("includeHidden", False): return False
    key = loc_key(e["source"])
    return not any(i["severity"] != "info" and loc_key(i["source"]) == key for i in doc["issues"])
def entity_id(kind, scope, name, unit=""):
    return kind + "_" + sha(canonical([scope, name, unit]))[:20]
def table_semantics(doc, table, options):
    rows = table["rows"]
    if not rows: return [], [], []
    header_index, mode, name_col = None, None, None
    dictionary = bool(re.search(r"字典|枚举|选项|dictionary", table["label"], re.I))
    fact_role = bool(re.search(r"事实|^(?:演示|示例|模拟|原始|业务)?数据$|^(?:facts?|records|actuals?)(?:$|[ _-])", table["label"], re.I))
    for ri, row in enumerate([] if dictionary or fact_role else rows[:20]):
        for ci, e in enumerate(row):
            label = e["text"].strip().lower()
            if label in FIELD_NAMES | METRIC_NAMES and eligible(doc, e, options):
                header_index, mode, name_col = ri, ("field" if label in FIELD_NAMES else "metric"), ci
                break
        if header_index is not None: break
    entities, facts, unknown = [], [], []
    if header_index is not None:
        headers = [e["text"].strip() for e in rows[header_index]]
        for ordinal, row in enumerate(rows[header_index + 1:], 1):
            metadata = [cell["text"].strip() for cell in row if cell["text"].strip()]
            if any(cell.get("gridSpan", 1) > 1 for cell in row) and metadata and all(re.fullmatch(r"(?:表头|主表|表体|明细|子表|表名)\s*[：:]\s*[^。；;\n]*", text) for text in metadata):
                continue
            if name_col >= len(row): continue
            label_cell = row[name_col]
            name = label_cell["text"].strip()
            if not name or not eligible(doc, label_cell, options): continue
            scope = dict(table["scope"])
            unit_key = ""
            for ci, e in enumerate(row):
                if ci < len(headers) and PROPERTY_NAMES.get(headers[ci]) == "unit" and eligible(doc, e, options):
                    unit_key = e["text"].strip()
            eid = entity_id(mode, scope, name, unit_key)
            props = [("name", name, label_cell)]
            for ci, e in enumerate(row):
                if ci == name_col or ci >= len(headers) or not eligible(doc, e, options): continue
                prop = PROPERTY_NAMES.get(headers[ci])
                if prop:
                    for p, v in properties_from(prop, e):
                        props.append((p, v, e))
                        if p == "options" and isinstance(v, dict) and "$invalidStructuredOptions" in v:
                            issue(doc, "INVALID_STRUCTURED_OPTIONS", v["$invalidStructuredOptions"], e["source"])
                elif e["text"].strip():
                    issue(doc, "UNMAPPED_DEFINITION_COLUMN", "Definition column is retained but not interpreted: " + headers[ci], e["source"])
            entities.append({"id": eid, "kind": mode, "name": name, "scope": scope,
                             "unitKey": unit_key, "order": ordinal, "properties": props})
    elif dictionary or re.search(r"事实|数据|fact|records|actual", table["label"], re.I):
        header = next((ri for ri, row in enumerate(rows) if any(e["text"] for e in row)), None)
        if header is not None:
            labels = [e["text"].strip() for e in rows[header]]
            for row in rows[header + 1:]:
                if not any(e["valueStatus"] not in {"missing", "blank", "empty-string"} for e in row): continue
                cells = []
                for ci, e in enumerate(row):
                    if ci >= len(labels) or not labels[ci]: continue
                    cells.append({"name": labels[ci], "value": e["value"], "raw": e["raw"],
                                  "display": e.get("display", e["text"]), "valueStatus": e["valueStatus"],
                                  "numberFormat": e.get("numberFormat"), "formula": e.get("formula"),
                                  "source": e["source"], "evidenceId": e["evidenceId"],
                                  "eligible": eligible(doc, e, options)})
                fact = {"id": "fact_" + sha(canonical([doc["documentSha256"], [e["source"] for e in row]]))[:20],
                        "scope": table["scope"], "values": cells,
                        "dataMode": options.get("dataMode", "demo" if re.search(r"演示|示例|模拟|demo", table["label"], re.I) else "unconfirmed"),
                        "rowKind": "dictionary" if dictionary else "subtotal" if any(re.fullmatch(r"(?:合计|总计|小计|汇总|subtotal|total)", e["text"].strip(), re.I) for e in row) else "detail",
                        "status": "pending" if any(not c["eligible"] for c in cells) else "extracted",
                        "source": row[0]["source"]}
                fact["reconciliationEligible"] = fact["rowKind"] == "detail" and fact["dataMode"] == "real" and fact["status"] == "extracted"
                facts.append(fact)
    elif any(e["text"].strip() for row in rows for e in row):
        issue(doc, "UNCLASSIFIED_TABLE", "Table is extracted with locations; field/metric/fact role is not declared", table["source"])
        unknown.append(table["source"])
    return entities, facts, unknown
def evidence(e):
    return {"source": e["source"], "evidenceId": e["evidenceId"], "quote": e["text"],
            "raw": e["raw"], "valueStatus": e["valueStatus"]}
def resolve_entities(items, policy):
    grouped, conflicts = {}, []
    for item in items:
        if item["id"] not in grouped:
            grouped[item["id"]] = {k: v for k, v in item.items() if k != "properties"}
            grouped[item["id"]]["properties"] = {}
        group = grouped[item["id"]]
        group["order"] = min(group["order"], item["order"])
        for prop, value, e in item["properties"]:
            group["properties"].setdefault(prop, []).append({"value": value, **evidence(e)})
    for entity in grouped.values():
        for prop, candidates in entity["properties"].items():
            # Sort by source identity/value, never by caller input order.
            unique = {canonical(c): c for c in candidates}
            candidates = sorted(unique.values(), key=canonical)
            by_value = {}
            for c in candidates: by_value.setdefault(canonical(c["value"]), []).append(c)
            choices = [{"value": cs[0]["value"], "sources": [{k: v for k, v in c.items() if k != "value"} for c in cs]}
                       for key, cs in sorted(by_value.items())]
            status, selected, decision = ("confirmed", choices[0]["value"], None) if len(choices) == 1 else ("pending", None, None)
            corrections = [d for d in policy.get("decisions", []) if d.get("entityId") == entity["id"] and d.get("property") == prop]
            if corrections:
                if len({canonical(d.get("value")) for d in corrections}) == 1 and all(d.get("reason") and d.get("source") for d in corrections):
                    d = sorted(corrections, key=canonical)[0]
                    status, selected, decision = "confirmed", d["value"], {"kind": "user-correction", **d}
                else: status, selected, decision = "pending", None, {"kind": "invalid-or-conflicting-correction"}
            elif len(choices) > 1 and policy.get("priority"):
                rank = {s: i for i, s in enumerate(policy["priority"])}
                def best_rank(choice):
                    return min(rank.get(s["source"]["documentSha256"], len(rank)) for s in choice["sources"])
                ranked = sorted(choices, key=lambda c: (best_rank(c), canonical(c)))
                if best_rank(ranked[0]) < best_rank(ranked[1]):
                    status, selected = "confirmed", ranked[0]["value"]
                    decision = {"kind": "declared-document-priority", "reason": "Explicit input SHA priority", "priority": policy["priority"]}
            if prop == "options" and any(isinstance(c["value"], dict) and "$invalidStructuredOptions" in c["value"] for c in candidates):
                status, selected, decision = "pending", None, {"kind": "invalid-structured-options", "reason": "Original option JSON must be corrected at its source; it is not a string candidate or an inferred domain"}
            entry = {"status": status, "value": selected, "alternatives": choices, "decision": decision,
                     "sources": [s for c in choices for s in c["sources"]]}
            entity["properties"][prop] = entry
            if len(choices) > 1 or status == "pending":
                conflicts.append({"id": "conflict_" + sha(canonical([entity["id"], prop, choices]))[:20],
                                  "entityId": entity["id"], "kind": entity["kind"], "name": entity["name"],
                                  "scope": entity["scope"], "property": prop, **entry,
                                  "affected": [entity["id"] + "." + prop]})
        entity["status"] = "pending" if any(v["status"] == "pending" for v in entity["properties"].values()) else "extracted"
        names = entity["properties"]["name"]["sources"]
        entity["sources"] = names
        entity["source"] = names[0]["source"]
        entity["sourceQuote"] = entity["name"]
        section = entity["scope"]["section"]
        if entity["kind"] == "field" and section in {"header", "detail"}:
            collection = entity["scope"]["table"]
            key_scope = section if collection in {"header", "lines"} else section + ":" + collection
            if entity["scope"]["object"] != "document": key_scope += ":object:" + entity["scope"]["object"]
            if entity["unitKey"]: key_scope += ":unit:" + entity["unitKey"]
            entity["runtimeKey"] = "field_" + ("h_" if section == "header" else "d_") + sha(key_scope + "\0" + entity["name"])[:10]
    ordered = sorted(grouped.values(), key=lambda e: (e["scope"]["object"],
                     {"header": 0, "detail": 1, "unspecified": 2}.get(e["scope"]["section"], 3),
                     e["scope"]["table"], e["order"], e["id"]))
    return ordered, sorted(conflicts, key=lambda c: (c["entityId"], c["property"]))
class RequirementHTML(HTMLParser):
    """Extract document content without a browser, resource loader or CSS/JS engine."""
    ignored = {"head", "title", "script", "style", "template", "noscript", "iframe", "object"}
    void = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
    headings = {f"h{i}": "#" * i + " " for i in range(1, 7)}
    blocks = {"p", "div", "section", "article", "main", "header", "footer", "aside", "blockquote",
              "li", "dt", "dd", "ul", "ol", "dl", "pre", "figure", "figcaption", "hr", *headings}

    def __init__(self, doc):
        super().__init__(convert_charrefs=True)
        self.doc = doc
        self.skip = []
        self.text = []
        self.prefix = ""
        self.line = 1
        self.table_no = 0
        self.in_table = self.in_cell = self.in_caption = False
        self.row = None
        self.row_no = self.width = self.cell_count = 0

    def emit(self, content, where, separator="\n\n"):
        value = (separator if self.doc["extractions"] else "") + content
        extraction(self.doc, value, content, content, "value", where, category="paragraph")

    def take(self):
        value = re.sub(r"[ \t\r\n\f]+", " ", "".join(self.text)).strip()
        self.text.clear()
        return value

    def paragraph(self):
        value = self.take()
        if value:
            self.emit(self.prefix + value, {"htmlLine": self.line, "paragraph": len(self.doc["extractions"]) + 1})
        self.prefix = ""

    def end_cell(self):
        if self.in_cell:
            self.row.append(self.take().replace("|", r"\|"))
            self.in_cell = False

    def end_row(self):
        self.end_cell()
        if self.row is None:
            return
        if not self.row or (self.width and len(self.row) != self.width):
            raise ValueError("HTML table has empty or uneven rows; provide a rectangular requirements table")
        self.width = len(self.row)
        value = "| " + " | ".join(self.row) + " |"
        if self.row_no == 1:
            value += "\n| " + " | ".join(["---"] * self.width) + " |"
        self.emit(value, {"htmlLine": self.line, "table": self.table_no, "row": self.row_no},
                  "\n\n" if self.row_no == 1 else "\n")
        self.row = None

    def handle_starttag(self, tag, attrs):
        if self.skip == ["head"] and tag == "body":
            self.skip.clear()
        if self.skip:
            if tag == self.skip[-1]:
                self.skip.append(tag)
            return
        attrs = dict(attrs)
        if tag in self.ignored or "hidden" in attrs:
            if tag not in self.void:
                self.skip.append(tag)
            return
        if tag == "table":
            if self.in_table:
                raise ValueError("Nested HTML tables require clarification")
            self.paragraph()
            self.in_table = True
            self.table_no += 1
            self.row_no = self.width = 0
        elif self.in_table:
            if tag == "tr":
                self.end_row()
                self.row = []
                self.row_no += 1
                self.line = self.getpos()[0]
            elif tag in {"th", "td"}:
                self.end_cell()
                if self.row is None or any(attrs.get(k, "1") != "1" for k in ("rowspan", "colspan")):
                    raise ValueError("HTML table cell needs an explicit row and unmerged columns")
                self.cell_count += 1
                if self.cell_count > LIMITS["cells"]:
                    raise ValueError("HTML table exceeds extraction cell limit")
                self.in_cell = True
            elif tag == "caption":
                self.in_caption = True
                self.line = self.getpos()[0]
            elif tag in self.blocks or tag == "br":
                self.text.append(" ")
        elif tag in self.blocks or tag == "br":
            self.paragraph()
            self.prefix = self.headings.get(tag, "")
            self.line = self.getpos()[0]

    def handle_endtag(self, tag):
        if self.skip:
            if tag == self.skip[-1]:
                self.skip.pop()
            return
        if self.in_table:
            if tag in {"td", "th"}:
                self.end_cell()
            elif tag == "tr":
                self.end_row()
            elif tag == "caption":
                self.paragraph()
                self.in_caption = False
            elif tag == "table":
                self.end_row()
                if not self.row_no:
                    raise ValueError("HTML table has no static rows")
                self.in_table = False
            elif self.in_cell and tag in self.blocks:
                self.text.append(" ")
        elif tag in self.blocks:
            self.paragraph()

    def handle_data(self, data):
        if not self.skip:
            if self.in_table and not self.in_cell and not self.in_caption:
                if data.strip():
                    raise ValueError("HTML table text outside a caption or cell requires clarification")
                return
            if not self.text and not self.prefix and not self.in_table:
                self.line = self.getpos()[0]
            self.text.append(data)

    def finish(self):
        self.close()
        if self.skip or self.in_table:
            raise ValueError("Unclosed HTML content or table; cannot establish a complete requirement")
        self.paragraph()
        if not self.doc["extractions"]:
            raise ValueError("HTML has no static requirement text; provide a written requirement document")
        return "".join(e["text"] for e in self.doc["extractions"])


def parse_document(path, options):
    p = Path(path).expanduser().resolve()
    data = p.read_bytes()
    if len(data) > LIMITS["inputBytes"]: raise ValueError("Input exceeds size limit: " + str(p))
    digest = sha(data)
    ext = p.suffix.lower()
    kind = ext.lstrip(".") if ext in {".docx", ".xlsx"} else ("html" if ext in {".html", ".htm"} else "text")
    doc = {"inputId": "input_" + digest[:24], "documentSha256": digest, "version": digest,
           "path": str(p), "name": p.name, "kind": kind, "bytes": len(data),
           "parserVersion": VERSION, "extractions": [], "tables": [], "issues": [],
           "options": options, "readOnly": True}
    doc["source"] = source(doc)
    if data.startswith(b"PK") and kind in {"text", "html"}:
        raise ValueError("ZIP/Office binary cannot be read as text; use a supported .docx or .xlsx extension")
    if data.startswith(bytes.fromhex("D0CF11E0A1B11AE1")) or ext in {".doc", ".xls", ".xlsb", ".xlsm", ".pdf"}:
        raise ValueError("Unsupported binary input format: " + ext + "; supply DOCX, XLSX, or UTF-8 text")
    if kind in {"docx", "xlsx"}:
        if not data.startswith(b"PK"): raise ValueError("Office input is not an OOXML ZIP archive")
        with safe_zip(data) as z:
            (parse_docx if kind == "docx" else parse_xlsx)(doc, z, options)
        text = "\n".join(e["text"] for e in doc["extractions"] if e["text"] and not e.get("inherited")
                         and not e.get("mergedContinuation") and (options.get("includeHidden") or not any(e.get("hidden", {}).values())))
    else:
        text = data.decode("utf-8-sig")
        if "\0" in text: raise ValueError("NUL byte in text input; binary formats are not supported as text")
        if kind == "html":
            doc["inputRole"] = "requirement-document"
            parser = RequirementHTML(doc)
            parser.feed(text)
            text = parser.finish()
        else:
            # UTF-16 coordinates match JavaScript's existing plain-text field offsets.
            offset = 0
            for line in text.splitlines(keepends=True):
                width = len(line.encode("utf-16-le")) // 2
                extraction(doc, line, line, line, "value" if line else "empty-string", {"start": offset, "end": offset + width}, category="paragraph")
                offset += width
    doc["normalizedText"] = text
    doc["normalizedTextSha256"] = sha(text)
    if sha(p.read_bytes()) != digest: raise ValueError("Input changed while reading: " + str(p))
    return doc

def normalized_fragments(doc):
    if doc["kind"] in {"text", "html"}:
        return [(e["text"], e["source"], e["evidenceId"]) for e in doc["extractions"]]
    parts = []
    previous = None
    for e in doc["extractions"]:
        if e.get("inherited") or e.get("mergedContinuation"): continue
        if any(e.get("hidden", {}).values()) and not doc["options"].get("includeHidden"): continue
        src = e["source"]
        group = ("sheet", src["sheet"]) if "sheet" in src else ("table", src["table"]) if "table" in src else ("paragraph", src.get("paragraph"))
        if group != previous:
            if group[0] == "sheet": parts.append(("\n【工作表：" + group[1] + "】\n", source(doc, sheet=group[1]), None))
            elif group[0] == "table": parts.append(("\n【第" + str(group[1]) + "表】\n", source(doc, table=group[1]), None))
            previous = group
        parts.append((e["text"], src, e["evidenceId"]))
        parts.append(("\n", src, None))
    return parts
def compose_text(documents):
    text, mapping, offset = [], [], 0
    def add(value, src, evidence_id):
        nonlocal offset
        width = len(value.encode("utf-16-le")) // 2
        text.append(value)
        mapping.append({"start": offset, "end": offset + width, "source": src, "evidenceId": evidence_id})
        offset += width
    for doc in documents:
        if len(documents) > 1: add("\n【来源：" + doc["name"] + "】\n", doc["source"], None)
        for value, src, eid in normalized_fragments(doc): add(value, src, eid)
    return "".join(text), mapping
def evidence_diff(previous, current):
    def collect(result):
        out = {}
        for doc in result.get("documents", []):
            for e in doc.get("extractions", []):
                key = canonical([doc["path"], loc_key(e["source"])])
                out[key] = e
        return out
    old, new = collect(previous), collect(current)
    changed = []
    for key in sorted(set(old) | set(new)):
        a, b = old.get(key), new.get(key)
        if a and b and a["source"]["cellSha256"] == b["source"]["cellSha256"]: continue
        changed.append({"location": json.loads(key), "beforeEvidenceId": a and a["evidenceId"],
                        "afterEvidenceId": b and b["evidenceId"],
                        "change": "added" if a is None else "removed" if b is None else "changed"})
    old_ids = {c["beforeEvidenceId"] for c in changed if c["beforeEvidenceId"]}
    affected = []
    for entity in previous.get("fields", []) + previous.get("metrics", []):
        for prop, value in entity.get("properties", {}).items():
            if any(s["evidenceId"] in old_ids for s in value["sources"]):
                affected.append(entity["id"] + "." + prop)
    return {"changedLocations": changed, "affectedProperties": sorted(set(affected)),
            "documentVersionChanged": sorted(set(d["documentSha256"] for d in previous["documents"]) ^
                                              set(d["documentSha256"] for d in current["documents"]))}
def parse_files(paths, policy=None, previous=None):
    policy = policy or {}
    if not paths: raise ValueError("At least one input is required")
    docs, errors = [], []
    for path in paths:
        try:
            p = Path(path).expanduser().resolve()
            digest = sha(p.read_bytes())
            matches = [v for selector, v in sorted(policy.get("inputs", {}).items())
                       if selector == digest or (not re.fullmatch(r"[a-fA-F0-9]{64}", selector) and Path(selector).expanduser().resolve() == p)]
            if len({canonical(v) for v in matches}) > 1: raise ValueError("Conflicting policy selectors for input: " + str(p))
            options = dict(matches[0]) if matches else {}
            if options.get("dataMode", "unconfirmed") not in {"unconfirmed", "demo", "real"}:
                raise ValueError("Input dataMode must be unconfirmed, demo, or real")
            if options.get("dataMode") == "real" and not options.get("dataModeReason"):
                raise ValueError("real dataMode requires an explicit dataModeReason")
            docs.append(parse_document(p, options))
        except (OSError, ValueError, KeyError, IndexError, ET.ParseError, zipfile.BadZipFile, decimal.InvalidOperation) as exc:
            errors.append({"code": "INPUT_PARSE_ERROR", "severity": "error", "reason": str(exc),
                           "source": {"path": str(Path(path).expanduser().absolute())}})
    # Exact duplicate input files do not duplicate semantics or rows.
    docs = sorted({d["path"]: d for d in docs}.values(), key=lambda d: (d["documentSha256"], d["path"]))
    items, facts = [], []
    for doc in docs:
        for table in doc["tables"]:
            entities, table_facts, _ = table_semantics(doc, table, doc["options"])
            items.extend(entities); facts.extend(table_facts)
        doc["normalizedText"], doc["sourceMap"] = compose_text([doc])
        doc["normalizedTextSha256"] = sha(doc["normalizedText"])
    dictionaries = [f for f in facts if f["rowKind"] == "dictionary"]
    facts = [f for f in facts if f["rowKind"] != "dictionary"]
    entities, conflicts = resolve_entities(items, policy)
    text, mapping = compose_text(docs)
    issues = sorted(errors + [i for d in docs for i in d["issues"]], key=canonical)
    pending = [c for c in conflicts if c["status"] == "pending"]
    fields = [e for e in entities if e["kind"] == "field"]
    metrics = [e for e in entities if e["kind"] == "metric"]
    for metric in metrics:
        metric["reconciliationEligible"] = metric["status"] != "pending"
        if metric["status"] == "pending":
            metric["reconciliationReason"] = "Unresolved metric property; unrelated metrics remain available"
    result = {"schemaVersion": 1, "parserVersion": VERSION,
              "status": "ERROR" if errors else "NEEDS_REVIEW" if pending or any(i["severity"] == "review" for i in issues) else "EXTRACTED",
              "documents": docs, "normalizedText": text, "normalizedTextSha256": sha(text),
              "sourceMap": mapping, "fields": fields, "metrics": metrics, "facts": facts, "dictionaries": dictionaries,
              "conflicts": conflicts, "issues": issues,
              "summary": {"documents": len(docs), "fields": len(fields), "metrics": len(metrics),
                          "factRows": len(facts), "dictionaryEntries": len(dictionaries), "conflicts": len(conflicts), "pendingConflicts": len(pending),
                          "issues": len(issues), "parseErrors": len(errors)},
              "boundary": {"originalFilesModified": False, "formulasExecuted": False,
                           "hiddenInputsDefault": "pending-selection", "unclassifiedFactsDefault": "unconfirmed",
                           "realBusinessAttachmentAudit": "NOT_PERFORMED",
                           "reconciliationVerified": False, "nativeHostAcceptance": "NOT_PERFORMED"}}
    if previous: result["invalidation"] = evidence_diff(previous, result)
    return result
def main():
    # Machine-readable JSON and diagnostics must not inherit a console code page.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="strict", newline="\n")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace", newline="\n")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", action="append", required=True)
    parser.add_argument("--out")
    parser.add_argument("--policy")
    parser.add_argument("--previous")
    parser.add_argument("--media-dir")
    args = parser.parse_args()
    policy = json.loads(Path(args.policy).read_text(encoding="utf-8")) if args.policy else {}
    previous = json.loads(Path(args.previous).read_text(encoding="utf-8")) if args.previous else None
    result = parse_files(args.input, policy, previous)
    if args.media_dir:
        if not args.out:
            raise ValueError("--media-dir requires an explicit output file")
        write_word_images(result, args.media_dir)
    encoded = json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if args.out:
        out = Path(args.out).expanduser().absolute()
        if out.resolve() in {Path(p).expanduser().resolve() for p in args.input}:
            raise ValueError("Output cannot replace an input")
        out.parent.mkdir(parents=True, exist_ok=True)
        with out.open("x", encoding="utf-8", newline="\n") as f: f.write(encoded)
        print(canonical({"out": str(out), "status": result["status"], **result["summary"]}))
    else: print(encoded, end="")
    return 2 if result["status"] == "ERROR" else 0
if __name__ == "__main__":
    sys.exit(main())
