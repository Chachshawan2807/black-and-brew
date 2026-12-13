'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteManagementHistoryRange,
  fetchManagementHistoryPage,
  saveManagementHistoryRange,
} from '@/app/actions/shift-actions';
import {
  DEFAULT_SCHEDULE_MGMT_HISTORY_COLUMNS,
  type ScheduleMgmtHistoryColumnDef,
} from '@/lib/schedule/schedule-grid-constants';
import {
  computeMgmtHistoryColumnWidths,
  formatMgmtHistoryDateRange,
  MGMT_HISTORY_COL_WIDTHS_STORAGE_KEY,
  sumMgmtHistoryColumnWidthsPx,
} from '@/lib/schedule/mgmt-history-column-widths';
import {
  applyManagementSaveToRawShifts,
  buildManagementDateRange,
  groupManagementHistoryShifts,
  mergeManagementHistoryShiftPages,
  MGMT_HISTORY_FIRST_PAINT_PAGES,
  MGMT_HISTORY_MAX_CHAINED_PAGES,
  removeManagementHistoryGroupFromRawShifts,
  shouldContinueMgmtHistoryPagination,
  type ManagementHistoryItem,
  type ManagementHistoryShiftRow,
} from '@/lib/schedule/mgmt-history';
import type { ShiftTypeDisplay } from '@/lib/shift-type-config';
import { resolveActionError, toUserFacingError } from '@/lib/user-facing-error';
import { supabase } from '@/lib/supabase';
import type { Profile, Shift } from '@/types';

type ShiftWithJoinedProfile = Shift & {
  profiles?: Profile | Profile[] | null;
  profile_id?: string;
};

export interface ScheduleManagementFormState {
  employeeId: string;
  shiftType: string;
  startDate: string;
  endDate: string;
  remark: string;
}

const EMPTY_MANAGEMENT_FORM: ScheduleManagementFormState = {
  employeeId: '',
  shiftType: '6:30',
  startDate: '',
  endDate: '',
  remark: '',
};

export interface UseScheduleManagementModalOptions {
  profiles: Profile[];
  orderedProfileIds: string[];
  shiftTypes: ShiftTypeDisplay[];
  shifts: Shift[];
  setShifts: React.Dispatch<React.SetStateAction<Shift[]>>;
  weekDays: string[];
  loading: boolean;
  setLoading: (loading: boolean) => void;
  blockIfReadOnly: () => boolean;
  showPageNotice: (message: string) => void;
  pushToHistory: (
    currentProfiles: Profile[],
    currentOrder: string[],
    currentShifts: Shift[],
  ) => void;
}

export function useScheduleManagementModal({
  profiles,
  orderedProfileIds,
  shiftTypes,
  shifts,
  setShifts,
  weekDays,
  loading,
  setLoading,
  blockIfReadOnly,
  showPageNotice,
  pushToHistory,
}: UseScheduleManagementModalOptions) {
  const [mgmtColumns, setMgmtColumns] = useState<ScheduleMgmtHistoryColumnDef[]>(
    DEFAULT_SCHEDULE_MGMT_HISTORY_COLUMNS,
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteHistoryItem, setConfirmDeleteHistoryItem] =
    useState<ManagementHistoryItem | null>(null);
  const [editingHistoryId, setEditingHistoryId] = useState<string | null>(null);
  const [originalHistoryRange, setOriginalHistoryRange] = useState<{
    employeeId: string;
    start: string;
    end: string;
  } | null>(null);
  const [showManagementModal, setShowManagementModal] = useState(false);
  const [managementForm, setManagementForm] =
    useState<ScheduleManagementFormState>(EMPTY_MANAGEMENT_FORM);

  const [mgmtRawShifts, setMgmtRawShifts] = useState<ManagementHistoryShiftRow[]>([]);
  const [, setMgmtHistoryCursor] = useState<string | null>(null);
  const [mgmtHistoryHasMore, setMgmtHistoryHasMore] = useState(true);
  const [mgmtHistoryLoading, setMgmtHistoryLoading] = useState(false);
  const [mgmtHistoryLoadingMore, setMgmtHistoryLoadingMore] = useState(false);
  const mgmtModalScrollRef = useRef<HTMLDivElement>(null);
  const mgmtHistoryScrollRef = useRef<HTMLDivElement>(null);
  const mgmtHistoryLoadMoreRef = useRef<HTMLTableRowElement>(null);
  const mgmtFetchGenerationRef = useRef(0);
  const mgmtHistoryHasMoreRef = useRef(true);
  const mgmtHistoryCursorRef = useRef<string | null>(null);
  const mgmtRawShiftsRef = useRef<ManagementHistoryShiftRow[]>([]);
  const mgmtHistoryLoadingRef = useRef(false);
  const [historyFilter, setHistoryFilter] = useState({ start: '', end: '' });
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    localStorage.removeItem(MGMT_HISTORY_COL_WIDTHS_STORAGE_KEY);
    localStorage.removeItem('blackandbrew-shift-history-col-widths');
    localStorage.removeItem('blackandbrew-shift-history-col-widths-v2');
  }, []);

  const mgmtHistory = useMemo(() => {
    if (mgmtRawShifts.length === 0) return [];
    return groupManagementHistoryShifts(mgmtRawShifts, shiftTypes);
  }, [mgmtRawShifts, shiftTypes]);

  const openManagementModal = useCallback(() => setShowManagementModal(true), []);

  const closeManagementModal = useCallback(() => setShowManagementModal(false), []);

  const dismissManagementOverlay = useCallback(() => {
    if (editingHistoryId) {
      setEditingHistoryId(null);
      setOriginalHistoryRange(null);
      setManagementForm(EMPTY_MANAGEMENT_FORM);
    } else {
      setShowManagementModal(false);
    }
  }, [editingHistoryId]);

  const fetchMgmtHistory = useCallback(
    async ({ reset = false }: { reset?: boolean } = {}) => {
      if (!reset && mgmtHistoryLoadingRef.current) return;

      const generation = ++mgmtFetchGenerationRef.current;
      const hadRows = mgmtRawShiftsRef.current.length > 0;

      if (reset) {
        if (!hadRows) setMgmtHistoryLoading(true);
      } else {
        mgmtHistoryLoadingRef.current = true;
        setMgmtHistoryLoadingMore(true);
      }

      try {
        let cursor = reset ? null : mgmtHistoryCursorRef.current;
        let accumulated = reset ? [] : [...mgmtRawShiftsRef.current];
        let hasMore = true;
        let pagesLoaded = 0;
        const maxPages = reset ? MGMT_HISTORY_MAX_CHAINED_PAGES : 1;
        const firstPaintPages = reset ? MGMT_HISTORY_FIRST_PAINT_PAGES : maxPages;

        while (hasMore && pagesLoaded < maxPages) {
          if (generation !== mgmtFetchGenerationRef.current) return;

          const result = await fetchManagementHistoryPage({
            cursor,
            startDate: historyFilter.start || undefined,
            endDate: historyFilter.end || undefined,
          });

          if (generation !== mgmtFetchGenerationRef.current) return;

          if (!result.success) {
            console.error('Supabase Error:', result.error);
            break;
          }

          const batch = result.batch as ManagementHistoryShiftRow[];
          const rawBatchSize = result.rawBatchSize ?? batch.length;

          accumulated =
            reset && pagesLoaded === 0
              ? batch
              : mergeManagementHistoryShiftPages(accumulated, batch);

          hasMore = result.hasMore;
          cursor = result.cursor;
          pagesLoaded += 1;

          mgmtHistoryCursorRef.current = cursor;
          mgmtRawShiftsRef.current = accumulated;
          mgmtHistoryHasMoreRef.current = hasMore;

          setMgmtHistoryCursor(cursor);
          setMgmtHistoryHasMore(hasMore);
          setMgmtRawShifts(accumulated);

          if (reset && pagesLoaded === firstPaintPages) {
            setMgmtHistoryLoading(false);
            if (hasMore && shouldContinueMgmtHistoryPagination(rawBatchSize, batch.length, pagesLoaded)) {
              setMgmtHistoryLoadingMore(true);
            }
          }

          if (!reset) break;

          if (!shouldContinueMgmtHistoryPagination(rawBatchSize, batch.length, pagesLoaded)) {
            break;
          }
        }
      } finally {
        if (!reset) {
          mgmtHistoryLoadingRef.current = false;
        }
        if (generation === mgmtFetchGenerationRef.current) {
          setMgmtHistoryLoading(false);
          setMgmtHistoryLoadingMore(false);
        }
      }
    },
    [historyFilter],
  );

  const getMgmtHistoryScrollRoot = useCallback(() => {
    if (typeof window === 'undefined') return mgmtHistoryScrollRef.current;
    return window.matchMedia('(min-width: 768px)').matches
      ? mgmtHistoryScrollRef.current
      : mgmtModalScrollRef.current;
  }, []);

  const prefetchMgmtHistoryIfShort = useCallback(() => {
    const el = getMgmtHistoryScrollRoot();
    if (!el || !mgmtHistoryHasMoreRef.current || mgmtHistoryLoadingRef.current) return;
    if (el.scrollHeight <= el.clientHeight + 12) {
      void fetchMgmtHistory();
    }
  }, [fetchMgmtHistory, getMgmtHistoryScrollRoot]);

  useEffect(() => {
    void fetchMgmtHistory({ reset: true }); // eslint-disable-line react-hooks/set-state-in-effect -- initial management history load when hook mounts
  }, [fetchMgmtHistory]);

  useEffect(() => {
    if (!showManagementModal) return;
    if (mgmtRawShiftsRef.current.length === 0 && !mgmtHistoryLoadingRef.current) {
      void fetchMgmtHistory({ reset: true });
    }
  }, [showManagementModal, fetchMgmtHistory]);

  useEffect(() => {
    if (!showManagementModal || mgmtHistoryLoading) return;
    prefetchMgmtHistoryIfShort();
  }, [
    mgmtHistory.length,
    mgmtHistoryLoading,
    mgmtHistoryHasMore,
    prefetchMgmtHistoryIfShort,
    showManagementModal,
  ]);

  useEffect(() => {
    if (!showManagementModal) return;
    const target = mgmtHistoryLoadMoreRef.current;
    if (!target) return;

    const root = getMgmtHistoryScrollRoot();
    if (!root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && mgmtHistoryHasMoreRef.current && !mgmtHistoryLoadingRef.current) {
          void fetchMgmtHistory();
        }
      },
      { root, rootMargin: '160px' },
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [
    fetchMgmtHistory,
    getMgmtHistoryScrollRoot,
    mgmtHistoryHasMore,
    mgmtHistory.length,
    mgmtHistoryLoadingMore,
    showManagementModal,
  ]);

  useEffect(() => {
    if (!showManagementModal) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset column widths when modal closes
      setMgmtColumns(DEFAULT_SCHEDULE_MGMT_HISTORY_COLUMNS);
      return;
    }

    const rows = mgmtHistory.map((item) => ({
      employeeName: item.employee_name,
      dateRange: formatMgmtHistoryDateRange(item.startDate, item.endDate),
      shiftTypeLabel:
        shiftTypes.find((t) => t.value === item.location)?.label || item.location || '',
      remark: item.remark || '-',
    }));

    const widths = computeMgmtHistoryColumnWidths(DEFAULT_SCHEDULE_MGMT_HISTORY_COLUMNS, rows);
    setMgmtColumns((prev) =>
      prev.map((col) => ({
        ...col,
        width: `${widths[col.id] ?? (parseInt(col.width, 10) || 100)}px`,
      })),
    );
  }, [mgmtHistory, shiftTypes, showManagementModal]);

  const handleColumnResize = useCallback((id: string, width: number) => {
    setMgmtColumns((prev) =>
      prev.map((col) => (col.id === id ? { ...col, width: `${width}px` } : col)),
    );
  }, []);

  const handleColumnResizeEnd = useCallback((id: string, width: number) => {
    setMgmtColumns((prev) =>
      prev.map((col) => (col.id === id ? { ...col, width: `${width}px` } : col)),
    );
  }, []);

  const mgmtTableWidth = useMemo(
    () => sumMgmtHistoryColumnWidthsPx(mgmtColumns),
    [mgmtColumns],
  );

  const handleEditHistory = useCallback((item: ManagementHistoryItem) => {
    setEditingHistoryId(item.id);
    setOriginalHistoryRange({
      employeeId: item.employee_id,
      start: item.startDate,
      end: item.endDate,
    });
    setManagementForm({
      employeeId: item.employee_id,
      shiftType: item.location ?? item.metadata?.location ?? '6:30',
      startDate: item.startDate.split('T')[0],
      endDate: item.endDate.split('T')[0],
      remark: item.remark || '',
    });

    const formContainer = document.querySelector('.management-form-container');
    if (formContainer) {
      formContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const cancelEditHistory = useCallback(() => {
    setEditingHistoryId(null);
    setOriginalHistoryRange(null);
    setManagementForm(EMPTY_MANAGEMENT_FORM);
  }, []);

  const requestDeleteHistory = useCallback(
    (historyItem: ManagementHistoryItem) => {
      if (blockIfReadOnly()) return;
      setConfirmDeleteHistoryItem(historyItem);
    },
    [blockIfReadOnly],
  );

  const executeDeleteHistory = useCallback(async () => {
    const historyItem = confirmDeleteHistoryItem;
    if (!historyItem) return;

    setConfirmDeleteId(historyItem.id);
    const previousRaw = [...mgmtRawShiftsRef.current];
    const nextRaw = removeManagementHistoryGroupFromRawShifts(previousRaw, historyItem);
    mgmtRawShiftsRef.current = nextRaw;
    setMgmtRawShifts(nextRaw);

    try {
      const { success, error } = await deleteManagementHistoryRange(
        historyItem.employee_id,
        historyItem.startDate,
        historyItem.endDate,
      );

      if (!success) {
        throw new Error(resolveActionError(error, 'ลบประวัติไม่สำเร็จ กรุณาลองใหม่'));
      }

      const { data: freshShifts } = await supabase
        .from('shifts')
        .select('id, employee_id, status, start_time, end_time, metadata')
        .gte('start_time', weekDays[0] + 'T00:00:00')
        .lte('start_time', weekDays[6] + 'T23:59:59');
      if (freshShifts) setShifts(freshShifts);
    } catch (err: unknown) {
      console.error('Failed to delete history:', err);
      mgmtRawShiftsRef.current = previousRaw;
      setMgmtRawShifts(previousRaw);
      showPageNotice(toUserFacingError(err, 'ไม่สามารถลบประวัติได้ กรุณาลองใหม่'));
    } finally {
      setConfirmDeleteId(null);
      setConfirmDeleteHistoryItem(null);
    }
  }, [confirmDeleteHistoryItem, setShifts, showPageNotice, weekDays]);

  const handleSaveManagement = useCallback(async () => {
    if (blockIfReadOnly()) return;
    if (!managementForm.employeeId || !managementForm.startDate || !managementForm.endDate) {
      showPageNotice('กรุณากรอกข้อมูลให้ครบถ้วน (พนักงาน, วันเริ่มต้น, วันสิ้นสุด)');
      return;
    }

    setLoading(true);
    pushToHistory(profiles, orderedProfileIds, shifts);

    const employeeId = managementForm.employeeId;
    const startDate = managementForm.startDate;
    const endDate = managementForm.endDate;
    const previousRange =
      editingHistoryId && originalHistoryRange
        ? {
            employeeId: originalHistoryRange.employeeId,
            startDate: originalHistoryRange.start.split('T')[0],
            endDate: originalHistoryRange.end.split('T')[0],
          }
        : undefined;
    const affectedDates = new Set<string>([
      ...buildManagementDateRange(startDate, endDate),
      ...(previousRange
        ? buildManagementDateRange(previousRange.startDate, previousRange.endDate)
        : []),
    ]);
    const previousShifts = [...shifts];
    const previousRawHistory = [...mgmtRawShiftsRef.current];

    try {
      const result = await saveManagementHistoryRange({
        employeeId,
        startDate,
        endDate,
        shiftType: managementForm.shiftType,
        remark: managementForm.remark,
        previousRange,
      });

      if (!result.success) {
        throw new Error(
          resolveActionError(result.error, 'บันทึกประวัติการจัดการไม่สำเร็จ กรุณาลองใหม่'),
        );
      }

      const insertedShifts = (result.data ?? []) as ManagementHistoryShiftRow[];

      setShifts((prev) => {
        const filtered = prev.filter((s) => {
          const sDate = s.start_time.split('T')[0];
          const empIdMatch =
            s.employee_id === employeeId ||
            (s as ShiftWithJoinedProfile).profile_id === employeeId;
          return !(empIdMatch && affectedDates.has(sDate));
        });
        return [...filtered, ...insertedShifts];
      });

      const nextRawHistory = applyManagementSaveToRawShifts(previousRawHistory, {
        employeeId,
        startDate,
        endDate,
        previousRange,
        inserted: insertedShifts,
      });
      mgmtRawShiftsRef.current = nextRawHistory;
      setMgmtRawShifts(nextRawHistory);

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
      setEditingHistoryId(null);
      setOriginalHistoryRange(null);
      setManagementForm(EMPTY_MANAGEMENT_FORM);
    } catch (err: unknown) {
      setShifts(previousShifts);
      mgmtRawShiftsRef.current = previousRawHistory;
      setMgmtRawShifts(previousRawHistory);
      showPageNotice(toUserFacingError(err, 'เกิดข้อผิดพลาดในการบันทึกข้อมูล กรุณาลองใหม่'));
    } finally {
      setLoading(false);
    }
  }, [
    blockIfReadOnly,
    editingHistoryId,
    managementForm,
    orderedProfileIds,
    originalHistoryRange,
    profiles,
    pushToHistory,
    setLoading,
    setShifts,
    shifts,
    showPageNotice,
  ]);

  return {
    showManagementModal,
    openManagementModal,
    closeManagementModal,
    dismissManagementOverlay,
    confirmDeleteHistoryItem,
    setConfirmDeleteHistoryItem,
    confirmDeleteId,
    executeDeleteHistory,
    mgmtModalScrollRef,
    mgmtHistoryScrollRef,
    mgmtHistoryLoadMoreRef,
    managementForm,
    setManagementForm,
    editingHistoryId,
    saveSuccess,
    loading,
    historyFilter,
    setHistoryFilter,
    mgmtHistory,
    mgmtHistoryLoading,
    mgmtHistoryLoadingMore,
    mgmtHistoryHasMore,
    mgmtColumns,
    mgmtTableWidth,
    profiles,
    shiftTypes,
    handleColumnResize,
    handleColumnResizeEnd,
    handleEditHistory,
    cancelEditHistory,
    requestDeleteHistory,
    handleSaveManagement,
    fetchMgmtHistory,
  };
}