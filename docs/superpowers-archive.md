# Archived specs and one-off QA (consolidated)

> Keeper sync: 2026-12-13 | Supersedes deleted `docs/superpowers/**` and `docs/browser-inspection-follow-up.md`

Long-form plan text lives in **git history** before this consolidation. For current behavior use `docs/memory.md`, `docs/changelog.md`, and shipped code under `src/`.

Active spec/plan workflow: `docs/SOP.md` (TDD). New dated specs are **not** stored here; use GitHub Issues or ephemeral branches.

---

## Browser manual QA (2026-10-22)

One-off dev-server pass across `/th/home`, schedule, bean orders, inventory (incl. count/accuracy/branch-withdraw), dashboard, settings, maintenance.

**Fixes shipped:**

1. Settings: stable `getServerSnapshot` for external store (no React warning).
2. Inventory accuracy: single `<title>` child.
3. Bean order detail: dedupe trailing province/postal in address line.
4. Bean order edit: hide form until order id + data ready; block premature submit.

No open follow-ups from that pass.

---

## 2026-08-31 Secretary work sessions (design)

**Problem:** Duplicate secretary guidance steps for two schedule alerts that share one `/schedule` visit.

**Decision:** Option A: keep separate board cards; group **guidance** by work session in `src/lib/secretary/task-work-sessions.ts`.

**Shipped evidence:** `task-work-sessions.ts`, secretary guidance tests under `src/test/secretary-*.test.ts`.

**Out of scope (still):** merge cards on board UI; auto-complete sibling session tasks.

---

## 2026-09-18 Home ops roster (design + plan)

**Problem:** Home did not surface who is off/leave today or understaffed banner; secretary tasks only flag **future** schedule risks.

**Decision:** Extend member panel with duty summary, leave list, understaffed banner; mobile one-line summary in `HomeClient` when not desktop split.

**Shipped evidence:**

- `src/lib/schedule/home-day-roster.ts`
- `src/lib/schedule/load-home-member-panel-server.ts`, `home-member-panel.ts`
- `HomeShiftStatusSection.tsx`, `HomeClient.tsx`
- `src/test/home-day-roster.test.ts`

---

## 2026-09-19 Internal app screenshots (design + plan)

**Problem:** Repeatable internal presentation PNGs for all modules (not store listings).

**Decision:** Playwright capture under `scripts/screenshots/`, manifest `docs/marketing/screenshots/manifest.json`, staff alias redaction, mobile framed + desktop raw; EN light theme.

**Shipped evidence:**

- `scripts/screenshots/capture.mjs`, compose tooling, `staff-alias.json`
- `docs/marketing/screenshots/README.md`
- npm scripts in `package.json` (screenshot-related)

**Constraints retained:** no PIN in git; no Supabase mutations from capture; `bb-theme` light for shots.

---

## Former `docs/superpowers/` policy (retired)

- Dated specs/plans lived under `specs/` and `plans/` only while active.
- Completed work was deleted after merge; July 2026 batch removed per `docs/changelog.md`.
- September 2026 artifacts consolidated into this file; folder removed 2026-12-13.