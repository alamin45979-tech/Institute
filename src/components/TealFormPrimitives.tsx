import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Check, CheckCircle2, X } from 'lucide-react';

export interface TealSelectOption {
  value: string;
  label: string;
}

export const DEFAULT_ROWS_OPTIONS: TealSelectOption[] = [
  { value: '10', label: '10' },
  { value: '15', label: '15' },
  { value: '25', label: '25' },
  { value: '50', label: '50' },
  { value: '100', label: '100' },
];

export function getClassSortRank(className: string): number {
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

export function sortClassesSequentially(list: string[]): string[] {
  return [...list].sort((a, b) => {
    const ra = getClassSortRank(a);
    const rb = getClassSortRank(b);
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b);
  });
}

export function stripDuplicateYearSuffix(title: string): string {
  return title
    .replace(/\s*\d{4}\s*\(\s*\d{4}\s*\)\s*/g, ' ')
    .replace(/\s*\(\s*\d{4}\s*\)\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export const FloatingSectionCard: React.FC<{
  badge: string;
  className?: string;
  children: React.ReactNode;
}> = ({ badge, className = '', children }) => (
  <div className={`bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px] ${className}`}>
    <div className="relative mt-[19.5px]">
      <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[24px] px-[14px] sm:px-[16px] pb-[14px]">
        {children}
      </div>
      <div
        className="absolute top-[-19.5px] left-[17px] max-w-[90%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center overflow-hidden pointer-events-none"
        style={{ background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)' }}
      >
        <span className="text-white text-[14px] font-semibold truncate">{badge}</span>
      </div>
    </div>
  </div>
);

export const TealToast: React.FC<{
  feedback: { type: 'success' | 'error'; text: string } | null;
  onClose: () => void;
}> = ({ feedback, onClose }) => {
  if (!feedback) return null;
  return (
    <div
      className={`mb-3 p-3 rounded-xl border text-xs sm:text-[13px] flex items-center justify-between gap-2 ${
        feedback.type === 'success'
          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
          : 'bg-rose-50 border-rose-200 text-rose-800'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {feedback.type === 'success' ? (
          <CheckCircle2 className="w-4 h-4 shrink-0" />
        ) : (
          <AlertCircle className="w-4 h-4 shrink-0" />
        )}
        <span className="truncate">{feedback.text}</span>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="text-current/70 hover:text-current cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export const TealSelect: React.FC<{
  label?: string;
  required?: boolean;
  value: string;
  placeholder: string;
  options: TealSelectOption[];
  disabled?: boolean;
  clearable?: boolean;
  openUpward?: boolean;
  onChange: (value: string) => void;
}> = ({
  label,
  required = false,
  value,
  placeholder,
  options,
  disabled = false,
  clearable = true,
  openUpward = false,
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

  const selectedOption = options.find((opt) => opt.value === value);

  return (
    <div ref={rootRef} className="relative">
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

export const TealMultiChipSelect: React.FC<{
  label: string;
  required?: boolean;
  placeholder: string;
  options: TealSelectOption[];
  values: string[];
  onChange: (next: string[]) => void;
  maxVisibleChips?: number;
}> = ({
  label,
  required = false,
  placeholder,
  options,
  values,
  onChange,
  maxVisibleChips = 4,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(true);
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

  const filtered = options.filter((o) =>
    o.label.toLowerCase().includes(query.trim().toLowerCase())
  );
  const labelMap = new Map(options.map((o) => [o.value, o.label]));
  const visibleValues = expanded ? values : values.slice(0, maxVisibleChips);
  const canToggleMore = values.length > maxVisibleChips;

  const toggle = (val: string) => {
    if (values.includes(val)) onChange(values.filter((v) => v !== val));
    else onChange([...values, val]);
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
        tabIndex={0}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
        className={`min-h-[45px] w-full rounded-[8px] border bg-white pl-[10px] pr-[8px] py-[6px] flex items-center justify-between gap-1.5 transition-colors outline-none select-none cursor-pointer ${
          open ? 'border-[#5dcbbb] ring-2 ring-[#5dcbbb]/20' : 'border-[#b9ddd5] hover:border-[#5dcbbb]'
        }`}
        style={{ boxShadow: '0px 1px 2px rgba(18, 18, 23, 0.05)' }}
      >
        <div className="flex-1 flex flex-wrap items-center gap-1.5 min-w-0">
          {values.length === 0 ? (
            <span className="text-[14px] text-[#86aaa6] px-1 truncate">{placeholder}</span>
          ) : (
            <>
              {visibleValues.map((val) => (
                <span
                  key={val}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#075a54] text-white text-[12.5px] font-medium ps-3 pe-1.5 py-1 max-w-full"
                >
                  <span className="truncate">{labelMap.get(val) || val}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${labelMap.get(val) || val}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(values.filter((v) => v !== val));
                    }}
                    className="w-4 h-4 rounded-full bg-white text-[#075a54] flex items-center justify-center hover:bg-[#e5f8f4] cursor-pointer shrink-0"
                  >
                    <X className="w-2.5 h-2.5" strokeWidth={2.75} />
                  </button>
                </span>
              ))}
              {canToggleMore && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded((p) => !p);
                  }}
                  className="text-[12px] font-semibold text-[#0f8f7f] hover:underline px-1 cursor-pointer"
                >
                  {expanded ? 'See less' : `See more (+${values.length - maxVisibleChips})`}
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex items-center shrink-0">
          {values.length > 0 && (
            <button
              type="button"
              aria-label={`Clear ${label}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange([]);
              }}
              className="mr-1 rounded-full p-0.5 hover:bg-slate-100 transition-colors cursor-pointer flex items-center justify-center"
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
            className="flex items-center justify-center h-6 w-6"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M6 9L12 15L18 9" stroke="#075a54" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </motion.div>
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="absolute z-[120] left-0 right-0 top-[calc(100%+4px)] bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_25px_-5px_rgba(3,49,47,0.18)] overflow-hidden"
          >
            <div className="p-2 bg-[#075a54]">
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  placeholder="Search"
                  className="w-full h-[36px] rounded-[6px] border border-white/25 bg-white/10 px-3 pr-8 text-[13px] text-white placeholder:text-white/70 outline-none focus:bg-white/15"
                />
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  className="absolute right-2.5 pointer-events-none"
                >
                  <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="1.9" />
                  <path d="M20 20L16 16" stroke="white" strokeWidth="1.9" strokeLinecap="round" />
                </svg>
              </div>
            </div>
            <div className="max-h-[230px] overflow-y-auto py-1">
              {filtered.length === 0 ? (
                <div className="px-3.5 py-2.5 text-[13px] text-[#86aaa6] text-center">No options</div>
              ) : (
                filtered.map((opt) => {
                  const checked = values.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle(opt.value);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 text-[13.5px] flex items-center gap-2.5 transition-colors cursor-pointer ${
                        checked
                          ? 'bg-[#e5f8f4] text-[#075a54] font-semibold'
                          : 'text-[#12343a] hover:bg-[#eef8f5]'
                      }`}
                    >
                      <span
                        className={`w-[16px] h-[16px] rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-emerald-500 border-emerald-500 text-white'
                            : 'border-[#b9ddd5] bg-white'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" strokeWidth={3} />}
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

export const TealEmptyBox: React.FC<{ title: string; subtitle?: string }> = ({
  title,
  subtitle = 'There are no records to display.',
}) => (
  <div className="py-10 px-4 text-center flex flex-col items-center justify-center gap-2 bg-white">
    <div className="w-11 h-11 rounded-full bg-[#eef8f5] border border-[#b9ddd5] flex items-center justify-center text-[#0f8f7f]">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
        <path
          d="M4 7H20M4 12H16M4 17H12"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    </div>
    <div className="text-[13.5px] font-semibold text-[#12343a]">{title}</div>
    <div className="text-[12px] text-[#64748b]">{subtitle}</div>
  </div>
);

export const TealPagination: React.FC<{
  totalCount: number;
  rowsPerPage: number;
  currentPage: number;
  onRowsPerPageChange: (next: number) => void;
  onPageChange: (page: number) => void;
}> = ({ totalCount, rowsPerPage, currentPage, onRowsPerPageChange, onPageChange }) => {
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const rangeStart = totalCount === 0 ? 0 : (safePage - 1) * rowsPerPage + 1;
  const rangeEnd = Math.min(safePage * rowsPerPage, totalCount);

  const pages: number[] = [];
  let start = Math.max(1, safePage - 2);
  const end = Math.min(totalPages, start + 4);
  start = Math.max(1, end - 4);
  for (let i = start; i <= end; i += 1) pages.push(i);

  return (
    <div className="bg-[#eef8f5] border-t border-[#98d9cc] px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#0f8f7f]">Rows</span>
          <div className="w-[100px]">
            <TealSelect
              value={String(rowsPerPage)}
              placeholder="15"
              options={DEFAULT_ROWS_OPTIONS}
              clearable={false}
              openUpward
              onChange={(val) => onRowsPerPageChange(Number(val) || 15)}
            />
          </div>
        </div>
        <div className="text-xs font-semibold text-[#0f8f7f] tabular-nums">
          {rangeStart}-{rangeEnd} of {totalCount}
        </div>
      </div>

      <div className="flex items-center justify-center gap-[6px]">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(1)}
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
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          aria-label="Previous page"
          className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer hover:bg-[#e5f8f4] transition-colors"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
            <path d="M15 18L9 12L15 6" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {pages.map((num) => (
          <button
            key={num}
            type="button"
            onClick={() => onPageChange(num)}
            className={`h-9 min-w-[36px] px-1.5 rounded-xl border text-sm flex items-center justify-center transition-colors cursor-pointer ${
              num === safePage
                ? 'bg-[#0f8f7f] border-[#0f8f7f] text-[#f0fbf8] font-bold shadow-[0_3px_6px_rgba(15,143,127,0.3)]'
                : 'bg-white border-[#98d9cc] text-[#075a54] font-medium hover:bg-[#e5f8f4]'
            }`}
          >
            {num}
          </button>
        ))}
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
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
          onClick={() => onPageChange(totalPages)}
          aria-label="Last page"
          className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer hover:bg-[#e5f8f4] transition-colors"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
            <path d="M6 17L11 12L6 7M13 17L18 12L13 7" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  );
};
