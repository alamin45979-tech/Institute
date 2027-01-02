import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, CheckCircle2, FileSpreadsheet, FileText, X } from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  cleanReportFileName,
  exportOfficialSummaryExcel,
  exportOfficialSummaryPdf,
  loadSharedReportFilter,
  saveReportDrilldown,
  saveSharedReportFilter,
  translateReportValueToBn,
  translateSummaryCellToBn,
  type StudentReportScreenId,
} from '../lib/studentReportShared';
import { localizeDigits } from '../lib/transcriptUtils';
import { StudentReportTabsBar } from './StudentReportTabsBar';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  StudentRecord,
} from '../types/portal';

interface StudentTotalSummaryPageProps {
  institute: Institute;
  masterConfig: AcademicMasterPayload;
  mappingsConfig?: ClassMappingsPayload;
  students: StudentRecord[];
  onSwitchTab?: (screen: StudentReportScreenId) => void;
}

interface SelectOption {
  value: string;
  label: string;
}

type TotalReportType =
  | 'Class'
  | 'Shift'
  | 'Section'
  | 'Class - Shift - Section'
  | 'Group'
  | 'Category';

interface SummaryRow {
  key: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  group: string;
  category: string;
  total: number;
}

interface ColumnDef {
  key: keyof Pick<SummaryRow, 'department' | 'className' | 'shift' | 'section' | 'group' | 'category' | 'total'>;
  label: string;
  minWidthClass: string;
  widthStyle: string;
}

const REPORT_TYPE_OPTIONS: SelectOption[] = [
  { value: 'Class', label: 'Class' },
  { value: 'Shift', label: 'Shift' },
  { value: 'Section', label: 'Section' },
  { value: 'Class - Shift - Section', label: 'Class - Shift - Section' },
  { value: 'Group', label: 'Group' },
  { value: 'Category', label: 'Category' },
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

function getColumnsForReportType(reportType: TotalReportType): ColumnDef[] {
  if (reportType === 'Shift') {
    return [
      { key: 'department', label: 'Department', minWidthClass: 'min-w-[140px]', widthStyle: '140px' },
      { key: 'shift', label: 'Shift', minWidthClass: 'min-w-[140px]', widthStyle: '140px' },
      { key: 'total', label: 'Total Students', minWidthClass: 'min-w-[150px]', widthStyle: '150px' },
    ];
  }
  if (reportType === 'Section') {
    return [
      { key: 'department', label: 'Department', minWidthClass: 'min-w-[140px]', widthStyle: '140px' },
      { key: 'className', label: 'Class', minWidthClass: 'min-w-[130px]', widthStyle: '130px' },
      { key: 'section', label: 'Section', minWidthClass: 'min-w-[130px]', widthStyle: '130px' },
      { key: 'total', label: 'Total Students', minWidthClass: 'min-w-[150px]', widthStyle: '150px' },
    ];
  }
  if (reportType === 'Class - Shift - Section') {
    return [
      { key: 'department', label: 'Department', minWidthClass: 'min-w-[140px]', widthStyle: '140px' },
      { key: 'className', label: 'Class', minWidthClass: 'min-w-[130px]', widthStyle: '130px' },
      { key: 'shift', label: 'Shift', minWidthClass: 'min-w-[120px]', widthStyle: '120px' },
      { key: 'section', label: 'Section', minWidthClass: 'min-w-[120px]', widthStyle: '120px' },
      { key: 'total', label: 'Total Students', minWidthClass: 'min-w-[150px]', widthStyle: '150px' },
    ];
  }
  if (reportType === 'Group') {
    return [
      { key: 'department', label: 'Department', minWidthClass: 'min-w-[140px]', widthStyle: '140px' },
      { key: 'className', label: 'Class', minWidthClass: 'min-w-[130px]', widthStyle: '130px' },
      { key: 'group', label: 'Group', minWidthClass: 'min-w-[140px]', widthStyle: '140px' },
      { key: 'total', label: 'Total Students', minWidthClass: 'min-w-[150px]', widthStyle: '150px' },
    ];
  }
  if (reportType === 'Category') {
    return [
      { key: 'department', label: 'Department', minWidthClass: 'min-w-[140px]', widthStyle: '140px' },
      { key: 'category', label: 'Category', minWidthClass: 'min-w-[150px]', widthStyle: '150px' },
      { key: 'total', label: 'Total Students', minWidthClass: 'min-w-[150px]', widthStyle: '150px' },
    ];
  }
  return [
    { key: 'department', label: 'Department', minWidthClass: 'min-w-[130px]', widthStyle: '130px' },
    { key: 'className', label: 'Class', minWidthClass: 'min-w-[130px]', widthStyle: '130px' },
    { key: 'total', label: 'Total Students', minWidthClass: 'min-w-[150px]', widthStyle: '150px' },
  ];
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
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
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
              <circle cx="12" cy="12" r="10" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M15 9L9 15M9 9L15 15" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}

        <motion.div
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="ml-1 shrink-0 flex items-center justify-center h-6 w-6"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path d="M6 9L12 15L18 9" stroke="#075a54" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </motion.div>
      </div>

      <AnimatePresence>
        {open && !disabled && (
          <motion.div
            initial={{ opacity: 0, y: openUpward ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: openUpward ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className={`absolute z-[120] left-0 right-0 bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_25px_-5px_rgba(3,49,47,0.16)] overflow-hidden ${
              openUpward ? 'bottom-[calc(100%+4px)]' : 'top-[calc(100%+4px)]'
            }`}
          >
            <div className="max-h-[240px] overflow-y-auto py-1">
              {options.length === 0 ? (
                <div className="px-3.5 py-2.5 text-[13px] text-[#86aaa6] text-center">No options</div>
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
                      className={`w-full text-left px-3.5 py-2.5 text-[14px] transition-colors cursor-pointer ${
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
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

interface TealMultiSelectProps {
  label: string;
  required?: boolean;
  values: string[];
  placeholder: string;
  options: SelectOption[];
  disabled?: boolean;
  onChange: (values: string[]) => void;
}

const TealMultiSelect: React.FC<TealMultiSelectProps> = ({
  label,
  required = false,
  values,
  placeholder,
  options,
  disabled = false,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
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

  const toggleOption = (val: string) => {
    if (values.includes(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px] truncate">
        {label}
        {required && <span className="text-[#ef4444] ml-0.5">*</span>}
      </div>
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
        className={`min-h-[45px] w-full rounded-[8px] border bg-white px-[14px] py-[6px] flex flex-wrap items-center gap-[6px] transition-colors outline-none select-none ${
          disabled
            ? 'bg-slate-50 opacity-60 cursor-not-allowed border-[#b9ddd5]'
            : open
            ? 'border-[#5dcbbb] ring-2 ring-[#5dcbbb]/20 cursor-pointer'
            : 'border-[#b9ddd5] hover:border-[#5dcbbb] cursor-pointer'
        }`}
        style={{ boxShadow: '0px 1px 2px rgba(18, 18, 23, 0.05)' }}
      >
        {values.length === 0 ? (
          <div className="flex-1 text-[14px] text-[#86aaa6] text-left truncate">{placeholder}</div>
        ) : (
          <div className="flex flex-wrap items-center gap-[6px] flex-1 min-w-0">
            {values.map((val) => (
              <span
                key={val}
                className="inline-flex items-center gap-1.5 bg-[#075a54] text-white text-[12.5px] font-medium px-2.5 py-1 rounded-full leading-none"
              >
                <span className="truncate max-w-[140px]">{val}</span>
                {!disabled && (
                  <button
                    type="button"
                    aria-label={`Remove ${val}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(values.filter((v) => v !== val));
                    }}
                    className="w-3.5 h-3.5 rounded-full bg-white text-[#075a54] flex items-center justify-center hover:bg-[#e5f8f4] transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-2.5 h-2.5" strokeWidth={3} />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}

        <div className="ms-auto flex items-center gap-1.5 shrink-0">
          {values.length > 0 && !disabled && (
            <button
              type="button"
              aria-label={`Clear all ${label}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange([]);
              }}
              className="rounded-full p-0.5 hover:bg-slate-100 transition-colors cursor-pointer flex items-center justify-center"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M15 9L9 15M9 9L15 15" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          <motion.div
            animate={{ rotate: open ? 180 : 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="h-6 w-6 flex items-center justify-center"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M6 9L12 15L18 9" stroke="#075a54" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </motion.div>
        </div>
      </div>

      <AnimatePresence>
        {open && !disabled && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="absolute z-[120] left-0 right-0 top-[calc(100%+4px)] bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_25px_-5px_rgba(3,49,47,0.16)] overflow-hidden"
          >
            <div className="max-h-[240px] overflow-y-auto py-1">
              {options.length === 0 ? (
                <div className="px-3.5 py-2.5 text-[13px] text-[#86aaa6] text-center">No departments</div>
              ) : (
                options.map((opt) => {
                  const checked = values.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleOption(opt.value)}
                      className={`w-full text-left px-3.5 py-2.5 text-[14px] flex items-center gap-2.5 transition-colors cursor-pointer ${
                        checked
                          ? 'bg-[#e5f8f4] text-[#075a54] font-semibold'
                          : 'text-[#12343a] hover:bg-[#eef8f5]'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-[#075a54] border-[#075a54] text-white'
                            : 'bg-white border-[#98d9cc]'
                        }`}
                      >
                        {checked && (
                          <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                            <path d="M2 6L4.8 8.8L10 3.2" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        )}
                      </span>
                      <span className="truncate">{opt.label}</span>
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

function getColLabelBn(key: ColumnDef['key']): string {
  switch (key) {
    case 'department':
      return 'বিভাগ';
    case 'className':
      return 'শ্রেণি';
    case 'shift':
      return 'শিফট';
    case 'section':
      return 'শাখা';
    case 'group':
      return 'গ্রুপ';
    case 'category':
      return 'ক্যাটাগরি';
    case 'total':
      return 'মোট শিক্ষার্থী';
    default:
      return '';
  }
}

export const StudentTotalSummaryPage: React.FC<StudentTotalSummaryPageProps> = ({
  institute,
  masterConfig,
  mappingsConfig,
  students,
  onSwitchTab,
}) => {
  const { tx, lang } = useLanguage();
  const yearOptions = useMemo<SelectOption[]>(() => {
    const years = new Set<string>();
    (masterConfig?.academicYears ?? []).forEach((y) => {
      if (y?.trim()) years.add(y.trim());
    });
    students.forEach((s) => {
      if (s.academicYear?.trim()) years.add(s.academicYear.trim());
    });
    const list = Array.from(years).sort((a, b) => b.localeCompare(a));
    if (list.length === 0) list.push(String(new Date().getFullYear()));
    return list.map((y) => ({ value: y, label: y }));
  }, [masterConfig?.academicYears, students]);

  const deptOptions = useMemo<SelectOption[]>(() => {
    const depts = new Set<string>();
    (masterConfig?.departments ?? []).forEach((d) => {
      if (d?.trim()) depts.add(d.trim());
    });
    (mappingsConfig?.rows ?? []).forEach((r) => {
      if (r.department?.trim()) depts.add(r.department.trim());
    });
    students.forEach((s) => {
      if (s.department?.trim()) depts.add(s.department.trim());
    });
    if (depts.size === 0) depts.add('School');
    return Array.from(depts).map((d) => ({ value: d, label: d }));
  }, [masterConfig?.departments, mappingsConfig?.rows, students]);

  const defaultYear = useMemo(
    () => masterConfig?.activeYear?.trim() || yearOptions[0]?.value || '',
    [masterConfig?.activeYear, yearOptions]
  );
  const defaultDepts = useMemo(
    () => (deptOptions[0]?.value ? [deptOptions[0].value] : []),
    [deptOptions]
  );

  const savedFilter = useMemo(() => loadSharedReportFilter(institute.id), [institute.id]);

  const initialYear = useMemo(() => {
    if (savedFilter?.year && yearOptions.some((o) => o.value === savedFilter.year)) {
      return savedFilter.year;
    }
    return defaultYear;
  }, [defaultYear, savedFilter?.year, yearOptions]);

  const initialDepts = useMemo(() => {
    if (savedFilter?.dept && deptOptions.some((o) => o.value === savedFilter.dept)) {
      return [savedFilter.dept];
    }
    return defaultDepts;
  }, [defaultDepts, deptOptions, savedFilter?.dept]);

  const [selectedYear, setSelectedYear] = useState<string>(initialYear);
  const [selectedDepts, setSelectedDepts] = useState<string[]>(initialDepts);
  const [selectedReportType, setSelectedReportType] = useState<TotalReportType | ''>('Class');
  const [reportLang, setReportLang] = useState<'en' | 'bn'>(lang === 'bn' ? 'bn' : 'en');
  const [bnDigits, setBnDigits] = useState<boolean>(false);

  const [appliedFilter, setAppliedFilter] = useState<{
    year: string;
    departments: string[];
    reportType: TotalReportType;
  } | null>(() =>
    initialYear && initialDepts.length > 0
      ? { year: initialYear, departments: initialDepts, reportType: 'Class' }
      : null
  );

  const [rowsPerPage, setRowsPerPage] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [generatingPdf, setGeneratingPdf] = useState<'portrait' | 'landscape' | null>(null);
  const [generatingExcel, setGeneratingExcel] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!selectedYear && defaultYear) {
      setSelectedYear(defaultYear);
    }
  }, [defaultYear, selectedYear]);

  useEffect(() => {
    if (selectedYear || selectedDepts.length > 0) {
      saveSharedReportFilter(institute.id, {
        year: selectedYear,
        dept: selectedDepts[0] || '',
      });
    }
  }, [institute.id, selectedYear, selectedDepts]);

  const canSearch = Boolean(
    selectedYear.trim() && selectedDepts.length > 0 && selectedReportType
  );

  const handleSearch = () => {
    if (!canSearch || !selectedReportType) return;
    setAppliedFilter({
      year: selectedYear.trim(),
      departments: [...selectedDepts],
      reportType: selectedReportType,
    });
    saveSharedReportFilter(institute.id, {
      year: selectedYear.trim(),
      dept: selectedDepts[0] || '',
    });
    setCurrentPage(1);
    setFeedback(null);
  };

  const handleDrilldownRow = (row: SummaryRow) => {
    if (!appliedFilter || !onSwitchTab) return;
    saveReportDrilldown(institute.id, {
      year: appliedFilter.year,
      dept: row.department,
      className:
        appliedFilter.reportType === 'Shift' || appliedFilter.reportType === 'Category'
          ? undefined
          : row.className !== '—'
          ? row.className
          : undefined,
      shift:
        appliedFilter.reportType === 'Shift' || appliedFilter.reportType === 'Class - Shift - Section'
          ? row.shift !== '—'
            ? row.shift
            : undefined
          : undefined,
      section:
        appliedFilter.reportType === 'Section' || appliedFilter.reportType === 'Class - Shift - Section'
          ? row.section !== '—'
            ? row.section
            : undefined
          : undefined,
      group: appliedFilter.reportType === 'Group' ? row.group : undefined,
      category: appliedFilter.reportType === 'Category' ? row.category : undefined,
    });
    onSwitchTab('stu-rep-list');
  };

  const columns = useMemo<ColumnDef[]>(
    () => getColumnsForReportType(appliedFilter?.reportType || 'Class'),
    [appliedFilter?.reportType]
  );

  const summaryRows = useMemo<SummaryRow[]>(() => {
    if (!appliedFilter) return [];
    const deptSet = new Set(appliedFilter.departments.map((d) => d.trim().toLowerCase()));
    const map = new Map<string, SummaryRow>();

    for (const s of students) {
      if (s.status !== 'active') continue;
      if ((s.academicYear || '').trim() !== appliedFilter.year) continue;
      const dept = (s.department || 'School').trim() || 'School';
      if (!deptSet.has(dept.toLowerCase())) continue;

      const className = (s.className || '—').trim() || '—';
      const shift = (s.shift || '—').trim() || '—';
      const section = (s.section || '—').trim() || '—';
      const group = (s.group || 'Common').trim() || 'Common';
      const category = (s.category || 'General').trim() || 'General';

      let key = '';
      switch (appliedFilter.reportType) {
        case 'Shift':
          key = `${dept}|||${shift}`;
          break;
        case 'Section':
          key = `${dept}|||${className}|||${section}`;
          break;
        case 'Class - Shift - Section':
          key = `${dept}|||${className}|||${shift}|||${section}`;
          break;
        case 'Group':
          key = `${dept}|||${className}|||${group}`;
          break;
        case 'Category':
          key = `${dept}|||${category}`;
          break;
        case 'Class':
        default:
          key = `${dept}|||${className}`;
          break;
      }

      const existing = map.get(key);
      if (existing) {
        existing.total += 1;
      } else {
        map.set(key, {
          key,
          department: dept,
          className,
          shift,
          section,
          group,
          category,
          total: 1,
        });
      }
    }

    const list = Array.from(map.values());
    list.sort((a, b) => {
      const deptCmp = a.department.localeCompare(b.department);
      if (deptCmp !== 0) return deptCmp;
      if (
        appliedFilter.reportType === 'Class' ||
        appliedFilter.reportType === 'Section' ||
        appliedFilter.reportType === 'Class - Shift - Section' ||
        appliedFilter.reportType === 'Group'
      ) {
        const rankA = getClassSortRank(a.className);
        const rankB = getClassSortRank(b.className);
        if (rankA !== rankB) return rankA - rankB;
        const clsCmp = a.className.localeCompare(b.className);
        if (clsCmp !== 0) return clsCmp;
      }
      if (appliedFilter.reportType === 'Shift' || appliedFilter.reportType === 'Class - Shift - Section') {
        const shCmp = a.shift.localeCompare(b.shift);
        if (shCmp !== 0) return shCmp;
      }
      if (appliedFilter.reportType === 'Section' || appliedFilter.reportType === 'Class - Shift - Section') {
        const secCmp = a.section.localeCompare(b.section);
        if (secCmp !== 0) return secCmp;
      }
      if (appliedFilter.reportType === 'Group') {
        return a.group.localeCompare(b.group);
      }
      if (appliedFilter.reportType === 'Category') {
        return a.category.localeCompare(b.category);
      }
      return 0;
    });
    return list;
  }, [appliedFilter, students]);

  const grandTotal = useMemo(
    () => summaryRows.reduce((sum, r) => sum + r.total, 0),
    [summaryRows]
  );

  const totalPages = Math.max(1, Math.ceil(summaryRows.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return summaryRows.slice(start, start + rowsPerPage);
  }, [summaryRows, safePage, rowsPerPage]);

  const rangeStart = summaryRows.length === 0 ? 0 : (safePage - 1) * rowsPerPage + 1;
  const rangeEnd = Math.min(safePage * rowsPerPage, summaryRows.length);

  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    const maxButtons = 5;
    let start = Math.max(1, safePage - 2);
    const end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    for (let i = start; i <= end; i += 1) pages.push(i);
    return pages;
  }, [safePage, totalPages]);

  const getSharePct = (count: number) =>
    grandTotal > 0 ? Number(((count / grandTotal) * 100).toFixed(1)) : 0;

  const handleDownloadExcel = () => {
    if (!appliedFilter || summaryRows.length === 0 || generatingExcel) return;
    setGeneratingExcel(true);
    setFeedback(null);
    try {
      const isBn = reportLang === 'bn';
      const headers = [
        ...columns.map((c) => ({
          header: isBn ? getColLabelBn(c.key) : c.label,
          width: c.key === 'total' ? 16 : 20,
        })),
        { header: isBn ? 'শতাংশ (%)' : 'Share (%)', width: 14 },
      ];
      const rows = summaryRows.map((r) => [
        ...columns.map((c) => r[c.key]),
        `${getSharePct(r.total)}%`,
      ]);
      const totalRow = [
        ...columns.map((c, idx) =>
          c.key === 'total' ? grandTotal : idx === 0 ? (isBn ? 'সর্বমোট' : 'Grand Total') : ''
        ),
        '100%',
      ];
      const safeType = cleanReportFileName(appliedFilter.reportType).toLowerCase();
      exportOfficialSummaryExcel({
        filename: `total_student_summary_${appliedFilter.year}_${safeType}.xlsx`,
        instituteName: isBn && institute.nameBn ? institute.nameBn : institute.name,
        title: isBn ? 'মোট শিক্ষার্থী সারাংশ' : 'Total Student Summary',
        subtitle: isBn
          ? `শিক্ষাবর্ষ: ${appliedFilter.year} • বিভাগ: ${appliedFilter.departments.join(', ')} • ধরন: ${appliedFilter.reportType} • মোট: ${grandTotal}`
          : `Academic Year: ${appliedFilter.year} • Department: ${appliedFilter.departments.join(', ')} • Report Type: ${appliedFilter.reportType} • Total: ${grandTotal}`,
        columns: headers,
        rows,
        totalRow,
      });
      setFeedback({
        type: 'success',
        text: tx('Excel downloaded successfully.', 'এক্সেল ফাইল সফলভাবে ডাউনলোড হয়েছে।'),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: tx('Failed to generate Excel file.', 'এক্সেল ফাইল তৈরি করা যায়নি।'),
      });
    } finally {
      setGeneratingExcel(false);
    }
  };

  const handleDownloadPdf = async (orientation: 'portrait' | 'landscape' = 'portrait') => {
    if (!appliedFilter || summaryRows.length === 0 || generatingPdf) return;
    setGeneratingPdf(orientation);
    setFeedback(null);
    try {
      const isBn = reportLang === 'bn';
      const useBnDigits = bnDigits;
      const headers = [
        ...columns.map((c) => (isBn ? getColLabelBn(c.key) : c.label)),
        isBn ? 'শতাংশ (%)' : 'Share (%)',
      ];
      const rows = summaryRows.map((r) => [
        ...columns.map((c) =>
          isBn ? translateSummaryCellToBn(c.key, r[c.key], useBnDigits) : localizeDigits(r[c.key], useBnDigits)
        ),
        `${localizeDigits(getSharePct(r.total), useBnDigits)}%`,
      ]);
      const numericCols = [
        columns.findIndex((c) => c.key === 'total'),
        columns.length,
      ].filter((idx) => idx >= 0);
      const totalRow = [
        ...columns.map((c, idx) =>
          c.key === 'total'
            ? localizeDigits(grandTotal, useBnDigits)
            : idx === 0
            ? isBn
              ? 'সর্বমোট'
              : 'Grand Total'
            : ''
        ),
        `${localizeDigits(100, useBnDigits)}%`,
      ];
      const safeType = cleanReportFileName(appliedFilter.reportType).toLowerCase();
      const deptStr = appliedFilter.departments
        .map((d) => (isBn ? translateReportValueToBn('department', d) : d))
        .join(', ');
      const instituteContact = [
        institute.code
          ? `${isBn ? 'ইআইআইএন/কোড' : 'EIIN/Code'}: ${localizeDigits(institute.code, useBnDigits)}`
          : '',
        institute.phone ? `${isBn ? 'ফোন' : 'Phone'}: ${localizeDigits(institute.phone, useBnDigits)}` : '',
        institute.email ? institute.email : '',
      ]
        .filter(Boolean)
        .join('  •  ');
      const reportTypeBnMap: Record<TotalReportType, string> = {
        Class: 'শ্রেণি',
        Shift: 'শিফট',
        Section: 'শাখা',
        'Class - Shift - Section': 'শ্রেণি - শিফট - শাখা',
        Group: 'গ্রুপ',
        Category: 'ক্যাটাগরি',
      };
      await exportOfficialSummaryPdf({
        filename: `total_student_summary_${appliedFilter.year}_${safeType}_${orientation}.pdf`,
        instituteName: isBn && institute.nameBn ? institute.nameBn : institute.name,
        instituteAddress: institute.address,
        instituteContact,
        logoUrl: institute.logoDataUrl,
        title: isBn ? 'মোট শিক্ষার্থী সারাংশ' : 'Total Student Summary',
        subtitle: isBn
          ? `শিক্ষাবর্ষ: ${localizeDigits(appliedFilter.year, useBnDigits)} • বিভাগ: ${deptStr} • ধরন: ${reportTypeBnMap[appliedFilter.reportType]} • মোট: ${localizeDigits(grandTotal, useBnDigits)}`
          : `Academic Year: ${localizeDigits(appliedFilter.year, useBnDigits)} • Department: ${deptStr} • Report Type: ${appliedFilter.reportType} • Total: ${localizeDigits(grandTotal, useBnDigits)}`,
        headers,
        rows,
        numericCols,
        totalRow,
        orientation,
        isBangla: isBn,
        bnDigits: useBnDigits,
      });
      setFeedback({
        type: 'success',
        text: tx(
          `Official PDF (${orientation}) downloaded.`,
          `অফিশিয়াল পিডিএফ (${orientation === 'landscape' ? 'ল্যান্ডস্কেপ' : 'পোর্ট্রেট'}) ডাউনলোড হয়েছে।`
        ),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: tx('Failed to generate PDF. Please try again.', 'পিডিএফ তৈরি করা যায়নি। আবার চেষ্টা করুন।'),
      });
    } finally {
      setGeneratingPdf(null);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <StudentReportTabsBar
        activeMode="stu-rep-total"
        students={students}
        yearFilter={selectedYear}
        onSwitchTab={onSwitchTab}
      />

      {feedback && (
        <div
          className={`mb-4 p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current/70 hover:text-current cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================= CARD 1: FILTER CARD ================= */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px]">
        <div className="relative mt-[19.5px]">
          <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[24px] px-[16px] pb-[10px]">
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr_1fr_auto] gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect
                  label="Academic Year"
                  required
                  value={selectedYear}
                  placeholder="Select academic year"
                  options={yearOptions}
                  onChange={setSelectedYear}
                />
              </div>

              <div className="mb-[14px]">
                <TealMultiSelect
                  label="Department"
                  required
                  values={selectedDepts}
                  placeholder="Select department"
                  options={deptOptions}
                  onChange={setSelectedDepts}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Report Type"
                  required
                  value={selectedReportType}
                  placeholder="Select report type"
                  options={REPORT_TYPE_OPTIONS}
                  disabled={selectedDepts.length === 0}
                  onChange={(val) => setSelectedReportType(val as TotalReportType | '')}
                />
              </div>

              <div className="mb-[14px] flex flex-col justify-end lg:mt-[27px]">
                <button
                  type="button"
                  disabled={!canSearch}
                  onClick={handleSearch}
                  className="w-full lg:min-w-[140px] min-h-[43px] rounded-[8px] px-[14px] py-[7px] flex items-center justify-center gap-2 text-white text-[14px] font-semibold transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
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

          {/* Floating Gradient Badge */}
          <div
            className="absolute top-[-19.5px] left-[17px] max-w-[90%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center overflow-hidden pointer-events-none"
            style={{ background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)' }}
          >
            <span className="text-white text-[14px] font-semibold truncate">
              Total Student Summary
            </span>
          </div>
        </div>
      </div>

      {/* ================= CARD 2: SUMMARY TABLE CARD ================= */}
      {appliedFilter && (
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px] mt-[20px]">
          <div className="relative mt-[19.5px]">
            <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[24px] px-[16px] pb-[10px]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-[12px]">
                <div className="text-[12px] text-[#0b7369] font-medium">
                  {onSwitchTab
                    ? tx(
                        'Click any row to open those students in Student List.',
                        'যেকোনো সারিতে ক্লিক করলে ওই শিক্ষার্থীরা তালিকায় খুলবে।'
                      )
                    : ''}
                </div>
                <div className="text-[14px] font-bold text-[#12343a] text-right">
                  {tx('Total records', 'মোট রেকর্ড')}: {summaryRows.length} ·{' '}
                  <span className="text-[#0f8f7f]">
                    {tx('Grand Total', 'সর্বমোট')}: {grandTotal}
                  </span>
                </div>
              </div>

              <div
                className="bg-white border border-[#98d9cc]/90 rounded-[16px] overflow-hidden"
                style={{ boxShadow: '0px 2px 8px rgba(0, 0, 0, 0.04)' }}
              >
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse min-w-max">
                    <thead>
                      <tr
                        style={{
                          background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)',
                        }}
                      >
                        {columns.map((col) => (
                          <th
                            key={col.key}
                            style={{ minWidth: col.widthStyle }}
                            className={`${col.minWidthClass} px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center whitespace-nowrap`}
                          >
                            {col.label}
                          </th>
                        ))}
                        <th className="min-w-[175px] px-[16px] py-[12px] text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center whitespace-nowrap">
                          {tx('Share (%)', 'শতাংশ (%)')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedRows.length === 0 ? (
                        <tr className="bg-white border-b border-[#c5ebe2]">
                          <td
                            colSpan={columns.length + 1}
                            className="px-[16px] py-[28px] text-[13px] text-[#86aaa6] text-center"
                          >
                            {tx(
                              'No active students found for the selected criteria.',
                              'নির্বাচিত ফিল্টারে কোনো সক্রিয় শিক্ষার্থী পাওয়া যায়নি।'
                            )}
                          </td>
                        </tr>
                      ) : (
                        paginatedRows.map((row, idx) => {
                          const sharePct = getSharePct(row.total);
                          return (
                            <tr
                              key={row.key}
                              onClick={() => handleDrilldownRow(row)}
                              title={
                                onSwitchTab
                                  ? tx('Click to view students', 'শিক্ষার্থীদের তালিকা দেখতে ক্লিক করুন')
                                  : undefined
                              }
                              className={`group border-b border-[#c5ebe2] hover:bg-[#d8f3ec]/70 transition-colors ${
                                onSwitchTab ? 'cursor-pointer' : ''
                              } ${idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'}`}
                            >
                              {columns.map((col) => (
                                <td
                                  key={col.key}
                                  className={`px-[16px] py-[12px] border-r border-[#c5ebe2] text-[13px] text-center tabular-nums ${
                                    col.key === 'total'
                                      ? 'font-bold text-[#075a54]'
                                      : 'text-[#12343a]'
                                  }`}
                                >
                                  <span className="inline-flex items-center gap-1 justify-center">
                                    <span>{row[col.key]}</span>
                                    {col.key === 'total' && onSwitchTab && (
                                      <ArrowUpRight className="w-3.5 h-3.5 text-[#0f8f7f] opacity-0 group-hover:opacity-100 transition-opacity" />
                                    )}
                                  </span>
                                </td>
                              ))}
                              <td className="px-[16px] py-[10px]">
                                <div className="flex items-center gap-2 justify-center">
                                  <div className="w-24 h-2 bg-[#eef8f5] rounded-full overflow-hidden border border-[#b9ddd5]/70">
                                    <div
                                      className="h-full rounded-full transition-all"
                                      style={{
                                        width: `${Math.min(100, sharePct)}%`,
                                        background: 'linear-gradient(90deg, #0f8f7f 0%, #075a54 100%)',
                                      }}
                                    />
                                  </div>
                                  <span className="text-[12px] font-semibold text-[#075a54] tabular-nums w-12 text-right">
                                    {sharePct}%
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    {summaryRows.length > 0 && (
                      <tfoot>
                        <tr className="bg-[#c5ebe2] border-t-2 border-[#0f8f7f]/50">
                          {columns.map((col, idx) => (
                            <td
                              key={col.key}
                              className="px-[16px] py-[12px] border-r border-[#98d9cc]/70 text-[13px] font-extrabold text-[#03312f] text-center tabular-nums"
                            >
                              {col.key === 'total'
                                ? grandTotal
                                : idx === 0
                                ? tx('Grand Total', 'সর্বমোট')
                                : ''}
                            </td>
                          ))}
                          <td className="px-[16px] py-[12px] text-[13px] font-extrabold text-[#03312f] text-center tabular-nums">
                            100%
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                {/* Pagination Footer */}
                <div className="bg-[#eef8f5] border-t border-[#98d9cc] px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#0f8f7f]">Rows</span>
                      <div className="w-[120px]">
                        <TealSelect
                          value={String(rowsPerPage)}
                          placeholder="25"
                          options={ROWS_OPTIONS}
                          clearable={false}
                          openUpward
                          onChange={(val) => {
                            const next = Number(val) || 25;
                            setRowsPerPage(next);
                            setCurrentPage(1);
                          }}
                        />
                      </div>
                    </div>
                    <div className="text-xs font-semibold text-[#0f8f7f] tabular-nums">
                      {rangeStart}-{rangeEnd} of {summaryRows.length}
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-[6px]">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage(1)}
                      aria-label="First page"
                      className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer hover:bg-[#e5f8f4] transition-colors"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                        <path d="M18 17L13 12L18 7M11 17L6 12L11 7" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      aria-label="Previous page"
                      className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer hover:bg-[#e5f8f4] transition-colors"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                        <path d="M15 18L9 12L15 6" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>

                    {pageNumbers.map((num) => {
                      const active = num === safePage;
                      return (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setCurrentPage(num)}
                          className={`h-9 min-w-[36px] px-1.5 rounded-xl border text-sm flex items-center justify-center transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0f8f7f] border-[#0f8f7f] text-[#f0fbf8] font-bold shadow-[0_3px_6px_rgba(15,143,127,0.3)]'
                              : 'bg-white border-[#98d9cc] text-[#075a54] font-medium hover:bg-[#e5f8f4]'
                          }`}
                        >
                          {num}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      aria-label="Next page"
                      className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer hover:bg-[#e5f8f4] transition-colors"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                        <path d="M9 18L15 12L9 6" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage(totalPages)}
                      aria-label="Last page"
                      className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer hover:bg-[#e5f8f4] transition-colors"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                        <path d="M6 17L11 12L6 7M13 17L18 12L13 7" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Floating Gradient Badge */}
            <div
              className="absolute top-[-19.5px] left-[17px] max-w-[90%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center overflow-hidden pointer-events-none"
              style={{ background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)' }}
            >
              <span className="text-white text-[14px] font-semibold truncate">Summary</span>
            </div>
          </div>
        </div>
      )}

      {/* ================= CARD 3: OFFICIAL EXPORT SUITE ================= */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[12px] sm:p-[16px] mt-[12px] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#075a54]">
            {tx('Report Language:', 'রিপোর্টের ভাষা:')}
          </span>
          <div className="inline-flex rounded-lg border border-[#b9ddd5] bg-[#f4fbf9] p-0.5">
            <button
              type="button"
              onClick={() => setReportLang('en')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                reportLang === 'en'
                  ? 'bg-[#075a54] text-white'
                  : 'text-[#12343a] hover:bg-[#e5f8f4]'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setReportLang('bn')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                reportLang === 'bn'
                  ? 'bg-[#075a54] text-white'
                  : 'text-[#12343a] hover:bg-[#e5f8f4]'
              }`}
            >
              বাংলা
            </button>
          </div>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-xs font-semibold text-[#12343a]">
            <input
              type="checkbox"
              checked={bnDigits}
              onChange={(e) => setBnDigits(e.target.checked)}
              className="accent-[#075a54] w-3.5 h-3.5"
            />
            <span>{tx('Bengali Digits', 'বাংলা সংখ্যা')}</span>
          </label>
          <span className="text-[11px] text-[#4c726d]">
            {tx(
              'Includes logo, Grand Total & signature lines',
              'লোগো, সর্বমোট ও স্বাক্ষর লাইনসহ'
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!appliedFilter || summaryRows.length === 0 || generatingExcel}
            onClick={handleDownloadExcel}
            className="flex-1 sm:flex-none min-h-[40px] rounded-[8px] px-4 py-2 flex items-center justify-center gap-2 text-white text-[13px] font-semibold transition-opacity disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{generatingExcel ? tx('Exporting...', 'তৈরি হচ্ছে...') : tx('Excel (.xlsx)', 'এক্সেল (.xlsx)')}</span>
          </button>

          <button
            type="button"
            disabled={!appliedFilter || summaryRows.length === 0 || generatingPdf !== null}
            onClick={() => void handleDownloadPdf('portrait')}
            className="flex-1 sm:flex-none min-h-[40px] rounded-[8px] px-4 py-2 flex items-center justify-center gap-2 text-white text-[13px] font-semibold transition-opacity disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
          >
            <FileText className="w-4 h-4" />
            <span>
              {generatingPdf === 'portrait'
                ? tx('Generating...', 'তৈরি হচ্ছে...')
                : tx('PDF (Portrait)', 'পিডিএফ (পোর্ট্রেট)')}
            </span>
          </button>

          <button
            type="button"
            disabled={!appliedFilter || summaryRows.length === 0 || generatingPdf !== null}
            onClick={() => void handleDownloadPdf('landscape')}
            className="flex-1 sm:flex-none min-h-[40px] rounded-[8px] px-4 py-2 flex items-center justify-center gap-2 text-white text-[13px] font-semibold transition-opacity disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}
          >
            <FileText className="w-4 h-4" />
            <span>
              {generatingPdf === 'landscape'
                ? tx('Generating...', 'তৈরি হচ্ছে...')
                : tx('PDF (Landscape)', 'পিডিএফ (ল্যান্ডস্কেপ)')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
