import React from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, X } from 'lucide-react';
import { useModalLayer } from '../../../../utils/modalStack';

interface DossierModalWindowProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Step-by-step Back navigation handler (defaults to onClose when omitted) */
  onBack?: () => void;
  backLabel?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}

/**
 * Dead-center viewport portal window with step-by-step Back button, Close button,
 * Escape support, and click-outside dismissal. Reuses locked `modalStack.ts` directly
 * without touching locked `FloatingWindow.tsx`.
 */
export const DossierModalWindow: React.FC<DossierModalWindowProps> = ({
  title,
  subtitle,
  onClose,
  onBack,
  backLabel = 'بازگشت',
  maxWidthClass = 'max-w-[1220px]',
  children,
}) => {
  const modalRank = useModalLayer(true, onClose, `بستن پنجره «${title}»`);
  const zIndex = 50 + modalRank * 10;

  const content = (
    <div
      className="fixed inset-0 flex items-center justify-center bg-[#1D3250]/35 backdrop-blur-[1.5px] p-3 sm:p-5"
      style={{ zIndex }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      dir="rtl"
      onClick={onClose}
    >
      <div
        className={`animate-modal-in app-overlay-elevation flex max-h-[88vh] w-full ${maxWidthClass} flex-col overflow-hidden rounded-2xl border border-[#CFCAC0] bg-white shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E2DDD2] bg-[#F2EEE6] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack ?? onClose}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[#CFCAC0] bg-white px-2.5 text-xs font-semibold text-[#243B5A] transition-colors hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
              title={backLabel}
              aria-label={backLabel}
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span>{backLabel}</span>
            </button>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-[#243B5A]">{title}</h3>
              {subtitle && <p className="truncate text-[11px] text-[#5B6573]">{subtitle}</p>}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] text-[#5B6573] transition-colors hover:border-[#9E3B3B] hover:bg-[#FBF1F1] hover:text-[#9E3B3B] cursor-pointer"
            title="بستن"
            aria-label="بستن"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-white p-4 sm:p-5">{children}</div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
};
