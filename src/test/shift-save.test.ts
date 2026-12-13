import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const shiftActionsPath = path.resolve(__dirname, '../app/actions/shift-actions.ts');
const scheduleClientPath = path.resolve(
  __dirname,
  '../app/[locale]/schedule/ScheduleClient.tsx',
);

describe('saveShift persistence', () => {
  test('saveShift replaces employee/day slot via delete then insert (no upsert onConflict)', () => {
    const source = fs.readFileSync(shiftActionsPath, 'utf-8');
    const saveShiftBody = source.slice(
      source.indexOf('export async function saveShift'),
      source.indexOf('export async function deleteManagementHistoryRange'),
    );

    expect(saveShiftBody).not.toContain("onConflict: 'employee_id,start_time'");
    expect(saveShiftBody).toMatch(/\.delete\(\)[\s\S]*\.eq\('employee_id'/);
    expect(saveShiftBody).toMatch(/\.insert\([\s\S]*\)[\s\S]*\.select\(\)/);
    expect(saveShiftBody).toMatch(/\.delete\(\)[\s\S]*\.select\(/);
  });

  test('saveShift defers audit log but revalidates before response', () => {
    const source = fs.readFileSync(shiftActionsPath, 'utf-8');
    const saveShiftBody = source.slice(
      source.indexOf('export async function saveShift'),
      source.indexOf('export async function deleteManagementHistoryRange'),
    );

    expect(saveShiftBody).toContain('after(async () => {');
    expect(saveShiftBody).toMatch(/after\(async \(\) => \{[\s\S]*recordDataChange/);
    expect(saveShiftBody).toMatch(
      /after\(async \(\) => \{\s*await recordDataChange\([\s\S]*?\}\);\s*\n\s*await revalidateAppPaths\(\);/,
    );
  });

  test('saveShift refreshes daily schedule notifications for the edited date', () => {
    const source = fs.readFileSync(shiftActionsPath, 'utf-8');
    const saveShiftBody = source.slice(
      source.indexOf('export async function saveShift'),
      source.indexOf('export async function deleteManagementHistoryRange'),
    );

    expect(saveShiftBody).toContain('scheduleDailyReportRefreshForDate');
  });

  test('handleSave surfaces server errors to the user', () => {
    const source = fs.readFileSync(scheduleClientPath, 'utf-8');
    expect(source).toMatch(/\[handleSave\] Server action failed[\s\S]*showPageNotice\(/);
  });
});

describe('saveShift server action', () => {
  const mockDeleteMaybeSingle = vi.fn();
  const mockDeleteSelect = vi.fn();
  const mockDeleteSecondEq = vi.fn();
  const mockDeleteFirstEq = vi.fn();
  const mockInsertSingle = vi.fn();
  const mockInsertSelect = vi.fn();
  const mockDelete = vi.fn();
  const mockInsert = vi.fn();
  const mockShiftBeforeMaybeSingle = vi.fn();
  const mockShiftBeforeSecondEq = vi.fn();
  const mockShiftBeforeFirstEq = vi.fn();
  const mockSelect = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';

    mockShiftBeforeMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockShiftBeforeSecondEq.mockReturnValue({ maybeSingle: mockShiftBeforeMaybeSingle });
    mockShiftBeforeFirstEq.mockReturnValue({
      eq: mockShiftBeforeSecondEq,
      maybeSingle: mockShiftBeforeMaybeSingle,
    });
    mockSelect.mockReturnValue({ eq: mockShiftBeforeFirstEq });

    mockDeleteMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockDeleteSelect.mockReturnValue({ maybeSingle: mockDeleteMaybeSingle });
    mockDeleteSecondEq.mockImplementation(() =>
      Promise.resolve({ error: null }) as unknown as ReturnType<typeof mockDeleteSecondEq>,
    );
    mockDeleteFirstEq.mockReturnValue({ eq: mockDeleteSecondEq, select: mockDeleteSelect });
    mockDelete.mockReturnValue({ eq: mockDeleteFirstEq });

    mockInsertSingle.mockResolvedValue({
      data: {
        id: 'shift-1',
        employee_id: 'emp-1',
        start_time: '2026-08-11T00:00:00',
        end_time: '2026-08-11T23:59:59',
        status: 'scheduled',
        metadata: { location: '6:30' },
      },
      error: null,
    });
    mockInsertSelect.mockReturnValue({ single: mockInsertSingle });
    mockInsert.mockReturnValue({ select: mockInsertSelect });
  });

  test('persists a new shift for an employee/day slot', async () => {
    vi.doMock('next/headers', () => ({
      cookies: vi.fn().mockResolvedValue({
        get: (name: string) =>
          name === 'bb_auth_pin_verified' ? { value: 'true' } : undefined,
      }),
    }));
    vi.doMock('next/cache', () => ({
      unstable_noStore: vi.fn(),
      revalidatePath: vi.fn(),
    }));
    vi.doMock('next/server', async (importOriginal) => {
      const actual = await importOriginal<typeof import('next/server')>();
      return {
        ...actual,
        after: vi.fn(() => {}),
      };
    });
    vi.doMock('@/lib/session-revocation', () => ({
      isSessionFingerprintRevoked: vi.fn().mockResolvedValue(false),
    }));
    vi.doMock('@/app/actions/data-change-log-actions', () => ({
      recordDataChange: vi.fn().mockResolvedValue({ success: true }),
    }));
    vi.doMock('@/lib/proactive-insights/schedule-evaluation', () => ({
      scheduleProactiveInsightEvaluation: vi.fn(),
    }));
    vi.doMock('@/lib/daily-report-notification', () => ({
      refreshDailyReportNotificationsForDate: vi.fn().mockResolvedValue(undefined),
    }));
    vi.doMock('@/lib/policies/server-gate', () => ({
      requireMutationAccess: vi.fn().mockResolvedValue(null),
    }));
    vi.doMock('@/lib/security/server-auth', () => ({
      requireServiceRoleKey: () => 'service-role-key',
    }));
    vi.doMock('@supabase/supabase-js', () => ({
      createClient: vi.fn(() => ({
        from: vi.fn(() => ({
          delete: mockDelete,
          insert: mockInsert,
          select: mockSelect,
        })),
      })),
    }));

    const { saveShift } = await import('@/app/actions/shift-actions');
    const result = await saveShift({
      employee_id: 'emp-1',
      start_time: '2026-08-11T00:00:00',
      end_time: '2026-08-11T23:59:59',
      status: 'scheduled',
      metadata: { location: '6:30' },
    });

    expect(result.success).toBe(true);
    expect(mockDelete).toHaveBeenCalled();
    expect(mockInsert).toHaveBeenCalled();
    expect(mockInsertSingle).toHaveBeenCalled();
  }, 60_000);
});
