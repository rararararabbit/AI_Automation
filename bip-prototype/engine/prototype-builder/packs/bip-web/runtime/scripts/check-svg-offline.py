#!/usr/bin/env python3
"""Check SVG declarations and resource references without fetching external data."""
import json
import pathlib
import re
import sys
import urllib.parse
import xml.parsers.expat

class UnsafeSVG(Exception):
    pass

URL_PATTERN = re.compile(r'url\s*\(([^)]*)\)', re.I)

def check(root, non_self_contained=None):
    root = pathlib.Path(root).resolve()
    results = []
    for file in sorted(root.rglob('*')):
        if file.is_symlink():
            results.append({'file': str(file.relative_to(root)), 'error': 'symlink is not allowed in offline delivery'})
            continue
        if not file.is_file() or file.suffix.lower() != '.svg':
            continue
        if not file.resolve().is_relative_to(root):
            results.append({'file': str(file.relative_to(root)), 'error': 'SVG escaping file'})
            continue
        parser = xml.parsers.expat.ParserCreate(namespace_separator=" ")
        style_depth = 0
        css_chunks = []
        def fail(reason):
            raise UnsafeSVG(reason)
        def resource(value):
            value = value.strip().strip('"\'').strip()
            for _ in range(3):
                decoded = urllib.parse.unquote(value)
                if decoded == value:
                    break
                value = decoded
            if not value or value.startswith('#'):
                return
            if non_self_contained is not None:
                non_self_contained.add(str(file.relative_to(root)))
            parsed = urllib.parse.urlsplit(value)
            if parsed.scheme or parsed.netloc or value.startswith(('/', '\\')):
                fail('external or absolute SVG resource')
            resolved = (file.parent / parsed.path).resolve()
            if not resolved.is_relative_to(root) or not resolved.is_file():
                fail('missing or escaping SVG resource')
        def css(value):
            if '\\' in value or re.search(r'@import\b', value, re.I):
                fail('SVG CSS import or escape')
            for match in URL_PATTERN.finditer(value):
                resource(match.group(1))
        def start(name, attrs):
            nonlocal style_depth
            tag = name.lower().rsplit(' ', 1)[-1].split(':')[-1]
            if tag in ('script','foreignobject','iframe','object','embed','audio','video','animate','animatemotion','animatetransform','set','discard'):
                fail('active SVG element is not allowed')
            if tag == 'style':
                style_depth += 1
            for key, value in attrs.items():
                lower = key.lower()
                local = lower.rsplit(' ', 1)[-1].split(':')[-1]
                if local.startswith('on'):
                    fail('SVG event handler is not allowed')
                if local == 'base':
                    fail('SVG base URI is not allowed')
                if local in ('href', 'src'):
                    resource(value)
                # Labels and accessibility metadata are inert text, not fetches.
                if local.startswith('aria-') or (local.startswith('data-') and local not in ('data-src','data-href')):
                    continue
                if local == 'requiredfeatures' and value == 'http://www.w3.org/TR/SVG11/feature#Extensibility':
                    continue
                if re.match(r'^\s*(?:https?:|//)', value, re.I):
                    fail('external SVG attribute')
                if local == 'color-profile' and not re.fullmatch(r'(?:auto|sRGB|#[A-Za-z_][\w:.-]*)', value.strip(), re.I):
                    fail('external SVG color profile')
                if '\\' in value:
                    fail('escaped SVG attribute')
                if local == 'style' or URL_PATTERN.search(value):
                    css(value)
        def end(name):
            nonlocal style_depth
            if name.lower().rsplit(' ', 1)[-1].split(':')[-1] == 'style':
                style_depth -= 1
        def text(value):
            if style_depth:
                css_chunks.append(value)
        parser.StartDoctypeDeclHandler = lambda *args: fail('SVG DOCTYPE is not allowed (external or internal)')
        parser.ExternalEntityRefHandler = lambda *args: 0
        parser.StartElementHandler = start
        parser.EndElementHandler = end
        parser.CharacterDataHandler = text
        try:
            with file.open('rb') as stream:
                while chunk := stream.read(65536):
                    parser.Parse(chunk, False)
                parser.Parse(b'', True)
            css(''.join(css_chunks))
        except UnsafeSVG as exc:
            results.append({'file': str(file.relative_to(root)), 'error': str(exc)})
        except (OSError, xml.parsers.expat.ExpatError, ValueError) as exc:
            results.append({'file': str(file.relative_to(root)), 'error': 'SVG cannot be safely checked: '+str(exc)})
    return results

if __name__ == '__main__':
    if len(sys.argv) not in (2, 3) or len(sys.argv) == 3 and sys.argv[2] != '--image-index' or not pathlib.Path(sys.argv[1]).is_dir():
        print('usage: check-svg-offline.py <directory> [--image-index]', file=sys.stderr)
        sys.exit(2)
    non_self_contained = set() if len(sys.argv) == 3 else None
    errors = check(sys.argv[1], non_self_contained)
    result = {'status': 'FAIL' if errors else 'PASS', 'violations': errors}
    if non_self_contained is not None:
        result['nonSelfContainedSvg'] = sorted(non_self_contained)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    sys.exit(1 if errors else 0)
