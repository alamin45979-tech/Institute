import React, { useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import {
  computeMarkEntry,
  getExamResult,
  loadMarkSheetsForSubjects,
  makeResultId,
  processAndSaveExamResult,
  saveExamMarkSheet,
  updateExamResultMeritPositions,
} from '../services/examService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamMarkSheetDoc,
  ExamResultDoc,
  ExamSetupPayload,
  ExamStudentMarkEntry,
  ExamStudentTabulationRow,
  ExamTermRecord,
  Institute,
  SemExamSettingItem,
  SemMarkSettingItem,
  StudentRecord,
  SubjectsPayload,
} from '../types/portal';
import {
  FloatingSectionCard,
  TealEmptyBox,
  TealPagination,
  TealSelect,
  TealToast,
  getClassSortRank,
  sortClassesSequentially,
  stripDuplicateYearSuffix,
  type TealSelectOption,
} from './TealFormPrimitives';

export interface SemProcessPageProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  subjectsConfig: SubjectsPayload;
  examSetup: ExamSetupPayload;
  students: StudentRecord[];
}

interface SectionCombo {
  value: string;
  label: string;
  className: string;
  shift: string;
  section: string;
}

const SEP = '||';

function parseRoundingMode(raw?: string): 'round' | 'ceil' | 'floor' | 'none' {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'round' || s === 'nearest' || s === 'round off') return 'round';
  if (s === 'ceil' || s === 'up' || s === 'round up') return 'ceil';
  if (s === 'floor' || s === 'down' || s === 'round down') return 'floor';
  return 'none';
}

function buildYearOptions(masterConfig: AcademicMasterPayload): TealSelectOption[] {
  const years = new Set<string>();
  if (masterConfig.activeYear) years.add(masterConfig.activeYear);
  for (const y of masterConfig.academicYears || []) {
    if (y.trim()) years.add(y.trim());
  }
  return Array.from(years)
    .sort((a, b) => b.localeCompare(a))
    .map((y) => ({ value: y, label: y }));
}

function buildDeptOptions(
  masterConfig: AcademicMasterPayload,
  mappingsConfig: ClassMappingsPayload | null
): TealSelectOption[] {
  const depts = new Set<string>();
  for (const d of masterConfig.departments || []) {
    if (d.trim()) depts.add(d.trim());
  }
  for (const r of mappingsConfig?.rows || []) {
    if (r.active && r.department?.trim()) depts.add(r.department.trim());
  }
  if (depts.size === 0) depts.add('School');
  return Array.from(depts).map((d) => ({ value: d, label: d }));
}

function buildClassOptions(
  masterConfig: AcademicMasterPayload,
  mappingsConfig: ClassMappingsPayload | null,
  department: string
): TealSelectOption[] {
  const set = new Set<string>();
  const rows = (mappingsConfig?.rows || []).filter(
    (r) => r.active && (!department || r.department === department)
  );
  for (const r of rows) {
    if (r.className?.trim()) set.add(r.className.trim());
  }
  if (set.size === 0) {
    for (const c of masterConfig.classes || []) {
      if (c.trim()) set.add(c.trim());
    }
  }
  return sortClassesSequentially(Array.from(set)).map((c) => ({ value: c, label: c }));
}

function buildSectionCombos(
  mappingsConfig: ClassMappingsPayload | null,
  students: StudentRecord[],
  department: string,
  academicYear?: string,
  onlyClass?: string
): SectionCombo[] {
  const map = new Map<string, SectionCombo>();
  const activeRows = (mappingsConfig?.rows || []).filter(
    (r) =>
      r.active &&
      (!department || r.department === department) &&
      (!onlyClass || r.className === onlyClass)
  );

  for (const r of activeRows) {
    const className = r.className?.trim();
    const shift = r.shift?.trim() || 'Day';
    const sections = Array.isArray(r.sections) && r.sections.length > 0 ? r.sections : ['A'];
    if (!className) continue;
    for (const sec of sections) {
      const section = sec?.trim() || 'A';
      const key = `${className}${SEP}${shift}${SEP}${section}`;
      if (!map.has(key)) {
        map.set(key, {
          value: key,
          label: `${className} - ${shift} - ${section}`,
          className,
          shift,
          section,
        });
      }
    }
  }

  // Fallback to active student records if no mapping rows matched
  if (map.size === 0) {
    for (const st of students) {
      if (st.status !== 'active') continue;
      if (academicYear && st.academicYear && st.academicYear !== academicYear) continue;
      if (department && st.department && st.department !== department) continue;
      if (onlyClass && st.className !== onlyClass) continue;
      const className = st.className?.trim();
      if (!className) continue;
      const shift = st.shift?.trim() || 'Day';
      const section = st.section?.trim() || 'A';
      const key = `${className}${SEP}${shift}${SEP}${section}`;
      if (!map.has(key)) {
        map.set(key, {
          value: key,
          label: `${className} - ${shift} - ${section}`,
          className,
          shift,
          section,
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const ra = getClassSortRank(a.className);
    const rb = getClassSortRank(b.className);
    if (ra !== rb) return ra - rb;
    const cCmp = a.className.localeCompare(b.className);
    if (cCmp !== 0) return cCmp;
    const shCmp = a.shift.localeCompare(b.shift);
    if (shCmp !== 0) return shCmp;
    return a.section.localeCompare(b.section);
  });
}

function buildSemesterExams(
  exams: ExamTermRecord[],
  academicYear: string,
  department: string
): ExamTermRecord[] {
  const nonCt = (exams || []).filter((e) => e.examType !== 'Class Test');
  const exact = nonCt.filter(
    (e) =>
      (!academicYear || !e.academicYear || e.academicYear === academicYear) &&
      (!department || !e.department || e.department === department)
  );
  const pool = exact.length > 0 ? exact : nonCt;
  return [...pool].sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999));
}

function formatExamLabel(title: string): string {
  return stripDuplicateYearSuffix(title || '').trim() || title;
}

function findSemExamSetting(
  examSetup: ExamSetupPayload,
  academicYear: string,
  department: string,
  className: string,
  examId: string
): SemExamSettingItem | undefined {
  const list = examSetup.semExamSettings || [];
  return (
    list.find(
      (s) =>
        s.academicYear === academicYear &&
        s.department === department &&
        s.className === className &&
        s.examId === examId
    ) ||
    list.find(
      (s) => s.department === department && s.className === className && s.examId === examId
    ) ||
    list.find((s) => s.className === className && s.examId === examId)
  );
}

function findSemMarkSetting(
  examSetup: ExamSetupPayload,
  academicYear: string,
  department: string,
  className: string,
  examId: string
): SemMarkSettingItem | undefined {
  const list = examSetup.semMarkSettings || [];
  return (
    list.find(
      (s) =>
        s.academicYear === academicYear &&
        s.department === department &&
        s.className === className &&
        s.examId === examId
    ) ||
    list.find(
      (s) => s.department === department && s.className === className && s.examId === examId
    ) ||
    list.find((s) => s.className === className && s.examId === examId)
  );
}

const DoubleCheckIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className="shrink-0">
    <path
      d="M18 6L7 17L2 12"
      stroke="#ffffff"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M22 10L14.5 17.5L13 16"
      stroke="#ffffff"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const SearchGlassIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" className="shrink-0">
    <circle
      cx="11"
      cy="11"
      r="7"
      stroke="#ffffff"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M20 20L16 16"
      stroke="#ffffff"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ProcessActionCard: React.FC<{
  label: string;
  loading: boolean;
  disabled?: boolean;
  onClick: () => void;
}> = ({ label, loading, disabled = false, onClick }) => (
  <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] mt-[8px]">
    <button
      type="button"
      disabled={disabled || loading}
      onClick={onClick}
      className="w-full min-h-[43px] rounded-[8px] px-4 flex items-center justify-center gap-2 text-white text-[14px] leading-[18.2px] font-medium transition-opacity cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed hover:opacity-95 active:opacity-90"
      style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <DoubleCheckIcon />}
      <span>{loading ? 'Processing...' : label}</span>
    </button>
  </div>
);

/* =====================================================================
   1. MARK PROCESS (sem-mark-process)
   Exact match to Institute_Port_b9a7972e.html
   ===================================================================== */
export const SemMarkProcessPage: React.FC<SemProcessPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  examSetup,
  students,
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

  const classOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, department),
    [masterConfig, mappingsConfig, department]
  );
  const [className, setClassName] = useState(classOptions[0]?.value || '');

  const examOptions = useMemo(() => {
    return buildSemesterExams(examSetup.exams || [], academicYear, department).map((e) => ({
      value: e.id,
      label: formatExamLabel(e.title),
    }));
  }, [examSetup.exams, academicYear, department]);
  const [examId, setExamId] = useState(examOptions[0]?.value || '');

  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [summary, setSummary] = useState<{
    examTitle: string;
    className: string;
    sectionsProcessed: number;
    sheetsUpdated: number;
    entriesUpdated: number;
    ctBlendedCount: number;
  } | null>(null);

  const handleProcessMarks = async () => {
    if (!canEdit) {
      setFeedback({ type: 'error', text: 'You do not have permission to process marks.' });
      return;
    }
    if (!academicYear || !department || !className || !examId) {
      setFeedback({
        type: 'error',
        text: 'Please select Academic Year, Department, Class, and Exam.',
      });
      return;
    }

    const exam = (examSetup.exams || []).find((e) => e.id === examId);
    if (!exam) {
      setFeedback({ type: 'error', text: 'Selected exam could not be found.' });
      return;
    }

    setProcessing(true);
    setFeedback(null);

    try {
      const combos = buildSectionCombos(mappingsConfig, students, department, academicYear, className);
      if (combos.length === 0) {
        setFeedback({ type: 'error', text: `No active sections found for ${className}.` });
        return;
      }

      const candidateSubjects = subjectsConfig.items || [];
      const markCfgBySubjectId = new Map(
        (examSetup.markConfigs || [])
          .filter((m) => m.examId === exam.id && m.className === className)
          .map((m) => [m.subjectId, m])
      );
      const subCfgBySubjectId = new Map(
        (subjectsConfig.configurations || [])
          .filter(
            (c) =>
              c.active &&
              c.academicYear === academicYear &&
              c.department === department &&
              c.className === className
          )
          .map((c) => [c.subjectId, c])
      );

      const examCfg = examSetup.examConfigs?.[exam.id];
      const markSetting = findSemMarkSetting(examSetup, academicYear, department, className, exam.id);
      const roundingMode =
        markSetting?.roundingMethod && markSetting.roundingMethod.trim()
          ? parseRoundingMode(markSetting.roundingMethod)
          : examCfg?.roundingMode || 'none';

      const activeCtMappings = (examSetup.ctMappings || []).filter(
        (m) =>
          m.active &&
          m.semesterExamId === exam.id &&
          m.className === className &&
          m.classTestExamIds.length > 0
      );

      let sectionsProcessed = 0;
      let sheetsUpdated = 0;
      let entriesUpdated = 0;
      let ctBlendedCount = 0;

      for (const combo of combos) {
        const sheets = await loadMarkSheetsForSubjects(
          institute.id,
          exam.id,
          combo.className,
          combo.shift,
          combo.section,
          candidateSubjects
        );
        const nonEmptySheets = sheets.filter((s) => Object.keys(s.entries || {}).length > 0);
        if (nonEmptySheets.length === 0) continue;

        sectionsProcessed += 1;

        const ctSheetsByExamId = new Map<string, Map<string, ExamMarkSheetDoc>>();
        if (activeCtMappings.length > 0) {
          const ctExamIds = Array.from(new Set(activeCtMappings.flatMap((m) => m.classTestExamIds)));
          await Promise.all(
            ctExamIds.map(async (ctId) => {
              const ctDocs = await loadMarkSheetsForSubjects(
                institute.id,
                ctId,
                combo.className,
                combo.shift,
                combo.section,
                candidateSubjects
              );
              const bySub = new Map<string, ExamMarkSheetDoc>();
              for (const d of ctDocs) bySub.set(d.subjectId, d);
              ctSheetsByExamId.set(ctId, bySub);
            })
          );
        }

        for (const sheet of nonEmptySheets) {
          const mCfg = markCfgBySubjectId.get(sheet.subjectId);
          const sCfg = subCfgBySubjectId.get(sheet.subjectId);
          const effectiveFull = mCfg?.fullMarks || sCfg?.fullMarks || sheet.fullMarks;
          const effectivePass = mCfg?.passMarks || sCfg?.passMarks || sheet.passMarks;
          const writtenMax = mCfg?.writtenMax ?? sheet.writtenMax;
          const mcqMax = mCfg?.mcqMax ?? sheet.mcqMax;
          const practicalMax = mCfg?.practicalMax ?? sheet.practicalMax;
          const passMode = mCfg?.passMode || examCfg?.passMode || exam.passMode;

          const nextEntries: Record<string, ExamStudentMarkEntry> = {};
          for (const [studentId, entry] of Object.entries(sheet.entries || {})) {
            let ctScore: number | undefined = entry.ctMark;
            if (activeCtMappings.length > 0 && !entry.absent) {
              const mapping = activeCtMappings[0];
              const ratios: number[] = [];
              for (const ctExamId of mapping.classTestExamIds) {
                const ctSheet = ctSheetsByExamId.get(ctExamId)?.get(sheet.subjectId);
                const ctEntry = ctSheet?.entries?.[studentId];
                if (ctSheet && ctEntry && !ctEntry.absent && ctSheet.fullMarks > 0) {
                  ratios.push(ctEntry.total / ctSheet.fullMarks);
                }
              }
              if (ratios.length > 0) {
                const ctCap =
                  mCfg?.ctMax && mCfg.ctMax > 0
                    ? mCfg.ctMax
                    : Number(((effectiveFull * (mapping.weightPct || 20)) / 100).toFixed(2));
                const combinedRatio =
                  mapping.countMode === 'best'
                    ? Math.max(...ratios)
                    : mapping.countMode === 'average'
                      ? ratios.reduce((a, b) => a + b, 0) / ratios.length
                      : Math.min(1, ratios.reduce((a, b) => a + b, 0));
                ctScore = Number((combinedRatio * ctCap).toFixed(2));
                ctBlendedCount += 1;
              }
            }

            nextEntries[studentId] = computeMarkEntry(
              {
                written: entry.written,
                mcq: entry.mcq,
                practical: entry.practical,
                ctMark: ctScore,
                ctMax: mCfg?.ctMax,
                absent: entry.absent,
                fullMarks: effectiveFull,
                passMarks: effectivePass,
                writtenMax,
                mcqMax,
                practicalMax,
                writtenPass: mCfg?.writtenPass,
                mcqPass: mCfg?.mcqPass,
                practicalPass: mCfg?.practicalPass,
                passMode,
                roundingMode,
              },
              examSetup.gradeRules
            );
            entriesUpdated += 1;
          }

          await saveExamMarkSheet(institute.id, currentUid, {
            markSheetId: sheet.markSheetId,
            instituteId: institute.id,
            examId: sheet.examId,
            academicYear: sheet.academicYear,
            department: sheet.department,
            className: sheet.className,
            shift: sheet.shift,
            section: sheet.section,
            subjectId: sheet.subjectId,
            subjectCode: sheet.subjectCode,
            subjectName: sheet.subjectName,
            subjectType: sCfg?.subjectType || sheet.subjectType,
            fullMarks: effectiveFull,
            passMarks: effectivePass,
            writtenMax,
            mcqMax,
            practicalMax,
            entries: nextEntries,
          });
          sheetsUpdated += 1;
        }
      }

      if (sheetsUpdated === 0) {
        setSummary(null);
        setFeedback({
          type: 'error',
          text: `No saved mark sheets found for ${className} (${formatExamLabel(exam.title)}).`,
        });
        return;
      }

      setSummary({
        examTitle: formatExamLabel(exam.title),
        className,
        sectionsProcessed,
        sheetsUpdated,
        entriesUpdated,
        ctBlendedCount,
      });
      setFeedback({
        type: 'success',
        text: `Processed ${entriesUpdated} mark entries across ${sheetsUpdated} subject sheet(s) in ${sectionsProcessed} section(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to process marks.',
      });
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      <FloatingSectionCard badge="Mark process">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[14px]">
          <TealSelect
            label="Academic Year"
            value={academicYear}
            placeholder="Select academic year"
            options={yearOptions}
            onChange={(val) => {
              setAcademicYear(val);
              setSummary(null);
            }}
          />
          <TealSelect
            label="Department"
            value={department}
            placeholder="Select department"
            options={deptOptions}
            onChange={(val) => {
              setDepartment(val);
              setClassName('');
              setSummary(null);
            }}
          />
          <TealSelect
            label="Class"
            value={className}
            placeholder="Select class"
            options={classOptions}
            onChange={(val) => {
              setClassName(val);
              setSummary(null);
            }}
          />
          <TealSelect
            label="Exam"
            value={examId}
            placeholder="Select exam"
            options={examOptions}
            onChange={(val) => {
              setExamId(val);
              setSummary(null);
            }}
          />
        </div>
      </FloatingSectionCard>

      <ProcessActionCard
        label="Process marks"
        loading={processing}
        disabled={!canEdit}
        onClick={handleProcessMarks}
      />

      {summary && (
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-4 mt-3">
          <div className="text-[13.5px] font-semibold text-[#075a54] mb-3">
            Processed summary — {summary.className} ({summary.examTitle})
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-[8px] border border-[#b9ddd5] bg-[#eef8f5] px-3 py-2.5">
              <div className="text-[11.5px] text-[#075a54]">Sections</div>
              <div className="text-[18px] font-bold text-[#12343a] tabular-nums">
                {summary.sectionsProcessed}
              </div>
            </div>
            <div className="rounded-[8px] border border-[#b9ddd5] bg-[#eef8f5] px-3 py-2.5">
              <div className="text-[11.5px] text-[#075a54]">Mark Sheets</div>
              <div className="text-[18px] font-bold text-[#12343a] tabular-nums">
                {summary.sheetsUpdated}
              </div>
            </div>
            <div className="rounded-[8px] border border-[#b9ddd5] bg-[#eef8f5] px-3 py-2.5">
              <div className="text-[11.5px] text-[#075a54]">Entries Updated</div>
              <div className="text-[18px] font-bold text-[#12343a] tabular-nums">
                {summary.entriesUpdated}
              </div>
            </div>
            <div className="rounded-[8px] border border-[#b9ddd5] bg-[#eef8f5] px-3 py-2.5">
              <div className="text-[11.5px] text-[#075a54]">CT Blended</div>
              <div className="text-[18px] font-bold text-[#12343a] tabular-nums">
                {summary.ctBlendedCount}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* =====================================================================
   2. RESULT PROCESS (sem-result-process)
   Exact match to Institute_Portal____19550d20.html
   ===================================================================== */
export const SemResultProcessPage: React.FC<SemProcessPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  examSetup,
  students,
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

  const combos = useMemo(
    () => buildSectionCombos(mappingsConfig, students, department, academicYear),
    [mappingsConfig, students, department, academicYear]
  );
  const comboOptions = useMemo(
    () => combos.map((c) => ({ value: c.value, label: c.label })),
    [combos]
  );
  const [sectionKey, setSectionKey] = useState(combos[0]?.value || '');

  const examOptions = useMemo(() => {
    return buildSemesterExams(examSetup.exams || [], academicYear, department).map((e) => ({
      value: e.id,
      label: formatExamLabel(e.title),
    }));
  }, [examSetup.exams, academicYear, department]);
  const [examId, setExamId] = useState(examOptions[0]?.value || '');

  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [resultDoc, setResultDoc] = useState<ExamResultDoc | null>(null);

  const handleProcessResult = async () => {
    if (!canEdit) {
      setFeedback({ type: 'error', text: 'You do not have permission to process results.' });
      return;
    }
    if (!academicYear || !department || !sectionKey || !examId) {
      setFeedback({
        type: 'error',
        text: 'Please select Academic Year, Department, Class-Shift-Section, and Semester exam.',
      });
      return;
    }

    const combo = combos.find((c) => c.value === sectionKey);
    const exam = (examSetup.exams || []).find((e) => e.id === examId);
    if (!combo || !exam) {
      setFeedback({ type: 'error', text: 'Selected class-section or exam could not be found.' });
      return;
    }

    setProcessing(true);
    setFeedback(null);

    try {
      const targetStudents = students.filter(
        (s) =>
          s.status === 'active' &&
          (!s.academicYear || s.academicYear === academicYear) &&
          (!s.department || s.department === department) &&
          s.className === combo.className &&
          (s.shift || 'Day') === combo.shift &&
          (s.section || 'A') === combo.section
      );

      if (targetStudents.length === 0) {
        setFeedback({
          type: 'error',
          text: `No active students found in ${combo.label}.`,
        });
        return;
      }

      const saved = await processAndSaveExamResult({
        instituteId: institute.id,
        uid: currentUid,
        exam,
        className: combo.className,
        shift: combo.shift,
        section: combo.section,
        gradingScale: examSetup.gradingScale,
        gradeRules: examSetup.gradeRules,
        students: targetStudents,
        subjects: subjectsConfig.items || [],
        examSetup,
        subjectsConfig,
      });

      setResultDoc(saved);
      setFeedback({
        type: 'success',
        text: `Result processed for ${combo.label} — ${saved.summary.passedCount}/${saved.summary.totalAppeared} passed (${saved.summary.passRate}%).`,
      });
    } catch (err) {
      setResultDoc(null);
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to process result.',
      });
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      <FloatingSectionCard badge="Process result">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[14px]">
          <TealSelect
            label="Academic Year"
            value={academicYear}
            placeholder="Select academic year"
            options={yearOptions}
            onChange={(val) => {
              setAcademicYear(val);
              setResultDoc(null);
            }}
          />
          <TealSelect
            label="Department"
            value={department}
            placeholder="Select department"
            options={deptOptions}
            onChange={(val) => {
              setDepartment(val);
              setSectionKey('');
              setResultDoc(null);
            }}
          />
          <TealSelect
            label="Class-Shift-Section"
            value={sectionKey}
            placeholder="Select class-shift-section"
            options={comboOptions}
            onChange={(val) => {
              setSectionKey(val);
              setResultDoc(null);
            }}
          />
          <TealSelect
            label="Semester exam"
            value={examId}
            placeholder="Select exam"
            options={examOptions}
            onChange={(val) => {
              setExamId(val);
              setResultDoc(null);
            }}
          />
        </div>
      </FloatingSectionCard>

      <ProcessActionCard
        label="Process result"
        loading={processing}
        disabled={!canEdit}
        onClick={handleProcessResult}
      />

      {resultDoc && (
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-4 mt-3">
          <div className="text-[13.5px] font-semibold text-[#075a54] mb-3">
            Result summary — {resultDoc.className} - {resultDoc.shift} - {resultDoc.section} (
            {formatExamLabel(resultDoc.examTitle)})
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-[8px] border border-[#b9ddd5] bg-[#eef8f5] px-3 py-2.5">
              <div className="text-[11.5px] text-[#075a54]">Total Appeared</div>
              <div className="text-[18px] font-bold text-[#12343a] tabular-nums">
                {resultDoc.summary.totalAppeared}
              </div>
            </div>
            <div className="rounded-[8px] border border-emerald-200 bg-emerald-50 px-3 py-2.5">
              <div className="text-[11.5px] text-emerald-700">Passed</div>
              <div className="text-[18px] font-bold text-emerald-800 tabular-nums">
                {resultDoc.summary.passedCount}
              </div>
            </div>
            <div className="rounded-[8px] border border-rose-200 bg-rose-50 px-3 py-2.5">
              <div className="text-[11.5px] text-rose-700">Failed</div>
              <div className="text-[18px] font-bold text-rose-800 tabular-nums">
                {resultDoc.summary.failedCount}
              </div>
            </div>
            <div className="rounded-[8px] border border-[#b9ddd5] bg-[#eef8f5] px-3 py-2.5">
              <div className="text-[11.5px] text-[#075a54]">Pass Rate</div>
              <div className="text-[18px] font-bold text-[#12343a] tabular-nums">
                {resultDoc.summary.passRate}%
              </div>
            </div>
            <div className="rounded-[8px] border border-[#b9ddd5] bg-[#eef8f5] px-3 py-2.5">
              <div className="text-[11.5px] text-[#075a54]">Highest Total</div>
              <div className="text-[18px] font-bold text-[#12343a] tabular-nums">
                {resultDoc.summary.highestTotal}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* =====================================================================
   3. MERIT PROCESS (sem-merit-process)
   Exact match to Institute_Portal_2__3ec5a7d1.html
   Tabs: "Process merit" | "Set merit manually" (lime #84cc16 underline)
   ===================================================================== */
interface ManualMeritRow {
  resultId: string;
  shift: string;
  section: string;
  sectionLabel: string;
  studentId: string;
  studentCode: string;
  roll: string;
  name: string;
  group: string;
  gpa: number;
  totalObtained: number;
  totalFull: number;
  letterGrade: string;
  passed: boolean;
  meritInput: string;
  originalMerit: number;
}

export const SemMeritProcessPage: React.FC<SemProcessPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  examSetup,
  students,
}) => {
  const [activeTab, setActiveTab] = useState<'process' | 'manual'>('process');

  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );

  const defaultYear = masterConfig.activeYear || yearOptions[0]?.value || '';
  const defaultDept = deptOptions[0]?.value || 'School';

  // Tab 1: Process merit state
  const [pYear, setPYear] = useState(defaultYear);
  const [pDept, setPDept] = useState(defaultDept);
  const pClassOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, pDept),
    [masterConfig, mappingsConfig, pDept]
  );
  const [pClass, setPClass] = useState(pClassOptions[0]?.value || '');
  const pExamOptions = useMemo(() => {
    return buildSemesterExams(examSetup.exams || [], pYear, pDept).map((e) => ({
      value: e.id,
      label: formatExamLabel(e.title),
    }));
  }, [examSetup.exams, pYear, pDept]);
  const [pExamId, setPExamId] = useState(pExamOptions[0]?.value || '');
  const [pLoading, setPLoading] = useState(false);
  const [pSummary, setPSummary] = useState<{
    examTitle: string;
    className: string;
    scopeLabel: string;
    sectionsUpdated: number;
    totalStudents: number;
    rankedStudents: number;
    highestTotal: number;
  } | null>(null);

  // Tab 2: Set merit manually state (mirrors HTML default: year set, others blank)
  const [mYear, setMYear] = useState(defaultYear);
  const [mDept, setMDept] = useState('');
  const mClassOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, mDept),
    [masterConfig, mappingsConfig, mDept]
  );
  const [mClass, setMClass] = useState('');
  const mExamOptions = useMemo(() => {
    return buildSemesterExams(examSetup.exams || [], mYear, mDept).map((e) => ({
      value: e.id,
      label: formatExamLabel(e.title),
    }));
  }, [examSetup.exams, mYear, mDept]);
  const [mExamId, setMExamId] = useState('');

  const [mSearching, setMSearching] = useState(false);
  const [mSaving, setMSaving] = useState(false);
  const [mSearched, setMSearched] = useState(false);
  const [mDocs, setMDocs] = useState<ExamResultDoc[]>([]);
  const [mRows, setMRows] = useState<ManualMeritRow[]>([]);
  const [mFilterText, setMFilterText] = useState('');
  const [mFilterSection, setMFilterSection] = useState('');
  const [mPage, setMPage] = useState(1);
  const [mRowsPerPage, setMRowsPerPage] = useState(15);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleProcessMerit = async () => {
    if (!canEdit) {
      setFeedback({ type: 'error', text: 'You do not have permission to process merit.' });
      return;
    }
    if (!pYear || !pDept || !pClass || !pExamId) {
      setFeedback({
        type: 'error',
        text: 'Please select Academic Year, Department, Class, and Semester exam.',
      });
      return;
    }

    const exam = (examSetup.exams || []).find((e) => e.id === pExamId);
    if (!exam) {
      setFeedback({ type: 'error', text: 'Selected exam could not be found.' });
      return;
    }

    setPLoading(true);
    setFeedback(null);

    try {
      const combos = buildSectionCombos(mappingsConfig, students, pDept, pYear, pClass);
      const loadedResults = (
        await Promise.all(
          combos.map((c) => {
            const rid = makeResultId(exam.id, c.className, c.shift, c.section);
            return getExamResult(institute.id, rid);
          })
        )
      ).filter((d): d is ExamResultDoc => d !== null && Array.isArray(d.rows) && d.rows.length > 0);

      if (loadedResults.length === 0) {
        setPSummary(null);
        setFeedback({
          type: 'error',
          text: `No processed results found for ${pClass} (${formatExamLabel(exam.title)}). Please run Result Process first.`,
        });
        return;
      }

      const setting = findSemExamSetting(examSetup, pYear, pDept, pClass, exam.id);
      const scopeRaw = (setting?.meritPosition1 || 'Class Wise').toLowerCase();
      const typeRaw = (setting?.meritProcessType || '').toLowerCase();
      const preferTotalFirst = typeRaw.includes('total mark');
      const scope: 'class' | 'section' | 'group' = scopeRaw.includes('section')
        ? 'section'
        : scopeRaw.includes('group')
          ? 'group'
          : 'class';

      type FlatItem = {
        resultId: string;
        sectionKey: string;
        row: ExamStudentTabulationRow;
      };
      const allPassed: FlatItem[] = [];
      let totalStudents = 0;
      let highestTotal = 0;

      for (const docItem of loadedResults) {
        for (const r of docItem.rows) {
          totalStudents += 1;
          if (r.totalObtained > highestTotal) highestTotal = r.totalObtained;
          if (r.passed) {
            allPassed.push({
              resultId: docItem.resultId,
              sectionKey: `${docItem.shift}${SEP}${docItem.section}`,
              row: r,
            });
          }
        }
      }

      const compareStudents = (a: FlatItem, b: FlatItem) => {
        if (preferTotalFirst) {
          if (b.row.totalObtained !== a.row.totalObtained)
            return b.row.totalObtained - a.row.totalObtained;
          if (b.row.gpa !== a.row.gpa) return b.row.gpa - a.row.gpa;
        } else {
          if (b.row.gpa !== a.row.gpa) return b.row.gpa - a.row.gpa;
          if (b.row.totalObtained !== a.row.totalObtained)
            return b.row.totalObtained - a.row.totalObtained;
        }
        return (Number(a.row.roll) || 999999) - (Number(b.row.roll) || 999999);
      };

      const rankMap = new Map<string, number>();
      const buckets = new Map<string, FlatItem[]>();
      for (const item of allPassed) {
        const bKey =
          scope === 'section'
            ? item.sectionKey
            : scope === 'group'
              ? item.row.group || 'General'
              : '__class__';
        const arr = buckets.get(bKey) || [];
        arr.push(item);
        buckets.set(bKey, arr);
      }

      buckets.forEach((items) => {
        items.sort(compareStudents);
        items.forEach((item, idx) => {
          rankMap.set(`${item.resultId}${SEP}${item.row.studentId}`, idx + 1);
        });
      });

      await Promise.all(
        loadedResults.map((docItem) => {
          const nextRows = docItem.rows.map((r) => ({
            ...r,
            meritPosition: r.passed
              ? rankMap.get(`${docItem.resultId}${SEP}${r.studentId}`) || 0
              : 0,
          }));
          return updateExamResultMeritPositions(institute.id, currentUid, docItem.resultId, nextRows);
        })
      );

      const scopeLabel =
        scope === 'section' ? 'Section Wise' : scope === 'group' ? 'Group Wise' : 'Class Wise';

      setPSummary({
        examTitle: formatExamLabel(exam.title),
        className: pClass,
        scopeLabel,
        sectionsUpdated: loadedResults.length,
        totalStudents,
        rankedStudents: allPassed.length,
        highestTotal,
      });

      setFeedback({
        type: 'success',
        text: `Merit positions updated (${scopeLabel}) for ${allPassed.length} passed students across ${loadedResults.length} section(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to process merit positions.',
      });
    } finally {
      setPLoading(false);
    }
  };

  const canSearchManual = Boolean(mYear && mDept && mClass && mExamId);

  const handleManualSearch = async () => {
    if (!canSearchManual) return;
    const exam = (examSetup.exams || []).find((e) => e.id === mExamId);
    if (!exam) return;

    setMSearching(true);
    setFeedback(null);
    setMSearched(true);
    setMPage(1);

    try {
      const combos = buildSectionCombos(mappingsConfig, students, mDept, mYear, mClass);
      const loadedResults = (
        await Promise.all(
          combos.map((c) => {
            const rid = makeResultId(exam.id, c.className, c.shift, c.section);
            return getExamResult(institute.id, rid);
          })
        )
      ).filter((d): d is ExamResultDoc => d !== null && Array.isArray(d.rows) && d.rows.length > 0);

      setMDocs(loadedResults);

      const flatRows: ManualMeritRow[] = [];
      for (const docItem of loadedResults) {
        const secLabel = `${docItem.shift} - ${docItem.section}`;
        for (const r of docItem.rows) {
          flatRows.push({
            resultId: docItem.resultId,
            shift: docItem.shift,
            section: docItem.section,
            sectionLabel: secLabel,
            studentId: r.studentId,
            studentCode: r.studentCode,
            roll: r.roll,
            name: r.name,
            group: r.group,
            gpa: r.gpa,
            totalObtained: r.totalObtained,
            totalFull: r.totalFull,
            letterGrade: r.letterGrade,
            passed: r.passed,
            meritInput: r.meritPosition > 0 ? String(r.meritPosition) : '',
            originalMerit: r.meritPosition || 0,
          });
        }
      }

      flatRows.sort((a, b) => {
        const am = a.originalMerit > 0 ? a.originalMerit : 999999;
        const bm = b.originalMerit > 0 ? b.originalMerit : 999999;
        if (am !== bm) return am - bm;
        if (b.gpa !== a.gpa) return b.gpa - a.gpa;
        if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
        return (Number(a.roll) || 999999) - (Number(b.roll) || 999999);
      });

      setMRows(flatRows);
      setMFilterSection('');
      setMFilterText('');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load merit records.',
      });
    } finally {
      setMSearching(false);
    }
  };

  const manualSectionOptions = useMemo<TealSelectOption[]>(() => {
    const uniq = new Set<string>();
    for (const r of mRows) uniq.add(r.sectionLabel);
    return Array.from(uniq)
      .sort()
      .map((s) => ({ value: s, label: s }));
  }, [mRows]);

  const filteredManualRows = useMemo(() => {
    const q = mFilterText.trim().toLowerCase();
    return mRows.filter((r) => {
      if (mFilterSection && r.sectionLabel !== mFilterSection) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.roll.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.sectionLabel.toLowerCase().includes(q)
      );
    });
  }, [mRows, mFilterSection, mFilterText]);

  const totalPages = Math.max(1, Math.ceil(filteredManualRows.length / mRowsPerPage));
  const safePage = Math.min(mPage, totalPages);
  const pagedManualRows = useMemo(
    () => filteredManualRows.slice((safePage - 1) * mRowsPerPage, safePage * mRowsPerPage),
    [filteredManualRows, safePage, mRowsPerPage]
  );

  const handleMeritInputChange = (resultId: string, studentId: string, value: string) => {
    const digitsOnly = value.replace(/[^0-9]/g, '');
    setMRows((prev) =>
      prev.map((row) =>
        row.resultId === resultId && row.studentId === studentId
          ? { ...row, meritInput: digitsOnly }
          : row
      )
    );
  };

  const handleSaveManualMerit = async () => {
    if (!canEdit) {
      setFeedback({ type: 'error', text: 'You do not have permission to update merit positions.' });
      return;
    }
    if (mDocs.length === 0) return;

    setMSaving(true);
    setFeedback(null);

    try {
      const updatedMap = new Map<string, number>();
      for (const r of mRows) {
        const parsed = r.meritInput.trim() === '' ? 0 : Math.max(0, parseInt(r.meritInput, 10) || 0);
        updatedMap.set(`${r.resultId}${SEP}${r.studentId}`, parsed);
      }

      let docsSaved = 0;
      await Promise.all(
        mDocs.map(async (docItem) => {
          const nextRows = docItem.rows.map((row) => ({
            ...row,
            meritPosition: updatedMap.get(`${docItem.resultId}${SEP}${row.studentId}`) ?? row.meritPosition,
          }));
          await updateExamResultMeritPositions(
            institute.id,
            currentUid,
            docItem.resultId,
            nextRows
          );
          docsSaved += 1;
        })
      );

      setMRows((prev) =>
        prev.map((r) => ({
          ...r,
          originalMerit: r.meritInput.trim() === '' ? 0 : Math.max(0, parseInt(r.meritInput, 10) || 0),
        }))
      );

      setFeedback({
        type: 'success',
        text: `Manual merit positions saved across ${docsSaved} section(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save manual merit positions.',
      });
    } finally {
      setMSaving(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Top underline tab bar matching lime rgb(132, 204, 22) verbatim */}
      <div className="flex flex-row border-b border-[#b9ddd5] mb-2">
        <button
          type="button"
          onClick={() => {
            setActiveTab('process');
            setFeedback(null);
          }}
          className={`h-[45px] px-4 -mb-px text-[14px] border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'process'
              ? 'border-[#84cc16] font-bold text-[#12343a]'
              : 'border-transparent font-medium text-[#12343a]/80 hover:text-[#12343a]'
          }`}
        >
          Process merit
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('manual');
            setFeedback(null);
          }}
          className={`h-[45px] px-4 -mb-px text-[14px] border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'manual'
              ? 'border-[#84cc16] font-bold text-[#12343a]'
              : 'border-transparent font-medium text-[#12343a]/80 hover:text-[#12343a]'
          }`}
        >
          Set merit manually
        </button>
      </div>

      {activeTab === 'process' ? (
        <>
          <FloatingSectionCard badge="Process merit">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[14px]">
              <TealSelect
                label="Academic Year"
                required
                value={pYear}
                placeholder="Select academic year"
                options={yearOptions}
                onChange={(val) => {
                  setPYear(val);
                  setPSummary(null);
                }}
              />
              <TealSelect
                label="Department"
                required
                value={pDept}
                placeholder="Select department"
                options={deptOptions}
                onChange={(val) => {
                  setPDept(val);
                  setPClass('');
                  setPSummary(null);
                }}
              />
              <TealSelect
                label="Class"
                required
                value={pClass}
                placeholder="Select class"
                options={pClassOptions}
                onChange={(val) => {
                  setPClass(val);
                  setPSummary(null);
                }}
              />
              <TealSelect
                label="Semester exam"
                required
                value={pExamId}
                placeholder="Select exam"
                options={pExamOptions}
                onChange={(val) => {
                  setPExamId(val);
                  setPSummary(null);
                }}
              />
            </div>
          </FloatingSectionCard>

          <ProcessActionCard
            label="Process merit"
            loading={pLoading}
            disabled={!canEdit || !pYear || !pDept || !pClass || !pExamId}
            onClick={handleProcessMerit}
          />

          {pSummary && (
            <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-4 mt-3">
              <div className="text-[13.5px] font-semibold text-[#075a54] mb-3">
                Merit summary — {pSummary.className} ({pSummary.examTitle}) · {pSummary.scopeLabel}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-[8px] border border-[#b9ddd5] bg-[#eef8f5] px-3 py-2.5">
                  <div className="text-[11.5px] text-[#075a54]">Sections Updated</div>
                  <div className="text-[18px] font-bold text-[#12343a] tabular-nums">
                    {pSummary.sectionsUpdated}
                  </div>
                </div>
                <div className="rounded-[8px] border border-[#b9ddd5] bg-[#eef8f5] px-3 py-2.5">
                  <div className="text-[11.5px] text-[#075a54]">Total Students</div>
                  <div className="text-[18px] font-bold text-[#12343a] tabular-nums">
                    {pSummary.totalStudents}
                  </div>
                </div>
                <div className="rounded-[8px] border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                  <div className="text-[11.5px] text-emerald-700">Ranked (Passed)</div>
                  <div className="text-[18px] font-bold text-emerald-800 tabular-nums">
                    {pSummary.rankedStudents}
                  </div>
                </div>
                <div className="rounded-[8px] border border-[#b9ddd5] bg-[#eef8f5] px-3 py-2.5">
                  <div className="text-[11.5px] text-[#075a54]">Highest Marks</div>
                  <div className="text-[18px] font-bold text-[#12343a] tabular-nums">
                    {pSummary.highestTotal}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <FloatingSectionCard badge="Set merit manually">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[14px]">
              <TealSelect
                label="Academic Year"
                required
                value={mYear}
                placeholder="Select academic year"
                options={yearOptions}
                onChange={(val) => {
                  setMYear(val);
                  setMSearched(false);
                  setMRows([]);
                }}
              />
              <TealSelect
                label="Department"
                required
                value={mDept}
                placeholder="Select department"
                options={deptOptions}
                onChange={(val) => {
                  setMDept(val);
                  setMClass('');
                  setMSearched(false);
                  setMRows([]);
                }}
              />
              <TealSelect
                label="Class"
                required
                value={mClass}
                placeholder="Select class"
                options={mClassOptions}
                onChange={(val) => {
                  setMClass(val);
                  setMSearched(false);
                  setMRows([]);
                }}
              />
              <TealSelect
                label="Semester exam"
                required
                value={mExamId}
                placeholder="Select exam"
                options={mExamOptions}
                onChange={(val) => {
                  setMExamId(val);
                  setMSearched(false);
                  setMRows([]);
                }}
              />
            </div>

            <button
              type="button"
              disabled={!canSearchManual || mSearching}
              onClick={handleManualSearch}
              className="mt-[14px] w-full min-h-[43px] rounded-[8px] px-4 flex items-center justify-center gap-2 text-white text-[14px] leading-[18.2px] font-medium transition-opacity cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed hover:opacity-95 active:opacity-90"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              {mSearching ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <SearchGlassIcon />
              )}
              <span>{mSearching ? 'Searching...' : 'Search'}</span>
            </button>
          </FloatingSectionCard>

          {mSearched && (
            <div className="bg-white border border-[#b9ddd5] rounded-[12px] overflow-hidden mt-3">
              {mRows.length === 0 ? (
                <TealEmptyBox title="No data found" subtitle="There are no records to display." />
              ) : (
                <>
                  <div className="p-3 border-b border-[#b9ddd5] bg-[#f7fcfa] grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div className="sm:col-span-2">
                      <label className="block text-[12px] font-medium text-[#075a54] mb-1">
                        Search student
                      </label>
                      <div className="relative">
                        <Search className="w-4 h-4 text-[#86aaa6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={mFilterText}
                          onChange={(e) => {
                            setMFilterText(e.target.value);
                            setMPage(1);
                          }}
                          placeholder="Search by name, roll, or student ID..."
                          className="w-full h-[45px] rounded-[8px] border border-[#b9ddd5] bg-white pl-9 pr-3 text-[13.5px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#5dcbbb]"
                        />
                      </div>
                    </div>
                    <TealSelect
                      label="Shift - Section"
                      value={mFilterSection}
                      placeholder="All sections"
                      options={manualSectionOptions}
                      onChange={(val) => {
                        setMFilterSection(val);
                        setMPage(1);
                      }}
                    />
                  </div>

                  {filteredManualRows.length === 0 ? (
                    <TealEmptyBox title="No data found" subtitle="There are no records to display." />
                  ) : (
                    <>
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left min-w-[760px]">
                          <thead>
                            <tr className="bg-[#075a54] text-white text-[12.5px] font-semibold">
                              <th className="px-3 py-3 border-r border-white/15 w-[70px]">Roll</th>
                              <th className="px-3 py-3 border-r border-white/15 w-[125px]">Student ID</th>
                              <th className="px-3 py-3 border-r border-white/15">Student Name</th>
                              <th className="px-3 py-3 border-r border-white/15 w-[130px]">Shift - Section</th>
                              <th className="px-3 py-3 border-r border-white/15 w-[100px]">Group</th>
                              <th className="px-3 py-3 border-r border-white/15 text-right w-[105px]">Total Marks</th>
                              <th className="px-3 py-3 border-r border-white/15 text-center w-[75px]">GPA</th>
                              <th className="px-3 py-3 border-r border-white/15 text-center w-[85px]">Status</th>
                              <th className="px-3 py-3 text-center w-[135px]">Merit Position</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pagedManualRows.map((row) => (
                              <tr
                                key={`${row.resultId}-${row.studentId}`}
                                className="border-b border-[#e5f3ef] hover:bg-[#f4fbf9] text-[13px] text-[#12343a]"
                              >
                                <td className="px-3 py-2.5 border-r border-[#e5f3ef] tabular-nums font-medium">
                                  {row.roll}
                                </td>
                                <td className="px-3 py-2.5 border-r border-[#e5f3ef] tabular-nums">
                                  {row.studentCode}
                                </td>
                                <td className="px-3 py-2.5 border-r border-[#e5f3ef] font-medium">
                                  {row.name}
                                </td>
                                <td className="px-3 py-2.5 border-r border-[#e5f3ef]">
                                  {row.sectionLabel}
                                </td>
                                <td className="px-3 py-2.5 border-r border-[#e5f3ef]">
                                  {row.group || '-'}
                                </td>
                                <td className="px-3 py-2.5 border-r border-[#e5f3ef] text-right tabular-nums">
                                  {row.totalObtained} / {row.totalFull}
                                </td>
                                <td className="px-3 py-2.5 border-r border-[#e5f3ef] text-center tabular-nums font-semibold">
                                  {row.gpa.toFixed(2)}
                                </td>
                                <td className="px-3 py-2.5 border-r border-[#e5f3ef] text-center">
                                  <span
                                    className={`inline-block rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${
                                      row.passed
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-rose-100 text-rose-700'
                                    }`}
                                  >
                                    {row.passed ? `Pass (${row.letterGrade})` : 'Fail'}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-center">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    disabled={!canEdit}
                                    value={row.meritInput}
                                    onChange={(e) =>
                                      handleMeritInputChange(row.resultId, row.studentId, e.target.value)
                                    }
                                    placeholder="-"
                                    className="w-[90px] h-[36px] mx-auto block rounded-[6px] border border-[#b9ddd5] bg-white px-2 text-center text-[13.5px] font-semibold text-[#12343a] outline-none focus:border-[#0f8f7f] focus:ring-2 focus:ring-[#5dcbbb]/20 tabular-nums disabled:opacity-60"
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <TealPagination
                        totalCount={filteredManualRows.length}
                        rowsPerPage={mRowsPerPage}
                        currentPage={safePage}
                        onRowsPerPageChange={(next) => {
                          setMRowsPerPage(next);
                          setMPage(1);
                        }}
                        onPageChange={setMPage}
                      />

                      <div className="p-[10px] border-t border-[#b9ddd5] bg-white">
                        <button
                          type="button"
                          disabled={!canEdit || mSaving}
                          onClick={handleSaveManualMerit}
                          className="w-full min-h-[43px] rounded-[8px] px-4 flex items-center justify-center gap-2 text-white text-[14px] leading-[18.2px] font-medium transition-opacity cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed hover:opacity-95 active:opacity-90"
                          style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
                        >
                          {mSaving ? (
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          ) : (
                            <DoubleCheckIcon />
                          )}
                          <span>{mSaving ? 'Saving...' : 'Save merit positions'}</span>
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
