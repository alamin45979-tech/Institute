import React, { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { saveExamSetupMeta } from '../services/examService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamClassAssignment,
  ExamCodeItem,
  ExamGradeScaleRow,
  ExamGradeSetItem,
  ExamSetupPayload,
  ExamTermRecord,
  ExamType,
  GradeRuleItem,
  Institute,
  InstituteStats,
} from '../types/portal';
import {
  FloatingSectionCard,
  getClassSortRank,
  sortClassesSequentially,
  stripDuplicateYearSuffix,
  TealEmptyBox,
  TealMultiChipSelect,
  TealPagination,
  TealSelect,
  TealSelectOption,
  TealToast,
} from './TealFormPrimitives';

export interface SemExamPageProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  examSetup: ExamSetupPayload;
  onExamSetupUpdated: (nextSetup: ExamSetupPayload, nextStats: InstituteStats) => void;
}

const STANDARD_CODES = ['SC1', 'SC2', 'SC3', 'SC4', 'SC5', 'SC6', 'SC7', 'SC8'];

const MARK_SOURCE_OPTIONS: TealSelectOption[] = [
  { value: 'Written', label: 'Written' },
  { value: 'MCQ', label: 'MCQ' },
  { value: 'Practical', label: 'Practical' },
  { value: 'CT', label: 'CT' },
  { value: 'Assessment', label: 'Assessment' },
  { value: 'Oral', label: 'Oral' },
  { value: 'SBA', label: 'SBA' },
  { value: 'Assignment', label: 'Assignment' },
];

const PASS_FAIL_OPTIONS: TealSelectOption[] = [
  { value: 'Pass', label: 'Pass' },
  { value: 'Fail', label: 'Fail' },
];

const YES_NO_OPTIONS: TealSelectOption[] = [
  { value: 'Yes', label: 'Yes' },
  { value: 'No', label: 'No' },
];

const DEFAULT_GRADE_ROWS: ExamGradeScaleRow[] = [
  { id: 'gr_1', fromMark: '80', toMark: '100', gradePoint: '5', grade: 'A+', resultStatus: 'Excellent', passFail: 'Pass', comments: 'Excellent' },
  { id: 'gr_2', fromMark: '70', toMark: '79.99', gradePoint: '4', grade: 'A', resultStatus: 'Very Good', passFail: 'Pass', comments: 'Very Good' },
  { id: 'gr_3', fromMark: '60', toMark: '69.99', gradePoint: '3.5', grade: 'A-', resultStatus: 'Good', passFail: 'Pass', comments: 'Good' },
  { id: 'gr_4', fromMark: '50', toMark: '59.99', gradePoint: '3', grade: 'B', resultStatus: 'Well', passFail: 'Pass', comments: 'Well' },
  { id: 'gr_5', fromMark: '40', toMark: '49.99', gradePoint: '2', grade: 'C', resultStatus: 'Try', passFail: 'Pass', comments: 'Try' },
  { id: 'gr_6', fromMark: '33', toMark: '39.99', gradePoint: '1', grade: 'D', resultStatus: 'Try Harder', passFail: 'Pass', comments: 'Try Harder' },
  { id: 'gr_7', fromMark: '0', toMark: '32.99', gradePoint: '0', grade: 'F', resultStatus: 'Not Good', passFail: 'Fail', comments: 'Not Good' },
];

function buildYearOptions(masterConfig: AcademicMasterPayload): TealSelectOption[] {
  const set = new Set<string>(masterConfig.academicYears || []);
  if (masterConfig.activeYear) set.add(masterConfig.activeYear);
  if (set.size === 0) set.add(String(new Date().getFullYear()));
  return Array.from(set)
    .sort((a, b) => b.localeCompare(a))
    .map((y) => ({ value: y, label: y }));
}

function buildDeptOptions(
  masterConfig: AcademicMasterPayload,
  mappingsConfig: ClassMappingsPayload | null
): TealSelectOption[] {
  const set = new Set<string>(masterConfig.departments || []);
  (mappingsConfig?.rows || []).forEach((r) => {
    if (r.department?.trim()) set.add(r.department.trim());
  });
  if (set.size === 0) set.add('School');
  return Array.from(set).map((d) => ({ value: d, label: d }));
}

function buildClassOptions(
  masterConfig: AcademicMasterPayload,
  mappingsConfig: ClassMappingsPayload | null,
  department: string
): TealSelectOption[] {
  const mapped = (mappingsConfig?.rows || [])
    .filter((r) => r.active && (!department || r.department === department))
    .map((r) => r.className);
  const raw = Array.from(new Set(mapped.length > 0 ? mapped : masterConfig.classes || []));
  return sortClassesSequentially(raw).map((c) => ({ value: c, label: c }));
}

function inferExamType(title: string): ExamType {
  const t = title.toLowerCase();
  if (t.includes('half') || t.includes('mid')) return 'Half-Yearly';
  if (t.includes('pre')) return 'Pre-Test';
  if (t.includes('annual') || t.includes('final')) return 'Annual / Final';
  return 'In-Course';
}

/* =====================================================================
   1. SEM EXAM CREATE (Add or edit semester exam + Semester exams)
   ===================================================================== */
export const SemExamCreatePage: React.FC<SemExamPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  examSetup,
  onExamSetupUpdated,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [serial, setSerial] = useState('');
  const [search, setSearch] = useState('');
  const [rowsPerPage, setRowsPerPage] = useState(15);
  const [currentPage, setCurrentPage] = useState(1);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExamTermRecord | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const semesterExams = useMemo(() => {
    return (examSetup.exams || [])
      .filter((e) => e.examType !== 'Class Test')
      .sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999));
  }, [examSetup.exams]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return semesterExams;
    return semesterExams.filter((e) =>
      `${stripDuplicateYearSuffix(e.title)} ${e.note || ''} ${e.serial ?? ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [semesterExams, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage),
    [filtered, safePage, rowsPerPage]
  );

  const handleReset = () => {
    setEditingId(null);
    setName('');
    setNote('');
    setSerial('');
  };

  const handleSave = async () => {
    if (!canEdit) return;
    const cleanName = stripDuplicateYearSuffix(name);
    if (!cleanName) {
      setFeedback({ type: 'error', text: 'Please enter semester exam name.' });
      return;
    }
    const serialNum = Number(serial);
    if (!serial.trim() || !Number.isFinite(serialNum) || serialNum < 1) {
      setFeedback({ type: 'error', text: 'Please enter a valid serial number.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || String(new Date().getFullYear());
      const defaultDept = masterConfig.departments[0] || 'School';
      let nextExams: ExamTermRecord[];
      if (editingId) {
        nextExams = examSetup.exams.map((ex) =>
          ex.id === editingId
            ? {
                ...ex,
                title: cleanName,
                note: note.trim(),
                serial: serialNum,
                examType: inferExamType(cleanName),
              }
            : ex
        );
      } else {
        const newExam: ExamTermRecord = {
          id: `sem_${Date.now().toString(36)}`,
          academicYear: defaultYear,
          department: defaultDept,
          title: cleanName,
          examType: inferExamType(cleanName),
          startDate: `${defaultYear}-06-15`,
          endDate: `${defaultYear}-06-30`,
          passMode: 'total',
          published: false,
          active: true,
          note: note.trim(),
          serial: serialNum,
        };
        nextExams = [...examSetup.exams, newExam];
      }
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, { exams: nextExams });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setFeedback({
        type: 'success',
        text: editingId ? 'Semester exam updated successfully.' : 'Semester exam saved successfully.',
      });
      handleReset();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save semester exam.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canEdit) return;
    setSaving(true);
    try {
      const nextExams = examSetup.exams.filter((e) => e.id !== deleteTarget.id);
      const nextAssignments = (examSetup.examAssignments || []).filter((a) => a.examId !== deleteTarget.id);
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        exams: nextExams,
        examAssignments: nextAssignments,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setFeedback({ type: 'success', text: 'Semester exam deleted.' });
      if (editingId === deleteTarget.id) handleReset();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to delete.' });
    } finally {
      setDeleteTarget(null);
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      <FloatingSectionCard badge="Add or edit semester exam">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-[14px]">
          <div className="mb-[14px]">
            <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px]">
              Semester exam<span className="text-[#ef4444] ml-0.5">*</span>
            </div>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter semester exam name"
              className="w-full h-[45px] rounded-[8px] border border-[#b9ddd5] bg-white px-[14px] text-[14px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#5dcbbb] focus:ring-2 focus:ring-[#5dcbbb]/20"
            />
          </div>

          <div className="mb-[14px]">
            <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px]">
              Note<span className="text-[#ef4444] ml-0.5">*</span>
            </div>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Enter a note"
              className="w-full h-[45px] rounded-[8px] border border-[#b9ddd5] bg-white px-[14px] text-[14px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#5dcbbb] focus:ring-2 focus:ring-[#5dcbbb]/20"
            />
          </div>

          <div className="mb-[14px]">
            <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px]">
              Serial number<span className="text-[#ef4444] ml-0.5">*</span>
            </div>
            <input
              type="text"
              inputMode="numeric"
              value={serial}
              onChange={(e) => setSerial(e.target.value.replace(/\D+/g, ''))}
              placeholder="Enter serial number"
              className="w-full h-[45px] rounded-[8px] border border-[#b9ddd5] bg-white px-[14px] text-[14px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#5dcbbb] focus:ring-2 focus:ring-[#5dcbbb]/20"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-[10px] mt-1">
          <button
            type="button"
            disabled={!canEdit || saving}
            onClick={() => void handleSave()}
            className="flex-1 sm:flex-none sm:min-w-[130px] min-h-[43px] rounded-[8px] px-[18px] text-white text-[14px] font-semibold disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="flex-1 sm:flex-none sm:min-w-[130px] min-h-[43px] rounded-[8px] px-[18px] text-white text-[14px] font-semibold cursor-pointer"
            style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
          >
            Reset
          </button>
        </div>
      </FloatingSectionCard>

      <FloatingSectionCard badge="Semester exams" className="mt-[22px]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3">
          <div className="text-[14px] font-bold text-[#12343a]">
            Total records: {filtered.length}
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search"
            className="w-full sm:w-[240px] h-[42px] rounded-[8px] border border-[#b9ddd5] bg-white px-[12px] text-[14px] text-[#12343a] placeholder:text-[#64748b] outline-none focus:border-[#5dcbbb] focus:ring-2 focus:ring-[#5dcbbb]/20"
          />
        </div>

        <div className="overflow-hidden bg-white rounded-[16px] border border-[#98d9cc]/90 shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse min-w-[560px]">
              <thead>
                <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                  <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left">
                    Semester exam
                  </th>
                  <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left">
                    Note
                  </th>
                  <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center w-[100px]">
                    Serial
                  </th>
                  <th className="px-[16px] py-[12px] text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center w-[120px]">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginated.length === 0 ? (
                  <tr>
                    <td colSpan={4}>
                      <TealEmptyBox title="No semester exams found" />
                    </td>
                  </tr>
                ) : (
                  paginated.map((ex, idx) => (
                    <tr
                      key={ex.id}
                      className={`border-b border-[#e5f3ef] hover:bg-[#e5f8f4]/40 ${
                        idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'
                      }`}
                    >
                      <td className="px-[16px] py-[12px] border-r border-[#e5f3ef] text-[13.5px] font-medium text-[#12343a]">
                        {stripDuplicateYearSuffix(ex.title)}
                      </td>
                      <td className="px-[16px] py-[12px] border-r border-[#e5f3ef] text-[13.5px] text-[#334155]">
                        {ex.note || '—'}
                      </td>
                      <td className="px-[16px] py-[12px] border-r border-[#e5f3ef] text-[13.5px] text-[#12343a] text-center tabular-nums">
                        {ex.serial ?? idx + 1}
                      </td>
                      <td className="px-[16px] py-[10px] text-center">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => {
                              setEditingId(ex.id);
                              setName(stripDuplicateYearSuffix(ex.title));
                              setNote(ex.note || '');
                              setSerial(String(ex.serial ?? idx + 1));
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="p-2 rounded-[8px] bg-[#e5f8f4] text-[#075a54] hover:bg-[#cceee7] cursor-pointer disabled:opacity-40"
                            title="Edit"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => setDeleteTarget(ex)}
                            className="p-2 rounded-[8px] bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer disabled:opacity-40"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TealPagination
            totalCount={filtered.length}
            rowsPerPage={rowsPerPage}
            currentPage={safePage}
            onRowsPerPageChange={(n) => {
              setRowsPerPage(n);
              setCurrentPage(1);
            }}
            onPageChange={setCurrentPage}
          />
        </div>
      </FloatingSectionCard>

      {deleteTarget && (
        <div className="fixed inset-0 z-[150] bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[12px] border border-[#b9ddd5] shadow-xl max-w-sm w-full p-5 space-y-4">
            <div className="text-[15px] font-bold text-[#03312f]">Delete Semester Exam</div>
            <div className="text-[13px] text-[#334155]">
              Are you sure you want to delete{' '}
              <span className="font-semibold">{stripDuplicateYearSuffix(deleteTarget.title)}</span>?
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-[8px] border border-[#b9ddd5] text-[13px] font-semibold text-[#12343a] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-[8px] text-[13px] font-semibold text-white cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* =====================================================================
   2. SEM EXAM ASSIGN (Assign semester exams + Assigned list)
   ===================================================================== */
export const SemExamAssignPage: React.FC<SemExamPageProps> = ({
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
  const defaultYear = masterConfig.activeYear || yearOptions[0]?.value || '';
  const defaultDept = deptOptions[0]?.value || 'School';

  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [selectedExamIds, setSelectedExamIds] = useState<string[]>([]);
  const [attRequired, setAttRequired] = useState<'Yes' | 'No'>('Yes');

  const [filterYear, setFilterYear] = useState(defaultYear);
  const [appliedYear, setAppliedYear] = useState(defaultYear);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [rowsPerPage, setRowsPerPage] = useState(15);
  const [currentPage, setCurrentPage] = useState(1);
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copyTargetYear, setCopyTargetYear] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const classOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, department),
    [masterConfig, mappingsConfig, department]
  );

  const semesterExams = useMemo(
    () =>
      (examSetup.exams || [])
        .filter((e) => e.examType !== 'Class Test')
        .sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999)),
    [examSetup.exams]
  );

  const examOptions = useMemo<TealSelectOption[]>(
    () =>
      semesterExams.map((e) => ({
        value: e.id,
        label: stripDuplicateYearSuffix(e.title),
      })),
    [semesterExams]
  );

  const examMap = useMemo(
    () => new Map(semesterExams.map((e) => [e.id, stripDuplicateYearSuffix(e.title)])),
    [semesterExams]
  );

  const allAssignments = useMemo(() => {
    const allowedIds = new Set(semesterExams.map((e) => e.id));
    return (examSetup.examAssignments || []).filter((a) => allowedIds.has(a.examId));
  }, [examSetup.examAssignments, semesterExams]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allAssignments
      .filter((a) => {
        if (appliedYear && a.academicYear !== appliedYear) return false;
        if (!q) return true;
        const exTitle = examMap.get(a.examId) || a.examId;
        return `${a.academicYear} ${a.className} ${exTitle} ${a.attendanceRequired ? 'Yes' : 'No'}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        const ra = getClassSortRank(a.className);
        const rb = getClassSortRank(b.className);
        if (ra !== rb) return ra - rb;
        return (examMap.get(a.examId) || '').localeCompare(examMap.get(b.examId) || '');
      });
  }, [allAssignments, appliedYear, search, examMap]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage),
    [filtered, safePage, rowsPerPage]
  );

  const handleSave = async () => {
    if (!canEdit) return;
    if (!academicYear || !department || selectedClasses.length === 0 || selectedExamIds.length === 0) {
      setFeedback({ type: 'error', text: 'Please select Academic Year, Department, Class(es), and Semester exam(s).' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const existing = examSetup.examAssignments || [];
      const next = [...existing];
      let addedCount = 0;

      for (const cls of selectedClasses) {
        const clsRow = (mappingsConfig?.rows || []).find(
          (r) => r.active && r.department === department && r.className === cls
        );
        const shift = clsRow?.shift || masterConfig.shifts[0] || 'Day';
        const sections =
          clsRow?.sections && clsRow.sections.length > 0 ? clsRow.sections : masterConfig.sections;
        for (const examId of selectedExamIds) {
          const dupIdx = next.findIndex(
            (a) =>
              a.academicYear === academicYear &&
              a.department === department &&
              a.className === cls &&
              a.examId === examId
          );
          const item: ExamClassAssignment = {
            id: dupIdx >= 0 ? next[dupIdx].id : `asg_${Date.now().toString(36)}_${addedCount}`,
            examId,
            academicYear,
            department,
            className: cls,
            shift,
            sections,
            active: true,
            attendanceRequired: attRequired === 'Yes',
          };
          if (dupIdx >= 0) next[dupIdx] = item;
          else next.unshift(item);
          addedCount += 1;
        }
      }

      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        examAssignments: next,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setAppliedYear(academicYear);
      setFilterYear(academicYear);
      setFeedback({ type: 'success', text: `${addedCount} exam assignment(s) saved.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save assignments.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteIds = async (ids: string[]) => {
    if (!canEdit || ids.length === 0) return;
    setSaving(true);
    try {
      const idSet = new Set(ids);
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        examAssignments: (examSetup.examAssignments || []).filter((a) => !idSet.has(a.id)),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSelectedIds(new Set());
      setFeedback({ type: 'success', text: `${ids.length} assignment(s) deleted.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyToYear = async () => {
    if (!canEdit || !copyTargetYear || selectedIds.size === 0) return;
    setSaving(true);
    try {
      const source = allAssignments.filter((a) => selectedIds.has(a.id));
      const next = [...(examSetup.examAssignments || [])];
      source.forEach((s, idx) => {
        const exists = next.some(
          (a) =>
            a.academicYear === copyTargetYear &&
            a.department === s.department &&
            a.className === s.className &&
            a.examId === s.examId
        );
        if (!exists) {
          next.unshift({
            ...s,
            id: `asg_${Date.now().toString(36)}_cp${idx}`,
            academicYear: copyTargetYear,
          });
        }
      });
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, { examAssignments: next });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setCopyModalOpen(false);
      setSelectedIds(new Set());
      setFeedback({ type: 'success', text: `Copied to ${copyTargetYear}.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Copy failed.' });
    } finally {
      setSaving(false);
    }
  };

  const allSelected = filtered.length > 0 && filtered.every((r) => selectedIds.has(r.id));

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      <FloatingSectionCard badge="Assign semester exams">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px]">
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
                setSelectedClasses([]);
              }}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Attendance required"
              required
              value={attRequired}
              placeholder="Select"
              options={YES_NO_OPTIONS}
              clearable={false}
              onChange={(v) => setAttRequired(v as 'Yes' | 'No')}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-[14px]">
          <div className="mb-[14px]">
            <TealMultiChipSelect
              label="Class"
              required
              placeholder="Select classes"
              options={classOptions}
              values={selectedClasses}
              onChange={setSelectedClasses}
            />
          </div>
          <div className="mb-[14px]">
            <TealMultiChipSelect
              label="Semester exam"
              required
              placeholder="Select semester exams"
              options={examOptions}
              values={selectedExamIds}
              onChange={setSelectedExamIds}
            />
          </div>
        </div>

        <button
          type="button"
          disabled={!canEdit || saving}
          onClick={() => void handleSave()}
          className="w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[20px] text-white text-[14px] font-semibold disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
      </FloatingSectionCard>

      <FloatingSectionCard badge="Assigned list" className="mt-[22px]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 mb-3">
          <div className="text-[14px] font-bold text-[#12343a]">
            Total records: {filtered.length}
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <div className="w-[125px]">
              <TealSelect
                value={filterYear}
                placeholder="Year"
                options={yearOptions}
                onChange={setFilterYear}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setAppliedYear(filterYear);
                setCurrentPage(1);
              }}
              className="min-h-[43px] px-4 rounded-[8px] text-white text-[13px] font-semibold cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              Search
            </button>
            <button
              type="button"
              disabled={!canEdit || selectedIds.size === 0 || saving}
              onClick={() => void handleDeleteIds(Array.from(selectedIds))}
              className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13px] font-semibold disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              Delete selected
            </button>
            <button
              type="button"
              disabled={!canEdit || selectedIds.size === 0 || saving}
              onClick={() => {
                setCopyTargetYear('');
                setCopyModalOpen(true);
              }}
              className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13px] font-semibold disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              Copy to
            </button>
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search"
              className="w-full sm:w-[190px] h-[43px] rounded-[8px] border border-[#b9ddd5] bg-white px-[12px] text-[13.5px] text-[#12343a] placeholder:text-[#64748b] outline-none focus:border-[#5dcbbb]"
            />
          </div>
        </div>

        <div className="overflow-hidden bg-white rounded-[16px] border border-[#98d9cc]/90 shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse min-w-[680px]">
              <thead>
                <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                  <th className="w-[48px] px-3 py-[12px] border-r border-white/10 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds(
                          allSelected ? new Set() : new Set(filtered.map((r) => r.id))
                        )
                      }
                      className={`w-[17px] h-[17px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                        allSelected ? 'bg-emerald-500 border-emerald-400 text-white' : 'border-[#b9ddd5]'
                      }`}
                    >
                      {allSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                    </button>
                  </th>
                  <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left">
                    Academic Year
                  </th>
                  <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left">
                    Class
                  </th>
                  <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left">
                    Semester exam
                  </th>
                  <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                    Attendance required
                  </th>
                  <th className="px-[16px] py-[12px] text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center w-[90px]">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginated.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <TealEmptyBox title="No assigned semester exams found" />
                    </td>
                  </tr>
                ) : (
                  paginated.map((row, idx) => {
                    const checked = selectedIds.has(row.id);
                    return (
                      <tr
                        key={row.id}
                        className={`border-b border-[#e5f3ef] hover:bg-[#e5f8f4]/40 ${
                          checked ? 'bg-[#d9f3ec]' : idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'
                        }`}
                      >
                        <td className="px-3 py-[12px] border-r border-[#e5f3ef] text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(row.id)) next.delete(row.id);
                                else next.add(row.id);
                                return next;
                              })
                            }
                            className={`w-[17px] h-[17px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                              checked ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-[#b9ddd5] bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                          </button>
                        </td>
                        <td className="px-[16px] py-[12px] border-r border-[#e5f3ef] text-[13.5px] text-[#12343a] tabular-nums">
                          {row.academicYear}
                        </td>
                        <td className="px-[16px] py-[12px] border-r border-[#e5f3ef] text-[13.5px] text-[#12343a]">
                          {row.className}
                        </td>
                        <td className="px-[16px] py-[12px] border-r border-[#e5f3ef] text-[13.5px] font-medium text-[#12343a]">
                          {examMap.get(row.examId) || row.examId}
                        </td>
                        <td className="px-[16px] py-[12px] border-r border-[#e5f3ef] text-[13.5px] text-center text-[#12343a]">
                          {row.attendanceRequired ? 'Yes' : 'No'}
                        </td>
                        <td className="px-[16px] py-[10px] text-center">
                          <button
                            type="button"
                            disabled={!canEdit || saving}
                            onClick={() => void handleDeleteIds([row.id])}
                            className="p-2 rounded-[8px] bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer disabled:opacity-40"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <TealPagination
            totalCount={filtered.length}
            rowsPerPage={rowsPerPage}
            currentPage={safePage}
            onRowsPerPageChange={(n) => {
              setRowsPerPage(n);
              setCurrentPage(1);
            }}
            onPageChange={setCurrentPage}
          />
        </div>
      </FloatingSectionCard>

      {copyModalOpen && (
        <div className="fixed inset-0 z-[150] bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[12px] border border-[#b9ddd5] shadow-xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-[15px] font-bold text-[#03312f]">Copy assignments to year</div>
              <button type="button" onClick={() => setCopyModalOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <TealSelect
              label="Target Academic Year"
              required
              value={copyTargetYear}
              placeholder="Select target year"
              options={yearOptions}
              onChange={setCopyTargetYear}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCopyModalOpen(false)}
                className="px-4 py-2 rounded-[8px] border border-[#b9ddd5] text-[13px] font-semibold text-[#12343a] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!copyTargetYear || saving}
                onClick={() => void handleCopyToYear()}
                className="px-4 py-2 rounded-[8px] text-[13px] font-semibold text-white disabled:opacity-60 cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
              >
                Copy
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* =====================================================================
   3. SEM EXAM CODE (2 tabs: Assign exam codes | Assigned exam codes)
   ===================================================================== */
export const SemExamCodePage: React.FC<SemExamPageProps> = ({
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
  const defaultYear = masterConfig.activeYear || yearOptions[0]?.value || '';
  const defaultDept = deptOptions[0]?.value || 'School';

  const [tab, setTab] = useState<'assign' | 'assigned'>('assign');
  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [codeDrafts, setCodeDrafts] = useState<Record<string, { code: string; markSource: string }>>(() =>
    Object.fromEntries(STANDARD_CODES.map((k) => [k, { code: '', markSource: '' }]))
  );

  // Assigned exam codes tab state
  const [filterYear, setFilterYear] = useState(defaultYear);
  const [searchedYear, setSearchedYear] = useState<string | null>(null);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [selectedCodeIds, setSelectedCodeIds] = useState<Set<string>>(() => new Set());
  const [rowsPerPage, setRowsPerPage] = useState(15);
  const [currentPage, setCurrentPage] = useState(1);

  // Bulk Update & Copy modals
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [bulkCode, setBulkCode] = useState('');
  const [bulkMarkSource, setBulkMarkSource] = useState('');
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [copyTargetYear, setCopyTargetYear] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const classOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, department),
    [masterConfig, mappingsConfig, department]
  );

  const filteredCodes = useMemo(() => {
    if (searchedYear === null) return [];
    const q = searchKeyword.trim().toLowerCase();
    return (examSetup.examCodes || [])
      .filter((c) => {
        if (searchedYear && c.academicYear && c.academicYear !== searchedYear) return false;
        if (!q) return true;
        return `${c.academicYear || ''} ${c.department || ''} ${c.className || ''} ${c.label} ${c.code} ${c.markSource || ''}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        const ra = getClassSortRank(a.className || '');
        const rb = getClassSortRank(b.className || '');
        if (ra !== rb) return ra - rb;
        return a.serial - b.serial;
      });
  }, [examSetup.examCodes, searchedYear, searchKeyword]);

  const totalPages = Math.max(1, Math.ceil(filteredCodes.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const pagedCodes = useMemo(
    () => filteredCodes.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage),
    [filteredCodes, safePage, rowsPerPage]
  );

  const allPageSelected =
    pagedCodes.length > 0 && pagedCodes.every((c) => selectedCodeIds.has(c.id));

  const toggleSelectAllPage = () => {
    setSelectedCodeIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        pagedCodes.forEach((c) => next.delete(c.id));
      } else {
        pagedCodes.forEach((c) => next.add(c.id));
      }
      return next;
    });
  };

  const toggleSelectRow = (id: string) => {
    setSelectedCodeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = async () => {
    if (!canEdit) return;
    if (!academicYear || !department || selectedClasses.length === 0) {
      setFeedback({ type: 'error', text: 'Please select Academic Year, Department, and at least one Class.' });
      return;
    }
    const filled = STANDARD_CODES.filter((k) => codeDrafts[k]?.code.trim());
    if (filled.length === 0) {
      setFeedback({ type: 'error', text: 'Please enter at least one exam code.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const next = [...(examSetup.examCodes || [])];
      selectedClasses.forEach((cls) => {
        filled.forEach((title, idx) => {
          const d = codeDrafts[title];
          const existingIdx = next.findIndex(
            (c) =>
              c.academicYear === academicYear &&
              c.department === department &&
              c.className === cls &&
              c.label === title
          );
          const item: ExamCodeItem = {
            id: existingIdx >= 0 ? next[existingIdx].id : `ec_${Date.now().toString(36)}_${cls}_${title}_${idx}`,
            code: d.code.trim().toUpperCase(),
            label: title,
            examType: 'Half-Yearly',
            serial: STANDARD_CODES.indexOf(title) + 1,
            active: true,
            academicYear,
            department,
            className: cls,
            markSource: d.markSource || 'Written',
          };
          if (existingIdx >= 0) next[existingIdx] = item;
          else next.push(item);
        });
      });

      const res = await saveExamSetupMeta(institute, currentUid, examSetup, { examCodes: next });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setFeedback({ type: 'success', text: 'Exam codes saved successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save exam codes.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canEdit) return;
    setSaving(true);
    try {
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        examCodes: (examSetup.examCodes || []).filter((c) => c.id !== id),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSelectedCodeIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setFeedback({ type: 'success', text: 'Exam code removed.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSelected = async () => {
    if (!canEdit || selectedCodeIds.size === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        examCodes: (examSetup.examCodes || []).filter((c) => !selectedCodeIds.has(c.id)),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      const count = selectedCodeIds.size;
      setSelectedCodeIds(new Set());
      setFeedback({ type: 'success', text: `${count} exam code(s) deleted.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleBulkUpdate = async () => {
    if (!canEdit || selectedCodeIds.size === 0) return;
    if (!bulkCode.trim() && !bulkMarkSource) {
      setFeedback({ type: 'error', text: 'Enter a new code or select a mark source to update.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const next = (examSetup.examCodes || []).map((c) => {
        if (!selectedCodeIds.has(c.id)) return c;
        return {
          ...c,
          code: bulkCode.trim() ? bulkCode.trim().toUpperCase() : c.code,
          markSource: bulkMarkSource || c.markSource,
        };
      });
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, { examCodes: next });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setShowUpdateModal(false);
      setBulkCode('');
      setBulkMarkSource('');
      setSelectedCodeIds(new Set());
      setFeedback({ type: 'success', text: 'Selected exam codes updated successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyToYear = async () => {
    if (!canEdit || selectedCodeIds.size === 0) return;
    if (!copyTargetYear) {
      setFeedback({ type: 'error', text: 'Please select a target academic year.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const existing = [...(examSetup.examCodes || [])];
      const toCopy = existing.filter((c) => selectedCodeIds.has(c.id));
      let added = 0;
      toCopy.forEach((src, idx) => {
        const matchIdx = existing.findIndex(
          (e) =>
            e.academicYear === copyTargetYear &&
            e.department === src.department &&
            e.className === src.className &&
            e.label === src.label
        );
        const cloned: ExamCodeItem = {
          ...src,
          id: matchIdx >= 0 ? existing[matchIdx].id : `ec_copy_${Date.now().toString(36)}_${idx}`,
          academicYear: copyTargetYear,
        };
        if (matchIdx >= 0) existing[matchIdx] = cloned;
        else {
          existing.push(cloned);
          added += 1;
        }
      });
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, { examCodes: existing });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setShowCopyModal(false);
      setCopyTargetYear('');
      setSelectedCodeIds(new Set());
      setFeedback({
        type: 'success',
        text: `Copied ${toCopy.length} exam code(s) to ${copyTargetYear} (${added} new).`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Copy failed.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Top Underline 2-Tab Bar (exact snapshot match) */}
      <div className="border-b border-[#b9ddd5] flex items-center gap-1 overflow-x-auto">
        {[
          { id: 'assign' as const, label: 'Assign exam codes' },
          { id: 'assigned' as const, label: 'Assigned exam codes' },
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

      {tab === 'assign' ? (
        <div className="mt-[8px]">
          <FloatingSectionCard badge="Assign exam codes">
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
                    setSelectedClasses([]);
                  }}
                />
              </div>
              <div className="mb-[14px]">
                <TealMultiChipSelect
                  label="Class"
                  required
                  placeholder="Select classes"
                  options={classOptions}
                  values={selectedClasses}
                  onChange={setSelectedClasses}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 mt-2 mb-2.5">
              <div className="text-[13px] font-bold text-[#12343a]">
                Choose from the standard exam codes
              </div>
              <div className="text-[13px] font-bold text-[#0f8f7f]">Total records: 8</div>
            </div>

            <div className="overflow-visible bg-white rounded-[16px] border border-[#98d9cc]/90 shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[580px]">
                  <thead>
                    <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                      <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left w-[120px] rounded-tl-[15px]">
                        Code title
                      </th>
                      <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left">
                        Enter code
                      </th>
                      <th className="px-[16px] py-[12px] text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left w-[260px] rounded-tr-[15px]">
                        Mark source
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {STANDARD_CODES.map((sc, idx) => (
                      <tr
                        key={sc}
                        className={`border-b border-[#e5f3ef] last:border-b-0 ${
                          idx % 2 === 1 ? 'bg-[#e1f5f0]/40' : 'bg-white'
                        }`}
                      >
                        <td className="px-[16px] py-[10px] border-r border-[#e5f3ef] text-[13.5px] font-bold text-[#075a54]">
                          {sc}
                        </td>
                        <td className="px-[12px] py-[8px] border-r border-[#e5f3ef]">
                          <input
                            type="text"
                            value={codeDrafts[sc]?.code || ''}
                            onChange={(e) =>
                              setCodeDrafts((prev) => ({
                                ...prev,
                                [sc]: { ...prev[sc], code: e.target.value },
                              }))
                            }
                            placeholder="Enter code"
                            className="w-full h-[42px] rounded-[8px] border border-[#b9ddd5] bg-white px-[12px] text-[13.5px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#5dcbbb]"
                          />
                        </td>
                        <td className="px-[12px] py-[8px]">
                          <TealSelect
                            value={codeDrafts[sc]?.markSource || ''}
                            placeholder="Select mark source"
                            options={MARK_SOURCE_OPTIONS}
                            onChange={(val) =>
                              setCodeDrafts((prev) => ({
                                ...prev,
                                [sc]: { ...prev[sc], markSource: val },
                              }))
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <button
              type="button"
              disabled={!canEdit || saving}
              onClick={() => void handleSave()}
              className="mt-4 w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[20px] text-white text-[14px] font-semibold disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </FloatingSectionCard>
        </div>
      ) : (
        <div className="mt-[8px]">
          <FloatingSectionCard badge="Assigned exam codes">
            <div className="flex flex-col gap-2 mb-3">
              <div className="text-[13px] font-bold text-[#12343a]">
                Total records: {filteredCodes.length}
              </div>

              {/* Row 1: Academic year select + Search */}
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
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
                    setCurrentPage(1);
                    setSelectedCodeIds(new Set());
                  }}
                  className="min-h-[43px] px-[14px] rounded-[8px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="2.1" />
                    <path d="M20 20L16 16" stroke="white" strokeWidth="2.1" strokeLinecap="round" />
                  </svg>
                  <span>Search</span>
                </button>
              </div>

              {/* Row 2: Delete selected / Update selected / Copy to */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={!canEdit || selectedCodeIds.size === 0 || saving}
                  onClick={() => void handleDeleteSelected()}
                  className="w-full min-h-[43px] px-[14px] rounded-[8px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete selected</span>
                </button>

                <button
                  type="button"
                  disabled={!canEdit || selectedCodeIds.size === 0 || saving}
                  onClick={() => {
                    setBulkCode('');
                    setBulkMarkSource('');
                    setShowUpdateModal(true);
                  }}
                  className="w-full min-h-[43px] px-[14px] rounded-[8px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M21 12A9 9 0 1 1 18.36 5.64L21 8M21 3V8H16"
                      stroke="white"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>Update selected</span>
                </button>

                <button
                  type="button"
                  disabled={!canEdit || selectedCodeIds.size === 0 || saving}
                  onClick={() => {
                    setCopyTargetYear('');
                    setShowCopyModal(true);
                  }}
                  className="w-full min-h-[43px] px-[14px] rounded-[8px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <rect x="9" y="9" width="11" height="11" rx="2" stroke="white" strokeWidth="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" stroke="white" strokeWidth="2" />
                  </svg>
                  <span>Copy to</span>
                </button>
              </div>

              {/* Row 3: Keyword search */}
              <input
                type="text"
                value={searchKeyword}
                onChange={(e) => {
                  setSearchKeyword(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search"
                className="w-full h-[43px] rounded-[8px] border border-[#b9ddd5] bg-white px-[10.5px] text-sm text-[#12343a] placeholder:text-[#64748b] outline-none focus:border-[#5dcbbb]"
                style={{ boxShadow: '0px 1px 2px rgba(18, 18, 23, 0.05)' }}
              />
            </div>

            <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden shadow-sm">
              {searchedYear === null ? (
                <TealEmptyBox
                  title="Select an academic year to search."
                  subtitle="There are no records to display."
                />
              ) : filteredCodes.length === 0 ? (
                <TealEmptyBox
                  title="No exam codes found"
                  subtitle="There are no records to display."
                />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse min-w-[640px]">
                      <thead>
                        <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                          <th className="w-[50px] px-3 py-[12px] border-r border-white/10 text-center">
                            <button
                              type="button"
                              aria-label="Select all rows"
                              onClick={toggleSelectAllPage}
                              className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer transition-colors ${
                                allPageSelected
                                  ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                                  : 'bg-white/90 border-white/70'
                              }`}
                            >
                              {allPageSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                            </button>
                          </th>
                          <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8] text-left">
                            Academic Year
                          </th>
                          <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8] text-left">
                            Class
                          </th>
                          <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8] text-left">
                            Code title
                          </th>
                          <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8] text-left">
                            Code
                          </th>
                          <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8] text-left">
                            Mark source
                          </th>
                          <th className="px-[16px] py-[12px] text-[11.5px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8] text-center w-[90px]">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedCodes.map((c, idx) => {
                          const checked = selectedCodeIds.has(c.id);
                          return (
                            <tr
                              key={c.id}
                              className={`border-b border-[#e5f3ef] last:border-b-0 ${
                                checked
                                  ? 'bg-[#d9f3ec]'
                                  : idx % 2 === 1
                                    ? 'bg-[#e1f5f0]/60'
                                    : 'bg-white'
                              }`}
                            >
                              <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-center">
                                <button
                                  type="button"
                                  aria-label={`Select ${c.label}`}
                                  onClick={() => toggleSelectRow(c.id)}
                                  className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer transition-colors ${
                                    checked
                                      ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                                      : 'bg-white border-[#b9ddd5]'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                                </button>
                              </td>
                              <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px] tabular-nums text-[#12343a]">
                                {c.academicYear || '—'}
                              </td>
                              <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px] text-[#12343a]">
                                {c.className || 'All'}
                              </td>
                              <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px] font-semibold text-[#075a54]">
                                {c.label}
                              </td>
                              <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px] font-bold text-[#12343a]">
                                {c.code}
                              </td>
                              <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px] text-[#12343a]">
                                {c.markSource || '—'}
                              </td>
                              <td className="px-[16px] py-[10px] text-center">
                                <button
                                  type="button"
                                  disabled={!canEdit || saving}
                                  onClick={() => void handleDelete(c.id)}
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
                    totalCount={filteredCodes.length}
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
          </FloatingSectionCard>
        </div>
      )}

      {/* Bulk Update Modal */}
      {showUpdateModal && (
        <div className="fixed inset-0 z-[200] bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white border border-[#b9ddd5] rounded-[14px] w-full max-w-[440px] shadow-xl overflow-hidden">
            <div
              className="px-4 py-3 flex items-center justify-between text-white"
              style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
            >
              <span className="font-semibold text-[15px]">
                Update selected ({selectedCodeIds.size})
              </span>
              <button
                type="button"
                onClick={() => setShowUpdateModal(false)}
                className="p-1 rounded-md hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3.5">
              <div>
                <div className="text-[13.5px] text-[#12343a] mb-1">New code (optional)</div>
                <input
                  type="text"
                  value={bulkCode}
                  onChange={(e) => setBulkCode(e.target.value)}
                  placeholder="Leave blank to keep existing"
                  className="w-full h-[43px] rounded-[8px] border border-[#b9ddd5] px-3 text-[14px] text-[#12343a] outline-none focus:border-[#5dcbbb]"
                />
              </div>
              <TealSelect
                label="Mark source (optional)"
                value={bulkMarkSource}
                placeholder="Keep existing mark source"
                options={MARK_SOURCE_OPTIONS}
                onChange={setBulkMarkSource}
              />
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowUpdateModal(false)}
                  className="px-4 min-h-[40px] rounded-[8px] border border-[#b9ddd5] text-[#12343a] text-[13.5px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleBulkUpdate()}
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

      {/* Copy To Year Modal */}
      {showCopyModal && (
        <div className="fixed inset-0 z-[200] bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white border border-[#b9ddd5] rounded-[14px] w-full max-w-[420px] shadow-xl overflow-hidden">
            <div
              className="px-4 py-3 flex items-center justify-between text-white"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              <span className="font-semibold text-[15px]">
                Copy selected ({selectedCodeIds.size}) to year
              </span>
              <button
                type="button"
                onClick={() => setShowCopyModal(false)}
                className="p-1 rounded-md hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <TealSelect
                label="Target Academic Year"
                required
                value={copyTargetYear}
                placeholder="Select target year"
                options={yearOptions}
                onChange={setCopyTargetYear}
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCopyModal(false)}
                  className="px-4 min-h-[40px] rounded-[8px] border border-[#b9ddd5] text-[#12343a] text-[13.5px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleCopyToYear()}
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

/* =====================================================================
   4. SEM EXAM GRADE (Set exam grades + Saved grades)
   ===================================================================== */
export const SemExamGradePage: React.FC<SemExamPageProps> = ({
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
  const defaultYear = masterConfig.activeYear || yearOptions[0]?.value || '';
  const defaultDept = deptOptions[0]?.value || 'School';

  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [className, setClassName] = useState('');
  const [rows, setRows] = useState<ExamGradeScaleRow[]>(DEFAULT_GRADE_ROWS);

  const [filterYear, setFilterYear] = useState(defaultYear);
  const [searchedYear, setSearchedYear] = useState<string | null>(null);
  const [savedSearch, setSavedSearch] = useState('');
  const [selectedSetIds, setSelectedSetIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const classOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, department),
    [masterConfig, mappingsConfig, department]
  );

  const updateRow = (id: string, field: keyof ExamGradeScaleRow, val: string) => {
    setRows((prev) =>
      prev.map((r) =>
        r.id === id
          ? { ...r, [field]: field === 'passFail' ? (val === 'Fail' ? 'Fail' : 'Pass') : val }
          : r
      )
    );
  };

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: `gr_${Date.now().toString(36)}`,
        fromMark: '',
        toMark: '',
        gradePoint: '',
        grade: '',
        resultStatus: '',
        passFail: 'Pass',
        comments: '',
      },
    ]);
  };

  const handleSave = async () => {
    if (!canEdit) return;
    if (!academicYear || !department || !className) {
      setFeedback({ type: 'error', text: 'Please select Academic Year, Department, and Class.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const id = `gs_${academicYear}_${department}_${className}`.replace(/\s+/g, '_').toLowerCase();
      const newSet: ExamGradeSetItem = {
        id,
        academicYear,
        department,
        className,
        rows,
      };
      const others = (examSetup.examGradeSets || []).filter((g) => g.id !== id);
      const nextGradeRules: GradeRuleItem[] = rows
        .filter((r) => r.grade.trim() && r.fromMark !== '')
        .map((r) => ({
          minPct: Number(r.fromMark) || 0,
          grade: r.grade.trim(),
          point: Number(r.gradePoint) || 0,
        }))
        .sort((a, b) => b.minPct - a.minPct);

      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        examGradeSets: [newSet, ...others],
        gradeRules: nextGradeRules.length > 0 ? nextGradeRules : examSetup.gradeRules,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSearchedYear(academicYear);
      setFilterYear(academicYear);
      setFeedback({ type: 'success', text: 'Exam grades saved successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save grades.' });
    } finally {
      setSaving(false);
    }
  };

  const savedSets = useMemo(() => {
    if (searchedYear === null) return [];
    const q = savedSearch.trim().toLowerCase();
    return (examSetup.examGradeSets || [])
      .filter((g) => {
        if (searchedYear && g.academicYear !== searchedYear) return false;
        if (!q) return true;
        return `${g.academicYear} ${g.department} ${g.className}`.toLowerCase().includes(q);
      })
      .sort((a, b) => getClassSortRank(a.className) - getClassSortRank(b.className));
  }, [examSetup.examGradeSets, searchedYear, savedSearch]);

  const handleDeleteSelected = async () => {
    if (!canEdit || selectedSetIds.size === 0) return;
    setSaving(true);
    try {
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        examGradeSets: (examSetup.examGradeSets || []).filter((g) => !selectedSetIds.has(g.id)),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSelectedSetIds(new Set());
      setFeedback({ type: 'success', text: 'Selected grade sets deleted.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      <FloatingSectionCard badge="Set exam grades">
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

        <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
          <div className="text-[14px] font-bold text-[#12343a]">Total records: {rows.length}</div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleAddRow}
              className="min-h-[40px] px-4 rounded-[8px] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              <Plus className="w-4 h-4" />
              <span>Add row</span>
            </button>
            <button
              type="button"
              disabled={!canEdit || saving}
              onClick={() => void handleSave()}
              className="min-h-[40px] px-5 rounded-[8px] text-white text-[13px] font-semibold disabled:opacity-60 cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>

        <div className="overflow-hidden bg-white rounded-[16px] border border-[#98d9cc]/90 shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse min-w-[880px]">
              <thead>
                <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                  <th className="px-3 py-[12px] border-r border-white/10 text-[11px] font-bold uppercase text-[#f0fbf8]">From mark</th>
                  <th className="px-3 py-[12px] border-r border-white/10 text-[11px] font-bold uppercase text-[#f0fbf8]">To mark</th>
                  <th className="px-3 py-[12px] border-r border-white/10 text-[11px] font-bold uppercase text-[#f0fbf8]">Grade point</th>
                  <th className="px-3 py-[12px] border-r border-white/10 text-[11px] font-bold uppercase text-[#f0fbf8]">Grade</th>
                  <th className="px-3 py-[12px] border-r border-white/10 text-[11px] font-bold uppercase text-[#f0fbf8]">Result status</th>
                  <th className="px-3 py-[12px] border-r border-white/10 text-[11px] font-bold uppercase text-[#f0fbf8] w-[120px]">Pass/Fail</th>
                  <th className="px-3 py-[12px] border-r border-white/10 text-[11px] font-bold uppercase text-[#f0fbf8]">Comments</th>
                  <th className="px-3 py-[12px] text-[11px] font-bold uppercase text-[#f0fbf8] text-center w-[70px]">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr
                    key={r.id}
                    className={`border-b border-[#e5f3ef] last:border-b-0 ${
                      idx % 2 === 1 ? 'bg-[#e1f5f0]/40' : 'bg-white'
                    }`}
                  >
                    <td className="p-2 border-r border-[#e5f3ef]">
                      <input
                        value={r.fromMark}
                        onChange={(e) => updateRow(r.id, 'fromMark', e.target.value)}
                        className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2.5 text-[13px] text-[#12343a] outline-none focus:border-[#5dcbbb]"
                      />
                    </td>
                    <td className="p-2 border-r border-[#e5f3ef]">
                      <input
                        value={r.toMark}
                        onChange={(e) => updateRow(r.id, 'toMark', e.target.value)}
                        className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2.5 text-[13px] text-[#12343a] outline-none focus:border-[#5dcbbb]"
                      />
                    </td>
                    <td className="p-2 border-r border-[#e5f3ef]">
                      <input
                        value={r.gradePoint}
                        onChange={(e) => updateRow(r.id, 'gradePoint', e.target.value)}
                        className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2.5 text-[13px] text-[#12343a] outline-none focus:border-[#5dcbbb]"
                      />
                    </td>
                    <td className="p-2 border-r border-[#e5f3ef]">
                      <input
                        value={r.grade}
                        onChange={(e) => updateRow(r.id, 'grade', e.target.value)}
                        className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2.5 text-[13px] font-semibold text-[#12343a] outline-none focus:border-[#5dcbbb]"
                      />
                    </td>
                    <td className="p-2 border-r border-[#e5f3ef]">
                      <input
                        value={r.resultStatus}
                        onChange={(e) => updateRow(r.id, 'resultStatus', e.target.value)}
                        className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2.5 text-[13px] text-[#12343a] outline-none focus:border-[#5dcbbb]"
                      />
                    </td>
                    <td className="p-2 border-r border-[#e5f3ef]">
                      <select
                        value={r.passFail}
                        onChange={(e) => updateRow(r.id, 'passFail', e.target.value)}
                        className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] bg-white px-2 text-[13px] text-[#12343a] outline-none"
                      >
                        {PASS_FAIL_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 border-r border-[#e5f3ef]">
                      <input
                        value={r.comments}
                        onChange={(e) => updateRow(r.id, 'comments', e.target.value)}
                        className="w-full h-[38px] rounded-[7px] border border-[#b9ddd5] px-2.5 text-[13px] text-[#12343a] outline-none focus:border-[#5dcbbb]"
                      />
                    </td>
                    <td className="p-2 text-center">
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                        className="p-2 rounded-[7px] bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                        title="Remove row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </FloatingSectionCard>

      <FloatingSectionCard badge="Saved grades" className="mt-[22px]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 mb-3">
          <div className="text-[14px] font-bold text-[#12343a]">
            Total records: {savedSets.length}
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <div className="w-[125px]">
              <TealSelect
                value={filterYear}
                placeholder="Year"
                options={yearOptions}
                onChange={setFilterYear}
              />
            </div>
            <button
              type="button"
              onClick={() => setSearchedYear(filterYear)}
              className="min-h-[43px] px-4 rounded-[8px] text-white text-[13px] font-semibold cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              Search
            </button>
            <button
              type="button"
              disabled={!canEdit || selectedSetIds.size === 0 || saving}
              onClick={() => void handleDeleteSelected()}
              className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13px] font-semibold disabled:opacity-60 cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              Delete selected
            </button>
            <button
              type="button"
              onClick={() => {
                setSavedSearch('');
                setSearchedYear(null);
                setSelectedSetIds(new Set());
              }}
              className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13px] font-semibold cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              Clear
            </button>
            <input
              type="text"
              value={savedSearch}
              onChange={(e) => setSavedSearch(e.target.value)}
              placeholder="Search"
              className="w-full sm:w-[190px] h-[43px] rounded-[8px] border border-[#b9ddd5] bg-white px-[12px] text-[13.5px] text-[#12343a] placeholder:text-[#64748b] outline-none"
            />
          </div>
        </div>

        <div className="overflow-hidden bg-white rounded-[16px] border border-[#98d9cc]/90 shadow-sm">
          {searchedYear === null ? (
            <TealEmptyBox title="Select an academic year to search." />
          ) : savedSets.length === 0 ? (
            <TealEmptyBox title="No saved grades found" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[600px]">
                <thead>
                  <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                    <th className="w-[48px] px-3 py-[12px] border-r border-white/10" />
                    <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Year</th>
                    <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Department</th>
                    <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Class</th>
                    <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center">Rules</th>
                    <th className="px-[16px] py-[12px] text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {savedSets.map((gs, idx) => {
                    const checked = selectedSetIds.has(gs.id);
                    return (
                      <tr
                        key={gs.id}
                        className={`border-b border-[#e5f3ef] ${
                          checked ? 'bg-[#d9f3ec]' : idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'
                        }`}
                      >
                        <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedSetIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(gs.id)) next.delete(gs.id);
                                else next.add(gs.id);
                                return next;
                              })
                            }
                            className={`w-[17px] h-[17px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                              checked ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-[#b9ddd5] bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                          </button>
                        </td>
                        <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px]">{gs.academicYear}</td>
                        <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px]">{gs.department}</td>
                        <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px] font-semibold">{gs.className}</td>
                        <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px] text-center">{gs.rows.length}</td>
                        <td className="px-[16px] py-[10px] text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setAcademicYear(gs.academicYear);
                              setDepartment(gs.department);
                              setClassName(gs.className);
                              setRows(gs.rows);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="px-3 py-1.5 rounded-[7px] bg-[#e5f8f4] text-[#075a54] text-[12px] font-bold cursor-pointer"
                          >
                            Load
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </FloatingSectionCard>
    </div>
  );
};
