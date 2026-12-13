import React from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AuthProvider } from '@/components/providers/AuthProvider';
import { AppTooltipProvider } from '@/components/providers/AppTooltipProvider';
import type { RegularHolidayMap } from '@/lib/regular-holidays';
import type { Profile, Shift } from '@/types';

type MotionDivProps = React.HTMLAttributes<HTMLDivElement> & {
  children?: React.ReactNode;
  layout?: unknown;
  layoutId?: unknown;
  initial?: unknown;
  animate?: unknown;
  exit?: unknown;
  transition?: unknown;
};

type DatePickerMockProps = {
  value?: string | null;
  onChange: React.ChangeEventHandler<HTMLInputElement>;
};

type ScheduleHoliday = { id: string; date: string; name: string };

vi.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  motion: {
    div: ({ children, ...props }: MotionDivProps) => {
      const domProps = { ...props };
      delete domProps.layout;
      delete domProps.layoutId;
      delete domProps.initial;
      delete domProps.animate;
      delete domProps.exit;
      delete domProps.transition;

      return <div {...domProps}>{children}</div>;
    },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
  useSearchParams: () => ({
    get: () => null,
  }),
}));

vi.mock('@/components/ui/ClickableDatePicker', () => ({
  ClickableDatePicker: ({ value, onChange }: DatePickerMockProps) => (
    <input aria-label="date-picker" value={value || ''} onChange={onChange} />
  ),
}));

type DateRangePickerMockProps = {
  startValue?: string;
  endValue?: string;
  onChange?: (range: { start: string; end: string }) => void;
};

vi.mock('@/components/ui/ClickableDateRangePicker', () => ({
  ClickableDateRangePicker: ({ startValue, endValue, onChange }: DateRangePickerMockProps) => (
    <div>
      <input
        aria-label="date-range-start"
        value={startValue || ''}
        onChange={(e) => onChange?.({ start: e.target.value, end: endValue || '' })}
      />
      <input
        aria-label="date-range-end"
        value={endValue || ''}
        onChange={(e) => onChange?.({ start: startValue || '', end: e.target.value })}
      />
    </div>
  ),
}));

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  closestCorners: vi.fn(),
  KeyboardSensor: function KeyboardSensor() {},
  MouseSensor: function MouseSensor() {},
  TouchSensor: function TouchSensor() {},
  PointerSensor: function PointerSensor() {},
  useSensor: vi.fn(() => ({})),
  useSensors: vi.fn(() => []),
}));

vi.mock('@dnd-kit/modifiers', () => ({
  restrictToWindowEdges: [],
}));

vi.mock('@dnd-kit/sortable', () => ({
  arrayMove: <T,>(items: T[]) => items,
  SortableContext: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  sortableKeyboardCoordinates: vi.fn(),
  verticalListSortingStrategy: vi.fn(),
  useSortable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: vi.fn(),
    transform: null,
    transition: null,
    isDragging: false,
  }),
}));

vi.mock('@dnd-kit/utilities', () => ({
  CSS: {
    Translate: {
      toString: () => '',
    },
  },
}));

const supabaseQueryResult = { data: [] as unknown[], error: null as null };

function createSupabaseQueryBuilder() {
  const builder = {
    select: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: null, error: null }),
    then: (
      onFulfilled?: (value: typeof supabaseQueryResult) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => Promise.resolve(supabaseQueryResult).then(onFulfilled, onRejected),
  };
  return builder;
}

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { user: { id: 'test-user' } } },
        error: null,
      }),
    },
    from: vi.fn(() => createSupabaseQueryBuilder()),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn((callback?: (status: string) => void) => {
        callback?.('SUBSCRIBED');
        return { unsubscribe: vi.fn() };
      }),
    })),
    getChannels: vi.fn().mockReturnValue([]),
    removeChannel: vi.fn(),
  },
}));

vi.mock('@/lib/supabase-session', () => ({
  ensureSupabaseSession: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/app/actions/shift-actions', () => ({
  deleteShift: vi.fn(),
  revalidateAppPaths: vi.fn(),
  updateStaffOrder: vi.fn(),
  batchUpdateProfileNames: vi.fn().mockResolvedValue({ success: true }),
  saveShift: vi.fn(),
  saveManagementHistoryRange: vi.fn(),
  deleteManagementHistoryRange: vi.fn(),
  fetchManagementHistoryPage: vi.fn().mockResolvedValue({
    success: true,
    batch: [],
    hasMore: false,
    cursor: null,
    rawBatchSize: 0,
  }),
}));

const saveRegularHolidaysMock = vi.fn();

vi.mock('@/app/actions/holiday-actions', () => ({
  syncHolidays: vi.fn(),
  saveRegularHolidays: (...args: unknown[]) => saveRegularHolidaysMock(...args),
}));

import ScheduleClient from '@/app/[locale]/schedule/ScheduleClient';

// ── Shared props type ─────────────────────────────────────────────────────────
interface ScheduleProps {
  initialProfiles: Profile[];
  initialShifts?: Shift[];
  initialHolidays?: ScheduleHoliday[];
  initialRegularHolidays: RegularHolidayMap;
  initialDateStr?: string;
  locale?: string;
}

function expectDayLabels(scope: HTMLElement, labels: string[]) {
  for (const label of labels) {
    expect(within(scope).getByText(label)).toBeInTheDocument();
  }
}

function expectDayLabelsAbsent(scope: HTMLElement, labels: string[]) {
  for (const label of labels) {
    expect(within(scope).queryByText(label)).not.toBeInTheDocument();
  }
}

function renderSchedule(props: ScheduleProps) {
  const {
    initialShifts = [],
    initialHolidays = [],
    initialDateStr = '2026-06-01',
    locale = 'th',
    ...rest
  } = props;
  return render(
    <AuthProvider isReadOnly={false}>
      <AppTooltipProvider>
        <ScheduleClient
          initialShifts={initialShifts}
          initialHolidays={initialHolidays}
          initialDateStr={initialDateStr}
          locale={locale}
          {...rest}
        />
      </AppTooltipProvider>
    </AuthProvider>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

describe('ScheduleClient regular holiday persistence', () => {
  beforeEach(() => {
    localStorage.clear();
    saveRegularHolidaysMock.mockReset();
    saveRegularHolidaysMock.mockResolvedValue({ success: true, data: [1, 3] });
    vi.stubGlobal('alert', vi.fn());
  });

  test('shows regular holiday data from the server on first render', async () => {
    renderSchedule({
      initialProfiles: [{ id: 'p1', full_name: 'นิด' }],
      initialRegularHolidays: { p1: [1, 3] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'วันหยุดประจำ' }));

    expect(screen.getByRole('heading', { name: 'จัดการวันหยุดประจำ' })).toBeInTheDocument();
    const modal = screen.getByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    expectDayLabels(modal, ['จ.', 'พ.']);
  });

  test('shows all-employee holiday overview without selecting an employee', async () => {
    renderSchedule({
      initialProfiles: [
        { id: 'p1', full_name: 'นิด' },
        { id: 'p2', full_name: 'แป้ง' },
      ],
      initialRegularHolidays: { p1: [1, 3], p2: [5] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'วันหยุดประจำ' }));

    const modal = screen.getByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    const summary = within(modal).getByTestId('regular-holiday-summary-scroll');

    expect(within(summary).getByText('นิด')).toBeInTheDocument();
    expect(within(summary).getByText('แป้ง')).toBeInTheDocument();
    expectDayLabels(summary, ['จ.', 'พ.', 'ศ.']);
    expect(within(modal).getByRole('button', { name: 'เลือกพนักงาน...' })).toBeInTheDocument();
  });

  test('renders holiday summary as a 3-column card grid on all viewports', async () => {
    renderSchedule({
      initialProfiles: [
        { id: 'p1', full_name: 'นิด' },
        { id: 'p2', full_name: 'แป้ง' },
        { id: 'p3', full_name: 'มุก' },
      ],
      initialRegularHolidays: { p1: [1, 3], p2: [5], p3: [6, 0] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'วันหยุดประจำ' }));

    const modal = screen.getByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    const grid = within(modal).getByTestId('regular-holiday-summary-grid');

    expect(grid.className).toMatch(/grid-cols-3/);
    expect(within(grid).getAllByRole('listitem')).toHaveLength(3);
    expect(within(grid).getByText('นิด')).toBeInTheDocument();
    expect(within(grid).getByText('แป้ง')).toBeInTheDocument();
    expect(within(grid).getByText('มุก')).toBeInTheDocument();
  });

  test('keeps each holiday day label together and lets long summaries wrap between days', async () => {
    renderSchedule({
      initialProfiles: [{ id: 'p1', full_name: 'หนูดี' }],
      initialRegularHolidays: { p1: [1, 2, 3, 4, 5, 6] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'วันหยุดประจำ' }));

    const card = within(screen.getByTestId('regular-holiday-summary-grid')).getByRole('listitem');
    const dayLabels = card.querySelectorAll('span span.whitespace-nowrap');

    expect(dayLabels).toHaveLength(6);
    expect(Array.from(dayLabels, label => label.textContent)).toEqual(['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.']);
    expect(card.className).toMatch(/min-h-\[62px\]/);
  });

  test('shows all weekly day buttons above the summary without burying the picker on mobile', async () => {
    renderSchedule({
      initialProfiles: [{ id: 'p1', full_name: 'นิด' }],
      initialRegularHolidays: { p1: [1, 2, 0] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'วันหยุดประจำ' }));
    await selectHolidayEmployee('p1');

    const modal = screen.getByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    const layout = within(modal).getByTestId('regular-holiday-modal-layout');
    const dayPicker = within(modal).getByTestId('regular-holiday-day-picker');

    expect(layout.className).toMatch(/\bflex-col\b/);
    expect(layout.className).not.toMatch(/flex-col-reverse/);

    for (const label of ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']) {
      expect(within(dayPicker).getByRole('button', { name: label })).toBeInTheDocument();
    }

    const summary = within(modal).getByTestId('regular-holiday-summary-scroll');
    expect(dayPicker.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('uses an inner scroll region so holiday summary cards are reachable on mobile', async () => {
    renderSchedule({
      initialProfiles: [
        { id: 'p1', full_name: 'นิด' },
        { id: 'p2', full_name: 'แป้ง' },
        { id: 'p3', full_name: 'มุก' },
      ],
      initialRegularHolidays: { p1: [1, 3], p2: [5], p3: [6, 0] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'วันหยุดประจำ' }));

    const modal = screen.getByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    const body = within(modal).getByTestId('regular-holiday-modal-scroll');
    const summaryScroll = within(modal).getByTestId('regular-holiday-summary-scroll');
    const panel = body.parentElement;
    expect(panel).toBeTruthy();

    expect(panel!.className).toMatch(/overflow-hidden/);
    expect(panel!.className).toMatch(/flex-col/);
    expect(panel!.className).toMatch(/max-md:h-\[90dvh\]/);
    expect(body.className).toMatch(/flex-1/);
    expect(body.className).toMatch(/min-h-0/);
    expect(body.className).toMatch(/overflow-y-auto/);
    expect(summaryScroll.className).toMatch(/overflow-y-auto/);
    expect(summaryScroll.className).toMatch(/pb-3/);
    expect(within(summaryScroll).getByTestId('regular-holiday-summary-grid')).toBeInTheDocument();
  });

  test('keeps summary cards scrollable on mobile after selecting an employee', async () => {
    renderSchedule({
      initialProfiles: [
        { id: 'p1', full_name: 'นิด' },
        { id: 'p2', full_name: 'แป้ง' },
        { id: 'p3', full_name: 'มุก' },
        { id: 'p4', full_name: 'เม' },
        { id: 'p5', full_name: 'มีนา' },
        { id: 'p6', full_name: 'ชัช' },
      ],
      initialRegularHolidays: {
        p1: [1, 2, 0],
        p2: [6, 0],
        p3: [6, 0],
        p4: [1, 2],
        p5: [5, 6],
        p6: [1, 2],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'วันหยุดประจำ' }));
    await selectHolidayEmployee('p1');

    const modal = screen.getByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    within(modal).getByTestId('regular-holiday-modal-layout');
    const summaryScroll = within(modal).getByTestId('regular-holiday-summary-scroll');

    expect(summaryScroll.className).toMatch(/overflow-y-auto/);
    expect(within(modal).getByTestId('regular-holiday-modal-footer')).toBeInTheDocument();
    expect(within(summaryScroll).getByText('ชัช')).toBeInTheDocument();
  });

  test('migrates cached recurring holidays into Supabase when the server is empty', async () => {
    localStorage.setItem('blackandbrew-regular-holidays', JSON.stringify({ p1: [1, 3] }));

    renderSchedule({
      initialProfiles: [{ id: 'p1', full_name: 'นิด' }],
      initialRegularHolidays: {},
    });

    await waitFor(() => {
      expect(saveRegularHolidaysMock).toHaveBeenCalledWith('p1', [1, 3]);
    });

    fireEvent.click(screen.getByRole('button', { name: 'วันหยุดประจำ' }));
    const modal = await screen.findByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    expectDayLabels(modal, ['จ.', 'พ.']);
  });

  async function selectHolidayEmployee(profileId: string) {
    const modal = screen.getByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    const profileSelect = modal.querySelector('select.sr-only');
    expect(profileSelect).toBeTruthy();
    const option = profileSelect!.querySelector(`option[value="${profileId}"]`);
    expect(option).toBeTruthy();
    const employeeLabel = option!.textContent?.trim() ?? '';

    fireEvent.click(within(modal).getByRole('button', { name: 'เลือกพนักงาน...' }));
    const listbox = await screen.findByRole('listbox');
    const optionButton = within(listbox).getByRole('option', { name: employeeLabel });
    fireEvent.pointerDown(optionButton, { pointerType: 'mouse', button: 0, pointerId: 1 });

    await waitFor(() => {
      expect(within(modal).getByTestId('regular-holiday-day-picker')).toBeInTheDocument();
    });
  }

  function clickSaveHoliday() {
    const modal = screen.getByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    const footer = within(modal).getByTestId('regular-holiday-modal-footer');
    fireEvent.click(within(footer).getByRole('button', { name: 'บันทึกข้อมูล' }));
  }

  test('saves recurring holidays to the server and updates the cache after success', async () => {
    saveRegularHolidaysMock.mockResolvedValue({ success: true, data: [1, 3, 5] });

    renderSchedule({
      initialProfiles: [{ id: 'p1', full_name: 'นิด' }],
      initialRegularHolidays: { p1: [1, 3] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'วันหยุดประจำ' }));
    await selectHolidayEmployee('p1');
    const modal = screen.getByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    fireEvent.click(within(modal).getByRole('button', { name: 'ศ.' }));
    clickSaveHoliday();

    expect(saveRegularHolidaysMock).toHaveBeenCalledWith('p1', [1, 3, 5]);
    expect(await screen.findByRole('dialog', { name: 'จัดการวันหยุดประจำ' })).toBeInTheDocument();
    const summaryGrid = within(modal).getByTestId('regular-holiday-summary-grid');
    const savedCard = within(summaryGrid).getByText('นิด').closest('li');
    expect(savedCard).toBeTruthy();
    expectDayLabels(savedCard as HTMLElement, ['จ.', 'พ.', 'ศ.']);
    expect(localStorage.getItem('blackandbrew-regular-holidays')).toContain('"p1":[1,3,5]');
  });

  test('keeps the previous recurring holidays when the server save fails', async () => {
    saveRegularHolidaysMock.mockResolvedValue({ success: false, error: 'network issue' });

    renderSchedule({
      initialProfiles: [{ id: 'p1', full_name: 'นิด' }],
      initialRegularHolidays: { p1: [1, 3] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'วันหยุดประจำ' }));
    await selectHolidayEmployee('p1');
    const modal = screen.getByRole('dialog', { name: 'จัดการวันหยุดประจำ' });
    fireEvent.click(within(modal).getByRole('button', { name: 'ศ.' }));
    clickSaveHoliday();

    expect(saveRegularHolidaysMock).toHaveBeenCalledWith('p1', [1, 3, 5]);
    expect(await screen.findByRole('dialog', { name: 'จัดการวันหยุดประจำ' })).toBeInTheDocument();
    const summaryGridAfterFail = within(modal).getByTestId('regular-holiday-summary-grid');
    const unchangedCard = within(summaryGridAfterFail).getByText('นิด').closest('li');
    expect(unchangedCard).toBeTruthy();
    expectDayLabels(unchangedCard as HTMLElement, ['จ.', 'พ.']);
    expectDayLabelsAbsent(unchangedCard as HTMLElement, ['ศ.']);
  });
});
