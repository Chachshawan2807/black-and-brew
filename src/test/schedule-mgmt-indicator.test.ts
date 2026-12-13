import { describe, expect, it } from 'vitest';
import { hasScheduleManagementIndicator } from '@/lib/schedule/mgmt-indicator';

describe('hasScheduleManagementIndicator', () => {
  it('returns true when is_management or remark is set', () => {
    expect(hasScheduleManagementIndicator({ is_management: true })).toBe(true);
    expect(hasScheduleManagementIndicator({ remark: 'ลา' })).toBe(true);
  });

  it('returns false for empty metadata', () => {
    expect(hasScheduleManagementIndicator(undefined)).toBe(false);
    expect(hasScheduleManagementIndicator({})).toBe(false);
  });
});