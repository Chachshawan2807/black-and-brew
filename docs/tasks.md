# Tasks BLACKANDBREW ERP

> Version: 9.4 | Keeper sync: 2026-12-13 | Index: [README.md](./README.md)

---

## Completed (summary)

Core ERP modules are shipped: Home (บอร์ดงาน), Dashboard, Schedule (DnD), Inventory (spreadsheet + count + accuracy), Maintenance, Bean Orders, Settings, PWA, PIN auth + passkeys, Web Push (inventory + daily report).

Notable completed work:

- [x] Inventory stock single source of truth (`set_inventory_stock` RPC, realtime merge)
- [x] Count policy (`exact_count` / `sufficiency_check`) + accuracy report
- [x] Cross-device Web Push + daily report on shared `push_subscriptions`
- [x] Dark theme (`next-themes`, CSS tokens, `bb-pastel-surface`)
- [x] Feature `_components` colocation (dashboard, inventory, schedule, settings, maintenance, bean-orders)
- [x] Performance phases: dashboard query consolidation, inventory row containment, dynamic modals
- [x] Branch 2 withdrawal batch (`branch-withdraw`, `record_branch_withdrawal_batch` RPC)
- [x] Notification unread badge counter (IDB + cross-tab sync)
- [x] Inventory accuracy gauge on `/inventory/accuracy`
- [x] Bean orders module (`/bean-orders`, `bean_*` tables, manual delivery confirm, slip upload)
- [x] Home task board (`/home`, `operational_tasks`, derived + manual tasks, sidebar badge; retired `/secretary` route)
- [x] Retired: in-app AI chat (`POST /api/chat`, agents stack); Gemini remains for bean-order customer parse only
- [x] Sidebar menu drag-reorder (`sidebar-menu-order.ts`) + cross-device sync (`app_preferences`)
- [x] Proactive cross-module insights (`/api/insight-alerts`, Web Push, Command Center ops panels)
- [x] RLS hardening migration (`20260724170556`) + WAF config (`config/vercel-firewall.json`)
- [x] Shared `RoundedSelect` / select-trigger styles; view-transition navigation helpers
- [x] Schedule toolbar “ล้างทั้งหมด” removed
- [x] Inventory frequent-items localStorage cache
- [x] `shipBeanOrder` deferred shipped push via `after()` (no external tracking sync)
- [x] `inventory_transactions.transaction_at` business date + ledger reset migration (`20260811105704`, `20260811115400`)
- [x] Retired: inventory recommended target stock; Market Insights module; obsolete root protocol/skill stubs; `daily-report-notification-actions.ts`
- [x] Retired: Sales Report module (`/sales`, `sales_*` tables migration `20260826140000_drop_sales_report_tables.sql`)

See `docs/changelog.md` and git history for dated entries.

---

## Backlog

### High Priority

- [ ] Real-time broadcast for shift updates (Supabase channel on `shifts`)
- [ ] Shift swap request module
- [ ] Inventory filter by name + category

### Medium Priority

- [ ] WCAG 2.2 accessibility audit (in progress: grid cell a11y libs, `ClickableDatePicker`, `dropdown-menu` focus-visible; see `*-grid-a11y.test.ts`, `ui-motion-focus-audit.test.ts`)
- [ ] Per-staff Supabase Auth (upgrade from PIN-only)

### Low Priority

- [ ] Inventory categories/groups
- [ ] Low-stock Web Push alerts (threshold-based)
- [ ] Reporting dashboard (stock trends, shift analytics)
- [ ] Multi-store support
