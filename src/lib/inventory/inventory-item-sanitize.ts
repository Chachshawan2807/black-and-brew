import { normalizeInventoryCountPolicy } from '@/lib/inventory/inventory-grid-display';
import type { InventoryItem } from '@/app/[locale]/inventory/types';
import { sanitizeStockValue } from '@/lib/inventory-stock';

const INVENTORY_NUMERIC_SYNC_FIELDS = [
  'stock',
  'order_qty',
  'order_point',
  'target_stock',
  'sort_order',
] as const;

/** Normalize inventory row before undo/redo bulk upsert or client refresh. */
export function sanitizeInventoryItemForSync(item: InventoryItem): InventoryItem {
  const sanitized = { ...item };

  for (const field of INVENTORY_NUMERIC_SYNC_FIELDS) {
    sanitized[field] = sanitizeStockValue(sanitized[field]);
  }

  sanitized.count_policy = normalizeInventoryCountPolicy(sanitized.count_policy);
  if (!sanitized.updated_at) {
    sanitized.updated_at = new Date().toISOString();
  }
  return sanitized;
}