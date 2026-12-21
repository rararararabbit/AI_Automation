#!/usr/bin/env python3
"""能力边界改为常驻三栏 + 可点击示例回填详细提示词；去掉待我处理副文案。"""
import io, sys

SRC = "ai-workflow-page.src.html"
MARK = "/*CAP-ALWAYS-APPLIED*/"

NEW_CSS = """.yw-cap{margin:14px 0 0}
.yw-cap-head{display:flex;align-items:baseline;gap:8px;margin:0 2px 8px}
.yw-cap-label{font-size:var(--wui-text-sm,13px);font-weight:600;color:var(--yw-text-primary)}
.yw-cap-sum{font-size:var(--wui-text-xs,12px);color:var(--yw-text-tertiary)}
.yw-cap-body{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;padding:14px 16px;border:1px solid var(--yw-border-subtle);border-radius:12px;background:#ffffff}
.yw-cap-col h4{display:flex;align-items:center;gap:6px;margin:0 0 10px;font-size:var(--wui-text-xs,12px);font-weight:600;color:var(--yw-text-primary)}
.yw-cap-col h4 i{flex:none;width:6px;height:6px;border-radius:50%;background:var(--yw-text-tertiary)}
.yw-cap-col h4 em{margin-left:auto;font-style:normal;font-weight:400;color:var(--yw-text-tertiary)}
.yw-cap-col[data-tone=success] h4 i{background:#16a34a}
.yw-cap-col[data-tone=warning] h4 i{background:#f59e0b}
.yw-cap-col[data-tone=muted] h4 i{background:var(--yw-text-disabled)}
.yw-cap-col ul{margin:0;padding:0;list-style:none}
.yw-cap-col li{margin-bottom:12px}
.yw-cap-col li:last-child{margin-bottom:0}
.yw-cap-item{display:block;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}
.yw-cap-eg{display:flex;align-items:flex-start;gap:6px;width:100%;margin-top:4px;padding:6px 8px;border:1px solid var(--yw-border-subtle);border-radius:8px;background:var(--yw-bg-subtle,#f8fafc);font:inherit;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-primary);text-align:left;cursor:pointer}
.yw-cap-eg:hover{border-color:var(--yw-border-strong,#cbd5e1);background:var(--yw-bg-hover)}
.yw-cap-eg:focus-visible{outline:2px solid var(--yw-focus,#2563eb);outline-offset:1px}
.yw-cap-eg em{flex:none;font-style:normal;font-weight:600;color:var(--yw-text-tertiary)}
.yw-cap-eg-static{cursor:default;color:var(--yw-text-tertiary);background:transparent;border-style:dashed}
.yw-cap-eg-static:hover{border-color:var(--yw-border-subtle);background:transparent}
@container (max-width:900px){.yw-cap-body{grid-template-columns:1fr}}
@media (max-width:900px){.yw-cap-body{grid-template-columns:1fr}}
"""

OLD_TODO_TIP_CSS = ".aw-todo-tip{font-size:var(--wui-text-xs,12px);color:var(--yw-text-disabled)}\n"

OLD_TODO_HEAD = """    return '<div class="aw-todo-head"><h2>待我处理<span class="aw-count">' + items.length + '</span></h2>' +
      '<span class="aw-todo-tip">这一排清空，自动化才算真正在跑</span></div>' +
"""
NEW_TODO_HEAD = """    return '<div class="aw-todo-head"><h2>待我处理<span class="aw-count">' + items.length + '</span></h2></div>' +
"""

OLD_STATE = "if (!state.yw) state.yw = { chipOffset: 0, example: null, capOpen: false, menuKey: null, confirmDelete: null };"
NEW_STATE = "if (!state.yw) state.yw = { chipOffset: 0, example: null, menuKey: null, confirmDelete: null };"

OLD_DATA = """  var YW_CAPABILITY = [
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
"""

NEW_DATA = """  /*CAP-ALWAYS-APPLIED*/
  var YW_CAPABILITY = [
    { key: 'auto', tone: 'success', title: '可自动完成', hint: '点示例回填到输入框', items: [
      { text: '事件触发后按规则读写数据',
        example: '订单提交后按金额分流复核',
        prompt: '当采购订单提交且金额超过 10 万元时，先由采购经理复核；复核通过后通知订单发起人，驳回则退回并在订单上记录驳回原因。' },
      { text: '定时扫描、汇总与提醒',
        example: '每天 09:00 扫描 30 天内到期的合同',
        prompt: '每天 09:00 扫描 30 天内到期的合同，按合同负责人汇总，分别提醒 HR 与直属主管；同一合同 7 天内只提醒一次。' },
      { text: '按业务主键幂等写入，重跑不写第二条',
        example: '月报重跑时按员工 + 月份覆盖',
        prompt: '每月 1 日 10:00 汇总上月迟到与缺卡记录，按员工和月份生成月报并覆盖写入，再发给各部门负责人；重跑时覆盖原月报，不要新增第二条。' },
      { text: '失败自动重试，超时告警并留痕',
        example: '接口超时重试 3 次后告警',
        prompt: '库存变动后读取安全库存，接口超时自动重试 3 次；仍失败时把失败步骤和原因写入运行日志，并通知流程负责人。' }
    ] },
    { key: 'confirm', tone: 'warning', title: '需你确认', hint: '点示例回填到输入框', items: [
      { text: '会写入生产数据的写操作',
        example: '补货申请直接写入还是先出草稿',
        prompt: '库存低于安全库存时自动生成补货申请并推送采购。请先确认：补货申请是直接写入采购系统，还是先出草稿等采购确认后再写入？' },
      { text: '跨应用的数据范围与运行身份',
        example: '以谁的身份读取任职与角色数据',
        prompt: '员工任职变更单审核通过后，按任务分配角色。请确认：以发起人还是系统账号的身份读取任职与角色数据，以及可见的组织范围。' },
      { text: '审批人、主管取不到时怎么处理',
        example: '主管为空时转 HR 还是跳过',
        prompt: '合同到期前 30 天提醒 HR 与直属主管。请确认：直属主管取不到时，是转给 HR、跳过这条提醒，还是让整条流程失败？' },
      { text: '金额、阈值、状态等边界取值',
        example: '高风险阈值取 10 万还是 50 万',
        prompt: '采购订单金额超过阈值时触发复核。请确认：阈值取 10 万还是 50 万、含不含税，以及已复核过的订单被修改后是否重新复核。' }
    ] },
    { key: 'unsupported', tone: 'muted', title: '暂不支持', hint: '以下说法生成不了', items: [
      { text: '没有系统接口的外部系统或网页', example: '去外部网站抓取数据' },
      { text: '秒级实时响应（最快按分钟调度）', example: '库存一变就立刻补货' },
      { text: '图片、合同条款等非结构化判断', example: '读 PDF 合同判断风险' },
      { text: '绕过权限或代替人工审批', example: '替主管自动通过审批' }
    ] }
  ];
"""

OLD_HTML = """  function ywCapabilityHtml() {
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
"""

NEW_HTML = """  function ywCapabilityHtml() {
    return '<div class="yw-cap" data-region="welcome-cap">' +
      '<div class="yw-cap-head"><span class="yw-cap-label">能力边界</span>' +
        '<span class="yw-cap-sum">能直接做的、要你点头的、现在做不了的</span></div>' +
      '<div class="yw-cap-body">' + YW_CAPABILITY.map(function (col) {
        return '<div class="yw-cap-col" data-tone="' + col.tone + '"><h4><i></i>' + esc(col.title) +
          '<em>' + esc(col.hint || '') + '</em></h4><ul>' +
          col.items.map(function (item) {
            var head = '<span class="yw-cap-item">' + esc(item.text) + '</span>';
            if (!item.prompt) {
              return '<li>' + head + '<span class="yw-cap-eg yw-cap-eg-static"><em>例</em><span>' + esc(item.example) + '</span></span></li>';
            }
            return '<li>' + head + '<button type="button" class="yw-cap-eg" data-act="welcome-cap-fill" data-text="' + esc(item.prompt) + '">' +
              '<em>例</em><span>' + esc(item.example) + '</span></button></li>';
          }).join('') + '</ul></div>';
      }).join('') + '</div>' +
      '</div>';
  }
"""

OLD_HANDLER = """    if (act === 'welcome-cap-toggle') {
      var capState = ywState();
      capState.capOpen = !capState.capOpen;
      renderWelcomeCap();
      return;
    }
"""

NEW_HANDLER = """    if (act === 'welcome-cap-fill') {
      var capBox = root.querySelector('[data-region=welcome-input]');
      if (capBox) { capBox.value = target.dataset.text; capBox.focus(); ywGrow(capBox); ywSyncSend(); }
      ywState().example = null;
      renderWelcomeExample();
      return;
    }
"""

text = io.open(SRC, encoding="utf-8").read()
if MARK in text:
    sys.exit("already applied")

# 1) CSS：整段替换 .yw-cap 规则
lines = text.split("\n")
start = next((i for i, l in enumerate(lines) if l.startswith(".yw-cap{")), None)
end = next((i for i, l in enumerate(lines) if l.startswith("@media (max-width:900px){.yw-cap-body")), None)
if start is None or end is None:
    sys.exit("capability css block not found")
lines[start:end + 1] = NEW_CSS.rstrip("\n").split("\n")
text = "\n".join(lines)

for old, new, label in [
    (OLD_TODO_TIP_CSS, "", "todo tip css"),
    (OLD_TODO_HEAD, NEW_TODO_HEAD, "todo head"),
    (OLD_STATE, NEW_STATE, "state init"),
    (OLD_DATA, NEW_DATA, "capability data"),
    (OLD_HTML, NEW_HTML, "capability html"),
    (OLD_HANDLER, NEW_HANDLER, "capability handler"),
]:
    if old not in text:
        sys.exit("anchor not found: " + label)
    text = text.replace(old, new, 1)

if "capOpen" in text:
    sys.exit("capOpen still referenced")
if "welcome-cap-toggle" in text:
    sys.exit("cap toggle still referenced")

io.open(SRC, "w", encoding="utf-8").write(text)
print("CAP_ALWAYS_APPLIED")
