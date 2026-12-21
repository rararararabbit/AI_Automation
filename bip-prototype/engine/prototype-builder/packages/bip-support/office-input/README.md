# Office requirement preprocessing

UTF-8 `.html` / `.htm` inputs are **requirement documents** (`kind: html`,
`inputRole: requirement-document`). The parser reads static body text, headings
and rectangular tables. It does not open a browser, execute scripts, apply CSS,
or fetch images, frames, links or stylesheets. A visible link contributes its
text. Script, style, head, template and hidden-element contents are excluded.
Field tables under 表头字段 / 表体字段 use the existing Markdown field-table
contract. Nested, merged or uneven tables require clarification. The original
file digest and source rows remain available for review. Visual reconstruction
of a supplied page is a separate task; this input route does not clone it.

This module extracts local DOCX/XLSX files without modifying them, fetching external links, executing macros, or evaluating formulas. It does not generate business requirements or verify customer attachment correctness.

## Entry points

- CLI: node scripts/parse-requirement-input.mjs --input source.docx --input source.xlsx --out unused.json
- API: import { parseRequirementInputs } from './packages/bip-support/office-input/index.mjs'
- API options: {inputs: string[], out?: string, policy?: string, previous?: string, python?: string}. policy and previous are JSON file paths.
- Requires Python 3.7+ standard library only, matching the parser's existing future annotations and UTF-8 mode requirements.
- An explicit `python` API option takes priority over `BIP_OFFICE_PYTHON`. Each is one executable name or path, including paths with spaces; it is not a shell command. An unusable explicit setting is reported without selecting a different interpreter.
- Without an explicit setting, discovery checks `python3`, then `python`, and on Windows finally `py -3`. Each candidate gets an isolated, read-only capability check (`-I -S -B`, at most 10 seconds and 16 KiB output) before any input is parsed. Missing executables, Store placeholders, non-Python commands and unsupported versions are skipped.
- The selected interpreter runs the parser once. Structured input errors and parser process errors are preserved without trying another interpreter. UTF-8 transport and original byte hashes remain unchanged.
- Child environments disable automatic runtime installation for the old Windows launcher and the Python install manager. The parent environment and system PATH are not changed. If no candidate works, the error gives the configuration action and a read-only PowerShell or POSIX check.
- Launcher installation controls follow the [Python Windows documentation](https://docs.python.org/3.14/using/windows.html#configuration) and [legacy launcher behavior](https://docs.python.org/3.14/using/windows.html#install-on-demand).
- Output uses exclusive creation. Existing output files and source files are never replaced.
- CLI exits 2 for a structured ERROR result. NEEDS_REVIEW exits 0, so consumers MUST inspect status, issues, and pending conflicts before materialization.
- The pure text caller path can remain unchanged. Calling this parser with a single UTF-8 text file preserves its decoded text and creates no inferred fields.

## Schema version 1

documents contains original path/name, inputId, documentSha256/version, parserVersion, normalizedTextSha256, extractions, tables, sourceMap and issues.
normalizedText is Unicode text with original field labels. sourceMap gives JavaScript UTF-16 offsets (start inclusive/end exclusive) into that text, with source and evidenceId. Multiple inputs use stable SHA ordering, not invocation order.
fields and metrics carry id/name/order/scope, properties, sourceQuote, source, and all sources. A field scope is {object,section,table}. Default header and detail sections map to header and lines; named detail tables remain isolated.
runtimeKey matches M1's field_h_/field_d_ SHA construction for default header/detail collections. Named collections have a separate key namespace.

Each property is:
  {status:'confirmed'|'pending', value, alternatives:[{value,sources}], sources, decision}
Each property evidence item is:
  {source, evidenceId, quote, raw, valueStatus}
source always includes kind, documentSha256, inputId, path and cellSha256:
- docx: part and paragraph, or part/table/row/cell; all physical indices are 1-based.
- xlsx: part/sheet/address.
- text: start/end using JavaScript UTF-16 offsets.
DOCX gridSpan/logicalColumn/verticalMerge/mergeAnchor are on the extraction, so physical cell 2 can correctly correspond to logical column 3.

Explicit field-definition column names are recognized, including 字段名/规则/必填/选择方式/单位/精度. Single/multiple selection becomes single/multiple. Unrecognized nonblank columns remain located review issues. Field names and order are preserved; controls, approval flows, extra pages, business options, and default values are never invented.

metrics use the same property model, recognizing explicit 指标名 and basis/formula/aggregation/field/unit/population. Conflicting tax bases remain pending on the affected property; unrelated metrics continue.
facts are classified only from explicitly named fact/data/records sheets. Each value preserves raw/value/display/numberFormat/formula/valueStatus/source. By default dataMode is unconfirmed and reconciliationEligible is false.
Extraction is not an arithmetic reconciliation. boundary.reconciliationVerified stays false.

## Policy

Optional policy JSON:
{
  "inputs": {
    "/absolute/source.xlsx": {
      "object": "solar-cost",
      "scope": {"section": "detail", "table": "expenseLines"},
      "includeHidden": false,
      "dataMode": "unconfirmed"
    }
  },
  "priority": ["preferred-original-document-sha256", "next-original-document-sha256"],
  "decisions": [
    {
      "entityId": "field_id_from_first_parse",
      "property": "selectionMode",
      "value": "single",
      "reason": "Explicit user correction",
      "source": {"kind": "text", "quote": "Original correction sentence"}
    }
  ]
}
inputs can be keyed by original SHA instead of absolute path. dataMode may be demo/real/unconfirmed; real also requires dataModeReason. Declaring real does not establish customer-file audit or reconciliation success.
A priority is explicit and limited to property alternatives from those SHA identities. Ties remain pending. Corrections require a reason and source; conflicting corrections remain pending. Both original alternatives remain available after a decision.
Same-name header, default detail, named detail, business object and explicit unit identities remain separate.

## Coverage and boundaries

- DOCX: top-level body paragraphs/simple tables, physical cells, gridSpan and vertical merge anchors. Continuations never redeclare fields. Nested tables, headers/footers, comments/footnotes/endnotes, drawings, revision markup and unsupported blocks are located issues.
- XLSX: stored lexeme, typed value, display when supported, number format/style, date1900/date1904, formulas plus caches, missing/blank/empty-string/zero distinctions, merged ranges/anchors, hidden sheet/row/column flags.
- Hidden ranges default to pending selection; raw extraction remains in the manifest. Missing formula caches remain unknown. Formula execution and external resolution never occur.
- Display supports General/text, fixed decimals, grouped decimals, percentages, leading-zero integer formats and listed common date/time formats. Unsupported formats have display=null and a located issue; they are not guessed.
- Excel serial 60 is reported as its compatibility date 1900-02-29 with an informational issue.
- DOC/XLS/XLSB/XLSM/PDF, wrong binary extensions, encrypted ZIPs and XML entities are rejected. ZIP input is never decoded as UTF-8.
- Bounds: 32 MiB input, 64 MiB expanded archive, 16 MiB per part, 10,000 entries, 200,000 extracted cells/paragraphs. File paths are never extracted from ZIP entries.

## Invalidation and review

--previous previous.json computes changedLocations and affectedProperties using location plus cell content hash. A document SHA changes when its bytes change; unaffected cell hashes allow only affected properties to be invalidated.
A changed B4 selection rule invalidates that selection property without invalidating all other fields merely because the enclosing ZIP hash changed.
Consumers should keep the full parsed manifest, propagate source and sourceQuote to runtime fields, and retain all property sources and decisions in delivery evidence. NEEDS_REVIEW/ERROR is not an accepted business result.

## Verification

python3 tests/office-input.test.py --qa /absolute/new-qa-directory
The independent fixture builder is tests/fixtures/office-input/fixtures.py. Results bind parser/test/fixture-builder hashes and preserve generated fixtures and parsed JSON.
These are controlled engineering tests. Independent acceptance in native hosts, customer attachment auditing, Office client rendering, and business reconciliation are separate checks.
