import fs from 'fs';
import path from 'path';
import { describe, expect, test } from 'vitest';

const scheduleClientPath = path.resolve(
  __dirname,
  '../app/[locale]/schedule/ScheduleClient.tsx',
);
const scheduleRowPath = path.resolve(
  __dirname,
  '../app/[locale]/schedule/_components/ScheduleSortableEmployeeRow.tsx',
);
const managementModalPath = path.resolve(
  __dirname,
  '../app/[locale]/schedule/_components/ScheduleManagementModal.tsx',
);
const managementHookPath = path.resolve(
  __dirname,
  '../hooks/use-schedule-management-modal.ts',
);

describe('schedule management blue dot indicator', () => {
  const scheduleClientCode = fs.readFileSync(scheduleClientPath, 'utf-8');
  const scheduleRowCode = fs.readFileSync(scheduleRowPath, 'utf-8');
  const managementModalCode = fs.readFileSync(managementModalPath, 'utf-8');
  const managementHookCode = fs.readFileSync(managementHookPath, 'utf-8');

  test('shift cell shows blue dot for management entries even without remark', () => {
    expect(scheduleRowCode).toContain('hasScheduleManagementIndicator');
    expect(scheduleRowCode).toMatch(/metadata\?\.is_management/);
    expect(scheduleRowCode).toMatch(/hasScheduleManagementIndicator\(shift\.metadata\)/);
    expect(scheduleRowCode).not.toMatch(/\{shift\.metadata\?\.remark && \(/);
  });

  test('management save persists is_management and refreshes local shift state', () => {
    expect(managementHookCode).toContain('saveManagementHistoryRange');
    expect(managementHookCode).toMatch(/setShifts\(\(prev\) => \{[\s\S]*insertedShifts/);
  });

  test('management blue dot stays inset and outside hover scale transform', () => {
    expect(scheduleRowCode).toMatch(/pointer-events-none absolute top-2\.5 right-2\.5/);
    expect(scheduleRowCode).toContain('bb-schedule-mgmt-indicator');
    expect(scheduleRowCode).toMatch(
      /<div className="relative z-\[1\] h-full w-full">[\s\S]*group-hover\/cell:scale-\[0\.97\][\s\S]*hasScheduleManagementIndicator\(shift\.metadata\)/,
    );
  });

  test('management modal uses bounded height with mobile outer scroll and desktop history scroll', () => {
    expect(managementModalCode).toMatch(
      /max-h-\[90dvh\] max-md:h-\[90dvh\] min-h-0 overflow-hidden/,
    );
    expect(managementModalCode).toMatch(
      /mgmtModalScrollRef[\s\S]*flex flex-1 min-h-0 min-w-0 overflow-y-auto md:overflow-hidden flex-col md:flex-row md:items-stretch bb-smooth-scroll/,
    );
    expect(managementModalCode).toMatch(
      /mgmtHistoryScrollRef[\s\S]*max-md:shrink-0 md:flex-1 md:min-h-0 md:overflow-y-auto md:overscroll-y-contain bb-smooth-scroll/,
    );
    expect(managementHookCode).toContain('getMgmtHistoryScrollRoot');
  });

  test('opening management modal clears shift cell picker overlay', () => {
    expect(scheduleClientCode).toMatch(
      /onShowManagementModal=\{\(\) => \{[\s\S]*setSelectedCell\(null\)[\s\S]*openManagementModal\(\)/,
    );
  });

  test('management save uses inline check on primary button instead of success banner', () => {
    expect(managementModalCode).toContain('ScheduleManagementSaveButton');
    expect(managementModalCode).toMatch(/showSuccess=\{saveSuccess\}/);
    expect(managementModalCode).not.toMatch(/ScheduleSuccessBanner[\s\S]*บันทึกข้อมูลเรียบร้อย/);
  });
});