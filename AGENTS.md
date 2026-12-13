<!-- markdownlint-disable MD025 -->
# Agent Rules BLACKANDBREW ERP

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:project-structure-standard -->

## PROJECT STRUCTURE (Next.js colocation)

This is a **Next.js App Router** ERP not a Vite/CRA SPA. Do **not** introduce top-level `features/` or `services/` folders or mass-move legacy files to match generic React tutorials. Map domain modules to `app/`, `lib/`, and `app/actions/` instead.

**Skill:** `.agents/skills/next-best-practices/SKILL.md` file conventions, RSC boundaries, private folders.

### Folder roles

| Concern | Location | Examples |
| ------- | -------- | -------- |
| Routes & page shells | `src/app/[locale]/<feature>/` | `inventory/page.tsx`, `schedule/ScheduleClient.tsx` |
| Feature-only UI (new code) | `src/app/[locale]/<feature>/_components/` | Private folder not a URL segment |
| Shared UI (2+ features) | `src/components/` | `components/ui/`, `components/sidebar/`, `components/auth/` |
| Domain logic (no UI) | `src/lib/` or `src/lib/<domain>/` | `lib/schedule/`, `lib/inventory-stock.ts`, `lib/shift-colors.ts` |
| Server mutations | `src/app/actions/<domain>-actions.ts` | `inventory-actions.ts`, `shift-actions.ts` |
| HTTP API | `src/app/api/` | `api/daily-report/route.ts`, `api/insight-alerts/route.ts` |
| Cross-feature hooks | `src/hooks/` | `useScheduleUndo.ts`, `use-inventory-notifications.ts` |
| Feature-scoped React context | `src/contexts/` | `InventoryRealtimeContext.tsx` |
| Shared types | `src/types/` | `types/index.ts` |
| Tests | `src/test/` | `<name>.test.ts`, `<name>.test.tsx` |

### Separation of concerns

- **UI** (`*Client.tsx`, components) render, local state, optimistic updates, event handlers. Prefer Server Actions for mutations; avoid direct Supabase writes from client when an action already exists.
- **Domain logic** (`lib/`) pure helpers, formatting, validation, query builders, undo/sync helpers. No React hooks unless the module is explicitly client-only.
- **Data layer** Server Actions + `lib/supabase-server.ts` on the server; `lib/supabase.ts` + session helpers on the client. Auth checks live **inside** each Server Action (see next-best-practices).
- **Do not** duplicate the same mutation in both a client component and a Server Action.

### Colocation rules (new code)

1. **Default:** colocate with the route `page.tsx`, `*Client.tsx`, `loading.tsx`, feature-only components under `_components/`.
2. **Promote to shared** only when used by **two or more** features (e.g. `ClickableDatePicker` → `components/ui/`).
3. **No drive-by moves** never rename/move unrelated files while fixing a bug or adding a feature.

### Server vs client boundary

- Keep **`'use client'`** as low in the tree as possible spreadsheet grids, FABs, undo, realtime, DnD.
- Server Components / `page.tsx` initial fetch, metadata, pass serializable props only (minimize RSC payload).
- Route-specific types colocate as `types.ts` next to the feature (e.g. `dashboard/types.ts`, `inventory/types.ts`).

### Feature examples in this repo

```text
home/       → app/[locale]/page.tsx (re-export)
              app/[locale]/home/page.tsx, HomeClient.tsx
              app/[locale]/home/_components/* (task board, overlays)
              app/actions/home-actions.ts
              lib/secretary/*

inventory/  → app/[locale]/inventory/InventoryClient.tsx
              app/[locale]/inventory/_components/* (FAB, modals, quick action bar)
              app/actions/inventory-actions.ts
              lib/inventory-*.ts, contexts/InventoryRealtimeContext.tsx

dashboard/  → app/[locale]/dashboard/page.tsx
              app/[locale]/dashboard/_components/* (LiveShiftList, MonthlyRoster, …)

schedule/   → app/[locale]/schedule/ScheduleClient.tsx
              app/[locale]/schedule/_components/* (ShiftSettingsModal, ScheduleToolbar)
              app/actions/shift-actions.ts
              lib/schedule/*, hooks/useScheduleUndo.ts

settings/   → app/[locale]/settings/page.tsx
              app/[locale]/settings/_components/*

sales/      → (removed retired Sales Report module)
```

### Agent checklist (structure)

- [ ] New file placed in the closest matching row in the folder table above
- [ ] Mutations go through `app/actions/`, not ad-hoc client Supabase updates
- [ ] No new top-level `features/` or `services/` directories
- [ ] No mass file moves without explicit user request

<!-- END:project-structure-standard -->

<!-- BEGIN:modern-web-baseline-standard -->

## FRONTEND & MOBILE UI UNIFIED STANDARD

**This project's Baseline target is Baseline Widely available.**

Use interoperable web platform features that major browsers have supported for at least ~30 months. Prioritize maximum stability for staff on phones and tablets across mixed device generations. Do not ship Baseline Newly or Limited features as the only code path without a documented fallback or progressive enhancement.

**Authoritative skill:** `.cursor/skills/chrome-modern-web-guidance/SKILL.md` read before any HTML/CSS/clientside JS UI work. For non-trivial features, retrieve full guides:

```text
npx -y modern-web-guidance@latest search "<use case>" --skill-version 2026_09_04-7de96777
npx -y modern-web-guidance@latest retrieve "<guide-id>"
```

Sources: [Modern Web Guidance](https://developer.chrome.com/docs/modern-web-guidance) · [Chrome 149 release notes](https://developer.chrome.com/release-notes/149)

### Rule priority (when guidance conflicts)

Apply in order higher wins:

1. **ERP domain rules** spreadsheet grids, pastel shift colors, Supabase sync, numeric/undo rules, data symmetry (sections in this file).
1b. **Nielsen usability heuristics** (`nielsen-usability-heuristics-standard` below) project-wide UX baseline for every UI surface. Yields to ERP domain rules when they conflict (e.g. spreadsheet inline cells, notification panel view-only).
2. **chrome-modern-web-guidance** `.cursor/skills/chrome-modern-web-guidance/SKILL.md` + **modern-web-guidance** (`npx modern-web-guidance search/retrieve`) for Baseline Widely available, native overlays, mobile layout.
3. **React & Next.js skills** `next-best-practices`, `vercel-react-best-practices`, `shadcn`, `webapp-testing` in `.agents/skills/` for App Router conventions, performance, components, and testing **never** override ERP spreadsheet/pastel rules or Supabase sync freshness.
4. **Design review skills** `web-design-guidelines`, `impeccable` (`critique` only), then `ui-ux-pro-max` review/checklist via `ui-ux-pro-max-erp` overlay; must stay minimalist + time-based pastel. Do not use impeccable `bolder` / `delight` / `overdrive` when they conflict with ERP tone.
5. **Hallmark (supplementary)** `.cursor/skills/hallmark-erp/SKILL.md` + `.agents/skills/hallmark/` **`hallmark audit` and `hallmark study` only** on this repo. Never use Hallmark default build or `redesign` on core ERP routes (inventory, schedule, dashboard, settings). Hallmark catches generic AI-slop; it does not replace pastel/spreadsheet/token rules.

When React, Next.js, or design skills suggest modals for grid edits, aggressive caching of live ERP data, decorative UI, luxury/bold aesthetics, or non-pastel surfaces, **reject** and follow ERP + chrome-modern-web-guidance instead.

### Modern platform (no deprecated code)

- Prefer native HTML/CSS/JS over libraries that duplicate browser behavior (custom modals, tooltip plugins, JS accordions).
- Overlays: `<dialog>` + `.showModal()` for modals; `popover` for menus/tooltips; `<details>` for inline disclosure see skill for matrix.
- Layout: **container queries** for components; viewport `@media` for page-level only; mobile sheets use `svh` / `dvw`, not bare `100vh`.
- Forms: `:user-invalid` / `:user-valid` after interaction; sync `aria-invalid`; correct `autocomplete` tokens not `:invalid` on first paint.
- Viewport: `<meta name="viewport" content="width=device-width, initial-scale=1.0">` **never** disable zoom (`user-scalable=no`).
- Respect `prefers-reduced-motion`, `prefers-color-scheme`, `prefers-contrast`.
- Performance: explicit `width`/`height` on images; `fetchpriority="high"` on LCP only; break up long tasks for INP; `loading="lazy"` off-screen only.

### Theme, pastel & visual identity (with dark mode)

- **Theme provider:** `next-themes` `storageKey="bb-theme"`, `attribute="class"`, `defaultTheme="system"` (`/[locale]/settings`).
- **Non-pastel surfaces:** CSS tokens only `bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`. Never `bg-white`, `bg-[#fdfcf0]`, or `text-black` on standard surfaces.
- **Pastel shift/time cards:** time-based pastel hex only (e.g. 6:30 = light green). Always append `bb-pastel-surface` / `PASTEL_SURFACE` (`shift-colors.ts`) so text/icons stay **black** on pastel in both themes.
- **Headings on pastel:** pastel containers need `.bb-pastel-surface` global `h1–h6` uses `var(--foreground)` (white in dark mode).
- **Icons on dark headers:** `dark:invert` for dark SVGs (e.g. AI chat logo).
- **UI tone:** Minimalist, outcome-first, data symmetry (see UI/UX PRO MAX below).

### Touch, mobile & clickable inputs

- **Full hitbox:** date pickers and touch-critical inputs entire container opens the control, not just the icon. Shared component or Tailwind utility pattern.
- **Safe areas:** `env(safe-area-inset-*)` on fixed FABs, bottom bars, notches.
- **Navigation drawer / mobile menu:** follow `navigation-drawer` pattern in chrome-modern-web-guidance skill (`popover="manual"`, scroll-snap, `inert` on background).
- **Semantic HTML + keyboard:** landmarks, skip link, `inert` when overlays open Baseline Widely available patterns only.

### Spreadsheet-style grids (inventory & editable tables)

- Native `<input>` in `<td>` no modals or Edit buttons for simple cell edits.
- `onChange` for instant UI; `onBlur` / `Enter` for Supabase `.update()`.
- No action/delete columns unless explicitly requested maximize horizontal space on mobile.
- Numeric rules: sanitize empty → `0` for DB; display `0` as `""` in UI; undo capture on focus (see Error Handling).

### Frontend pre-ship checklist

- [ ] Baseline Widely available verified; fallbacks if using newer APIs
- [ ] Theme tokens on surfaces; `bb-pastel-surface` on pastel cards
- [ ] Clickable full-width hitboxes on date/touch inputs
- [ ] Spreadsheet mode: inline inputs, auto-save, no unnecessary modals
- [ ] Mobile: viewport meta, touch targets, safe-area on fixed UI
- [ ] No deprecated patterns from chrome-modern-web-guidance skill table
- [ ] **N1 Visibility:** async/mutation feedback visible (loading, optimistic, toast/alert, disabled submit)
- [ ] **N2 Real world:** Thai / shop language; no RPC/column/Supabase jargon in UI
- [ ] **N3 Control:** Cancel / Escape / undo where editable; no trapped overlays
- [ ] **N4 Consistency:** same tokens, confirm/cancel patterns, motion presets
- [ ] **N5 Prevention:** confirm destructive; numeric sanitize; constrained inputs
- [ ] **N6 Recognition:** labels, icons, tooltips; static row `#` where grids reorder
- [ ] **N7 Efficiency:** Enter/keyboard/touch accelerators without blocking novices
- [ ] **N8 Minimal:** no decorative chrome; outcome-first density
- [ ] **N9 Errors:** user-facing copy + next step; details only in `console.error`
- [ ] **N10 Help:** HintTooltip / short steps for non-obvious flows

<!-- END:modern-web-baseline-standard -->

<!-- BEGIN:nielsen-usability-heuristics-standard -->

## NIELSEN 10 USABILITY HEURISTICS (IRON RULE)

Jakob Nielsen’s 10 Usability Heuristics are the **project-wide UX/UI baseline** for every existing and future surface. Source of truth for agents: this block. Human summary: `docs/rules.md` (Usability). Audit backlog: `docs/usability-heuristics-audit.md`.

Impeccable `critique` may score these 0–4; that review **does not replace** this MUST list during implement.

### MUST per heuristic

| # | Heuristic | ERP MUST |
| - | --------- | -------- |
| 1 | Visibility of system status | Every mutation/async path shows timely feedback: optimistic UI, route `loading.tsx`, toast/`FloatingAlert`, active nav, or inline save state. Disable or busy-state submit controls while in flight. |
| 2 | Match between system and real world | UI copy in Thai / shop terms from `docs/context.md`. Display times in GMT+7 (Bangkok). Never show RPC names, DB columns, or raw Supabase messages to users. |
| 3 | User control and freedom | Cancel on `<dialog>`; Escape/backdrop exit; undo/redo on inventory/schedule grids per error-handling standard. Clear way out of multi-step flows. |
| 4 | Consistency and standards | Theme tokens, `rounded-3xl`, shared motion presets, same confirm/cancel button patterns across features (`docs/rules.md`, `docs/design.md`). |
| 5 | Error prevention | Confirm before destructive actions; constrain inputs (date pickers, selects); sanitize empty → `0` for NUMERIC; prefer preventing invalid states over post-error recovery. |
| 6 | Recognition rather than recall | Visible labels/icons; static row `#` on sortable tables; `HintTooltip` on FAB/toolbar icons; do not force users to remember values across pages. |
| 7 | Flexibility and efficiency of use | Spreadsheet Enter → next row; full-width date/touch hitboxes; keyboard + touch. Accelerators (shortcuts) may be added for experts without breaking novice paths. |
| 8 | Aesthetic and minimalist design | Outcome-first, minimalist ERP. Reject decorative SaaS/marketing chrome (Hallmark redesign, ui-ux-pro-max style/color domains). |
| 9 | Help users recognize, diagnose, and recover from errors | User-facing errors: plain language + what to do next. Use `toUserFacingError` / `logSupabaseError` (`src/lib/user-facing-error.ts`). Log technical detail with `console.error` only. |
| 10 | Help and documentation | Non-obvious controls: `HintTooltip`. Glossary: `docs/context.md`. Complex multi-step: short numbered steps inside the dialog/help copy. No full help-center required. |

### Exceptions (ERP overrides heuristic defaults)

- **Notification in-app panel:** view-only inbox; no row navigation or deep links (`notification-panel-view-only-standard`).
- **Inventory spreadsheet:** native `<input>` in cells; no edit modals for simple cells; confirm only for bulk/destructive.
- **Transaction ledger:** must not use the UI undo/redo stack (`docs/rules.md` Transaction Integrity).

### When UI work ships

1. Pass the Nielsen checkboxes in **Frontend pre-ship checklist** above.
2. For changes under `src/app/[locale]/**` or shared UI in `src/components/`, run `npm run skill:run design-review` (heuristic pass is step 0).
3. Before merge, `code-review` against this table when the diff touches UX copy, overlays, forms, or feedback.

<!-- END:nielsen-usability-heuristics-standard -->

<!-- BEGIN:ui-ux-pro-max-skill -->

## UI/UX PRO MAX STANDARDS (REVIEW ONLY)

- **Overlay (read first):** `.cursor/skills/ui-ux-pro-max-erp/SKILL.md` ERP constraints for this repo
- **Upstream:** `.agents/skills/ui-ux-pro-max/SKILL.md` v2.15+ searchable UX/stack data (119 UX guidelines, 22 stacks)
- **Design review order:** `web-design-guidelines` → `impeccable` **`critique` only** → UI/UX Pro Max gap fill → hallmark `audit`/`study`
- **Constraint:** ทุกการสร้าง UI ใน BLACKANDBREW ERP ต้องเป็น Minimalist และใช้ Pastel Palette ตามเงื่อนไขเวลาเดิมเท่านั้น (เช่น 6:30 = light green)
- **Design Logic:** เน้นผลลัพธ์ที่ถูกต้องเชิงระบบ (Outcome-First) และความสมมาตรของข้อมูล

### Allowed (ERP)

- `--domain ux` for accessibility, touch, loading, form feedback, mobile layout checklists
- `--stack nextjs` or `--stack shadcn` for implementation patterns on existing components
- Read `references/quick-reference.md` §1–3 (accessibility, touch, performance) as checklist

Search from project root:

```powershell
py -3 .agents/skills/ui-ux-pro-max/scripts/search.py "<query>" --domain ux
py -3 .agents/skills/ui-ux-pro-max/scripts/search.py "<query>" --stack nextjs
py -3 .agents/skills/ui-ux-pro-max/scripts/search.py "<query>" --stack shadcn
```

### Forbidden (ERP)

- ❌ `--design-system`, `--persist`, `--force` (generates palettes/styles that override ERP tokens)
- ❌ `--domain style`, `color`, `typography`, `product`, `landing`, `gsap` (conflicts with pastel/spreadsheet/minimalist ERP)
- ❌ Applying search output to `shift-colors.ts`, global CSS tokens, or replacing time-based pastel hex
- ❌ Modals for spreadsheet grid edits; decorative SaaS/marketing layouts; hardcoded `bg-white` / non-token surfaces

### Hard filters (always)

กรองคำแนะนำจาก skill ที่ขัดกับ: spreadsheet inline inputs, `shift-colors.ts` + `bb-pastel-surface`, theme tokens (`bg-background`, `bg-card`, …), native `<dialog>` overlays, no em dash (U+2014).

- **Update:** `npx skills add nextlevelbuilder/ui-ux-pro-max-skill@ui-ux-pro-max -y` then re-read overlay
<!-- END:ui-ux-pro-max-skill -->
<!-- BEGIN:hallmark-skill -->

## HALLMARK (SUPPLEMENTARY ANTI-SLOP)

- **Overlay (read first):** `.cursor/skills/hallmark-erp/SKILL.md` ERP constraints for this repo
- **Upstream:** `.agents/skills/hallmark/SKILL.md` anti-AI-slop rules, slop-test gates, `audit` / `study` protocols
- **Allowed:** `hallmark audit <target>` (punch list, no edits) · `hallmark study <screenshot|URL>` (DNA diagnosis; no ERP rebuild unless user explicitly requests a non-ERP surface)
- **Forbidden on ERP:** default Hallmark build · `hallmark redesign` on inventory/schedule/dashboard/settings · Hallmark themes/macrostructures replacing `shift-colors.ts` or CSS token surfaces
- **Update:** `npx skills add nutlope/hallmark -y`
<!-- END:hallmark-skill -->
<!-- BEGIN:dark-theme-standard -->

## DARK THEME & THEME TOKEN STANDARD

> Merged context: **FRONTEND & MOBILE UI UNIFIED STANDARD** (Baseline Widely available + theme/pastel rules).

- **Theme Provider:** `next-themes` via `ThemeProvider` `storageKey="bb-theme"`, `attribute="class"`, `defaultTheme="system"`. User selects light/dark/system on `/[locale]/settings`.
- **Page/modal surfaces:** Use CSS variable tokens `bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`. Never hardcode `bg-[#fdfcf0]`, `bg-white`, or `text-black` on non-pastel surfaces.
- **Pastel accent cards:** Keep shift/time pastel hex backgrounds (e.g. 6:30 = light green). Always append `bb-pastel-surface` (via `PASTEL_SURFACE` in `shift-colors.ts`) so text/icons stay **black** on pastel in both themes.
- **Headings on pastel:** Global `h1–h6 { color: var(--foreground) }` makes headings white in dark mode pastel containers must use `.bb-pastel-surface` to override back to black.
- **Logos/icons on dark:** Use `dark:invert` where a dark SVG must appear on dark headers (e.g. AI chat logo).
<!-- END:dark-theme-standard -->
<!-- BEGIN:clickable-input-rules -->

## GLOBAL UI INTERACTION RULES

> Merged context: **FRONTEND & MOBILE UI UNIFIED STANDARD** (touch/mobile + clickable inputs).

- **Date Picker Accessibility:** สำหรับ Input ประเภทวันที่ (Date Picker) ทั้งหมดในโปรเจกต์ ต้องทำให้พื้นที่ทั้งหมดของ Input Container สามารถคลิกเพื่อเรียกปฏิทินขึ้นมาได้ (Full-width clickable area) ไม่จำกัดเฉพาะการคลิกที่ไอคอน
- **Implementation Style:** ใช้สไตล์การเขียนแบบ Shared Component หรือ Tailwind Utility ที่ขยาย Hitbox ให้ครอบคลุมทั้งกรอบ Input เพื่อให้พนักงานใช้งานได้สะดวกบนทุกอุปกรณ์
<!-- END:clickable-input-rules -->

<!-- BEGIN:schedule-shift-picker-standard -->

## SCHEDULE SHIFT CELL PICKER (IRON RULE)

เมนูเลือกกะจากช่องตารางงานห้ามแก้ inline ใน `ScheduleClient` ใช้ hub ด้านล่างเท่านั้น

| ชั้น | ไฟล์ |
| ---- | ---- |
| Portal UI | `src/app/[locale]/schedule/_components/ScheduleShiftPickerPortal.tsx` |
| Placement hook | `src/hooks/use-schedule-shift-picker-placement.ts` |
| Position math | `src/lib/schedule/shift-picker-position.ts` |
| Layout classes | `src/lib/schedule/shift-picker-layout.ts` |

### MUST

- แสดงตัวเลือกครบด้วย `h-max` เมื่อพื้นที่พอ
- `maxHeight` จาก `getScheduleShiftPickerMaxHeight(top)` เมื่อชิดขอบจอ
- `getScheduleShiftPickerPosition` ต้องลบ `menuHeight` ใน `maxTop` ห้าม clamp แค่ `vh - GAP`
- รายการใช้ `min-h-0 flex-1 overflow-y-auto` เป็น fallback scroll

### ทดสอบก่อน merge

`npm run test:schedule-shift-picker`

<!-- END:schedule-shift-picker-standard -->

<!-- BEGIN:notification-hub-standard -->

## NOTIFICATION HUB (IRON RULE)

ทุกงานที่แตะการแจ้งเตือน (in-app panel, FAB bell, unread badge, iOS/Android/desktop OS banner, Web Push, cross-tab sync) ต้องเริ่มที่ **hub** ก่อนเสมอ ห้ามแก้ UI หรือ formatter โดยตรงจนกว่าจะอ่านและเข้าใจ hub แล้ว

### Hub (ศูนย์กลาง state + sync)

| ชั้น | ไฟล์ | หน้าที่ |
| ---- | ---- | -------- |
| **Hub หลัก** | `src/hooks/use-inventory-notifications.ts` | Realtime, push, storage hydrate, unread counter, OS banner, `pushNotification` |
| Context | `src/components/notifications/NotificationProvider.tsx` | React context + mount `NotificationPanel` |
| Persistence | `src/lib/notification-sync.ts`, `notification-storage.ts`, `notification-idb.ts`, `notification-unread-counter.ts` | list merge, localStorage, IDB, counter reconcile |
| Cross-tab | `src/lib/notification-cross-tab.ts` | sync ข้ามแท็บเครื่องเดียวกัน |
| OS / PWA | `src/lib/pwa-notification-bridge.ts`, `src/components/PwaRegister.tsx`, `src/proxy.ts` + `PWA_PROXY_PASSTHROUGH_PATHS` in `pwa-config.ts` | system notification, app badge, SW message bridge; `/sw.js` must not locale-redirect |
| Channel gates | `src/lib/notification-channel-gates.ts`, `notification-preferences.ts` | in-app vs OS ต่อ channel |
| Push | `src/lib/push-subscription-client.ts`, `src/components/notifications/PushSubscriptionManager.tsx`, `public/sw.js` | Web Push background, iOS user gesture |
| Types | `src/lib/notification-types.ts` | `InventoryNotification`, prefs keys |

### UI (บาง layer สุดท้าย ห้ามใส่ logic sync ใหม่)

| ส่วน | ไฟล์ |
| ---- | ---- |
| Panel (view-only) | `src/components/notifications/NotificationPanel.tsx` |
| Bell (FAB + shared) | `src/components/notifications/NotificationBell.tsx` |
| FAB wrapper | `src/components/notifications/InventoryNotificationFAB.tsx` |
| FAB mount | `src/components/shell/DeferredOverlays.tsx` |
| FAB stack / z-index | `src/lib/floating-action-layout.ts`, `src/components/floating/FloatingOverlayContext.tsx` |

### Sync matrix (อ้างอิง `src/test/notification-fab-sync.test.ts`)

| สถานการณ์ | กลไก |
| --------- | ---- |
| Foreground (desktop + mobile browser) | Supabase Realtime → `pushNotification` ใน hub |
| หลายแท็บเครื่องเดียวกัน | `localStorage` + `subscribeNotificationSync` |
| Background PWA (iOS / Android) | Web Push → `public/sw.js` → `SW_INVENTORY_PUSH_RECEIVED` → hub |
| กลับมาเปิดแอป | `visibilitychange` / `focus` / `pageshow` → `syncFromStorageAndServer` |

### ลำดับแก้ไข (บังคับ)

1. อ่าน `use-inventory-notifications.ts` (`pushNotification`, `persist`, `syncFromStorage*`)
2. ถ้า badge/counter/list ไม่ตรง → `notification-sync.ts` + storage/idb/counter
3. ถ้า OS banner / home-screen badge → `pwa-notification-bridge.ts` + `PwaRegister.tsx` + `sw.js`
4. ถ้า channel หาย/โผล่ผิด → `notification-channel-gates.ts` + prefs
5. แก้ UI (`NotificationPanel`, `NotificationBell`, FAB layout) **ทีหลังสุด** เท่านั้น

### ห้าม

- ❌ แก้ `NotificationBell` / `NotificationPanel` / `*-notification.ts` formatter โดยไม่อ่าน hub ก่อน
- ❌ duplicate state หรือ counter ใน component แยกจาก hub
- ❌ เริ่มค้นหาด้วย grep ไล่ UI ก่อน hub (ใช้ `search_graph` / `trace_path` ที่ hub ก่อน ตาม `.cursorrules`)

### ทดสอบบังคับก่อนจบงาน

รัน `npm run test:notifications` (หรือ `npm run skill:run notification-smoke`) เมื่อแตะไฟล์ใดไฟล์หนึ่งใน hub, UI, หรือ `public/sw.js`:

| เงื่อนไข | เทสเพิ่ม |
| -------- | -------- |
| ทุกครั้ง | `notification-fab-sync`, `notification-panel-view-only`, `notification-sync`, `notification-sync-counter`, `notification-cross-tab`, `pwa-notification-bridge`, `notification-channel-gates`, `notification-badge` |
| แตะ mobile layout / FAB position | `notification-panel-mobile-layout`, `pwa-mobile-badge` |
| แตะ iOS / PWA push | `ios-notification-parity` |

Domain formatters (`src/lib/*-notification.ts`, `inventory-notification-filter.ts`) แก้ได้ แต่ต้องตรวจว่า hub เรียกผ่าน `formatNotificationRow` / `filterEligibleRows` ไม่ bypass hub

<!-- END:notification-hub-standard -->

<!-- BEGIN:notification-panel-view-only-standard -->

## NOTIFICATION PANEL VIEW-ONLY (IRON RULE)

หน้าต่างการแจ้งเตือนในแอป (`NotificationPanel` และแถวรายการภายใน) เป็น **inbox แบบดูอย่างเดียว** แสดงข้อความ รายละเอียด และเวลาเท่านั้น

- ❌ **ห้ามเด็ดขาด:** ลิงก์ ปุ่มนำทาง หรือการคลิกแถวเพื่อไปหน้าอื่น ไม่มี `<Link>`, `<a href>`, `router.push`, `useRouter`, `window.open`, `metadata.url` สำหรับนำทางจากแถว, `role="button"` / `cursor-pointer` บนแถว, หรือเปิด modal/หน้าต่างอื่นจากรายการ
- ✅ **อนุญาตเฉพาะ chrome ของ panel:** ปิด (backdrop / ปุ่ม X / mobile back), อ่านทั้งหมด, ล้างประวัติ
- ✅ **ทดสอบบังคับ:** `src/test/notification-panel-view-only.test.ts` ต้องผ่านก่อน merge ทุกครั้งที่แตะ `NotificationPanel` หรือแถวแจ้งเตือน
- ℹ️ **ขอบเขต Web Push:** การแตะ OS notification เปิด/โฟกัสแอปเท่านั้น (`APP_SHELL_URL`) ห้าม deep link ไปหน้าอื่น

<!-- END:notification-panel-view-only-standard -->

<!-- BEGIN:typography-no-em-dash-standard -->

## TYPOGRAPHY: NO EM DASH (IRON RULE)

ห้ามใช้ em dash (U+2014) ในโปรเจกต์นี้ ใช้การเว้นวรรคแทน

- ❌ **ห้ามเด็ดขาด:** อักขระ U+2014 ใน UI copy, comments, docs, commit messages, หรือ string literals
- ✅ **ใช้แทน:** ช่องว่างธรรมดา เช่น `foo bar` แทน `foo` + em dash + `bar`
- ℹ️ **ขอบเขต:** ใช้กับโค้ดและเอกสารของโปรเจกต์ (`src/`, `docs/`, `AGENTS.md`) ไม่บังคับกับ vendored skills หรือ `.venv`

<!-- END:typography-no-em-dash-standard -->

<!-- BEGIN:data-sync-standard -->

## DATA SYNCHRONIZATION STANDARD

- **Database Rules:** Any data changes (Add, Update, Delete) connected to Supabase must trigger an immediate, automatic update to the database and reflect in the UI state without manual refresh.
- **Optimistic UI:** Always update the local state using functional updates (`setProfiles(prev => [...prev, newProfile])`) immediately after a successful database response or simultaneously if the risk of failure is low, ensuring the UI remains responsive.

<!-- BEGIN:spreadsheet-ui-maintenance -->

## SPREADSHEET-STYLE UI MAINTENANCE (Editable Grid)

> Merged context: **FRONTEND & MOBILE UI UNIFIED STANDARD** (spreadsheet grids on mobile/tablet).

- **Direct Cell Editing:** Do not use modals or "Edit" buttons for simple grids (e.g., Inventory). Use native `<input>` tags rendered directly in `<td>` elements.
- **Auto-Save:** Inputs must use `onChange` for instant local state reflection and `onBlur`/`onKeyDown={Enter}` for firing background `.update()` calls to Supabase.
- **No Action Columns:** Action columns (like "Delete") should be avoided or completely removed in spreadsheet modes to maximize horizontal space. To delete, users might clear the row or use a separate bulk-action tool, unless explicitly requested otherwise.
<!-- END:spreadsheet-ui-maintenance -->

<!-- BEGIN:error-handling-standard -->

## ERROR HANDLING & SYSTEMATIC DEBUGGING STANDARD

- **Root Cause First:** NO FIXES WITHOUT ROOT CAUSE INVESTIGATION. Follow `systematic-debugging` phases (Phase 1: Root Cause -> Phase 2: Pattern -> Phase 3: Hypothesis -> Phase 4: Fix).
- **Failing Test First:** Every bug fix MUST start with a failing test case that reproduces the issue.
- **Supabase Fetches & Mutations:** Always wrap Supabase calls in try/catch blocks.
- **Detailed Logging:** In the catch block or when `error` is returned from Supabase, you must log the precise details via `logSupabaseError(context, error)` (or equivalent `console.error('Supabase Error:', error.message, error.details)`). Never surface raw `error.message` / codes to the UI.
- **User-facing errors (Nielsen 9):** Map to Thai copy with `toUserFacingError(error, fallbackTh)` from `src/lib/user-facing-error.ts` before returning to clients or rendering alerts.
- **Graceful Fallbacks:** Handle empty or null data gracefully (e.g., `setItems(data || [])`). Do not allow the UI to crash if data is missing.
- **Numeric Data Sanitization:** Never send an empty string `""` to a `numeric` or `integer` column in Supabase. Always sanitize inputs: `const sanitized = value === "" ? 0 : Number(value)`.
- **Numeric Formatting & Undo-Sync Standard:**
  - Always strip leading zeros from integer inputs using `replace(/^0+(?=\d)/, '')`.
  - If current value is 0 and user types 1-9, replace the 0 with that digit.
  - **1-Click Undo Persistence Standard:** Capture state on focus or before any update to ensure undo works in a single click. Always `await syncFullStateToDB` in undo/redo.
- **Zero-Display UI Logic:** Numeric values of 0 must be rendered as empty strings `""` for a cleaner UI, while maintaining 0 in the database.
<!-- END:error-handling-standard -->
<!-- END:data-sync-standard -->

<!-- BEGIN:superpowers-sop -->

## CORE DEVELOPMENT SOP (Superpowers)

- **TDD (Test-Driven Development):** NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST. Follow Red-Green-Refactor religiously. Use `.agents/skills/webapp-testing/SKILL.md` for test patterns when helpful.
- **Verification:** Always verify "RED" (test fails) and "GREEN" (test passes) before proceeding.
- **Documentation Reference:** Full SOP details are available in [`docs/SOP.md`](docs/SOP.md).
<!-- END:superpowers-sop -->

<!-- BEGIN:agent-risk-classification -->

## AGENT RISK CLASSIFICATION

| Level | Examples | Protocol |
| --- | --- | --- |
| **R0** | UI edits, docs, lints | Auto-approve |
| **R1** | Module logic, local styles | Auto-approve |
| **R2** | Core DB schema, RLS, global auth | Strict user approval |

Domain capability triggers (mobile UX, AI context, inventory integrity, token economy): [`docs/skills.md`](docs/skills.md). Hard protocols: [`docs/rules.md`](docs/rules.md).

<!-- END:agent-risk-classification -->

<!-- BEGIN:skills-registry -->

## PROJECT SKILLS

| Skill | Path | หน้าที่ |
| ------- | ------ | -------- |
| chrome-modern-web-guidance | `.cursor/skills/chrome-modern-web-guidance/SKILL.md` | Baseline frontend/mobile ของโปรเจกต์ (Baseline Widely available) |
| modern-web-guidance | `.agents/skills/modern-web-guidance/SKILL.md` | ค้นหา/ดึง best practice เว็บสมัยใหม่จาก Google Chrome |
| next-best-practices | `.agents/skills/next-best-practices/SKILL.md` | App Router, RSC boundaries, async APIs, metadata (source: `pedronauck/skills`) |
| vercel-react-best-practices | `.agents/skills/vercel-react-best-practices/SKILL.md` | React/Next performance waterfalls, bundle, re-renders |
| shadcn | `.agents/skills/shadcn/SKILL.md` | shadcn/ui + Tailwind ติดตั้ง, theme, compose components |
| web-design-guidelines | `.agents/skills/web-design-guidelines/SKILL.md` | Vercel Web Interface Guidelines spacing, type, a11y |
| impeccable | `.agents/skills/impeccable/SKILL.md` | UI critique/review (`critique` sub-command) ก่อน ship |
| webapp-testing | `.agents/skills/webapp-testing/SKILL.md` | Unit/integration/E2E testing patterns (Vitest, Playwright) |
| ui-ux-pro-max-erp | `.cursor/skills/ui-ux-pro-max-erp/SKILL.md` | ERP overlay: review/checklist เท่านั้น อ่านก่อน upstream |
| ui-ux-pro-max | `.agents/skills/ui-ux-pro-max/SKILL.md` | Upstream UX/stack search ใช้ผ่าน overlay เท่านั้นใน ERP |
| hallmark-erp | `.cursor/skills/hallmark-erp/SKILL.md` | Anti-AI-slop **audit/study เท่านั้น** อ่านก่อน hallmark upstream |
| hallmark | `.agents/skills/hallmark/SKILL.md` | Upstream Hallmark (nutlope/hallmark) ใช้ผ่าน overlay เท่านั้นใน ERP |
| supplementary-design-erp | `.cursor/skills/supplementary-design-erp/SKILL.md` | Overlay ก่อน extract-design-system, vercel-composition-patterns, sleek-design-mobile-apps, emil-design-eng |
| extract-design-system | `.agents/skills/extract-design-system/SKILL.md` | สรุป token/pattern (อ่าน ERP sources ใน overlay ไม่ทับ palette) |
| vercel-composition-patterns | `.agents/skills/vercel-composition-patterns/SKILL.md` | Compound components สำหรับ modal/FAB/shell |
| sleek-design-mobile-apps | `.agents/skills/sleek-design-mobile-apps/SKILL.md` | Sleek API prototypes; ERP mobile ใช้ chrome-modern-web-guidance เป็นหลัก |
| emil-design-eng | `.agents/skills/emil-design-eng/SKILL.md` | Motion/polish บน panel/sheet ไม่แตะ spreadsheet cells |
| security-review | `.agents/skills/security-review/SKILL.md` | รีวิวช่องโหว่ security ในโค้ด (OWASP) |
| google-cloud-waf-security | `.agents/skills/google-cloud-waf-security/SKILL.md` | แนวทาง security บน Google Cloud |
| gemini-api | `.agents/skills/gemini-api/SKILL.md` | ใช้ Gemini API / Vertex AI (SDK `@google/genai`) |
| **AgentSkillOS runbooks** | `.agent-skills/skills/*/SKILL.md` | ทักษะรันซ้ำของโปรเจกต์ `npm run skill:list` · `npm run skill:run <id>` |

**AgentSkillOS Runbooks:** ทักษะโปรเจกต์ (clean cache, smoke check, db wrappers) อยู่ใน `.agent-skills/skills/` แยกจาก `.agents/skills/` (third-party). ลงทะเบียนใน `.agent-skills/registry.json` · blueprint ใน `.agent-skills/README.md`

**ลำดับความสำคัญเมื่อขัดกัน:** ERP domain rules → Nielsen usability heuristics (`nielsen-usability-heuristics-standard`) → chrome-modern-web-guidance → React & Next.js skills → design review skills (`web-design-guidelines`, `impeccable` critique) → ui-ux-pro-max (via `ui-ux-pro-max-erp` overlay) → hallmark (`audit` / `study` via `hallmark-erp` overlay เท่านั้น) → supplementary design skills (via `supplementary-design-erp` overlay เท่านั้น)

**อัปเดต skills:** `npx skills add <owner/repo@skill> -y` (เช่น `pedronauck/skills@next-best-practices`, `GoogleChrome/modern-web-guidance@modern-web-guidance`, `nutlope/hallmark@hallmark`, `vercel-labs/agent-skills@web-design-guidelines`, `pbakaus/impeccable@impeccable`, `arvindrk/extract-design-system@extract-design-system`, `vercel-labs/agent-skills@vercel-composition-patterns`, `sleekdotdesign/agent-skills@sleek-design-mobile-apps`, `emilkowalski/skill@emil-design-eng`). ห้ามใช้ `vercel-labs/next-skills` (repo ถูกลบแล้ว). Overlay ที่ดูแลเอง: `.cursor/skills/chrome-modern-web-guidance/`, `.cursor/skills/hallmark-erp/`, `.cursor/skills/supplementary-design-erp/` (อ่านหลังอัปเดต upstream ทุกครั้ง)

Matt Pocock engineering (`.agents/skills/`): `domain-modeling`, `codebase-design`, `improve-codebase-architecture`, `setup-ts-deep-modules`, `diagnosing-bugs`, `code-review`, `to-spec`, `implement-spec`.

<!-- END:skills-registry -->

## Agent skills

### Issue tracker

GitHub Issues on `Chachshawan2807/black-and-brew` (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default mattpocock/skills vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`, plus `bug` / `enhancement`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context; human glossary in `docs/context.md`, code exploration graph-first via codebase-memory-mcp (hub-first per `.cursorrules`). See `docs/agents/domain.md`.

<!-- BEGIN:engineering-workflow-standard -->

## ENGINEERING WORKFLOW (IRON RULE)

งานที่มีการ **แก้/เพิ่ม/ลบโค้ด** หรือ **ตัดสินใจสถาปัตย์** ต้องผูกกับ hub-first (`.cursorrules`) และเลือก skill ตาม **เป้าหมายงาน** ด้านล่าง ห้ามข้ามลำดับโดยไม่มีเหตุ (ยกเว้นในตาราง Exceptions)

Skills อยู่ที่ `.agents/skills/<name>/SKILL.md` อ่านและทำตาม skill ก่อนลงมือ

| เป้าหมาย | Skill (ลำดับ) | บังคับเมื่อ |
| -------- | ------------- | ----------- |
| ฟีเจอร์ใหม่ / บั๊กมีขอบเขต | `to-spec` → `implement-spec` | ยังไม่มี GitHub issue ที่เป็น spec ชัด หรือ user ขอ implement จาก ticket |
| ศัพท์โดเมนสับสน / บันทึก decision | `domain-modeling` | ตั้งชื่อ module ใหม่, ขัด glossary, หรือต้อง ADR |
| Refactor กว้าง / deepen module | `improve-codebase-architecture` (+ `codebase-design` ตาม skill) | ก่อนแตะโครงสร้างหลายไฟล์หรือย้าย domain |
| บั๊กยาก / sync / performance | `diagnosing-bugs` | หลัง locate hub ด้วย `search_graph` / `trace_path` แล้วยังไม่รู้ root cause |
| ก่อน merge / ปิดงาน | `code-review` (+ Nielsen checklist ถ้าแตะ UI) | Branch มี diff ที่จะ merge หรือ user ขอ review |
| งานแตะ UI (`src/app/[locale]/**`, `src/components/`) | Nielsen pre-ship checklist → `npm run skill:run design-review` | ก่อน merge เมื่อแก้ UX copy, overlays, forms, feedback |
| ขอบเขต import TS ระยะยาว | `setup-ts-deep-modules` | User สั่งชัด หรือ epic refactor package boundaries |

**ทุกเส้นทางด้านบน:**

1. Explore: codebase-memory-mcp (`search_graph`, `trace_path`) ก่อน grep/glob
2. Mutations: `src/app/actions/` · logic: `src/lib/` · รายละเอียด: `docs/agents/domain.md`
3. เปลี่ยนสถาปัตย์: MCP `index_repository` → `get_architecture` → `manage_adr(mode='store')` ก่อนจบงาน
4. UI changes: pass `nielsen-usability-heuristics-standard` checkboxes; design-review step 0 is the 10-heuristic pass/fail

**Issue tracker:** spec และ ticket อยู่ที่ GitHub Issues (`docs/agents/issue-tracker.md`)

### Exceptions (ไม่บังคับ skill เต็ม chain)

| กรณี | อนุญาต |
| ---- | ------ |
| R0 แก้ copy/UI เล็กน้อย ไม่แตะ domain logic | ทำตรงๆ ไม่ต้อง `to-spec` ถ้า user ไม่ขอ issue; ยังต้องผ่าน Nielsen N2/N9 copy rules |
| Hotfix production ที่ user ระบุชัด | ข้าม `to-spec` ได้ แต่หลัง merge ควรมี issue สรุปย้อนหลัง |
| Spike / คำถาม architecture only | `search_graph` + อ่าน `docs/context.md` ไม่ต้อง `implement-spec` |

<!-- END:engineering-workflow-standard -->

<!-- BEGIN:codebase-memory-mcp-standard -->

## CODEBASE MEMORY (codebase-memory-mcp)

- **Primary graph:** MCP server codebase-memory-mcp (local SQLite knowledge graph)
- **Setup:** See `.cursor/mcp.json.example`; install binary from [codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp)
- **Query first:** Use MCP tools (`search_graph`, `trace_path`, `query_graph`) before broad grep/file reads
- **After architecture changes:** Auto-sync before ending the task: `index_repository` (full) → `get_architecture` (all) → `manage_adr(mode='store')`. Triggers: new/moved domain under `src/lib/`, feature under `src/app/[locale]/`, `src/app/actions/`, `src/app/api/`, `supabase/migrations/`, or structural `src/types/index.ts`. Local script: `npm run graph:sync` (add `--if-changed` for commit hooks). Agents must use MCP tools directly, not CLI.
- **Removed:** graphify is **not** used in this project do not install, run, or regenerate `graphify-out/`
<!-- END:codebase-memory-mcp-standard -->
