import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, X } from 'lucide-react';
import { sanitizeDigitsOnly } from '../lib/inputValidation';
import { getExamResult, makeResultId } from '../services/examService';
import { promoteStudentsWithHistory } from '../services/studentService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamSetupPayload,
  ExamStudentTabulationRow,
  Institute,
  InstituteStats,
  StudentRecord,
} from '../types/portal';

interface StudentPromoWithMeritPageProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig?: ClassMappingsPayload;
  examSetup?: ExamSetupPayload;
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

type MeritScope = 'class' | 'group' | 'shift' | 'section' | 'gender';

const MERIT_POSITION_OPTIONS: SelectOption[] = [
  { value: 'class', label: 'Class position' },
  { value: 'group', label: 'Group position' },
  { value: 'shift', label: 'Shift position' },
  { value: 'section', label: 'Section position' },
  { value: 'gender', label: 'Gender position' },
];

const ROWS_OPTIONS: SelectOption[] = [
  { value: '10', label: '10' },
  { value: '15', label: '15' },
  { value: '25', label: '25' },
  { value: '50', label: '50' },
  { value: '100', label: '100' },
];

function getClassSortRank(className: string): number {
  const n = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ')
    .trim();
  if (!n) return 9999;
  if (/\b(play|pre\s*primary)\b/.test(n) || /(প্লে|প্রাক)/.test(n)) return 1;
  if (/\b(nursery)\b/.test(n) || /(নার্সারি|নার্সারী)/.test(n)) return 2;
  if (/\b(kg|kindergarten)\b/.test(n) || /(কেজি)/.test(n)) return 3;
  if (/\b(one|1|i)\b/.test(n) || /(?:^|\s)(প্রথম|১|1st)(?:\s|$)/.test(n)) return 10;
  if (/\b(two|2|ii)\b/.test(n) || /(?:^|\s)(দ্বিতীয়|দ্বিতীয়|২|2nd)(?:\s|$)/.test(n)) return 20;
  if (/\b(three|3|iii)\b/.test(n) || /(?:^|\s)(তৃতীয়|তৃতীয়|৩|3rd)(?:\s|$)/.test(n)) return 30;
  if (/\b(four|4|iv)\b/.test(n) || /(?:^|\s)(চতুর্থ|৪|4th)(?:\s|$)/.test(n)) return 40;
  if (/\b(five|5|v)\b/.test(n) || /(?:^|\s)(পঞ্চম|৫|5th)(?:\s|$)/.test(n)) return 50;
  if (/\b(six|6|vi)\b/.test(n) || /(?:^|\s)(ষষ্ঠ|৬|6th)(?:\s|$)/.test(n)) return 60;
  if (/\b(seven|7|vii)\b/.test(n) || /(?:^|\s)(সপ্তম|৭|7th)(?:\s|$)/.test(n)) return 70;
  if (/\b(eight|8|viii)\b/.test(n) || /(?:^|\s)(অষ্টম|৮|8th)(?:\s|$)/.test(n)) return 80;
  if (/\b(nine|9|ix)\b/.test(n) || /(?:^|\s)(নবম|৯|9th)(?:\s|$)/.test(n)) return 90;
  if (/\b(ten|10|x)\b/.test(n) || /(?:^|\s)(দশম|১০|10th)(?:\s|$)/.test(n)) return 100;
  if (/\b(eleven|11|xi)\b/.test(n) || /(?:^|\s)(একাদশ|১১|11th)(?:\s|$)/.test(n)) return 110;
  if (/\b(twelve|12|xii)\b/.test(n) || /(?:^|\s)(দ্বাদশ|১২|12th)(?:\s|$)/.test(n)) return 120;
  return 9999;
}

function comparePlacementCombos(a: PlacementCombo, b: PlacementCombo): number {
  const rankA = getClassSortRank(a.className);
  const rankB = getClassSortRank(b.className);
  if (rankA !== rankB) return rankA - rankB;
  const clsCmp = a.className.localeCompare(b.className);
  if (clsCmp !== 0) return clsCmp;
  const shiftCmp = a.shift.localeCompare(b.shift);
  if (shiftCmp !== 0) return shiftCmp;
  return a.section.localeCompare(b.section);
}

function formatExamOptionLabel(title: string, academicYear?: string): string {
  let cleaned = title.trim();
  cleaned = cleaned.replace(/\s*\(\s*\d{4}\s*\)\s*/g, ' ');
  if (academicYear) {
    const escaped = academicYear.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(`\\s*\\(\\s*${escaped}\\s*\\)\\s*`, 'gi'), ' ');
    cleaned = cleaned.replace(new RegExp(`\\s+${escaped}\\s*$`, 'gi'), '');
  }
  cleaned = cleaned.replace(/\s+\d{4}\s*$/, '');
  return cleaned.replace(/\s{2,}/g, ' ').trim() || title.trim();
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
  required?: boolean;
  value: string;
  placeholder: string;
  options: SelectOption[];
  disabled?: boolean;
  clearable?: boolean;
  searchable?: boolean;
  openUpward?: boolean;
  onChange: (value: string) => void;
  containerClassName?: string;
}

const TealSelect: React.FC<TealSelectProps> = ({
  label,
  required = false,
  value,
  placeholder,
  options,
  disabled = false,
  clearable = true,
  searchable = false,
  openUpward = false,
  onChange,
  containerClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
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
  const filteredOptions =
    searchable && query.trim()
      ? options.filter((opt) => opt.label.toLowerCase().includes(query.trim().toLowerCase()))
      : options;

  return (
    <div ref={rootRef} className={`relative ${containerClassName}`}>
      {label && (
        <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px] truncate">
          {label}
          {required && <span className="text-[#ef4444] ml-0.5">*</span>}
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
            className={`absolute left-0 right-0 z-50 bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_28px_rgba(3,49,47,0.14)] overflow-hidden ${
              openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
            }`}
          >
            {searchable && (
              <div className="bg-[#075a54] p-2.5">
                <div className="flex items-center gap-2 rounded-[6px] border border-white/25 bg-[#0f6b64]/60 px-3 h-[38px]">
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search"
                    onClick={(e) => e.stopPropagation()}
                    className="w-full bg-transparent text-[13.5px] text-white placeholder:text-white/75 outline-none"
                  />
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                    <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="2" />
                    <path d="M20 20L16.2 16.2" stroke="white" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </div>
              </div>
            )}
            <div className="max-h-[240px] overflow-y-auto py-1">
              {filteredOptions.length === 0 ? (
                <div className="px-3.5 py-2.5 text-[13px] text-[#86aaa6]">No options available</div>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 text-[13.5px] transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-[#e1f5f0] text-[#075a54] font-semibold'
                          : 'text-[#12343a] hover:bg-[#eef8f5]'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isSelected && (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="shrink-0">
                          <path
                            d="M20 6L9 17L4 12"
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
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

interface CheckBoxProps {
  checked: boolean;
  onChange: () => void;
  ariaLabel?: string;
  onDarkHeader?: boolean;
  disabled?: boolean;
}

const CheckBox: React.FC<CheckBoxProps> = ({
  checked,
  onChange,
  ariaLabel,
  onDarkHeader = false,
  disabled = false,
}) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      if (!disabled) onChange();
    }}
    className={`w-[18px] h-[18px] rounded-[5px] border-[1.5px] flex items-center justify-center shrink-0 transition-all select-none ${
      disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
    } ${
      checked
        ? 'bg-[#10b981] border-[#10b981]'
        : onDarkHeader
        ? 'bg-white border-[#b9ddd5]'
        : 'bg-transparent border-[#b9ddd5] hover:border-[#0f8f7f]'
    }`}
  >
    {checked && (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
        <path
          d="M20 6L9 17L4 12"
          stroke="#ffffff"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )}
  </button>
);

export const StudentPromoWithMeritPage: React.FC<StudentPromoWithMeritPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  examSetup,
  students,
  onStudentsUpdated,
}) => {
  const defaultYear =
    masterConfig.activeYear || masterConfig.academicYears[0] || String(new Date().getFullYear());

  // Top filter state
  const [fYear, setFYear] = useState<string>(defaultYear);
  const [fDept, setFDept] = useState<string>('');
  const [fComboKey, setFComboKey] = useState<string>('');
  const [fExamId, setFExamId] = useState<string>('');
  const [fMeritScope, setFMeritScope] = useState<string>('');

  const [appliedFilters, setAppliedFilters] = useState<{
    year: string;
    dept: string;
    className: string;
    shift: string;
    section: string;
    examId: string;
    meritScope: MeritScope;
  } | null>(null);

  const [loadingSearch, setLoadingSearch] = useState<boolean>(false);

  // Loaded exam tabulation metadata keyed by student.id
  const [meritInputs, setMeritInputs] = useState<
    Record<string, { newRoll: string; merit?: number; gpa?: string }>
  >({});

  // Table state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState<number>(1);
  const [rowsPerPage, setRowsPerPage] = useState<number>(25);

  // Promote Destination Modal state
  const [promoteModalOpen, setPromoteModalOpen] = useState<boolean>(false);
  const [tYear, setTYear] = useState<string>(defaultYear);
  const [tSession, setTSession] = useState<string>(masterConfig.sessions?.[0] || 'N/A');
  const [tDept, setTDept] = useState<string>('');
  const [tComboKey, setTComboKey] = useState<string>('');
  const [tGroup, setTGroup] = useState<string>('');
  const [promoting, setPromoting] = useState<boolean>(false);

  // Toast feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Helper to build Class-Shift-Section combos from mappingsConfig?.rows + students + fallback
  const buildCombos = (year: string, dept: string): PlacementCombo[] => {
    if (!dept) return [];
    const map = new Map<string, PlacementCombo>();
    const addCombo = (className: string, shift: string, section: string) => {
      if (!className) return;
      const sh = shift || 'Day';
      const sec = section || 'A';
      const key = `${className}|||${sh}|||${sec}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          label: `${className}-${sh}-${sec}`,
          className,
          shift: sh,
          section: sec,
        });
      }
    };

    const mappingRows = mappingsConfig?.rows || [];
    for (const row of mappingRows) {
      if (row.active === false) continue;
      if (year && row.academicYear && row.academicYear !== year) continue;
      if (dept && row.department && row.department !== dept) continue;
      const shiftName = row.shift || masterConfig.shifts?.[0] || 'Day';
      const secs = row.sections?.length ? row.sections : masterConfig.sections || ['A'];
      for (const sec of secs) {
        addCombo(row.className, shiftName, sec);
      }
    }

    students.forEach((s) => {
      if (s.department === dept && (!year || s.academicYear === year)) {
        addCombo(s.className, s.shift, s.section);
      }
    });

    if (map.size === 0) {
      const classes = masterConfig.classes || [];
      const shifts = masterConfig.shifts || ['Day'];
      const sections = masterConfig.sections || ['A'];
      classes.forEach((cls) => {
        shifts.forEach((sh) => {
          sections.forEach((sec) => addCombo(cls, sh, sec));
        });
      });
    }

    return Array.from(map.values()).sort(comparePlacementCombos);
  };

  // Academic Year options
  const yearOptions = useMemo<SelectOption[]>(() => {
    const set = new Set<string>(masterConfig.academicYears || []);
    if (defaultYear) set.add(defaultYear);
    students.forEach((s) => {
      if (s.academicYear) set.add(s.academicYear);
    });
    return Array.from(set)
      .sort((a, b) => b.localeCompare(a))
      .map((y) => ({ value: y, label: y }));
  }, [masterConfig.academicYears, defaultYear, students]);

  // Department options
  const deptOptions = useMemo<SelectOption[]>(() => {
    const set = new Set<string>(masterConfig.departments || []);
    students.forEach((s) => {
      if (s.department) set.add(s.department);
    });
    return Array.from(set).map((d) => ({ value: d, label: d }));
  }, [masterConfig.departments, students]);

  // Source Class-Shift-Section combos
  const comboList = useMemo<PlacementCombo[]>(
    () => buildCombos(fYear, fDept),
    [fYear, fDept, mappingsConfig, masterConfig, students]
  );

  const comboOptions = useMemo<SelectOption[]>(
    () => comboList.map((c) => ({ value: c.key, label: c.label })),
    [comboList]
  );

  // Semester Exam options (prefer non-Class Test exams, fall back to all exams)
  const examOptions = useMemo<SelectOption[]>(() => {
    const allExams = examSetup?.exams || [];
    const semesterExams = allExams.filter((e) => e.examType !== 'Class Test');
    const source = semesterExams.length > 0 ? semesterExams : allExams;
    const filteredByYear = fYear
      ? source.filter((e) => !e.academicYear || e.academicYear === fYear)
      : source;
    const finalList = filteredByYear.length > 0 ? filteredByYear : source;
    return finalList.map((e) => ({
      value: e.id,
      label: formatExamOptionLabel(e.title, e.academicYear),
    }));
  }, [examSetup?.exams, fYear]);

  // Reset dependent fields when department/year changes
  const handleDeptChange = (nextDept: string) => {
    setFDept(nextDept);
    setFComboKey('');
  };

  const handleYearChange = (nextYear: string) => {
    setFYear(nextYear);
    setFComboKey('');
    setFExamId('');
  };

  const hasExamsConfigured = examOptions.length > 0;
  const canSearch = Boolean(
    fYear && fDept && fComboKey && fMeritScope && (!hasExamsConfigured || fExamId)
  );

  // Handle Search + auto-load processed exam results & rank students
  const handleSearch = async () => {
    if (!canSearch) return;
    const combo = comboList.find((c) => c.key === fComboKey);
    if (!combo) return;

    const meritScope = fMeritScope as MeritScope;
    setLoadingSearch(true);
    setToast(null);

    const targetStudents = students
      .filter(
        (s) =>
          s.status === 'active' &&
          s.academicYear === fYear &&
          s.department === fDept &&
          s.className === combo.className &&
          s.shift === combo.shift &&
          s.section === combo.section
      )
      .sort(sortByRollThenName);

    try {
      const nextMerit: Record<string, { newRoll: string; merit?: number; gpa?: string }> = {};
      const nextSelected = new Set<string>();

      if (fExamId && targetStudents.length > 0) {
        // Determine scope combos to fetch processed exam results for ranking
        const scopeCombosMap = new Map<
          string,
          { className: string; shift: string; section: string }
        >();
        const addScopeCombo = (className: string, shift: string, section: string) => {
          const k = `${className}|||${shift}|||${section}`;
          if (!scopeCombosMap.has(k)) {
            scopeCombosMap.set(k, { className, shift, section });
          }
        };

        if (meritScope === 'section') {
          addScopeCombo(combo.className, combo.shift, combo.section);
        } else if (meritScope === 'shift') {
          for (const c of comboList) {
            if (c.className === combo.className && c.shift === combo.shift) {
              addScopeCombo(c.className, c.shift, c.section);
            }
          }
          addScopeCombo(combo.className, combo.shift, combo.section);
        } else {
          // class, group, gender scopes span all shifts/sections of the same class
          for (const c of comboList) {
            if (c.className === combo.className) {
              addScopeCombo(c.className, c.shift, c.section);
            }
          }
          addScopeCombo(combo.className, combo.shift, combo.section);
        }

        const docs = await Promise.all(
          Array.from(scopeCombosMap.values()).map((c) =>
            getExamResult(institute.id, makeResultId(fExamId, c.className, c.shift, c.section))
          )
        );

        const resultMap = new Map<string, ExamStudentTabulationRow>();
        for (const doc of docs) {
          if (!doc) continue;
          for (const row of doc.rows) {
            resultMap.set(row.studentId, row);
          }
        }

        if (resultMap.size > 0) {
          const studentById = new Map<string, StudentRecord>();
          for (const stu of students) studentById.set(stu.id, stu);

          const compareRows = (a: ExamStudentTabulationRow, b: ExamStudentTabulationRow) => {
            if (
              meritScope === 'section' &&
              a.meritPosition &&
              b.meritPosition &&
              a.meritPosition !== b.meritPosition
            ) {
              return a.meritPosition - b.meritPosition;
            }
            if (b.gpa !== a.gpa) return b.gpa - a.gpa;
            if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
            const rA = Number(a.roll) || 999999;
            const rB = Number(b.roll) || 999999;
            if (rA !== rB) return rA - rB;
            return a.name.localeCompare(b.name);
          };

          const passedScope = Array.from(resultMap.values())
            .filter((r) => r.passed)
            .sort(compareRows);

          const scopeRankMap = new Map<string, number>();
          if (meritScope === 'group' || meritScope === 'gender') {
            const bucketCounter = new Map<string, number>();
            for (const row of passedScope) {
              const stu = studentById.get(row.studentId);
              const key =
                meritScope === 'group'
                  ? (row.group || stu?.group || 'Common').trim().toLowerCase()
                  : (stu?.gender || 'Unknown').trim().toLowerCase();
              const nextRank = (bucketCounter.get(key) || 0) + 1;
              bucketCounter.set(key, nextRank);
              scopeRankMap.set(row.studentId, nextRank);
            }
          } else {
            passedScope.forEach((row, idx) => {
              scopeRankMap.set(row.studentId, idx + 1);
            });
          }

          let passedCountInView = 0;
          for (const s of targetStudents) {
            const row = resultMap.get(s.id);
            if (row && row.passed) {
              const rank = scopeRankMap.get(s.id) || row.meritPosition || 0;
              nextMerit[s.id] = {
                newRoll: rank > 0 ? String(rank) : '0',
                merit: rank > 0 ? rank : undefined,
                gpa: typeof row.gpa === 'number' ? row.gpa.toFixed(2) : undefined,
              };
              nextSelected.add(s.id);
              passedCountInView += 1;
            } else {
              nextMerit[s.id] = {
                newRoll: '0',
                gpa: row && typeof row.gpa === 'number' ? row.gpa.toFixed(2) : undefined,
              };
            }
          }

          const scopeLabel =
            MERIT_POSITION_OPTIONS.find((opt) => opt.value === meritScope)?.label ||
            `${meritScope} position`;
          showToast(
            'success',
            `Loaded exam results: ${passedCountInView} passed student(s) ranked by ${scopeLabel}.`
          );
        } else {
          // No processed exam result doc found — still display roster for manual New Roll entry
          for (const s of targetStudents) {
            nextMerit[s.id] = { newRoll: '0' };
          }
          showToast(
            'error',
            'No processed exam result found for the selected criteria. You can enter New Roll manually.'
          );
        }
      } else {
        for (const s of targetStudents) {
          nextMerit[s.id] = { newRoll: sanitizeDigitsOnly(s.roll || '') || '0' };
        }
        if (!hasExamsConfigured && targetStudents.length > 0) {
          showToast(
            'error',
            'No exams configured yet. Loaded active students for manual New Roll entry.'
          );
        }
      }

      setMeritInputs(nextMerit);
      setSelectedIds(nextSelected);
      setAppliedFilters({
        year: fYear,
        dept: fDept,
        className: combo.className,
        shift: combo.shift,
        section: combo.section,
        examId: fExamId,
        meritScope,
      });
      setPage(1);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Unable to load exam result.'
      );
    } finally {
      setLoadingSearch(false);
    }
  };

  // Active students matching applied filters
  const scopedStudents = useMemo<StudentRecord[]>(() => {
    if (!appliedFilters) return [];
    return students
      .filter(
        (s) =>
          s.status === 'active' &&
          s.academicYear === appliedFilters.year &&
          s.department === appliedFilters.dept &&
          s.className === appliedFilters.className &&
          s.shift === appliedFilters.shift &&
          s.section === appliedFilters.section
      )
      .sort(sortByRollThenName);
  }, [students, appliedFilters]);

  // Pagination
  const totalCount = scopedStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const pageStudents = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return scopedStudents.slice(start, start + rowsPerPage);
  }, [scopedStudents, safePage, rowsPerPage]);

  const rangeStart = totalCount === 0 ? 0 : (safePage - 1) * rowsPerPage + 1;
  const rangeEnd = totalCount === 0 ? 0 : Math.min(safePage * rowsPerPage, totalCount);

  const visiblePageNumbers = useMemo(() => {
    const pages: number[] = [];
    const maxButtons = 7;
    if (totalPages <= maxButtons) {
      for (let i = 1; i <= totalPages; i += 1) pages.push(i);
    } else {
      let start = Math.max(1, safePage - 3);
      let end = Math.min(totalPages, start + maxButtons - 1);
      if (end - start + 1 < maxButtons) {
        start = Math.max(1, end - maxButtons + 1);
      }
      for (let i = start; i <= end; i += 1) pages.push(i);
    }
    return pages;
  }, [totalPages, safePage]);

  // Selection helpers
  const allSelected =
    scopedStudents.length > 0 && scopedStudents.every((s) => selectedIds.has(s.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(scopedStudents.map((s) => s.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleNewRollChange = (studentId: string, raw: string) => {
    const cleaned = sanitizeDigitsOnly(raw);
    setMeritInputs((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || { newRoll: '' }),
        newRoll: cleaned,
      },
    }));
  };

  // Destination modal combos & group enforcement
  const targetCombos = useMemo<PlacementCombo[]>(
    () => buildCombos(tYear, tDept),
    [tYear, tDept, mappingsConfig, masterConfig, students]
  );

  const targetComboOptions = useMemo<SelectOption[]>(
    () => targetCombos.map((c) => ({ value: c.key, label: c.label })),
    [targetCombos]
  );

  const selectedTargetCombo = useMemo(
    () => targetCombos.find((c) => c.key === tComboKey) || null,
    [targetCombos, tComboKey]
  );

  const targetGroupOptions = useMemo<SelectOption[]>(() => {
    const masterGroups = masterConfig.groups || [];
    if (!selectedTargetCombo) {
      const commonLabel = getCommonGroupLabel(masterGroups);
      return [{ value: commonLabel, label: commonLabel }];
    }
    if (isSeniorStreamClass(selectedTargetCombo.className)) {
      return SENIOR_STREAM_GROUPS.map((g) => ({ value: g, label: g }));
    }
    const commonLabel = getCommonGroupLabel(masterGroups);
    return [{ value: commonLabel, label: commonLabel }];
  }, [selectedTargetCombo, masterConfig.groups]);

  useEffect(() => {
    if (!targetGroupOptions.some((o) => o.value === tGroup)) {
      setTGroup(targetGroupOptions[0]?.value || 'Common');
    }
  }, [targetGroupOptions, tGroup]);

  const sessionOptions = useMemo<SelectOption[]>(() => {
    const set = new Set<string>(masterConfig.sessions || ['N/A']);
    students.forEach((s) => {
      if (s.session) set.add(s.session);
    });
    return Array.from(set).map((ss) => ({ value: ss, label: ss }));
  }, [masterConfig.sessions, students]);

  const handleOpenPromoteModal = () => {
    if (!canEdit || selectedIds.size === 0 || !appliedFilters) return;
    // Smart default next year & next class
    const sortedYears = [...yearOptions.map((y) => y.value)].sort((a, b) => a.localeCompare(b));
    const curYearIdx = sortedYears.indexOf(appliedFilters.year);
    const nextYear =
      curYearIdx >= 0 && curYearIdx + 1 < sortedYears.length
        ? sortedYears[curYearIdx + 1]
        : appliedFilters.year;
    setTYear(nextYear);
    setTSession(masterConfig.sessions?.[0] || 'N/A');
    setTDept(appliedFilters.dept);

    const combosForTarget = buildCombos(nextYear, appliedFilters.dept);
    const classOrder = [...new Set(combosForTarget.map((c) => c.className))].sort((a, b) => {
      const rankDiff = getClassSortRank(a) - getClassSortRank(b);
      return rankDiff !== 0 ? rankDiff : a.localeCompare(b);
    });
    const curClassIdx = classOrder.indexOf(appliedFilters.className);
    const nextClassName =
      curClassIdx >= 0 && curClassIdx + 1 < classOrder.length
        ? classOrder[curClassIdx + 1]
        : appliedFilters.className;

    const preferredCombo =
      combosForTarget.find(
        (c) =>
          c.className === nextClassName &&
          c.shift === appliedFilters.shift &&
          c.section === appliedFilters.section
      ) ||
      combosForTarget.find((c) => c.className === nextClassName) ||
      combosForTarget[0];

    setTComboKey(preferredCombo?.key || '');
    if (preferredCombo && isSeniorStreamClass(preferredCombo.className)) {
      setTGroup('Science');
    } else {
      setTGroup(getCommonGroupLabel(masterConfig.groups || []));
    }
    setPromoteModalOpen(true);
  };

  const duplicateRollBlocked = (masterConfig.generalConfig?.duplicateRollAllow || 'no') === 'no';

  const handleConfirmPromote = async () => {
    if (!canEdit || selectedIds.size === 0 || !selectedTargetCombo) return;

    const chosen = scopedStudents.filter((s) => selectedIds.has(s.id));
    if (chosen.length === 0) {
      showToast('error', 'Select at least one student to promote.');
      return;
    }

    const items = chosen.map((s) => {
      const entry = meritInputs[s.id];
      const newRoll = sanitizeDigitsOnly(entry?.newRoll ?? '').trim();
      return {
        studentId: s.id,
        newRoll,
        meritPosition: entry?.merit,
        gpa: entry?.gpa,
      };
    });

    // Validate non-empty positive numeric rolls
    for (const it of items) {
      if (!it.newRoll || Number(it.newRoll) <= 0) {
        const stu = chosen.find((s) => s.id === it.studentId);
        showToast(
          'error',
          `Enter a valid positive New Roll for ${stu?.name || 'selected student'} before promoting.`
        );
        return;
      }
    }

    if (duplicateRollBlocked) {
      const chosenSet = new Set(chosen.map((s) => s.id));
      const existingTargetRolls = new Set(
        students
          .filter(
            (s) =>
              s.status === 'active' &&
              !chosenSet.has(s.id) &&
              s.academicYear === tYear &&
              s.department === tDept &&
              s.className === selectedTargetCombo.className &&
              s.shift === selectedTargetCombo.shift &&
              s.section === selectedTargetCombo.section
          )
          .map((s) => s.roll.trim())
      );

      const batchRolls = new Set<string>();
      for (const it of items) {
        if (batchRolls.has(it.newRoll) || existingTargetRolls.has(it.newRoll)) {
          showToast(
            'error',
            `Duplicate roll ${it.newRoll} detected in target class ${selectedTargetCombo.label}.`
          );
          return;
        }
        batchRolls.add(it.newRoll);
      }
    }

    setPromoting(true);
    setToast(null);
    try {
      const { allStudents, nextStats } = await promoteStudentsWithHistory(
        institute,
        currentUid,
        'with-merit',
        items,
        {
          academicYear: tYear,
          session: tSession,
          department: tDept,
          className: selectedTargetCombo.className,
          shift: selectedTargetCombo.shift,
          section: selectedTargetCombo.section,
          group: tGroup || getCommonGroupLabel(masterConfig.groups || []),
        }
      );

      onStudentsUpdated(allStudents, nextStats);
      setSelectedIds(new Set());
      setPromoteModalOpen(false);
      showToast(
        'success',
        `Promoted ${chosen.length} student(s) to ${tYear} · ${selectedTargetCombo.label}. Saved snapshot for Promotion Pushback.`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Promotion failed.');
    } finally {
      setPromoting(false);
    }
  };

  const canConfirmPromote = Boolean(
    canEdit && tYear && tDept && selectedTargetCombo && tGroup && selectedIds.size > 0
  );

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      {/* Inline Toast Feedback */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.2 }}
            className={`mb-4 rounded-[10px] border px-4 py-3 text-[13px] font-medium flex items-center justify-between gap-3 shadow-sm ${
              toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="truncate">{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-0.5 rounded hover:bg-black/5 shrink-0 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Card 1 — Top Filter Card */}
      <div className="relative mt-[19.5px]">
        {/* Floating Gradient Header Badge */}
        <div
          className="absolute top-[-19.5px] left-[17px] z-10 max-w-[90%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center shadow-[0_2px_6px_rgba(3,49,47,0.18)]"
          style={{ background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)' }}
        >
          <span className="text-[14px] font-semibold text-white truncate">
            Promotion: With Merit
          </span>
        </div>

        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px]">
          <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[24px] px-[16px] pb-[10px]">
            {/* Row 1 */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect
                  label="Academic Year"
                  required
                  value={fYear}
                  placeholder="Select Academic Year"
                  options={yearOptions}
                  clearable
                  onChange={handleYearChange}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Department"
                  required
                  value={fDept}
                  placeholder="Select Department"
                  options={deptOptions}
                  clearable
                  onChange={handleDeptChange}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Class-Shift-Section"
                  required
                  value={fComboKey}
                  placeholder="Select Class-Shift-Section"
                  options={comboOptions}
                  disabled={!fDept}
                  clearable
                  onChange={setFComboKey}
                />
              </div>
            </div>

            {/* Row 2 */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect
                  label="Semester Exam"
                  required={hasExamsConfigured}
                  value={fExamId}
                  placeholder={hasExamsConfigured ? 'Select Semester Exam' : 'No exams configured'}
                  options={examOptions}
                  disabled={!hasExamsConfigured}
                  clearable
                  onChange={setFExamId}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Merit Position"
                  required
                  value={fMeritScope}
                  placeholder="Select merit position"
                  options={MERIT_POSITION_OPTIONS}
                  searchable
                  clearable
                  onChange={setFMeritScope}
                />
              </div>

              <div className="lg:mt-[27px] mb-[14px]">
                <button
                  type="button"
                  disabled={!canSearch || loadingSearch}
                  onClick={() => void handleSearch()}
                  className="w-full min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-2 text-[14px] font-semibold text-white transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed active:scale-[0.99]"
                  style={{
                    background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <circle cx="11" cy="11" r="8" stroke="white" strokeWidth="2.2" />
                    <path
                      d="M21 21L16.65 16.65"
                      stroke="white"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span>{loadingSearch ? 'Searching...' : 'Search'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Empty State before valid Search */}
      {!appliedFilters ? (
        <div className="p-8 mt-[16px] bg-white border border-[#b9ddd5] rounded-[12px] flex flex-col items-center justify-center text-center">
          <div className="w-[54px] h-[54px] rounded-full bg-[#e1f5f0] flex items-center justify-center mb-3">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
              <circle cx="11" cy="11" r="7" stroke="#0f8f7f" strokeWidth="2" />
              <path
                d="M20 20L16.2 16.2"
                stroke="#0f8f7f"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <p className="text-[14px] font-medium text-[#12343a]">
            Please select all filter criteria to search for students
          </p>
        </div>
      ) : (
        /* Card 2 — Main Table Card */
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px] mt-[16px]">
          <div className="bg-white border border-[#98d9cc]/90 rounded-[16px] overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
            {/* Top Bar */}
            <div className="px-5 py-4 border-b border-[#98d9cc]/80 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
              <div className="text-[13px] font-bold text-[#12343a]">
                Total records: {totalCount} ({selectedIds.size} selected)
              </div>

              <button
                type="button"
                disabled={!canEdit || selectedIds.size === 0}
                onClick={handleOpenPromoteModal}
                className="w-full sm:w-auto min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-2 text-[14px] font-semibold text-white transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99]"
                style={{
                  background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)',
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M21.5 2.5V8H16"
                    stroke="white"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M2.5 21.5V16H8"
                    stroke="white"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M20.49 15A9 9 0 0 1 5.64 18.36L2.5 16M3.51 9A9 9 0 0 1 18.36 5.64L21.5 8"
                    stroke="white"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>Promote</span>
              </button>
            </div>

            {/* Horizontally Scrollable Table (Exact 11 Columns) */}
            <div className="overflow-x-auto">
              <div className="min-w-[1362px] w-full flex flex-col">
                {/* Table Header */}
                <div
                  className="flex flex-row items-stretch min-h-[42px] overflow-hidden"
                  style={{
                    background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)',
                  }}
                >
                  <div className="flex-[0_0_56px] min-w-[56px] px-2 flex items-center justify-center">
                    <CheckBox
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      onDarkHeader
                      ariaLabel="Select all students"
                    />
                  </div>
                  <div className="flex-[0_0_76px] min-w-[76px] px-2 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    SL
                  </div>
                  <div className="flex-[130_0_130px] min-w-[130px] px-3 flex items-center justify-start text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Student ID
                  </div>
                  <div className="flex-[180_0_180px] min-w-[180px] px-3 flex items-center justify-start text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Student Name
                  </div>
                  <div className="flex-[130_0_130px] min-w-[130px] px-3 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Current Roll
                  </div>
                  <div className="flex-[170_0_170px] min-w-[170px] px-3 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    New Roll (editable)
                  </div>
                  <div className="flex-[110_0_110px] min-w-[110px] px-3 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Gender
                  </div>
                  <div className="flex-[120_0_120px] min-w-[120px] px-3 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Religion
                  </div>
                  <div className="flex-[130_0_130px] min-w-[130px] px-3 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Session
                  </div>
                  <div className="flex-[120_0_120px] min-w-[120px] px-3 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Category
                  </div>
                  <div className="flex-[120_0_120px] min-w-[120px] px-3 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Group
                  </div>
                </div>

                {/* Table Body */}
                {pageStudents.length === 0 ? (
                  <div className="py-12 px-4 text-center text-[13.5px] text-[#6b8b87] bg-white">
                    No active students found for the selected filter criteria.
                  </div>
                ) : (
                  pageStudents.map((s, idx) => {
                    const serial = (safePage - 1) * rowsPerPage + idx + 1;
                    const isSelected = selectedIds.has(s.id);
                    const rollValue = meritInputs[s.id]?.newRoll ?? '';
                    const isAlt = idx % 2 === 1;
                    return (
                      <div
                        key={s.id}
                        className={`flex flex-row items-stretch min-h-[54px] border-t border-[#c5ebe2] transition-colors ${
                          isSelected
                            ? 'bg-[#d8f3ec]'
                            : isAlt
                            ? 'bg-[#e1f5f0]/60 hover:bg-[#e5f8f4]/40'
                            : 'bg-white hover:bg-[#e5f8f4]/40'
                        }`}
                      >
                        <div className="flex-[0_0_56px] min-w-[56px] px-2 flex items-center justify-center">
                          <CheckBox
                            checked={isSelected}
                            onChange={() => toggleSelectOne(s.id)}
                            ariaLabel={`Select ${s.name}`}
                          />
                        </div>
                        <div className="flex-[0_0_76px] min-w-[76px] px-2 flex items-center justify-center text-[13.5px] font-medium text-[#12343a]">
                          {serial}
                        </div>
                        <div className="flex-[130_0_130px] min-w-[130px] px-3 flex items-center justify-start text-[13.5px] font-medium text-[#12343a] truncate">
                          {s.studentCode || '-'}
                        </div>
                        <div className="flex-[180_0_180px] min-w-[180px] px-3 flex items-center justify-start text-[13.5px] font-medium text-[#12343a] truncate">
                          {s.name || '-'}
                        </div>
                        <div className="flex-[130_0_130px] min-w-[130px] px-3 flex items-center justify-center text-[13.5px] text-[#12343a]">
                          {s.roll || '-'}
                        </div>
                        <div className="flex-[170_0_170px] min-w-[170px] px-3 py-2 flex items-center justify-center">
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="New Roll"
                            value={rollValue}
                            disabled={!canEdit}
                            onChange={(e) => handleNewRollChange(s.id, e.target.value)}
                            className="h-[36px] w-full rounded-lg px-[10.5px] border border-[#b9ddd5] bg-white text-[14px] text-[#12343a] placeholder:text-[#64748b] outline-none focus:border-[#0f8f7f] focus:ring-2 focus:ring-[#5dcbbb]/20 transition-colors disabled:opacity-60"
                          />
                        </div>
                        <div className="flex-[110_0_110px] min-w-[110px] px-3 flex items-center justify-center text-[13.5px] text-[#12343a]">
                          {s.gender || '-'}
                        </div>
                        <div className="flex-[120_0_120px] min-w-[120px] px-3 flex items-center justify-center text-[13.5px] text-[#12343a]">
                          {s.religion || '-'}
                        </div>
                        <div className="flex-[130_0_130px] min-w-[130px] px-3 flex items-center justify-center text-[13.5px] text-[#12343a]">
                          {s.session || 'N/A'}
                        </div>
                        <div className="flex-[120_0_120px] min-w-[120px] px-3 flex items-center justify-center text-[13.5px] text-[#12343a]">
                          {s.category || 'General'}
                        </div>
                        <div className="flex-[120_0_120px] min-w-[120px] px-3 flex items-center justify-center text-[13.5px] text-[#12343a]">
                          {s.group || 'Common'}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3.5 bg-[#eef8f5] border-t border-[#98d9cc] flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-[#12343a]">Rows</span>
                <div className="w-[82px]">
                  <TealSelect
                    value={String(rowsPerPage)}
                    placeholder="25"
                    options={ROWS_OPTIONS}
                    clearable={false}
                    openUpward
                    onChange={(val) => {
                      const num = Number(val) || 25;
                      setRowsPerPage(num);
                      setPage(1);
                    }}
                  />
                </div>
                <span className="text-xs font-semibold text-[#4c726d]">
                  {rangeStart}-{rangeEnd} of {totalCount}
                </span>
              </div>

              <div className="flex items-center gap-[6px] flex-wrap justify-center">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(1)}
                  aria-label="First page"
                  className="h-9 w-9 rounded-lg border border-[#b9ddd5] bg-white text-[#075a54] flex items-center justify-center text-xs font-semibold transition-colors hover:bg-[#e1f5f0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  &laquo;
                </button>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="h-9 w-9 rounded-lg border border-[#b9ddd5] bg-white text-[#075a54] flex items-center justify-center text-xs font-semibold transition-colors hover:bg-[#e1f5f0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  &lsaquo;
                </button>

                {visiblePageNumbers.map((num) => {
                  const active = num === safePage;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setPage(num)}
                      className={`h-9 min-w-[36px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#075a54] text-white border border-[#075a54]'
                          : 'bg-white text-[#12343a] border border-[#b9ddd5] hover:bg-[#e1f5f0]'
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                  className="h-9 w-9 rounded-lg border border-[#b9ddd5] bg-white text-[#075a54] flex items-center justify-center text-xs font-semibold transition-colors hover:bg-[#e1f5f0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  &rsaquo;
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(totalPages)}
                  aria-label="Last page"
                  className="h-9 w-9 rounded-lg border border-[#b9ddd5] bg-white text-[#075a54] flex items-center justify-center text-xs font-semibold transition-colors hover:bg-[#e1f5f0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  &raquo;
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Promote Students Destination Modal */}
      <AnimatePresence>
        {promoteModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
            onClick={() => {
              if (!promoting) setPromoteModalOpen(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[540px] bg-white rounded-[14px] border border-[#b9ddd5] shadow-[0_20px_50px_rgba(3,49,47,0.22)] overflow-visible"
            >
              <div
                className="px-5 py-4 rounded-t-[13px] flex items-center justify-between"
                style={{ background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)' }}
              >
                <h3 className="text-[15px] font-semibold text-white">
                  Promote Selected Students ({selectedIds.size})
                </h3>
                <button
                  type="button"
                  disabled={promoting}
                  onClick={() => setPromoteModalOpen(false)}
                  className="text-white/80 hover:text-white p-1 rounded cursor-pointer disabled:opacity-40"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <TealSelect
                    label="Target Academic Year"
                    required
                    value={tYear}
                    placeholder="Select Academic Year"
                    options={yearOptions}
                    clearable={false}
                    onChange={(val) => {
                      setTYear(val);
                      setTComboKey('');
                    }}
                  />

                  <TealSelect
                    label="Session"
                    required
                    value={tSession}
                    placeholder="Select Session"
                    options={sessionOptions}
                    clearable={false}
                    onChange={setTSession}
                  />

                  <TealSelect
                    label="Department"
                    required
                    value={tDept}
                    placeholder="Select Department"
                    options={deptOptions}
                    clearable={false}
                    onChange={(val) => {
                      setTDept(val);
                      setTComboKey('');
                    }}
                  />

                  <TealSelect
                    label="Class-Shift-Section"
                    required
                    value={tComboKey}
                    placeholder="Select Class-Shift-Section"
                    options={targetComboOptions}
                    disabled={!tDept}
                    clearable={false}
                    onChange={setTComboKey}
                  />
                </div>

                <div>
                  <TealSelect
                    label="Group"
                    required
                    value={tGroup}
                    placeholder="Select Group"
                    options={targetGroupOptions}
                    disabled={!selectedTargetCombo}
                    clearable={false}
                    onChange={setTGroup}
                  />
                  {selectedTargetCombo && (
                    <p className="mt-1.5 text-[11.5px] text-[#4c726d]">
                      {isSeniorStreamClass(selectedTargetCombo.className)
                        ? 'Classes Nine–Ten allow only Science, Business Studies, or Humanities.'
                        : 'Classes Six–Eight use only the Common group.'}
                    </p>
                  )}
                </div>

                <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[#e1f5f0]">
                  <button
                    type="button"
                    disabled={promoting}
                    onClick={() => setPromoteModalOpen(false)}
                    className="h-[40px] px-4 rounded-[8px] border border-[#b9ddd5] bg-white text-[13.5px] font-semibold text-[#12343a] hover:bg-[#eef8f5] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!canConfirmPromote || promoting}
                    onClick={() => void handleConfirmPromote()}
                    className="h-[40px] px-5 rounded-[8px] text-[13.5px] font-semibold text-white transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{
                      background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)',
                    }}
                  >
                    {promoting ? 'Promoting...' : 'Confirm Promote'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
