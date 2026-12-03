import {
  ActionItem,
  AppSettings,
  BudgetProposal,
  DocumentItem,
  FormSubmission,
  FormTemplate,
  PaymentRecord,
  Person,
  Project,
  ProjectBudget,
  ProjectStage,
} from '../types';
import { getDefaultDeviceName, getOrCreateDeviceId } from '../utils/format';

// Complete 18-stage catalog per Section 8
export const MASTER_STAGE_CATALOG: Array<{ key: string; title: string }> = [
  { key: 'approval_notification', title: 'تصویب و ابلاغ پروژه' },
  { key: 'technical_specs', title: 'تهیه اطلاعات و مشخصات فنی' },
  { key: 'official_appraisal', title: 'کارشناسی رسمی' },
  { key: 'setad_registration', title: 'ثبت در سامانه ستاد' },
  { key: 'tender_winner', title: 'مناقصه و تعیین برنده' },
  { key: 'work_order_issue', title: 'ابلاغ دستورکار' },
  { key: 'site_handover', title: 'تحویل محل و تجهیز کارگاه' },
  { key: 'execution', title: 'اجرای کار' },
  { key: 'supervision_minor_orders', title: 'نظارت و دستورکارهای جزئی' },
  { key: 'work_completion_minutes', title: 'صورتجلسه انجام کار' },
  { key: 'statement_submission', title: 'ارائه صورت‌وضعیت' },
  { key: 'technical_financial_review', title: 'رسیدگی فنی و مالی' },
  { key: 'payment', title: 'پرداخت' },
  { key: 'temporary_handover', title: 'تحویل موقت' },
  { key: 'final_statement', title: 'صورت‌وضعیت قطعی' },
  { key: 'insurance_clearance', title: 'مفاصاحساب بیمه' },
  { key: 'final_handover', title: 'تحویل قطعی' },
  { key: 'completion_announcement', title: 'اعلام پایان کار' },
];

export const DEFAULT_PROCESS_TEMPLATES: Record<string, string[]> = {
  عمرانی: MASTER_STAGE_CATALOG.map((s) => s.key),
  بهسازی: [
    'approval_notification',
    'technical_specs',
    'official_appraisal',
    'setad_registration',
    'work_order_issue',
    'site_handover',
    'execution',
    'supervision_minor_orders',
    'work_completion_minutes',
    'statement_submission',
    'technical_financial_review',
    'payment',
    'temporary_handover',
    'final_handover',
    'completion_announcement',
  ],
  مرمت: [
    'approval_notification',
    'technical_specs',
    'official_appraisal',
    'work_order_issue',
    'site_handover',
    'execution',
    'supervision_minor_orders',
    'work_completion_minutes',
    'statement_submission',
    'technical_financial_review',
    'payment',
    'final_handover',
    'completion_announcement',
  ],
  فرهنگی: [
    'approval_notification',
    'technical_specs',
    'work_order_issue',
    'execution',
    'work_completion_minutes',
    'statement_submission',
    'technical_financial_review',
    'payment',
    'completion_announcement',
  ],
};

export function buildStagesForProjectType(
  type: string,
  templates: Record<string, string[]> = DEFAULT_PROCESS_TEMPLATES
): ProjectStage[] {
  const enabledSet = new Set(templates[type] ?? DEFAULT_PROCESS_TEMPLATES['عمرانی']);
  return MASTER_STAGE_CATALOG.map((stage, idx) => ({
    id: `stg_${stage.key}`,
    key: stage.key,
    title: stage.title,
    order: idx + 1,
    enabled: enabledSet.has(stage.key),
    status: 'انجام‌نشده',
  }));
}

export const DEFAULT_APPEARANCE = {
  presetId: 'navy-gold',
  primaryColor: '#243B5A',
  headerColor: '#354F73',
  accentColor: '#B99A62',
  canvasColor: '#FAF8F3',
  cardSurface: '#F2EEE6',
  softTint: '#E5EBF2',
  radiusPx: 12,
  density: 'comfortable' as const,
};

export const DEFAULT_STATEMENT_SIGNATORIES = {
  ceoFullName: 'محمدجواد تاجیک',
  ceoRoleTitle: 'مدیرعامل سازمان بهشت زهرا(س)',
  managementManagerTitle: 'مدیریت اداره گلزار شهدا',
  officeChiefTitle: 'رئیس دفتر مدیریت سازمان',
  hseChiefTitle: 'سرپرست اداره سلامت، ایمنی و محیط زیست',
  planningDeputyTitle: 'معاون محترم برنامه‌ریزی و سرمایه انسانی',
  budgetChiefTitle: 'رئیس امور بودجه و اعتبارات',
  financeDeputyTitle: 'معاون محترم مالی و اقتصادی',
  accountingOfficerTitle: 'مسئول امور رسیدگی اسناد',
};

export function createDefaultSettings(): AppSettings {
  return {
    id: 'app-settings',
    deviceId: getOrCreateDeviceId(),
    deviceName: getDefaultDeviceName(),
    appVersion: '1.4.2',
    appearance: { ...DEFAULT_APPEARANCE },
    auth: {
      enabled: false, // Strictly disabled by default per Section 16
      testUsername: '000',
      testPassword: '000',
    },
    letterhead: {
      organizationName: 'اداره گلزار شهدا',
      unitName: 'دفتر فنی و عمرانی',
      subtitle: 'فرم و گزارش رسمی دفتر فنی اداره گلزار شهدا',
      showDateAndNumber: true,
      showSignaturesFooter: true,
    },
    statementDefaults: { ...DEFAULT_STATEMENT_SIGNATORIES },
    processTemplates: { ...DEFAULT_PROCESS_TEMPLATES },
    sampleDataInitialized: true,
    updatedAt: new Date().toISOString(),
  };
}

// Section 12: Two distinct, separate reference forms (NOT merged)
export function createReferenceFormTemplates(_deviceId: string): FormTemplate[] {
  const refTimestamp = '2026-01-01T00:00:00.000Z';
  return [
    {
      id: 'ref_form_statement_review',
      code: 'FRM-TF-01',
      title: 'فرم رسیدگی به صورت وضعیت ـ مدیریت اداره گلزار شهدا',
      workflowPurpose:
        'نسخه رسمی و خام فرم ۷کادری رسیدگی به صورت وضعیت اداره گلزار شهدا (تکمیل مستقیم جای خالی‌ها، چاپ A4 و خروجی Word/PDF)',
      documentKind: 'فرم',
      specialEditorKind: 'official-statement-sheet',
      validityDate: '1404/01/01',
      description:
        'نماینده رسمی و خام فرم رسیدگی به صورت وضعیت مدیریت اداره گلزار شهدا؛ مطابق برگه چاپی سازمان جهت تکمیل مستقیم جای خالی‌ها بدون شلوغی اضافه',
      destinationModule: 'صورت‌وضعیت‌ها و پرونده پروژه',
      relatedDataTypes: ['پروژه', 'قرارداد', 'بودجه', 'صورت‌وضعیت', 'پرداخت'],
      usageLocation: 'پرونده پروژه ← تهیه صورت‌وضعیت و مدیریت فرم‌ها (نسخه خام)',
      outputFormats: ['print', 'pdf', 'word', 'excel'],
      isVerifiedForBinding: true,
      disabled: false,
      version: 2,
      isReferenceForm: true,
      defaultSignatoryCount: 7,
      blocks: [
        {
          id: 'blk_sr_h1',
          kind: 'heading',
          label: 'بسمه تعالی — فرم رسیدگی به صورت وضعیت — مدیریت اداره گلزار شهدا',
          align: 'center',
        },
        {
          id: 'blk_sr_r1',
          kind: 'field-row',
          label: 'شماره صورت وضعیت و تاریخ قرارداد',
          rowFields: [
            { key: 'statementNumber', label: 'صورت وضعیت شماره', fieldType: 'text' },
            { key: 'contractDate', label: 'تاریخ قرارداد', fieldType: 'date' },
          ],
        },
        {
          id: 'blk_sr_r2',
          kind: 'field-row',
          label: 'دستور نامه و مبلغ قرارداد',
          rowFields: [
            { key: 'ceoOrderNumber', label: 'براساس دستور نامه', fieldType: 'text' },
            { key: 'initialContractAmount', label: 'مبلغ قرارداد', fieldType: 'currency' },
          ],
        },
        {
          id: 'blk_sr_r3',
          kind: 'field-row',
          label: 'نام پروژه و مبلغ ۲۵٪ افزایش قرارداد',
          rowFields: [
            { key: 'projectTitle', label: 'نام پروژه', fieldType: 'text' },
            { key: 'twentyFivePercentAmount', label: 'مبلغ ۲۵٪ افزایش قرارداد', fieldType: 'currency' },
          ],
        },
        {
          id: 'blk_sr_r4',
          kind: 'field-row',
          label: 'پیمانکار و مبلغ صورت وضعیت تجمعی قبل',
          rowFields: [
            { key: 'contractorName', label: 'پیمانکار', fieldType: 'text' },
            { key: 'previousStatementsTotal', label: 'مبلغ صورت وضعیت تجمعی قبل', fieldType: 'currency' },
          ],
        },
        {
          id: 'blk_sr_r5',
          kind: 'field-row',
          label: 'شماره قرارداد و مبلغ صورت وضعیت فعلی',
          rowFields: [
            { key: 'contractOrOrderNumber', label: 'شماره قرارداد', fieldType: 'text' },
            { key: 'currentStatementAmount', label: 'مبلغ صورت وضعیت ارائه شده فعلی (دوره)', fieldType: 'currency' },
          ],
        },
        {
          id: 'blk_sr_r6',
          kind: 'field-row',
          label: 'دوره کارکرد و مبلغ صورت وضعیت تجمیعی',
          rowFields: [
            {
              key: 'workPeriodFrom',
              label: 'دوره کارکرد',
              fieldType: 'date',
              rangeEndKey: 'workPeriodTo',
              rangeEndLabel: 'تا',
            },
            { key: 'cumulativeAmount', label: 'مبلغ صورت وضعیت تجمیعی', fieldType: 'currency' },
          ],
        },
        {
          id: 'blk_sr_b2',
          kind: 'inline-paragraph',
          label: 'تأییدیه رئیس دفتر مدیریت سازمان (مبلغ، ارزش افزوده، جریمه و کسر کار)',
          content:
            'با توجه به بررسی بعمل آمده در خصوص صورت وضعیت پیوست پرداخت مبلغ {{currentStatementAmount}} ریال به‌علاوه مبلغ {{vatAmount}} ریال ارزش افزوده پس از کسر مبلغ {{penaltiesAmount}} ریال جریمه و مبلغ {{workShortfallAmount}} ریال کسر کار مورد تائید می‌باشد.',
          inlineFields: [
            { key: 'currentStatementAmount', label: 'مبلغ پرداختی', fieldType: 'currency' },
            { key: 'vatAmount', label: 'ارزش افزوده', fieldType: 'currency' },
            { key: 'penaltiesAmount', label: 'جریمه', fieldType: 'currency' },
            { key: 'workShortfallAmount', label: 'کسر کار', fieldType: 'currency' },
          ],
        },
        {
          id: 'blk_sr_b3',
          kind: 'inline-paragraph',
          label: 'ارسال به مدیرعامل محترم سازمان (مبلغ به عدد و به حروف)',
          content:
            'به پیوست یک نسخه صورت وضعیت به مبلغ {{currentStatementAmount}} ریال به حروف {{currentStatementAmountWords}} ریال مورد تائید این معاونت می‌باشد.',
          inlineFields: [
            { key: 'currentStatementAmount', label: 'مبلغ به عدد', fieldType: 'currency' },
            { key: 'currentStatementAmountWords', label: 'مبلغ به حروف', fieldType: 'text', widthHint: 'lg' },
          ],
        },
        {
          id: 'blk_sr_b4',
          kind: 'inline-paragraph',
          label: 'ارزیابی HSE و جریمه',
          content:
            'عملکرد پیمانکار فوق‌الذکر به لحاظ رعایت موازین سیستم مدیریت HSE {{hseChoice}} و مبلغ {{hseFineAmount}} ریال به عنوان جریمه از صورت وضعیت پیمانکار کسر می‌گردد.',
          inlineFields: [
            {
              key: 'hseChoice',
              label: 'وضعیت HSE',
              fieldType: 'select',
              options: ['مورد تائید می‌باشد', 'مورد تائید نمی‌باشد'],
            },
            { key: 'hseFineAmount', label: 'مبلغ جریمه HSE', fieldType: 'currency' },
          ],
        },
        {
          id: 'blk_sr_b6',
          kind: 'inline-paragraph',
          label: 'تأمین اعتبار و کد بودجه',
          content:
            'تأمین اعتبار صورت وضعیت مذکور از محل کد بودجه {{budgetCode}} انجام گردید.',
          inlineFields: [
            { key: 'budgetCode', label: 'کد بودجه', fieldType: 'text' },
          ],
        },
      ],
      createdAt: refTimestamp,
      updatedAt: refTimestamp,
      updatedByDevice: 'system-reference',
    },
    {
      id: 'ref_form_delivery_minutes',
      code: 'FRM-TF-02',
      title: 'صورتجلسه تحویل خدمات، کالا و اقلام موضوع قرارداد',
      workflowPurpose:
        'گردش کار تحویل عینی، بررسی انطباق کمّی و کیفی خدمات، کالاها و تجهیزات تحویلی توسط کمیسیون و ناظر',
      documentKind: 'فرم',
      validityDate: '1404/01/01',
      description: 'فرم رسمی صورتجلسه تحویل عینی خدمات، کالا و تجهیزات موضوع قراردادهای اداره گلزار شهدا',
      destinationModule: 'پرونده پروژه و اسناد مکاتبات',
      relatedDataTypes: ['پروژه', 'قرارداد', 'اشخاص'],
      usageLocation: 'پرونده پروژه ← دکمه صورتجلسه تحویل خدمات، کالا و اقلام موضوع قرارداد',
      outputFormats: ['print', 'pdf', 'word', 'excel'],
      isVerifiedForBinding: true,
      disabled: false,
      version: 1,
      isReferenceForm: true,
      defaultSignatoryCount: 3,
      blocks: [
        {
          id: 'blk_dm_1',
          kind: 'heading',
          label: 'اطلاعات جلسه تحویل',
        },
        {
          id: 'blk_dm_2',
          kind: 'field',
          fieldKey: 'deliveryDate',
          label: 'تاریخ تحویل',
          fieldType: 'date',
          required: true,
          bindingSource: 'fixed',
          bindingPath: 'fixed.today',
          allowManualOverride: true,
        },
        {
          id: 'blk_dm_3',
          kind: 'field',
          fieldKey: 'deliveryLocation',
          label: 'محل تحویل (قطعه / انبار / بخش)',
          fieldType: 'text',
          required: true,
          bindingSource: 'project',
          bindingPath: 'project.location',
          allowManualOverride: true,
        },
        {
          id: 'blk_dm_4',
          kind: 'field',
          fieldKey: 'contractSubject',
          label: 'موضوع قرارداد یا دستورکار',
          fieldType: 'text',
          required: true,
          bindingSource: 'project',
          bindingPath: 'project.title',
          allowManualOverride: true,
        },
        {
          id: 'blk_dm_5',
          kind: 'field',
          fieldKey: 'supplierName',
          label: 'تحویل‌دهنده (پیمانکار / تأمین‌کننده)',
          fieldType: 'text',
          required: true,
          bindingSource: 'project',
          bindingPath: 'project.contractor',
          allowManualOverride: true,
        },
        {
          id: 'blk_dm_6',
          kind: 'divider',
          label: 'فهرست خدمات، کالاها و اقلام تحویلی',
        },
        {
          id: 'blk_dm_7',
          kind: 'table',
          fieldKey: 'deliveredItems',
          label: 'جدول تطبیق کمّی و کیفی اقلام',
          columns: [
            { key: 'itemTitle', label: 'شرح کالا / خدمت', type: 'text' },
            { key: 'unit', label: 'واحد', type: 'text' },
            { key: 'contractQty', label: 'مقدار قرارداد', type: 'number' },
            { key: 'deliveredQty', label: 'مقدار تحویلی', type: 'number' },
            { key: 'qualityStatus', label: 'وضعیت کیفی و توضیحات', type: 'text' },
          ],
        },
        {
          id: 'blk_dm_8',
          kind: 'field',
          fieldKey: 'complianceConfirmed',
          label: 'تطابق کامل مشخصات فنی با مفاد قرارداد و استانداردها تأیید می‌شود',
          fieldType: 'checkbox',
        },
        {
          id: 'blk_dm_9',
          kind: 'field',
          fieldKey: 'defectsOrNotes',
          label: 'نواقص احتمالی، مهلت رفع نقص و ملاحظات تحویل‌گیرنده',
          fieldType: 'textarea',
        },
      ],
      createdAt: refTimestamp,
      updatedAt: refTimestamp,
      updatedByDevice: 'system-reference',
    },
  ];
}

// Zero-sample clean baseline: the application starts completely empty with zero sample/test operational records
export function createSampleDataset(_deviceId: string): {
  projects: Project[];
  budgets: ProjectBudget[];
  payments: PaymentRecord[];
  proposals: BudgetProposal[];
  actions: ActionItem[];
  documents: DocumentItem[];
  people: Person[];
  formSubmissions: FormSubmission[];
} {
  return {
    projects: [],
    budgets: [],
    payments: [],
    proposals: [],
    actions: [],
    documents: [],
    people: [],
    formSubmissions: [],
  };
}
