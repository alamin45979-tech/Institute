import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Trash2, X } from 'lucide-react';
import { bulkUpdateStudents, deleteStudentsBatch } from '../services/studentService';
import { loadSharedUpdateFilter, saveSharedUpdateFilter } from '../lib/studentUpdateShared';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  InstituteStats,
  StudentRecord,
} from '../types/portal';

interface StudentStatusPageProps {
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

export const StudentStatusPage: React.FC<StudentStatusPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  students,
  onStudentsUpdated,
}) => {
  const savedShared = useMemo(() => loadSharedUpdateFilter(institute.id), [institute.id]);
  const defaultYear =
    savedShared?.year ||
    masterConfig.activeYear ||
    masterConfig.academicYears[0] ||
    String(new Date().getFullYear());
  const defaultDept = savedShared?.dept || '';
  const defaultCombo = savedShared?.comboKey || '';
  const [initCls, initSh, initSec] = defaultCombo ? defaultCombo.split('|||') : ['', '', ''];

  // Top filter state
  const [fYear, setFYear] = useState<string>(defaultYear);
  const [fDept, setFDept] = useState<string>(defaultDept);
  const [fComboKey, setFComboKey] = useState<string>(defaultCombo);
  const [appliedFilters, setAppliedFilters] = useState<{
    year: string;
    dept: string;
    className: string;
    shift: string;
    section: string;
  } | null>(
    defaultYear && defaultDept && initCls && initSec
      ? {
          year: defaultYear,
          dept: defaultDept,
          className: initCls,
          shift: initSh || '',
          section: initSec,
        }
      : null
  );

  // Table state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [keyword, setKeyword] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [rowsPerPage, setRowsPerPage] = useState<number>(15);

  // Status change modal state
  const [statusModalOpen, setStatusModalOpen] = useState<boolean>(false);
  const [targetStatus, setTargetStatus] = useState<'active' | 'inactive'>('active');
  const [statusNote, setStatusNote] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  // Permanent delete modal state (preserved per user requirement)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Toast / inline banner
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  };

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Year options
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

  // Class-Shift-Section combos filtered by department
  const comboList = useMemo<PlacementCombo[]>(() => {
    if (!fDept) return [];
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
      if (fYear && row.academicYear && row.academicYear !== fYear) continue;
      if (fDept && row.department && row.department !== fDept) continue;
      const shiftName = row.shift || masterConfig.shifts?.[0] || 'Day';
      const secs = row.sections?.length ? row.sections : masterConfig.sections || ['A'];
      for (const sec of secs) {
        addCombo(row.className, shiftName, sec);
      }
    }

    students.forEach((s) => {
      if (s.department === fDept && (!fYear || s.academicYear === fYear)) {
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

    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [fDept, fYear, mappingsConfig, masterConfig, students]);

  const comboOptions = useMemo<SelectOption[]>(
    () => comboList.map((c) => ({ value: c.key, label: c.label })),
    [comboList]
  );

  // Reset combo when department changes
  const handleDeptChange = (nextDept: string) => {
    setFDept(nextDept);
    setFComboKey('');
  };

  const canSearch = Boolean(fYear && fDept && fComboKey);

  const handleSearch = () => {
    if (!canSearch) return;
    const combo = comboList.find((c) => c.key === fComboKey);
    if (!combo) return;
    setAppliedFilters({
      year: fYear,
      dept: fDept,
      className: combo.className,
      shift: combo.shift,
      section: combo.section,
    });
    saveSharedUpdateFilter(institute.id, { year: fYear, dept: fDept, comboKey: fComboKey });
    setSelectedIds(new Set());
    setKeyword('');
    setPage(1);
    setToast(null);
  };

  // Filtered students (ALL statuses: both Active and Inactive)
  const scopedStudents = useMemo<StudentRecord[]>(() => {
    if (!appliedFilters) return [];
    return students
      .filter(
        (s) =>
          s.academicYear === appliedFilters.year &&
          s.department === appliedFilters.dept &&
          s.className === appliedFilters.className &&
          s.shift === appliedFilters.shift &&
          s.section === appliedFilters.section
      )
      .sort(sortByRollThenName);
  }, [students, appliedFilters]);

  const filteredStudents = useMemo<StudentRecord[]>(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return scopedStudents;
    return scopedStudents.filter((s) => {
      const statusText = s.status === 'inactive' ? 'inactive' : 'active';
      return (
        (s.studentCode || '').toLowerCase().includes(q) ||
        (s.name || '').toLowerCase().includes(q) ||
        (s.nameBn || '').toLowerCase().includes(q) ||
        (s.roll || '').toLowerCase().includes(q) ||
        (s.gender || '').toLowerCase().includes(q) ||
        statusText.includes(q)
      );
    });
  }, [scopedStudents, keyword]);

  // Pagination
  const totalCount = filteredStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const pageStudents = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return filteredStudents.slice(start, start + rowsPerPage);
  }, [filteredStudents, safePage, rowsPerPage]);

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
  const allFilteredSelected =
    filteredStudents.length > 0 && filteredStudents.every((s) => selectedIds.has(s.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredStudents.map((s) => s.id)));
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

  const handleClear = () => {
    setSelectedIds(new Set());
    setKeyword('');
    setPage(1);
    setToast(null);
  };

  // Selected preview students for modals
  const selectedStudents = useMemo(
    () => students.filter((s) => selectedIds.has(s.id)),
    [students, selectedIds]
  );

  // Open Change Status modal
  const handleOpenStatusModal = () => {
    if (!canEdit || selectedIds.size === 0) return;
    // Smart default: if all selected are active, suggest inactive; otherwise active
    const allActive =
      selectedStudents.length > 0 && selectedStudents.every((s) => s.status === 'active');
    setTargetStatus(allActive ? 'inactive' : 'active');
    setStatusNote('');
    setStatusModalOpen(true);
  };

  const handleConfirmStatusChange = async () => {
    if (!canEdit || selectedIds.size === 0) return;
    setSaving(true);
    setToast(null);
    try {
      const trimmedNote = statusNote.trim();
      const updates = Array.from(selectedIds).map((id) => {
        const patch: Partial<StudentRecord> = { status: targetStatus };
        if (trimmedNote) patch.statusNote = trimmedNote;
        return { id, patch };
      });
      const { allStudents, nextStats } = await bulkUpdateStudents(institute, currentUid, updates);
      onStudentsUpdated(allStudents, nextStats);
      const count = updates.length;
      setStatusModalOpen(false);
      setStatusNote('');
      setSelectedIds(new Set());
      showToast(
        'success',
        `Updated status to ${targetStatus === 'active' ? 'Active' : 'Inactive'} for ${count} student(s).`
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to update student status.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!canEdit || selectedIds.size === 0) return;
    setDeleting(true);
    setToast(null);
    try {
      const idsToDelete = Array.from(selectedIds);
      const { allStudents, nextStats, deletedCount } = await deleteStudentsBatch(
        institute,
        currentUid,
        idsToDelete
      );
      onStudentsUpdated(allStudents, nextStats);
      setDeleteConfirmOpen(false);
      setSelectedIds(new Set());
      showToast('success', `Permanently deleted ${deletedCount} student(s).`);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to delete student(s).'
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] pb-10">
      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className={`mb-4 rounded-[10px] border px-4 py-3 text-[13px] font-medium flex items-center justify-between gap-3 ${
              toast.type === 'success'
                ? 'bg-[#ecfdf5] border-[#34d399] text-[#047857]'
                : 'bg-[#fef2f2] border-[#f87171] text-[#b91c1c]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {toast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <X className="w-4 h-4 shrink-0" />
              )}
              <span className="truncate">{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
              aria-label="Close notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Card 1: Top Filter Card */}
      <div className="relative mt-[19.5px]">
        {/* Floating Gradient Badge */}
        <div
          className="absolute top-[-19.5px] left-[17px] z-10 max-w-[90%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center shadow-[0_2px_6px_rgba(3,49,47,0.2)]"
          style={{ background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)' }}
        >
          <span className="text-[14px] font-semibold text-white whitespace-nowrap truncate">
            Student Status
          </span>
        </div>

        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px]">
          <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[24px] px-[16px] pb-[10px]">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect
                  label="Academic Year"
                  value={fYear}
                  placeholder="Select academic year"
                  options={yearOptions}
                  clearable
                  onChange={setFYear}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Select department"
                  value={fDept}
                  placeholder="Department"
                  options={deptOptions}
                  clearable
                  onChange={handleDeptChange}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Class-Shift-Section"
                  value={fComboKey}
                  placeholder="Select class-shift-section"
                  options={comboOptions}
                  disabled={!fDept}
                  clearable
                  onChange={setFComboKey}
                />
              </div>

              <div className="md:mt-[27px] mb-[14px]">
                <button
                  type="button"
                  disabled={!canSearch}
                  onClick={handleSearch}
                  className={`w-full md:w-auto min-w-[116px] min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-2 text-[14px] font-semibold text-white transition-opacity select-none ${
                    canSearch
                      ? 'cursor-pointer hover:opacity-95 shadow-[0_2px_6px_rgba(7,90,84,0.22)]'
                      : 'opacity-55 cursor-not-allowed'
                  }`}
                  style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <circle
                      cx="11"
                      cy="11"
                      r="7"
                      stroke="white"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M20 20L16 16"
                      stroke="white"
                      strokeWidth="2"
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

      {/* Empty State Before Valid Search */}
      {!appliedFilters ? (
        <div className="p-8 mt-[28px] bg-white border border-[#b9ddd5] rounded-[12px] flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-full bg-[#e1f5f0] border border-[#b9ddd5] flex items-center justify-center mb-3.5">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <circle
                cx="11"
                cy="11"
                r="7"
                stroke="#0f8f7f"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M20 20L16 16"
                stroke="#0f8f7f"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <p className="text-[14px] font-medium text-[#3b6a69]">
            Please select all filter criteria to search for students
          </p>
        </div>
      ) : (
        /* Card 2: Main Status Table Card */
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px] mt-[28px]">
          <div
            className="bg-white border border-[#98d9cc]/90 rounded-[16px] overflow-hidden"
            style={{ boxShadow: '0px 2px 8px rgba(0, 0, 0, 0.04)' }}
          >
            {/* Table Card Top Bar */}
            <div className="px-5 py-4 border-b border-[#98d9cc]/80 bg-white">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-bold text-[#12343a]">
                    Total records: {totalCount}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-[8px]">
                  {/* Change Status Button */}
                  <button
                    type="button"
                    disabled={!canEdit || selectedIds.size === 0}
                    onClick={handleOpenStatusModal}
                    className={`w-full sm:w-auto min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center text-[14px] font-semibold text-white whitespace-nowrap transition-opacity select-none ${
                      canEdit && selectedIds.size > 0
                        ? 'opacity-100 cursor-pointer hover:opacity-95'
                        : 'opacity-60 cursor-not-allowed'
                    }`}
                    style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="mr-2 shrink-0">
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
                    <span>Change Status</span>
                  </button>

                  {/* Preserved Permanent Delete Button (visible when students selected & editable) */}
                  {canEdit && selectedIds.size > 0 && (
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setDeleteConfirmOpen(true)}
                      className="w-full sm:w-auto min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-1.5 text-[14px] font-semibold text-white whitespace-nowrap bg-[#dc2626] hover:bg-[#b91c1c] disabled:opacity-60 transition-colors cursor-pointer select-none"
                    >
                      <Trash2 className="w-4 h-4 shrink-0" />
                      <span>Delete ({selectedIds.size})</span>
                    </button>
                  )}

                  {/* Clear Button */}
                  <button
                    type="button"
                    onClick={handleClear}
                    className="w-full sm:w-auto min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center text-[14px] font-semibold text-white whitespace-nowrap cursor-pointer hover:opacity-95 transition-opacity select-none"
                    style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="mr-2 shrink-0">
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

                  {/* Search by keyword */}
                  <div
                    className="w-full sm:w-56 h-[43px] rounded-lg px-[10.5px] border border-[#b9ddd5] bg-white flex items-center overflow-hidden focus-within:border-[#0f8f7f] focus-within:ring-2 focus-within:ring-[#5dcbbb]/25 transition-colors"
                    style={{
                      boxShadow:
                        '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="mr-2 shrink-0">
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
                      className="w-full h-full bg-transparent text-[13.5px] text-[#12343a] placeholder:text-[#86aaa6] outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Table Container */}
            <div className="w-full overflow-x-auto">
              <div className="min-w-[742px] w-full">
                {/* Header Row */}
                <div
                  className="flex flex-row items-stretch"
                  style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}
                >
                  <div className="flex-[0_0_56px] w-[56px] min-w-[56px] shrink-0 px-[16px] py-[12px] border-r border-white/10 flex items-center justify-center">
                    <CheckBox
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      onDarkHeader
                      disabled={filteredStudents.length === 0}
                      ariaLabel="Select all students"
                    />
                  </div>
                  <div className="flex-[0_0_76px] w-[76px] min-w-[76px] shrink-0 px-[16px] py-[12px] border-r border-white/10 flex items-center justify-center">
                    <span className="text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                      SL
                    </span>
                  </div>
                  <div className="flex-[1.2_0_130px] min-w-[130px] px-[16px] py-[12px] border-r border-white/10 flex items-center justify-start">
                    <span className="text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left">
                      Student ID
                    </span>
                  </div>
                  <div className="flex-[2_0_180px] min-w-[180px] px-[16px] py-[12px] border-r border-white/10 flex items-center justify-start">
                    <span className="text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left">
                      Student Name
                    </span>
                  </div>
                  <div className="flex-[0.8_0_100px] min-w-[100px] px-[16px] py-[12px] border-r border-white/10 flex items-center justify-center">
                    <span className="text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                      Class Roll
                    </span>
                  </div>
                  <div className="flex-[1_0_100px] min-w-[100px] px-[16px] py-[12px] border-r border-white/10 flex items-center justify-center">
                    <span className="text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                      Gender
                    </span>
                  </div>
                  <div className="flex-[1_0_140px] min-w-[140px] px-[16px] py-[12px] flex items-center justify-center">
                    <span className="text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                      Status
                    </span>
                  </div>
                </div>

                {/* Body Rows */}
                {pageStudents.length === 0 ? (
                  <div className="px-6 py-12 text-center bg-white text-[13.5px] text-[#5e8583]">
                    No students found for the selected criteria.
                  </div>
                ) : (
                  pageStudents.map((student, idx) => {
                    const sl = (safePage - 1) * rowsPerPage + idx + 1;
                    const isSelected = selectedIds.has(student.id);
                    const isActive = student.status !== 'inactive';
                    const rowBg = isSelected
                      ? 'bg-[#d8f3ec]'
                      : idx % 2 === 1
                      ? 'bg-[#e1f5f0]/60'
                      : 'bg-white';

                    return (
                      <div
                        key={student.id}
                        onClick={() => toggleSelectOne(student.id)}
                        className={`flex flex-row items-stretch border-b border-[#c5ebe2] transition-colors cursor-pointer ${rowBg} hover:bg-[#e5f8f4]/40`}
                      >
                        <div className="flex-[0_0_56px] w-[56px] min-w-[56px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-center">
                          <CheckBox
                            checked={isSelected}
                            onChange={() => toggleSelectOne(student.id)}
                            ariaLabel={`Select ${student.name}`}
                          />
                        </div>
                        <div className="flex-[0_0_76px] w-[76px] min-w-[76px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-center">
                          <span className="text-[13px] text-[#12343a]">{sl}</span>
                        </div>
                        <div className="flex-[1.2_0_130px] min-w-[130px] px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-start break-words">
                          <span className="text-[13px] text-[#12343a]">{student.studentCode || ''}</span>
                        </div>
                        <div className="flex-[2_0_180px] min-w-[180px] px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-start break-words">
                          <span className="text-[13px] text-[#12343a]">{student.name || ''}</span>
                        </div>
                        <div className="flex-[0.8_0_100px] min-w-[100px] px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-center">
                          <span className="text-[13px] text-[#12343a]">{student.roll || ''}</span>
                        </div>
                        <div className="flex-[1_0_100px] min-w-[100px] px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-center">
                          <span className="text-[13px] text-[#12343a]">{student.gender || ''}</span>
                        </div>
                        <div className="flex-[1_0_140px] min-w-[140px] px-[16px] py-[12px] flex items-center justify-center">
                          {isActive ? (
                            <span className="min-w-[96px] px-[12px] py-[5px] rounded-full border border-[#34d399] bg-[#ecfdf5] inline-flex items-center justify-center gap-[7px]">
                              <span className="w-2 h-2 rounded-full bg-[#10b981] shrink-0" />
                              <span className="text-[12.5px] font-bold text-[#047857]">Active</span>
                            </span>
                          ) : (
                            <span className="min-w-[96px] px-[12px] py-[5px] rounded-full border border-[#f87171] bg-[#fef2f2] inline-flex items-center justify-center gap-[7px]">
                              <span className="w-2 h-2 rounded-full bg-[#ef4444] shrink-0" />
                              <span className="text-[12.5px] font-bold text-[#b91c1c]">Inactive</span>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Pagination Footer */}
            <div className="bg-[#eef8f5] border-t border-[#98d9cc] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center justify-between sm:justify-start gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#5e8583]">Rows</span>
                  <div className="w-[74px]">
                    <TealSelect
                      value={String(rowsPerPage)}
                      placeholder="15"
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
                <span className="text-xs font-semibold text-[#5e8583] whitespace-nowrap">
                  {rangeStart}-{rangeEnd} of {totalCount}
                </span>
              </div>

              <div className="flex items-center justify-center gap-[6px] flex-wrap">
                {/* First page << */}
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(1)}
                  aria-label="First page"
                  className={`h-9 w-9 rounded-xl border border-[#98d9cc] bg-white flex items-center justify-center transition-opacity ${
                    safePage <= 1 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer hover:bg-[#e1f5f0]'
                  }`}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M11 17L6 12L11 7M18 17L13 12L18 7"
                      stroke="#0f8f7f"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>

                {/* Prev page < */}
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className={`h-9 w-9 rounded-xl border border-[#98d9cc] bg-white flex items-center justify-center transition-opacity ${
                    safePage <= 1 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer hover:bg-[#e1f5f0]'
                  }`}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M15 18L9 12L15 6"
                      stroke="#0f8f7f"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>

                {/* Numbered Page Buttons */}
                {visiblePageNumbers.map((num) => {
                  const active = num === safePage;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setPage(num)}
                      className={`h-9 min-w-[36px] px-1.5 rounded-xl border text-sm flex items-center justify-center cursor-pointer transition-all ${
                        active
                          ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white font-bold shadow-[0_3px_6px_rgba(15,143,127,0.3)]'
                          : 'bg-white border-[#98d9cc] text-[#12343a] font-medium hover:bg-[#e1f5f0]'
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}

                {/* Next page > */}
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                  className={`h-9 w-9 rounded-xl border border-[#98d9cc] bg-white flex items-center justify-center transition-opacity ${
                    safePage >= totalPages
                      ? 'opacity-30 cursor-not-allowed'
                      : 'cursor-pointer hover:bg-[#e1f5f0]'
                  }`}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M9 18L15 12L9 6"
                      stroke="#0f8f7f"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>

                {/* Last page >> */}
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(totalPages)}
                  aria-label="Last page"
                  className={`h-9 w-9 rounded-xl border border-[#98d9cc] bg-white flex items-center justify-center transition-opacity ${
                    safePage >= totalPages
                      ? 'opacity-30 cursor-not-allowed'
                      : 'cursor-pointer hover:bg-[#e1f5f0]'
                  }`}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M13 17L18 12L13 7M6 17L11 12L6 7"
                      stroke="#0f8f7f"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Change Status Modal */}
      <AnimatePresence>
        {statusModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => {
              if (!saving) setStatusModalOpen(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-md bg-white border border-[#b9ddd5] rounded-[16px] overflow-hidden shadow-[0_18px_48px_rgba(3,49,47,0.22)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="px-5 py-4 flex items-center justify-between"
                style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}
              >
                <h3 className="text-[15px] font-bold text-white">Change Student Status</h3>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setStatusModalOpen(false)}
                  className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <p className="text-[13.5px] text-[#3b6a69]">
                  Selected students:{' '}
                  <span className="font-bold text-[#12343a]">{selectedIds.size}</span>
                </p>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setTargetStatus('active')}
                    className={`rounded-[12px] border-2 px-4 py-3.5 flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      targetStatus === 'active'
                        ? 'border-[#10b981] bg-[#ecfdf5] shadow-[0_2px_8px_rgba(16,185,129,0.18)]'
                        : 'border-[#d6ece7] bg-white hover:bg-[#f4fbf9]'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]" />
                    <span className="text-[13.5px] font-bold text-[#047857]">Active</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTargetStatus('inactive')}
                    className={`rounded-[12px] border-2 px-4 py-3.5 flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      targetStatus === 'inactive'
                        ? 'border-[#ef4444] bg-[#fef2f2] shadow-[0_2px_8px_rgba(239,68,68,0.18)]'
                        : 'border-[#d6ece7] bg-white hover:bg-[#f4fbf9]'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444]" />
                    <span className="text-[13.5px] font-bold text-[#b91c1c]">Inactive</span>
                  </button>
                </div>

                <div>
                  <label className="block text-[13px] font-semibold text-[#12343a] mb-1.5">
                    Remark / Reason <span className="font-normal text-[#6f9794]">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={statusNote}
                    onChange={(e) => setStatusNote(e.target.value)}
                    placeholder="e.g. TC issued, Re-admitted"
                    className="w-full h-[42px] px-3.5 rounded-[8px] border border-[#b9ddd5] text-[13.5px] text-[#12343a] placeholder:text-[#86aaa6] focus:border-[#0f8f7f] focus:ring-2 focus:ring-[#5dcbbb]/20 outline-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setStatusModalOpen(false)}
                    className="h-[40px] px-4 rounded-[8px] border border-[#b9ddd5] bg-white text-[13.5px] font-semibold text-[#3b6a69] hover:bg-[#eef8f5] cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleConfirmStatusChange()}
                    className="h-[40px] px-5 rounded-[8px] text-[13.5px] font-semibold text-white cursor-pointer hover:opacity-95 disabled:opacity-60"
                    style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
                  >
                    {saving ? 'Updating...' : 'Apply Status'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirm Permanent Delete Modal */}
      <AnimatePresence>
        {deleteConfirmOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => {
              if (!deleting) setDeleteConfirmOpen(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-md bg-white border border-rose-200 rounded-[16px] overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.22)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-[#dc2626] flex items-center justify-between">
                <div className="flex items-center gap-2 text-white">
                  <Trash2 className="w-4 h-4" />
                  <h3 className="text-[15px] font-bold">Confirm Permanent Delete</h3>
                </div>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteConfirmOpen(false)}
                  className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <p className="text-[13.5px] text-slate-700 leading-relaxed">
                  Are you sure you want to permanently delete{' '}
                  <span className="font-bold text-slate-900">{selectedIds.size}</span> selected
                  student(s)? This action cannot be undone.
                </p>

                {selectedStudents.length > 0 && (
                  <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-[10px] divide-y divide-slate-100 bg-slate-50/60">
                    {selectedStudents.slice(0, 8).map((st) => (
                      <div key={st.id} className="px-3 py-2 text-[12.5px] flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800 truncate">{st.name}</span>
                        <span className="text-slate-500 shrink-0">
                          ID: {st.studentCode} · Roll {st.roll}
                        </span>
                      </div>
                    ))}
                    {selectedStudents.length > 8 && (
                      <div className="px-3 py-1.5 text-[12px] text-slate-500 text-center">
                        +{selectedStudents.length - 8} more student(s)
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setDeleteConfirmOpen(false)}
                    className="h-[40px] px-4 rounded-[8px] border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleConfirmDelete()}
                    className="h-[40px] px-5 rounded-[8px] bg-[#dc2626] hover:bg-[#b91c1c] text-[13.5px] font-semibold text-white cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{deleting ? 'Deleting...' : 'Delete Permanently'}</span>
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
