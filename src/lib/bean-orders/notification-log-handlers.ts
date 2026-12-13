import type { DataChangeLogRow } from '@/app/actions/data-change-log-actions';
import type { InventoryNotification } from '@/lib/notification-types';
import {
  formatBeanOrderCreatedNotification,
  isEligibleBeanOrderCreatedNotification,
} from '@/lib/bean-orders/created-notification';
import {
  formatBeanOrderDeliveredNotification,
  isEligibleBeanOrderDeliveredNotification,
} from '@/lib/bean-orders/delivery-notification-format';
import {
  formatBeanOrderPaymentNotification,
  isEligibleBeanOrderPaymentNotification,
} from '@/lib/bean-orders/payment-notification';
import {
  formatBeanOrderShippedNotification,
  isEligibleBeanOrderShippedNotification,
} from '@/lib/bean-orders/shipment-notification';

export function isEligibleBeanOrderNotification(row: DataChangeLogRow): boolean {
  return (
    isEligibleBeanOrderCreatedNotification(row) ||
    isEligibleBeanOrderDeliveredNotification(row) ||
    isEligibleBeanOrderShippedNotification(row) ||
    isEligibleBeanOrderPaymentNotification(row)
  );
}

export function formatBeanOrderNotificationRow(
  row: DataChangeLogRow,
  locale: string,
): InventoryNotification | null {
  if (isEligibleBeanOrderCreatedNotification(row)) {
    return formatBeanOrderCreatedNotification(row, locale);
  }
  if (isEligibleBeanOrderDeliveredNotification(row)) {
    return formatBeanOrderDeliveredNotification(row, locale);
  }
  if (isEligibleBeanOrderShippedNotification(row)) {
    return formatBeanOrderShippedNotification(row, locale);
  }
  if (isEligibleBeanOrderPaymentNotification(row)) {
    return formatBeanOrderPaymentNotification(row, locale);
  }
  return null;
}