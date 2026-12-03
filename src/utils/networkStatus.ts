import { useEffect, useState } from 'react';

export interface UpdateConnectivityDecision {
  isOnline: boolean;
  canTriggerUpdate: boolean;
  statusLabel: string;
  disabledReason: string | null;
  detailedMessage: string;
  checkedAt: string;
}

interface NavigatorConnectionLike {
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
}

/**
 * Safely reads live browser/WebView/Electron connectivity via navigator.onLine.
 */
export function readNavigatorOnlineStatus(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

/**
 * Pure logical layer evaluating whether software update actions are allowed
 * based on live network connectivity and producing clear Persian user reasons.
 */
export function evaluateUpdateConnectivity(
  isOnline: boolean,
  checkedAt: string = new Date().toISOString()
): UpdateConnectivityDecision {
  if (!isOnline) {
    return {
      isOnline: false,
      canTriggerUpdate: false,
      statusLabel: 'آفلاین (بدون اتصال به شبکه)',
      disabledReason: 'امکان بررسی یا اجرای به‌روزرسانی در حالت آفلاین وجود ندارد.',
      detailedMessage:
        'دستگاه هم‌اکنون در وضعیت آفلاین قرار دارد و اتصال به شبکه برقرار نیست؛ به همین دلیل دکمه به‌روزرسانی به‌صورت موقت غیرفعال شده است. پس از برقراری اتصال اینترنت (Wi-Fi یا شبکه اداری)، این دکمه به‌صورت خودکار فعال می‌شود.',
      checkedAt,
    };
  }

  return {
    isOnline: true,
    canTriggerUpdate: true,
    statusLabel: 'آنلاین (متصل به شبکه)',
    disabledReason: null,
    detailedMessage: 'اتصال شبکه برقرار است و امکان بررسی نسخه و دریافت به‌روزرسانی فعال است.',
    checkedAt,
  };
}

/**
 * Subscribes to live network connectivity changes (online/offline, window focus,
 * page visibility, and Network Information API changes when supported).
 */
export function subscribeNetworkOnlineStatus(
  onStatusChange: (isOnline: boolean) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let lastValue = readNavigatorOnlineStatus();
  const syncStatus = () => {
    const nextValue = readNavigatorOnlineStatus();
    if (nextValue !== lastValue) {
      lastValue = nextValue;
      onStatusChange(nextValue);
    }
  };

  const handleOnline = () => {
    lastValue = true;
    onStatusChange(true);
  };

  const handleOffline = () => {
    lastValue = false;
    onStatusChange(false);
  };

  const handleVisibility = () => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      syncStatus();
    }
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  window.addEventListener('focus', syncStatus);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  const connection = (
    typeof navigator !== 'undefined'
      ? (navigator as unknown as { connection?: NavigatorConnectionLike }).connection
      : undefined
  );
  connection?.addEventListener?.('change', syncStatus);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    window.removeEventListener('focus', syncStatus);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
    connection?.removeEventListener?.('change', syncStatus);
  };
}

/**
 * React hook providing live navigator.onLine status and the update button guard decision.
 */
export function useUpdateNetworkGuard(): UpdateConnectivityDecision {
  const [decision, setDecision] = useState<UpdateConnectivityDecision>(() =>
    evaluateUpdateConnectivity(readNavigatorOnlineStatus())
  );

  useEffect(() => {
    const currentOnline = readNavigatorOnlineStatus();
    setDecision((prev) =>
      prev.isOnline === currentOnline ? prev : evaluateUpdateConnectivity(currentOnline)
    );

    return subscribeNetworkOnlineStatus((nextOnline) => {
      setDecision(evaluateUpdateConnectivity(nextOnline));
    });
  }, []);

  return decision;
}
