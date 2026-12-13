import type { Shift } from '@/types';

/** True when a shift cell should show the management (leave / shift-change) dot. */
export function hasScheduleManagementIndicator(metadata?: Shift['metadata']): boolean {
  return Boolean(metadata?.is_management || metadata?.remark);
}