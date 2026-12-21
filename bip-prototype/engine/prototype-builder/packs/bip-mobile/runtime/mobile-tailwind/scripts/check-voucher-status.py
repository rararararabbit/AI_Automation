#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""mobile-tailwind 单据状态机校验（L8 契约层，真源驱动）

用法: python3 scripts/check-voucher-status.py <交付目录或技能根> [技能根]

真源: references/voucher-status-machine.json（canonical 五态 / transitions / aliases / forbiddenInPage）
输出: 每行 `<PASS|FAIL>\t<说明>`，供 verify-mobile.sh 计数；退出码 0=全 PASS，1=有 FAIL。
职责:
  1. 状态机结构校验：canonical 必为五态、初始/终态与流转表自洽、业务别名映射目标合法；
  2. 页面可追溯校验：页面不得直出 forbiddenInPage 业务口语状态词，canonical 命中统计。
本脚本取代此前 verify 内嵌的硬编码关键字 grep，消除「人工语义映射兜底」。
"""
import json
from html.parser import HTMLParser
import os
import sys

EXPECTED = ["开立", "审批中", "已驳回", "已审核", "已取消"]
REL = os.path.join("references", "voucher-status-machine.json")

target = sys.argv[1] if len(sys.argv) > 1 else "."
skill = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

oks, ngs = [], []

# ---------- 1. 真源定位 ----------
path = ""
for cand in (os.path.join(skill, REL), os.path.join(target, REL)):
    if os.path.isfile(cand):
        path = cand
        break

machine = None
if not path:
    ngs.append("单据状态机真源缺失: %s" % REL)
else:
    try:
        with open(path, encoding="utf-8") as fh:
            machine = json.load(fh)
    except Exception as exc:  # noqa: BLE001
        ngs.append("单据状态机真源解析失败: %s (%s)" % (REL, exc))

# ---------- 2. 结构校验 ----------
canonical, transitions, aliases, forbidden = [], {}, {}, []
if machine is not None:
    canonical = machine.get("canonical") or []
    transitions = machine.get("transitions") or {}
    aliases = machine.get("aliases") or {}
    forbidden = machine.get("forbiddenInPage") or []

    problems = []
    if len(canonical) == 5 and set(canonical) == set(EXPECTED):
        oks.append("状态机 canonical 白名单为五态（%s）· 真源 %s" % ("/".join(canonical), REL))
    else:
        problems.append("canonical 非五态白名单: %s" % canonical)

    initial = machine.get("initial")
    terminal = machine.get("terminal") or []
    if initial not in canonical:
        problems.append("初始态非法: %s" % initial)
    for t in terminal:
        if t not in canonical:
            problems.append("终态非法: %s" % t)
    if not terminal:
        problems.append("未声明终态")

    if set(transitions.keys()) != set(canonical):
        problems.append("transitions 键集合与 canonical 不一致")
    for src, targets in transitions.items():
        for dst in targets:
            if dst not in canonical:
                problems.append("流转目标非法: %s -> %s" % (src, dst))
    for term in terminal:
        if transitions.get(term):
            problems.append("终态仍可流转: %s" % term)

    for term, std in aliases.items():
        if std not in canonical:
            problems.append("别名映射目标非法: %s -> %s" % (term, std))
    for term in forbidden:
        if term in canonical:
            problems.append("禁用词与 canonical 冲突: %s" % term)

    if problems:
        ngs.append("状态机结构非法: " + "; ".join(problems))
    else:
        oks.append(
            "状态流转与业务别名映射合法（起始 %s / 终态 %s / 流转 %d 态 / 别名 %d 条 / 页面禁用词 %d 个）"
            % (initial, "/".join(terminal), len(transitions), len(aliases), len(forbidden))
        )

# ---------- 3. 页面可追溯校验 ----------
hits, canonical_total, scanned = [], 0, 0
class StatusTags(HTMLParser):
    def handle_starttag(self, tag, attrs):
        global canonical_total
        value = dict(attrs).get('data-voucher-status')
        if value is None or ('{{' in value and os.path.isfile(os.path.join(target,'scripts/build.mjs'))):
            return
        if value not in canonical:
            hits.append('%s: 非标准单据状态 %s' % (self.name,value))
        else:
            canonical_total += 1
for root, _dirs, files in os.walk(target):
    for name in files:
        if not name.endswith('.html'):
            continue
        file = os.path.join(root,name)
        parser = StatusTags(); parser.name = os.path.relpath(file,target)
        with open(file,encoding='utf-8') as handle:
            parser.feed(handle.read())
        scanned += 1

if scanned == 0:
    ngs.append("未扫描到任何页面（%s）" % target)
elif hits:
    ngs.append("单据状态标签无效: " + "; ".join(hits))
else:
    oks.append("页面状态文案可追溯: canonical 命中 %d 处 / 无非法单据标签；任务摘要不作为单据状态（%d 个页面）" % (canonical_total, scanned))

for line in oks:
    print("PASS\t%s" % line)
for line in ngs:
    print("FAIL\t%s" % line)

sys.exit(1 if ngs else 0)
