#!/usr/bin/env python3
"""能力边界：输入框下方一行折叠摘要，展开后分三栏说明能做什么。

默认收起，只露一行「可自动完成 N 类 · 需你确认 N 类 · 暂不支持 N 类」，
保住 YonWork 规范站刻意做的极简首屏；点开才看三栏明细。

不可重复执行：已打过补丁时直接退出。必须在 patch-welcome-example.py 之后执行。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*WELCOME-CAPABILITY-APPLIED*/'

OLD_ANCHOR = """        '<div data-region="welcome-example-host">' + ywExampleHtml() + '</div>' +"""
NEW_ANCHOR = """        '<div data-region="welcome-example-host">' + ywExampleHtml() + '</div>' +
        '<div data-region="welcome-cap-host">' + ywCapabilityHtml() + '</div>' +"""

OLD_SYNC = """  function ywSyncSend() {"""
NEW_SYNC = """  var YW_CAPABILITY = [
    { key: 'auto', tone: 'success', title: '可自动完成', items: [
      '单据或事件触发后，按规则读写数据',
      '定时扫描、汇总与提醒',
      '按业务主键幂等写入，重跑不会写第二条',
      '失败自动重试，超时告警并留痕'
    ] },
    { key: 'confirm', tone: 'warning', title: '需你确认', items: [
      '会写入生产数据的写操作',
      '跨应用的数据范围与运行身份',
      '审批人、主管取不到时怎么处理',
      '金额、阈值、状态等边界取值'
    ] },
    { key: 'unsupported', tone: 'muted', title: '暂不支持', items: [
      '没有系统接口的外部系统或网页',
      '秒级实时响应（最快按分钟调度）',
      '图片、合同条款等非结构化判断',
      '绕过权限或代替人工审批'
    ] }
  ];

  function ywCapabilityHtml() {
    var open = !!ywState().capOpen;
    var summary = YW_CAPABILITY.map(function (col) { return col.title + ' ' + col.items.length + ' 类'; }).join(' · ');
    return '<div class="yw-cap" data-region="welcome-cap">' +
      '<button type="button" class="yw-cap-toggle" data-act="welcome-cap-toggle" aria-expanded="' + open + '">' +
        '<span class="yw-cap-label">能力边界</span>' +
        '<span class="yw-cap-sum">' + esc(summary) + '</span>' +
        '<span class="yw-cap-arrow">' + YW_CHEVRON_RIGHT + '</span>' +
      '</button>' +
      (open ? '<div class="yw-cap-body">' + YW_CAPABILITY.map(function (col) {
        return '<div class="yw-cap-col" data-tone="' + col.tone + '"><h4><i></i>' + esc(col.title) + '</h4><ul>' +
          col.items.map(function (item) { return '<li>' + esc(item) + '</li>'; }).join('') + '</ul></div>';
      }).join('') + '</div>' : '') +
      '</div>';
  }

  function renderWelcomeCap() {
    var host = root.querySelector('[data-region=welcome-cap-host]');
    if (host) host.innerHTML = ywCapabilityHtml();
  }

  function ywSyncSend() {"""

OLD_CLOSE = """    if (act === 'welcome-example-close') {
      ywState().example = null;
      renderWelcomeExample();
      var exampleBox = root.querySelector('[data-region=welcome-input]');
      if (exampleBox) exampleBox.focus();
      return;
    }"""
NEW_CLOSE = OLD_CLOSE + """
    if (act === 'welcome-cap-toggle') {
      var capState = ywState();
      capState.capOpen = !capState.capOpen;
      renderWelcomeCap();
      return;
    }"""

CSS = MARK + """
.yw-cap{margin:10px 0 0}
.yw-cap-toggle{display:flex;align-items:center;gap:8px;width:100%;padding:8px 12px;border:1px solid var(--yw-border-subtle);border-radius:10px;background:transparent;color:var(--yw-text-tertiary);font:inherit;font-size:var(--wui-text-xs,12px);text-align:left;cursor:pointer}
.yw-cap-toggle:hover{background:var(--yw-bg-hover);color:var(--yw-text-secondary)}
.yw-cap-label{font-weight:600;color:var(--yw-text-secondary)}
.yw-cap-arrow{margin-left:auto;display:inline-flex;transition:transform .12s ease}
.yw-cap-arrow svg{width:14px;height:14px}
.yw-cap-toggle[aria-expanded=true] .yw-cap-arrow{transform:rotate(90deg)}
.yw-cap-body{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:8px;padding:12px 14px;border:1px solid var(--yw-border-subtle);border-radius:12px;background:#ffffff}
.yw-cap-col h4{display:flex;align-items:center;gap:6px;margin:0 0 6px;font-size:var(--wui-text-xs,12px);font-weight:600;color:var(--yw-text-primary)}
.yw-cap-col h4 i{flex:none;width:6px;height:6px;border-radius:50%;background:var(--yw-text-tertiary)}
.yw-cap-col[data-tone=success] h4 i{background:#16a34a}
.yw-cap-col[data-tone=warning] h4 i{background:#f59e0b}
.yw-cap-col[data-tone=muted] h4 i{background:var(--yw-text-disabled)}
.yw-cap-col ul{margin:0;padding:0;list-style:none}
.yw-cap-col li{margin-bottom:4px;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}
@container (max-width:900px){.yw-cap-body{grid-template-columns:1fr}}
@media (max-width:900px){.yw-cap-body{grid-template-columns:1fr}}
"""

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('能力边界补丁已应用，跳过')
if 'welcome-example-host' not in text:
    sys.exit('请先执行 patch-welcome-example.py')

for name, old, new in [
    ('example-host', OLD_ANCHOR, NEW_ANCHOR),
    ('ywSyncSend', OLD_SYNC, NEW_SYNC),
    ('example-close', OLD_CLOSE, NEW_CLOSE),
]:
    if old not in text:
        sys.exit('未找到锚点：' + name)
    text = text.replace(old, new, 1)

text = text.replace('</style>', CSS + '</style>', 1)
PAGE.write_text(text, encoding='utf-8')
print('能力边界补丁已应用：折叠摘要 + 三栏明细')
