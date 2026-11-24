'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Banknote, Check, Clipboard, Coffee, Copy, Package, Plus, Trash2, Truck } from '@/lib/icons';
import {
  createBeanCustomer,
  createBeanOrder,
  confirmBeanOrderPayment,
  fetchBeanCustomerAddresses,
  parseBeanOrderCustomerFromText,
  revertBeanOrderPayment,
  saveBeanOrderShipmentPlan,
  searchBeanCustomers,
  shipBeanOrder,
  updateBeanOrder,
  uploadBeanOrderSlip,
  type BeanCustomerAddressRow,
  type BeanCustomerRow,
  type BeanOrderDetail,
} from '@/app/actions/bean-order-actions';
import {
  preloadAddressProfilePickerDialog,
  preloadClearCustomerConfirmDialog,
  preloadPasteCustomerDialog,
} from '@/lib/preload-bean-order-form-dialogs';
import { scheduleIdleWork } from '@/lib/schedule-idle-work';
import { useMobileBackOverlayStack } from '@/hooks/use-mobile-back-overlay-stack';
import { AutocompleteTextField } from '@/app/[locale]/bean-orders/_components/AutocompleteTextField';
import { BeanOrderSelect } from '@/app/[locale]/bean-orders/_components/BeanOrderSelect';
import { BeanOrderPaymentFields } from '@/app/[locale]/bean-orders/_components/BeanOrderPaymentFields';
import { BeanOrderShippingFields } from '@/app/[locale]/bean-orders/_components/BeanOrderShippingFields';
import { useBeanOrderCopyFeedback } from '@/app/[locale]/bean-orders/_components/use-bean-order-copy-feedback';
import {
  ThaiPostalAddressSection,
} from '@/app/[locale]/bean-orders/_components/ThaiPostalAddressSection';
import {
  emptyThaiPostalAddress,
  parseThaiPostalAddressLine,
  type ThaiPostalAddressValue,
} from '@/lib/bean-orders/address';
import {
  buildCreatedBeanOrderListRow,
  stashBeanOrderCreatedPatch,
} from '@/lib/bean-orders/created-list-snapshot';
import { invalidateBeanOrdersOverlayCache } from '@/lib/secretary/overlay-data-cache';
import { stashBeanOrderSlipPatch } from '@/lib/bean-orders/slip-list-snapshot';
import { navigateWithViewTransition } from '@/lib/view-transition';
import { PageTitle } from '@/components/ui/page-title';
import { mergeCustomerAddressProfiles } from '@/lib/bean-orders/customer-address-persist';
import { DEFAULT_SHOP_SENDER } from '@/lib/bean-orders/defaults';
import {
  formatBeanOrderCarrierChangeMessage,
  initialCarrierSelection,
} from '@/lib/bean-orders/carriers';
import {
  resolveBeanOrderTrackingNumberForSave,
  shouldMarkBeanOrderShipped,
  shouldPersistBeanOrderShipment,
  validateBeanOrderShipmentCarrier,
} from '@/lib/bean-orders/shipment-persist';
import {
  normalizeBeanOrderLinesForSave,
  resolveBeanOrderRecipientName,
} from '@/lib/bean-orders/order-input-normalize';
import {
  filterNumberSuggestions,
  filterStringSuggestions,
  formatLinePresetLabel,
  linePresetKey,
  linePresetsForInventoryItem,
  linePresetsForItem,
  profilesMatchingName,
  type BeanOrderFormSuggestions,
} from '@/lib/bean-orders/form-suggestions';
import type { ParsedBeanOrderCustomer } from '@/lib/bean-orders/parse-share-text';
import { computeOrderTotals } from '@/lib/bean-orders/pricing';
import {
  formatThaiPostalAddressLine,
  lookupThaiPostalAreas,
} from '@/lib/bean-orders/thai-postal-lookup';
import { isBeanOrderEditDataReady } from '@/lib/bean-orders/form-readiness';
import { hasBeanOrderUploadedSlip } from '@/lib/bean-orders/order-status';
import type { PaymentStatus, WeightUnit } from '@/lib/bean-orders/types';
import { READ_ONLY_DENY_MSG, useReadOnly } from '@/components/providers/AuthProvider';
import { resolveActionError } from '@/lib/user-facing-error';
import {
  BEAN_ORDER_CARD,
  BEAN_ORDER_BTN_DANGER_GHOST,
  BEAN_ORDER_BTN_DIALOG_CONFIRM,
  BEAN_ORDER_ACTION_BTN_CONFIRM,
  BEAN_ORDER_BTN_PASTEL_FULL,
  BEAN_ORDER_BTN_SM_DANGER,
  BEAN_ORDER_BTN_SM_OUTLINE,
  BEAN_ORDER_FORM_FULFILLMENT_GRID,
  BEAN_ORDER_FORM_FULFILLMENT_CARD,
  BEAN_ORDER_FORM_FULFILLMENT_CARD_BODY,
  BEAN_ORDER_FORM_FULFILLMENT_COLUMN,
  BEAN_ORDER_FORM_LINE_GRID,
  BEAN_ORDER_FORM_MAIN_GRID,
  BEAN_ORDER_FORM_PAGE,
  BEAN_ORDER_FORM_PANEL,
  BEAN_ORDER_FORM_SECTION,
  BEAN_ORDER_INPUT,
} from './_components/bean-order-layout';
import {
  BeanOrderBackLink,
  BeanOrderIconBadge,
  BeanOrderPageShell,
  BeanOrderStatusBanner,
  useBeanOrderMotion,
} from './_components/bean-order-ui-primitives';
import { LoadingIcon } from '@/components/ui/loading-icon';
import { TextConfirmDialog } from '@/components/ui/text-confirm-dialog';
import { cn } from '@/lib/utils';

const PasteCustomerDialog = dynamic(
  () =>
    import('@/app/[locale]/bean-orders/_components/PasteCustomerDialog').then((m) => ({
      default: m.PasteCustomerDialog,
    })),
  { ssr: false },
);
const ClearCustomerConfirmDialog = dynamic(
  () =>
    import('@/app/[locale]/bean-orders/_components/ClearCustomerConfirmDialog').then((m) => ({
      default: m.ClearCustomerConfirmDialog,
    })),
  { ssr: false },
);
const AddressProfilePickerDialog = dynamic(
  () =>
    import('@/app/[locale]/bean-orders/_components/AddressProfilePickerDialog').then((m) => ({
      default: m.AddressProfilePickerDialog,
    })),
  { ssr: false },
);

type InventoryItem = { id: string; name: string };

type LineDraft = {
  key: string;
  inventoryItemId: string;
  weightValue: string;
  weightUnit: WeightUnit;
  unitPricePerKg: string;
};

type Props = {
  inventoryItems: InventoryItem[];
  formSuggestions?: BeanOrderFormSuggestions;
  locale: string;
  mode?: 'create' | 'edit';
  orderId?: string;
  initialOrder?: BeanOrderDetail;
};

function orderToRecipient(order: BeanOrderDetail): ThaiPostalAddressValue {
  return parseThaiPostalAddressLine(order.recipientAddress, {
    name: order.recipientName,
    phone: order.recipientPhone ?? '',
    province: order.recipientProvince,
    postalCode: order.recipientPostalCode,
  });
}

function orderToLines(order: BeanOrderDetail): LineDraft[] {
  if (order.lines.length === 0) return [emptyLine()];
  return order.lines.map((line) => ({
    key: line.id,
    inventoryItemId: line.inventoryItemId ?? '',
    weightValue: String(line.weightValue),
    weightUnit: line.weightUnit,
    unitPricePerKg: String(line.unitPricePerKg),
  }));
}

function initialCustomer(order?: BeanOrderDetail): BeanCustomerRow | null {
  if (!order?.customerId || !order.customerName) return null;
  return {
    id: order.customerId,
    name: order.customerName,
    phone: order.recipientPhone,
    notes: null,
  };
}

const EMPTY_SUGGESTIONS: BeanOrderFormSuggestions = {
  recipientProfiles: [],
  linePresets: [],
  shippingBahtValues: [],
  discountBahtValues: [],
  notes: [],
};

function emptyLine(): LineDraft {
  return {
    key: crypto.randomUUID(),
    inventoryItemId: '',
    weightValue: '',
    weightUnit: 'kg',
    unitPricePerKg: '',
  };
}

function sanitizeNum(raw: string): string {
  return raw.replace(/[^0-9.]/g, '').replace(/^0+(?=\d)/, '');
}

function recipientFromSavedAddress(input: BeanCustomerAddressRow): ThaiPostalAddressValue {
  return parseThaiPostalAddressLine(input.addressLine, {
    name: input.recipientName,
    phone: input.recipientPhone ?? '',
    province: input.province,
    postalCode: input.postalCode,
  });
}

function validatePostalAddress(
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

export default function BeanOrderFormClient(props: Props) {
  const mode = props.mode ?? 'create';
  const editDataReady = isBeanOrderEditDataReady(
    mode,
    props.orderId,
    Boolean(props.initialOrder),
  );

  if (!editDataReady) {
    return (
      <div className={`${BEAN_ORDER_FORM_PAGE} mx-auto`} aria-busy="true">
        <p role="status" className="text-sm text-muted-foreground">
          กำลังโหลดข้อมูลออเดอร์...
        </p>
      </div>
    );
  }

  return <BeanOrderFormClientReady key={`${mode}:${props.orderId ?? 'new'}`} {...props} />;
}

function BeanOrderFormClientReady({
  inventoryItems,
  formSuggestions = EMPTY_SUGGESTIONS,
  locale,
  mode = 'create',
  orderId,
  initialOrder,
}: Props) {
  const router = useRouter();
  const saveConfirmDialogRef = useRef<HTMLDialogElement>(null);
  const isReadOnly = useReadOnly();
  const isEdit = mode === 'edit' && Boolean(orderId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [customerQuery, setCustomerQuery] = useState(
    () => initialOrder?.customerName ?? initialOrder?.recipientName ?? '',
  );
  const [customerResults, setCustomerResults] = useState<BeanCustomerRow[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<BeanCustomerRow | null>(
    () => initialCustomer(initialOrder),
  );
  const [customerAddressPicker, setCustomerAddressPicker] = useState<ThaiPostalAddressValue[] | null>(null);

  const [recipient, setRecipient] = useState<ThaiPostalAddressValue>(() => {
    if (!initialOrder) return emptyThaiPostalAddress();
    return { ...orderToRecipient(initialOrder), name: '' };
  });

  const [lines, setLines] = useState<LineDraft[]>(() =>
    initialOrder ? orderToLines(initialOrder) : [emptyLine()],
  );
  const [discountBaht, setDiscountBaht] = useState(
    () => (initialOrder ? String(initialOrder.discountBaht || '') : ''),
  );
  const [shippingBaht, setShippingBaht] = useState(
    () => (initialOrder ? String(initialOrder.shippingBaht || '') : ''),
  );
  const [notes, setNotes] = useState(() => initialOrder?.notes ?? '');
  const initialCarrier = initialCarrierSelection(initialOrder?.shipment?.carrierCode);
  const [carrierCode, setCarrierCode] = useState(initialCarrier.carrierCode);
  const [customCarrierLabel, setCustomCarrierLabel] = useState(initialCarrier.customCarrierLabel);
  const [trackingNumber, setTrackingNumber] = useState(
    () => initialOrder?.shipment?.trackingNumber ?? '',
  );
  const [paymentStatus] = useState<PaymentStatus>(
    () => initialOrder?.paymentStatus ?? 'unpaid',
  );
  const [pendingSlipFile, setPendingSlipFile] = useState<File | null>(null);
  const [confirmPaymentOnSave, setConfirmPaymentOnSave] = useState(false);
  const [revertPaymentOnSave, setRevertPaymentOnSave] = useState(false);
  const [showRevertPaymentConfirm, setShowRevertPaymentConfirm] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteLoading, setPasteLoading] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [pasteData, setPasteData] = useState<ParsedBeanOrderCustomer | null>(null);
  const customerCopy = useBeanOrderCopyFeedback();
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const beanOrderOverlayLayers = useMemo(
    () => [
      {
        active: pasteOpen,
        dismiss: () => {
          setPasteOpen(false);
          setPasteError(null);
          setPasteData(null);
        },
      },
      {
        active: clearConfirmOpen,
        dismiss: () => setClearConfirmOpen(false),
      },
      {
        active: customerAddressPicker !== null,
        dismiss: () => setCustomerAddressPicker(null),
      },
    ],
    [pasteOpen, clearConfirmOpen, customerAddressPicker],
  );

  useMobileBackOverlayStack('bean-orders-overlay', beanOrderOverlayLayers);

  const pendingSlipPreview = useMemo(() => {
    if (!pendingSlipFile) return null;
    return URL.createObjectURL(pendingSlipFile);
  }, [pendingSlipFile]);

  useEffect(() => {
    if (!pendingSlipPreview) return;
    return () => URL.revokeObjectURL(pendingSlipPreview);
  }, [pendingSlipPreview]);

  useEffect(() => {
    return scheduleIdleWork(() => {
      preloadPasteCustomerDialog();
      preloadClearCustomerConfirmDialog();
      preloadAddressProfilePickerDialog();
    }, { timeout: 2500 });
  }, []);

  const customerNameSuggestions = useMemo(() => {
    const fromCustomers = customerResults.map((customer) => customer.name);
    const fromProfiles = formSuggestions.recipientProfiles
      .map((profile) => profile.name.trim())
      .filter((name) => name.toLowerCase().includes(customerQuery.trim().toLowerCase()));
    return filterStringSuggestions([...fromCustomers, ...fromProfiles], customerQuery);
  }, [customerQuery, customerResults, formSuggestions.recipientProfiles]);

  const totals = useMemo(() => {
    const parsedLines = lines
      .filter((l) => l.inventoryItemId)
      .map((l) => ({
        inventoryItemId: l.inventoryItemId,
        weightValue: Number(l.weightValue) || 0,
        weightUnit: l.weightUnit,
        unitPricePerKg: Number(l.unitPricePerKg) || 0,
      }));
    return computeOrderTotals(
      parsedLines,
      Number(discountBaht) || 0,
      Number(shippingBaht) || 0,
    );
  }, [lines, discountBaht, shippingBaht]);

  async function handleCustomerSearch(q: string) {
    setCustomerQuery(q);
    setSelectedCustomer(null);
    setCustomerAddressPicker(null);
    if (!q.trim()) {
      setCustomerResults([]);
      return;
    }
    const result = await searchBeanCustomers(q);
    if (result.success) setCustomerResults(result.data ?? []);
  }

  async function resolveCustomerByName(name: string): Promise<BeanCustomerRow | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;

    const local = customerResults.find((row) => row.name.trim() === trimmed);
    if (local) return local;

    const result = await searchBeanCustomers(trimmed);
    if (!result.success || !result.data?.length) return null;

    return (
      result.data.find((row) => row.name.trim() === trimmed) ??
      result.data.find((row) => row.name.trim().toLowerCase() === trimmed.toLowerCase()) ??
      null
    );
  }

  function applyRecipientFromProfiles(customer: BeanCustomerRow, profiles: ThaiPostalAddressValue[]) {
    const merged = mergeCustomerAddressProfiles(
      profiles,
      profilesMatchingName(formSuggestions.recipientProfiles, customer.name),
    );

    if (merged.length === 0) {
      setRecipient((prev) => ({
        ...prev,
        phone: customer.phone ?? prev.phone,
      }));
      return;
    }

    if (merged.length === 1) {
      setRecipient({
        ...merged[0]!,
        name: '',
      });
      return;
    }

    setCustomerAddressPicker(
      merged.map((profile) => ({
        ...profile,
        name: customer.name,
      })),
    );
  }

  async function handleSelectCustomer(customer: BeanCustomerRow) {
    setSelectedCustomer(customer);
    setCustomerQuery(customer.name);
    setCustomerResults([]);
    setCustomerAddressPicker(null);

    const addr = await fetchBeanCustomerAddresses(customer.id);
    const savedProfiles =
      addr.success && addr.data?.length
        ? addr.data.map((row) => ({
            ...recipientFromSavedAddress(row),
            name: customer.name,
          }))
        : [];

    applyRecipientFromProfiles(customer, savedProfiles);
  }

  async function handleCustomerNameSelect(name: string) {
    setCustomerQuery(name);
    const customer = await resolveCustomerByName(name);
    if (customer) {
      await handleSelectCustomer(customer);
      return;
    }

    const profileMatches = profilesMatchingName(formSuggestions.recipientProfiles, name);
    if (profileMatches.length === 1) {
      setRecipient({ ...profileMatches[0]!, name: '' });
      return;
    }
    if (profileMatches.length > 1) {
      setCustomerAddressPicker(profileMatches.map((profile) => ({ ...profile, name })));
    }
  }

  async function handleCreateCustomer() {
    if (!customerQuery.trim()) return;

    const formattedAddress = formatThaiPostalAddressLine({
      addressLine: recipient.addressLine,
      subdistrict: recipient.subdistrict,
      district: recipient.district,
      province: recipient.province,
      postalCode: recipient.postalCode,
    });

    const result = await createBeanCustomer({
      name: customerQuery.trim(),
      phone: recipient.phone || undefined,
      address: formattedAddress.trim()
        ? {
            recipientName: recipient.name.trim() || customerQuery.trim(),
            recipientPhone: recipient.phone || undefined,
            recipientAddress: formattedAddress,
            recipientProvince: recipient.province || undefined,
            recipientPostalCode: recipient.postalCode || undefined,
          }
        : undefined,
    });

    if (result.success && result.data) {
      setSelectedCustomer(result.data);
      setCustomerResults([]);
      setRecipient((prev) => ({
        ...prev,
        phone: result.data!.phone ?? prev.phone,
      }));
    }
  }

  function applyLinePreset(
    index: number,
    preset: BeanOrderFormSuggestions['linePresets'][number],
  ) {
    setLines((prev) =>
      prev.map((line, i) =>
        i === index
          ? {
              ...line,
              inventoryItemId: preset.inventoryItemId,
              weightValue: String(preset.weightValue),
              weightUnit: preset.weightUnit,
              unitPricePerKg: String(preset.unitPricePerKg),
            }
          : line,
      ),
    );
  }

  function handleRecipientChange(value: ThaiPostalAddressValue) {
    setRecipient({ ...value, name: '' });
    if (value.name && value.name !== customerQuery) {
      setCustomerQuery(value.name);
      setSelectedCustomer(null);
    }
  }

  function closePasteDialog() {
    setPasteOpen(false);
    setPasteLoading(false);
    setPasteError(null);
    setPasteData(null);
  }

  async function handlePasteCustomer() {
    if (isReadOnly) {
      setError(READ_ONLY_DENY_MSG);
      return;
    }

    setPasteOpen(true);
    setPasteLoading(true);
    setPasteError(null);
    setPasteData(null);

    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setPasteLoading(false);
        setPasteError('ไม่พบข้อความในคลิปบอร์ด');
        return;
      }

      const result = await parseBeanOrderCustomerFromText(text);
      setPasteLoading(false);
      if (!result.success || !result.data) {
        setPasteError(resolveActionError(result.error, 'แยกข้อมูลลูกค้าไม่สำเร็จ'));
        return;
      }
      setPasteData(result.data);
    } catch {
      setPasteLoading(false);
      setPasteError('ไม่สามารถอ่านคลิปบอร์ดได้');
    }
  }

  async function handleCopyCustomer() {
    const name = customerQuery.trim() || selectedCustomer?.name.trim() || recipient.name.trim();
    const address = formatThaiPostalAddressLine({
      addressLine: recipient.addressLine,
      subdistrict: recipient.subdistrict,
      district: recipient.district,
      province: recipient.province,
      postalCode: recipient.postalCode,
    });
    const text = [
      `ลูกค้า: ${name}`,
      `เบอร์: ${recipient.phone.trim()}`,
      `ที่อยู่จัดส่ง: ${address}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      customerCopy.showCopied();
    } catch {
      customerCopy.showError();
    }
  }

  function applyPastedCustomer() {
    if (!pasteData) return;
    setCustomerQuery(pasteData.name);
    setSelectedCustomer(null);
    setCustomerResults([]);
    setCustomerAddressPicker(null);
    setRecipient({
      ...pasteData.address,
      name: '',
      phone: pasteData.phone,
    });
    closePasteDialog();
  }

  function handleClearCustomer() {
    if (isReadOnly) {
      setError(READ_ONLY_DENY_MSG);
      return;
    }
    setCustomerQuery('');
    setCustomerResults([]);
    setSelectedCustomer(null);
    setCustomerAddressPicker(null);
    setRecipient(emptyThaiPostalAddress());
    closePasteDialog();
    setClearConfirmOpen(false);
  }

  function openClearCustomerConfirm() {
    if (isReadOnly) {
      setError(READ_ONLY_DENY_MSG);
      return;
    }
    setClearConfirmOpen(true);
  }

  function closeClearCustomerConfirm() {
    setClearConfirmOpen(false);
  }

  function shouldPersistShipment(): boolean {
    return shouldPersistBeanOrderShipment({
      carrierCode,
      customCarrierLabel,
      trackingNumber,
      isEdit,
      hasInitialShipment: Boolean(initialOrder?.shipment),
    });
  }

  function handleRequestRevertPayment() {
    if (isReadOnly) {
      setError(READ_ONLY_DENY_MSG);
      return;
    }
    setShowRevertPaymentConfirm(true);
  }

  function confirmRevertPaymentOnSave() {
    setShowRevertPaymentConfirm(false);
    setRevertPaymentOnSave(true);
    setConfirmPaymentOnSave(false);
  }

  function handleSelectSlipFile(file: File | null) {
    setPendingSlipFile(file);
    setRevertPaymentOnSave(false);
  }

  async function persistPayment(
    targetOrderId: string,
  ): Promise<{ error?: string }> {
    if (revertPaymentOnSave) {
      const result = await revertBeanOrderPayment(targetOrderId, locale);
      if (!result.success) {
        return { error: resolveActionError(result.error, 'เปลี่ยนสถานะไม่สำเร็จ') };
      }
      return {};
    }

    if (pendingSlipFile) {
      const fd = new FormData();
      fd.set('slip', pendingSlipFile);
      const uploadResult = await uploadBeanOrderSlip(targetOrderId, fd, locale);
      if (!uploadResult.success) {
        return { error: resolveActionError(uploadResult.error, 'อัปโหลดสลิปไม่สำเร็จ') };
      }
    }

    if (confirmPaymentOnSave) {
      const hasSlip = hasBeanOrderUploadedSlip({
        slipUploadedAt: initialOrder?.slipUploadedAt,
        pendingSlipFile,
      });
      if (hasSlip) {
        return { error: 'อัปโหลดสลิปแล้ว ไม่สามารถยืนยันชำระจากปุ่มนี้ได้' };
      }
      const result = await confirmBeanOrderPayment(targetOrderId, locale);
      if (!result.success) {
        return { error: resolveActionError(result.error, 'ยืนยันชำระไม่สำเร็จ') };
      }
    }

    return {};
  }

  function shouldPersistPayment(): boolean {
    return Boolean(pendingSlipFile || confirmPaymentOnSave || revertPaymentOnSave);
  }

  async function persistShipment(
    targetOrderId: string,
    resolvedCarrierCode: string,
  ): Promise<{ error?: string }> {
    const resolvedTrackingNumber = resolveBeanOrderTrackingNumberForSave({
      trackingNumber,
      previousTrackingNumber: initialOrder?.shipment?.trackingNumber,
      fulfillmentStatus: initialOrder?.fulfillmentStatus ?? 'pending',
    });
    const markShipped = shouldMarkBeanOrderShipped({
      trackingNumber,
      fulfillmentStatus: initialOrder?.fulfillmentStatus ?? 'pending',
    });

    if (markShipped) {
      const shipResult = await shipBeanOrder(
        targetOrderId,
        {
          carrierCode: resolvedCarrierCode,
          trackingNumber: resolvedTrackingNumber,
        },
        locale,
      );
      if (!shipResult.success) {
        return { error: resolveActionError(shipResult.error, 'บันทึกการจัดส่งไม่สำเร็จ') };
      }
      return {};
    }

    const planResult = await saveBeanOrderShipmentPlan(
      targetOrderId,
      { carrierCode: resolvedCarrierCode },
      locale,
    );
    if (!planResult.success) {
      return { error: resolveActionError(planResult.error, 'บันทึกช่องทางจัดส่งไม่สำเร็จ') };
    }
    return {};
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isBeanOrderEditDataReady(mode, orderId, Boolean(initialOrder))) {
      setError('กำลังโหลดข้อมูลออเดอร์ กรุณารอสักครู่');
      return;
    }
    if (isReadOnly) {
      setError(READ_ONLY_DENY_MSG);
      return;
    }
    saveConfirmDialogRef.current?.showModal();
  }

  async function handleConfirmSave() {
    saveConfirmDialogRef.current?.close();
    if (!isBeanOrderEditDataReady(mode, orderId, Boolean(initialOrder))) {
      setError('กำลังโหลดข้อมูลออเดอร์ กรุณารอสักครู่');
      return;
    }
    setSaving(true);
    setError(null);

    const recipientError = validatePostalAddress('ลูกค้า', recipient);
    if (recipientError) {
      setSaving(false);
      setError(recipientError);
      return;
    }

    const parsedLines = normalizeBeanOrderLinesForSave(
      lines.map((l) => ({
        inventoryItemId: l.inventoryItemId,
        weightValue: l.weightValue ? Number(l.weightValue) : 0,
        weightUnit: l.weightUnit,
        unitPricePerKg: l.unitPricePerKg ? Number(l.unitPricePerKg) : 0,
      })),
    );

    if (parsedLines.length === 0) {
      setSaving(false);
      setError('เลือกสินค้าอย่างน้อย 1 รายการ');
      return;
    }

    let resolvedShipmentCarrierCode: string | undefined;
    if (shouldPersistShipment()) {
      const carrierValidation = validateBeanOrderShipmentCarrier({
        carrierCode,
        customCarrierLabel,
      });
      if (!carrierValidation.ok) {
        setSaving(false);
        setError(carrierValidation.error);
        return;
      }
      resolvedShipmentCarrierCode = carrierValidation.resolvedCarrierCode;
    }

    const payload = {
      customerId: selectedCustomer?.id ?? initialOrder?.customerId ?? null,
      senderName: initialOrder?.senderName || DEFAULT_SHOP_SENDER.name,
      senderPhone: initialOrder?.senderPhone ?? '',
      senderAddress: initialOrder?.senderAddress ?? '',
      recipientName: resolveBeanOrderRecipientName(recipient.name, customerQuery),
      recipientPhone: recipient.phone,
      recipientAddress: formatThaiPostalAddressLine({
        addressLine: recipient.addressLine,
        subdistrict: recipient.subdistrict,
        district: recipient.district,
        province: recipient.province,
        postalCode: recipient.postalCode,
      }),
      recipientProvince: recipient.province || undefined,
      recipientPostalCode: recipient.postalCode || undefined,
      discountBaht: Number(discountBaht) || 0,
      shippingBaht: Number(shippingBaht) || 0,
      notes,
      lines: parsedLines,
    };

    let targetOrderId: string | undefined;
    let createdMeta: { id: string; orderNo: string; createdAt: string } | null = null;

    if (isEdit && orderId) {
      const updated = await updateBeanOrder(orderId, payload, locale);
      if (!updated.success) {
        setSaving(false);
        setError(resolveActionError(updated.error, 'แก้ไขออเดอร์ไม่สำเร็จ'));
        return;
      }
      targetOrderId = orderId;
    } else {
      const result = await createBeanOrder(payload, locale);
      if (!result.success) {
        setSaving(false);
        setError(resolveActionError(result.error, 'สร้างออเดอร์ไม่สำเร็จ'));
        return;
      }
      if ('orderId' in result && result.orderId) {
        targetOrderId = result.orderId;
        createdMeta = {
          id: result.orderId,
          orderNo: result.orderNo || result.orderId,
          createdAt: result.createdAt || new Date().toISOString(),
        };
      }
    }

    const goToCreatedList = (
      status: {
        paymentStatus: 'unpaid' | 'paid';
        slipUploadedAt: string | null;
        fulfillmentStatus: 'pending' | 'shipped';
        carrierCode: string | null;
        trackingNumber: string | null;
      },
      flashMessage?: string,
    ) => {
      if (createdMeta) {
        const namesById = new Map(inventoryItems.map((item) => [item.id, item.name]));
        stashBeanOrderCreatedPatch(
          buildCreatedBeanOrderListRow({
            id: createdMeta.id,
            orderNo: createdMeta.orderNo,
            createdAt: createdMeta.createdAt,
            customerName: selectedCustomer?.name ?? (customerQuery.trim() || null),
            recipientName: resolveBeanOrderRecipientName(recipient.name, customerQuery),
            recipientPhone: recipient.phone || null,
            recipientAddress: formatThaiPostalAddressLine({
              addressLine: recipient.addressLine,
              subdistrict: recipient.subdistrict,
              district: recipient.district,
              province: recipient.province,
              postalCode: recipient.postalCode,
            }),
            recipientProvince: recipient.province || null,
            recipientPostalCode: recipient.postalCode || null,
            discountBaht: Number(discountBaht) || 0,
            shippingBaht: Number(shippingBaht) || 0,
            notes: notes || null,
            lines: parsedLines.map((line) => ({
              itemName: namesById.get(line.inventoryItemId) ?? 'สินค้า',
              weightValue: line.weightValue,
              weightUnit: line.weightUnit,
              unitPricePerKg: line.unitPricePerKg,
            })),
            paymentStatus: status.paymentStatus,
            slipUploadedAt: status.slipUploadedAt,
            fulfillmentStatus: status.fulfillmentStatus,
            carrierCode: status.carrierCode,
            trackingNumber: status.trackingNumber,
          }),
        );
        invalidateBeanOrdersOverlayCache();
      }
      if (flashMessage) {
        sessionStorage.setItem('bb-bean-order-flash', flashMessage);
      }
      navigateWithViewTransition(router.push, `/${locale}/bean-orders`);
    };

    let shipmentFlashMessage: string | undefined;
    let createdPaymentStatus: 'unpaid' | 'paid' = 'unpaid';
    let createdSlipUploadedAt: string | null = null;
    if (targetOrderId) {
      if (shouldPersistPayment()) {
        const paymentResult = await persistPayment(targetOrderId);
        if (paymentResult.error) {
          setSaving(false);
          setError(
            `${resolveActionError(paymentResult.error, 'บันทึกการชำระไม่สำเร็จ')} ออเดอร์ถูกบันทึกแล้ว`,
          );
          if (createdMeta) {
            goToCreatedList({
              paymentStatus: 'unpaid',
              slipUploadedAt: null,
              fulfillmentStatus: 'pending',
              carrierCode: null,
              trackingNumber: null,
            });
          } else {
            navigateWithViewTransition(router.push, `/${locale}/bean-orders`);
          }
          return;
        }
        if (createdMeta) {
          if (confirmPaymentOnSave && !revertPaymentOnSave) createdPaymentStatus = 'paid';
          if (pendingSlipFile) createdSlipUploadedAt = createdMeta.createdAt;
        }
      }

      if (resolvedShipmentCarrierCode) {
        const previousCarrierCode = initialOrder?.shipment?.carrierCode ?? null;
        const shipmentResult = await persistShipment(
          targetOrderId,
          resolvedShipmentCarrierCode,
        );
        if (shipmentResult.error) {
          setSaving(false);
          setError(
            `${resolveActionError(shipmentResult.error, 'บันทึกการจัดส่งไม่สำเร็จ')} ออเดอร์ถูกบันทึกแล้ว`,
          );
          if (createdMeta) {
            goToCreatedList({
              paymentStatus: createdPaymentStatus,
              slipUploadedAt: createdSlipUploadedAt,
              fulfillmentStatus: 'pending',
              carrierCode: null,
              trackingNumber: null,
            });
          } else {
            navigateWithViewTransition(router.push, `/${locale}/bean-orders`);
          }
          return;
        }
        shipmentFlashMessage = formatBeanOrderCarrierChangeMessage(
          previousCarrierCode,
          resolvedShipmentCarrierCode,
        );
      }
    }

    setSaving(false);
    if (isEdit && orderId) {
      if (pendingSlipFile) {
        stashBeanOrderSlipPatch(orderId, new Date().toISOString());
        invalidateBeanOrdersOverlayCache();
      }
      if (shipmentFlashMessage) {
        sessionStorage.setItem('bb-bean-order-flash', shipmentFlashMessage);
        navigateWithViewTransition(router.push, `/${locale}/bean-orders/${orderId}`);
      } else {
        navigateWithViewTransition(router.push, `/${locale}/bean-orders`);
      }
      return;
    }
    if (createdMeta) {
      const markShipped = shouldMarkBeanOrderShipped({
        trackingNumber,
        fulfillmentStatus: 'pending',
      });
      const savedTrackingNumber = resolvedShipmentCarrierCode
        ? resolveBeanOrderTrackingNumberForSave({
            trackingNumber,
            fulfillmentStatus: 'pending',
          })
        : '';
      goToCreatedList(
        {
          paymentStatus: createdPaymentStatus,
          slipUploadedAt: createdSlipUploadedAt,
          fulfillmentStatus: markShipped && resolvedShipmentCarrierCode ? 'shipped' : 'pending',
          carrierCode: resolvedShipmentCarrierCode ?? null,
          trackingNumber: savedTrackingNumber || null,
        },
        'สร้างออเดอร์สำเร็จ',
      );
    }
  }

  const inputClass = BEAN_ORDER_INPUT;
  const { heading } = useBeanOrderMotion();

  return (
    <BeanOrderPageShell>
    <form onSubmit={handleSubmit} className={BEAN_ORDER_FORM_PAGE}>
      <BeanOrderBackLink
        href={isEdit && orderId ? `/${locale}/bean-orders/${orderId}` : `/${locale}/bean-orders`}
        label={isEdit ? 'กลับรายละเอียด' : 'กลับรายการ'}
      />
      <motion.h1
        className="text-2xl font-normal mb-6"
        initial={heading.initial}
        animate={heading.animate}
        transition={heading.transition}
      >
        {isEdit ? `แก้ไขออเดอร์ ${initialOrder?.orderNo ?? ''}` : 'สร้างออเดอร์เมล็ดกาแฟ'}
      </motion.h1>

      {error ? <BeanOrderStatusBanner message={error} variant="error" className="mb-4" /> : null}

      <div className={BEAN_ORDER_FORM_SECTION}>
        <PageTitle as="h2" className="text-sm font-normal text-muted-foreground">
          ออเดอร์เมล็ดกาแฟ
        </PageTitle>
        <div className={BEAN_ORDER_FORM_MAIN_GRID}>
      <section className={cn(BEAN_ORDER_CARD, BEAN_ORDER_FORM_PANEL, 'space-y-3')}>
        <div className="space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-normal text-muted-foreground">
            <BeanOrderIconBadge tone="coffee" size="sm">
              <Coffee className="h-3.5 w-3.5" aria-hidden />
            </BeanOrderIconBadge>
            ลูกค้า
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePasteCustomer()}
              onPointerEnter={preloadPasteCustomerDialog}
              onFocus={preloadPasteCustomerDialog}
              disabled={isReadOnly || pasteLoading}
              className={BEAN_ORDER_BTN_SM_OUTLINE}
              aria-label="วาง"
            >
              <Clipboard className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>วาง</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyCustomer()}
              disabled={isReadOnly}
              className={BEAN_ORDER_BTN_SM_OUTLINE}
              aria-label="คัดลอกข้อมูลลูกค้า"
            >
              <span className="relative inline-grid h-3.5 w-3.5 shrink-0 place-items-center" aria-hidden>
                <Copy
                  className={`absolute h-3.5 w-3.5 transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none ${customerCopy.status === 'copied' ? 'scale-75 opacity-0' : 'scale-100 opacity-100'}`}
                />
                <Check
                  className={`absolute h-3.5 w-3.5 text-emerald-600 transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none ${customerCopy.status === 'copied' ? 'scale-100 opacity-100' : 'scale-75 opacity-0'}`}
                />
              </span>
              <span>คัดลอก</span>
              <span className="sr-only" aria-live="polite">
                {customerCopy.status === 'copied' ? 'คัดลอกแล้ว' : customerCopy.status === 'error' ? 'คัดลอกไม่สำเร็จ' : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={openClearCustomerConfirm}
              onPointerEnter={preloadClearCustomerConfirmDialog}
              onFocus={preloadClearCustomerConfirmDialog}
              disabled={isReadOnly}
              className={BEAN_ORDER_BTN_SM_DANGER}
              aria-label="ล้างข้อมูลลูกค้า"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>ล้างข้อมูล</span>
            </button>
          </div>
        </div>
        <AutocompleteTextField
          value={customerQuery}
          onChange={(q) => void handleCustomerSearch(q)}
          onSelect={handleCustomerNameSelect}
          suggestions={customerNameSuggestions}
          inputClass={inputClass}
          placeholder="ชื่อลูกค้า (ไม่บังคับที่อยู่)"
          onFocus={preloadAddressProfilePickerDialog}
        />
        {!selectedCustomer && customerQuery.trim() && (
          <button
            type="button"
            onClick={() => void handleCreateCustomer()}
            disabled={isReadOnly}
            className={BEAN_ORDER_BTN_PASTEL_FULL}
          >
            <Plus className="h-4 w-4" aria-hidden />
            สร้างลูกค้าใหม่ &quot;{customerQuery.trim()}&quot;
          </button>
        )}
        {customerAddressPicker && (
          <AddressProfilePickerDialog
            open
            title="เลือกที่อยู่ของลูกค้า"
            profiles={customerAddressPicker}
            onSelect={(profile) => {
              handleRecipientChange(profile);
              setCustomerQuery(profile.name);
              setCustomerAddressPicker(null);
            }}
            onCancel={() => setCustomerAddressPicker(null)}
          />
        )}

        <ThaiPostalAddressSection
          title=""
          embedded
          hideNameField
          value={recipient}
          onChange={handleRecipientChange}
          profiles={formSuggestions.recipientProfiles}
          inputClass={inputClass}
        />
      </section>

      <section className={cn(BEAN_ORDER_CARD, BEAN_ORDER_FORM_PANEL)}>
        <h2 className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
          <BeanOrderIconBadge tone="coffee" size="sm">
            <Package className="h-3.5 w-3.5" aria-hidden />
          </BeanOrderIconBadge>
          รายการสินค้า
        </h2>
        <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex-1 space-y-3">
        {lines.map((line, index) => {
          const weightSuggestions = linePresetsForItem(
            formSuggestions.linePresets,
            line.inventoryItemId,
            line.weightValue,
          ).map((preset) => String(preset.weightValue));
          const priceSuggestions = linePresetsForItem(
            formSuggestions.linePresets,
            line.inventoryItemId,
            line.unitPricePerKg,
          ).map((preset) => String(preset.unitPricePerKg));
          const linePresetOptions = linePresetsForInventoryItem(
            formSuggestions.linePresets,
            line.inventoryItemId,
          );

          return (
            <div
              key={line.key}
              className={BEAN_ORDER_FORM_LINE_GRID}
            >
              <BeanOrderSelect
                value={line.inventoryItemId}
                onChange={(e) =>
                  setLines((prev) => prev.map((l, i) => (i === index ? { ...l, inventoryItemId: e.target.value } : l)))
                }
              >
                <option value="">เลือกสินค้า</option>
                {inventoryItems.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </BeanOrderSelect>
              <div className="flex min-w-0 gap-2">
                <AutocompleteTextField
                  value={line.weightValue}
                  onChange={(weightValue) =>
                    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, weightValue: sanitizeNum(weightValue) } : l)))
                  }
                  suggestions={filterStringSuggestions(weightSuggestions, line.weightValue)}
                  inputClass={cn(inputClass, 'min-w-0 flex-1')}
                  placeholder="น้ำหนัก"
                  inputMode="decimal"
                />
                <BeanOrderSelect
                  className="w-[4.25rem] shrink-0 px-2 pr-8 text-center"
                  value={line.weightUnit}
                  onChange={(e) =>
                    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, weightUnit: e.target.value as WeightUnit } : l)))
                  }
                >
                  <option value="g">ก.</option>
                  <option value="kg">กก.</option>
                </BeanOrderSelect>
              </div>
              <AutocompleteTextField
                value={line.unitPricePerKg}
                onChange={(unitPricePerKg) =>
                  setLines((prev) => prev.map((l, i) => (i === index ? { ...l, unitPricePerKg: sanitizeNum(unitPricePerKg) } : l)))
                }
                suggestions={filterStringSuggestions(priceSuggestions, line.unitPricePerKg)}
                inputClass={cn(inputClass, 'min-w-0')}
                placeholder="ราคา/หน่วย"
                inputMode="decimal"
              />
              {linePresetOptions.length > 0 && (
                <div className="sm:col-span-4">
                  <BeanOrderSelect
                    value=""
                    onChange={(e) => {
                      const selectedKey = e.target.value;
                      if (!selectedKey) return;
                      const preset = linePresetOptions.find((p) => linePresetKey(p) === selectedKey);
                      if (preset) applyLinePreset(index, preset);
                    }}
                    aria-label="รายการเดิมที่เคยสั่ง"
                  >
                    <option value="">รายการเดิมที่เคยสั่ง</option>
                    {linePresetOptions.map((preset) => (
                      <option key={linePresetKey(preset)} value={linePresetKey(preset)}>
                        {formatLinePresetLabel(preset)}
                      </option>
                    ))}
                  </BeanOrderSelect>
                </div>
              )}
              {lines.length > 1 && (
                <button
                  type="button"
                  onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                  className={BEAN_ORDER_BTN_DANGER_GHOST}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                  <span className="sm:sr-only">ลบ</span>
                </button>
              )}
            </div>
          );
        })}
        </div>
        <div className="mt-3 flex shrink-0 justify-end">
          <button
            type="button"
            onClick={() => setLines((prev) => [...prev, emptyLine()])}
            className={BEAN_ORDER_BTN_SM_OUTLINE}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            เพิ่มรายการ
          </button>
        </div>
        </div>
      </section>

      <section className={cn(BEAN_ORDER_CARD, BEAN_ORDER_FORM_PANEL, 'space-y-3')}>
        <h2 className="text-xs text-muted-foreground">สรุปยอด</h2>
        <div className="flex min-h-0 flex-1 flex-col space-y-3">
          <AutocompleteTextField
            value={shippingBaht}
            onChange={setShippingBaht}
            suggestions={filterNumberSuggestions(formSuggestions.shippingBahtValues, shippingBaht)}
            inputClass={inputClass}
            placeholder="ค่าส่ง (บาท)"
            inputMode="decimal"
          />
          <AutocompleteTextField
            value={discountBaht}
            onChange={setDiscountBaht}
            suggestions={filterNumberSuggestions(formSuggestions.discountBahtValues, discountBaht)}
            inputClass={inputClass}
            placeholder="ส่วนลด (บาท)"
            inputMode="decimal"
          />
          <AutocompleteTextField
            value={notes}
            onChange={setNotes}
            suggestions={filterStringSuggestions(formSuggestions.notes, notes)}
            inputClass={inputClass}
            placeholder="หมายเหตุ"
            multiline
          />
          <div className="mt-auto space-y-2 rounded-xl border border-border bg-muted/20 px-3 py-2.5 text-sm">
            <p className="text-muted-foreground">
              รวมสินค้า{' '}
              <span className="tabular-nums text-foreground">{totals.subtotalBaht.toLocaleString('th-TH')}</span>
            </p>
            <p className="text-base text-foreground">
              ยอดรวม <span className="tabular-nums">{totals.totalBaht.toLocaleString('th-TH')}</span>
            </p>
          </div>
        </div>
      </section>
        </div>
      </div>

      <div className={BEAN_ORDER_FORM_FULFILLMENT_GRID}>
        <div className={BEAN_ORDER_FORM_FULFILLMENT_COLUMN}>
          <h2 className="text-sm font-normal text-muted-foreground flex items-center gap-2">
            <BeanOrderIconBadge tone="payment" size="sm">
              <Banknote className="h-3.5 w-3.5" aria-hidden />
            </BeanOrderIconBadge>
            ข้อมูลการชำระเงิน
          </h2>
          <section className={cn(BEAN_ORDER_CARD, BEAN_ORDER_FORM_FULFILLMENT_CARD)}>
            <BeanOrderPaymentFields
              orderId={orderId}
              slipUrl={initialOrder?.payment?.slipUrl ?? null}
              uploadedAt={initialOrder?.payment?.uploadedAt ?? null}
              slipUploadedAt={initialOrder?.slipUploadedAt ?? null}
              confirmedAt={initialOrder?.payment?.confirmedAt ?? null}
              confirmedBy={initialOrder?.payment?.confirmedBy ?? null}
              paymentStatus={paymentStatus}
              pendingSlipFile={pendingSlipFile}
              pendingSlipPreview={pendingSlipPreview}
              onSelectSlipFile={handleSelectSlipFile}
              confirmPaymentOnSave={confirmPaymentOnSave}
              onConfirmPaymentOnSaveChange={setConfirmPaymentOnSave}
              onRequestRevertPayment={handleRequestRevertPayment}
              disabled={isReadOnly || saving}
            />
          </section>
        </div>

        <div className={cn(BEAN_ORDER_FORM_FULFILLMENT_COLUMN, 'lg:max-w-[16rem]')}>
          <h2 className="text-sm font-normal text-muted-foreground flex items-center gap-2">
            <BeanOrderIconBadge tone="shipping" size="sm">
              <Truck className="h-3.5 w-3.5" aria-hidden />
            </BeanOrderIconBadge>
            ข้อมูลการจัดส่ง
          </h2>
          <section className={cn(BEAN_ORDER_CARD, BEAN_ORDER_FORM_FULFILLMENT_CARD)}>
            <div className={cn(BEAN_ORDER_FORM_FULFILLMENT_CARD_BODY, 'lg:justify-start')}>
              <div className="w-full max-w-52">
              <BeanOrderShippingFields
                carrierCode={carrierCode}
                customCarrierLabel={customCarrierLabel}
                trackingNumber={trackingNumber}
                onCarrierCodeChange={setCarrierCode}
                onCustomCarrierLabelChange={setCustomCarrierLabel}
                onTrackingNumberChange={setTrackingNumber}
                inputClass={inputClass}
                disabled={isReadOnly || saving}
              />
              </div>
            </div>
          </section>
        </div>

        <div className="flex items-end pb-2 pr-16 sm:pr-20 lg:pb-0 lg:pr-0">
          <button
            type="submit"
            disabled={saving || isReadOnly}
            className={cn(
              BEAN_ORDER_ACTION_BTN_CONFIRM,
              'h-12 w-full rounded-xl sm:w-auto sm:min-w-44 sm:px-6',
            )}
          >
            {saving ? (
              <span className="inline-flex items-center justify-center gap-2">
                <LoadingIcon size="sm" className="text-background" />
                กำลังบันทึก...
              </span>
            ) : isEdit ? (
              'บันทึกการแก้ไข'
            ) : (
              'บันทึกออเดอร์'
            )}
          </button>
        </div>
      </div>

      <dialog
        ref={saveConfirmDialogRef}
        aria-labelledby="bean-order-save-confirm-title"
        onClick={(event) => {
          if (event.target === saveConfirmDialogRef.current) {
            saveConfirmDialogRef.current?.close();
          }
        }}
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-2xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40"
      >
        <div className="space-y-5 p-6">
          <div className="space-y-1">
            <h2 id="bean-order-save-confirm-title" className="text-lg font-medium">
              {isEdit ? 'ยืนยันการบันทึกการแก้ไข' : 'ยืนยันการบันทึกออเดอร์'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isEdit ? 'ต้องการบันทึกการเปลี่ยนแปลงนี้หรือไม่' : 'ต้องการบันทึกออเดอร์นี้หรือไม่'}
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => saveConfirmDialogRef.current?.close()}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm text-foreground hover:bg-muted/35"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmSave()}
              disabled={saving}
              aria-busy={saving}
              className={cn(BEAN_ORDER_BTN_DIALOG_CONFIRM, 'min-h-11 px-4 disabled:opacity-50')}
            >
              {saving ? 'กำลังบันทึก…' : 'ยืนยันบันทึก'}
            </button>
          </div>
        </div>
      </dialog>

      {pasteOpen ? (
        <PasteCustomerDialog
          open
          loading={pasteLoading}
          error={pasteError}
          data={pasteData}
          onConfirm={applyPastedCustomer}
          onCancel={closePasteDialog}
        />
      ) : null}
      {clearConfirmOpen ? (
        <ClearCustomerConfirmDialog
          open
          onConfirm={handleClearCustomer}
          onCancel={closeClearCustomerConfirm}
        />
      ) : null}
      <TextConfirmDialog
        open={showRevertPaymentConfirm}
        title="เปลี่ยนสถานะชำระเงิน"
        description="เปลี่ยนสถานะเป็นรอชำระ? จะบันทึกเมื่อกดบันทึกออเดอร์"
        confirmLabel="เปลี่ยนเป็นรอชำระ"
        onClose={() => setShowRevertPaymentConfirm(false)}
        onConfirm={confirmRevertPaymentOnSave}
      />
    </form>
    </BeanOrderPageShell>
  );
}
