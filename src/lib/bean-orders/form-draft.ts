import type { BeanCustomerAddressRow, BeanCustomerRow, BeanOrderDetail } from '@/app/actions/bean-order-actions';
import {
  parseThaiPostalAddressLine,
  type ThaiPostalAddressValue,
} from '@/lib/bean-orders/address';
import type { BeanOrderFormSuggestions } from '@/lib/bean-orders/form-suggestions';
import { lookupThaiPostalAreas } from '@/lib/bean-orders/thai-postal-lookup';
import type { WeightUnit } from '@/lib/bean-orders/types';

export type BeanOrderLineDraft = {
  key: string;
  inventoryItemId: string;
  weightValue: string;
  weightUnit: WeightUnit;
  unitPricePerKg: string;
};

export const EMPTY_BEAN_ORDER_FORM_SUGGESTIONS: BeanOrderFormSuggestions = {
  recipientProfiles: [],
  linePresets: [],
  shippingBahtValues: [],
  discountBahtValues: [],
  notes: [],
};

export function beanOrderToRecipient(order: BeanOrderDetail): ThaiPostalAddressValue {
  return parseThaiPostalAddressLine(order.recipientAddress, {
    name: order.recipientName,
    phone: order.recipientPhone ?? '',
    province: order.recipientProvince,
    postalCode: order.recipientPostalCode,
  });
}

export function beanOrderToLineDrafts(order: BeanOrderDetail): BeanOrderLineDraft[] {
  if (order.lines.length === 0) return [emptyBeanOrderLineDraft()];
  return order.lines.map((line) => ({
    key: line.id,
    inventoryItemId: line.inventoryItemId ?? '',
    weightValue: String(line.weightValue),
    weightUnit: line.weightUnit,
    unitPricePerKg: String(line.unitPricePerKg),
  }));
}

export function beanOrderInitialCustomer(order?: BeanOrderDetail): BeanCustomerRow | null {
  if (!order?.customerId || !order.customerName) return null;
  return {
    id: order.customerId,
    name: order.customerName,
    phone: order.recipientPhone,
    notes: null,
  };
}

export function emptyBeanOrderLineDraft(): BeanOrderLineDraft {
  return {
    key: crypto.randomUUID(),
    inventoryItemId: '',
    weightValue: '',
    weightUnit: 'kg',
    unitPricePerKg: '',
  };
}

export function sanitizeBeanOrderNumericInput(raw: string): string {
  return raw.replace(/[^0-9.]/g, '').replace(/^0+(?=\d)/, '');
}

export function recipientFromBeanCustomerAddress(input: BeanCustomerAddressRow): ThaiPostalAddressValue {
  return parseThaiPostalAddressLine(input.addressLine, {
    name: input.recipientName,
    phone: input.recipientPhone ?? '',
    province: input.province,
    postalCode: input.postalCode,
  });
}

export function validateBeanOrderPostalAddress(
  label: string,
  value: ThaiPostalAddressValue,
): string | null {
  if (!value.postalCode) return null;
  const areas = lookupThaiPostalAreas(value.postalCode);
  if (areas.length > 0 && !value.areaId) {
    return `กรุณาเลือกพื้นที่สำหรับ${label}`;
  }
  return null;
}