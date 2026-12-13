import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const inventoryClientPath = resolve(__dirname, '../app/[locale]/inventory/InventoryClient.tsx');
const gridUndoHookPath = resolve(__dirname, '../hooks/use-inventory-grid-undo-save.ts');
const gridRowsPath = resolve(__dirname, '../app/[locale]/inventory/_components/InventoryGridRows.tsx');
const globalsPath = resolve(__dirname, '../app/[locale]/globals.css');

describe('inventory editable grid performance contract', () => {
  test('row handlers passed to memoized inventory rows are stable across unrelated renders', () => {
    const source = readFileSync(inventoryClientPath, 'utf-8');
    const gridUndo = readFileSync(gridUndoHookPath, 'utf-8');

    expect(source).toMatch(/const blockIfReadOnly = useCallback/);
    expect(source).toMatch(/const handleFocus = useCallback/);
    expect(gridUndo).toMatch(/const handleUpdateField = useCallback/);
    expect(gridUndo).toMatch(/const handleSaveField = useCallback/);
  });

  test('inventory row containers use progressive rendering containment', () => {
    const source = readFileSync(inventoryClientPath, 'utf-8');
    const gridRows = readFileSync(gridRowsPath, 'utf-8');
    const css = readFileSync(globalsPath, 'utf-8');

    const containmentUses =
      (source.match(/bb-inventory-row-containment/g)?.length ?? 0) +
      (gridRows.match(/bb-inventory-row-containment/g)?.length ?? 0);
    expect(containmentUses).toBeGreaterThanOrEqual(2);
    expect(css).toContain('.bb-inventory-row-containment');
    expect(css).toContain('content-visibility: auto');
    expect(css).toContain('@supports not (content-visibility: auto)');
    expect(css).toContain('contain: layout style paint');
  });

  test('grid cells expose aria-label and name for screen readers', () => {
    const gridRows = readFileSync(gridRowsPath, 'utf-8');

    expect(gridRows).toContain("from '@/lib/inventory-grid-cell-a11y'");
    expect(gridRows).toContain('getInventoryCellAriaLabel');
    expect(gridRows).toContain('getInventoryCellInputName');
    expect(gridRows).toMatch(/function EditableCell[\s\S]*cellA11yProps[\s\S]*aria-label/);
    expect(gridRows).toMatch(/function MobileEditableCell[\s\S]*cellA11yProps[\s\S]*aria-label/);
  });

  test('inventory grid avoids transition-all and focus:ring in spreadsheet cells', () => {
    const source = readFileSync(inventoryClientPath, 'utf-8');
    const gridRows = readFileSync(gridRowsPath, 'utf-8');

    expect(source + gridRows).not.toContain('transition-all');
    expect(source + gridRows).not.toMatch(/focus:ring-/);
  });
});
