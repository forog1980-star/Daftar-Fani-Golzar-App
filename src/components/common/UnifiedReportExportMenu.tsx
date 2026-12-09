import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Download, Loader2 } from 'lucide-react';

export interface UnifiedExportMenuItem {
  id: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  onClick: () => void | Promise<void>;
  disabled?: boolean;
  tone?: 'default' | 'primary' | 'success';
}

export interface UnifiedReportExportMenuProps {
  label?: string;
  items: UnifiedExportMenuItem[];
  disabled?: boolean;
  busy?: boolean;
  busyLabel?: string;
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  variant?: 'primary' | 'secondary';
  size?: 'sm' | 'md';
  className?: string;
  menuTitle?: string;
  triggerIcon?: React.ReactNode;
}

export function UnifiedReportExportMenu({
  label = 'خروجی گزارش',
  items,
  disabled = false,
  busy = false,
  busyLabel = 'در حال آماده‌سازی خروجی...',
  align = 'left',
  direction = 'down',
  variant = 'primary',
  size = 'md',
  className = '',
  menuTitle = 'انتخاب قالب خروجی',
  triggerIcon,
}: UnifiedReportExportMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const isTriggerDisabled = disabled || busy || items.length === 0;

  const sizeClass =
    size === 'sm'
      ? 'px-3 py-2 text-xs gap-1.5 rounded-lg'
      : 'px-3.5 py-2.5 text-xs sm:text-sm gap-2 rounded-xl';

  const variantClass =
    variant === 'primary'
      ? 'bg-[#243B5A] text-white border border-[#243B5A] hover:bg-[#1D3250]'
      : 'bg-white text-[#1D3250] border border-[#D7D2C6] hover:bg-[#FAF8F3] hover:border-[#B99A62]';

  const alignmentClass = align === 'right' ? 'right-0' : 'left-0';
  const directionClass = direction === 'up' ? 'bottom-full mb-2' : 'mt-2';

  const handleSelectItem = (item: UnifiedExportMenuItem) => {
    if (item.disabled || busy) return;
    setOpen(false);
    void item.onClick();
  };

  return (
    <div ref={containerRef} className={`relative inline-block text-right ${className}`}>
      <button
        type="button"
        disabled={isTriggerDisabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center justify-center font-medium transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${sizeClass} ${variantClass}`}
      >
        {busy ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        ) : (
          triggerIcon ?? <Download className="w-4 h-4 shrink-0" />
        )}
        <span>{busy ? busyLabel : label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className={`absolute ${alignmentClass} ${directionClass} w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-[#D7D2C6] bg-white shadow-lg shadow-[#1D3250]/10 z-50 overflow-hidden`}
        >
          {menuTitle && (
            <div className="px-3.5 py-2 border-b border-[#EFECE4] bg-[#FAF8F3] text-[11px] font-semibold text-[#5E6A78]">
              {menuTitle}
            </div>
          )}
          <div className="p-1.5 space-y-0.5">
            {items.map((item) => {
              const iconToneClass =
                item.tone === 'success'
                  ? 'text-[#2D6A4F] bg-[#EEF6F2]'
                  : item.tone === 'primary'
                    ? 'text-[#243B5A] bg-[#EEF2F7]'
                    : 'text-[#4B5868] bg-[#F5F2EB]';

              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled || busy}
                  onClick={() => handleSelectItem(item)}
                  className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-right transition-colors hover:bg-[#FAF8F3] focus:bg-[#FAF8F3] focus:outline-none disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {item.icon && (
                    <span
                      className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${iconToneClass}`}
                    >
                      {item.icon}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-[#1D3250] leading-5">
                      {item.label}
                    </span>
                    {item.description && (
                      <span className="block text-[11px] text-[#667282] leading-4 mt-0.5">
                        {item.description}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
