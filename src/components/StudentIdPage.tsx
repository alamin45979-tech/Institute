import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import { sanitizeDigitsOnly, transliterateEnToBn } from '../lib/inputValidation';
import { bulkUpdateStudents, isValidSixDigitStudentCode } from '../services/studentService';
import { loadSharedUpdateFilter, saveSharedUpdateFilter } from '../lib/studentUpdateShared';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  InstituteStats,
  StudentRecord,
} from '../types/portal';

interface StudentIdPageProps {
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

interface PlacementCombo {
  key: string;
  label: string;
  className: string;
  shift: string;
  section: string;
}

type ColumnKey =
  | 'studentCode'
  | 'name'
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
  defaultVisible: boolean;
  minWidthClass: string;
  flexGrow?: boolean;
}

const COLUMNS: ColumnDef[] = [
  { key: 'studentCode', label: 'Student ID', defaultVisible: true, minWidthClass: 'min-w-[150px]', flexGrow: true },
  { key: 'name', label: 'Student Name', defaultVisible: true, minWidthClass: 'min-w-[200px]', flexGrow: true },
  { key: 'nameBn', label: 'Student Name (Bangla)', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true },
  { key: 'roll', label: 'Class Roll', defaultVisible: true, minWidthClass: 'w-[96px] min-w-[96px]' },
  { key: 'gender', label: 'Gender', defaultVisible: true, minWidthClass: 'w-[100px] min-w-[100px]' },
  { key: 'religion', label: 'Religion', defaultVisible: true, minWidthClass: 'w-[110px] min-w-[110px]' },
  { key: 'bloodGroup', label: 'Blood Group', defaultVisible: false, minWidthClass: 'w-[110px] min-w-[110px]' },
  { key: 'dateOfBirth', label: 'Date of Birth', defaultVisible: false, minWidthClass: 'w-[125px] min-w-[125px]' },
  { key: 'fatherName', label: 'Father Name', defaultVisible: true, minWidthClass: 'min-w-[170px]', flexGrow: true },
  { key: 'fatherNameBn', label: 'Father Name (Bangla)', defaultVisible: false, minWidthClass: 'min-w-[170px]', flexGrow: true },
  { key: 'motherName', label: 'Mother Name', defaultVisible: true, minWidthClass: 'min-w-[170px]', flexGrow: true },
  { key: 'motherNameBn', label: 'Mother Name (Bangla)', defaultVisible: false, minWidthClass: 'min-w-[170px]', flexGrow: true },
  { key: 'guardianPhone', label: 'Guardian Mobile', defaultVisible: true, minWidthClass: 'w-[138px] min-w-[138px]' },
  { key: 'studentType', label: 'Student Type', defaultVisible: false, minWidthClass: 'w-[125px] min-w-[125px]' },
  { key: 'residentialType', label: 'Residential Type', defaultVisible: false, minWidthClass: 'w-[135px] min-w-[135px]' },
];

const DEFAULT_VISIBLE_KEYS: ColumnKey[] = COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key);

const ROWS_OPTIONS: SelectOption[] = [
  { value: '10', label: '10' },
  { value: '15', label: '15' },
  { value: '25', label: '25' },
  { value: '50', label: '50' },
  { value: '100', label: '100' },
];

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

function getStudentDisplayValue(s: StudentRecord, key: ColumnKey): string {
  switch (key) {
    case 'studentCode':
      return s.studentCode || '';
    case 'name':
      return s.name || '';
    case 'nameBn':
      return s.nameBn || (s.name ? transliterateEnToBn(s.name) : '');
    case 'roll':
      return s.roll || '';
    case 'gender':
      return s.gender || '';
    case 'religion':
      return s.religion || '';
    case 'bloodGroup':
      return s.bloodGroup || '';
    case 'dateOfBirth':
      return s.dateOfBirth || '';
    case 'fatherName':
      return s.fatherName || '';
    case 'fatherNameBn':
      return s.fatherNameBn || (s.fatherName ? transliterateEnToBn(s.fatherName) : '');
    case 'motherName':
      return s.motherName || '';
    case 'motherNameBn':
      return s.motherNameBn || (s.motherName ? transliterateEnToBn(s.motherName) : '');
    case 'guardianPhone':
      return s.guardianPhone || '';
    case 'studentType':
      return s.studentType || '';
    case 'residentialType':
      return s.residentialType || '';
    default:
      return '';
  }
}

interface TealSelectProps {
  label?: string;
  value: string;
  placeholder: string;
  options: SelectOption[];
  disabled?: boolean;
  clearable?: boolean;
  openUpward?: boolean;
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
  openUpward = false,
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
        <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px] truncate">
          {label}
        </div>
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
            initial={{ opacity: 0, y: openUpward ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: openUpward ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className={`absolute left-0 right-0 z-50 bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_28px_rgba(3,49,47,0.14)] max-h-[240px] overflow-y-auto py-1 ${
              openUpward ? 'bottom-[calc(100%+4px)]' : 'top-[calc(100%+4px)]'
            }`}
          >
            {options.length === 0 ? (
              <div className="px-3.5 py-2.5 text-[13px] text-[#86aaa6]">
                No options available
              </div>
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

interface CheckBoxProps {
  checked: boolean;
  onDark?: boolean;
  size?: 'sm' | 'md';
  ariaLabel?: string;
  onChange: (checked: boolean) => void;
}

const CheckBox: React.FC<CheckBoxProps> = ({
  checked,
  onDark = false,
  size = 'md',
  ariaLabel,
  onChange,
}) => {
  const dim = size === 'sm' ? 'w-[17px] h-[17px]' : 'w-[18px] h-[18px]';
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="flex items-center justify-center cursor-pointer select-none focus:outline-none shrink-0"
    >
      <span
        className={`${dim} rounded-[5px] border-[1.5px] flex items-center justify-center transition-colors ${
          checked
            ? 'bg-[#10b981] border-[#10b981]'
            : onDark
            ? 'bg-white border-[#b9ddd5]'
            : 'bg-transparent border-[#b9ddd5] hover:border-[#0f8f7f]'
        }`}
      >
        {checked && (
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
            <path
              d="M2.2 6.2L4.8 8.8L9.8 3.4"
              stroke="#ffffff"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
    </button>
  );
};

const PlaceholderAvatar: React.FC = () => (
  <div className="w-[70px] h-[80px] rounded-[6px] bg-[#eef8f5] border border-[#b9ddd5] flex items-center justify-center shrink-0">
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
      <circle
        cx="12"
        cy="8"
        r="4"
        stroke="#0f8f7f"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5 20C5 16.6863 8.13401 14 12 14C15.866 14 19 16.6863 19 20"
        stroke="#0f8f7f"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </div>
);

export const StudentIdPage: React.FC<StudentIdPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  students,
  onStudentsUpdated,
}) => {
  const savedShared = useMemo(() => loadSharedUpdateFilter(institute.id), [institute.id]);
  const defaultYear = savedShared?.year || masterConfig.activeYear || masterConfig.academicYears[0] || '';
  const defaultDept = savedShared?.dept || masterConfig.departments[0] || '';
  const defaultCombo = savedShared?.comboKey || '';

  // Filter Card state
  const [fYear, setFYear] = useState<string>(defaultYear);
  const [fDept, setFDept] = useState<string>(defaultDept);
  const [fComboKey, setFComboKey] = useState<string>(defaultCombo);
  const [appliedFilter, setAppliedFilter] = useState<{
    year: string;
    dept: string;
    comboKey: string;
  } | null>(
    defaultYear && defaultDept && defaultCombo
      ? { year: defaultYear, dept: defaultDept, comboKey: defaultCombo }
      : null
  );

  // Visible columns (exact 8 defaults from HTML)
  const [visibleKeys, setVisibleKeys] = useState<ColumnKey[]>(DEFAULT_VISIBLE_KEYS);

  // Table state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [draftCodes, setDraftCodes] = useState<Record<string, string>>({});
  const [keyword, setKeyword] = useState<string>('');
  const [rowsPerPage, setRowsPerPage] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [saving, setSaving] = useState<boolean>(false);
  const [generatingPdf, setGeneratingPdf] = useState<boolean>(false);

  // Staged Excel import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [stagedExcel, setStagedExcel] = useState<{
    fileName: string;
    updates: Record<string, string>;
    skipped: number;
  } | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Auto-dismiss notification after 6s
  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 6000);
    return () => window.clearTimeout(t);
  }, [feedback]);

  // Build Class-Shift-Section combos for currently selected year & department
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
    // Include combos present on actual students so no student is unreachable
    for (const st of students) {
      if (fYear && st.academicYear !== fYear) continue;
      if (fDept && st.department !== fDept) continue;
      if (!st.className) continue;
      const sh = st.shift || '';
      const sec = st.section || '';
      const key = `${st.className}|||${sh}|||${sec}`;
      if (!map.has(key)) {
        const label = [st.className, sh, sec].filter(Boolean).join(' - ');
        map.set(key, {
          key,
          label,
          className: st.className,
          shift: sh,
          section: sec,
        });
      }
    }
    return Array.from(map.values());
  }, [mappingsConfig, masterConfig.classes, masterConfig.shifts, masterConfig.sections, fYear, fDept, students]);

  useEffect(() => {
    if (fComboKey && !allCombos.some((c) => c.key === fComboKey)) {
      setFComboKey('');
    }
  }, [allCombos, fComboKey]);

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

  const canSearch = Boolean(fYear && fDept && fComboKey);

  const handleSearch = () => {
    if (!canSearch) return;
    setAppliedFilter({ year: fYear, dept: fDept, comboKey: fComboKey });
    saveSharedUpdateFilter(institute.id, { year: fYear, dept: fDept, comboKey: fComboKey });
    setSelectedIds(new Set());
    setDraftCodes({});
    setStagedExcel(null);
    setPage(1);
    setFeedback(null);
  };

  // Ordered visible columns
  const visibleColumns = useMemo<ColumnDef[]>(
    () => COLUMNS.filter((c) => visibleKeys.includes(c.key)),
    [visibleKeys]
  );

  const toggleColumn = (key: ColumnKey) => {
    setVisibleKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : COLUMNS.map((c) => c.key).filter((k) => k === key || prev.includes(k))
    );
  };

  const handleSelectAllColumns = () => {
    setVisibleKeys(COLUMNS.map((c) => c.key));
  };

  const handleClearAllColumns = () => {
    setVisibleKeys([]);
  };

  // Filtered students
  const filteredStudents = useMemo<StudentRecord[]>(() => {
    if (!appliedFilter || !appliedFilter.year || !appliedFilter.dept || !appliedFilter.comboKey) {
      return [];
    }
    const [cls, sh, sec] = appliedFilter.comboKey.split('|||');
    const q = keyword.trim().toLowerCase();

    return students
      .filter((s) => {
        if (s.academicYear !== appliedFilter.year) return false;
        if (s.department !== appliedFilter.dept) return false;
        if (s.className !== cls) return false;
        if (sh && (s.shift || '') !== sh) return false;
        if (sec && (s.section || '') !== sec) return false;
        if (q) {
          const hay = [
            s.studentCode,
            draftCodes[s.id] || '',
            s.name,
            s.nameBn || '',
            s.roll,
            s.gender,
            s.religion,
            s.fatherName || '',
            s.fatherNameBn || '',
            s.motherName || '',
            s.motherNameBn || '',
            s.guardianPhone || '',
            s.bloodGroup || '',
            s.studentType || '',
            s.residentialType || '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(sortByRollThenName);
  }, [appliedFilter, students, keyword, draftCodes]);

  const totalCount = filteredStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const pageStartIdx = (page - 1) * rowsPerPage;
  const pageStudents = useMemo(
    () => filteredStudents.slice(pageStartIdx, pageStartIdx + rowsPerPage),
    [filteredStudents, pageStartIdx, rowsPerPage]
  );

  const rangeStart = totalCount === 0 ? 0 : pageStartIdx + 1;
  const rangeEnd = Math.min(pageStartIdx + rowsPerPage, totalCount);

  const allPageSelected =
    pageStudents.length > 0 && pageStudents.every((s) => selectedIds.has(s.id));

  const toggleSelectAllPage = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const s of pageStudents) {
        if (checked) next.add(s.id);
        else next.delete(s.id);
      }
      return next;
    });
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDraftCodeChange = (id: string, raw: string) => {
    const clean = sanitizeDigitsOnly(raw, 6);
    setDraftCodes((prev) => ({ ...prev, [id]: clean }));
    setSelectedIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const handleClearAll = () => {
    setSelectedIds(new Set());
    setDraftCodes({});
    setStagedExcel(null);
    setKeyword('');
    setPage(1);
    setFeedback(null);
  };

  // Validate a batch of (id -> newCode) against 6-digit rule & global uniqueness
  const validateAndBuildUpdates = (
    entries: Array<{ student: StudentRecord; newCode: string }>
  ): { updates: Array<{ id: string; patch: Partial<StudentRecord> }>; error?: string } => {
    const proposedMap = new Map<string, string>();
    for (const { student, newCode } of entries) {
      const code = newCode.trim();
      if (!isValidSixDigitStudentCode(code)) {
        return {
          updates: [],
          error: `Student ID for ${student.name} (Roll ${student.roll || '-'}) must be strictly 6 digits (e.g. 260001).`,
        };
      }
      proposedMap.set(student.id, code);
    }

    // Check duplicates within proposed batch
    const seenInBatch = new Map<string, string>();
    for (const { student, newCode } of entries) {
      const code = newCode.trim();
      const prevOwner = seenInBatch.get(code);
      if (prevOwner) {
        return {
          updates: [],
          error: `Duplicate Student ID "${code}" found for ${prevOwner} and ${student.name}. Every Student ID must be unique.`,
        };
      }
      seenInBatch.set(code, student.name);
    }

    // Check duplicates against all other students in the institute
    for (const { student, newCode } of entries) {
      const code = newCode.trim();
      const conflict = students.find((other) => {
        if (other.id === student.id) return false;
        const effectiveOtherCode = proposedMap.has(other.id)
          ? proposedMap.get(other.id)!
          : (other.studentCode || '').trim();
        return effectiveOtherCode === code;
      });
      if (conflict) {
        return {
          updates: [],
          error: `Student ID "${code}" is already assigned to ${conflict.name}. Every Student ID must be unique.`,
        };
      }
    }

    const updates = entries
      .filter(({ student, newCode }) => newCode.trim() !== (student.studentCode || '').trim())
      .map(({ student, newCode }) => ({
        id: student.id,
        patch: { studentCode: newCode.trim() },
      }));

    return { updates };
  };

  // Update Selected button
  const handleUpdateSelected = async () => {
    if (!canEdit || selectedIds.size === 0 || saving) return;
    const targets = filteredStudents.filter((s) => selectedIds.has(s.id));
    if (targets.length === 0) return;

    const entries = targets.map((s) => ({
      student: s,
      newCode: draftCodes[s.id] !== undefined ? draftCodes[s.id] : s.studentCode || '',
    }));

    const { updates, error } = validateAndBuildUpdates(entries);
    if (error) {
      setFeedback({ type: 'error', text: error });
      return;
    }

    if (updates.length === 0) {
      setFeedback({
        type: 'success',
        text: 'No Student ID changes detected for the selected student(s).',
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await bulkUpdateStudents(institute, currentUid, updates);
      onStudentsUpdated(allStudents, nextStats);
      setDraftCodes((prev) => {
        const next = { ...prev };
        for (const u of updates) delete next[u.id];
        return next;
      });
      setSelectedIds(new Set());
      setFeedback({
        type: 'success',
        text: `Updated Student ID for ${updates.length} student(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update Student IDs.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Export Excel (.xlsx)
  const handleExportExcel = () => {
    if (!filteredStudents.length) return;
    const exportCols = visibleColumns.length ? visibleColumns : COLUMNS;
    const headers = ['SL', ...exportCols.map((c) => c.label)];
    const rows = filteredStudents.map((s, idx) => [
      idx + 1,
      ...exportCols.map((c) => {
        if (c.key === 'studentCode' && draftCodes[s.id] !== undefined) {
          return draftCodes[s.id];
        }
        return getStudentDisplayValue(s, c.key);
      }),
    ]);

    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws['!cols'] = [
      { wch: 6 },
      ...exportCols.map((col, colIdx) => {
        let maxLen = col.label.length;
        for (const r of rows) {
          const len = String(r[colIdx + 1] ?? '').length;
          if (len > maxLen) maxLen = len;
        }
        return { wch: Math.min(40, Math.max(12, maxLen + 3)) };
      }),
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Student ID');
    XLSX.writeFile(wb, `student-id-${appliedFilter?.year || 'all'}.xlsx`);
    setFeedback({
      type: 'success',
      text: `Exported ${filteredStudents.length} student record(s) to Excel.`,
    });
  };

  // Download Bangla-safe landscape A4 PDF via html2canvas-pro + jspdf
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
      const comboLabel = appliedFilter?.comboKey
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

        const title = document.createElement('div');
        title.textContent = institute.name;
        title.style.fontSize = '20px';
        title.style.fontWeight = '700';
        title.style.textAlign = 'center';
        title.style.color = '#03312f';
        wrapper.appendChild(title);

        const sub = document.createElement('div');
        const parts = ['Student ID Report', `Year: ${appliedFilter?.year || 'All'}`];
        if (appliedFilter?.dept) parts.push(`Department: ${appliedFilter.dept}`);
        if (comboLabel) parts.push(`Class: ${comboLabel}`);
        parts.push(`Total: ${filteredStudents.length}`);
        sub.textContent = parts.join('  •  ');
        sub.style.fontSize = '11px';
        sub.style.textAlign = 'center';
        sub.style.color = '#044642';
        sub.style.marginTop = '4px';
        sub.style.marginBottom = '12px';
        wrapper.appendChild(sub);

        const table = document.createElement('table');
        table.style.width = '100%';
        table.style.borderCollapse = 'collapse';
        table.style.fontSize = exportCols.length > 11 ? '9.5px' : '11px';

        const thead = document.createElement('thead');
        const htr = document.createElement('tr');
        htr.style.background = '#075a54';
        htr.style.color = '#ffffff';

        const slTh = document.createElement('th');
        slTh.textContent = 'SL';
        slTh.style.border = '1px solid #075a54';
        slTh.style.padding = '6px 5px';
        slTh.style.textAlign = 'center';
        slTh.style.fontWeight = '700';
        slTh.style.width = '36px';
        htr.appendChild(slTh);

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

          const slTd = document.createElement('td');
          slTd.textContent = String(pIdx * rowsPerPdfPage + rIdx + 1);
          slTd.style.border = '1px solid #c5ebe2';
          slTd.style.padding = '5px 4px';
          slTd.style.textAlign = 'center';
          tr.appendChild(slTd);

          for (const col of exportCols) {
            const td = document.createElement('td');
            const val =
              col.key === 'studentCode' && draftCodes[s.id] !== undefined
                ? draftCodes[s.id]
                : getStudentDisplayValue(s, col.key);
            td.textContent = val || '—';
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

      pdf.save(`student-id-${appliedFilter?.year || 'all'}.pdf`);
      setFeedback({
        type: 'success',
        text: `Downloaded PDF (${filteredStudents.length} student(s), ${chunks.length} page(s)).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to generate PDF.',
      });
    } finally {
      host.remove();
      setGeneratingPdf(false);
    }
  };

  // Add Excel File — parse .xlsx/.xls/.csv and stage Student ID updates
  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, { header: 1, defval: '' });

      if (aoa.length < 2) {
        setFeedback({
          type: 'error',
          text: 'The selected file must contain a header row and at least one student row.',
        });
        return;
      }

      const norm = (v: unknown) =>
        String(v ?? '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');

      const headers = aoa[0].map(norm);
      const findIdx = (candidates: string[]) =>
        headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

      const newIdIdx = findIdx(['newstudentid', 'newid', 'studentid', 'studentcode', 'id']);
      const oldIdIdx = findIdx(['currentid', 'oldid', 'previousid']);
      const rollIdx = findIdx(['classroll', 'rollno', 'roll']);
      const nameIdx = findIdx(['studentname', 'name']);

      if (newIdIdx === -1) {
        setFeedback({
          type: 'error',
          text: 'Could not find a "Student ID" or "New Student ID" column in the spreadsheet.',
        });
        return;
      }

      const stagedMap: Record<string, string> = {};
      let skipped = 0;

      for (let i = 1; i < aoa.length; i += 1) {
        const row = aoa[i];
        if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;

        const rawNewCode = sanitizeDigitsOnly(String(row[newIdIdx] ?? ''), 6);
        if (!isValidSixDigitStudentCode(rawNewCode)) {
          skipped += 1;
          continue;
        }

        const oldIdVal = oldIdIdx >= 0 ? String(row[oldIdIdx] ?? '').trim() : '';
        const rollVal = rollIdx >= 0 ? String(row[rollIdx] ?? '').trim() : '';
        const nameVal = nameIdx >= 0 ? String(row[nameIdx] ?? '').trim().toLowerCase() : '';

        let matched: StudentRecord | undefined;
        if (oldIdVal) {
          matched = filteredStudents.find((s) => s.studentCode === oldIdVal);
        }
        if (!matched && rollVal) {
          matched = filteredStudents.find((s) => s.roll === rollVal);
        }
        if (!matched && nameVal) {
          matched = filteredStudents.find((s) => s.name.trim().toLowerCase() === nameVal);
        }
        if (!matched && newIdIdx >= 0) {
          const exactCode = String(row[newIdIdx] ?? '').trim();
          matched = filteredStudents.find((s) => s.studentCode === exactCode);
        }

        if (!matched) {
          skipped += 1;
          continue;
        }
        stagedMap[matched.id] = rawNewCode;
      }

      const stagedCount = Object.keys(stagedMap).length;
      if (stagedCount === 0) {
        setStagedExcel(null);
        setFeedback({
          type: 'error',
          text: 'No valid 6-digit Student ID rows matched the current filtered students.',
        });
        return;
      }

      setStagedExcel({ fileName: file.name, updates: stagedMap, skipped });
      setDraftCodes((prev) => ({ ...prev, ...stagedMap }));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of Object.keys(stagedMap)) next.add(id);
        return next;
      });
      setFeedback({
        type: 'success',
        text: `Staged ${stagedCount} Student ID update(s) from "${file.name}"${
          skipped ? ` (${skipped} skipped)` : ''
        }. Click "Upload Excel" to save.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to read Excel file.',
      });
    }
  };

  // Upload Excel — commit staged updates
  const handleUploadExcel = async () => {
    if (!canEdit || !stagedExcel || saving) return;
    const entries = Object.entries(stagedExcel.updates)
      .map(([id, code]) => {
        const student = students.find((s) => s.id === id);
        return student ? { student, newCode: code } : null;
      })
      .filter((x): x is { student: StudentRecord; newCode: string } => x !== null);

    const { updates, error } = validateAndBuildUpdates(entries);
    if (error) {
      setFeedback({ type: 'error', text: error });
      return;
    }

    if (updates.length === 0) {
      setStagedExcel(null);
      setFeedback({ type: 'success', text: 'All staged Student IDs already match current records.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await bulkUpdateStudents(institute, currentUid, updates);
      onStudentsUpdated(allStudents, nextStats);
      setStagedExcel(null);
      setDraftCodes({});
      setSelectedIds(new Set());
      setFeedback({
        type: 'success',
        text: `Uploaded and saved Student IDs for ${updates.length} student(s).`,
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

  // Pagination page numbers
  const visiblePageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const start = Math.max(1, Math.min(page - 2, totalPages - 4));
    const end = Math.min(totalPages, start + 4);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [page, totalPages]);

  const updateSelectedDisabled = !canEdit || selectedIds.size === 0 || saving;
  const uploadExcelDisabled = !canEdit || !stagedExcel || saving;

  return (
    <div className="bg-[#eef8f5] min-h-full pb-8">
      {/* Hidden file input for Add Excel File */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleExcelFileSelected}
        className="hidden"
      />

      {/* Feedback Banner */}
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className={`mb-4 rounded-[10px] border px-4 py-3 flex items-center justify-between gap-3 text-[13.5px] font-medium ${
              feedback.type === 'success'
                ? 'bg-[#e5f8f4] border-[#5dcbbb] text-[#044642]'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[#0f8f7f] shrink-0" />
              ) : (
                <X className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Card 1: Top Filter Card */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px]">
        <div className="relative mt-[19.5px]">
          {/* Floating Gradient Badge */}
          <div
            className="absolute top-[-19.5px] left-[17px] max-w-[90%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center overflow-hidden select-none z-10"
            style={{
              background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)',
            }}
          >
            <span className="text-white text-[14px] font-semibold whitespace-nowrap">
              Student ID
            </span>
          </div>

          {/* Inner Filter Box */}
          <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[24px] px-[16px] pb-[10px]">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect
                  label="Academic Year"
                  placeholder="Academic Year"
                  value={fYear}
                  options={yearOptions}
                  onChange={(val) => {
                    setFYear(val);
                    setFComboKey('');
                  }}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Select department"
                  placeholder="Department"
                  value={fDept}
                  options={deptOptions}
                  onChange={(val) => {
                    setFDept(val);
                    setFComboKey('');
                  }}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Class-Shift-Section"
                  placeholder="Select class-shift-section"
                  value={fComboKey}
                  options={comboOptions}
                  disabled={!fDept}
                  onChange={(val) => setFComboKey(val)}
                />
              </div>

              <div className="md:mt-[27px] mb-[14px]">
                <button
                  type="button"
                  disabled={!canSearch}
                  onClick={handleSearch}
                  className={`min-h-[43px] w-full md:w-auto px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[14px] font-semibold transition-opacity select-none ${
                    canSearch
                      ? 'opacity-100 cursor-pointer hover:opacity-95'
                      : 'opacity-60 cursor-not-allowed'
                  }`}
                  style={{
                    background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <circle
                      cx="11"
                      cy="11"
                      r="7"
                      stroke="white"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M20 20L16 16"
                      stroke="white"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>Search</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Empty State before valid Search OR Main Card */}
      {!appliedFilter ? (
        <div className="p-8 mt-[28px] bg-white border border-[#b9ddd5] rounded-[12px] flex flex-col items-center justify-center text-center">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none">
            <circle
              cx="11"
              cy="11"
              r="7"
              stroke="#0f8f7f"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M20 20L16 16"
              stroke="#0f8f7f"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <p className="text-[#044642] text-[14px] mt-2">
            Please select all filter criteria to search for students
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px] mt-[28px]">
          {/* Row 1: 4 Excel / PDF Buttons */}
          <div className="flex flex-wrap items-center gap-[8px]">
            <button
              type="button"
              disabled={filteredStudents.length === 0}
              onClick={handleExportExcel}
              className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                filteredStudents.length === 0
                  ? 'opacity-60 cursor-not-allowed'
                  : 'opacity-100 cursor-pointer hover:opacity-95'
              }`}
              style={{
                background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path
                  d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M14 2v6h6M8 13h8M8 17h8M12 13v4"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              disabled={filteredStudents.length === 0 || generatingPdf}
              onClick={handleDownloadPdf}
              className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                filteredStudents.length === 0 || generatingPdf
                  ? 'opacity-60 cursor-not-allowed'
                  : 'opacity-100 cursor-pointer hover:opacity-95'
              }`}
              style={{
                background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path
                  d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M14 2v6h6M9 15h6M9 11h2"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{generatingPdf ? 'Preparing PDF...' : 'Download PDF'}</span>
            </button>

            <button
              type="button"
              disabled={!canEdit}
              onClick={() => fileInputRef.current?.click()}
              className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                !canEdit
                  ? 'opacity-60 cursor-not-allowed'
                  : 'opacity-100 cursor-pointer hover:opacity-95'
              }`}
              style={{
                background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path
                  d="M12 5v14M5 12h14"
                  stroke="white"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Add Excel File</span>
            </button>

            <button
              type="button"
              disabled={uploadExcelDisabled}
              onClick={handleUploadExcel}
              className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                uploadExcelDisabled
                  ? 'opacity-60 cursor-not-allowed'
                  : 'opacity-100 cursor-pointer hover:opacity-95'
              }`}
              style={{
                background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path
                  d="M16 16l-4-4-4 4M12 12v9"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Upload Excel</span>
            </button>
          </div>

          {stagedExcel && (
            <div className="mt-2.5 text-[12px] text-[#075a54] bg-[#e5f8f4] border border-[#bdece3] rounded-[8px] px-3 py-1.5 inline-flex items-center gap-2">
              <span>
                Ready to upload: <strong>{stagedExcel.fileName}</strong> (
                {Object.keys(stagedExcel.updates).length} student(s))
              </span>
              <button
                type="button"
                onClick={() => setStagedExcel(null)}
                className="text-[#044642] hover:text-red-600 cursor-pointer"
                aria-label="Remove staged file"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Row 2: Select Columns to Display */}
          <div className="mt-[16px] bg-white border border-[#b9ddd5] rounded-[12px] p-[12px] sm:p-[16px]">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-[14px]">
              <div className="flex items-center gap-2.5">
                <div className="w-1.5 h-8 sm:h-9 rounded-full bg-[#0f8f7f] shrink-0" />
                <div>
                  <div className="text-[14px] sm:text-[15px] font-bold text-[#03312f] leading-tight">
                    Select Columns to Display
                  </div>
                  <div className="text-[11.5px] sm:text-[12px] text-[#476b69] mt-0.5">
                    Pick the fields you want to see in the table
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectAllColumns}
                  className="px-3 py-1.5 rounded-[7px] bg-[#e5f8f4] border border-[#bdece3] text-[#075a54] text-[12px] font-semibold hover:bg-[#d5f3ec] transition-colors cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={handleClearAllColumns}
                  className="px-3 py-1.5 rounded-[7px] bg-[#e1f5f0] border border-[#c5ebe2] text-[#044642] text-[12px] font-semibold hover:bg-[#d3ede6] transition-colors cursor-pointer"
                >
                  Clear All
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-y-[12px]">
              {COLUMNS.map((col) => {
                const isChecked = visibleKeys.includes(col.key);
                return (
                  <div
                    key={col.key}
                    onClick={() => toggleColumn(col.key)}
                    className="w-1/3 md:w-1/4 lg:w-1/5 pr-[4px] flex items-center cursor-pointer select-none"
                  >
                    <CheckBox
                      checked={isChecked}
                      size="sm"
                      ariaLabel={`Toggle ${col.label} column`}
                      onChange={() => toggleColumn(col.key)}
                    />
                    <span className="ml-2.5 text-[11.5px] sm:text-[13px] leading-[15px] font-medium text-[#12343a]">
                      {col.label}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 text-[12px] font-medium text-[#476b69]">
              {visibleKeys.length} of {COLUMNS.length} selected
            </div>
          </div>

          {/* Row 3: Toolbar (Update Selected, Clear, Search by keyword) */}
          <div className="mt-[14px] mb-[14px] flex flex-col sm:flex-row sm:items-center justify-end gap-[8px]">
            <button
              type="button"
              disabled={updateSelectedDisabled}
              onClick={handleUpdateSelected}
              className={`min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                updateSelectedDisabled
                  ? 'opacity-60 cursor-not-allowed'
                  : 'opacity-100 cursor-pointer hover:opacity-95'
              }`}
              style={{
                background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path
                  d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M17 21v-8H7v8M7 3v5h8"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{saving ? 'Updating...' : 'Update Selected'}</span>
            </button>

            <button
              type="button"
              onClick={handleClearAll}
              className="min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold cursor-pointer hover:opacity-95 transition-opacity select-none"
              style={{
                background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path
                  d="M18 6L6 18M6 6L18 18"
                  stroke="white"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Clear</span>
            </button>

            <div
              className="w-full sm:w-56 h-[43px] rounded-lg px-[10.5px] border border-[#b9ddd5] bg-white flex items-center focus-within:border-[#5dcbbb] focus-within:ring-2 focus-within:ring-[#5dcbbb]/20 transition-colors"
              style={{
                boxShadow:
                  '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                className="mr-2 shrink-0"
              >
                <circle
                  cx="11"
                  cy="11"
                  r="7"
                  stroke="#0f8f7f"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M20 20L16 16"
                  stroke="#0f8f7f"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <input
                type="text"
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by keyword"
                className="w-full bg-transparent text-sm text-[#12343a] placeholder:text-[#64748b] outline-none"
              />
            </div>
          </div>

          {/* Total records count */}
          <div className="text-[13px] text-[#12343a] mb-[8px]">
            Total records: {totalCount}
          </div>

          {/* Row 4: Data Table Card */}
          <div className="bg-white border border-[#98d9cc]/90 rounded-[16px] overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
            <div className="overflow-x-auto">
              <div className="min-w-full w-max">
                {/* Header */}
                <div
                  className="flex items-center"
                  style={{
                    background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)',
                  }}
                >
                  <div className="w-[56px] min-w-[56px] shrink-0 px-[16px] py-[12px] border-r border-white/10 flex items-center justify-center">
                    <CheckBox
                      checked={allPageSelected}
                      onDark
                      ariaLabel="Select all students on current page"
                      onChange={toggleSelectAllPage}
                    />
                  </div>
                  <div className="w-[64px] min-w-[64px] shrink-0 px-[12px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                    SL
                  </div>
                  <div className="w-[112px] min-w-[112px] shrink-0 px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Profile Photo
                  </div>
                  {visibleColumns.map((col, colIdx) => {
                    const isLast = colIdx === visibleColumns.length - 1;
                    return (
                      <div
                        key={col.key}
                        className={`${col.minWidthClass} ${
                          col.flexGrow ? 'flex-1' : 'shrink-0'
                        } px-[16px] py-[12px] ${
                          isLast ? '' : 'border-r border-white/10'
                        } text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]`}
                      >
                        {col.label}
                      </div>
                    );
                  })}
                </div>

                {/* Body */}
                {pageStudents.length === 0 ? (
                  <div className="py-12 px-4 text-center text-sm text-[#044642] bg-white">
                    No students found for the selected criteria.
                  </div>
                ) : (
                  pageStudents.map((s, idx) => {
                    const isSelected = selectedIds.has(s.id);
                    const rowBg = isSelected
                      ? 'bg-[#d8f3ec]'
                      : idx % 2 === 1
                      ? 'bg-[#e1f5f0]/60'
                      : 'bg-white';
                    const editedCode =
                      draftCodes[s.id] !== undefined ? draftCodes[s.id] : s.studentCode || '';
                    const isModified =
                      draftCodes[s.id] !== undefined &&
                      draftCodes[s.id] !== (s.studentCode || '');

                    return (
                      <div
                        key={s.id}
                        onClick={() => toggleSelectRow(s.id)}
                        className={`flex items-stretch border-b border-[#c5ebe2] hover:bg-[#e5f8f4]/40 transition-colors cursor-pointer ${rowBg}`}
                      >
                        <div className="w-[56px] min-w-[56px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-center">
                          <CheckBox
                            checked={isSelected}
                            ariaLabel={`Select ${s.name}`}
                            onChange={() => toggleSelectRow(s.id)}
                          />
                        </div>
                        <div className="w-[64px] min-w-[64px] shrink-0 px-[12px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-center text-sm text-[#044642]">
                          {pageStartIdx + idx + 1}
                        </div>
                        <div className="w-[112px] min-w-[112px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-start">
                          {s.photoUrl ? (
                            <img
                              src={s.photoUrl}
                              alt={s.name}
                              draggable={false}
                              className="w-[70px] h-[80px] object-cover rounded-[4px] border border-[#b9ddd5]/60 bg-white"
                            />
                          ) : (
                            <PlaceholderAvatar />
                          )}
                        </div>

                        {visibleColumns.map((col, colIdx) => {
                          const isLast = colIdx === visibleColumns.length - 1;
                          if (col.key === 'studentCode') {
                            return (
                              <div
                                key={col.key}
                                className={`${col.minWidthClass} ${
                                  col.flexGrow ? 'flex-1' : 'shrink-0'
                                } px-[16px] py-[12px] ${
                                  isLast ? '' : 'border-r border-[#c5ebe2]'
                                } flex items-center text-sm text-[#044642]`}
                              >
                                {isSelected && canEdit ? (
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={6}
                                    value={editedCode}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => handleDraftCodeChange(s.id, e.target.value)}
                                    placeholder="260001"
                                    className={`w-full max-w-[130px] h-[36px] px-2.5 rounded-[6px] border text-sm tabular-nums bg-white outline-none focus:ring-2 focus:ring-[#5dcbbb]/30 ${
                                      isValidSixDigitStudentCode(editedCode)
                                        ? isModified
                                          ? 'border-[#0f8f7f] text-[#03312f] font-semibold'
                                          : 'border-[#5dcbbb] text-[#044642]'
                                        : 'border-red-400 text-red-700'
                                    }`}
                                  />
                                ) : (
                                  <span
                                    className={`${isModified ? 'font-semibold text-[#0f8f7f]' : ''}`}
                                  >
                                    {editedCode || '—'}
                                  </span>
                                )}
                              </div>
                            );
                          }

                          return (
                            <div
                              key={col.key}
                              className={`${col.minWidthClass} ${
                                col.flexGrow ? 'flex-1' : 'shrink-0'
                              } px-[16px] py-[12px] ${
                                isLast ? '' : 'border-r border-[#c5ebe2]'
                              } flex items-center text-sm text-[#044642] break-words`}
                            >
                              {getStudentDisplayValue(s, col.key) || '—'}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Pagination Footer */}
            <div className="bg-[#eef8f5] border-t border-[#98d9cc] px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#476b69]">Rows</span>
                  <div className="w-[120px]">
                    <TealSelect
                      value={String(rowsPerPage)}
                      placeholder="Rows"
                      options={ROWS_OPTIONS}
                      clearable={false}
                      openUpward
                      onChange={(val) => {
                        const n = Number(val) || 25;
                        setRowsPerPage(n);
                        setPage(1);
                      }}
                    />
                  </div>
                </div>
                <div className="text-xs font-semibold text-[#476b69]">
                  {rangeStart}-{rangeEnd} of {totalCount}
                </div>
              </div>

              <div className="flex items-center justify-center">
                <div className="flex items-center gap-[6px]">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage(1)}
                    aria-label="First page"
                    className={`h-9 w-9 flex items-center justify-center rounded-xl border border-[#b9ddd5] bg-white text-[#0f8f7f] text-[15px] transition-opacity ${
                      page <= 1
                        ? 'opacity-30 cursor-not-allowed'
                        : 'cursor-pointer hover:bg-[#e5f8f4]'
                    }`}
                  >
                    &laquo;
                  </button>
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                    className={`h-9 w-9 flex items-center justify-center rounded-xl border border-[#b9ddd5] bg-white text-[#0f8f7f] text-[15px] transition-opacity ${
                      page <= 1
                        ? 'opacity-30 cursor-not-allowed'
                        : 'cursor-pointer hover:bg-[#e5f8f4]'
                    }`}
                  >
                    &lsaquo;
                  </button>

                  {visiblePageNumbers.map((pNum) => {
                    const isActive = pNum === page;
                    return (
                      <button
                        key={pNum}
                        type="button"
                        onClick={() => setPage(pNum)}
                        className={`h-9 min-w-[36px] px-2 flex items-center justify-center rounded-xl text-[13px] transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#0f8f7f] text-white font-bold border border-[#0f8f7f] shadow-[0_3px_6px_rgba(15,143,127,0.3)]'
                            : 'bg-white border border-[#b9ddd5] text-[#044642] font-semibold hover:bg-[#e5f8f4]'
                        }`}
                      >
                        {pNum}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    aria-label="Next page"
                    className={`h-9 w-9 flex items-center justify-center rounded-xl border border-[#b9ddd5] bg-white text-[#0f8f7f] text-[15px] transition-opacity ${
                      page >= totalPages
                        ? 'opacity-30 cursor-not-allowed'
                        : 'cursor-pointer hover:bg-[#e5f8f4]'
                    }`}
                  >
                    &rsaquo;
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage(totalPages)}
                    aria-label="Last page"
                    className={`h-9 w-9 flex items-center justify-center rounded-xl border border-[#b9ddd5] bg-white text-[#0f8f7f] text-[15px] transition-opacity ${
                      page >= totalPages
                        ? 'opacity-30 cursor-not-allowed'
                        : 'cursor-pointer hover:bg-[#e5f8f4]'
                    }`}
                  >
                    &raquo;
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
