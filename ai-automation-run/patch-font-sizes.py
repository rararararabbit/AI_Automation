#!/usr/bin/env python3
"""按《BIP系统字号设置适配方案(1.1)》把 AI 工作流页的写死字号接入 --wui-text-* 标准变量。

映射（标准档字号 → 变量 + 安全值）：
  10px/11px → var(--wui-text-xxs, 10px)   小于 12px 原则对应 xxs
  12px      → var(--wui-text-xs, 12px)
  13px      → var(--wui-text-sm, 13px)
  14px      → var(--wui-text-base, 14px)
  15px      → var(--wui-text-md, 16px)    向上匹配
  16px      → var(--wui-text-md, 16px)
  17px      → var(--wui-text-lg, 18px)    向上匹配
  18px      → var(--wui-text-lg, 18px)
  19px      → var(--wui-text-xl, 20px)    向上匹配
  20px      → var(--wui-text-xl, 20px)
  >20px     → 保持不变（标准档超过 20px 不参与调整）

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*FONT-SIZE-SCHEME-APPLIED*/'

VAR = {
    10: ('--wui-text-xxs', '10px'),
    11: ('--wui-text-xxs', '10px'),
    12: ('--wui-text-xs', '12px'),
    13: ('--wui-text-sm', '13px'),
    14: ('--wui-text-base', '14px'),
    15: ('--wui-text-md', '16px'),
    16: ('--wui-text-md', '16px'),
    17: ('--wui-text-lg', '18px'),
    18: ('--wui-text-lg', '18px'),
    19: ('--wui-text-xl', '20px'),
    20: ('--wui-text-xl', '20px'),
}

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('页面已打过字号补丁，跳过')

counts = {}


def repl(match):
    px = int(match.group(1))
    if px > 20:
        return match.group(0)
    var, safe = VAR[px]
    counts[px] = counts.get(px, 0) + 1
    return 'font-size:var(%s,%s)' % (var, safe)


patched = re.sub(r'font-size:(\d+)px', repl, text)

# trapezoid 页签字号令牌：缺省值改为标准变量
tabs_before = 'font-size:var(--wui-tabs-font-size-trapezoid,12px)'
if tabs_before not in patched:
    sys.exit('未找到 trapezoid 页签字号声明')
patched = patched.replace(
    tabs_before,
    'font-size:var(--wui-tabs-font-size-trapezoid,var(--wui-text-xs,12px))',
)

# 根节点 font 简写拆开，避免 var() 参与简写解析
shorthand = 'font:13px/1.55 var(--yd-font-sans,system-ui)'
if shorthand not in patched:
    sys.exit('未找到根节点 font 简写')
patched = patched.replace(
    shorthand,
    'font-size:var(--wui-text-sm,13px);line-height:1.55;font-family:var(--yd-font-sans,system-ui)',
)

patched = patched.replace('<style>\n', '<style>\n' + MARK + '\n', 1)
PAGE.write_text(patched, encoding='utf-8')
print('页面字号改写：', ', '.join('%dpx×%d' % (k, v) for k, v in sorted(counts.items())))
print('页签令牌与根节点简写已处理')
