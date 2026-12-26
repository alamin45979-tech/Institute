import React, { useEffect, useMemo, useState } from 'react';
import { isValidPhone11, sanitizePhoneInput } from '../lib/inputValidation';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import { getHrDirectory, saveHrDirectory, saveHrDirectoryMeta } from '../services/hrService';
import type {
  AcademicMasterPayload,
  HrAssignmentsPayload,
  HrSettingsConfig,
  Institute,
  InstituteStats,
  StaffCategory,
  StaffGender,
  StaffMemberRecord,
} from '../types/portal';

export type HrReferenceScreenMode =
  | 'hr-settings'
  | 'hr-excel-form'
  | 'hr-profile'
  | 'hr-status'
  | 'hr-account-mapping'
  | 'hr-assigned-subjects'
  | 'hr-teacher-list';

interface HrReferenceSuiteProps {
  mode: HrReferenceScreenMode;
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  staff: StaffMemberRecord[];
  assignments: HrAssignmentsPayload;
  onStaffUpdated: (nextStaff: StaffMemberRecord[], nextStats: InstituteStats) => void;
  onGoEnroll: () => void;
}

const CATEGORIES: StaffCategory[] = ['Teacher', 'Admin Staff', 'Accountant', 'Support Staff'];
const GENDERS: StaffGender[] = ['Male', 'Female', 'Other'];
const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const DEFAULT_HR_SETTINGS: HrSettingsConfig = {
  idPrefix: 'EMP',
  designations: [
    'Principal',
    'Vice Principal',
    'Headmaster',
    'Senior Teacher',
    'Assistant Teacher',
    'Lecturer',
    'Assistant Professor',
    'Accountant',
    'Office Admin',
    'Lab Assistant',
    'Librarian',
    'Office Assistant',
  ],
  hrDepartments: ['Administration', 'Academic', 'Science', 'Humanities', 'Business Studies', 'Accounts', 'Library'],
  workingHoursPerDay: 6,
  defaultShift: 'Day',
};

function csvCell(value: unknown): string {
  const s = String(value ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const HrReferenceSuite: React.FC<HrReferenceSuiteProps> = ({
  mode,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  staff,
  assignments,
  onStaffUpdated,
  onGoEnroll,
}) => {
  const { tx } = useLanguage();
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | StaffCategory>('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL');
  const [yearFilter, setYearFilter] = useState(
    masterConfig.activeYear || masterConfig.academicYears[0] || '2026'
  );
  const [teacherFilter, setTeacherFilter] = useState('ALL');

  // Inline edit drafts
  const [drafts, setDrafts] = useState<Record<string, Partial<StaffMemberRecord>>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkStatusNote, setBulkStatusNote] = useState('');

  // Settings state
  const [hrSettings, setHrSettings] = useState<HrSettingsConfig>(DEFAULT_HR_SETTINGS);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [newDesignation, setNewDesignation] = useState('');
  const [newHrDept, setNewHrDept] = useState('');

  // Excel/CSV import state
  const [csvFileName, setCsvFileName] = useState('');
  const [csvPreview, setCsvPreview] = useState<Omit<StaffMemberRecord, 'id'>[]>([]);

  useEffect(() => {
    setFeedback(null);
    setDrafts({});
    setSelectedIds(new Set());
    if (mode === 'hr-teacher-list') {
      setStatusFilter('active');
    } else {
      setStatusFilter('ALL');
    }
  }, [mode]);

  useEffect(() => {
    if (mode !== 'hr-settings' && mode !== 'hr-profile' && mode !== 'hr-excel-form') return;
    let cancelled = false;
    async function load() {
      setLoadingSettings(true);
      try {
        const dir = await getHrDirectory(institute.id);
        if (!cancelled && dir.hrSettings) {
          setHrSettings({
            ...DEFAULT_HR_SETTINGS,
            ...dir.hrSettings,
          });
        }
      } finally {
        if (!cancelled) setLoadingSettings(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [institute.id, mode]);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...staff]
      .filter((s) => {
        if (catFilter !== 'ALL' && s.roleCategory !== catFilter) return false;
        if (deptFilter !== 'ALL' && s.department !== deptFilter) return false;
        if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.employeeCode.toLowerCase().includes(q) ||
          s.designation.toLowerCase().includes(q) ||
          s.phone.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
  }, [staff, catFilter, deptFilter, statusFilter, search]);

  const allDepartments = useMemo(() => {
    const set = new Set<string>([
      ...masterConfig.departments,
      ...hrSettings.hrDepartments,
      ...staff.map((s) => s.department).filter(Boolean),
    ]);
    return Array.from(set);
  }, [masterConfig.departments, hrSettings.hrDepartments, staff]);

  const setDraftField = <K extends keyof StaffMemberRecord>(
    id: string,
    key: K,
    value: StaffMemberRecord[K]
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || {}), [key]: value },
    }));
  };

  const getVal = <K extends keyof StaffMemberRecord>(
    row: StaffMemberRecord,
    key: K
  ): StaffMemberRecord[K] => {
    const d = drafts[row.id];
    if (d && key in d) return d[key] as StaffMemberRecord[K];
    return row[key];
  };

  const dirtyCount = Object.keys(drafts).length;

  const handleSaveDrafts = async () => {
    if (!canEdit || !dirtyCount) return;
    for (const s of staff) {
      const patch = drafts[s.id];
      if (!patch) continue;
      if ('phone' in patch && String(patch.phone || '').trim() && !isValidPhone11(String(patch.phone || ''))) {
        setFeedback({
          type: 'error',
          text: tx(
            `Phone number for ${s.name} must be exactly 11 digits.`,
            `${s.name}-এর মোবাইল নাম্বার অবশ্যই ১১ ডিজিটের হতে হবে।`
          ),
        });
        return;
      }
      if (
        'mobileBankingNo' in patch &&
        String(patch.mobileBankingNo || '').trim() &&
        !isValidPhone11(String(patch.mobileBankingNo || ''))
      ) {
        setFeedback({
          type: 'error',
          text: tx(
            `Mobile Banking number for ${s.name} must be exactly 11 digits.`,
            `${s.name}-এর মোবাইল ব্যাংকিং নাম্বার অবশ্যই ১১ ডিজিটের হতে হবে।`
          ),
        });
        return;
      }
    }
    setSaving(true);
    setFeedback(null);
    try {
      const nextStaff = staff.map((s) => (drafts[s.id] ? { ...s, ...drafts[s.id] } : s));
      const { nextStats } = await saveHrDirectory(institute, currentUid, nextStaff);
      onStaffUpdated(nextStaff, nextStats);
      setDrafts({});
      setFeedback({
        type: 'success',
        text: tx(
          `Saved changes for ${dirtyCount} staff member(s).`,
          `${dirtyCount} জন শিক্ষক/স্টাফের তথ্য সংরক্ষিত হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save staff updates.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAutoGenerateEmpIds = () => {
    const prefix = (hrSettings.idPrefix || institute.code || 'EMP').toUpperCase();
    const nextDrafts: Record<string, Partial<StaffMemberRecord>> = { ...drafts };
    filteredStaff.forEach((s, idx) => {
      nextDrafts[s.id] = {
        ...(nextDrafts[s.id] || {}),
        employeeCode: `${prefix}-${String(idx + 1).padStart(3, '0')}`,
      };
    });
    setDrafts(nextDrafts);
  };

  const handleSaveSettings = async () => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveHrDirectoryMeta(institute.id, currentUid, { hrSettings });
      setFeedback({
        type: 'success',
        text: tx('HR Settings saved.', 'HR সেটিংস সফলভাবে সংরক্ষিত হয়েছে।'),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save HR settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    downloadCsv(
      'hr-staff-import-template.csv',
      [
        'employeeCode',
        'name',
        'roleCategory',
        'designation',
        'department',
        'phone',
        'email',
        'gender',
        'joiningDate',
        'qualification',
        'basicSalary',
        'allowances',
      ],
      [
        [
          `${hrSettings.idPrefix || 'EMP'}-001`,
          'Md. Rafiqul Islam',
          'Teacher',
          'Senior Teacher',
          masterConfig.departments[0] || 'School',
          '01711000001',
          'rafiq@example.com',
          'Male',
          new Date().toISOString().slice(0, 10),
          'M.Sc, B.Ed',
          '22000',
          '5000',
        ],
        [
          `${hrSettings.idPrefix || 'EMP'}-002`,
          'Fatema Khatun',
          'Teacher',
          'Assistant Teacher',
          masterConfig.departments[0] || 'School',
          '01711000002',
          'fatema@example.com',
          'Female',
          new Date().toISOString().slice(0, 10),
          'M.A (English)',
          '18000',
          '4000',
        ],
      ]
    );
  };

  const handleParseCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const today = new Date().toISOString().slice(0, 10);
    const parsed: Omit<StaffMemberRecord, 'id'>[] = [];
    const prefix = (hrSettings.idPrefix || 'EMP').toUpperCase();

    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      if (i === 0 && cols[0].toLowerCase().includes('code')) continue;
      if (cols.length < 2 || !cols[1]) continue;
      const rawCat = cols[2] as StaffCategory;
      const roleCategory: StaffCategory = CATEGORIES.includes(rawCat) ? rawCat : 'Teacher';
      const rawGender = cols[7] as StaffGender;
      const gender: StaffGender = GENDERS.includes(rawGender) ? rawGender : 'Male';
      parsed.push({
        employeeCode: cols[0] || `${prefix}-${String(staff.length + parsed.length + 1).padStart(3, '0')}`,
        name: cols[1],
        roleCategory,
        designation: cols[3] || 'Assistant Teacher',
        department: cols[4] || masterConfig.departments[0] || 'School',
        phone: cols[5] || '',
        email: cols[6] || '',
        gender,
        joiningDate: cols[8] || today,
        qualification: cols[9] || '',
        basicSalary: Math.max(0, Number.parseFloat(cols[10]) || 0),
        allowances: Math.max(0, Number.parseFloat(cols[11]) || 0),
        shift: hrSettings.defaultShift || 'Day',
        status: 'active',
      });
    }
    e.target.value = '';
    setCsvPreview(parsed);
    setFeedback(
      parsed.length > 0
        ? {
            type: 'success',
            text: tx(
              `Parsed ${parsed.length} row(s) from ${file.name}. Review and click Import Staff.`,
              `${file.name} থেকে ${parsed.length}টি সারি পড়া হয়েছে। যাচাই করে Import Staff ক্লিক করুন।`
            ),
          }
        : {
            type: 'error',
            text: tx('No valid staff rows found in CSV.', 'CSV ফাইলে সঠিক কোনো সারি পাওয়া যায়নি।'),
          }
    );
  };

  const handleImportCsvStaff = async () => {
    if (!canEdit || !csvPreview.length) return;
    setSaving(true);
    setFeedback(null);
    try {
      const newRecords: StaffMemberRecord[] = csvPreview.map((row, idx) => ({
        ...row,
        id: `hr_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      }));
      const combined = [...staff, ...newRecords];
      const { nextStats } = await saveHrDirectory(institute, currentUid, combined);
      onStaffUpdated(combined, nextStats);
      setCsvPreview([]);
      setCsvFileName('');
      setFeedback({
        type: 'success',
        text: tx(
          `Successfully imported ${newRecords.length} staff member(s).`,
          `${newRecords.length} জন শিক্ষক/স্টাফ সফলভাবে ইমপোর্ট হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Import failed.',
      });
    } finally {
      setSaving(false);
    }
  };

  const filteredSubjectAssignments = useMemo(() => {
    return assignments.subjectTeachers.filter((a) => {
      if (yearFilter !== 'ALL' && a.academicYear !== yearFilter) return false;
      if (deptFilter !== 'ALL' && a.department !== deptFilter) return false;
      if (teacherFilter !== 'ALL' && a.staffId !== teacherFilter) return false;
      return true;
    });
  }, [assignments.subjectTeachers, yearFilter, deptFilter, teacherFilter]);

  const headerMeta: Record<HrReferenceScreenMode, { title: string; subtitle: string }> = {
    'hr-settings': {
      title: tx('HR Settings', 'HR সেটিংস'),
      subtitle: tx(
        'Manage employee ID prefix, working hours, designations, and HR departments.',
        'কর্মচারী আইডি প্রিফিক্স, কর্মঘণ্টা, পদবি ও বিভাগসমূহ পরিচালনা করুন।'
      ),
    },
    'hr-excel-form': {
      title: tx('HR Registration: Excel / CSV Entry', 'এক্সেল / CSV দিয়ে স্টাফ নিয়োগ'),
      subtitle: tx(
        'Download the template CSV, fill in teacher/staff details, preview, and bulk import.',
        'স্যাম্পল CSV ডাউনলোড করে শিক্ষক ও স্টাফদের তথ্য একসাথে ইমপোর্ট করুন।'
      ),
    },
    'hr-profile': {
      title: tx('Update: HR Profile', 'HR প্রোফাইল আপডেট'),
      subtitle: tx(
        'Inline bulk update employee code, name, designation, department, contact, salary, and NID.',
        'একসাথে শিক্ষক ও স্টাফদের আইডি, নাম, পদবি, বিভাগ, মোবাইল, বেতন ও এনআইডি আপডেট করুন।'
      ),
    },
    'hr-status': {
      title: tx('Update: HR Status', 'স্টাফ স্ট্যাটাস আপডেট'),
      subtitle: tx(
        'Activate or deactivate teacher/staff profiles individually or in bulk with notes.',
        'একক বা একসাথে শিক্ষক ও স্টাফদের সক্রিয়/নিষ্ক্রিয় করুন।'
      ),
    },
    'hr-account-mapping': {
      title: tx('Assign: Account Mapping', 'অ্যাকাউন্ট ম্যাপিং'),
      subtitle: tx(
        'Link bank account numbers, mobile banking (bKash/Nagad), and portal usernames to each staff member.',
        'প্রতিটি শিক্ষক/স্টাফের ব্যাংক, মোবাইল ব্যাংকিং ও পোর্টাল ইউজারনেম যুক্ত করুন।'
      ),
    },
    'hr-assigned-subjects': {
      title: tx('Report: Assigned Subjects', 'নির্ধারিত বিষয়সমূহের রিপোর্ট'),
      subtitle: tx(
        'Printable and CSV-exportable overview of subject teachers assigned per department and year.',
        'বিভাগ ও শিক্ষাবর্ষ অনুযায়ী নির্ধারিত বিষয় শিক্ষকদের তালিকা।'
      ),
    },
    'hr-teacher-list': {
      title: tx('Report: Teacher & Staff List', 'শিক্ষক ও স্টাফ তালিকা রিপোর্ট'),
      subtitle: tx(
        'Printable directory report showing employee ID, designation, department, qualification, and phone.',
        'আইডি, পদবি, বিভাগ, যোগ্যতা ও মোবাইলসহ প্রিন্টযোগ্য তালিকা।'
      ),
    },
  };

  const isBulkEdit = mode === 'hr-profile' || mode === 'hr-status' || mode === 'hr-account-mapping';
  const isReport = mode === 'hr-assigned-subjects' || mode === 'hr-teacher-list';

  const handleExportReport = () => {
    if (mode === 'hr-assigned-subjects') {
      downloadCsv(
        `assigned-subjects-${yearFilter}.csv`,
        ['Academic Year', 'Department', 'Subject Code', 'Subject Name', 'Employee Code', 'Teacher Name'],
        filteredSubjectAssignments.map((a) => [
          a.academicYear,
          a.department,
          a.subjectCode,
          a.subjectName,
          a.employeeCode,
          a.staffName,
        ])
      );
    } else if (mode === 'hr-teacher-list') {
      downloadCsv(
        'teacher-staff-list.csv',
        ['Employee Code', 'Name', 'Category', 'Designation', 'Department', 'Gender', 'Phone', 'Email', 'Qualification', 'Joining Date', 'Status'],
        filteredStaff.map((s) => [
          s.employeeCode,
          s.name,
          s.roleCategory,
          s.designation,
          s.department,
          s.gender,
          s.phone,
          s.email,
          s.qualification,
          s.joiningDate,
          s.status,
        ])
      );
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h2 className="text-base font-bold text-slate-900">{headerMeta[mode].title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{headerMeta[mode].subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode === 'hr-settings' && (
            <button
              type="button"
              disabled={!canEdit || saving}
              onClick={() => void handleSaveSettings()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? tx('Saving...', 'সংরক্ষণ হচ্ছে...') : tx('Save Settings', 'সেটিংস সেভ করুন')}</span>
            </button>
          )}
          {mode === 'hr-profile' && filteredStaff.length > 0 && canEdit && (
            <button
              type="button"
              onClick={handleAutoGenerateEmpIds}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1d4ed8] bg-blue-50 border border-blue-200 hover:bg-blue-100/70 rounded-lg"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{tx('Auto HR ID', 'অটো HR আইডি')}</span>
            </button>
          )}
          {isBulkEdit && dirtyCount > 0 && (
            <button
              type="button"
              onClick={() => setDrafts({})}
              className="px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              {tx('Discard', 'বাতিল')} ({dirtyCount})
            </button>
          )}
          {isBulkEdit && (
            <button
              type="button"
              disabled={!canEdit || dirtyCount === 0 || saving}
              onClick={() => void handleSaveDrafts()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                  : tx(`Save Changes (${dirtyCount})`, `পরিবর্তন সেভ (${dirtyCount})`)}
              </span>
            </button>
          )}
          {isReport && (
            <>
              <button
                type="button"
                onClick={handleExportReport}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tx('Export CSV', 'CSV ডাউনলোড')}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{tx('Print Report', 'প্রিন্ট করুন')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {isReport && (
        <div className="hidden print:block text-center border-b border-slate-300 pb-3 mb-2">
          <div className="text-lg font-bold text-slate-900">{institute.name}</div>
          <div className="text-xs text-slate-600">{institute.address}</div>
          <div className="text-sm font-semibold text-slate-800 mt-1">{headerMeta[mode].title}</div>
        </div>
      )}

      {feedback && (
        <div
          className={`ip-anim-toast p-3 rounded-xl border text-xs flex items-center gap-2 print:hidden ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ============ 1. HR SETTINGS ============ */}
      {mode === 'hr-settings' && (
        loadingSettings ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-[#2563eb]" />
            {tx('Loading HR settings...', 'লোড হচ্ছে...')}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 lg:col-span-2">
              <div className="text-xs font-bold text-slate-900">
                {tx('General HR Defaults', 'সাধারণ HR সেটিংস')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Employee ID Prefix', 'আইডি প্রিফিক্স')}
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={hrSettings.idPrefix}
                    onChange={(e) => setHrSettings((p) => ({ ...p, idPrefix: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Default Shift', 'ডিফল্ট শিফট')}
                  </label>
                  <select
                    disabled={!canEdit}
                    value={hrSettings.defaultShift}
                    onChange={(e) => setHrSettings((p) => ({ ...p, defaultShift: e.target.value }))}
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    {masterConfig.shifts.map((sh) => (
                      <option key={sh} value={sh}>{sh}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Working Hours / Day', 'দৈনিক কর্মঘণ্টা')}
                  </label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min={1}
                    max={16}
                    disabled={!canEdit}
                    value={hrSettings.workingHoursPerDay}
                    onChange={(e) =>
                      setHrSettings((p) => ({
                        ...p,
                        workingHoursPerDay: Math.max(1, Number.parseInt(e.target.value, 10) || 6),
                      }))
                    }
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
              </div>
            </div>

            {/* Designations */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="text-xs font-bold text-slate-900">
                {tx('Designations', 'পদবিসমূহ')} ({hrSettings.designations.length})
              </div>
              {canEdit && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newDesignation}
                    onChange={(e) => setNewDesignation(e.target.value)}
                    placeholder={tx('Add new designation...', 'নতুন পদবি লিখুন...')}
                    className="flex-1 px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newDesignation.trim();
                      if (!clean || hrSettings.designations.includes(clean)) return;
                      setHrSettings((p) => ({ ...p, designations: [...p.designations, clean] }));
                      setNewDesignation('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{tx('Add', 'যোগ')}</span>
                  </button>
                </div>
              )}
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-64 overflow-y-auto">
                {hrSettings.designations.map((des) => (
                  <div key={des} className="px-3 py-2 text-xs flex items-center justify-between">
                    <span className="text-slate-800">{des}</span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          setHrSettings((p) => ({
                            ...p,
                            designations: p.designations.filter((x) => x !== des),
                          }))
                        }
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* HR Departments */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="text-xs font-bold text-slate-900">
                {tx('HR Departments', 'HR বিভাগসমূহ')} ({hrSettings.hrDepartments.length})
              </div>
              {canEdit && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newHrDept}
                    onChange={(e) => setNewHrDept(e.target.value)}
                    placeholder={tx('Add department...', 'নতুন বিভাগ লিখুন...')}
                    className="flex-1 px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newHrDept.trim();
                      if (!clean || hrSettings.hrDepartments.includes(clean)) return;
                      setHrSettings((p) => ({ ...p, hrDepartments: [...p.hrDepartments, clean] }));
                      setNewHrDept('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{tx('Add', 'যোগ')}</span>
                  </button>
                </div>
              )}
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-64 overflow-y-auto">
                {hrSettings.hrDepartments.map((d) => (
                  <div key={d} className="px-3 py-2 text-xs flex items-center justify-between">
                    <span className="text-slate-800">{d}</span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          setHrSettings((p) => ({
                            ...p,
                            hrDepartments: p.hrDepartments.filter((x) => x !== d),
                          }))
                        }
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )
      )}

      {/* ============ 2. HR EXCEL / CSV FORM ============ */}
      {mode === 'hr-excel-form' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center mx-auto">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">
                {tx('Bulk Staff Upload (CSV / Excel Export)', 'একসাথে শিক্ষক/স্টাফ ইমপোর্ট (CSV)')}
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-lg mx-auto">
                {tx(
                  'Download the formatted CSV template, save your Excel sheet as CSV (UTF-8), and upload below.',
                  'প্রথমে টেমপ্লেট CSV ডাউনলোড করুন, এক্সেলে তথ্য পূরণ করে CSV (UTF-8) হিসেবে সেভ করুন এবং নিচে আপলোড করুন।'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleDownloadSampleCsv}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tx('Download CSV Template', 'স্যাম্পল CSV ডাউনলোড')}</span>
              </button>
              {canEdit && (
                <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{csvFileName || tx('Choose CSV File', 'CSV ফাইল নির্বাচন করুন')}</span>
                  <input type="file" accept=".csv,.txt" className="hidden" onChange={(e) => void handleParseCsv(e)} />
                </label>
              )}
            </div>
          </div>

          {csvPreview.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-3.5 border-b border-slate-200 bg-blue-50/60 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#1e40af] tabular-nums">
                  {tx(`Preview: ${csvPreview.length} staff row(s) ready`, `প্রিভিউ: ${csvPreview.length} জন প্রস্তুত`)}
                </span>
                <button
                  type="button"
                  disabled={!canEdit || saving}
                  onClick={() => void handleImportCsvStaff()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? tx('Importing...', 'ইমপোর্ট হচ্ছে...') : tx('Import Staff', 'ইমপোর্ট করুন')}</span>
                </button>
              </div>
              <div className="md:hidden divide-y divide-slate-200">
                {csvPreview.map((r, idx) => (
                  <div key={`${r.employeeCode}-${idx}`} className="p-3.5 space-y-1 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{r.name}</div>
                        <div className="text-[11px] text-slate-500">
                          <span className="font-mono-num">{r.employeeCode}</span> · {r.designation} · {r.department}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCsvPreview((p) => p.filter((_, i) => i !== idx))}
                        className="p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-600 font-mono-num flex flex-wrap gap-x-3">
                      <span>{r.roleCategory}</span>
                      {r.phone && <span>{r.phone}</span>}
                      <span>৳{(r.basicSalary + r.allowances).toLocaleString('en-US')}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">{tx('Code', 'কোড')}</th>
                      <th className="px-3 py-2">{tx('Name', 'নাম')}</th>
                      <th className="px-3 py-2">{tx('Category', 'ক্যাটাগরি')}</th>
                      <th className="px-3 py-2">{tx('Designation', 'পদবি')}</th>
                      <th className="px-3 py-2">{tx('Department', 'বিভাগ')}</th>
                      <th className="px-3 py-2">{tx('Phone', 'মোবাইল')}</th>
                      <th className="px-3 py-2 text-right">{tx('Salary', 'বেতন')}</th>
                      <th className="px-3 py-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {csvPreview.map((r, idx) => (
                      <tr key={`${r.employeeCode}-${idx}`}>
                        <td className="px-3 py-2 font-mono-num">{r.employeeCode}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900">{r.name}</td>
                        <td className="px-3 py-2 text-slate-600">{r.roleCategory}</td>
                        <td className="px-3 py-2 text-slate-600">{r.designation}</td>
                        <td className="px-3 py-2 text-slate-600">{r.department}</td>
                        <td className="px-3 py-2 font-mono-num">{r.phone}</td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {(r.basicSalary + r.allowances).toLocaleString('en-US')}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => setCsvPreview((p) => p.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ============ FILTER BAR FOR PROFILE / STATUS / ACCOUNT MAPPING / TEACHER LIST ============ */}
      {(isBulkEdit || mode === 'hr-teacher-list') && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 print:hidden">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Category', 'ক্যাটাগরি')}
            </label>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as 'ALL' | StaffCategory)}
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            >
              <option value="ALL">{tx('All Categories', 'সকল ক্যাটাগরি')}</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Department', 'বিভাগ')}
            </label>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            >
              <option value="ALL">{tx('All Departments', 'সকল বিভাগ')}</option>
              {allDepartments.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Status', 'স্ট্যাটাস')}
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'active' | 'inactive')}
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            >
              <option value="ALL">{tx('All Status', 'সবগুলো')}</option>
              <option value="active">{tx('Active', 'সক্রিয়')}</option>
              <option value="inactive">{tx('Inactive', 'নিষ্ক্রিয়')}</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Search', 'খুঁজুন')}
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tx('Name, ID, phone...', 'নাম, আইডি, ফোন...')}
                className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* Empty state if no staff */}
      {(isBulkEdit || mode === 'hr-teacher-list') && staff.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center mx-auto mb-3">
            <Users className="w-5 h-5" />
          </div>
          <div className="text-sm font-semibold text-slate-900">
            {tx('No teachers or staff enrolled yet', 'এখনো কোনো শিক্ষক বা স্টাফ যুক্ত করা হয়নি')}
          </div>
          <button
            type="button"
            onClick={onGoEnroll}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{tx('Go to Enrollment Form', 'নিয়োগ ফরমে যান')}</span>
          </button>
        </div>
      )}

      {/* ============ 3. HR PROFILE BULK UPDATE ============ */}
      {mode === 'hr-profile' && filteredStaff.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="md:hidden divide-y divide-slate-200">
            {filteredStaff.map((s) => (
              <div key={s.id} className={`p-3.5 space-y-2.5 text-xs ${drafts[s.id] ? 'bg-blue-50/40' : ''}`}>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('HR ID', 'HR আইডি')}</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={getVal(s, 'employeeCode')}
                      onChange={(e) => setDraftField(s.id, 'employeeCode', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Name', 'নাম')}</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={getVal(s, 'name')}
                      onChange={(e) => setDraftField(s.id, 'name', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Category', 'ক্যাটাগরি')}</label>
                    <select
                      disabled={!canEdit}
                      value={getVal(s, 'roleCategory')}
                      onChange={(e) => setDraftField(s.id, 'roleCategory', e.target.value as StaffCategory)}
                      className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                    >
                      {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Designation', 'পদবি')}</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={getVal(s, 'designation')}
                      onChange={(e) => setDraftField(s.id, 'designation', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Department', 'বিভাগ')}</label>
                    <select
                      disabled={!canEdit}
                      value={getVal(s, 'department')}
                      onChange={(e) => setDraftField(s.id, 'department', e.target.value)}
                      className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                    >
                      {allDepartments.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Shift', 'শিফট')}</label>
                    <select
                      disabled={!canEdit}
                      value={getVal(s, 'shift') || 'Day'}
                      onChange={(e) => setDraftField(s.id, 'shift', e.target.value)}
                      className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                    >
                      {masterConfig.shifts.map((sh) => <option key={sh} value={sh}>{sh}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Phone', 'মোবাইল')}</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={11}
                      disabled={!canEdit}
                      value={getVal(s, 'phone')}
                      onChange={(e) =>
                        setDraftField(s.id, 'phone', sanitizePhoneInput(e.target.value))
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Basic', 'মূল বেতন')}</label>
                    <input
                      type="text" inputMode="decimal" data-en-num="dec" lang="en"
                      min={0}
                      disabled={!canEdit}
                      value={getVal(s, 'basicSalary')}
                      onChange={(e) =>
                        setDraftField(s.id, 'basicSalary', Math.max(0, Number.parseFloat(e.target.value) || 0))
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Blood', 'রক্ত')}</label>
                    <select
                      disabled={!canEdit}
                      value={getVal(s, 'bloodGroup') || ''}
                      onChange={(e) => setDraftField(s.id, 'bloodGroup', e.target.value)}
                      className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                    >
                      {BLOOD_GROUPS.map((bg) => <option key={bg || 'none'} value={bg}>{bg || '-'}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('NID', 'এনআইডি')}</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={getVal(s, 'nid') || ''}
                      onChange={(e) => setDraftField(s.id, 'nid', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num bg-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Email', 'ইমেইল')}</label>
                  <input
                    type="email"
                    disabled={!canEdit}
                    value={getVal(s, 'email')}
                    onChange={(e) => setDraftField(s.id, 'email', e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 min-w-[110px]">{tx('HR ID', 'HR আইডি')}</th>
                  <th className="px-3 py-2.5 min-w-[160px]">{tx('Name', 'নাম')}</th>
                  <th className="px-3 py-2.5">{tx('Category', 'ক্যাটাগরি')}</th>
                  <th className="px-3 py-2.5 min-w-[140px]">{tx('Designation', 'পদবি')}</th>
                  <th className="px-3 py-2.5 min-w-[120px]">{tx('Department', 'বিভাগ')}</th>
                  <th className="px-3 py-2.5">{tx('Shift', 'শিফট')}</th>
                  <th className="px-3 py-2.5 min-w-[120px]">{tx('Phone', 'মোবাইল')}</th>
                  <th className="px-3 py-2.5 min-w-[150px]">{tx('Email', 'ইমেইল')}</th>
                  <th className="px-3 py-2.5">{tx('Blood', 'রক্ত')}</th>
                  <th className="px-3 py-2.5 min-w-[120px]">{tx('NID', 'এনআইডি')}</th>
                  <th className="px-3 py-2.5 w-24">{tx('Basic', 'মূল বেতন')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStaff.map((s) => (
                  <tr key={s.id} className={drafts[s.id] ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={getVal(s, 'employeeCode')}
                        onChange={(e) => setDraftField(s.id, 'employeeCode', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded font-mono-num"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={getVal(s, 'name')}
                        onChange={(e) => setDraftField(s.id, 'name', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        disabled={!canEdit}
                        value={getVal(s, 'roleCategory')}
                        onChange={(e) => setDraftField(s.id, 'roleCategory', e.target.value as StaffCategory)}
                        className="px-2 py-1 border border-slate-200 rounded"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={getVal(s, 'designation')}
                        onChange={(e) => setDraftField(s.id, 'designation', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        disabled={!canEdit}
                        value={getVal(s, 'department')}
                        onChange={(e) => setDraftField(s.id, 'department', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded"
                      >
                        {allDepartments.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        disabled={!canEdit}
                        value={getVal(s, 'shift') || 'Day'}
                        onChange={(e) => setDraftField(s.id, 'shift', e.target.value)}
                        className="px-2 py-1 border border-slate-200 rounded"
                      >
                        {masterConfig.shifts.map((sh) => (
                          <option key={sh} value={sh}>{sh}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={11}
                        disabled={!canEdit}
                        value={getVal(s, 'phone')}
                        onChange={(e) =>
                          setDraftField(s.id, 'phone', sanitizePhoneInput(e.target.value))
                        }
                        className="w-full px-2 py-1 border border-slate-200 rounded font-mono-num"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="email"
                        disabled={!canEdit}
                        value={getVal(s, 'email')}
                        onChange={(e) => setDraftField(s.id, 'email', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        disabled={!canEdit}
                        value={getVal(s, 'bloodGroup') || ''}
                        onChange={(e) => setDraftField(s.id, 'bloodGroup', e.target.value)}
                        className="px-1.5 py-1 border border-slate-200 rounded"
                      >
                        {BLOOD_GROUPS.map((bg) => (
                          <option key={bg || 'none'} value={bg}>{bg || '-'}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={getVal(s, 'nid') || ''}
                        onChange={(e) => setDraftField(s.id, 'nid', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded font-mono-num"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text" inputMode="decimal" data-en-num="dec" lang="en"
                        min={0}
                        disabled={!canEdit}
                        value={getVal(s, 'basicSalary')}
                        onChange={(e) =>
                          setDraftField(s.id, 'basicSalary', Math.max(0, Number.parseFloat(e.target.value) || 0))
                        }
                        className="w-24 px-2 py-1 border border-slate-200 rounded font-mono-num text-right"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============ 4. HR STATUS ============ */}
      {mode === 'hr-status' && filteredStaff.length > 0 && (
        <>
          {canEdit && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium text-[#1e40af] tabular-nums">
                {tx(`Selected: ${selectedIds.size} staff`, `নির্বাচিত: ${selectedIds.size} জন`)}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={bulkStatusNote}
                  onChange={(e) => setBulkStatusNote(e.target.value)}
                  placeholder={tx('Optional note (e.g. Resigned / Study leave)', 'ঐচ্ছিক নোট...')}
                  className="px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg w-full sm:w-56"
                />
                <button
                  type="button"
                  disabled={!selectedIds.size}
                  onClick={() => {
                    setDrafts((prev) => {
                      const next = { ...prev };
                      selectedIds.forEach((id) => {
                        next[id] = {
                          ...(next[id] || {}),
                          status: 'active',
                          ...(bulkStatusNote.trim() ? { statusNote: bulkStatusNote.trim() } : {}),
                        };
                      });
                      return next;
                    });
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>{tx('Set Active', 'সক্রিয় করুন')}</span>
                </button>
                <button
                  type="button"
                  disabled={!selectedIds.size}
                  onClick={() => {
                    setDrafts((prev) => {
                      const next = { ...prev };
                      selectedIds.forEach((id) => {
                        next[id] = {
                          ...(next[id] || {}),
                          status: 'inactive',
                          ...(bulkStatusNote.trim() ? { statusNote: bulkStatusNote.trim() } : {}),
                        };
                      });
                      return next;
                    });
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-40 rounded-lg"
                >
                  <UserX className="w-3.5 h-3.5" />
                  <span>{tx('Set Inactive', 'নিষ্ক্রিয় করুন')}</span>
                </button>
              </div>
            </div>
          )}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-slate-200">
              <div className="px-3.5 py-2.5 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-600">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={filteredStaff.length > 0 && selectedIds.size === filteredStaff.length}
                    onChange={() =>
                      setSelectedIds(
                        selectedIds.size === filteredStaff.length
                          ? new Set()
                          : new Set(filteredStaff.map((s) => s.id))
                      )
                    }
                  />
                  <span>{tx('Select All', 'সব নির্বাচন')}</span>
                </label>
                <span>{filteredStaff.length}</span>
              </div>
              {filteredStaff.map((s) => {
                const st = getVal(s, 'status');
                return (
                  <div key={s.id} className={`p-3.5 space-y-2 text-xs ${drafts[s.id] ? 'bg-blue-50/40' : ''}`}>
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(s.id)}
                          onChange={() =>
                            setSelectedIds((prev) => {
                              const n = new Set(prev);
                              if (n.has(s.id)) n.delete(s.id);
                              else n.add(s.id);
                              return n;
                            })
                          }
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{s.name}</div>
                          <div className="text-[11px] text-slate-500">
                            <span className="font-mono-num">{s.employeeCode}</span> · {s.designation}
                          </div>
                        </div>
                      </label>
                      <select
                        disabled={!canEdit}
                        value={st}
                        onChange={(e) => setDraftField(s.id, 'status', e.target.value as 'active' | 'inactive')}
                        className={`px-2.5 py-1 border rounded-lg font-semibold ${
                          st === 'active'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-rose-50 border-rose-200 text-rose-700'
                        }`}
                      >
                        <option value="active">{tx('Active', 'সক্রিয়')}</option>
                        <option value="inactive">{tx('Inactive', 'নিষ্ক্রিয়')}</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={getVal(s, 'statusNote') || ''}
                      onChange={(e) => setDraftField(s.id, 'statusNote', e.target.value)}
                      placeholder={tx('Remark...', 'মন্তব্য...')}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 w-10">
                      <input
                        type="checkbox"
                        checked={filteredStaff.length > 0 && selectedIds.size === filteredStaff.length}
                        onChange={() =>
                          setSelectedIds(
                            selectedIds.size === filteredStaff.length
                              ? new Set()
                              : new Set(filteredStaff.map((s) => s.id))
                          )
                        }
                      />
                    </th>
                    <th className="px-3 py-2.5">{tx('HR ID', 'আইডি')}</th>
                    <th className="px-3 py-2.5">{tx('Name', 'নাম')}</th>
                    <th className="px-3 py-2.5">{tx('Designation', 'পদবি')}</th>
                    <th className="px-3 py-2.5">{tx('Status', 'স্ট্যাটাস')}</th>
                    <th className="px-3 py-2.5 min-w-[200px]">{tx('Status Note', 'নোট')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStaff.map((s) => {
                    const st = getVal(s, 'status');
                    return (
                      <tr key={s.id} className={drafts[s.id] ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(s.id)}
                            onChange={() =>
                              setSelectedIds((prev) => {
                                const n = new Set(prev);
                                if (n.has(s.id)) n.delete(s.id);
                                else n.add(s.id);
                                return n;
                              })
                            }
                          />
                        </td>
                        <td className="px-3 py-2 font-mono-num text-slate-500">{s.employeeCode}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900">{s.name}</td>
                        <td className="px-3 py-2 text-slate-600">{s.designation}</td>
                        <td className="px-3 py-1.5">
                          <select
                            disabled={!canEdit}
                            value={st}
                            onChange={(e) => setDraftField(s.id, 'status', e.target.value as 'active' | 'inactive')}
                            className={`px-2 py-1 border rounded font-semibold ${
                              st === 'active'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : 'bg-rose-50 border-rose-200 text-rose-700'
                            }`}
                          >
                            <option value="active">{tx('Active', 'সক্রিয়')}</option>
                            <option value="inactive">{tx('Inactive', 'নিষ্ক্রিয়')}</option>
                          </select>
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            disabled={!canEdit}
                            value={getVal(s, 'statusNote') || ''}
                            onChange={(e) => setDraftField(s.id, 'statusNote', e.target.value)}
                            placeholder={tx('Remark...', 'মন্তব্য...')}
                            className="w-full px-2.5 py-1 border border-slate-200 rounded"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ============ 5. ACCOUNT MAPPING ============ */}
      {mode === 'hr-account-mapping' && filteredStaff.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="md:hidden divide-y divide-slate-200">
            {filteredStaff.map((s) => (
              <div key={s.id} className={`p-3.5 space-y-2 text-xs ${drafts[s.id] ? 'bg-blue-50/40' : ''}`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{s.name}</div>
                    <div className="text-[11px] text-slate-500">{s.designation}</div>
                  </div>
                  <span className="font-mono-num text-[11px] text-slate-500">{s.employeeCode}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Bank Name', 'ব্যাংকের নাম')}</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={getVal(s, 'bankName') || ''}
                      onChange={(e) => setDraftField(s.id, 'bankName', e.target.value)}
                      placeholder={tx('e.g. Sonali Bank', 'যেমন: সোনালী ব্যাংক')}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Bank Account No', 'ব্যাংক অ্যাকাউন্ট নং')}</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={getVal(s, 'bankAccountNo') || ''}
                      onChange={(e) => setDraftField(s.id, 'bankAccountNo', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Mobile Banking', 'মোবাইল ব্যাংকিং')}</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={11}
                      disabled={!canEdit}
                      value={getVal(s, 'mobileBankingNo') || ''}
                      onChange={(e) =>
                        setDraftField(s.id, 'mobileBankingNo', sanitizePhoneInput(e.target.value))
                      }
                      placeholder="01XXXXXXXXX"
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Portal Username', 'পোর্টাল ইউজারনেম')}</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={getVal(s, 'portalUsername') || ''}
                      onChange={(e) => setDraftField(s.id, 'portalUsername', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num bg-white"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">{tx('HR ID', 'আইডি')}</th>
                  <th className="px-3 py-2.5 min-w-[150px]">{tx('Staff Name', 'নাম')}</th>
                  <th className="px-3 py-2.5 min-w-[140px]">{tx('Bank Name', 'ব্যাংকের নাম')}</th>
                  <th className="px-3 py-2.5 min-w-[160px]">{tx('Bank Account No', 'ব্যাংক অ্যাকাউন্ট নং')}</th>
                  <th className="px-3 py-2.5 min-w-[150px]">{tx('Mobile Banking (bKash/Nagad)', 'মোবাইল ব্যাংকিং')}</th>
                  <th className="px-3 py-2.5 min-w-[140px]">{tx('Portal Username', 'পোর্টাল ইউজারনেম')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStaff.map((s) => (
                  <tr key={s.id} className={drafts[s.id] ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}>
                    <td className="px-3 py-2 font-mono-num text-slate-500">{s.employeeCode}</td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900">{s.name}</div>
                      <div className="text-[11px] text-slate-500">{s.designation}</div>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={getVal(s, 'bankName') || ''}
                        onChange={(e) => setDraftField(s.id, 'bankName', e.target.value)}
                        placeholder={tx('e.g. Sonali Bank', 'যেমন: সোনালী ব্যাংক')}
                        className="w-full px-2 py-1 border border-slate-200 rounded"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={getVal(s, 'bankAccountNo') || ''}
                        onChange={(e) => setDraftField(s.id, 'bankAccountNo', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded font-mono-num"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={11}
                        disabled={!canEdit}
                        value={getVal(s, 'mobileBankingNo') || ''}
                        onChange={(e) =>
                          setDraftField(s.id, 'mobileBankingNo', sanitizePhoneInput(e.target.value))
                        }
                        placeholder="01XXXXXXXXX"
                        className="w-full px-2 py-1 border border-slate-200 rounded font-mono-num"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={getVal(s, 'portalUsername') || ''}
                        onChange={(e) => setDraftField(s.id, 'portalUsername', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded font-mono-num"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============ 6. REPORT: ASSIGNED SUBJECTS ============ */}
      {mode === 'hr-assigned-subjects' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5 print:hidden">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {tx('Academic Year', 'শিক্ষাবর্ষ')}
              </label>
              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="ALL">{tx('All Years', 'সকল বর্ষ')}</option>
                {masterConfig.academicYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {tx('Department', 'বিভাগ')}
              </label>
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="ALL">{tx('All Departments', 'সকল বিভাগ')}</option>
                {masterConfig.departments.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {tx('Teacher', 'শিক্ষক')}
              </label>
              <select
                value={teacherFilter}
                onChange={(e) => setTeacherFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="ALL">{tx('All Teachers', 'সকল শিক্ষক')}</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.employeeCode})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredSubjectAssignments.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx(
                  'No subject teacher assignments found for the selected filters.',
                  'নির্বাচিত ফিল্টারে কোনো বিষয় শিক্ষক নির্ধারণ পাওয়া যায়নি।'
                )}
              </div>
            ) : (
              <>
                <div className="md:hidden print:hidden divide-y divide-slate-200">
                  {filteredSubjectAssignments.map((a, idx) => (
                    <div key={a.id} className="p-3.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          <span className="font-mono-num text-[#1d4ed8] mr-1.5">{a.subjectCode}</span>
                          {a.subjectName}
                        </span>
                        <span className="text-[11px] font-mono-num text-slate-400">#{idx + 1}</span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {a.staffName} (<span className="font-mono-num">{a.employeeCode}</span>) · {a.department} · {a.academicYear}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block print:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5 w-10">#</th>
                        <th className="px-3 py-2.5">{tx('Year', 'বর্ষ')}</th>
                        <th className="px-3 py-2.5">{tx('Department', 'বিভাগ')}</th>
                        <th className="px-3 py-2.5">{tx('Subject Code', 'বিষয় কোড')}</th>
                        <th className="px-3 py-2.5">{tx('Subject Name', 'বিষয়ের নাম')}</th>
                        <th className="px-3 py-2.5">{tx('HR ID', 'আইডি')}</th>
                        <th className="px-3 py-2.5">{tx('Assigned Teacher', 'শিক্ষকের নাম')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSubjectAssignments.map((a, idx) => (
                        <tr key={a.id} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 text-slate-400 tabular-nums">{idx + 1}</td>
                          <td className="px-3 py-2 font-mono-num">{a.academicYear}</td>
                          <td className="px-3 py-2 text-slate-700">{a.department}</td>
                          <td className="px-3 py-2 font-mono-num text-[#1d4ed8] font-semibold">{a.subjectCode}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{a.subjectName}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-500">{a.employeeCode}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">{a.staffName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ============ 7. REPORT: TEACHER LIST ============ */}
      {mode === 'hr-teacher-list' && filteredStaff.length > 0 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">{tx('Listed Staff', 'তালিকাভুক্ত')}</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums">{filteredStaff.length}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">{tx('Teachers', 'শিক্ষক')}</div>
              <div className="text-lg font-bold text-[#2563eb] tabular-nums">
                {filteredStaff.filter((s) => s.roleCategory === 'Teacher').length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">{tx('Male', 'পুরুষ')}</div>
              <div className="text-lg font-bold text-slate-800 tabular-nums">
                {filteredStaff.filter((s) => s.gender === 'Male').length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">{tx('Female', 'মহিলা')}</div>
              <div className="text-lg font-bold text-indigo-700 tabular-nums">
                {filteredStaff.filter((s) => s.gender === 'Female').length}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="md:hidden print:hidden divide-y divide-slate-200">
              {filteredStaff.map((s) => (
                <div key={s.id} className="p-3.5 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900">{s.name}</div>
                      <div className="text-[11px] text-slate-500">
                        <span className="font-mono-num">{s.employeeCode}</span> · {s.designation} · {s.department}
                      </div>
                    </div>
                    <span className={`font-semibold text-[11px] ${s.status === 'active' ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {s.status === 'active' ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 font-mono-num">
                    {s.phone && <span>{s.phone}</span>}
                    {s.qualification && <span className="font-sans">{s.qualification}</span>}
                    {s.joiningDate && <span>{tx('Joined', 'যোগদান')}: {s.joiningDate}</span>}
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block print:block overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 w-10">#</th>
                    <th className="px-3 py-2.5">{tx('HR ID', 'আইডি')}</th>
                    <th className="px-3 py-2.5">{tx('Name', 'নাম')}</th>
                    <th className="px-3 py-2.5">{tx('Designation', 'পদবি')}</th>
                    <th className="px-3 py-2.5">{tx('Department', 'বিভাগ')}</th>
                    <th className="px-3 py-2.5">{tx('Qualification', 'যোগ্যতা')}</th>
                    <th className="px-3 py-2.5">{tx('Joining', 'যোগদান')}</th>
                    <th className="px-3 py-2.5">{tx('Phone', 'মোবাইল')}</th>
                    <th className="px-3 py-2.5">{tx('Status', 'স্ট্যাটাস')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStaff.map((s, idx) => (
                    <tr key={s.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2 text-slate-400 tabular-nums">{idx + 1}</td>
                      <td className="px-3 py-2 font-mono-num text-slate-600">{s.employeeCode}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">{s.name}</td>
                      <td className="px-3 py-2 text-slate-700">{s.designation}</td>
                      <td className="px-3 py-2 text-slate-600">{s.department}</td>
                      <td className="px-3 py-2 text-slate-600">{s.qualification || '-'}</td>
                      <td className="px-3 py-2 font-mono-num text-slate-500">{s.joiningDate || '-'}</td>
                      <td className="px-3 py-2 font-mono-num text-slate-700">{s.phone || '-'}</td>
                      <td className="px-3 py-2 font-semibold">
                        <span className={s.status === 'active' ? 'text-emerald-700' : 'text-rose-600'}>
                          {s.status === 'active' ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
