"""Register supplied standalone templates in source and an existing preview build.

This assembles a preview catalog; it does not compile or release the React runtime.
The baseline is an explicit input, never a dependency on another project's path.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = [
    ("template-job-workbench", "右侧智能区", "job-workbench-with-assistant.html"),
    ("template-job-workbench-full-width", "通栏作业", "job-workbench-full-width.html"),
    ("template-job-workbench-analysis", "数据分析通栏", "job-workbench-analysis.html"),
]
INSTANCE_PAGES = {
    "generated-pages", "purchase-order-page", "staged-sales-invoice-page",
    "purchase-bid-approval-page", "purchase-bid-approval-detail-page",
    "multilateral-trade-dispatch-log-page", "unified-writeoff-workbench-page",
    "sales-contract-receive-agreement-page",
}


def remove_instance_display(html):
    # Older catalogs append instance links after the gallery link in the main nav.
    nav = re.search(r'<nav\b[^>]*>.*?</nav>', html, flags=re.S)
    instance_ids = set(INSTANCE_PAGES)
    if nav:
        tail = re.search(r'<a\b[^>]*href="#generated-pages"[^>]*>.*?(?=</nav>)', nav[0], flags=re.S)
        if tail:
            instance_ids.update(re.findall(r'href="#([^"]+)"', tail[0]))
    for page in instance_ids:
        escaped = re.escape(page)
        html = re.sub(r'\s*<a\b[^>]*href="#' + escaped + r'"[^>]*>.*?</a>', '', html)
        html = re.sub(r'<section\b[^>]*id="' + escaped + r'"[^>]*>.*?</section>', '', html, flags=re.S)
    html = html.replace('、生成页面实例', '')
    return html


def update_index(html):
    html = remove_instance_display(html)
    html = re.sub(r'\s*<a\b[^>]*href="#template-yonwork-framework"[^>]*>.*?</a>', '', html)
    html = re.sub(r'<article\b[^>]*id="template-yonwork-framework"[^>]*>.*?</article>', '', html, flags=re.S)
    for page, _, _ in TEMPLATES:
        html = re.sub(r'\s*<a\b[^>]*href="#' + page + r'"[^>]*>.*?</a>', '', html)
    for page, _, _ in TEMPLATES[1:]:
        html = re.sub(r'<article\b[^>]*id="' + page + r'"[^>]*>.*?</article>', '', html, flags=re.S)
    nav = '\n'.join(f'          <a href="#{page}" class="nav-sub">作业工作台 · {label}</a>' for page, label, _ in TEMPLATES)
    anchor = '<a href="#template-master-detail-edit"'
    html = html.replace(anchor, nav + '\n          ' + anchor, 1)
    panels = []
    for page, label, filename in TEMPLATES:
        panels.append(f'''<article id="{page}" class="panel template-panel template-page-panel">
              <h3>作业工作台 · {label}</h3>
              <iframe title="作业工作台 · {label}" src="./templates/job-workbench/{filename}"
                loading="lazy" style="display:block;width:100%;height:max(760px,calc(100vh - 64px));border:0;background:#fff"></iframe>
            </article>''')
    html, count = re.subn(r'<article\b[^>]*id="template-job-workbench"[^>]*>.*?</article>', '\n'.join(panels), html, count=1, flags=re.S)
    if count != 1:
        raise ValueError('Expected one existing workbench template panel')
    return html


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--update-source', action='store_true')
    args = parser.parse_args()
    baseline, out = args.baseline.resolve(), args.out.resolve()
    if out.exists():
        raise ValueError('Output must be new to preserve existing preview artifacts')
    manifest = json.loads((ROOT / 'public/templates/job-workbench/manifest.json').read_text())
    for item in manifest['templates']:
        data = (ROOT / 'public/templates/job-workbench' / item['file']).read_bytes()
        assert hashlib.sha256(data).hexdigest() == item['sha256'], item['file']
    shutil.copytree(baseline, out)
    shutil.copytree(ROOT / 'public/templates/job-workbench', out / 'templates/job-workbench', dirs_exist_ok=True)
    (out / 'index.html').write_text(update_index((out / 'index.html').read_text()))
    removed_seeds = 0
    # Remove the old generated-instance seed so "restore all" cannot restore it.
    for bundle in (out / 'assets').glob('*.js'):
        js = bundle.read_text()
        updated, count = re.subn(r'\{id:"purchase-bid-approval",title:"[^"\n]*",type:"[^"\n]*",href:"#purchase-bid-approval-page",date:"[^"\n]*"\},?', '', js)
        if count:
            bundle.write_text(updated)
            removed_seeds += count
    if args.update_source:
        index = ROOT / 'index.html'
        index.write_text(update_index(index.read_text()))
    report = {
        'type': 'preview-catalog-assembly',
        'templates': manifest['templates'],
        'removedInstanceSeeds': removed_seeds,
        'removedPageRoutes': sorted(INSTANCE_PAGES | {'template-yonwork-framework'}),
        'runtimeRebuild': 'skipped; reused existing preview build and original standalone exports',
        'globalInstall': 'unchanged',
    }
    (out.parent / 'catalog-assembly-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
