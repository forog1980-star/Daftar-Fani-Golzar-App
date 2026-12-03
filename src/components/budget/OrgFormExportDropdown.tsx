import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Eye,
  FileDown,
  FileSpreadsheet,
  Printer,
} from 'lucide-react';

interface OrgFormExportDropdownProps {
  onPreview: () => void;
  onDownloadPdf: () => void;
  onPrintPdf: () => void;
  onExportExcel: () => void;
  label?: string;
}

export const OrgFormExportDropdown: React.FC<OrgFormExportDropdownProps> = ({
  onPreview,
  onDownloadPdf,
  onPrintPdf,
  onExportExcel,
  label = 'چاپ و خروجی فرم',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const runAction = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] px-4 py-3">
      <div className="text-xs font-semibold text-[#1D3250]">چاپ و دریافت خروجی‌های رسمی فرم</div>

      <div ref={containerRef} className="relative">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="menu"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#243B5A] bg-[#243B5A] px-4 text-xs font-semibold text-[#FAF8F3] transition-colors hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
        >
          <Printer className="h-4 w-4 shrink-0" />
          <span>{label}</span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>

        {open && (
          <div
            role="menu"
            aria-label={label}
            className="absolute bottom-full left-0 z-30 mb-2 w-60 overflow-hidden rounded-xl border border-[#D4CEBF] bg-[#FFFFFF] py-1.5 shadow-[0_10px_28px_rgba(29,50,80,0.16)]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => runAction(onPreview)}
              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-right text-xs font-medium text-[#243B5A] transition-colors hover:bg-[#F5F7FB] cursor-pointer"
            >
              <Eye className="h-4 w-4 shrink-0 text-[#5B6573]" />
              <span>پیش‌نمایش چاپ</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => runAction(onDownloadPdf)}
              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-right text-xs font-medium text-[#243B5A] transition-colors hover:bg-[#F5F7FB] cursor-pointer"
            >
              <FileDown className="h-4 w-4 shrink-0 text-[#243B5A]" />
              <span>خروجی PDF افقی</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => runAction(onPrintPdf)}
              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-right text-xs font-medium text-[#243B5A] transition-colors hover:bg-[#F5F7FB] cursor-pointer"
            >
              <Printer className="h-4 w-4 shrink-0 text-[#243B5A]" />
              <span>چاپ افقی</span>
            </button>

            <div className="my-1 border-t border-[#EFECE4]" />

            <button
              type="button"
              role="menuitem"
              onClick={() => runAction(onExportExcel)}
              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-right text-xs font-semibold text-[#2E524E] transition-colors hover:bg-[#EEF4F0] cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#2E524E]" />
              <span>خروجی Excel (یک صفحه افقی)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
