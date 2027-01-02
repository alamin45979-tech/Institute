import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Edit3,
  GraduationCap,
  ImagePlus,
  Layers,
  ListChecks,
  Lock,
  Plus,
  Save,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import { compressImageFileToDataUrl } from '../lib/imageUtils';
import { syncSharedPromoFilterYear } from '../lib/studentPromoShared';
import { syncSharedReportFilterYear } from '../lib/studentReportShared';
import { syncSharedUpdateFilterYear } from '../lib/studentUpdateShared';
import { saveAcademicConfig, updateInstituteBasicProfile } from '../services/portalService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  ScreenId,
  StudentRecord,
} from '../types/portal';

type StartupCategoryKey =
  | 'academicYears'
  | 'sessions'
  | 'departments'
  | 'classes'
  | 'shifts'
  | 'sections'
  | 'groups'
  | 'studentCategories';

const DEFAULT_STUDENT_CATEGORIES = ['General', 'Scholarship', 'Special', 'Residential'];

interface InstituteSetupSettingsProps {
  mode: 'ms-institute-profile' | 'ms-startup';
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig?: ClassMappingsPayload;
  students?: StudentRecord[];
  onMasterUpdated: (next: AcademicMasterPayload) => void;
  onInstituteUpdated: (patch: Partial<Institute>) => void;
  onGoHrProfile?: () => void;
  onNavigate?: (screen: ScreenId) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

export const InstituteSetupSettings: React.FC<InstituteSetupSettingsProps> = ({
  mode,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  students = [],
  onMasterUpdated,
  onInstituteUpdated,
  onGoHrProfile,
  onNavigate,
  onToast,
}) => {
  const { tx } = useLanguage();
  const [saving, setSaving] = useState(false);

  // Basic Setup State (editable fields only; core identity fields are locked to Super Admin)
  const [profileForm, setProfileForm] = useState({
    nameBn: institute.nameBn || '',
    district: institute.district || '',
    upazila: institute.upazila || '',
    address: institute.address,
    logoInitials: institute.logoInitials,
    logoDataUrl: institute.logoDataUrl || '',
  });
  const [processingLogo, setProcessingLogo] = useState(false);

  useEffect(() => {
    setProfileForm({
      nameBn: institute.nameBn || '',
      district: institute.district || '',
      upazila: institute.upazila || '',
      address: institute.address,
      logoInitials: institute.logoInitials,
      logoDataUrl: institute.logoDataUrl || '',
    });
  }, [institute]);

  // Startup Category State
  const [selectedCategory, setSelectedCategory] = useState<StartupCategoryKey>('academicYears');
  const [newValue, setNewValue] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [selectedActiveYear, setSelectedActiveYear] = useState(
    masterConfig.activeYear || masterConfig.academicYears[0] || '2026'
  );

  useEffect(() => {
    setSelectedActiveYear(masterConfig.activeYear || masterConfig.academicYears[0] || '2026');
  }, [masterConfig.activeYear, masterConfig.academicYears]);

  const startupCategories: Array<{
    key: StartupCategoryKey;
    labelEn: string;
    labelBn: string;
    hintEn: string;
    hintBn: string;
  }> = [
    {
      key: 'academicYears',
      labelEn: 'Academic Year',
      labelBn: 'একাডেমিক বছর',
      hintEn: 'e.g. 2026, 2027',
      hintBn: 'যেমন: 2026, 2027',
    },
    {
      key: 'sessions',
      labelEn: 'Academic Session',
      labelBn: 'শিক্ষাবর্ষ / সেশন',
      hintEn: 'e.g. N/A, 2025-2026',
      hintBn: 'যেমন: N/A, 2025-2026',
    },
    {
      key: 'departments',
      labelEn: 'Department / Program',
      labelBn: 'বিভাগ / প্রোগ্রাম',
      hintEn: 'e.g. Dakhil, Alim, School, HSC',
      hintBn: 'যেমন: দাখিল, আলিম, স্কুল, HSC',
    },
    {
      key: 'classes',
      labelEn: 'Class / Year',
      labelBn: 'শ্রেণি / বর্ষ',
      hintEn: 'e.g. Six, Nine, Alim 1st Year',
      hintBn: 'যেমন: ষষ্ঠ, নবম, আলিম ১ম বর্ষ',
    },
    {
      key: 'shifts',
      labelEn: 'Shift',
      labelBn: 'শিফট',
      hintEn: 'e.g. Day, Morning',
      hintBn: 'যেমন: দিবা, প্রভাতী',
    },
    {
      key: 'sections',
      labelEn: 'Section',
      labelBn: 'শাখা (Section)',
      hintEn: 'e.g. A, B, Padma',
      hintBn: 'যেমন: ক, খ, A, B',
    },
    {
      key: 'groups',
      labelEn: 'Group',
      labelBn: 'গ্রুপ / শাখা বিভাগ',
      hintEn: 'e.g. Common, Science, Humanities',
      hintBn: 'যেমন: সাধারণ, বিজ্ঞান, মানবিক',
    },
    {
      key: 'studentCategories',
      labelEn: 'Student Category',
      labelBn: 'শিক্ষার্থী ক্যাটাগরি',
      hintEn: 'e.g. General, Scholarship, Residential',
      hintBn: 'যেমন: General, Scholarship, Residential',
    },
  ];

  const getCategoryValues = (key: StartupCategoryKey): string[] => {
    if (key === 'studentCategories') {
      return masterConfig.studentCategories && masterConfig.studentCategories.length > 0
        ? masterConfig.studentCategories
        : DEFAULT_STUDENT_CATEGORIES;
    }
    return masterConfig[key] || [];
  };

  // --- Basic Setup Handlers ---
  const handleLogoFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit) return;
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setProcessingLogo(true);
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxDimension: 256,
        maxChars: 105000,
      });
      setProfileForm((prev) => ({ ...prev, logoDataUrl: compressed }));
      onToast(
        'success',
        tx(
          'Institute logo ready. Click "Update" to save.',
          'প্রতিষ্ঠানের লোগো প্রস্তুত হয়েছে। সেভ করতে "আপডেট করুন" চাপুন।'
        )
      );
    } catch (err) {
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : tx('Unable to process selected logo.', 'ছবিটি প্রসেস করা যায়নি।')
      );
    } finally {
      setProcessingLogo(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      onToast(
        'error',
        tx('You have view-only permission for Master Settings.', 'আপনার শুধু দেখার অনুমতি রয়েছে।')
      );
      return;
    }
    setSaving(true);
    try {
      const payload = {
        nameBn: profileForm.nameBn.trim(),
        district: profileForm.district.trim(),
        upazila: profileForm.upazila.trim(),
        address: profileForm.address.trim(),
        logoInitials: profileForm.logoInitials.trim().toUpperCase() || institute.logoInitials,
        logoDataUrl: profileForm.logoDataUrl,
      };
      await updateInstituteBasicProfile(institute.id, payload);
      onInstituteUpdated(payload);
      onToast(
        'success',
        tx('Institute basic setup updated successfully.', 'প্রতিষ্ঠানের বেসিক সেটআপ সফলভাবে আপডেট হয়েছে।')
      );
    } catch (err) {
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : tx('Failed to update profile.', 'প্রতিষ্ঠানের তথ্য আপডেট করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  // --- Startup Category Handlers ---
  const persistMaster = async (updated: AcademicMasterPayload, message: string): Promise<boolean> => {
    if (!canEdit) {
      onToast(
        'error',
        tx('You have view-only permission for Master Settings.', 'আপনার শুধু দেখার অনুমতি রয়েছে।')
      );
      return false;
    }
    setSaving(true);
    try {
      await saveAcademicConfig(institute.id, 'master', currentUid, updated);
      onMasterUpdated(updated);
      onToast('success', message);
      return true;
    } catch (err) {
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : tx('Failed to update startup list.', 'তালিকা আপডেট করা যায়নি।')
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  const syncAllYearFilters = (nextActiveYear: string) => {
    syncSharedReportFilterYear(institute.id, nextActiveYear);
    syncSharedPromoFilterYear(institute.id, nextActiveYear);
    syncSharedUpdateFilterYear(institute.id, nextActiveYear);
  };

  const handleSaveActiveYear = async () => {
    if (!selectedActiveYear) return;
    const ok = await persistMaster(
      { ...masterConfig, activeYear: selectedActiveYear },
      tx(
        `Active year set to ${selectedActiveYear}. Report, Promotion & Update filters synced automatically.`,
        `চলমান শিক্ষাবর্ষ ${selectedActiveYear} সেট করা হয়েছে এবং রিপোর্ট, প্রমোশন ও আপডেট ফিল্টার স্বয়ংক্রিয়ভাবে সিঙ্ক হয়েছে।`
      )
    );
    if (ok) syncAllYearFilters(selectedActiveYear);
  };

  const currentActiveYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
  const suggestedNextYear = /^\d{4}$/.test(currentActiveYear)
    ? String(Number(currentActiveYear) + 1)
    : '';
  const targetReadyYear =
    selectedActiveYear && selectedActiveYear !== currentActiveYear
      ? selectedActiveYear
      : suggestedNextYear || currentActiveYear;

  const yearReadiness = useMemo(() => {
    const hasTargetInList = masterConfig.academicYears.some(
      (y) => y.trim() === targetReadyYear
    );
    const activeStudents = students.filter((s) => s.status === 'active');
    const currentYearStudents = activeStudents.filter(
      (s) => (s.academicYear || '').trim() === currentActiveYear
    ).length;
    const targetYearStudents = activeStudents.filter(
      (s) => (s.academicYear || '').trim() === targetReadyYear
    ).length;
    const targetMappingsCount = (mappingsConfig?.rows || []).filter(
      (r) => r.active && (r.academicYear || '').trim() === targetReadyYear
    ).length;

    return {
      hasTargetInList,
      currentYearStudents,
      targetYearStudents,
      targetMappingsCount,
    };
  }, [currentActiveYear, mappingsConfig?.rows, masterConfig.academicYears, students, targetReadyYear]);

  const handleQuickAddTargetYear = async () => {
    if (!targetReadyYear || yearReadiness.hasTargetInList) return;
    const updated: AcademicMasterPayload = {
      ...masterConfig,
      academicYears: [...masterConfig.academicYears, targetReadyYear],
    };
    await persistMaster(
      updated,
      tx(
        `Added academic year ${targetReadyYear}.`,
        `শিক্ষাবর্ষ ${targetReadyYear} তালিকায় যোগ করা হয়েছে।`
      )
    );
  };

  const handleAddValue = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newValue.trim();
    if (!clean) return;
    const currentList = getCategoryValues(selectedCategory);
    if (currentList.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      onToast(
        'error',
        tx(`"${clean}" already exists in this category.`, `"${clean}" এই তালিকায় আগে থেকেই রয়েছে।`)
      );
      return;
    }

    const updated: AcademicMasterPayload = {
      ...masterConfig,
      [selectedCategory]: [...currentList, clean],
    };
    await persistMaster(
      updated,
      tx(`Added "${clean}" successfully.`, `"${clean}" সফলভাবে যোগ করা হয়েছে।`)
    );
    setNewValue('');
  };

  const handleSaveRename = async (idx: number) => {
    const clean = editingValue.trim();
    if (!clean) return;
    const currentList = getCategoryValues(selectedCategory);
    if (
      currentList.some((x, i) => i !== idx && x.toLowerCase() === clean.toLowerCase())
    ) {
      onToast(
        'error',
        tx(`"${clean}" already exists in this list.`, `"${clean}" এই তালিকায় আগে থেকেই রয়েছে।`)
      );
      return;
    }
    const nextList = currentList.map((item, i) => (i === idx ? clean : item));
    const oldValue = currentList[idx];
    const updated: AcademicMasterPayload = {
      ...masterConfig,
      [selectedCategory]: nextList,
      ...(selectedCategory === 'academicYears' && masterConfig.activeYear === oldValue
        ? { activeYear: clean }
        : {}),
    };
    await persistMaster(
      updated,
      tx(`Updated "${oldValue}" to "${clean}".`, `"${oldValue}" পরিবর্তন করে "${clean}" করা হয়েছে।`)
    );
    if (selectedCategory === 'academicYears' && masterConfig.activeYear === oldValue) {
      syncAllYearFilters(clean);
    }
    setEditingIndex(null);
    setEditingValue('');
  };

  const handleRemoveValue = async (val: string) => {
    const currentList = getCategoryValues(selectedCategory);
    if (currentList.length <= 1) {
      onToast(
        'error',
        tx('At least one item must remain in this list.', 'এই তালিকায় অন্তত একটি মান থাকতে হবে।')
      );
      return;
    }
    const nextList = currentList.filter((item) => item !== val);
    const updated: AcademicMasterPayload = {
      ...masterConfig,
      [selectedCategory]: nextList,
      ...(selectedCategory === 'academicYears' && masterConfig.activeYear === val
        ? { activeYear: nextList[0] }
        : {}),
    };
    await persistMaster(
      updated,
      tx(`Removed "${val}" from list.`, `"${val}" তালিকা থেকে মুছে ফেলা হয়েছে।`)
    );
    if (selectedCategory === 'academicYears' && masterConfig.activeYear === val && nextList[0]) {
      syncAllYearFilters(nextList[0]);
    }
  };

  if (mode === 'ms-institute-profile') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 max-w-3xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-50 text-[#2563eb] flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {tx('Institute Basic Setup', 'প্রতিষ্ঠানের মূল তথ্য সেটআপ (Basic Setup)')}
              </h2>
              <p className="text-xs text-slate-500">
                {tx(
                  'Manage institute logo, Bengali name, district, upazila, and address. Core registration fields are locked by Super Admin.',
                  'প্রতিষ্ঠানের লোগো, বাংলা নাম, জেলা, উপজেলা ও ঠিকানা আপডেট করুন। মূল নিবন্ধিত তথ্য সুপার অ্যাডমিন দ্বারা নির্ধারিত।'
                )}
              </p>
            </div>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-mono-num text-slate-700">
            {tx('Institute ID:', 'প্রতিষ্ঠান আইডি:')} <strong>{institute.code}</strong> · {institute.instituteType}
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-5">
          {/* Top Row: Institute Logo Upload + HR Profile Photo Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Institute Logo Upload (Only logo is set in Basic Setup) */}
            <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 flex items-center gap-4">
              {profileForm.logoDataUrl ? (
                <img
                  src={profileForm.logoDataUrl}
                  alt={`${institute.name} logo preview`}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-[#1e40af] to-[#2563eb] text-white font-bold text-lg flex items-center justify-center shrink-0">
                  {profileForm.logoInitials || institute.logoInitials}
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-2">
                <div>
                  <div className="text-xs font-bold text-slate-800">
                    {tx('Institute Logo', 'প্রতিষ্ঠানের লোগো')}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {tx('JPG, PNG or WebP from mobile/PC', 'মোবাইল বা কম্পিউটার থেকে লোগো দিন')}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg transition-colors whitespace-nowrap ${
                      canEdit ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>
                      {processingLogo
                        ? tx('Processing...', 'প্রসেস হচ্ছে...')
                        : tx('Change Logo', 'লোগো পরিবর্তন')}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={!canEdit || processingLogo || saving}
                      onChange={(e) => void handleLogoFileSelected(e)}
                      className="sr-only"
                    />
                  </label>
                  {profileForm.logoDataUrl && canEdit && (
                    <button
                      type="button"
                      onClick={() => setProfileForm((prev) => ({ ...prev, logoDataUrl: '' }))}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{tx('Remove', 'মুছুন')}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Principal / User Profile Photo Guidance (Managed in HR Profile) */}
            <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/40 flex flex-col justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#2563eb] flex items-center justify-center shrink-0 mt-0.5">
                  <UserCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800">
                    {tx('Principal & Staff Profile Photos', 'প্রিন্সিপাল ও স্টাফ প্রোফাইল ছবি')}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    {tx(
                      'User and Principal photos are loaded from Human Resource → Staff Directory (HR Profile), not Basic Setup.',
                      'প্রিন্সিপাল ও শিক্ষকদের প্রোফাইল ছবি এখান থেকে নয়, Human Resource → Staff Directory (HR Profile) থেকে সেট করা হয়।'
                    )}
                  </p>
                </div>
              </div>
              {onGoHrProfile && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onGoHrProfile}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#2563eb] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <span>{tx('Open HR Profile', 'HR প্রোফাইলে যান')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Locked Core Registration Fields (Super Admin Controlled) */}
          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  {tx(
                    'Registered Institute Details (Super Admin Controlled)',
                    'নিবন্ধিত মূল তথ্য (সুপার অ্যাডমিন নির্ধারিত)'
                  )}
                </span>
              </div>
              <span className="text-[11px] text-slate-500">
                {tx('Contact Super Admin to modify', 'পরিবর্তনের জন্য সুপার অ্যাডমিনের সাথে যোগাযোগ করুন')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {tx('Institute ID', 'প্রতিষ্ঠান আইডি')}
                </label>
                <input
                  type="text"
                  readOnly
                  value={institute.code}
                  className="w-full px-3 py-2 text-sm font-mono-num text-slate-500 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {tx('Institute Name (English)', 'প্রতিষ্ঠানের নাম (ইংরেজি)')}
                </label>
                <input
                  type="text"
                  readOnly
                  value={institute.name}
                  className="w-full px-3 py-2 text-sm text-slate-500 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {tx('Email', 'ইমেইল')}
                </label>
                <input
                  type="email"
                  readOnly
                  value={institute.email}
                  className="w-full px-3 py-2 text-sm text-slate-500 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {tx('Phone', 'মোবাইল নম্বর')}
                </label>
                <input
                  type="text"
                  readOnly
                  value={institute.phone}
                  className="w-full px-3 py-2 text-sm font-mono-num text-slate-500 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          {/* Editable Institute Location & Display Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {tx('Institute Name (Bangla)', 'প্রতিষ্ঠানের নাম (বাংলা — ঐচ্ছিক)')}
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={profileForm.nameBn}
                onChange={(e) => setProfileForm({ ...profileForm, nameBn: e.target.value })}
                placeholder={tx('Optional Bengali display name', 'যেমন: ফজুমির হাট ইসলামিয়া মাদ্রাসা')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {tx('Monogram / Initials *', 'সংক্ষিপ্ত অক্ষর *')}
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                maxLength={6}
                value={profileForm.logoInitials}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, logoInitials: e.target.value.toUpperCase() })
                }
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {tx('District', 'জেলা')}
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={profileForm.district}
                onChange={(e) => setProfileForm({ ...profileForm, district: e.target.value })}
                placeholder={tx('e.g. Lakshmipur', 'যেমন: লক্ষ্মীপুর')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {tx('Upazila', 'উপজেলা')}
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={profileForm.upazila}
                onChange={(e) => setProfileForm({ ...profileForm, upazila: e.target.value })}
                placeholder={tx('e.g. Kamalnagar', 'যেমন: কমলনগর')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tx('Address', 'পূর্ণ ঠিকানা')}
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={profileForm.address}
              onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          {canEdit && (
            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={saving || processingLogo}
                className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {saving ? tx('Saving...', 'সেভ হচ্ছে...') : tx('Update', 'আপডেট করুন')}
                </span>
              </button>
            </div>
          )}
        </form>
      </div>
    );
  }

  // --- mode === 'ms-startup' ---
  const activeCategoryMeta =
    startupCategories.find((c) => c.key === selectedCategory) || startupCategories[0];
  const currentCategoryValues = getCategoryValues(selectedCategory);

  return (
    <div className="space-y-5">
      {/* Top Default Active Academic Year Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-blue-50 text-[#2563eb] flex items-center justify-center shrink-0">
            <ListChecks className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {tx('Institute Startup Configuration', 'প্রতিষ্ঠান স্টার্টআপ সেটআপ (Startup)')}
            </h2>
            <p className="text-xs text-slate-500">
              {tx(
                'Manage your institute’s core dropdown categories: years, sessions, departments, classes, shifts, sections, groups, and student categories.',
                'পুরো সফটওয়্যারের মূল তালিকাগুলো (বছর, সেশন, বিভাগ, শ্রেণি, শিফট, শাখা, গ্রুপ ও ক্যাটাগরি) এখান থেকে যোগ, এডিট বা বাদ দিন।'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="text-xs font-semibold text-slate-700">
            {tx('Active Year:', 'চলমান বছর:')}
          </label>
          <select
            value={selectedActiveYear}
            disabled={!canEdit || saving}
            onChange={(e) => setSelectedActiveYear(e.target.value)}
            className="px-3 py-1.5 text-xs font-mono-num font-semibold border border-slate-300 rounded-lg bg-white"
          >
            {masterConfig.academicYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
          {canEdit && (
            <button
              type="button"
              disabled={saving || selectedActiveYear === masterConfig.activeYear}
              onClick={() => void handleSaveActiveYear()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{tx('Set Active Year', 'সেট করুন')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Safe Read-Only New Academic Year Readiness Card */}
      <div className="bg-white border border-emerald-200/90 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-emerald-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {tx(
                  `New Academic Year Readiness (${currentActiveYear} → ${targetReadyYear})`,
                  `নতুন শিক্ষাবর্ষ প্রস্তুতি (${currentActiveYear} → ${targetReadyYear})`
                )}
              </h3>
              <p className="text-[11px] text-slate-500">
                {tx(
                  'Read-only overview before switching Active Year. Does not modify or delete any student records automatically.',
                  'এটি শুধু প্রস্তুতির অবস্থা দেখায় — কোনো শিক্ষার্থীর তথ্য নিজে থেকে পরিবর্তন বা মুছে ফেলে না।'
                )}
              </p>
            </div>
          </div>

          {onNavigate && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('ms-class-mapping')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-blue-600" />
                <span>{tx('Class Mapping', 'ক্লাস ম্যাপিং')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('stu-promo-merit')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer"
              >
                <GraduationCap className="w-3.5 h-3.5" />
                <span>{tx('Promotion', 'প্রমোশন')}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('ms-academic-calendar')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5 text-amber-600" />
                <span>{tx('Calendar', 'ক্যালেন্ডার')}</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Tile 1: Target Year in List */}
          <div
            className={`rounded-lg border p-3 ${
              yearReadiness.hasTargetInList
                ? 'bg-emerald-50/60 border-emerald-200'
                : 'bg-amber-50/70 border-amber-200'
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-slate-600">
              <span>{tx(`Year ${targetReadyYear}`, `শিক্ষাবর্ষ ${targetReadyYear}`)}</span>
              {yearReadiness.hasTargetInList ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span
                className={`text-xs font-bold ${
                  yearReadiness.hasTargetInList ? 'text-emerald-800' : 'text-amber-800'
                }`}
              >
                {yearReadiness.hasTargetInList
                  ? tx('Ready in list', 'তালিকায় প্রস্তুত')
                  : tx('Not added yet', 'যোগ করা হয়নি')}
              </span>
              {!yearReadiness.hasTargetInList && canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleQuickAddTargetYear()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3 h-3" />
                  <span>{tx('Add', 'যোগ')}</span>
                </button>
              )}
            </div>
          </div>

          {/* Tile 2: Class Mappings for Target Year */}
          <div
            className={`rounded-lg border p-3 ${
              yearReadiness.targetMappingsCount > 0
                ? 'bg-emerald-50/60 border-emerald-200'
                : 'bg-amber-50/70 border-amber-200'
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-slate-600">
              <span>{tx(`${targetReadyYear} Mappings`, `${targetReadyYear} ম্যাপিং`)}</span>
              {yearReadiness.targetMappingsCount > 0 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              )}
            </div>
            <div className="mt-1 text-lg font-bold font-mono-num text-slate-900">
              {yearReadiness.targetMappingsCount}
            </div>
            <div className="text-[10.5px] text-slate-500">
              {yearReadiness.targetMappingsCount > 0
                ? tx('Active class setups', 'সক্রিয় শ্রেণি সেটআপ')
                : tx('Set up before enrollment', 'ভর্তির আগে সেট করুন')}
            </div>
          </div>

          {/* Tile 3: Active Students Still in Current Year */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold text-slate-600">
              {tx(`In ${currentActiveYear} (Active)`, `${currentActiveYear}-এ সক্রিয়`)}
            </div>
            <div className="mt-1 text-lg font-bold font-mono-num text-slate-900">
              {yearReadiness.currentYearStudents}
            </div>
            <div className="text-[10.5px] text-slate-500">
              {yearReadiness.currentYearStudents > 0 && targetReadyYear !== currentActiveYear
                ? tx('Pending promotion', 'প্রমোশন বাকি আছে')
                : tx('All set', 'সব হালনাগাদ')}
            </div>
          </div>

          {/* Tile 4: Active Students Already in Target Year */}
          <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3">
            <div className="text-[11px] font-semibold text-blue-800">
              {tx(`In ${targetReadyYear} (Active)`, `${targetReadyYear}-এ সক্রিয়`)}
            </div>
            <div className="mt-1 text-lg font-bold font-mono-num text-blue-900">
              {yearReadiness.targetYearStudents}
            </div>
            <div className="text-[10.5px] text-blue-700/80">
              {tx('Promoted / enrolled', 'প্রমোটেড বা ভর্তি')}
            </div>
          </div>
        </div>
      </div>

      {/* Reference Startup Manager: Category Type -> New Value -> Data Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Category Selector & Summary Cards */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="text-xs font-bold text-slate-800 px-1 pb-1">
            {tx('Category Type', 'ক্যাটাগরির ধরন নির্বাচন করুন')}
          </div>
          <div className="space-y-1">
            {startupCategories.map((cat) => {
              const count = getCategoryValues(cat.key).length;
              const isSelected = selectedCategory === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat.key);
                    setEditingIndex(null);
                    setNewValue('');
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-xs rounded-lg border transition-colors text-left ${
                    isSelected
                      ? 'bg-[#2563eb] text-white border-[#2563eb] font-semibold'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span>{tx(cat.labelEn, cat.labelBn)}</span>
                  <span
                    className={`font-mono-num text-[11px] px-2 py-0.5 rounded ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Add Value + Subcategory Values Table */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {tx(activeCategoryMeta.labelEn, activeCategoryMeta.labelBn)}
              </h3>
              <p className="text-xs text-slate-500">
                {tx(
                  `Add or update items for ${activeCategoryMeta.labelEn}.`,
                  `${activeCategoryMeta.labelBn}-এর জন্য নতুন মান যোগ বা পরিবর্তন করুন।`
                )}
              </p>
            </div>

            {canEdit && (
              <form onSubmit={handleAddValue} className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
                <input
                  type="text"
                  required
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder={tx(
                    `New Value (${activeCategoryMeta.hintEn})`,
                    `নতুন মান লিখুন (${activeCategoryMeta.hintBn})`
                  )}
                  className="w-full sm:flex-1 sm:min-w-[200px] px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Save Value', 'যোগ করুন')}</span>
                </button>
              </form>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {tx(
                  `${activeCategoryMeta.labelEn} Values (${currentCategoryValues.length})`,
                  `${activeCategoryMeta.labelBn} তালিকা (${currentCategoryValues.length})`
                )}
              </h3>
            </div>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {currentCategoryValues.map((val, idx) => {
                const isEditing = editingIndex === idx;
                const isActiveYear =
                  selectedCategory === 'academicYears' && masterConfig.activeYear === val;
                return (
                  <div key={`m-${val}-${idx}`} className="p-3.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono-num text-slate-400">#{idx + 1}</span>
                        {isActiveYear && (
                          <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                            {tx('Active Year', 'চালু বছর')}
                          </span>
                        )}
                      </div>
                      {isEditing ? (
                        <input
                          type="text"
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                          className="mt-1 w-full px-2.5 py-1.5 text-xs border border-[#2563eb] rounded-md"
                        />
                      ) : (
                        <p className="text-xs font-semibold text-slate-900 truncate mt-0.5">{val}</p>
                      )}
                    </div>
                    {canEdit && (
                      <div className="inline-flex items-center gap-1 shrink-0">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleSaveRename(idx)}
                              className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#2563eb] rounded"
                            >
                              {tx('Update', 'আপডেট')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingIndex(null);
                                setEditingValue('');
                              }}
                              className="p-1.5 text-slate-500 hover:bg-slate-100 rounded"
                              aria-label={tx('Cancel', 'বাতিল')}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingIndex(idx);
                                setEditingValue(val);
                              }}
                              className="p-2 text-slate-600 hover:text-[#2563eb] hover:bg-blue-50 rounded"
                              aria-label={tx('Edit item', 'পরিবর্তন করুন')}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleRemoveValue(val)}
                              className="p-2 text-rose-600 hover:bg-rose-50 rounded"
                              aria-label={tx('Remove item', 'মুছে ফেলুন')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-4 w-16">{tx('SL', 'ক্রমিক')}</th>
                    <th className="py-2.5 px-4">{tx('Value / Name', 'মান / নাম')}</th>
                    <th className="py-2.5 px-4 w-28">{tx('Default', 'অবস্থা')}</th>
                    {canEdit && (
                      <th className="py-2.5 px-4 text-right w-32">{tx('Action', 'অ্যাকশন')}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {currentCategoryValues.map((val, idx) => {
                    const isEditing = editingIndex === idx;
                    const isActiveYear =
                      selectedCategory === 'academicYears' && masterConfig.activeYear === val;
                    return (
                      <tr key={`${val}-${idx}`} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono-num text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editingValue}
                              onChange={(e) => setEditingValue(e.target.value)}
                              className="w-full max-w-xs px-2.5 py-1 text-xs border border-[#2563eb] rounded-md"
                            />
                          ) : (
                            val
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          {isActiveYear ? (
                            <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                              {tx('Active Year', 'চালু বছর')}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        {canEdit && (
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void handleSaveRename(idx)}
                                    className="px-2 py-1 text-[11px] font-semibold text-white bg-[#2563eb] rounded"
                                  >
                                    {tx('Update', 'আপডেট')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingIndex(null);
                                      setEditingValue('');
                                    }}
                                    className="p-1 text-slate-500 hover:bg-slate-100 rounded"
                                    aria-label={tx('Cancel', 'বাতিল')}
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingIndex(idx);
                                      setEditingValue(val);
                                    }}
                                    className="p-1.5 text-slate-600 hover:text-[#2563eb] hover:bg-blue-50 rounded"
                                    aria-label={tx('Edit item', 'পরিবর্তন করুন')}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void handleRemoveValue(val)}
                                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded"
                                    aria-label={tx('Remove item', 'মুছে ফেলুন')}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
