'use client';

import { LoadingIcon } from '@/components/ui/loading-icon';
import { ClickableDateRangePicker } from '@/components/ui/ClickableDateRangePicker';
import { FadeModalScaffold } from '@/components/ui/fade-modal-scaffold';
import { ModalPortal } from '@/components/ui/modal-portal';
import { HintTooltip } from '@/components/ui/hint-tooltip';
import { RoundedSelect } from '@/components/ui/rounded-select';
import { APP_MODAL_ABOVE_FAB_Z_INDEX } from '@/lib/floating-action-layout';
import { CalendarDays, Pencil, Trash2, UserCog } from '@/lib/icons';
import type { ScheduleMgmtHistoryColumnDef } from '@/lib/schedule/schedule-grid-constants';
import { formatMgmtHistoryDateRange } from '@/lib/schedule/mgmt-history-column-widths';
import type { ManagementHistoryItem } from '@/lib/schedule/mgmt-history';
import type { ShiftTypeDisplay } from '@/lib/shift-type-config';
import { cn } from '@/lib/utils';
import type { Profile } from '@/types';
import type { RefObject } from 'react';
import { ScheduleMgmtHistoryColumnHeader } from './ScheduleMgmtHistoryColumnHeader';
import {
  SCHEDULE_BTN_SECONDARY,
  SCHEDULE_FORM_LABEL,
  SCHEDULE_MODAL_FOOTER,
  SCHEDULE_MODAL_OVERLAY,
  SCHEDULE_MODAL_PANEL,
  SCHEDULE_TEXTAREA,
  ScheduleEmptyState,
  ScheduleModalCloseButton,
  ScheduleModalSectionHeader,
  ScheduleManagementSaveButton,
} from './schedule-ui-primitives';
import type { ScheduleManagementFormState } from '@/hooks/use-schedule-management-modal';

export interface ScheduleManagementModalProps {
  open: boolean;
  onClose: () => void;
  mgmtModalScrollRef: RefObject<HTMLDivElement | null>;
  mgmtHistoryScrollRef: RefObject<HTMLDivElement | null>;
  mgmtHistoryLoadMoreRef: RefObject<HTMLTableRowElement | null>;
  managementForm: ScheduleManagementFormState;
  setManagementForm: React.Dispatch<React.SetStateAction<ScheduleManagementFormState>>;
  editingHistoryId: string | null;
  saveSuccess: boolean;
  loading: boolean;
  historyFilter: { start: string; end: string };
  setHistoryFilter: React.Dispatch<React.SetStateAction<{ start: string; end: string }>>;
  mgmtHistory: ManagementHistoryItem[];
  mgmtHistoryLoading: boolean;
  mgmtHistoryLoadingMore: boolean;
  mgmtHistoryHasMore: boolean;
  mgmtColumns: ScheduleMgmtHistoryColumnDef[];
  mgmtTableWidth: number;
  profiles: Profile[];
  shiftTypes: ShiftTypeDisplay[];
  confirmDeleteId: string | null;
  onColumnResize: (id: string, width: number) => void;
  onColumnResizeEnd: (id: string, width: number) => void;
  onEditHistory: (item: ManagementHistoryItem) => void;
  onCancelEditHistory: () => void;
  onRequestDeleteHistory: (item: ManagementHistoryItem) => void;
  onSaveManagement: () => void;
  onFetchMoreHistory: () => void;
}

export function ScheduleManagementModal({
  open,
  onClose,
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
  confirmDeleteId,
  onColumnResize,
  onColumnResizeEnd,
  onEditHistory,
  onCancelEditHistory,
  onRequestDeleteHistory,
  onSaveManagement,
  onFetchMoreHistory,
}: ScheduleManagementModalProps) {
  return (
    <ModalPortal>
      <FadeModalScaffold
        open={open}
        onClose={onClose}
        zIndex={APP_MODAL_ABOVE_FAB_Z_INDEX}
        overlayClassName={SCHEDULE_MODAL_OVERLAY}
        panelClassName={cn(
          SCHEDULE_MODAL_PANEL,
          'max-h-[90dvh] max-md:h-[90dvh] min-h-0 overflow-hidden md:w-fit md:max-w-[calc(100vw-2rem)] pb-[env(safe-area-inset-bottom)]',
        )}
        panelOnClick={(e) => e.stopPropagation()}
        aria-label="จัดการพนักงานและกะ"
      >
        <ScheduleModalCloseButton onClose={onClose} />

        <div
          ref={mgmtModalScrollRef}
          className="flex flex-1 min-h-0 min-w-0 overflow-y-auto md:overflow-hidden flex-col md:flex-row md:items-stretch bb-smooth-scroll overscroll-y-contain"
        >
          <div className="w-full md:w-[340px] flex flex-col border-b md:border-b-0 md:border-r border-border shrink-0 md:min-h-0 md:self-stretch">
            <ScheduleModalSectionHeader
              icon={<UserCog className="w-5 h-5" strokeWidth={1.5} />}
              title="การลา / เปลี่ยนกะ"
              tone="accent"
              className="management-form-container"
            />

            <div className="p-5 space-y-5 md:flex-1 md:min-h-0 md:overflow-y-auto md:bb-smooth-scroll">
              <div className="space-y-1.5">
                <label className={SCHEDULE_FORM_LABEL}>พนักงาน</label>
                <RoundedSelect
                  value={managementForm.employeeId}
                  onChange={(e) =>
                    setManagementForm((prev) => ({ ...prev, employeeId: e.target.value }))
                  }
                  wrapperClassName="w-full"
                >
                  <option value="">เลือกพนักงาน...</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </RoundedSelect>
              </div>

              <div className="space-y-1.5">
                <label className={SCHEDULE_FORM_LABEL}>กะงาน / ประเภทการลา</label>
                <div className="grid grid-cols-3 gap-2">
                  {shiftTypes.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() =>
                        setManagementForm((prev) => ({ ...prev, shiftType: t.value }))
                      }
                      className={cn(
                        'h-10 w-full cursor-pointer truncate rounded-2xl border px-2 text-center text-[13px] font-normal shadow-sm bb-transition active:scale-[0.97]',
                        t.className,
                        managementForm.shiftType === t.value &&
                          'ring-2 ring-foreground/15 ring-offset-1 ring-offset-card',
                      )}
                      style={t.style}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className={SCHEDULE_FORM_LABEL}>ระบุช่วงวันที่</label>
                <ClickableDateRangePicker
                  startValue={managementForm.startDate}
                  endValue={managementForm.endDate}
                  onChange={({ start, end }) =>
                    setManagementForm((prev) => ({ ...prev, startDate: start, endDate: end }))
                  }
                  containerClassName="w-full"
                />
              </div>

              <div className="space-y-1.5 pt-1">
                <label className={SCHEDULE_FORM_LABEL}>หมายเหตุ</label>
                <textarea
                  name="schedule-management-remark"
                  placeholder="รายละเอียดเพิ่มเติม..."
                  className={SCHEDULE_TEXTAREA}
                  value={managementForm.remark}
                  onChange={(e) =>
                    setManagementForm((prev) => ({ ...prev, remark: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className={SCHEDULE_MODAL_FOOTER}>
              <button
                type="button"
                onClick={editingHistoryId ? onCancelEditHistory : onClose}
                className={cn(SCHEDULE_BTN_SECONDARY, 'flex-1')}
              >
                {editingHistoryId ? 'ยกเลิกการแก้ไข' : 'ปิดหน้าต่าง'}
              </button>
              <ScheduleManagementSaveButton
                showSuccess={saveSuccess}
                isUpdate={Boolean(editingHistoryId)}
                disabled={loading}
                onClick={onSaveManagement}
                className={cn(editingHistoryId && 'bg-blue-600 hover:opacity-100 hover:bg-blue-700')}
              />
            </div>
          </div>

          <div className="flex flex-col min-w-0 w-full shrink-0 md:flex-1 md:min-h-0 md:overflow-hidden md:w-fit md:max-w-full md:self-stretch bg-muted/10">
            <ScheduleModalSectionHeader
              icon={<CalendarDays className="w-5 h-5" strokeWidth={1.5} />}
              title="ประวัติ"
              tone="calendar"
              className="pr-14"
            />

            <div className="p-4 border-b border-border bg-card/80 shrink-0">
              <ClickableDateRangePicker
                startValue={historyFilter.start}
                endValue={historyFilter.end}
                onChange={({ start, end }) => setHistoryFilter({ start, end })}
                startPlaceholder="กรองตั้งแต่วันที่"
                endPlaceholder="ถึงวันที่"
                containerClassName="w-full"
              />
            </div>

            <div
              ref={mgmtHistoryScrollRef}
              className="max-md:shrink-0 md:flex-1 md:min-h-0 md:overflow-y-auto md:overscroll-y-contain bb-smooth-scroll px-5 pt-5 pb-5"
            >
              {mgmtHistoryLoading && mgmtHistory.length === 0 ? (
                <ScheduleEmptyState
                  icon={<LoadingIcon size="lg" />}
                  message="กำลังโหลดประวัติ..."
                />
              ) : mgmtHistory.length === 0 ? (
                <ScheduleEmptyState
                  icon={<CalendarDays className="w-8 h-8" />}
                  message="ไม่พบประวัติการจัดการ"
                />
              ) : (
                <div className="w-fit max-w-full overflow-x-auto bb-smooth-scroll-chain-y bb-smooth-scroll border border-border rounded-2xl">
                  <table
                    className="text-left border-collapse"
                    style={{ tableLayout: 'fixed', width: mgmtTableWidth }}
                  >
                    <colgroup>
                      {mgmtColumns.map((col) => (
                        <col key={col.id} style={{ width: col.width }} />
                      ))}
                    </colgroup>
                    <thead className="sticky top-0 z-10 bg-card shadow-sm">
                      <tr>
                        {mgmtColumns.map((col, index) => (
                          <ScheduleMgmtHistoryColumnHeader
                            key={col.id}
                            col={col}
                            isLast={index === mgmtColumns.length - 1}
                            onResize={onColumnResize}
                            onResizeEnd={onColumnResizeEnd}
                          />
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {mgmtHistory.map((item, rowIndex) => (
                        <tr
                          key={item.id}
                          className={cn(
                            'border-b border-border hover:bg-muted/30 transition-colors',
                            rowIndex === mgmtHistory.length - 1 && 'last:border-b-0',
                          )}
                        >
                          <td className="p-3 text-[13px] font-normal text-foreground border-r border-border whitespace-nowrap bg-transparent">
                            {item.employee_name}
                          </td>
                          <td className="p-3 text-[12px] font-normal text-foreground border-r border-border whitespace-pre-line bg-transparent">
                            {formatMgmtHistoryDateRange(item.startDate, item.endDate)}
                          </td>
                          <td className="p-3 text-[12px] font-normal text-foreground border-r border-border whitespace-nowrap bg-transparent">
                            <span
                              className={`px-2 py-0.5 rounded-full ${item.color} border inline-block bb-pastel-surface`}
                              style={item.colorStyle}
                            >
                              {shiftTypes.find((t) => t.value === item.location)?.label ||
                                item.location}
                            </span>
                          </td>
                          <td
                            className={cn(
                              'p-3 text-[12px] font-normal text-foreground border-r border-border bg-transparent',
                              (item.remark || '-').length <= 24
                                ? 'whitespace-nowrap'
                                : 'whitespace-normal break-words [overflow-wrap:anywhere]',
                            )}
                          >
                            {item.remark || '-'}
                          </td>
                          <td
                            className={cn(
                              'p-3 text-center bg-transparent',
                              rowIndex === mgmtHistory.length - 1 && 'rounded-br-3xl',
                            )}
                          >
                            <div className="flex items-center justify-center gap-1.5">
                              <HintTooltip tip="แก้ไขประวัติ">
                                <button
                                  type="button"
                                  onClick={() => onEditHistory(item)}
                                  className="p-1.5 text-muted-foreground hover:text-blue-600 hover:bg-blue-50 rounded-lg bb-transition flex items-center justify-center"
                                  aria-label="แก้ไขประวัติ"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                              </HintTooltip>
                              <HintTooltip tip="ลบประวัติการจัดการ">
                                <button
                                  type="button"
                                  onClick={() => onRequestDeleteHistory(item)}
                                  disabled={confirmDeleteId === item.id}
                                  className="p-1.5 text-muted-foreground hover:text-red-600 hover:bg-red-50 rounded-lg bb-transition flex items-center justify-center disabled:opacity-50"
                                  aria-label="ลบประวัติการจัดการ"
                                >
                                  {confirmDeleteId === item.id ? (
                                    <LoadingIcon size="md" />
                                  ) : (
                                    <Trash2 className="w-4 h-4" />
                                  )}
                                </button>
                              </HintTooltip>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {(mgmtHistoryHasMore || mgmtHistoryLoadingMore) && (
                        <tr ref={mgmtHistoryLoadMoreRef}>
                          <td
                            colSpan={5}
                            className="p-3 text-center text-muted-foreground text-[12px] bg-transparent"
                          >
                            {mgmtHistoryLoadingMore ? (
                              <span className="inline-flex items-center gap-2">
                                <LoadingIcon size="md" />
                                กำลังโหลดประวัติเพิ่มเติม...
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={onFetchMoreHistory}
                                className="text-emerald-700 hover:text-emerald-800 underline underline-offset-2 cursor-pointer"
                              >
                                โหลดประวัติเก่าเพิ่มเติม
                              </button>
                            )}
                          </td>
                        </tr>
                      )}
                      {!mgmtHistoryHasMore && !mgmtHistoryLoadingMore && mgmtHistory.length > 0 && (
                        <tr>
                          <td
                            colSpan={5}
                            className="p-3 text-center text-muted-foreground text-[12px] bg-transparent"
                          >
                            แสดงครบแล้ว
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div
              className={cn(SCHEDULE_MODAL_FOOTER, 'hidden md:flex pointer-events-none')}
              aria-hidden="true"
            >
              <div className="flex-1 h-11 md:py-3" />
              <div className="flex-1 h-11 md:py-3" />
            </div>
          </div>
        </div>
      </FadeModalScaffold>
    </ModalPortal>
  );
}