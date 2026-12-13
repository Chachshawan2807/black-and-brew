# Documentation index (BLACKANDBREW ERP)

> Product doc version: **9.4** | Keeper sync: **2026-12-13** (GMT+7)

Human-readable overview for staff lives in the root [`README.md`](../README.md) (Thai). **AI agents and contributors** should use this page as the map of every keeper doc.

Mandatory runtime rules (not duplicated here in full): [`AGENTS.md`](../AGENTS.md) · hub-first workflow: [`.cursorrules`](../.cursorrules)

---

## How to explore the codebase (order matters)

1. **Graph:** codebase-memory-mcp `search_graph` → `trace_path` / `query_graph` (see [`.cursor/mcp.json.example`](../.cursor/mcp.json.example)).
2. **Glossary:** [`docs/context.md`](context.md) for shop terms, env, modules.
3. **Hub:** open the domain hub file before UI (table in [`docs/agents/domain.md`](agents/domain.md)).
4. **Mutations:** `src/app/actions/<domain>-actions.ts` only; logic in `src/lib/`.
5. **After structural changes:** MCP `index_repository` (full) → `get_architecture` (all) → `manage_adr(mode='store')`, or local `npm run graph:sync`.

Fallback to grep/glob only when the graph has no hit (config strings, unindexed files).

---

## Core keepers (read before coding)

| Document | Audience | Contents |
| -------- | -------- | -------- |
| [`context.md`](context.md) | All agents | Identity, env vars, auth, roster, file layout, feature highlights |
| [`rules.md`](rules.md) | Implementers | Naming, numeric/spreadsheet rules, Nielsen summary, agent workflow |
| [`architecture.md`](architecture.md) | Implementers | Stack, auth, routes, data flows, integrations, motion |
| [`memory.md`](memory.md) | Agents (do not undo) | DEC-### decisions; conflicts with code → trust git + graph |
| [`PROJECT_MAP.md`](../PROJECT_MAP.md) | Navigation | Routes, actions table, tests pointer, versions |
| [`agents/domain.md`](agents/domain.md) | Agents | Exploration order, hub list, ADR policy |
| [`SOP.md`](SOP.md) | Process | TDD, debugging, session close checklist |
| [`skills.md`](skills.md) | Agents | Skill registry + capability triggers |

Root stubs: [`CONTEXT.md`](../CONTEXT.md) (links here), [`MASTER_BLUEPRINT.md`](../MASTER_BLUEPRINT.md) → [`docs/MASTER_BLUEPRINT.md`](MASTER_BLUEPRINT.md).

---

## Domain & product

| Document | Purpose |
| -------- | ------- |
| [`prd.md`](prd.md) | Product requirements (modules, out-of-scope) |
| [`design.md`](design.md) | Visual / interaction standards (pastel, spreadsheet) |
| [`erp-design-tokens.md`](erp-design-tokens.md) | Token reference |
| [`database.md`](database.md) | Schema, migrations, RLS pointers |
| [`api.md`](api.md) | HTTP routes, cron, webhooks |
| [`tasks.md`](tasks.md) | Backlog / historical task notes |

---

## Quality, security, deploy

| Document | Purpose |
| -------- | ------- |
| [`refactor-regression-checklist.md`](refactor-regression-checklist.md) | Manual smoke matrix after refactors |
| [`usability-heuristics-audit.md`](usability-heuristics-audit.md) | Nielsen audit backlog |
| [`performance-baseline.md`](performance-baseline.md) | Loading, bundle notes |
| [`security/rls-audit.md`](security/rls-audit.md) | RLS coverage |
| [`security/waf-and-ddos.md`](security/waf-and-ddos.md) | Edge firewall |
| [`deploy/vercel-only-hosting.md`](deploy/vercel-only-hosting.md) | Hosting policy |
| [`notification-mobile-smoke.md`](notification-mobile-smoke.md) | Manual PWA notification smoke (after hub changes) |

---

## Agent operations

| Document | Purpose |
| -------- | ------- |
| [`agents/issue-tracker.md`](agents/issue-tracker.md) | GitHub Issues + `gh` |
| [`agents/triage-labels.md`](agents/triage-labels.md) | Label vocabulary |
| [`changelog.md`](changelog.md) | Recent doc/code sync notes (trimmed) |
| [`SPEC_TEMPLATE.md`](SPEC_TEMPLATE.md) | Issue/spec shape |

ADR markdown (human `/domain-modeling`):

| ADR | Topic |
| --- | ----- |
| [`0001-nielsen-usability-heuristics.md`](adr/0001-nielsen-usability-heuristics.md) | Nielsen 10 as UX baseline |
| [`0002-schedule-grid-colocation.md`](adr/0002-schedule-grid-colocation.md) | Schedule grid row vs shell ownership |

Structural ADRs also sync via MCP `manage_adr`.

---

## Archived specs (single file)

| Document | Notes |
| -------- | ----- |
| [`superpowers-archive.md`](superpowers-archive.md) | Retired `docs/superpowers/**` specs/plans + browser QA log; full text in git history |

Retired product routes (`/secretary`, `/sales`, AI chat) are documented in [`memory.md`](memory.md) and [`changelog.md`](changelog.md).

---

## Root agent entry files

| File | Role |
| ---- | ---- |
| [`AGENTS.md`](../AGENTS.md) | Iron rules and standards |
| [`CONTEXT.md`](../CONTEXT.md) | Short pointer to `docs/context.md` |
| [`CLAUDE.md`](../CLAUDE.md) | Short pointer for Claude-style agents |
| [`PROJECT_MAP.md`](../PROJECT_MAP.md) | Routes and actions |

---

## Verification commands (CI-aligned)

Run from repo root:

| Command | Purpose |
| ------- | ------- |
| `npm run lint` | ESLint, **zero warnings** (`--max-warnings 0`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | Vitest full suite (~380+ files). **May hang** at `RUN` on some Windows hosts; prefer shards below |
| `npm run test -- --shard=1/4 --maxWorkers=2` | Quarter of suite (repeat `2/4`, `3/4`, `4/4`) |
| `npm run test:notifications` | Notification hub regression bundle |
| `npm run test:schedule-shift-picker` | Schedule shift picker placement |
| `npm run build` | Production build (`next build --webpack`) |
| `npm run docs:links` | Validate internal markdown links |

Pre-ship minimum: **lint + typecheck + all four test shards (or green full `npm test`) + build**.

---

## Module hubs (fixed entry points)

| Topic | Hub |
| ----- | --- |
| Notifications (FAB, panel, push, badge) | `src/hooks/use-inventory-notifications.ts` |
| Home operational board | `src/lib/secretary/` + `src/app/actions/home-actions.ts` |
| Schedule grid + week sync | `src/lib/schedule/` + `src/app/actions/shift-actions.ts` |
| Schedule shift cell picker | `ScheduleShiftPickerPortal.tsx`, `use-schedule-shift-picker-placement.ts`, `shift-picker-position.ts` |
| Schedule grid row UI (DnD, shift a11y) | `src/app/[locale]/schedule/_components/ScheduleSortableEmployeeRow.tsx` |
| Schedule grid template | `src/lib/schedule/grid-layout.ts` → `schedule-grid-constants.ts` (`SCHEDULE_GRID_ROW_STYLE`) |
| Inventory stock truth | `src/lib/inventory-stock.ts` + `inventory-actions.ts` |
| Bean orders paste + workflow | `src/lib/bean-orders/` + `bean-order-actions.ts` |
| Proactive insights | `src/lib/proactive-insights/evaluate-and-dispatch.ts` |

---

## Wiring tests vs runtime

Many `src/test/*.test.ts` files **assert source wiring** (imports, aria helpers, motion presets) by reading feature files. After colocating UI into `_components/`, update tests to point at the component that actually owns the behavior (see **DEC-093** in [`memory.md`](memory.md)).

---

## Typography (agents)

No em dash (U+2014) in project copy, comments, or docs under `src/` and `docs/`. Use spaces instead (`AGENTS.md` typography-no-em-dash-standard).