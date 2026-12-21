#!/usr/bin/env python3
"""核对 PC 交付清单、实际文件集合与内容哈希。"""
import hashlib
import json
from pathlib import Path
import sys


def validate(directory):
    root = Path(directory)
    if not root.is_dir() or root.is_symlink():
        raise ValueError('交付目录必须是真实目录')
    manifest = json.loads((root / 'delivery-manifest.json').read_text())
    if manifest.get('platform') != 'pc' or not isinstance(manifest.get('files'), list) or not isinstance(manifest.get('hashes'), dict):
        raise ValueError('缺少有效的 PC manifest')
    declared = manifest['files']
    if len(declared) != len(set(declared)):
        raise ValueError('manifest 存在重复文件')
    for name in declared:
        if not isinstance(name, str) or Path(name).is_absolute() or '..' in name.replace('\\', '/').split('/'):
            raise ValueError('manifest 存在无效路径')
    actual = []
    for file in root.rglob('*'):
        if file.is_symlink():
            raise ValueError('交付目录存在符号链接：' + str(file.relative_to(root)))
        if file.is_file():
            actual.append(file.relative_to(root).as_posix())
    expected = set(declared) | {'delivery-manifest.json'}
    if set(actual) != expected:
        raise ValueError('未登记文件：' + str(sorted(set(actual) - expected)) + '；缺失文件：' + str(sorted(expected - set(actual))))
    for name in declared:
        if hashlib.sha256((root / name).read_bytes()).hexdigest() != manifest['hashes'].get(name):
            raise ValueError('文件哈希不一致：' + name)
    return len(declared)


if __name__ == '__main__':
    try:
        print('PC manifest 完整：' + str(validate(sys.argv[1])) + ' 项')
    except (ValueError, OSError, KeyError, IndexError, TypeError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
