import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  ListOrdered,
  MessageSquare,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import { sanitizeDigitsOnly } from '../lib/inputValidation';
import {
  cleanFileSegment,
  computeRollValidation,
  exportPromotionNoticeExcel,
  exportPromotionNoticePdf,
  loadSharedPromoFilter,
  saveSharedPromoFilter,
  type PromotionNoticeRow,
  type StudentPromoScreenId,
} from '../lib/studentPromoShared';
import { getExamResult, makeResultId } from '../services/examService';
import { getStudentIndexMeta, promoteStudentsWithHistory } from '../services/studentService';
import { dispatchSmsCampaign } from '../services/utilitiesService';
import { PromotionHistoryModal } from './PromotionHistoryModal';
import { StudentPromoTabsBar } from './StudentPromoTabsBar';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamSetupPayload,
  ExamStudentTabulationRow,
  Institute,
  InstituteStats,
  StudentPromotionBatch,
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
  onSwitchTab?: (screen: StudentPromoScreenId) => void;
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
  onSwitchTab,
}) => {
  const { tx, lang } = useLanguage();
  const defaultYear =
    masterConfig.activeYear || masterConfig.academicYears[0] || String(new Date().getFullYear());
  const savedFilter = useMemo(() => loadSharedPromoFilter(institute.id), [institute.id]);

  // Top filter state
  const [fYear, setFYear] = useState<string>(savedFilter?.year || defaultYear);
  const [fDept, setFDept] = useState<string>(savedFilter?.dept || '');
  const [fComboKey, setFComboKey] = useState<string>(savedFilter?.comboKey || '');
  const [fExamId, setFExamId] = useState<string>('');
  const [fMeritScope, setFMeritScope] = useState<string>('section');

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
  const [resultsLoaded, setResultsLoaded] = useState<boolean>(false);

  // Loaded exam tabulation metadata keyed by student.id
  const [meritInputs, setMeritInputs] = useState<
    Record<
      string,
      {
        newRoll: string;
        merit?: number;
        gpa?: string;
        letterGrade?: string;
        passed?: boolean;
        failedSubjects?: number;
      }
    >
  >({});

  // Quick status filter chip above table
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'passed' | 'failed' | 'conditional' | 'unselected'
  >('all');

  // Table state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState<number>(1);
  const [rowsPerPage, setRowsPerPage] = useState<number>(25);

  // History batches (loaded non-blocking)
  const [batches, setBatches] = useState<StudentPromotionBatch[]>([]);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [pdfBusy, setPdfBusy] = useState<boolean>(false);

  // Promote Destination Modal state
  const [promoteModalOpen, setPromoteModalOpen] = useState<boolean>(false);
  const [retainMode, setRetainMode] = useState<boolean>(false);
  const [tYear, setTYear] = useState<string>(defaultYear);
  const [tSession, setTSession] = useState<string>(masterConfig.sessions?.[0] || 'N/A');
  const [tDept, setTDept] = useState<string>('');
  const [tComboKey, setTComboKey] = useState<string>('');
  const [tGroup, setTGroup] = useState<string>('');
  const [studentGroupOverrides, setStudentGroupOverrides] = useState<Record<string, string>>({});
  const [sendSms, setSendSms] = useState<boolean>(false);
  const [promoting, setPromoting] = useState<boolean>(false);

  // Toast feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getStudentIndexMeta(institute.id)
      .then((meta) => {
        if (!cancelled) setBatches(meta.promotionBatches || []);
      })
      .catch(() => {
        // Non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, [institute.id]);

  // Persist shared filter across Promotion tabs
  useEffect(() => {
    saveSharedPromoFilter(institute.id, {
      year: fYear,
      dept: fDept,
      comboKey: fComboKey,
    });
  }, [institute.id, fYear, fDept, fComboKey]);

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
      const nextMerit: Record<
        string,
        {
          newRoll: string;
          merit?: number;
          gpa?: string;
          letterGrade?: string;
          passed?: boolean;
          failedSubjects?: number;
        }
      > = {};
      const nextSelected = new Set<string>();
      let loadedAnyResult = false;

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
          loadedAnyResult = true;
          for (const s of targetStudents) {
            const row = resultMap.get(s.id);
            const failedSubjects = row
              ? Object.values(row.subjects || {}).filter((sb) => !sb.fourthSubject && !sb.passed).length
              : 0;
            if (row && row.passed) {
              const rank = scopeRankMap.get(s.id) || row.meritPosition || 0;
              nextMerit[s.id] = {
                newRoll: rank > 0 ? String(rank) : '0',
                merit: rank > 0 ? rank : undefined,
                gpa: typeof row.gpa === 'number' ? row.gpa.toFixed(2) : undefined,
                letterGrade: row.letterGrade || undefined,
                passed: true,
                failedSubjects: 0,
              };
              nextSelected.add(s.id);
              passedCountInView += 1;
            } else {
              nextMerit[s.id] = {
                newRoll: '0',
                gpa: row && typeof row.gpa === 'number' ? row.gpa.toFixed(2) : undefined,
                letterGrade: row?.letterGrade || undefined,
                passed: row ? false : undefined,
                failedSubjects: row ? failedSubjects : undefined,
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

      setResultsLoaded(loadedAnyResult);
      setStatusFilter('all');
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

  // Pass / Fail / Conditional counts
  const resultCounts = useMemo(() => {
    let passed = 0;
    let failed = 0;
    let conditional = 0;
    for (const s of scopedStudents) {
      const m = meritInputs[s.id];
      if (m?.passed === true) passed += 1;
      else if (m?.passed === false) {
        failed += 1;
        if ((m.failedSubjects || 0) >= 1 && (m.failedSubjects || 0) <= 2) {
          conditional += 1;
        }
      }
    }
    return { passed, failed, conditional };
  }, [scopedStudents, meritInputs]);

  // Filtered students according to quick status chip
  const displayedStudents = useMemo<StudentRecord[]>(() => {
    if (statusFilter === 'all') return scopedStudents;
    return scopedStudents.filter((s) => {
      const m = meritInputs[s.id];
      if (statusFilter === 'passed') return m?.passed === true;
      if (statusFilter === 'failed') return m?.passed === false;
      if (statusFilter === 'conditional') {
        return m?.passed === false && (m.failedSubjects || 0) >= 1 && (m.failedSubjects || 0) <= 2;
      }
      if (statusFilter === 'unselected') return !selectedIds.has(s.id);
      return true;
    });
  }, [scopedStudents, statusFilter, meritInputs, selectedIds]);

  const selectedFailedCount = useMemo(() => {
    let count = 0;
    for (const id of selectedIds) {
      if (meritInputs[id]?.passed === false) count += 1;
    }
    return count;
  }, [selectedIds, meritInputs]);

  // Pagination
  const totalCount = displayedStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const pageStudents = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return displayedStudents.slice(start, start + rowsPerPage);
  }, [displayedStudents, safePage, rowsPerPage]);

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
    displayedStudents.length > 0 && displayedStudents.every((s) => selectedIds.has(s.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        displayedStudents.forEach((s) => next.delete(s.id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        displayedStudents.forEach((s) => next.add(s.id));
        return next;
      });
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

  // 1-Click Auto Roll Assignment Rules
  const applyRollRule = (rule: 'merit' | 'sequential' | 'old-roll' | 'alpha') => {
    if (scopedStudents.length === 0) return;
    setMeritInputs((prev) => {
      const next = { ...prev };
      if (rule === 'old-roll') {
        for (const s of scopedStudents) {
          next[s.id] = { ...(next[s.id] || { newRoll: '' }), newRoll: sanitizeDigitsOnly(s.roll || '') };
        }
      } else if (rule === 'sequential') {
        const target = selectedIds.size > 0 ? scopedStudents.filter((s) => selectedIds.has(s.id)) : scopedStudents;
        target.forEach((s, i) => {
          next[s.id] = { ...(next[s.id] || { newRoll: '' }), newRoll: String(i + 1) };
        });
      } else if (rule === 'alpha') {
        const target = [
          ...(selectedIds.size > 0 ? scopedStudents.filter((s) => selectedIds.has(s.id)) : scopedStudents),
        ].sort((a, b) => a.name.localeCompare(b.name));
        target.forEach((s, i) => {
          next[s.id] = { ...(next[s.id] || { newRoll: '' }), newRoll: String(i + 1) };
        });
      } else if (rule === 'merit') {
        const ranked = [...scopedStudents]
          .filter((s) => (prev[s.id]?.merit || 0) > 0)
          .sort((a, b) => (prev[a.id]?.merit || 9999) - (prev[b.id]?.merit || 9999));
        if (ranked.length > 0) {
          ranked.forEach((s) => {
            next[s.id] = {
              ...(next[s.id] || { newRoll: '' }),
              newRoll: String(prev[s.id]?.merit || ''),
            };
          });
        }
      }
      return next;
    });
    showToast(
      'success',
      rule === 'merit'
        ? tx('Applied Merit-based rolls.', 'মেধাক্রম অনুযায়ী রোল বসানো হয়েছে।')
        : rule === 'sequential'
        ? tx('Applied sequential rolls (1..N).', '১ থেকে ক্রমানুসারে রোল বসানো হয়েছে।')
        : rule === 'alpha'
        ? tx('Applied alphabetical (A–Z) rolls.', 'নাম অনুযায়ী (A–Z) রোল বসানো হয়েছে।')
        : tx('Copied current rolls to New Roll.', 'পুরনো রোল নতুন রোলে কপি করা হয়েছে।')
    );
  };

  // Export Notice Copy (Excel & PDF)
  const buildNoticeRows = (): PromotionNoticeRow[] => {
    const list = displayedStudents.length > 0 ? displayedStudents : scopedStudents;
    return list.map((s, idx) => {
      const m = meritInputs[s.id];
      const status =
        m?.passed === true
          ? 'Passed'
          : m?.passed === false
          ? (m.failedSubjects || 0) <= 2
            ? `Cond. (${m.failedSubjects}F)`
            : 'Failed'
          : selectedIds.has(s.id)
          ? 'Selected'
          : '-';
      return {
        sl: idx + 1,
        studentCode: s.studentCode || '-',
        studentName: s.name || '-',
        oldRoll: s.roll || '-',
        newRoll: m?.newRoll && m.newRoll !== '0' ? m.newRoll : '-',
        group: s.group || 'Common',
        gpa: m?.gpa || '-',
        letterGrade: m?.letterGrade || '-',
        merit: m?.merit ? String(m.merit) : '-',
        status,
      };
    });
  };

  const handleExportExcel = () => {
    if (!appliedFilters) return;
    const rows = buildNoticeRows();
    const title = `Promotion List (With Merit) - ${appliedFilters.className}-${appliedFilters.shift}-${appliedFilters.section}`;
    const subtitle = `Academic Year: ${appliedFilters.year} · Department: ${appliedFilters.dept} · Merit Scope: ${appliedFilters.meritScope}`;
    const file = `Promotion_${cleanFileSegment(appliedFilters.className)}_${cleanFileSegment(
      appliedFilters.section
    )}_${cleanFileSegment(appliedFilters.year)}.xlsx`;
    exportPromotionNoticeExcel(file, title, subtitle, rows);
  };

  const handleExportPdf = async () => {
    if (!appliedFilters) return;
    setPdfBusy(true);
    try {
      const rows = buildNoticeRows();
      const isBn = lang === 'bn';
      const title = isBn
        ? `শ্রেণি উত্তীর্ণ তালিকা (মেধাক্রমসহ) - ${appliedFilters.className}-${appliedFilters.shift}-${appliedFilters.section}`
        : `Promotion Notice (With Merit) - ${appliedFilters.className}-${appliedFilters.shift}-${appliedFilters.section}`;
      const subtitle = `${isBn ? 'শিক্ষাবর্ষ' : 'Academic Year'}: ${appliedFilters.year} · ${appliedFilters.dept}`;
      const file = `Promotion_${cleanFileSegment(appliedFilters.className)}_${cleanFileSegment(
        appliedFilters.section
      )}_${cleanFileSegment(appliedFilters.year)}.pdf`;
      await exportPromotionNoticePdf(file, institute.name, title, subtitle, rows, {
        isBangla: isBn,
      });
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setPdfBusy(false);
    }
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

  const handleOpenPromoteModal = (retainFailed = false) => {
    if (!canEdit || !appliedFilters) return;
    if (retainFailed) {
      const failedIds = scopedStudents
        .filter((s) => meritInputs[s.id]?.passed === false)
        .map((s) => s.id);
      if (failedIds.length === 0) {
        showToast('error', tx('No failed students found.', 'কোনো ফেল করা শিক্ষার্থী পাওয়া যায়নি।'));
        return;
      }
      setSelectedIds(new Set(failedIds));
      // Keep old roll for retained students if empty/0
      setMeritInputs((prev) => {
        const next = { ...prev };
        for (const s of scopedStudents) {
          if (failedIds.includes(s.id) && (!next[s.id]?.newRoll || next[s.id]?.newRoll === '0')) {
            next[s.id] = { ...(next[s.id] || { newRoll: '' }), newRoll: sanitizeDigitsOnly(s.roll || '') };
          }
        }
        return next;
      });
    } else if (selectedIds.size === 0) {
      return;
    }

    setRetainMode(retainFailed);
    setSendSms(false);
    setStudentGroupOverrides({});

    // Smart default next year & next class (or same class when retaining failed students)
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
    const targetClassName = retainFailed
      ? appliedFilters.className
      : curClassIdx >= 0 && curClassIdx + 1 < classOrder.length
      ? classOrder[curClassIdx + 1]
      : appliedFilters.className;

    const preferredCombo =
      combosForTarget.find(
        (c) =>
          c.className === targetClassName &&
          c.shift === appliedFilters.shift &&
          c.section === appliedFilters.section
      ) ||
      combosForTarget.find((c) => c.className === targetClassName) ||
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

  // Live roll validation inside table & modal
  const tableRollValidation = useMemo(() => {
    const rollMap: Record<string, string> = {};
    scopedStudents.forEach((s) => {
      rollMap[s.id] = meritInputs[s.id]?.newRoll ?? '';
    });
    return computeRollValidation(
      scopedStudents.filter((s) => selectedIds.has(s.id)),
      rollMap,
      new Set(),
      duplicateRollBlocked
    );
  }, [scopedStudents, meritInputs, selectedIds, duplicateRollBlocked]);

  const modalExistingTargetRolls = useMemo(() => {
    if (!selectedTargetCombo) return new Set<string>();
    return new Set(
      students
        .filter(
          (s) =>
            s.status === 'active' &&
            !selectedIds.has(s.id) &&
            s.academicYear === tYear &&
            s.department === tDept &&
            s.className === selectedTargetCombo.className &&
            s.shift === selectedTargetCombo.shift &&
            s.section === selectedTargetCombo.section
        )
        .map((s) => (s.roll || '').trim())
        .filter(Boolean)
    );
  }, [students, selectedIds, tYear, tDept, selectedTargetCombo]);

  const modalChosenStudents = useMemo(
    () => scopedStudents.filter((s) => selectedIds.has(s.id)),
    [scopedStudents, selectedIds]
  );

  const modalRollValidation = useMemo(() => {
    const rollMap: Record<string, string> = {};
    modalChosenStudents.forEach((s) => {
      rollMap[s.id] = meritInputs[s.id]?.newRoll ?? '';
    });
    return computeRollValidation(
      modalChosenStudents,
      rollMap,
      modalExistingTargetRolls,
      duplicateRollBlocked
    );
  }, [modalChosenStudents, meritInputs, modalExistingTargetRolls, duplicateRollBlocked]);

  const modalValidPhoneCount = useMemo(
    () =>
      modalChosenStudents.filter((s) => (s.guardianPhone || '').replace(/\D/g, '').length >= 6)
        .length,
    [modalChosenStudents]
  );

  const handleConfirmPromote = async () => {
    if (!canEdit || selectedIds.size === 0 || !selectedTargetCombo) return;

    const chosen = scopedStudents.filter((s) => selectedIds.has(s.id));
    if (chosen.length === 0) {
      showToast('error', tx('Select at least one student to promote.', 'অন্তত একজন শিক্ষার্থী নির্বাচন করুন।'));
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

    if (modalRollValidation.invalidIds.size > 0) {
      showToast(
        'error',
        tx(
          `${modalRollValidation.invalidIds.size} selected student(s) need a valid positive New Roll.`,
          `${modalRollValidation.invalidIds.size} জন শিক্ষার্থীর সঠিক নতুন রোল দিন।`
        )
      );
      return;
    }

    if (
      duplicateRollBlocked &&
      (modalRollValidation.duplicateInBatchIds.size > 0 ||
        modalRollValidation.conflictWithTargetIds.size > 0)
    ) {
      showToast(
        'error',
        tx(
          `Duplicate roll conflict detected in ${selectedTargetCombo.label}. Fix highlighted rolls first.`,
          `${selectedTargetCombo.label} শ্রেণিতে ডুপ্লিকেট রোল পাওয়া গেছে। আগে রোল সংশোধন করুন।`
        )
      );
      return;
    }

    setPromoting(true);
    setToast(null);
    try {
      const isSeniorTarget = isSeniorStreamClass(selectedTargetCombo.className);
      const defaultGroup = tGroup || getCommonGroupLabel(masterConfig.groups || []);

      // Group items by assigned stream when promoting to senior classes (Nine/Ten)
      const buckets = new Map<string, typeof items>();
      for (const it of items) {
        const g = isSeniorTarget ? studentGroupOverrides[it.studentId] || defaultGroup : defaultGroup;
        const arr = buckets.get(g) || [];
        arr.push(it);
        buckets.set(g, arr);
      }

      let latestStudents = students;
      let latestStats = institute.stats;
      let latestBatches = batches;

      for (const [grp, grpItems] of buckets.entries()) {
        const res = await promoteStudentsWithHistory(
          institute,
          currentUid,
          'with-merit',
          grpItems,
          {
            academicYear: tYear,
            session: tSession,
            department: tDept,
            className: selectedTargetCombo.className,
            shift: selectedTargetCombo.shift,
            section: selectedTargetCombo.section,
            group: grp,
          }
        );
        latestStudents = res.allStudents;
        latestStats = res.nextStats;
        latestBatches = res.batches;
      }

      onStudentsUpdated(latestStudents, latestStats);
      setBatches(latestBatches);

      let smsNote = '';
      if (sendSms) {
        const phones = chosen
          .map((s) => (s.guardianPhone || '').trim())
          .filter((p) => p.replace(/\D/g, '').length >= 6);
        if (phones.length > 0) {
          try {
            await dispatchSmsCampaign({
              institute,
              uid: currentUid,
              yearId: tYear,
              channel: institute.smsBalanceNonMasking > 0 ? 'non-masking' : 'masking',
              audienceLabel: `Promotion · ${selectedTargetCombo.className} (${selectedTargetCombo.section})`,
              phones,
              message: retainMode
                ? `Notice from ${institute.name}: Your ward will continue in ${selectedTargetCombo.className} (${selectedTargetCombo.section}) for session ${tYear}.`
                : `Congratulations! Promoted to ${selectedTargetCombo.className} (${selectedTargetCombo.section}), Year ${tYear}. - ${institute.name}`,
            });
            smsNote = tx(' SMS queued.', ' SMS পাঠানো হয়েছে।');
          } catch (smsErr) {
            smsNote = smsErr instanceof Error ? ` (${smsErr.message})` : '';
          }
        }
      }

      setSelectedIds(new Set());
      setPromoteModalOpen(false);
      setRetainMode(false);
      showToast(
        'success',
        tx(
          `${retainMode ? 'Retained' : 'Promoted'} ${chosen.length} student(s) to ${tYear} · ${selectedTargetCombo.label}.${smsNote}`,
          `${chosen.length} জন শিক্ষার্থীকে ${tYear} · ${selectedTargetCombo.label}-এ ${
            retainMode ? 'রাখা' : 'উত্তীর্ণ করা'
          } হয়েছে।${smsNote}`
        )
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Promotion failed.');
    } finally {
      setPromoting(false);
    }
  };

  const canConfirmPromote = Boolean(
    canEdit &&
      tYear &&
      tDept &&
      selectedTargetCombo &&
      tGroup &&
      selectedIds.size > 0 &&
      modalRollValidation.invalidIds.size === 0 &&
      (!duplicateRollBlocked ||
        (modalRollValidation.duplicateInBatchIds.size === 0 &&
          modalRollValidation.conflictWithTargetIds.size === 0))
  );

  const scopeLabel = appliedFilters
    ? `${appliedFilters.className} - ${appliedFilters.shift} - ${appliedFilters.section} (${appliedFilters.year})`
    : fComboKey
    ? fComboKey.split('|||').join(' - ')
    : undefined;

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <StudentPromoTabsBar
        activeMode="stu-promo-merit"
        stats={{
          scopeLabel,
          total: scopedStudents.length,
          selected: selectedIds.size,
          passed: resultsLoaded ? resultCounts.passed : undefined,
          failed: resultsLoaded ? resultCounts.failed : undefined,
          conditional: resultsLoaded ? resultCounts.conditional : undefined,
          historyCount: batches.length,
        }}
        onSwitchTab={onSwitchTab}
        onOpenHistory={() => setHistoryOpen(true)}
        onQuickFilter={(key) => {
          if (key === 'passed' || key === 'failed' || key === 'conditional') {
            setStatusFilter(key);
            setPage(1);
          }
        }}
      />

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
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#98d9cc]/80 bg-white space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-bold text-[#12343a]">
                    {tx('Records', 'মোট')}: {displayedStudents.length}
                    {statusFilter !== 'all' ? ` / ${scopedStudents.length}` : ''}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[#e1f5f0] text-[#075a54] text-[11.5px] font-semibold font-mono-num">
                    {selectedIds.size} {tx('selected', 'নির্বাচিত')}
                  </span>
                  {selectedFailedCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[11.5px] font-semibold">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      {tx(
                        `${selectedFailedCount} failed selected`,
                        `${selectedFailedCount} জন ফেল নির্বাচিত`
                      )}
                    </span>
                  )}
                  {tableRollValidation.duplicateInBatchIds.size > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11.5px] font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {tx(
                        `${tableRollValidation.duplicateInBatchIds.size} duplicate roll`,
                        `${tableRollValidation.duplicateInBatchIds.size}টি ডুপ্লিকেট রোল`
                      )}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={scopedStudents.length === 0}
                    onClick={handleExportExcel}
                    className="h-[36px] px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    disabled={scopedStudents.length === 0 || pdfBusy}
                    onClick={() => void handleExportPdf()}
                    className="h-[36px] px-3 rounded-lg border border-[#b9ddd5] bg-[#eef8f5] text-[#075a54] hover:bg-[#d8f3ec] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{pdfBusy ? '...' : tx('PDF Notice', 'PDF তালিকা')}</span>
                  </button>
                  {resultsLoaded && resultCounts.failed > 0 && (
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => handleOpenPromoteModal(true)}
                      className="h-[36px] px-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{tx('Retain Failed', 'ফেলদের রাখুন')} ({resultCounts.failed})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!canEdit || selectedIds.size === 0}
                    onClick={() => handleOpenPromoteModal(false)}
                    className="h-[36px] px-4 rounded-lg flex items-center justify-center gap-1.5 text-[13px] font-semibold text-white transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99]"
                    style={{
                      background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)',
                    }}
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>{tx('Promote', 'প্রমোশন')} ({selectedIds.size})</span>
                  </button>
                </div>
              </div>

              {/* Quick Filter Chips & 1-Click Roll Rules */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pt-2.5 border-t border-[#e1f5f0]">
                <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                  {(
                    [
                      { id: 'all', en: 'All', bn: 'সব', count: scopedStudents.length },
                      ...(resultsLoaded
                        ? [
                            { id: 'passed', en: 'Passed Only', bn: 'শুধু পাস', count: resultCounts.passed },
                            { id: 'failed', en: 'Failed', bn: 'ফেল', count: resultCounts.failed },
                            ...(resultCounts.conditional > 0
                              ? [
                                  {
                                    id: 'conditional',
                                    en: '1–2 Fail (Cond.)',
                                    bn: '১–২ বিষয়ে ফেল',
                                    count: resultCounts.conditional,
                                  },
                                ]
                              : []),
                          ]
                        : []),
                      {
                        id: 'unselected',
                        en: 'Unselected',
                        bn: 'অনির্বাচিত',
                        count: scopedStudents.length - selectedIds.size,
                      },
                    ] as Array<{ id: typeof statusFilter; en: string; bn: string; count: number }>
                  ).map((chip) => {
                    const active = statusFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => {
                          setStatusFilter(chip.id);
                          setPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#075a54] text-white border-[#075a54]'
                            : 'bg-[#f4fbf9] text-[#12343a] border-[#b9ddd5] hover:bg-[#e1f5f0]'
                        }`}
                      >
                        {tx(chip.en, chip.bn)}{' '}
                        <span className="opacity-80 font-mono-num">({chip.count})</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="inline-flex items-center gap-1 text-[#4c726d] font-semibold mr-0.5">
                    <ListOrdered className="w-3.5 h-3.5" />
                    {tx('Auto Roll:', 'রোল সেট:')}
                  </span>
                  {resultsLoaded && (
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => applyRollRule('merit')}
                      className="px-2 py-1 rounded-md border border-[#b9ddd5] bg-white hover:bg-[#e1f5f0] text-[#075a54] font-semibold cursor-pointer disabled:opacity-40"
                    >
                      {tx('By Merit', 'মেধাক্রম')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => applyRollRule('sequential')}
                    className="px-2 py-1 rounded-md border border-[#b9ddd5] bg-white hover:bg-[#e1f5f0] text-[#075a54] font-semibold cursor-pointer disabled:opacity-40"
                  >
                    {tx('1..N Seq', '১..N ক্রম')}
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => applyRollRule('old-roll')}
                    className="px-2 py-1 rounded-md border border-[#b9ddd5] bg-white hover:bg-[#e1f5f0] text-[#075a54] font-semibold cursor-pointer disabled:opacity-40"
                  >
                    {tx('Keep Old', 'পুরনো রোল')}
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => applyRollRule('alpha')}
                    className="px-2 py-1 rounded-md border border-[#b9ddd5] bg-white hover:bg-[#e1f5f0] text-[#075a54] font-semibold cursor-pointer disabled:opacity-40"
                  >
                    {tx('A–Z', 'নাম (A–Z)')}
                  </button>
                </div>
              </div>
            </div>

            {/* Horizontally Scrollable Table */}
            <div className="overflow-x-auto">
              <div className="min-w-[1440px] w-full flex flex-col">
                {/* Table Header */}
                <div
                  className="flex flex-row items-stretch min-h-[42px] overflow-hidden"
                  style={{
                    background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)',
                  }}
                >
                  <div className="flex-[0_0_52px] min-w-[52px] px-2 flex items-center justify-center">
                    <CheckBox
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      onDarkHeader
                      ariaLabel="Select all students"
                    />
                  </div>
                  <div className="flex-[0_0_62px] min-w-[62px] px-2 flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('SL', 'ক্রম')}
                  </div>
                  <div className="flex-[115_0_115px] min-w-[115px] px-3 flex items-center justify-start text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('Student ID', 'আইডি')}
                  </div>
                  <div className="flex-[190_0_190px] min-w-[190px] px-3 flex items-center justify-start text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('Student Name', 'শিক্ষার্থীর নাম')}
                  </div>
                  <div className="flex-[90_0_90px] min-w-[90px] px-2 flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('Old Roll', 'পুরনো রোল')}
                  </div>
                  <div className="flex-[130_0_130px] min-w-[130px] px-2 flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('Result / GPA', 'ফলাফল / GPA')}
                  </div>
                  <div className="flex-[140_0_140px] min-w-[140px] px-3 flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('New Roll', 'নতুন রোল')}
                  </div>
                  <div className="flex-[95_0_95px] min-w-[95px] px-2 flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('Gender', 'লিঙ্গ')}
                  </div>
                  <div className="flex-[105_0_105px] min-w-[105px] px-2 flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('Religion', 'ধর্ম')}
                  </div>
                  <div className="flex-[110_0_110px] min-w-[110px] px-2 flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('Session', 'সেশন')}
                  </div>
                  <div className="flex-[115_0_115px] min-w-[115px] px-2 flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('Group', 'বিভাগ')}
                  </div>
                  <div className="flex-[120_0_120px] min-w-[120px] px-2 flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8]">
                    {tx('Phone', 'মোবাইল')}
                  </div>
                </div>

                {/* Table Body */}
                {pageStudents.length === 0 ? (
                  <div className="py-12 px-4 text-center text-[13.5px] text-[#6b8b87] bg-white">
                    {tx(
                      'No students match the current filter.',
                      'বর্তমান ফিল্টারে কোনো শিক্ষার্থী পাওয়া যায়নি।'
                    )}
                  </div>
                ) : (
                  pageStudents.map((s, idx) => {
                    const serial = (safePage - 1) * rowsPerPage + idx + 1;
                    const isSelected = selectedIds.has(s.id);
                    const meta = meritInputs[s.id];
                    const rollValue = meta?.newRoll ?? '';
                    const isAlt = idx % 2 === 1;
                    const hasDup = isSelected && tableRollValidation.duplicateInBatchIds.has(s.id);
                    const hasInvalid = isSelected && tableRollValidation.invalidIds.has(s.id);
                    return (
                      <div
                        key={s.id}
                        className={`flex flex-row items-stretch min-h-[54px] border-t border-[#c5ebe2] transition-colors ${
                          isSelected
                            ? meta?.passed === false
                              ? 'bg-rose-50/75'
                              : 'bg-[#d8f3ec]'
                            : isAlt
                            ? 'bg-[#e1f5f0]/50 hover:bg-[#e5f8f4]/40'
                            : 'bg-white hover:bg-[#e5f8f4]/40'
                        }`}
                      >
                        <div className="flex-[0_0_52px] min-w-[52px] px-2 flex items-center justify-center">
                          <CheckBox
                            checked={isSelected}
                            onChange={() => toggleSelectOne(s.id)}
                            ariaLabel={`Select ${s.name}`}
                          />
                        </div>
                        <div className="flex-[0_0_62px] min-w-[62px] px-2 flex items-center justify-center text-[13px] font-medium text-[#12343a] font-mono-num">
                          {serial}
                        </div>
                        <div className="flex-[115_0_115px] min-w-[115px] px-3 flex items-center justify-start text-[12.5px] font-medium text-[#12343a] truncate font-mono-num">
                          {s.studentCode || '-'}
                        </div>
                        <div className="flex-[190_0_190px] min-w-[190px] px-3 flex flex-col justify-center">
                          <span className="text-[13px] font-semibold text-[#12343a] truncate">
                            {s.name || '-'}
                          </span>
                          {s.nameBn && (
                            <span className="text-[11px] text-[#4c726d] truncate">{s.nameBn}</span>
                          )}
                        </div>
                        <div className="flex-[90_0_90px] min-w-[90px] px-2 flex items-center justify-center text-[13px] text-[#12343a] font-mono-num">
                          {s.roll || '-'}
                        </div>
                        <div className="flex-[130_0_130px] min-w-[130px] px-2 flex items-center justify-center">
                          {meta?.passed === true ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                              <span>{meta.letterGrade || 'PASS'}</span>
                              {meta.gpa && <span className="font-mono-num">({meta.gpa})</span>}
                              {meta.merit ? (
                                <span className="text-emerald-600 font-mono-num">#{meta.merit}</span>
                              ) : null}
                            </span>
                          ) : meta?.passed === false ? (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                                (meta.failedSubjects || 0) <= 2
                                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                                  : 'bg-rose-50 border-rose-200 text-rose-700'
                              }`}
                            >
                              <span>{meta.letterGrade || 'F'}</span>
                              <span>
                                {(meta.failedSubjects || 0) > 0
                                  ? `${meta.failedSubjects}F`
                                  : tx('Fail', 'ফেল')}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[11.5px] text-[#86aaa6]">—</span>
                          )}
                        </div>
                        <div className="flex-[140_0_140px] min-w-[140px] px-3 py-2 flex items-center justify-center">
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="New Roll"
                            value={rollValue}
                            disabled={!canEdit}
                            onChange={(e) => handleNewRollChange(s.id, e.target.value)}
                            className={`h-[34px] w-full rounded-lg px-2.5 border bg-white text-[13.5px] text-center font-semibold font-mono-num text-[#12343a] placeholder:text-[#94a3b8] outline-none transition-colors disabled:opacity-60 ${
                              hasDup || hasInvalid
                                ? 'border-rose-400 bg-rose-50 focus:border-rose-500 focus:ring-2 focus:ring-rose-200'
                                : 'border-[#b9ddd5] focus:border-[#0f8f7f] focus:ring-2 focus:ring-[#5dcbbb]/20'
                            }`}
                          />
                        </div>
                        <div className="flex-[95_0_95px] min-w-[95px] px-2 flex items-center justify-center text-[12.5px] text-[#12343a]">
                          {s.gender || '-'}
                        </div>
                        <div className="flex-[105_0_105px] min-w-[105px] px-2 flex items-center justify-center text-[12.5px] text-[#12343a]">
                          {s.religion || '-'}
                        </div>
                        <div className="flex-[110_0_110px] min-w-[110px] px-2 flex items-center justify-center text-[12.5px] text-[#12343a]">
                          {s.session || 'N/A'}
                        </div>
                        <div className="flex-[115_0_115px] min-w-[115px] px-2 flex items-center justify-center text-[12.5px] text-[#12343a]">
                          {s.group || 'Common'}
                        </div>
                        <div className="flex-[120_0_120px] min-w-[120px] px-2 flex items-center justify-center text-[12px] text-[#12343a] font-mono-num">
                          {s.guardianPhone || '-'}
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
              className="w-full max-w-[620px] max-h-[90vh] overflow-y-auto bg-white rounded-[14px] border border-[#b9ddd5] shadow-[0_20px_50px_rgba(3,49,47,0.22)]"
            >
              <div
                className="px-5 py-4 rounded-t-[13px] flex items-center justify-between sticky top-0 z-10"
                style={{
                  background: retainMode
                    ? 'linear-gradient(90deg, #78350f 0%, #b45309 100%)'
                    : 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)',
                }}
              >
                <h3 className="text-[15px] font-semibold text-white">
                  {retainMode
                    ? tx(
                        `Retain Failed Students (${selectedIds.size})`,
                        `ফেল করা শিক্ষার্থীদের একই শ্রেণিতে রাখুন (${selectedIds.size})`
                      )
                    : tx(
                        `Promote Selected Students (${selectedIds.size})`,
                        `নির্বাচিত শিক্ষার্থীদের প্রমোশন (${selectedIds.size})`
                      )}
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
                {/* Before -> After Live Comparison Card */}
                {appliedFilters && (
                  <div className="rounded-xl border border-[#b9ddd5] bg-[#eef8f5]/80 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#12343a]">
                        <span className="px-2 py-0.5 rounded bg-white border border-[#b9ddd5]">
                          {appliedFilters.className}-{appliedFilters.shift}-{appliedFilters.section} ({appliedFilters.year})
                        </span>
                        <ArrowRight className="w-4 h-4 text-[#0f8f7f]" />
                        <span className="px-2 py-0.5 rounded bg-[#075a54] text-white">
                          {selectedTargetCombo ? `${selectedTargetCombo.label} (${tYear})` : tx('Select target', 'গন্তব্য বাছাই করুন')}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-white border border-[#b9ddd5] text-[#075a54] font-bold font-mono-num text-[11.5px]">
                        {tx('Roll', 'রোল')}: {modalRollValidation.rollRangeLabel}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#4c726d]">
                      <span>
                        {tx('Moving', 'যাচ্ছে')}: <strong className="text-[#12343a]">{selectedIds.size}</strong>
                      </span>
                      <span>·</span>
                      <span>
                        {tx('Existing in target', 'টার্গেটে আছে')}:{' '}
                        <strong className="text-[#12343a]">{modalExistingTargetRolls.size}</strong>
                      </span>
                      <span>·</span>
                      <span>
                        {tx('After total', 'মোট হবে')}:{' '}
                        <strong className="text-[#075a54]">
                          {modalExistingTargetRolls.size + selectedIds.size}
                        </strong>
                      </span>
                    </div>

                    {selectedFailedCount > 0 && !retainMode && (
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11.5px] font-semibold">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {tx(
                            `Warning: ${selectedFailedCount} failed student(s) are included in this promotion.`,
                            `সতর্কতা: এই প্রমোশনে ${selectedFailedCount} জন ফেল করা শিক্ষার্থী নির্বাচিত আছে।`
                          )}
                        </span>
                      </div>
                    )}

                    {(modalRollValidation.invalidIds.size > 0 ||
                      modalRollValidation.duplicateInBatchIds.size > 0 ||
                      modalRollValidation.conflictWithTargetIds.size > 0) && (
                      <div className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11.5px] font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          {modalRollValidation.invalidIds.size > 0 &&
                            `${modalRollValidation.invalidIds.size} missing/invalid roll(s). `}
                          {modalRollValidation.duplicateInBatchIds.size > 0 &&
                            `${modalRollValidation.duplicateInBatchIds.size} duplicate roll(s) in selection. `}
                          {modalRollValidation.conflictWithTargetIds.size > 0 &&
                            `${modalRollValidation.conflictWithTargetIds.size} roll(s) already exist in target class.`}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <TealSelect
                    label={tx('Target Academic Year', 'লক্ষ্য শিক্ষাবর্ষ')}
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
                    label={tx('Session', 'সেশন')}
                    required
                    value={tSession}
                    placeholder="Select Session"
                    options={sessionOptions}
                    clearable={false}
                    onChange={setTSession}
                  />

                  <TealSelect
                    label={tx('Department', 'বিভাগ/ডিপার্টমেন্ট')}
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
                    label={tx('Class-Shift-Section', 'শ্রেণি-শিফট-শাখা')}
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
                    label={tx('Default Group', 'ডিফল্ট বিভাগ (Group)')}
                    required
                    value={tGroup}
                    placeholder="Select Group"
                    options={targetGroupOptions}
                    disabled={!selectedTargetCombo}
                    clearable={false}
                    onChange={setTGroup}
                  />
                  {selectedTargetCombo && isSeniorStreamClass(selectedTargetCombo.className) && (
                    <div className="mt-2.5 rounded-xl border border-[#b9ddd5] bg-[#f4fbf9] p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11.5px] font-semibold text-[#075a54]">
                          {tx(
                            'Per-student Group Switcher (Nine/Ten)',
                            'শিক্ষার্থীভিত্তিক বিভাগ নির্বাচন (নবম/দশম)'
                          )}
                        </span>
                        <div className="flex items-center gap-1">
                          {SENIOR_STREAM_GROUPS.map((g) => (
                            <button
                              key={g}
                              type="button"
                              onClick={() => {
                                const next: Record<string, string> = {};
                                modalChosenStudents.forEach((s) => {
                                  next[s.id] = g;
                                });
                                setTGroup(g);
                                setStudentGroupOverrides(next);
                              }}
                              className="px-2 py-0.5 rounded text-[10.5px] font-semibold border border-[#b9ddd5] bg-white hover:bg-[#e1f5f0] text-[#075a54] cursor-pointer"
                            >
                              {tx('All', 'সব')} {g === 'Business Studies' ? 'Bus.' : g}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="max-h-[150px] overflow-y-auto divide-y divide-[#d8f3ec] rounded-lg border border-[#b9ddd5] bg-white">
                        {modalChosenStudents.map((s) => (
                          <div
                            key={s.id}
                            className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[12px]"
                          >
                            <span className="truncate font-medium text-[#12343a]">
                              #{meritInputs[s.id]?.newRoll || '-'} · {s.name}
                            </span>
                            <select
                              value={studentGroupOverrides[s.id] || tGroup || 'Science'}
                              onChange={(e) =>
                                setStudentGroupOverrides((prev) => ({
                                  ...prev,
                                  [s.id]: e.target.value,
                                }))
                              }
                              className="h-7 rounded border border-[#b9ddd5] bg-[#f4fbf9] px-1.5 text-[11.5px] font-semibold text-[#075a54] outline-none"
                            >
                              {SENIOR_STREAM_GROUPS.map((g) => (
                                <option key={g} value={g}>
                                  {g}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Optional Guardian SMS Toggle */}
                <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-[#b9ddd5] bg-[#f4fbf9] cursor-pointer">
                  <div className="flex items-center gap-2 min-w-0">
                    <MessageSquare className="w-4 h-4 text-[#0f8f7f] shrink-0" />
                    <div className="text-[12px] min-w-0">
                      <div className="font-semibold text-[#12343a]">
                        {tx('Notify guardians via SMS', 'অভিভাবকদের SMS পাঠান (ঐচ্ছিক)')}
                      </div>
                      <div className="text-[11px] text-[#4c726d]">
                        {modalValidPhoneCount} {tx('valid phone(s)', 'টি সঠিক মোবাইল নম্বর')}
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={sendSms}
                    onChange={(e) => setSendSms(e.target.checked)}
                    className="w-4 h-4 accent-[#0f8f7f] cursor-pointer shrink-0"
                  />
                </label>

                <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[#e1f5f0]">
                  <button
                    type="button"
                    disabled={promoting}
                    onClick={() => setPromoteModalOpen(false)}
                    className="h-[40px] px-4 rounded-[8px] border border-[#b9ddd5] bg-white text-[13.5px] font-semibold text-[#12343a] hover:bg-[#eef8f5] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {tx('Cancel', 'বাতিল')}
                  </button>
                  <button
                    type="button"
                    disabled={!canConfirmPromote || promoting}
                    onClick={() => void handleConfirmPromote()}
                    className="h-[40px] px-5 rounded-[8px] text-[13.5px] font-semibold text-white transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{
                      background: retainMode
                        ? 'linear-gradient(135deg, #d97706 0%, #92400e 100%)'
                        : 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)',
                    }}
                  >
                    {promoting
                      ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                      : retainMode
                      ? tx('Confirm Retain', 'নিশ্চিত করুন')
                      : tx('Confirm Promote', 'প্রমোশন নিশ্চিত করুন')}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <PromotionHistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        instituteName={institute.name}
        batches={batches}
        onRevertBatch={onSwitchTab ? () => onSwitchTab('stu-promo-pushback') : undefined}
      />
    </div>
  );
};
