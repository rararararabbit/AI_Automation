#!/usr/bin/env python3
"""示例即入口：推荐 chip 从纯文案升级为可展开的示例预览。

点 chip 后除了填入输入框，还会在输入框下方展开一块「这句话会生成什么」：
触发 / 步骤 / 需要你确认 / 生成结果，并给出「按这句话开始生成」按钮。
输入框内容被手动改动或点「收起」时面板收起。

不可重复执行：已打过补丁时直接退出。
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = ROOT / 'ai-workflow-page.src.html'
MARK = '/*WELCOME-EXAMPLE-APPLIED*/'

OLD_CHIPS = """  var WELCOME_CHIPS = [
    { prompt: '入职后按职务自动分配角色', text: '员工入职后按职务自动分配角色；职务变动时，只收回原职务带来的角色，保留其他仍符合条件的' },
    { prompt: '离职后回收角色并停用账号', text: '员工离职生效后，回收他名下所有角色并停用账号' },
    { prompt: '合同到期前 30 天提醒主管', text: '合同到期前 30 天，提醒 HR 和直属主管' },
    { prompt: '库存低于安全库存时自动补货', text: '库存低于安全库存时，自动生成补货申请并推给采购' }
  ];"""

NEW_CHIPS = """  var WELCOME_CHIPS = [
    { prompt: '入职后按职务自动分配角色', text: '员工入职后按职务自动分配角色；职务变动时，只收回原职务带来的角色，保留其他仍符合条件的',
      example: {
        trigger: '任职变更单审核通过后（入职 / 岗位调整）',
        steps: ['读取员工岗位与部门', '按岗位映射算出应得角色', '只收回不再成立的角色', '写入档案并通知发起人'],
        confirm: ['写操作 2 处：分配角色、调整角色', '数据范围：权限中心·本人角色', '边界：接口超时、同时命中多个岗位'],
        result: '约 10 个节点的草稿流程；试跑通过后再发布'
      } },
    { prompt: '离职后回收角色并停用账号', text: '员工离职生效后，回收他名下所有角色并停用账号',
      example: {
        trigger: '离职单生效后',
        steps: ['读取离职单与名下角色', '回收全部角色', '停用账号', '归档并通知 HR'],
        confirm: ['写操作 2 处：回收角色、停用账号', '数据范围：权限中心·本人角色', '边界：账号已停用、离职单被撤回'],
        result: '约 4 个节点的草稿流程；试跑通过后再发布'
      } },
    { prompt: '合同到期前 30 天提醒主管', text: '合同到期前 30 天，提醒 HR 和直属主管',
      example: {
        trigger: '每天 09:00 定时扫描',
        steps: ['筛出 30 天内到期的合同', '找到 HR 与直属主管', '发送提醒', '记录已提醒，避免重复提醒'],
        confirm: ['写操作 1 处：提醒记录', '数据范围：人力·全公司合同', '边界：主管取不到、合同已续签'],
        result: '约 4 个节点的草稿流程；试跑通过后再发布'
      } },
    { prompt: '库存低于安全库存时自动补货', text: '库存低于安全库存时，自动生成补货申请并推给采购',
      example: {
        trigger: '库存变动后',
        steps: ['读取可用库存与安全库存', '判断是否需要补货', '生成补货申请', '推送给采购'],
        confirm: ['写操作 1 处：补货申请', '数据范围：供应链·本仓库', '边界：安全库存为空、接口超时'],
        result: '约 4 个节点的草稿流程；试跑通过后再发布'
      } }
  ];"""

OLD_CHIPS_HTML = """  function ywChipsHtml() {
    var s = ywState();
    var out = [];
    for (var i = 0; i < 3; i++) {
      var chip = WELCOME_CHIPS[(s.chipOffset + i) % WELCOME_CHIPS.length];
      out.push('<button type="button" class="yw-chip" data-act="welcome-fill" data-text="' + esc(chip.text) + '"><span>' + esc(chip.prompt) + '</span>' + YW_CHEVRON_RIGHT + '</button>');
    }
    return out.join('');
  }"""

NEW_CHIPS_HTML = """  function ywChipsHtml() {
    var s = ywState();
    var out = [];
    for (var i = 0; i < 3; i++) {
      var index = (s.chipOffset + i) % WELCOME_CHIPS.length;
      var chip = WELCOME_CHIPS[index];
      out.push('<button type="button" class="yw-chip" data-act="welcome-fill" data-index="' + index + '" data-text="' + esc(chip.text) + '" aria-pressed="' + (s.example === index) + '"><span>' + esc(chip.prompt) + '</span>' + YW_CHEVRON_RIGHT + '</button>');
    }
    return out.join('');
  }

  function ywExampleHtml() {
    var s = ywState();
    if (s.example == null) return '';
    var chip = WELCOME_CHIPS[s.example];
    if (!chip || !chip.example) return '';
    var ex = chip.example;
    return '<div class="yw-example" data-region="welcome-example">' +
      '<div class="yw-example-head"><span class="yw-example-badge">示例预览</span>' +
        '<span class="yw-example-title">这句话会生成什么</span>' +
        '<button type="button" class="yw-example-close" data-act="welcome-example-close">收起</button></div>' +
      '<div class="yw-example-grid">' +
        '<div class="yw-example-col"><h4>触发</h4><p>' + esc(ex.trigger) + '</p><h4>生成结果</h4><p>' + esc(ex.result) + '</p></div>' +
        '<div class="yw-example-col"><h4>步骤</h4><ol class="yw-example-steps">' + ex.steps.map(function (step, i) {
          return '<li><i>' + (i + 1) + '</i><span>' + esc(step) + '</span></li>';
        }).join('') + '</ol></div>' +
        '<div class="yw-example-col"><h4>需要你确认</h4><ul class="yw-example-confirm">' + ex.confirm.map(function (item) {
          return '<li>' + esc(item) + '</li>';
        }).join('') + '</ul></div>' +
      '</div>' +
      '<div class="yw-example-foot">' +
        '<button type="button" class="bip-button aw-mini bip-primary" data-act="welcome-generate">按这句话开始生成</button>' +
        '<button type="button" class="bip-button aw-mini" data-act="welcome-example-close">改一改</button>' +
        '<span class="yw-example-note">生成后是草稿，试跑通过再发布才会真正开始监听</span>' +
      '</div>' +
      '</div>';
  }

  function renderWelcomeExample() {
    var host = root.querySelector('[data-region=welcome-example-host]');
    if (host) host.innerHTML = ywExampleHtml();
    var chipBox = root.querySelector('[data-region=welcome-chips]');
    if (chipBox) chipBox.innerHTML = ywChipsHtml();
  }"""

OLD_DISCLAIMER = """        '<p class="yw-disclaimer">部分内容由大模型智能生成，并不代表用友的观点，请自行甄别</p>' +"""
NEW_DISCLAIMER = """        '<div data-region="welcome-example-host">' + ywExampleHtml() + '</div>' +
        '<p class="yw-disclaimer">部分内容由大模型智能生成，并不代表用友的观点，请自行甄别</p>' +"""

OLD_FILL = """    if (act === 'welcome-fill') {
      var fillBox = root.querySelector('[data-region=welcome-input]');
      if (fillBox) { fillBox.value = target.dataset.text; fillBox.focus(); ywGrow(fillBox); ywSyncSend(); }
      return;
    }"""

NEW_FILL = """    if (act === 'welcome-fill') {
      var fillBox = root.querySelector('[data-region=welcome-input]');
      ywState().example = Number(target.dataset.index);
      if (fillBox) { fillBox.value = target.dataset.text; fillBox.focus(); ywGrow(fillBox); ywSyncSend(); }
      renderWelcomeExample();
      return;
    }
    if (act === 'welcome-example-close') {
      ywState().example = null;
      renderWelcomeExample();
      var exampleBox = root.querySelector('[data-region=welcome-input]');
      if (exampleBox) exampleBox.focus();
      return;
    }"""

OLD_INPUT = """    if (target.dataset.region === 'welcome-input') { ywSyncSend(); ywGrow(target); return; }"""
NEW_INPUT = """    if (target.dataset.region === 'welcome-input') {
      ywSyncSend();
      ywGrow(target);
      if (ywState().example != null) { ywState().example = null; renderWelcomeExample(); }
      return;
    }"""

OLD_STATE = """  function ywState() {
    if (!state.yw) state.yw = { chipOffset: 0 };
    return state.yw;
  }"""
NEW_STATE = """  function ywState() {
    if (!state.yw) state.yw = { chipOffset: 0, example: null, capOpen: false, menuKey: null, confirmDelete: null };
    return state.yw;
  }"""

CSS = MARK + """
.yw-example{margin:10px 0 0;padding:12px 14px;border:1px solid var(--yw-border-subtle);border-radius:12px;background:#ffffff}
.yw-example-head{display:flex;align-items:center;gap:8px;margin-bottom:10px}
.yw-example-badge{padding:1px 6px;border-radius:6px;background:var(--yw-bg-hover);color:var(--yw-text-secondary);font-size:var(--wui-text-xs,12px);font-weight:500}
.yw-example-title{font-size:var(--wui-text-sm,13px);font-weight:600;color:var(--yw-text-primary)}
.yw-example-close{margin-left:auto;height:24px;padding:0 6px;border:0;border-radius:6px;background:transparent;color:var(--yw-text-tertiary);font:inherit;font-size:var(--wui-text-xs,12px);cursor:pointer}
.yw-example-close:hover{background:var(--yw-bg-hover);color:var(--yw-text-primary)}
.yw-example-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.yw-example-col h4{margin:0 0 4px;font-size:var(--wui-text-xs,12px);font-weight:600;color:var(--yw-text-tertiary)}
.yw-example-col p{margin:0 0 8px;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}
.yw-example-steps,.yw-example-confirm{margin:0;padding:0;list-style:none}
.yw-example-steps li,.yw-example-confirm li{display:flex;gap:6px;margin-bottom:4px;font-size:var(--wui-text-xs,12px);line-height:1.6;color:var(--yw-text-secondary)}
.yw-example-steps i{flex:none;display:grid;place-items:center;width:16px;height:16px;margin-top:2px;border-radius:50%;background:var(--yw-bg-hover);color:var(--yw-text-tertiary);font-size:10px;font-style:normal}
.yw-example-confirm li:before{content:"·";color:var(--yw-text-disabled)}
.yw-example-foot{display:flex;align-items:center;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid var(--yw-border-subtle)}
.yw-example-note{font-size:var(--wui-text-xs,12px);color:var(--yw-text-disabled)}
.yw-chip[aria-pressed=true]{border-color:var(--yw-border-strong);background:#ffffff}
.yw-example .bip-button.aw-mini{height:32px;padding:0 12px;border-radius:8px;font-size:var(--wui-text-sm,13px);font-weight:500}
.yw-example .bip-button.aw-mini:not(.bip-primary){border-color:var(--yw-border-strong);background:#ffffff;color:var(--yw-text-secondary)}
.yw-example .bip-button.aw-mini.bip-primary{border-color:transparent;background:var(--yw-brand);color:#ffffff}
@container (max-width:900px){.yw-example-grid{grid-template-columns:1fr}}
@media (max-width:900px){.yw-example-grid{grid-template-columns:1fr}}
"""

text = PAGE.read_text(encoding='utf-8')
if MARK in text:
    sys.exit('示例预览补丁已应用，跳过')

pairs = [
    ('WELCOME_CHIPS', OLD_CHIPS, NEW_CHIPS),
    ('ywState', OLD_STATE, NEW_STATE),
    ('ywChipsHtml', OLD_CHIPS_HTML, NEW_CHIPS_HTML),
    ('disclaimer', OLD_DISCLAIMER, NEW_DISCLAIMER),
    ('welcome-fill', OLD_FILL, NEW_FILL),
    ('onInput', OLD_INPUT, NEW_INPUT),
]
for name, old, new in pairs:
    if old not in text:
        sys.exit('未找到锚点：' + name)
    text = text.replace(old, new, 1)

if '</style>' not in text:
    sys.exit('未找到 </style>')
text = text.replace('</style>', CSS + '</style>', 1)

PAGE.write_text(text, encoding='utf-8')
print('示例即入口补丁已应用：chip 点击展开示例预览面板')
