import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  ClipboardEdit,
  FileSpreadsheet,
  Layers,
  Save,
  Sparkles,
} from 'lucide-react';
import {
  computeMarkEntry,
  getExamMarkSheet,
  loadMarkSheetsForSubjects,
  makeMarkSheetId,
  processAndSaveExamResult,
  saveExamMarkSheet,
} from '../services/examService';
import { useLanguage } from '../lib/i18n';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamResultDoc,
  ExamSetupPayload,
  ExamStudentMarkEntry,
  Institute,
  StudentRecord,
  SubjectsPayload,
} from '../types/portal';

interface ExamMarksManagerProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  subjectsConfig: SubjectsPayload;
  examSetup: ExamSetupPayload;
  students: StudentRecord[];
  onGoSetup: () => void;
  onGoReports: () => void;
  onGoEnroll: () => void;
  examTypeFilter?: 'Class Test' | 'semester' | 'all';
}

interface DraftMarkRow {
  written: string;
  mcq: string;
  practical: string;
  absent: boolean;
}

export const ExamMarksManager: React.FC<ExamMarksManagerProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  examSetup,
  students,
  onGoSetup,
  onGoReports,
  onGoEnroll,
  examTypeFilter = 'all',
}) => {
  const { tx } = useLanguage();
  const examOptions = useMemo(() => {
    const activeExams = examSetup.exams.filter((e) => e.active);
    const pool = activeExams.length > 0 ? activeExams : examSetup.exams;
    if (examTypeFilter === 'Class Test') {
      const filtered = pool.filter((e) => e.examType === 'Class Test');
      return filtered.length > 0 ? filtered : pool;
    }
    if (examTypeFilter === 'semester') {
      const filtered = pool.filter((e) => e.examType !== 'Class Test');
      return filtered.length > 0 ? filtered : pool;
    }
    return pool;
  }, [examSetup.exams, examTypeFilter]);

  const [selectedExamId, setSelectedExamId] = useState<string>(examOptions[0]?.id || '');

  useEffect(() => {
    if (examOptions.length > 0 && !examOptions.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(examOptions[0].id);
    }
  }, [examOptions, selectedExamId]);

  const selectedExam = useMemo(
    () => examOptions.find((e) => e.id === selectedExamId) || examOptions[0] || null,
    [examOptions, selectedExamId]
  );

  const [department, setDepartment] = useState<string>(
    selectedExam && selectedExam.department !== 'All'
      ? selectedExam.department
      : masterConfig.departments[0] || 'School'
  );
  const [className, setClassName] = useState<string>(masterConfig.classes[0] || 'Six');
  const [shift, setShift] = useState<string>(masterConfig.shifts[0] || 'Day');
  const [section, setSection] = useState<string>(masterConfig.sections[0] || 'A');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');

  // Sync department when selectedExam switches to a wing-specific exam
  useEffect(() => {
    if (selectedExam && selectedExam.department !== 'All') {
      setDepartment(selectedExam.department);
    }
  }, [selectedExam]);

  const classOptions = useMemo(() => {
    const mapped = (mappingsConfig?.rows || [])
      .filter((r) => r.active && r.department === department)
      .map((r) => r.className);
    const unique = Array.from(new Set(mapped));
    return unique.length > 0 ? unique : masterConfig.classes;
  }, [mappingsConfig, department, masterConfig.classes]);

  useEffect(() => {
    if (classOptions.length > 0 && !classOptions.includes(className)) {
      setClassName(classOptions[0]);
    }
  }, [classOptions, className]);

  const candidateSubjects = useMemo(() => {
    const activeSubs = subjectsConfig.items.filter((s) => s.active);
    const targetYear = selectedExam?.academicYear || masterConfig.activeYear;
    const configuredRows = (subjectsConfig.configurations || [])
      .filter(
        (c) =>
          c.active &&
          c.academicYear === targetYear &&
          c.department === department &&
          c.className === className
      )
      .sort((a, b) => (a.serial || 0) - (b.serial || 0));

    if (configuredRows.length > 0) {
      const subById = new Map(activeSubs.map((s) => [s.id, s]));
      const mapped = configuredRows
        .map((cfg) => {
          const base = subById.get(cfg.subjectId);
          if (!base) return null;
          return {
            ...base,
            subjectType: cfg.subjectType || base.subjectType,
            fullMarks: cfg.fullMarks > 0 ? cfg.fullMarks : base.fullMarks,
            passMarks: cfg.passMarks >= 0 ? cfg.passMarks : base.passMarks,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);
      if (mapped.length > 0) return mapped;
    }

    const deptSubs = activeSubs.filter((s) => s.department === department);
    return deptSubs.length > 0 ? deptSubs : activeSubs;
  }, [
    subjectsConfig.items,
    subjectsConfig.configurations,
    selectedExam,
    masterConfig.activeYear,
    department,
    className,
  ]);

  useEffect(() => {
    if (candidateSubjects.length > 0 && !candidateSubjects.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(candidateSubjects[0].id);
    }
  }, [candidateSubjects, selectedSubjectId]);

  const selectedSubject = useMemo(
    () => candidateSubjects.find((s) => s.id === selectedSubjectId) || candidateSubjects[0] || null,
    [candidateSubjects, selectedSubjectId]
  );

  const examCfg = useMemo(
    () => (selectedExam ? examSetup.examConfigs?.[selectedExam.id] : undefined),
    [examSetup.examConfigs, selectedExam]
  );

  const markCfg = useMemo(
    () =>
      selectedExam && selectedSubject
        ? (examSetup.markConfigs || []).find(
            (m) =>
              m.examId === selectedExam.id &&
              m.className === className &&
              m.subjectId === selectedSubject.id
          )
        : undefined,
    [examSetup.markConfigs, selectedExam, className, selectedSubject]
  );

  const fourthAssignByStudent = useMemo(() => {
    const targetYear = selectedExam?.academicYear || masterConfig.activeYear;
    const map = new Map<string, string>();
    for (const a of subjectsConfig.fourthSubjectAssignments || []) {
      if (a.academicYear === targetYear && a.className === className) {
        map.set(a.studentId, a.subjectId);
      }
    }
    return map;
  }, [subjectsConfig.fourthSubjectAssignments, selectedExam, masterConfig.activeYear, className]);

  const irregularAssignByStudent = useMemo(() => {
    const targetYear = selectedExam?.academicYear || masterConfig.activeYear;
    const map = new Map<string, string[]>();
    for (const a of subjectsConfig.irregularAssignments || []) {
      if (a.academicYear === targetYear && a.className === className) {
        map.set(a.studentId, a.subjectIds);
      }
    }
    return map;
  }, [subjectsConfig.irregularAssignments, selectedExam, masterConfig.activeYear, className]);

  const matchingStudents = useMemo(() => {
    const targetYear = selectedExam?.academicYear || masterConfig.activeYear;
    return students
      .filter(
        (s) =>
          s.status === 'active' &&
          s.academicYear === targetYear &&
          s.department === department &&
          s.className === className &&
          s.shift === shift &&
          s.section === section
      )
      .sort((a, b) => (Number(a.roll) || 999999) - (Number(b.roll) || 999999));
  }, [students, selectedExam, masterConfig.activeYear, department, className, shift, section]);

  const [writtenMax, setWrittenMax] = useState<number>(70);
  const [mcqMax, setMcqMax] = useState<number>(30);
  const [practicalMax, setPracticalMax] = useState<number>(0);
  const [fullMarks, setFullMarks] = useState<number>(100);
  const [passMarks, setPassMarks] = useState<number>(33);

  const [drafts, setDrafts] = useState<Record<string, DraftMarkRow>>({});
  const [savedSubjectIds, setSavedSubjectIds] = useState<Set<string>>(new Set());
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [savingSheet, setSavingSheet] = useState(false);
  const [processingResult, setProcessingResult] = useState(false);
  const [lastProcessedResult, setLastProcessedResult] = useState<ExamResultDoc | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Check which candidate subjects already have saved mark sheets
  useEffect(() => {
    if (!selectedExam || candidateSubjects.length === 0) {
      setSavedSubjectIds(new Set());
      return;
    }
    let cancelled = false;
    loadMarkSheetsForSubjects(
      institute.id,
      selectedExam.id,
      className,
      shift,
      section,
      candidateSubjects
    )
      .then((sheets) => {
        if (cancelled) return;
        const ids = new Set<string>();
        for (const ms of sheets) {
          if (Object.keys(ms.entries || {}).length > 0) {
            ids.add(ms.subjectId);
          }
        }
        setSavedSubjectIds(ids);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [institute.id, selectedExam, className, shift, section, candidateSubjects]);

  // Load selected subject mark sheet
  useEffect(() => {
    if (!selectedExam || !selectedSubject) return;
    let cancelled = false;
    setLoadingSheet(true);
    setFeedback(null);

    const markSheetId = makeMarkSheetId(
      selectedExam.id,
      className,
      shift,
      section,
      selectedSubject.id
    );

    getExamMarkSheet(institute.id, markSheetId)
      .then((sheet) => {
        if (cancelled) return;
        if (sheet) {
          setFullMarks(sheet.fullMarks);
          setPassMarks(sheet.passMarks);
          setWrittenMax(sheet.writtenMax);
          setMcqMax(sheet.mcqMax);
          setPracticalMax(sheet.practicalMax);
        } else if (markCfg) {
          const fm =
            markCfg.fullMarks ||
            markCfg.writtenMax + markCfg.mcqMax + markCfg.practicalMax ||
            selectedSubject.fullMarks ||
            100;
          setFullMarks(Math.max(1, fm));
          setPassMarks(markCfg.passMarks >= 0 ? markCfg.passMarks : selectedSubject.passMarks || 33);
          setWrittenMax(Math.max(0, markCfg.writtenMax));
          setMcqMax(Math.max(0, markCfg.mcqMax));
          setPracticalMax(Math.max(0, markCfg.practicalMax));
        } else {
          const fm = selectedSubject.fullMarks || 100;
          const pm = selectedSubject.passMarks || Math.ceil(fm * 0.33);
          setFullMarks(fm);
          setPassMarks(pm);
          if (selectedSubject.subjectType === 'Practical') {
            setWrittenMax(0);
            setMcqMax(0);
            setPracticalMax(fm);
          } else if (fm === 100) {
            setWrittenMax(70);
            setMcqMax(30);
            setPracticalMax(0);
          } else {
            setWrittenMax(fm);
            setMcqMax(0);
            setPracticalMax(0);
          }
        }

        const nextDrafts: Record<string, DraftMarkRow> = {};
        for (const stu of matchingStudents) {
          const existingEntry = sheet?.entries?.[stu.id];
          nextDrafts[stu.id] = {
            written: existingEntry ? String(existingEntry.written) : '',
            mcq: existingEntry ? String(existingEntry.mcq) : '',
            practical: existingEntry ? String(existingEntry.practical) : '',
            absent: existingEntry ? Boolean(existingEntry.absent) : false,
          };
        }
        setDrafts(nextDrafts);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text:
              err instanceof Error
                ? err.message
                : tx('Failed to load subject mark sheet.', 'বিষয়ের নম্বরপত্র লোড করা যায়নি।'),
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSheet(false);
      });

    return () => {
      cancelled = true;
    };
  }, [institute.id, selectedExam, selectedSubject, markCfg, className, shift, section, matchingStudents, tx]);

  const updateDraft = (studentId: string, patch: Partial<DraftMarkRow>) => {
    setDrafts((prev) => ({
      ...prev,
      [studentId]: {
        written: prev[studentId]?.written || '',
        mcq: prev[studentId]?.mcq || '',
        practical: prev[studentId]?.practical || '',
        absent: prev[studentId]?.absent || false,
        ...patch,
      },
    }));
  };

  const computedRows = useMemo(() => {
    const passMode = markCfg?.passMode || examCfg?.passMode || selectedExam?.passMode || 'total';
    const roundingMode = examCfg?.roundingMode || 'none';
    const map: Record<string, ExamStudentMarkEntry> = {};
    for (const stu of matchingStudents) {
      const row = drafts[stu.id] || { written: '', mcq: '', practical: '', absent: false };
      map[stu.id] = computeMarkEntry(
        {
          written: Number(row.written) || 0,
          mcq: Number(row.mcq) || 0,
          practical: Number(row.practical) || 0,
          absent: row.absent,
          fullMarks: Math.max(1, fullMarks),
          passMarks: Math.max(0, passMarks),
          writtenMax: Math.max(0, writtenMax),
          mcqMax: Math.max(0, mcqMax),
          practicalMax: Math.max(0, practicalMax),
          writtenPass: markCfg?.writtenPass,
          mcqPass: markCfg?.mcqPass,
          practicalPass: markCfg?.practicalPass,
          passMode,
          roundingMode,
        },
        examSetup.gradeRules
      );
    }
    return map;
  }, [
    matchingStudents,
    drafts,
    fullMarks,
    passMarks,
    writtenMax,
    mcqMax,
    practicalMax,
    selectedExam,
    markCfg,
    examCfg,
    examSetup.gradeRules,
  ]);

  const handleSaveMarks = async () => {
    if (!canEdit || !selectedExam || !selectedSubject || matchingStudents.length === 0) return;

    const sumComponents = writtenMax + mcqMax + practicalMax;
    const effectiveFull = sumComponents > 0 ? sumComponents : Math.max(1, fullMarks);

    const entries: Record<string, ExamStudentMarkEntry> = {};
    let enteredCount = 0;
    for (const stu of matchingStudents) {
      const d = drafts[stu.id];
      const hasAnyValue =
        Boolean(d?.absent) ||
        (d?.written !== undefined && d.written.trim() !== '') ||
        (d?.mcq !== undefined && d.mcq.trim() !== '') ||
        (d?.practical !== undefined && d.practical.trim() !== '');
      if (hasAnyValue) {
        entries[stu.id] = computedRows[stu.id];
        enteredCount += 1;
      }
    }

    if (enteredCount === 0) {
      setFeedback({
        type: 'error',
        text: tx(
          'Enter marks or mark absent for at least one student before saving.',
          'সংরক্ষণ করার আগে অন্তত একজন শিক্ষার্থীর নম্বর দিন অথবা অনুপস্থিত চিহ্নিত করুন।'
        ),
      });
      return;
    }

    setSavingSheet(true);
    setFeedback(null);
    try {
      const markSheetId = makeMarkSheetId(
        selectedExam.id,
        className,
        shift,
        section,
        selectedSubject.id
      );
      await saveExamMarkSheet(institute.id, currentUid, {
        markSheetId,
        instituteId: institute.id,
        examId: selectedExam.id,
        academicYear: selectedExam.academicYear,
        department,
        className,
        shift,
        section,
        subjectId: selectedSubject.id,
        subjectCode: selectedSubject.code,
        subjectName: selectedSubject.name,
        subjectType: selectedSubject.subjectType,
        fullMarks: effectiveFull,
        passMarks: Math.max(0, passMarks),
        writtenMax: Math.max(0, writtenMax),
        mcqMax: Math.max(0, mcqMax),
        practicalMax: Math.max(0, practicalMax),
        entries,
      });

      setSavedSubjectIds((prev) => new Set([...prev, selectedSubject.id]));
      setFeedback({
        type: 'success',
        text: tx(
          `Saved ${enteredCount.toLocaleString('en-US')} student marks for ${selectedSubject.name} (${className} - ${section}).`,
          `${selectedSubject.name} (${className} - ${section})-এর ${enteredCount.toLocaleString('en-US')} জন শিক্ষার্থীর নম্বর সংরক্ষণ করা হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to save subject marks.', 'বিষয়ের নম্বর সংরক্ষণ করা যায়নি।'),
      });
    } finally {
      setSavingSheet(false);
    }
  };

  const handleProcessResult = async () => {
    if (!canEdit || !selectedExam || matchingStudents.length === 0) return;
    setProcessingResult(true);
    setFeedback(null);
    try {
      const resultDoc = await processAndSaveExamResult({
        instituteId: institute.id,
        uid: currentUid,
        exam: selectedExam,
        className,
        shift,
        section,
        gradingScale: examSetup.gradingScale,
        gradeRules: examSetup.gradeRules,
        students: matchingStudents,
        subjects: candidateSubjects,
        examSetup,
        subjectsConfig,
      });
      setLastProcessedResult(resultDoc);
      setFeedback({
        type: 'success',
        text: tx(
          `Processed tabulation across ${resultDoc.subjectColumns.length.toLocaleString('en-US')} subjects (${resultDoc.summary.passedCount.toLocaleString('en-US')}/${resultDoc.summary.totalAppeared.toLocaleString('en-US')} passed · ${resultDoc.summary.passRate}% pass rate).`,
          `${resultDoc.subjectColumns.length.toLocaleString('en-US')}টি বিষয়ের ফলাফল তৈরি হয়েছে (${resultDoc.summary.passedCount.toLocaleString('en-US')}/${resultDoc.summary.totalAppeared.toLocaleString('en-US')} জন উত্তীর্ণ · পাসের হার ${resultDoc.summary.passRate}%)।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to process class result.', 'শ্রেণির ফলাফল তৈরি করা যায়নি।'),
      });
    } finally {
      setProcessingResult(false);
    }
  };

  if (examOptions.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center max-w-xl mx-auto">
        <ClipboardEdit className="w-8 h-8 text-[#2563eb] mx-auto mb-3" />
        <h2 className="text-base font-bold text-slate-900">
          {tx('No Exam Terms Configured', 'কোনো পরীক্ষা এখনো কনফিগার করা হয়নি')}
        </h2>
        <p className="text-xs text-slate-500 mt-1.5">
          {tx(
            'Create a Class Test, Half-Yearly, or Annual Exam first to begin mark entry.',
            'নম্বর এন্ট্রি শুরু করতে প্রথমে একটি ক্লাস টেস্ট, অর্ধবার্ষিক বা বার্ষিক পরীক্ষা তৈরি করুন।'
          )}
        </p>
        <button
          type="button"
          onClick={onGoSetup}
          className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
        >
          {tx('Open Exam & Grading Setup', 'পরীক্ষা ও গ্রেডিং সেটআপে যান')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`ip-anim-toast px-4 py-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          {lastProcessedResult && feedback.type === 'success' && (
            <button
              type="button"
              onClick={onGoReports}
              className="px-3 py-1 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-100"
            >
              {tx('Open Tabulation & Marksheets', 'ট্যাবুলেশন ও মার্কশিট দেখুন')}
            </button>
          )}
        </div>
      )}

      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            {tx('Subject Mark Input & Result Processing', 'বিষয়ভিত্তিক নম্বর এন্ট্রি ও ফলাফল প্রক্রিয়াকরণ')}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {tx(
              'Enter Written, MCQ, and Practical marks per subject, then aggregate GPA/CGPA tabulation & merit rank.',
              'লিখিত, নৈর্ব্যক্তিক ও ব্যবহারিক নম্বর দিন এবং শ্রেণির সমন্বিত GPA/CGPA ফলাফল ও মেধাক্রম তৈরি করুন।'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onGoReports}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#2563eb]" />
            <span>{tx('View Tabulation', 'ট্যাবুলেশন দেখুন')}</span>
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={handleProcessResult}
              disabled={processingResult || savedSubjectIds.size === 0 || matchingStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a8a] hover:bg-[#172e6e] rounded-lg transition-colors disabled:opacity-50"
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>
                {processingResult
                  ? tx('Processing...', 'প্রক্রিয়া হচ্ছে...')
                  : `${tx('Process Class Result', 'ফলাফল তৈরি করুন')} (${savedSubjectIds.size.toLocaleString('en-US')} ${tx('subj', 'বিষয়')})`}
              </span>
            </button>
          )}
        </div>
      </div>

      {!canEdit && (
        <div className="px-4 py-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 text-xs font-medium">
          {tx(
            'View-only access: Editing marks and processing exam results are disabled for your role.',
            'শুধুমাত্র দেখার অনুমতি: আপনার রোলের জন্য নম্বর পরিবর্তন ও ফলাফল প্রক্রিয়াকরণ বন্ধ আছে।'
          )}
        </div>
      )}

      {/* Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="col-span-2 lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Examination Term', 'পরীক্ষার নাম')}
            </label>
            <select
              value={selectedExam?.id || ''}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-medium"
            >
              {examOptions.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title} ({ex.academicYear})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Department / Wing', 'বিভাগ / শাখা')}
            </label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Class', 'শ্রেণি')}
            </label>
            <select
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {classOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Shift', 'শিফট')}
            </label>
            <select
              value={shift}
              onChange={(e) => setShift(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.shifts.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Section', 'শাখা')}
            </label>
            <select
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.sections.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Subject Selector Strip */}
        <div className="pt-3 border-t border-slate-100">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold text-slate-600">
              {tx('Select Subject', 'বিষয় নির্বাচন করুন')} (
              {savedSubjectIds.size.toLocaleString('en-US')} /{' '}
              {candidateSubjects.length.toLocaleString('en-US')}{' '}
              {tx('saved for this section', 'টি বিষয় সংরক্ষিত')})
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {candidateSubjects.map((sub) => {
              const isSelected = selectedSubject?.id === sub.id;
              const isSaved = savedSubjectIds.has(sub.id);
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSelectedSubjectId(sub.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                    isSelected
                      ? 'bg-[#2563eb] text-white border-[#2563eb] font-semibold'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span className="font-mono-num opacity-80">{sub.code}</span>
                  <span>{sub.name}</span>
                  {isSaved && (
                    <CheckCircle2
                      className={`w-3.5 h-3.5 ${
                        isSelected ? 'text-white' : 'text-emerald-600'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Marks Distribution Controls */}
        {selectedSubject && (
          <div className="pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tx('Written Max', 'লিখিত পূর্ণমান')}
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={0}
                disabled={!canEdit}
                value={writtenMax}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  setWrittenMax(val);
                  setFullMarks(Math.max(1, val + mcqMax + practicalMax));
                }}
                className="w-full px-3 py-1.5 text-xs font-mono-num border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tx('MCQ Max', 'নৈর্ব্যক্তিক পূর্ণমান')}
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={0}
                disabled={!canEdit}
                value={mcqMax}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  setMcqMax(val);
                  setFullMarks(Math.max(1, writtenMax + val + practicalMax));
                }}
                className="w-full px-3 py-1.5 text-xs font-mono-num border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tx('Practical Max', 'ব্যবহারিক পূর্ণমান')}
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={0}
                disabled={!canEdit}
                value={practicalMax}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  setPracticalMax(val);
                  setFullMarks(Math.max(1, writtenMax + mcqMax + val));
                }}
                className="w-full px-3 py-1.5 text-xs font-mono-num border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tx('Full Marks', 'মোট পূর্ণমান')}
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={1}
                disabled={!canEdit}
                value={fullMarks}
                onChange={(e) => setFullMarks(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-1.5 text-xs font-mono-num font-bold border border-slate-300 rounded-lg bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tx('Pass Marks', 'পাস নম্বর')}
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={0}
                disabled={!canEdit}
                value={passMarks}
                onChange={(e) => setPassMarks(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-1.5 text-xs font-mono-num border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              />
            </div>
            <div className="flex justify-end">
              {canEdit && (
                <button
                  type="button"
                  onClick={handleSaveMarks}
                  disabled={savingSheet || loadingSheet || matchingStudents.length === 0}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg transition-colors disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingSheet ? tx('Saving...', 'সংরক্ষণ হচ্ছে...') : tx('Save Subject Marks', 'নম্বর সংরক্ষণ করুন')}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mark Entry Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#2563eb]" />
            <span className="text-sm font-bold text-slate-900">
              {selectedSubject ? `${selectedSubject.code} · ${selectedSubject.name}` : tx('Mark Sheet', 'নম্বরপত্র')}
            </span>
            {selectedSubject && (
              <span className="text-xs text-slate-500">
                ({selectedSubject.subjectType} · {tx('Pass Mode', 'পাস পদ্ধতি')}:{' '}
                {(markCfg?.passMode || examCfg?.passMode || selectedExam?.passMode) === 'component'
                  ? tx('CQ + MCQ Split', 'CQ + MCQ আলাদা')
                  : tx('Total', 'মোট')}
                {markCfg && markCfg.ctMax > 0 ? ` · CT Max: ${markCfg.ctMax}` : ''}
                {examCfg?.roundingMode && examCfg.roundingMode !== 'none'
                  ? ` · ${examCfg.roundingMode}`
                  : ''}
                )
              </span>
            )}
          </div>
          <span className="text-xs text-slate-500 font-mono-num">
            {matchingStudents.length.toLocaleString('en-US')} {tx('students', 'জন শিক্ষার্থী')}
          </span>
        </div>

        {loadingSheet ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {tx('Loading mark sheet...', 'নম্বরপত্র লোড হচ্ছে...')}
          </div>
        ) : matchingStudents.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <Layers className="w-7 h-7 text-slate-400 mx-auto" />
            <div className="text-xs text-slate-600">
              {tx('No active students found in', 'সক্রিয় শিক্ষার্থী পাওয়া যায়নি:')}{' '}
              <strong>
                {department} · {className} · {shift} · {tx('Section', 'শাখা')} {section}
              </strong>{' '}
              ({tx('Year', 'সাল')} <strong className="font-mono-num">{selectedExam?.academicYear}</strong>).
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={onGoEnroll}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
              >
                {tx('Enroll Students', 'শিক্ষার্থী ভর্তি করুন')}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {matchingStudents.map((stu) => {
                const d = drafts[stu.id] || {
                  written: '',
                  mcq: '',
                  practical: '',
                  absent: false,
                };
                const computed = computedRows[stu.id];
                const hasInput =
                  d.absent ||
                  d.written.trim() !== '' ||
                  d.mcq.trim() !== '' ||
                  d.practical.trim() !== '';

                return (
                  <div key={stu.id} className="p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-slate-100 font-mono-num font-bold text-slate-800">
                            #{stu.roll}
                          </span>
                          <span className="font-semibold text-slate-900 truncate">{stu.name}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-num mt-1 flex flex-wrap items-center gap-1.5">
                          <span>{stu.studentCode} · {stu.group}</span>
                          {selectedSubject && fourthAssignByStudent.get(stu.id) === selectedSubject.id && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold text-[10px]">
                              {tx('4th Subject', '৪র্থ বিষয়')}
                            </span>
                          )}
                          {selectedSubject &&
                            irregularAssignByStudent.has(stu.id) &&
                            !irregularAssignByStudent.get(stu.id)!.includes(selectedSubject.id) && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-semibold text-[10px]">
                                {tx('Not Assigned', 'নির্ধারিত নয়')}
                              </span>
                            )}
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700 shrink-0">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={d.absent}
                          onChange={(e) => updateDraft(stu.id, { absent: e.target.checked })}
                          className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                        />
                        <span>{tx('Absent', 'অনুপস্থিত')}</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                          {tx('Written', 'লিখিত')} ({writtenMax})
                        </label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          max={writtenMax}
                          disabled={!canEdit || d.absent || writtenMax === 0}
                          value={d.absent ? '' : d.written}
                          onChange={(e) => updateDraft(stu.id, { written: e.target.value })}
                          placeholder="0"
                          className="w-full h-9 px-2.5 text-xs font-mono-num border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                          {tx('MCQ', 'নৈর্ব্যক্তিক')} ({mcqMax})
                        </label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          max={mcqMax}
                          disabled={!canEdit || d.absent || mcqMax === 0}
                          value={d.absent ? '' : d.mcq}
                          onChange={(e) => updateDraft(stu.id, { mcq: e.target.value })}
                          placeholder="0"
                          className="w-full h-9 px-2.5 text-xs font-mono-num border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                          {tx('Practical', 'ব্যবহারিক')} ({practicalMax})
                        </label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          max={practicalMax}
                          disabled={!canEdit || d.absent || practicalMax === 0}
                          value={d.absent ? '' : d.practical}
                          onChange={(e) => updateDraft(stu.id, { practical: e.target.value })}
                          placeholder="0"
                          className="w-full h-9 px-2.5 text-xs font-mono-num border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1 text-[11px] border-t border-slate-100">
                      <div className="flex items-center gap-3 font-mono-num">
                        <span>
                          {tx('Total', 'মোট')}:{' '}
                          <strong className="text-slate-900">
                            {hasInput ? computed.total.toLocaleString('en-US') : '—'}
                          </strong>
                        </span>
                        <span>
                          {tx('Grade', 'গ্রেড')}:{' '}
                          <strong className={computed.passed ? 'text-slate-900' : 'text-rose-700'}>
                            {hasInput ? computed.grade : '—'}
                          </strong>
                        </span>
                        <span>
                          {tx('GPA', 'জিপিএ')}:{' '}
                          <strong className="text-slate-900">
                            {hasInput ? computed.gpa.toFixed(2) : '—'}
                          </strong>
                        </span>
                      </div>
                      <div>
                        {!hasInput ? (
                          <span className="text-slate-400">{tx('Pending', 'বাকি')}</span>
                        ) : d.absent ? (
                          <span className="text-rose-700 font-semibold">{tx('Absent', 'অনুপস্থিত')}</span>
                        ) : computed.passed ? (
                          <span className="text-emerald-700 font-semibold">{tx('Pass', 'উত্তীর্ণ')}</span>
                        ) : (
                          <span className="text-rose-700 font-semibold">{tx('Fail', 'অকৃতকার্য')}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3">{tx('Roll', 'রোল')}</th>
                    <th className="py-2.5 px-3">{tx('Student ID', 'আইডি')}</th>
                    <th className="py-2.5 px-3">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                    <th className="py-2.5 px-3 text-center">{tx('Absent', 'অনুপস্থিত')}</th>
                    <th className="py-2.5 px-3">{tx('Written', 'লিখিত')} ({writtenMax})</th>
                    <th className="py-2.5 px-3">{tx('MCQ', 'নৈর্ব্যক্তিক')} ({mcqMax})</th>
                    <th className="py-2.5 px-3">{tx('Practical', 'ব্যবহারিক')} ({practicalMax})</th>
                    <th className="py-2.5 px-3 text-right">{tx('Total', 'মোট')}</th>
                    <th className="py-2.5 px-3 text-center">{tx('Grade', 'গ্রেড')}</th>
                    <th className="py-2.5 px-3 text-right">{tx('GPA', 'জিপিএ')}</th>
                    <th className="py-2.5 px-3 text-center">{tx('Status', 'অবস্থা')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {matchingStudents.map((stu) => {
                    const d = drafts[stu.id] || {
                      written: '',
                      mcq: '',
                      practical: '',
                      absent: false,
                    };
                    const computed = computedRows[stu.id];
                    const hasInput =
                      d.absent ||
                      d.written.trim() !== '' ||
                      d.mcq.trim() !== '' ||
                      d.practical.trim() !== '';

                    return (
                      <tr key={stu.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-mono-num font-semibold text-slate-900">
                          {stu.roll}
                        </td>
                        <td className="py-2 px-3 font-mono-num text-slate-600">{stu.studentCode}</td>
                        <td className="py-2 px-3">
                          <div className="font-medium text-slate-900">{stu.name}</div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                            <span>{stu.group}</span>
                            {selectedSubject && fourthAssignByStudent.get(stu.id) === selectedSubject.id && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold text-[10px]">
                                {tx('4th Subject', '৪র্থ বিষয়')}
                              </span>
                            )}
                            {selectedSubject &&
                              irregularAssignByStudent.has(stu.id) &&
                              !irregularAssignByStudent.get(stu.id)!.includes(selectedSubject.id) && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-semibold text-[10px]">
                                  {tx('Not Assigned', 'নির্ধারিত নয়')}
                                </span>
                              )}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-center">
                          <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={d.absent}
                            onChange={(e) => updateDraft(stu.id, { absent: e.target.checked })}
                            className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={0}
                            max={writtenMax}
                            disabled={!canEdit || d.absent || writtenMax === 0}
                            value={d.absent ? '' : d.written}
                            onChange={(e) => updateDraft(stu.id, { written: e.target.value })}
                            placeholder="0"
                            className="w-20 px-2.5 py-1 text-xs font-mono-num border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={0}
                            max={mcqMax}
                            disabled={!canEdit || d.absent || mcqMax === 0}
                            value={d.absent ? '' : d.mcq}
                            onChange={(e) => updateDraft(stu.id, { mcq: e.target.value })}
                            placeholder="0"
                            className="w-20 px-2.5 py-1 text-xs font-mono-num border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={0}
                            max={practicalMax}
                            disabled={!canEdit || d.absent || practicalMax === 0}
                            value={d.absent ? '' : d.practical}
                            onChange={(e) => updateDraft(stu.id, { practical: e.target.value })}
                            placeholder="0"
                            className="w-20 px-2.5 py-1 text-xs font-mono-num border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num font-bold text-slate-900">
                          {hasInput ? computed.total.toLocaleString('en-US') : '—'}
                        </td>
                        <td className="py-2 px-3 text-center font-semibold">
                          {hasInput ? (
                            <span
                              className={
                                computed.passed ? 'text-slate-900' : 'text-rose-700'
                              }
                            >
                              {computed.grade}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num">
                          {hasInput ? computed.gpa.toFixed(2) : '—'}
                        </td>
                        <td className="py-2 px-3 text-center">
                          {!hasInput ? (
                            <span className="text-slate-400">{tx('Pending', 'বাকি')}</span>
                          ) : d.absent ? (
                            <span className="text-rose-700 font-semibold">{tx('Absent', 'অনুপস্থিত')}</span>
                          ) : computed.passed ? (
                            <span className="text-emerald-700 font-semibold">{tx('Pass', 'উত্তীর্ণ')}</span>
                          ) : (
                            <span className="text-rose-700 font-semibold">{tx('Fail', 'অকৃতকার্য')}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
