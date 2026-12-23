import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Download, Save, Trash2, Upload, X } from 'lucide-react';
import {
  enrollStudentsBatch,
  generateNextSixDigitStudentCode,
  isValidSixDigitStudentCode,
} from '../services/studentService';
import { dispatchSmsCampaign } from '../services/utilitiesService';
import {
  hasDigitsInName,
  isValidPhone11,
  sanitizeDigitsOnly,
  sanitizeNameOnly,
  sanitizePhoneInput,
  transliterateEnToBn,
} from '../lib/inputValidation';
import { useLanguage } from '../lib/i18n';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  InstituteStats,
  StudentCategory,
  StudentGender,
  StudentRecord,
  StudentReligion,
} from '../types/portal';

interface StudentEnrollmentProps {
  institute: Institute;
  currentUid: string;
  canEdit?: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig?: ClassMappingsPayload;
  students?: StudentRecord[];
  existingStudentsCount: number;
  initialTab?: 'manual' | 'csv';
  onEnrolled: (allStudents: StudentRecord[], nextStats: InstituteStats) => void;
}

interface DraftStudentRow {
  tempId: string;
  studentCode: string;
  roll: string;
  name: string;
  fatherName: string;
  motherName: string;
  dateOfBirth: string;
  gender: '' | 'Male' | 'Female';
  religion: '' | 'Islam' | 'Hinduism' | 'Christianity' | 'Buddhism';
  birthRegNo: string;
  guardianPhone: string;
  presentAddress: string;
}

interface PlacementCombo {
  key: string;
  label: string;
  className: string;
  shift: string;
  section: string;
  groups: string[];
}

interface SelectOption {
  value: string;
  label: string;
}

const GENDER_OPTIONS: SelectOption[] = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
];

const RELIGION_OPTIONS: SelectOption[] = [
  { value: 'Islam', label: 'Islam' },
  { value: 'Hinduism', label: 'Hinduism' },
  { value: 'Christianity', label: 'Christianity' },
  { value: 'Buddhism', label: 'Buddhism' },
];

const ID_TYPE_OPTIONS: SelectOption[] = [
  { value: 'custom', label: 'Custom ID' },
  { value: 'auto', label: 'Auto ID' },
];

const DEFAULT_CATEGORIES: StudentCategory[] = ['General', 'Scholarship', 'Special', 'Residential'];

function normalizeCategory(val: string): StudentCategory {
  if (val === 'Scholarship' || val === 'Special' || val === 'Residential') return val;
  return 'General';
}

function isJuniorCommonGroupClass(className: string): boolean {
  const n = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ')
    .trim();
  if (!n) return false;
  return (
    /\b(six|seven|eight|6|7|8|vi|vii|viii)\b/i.test(n) ||
    /(?:^|\s)(ষষ্ঠ|সপ্তম|অষ্টম|৬|৭|৮)(?:\s|$)/.test(n)
  );
}

const SENIOR_STREAM_GROUPS = ['Science', 'Business Studies', 'Humanities'];

function isSeniorStreamClass(className: string): boolean {
  const n = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ')
    .trim();
  if (!n) return false;
  return (
    /\b(nine|ten|9|10|ix|x)\b/i.test(n) ||
    /(?:^|\s)(নবম|দশম|৯|১০)(?:\s|$)/.test(n)
  );
}

function getCommonGroupLabel(groups: string[]): string {
  const found = groups.find((g) => {
    const low = g.trim().toLowerCase();
    return (
      low === 'common' ||
      low === 'common group' ||
      low === 'general' ||
      low === 'কমন' ||
      low === 'সাধারণ'
    );
  });
  return found || 'Common';
}

function createEmptyRow(index: number): DraftStudentRow {
  return {
    tempId: `draft_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
    studentCode: '',
    roll: '',
    name: '',
    fatherName: '',
    motherName: '',
    dateOfBirth: '',
    gender: '',
    religion: '',
    birthRegNo: '',
    guardianPhone: '',
    presentAddress: '',
  };
}

interface TealSelectProps {
  label?: string;
  value: string;
  placeholder: string;
  placeholderColor?: string;
  options: SelectOption[];
  disabled?: boolean;
  onChange: (value: string) => void;
  clearable?: boolean;
  chevronSize?: 'sm' | 'md';
  containerClassName?: string;
}

const TealSelect: React.FC<TealSelectProps> = ({
  label,
  value,
  placeholder,
  placeholderColor = '#86aaa6',
  options,
  disabled = false,
  onChange,
  clearable = true,
  chevronSize = 'md',
  containerClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  const selectedOption = options.find((opt) => opt.value === value);

  return (
    <div ref={rootRef} className={`relative ${containerClassName}`}>
      {label && (
        <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px] truncate">{label}</div>
      )}
      <div
        role="combobox"
        aria-expanded={open}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
        className={`h-[45px] w-full rounded-[8px] border bg-white pl-[14px] pr-[8px] py-[8px] flex items-center justify-between transition-colors outline-none select-none ${
          disabled
            ? 'bg-slate-50 opacity-60 cursor-not-allowed border-[#b9ddd5]'
            : open
            ? 'border-[#5dcbbb] ring-2 ring-[#5dcbbb]/20 cursor-pointer'
            : 'border-[#b9ddd5] hover:border-[#5dcbbb] cursor-pointer'
        }`}
        style={{ boxShadow: '0px 1px 2px rgba(18, 18, 23, 0.05)' }}
      >
        <div
          className={`text-[14px] flex-1 truncate text-left ${selectedOption ? 'font-normal' : ''}`}
          style={{ color: selectedOption ? '#12343a' : placeholderColor }}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </div>

        {clearable && selectedOption && !disabled && (
          <button
            type="button"
            tabIndex={0}
            aria-label={`Clear ${label || placeholder}`}
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setOpen(false);
            }}
            className="ml-2 mr-1 rounded-full p-0.5 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <circle
                cx="12"
                cy="12"
                r="10"
                stroke="#000000"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M15 9L9 15M9 9L15 15"
                stroke="#000000"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}

        <motion.div
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className={`ml-1 shrink-0 flex items-center justify-center ${
            chevronSize === 'sm' ? 'h-5 w-5' : 'h-6 w-6'
          }`}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path
              d="M6 9L12 15L18 9"
              stroke="#075a54"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </motion.div>
      </div>

      <AnimatePresence>
        {open && !disabled && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_28px_rgba(3,49,47,0.14)] max-h-[240px] overflow-y-auto py-1"
          >
            {options.length === 0 ? (
              <div className="px-3.5 py-2.5 text-[13px] text-[#86aaa6]">No options available</div>
            ) : (
              options.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 text-[14px] flex items-center justify-between transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#eef8f5] text-[#075a54] font-semibold'
                        : 'text-[#12343a] hover:bg-[#eef8f5]/70'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSelected && (
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        className="shrink-0 ml-2"
                      >
                        <path
                          d="M5 13L9 17L19 7"
                          stroke="#0f8f7f"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                  </button>
                );
              })
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const StudentEnrollment: React.FC<StudentEnrollmentProps> = ({
  institute,
  currentUid,
  canEdit = true,
  masterConfig,
  mappingsConfig,
  students = [],
  existingStudentsCount,
  initialTab,
  onEnrolled,
}) => {
  const { tx } = useLanguage();
  const [tab, setTab] = useState<'manual' | 'csv'>(initialTab || 'manual');

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  // Exact cascading placement defaults matching Institute_Portal_6b637e55.html:
  // Academic Year = active year, ID Type = Custom ID, others unselected until cascaded.
  const [academicYear, setAcademicYear] = useState(
    masterConfig.activeYear || masterConfig.academicYears[0] || '2026'
  );
  const [session, setSession] = useState('');
  const [department, setDepartment] = useState('');
  const [comboKey, setComboKey] = useState('');
  const [group, setGroup] = useState('');
  const [category, setCategory] = useState('');
  const [idMode, setIdMode] = useState<'' | 'custom' | 'auto'>('custom');

  const commonGroupLabel = useMemo(
    () => getCommonGroupLabel(masterConfig.groups || []),
    [masterConfig.groups]
  );

  // CSV fallback defaults (used only when initialTab === 'csv')
  const csvSession = session || masterConfig.sessions[0] || 'N/A';
  const csvDepartment = department || masterConfig.departments[0] || 'School';
  const csvClassName = masterConfig.classes[0] || 'Six';
  const csvShift = masterConfig.shifts[0] || 'Day';
  const csvSection = masterConfig.sections[0] || 'A';
  const csvGroup = isJuniorCommonGroupClass(csvClassName)
    ? commonGroupLabel
    : group || masterConfig.groups[0] || commonGroupLabel;
  const csvCategory: StudentCategory = category ? normalizeCategory(category) : 'General';

  const [rows, setRows] = useState<DraftStudentRow[]>([createEmptyRow(0)]);
  const [sendSms, setSendSms] = useState(false);
  const [showVideoGuide, setShowVideoGuide] = useState(false);

  const [csvRows, setCsvRows] = useState<DraftStudentRow[]>([]);
  const [csvFileName, setCsvFileName] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const existingCodes = useMemo(
    () => students.map((s) => s.studentCode.trim()).filter(Boolean),
    [students]
  );

  const autoPreviewCodes = useMemo(() => {
    const used = new Set(existingCodes);
    const list: string[] = [];
    for (let i = 0; i < Math.max(rows.length, 1); i += 1) {
      const code = generateNextSixDigitStudentCode(academicYear || '2026', used);
      used.add(code);
      list.push(code);
    }
    return list;
  }, [academicYear, existingCodes, rows.length]);

  const classShiftSectionCombos = useMemo<PlacementCombo[]>(() => {
    if (!department) return [];
    const activeMappings = (mappingsConfig?.rows || []).filter(
      (m) =>
        m.active !== false &&
        m.department === department &&
        (!academicYear || !m.academicYear || m.academicYear === academicYear) &&
        (!session || !m.session || m.session === session)
    );

    const fallbackMappings =
      activeMappings.length > 0
        ? activeMappings
        : (mappingsConfig?.rows || []).filter(
            (m) => m.active !== false && m.department === department
          );

    const seen = new Set<string>();
    const combos: PlacementCombo[] = [];

    if (fallbackMappings.length > 0) {
      for (const m of fallbackMappings) {
        const secs = m.sections && m.sections.length > 0 ? m.sections : masterConfig.sections;
        const grps = isJuniorCommonGroupClass(m.className)
          ? [commonGroupLabel]
          : isSeniorStreamClass(m.className)
          ? SENIOR_STREAM_GROUPS
          : m.groups && m.groups.length > 0
          ? m.groups
          : masterConfig.groups;
        for (const sec of secs) {
          const key = `${m.className}|||${m.shift}|||${sec}`;
          if (seen.has(key)) continue;
          seen.add(key);
          combos.push({
            key,
            label: `${m.className} - ${m.shift} - ${sec}`,
            className: m.className,
            shift: m.shift,
            section: sec,
            groups: grps,
          });
        }
      }
      return combos;
    }

    const classes = masterConfig.classes.length ? masterConfig.classes : ['Six'];
    const shifts = masterConfig.shifts.length ? masterConfig.shifts : ['Day'];
    const sections = masterConfig.sections.length ? masterConfig.sections : ['A'];
    for (const c of classes) {
      const grps = isJuniorCommonGroupClass(c)
        ? [commonGroupLabel]
        : isSeniorStreamClass(c)
        ? SENIOR_STREAM_GROUPS
        : masterConfig.groups.length
        ? masterConfig.groups
        : [commonGroupLabel];
      for (const sh of shifts) {
        for (const sec of sections) {
          const key = `${c}|||${sh}|||${sec}`;
          if (seen.has(key)) continue;
          seen.add(key);
          combos.push({
            key,
            label: `${c} - ${sh} - ${sec}`,
            className: c,
            shift: sh,
            section: sec,
            groups: grps,
          });
        }
      }
    }
    return combos;
  }, [academicYear, commonGroupLabel, department, mappingsConfig, masterConfig, session]);

  const selectedCombo = useMemo(
    () => classShiftSectionCombos.find((c) => c.key === comboKey) || null,
    [classShiftSectionCombos, comboKey]
  );

  const availableGroups = useMemo(() => {
    if (!selectedCombo) return [];
    if (isJuniorCommonGroupClass(selectedCombo.className)) {
      return [{ value: commonGroupLabel, label: commonGroupLabel }];
    }
    if (isSeniorStreamClass(selectedCombo.className)) {
      return SENIOR_STREAM_GROUPS.map((g) => ({ value: g, label: g }));
    }
    const list =
      selectedCombo.groups && selectedCombo.groups.length > 0
        ? selectedCombo.groups
        : masterConfig.groups;
    return Array.from(new Set(list)).map((g) => ({ value: g, label: g }));
  }, [commonGroupLabel, masterConfig.groups, selectedCombo]);

  const availableCategories = useMemo(() => {
    const raw =
      masterConfig.studentCategories && masterConfig.studentCategories.length > 0
        ? masterConfig.studentCategories
        : DEFAULT_CATEGORIES;
    return Array.from(new Set(raw)).map((cat) => ({ value: cat, label: cat }));
  }, [masterConfig.studentCategories]);

  // Cascading handlers
  const handleAcademicYearChange = (val: string) => {
    setAcademicYear(val);
    if (!val) {
      setSession('');
      setDepartment('');
      setComboKey('');
      setGroup('');
      setCategory('');
    }
  };

  const handleSessionChange = (val: string) => {
    setSession(val);
    if (!val) {
      setDepartment('');
      setComboKey('');
      setGroup('');
      setCategory('');
    } else if (department) {
      setComboKey('');
      setGroup('');
      setCategory('');
    }
  };

  const handleDepartmentChange = (val: string) => {
    setDepartment(val);
    setComboKey('');
    setGroup('');
    setCategory('');
  };

  const handleComboChange = (val: string) => {
    setComboKey(val);
    setGroup('');
    setCategory('');
  };

  const handleGroupChange = (val: string) => {
    setGroup(val);
    if (!val) {
      setCategory('');
    }
  };

  const updateRow = (tempId: string, patch: Partial<DraftStudentRow>) => {
    setRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)));
  };

  const addDraftRow = () => {
    setRows((prev) => [...prev, createEmptyRow(prev.length)]);
  };

  const removeDraftRow = (tempId: string) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((r) => r.tempId !== tempId));
  };

  const placementComplete = Boolean(
    academicYear && session && department && selectedCombo && group && category && idMode
  );

  const isRowMandatoryComplete = (r: DraftStudentRow): boolean => {
    return (
      r.name.trim().length > 0 &&
      r.roll.trim().length > 0 &&
      (r.gender === 'Male' || r.gender === 'Female') &&
      r.fatherName.trim().length > 0 &&
      r.motherName.trim().length > 0 &&
      (r.religion === 'Islam' ||
        r.religion === 'Hinduism' ||
        r.religion === 'Christianity' ||
        r.religion === 'Buddhism') &&
      r.guardianPhone.trim().length > 0
    );
  };

  const isManualFormReady =
    canEdit &&
    !saving &&
    placementComplete &&
    rows.length > 0 &&
    rows.every(isRowMandatoryComplete);

  const validateCustomStudentCodes = (drafts: DraftStudentRow[], forceCustom = false): string | null => {
    const existingSet = new Set(existingCodes);
    const batchSet = new Set<string>();

    for (let i = 0; i < drafts.length; i += 1) {
      const raw = (drafts[i].studentCode || '').trim();
      if (!raw) continue;
      if (forceCustom || idMode === 'custom') {
        if (!isValidSixDigitStudentCode(raw)) {
          return tx(
            `Student ID "${raw}" must be exactly 6 digits (e.g. 260001).`,
            `শিক্ষার্থীর আইডি "${raw}" অবশ্যই ৬ সংখ্যার হতে হবে (যেমন: 260001)।`
          );
        }
        if (existingSet.has(raw) || batchSet.has(raw)) {
          return tx(
            `Student ID "${raw}" is already used. Enter a unique 6-digit ID.`,
            `শিক্ষার্থীর আইডি "${raw}" ইতিমধ্যে ব্যবহৃত হয়েছে। ভিন্ন ৬ সংখ্যার আইডি দিন।`
          );
        }
        batchSet.add(raw);
      }
    }
    return null;
  };

  const validateContactAndIdentity = (drafts: DraftStudentRow[]): string | null => {
    for (let i = 0; i < drafts.length; i += 1) {
      const row = drafts[i];
      const label = row.name.trim() || `Row #${i + 1}`;
      if (hasDigitsInName(row.name)) {
        return tx(
          `Student Name for "${label}" cannot contain numbers.`,
          `"${label}"-এর শিক্ষার্থীর নামে কোনো সংখ্যা ব্যবহার করা যাবে না।`
        );
      }
      if (hasDigitsInName(row.fatherName)) {
        return tx(
          `Father's Name for "${label}" cannot contain numbers.`,
          `"${label}"-এর পিতার নামে কোনো সংখ্যা ব্যবহার করা যাবে না।`
        );
      }
      if (hasDigitsInName(row.motherName)) {
        return tx(
          `Mother's Name for "${label}" cannot contain numbers.`,
          `"${label}"-এর মাতার নামে কোনো সংখ্যা ব্যবহার করা যাবে না।`
        );
      }
      const roll = (row.roll || '').trim();
      if (!/^\d+$/.test(roll)) {
        return tx(
          `Class Roll for "${label}" must contain digits only.`,
          `"${label}"-এর রোলে শুধু সংখ্যা ব্যবহার করা যাবে।`
        );
      }
      const nid = (row.birthRegNo || '').trim();
      if (nid && !/^\d{17}$/.test(nid)) {
        return tx(
          `NID / Birth Reg. No. for "${label}" must be exactly 17 digits.`,
          `"${label}"-এর এনআইডি / জন্ম নিবন্ধন নম্বর অবশ্যই ১৭ ডিজিটের হতে হবে।`
        );
      }
      const phone = (row.guardianPhone || '').trim();
      if (!isValidPhone11(phone)) {
        return tx(
          `Mobile Number for "${label}" must be exactly 11 digits.`,
          `"${label}"-এর মোবাইল নাম্বার অবশ্যই ১১ ডিজিটের হতে হবে।`
        );
      }
    }
    return null;
  };

  const buildRecordsFromDrafts = (
    drafts: DraftStudentRow[],
    placement: {
      academicYear: string;
      session: string;
      department: string;
      className: string;
      shift: string;
      section: string;
      group: string;
      category: StudentCategory;
      useCustomId: boolean;
    }
  ): StudentRecord[] => {
    const today = new Date().toISOString().slice(0, 10);
    const used = new Set(existingCodes);
    for (const d of drafts) {
      const raw = d.studentCode.trim();
      if (raw && placement.useCustomId) used.add(raw);
    }

    return drafts.map((d, idx) => {
      const manual = d.studentCode.trim();
      let finalCode: string;
      if (placement.useCustomId && manual) {
        finalCode = manual;
      } else {
        finalCode = generateNextSixDigitStudentCode(placement.academicYear, used);
        used.add(finalCode);
      }
      const father = d.fatherName.trim();
      const mother = d.motherName.trim();
      const gender: StudentGender = d.gender === 'Female' ? 'Female' : 'Male';
      const religion: StudentReligion =
        d.religion === 'Hinduism' || d.religion === 'Christianity' || d.religion === 'Buddhism'
          ? d.religion
          : 'Islam';

      const cleanName = d.name.trim();
      return {
        id: `stu_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        studentCode: finalCode,
        roll: d.roll.trim(),
        name: cleanName,
        nameBn: transliterateEnToBn(cleanName),
        fatherName: father,
        fatherNameBn: transliterateEnToBn(father),
        motherName: mother,
        motherNameBn: transliterateEnToBn(mother),
        dateOfBirth: d.dateOfBirth || '',
        gender,
        religion,
        category: placement.category,
        academicYear: placement.academicYear,
        session: placement.session,
        department: placement.department,
        className: placement.className,
        shift: placement.shift,
        section: placement.section,
        group: placement.group,
        guardianName: father || mother,
        guardianPhone: d.guardianPhone.trim(),
        birthRegNo: d.birthRegNo.trim(),
        presentAddress: d.presentAddress.trim(),
        admissionDate: today,
        status: 'active',
      };
    });
  };

  const validateDuplicateRolls = (
    records: StudentRecord[],
    target: { academicYear: string; department: string; className: string; shift: string; section: string }
  ): string | null => {
    if ((masterConfig.generalConfig?.duplicateRollAllow || 'no') !== 'no') return null;
    const existingRolls = new Set(
      students
        .filter(
          (s) =>
            s.academicYear === target.academicYear &&
            s.department === target.department &&
            s.className === target.className &&
            s.shift === target.shift &&
            s.section === target.section
        )
        .map((s) => s.roll.trim())
        .filter(Boolean)
    );
    const batchRolls = new Set<string>();
    for (const r of records) {
      const roll = r.roll.trim();
      if (!roll) continue;
      if (existingRolls.has(roll) || batchRolls.has(roll)) {
        return roll;
      }
      batchRolls.add(roll);
    }
    return null;
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !isManualFormReady || !selectedCombo) {
      setFeedback({
        type: 'error',
        text: tx(
          'Please complete all academic dropdowns and required (*) student fields.',
          'অনুগ্রহ করে সব ড্রপডাউন এবং তারকা চিহ্নিত (*) বাধ্যতামূলক ঘরগুলো পূরণ করুন।'
        ),
      });
      return;
    }

    const codeError = validateCustomStudentCodes(rows, idMode === 'custom');
    if (codeError) {
      setFeedback({ type: 'error', text: codeError });
      return;
    }

    const identityError = validateContactAndIdentity(rows);
    if (identityError) {
      setFeedback({ type: 'error', text: identityError });
      return;
    }

    const placement = {
      academicYear,
      session,
      department,
      className: selectedCombo.className,
      shift: selectedCombo.shift,
      section: selectedCombo.section,
      group,
      category: normalizeCategory(category),
      useCustomId: idMode === 'custom',
    };

    const records = buildRecordsFromDrafts(rows, placement);
    const dupRoll = validateDuplicateRolls(records, placement);
    if (dupRoll) {
      setFeedback({
        type: 'error',
        text: tx(
          `Duplicate roll "${dupRoll}" is not allowed in ${placement.className} (${placement.section}).`,
          `${placement.className} (${placement.section})-এ রোল "${dupRoll}" ইতিমধ্যে বিদ্যমান।`
        ),
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await enrollStudentsBatch(institute, currentUid, records);
      onEnrolled(allStudents, nextStats);

      let smsNote = '';
      if (sendSms) {
        const phones = records.map((r) => r.guardianPhone).filter((p) => p.length >= 6);
        if (phones.length > 0) {
          try {
            await dispatchSmsCampaign({
              institute,
              uid: currentUid,
              yearId: academicYear,
              channel: institute.smsBalanceNonMasking > 0 ? 'non-masking' : 'masking',
              audienceLabel: `Enrollment · ${placement.className} (${placement.section})`,
              phones,
              message: `Welcome to ${institute.name}. Enrollment completed for ${placement.className} (${placement.section}), Session ${session}.`,
            });
            smsNote = tx(' SMS queued.', ' SMS পাঠানো হয়েছে।');
          } catch (smsErr) {
            smsNote =
              smsErr instanceof Error
                ? ` (${smsErr.message})`
                : tx(' (SMS could not be queued.)', ' (SMS পাঠানো যায়নি।)');
          }
        }
      }

      setRows([createEmptyRow(0)]);
      setFeedback({
        type: 'success',
        text:
          tx(
            `Successfully enrolled ${records.length.toLocaleString('en-US')} student(s) into ${department} · ${placement.className} (${placement.section}).`,
            `${records.length.toLocaleString('en-US')} জন শিক্ষার্থীকে ${department} · ${placement.className} (${placement.section})-এ সফলভাবে ভর্তি করা হয়েছে।`
          ) + smsNote,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Failed to enroll students.', 'শিক্ষার্থী ভর্তি করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  // CSV handlers (preserved strictly for the Bulk CSV route `stu-excel`)
  const handleDownloadTemplate = () => {
    const header =
      'StudentID,Roll,Name,FatherName,MotherName,DateOfBirth,Gender,Religion,Mobile,Address\n';
    const sample =
      '260001,1,Abdullah Al Mamun,Md. Rafiqul Islam,Mst. Amena Begum,2012-03-14,Male,Islam,01711000111,Dhaka\n' +
      '260002,2,Nusrat Jahan,Md. Kamal Uddin,Mst. Nasima Akter,2012-07-21,Female,Islam,01811000222,Chattogram\n';
    const blob = new Blob([header + sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `student_enrollment_template_${institute.code}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const parseCsvText = (text: string) => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      setFeedback({
        type: 'error',
        text: tx(
          'CSV must contain a header row and at least one student row.',
          'CSV ফাইলে হেডার সারি এবং অন্তত একটি শিক্ষার্থীর তথ্য থাকতে হবে।'
        ),
      });
      return;
    }
    const parsed: DraftStudentRow[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const [
        customId,
        roll,
        name,
        fatherName,
        motherName,
        dob,
        genderRaw,
        religionRaw,
        mobile,
        address,
      ] = cols;
      if (!name) continue;
      const gender: 'Male' | 'Female' = genderRaw === 'Female' ? 'Female' : 'Male';
      const religion: 'Islam' | 'Hinduism' | 'Christianity' | 'Buddhism' =
        religionRaw === 'Hinduism' || religionRaw === 'Christianity' || religionRaw === 'Buddhism'
          ? religionRaw
          : 'Islam';
      parsed.push({
        tempId: `csv_${i}_${Date.now()}`,
        studentCode: (customId || '').replace(/\D/g, '').slice(0, 6),
        roll: roll || '',
        name,
        fatherName: fatherName || '',
        motherName: motherName || '',
        dateOfBirth: dob || '',
        gender,
        religion,
        birthRegNo: '',
        guardianPhone: mobile || '',
        presentAddress: address || '',
      });
    }
    setCsvRows(parsed);
    setFeedback(null);
  };

  const handleCsvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        parseCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImportCsv = async () => {
    if (!canEdit || csvRows.length === 0) return;
    const codeError = validateCustomStudentCodes(csvRows, true);
    if (codeError) {
      setFeedback({ type: 'error', text: codeError });
      return;
    }

    const identityError = validateContactAndIdentity(csvRows);
    if (identityError) {
      setFeedback({ type: 'error', text: identityError });
      return;
    }

    const placement = {
      academicYear: academicYear || masterConfig.activeYear || masterConfig.academicYears[0] || '2026',
      session: csvSession,
      department: csvDepartment,
      className: selectedCombo?.className || csvClassName,
      shift: selectedCombo?.shift || csvShift,
      section: selectedCombo?.section || csvSection,
      group: csvGroup,
      category: csvCategory,
      useCustomId: true,
    };

    const records = buildRecordsFromDrafts(csvRows, placement);
    const dupRoll = validateDuplicateRolls(records, placement);
    if (dupRoll) {
      setFeedback({
        type: 'error',
        text: tx(
          `Duplicate roll "${dupRoll}" found for ${placement.className} (${placement.section}).`,
          `${placement.className} (${placement.section})-এ ডুপ্লিকেট রোল "${dupRoll}" পাওয়া গেছে।`
        ),
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await enrollStudentsBatch(institute, currentUid, records);
      onEnrolled(allStudents, nextStats);
      setCsvRows([]);
      setCsvFileName('');
      setFeedback({
        type: 'success',
        text: tx(
          `Imported ${records.length.toLocaleString('en-US')} student(s) from CSV into ${placement.department} · ${placement.className}.`,
          `CSV থেকে ${records.length.toLocaleString('en-US')} জন শিক্ষার্থীকে ${placement.department} · ${placement.className}-এ ইমপোর্ট করা হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : tx('Failed to import CSV.', 'CSV ইমপোর্ট করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  if (tab === 'csv') {
    const remainingQuota = Math.max(0, institute.studentLimit - existingStudentsCount);
    return (
      <div className="space-y-5">
        <div className="bg-white border border-[#b9ddd5] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-[#12343a]">
              {tx('Upload Student Roster (CSV)', 'শিক্ষার্থী তালিকা আপলোড (CSV)')}
            </h1>
            <p className="text-xs text-[#64748b] mt-0.5">
              {tx(
                'Download the CSV template, fill student rows in Excel or Google Sheets, and upload.',
                'CSV টেমপ্লেট ডাউনলোড করে Excel বা Google Sheets-এ তথ্য পূরণ করে আপলোড করুন।'
              )}
            </p>
          </div>
          <div className="text-left sm:text-right">
            <div className="text-[11px] text-[#64748b]">{tx('Remaining Seats', 'বাকি আসন')}</div>
            <div className="text-sm font-bold font-mono-num text-[#12343a]">
              {remainingQuota.toLocaleString('en-US')} / {institute.studentLimit.toLocaleString('en-US')}
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="bg-white border border-[#b9ddd5] rounded-xl p-4 sm:p-5 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px]">
            <TealSelect
              label="Academic Year"
              value={academicYear}
              placeholder="Select academic year"
              options={masterConfig.academicYears.map((y) => ({ value: y, label: y }))}
              onChange={handleAcademicYearChange}
              containerClassName="mb-[14px]"
            />
            <TealSelect
              label="Session"
              value={session}
              placeholder="Select session"
              options={masterConfig.sessions.map((s) => ({ value: s, label: s }))}
              disabled={!academicYear}
              onChange={handleSessionChange}
              containerClassName="mb-[14px]"
            />
            <TealSelect
              label="Select department"
              value={department}
              placeholder="Department"
              options={masterConfig.departments.map((d) => ({ value: d, label: d }))}
              disabled={!session}
              onChange={handleDepartmentChange}
              containerClassName="mb-[14px]"
            />
            <TealSelect
              label="Class-Shift-Section"
              value={comboKey}
              placeholder="Select class-shift-section"
              options={classShiftSectionCombos.map((c) => ({ value: c.key, label: c.label }))}
              disabled={!department}
              onChange={handleComboChange}
              containerClassName="mb-[14px]"
            />
            <TealSelect
              label="Group"
              value={group}
              placeholder="Select group"
              options={availableGroups}
              disabled={!comboKey}
              onChange={handleGroupChange}
              containerClassName="mb-[14px]"
            />
            <TealSelect
              label="Category"
              value={category}
              placeholder="Select category"
              options={availableCategories}
              disabled={!group}
              onChange={setCategory}
              containerClassName="mb-[14px]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#b9ddd5]/60">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#075a54] bg-[#eef8f5] hover:bg-[#ddf0eb] border border-[#b9ddd5] rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{tx('Download CSV Template', 'CSV টেমপ্লেট ডাউনলোড')}</span>
            </button>

            <label
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#12343a] bg-slate-50 border border-[#b9ddd5] rounded-lg ${
                canEdit ? 'hover:bg-[#eef8f5] cursor-pointer' : 'opacity-50 cursor-not-allowed'
              }`}
            >
              <Upload className="w-4 h-4" />
              <span>
                {csvFileName
                  ? `${tx('Selected', 'নির্বাচিত')}: ${csvFileName}`
                  : tx('Choose CSV File', 'CSV ফাইল বাছাই করুন')}
              </span>
              <input
                type="file"
                accept=".csv,.txt"
                disabled={!canEdit}
                onChange={handleCsvFileChange}
                className="hidden"
              />
            </label>

            {csvRows.length > 0 && (
              <span className="text-xs font-medium text-emerald-700">
                {csvRows.length.toLocaleString('en-US')}{' '}
                {tx('student row(s) ready for import', 'জন শিক্ষার্থীর সারি ইমপোর্টের জন্য প্রস্তুত')}
              </span>
            )}
          </div>

          {csvRows.length > 0 && (
            <>
              <div className="md:hidden divide-y divide-[#b9ddd5]/60 border border-[#b9ddd5] rounded-lg">
                {csvRows.slice(0, 25).map((r) => (
                  <div key={r.tempId} className="p-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#12343a]">{r.name}</span>
                      <span className="font-mono-num text-[11px] font-semibold text-[#075a54] bg-[#eef8f5] px-2 py-0.5 rounded">
                        {tx('Roll', 'রোল')} {r.roll}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#64748b] flex flex-wrap gap-x-3 gap-y-0.5">
                      <span className="font-mono-num">
                        {tx('ID', 'আইডি')}: {r.studentCode || tx('Auto 6-digit', 'অটো ৬ সংখ্যা')}
                      </span>
                      {r.fatherName && <span>{tx('Father', 'পিতা')}: {r.fatherName}</span>}
                      {r.motherName && <span>{tx('Mother', 'মাতা')}: {r.motherName}</span>}
                      {r.dateOfBirth && <span className="font-mono-num">{r.dateOfBirth}</span>}
                      <span>{r.gender} · {r.religion}</span>
                      {r.guardianPhone && <span className="font-mono-num">{r.guardianPhone}</span>}
                      {r.presentAddress && <span>{r.presentAddress}</span>}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto border border-[#b9ddd5] rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#eef8f5] border-b border-[#b9ddd5] text-[#12343a] font-semibold">
                      <th className="py-2 px-3">{tx('Student ID', 'আইডি')}</th>
                      <th className="py-2 px-3">{tx('Roll', 'রোল')}</th>
                      <th className="py-2 px-3">{tx('Name', 'নাম')}</th>
                      <th className="py-2 px-3">{tx("Father's Name", 'পিতার নাম')}</th>
                      <th className="py-2 px-3">{tx("Mother's Name", 'মাতার নাম')}</th>
                      <th className="py-2 px-3">{tx('DOB', 'জন্ম তারিখ')}</th>
                      <th className="py-2 px-3">{tx('Gender', 'জেন্ডার')}</th>
                      <th className="py-2 px-3">{tx('Religion', 'ধর্ম')}</th>
                      <th className="py-2 px-3">{tx('Mobile', 'মোবাইল')}</th>
                      <th className="py-2 px-3">{tx('Address', 'অ্যাড্রেস')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#b9ddd5]/50">
                    {csvRows.slice(0, 25).map((r) => (
                      <tr key={r.tempId}>
                        <td className="py-2 px-3 font-mono-num text-[#64748b]">{r.studentCode || tx('Auto', 'অটো')}</td>
                        <td className="py-2 px-3 font-mono-num">{r.roll}</td>
                        <td className="py-2 px-3 font-medium text-[#12343a]">{r.name}</td>
                        <td className="py-2 px-3">{r.fatherName || '—'}</td>
                        <td className="py-2 px-3">{r.motherName || '—'}</td>
                        <td className="py-2 px-3 font-mono-num">{r.dateOfBirth || '—'}</td>
                        <td className="py-2 px-3">{r.gender}</td>
                        <td className="py-2 px-3">{r.religion}</td>
                        <td className="py-2 px-3 font-mono-num">{r.guardianPhone || '—'}</td>
                        <td className="py-2 px-3">{r.presentAddress || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {canEdit && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleImportCsv}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white rounded-[8px] disabled:opacity-60 cursor-pointer"
                    style={{ background: 'linear-gradient(135deg, #0f8f7f, #075a54)' }}
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {saving
                        ? tx('Importing...', 'ইমপোর্ট হচ্ছে...')
                        : `${tx('Import', 'ইমপোর্ট করুন')} ${csvRows.length.toLocaleString('en-US')} ${tx('Students', 'জন শিক্ষার্থী')}`}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  // Exact replica of Institute_Portal_6b637e55.html Manual Entry Screen
  return (
    <div className="relative bg-[#eef8f5] px-[12px] pt-[8px] pb-[48px] rounded-[12px]">
      {/* Top-right floating red video button */}
      <div className="absolute top-[16px] right-[16px] z-30 flex flex-col items-end">
        <motion.button
          type="button"
          whileHover={{ scale: 1.07 }}
          whileTap={{ scale: 0.93 }}
          onClick={() => setShowVideoGuide((prev) => !prev)}
          aria-label="Enrollment guide"
          className="w-[36px] h-[36px] rounded-[18px] bg-[#ff0000] flex items-center justify-center cursor-pointer outline-none"
          style={{ boxShadow: '0px 3px 6px rgba(0, 0, 0, 0.25)' }}
        >
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none">
            <rect x="2.5" y="5.5" width="13" height="13" rx="3" stroke="#FFFFFF" strokeWidth="2" />
            <path
              d="M15.5 10L21 6.5V17.5L15.5 14"
              stroke="#FFFFFF"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </motion.button>

        <AnimatePresence>
          {showVideoGuide && (
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="mt-2 w-[280px] sm:w-[320px] bg-white border border-[#b9ddd5] rounded-[10px] shadow-[0_12px_28px_rgba(3,49,47,0.16)] p-4 text-[#12343a]"
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="text-[13px] font-bold">
                  {tx('Quick Enrollment Guide', 'ভর্তি নির্দেশিকা')}
                </div>
                <button
                  type="button"
                  onClick={() => setShowVideoGuide(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-[12px] leading-relaxed text-[#475569] list-decimal pl-4 space-y-1">
                <li>
                  {tx(
                    'Select Academic Year, Session, Department, Class-Shift-Section, Group, Category and ID Type.',
                    'প্রথমে Academic Year, Session, Department, Class-Shift-Section, Group, Category ও ID Type নির্বাচন করুন।'
                  )}
                </li>
                <li>
                  {tx(
                    'Fill all mandatory (*) fields. Student ID is 6-digit custom or auto.',
                    'তারকা চিহ্নিত (*) বাধ্যতামূলক ঘরগুলো পূরণ করুন। শিক্ষার্থীর আইডি ৬ সংখ্যার কাস্টম অথবা অটো হবে।'
                  )}
                </li>
                <li>
                  {tx(
                    'Click New Student to add multiple rows, toggle Send SMS if needed, then click Save.',
                    'একাধিক শিক্ষার্থী যোগ করতে New Student, SMS চাইলে Yes এবং শেষে Save চাপুন।'
                  )}
                </li>
              </ol>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <form onSubmit={handleSaveManual}>
        {/* Card 1: Floating Badge + 7 Cascading Custom Dropdowns */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
          className="bg-white border border-[#b9ddd5] rounded-[12px] p-5 sm:p-[28px] mb-[28px]"
        >
          <div className="relative mt-[19.5px]">
            <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[24px] px-[16px] pb-[10px]">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px]">
                <TealSelect
                  label="Academic Year"
                  value={academicYear}
                  placeholder="Select academic year"
                  options={masterConfig.academicYears.map((y) => ({ value: y, label: y }))}
                  onChange={handleAcademicYearChange}
                  containerClassName="mb-[14px]"
                />
                <TealSelect
                  label="Session"
                  value={session}
                  placeholder="Select session"
                  options={masterConfig.sessions.map((s) => ({ value: s, label: s }))}
                  disabled={!academicYear}
                  onChange={handleSessionChange}
                  containerClassName="mb-[14px]"
                />
                <TealSelect
                  label="Select department"
                  value={department}
                  placeholder="Department"
                  options={masterConfig.departments.map((d) => ({ value: d, label: d }))}
                  disabled={!session}
                  onChange={handleDepartmentChange}
                  containerClassName="mb-[14px]"
                />
                <TealSelect
                  label="Class-Shift-Section"
                  value={comboKey}
                  placeholder="Select class-shift-section"
                  options={classShiftSectionCombos.map((c) => ({ value: c.key, label: c.label }))}
                  disabled={!department}
                  onChange={handleComboChange}
                  containerClassName="mb-[14px]"
                />
                <TealSelect
                  label="Group"
                  value={group}
                  placeholder="Select group"
                  options={availableGroups}
                  disabled={!comboKey}
                  onChange={handleGroupChange}
                  containerClassName="mb-[14px]"
                />
                <TealSelect
                  label="Category"
                  value={category}
                  placeholder="Select category"
                  options={availableCategories}
                  disabled={!group}
                  onChange={setCategory}
                  containerClassName="mb-[14px]"
                />
                <TealSelect
                  label="ID Type"
                  value={idMode}
                  placeholder="Select ID type"
                  options={ID_TYPE_OPTIONS}
                  onChange={(val) => setIdMode(val as '' | 'custom' | 'auto')}
                  containerClassName="mb-[14px]"
                />
              </div>
            </div>

            {/* Floating gradient header badge overlapping top border */}
            <div
              aria-hidden="true"
              className="absolute -top-[19.5px] left-[17px] max-w-[85%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center overflow-hidden pointer-events-none select-none"
              style={{ background: 'linear-gradient(to right, #03312f, #0f8f7f)' }}
            >
              <span className="text-white text-[14px] font-semibold truncate whitespace-nowrap">
                Student Enrollment: Manual Entry
              </span>
            </div>
          </div>
        </motion.div>

        {/* Feedback Banner */}
        <AnimatePresence>
          {feedback && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className={`mb-[20px] px-4 py-3 rounded-[10px] border text-[13px] font-medium flex items-center justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{feedback.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Card 2+: Student Count Cards */}
        <AnimatePresence initial={false}>
          {rows.map((row, idx) => (
            <motion.div
              key={row.tempId}
              layout
              initial={{ opacity: 0, y: 14, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.24, ease: 'easeOut' }}
              className="bg-white border border-[#b9ddd5] rounded-[12px] p-5 sm:p-[28px] mb-[28px]"
            >
              <div className="flex items-center justify-between mb-[21px]">
                <div className="text-[14px] leading-[21px] text-[#12343a]">
                  Student Count {idx + 1}
                </div>
                {rows.length > 1 && canEdit && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={() => removeDraftRow(row.tempId)}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-rose-600 hover:text-rose-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{tx('Remove', 'মুছুন')}</span>
                  </motion.button>
                )}
              </div>

              {/* Exact 9 placeholder-only fields matching Institute_Portal_6b637e55.html */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[22px] sm:gap-y-[30px] pb-[22px]">
                {/* 1. Student ID */}
                <div
                  className={`w-full h-[43px] rounded-[8px] px-[10.5px] flex items-center my-1 border border-[#b9ddd5] overflow-hidden transition-colors ${
                    idMode === 'auto'
                      ? 'bg-slate-50'
                      : 'bg-white focus-within:border-[#5dcbbb] focus-within:ring-2 focus-within:ring-[#5dcbbb]/20'
                  }`}
                  style={{
                    boxShadow:
                      '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
                  }}
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    disabled={!canEdit || idMode === 'auto'}
                    placeholder={
                      idMode === 'auto'
                        ? autoPreviewCodes[idx] || autoPreviewCodes[0]
                        : 'Student ID'
                    }
                    value={
                      idMode === 'auto'
                        ? autoPreviewCodes[idx] || autoPreviewCodes[0]
                        : row.studentCode
                    }
                    onChange={(e) =>
                      updateRow(row.tempId, {
                        studentCode: e.target.value.replace(/\D/g, '').slice(0, 6),
                      })
                    }
                    className="flex-1 w-full h-full bg-transparent text-[14px] text-[#12343a] placeholder:text-[#64748b] outline-none min-w-0 disabled:text-[#64748b]"
                  />
                </div>

                {/* 2. Student Name */}
                <div className="my-1">
                  <div
                    className="w-full h-[43px] rounded-[8px] px-[10.5px] flex items-center border border-[#b9ddd5] bg-white overflow-hidden focus-within:border-[#5dcbbb] focus-within:ring-2 focus-within:ring-[#5dcbbb]/20 transition-colors"
                    style={{
                      boxShadow:
                        '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
                    }}
                  >
                    <input
                      type="text"
                      required
                      disabled={!canEdit}
                      placeholder="Student Name *"
                      value={row.name}
                      onChange={(e) =>
                        updateRow(row.tempId, { name: sanitizeNameOnly(e.target.value) })
                      }
                      className="flex-1 w-full h-full bg-transparent text-[14px] text-[#12343a] placeholder:text-[#64748b] outline-none min-w-0"
                    />
                  </div>
                  {row.name.trim() && (
                    <div className="mt-0.5 px-1 text-[11px] text-[#0f8f7f] truncate">
                      বাংলা: {transliterateEnToBn(row.name)}
                    </div>
                  )}
                </div>

                {/* 3. Class Roll */}
                <div
                  className="w-full h-[43px] rounded-[8px] px-[10.5px] flex items-center my-1 border border-[#b9ddd5] bg-white overflow-hidden focus-within:border-[#5dcbbb] focus-within:ring-2 focus-within:ring-[#5dcbbb]/20 transition-colors"
                  style={{
                    boxShadow:
                      '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
                  }}
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    disabled={!canEdit}
                    placeholder="Class Roll *"
                    value={row.roll}
                    onChange={(e) =>
                      updateRow(row.tempId, { roll: sanitizeDigitsOnly(e.target.value) })
                    }
                    className="flex-1 w-full h-full bg-transparent text-[14px] text-[#12343a] placeholder:text-[#64748b] outline-none min-w-0"
                  />
                </div>

                {/* 4. Gender */}
                <TealSelect
                  value={row.gender}
                  placeholder="Gender *"
                  placeholderColor="#64748b"
                  options={GENDER_OPTIONS}
                  disabled={!canEdit}
                  chevronSize="sm"
                  onChange={(val) =>
                    updateRow(row.tempId, { gender: val as '' | 'Male' | 'Female' })
                  }
                />

                {/* 5. Father's Name */}
                <div className="my-1">
                  <div
                    className="w-full h-[43px] rounded-[8px] px-[10.5px] flex items-center border border-[#b9ddd5] bg-white overflow-hidden focus-within:border-[#5dcbbb] focus-within:ring-2 focus-within:ring-[#5dcbbb]/20 transition-colors"
                    style={{
                      boxShadow:
                        '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
                    }}
                  >
                    <input
                      type="text"
                      required
                      disabled={!canEdit}
                      placeholder="Father's Name *"
                      value={row.fatherName}
                      onChange={(e) =>
                        updateRow(row.tempId, { fatherName: sanitizeNameOnly(e.target.value) })
                      }
                      className="flex-1 w-full h-full bg-transparent text-[14px] text-[#12343a] placeholder:text-[#64748b] outline-none min-w-0"
                    />
                  </div>
                  {row.fatherName.trim() && (
                    <div className="mt-0.5 px-1 text-[11px] text-[#0f8f7f] truncate">
                      বাংলা: {transliterateEnToBn(row.fatherName)}
                    </div>
                  )}
                </div>

                {/* 6. Mother's Name */}
                <div className="my-1">
                  <div
                    className="w-full h-[43px] rounded-[8px] px-[10.5px] flex items-center border border-[#b9ddd5] bg-white overflow-hidden focus-within:border-[#5dcbbb] focus-within:ring-2 focus-within:ring-[#5dcbbb]/20 transition-colors"
                    style={{
                      boxShadow:
                        '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
                    }}
                  >
                    <input
                      type="text"
                      required
                      disabled={!canEdit}
                      placeholder="Mother's Name *"
                      value={row.motherName}
                      onChange={(e) =>
                        updateRow(row.tempId, { motherName: sanitizeNameOnly(e.target.value) })
                      }
                      className="flex-1 w-full h-full bg-transparent text-[14px] text-[#12343a] placeholder:text-[#64748b] outline-none min-w-0"
                    />
                  </div>
                  {row.motherName.trim() && (
                    <div className="mt-0.5 px-1 text-[11px] text-[#0f8f7f] truncate">
                      বাংলা: {transliterateEnToBn(row.motherName)}
                    </div>
                  )}
                </div>

                {/* 7. Religion */}
                <TealSelect
                  value={row.religion}
                  placeholder="Religion *"
                  placeholderColor="#64748b"
                  options={RELIGION_OPTIONS}
                  disabled={!canEdit}
                  chevronSize="sm"
                  onChange={(val) =>
                    updateRow(row.tempId, {
                      religion: val as '' | 'Islam' | 'Hinduism' | 'Christianity' | 'Buddhism',
                    })
                  }
                />

                {/* 8. NID / Birth Reg. No. (optional) */}
                <div
                  className="w-full h-[43px] rounded-[8px] px-[10.5px] flex items-center my-1 border border-[#b9ddd5] bg-white overflow-hidden focus-within:border-[#5dcbbb] focus-within:ring-2 focus-within:ring-[#5dcbbb]/20 transition-colors"
                  style={{
                    boxShadow:
                      '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
                  }}
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={17}
                    disabled={!canEdit}
                    placeholder="NID / Birth Reg. No. (optional)"
                    value={row.birthRegNo}
                    onChange={(e) =>
                      updateRow(row.tempId, {
                        birthRegNo: e.target.value.replace(/\D/g, '').slice(0, 17),
                      })
                    }
                    className="flex-1 w-full h-full bg-transparent text-[14px] text-[#12343a] placeholder:text-[#64748b] outline-none min-w-0"
                  />
                </div>

                {/* 9. Guardian Mobile */}
                <div
                  className="w-full h-[43px] rounded-[8px] px-[10.5px] flex items-center my-1 border border-[#b9ddd5] bg-white overflow-hidden focus-within:border-[#5dcbbb] focus-within:ring-2 focus-within:ring-[#5dcbbb]/20 transition-colors"
                  style={{
                    boxShadow:
                      '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
                  }}
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={11}
                    required
                    disabled={!canEdit}
                    placeholder="Guardian Mobile *"
                    value={row.guardianPhone}
                    onChange={(e) =>
                      updateRow(row.tempId, {
                        guardianPhone: e.target.value.replace(/\D/g, '').slice(0, 11),
                      })
                    }
                    className="flex-1 w-full h-full bg-transparent text-[14px] text-[#12343a] placeholder:text-[#64748b] outline-none min-w-0"
                  />
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>

        {/* Bottom Action Row matching Institute_Portal_6b637e55.html */}
        <div className="flex flex-wrap items-center gap-[8px] mt-[21px] mb-[40px]">
          {/* New Student button */}
          <motion.button
            type="button"
            disabled={!canEdit}
            whileTap={canEdit ? { scale: 0.97 } : undefined}
            onClick={addDraftRow}
            className="relative flex items-center justify-center rounded-[8px] px-[14px] py-[7px] min-h-[43px] select-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed overflow-hidden"
            style={{
              background: 'linear-gradient(135deg, #1889a7, #0e687f)',
            }}
          >
            <span className="mr-[8px] flex items-center justify-center">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path
                  d="M12 5V19M5 12H19"
                  stroke="white"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="text-white font-semibold text-[14px] leading-[18.2px]">
              New Student
            </span>
          </motion.button>

          {/* Save button */}
          <motion.button
            type="submit"
            aria-disabled={!isManualFormReady}
            disabled={!isManualFormReady}
            whileTap={isManualFormReady ? { scale: 0.97 } : undefined}
            className={`relative flex items-center justify-center rounded-[8px] px-[14px] py-[7px] min-h-[43px] select-none overflow-hidden transition-opacity duration-150 ${
              isManualFormReady ? 'opacity-100 cursor-pointer' : 'opacity-60 cursor-not-allowed'
            }`}
            style={{
              background: 'linear-gradient(135deg, #0f8f7f, #075a54)',
            }}
          >
            <span className="mr-[8px] flex items-center justify-center">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path
                  d="M19 21H5C3.89543 21 3 20.1046 3 19V5C3 3.89543 3.89543 3 5 3H16L21 8V19C21 20.1046 20.1046 21 19 21Z"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M17 21V13H7V21"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M7 3V7.5H14"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="text-white font-semibold text-[14px] leading-[18.2px]">
              {saving ? 'Saving...' : 'Save'}
            </span>
          </motion.button>

          {/* Send SMS label */}
          <span className="text-[#12343a] text-[14px] font-bold select-none">Send SMS</span>

          {/* No / Yes SMS toggle button */}
          <motion.button
            type="button"
            disabled={!canEdit}
            whileTap={canEdit ? { scale: 0.97 } : undefined}
            onClick={() => setSendSms((prev) => !prev)}
            className="relative flex items-center justify-center rounded-[8px] px-[14px] py-[7px] min-h-[43px] w-[140px] select-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed overflow-hidden"
            style={{
              background: 'linear-gradient(135deg, #0f8f7f, #075a54)',
            }}
          >
            <AnimatePresence mode="wait" initial={false}>
              {sendSms ? (
                <motion.span
                  key="yes"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.14 }}
                  className="flex items-center justify-center"
                >
                  <span className="mr-[8px] flex items-center justify-center">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                      <path
                        d="M5 13L9 17L19 7"
                        stroke="#4ade80"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <span className="text-white text-[14px] leading-[18.2px] font-medium">Yes</span>
                </motion.span>
              ) : (
                <motion.span
                  key="no"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.14 }}
                  className="flex items-center justify-center"
                >
                  <span className="mr-[8px] flex items-center justify-center">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                      <path
                        d="M18 6L6 18M6 6L18 18"
                        stroke="#ef4444"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <span className="text-white text-[14px] leading-[18.2px] font-medium">No</span>
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>
        </div>
      </form>
    </div>
  );
};
