import React, { useEffect } from 'react';
import {
  BarChart3,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderKanban,
  HelpCircle,
  Home,
  LogOut,
  Settings,
  Wallet,
  X,
} from 'lucide-react';
import { AppRoute, GolzarImageRecord } from '../../types';
import { SupportTab } from '../support/SupportView';
import { GolzarGalleryWidget } from '../dashboard/GolzarGalleryWidget';
import { toPersianDigits } from '../../utils/format';

interface SidebarNavProps {
  currentRoute: AppRoute;
  currentSupportTab?: SupportTab;
  mobileOpen: boolean;
  desktopCollapsed: boolean;
  activeProjectsCount?: number;
  urgentActionsCount?: number;
  golzarImages: GolzarImageRecord[];
  onCloseMobile: () => void;
  onToggleDesktopCollapse: () => void;
  onNavigate: (route: AppRoute, options?: { supportTab?: SupportTab }) => void;
  onOpenGolzarManager: () => void;
  onExit: () => void;
}

type SidebarItem = {
  key: string;
  route: AppRoute | 'exit';
  supportTab?: SupportTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  dividerBefore?: boolean;
};

const MENU_ITEMS: SidebarItem[] = [
  { key: 'dashboard', route: 'dashboard', label: 'داشبورد', icon: Home },
  { key: 'projects', route: 'projects', label: 'پرونده پروژه‌ها', icon: FolderKanban },
  { key: 'budget', route: 'budget', label: 'بودجه و اعتبارات', icon: Wallet },
  { key: 'actions', route: 'actions', label: 'اقدامات و پیگیری‌ها', icon: CheckSquare },
  { key: 'documents', route: 'documents', label: 'اسناد و مکاتبات', icon: FileText },
  { key: 'reports', route: 'reports', label: 'گزارش‌ها', icon: BarChart3 },
  {
    key: 'settings',
    route: 'support',
    supportTab: 'settings',
    label: 'تنظیمات',
    icon: Settings,
    dividerBefore: true,
  },
  {
    key: 'guide',
    route: 'support',
    supportTab: 'guide',
    label: 'راهنما',
    icon: HelpCircle,
  },
  { key: 'exit', route: 'exit', label: 'خروج', icon: LogOut, dividerBefore: true },
];

export const SidebarNav: React.FC<SidebarNavProps> = ({
  currentRoute,
  currentSupportTab,
  mobileOpen,
  desktopCollapsed,
  activeProjectsCount = 0,
  urgentActionsCount = 0,
  golzarImages,
  onCloseMobile,
  onToggleDesktopCollapse,
  onNavigate,
  onOpenGolzarManager,
  onExit,
}) => {
  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileOpen, onCloseMobile]);

  const getQuietCounter = (key: string): { value: number; urgent?: boolean } | null => {
    if (key === 'projects' && activeProjectsCount > 0) {
      return { value: activeProjectsCount };
    }
    if (key === 'actions' && urgentActionsCount > 0) {
      return { value: urgentActionsCount, urgent: true };
    }
    return null;
  };

  const renderMenuContent = (includeGallery: boolean, compact: boolean) => (
    <div className="flex h-full flex-col justify-between gap-3">
      <nav className="space-y-1" aria-label="منوی اصلی نرم‌افزار">
        {MENU_ITEMS.map((item) => {
          const Icon = item.icon;
          const isExit = item.route === 'exit';
          const counter = getQuietCounter(item.key);

          const isActive =
            item.key === 'settings'
              ? currentRoute === 'support' && currentSupportTab !== 'guide'
              : item.key === 'guide'
                ? currentRoute === 'support' && currentSupportTab === 'guide'
                : item.route === currentRoute ||
                  (item.route === 'projects' && currentRoute === 'project-detail') ||
                  (item.route === 'dashboard' && currentRoute === 'home');

          return (
            <div
              key={item.key}
              className={item.dividerBefore ? 'mt-2 border-t border-[#ECE7DC] pt-2' : ''}
            >
              <button
                type="button"
                title={compact ? item.label : undefined}
                aria-label={compact ? item.label : undefined}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  onCloseMobile();
                  if (isExit) {
                    onExit();
                  } else {
                    onNavigate(
                      item.route as AppRoute,
                      item.supportTab ? { supportTab: item.supportTab } : undefined
                    );
                  }
                }}
                className={`relative flex min-h-[42px] w-full items-center rounded-[var(--app-radius-inner)] text-sm transition-colors duration-150 cursor-pointer ${
                  compact ? 'justify-center px-2 py-2' : 'justify-between gap-2.5 px-3 py-2 text-right'
                } ${
                  isExit
                    ? 'text-[#243B5A] hover:bg-[#FBF1F1] hover:text-[#9E3B3B]'
                    : isActive
                      ? 'bg-[#243B5A] font-semibold text-[#FAF8F3]'
                      : 'text-[#243B5A] hover:bg-[#F2EEE6]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon
                    className={`h-4.5 w-4.5 shrink-0 ${
                      isExit
                        ? 'text-[#354F73]'
                        : isActive
                          ? 'text-[#FAF8F3]'
                          : 'text-[#2F4A6F]'
                    }`}
                  />
                  {!compact && (
                    <span className="truncate whitespace-nowrap leading-6">{item.label}</span>
                  )}
                </span>

                {!compact && counter && (
                  <span
                    className={`shrink-0 text-[11px] font-semibold tabular-nums ${
                      isActive
                        ? 'text-[#DCE6F5]'
                        : counter.urgent
                          ? 'text-[#9E3B3B]'
                          : 'text-[#788290]'
                    }`}
                  >
                    {toPersianDigits(counter.value)}
                  </span>
                )}

                {compact && counter?.urgent && !isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 left-1.5 h-1.5 w-1.5 rounded-full bg-[#9E3B3B]"
                  />
                )}
              </button>
            </div>
          );
        })}
      </nav>

      {/* Golzar Shohada Rotating Image Card in bottom of right sidebar (hidden in compact rail mode) */}
      {includeGallery && !compact && (
        <div className="mt-auto pt-1.5">
          <GolzarGalleryWidget
            images={golzarImages}
            onManageClick={onOpenGolzarManager}
            variant="sidebar"
          />
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Right Sidebar Card with Collapsible Rail Toggle */}
      <aside
        className={`hidden shrink-0 py-4 pr-4 transition-[width] duration-150 lg:block ${
          desktopCollapsed ? 'w-[84px] xl:pr-5' : 'w-58 xl:w-62 xl:pr-6'
        }`}
      >
        <div
          className={`sticky flex flex-col overflow-y-auto rounded-[var(--app-radius)] border border-[#E5E0D5] bg-[#FFFFFF] p-2.5 ${
            currentRoute === 'dashboard' || currentRoute === 'home'
              ? 'top-4 max-h-[calc(100vh-32px)]'
              : 'top-[70px] max-h-[calc(100vh-86px)]'
          }`}
        >
          <div
            className={`mb-2 flex items-center border-b border-[#EFECE4] pb-2 ${
              desktopCollapsed ? 'justify-center' : 'justify-between px-1'
            }`}
          >
            {!desktopCollapsed && (
              <span className="text-[11px] font-semibold text-[#788290]">منوی اصلی</span>
            )}
            <button
              type="button"
              onClick={onToggleDesktopCollapse}
              title={desktopCollapsed ? 'باز کردن منوی کامل' : 'جمع کردن منو برای فضای بیشتر'}
              aria-label={desktopCollapsed ? 'باز کردن منوی کامل' : 'جمع کردن منوی کناری'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E0D5] bg-[#FAF8F3] text-[#243B5A] transition-colors hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              {desktopCollapsed ? (
                <ChevronLeft className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          </div>

          {renderMenuContent(true, desktopCollapsed)}
        </div>
      </aside>

      {/* Slide-out More Menu Drawer (Mobile & Desktop Bottom Bar "بیشتر") */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="animate-drawer-in app-overlay-elevation relative flex w-72 max-w-[85vw] flex-col border-l border-[#D9D4C8] bg-[#FFFFFF] pt-safe pb-safe">
            <div className="flex items-center justify-between border-b border-[#E8E5DE] bg-[#F2EEE6] px-4 py-3">
              <span className="text-sm font-bold text-[#243B5A]">منوی دفتر فنی</span>
              <button
                type="button"
                onClick={onCloseMobile}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] text-[#263448] hover:bg-[#E5EBF2] cursor-pointer"
                aria-label="بستن منو"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">{renderMenuContent(true, false)}</div>
          </div>
          <div
            className="flex-1 bg-[#1D3250]/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
        </div>
      )}
    </>
  );
};
