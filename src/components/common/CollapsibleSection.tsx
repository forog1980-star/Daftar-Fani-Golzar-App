import React, { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface CollapsibleSectionProps {
  title: string;
  subtitle?: string;
  summary?: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  tone?: 'default' | 'subtle';
}

export function CollapsibleSection({
  title,
  subtitle,
  summary,
  icon,
  defaultOpen = false,
  open,
  onToggle,
  headerAction,
  children,
  className = '',
  contentClassName = '',
  tone = 'default',
}: CollapsibleSectionProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const contentId = useId();
  const isControlled = typeof open === 'boolean';
  const isOpen = isControlled ? open : internalOpen;

  const handleToggle = () => {
    const next = !isOpen;
    if (!isControlled) {
      setInternalOpen(next);
    }
    onToggle?.(next);
  };

  const containerTone =
    tone === 'subtle'
      ? 'bg-[#FAF8F3] border-[#E2DDD2]'
      : 'bg-white border-[#E2DDD2]';

  return (
    <section
      className={`rounded-xl border overflow-hidden transition-colors ${containerTone} ${className}`}
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3 hover:bg-[#FAF8F3]/80 transition-colors">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={contentId}
          onClick={handleToggle}
          className="flex-1 min-w-0 flex items-center justify-between gap-3 text-right focus:outline-none"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {icon && (
              <span className="w-8 h-8 rounded-lg bg-[#F2EFE8] text-[#243B5A] flex items-center justify-center shrink-0">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#1D3250] truncate">{title}</h3>
              {subtitle && (
                <p className="text-xs text-[#647080] mt-0.5 truncate">{subtitle}</p>
              )}
              {summary && (
                <p className="sm:hidden text-[11px] font-medium text-[#526071] mt-0.5 tabular-nums">
                  {summary}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {summary && (
              <span className="hidden sm:inline-block text-xs font-medium text-[#526071] bg-[#F5F2EB] border border-[#E6E0D4] px-2.5 py-1 rounded-lg tabular-nums">
                {summary}
              </span>
            )}
            <span className="w-7 h-7 rounded-lg border border-[#E2DDD2] bg-white text-[#4A5568] flex items-center justify-center shrink-0">
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-150 ${
                  isOpen ? 'rotate-180' : ''
                }`}
              />
            </span>
          </div>
        </button>

        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </div>

      {isOpen && (
        <div
          id={contentId}
          className={`border-t border-[#EFECE4] p-4 ${contentClassName}`}
        >
          {children}
        </div>
      )}
    </section>
  );
}
