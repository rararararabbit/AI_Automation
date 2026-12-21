#!/usr/bin/env python3
"""Static source/instance contract checks. Not a pixel or browser behavior verdict."""
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys


class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.nodes = []
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        self.nodes.append((tag, dict(attrs)))


def check_workbench(text, nodes, manifest, target, page):
    ids = {attrs.get('id') for _, attrs in nodes}
    if not {'categories','applications','tasks','analytics','workbench-data'} <= ids:
        raise ValueError('Workbench component mounts missing')
    if manifest is None:
        return
    if manifest['shell'] or manifest['entry'] != page['key']:
        raise ValueError('Workbench must be the standalone entry')
    for asset in ('assets/workbench/workbench.css', 'assets/workbench/workbench.js'):
        if asset not in manifest['files'] or not any(asset in (attrs.get('src'), attrs.get('href')) for _, attrs in nodes):
            raise ValueError(f'Workbench asset missing: {asset}')
    match = re.search(r'<script type="application/json" id="workbench-data">(.*?)</script>', text, re.S)
    data = json.loads(match[1]) if match else {}
    order, workspaces = data.get('order'), data.get('workspaces')
    if not data.get('organization') or not order or not isinstance(workspaces, dict) or set(order) != set(workspaces) or data.get('demo'):
        raise ValueError('Missing reviewed workbench data')
    routes = set()
    metric_routes = set()
    for workspace in workspaces.values():
        routes.update(app[4] for app in workspace['apps'])
        groups = [(workspace.get(key, []), position) for key, position in (
            ('tasks', 2), ('opportunities', 2), ('notices', 3))]
        groups.extend((items, 4) for _, items in workspace.get('inbox', []))
        groups.append((workspace.get('finance', {}).get('metrics', []), 3))
        routes.update(item[position] for items, position in groups for item in items if len(item) > position and item[position])
        for group in workspace.get('analytics', []):
            if len(group) > 2 and group[2]:
                metric_routes.add(group[2])
            metric_routes.update(metric[3]['target'] for metric in group[1]
                                 if len(metric) > 3 and metric[3] and metric[3].get('target'))
    lists = {p['key'] for p in manifest['pageSpecs'] if p['mode'] == 'mobile-list-card'}
    dashboards = {p['key'] for p in manifest['pageSpecs'] if p['mode'] == 'mobile-dashboard'}
    if not routes <= lists or not metric_routes <= lists | dashboards:
        raise ValueError('Workbench route outside its declared business page modes')
    for key in routes | metric_routes:
        if f'aria-label="返回工作台" href="{page["key"]}.html"' not in (target / (key+'.html')).read_text():
            raise ValueError(f'Missing workbench return link: {key}')

def check(target, skill, phase):
    source = (target / 'scripts/build.mjs').is_file()
    manifest = None if source else json.loads((target / 'delivery-manifest.json').read_text())
    pages = [{'key': name, 'mode': 'mobile-' + name} for name in ('list-card','detail-edit','detail-browse','detail-flow-browse','workbench','dashboard')] if source else manifest['pageSpecs']
    if not pages or len({p['key'] for p in pages}) != len(pages):
        raise ValueError('Invalid page scope')
    if not source:
        names = [p['key'] for p in pages]
        if names != manifest['pages'] or manifest['entry'] not in names:
            raise ValueError('Manifest page scope differs from page definitions')
        if manifest.get('complete') is not True or manifest.get('platform') != 'mobile':
            raise ValueError('Incomplete mobile manifest')
        for name in manifest['files']:
            file = (target / name).resolve()
            if not file.is_relative_to(target.resolve()) or not file.is_file():
                raise ValueError(f'Missing declared file: {name}')
            if hashlib.sha256(file.read_bytes()).hexdigest() != manifest['hashes'].get(name):
                raise ValueError(f'Modified artifact: {name}')
        actual = {p.name for p in target.glob('*.html')}
        expected = {p['key']+'.html' for p in pages} | {'index.html','preview.html'}
        if manifest['shell']: expected.add('frame.html')
        if actual != expected: raise ValueError('Business pages leak outside declared scope or are missing')
    if phase == 'shell':
        if not source and not manifest['shell']:
            if (target / 'index.html').read_bytes() != (target / (manifest['entry']+'.html')).read_bytes():
                raise ValueError('Content-only entry does not match its declared page')
            return ['单页内容入口与声明范围一致，无额外壳页']
        shell = target / ('layouts/mobile-shell.html' if source else 'index.html')
        nodes = Page(shell.read_text()).nodes
        if not any(attrs.get('data-shell') == 'frame' for _,attrs in nodes): raise ValueError('Application shell missing')
        stage = next((attrs for tag,attrs in nodes if tag == 'iframe' and 'data-shell-stage' in attrs), None)
        if stage is None: raise ValueError('Shell iframe stage missing')
        if not source:
            targets = {attrs['data-tab-page'] for _,attrs in nodes if 'data-tab-page' in attrs}
            if targets != {p['key']+'.html' for p in pages} or stage.get('src') not in targets:
                raise ValueError('Shell navigation does not match reviewed pages')
        frame = (target / ('layouts/mobile-frame.html' if source else 'frame.html')).read_text()
        if 'data-frame-slot' not in frame or 'data-slot-content' not in frame: raise ValueError('Frame slots missing')
        return ['应用壳、目标页面与骨架槽位符合声明范围']
    baseline = json.loads((skill / 'references/shell-baseline.json').read_text())
    roots, variants = baseline['pages'], baseline.get('variants', {})
    result = []
    for page in pages:
        name = page['mode'].removeprefix('mobile-')
        if page['mode'] == 'mobile-workbench':
            file = target / ('workbench/index.html' if source else page['key']+'.html')
            text = file.read_text()
            check_workbench(text, Page(text).nodes, manifest, target, page)
            result.append(f'{page["key"]}: 工作台组件、资源与站内路由完整（未做浏览器验收）')
            continue
        file = target / (f'templates/{page["mode"]}/index.html' if source else page['key']+'.html')
        text = file.read_text()
        nodes = Page(text).nodes
        classes = {c for _,attrs in nodes for c in attrs.get('class','').split()}
        emitted = {attrs['data-business-behavior'] for _,attrs in nodes if 'data-business-behavior' in attrs}
        # Older manifests recorded only the mode; their hashed static page retains the explicit business binding.
        variant = page.get('variant') or (next(iter(emitted)) if len(emitted) == 1 else 'standard')
        structure = roots.get(name) if variant == 'standard' else variants.get(variant)
        if not structure or structure.get('mode',page['mode']) != page['mode'] or any(c not in classes for c in structure['required']):
            raise ValueError(f'{page["key"]}: source shell or page root missing')
        if variant != 'standard' and emitted != {variant}:
            raise ValueError(f'{page["key"]}: declared business variant differs from static page')
        if len(nodes) < 15: raise ValueError(f'{page["key"]}: missing static content')
        if 'data-dataset' in text or any(tag == 'script' and attrs.get('type') == 'application/json' for tag,attrs in nodes):
            raise ValueError('Runtime JSON renderer is not a static page')
        if re.search(r'\.tma-app\s*\{[^}]*display:\s*block',text):
            raise ValueError('Business shell overrides the original flex layout')
        if not source:
            attrs = next(attrs for tag,attrs in nodes if tag == 'body')
            if attrs.get('data-mobile-page') != page['mode']: raise ValueError('Runtime page mode mismatch')
            scripts = {attrs.get('src') for tag,attrs in nodes if tag == 'script'}
            if not {'assets/js/core/records.js','assets/js/record-actions.js'} <= scripts:
                raise ValueError('Business action runtime missing')
            if variant != 'standard' and f'assets/js/variants/{variant}.js' not in scripts:
                raise ValueError('Business variant action runtime missing')
            if page['mode'] == 'mobile-dashboard':
                if 'assets/js/components/mobile-dashboard.js' not in scripts or not any('data-metric' in attrs or 'data-chart' in attrs for _,attrs in nodes):
                    raise ValueError('Mobile dashboard requires rendered metric/chart content and drill runtime')
            if page['mode'] == 'mobile-list-card' and not any('data-record-list' in attrs for _,attrs in nodes):
                raise ValueError('Static record list missing')
            if page['mode'] == 'mobile-detail-edit' and 'assets/js/core/datetime.js' not in scripts:
                raise ValueError('DateTime behavior core missing')
            if page['mode'] == 'mobile-detail-edit':
                binding = structure.get('displayBinding', 'data-field')
                if not any(binding in attrs for _,attrs in nodes):
                    raise ValueError('Static display fields missing' if binding != 'data-field' else 'Static form fields missing')
            if page['mode'] in ('mobile-detail-browse', 'mobile-detail-flow-browse'):
                if 'assets/js/components/mobile-detail-browse.js' not in scripts:
                    raise ValueError('Browse-only detail runtime missing')
                if page['mode'] == 'mobile-detail-flow-browse' and 'assets/js/components/mobile-detail-flow-browse.js' not in scripts:
                    raise ValueError('Flow browse runtime missing')
                if any(tag in ('input', 'textarea', 'select', 'form') or 'contenteditable' in attrs for tag,attrs in nodes):
                    raise ValueError('Browse-only detail contains editable controls')
        result.append(f'{page["key"]}: 静态结构、原版壳与行为引用完整（未做浏览器验收）')
    return result


if __name__ == '__main__':
    try:
        lines = check(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
        for line in lines: print('PASS\t' + line)
    except (OSError, ValueError, KeyError, StopIteration) as error:
        print('FAIL\t' + str(error))
        sys.exit(1)
