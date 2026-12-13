import { deleteInventoryItemsBulk } from '@/app/actions/inventory-actions';
import { normalizeInventoryCountPolicy } from '@/lib/inventory/inventory-grid-display';
import type { ColumnDef } from '@/app/[locale]/inventory/types';
import { logClientDataChange } from '@/lib/client-data-change-log';
import { getClientSessionId } from '@/lib/client-session';
import { inventoryIdsRemovedByUndoSync } from '@/lib/inventory-stock';
import { logSupabaseError, resolveActionError, toUserFacingError } from '@/lib/user-facing-error';
import { supabase } from '@/lib/supabase';
import type { InventoryItem } from '@/app/[locale]/inventory/types';
import { sanitizeInventoryItemForSync } from './inventory-item-sanitize';

export type InventoryUndoSavingState = 'idle' | 'saving' | 'synced' | 'queued';

export async function syncInventoryFullStateToDb(
  currentItems: InventoryItem[],
  currentCols: ColumnDef[],
  previousLocalIds: string[],
  options: {
    blockIfReadOnly: () => boolean;
    setSavingState: (state: InventoryUndoSavingState) => void;
    setIsSyncing: (syncing: boolean) => void;
    showPageNotice: (message: string) => void;
    onRefreshAfterError: () => void;
  },
): Promise<void> {
  if (options.blockIfReadOnly()) return;
  options.setSavingState('saving');
  options.setIsSyncing(true);
  try {
    const sanitizedItems = currentItems.map((item, index) =>
      sanitizeInventoryItemForSync({ ...item, sort_order: index + 1 }),
    );
    if (sanitizedItems.length > 0) {
      const { data: liveStocks } = await supabase
        .from('inventory_items')
        .select('id, stock, updated_at')
        .in(
          'id',
          sanitizedItems.map((i) => i.id),
        );

      const stockById = new Map(
        (liveStocks || []).map((row) => [row.id, { stock: row.stock, updated_at: row.updated_at }]),
      );

      const upsertPayload = sanitizedItems.map((item) => {
        const live = stockById.get(item.id);
        return {
          id: item.id,
          name: item.name,
          order_qty: item.order_qty,
          order_point: item.order_point,
          target_stock: item.target_stock,
          unit: item.unit,
          source: item.source,
          sort_order: item.sort_order,
          count_policy: normalizeInventoryCountPolicy(item.count_policy),
          stock: live?.stock ?? item.stock,
          updated_at: live?.updated_at ?? item.updated_at,
        };
      });

      const { error: upsertErr } = await supabase.from('inventory_items').upsert(upsertPayload);
      if (upsertErr) throw upsertErr;
    }

    const snapshotIds = sanitizedItems.map((item) => item.id);
    const toDelete = inventoryIdsRemovedByUndoSync(previousLocalIds, snapshotIds);
    if (toDelete.length > 0) {
      const delResult = await deleteInventoryItemsBulk(toDelete, {
        clientSessionId: getClientSessionId(),
        suppressNotification: true,
      });
      if (!delResult.success) {
        throw new Error(
          resolveActionError(delResult.error, 'บันทึก undo/redo ไม่สำเร็จ กรุณาลองใหม่'),
        );
      }
    }

    const settings = {
      order: currentCols.map((c) => c.id),
      labels: currentCols.reduce<Record<string, string>>(
        (acc, c) => ({ ...acc, [c.id]: c.label }),
        {},
      ),
    };
    await supabase.from('inventory_config').upsert({ id: 'column_labels', settings });

    logClientDataChange({
      action: 'BULK_UPDATE',
      module: 'inventory',
      entityType: 'inventory_item',
      metadata: {
        operation: 'undo_redo_sync',
        itemCount: sanitizedItems.length,
      },
    });

    options.setSavingState('synced');
    setTimeout(() => options.setSavingState('idle'), 2000);
  } catch (err: unknown) {
    logSupabaseError('syncInventoryFullStateToDb', err);
    options.showPageNotice(toUserFacingError(err, 'บันทึก undo/redo ไม่สำเร็จ กรุณาลองใหม่'));
    options.setSavingState('idle');
    options.onRefreshAfterError();
  } finally {
    options.setIsSyncing(false);
  }
}