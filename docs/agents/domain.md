# Domain Docs

How Matt Pocock engineering skills (and all agents) should consume domain documentation in **BLACKANDBREW ERP**, aligned with **hub-first** fixes and **codebase-memory-mcp**.

**Mandatory skill routing by task type:** `AGENTS.md` (engineering-workflow-standard) and `.cursorrules` (Engineering workflow). This file covers *what to read*; that section covers *which skill to run when*.

## Exploration order (code changes)

This repo's iron rule (see `.cursorrules` and `AGENTS.md`) overrides generic "read the whole tree" exploration:

1. **Knowledge graph first:** `search_graph` → `trace_path` / `query_graph` on codebase-memory-mcp before broad grep/glob.
2. **Hub before UI:** locate domain hubs (e.g. notifications → `src/hooks/use-inventory-notifications.ts`) then expand to persistence, PWA, UI last.
3. **Edit through central layers:** mutations via `src/app/actions/`, logic in `src/lib/`, types in `src/types/index.ts`.
4. **After structural changes:** `index_repository` (full) → `get_architecture` (all) → `manage_adr(mode='store')` via MCP (not CLI-only `graph:sync` for ADR store).

Fallback to grep/glob only when the graph has no hits (strings, config, unindexed files).

## Before exploring, read these

| Source | Role |
| ------ | ---- |
| **`docs/context.md`** | Human-maintained project glossary, capabilities, and environment (canonical today). |
| **`CONTEXT.md`** (repo root) | Matt Pocock `/domain-modeling` glossary slot. Create or extend lazily when new terms are resolved; prefer merging into `docs/context.md` or linking both rather than duplicating. |
| **`docs/adr/`** | Markdown ADRs (`0001` Nielsen UX, `0002` schedule grid colocation, …) when `/domain-modeling` records a decision. |
| **codebase-memory-mcp ADRs** | Architecture decisions synced from the graph (`manage_adr`). Treat as authoritative for **structure and dependencies**; flag conflicts with markdown ADRs explicitly. |
| **`AGENTS.md` domain standards** | Notification hub, spreadsheet UI, typography (no U+2014), data sync, project structure. |
| **`AGENTS.md` nielsen-usability-heuristics-standard** | Project-wide UX/UI baseline (Jakob Nielsen 10). Yields to ERP spreadsheet/pastel/notification exceptions. Audit: `docs/usability-heuristics-audit.md`. |

If `CONTEXT.md` or `docs/adr/` do not exist yet, proceed silently. Do not block work to create empty scaffolding.

## Layout

**Single-context** (this repo):

```text
/
├── docs/context.md          ← primary human context (existing)
├── CONTEXT.md               ← optional; domain-modeling may add at root
├── docs/adr/                ← lazy; first ADR creates the folder
├── docs/agents/             ← issue tracker + this file
├── AGENTS.md                ← ERP rules + agent skills pointer
└── src/
    ├── app/actions/         ← mutations
    ├── app/[locale]/        ← routes + _components
    └── lib/                 ← domain logic (+ hubs)
```

Not a monorepo: no `CONTEXT-MAP.md` unless the repo structure changes materially.

## Domain hubs (examples)

Use the graph to find qualified names; these are fixed entry points when the topic matches:

| Topic | Hub |
| ----- | --- |
| In-app + OS notifications, badge, push | `src/hooks/use-inventory-notifications.ts` |
| Home operational tasks | `src/lib/secretary/` + `home-actions.ts` (`src/app/[locale]/home/`) |
| Inventory stock truth | `src/lib/inventory-stock.ts` + `inventory-actions.ts` |
| Schedule / shifts | `src/lib/schedule/` + `shift-actions.ts` |
| Schedule grid row (DnD, shift cells, crosshair) | `schedule/_components/ScheduleSortableEmployeeRow.tsx` |
| Schedule holiday row + week shell | `schedule/ScheduleClient.tsx` |
| Schedule shift picker overlay | `ScheduleShiftPickerPortal.tsx` + `use-schedule-shift-picker-placement.ts` (see `AGENTS.md` schedule-shift-picker-standard) |
| Home shift clock snapshot | `home/page.tsx` → `HomeShiftPane` (`clockEpochMs` server epoch for client countdown) |

See `AGENTS.md` (notification-hub-standard) for the full notification layer matrix.

## Verification (before merge)

| Step | Command |
| ---- | ------- |
| Lint | `npm run lint` (zero warnings) |
| Types | `npm run typecheck` |
| Tests | Four shards: `npm run test -- --shard=N/4 --maxWorkers=2` for N=1..4; or `npm run test` if it completes on your machine |
| Build | `npm run build` |

Doc index: [`docs/README.md`](../README.md).

## Use the glossary's vocabulary

When naming concepts in issues, specs, refactors, or tests, match terms in `docs/context.md` (and `CONTEXT.md` when present). Avoid synonyms the project does not use.

Gaps in the glossary signal either invented language (reconsider) or input for `/domain-modeling`.

## Flag ADR conflicts

If a proposal contradicts a markdown ADR in `docs/adr/` or a decision in codebase-memory-mcp, state it explicitly:

> _Contradicts ADR-0007 (…), but worth reopening because…_

After accepted architectural change, run the MCP sync sequence so the graph and stored ADRs stay current.

## Related docs

- Capabilities inventory: `docs/skills.md`
- Hard protocols: `docs/rules.md`
- MCP setup: `.cursor/mcp.json.example` → `.cursor/mcp.json`
