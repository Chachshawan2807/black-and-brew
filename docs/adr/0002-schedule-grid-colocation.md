# ADR 0002: Schedule grid UI colocation

- Status: Accepted
- Date: 2026-12-13

## Context

`ScheduleClient.tsx` mixed week shell, holiday row, and per-employee DnD rows. ESLint unused imports were removed from the parent while shift-cell a11y and `LAYOUT_DRAG_SPRING` already lived in `ScheduleSortableEmployeeRow.tsx`. Source-wiring Vitest suites still scanned only `ScheduleClient.tsx` and failed.

Grid column sizing flows through `SCHEDULE_GRID_TEMPLATE` in `grid-layout.ts` and `SCHEDULE_GRID_ROW_STYLE` in `schedule-grid-constants.ts`.

## Decision

1. **Ownership:** Holidays and column crosshair headers stay in `ScheduleClient.tsx`. Employee rows (DnD, shift picker cells, `getScheduleShiftCellAriaLabel`, `scheduleCrosshairCellClass`, `LAYOUT_DRAG_SPRING`) stay in `ScheduleSortableEmployeeRow.tsx`.
2. **Tests:** Wiring tests must assert the file that imports each helper, not assume a monolithic parent.
3. **Docs:** Module hubs documented in `docs/README.md` and `docs/agents/domain.md`. Machine-readable summary also in `docs/memory.md` (**DEC-093**).

## Consequences

Agents editing schedule grid a11y or motion start at the row component + `schedule-grid-cell-a11y.ts`, not only `ScheduleClient.tsx`. Full Vitest on Windows may require `--shard=N/4`; see `docs/README.md` verification table.