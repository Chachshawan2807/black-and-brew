import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const tooltipPath = resolve(__dirname, '../components/ui/tooltip.tsx');
const hintTooltipPath = resolve(__dirname, '../components/ui/hint-tooltip.tsx');
const sortableDragHandlePath = resolve(
  __dirname,
  '../components/ui/sortable-drag-handle.tsx',
);
const inventoryGridRowsPath = resolve(
  __dirname,
  '../app/[locale]/inventory/_components/InventoryGridRows.tsx',
);

describe('hint tooltip portal contract', () => {
  test('TooltipContent portals to document body so hints escape paint containment', () => {
    const source = readFileSync(tooltipPath, 'utf-8');

    expect(source).toMatch(/TooltipPrimitive\.Portal/);
    expect(source).toMatch(
      /<TooltipPrimitive\.Portal>[\s\S]*<TooltipPrimitive\.Content/,
    );
  });

  test('inventory drag handle tooltips open away from row edges on desktop and mobile', () => {
    const handleSource = readFileSync(sortableDragHandlePath, 'utf-8');
    const inventorySource = readFileSync(inventoryGridRowsPath, 'utf-8');

    expect(handleSource).toContain('tipSide');
    expect(handleSource).toMatch(/tipSide\s*=\s*'left'/);
    expect(inventorySource).toMatch(
      /InventoryMobileSortableRow[\s\S]*tipSide=["']right["']/,
    );
  });

  test('HintTooltip skips Radix wrapper on coarse pointers so touch taps reach controls', () => {
    const source = readFileSync(hintTooltipPath, 'utf-8');

    expect(source).toContain('useCoarsePointer');
    expect(source).toMatch(/coarsePointer[\s\S]*return children/);
  });
});
