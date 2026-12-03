import { useCallback, useEffect, useState } from 'react';
import {
  ActionItem,
  ActivityLog,
  AppSettings,
  AttachmentRecord,
  BudgetProposal,
  DocumentItem,
  FinancialEvent,
  FinancialEventType,
  FormSubmission,
  FormTemplate,
  GolzarImageRecord,
  PaymentRecord,
  Person,
  ProgressStatement,
  Project,
  ProjectBudget,
  ProjectImageRecord,
} from '../types';
import {
  addActivity,
  clearSampleRecords,
  clearSampleRecordsSafe,
  deleteEntity,
  initializeDatabase,
  loadAllData,
  putEntity,
  restoreFromSnapshot,
  RollbackSnapshot,
  saveProgressStatementWithGuard,
  seedSampleRecords,
  wipeAllUserDataSafe,
} from '../db/database';
import { createDefaultSettings } from '../db/seedData';
import { findPersonMatch } from '../utils/dataIntegrity';
import { generateId } from '../utils/format';
import { generateSystemDocumentNumber } from '../utils/systemDocNumber';
import { inferMimeTypeFromFileName } from '../utils/attachmentPreview';
import { isLegacyOrSampleRecord } from '../utils/backupSync';
import { applyAppearanceToDocument } from '../utils/themeEngine';
import { syncAttachmentToDesktopDisk } from '../utils/platformBridge';

export interface SaveToast {
  id: string;
  message: string;
  savedAt: string;
  tone: 'success' | 'error';
}

export interface AppStoreState {
  loading: boolean;
  error: string | null;
  projects: Project[];
  budgets: ProjectBudget[];
  payments: PaymentRecord[];
  financialEvents: FinancialEvent[];
  proposals: BudgetProposal[];
  actions: ActionItem[];
  documents: DocumentItem[];
  progressStatements: ProgressStatement[];
  attachments: AttachmentRecord[];
  people: Person[];
  formTemplates: FormTemplate[];
  formSubmissions: FormSubmission[];
  golzarImages: GolzarImageRecord[];
  projectImages: ProjectImageRecord[];
  activities: ActivityLog[];
  settings: AppSettings;
  snapshots: RollbackSnapshot[];
}

export function useAppStore() {
  const [state, setState] = useState<AppStoreState>({
    loading: true,
    error: null,
    projects: [],
    budgets: [],
    payments: [],
    financialEvents: [],
    proposals: [],
    actions: [],
    documents: [],
    progressStatements: [],
    attachments: [],
    people: [],
    formTemplates: [],
    formSubmissions: [],
    golzarImages: [],
    projectImages: [],
    activities: [],
    settings: createDefaultSettings(),
    snapshots: [],
  });

  const [toast, setToast] = useState<SaveToast | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const notifySave = useCallback((message: string, ok: boolean) => {
    const savedAt = new Date().toISOString();
    setToast({
      id: generateId('toast'),
      message,
      savedAt,
      tone: ok ? 'success' : 'error',
    });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(t);
  }, [toast]);

  const refresh = useCallback(async () => {
    try {
      const data = await loadAllData();
      setState({
        loading: false,
        error: null,
        ...data,
      });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : 'خطا در خواندن پایگاه داده محلی',
      }));
    }
  }, []);

  useEffect(() => {
    let active = true;
    initializeDatabase()
      .then(() => {
        if (active) return refresh();
      })
      .catch((err) => {
        if (active) {
          setState((prev) => ({
            ...prev,
            loading: false,
            error: err instanceof Error ? err.message : 'خطا در راه‌اندازی حافظه محلی',
          }));
        }
      });
    return () => {
      active = false;
    };
  }, [refresh]);

  // Apply dynamic appearance tokens from settings to CSS custom properties
  useEffect(() => {
    applyAppearanceToDocument(state.settings.appearance);
  }, [state.settings.appearance]);

  const deviceId = state.settings.deviceId;

  const touchLastSaved = useCallback(
    async (now: string) => {
      await putEntity('settings', {
        ...state.settings,
        lastSavedAt: now,
        updatedAt: now,
      });
    },
    [state.settings]
  );

  const saveProject = useCallback(
    async (project: Project, isNew: boolean) => {
      const now = new Date().toISOString();
      const prev = state.projects.find((p) => p.id === project.id);
      const record: Project = {
        ...project,
        createdAt: isNew ? now : project.createdAt,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('projects', record);
      if (!ok) {
        notifySave('ذخیره‌سازی پرونده پروژه در حافظه محلی ناموفق بود.', false);
        throw new Error('IndexedDB write verification failed');
      }

      const existingBudget = state.budgets.find((b) => b.projectId === record.id);
      if (!existingBudget) {
        await putEntity('budgets', {
          id: `bud_${record.id}`,
          projectId: record.id,
          approvedCredit: record.contractAmount || 0,
          notifiedCredit: record.contractAmount || 0,
          allocatedCredit: 0,
          fundedCredit: 0,
          committedAmount: record.contractAmount || 0,
          submittedStatementAmount: 0,
          approvedStatementAmount: 0,
          notes: '',
          createdAt: now,
          updatedAt: now,
          updatedByDevice: deviceId,
        });
      }

      const statusChanged = !isNew && prev && prev.status !== record.status;
      await addActivity({
        entityType: 'project',
        entityId: record.id,
        action: isNew ? 'ثبت' : 'ویرایش',
        summary: isNew
          ? `ایجاد پرونده پروژه: ${record.title}`
          : statusChanged
            ? `تغییر وضعیت پروژه «${record.title}» به «${record.status}»`
            : `اصلاح اطلاعات پروژه: ${record.title}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave(isNew ? 'پرونده پروژه با موفقیت ذخیره شد.' : 'تغییرات پروژه با موفقیت ذخیره شد.', true);
      return record;
    },
    [deviceId, notifySave, refresh, state.budgets, state.projects, touchLastSaved]
  );

  const deleteProject = useCallback(
    async (project: Project) => {
      const ok = await deleteEntity('projects', project.id);
      if (!ok) {
        notifySave('حذف پرونده پروژه ناموفق بود.', false);
        return;
      }
      await deleteEntity('projectImages', `pimg_${project.id}`);
      const relatedGallery = state.projectImages.filter(
        (img) => img.projectId === project.id && img.id !== `pimg_${project.id}`
      );
      for (const g of relatedGallery) {
        await deleteEntity('projectImages', g.id);
      }
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'project',
        entityId: project.id,
        action: 'حذف',
        summary: `حذف پرونده پروژه: ${project.title}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('پرونده پروژه با موفقیت حذف شد.', true);
    },
    [deviceId, notifySave, refresh, state.projectImages, touchLastSaved]
  );

  const saveProjectImage = useCallback(
    async (projectId: string, projectTitle: string, img: Omit<ProjectImageRecord, 'id' | 'projectId' | 'createdAt' | 'updatedAt' | 'updatedByDevice'>) => {
      const now = new Date().toISOString();
      const record: ProjectImageRecord = {
        id: `pimg_${projectId}`,
        projectId,
        role: 'logo',
        ...img,
        createdAt: now,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('projectImages', record);
      if (!ok) {
        notifySave('ذخیره تصویر پروژه ناموفق بود.', false);
        return false;
      }
      await addActivity({
        entityType: 'project',
        entityId: projectId,
        action: 'ویرایش',
        summary: `ثبت/تعویض لوگوی اختصاصی پروژه: ${projectTitle}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('لوگو / تصویر شاخص پروژه ذخیره شد.', true);
      return true;
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const deleteProjectImage = useCallback(
    async (projectId: string, projectTitle: string) => {
      const ok = await deleteEntity('projectImages', `pimg_${projectId}`);
      if (!ok) {
        notifySave('حذف تصویر پروژه ناموفق بود.', false);
        return;
      }
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'project',
        entityId: projectId,
        action: 'حذف',
        summary: `حذف لوگوی اختصاصی پروژه: ${projectTitle}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('لوگوی اختصاصی پروژه حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const saveProjectGalleryImage = useCallback(
    async (
      projectId: string,
      projectTitle: string,
      img: {
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        dataUrl: string;
        caption?: string;
        sourceLibraryId?: string;
      }
    ) => {
      const now = new Date().toISOString();
      const existing = state.projectImages.filter(
        (i) => i.projectId === projectId && i.role === 'gallery'
      );
      const nextOrder =
        existing.length > 0 ? Math.max(...existing.map((i) => i.order ?? 0)) + 1 : 1;
      const record: ProjectImageRecord = {
        id: generateId(`pgal_${projectId}`),
        projectId,
        role: 'gallery',
        caption: (img.caption || '').trim(),
        order: nextOrder,
        sourceLibraryId: img.sourceLibraryId,
        fileName: img.fileName,
        mimeType: img.mimeType,
        sizeBytes: img.sizeBytes,
        dataUrl: img.dataUrl,
        createdAt: now,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('projectImages', record);
      if (!ok) {
        notifySave('ذخیره تصویر تکمیلی پروژه ناموفق بود.', false);
        return false;
      }
      await addActivity({
        entityType: 'project',
        entityId: projectId,
        action: 'ثبت',
        summary: `افزودن تصویر تکمیلی به گالری پروژه «${projectTitle}»${record.caption ? `: ${record.caption}` : ''}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('تصویر به گالری پروژه اضافه شد.', true);
      return true;
    },
    [deviceId, notifySave, refresh, state.projectImages, touchLastSaved]
  );

  const updateProjectGalleryImage = useCallback(
    async (img: ProjectImageRecord, patch: Partial<Pick<ProjectImageRecord, 'caption' | 'order'>>) => {
      const now = new Date().toISOString();
      const updated: ProjectImageRecord = {
        ...img,
        ...patch,
        role: 'gallery',
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('projectImages', updated);
      if (!ok) {
        notifySave('به‌روزرسانی مشخصات تصویر ناموفق بود.', false);
        return false;
      }
      await touchLastSaved(now);
      await refresh();
      notifySave('توضیح تصویر ذخیره شد.', true);
      return true;
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const deleteProjectGalleryImage = useCallback(
    async (img: ProjectImageRecord, projectTitle: string) => {
      const ok = await deleteEntity('projectImages', img.id);
      if (!ok) {
        notifySave('حذف تصویر تکمیلی پروژه ناموفق بود.', false);
        return;
      }
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'project',
        entityId: img.projectId,
        action: 'حذف',
        summary: `حذف تصویر تکمیلی از گالری پروژه «${projectTitle}»`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('تصویر از گالری پروژه حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const saveGolzarImage = useCallback(
    async (img: GolzarImageRecord, isNew: boolean) => {
      const now = new Date().toISOString();
      const record: GolzarImageRecord = {
        ...img,
        createdAt: isNew ? now : img.createdAt,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('golzarImages', record);
      if (!ok) {
        notifySave('ذخیره تصویر گلزار شهدا ناموفق بود.', false);
        return false;
      }
      const cleanCaption =
        record.caption && !/\.(jpe?g|png|webp|gif|bmp|heic)$/i.test(record.caption.trim())
          ? record.caption.trim()
          : 'تصویر گلزار شهدا';
      await addActivity({
        entityType: 'document',
        entityId: record.id,
        action: isNew ? 'ثبت' : 'ویرایش',
        summary: `${isNew ? 'افزودن تصویر جدید گلزار شهدا' : 'جایگزینی تصویر گلزار شهدا'}: ${cleanCaption}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('تصویر گلزار شهدا ذخیره شد.', true);
      return true;
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const deleteGolzarImage = useCallback(
    async (img: GolzarImageRecord) => {
      const ok = await deleteEntity('golzarImages', img.id);
      if (!ok) {
        notifySave('حذف تصویر ناموفق بود.', false);
        return;
      }
      const now = new Date().toISOString();
      const cleanCaption =
        img.caption && !/\.(jpe?g|png|webp|gif|bmp|heic)$/i.test(img.caption.trim())
          ? img.caption.trim()
          : 'تصویر گلزار شهدا';
      await addActivity({
        entityType: 'document',
        entityId: img.id,
        action: 'حذف',
        summary: `حذف تصویر گلزار شهدا: ${cleanCaption}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('تصویر گلزار شهدا حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const saveBudget = useCallback(
    async (budget: ProjectBudget, projectTitle: string) => {
      const now = new Date().toISOString();
      const record: ProjectBudget = {
        ...budget,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('budgets', record);
      if (!ok) {
        notifySave('ذخیره اطلاعات بودجه ناموفق بود.', false);
        return;
      }
      await addActivity({
        entityType: 'budget',
        entityId: record.id,
        action: 'ویرایش',
        summary: `تغییر اطلاعات بودجه و اعتبارات پروژه: ${projectTitle}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('اطلاعات بودجه با موفقیت ذخیره شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const savePayment = useCallback(
    async (payment: PaymentRecord, isNew: boolean, projectTitle: string) => {
      const now = new Date().toISOString();
      const hasValidVoucher =
        Boolean(payment.voucherNumber?.trim()) && payment.hasValidVoucher !== false;
      const record: PaymentRecord = {
        ...payment,
        hasValidVoucher,
        paymentStatus:
          payment.paymentStatus ?? (hasValidVoucher ? 'پرداخت قطعی' : 'ثبت‌شده'),
        createdAt: isNew ? now : payment.createdAt,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('payments', record);
      if (!ok) {
        notifySave('ثبت پرداخت در حافظه محلی ناموفق بود.', false);
        return;
      }
      const event: FinancialEvent = {
        id: generateId('fev'),
        projectId: record.projectId,
        eventType: isNew ? 'payment_recorded' : 'payment_amended',
        eventDate: record.date || now.slice(0, 10),
        amount: record.amount,
        statementId: record.statementId,
        paymentId: record.id,
        voucherNumber: record.voucherNumber,
        originalEventId: record.originalEventId,
        reason: record.overpaymentOverrideReason || record.description || undefined,
        isValid: hasValidVoucher && record.paymentStatus !== 'باطل‌شده',
        createdAt: now,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      await putEntity('financialEvents', event);
      await addActivity({
        entityType: 'payment',
        entityId: record.id,
        action: 'پرداخت',
        summary: `ثبت پرداخت (${record.voucherNumber || 'بدون شماره سند'}) برای پروژه ${projectTitle}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('سند پرداخت با موفقیت ثبت شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const reverseOrAmendPayment = useCallback(
    async (
      payment: PaymentRecord,
      options: {
        mode: 'reverse' | 'amend';
        reason: string;
        projectTitle: string;
        replacement?: Omit<
          PaymentRecord,
          'id' | 'createdAt' | 'updatedAt' | 'updatedByDevice'
        >;
      }
    ) => {
      const now = new Date().toISOString();
      const trimmedReason = options.reason.trim();
      if (!trimmedReason) {
        throw new Error('ثبت علت ابطال یا اصلاح پرداخت الزامی است.');
      }

      const voidedRecord: PaymentRecord = {
        ...payment,
        paymentStatus: 'باطل‌شده',
        hasValidVoucher: false,
        reversalReason: trimmedReason,
        reversedAt: now,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      await putEntity('payments', voidedRecord);

      const reversalEvent: FinancialEvent = {
        id: generateId('fev'),
        projectId: payment.projectId,
        eventType: 'payment_reversed',
        eventDate: now.slice(0, 10),
        amount: -Math.abs(payment.amount || 0),
        statementId: payment.statementId,
        paymentId: payment.id,
        voucherNumber: payment.voucherNumber,
        originalEventId: payment.id,
        reason: trimmedReason,
        isValid: true,
        createdAt: now,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      await putEntity('financialEvents', reversalEvent);

      if (options.mode === 'amend' && options.replacement) {
        const hasValidVoucher =
          Boolean(options.replacement.voucherNumber?.trim()) &&
          options.replacement.hasValidVoucher !== false;
        const amendedRecord: PaymentRecord = {
          ...options.replacement,
          id: generateId('pay'),
          originalEventId: payment.id,
          hasValidVoucher,
          paymentStatus: hasValidVoucher ? 'اصلاح‌شده' : 'ثبت‌شده',
          createdAt: now,
          updatedAt: now,
          updatedByDevice: deviceId,
        };
        await putEntity('payments', amendedRecord);

        const amendEvent: FinancialEvent = {
          id: generateId('fev'),
          projectId: amendedRecord.projectId,
          eventType: 'payment_amended',
          eventDate: amendedRecord.date || now.slice(0, 10),
          amount: amendedRecord.amount,
          statementId: amendedRecord.statementId,
          paymentId: amendedRecord.id,
          voucherNumber: amendedRecord.voucherNumber,
          originalEventId: payment.id,
          reason: trimmedReason,
          isValid: hasValidVoucher,
          createdAt: now,
          updatedAt: now,
          updatedByDevice: deviceId,
        };
        await putEntity('financialEvents', amendEvent);
      }

      await addActivity({
        entityType: 'payment',
        entityId: payment.id,
        action: 'ویرایش',
        summary: `${options.mode === 'amend' ? 'اصلاح با حفظ سابقه' : 'ابطال سند'} پرداخت ${payment.voucherNumber || payment.id} (${options.projectTitle}) — علت: ${trimmedReason}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave(
        options.mode === 'amend'
          ? 'پرداخت اصلاح‌شده با حفظ سند قبلی ثبت شد.'
          : 'پرداخت با حفظ سابقه در دفتر رویدادها ابطال شد.',
        true
      );
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const deletePayment = useCallback(
    async (payment: PaymentRecord) => {
      const ok = await deleteEntity('payments', payment.id);
      if (!ok) return;
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'payment',
        entityId: payment.id,
        action: 'حذف',
        summary: `حذف رکورد پرداخت ${payment.voucherNumber || payment.id}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('رکورد پرداخت حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const saveProposal = useCallback(
    async (proposal: BudgetProposal, isNew: boolean) => {
      const now = new Date().toISOString();
      const record: BudgetProposal = {
        ...proposal,
        createdAt: isNew ? now : proposal.createdAt,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('proposals', record);
      if (!ok) return;
      await addActivity({
        entityType: 'proposal',
        entityId: record.id,
        action: isNew ? 'ثبت' : 'ویرایش',
        summary: `${isNew ? 'ثبت پیشنهاد بودجه' : 'ویرایش پیشنهاد بودجه'}: ${record.title}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('پیشنهاد بودجه ذخیره شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const deleteProposal = useCallback(
    async (proposal: BudgetProposal) => {
      const ok = await deleteEntity('proposals', proposal.id);
      if (!ok) return;
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'proposal',
        entityId: proposal.id,
        action: 'حذف',
        summary: `حذف پیشنهاد بودجه: ${proposal.title}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('پیشنهاد بودجه حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const saveAction = useCallback(
    async (action: ActionItem, isNew: boolean) => {
      const now = new Date().toISOString();
      const record: ActionItem = {
        ...action,
        createdAt: isNew ? now : action.createdAt,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('actions', record);
      if (!ok) {
        notifySave('ثبت اقدام ناموفق بود.', false);
        return;
      }
      await addActivity({
        entityType: 'action',
        entityId: record.id,
        action: isNew ? 'ثبت' : 'ویرایش',
        summary: `${isNew ? 'ثبت اقدام جدید' : 'به‌روزرسانی اقدام'}: ${record.title}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave(isNew ? 'اقدام جدید با موفقیت ثبت شد.' : 'تغییرات اقدام ذخیره شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const deleteAction = useCallback(
    async (action: ActionItem) => {
      const ok = await deleteEntity('actions', action.id);
      if (!ok) return;
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'action',
        entityId: action.id,
        action: 'حذف',
        summary: `حذف اقدام: ${action.title}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('اقدام حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const saveDocument = useCallback(
    async (doc: DocumentItem, isNew: boolean) => {
      const now = new Date().toISOString();
      const linkedProject = doc.projectId
        ? state.projects.find((p) => p.id === doc.projectId)
        : undefined;
      const ensuredSystemNumber =
        doc.systemDocumentNumber?.trim() ||
        generateSystemDocumentNumber({
          project: linkedProject,
          categoryOrCode: doc.category,
          existingDocuments: state.documents,
          existingFormSubmissions: state.formSubmissions,
          excludeId: doc.id,
        });
      const record: DocumentItem = {
        ...doc,
        systemDocumentNumber: ensuredSystemNumber,
        createdAt: isNew ? now : doc.createdAt,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('documents', record);
      if (!ok) {
        notifySave('ذخیره سند ناموفق بود.', false);
        return;
      }
      await addActivity({
        entityType: 'document',
        entityId: record.id,
        action: isNew ? 'ثبت' : 'ویرایش',
        summary: `${isNew ? 'ثبت' : 'اصلاح'} ${record.category}: ${record.subject} (${ensuredSystemNumber})`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave(`${record.category} با موفقیت ذخیره شد.`, true);
    },
    [deviceId, notifySave, refresh, state.documents, state.formSubmissions, state.projects, touchLastSaved]
  );

  const deleteDocument = useCallback(
    async (doc: DocumentItem) => {
      const ok = await deleteEntity('documents', doc.id);
      if (!ok) return;
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'document',
        entityId: doc.id,
        action: 'حذف',
        summary: `حذف سند: ${doc.subject}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('سند حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const saveProgressStatement = useCallback(
    async (statement: ProgressStatement, isNew: boolean) => {
      const now = new Date().toISOString();
      const prev = state.progressStatements.find((s) => s.id === statement.id);
      const historyEntry = {
        id: generateId('shist'),
        timestamp: now,
        actor: state.settings.deviceName || 'کاربر دفتر فنی',
        summary: isNew
          ? `ثبت صورت‌وضعیت شماره ${statement.statementNumber} (${statement.statementType})`
          : prev && prev.status !== statement.status
            ? `به‌روزرسانی صورت‌وضعیت شماره ${statement.statementNumber} و تغییر وضعیت از «${prev.status}» به «${statement.status}»`
            : `ویرایش و تکمیل صورت‌وضعیت شماره ${statement.statementNumber}`,
        statusBefore: prev?.status,
        statusAfter: statement.status,
      };
      const record: ProgressStatement = {
        ...statement,
        history: [...(statement.history ?? []), historyEntry],
        createdAt: isNew ? now : statement.createdAt,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      let ok = false;
      try {
        ok = await saveProgressStatementWithGuard(record);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'خطا در کنترل تکراری‌بودن شماره صورت‌وضعیت';
        notifySave(msg, false);
        throw err;
      }
      if (!ok) {
        notifySave('ذخیره فرم رسیدگی به صورت‌وضعیت ناموفق بود.', false);
        throw new Error('ProgressStatement save failed');
      }

      if (isNew || (prev && prev.status !== record.status)) {
        const eventType: FinancialEventType =
          record.status === 'ارجاع مالی' || record.status === 'پرداخت‌شده' || record.status === 'مختومه'
            ? 'statement_finance_referred'
            : record.status === 'تأیید فنی'
              ? 'statement_approved'
              : 'statement_submitted';
        await putEntity('financialEvents', {
          id: generateId('fev'),
          projectId: record.projectId,
          eventType,
          eventDate: record.receiptDate || now.slice(0, 10),
          amount: record.netPayableAmount,
          statementId: record.id,
          documentNumber: record.statementNumber,
          isValid: record.status !== 'متوقف',
          createdAt: now,
          updatedAt: now,
          updatedByDevice: deviceId,
        });
      }

      await addActivity({
        entityType: 'document',
        entityId: record.id,
        action: isNew ? 'ثبت' : 'ویرایش',
        summary: `${isNew ? 'ثبت' : 'ویرایش'} صورت‌وضعیت شماره ${record.statementNumber} (${record.projectTitle}) — وضعیت: ${record.status}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave(
        isNew
          ? 'فرم رسیدگی به صورت‌وضعیت با موفقیت ذخیره شد.'
          : 'تغییرات صورت‌وضعیت با موفقیت ثبت و ذخیره شد.',
        true
      );
      return record;
    },
    [deviceId, notifySave, refresh, state.progressStatements, state.settings.deviceName, touchLastSaved]
  );

  const deleteProgressStatement = useCallback(
    async (statement: ProgressStatement) => {
      const ok = await deleteEntity('progressStatements', statement.id);
      if (!ok) return;
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'document',
        entityId: statement.id,
        action: 'حذف',
        summary: `حذف صورت‌وضعیت شماره ${statement.statementNumber} (${statement.projectTitle})`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('صورت‌وضعیت حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const addAttachment = useCallback(
    async (
      file: File,
      refs: {
        projectId?: string;
        documentId?: string;
        formSubmissionId?: string;
        actionId?: string;
        statementId?: string;
        paymentId?: string;
        amendmentId?: string;
        documentType?: string;
        documentNumber?: string;
        documentDate?: string;
        senderOrIssuer?: string;
        notes?: string;
        receivedDate?: string;
        reviewStatus?: AttachmentRecord['reviewStatus'];
      }
    ): Promise<AttachmentRecord> => {
      const now = new Date().toISOString();
      const record: AttachmentRecord = {
        id: generateId('att'),
        fileName: file.name,
        mimeType: inferMimeTypeFromFileName(file.name, file.type),
        size: file.size,
        data: file,
        projectId: refs.projectId,
        documentId: refs.documentId,
        formSubmissionId: refs.formSubmissionId,
        actionId: refs.actionId,
        statementId: refs.statementId,
        paymentId: refs.paymentId,
        amendmentId: refs.amendmentId,
        documentType: refs.documentType,
        documentNumber: refs.documentNumber,
        documentDate: refs.documentDate,
        senderOrIssuer: refs.senderOrIssuer,
        notes: refs.notes,
        receivedDate: refs.receivedDate,
        reviewStatus: refs.reviewStatus ?? 'در انتظار بررسی',
        createdAt: now,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('attachments', record);
      if (!ok) {
        notifySave('ذخیره فایل پیوست ناموفق بود.', false);
        throw new Error('Attachment save failed');
      }
      await syncAttachmentToDesktopDisk(record.id, file.name, file);
      await addActivity({
        entityType: 'document',
        entityId: record.id,
        action: 'ثبت',
        summary: `ذخیره پیوست محلی: ${file.name}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('فایل پیوست در حافظه محلی ذخیره شد.', true);
      return record;
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const linkExistingAttachment = useCallback(
    async (
      attachmentId: string,
      updates: Partial<
        Pick<
          AttachmentRecord,
          | 'projectId'
          | 'documentId'
          | 'formSubmissionId'
          | 'actionId'
          | 'statementId'
          | 'paymentId'
          | 'amendmentId'
          | 'documentType'
          | 'documentNumber'
          | 'documentDate'
          | 'senderOrIssuer'
          | 'notes'
          | 'receivedDate'
          | 'reviewStatus'
        >
      >
    ) => {
      const existing = state.attachments.find((a) => a.id === attachmentId);
      if (!existing) return null;
      const now = new Date().toISOString();
      const updated: AttachmentRecord = {
        ...existing,
        ...updates,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('attachments', updated);
      if (ok) {
        await touchLastSaved(now);
        await refresh();
      }
      return updated;
    },
    [deviceId, refresh, state.attachments, touchLastSaved]
  );

  const deleteAttachment = useCallback(
    async (att: AttachmentRecord) => {
      const ok = await deleteEntity('attachments', att.id);
      if (!ok) return;
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'document',
        entityId: att.id,
        action: 'حذف',
        summary: `حذف پیوست: ${att.fileName}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('پیوست حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const savePerson = useCallback(
    async (person: Person, isNew: boolean) => {
      const now = new Date().toISOString();
      const record: Person = {
        ...person,
        createdAt: isNew ? now : person.createdAt,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('people', record);
      if (!ok) return;
      await addActivity({
        entityType: 'person',
        entityId: record.id,
        action: isNew ? 'ثبت' : 'ویرایش',
        summary: `${isNew ? 'افزودن شخص' : 'ویرایش شخص'}: ${record.fullName} (${record.roleTitle})`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('اطلاعات شخص ذخیره شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const findOrCreatePerson = useCallback(
    async (fullName: string, roleTitle: string, department = 'پیمانکاری / پروژه'): Promise<Person | null> => {
      const trimmed = fullName.trim();
      if (!trimmed) return null;
      const matched = findPersonMatch(state.people, trimmed);
      if (matched) return matched;
      const now = new Date().toISOString();
      const created: Person = {
        id: generateId('per'),
        fullName: trimmed,
        roleTitle: roleTitle || 'طرف قرارداد / عامل اجرایی',
        department,
        active: true,
        createdAt: now,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('people', created);
      if (!ok) return null;
      await refresh();
      return created;
    },
    [deviceId, refresh, state.people]
  );

  const saveFormTemplate = useCallback(
    async (template: FormTemplate, isNew: boolean) => {
      const now = new Date().toISOString();
      const record: FormTemplate = {
        ...template,
        createdAt: isNew ? now : template.createdAt,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('formTemplates', record);
      if (!ok) return;
      await addActivity({
        entityType: 'form',
        entityId: record.id,
        action: isNew ? 'ثبت' : 'ویرایش',
        summary: `${isNew ? 'ایجاد قالب فرم' : 'ثبت نسخه جدید فرم'}: ${record.title} (نسخه ${record.version})`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('قالب فرم ذخیره شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const deleteFormTemplate = useCallback(
    async (template: FormTemplate) => {
      const ok = await deleteEntity('formTemplates', template.id);
      if (!ok) return;
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'form',
        entityId: template.id,
        action: 'حذف',
        summary: `حذف قالب فرم: ${template.title}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('قالب فرم حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const saveFormSubmission = useCallback(
    async (submission: FormSubmission, isNew: boolean) => {
      const now = new Date().toISOString();
      const record: FormSubmission = {
        ...submission,
        createdAt: isNew ? now : submission.createdAt,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      const ok = await putEntity('formSubmissions', record);
      if (!ok) return;
      await addActivity({
        entityType: 'form',
        entityId: record.id,
        action: isNew ? 'ثبت' : 'ویرایش',
        summary: `${isNew ? 'ثبت فرم' : 'اصلاح فرم'}: ${record.templateTitle}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('فرم تکمیل‌شده با موفقیت ذخیره شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const deleteFormSubmission = useCallback(
    async (submission: FormSubmission) => {
      const ok = await deleteEntity('formSubmissions', submission.id);
      if (!ok) return;
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'form',
        entityId: submission.id,
        action: 'حذف',
        summary: `حذف فرم تکمیل‌شده: ${submission.templateTitle}`,
        deviceId,
      });
      await touchLastSaved(now);
      await refresh();
      notifySave('فرم حذف شد.', true);
    },
    [deviceId, notifySave, refresh, touchLastSaved]
  );

  const saveSettings = useCallback(
    async (next: AppSettings) => {
      const now = new Date().toISOString();
      const updated: AppSettings = {
        ...next,
        lastSavedAt: now,
        updatedAt: now,
      };
      const ok = await putEntity('settings', updated);
      await refresh();
      if (ok) notifySave('تنظیمات در حافظه محلی ذخیره شد.', true);
    },
    [notifySave, refresh]
  );

  const markBackupVerified = useCallback((savedAt: string) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        lastBackupAt: savedAt,
        updatedAt: savedAt,
      },
    }));
  }, []);

  const recordImportActivity = useCallback(
    async (summary: string) => {
      const now = new Date().toISOString();
      await addActivity({
        entityType: 'sync',
        entityId: generateId('jsonimp'),
        action: 'همگام‌سازی',
        summary,
        deviceId,
      });
      await touchLastSaved(now);
      notifySave('اطلاعات تأییدشده از فایل JSON در دستگاه ذخیره شد.', true);
    },
    [deviceId, notifySave, touchLastSaved]
  );

  const loadSampleDataNow = useCallback(async () => {
    await seedSampleRecords(deviceId);
    await refresh();
  }, [deviceId, refresh]);

  const removeSampleDataNow = useCallback(async () => {
    const count = await clearSampleRecords(deviceId);
    await refresh();
    return count;
  }, [deviceId, refresh]);

  const removeSampleDataSafeNow = useCallback(
    async (includeLinkedAttachments = true) => {
      const res = await clearSampleRecordsSafe(deviceId, { includeLinkedAttachments });
      await refresh();
      return res;
    },
    [deviceId, refresh]
  );

  const wipeAllDataSafeNow = useCallback(
    async (preserveReferenceTemplates = true) => {
      const res = await wipeAllUserDataSafe(deviceId, { preserveReferenceTemplates });
      await refresh();
      return res;
    },
    [deviceId, refresh]
  );

  const rollbackToSnapshot = useCallback(
    async (snapshotId: string) => {
      const ok = await restoreFromSnapshot(snapshotId, deviceId);
      await refresh();
      if (ok) notifySave('بازگشت به وضعیت قبلی با موفقیت انجام شد.', true);
      return ok;
    },
    [deviceId, notifySave, refresh]
  );

  const asSampleCheck = (item: unknown) =>
    isLegacyOrSampleRecord(item as Record<string, unknown>);

  const hasSampleData =
    state.projects.some(asSampleCheck) ||
    state.budgets.some(asSampleCheck) ||
    state.payments.some(asSampleCheck) ||
    state.financialEvents.some(asSampleCheck) ||
    state.proposals.some(asSampleCheck) ||
    state.actions.some(asSampleCheck) ||
    state.documents.some(asSampleCheck) ||
    state.progressStatements.some(asSampleCheck) ||
    state.people.some(asSampleCheck) ||
    state.formSubmissions.some(asSampleCheck);

  return {
    ...state,
    toast,
    dismissToast: () => setToast(null),
    hasUnsavedChanges,
    setHasUnsavedChanges,
    hasSampleData,
    refresh,
    saveProject,
    deleteProject,
    saveProjectImage,
    deleteProjectImage,
    saveProjectGalleryImage,
    updateProjectGalleryImage,
    deleteProjectGalleryImage,
    saveGolzarImage,
    deleteGolzarImage,
    saveBudget,
    savePayment,
    reverseOrAmendPayment,
    deletePayment,
    saveProposal,
    deleteProposal,
    saveAction,
    deleteAction,
    saveDocument,
    deleteDocument,
    saveProgressStatement,
    deleteProgressStatement,
    addAttachment,
    linkExistingAttachment,
    deleteAttachment,
    savePerson,
    findOrCreatePerson,
    saveFormTemplate,
    deleteFormTemplate,
    saveFormSubmission,
    deleteFormSubmission,
    saveSettings,
    markBackupVerified,
    recordImportActivity,
    loadSampleDataNow,
    removeSampleDataNow,
    removeSampleDataSafeNow,
    wipeAllDataSafeNow,
    rollbackToSnapshot,
  };
}

export type AppStore = ReturnType<typeof useAppStore>;
