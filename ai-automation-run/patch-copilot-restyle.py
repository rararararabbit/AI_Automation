#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""右侧 AI 助手改成 YonWork 副驾的视觉与交互：
顶栏（会话记录 / 标题 / 说明 / 新会话）、用户右对齐气泡 + 气泡内编辑、AI 无气泡（logo + YonWork + 可折叠执行过程 + 复制）、
胶囊输入框（麦克风 / 加号 / 有内容才出现的圆形发送）+ 免责声明；去掉大红发送按钮与灰底说明条。
一次性补丁，重复执行会直接退出。"""
import io
import sys

SRC = 'ai-workflow-page.src.html'
MARK = '/*COPILOT-RESTYLE-APPLIED*/'

text = io.open(SRC, encoding='utf-8').read()
if MARK in text:
    print('already applied, skip')
    sys.exit(0)

PAIRS = []


def pair(old, new, count=1):
    PAIRS.append((old, new, count))


# ---------- CSS ----------
CSS = r"""/*COPILOT-RESTYLE-APPLIED*/
.aw-side{--aw-cp-bg:#fbfbfc;--aw-cp-surface:#fff;--aw-cp-ink:var(--yd-ink,#0f172a);--aw-cp-sec:#64748b;--aw-cp-ter:#94a3b8;--aw-cp-stroke:#e2e8f0;--aw-cp-stroke-soft:#eef0f3;--aw-cp-bubble:#f1f5f9;--aw-cp-hover:rgba(100,116,139,.12);--aw-cp-edge-idle:linear-gradient(135deg,rgba(37,99,255,.2),rgba(129,140,248,.16),rgba(236,111,150,.24));--aw-cp-edge-focus:linear-gradient(135deg,rgba(37,99,255,.78),rgba(124,58,237,.68),rgba(236,72,153,.82));background:var(--aw-cp-bg)}
.aw-cp-head{position:relative;display:flex;align-items:center;gap:4px;min-height:44px;padding:6px 8px}
.aw-cp-title{flex:1;min-width:0;margin:0 0 0 4px;font-size:var(--wui-text-base,14px);font-weight:600;line-height:1.25;color:var(--aw-cp-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aw-cp-head-actions{display:flex;align-items:center;flex:none}
.aw-cp-icon{flex:none;width:32px;height:32px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:8px;background:transparent;color:var(--aw-cp-sec);cursor:pointer}
.aw-cp-icon:hover{color:#334155;background-image:linear-gradient(var(--aw-cp-hover),var(--aw-cp-hover))}
.aw-cp-icon svg{width:20px;height:20px;display:block}
.aw-cp-pop{position:absolute;top:42px;left:8px;right:8px;z-index:20;padding:10px 12px;border:1px solid var(--aw-cp-stroke);border-radius:12px;background:var(--aw-cp-surface);box-shadow:0 10px 28px rgba(15,23,42,.12);font-size:var(--wui-text-xs,12px);line-height:1.6;color:#334155}
.aw-cp-pop--list{padding:6px}
.aw-cp-hist{display:block;width:100%;padding:6px 8px;border:0;border-radius:8px;background:transparent;color:#334155;font-size:var(--wui-text-xs,12px);line-height:1.5;text-align:left;cursor:pointer}
.aw-cp-hist:hover{background:var(--aw-cp-bubble)}
.aw-cp-empty{margin:0;padding:6px 8px;font-size:var(--wui-text-xs,12px);color:var(--aw-cp-sec)}
.aw-side .aw-tabs{padding:0 8px;border-bottom:1px solid var(--aw-cp-stroke-soft);background:transparent}
.aw-side .aw-tabs .yd-tab{height:34px;padding:0 12px;border:0;border-bottom:2px solid transparent;background:transparent;font-size:var(--wui-text-base,14px);line-height:22px;font-weight:400;color:var(--aw-cp-sec);cursor:pointer}
.aw-side .aw-tabs .yd-tab[aria-selected=true]{border-bottom-color:var(--aw-cp-ink);color:var(--aw-cp-ink);font-weight:600}
.aw-side .aw-chat{padding:14px 16px 12px;gap:18px;background:var(--aw-cp-bg)}
.aw-side .aw-msg{display:block;max-width:100%}
.aw-side .aw-msg .aw-who{display:none}
.aw-side .aw-msg--me{display:flex;justify-content:flex-end}
.aw-side .aw-msg--me .aw-bubble{position:relative;max-width:min(92%,300px);padding:10px 32px 10px 14px;border-radius:12px;background:var(--aw-cp-bubble);color:var(--aw-cp-ink);font-size:var(--wui-text-base,14px);line-height:1.55;box-shadow:none}
.aw-cp-edit{position:absolute;top:10px;right:8px;width:16px;height:16px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:4px;background:transparent;color:var(--aw-cp-sec);cursor:pointer}
.aw-cp-edit:hover{color:#334155}
.aw-cp-edit svg{width:16px;height:16px;display:block}
.aw-side .aw-msg--ai{display:flex;flex-direction:column;align-items:stretch;gap:8px}
.aw-cp-agent-head{display:flex;align-items:center;gap:8px}
.aw-cp-avatar{flex:none;display:block;width:20px;height:20px;border-radius:4px;border:1px solid var(--aw-cp-stroke);background:var(--aw-cp-surface);object-fit:contain}
.aw-cp-agent-head strong{font-size:var(--wui-text-sm,13px);font-weight:600;letter-spacing:-.01em;color:var(--aw-cp-ink)}
.aw-cp-think-toggle{display:inline-flex;align-items:center;gap:6px;max-width:100%;margin:0;padding:6px 10px;border:0;border-radius:8px;background:transparent;color:#334155;font-size:var(--wui-text-sm,13px);font-weight:500;line-height:1.35;text-align:left;cursor:pointer}
.aw-cp-think-toggle:hover{background-image:linear-gradient(var(--aw-cp-hover),var(--aw-cp-hover))}
.aw-cp-think.is-thinking .aw-cp-think-toggle{cursor:default;color:var(--aw-cp-sec)}
.aw-cp-chev{flex:none;display:inline-flex;color:var(--aw-cp-ter);transform:rotate(-90deg);transition:transform .18s ease}
.aw-cp-chev.is-open{transform:rotate(0deg)}
.aw-cp-chev svg{width:14px;height:14px;display:block}
.aw-cp-think-body{margin-top:2px}
.aw-cp-think-rail{position:relative;margin-left:8px;padding-left:20px}
.aw-cp-think-rail:before{content:"";position:absolute;left:0;top:8px;bottom:8px;width:1px;background:var(--aw-cp-stroke)}
.aw-cp-step{position:relative;padding:4px 0;font-size:var(--wui-text-sm,13px);line-height:1.55;color:var(--aw-cp-ink)}
.aw-cp-step-ico{position:absolute;left:-27px;top:6px;width:14px;height:14px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:var(--aw-cp-bg);color:#059669}
.aw-cp-step-ico svg{width:14px;height:14px;display:block}
.aw-cp-text{font-size:var(--wui-text-base,14px);line-height:1.6;color:var(--aw-cp-ink)}
.aw-cp-text:empty{display:none}
.aw-cp-text p{margin:0 0 10px}
.aw-cp-text p:last-child{margin-bottom:0}
.aw-cp-actions{display:flex;align-items:center;gap:16px;margin-top:8px;line-height:0}
.aw-cp-act{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--aw-cp-sec);cursor:pointer}
.aw-cp-act:hover{color:#334155}
.aw-cp-act svg{width:16px;height:16px;display:block}
.aw-side .aw-card{margin-top:8px;border:1px solid var(--aw-cp-stroke);border-radius:12px;background:var(--aw-cp-surface)}
.aw-side .aw-card-h{padding:10px 12px;border-bottom:1px solid var(--aw-cp-stroke-soft);font-size:var(--wui-text-sm,13px);color:var(--aw-cp-ink)}
.aw-side .aw-card-b{padding:8px 12px;font-size:var(--wui-text-xs,12px);color:#334155}
.aw-side .aw-card-f{gap:8px;padding:8px 12px;border-top:1px solid var(--aw-cp-stroke-soft);background:transparent}
.aw-side .aw-card .bip-button.aw-mini{height:28px;padding:0 12px;border-radius:8px;border-color:var(--aw-cp-stroke);color:#334155;font-size:var(--wui-text-xs,12px);line-height:26px}
.aw-side .aw-card .bip-button.aw-mini:hover{background:var(--aw-cp-bubble)}
.aw-side .aw-card .bip-button.aw-mini.bip-primary{background:transparent;border-color:var(--aw-cp-ink);color:var(--aw-cp-ink);font-weight:600}
.aw-side .aw-card .bip-button.aw-mini.bip-primary:hover{background:var(--aw-cp-bubble)}
.aw-side .aw-opt button{border-color:var(--aw-cp-stroke);border-radius:8px;color:#334155}
.aw-side .aw-opt button:hover{border-color:var(--aw-cp-ink);background:var(--aw-cp-bubble);color:var(--aw-cp-ink)}
.aw-side .aw-sugg{gap:8px;padding:8px 16px 0;border-top:0;background:var(--aw-cp-bg)}
.aw-side .aw-sugg button{height:28px;padding:0 12px;border:0;border-radius:8px;background:var(--aw-cp-bubble);color:#334155;font-size:var(--wui-text-sm,13px);cursor:pointer}
.aw-side .aw-sugg button:hover{background:#e2e8f0;color:var(--aw-cp-ink)}
.aw-cp-dock{flex:none;padding:8px 16px 10px;background:var(--aw-cp-bg)}
.aw-cp-composer{display:flex;align-items:center;gap:4px;min-height:48px;padding:8px;border:1px solid transparent;border-radius:12px;background:linear-gradient(#fff,#fff) padding-box,var(--aw-cp-edge-idle) border-box;box-shadow:0 8px 28px rgba(15,23,42,.06),0 2px 6px rgba(15,23,42,.03);transition:box-shadow .2s ease,background .2s ease}
.aw-cp-composer:focus-within{background:linear-gradient(#fff,#fff) padding-box,var(--aw-cp-edge-focus) border-box;box-shadow:0 12px 40px rgba(15,23,42,.1),0 4px 16px rgba(59,130,246,.08)}
.aw-cp-field{flex:1;min-width:0;height:22px;padding:0 4px;border:0;outline:0;background:transparent;color:var(--aw-cp-ink);font:inherit;font-size:var(--wui-text-base,14px);line-height:22px}
.aw-cp-field::placeholder{color:var(--aw-cp-ter)}
.aw-cp-send{flex:none;width:32px;height:32px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:50%;background:#e2e8f0;color:#fff;cursor:pointer}
.aw-cp-send svg{width:16px;height:16px;display:block}
.aw-cp-composer[data-ready=true] .aw-cp-send{background:var(--yd-control-primary,#e1251b)}
.aw-cp-composer[data-ready=false] .aw-cp-send{display:none}
.aw-cp-disclaimer{margin:8px 0 0;font-size:var(--wui-text-xs,12px);line-height:1.45;text-align:center;color:var(--aw-cp-sec)}
.aw-side .aw-config,.aw-side .aw-test{background:var(--yd-surface,#fff)}"""

pair('\n</style>', '\n' + CSS + '\n</style>')

# ---------- 图标常量 ----------
ICONS = r"""  var CP_MENU = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/></svg>';
  var CP_INFO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';
  var CP_NEW = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/></svg>';
  var CP_EDIT = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  var CP_COPY = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  var CP_CHEVRON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  var CP_CHECK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
"""

pair("  var YW_SEND = '<svg", ICONS + "  var YW_SEND = '<svg")

# ---------- renderSide / renderChat ----------
OLD_SIDE = """  function renderSide() {
    var tabs = [
      { key: 'ai', label: 'AI 助手' },
      { key: 'node', label: '节点配置' },
      { key: 'test', label: state.mode === 'executions' ? '运行' : '测试' }
    ];
    var head = '<div class="aw-tabs" role="tablist">' + tabs.map(function (tab) {
      return '<button type="button" class="yd-tab" role="tab" data-act="side-tab" data-tab="' + tab.key + '" aria-selected="' + (state.sideTab === tab.key) + '">' + tab.label + '</button>';
    }).join('') + '</div>';
    var body = state.sideTab === 'ai' ? renderChat() : state.sideTab === 'node' ? renderNodeConfig() : renderTestPane();
    root.querySelector('[data-region=side]').innerHTML = head + '<div class="aw-side-body">' + body + '</div>';
    var chatBox = root.querySelector('[data-region=chat]');
    if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;
  }

  function renderChat() {
    var f = flow(), messages = state.chats[state.flowKey];
    var body = messages.map(function (m) {
      return '<div class="aw-msg' + (m.role === 'me' ? ' aw-msg--me' : '') + '"><span class="aw-who">' + (m.role === 'me' ? '我' : 'AI') + '</span><div class="aw-bubble">' + m.html + '</div></div>';
    }).join('');
    var chips = f.suggestions.map(function (text) {
      return '<button type="button" data-act="chat-sugg" data-text="' + esc(text) + '">' + esc(text) + '</button>';
    }).join('');
    return '<div class="aw-note">提示词与当前流程定义会发送给模型；凭证与历史执行数据不进入模型上下文。</div>' +
      '<div class="aw-chat" data-region="chat">' + body + '</div>' +
      '<div class="aw-sugg">' + chips + '</div>' +
      '<div class="aw-input-row"><input class="bip-input" data-region="chat-input" placeholder="直接说业务规则，或问这次运行" aria-label="向 AI 描述修改"><button type="button" class="bip-button bip-primary" data-act="chat-send">发送</button></div>';
  }"""

NEW_SIDE = r"""  function renderSide(toBottom) {
    var tabs = [
      { key: 'ai', label: 'AI 助手' },
      { key: 'node', label: '节点配置' },
      { key: 'test', label: state.mode === 'executions' ? '运行' : '测试' }
    ];
    var prevInput = root.querySelector('[data-region=chat-input]');
    var keepValue = prevInput ? prevInput.value : '';
    var keepFocus = !!(prevInput && document.activeElement === prevInput);
    var prevChat = root.querySelector('[data-region=chat]');
    var keepScroll = prevChat ? prevChat.scrollTop : 0;
    var head = copilotHeadHtml() + '<div class="aw-tabs" role="tablist">' + tabs.map(function (tab) {
      return '<button type="button" class="yd-tab" role="tab" data-act="side-tab" data-tab="' + tab.key + '" aria-selected="' + (state.sideTab === tab.key) + '">' + tab.label + '</button>';
    }).join('') + '</div>';
    var body = state.sideTab === 'ai' ? renderChat() : state.sideTab === 'node' ? renderNodeConfig() : renderTestPane();
    var side = root.querySelector('[data-region=side]');
    side.innerHTML = head + '<div class="aw-side-body">' + body + '</div>';
    ywHydrate(side);
    var chatBox = root.querySelector('[data-region=chat]');
    if (chatBox) chatBox.scrollTop = toBottom === false ? keepScroll : chatBox.scrollHeight;
    var input = root.querySelector('[data-region=chat-input]');
    if (input) {
      if (keepValue) input.value = keepValue;
      if (keepFocus) input.focus();
    }
    cpSyncSend();
  }

  function msgText(m) {
    if (!m) return '';
    if (m.text != null) return m.text;
    var box = document.createElement('div');
    box.innerHTML = m.html || '';
    return (box.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function cutText(text, max) {
    return text.length > max ? text.slice(0, max) + '…' : text;
  }

  function copilotHeadHtml() {
    var messages = state.chats[state.flowKey] || [];
    var title;
    if (state.sideTab === 'node') title = '节点配置';
    else if (state.sideTab === 'test') title = state.mode === 'executions' ? '运行' : '测试';
    else {
      var first = messages.filter(function (m) { return m.role === 'me'; })[0];
      title = first ? cutText(msgText(first), 40) : 'AI 助手';
    }
    var history = '';
    if (state.cpHistory) {
      var mine = [];
      messages.forEach(function (m, i) { if (m.role === 'me') mine.push({ m: m, i: i }); });
      history = '<div class="aw-cp-pop aw-cp-pop--list">' + (mine.length ? mine.map(function (item) {
        return '<button type="button" class="aw-cp-hist" data-act="chat-jump" data-msg="' + item.i + '">' + esc(cutText(msgText(item.m), 28)) + '</button>';
      }).join('') : '<p class="aw-cp-empty">这个会话里还没有你的提问。</p>') + '</div>';
    }
    var info = state.cpInfo
      ? '<div class="aw-cp-pop">提示词与当前流程定义会发送给模型；凭证与历史执行数据不进入模型上下文。</div>'
      : '';
    return '<div class="aw-cp-head">' +
      '<button type="button" class="aw-cp-icon" data-act="chat-history" aria-label="会话记录" aria-expanded="' + (state.cpHistory ? 'true' : 'false') + '">' + CP_MENU + '</button>' +
      '<strong class="aw-cp-title">' + esc(title) + '</strong>' +
      '<div class="aw-cp-head-actions">' +
      '<button type="button" class="aw-cp-icon" data-act="chat-info" aria-label="模型上下文说明" aria-expanded="' + (state.cpInfo ? 'true' : 'false') + '">' + CP_INFO + '</button>' +
      '<button type="button" class="aw-cp-icon" data-act="chat-new" aria-label="新会话">' + CP_NEW + '</button>' +
      '</div>' + info + history + '</div>';
  }

  function renderChat() {
    var f = flow(), messages = state.chats[state.flowKey] || [];
    var body = messages.map(function (m, i) { return renderMsg(m, i); }).join('');
    var chips = f.suggestions.map(function (text) {
      return '<button type="button" data-act="chat-sugg" data-text="' + esc(text) + '">' + esc(text) + '</button>';
    }).join('');
    return '<div class="aw-chat" data-region="chat">' + body + '</div>' +
      '<div class="aw-sugg">' + chips + '</div>' +
      '<div class="aw-cp-dock">' +
      '<div class="aw-cp-composer" data-region="chat-composer" data-ready="false">' +
      '<button type="button" class="aw-cp-icon" data-act="chat-voice" aria-label="语音输入">' + YW_MIC + '</button>' +
      '<input class="aw-cp-field" data-region="chat-input" placeholder="发消息…" aria-label="向 AI 描述修改">' +
      '<button type="button" class="aw-cp-icon" data-act="chat-attach" aria-label="添加附件">' + YW_PLUS + '</button>' +
      '<button type="button" class="aw-cp-send" data-act="chat-send" aria-label="发送" disabled>' + YW_SEND + '</button>' +
      '</div>' +
      '<p class="aw-cp-disclaimer">部分内容由大模型智能生成，并不代表用友的观点，请自行甄别</p>' +
      '</div>';
  }

  function renderMsg(m, index) {
    if (m.role === 'me') {
      return '<div class="aw-msg aw-msg--me" data-msg="' + index + '">' +
        '<div class="aw-bubble">' + m.html +
        '<button type="button" class="aw-cp-edit" data-act="chat-edit" data-msg="' + index + '" aria-label="编辑这条消息">' + CP_EDIT + '</button>' +
        '</div></div>';
    }
    var steps = m.steps || [], think = '';
    if (m.thinking) {
      think = '<div class="aw-cp-think is-thinking"><div class="aw-cp-think-toggle"><span class="aw-cp-chev">' + CP_CHEVRON + '</span>' +
        '<span>正在思考</span><span class="aw-typing"><i></i><i></i><i></i></span></div></div>';
    } else if (steps.length) {
      think = '<div class="aw-cp-think">' +
        '<button type="button" class="aw-cp-think-toggle" data-act="chat-think" data-msg="' + index + '" aria-expanded="' + (m.thinkOpen ? 'true' : 'false') + '">' +
        '<span class="aw-cp-chev' + (m.thinkOpen ? ' is-open' : '') + '">' + CP_CHEVRON + '</span>' +
        '<span>执行过程（' + steps.length + ' 条步骤）</span></button>' +
        (m.thinkOpen ? '<div class="aw-cp-think-body"><div class="aw-cp-think-rail">' + steps.map(function (s) {
          return '<div class="aw-cp-step"><span class="aw-cp-step-ico">' + CP_CHECK + '</span>' + esc(s) + '</div>';
        }).join('') + '</div></div>' : '') +
        '</div>';
    }
    return '<div class="aw-msg aw-msg--ai" data-msg="' + index + '">' +
      '<div class="aw-cp-agent-head"><img class="aw-cp-avatar" data-yw-brand alt=""><strong>YonWork</strong></div>' +
      think +
      '<div class="aw-cp-text">' + (m.html || '') + '</div>' +
      (m.thinking ? '' : '<div class="aw-cp-actions"><button type="button" class="aw-cp-act" data-act="chat-copy" data-msg="' + index + '" aria-label="复制这条回复">' + CP_COPY + '</button></div>') +
      '</div>';
  }

  function cpSyncSend() {
    var box = root.querySelector('[data-region=chat-input]');
    var wrap = root.querySelector('[data-region=chat-composer]');
    if (!box || !wrap) return;
    var ready = !!box.value.trim();
    wrap.dataset.ready = ready ? 'true' : 'false';
    var send = wrap.querySelector('[data-act=chat-send]');
    if (send) send.disabled = !ready;
  }

  function stepsFor(text) {
    var f = flow(), g = gate();
    return [
      '读取流程定义：' + f.nodes.length + ' 个节点，' + (f.online ? '线上 ' + f.online : '尚未发布'),
      '核对契约与门禁：' + (g.blocked ? g.summary : '门禁通过'),
      text ? '结合你的描述生成回复' : '生成回复并同步到当前流程'
    ];
  }

  function copyMsg(index) {
    var m = (state.chats[state.flowKey] || [])[index];
    if (!m) return;
    var text = msgText(m);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('已复制'); }, function () { toast('复制失败，请手动选择文本'); });
      return;
    }
    toast('当前环境不支持复制，请手动选择文本');
  }

  function newChat() {
    state.chats[state.flowKey] = [{
      role: 'ai',
      html: '新会话已开始。告诉我你想改什么——可以改触发、补步骤、查失败原因，或者直接说业务规则。',
      steps: ['读取流程定义', '确认当前版本与门禁状态', '等待你的下一步指令']
    }];
    state.cpInfo = false;
    state.cpHistory = false;
    renderSide(true);
    toast('已开启新会话');
  }"""

pair(OLD_SIDE, NEW_SIDE)

# ---------- addMsg / typingThen ----------
OLD_ADD = """  function addMsg(role, html) {
    state.chats[state.flowKey].push({ role: role, html: html });
    if (state.sideTab === 'ai') renderSide();
  }

  function typingThen(fn) {
    var messages = state.chats[state.flowKey];
    messages.push({ role: 'ai', html: '<span class="aw-typing"><i></i><i></i><i></i></span>' });
    if (state.sideTab === 'ai') renderSide();
    setTimeout(function () {
      messages.pop();
      fn();
      if (state.sideTab === 'ai') renderSide();
    }, 420);
  }"""

NEW_ADD = """  var cpPendingSteps = null;
  function addMsg(role, html, steps) {
    var msg = { role: role, html: html };
    if (role === 'ai') { msg.steps = steps || cpPendingSteps || stepsFor(''); cpPendingSteps = null; }
    state.chats[state.flowKey].push(msg);
    if (state.sideTab === 'ai') renderSide(true);
  }

  function typingThen(fn, steps) {
    var messages = state.chats[state.flowKey];
    messages.push({ role: 'ai', html: '', thinking: true });
    cpPendingSteps = steps || null;
    if (state.sideTab === 'ai') renderSide(true);
    setTimeout(function () {
      messages.pop();
      fn();
      cpPendingSteps = null;
      if (state.sideTab === 'ai') renderSide(true);
    }, 420);
  }"""

pair(OLD_ADD, NEW_ADD)

# ---------- send ----------
pair(
    "    addMsg('me', esc(value));\n    typingThen(function () { handle(value); });",
    "    addMsg('me', esc(value));\n    typingThen(function () { handle(value); }, stepsFor(value));",
)

# ---------- seedChats：给预置 AI 回复补执行过程 ----------
OLD_SEED_END = """    ];
  }

  function revealIn(box, selector, padTop, padBottom) {"""

NEW_SEED_END = """    ];
    var CP_SEED_STEPS = {
      'flow-1': [['读取需求与流程定义', '抽取触发、条件与边界', '生成自动化契约'], ['运行仿真：4/4 通过', '汇总待处理问题 3 项', '计算发布门禁：阻断']],
      'flow-2': [['读取任职变更规则', '拆成入职与变动两段', '生成配置摘要'], ['读取最近一次运行 RUN-8821', '核对角色差集结果']],
      'flow-3': [['读取失败运行 RUN-8702', '定位失败节点与错误', '比对历史重试记录']],
      'flow-4': [['读取运行 RUN-8899', '汇总节点进度']],
      'flow-5': [['读取最近一次运行 RUN-8810', '核对回收与停用结果']],
      'flow-6': [['读取需求描述', '抽取触发、条件与边界', '生成自动化契约']]
    };
    Object.keys(CP_SEED_STEPS).forEach(function (key) {
      var ai = (state.chats[key] || []).filter(function (m) { return m.role === 'ai'; });
      CP_SEED_STEPS[key].forEach(function (steps, i) { if (ai[i]) ai[i].steps = steps; });
    });
  }

  function revealIn(box, selector, padTop, padBottom) {"""

pair(OLD_SEED_END, NEW_SEED_END)

# ---------- onClick ----------
OLD_CLICK = "    if (act === 'chat-send') { var input = root.querySelector('[data-region=chat-input]'); send(input ? input.value : ''); return; }"

NEW_CLICK = """    if (act === 'chat-think') { var tm = (state.chats[state.flowKey] || [])[Number(target.dataset.msg)]; if (tm) { tm.thinkOpen = !tm.thinkOpen; renderSide(false); } return; }
    if (act === 'chat-copy') { copyMsg(Number(target.dataset.msg)); return; }
    if (act === 'chat-edit') { var em = (state.chats[state.flowKey] || [])[Number(target.dataset.msg)]; var ein = root.querySelector('[data-region=chat-input]'); if (em && ein) { ein.value = msgText(em); ein.focus(); cpSyncSend(); } return; }
    if (act === 'chat-info') { state.cpInfo = !state.cpInfo; state.cpHistory = false; renderSide(false); return; }
    if (act === 'chat-history') { state.cpHistory = !state.cpHistory; state.cpInfo = false; renderSide(false); return; }
    if (act === 'chat-jump') { var ji = Number(target.dataset.msg); state.cpHistory = false; renderSide(false); revealIn(root.querySelector('[data-region=chat]'), '.aw-msg[data-msg="' + ji + '"]', 12, 12); return; }
    if (act === 'chat-new') { newChat(); return; }
    if (act === 'chat-voice') { toast('语音输入当前交付未配置'); return; }
    if (act === 'chat-attach') { toast('附件上传当前交付未配置'); return; }
    if (act === 'chat-send') { var input = root.querySelector('[data-region=chat-input]'); send(input ? input.value : ''); return; }"""

pair(OLD_CLICK, NEW_CLICK)

# ---------- onInput ----------
OLD_INPUT = """  function onInput(event) {
    var target = event.target;
    if (!target || !target.dataset) return;
"""

NEW_INPUT = """  function onInput(event) {
    var target = event.target;
    if (!target || !target.dataset) return;
    if (target.dataset.region === 'chat-input') { cpSyncSend(); return; }
"""

pair(OLD_INPUT, NEW_INPUT)

missing = []
for old, new, count in PAIRS:
    if text.count(old) != count:
        missing.append((text.count(old), count, old[:80]))
        continue
    text = text.replace(old, new)

if missing:
    for got, want, snippet in missing:
        print('MISS(got=%d want=%d): %s' % (got, want, snippet))
    sys.exit(1)

io.open(SRC, 'w', encoding='utf-8').write(text)
print('applied %d replacements' % len(PAIRS))
