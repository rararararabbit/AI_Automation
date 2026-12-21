# BIP Standard Top Navigation Responsive Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the standard navigation logo and menus anchored left while pinning search, tools, and avatar to the right edge above 1470px without stretching the source SVG.

**Architecture:** Replace the single top-navigation image with a full-width wrapper containing two images that reuse the same SVG. At widths up to 1470px only the complete left image is visible; above 1470px CSS crops the left image before the utility area and reveals a separately cropped right image pinned to the frame edge.

**Tech Stack:** React 18, TypeScript, CSS, Node.js test runner, Vite 5

## Global Constraints

- Apply the rule to all pages using `StandardWorkbenchShell`.
- Reuse `shell-top-nav.svg`; do not redraw or non-uniformly stretch it.
- Do not modify the left navigation, filters, tables, fields, or business interactions.
- Keep `.bip-standard-shell-active-tab` coordinates unchanged.
- Use 1470px as the split breakpoint.
- This directory has no Git repository; use tested checkpoints instead of commit steps.

---

### Task 1: Add navigation structure and breakpoint regression tests

**Files:**
- Create: `scripts/standard-top-navigation-responsive.test.mjs`
- Modify: `package.json:6-28`

**Interfaces:**
- Consumes: `src/ListTemplatePages.tsx` and `src/standard-runtime.css` as real production sources.
- Produces: `npm run test:standard-top-navigation`, exiting `0` only when the split markup and breakpoint rules exist.

- [ ] **Step 1: Write the failing source-contract tests**

Create `scripts/standard-top-navigation-responsive.test.mjs`:

```js
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(new URL("..", import.meta.url).pathname);
const shellSource = fs.readFileSync(path.join(root, "src/ListTemplatePages.tsx"), "utf8");
const css = fs.readFileSync(path.join(root, "src/standard-runtime.css"), "utf8");

test("standard shell renders left and right navigation layers from the shared asset", () => {
  assert.match(shellSource, /className="bip-standard-shell-top"/);
  assert.match(shellSource, /className="bip-standard-shell-top-left"[\s\S]*?src=\{shellTopNav\}/);
  assert.match(shellSource, /className="bip-standard-shell-top-right"[\s\S]*?src=\{shellTopNav\}/);
});

test("right utility layer is hidden through the 1470px baseline", () => {
  assert.match(css, /\.bip-standard-shell-top-right\s*\{[\s\S]*?display:\s*none;/);
});

test("wide screens crop the left layer and pin the utility crop right", () => {
  assert.match(css, /@media \(min-width:\s*1471px\)[\s\S]*?\.bip-standard-shell-top-left\s*\{[\s\S]*?clip-path:/);
  assert.match(css, /@media \(min-width:\s*1471px\)[\s\S]*?\.bip-standard-shell-top-right\s*\{[\s\S]*?display:\s*block;[\s\S]*?right:\s*-15px;[\s\S]*?clip-path:/);
});
```

- [ ] **Step 2: Register the test command**

Add to `package.json`:

```json
"test:standard-top-navigation": "node --test scripts/standard-top-navigation-responsive.test.mjs"
```

- [ ] **Step 3: Run the test and verify RED**

Run:

```bash
npm run test:standard-top-navigation
```

Expected: all three tests fail because the shell still renders one `.bip-standard-shell-top` image and has no 1471px split rules.

### Task 2: Implement the shared split navigation shell

**Files:**
- Modify: `src/ListTemplatePages.tsx:226-234`
- Modify: `src/standard-runtime.css:1668-1700`

**Interfaces:**
- Consumes: the existing `shellTopNav` URL and `StandardWorkbenchShell` DOM contract.
- Produces: `.bip-standard-shell-top`, `.bip-standard-shell-top-left`, and `.bip-standard-shell-top-right` with one shared SVG source.

- [ ] **Step 1: Replace the single image with a full-width wrapper**

Use this markup in `StandardWorkbenchShell`:

```tsx
<div className="bip-standard-shell-top" aria-hidden="true">
  <img className="bip-standard-shell-top-left" src={shellTopNav} alt="" />
  <img className="bip-standard-shell-top-right" src={shellTopNav} alt="" />
</div>
```

- [ ] **Step 2: Define the baseline wrapper and image layers**

Replace the old `.bip-standard-shell-top` image rule with:

```css
.bip-standard-shell-top {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  z-index: 1;
  height: 64px;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  background: linear-gradient(to bottom, #eef1f7 0 40px, #f7f9fc 40px 64px);
}

.bip-standard-shell-top-left,
.bip-standard-shell-top-right {
  position: absolute;
  top: -13px;
  width: 1470px;
  height: 88px;
  max-width: none;
  display: block;
  pointer-events: none;
  user-select: none;
}

.bip-standard-shell-top-left {
  left: -15px;
}

.bip-standard-shell-top-right {
  display: none;
}
```

Keep `.bip-standard-shell-left` as the separate vertical-navigation image selector.

- [ ] **Step 3: Add the large-screen crop breakpoint**

Add:

```css
@media (min-width: 1471px) {
  .bip-standard-shell-top-left {
    clip-path: inset(0 440px 0 0);
  }

  .bip-standard-shell-top-right {
    display: block;
    right: -15px;
    clip-path: inset(0 0 35px 1030px);
  }
}
```

The 1030px boundary retains the complete left menu and tab strip, while the right crop retains the source SVG's 440px utility section and only its first navigation row.

- [ ] **Step 4: Run the focused test and verify GREEN**

Run:

```bash
npm run test:standard-top-navigation
```

Expected: three tests pass.

- [ ] **Step 5: Run static and compilation regression gates**

Run:

```bash
npm run validate:runtime
npm run typecheck
npm run build:verify
```

Expected: all commands exit `0`.

### Task 3: Re-export and visually validate responsive deliverables

**Files:**
- Regenerate: `outputs/purchase-bid-approval-workbench.html`
- Regenerate: `outputs/purchase-bid-approval-bip-draft.html`
- Regenerate mirrored files under `public/outputs/` and `dist/outputs/`

**Interfaces:**
- Consumes: the built split-navigation shell.
- Produces: updated self-contained workbench and detail HTML files.

- [ ] **Step 1: Build the standalone bundle and export both pages**

Run:

```bash
BIP_STANDALONE_BUILD=1 npm run build
node scripts/export-standalone-html.mjs --page-id purchase-bid-approval-page --out purchase-bid-approval-workbench.html --title 定标审批工作台
node scripts/export-standalone-html.mjs --page-id purchase-bid-approval-detail-page --out purchase-bid-approval-bip-draft.html --title 定标审批详情
```

Expected: both exporters report valid outputs in `outputs`, `public/outputs`, and `dist/outputs`.

- [ ] **Step 2: Validate standalone closure and list/detail navigation**

Run:

```bash
node scripts/validate-standalone-html.mjs --file outputs/purchase-bid-approval-workbench.html --page-id purchase-bid-approval-page
node scripts/validate-standalone-html.mjs --file outputs/purchase-bid-approval-bip-draft.html --page-id purchase-bid-approval-detail-page
node --test scripts/purchase-bid-approval-navigation.test.mjs scripts/validate-standalone-html.test.mjs
```

Expected: both files validate and all five Node tests pass.

- [ ] **Step 3: Run four-width browser acceptance**

At 1920px, 1440px, 1280px, and 1024px verify:

```text
- At 1920px the logo/menu crop is flush left and the search/tool/avatar crop is flush right.
- At 1440px, 1280px, and 1024px the right crop is hidden and no duplicate tools appear.
- The center and tab-row backgrounds remain continuous.
- Logo, labels, search, icons, and avatar retain their original proportions.
- The active business tab stays at the original coordinate.
- The business body width and left navigation remain unchanged.
```

- [ ] **Step 4: Verify interaction round trip and preserve the final preview**

Click the first approval number in the standalone workbench, confirm navigation to `purchase-bid-approval-bip-draft.html`, use the detail close/back control, and confirm return to `purchase-bid-approval-workbench.html`. Keep the final workbench preview open for delivery.

## Self-review

- Spec coverage: the split structure, 1470px breakpoint, no-stretch constraint, shared-shell scope, exports, and browser widths all map to explicit tasks.
- Placeholder scan: no incomplete implementation action remains.
- Type consistency: all class names are identical across markup, CSS, and tests.
- Scope boundary: no business-page-specific CSS or navigation asset redraw is introduced.
