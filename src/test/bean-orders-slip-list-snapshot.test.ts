import { describe, expect, test } from 'vitest';
import { mergeBeanOrderSlipPatches } from '@/lib/bean-orders/slip-list-snapshot';

describe('bean order slip list patch', () => {
  test('mergeBeanOrderSlipPatches sets slip time only on the matching row', () => {
    const orders = [
      { id: 'a', slipUploadedAt: null },
      { id: 'b', slipUploadedAt: null },
      { id: 'c', slipUploadedAt: '2026-01-01T00:00:00.000Z' },
    ];

    const merged = mergeBeanOrderSlipPatches(orders, [
      { orderId: 'b', uploadedAt: '2026-08-01T00:00:00.000Z' },
      { orderId: 'c', uploadedAt: '2026-08-02T00:00:00.000Z' },
    ]);

    expect(merged.orders).toEqual([
      { id: 'a', slipUploadedAt: null },
      { id: 'b', slipUploadedAt: '2026-08-01T00:00:00.000Z' },
      { id: 'c', slipUploadedAt: '2026-01-01T00:00:00.000Z' },
    ]);
    expect(merged.stillPending).toEqual([
      { orderId: 'b', uploadedAt: '2026-08-01T00:00:00.000Z' },
    ]);
  });
});
