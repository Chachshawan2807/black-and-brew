'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Banknote, History, ImageDown, Package, Pencil, Truck, User } from '@/lib/icons';
import {
  deleteBeanOrder,
  confirmBeanOrderDelivered,
  confirmBeanOrderPayment,
  revertBeanOrderPayment,
  saveBeanOrderShipmentPlan,
  uploadBeanOrderSlip,
  type BeanOrderDetail,
} from '@/app/actions/bean-order-actions';
import {
  initialCarrierSelection,
  OTHER_CARRIER_CODE,
  resolveCarrierCodeForSave,
} from '@/lib/bean-orders/carriers';
import {
  getBeanOrderDetailShipmentSaveButtonLabel,
  shouldShowBeanOrderDetailShipmentSaveButton,
} from '@/lib/bean-orders/detail-shipment-save-ui';
import {
  resolveBeanOrderTrackingNumberForSave,
  validateBeanOrderShipmentCarrier,
} from '@/lib/bean-orders/shipment-persist';
import { getBeanOrderCustomerDisplayName } from '@/lib/bean-orders/customer-display';
import { formatBeanOrderStatusHistoryLine } from '@/lib/bean-orders/history-display';
import { formatBeanOrderDetailAddress } from '@/lib/bean-orders/address';
import { PaymentSlipViewer } from './_components/PaymentSlipViewer';
import { resolveActionError } from '@/lib/user-facing-error';
import { BeanOrderShippingFields } from './_components/BeanOrderShippingFields';
import {
  canConfirmPayment,
  canDeleteOrder,
  canEditOrder,
  canEditShipment,
  canRevertPayment,
  canUploadSlip,
  hasBeanOrderUploadedSlip,
  isConfirmPaymentButtonEnabled,
  shouldShowDeliveredButton,
} from '@/lib/bean-orders/order-status';
import { READ_ONLY_DENY_MSG, useReadOnly } from '@/components/providers/AuthProvider';
import { TextConfirmDialog } from '@/components/ui/text-confirm-dialog';
import { navigateWithViewTransition } from '@/lib/view-transition';
import { BEAN_ORDER_CARD, BEAN_ORDER_DETAIL_BODY_GRID, BEAN_ORDER_DETAIL_FULFILLMENT_CARD, BEAN_ORDER_DETAIL_LINES_CARD, BEAN_ORDER_DETAIL_PAGE, BEAN_ORDER_DETAIL_PAYMENT_ACTIONS, BEAN_ORDER_DETAIL_PAYMENT_BODY, BEAN_ORDER_DETAIL_PAYMENT_COLUMN, BEAN_ORDER_DETAIL_PAYMENT_SHIPPING_GRID, BEAN_ORDER_DETAIL_PAYMENT_SLIP_SLOT, BEAN_ORDER_DETAIL_SHIPPING_COLUMN, BEAN_ORDER_INPUT, BEAN_ORDER_ACTION_BTN, BEAN_ORDER_ACTION_BTN_CONFIRM, BEAN_ORDER_ACTION_BTN_INFO, BEAN_ORDER_ACTION_BTN_DANGER, BEAN_ORDER_ACTION_BTN_OUTLINE } from './_components/bean-order-layout';
import {
  BeanOrderBackLink,
  BeanOrderIconBadge,
  BeanOrderPageShell,
  BeanOrderSectionReveal,
  BeanOrderStatusBanner,
  useBeanOrderMotion,
} from './_components/bean-order-ui-primitives';
import { LoadingIcon } from '@/components/ui/loading-icon';
import { cn } from '@/lib/utils';
import { APP_MODAL_ABOVE_FAB_Z_INDEX } from '@/lib/floating-action-layout';
import { stashBeanOrderDeliveredPatch } from '@/lib/bean-orders/delivered-notify-snapshot';
import { stashBeanOrderSlipPatch } from '@/lib/bean-orders/slip-list-snapshot';
import { invalidateBeanOrdersOverlayCache } from '@/lib/secretary/overlay-data-cache';

type Props = {
  order: BeanOrderDetail;
  locale: string;
  embedded?: boolean;
  onBack?: () => void;
};

function formatBaht(value: number): string {
  return value.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function BeanOrderDetailClient({
  order: initialOrder,
  locale,
  embedded = false,
  onBack,
}: Props) {
  const router = useRouter();
  const isReadOnly = useReadOnly();
  const fileRef = useRef<HTMLInputElement>(null);
  const [order, setOrder] = useState(initialOrder);
  const [prevInitialOrder, setPrevInitialOrder] = useState(initialOrder);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingSlipPreview, setPendingSlipPreview] = useState<string | null>(null);
  const [confirmRevertPayment, setConfirmRevertPayment] = useState(false);
  const [confirmDelivered, setConfirmDelivered] = useState(false);
  const [confirmDeleteOrder, setConfirmDeleteOrder] = useState(false);

  const initialCarrier = initialCarrierSelection(order.shipment?.carrierCode);
  const [carrierCode, setCarrierCode] = useState(initialCarrier.carrierCode);
  const [customCarrierLabel, setCustomCarrierLabel] = useState(initialCarrier.customCarrierLabel);
  const [trackingNumber, setTrackingNumber] = useState(order.shipment?.trackingNumber ?? '');

  if (initialOrder !== prevInitialOrder) {
    setPrevInitialOrder(initialOrder);
    setOrder(initialOrder);
    const nextCarrier = initialCarrierSelection(initialOrder.shipment?.carrierCode);
    setCarrierCode(nextCarrier.carrierCode);
    setCustomCarrierLabel(nextCarrier.customCarrierLabel);
    setTrackingNumber(initialOrder.shipment?.trackingNumber ?? '');
  }

  const cancelled = Boolean(order.cancelledAt);
  const editable = canEditOrder(order.cancelledAt);
  const canPay = canUploadSlip(order.cancelledAt);
  const canConfirm = canConfirmPayment(order.paymentStatus, order.cancelledAt);
  const canRevert = canRevertPayment(order.paymentStatus, order.cancelledAt);
  const canEditShipping = canEditShipment(order.cancelledAt);
  const canDelete = canDeleteOrder(order.fulfillmentStatus);
  const hasSlip = hasBeanOrderUploadedSlip({
    slipUploadedAt: order.slipUploadedAt,
    pendingSlipPreview,
  });
  const confirmEnabled = isConfirmPaymentButtonEnabled(hasSlip);

  const showDeliveredButton = shouldShowDeliveredButton(
    order.fulfillmentStatus,
    order.shipment?.trackingStatus,
    order.shipment?.trackingNumber,
    order.cancelledAt,
  );
  const showShipmentSaveButton = shouldShowBeanOrderDetailShipmentSaveButton({
    trackingNumber,
    savedTrackingNumber: order.shipment?.trackingNumber,
  });

  function goToBeanOrderList(flashMessage: string) {
    sessionStorage.setItem('bb-bean-order-flash', flashMessage);
    navigateWithViewTransition(router.push, `/${locale}/bean-orders`);
  }

  async function handleUploadSlip(file: File) {
    if (isReadOnly) { setError(READ_ONLY_DENY_MSG); return; }

    const replacingSlip = hasSlip;
    const previewUrl = URL.createObjectURL(file);
    setPendingSlipPreview(previewUrl);
    setBusy(true);
    setError(null);

    const fd = new FormData();
    fd.set('slip', file);
    const result = await uploadBeanOrderSlip(order.id, fd, locale);

    URL.revokeObjectURL(previewUrl);
    setPendingSlipPreview(null);
    setBusy(false);

    if (!result.success) {
      setError(resolveActionError(result.error, 'อัปโหลดไม่สำเร็จ'));
      return;
    }

    stashBeanOrderSlipPatch(order.id, result.uploadedAt ?? new Date().toISOString());
    invalidateBeanOrdersOverlayCache();
    goToBeanOrderList(replacingSlip ? 'เปลี่ยนสลิปแล้ว' : 'อัปโหลดสลิปแล้ว');
  }

  async function handleConfirmPayment() {
    if (isReadOnly) { setError(READ_ONLY_DENY_MSG); return; }
    if (!isConfirmPaymentButtonEnabled(hasBeanOrderUploadedSlip({ slipUploadedAt: order.slipUploadedAt }))) {
      setError('อัปโหลดสลิปแล้ว ไม่สามารถยืนยันชำระจากปุ่มนี้ได้');
      return;
    }
    setBusy(true);
    const result = await confirmBeanOrderPayment(order.id, locale);
    setBusy(false);
    if (!result.success) {
      setError(resolveActionError(result.error, 'ยืนยันไม่สำเร็จ'));
      return;
    }
    goToBeanOrderList('ยืนยันชำระเงินแล้ว');
  }

  function requestRevertPayment() {
    if (isReadOnly) { setError(READ_ONLY_DENY_MSG); return; }
    setConfirmRevertPayment(true);
  }

  async function handleRevertPayment() {
    setConfirmRevertPayment(false);
    setBusy(true);
    const result = await revertBeanOrderPayment(order.id, locale);
    setBusy(false);
    if (!result.success) {
      setError(resolveActionError(result.error, 'เปลี่ยนสถานะไม่สำเร็จ'));
      return;
    }
    setOrder((prev) => ({
      ...prev,
      paymentStatus: 'unpaid',
      payment: prev.payment
        ? { ...prev.payment, confirmedAt: null, confirmedBy: null }
        : prev.payment,
    }));
  }

  async function persistShipmentFromForm(code: string, customLabel: string) {
    if (isReadOnly) { setError(READ_ONLY_DENY_MSG); return; }
    if (busy) return;

    const carrierValidation = validateBeanOrderShipmentCarrier({
      carrierCode: code,
      customCarrierLabel: customLabel,
    });
    if (!carrierValidation.ok) {
      setError(carrierValidation.error);
      return;
    }
    const resolvedCarrierCode = carrierValidation.resolvedCarrierCode;
    const resolvedTrackingNumber = resolveBeanOrderTrackingNumberForSave({
      trackingNumber,
      previousTrackingNumber: order.shipment?.trackingNumber,
      fulfillmentStatus: order.fulfillmentStatus,
      intent: 'detail_update',
    });
    setBusy(true);
    setError(null);
    const result = await saveBeanOrderShipmentPlan(
      order.id,
      { carrierCode: resolvedCarrierCode, trackingNumber: resolvedTrackingNumber },
      locale,
    );
    setBusy(false);
    if (!result.success) {
      setError(resolveActionError(result.error, 'บันทึกจัดส่งไม่สำเร็จ'));
      return;
    }
    setOrder((prev) => ({
      ...prev,
      shipment: {
        deliveryType: 'parcel',
        carrierCode: resolvedCarrierCode,
        trackingNumber: resolvedTrackingNumber.trim() ? resolvedTrackingNumber : null,
        trackingStatus: prev.shipment?.trackingStatus ?? null,
        shippedAt: prev.shipment?.shippedAt ?? new Date().toISOString(),
      },
    }));
  }

  async function autoSaveCarrierChannel(code: string, customLabel: string) {
    if (isReadOnly) {
      setError(READ_ONLY_DENY_MSG);
      return;
    }
    if (busy) return;

    const carrierValidation = validateBeanOrderShipmentCarrier({
      carrierCode: code,
      customCarrierLabel: customLabel,
    });
    if (!carrierValidation.ok) return;

    const resolvedCarrierCode = carrierValidation.resolvedCarrierCode;
    const previousCarrierCode = order.shipment?.carrierCode ?? null;
    if (resolvedCarrierCode === previousCarrierCode) return;

    setBusy(true);
    setError(null);
    const result = await saveBeanOrderShipmentPlan(
      order.id,
      { carrierCode: resolvedCarrierCode },
      locale,
    );
    setBusy(false);
    if (!result.success) {
      setError(resolveActionError(result.error, 'บันทึกช่องทางจัดส่งไม่สำเร็จ'));
      return;
    }
    setOrder((prev) => ({
      ...prev,
      shipment: {
        deliveryType: 'parcel',
        carrierCode: resolvedCarrierCode,
        trackingNumber: prev.shipment?.trackingNumber ?? null,
        trackingStatus: prev.shipment?.trackingStatus ?? null,
        shippedAt: prev.shipment?.shippedAt ?? new Date().toISOString(),
      },
    }));
  }

  function handleCarrierCodeChange(next: string) {
    setCarrierCode(next);
    if (next === OTHER_CARRIER_CODE) {
      setCustomCarrierLabel('');
      return;
    }
    void autoSaveCarrierChannel(next, '');
  }

  function handleCustomCarrierLabelBlur() {
    if (carrierCode !== OTHER_CARRIER_CODE) return;
    void autoSaveCarrierChannel(OTHER_CARRIER_CODE, customCarrierLabel);
  }

  async function handleShip() {
    await persistShipmentFromForm(carrierCode, customCarrierLabel);
  }

  function requestConfirmDelivered() {
    if (isReadOnly) { setError(READ_ONLY_DENY_MSG); return; }
    setConfirmDelivered(true);
  }

  async function handleConfirmDelivered() {
    setConfirmDelivered(false);

    const resolvedCarrierCode = resolveCarrierCodeForSave(carrierCode, customCarrierLabel);
    if (!resolvedCarrierCode) {
      setError('กรุณาระบุช่องทางจัดส่ง');
      return;
    }

    setBusy(true);
    setError(null);

    const result = await confirmBeanOrderDelivered(order.id, locale, {
      shipment:
        order.fulfillmentStatus !== 'shipped'
          ? { carrierCode: resolvedCarrierCode, trackingNumber }
          : undefined,
    });
    if (!result.success) {
      setBusy(false);
      setError(resolveActionError(result.error, 'ยืนยันจัดส่งไม่สำเร็จ'));
      return;
    }
    stashBeanOrderDeliveredPatch(order.id);
    setBusy(false);
    goToBeanOrderList('จัดส่งสำเร็จ');
  }

  function requestDeleteOrder() {
    if (isReadOnly) { setError(READ_ONLY_DENY_MSG); return; }
    setConfirmDeleteOrder(true);
  }

  async function handleDelete() {
    setConfirmDeleteOrder(false);
    setBusy(true);
    const result = await deleteBeanOrder(order.id, locale);
    setBusy(false);
    if (!result.success) {
      setError(resolveActionError(result.error, 'ลบไม่สำเร็จ'));
      return;
    }
    if (embedded && onBack) {
      onBack();
      return;
    }
    navigateWithViewTransition(router.push, `/${locale}/bean-orders`);
  }

  const inputClass = BEAN_ORDER_INPUT;
  const { heading } = useBeanOrderMotion();

  return (
    <BeanOrderPageShell className={embedded ? 'pb-4' : BEAN_ORDER_DETAIL_PAGE}>
      {embedded && onBack ? (
        <BeanOrderBackLink onClick={onBack} label="กลับรายการ" />
      ) : (
        <BeanOrderBackLink href={`/${locale}/bean-orders`} label="กลับรายการ" />
      )}

      <motion.div
        className="mb-4 flex flex-wrap items-center justify-between gap-3"
        initial={heading.initial}
        animate={heading.animate}
        transition={heading.transition}
      >
        <h1 className="text-2xl font-normal">{order.orderNo}</h1>
        {editable && !isReadOnly && !embedded ? (
          <Link
            href={`/${locale}/bean-orders/${order.id}/edit`}
            className={BEAN_ORDER_ACTION_BTN_OUTLINE}
          >
            <Pencil className="mr-1.5 h-4 w-4" aria-hidden />
            แก้ไขออเดอร์
          </Link>
        ) : null}
      </motion.div>

      {error ? <BeanOrderStatusBanner message={error} variant="error" className="mb-3" /> : null}

      <BeanOrderSectionReveal className={`${BEAN_ORDER_CARD} mb-4 p-4`} delay={0.04}>
        <div className="flex items-start gap-3">
          <BeanOrderIconBadge tone="coffee" size="sm">
            <User className="h-3.5 w-3.5" aria-hidden />
          </BeanOrderIconBadge>
          <div className="min-w-0 flex-1 space-y-1 text-sm">
            <p className="text-xs text-muted-foreground">ลูกค้า</p>
          <p className="text-foreground">
            {getBeanOrderCustomerDisplayName(order)}
            {order.recipientPhone ? <span className="text-muted-foreground"> / {order.recipientPhone}</span> : null}
          </p>
          <p className="text-muted-foreground leading-snug">
            {formatBeanOrderDetailAddress(
              order.recipientAddress,
              order.recipientProvince,
              order.recipientPostalCode,
            )}
          </p>
        </div>
        </div>
      </BeanOrderSectionReveal>

      <div
        className={cn(
          BEAN_ORDER_DETAIL_BODY_GRID,
          cancelled && 'lg:grid-cols-1',
        )}
      >
        <section
          className={cn(
            BEAN_ORDER_CARD,
            BEAN_ORDER_DETAIL_LINES_CARD,
            'p-4',
            cancelled && 'lg:w-full',
          )}
        >
          <h2 className="mb-2 flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
            <BeanOrderIconBadge tone="coffee" size="sm">
              <Package className="h-3.5 w-3.5" aria-hidden />
            </BeanOrderIconBadge>
            รายการ
          </h2>
          <ul className="min-h-0 flex-1 divide-y divide-border text-sm">
            {order.lines.map((line) => (
              <li key={line.id} className="flex justify-between gap-4 py-2 first:pt-0 last:pb-0">
                <span>
                  {line.itemName} / {line.weightValue}
                  {line.weightUnit === 'g' ? ' ก.' : ' กก.'}
                </span>
                <span className="shrink-0 tabular-nums">{formatBaht(line.lineTotalBaht)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex shrink-0 flex-col space-y-1 border-t border-border pt-2 text-xs text-muted-foreground sm:text-sm">
            <p className="flex justify-between gap-4">
              <span>รวมสินค้า</span>
              <span className="tabular-nums text-foreground">{formatBaht(order.subtotalBaht)}</span>
            </p>
            <p className="order-1 flex justify-between gap-4 lg:order-2">
              <span>ค่าส่ง</span>
              <span className="tabular-nums text-foreground">{formatBaht(order.shippingBaht)}</span>
            </p>
            <p className="order-2 flex justify-between gap-4 lg:order-1">
              <span>ส่วนลด</span>
              <span className="tabular-nums text-foreground">-{formatBaht(order.discountBaht)}</span>
            </p>
            <p className="flex justify-between gap-4 border-t border-border pt-1 text-foreground">
              <span>ยอดรวม</span>
              <span className="tabular-nums">{formatBaht(order.totalBaht)}</span>
            </p>
          </div>
          {order.notes ? (
            <p className="mt-2 border-t border-border pt-2 text-sm text-muted-foreground">
              หมายเหตุ: <span className="text-foreground">{order.notes}</span>
            </p>
          ) : null}
        </section>

        {!cancelled ? (
          <section className={cn(BEAN_ORDER_CARD, BEAN_ORDER_DETAIL_FULFILLMENT_CARD, 'p-4')}>
            <div
              className={cn(
                BEAN_ORDER_DETAIL_PAYMENT_SHIPPING_GRID,
                !(canEditShipping && !isReadOnly) && 'lg:grid-cols-1',
              )}
            >
              <div className={BEAN_ORDER_DETAIL_PAYMENT_COLUMN}>
                <h2 className="flex items-center gap-2 text-sm text-muted-foreground">
                  <BeanOrderIconBadge tone="payment" size="sm">
                    <Banknote className="h-3.5 w-3.5" aria-hidden />
                  </BeanOrderIconBadge>
                  ชำระเงิน
                </h2>
                {order.payment?.confirmedAt ? (
                  <p className="text-xs text-muted-foreground">
                    ยืนยันชำระแล้ว
                    {order.payment.confirmedBy ? ` / ${order.payment.confirmedBy}` : ''}
                  </p>
                ) : null}
                <div className={BEAN_ORDER_DETAIL_PAYMENT_BODY}>
                  {!isReadOnly && editable ? (
                    <div className={BEAN_ORDER_DETAIL_PAYMENT_ACTIONS}>
                      {canPay ? (
                        <>
                          <input
                            ref={fileRef}
                            type="file"
                            name="bean-order-detail-payment-slip"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleUploadSlip(file);
                            }}
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => fileRef.current?.click()}
                            className={cn(
                              BEAN_ORDER_ACTION_BTN_OUTLINE,
                              'h-auto min-h-11 w-full px-3 py-2 text-center text-xs leading-snug sm:text-sm',
                            )}
                          >
                            {hasSlip ? 'เปลี่ยนสลิป' : 'อัปโหลดสลิป'}
                          </button>
                        </>
                      ) : null}
                      {canConfirm ? (
                        <button
                          type="button"
                          disabled={busy || !confirmEnabled}
                          onClick={() => void handleConfirmPayment()}
                          className={cn(
                            'h-auto min-h-11 w-full px-3 py-2 text-center text-xs leading-snug sm:text-sm',
                            confirmEnabled
                              ? BEAN_ORDER_ACTION_BTN_CONFIRM
                              : 'inline-flex shrink-0 cursor-not-allowed items-center justify-center rounded-2xl border border-border bg-muted px-5 text-sm text-muted-foreground opacity-70',
                          )}
                        >
                          {busy ? (
                            <span className="inline-flex items-center justify-center gap-1.5">
                              <LoadingIcon size="sm" />
                              กำลังยืนยัน...
                            </span>
                          ) : (
                            'ยืนยันชำระแล้ว'
                          )}
                        </button>
                      ) : null}
                      {canRevert ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => requestRevertPayment()}
                          className={cn(
                            BEAN_ORDER_ACTION_BTN_OUTLINE,
                            'h-auto min-h-11 w-full px-3 py-2 text-center text-xs leading-snug sm:text-sm',
                          )}
                        >
                          เปลี่ยนเป็นรอชำระ
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div className={BEAN_ORDER_DETAIL_PAYMENT_SLIP_SLOT}>
                    {hasSlip ? (
                      <PaymentSlipViewer
                        orderId={order.id}
                        slipUrl={order.payment?.slipUrl ?? null}
                        previewUrl={pendingSlipPreview}
                        uploadedAt={order.payment?.uploadedAt}
                        hasUploadedSlip={Boolean(order.slipUploadedAt)}
                        variant="panel"
                        largeModal
                      />
                    ) : (
                      <div className="flex h-full min-h-[9rem] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/10 px-2 text-center text-xs text-muted-foreground">
                        <ImageDown className="h-4 w-4 opacity-40" aria-hidden />
                        ยังไม่มีสลิป
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {canEditShipping && !isReadOnly ? (
                <div className={BEAN_ORDER_DETAIL_SHIPPING_COLUMN}>
                  <h2 className="flex items-center gap-2 text-sm text-muted-foreground">
                    <BeanOrderIconBadge tone="shipping" size="sm">
                      <Truck className="h-3.5 w-3.5" aria-hidden />
                    </BeanOrderIconBadge>
                    จัดส่ง
                  </h2>
                  <div className="space-y-2">
                    <BeanOrderShippingFields
                      carrierCode={carrierCode}
                      customCarrierLabel={customCarrierLabel}
                      trackingNumber={trackingNumber}
                      onCarrierCodeChange={handleCarrierCodeChange}
                      onCustomCarrierLabelChange={setCustomCarrierLabel}
                      onCustomCarrierLabelBlur={handleCustomCarrierLabelBlur}
                      onTrackingNumberChange={setTrackingNumber}
                      inputClass={inputClass}
                      trackingPlaceholder="เลขพัสดุ (ไม่บังคับ)"
                      disabled={busy}
                    />
                    <div className="flex flex-wrap gap-2">
                      {showDeliveredButton ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => requestConfirmDelivered()}
                          className={BEAN_ORDER_ACTION_BTN_INFO}
                        >
                          จัดส่งสำเร็จ
                        </button>
                      ) : null}
                      {showShipmentSaveButton ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleShip()}
                          className={BEAN_ORDER_ACTION_BTN}
                        >
                          {busy ? (
                            <span className="inline-flex items-center gap-1.5">
                              <LoadingIcon size="sm" className="text-background" />
                              กำลังบันทึก...
                            </span>
                          ) : (
                            getBeanOrderDetailShipmentSaveButtonLabel(order.fulfillmentStatus)
                          )}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>

      {!cancelled && canDelete && !isReadOnly ? (
        <div className="mb-4 flex justify-end">
          <button
            type="button"
            disabled={busy}
            aria-busy={busy}
            onClick={() => requestDeleteOrder()}
            className={BEAN_ORDER_ACTION_BTN_DANGER}
          >
            {busy ? 'กำลังลบ…' : 'ลบออเดอร์'}
          </button>
        </div>
      ) : null}

      <BeanOrderSectionReveal className={`${BEAN_ORDER_CARD} p-4`} delay={0.1}>
        <h2 className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
          <BeanOrderIconBadge tone="neutral" size="sm">
            <History className="h-3.5 w-3.5" aria-hidden />
          </BeanOrderIconBadge>
          ประวัติ
        </h2>
        <ul className="divide-y divide-border text-sm">
          {order.statusHistory.length === 0 ? (
            <li className="py-1 text-muted-foreground"> </li>
          ) : (
            order.statusHistory.map((entry, i) => (
              <li key={`${entry.at}-${i}`} className="py-2 first:pt-0 last:pb-0 text-muted-foreground">
                {formatBeanOrderStatusHistoryLine(entry, 'th')}
              </li>
            ))
          )}
        </ul>
      </BeanOrderSectionReveal>

      <TextConfirmDialog
        open={confirmRevertPayment}
        title="ยกเลิกยืนยันชำระเงิน"
        description={`ยกเลิกการยืนยันชำระเงินของออเดอร์ ${order.orderNo} หรือไม่?\nสถานะจะกลับเป็นรอชำระและสามารถยืนยันใหม่ได้`}
        confirmLabel="ยกเลิกยืนยัน"
        destructive
        busy={busy}
        onClose={() => !busy && setConfirmRevertPayment(false)}
        onConfirm={() => void handleRevertPayment()}
      />
      <TextConfirmDialog
        open={confirmDelivered}
        title="ยืนยันจัดส่งสำเร็จ"
        description="ยืนยันว่าลูกค้าได้รับสินค้าแล้ว?"
        confirmLabel="ยืนยัน"
        busy={busy}
        viewportCentered
        portaled
        zIndex={APP_MODAL_ABOVE_FAB_Z_INDEX}
        confirmAccent="info-pastel-blue"
        onClose={() => !busy && setConfirmDelivered(false)}
        onConfirm={() => void handleConfirmDelivered()}
      />
      <TextConfirmDialog
        open={confirmDeleteOrder}
        title="ลบออเดอร์"
        description="ลบออเดอร์นี้? การกระทำนี้ไม่สามารถย้อนกลับได้"
        confirmLabel="ลบออเดอร์"
        destructive
        busy={busy}
        onClose={() => !busy && setConfirmDeleteOrder(false)}
        onConfirm={() => void handleDelete()}
      />
    </BeanOrderPageShell>
  );
}
