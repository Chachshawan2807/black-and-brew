import type { CSSProperties } from 'react';
import { SCHEDULE_GRID_TEMPLATE } from '@/lib/schedule/grid-layout';

export const SCHEDULE_DAY_LABELS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'] as const;

export const SCHEDULE_GRID_ROW_STYLE: CSSProperties = {
  gridTemplateColumns: SCHEDULE_GRID_TEMPLATE,
};

export type ScheduleMgmtHistoryColumnDef = {
  id: string;
  label: string;
  width: string;
};

export const DEFAULT_SCHEDULE_MGMT_HISTORY_COLUMNS: ScheduleMgmtHistoryColumnDef[] = [
  { id: 'employee_name', label: 'พนักงาน', width: '96px' },
  { id: 'date_range', label: 'วันที่', width: '108px' },
  { id: 'shift_type', label: 'ประเภท', width: '88px' },
  { id: 'remark', label: 'หมายเหตุ', width: '120px' },
  { id: 'actions', label: 'จัดการ', width: '96px' },
];