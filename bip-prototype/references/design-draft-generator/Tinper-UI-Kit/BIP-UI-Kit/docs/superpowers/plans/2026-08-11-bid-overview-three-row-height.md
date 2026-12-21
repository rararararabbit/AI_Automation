# Bid Overview Three-Row Height Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the purchase bid approval detail page show three complete supplier rows by default in the 投标总览 table.

**Architecture:** Preserve the existing `DataTable` configuration and section allocation. Add a scoped height correction for the inner Tinper table, backed by a real-browser geometry validator at the 1280×720 acceptance viewport.

**Tech Stack:** React 18, TypeScript, TinperNextPro `DataTable`, CSS, Playwright, Vite.

## Global Constraints

- Change only the 投标总览 table height behavior.
- Keep data, columns, filters, scrolling, material detail area, approval area, and bottom actions unchanged.
- Default viewport acceptance is 1280×720 with at least three fully visible rows.
- Rows after the third remain reachable through vertical scrolling.

---

### Task 1: Add the browser geometry regression gate

**Files:**
- Create: `scripts/validate-purchase-bid-detail-height.mjs`

**Interfaces:**
- Consumes: a running BIP preview at `--base-url`, defaulting to `http://127.0.0.1:5173/?preview=design`.
- Produces: exit code 0 only when the supplier table has at least three fully visible rows and later rows remain scrollable.

- [ ] **Step 1: Write the failing browser validator**

Launch Playwright with a 1280×720 viewport, open `#purchase-bid-approval-detail-page`, and measure `.bid-detail-supplier-block .wui-table-body`. Fail unless the third row bottom is within the scroll-body bottom and `scrollHeight > clientHeight`.

- [ ] **Step 2: Run the validator and verify RED**

Run: `node scripts/validate-purchase-bid-detail-height.mjs`

Expected: exit 1 with `visibleRows` below 3; the current page exposes only about one row.

### Task 2: Correct the scoped DataTable height

**Files:**
- Modify: `src/standard-runtime.css:2356-2370`
- Test: `scripts/validate-purchase-bid-detail-height.mjs`

**Interfaces:**
- Consumes: `.bid-detail-supplier-block > .as-dataTable` and its inner `.wui-table`.
- Produces: an inner table that occupies the available DataTable wrapper height without affecting other tables.

- [ ] **Step 1: Add the minimal scoped CSS**

Add a selector under `.bid-detail-supplier-block` that sets the direct DataTable descendant `.wui-table` to `height: 100% !important`, overriding the scaled inline measurement only inside 投标总览.

- [ ] **Step 2: Rebuild and verify GREEN**

Run: `npm run build && node scripts/validate-purchase-bid-detail-height.mjs`

Expected: exit 0, at least three complete rows visible, later rows scrollable, and no console/page errors.

### Task 3: Verify and regenerate the delivery

**Files:**
- Regenerate: `outputs/purchase-bid-approval-bip-draft.html`
- Regenerate: `public/outputs/purchase-bid-approval-bip-draft.html`
- Regenerate: `dist/outputs/purchase-bid-approval-bip-draft.html`

**Interfaces:**
- Consumes: the corrected source runtime.
- Produces: a validated standalone detail-page HTML and a working live preview.

- [ ] **Step 1: Run source verification**

Run: `node --test scripts/validate-standalone-html.test.mjs && npm run typecheck && npm run build:verify`

- [ ] **Step 2: Export the standalone page**

Run: `npm run export:page -- --page-id purchase-bid-approval-detail-page --out purchase-bid-approval-bip-draft.html --title 采购定标审批`

- [ ] **Step 3: Run final browser and standalone validation**

Run the geometry validator against both the full preview and the standalone HTTP URL. Confirm the title, target mount, three-row geometry, scrolling, and zero console/page errors.

- [ ] **Step 4: Report the verified URL**

Provide the cache-busted HTTP URL; do not provide a `file://` URL.
