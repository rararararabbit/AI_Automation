#!/usr/bin/env python3
"""欢迎页中部区域整体下移。

`.yw-panel`（标题 + 推荐区 + Composer + 底注）原先按规范册用 translateY(-18px) 上提，
与顶部页签贴得太近。改为 translateY(-6px)，整块下移 12px。

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*WELCOME-PANEL-OFFSET-APPLIED*/'

OLD = '.yw-panel{width:100%;max-width:800px;padding:4px 16px 8px;transform:translateY(-18px)}'
NEW = MARK + '\n.yw-panel{width:100%;max-width:800px;padding:4px 16px 8px;transform:translateY(-6px)}'

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('欢迎页面板偏移补丁已应用，跳过')
if OLD not in text:
    sys.exit('未找到 .yw-panel 规则')

PAGE.write_text(text.replace(OLD, NEW, 1), encoding='utf-8')
print('欢迎页中部区域已下移 12px（translateY -18px → -6px）')
