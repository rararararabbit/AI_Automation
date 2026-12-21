import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("left navigation has a full-height rail while preserving original SVG dimensions", () => {
  const css = read("src/standard-runtime.css");
  const rail = css.match(/\.bip-standard-shell-left-rail\s*\{([^}]+)\}/)?.[1] || "";
  assert.match(rail, /top:\s*var\(--bip-standard-top-height\)/);
  assert.match(rail, /bottom:\s*0/);
  assert.match(rail, /overflow:\s*hidden/);
  assert.match(rail, /800px/);
  assert.match(read("src/ListTemplatePages.tsx"), /className="bip-standard-shell-left-rail"/);
  assert.match(read("src/assets/shell-left-nav.svg"), /width="96" height="848"/);
  assert.match(css, /\.bip-standard-shell-left\s*\{[^}]*top:\s*-24px;[^}]*width:\s*96px;[^}]*height:\s*848px;/);
});
