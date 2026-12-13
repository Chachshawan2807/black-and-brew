import { describe, expect, test } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { isManualSecretaryTask } from '@/lib/secretary/is-manual-task';
import type { SecretaryTask } from '@/lib/secretary/types';

const ROOT = path.resolve(__dirname, '..');

function task(partial: Partial<SecretaryTask>): SecretaryTask {
  return {
    id: 'task-1',
    task_type: 'custom',
    title: 'งานทดสอบ',
    description: null,
    priority: 'normal',
    status: 'pending',
    module: 'custom',
    due_at: null,
    scheduled_date: '2026-08-28',
    assignee_profile_id: null,
    source_kind: 'manual',
    source_ref: null,
    source_ref_hash: null,
    action_href: null,
    metadata: null,
    completed_at: null,
    completed_by: null,
    snoozed_until: null,
    active_session_started_at: null,
    created_at: '2026-08-28T00:00:00.000Z',
    updated_at: '2026-08-28T00:00:00.000Z',
    ...partial,
  };
}

describe('isManualSecretaryTask', () => {
  test('returns true for manual custom tasks', () => {
    expect(isManualSecretaryTask(task({ source_kind: 'manual' }))).toBe(true);
  });

  test('returns false for derived tasks', () => {
    expect(isManualSecretaryTask(task({ source_kind: 'derived', task_type: 'inventory_reorder' }))).toBe(
      false,
    );
  });
});

describe('secretary manual task UI', () => {
  test('exports updateManualSecretaryTask server action', () => {
    const actions = fs.readFileSync(path.resolve(ROOT, 'app/actions/home-actions.ts'), 'utf-8');
    expect(actions).toContain('export async function updateManualSecretaryTask');
    expect(actions).toMatch(/\.eq\('source_kind', 'manual'\)/);
  });

  test('SecretaryManualTaskDialog supports title, description, save and delete', () => {
    const dialog = fs.readFileSync(
      path.resolve(ROOT, 'app/[locale]/home/_components/SecretaryManualTaskDialog.tsx'),
      'utf-8',
    );
    expect(dialog).toContain('รายละเอียด');
    expect(dialog).toContain('onSave');
    expect(dialog).toContain('onDelete');
    expect(dialog).toContain('textarea');
    expect(dialog).toContain('htmlFor');
    expect(dialog).toContain('กำลังบันทึก...');
    expect(dialog).toContain('SecretaryTaskPanelShell');
    expect(dialog).toContain('deleteConfirmOpen');
    expect(dialog).toContain('ยืนยันการลบ');
    expect(dialog).toContain('text-red-600');
    expect(dialog).not.toContain('setConfirmDelete');
    expect(dialog).not.toContain('SECRETARY_TASK_COLORS.attention');
    expect(dialog).not.toContain('border-[#f5c6cb]');
  });

  test('manual create and update do not rebuild the home page', () => {
    const actions = fs.readFileSync(path.resolve(ROOT, 'app/actions/home-actions.ts'), 'utf-8');
    const createFn = actions.slice(
      actions.indexOf('export async function createManualSecretaryTask'),
      actions.indexOf('const updateManualTaskSchema'),
    );
    const updateFn = actions.slice(
      actions.indexOf('export async function updateManualSecretaryTask'),
      actions.indexOf('export async function deferSecretaryTasksToNextDay'),
    );
    expect(createFn).not.toContain('revalidatePath');
    expect(updateFn).not.toContain('revalidatePath');
  });

  test('HomeClient opens manual task dialog for create with description', () => {
    const client = fs.readFileSync(path.resolve(ROOT, 'app/[locale]/home/HomeClient.tsx'), 'utf-8');
    expect(client).toContain('SecretaryManualTaskDialog');
    expect(client).toContain('createManualSecretaryTask');
    expect(client).toContain('newDescription');
    expect(client).toContain('buildPendingManualSecretaryTask');
    const handleAdd = client.slice(
      client.indexOf('const handleAddTask'),
      client.indexOf('const handleTaskUpdated'),
    );
    expect(handleAdd).not.toContain('requestHomeBoardFullSync');
  });

  test('SecretaryTaskOverlay routes manual tasks to editable dialog', () => {
    const overlay = fs.readFileSync(
      path.resolve(ROOT, 'app/[locale]/home/_components/SecretaryTaskOverlay.tsx'),
      'utf-8',
    );
    expect(overlay).toContain('isManualSecretaryTask');
    expect(overlay).toContain('SecretaryManualTaskDialog');
    expect(overlay).toContain('updateManualSecretaryTask');
    expect(overlay).toContain('deleteManualSecretaryTask');
  });

  test('secretary task overlays use centered modal layout by default', () => {
    const layout = fs.readFileSync(
      path.resolve(ROOT, 'app/[locale]/home/_components/secretary-modal-layout.ts'),
      'utf-8',
    );
    const shell = fs.readFileSync(
      path.resolve(ROOT, 'app/[locale]/home/_components/SecretaryTaskPanelShell.tsx'),
      'utf-8',
    );
    expect(layout).toContain('items-center justify-center');
    expect(layout).toContain('SECRETARY_MODAL_SCAFFOLD_PROPS');
    expect(shell).toContain('SECRETARY_MODAL_SCAFFOLD_PROPS');

    for (const file of ['SecretaryTaskSubwindow.tsx', 'SecretaryManualTaskDialog.tsx']) {
      const code = fs.readFileSync(
        path.resolve(ROOT, `app/[locale]/home/_components/${file}`),
        'utf-8',
      );
      expect(code).toContain('SecretaryTaskPanelShell');
      expect(code).not.toContain('items-end');
    }

    const overlay = fs.readFileSync(
      path.resolve(ROOT, 'app/[locale]/home/_components/SecretaryTaskOverlay.tsx'),
      'utf-8',
    );
    expect(overlay).toContain('SecretaryManualTaskDialog');
    expect(overlay).toContain('buildBeanOrderListItems');
    expect(overlay).toContain('SecretaryTaskListOverlay');
    expect(overlay).toContain('PurchaseOrdersModal');
    expect(overlay).not.toContain('BeanOrdersOverlay');
  });
});
