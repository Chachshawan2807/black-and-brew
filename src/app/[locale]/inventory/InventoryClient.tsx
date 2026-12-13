'use client';

import { PageLoadingState } from '@/components/ui/page-loading-state';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { ClipboardList, ICON_STROKE, Package, PlusCircle, Redo2, Undo2 } from '@/lib/icons';
import {
  INVENTORY_BTN_PRIMARY,
  INVENTORY_BTN_SECONDARY,
  INVENTORY_PASTEL_ACTION,
  INVENTORY_PASTEL_ACTION_PAIR,
  InventoryEmptyState,
  InventoryIconButton,
  InventoryModalHeader,
  InventorySyncStatus,
  DeleteConfirmDialog,
  INVENTORY_FORM_LABEL,
  useInventoryMotion,
} from './_components/inventory-ui-primitives';
import { motion, AnimatePresence } from 'framer-motion';
import { pageHeadingSpring } from '@/lib/motion-presets';
import dynamic from 'next/dynamic';
import {
  fetchFrequentItems,
  deleteInventoryItem,
  recordItemAddHistory,
  reorderInventoryItems,
  saveWithdrawRequiredItemOrder,
} from '@/app/actions/inventory-actions';
import { logClientDataChange } from '@/lib/client-data-change-log';
import { getClientSessionId } from '@/lib/client-session';
import { ensureSupabaseSession } from '@/lib/supabase-session';
import { computePurchaseOrderDerivedState, filterInventoryItemsBySources, getInventoryGridSources, getStockColorClass, mergeInventoryRealtimeUpdate } from '@/lib/inventory-stock';
import { INVENTORY_NOTIFICATION_SOURCES } from '@/lib/inventory-notification-filter';
import { applyWithdrawRequiredItemOrder } from '@/lib/inventory-withdraw-required-items';
import { useInventoryQuickAction } from '@/hooks/use-inventory-quick-action';
import { useMobileBackOverlayStack } from '@/hooks/use-mobile-back-overlay-stack';
import {
  loadFrequentItemsCache,
  saveFrequentItemsCache,
  shouldRefreshFrequentItems,
  touchFrequentItemInCache,
} from '@/lib/inventory-frequent-items';
import { useInventoryGridFilter } from '@/hooks/use-inventory-grid-filter';
import {
  useInventoryGridUndoSave,
  type InventoryGridSnapshot,
} from '@/hooks/use-inventory-grid-undo-save';
import { sanitizeInventoryItemForSync } from '@/lib/inventory/inventory-item-sanitize';
import { normalizeInventoryCountPolicy } from '@/lib/inventory/inventory-grid-display';
import { useInventoryHistory } from '@/hooks/use-inventory-history';
import { preloadInventoryHistoryModal } from '@/lib/preload-inventory-history-modal';
import { preloadWithdrawRequiredItemsModal } from '@/lib/preload-withdraw-required-items-modal';
import { useInventoryRealtime } from '@/contexts/InventoryRealtimeContext';
import { PageStatusBanner } from '@/components/ui/page-status-banner';
import { useTimedPageNotice } from '@/hooks/use-timed-page-notice';
import { InventoryQuickActionBar } from './_components/InventoryQuickActionBar';
import { InventoryModalPortal } from './_components/InventoryModalPortal';
import { InventoryGridSearchBar } from './_components/InventoryGridSearchBar';
import { InventoryGridSourceFilterButton, InventoryGridSourceFilterPanel } from './_components/InventoryGridSourceFilter';
import {
  getInventoryGridEmptyMessage,
  InventoryMobileSortableRow,
  InventorySortableRow,
} from './_components/InventoryGridRows';
import {
  queueOfflineMutation,
  shouldQueueMutationError,
  shouldQueueMutationResult,
} from '@/lib/offline-mutation-client';
import {
  DndContext,
  closestCorners,
  DragEndEvent,
} from '@dnd-kit/core';
import { restrictToWindowEdges } from '@dnd-kit/modifiers';
import {
  arrayMove,
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useSafeDndSensors } from '@/lib/dnd-sensors';
import { cn } from '@/lib/utils';
import { BB_FIELD_INPUT_MUTED, bbPastelClass } from '@/lib/ui-outlined-tokens';
import { shouldShowPageTitle } from '@/lib/sidebar-menu-labels';
import { blurActiveElement } from '@/lib/blur-active-element';
import { useFloatingOverlay } from '@/components/floating/FloatingOverlayContext';
import { INVENTORY_MODAL_Z_CLASS } from '@/lib/floating-action-layout';
import { preloadPurchaseOrdersModal } from '@/lib/preload-purchase-orders-modal';
import { useReadOnly, READ_ONLY_DENY_MSG } from '@/components/providers/AuthProvider';
import { logSupabaseError, resolveActionError, toUserFacingError } from '@/lib/user-facing-error';
import { ExportProgressOverlay } from '@/components/ui/ExportProgressOverlay';
import { HintTooltip } from '@/components/ui/hint-tooltip';
import {
  type InventoryItem,
  type ColumnDef,
  type NewItemFormData,
  type ColumnSettings,
  type InventoryCountPolicy,
  formatNumericFormValue,
  parseNumericFormValue,
  buildColumnsFromSettings,
  parseLocalColumnWidths,
} from './types';
import type { TransactionHistoryRow } from './_components/InventoryHistoryModal';

interface InventoryClientProps {
  initialItems: InventoryItem[];
  initialColumnSettings?: ColumnSettings;
  initialTransactionHistory?: TransactionHistoryRow[];
  initialHistoryHasMore?: boolean;
  initialWithdrawRequiredOrder?: string[];
  locale: string;
}

const PurchaseOrdersModal = dynamic(() => import('./_components/PurchaseOrdersModal'), { ssr: false });

const InventoryHistoryModal = dynamic(
  () =>
    import('./_components/InventoryHistoryModal').then((m) => ({
      default: m.InventoryHistoryModal,
    })),
  { ssr: false },
);

const WithdrawRequiredItemsModal = dynamic(
  () => import('./_components/WithdrawRequiredItemsModal'),
  { ssr: false },
);

const COUNT_POLICY_OPTIONS: Array<{ value: InventoryCountPolicy; label: string; description: string }> = [
  { value: 'exact_count', label: 'ต้องเบิก', description: 'คิดรวมใน Accuracy' },
  { value: 'sufficiency_check', label: 'ไม่ต้องเบิก', description: 'ไม่คิดรวมใน Accuracy' },
];

export default function InventoryClient({
  initialItems,
  initialColumnSettings = null,
  initialTransactionHistory = [],
  initialHistoryHasMore = false,
  initialWithdrawRequiredOrder = [],
}: InventoryClientProps) {
  const isReadOnly = useReadOnly();
  const { notice: pageNotice, showNotice: showPageNotice } = useTimedPageNotice(6000);
  const { overlay: addModalOverlay, panelPhases: addModalPanelPhases } = useInventoryMotion();
  const { isOpen: isFloatingOverlayOpen } = useFloatingOverlay();
  const quickActionFabOpen = isFloatingOverlayOpen('quick-action');
  const { subscribe, refresh } = useInventoryRealtime();

  const blockIfReadOnly = useCallback(() => {
    if (isReadOnly) {
      showPageNotice(READ_ONLY_DENY_MSG);
      return true;
    }
    return false;
  }, [isReadOnly, showPageNotice]);
  const [items, setItems] = useState<InventoryItem[]>(initialItems);
  const itemsRef = useRef(items);
  const undoSnapshotSetterRef = useRef<(snapshot: InventoryGridSnapshot) => void>(() => {});
  const [columns, setColumns] = useState<ColumnDef[]>(() =>
    buildColumnsFromSettings(initialColumnSettings ?? undefined, parseLocalColumnWidths())
  );
  const columnById = useMemo(() => new Map(columns.map((column) => [column.id, column])), [columns]);
  const [gridSearchQuery, setGridSearchQuery] = useState('');
  const [gridSelectedSources, setGridSelectedSources] = useState<string[]>(['all']);
  const [gridSourceFilterExpanded, setGridSourceFilterExpanded] = useState(false);
  const [scrollTargetId, setScrollTargetId] = useState<string | null>(null);
  const isGridSearchActive = gridSearchQuery.trim().length > 0;
  const isGridSourceFilterActive = !gridSelectedSources.includes('all');
  const isGridFilterActive = isGridSearchActive || isGridSourceFilterActive;
  const gridSources = useMemo(() => getInventoryGridSources(items), [items]);
  const sourceFilteredItems = useMemo(
    () => filterInventoryItemsBySources(items, gridSelectedSources),
    [items, gridSelectedSources],
  );
  const { visibleItems } = useInventoryGridFilter(sourceFilteredItems, gridSearchQuery);
  const sortableItemIds = useMemo(
    () => (isGridFilterActive ? visibleItems : items).map((item) => item.id),
    [items, visibleItems, isGridFilterActive],
  );
  const [loading, setLoading] = useState(false);
  const [savingState, setSavingState] = useState<'idle' | 'saving' | 'synced' | 'queued'>('idle');
  const [isDesktopLayout, setIsDesktopLayout] = useState(false);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [showPurchaseOrderModal, setShowPurchaseOrderModal] = useState(false);
  const [showWithdrawRequiredModal, setShowWithdrawRequiredModal] = useState(false);
  const [withdrawRequiredOrder, setWithdrawRequiredOrder] = useState<string[]>(initialWithdrawRequiredOrder);
  const [isSavingWithdrawRequiredOrder, setIsSavingWithdrawRequiredOrder] = useState(false);
  const [isExportingPO, setIsExportingPO] = useState(false);
  const [selectedChannels, setSelectedChannels] = useState<string[]>(['all']);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Add Form State
  const [newItemData, setNewItemData] = useState<NewItemFormData>({});
  const [newItemInsertPosition, setNewItemInsertPosition] = useState<string>('');

  const sensors = useSafeDndSensors();

  const history = useInventoryHistory({
    initialTransactionHistory,
    initialHistoryHasMore,
    resolveItemName: (itemId) => {
      if (!itemId) return undefined;
      return itemsRef.current.find((item) => item.id === itemId)?.name;
    },
  });

  // Quick Entry State
  const [isQuickActionBarOpen, setIsQuickActionBarOpen] = useState(true);
  const [frequentItems, setFrequentItems] = useState(() => loadFrequentItemsCache());

  const quickAction = useInventoryQuickAction({
    items,
    setItems,
    isReadOnly,
    showHistoryModal: history.showHistoryModal,
    onHistoryRefresh: history.refreshHistory,
    notificationSource: INVENTORY_NOTIFICATION_SOURCES.QUICK_ACTION_BAR,
    onBeforeSave: () => setSavingState('saving'),
    onAfterSave: (saved) => {
      blurActiveElement();
      setIsQuickActionBarOpen(false);
      setSavingState('synced');
      setTimeout(() => setSavingState('idle'), 2000);
      if (saved?.id && saved.name) {
        setFrequentItems(touchFrequentItemInCache({ id: saved.id, name: saved.name }));
      }
    },
    onSaveError: () => setSavingState('idle'),
    onUserNotice: showPageNotice,
  });

  const inventoryOverlayLayers = useMemo(
    () => [
      {
        active: quickAction.bulkConfirmOpen,
        dismiss: quickAction.cancelBulkSubmit,
      },
      {
        active: deleteId !== null,
        dismiss: () => setDeleteId(null),
      },
      {
        active: quickAction.transactionDateModalOpen,
        dismiss: quickAction.cancelTransactionDate,
      },
      {
        active: history.showHistoryModal,
        dismiss: () => history.setShowHistoryModal(false),
      },
      {
        active: showWithdrawRequiredModal,
        dismiss: () => setShowWithdrawRequiredModal(false),
      },
      {
        active: showPurchaseOrderModal,
        dismiss: () => setShowPurchaseOrderModal(false),
      },
      {
        active: showAddModal,
        dismiss: () => setShowAddModal(false),
      },
    ],
    [
      quickAction,
      deleteId,
      history,
      showWithdrawRequiredModal,
      showPurchaseOrderModal,
      showAddModal,
    ],
  );

  useMobileBackOverlayStack('inventory-overlay', inventoryOverlayLayers);

  const handleGridSearchEnter = useCallback(() => {
    if (visibleItems.length !== 1) return;
    setScrollTargetId(visibleItems[0]!.id);
  }, [visibleItems]);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const updateLayout = () => setIsDesktopLayout(media.matches);
    updateLayout();
    media.addEventListener('change', updateLayout);
    return () => media.removeEventListener('change', updateLayout);
  }, []);

  useEffect(() => {
    preloadInventoryHistoryModal();
  }, []);

  const { itemsToOrder, poSources, displayedPoItems } = useMemo(
    () => computePurchaseOrderDerivedState(items, selectedChannels),
    [items, selectedChannels],
  );

  const withdrawRequiredItems = useMemo(
    () => applyWithdrawRequiredItemOrder(items, withdrawRequiredOrder),
    [items, withdrawRequiredOrder],
  );

  const handleWithdrawRequiredReorder = useCallback(async (orderedIds: string[]) => {
    if (blockIfReadOnly()) return;

    const rollbackOrder = withdrawRequiredOrder;
    setWithdrawRequiredOrder(orderedIds);
    setIsSavingWithdrawRequiredOrder(true);

    try {
      const result = await saveWithdrawRequiredItemOrder(orderedIds);
      if (!result.success) {
        throw new Error(
          resolveActionError(result.error, 'บันทึกลำดับไม่สำเร็จ กรุณาลองใหม่'),
        );
      }
    } catch (error) {
      console.error('[handleWithdrawRequiredReorder]', error);
      setWithdrawRequiredOrder(rollbackOrder);
      showPageNotice(toUserFacingError(error, 'บันทึกลำดับไม่สำเร็จ กรุณาลองใหม่'));
    } finally {
      setIsSavingWithdrawRequiredOrder(false);
    }
  }, [blockIfReadOnly, withdrawRequiredOrder, showPageNotice]);

  const exportPOImage = async () => {
    const element = document.getElementById('blackandbrew-po-table-export');
    if (!element) return;
    try {
      setIsExportingPO(true);
      const { capturePurchaseOrderAsPng, downloadPngBlob } = await import('@/lib/purchase-order-export-capture');
      const blob = await capturePurchaseOrderAsPng(element, {
        filter: (node: HTMLElement) => node?.id !== 'po-action-buttons',
      });
      const channelSuffix = selectedChannels.includes('all')
        ? 'All'
        : selectedChannels.join('-');
      downloadPngBlob(
        blob,
        `PurchaseOrders-${channelSuffix}-${new Date().toISOString().split('T')[0]}.png`,
      );
    } catch (err) {
      console.error('Failed to export PO image:', err);
    } finally {
      setIsExportingPO(false);
    }
  };

  async function loadFrequentItems() {
    const res = await fetchFrequentItems();
    if (res.success && res.data) {
      setFrequentItems(res.data);
      saveFrequentItemsCache(res.data);
    }
  }

  useEffect(() => {
    if (shouldRefreshFrequentItems()) {
      void loadFrequentItems(); // eslint-disable-line react-hooks/set-state-in-effect -- mount refresh when frequent-items cache is stale
    }
  }, []);

  useEffect(() => {
    // Debounce realtime events to coalesce rapid-fire updates
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let pendingPayloads: any[] = [];

    const unsubscribe = subscribe((payload) => {
      pendingPayloads.push(payload);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const payloads = pendingPayloads;
        pendingPayloads = [];
        setItems((prev) => {
          let next = prev;
          for (const p of payloads) {
            if (p.eventType === 'INSERT') {
              if (!next.find((i) => i.id === p.new.id)) {
                next = [...next, p.new as InventoryItem];
              }
            } else if (p.eventType === 'UPDATE') {
              next = next.map((item) =>
                item.id === p.new.id
                  ? mergeInventoryRealtimeUpdate(item, p.new as InventoryItem)
                  : item,
              );
            } else if (p.eventType === 'DELETE') {
              next = next.filter((item) => item.id !== p.old.id);
            }
          }
          return next;
        });
      }, 100);
    });

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubscribe();
    };
  }, [subscribe]);

  useEffect(() => {
    if (loading || typeof window === 'undefined') return;
    const highlightId = new URLSearchParams(window.location.search).get('highlight');
    if (!highlightId) return;
    const el = document.querySelector(`[data-inventory-item-id="${highlightId}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-amber-500/50');
    const timer = window.setTimeout(() => {
      el.classList.remove('ring-2', 'ring-amber-500/50');
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [loading, items]);

  useEffect(() => {
    if (!scrollTargetId || typeof window === 'undefined') return;
    const el = document.querySelector(`[data-inventory-item-id="${scrollTargetId}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-amber-500/50');
    const timer = window.setTimeout(() => {
      el.classList.remove('ring-2', 'ring-amber-500/50');
      setScrollTargetId(null);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [scrollTargetId, visibleItems]);

  const fetchConfigAndInventory = useCallback(async () => {
    try {
      await ensureSupabaseSession();
      const [configRes, loadedItems] = await Promise.all([
        supabase.from('inventory_config').select('settings').eq('id', 'column_labels').single(),
        refresh(),
      ]);

      const sanitizedLoadedItems = loadedItems.map((item) =>
        sanitizeInventoryItemForSync(item as InventoryItem),
      );
      setItems(sanitizedLoadedItems);

      const localWidths = parseLocalColumnWidths();
      const loadedCols = buildColumnsFromSettings(
        configRes.data?.settings as ColumnSettings | undefined,
        localWidths,
      );
      if (configRes.data?.settings?.order && configRes.data.settings.labels) {
        setColumns(loadedCols);
      }

      undoSnapshotSetterRef.current({ items: sanitizedLoadedItems, cols: loadedCols });
    } catch (err: unknown) {
      logSupabaseError('fetchConfigAndInventory', err);
      showPageNotice(toUserFacingError(err, 'โหลดข้อมูลคลังไม่สำเร็จ กรุณาลองใหม่'));
    } finally {
      setLoading(false);
    }
  }, [refresh, showPageNotice]);

  const gridUndo = useInventoryGridUndoSave({
    items,
    columns,
    setItems,
    setColumns,
    itemsRef,
    initialSnapshot: { items: initialItems, cols: columns },
    blockIfReadOnly,
    setSavingState,
    showPageNotice,
    fetchConfigAndInventory,
  });

  useEffect(() => {
    undoSnapshotSetterRef.current = gridUndo.setPreviousStateSnapshot;
  }, [gridUndo.setPreviousStateSnapshot]);

  const {
    pushHistory,
    markQueuedSave,
    handleUpdateField,
    handleSaveField,
    handleUndo,
    handleRedo,
    undoStack,
    redoStack,
    isSyncing,
  } = gridUndo;

  const handleOpenPurchaseOrders = useCallback(() => {
    preloadPurchaseOrdersModal();
    setShowPurchaseOrderModal(true);
  }, []);

  const handleOpenAddItem = useCallback(() => {
    setShowAddModal(true);
  }, []);

  const closeAddItemModal = useCallback(() => {
    setShowAddModal(false);
    setNewItemInsertPosition('');
  }, []);

  async function handleAddItemSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (blockIfReadOnly()) return;
    pushHistory();

    // Determine insertion position
    const rawPos = newItemInsertPosition === '' ? items.length + 1 : Number(newItemInsertPosition);
    const insertPos = isNaN(rawPos) ? items.length + 1 : Math.max(1, Math.min(items.length + 1, rawPos));
    const isAppend = insertPos >= items.length + 1;

    const newItem = {
      name: newItemData.name || '',
      stock: parseNumericFormValue(newItemData.stock),
      order_qty: parseNumericFormValue(newItemData.order_qty),
      order_point: parseNumericFormValue(newItemData.order_point),
      target_stock: parseNumericFormValue(newItemData.target_stock),
      unit: newItemData.unit || '',
      source: newItemData.source || '',
      count_policy: normalizeInventoryCountPolicy(newItemData.count_policy),
      sort_order: insertPos
    };

    const tempId = crypto.randomUUID();

    // Optimistic update: pre-compute renumbered array so we have it for DB sync
    let renumberedItems: InventoryItem[];
    if (isAppend) {
      renumberedItems = [...items, { ...newItem, id: tempId } as InventoryItem];
    } else {
      const sorted = [...items].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
      sorted.splice(insertPos - 1, 0, { ...newItem, id: tempId } as InventoryItem);
      renumberedItems = sorted.map((item, idx) => ({ ...item, sort_order: idx + 1 }));
    }

    setItems(renumberedItems);
    setShowAddModal(false);
    setNewItemData({});
    setNewItemInsertPosition('');

    try {
      setSavingState('saving');

      if (isAppend) {
        // Original append path: trust DB max sort_order to avoid race conditions
        const { data: maxOrderData, error: maxOrderErr } = await supabase
          .from('inventory_items')
          .select('sort_order')
          .order('sort_order', { ascending: false })
          .limit(1)
          .maybeSingle();

        const nextSortOrder = (maxOrderErr || !maxOrderData) ? insertPos : (maxOrderData.sort_order || 0) + 1;
        const dbNewItem = { ...newItem, sort_order: nextSortOrder };

        const { data, error } = await supabase
          .from('inventory_items')
          .insert([dbNewItem])
          .select()
          .single();

        if (error) throw error;
        setItems(prev => prev.map(item => item.id === tempId ? data : item));
        logClientDataChange({
          action: 'CREATE',
          module: 'inventory',
          entityType: 'inventory_item',
          entityId: data.id,
          entityLabel: data.name,
          after: data,
          metadata: {
            notificationSource: INVENTORY_NOTIFICATION_SOURCES.WAREHOUSE_GRID,
            notificationContext: 'inventory',
          },
        });
        const historyRes = await recordItemAddHistory(data.id, Number(data.stock ?? 0), data.name);
        if (!historyRes.success) {
          console.error('[handleAddItemSubmit] recordItemAddHistory:', historyRes.error);
        } else if (history.showHistoryModal) {
          await history.refreshHistory();
        }
      } else {
        // Insert-at-position path: insert new item, then sync all displaced sort_orders
        const newItemSortOrder = renumberedItems.find(i => i.id === tempId)?.sort_order ?? insertPos;
        const dbNewItem = { ...newItem, sort_order: newItemSortOrder };

        const { data, error } = await supabase
          .from('inventory_items')
          .insert([dbNewItem])
          .select()
          .single();

        if (error) throw error;

        // Replace tempId with real DB id, preserve sort_order from renumbered list
        const finalItems = renumberedItems.map(i =>
          i.id === tempId ? { ...data, sort_order: i.sort_order } : i
        );
        setItems(finalItems);

        // Sync all sort_orders to Supabase (renumbered items that were displaced)
        const { error: upsertError } = await supabase.from('inventory_items').upsert(
          finalItems.map(i => ({ id: i.id, sort_order: i.sort_order }))
        );
        if (upsertError) throw upsertError;
        logClientDataChange({
          action: 'CREATE',
          module: 'inventory',
          entityType: 'inventory_item',
          entityId: data.id,
          entityLabel: data.name,
          after: data,
          metadata: {
            insertPosition: insertPos,
            notificationSource: INVENTORY_NOTIFICATION_SOURCES.WAREHOUSE_GRID,
            notificationContext: 'inventory',
          },
        });
        const historyRes = await recordItemAddHistory(data.id, Number(data.stock ?? 0), data.name);
        if (!historyRes.success) {
          console.error('[handleAddItemSubmit] recordItemAddHistory:', historyRes.error);
        } else if (history.showHistoryModal) {
          await history.refreshHistory();
        }
      }

      setSavingState('synced');
      setTimeout(() => setSavingState('idle'), 2000);
    } catch (err: unknown) {
      logSupabaseError('handleAddItemSubmit', err);
      showPageNotice(toUserFacingError(err, 'ไม่สามารถเพิ่มรายการได้ กรุณาลองใหม่'));
      setItems(prev => prev.filter(item => item.id !== tempId));
      setSavingState('idle');
    }
  }

  async function executeDelete() {
    if (blockIfReadOnly()) return;
    if (!deleteId) return;
    pushHistory();
    setItems(prev => prev.filter(item => item.id !== deleteId));
    setDeleteId(null);

    try {
      setSavingState('saving');
      /**
       * PPR-Friendly Update: 
       * Revalidate path to sync server state while keeping local filtering for Zero CLS.
       */
      const res = await deleteInventoryItem(deleteId, {
        clientSessionId: getClientSessionId(),
        notificationSource: INVENTORY_NOTIFICATION_SOURCES.WAREHOUSE_GRID,
        notificationContext: 'inventory',
      });
      if (!res.success) {
        throw new Error(resolveActionError(res.error, 'ลบรายการไม่สำเร็จ กรุณาลองใหม่'));
      }

      if (history.showHistoryModal) {
        await history.refreshHistory();
      }

      setSavingState('synced');
      setTimeout(() => setSavingState('idle'), 2000);
    } catch (err: unknown) {
      logSupabaseError('executeDelete', err);
      showPageNotice(toUserFacingError(err, 'ลบรายการไม่สำเร็จ กรุณาลองใหม่'));
      fetchConfigAndInventory();
    }
  }

  const handleFocus = useCallback(() => {
    pushHistory();
  }, [pushHistory]);

  async function handleDragEndRows(event: DragEndEvent) {
    if (blockIfReadOnly()) return;
    if (isGridFilterActive) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const rollbackItems = [...items];
    const oldIndex = items.findIndex((i) => i.id === active.id);
    const overIndex = over ? items.findIndex((i) => i.id === over.id) : -1;

    // Zero Latency Local Update
    const newItems = arrayMove(items, oldIndex, overIndex);
    const updatedItems = newItems.map((item, index) => ({ ...item, sort_order: index + 1 }));
    setItems(updatedItems);
    setSavingState('saving');

    // Background Sync
    try {
      const result = await reorderInventoryItems(
        updatedItems.map(item => ({ id: item.id, sort_order: item.sort_order })),
        {
          clientSessionId: getClientSessionId(),
        },
      );
      if (!result.success) {
        if (shouldQueueMutationResult(result)) {
          await queueOfflineMutation({
            kind: 'inventory_reorder',
            sortOrders: updatedItems.map((item) => ({
              id: item.id,
              sort_order: item.sort_order,
            })),
            clientSessionId: getClientSessionId(),
          });
          markQueuedSave();
          return;
        }
        throw new Error(
          resolveActionError(result.error, 'บันทึกลำดับไม่สำเร็จ กรุณาลองใหม่'),
        );
      }
      setSavingState('synced');
      setTimeout(() => setSavingState('idle'), 2000);
    } catch (err) {
      if (shouldQueueMutationError(err)) {
        await queueOfflineMutation({
          kind: 'inventory_reorder',
          sortOrders: updatedItems.map((item) => ({
            id: item.id,
            sort_order: item.sort_order,
          })),
          clientSessionId: getClientSessionId(),
        });
        markQueuedSave();
        return;
      }
      console.error('World-Class DND Rollback (Inventory):', err);
      setItems(rollbackItems);
      setSavingState('idle');
      showPageNotice(toUserFacingError(err, 'บันทึกลำดับไม่สำเร็จ กรุณาลองใหม่'));
    }
  }

  if (loading) {
    return <PageLoadingState label="กำลังซิงค์ข้อมูล..." />;
  }

  return (
    <>
      <div className="flex-1 w-full max-w-full bg-transparent text-foreground font-normal antialiased bb-transition flex flex-col items-center md:items-start p-4 md:p-8 overflow-x-hidden">
        <div className="w-full max-w-7xl mx-auto flex flex-col items-stretch md:items-stretch">
          {shouldShowPageTitle('คลังสินค้า') ? (
            <div className="w-full flex flex-col items-center mb-8 text-center">
              <motion.h1
                initial={pageHeadingSpring.initial}
                animate={pageHeadingSpring.animate}
                transition={pageHeadingSpring.transition}
                className="text-3xl font-normal tracking-[0.2em] text-foreground uppercase"
              >
                คลังสินค้า
              </motion.h1>
            </div>
          ) : null}

          <div className="w-full flex flex-row items-center justify-between mb-2 md:mb-8 gap-2 md:gap-4 md:px-2">
            <InventorySyncStatus state={savingState} className="min-h-0 min-w-0 shrink" />

            <div className="flex w-fit shrink-0 items-center gap-2 md:border md:border-border/60 md:rounded-2xl md:bg-card/50 md:p-1">
              <InventoryIconButton
                onClick={handleUndo}
                disabled={isReadOnly || undoStack.length === 0 || isSyncing}
                active={undoStack.length > 0 && !isSyncing}
                label="ย้อนกลับ"
              >
                <Undo2 className="w-4 h-4" strokeWidth={ICON_STROKE} />
              </InventoryIconButton>
              <InventoryIconButton
                onClick={handleRedo}
                disabled={isReadOnly || redoStack.length === 0 || isSyncing}
                active={redoStack.length > 0 && !isSyncing}
                label="ทำซ้ำ"
              >
                <Redo2 className="w-4 h-4" strokeWidth={ICON_STROKE} />
              </InventoryIconButton>
            </div>
          </div>

          <div className="mb-8 sticky top-4 md:top-8 z-[50] space-y-3">
            {isQuickActionBarOpen && !quickActionFabOpen ? (
              <InventoryQuickActionBar
                quickSearch={quickAction.quickSearch}
                setQuickSearch={quickAction.setQuickSearch}
                quickQty={quickAction.quickQty}
                setQuickQty={quickAction.setQuickQty}
                quickType={quickAction.quickType}
                setQuickType={quickAction.setQuickType}
                isSearchFocused={quickAction.isSearchFocused}
                setIsSearchFocused={quickAction.setIsSearchFocused}
                filteredItems={quickAction.filteredItems}
                selectedQuickItem={quickAction.selectedQuickItem}
                quickBadgeStyles={quickAction.quickBadgeStyles}
                frequentItems={frequentItems}
                itemsToOrderCount={itemsToOrder.length}
                isQuickPending={quickAction.isQuickPending}
                isReadOnly={isReadOnly}
                onSubmit={quickAction.handleQuickSubmit}
                onOpenPurchaseOrder={handleOpenPurchaseOrders}
                onOpenAddItem={handleOpenAddItem}
                onOpenHistory={history.handleOpenHistory}
                onPreloadPurchaseOrder={preloadPurchaseOrdersModal}
                onPreloadHistory={preloadInventoryHistoryModal}
                bulkMode={quickAction.bulkMode}
                onBulkModeChange={quickAction.setBulkMode}
                bulkQueue={quickAction.bulkQueue}
                bulkPreviews={quickAction.bulkPreviews}
                bulkSubmitReady={quickAction.bulkSubmitReady}
                onSelectBulkItem={quickAction.selectBulkQuickItem}
                onAddBulkFromSearch={quickAction.addBulkItemFromSearch}
                onRemoveBulkItem={quickAction.removeBulkItem}
                onBulkLineQtyChange={quickAction.setBulkLineQty}
                onClearBulkQueue={quickAction.clearBulkQueue}
                bulkConfirmOpen={quickAction.bulkConfirmOpen}
                bulkQuickType={quickAction.bulkQuickType}
                onConfirmBulkSubmit={quickAction.confirmBulkSubmit}
                onCancelBulkSubmit={quickAction.cancelBulkSubmit}
                backfillMode={quickAction.backfillMode}
                onBackfillModeChange={quickAction.setBackfillMode}
                transactionDateModalOpen={quickAction.transactionDateModalOpen}
                transactionDate={quickAction.transactionDate}
                onTransactionDateChange={quickAction.setTransactionDate}
                transactionDateReason={quickAction.transactionDateReason}
                onConfirmTransactionDate={quickAction.confirmTransactionDate}
                onCancelTransactionDate={quickAction.cancelTransactionDate}
              />
            ) : !quickActionFabOpen ? (
              <button
                type="button"
                onClick={() => setIsQuickActionBarOpen(true)}
                aria-expanded={false}
                className="group w-full min-h-[44px] rounded-2xl border border-border bg-card px-4 py-3 text-sm text-foreground bb-shadow-sm bb-transition hover:bg-muted/50 active:scale-[0.99] motion-reduce:active:scale-100 inline-flex items-center justify-center gap-2 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15"
              >
                <Package className="w-4 h-4 text-muted-foreground bb-transition group-hover:text-foreground" strokeWidth={ICON_STROKE} aria-hidden />
                เปิด Quick Action
              </button>
            ) : null}
            <div className="flex flex-col gap-2 w-full min-w-0">
              <div className="flex flex-row gap-2 w-full min-w-0 sm:w-auto sm:self-end">
                {gridSources.length > 0 ? (
                  <InventoryGridSourceFilterButton
                    filteredCount={sourceFilteredItems.length}
                    expanded={gridSourceFilterExpanded}
                    onExpandedChange={setGridSourceFilterExpanded}
                    isActive={isGridSourceFilterActive}
                  />
                ) : null}
                <HintTooltip tip="ดูรายการสินค้าประเภทต้องเบิกทั้งหมด">
                  <button
                    type="button"
                    onClick={() => setShowWithdrawRequiredModal(true)}
                    onMouseEnter={preloadWithdrawRequiredItemsModal}
                    onFocus={preloadWithdrawRequiredItemsModal}
                    aria-haspopup="dialog"
                    aria-label="รายการสินค้าที่ต้องเบิก"
                    className={cn(
                      INVENTORY_PASTEL_ACTION,
                      INVENTORY_PASTEL_ACTION_PAIR,
                      bbPastelClass('bg-[#dbeafe]'),
                    )}
                  >
                    <ClipboardList className="w-4 h-4 shrink-0" strokeWidth={1.5} aria-hidden />
                    <span className="min-w-0 text-center">รายการที่ต้องเบิก</span>
                    <span className={cn(bbPastelClass('bg-[#bfdbfe]/60'), 'shrink-0 rounded-full px-1.5 sm:px-2 py-0.5 text-[10px] sm:text-[11px] tabular-nums')}>
                      {withdrawRequiredItems.length}
                    </span>
                  </button>
                </HintTooltip>
              </div>
              <InventoryGridSearchBar
                gridSearchQuery={gridSearchQuery}
                setGridSearchQuery={setGridSearchQuery}
                filteredCount={visibleItems.length}
                totalCount={sourceFilteredItems.length}
                onEnter={handleGridSearchEnter}
              />
              {gridSources.length > 0 ? (
                <InventoryGridSourceFilterPanel
                  items={items}
                  sources={gridSources}
                  selectedSources={gridSelectedSources}
                  onSelectedSourcesChange={setGridSelectedSources}
                  filteredCount={sourceFilteredItems.length}
                  expanded={gridSourceFilterExpanded}
                  onExpandedChange={setGridSourceFilterExpanded}
                />
              ) : null}
            </div>
          </div>

          <div className={cn(isReadOnly && 'pointer-events-none opacity-60')}>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCorners}
            onDragEnd={handleDragEndRows}
            modifiers={[restrictToWindowEdges]}
          >
            {isDesktopLayout ? (
            <div className="w-full pb-6">
              {items.length === 0 ? (
                <InventoryEmptyState
                  icon={<Package className="w-8 h-8" strokeWidth={ICON_STROKE} />}
                  message='ไม่มีข้อมูลสินค้าในระบบ กรุณากด "เพิ่มสินค้า" นะคะ'
                />
              ) : visibleItems.length === 0 ? (
                <InventoryEmptyState
                  icon={<Package className="w-8 h-8" strokeWidth={ICON_STROKE} />}
                  message={getInventoryGridEmptyMessage(gridSearchQuery, isGridSourceFilterActive, gridSelectedSources)}
                />
              ) : (
                <SortableContext items={sortableItemIds} strategy={verticalListSortingStrategy}>
                  <div className="space-y-3">
                    {visibleItems.map((item, index) => (
                      <InventorySortableRow
                        key={item.id}
                        item={item}
                        index={index}
                        columnById={columnById}
                        handleUpdateField={handleUpdateField}
                        handleSaveField={handleSaveField}
                        requestDelete={setDeleteId}
                        handleFocus={handleFocus}
                        totalItems={items.length}
                        dragDisabled={isGridFilterActive}
                      />
                    ))}
                  </div>
                </SortableContext>
              )}
            </div>
            ) : (
            <div className="w-full space-y-4 mb-8">
              {items.length === 0 ? (
                <InventoryEmptyState
                  icon={<Package className="w-8 h-8" strokeWidth={ICON_STROKE} />}
                  message='ไม่มีข้อมูลสินค้าในระบบ กรุณากด "เพิ่มสินค้า" นะคะ'
                />
              ) : visibleItems.length === 0 ? (
                <InventoryEmptyState
                  icon={<Package className="w-8 h-8" strokeWidth={ICON_STROKE} />}
                  message={getInventoryGridEmptyMessage(gridSearchQuery, isGridSourceFilterActive, gridSelectedSources)}
                />
              ) : (
                <SortableContext items={sortableItemIds} strategy={verticalListSortingStrategy}>
                  <div className="space-y-3">
                    {visibleItems.map((item, index) => (
                      <InventoryMobileSortableRow
                        key={item.id}
                        item={item}
                        index={index}
                        totalItems={items.length}
                        columnById={columnById}
                        handleUpdateField={handleUpdateField}
                        handleSaveField={handleSaveField}
                        requestDelete={setDeleteId}
                        handleFocus={handleFocus}
                        getStockColorClass={getStockColorClass}
                        dragDisabled={isGridFilterActive}
                      />
                    ))}
                  </div>
                </SortableContext>
              )}
            </div>
            )}
          </DndContext>
          </div>
        </div>
      </div>

      {/* Add Modal */}
      <AnimatePresence>
        {showAddModal && (
          <InventoryModalPortal>
          <motion.div
            initial={addModalOverlay.initial}
            animate={addModalOverlay.animate}
            exit={addModalOverlay.exit}
            transition={addModalOverlay.transition}
            className={cn(
              'fixed inset-0 flex items-center justify-center bg-black/20 backdrop-blur-sm p-4 max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]',
              INVENTORY_MODAL_Z_CLASS,
            )}
            onClick={closeAddItemModal}
          >
          <motion.div
            variants={addModalPanelPhases}
            initial="initial"
            animate="animate"
            exit="exit"
            className="relative bg-card border border-border rounded-2xl bb-shadow-xl w-full max-w-xl max-h-[min(90vh,calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-2rem))] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="inventory-inline-add-title"
          >
            <InventoryModalHeader
              icon={<PlusCircle className="h-5 w-5" strokeWidth={ICON_STROKE} />}
              title="เพิ่มรายการใหม่"
              titleId="inventory-inline-add-title"
              onClose={closeAddItemModal}
              sheet={false}
              className="px-6 py-4 bg-card"
            />
              <form onSubmit={handleAddItemSubmit} className="p-6 overflow-y-auto bb-smooth-scroll flex-1 min-h-0 overscroll-y-contain">
                <div className="grid grid-cols-2 gap-x-6 gap-y-4">
                  <div className="col-span-2 flex flex-col gap-1.5">
                    <label className={INVENTORY_FORM_LABEL}>ชื่อรายการ</label>
                    <input
                      required
                      name="new-item-name"
                      value={newItemData.name || ''}
                      onChange={e => setNewItemData(prev => ({ ...prev, name: e.target.value }))}
                      className="w-full h-11 px-4 bg-background border border-border focus:border-foreground/30 focus-visible:ring-1 focus-visible:ring-foreground/10 rounded-2xl text-base md:text-sm font-normal text-foreground outline-none bb-transition"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[12px] font-normal text-muted-foreground ml-1">คงเหลือ</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      name="new-item-stock"
                      value={formatNumericFormValue(newItemData.stock)}
                      onChange={e => {
                        let val = e.target.value.replace(/[^0-9.]/g, '');
                        if (val.length > 1 && val.startsWith('0') && !val.startsWith('0.')) val = val.replace(/^0+/, '');
                        setNewItemData(prev => ({ ...prev, stock: val }));
                      }}
                      className={BB_FIELD_INPUT_MUTED}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[12px] font-normal text-muted-foreground ml-1">หน่วย</label>
                    <input
                      name="new-item-unit"
                      value={newItemData.unit === null || newItemData.unit === undefined ? '' : newItemData.unit}
                      onChange={e => setNewItemData(prev => ({ ...prev, unit: e.target.value }))}
                      className={BB_FIELD_INPUT_MUTED}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[12px] font-normal text-muted-foreground ml-1">จุดสั่งซื้อ</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      name="new-item-order-point"
                      value={formatNumericFormValue(newItemData.order_point)}
                      onChange={e => {
                        let val = e.target.value.replace(/[^0-9.]/g, '');
                        if (val.length > 1 && val.startsWith('0') && !val.startsWith('0.')) val = val.replace(/^0+/, '');
                        setNewItemData(prev => ({ ...prev, order_point: val }));
                      }}
                      className={BB_FIELD_INPUT_MUTED}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[12px] font-normal text-muted-foreground ml-1">จำนวนที่ต้องมี</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      name="new-item-target-stock"
                      value={formatNumericFormValue(newItemData.target_stock)}
                      onChange={e => {
                        let val = e.target.value.replace(/[^0-9.]/g, '');
                        if (val.length > 1 && val.startsWith('0') && !val.startsWith('0.')) val = val.replace(/^0+/, '');
                        setNewItemData(prev => ({ ...prev, target_stock: val }));
                      }}
                      className={BB_FIELD_INPUT_MUTED}
                    />
                  </div>

                  <div className="col-span-2 flex flex-col gap-1.5">
                    <label className="text-[12px] font-normal text-muted-foreground ml-1">ช่องทางสั่งซื้อ</label>
                    <input
                      name="new-item-source"
                      value={newItemData.source === null || newItemData.source === undefined ? '' : newItemData.source}
                      onChange={e => setNewItemData(prev => ({ ...prev, source: e.target.value }))}
                      className={BB_FIELD_INPUT_MUTED}
                    />
                  </div>

                  <fieldset className="col-span-2 flex flex-col gap-2">
                    <legend className="text-[12px] font-normal text-muted-foreground ml-1">วิธีตรวจนับ</legend>
                    <div className="grid grid-cols-2 gap-2">
                      {COUNT_POLICY_OPTIONS.map((option) => {
                        const currentPolicy = normalizeInventoryCountPolicy(newItemData.count_policy);
                        return (
                          <label
                            key={option.value}
                            className={cn(
                              'flex min-h-12 cursor-pointer flex-col justify-center rounded-2xl border px-3 py-2 text-sm transition-colors',
                              currentPolicy === option.value
                                ? option.value === 'exact_count'
                                  ? bbPastelClass('bg-[#dbeafe]')
                                  : bbPastelClass('bg-[#f8d7da]')
                                : 'border-border bg-muted text-foreground hover:bg-card',
                            )}
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="radio"
                                name="new-item-count-policy"
                                checked={currentPolicy === option.value}
                                onChange={() => setNewItemData(prev => ({ ...prev, count_policy: option.value }))}
                                className="accent-current"
                              />
                              <span>{option.label}</span>
                            </span>
                            <span className="mt-0.5 text-[11px] opacity-65">{option.description}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>

                  <div className="col-span-2 flex flex-col gap-1.5">
                    <label className="text-[12px] font-normal text-muted-foreground ml-1 flex items-center gap-1">
                      แทรกที่ลำดับ
                      <span className="text-muted-foreground/70">(ค่าเริ่มต้น: ท้ายสุด = {items.length + 1})</span>
                    </label>
                    <input
                      data-testid="insert-position-input"
                      type="text"
                      inputMode="numeric"
                      name="new-item-insert-position"
                      placeholder={String(items.length + 1)}
                      value={newItemInsertPosition}
                      onChange={e => {
                        let v = e.target.value.replace(/[^0-9]/g, '');
                        v = v.replace(/^0+(?=\d)/, '');
                        setNewItemInsertPosition(v);
                      }}
                      className={BB_FIELD_INPUT_MUTED}
                    />
                  </div>
                </div>
                <div className="mt-8 flex gap-3">
                  <button type="button" onClick={closeAddItemModal} className={cn(INVENTORY_BTN_SECONDARY, 'flex-1 py-3')}>
                    ยกเลิก
                  </button>
                  <button type="submit" className={cn(INVENTORY_BTN_PRIMARY, 'flex-1 py-3 bb-shadow-sm')}>
                    บันทึกข้อมูล
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
          </InventoryModalPortal>
        )}
      </AnimatePresence>

      {/* Delete Confirm Alert */}
      <AnimatePresence>
        {deleteId && (
          <DeleteConfirmDialog deleteId={deleteId} onCancel={() => setDeleteId(null)} onConfirm={executeDelete} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {history.showHistoryModal && (
          <InventoryHistoryModal
            transactionHistory={history.transactionHistory}
            onClose={() => history.setShowHistoryModal(false)}
            historyTypeFilter={history.historyTypeFilter}
            onTypeFilterChange={history.handleHistoryTypeFilterChange}
            onLoadMore={history.handleLoadMoreHistory}
            hasMoreHistory={history.hasMoreHistory}
            isHistoryLoading={history.isHistoryLoading}
            isHistoryRefreshing={history.isHistoryRefreshing}
            historySearchQuery={history.historySearchQuery}
            onSearchQueryChange={history.handleHistorySearchQueryChange}
            historyLoadError={history.historyLoadError}
          />
        )}
      </AnimatePresence>


      <AnimatePresence>
        {showWithdrawRequiredModal && (
          <WithdrawRequiredItemsModal
            items={withdrawRequiredItems}
            onClose={() => setShowWithdrawRequiredModal(false)}
            onReorder={handleWithdrawRequiredReorder}
            isReadOnly={isReadOnly}
            isSaving={isSavingWithdrawRequiredOrder}
          />
        )}
      </AnimatePresence>

      {/* Purchase Orders Modal */}
      <AnimatePresence>
        {showPurchaseOrderModal && (
          <PurchaseOrdersModal
            onClose={() => setShowPurchaseOrderModal(false)}
            exportPOImage={exportPOImage}
            selectedChannels={selectedChannels}
            setSelectedChannels={setSelectedChannels}
            itemsToOrder={itemsToOrder}
            poSources={poSources}
            displayedPoItems={displayedPoItems}
            getStockColorClass={getStockColorClass}
          />
        )}
      </AnimatePresence>

      <PageStatusBanner message={pageNotice} />

      <ExportProgressOverlay
        visible={isExportingPO}
        title="กำลังบันทึกรูปภาพ"
        subtitle="กำลังจัดรายการสั่งซื้อ..."
      />

      {/* Hidden Export Purchase Orders Table */}
      {(showPurchaseOrderModal || isExportingPO) && (
        <div style={{ position: 'absolute', left: '-9999px', top: '-9999px' }}>
          <PurchaseOrdersModal
            isExportMode={true}
            selectedChannels={selectedChannels}
            setSelectedChannels={() => {}}
            itemsToOrder={itemsToOrder}
            poSources={poSources}
            displayedPoItems={displayedPoItems}
            getStockColorClass={getStockColorClass}
          />
        </div>
      )}
    </>
  );
}
