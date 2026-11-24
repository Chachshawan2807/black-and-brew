'use server';

import { revalidatePath } from 'next/cache';
import { cookies, headers } from 'next/headers';
import { after } from 'next/server';
import { z } from 'zod';
import { recordDataChange } from '@/app/actions/data-change-log-actions';
import { DEFAULT_SHOP_SENDER } from '@/lib/bean-orders/defaults';
import { formatBeanOrderNo, buildBeanOrderNoDatePrefix, maxBeanOrderSequence } from '@/lib/bean-orders/order-number';
import {
  appendStatusHistory,
  canDeleteOrder,
  canConfirmDelivered,
  canConfirmPayment,
  canEditOrderLines,
  canEditShipment,
  canRevertPayment,
  canUploadSlip,
} from '@/lib/bean-orders/order-status';
import { computeLineTotal, computeOrderTotals } from '@/lib/bean-orders/pricing';
import { filterBeanOrderInventoryItems, BEAN_ORDER_INVENTORY_ITEM_NAMES } from '@/lib/bean-orders/inventory-items';
import { scheduleProactiveInsightEvaluation } from '@/lib/proactive-insights/schedule-evaluation';
import { resolveCarrierCode } from '@/lib/bean-orders/carrier-codes';
import {
  parseThaiPostalAddressLine,
  type ThaiPostalAddressValue,
} from '@/lib/bean-orders/address';
import {
  customerAddressAlreadyExists,
  shouldPersistCustomerAddress,
  type BeanCustomerAddressInput,
} from '@/lib/bean-orders/customer-address-persist';
import {
  mergeFormSuggestions,
  type BeanOrderFormSuggestions,
  type BeanOrderLinePreset,
} from '@/lib/bean-orders/form-suggestions';
import {
  buildParsedBeanOrderCustomer,
  isBeanOrderCustomerParseUsable,
  addressNeedsAiRefine,
  parseBeanOrderCustomerText,
  type ParsedBeanOrderCustomer,
} from '@/lib/bean-orders/parse-share-text';
import type { DeliveryType, StatusHistoryEntry, WeightUnit } from '@/lib/bean-orders/types';
import { prepareBeanOrderInput } from '@/lib/bean-orders/order-input-normalize';
import { resolveActorLabel } from '@/lib/data-change-log';
import { gateMutation, requireReadAccess } from '@/lib/policies/server-gate';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { shouldResetBeanOrderTrackingOnShip } from '@/lib/bean-orders/shipment-tracking-preserve';
import { logSupabaseError, toUserFacingError } from '@/lib/user-facing-error';

function failBeanOrderAction(
  error: unknown,
  fallbackTh: string,
): { success: false; error: string } {
  logSupabaseError('bean-order-actions', error);
  return { success: false, error: toUserFacingError(error, fallbackTh) };
}
import {
  buildBeanOrderDeliveredNotifyInput,
  type BeanOrderDeliveredNotifySource,
} from '@/lib/bean-orders/delivered-notify-snapshot';
import { shouldNotifyBeanOrderDelivered } from '@/lib/bean-orders/delivery-notification';
import type { BeanOrderDeliveredNotifyInput } from '@/lib/bean-orders/delivery-notification';
import { THAI_TIMEZONE } from '@/lib/timezone';
import { toZonedTime } from 'date-fns-tz';

const weightUnitSchema = z.enum(['g', 'kg']);
const lineInputSchema = z.object({
  inventoryItemId: z.string().uuid(),
  weightValue: z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER).optional().default(0),
  weightUnit: weightUnitSchema.optional().default('g'),
  unitPricePerKg: z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER).optional().default(0),
});

const createOrderSchema = z.object({
  customerId: z.string().uuid().nullable().optional(),
  senderName: z.string().optional(),
  senderPhone: z.string().optional(),
  senderAddress: z.string().optional(),
  recipientName: z.string().optional().default(''),
  recipientPhone: z.string().optional(),
  recipientAddress: z.string().optional().default(''),
  recipientProvince: z.string().optional(),
  recipientPostalCode: z.string().optional(),
  discountBaht: z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  shippingBaht: z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  notes: z.string().optional(),
  lines: z.array(lineInputSchema).min(1, 'เลือกสินค้าอย่างน้อย 1 รายการ'),
});

const shipOrderSchema = z.object({
  carrierCode: z.string().optional(),
  trackingNumber: z.string().optional(),
});

const customerAddressInputSchema = z.object({
  recipientName: z.string().min(1),
  recipientPhone: z.string().optional(),
  recipientAddress: z.string().min(1),
  recipientProvince: z.string().optional(),
  recipientPostalCode: z.string().optional(),
});

export type BeanOrderListLineRow = {
  itemName: string;
  weightValue: number;
  weightUnit: WeightUnit;
  unitPricePerKg: number;
  lineTotalBaht: number;
};

export type BeanOrderListRow = {
  id: string;
  orderNo: string;
  customerName: string | null;
  recipientName: string;
  recipientPhone: string | null;
  recipientAddress: string;
  recipientProvince: string | null;
  recipientPostalCode: string | null;
  subtotalBaht: number;
  discountBaht: number;
  shippingBaht: number;
  totalBaht: number;
  notes: string | null;
  lines: BeanOrderListLineRow[];
  paymentStatus: 'unpaid' | 'paid';
  fulfillmentStatus: 'pending' | 'shipped';
  slipUploadedAt: string | null;
  deliveryType: DeliveryType | null;
  carrierCode: string | null;
  trackingNumber: string | null;
  trackingStatus: string | null;
  cancelledAt: string | null;
  createdAt: string;
};

export type BeanOrderLineRow = {
  id: string;
  inventoryItemId: string | null;
  itemName: string;
  weightValue: number;
  weightUnit: WeightUnit;
  unitPricePerKg: number;
  lineTotalBaht: number;
};

export type BeanOrderDetail = Omit<BeanOrderListRow, 'lines'> & {
  customerId: string | null;
  senderName: string | null;
  senderPhone: string | null;
  senderAddress: string | null;
  recipientPhone: string | null;
  subtotalBaht: number;
  discountBaht: number;
  shippingBaht: number;
  notes: string | null;
  statusHistory: StatusHistoryEntry[];
  lines: BeanOrderLineRow[];
  payment: {
    slipUrl: string | null;
    uploadedAt: string | null;
    confirmedAt: string | null;
    confirmedBy: string | null;
  } | null;
  shipment: {
    deliveryType: DeliveryType;
    carrierCode: string | null;
    trackingNumber: string | null;
    trackingStatus: string | null;
    shippedAt: string;
  } | null;
};

export type BeanCustomerRow = {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
};

export type BeanCustomerAddressRow = {
  id: string;
  label: string | null;
  recipientName: string;
  recipientPhone: string | null;
  addressLine: string;
  province: string | null;
  postalCode: string | null;
};

async function resolveActorLabelFromSession(): Promise<string> {
  const cookieStore = await cookies();
  const readOnly = cookieStore.get('bb_auth_read_only')?.value === 'true';
  const accessLevel = readOnly ? 'read_only' : 'full';
  const headerStore = await headers();
  const userAgent = headerStore.get('user-agent');
  return resolveActorLabel(accessLevel, undefined, userAgent);
}

async function nextOrderNo(): Promise<string> {
  const supabase = getSupabaseAdmin();
  const bangkokNow = toZonedTime(new Date(), THAI_TIMEZONE);
  const datePrefix = buildBeanOrderNoDatePrefix(bangkokNow);

  const { data, error } = await supabase
    .from('bean_orders')
    .select('order_no')
    .like('order_no', `${datePrefix}-%`);

  if (error) {
    console.error('Supabase Error (nextOrderNo):', error.message, error.details);
    throw error;
  }

  const maxSeq = maxBeanOrderSequence((data ?? []).map((row) => row.order_no as string));
  return formatBeanOrderNo(bangkokNow, maxSeq + 1);
}

function isDuplicateBeanOrderNoError(error: { code?: string; message?: string }): boolean {
  return error.code === '23505' && (error.message?.includes('bean_orders_order_no_key') ?? false);
}

async function loadInventoryNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from('inventory_items').select('id, name').in('id', ids);
  if (error) {
    console.error('Supabase Error (loadInventoryNames):', error.message, error.details);
    throw error;
  }
  return new Map((data ?? []).map((row) => [row.id as string, row.name as string]));
}

function revalidateBeanOrders(locale = 'th', orderId?: string) {
  scheduleProactiveInsightEvaluation('bean_order_update');
  revalidatePath(`/${locale}`);
  revalidatePath(`/${locale}/home`);
  revalidatePath(`/${locale}/bean-orders`);
  if (orderId) {
    revalidatePath(`/${locale}/bean-orders/${orderId}`);
    revalidatePath(`/${locale}/bean-orders/${orderId}/edit`);
  }
}

async function signBeanOrderSlipPath(path: string): Promise<string | null> {
  const supabase = getSupabaseAdmin();
  const { data: signed, error } = await supabase.storage
    .from('bean-order-slips')
    .createSignedUrl(path, 3600);
  if (error) {
    console.error('Supabase Error (signBeanOrderSlipPath):', error.message);
    return null;
  }
  return signed?.signedUrl ?? null;
}

export async function searchBeanCustomers(query: string): Promise<{
  success: boolean;
  data?: BeanCustomerRow[];
  error?: string;
}> {
  const readError = await requireReadAccess();
  if (readError) return { success: false, error: readError };

  const q = query.trim();
  if (!q) return { success: true, data: [] };

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('bean_customers')
      .select('id, name, phone, notes')
      .or(`name.ilike.%${q}%,phone.ilike.%${q}%`)
      .order('name')
      .limit(20);

    if (error) {
      console.error('Supabase Error (searchBeanCustomers):', error.message, error.details);
      return failBeanOrderAction(error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    return {
      success: true,
      data: (data ?? []).map((row) => ({
        id: row.id as string,
        name: row.name as string,
        phone: (row.phone as string | null) ?? null,
        notes: (row.notes as string | null) ?? null,
      })),
    };
  } catch (error) {
    return failBeanOrderAction(error, 'ค้นหาลูกค้าไม่สำเร็จ');
  }
}

export async function createBeanCustomer(input: {
  name: string;
  phone?: string;
  notes?: string;
  address?: z.infer<typeof customerAddressInputSchema>;
}): Promise<{ success: boolean; data?: BeanCustomerRow; error?: string }> {
  const gate = await gateMutation();
  if (!gate.success) return gate;

  const parsed = z
    .object({
      name: z.string().min(1),
      phone: z.string().optional(),
      notes: z.string().optional(),
      address: customerAddressInputSchema.optional(),
    })
    .safeParse(input);
  if (!parsed.success) return { success: false, error: 'ข้อมูลลูกค้าไม่ถูกต้อง' };

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('bean_customers')
      .insert({
        name: parsed.data.name,
        phone: parsed.data.phone ?? null,
        notes: parsed.data.notes ?? null,
      })
      .select('id, name, phone, notes')
      .single();

    if (error) {
      console.error('Supabase Error (createBeanCustomer):', error.message, error.details);
      return failBeanOrderAction(error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const row: BeanCustomerRow = {
      id: data.id as string,
      name: data.name as string,
      phone: (data.phone as string | null) ?? null,
      notes: (data.notes as string | null) ?? null,
    };

    void recordDataChange({
      action: 'CREATE',
      module: 'bean_orders',
      entityType: 'bean_customer',
      entityId: row.id,
      entityLabel: row.name,
      newValue: row,
    });

    if (parsed.data.address) {
      const addressResult = await saveBeanCustomerAddressIfNew(row.id, parsed.data.address);
      if (!addressResult.success) {
        return { success: false, error: addressResult.error };
      }
    }

    return { success: true, data: row };
  } catch (error) {
    return failBeanOrderAction(error, 'สร้างลูกค้าไม่สำเร็จ');
  }
}

export async function fetchBeanCustomerAddresses(
  customerId: string,
): Promise<{ success: boolean; data?: BeanCustomerAddressRow[]; error?: string }> {
  const readError = await requireReadAccess();
  if (readError) return { success: false, error: readError };

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('bean_customer_addresses')
      .select('id, label, recipient_name, recipient_phone, address_line, province, postal_code')
      .eq('customer_id', customerId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Supabase Error (fetchBeanCustomerAddresses):', error.message, error.details);
      return failBeanOrderAction(error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    return {
      success: true,
      data: (data ?? []).map((row) => ({
        id: row.id as string,
        label: (row.label as string | null) ?? null,
        recipientName: row.recipient_name as string,
        recipientPhone: (row.recipient_phone as string | null) ?? null,
        addressLine: row.address_line as string,
        province: (row.province as string | null) ?? null,
        postalCode: (row.postal_code as string | null) ?? null,
      })),
    };
  } catch (error) {
    return failBeanOrderAction(error, 'โหลดที่อยู่ไม่สำเร็จ');
  }
}

async function saveBeanCustomerAddressIfNew(
  customerId: string,
  input: BeanCustomerAddressInput,
): Promise<{ success: boolean; saved?: boolean; error?: string }> {
  if (!shouldPersistCustomerAddress(input)) {
    return { success: true, saved: false };
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: existingRows, error: fetchError } = await supabase
      .from('bean_customer_addresses')
      .select('address_line, province, postal_code')
      .eq('customer_id', customerId);

    if (fetchError) {
      console.error(
        'Supabase Error (saveBeanCustomerAddressIfNew fetch):',
        fetchError.message,
        fetchError.details,
      );
      return failBeanOrderAction(fetchError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const candidate = {
      addressLine: input.recipientAddress,
      province: input.recipientProvince ?? null,
      postalCode: input.recipientPostalCode ?? null,
    };

    if (
      customerAddressAlreadyExists(
        (existingRows ?? []).map((row) => ({
          addressLine: row.address_line as string,
          province: (row.province as string | null) ?? null,
          postalCode: (row.postal_code as string | null) ?? null,
        })),
        candidate,
      )
    ) {
      return { success: true, saved: false };
    }

    const { error: insertError } = await supabase.from('bean_customer_addresses').insert({
      customer_id: customerId,
      recipient_name: input.recipientName,
      recipient_phone: input.recipientPhone ?? null,
      address_line: input.recipientAddress,
      province: input.recipientProvince ?? null,
      postal_code: input.recipientPostalCode ?? null,
    });

    if (insertError) {
      console.error(
        'Supabase Error (saveBeanCustomerAddressIfNew insert):',
        insertError.message,
        insertError.details,
      );
      return failBeanOrderAction(insertError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    return { success: true, saved: true };
  } catch (error) {
    return failBeanOrderAction(error, 'บันทึกที่อยู่ลูกค้าไม่สำเร็จ');
  }
}

export async function fetchBeanOrders(filters?: {
  paymentStatus?: 'unpaid' | 'paid';
  fulfillmentStatus?: 'pending' | 'shipped';
  search?: string;
}): Promise<{ success: boolean; data?: BeanOrderListRow[]; error?: string }> {
  const readError = await requireReadAccess();
  if (readError) return { success: false, error: readError };

  try {
    const supabase = getSupabaseAdmin();
    let query = supabase
      .from('bean_orders')
      .select(
        'id, order_no, recipient_name, recipient_phone, recipient_address, recipient_province, recipient_postal_code, subtotal_baht, discount_baht, shipping_baht, total_baht, notes, payment_status, fulfillment_status, cancelled_at, created_at, customer_id, bean_customers(name)',
      )
      .order('created_at', { ascending: false })
      .limit(200);

    if (filters?.paymentStatus) query = query.eq('payment_status', filters.paymentStatus);
    if (filters?.fulfillmentStatus) query = query.eq('fulfillment_status', filters.fulfillmentStatus);
    if (filters?.search?.trim()) {
      const q = filters.search.trim();
      query = query.or(`order_no.ilike.%${q}%,recipient_name.ilike.%${q}%`);
    }

    const { data, error } = await query;
    if (error) {
      console.error('Supabase Error (fetchBeanOrders):', error.message, error.details);
      return failBeanOrderAction(error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const orderRows = data ?? [];
    const orderIds = orderRows.map((row) => row.id as string);
    const shipmentByOrderId = new Map<string, {
      delivery_type: DeliveryType;
      carrier_code: string | null;
      tracking_number: string | null;
      tracking_status: string | null;
    }>();
    const linesByOrderId = new Map<string, BeanOrderListLineRow[]>();
    const slipUploadedAtByOrderId = new Map<string, string | null>();

    if (orderIds.length > 0) {
      const [shipmentsRes, linesRes, paymentsRes] = await Promise.all([
        supabase
          .from('bean_order_shipments')
          .select('order_id, delivery_type, carrier_code, tracking_number, tracking_status')
          .in('order_id', orderIds),
        supabase
          .from('bean_order_lines')
          .select('order_id, item_name, weight_value, weight_unit, unit_price_per_kg, line_total_baht, sort_order')
          .in('order_id', orderIds)
          .order('sort_order'),
        supabase
          .from('bean_order_payments')
          .select('order_id, uploaded_at')
          .in('order_id', orderIds),
      ]);

      if (shipmentsRes.error) {
        console.error('Supabase Error (fetchBeanOrders shipments):', shipmentsRes.error.message, shipmentsRes.error.details);
        return failBeanOrderAction(shipmentsRes.error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
      }
      if (linesRes.error) {
        console.error('Supabase Error (fetchBeanOrders lines):', linesRes.error.message, linesRes.error.details);
        return failBeanOrderAction(linesRes.error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
      }
      if (paymentsRes.error) {
        console.error('Supabase Error (fetchBeanOrders payments):', paymentsRes.error.message, paymentsRes.error.details);
        return failBeanOrderAction(paymentsRes.error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
      }

      for (const payment of paymentsRes.data ?? []) {
        slipUploadedAtByOrderId.set(
          payment.order_id as string,
          (payment.uploaded_at as string | null) ?? null,
        );
      }

      for (const shipment of shipmentsRes.data ?? []) {
        shipmentByOrderId.set(shipment.order_id as string, {
          delivery_type: shipment.delivery_type as DeliveryType,
          carrier_code: (shipment.carrier_code as string | null) ?? null,
          tracking_number: (shipment.tracking_number as string | null) ?? null,
          tracking_status: (shipment.tracking_status as string | null) ?? null,
        });
      }

      for (const line of linesRes.data ?? []) {
        const orderId = line.order_id as string;
        const existing = linesByOrderId.get(orderId) ?? [];
        existing.push({
          itemName: line.item_name as string,
          weightValue: Number(line.weight_value) || 0,
          weightUnit: line.weight_unit as WeightUnit,
          unitPricePerKg: Number(line.unit_price_per_kg) || 0,
          lineTotalBaht: Number(line.line_total_baht) || 0,
        });
        linesByOrderId.set(orderId, existing);
      }
    }

    return {
      success: true,
      data: orderRows.map((row) => {
        const customer = row.bean_customers as { name?: string } | null;
        const fulfillmentStatus = row.fulfillment_status as 'pending' | 'shipped';
        const shipment = shipmentByOrderId.get(row.id as string);
        return {
          id: row.id as string,
          orderNo: row.order_no as string,
          customerName: customer?.name ?? null,
          recipientName: row.recipient_name as string,
          recipientPhone: (row.recipient_phone as string | null) ?? null,
          recipientAddress: row.recipient_address as string,
          recipientProvince: (row.recipient_province as string | null) ?? null,
          recipientPostalCode: (row.recipient_postal_code as string | null) ?? null,
          subtotalBaht: Number(row.subtotal_baht) || 0,
          discountBaht: Number(row.discount_baht) || 0,
          shippingBaht: Number(row.shipping_baht) || 0,
          totalBaht: Number(row.total_baht) || 0,
          notes: (row.notes as string | null) ?? null,
          lines: linesByOrderId.get(row.id as string) ?? [],
          paymentStatus: row.payment_status as 'unpaid' | 'paid',
          fulfillmentStatus,
          slipUploadedAt: slipUploadedAtByOrderId.get(row.id as string) ?? null,
          deliveryType: shipment?.delivery_type ?? null,
          carrierCode: shipment?.carrier_code ?? null,
          trackingNumber: shipment?.tracking_number ?? null,
          trackingStatus: shipment?.tracking_status ?? null,
          cancelledAt: (row.cancelled_at as string | null) ?? null,
          createdAt: row.created_at as string,
        };
      }),
    };
  } catch (error) {
    return failBeanOrderAction(error, 'โหลดรายการออเดอร์ไม่สำเร็จ');
  }
}

export async function fetchBeanOrderDetail(
  orderId: string,
): Promise<{ success: boolean; data?: BeanOrderDetail; error?: string; notFound?: boolean }> {
  const readError = await requireReadAccess();
  if (readError) return { success: false, notFound: false, error: readError };

  try {
    const supabase = getSupabaseAdmin();
    const [orderResult, linesResult, paymentResult, shipmentResult] = await Promise.all([
      supabase
        .from('bean_orders')
        .select(
          'id, order_no, customer_id, sender_name, sender_phone, sender_address, recipient_name, recipient_phone, recipient_address, recipient_province, recipient_postal_code, subtotal_baht, discount_baht, shipping_baht, total_baht, payment_status, fulfillment_status, cancelled_at, notes, status_history, created_at, bean_customers(name)',
        )
        .eq('id', orderId)
        .maybeSingle(),
      supabase
        .from('bean_order_lines')
        .select('id, inventory_item_id, item_name, weight_value, weight_unit, unit_price_per_kg, line_total_baht')
        .eq('order_id', orderId)
        .order('sort_order'),
      supabase
        .from('bean_order_payments')
        .select('slip_url, uploaded_at, confirmed_at, confirmed_by')
        .eq('order_id', orderId)
        .order('uploaded_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('bean_order_shipments')
        .select('delivery_type, carrier_code, tracking_number, tracking_status, shipped_at')
        .eq('order_id', orderId)
        .maybeSingle(),
    ]);

    if (orderResult.error) {
      return { ...failBeanOrderAction(orderResult.error, 'โหลดรายละเอียดออเดอร์ไม่สำเร็จ'), notFound: false };
    }
    if (!orderResult.data) return { success: false, notFound: true, error: 'ไม่พบออเดอร์' };

    if (linesResult.error) {
      return { ...failBeanOrderAction(linesResult.error, 'โหลดรายละเอียดออเดอร์ไม่สำเร็จ'), notFound: false };
    }

    if (paymentResult.error) {
      return { ...failBeanOrderAction(paymentResult.error, 'โหลดรายละเอียดออเดอร์ไม่สำเร็จ'), notFound: false };
    }

    if (shipmentResult.error) {
      return { ...failBeanOrderAction(shipmentResult.error, 'โหลดรายละเอียดออเดอร์ไม่สำเร็จ'), notFound: false };
    }

    const order = orderResult.data;
    const customer = order.bean_customers as { name?: string } | null;

    const paymentSlipPath = (paymentResult.data?.slip_url as string | null) ?? null;
    let slipUrl: string | null = null;
    if (paymentSlipPath) {
      slipUrl = await signBeanOrderSlipPath(paymentSlipPath);
    }

    const paymentRow = paymentResult.data;
    const paymentUploadedAt =
      paymentSlipPath && paymentRow
        ? (paymentRow.uploaded_at as string | null) ?? null
        : null;

    return {
      success: true,
      data: {
        id: order.id as string,
        orderNo: order.order_no as string,
        customerId: (order.customer_id as string | null) ?? null,
        customerName: customer?.name ?? null,
        senderName: (order.sender_name as string | null) ?? null,
        senderPhone: (order.sender_phone as string | null) ?? null,
        senderAddress: (order.sender_address as string | null) ?? null,
        recipientName: order.recipient_name as string,
        recipientPhone: (order.recipient_phone as string | null) ?? null,
        recipientAddress: order.recipient_address as string,
        recipientProvince: (order.recipient_province as string | null) ?? null,
        recipientPostalCode: (order.recipient_postal_code as string | null) ?? null,
        subtotalBaht: Number(order.subtotal_baht) || 0,
        discountBaht: Number(order.discount_baht) || 0,
        shippingBaht: Number(order.shipping_baht) || 0,
        totalBaht: Number(order.total_baht) || 0,
        paymentStatus: order.payment_status as 'unpaid' | 'paid',
        fulfillmentStatus: order.fulfillment_status as 'pending' | 'shipped',
        slipUploadedAt: paymentUploadedAt,
        deliveryType: (shipmentResult.data?.delivery_type as DeliveryType | undefined) ?? null,
        carrierCode: (shipmentResult.data?.carrier_code as string | null) ?? null,
        trackingNumber: (shipmentResult.data?.tracking_number as string | null) ?? null,
        trackingStatus: (shipmentResult.data?.tracking_status as string | null) ?? null,
        cancelledAt: (order.cancelled_at as string | null) ?? null,
        notes: (order.notes as string | null) ?? null,
        statusHistory: (order.status_history as StatusHistoryEntry[]) ?? [],
        createdAt: order.created_at as string,
        lines: (linesResult.data ?? []).map((line) => ({
          id: line.id as string,
          inventoryItemId: (line.inventory_item_id as string | null) ?? null,
          itemName: line.item_name as string,
          weightValue: Number(line.weight_value) || 0,
          weightUnit: line.weight_unit as WeightUnit,
          unitPricePerKg: Number(line.unit_price_per_kg) || 0,
          lineTotalBaht: Number(line.line_total_baht) || 0,
        })),
        payment: paymentRow
          ? {
              slipUrl,
              uploadedAt: paymentUploadedAt,
              confirmedAt: (paymentRow.confirmed_at as string | null) ?? null,
              confirmedBy: (paymentRow.confirmed_by as string | null) ?? null,
            }
          : null,
        shipment: shipmentResult.data
          ? {
              deliveryType: shipmentResult.data.delivery_type as DeliveryType,
              carrierCode: (shipmentResult.data.carrier_code as string | null) ?? null,
              trackingNumber: (shipmentResult.data.tracking_number as string | null) ?? null,
              trackingStatus: (shipmentResult.data.tracking_status as string | null) ?? null,
              shippedAt: shipmentResult.data.shipped_at as string,
            }
          : null,
      },
    };
  } catch (error) {
    return { ...failBeanOrderAction(error, 'โหลดรายละเอียดออเดอร์ไม่สำเร็จ'), notFound: false };
  }
}

export async function createBeanOrder(
  input: z.infer<typeof createOrderSchema>,
  locale = 'th',
): Promise<{ success: boolean; orderId?: string; orderNo?: string; createdAt?: string; error?: string }> {
  const gate = await gateMutation();
  if (!gate.success) return gate;

  const parsed = createOrderSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      success: false,
      error: toUserFacingError(issue?.message, 'ข้อมูลออเดอร์ไม่ถูกต้อง'),
    };
  }

  const prepared = prepareBeanOrderInput(parsed.data);
  if (!prepared.success) return { success: false, error: prepared.error };
  const orderInput = prepared.data;

  try {
    const totals = computeOrderTotals(
      orderInput.lines,
      orderInput.discountBaht ?? 0,
      orderInput.shippingBaht ?? 0,
    );

    const [namesById, actor, initialOrderNo] = await Promise.all([
      loadInventoryNames(orderInput.lines.map((l) => l.inventoryItemId)),
      resolveActorLabelFromSession(),
      nextOrderNo(),
    ]);

    for (const line of orderInput.lines) {
      if (!namesById.has(line.inventoryItemId)) {
        return { success: false, error: `ไม่พบสินค้าในคลัง (ID: ${line.inventoryItemId})` };
      }
    }

    const history = appendStatusHistory([], {
      by: actor,
      action: 'created',
      payment_status: 'unpaid',
      fulfillment_status: 'pending',
    });

    const supabase = getSupabaseAdmin();

    const lineRows = orderInput.lines.map((line, index) => ({
      inventory_item_id: line.inventoryItemId,
      item_name: namesById.get(line.inventoryItemId) ?? ' ',
      weight_value: line.weightValue,
      weight_unit: line.weightUnit,
      unit_price_per_kg: line.unitPricePerKg,
      line_total_baht: computeLineTotal(line.weightValue, line.weightUnit, line.unitPricePerKg),
      sort_order: index,
    }));

    let order: { id: string; order_no: string; created_at: string } | null = null;
    let orderNo = initialOrderNo;
    const maxOrderNoAttempts = 5;

    for (let attempt = 0; attempt < maxOrderNoAttempts; attempt += 1) {
      if (attempt > 0) {
        orderNo = await nextOrderNo();
      }

      const { data, error: orderError } = await supabase
        .from('bean_orders')
        .insert({
          order_no: orderNo,
          customer_id: orderInput.customerId ?? null,
          sender_name: orderInput.senderName || DEFAULT_SHOP_SENDER.name,
          sender_phone: orderInput.senderPhone ?? null,
          sender_address: orderInput.senderAddress ?? null,
          recipient_name: orderInput.recipientName,
          recipient_phone: orderInput.recipientPhone ?? null,
          recipient_address: orderInput.recipientAddress,
          recipient_province: orderInput.recipientProvince ?? null,
          recipient_postal_code: orderInput.recipientPostalCode ?? null,
          subtotal_baht: totals.subtotalBaht,
          discount_baht: totals.discountBaht,
          shipping_baht: totals.shippingBaht,
          total_baht: totals.totalBaht,
          payment_status: 'unpaid',
          fulfillment_status: 'pending',
          status_history: history,
          notes: orderInput.notes ?? null,
          created_by: actor,
        })
        .select('id, order_no, created_at')
        .single();

      if (!orderError && data) {
        order = data as { id: string; order_no: string; created_at: string };
        break;
      }

      if (orderError && isDuplicateBeanOrderNoError(orderError) && attempt < maxOrderNoAttempts - 1) {
        continue;
      }

      if (orderError) {
        console.error('Supabase Error (createBeanOrder):', orderError.message, orderError.details);
        return failBeanOrderAction(orderError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
      }
    }

    if (!order) {
      return { success: false, error: 'สร้างเลขออเดอร์ไม่สำเร็จ กรุณาลองใหม่' };
    }

    const lineRowsWithOrderId = lineRows.map((line) => ({
      ...line,
      order_id: order.id,
    }));

    const { error: linesError } = await supabase.from('bean_order_lines').insert(lineRowsWithOrderId);
    if (linesError) {
      console.error('Supabase Error (createBeanOrder lines):', linesError.message, linesError.details);
      return failBeanOrderAction(linesError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const orderId = order.id as string;
    const savedOrderNo = order.order_no as string;
    const createdAt = order.created_at;

    revalidateBeanOrders(locale, orderId);

    after(async () => {
      try {
        await recordDataChange({
          action: 'CREATE',
          module: 'bean_orders',
          entityType: 'bean_order',
          entityId: orderId,
          entityLabel: savedOrderNo,
          newValue: { orderNo: savedOrderNo, totalBaht: totals.totalBaht },
        });

        const { notifyBeanOrderCreated } = await import('@/lib/bean-orders/created-web-push');

        let linkedCustomerName: string | null = null;
        if (orderInput.customerId) {
          const { data: customerRow, error: customerError } = await supabase
            .from('bean_customers')
            .select('name')
            .eq('id', orderInput.customerId)
            .maybeSingle();
          if (customerError) {
            console.error('[createBeanOrder] Customer lookup:', customerError.message, customerError.details);
          } else if (typeof customerRow?.name === 'string') {
            linkedCustomerName = customerRow.name;
          }
        }

        await notifyBeanOrderCreated({
          orderId,
          orderNo: savedOrderNo,
          customerName: linkedCustomerName,
          recipientName: orderInput.recipientName,
          lines: lineRows.map((line) => ({
            itemName: line.item_name,
            weightValue: line.weight_value,
            weightUnit: line.weight_unit as 'g' | 'kg',
          })),
          locale,
        }).catch((error) => {
          console.error('[createBeanOrder] Created notification:', error);
        });

        if (orderInput.customerId) {
          const addressResult = await saveBeanCustomerAddressIfNew(orderInput.customerId, {
            recipientName: orderInput.recipientName,
            recipientPhone: orderInput.recipientPhone,
            recipientAddress: orderInput.recipientAddress,
            recipientProvince: orderInput.recipientProvince,
            recipientPostalCode: orderInput.recipientPostalCode,
          });
          if (!addressResult.success) {
            console.error('[createBeanOrder] Deferred address persist:', addressResult.error);
          }
        }
      } catch (error) {
        console.error('[createBeanOrder] Deferred side-effect error:', error);
      }
    });

    return { success: true, orderId, orderNo: savedOrderNo, createdAt };
  } catch (error) {
    return failBeanOrderAction(error, 'สร้างออเดอร์ไม่สำเร็จ');
  }
}

export async function updateBeanOrder(
  orderId: string,
  input: z.infer<typeof createOrderSchema>,
  locale = 'th',
): Promise<{ success: boolean; error?: string }> {
  const gate = await gateMutation();
  if (!gate.success) return gate;

  const parsed = createOrderSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      success: false,
      error: toUserFacingError(issue?.message, 'ข้อมูลออเดอร์ไม่ถูกต้อง'),
    };
  }

  const prepared = prepareBeanOrderInput(parsed.data);
  if (!prepared.success) return { success: false, error: prepared.error };
  const orderInput = prepared.data;

  try {
    const supabase = getSupabaseAdmin();
    const { data: existing, error: fetchError } = await supabase
      .from('bean_orders')
      .select('id, order_no, payment_status, fulfillment_status, cancelled_at, status_history')
      .eq('id', orderId)
      .maybeSingle();

    if (fetchError || !existing) return { success: false, error: 'ไม่พบออเดอร์' };
    if (!canEditOrderLines(existing.cancelled_at as string | null)) {
      return { success: false, error: 'แก้ไขออเดอร์นี้ไม่ได้' };
    }

    const namesById = await loadInventoryNames(orderInput.lines.map((l) => l.inventoryItemId));
    for (const line of orderInput.lines) {
      if (!namesById.has(line.inventoryItemId)) {
        return { success: false, error: `ไม่พบสินค้าในคลัง (ID: ${line.inventoryItemId})` };
      }
    }

    const totals = computeOrderTotals(
      orderInput.lines,
      orderInput.discountBaht ?? 0,
      orderInput.shippingBaht ?? 0,
    );

    const actor = await resolveActorLabelFromSession();
    const history = appendStatusHistory((existing.status_history as StatusHistoryEntry[]) ?? [], {
      by: actor,
      action: 'updated',
      payment_status: existing.payment_status as 'unpaid' | 'paid',
      fulfillment_status: existing.fulfillment_status as 'pending' | 'shipped',
    });

    const { error: orderError } = await supabase
      .from('bean_orders')
      .update({
        customer_id: orderInput.customerId ?? null,
        sender_name: orderInput.senderName || DEFAULT_SHOP_SENDER.name,
        sender_phone: orderInput.senderPhone ?? null,
        sender_address: orderInput.senderAddress ?? null,
        recipient_name: orderInput.recipientName,
        recipient_phone: orderInput.recipientPhone ?? null,
        recipient_address: orderInput.recipientAddress,
        recipient_province: orderInput.recipientProvince ?? null,
        recipient_postal_code: orderInput.recipientPostalCode ?? null,
        subtotal_baht: totals.subtotalBaht,
        discount_baht: totals.discountBaht,
        shipping_baht: totals.shippingBaht,
        total_baht: totals.totalBaht,
        notes: orderInput.notes ?? null,
        status_history: history,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId);

    if (orderError) {
      console.error('Supabase Error (updateBeanOrder):', orderError.message, orderError.details);
      return failBeanOrderAction(orderError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const { error: deleteLinesError } = await supabase
      .from('bean_order_lines')
      .delete()
      .eq('order_id', orderId);

    if (deleteLinesError) {
      console.error('Supabase Error (updateBeanOrder delete lines):', deleteLinesError.message, deleteLinesError.details);
      return failBeanOrderAction(deleteLinesError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const lineRows = orderInput.lines.map((line, index) => ({
      order_id: orderId,
      inventory_item_id: line.inventoryItemId,
      item_name: namesById.get(line.inventoryItemId) ?? ' ',
      weight_value: line.weightValue,
      weight_unit: line.weightUnit,
      unit_price_per_kg: line.unitPricePerKg,
      line_total_baht: computeLineTotal(line.weightValue, line.weightUnit, line.unitPricePerKg),
      sort_order: index,
    }));

    const { error: linesError } = await supabase.from('bean_order_lines').insert(lineRows);
    if (linesError) {
      console.error('Supabase Error (updateBeanOrder lines):', linesError.message, linesError.details);
      return failBeanOrderAction(linesError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    void recordDataChange({
      action: 'UPDATE',
      module: 'bean_orders',
      entityType: 'bean_order',
      entityId: orderId,
      entityLabel: existing.order_no as string,
      newValue: { totalBaht: totals.totalBaht },
    });

    if (orderInput.customerId) {
      const addressResult = await saveBeanCustomerAddressIfNew(orderInput.customerId, {
        recipientName: orderInput.recipientName,
        recipientPhone: orderInput.recipientPhone,
        recipientAddress: orderInput.recipientAddress,
        recipientProvince: orderInput.recipientProvince,
        recipientPostalCode: orderInput.recipientPostalCode,
      });
      if (!addressResult.success) {
        return { success: false, error: addressResult.error };
      }
    }

    revalidateBeanOrders(locale, orderId);
    return { success: true };
  } catch (error) {
    return failBeanOrderAction(error, 'แก้ไขออเดอร์ไม่สำเร็จ');
  }
}

export async function getBeanOrderSlipSignedUrl(
  orderId: string,
): Promise<{ success: boolean; slipUrl?: string | null; error?: string }> {
  const readError = await requireReadAccess();
  if (readError) return { success: false, error: readError };

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('bean_order_payments')
      .select('slip_url')
      .eq('order_id', orderId)
      .order('uploaded_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('Supabase Error (getBeanOrderSlipSignedUrl):', error.message, error.details);
      return failBeanOrderAction(error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }
    if (!data?.slip_url) return { success: true, slipUrl: null };

    const slipUrl = await signBeanOrderSlipPath(data.slip_url as string);
    return { success: true, slipUrl };
  } catch (error) {
    return failBeanOrderAction(error, 'โหลดสลิปไม่สำเร็จ');
  }
}

export async function deleteBeanOrder(
  orderId: string,
  locale = 'th',
): Promise<{ success: boolean; error?: string }> {
  const gate = await gateMutation();
  if (!gate.success) return gate;

  try {
    const supabase = getSupabaseAdmin();
    const { data: order, error: fetchError } = await supabase
      .from('bean_orders')
      .select('id, order_no, fulfillment_status, cancelled_at')
      .eq('id', orderId)
      .maybeSingle();

    if (fetchError || !order) {
      return { success: false, error: 'ไม่พบออเดอร์' };
    }
    if (!canDeleteOrder(order.fulfillment_status as 'pending' | 'shipped')) {
      return { success: false, error: 'ลบออเดอร์นี้ไม่ได้' };
    }

    const { data: payment } = await supabase
      .from('bean_order_payments')
      .select('slip_url')
      .eq('order_id', orderId)
      .maybeSingle();

    const slipPath = (payment?.slip_url as string | null) ?? null;

    const { error } = await supabase
      .from('bean_orders')
      .delete()
      .eq('id', orderId);

    if (error) {
      console.error('Supabase Error (deleteBeanOrder):', error.message, error.details);
      return failBeanOrderAction(error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    if (slipPath) {
      const { error: storageError } = await supabase.storage
        .from('bean-order-slips')
        .remove([slipPath]);
      if (storageError) {
        console.error('Supabase Error (deleteBeanOrder slip):', storageError.message);
      }
    }

    void recordDataChange({
      action: 'DELETE',
      module: 'bean_orders',
      entityType: 'bean_order',
      entityId: orderId,
      entityLabel: order.order_no as string,
      oldValue: { order_no: order.order_no },
    });

    revalidateBeanOrders(locale);
    return { success: true };
  } catch (error) {
    return failBeanOrderAction(error, 'ลบออเดอร์ไม่สำเร็จ');
  }
}

type BeanOrderPaymentNotificationOrder = {
  order_no: string;
  recipient_name: string | null;
  total_baht: number | null;
  bean_customers: { name?: string } | null;
};

function scheduleBeanOrderPaymentNotification(
  orderId: string,
  order: BeanOrderPaymentNotificationOrder,
  locale: string,
): void {
  const customer = order.bean_customers;
  const recipientName = order.recipient_name || '';
  const orderNo = order.order_no || orderId;

  after(async () => {
    try {
      const { notifyBeanOrderPaymentConfirmed } = await import('@/lib/bean-orders/payment-web-push');
      const { getBeanOrderCustomerDisplayName } = await import('@/lib/bean-orders/customer-display');
      await notifyBeanOrderPaymentConfirmed({
        orderId,
        orderNo,
        customerName: getBeanOrderCustomerDisplayName({
          customerName: customer?.name ?? null,
          recipientName,
        }),
        totalBaht: Number(order.total_baht) || 0,
        locale,
      }).catch((error) => {
        console.error('notifyBeanOrderPaymentConfirmed:', error);
      });
    } catch (error) {
      console.error('[scheduleBeanOrderPaymentNotification]', error);
    }
  });
}

export async function uploadBeanOrderSlip(
  orderId: string,
  formData: FormData,
  locale = 'th',
): Promise<{ success: boolean; slipUrl?: string | null; uploadedAt?: string; error?: string }> {
  const gate = await gateMutation();
  if (!gate.success) return gate;

  const file = formData.get('slip');
  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: 'กรุณาเลือกไฟล์สลิป' };
  }

  try {
    const supabase = getSupabaseAdmin();
    const [{ data: order, error: fetchError }, actor] = await Promise.all([
      supabase
        .from('bean_orders')
        .select('id, order_no, payment_status, cancelled_at, recipient_name, total_baht, bean_customers(name)')
        .eq('id', orderId)
        .maybeSingle(),
      resolveActorLabelFromSession(),
    ]);

    if (fetchError || !order) return { success: false, error: 'ไม่พบออเดอร์' };
    if (!canUploadSlip(order.cancelled_at as string | null)) {
      return { success: false, error: 'อัปโหลดสลิปไม่ได้ในสถานะนี้' };
    }

    const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
    const path = `${orderId}/${Date.now()}.${ext}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    const { error: uploadError } = await supabase.storage
      .from('bean-order-slips')
      .upload(path, buffer, { contentType: file.type || 'image/jpeg', upsert: true });

    if (uploadError) {
      console.error('Supabase Error (uploadBeanOrderSlip):', uploadError.message);
      return failBeanOrderAction(uploadError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const uploadedAt = new Date().toISOString();
    const [{ error: payError }, slipUrl] = await Promise.all([
      (async () => {
        await supabase.from('bean_order_payments').delete().eq('order_id', orderId);
        return supabase.from('bean_order_payments').insert({
          order_id: orderId,
          slip_url: path,
          uploaded_by: actor,
        });
      })(),
      signBeanOrderSlipPath(path),
    ]);

    if (payError) {
      console.error('Supabase Error (uploadBeanOrderSlip payment):', payError.message, payError.details);
      return failBeanOrderAction(payError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    scheduleProactiveInsightEvaluation('bean_order_update');

    scheduleBeanOrderPaymentNotification(orderId, {
      order_no: order.order_no as string,
      recipient_name: (order.recipient_name as string | null) ?? null,
      total_baht: (order.total_baht as number | null) ?? null,
      bean_customers: order.bean_customers as BeanOrderPaymentNotificationOrder['bean_customers'],
    }, locale);

    after(async () => {
      try {
        await recordDataChange({
          action: 'UPDATE',
          module: 'bean_orders',
          entityType: 'bean_order_payment',
          entityId: orderId,
          entityLabel: order.order_no as string,
          metadata: { action: 'slip_uploaded' },
        });
        revalidateBeanOrders(locale, orderId);
      } catch (error) {
        console.error('[uploadBeanOrderSlip] Deferred side-effect error:', error);
      }
    });

    return { success: true, slipUrl, uploadedAt };
  } catch (error) {
    return failBeanOrderAction(error, 'อัปโหลดสลิปไม่สำเร็จ');
  }
}

export async function confirmBeanOrderPayment(
  orderId: string,
  locale = 'th',
): Promise<{ success: boolean; error?: string }> {
  const gate = await gateMutation();
  if (!gate.success) return gate;

  try {
    const supabase = getSupabaseAdmin();
    const { data: order, error: fetchError } = await supabase
      .from('bean_orders')
      .select(
        'id, order_no, payment_status, fulfillment_status, cancelled_at, status_history, recipient_name, total_baht, bean_customers(name)',
      )
      .eq('id', orderId)
      .maybeSingle();

    if (fetchError || !order) return { success: false, error: 'ไม่พบออเดอร์' };
    if (!canConfirmPayment(order.payment_status as 'unpaid' | 'paid', order.cancelled_at as string | null)) {
      return { success: false, error: 'ยืนยันชำระไม่ได้ในสถานะนี้' };
    }

    const actor = await resolveActorLabelFromSession();
    const history = appendStatusHistory((order.status_history as StatusHistoryEntry[]) ?? [], {
      by: actor,
      action: 'payment_confirmed',
      payment_status: 'paid',
      fulfillment_status: order.fulfillment_status as 'pending' | 'shipped',
    });

    const now = new Date().toISOString();
    const [{ error: orderError }, { error: payError }] = await Promise.all([
      supabase
        .from('bean_orders')
        .update({
          payment_status: 'paid',
          status_history: history,
          updated_at: now,
        })
        .eq('id', orderId),
      supabase
        .from('bean_order_payments')
        .update({ confirmed_by: actor, confirmed_at: now })
        .eq('order_id', orderId),
    ]);

    if (orderError) {
      console.error('Supabase Error (confirmBeanOrderPayment):', orderError.message, orderError.details);
      return failBeanOrderAction(orderError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }
    if (payError) {
      console.error('Supabase Error (confirmBeanOrderPayment slip):', payError.message, payError.details);
    }

    scheduleBeanOrderPaymentNotification(orderId, {
      order_no: order.order_no as string,
      recipient_name: (order.recipient_name as string | null) ?? null,
      total_baht: (order.total_baht as number | null) ?? null,
      bean_customers: order.bean_customers as BeanOrderPaymentNotificationOrder['bean_customers'],
    }, locale);

    after(async () => {
      try {
        await recordDataChange({
          action: 'UPDATE',
          module: 'bean_orders',
          entityType: 'bean_order',
          entityId: orderId,
          entityLabel: order.order_no as string,
          fieldChanges: [{ field: 'payment_status', old_value: 'unpaid', new_value: 'paid' }],
        });
        revalidateBeanOrders(locale, orderId);
      } catch (error) {
        console.error('[confirmBeanOrderPayment] Deferred side-effect error:', error);
      }
    });

    return { success: true };
  } catch (error) {
    return failBeanOrderAction(error, 'ยืนยันชำระไม่สำเร็จ');
  }
}

export async function revertBeanOrderPayment(
  orderId: string,
  locale = 'th',
): Promise<{ success: boolean; error?: string }> {
  const gate = await gateMutation();
  if (!gate.success) return gate;

  try {
    const supabase = getSupabaseAdmin();
    const { data: order, error: fetchError } = await supabase
      .from('bean_orders')
      .select('id, order_no, payment_status, fulfillment_status, cancelled_at, status_history')
      .eq('id', orderId)
      .maybeSingle();

    if (fetchError || !order) return { success: false, error: 'ไม่พบออเดอร์' };
    if (!canRevertPayment(order.payment_status as 'unpaid' | 'paid', order.cancelled_at as string | null)) {
      return { success: false, error: 'เปลี่ยนสถานะชำระไม่ได้ในสถานะนี้' };
    }

    const actor = await resolveActorLabelFromSession();
    const history = appendStatusHistory((order.status_history as StatusHistoryEntry[]) ?? [], {
      by: actor,
      action: 'payment_reverted',
      payment_status: 'unpaid',
      fulfillment_status: order.fulfillment_status as 'pending' | 'shipped',
    });

    const now = new Date().toISOString();
    const [{ error: orderError }, { error: payError }] = await Promise.all([
      supabase
        .from('bean_orders')
        .update({
          payment_status: 'unpaid',
          status_history: history,
          updated_at: now,
        })
        .eq('id', orderId),
      supabase
        .from('bean_order_payments')
        .update({ confirmed_by: null, confirmed_at: null })
        .eq('order_id', orderId),
    ]);

    if (orderError) {
      console.error('Supabase Error (revertBeanOrderPayment):', orderError.message, orderError.details);
      return failBeanOrderAction(orderError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }
    if (payError) {
      console.error('Supabase Error (revertBeanOrderPayment slip):', payError.message, payError.details);
    }

    after(async () => {
      try {
        await recordDataChange({
          action: 'UPDATE',
          module: 'bean_orders',
          entityType: 'bean_order',
          entityId: orderId,
          entityLabel: order.order_no as string,
          fieldChanges: [{ field: 'payment_status', old_value: 'paid', new_value: 'unpaid' }],
        });
        revalidateBeanOrders(locale, orderId);
      } catch (error) {
        console.error('[revertBeanOrderPayment] Deferred side-effect error:', error);
      }
    });

    return { success: true };
  } catch (error) {
    return failBeanOrderAction(error, 'เปลี่ยนสถานะชำระไม่สำเร็จ');
  }
}

export async function saveBeanOrderShipmentPlan(
  orderId: string,
  input: z.infer<typeof shipOrderSchema>,
  locale = 'th',
): Promise<{ success: boolean; error?: string }> {
  const gate = await gateMutation();
  if (!gate.success) return gate;

  const parsed = shipOrderSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'ข้อมูลจัดส่งไม่ถูกต้อง' };

  const carrierCode = parsed.data.carrierCode?.trim() || '';
  if (!carrierCode || carrierCode === 'other') {
    return { success: false, error: 'กรุณาระบุช่องทางจัดส่ง' };
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: order, error: fetchError } = await supabase
      .from('bean_orders')
      .select('id, order_no, payment_status, fulfillment_status, cancelled_at, status_history')
      .eq('id', orderId)
      .maybeSingle();

    if (fetchError || !order) return { success: false, error: 'ไม่พบออเดอร์' };
    if (!canEditShipment(order.cancelled_at as string | null)) {
      return { success: false, error: 'แก้ไขการจัดส่งไม่ได้ในสถานะนี้' };
    }

    const { data: existingShipment, error: existingShipmentError } = await supabase
      .from('bean_order_shipments')
      .select('carrier_code, tracking_number, tracking_status, tracking_raw, shipped_at')
      .eq('order_id', orderId)
      .maybeSingle();

    if (existingShipmentError) {
      console.error(
        'Supabase Error (saveBeanOrderShipmentPlan lookup):',
        existingShipmentError.message,
        existingShipmentError.details,
      );
      return failBeanOrderAction(existingShipmentError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const resolvedCarrierCode = resolveCarrierCode(carrierCode) ?? carrierCode;
    const trackingFromInput = parsed.data.trackingNumber;
    const nextTracking =
      trackingFromInput !== undefined
        ? trackingFromInput.trim() || null
        : ((existingShipment?.tracking_number as string | null) ?? null);

    const resetTracking = shouldResetBeanOrderTrackingOnShip(
      existingShipment
        ? {
            carrierCode: (existingShipment.carrier_code as string | null) ?? null,
            trackingNumber: (existingShipment.tracking_number as string | null) ?? null,
            trackingStatus: (existingShipment.tracking_status as string | null) ?? null,
          }
        : null,
      { carrierCode: resolvedCarrierCode, trackingNumber: nextTracking },
      false,
    );

    const carrierChanged =
      (existingShipment?.carrier_code as string | null | undefined) ?? null !== resolvedCarrierCode;
    const trackingChanged =
      ((existingShipment?.tracking_number as string | null) ?? null) !== nextTracking;
    const shipmentDataChanged = carrierChanged || trackingChanged;

    const actor = await resolveActorLabelFromSession();
    const history =
      shipmentDataChanged
        ? appendStatusHistory((order.status_history as StatusHistoryEntry[]) ?? [], {
            by: actor,
            action: 'shipment_updated',
            payment_status: order.payment_status as 'unpaid' | 'paid',
            fulfillment_status: order.fulfillment_status as 'pending' | 'shipped',
          })
        : ((order.status_history as StatusHistoryEntry[]) ?? []);

    const orderUpdates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (shipmentDataChanged) {
      orderUpdates.status_history = history;
    }

    const [{ error: orderError }, { error: shipError }] = await Promise.all([
      Object.keys(orderUpdates).length > 1
        ? supabase.from('bean_orders').update(orderUpdates).eq('id', orderId)
        : Promise.resolve({ error: null }),
      supabase.from('bean_order_shipments').upsert(
        {
          order_id: orderId,
          delivery_type: 'parcel',
          carrier_code: resolvedCarrierCode,
          tracking_number: nextTracking,
          tracking_status: resetTracking
            ? null
            : ((existingShipment?.tracking_status as string | null) ?? null),
          tracking_raw: resetTracking
            ? null
            : ((existingShipment?.tracking_raw as Record<string, unknown> | null) ?? null),
          shipped_by: actor,
          shipped_at: (existingShipment?.shipped_at as string | null) ?? new Date().toISOString(),
        },
        { onConflict: 'order_id' },
      ),
    ]);

    if (orderError) {
      console.error('Supabase Error (saveBeanOrderShipmentPlan order):', orderError.message, orderError.details);
      return failBeanOrderAction(orderError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }
    if (shipError) {
      console.error('Supabase Error (saveBeanOrderShipmentPlan):', shipError.message, shipError.details);
      return failBeanOrderAction(shipError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    after(async () => {
      try {
        revalidateBeanOrders(locale, orderId);
      } catch (error) {
        console.error('[saveBeanOrderShipmentPlan] Deferred side-effect error:', error);
      }
    });

    return { success: true };
  } catch (error) {
    return failBeanOrderAction(error, 'บันทึกช่องทางจัดส่งไม่สำเร็จ');
  }
}

export type ShipBeanOrderOptions = {
  /** Skip 「ส่งแล้ว」 when shipping is only a prelude to manual จัดส่งสำเร็จ. */
  suppressShippedNotification?: boolean;
};

export async function shipBeanOrder(
  orderId: string,
  input: z.infer<typeof shipOrderSchema>,
  locale = 'th',
  options?: ShipBeanOrderOptions,
): Promise<{ success: boolean; error?: string }> {
  const gate = await gateMutation();
  if (!gate.success) return gate;

  const parsed = shipOrderSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'ข้อมูลจัดส่งไม่ถูกต้อง' };

  const trackingNumber = parsed.data.trackingNumber?.trim() || '';
  const carrierCode = parsed.data.carrierCode?.trim() || '';
  if (carrierCode === 'other') {
    return { success: false, error: 'กรุณาระบุช่องทางจัดส่ง' };
  }

  try {
    const supabase = getSupabaseAdmin();
    const [{ data: order, error: fetchError }, { data: existingShipment, error: shipmentFetchError }] =
      await Promise.all([
        supabase
          .from('bean_orders')
          .select(
            'id, order_no, payment_status, fulfillment_status, cancelled_at, status_history, recipient_name, bean_customers(name)',
          )
          .eq('id', orderId)
          .maybeSingle(),
        supabase
          .from('bean_order_shipments')
          .select('carrier_code, tracking_number, tracking_status, tracking_raw, shipped_at')
          .eq('order_id', orderId)
          .maybeSingle(),
      ]);

    if (fetchError || !order) return { success: false, error: 'ไม่พบออเดอร์' };
    if (shipmentFetchError) {
      console.error(
        'Supabase Error (shipBeanOrder existing shipment):',
        shipmentFetchError.message,
        shipmentFetchError.details,
      );
      return failBeanOrderAction(shipmentFetchError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const fulfillmentStatus = order.fulfillment_status as 'pending' | 'shipped';
    const isNewShipment = fulfillmentStatus === 'pending';
    if (!canEditShipment(order.cancelled_at as string | null)) {
      return { success: false, error: 'แก้ไขการจัดส่งไม่ได้ในสถานะนี้' };
    }

    const actor = await resolveActorLabelFromSession();
    const history = appendStatusHistory((order.status_history as StatusHistoryEntry[]) ?? [], {
      by: actor,
      action: isNewShipment ? 'shipped' : 'shipment_updated',
      payment_status: order.payment_status as 'unpaid' | 'paid',
      fulfillment_status: 'shipped',
    });

    const resolvedCarrierCode = carrierCode ? resolveCarrierCode(carrierCode) ?? carrierCode : null;
    const resetTracking = shouldResetBeanOrderTrackingOnShip(
      existingShipment
        ? {
            carrierCode: (existingShipment.carrier_code as string | null) ?? null,
            trackingNumber: (existingShipment.tracking_number as string | null) ?? null,
            trackingStatus: (existingShipment.tracking_status as string | null) ?? null,
          }
        : null,
      { carrierCode: resolvedCarrierCode, trackingNumber: trackingNumber || null },
      isNewShipment,
    );

    const orderUpdates: Record<string, unknown> = {
      status_history: history,
      updated_at: new Date().toISOString(),
    };
    if (isNewShipment) {
      orderUpdates.fulfillment_status = 'shipped';
    }

    const [{ error: orderError }, { error: shipError }] = await Promise.all([
      supabase
        .from('bean_orders')
        .update(orderUpdates)
        .eq('id', orderId),
      supabase.from('bean_order_shipments').upsert(
        {
          order_id: orderId,
          delivery_type: 'parcel',
          carrier_code: resolvedCarrierCode,
          tracking_number: trackingNumber || null,
          tracking_status: resetTracking
            ? null
            : ((existingShipment?.tracking_status as string | null) ?? null),
          tracking_raw: resetTracking
            ? null
            : ((existingShipment?.tracking_raw as Record<string, unknown> | null) ?? null),
          shipped_by: actor,
          shipped_at:
            isNewShipment || resetTracking
              ? new Date().toISOString()
              : ((existingShipment?.shipped_at as string | null) ?? new Date().toISOString()),
        },
        { onConflict: 'order_id' },
      ),
    ]);

    if (orderError) {
      console.error('Supabase Error (shipBeanOrder):', orderError.message, orderError.details);
      return failBeanOrderAction(orderError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }
    if (shipError) {
      console.error('Supabase Error (shipBeanOrder shipment):', shipError.message, shipError.details);
      return failBeanOrderAction(shipError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const customer = order.bean_customers as { name?: string } | null;
    const recipientName = (order.recipient_name as string) || '';
    const orderNo = (order.order_no as string) || orderId;

    after(async () => {
      try {
        await recordDataChange({
          action: 'UPDATE',
          module: 'bean_orders',
          entityType: 'bean_order',
          entityId: orderId,
          entityLabel: order.order_no as string,
          fieldChanges: isNewShipment
            ? [{ field: 'fulfillment_status', old_value: 'pending', new_value: 'shipped' }]
            : [{ field: 'shipment', old_value: null, new_value: 'updated' }],
          metadata: { trackingNumber: trackingNumber || null },
        });

        if (isNewShipment && !options?.suppressShippedNotification) {
          const { notifyBeanOrderShipped } = await import('@/lib/bean-orders/shipment-web-push');
          const { getBeanOrderCustomerDisplayName } = await import('@/lib/bean-orders/customer-display');
          await notifyBeanOrderShipped({
            orderId,
            orderNo,
            customerName: getBeanOrderCustomerDisplayName({
              customerName: customer?.name ?? null,
              recipientName,
            }),
            trackingNumber: trackingNumber || null,
            carrierCode: resolvedCarrierCode,
            locale,
          }).catch((error) => {
            console.error('notifyBeanOrderShipped (ship):', error);
          });
        }

        revalidateBeanOrders(locale, orderId);
      } catch (error) {
        console.error('[shipBeanOrder] Deferred side-effect error:', error);
      }
    });

    return { success: true };
  } catch (error) {
    return failBeanOrderAction(error, 'บันทึกจัดส่งไม่สำเร็จ');
  }
}

export type ConfirmBeanOrderDeliveredOptions = {
  /** When order is still pending, ship with these details first (single client round-trip). */
  shipment?: z.infer<typeof shipOrderSchema>;
};

const CONFIRM_DELIVERED_ORDER_SELECT =
  'id, order_no, payment_status, fulfillment_status, cancelled_at, status_history, recipient_name, recipient_address, recipient_province, recipient_postal_code, bean_customers(name)';
const CONFIRM_DELIVERED_SHIPMENT_SELECT = 'tracking_number, tracking_status, carrier_code';

function beanOrderDeliveredNotifySourceFromRow(
  order: Record<string, unknown>,
  orderId: string,
  orderNo: string,
): BeanOrderDeliveredNotifySource {
  const customer = order.bean_customers as { name?: string } | null;
  return {
    id: orderId,
    orderNo,
    recipientName: (order.recipient_name as string) || '',
    recipientAddress: (order.recipient_address as string) || '',
    recipientProvince: (order.recipient_province as string | null) ?? null,
    recipientPostalCode: (order.recipient_postal_code as string | null) ?? null,
    customerName: customer?.name ?? null,
  };
}

function scheduleBeanOrderDeliveredSideEffects(options: {
  orderId: string;
  orderNo: string;
  locale: string;
  previousStatus: string | null;
  nextStatus: string;
  manualDelivery: boolean;
  notifyInput?: BeanOrderDeliveredNotifyInput;
}): void {
  if (shouldNotifyBeanOrderDelivered(options.previousStatus, options.nextStatus)) {
    void import('@/lib/bean-orders/delivery-web-push')
      .then(async ({ notifyBeanOrderDelivered }) => {
        if (options.notifyInput) {
          await notifyBeanOrderDelivered(options.notifyInput);
          return;
        }
        const { maybeNotifyBeanOrderDelivered } = await import('@/lib/bean-orders/notify-delivered');
        await maybeNotifyBeanOrderDelivered({
          orderId: options.orderId,
          previousStatus: options.previousStatus,
          nextStatus: options.nextStatus,
        });
      })
      .catch((error) => {
        console.error('notifyBeanOrderDelivered (manual):', error);
      });
  }

  after(async () => {
    try {
      await recordDataChange({
        action: 'UPDATE',
        module: 'bean_orders',
        entityType: 'bean_order',
        entityId: options.orderId,
        entityLabel: options.orderNo,
        fieldChanges: [
          { field: 'tracking_status', old_value: options.previousStatus, new_value: options.nextStatus },
        ],
        metadata: { manualDelivery: options.manualDelivery },
      });
      revalidateBeanOrders(options.locale, options.orderId);
    } catch (error) {
      console.error('[confirmBeanOrderDelivered] Deferred side-effect error:', error);
    }
  });
}

export async function confirmBeanOrderDelivered(
  orderId: string,
  locale = 'th',
  options?: ConfirmBeanOrderDeliveredOptions,
): Promise<{ success: boolean; error?: string }> {
  const gate = await gateMutation();
  if (!gate.success) return gate;

  try {
    const supabase = getSupabaseAdmin();
    const [{ data: order, error: fetchError }, { data: shipment, error: shipmentError }, actor] =
      await Promise.all([
        supabase
          .from('bean_orders')
          .select(CONFIRM_DELIVERED_ORDER_SELECT)
          .eq('id', orderId)
          .maybeSingle(),
        supabase
          .from('bean_order_shipments')
          .select(CONFIRM_DELIVERED_SHIPMENT_SELECT)
          .eq('order_id', orderId)
          .maybeSingle(),
        resolveActorLabelFromSession(),
      ]);

    if (fetchError || !order) return { success: false, error: 'ไม่พบออเดอร์' };
    if (shipmentError) {
      console.error(
        'Supabase Error (confirmBeanOrderDelivered shipment):',
        shipmentError.message,
        shipmentError.details,
      );
      return failBeanOrderAction(shipmentError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const fulfillmentStatus = order.fulfillment_status as 'pending' | 'shipped';
    const paymentStatus = order.payment_status as 'unpaid' | 'paid';
    const cancelledAt = order.cancelled_at as string | null;
    const orderNo = order.order_no as string;
    const now = new Date().toISOString();
    const nextStatus = 'delivered';

    if (fulfillmentStatus === 'pending') {
      if (!options?.shipment) {
        return { success: false, error: 'ยังไม่ได้บันทึกการจัดส่ง' };
      }

      const parsed = shipOrderSchema.safeParse(options.shipment);
      if (!parsed.success) return { success: false, error: 'ข้อมูลจัดส่งไม่ถูกต้อง' };

      const inputTracking = parsed.data.trackingNumber?.trim() || '';
      const inputCarrier = parsed.data.carrierCode?.trim() || '';
      if (inputCarrier === 'other') {
        return { success: false, error: 'กรุณาระบุช่องทางจัดส่ง' };
      }
      if (!canEditShipment(cancelledAt)) {
        return { success: false, error: 'แก้ไขการจัดส่งไม่ได้ในสถานะนี้' };
      }

      const resolvedCarrierCode = inputCarrier ? resolveCarrierCode(inputCarrier) ?? inputCarrier : null;
      let history = appendStatusHistory((order.status_history as StatusHistoryEntry[]) ?? [], {
        by: actor,
        action: 'shipped',
        payment_status: paymentStatus,
        fulfillment_status: 'shipped',
      });
      history = appendStatusHistory(history, {
        by: actor,
        action: 'delivery_confirmed',
        payment_status: paymentStatus,
        fulfillment_status: 'shipped',
      });

      const [{ error: orderError }, { error: shipError }] = await Promise.all([
        supabase
          .from('bean_orders')
          .update({
            fulfillment_status: 'shipped',
            status_history: history,
            updated_at: now,
          })
          .eq('id', orderId),
        supabase.from('bean_order_shipments').upsert(
          {
            order_id: orderId,
            delivery_type: 'parcel',
            carrier_code: resolvedCarrierCode,
            tracking_number: inputTracking || null,
            tracking_status: nextStatus,
            tracking_raw: {
              source: 'manual',
              confirmed_at: now,
              confirmed_by: actor,
            },
            shipped_by: actor,
            shipped_at: now,
          },
          { onConflict: 'order_id' },
        ),
      ]);

      if (orderError) {
        console.error('Supabase Error (confirmBeanOrderDelivered):', orderError.message, orderError.details);
        return failBeanOrderAction(orderError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
      }
      if (shipError) {
        console.error(
          'Supabase Error (confirmBeanOrderDelivered shipment):',
          shipError.message,
          shipError.details,
        );
        return failBeanOrderAction(shipError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
      }

      scheduleBeanOrderDeliveredSideEffects({
        orderId,
        orderNo,
        locale,
        previousStatus: null,
        nextStatus,
        manualDelivery: true,
        notifyInput: buildBeanOrderDeliveredNotifyInput(
          beanOrderDeliveredNotifySourceFromRow(order, orderId, orderNo),
          inputTracking || null,
          resolvedCarrierCode,
          locale,
        ),
      });
      return { success: true };
    }

    if (!shipment) return { success: false, error: 'ยังไม่มีข้อมูลการจัดส่ง' };

    const trackingNumber = (shipment.tracking_number as string | null) ?? null;
    const previousStatus = (shipment.tracking_status as string | null) ?? null;
    const carrierCode = (shipment.carrier_code as string | null) ?? null;

    if (!canConfirmDelivered(fulfillmentStatus, previousStatus, cancelledAt)) {
      return { success: false, error: 'ยืนยันจัดส่งไม่ได้ในสถานะนี้' };
    }

    const history = appendStatusHistory((order.status_history as StatusHistoryEntry[]) ?? [], {
      by: actor,
      action: 'delivery_confirmed',
      payment_status: paymentStatus,
      fulfillment_status: 'shipped',
    });

    const [{ error: orderError }, { error: shipError }] = await Promise.all([
      supabase
        .from('bean_orders')
        .update({
          status_history: history,
          updated_at: now,
        })
        .eq('id', orderId),
      supabase
        .from('bean_order_shipments')
        .update({
          tracking_status: nextStatus,
          tracking_raw: {
            source: 'manual',
            confirmed_at: now,
            confirmed_by: actor,
          },
        })
        .eq('order_id', orderId),
    ]);

    if (orderError) {
      console.error('Supabase Error (confirmBeanOrderDelivered):', orderError.message, orderError.details);
      return failBeanOrderAction(orderError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }
    if (shipError) {
      console.error('Supabase Error (confirmBeanOrderDelivered shipment):', shipError.message, shipError.details);
      return failBeanOrderAction(shipError, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    scheduleBeanOrderDeliveredSideEffects({
      orderId,
      orderNo,
      locale,
      previousStatus,
      nextStatus,
      manualDelivery: true,
      notifyInput: buildBeanOrderDeliveredNotifyInput(
        beanOrderDeliveredNotifySourceFromRow(order, orderId, orderNo),
        trackingNumber,
        carrierCode,
        locale,
      ),
    });
    return { success: true };
  } catch (error) {
    return failBeanOrderAction(error, 'ยืนยันจัดส่งไม่สำเร็จ');
  }
}

export async function fetchInventoryItemsForBeanOrders(): Promise<{
  success: boolean;
  data?: { id: string; name: string }[];
  error?: string;
}> {
  const readError = await requireReadAccess();
  if (readError) return { success: false, error: readError };

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('inventory_items')
      .select('id, name')
      .in('name', [...BEAN_ORDER_INVENTORY_ITEM_NAMES])
      .order('sort_order', { ascending: true });

    if (error) {
      console.error('Supabase Error (fetchInventoryItemsForBeanOrders):', error.message, error.details);
      return failBeanOrderAction(error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    return {
      success: true,
      data: filterBeanOrderInventoryItems(
        (data ?? []).map((row) => ({ id: row.id as string, name: row.name as string })),
      ),
    };
  } catch (error) {
    return failBeanOrderAction(error, 'โหลดสินค้าไม่สำเร็จ');
  }
}

export async function fetchBeanOrderFormSuggestions(): Promise<{
  success: boolean;
  data?: BeanOrderFormSuggestions;
  error?: string;
}> {
  const readError = await requireReadAccess();
  if (readError) return { success: false, error: readError };

  try {
    const supabase = getSupabaseAdmin();
    const [ordersRes, addressesRes, linesRes] = await Promise.all([
      supabase
        .from('bean_orders')
        .select(
          'recipient_name, recipient_phone, recipient_address, recipient_province, recipient_postal_code, shipping_baht, discount_baht, notes',
        )
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('bean_customer_addresses')
        .select(
          'recipient_name, recipient_phone, address_line, province, postal_code, bean_customers(name, phone)',
        )
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('bean_order_lines')
        .select('inventory_item_id, weight_value, weight_unit, unit_price_per_kg')
        .order('created_at', { ascending: false })
        .limit(400),
    ]);

    if (ordersRes.error) {
      console.error('Supabase Error (fetchBeanOrderFormSuggestions orders):', ordersRes.error.message, ordersRes.error.details);
      return failBeanOrderAction(ordersRes.error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }
    if (addressesRes.error) {
      console.error('Supabase Error (fetchBeanOrderFormSuggestions addresses):', addressesRes.error.message, addressesRes.error.details);
      return failBeanOrderAction(addressesRes.error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }
    if (linesRes.error) {
      console.error('Supabase Error (fetchBeanOrderFormSuggestions lines):', linesRes.error.message, linesRes.error.details);
      return failBeanOrderAction(linesRes.error, 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่');
    }

    const recipientProfiles: ThaiPostalAddressValue[] = [];
    const shippingBahtValues: number[] = [];
    const discountBahtValues: number[] = [];
    const notes: string[] = [];
    const linePresets: BeanOrderLinePreset[] = [];

    for (const order of ordersRes.data ?? []) {
      if (order.recipient_name || order.recipient_phone || order.recipient_address) {
        recipientProfiles.push(
          parseThaiPostalAddressLine((order.recipient_address as string | null) ?? '', {
            name: (order.recipient_name as string | null) ?? '',
            phone: (order.recipient_phone as string | null) ?? '',
            province: (order.recipient_province as string | null) ?? undefined,
            postalCode: (order.recipient_postal_code as string | null) ?? undefined,
          }),
        );
      }
      shippingBahtValues.push(Number(order.shipping_baht) || 0);
      discountBahtValues.push(Number(order.discount_baht) || 0);
      if (typeof order.notes === 'string' && order.notes.trim()) notes.push(order.notes);
    }

    for (const row of addressesRes.data ?? []) {
      const customer = row.bean_customers as { name?: string; phone?: string | null } | null;
      recipientProfiles.push(
        parseThaiPostalAddressLine(row.address_line as string, {
          name: (row.recipient_name as string) || customer?.name || '',
          phone: (row.recipient_phone as string | null) ?? customer?.phone ?? '',
          province: (row.province as string | null) ?? undefined,
          postalCode: (row.postal_code as string | null) ?? undefined,
        }),
      );
    }

    for (const line of linesRes.data ?? []) {
      if (!line.inventory_item_id) continue;
      linePresets.push({
        inventoryItemId: line.inventory_item_id as string,
        weightValue: Number(line.weight_value) || 0,
        weightUnit: line.weight_unit as BeanOrderLinePreset['weightUnit'],
        unitPricePerKg: Number(line.unit_price_per_kg) || 0,
      });
    }

    return {
      success: true,
      data: mergeFormSuggestions({
        recipientProfiles,
        linePresets,
        shippingBahtValues,
        discountBahtValues,
        notes,
      }),
    };
  } catch (error) {
    return failBeanOrderAction(error, 'โหลดข้อมูลแนะนำไม่สำเร็จ');
  }
}

const aiCustomerSchema = z.object({
  name: z.string().default(''),
  phone: z.string().default(''),
  addressLine: z.string().default(''),
  province: z.string().optional(),
  postalCode: z.string().optional(),
  subdistrict: z.string().optional(),
  district: z.string().optional(),
});

const AI_CUSTOMER_PARSE_SYSTEM = `คุณคือผู้ช่วยแยกข้อมูลลูกค้าสำหรับฟอร์มสั่งซื้อเมล็ดกาแฟ
ให้อ่านข้อความอิสระ (เช่น จาก LINE หรือข้อความคัดลอกออเดอร์) แล้วแยกเป็น:
- name: ชื่อลูกค้าหรือผู้รับ
- phone: เบอร์โทรศัพท์ (ตัวเลขเท่านั้น ถ้าไม่มีให้เป็น "")
- addressLine: เฉพาะบ้านเลขที่ หมู่ ซอย ถนน ชื่อร้าน สถานที่พิเศษ ห้ามใส่ตำบล อำเภอ จังหวัด รหัสไปรษณีย์ซ้ำ
- subdistrict: ตำบล/แขวง (ถ้าแยกได้)
- district: อำเภอ/เขต (ถ้าแยกได้)
- province: จังหวัด (ถ้าแยกได้)
- postalCode: รหัสไปรษณีย์ 5 หลัก (ถ้าแยกได้)

ตอบเป็น JSON object เท่านั้น ไม่มี markdown หรือข้อความอื่น`;

async function parseCustomerWithAi(
  trimmed: string,
  rulesHint?: ParsedBeanOrderCustomer | null,
): Promise<ParsedBeanOrderCustomer> {
  const hintBlock = rulesHint
    ? `\n\nผลแยกเบื้องต้นจากระบบ (อาจผิด ใช้เป็น hint เท่านั้น):\n${JSON.stringify({
        name: rulesHint.name,
        phone: rulesHint.phone,
        addressLine: rulesHint.address.addressLine,
        subdistrict: rulesHint.address.subdistrict,
        district: rulesHint.address.district,
        province: rulesHint.address.province,
        postalCode: rulesHint.address.postalCode,
      })}`
    : '';

  const { generateText } = await import('ai');
  const { google } = await import('@ai-sdk/google');
  const { text: aiText } = await generateText({
    model: google('gemini-2.5-flash'),
    system: AI_CUSTOMER_PARSE_SYSTEM,
    prompt: `แยกข้อมูลลูกค้าจากข้อความนี้:\n${trimmed}${hintBlock}`,
  });

  const jsonMatch = aiText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('AI แยกข้อมูลลูกค้าไม่สำเร็จ');
  }

  const parsedJson = aiCustomerSchema.safeParse(JSON.parse(jsonMatch[0]));
  if (!parsedJson.success) {
    throw new Error('รูปแบบข้อมูลจาก AI ไม่ถูกต้อง');
  }

  const parsed = parsedJson.data;
  const addressLineForParsing = [
    parsed.addressLine,
    parsed.subdistrict,
    parsed.district,
    parsed.province,
    parsed.postalCode,
  ]
    .filter(Boolean)
    .join(' ');

  return buildParsedBeanOrderCustomer({
    name: parsed.name,
    phone: parsed.phone,
    addressLine: addressLineForParsing || parsed.addressLine,
    province: parsed.province,
    postalCode: parsed.postalCode,
    parseSource: 'ai',
    sourceText: trimmed,
  });
}

/**
 * แยกชื่อ / เบอร์ / ที่อยู่จากข้อความวาง (rule-based ก่อน แล้ว fallback Gemini)
 */
export async function parseBeanOrderCustomerFromText(text: string): Promise<{
  success: boolean;
  data?: ParsedBeanOrderCustomer;
  error?: string;
}> {
  const readError = await requireReadAccess();
  if (readError) return { success: false, error: readError };

  const trimmed = text.trim();
  if (!trimmed) return { success: false, error: 'ไม่พบข้อความในคลิปบอร์ด' };

  const rulesResult = parseBeanOrderCustomerText(trimmed);
  if (isBeanOrderCustomerParseUsable(rulesResult) && !addressNeedsAiRefine(rulesResult)) {
    return { success: true, data: rulesResult };
  }

  try {
    const data = await parseCustomerWithAi(
      trimmed,
      isBeanOrderCustomerParseUsable(rulesResult) ? rulesResult : null,
    );

    if (!isBeanOrderCustomerParseUsable(data)) {
      if (isBeanOrderCustomerParseUsable(rulesResult)) {
        return { success: true, data: rulesResult };
      }
      return { success: false, error: 'แยกชื่อและที่อยู่/เบอร์จากข้อความไม่ครบ' };
    }

    return { success: true, data };
  } catch (error) {
    return failBeanOrderAction(error, 'แยกข้อมูลด้วย AI ไม่สำเร็จ');
  }
}
