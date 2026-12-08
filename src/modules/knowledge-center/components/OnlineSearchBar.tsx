import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Globe, MessageSquare, Shield, WifiOff } from 'lucide-react';
import {
  buildChatGptStudyUrl,
  buildGoogleSearchUrl,
  copyKnowledgeText,
  openExternalKnowledgeUrl,
} from '../onlineSearch';

interface OnlineSearchBarProps {
  initialQuery?: string;
  domainHint?: string;
  title?: string;
  compact?: boolean;
}

export const OnlineSearchBar: React.FC<OnlineSearchBarProps> = ({
  initialQuery = '',
  domainHint,
  title = 'جست‌وجو و مطالعه تکمیلی آنلاین',
  compact = false,
}) => {
  const [phrase, setPhrase] = useState(initialQuery);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [copied, setCopied] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  useEffect(() => {
    setPhrase(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const cleanPhrase = phrase.trim();

  const handleOpenGoogle = async () => {
    setFeedbackError(null);
    if (!cleanPhrase) {
      setFeedbackError('ابتدا اصطلاح، موضوع یا پرسش مورد نظر خود را وارد کنید.');
      return;
    }
    const result = await openExternalKnowledgeUrl(buildGoogleSearchUrl(cleanPhrase));
    if (!result.ok) {
      setFeedbackError(result.error || 'امکان باز کردن مرورگر پیش‌فرض وجود نداشت.');
    }
  };

  const handleOpenChatGpt = async () => {
    setFeedbackError(null);
    if (!cleanPhrase) {
      setFeedbackError('ابتدا اصطلاح، موضوع یا پرسش مورد نظر خود را وارد کنید.');
      return;
    }
    const result = await openExternalKnowledgeUrl(buildChatGptStudyUrl(cleanPhrase, domainHint));
    if (!result.ok) {
      setFeedbackError(result.error || 'امکان باز کردن مرورگر پیش‌فرض وجود نداشت.');
    }
  };

  const handleCopy = async () => {
    setFeedbackError(null);
    if (!cleanPhrase) {
      setFeedbackError('عبارتی برای کپی کردن وارد نشده است.');
      return;
    }
    const ok = await copyKnowledgeText(cleanPhrase);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } else {
      setFeedbackError('کپی خودکار انجام نشد؛ لطفاً متن را به‌صورت دستی انتخاب و کپی کنید.');
    }
  };

  return (
    <div
      className={`rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FAF8F3] ${
        compact ? 'p-3.5 space-y-2.5' : 'p-4 sm:p-5 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-[#2E524E]" />
          <h4 className="text-xs sm:text-sm font-bold text-[#1D3250]">{title}</h4>
        </div>
        {!isOnline && (
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#8B6B2E]">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>حالت آفلاین · جست‌وجوی داخلی، مطالعه و یادداشت‌ها بدون نیاز به اینترنت فعال هستند</span>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
        <input
          type="text"
          value={phrase}
          onChange={(e) => {
            setPhrase(e.target.value);
            if (feedbackError) setFeedbackError(null);
          }}
          placeholder="اصطلاح تخصصی، عنوان مبحث یا پرسش مورد نظر برای جست‌وجوی بیرونی..."
          aria-label="عبارت جست‌وجوی آنلاین"
          className="h-10 flex-1 rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] px-3.5 text-xs text-[#1D3250] placeholder:text-[#8A94A3] focus:border-[#243B5A] focus:outline-none transition-colors"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOpenGoogle}
            className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] transition-colors cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            <span>جست‌وجو در Google</span>
          </button>

          <button
            type="button"
            onClick={handleOpenChatGpt}
            className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#2E524E] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#2E524E] hover:bg-[#EEF4F2] transition-colors cursor-pointer"
          >
            <MessageSquare className="h-3.5 w-3.5 shrink-0" />
            <span>مطالعه در ChatGPT</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#F1EEE7] transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 shrink-0 text-[#2E524E]" />
                <span className="text-[#2E524E]">کپی شد</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 shrink-0" />
                <span>کپی عبارت</span>
              </>
            )}
          </button>
        </div>
      </div>

      {feedbackError && (
        <p className="text-[11px] font-medium text-[#9B3B3B]">{feedbackError}</p>
      )}

      <div className="flex items-start gap-1.5 text-[11px] leading-5 text-[#667180]">
        <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B99A62]" />
        <span>
          بدون نیاز به کلید API؛ صرفاً عبارت واردشده به انتخاب شما در مرورگر پیش‌فرض باز می‌شود و هیچ اطلاعاتی از نرم‌افزار یا یادداشت‌های شخصی ارسال نخواهد شد.
        </span>
      </div>
    </div>
  );
};
