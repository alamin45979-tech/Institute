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
import { getStudentIndexMeta, promoteStudentsWithHistory } from '../services/studentService';
import { dispatchSmsCampaign } from '../services/utilitiesService';
import { PromotionHistoryModal } from './PromotionHistoryModal';
import { StudentPromoTabsBar } from './StudentPromoTabsBar';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  InstituteStats,
  StudentPromotionBatch,
  StudentRecord,
} from '../types/portal';

interface StudentPromoWithoutMeritPageProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig?: ClassMappingsPayload;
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
  department: string;
  className: string;
  shift: string;
  section: string;
}

const ROWS_OPTIONS: SelectOption[] = [
  { value: '10', label: '10' },
  { value: '15', label: '15' },
  { value: '25', label: '25' },
  { value: '50', label: '50' },
  { value: '100', label: '100' },
];

const SENIOR_STREAM_GROUPS = ['Science', 'Business Studies', 'Humanities'];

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
            className={`absolute left-0 right-0 z-50 bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_28px_rgba(3,49,47,0.14)] max-h-[240px] overflow-y-auto py-1 ${
              openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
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

export const StudentPromoWithoutMeritPage: React.FC<StudentPromoWithoutMeritPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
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
  const [fComboKey, setFComboKey] = useState<string>(savedFilter?.comboKey || '');
  const [appliedFilters, setAppliedFilters] = useState<{
    year: string;
    className: string;
    shift: string;
    section: string;
    department: string;
  } | null>(null);

  // Editable New Roll map keyed by student.id
  const [newRolls, setNewRolls] = useState<Record<string, string>>({});

  // Table state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState<number>(1);
  const [rowsPerPage, setRowsPerPage] = useState<number>(25);

  // History batches & exports
  const [batches, setBatches] = useState<StudentPromotionBatch[]>([]);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [pdfBusy, setPdfBusy] = useState<boolean>(false);

  // Promote Destination Modal state
  const [promoteModalOpen, setPromoteModalOpen] = useState<boolean>(false);
  const [tYear, setTYear] = useState<string>(defaultYear);
  const [tSession, setTSession] = useState<string>(masterConfig.sessions?.[0] || 'N/A');
  const [tDept, setTDept] = useState<string>('');
  const [tComboKey, setTComboKey] = useState<string>('');
  const [tGroup, setTGroup] = useState<string>('');
  const [studentGroupOverrides, setStudentGroupOverrides] = useState<Record<string, string>>({});
  const [sendSms, setSendSms] = useState<boolean>(false);
  const [promoting, setPromoting] = useState<boolean>(false);

  // Inline toast feedback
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
      dept: savedFilter?.dept || '',
      comboKey: fComboKey,
    });
  }, [institute.id, fYear, fComboKey, savedFilter?.dept]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Helper to build Class-Shift-Section combos from mappingsConfig?.rows + students + fallback
  const buildCombos = (year: string, dept?: string): PlacementCombo[] => {
    const map = new Map<string, PlacementCombo>();
    const addCombo = (department: string, className: string, shift: string, section: string) => {
      if (!className) return;
      const d = department || masterConfig.departments?.[0] || 'School';
      const sh = shift || 'Day';
      const sec = section || 'A';
      const key = `${className}|||${sh}|||${sec}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          label: `${className} - ${sh} - ${sec}`,
          department: d,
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
        addCombo(row.department || '', row.className, shiftName, sec);
      }
    }

    students.forEach((s) => {
      if (year && s.academicYear !== year) return;
      if (dept && s.department !== dept) return;
      addCombo(s.department, s.className, s.shift, s.section);
    });

    if (map.size === 0) {
      const fallbackDept = dept || masterConfig.departments?.[0] || 'School';
      const classes = masterConfig.classes || [];
      const shifts = masterConfig.shifts || ['Day'];
      const sections = masterConfig.sections || ['A'];
      classes.forEach((cls) => {
        shifts.forEach((sh) => {
          sections.forEach((sec) => addCombo(fallbackDept, cls, sh, sec));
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

  // Department options (for modal)
  const deptOptions = useMemo<SelectOption[]>(() => {
    const set = new Set<string>(masterConfig.departments || []);
    students.forEach((s) => {
      if (s.department) set.add(s.department);
    });
    return Array.from(set).map((d) => ({ value: d, label: d }));
  }, [masterConfig.departments, students]);

  // Source Class-Shift-Section combos (across all departments for selected year)
  const comboList = useMemo<PlacementCombo[]>(
    () => buildCombos(fYear),
    [fYear, mappingsConfig, masterConfig, students]
  );

  const comboOptions = useMemo<SelectOption[]>(
    () => comboList.map((c) => ({ value: c.key, label: c.label })),
    [comboList]
  );

  const handleYearChange = (nextYear: string) => {
    setFYear(nextYear);
    setFComboKey('');
  };

  const canSearch = Boolean(fYear && fComboKey);

  const handleSearch = () => {
    if (!canSearch) return;
    const combo = comboList.find((c) => c.key === fComboKey);
    if (!combo) return;

    const targetStudents = students
      .filter(
        (s) =>
          s.status === 'active' &&
          s.academicYear === fYear &&
          s.className === combo.className &&
          s.shift === combo.shift &&
          s.section === combo.section
      )
      .sort(sortByRollThenName);

    // Pre-fill each student's New Roll with their Current Roll (exact HTML snapshot behavior)
    const nextRolls: Record<string, string> = {};
    for (const s of targetStudents) {
      nextRolls[s.id] = sanitizeDigitsOnly(s.roll || '');
    }

    setNewRolls(nextRolls);
    setSelectedIds(new Set());
    setAppliedFilters({
      year: fYear,
      className: combo.className,
      shift: combo.shift,
      section: combo.section,
      department: combo.department,
    });
    setPage(1);
    setToast(null);
  };

  // Active students matching applied filters
  const scopedStudents = useMemo<StudentRecord[]>(() => {
    if (!appliedFilters) return [];
    return students
      .filter(
        (s) =>
          s.status === 'active' &&
          s.academicYear === appliedFilters.year &&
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
    setNewRolls((prev) => ({
      ...prev,
      [studentId]: sanitizeDigitsOnly(raw),
    }));
  };

  // 1-Click Auto Roll Assignment Rules
  const applyRollRule = (rule: 'sequential' | 'old-roll' | 'alpha') => {
    if (scopedStudents.length === 0) return;
    setNewRolls((prev) => {
      const next = { ...prev };
      const target =
        selectedIds.size > 0 ? scopedStudents.filter((s) => selectedIds.has(s.id)) : scopedStudents;
      if (rule === 'old-roll') {
        target.forEach((s) => {
          next[s.id] = sanitizeDigitsOnly(s.roll || '');
        });
      } else if (rule === 'sequential') {
        target.forEach((s, i) => {
          next[s.id] = String(i + 1);
        });
      } else if (rule === 'alpha') {
        [...target]
          .sort((a, b) => a.name.localeCompare(b.name))
          .forEach((s, i) => {
            next[s.id] = String(i + 1);
          });
      }
      return next;
    });
    showToast(
      'success',
      rule === 'sequential'
        ? tx('Applied sequential rolls (1..N).', '১ থেকে ক্রমানুসারে রোল বসানো হয়েছে।')
        : rule === 'alpha'
        ? tx('Applied alphabetical (A–Z) rolls.', 'নাম অনুযায়ী (A–Z) রোল বসানো হয়েছে।')
        : tx('Copied current rolls to New Roll.', 'পুরনো রোল নতুন রোলে কপি করা হয়েছে।')
    );
  };

  // Export Notice Copy (Excel & PDF)
  const buildNoticeRows = (): PromotionNoticeRow[] =>
    scopedStudents.map((s, idx) => ({
      sl: idx + 1,
      studentCode: s.studentCode || '-',
      studentName: s.name || '-',
      oldRoll: s.roll || '-',
      newRoll: newRolls[s.id] || s.roll || '-',
      group: s.group || 'Common',
      gpa: '-',
      letterGrade: '-',
      merit: '-',
      status: selectedIds.has(s.id) ? 'Selected' : '-',
    }));

  const handleExportExcel = () => {
    if (!appliedFilters) return;
    const rows = buildNoticeRows();
    const title = `Promotion List (Without Merit) - ${appliedFilters.className}-${appliedFilters.shift}-${appliedFilters.section}`;
    const subtitle = `Academic Year: ${appliedFilters.year} · Department: ${appliedFilters.department}`;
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
        ? `শ্রেণি উত্তীর্ণ তালিকা (মেধাক্রম ছাড়া) - ${appliedFilters.className}-${appliedFilters.shift}-${appliedFilters.section}`
        : `Promotion Notice (Without Merit) - ${appliedFilters.className}-${appliedFilters.shift}-${appliedFilters.section}`;
      const subtitle = `${isBn ? 'শিক্ষাবর্ষ' : 'Academic Year'}: ${appliedFilters.year} · ${appliedFilters.department}`;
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
    () => buildCombos(tYear, tDept || undefined),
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
    const sortedYears = [...yearOptions.map((y) => y.value)].sort((a, b) => a.localeCompare(b));
    const curYearIdx = sortedYears.indexOf(appliedFilters.year);
    const nextYear =
      curYearIdx >= 0 && curYearIdx + 1 < sortedYears.length
        ? sortedYears[curYearIdx + 1]
        : appliedFilters.year;

    const initialDept = appliedFilters.department || masterConfig.departments?.[0] || 'School';
    setTYear(nextYear);
    setTSession(masterConfig.sessions?.[0] || 'N/A');
    setTDept(initialDept);

    const combosForTarget = buildCombos(nextYear, initialDept);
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
    setStudentGroupOverrides({});
    setSendSms(false);
    setPromoteModalOpen(true);
  };

  const duplicateRollBlocked = (masterConfig.generalConfig?.duplicateRollAllow || 'no') === 'no';

  const tableRollValidation = useMemo(() => {
    const rollMap: Record<string, string> = {};
    scopedStudents.forEach((s) => {
      rollMap[s.id] = newRolls[s.id] !== undefined ? newRolls[s.id] : s.roll || '';
    });
    return computeRollValidation(
      scopedStudents.filter((s) => selectedIds.has(s.id)),
      rollMap,
      new Set(),
      duplicateRollBlocked
    );
  }, [scopedStudents, newRolls, selectedIds, duplicateRollBlocked]);

  const modalChosenStudents = useMemo(
    () => scopedStudents.filter((s) => selectedIds.has(s.id)),
    [scopedStudents, selectedIds]
  );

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

  const modalRollValidation = useMemo(() => {
    const rollMap: Record<string, string> = {};
    modalChosenStudents.forEach((s) => {
      rollMap[s.id] = newRolls[s.id] !== undefined ? newRolls[s.id] : s.roll || '';
    });
    return computeRollValidation(
      modalChosenStudents,
      rollMap,
      modalExistingTargetRolls,
      duplicateRollBlocked
    );
  }, [modalChosenStudents, newRolls, modalExistingTargetRolls, duplicateRollBlocked]);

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
      const raw = newRolls[s.id] !== undefined ? newRolls[s.id] : s.roll;
      const newRoll = sanitizeDigitsOnly(raw || '').trim();
      return { studentId: s.id, newRoll };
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
          'without-merit',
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
              message: `Congratulations! Promoted to ${selectedTargetCombo.className} (${selectedTargetCombo.section}), Year ${tYear}. - ${institute.name}`,
            });
            smsNote = tx(' SMS queued.', ' SMS পাঠানো হয়েছে।');
          } catch (smsErr) {
            smsNote = smsErr instanceof Error ? ` (${smsErr.message})` : '';
          }
        }
      }

      setSelectedIds(new Set());
      setPromoteModalOpen(false);
      showToast(
        'success',
        tx(
          `Promoted ${chosen.length} student(s) to ${tYear} · ${selectedTargetCombo.label}.${smsNote}`,
          `${chosen.length} জন শিক্ষার্থীকে ${tYear} · ${selectedTargetCombo.label}-এ উত্তীর্ণ করা হয়েছে।${smsNote}`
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
        activeMode="stu-promo-without"
        stats={{
          scopeLabel,
          total: scopedStudents.length,
          selected: selectedIds.size,
          historyCount: batches.length,
        }}
        onSwitchTab={onSwitchTab}
        onOpenHistory={() => setHistoryOpen(true)}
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
            Promotion: Without Merit
          </span>
        </div>

        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px]">
          <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[24px] px-[16px] pb-[10px]">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect
                  label="Academic Year"
                  value={fYear}
                  placeholder="Select Academic Year"
                  options={yearOptions}
                  clearable
                  onChange={handleYearChange}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Class-Shift-Section"
                  value={fComboKey}
                  placeholder="Select Class-Shift-Section"
                  options={comboOptions}
                  clearable
                  onChange={setFComboKey}
                />
              </div>

              <div className="lg:mt-[27px] mb-[14px]">
                <button
                  type="button"
                  disabled={!canSearch}
                  onClick={handleSearch}
                  className="w-full min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-2 text-[14px] font-semibold text-white transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed active:scale-[0.99]"
                  style={{
                    background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M20 20L16 16" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>Search</span>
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
            Please select Academic Year and Class-Shift-Section to search for students
          </p>
        </div>
      ) : (
        /* Card 2 — Main Table Card */
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px] mt-[16px]">
          <div className="bg-white border border-[#98d9cc]/90 rounded-[16px] overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
            {/* Top Bar */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#98d9cc]/80 bg-white space-y-2.5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-bold text-[#12343a]">
                    {tx('Total records', 'মোট')}: {totalCount}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[#e1f5f0] text-[#075a54] text-[11.5px] font-semibold font-mono-num">
                    {selectedIds.size} {tx('selected', 'নির্বাচিত')}
                  </span>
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
                  <button
                    type="button"
                    disabled={!canEdit || selectedIds.size === 0}
                    onClick={handleOpenPromoteModal}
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

              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#e1f5f0] text-[11px]">
                <span className="inline-flex items-center gap-1 text-[#4c726d] font-semibold mr-0.5">
                  <ListOrdered className="w-3.5 h-3.5" />
                  {tx('Auto Roll:', 'রোল সেট:')}
                </span>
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
                  onClick={() => applyRollRule('sequential')}
                  className="px-2 py-1 rounded-md border border-[#b9ddd5] bg-white hover:bg-[#e1f5f0] text-[#075a54] font-semibold cursor-pointer disabled:opacity-40"
                >
                  {tx('1..N Seq', '১..N ক্রম')}
                </button>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => applyRollRule('alpha')}
                  className="px-2 py-1 rounded-md border border-[#b9ddd5] bg-white hover:bg-[#e1f5f0] text-[#075a54] font-semibold cursor-pointer disabled:opacity-40"
                >
                  {tx('By Name (A–Z)', 'নাম (A–Z)')}
                </button>
              </div>
            </div>

            {/* Horizontally Scrollable Table (Exact 12 Columns) */}
            <div className="overflow-x-auto">
              <div className="min-w-[1522px] w-full flex flex-col">
                {/* Table Header */}
                <div
                  className="flex flex-row items-stretch min-h-[42px] overflow-hidden"
                  style={{
                    background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)',
                  }}
                >
                  <div className="flex-[0_0_56px] min-w-[56px] px-2 flex items-center justify-center border-r border-white/10">
                    <CheckBox
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      onDarkHeader
                      ariaLabel="Select all students"
                    />
                  </div>
                  <div className="flex-[0_0_76px] min-w-[76px] px-3 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10">
                    SL
                  </div>
                  <div className="flex-[130_0_130px] min-w-[130px] px-4 flex items-center justify-start text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10">
                    Student ID
                  </div>
                  <div className="flex-[180_0_180px] min-w-[180px] px-4 flex items-center justify-start text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10">
                    Student Name
                  </div>
                  <div className="flex-[130_0_130px] min-w-[130px] px-4 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10">
                    Current Roll
                  </div>
                  <div className="flex-[170_0_170px] min-w-[170px] px-4 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10">
                    New Roll (editable)
                  </div>
                  <div className="flex-[110_0_110px] min-w-[110px] px-4 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10">
                    Gender
                  </div>
                  <div className="flex-[120_0_120px] min-w-[120px] px-4 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10">
                    Religion
                  </div>
                  <div className="flex-[130_0_130px] min-w-[130px] px-4 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10">
                    Session
                  </div>
                  <div className="flex-[120_0_120px] min-w-[120px] px-4 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10">
                    Category
                  </div>
                  <div className="flex-[120_0_120px] min-w-[120px] px-4 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] border-r border-white/10">
                    Group
                  </div>
                  <div className="flex-[160_0_160px] min-w-[160px] px-4 flex items-center justify-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Guardian Mobile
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
                    const rollValue = newRolls[s.id] !== undefined ? newRolls[s.id] : s.roll || '';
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
                        <div className="flex-[0_0_56px] min-w-[56px] px-2 flex items-center justify-center border-r border-[#c5ebe2]">
                          <CheckBox
                            checked={isSelected}
                            onChange={() => toggleSelectOne(s.id)}
                            ariaLabel={`Select ${s.name}`}
                          />
                        </div>
                        <div className="flex-[0_0_76px] min-w-[76px] px-3 flex items-center justify-center text-[13px] text-[#12343a] border-r border-[#c5ebe2]">
                          {serial}
                        </div>
                        <div className="flex-[130_0_130px] min-w-[130px] px-4 flex items-center justify-start text-[13px] text-[#12343a] truncate border-r border-[#c5ebe2]">
                          {s.studentCode || '-'}
                        </div>
                        <div className="flex-[180_0_180px] min-w-[180px] px-4 flex items-center justify-start text-[13px] text-[#12343a] truncate border-r border-[#c5ebe2]">
                          {s.name || '-'}
                        </div>
                        <div className="flex-[130_0_130px] min-w-[130px] px-4 flex items-center justify-center text-[13px] text-[#12343a] border-r border-[#c5ebe2]">
                          {s.roll || '-'}
                        </div>
                        <div className="flex-[170_0_170px] min-w-[170px] px-4 py-2 flex items-center justify-center border-r border-[#c5ebe2]">
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="New Roll"
                            value={rollValue}
                            disabled={!canEdit}
                            onChange={(e) => handleNewRollChange(s.id, e.target.value)}
                            className={`h-[36px] w-full rounded-lg px-[10.5px] border bg-white text-[14px] text-center font-semibold font-mono-num text-[#12343a] placeholder:text-[#64748b] outline-none transition-colors disabled:opacity-60 ${
                              isSelected &&
                              (tableRollValidation.duplicateInBatchIds.has(s.id) ||
                                tableRollValidation.invalidIds.has(s.id))
                                ? 'border-rose-400 bg-rose-50 focus:border-rose-500 focus:ring-2 focus:ring-rose-200'
                                : 'border-[#b9ddd5] focus:border-[#0f8f7f] focus:ring-2 focus:ring-[#5dcbbb]/20'
                            }`}
                            style={{
                              boxShadow:
                                'rgba(18, 18, 23, 0.05) 0px 1px 2px, rgba(18, 18, 23, 0.03) 0px 1px 2px',
                            }}
                          />
                        </div>
                        <div className="flex-[110_0_110px] min-w-[110px] px-4 flex items-center justify-center text-[13px] text-[#12343a] border-r border-[#c5ebe2]">
                          {s.gender || '-'}
                        </div>
                        <div className="flex-[120_0_120px] min-w-[120px] px-4 flex items-center justify-center text-[13px] text-[#12343a] border-r border-[#c5ebe2]">
                          {s.religion || '-'}
                        </div>
                        <div className="flex-[130_0_130px] min-w-[130px] px-4 flex items-center justify-center text-[13px] text-[#12343a] border-r border-[#c5ebe2]">
                          {s.session || 'N/A'}
                        </div>
                        <div className="flex-[120_0_120px] min-w-[120px] px-4 flex items-center justify-center text-[13px] text-[#12343a] border-r border-[#c5ebe2]">
                          {s.category || 'General'}
                        </div>
                        <div className="flex-[120_0_120px] min-w-[120px] px-4 flex items-center justify-center text-[13px] text-[#12343a] border-r border-[#c5ebe2]">
                          {s.group || 'Common'}
                        </div>
                        <div className="flex-[160_0_160px] min-w-[160px] px-4 flex items-center justify-center text-[13px] text-[#12343a]">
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
                <span className="text-xs font-semibold text-[#0f8f7f]">Rows</span>
                <div className="w-[100px]">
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
                <span className="text-xs font-semibold text-[#0f8f7f]">
                  {rangeStart}-{rangeEnd} of {totalCount}
                </span>
              </div>

              <div className="flex items-center gap-[6px] flex-wrap justify-center">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(1)}
                  aria-label="First page"
                  className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center text-sm font-semibold transition-colors hover:bg-[#e1f5f0] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                >
                  &laquo;
                </button>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center text-sm font-semibold transition-colors hover:bg-[#e1f5f0] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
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
                      className={`h-9 min-w-[36px] px-1.5 rounded-xl text-sm flex items-center justify-center transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0f8f7f] text-white border border-[#0f8f7f] font-bold shadow-[0_3px_6px_rgba(15,143,127,0.3)]'
                          : 'bg-white text-[#0b7369] border border-[#98d9cc] font-medium hover:bg-[#e1f5f0]'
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
                  className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center text-sm font-semibold transition-colors hover:bg-[#e1f5f0] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                >
                  &rsaquo;
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(totalPages)}
                  aria-label="Last page"
                  className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center text-sm font-semibold transition-colors hover:bg-[#e1f5f0] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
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
                style={{ background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)' }}
              >
                <h3 className="text-[15px] font-semibold text-white">
                  {tx(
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
                {/* Before -> After Preview */}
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
                              #{newRolls[s.id] || s.roll || '-'} · {s.name}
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
                      background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)',
                    }}
                  >
                    {promoting
                      ? tx('Promoting...', 'প্রমোশন হচ্ছে...')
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
