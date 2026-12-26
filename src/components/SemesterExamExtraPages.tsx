import React, { useMemo, useState } from 'react';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { saveExamSetupMeta } from '../services/examService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamDateConfigItem,
  ExamGraceMarkConfig,
  ExamManualAttendanceItem,
  ExamSetupPayload,
  Institute,
  InstituteStats,
  StudentRecord,
  SubjectsPayload,
} from '../types/portal';
import {
  FloatingSectionCard,
  getClassSortRank,
  sortClassesSequentially,
  stripDuplicateYearSuffix,
  TealEmptyBox,
  TealPagination,
  TealSelect,
  TealSelectOption,
  TealToast,
} from './TealFormPrimitives';

export interface SemExamExtraPageProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  subjectsConfig: SubjectsPayload;
  examSetup: ExamSetupPayload;
  students: StudentRecord[];
  onExamSetupUpdated: (nextSetup: ExamSetupPayload, nextStats: InstituteStats) => void;
}

const DEFAULT_YEAR_FALLBACK = '2026';

function buildYearOptions(master: AcademicMasterPayload): TealSelectOption[] {
  const list =
    master.academicYears && master.academicYears.length > 0
      ? master.academicYears
      : [master.activeYear || DEFAULT_YEAR_FALLBACK];
  return Array.from(new Set(list)).map((y) => ({ value: y, label: y }));
}

function buildDeptOptions(
  master: AcademicMasterPayload,
  mappings: ClassMappingsPayload | null
): TealSelectOption[] {
  const set = new Set<string>(master.departments || []);
  (mappings?.rows || []).forEach((r) => {
    if (r.active && r.department) set.add(r.department);
  });
  if (set.size === 0) set.add('School');
  return Array.from(set).map((d) => ({ value: d, label: d }));
}

function buildClassOptions(
  master: AcademicMasterPayload,
  mappings: ClassMappingsPayload | null,
  department: string
): TealSelectOption[] {
  const set = new Set<string>();
  (mappings?.rows || []).forEach((r) => {
    if (r.active && (!department || r.department === department) && r.className) {
      set.add(r.className);
    }
  });
  if (set.size === 0) {
    (master.classes || []).forEach((c) => set.add(c));
  }
  return sortClassesSequentially(Array.from(set)).map((c) => ({ value: c, label: c }));
}

interface ClassShiftSectionMeta {
  value: string;
  label: string;
  className: string;
  shift: string;
  section: string;
}

function buildClassShiftSectionOptions(
  master: AcademicMasterPayload,
  mappings: ClassMappingsPayload | null,
  department: string,
  academicYear: string
): ClassShiftSectionMeta[] {
  const items: ClassShiftSectionMeta[] = [];
  const seen = new Set<string>();

  const rows = (mappings?.rows || []).filter(
    (r) =>
      r.active &&
      (!department || r.department === department) &&
      (!academicYear || !r.academicYear || r.academicYear === academicYear)
  );

  rows.forEach((r) => {
    const sections = r.sections && r.sections.length > 0 ? r.sections : master.sections || ['A'];
    const shift = r.shift || master.shifts?.[0] || 'Day';
    sections.forEach((sec) => {
      const value = `${r.className}|||${shift}|||${sec}`;
      if (seen.has(value)) return;
      seen.add(value);
      items.push({
        value,
        label: `${r.className} - ${shift} - ${sec}`,
        className: r.className,
        shift,
        section: sec,
      });
    });
  });

  if (items.length === 0) {
    const classes = sortClassesSequentially(master.classes || []);
    const shift = master.shifts?.[0] || 'Day';
    const section = master.sections?.[0] || 'A';
    classes.forEach((cls) => {
      const value = `${cls}|||${shift}|||${section}`;
      if (seen.has(value)) return;
      seen.add(value);
      items.push({
        value,
        label: `${cls} - ${shift} - ${section}`,
        className: cls,
        shift,
        section,
      });
    });
  }

  return items.sort((a, b) => {
    const rc = getClassSortRank(a.className) - getClassSortRank(b.className);
    if (rc !== 0) return rc;
    const rs = a.shift.localeCompare(b.shift);
    if (rs !== 0) return rs;
    return a.section.localeCompare(b.section);
  });
}

function parseCSS(value: string): { className: string; shift: string; section: string } {
  const [className = '', shift = '', section = ''] = value.split('|||');
  return { className, shift, section };
}

/* =====================================================================
   8. EXAM DATE CONFIGURE (examdateconfigure/examdateconfigure)
   Tabs: Date settings | Update
   ===================================================================== */
export const SemExamDatePage: React.FC<
  Omit<SemExamExtraPageProps, 'subjectsConfig' | 'students'>
> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  examSetup,
  onExamSetupUpdated,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );
  const defaultYear = masterConfig.activeYear || yearOptions[0]?.value || DEFAULT_YEAR_FALLBACK;
  const defaultDept = deptOptions[0]?.value || 'School';

  const [tab, setTab] = useState<'settings' | 'update'>('settings');
  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [className, setClassName] = useState('');
  const [hasSearched, setHasSearched] = useState(false);

  // Draft rows indexed by examId
  const [drafts, setDrafts] = useState<
    Record<
      string,
      { startDate: string; endDate: string; publishDate: string; workingDays: string; remark: string }
    >
  >({});

  // Update tab state
  const [updYear, setUpdYear] = useState(defaultYear);
  const [updKeyword, setUpdKeyword] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [rowsPerPage, setRowsPerPage] = useState(15);
  const [currentPage, setCurrentPage] = useState(1);

  // Single Edit modal
  const [editingItem, setEditingItem] = useState<ExamDateConfigItem | null>(null);
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [editPublish, setEditPublish] = useState('');
  const [editWorkingDays, setEditWorkingDays] = useState('');
  const [editRemark, setEditRemark] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const classOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, department),
    [masterConfig, mappingsConfig, department]
  );

  const semExams = useMemo(
    () =>
      (examSetup.exams || [])
        .filter((e) => e.examType !== 'Class Test')
        .sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999)),
    [examSetup.exams]
  );

  const examNameMap = useMemo(
    () => new Map(semExams.map((e) => [e.id, stripDuplicateYearSuffix(e.title)])),
    [semExams]
  );

  const handleSearch = () => {
    if (!academicYear || !department || !className) {
      setFeedback({ type: 'error', text: 'Please select Academic Year, Department, and Class.' });
      return;
    }
    const existing = examSetup.examDateConfigs || [];
    const nextDrafts: typeof drafts = {};
    semExams.forEach((ex) => {
      const match = existing.find(
        (d) =>
          d.examId === ex.id &&
          d.className === className &&
          (!d.academicYear || d.academicYear === academicYear)
      );
      nextDrafts[ex.id] = {
        startDate: match?.startDate || ex.startDate || '',
        endDate: match?.endDate || ex.endDate || '',
        publishDate: match?.publishDate || '',
        workingDays: match?.workingDays ? String(match.workingDays) : '',
        remark: match?.remark || '',
      };
    });
    setDrafts(nextDrafts);
    setHasSearched(true);
    setFeedback(null);
  };

  const handleSaveDates = async () => {
    if (!canEdit || !hasSearched || !className) return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextList = [...(examSetup.examDateConfigs || [])];
      semExams.forEach((ex) => {
        const d = drafts[ex.id];
        if (!d) return;
        const id = `edc_${academicYear}_${department}_${className}_${ex.id}`
          .replace(/\s+/g, '_')
          .toLowerCase();
        const item: ExamDateConfigItem = {
          id,
          examId: ex.id,
          className,
          startDate: d.startDate,
          endDate: d.endDate,
          publishDate: d.publishDate,
          workingDays: Number(d.workingDays) || 0,
          remark: d.remark.trim(),
          academicYear,
          department,
        };
        const idx = nextList.findIndex(
          (x) =>
            x.id === id ||
            (x.examId === ex.id &&
              x.className === className &&
              (!x.academicYear || x.academicYear === academicYear))
        );
        if (idx >= 0) nextList[idx] = item;
        else nextList.unshift(item);
      });
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        examDateConfigs: nextList,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setFeedback({ type: 'success', text: 'Exam date settings saved successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const savedDates = useMemo(() => {
    const q = updKeyword.trim().toLowerCase();
    return (examSetup.examDateConfigs || [])
      .filter((d) => {
        if (updYear && d.academicYear && d.academicYear !== updYear) return false;
        if (!q) return true;
        const exTitle = examNameMap.get(d.examId) || d.examId;
        return `${d.academicYear || ''} ${d.className} ${exTitle} ${d.startDate} ${d.endDate} ${d.remark || ''}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        const rc = getClassSortRank(a.className) - getClassSortRank(b.className);
        if (rc !== 0) return rc;
        return (examNameMap.get(a.examId) || '').localeCompare(examNameMap.get(b.examId) || '');
      });
  }, [examSetup.examDateConfigs, updYear, updKeyword, examNameMap]);

  const totalPages = Math.max(1, Math.ceil(savedDates.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const pagedDates = useMemo(
    () => savedDates.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage),
    [savedDates, safePage, rowsPerPage]
  );
  const allPageSelected = pagedDates.length > 0 && pagedDates.every((d) => selectedIds.has(d.id));

  const handleDeleteIds = async (ids: string[]) => {
    if (!canEdit || ids.length === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      const idSet = new Set(ids);
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        examDateConfigs: (examSetup.examDateConfigs || []).filter((d) => !idSet.has(d.id)),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      setFeedback({ type: 'success', text: `${ids.length} date setting(s) deleted.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (item: ExamDateConfigItem) => {
    setEditingItem(item);
    setEditStart(item.startDate || '');
    setEditEnd(item.endDate || '');
    setEditPublish(item.publishDate || '');
    setEditWorkingDays(item.workingDays ? String(item.workingDays) : '');
    setEditRemark(item.remark || '');
  };

  const handleUpdateSingle = async () => {
    if (!canEdit || !editingItem) return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextList = (examSetup.examDateConfigs || []).map((d) =>
        d.id === editingItem.id
          ? {
              ...d,
              startDate: editStart,
              endDate: editEnd,
              publishDate: editPublish,
              workingDays: Number(editWorkingDays) || 0,
              remark: editRemark.trim(),
            }
          : d
      );
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        examDateConfigs: nextList,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setEditingItem(null);
      setFeedback({ type: 'success', text: 'Exam date setting updated.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Card 1: Filter Card */}
      <FloatingSectionCard badge="Exam date settings">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-[14px]">
          <div className="mb-[14px]">
            <TealSelect
              label="Academic Year"
              required
              value={academicYear}
              placeholder="Select academic year"
              options={yearOptions}
              onChange={setAcademicYear}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Department"
              required
              value={department}
              placeholder="Select department"
              options={deptOptions}
              onChange={(d) => {
                setDepartment(d);
                setClassName('');
                setHasSearched(false);
              }}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Class"
              required
              value={className}
              placeholder="Select class"
              options={classOptions}
              onChange={setClassName}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleSearch}
          className="w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[18px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="2.1" />
            <path d="M20 20L16 16" stroke="white" strokeWidth="2.1" strokeLinecap="round" />
          </svg>
          <span>Search</span>
        </button>
      </FloatingSectionCard>

      {/* Card 2: Underline Tabs (Date settings | Update) */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[16px] mt-[14px]">
        <div className="border-b border-[#b9ddd5] flex items-center gap-1 overflow-x-auto mb-3">
          {[
            { id: 'settings' as const, label: 'Date settings' },
            { id: 'update' as const, label: 'Update' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                tab === t.id
                  ? 'border-[#0f8f7f] text-[#0f8f7f]'
                  : 'border-transparent text-[#64748b] hover:text-[#0f8f7f]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'settings' ? (
          <>
            <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden shadow-sm">
              {!hasSearched || semExams.length === 0 ? (
                <TealEmptyBox
                  title="No data found"
                  subtitle="There are no records to display."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse min-w-[780px]">
                    <thead>
                      <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                        <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">
                          Semester Exam
                        </th>
                        <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left w-[150px]">
                          Start Date
                        </th>
                        <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left w-[150px]">
                          End Date
                        </th>
                        <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left w-[150px]">
                          Publish Date
                        </th>
                        <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left w-[120px]">
                          Working Days
                        </th>
                        <th className="px-3 py-[12px] text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">
                          Remark
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {semExams.map((ex, idx) => {
                        const d = drafts[ex.id] || {
                          startDate: '',
                          endDate: '',
                          publishDate: '',
                          workingDays: '',
                          remark: '',
                        };
                        return (
                          <tr
                            key={ex.id}
                            className={`border-b border-[#e5f3ef] last:border-b-0 ${
                              idx % 2 === 1 ? 'bg-[#e1f5f0]/50' : 'bg-white'
                            }`}
                          >
                            <td className="px-4 py-2.5 border-r border-[#e5f3ef] text-[13.5px] font-semibold text-[#075a54]">
                              {stripDuplicateYearSuffix(ex.title)}
                            </td>
                            <td className="p-2 border-r border-[#e5f3ef]">
                              <input
                                type="date"
                                value={d.startDate}
                                onChange={(e) =>
                                  setDrafts((p) => ({
                                    ...p,
                                    [ex.id]: { ...d, startDate: e.target.value },
                                  }))
                                }
                                className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2 text-[13px] outline-none focus:border-[#5dcbbb]"
                              />
                            </td>
                            <td className="p-2 border-r border-[#e5f3ef]">
                              <input
                                type="date"
                                value={d.endDate}
                                onChange={(e) =>
                                  setDrafts((p) => ({
                                    ...p,
                                    [ex.id]: { ...d, endDate: e.target.value },
                                  }))
                                }
                                className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2 text-[13px] outline-none focus:border-[#5dcbbb]"
                              />
                            </td>
                            <td className="p-2 border-r border-[#e5f3ef]">
                              <input
                                type="date"
                                value={d.publishDate}
                                onChange={(e) =>
                                  setDrafts((p) => ({
                                    ...p,
                                    [ex.id]: { ...d, publishDate: e.target.value },
                                  }))
                                }
                                className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2 text-[13px] outline-none focus:border-[#5dcbbb]"
                              />
                            </td>
                            <td className="p-2 border-r border-[#e5f3ef]">
                              <input
                                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                                min="0"
                                value={d.workingDays}
                                onChange={(e) =>
                                  setDrafts((p) => ({
                                    ...p,
                                    [ex.id]: { ...d, workingDays: e.target.value },
                                  }))
                                }
                                placeholder="0"
                                className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2.5 text-[13px] outline-none focus:border-[#5dcbbb]"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="text"
                                value={d.remark}
                                onChange={(e) =>
                                  setDrafts((p) => ({
                                    ...p,
                                    [ex.id]: { ...d, remark: e.target.value },
                                  }))
                                }
                                placeholder="Optional remark"
                                className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2.5 text-[13px] outline-none focus:border-[#5dcbbb]"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {hasSearched && semExams.length > 0 && (
              <button
                type="button"
                disabled={!canEdit || saving}
                onClick={() => void handleSaveDates()}
                className="mt-4 w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[20px] text-white text-[14px] font-semibold disabled:opacity-60 cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
            )}
          </>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[13px] font-bold text-[#12343a]">
                Total records: {savedDates.length}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-[130px]">
                  <TealSelect
                    value={updYear}
                    placeholder="Year"
                    options={yearOptions}
                    onChange={(y) => {
                      setUpdYear(y);
                      setCurrentPage(1);
                    }}
                  />
                </div>
                <button
                  type="button"
                  disabled={!canEdit || selectedIds.size === 0 || saving}
                  onClick={() => void handleDeleteIds(Array.from(selectedIds))}
                  className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13.5px] font-semibold inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete selected</span>
                </button>
                <input
                  type="text"
                  value={updKeyword}
                  onChange={(e) => {
                    setUpdKeyword(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search"
                  className="w-full sm:w-[190px] h-[43px] rounded-[8px] border border-[#b9ddd5] bg-white px-[10.5px] text-sm text-[#12343a] placeholder:text-[#64748b] outline-none focus:border-[#5dcbbb]"
                />
              </div>
            </div>

            <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden shadow-sm">
              {savedDates.length === 0 ? (
                <TealEmptyBox
                  title="No data found"
                  subtitle="There are no records to display."
                />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse min-w-[740px]">
                      <thead>
                        <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                          <th className="w-[48px] px-3 py-[12px] border-r border-white/10 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedIds((prev) => {
                                  const next = new Set(prev);
                                  if (allPageSelected) pagedDates.forEach((d) => next.delete(d.id));
                                  else pagedDates.forEach((d) => next.add(d.id));
                                  return next;
                                })
                              }
                              className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                                allPageSelected
                                  ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                                  : 'bg-white/90 border-white/70'
                              }`}
                            >
                              {allPageSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                            </button>
                          </th>
                          <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Year</th>
                          <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Class</th>
                          <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Semester Exam</th>
                          <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Dates</th>
                          <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center">Working Days</th>
                          <th className="px-3 py-[12px] text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center w-[96px]">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedDates.map((d, idx) => {
                          const checked = selectedIds.has(d.id);
                          return (
                            <tr
                              key={d.id}
                              className={`border-b border-[#e5f3ef] last:border-b-0 ${
                                checked ? 'bg-[#d9f3ec]' : idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'
                              }`}
                            >
                              <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(d.id)) next.delete(d.id);
                                      else next.add(d.id);
                                      return next;
                                    })
                                  }
                                  className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                                    checked
                                      ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                                      : 'bg-white border-[#b9ddd5]'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                                </button>
                              </td>
                              <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-[13.5px] tabular-nums">{d.academicYear || '—'}</td>
                              <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-[13.5px] font-medium">{d.className}</td>
                              <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-[13.5px] text-[#075a54] font-semibold">
                                {examNameMap.get(d.examId) || d.examId}
                              </td>
                              <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-[12.5px] leading-[18px]">
                                <div>Start: {d.startDate || '—'}</div>
                                <div>End: {d.endDate || '—'}</div>
                                <div>Publish: {d.publishDate || '—'}</div>
                              </td>
                              <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-[13.5px] text-center tabular-nums">{d.workingDays || 0}</td>
                              <td className="px-2 py-[10px] text-center">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={!canEdit || saving}
                                    onClick={() => openEditModal(d)}
                                    className="p-2 rounded-[8px] bg-[#e5f8f4] text-[#075a54] hover:bg-[#cdeee7] cursor-pointer disabled:opacity-40"
                                    title="Edit"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!canEdit || saving}
                                    onClick={() => void handleDeleteIds([d.id])}
                                    className="p-2 rounded-[8px] bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer disabled:opacity-40"
                                    title="Delete"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <TealPagination
                    totalCount={savedDates.length}
                    rowsPerPage={rowsPerPage}
                    currentPage={safePage}
                    onRowsPerPageChange={(next) => {
                      setRowsPerPage(next);
                      setCurrentPage(1);
                    }}
                    onPageChange={setCurrentPage}
                  />
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Edit Single Date Setting Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-[200] bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white border border-[#b9ddd5] rounded-[14px] w-full max-w-[440px] shadow-xl overflow-hidden">
            <div
              className="px-4 py-3 flex items-center justify-between text-white"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              <span className="font-semibold text-[15px]">
                Edit date settings — {editingItem.className}
              </span>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="p-1 rounded-md hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="text-[13px] text-[#12343a] block mb-1">Start Date</label>
                <input type="date" value={editStart} onChange={(e) => setEditStart(e.target.value)} className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px]" />
              </div>
              <div>
                <label className="text-[13px] text-[#12343a] block mb-1">End Date</label>
                <input type="date" value={editEnd} onChange={(e) => setEditEnd(e.target.value)} className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px]" />
              </div>
              <div>
                <label className="text-[13px] text-[#12343a] block mb-1">Publish Date</label>
                <input type="date" value={editPublish} onChange={(e) => setEditPublish(e.target.value)} className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px]" />
              </div>
              <div>
                <label className="text-[13px] text-[#12343a] block mb-1">Working Days</label>
                <input type="text" inputMode="decimal" data-en-num="dec" lang="en" min="0" value={editWorkingDays} onChange={(e) => setEditWorkingDays(e.target.value)} className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px]" />
              </div>
              <div>
                <label className="text-[13px] text-[#12343a] block mb-1">Remark</label>
                <input type="text" value={editRemark} onChange={(e) => setEditRemark(e.target.value)} className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px]" />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button type="button" onClick={() => setEditingItem(null)} className="px-4 min-h-[40px] rounded-[8px] border border-[#b9ddd5] text-[#12343a] text-[13.5px] font-semibold cursor-pointer">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleUpdateSingle()}
                  className="px-5 min-h-[40px] rounded-[8px] text-white text-[13.5px] font-semibold disabled:opacity-60 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
                >
                  {saving ? 'Updating...' : 'Update'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* =====================================================================
   9. MANUAL ATTENDANCE COUNT (manualattcount/manualattcount)
   ===================================================================== */
export const SemManualAttPage: React.FC<
  Omit<SemExamExtraPageProps, 'subjectsConfig'>
> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  examSetup,
  students,
  onExamSetupUpdated,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );
  const defaultYear = masterConfig.activeYear || yearOptions[0]?.value || DEFAULT_YEAR_FALLBACK;
  const defaultDept = deptOptions[0]?.value || 'School';

  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [cssValue, setCssValue] = useState('');
  const [examId, setExamId] = useState('');
  const [hasSearched, setHasSearched] = useState(false);

  const [workingDaysInput, setWorkingDaysInput] = useState('');
  const [appliedWorkingDays, setAppliedWorkingDays] = useState(0);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [rowsPerPage, setRowsPerPage] = useState(15);
  const [currentPage, setCurrentPage] = useState(1);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const cssOptions = useMemo(
    () => buildClassShiftSectionOptions(masterConfig, mappingsConfig, department, academicYear),
    [masterConfig, mappingsConfig, department, academicYear]
  );

  const semExams = useMemo(
    () =>
      (examSetup.exams || [])
        .filter((e) => e.examType !== 'Class Test')
        .sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999)),
    [examSetup.exams]
  );
  const examOptions = useMemo<TealSelectOption[]>(
    () => semExams.map((e) => ({ value: e.id, label: stripDuplicateYearSuffix(e.title) })),
    [semExams]
  );

  const matchedStudents = useMemo(() => {
    if (!hasSearched || !cssValue) return [];
    const { className, shift, section } = parseCSS(cssValue);
    return students
      .filter(
        (s) =>
          s.status === 'active' &&
          (!academicYear || s.academicYear === academicYear) &&
          (!department || s.department === department) &&
          s.className === className &&
          (!shift || s.shift === shift) &&
          (!section || s.section === section)
      )
      .sort((a, b) => (Number(a.roll) || 99999) - (Number(b.roll) || 99999));
  }, [hasSearched, cssValue, students, academicYear, department]);

  const handleSearch = () => {
    if (!academicYear || !department || !cssValue || !examId) {
      setFeedback({ type: 'error', text: 'Please fill Academic Year, Department, Class-Shift-Section, and Semester exam.' });
      return;
    }
    const { className, shift, section } = parseCSS(cssValue);
    const saved = (examSetup.manualAttendanceCounts || []).find(
      (m) =>
        m.examId === examId &&
        m.className === className &&
        m.shift === shift &&
        m.section === section
    );
    const nextWd = saved?.totalWorkingDays || 0;
    setWorkingDaysInput(nextWd ? String(nextWd) : '');
    setAppliedWorkingDays(nextWd);
    const nextCounts: Record<string, string> = {};
    if (saved?.counts) {
      Object.entries(saved.counts).forEach(([k, v]) => {
        nextCounts[k] = String(v);
      });
    }
    setCounts(nextCounts);
    setHasSearched(true);
    setCurrentPage(1);
    setFeedback(null);
  };

  const handleApplyWorkingDays = () => {
    const wd = Math.max(0, Number(workingDaysInput) || 0);
    setAppliedWorkingDays(wd);
    setCounts((prev) => {
      const next = { ...prev };
      matchedStudents.forEach((s) => {
        if (next[s.id] === undefined || next[s.id] === '') {
          next[s.id] = String(wd);
        }
      });
      return next;
    });
    setFeedback({ type: 'success', text: `Applied ${wd} total working days.` });
  };

  const handleSave = async () => {
    if (!canEdit || !cssValue || !examId) return;
    setSaving(true);
    setFeedback(null);
    try {
      const { className, shift, section } = parseCSS(cssValue);
      const id = `manatt_${academicYear}_${examId}_${className}_${shift}_${section}`
        .replace(/\s+/g, '_')
        .toLowerCase();
      const numericCounts: Record<string, number> = {};
      matchedStudents.forEach((s) => {
        const raw = Number(counts[s.id]);
        if (Number.isFinite(raw) && raw >= 0) {
          numericCounts[s.id] = appliedWorkingDays > 0 ? Math.min(raw, appliedWorkingDays) : raw;
        }
      });
      const item: ExamManualAttendanceItem = {
        id,
        examId,
        className,
        shift,
        section,
        totalWorkingDays: Number(workingDaysInput) || appliedWorkingDays || 0,
        counts: numericCounts,
        academicYear,
        department,
      };
      const others = (examSetup.manualAttendanceCounts || []).filter(
        (m) =>
          !(
            m.id === id ||
            (m.examId === examId &&
              m.className === className &&
              m.shift === shift &&
              m.section === section)
          )
      );
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        manualAttendanceCounts: [item, ...others],
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setFeedback({ type: 'success', text: 'Manual attendance saved successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(matchedStudents.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const pagedStudents = useMemo(
    () => matchedStudents.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage),
    [matchedStudents, safePage, rowsPerPage]
  );

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Card 1: Filter Card */}
      <FloatingSectionCard badge="Manual attendance count">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-x-[14px]">
          <div className="mb-[14px]">
            <TealSelect
              label="Academic Year"
              required
              value={academicYear}
              placeholder="Select academic year"
              options={yearOptions}
              onChange={(y) => {
                setAcademicYear(y);
                setCssValue('');
                setHasSearched(false);
              }}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Department"
              required
              value={department}
              placeholder="Select department"
              options={deptOptions}
              onChange={(d) => {
                setDepartment(d);
                setCssValue('');
                setHasSearched(false);
              }}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Class-Shift-Section"
              required
              value={cssValue}
              placeholder="Select class-shift-section"
              options={cssOptions.map((c) => ({ value: c.value, label: c.label }))}
              onChange={setCssValue}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Semester exam name"
              required
              value={examId}
              placeholder="Select exam"
              options={examOptions}
              onChange={setExamId}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleSearch}
          className="w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[18px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="2.1" />
            <path d="M20 20L16 16" stroke="white" strokeWidth="2.1" strokeLinecap="round" />
          </svg>
          <span>Search</span>
        </button>
      </FloatingSectionCard>

      {/* Card 2: Manual attendance for the exam */}
      <FloatingSectionCard badge="Manual attendance for the exam" className="mt-[22px]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="text-[13px] font-bold text-[#12343a]">
            Total found: {matchedStudents.length}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text" inputMode="decimal" data-en-num="dec" lang="en"
              min="0"
              value={workingDaysInput}
              onChange={(e) => setWorkingDaysInput(e.target.value)}
              placeholder="Total working days"
              className="w-[175px] h-[42px] rounded-[8px] border border-[#b9ddd5] bg-white px-3 text-[13.5px] text-[#12343a] placeholder:text-[#64748b] outline-none focus:border-[#5dcbbb]"
            />
            <button
              type="button"
              disabled={!canEdit || matchedStudents.length === 0}
              onClick={handleApplyWorkingDays}
              className="min-h-[42px] px-4 rounded-[8px] text-white text-[13.5px] font-semibold disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
            >
              Apply
            </button>
          </div>
        </div>

        <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden shadow-sm">
          {matchedStudents.length === 0 ? (
            <TealEmptyBox
              title="No data found"
              subtitle="There are no records to display."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[600px]">
                  <thead>
                    <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center w-[70px]">Roll</th>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left w-[140px]">Student ID</th>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Student Name</th>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center w-[140px]">Working Days</th>
                      <th className="px-4 py-[12px] text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center w-[150px]">Present Days</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedStudents.map((stu, idx) => (
                      <tr
                        key={stu.id}
                        className={`border-b border-[#e5f3ef] last:border-b-0 ${
                          idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'
                        }`}
                      >
                        <td className="px-4 py-[10px] border-r border-[#e5f3ef] text-[13.5px] text-center tabular-nums font-semibold">
                          {stu.roll}
                        </td>
                        <td className="px-4 py-[10px] border-r border-[#e5f3ef] text-[13px] tabular-nums text-[#075a54]">
                          {stu.studentCode}
                        </td>
                        <td className="px-4 py-[10px] border-r border-[#e5f3ef] text-[13.5px] font-medium text-[#12343a]">
                          {stu.name}
                        </td>
                        <td className="px-4 py-[10px] border-r border-[#e5f3ef] text-[13.5px] text-center tabular-nums">
                          {appliedWorkingDays || Number(workingDaysInput) || 0}
                        </td>
                        <td className="px-3 py-[8px] text-center">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min="0"
                            max={appliedWorkingDays || undefined}
                            value={counts[stu.id] ?? ''}
                            onChange={(e) =>
                              setCounts((prev) => ({ ...prev, [stu.id]: e.target.value }))
                            }
                            placeholder="0"
                            className="w-[100px] h-[38px] rounded-[7px] border border-[#b9ddd5] bg-white px-2.5 text-center text-[13.5px] tabular-nums outline-none focus:border-[#5dcbbb]"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TealPagination
                totalCount={matchedStudents.length}
                rowsPerPage={rowsPerPage}
                currentPage={safePage}
                onRowsPerPageChange={(next) => {
                  setRowsPerPage(next);
                  setCurrentPage(1);
                }}
                onPageChange={setCurrentPage}
              />
            </>
          )}
        </div>

        <button
          type="button"
          disabled={!canEdit || saving || matchedStudents.length === 0}
          onClick={() => void handleSave()}
          className="mt-4 w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[20px] text-white text-[14px] font-semibold disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
      </FloatingSectionCard>
    </div>
  );
};

/* =====================================================================
   10. GRACE MARK CONFIG (gracemarkconfig/gracemarkconfig)
   ===================================================================== */
export const SemGraceMarkPage: React.FC<
  Omit<SemExamExtraPageProps, 'students'>
> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  examSetup,
  onExamSetupUpdated,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );
  const defaultYear = masterConfig.activeYear || yearOptions[0]?.value || DEFAULT_YEAR_FALLBACK;
  const defaultDept = deptOptions[0]?.value || 'School';

  const initialCssList = useMemo(
    () => buildClassShiftSectionOptions(masterConfig, mappingsConfig, defaultDept, defaultYear),
    [masterConfig, mappingsConfig, defaultDept, defaultYear]
  );

  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [cssValue, setCssValue] = useState(initialCssList[0]?.value || '');
  const [examId, setExamId] = useState('');

  // Assign grace marks table selection & inputs
  const [checkedSubIds, setCheckedSubIds] = useState<Set<string>>(() => new Set());
  const [graceDrafts, setGraceDrafts] = useState<Record<string, string>>({});
  const [subRowsPerPage, setSubRowsPerPage] = useState(15);
  const [subPage, setSubPage] = useState(1);

  // Assigned list state
  const [filterYear, setFilterYear] = useState(defaultYear);
  const [searchedYear, setSearchedYear] = useState<string | null>(null);
  const [selectedAssignedIds, setSelectedAssignedIds] = useState<Set<string>>(() => new Set());
  const [assignedRowsPerPage, setAssignedRowsPerPage] = useState(15);
  const [assignedPage, setAssignedPage] = useState(1);

  // Update & Copy modals
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [bulkGraceVal, setBulkGraceVal] = useState('');
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [copyTargetClass, setCopyTargetClass] = useState('');
  const [copyTargetExamId, setCopyTargetExamId] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const cssOptions = useMemo(
    () => buildClassShiftSectionOptions(masterConfig, mappingsConfig, department, academicYear),
    [masterConfig, mappingsConfig, department, academicYear]
  );
  const classOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, department),
    [masterConfig, mappingsConfig, department]
  );
  const semExams = useMemo(
    () =>
      (examSetup.exams || [])
        .filter((e) => e.examType !== 'Class Test')
        .sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999)),
    [examSetup.exams]
  );
  const examOptions = useMemo<TealSelectOption[]>(
    () => semExams.map((e) => ({ value: e.id, label: stripDuplicateYearSuffix(e.title) })),
    [semExams]
  );
  const examNameMap = useMemo(
    () => new Map(semExams.map((e) => [e.id, stripDuplicateYearSuffix(e.title)])),
    [semExams]
  );

  const subjectRows = useMemo(() => {
    const active = (subjectsConfig.items || []).filter((s) => s.active);
    const deptSubs = department ? active.filter((s) => s.department === department) : active;
    return deptSubs.length > 0 ? deptSubs : active;
  }, [subjectsConfig.items, department]);

  const subTotalPages = Math.max(1, Math.ceil(subjectRows.length / subRowsPerPage));
  const safeSubPage = Math.min(subPage, subTotalPages);
  const pagedSubjects = useMemo(
    () => subjectRows.slice((safeSubPage - 1) * subRowsPerPage, safeSubPage * subRowsPerPage),
    [subjectRows, safeSubPage, subRowsPerPage]
  );
  const allSubsSelected =
    pagedSubjects.length > 0 && pagedSubjects.every((s) => checkedSubIds.has(s.id));

  const handleLoadExisting = () => {
    if (!examId) {
      setFeedback({ type: 'error', text: 'Please select a semester exam name first.' });
      return;
    }
    const { className } = parseCSS(cssValue);
    const existing = (examSetup.graceMarkConfigs || []).filter(
      (g) => g.examId === examId && g.className === className && g.subjectId
    );
    const nextChecked = new Set<string>();
    const nextDrafts: Record<string, string> = {};
    existing.forEach((g) => {
      if (g.subjectId) {
        nextChecked.add(g.subjectId);
        nextDrafts[g.subjectId] = String(g.graceMark ?? g.maxGracePerSubject ?? 0);
      }
    });
    setCheckedSubIds(nextChecked);
    setGraceDrafts(nextDrafts);
    setFeedback({ type: 'success', text: `Loaded ${existing.length} existing grace mark rule(s).` });
  };

  const handleSaveGraceMarks = async () => {
    if (!canEdit) return;
    if (!academicYear || !department || !cssValue || !examId) {
      setFeedback({
        type: 'error',
        text: 'Please select Academic Year, Department, Class-Shift-Section, and Semester exam.',
      });
      return;
    }
    const selectedSubs = subjectRows.filter((s) => checkedSubIds.has(s.id));
    if (selectedSubs.length === 0) {
      setFeedback({ type: 'error', text: 'Please select at least one subject.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const { className, shift, section } = parseCSS(cssValue);
      const next = [...(examSetup.graceMarkConfigs || [])];
      selectedSubs.forEach((sub) => {
        const gm = Math.max(0, Number(graceDrafts[sub.id]) || 0);
        const id = `gm_${academicYear}_${examId}_${className}_${sub.id}`
          .replace(/\s+/g, '_')
          .toLowerCase();
        const item: ExamGraceMarkConfig = {
          id,
          examId,
          className,
          maxGracePerSubject: gm,
          maxSubjectsForGrace: selectedSubs.length,
          maxTotalGrace: gm * selectedSubs.length,
          active: true,
          academicYear,
          department,
          shift,
          section,
          subjectId: sub.id,
          subjectName: sub.name,
          subjectType: sub.subjectType || 'Compulsory',
          graceMark: gm,
        };
        const idx = next.findIndex((g) => g.id === id);
        if (idx >= 0) next[idx] = item;
        else next.unshift(item);
      });
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        graceMarkConfigs: next,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSearchedYear(academicYear);
      setFilterYear(academicYear);
      setFeedback({ type: 'success', text: `Saved grace marks for ${selectedSubs.length} subject(s).` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const assignedList = useMemo(() => {
    if (searchedYear === null) return [];
    return (examSetup.graceMarkConfigs || [])
      .filter((g) => !searchedYear || !g.academicYear || g.academicYear === searchedYear)
      .sort((a, b) => {
        const rc = getClassSortRank(a.className) - getClassSortRank(b.className);
        if (rc !== 0) return rc;
        return (a.subjectName || '').localeCompare(b.subjectName || '');
      });
  }, [examSetup.graceMarkConfigs, searchedYear]);

  const assignedTotalPages = Math.max(1, Math.ceil(assignedList.length / assignedRowsPerPage));
  const safeAssignedPage = Math.min(assignedPage, assignedTotalPages);
  const pagedAssigned = useMemo(
    () =>
      assignedList.slice(
        (safeAssignedPage - 1) * assignedRowsPerPage,
        safeAssignedPage * assignedRowsPerPage
      ),
    [assignedList, safeAssignedPage, assignedRowsPerPage]
  );
  const allAssignedSelected =
    pagedAssigned.length > 0 && pagedAssigned.every((g) => selectedAssignedIds.has(g.id));

  const handleDeleteAssigned = async (ids: string[]) => {
    if (!canEdit || ids.length === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      const idSet = new Set(ids);
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        graceMarkConfigs: (examSetup.graceMarkConfigs || []).filter((g) => !idSet.has(g.id)),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSelectedAssignedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      setFeedback({ type: 'success', text: `${ids.length} grace mark rule(s) deleted.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleBulkUpdateAssigned = async () => {
    if (!canEdit || selectedAssignedIds.size === 0) return;
    const gm = Math.max(0, Number(bulkGraceVal) || 0);
    setSaving(true);
    setFeedback(null);
    try {
      const next = (examSetup.graceMarkConfigs || []).map((g) =>
        selectedAssignedIds.has(g.id) ? { ...g, graceMark: gm, maxGracePerSubject: gm } : g
      );
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        graceMarkConfigs: next,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setShowUpdateModal(false);
      setSelectedAssignedIds(new Set());
      setFeedback({ type: 'success', text: 'Selected grace mark rule(s) updated.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyAssigned = async () => {
    if (!canEdit || selectedAssignedIds.size === 0) return;
    if (!copyTargetClass || !copyTargetExamId) {
      setFeedback({ type: 'error', text: 'Select target class and semester exam.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const next = [...(examSetup.graceMarkConfigs || [])];
      const sources = next.filter((g) => selectedAssignedIds.has(g.id));
      sources.forEach((src) => {
        const id = `gm_${src.academicYear || defaultYear}_${copyTargetExamId}_${copyTargetClass}_${src.subjectId || src.id}`
          .replace(/\s+/g, '_')
          .toLowerCase();
        const cloned: ExamGraceMarkConfig = {
          ...src,
          id,
          examId: copyTargetExamId,
          className: copyTargetClass,
        };
        const idx = next.findIndex((g) => g.id === id);
        if (idx >= 0) next[idx] = cloned;
        else next.unshift(cloned);
      });
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        graceMarkConfigs: next,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setShowCopyModal(false);
      setSelectedAssignedIds(new Set());
      setFeedback({ type: 'success', text: `Copied ${sources.length} rule(s) to ${copyTargetClass}.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Copy failed.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Card 1: Set grace marks filter */}
      <FloatingSectionCard badge="Set grace marks">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-x-[14px]">
          <div className="mb-[14px]">
            <TealSelect
              label="Academic Year"
              required
              value={academicYear}
              placeholder="Select academic year"
              options={yearOptions}
              onChange={(y) => {
                setAcademicYear(y);
                setCssValue('');
              }}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Department"
              required
              value={department}
              placeholder="Select department"
              options={deptOptions}
              onChange={(d) => {
                setDepartment(d);
                setCssValue('');
              }}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Class-Shift-Section"
              required
              value={cssValue}
              placeholder="Select class-shift-section"
              options={cssOptions.map((c) => ({ value: c.value, label: c.label }))}
              onChange={setCssValue}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Semester exam name"
              required
              value={examId}
              placeholder="Select exam"
              options={examOptions}
              onChange={setExamId}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleLoadExisting}
          className="w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[18px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="2.1" />
            <path d="M20 20L16 16" stroke="white" strokeWidth="2.1" strokeLinecap="round" />
          </svg>
          <span>Search</span>
        </button>
      </FloatingSectionCard>

      {/* Card 2: Assign grace marks */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[16px] mt-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div className="text-[13.5px] font-bold text-[#12343a]">Assign grace marks</div>
          <div className="text-[13.5px] font-bold text-[#12343a]">
            Total records: {subjectRows.length}
          </div>
        </div>

        <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden shadow-sm">
          {subjectRows.length === 0 ? (
            <TealEmptyBox title="No data found" subtitle="There are no records to display." />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[520px]">
                  <thead>
                    <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                      <th className="w-[50px] px-3 py-[12px] border-r border-white/10 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setCheckedSubIds((prev) => {
                              const next = new Set(prev);
                              if (allSubsSelected) pagedSubjects.forEach((s) => next.delete(s.id));
                              else pagedSubjects.forEach((s) => next.add(s.id));
                              return next;
                            })
                          }
                          className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                            allSubsSelected
                              ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                              : 'bg-white/90 border-white/70'
                          }`}
                        >
                          {allSubsSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                        </button>
                      </th>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">
                        Subject
                      </th>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left w-[160px]">
                        Subject type
                      </th>
                      <th className="px-4 py-[12px] text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center w-[150px]">
                        Grace mark
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedSubjects.map((sub, idx) => {
                      const checked = checkedSubIds.has(sub.id);
                      return (
                        <tr
                          key={sub.id}
                          className={`border-b border-[#e5f3ef] last:border-b-0 ${
                            checked ? 'bg-[#d9f3ec]' : idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'
                          }`}
                        >
                          <td className="px-3 py-[10px] border-r border-[#e5f3ef] text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setCheckedSubIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(sub.id)) next.delete(sub.id);
                                  else next.add(sub.id);
                                  return next;
                                })
                              }
                              className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                                checked
                                  ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                                  : 'bg-white border-[#b9ddd5]'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                            </button>
                          </td>
                          <td className="px-4 py-[10px] border-r border-[#e5f3ef] text-[13.5px] font-medium text-[#12343a]">
                            {sub.name}
                          </td>
                          <td className="px-4 py-[10px] border-r border-[#e5f3ef] text-[13px] text-[#475569]">
                            {sub.subjectType || 'Compulsory'}
                          </td>
                          <td className="px-3 py-[8px] text-center">
                            <input
                              type="text" inputMode="decimal" data-en-num="dec" lang="en"
                              min="0"
                              value={graceDrafts[sub.id] ?? ''}
                              onChange={(e) =>
                                setGraceDrafts((prev) => ({ ...prev, [sub.id]: e.target.value }))
                              }
                              placeholder="0"
                              className="w-[96px] h-[38px] rounded-[7px] border border-[#b9ddd5] bg-white px-2.5 text-center text-[13.5px] tabular-nums outline-none focus:border-[#5dcbbb]"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <TealPagination
                totalCount={subjectRows.length}
                rowsPerPage={subRowsPerPage}
                currentPage={safeSubPage}
                onRowsPerPageChange={(next) => {
                  setSubRowsPerPage(next);
                  setSubPage(1);
                }}
                onPageChange={setSubPage}
              />
            </>
          )}
        </div>

        <button
          type="button"
          disabled={!canEdit || saving}
          onClick={() => void handleSaveGraceMarks()}
          className="mt-4 w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[20px] text-white text-[14px] font-semibold disabled:opacity-60 cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>

      {/* Card 3: Assigned list */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[16px] mt-[14px]">
        <div className="flex flex-col gap-2 mb-3">
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0 sm:max-w-[200px]">
              <TealSelect
                value={filterYear}
                placeholder="Select academic year"
                options={yearOptions}
                onChange={setFilterYear}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setSearchedYear(filterYear);
                setAssignedPage(1);
                setSelectedAssignedIds(new Set());
              }}
              className="min-h-[43px] px-[16px] rounded-[8px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="2.1" />
                <path d="M20 20L16 16" stroke="white" strokeWidth="2.1" strokeLinecap="round" />
              </svg>
              <span>Search</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              disabled={!canEdit || selectedAssignedIds.size === 0 || saving}
              onClick={() => {
                setBulkGraceVal('');
                setShowUpdateModal(true);
              }}
              className="w-full min-h-[43px] rounded-[8px] px-[14px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
            >
              <Check className="w-4 h-4" />
              <span>Update</span>
            </button>
            <button
              type="button"
              disabled={!canEdit || selectedAssignedIds.size === 0 || saving}
              onClick={() => void handleDeleteAssigned(Array.from(selectedAssignedIds))}
              className="w-full min-h-[43px] rounded-[8px] px-[14px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete</span>
            </button>
            <button
              type="button"
              disabled={!canEdit || selectedAssignedIds.size === 0 || saving}
              onClick={() => {
                setCopyTargetClass('');
                setCopyTargetExamId('');
                setShowCopyModal(true);
              }}
              className="w-full min-h-[43px] rounded-[8px] px-[14px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <rect x="9" y="9" width="11" height="11" rx="2" stroke="white" strokeWidth="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" stroke="white" strokeWidth="2" />
              </svg>
              <span>Copy to</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="text-[13.5px] font-bold text-[#12343a]">Assigned list</div>
          <div className="text-[13.5px] font-bold text-[#12343a]">
            Total records: {assignedList.length}
          </div>
        </div>

        <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden shadow-sm">
          {assignedList.length === 0 ? (
            <TealEmptyBox title="No data found" subtitle="There are no records to display." />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[680px]">
                  <thead>
                    <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                      <th className="w-[48px] px-3 py-[12px] border-r border-white/10 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedAssignedIds((prev) => {
                              const next = new Set(prev);
                              if (allAssignedSelected)
                                pagedAssigned.forEach((g) => next.delete(g.id));
                              else pagedAssigned.forEach((g) => next.add(g.id));
                              return next;
                            })
                          }
                          className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                            allAssignedSelected
                              ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                              : 'bg-white/90 border-white/70'
                          }`}
                        >
                          {allAssignedSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                        </button>
                      </th>
                      <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Year</th>
                      <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Class</th>
                      <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Exam</th>
                      <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Subject</th>
                      <th className="px-3 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center">Grace mark</th>
                      <th className="px-3 py-[12px] text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center w-[76px]">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedAssigned.map((g, idx) => {
                      const checked = selectedAssignedIds.has(g.id);
                      return (
                        <tr
                          key={g.id}
                          className={`border-b border-[#e5f3ef] last:border-b-0 ${
                            checked ? 'bg-[#d9f3ec]' : idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'
                          }`}
                        >
                          <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedAssignedIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(g.id)) next.delete(g.id);
                                  else next.add(g.id);
                                  return next;
                                })
                              }
                              className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                                checked
                                  ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                                  : 'bg-white border-[#b9ddd5]'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                            </button>
                          </td>
                          <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-[13.5px] tabular-nums">{g.academicYear || '—'}</td>
                          <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-[13.5px] font-medium">{g.className}</td>
                          <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-[13px] text-[#075a54] font-semibold">
                            {examNameMap.get(g.examId) || g.examId}
                          </td>
                          <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-[13.5px]">{g.subjectName || 'All Subjects'}</td>
                          <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-[13.5px] text-center font-bold tabular-nums">
                            {g.graceMark ?? g.maxGracePerSubject}
                          </td>
                          <td className="px-2 py-[10px] text-center">
                            <button
                              type="button"
                              disabled={!canEdit || saving}
                              onClick={() => void handleDeleteAssigned([g.id])}
                              className="p-2 rounded-[8px] bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer disabled:opacity-40"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <TealPagination
                totalCount={assignedList.length}
                rowsPerPage={assignedRowsPerPage}
                currentPage={safeAssignedPage}
                onRowsPerPageChange={(next) => {
                  setAssignedRowsPerPage(next);
                  setAssignedPage(1);
                }}
                onPageChange={setAssignedPage}
              />
            </>
          )}
        </div>
      </div>

      {/* Update Selected Modal */}
      {showUpdateModal && (
        <div className="fixed inset-0 z-[200] bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white border border-[#b9ddd5] rounded-[14px] w-full max-w-[400px] shadow-xl overflow-hidden">
            <div
              className="px-4 py-3 flex items-center justify-between text-white"
              style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
            >
              <span className="font-semibold text-[15px]">
                Update selected ({selectedAssignedIds.size})
              </span>
              <button type="button" onClick={() => setShowUpdateModal(false)} className="p-1 rounded-md hover:bg-white/15 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3.5">
              <div>
                <label className="text-[13px] text-[#12343a] block mb-1">New Grace Mark</label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min="0"
                  value={bulkGraceVal}
                  onChange={(e) => setBulkGraceVal(e.target.value)}
                  className="w-full h-[42px] rounded-[8px] border border-[#b9ddd5] px-3 text-[14px] outline-none focus:border-[#5dcbbb]"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button type="button" onClick={() => setShowUpdateModal(false)} className="px-4 min-h-[40px] rounded-[8px] border border-[#b9ddd5] text-[#12343a] text-[13.5px] font-semibold cursor-pointer">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleBulkUpdateAssigned()}
                  className="px-5 min-h-[40px] rounded-[8px] text-white text-[13.5px] font-semibold disabled:opacity-60 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
                >
                  {saving ? 'Updating...' : 'Update'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Copy To Modal */}
      {showCopyModal && (
        <div className="fixed inset-0 z-[200] bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white border border-[#b9ddd5] rounded-[14px] w-full max-w-[420px] shadow-xl overflow-hidden">
            <div
              className="px-4 py-3 flex items-center justify-between text-white"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              <span className="font-semibold text-[15px]">
                Copy selected ({selectedAssignedIds.size})
              </span>
              <button type="button" onClick={() => setShowCopyModal(false)} className="p-1 rounded-md hover:bg-white/15 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3.5">
              <TealSelect
                label="Target Class"
                required
                value={copyTargetClass}
                placeholder="Select target class"
                options={classOptions}
                onChange={setCopyTargetClass}
              />
              <TealSelect
                label="Target Semester Exam"
                required
                value={copyTargetExamId}
                placeholder="Select target exam"
                options={examOptions}
                onChange={setCopyTargetExamId}
              />
              <div className="flex items-center justify-end gap-2">
                <button type="button" onClick={() => setShowCopyModal(false)} className="px-4 min-h-[40px] rounded-[8px] border border-[#b9ddd5] text-[#12343a] text-[13.5px] font-semibold cursor-pointer">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleCopyAssigned()}
                  className="px-5 min-h-[40px] rounded-[8px] text-white text-[13.5px] font-semibold disabled:opacity-60 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
                >
                  {saving ? 'Copying...' : 'Copy'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
