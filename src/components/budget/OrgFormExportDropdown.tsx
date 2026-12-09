import React from 'react';
import { Eye, FileDown, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import {
  UnifiedExportMenuItem,
  UnifiedReportExportMenu,
} from '../common/UnifiedReportExportMenu';

interface OrgFormExportDropdownProps {
  onPreview: () => void;
  onDownloadPdf: () => void;
  onPrintPdf: () => void;
  onExportExcel: () => void;
  onExportWord?: () => void;
  label?: string;
}

export const OrgFormExportDropdown: React.FC<OrgFormExportDropdownProps> = ({
  onPreview,
  onDownloadPdf,
  onPrintPdf,
  onExportExcel,
  onExportWord,
  label = 'خروجی گزارش',
}) => {
  const items: UnifiedExportMenuItem[] = [
    {
      id: 'preview',
      label: 'پیش‌نمایش چاپ',
      description: 'مشاهده نسخه آماده چاپ فرم رسمی',
      icon: <Eye className="h-3.5 w-3.5" />,
      onClick: onPreview,
    },
    {
      id: 'pdf-landscape',
      label: 'خروجی PDF افقی',
      description: 'ذخیره فایل PDF افقی (A4 Landscape)',
      icon: <FileDown className="h-3.5 w-3.5" />,
      tone: 'primary',
      onClick: onDownloadPdf,
    },
    ...(onExportWord
      ? [
          {
            id: 'word-doc',
            label: 'خروجی Word (.docx)',
            description: 'فایل قابل ویرایش راست‌چین با فونت رسمی',
            icon: <FileText className="h-3.5 w-3.5" />,
            tone: 'primary' as const,
            onClick: onExportWord,
          },
        ]
      : []),
    {
      id: 'print-landscape',
      label: 'چاپ افقی',
      description: 'ارسال مستقیم به چاپگر در حالت افقی',
      icon: <Printer className="h-3.5 w-3.5" />,
      onClick: onPrintPdf,
    },
    {
      id: 'excel-landscape',
      label: 'خروجی Excel (یک صفحه افقی)',
      description: 'فایل اکسل تنظیم‌شده برای چاپ تک‌صفحه‌ای',
      icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
      tone: 'success',
      onClick: onExportExcel,
    },
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] px-4 py-3">
      <div className="text-xs font-semibold text-[#1D3250]">چاپ و دریافت خروجی‌های رسمی فرم</div>

      <UnifiedReportExportMenu
        label={label}
        items={items}
        variant="primary"
        align="left"
        direction="up"
        menuTitle="خروجی رسمی فرم"
      />
    </div>
  );
};
