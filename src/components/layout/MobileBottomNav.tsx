import React from 'react';
import { CheckSquare, FolderKanban, Home, Menu, Wallet } from 'lucide-react';
import { AppRoute } from '../../types';
import { toPersianDigits } from '../../utils/format';

interface MobileBottomNavProps {
  currentRoute: AppRoute;
  mobileMenuOpen: boolean;
  urgentActionsCount: number;
  onNavigate: (route: AppRoute) => void;
  onOpenMoreMenu: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentRoute,
  mobileMenuOpen,
  urgentActionsCount,
  onNavigate,
  onOpenMoreMenu,
}) => {
  const isMoreActive =
    mobileMenuOpen ||
    currentRoute === 'documents' ||
    currentRoute === 'reports' ||
    currentRoute === 'support';

  const items: Array<{
    key: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    badge?: number;
    onClick: () => void;
  }> = [
    {
      key: 'dashboard',
      label: 'داشبورد',
      icon: Home,
      active: !mobileMenuOpen && (currentRoute === 'dashboard' || currentRoute === 'home'),
      onClick: () => onNavigate('dashboard'),
    },
    {
      key: 'projects',
      label: 'پروژه‌ها',
      icon: FolderKanban,
      active:
        !mobileMenuOpen &&
        (currentRoute === 'projects' || currentRoute === 'project-detail'),
      onClick: () => onNavigate('projects'),
    },
    {
      key: 'budget',
      label: 'بودجه',
      icon: Wallet,
      active: !mobileMenuOpen && currentRoute === 'budget',
      onClick: () => onNavigate('budget'),
    },
    {
      key: 'actions',
      label: 'اقدامات',
      icon: CheckSquare,
      active: !mobileMenuOpen && currentRoute === 'actions',
      badge: urgentActionsCount > 0 ? urgentActionsCount : undefined,
      onClick: () => onNavigate('actions'),
    },
    {
      key: 'more',
      label: 'بیشتر',
      icon: Menu,
      active: isMoreActive,
      onClick: onOpenMoreMenu,
    },
  ];

  return (
    <nav
      aria-label="ناوبری سریع پایین صفحه"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[#DFD8CA] bg-[#FFFFFF]/95 backdrop-blur-md pb-safe shadow-[0_-2px_10px_rgba(29,50,80,0.06)]"
    >
      <div className="mx-auto grid h-14 max-w-xl grid-cols-5 items-stretch">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              aria-current={item.active ? 'page' : undefined}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 transition-colors duration-150 cursor-pointer ${
                item.active
                  ? 'text-[#243B5A] font-semibold'
                  : 'text-[#667180] hover:text-[#243B5A]'
              }`}
            >
              {item.active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#243B5A]"
                />
              )}
              <span className="relative inline-flex items-center justify-center">
                <Icon className="h-[19px] w-[19px] shrink-0" />
                {item.badge !== undefined && (
                  <span
                    aria-label={`${toPersianDigits(item.badge)} اقدام فوری`}
                    className="absolute -top-1.5 -left-2.5 min-w-[16px] rounded px-1 text-center text-[9px] font-bold leading-4 tabular-nums bg-[#9E3B3B] text-[#FFFFFF]"
                  >
                    {toPersianDigits(item.badge > 99 ? 99 : item.badge)}
                  </span>
                )}
              </span>
              <span className="text-[10.5px] leading-tight whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
