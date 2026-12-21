#!/usr/bin/env python3
"""Check actual delivery files, including flat business HTML and nested resources."""
from html.parser import HTMLParser
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit


def check(root):
    root = Path(root).resolve()
    failures = []
    pins_file = Path(__file__).resolve().parents[1] / 'lib' / 'dashboard-vendor-pins.json'
    pins = json.loads(pins_file.read_text(encoding='utf-8'))
    manifest_path = root / 'delivery-manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.is_file() else {}
    is_dashboard = ('StandardDashboardTinperTemplate' in manifest.get('templates', [])
                    or any(page.get('template') == 'StandardDashboardTinperTemplate'
                           for page in manifest.get('pageMap', {}).get('pages', [])))

    def ref(owner, value):
        if not value or value.startswith(('#', 'data:', 'blob:')):
            return
        url = urlsplit(value)
        if url.scheme or url.netloc:
            failures.append(f'{owner.relative_to(root)}: non-offline reference {value}')
            return
        target = (owner.parent / unquote(url.path)).resolve()
        if not target.is_relative_to(root) or not target.is_file():
            failures.append(f'{owner.relative_to(root)}: missing reference {value}')

    class References(HTMLParser):
        def handle_starttag(self, tag, attrs):
            attrs = dict(attrs)
            for name in ('href', 'src', 'poster', 'xlink:href', 'data-href', 'data-tab-page', 'data-preview-page'):
                if name in attrs:
                    ref(self.owner, attrs[name])
            if attrs.get('srcset'):
                for item in attrs['srcset'].split(','):
                    ref(self.owner, item.strip().split()[0])
            if 'style' in attrs:
                css(self.owner, attrs['style'])

    def css(owner, text):
        for match in re.finditer(r'url\(\s*[\'"]?([^\)\'"\s]+)', text):
            ref(owner, match[1])
        for match in re.finditer(r'@import\s+[\'"]([^\'"]+)', text):
            ref(owner, match[1])

    files = [p for p in root.rglob('*') if p.is_file() and p.suffix in ('.html', '.css', '.js')]
    for file in files:
        relative = file.relative_to(root).as_posix()
        if relative in pins:
            # Only these immutable distributions include dormant network code.
            if hashlib.sha256(file.read_bytes()).hexdigest() != pins[relative]:
                failures.append(f'{relative}: dashboard vendor hash mismatch')
            if not is_dashboard:
                failures.append(f'{relative}: dashboard vendor outside a dashboard delivery')
            continue
        text = file.read_text(encoding='utf-8', errors='replace')
        if file.suffix == '.html':
            parser = References(); parser.owner = file; parser.feed(text)
            for style in re.findall(r'<style[^>]*>([\s\S]*?)</style>', text, re.I):
                css(file, style)
        elif file.suffix == '.css':
            css(file, text)
        if file.suffix in ('.html', '.js'):
            if re.search(r'\bfetch\s*\(|new\s+(?:XMLHttpRequest|WebSocket)\s*\(', text):
                failures.append(f'{file.relative_to(root)}: runtime network API')
            if re.search(r'(?:\b(?:src|href)\s*=|window\.open\s*\()\s*[\'"](?:https?:)?//', text):
                failures.append(f'{file.relative_to(root)}: runtime remote URL')
    if not any(p.suffix == '.html' for p in files):
        failures.append('No HTML pages found')
    return {'status': 'FAIL' if failures else 'PASS', 'checkedFiles': len(files), 'failures': sorted(set(failures))}


if __name__ == '__main__':
    try:
        result = check(sys.argv[1])
    except (IndexError, OSError, ValueError) as error:
        result = {'status': 'FAIL', 'error': str(error)}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    sys.exit(0 if result['status'] == 'PASS' else 1)
