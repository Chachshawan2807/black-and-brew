'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  reorderInventoryItems,
  updateInventoryItemField,
  updateInventoryStock,
} from '@/app/actions/inventory-actions';
import type { ColumnDef, InventoryFieldValue } from '@/app/[locale]/inventory/types';
import { normalizeInventoryCountPolicy } from '@/lib/inventory/inventory-grid-display';
import { getClientSessionId } from '@/lib/client-session';
import { INVENTORY_NOTIFICATION_SOURCES } from '@/lib/inventory-notification-filter';
import { sanitizeInventoryItemForSync } from '@/lib/inventory/inventory-item-sanitize';
import {
  syncInventoryFullStateToDb,
  type InventoryUndoSavingState,
} from '@/lib/inventory/inventory-undo-sync';
import {
  queueOfflineMutation,
  shouldQueueMutationError,
  shouldQueueMutationResult,
} from '@/lib/offline-mutation-client';
import { logSupabaseError, resolveActionError, toUserFacingError } from '@/lib/user-facing-error';
import type { InventoryItem } from '@/app/[locale]/inventory/types';

export type InventoryGridSnapshot = { items: InventoryItem[]; cols: ColumnDef[] };

export interface UseInventoryGridUndoSaveOptions {
  items: InventoryItem[];
  columns: ColumnDef[];
  setItems: React.Dispatch<React.SetStateAction<InventoryItem[]>>;
  setColumns: React.Dispatch<React.SetStateAction<ColumnDef[]>>;
  itemsRef: React.RefObject<InventoryItem[]>;
  initialSnapshot: InventoryGridSnapshot;
  blockIfReadOnly: () => boolean;
  setSavingState: (state: InventoryUndoSavingState) => void;
  showPageNotice: (message: string) => void;
  fetchConfigAndInventory: () => void;
}

export function useInventoryGridUndoSave({
  items,
  columns,
  setItems,
  setColumns,
  itemsRef,
  initialSnapshot,
  blockIfReadOnly,
  setSavingState,
  showPageNotice,
  fetchConfigAndInventory,
}: UseInventoryGridUndoSaveOptions) {
  const [undoStack, setUndoStack] = useState<InventoryGridSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<InventoryGridSnapshot[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const previousStateRef = useRef<InventoryGridSnapshot>(initialSnapshot);

  useEffect(() => {
    previousStateRef.current = { items, cols: columns };
  }, [items, columns]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items, itemsRef]);

  const setPreviousStateSnapshot = useCallback((snapshot: InventoryGridSnapshot) => {
    previousStateRef.current = snapshot;
  }, []);

  const markQueuedSave = useCallback(() => {
    setSavingState('queued');
    window.setTimeout(() => setSavingState('idle'), 2500);
  }, [setSavingState]);

  const pushHistory = useCallback(() => {
    setUndoStack((prev) => [...prev, previousStateRef.current]);
    setRedoStack([]);
  }, []);

  const handleUpdateField = useCallback((id: string, field: string, value: InventoryFieldValue) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)));
  }, [setItems]);

  const handleSaveField = useCallback(
    async (id: string, field: string, value: InventoryFieldValue) => {
      if (blockIfReadOnly()) return false;
      if (Array.isArray(value)) return false;
      const original = previousStateRef.current.items.find((i) => i.id === id);

      if (field === 'sort_order') {
        const numValue = Number(value);
        const totalItems = itemsRef.current.length;

        if (isNaN(numValue) || numValue < 1 || numValue > totalItems) {
          showPageNotice(`กรุณาป้อนตัวเลขลำดับที่ถูกต้อง (1 ถึง ${totalItems})`);
          setItems((prev) =>
            prev.map((item) =>
              item.id === id
                ? { ...item, sort_order: original?.sort_order || item.sort_order }
                : item,
            ),
          );
          return false;
        }

        const currentSorted = [...itemsRef.current].sort(
          (a, b) => (a.sort_order || 0) - (b.sort_order || 0),
        );
        const currentIndex = currentSorted.findIndex((i) => i.id === id);
        const targetIndex = numValue - 1;

        const newSorted = [...currentSorted];
        const [movedItem] = newSorted.splice(currentIndex, 1);
        newSorted.splice(targetIndex, 0, movedItem);

        const renumberedItems = newSorted.map((item, index) => ({ ...item, sort_order: index + 1 }));

        pushHistory();
        setItems(renumberedItems);
        setSavingState('saving');

        try {
          const result = await reorderInventoryItems(
            renumberedItems.map((item) => ({ id: item.id, sort_order: item.sort_order })),
            { clientSessionId: getClientSessionId() },
          );
          if (!result.success) {
            if (shouldQueueMutationResult(result)) {
              await queueOfflineMutation({
                kind: 'inventory_reorder',
                sortOrders: renumberedItems.map((item) => ({
                  id: item.id,
                  sort_order: item.sort_order,
                })),
                clientSessionId: getClientSessionId(),
              });
              markQueuedSave();
              return true;
            }
            throw new Error(
              resolveActionError(result.error, 'บันทึกลำดับไม่สำเร็จ กรุณาลองใหม่'),
            );
          }
          setSavingState('synced');
          setTimeout(() => setSavingState('idle'), 2000);
          return true;
        } catch (err: unknown) {
          if (shouldQueueMutationError(err)) {
            await queueOfflineMutation({
              kind: 'inventory_reorder',
              sortOrders: renumberedItems.map((item) => ({
                id: item.id,
                sort_order: item.sort_order,
              })),
              clientSessionId: getClientSessionId(),
            });
            markQueuedSave();
            return true;
          }
          logSupabaseError('inventory_reorder', err);
          showPageNotice(toUserFacingError(err, 'บันทึกลำดับไม่สำเร็จ กรุณาลองใหม่'));
          setSavingState('idle');
          fetchConfigAndInventory();
          return false;
        }
      }

      let sanitizedValue: string | number | null | undefined = value;
      const numericFields = ['stock', 'order_qty', 'order_point', 'target_stock'];
      if (numericFields.includes(field)) {
        sanitizedValue = value === '' || value === null || value === undefined ? 0 : Number(value);
        if (isNaN(sanitizedValue as number)) sanitizedValue = 0;
      }
      if (field === 'count_policy') {
        sanitizedValue = normalizeInventoryCountPolicy(value);
      }

      if (original) {
        if (numericFields.includes(field)) {
          if (Number(original[field as keyof InventoryItem]) === Number(sanitizedValue)) return true;
        } else if (String(original[field as keyof InventoryItem] || '') === String(sanitizedValue || '')) {
          return true;
        }
      }

      pushHistory();
      setSavingState('saving');

      try {
        if (field === 'stock') {
          const result = await updateInventoryStock(id, sanitizedValue as number, 'Warehouse edit', {
            clientSessionId: getClientSessionId(),
            notificationSource: INVENTORY_NOTIFICATION_SOURCES.WAREHOUSE_GRID,
            itemName:
              original?.name ?? itemsRef.current.find((item) => item.id === id)?.name ?? null,
          });
          if (!result.success) {
            if (shouldQueueMutationResult(result)) {
              await queueOfflineMutation({
                kind: 'inventory_stock',
                itemId: id,
                stock: sanitizedValue as number,
                note: 'Warehouse edit',
                clientSessionId: getClientSessionId(),
                notificationSource: INVENTORY_NOTIFICATION_SOURCES.WAREHOUSE_GRID,
              });
              markQueuedSave();
              return true;
            }
            throw new Error(resolveActionError(result.error, 'บันทึกไม่สำเร็จ กรุณาลองใหม่'));
          }
          handleUpdateField(id, 'stock', result.newStock ?? sanitizedValue);
        } else {
          const result = await updateInventoryItemField(id, field, sanitizedValue, {
            clientSessionId: getClientSessionId(),
            notificationSource: INVENTORY_NOTIFICATION_SOURCES.WAREHOUSE_GRID,
            previousFieldValue: original
              ? (original[field as keyof InventoryItem] as string | number | null | undefined) ?? null
              : null,
          });
          if (!result.success) {
            if (shouldQueueMutationResult(result)) {
              await queueOfflineMutation({
                kind: 'inventory_field',
                itemId: id,
                field,
                value: sanitizedValue,
                clientSessionId: getClientSessionId(),
                notificationSource: INVENTORY_NOTIFICATION_SOURCES.WAREHOUSE_GRID,
              });
              markQueuedSave();
              return true;
            }
            throw new Error(resolveActionError(result.error, 'บันทึกไม่สำเร็จ กรุณาลองใหม่'));
          }
        }
        setSavingState('synced');
        setTimeout(() => setSavingState('idle'), 2000);
        return true;
      } catch (err: unknown) {
        if (shouldQueueMutationError(err)) {
          if (field === 'stock') {
            await queueOfflineMutation({
              kind: 'inventory_stock',
              itemId: id,
              stock: sanitizedValue as number,
              note: 'Warehouse edit',
              clientSessionId: getClientSessionId(),
              notificationSource: INVENTORY_NOTIFICATION_SOURCES.WAREHOUSE_GRID,
            });
          } else {
            await queueOfflineMutation({
              kind: 'inventory_field',
              itemId: id,
              field,
              value: sanitizedValue,
              clientSessionId: getClientSessionId(),
              notificationSource: INVENTORY_NOTIFICATION_SOURCES.WAREHOUSE_GRID,
            });
          }
          markQueuedSave();
          return true;
        }
        logSupabaseError(`inventory_update_${field}`, err);
        showPageNotice(toUserFacingError(err, 'บันทึกไม่สำเร็จ กรุณาลองใหม่'));
        setSavingState('idle');
        fetchConfigAndInventory();
        return false;
      }
    },
    [
      blockIfReadOnly,
      fetchConfigAndInventory,
      handleUpdateField,
      itemsRef,
      markQueuedSave,
      pushHistory,
      setItems,
      setSavingState,
      showPageNotice,
    ],
  );

  const handleUndo = useCallback(async () => {
    if (blockIfReadOnly()) return;
    if (undoStack.length === 0 || isSyncing) return;
    const lastState = undoStack[undoStack.length - 1];
    const previousLocalIds = itemsRef.current.map((item) => item.id);
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, previousStateRef.current]);
    setItems(lastState.items);
    setColumns(lastState.cols);
    await syncInventoryFullStateToDb(lastState.items, lastState.cols, previousLocalIds, {
      blockIfReadOnly,
      setSavingState,
      setIsSyncing,
      showPageNotice,
      onRefreshAfterError: fetchConfigAndInventory,
    });
  }, [
    blockIfReadOnly,
    fetchConfigAndInventory,
    isSyncing,
    itemsRef,
    setColumns,
    setItems,
    setSavingState,
    showPageNotice,
    undoStack,
  ]);

  const handleRedo = useCallback(async () => {
    if (blockIfReadOnly()) return;
    if (redoStack.length === 0 || isSyncing) return;
    const nextState = redoStack[redoStack.length - 1];
    const previousLocalIds = itemsRef.current.map((item) => item.id);
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, previousStateRef.current]);
    setItems(nextState.items);
    setColumns(nextState.cols);
    await syncInventoryFullStateToDb(nextState.items, nextState.cols, previousLocalIds, {
      blockIfReadOnly,
      setSavingState,
      setIsSyncing,
      showPageNotice,
      onRefreshAfterError: fetchConfigAndInventory,
    });
  }, [
    blockIfReadOnly,
    fetchConfigAndInventory,
    isSyncing,
    itemsRef,
    redoStack,
    setColumns,
    setItems,
    setSavingState,
    showPageNotice,
  ]);

  return {
    undoStack,
    redoStack,
    isSyncing,
    pushHistory,
    markQueuedSave,
    handleUpdateField,
    handleSaveField,
    handleUndo,
    handleRedo,
    setPreviousStateSnapshot,
    sanitizeItemForSync: sanitizeInventoryItemForSync,
  };
}