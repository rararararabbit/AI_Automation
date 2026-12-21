#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Compatibility forwarder for the mount's own callers.

The retrieval engine and the knowledge tables it reads are no longer here: they ship inside the `design-research`
capability artefact (`packages/design-research`). This file exists only because the mount's subskills and the
skill documentation name this path, and it refuses instead of pretending - when the artefact is not there, that
is an optional capability that was not installed, which is a different fact from "searched, found nothing".
It never falls back to reading a sibling checkout of an installation, and it adds no search behaviour of its own.
"""

import json
import subprocess
import sys
from pathlib import Path


def _repository_root(start):
    for candidate in start.parents:
        if (candidate / "packages" / "core").is_dir():
            return candidate
    return None


def _engine():
    root = _repository_root(Path(__file__).resolve())
    if root is None:
        return None
    engine = root / "packages" / "design-research" / "scripts" / "search.py"
    return engine if engine.is_file() else None


def main():
    engine = _engine()
    if engine is None:
        print(json.dumps({
            "error": "CAPABILITY_NOT_INSTALLED",
            "capability": "design-research",
            "detail": "设计研究能力未安装：检索引擎与知识表随 packages/design-research 制品分发，本路径只是挂载内的兼容转发。"
                      "请安装该制品（scripts/local-install.mjs --install design-research），不要回退去读其它检出。",
            "declaredBoundary": "packages/design-research/data/data-boundary.json",
        }, ensure_ascii=False))
        return 2
    return subprocess.call([sys.executable, str(engine), *sys.argv[1:]])


if __name__ == "__main__":
    sys.exit(main())
