'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Trash2 } from '@/lib/icons';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { cn } from '@/lib/utils';
import { HintTooltip } from '@/components/ui/hint-tooltip';
import { SortableDragHandle } from '@/components/ui/sortable-drag-handle';
import { formatInventoryNumericDisplay, getStockColorClass } from '@/lib/inventory-stock';
import { getInventoryItemDisplayOrder } from '@/lib/inventory-grid-search';
import { scheduleInventoryGridCellBlur } from '@/lib/inventory-grid-cell-blur';
import {
  getInventoryCellAriaLabel,
  getInventoryCellInputName,
} from '@/lib/inventory-grid-cell-a11y';
import { bbPastelClass } from '@/lib/ui-outlined-tokens';
import {
  getInventoryCellDisplayValue,
  isManualInventoryOrderQty,
  normalizeInventoryCountPolicy,
  type InventoryColumnLookup,
} from '@/lib/inventory/inventory-grid-display';
import type {
  InventoryItem,
  InventoryCountPolicy,
  InventoryFieldValue,
  InventoryFieldSaveHandler,
  InventoryCellBaseProps,
} from '../types';

export {
  getInventoryGridEmptyMessage,
} from '@/lib/inventory/inventory-grid-display';

function CountPolicyToggle({
  item,
  handleUpdateField,
  handleSaveField,
  handleFocus,
}: {
  item: InventoryItem;
  handleUpdateField: (id: string, field: string, value: InventoryFieldValue) => void;
  handleSaveField: (id: string, field: string, value: InventoryFieldValue) => boolean | void | Promise<boolean | void>;
  handleFocus: () => void;
}) {
  const policy = normalizeInventoryCountPolicy(item.count_policy);
  const nextPolicy: InventoryCountPolicy = policy === 'exact_count' ? 'sufficiency_check' : 'exact_count';

  const savePolicy = () => {
    handleFocus();
    handleUpdateField(item.id, 'count_policy', nextPolicy);
    void handleSaveField(item.id, 'count_policy', nextPolicy);
  };

  return (
    <button
      type="button"
      aria-label="สลับวิธีตรวจนับ"
      onClick={savePolicy}
      className={cn(
        'inline-flex h-8 shrink-0 items-center rounded-full px-2.5 text-[12px] bb-shadow-sm bb-transition hover:scale-[1.02] active:scale-95',
        policy === 'exact_count'
          ? bbPastelClass('bg-[#dbeafe]')
          : bbPastelClass('bg-[#f8d7da]'),
      )}
    >
      <span className="mr-1.5 h-2 w-2 rounded-full bg-black/55" aria-hidden="true" />
      <span className="whitespace-nowrap">{policy === 'exact_count' ? 'ต้องเบิก' : 'ไม่ต้องเบิก'}</span>
    </button>
  );
}

/**
 * Inline editable sort-order badge.
 * Click/tap to enter edit mode; blur or Enter commits via handleSaveField.
 */
function EditableSortIndex({ id, displayIndex, totalItems, handleSaveField }: {
  id: string;
  displayIndex: number;
  totalItems: number;
  handleSaveField: InventoryFieldSaveHandler;
}) {
  const [editing, setEditing] = React.useState(false);
  const [localVal, setLocalVal] = React.useState('');

  const commit = () => {
    setEditing(false);
    const raw = localVal.replace(/^0+(?=\d)/, '');
    const num = raw === '' ? displayIndex : Number(raw);
    if (!isNaN(num) && num >= 1 && num <= totalItems) {
      handleSaveField(id, 'sort_order', num);
    }
  };

  if (editing) {
    return (
      <input
        data-testid="sort-order-input"
        autoFocus
        type="text"
        inputMode="numeric"
        name={getInventoryCellInputName(id, 'sort_order')}
        aria-label="ลำดับรายการ"
        value={localVal}
        onChange={e => {
          let v = e.target.value.replace(/[^0-9]/g, '');
          v = v.replace(/^0+(?=\d)/, '');
          setLocalVal(v);
        }}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          if (e.key === 'Escape') setEditing(false);
        }}
        className="w-8 h-5 text-[12px] tabular-nums text-center bg-muted border border-border rounded outline-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/20 shrink-0"
        style={{ width: '2rem' }}
      />
    );
  }

  return (
    <HintTooltip tip={`แตะเพื่อเปลี่ยนลำดับ (1–${totalItems})`}>
      <button
        data-testid="sort-order-input"
        type="button"
        onClick={() => { setLocalVal(String(displayIndex)); setEditing(true); }}
        className="text-[12px] font-normal text-foreground/35 tabular-nums shrink-0 hover:text-foreground/60 hover:bg-muted rounded px-1 transition-colors leading-none cursor-pointer"
      >
        {displayIndex.toString().padStart(2, '0')}
      </button>
    </HintTooltip>
  );
}

export const InventorySortableRow = React.memo(({ item, index: rowIndex, columnById, handleUpdateField, handleSaveField, requestDelete, handleFocus, totalItems, dragDisabled = false }: {
  item: InventoryItem;
  index: number;
  columnById: InventoryColumnLookup;
  handleUpdateField: (id: string, field: string, value: InventoryFieldValue) => void;
  handleSaveField: InventoryFieldSaveHandler;
  requestDelete: (id: string) => void;
  handleFocus: () => void;
  totalItems: number;
  dragDisabled?: boolean;
}) => {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition: dndTransition, isDragging } = useSortable({ id: item.id, disabled: dragDisabled });

  const manualOrderQty = isManualInventoryOrderQty(item);

  const nameCol = columnById.get('name')!;
  const stockCol = columnById.get('stock')!;
  const orderQtyCol = columnById.get('order_qty');
  const orderPointCol = columnById.get('order_point')!;
  const targetStockCol = columnById.get('target_stock')!;
  const unitCol = columnById.get('unit')!;
  const sourceCol = columnById.get('source')!;

  const style = {
    transform: CSS.Translate.toString(transform),
    transition: dndTransition || 'transform 150ms cubic-bezier(0.2, 0, 0, 1)',
    zIndex: isDragging ? 100 : 1,
    willChange: 'transform',
  };

  return (
    <div
      ref={setNodeRef}
      data-inventory-item-id={item.id}
      style={style}
      className={cn(
        "bb-inventory-row-containment bg-card border border-border rounded-2xl p-3.5 bb-shadow-sm space-y-2.5 flex flex-col bb-transition",
        isDragging && "opacity-80 scale-[1.02] bb-shadow-xl ring-2 ring-foreground/10 cursor-grabbing"
      )}
    >
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <EditableSortIndex
            id={item.id}
            displayIndex={getInventoryItemDisplayOrder(item, rowIndex)}
            totalItems={totalItems}
            handleSaveField={handleSaveField}
          />
          <EditableCell
            item={item}
            col={nameCol}
            rowIndex={rowIndex}
            handleUpdateField={handleUpdateField}
            handleSaveField={handleSaveField}
            requestDelete={requestDelete}
            handleFocus={handleFocus}
            cardMode
            showDeleteButton={false}
          />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <CountPolicyToggle
            item={item}
            handleUpdateField={handleUpdateField}
            handleSaveField={handleSaveField}
            handleFocus={handleFocus}
          />
          <HintTooltip tip="ลบรายการ">
            <button
              type="button"
              onClick={() => requestDelete(item.id)}
              aria-label="ลบรายการ"
              className="p-1.5 text-foreground/20 hover:text-red-500 hover:bg-red-50 rounded-xl bb-transition shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </HintTooltip>
          {!dragDisabled && (
            <SortableDragHandle
              attributes={attributes}
              listeners={listeners}
              setActivatorNodeRef={setActivatorNodeRef}
            />
          )}
        </div>
      </div>

      {/* Card Body: Stats Grid */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 pt-0.5">
        {/* Stock */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">
            {stockCol?.label || 'คงเหลือ'}
          </span>
          {stockCol && (
            <EditableCell
              item={item}
              col={stockCol}
              rowIndex={rowIndex}
              handleUpdateField={handleUpdateField}
              handleSaveField={handleSaveField}
              requestDelete={requestDelete}
              handleFocus={handleFocus}
              cardMode
            />
          )}
        </div>

        {/* Order Qty (Computed Read-only) */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">
            {orderQtyCol?.label || 'สั่งซื้อ'}
          </span>
          {orderQtyCol && (
            <EditableCell
              item={item}
              col={orderQtyCol}
              rowIndex={rowIndex}
              handleUpdateField={handleUpdateField}
              handleSaveField={handleSaveField}
              requestDelete={requestDelete}
              handleFocus={handleFocus}
              cardMode
              className={manualOrderQty ? bbPastelClass('bg-[#f8d7da]') : undefined}
            />
          )}
        </div>

        {/* Order Point */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">
            {orderPointCol?.label || 'จุดสั่ง'}
          </span>
          {orderPointCol && (
            <EditableCell
              item={item}
              col={orderPointCol}
              rowIndex={rowIndex}
              handleUpdateField={handleUpdateField}
              handleSaveField={handleSaveField}
              requestDelete={requestDelete}
              handleFocus={handleFocus}
              cardMode
            />
          )}
        </div>

        {/* Target Stock */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">
            {targetStockCol?.label || 'ต้องมี'}
          </span>
          {targetStockCol && (
            <EditableCell
              item={item}
              col={targetStockCol}
              rowIndex={rowIndex}
              handleUpdateField={handleUpdateField}
              handleSaveField={handleSaveField}
              requestDelete={requestDelete}
              handleFocus={handleFocus}
              cardMode
            />
          )}
        </div>

        {/* Unit */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">
            {unitCol?.label || 'หน่วย'}
          </span>
          {unitCol && (
            <EditableCell
              item={item}
              col={unitCol}
              rowIndex={rowIndex}
              handleUpdateField={handleUpdateField}
              handleSaveField={handleSaveField}
              requestDelete={requestDelete}
              handleFocus={handleFocus}
              cardMode
            />
          )}
        </div>

        {/* Source */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">
            {sourceCol?.label || 'ช่องทาง'}
          </span>
          {sourceCol && (
            <EditableCell
              item={item}
              col={sourceCol}
              rowIndex={rowIndex}
              handleUpdateField={handleUpdateField}
              handleSaveField={handleSaveField}
              requestDelete={requestDelete}
              handleFocus={handleFocus}
              cardMode
            />
          )}
        </div>
      </div>
    </div>
  );
});

InventorySortableRow.displayName = 'InventorySortableRow';

export const InventoryMobileSortableRow = React.memo(({
  item,
  index,
  totalItems,
  columnById,
  handleUpdateField,
  handleSaveField,
  requestDelete,
  handleFocus,
  getStockColorClass,
  dragDisabled = false,
}: Pick<InventoryCellBaseProps, 'handleUpdateField' | 'handleSaveField' | 'handleFocus' | 'requestDelete'> & {
  item: InventoryItem;
  index: number;
  totalItems: number;
  columnById: InventoryColumnLookup;
  getStockColorClass: (stock: number, orderPoint: number) => string;
  dragDisabled?: boolean;
}) => {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: dragDisabled });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition: transition || 'transform 150ms cubic-bezier(0.2, 0, 0, 1)',
    zIndex: isDragging ? 100 : 1,
    willChange: 'transform',
  };

  const stock = Number(item.stock) || 0;
  const orderPoint = Number(item.order_point) || 0;
  const stockCol = columnById.get('stock')!;
  const orderQtyCol = columnById.get('order_qty');
  const orderPointCol = columnById.get('order_point')!;
  const targetStockCol = columnById.get('target_stock')!;
  const manualOrderQty = isManualInventoryOrderQty(item);

  return (
    <div
      ref={setNodeRef}
      data-inventory-item-id={item.id}
      style={style}
      className={cn(
        "bb-inventory-row-containment w-full min-w-0 bg-card border border-border rounded-2xl p-3.5 bb-shadow-sm space-y-2.5 flex flex-col bb-transition",
        isDragging && "opacity-80 scale-[1.02] bb-shadow-xl ring-2 ring-foreground/10 cursor-grabbing"
      )}
    >
      {/* Card Header: Item Index, Item Name (Editable), Grip Handle, Delete Button */}
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          {!dragDisabled && (
            <SortableDragHandle
              attributes={attributes}
              listeners={listeners}
              setActivatorNodeRef={setActivatorNodeRef}
              tipSide="right"
              className="text-foreground/20 hover:text-foreground/50"
            />
          )}
          <EditableSortIndex
            id={item.id}
            displayIndex={getInventoryItemDisplayOrder(item, index)}
            totalItems={totalItems}
            handleSaveField={handleSaveField}
          />
          <input
            type="text"
            name={getInventoryCellInputName(item.id, 'name')}
            aria-label={getInventoryCellAriaLabel(String(item.name ?? ''), 'ชื่อ')}
            defaultValue={item.name}
            onBlur={(e) => {
              handleUpdateField(item.id, 'name', e.target.value);
              handleSaveField(item.id, 'name', e.target.value);
            }}
            className="flex-1 bg-transparent border-none text-base text-foreground font-normal focus-visible:bg-muted outline-none focus-visible:outline-none rounded px-1.5 py-0.5 min-w-0"
            placeholder="ชื่อสินค้า"
          />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <CountPolicyToggle
            item={item}
            handleUpdateField={handleUpdateField}
            handleSaveField={handleSaveField}
            handleFocus={handleFocus}
          />
          <HintTooltip tip="ลบรายการ">
            <button
              type="button"
              onClick={() => requestDelete(item.id)}
              aria-label="ลบรายการ"
              className="p-1.5 text-foreground/20 hover:text-red-500 hover:bg-red-50 rounded-xl bb-transition shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </HintTooltip>
        </div>
      </div>

      {/* Card Body: Single Row Grid */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 pt-1 min-w-0">
        {/* Stock */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">คงเหลือ</span>
          <MobileEditableCell
            item={item}
            col={stockCol}
            rowIndex={index}
            handleUpdateField={handleUpdateField}
            handleSaveField={handleSaveField}
            handleFocus={handleFocus}
            className={cn(
              "w-full h-8 px-1 rounded-lg border border-border bg-muted text-[13px] font-normal text-center focus:bg-card outline-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/10 bb-transition tabular-nums truncate",
              getStockColorClass(stock, orderPoint)
            )}
          />
        </div>

        {/* Order Qty (Computed / Read-only) */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">สั่งซื้อ</span>
          {orderQtyCol && (
            <MobileEditableCell
              item={item}
              col={orderQtyCol}
              rowIndex={index}
              handleUpdateField={handleUpdateField}
              handleSaveField={handleSaveField}
              handleFocus={handleFocus}
              className={cn(
                "w-full h-8 px-1 rounded-lg border text-[13px] font-normal text-center outline-none focus-visible:outline-none focus-visible:ring-1 bb-transition tabular-nums truncate",
                manualOrderQty
                  ? bbPastelClass('bg-[#f8d7da] focus:bg-[#f8d7da]')
                  : 'border-border bg-muted text-muted-foreground focus:bg-card focus-visible:ring-foreground/10 cursor-not-allowed'
              )}
            />
          )}
        </div>

        {/* Order Point */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">จุดสั่ง</span>
          <MobileEditableCell
            item={item}
            col={orderPointCol}
            rowIndex={index}
            handleUpdateField={handleUpdateField}
            handleSaveField={handleSaveField}
            handleFocus={handleFocus}
            className="w-full h-8 px-1 rounded-lg border border-border bg-muted text-[13px] font-normal text-center focus:bg-card outline-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/10 bb-transition tabular-nums truncate"
          />
        </div>

        {/* Target Stock */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">ต้องมี</span>
          <MobileEditableCell
            item={item}
            col={targetStockCol}
            rowIndex={index}
            handleUpdateField={handleUpdateField}
            handleSaveField={handleSaveField}
            handleFocus={handleFocus}
            className="w-full h-8 px-1 rounded-lg border border-border bg-muted text-[13px] font-normal text-center focus:bg-card outline-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/10 bb-transition tabular-nums truncate"
          />
        </div>

        {/* Unit */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">หน่วย</span>
          <input
            type="text"
            name={getInventoryCellInputName(item.id, 'unit')}
            aria-label={getInventoryCellAriaLabel(String(item.name ?? ''), 'หน่วย')}
            defaultValue={item.unit}
            onBlur={(e) => {
              handleUpdateField(item.id, 'unit', e.target.value);
              handleSaveField(item.id, 'unit', e.target.value);
            }}
            className="w-full h-8 px-1 rounded-lg border border-border bg-muted text-[13px] font-normal text-center focus:bg-card outline-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/10 bb-transition truncate"
            placeholder="หน่วย"
          />
        </div>

        {/* Source */}
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted-foreground font-normal text-center whitespace-normal break-words leading-5">ช่องทาง</span>
          <input
            type="text"
            name={getInventoryCellInputName(item.id, 'source')}
            aria-label={getInventoryCellAriaLabel(String(item.name ?? ''), 'ช่องทาง')}
            defaultValue={item.source}
            onBlur={(e) => {
              handleUpdateField(item.id, 'source', e.target.value);
              handleSaveField(item.id, 'source', e.target.value);
            }}
            className="w-full h-8 px-1 rounded-lg border border-border bg-muted text-[13px] font-normal text-center focus:bg-card outline-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/10 bb-transition truncate"
            placeholder="ช่องทาง"
          />
        </div>
      </div>
    </div>
  );
});

InventoryMobileSortableRow.displayName = 'InventoryMobileSortableRow';

function EditableCell({
  item,
  col,
  rowIndex,
  handleUpdateField,
  handleSaveField,
  requestDelete,
  handleFocus,
  cardMode,
  showDeleteButton = true,
  className,
}: InventoryCellBaseProps & { cardMode?: boolean; showDeleteButton?: boolean; className?: string }) {
  const manualOrderQty = isManualInventoryOrderQty(item);
  const cellA11yProps = {
    'aria-label': getInventoryCellAriaLabel(String(item.name ?? ''), col.label),
    name: getInventoryCellInputName(item.id, col.id),
  } as const;
  const [localValue, setLocalValue] = useState<string>(() => getInventoryCellDisplayValue(item, col, manualOrderQty));
  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync with global state when not focused
  useEffect(() => {
    if (!isFocused) {
      const displayVal = getInventoryCellDisplayValue(item, col, manualOrderQty);
      if (inputRef.current && inputRef.current.value !== displayVal) {
        inputRef.current.value = displayVal;
      }
    }
  }, [item, col, item.stock, item.order_point, item.target_stock, item.count_policy, item.order_qty, isFocused, manualOrderQty]);

  const handleInputFocus = () => {
    setIsFocused(true);
    handleFocus();
  };

  const handleBlur = () => {
    const commit = () => {
      const val = inputRef.current?.value || '';
      let finalVal: string | number = val;

      if (col.type === 'number') {
        const numericValue = val === '' ? 0 : Number(val);
        finalVal = isNaN(numericValue) ? 0 : numericValue;
      }

      setLocalValue(
        col.type === 'number' || col.id === 'order_qty'
          ? formatInventoryNumericDisplay(finalVal)
          : String(finalVal),
      );
      setIsFocused(false);

      // PERSISTENCE ARMOR: Push updates to Supabase via parent handlers
      handleUpdateField(item.id, col.id, finalVal);
      handleSaveField(item.id, col.id, finalVal);
    };

    scheduleInventoryGridCellBlur({
      inputRef,
      siblingDatasetKey: 'colId',
      onCommit: commit,
    });
  };

  // ควบคุมการจัดเรียงข้อความและสีเฉพาะคอลัมน์คงเหลือ
  const getAlignmentAndColor = () => {
    if (col.id === 'name') return 'text-left pr-10 text-foreground';
    if (col.id === 'stock') return `text-center ${getStockColorClass(Number(item.stock) || 0, Number(item.order_point) || 0)}`;
    if (col.id === 'order_qty') return manualOrderQty ? 'text-center text-black' : 'text-center text-foreground';
    return 'text-center text-foreground/60';
  };

  // cardMode: render as compact cell for card layout (Desktop + Mobile unified)
  if (cardMode) {
    if (col.id === 'name') {
      return (
        <div className="flex items-center relative flex-1 min-w-0">
          <input
            ref={inputRef}
            type="text"
            inputMode="text"
            defaultValue={localValue}
            onFocus={handleInputFocus}
            onBlur={handleBlur}
            data-col-id={col.id}
            data-row-index={rowIndex}
            {...cellA11yProps}
            className="flex-1 min-w-0 bg-transparent border-none text-base text-foreground font-normal focus-visible:bg-muted outline-none focus-visible:outline-none rounded px-1.5 py-0.5 truncate"
            placeholder="ชื่อสินค้า…"
          />
          {showDeleteButton && (
            <HintTooltip tip="ลบรายการ">
              <button
                onClick={() => requestDelete(item.id)}
                aria-label="ลบรายการ"
                className="ml-1 p-1 text-foreground/20 hover:text-red-500 hover:bg-red-50 rounded-lg bb-transition shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </HintTooltip>
          )}
        </div>
      );
    }
    const input = (
      <input
        ref={inputRef}
        type="text"
        inputMode={col.type === 'number' ? 'decimal' : 'text'}
        defaultValue={localValue}
        onFocus={handleInputFocus}
        onBlur={handleBlur}
        data-col-id={col.id}
        data-row-index={rowIndex}
        readOnly={col.id === 'order_qty' && !manualOrderQty}
        {...cellA11yProps}
        className={cn(
          "w-full h-8 px-1 rounded-lg border border-border bg-muted text-[13px] font-normal text-center focus:bg-card outline-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/10 bb-transition tabular-nums truncate",
          col.id === 'stock' && getStockColorClass(Number(item.stock) || 0, Number(item.order_point) || 0),
          col.id === 'order_qty' && !manualOrderQty && 'bg-muted border-border text-muted-foreground cursor-not-allowed',
          className,
        )}
      />
    );

    return input;
  }

  return (
    <div className="flex items-center relative h-full">
      <input
        ref={inputRef}
        type="text"
        inputMode={col.type === 'number' ? 'decimal' : 'text'}
        defaultValue={localValue}
        onFocus={() => {
          handleInputFocus();
        }}
        onBlur={handleBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
            const nextRowInput = document.querySelector(`input[data-col-id="${col.id}"][data-row-index="${rowIndex + 1}"]`) as HTMLInputElement;
            if (nextRowInput) {
              setTimeout(() => {
                nextRowInput.focus();
                nextRowInput.select();
              }, 10);
            }
          }
        }}
        data-col-id={col.id}
        data-row-index={rowIndex}
        readOnly={col.id === 'order_qty' && !manualOrderQty}
        {...cellA11yProps}
        className={cn(
          `w-full px-4 py-4 pt-5 pb-3 min-h-[56px] bg-transparent border-none outline-none focus-visible:outline-none focus-visible:bg-muted/80 text-base md:text-sm font-normal leading-[1.6] bb-transition ${getAlignmentAndColor()} ${col.type === 'number' ? 'tabular-nums' : ''}`,
          col.id === 'order_qty' && !manualOrderQty && 'bg-muted cursor-not-allowed select-none',
          col.id === 'order_qty' && manualOrderQty && 'bb-pastel-surface bg-[#f8d7da] text-black',
        )}
      />
      {col.id === 'name' && (
        <HintTooltip tip="ลบรายการ">
          <button
            onClick={() => requestDelete(item.id)}
            aria-label="ลบรายการ"
            className="absolute right-3 p-1.5 text-foreground/20 hover:text-red-500 hover:bg-red-50 rounded-2xl bb-transition opacity-0 group-hover/cell:opacity-100"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </HintTooltip>
      )}
    </div>
  );
}

function MobileEditableCell({ item, col, rowIndex, handleUpdateField, handleSaveField, handleFocus, className }: Pick<InventoryCellBaseProps, 'item' | 'col' | 'rowIndex' | 'handleUpdateField' | 'handleSaveField' | 'handleFocus'> & { className?: string }) {
  const manualOrderQty = isManualInventoryOrderQty(item);
  const cellA11yProps = {
    'aria-label': getInventoryCellAriaLabel(String(item.name ?? ''), col.label),
    name: getInventoryCellInputName(item.id, col.id),
  } as const;
  const [localValue, setLocalValue] = useState<string>(() => getInventoryCellDisplayValue(item, col, manualOrderQty));
  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isFocused) {
      const displayVal = getInventoryCellDisplayValue(item, col, manualOrderQty);
      if (inputRef.current && inputRef.current.value !== displayVal) {
        inputRef.current.value = displayVal;
      }
    }
  }, [item, col, item.stock, item.order_point, item.target_stock, item.count_policy, item.order_qty, isFocused, manualOrderQty]);

  const handleInputFocus = () => {
    setIsFocused(true);
    handleFocus();
  };

  const handleBlur = () => {
    const commit = () => {
      const val = inputRef.current?.value || '';
      let finalVal: string | number = val;

      if (col.type === 'number') {
        const numericValue = val === '' ? 0 : Number(val);
        finalVal = isNaN(numericValue) ? 0 : numericValue;
      }

      setLocalValue(
        col.type === 'number' || col.id === 'order_qty'
          ? formatInventoryNumericDisplay(finalVal)
          : String(finalVal),
      );
      setIsFocused(false);

      handleUpdateField(item.id, col.id, finalVal);
      handleSaveField(item.id, col.id, finalVal);
    };

    scheduleInventoryGridCellBlur({
      inputRef,
      siblingDatasetKey: 'mobileColId',
      onCommit: commit,
    });
  };

  const input = (
    <input
      ref={inputRef}
      type="text"
      inputMode={col.type === 'number' ? 'decimal' : 'text'}
      defaultValue={localValue}
      onFocus={handleInputFocus}
      onBlur={handleBlur}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
          const nextRowInput = document.querySelector(`input[data-mobile-col-id="${col.id}"][data-mobile-row-index="${rowIndex + 1}"]`) as HTMLInputElement;
          if (nextRowInput) {
            setTimeout(() => {
              nextRowInput.focus();
              nextRowInput.select();
            }, 10);
          }
        }
      }}
      enterKeyHint={col.type === 'number' ? 'done' : 'next'}
      data-mobile-col-id={col.id}
      data-mobile-row-index={rowIndex}
      readOnly={col.id === 'order_qty' && !manualOrderQty}
      {...cellA11yProps}
      className={cn(className)}
    />
  );

  return input;
}


