import React from 'react';
import { ArrowLeft, ChevronLeft, Menu, Search } from 'lucide-react';
import { AppRoute } from '../../types';
import { OFFICIAL_GOLZAR_LOGO } from '../../utils/officialAssets';

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

interface AppHeaderProps {
  route: AppRoute;
  pageTitle: string;
  pageSubtitle?: string;
  breadcrumbs?: BreadcrumbItem[];
  canGoBack: boolean;
  backTooltip?: string;
  officialLogoDataUrl?: string;
  onBack: () => void;
  onToggleMobileMenu: () => void;
  onOpenQuickSearch: () => void;
  quickBackupSlot?: React.ReactNode;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  route,
  pageTitle,
  pageSubtitle,
  breadcrumbs,
  canGoBack,
  backTooltip,
  officialLogoDataUrl,
  onBack,
  onToggleMobileMenu,
  onOpenQuickSearch,
  quickBackupSlot,
}) => {
  const logoSrc = officialLogoDataUrl || OFFICIAL_GOLZAR_LOGO;
  const isDashboard = route === 'dashboard' || route === 'home';

  return (
    <header
      className={`pt-safe ${
        isDashboard
          ? 'relative z-20 border-b border-[#D5C39E]/75 bg-[#FAF8F3]'
          : 'sticky top-0 z-30 border-b border-[#D5C39E]/75 bg-[#FAF8F3]/95 backdrop-blur-sm'
      }`}
    >
      <div className="mx-auto max-w-[1440px] px-3 py-2 sm:px-6">
        {isDashboard ? (
          <>
            {/* Dashboard Desktop Header (lg+): Clean official logo + title + Quick Search trigger */}
            <div className="hidden items-center justify-between gap-6 py-0.5 lg:flex">
              <div className="flex min-w-0 items-center gap-3.5">
                <div
                  className="flex shrink-0 items-center"
                  title="آرم رسمی گلزار شهدای تهران — بهشت زهرا (س)"
                >
                  <img
                    src={logoSrc}
                    alt="آرم رسمی گلزار شهدای تهران"
                    className="h-11 w-auto max-w-[200px] object-contain"
                  />
                </div>

                <div className="h-8 w-px shrink-0 bg-[#DFD8CA]" aria-hidden="true" />

                <div className="min-w-0">
                  <h1 className="text-lg font-bold leading-snug text-[#1D3250] whitespace-nowrap">
                    دفتر فنی اداره گلزار شهدا
                  </h1>
                  <p className="text-xs text-[#566374] truncate">
                    سامانه محلی مدیریت پروژه‌ها و اعتبارات
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {quickBackupSlot}
                <button
                  type="button"
                  onClick={onOpenQuickSearch}
                  className="inline-flex h-10 shrink-0 items-center gap-2.5 rounded-[var(--app-radius-inner)] border border-[#DFD8CA] bg-[#FFFFFF] px-3.5 text-xs text-[#5B6573] transition-colors hover:border-[#243B5A] hover:text-[#243B5A] cursor-pointer whitespace-nowrap"
                  aria-label="جست‌وجوی سریع در سامانه (Ctrl+K)"
                  title="جست‌وجوی سریع (Ctrl+K)"
                >
                  <Search className="h-4 w-4 shrink-0 text-[#243B5A]" />
                  <span>جست‌وجوی سریع در کل سامانه...</span>
                  <kbd
                    dir="ltr"
                    className="rounded border border-[#E2DDD2] bg-[#FAF8F3] px-1.5 py-0.5 font-mono text-[10px] text-[#5B6573]"
                  >
                    Ctrl+K
                  </kbd>
                </button>
              </div>
            </div>

            {/* Dashboard Mobile & Tablet Header (< lg): Compact ergonomic bar */}
            <div className="flex flex-col gap-1.5 lg:hidden">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onToggleMobileMenu}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--app-radius-inner)] border border-[#DFD8CA] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                  aria-label="باز کردن منو"
                >
                  <Menu className="h-5 w-5" />
                </button>

                <div className="flex min-w-0 flex-1 items-center justify-center px-1">
                  <img
                    src={logoSrc}
                    alt="آرم رسمی گلزار شهدای تهران"
                    className="h-8 sm:h-9 w-auto max-w-full object-contain"
                  />
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {quickBackupSlot}
                  <button
                    type="button"
                    onClick={onOpenQuickSearch}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--app-radius-inner)] border border-[#DFD8CA] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                    aria-label="جست‌وجوی سریع"
                    title="جست‌وجوی سریع"
                  >
                    <Search className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="text-center">
                <h1 className="text-sm sm:text-base font-bold leading-snug text-[#1D3250]">
                  دفتر فنی اداره گلزار شهدا
                </h1>
              </div>
            </div>
          </>
        ) : (
          /* Inner Pages Header (Mobile & Desktop): Breadcrumb + page title + Quick Search + Back button */
          <div className="flex min-h-[44px] items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={onToggleMobileMenu}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--app-radius-inner)] border border-[#DFD8CA] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] lg:hidden cursor-pointer"
                aria-label="باز کردن منو"
              >
                <Menu className="h-4.5 w-4.5" />
              </button>

              <div className="min-w-0">
                {breadcrumbs && breadcrumbs.length > 0 && (
                  <nav
                    aria-label="مسیر صفحه"
                    className="hidden items-center gap-1 text-[11px] text-[#788290] sm:flex"
                  >
                    {breadcrumbs.map((crumb, idx) => (
                      <React.Fragment key={`${crumb.label}-${idx}`}>
                        {idx > 0 && <ChevronLeft className="h-3 w-3 shrink-0 text-[#A8AFB8]" />}
                        {crumb.onClick ? (
                          <button
                            type="button"
                            onClick={crumb.onClick}
                            className="truncate hover:text-[#243B5A] hover:underline cursor-pointer"
                          >
                            {crumb.label}
                          </button>
                        ) : (
                          <span className="truncate">{crumb.label}</span>
                        )}
                      </React.Fragment>
                    ))}
                  </nav>
                )}
                <h1 className="truncate text-sm font-bold leading-snug text-[#1D3250] sm:text-base">
                  {pageTitle}
                </h1>
                {pageSubtitle && (
                  <p className="truncate text-[11px] text-[#566374]">{pageSubtitle}</p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {quickBackupSlot}
              <button
                type="button"
                onClick={onOpenQuickSearch}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--app-radius-inner)] border border-[#DFD8CA] bg-[#FFFFFF] text-[#243B5A] transition-colors hover:border-[#243B5A] hover:bg-[#E5EBF2] sm:w-auto sm:gap-2 sm:px-3 cursor-pointer whitespace-nowrap"
                aria-label="جست‌وجوی سریع (Ctrl+K)"
                title="جست‌وجوی سریع (Ctrl+K)"
              >
                <Search className="h-4 w-4 shrink-0" />
                <span className="hidden text-xs font-medium md:inline">جست‌وجو</span>
                <kbd
                  dir="ltr"
                  className="hidden rounded border border-[#E2DDD2] bg-[#FAF8F3] px-1 py-0.5 font-mono text-[10px] text-[#788290] lg:inline"
                >
                  Ctrl+K
                </kbd>
              </button>

              {canGoBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[var(--app-radius-inner)] border border-[#DFD8CA] bg-[#FFFFFF] px-3 text-xs font-medium text-[#243B5A] transition-colors hover:border-[#243B5A] hover:bg-[#E5EBF2] whitespace-nowrap cursor-pointer"
                  title={backTooltip || 'بازگشت به صفحه قبل'}
                >
                  <span>بازگشت</span>
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
