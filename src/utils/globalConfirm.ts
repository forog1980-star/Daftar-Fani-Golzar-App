export type GlobalConfirmKind = 'create' | 'update' | 'delete' | 'confirm';

export interface GlobalConfirmOptions {
  kind?: GlobalConfirmKind;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Default: true for save/update/delete confirmations */
  requireAcknowledge?: boolean;
  acknowledgeLabel?: string;
}

export interface GlobalConfirmRequest extends GlobalConfirmOptions {
  id: number;
}

type ConfirmQueueItem = {
  request: GlobalConfirmRequest;
  resolve: (confirmed: boolean) => void;
};

type ConfirmListener = (active: GlobalConfirmRequest | null) => void;

const listeners = new Set<ConfirmListener>();
const queue: ConfirmQueueItem[] = [];
let nextId = 1;
let bypassDepth = 0;

/** Lightweight sentinel thrown only when a typed-return mutation (e.g. addAttachment) is cancelled by the user. */
export class ConfirmCancelledError extends Error {
  readonly isConfirmCancelled = true;
  constructor(message = 'عملیات توسط کاربر لغو شد.') {
    super(message);
    this.name = 'ConfirmCancelledError';
  }
}

export function isConfirmCancelledError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      ('isConfirmCancelled' in err
        ? (err as { isConfirmCancelled?: boolean }).isConfirmCancelled
        : err instanceof ConfirmCancelledError)
  );
}

function emit(): void {
  const active = queue.length > 0 ? queue[0].request : null;
  for (const listener of listeners) {
    listener(active);
  }
}

export function subscribeGlobalConfirm(listener: ConfirmListener): () => void {
  listeners.add(listener);
  listener(queue.length > 0 ? queue[0].request : null);
  return () => {
    listeners.delete(listener);
  };
}

export function resolveGlobalConfirm(confirmed: boolean): void {
  const current = queue.shift();
  emit();
  if (current) {
    current.resolve(confirmed);
  }
}

export function isGlobalConfirmBypassed(): boolean {
  return bypassDepth > 0;
}

/**
 * Runs an operation while suppressing nested global confirmation prompts.
 * Use ONLY when the user has already explicitly confirmed the action via a visible dialog.
 */
export async function runWithConfirmBypass<T>(fn: () => Promise<T>): Promise<T> {
  bypassDepth += 1;
  try {
    return await fn();
  } finally {
    bypassDepth = Math.max(0, bypassDepth - 1);
  }
}

/**
 * Opens a dead-center viewport confirmation dialog and waits until the user
 * confirms reading the message or cancels.
 * In headless/non-UI environments (no host mounted), resolves true so automated scripts never hang.
 */
export function requestGlobalConfirm(options: GlobalConfirmOptions): Promise<boolean> {
  if (bypassDepth > 0) {
    return Promise.resolve(true);
  }
  if (typeof window === 'undefined' || listeners.size === 0) {
    return Promise.resolve(true);
  }

  const kind = options.kind ?? (options.danger ? 'delete' : 'confirm');
  const defaultConfirmLabel =
    kind === 'delete'
      ? 'تأیید و حذف'
      : kind === 'create'
        ? 'تأیید و ثبت نهایی'
        : kind === 'update'
          ? 'تأیید و اعمال تغییرات'
          : 'تأیید و اجرا';

  const request: GlobalConfirmRequest = {
    id: nextId++,
    kind,
    title: options.title,
    message: options.message,
    confirmLabel: options.confirmLabel ?? defaultConfirmLabel,
    cancelLabel: options.cancelLabel ?? 'انصراف',
    danger: options.danger ?? kind === 'delete',
    requireAcknowledge: options.requireAcknowledge ?? true,
    acknowledgeLabel:
      options.acknowledgeLabel ??
      (kind === 'delete'
        ? 'این پیام را مطالعه کردم و حذف این مورد را تأیید می‌کنم.'
        : kind === 'create'
          ? 'این پیام را مطالعه کردم و ثبت این اطلاعات را تأیید می‌کنم.'
          : 'این پیام را مطالعه کردم و اعمال تغییرات را تأیید می‌کنم.'),
  };

  return new Promise<boolean>((resolve) => {
    queue.push({ request, resolve });
    if (queue.length === 1) {
      emit();
    }
  });
}

/**
 * Prompts once for a logical action that performs multiple store/storage calls in sequence.
 * If confirmed, all inner mutations executed inside `fn` bypass duplicate confirmation modals.
 */
export async function confirmBatch<T>(
  options: GlobalConfirmOptions,
  fn: () => Promise<T>
): Promise<{ confirmed: true; value: T } | { confirmed: false }> {
  const ok = await requestGlobalConfirm(options);
  if (!ok) {
    return { confirmed: false };
  }
  const value = await runWithConfirmBypass(fn);
  return { confirmed: true, value };
}
