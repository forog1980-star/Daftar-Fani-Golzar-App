import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Edit3, ShieldAlert } from 'lucide-react';
import { useModalLayer } from '../../utils/modalStack';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Visual category badge to help the user immediately recognize save/edit/delete operations */
  kind?: 'create' | 'update' | 'delete' | 'confirm';
  /** When true, requires user to check the acknowledgement box before confirming */
  requireAcknowledge?: boolean;
  acknowledgeLabel?: string;
  secondaryAction?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  };
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = 'تأیید',
  cancelLabel = 'انصراف',
  danger = false,
  kind,
  requireAcknowledge = false,
  acknowledgeLabel,
  secondaryAction,
  onConfirm,
  onCancel,
}) => {
  const modalRank = useModalLayer(open, onCancel, `بستن پنجره «${title}»`);
  const [acknowledged, setAcknowledged] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const checkboxId = useId();
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    if (open) {
      setAcknowledged(false);
      // Ensure dialog card is focused inside the active viewport so user sees it immediately
      requestAnimationFrame(() => {
        dialogRef.current?.focus();
      });
    }
  }, [open, title, message]);

  if (!open) return null;

  const effectiveKind = kind ?? (danger ? 'delete' : 'confirm');
  const needsAck = requireAcknowledge;
  const resolvedAckLabel =
    acknowledgeLabel ??
    (effectiveKind === 'delete'
      ? 'این پیام را مطالعه کردم و حذف این مورد را تأیید می‌کنم.'
      : effectiveKind === 'create'
        ? 'این پیام را مطالعه کردم و ثبت این اطلاعات را تأیید می‌کنم.'
        : 'این پیام را مطالعه کردم و اعمال تغییرات را تأیید می‌کنم.');

  const icon =
    effectiveKind === 'delete' ? (
      <ShieldAlert className="h-5 w-5 text-[#9E3B3B]" />
    ) : effectiveKind === 'create' ? (
      <CheckCircle2 className="h-5 w-5 text-[#2D6A4F]" />
    ) : effectiveKind === 'update' ? (
      <Edit3 className="h-5 w-5 text-[#9A742B]" />
    ) : (
      <AlertTriangle className="h-5 w-5 text-[#243B5A]" />
    );

  const badgeTone =
    effectiveKind === 'delete'
      ? 'border-[#E6BDBD] bg-[#FBF1F1] text-[#9E3B3B]'
      : effectiveKind === 'create'
        ? 'border-[#C6D9CE] bg-[#F1F7F4] text-[#2D6A4F]'
        : effectiveKind === 'update'
          ? 'border-[#E2D2AC] bg-[#FBF7EC] text-[#84621F]'
          : 'border-[#CFD9E6] bg-[#F2F6FA] text-[#243B5A]';

  const badgeText =
    effectiveKind === 'delete'
      ? 'درخواست تأیید حذف'
      : effectiveKind === 'create'
        ? 'درخواست تأیید ثبت'
        : effectiveKind === 'update'
          ? 'درخواست تأیید تغییر'
          : 'درخواست تأیید عملیات';

  const content = (
    <div
      className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-[#102033]/50 backdrop-blur-[2px] p-4"
      style={{ zIndex: 9999 + modalRank * 10 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={messageId}
      dir="rtl"
      onClick={onCancel}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-modal-in my-auto w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[var(--app-radius)] border border-[#D7D2C6] bg-[#FFFFFF] p-6 shadow-2xl outline-none ring-1 ring-[#243B5A]/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span
            className={`mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${badgeTone}`}
          >
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <div className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badgeTone}`}>
              {badgeText}
            </div>
            <h3 id={titleId} className="mt-1.5 text-base font-bold leading-6 text-[#243B5A]">
              {title}
            </h3>
          </div>
        </div>

        <p
          id={messageId}
          className="mt-4 whitespace-pre-line rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] px-3.5 py-3 text-sm leading-7 text-[#263448]"
        >
          {message}
        </p>

        {needsAck && (
          <label
            htmlFor={checkboxId}
            className={`mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs leading-6 transition-colors ${
              acknowledged
                ? danger
                  ? 'border-[#D8A8A8] bg-[#FBF1F1] text-[#7A2A2A]'
                  : 'border-[#B6D0C2] bg-[#F1F7F4] text-[#1E4D38]'
                : 'border-[#D7D2C6] bg-[#FFFFFF] text-[#263448] hover:border-[#243B5A]/50'
            }`}
          >
            <input
              id={checkboxId}
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#243B5A]"
            />
            <span className="font-medium select-none">{resolvedAckLabel}</span>
          </label>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-4 py-2 text-sm font-medium text-[#263448] transition-colors hover:bg-[#E5EBF2] cursor-pointer"
          >
            {cancelLabel}
          </button>
          {secondaryAction && (
            <button
              type="button"
              disabled={secondaryAction.disabled}
              onClick={secondaryAction.onClick}
              className="rounded-lg border border-[#2D6A4F] bg-[#2D6A4F] px-4 py-2 text-sm font-medium text-[#FAF8F3] transition-colors hover:bg-[#245740] disabled:opacity-60 cursor-pointer"
            >
              {secondaryAction.label}
            </button>
          )}
          <button
            type="button"
            disabled={needsAck && !acknowledged}
            onClick={onConfirm}
            className={`rounded-lg border px-4 py-2 text-sm font-medium text-[#FAF8F3] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
              danger
                ? 'border-[#9E3B3B] bg-[#9E3B3B] hover:bg-[#822E2E]'
                : 'border-[#243B5A] bg-[#243B5A] hover:bg-[#354F73]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
};
