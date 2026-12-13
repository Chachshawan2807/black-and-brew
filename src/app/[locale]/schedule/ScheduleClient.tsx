'use client';

import { LoadingIcon } from '@/components/ui/loading-icon';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { flushSync } from 'react-dom';
import { supabase } from '@/lib/supabase';
import { Plus, Calendar, Copy } from '@/lib/icons';
import { RoundedSelect } from '@/components/ui/rounded-select';
import { format } from 'date-fns';

import { useRouter, useSearchParams } from 'next/navigation';
import { invalidatePendingViewTransitionNavigations } from '@/lib/view-transition';
import { safeRouterRefresh } from '@/lib/warm-route-navigation';
import { useShiftRealtime } from '@/hooks/use-shift-realtime';
import { useDebouncedShiftRefresh } from '@/hooks/useDebouncedShiftRefresh';
import {
  fetchScheduleWeekGridFromClient,
  fetchWeekShiftsFromClient,
} from '@/lib/schedule/client-shift-queries';
import {
  buildScheduleWeekSearch,
  getScheduleWeekDays,
  parseScheduleDateOnly,
  weekHasShiftData,
} from '@/lib/schedule/schedule-week-sync';
import { FloatingAlert } from '@/components/ui/floating-alert';
import { PageStatusBanner } from '@/components/ui/page-status-banner';
import { TextConfirmDialog } from '@/components/ui/text-confirm-dialog';
import { useTimedPageNotice } from '@/hooks/use-timed-page-notice';
import { resolveActionError, toUserFacingError } from '@/lib/user-facing-error';
import { ExportProgressOverlay } from '@/components/ui/ExportProgressOverlay';
import { saveRegularHolidays, syncHolidays } from '@/app/actions/holiday-actions';
import { INSIGHT_THRESHOLDS } from '@/lib/proactive-insights/thresholds';
import { syncScheduleToGoogleSheet } from '@/app/actions/schedule-sheets-sync-actions';
import { formatScheduleWeekRangeLabel } from '@/lib/schedule/sheets-sync-policy';

import { deleteShift, revalidateAppPaths, updateStaffOrder, saveShift, renameShiftLocations, copyWeeklyShifts } from '@/app/actions/shift-actions';
import dynamic from 'next/dynamic';
import { FadeModalScaffold } from '@/components/ui/fade-modal-scaffold';
import { ModalPortal } from '@/components/ui/modal-portal';
import { APP_MODAL_ABOVE_FAB_Z_INDEX } from '@/lib/floating-action-layout';
import {
  loadShiftTypesFromStorage,
  saveShiftTypesToStorage,
  collectShiftRenames,
  getFohCountValues,
  SHIFT_TYPES_UPDATED_EVENT,
  type ShiftTypeDisplay,
  type ShiftTypeEntry,
} from '@/lib/shift-type-config';
import {
  createShiftDateLookup,
  createShiftTypeLookup,
  getShiftForProfileDate,
} from '@/lib/schedule/shift-lookups';
import { useScheduleUndo } from '@/hooks/useScheduleUndo';
import ScheduleToolbar from './_components/ScheduleToolbar';
import { ScheduleShiftPickerPortal } from './_components/ScheduleShiftPickerPortal';
import { ScheduleSortableEmployeeRow } from './_components/ScheduleSortableEmployeeRow';
import {
  SCHEDULE_DAY_LABELS,
  SCHEDULE_GRID_ROW_STYLE,
} from '@/lib/schedule/schedule-grid-constants';
import { ScheduleManagementModal } from './_components/ScheduleManagementModal';
import {
  SCHEDULE_BTN_GHOST,
  SCHEDULE_BTN_PRIMARY,
  SCHEDULE_DAY_TOGGLE,
  SCHEDULE_DAY_TOGGLE_IDLE,
  SCHEDULE_DAY_TOGGLE_SELECTED,
  SCHEDULE_FIELD_INPUT,
  SCHEDULE_FORM_LABEL,
  SCHEDULE_MODAL_FOOTER,
  SCHEDULE_MODAL_OVERLAY,
  SCHEDULE_MODAL_PANEL,
  SCHEDULE_MODAL_PANEL_SHEET,
  ScheduleModalHeader,
  ScheduleSuccessBanner,
} from './_components/schedule-ui-primitives';

const ShiftSettingsModal = dynamic(() => import('./_components/ShiftSettingsModal'), {
  ssr: false,
});
import type { Profile, Shift } from '@/types';
import { isSameThaiDay, formatToThai } from '@/lib/date-utils';
import { THAI_TIMEZONE } from '@/lib/timezone';
import {
  REGULAR_HOLIDAYS_STORAGE_KEY,
  normalizeRegularHolidayDays,
  type RegularHolidayMap,
} from '@/lib/regular-holidays';

import {
  DndContext,
  closestCorners,
  DragStartEvent,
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
import { useReadOnly, READ_ONLY_DENY_MSG } from '@/components/providers/AuthProvider';
import { useMobileBackOverlayStack } from '@/hooks/use-mobile-back-overlay-stack';
import { SCHEDULE_TABLE_MIN_WIDTH } from '@/lib/schedule/grid-layout';
import {
  scheduleCrosshairColumnHeaderClass,
  type ScheduleGridFocus,
} from '@/lib/schedule/grid-crosshair';
import { useScheduleManagementModal } from '@/hooks/use-schedule-management-modal';
import {
  formatScheduleGridDateLabel,
  getScheduleHolidayCellAriaLabel,
  getScheduleHolidayInputName,
  handleGridCellKeyboardActivate,
} from '@/lib/schedule-grid-cell-a11y';

type ScheduleHoliday = { id: string; date: string; name: string };

type ShiftWithJoinedProfile = Shift & {
  profiles?: Profile | Profile[] | null;
  profile_id?: string;
};

interface ScheduleClientProps {
  initialProfiles: Profile[];
  initialShifts: Shift[];
  initialHolidays: { id: string; date: string; name: string }[];
  initialRegularHolidays: RegularHolidayMap;
  initialDateStr: string;
  locale: string;
  embedded?: boolean;
}

export default function ScheduleClient({
  initialProfiles,
  initialShifts,
  initialHolidays,
  initialRegularHolidays,
  initialDateStr,
  embedded = false,
}: ScheduleClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isReadOnly = useReadOnly();

  const [currentDate, setCurrentDate] = useState(() => parseScheduleDateOnly(initialDateStr));
  const [shifts, setShifts] = useState<Shift[]>(initialShifts);
  const [profiles, setProfiles] = useState<Profile[]>(initialProfiles);
  const [holidays, setHolidays] = useState<ScheduleHoliday[]>(initialHolidays);
  const [holidaySyncNotice, setHolidaySyncNotice] = useState(false);
  const { notice: pageNotice, showNotice: showPageNotice } = useTimedPageNotice(6000);
  const blockIfReadOnly = useCallback(() => {
    if (isReadOnly) {
      showPageNotice(READ_ONLY_DENY_MSG);
      return true;
    }
    return false;
  }, [isReadOnly, showPageNotice]);
  const [isCopyingPreviousWeek, setIsCopyingPreviousWeek] = useState(false);
  const [showCopyPreviousWeekConfirm, setShowCopyPreviousWeekConfirm] = useState(false);
  const [confirmDeleteEmployeeId, setConfirmDeleteEmployeeId] = useState<string | null>(null);
  const [showGoogleSheetSyncConfirm, setShowGoogleSheetSyncConfirm] = useState(false);
  const [googleSheetSyncOutcome, setGoogleSheetSyncOutcome] = useState<{
    kind: 'success' | 'error';
    body: string;
  } | null>(null);
  const holidaySyncNoticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [orderedProfileIds, setOrderedProfileIds] = useState<string[]>(initialProfiles.map(p => p.id));
  const [loading, setLoading] = useState(false);
  const [isExportingImage, setIsExportingImage] = useState(false);
  const [isSyncingGoogleSheet, setIsSyncingGoogleSheet] = useState(false);
  const [, setActiveId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [shiftTypes, setShiftTypes] = useState<ShiftTypeDisplay[]>(() => loadShiftTypesFromStorage());
  const [showShiftSettingsModal, setShowShiftSettingsModal] = useState(false);
  const [shiftSettingsSaving, setShiftSettingsSaving] = useState(false);
  const shiftTypesRef = useRef<ShiftTypeEntry[]>(shiftTypes);

  useEffect(() => {
    shiftTypesRef.current = shiftTypes;
  }, [shiftTypes]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- client mount gate and shift-type storage hydration
    setMounted(true);
    setShiftTypes(loadShiftTypesFromStorage());

    const onUpdated = () => setShiftTypes(loadShiftTypesFromStorage());
    window.addEventListener(SHIFT_TYPES_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(SHIFT_TYPES_UPDATED_EVENT, onUpdated);
  }, []);

  const [showRegularHolidayModal, setShowRegularHolidayModal] = useState(false);

  useEffect(() => {
    if (searchParams?.get('showRegularHolidays') === 'true') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- open modal from URL search param on navigation
      setShowRegularHolidayModal(true);
    }
  }, [searchParams]);

  const [selectedCell, setSelectedCell] = useState<{ employeeId: string; date: string; shift?: Shift; x: number; y: number } | null>(null);
  const [gridFocus, setGridFocus] = useState<ScheduleGridFocus>(null);
  const [editingHoliday, setEditingHoliday] = useState<string | null>(null);
  const [holidayInput, setHolidayInput] = useState('');

  // States สำหรับ Portal ตำแหน่ง Dropdown
  const handleCellFocus = useCallback((employeeId: string, date: string) => {
    setGridFocus({ employeeId, date });
  }, []);

  const handleGridPointerLeave = useCallback(() => {
    setGridFocus(null);
  }, []);

  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');

  const [showAddEmployeeModal, setShowAddEmployeeModal] = useState(false);
  const [newEmployeeName, setNewEmployeeName] = useState('');

  const handleSaveShiftSettings = useCallback(async (entries: ShiftTypeEntry[]) => {
    if (blockIfReadOnly()) return;

    setShiftSettingsSaving(true);
    try {
      const renames = collectShiftRenames(shiftTypesRef.current, entries);

      if (renames.length > 0) {
        const result = await renameShiftLocations(renames);
        if (!result.success) {
          showPageNotice(
            resolveActionError(result.error, 'ไม่สามารถอัปเดตชื่อกะในฐานข้อมูลได้'),
          );
          return;
        }

        if (result.updated && result.updated > 0) {
          setShifts((prev) =>
            prev.map((s) => {
              const loc = s.metadata?.location;
              const rename = renames.find((r) => r.oldValue === loc);
              if (!rename) return s;
              return {
                ...s,
                metadata: { ...s.metadata, location: rename.newValue },
              };
            })
          );
        }
      }

      const saved = saveShiftTypesToStorage(entries);
      setShiftTypes(saved);
      setShowShiftSettingsModal(false);
    } catch (err) {
      console.error('Failed to save shift settings:', err);
      showPageNotice('เกิดข้อผิดพลาดในการบันทึกการตั้งค่า');
    } finally {
      setShiftSettingsSaving(false);
    }
  }, [blockIfReadOnly, showPageNotice]);

  const [regularHolidays, setRegularHolidays] = useState<RegularHolidayMap>(initialRegularHolidays);
  const [holidayFormEmployee, setHolidayFormEmployee] = useState<string>('');
  const [holidayFormDays, setHolidayFormDays] = useState<number[]>([]);
  const [toastAlert, setToastAlert] = useState<{message: string, x: number, y: number} | null>(null);
  const [holidaySaveSuccess, setHolidaySaveSuccess] = useState(false);
  const regularHolidayStorageReadyRef = useRef(false);
  const regularHolidayMigrationInFlightRef = useRef(false);
  const hasServerRegularHolidayData = useMemo(
    () => Object.keys(initialRegularHolidays).length > 0,
    [initialRegularHolidays]
  );

  useEffect(() => {
    try {
      const saved = localStorage.getItem(REGULAR_HOLIDAYS_STORAGE_KEY);
      if (!saved) {
        regularHolidayStorageReadyRef.current = true;
        return;
      }

      const parsed = JSON.parse(saved) as RegularHolidayMap;
      if (!hasServerRegularHolidayData && parsed && typeof parsed === 'object') {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate regular holidays from localStorage when server has none
        setRegularHolidays(parsed);
      }
    } catch (error) {
      console.error('Failed to load cached regular holidays:', error);
    } finally {
      regularHolidayStorageReadyRef.current = true;
    }
  }, [hasServerRegularHolidayData]);

  useEffect(() => {
    if (hasServerRegularHolidayData) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync server-provided regular holidays when props update
      setRegularHolidays(initialRegularHolidays);
    }
  }, [hasServerRegularHolidayData, initialRegularHolidays]);

  useEffect(() => {
    if (!regularHolidayStorageReadyRef.current) return;
    localStorage.setItem(REGULAR_HOLIDAYS_STORAGE_KEY, JSON.stringify(regularHolidays));
  }, [regularHolidays]);

  useEffect(() => {
    if (hasServerRegularHolidayData || regularHolidayMigrationInFlightRef.current || profiles.length === 0) {
      return;
    }

    const saved = localStorage.getItem(REGULAR_HOLIDAYS_STORAGE_KEY);
    if (!saved) {
      return;
    }

    try {
      const parsed = JSON.parse(saved) as RegularHolidayMap;
      if (!parsed || typeof parsed !== 'object') {
        return;
      }

      const validProfileIds = new Set(profiles.map((profile) => profile.id));
      const migratableEntries = Object.entries(parsed)
        .map(([profileId, days]) => [profileId, normalizeRegularHolidayDays(days || [])] as const)
        .filter(([profileId, days]) => validProfileIds.has(profileId) && days.length > 0);

      if (migratableEntries.length === 0) {
        return;
      }

      regularHolidayMigrationInFlightRef.current = true;
      let cancelled = false;

      const migrateCachedRegularHolidays = async () => {
        setLoading(true);

        try {
          for (const [profileId, days] of migratableEntries) {
            const result = await saveRegularHolidays(profileId, days);
            if (!result.success) {
              throw new Error(
                resolveActionError(result.error, 'ย้ายวันหยุดประจำไม่สำเร็จ กรุณาลองใหม่'),
              );
            }
          }

          if (cancelled) return;

          setRegularHolidays(
            migratableEntries.reduce<RegularHolidayMap>((acc, [profileId, days]) => {
              acc[profileId] = days;
              return acc;
            }, {})
          );
          safeRouterRefresh(() => router.refresh());
        } catch (error) {
          console.error('Failed to migrate cached regular holidays:', error);
          regularHolidayMigrationInFlightRef.current = false;
          showPageNotice('เกิดข้อผิดพลาดในการย้ายข้อมูลวันหยุดประจำขึ้น Supabase ข้อมูลในเครื่องยังอยู่ค่ะ');
        } finally {
          if (!cancelled) {
            setLoading(false);
          }
        }
      };

      void migrateCachedRegularHolidays();

      return () => {
        cancelled = true;
      };
    } catch (error) {
      console.error('Failed to parse cached regular holidays for migration:', error);
    }
  }, [hasServerRegularHolidayData, profiles, router, showPageNotice]);

  const handleSaveRegularHolidays = async () => {
    if (blockIfReadOnly()) return;
    if (!holidayFormEmployee) return;

    const normalizedDays = normalizeRegularHolidayDays(holidayFormDays);
    const nextRegularHolidays = { ...regularHolidays };

    if (normalizedDays.length > 0) {
      nextRegularHolidays[holidayFormEmployee] = normalizedDays;
    } else {
      delete nextRegularHolidays[holidayFormEmployee];
    }

    setLoading(true);

    try {
      const result = await saveRegularHolidays(holidayFormEmployee, normalizedDays);
      if (!result.success) {
        throw new Error(
          resolveActionError(result.error, 'บันทึกวันหยุดประจำไม่สำเร็จ กรุณาลองใหม่'),
        );
      }

      setRegularHolidays(nextRegularHolidays);
      setHolidayFormDays(normalizedDays);
      setHolidaySaveSuccess(true);
      setTimeout(() => setHolidaySaveSuccess(false), 2000);
    } catch (error) {
      console.error('Failed to save regular holidays:', error);
      showPageNotice('เกิดข้อผิดพลาดในการบันทึกวันหยุดประจำ ข้อมูลเดิมยังคงอยู่ค่ะ');
    } finally {
      setLoading(false);
    }
  };

  const [weekAnchor, setWeekAnchor] = useState(initialDateStr);
  const weekDays = useMemo(() => getScheduleWeekDays(weekAnchor), [weekAnchor]);

  const refreshGenerationRef = useRef(0);
  const clientRefreshRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clientRefreshEmptyRetriesRef = useRef(0);
  const hydratedWeekRef = useRef(initialDateStr);
  const runRefreshRef = useRef<(options?: { force?: boolean }) => void>(() => {});

  const clearClientRefreshRetry = useCallback(() => {
    if (clientRefreshRetryRef.current) {
      clearTimeout(clientRefreshRetryRef.current);
      clientRefreshRetryRef.current = null;
    }
  }, []);

  const scheduleClientRefreshRetry = useCallback((delayMs = 400) => {
    clearClientRefreshRetry();
    clientRefreshRetryRef.current = setTimeout(() => {
      clientRefreshRetryRef.current = null;
      runRefreshRef.current({ force: true });
    }, delayMs);
  }, [clearClientRefreshRetry]);

  const refreshShiftsForWeek = useCallback(async () => {
    if (weekDays.length < 7) return;

    const generation = ++refreshGenerationRef.current;
    const weekStart = weekDays[0];
    const weekEnd = weekDays[6];

    try {
      const data = await fetchWeekShiftsFromClient(weekStart, weekEnd);
      if (generation !== refreshGenerationRef.current) return;

      if (data === null) {
        scheduleClientRefreshRetry();
        return;
      }

      const serverHasWeekData = weekHasShiftData(initialShifts, weekStart, weekEnd);

      if (data.length === 0 && serverHasWeekData && clientRefreshEmptyRetriesRef.current < 3) {
        clientRefreshEmptyRetriesRef.current += 1;
        setShifts((current) => (current.length > 0 ? current : initialShifts));
        scheduleClientRefreshRetry(500);
        return;
      }

      clientRefreshEmptyRetriesRef.current = 0;
      setShifts(data as Shift[]);
    } catch (error) {
      if (error && typeof error === 'object' && 'message' in error) {
        const supabaseError = error as { message: string; details?: string };
        console.error(
          'Supabase Error (ScheduleClient refresh):',
          supabaseError.message,
          supabaseError.details,
        );
      } else {
        console.error('Supabase Error (ScheduleClient refresh):', error);
      }
    }
  }, [initialShifts, scheduleClientRefreshRetry, weekDays]);

  const {
    beginShiftMutation,
    endShiftMutation,
    scheduleRefresh,
    runRefresh,
  } = useDebouncedShiftRefresh({
    onRefresh: refreshShiftsForWeek,
  });

  useEffect(() => {
    runRefreshRef.current = runRefresh;
  }, [runRefresh]);

  useEffect(() => clearClientRefreshRetry, [clearClientRefreshRetry]);

  const showHolidaySyncNotice = useCallback(() => {
    setHolidaySyncNotice(true);
    if (holidaySyncNoticeTimeoutRef.current) clearTimeout(holidaySyncNoticeTimeoutRef.current);
    holidaySyncNoticeTimeoutRef.current = setTimeout(() => {
      setHolidaySyncNotice(false);
      holidaySyncNoticeTimeoutRef.current = null;
    }, 3000);
  }, []);

  const refreshWeekHolidays = useCallback(async (showNotice = false) => {
    if (weekDays.length < 7) return;
    try {
      const data = await fetchScheduleWeekGridFromClient(weekDays[0], weekDays[6]);
      if (data === null) return;
      setHolidays(data.holidays);
      if (showNotice) showHolidaySyncNotice();
    } catch (error) {
      if (error && typeof error === 'object' && 'message' in error) {
        const supabaseError = error as { message: string; details?: string };
        console.error('Supabase Error (Schedule holiday refresh):', supabaseError.message, supabaseError.details);
      } else {
        console.error('Supabase Error (Schedule holiday refresh):', error);
      }
    }
  }, [showHolidaySyncNotice, weekDays]);

  useEffect(() => () => {
    if (holidaySyncNoticeTimeoutRef.current) clearTimeout(holidaySyncNoticeTimeoutRef.current);
  }, []);

  useEffect(() => {
    if (isReadOnly || weekDays.length < 7) return;
    let cancelled = false;
    const syncCurrentWeekHolidays = async () => {
      const result = await syncHolidays(weekDays[0], weekDays[6]);
      if (cancelled || !result?.success) return;
      const refreshed = await fetchScheduleWeekGridFromClient(weekDays[0], weekDays[6]);
      if (cancelled || refreshed === null) return;
      setHolidays(refreshed.holidays);
      showHolidaySyncNotice();
    };
    void syncCurrentWeekHolidays().catch((error) => {
      console.error('Holiday sync failed:', error);
    });
    return () => {
      cancelled = true;
    };
  }, [isReadOnly, showHolidaySyncNotice, weekDays]);

  useShiftRealtime({
    onShiftsChange: () => {
      scheduleRefresh();
    },
    onHolidaysChange: () => {
      void refreshWeekHolidays();
    },
  });

  useEffect(() => {
    runRefresh({ force: true });
  }, [initialDateStr, runRefresh]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        scheduleRefresh();
      }
    };

    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [scheduleRefresh]);

  const profileById = useMemo(() => new Map(profiles.map((profile) => [profile.id, profile])), [profiles]);
  const activeProfileIds = useMemo(() => new Set(orderedProfileIds), [orderedProfileIds]);
  const holidayByDate = useMemo(() => new Map(holidays.map((holiday) => [holiday.date, holiday])), [holidays]);
  const shiftDateLookup = useMemo(() => createShiftDateLookup(shifts), [shifts]);
  const shiftTypeLookup = useMemo(() => createShiftTypeLookup(shiftTypes), [shiftTypes]);
  const validShiftValues = useMemo(() => new Set(getFohCountValues(shiftTypes)), [shiftTypes]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- sync server-fetched schedule data when parent revalidates */
    if (initialProfiles && initialProfiles.length > 0) {
      setProfiles(initialProfiles);
      setOrderedProfileIds(initialProfiles.map(p => p.id));
    }
    if (initialHolidays) {
      setHolidays(initialHolidays);
    }
    if (initialDateStr) {
      setCurrentDate(parseScheduleDateOnly(initialDateStr));
    }
    if (hasServerRegularHolidayData) {
      setRegularHolidays(initialRegularHolidays);
    }
    if (initialDateStr !== hydratedWeekRef.current) {
      hydratedWeekRef.current = initialDateStr;
      clientRefreshEmptyRetriesRef.current = 0;
      setWeekAnchor(initialDateStr);
      setShifts(initialShifts);
      setHolidays(initialHolidays);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [hasServerRegularHolidayData, initialProfiles, initialHolidays, initialRegularHolidays, initialDateStr, initialShifts]);

  const { undoStack, redoStack, pushToHistory, undo, redo } = useScheduleUndo({
    profiles,
    orderedProfileIds,
    shifts,
    weekDays,
    setProfiles,
    setOrderedProfileIds,
    setShifts,
    blockIfReadOnly,
  });

  const scheduleManagement = useScheduleManagementModal({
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
  });

  const scheduleOverlayLayers = useMemo(
    () => [
      {
        active: selectedCell !== null,
        dismiss: () => setSelectedCell(null),
      },
      {
        active: showShiftSettingsModal,
        dismiss: () => {
          if (!shiftSettingsSaving) setShowShiftSettingsModal(false);
        },
      },
      {
        active: scheduleManagement.showManagementModal,
        dismiss: scheduleManagement.dismissManagementOverlay,
      },
      {
        active: showAddEmployeeModal,
        dismiss: () => setShowAddEmployeeModal(false),
      },
      {
        active: showRegularHolidayModal,
        dismiss: () => setShowRegularHolidayModal(false),
      },
      {
        active: showCopyPreviousWeekConfirm,
        dismiss: () => {
          if (!isCopyingPreviousWeek) setShowCopyPreviousWeekConfirm(false);
        },
      },
    ],
    [
      selectedCell,
      showShiftSettingsModal,
      shiftSettingsSaving,
      scheduleManagement.showManagementModal,
      scheduleManagement.dismissManagementOverlay,
      showAddEmployeeModal,
      showRegularHolidayModal,
      showCopyPreviousWeekConfirm,
      isCopyingPreviousWeek,
    ],
  );

  useMobileBackOverlayStack('schedule-overlay', scheduleOverlayLayers);

  const sensors = useSafeDndSensors();

  const handleDragStart = (event: DragStartEvent) => {
    if (isReadOnly) return;
    setActiveId(event.active.id as string);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveId(null);
    if (isReadOnly) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const rollbackOrder = [...orderedProfileIds];
    const oldIndex = orderedProfileIds.indexOf(active.id as string);
    const newIndex = orderedProfileIds.indexOf(over.id as string);

    if (oldIndex !== -1 && newIndex !== -1) {
      const newOrder = arrayMove(orderedProfileIds, oldIndex, newIndex);
      setOrderedProfileIds(newOrder);

      try {
        const result = await updateStaffOrder(newOrder);
        if (!result.success) {
          throw new Error(
            resolveActionError(result.error, 'ไม่สามารถจัดลำดับได้ กรุณาลองใหม่'),
          );
        }
      } catch (error) {
        console.error('World-Class DND Rollback (Schedule):', error);
        setOrderedProfileIds(rollbackOrder);
        showPageNotice(
          toUserFacingError(error, 'ไม่สามารถจัดลำดับได้ กรุณาลองใหม่'),
        );
      }
    }
  };

  const requestDeleteEmployee = (employeeId: string) => {
    if (blockIfReadOnly()) return;
    setConfirmDeleteEmployeeId(employeeId);
  };

  const executeDeleteEmployee = async () => {
    const employeeId = confirmDeleteEmployeeId;
    if (!employeeId) return;

    setLoading(true);
    pushToHistory(profiles, orderedProfileIds, shifts); 
    try {
      await supabase.from('shifts').delete().eq('employee_id', employeeId);
      const { error } = await supabase.from('profiles').delete().eq('id', employeeId);
      if (error) throw error;

      setProfiles(prev => prev.filter(p => p.id !== employeeId));
      setOrderedProfileIds(prev => prev.filter(id => id !== employeeId));
      setShifts(prev => prev.filter(s => s.employee_id !== employeeId));
      revalidateAppPaths();
    } catch (error) {
      console.error('Failed to delete employee:', error);
      showPageNotice('เกิดข้อผิดพลาดในการลบพนักงาน');
    } finally {
      setLoading(false);
      setConfirmDeleteEmployeeId(null);
    }
  };

  const handleAddEmployee = async () => {
    if (blockIfReadOnly()) return;
    if (!newEmployeeName.trim()) return;

    setLoading(true);
    try {
      const nextOrder = profiles.length;
      const { data, error } = await supabase
        .from('profiles')
        .insert([{ full_name: newEmployeeName.trim(), display_order: nextOrder }])
        .select()
        .single();

      if (error) throw error;
      if (data) {
        const newProfile = data as Profile;
        setProfiles(prev => [...prev, newProfile]);
        setOrderedProfileIds(prev => [...prev, newProfile.id]);
        setNewEmployeeName('');
        setShowAddEmployeeModal(false);
        revalidateAppPaths();
      }
    } catch (error) {
      console.error('Failed to add employee:', error);
      showPageNotice('เกิดข้อผิดพลาดในการเพิ่มพนักงาน');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveName = async (id: string) => {
    if (blockIfReadOnly()) return;
    if (!nameInput.trim()) return setEditingNameId(null);
    pushToHistory(profiles, orderedProfileIds, shifts);
    try {
      setProfiles(prev => prev.map(p => p.id === id ? { ...p, full_name: nameInput } : p));
      setEditingNameId(null);
      await supabase.from('profiles').update({ full_name: nameInput }).eq('id', id);
      revalidateAppPaths(); 
    } catch {
      showPageNotice('เกิดข้อผิดพลาดในการบันทึกชื่อ');
    }
  };

  const handleSave = async (type: string) => {
    if (blockIfReadOnly()) return;
    if (!selectedCell) return;
    const { employeeId, date } = selectedCell;
    setSelectedCell(null);

    const isLeave = type === 'on_leave' || type === 'ลา';

    const assignDay = new Date(date).getDay();
    if (!isLeave && regularHolidays[employeeId] && regularHolidays[employeeId].includes(assignDay)) {
      const empName = profileById.get(employeeId)?.full_name || 'พนักงาน';
      setToastAlert({
        message: `แจ้งเตือน: วันนี้เป็นวันหยุดประจำของ ${empName} ค่ะ`,
        x: selectedCell.x,
        y: selectedCell.y
      });
    }

    const payload = {
      employee_id: employeeId,
      start_time: date + 'T00:00:00',
      end_time: date + 'T23:59:59',
      status: (isLeave ? 'on_leave' : 'scheduled') as Shift['status'],
      metadata: { location: type }
    };

    const previousShifts = [...shifts];
    pushToHistory(profiles, orderedProfileIds, shifts);

    const tempId = `temp-${crypto.randomUUID()}`;
    const optimisticShift: Shift = {
      id: tempId,
      employee_id: employeeId,
      start_time: date + 'T00:00:00',
      end_time: date + 'T23:59:59',
      status: isLeave ? 'on_leave' : 'scheduled',
      metadata: { location: type }
    };

    setShifts(prev => {
      const filtered = prev.filter(s => {
        const sDate = s.start_time.split('T')[0];
        const empIdMatch = s.employee_id === employeeId || (s as ShiftWithJoinedProfile).profile_id === employeeId;
        return !(empIdMatch && sDate === date);
      });
      return [...filtered, optimisticShift];
    });

    beginShiftMutation();
    try {
      const res = await saveShift(payload);
      if (!res.success) {
        console.error('[handleSave] Server action failed:', res.error);
        setShifts(previousShifts);
        showPageNotice(
          `ไม่สามารถบันทึกกะงานได้: ${resolveActionError(res.error, 'เกิดข้อผิดพลาด กรุณาลองใหม่')}`,
        );
        return;
      }
      if (res.data?.id) {
        setShifts(prev => prev.map(s =>
          s.id === tempId ? { ...s, id: res.data!.id } : s
        ));
      }
    } catch (error) {
      console.error('[handleSave] Network Error:', error);
      setShifts(previousShifts);
      showPageNotice(
        `ไม่สามารถบันทึกกะงานได้: ${toUserFacingError(error, 'เกิดข้อผิดพลาด กรุณาลองใหม่')}`,
      );
    } finally {
      endShiftMutation({ scheduleRefresh: true });
    }
  };

  const handleClear = async () => {
    if (blockIfReadOnly()) return;
    if (!selectedCell) return;
    const latestShift = getShiftForProfileDate(shiftDateLookup, selectedCell.employeeId, selectedCell.date);

    if (!latestShift?.id) {
      setSelectedCell(null);
      return;
    }

    const shiftId = latestShift.id;
    const previousShifts = [...shifts];
    pushToHistory(profiles, orderedProfileIds, shifts);

    setShifts(prev => prev.filter(s => s.id !== shiftId));
    setSelectedCell(null);
    if (shiftId.startsWith('temp-')) return;

    beginShiftMutation();
    try {
      const result = await deleteShift(shiftId);
      if (!result.success) {
        console.error('[handleClear] Server action failed:', result.error);
        setShifts(previousShifts);
        showPageNotice(
          resolveActionError(result.error, 'ลบกะงานไม่สำเร็จ กรุณาลองใหม่'),
        );
        return;
      }
    } catch (error) {
      console.error('[handleClear] Network Error:', error);
      setShifts(previousShifts);
      showPageNotice(toUserFacingError(error, 'ลบกะงานไม่สำเร็จ กรุณาลองใหม่'));
    } finally {
      endShiftMutation({ scheduleRefresh: true });
    }
  };

  const loadScheduleWeekGridRef = useRef<
    (weekStart: string, weekEnd: string) => Promise<void>
  >(async () => {});

  const loadScheduleWeekGrid = useCallback(async (weekStart: string, weekEnd: string) => {
    const generation = ++refreshGenerationRef.current;
    clientRefreshEmptyRetriesRef.current = 0;
    clearClientRefreshRetry();

    try {
      const data = await fetchScheduleWeekGridFromClient(weekStart, weekEnd);
      if (generation !== refreshGenerationRef.current) return;

      if (data === null) {
        clearClientRefreshRetry();
        clientRefreshRetryRef.current = setTimeout(() => {
          clientRefreshRetryRef.current = null;
          void loadScheduleWeekGridRef.current(weekStart, weekEnd);
        }, 400);
        return;
      }

      hydratedWeekRef.current = weekStart;
      setWeekAnchor(weekStart);
      setCurrentDate(parseScheduleDateOnly(weekStart));
      setShifts(data.shifts as Shift[]);
      setHolidays(data.holidays);
    } catch (error) {
      if (error && typeof error === 'object' && 'message' in error) {
        const supabaseError = error as { message: string; details?: string };
        console.error(
          'Supabase Error (ScheduleClient week navigation):',
          supabaseError.message,
          supabaseError.details,
        );
      } else {
        console.error('Supabase Error (ScheduleClient week navigation):', error);
      }
    }
  }, [clearClientRefreshRetry]);

  useEffect(() => {
    loadScheduleWeekGridRef.current = loadScheduleWeekGrid;
  }, [loadScheduleWeekGrid]);

  useEffect(() => {
    const onPopState = () => {
      const weekFromUrl = new URLSearchParams(window.location.search).get('week');
      if (!weekFromUrl) return;
      const nextWeekDays = getScheduleWeekDays(weekFromUrl);
      const weekStart = nextWeekDays[0];
      const weekEnd = nextWeekDays[6];
      if (!weekStart || !weekEnd) return;
      if (weekStart === hydratedWeekRef.current) return;
      setWeekAnchor(weekStart);
      setCurrentDate(parseScheduleDateOnly(weekStart));
      setShifts([]);
      setHolidays([]);
      void loadScheduleWeekGrid(weekStart, weekEnd);
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [loadScheduleWeekGrid]);

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (!value) return;

    const nextWeekDays = getScheduleWeekDays(value);
    const weekStart = nextWeekDays[0];
    const weekEnd = nextWeekDays[6];
    if (!weekStart || !weekEnd) return;

    invalidatePendingViewTransitionNavigations();
    window.history.pushState(null, '', buildScheduleWeekSearch(window.location.search, value));

    if (weekStart === weekDays[0]) {
      setCurrentDate(parseScheduleDateOnly(weekStart));
      setWeekAnchor(weekStart);
      return;
    }

    setWeekAnchor(weekStart);
    setCurrentDate(parseScheduleDateOnly(weekStart));
    setShifts([]);
    setHolidays([]);
    void loadScheduleWeekGrid(weekStart, weekEnd);
  };

  const copyPreviousWeekRangeLabel = useMemo(() => {
    const targetStartDate = weekDays[0];
    const targetEndDate = weekDays[6];
    if (!targetStartDate || !targetEndDate) return null;

    const sourceStart = new Date(`${targetStartDate}T00:00:00.000Z`);
    sourceStart.setUTCDate(sourceStart.getUTCDate() - 7);
    const sourceStartDate = sourceStart.toISOString().slice(0, 10);
    const sourceEnd = new Date(sourceStart);
    sourceEnd.setUTCDate(sourceEnd.getUTCDate() + 6);
    const sourceEndDate = sourceEnd.toISOString().slice(0, 10);

    return {
      sourceLabel: formatScheduleWeekRangeLabel(sourceStartDate, sourceEndDate),
      targetLabel: formatScheduleWeekRangeLabel(targetStartDate, targetEndDate),
    };
  }, [weekDays]);

  const openCopyPreviousWeekConfirm = () => {
    if (blockIfReadOnly() || isCopyingPreviousWeek) return;
    if (!weekDays[0]) return;
    setShowCopyPreviousWeekConfirm(true);
  };

  const handleCopyPreviousWeek = async () => {
    if (blockIfReadOnly() || isCopyingPreviousWeek) return;
    const targetStartDate = weekDays[0];
    if (!targetStartDate) return;
    const sourceStart = new Date(`${targetStartDate}T00:00:00.000Z`);
    sourceStart.setUTCDate(sourceStart.getUTCDate() - 7);
    const sourceStartDate = sourceStart.toISOString().slice(0, 10);

    setIsCopyingPreviousWeek(true);
    try {
      const result = await copyWeeklyShifts(sourceStartDate, targetStartDate);
      if (!result.success) {
        throw new Error(
          resolveActionError(result.error, 'คัดลอกตารางไม่สำเร็จ กรุณาลองใหม่'),
        );
      }
      if (weekDays[0] !== targetStartDate) return;

      const previousShifts = (result.previousShifts ?? []) as Shift[];
      const copiedShifts = (result.data ?? []) as Shift[];
      if (copiedShifts.length > 0) {
        pushToHistory(profiles, orderedProfileIds, previousShifts);
        setShifts([...previousShifts, ...copiedShifts]);
        scheduleRefresh();
      }

      const skipped = [
        result.skippedExisting ? `มีข้อมูลเดิม ${result.skippedExisting}` : '',
        result.skippedCancelled ? `กะยกเลิก ${result.skippedCancelled}` : '',
        result.skippedRequests ? `คำขอลา ${result.skippedRequests}` : '',
        result.skippedUnassigned ? `ข้อมูลไม่ครบ ${result.skippedUnassigned}` : '',
      ].filter(Boolean).join(' · ');
      showPageNotice(
        copiedShifts.length > 0
          ? `คัดลอกแล้ว ${copiedShifts.length} กะ${skipped ? ` ข้าม: ${skipped}` : ''}`
          : `ไม่มีช่องว่างให้เติม${skipped ? ` ข้าม: ${skipped}` : ''}`,
      );
      setShowCopyPreviousWeekConfirm(false);
    } catch (error) {
      console.error('Failed to copy previous schedule week:', error);
      showPageNotice(toUserFacingError(error, 'คัดลอกตารางไม่สำเร็จ กรุณาลองใหม่'));
    } finally {
      setIsCopyingPreviousWeek(false);
    }
  };

  const handleSaveHoliday = async (date: string) => {
    if (blockIfReadOnly()) return;
    try {
      if (!holidayInput.trim()) {
        setHolidays(prev => prev.filter(h => h.date !== date));
        await supabase.from('holidays').delete().eq('date', date);
      } else {
        const existing = holidayByDate.get(date);
        if (existing) {
          setHolidays(prev => prev.map(h => h.date === date ? { ...h, name: holidayInput } : h));
          await supabase.from('holidays').update({ name: holidayInput }).eq('id', existing.id);
        } else {
          const { data } = await supabase.from('holidays').insert({ date, name: holidayInput }).select().single();
          if (data) setHolidays(prev => [...prev, data]);
        }
      }
      setEditingHoliday(null);
      setHolidayInput('');
      revalidateAppPaths(); 
    } catch {
      showPageNotice('เกิดข้อผิดพลาดในการบันทึกวันหยุดค่ะ');
    }
  };

  const exportScheduleImage = async () => {
    try {
      const element = document.getElementById('blackandbrew-schedule-table');
      if (!element) return;

      flushSync(() => {
        setGridFocus(null);
        setIsExportingImage(true);
      });
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });

      const { captureScheduleTableAsPng, downloadPngBlob } = await import('@/lib/schedule-export-capture');
      const blob = await captureScheduleTableAsPng(element);

      downloadPngBlob(blob, `Schedule-${new Date().toISOString().split('T')[0]}.png`);
    } catch (err) {
      console.error('Failed to export image:', err);
      showPageNotice('เกิดข้อผิดพลาดในการบันทึกตารางงานเป็นรูปภาพค่ะ');
    } finally {
      setIsExportingImage(false);
    }
  };

  const googleSheetWeekLabel = useMemo(() => {
    const weekStart = weekDays[0];
    const weekEnd = weekDays[6];
    if (!weekStart || !weekEnd) return '';
    return formatScheduleWeekRangeLabel(weekStart, weekEnd);
  }, [weekDays]);

  const requestSyncGoogleSheet = () => {
    if (blockIfReadOnly()) return;
    if (!weekDays[0] || !weekDays[6]) return;
    setShowGoogleSheetSyncConfirm(true);
  };

  const executeSyncGoogleSheet = async () => {
    setShowGoogleSheetSyncConfirm(false);

    const weekStart = weekDays[0];
    const weekEnd = weekDays[6];
    const viewedDateStr = format(currentDate, 'yyyy-MM-dd');
    if (!weekStart || !weekEnd) return;

    const weekLabel = formatScheduleWeekRangeLabel(weekStart, weekEnd);

    setIsSyncingGoogleSheet(true);
    try {
      const result = await syncScheduleToGoogleSheet(weekStart, viewedDateStr);
      if (!result.success) {
        setGoogleSheetSyncOutcome({
          kind: 'error',
          body: resolveActionError(result.error, 'กรุณาลองใหม่'),
        });
        return;
      }
      const sheetTabs =
        'sheetTabs' in result && result.sheetTabs.length > 0
          ? result.sheetTabs.join(', ')
          : result.sheetTab;
      setGoogleSheetSyncOutcome({
        kind: 'success',
        body: `สัปดาห์ ${weekLabel}\nชีท: ${sheetTabs}`,
      });
    } catch (err) {
      console.error('Failed to sync Google Sheet:', err);
      setGoogleSheetSyncOutcome({
        kind: 'error',
        body: toUserFacingError(err, 'เกิดข้อผิดพลาดในการซิงค์ Google Sheet กรุณาลองใหม่'),
      });
    } finally {
      setIsSyncingGoogleSheet(false);
    }
  };

  const [todayStr, setTodayStr] = useState<string>(() =>
    formatToThai(new Date(), 'yyyy-MM-dd')
  );

  useEffect(() => {
    const updateAtMidnight = () => {
      const now = new Date();
      const today = formatToThai(now, 'yyyy-MM-dd');
      
      if (today !== todayStr) {
        setTodayStr(today);
      }

      const nextMidnight = new Date(now);
      nextMidnight.setHours(24, 0, 0, 0);
      const nextMidnightThai = new Date(
        nextMidnight.toLocaleString('en-US', { timeZone: THAI_TIMEZONE })
      );
      const msUntilMidnight = nextMidnightThai.getTime() - now.getTime() + 100; 
      
      setTimeout(updateAtMidnight, msUntilMidnight);
    };

    const intervalId = setInterval(updateAtMidnight, 60000); 
    updateAtMidnight();
    
    return () => clearInterval(intervalId);
  }, [todayStr]);

  return (
    <div className={embedded
      ? 'bb-schedule-page flex min-h-[min(70svh,40rem)] flex-col overflow-hidden bg-background text-foreground'
      : 'bb-schedule-page flex flex-col h-[100dvh] bg-background text-foreground overflow-hidden'}>
      <ScheduleToolbar
        isReadOnly={isReadOnly}
        undoStackLength={undoStack.length}
        redoStackLength={redoStack.length}
        onUndo={undo}
        onRedo={redo}
        initialDateStr={weekAnchor}
        onDateChange={handleDateChange}
        onShowRegularHolidayModal={() => setShowRegularHolidayModal(true)}
        onShowManagementModal={() => {
          setSelectedCell(null);
          scheduleManagement.openManagementModal();
        }}
        onExportScheduleImage={exportScheduleImage}
        onSyncGoogleSheet={requestSyncGoogleSheet}
        isSyncingGoogleSheet={isSyncingGoogleSheet}
        syncWeekLabel={
          weekDays[0] && weekDays[6]
            ? formatScheduleWeekRangeLabel(weekDays[0], weekDays[6])
            : undefined
        }
        onShowAddEmployeeModal={() => setShowAddEmployeeModal(true)}
        onShowShiftSettings={() => setShowShiftSettingsModal(true)}
        onCopyPreviousWeek={openCopyPreviousWeekConfirm}
        isCopyingPreviousWeek={isCopyingPreviousWeek}
      />

      <main className="bb-schedule-main flex-1 min-h-0 p-3 md:p-5 overflow-hidden flex flex-col">
        <div className="bb-schedule-table-frame bb-ios-scroll-host flex-1 flex flex-col bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
          <div
            className="flex-1 min-h-0 min-w-0 overflow-x-auto overflow-y-auto bb-smooth-scroll bb-smooth-scroll-chain-y bb-scroll-xy pb-4 md:pb-6"
          >
            <div
              id="blackandbrew-schedule-table"
              className="bb-schedule-export-surface bg-card h-fit flex flex-col"
              style={{ minWidth: SCHEDULE_TABLE_MIN_WIDTH }}
              onPointerLeave={handleGridPointerLeave}
            >
              <div className="sticky top-0 z-[16] shrink-0 bg-card">
                <div
                  className="bb-schedule-grid bb-schedule-holiday-band grid border-b border-border dark:bb-pastel-surface"
                  style={SCHEDULE_GRID_ROW_STYLE}
                >
                  <div className="bb-schedule-name-cell bb-schedule-corner-label px-2 py-2 border-r border-b border-border flex items-center justify-center sticky left-0 z-20 font-normal md:static bb-sticky-scroll-cell">
                    <span className="bb-schedule-nowrap whitespace-nowrap">นักขัตฤกษ์</span>
                  </div>
                  {weekDays.map(date => {
                    const holiday = holidayByDate.get(date);
                    const dateLabel = formatScheduleGridDateLabel(date);
                    const holidayAriaLabel = getScheduleHolidayCellAriaLabel(
                      dateLabel,
                      holiday?.name,
                    );
                    return (
                      <div
                        key={`holiday-${date}`}
                        role="button"
                        tabIndex={isReadOnly ? -1 : 0}
                        aria-label={holidayAriaLabel}
                        onClick={() => { if (!isReadOnly) { setEditingHoliday(date); setHolidayInput(holiday?.name || ''); } }}
                        onKeyDown={(e) =>
                          handleGridCellKeyboardActivate(
                            e,
                            () => {
                              if (!isReadOnly) {
                                setEditingHoliday(date);
                                setHolidayInput(holiday?.name || '');
                              }
                            },
                            isReadOnly,
                          )
                        }
                        onPointerEnter={() => handleCellFocus('', date)}
                        className={cn(
                          'bb-schedule-holiday-cell p-1 border-r last:border-0 border-border flex items-center justify-center min-h-[38px] min-w-0 overflow-hidden transition-colors duration-150',
                          scheduleCrosshairColumnHeaderClass(date, gridFocus),
                          isReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-red-50/80 dark:hover:bg-red-100/40',
                        )}
                      >
                        {editingHoliday === date ? (
                          <input
                            autoFocus
                            disabled={isReadOnly}
                            className="w-full h-full bg-card border border-red-200 text-[14px] text-[#7f1d1d] font-normal text-center rounded outline-none focus-visible:outline-none ring-1 ring-red-400 disabled:opacity-60 disabled:cursor-not-allowed dark:bb-pastel-surface dark:bg-white/90"
                            value={holidayInput}
                            onChange={(e) => setHolidayInput(e.target.value)}
                            onBlur={() => handleSaveHoliday(date)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSaveHoliday(date)}
                            aria-label={getScheduleHolidayCellAriaLabel(dateLabel, holidayInput)}
                            name={getScheduleHolidayInputName(date)}
                          />
                        ) : (
                          <span className="bb-schedule-holiday-label w-full min-w-0 text-[14px] font-normal text-center leading-snug tracking-tight px-1 uppercase break-words">
                            {holiday?.name || ''}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div
                  className="bb-schedule-grid bb-schedule-day-header grid bg-card border-b border-border shrink-0"
                  style={SCHEDULE_GRID_ROW_STYLE}
                >
                <div className="bb-schedule-name-cell bb-schedule-corner-label px-2 py-2 border-r border-b border-border flex items-center justify-center bg-card sticky left-0 z-20 text-foreground font-normal bb-sticky-scroll-cell">
                  <span className="bb-schedule-nowrap whitespace-nowrap">พนักงาน</span>
                </div>
                {weekDays.map((date) => {
                  const d = new Date(date);
                  const isToday = date === todayStr;
                  return (
                    <div
                      key={date}
                      onPointerEnter={() => handleCellFocus('', date)}
                      className={cn(
                        'bb-schedule-day-header-cell p-1.5 flex flex-col items-center justify-center text-center border-r last:border-0 border-border transition-colors duration-150 min-h-[50px] bg-card relative',
                        scheduleCrosshairColumnHeaderClass(date, gridFocus),
                      )}
                    >
                      <div className="relative z-[1] flex flex-col items-center">
                        <div className="bb-schedule-weekday">{SCHEDULE_DAY_LABELS[d.getDay()]}</div>
                        <div className={cn('bb-schedule-date-num', isToday && 'is-today')}>{d.getDate()}</div>
                      </div>
                    </div>
                  );
                })}
                </div>
              </div>

              {mounted ? (
                <DndContext
                  id="schedule-dnd"
                  sensors={sensors}
                  collisionDetection={closestCorners}
                  onDragStart={handleDragStart}
                  onDragEnd={handleDragEnd}
                  modifiers={[restrictToWindowEdges]}
                >
                  <SortableContext items={orderedProfileIds} strategy={verticalListSortingStrategy}>
                    {orderedProfileIds.map(pid => {
                      const p = profileById.get(pid);
                      if (!p) return null;
                      return (
                        <ScheduleSortableEmployeeRow
                          key={p.id}
                          id={p.id}
                          profile={p}
                          weekDays={weekDays}
                          shiftDateLookup={shiftDateLookup}
                          shiftTypeLookup={shiftTypeLookup}
                          onCellClick={(employeeId, date, shift, x, y) => setSelectedCell({ employeeId, date, shift, x, y })}
                          editingNameId={editingNameId}
                          nameInput={nameInput}
                          setNameInput={setNameInput}
                          onNameClick={(id, name) => { setEditingNameId(id); setNameInput(name); }}
                          onSaveName={handleSaveName}
                          onDeleteEmployee={requestDeleteEmployee}
                          isReadOnly={isReadOnly}
                          gridFocus={gridFocus}
                          onCellFocus={handleCellFocus}
                        />
                      );
                    })}
                  </SortableContext>
                </DndContext>
              ) : (
                <div className="opacity-50 pointer-events-none">
                  {orderedProfileIds.map(pid => {
                    const p = profileById.get(pid);
                    if (!p) return null;
                    return (
                      <ScheduleSortableEmployeeRow
                        key={p.id}
                        id={p.id}
                        profile={p}
                        weekDays={weekDays}
                        shiftDateLookup={shiftDateLookup}
                        shiftTypeLookup={shiftTypeLookup}
                        onCellClick={() => { }}
                        editingNameId={null}
                        nameInput={""}
                        setNameInput={() => { }}
                        onNameClick={() => { }}
                        onSaveName={() => { }}
                        onDeleteEmployee={() => { }}
                        isReadOnly={isReadOnly}
                        gridFocus={gridFocus}
                        onCellFocus={handleCellFocus}
                      />
                    );
                  })}
                </div>
              )}

              <div
                className="bb-schedule-grid bb-schedule-foh-row grid border-t border-border bg-muted/50 sticky bottom-0 z-[15]"
                style={SCHEDULE_GRID_ROW_STYLE}
              >
                <div className="bb-schedule-name-cell px-2 py-1.5 border-r border-b border-border flex items-center justify-center bg-card/80 sticky left-0 z-20 bb-sticky-scroll-cell">
                </div>
                {weekDays.map(date => {
                  const fohCount = new Set(
                    shifts
                      .filter(s => {
                        const loc = s.metadata?.location?.trim();
                        const isSameDay = isSameThaiDay(s.start_time, date);
                        const isActiveEmployee = s.employee_id && activeProfileIds.has(s.employee_id);
                        return isSameDay
                          && s.status !== 'cancelled'
                          && s.status !== 'on_leave'
                          && isActiveEmployee
                          && validShiftValues.has(loc || '');
                      })
                      .map(s => s.employee_id)
                  ).size;
                  const holiday = holidayByDate.get(date);
                  const headcountLimit = holiday
                    ? INSIGHT_THRESHOLDS.publicHolidayHeadcountLimit
                    : INSIGHT_THRESHOLDS.weeklyHeadcountLimits[(new Date(`${date}T00:00:00`).getDay() + 6) % 7];
                  const isUnderstaffed = fohCount <= headcountLimit;
                  const isToday = date === todayStr;
                  return (
                    <div
                      key={`foh-${date}`}
                      onPointerEnter={() => handleCellFocus('', date)}
                      className={cn(
                        'bb-schedule-foh-cell p-1.5 border-r last:border-0 border-border flex items-center justify-center transition-colors duration-150',
                        scheduleCrosshairColumnHeaderClass(date, gridFocus),
                        isToday && 'is-today',
                        isUnderstaffed && 'bg-amber-50/80 dark:bg-amber-950/30',
                      )}
                    >
                      <span
                        className={cn(
                          'bb-schedule-foh-count tabular-nums inline-flex items-center gap-1.5',
                          fohCount > 0 ? 'has-staff' : 'is-empty',
                        )}
                        aria-label={isUnderstaffed
                          ? `${holiday?.name ? `${holiday.name} ` : ''}มีพนักงาน ${fohCount} คน ต้องมีมากกว่า ${headcountLimit} คนจึงไม่แสดงการแจ้งเตือน`
                          : undefined}
                      >
                        {fohCount}
                        {isUnderstaffed && (
                          <span
                            aria-hidden="true"
                            className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-100 px-1 text-[10px] font-semibold leading-none text-amber-900 ring-1 ring-amber-300 dark:bg-amber-900/70 dark:text-amber-100 dark:ring-amber-700"
                          >
                            !
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </main>

      {selectedCell ? (
        <ScheduleShiftPickerPortal
          anchor={selectedCell}
          employeeName={profileById.get(selectedCell.employeeId)?.full_name}
          shiftTypes={shiftTypes}
          isReadOnly={isReadOnly}
          onDismiss={() => setSelectedCell(null)}
          onSelect={handleSave}
          onClear={handleClear}
        />
      ) : null}

      <ExportProgressOverlay
        visible={isExportingImage}
        title="กำลังบันทึกรูปภาพ"
        subtitle="กำลังจัดตำแหน่งตารางงาน..."
      />
      <ExportProgressOverlay
        visible={loading}
        variant="save"
        title="กำลังบันทึกข้อมูล"
        subtitle="กรุณารอสักครู่..."
      />
      {holidaySyncNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 top-4 z-50 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-sm"
        >
          อัปเดตแล้ว
        </div>
      )}
      <PageStatusBanner message={pageNotice} />

      <ShiftSettingsModal
        open={showShiftSettingsModal}
        shiftTypes={shiftTypes}
        isSaving={shiftSettingsSaving}
        onClose={() => !shiftSettingsSaving && setShowShiftSettingsModal(false)}
        onSave={handleSaveShiftSettings}
      />

      <ScheduleManagementModal
        open={scheduleManagement.showManagementModal}
        onClose={scheduleManagement.closeManagementModal}
        mgmtModalScrollRef={scheduleManagement.mgmtModalScrollRef}
        mgmtHistoryScrollRef={scheduleManagement.mgmtHistoryScrollRef}
        mgmtHistoryLoadMoreRef={scheduleManagement.mgmtHistoryLoadMoreRef}
        managementForm={scheduleManagement.managementForm}
        setManagementForm={scheduleManagement.setManagementForm}
        editingHistoryId={scheduleManagement.editingHistoryId}
        saveSuccess={scheduleManagement.saveSuccess}
        loading={scheduleManagement.loading}
        historyFilter={scheduleManagement.historyFilter}
        setHistoryFilter={scheduleManagement.setHistoryFilter}
        mgmtHistory={scheduleManagement.mgmtHistory}
        mgmtHistoryLoading={scheduleManagement.mgmtHistoryLoading}
        mgmtHistoryLoadingMore={scheduleManagement.mgmtHistoryLoadingMore}
        mgmtHistoryHasMore={scheduleManagement.mgmtHistoryHasMore}
        mgmtColumns={scheduleManagement.mgmtColumns}
        mgmtTableWidth={scheduleManagement.mgmtTableWidth}
        profiles={scheduleManagement.profiles}
        shiftTypes={scheduleManagement.shiftTypes}
        confirmDeleteId={scheduleManagement.confirmDeleteId}
        onColumnResize={scheduleManagement.handleColumnResize}
        onColumnResizeEnd={scheduleManagement.handleColumnResizeEnd}
        onEditHistory={scheduleManagement.handleEditHistory}
        onCancelEditHistory={scheduleManagement.cancelEditHistory}
        onRequestDeleteHistory={scheduleManagement.requestDeleteHistory}
        onSaveManagement={() => void scheduleManagement.handleSaveManagement()}
        onFetchMoreHistory={() => void scheduleManagement.fetchMgmtHistory()}
      />

      <ModalPortal>
      <FadeModalScaffold
        open={showCopyPreviousWeekConfirm}
        onClose={() => {
          if (!isCopyingPreviousWeek) setShowCopyPreviousWeekConfirm(false);
        }}
        zIndex={APP_MODAL_ABOVE_FAB_Z_INDEX}
        overlayClassName={SCHEDULE_MODAL_OVERLAY}
        panelClassName={cn(
          SCHEDULE_MODAL_PANEL,
          'w-full max-w-sm rounded-2xl border border-border shadow-2xl',
        )}
        centerScrollable
        keyboardAware
        layoutClassName="items-center justify-center min-w-0 w-full max-w-[100dvw] px-[max(1rem,env(safe-area-inset-left))] py-4 pr-[max(1rem,env(safe-area-inset-right))]"
        aria-label="ยืนยันคัดลอกสัปดาห์ก่อน"
      >
        <ScheduleModalHeader
          icon={<Copy className="h-5 w-5" strokeWidth={1.5} />}
          title="คัดลอกสัปดาห์ก่อน"
          subtitle={
            copyPreviousWeekRangeLabel
              ? `คัดลอกกะจาก ${copyPreviousWeekRangeLabel.sourceLabel} มาเติมช่องว่างในสัปดาห์ ${copyPreviousWeekRangeLabel.targetLabel} เท่านั้น`
              : 'คัดลอกกะจากสัปดาห์ก่อนหน้ามาเติมช่องว่างในสัปดาห์ที่กำลังดู'
          }
          tone="accent"
          onClose={() => {
            if (!isCopyingPreviousWeek) setShowCopyPreviousWeekConfirm(false);
          }}
          closeDisabled={isCopyingPreviousWeek}
        />
        <p className="px-5 pb-1 text-[13px] leading-relaxed text-muted-foreground">
          ช่องที่มีกะอยู่แล้ว กะยกเลิก หรือคำขอลาจะไม่ถูกทับ ต้องการดำเนินการต่อหรือไม่
        </p>
        <div className={cn(SCHEDULE_MODAL_FOOTER, 'border-t-0 pt-2')}>
          <button
            type="button"
            onClick={() => setShowCopyPreviousWeekConfirm(false)}
            disabled={isCopyingPreviousWeek}
            className={cn(SCHEDULE_BTN_GHOST, 'flex-1')}
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={() => void handleCopyPreviousWeek()}
            disabled={isCopyingPreviousWeek}
            aria-busy={isCopyingPreviousWeek}
            className={cn(SCHEDULE_BTN_PRIMARY, 'inline-flex flex-1 items-center justify-center gap-2')}
          >
            {isCopyingPreviousWeek ? (
              <>
                <LoadingIcon size="md" />
                กำลังคัดลอก…
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden />
                ยืนยันคัดลอก
              </>
            )}
          </button>
        </div>
      </FadeModalScaffold>
      </ModalPortal>

      <ModalPortal>
      <FadeModalScaffold
        open={showAddEmployeeModal}
        onClose={() => setShowAddEmployeeModal(false)}
        zIndex={APP_MODAL_ABOVE_FAB_Z_INDEX}
        overlayClassName={SCHEDULE_MODAL_OVERLAY}
        panelClassName={cn(SCHEDULE_MODAL_PANEL_SHEET, 'p-0 text-foreground')}
        panelVariant="sheet"
        aria-label="เพิ่มพนักงานใหม่"
      >
            <ScheduleModalHeader
              icon={<Plus className="h-5 w-5" strokeWidth={1.5} />}
              title="เพิ่มพนักงานใหม่"
              subtitle="กรอกชื่อพนักงานเพื่อเพิ่มในแถวตารางงาน"
              tone="accent"
              onClose={() => setShowAddEmployeeModal(false)}
            />
            <div className="space-y-4 px-5 pb-5 max-md:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              <div className="space-y-1.5">
                <label htmlFor="schedule-new-employee-name" className={SCHEDULE_FORM_LABEL}>ชื่อ</label>
                <input
                  id="schedule-new-employee-name"
                  name="schedule-new-employee-name"
                  autoFocus
                  type="text"
                  value={newEmployeeName}
                  onChange={e => setNewEmployeeName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleAddEmployee()}
                  placeholder="กรอกชื่อพนักงาน"
                  className={SCHEDULE_FIELD_INPUT}
                />
              </div>
              <div className="flex gap-3 pt-1">
                <button
                  onClick={() => setShowAddEmployeeModal(false)}
                  className={cn(SCHEDULE_BTN_GHOST, 'flex-1')}
                >
                  ยกเลิก
                </button>
                <button
                  onClick={handleAddEmployee}
                  disabled={loading || !newEmployeeName.trim()}
                  className={cn(SCHEDULE_BTN_PRIMARY, 'flex-1')}
                >
                  {loading ? <LoadingIcon size="md" /> : <Plus className="w-4 h-4" />}
                  ยืนยัน
                </button>
              </div>
            </div>
      </FadeModalScaffold>
      </ModalPortal>

      <ModalPortal>
      <FadeModalScaffold
        open={showRegularHolidayModal}
        onClose={() => setShowRegularHolidayModal(false)}
        zIndex={APP_MODAL_ABOVE_FAB_Z_INDEX}
        overlayClassName={SCHEDULE_MODAL_OVERLAY}
        panelClassName={cn(
          SCHEDULE_MODAL_PANEL,
          'max-h-[90dvh] max-md:h-[90dvh] min-h-0 md:max-w-3xl md:max-h-[90vh] pb-[env(safe-area-inset-bottom,0px)]',
        )}
        aria-label="จัดการวันหยุดประจำ"
      >
            <ScheduleModalHeader
              icon={<Calendar className="h-5 w-5" strokeWidth={1.5} />}
              title="จัดการวันหยุดประจำ"
              tone="calendar"
              onClose={() => setShowRegularHolidayModal(false)}
            />

            <div
              data-testid="regular-holiday-modal-scroll"
              className="flex flex-1 min-h-0 min-w-0 flex-col overflow-y-auto px-5 bb-smooth-scroll bb-scroll-xy overscroll-y-contain md:pb-6"
            >
              <div
                data-testid="regular-holiday-modal-layout"
                className="flex flex-col md:flex-row gap-6"
              >
                {/* Form first on mobile so day picker is not buried under the summary grid */}
                <div className="flex flex-col w-full md:w-[260px] shrink-0">
                  <div className="flex flex-col space-y-6">
                    <div className="space-y-1.5">
                      <label className={SCHEDULE_FORM_LABEL}>พนักงาน</label>
                      <RoundedSelect
                        value={holidayFormEmployee}
                        onChange={(e) => {
                          setHolidayFormEmployee(e.target.value);
                          setHolidayFormDays(regularHolidays[e.target.value] || []);
                          setHolidaySaveSuccess(false);
                        }}
                        wrapperClassName="w-full"
                      >
                        <option value="">เลือกพนักงาน...</option>
                        {profiles.map(p => (
                          <option key={p.id} value={p.id}>{p.full_name}</option>
                        ))}
                      </RoundedSelect>
                    </div>
                    
                    {holidayFormEmployee && (
                      <div className="space-y-2.5">
                        <label className={SCHEDULE_FORM_LABEL}>เลือกวันหยุดประจำสัปดาห์</label>
                        <div
                          data-testid="regular-holiday-day-picker"
                          className="grid grid-cols-4 gap-2"
                        >
                          {[
                            { id: 1, label: 'จ.' },
                            { id: 2, label: 'อ.' },
                            { id: 3, label: 'พ.' },
                            { id: 4, label: 'พฤ.' },
                            { id: 5, label: 'ศ.' },
                            { id: 6, label: 'ส.' },
                            { id: 0, label: 'อา.' },
                          ].map(day => {
                            const isSelected = holidayFormDays.includes(day.id);
                            return (
                              <button
                                key={day.id}
                                type="button"
                                onClick={() => {
                                  setHolidayFormDays(prev => 
                                    prev.includes(day.id) ? prev.filter(d => d !== day.id) : [...prev, day.id]
                                  );
                                  setHolidaySaveSuccess(false);
                                }}
                                className={cn(
                                  SCHEDULE_DAY_TOGGLE,
                                  isSelected ? SCHEDULE_DAY_TOGGLE_SELECTED : SCHEDULE_DAY_TOGGLE_IDLE,
                                )}
                              >
                                {day.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="hidden md:block pt-4 border-t border-border mt-6 space-y-3">
                    {holidaySaveSuccess && (
                      <ScheduleSuccessBanner message="บันทึกข้อมูลสำเร็จนะคะ" />
                    )}
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setShowRegularHolidayModal(false)}
                        className={cn(SCHEDULE_BTN_GHOST, 'flex-1')}
                      >
                        ปิดหน้าต่าง
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveRegularHolidays}
                        disabled={!holidayFormEmployee}
                        className={cn(SCHEDULE_BTN_PRIMARY, 'flex-1')}
                      >
                        บันทึกข้อมูล
                      </button>
                    </div>
                  </div>
                </div>

                {/* Summary overview cards */}
                <div className="flex w-full min-w-0 flex-col rounded-2xl border border-border/80 bg-muted/10 p-4">
                  <div
                    data-testid="regular-holiday-summary-scroll"
                    className="overflow-y-auto bb-smooth-scroll bb-scroll-xy overscroll-y-contain -mx-1 px-1 pb-3"
                  >
                    <ul
                      data-testid="regular-holiday-summary-grid"
                      className="grid grid-cols-3 gap-2 list-none p-0 m-0"
                    >
                      {profiles.map(p => {
                        const days = regularHolidays[p.id] || [];
                        if (days.length === 0) return null;
                        const sortedDays = [...days].sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b));

                        return (
                          <li
                            key={p.id}
                            className="flex min-h-[62px] min-w-0 flex-col items-start gap-1.5 rounded-2xl border border-border/80 bg-card px-2.5 py-2.5 shadow-sm"
                          >
                            <span className="w-full truncate text-[13px] font-normal leading-5 text-foreground" title={p.full_name}>
                              {p.full_name}
                            </span>
                            <span className="flex w-full flex-wrap gap-x-1.5 gap-y-0.5 text-[12px] font-normal leading-4 text-foreground/70">
                              {sortedDays.map(d => (
                                <span key={d} className="whitespace-nowrap">{SCHEDULE_DAY_LABELS[d]}</span>
                              ))}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    {profiles.every(p => (regularHolidays[p.id] || []).length === 0) && (
                      <p className="text-[13px] text-foreground/50 px-1 py-2">ยังไม่มีการกำหนดวันหยุดประจำ</p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div
              data-testid="regular-holiday-modal-footer"
              className="md:hidden shrink-0 border-t border-border px-5 py-4 space-y-3 bg-card"
            >
              {holidaySaveSuccess && (
                <ScheduleSuccessBanner message="บันทึกข้อมูลสำเร็จนะคะ" />
              )}
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowRegularHolidayModal(false)}
                  className={cn(SCHEDULE_BTN_GHOST, 'flex-1')}
                >
                  ปิดหน้าต่าง
                </button>
                <button
                  type="button"
                  onClick={handleSaveRegularHolidays}
                  disabled={!holidayFormEmployee}
                  className={cn(SCHEDULE_BTN_PRIMARY, 'flex-1')}
                >
                  บันทึกข้อมูล
                </button>
              </div>
            </div>
      </FadeModalScaffold>
      </ModalPortal>

      <TextConfirmDialog
        open={scheduleManagement.confirmDeleteHistoryItem !== null}
        title="ลบประวัติการจัดการ"
        description={
          scheduleManagement.confirmDeleteHistoryItem
            ? `คุณต้องการลบประวัติการจัดการของ ${scheduleManagement.confirmDeleteHistoryItem.employee_name} วันที่ ${format(new Date(scheduleManagement.confirmDeleteHistoryItem.startDate), 'dd/MM/yyyy')} ใช่หรือไม่?\n(การกระทำนี้จะลบกะการทำงานในช่วงนี้ออกด้วย)`
            : undefined
        }
        confirmLabel="ลบประวัติ"
        destructive
        busy={scheduleManagement.confirmDeleteId === scheduleManagement.confirmDeleteHistoryItem?.id}
        onClose={() => scheduleManagement.setConfirmDeleteHistoryItem(null)}
        onConfirm={() => void scheduleManagement.executeDeleteHistory()}
        zIndex={APP_MODAL_ABOVE_FAB_Z_INDEX}
      />
      <TextConfirmDialog
        open={confirmDeleteEmployeeId !== null}
        title="ลบพนักงานถาวร"
        description="คุณแน่ใจหรือไม่ที่จะลบพนักงานคนนี้ถาวร? การกระทำนี้ไม่สามารถย้อนกลับได้ และจะลบกะงานทั้งหมดที่เกี่ยวข้องด้วย"
        confirmLabel="ลบพนักงาน"
        destructive
        busy={loading}
        onClose={() => setConfirmDeleteEmployeeId(null)}
        onConfirm={() => void executeDeleteEmployee()}
        zIndex={APP_MODAL_ABOVE_FAB_Z_INDEX}
      />
      <TextConfirmDialog
        open={showGoogleSheetSyncConfirm}
        title="ซิงค์ Google Sheet"
        description={
          googleSheetWeekLabel
            ? `ซิงค์ Google Sheet สำหรับสัปดาห์\n${googleSheetWeekLabel} เท่านั้น`
            : undefined
        }
        confirmLabel="ซิงค์"
        cancelAccent="destructive-filled"
        confirmAccent="success-pastel-green"
        viewportCentered
        portaled
        busy={isSyncingGoogleSheet}
        onClose={() => !isSyncingGoogleSheet && setShowGoogleSheetSyncConfirm(false)}
        onConfirm={() => void executeSyncGoogleSheet()}
        zIndex={APP_MODAL_ABOVE_FAB_Z_INDEX}
      />
      <TextConfirmDialog
        open={googleSheetSyncOutcome !== null}
        title={
          googleSheetSyncOutcome?.kind === 'success'
            ? 'ซิงค์สำเร็จ'
            : 'ซิงค์ไม่สำเร็จ'
        }
        description={googleSheetSyncOutcome?.body}
        confirmLabel="รับทราบ"
        hideCancel
        confirmAccent={
          googleSheetSyncOutcome?.kind === 'success' ? 'success-pastel-green' : 'default'
        }
        destructive={googleSheetSyncOutcome?.kind === 'error'}
        viewportCentered
        portaled
        onClose={() => setGoogleSheetSyncOutcome(null)}
        onConfirm={() => setGoogleSheetSyncOutcome(null)}
        zIndex={APP_MODAL_ABOVE_FAB_Z_INDEX}
      />

      {toastAlert && (
        <FloatingAlert
          message={toastAlert.message}
          anchor={{ x: toastAlert.x, y: toastAlert.y }}
          onDismiss={() => setToastAlert(null)}
        />
      )}
    </div>
  );
}
