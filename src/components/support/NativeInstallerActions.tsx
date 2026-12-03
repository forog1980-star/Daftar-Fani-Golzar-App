import React, { useEffect, useState } from 'react';
import { ChevronDown, Download, ExternalLink, MonitorDown, ShieldAlert, Smartphone } from 'lucide-react';
import {
  compareSemver,
  useAppUpdater,
  VerifiedReleaseAsset,
} from '../../utils/appUpdater';
import {
  detectRuntimePlatform,
  openExternalDownloadUrl,
  saveBinaryFile,
} from '../../utils/platformBridge';
import { toPersianDigits } from '../../utils/format';

interface NativeInstallerActionsProps {
  embedded?: boolean;
}

export const NativeInstallerActions: React.FC<NativeInstallerActionsProps> = ({
  embedded = false,
}) => {
  const updater = useAppUpdater();
  const platform = detectRuntimePlatform();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<'windows' | 'android' | null>(null);
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState<'info' | 'error'>('info');

  useEffect(() => {
    if ((embedded || expanded) && updater.releaseInstallers.status === 'idle') {
      void updater.checkReleaseInstallers();
    }
  }, [embedded, expanded, updater.releaseInstallers.status]);

  const verifyInstallerDownloadUrl = async (
    asset: VerifiedReleaseAsset,
    ext: '.exe' | '.apk'
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!asset.sha256) {
      return {
        ok: false,
        error: 'فایل بدون هش SHA-256 معتبر است؛ نصب یا ذخیره خودکار برای حفظ امنیت متوقف شد.',
      };
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(asset.downloadUrl);
    } catch {
      return { ok: false, error: 'نشانی فایل نصبی در GitHub Releases معتبر نیست.' };
    }

    if (
      parsedUrl.protocol !== 'https:' ||
      !/\/releases\/(latest\/)?download\//i.test(parsedUrl.pathname) ||
      !parsedUrl.pathname.toLowerCase().endsWith(ext)
    ) {
      return {
        ok: false,
        error: 'نشانی بازگشتی به فایل نصبی مستقیم در GitHub Releases اشاره نمی‌کند.',
      };
    }

    if (platform === 'electron' && window.desktopBridge?.verifyDownloadUrl) {
      const check = await window.desktopBridge.verifyDownloadUrl(asset.downloadUrl);
      if (!check.ok) {
        return {
          ok: false,
          error: check.error || 'بررسی اعتبار فایل نصبی پیش از دریافت ناموفق بود.',
        };
      }
      const cType = (check.contentType || '').toLowerCase();
      if (cType.includes('text/html') || cType.includes('application/json')) {
        return {
          ok: false,
          error: 'نشانی دریافتی به جای فایل نصبی، صفحه HTML یا JSON برگرداند.',
        };
      }
    }

    return { ok: true };
  };

  const openInstaller = async (target: 'windows' | 'android', asset: VerifiedReleaseAsset | null) => {
    if (!asset) {
      setMessageKind('error');
      setMessage(
        target === 'windows'
          ? 'نصاب ویندوز در آخرین Release موجود نیست.'
          : 'فایل APK در آخرین Release موجود نیست.'
      );
      return;
    }

    setBusy(target);
    setMessage('');
    setMessageKind('info');
    try {
      const verification = await verifyInstallerDownloadUrl(
        asset,
        target === 'windows' ? '.exe' : '.apk'
      );
      if (!verification.ok) {
        setMessageKind('error');
        setMessage(verification.error || 'اعتبار فایل نصبی تأیید نشد.');
        return;
      }

      if (target === 'windows') {
        if (platform !== 'electron' || !window.desktopBridge?.downloadAndRunInstaller) {
          setMessageKind('error');
          setMessage(
            'امکان اجرای امن نصاب ویندوز از این محیط وجود ندارد. لطفاً از نسخه نصب‌شده ویندوز استفاده کنید.'
          );
          return;
        }
        const result = await window.desktopBridge.downloadAndRunInstaller({
          downloadUrl: asset.downloadUrl,
          fileName: asset.name,
          sha256: asset.sha256 || '',
          expectedSizeBytes: asset.sizeBytes > 0 ? asset.sizeBytes : undefined,
        });
        if (!result.ok) {
          setMessageKind('error');
          setMessage(result.error || 'دریافت یا اجرای نصاب ویندوز ناموفق بود.');
          return;
        }
        setMessageKind('info');
        if (result.launched === false) {
          setMessage(
            `نصاب ویندوز پس از بررسی اندازه، سرآیند PE و SHA-256 در مسیر ${result.savedPath || 'D:\\Daftar-Fani-Golzar\\Backups\\Updates'} ذخیره شد. هر زمان آماده بودید می‌توانید فایل را اجرا کنید.`
          );
        } else {
          setMessage(
            `نصاب ویندوز پس از بررسی کامل یکپارچگی در ${result.savedPath || 'پوشه پشتیبانی'} ذخیره و پنجره نصب ویندوز باز شد.`
          );
        }
        return;
      }

      if (platform === 'android') {
        const response = await fetch(asset.downloadUrl, { cache: 'no-store' });
        if (!response.ok) {
          setMessageKind('error');
          setMessage(`دریافت APK از GitHub با خطای HTTP ${response.status} متوقف شد.`);
          return;
        }
        const blob = await response.blob();
        if (asset.sizeBytes > 0 && blob.size !== asset.sizeBytes) {
          setMessageKind('error');
          setMessage(
            'اندازه فایل APK دریافت‌شده با اندازه ثبت‌شده در GitHub Releases یکسان نیست؛ فایل ذخیره نشد.'
          );
          return;
        }
        if (!globalThis.crypto?.subtle) {
          setMessageKind('error');
          setMessage(
            'امکان بررسی SHA-256 در این نسخه اندروید فعال نیست؛ APK برای حفظ امنیت ذخیره نشد.'
          );
          return;
        }
        const digest = await globalThis.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
        const actualHash = Array.from(new Uint8Array(digest))
          .map((value) => value.toString(16).padStart(2, '0'))
          .join('');
        if (actualHash !== asset.sha256?.toLowerCase()) {
          setMessageKind('error');
          setMessage(
            'بررسی SHA-256 فایل APK ناموفق بود؛ فایل ذخیره نشد و نصب انجام نمی‌شود.'
          );
          return;
        }

        const safeName = asset.name.replace(/[/\\:*?"<>|]/g, '_');
        const saveOutcome = await saveBinaryFile(
          blob,
          safeName,
          'backups',
          'application/vnd.android.package-archive',
          { interactive: true }
        );
        if (!saveOutcome.ok) {
          setMessageKind('error');
          setMessage(
            saveOutcome.cancelled
              ? 'ذخیره فایل APK در انتخابگر پوشه اندروید توسط کاربر لغو شد.'
              : saveOutcome.error ||
                  'ذخیره و راستی‌آزمایی فایل APK در حافظه گوشی ممکن نشد؛ نصب انجام نمی‌شود.'
          );
          return;
        }

        setMessageKind('info');
        setMessage(
          `فایل APK پس از راستی‌آزمایی SHA-256 در مسیر «${saveOutcome.savedPath || safeName}» ذخیره و تأیید شد. اندروید به صورت خودکار و مخفی نصب را انجام نمی‌دهد؛ برای ارتقا فایل را از فایل‌مدیر گوشی باز کنید و در صورت درخواست سیستم، دسترسی «نصب از منابع ناشناس (Install unknown apps)» را تأیید کنید.`
        );
        return;
      }

      await openExternalDownloadUrl(asset.downloadUrl, asset.name);
      setMessageKind('info');
      setMessage('لینک رسمی فایل نصبی از GitHub Releases باز شد.');
    } catch (error) {
      setMessageKind('error');
      setMessage(error instanceof Error ? error.message : 'دریافت فایل نصبی ناموفق بود.');
    } finally {
      setBusy(null);
    }
  };

  const installers = updater.releaseInstallers;
  const windowsAsset = installers.windowsExe;
  const androidAsset = installers.androidApk;
  const hasWindowsHash = Boolean(windowsAsset?.sha256);
  const hasAndroidHash = Boolean(androidAsset?.sha256);
  const releaseVersion = installers.releaseTag ? installers.releaseTag.replace(/^v/i, '') : null;
  const coreCompare =
    releaseVersion !== null ? compareSemver(releaseVersion, updater.currentVersion) : null;

  const panelBody = (
    <div
      id={embedded ? undefined : 'native-installers-accordion-panel'}
      role={embedded ? undefined : 'region'}
      aria-labelledby={embedded ? undefined : 'native-installers-accordion-trigger'}
      className={embedded ? 'space-y-3' : 'border-t border-[#E8E5DE] p-5 space-y-3'}
    >
      {embedded && (
        <div className="flex items-center gap-2 text-xs font-bold text-[#243B5A]">
          <MonitorDown className="h-4 w-4 shrink-0 text-[#B88A2E]" />
          <span>نصب نسخه کامل ویندوز و اندروید (هسته برنامه)</span>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs leading-5 text-[#5B6573]">
              این بخش برای تغییرات هسته Electron یا فایل APK است؛ به‌روزرسانی OTA فایل‌های وب را به‌طور مجزا مدیریت می‌کند.
            </p>
            <button
              type="button"
              disabled={installers.status === 'loading' || busy !== null}
              onClick={() => void updater.checkReleaseInstallers()}
              className="inline-flex items-center gap-1 rounded border border-[#D5C39E] bg-[#FAF8F3] px-2.5 py-1.5 text-[11px] text-[#243B5A] disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3 w-3" />
              <span>بررسی مجدد Releases</span>
            </button>
          </div>

      <div className="text-[11px] leading-5 text-[#5B6573]">
        {installers.status === 'loading'
          ? 'در حال بررسی فایل‌های واقعی منتشرشده در GitHub Releases...'
          : installers.message}
        {installers.releaseTag ? (
          <span className="tabular-nums text-[#243B5A]">
            {' '}
            · نسخه Release: {toPersianDigits(installers.releaseTag)}
            {coreCompare !== null &&
              (coreCompare > 0
                ? ` (نسخه هسته فعلی ${toPersianDigits(updater.currentVersion)} — نصاب جدیدتر موجود است)`
                : ` (هم‌تراز با نسخه هسته فعلی ${toPersianDigits(updater.currentVersion)})`)}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {(platform === 'electron' || platform === 'web') && (
          <button
            type="button"
            disabled={!windowsAsset || !hasWindowsHash || busy !== null}
            onClick={() => void openInstaller('windows', windowsAsset)}
            title={!hasWindowsHash ? 'هش SHA-256 معتبر برای نصاب ویندوز موجود نیست.' : undefined}
            className="inline-flex items-center gap-2 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3 py-2 text-[11px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <MonitorDown className="h-3.5 w-3.5" />
            <span>{busy === 'windows' ? 'در حال دریافت و کنترل SHA-256...' : 'نصاب کامل ویندوز (EXE)'}</span>
          </button>
        )}
        {(platform === 'android' || platform === 'web') && (
          <button
            type="button"
            disabled={!androidAsset || !hasAndroidHash || busy !== null}
            onClick={() => void openInstaller('android', androidAsset)}
            title={!hasAndroidHash ? 'هش SHA-256 معتبر برای APK موجود نیست.' : undefined}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D5C39E] bg-white px-3 py-2 text-[11px] font-medium text-[#243B5A] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>{busy === 'android' ? 'در حال دریافت و راستی‌آزمایی...' : 'فایل نصب اندروید (APK)'}</span>
          </button>
        )}
      </div>

      {platform === 'android' && (
        <div className="flex items-start gap-2 rounded border border-[#E2DDD2] bg-white px-2.5 py-2 text-[11px] leading-5 text-[#5B6573]">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B88A2E]" />
          <span>
            پس از دریافت APK، بسته در <code dir="ltr">Documents/DaftarFaniGolzar/</code> ذخیره و پنجره
            نصب اندروید باز می‌شود. در صورتی که اندروید مجوز «نصب از منابع ناشناس (Install unknown apps)»
            را درخواست کرد، آن را فقط برای همین مرحله فعال کنید.
          </span>
        </div>
      )}

      {((windowsAsset && !hasWindowsHash) || (androidAsset && !hasAndroidHash)) && (
        <p className="text-[11px] leading-5 text-[#9E3B3B]">
          به دلیل نبود هش SHA-256 معتبر در اطلاعات GitHub Releases، نصب خودکار فایل مربوطه غیرفعال است.
        </p>
      )}

      {message && (
        <p
          role={messageKind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`text-[11px] leading-5 ${
            messageKind === 'error' ? 'text-[#9E3B3B] font-medium' : 'text-[#243B5A]'
          }`}
        >
          {message}
        </p>
      )}

      <a
        href={`https://github.com/${installers.repoFullName}/releases`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-[11px] text-[#5B6573] underline"
      >
        <span>مشاهده صفحه رسمی GitHub Releases</span>
        <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );

  if (embedded) {
    return <section className="space-y-3">{panelBody}</section>;
  }

  return (
    <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] overflow-hidden">
      <button
        type="button"
        id="native-installers-accordion-trigger"
        aria-expanded={expanded}
        aria-controls="native-installers-accordion-panel"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-right transition-colors hover:bg-[#FAF8F3] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#243B5A] cursor-pointer"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-sm font-bold text-[#243B5A]">
            <MonitorDown className="h-4 w-4 shrink-0 text-[#B88A2E]" />
            <span>نصب نسخه کامل ویندوز و اندروید (هسته برنامه)</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B6573]">
            <span>فایل‌های نصبی EXE و APK در GitHub Releases</span>
            {installers.releaseTag && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-[#243B5A]">
                  آخرین انتشار: {toPersianDigits(installers.releaseTag)}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 text-xs font-medium text-[#243B5A] whitespace-nowrap">
          <span className="hidden sm:inline">
            {expanded ? 'بستن' : 'مشاهده و دریافت'}
          </span>
          <ChevronDown
            className={`h-4 w-4 transition-transform duration-200 ${
              expanded ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {expanded && panelBody}
    </section>
  );
};
