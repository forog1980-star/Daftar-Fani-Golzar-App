import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minus, Move, X } from 'lucide-react';
import { useModalLayer } from '../../utils/modalStack';

interface FloatingWindowProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
  maxHeightClass?: string;
}

// Desktop: viewport-portal draggable floating window centered near the top of the screen
// Mobile (<768px): viewport-portal ergonomic bottom/full sheet with safe-area padding
export const FloatingWindow: React.FC<FloatingWindowProps> = ({
  title,
  onClose,
  children,
  width = 720,
  maxHeightClass = 'max-h-[82vh]',
}) => {
  const modalRank = useModalLayer(true, onClose, `بستن پنجره «${title}»`);
  const backdropZIndex = 48 + modalRank * 10;
  const panelZIndex = 50 + modalRank * 10;
  const [minimized, setMinimized] = useState(false);
  const [isDesktop, setIsDesktop] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [pos, setPos] = useState(() => {
    if (typeof window === 'undefined') return { x: 120, y: 48 };
    const safeW = Math.min(width, window.innerWidth - 32);
    const offset = Math.min(modalRank * 18, 72);
    return {
      x: Math.max(16, Math.round((window.innerWidth - safeW) / 2) + offset),
      y: Math.max(24, Math.min(96, Math.round(window.innerHeight * 0.06) + offset)),
    };
  });

  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  useEffect(() => {
    const onResize = () => {
      const desktop = window.innerWidth >= 768;
      setIsDesktop(desktop);
      if (desktop) {
        const safeW = Math.min(width, window.innerWidth - 32);
        setPos((prev) => ({
          x: Math.max(16, Math.min(window.innerWidth - safeW - 16, prev.x)),
          y: Math.max(20, Math.min(window.innerHeight - 100, prev.y)),
        }));
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [width]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const nextX = Math.max(8, Math.min(window.innerWidth - 260, dragRef.current.origX + dx));
      const nextY = Math.max(8, Math.min(window.innerHeight - 64, dragRef.current.origY + dy));
      setPos({ x: nextX, y: nextY });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleDragStart = (e: React.PointerEvent) => {
    if (!isDesktop) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
  };

  const content = !isDesktop ? (
    <div
      className="fixed inset-0 flex items-end bg-[#1D3250]/35 backdrop-blur-[1.5px]"
      style={{ zIndex: panelZIndex }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="animate-sheet-up app-overlay-elevation flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-[#D7D2C6] bg-[#FAF8F3]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center bg-[#F2EEE6] pt-2" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[#CEC8BA]" />
        </div>
        <div className="flex items-center justify-between gap-3 border-b border-[#E2DDD2] bg-[#F2EEE6] px-4 py-2.5">
          <h3 className="truncate text-sm font-bold text-[#243B5A]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] text-[#263448] hover:bg-[#E5EBF2] cursor-pointer"
            aria-label="بستن پنجره"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 pb-safe">{children}</div>
      </div>
    </div>
  ) : (
    <>
      <div
        className="fixed inset-0 bg-[#1D3250]/25 backdrop-blur-[1px]"
        style={{ zIndex: backdropZIndex }}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className="animate-modal-in app-overlay-elevation fixed flex flex-col overflow-hidden rounded-[var(--app-radius)] border border-[#CFCAC0] bg-[#FFFFFF]"
        style={{
          zIndex: panelZIndex,
          left: `${pos.x}px`,
          top: `${pos.y}px`,
          width: `${Math.min(width, typeof window !== 'undefined' ? window.innerWidth - 32 : width)}px`,
        }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div
          onPointerDown={handleDragStart}
          className="flex cursor-move select-none items-center justify-between border-b border-[#E2DDD2] bg-[#F2EEE6] px-4 py-2.5"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Move className="h-3.5 w-3.5 shrink-0 text-[#5B6573]" />
            <h3 className="truncate text-sm font-bold text-[#243B5A]">{title}</h3>
          </div>
          <div
            className="flex shrink-0 items-center gap-1.5"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setMinimized((m) => !m)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] text-[#5B6573] transition-colors hover:border-[#243B5A] hover:bg-[#E5EBF2] hover:text-[#243B5A] cursor-pointer"
              title={minimized ? 'گستردن پنجره' : 'کوچک کردن پنجره'}
              aria-label={minimized ? 'گستردن پنجره' : 'کوچک کردن پنجره'}
            >
              {minimized ? <Maximize2 className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] text-[#5B6573] transition-colors hover:border-[#9E3B3B] hover:bg-[#FBF1F1] hover:text-[#9E3B3B] cursor-pointer"
              title="بستن"
              aria-label="بستن پنجره"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {!minimized && (
          <div className={`overflow-y-auto bg-[#FFFFFF] p-5 ${maxHeightClass}`}>{children}</div>
        )}
      </div>
    </>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
};
