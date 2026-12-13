# Memory Log BLACKANDBREW ERP

> Version: 9.4 | Keeper sync: 2026-12-13 | Purpose: Recent architecture decisions agents must not undo | Index: [README.md](./README.md)

Older decisions live in git history and `docs/changelog.md` (trimmed). Query **codebase-memory-mcp** (`search_graph`, `trace_path`) before broad file reads.

---

## Active Decisions

### DEC-093: Schedule grid colocation + agent doc/test hygiene (2026-12)

- Date: December 2026
- Context: `ScheduleClient.tsx` grew large; employee rows, DnD motion, and shift-cell a11y live in `ScheduleSortableEmployeeRow.tsx`. Grid column template flows through `schedule-grid-constants.ts` (`SCHEDULE_GRID_ROW_STYLE`). Lint enforces zero ESLint warnings; Vitest full `run` may hang on some Windows hosts.
- Decision:
  1. **UI ownership:** Holiday row + week shell + column crosshair headers in `ScheduleClient.tsx`; per-employee row DnD, `LAYOUT_DRAG_SPRING`, `getScheduleShiftCellAriaLabel`, `scheduleCrosshairCellClass` in `ScheduleSortableEmployeeRow.tsx`.
  2. **Wiring tests:** `schedule-grid-a11y.test.ts`, `ios-scroll-export.test.ts`, `motion-presets-consolidation.test.ts` assert the file that actually imports each helper (do not require dead imports in `ScheduleClient.tsx` only).
  3. **CI:** `npm run lint` with `--max-warnings 0`; prefer Vitest `--shard=N/4 --maxWorkers=2` when unsharded `npm run test` stalls.
  4. **Docs:** Keeper index at `docs/README.md`; hubs in `docs/agents/domain.md`.
  5. **Bean order paste:** `parse-share-text.ts` must not treat the line after empty `เบอร์:` as phone (address line).
- Impact: `docs/architecture.md`, `PROJECT_MAP.md`, `docs/context.md`, `docs/SOP.md`, `docs/refactor-regression-checklist.md`, `docs/changelog.md`, `docs/adr/0002-schedule-grid-colocation.md`.
- Evidence: four green shards Dec 2026; `npm run lint` clean.

### DEC-091: Final AI chat/tools legacy removal (v9.4)

- Date: September 2026
- Context: DEC-089 retired in-app AI chat, but keepers still claimed `src/app/actions/tools/` and `read-table-preset.test.ts` existed for Vitest. On disk the full stack is gone: `actions/tools/`, `ai-data-gateway.ts`, `agents/`, `POST /api/chat`, and related Vitest suites.
- Decision:
  1. Do not restore `actions/tools/`, `ai-data-gateway.ts`, or chat route/tests.
  2. Maintenance upcoming-due logic: `src/lib/maintenance/compute-upcoming-maintenance.ts` (direct Supabase, no AI gateway).
  3. Proactive insights: inline limits in `compile-operational-snapshot.ts` (e.g. `BEAN_ORDERS_QUERY_LIMIT = 500`).
  4. Only Gemini surface: `bean-order-actions.ts` customer share-text parse via `@ai-sdk/google`.
  5. Keepers must not reference Vitest-only legacy paths under `actions/tools/`.
- Impact: `docs/architecture.md`, `docs/skills.md`, `docs/changelog.md`, `docs/MASTER_BLUEPRINT.md`.
- Evidence: no `src/app/actions/tools/` on disk; `npx tsc --noEmit` clean.

### DEC-092: Secretary route retired; board on Home (v9.4+)

- Date: September 2026
- Context: The standalone `/[locale]/secretary` page duplicated navigation; staff use หน้าหลัก for the same operational task board.
- Decision:
  1. UI: `src/app/[locale]/home/` (`HomeClient.tsx`, `home/_components/*`); `[locale]/page.tsx` re-exports `home/page.tsx`.
  2. Mutations: `home-actions.ts` (removed `secretary-actions.ts`); overlay fetch stays in `secretary-overlay-actions.ts`.
  3. Redirect: `/:locale/secretary` → `/:locale/home` in `next.config.ts`; no `src/app/[locale]/secretary/` or `POST /api/secretary/refresh`.
  4. Domain hub unchanged: `src/lib/secretary/`, `operational_tasks`, `countPendingSecretaryTasks()` for sidebar badge.
- Impact: Keeper docs point at Home; legacy URL redirect only. DB table names and `lib/secretary/` module id stay for compatibility.
- Evidence: `home-actions.ts`, `src/app/api/home/refresh/route.ts`, `secretary-*.test.ts`, migration `20260828120000_operational_tasks.sql`

### DEC-090: Secretary operational task board (v9.4)

- Date: August 2026
- Context: Staff need a single daily task board that derives actionable items from schedule, inventory, maintenance, and bean orders without opening every module.
- Decision:
  1. Persistence: `operational_tasks` + `operational_task_sessions` (`20260828120000`, `20260828130000`); Realtime on domain tables (`20260829120000`).
  2. Domain hub: `src/lib/secretary/`; derive rules in `module-registry.ts`.
  3. Superseded for routing by **DEC-092** (board UI on Home, not a separate Secretary route).
- Impact: Document in README, `PROJECT_MAP.md`, architecture, PRD, API, database keepers.
- Evidence: `secretary-*.test.ts`, migration `20260828120000_operational_tasks.sql`

### DEC-088: Retire Sales Report module (v9.4)

- Date: August 2026
- Context: Sales Report UI (`/[locale]/sales`), server actions, AI tools, and `sales_*` tables duplicated analytics outside core ERP workflows and were removed from code.
- Decision:
  1. Drop `sales_uploads`, `sales_records`, `product_categories` via `20260826140000_drop_sales_report_tables.sql`.
  2. Remove `getSalesSummary` / `fetchSalesSummary` and sales deterministic chat routes.
  3. Keep `module: 'sales'` labels in audit/history formatters for legacy `data_change_logs` rows only.
- Impact: `AI_ALLOWED_TABLES` count 24 → 21; docs must not list `/[locale]/sales` as active.
- Evidence: migration `20260826140000_drop_sales_report_tables.sql`; no `src/app/[locale]/sales/` route files on disk.

### DEC-087: Ship path latency + doc/code hygiene (v9.3)

- Date: July 2026
- Context: TrackingMore on the critical ship path slowed saves; integration removed in favor of manual delivery confirm.
- Decision:
  1. **`shipBeanOrder`:** persist shipment immediately; run shipped push and revalidate inside `after()`.
  2. **Docs keepers:** `PROJECT_MAP` / `sql/README` / `database.md` must list files that exist on disk; migration history stays immutable.
  3. **Shared UI:** `RoundedSelect` + `select-trigger-styles`; navigation via `view-transition.ts` (date filters use `navigateWithoutViewTransition`).
- Impact: `docs/architecture.md`, `docs/api.md`, `PROJECT_MAP.md`, `docs/changelog.md`.
- Evidence: `bean-orders-save-performance.test.ts`, `rounded-select.test.ts`, `schedule-clear-all-removed.test.ts`

### DEC-086: Proactive Cross-Module Insights (v9.3)

- Date: July 2026
- Context: Staff need early warnings when schedule, inventory, maintenance, bean orders, and accuracy signals correlate without opening every module.
- Decision:
  1. **Rules engine:** `src/lib/proactive-insights/` (`compile-operational-snapshot.ts`, `rules.ts`, `evaluate-and-dispatch.ts`, `schedule-evaluation.ts`).
  2. **Cron + debounce:** `GET /api/insight-alerts` (cron-job.org morning/evening) + `scheduleProactiveInsightEvaluation()` after shift/inventory mutations.
  3. **Delivery:** `data_change_logs` rows (`module: insights`, `kind: proactive_insight`) with daily dedup; Web Push via `dispatchInsightWebPush()` when prefs include `proactiveInsights`.
  4. **UI:** Command Center ops panels (`HomeOpsPanels.tsx`); NotificationBell + prefs in Settings.
- Impact: Documented in `docs/api.md`, `docs/skills.md`, `docs/security/rls-audit.md`; schedules on cron-job.org (Asia/Bangkok).
- Evidence: `proactive-insights-*.test.ts`, `insight-alerts-route.test.ts`, `insight-web-push.test.ts`

### DEC-089: AI Chat Module Retirement (2026-09)

- Context: `POST /api/chat` and the Bru hybrid router (Gemini + external search + deterministic short-circuits) are no longer used.
- Decision: Remove `src/app/api/chat/`, `src/lib/agents/`, `src/lib/ai-data-gateway.ts`, `src/app/actions/tools/`, chat UI, external search client, and chat-specific tests/assets (including `read-table-preset.test.ts`). **Finalized in DEC-091** (no Vitest-only remnants on disk).
- Remaining Gemini: `bean-order-actions.ts` customer share-text parse only.
- Evidence: `docs/changelog.md` (2026-09-03), `npm run build`

### DEC-085: AI Bru Full Coverage + Bean Order Gateway (v9.2) [retired 2026-09]

- Date: July 2026
- Context: บรูต้องตอบคำถามออเดอร์เมล็ดกาแฟและความแม่นยำคลังได้แบบ deterministic โดยไม่พึ่ง LLM เดา; ขยาย AI-readable tables (bean orders; sales tables later retired in DEC-088)
- Decision:
  1. **Gateway:** `fetchBeanOrdersSummary()`, `fetchInventoryAccuracySummary()` in `ai-data-gateway.ts`; bean `bean_*` tables in `AI_ALLOWED_TABLES` with PII-safe presets.
  2. **Deterministic routes:** `detect-bean-orders-query.ts`, `detect-inventory-accuracy-query.ts` → Bru report SSE (no LLM).
  3. **Tool surface:** `getBeanOrdersSummary` in `database-tools.ts`; removed stale `getInventoryItemDetails` from chat tools.
  4. **Intent classifier:** weighted scores route to tool subset + deterministic short-circuits.
- Impact (historical): `/api/chat` hot-path covered schedule, maintenance, holidays, low-stock, store status, bean orders, inventory accuracy. **Superseded by DEC-089 (chat removed).**
- Evidence (removed with chat): `ai-data-gateway.test.ts`, `ai-deterministic-routes.test.ts`, `ai-bean-orders-gateway.test.ts`, chat formatters under `src/lib/agents/`

### DEC-084: Bean Orders Module (v9.2)

- Date: July 2026
- Context: Staff need a dedicated workflow for coffee bean orders with payment slips, shipping, and manual delivery confirm separate from inventory stock deduction.
- Decision:
  1. Route: `src/app/[locale]/bean-orders/` with list, create, detail, edit pages.
  2. Tables: `bean_customers`, `bean_customer_addresses`, `bean_orders`, `bean_order_lines`, `bean_order_payments`, `bean_order_shipments` (`20260722074607_bean_orders.sql`).
  3. Mutations: `bean-order-actions.ts`; domain logic in `src/lib/bean-orders/`.
  4. Delivery: staff confirm「จัดส่งสำเร็จ」manually; `tracking_number` / `tracking_status` stored on `bean_order_shipments`.
  5. Storage: `bean-order-slips` bucket; dual-axis status (`payment_status` × `fulfillment_status`).
- Impact: Sidebar link in `menu-list.ts`; audit via `recordDataChange(module=bean_orders)`; no inventory stock auto-deduction.
- Evidence: `bean-orders-*.test.ts`, `docs/changelog.md` (2026-07-23 bean orders entry)

### DEC-083: Offline Inventory Mutation Queue + Policy Gates (v9.2)

- Date: July 2026
- Context: Staff on unstable Wi‑Fi must keep editing the inventory spreadsheet; mutations must not bypass PIN/read-only auth or replay under a different session after reconnect.
- Decision:
  1. **Client queue:** IndexedDB store (`offline-mutation-queue.ts`) + SW mirror (`public/offline-mutation-store.js`); coalesce field edits per item/field; flush on `online` and Background Sync tag `bb-offline-mutations`.
  2. **Replay API:** `POST /api/inventory/offline-mutation` validates Zod payloads (`inventory_field`, `inventory_stock`, `inventory_reorder`) and calls `replayOfflineMutation()` same server paths as live edits.
  3. **Session binding:** `offline-auth-session.ts` stamps `authSessionId` on enqueue; route rejects replay when cookie `OFFLINE_AUTH_SESSION_COOKIE` mismatches (logout clears queue via `logout-client.ts`).
  4. **Policy gates:** `src/lib/policies/` `evaluateAuthz()` in `authz.ts`; server entry points use `server-gate.ts` (`requireMutationAccess`, `gateMutation`, `requirePinMutationAccess`). Do not add ad-hoc read-only checks in actions/routes.
- Impact:
  - Inventory blur/Enter saves may queue when offline; UI stays optimistic; SW replays when online.
  - Server Actions and the offline route share one authz model read-only PIN cannot mutate via either path.
  - New inventory mutation surfaces must call `gateMutation()` / `requireMutationAccess()`, not duplicate `assertWritableSession` logic.
  - Documented in `docs/api.md`, `docs/architecture.md`, MCP ADR; graph indexed under offline-mutation + policies clusters.
- Evidence: `offline-mutation-*.ts`, `public/sw.js`, `src/app/api/inventory/offline-mutation/route.ts`, `src/lib/policies/`, `offline-mutation-route.test.ts`, `policies-authz.test.ts`, `offline-mutation-sync.test.ts`

### DEC-082: Branch 2 Withdrawal Batch (v9.2)

- Date: July 2026
- Context: Staff withdraw stock to branch 2 via spreadsheet-style grid; must atomically IN stock and keep LINE-formatted audit history.
- Decision:
  1. Route: `src/app/[locale]/inventory/branch-withdraw/` with `BranchWithdrawClient.tsx`.
  2. Mutations: `branch-withdraw-actions.ts` → `record_branch_withdrawal_batch` RPC (blueprint in `sql/record_branch_withdrawal_batch.sql`).
  3. Header table: `inventory_branch_withdrawals`; draft in `sessionStorage` key `inventory-branch-withdraw-draft:v1`.
- Impact: Sidebar link in `menu-list.ts`; inventory notifications via `recordDataChange()`.
- Evidence: `supabase/migrations/20260711150322_inventory_branch_withdrawals.sql`, `inventory-branch-withdraw-format.test.ts`

### DEC-080: Feature `_components` Colocation (v9.1)

- Date: July 2026
- Context: Shared `src/components/` grew with feature-only UI; agents confused route vs shared boundaries.
- Decision:
  1. Feature-only UI → `src/app/[locale]/<feature>/_components/` (private folder, not a URL segment).
  2. Cross-feature UI stays in `src/components/` (auth, sidebar, ui, ai, notifications).
  3. Domain logic stays in `src/lib/` or `src/lib/<domain>/`; mutations in `src/app/actions/`.
  4. No drive-by moves colocate new code only; promote to shared when used by 2+ features.
- Impact: `AGENTS.md` is canonical for structure; `PROJECT_MAP.md` and README architecture reflect `_components` paths.
- Evidence: `src/app/[locale]/dashboard/_components/`, `src/app/[locale]/inventory/_components/`, `src/app/[locale]/settings/_components/`

### DEC-081: Retired Features Do Not Reintroduce (v9.1)

- Date: July 2026
- Do not reintroduce:
  1. Graphify (or any second knowledge-graph toolchain) use **codebase-memory-mcp** only.
  2. Inventory recommended target stock dropped by `20260708104230_remove_inventory_recommended_target_stock.sql`.
  3. Retired dashboard widgets: InventorySummaryCard, CommandCenterGrid.
  4. AI external web search (retired with chat module).
  5. Market Insights module (`local_events`, `market_insight_runs`) dropped by `20260622143800_drop_market_insights_tables.sql`.
- Impact: Keep docs and code free of these as active features.

### DEC-079: Phased Performance Refactor Guardrails (v9.0)

- Dashboard may consolidate overlapping week/month `shifts` queries only when split back into original payloads.
- Inventory grid optimizations must preserve inline `<input>` cells, blur/Enter save, zero-display, undo, and realtime.
- Heavy modals may use `next/dynamic` + intent preload without changing visible behavior.
- Evidence: `dashboard-data.ts`, `inventory-grid-performance.test.ts`, `bundle-route-loading.test.ts`

### DEC-078: Daily Schedule Reports Reuse Web Push Subscriptions (v9.0)

- `push_subscriptions` extended with `profile_id` and `branch_id` (`main` default).
- Inventory alerts and daily reports share one subscription lifecycle.
- Evidence: `20260621120000_push_subscriptions_daily_report.sql`, `daily-report-web-push.ts`

### DEC-076: Inventory Count Policy Split (v8.9)

- `count_policy`: `exact_count` (accuracy scoring) vs `sufficiency_check` (manual `order_qty`, no accuracy).
- Evidence: `20260618163100_inventory_count_policy.sql`, `inventory_count_policy.test.ts`

### DEC-075: Cross-Device Web Push for Inventory Alerts (v8.7)

- `push_subscriptions` + `PushSubscriptionManager` + `dispatchInventoryWebPush()` after `data_change_logs`.
- Evidence: `20260616120000_push_subscriptions.sql`, `web-push.ts`

### DEC-074: Count Accuracy Uses System Stock Baseline (v8.6)

- `inventory_count_verifications.system_stock_qty` vs physical count at verification time.
- Evidence: `20260615120000_inventory_count_accuracy_refactor.sql`

### DEC-070: Dual Theme + Pastel Surface Pattern (v8.4)

- Theme tokens on standard surfaces; `bb-pastel-surface` on time-based pastel cards.
- Evidence: `globals.css`, `shift-colors.ts`, `docs/design.md`

### DEC-068: Deterministic AI Daily Schedule Response (v8.1) [retired 2026-09]

- Was: `/api/chat` short-circuited daily schedule queries via `src/lib/schedule/*`.
- Schedule formatting helpers removed with chat retirement; roster data still via `fetchDailyShiftsByDate()` in daily report / dashboard paths.

### DEC-062: Inventory Stock Single Source of Truth (v6.8)

- All stock writes via `updateInventoryStock()` → RPC `set_inventory_stock`.
- Realtime merge via `mergeInventoryRealtimeUpdate()` never replace full row from partial payload.
- Evidence: `inventory-stock.ts`, `inventory_stock_sync.test.ts`
