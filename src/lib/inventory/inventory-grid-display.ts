import { formatInventoryNumericDisplay } from '@/lib/inventory-stock';
import { readInventoryField } from '@/app/[locale]/inventory/types';
import type { ColumnDef, InventoryCountPolicy, InventoryItem } from '@/app/[locale]/inventory/types';

export function normalizeInventoryCountPolicy(value: unknown): InventoryCountPolicy {
  return value === 'sufficiency_check' ? 'sufficiency_check' : 'exact_count';
}

export function isManualInventoryOrderQty(item: InventoryItem): boolean {
  void item;
  return false;
}

export function getInventoryGridEmptyMessage(
  searchQuery: string,
  sourceFilterActive: boolean,
  selectedSources: string[],
): string {
  const trimmed = searchQuery.trim();
  if (trimmed && sourceFilterActive) {
    return `ไม่พบรายการที่ตรงกับ "${trimmed}" ในช่องทางที่เลือก`;
  }
  if (trimmed) {
    return `ไม่พบรายการที่ตรงกับ "${trimmed}"`;
  }
  const labels = selectedSources.filter((source) => source !== 'all').join(', ');
  return labels ? `ไม่มีรายการในช่องทาง ${labels}` : 'ไม่มีรายการในช่องทางที่เลือก';
}

export function getInventoryCellDisplayValue(
  item: InventoryItem,
  col: ColumnDef,
  manualOrderQty: boolean,
) {
  let val = readInventoryField(item, col.id);

  if (col.id === 'order_qty' && !manualOrderQty) {
    const stock = Number(item.stock) || 0;
    const orderPoint = Number(item.order_point) || 0;
    const targetStock = Number(item.target_stock) || 0;
    val = stock <= orderPoint ? Math.max(0, targetStock - stock) : 0;
  }

  if (col.type === 'number' || col.id === 'order_qty') {
    return formatInventoryNumericDisplay(val);
  }

  return val === null || val === undefined ? '' : String(val);
}

export type InventoryColumnLookup = Map<string, ColumnDef>;