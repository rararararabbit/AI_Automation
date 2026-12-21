#!/usr/bin/env python3
"""按《BIP系统字号设置适配方案(1.1)》把交付包令牌层接入 --wui-text-* 标准变量。

- tokens.css 顶部补 :root 桥接（--wui-text-* ← --ynfw-*-global，带安全值）
- 各主题块里的 --yd-font-size-* 改为引用 --wui-text-*（带安全值）
- 标准档 >20px 的 2xl / 3xl 保持不变

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent
TOKENS = ROOT / 'delivery' / 'assets' / 'css' / 'tokens.css'
MARK = '/*FONT-SIZE-TOKENS-APPLIED*/'

BRIDGE = MARK + """
/* BIP 字号适配方案：标准变量桥接（缺省值即标准档字号） */
:root {
  --wui-text-xxs: var(--ynfw-font-size-xxs-global, 10px);
  --wui-text-xs: var(--ynfw-font-size-tertiary-global, 12px);
  --wui-text-sm: var(--ynfw-font-size-text-small-global, 13px);
  --wui-text-base: var(--ynfw-font-size-text-global, 14px);
  --wui-text-md: var(--ynfw-font-size-title-global, 16px);
  --wui-text-lg: var(--ynfw-font-size-lg-global, 18px);
  --wui-text-xl: var(--ynfw-font-size-xl-global, 20px);
}
"""

MAP = {
    '2xs': ('--wui-text-xxs', '10px'),
    'xs': ('--wui-text-xs', '12px'),
    'sm': ('--wui-text-sm', '13px'),
    'table': ('--wui-text-sm', '13px'),
    'base': ('--wui-text-base', '14px'),
    'md': ('--wui-text-md', '16px'),
    'lg': ('--wui-text-lg', '18px'),
    'xl': ('--wui-text-xl', '20px'),
}

text = TOKENS.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('tokens.css 已打过字号补丁，跳过')

pattern = re.compile(r'(--yd-font-size-(2xs|xs|sm|table|base|md|lg|xl)):\s*[^;]+;')
count = 0


def repl(match):
    global count
    name = match.group(2)
    var, safe = MAP[name]
    count += 1
    return '%s: var(%s, %s);' % (match.group(1), var, safe)


patched = pattern.sub(repl, text)
if count == 0:
    sys.exit('未找到 --yd-font-size-* 声明')

patched = patched.replace(':root {', BRIDGE + ':root {', 1)
TOKENS.write_text(patched, encoding='utf-8')
print('tokens.css：桥接已写入，--yd-font-size-* 改写 %d 处' % count)
