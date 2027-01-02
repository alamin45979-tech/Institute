import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, X } from 'lucide-react';
import { bulkUpdateStudents } from '../services/studentService';
import { loadSharedUpdateFilter, saveSharedUpdateFilter } from '../lib/studentUpdateShared';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  InstituteStats,
  StudentCategory,
  StudentRecord,
} from '../types/portal';

interface StudentAcademicInfoPageProps {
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

type BulkActionType = 'department' | 'group' | 'section' | 'category';

const SENIOR_STREAM_GROUPS = ['Science', 'Business Studies', 'Humanities'];
const DEFAULT_CATEGORIES: StudentCategory[] = [
  'General',
  'Scholarship',
  'Special',
  'Residential',
];

const ROWS_OPTIONS: SelectOption[] = [
  { value: '10', label: '10' },
  { value: '15', label: '15' },
  { value: '25', label: '25' },
  { value: '50', label: '50' },
  { value: '100', label: '100' },
];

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

interface TableCheckboxProps {
  checked: boolean;
  onDark?: boolean;
  ariaLabel?: string;
  onChange: (checked: boolean) => void;
}

const TableCheckbox: React.FC<TableCheckboxProps> = ({
  checked,
  onDark = false,
  ariaLabel,
  onChange,
}) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={(e) => {
      e.stopPropagation();
      onChange(!checked);
    }}
    className="flex items-center cursor-pointer select-none focus:outline-none"
  >
    <span
      className={`w-[20px] h-[20px] rounded-[5px] border-[1.5px] flex items-center justify-center transition-colors ${
        checked
          ? 'bg-[#10b981] border-[#10b981]'
          : onDark
          ? 'bg-white border-[#b9ddd5]'
          : 'bg-transparent border-[#b9ddd5] hover:border-[#0f8f7f]'
      }`}
    >
      {checked && (
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path
            d="M2.2 6.2L4.8 8.8L9.8 3.4"
            stroke="#ffffff"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  </button>
);

const EditPencilIcon: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
    <path
      d="M17.85 3.15a2.5 2.5 0 0 1 3.54 3.54L7.5 20.6a1 1 0 0 1-.45.26l-3.65 1a.5.5 0 0 1-.61-.61l1-3.65a1 1 0 0 1 .26-.45L17.85 3.15z"
      stroke="white"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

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

export const StudentAcademicInfoPage: React.FC<StudentAcademicInfoPageProps> = ({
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

  // Table state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [keyword, setKeyword] = useState<string>('');
  const [rowsPerPage, setRowsPerPage] = useState<number>(15);
  const [page, setPage] = useState<number>(1);
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Bulk Action Modal state
  const [activeModal, setActiveModal] = useState<BulkActionType | null>(null);
  const [targetDepartment, setTargetDepartment] = useState<string>('');
  const [targetGroup, setTargetGroup] = useState<string>('');
  const [targetSection, setTargetSection] = useState<string>('');
  const [targetShift, setTargetShift] = useState<string>('');
  const [targetCategory, setTargetCategory] = useState<string>('');

  // Auto-dismiss feedback toast after 5s
  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 5000);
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
    // Also include combos that actually exist in students for this year+dept so no record is hidden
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

  // Reset combo if it no longer belongs to selected year/department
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
    setPage(1);
    setFeedback(null);
  };

  // Filtered students (only active once valid filter has been searched)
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
            s.name,
            s.nameBn || '',
            s.roll,
            s.gender,
            s.religion,
            s.session || '',
            s.category || '',
            s.group || '',
            s.guardianPhone || '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(sortByRollThenName);
  }, [appliedFilter, students, keyword]);

  // Keep page within valid bounds when filter/keyword/rows change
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

  // Header checkbox state (applies to all rows on current page, matching Edumate UX)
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

  const handleClearSelectionAndSearch = () => {
    setSelectedIds(new Set());
    setKeyword('');
    setPage(1);
  };

  // Selected student objects
  const selectedStudents = useMemo(
    () => filteredStudents.filter((s) => selectedIds.has(s.id)),
    [filteredStudents, selectedIds]
  );

  // Enforce Six-Eight = Common only, Nine-Ten = Science/Business Studies/Humanities only
  const groupRuleInfo = useMemo(() => {
    if (selectedStudents.length === 0) {
      return { mixed: false, isSenior: false, options: [] as string[] };
    }
    const hasSenior = selectedStudents.some((s) => isSeniorStreamClass(s.className));
    const hasJunior = selectedStudents.some((s) => !isSeniorStreamClass(s.className));
    if (hasSenior && hasJunior) {
      return { mixed: true, isSenior: false, options: [] as string[] };
    }
    if (hasSenior) {
      return { mixed: false, isSenior: true, options: SENIOR_STREAM_GROUPS };
    }
    const commonLabel = getCommonGroupLabel(masterConfig.groups);
    return { mixed: false, isSenior: false, options: [commonLabel] };
  }, [selectedStudents, masterConfig.groups]);

  // Section options for Change Section modal
  const sectionOptionsForModal = useMemo<SelectOption[]>(() => {
    const base = new Set<string>();
    const refClass = selectedStudents[0]?.className || appliedFilter?.comboKey.split('|||')[0] || '';
    const refDept = selectedStudents[0]?.department || appliedFilter?.dept || '';
    const refYear = selectedStudents[0]?.academicYear || appliedFilter?.year || '';
    const refShift = targetShift || selectedStudents[0]?.shift || '';

    const mappingRows = mappingsConfig?.rows || [];
    for (const row of mappingRows) {
      if (row.active === false) continue;
      if (refYear && row.academicYear && row.academicYear !== refYear) continue;
      if (refDept && row.department && row.department !== refDept) continue;
      if (refClass && row.className && row.className !== refClass) continue;
      if (refShift && row.shift && row.shift !== refShift) continue;
      for (const sec of row.sections || []) {
        if (sec) base.add(sec);
      }
    }
    if (base.size === 0) {
      for (const sec of masterConfig.sections) {
        if (sec) base.add(sec);
      }
    }
    return Array.from(base).map((sec) => ({ value: sec, label: sec }));
  }, [mappingsConfig, masterConfig.sections, selectedStudents, appliedFilter, targetShift]);

  const shiftOptionsForModal = useMemo<SelectOption[]>(
    () => masterConfig.shifts.map((sh) => ({ value: sh, label: sh })),
    [masterConfig.shifts]
  );

  const categoryOptionsForModal = useMemo<SelectOption[]>(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const c of masterConfig.studentCategories || []) {
      if (c && c.trim()) set.add(c.trim());
    }
    return Array.from(set).map((c) => ({ value: c, label: c }));
  }, [masterConfig.studentCategories]);

  const openModal = (type: BulkActionType) => {
    if (!canEdit || selectedStudents.length === 0) return;
    setFeedback(null);
    if (type === 'department') {
      setTargetDepartment(selectedStudents[0]?.department || '');
    } else if (type === 'group') {
      const currentGrp = selectedStudents[0]?.group || '';
      if (groupRuleInfo.options.includes(currentGrp)) {
        setTargetGroup(currentGrp);
      } else {
        setTargetGroup(groupRuleInfo.options[0] || '');
      }
    } else if (type === 'section') {
      setTargetShift(selectedStudents[0]?.shift || '');
      setTargetSection(selectedStudents[0]?.section || '');
    } else if (type === 'category') {
      setTargetCategory(selectedStudents[0]?.category || 'General');
    }
    setActiveModal(type);
  };

  const handleSaveBulkAction = async () => {
    if (!activeModal || !canEdit || selectedStudents.length === 0) return;

    let updates: Array<{ id: string; patch: Partial<StudentRecord> }> = [];
    let successMsg = '';

    if (activeModal === 'department') {
      if (!targetDepartment) {
        setFeedback({ type: 'error', text: 'Please select a target department.' });
        return;
      }
      updates = selectedStudents.map((s) => ({
        id: s.id,
        patch: { department: targetDepartment },
      }));
      successMsg = `Updated department to ${targetDepartment} for ${updates.length} student(s).`;
    } else if (activeModal === 'group') {
      if (groupRuleInfo.mixed) {
        setFeedback({
          type: 'error',
          text: 'Cannot change group for mixed junior (6–8) and senior (9–10) classes together.',
        });
        return;
      }
      if (!targetGroup || !groupRuleInfo.options.includes(targetGroup)) {
        setFeedback({ type: 'error', text: 'Please select a valid group.' });
        return;
      }
      updates = selectedStudents.map((s) => ({
        id: s.id,
        patch: { group: targetGroup },
      }));
      successMsg = `Updated group to ${targetGroup} for ${updates.length} student(s).`;
    } else if (activeModal === 'section') {
      if (!targetSection) {
        setFeedback({ type: 'error', text: 'Please select a target section.' });
        return;
      }
      updates = selectedStudents.map((s) => ({
        id: s.id,
        patch: {
          section: targetSection,
          ...(targetShift ? { shift: targetShift } : {}),
        },
      }));
      successMsg = `Updated section to ${targetSection} for ${updates.length} student(s).`;
    } else if (activeModal === 'category') {
      if (!targetCategory) {
        setFeedback({ type: 'error', text: 'Please select a target category.' });
        return;
      }
      updates = selectedStudents.map((s) => ({
        id: s.id,
        patch: { category: targetCategory as StudentCategory },
      }));
      successMsg = `Updated category to ${targetCategory} for ${updates.length} student(s).`;
    }

    setSaving(true);
    try {
      const { allStudents, nextStats } = await bulkUpdateStudents(institute, currentUid, updates);
      onStudentsUpdated(allStudents, nextStats);
      setSelectedIds(new Set());
      setActiveModal(null);
      setFeedback({ type: 'success', text: successMsg });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update academic info.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Visible page numbers (windowed smoothly when many pages)
  const visiblePageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const start = Math.max(1, Math.min(page - 2, totalPages - 4));
    const end = Math.min(totalPages, start + 4);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [page, totalPages]);

  const actionsDisabled = !canEdit || selectedIds.size === 0;

  return (
    <div className="bg-[#eef8f5] min-h-full pb-8">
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
              Academic Info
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
                    canSearch ? 'opacity-100 cursor-pointer hover:opacity-95' : 'opacity-60 cursor-not-allowed'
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

      {/* Empty State before valid Search OR Card 2 Table */}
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
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] mt-[28px]">
          <div className="bg-white border border-[#98d9cc]/90 rounded-[16px] overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
            {/* Action Bar */}
            <div className="px-[6px] sm:px-5 py-3 border-b border-[#c5ebe2] bg-white">
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={() => openModal('department')}
                  className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[10px] sm:px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                    actionsDisabled
                      ? 'opacity-60 cursor-not-allowed'
                      : 'opacity-100 cursor-pointer hover:opacity-95'
                  }`}
                  style={{
                    background: 'linear-gradient(135deg, #6f4cc3 0%, #56369d 100%)',
                  }}
                >
                  <EditPencilIcon />
                  <span className="truncate">Change Department</span>
                </button>

                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={() => openModal('group')}
                  className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[10px] sm:px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                    actionsDisabled
                      ? 'opacity-60 cursor-not-allowed'
                      : 'opacity-100 cursor-pointer hover:opacity-95'
                  }`}
                  style={{
                    background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)',
                  }}
                >
                  <EditPencilIcon />
                  <span className="truncate">Change Group</span>
                </button>

                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={() => openModal('section')}
                  className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[10px] sm:px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                    actionsDisabled
                      ? 'opacity-60 cursor-not-allowed'
                      : 'opacity-100 cursor-pointer hover:opacity-95'
                  }`}
                  style={{
                    background: 'linear-gradient(135deg, #f59e0b 0%, #c2410c 100%)',
                  }}
                >
                  <EditPencilIcon />
                  <span className="truncate">Change Section</span>
                </button>

                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={() => openModal('category')}
                  className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[10px] sm:px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                    actionsDisabled
                      ? 'opacity-60 cursor-not-allowed'
                      : 'opacity-100 cursor-pointer hover:opacity-95'
                  }`}
                  style={{
                    background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
                  }}
                >
                  <EditPencilIcon />
                  <span className="truncate">Change Category</span>
                </button>

                <button
                  type="button"
                  onClick={handleClearSelectionAndSearch}
                  className="w-full sm:w-auto min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold cursor-pointer hover:opacity-95 transition-opacity select-none"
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

                <div className="w-full sm:w-52">
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => {
                      setKeyword(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Search by keyword"
                    className="w-full h-[43px] rounded-lg px-[10.5px] border border-[#b9ddd5] bg-white text-sm text-[#12343a] placeholder:text-[#64748b] outline-none focus:border-[#5dcbbb] focus:ring-2 focus:ring-[#5dcbbb]/20 transition-colors"
                    style={{
                      boxShadow:
                        '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Data Table */}
            <div className="overflow-x-auto">
              <div className="min-w-full w-max">
                {/* Table Header */}
                <div
                  className="flex items-center"
                  style={{
                    background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)',
                  }}
                >
                  <div className="w-[50px] min-w-[50px] shrink-0 px-[16px] py-[12px] border-r border-white/10 flex items-center justify-center">
                    <TableCheckbox
                      checked={allPageSelected}
                      onDark
                      ariaLabel="Select all students on current page"
                      onChange={toggleSelectAllPage}
                    />
                  </div>
                  <div className="w-[104px] min-w-[104px] shrink-0 px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Photo
                  </div>
                  <div className="w-[120px] min-w-[120px] shrink-0 px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Student ID
                  </div>
                  <div className="min-w-[150px] flex-1 px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Name
                  </div>
                  <div className="w-[80px] min-w-[80px] shrink-0 px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Roll
                  </div>
                  <div className="w-[100px] min-w-[100px] shrink-0 px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Gender
                  </div>
                  <div className="w-[110px] min-w-[110px] shrink-0 px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Religion
                  </div>
                  <div className="w-[120px] min-w-[120px] shrink-0 px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Session
                  </div>
                  <div className="w-[120px] min-w-[120px] shrink-0 px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Category
                  </div>
                  <div className="w-[120px] min-w-[120px] shrink-0 px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Group
                  </div>
                  <div className="w-[140px] min-w-[140px] shrink-0 px-[16px] py-[12px] text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]">
                    Guardian Contact
                  </div>
                </div>

                {/* Table Body */}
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

                    return (
                      <div
                        key={s.id}
                        onClick={() => toggleSelectRow(s.id)}
                        className={`flex items-stretch border-b border-[#c5ebe2] hover:bg-[#e5f8f4]/40 transition-colors cursor-pointer ${rowBg}`}
                      >
                        <div className="w-[50px] min-w-[50px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-center">
                          <TableCheckbox
                            checked={isSelected}
                            ariaLabel={`Select ${s.name}`}
                            onChange={() => toggleSelectRow(s.id)}
                          />
                        </div>
                        <div className="w-[104px] min-w-[104px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-start">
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
                        <div className="w-[120px] min-w-[120px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center text-sm text-[#044642] break-words">
                          {s.studentCode}
                        </div>
                        <div className="min-w-[150px] flex-1 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center text-sm text-[#044642] break-words">
                          {s.name}
                        </div>
                        <div className="w-[80px] min-w-[80px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center text-sm text-[#044642]">
                          {s.roll || '—'}
                        </div>
                        <div className="w-[100px] min-w-[100px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center text-sm text-[#044642]">
                          {s.gender || '—'}
                        </div>
                        <div className="w-[110px] min-w-[110px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center text-sm text-[#044642]">
                          {s.religion || '—'}
                        </div>
                        <div className="w-[120px] min-w-[120px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center text-sm text-[#044642]">
                          {s.session || 'N/A'}
                        </div>
                        <div className="w-[120px] min-w-[120px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center text-sm text-[#044642]">
                          {s.category || 'General'}
                        </div>
                        <div className="w-[120px] min-w-[120px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center text-sm text-[#044642]">
                          {s.group || 'Common'}
                        </div>
                        <div className="w-[140px] min-w-[140px] shrink-0 px-[16px] py-[12px] flex items-center text-sm text-[#044642]">
                          {s.guardianPhone || '—'}
                        </div>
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
                        const n = Number(val) || 15;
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
                      page <= 1 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer hover:bg-[#e5f8f4]'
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
                      page <= 1 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer hover:bg-[#e5f8f4]'
                    }`}
                  >
                    &lsaquo;
                  </button>

                  {visiblePageNumbers.map((num) => {
                    const isActive = num === page;
                    return (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setPage(num)}
                        className={`h-9 min-w-[36px] px-1.5 flex items-center justify-center rounded-xl border text-sm transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white font-bold shadow-[0_3px_6px_rgba(15,143,127,0.3)]'
                            : 'bg-white border-[#b9ddd5] text-[#044642] font-medium hover:bg-[#e5f8f4]'
                        }`}
                      >
                        {num}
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

      {/* Bulk Action Modals */}
      <AnimatePresence>
        {activeModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              if (!saving) setActiveModal(null);
            }}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[440px] bg-white border border-[#b9ddd5] rounded-[14px] shadow-[0_20px_50px_rgba(3,49,47,0.22)] overflow-visible"
            >
              {/* Modal Header */}
              <div
                className="px-5 py-3.5 rounded-t-[13px] flex items-center justify-between text-white"
                style={{
                  background:
                    activeModal === 'department'
                      ? 'linear-gradient(135deg, #6f4cc3 0%, #56369d 100%)'
                      : activeModal === 'group'
                      ? 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)'
                      : activeModal === 'section'
                      ? 'linear-gradient(135deg, #f59e0b 0%, #c2410c 100%)'
                      : 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
                }}
              >
                <div className="text-[15px] font-semibold">
                  {activeModal === 'department' && 'Change Department'}
                  {activeModal === 'group' && 'Change Group'}
                  {activeModal === 'section' && 'Change Section'}
                  {activeModal === 'category' && 'Change Category'}
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setActiveModal(null)}
                  className="p-1 rounded-md hover:bg-white/15 cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4 text-white" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-5 space-y-4">
                <p className="text-[13px] text-[#476b69]">
                  Applying to{' '}
                  <span className="font-semibold text-[#044642]">
                    {selectedStudents.length}
                  </span>{' '}
                  selected student{selectedStudents.length === 1 ? '' : 's'}.
                </p>

                {activeModal === 'department' && (
                  <TealSelect
                    label="New Department"
                    placeholder="Select department"
                    value={targetDepartment}
                    options={deptOptions}
                    clearable={false}
                    onChange={setTargetDepartment}
                  />
                )}

                {activeModal === 'group' &&
                  (groupRuleInfo.mixed ? (
                    <div className="p-3 rounded-[8px] bg-red-50 border border-red-200 text-[13px] text-red-700">
                      Cannot update group when junior classes (Six–Eight) and senior classes
                      (Nine–Ten) are selected together. Please select them separately.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <TealSelect
                        label="New Group"
                        placeholder="Select group"
                        value={targetGroup}
                        options={groupRuleInfo.options.map((g) => ({ value: g, label: g }))}
                        clearable={false}
                        onChange={setTargetGroup}
                      />
                      <p className="text-[12px] text-[#476b69]">
                        {groupRuleInfo.isSenior
                          ? 'Classes Nine–Ten allow only Science, Business Studies, or Humanities.'
                          : 'Classes Six–Eight use only the Common group.'}
                      </p>
                    </div>
                  ))}

                {activeModal === 'section' && (
                  <div className="space-y-3">
                    {shiftOptionsForModal.length > 0 && (
                      <TealSelect
                        label="Shift (Optional)"
                        placeholder="Keep current shift"
                        value={targetShift}
                        options={shiftOptionsForModal}
                        clearable
                        onChange={(val) => {
                          setTargetShift(val);
                        }}
                      />
                    )}
                    <TealSelect
                      label="New Section"
                      placeholder="Select section"
                      value={targetSection}
                      options={sectionOptionsForModal}
                      clearable={false}
                      onChange={setTargetSection}
                    />
                  </div>
                )}

                {activeModal === 'category' && (
                  <TealSelect
                    label="New Category"
                    placeholder="Select category"
                    value={targetCategory}
                    options={categoryOptionsForModal}
                    clearable={false}
                    onChange={setTargetCategory}
                  />
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3.5 border-t border-[#c5ebe2] bg-[#eef8f5] rounded-b-[13px] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-2 rounded-[8px] border border-[#b9ddd5] bg-white text-[13px] font-semibold text-[#044642] hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    saving ||
                    (activeModal === 'department' && !targetDepartment) ||
                    (activeModal === 'group' && (groupRuleInfo.mixed || !targetGroup)) ||
                    (activeModal === 'section' && !targetSection) ||
                    (activeModal === 'category' && !targetCategory)
                  }
                  onClick={handleSaveBulkAction}
                  className="px-4 py-2 rounded-[8px] text-[13px] font-semibold text-white cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{
                    background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
                  }}
                >
                  {saving ? 'Updating...' : 'Save Changes'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
