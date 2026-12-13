'use client';

import React, { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import type { ScheduleMgmtHistoryColumnDef } from '@/lib/schedule/schedule-grid-constants';

export function ScheduleMgmtHistoryColumnHeader({
  col,
  onResize,
  onResizeEnd,
  isLast = false,
}: {
  col: ScheduleMgmtHistoryColumnDef;
  onResize: (id: string, width: number) => void;
  onResizeEnd: (id: string, width: number) => void;
  isLast?: boolean;
}) {
  const isResizing = useRef(false);
  const startX = useRef(0);
  const startWidth = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    isResizing.current = true;
    startX.current = e.pageX;

    const el = e.currentTarget.parentElement;
    startWidth.current = el ? el.offsetWidth : (parseInt(col.width) || 150);

    if (abortControllerRef.current) abortControllerRef.current.abort();
    abortControllerRef.current = new AbortController();
    const { signal } = abortControllerRef.current;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isResizing.current) return;
      const delta = moveEvent.pageX - startX.current;
      const newWidth = Math.max(20, startWidth.current + delta);
      onResize(col.id, newWidth);
    };

    const handleMouseUp = (upEvent: MouseEvent) => {
      isResizing.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);

      const delta = upEvent.pageX - startX.current;
      const finalWidth = Math.max(20, startWidth.current + delta);
      onResizeEnd(col.id, finalWidth);
    };

    document.addEventListener('mousemove', handleMouseMove, { signal });
    document.addEventListener('mouseup', handleMouseUp, { signal });
    e.preventDefault();
  };

  const style = {
    width: col.width,
    minWidth: '20px',
  };

  return (
    <th
      style={style}
      className={cn(
        'p-3 text-[13px] font-normal text-muted-foreground border-b border-border bg-card text-center relative group select-none overflow-hidden',
        !isLast && 'border-r border-border',
        isLast && 'rounded-tr-3xl',
      )}
    >
      <div className="whitespace-nowrap w-full px-1">{col.label}</div>
      <div
        onMouseDown={handleMouseDown}
        className="absolute right-0 top-0 bottom-0 w-1 px-0.5 cursor-col-resize hover:bg-black/10 bb-transition z-20 group/resizer"
      >
        <div className="w-[1px] h-full bg-[#000000]/5 group-hover/resizer:bg-black/20 mx-auto" />
      </div>
    </th>
  );
}