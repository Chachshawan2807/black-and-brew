import { describe, expect, it } from 'vitest';
import type { DataChangeLogRow } from '@/app/actions/data-change-log-actions';
import {
  formatBeanOrderNotificationRow,
  isEligibleBeanOrderNotification,
} from '@/lib/bean-orders/notification-log-handlers';

const baseRow = {
  id: '1',
  table_name: 'bean_orders',
  action: 'insert',
  record_id: 'ord-1',
  occurred_at: new Date().toISOString(),
  metadata: {},
} as DataChangeLogRow;

describe('bean-order notification-log-handlers', () => {
  it('isEligibleBeanOrderNotification is false for unrelated rows', () => {
    expect(isEligibleBeanOrderNotification({ ...baseRow, table_name: 'inventory_items' })).toBe(false);
  });

  it('formatBeanOrderNotificationRow returns null when not eligible', () => {
    expect(formatBeanOrderNotificationRow({ ...baseRow, table_name: 'inventory_items' }, 'th')).toBeNull();
  });
});