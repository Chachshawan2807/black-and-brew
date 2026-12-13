'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { LAYOUT_DRAG_SPRING } from '@/lib/motion-presets';
import { GripVertical, Trash2 } from '@/lib/icons';
import { HintTooltip } from '@/components/ui/hint-tooltip';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { cn } from '@/lib/utils';
import { SCHEDULE_GRID_ROW_STYLE } from '@/lib/schedule/schedule-grid-constants';
import { hasScheduleManagementIndicator } from '@/lib/schedule/mgmt-indicator';
import {
  scheduleCrosshairCellClass,
  scheduleCrosshairNameClass,
  type ScheduleGridFocus,
} from '@/lib/schedule/grid-crosshair';
import {
  formatScheduleGridDateLabel,
  getScheduleEmployeeNameEditAriaLabel,
  getScheduleEmployeeNameInputName,
  getScheduleShiftCellAriaLabel,
  handleGridCellKeyboardActivate,
} from '@/lib/schedule-grid-cell-a11y';
import {
  getShiftForProfileDate,
  getShiftTypeForLocation,
  type ShiftDateLookup,
  type ShiftTypeLookup,
} from '@/lib/schedule/shift-lookups';
import type { ShiftTypeDisplay } from '@/lib/shift-type-config';
import type { Profile, Shift } from '@/types';

export interface ScheduleSortableEmployeeRowProps {
  id: string;
  profile: Profile;
  weekDays: string[];
  shiftDateLookup: ShiftDateLookup<Shift>;
  shiftTypeLookup: ShiftTypeLookup<ShiftTypeDisplay>;
  onCellClick: (employeeId: string, date: string, shift: Shift | undefined, x: number, y: number) => void;
  editingNameId: string | null;
  nameInput: string;
  setNameInput: (s: string) => void;
  onNameClick: (id: string, name: string) => void;
  onSaveName: (id: string) => void;
  onDeleteEmployee: (id: string) => void;
  isReadOnly?: boolean;
  gridFocus: ScheduleGridFocus;
  onCellFocus: (employeeId: string, date: string) => void;
}

export const ScheduleSortableEmployeeRow = React.memo(({
  id, profile, weekDays, shiftDateLookup, shiftTypeLookup, onCellClick,
  editingNameId, nameInput, setNameInput, onNameClick, onSaveName, onDeleteEmployee,
  isReadOnly = false,
  gridFocus,
  onCellFocus,
}: ScheduleSortableEmployeeRowProps) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition: dndTransition,
    isDragging
  } = useSortable({ id });

  const style: React.CSSProperties = {
    ...SCHEDULE_GRID_ROW_STYLE,
    transform: CSS.Translate.toString(transform),
    transition: dndTransition || 'transform 150ms cubic-bezier(0.2, 0, 0, 1)',
    zIndex: isDragging ? 100 : 1,
    willChange: 'transform',
  };

  return (
    <motion.div
      ref={setNodeRef}
      layout
      layoutId={id}
      style={style}
      transition={LAYOUT_DRAG_SPRING}
      className={cn(
        "bb-schedule-grid grid border-b border-border bb-transition relative bg-transparent",
        isDragging && "opacity-80 scale-[1.02] shadow-xl z-[100] bg-card ring-1 ring-border rounded-2xl cursor-grabbing"
      )}
    >
      <div
        onPointerEnter={() => onCellFocus(id, gridFocus?.date ?? weekDays[0] ?? '')}
        className={cn(
          'bb-schedule-name-cell w-full px-1 py-1 border-r border-b border-border flex items-center gap-0.5 bg-card sticky left-0 z-20 text-foreground font-normal bb-sticky-scroll-cell transition-colors duration-150 min-h-[48px] self-stretch',
          scheduleCrosshairNameClass(id, gridFocus),
        )}
      >
        <Tooltip delayDuration={150}>
          <TooltipTrigger asChild>
            <div
              {...attributes}
              {...(isReadOnly ? {} : listeners)}
              className={`bb-schedule-drag-handle relative z-[1] shrink-0 p-1.5 min-h-[44px] min-w-[40px] rounded-2xl bb-transition touch-none flex items-center justify-center bg-transparent shadow-none ${isReadOnly ? 'opacity-60 cursor-not-allowed text-foreground/20' : 'cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground'}`}
              aria-label="ลากเพื่อเปลี่ยนลำดับ"
            >
              <GripVertical className="w-5 h-5" />
            </div>
          </TooltipTrigger>
          <TooltipPrimitive.Portal>
            <TooltipContent side="right" align="center" sideOffset={8}>
              ลากเพื่อเปลี่ยนลำดับ
            </TooltipContent>
          </TooltipPrimitive.Portal>
        </Tooltip>

        <div className="group/name relative z-[1] flex flex-1 min-w-0 items-center">
          <div className="min-w-0 flex-1 py-0 pr-5">
            {editingNameId === id ? (
              <input
                autoFocus
                disabled={isReadOnly}
                className="w-full h-11 bg-card border border-blue-400 text-base font-normal text-foreground px-3 rounded-2xl outline-none disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onBlur={() => onSaveName(id)}
                onKeyDown={(e) => e.key === 'Enter' && onSaveName(id)}
                aria-label={getScheduleEmployeeNameEditAriaLabel(profile.full_name)}
                name={getScheduleEmployeeNameInputName(id)}
              />
            ) : (
              <button
                type="button"
                onClick={() => !isReadOnly && onNameClick(id, profile.full_name)}
                disabled={isReadOnly}
                aria-label={getScheduleEmployeeNameEditAriaLabel(profile.full_name)}
                className={`bb-schedule-nowrap text-[15px] font-normal text-foreground whitespace-nowrap leading-tight tracking-tight transition-colors block text-left w-full ${isReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-text hover:text-blue-600'}`}
              >
                {profile.full_name}
              </button>
            )}
          </div>
          <HintTooltip tip="ลบพนักงานถาวร">
            <button
              onClick={() => onDeleteEmployee(id)}
              disabled={isReadOnly}
              className="absolute right-0 top-1/2 -translate-y-1/2 shrink-0 w-8 h-8 flex items-center justify-center text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg bb-transition opacity-0 group-hover/name:opacity-100 focus:opacity-100 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              aria-label="ลบพนักงานถาวร"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </HintTooltip>
        </div>
      </div>

      {weekDays.map(date => {
        const shift = getShiftForProfileDate(shiftDateLookup, profile.id, date);
        const type = getShiftTypeForLocation(shiftTypeLookup, shift?.metadata?.location);
        const dateLabel = formatScheduleGridDateLabel(date);
        const shiftLabel = shift?.metadata?.location
          ? (type?.label || shift.metadata.location)
          : null;
        const cellAriaLabel = getScheduleShiftCellAriaLabel({
          employeeName: profile.full_name,
          dateLabel,
          shiftLabel,
          isManagement: hasScheduleManagementIndicator(shift?.metadata),
        });
        return (
          <div
            key={date}
            role="button"
            tabIndex={isReadOnly ? -1 : 0}
            aria-label={cellAriaLabel}
            onClick={(e) => !isReadOnly && onCellClick(profile.id, date, shift, e.clientX, e.clientY)}
            onKeyDown={(e) =>
              handleGridCellKeyboardActivate(
                e,
                () => {
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  onCellClick(
                    profile.id,
                    date,
                    shift,
                    rect.left + rect.width / 2,
                    rect.top + rect.height / 2,
                  );
                },
                isReadOnly,
              )
            }
            onPointerEnter={() => onCellFocus(profile.id, date)}
            onPointerDown={() => onCellFocus(profile.id, date)}
            className={cn(
              'p-1 border-r last:border-0 border-border min-h-[48px] group/cell relative transition-colors duration-150',
              scheduleCrosshairCellClass(profile.id, date, gridFocus),
              isReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
            )}
            title={shift?.metadata?.remark || (shift?.metadata?.is_management ? 'ลา / เปลี่ยนกะ' : '')}
          >
            {shift && (shift.status && shift.metadata?.location) ? (
              <div className="relative z-[1] h-full w-full">
                <div
                  className={`bb-schedule-nowrap h-full w-full rounded-lg border px-2 py-1.5 flex justify-center items-center text-center whitespace-nowrap bb-transition group-hover/cell:scale-[0.97] group-hover/cell:shadow-md shadow-sm ${type?.className || 'bb-pastel-surface bg-card border-border text-[#000000]'}`}
                  style={type?.style}
                >
                  <span className="bb-schedule-nowrap text-[14.5px] font-normal leading-none tracking-tight whitespace-nowrap">{type?.label || shift.metadata?.location}</span>
                </div>
                {hasScheduleManagementIndicator(shift.metadata) && (
                  <div
                    className="bb-schedule-mgmt-indicator pointer-events-none absolute top-2.5 right-2.5 z-10 h-1.5 w-1.5 rounded-full bg-blue-400/60"
                    aria-hidden
                  />
                )}
              </div>
            ) : (
              <div className="relative z-[1] h-full w-full rounded-lg border border-transparent bb-transition group-hover/cell:bg-gray-100/50" />
            )}
          </div>
        );
      })}
    </motion.div>
  );
});

ScheduleSortableEmployeeRow.displayName = 'ScheduleSortableEmployeeRow';