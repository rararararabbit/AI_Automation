#!/usr/bin/env python3
"""把 AI 工作流欢迎页整页改成 YonWork「会话空首页」样式。

真源：YonWork 规范站 ai-pack（packs/session-home.md · harness/canon/finals.json · assets/）。
只改 ai-workflow-page.src.html 的欢迎页样式、渲染与交互；流程创建/列表逻辑不动。
"""
import base64
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / 'ai-workflow-page.src.html'
ASSETS = pathlib.Path('/tmp/yonwork-spec/pack/yonwork-spec-portal/assets')
LUCIDE = pathlib.Path('/tmp/yonwork-spec')

text = SRC.read_text(encoding='utf-8')
if 'yw-composer' in text:
    sys.exit('已打过补丁，需先还原 ai-workflow-page.src.html')
pathlib.Path('/tmp/ai-workflow-page.src.pre-yonwork.html').write_text(text, encoding='utf-8')


def data_uri(path, mime):
    return 'data:%s;base64,%s' % (mime, base64.b64encode(path.read_bytes()).decode('ascii'))


def inline_svg(path, cls=None, extra=''):
    raw = path.read_text(encoding='utf-8')
    raw = re.sub(r'<!--.*?-->', '', raw, flags=re.S)
    raw = re.sub(r'<\?xml.*?\?>', '', raw, flags=re.S)
    raw = re.sub(r'\s+', ' ', raw).strip()
    if "'" in raw:
        raise SystemExit('SVG 含单引号，不能内联进单引号 JS 字符串：%s' % path)
    if cls:
        if re.search(r'class="[^"]*"', raw):
            raw = re.sub(r'class="[^"]*"', 'class="%s"' % cls, raw, count=1)
        else:
            raw = raw.replace('<svg ', '<svg class="%s" ' % cls, 1)
    if extra:
        raw = raw.replace('<svg ', '<svg %s ' % extra, 1)
    return raw


BRAND = data_uri(ASSETS / 'app-icon.png', 'image/png')
SMARTPAL = data_uri(ASSETS / 'smartPal.png', 'image/png')
SEND = inline_svg(ASSETS / 'glyphs' / 'SendGlyph.svg')
SEARCH = inline_svg(ASSETS / 'glyphs' / 'selector-search.svg')
CHECK = inline_svg(ASSETS / 'glyphs' / 'selector-check.svg')
PICK = inline_svg(LUCIDE / 'pickaxe.svg', cls='yw-skill-ico')
MIC = inline_svg(LUCIDE / 'mic.svg')
REFRESH = inline_svg(LUCIDE / 'refresh-cw.svg')
CHEVRON_RIGHT = inline_svg(LUCIDE / 'chevron-right.svg', extra='stroke="#94a3b8"')
CARET = inline_svg(LUCIDE / 'chevron-down.svg', cls='yw-caret')
PLUS = inline_svg(LUCIDE / 'plus.svg', extra='stroke="#0f1117" stroke-width="1.8"')

CSS = r"""
.aw-welcome{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;justify-content:safe center;align-items:center;padding:max(32px,12px) 24px 12px;background:#fbfbfc;container-type:inline-size;
--yw-text-primary:#0f172a;--yw-text-secondary:#475569;--yw-text-tertiary:#64748b;--yw-text-disabled:#94a3b8;--yw-border-subtle:#e8eaed;--yw-border-default:#e2e8f0;--yw-border-strong:#cbd5e1;--yw-border-focus:#1d4ed8;--yw-bg-hover:#f1f5f9;--yw-brand:#e60012;--yw-brand-hover:#c40010}
.aw-welcome[hidden]{display:none}
.yw-panel{width:100%;max-width:800px;padding:4px 16px 8px;transform:translateY(-18px)}
.yw-hero{text-align:center}
.yw-hero img{display:block;width:80px;height:80px;margin:0 auto 18px;object-fit:contain}
.yw-title{margin:0;font-size:24px;font-weight:700;line-height:1.25;letter-spacing:-.01em;color:var(--yw-text-primary)}
.yw-guidance{margin:20px 0 18px}
.yw-guidance-head{display:flex;align-items:center;justify-content:center;gap:12px;margin-bottom:10px}
.yw-guidance-title{font-size:13px;font-weight:500;color:var(--yw-text-tertiary)}
.yw-refresh{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 6px;border:0;border-radius:6px;background:transparent;color:var(--yw-text-tertiary);font:inherit;font-size:13px;font-weight:500;cursor:pointer}
.yw-refresh:hover{background:var(--yw-bg-hover);color:var(--yw-text-primary)}
.yw-refresh svg{width:14px;height:14px}
.yw-chips{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}
.yw-chip{display:inline-flex;align-items:center;gap:8px;max-width:calc((100% - 16px) / 3);padding:8px 14px;border:1px solid transparent;border-radius:12px;background:color-mix(in srgb,#0f172a 6%,#ffffff);color:#334155;font:inherit;font-size:13px;font-weight:400;line-height:1.45;text-align:left;cursor:pointer;transition:background .12s ease}
.yw-chip:hover{background:color-mix(in srgb,#0f172a 9%,#ffffff)}
.yw-chip span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.yw-chip svg{flex:none;width:18px;height:18px}
.yw-composer{--yw-edge-weak:linear-gradient(110deg,color-mix(in srgb,#e60012 54%,#dfe3ea),color-mix(in srgb,#ff6e55 46%,#dfe3ea) 16.6%,color-mix(in srgb,#ff9aa6 46%,#dfe3ea) 33.3%,color-mix(in srgb,#c4b5fd 46%,#dfe3ea) 50%,color-mix(in srgb,#7cc8ff 46%,#dfe3ea) 66.6%,color-mix(in srgb,#6ee7b7 46%,#dfe3ea) 83.3%,color-mix(in srgb,#fbbf24 46%,#dfe3ea));--yw-edge-full:linear-gradient(110deg,#e60012,#ff6e55 16.6%,#ff9aa6 33.3%,#c4b5fd 50%,#7cc8ff 66.6%,#6ee7b7 83.3%,#fbbf24);--yw-shadow-soft:0 10px 28px rgba(15,23,42,.08);position:relative;display:flex;flex-direction:column;min-height:130px;padding:8px 12px 10px;border:1px solid transparent;border-radius:16px;background:linear-gradient(#ffffff,#ffffff) padding-box,var(--yw-edge-weak) border-box;background-size:100% 100%,280% 100%;background-position:0 0,40% 50%;box-shadow:0 0 0 1px color-mix(in srgb,#e60012 14%,transparent),var(--yw-shadow-soft);transition:box-shadow .15s ease}
.yw-composer:focus-within:not([data-flow=true]){background:linear-gradient(#ffffff,#ffffff) padding-box,var(--yw-edge-full) border-box;background-size:100% 100%,100% 100%;background-position:0 0,0% 50%;box-shadow:var(--yw-shadow-soft)}
.yw-composer[data-flow=true]{background:linear-gradient(#ffffff,#ffffff) padding-box,var(--yw-edge-full) border-box;background-size:100% 100%,280% 100%;background-position:0 0,0% 50%;box-shadow:var(--yw-shadow-soft);animation:yw-composer-flow 5400ms linear infinite}
@keyframes yw-composer-flow{0%{background-position:0 0,0% 50%}100%{background-position:0 0,280% 50%}}
.yw-composer-area{display:block;flex:1 1 auto;width:100%;min-height:72px;max-height:156px;padding:0 2px;border:0;outline:0;resize:none;background:transparent;color:var(--yw-text-primary);font:inherit;font-size:15px;line-height:1.5}
.yw-composer-area::placeholder{color:var(--yw-text-disabled)}
.yw-composer-bottom{display:flex;flex:none;align-items:center;justify-content:space-between;gap:8px;height:32px;margin-top:6px}
.yw-composer-left,.yw-composer-right{display:flex;align-items:center;gap:8px;min-width:0}
.yw-icon-btn{display:inline-flex;flex:none;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--yw-text-secondary);cursor:pointer}
.yw-icon-btn:hover{background:var(--yw-bg-hover)}
.yw-icon-btn svg{width:20px;height:20px}
.yw-icon-btn[data-act=welcome-voice] svg{width:18px;height:18px}
.yw-divider{flex:none;width:1px;height:24px;background:var(--yw-border-default)}
.yw-select{display:inline-flex;align-items:center;gap:6px;height:28px;max-width:196px;padding:0 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--yw-text-secondary);font:inherit;font-size:13px;font-weight:500;cursor:pointer;transition:background .12s ease,border-color .12s ease}
.yw-select:hover,.yw-select[aria-expanded=true]{background:#f5f5f5;border-color:var(--yw-border-default)}
.yw-select .yw-label{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.yw-select .yw-caret{flex:none;width:14px;height:14px;color:var(--yw-text-disabled)}
.yw-select[data-select=model] .yw-caret{width:12px;height:12px}
.yw-select img,.yw-select .yw-avatar{flex:none;width:16px;height:16px;border-radius:4px;object-fit:cover}
.yw-select .yw-skill-ico{flex:none;width:14px;height:14px;color:var(--yw-text-tertiary)}
.yw-avatar{display:inline-grid;place-items:center;background:#e2e8f0;color:#475569;font-size:10px;font-weight:600}
.yw-send{display:inline-flex;flex:none;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:0;border-radius:50%;background:#eceef2;color:var(--yw-text-disabled);cursor:pointer;transition:background .12s ease,color .12s ease}
.yw-send svg{width:12px;height:12px}
.yw-send[data-state=ready]{background:var(--yw-brand);color:#ffffff;box-shadow:0 1px 2px rgba(230,0,18,.28)}
.yw-send[data-state=ready]:hover{background:var(--yw-brand-hover)}
.yw-send[disabled]{cursor:default}
.yw-disclaimer{margin:8px 0 0;text-align:center;font-size:12px;line-height:1.6;color:var(--yw-text-disabled)}
.yw-pop{position:absolute;left:12px;bottom:52px;z-index:5;width:290px;max-height:286px;overflow:auto;padding:0 0 6px;border:1px solid var(--yw-border-subtle);border-radius:12px;background:#ffffff;box-shadow:0 12px 28px rgba(15,23,42,.12)}
.yw-pop[data-select=model]{left:auto;right:12px;width:260px}
.yw-pop[hidden]{display:none}
.yw-pop-head{padding:10px 10px 8px}
.yw-pop-search{display:flex;align-items:center;gap:6px;height:28px;padding:0 6px;border:0;border-radius:8px;background:transparent}
.yw-pop-search svg{flex:none;width:12px;height:12px}
.yw-pop-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--yw-text-primary);font:inherit;font-size:13px}
.yw-pop-search input::placeholder{color:var(--yw-text-disabled)}
.yw-opt-row{display:flex;align-items:center;gap:8px;width:calc(100% - 12px);height:29px;margin:0 6px;padding:0 8px;border:0;border-radius:8px;background:transparent;color:#111111;font:inherit;font-size:13px;font-weight:500;text-align:left;cursor:pointer}
.yw-opt-row:hover{background:#ecedef}
.yw-opt-row[aria-selected=true]{background:#f0f0f0}
.yw-opt-row img,.yw-opt-row .yw-avatar{flex:none;width:16px;height:16px;border-radius:4px;object-fit:cover}
.yw-opt-row .yw-opt-name{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.yw-opt-row .yw-check{flex:none}
.yw-opt-row .yw-check svg{display:block;width:11px;height:8px}
.yw-opt-empty{padding:8px 14px;font-size:12px;color:var(--yw-text-disabled)}
.aw-list{width:100%;max-width:1120px;margin:8px auto 0}
.aw-list-head{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-bottom:10px}
.aw-list-head h2{display:flex;align-items:center;gap:8px;margin:0;font-size:15px;font-weight:600;color:var(--yw-text-primary)}
.aw-count{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--yw-bg-hover);color:var(--yw-text-tertiary);font-size:12px;font-weight:500}
.aw-list-tools{display:flex;align-items:center;gap:10px;margin-left:auto}
.aw-filters{display:flex;gap:4px}
.aw-filters button{height:32px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:var(--yw-text-tertiary);font:inherit;font-size:12px;font-weight:500;cursor:pointer}
.aw-filters button:hover{background:var(--yw-bg-hover)}
.aw-filters button[aria-pressed=true]{background:var(--yw-bg-hover);color:var(--yw-text-primary);font-weight:600}
.aw-search{width:200px;height:32px;padding:0 10px;border:1px solid var(--yw-border-default);border-radius:8px;background:#ffffff;color:var(--yw-text-primary);font:inherit;font-size:13px;outline:0}
.aw-search::placeholder{color:var(--yw-text-disabled)}
.aw-search:focus{border-color:var(--yw-border-focus);box-shadow:0 0 0 2px rgba(0,145,255,.2)}
.aw-rows{border:1px solid var(--yw-border-subtle);border-radius:12px;background:#ffffff;overflow:hidden}
.aw-row{display:grid;grid-template-columns:40px minmax(180px,1fr) 140px 84px 110px auto;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--yw-border-subtle);cursor:pointer}
.aw-row:last-child{border-bottom:0}
.aw-row:hover{background:var(--yw-bg-hover)}
.aw-row-ico{display:grid;place-items:center;width:40px;height:40px;border-radius:8px;background:#2563eb;color:#ffffff;font-size:13px;font-weight:600}
.aw-row-ico[data-tone=success]{background:#16a34a}
.aw-row-ico[data-tone=warning]{background:#f59e0b}
.aw-row-ico[data-tone=danger]{background:#dc2626}
.aw-row-ico[data-tone=muted]{background:var(--yw-text-tertiary)}
.aw-row-main{min-width:0}
.aw-row-name{font-size:14px;font-weight:500;line-height:1.4;color:var(--yw-text-primary)}
.aw-row-desc{margin-top:3px;font-size:12px;color:var(--yw-text-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aw-row-cell{font-size:12px;line-height:1.5;color:var(--yw-text-secondary)}
.aw-row-cell span{display:block;font-size:12px;color:var(--yw-text-disabled)}
.aw-row-status{display:flex}
.aw-row-actions{display:flex;gap:8px;justify-content:flex-end}
.aw-list .bip-button.aw-mini{height:32px;padding:0 12px;border-radius:8px;font-size:13px;font-weight:500}
.aw-list .bip-button.aw-mini:not(.bip-primary){border-color:var(--yw-border-strong);background:#ffffff;color:var(--yw-text-secondary)}
.aw-list .bip-button.aw-mini.bip-primary{border-color:transparent;background:var(--yw-brand);color:#ffffff}
.aw-list .bip-button.aw-mini.bip-primary:hover{background:var(--yw-brand-hover)}
.aw-row-bar{grid-column:1/-1;height:2px;margin-top:-4px;border-radius:2px;background:#eef1f6;overflow:hidden}
.aw-row-bar i{display:block;width:38%;height:100%;border-radius:2px;background:#2563eb;animation:aw-slide 1.6s ease-in-out infinite}
@keyframes aw-slide{0%{margin-left:-30%}100%{margin-left:100%}}
.aw-empty{padding:24px;text-align:center;font-size:13px;color:var(--yw-text-tertiary)}
.aw-list-foot{margin-top:12px;font-size:12px;color:var(--yw-text-disabled);text-align:center}
"""

RESPONSIVE = r"""@container (max-width:900px){
  .aw-row{grid-template-columns:40px minmax(0,1fr) auto;row-gap:8px}
  .aw-row-cell{display:none}
  .aw-row-actions{grid-column:2 / 4;justify-content:flex-start}
  .yw-chip{max-width:100%}
}
@media (max-width:900px){
  .aw-row{grid-template-columns:40px minmax(0,1fr) auto;row-gap:8px}
  .aw-row-cell{display:none}
  .aw-row-actions{grid-column:2 / 4;justify-content:flex-start}
  .yw-chip{max-width:100%}
}
"""

CHIPS = r"""  var WELCOME_CHIPS = [
    { prompt: '入职后按职务自动分配角色', text: '员工入职后按职务自动分配角色；职务变动时，只收回原职务带来的角色，保留其他仍符合条件的' },
    { prompt: '离职后回收角色并停用账号', text: '员工离职生效后，回收他名下所有角色并停用账号' },
    { prompt: '合同到期前 30 天提醒主管', text: '合同到期前 30 天，提醒 HR 和直属主管' },
    { prompt: '库存低于安全库存时自动补货', text: '库存低于安全库存时，自动生成补货申请并推给采购' }
  ];"""

HELPERS = r"""  /* ---------- YonWork 会话空首页（欢迎页） ---------- */
  var YW_BRAND = '__BRAND__';
  var YW_SMARTPAL = '__SMARTPAL__';
  var YW_SEND = '__SEND__';
  var YW_SEARCH = '__SEARCH__';
  var YW_CHECK = '__CHECK__';
  var YW_PICK = '__PICK__';
  var YW_MIC = '__MIC__';
  var YW_REFRESH = '__REFRESH__';
  var YW_CHEVRON_RIGHT = '__CHEVRON_RIGHT__';
  var YW_CARET = '__CARET__';
  var YW_PLUS = '__PLUS__';
  var YW_AGENTS = [
    { id: 'workflow', name: 'AI 工作流', icon: YW_SMARTPAL },
    { id: 'query', name: '数据查询助手', fallback: '查' },
    { id: 'report', name: '报表助手', fallback: '报' }
  ];
  var YW_SKILLS = [{ id: 'gen', name: '流程生成' }, { id: 'check', name: '规则校验' }, { id: 'trial', name: '试运行' }];
  var YW_MODELS = [{ id: 'default', name: '默认模型' }, { id: 'fast', name: '快速响应' }, { id: 'deep', name: '深度思考' }];

  function ywState() {
    if (!state.yw) state.yw = { chipOffset: 0, agent: 'workflow', skill: '', model: 'default', open: '' };
    return state.yw;
  }

  function ywAvatar(item) {
    return item.icon ? '<img data-yw-agent-icon alt="" aria-hidden="true">' : '<span class="yw-avatar" aria-hidden="true">' + esc(item.fallback || item.name.slice(0, 1)) + '</span>';
  }

  function ywChipsHtml() {
    var s = ywState();
    var out = [];
    for (var i = 0; i < 3; i++) {
      var chip = WELCOME_CHIPS[(s.chipOffset + i) % WELCOME_CHIPS.length];
      out.push('<button type="button" class="yw-chip" data-act="welcome-fill" data-text="' + esc(chip.text) + '"><span>' + esc(chip.prompt) + '</span>' + YW_CHEVRON_RIGHT + '</button>');
    }
    return out.join('');
  }

  function ywTrigger(kind) {
    var s = ywState();
    if (kind === 'agent') {
      var agent = YW_AGENTS.filter(function (x) { return x.id === s.agent; })[0] || YW_AGENTS[0];
      return ywAvatar(agent) + '<span class="yw-label">' + esc(agent.name) + '</span>' + YW_CARET;
    }
    if (kind === 'skill') {
      var skill = YW_SKILLS.filter(function (x) { return x.id === s.skill; })[0];
      return (skill ? '' : YW_PICK) + '<span class="yw-label">' + esc(skill ? skill.name : '技能') + '</span>' + YW_CARET;
    }
    var model = YW_MODELS.filter(function (x) { return x.id === s.model; })[0] || YW_MODELS[0];
    return '<span class="yw-label">' + esc(model.name) + '</span>' + YW_CARET;
  }

  function ywOptions(kind, keyword) {
    var s = ywState();
    var list = kind === 'agent' ? YW_AGENTS : kind === 'skill' ? YW_SKILLS : YW_MODELS;
    var selected = kind === 'agent' ? s.agent : kind === 'skill' ? s.skill : s.model;
    var kw = (keyword || '').trim();
    var rows = list.filter(function (item) { return !kw || item.name.indexOf(kw) >= 0; }).map(function (item) {
      return '<button type="button" class="yw-opt-row" role="option" data-act="welcome-select-option" data-select="' + kind + '" data-value="' + esc(item.id) + '" aria-selected="' + (item.id === selected) + '">' +
        (kind === 'agent' ? ywAvatar(item) : '') + '<span class="yw-opt-name">' + esc(item.name) + '</span>' +
        (item.id === selected ? '<span class="yw-check">' + YW_CHECK + '</span>' : '') + '</button>';
    }).join('');
    return rows || '<div class="yw-opt-empty">没有匹配项</div>';
  }

  function ywPopHtml(kind, placeholder) {
    return '<div class="yw-pop" data-select="' + kind + '" hidden><div class="yw-pop-head"><label class="yw-pop-search">' + YW_SEARCH +
      '<input type="text" data-region="welcome-select-search" data-select="' + kind + '" placeholder="' + esc(placeholder) + '" aria-label="' + esc(placeholder) + '"></label></div>' +
      '<div data-region="welcome-select-options">' + ywOptions(kind, '') + '</div></div>';
  }

  function ywSyncSend() {
    var box = root.querySelector('[data-region=welcome-input]');
    var send = root.querySelector('[data-act=welcome-generate]');
    if (!box || !send) return;
    var ready = !!box.value.trim();
    send.dataset.state = ready ? 'ready' : 'empty';
    send.disabled = !ready;
    send.setAttribute('aria-label', ready ? '发送' : '请先输入内容');
  }

  function ywHydrate(scope) {
    $$('img[data-yw-brand]', scope).forEach(function (img) { img.src = YW_BRAND; });
    $$('img[data-yw-agent-icon]', scope).forEach(function (img) { img.src = YW_SMARTPAL; });
  }

  function ywGrow(box) {
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = Math.min(box.scrollHeight, 156) + 'px';
  }

  function ywClosePops() {
    var s = ywState();
    if (!s.open) return;
    s.open = '';
    $$('.yw-pop', root).forEach(function (pop) { pop.hidden = true; });
    $$('.yw-select', root).forEach(function (button) { button.setAttribute('aria-expanded', 'false'); });
  }

  function ywOpenPop(kind) {
    var s = ywState();
    if (s.open === kind) { ywClosePops(); return; }
    ywClosePops();
    var pop = root.querySelector('.yw-pop[data-select=' + kind + ']');
    var trigger = root.querySelector('.yw-select[data-select=' + kind + ']');
    if (!pop || !trigger) return;
    s.open = kind;
    pop.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    var input = pop.querySelector('input');
    if (input) {
      input.value = '';
      var options = pop.querySelector('[data-region=welcome-select-options]');
      if (options) { options.innerHTML = ywOptions(kind, ''); ywHydrate(options); }
      input.focus();
    }
  }

"""

RENDER = r"""  function renderWelcome() {
    var box = root.querySelector('[data-region=welcome]');
    if (!box) return;
    var keep = box.scrollTop;
    box.innerHTML =
      '<div class="yw-panel">' +
        '<div class="yw-hero"><img data-yw-brand alt="" aria-hidden="true"><h1 class="yw-title">你定目标，YonWork 来执行</h1></div>' +
        '<div class="yw-guidance">' +
          '<div class="yw-guidance-head"><span class="yw-guidance-title">从这些工作开始</span>' +
            '<button type="button" class="yw-refresh" data-act="welcome-shuffle">' + YW_REFRESH + '<span>换一组</span></button></div>' +
          '<div class="yw-chips" data-region="welcome-chips">' + ywChipsHtml() + '</div>' +
        '</div>' +
        '<div class="yw-composer" data-region="welcome-composer">' +
          '<textarea class="yw-composer-area" data-region="welcome-input" rows="1" placeholder="您可在此输入任何您想问的问题，使用回车发送，⌘+Enter 换行" aria-label="描述你想自动完成的业务规则"></textarea>' +
          '<div class="yw-composer-bottom">' +
            '<div class="yw-composer-left">' +
              '<button type="button" class="yw-icon-btn" data-act="welcome-attach" aria-label="添加附件" title="添加附件">' + YW_PLUS + '</button>' +
              '<i class="yw-divider" aria-hidden="true"></i>' +
              '<button type="button" class="yw-select" data-act="welcome-select" data-select="agent" aria-haspopup="listbox" aria-expanded="false">' + ywTrigger('agent') + '</button>' +
              '<button type="button" class="yw-select" data-act="welcome-select" data-select="skill" aria-haspopup="listbox" aria-expanded="false">' + ywTrigger('skill') + '</button>' +
            '</div>' +
            '<div class="yw-composer-right">' +
              '<button type="button" class="yw-select" data-act="welcome-select" data-select="model" aria-haspopup="listbox" aria-expanded="false">' + ywTrigger('model') + '</button>' +
              '<button type="button" class="yw-icon-btn" data-act="welcome-voice" aria-label="语音输入" title="语音输入">' + YW_MIC + '</button>' +
              '<button type="button" class="yw-send" data-act="welcome-generate" data-state="empty" aria-label="请先输入内容" disabled>' + YW_SEND + '</button>' +
            '</div>' +
          '</div>' +
          ywPopHtml('agent', '智能体') + ywPopHtml('skill', '技能') + ywPopHtml('model', '模型') +
        '</div>' +
        '<p class="yw-disclaimer">部分内容由大模型智能生成，并不代表用友的观点，请自行甄别</p>' +
      '</div>' +
      '<div class="aw-list">' +
        '<div class="aw-list-head"><h2>我的自动化<span class="aw-count">' + Object.keys(FLOWS).length + '</span></h2>' +
          '<div class="aw-list-tools">' +
            '<div class="aw-filters" role="group" aria-label="状态筛选">' + WELCOME_FILTERS.map(function (filter) {
              return '<button type="button" data-act="welcome-filter" data-filter="' + esc(filter) + '" aria-pressed="' + (state.welcomeFilter === filter) + '">' + esc(filter === 'all' ? '全部' : filter) + '</button>';
            }).join('') + '</div>' +
            '<input class="aw-search" data-region="welcome-search" placeholder="搜索自动化" aria-label="搜索自动化" value="' + esc(state.welcomeKeyword) + '">' +
          '</div>' +
        '</div>' +
        '<div class="aw-rows" data-region="welcome-rows">' + welcomeRowsHtml() + '</div>' +
        '<div class="aw-list-foot">列表只展示结果与状态；新增、修改、排查都通过右侧对话完成</div>' +
      '</div>';
    ywHydrate(box);
    box.scrollTop = keep;
    ywSyncSend();
  }

"""

CLICK_ACTS = r"""    if (act === 'welcome-shuffle') {
      var ywShuffle = ywState();
      ywShuffle.chipOffset = (ywShuffle.chipOffset + 3) % WELCOME_CHIPS.length;
      var chipBox = root.querySelector('[data-region=welcome-chips]');
      if (chipBox) chipBox.innerHTML = ywChipsHtml();
      return;
    }
    if (act === 'welcome-attach') { toast('附件上传当前交付未配置'); return; }
    if (act === 'welcome-voice') { toast('语音输入当前交付未配置'); return; }
    if (act === 'welcome-select') { ywOpenPop(target.dataset.select); return; }
    if (act === 'welcome-select-option') {
      var ywKind = target.dataset.select;
      var ywValue = target.dataset.value;
      var ywPick = ywState();
      if (ywKind === 'agent') ywPick.agent = ywValue;
      else if (ywKind === 'skill') ywPick.skill = ywPick.skill === ywValue ? '' : ywValue;
      else ywPick.model = ywValue;
      var ywTriggerButton = root.querySelector('.yw-select[data-select=' + ywKind + ']');
      if (ywTriggerButton) { ywTriggerButton.innerHTML = ywTrigger(ywKind); ywHydrate(ywTriggerButton); }
      ywClosePops();
      return;
    }
"""

FILL_OLD = """      if (fillBox) { fillBox.value = target.dataset.text; fillBox.focus(); }"""
FILL_NEW = """      if (fillBox) { fillBox.value = target.dataset.text; fillBox.focus(); ywGrow(fillBox); ywSyncSend(); }"""

INPUT_OLD = """    if (target.dataset.region === 'welcome-search') {
      state.welcomeKeyword = target.value;
      updateWelcomeList();
    }"""
INPUT_NEW = """    if (target.dataset.region === 'welcome-search') {
      state.welcomeKeyword = target.value;
      updateWelcomeList();
      return;
    }
    if (target.dataset.region === 'welcome-input') { ywSyncSend(); ywGrow(target); return; }
    if (target.dataset.region === 'welcome-select-search') {
      var ywSearchKind = target.dataset.select;
      var ywOptionsBox = root.querySelector('.yw-pop[data-select=' + ywSearchKind + '] [data-region=welcome-select-options]');
      if (ywOptionsBox) ywOptionsBox.innerHTML = ywOptions(ywSearchKind, target.value);
    }"""

KEY_OLD = """    if (event.key === 'Enter' && !event.shiftKey && event.target && event.target.dataset && event.target.dataset.region === 'welcome-input') {
      event.preventDefault();
      startNewFlow(event.target.value);
      return;
    }"""
KEY_NEW = """    if (event.key === 'Enter' && event.target && event.target.dataset && event.target.dataset.region === 'welcome-input') {
      if (event.shiftKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      var ywComposer = root.querySelector('[data-region=welcome-composer]');
      if (ywComposer) ywComposer.dataset.flow = 'true';
      startNewFlow(event.target.value);
      return;
    }"""

ESCAPE_OLD = """    if (event.key === 'Escape') {
      if (state.publishOpen || state.flowMenuOpen) { state.publishOpen = false; state.flowMenuOpen = false; renderTop(); }
    }"""
ESCAPE_NEW = """    if (event.key === 'Escape') {
      ywClosePops();
      if (state.publishOpen || state.flowMenuOpen) { state.publishOpen = false; state.flowMenuOpen = false; renderTop(); }
    }"""


def replace_once(source, old, new, label):
    if source.count(old) != 1:
        raise SystemExit('定位失败（%s）：命中 %d 次' % (label, source.count(old)))
    return source.replace(old, new, 1)


# 1. 样式：欢迎页 + 列表整体换掉
start = text.index('.aw-welcome{')
end = text.index('.aw-node[data-status=run]')
text = text[:start] + CSS.strip() + '\n' + text[end:]

responsive = re.compile(r'@container \(max-width:900px\)\{.*?\n\}\n@media \(max-width:900px\)\{.*?\n\}\n', re.S)
text, count = responsive.subn(RESPONSIVE, text, count=1)
if count != 1:
    raise SystemExit('响应式块定位失败：命中 %d 次' % count)

# 2. 推荐 chip 文案池
text, count = re.subn(r'  var WELCOME_CHIPS = \[.*?\n  \];', lambda m: CHIPS, text, count=1, flags=re.S)
if count != 1:
    raise SystemExit('WELCOME_CHIPS 定位失败')

# 3. 渲染函数 + 常量/工具函数
helpers = (HELPERS.replace('__BRAND__', BRAND).replace('__SMARTPAL__', SMARTPAL).replace('__SEND__', SEND)
           .replace('__SEARCH__', SEARCH).replace('__CHECK__', CHECK).replace('__PICK__', PICK)
           .replace('__MIC__', MIC).replace('__REFRESH__', REFRESH).replace('__CHEVRON_RIGHT__', CHEVRON_RIGHT)
           .replace('__CARET__', CARET).replace('__PLUS__', PLUS))
start = text.index('  function renderWelcome() {')
end = text.index('  function updateWelcomeList() {')
text = text[:start] + helpers + RENDER + text[end:]

# 4. 交互
text = replace_once(text, "    if (act === 'welcome-fill') {", CLICK_ACTS + "    if (act === 'welcome-fill') {", 'click acts')
text = replace_once(text, FILL_OLD, FILL_NEW, 'welcome-fill')
text = replace_once(text, INPUT_OLD, INPUT_NEW, 'onInput')
text = replace_once(text, KEY_OLD, KEY_NEW, 'onKeydown Enter')
text = replace_once(text, ESCAPE_OLD, ESCAPE_NEW, 'onKeydown Escape')
text = replace_once(text, "  root.addEventListener('keydown', onKeydown);",
                    "  root.addEventListener('keydown', onKeydown);\n"
                    "  document.addEventListener('click', function (event) {\n"
                    "    if (!event.target.closest || !event.target.closest('.yw-composer')) ywClosePops();\n"
                    "  });", 'document click')

# 5. 自检
for needle in ('yw-composer', 'yw-panel', '你定目标，YonWork 来执行', '部分内容由大模型智能生成'):
    if needle not in text:
        raise SystemExit('自检失败，缺少：%s' % needle)
if re.search(r'https?://(?!www\.w3\.org)', text):
    raise SystemExit('自检失败：出现远程资源地址')
if 'fetch(' in text:
    raise SystemExit('自检失败：出现 fetch')

SRC.write_text(text, encoding='utf-8')
print('patched %s (%d bytes)' % (SRC.name, len(text.encode('utf-8'))))
