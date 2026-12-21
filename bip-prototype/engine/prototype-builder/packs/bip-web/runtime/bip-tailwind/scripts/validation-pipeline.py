#!/usr/bin/env python3
"""Validate previously captured evidence; never infer PASS from an output directory."""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
from parity import validate_report


def main():
    parser = argparse.ArgumentParser(description='严格像素与覆盖验收：读取已采集证据')
    parser.add_argument('--manifest', required=True, type=Path)
    parser.add_argument('--results', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    try:
        manifest = json.loads(args.manifest.read_text())
        report = json.loads(args.results.read_text())
        for entry in report.get('results', []):
            for key in ('reference', 'candidate', 'difference', 'referenceRepeat', 'behaviorLog', 'environmentFile'):
                if entry.get(key):
                    entry[key] = str((args.results.parent / entry[key]).resolve())
        result = validate_report(manifest, report)
    except (OSError, ValueError, KeyError, ImportError) as error:
        result = {'status': 'FAIL', 'error': str(error)}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['status'] == 'PASS' else 1


if __name__ == '__main__':
    sys.exit(main())
