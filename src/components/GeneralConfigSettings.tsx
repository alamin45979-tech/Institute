import React, { useEffect, useState } from 'react';
import { Info, RotateCcw, Save, SlidersHorizontal } from 'lucide-react';
import { createDefaultGeneralConfiguration } from '../lib/defaults';
import { useLanguage } from '../lib/i18n';
import { getFeeConfig } from '../services/financeService';
import { saveAcademicConfig } from '../services/portalService';
import { syncPublicLink } from '../services/publicLinkService';
import type {
  AcademicMasterPayload,
  FeeConfigPayload,
  GeneralConfigurationPayload,
  Institute,
} from '../types/portal';

interface GeneralConfigSettingsProps {
  instituteId: string;
  institute?: Institute;
  feeConfig?: FeeConfigPayload | null;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  onMasterUpdated: (next: AcademicMasterPayload) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const FEE_MIGRATION_RULES_BN: string[] = [
  '১। একই একাডেমিক ইয়ারে ২টা অবস্থানেই একই ফি হেড/সাবহেড থাকলে আগের পেইড ফি অপরিবর্তিত থাকবে, নতুন অবস্থানে ওইটা আর জেনারেট হবে না এবং পার্সিয়াল থাকলে তার হেড/ সাবহেড অনুযায়ী পেইড/পেয়েবল অপরিবর্তনীয় থাকবে। আনপেইড ফি কারেন্ট ডেট পর্যন্ত সহ যেগুলোর পেয়েবল ডেট আসে নাই সেগুলো অমিট হবে এবং নতুন অবস্থান অনুযায়ী ফি জেনারেট হবে।',
  '২। আগের পজিশনে কোন ফি হেড ছিলো কিন্তু বর্তমান পজিশনে উক্ত ফি হেড নাই এমনটা হলে সেই ফি হেড এর সকল আনপেইড এবং পার্সিয়াল আনপেইড ফি অমিট হবে',
  '৩। আগের পজিশনে ছিলো না কিন্তু নতুন পজিশনে বাড়তি ফি হেড থাকলে তার সকল সাবহেড এ ফি জেনারেট/শো করবে',
  '৪। ভিন্ন একাডেমিক ইয়ার এ(প্রমোশন) আপডেট এর ক্ষেত্রে পার্সিয়াল ও আনপেইড সকল ফি অপরিবর্তনীয় থাকবে এবং ক্যারি করবে।',
];

export const GeneralConfigSettings: React.FC<GeneralConfigSettingsProps> = ({
  instituteId,
  institute,
  feeConfig,
  currentUid,
  canEdit,
  masterConfig,
  onMasterUpdated,
  onToast,
}) => {
  const { tx } = useLanguage();
  const [saving, setSaving] = useState(false);

  const buildInitial = (): GeneralConfigurationPayload => ({
    ...createDefaultGeneralConfiguration(),
    ...(masterConfig.generalConfig || {}),
  });

  const [form, setForm] = useState<GeneralConfigurationPayload>(buildInitial);

  useEffect(() => {
    setForm({
      ...createDefaultGeneralConfiguration(),
      ...(masterConfig.generalConfig || {}),
    });
  }, [masterConfig.generalConfig]);

  const updateField = <K extends keyof GeneralConfigurationPayload>(
    key: K,
    value: GeneralConfigurationPayload[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetDefaults = () => {
    setForm(createDefaultGeneralConfiguration());
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const updatedMaster: AcademicMasterPayload = {
        ...masterConfig,
        generalConfig: form,
      };
      await saveAcademicConfig(instituteId, 'master', currentUid, updatedMaster);
      onMasterUpdated(updatedMaster);

      // Sync public Open Payment links with enableFeesPaymentByWeb state (non-blocking)
      try {
        const resolvedFeeConfig =
          feeConfig ||
          (await getFeeConfig(instituteId, institute?.instituteType || 'School').catch(() => null));
        const links = resolvedFeeConfig?.openPaymentLinks || [];
        const fees = resolvedFeeConfig?.openPaymentFees || [];
        if (institute && links.length > 0) {
          const webEnabled = form.enableFeesPaymentByWeb !== 'no';
          await Promise.all(
            links.map((link) =>
              syncPublicLink({
                slug: link.slug,
                kind: 'open_payment',
                instituteId: institute.id,
                instituteName: institute.name,
                instituteNameBn: institute.nameBn,
                instituteCode: institute.code,
                instituteLogoDataUrl: institute.logoDataUrl,
                title: link.title,
                description: link.description,
                category: link.category,
                defaultAmount: link.defaultAmount,
                allowCustomAmount: link.allowCustomAmount,
                expiresAt: link.expiresAt,
                feeItems: fees
                  .filter((f) => f.linkId === link.id && f.active)
                  .map((f) => ({
                    id: f.id,
                    feeName: f.feeName,
                    amount: Number(f.amount || 0),
                    mandatory: Boolean(f.mandatory),
                  })),
                active: link.active && webEnabled,
                updatedByUid: currentUid,
              }).catch(() => undefined)
            )
          );
        }
      } catch {
        // Non-fatal public link sync
      }

      onToast(
        'success',
        tx(
          'Default configuration saved successfully.',
          'ডিফল্ট কনফিগারেশন সফলভাবে সংরক্ষণ করা হয়েছে।'
        )
      );
    } catch (err) {
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : tx('Failed to save general configuration.', 'কনফিগারেশন সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  const selectClass =
    'w-full px-3 py-2 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563eb] focus:border-[#2563eb] disabled:bg-slate-100 disabled:text-slate-500';
  const labelClass = 'block text-xs font-semibold text-slate-700 mb-1.5';

  return (
    <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
      <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-slate-900">
              {tx('Default Configuration Setup', 'ডিফল্ট কনফিগারেশন সেটআপ')}
            </h1>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {tx(
                'Configure default SMS, attendance, portal access, fee collection rules, and receipt formats.',
                'ডিফল্ট এসএমএস, হাজিরা, পোর্টাল অনুমতি, ফি সংগ্রহের নিয়ম ও রসিদের ফরম্যাট নির্ধারণ করুন।'
              )}
            </p>
          </div>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={handleResetDefaults}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tx('Reset Defaults', 'ডিফল্ট রিসেট')}</span>
          </button>
        )}
      </div>

      <div className="p-4 sm:p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
          {/* 1. Default SMS Type */}
          <div>
            <label htmlFor="gc-default-sms" className={labelClass}>
              {tx('Default SMS Type', 'ডিফল্ট এসএমএস ধরন (Default SMS Type)')}
            </label>
            <select
              id="gc-default-sms"
              value={form.defaultSmsType}
              disabled={!canEdit}
              onChange={(e) => updateField('defaultSmsType', e.target.value)}
              className={selectClass}
            >
              <option value="Non-Masking">Non-Masking</option>
              <option value="Masking">Masking</option>
            </select>
          </div>

          {/* 2. Student Attendance Type */}
          <div>
            <label htmlFor="gc-stu-att" className={labelClass}>
              {tx('Student Attendance Type', 'শিক্ষার্থী হাজিরার ধরন (Student Attendance Type)')}
            </label>
            <select
              id="gc-stu-att"
              value={form.studentAttendanceType}
              disabled={!canEdit}
              onChange={(e) => updateField('studentAttendanceType', e.target.value)}
              className={selectClass}
            >
              <option value="Day Wise">Day Wise</option>
              <option value="Period Wise">Period Wise</option>
              <option value="Subject Wise">Subject Wise</option>
              <option value="Time Wise">Time Wise</option>
            </select>
          </div>

          {/* 3. HR Attendance Type */}
          <div>
            <label htmlFor="gc-hr-att" className={labelClass}>
              {tx('HR Attendance Type', 'স্টাফ হাজিরার ধরন (HR Attendance Type)')}
            </label>
            <select
              id="gc-hr-att"
              value={form.hrAttendanceType}
              disabled={!canEdit}
              onChange={(e) => updateField('hrAttendanceType', e.target.value)}
              className={selectClass}
            >
              <option value="">Select HR Attendance Type</option>
              <option value="Day Wise">Day Wise</option>
              <option value="Device / Biometric">Device / Biometric</option>
              <option value="Manual Sheet">Manual Sheet</option>
              <option value="Time Wise">Time Wise</option>
            </select>
          </div>

          {/* 4. Allow Edit(Basic Profile) from Student Portal */}
          <div>
            <label htmlFor="gc-stu-edit" className={labelClass}>
              {tx(
                'Allow Edit(Basic Profile) from Student Portal',
                'স্টুডেন্ট পোর্টাল থেকে প্রোফাইল এডিট অনুমতি'
              )}
            </label>
            <select
              id="gc-stu-edit"
              value={form.allowEditStudentBasicProfile}
              disabled={!canEdit}
              onChange={(e) =>
                updateField('allowEditStudentBasicProfile', e.target.value as 'yes' | 'no')
              }
              className={selectClass}
            >
              <option value="no">no</option>
              <option value="yes">yes</option>
            </select>
          </div>

          {/* 5. Online Payment Method Student Portal & Payment Portal */}
          <div>
            <label htmlFor="gc-online-pay" className={labelClass}>
              {tx(
                'Online Payment Method Student Portal & Payment Portal',
                'অনলাইন পেমেন্ট পদ্ধতি (স্টুডেন্ট ও পেমেন্ট পোর্টাল)'
              )}
            </label>
            <select
              id="gc-online-pay"
              value={form.onlinePaymentMethod}
              disabled={!canEdit}
              onChange={(e) => updateField('onlinePaymentMethod', e.target.value)}
              className={selectClass}
            >
              <option value="Due Upto Current Date">Due Upto Current Date</option>
              <option value="Full Year Due">Full Year Due</option>
              <option value="Selected Months / Custom">Selected Months / Custom</option>
              <option value="Partial Allowed">Partial Allowed</option>
            </select>
          </div>

          {/* 6. Enable Fees Payment by Web */}
          <div>
            <label htmlFor="gc-web-pay" className={labelClass}>
              {tx('Enable Fees Payment by Web', 'ওয়েবের মাধ্যমে ফি পেমেন্ট চালু (Enable Fees Payment by Web)')}
            </label>
            <select
              id="gc-web-pay"
              value={form.enableFeesPaymentByWeb}
              disabled={!canEdit}
              onChange={(e) =>
                updateField('enableFeesPaymentByWeb', e.target.value as 'yes' | 'no')
              }
              className={selectClass}
            >
              <option value="yes">yes</option>
              <option value="no">no</option>
            </select>
          </div>

          {/* 7. Duplicate Roll Allow */}
          <div>
            <label htmlFor="gc-dup-roll" className={labelClass}>
              {tx('Duplicate Roll Allow', 'ডুপ্লিকেট রোল অনুমতি (Duplicate Roll Allow)')}
            </label>
            <select
              id="gc-dup-roll"
              value={form.duplicateRollAllow}
              disabled={!canEdit}
              onChange={(e) =>
                updateField('duplicateRollAllow', e.target.value as 'yes' | 'no')
              }
              className={selectClass}
            >
              <option value="no">no</option>
              <option value="yes">yes</option>
            </select>
          </div>

          {/* 8. Allow Backdated Collection */}
          <div>
            <label htmlFor="gc-backdate" className={labelClass}>
              {tx(
                'Allow Backdated Collection',
                'পূর্বের তারিখে ফি আদায়ের অনুমতি (Allow Backdated Collection)'
              )}
            </label>
            <select
              id="gc-backdate"
              value={form.allowBackdatedCollection}
              disabled={!canEdit}
              onChange={(e) =>
                updateField('allowBackdatedCollection', e.target.value as 'yes' | 'no')
              }
              className={selectClass}
            >
              <option value="no">no</option>
              <option value="yes">yes</option>
            </select>
          </div>

          {/* 9. Send Receipt Link with Paid SMS */}
          <div>
            <label htmlFor="gc-receipt-sms" className={labelClass}>
              {tx(
                'Send Receipt Link with Paid SMS',
                'পেইড এসএমএস-এ রসিদ লিংক পাঠানো'
              )}
            </label>
            <select
              id="gc-receipt-sms"
              value={form.sendReceiptLinkWithPaidSms}
              disabled={!canEdit}
              onChange={(e) =>
                updateField('sendReceiptLinkWithPaidSms', e.target.value as 'yes' | 'no')
              }
              className={selectClass}
            >
              <option value="no">no</option>
              <option value="yes">yes</option>
            </select>
          </div>

          {/* 10. Real-Time Present SMS */}
          <div>
            <label htmlFor="gc-rt-present" className={labelClass}>
              {tx('Real-Time Present SMS', 'রিয়েল-টাইম উপস্থিতি এসএমএস (Real-Time Present SMS)')}
            </label>
            <select
              id="gc-rt-present"
              value={form.realTimePresentSms}
              disabled={!canEdit}
              onChange={(e) =>
                updateField('realTimePresentSms', e.target.value as 'yes' | 'no')
              }
              className={selectClass}
            >
              <option value="no">no</option>
              <option value="yes">yes</option>
            </select>
          </div>

          {/* 11. Auto SMS in Collection */}
          <div>
            <label htmlFor="gc-auto-sms" className={labelClass}>
              {tx('Auto SMS in Collection', 'ফি কালেকশনে অটো এসএমএস (Auto SMS in Collection)')}
            </label>
            <select
              id="gc-auto-sms"
              value={form.autoSmsInCollection}
              disabled={!canEdit}
              onChange={(e) =>
                updateField('autoSmsInCollection', e.target.value as 'yes' | 'no')
              }
              className={selectClass}
            >
              <option value="no">no</option>
              <option value="yes">yes</option>
            </select>
          </div>

          {/* 13. Quick Collection Receipt Type */}
          <div>
            <label htmlFor="gc-quick-receipt" className={labelClass}>
              {tx(
                'Quick Collection Receipt Type',
                'কুইক কালেকশন রসিদের ধরন (Quick Collection Receipt Type)'
              )}
            </label>
            <select
              id="gc-quick-receipt"
              value={form.quickCollectionReceiptType}
              disabled={!canEdit}
              onChange={(e) => updateField('quickCollectionReceiptType', e.target.value)}
              className={selectClass}
            >
              <option value="A5 Single v2">A5 Single v2</option>
              <option value="A5 Double">A5 Double</option>
              <option value="A4">A4</option>
              <option value="POS Thermal 80mm">POS Thermal 80mm</option>
              <option value="POS Thermal 58mm">POS Thermal 58mm</option>
            </select>
          </div>

          {/* 14. Payment Portal Receipt Type */}
          <div>
            <label htmlFor="gc-portal-receipt" className={labelClass}>
              {tx(
                'Payment Portal Receipt Type',
                'পেমেন্ট পোর্টাল রসিদের ধরন (Payment Portal Receipt Type)'
              )}
            </label>
            <select
              id="gc-portal-receipt"
              value={form.paymentPortalReceiptType}
              disabled={!canEdit}
              onChange={(e) => updateField('paymentPortalReceiptType', e.target.value)}
              className={selectClass}
            >
              <option value="A5 Single v2">A5 Single v2</option>
              <option value="A5 Double">A5 Double</option>
              <option value="A4">A4</option>
              <option value="POS Thermal 80mm">POS Thermal 80mm</option>
              <option value="POS Thermal 58mm">POS Thermal 58mm</option>
            </select>
          </div>

          {/* 12. Previous unpaid fee check + 4-point Bengali policy note */}
          <div className="md:col-span-2 pt-1 space-y-2.5">
            <div className="md:w-1/2 md:pr-3">
              <label htmlFor="gc-prev-unpaid" className={labelClass}>
                {tx(
                  'Previous unpaid fee check',
                  'পূর্ববর্তী বকেয়া ফি যাচাই (Previous unpaid fee check)'
                )}
              </label>
              <select
                id="gc-prev-unpaid"
                value={form.previousUnpaidFeeCheck}
                disabled={!canEdit}
                onChange={(e) =>
                  updateField('previousUnpaidFeeCheck', e.target.value as 'omit' | 'carry')
                }
                className={selectClass}
              >
                <option value="omit">omit</option>
                <option value="carry">carry</option>
              </select>
            </div>

            <div className="rounded-xl bg-[#eff6ff] border border-[#dbeafe] p-4 text-xs text-[#1e3a8a] leading-relaxed">
              <div className="flex items-start gap-2.5">
                <Info className="w-4 h-4 text-[#2563eb] shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  {FEE_MIGRATION_RULES_BN.map((rule, index) => (
                    <p key={index}>{rule}</p>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {!canEdit ? (
            <span className="text-xs text-slate-500">
              {tx(
                'You have view-only permission for Master Settings.',
                'মাস্টার সেটিংস দেখার অনুমতি রয়েছে; পরিবর্তনের অনুমতি নেই।'
              )}
            </span>
          ) : (
            <span className="text-[11px] text-slate-500">
              {tx(
                'Changes take effect across fee collection, SMS alerts, and attendance modules.',
                'সংরক্ষণের পর ফি আদায়, এসএমএস ও হাজিরা মডিউলে নিয়মগুলো কার্যকর হবে।'
              )}
            </span>
          )}

          {canEdit && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-60 rounded-lg transition-colors shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                  : tx('Save Configuration', 'কনফিগারেশন সংরক্ষণ করুন')}
              </span>
            </button>
          )}
        </div>
      </div>
    </form>
  );
};
