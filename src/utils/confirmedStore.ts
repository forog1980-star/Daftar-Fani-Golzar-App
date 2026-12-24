import type { AppStore } from '../hooks/useAppStore';
import type { AppSettings } from '../types';
import { ConfirmCancelledError, requestGlobalConfirm } from './globalConfirm';

const AUTO_SETTINGS_KEYS = new Set<keyof AppSettings>(['lastBackupAt', 'lastSyncAt']);

function isOnlyAutoSettingsChange(prev: AppSettings, next: AppSettings): boolean {
  const keys = new Set<keyof AppSettings>([
    ...(Object.keys(prev) as (keyof AppSettings)[]),
    ...(Object.keys(next) as (keyof AppSettings)[]),
  ]);
  for (const key of keys) {
    if (AUTO_SETTINGS_KEYS.has(key)) continue;
    if (JSON.stringify(prev[key]) !== JSON.stringify(next[key])) {
      return false;
    }
  }
  return true;
}

/**
 * Wraps every user-facing mutation method on AppStore with a centered confirmation
 * modal requiring explicit acknowledgement before applying any create, update, or delete.
 * Locked `useAppStore.ts` remains completely untouched.
 */
export function createConfirmedStore(store: AppStore): AppStore {
  return {
    ...store,

    saveProject: async (project, isNew) => {
      const ok = await requestGlobalConfirm({
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت پروژه جدید' : 'تأیید اعمال تغییر در پروژه',
        message: isNew
          ? `آیا ثبت پروژه جدید «${project.title}» با اطلاعات واردشده را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات در اطلاعات پروژه «${project.title}» را تأیید می‌کنید؟`,
      });
      if (!ok) return project;
      return store.saveProject(project, isNew);
    },

    deleteProject: async (project) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف پروژه',
        message: `آیا از حذف پروژه «${project.title}» و تصاویر وابسته به آن اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteProject(project);
    },

    saveProjectImage: async (projectId, projectTitle, img) => {
      const ok = await requestGlobalConfirm({
        kind: 'update',
        title: 'تأیید ثبت تصویر پروژه',
        message: `آیا ثبت یا جایگزینی تصویر شاخص پروژه «${projectTitle}» را تأیید می‌کنید؟`,
      });
      if (!ok) return false;
      return store.saveProjectImage(projectId, projectTitle, img);
    },

    deleteProjectImage: async (projectId, projectTitle) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف تصویر پروژه',
        message: `آیا از حذف تصویر شاخص پروژه «${projectTitle}» اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteProjectImage(projectId, projectTitle);
    },

    saveProjectGalleryImage: async (projectId, projectTitle, img) => {
      const ok = await requestGlobalConfirm({
        kind: 'create',
        title: 'تأیید افزودن تصویر به گالری',
        message: `آیا افزودن تصویر جدید به گالری پروژه «${projectTitle}» را تأیید می‌کنید؟`,
      });
      if (!ok) return false;
      return store.saveProjectGalleryImage(projectId, projectTitle, img);
    },

    updateProjectGalleryImage: async (img, patch) => {
      const ok = await requestGlobalConfirm({
        kind: 'update',
        title: 'تأیید تغییر مشخصات تصویر گالری',
        message: `آیا ذخیره تغییرات تصویر گالری پروژه را تأیید می‌کنید؟`,
      });
      if (!ok) return false;
      return store.updateProjectGalleryImage(img, patch);
    },

    deleteProjectGalleryImage: async (img, projectTitle) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف تصویر از گالری',
        message: `آیا از حذف این تصویر از گالری پروژه «${projectTitle}» اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteProjectGalleryImage(img, projectTitle);
    },

    saveGolzarImage: async (img, isNew) => {
      const ok = await requestGlobalConfirm({
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت تصویر' : 'تأیید تغییر اطلاعات تصویر',
        message: isNew
          ? `آیا افزودن تصویر جدید «${img.caption || 'تصویر جدید'}» به گالری را تأیید می‌کنید؟`
          : `آیا ذخیره تغییرات تصویر «${img.caption || img.id}» را تأیید می‌کنید؟`,
      });
      if (!ok) return false;
      return store.saveGolzarImage(img, isNew);
    },

    deleteGolzarImage: async (img) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف تصویر',
        message: `آیا از حذف تصویر «${img.caption || img.id}» اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteGolzarImage(img);
    },

    saveBudget: async (budget, projectTitle) => {
      const ok = await requestGlobalConfirm({
        kind: 'update',
        title: 'تأیید ثبت یا تغییر اعتبار پروژه',
        message: `آیا اعمال تغییرات بودجه و اعتبار برای پروژه «${projectTitle}» را تأیید می‌کنید؟`,
      });
      if (!ok) return;
      return store.saveBudget(budget, projectTitle);
    },

    savePayment: async (payment, isNew, projectTitle) => {
      const ok = await requestGlobalConfirm({
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت پرداخت' : 'تأیید تغییر سند پرداخت',
        message: isNew
          ? `آیا ثبت سند پرداخت جدید برای پروژه «${projectTitle}» را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات روی سند پرداخت پروژه «${projectTitle}» را تأیید می‌کنید؟`,
      });
      if (!ok) return;
      return store.savePayment(payment, isNew, projectTitle);
    },

    reverseOrAmendPayment: async (payment, options) => {
      const ok = await requestGlobalConfirm({
        kind: options.mode === 'reverse' ? 'delete' : 'update',
        title: options.mode === 'reverse' ? 'تأیید ابطال پرداخت' : 'تأیید اصلاح و ثبت پرداخت جایگزین',
        message:
          options.mode === 'reverse'
            ? `آیا ابطال سند پرداخت پروژه «${options.projectTitle}» با علت «${options.reason}» را تأیید می‌کنید؟`
            : `آیا اصلاح سند پرداخت پروژه «${options.projectTitle}» و ثبت سند جایگزین با علت «${options.reason}» را تأیید می‌کنید؟`,
        danger: options.mode === 'reverse',
      });
      if (!ok) return;
      return store.reverseOrAmendPayment(payment, options);
    },

    deletePayment: async (payment) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف پرداخت',
        message: `آیا از حذف سند پرداخت به شماره «${payment.voucherNumber || payment.id}» اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deletePayment(payment);
    },

    saveProposal: async (proposal, isNew) => {
      const ok = await requestGlobalConfirm({
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت پیشنهاد بودجه' : 'تأیید تغییر پیشنهاد بودجه',
        message: isNew
          ? `آیا ثبت پیشنهاد بودجه «${proposal.title}» را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات در پیشنهاد بودجه «${proposal.title}» را تأیید می‌کنید؟`,
      });
      if (!ok) return;
      return store.saveProposal(proposal, isNew);
    },

    deleteProposal: async (proposal) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف پیشنهاد بودجه',
        message: `آیا از حذف پیشنهاد بودجه «${proposal.title}» اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteProposal(proposal);
    },

    saveAction: async (action, isNew) => {
      const ok = await requestGlobalConfirm({
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت اقدام جدید' : 'تأیید تغییر اطلاعات اقدام',
        message: isNew
          ? `آیا ثبت اقدام «${action.title}» را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات در اقدام «${action.title}» را تأیید می‌کنید؟`,
      });
      if (!ok) return;
      return store.saveAction(action, isNew);
    },

    deleteAction: async (action) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف اقدام',
        message: `آیا از حذف اقدام «${action.title}» اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteAction(action);
    },

    saveDocument: async (doc, isNew) => {
      const ok = await requestGlobalConfirm({
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت سند یا مکاتبه' : 'تأیید تغییر سند یا مکاتبه',
        message: isNew
          ? `آیا ثبت سند «${doc.subject}» را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات در سند «${doc.subject}» را تأیید می‌کنید؟`,
      });
      if (!ok) return;
      return store.saveDocument(doc, isNew);
    },

    deleteDocument: async (doc) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف سند یا مکاتبه',
        message: `آیا از حذف سند «${doc.subject}» اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteDocument(doc);
    },

    saveProgressStatement: async (statement, isNew) => {
      const ok = await requestGlobalConfirm({
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت صورت‌وضعیت' : 'تأیید تغییر صورت‌وضعیت',
        message: isNew
          ? `آیا ثبت صورت‌وضعیت «${statement.projectTitle || statement.statementNumber || ''}» را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات در صورت‌وضعیت «${statement.projectTitle || statement.statementNumber || ''}» را تأیید می‌کنید؟`,
      });
      if (!ok) return statement;
      return store.saveProgressStatement(statement, isNew);
    },

    deleteProgressStatement: async (statement) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف صورت‌وضعیت',
        message: `آیا از حذف صورت‌وضعیت «${statement.projectTitle || statement.statementNumber || ''}» اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteProgressStatement(statement);
    },

    addAttachment: async (file, meta) => {
      const ok = await requestGlobalConfirm({
        kind: 'create',
        title: 'تأیید افزودن فایل پیوست',
        message: `آیا بارگذاری و ثبت فایل «${file.name}» را تأیید می‌کنید؟`,
      });
      if (!ok) {
        throw new ConfirmCancelledError();
      }
      return store.addAttachment(file, meta);
    },

    linkExistingAttachment: async (attachmentId, meta) => {
      const ok = await requestGlobalConfirm({
        kind: 'update',
        title: 'تأیید تغییر یا پیوند پیوست',
        message: 'آیا اعمال تغییرات و پیوند این فایل پیوست را تأیید می‌کنید؟',
      });
      if (!ok) return null;
      return store.linkExistingAttachment(attachmentId, meta);
    },

    deleteAttachment: async (att) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف فایل پیوست',
        message: `آیا از حذف فایل «${att.fileName}» از حافظه محلی اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteAttachment(att);
    },

    savePerson: async (person, isNew) => {
      const ok = await requestGlobalConfirm({
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت شخص جدید' : 'تأیید تغییر اطلاعات شخص',
        message: isNew
          ? `آیا ثبت مشخصات «${person.fullName}» را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات در اطلاعات «${person.fullName}» را تأیید می‌کنید؟`,
      });
      if (!ok) return;
      return store.savePerson(person, isNew);
    },

    findOrCreatePerson: async (fullName, roleTitle, department) => {
      const trimmed = fullName.trim();
      if (!trimmed) return null;
      const existing = store.people.find(
        (p) => p.fullName.trim().toLowerCase() === trimmed.toLowerCase()
      );
      if (existing) {
        return store.findOrCreatePerson(fullName, roleTitle, department);
      }
      const ok = await requestGlobalConfirm({
        kind: 'create',
        title: 'تأیید ثبت شخص جدید',
        message: `آیا ثبت فرد جدید «${trimmed}» با سمت «${roleTitle}» را تأیید می‌کنید؟`,
      });
      if (!ok) return null;
      return store.findOrCreatePerson(fullName, roleTitle, department);
    },

    saveFormTemplate: async (template, isNew) => {
      const ok = await requestGlobalConfirm({
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت قالب فرم' : 'تأیید تغییر قالب فرم',
        message: isNew
          ? `آیا ثبت قالب فرم «${template.title}» را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات در قالب فرم «${template.title}» را تأیید می‌کنید؟`,
      });
      if (!ok) return;
      return store.saveFormTemplate(template, isNew);
    },

    deleteFormTemplate: async (template) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف قالب فرم',
        message: `آیا از حذف قالب فرم «${template.title}» اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteFormTemplate(template);
    },

    saveFormSubmission: async (submission, isNew) => {
      const ok = await requestGlobalConfirm({
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت فرم تکمیل‌شده' : 'تأیید تغییر فرم تکمیل‌شده',
        message: isNew
          ? `آیا ثبت فرم «${submission.templateTitle}» را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات در فرم «${submission.templateTitle}» (شماره ${submission.submissionNumber || '—'}) را تأیید می‌کنید؟`,
      });
      if (!ok) return;
      return store.saveFormSubmission(submission, isNew);
    },

    deleteFormSubmission: async (submission) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف فرم تکمیل‌شده',
        message: `آیا از حذف فرم «${submission.templateTitle}» به شماره ${submission.submissionNumber || '—'} اطمینان دارید؟`,
        danger: true,
      });
      if (!ok) return;
      return store.deleteFormSubmission(submission);
    },

    saveSettings: async (next) => {
      if (isOnlyAutoSettingsChange(store.settings, next)) {
        return store.saveSettings(next);
      }
      const ok = await requestGlobalConfirm({
        kind: 'update',
        title: 'تأیید تغییر تنظیمات نرم‌افزار',
        message: 'آیا اعمال و ذخیره این تغییرات در تنظیمات نرم‌افزار را تأیید می‌کنید؟',
      });
      if (!ok) return;
      return store.saveSettings(next);
    },

    loadSampleDataNow: async () => {
      const ok = await requestGlobalConfirm({
        kind: 'create',
        title: 'تأیید بارگذاری داده‌های نمونه',
        message: 'آیا افزودن رکوردهای نمونه آزمایشی به پایگاه داده را تأیید می‌کنید؟',
      });
      if (!ok) return;
      return store.loadSampleDataNow();
    },

    removeSampleDataNow: async () => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید حذف داده‌های نمونه',
        message: 'آیا حذف تمام رکوردهای نمونه آزمایشی را تأیید می‌کنید؟',
        danger: true,
      });
      if (!ok) return 0;
      return store.removeSampleDataNow();
    },

    removeSampleDataSafeNow: async (includeLinkedAttachments = true) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید پاکسازی ایمن داده‌های نمونه',
        message: 'آیا پاکسازی داده‌های نمونه آزمایشی از این دستگاه را تأیید می‌کنید؟',
        danger: true,
      });
      if (!ok) return { removed: 0, removedAttachments: 0, snapshotId: '' };
      return store.removeSampleDataSafeNow(includeLinkedAttachments);
    },

    wipeAllDataSafeNow: async (preserveReferenceTemplates = true) => {
      const ok = await requestGlobalConfirm({
        kind: 'delete',
        title: 'تأیید پاکسازی کامل داده‌های عملیاتی',
        message: 'آیا پاکسازی کامل رکوردهای عملیاتی از این دستگاه را تأیید می‌کنید؟',
        danger: true,
      });
      if (!ok) {
        return {
          removedTotal: 0,
          snapshotId: '',
        };
      }
      return store.wipeAllDataSafeNow(preserveReferenceTemplates);
    },

    rollbackToSnapshot: async (snapshotId) => {
      const ok = await requestGlobalConfirm({
        kind: 'update',
        title: 'تأیید بازگشت به وضعیت قبلی',
        message: 'آیا بازگرداندن داده‌های فعلی به نقطه بازگشت انتخاب‌شده را تأیید می‌کنید؟',
        danger: true,
      });
      if (!ok) return false;
      return store.rollbackToSnapshot(snapshotId);
    },
  };
}
