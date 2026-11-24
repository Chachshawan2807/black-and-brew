export const BEAN_ORDER_SLIP_PATCHES_KEY = 'bb-bean-order-slip-patches';

const MAX_SLIP_PATCHES = 8;

export type BeanOrderSlipPatch = {
  orderId: string;
  uploadedAt: string;
};

function readSlipPatches(): BeanOrderSlipPatch[] {
  if (typeof sessionStorage === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(BEAN_ORDER_SLIP_PATCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (row): row is BeanOrderSlipPatch =>
        Boolean(row) &&
        typeof row === 'object' &&
        typeof (row as BeanOrderSlipPatch).orderId === 'string' &&
        typeof (row as BeanOrderSlipPatch).uploadedAt === 'string',
    );
  } catch {
    return [];
  }
}

function writeSlipPatches(patches: BeanOrderSlipPatch[]): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    if (patches.length === 0) {
      sessionStorage.removeItem(BEAN_ORDER_SLIP_PATCHES_KEY);
      return;
    }
    sessionStorage.setItem(
      BEAN_ORDER_SLIP_PATCHES_KEY,
      JSON.stringify(patches.slice(0, MAX_SLIP_PATCHES)),
    );
  } catch {
    // Private browsing or quota: the list still refreshes after a full reload.
  }
}

export function stashBeanOrderSlipPatch(orderId: string, uploadedAt: string): void {
  const existing = readSlipPatches().filter((patch) => patch.orderId !== orderId);
  writeSlipPatches([{ orderId, uploadedAt }, ...existing]);
}

export function mergeBeanOrderSlipPatches<T extends { id: string; slipUploadedAt: string | null }>(
  orders: T[],
  patches: BeanOrderSlipPatch[],
): { orders: T[]; stillPending: BeanOrderSlipPatch[] } {
  if (patches.length === 0) return { orders, stillPending: patches };

  const byId = new Map(patches.map((patch) => [patch.orderId, patch.uploadedAt]));
  const stillPending: BeanOrderSlipPatch[] = [];
  const next = orders.map((order) => {
    const uploadedAt = byId.get(order.id);
    if (!uploadedAt) return order;
    if (order.slipUploadedAt) return order;
    stillPending.push({ orderId: order.id, uploadedAt });
    return { ...order, slipUploadedAt: uploadedAt };
  });

  return { orders: next, stillPending };
}

/** Paint "ชำระแล้ว" before the list route serves the new slip timestamp. */
export function applyBeanOrderSlipPatches<T extends { id: string; slipUploadedAt: string | null }>(
  orders: T[],
): T[] {
  const patches = readSlipPatches();
  if (patches.length === 0) return orders;

  const merged = mergeBeanOrderSlipPatches(orders, patches);
  if (merged.stillPending.length !== patches.length) writeSlipPatches(merged.stillPending);
  return merged.orders;
}
