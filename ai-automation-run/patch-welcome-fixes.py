#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch-welcome.py 之后的细节修正（需在 patch-welcome.py 之后执行）。"""
import io
import sys

SRC = 'ai-workflow-page.src.html'
text = io.open(SRC, encoding='utf-8').read()


def rep(old, new):
    global text
    count = text.count(old)
    if count != 1:
        sys.stderr.write('ANCHOR NOT UNIQUE (%d): %s\n' % (count, old[:90].replace('\n', '\\n')))
        sys.exit(1)
    text = text.replace(old, new, 1)


# 1. 自动化契约键值对：单行 flex 会把多组 dt/dd 挤成竖排文字，改成两列网格
rep(""".aw-kv{display:flex;gap:8px;padding:3px 0;font-size:12px}
.aw-kv dt{flex:none;width:64px;color:var(--yd-tertiary,#6b7280)}
.aw-kv dd{margin:0;flex:1;min-width:0;color:var(--yd-ink,#111827)}""",
    """.aw-kv{display:grid;grid-template-columns:64px minmax(0,1fr);gap:3px 8px;margin:0;font-size:12px}
.aw-kv dt{color:var(--yd-tertiary,#6b7280)}
.aw-kv dd{margin:0;min-width:0;color:var(--yd-ink,#111827)}""")

# 2. 列表行：收窄固定列，并同时用容器查询与媒体查询兜底（外壳里内容区比视口窄）
rep(".aw-row{display:grid;grid-template-columns:36px minmax(220px,1fr) 168px 92px 132px auto;align-items:center;gap:14px;padding:14px 18px;border-bottom:1px solid var(--yd-line,#d1d5db);cursor:pointer}",
    ".aw-row{display:grid;grid-template-columns:36px minmax(180px,1fr) 140px 84px 110px auto;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--yd-line,#d1d5db);cursor:pointer}")

rep(""".aw-welcome{flex:1;min-height:0;overflow:auto;padding:32px 24px 48px}""",
    """.aw-welcome{flex:1;min-height:0;overflow:auto;padding:32px 24px 48px;container-type:inline-size}""")

rep("""@media (max-width:1180px){
  .aw-row{grid-template-columns:36px minmax(0,1fr) auto;row-gap:8px}
  .aw-row-cell{display:none}
  .aw-row-actions{grid-column:2 / 4;justify-content:flex-start}
}""",
    """@container (max-width:900px){
  .aw-row{grid-template-columns:36px minmax(0,1fr) auto;row-gap:8px}
  .aw-row-cell{display:none}
  .aw-row-actions{grid-column:2 / 4;justify-content:flex-start}
}
@media (max-width:900px){
  .aw-row{grid-template-columns:36px minmax(0,1fr) auto;row-gap:8px}
  .aw-row-cell{display:none}
  .aw-row-actions{grid-column:2 / 4;justify-content:flex-start}
}""")

# 3. 新建流程编号补成三位（AF-2026-007）
rep("key: key, code: 'AF-2026-' + String(100 + no).slice(1), name: name, domain: '待确认',",
    "key: key, code: 'AF-2026-' + ('00' + no).slice(-3), name: name, domain: '待确认',")

# 4. 触发节点依据文案：避免「单据提交后触发时触发」
rep("if (first) { first.name = value; first.basis = value + '时触发'; first.desc = '监听' + value; }",
    "if (first) { first.name = value; first.basis = value; first.desc = '监听' + value; }")

# 5. 新流程发布后同步描述
rep("""    f.online = latest.no;
    f.status = '已发布';
    f.contractConfirmed = true;""",
    """    f.online = latest.no;
    f.status = '已发布';
    f.contractConfirmed = true;
    if (f.isNewFlow) f.desc = '由对话生成，已通过试运行';""")

io.open(SRC, 'w', encoding='utf-8').write(text)
print('fixes applied: %d chars' % len(text))
