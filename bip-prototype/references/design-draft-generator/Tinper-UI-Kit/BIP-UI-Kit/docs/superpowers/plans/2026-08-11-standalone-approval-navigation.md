# Standalone Approval Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add working two-way navigation between the standalone approval workbench and standalone approval detail HTML files.

**Architecture:** Centralize route calculation and navigation in a small TypeScript module. Source preview keeps hash-only routing; standalone pages use relative sibling HTML paths detected through `body[data-standalone="true"]`.

**Tech Stack:** TypeScript, React 18, Vite, Node test runner, browser runtime.

## Global Constraints

- Keep list and detail as two independent HTML files in the same directory.
- Navigate in the current window.
- Preserve source-preview Hash routing.
- Do not change page content, styles, filters, tables, or dialogs.

---

### Task 1: Define and test the navigation contract

**Files:**
- Create: `src/purchaseBidApprovalNavigation.ts`
- Create: `scripts/purchase-bid-approval-navigation.test.mjs`

**Interfaces:**
- `approvalNavigationTarget(page, standalone): string`
- `navigateToApprovalPage(page): void`
- `page` is `"workbench" | "detail"`.

- [ ] **Step 1: Write failing unit tests**

Assert four literal targets: source workbench `#purchase-bid-approval-page`, source detail `#purchase-bid-approval-detail-page`, standalone workbench `./purchase-bid-approval-workbench.html#purchase-bid-approval-page`, and standalone detail `./purchase-bid-approval-bip-draft.html#purchase-bid-approval-detail-page`.

- [ ] **Step 2: Run tests and verify RED**

Run `node --test scripts/purchase-bid-approval-navigation.test.mjs` and confirm failure because the navigation module is absent.

- [ ] **Step 3: Implement the minimal navigation module**

Return the four exact targets. `navigateToApprovalPage` detects standalone mode, uses `window.location.assign(target)` for sibling HTML navigation, and uses `window.location.hash = target.slice(1)` for source preview navigation.

- [ ] **Step 4: Run tests and verify GREEN**

Run the navigation tests and confirm all four target cases pass.

### Task 2: Wire list and detail actions

**Files:**
- Modify: `src/PurchaseBidApprovalPage.tsx:389-392`
- Modify: `src/PurchaseBidApprovalDetailPage.tsx:117,297`

**Interfaces:**
- Consumes: `navigateToApprovalPage("detail")` from list rows.
- Consumes: `navigateToApprovalPage("workbench")` from detail back and close actions.

- [ ] **Step 1: Replace direct Hash mutations**

Import the shared navigation function in both page modules and replace all three direct Hash assignments.

- [ ] **Step 2: Verify source build**

Run navigation tests, typecheck, and production build.

### Task 3: Re-export and verify the full round trip

**Files:**
- Regenerate: `outputs/purchase-bid-approval-workbench.html`
- Regenerate: `outputs/purchase-bid-approval-bip-draft.html`
- Regenerate matching `public/outputs` and `dist/outputs` files.

**Interfaces:**
- Produces: two standalone sibling files with current-window round-trip navigation.

- [ ] **Step 1: Build one-file runtime and export both pages**

Run the standalone build once, then export workbench and detail without cleaning the sibling output.

- [ ] **Step 2: Validate both HTML files**

Run standalone validation for both page IDs.

- [ ] **Step 3: Verify real-browser navigation**

Open the standalone workbench, click the first bill number, confirm the standalone detail title and mount, click the detail back button, and confirm the standalone workbench title and mount. Confirm zero console errors for both URLs.

- [ ] **Step 4: Report the cache-busted workbench URL**

Do not provide a `file://` URL.
