# Bid Package Section Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the approval judgement panel with a non-collapsible bid package information group that matches the 投标总览 group heading.

**Architecture:** Reuse the existing `SectionTitle` component and `DataForm` browse mode. Remove the obsolete Collapse, judgement actions, impact entry state, and matching CSS while preserving the section height and downstream table layout.

**Tech Stack:** React 18, TypeScript, TinperNextPro DataForm, Tinper UI, CSS, Vite.

## Global Constraints

- Replace all approval judgement content with exactly four bid package fields.
- Remove all three evidence entries and their warning copy.
- Reuse the 投标总览 heading component and style.
- Preserve the three-row default height of 投标总览 and all unrelated page regions.

---

### Task 1: Capture the failing browser content contract

**Files:**
- Test: live detail page at `#purchase-bid-approval-detail-page`

**Interfaces:**
- Consumes: rendered body text and section DOM.
- Produces: a failing assertion before implementation and a passing assertion after implementation.

- [ ] **Step 1: Assert the desired content before implementation**

In the real browser, require one `.bid-detail-package-block`, four labels (`标段包编号`, `标段包名称`, `采购方式`, `采购范围`), zero `审批判断`, and zero evidence-entry buttons.

- [ ] **Step 2: Verify RED**

Expected: failure because `.bid-detail-package-block` is absent and the old approval judgement and evidence buttons remain.

### Task 2: Replace the component and scoped styles

**Files:**
- Modify: `src/PurchaseBidApprovalDetailPage.tsx:6,134-160,288-303,328-356`
- Modify: `src/standard-runtime.css:2260-2312,2514-2516`

**Interfaces:**
- Produces: `BidPackageInfo()` rendering `SectionTitle` plus a four-column browse `DataForm`.

- [ ] **Step 1: Replace `ApprovalJudgement` with `BidPackageInfo`**

Render values `BD2026-003`, `集团第三季度采购标段包`, `公开招标`, and `电子元器件及配套服务`, with field IDs prefixed by `award-approval-package-`.

- [ ] **Step 2: Remove obsolete behavior**

Remove `Collapse` from the Tinper destructure, delete `ImpactModal`, remove `impactVisible`, and remove the obsolete modal render.

- [ ] **Step 3: Replace scoped CSS**

Create `.bid-detail-package-block` with the existing 126px section allocation and bottom divider. Add a white `.bid-detail-package-form` wrapper with browse-form padding. Remove obsolete judgement Collapse and action rules, including the short-viewport judgement override.

- [ ] **Step 4: Build and verify GREEN**

Run `npm run typecheck && npm run build`, then repeat the real-browser content assertion and verify 投标总览 still exposes exactly three complete rows by default.

### Task 3: Regenerate and verify the standalone delivery

**Files:**
- Regenerate: `outputs/purchase-bid-approval-bip-draft.html`
- Regenerate: `public/outputs/purchase-bid-approval-bip-draft.html`
- Regenerate: `dist/outputs/purchase-bid-approval-bip-draft.html`

**Interfaces:**
- Produces: validated standalone HTML with the new group and unchanged downstream tables.

- [ ] **Step 1: Run verification and export**

Run standalone tests, typecheck, build verification, and `npm run export:page -- --page-id purchase-bid-approval-detail-page --out purchase-bid-approval-bip-draft.html --title 采购定标审批`.

- [ ] **Step 2: Verify the standalone page**

Confirm the four fields, shared heading structure, removed old content and evidence buttons, three visible supplier rows, scrolling for later rows, and zero console errors.

- [ ] **Step 3: Report the cache-busted HTTP URL**

Do not provide a `file://` URL.
