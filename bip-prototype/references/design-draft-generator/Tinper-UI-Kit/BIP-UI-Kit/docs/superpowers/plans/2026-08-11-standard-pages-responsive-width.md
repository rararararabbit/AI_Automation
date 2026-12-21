# BIP Standard Pages Responsive Width Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every page rendered through `StandardWorkbenchShell` fill the browser width without proportionally scaling BIP typography or controls.

**Architecture:** Keep the shared shell DOM contract unchanged and replace its fixed 1440px canvas behavior with a fluid stage, canvas, and frame in the shared runtime stylesheet. Add a browser validator that exercises representative shell variants at 1920px, 1440px, 1280px, and 1024px, while the existing runtime validator guards the static CSS contract.

**Tech Stack:** React 18, TypeScript, CSS, Vite 5, Node.js test runner, Playwright

## Global Constraints

- Apply the change to all pages that use `StandardWorkbenchShell`.
- Do not change business fields, business flows, information architecture, or existing page interactions.
- Do not redraw the BIP navigation assets.
- Keep text, buttons, inputs, tags, and icons at their standard size; do not solve narrow widths by scaling the page.
- At widths below 1024px, preserve structure and allow business-content scrolling; mobile reflow is out of scope.
- The procurement bid approval list/detail round trip and standalone HTML output must continue to work.
- This directory has no Git repository; use verified checkpoints instead of commit steps.

---

### Task 1: Add responsive-width regression gates

**Files:**
- Create: `scripts/validate-standard-responsive-width.mjs`
- Modify: `scripts/validate-bip-runtime.mjs:20-50`
- Modify: `package.json:6-28`

**Interfaces:**
- Consumes: `StandardWorkbenchShell` classes `.bip-standard-scale-stage`, `.bip-standard-scale-canvas`, `.bip-standard-frame`, `.bip-standard-body`, and `.bip-standard-main`.
- Produces: `npm run validate:responsive-width`, which exits `0` only when all viewport/page checks pass and prints a JSON result matrix.

- [ ] **Step 1: Replace the obsolete static scaling assertion with responsive shell assertions**

Update the `rules` array in `scripts/validate-bip-runtime.mjs` so it requires the fluid stage/canvas/frame contract:

```js
{
  name: "standard stage fills available width",
  pattern: /\.bip-standard-scale-stage\s*\{[\s\S]*?width:\s*100%;[\s\S]*?max-width:\s*none;/
},
{
  name: "standard canvas no longer proportionally scales",
  pattern: /\.bip-standard-scale-canvas\s*\{[\s\S]*?width:\s*100%;[\s\S]*?height:\s*100%;[\s\S]*?transform:\s*none;/
},
{
  name: "standard frame fills the responsive canvas",
  pattern: /\.bip-standard-frame\s*\{[\s\S]*?width:\s*100%;[\s\S]*?height:\s*100%;/
}
```

Also add an explicit error when the CSS still contains `scale(calc(100cqw / 1440px))`:

```js
if (/scale\(calc\(100cqw \/ 1440px\)\)/.test(css)) {
  errors.push("legacy proportional standard-page scaling is still present.");
}
```

- [ ] **Step 2: Run the static validator and verify it fails before implementation**

Run:

```bash
npm run validate:runtime
```

Expected: FAIL for the new fluid stage, canvas, and frame assertions, or for the legacy scaling check.

- [ ] **Step 3: Create the browser-width validator**

Create `scripts/validate-standard-responsive-width.mjs` with these page/viewport matrices:

```js
const viewports = [
  { width: 1920, height: 1000 },
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
];

const pageIds = [
  "template-standard-list",
  "template-tree-list",
  "template-left-table-right-card",
  "template-job-workbench",
  "template-master-detail-edit",
  "template-master-detail-browse",
  "template-tree-card-edit",
  "template-tree-card-browse",
  "template-flow-detail",
  "purchase-bid-approval-page",
  "purchase-bid-approval-detail-page",
  "sales-contract-receive-agreement-page",
  "unified-writeoff-workbench-page",
  "multilateral-trade-dispatch-log-page",
];
```

For every matrix entry, load `http://127.0.0.1:5173/?preview=design#<page-id>` and collect:

```js
const metrics = await page.evaluate(() => {
  const stage = document.querySelector(".bip-standard-scale-stage");
  const canvas = document.querySelector(".bip-standard-scale-canvas");
  const frame = document.querySelector(".bip-standard-frame");
  const main = document.querySelector(".bip-standard-main");
  if (!stage || !canvas || !frame || !main) return null;
  const stageRect = stage.getBoundingClientRect();
  const frameRect = frame.getBoundingClientRect();
  return {
    stageWidth: stageRect.width,
    frameWidth: frameRect.width,
    viewportWidth: document.documentElement.clientWidth,
    canvasTransform: getComputedStyle(canvas).transform,
    frameFontSize: getComputedStyle(frame).fontSize,
    mainWidth: main.getBoundingClientRect().width,
  };
});
```

Mark each entry valid only when:

```js
const valid =
  metrics !== null &&
  Math.abs(metrics.stageWidth - metrics.containerWidth) <= 1 &&
  Math.abs(metrics.frameWidth - metrics.stageWidth) <= 1 &&
  metrics.canvasTransform === "none" &&
  metrics.frameFontSize === "12px" &&
  metrics.mainWidth > 0;
```

Collect console errors and page errors, print the full JSON matrix, and exit `1` when any entry fails.

- [ ] **Step 4: Register the validator command**

Add this script to `package.json`:

```json
"validate:responsive-width": "node scripts/validate-standard-responsive-width.mjs"
```

- [ ] **Step 5: Run the browser validator and verify it fails before implementation**

With the existing Vite service running on port 5173, run:

```bash
npm run validate:responsive-width
```

Expected: FAIL because the 1920px stage remains capped at 1440px and the canvas transform is not `none`.

### Task 2: Convert the shared standard shell to fluid width

**Files:**
- Modify: `src/standard-runtime.css:1631-1702`

**Interfaces:**
- Consumes: Existing `StandardWorkbenchShell` markup without React prop or component changes.
- Produces: A `.bip-standard-scale-stage`/`.bip-standard-scale-canvas`/`.bip-standard-frame` chain that fills its containing viewport at natural UI scale.

- [ ] **Step 1: Replace the fixed stage and scaled canvas rules**

Replace the current stage/canvas rules with:

```css
.bip-standard-scale-stage {
  position: relative;
  width: 100%;
  max-width: none;
  height: 100dvh;
  min-height: 720px;
  overflow: hidden;
  background: #cfe4f8;
}

.bip-standard-scale-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  transform: none;
}
```

- [ ] **Step 2: Make the standard frame fluid without changing its internal coordinate anchors**

Change the frame width/height and explanatory comment to:

```css
.bip-standard-frame {
  /* Preserve the BIP shell anchors while allowing the business canvas to use the browser viewport. */
  --bip-standard-side-width: 48px;
  --bip-standard-top-height: 64px;
  --bip-standard-tree-width: 236px;
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  overflow: hidden;
  background: #cfe4f8;
  color: var(--bip-color-text-primary, #111827);
  font-size: 12px;
}
```

- [ ] **Step 3: Let the top navigation asset span the fluid frame**

Keep the existing transparent-padding offsets and replace its fixed width with:

```css
.bip-standard-shell-top {
  left: -15px;
  top: -13px;
  z-index: 1;
  width: calc(100% + 30px);
  height: 88px;
}
```

Do not modify `.bip-standard-shell-left`, `.bip-standard-shell-active-tab`, or the body/tree column variables.

- [ ] **Step 4: Run static and browser validators**

Run:

```bash
npm run validate:runtime
npm run validate:responsive-width
```

Expected: both commands PASS; all 56 browser matrix entries report full-width stage/frame, `transform: none`, and `fontSize: 12px`.

- [ ] **Step 5: Run compilation gates**

Run:

```bash
npm run typecheck
npm run build:verify
```

Expected: both commands exit `0` with no TypeScript or build-output validation errors.

### Task 3: Verify interactions and refresh standalone deliverables

**Files:**
- Regenerate: `outputs/purchase-bid-approval-workbench.html`
- Regenerate: `outputs/purchase-bid-approval-bip-draft.html`
- Regenerate: `public/outputs/purchase-bid-approval-workbench.html`
- Regenerate: `public/outputs/purchase-bid-approval-bip-draft.html`
- Regenerate: `dist/outputs/purchase-bid-approval-workbench.html`
- Regenerate: `dist/outputs/purchase-bid-approval-bip-draft.html`

**Interfaces:**
- Consumes: Built Vite bundle and `approvalNavigationTarget()` from `src/purchaseBidApprovalNavigation.ts`.
- Produces: Two self-contained responsive HTML files with preserved list/detail navigation.

- [ ] **Step 1: Run the existing interaction and detail-height regression tests**

Run:

```bash
node --test scripts/purchase-bid-approval-navigation.test.mjs scripts/validate-standalone-html.test.mjs
node scripts/validate-purchase-bid-detail-height.mjs
```

Expected: five Node tests pass, and the detail-height validator reports `visibleRows >= 3`, `scrollable: true`, with no console or page errors.

- [ ] **Step 2: Build and export the approval list page**

Run:

```bash
BIP_STANDALONE_BUILD=1 npm run build
node scripts/export-standalone-html.mjs --page-id purchase-bid-approval-page --out purchase-bid-approval-workbench.html --title 定标审批工作台
```

Expected: the exporter reports valid mirrored outputs in `outputs`, `public/outputs`, and `dist/outputs`.

- [ ] **Step 3: Export the approval detail page**

Run:

```bash
node scripts/export-standalone-html.mjs --page-id purchase-bid-approval-detail-page --out purchase-bid-approval-bip-draft.html --title 定标审批详情
```

Expected: the exporter reports valid mirrored outputs in all three output locations.

- [ ] **Step 4: Validate standalone files and navigation**

Run:

```bash
node scripts/validate-standalone-html.mjs --file outputs/purchase-bid-approval-workbench.html --page-id purchase-bid-approval-page
node scripts/validate-standalone-html.mjs --file outputs/purchase-bid-approval-bip-draft.html --page-id purchase-bid-approval-detail-page
node --test scripts/purchase-bid-approval-navigation.test.mjs
```

Expected: both standalone files validate and both navigation tests pass.

- [ ] **Step 5: Perform visual acceptance at all target widths**

Open the list, tree list, job workbench, procurement approval list, and procurement approval detail pages at 1920px, 1440px, 1280px, and 1024px. Confirm:

```text
- The standard frame touches the browser's right edge.
- Text and controls remain at natural BIP size.
- Top and left navigation remain aligned.
- Tree columns remain fixed while main content expands or contracts.
- Wide tables scroll inside their business area instead of shrinking the page.
- Approval list document-number clicks open the detail page.
- Detail back/close actions return to the standalone workbench list.
- No console errors or page errors are produced.
```

- [ ] **Step 6: Record the verified checkpoint**

Report the modified source files, regenerated HTML files, commands run, viewport matrix result, and any remaining visual limitations. Do not claim mobile responsiveness because widths below 1024px are outside the agreed reflow scope.

## Self-review

- Spec coverage: every confirmed requirement maps to Tasks 1-3; no requirement is deferred.
- Placeholder scan: no `TBD`, `TODO`, or undefined implementation action remains.
- Interface consistency: the test selectors match the existing shared shell class names, and the export page IDs match `src/main.tsx`.
- Scope boundary: the plan changes the shared shell CSS once and does not add business-page-specific responsive overrides.
