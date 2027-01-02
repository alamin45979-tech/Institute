import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, GripVertical, Languages, RotateCcw, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  bulkUpdateStudents,
  isValidSixDigitStudentCode,
} from '../services/studentService';
import {
  hasDigitsInName,
  isValidPhone11,
  sanitizeDigitsOnly,
  sanitizeNameOnly,
  sanitizePhoneInput,
  transliterateEnToBn,
} from '../lib/inputValidation';
import { loadSharedUpdateFilter, saveSharedUpdateFilter } from '../lib/studentUpdateShared';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  InstituteStats,
  StudentGender,
  StudentRecord,
  StudentReligion,
} from '../types/portal';

interface StudentBasicInfoPageProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig?: ClassMappingsPayload;
  students: StudentRecord[];
  onStudentsUpdated: (allStudents: StudentRecord[], nextStats: InstituteStats) => void;
}

interface SelectOption {
  value: string;
  label: string;
}

type ColumnKey =
  | 'studentCode'
  | 'stipendId'
  | 'registrationNo'
  | 'name'
  | 'session'
  | 'nameBn'
  | 'roll'
  | 'gender'
  | 'religion'
  | 'bloodGroup'
  | 'dateOfBirth'
  | 'fatherName'
  | 'fatherNameBn'
  | 'motherName'
  | 'motherNameBn'
  | 'guardianPhone'
  | 'studentType'
  | 'residentialType';

interface ColumnDef {
  key: ColumnKey;
  label: string;
  minWidth: number;
  defaultChecked: boolean;
  inputType?: 'text' | 'date' | 'select';
  options?: string[];
}

const COLUMNS: ColumnDef[] = [
  { key: 'studentCode', label: 'Student ID', minWidth: 100, defaultChecked: false, inputType: 'text' },
  { key: 'stipendId', label: 'Stipend ID', minWidth: 110, defaultChecked: false, inputType: 'text' },
  { key: 'registrationNo', label: 'Registration No', minWidth: 120, defaultChecked: true, inputType: 'text' },
  { key: 'name', label: 'Student Name', minWidth: 150, defaultChecked: true, inputType: 'text' },
  { key: 'session', label: 'Session', minWidth: 120, defaultChecked: false, inputType: 'text' },
  { key: 'nameBn', label: 'Student Name (Bangla)', minWidth: 150, defaultChecked: false, inputType: 'text' },
  { key: 'roll', label: 'Class Roll', minWidth: 80, defaultChecked: true, inputType: 'text' },
  {
    key: 'gender',
    label: 'Gender',
    minWidth: 100,
    defaultChecked: true,
    inputType: 'select',
    options: ['Male', 'Female'],
  },
  {
    key: 'religion',
    label: 'Religion',
    minWidth: 110,
    defaultChecked: true,
    inputType: 'select',
    options: ['Islam', 'Hinduism', 'Christianity', 'Buddhism'],
  },
  {
    key: 'bloodGroup',
    label: 'Blood Group',
    minWidth: 100,
    defaultChecked: false,
    inputType: 'select',
    options: ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
  },
  { key: 'dateOfBirth', label: 'Date of Birth', minWidth: 130, defaultChecked: false, inputType: 'date' },
  { key: 'fatherName', label: 'Father Name', minWidth: 150, defaultChecked: true, inputType: 'text' },
  { key: 'fatherNameBn', label: 'Father Name (Bangla)', minWidth: 150, defaultChecked: false, inputType: 'text' },
  { key: 'motherName', label: 'Mother Name', minWidth: 150, defaultChecked: true, inputType: 'text' },
  { key: 'motherNameBn', label: 'Mother Name (Bangla)', minWidth: 150, defaultChecked: false, inputType: 'text' },
  { key: 'guardianPhone', label: 'Guardian Mobile', minWidth: 120, defaultChecked: true, inputType: 'text' },
  { key: 'studentType', label: 'Student Type', minWidth: 120, defaultChecked: false, inputType: 'text' },
  { key: 'residentialType', label: 'Residential Type', minWidth: 130, defaultChecked: false, inputType: 'text' },
];

const DEFAULT_VISIBLE_KEYS: ColumnKey[] = COLUMNS.filter((c) => c.defaultChecked).map((c) => c.key);
const DEFAULT_COLUMN_ORDER: ColumnKey[] = COLUMNS.map((c) => c.key);
const COLUMN_ORDER_STORAGE_KEY = 'basic_info_column_order_v1';

function loadSavedColumnOrder(): ColumnKey[] {
  if (typeof window === 'undefined') return DEFAULT_COLUMN_ORDER;
  try {
    const raw = window.localStorage.getItem(COLUMN_ORDER_STORAGE_KEY);
    if (!raw) return DEFAULT_COLUMN_ORDER;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_COLUMN_ORDER;
    const validKeys = new Set<ColumnKey>(DEFAULT_COLUMN_ORDER);
    const seen = new Set<ColumnKey>();
    const ordered: ColumnKey[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && validKeys.has(item as ColumnKey) && !seen.has(item as ColumnKey)) {
        const k = item as ColumnKey;
        seen.add(k);
        ordered.push(k);
      }
    }
    for (const k of DEFAULT_COLUMN_ORDER) {
      if (!seen.has(k)) ordered.push(k);
    }
    return ordered;
  } catch {
    return DEFAULT_COLUMN_ORDER;
  }
}

const BN_NAME_PAIRS: Array<[enKey: 'name' | 'fatherName' | 'motherName', bnKey: 'nameBn' | 'fatherNameBn' | 'motherNameBn']> = [
  ['name', 'nameBn'],
  ['fatherName', 'fatherNameBn'],
  ['motherName', 'motherNameBn'],
];

function computeBanglaAutoFill(
  student: StudentRecord,
  existingDraft: Partial<StudentRecord> | undefined,
  activeKeys: ColumnKey[]
): Partial<StudentRecord> | null {
  const next: Partial<StudentRecord> = {};
  let changed = false;
  for (const [enKey, bnKey] of BN_NAME_PAIRS) {
    if (!activeKeys.includes(bnKey)) continue;
    const enVal = String(
      (existingDraft && enKey in existingDraft ? existingDraft[enKey] : student[enKey]) ?? ''
    ).trim();
    const bnVal = String(
      (existingDraft && bnKey in existingDraft ? existingDraft[bnKey] : student[bnKey]) ?? ''
    ).trim();
    if (enVal && !bnVal) {
      const converted = transliterateEnToBn(enVal);
      if (converted) {
        next[bnKey] = converted;
        changed = true;
      }
    }
  }
  return changed ? next : null;
}

const ROWS_OPTIONS: SelectOption[] = [
  { value: '10', label: '10' },
  { value: '15', label: '15' },
  { value: '25', label: '25' },
  { value: '50', label: '50' },
  { value: '100', label: '100' },
];

interface PlacementCombo {
  key: string;
  label: string;
  className: string;
  shift: string;
  section: string;
}

function normalizeGender(raw: string): StudentGender | null {
  const v = raw.trim().toLowerCase();
  if (v === 'male' || v === 'm' || v === 'পুরুষ' || v === 'ছাত্র') return 'Male';
  if (v === 'female' || v === 'f' || v === 'মহিলা' || v === 'নারী' || v === 'ছাত্রী') return 'Female';
  return null;
}

function normalizeReligion(raw: string): StudentReligion | null {
  const v = raw.trim().toLowerCase();
  if (v === 'islam' || v === 'ইসলাম') return 'Islam';
  if (v === 'hinduism' || v === 'hindu' || v === 'হিন্দু') return 'Hinduism';
  if (v === 'christianity' || v === 'christian' || v === 'খ্রিস্টান' || v === 'খ্রিষ্টান') {
    return 'Christianity';
  }
  if (v === 'buddhism' || v === 'buddhist' || v === 'বৌদ্ধ') return 'Buddhism';
  return null;
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field.trim());
      field = '';
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function compressPhotoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose a valid image file (JPG, PNG, or WebP).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format.'));
      img.onload = () => {
        const maxW = 140;
        const maxH = 160;
        let w = img.width;
        let h = img.height;
        const ratio = Math.min(maxW / w, maxH / h, 1);
        w = Math.max(1, Math.round(w * ratio));
        h = Math.max(1, Math.round(h * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is unavailable in this browser.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function sortByRollThenName(a: StudentRecord, b: StudentRecord): number {
  const rA = Number(a.roll);
  const rB = Number(b.roll);
  if (a.roll && b.roll && !Number.isNaN(rA) && !Number.isNaN(rB) && rA !== rB) {
    return rA - rB;
  }
  if (a.roll && !b.roll) return -1;
  if (!a.roll && b.roll) return 1;
  return a.name.localeCompare(b.name);
}

interface TealSelectProps {
  label?: string;
  value: string;
  placeholder: string;
  options: SelectOption[];
  disabled?: boolean;
  clearable?: boolean;
  compact?: boolean;
  onChange: (value: string) => void;
  containerClassName?: string;
}

const TealSelect: React.FC<TealSelectProps> = ({
  label,
  value,
  placeholder,
  options,
  disabled = false,
  clearable = true,
  compact = false,
  onChange,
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
        className={`${compact ? 'h-[38px]' : 'h-[45px]'} w-full rounded-[8px] border bg-white pl-[14px] pr-[8px] py-[8px] flex items-center justify-between transition-colors outline-none select-none ${
          disabled
            ? 'bg-slate-50 opacity-60 cursor-not-allowed border-[#b9ddd5]'
            : open
            ? 'border-[#5dcbbb] ring-2 ring-[#5dcbbb]/20 cursor-pointer'
            : 'border-[#b9ddd5] hover:border-[#5dcbbb] cursor-pointer'
        }`}
        style={{ boxShadow: '0px 1px 2px rgba(18, 18, 23, 0.05)' }}
      >
        <div
          className={`text-[14px] flex-1 truncate text-left ${
            selectedOption ? 'text-[#12343a]' : 'text-[#86aaa6]'
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </div>

        {clearable && selectedOption && !disabled && (
          <button
            type="button"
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
          className="ml-1 shrink-0 flex items-center justify-center h-6 w-6"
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
            className={`absolute left-0 right-0 z-50 bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_28px_rgba(3,49,47,0.14)] max-h-[240px] overflow-y-auto py-1 ${
              compact ? 'bottom-[calc(100%+4px)]' : 'top-[calc(100%+4px)]'
            }`}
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
                    className={`w-full text-left px-3.5 py-2 text-[13.5px] transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#e5f8f4] text-[#075a54] font-semibold'
                        : 'text-[#12343a] hover:bg-[#eef8f5]'
                    }`}
                  >
                    {opt.label}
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

interface GreenCheckboxProps {
  checked: boolean;
  label?: string;
  size?: 'sm' | 'md';
  onDark?: boolean;
  onChange: (checked: boolean) => void;
}

const GreenCheckbox: React.FC<GreenCheckboxProps> = ({
  checked,
  label,
  size = 'sm',
  onDark = false,
  onChange,
}) => {
  const dim = size === 'md' ? 'w-[18px] h-[18px]' : 'w-[17px] h-[17px]';
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="inline-flex items-center gap-2 text-left cursor-pointer select-none group"
    >
      <motion.span
        whileTap={{ scale: 0.85 }}
        transition={{ duration: 0.12 }}
        className={`${dim} rounded-[5px] shrink-0 flex items-center justify-center border-[1.5px] transition-colors ${
          checked
            ? 'bg-[#10b981] border-[#10b981]'
            : onDark
            ? 'border-white/75 bg-transparent group-hover:border-white'
            : 'border-[#b9ddd5] bg-transparent group-hover:border-[#0f8f7f]'
        }`}
      >
        <AnimatePresence>
          {checked && (
            <motion.svg
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.4, opacity: 0 }}
              transition={{ duration: 0.14 }}
              width="11"
              height="11"
              viewBox="0 0 12 12"
              fill="none"
            >
              <path
                d="M2.2 6.2L4.8 8.8L9.8 3.4"
                stroke="#ffffff"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </motion.svg>
          )}
        </AnimatePresence>
      </motion.span>
      {label && (
        <span className="text-[11.5px] sm:text-[13px] font-medium text-[#12343a] leading-snug">
          {label}
        </span>
      )}
    </button>
  );
};

export const StudentBasicInfoPage: React.FC<StudentBasicInfoPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  students,
  onStudentsUpdated,
}) => {
  const savedShared = useMemo(() => loadSharedUpdateFilter(institute.id), [institute.id]);
  const defaultYear = savedShared?.year || masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
  const defaultDept = savedShared?.dept || masterConfig.departments[0] || '';
  const defaultCombo = savedShared?.comboKey || '';

  // Filter Card State (draft selection + committed search filter)
  const [fYear, setFYear] = useState<string>(defaultYear);
  const [fDept, setFDept] = useState<string>(defaultDept);
  const [fComboKey, setFComboKey] = useState<string>(defaultCombo);
  const [appliedFilter, setAppliedFilter] = useState<{
    year: string;
    dept: string;
    comboKey: string;
  }>({
    year: defaultYear,
    dept: defaultDept,
    comboKey: defaultCombo,
  });

  // Table UI State
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [missingFilter, setMissingFilter] = useState<'all' | 'no-photo' | 'no-bn' | 'no-phone' | 'no-dob'>('all');
  const [columnOrder, setColumnOrder] = useState<ColumnKey[]>(loadSavedColumnOrder);
  const [visibleKeys, setVisibleKeys] = useState<ColumnKey[]>(DEFAULT_VISIBLE_KEYS);
  const [dragColKey, setDragColKey] = useState<ColumnKey | null>(null);
  const [dragOverColKey, setDragOverColKey] = useState<ColumnKey | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [drafts, setDrafts] = useState<Record<string, Partial<StudentRecord>>>({});
  const [rowsPerPage, setRowsPerPage] = useState<number>(15);
  const [page, setPage] = useState<number>(1);
  const [saving, setSaving] = useState<boolean>(false);
  const [uploadingPhotoId, setUploadingPhotoId] = useState<string | null>(null);
  const [dragPhotoId, setDragPhotoId] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState<boolean>(false);
  const [generatingPdf, setGeneratingPdf] = useState<boolean>(false);
  const [stagedCsvFileName, setStagedCsvFileName] = useState<string>('');
  const [stagedCsvUpdates, setStagedCsvUpdates] = useState<
    Array<{ id: string; patch: Partial<StudentRecord> }>
  >([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Build Class-Shift-Section combos from mappingsConfig (falling back to masterConfig)
  const allCombos = useMemo<PlacementCombo[]>(() => {
    const map = new Map<string, PlacementCombo>();
    const mappingRows = mappingsConfig?.rows || [];
    if (mappingRows.length > 0) {
      for (const row of mappingRows) {
        if (row.active === false) continue;
        if (fYear && row.academicYear && row.academicYear !== fYear) continue;
        if (fDept && row.department && row.department !== fDept) continue;
        const shiftName = row.shift || masterConfig.shifts[0] || '';
        const secs = row.sections?.length ? row.sections : masterConfig.sections;
        for (const sec of secs) {
          const key = `${row.className}|||${shiftName}|||${sec}`;
          if (!map.has(key)) {
            map.set(key, {
              key,
              label: `${row.className} - ${shiftName} - ${sec}`,
              className: row.className,
              shift: shiftName,
              section: sec,
            });
          }
        }
      }
    }
    if (map.size === 0) {
      for (const cls of masterConfig.classes) {
        for (const sh of masterConfig.shifts) {
          for (const sec of masterConfig.sections) {
            const key = `${cls}|||${sh}|||${sec}`;
            if (!map.has(key)) {
              map.set(key, {
                key,
                label: `${cls} - ${sh} - ${sec}`,
                className: cls,
                shift: sh,
                section: sec,
              });
            }
          }
        }
      }
    }
    // Include any actual student combination so existing students are always selectable
    for (const s of students) {
      if (fDept && s.department !== fDept) continue;
      const key = `${s.className}|||${s.shift}|||${s.section}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          label: `${s.className} - ${s.shift} - ${s.section}`,
          className: s.className,
          shift: s.shift,
          section: s.section,
        });
      }
    }
    return Array.from(map.values());
  }, [mappingsConfig, masterConfig, fDept, students]);

  const yearOptions = useMemo<SelectOption[]>(
    () => masterConfig.academicYears.map((y) => ({ value: y, label: y })),
    [masterConfig.academicYears]
  );

  const deptOptions = useMemo<SelectOption[]>(
    () => masterConfig.departments.map((d) => ({ value: d, label: d })),
    [masterConfig.departments]
  );

  const comboOptions = useMemo<SelectOption[]>(
    () => allCombos.map((c) => ({ value: c.key, label: c.label })),
    [allCombos]
  );

  // Require BOTH Class and Section to be selected & searched before showing any student list
  const hasValidFilter = useMemo(() => {
    if (!appliedFilter.comboKey) return false;
    const [cls, , sec] = appliedFilter.comboKey.split('|||');
    return Boolean(cls && sec);
  }, [appliedFilter.comboKey]);

  // Class-scoped base students (before missing-data filter chips)
  const classBaseStudents = useMemo(() => {
    if (!hasValidFilter) return [];
    const [cls, sh, sec] = appliedFilter.comboKey.split('|||');
    return students
      .filter((s) => {
        if (appliedFilter.year && s.academicYear !== appliedFilter.year) return false;
        if (appliedFilter.dept && s.department !== appliedFilter.dept) return false;
        if (cls && s.className !== cls) return false;
        if (sh && s.shift !== sh) return false;
        if (sec && s.section !== sec) return false;
        return true;
      })
      .sort(sortByRollThenName);
  }, [students, appliedFilter, hasValidFilter]);

  const missingCounts = useMemo(() => {
    let noPhoto = 0;
    let noBn = 0;
    let noPhone = 0;
    let noDob = 0;
    for (const s of classBaseStudents) {
      if (!s.photoUrl || !s.photoUrl.trim()) noPhoto += 1;
      if (!s.nameBn || !s.nameBn.trim()) noBn += 1;
      if (!s.guardianPhone || !/^\d{11}$/.test(s.guardianPhone.replace(/\D/g, ''))) noPhone += 1;
      if (!s.dateOfBirth || !s.dateOfBirth.trim()) noDob += 1;
    }
    return { all: classBaseStudents.length, noPhoto, noBn, noPhone, noDob };
  }, [classBaseStudents]);

  // Filtered students based on committed Search filter + missing-data chip + inline search box
  const filteredStudents = useMemo(() => {
    if (!hasValidFilter) return [];
    const q = searchQuery.trim().toLowerCase();
    return classBaseStudents.filter((s) => {
      if (missingFilter === 'no-photo' && s.photoUrl?.trim()) return false;
      if (missingFilter === 'no-bn' && s.nameBn?.trim()) return false;
      if (missingFilter === 'no-phone' && /^\d{11}$/.test((s.guardianPhone || '').replace(/\D/g, ''))) return false;
      if (missingFilter === 'no-dob' && s.dateOfBirth?.trim()) return false;
      if (q) {
        const hay = [
          s.studentCode,
          s.stipendId || '',
          s.registrationNo || '',
          s.name,
          s.nameBn || '',
          s.roll,
          s.gender,
          s.religion,
          s.bloodGroup || '',
          s.dateOfBirth || '',
          s.fatherName || '',
          s.fatherNameBn || '',
          s.motherName || '',
          s.motherNameBn || '',
          s.guardianPhone,
          s.session,
          s.studentType || '',
          s.residentialType || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [classBaseStudents, searchQuery, missingFilter, hasValidFilter]);

  // Pagination calculations
  const totalCount = filteredStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = totalCount === 0 ? 0 : (safePage - 1) * rowsPerPage;
  const endIdx = Math.min(totalCount, startIdx + rowsPerPage);
  const pageStudents = useMemo(
    () => filteredStudents.slice(startIdx, endIdx),
    [filteredStudents, startIdx, endIdx]
  );

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  // Auto-dismiss success feedback after 4s
  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), feedback.type === 'success' ? 4000 : 6500);
    return () => clearTimeout(t);
  }, [feedback]);

  const orderedColumns = useMemo(
    () =>
      columnOrder
        .map((key) => COLUMNS.find((c) => c.key === key))
        .filter((c): c is ColumnDef => Boolean(c)),
    [columnOrder]
  );

  const isCustomColumnOrder = useMemo(
    () => columnOrder.some((k, idx) => k !== DEFAULT_COLUMN_ORDER[idx]),
    [columnOrder]
  );

  const visibleColumns = useMemo(
    () => orderedColumns.filter((c) => visibleKeys.includes(c.key)),
    [orderedColumns, visibleKeys]
  );

  const saveColumnOrder = (nextOrder: ColumnKey[]) => {
    setColumnOrder(nextOrder);
    try {
      window.localStorage.setItem(COLUMN_ORDER_STORAGE_KEY, JSON.stringify(nextOrder));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleColDragStart = (e: React.DragEvent, key: ColumnKey) => {
    setDragColKey(key);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', key);
  };

  const handleColDragOver = (e: React.DragEvent, key: ColumnKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColKey !== key) setDragOverColKey(key);
  };

  const handleColDrop = (e: React.DragEvent, targetKey: ColumnKey) => {
    e.preventDefault();
    const sourceKey = (e.dataTransfer.getData('text/plain') as ColumnKey) || dragColKey;
    setDragColKey(null);
    setDragOverColKey(null);
    if (!sourceKey || sourceKey === targetKey) return;
    const fromIdx = columnOrder.indexOf(sourceKey);
    const toIdx = columnOrder.indexOf(targetKey);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...columnOrder];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    saveColumnOrder(next);
  };

  const handleColDragEnd = () => {
    setDragColKey(null);
    setDragOverColKey(null);
  };

  const applyBanglaAutoFillToIds = (ids: Iterable<string>, activeKeys: ColumnKey[]) => {
    const idList = Array.from(ids);
    if (idList.length === 0) return;
    setDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of idList) {
        const student = students.find((s) => s.id === id);
        if (!student) continue;
        const patch = computeBanglaAutoFill(student, next[id], activeKeys);
        if (patch) {
          next[id] = { ...(next[id] || {}), ...patch };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const toggleColumn = (key: ColumnKey) => {
    const turningOn = !visibleKeys.includes(key);
    const nextVisible = turningOn
      ? [...visibleKeys, key]
      : visibleKeys.filter((k) => k !== key);
    setVisibleKeys(nextVisible);
    if (
      turningOn &&
      (key === 'nameBn' || key === 'fatherNameBn' || key === 'motherNameBn') &&
      selectedIds.size > 0
    ) {
      applyBanglaAutoFillToIds(selectedIds, nextVisible);
    }
  };

  const handleSearchClick = () => {
    if (!fComboKey) {
      setAppliedFilter({ year: fYear, dept: fDept, comboKey: '' });
      setSelectedIds(new Set());
      setDrafts({});
      setPage(1);
      setFeedback({
        type: 'error',
        text: 'অনুগ্রহ করে আগে Class-Shift-Section সিলেক্ট করে Search করুন।',
      });
      return;
    }
    const [cls, , sec] = fComboKey.split('|||');
    if (!cls || !sec) {
      setAppliedFilter({ year: fYear, dept: fDept, comboKey: '' });
      setSelectedIds(new Set());
      setDrafts({});
      setPage(1);
      setFeedback({
        type: 'error',
        text: 'অনুগ্রহ করে সঠিক Class এবং Section সিলেক্ট করে Search করুন।',
      });
      return;
    }
    setFeedback(null);
    setAppliedFilter({ year: fYear, dept: fDept, comboKey: fComboKey });
    saveSharedUpdateFilter(institute.id, { year: fYear, dept: fDept, comboKey: fComboKey });
    setSelectedIds(new Set());
    setDrafts({});
    setMissingFilter('all');
    setPage(1);
  };

  const handleAutoFillBanglaNames = () => {
    if (!canEdit || classBaseStudents.length === 0) return;
    let filledCount = 0;
    const nextDrafts = { ...drafts };
    const nextSelected = new Set(selectedIds);

    for (const s of classBaseStudents) {
      const existingPatch: Partial<StudentRecord> = { ...(nextDrafts[s.id] || {}) };
      let changed = false;
      const enName = (existingPatch.name ?? s.name ?? '').trim();
      const bnName = (existingPatch.nameBn ?? s.nameBn ?? '').trim();
      if (!bnName && enName) {
        existingPatch.nameBn = transliterateEnToBn(enName);
        changed = true;
      }
      const enFather = (existingPatch.fatherName ?? s.fatherName ?? '').trim();
      const bnFather = (existingPatch.fatherNameBn ?? s.fatherNameBn ?? '').trim();
      if (!bnFather && enFather) {
        existingPatch.fatherNameBn = transliterateEnToBn(enFather);
        changed = true;
      }
      const enMother = (existingPatch.motherName ?? s.motherName ?? '').trim();
      const bnMother = (existingPatch.motherNameBn ?? s.motherNameBn ?? '').trim();
      if (!bnMother && enMother) {
        existingPatch.motherNameBn = transliterateEnToBn(enMother);
        changed = true;
      }
      if (changed) {
        nextDrafts[s.id] = existingPatch;
        nextSelected.add(s.id);
        filledCount += 1;
      }
    }

    if (filledCount === 0) {
      setFeedback({
        type: 'success',
        text: 'এই শ্রেণির সকল শিক্ষার্থীর বাংলা নাম ইতিমধ্যে পূরণ করা আছে।',
      });
      return;
    }

    setDrafts(nextDrafts);
    setSelectedIds(nextSelected);
    setVisibleKeys((prev) => {
      const next = [...prev];
      (['nameBn', 'fatherNameBn', 'motherNameBn'] as ColumnKey[]).forEach((k) => {
        if (!next.includes(k)) next.push(k);
      });
      return next;
    });
    setFeedback({
      type: 'success',
      text: `${filledCount} জন শিক্ষার্থীর ফাঁকা বাংলা নাম অটো তৈরি করা হয়েছে। যাচাই করে "Update Selected" ক্লিক করুন।`,
    });
  };

  const getFieldValue = (student: StudentRecord, key: ColumnKey): string => {
    const draft = drafts[student.id];
    const val = draft && key in draft ? draft[key] : student[key];
    return val ? String(val) : '';
  };

  const updateDraftField = (studentId: string, key: ColumnKey, value: string) => {
    setDrafts((prev) => {
      const nextRow: Partial<StudentRecord> = {
        ...(prev[studentId] || {}),
        [key]: value,
      };
      // Automatically transliterate English Student/Father/Mother Name -> Bangla
      if (key === 'name') {
        nextRow.nameBn = transliterateEnToBn(value);
      } else if (key === 'fatherName') {
        nextRow.fatherNameBn = transliterateEnToBn(value);
      } else if (key === 'motherName') {
        nextRow.motherNameBn = transliterateEnToBn(value);
      }
      return {
        ...prev,
        [studentId]: nextRow,
      };
    });
  };

  const allOnPageSelected =
    pageStudents.length > 0 && pageStudents.every((s) => selectedIds.has(s.id));

  const toggleSelectAllOnPage = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const s of pageStudents) {
        if (checked) next.add(s.id);
        else next.delete(s.id);
      }
      return next;
    });
    if (checked) {
      applyBanglaAutoFillToIds(
        pageStudents.map((s) => s.id),
        visibleKeys
      );
    } else {
      setDrafts((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const s of pageStudents) {
          if (s.id in next) {
            delete next[s.id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
  };

  const toggleSelectRow = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
    if (checked) {
      applyBanglaAutoFillToIds([id], visibleKeys);
    } else {
      setDrafts((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const selectedDirtyCount = useMemo(() => {
    let count = 0;
    selectedIds.forEach((id) => {
      if (drafts[id] && Object.keys(drafts[id]).length > 0) count += 1;
    });
    return count;
  }, [selectedIds, drafts]);

  const handleUpdateSelected = async () => {
    if (!canEdit || saving || selectedIds.size === 0) return;

    const updates: Array<{ id: string; patch: Partial<StudentRecord> }> = [];
    const seenCodes = new Set<string>();
    // Pre-populate existing student codes not being updated
    for (const s of students) {
      if (!selectedIds.has(s.id) || !drafts[s.id]?.studentCode) {
        seenCodes.add((s.studentCode || '').trim());
      }
    }

    for (const id of selectedIds) {
      const student = students.find((s) => s.id === id);
      const rawPatch = drafts[id];
      if (!student || !rawPatch || Object.keys(rawPatch).length === 0) continue;

      const patch: Partial<StudentRecord> = { ...rawPatch };

      // Trim text fields cleanly before validating/saving
      if (patch.studentCode !== undefined) patch.studentCode = patch.studentCode.trim();
      if (patch.roll !== undefined) patch.roll = patch.roll.trim();
      if (patch.name !== undefined) patch.name = patch.name.trim();
      if (patch.nameBn !== undefined) patch.nameBn = patch.nameBn.trim();
      if (patch.fatherName !== undefined) patch.fatherName = patch.fatherName.trim();
      if (patch.fatherNameBn !== undefined) patch.fatherNameBn = patch.fatherNameBn.trim();
      if (patch.motherName !== undefined) patch.motherName = patch.motherName.trim();
      if (patch.motherNameBn !== undefined) patch.motherNameBn = patch.motherNameBn.trim();
      if (patch.guardianPhone !== undefined) patch.guardianPhone = patch.guardianPhone.trim();

      const merged = { ...student, ...patch };
      const cleanCode = (merged.studentCode || '').trim();

      if (!isValidSixDigitStudentCode(cleanCode)) {
        setFeedback({
          type: 'error',
          text: `Invalid Student ID "${cleanCode}" for ${student.name}. Student ID must be exactly 6 digits.`,
        });
        return;
      }
      if (patch.studentCode !== undefined) {
        if (seenCodes.has(cleanCode)) {
          setFeedback({
            type: 'error',
            text: `Duplicate Student ID "${cleanCode}" detected. Each student must have a unique 6-digit ID.`,
          });
          return;
        }
        seenCodes.add(cleanCode);
      }

      // Enforce all mandatory fields on merged student record
      const missingFields: string[] = [];
      if (!(merged.roll || '').trim()) missingFields.push('Class Roll');
      if (!(merged.name || '').trim()) missingFields.push('Student Name');
      if (!(merged.fatherName || '').trim()) missingFields.push('Father Name');
      if (!(merged.motherName || '').trim()) missingFields.push('Mother Name');
      if (merged.gender !== 'Male' && merged.gender !== 'Female') missingFields.push('Gender');
      if (!['Islam', 'Hinduism', 'Christianity', 'Buddhism'].includes(merged.religion)) {
        missingFields.push('Religion');
      }
      if (!(merged.guardianPhone || '').trim()) missingFields.push('Guardian Mobile');

      if (missingFields.length > 0) {
        setFeedback({
          type: 'error',
          text: `${student.name || 'Student'} (${cleanCode}): required field(s) missing — ${missingFields.join(', ')}.`,
        });
        return;
      }

      const cleanPhone = (merged.guardianPhone || '').trim();
      if (!isValidPhone11(cleanPhone)) {
        setFeedback({
          type: 'error',
          text: `${student.name || 'Student'} (${cleanCode}): Guardian Mobile must be exactly 11 digits.`,
        });
        return;
      }

      if (!/^\d+$/.test((merged.roll || '').trim())) {
        setFeedback({
          type: 'error',
          text: `${student.name || 'Student'} (${cleanCode}): Class Roll must contain digits only.`,
        });
        return;
      }

      if (
        hasDigitsInName(merged.name || '') ||
        hasDigitsInName(merged.fatherName || '') ||
        hasDigitsInName(merged.motherName || '') ||
        hasDigitsInName(merged.nameBn || '') ||
        hasDigitsInName(merged.fatherNameBn || '') ||
        hasDigitsInName(merged.motherNameBn || '')
      ) {
        setFeedback({
          type: 'error',
          text: `${student.name || 'Student'} (${cleanCode}): Name fields cannot contain numbers.`,
        });
        return;
      }

      // Ensure Bangla names stay automatically populated from English names if missing
      if (!patch.nameBn && !(merged.nameBn || '').trim() && (merged.name || '').trim()) {
        patch.nameBn = transliterateEnToBn(merged.name);
      }
      if (!patch.fatherNameBn && !(merged.fatherNameBn || '').trim() && (merged.fatherName || '').trim()) {
        patch.fatherNameBn = transliterateEnToBn(merged.fatherName || '');
      }
      if (!patch.motherNameBn && !(merged.motherNameBn || '').trim() && (merged.motherName || '').trim()) {
        patch.motherNameBn = transliterateEnToBn(merged.motherName || '');
      }

      if (patch.fatherName !== undefined || patch.motherName !== undefined) {
        patch.guardianName =
          (merged.fatherName || '').trim() ||
          (merged.motherName || '').trim() ||
          student.guardianName;
      }

      updates.push({ id, patch });
    }

    if (updates.length === 0) {
      setFeedback({
        type: 'error',
        text: 'No changes detected in selected rows. Edit a cell first, then click Update Selected.',
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await bulkUpdateStudents(institute, currentUid, updates);
      onStudentsUpdated(allStudents, nextStats);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const u of updates) delete next[u.id];
        return next;
      });
      setSelectedIds(new Set());
      setFeedback({
        type: 'success',
        text: `Updated ${updates.length} student record(s) successfully.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update selected students.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (studentId: string, file: File) => {
    if (!canEdit) return;
    setUploadingPhotoId(studentId);
    setFeedback(null);
    try {
      const dataUrl = await compressPhotoFile(file);
      const { allStudents, nextStats } = await bulkUpdateStudents(institute, currentUid, [
        { id: studentId, patch: { photoUrl: dataUrl } },
      ]);
      onStudentsUpdated(allStudents, nextStats);
      setFeedback({ type: 'success', text: 'Profile photo updated successfully.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to upload profile photo.',
      });
    } finally {
      setUploadingPhotoId(null);
      setDragPhotoId(null);
    }
  };

  const handleExportExcel = () => {
    if (!filteredStudents.length) return;
    const exportCols = visibleColumns.length ? visibleColumns : COLUMNS;
    const headers = exportCols.map((c) => c.label);
    const rows = filteredStudents.map((s) =>
      exportCols.map((c) => getFieldValue(s, c.key) || '')
    );
    const sheetData = [headers, ...rows];
    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    ws['!cols'] = exportCols.map((col, idx) => {
      let maxLen = col.label.length;
      for (const r of rows) {
        const len = String(r[idx] ?? '').length;
        if (len > maxLen) maxLen = len;
      }
      return { wch: Math.min(42, Math.max(12, maxLen + 3)) };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Basic Info');
    XLSX.writeFile(wb, `basic-info-${appliedFilter.year || 'all'}.xlsx`);
    setFeedback({
      type: 'success',
      text: `Exported ${filteredStudents.length} student(s) to Excel (.xlsx).`,
    });
  };

  const handleDownloadPdf = async () => {
    if (!filteredStudents.length || generatingPdf) return;
    setGeneratingPdf(true);
    setFeedback(null);
    const exportCols = visibleColumns.length ? visibleColumns : COLUMNS;
    const rowsPerPdfPage = 18;
    const chunks: StudentRecord[][] = [];
    for (let i = 0; i < filteredStudents.length; i += rowsPerPdfPage) {
      chunks.push(filteredStudents.slice(i, i + rowsPerPdfPage));
    }

    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.left = '-10000px';
    host.style.top = '0';
    host.style.width = '1122px';
    host.style.background = '#ffffff';
    host.style.zIndex = '-1';
    host.style.fontFamily = "'Noto Sans Bengali', 'Hind Siliguri', 'Segoe UI', Arial, sans-serif";
    document.body.appendChild(host);

    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas-pro'),
        import('jspdf'),
      ]);

      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 8;
      const comboLabel = appliedFilter.comboKey
        ? appliedFilter.comboKey.split('|||').join(' - ')
        : '';

      for (let pIdx = 0; pIdx < chunks.length; pIdx += 1) {
        const chunk = chunks[pIdx];
        host.textContent = '';

        const wrapper = document.createElement('div');
        wrapper.style.width = '1122px';
        wrapper.style.padding = '20px 24px';
        wrapper.style.boxSizing = 'border-box';
        wrapper.style.background = '#ffffff';
        wrapper.style.color = '#03312f';

        // Header block (XSS-safe textContent)
        const title = document.createElement('div');
        title.textContent = institute.name;
        title.style.fontSize = '20px';
        title.style.fontWeight = '700';
        title.style.textAlign = 'center';
        title.style.color = '#03312f';
        wrapper.appendChild(title);

        const sub = document.createElement('div');
        const parts = [`Student Basic Info Report`, `Year: ${appliedFilter.year || 'All'}`];
        if (appliedFilter.dept) parts.push(`Department: ${appliedFilter.dept}`);
        if (comboLabel) parts.push(`Class: ${comboLabel}`);
        parts.push(`Total: ${filteredStudents.length}`);
        sub.textContent = parts.join('  •  ');
        sub.style.fontSize = '11px';
        sub.style.textAlign = 'center';
        sub.style.color = '#044642';
        sub.style.marginTop = '4px';
        sub.style.marginBottom = '12px';
        wrapper.appendChild(sub);

        // Data table
        const table = document.createElement('table');
        table.style.width = '100%';
        table.style.borderCollapse = 'collapse';
        table.style.fontSize = exportCols.length > 12 ? '9.5px' : '11px';

        const thead = document.createElement('thead');
        const htr = document.createElement('tr');
        htr.style.background = '#075a54';
        htr.style.color = '#ffffff';

        const hashTh = document.createElement('th');
        hashTh.textContent = '#';
        hashTh.style.border = '1px solid #075a54';
        hashTh.style.padding = '6px 5px';
        hashTh.style.textAlign = 'center';
        hashTh.style.fontWeight = '700';
        hashTh.style.width = '30px';
        htr.appendChild(hashTh);

        for (const col of exportCols) {
          const th = document.createElement('th');
          th.textContent = col.label;
          th.style.border = '1px solid #075a54';
          th.style.padding = '6px 6px';
          th.style.textAlign = 'left';
          th.style.fontWeight = '700';
          th.style.wordBreak = 'break-word';
          htr.appendChild(th);
        }
        thead.appendChild(htr);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        chunk.forEach((s, rIdx) => {
          const tr = document.createElement('tr');
          tr.style.background = rIdx % 2 === 1 ? '#eef8f5' : '#ffffff';

          const idxTd = document.createElement('td');
          idxTd.textContent = String(pIdx * rowsPerPdfPage + rIdx + 1);
          idxTd.style.border = '1px solid #c5ebe2';
          idxTd.style.padding = '5px 4px';
          idxTd.style.textAlign = 'center';
          tr.appendChild(idxTd);

          for (const col of exportCols) {
            const td = document.createElement('td');
            td.textContent = getFieldValue(s, col.key) || 'N/A';
            td.style.border = '1px solid #c5ebe2';
            td.style.padding = '5px 6px';
            td.style.color = '#044642';
            td.style.wordBreak = 'break-word';
            td.style.lineHeight = '1.35';
            tr.appendChild(td);
          }
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrapper.appendChild(table);

        // Footer
        const foot = document.createElement('div');
        foot.textContent = `Page ${pIdx + 1} of ${chunks.length}`;
        foot.style.marginTop = '10px';
        foot.style.textAlign = 'right';
        foot.style.fontSize = '10px';
        foot.style.color = '#075a54';
        wrapper.appendChild(foot);

        host.appendChild(wrapper);

        const canvas = await html2canvas(wrapper, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
        });
        const imgData = canvas.toDataURL('image/png');
        const availW = pageW - margin * 2;
        const availH = pageH - margin * 2;
        const ratio = Math.min(availW / canvas.width, availH / canvas.height);
        const renderW = canvas.width * ratio;
        const renderH = canvas.height * ratio;
        const offsetX = (pageW - renderW) / 2;

        if (pIdx > 0) pdf.addPage();
        pdf.addImage(imgData, 'PNG', offsetX, margin, renderW, renderH);
      }

      pdf.save(`basic-info-${appliedFilter.year || 'all'}.pdf`);
      setFeedback({
        type: 'success',
        text: `Downloaded PDF (${filteredStudents.length} student(s), ${chunks.length} page(s)).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to generate PDF file.',
      });
    } finally {
      host.remove();
      setGeneratingPdf(false);
    }
  };

  const processImportedRows = (fileName: string, parsed: string[][]) => {
    if (parsed.length < 2) {
      setFeedback({
        type: 'error',
        text: 'File must contain a header row and at least one student row.',
      });
      return;
    }
    const headers = parsed[0].map((h) =>
      String(h ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
    );
    const byCode = new Map<string, StudentRecord>();
    students.forEach((s) => byCode.set((s.studentCode || '').trim(), s));

    const colMap: Record<string, ColumnKey> = {
      studentid: 'studentCode',
      studentcode: 'studentCode',
      id: 'studentCode',
      stipendid: 'stipendId',
      registrationno: 'registrationNo',
      regno: 'registrationNo',
      studentname: 'name',
      name: 'name',
      session: 'session',
      studentnamebangla: 'nameBn',
      namebn: 'nameBn',
      classroll: 'roll',
      roll: 'roll',
      gender: 'gender',
      religion: 'religion',
      bloodgroup: 'bloodGroup',
      dateofbirth: 'dateOfBirth',
      dob: 'dateOfBirth',
      fathername: 'fatherName',
      fathersname: 'fatherName',
      fathernamebangla: 'fatherNameBn',
      mothername: 'motherName',
      mothersname: 'motherName',
      mothernamebangla: 'motherNameBn',
      guardianmobile: 'guardianPhone',
      mobile: 'guardianPhone',
      phone: 'guardianPhone',
      studenttype: 'studentType',
      residentialtype: 'residentialType',
    };

    const codeColIdx = headers.findIndex(
      (h) => h === 'studentid' || h === 'studentcode' || h === 'id'
    );
    if (codeColIdx < 0) {
      setFeedback({
        type: 'error',
        text: 'File must include a "Student ID" column to match students.',
      });
      return;
    }

    const staged: Array<{ id: string; patch: Partial<StudentRecord> }> = [];
    let skippedInvalid = 0;

    for (let i = 1; i < parsed.length; i += 1) {
      const row = parsed[i];
      if (!row || row.every((cell) => !String(cell ?? '').trim())) continue;
      const code = String(row[codeColIdx] ?? '').trim();
      const target = byCode.get(code);
      if (!target) {
        skippedInvalid += 1;
        continue;
      }
      const patch: Partial<StudentRecord> = {};
      headers.forEach((h, cIdx) => {
        const key = colMap[h];
        if (!key || key === 'studentCode') return;
        const rawVal = String(row[cIdx] ?? '').trim();
        if (!rawVal || rawVal.toUpperCase() === 'N/A') return;
        if (key === 'gender') {
          const g = normalizeGender(rawVal);
          if (g) patch.gender = g;
        } else if (key === 'religion') {
          const r = normalizeReligion(rawVal);
          if (r) patch.religion = r;
        } else if (key === 'guardianPhone') {
          const digits = sanitizePhoneInput(rawVal);
          if (isValidPhone11(digits)) patch.guardianPhone = digits;
        } else if (key === 'roll') {
          const digits = sanitizeDigitsOnly(rawVal);
          if (digits) patch.roll = digits;
        } else if (
          key === 'name' ||
          key === 'fatherName' ||
          key === 'motherName' ||
          key === 'nameBn' ||
          key === 'fatherNameBn' ||
          key === 'motherNameBn'
        ) {
          const cleanName = sanitizeNameOnly(rawVal).trim();
          if (cleanName) {
            (patch as Record<string, string>)[key] = cleanName;
          }
        } else {
          (patch as Record<string, string>)[key] = rawVal;
        }
      });
      if (patch.name && !patch.nameBn) patch.nameBn = transliterateEnToBn(patch.name);
      if (patch.fatherName && !patch.fatherNameBn) {
        patch.fatherNameBn = transliterateEnToBn(patch.fatherName);
      }
      if (patch.motherName && !patch.motherNameBn) {
        patch.motherNameBn = transliterateEnToBn(patch.motherName);
      }
      if (patch.fatherName || patch.motherName) {
        patch.guardianName = patch.fatherName || patch.motherName || target.guardianName;
      }
      if (Object.keys(patch).length > 0) {
        staged.push({ id: target.id, patch });
      }
    }

    if (staged.length === 0) {
      setFeedback({
        type: 'error',
        text: 'No matching students found in file. Check that Student ID values match existing students.',
      });
      setStagedCsvFileName('');
      setStagedCsvUpdates([]);
      return;
    }
    setStagedCsvFileName(fileName);
    setStagedCsvUpdates(staged);
    setFeedback({
      type: 'success',
      text:
        skippedInvalid > 0
          ? `Staged ${staged.length} student update(s) from "${fileName}" (${skippedInvalid} unmatched row(s) skipped). Click "Upload Excel" to save.`
          : `Staged ${staged.length} student update(s) from "${fileName}". Click "Upload Excel" to save.`,
    });
  };

  const handleAddExcelFile = (file: File) => {
    const ext = file.name.toLowerCase().split('.').pop() || '';
    const isWorkbook = ext === 'xlsx' || ext === 'xls';
    const reader = new FileReader();
    reader.onerror = () => {
      setFeedback({ type: 'error', text: 'Failed to read selected Excel/CSV file.' });
    };
    reader.onload = () => {
      try {
        if (isWorkbook) {
          const data = new Uint8Array(reader.result as ArrayBuffer);
          const wb = XLSX.read(data, { type: 'array' });
          const firstSheet = wb.SheetNames[0];
          if (!firstSheet) {
            setFeedback({ type: 'error', text: 'Excel workbook contains no sheets.' });
            return;
          }
          const ws = wb.Sheets[firstSheet];
          const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
            header: 1,
            raw: false,
            defval: '',
          });
          const parsed = aoa.map((r) =>
            (Array.isArray(r) ? r : []).map((cell) => String(cell ?? '').trim())
          );
          processImportedRows(file.name, parsed);
        } else {
          const parsed = parseCsvLines(String(reader.result || ''));
          processImportedRows(file.name, parsed);
        }
      } catch {
        setFeedback({
          type: 'error',
          text: 'Could not read Excel/CSV file. Please verify the file is valid and not password-protected.',
        });
      }
    };
    if (isWorkbook) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file, 'utf-8');
    }
  };

  const handleUploadExcel = async () => {
    if (!canEdit || !stagedCsvUpdates.length || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await bulkUpdateStudents(
        institute,
        currentUid,
        stagedCsvUpdates
      );
      onStudentsUpdated(allStudents, nextStats);
      const count = stagedCsvUpdates.length;
      setStagedCsvFileName('');
      setStagedCsvUpdates([]);
      setFeedback({
        type: 'success',
        text: `Successfully uploaded and saved ${count} student record(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to upload Excel updates.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Pagination page numbers array (compact window like the HTML)
  const pageNumbers = useMemo(() => {
    const nums: number[] = [];
    const maxButtons = 5;
    let start = Math.max(1, safePage - 2);
    const end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    for (let p = start; p <= end; p += 1) nums.push(p);
    return nums;
  }, [safePage, totalPages]);

  return (
    <div className="relative bg-[#eef8f5] min-h-[calc(100vh-140px)] rounded-[12px] px-[12px] pt-[8px] pb-[48px] print:bg-white print:p-0">
      {/* Hidden Excel / CSV Input */}
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls,.csv,.txt"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleAddExcelFile(file);
          e.target.value = '';
        }}
      />

      {/* Top-Right Floating Red Video Guide Button */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.92 }}
        whileHover={{ scale: 1.05 }}
        onClick={() => setShowGuide((prev) => !prev)}
        aria-label="Video guide"
        className="print:hidden absolute top-[16px] right-[16px] z-30 w-[36px] h-[36px] rounded-[18px] bg-[#ff0000] shadow-[0_3px_6px_rgba(0,0,0,0.25)] flex items-center justify-center cursor-pointer"
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none">
          <path
            d="M15 10L19.553 7.724A1 1 0 0 1 21 8.618V15.382A1 1 0 0 1 19.553 16.276L15 14V10Z"
            stroke="#FFFFFF"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="3"
            y="6"
            width="12"
            height="12"
            rx="2"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
        </svg>
      </motion.button>

      {/* Dismissible In-Page Guide Popover */}
      <AnimatePresence>
        {showGuide && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="print:hidden absolute top-[58px] right-[16px] z-40 w-[290px] max-w-[calc(100vw-48px)] bg-white border border-[#b9ddd5] rounded-[12px] shadow-[0_12px_32px_rgba(3,49,47,0.18)] p-4"
          >
            <div className="flex items-start justify-between gap-2 mb-2">
              <h4 className="text-[13.5px] font-bold text-[#03312f]">Basic Info Quick Guide</h4>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="text-[#075a54] hover:bg-[#e5f8f4] rounded-md p-0.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="space-y-1.5 text-[12px] text-[#044642] leading-relaxed list-disc pl-4">
              <li>Select Academic Year, Department & Class-Shift-Section, then click <strong>Search</strong>.</li>
              <li>Use <strong>Select Columns to Display</strong> to customize visible fields.</li>
              <li>Check one or more rows to edit fields inline, then click <strong>Update Selected</strong>.</li>
              <li>Drag & drop or click any <strong>Profile Photo</strong> cell to upload a photo.</li>
            </ul>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Feedback Toast */}
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.2 }}
            className={`print:hidden mb-3 rounded-[10px] border px-4 py-2.5 text-[13px] font-medium flex items-center justify-between gap-3 shadow-sm ${
              feedback.type === 'success'
                ? 'bg-[#e5f8f4] border-[#5dcbbb] text-[#03312f]'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span className="flex items-center gap-2">
              {feedback.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#0f8f7f] shrink-0" />}
              {feedback.text}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CARD 1: Filter Card with Floating Gradient Badge */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: 'easeOut' }}
        className="print:hidden bg-white border border-[#b9ddd5] rounded-[12px] p-5 sm:p-[28px]"
      >
        <div className="relative mt-[19.5px]">
          {/* Floating Badge */}
          <div
            className="absolute -top-[19.5px] left-[17px] z-10 max-w-[90%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center overflow-hidden shadow-[0_2px_6px_rgba(3,49,47,0.18)]"
            style={{ background: 'linear-gradient(to right, #03312f, #0f8f7f)' }}
          >
            <span className="text-white text-[14px] font-semibold leading-none whitespace-nowrap">
              Basic Info
            </span>
          </div>

          {/* Inner Bordered Filter Box */}
          <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[28px] px-[16px] pb-[10px]">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect
                  label="Academic Year"
                  value={fYear}
                  placeholder="Academic Year"
                  options={yearOptions}
                  clearable={true}
                  onChange={(val) => setFYear(val)}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Select department"
                  value={fDept}
                  placeholder="Department"
                  options={deptOptions}
                  clearable={true}
                  onChange={(val) => {
                    setFDept(val);
                    setFComboKey('');
                  }}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Class-Shift-Section"
                  value={fComboKey}
                  placeholder="Class-Shift-Section"
                  options={comboOptions}
                  clearable={true}
                  onChange={(val) => setFComboKey(val)}
                />
              </div>

              <div className="mt-0 md:mt-[27px] mb-[14px]">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={handleSearchClick}
                  className="w-full md:w-auto min-h-[45px] px-[18px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[14px] font-semibold cursor-pointer shadow-[0_2px_6px_rgba(7,90,84,0.22)] hover:brightness-105 transition"
                  style={{ background: 'linear-gradient(135deg, #0f8f7f, #075a54)' }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <circle cx="11" cy="11" r="7" stroke="#FFFFFF" strokeWidth="2.1" />
                    <path
                      d="M20 20L16.35 16.35"
                      stroke="#FFFFFF"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span>Search</span>
                </motion.button>
              </div>
            </div>
          </div>
        </div>
      </motion.div>

      {/* CARD 2: Main Content Card */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.05, ease: 'easeOut' }}
        className="print:hidden mt-[28px] bg-white border border-[#b9ddd5] rounded-[12px] p-4 sm:p-[28px]"
      >
        {/* 4 Action Buttons Grid */}
        <div className="flex flex-wrap items-center gap-[8px] mb-5">
          <motion.button
            type="button"
            whileTap={filteredStudents.length ? { scale: 0.97 } : undefined}
            disabled={!filteredStudents.length}
            onClick={handleExportExcel}
            className={`flex-[1_1_46%] min-h-[43px] rounded-[8px] px-[14px] py-[7px] flex items-center justify-center gap-[8px] text-white text-[14px] font-semibold transition ${
              !filteredStudents.length ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:brightness-105'
            }`}
            style={{ background: 'linear-gradient(135deg, #0f8f7f, #075a54)' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path
                d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
                stroke="white"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M14 2V8H20"
                stroke="white"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M8 13H16M8 17H16M12 10V20"
                stroke="white"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Export Excel</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={filteredStudents.length && !generatingPdf ? { scale: 0.97 } : undefined}
            disabled={!filteredStudents.length || generatingPdf}
            onClick={() => void handleDownloadPdf()}
            className={`flex-[1_1_46%] min-h-[43px] rounded-[8px] px-[14px] py-[7px] flex items-center justify-center gap-[8px] text-white text-[14px] font-semibold transition ${
              !filteredStudents.length || generatingPdf
                ? 'opacity-60 cursor-not-allowed'
                : 'cursor-pointer hover:brightness-105'
            }`}
            style={{ background: 'linear-gradient(135deg, #1889a7, #0e687f)' }}
          >
            {generatingPdf ? (
              <span className="w-[15px] h-[15px] border-2 border-white/40 border-t-white rounded-full animate-spin" />
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path
                  d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M14 2V8H20"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M8 14H16M8 18H13"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            <span>{generatingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={canEdit ? { scale: 0.97 } : undefined}
            disabled={!canEdit}
            onClick={() => excelInputRef.current?.click()}
            className={`flex-[1_1_46%] min-h-[43px] rounded-[8px] px-[14px] py-[7px] flex items-center justify-center gap-[8px] text-white text-[14px] font-semibold transition ${
              !canEdit ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:brightness-105'
            }`}
            style={{ background: 'linear-gradient(135deg, #1889a7, #0e687f)' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 5V19M5 12H19"
                stroke="white"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="truncate">
              {stagedCsvFileName ? `Add Excel File (${stagedCsvUpdates.length})` : 'Add Excel File'}
            </span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={canEdit && stagedCsvUpdates.length && !saving ? { scale: 0.97 } : undefined}
            disabled={!canEdit || !stagedCsvUpdates.length || saving}
            onClick={handleUploadExcel}
            className={`flex-[1_1_46%] min-h-[43px] rounded-[8px] px-[14px] py-[7px] flex items-center justify-center gap-[8px] text-white text-[14px] font-semibold transition ${
              !canEdit || !stagedCsvUpdates.length || saving
                ? 'opacity-60 cursor-not-allowed'
                : 'cursor-pointer hover:brightness-105'
            }`}
            style={{ background: 'linear-gradient(135deg, #0f8f7f, #075a54)' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path
                d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242M12 12V21M12 12L8.5 15.5M12 12L15.5 15.5"
                stroke="white"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>{saving && stagedCsvUpdates.length ? 'Uploading...' : 'Upload Excel'}</span>
          </motion.button>
        </div>

        {/* Select Columns to Display (Compact & Drag-to-Reorder) */}
        <div className="mb-3.5 rounded-xl border border-[#c5ebe2] bg-[#f4fbf9]/90 px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="w-1 h-4 rounded-full bg-[#0f8f7f] shrink-0" />
              <span className="font-extrabold text-[#03312f] text-xs sm:text-[13px] leading-tight">
                Select Columns to Display
              </span>
              <span className="text-[10.5px] font-semibold text-[#075a54] bg-[#dcf5ee] border border-[#b4e6db] px-2 py-0.5 rounded-full whitespace-nowrap">
                {visibleKeys.length} / {COLUMNS.length}
              </span>
              <span className="text-[10px] text-[#3a6360] hidden sm:inline">
                • ড্র্যাগ করে আগে-পরে সাজান
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {isCustomColumnOrder && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => saveColumnOrder(DEFAULT_COLUMN_ORDER)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#c5ebe2] bg-white text-[#044642] text-[10.5px] font-bold cursor-pointer hover:bg-[#e7f6f2] transition"
                  title="Reset column order"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </motion.button>
              )}
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => {
                  const all = [...columnOrder];
                  setVisibleKeys(all);
                  if (selectedIds.size > 0) {
                    applyBanglaAutoFillToIds(selectedIds, all);
                  }
                }}
                className="px-2.5 py-1 rounded-md border border-[#bdece3] bg-[#e5f8f4] text-[#075a54] text-[10.5px] font-bold cursor-pointer hover:bg-[#d6f3ed] transition"
              >
                Select All
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => setVisibleKeys([])}
                className="px-2.5 py-1 rounded-md border border-[#c5ebe2] bg-white text-[#044642] text-[10.5px] font-bold cursor-pointer hover:bg-[#e7f6f2] transition"
              >
                Clear All
              </motion.button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {orderedColumns.map((col) => {
              const active = visibleKeys.includes(col.key);
              const isDragged = dragColKey === col.key;
              const isDropTarget = dragOverColKey === col.key && dragColKey !== col.key;
              return (
                <button
                  key={col.key}
                  type="button"
                  role="checkbox"
                  aria-checked={active}
                  draggable
                  onDragStart={(e) => handleColDragStart(e, col.key)}
                  onDragOver={(e) => handleColDragOver(e, col.key)}
                  onDragLeave={() => {
                    if (dragOverColKey === col.key) setDragOverColKey(null);
                  }}
                  onDrop={(e) => handleColDrop(e, col.key)}
                  onDragEnd={handleColDragEnd}
                  onClick={() => toggleColumn(col.key)}
                  title="ক্লিক করে চালু/বন্ধ করুন · ড্র্যাগ করে অবস্থান পরিবর্তন করুন"
                  className={`inline-flex items-center gap-1 pl-1.5 pr-2.5 py-1 rounded-lg border text-[11.5px] font-medium transition-all cursor-grab active:cursor-grabbing select-none ${
                    isDragged
                      ? 'opacity-45 scale-95 border-[#0f8f7f] bg-[#d8f3ec]'
                      : isDropTarget
                      ? 'ring-2 ring-[#0f8f7f] border-[#0f8f7f] bg-[#d8f3ec] scale-[1.03]'
                      : active
                      ? 'bg-[#e3f7f2] border-[#5dcbbb] text-[#03312f]'
                      : 'bg-white border-[#d6ede7] text-[#3a6360] hover:border-[#8fd4c6] hover:text-[#03312f]'
                  }`}
                >
                  <GripVertical className="w-3 h-3 text-[#6ea19a] shrink-0" />
                  <span
                    className={`w-[14px] h-[14px] rounded-[4px] shrink-0 flex items-center justify-center border transition-colors ${
                      active
                        ? 'bg-[#10b981] border-[#10b981]'
                        : 'border-[#b9ddd5] bg-white'
                    }`}
                  >
                    {active && (
                      <svg width="9" height="9" viewBox="0 0 12 12" fill="none">
                        <path
                          d="M2.2 6.2L4.8 8.8L9.8 3.4"
                          stroke="#ffffff"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                  </span>
                  <span className="whitespace-nowrap leading-none">{col.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Data Table Card */}
        <div className="bg-white border border-[#98d9cc]/90 rounded-[16px] overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
          {/* Toolbar Header */}
          <div className="px-4 py-3 border-b border-[#c5ebe2] bg-white flex flex-col md:flex-row items-stretch md:items-center gap-[8px]">
            <div className="flex-1 h-[46px] rounded-[8px] px-[10.5px] border border-[#b9ddd5] focus-within:border-[#5dcbbb] focus-within:ring-2 focus-within:ring-[#5dcbbb]/20 bg-white flex items-center gap-2 transition">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <circle cx="11" cy="11" r="7" stroke="#0f8f7f" strokeWidth="2" />
                <path
                  d="M20 20L16.35 16.35"
                  stroke="#0f8f7f"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search..."
                className="w-full h-full bg-transparent text-[14px] text-[#12343a] placeholder:text-[#86aaa6] outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPage(1);
                  }}
                  className="text-[#86aaa6] hover:text-[#075a54] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <motion.button
              type="button"
              whileTap={canEdit && selectedIds.size > 0 && !saving ? { scale: 0.97 } : undefined}
              disabled={!canEdit || selectedIds.size === 0 || saving}
              onClick={handleUpdateSelected}
              className={`min-h-[46px] px-5 py-2 rounded-[10px] bg-[#0f8f7f] text-white text-[13.5px] font-semibold tracking-wide flex items-center justify-center gap-[8px] transition shrink-0 ${
                !canEdit || selectedIds.size === 0 || saving
                  ? 'opacity-55 cursor-not-allowed'
                  : 'cursor-pointer hover:bg-[#0b7369]'
              }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path
                  d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"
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
              <span>
                {saving
                  ? 'Updating...'
                  : selectedDirtyCount > 0
                  ? `Update Selected (${selectedDirtyCount})`
                  : 'Update Selected'}
              </span>
            </motion.button>
          </div>

          {/* Missing-Data Quick Filter Chips & 1-Click Auto-Fill Bangla Names */}
          {hasValidFilter && (
            <div className="px-4 py-2 border-b border-[#c5ebe2] bg-[#f4fbf9]/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `সব (${missingCounts.all})` },
                    { id: 'no-photo', label: `ছবি নেই (${missingCounts.noPhoto})` },
                    { id: 'no-bn', label: `বাংলা নাম নেই (${missingCounts.noBn})` },
                    { id: 'no-phone', label: `মোবাইল নেই (${missingCounts.noPhone})` },
                    { id: 'no-dob', label: `জন্মতারিখ নেই (${missingCounts.noDob})` },
                  ] as const
                ).map((chip) => {
                  const active = missingFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => {
                        setMissingFilter(chip.id);
                        setPage(1);
                      }}
                      className={`px-2.5 py-1 rounded-full font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#075a54] text-white border-[#075a54]'
                          : 'bg-white text-[#12343a] border-[#b9ddd5] hover:bg-[#eef8f5]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                {Object.keys(drafts).length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDrafts({})}
                    className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-semibold hover:bg-amber-100 cursor-pointer"
                  >
                    পরিবর্তিত: {Object.keys(drafts).length} (বাতিল)
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleAutoFillBanglaNames}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#eef8f5] border border-[#0f8f7f]/40 text-[#075a54] font-semibold hover:bg-[#ddf0eb] cursor-pointer"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    <span>সব বাংলা নাম তৈরি</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Scrollable Data Table */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse min-w-max">
              <thead>
                <tr style={{ background: 'linear-gradient(135deg, #075a54, #03312f)' }}>
                  <th className="w-[50px] min-w-[50px] px-[12px] py-[12px] text-center border-r border-white/10">
                    <div className="flex items-center justify-center">
                      <GreenCheckbox
                        checked={allOnPageSelected}
                        size="md"
                        onDark={true}
                        onChange={toggleSelectAllOnPage}
                      />
                    </div>
                  </th>
                  <th className="w-[82px] min-w-[82px] px-2 py-2.5 text-center text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8] border-r border-white/10">
                    Photo
                  </th>
                  {visibleColumns.map((col) => (
                    <th
                      key={col.key}
                      style={{ minWidth: col.minWidth }}
                      className="px-[16px] py-[12px] text-left text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10 whitespace-nowrap"
                    >
                      {col.label}
                    </th>
                  ))}
                  <th className="w-[60px] min-w-[60px] px-[12px] py-[12px]" />
                </tr>
              </thead>
              <tbody>
                {pageStudents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={visibleColumns.length + 3}
                      className="px-6 py-12 text-center text-[13.5px] text-[#044642]"
                    >
                      {!hasValidFilter
                        ? 'শিক্ষার্থীদের তালিকা দেখতে উপরে Class-Shift-Section সিলেক্ট করে Search বাটনে ক্লিক করুন।'
                        : 'No students found for the selected filter.'}
                    </td>
                  </tr>
                ) : (
                  pageStudents.map((student, idx) => {
                    const isSelected = selectedIds.has(student.id);
                    const isEven = idx % 2 === 1;
                    const isDragging = dragPhotoId === student.id;
                    const isUploading = uploadingPhotoId === student.id;
                    return (
                      <tr
                        key={student.id}
                        className={`border-b border-[#c5ebe2] last:border-b-0 transition-colors ${
                          isSelected
                            ? 'bg-[#d8f3ec]'
                            : isEven
                            ? 'bg-[#e1f5f0]/60 hover:bg-[#e5f8f4]/40'
                            : 'bg-white hover:bg-[#e5f8f4]/40'
                        }`}
                      >
                        {/* Checkbox Cell */}
                        <td className="w-[50px] min-w-[50px] px-[12px] py-[12px] text-center border-r border-[#c5ebe2] align-middle">
                          <div className="flex items-center justify-center">
                            <GreenCheckbox
                              checked={isSelected}
                              size="md"
                              onChange={(checked) => toggleSelectRow(student.id, checked)}
                            />
                          </div>
                        </td>

                        {/* Profile Photo Cell (Compact) */}
                        <td className="w-[82px] min-w-[82px] px-2 py-1.5 border-r border-[#c5ebe2] align-middle">
                          <div className="flex flex-col items-center justify-center">
                            <input
                              ref={(el) => {
                                photoInputRefs.current[student.id] = el;
                              }}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void handlePhotoUpload(student.id, file);
                                e.target.value = '';
                              }}
                            />
                            <div
                              onClick={() => {
                                if (canEdit && !isUploading) {
                                  photoInputRefs.current[student.id]?.click();
                                }
                              }}
                              onDragOver={(e) => {
                                if (!canEdit) return;
                                e.preventDefault();
                                setDragPhotoId(student.id);
                              }}
                              onDragLeave={() => setDragPhotoId(null)}
                              onDrop={(e) => {
                                if (!canEdit) return;
                                e.preventDefault();
                                const file = e.dataTransfer.files?.[0];
                                if (file) void handlePhotoUpload(student.id, file);
                                else setDragPhotoId(null);
                              }}
                              title={canEdit ? 'Drag & drop or click to upload photo' : student.name}
                              className={`relative w-[44px] h-[48px] rounded-[7px] border flex items-center justify-center bg-[#f3faf8] transition group ${
                                isDragging
                                  ? 'border-[#4f46e5] ring-2 ring-[#4f46e5]/30 scale-105'
                                  : 'border-[#c5ebe2] hover:border-[#0f8f7f]'
                              } ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}
                            >
                              {student.photoUrl ? (
                                <img
                                  src={student.photoUrl}
                                  alt={student.name}
                                  className="w-full h-full object-cover rounded-[6px]"
                                />
                              ) : (
                                <svg
                                  width="24"
                                  height="24"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  className="text-[#8ab5ae]"
                                >
                                  <circle
                                    cx="12"
                                    cy="8"
                                    r="4"
                                    stroke="currentColor"
                                    strokeWidth="1.7"
                                  />
                                  <path
                                    d="M4.5 20C5.3 16.4 8.3 14 12 14C15.7 14 18.7 16.4 19.5 20"
                                    stroke="currentColor"
                                    strokeWidth="1.7"
                                    strokeLinecap="round"
                                  />
                                </svg>
                              )}

                              {canEdit && (
                                <div
                                  className="absolute -bottom-1 -right-1 w-[19px] h-[19px] bg-[#4f46e5] rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.25)] border border-white flex items-center justify-center group-hover:scale-110 transition-transform"
                                  title="Upload photo"
                                >
                                  {isUploading ? (
                                    <span className="w-[9px] h-[9px] border-[1.5px] border-white/40 border-t-white rounded-full animate-spin" />
                                  ) : (
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none">
                                      <path
                                        d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"
                                        stroke="#ffffff"
                                        strokeWidth="2.2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                      />
                                      <circle
                                        cx="12"
                                        cy="13"
                                        r="4"
                                        stroke="#ffffff"
                                        strokeWidth="2.2"
                                      />
                                    </svg>
                                  )}
                                </div>
                              )}
                            </div>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isUploading) photoInputRefs.current[student.id]?.click();
                                }}
                                title="Drag & drop or click to upload photo"
                                className="mt-1 text-[9px] font-semibold text-[#0f8f7f] hover:text-[#075a54] leading-none whitespace-nowrap cursor-pointer"
                              >
                                {isUploading ? 'Uploading' : 'Upload'}
                              </button>
                            )}
                          </div>
                        </td>

                        {/* Dynamic Visible Columns */}
                        {visibleColumns.map((col) => {
                          const val = getFieldValue(student, col.key);
                          if (isSelected && canEdit) {
                            return (
                              <td
                                key={col.key}
                                style={{ minWidth: col.minWidth }}
                                className="px-[12px] py-[10px] border-r border-[#c5ebe2] align-middle"
                              >
                                {col.inputType === 'select' ? (
                                  <select
                                    value={val}
                                    onChange={(e) =>
                                      updateDraftField(student.id, col.key, e.target.value)
                                    }
                                    className="w-full h-[36px] rounded-[7px] border border-[#98d9cc] bg-white px-2 text-[13px] text-[#12343a] outline-none focus:border-[#0f8f7f] focus:ring-2 focus:ring-[#5dcbbb]/25"
                                  >
                                    {(col.options || []).map((opt) => (
                                      <option key={opt || '__empty'} value={opt}>
                                        {opt || 'N/A'}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    type={col.inputType === 'date' ? 'date' : 'text'}
                                    maxLength={
                                      col.key === 'studentCode'
                                        ? 6
                                        : col.key === 'guardianPhone'
                                        ? 11
                                        : undefined
                                    }
                                    inputMode={
                                      col.key === 'studentCode' ||
                                      col.key === 'guardianPhone' ||
                                      col.key === 'roll'
                                        ? 'numeric'
                                        : undefined
                                    }
                                    value={val}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      const nextVal =
                                        col.key === 'studentCode'
                                          ? sanitizeDigitsOnly(raw, 6)
                                          : col.key === 'guardianPhone'
                                          ? sanitizePhoneInput(raw)
                                          : col.key === 'roll'
                                          ? sanitizeDigitsOnly(raw)
                                          : col.key === 'name' ||
                                            col.key === 'fatherName' ||
                                            col.key === 'motherName' ||
                                            col.key === 'nameBn' ||
                                            col.key === 'fatherNameBn' ||
                                            col.key === 'motherNameBn'
                                          ? sanitizeNameOnly(raw)
                                          : raw;
                                      updateDraftField(student.id, col.key, nextVal);
                                    }}
                                    placeholder={col.label}
                                    className="w-full h-[36px] rounded-[7px] border border-[#98d9cc] bg-white px-2.5 text-[13px] text-[#12343a] outline-none focus:border-[#0f8f7f] focus:ring-2 focus:ring-[#5dcbbb]/25"
                                  />
                                )}
                              </td>
                            );
                          }

                          return (
                            <td
                              key={col.key}
                              style={{ minWidth: col.minWidth }}
                              onClick={() => {
                                if (canEdit) toggleSelectRow(student.id, true);
                              }}
                              className={`px-[16px] py-[12px] text-[14px] text-[#044642] border-r border-[#c5ebe2] align-middle ${
                                canEdit ? 'cursor-pointer' : ''
                              }`}
                            >
                              <div className="min-h-[40px] flex items-center">
                                <span className="line-clamp-2 break-words">
                                  {val || 'N/A'}
                                </span>
                              </div>
                            </td>
                          );
                        })}

                        {/* Trailing Spacer Column */}
                        <td className="w-[60px] min-w-[60px] px-[12px] py-[12px]" />
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="bg-[#eef8f5] border-t border-[#98d9cc] px-4 py-3">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#0f8f7f]">Rows</span>
                <div className="w-[100px] sm:w-[120px]">
                  <TealSelect
                    value={String(rowsPerPage)}
                    placeholder="15"
                    options={ROWS_OPTIONS}
                    clearable={false}
                    compact={true}
                    onChange={(val) => {
                      setRowsPerPage(Number(val) || 15);
                      setPage(1);
                    }}
                  />
                </div>
              </div>
              <div className="text-xs font-semibold text-[#0f8f7f]">
                {totalCount === 0 ? '0-0 of 0' : `${startIdx + 1}-${endIdx} of ${totalCount}`}
              </div>
            </div>

            <div className="flex items-center justify-center gap-[6px]">
              <motion.button
                type="button"
                whileTap={safePage > 1 ? { scale: 0.92 } : undefined}
                disabled={safePage <= 1}
                onClick={() => setPage(1)}
                aria-label="First page"
                className={`h-9 min-w-[36px] px-1.5 rounded-xl border border-[#98d9cc] bg-white text-[#0b7369] text-[15px] font-medium flex items-center justify-center transition ${
                  safePage <= 1 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer hover:bg-[#e5f8f4]'
                }`}
              >
                «
              </motion.button>
              <motion.button
                type="button"
                whileTap={safePage > 1 ? { scale: 0.92 } : undefined}
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className={`h-9 min-w-[36px] px-1.5 rounded-xl border border-[#98d9cc] bg-white text-[#0b7369] text-[16px] font-medium flex items-center justify-center transition ${
                  safePage <= 1 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer hover:bg-[#e5f8f4]'
                }`}
              >
                ‹
              </motion.button>

              {pageNumbers.map((num) => {
                const isActive = num === safePage;
                return (
                  <motion.button
                    key={num}
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={() => setPage(num)}
                    className={`h-9 min-w-[36px] px-1.5 rounded-xl border text-[13px] flex items-center justify-center transition cursor-pointer ${
                      isActive
                        ? 'bg-[#0f8f7f] border-[#0f8f7f] text-[#f0fbf8] font-bold shadow-[0_3px_6px_rgba(15,143,127,0.3)]'
                        : 'bg-white border-[#98d9cc] text-[#0b7369] font-medium hover:bg-[#e5f8f4]'
                    }`}
                  >
                    {num}
                  </motion.button>
                );
              })}

              <motion.button
                type="button"
                whileTap={safePage < totalPages ? { scale: 0.92 } : undefined}
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className={`h-9 min-w-[36px] px-1.5 rounded-xl border border-[#98d9cc] bg-white text-[#0b7369] text-[16px] font-medium flex items-center justify-center transition ${
                  safePage >= totalPages
                    ? 'opacity-30 cursor-not-allowed'
                    : 'cursor-pointer hover:bg-[#e5f8f4]'
                }`}
              >
                ›
              </motion.button>
              <motion.button
                type="button"
                whileTap={safePage < totalPages ? { scale: 0.92 } : undefined}
                disabled={safePage >= totalPages}
                onClick={() => setPage(totalPages)}
                aria-label="Last page"
                className={`h-9 min-w-[36px] px-1.5 rounded-xl border border-[#98d9cc] bg-white text-[#0b7369] text-[15px] font-medium flex items-center justify-center transition ${
                  safePage >= totalPages
                    ? 'opacity-30 cursor-not-allowed'
                    : 'cursor-pointer hover:bg-[#e5f8f4]'
                }`}
              >
                »
              </motion.button>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
