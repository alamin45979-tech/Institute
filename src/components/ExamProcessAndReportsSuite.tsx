import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BarChart3,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Layers,
  Network,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  computeCombinedResult,
  getExamResult,
  loadMarkSheetsForSubjects,
  makeResultId,
  processAndSaveExamResult,
  saveExamSetupMeta,
  togglePublishExamResult,
} from '../services/examService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  CombinedExamWeightItem,
  CombinedResultConfig,
  CombinedResultSnapshot,
  CombinedStudentRow,
  ExamMarkSheetDoc,
  ExamResultDoc,
  ExamSetupPayload,
  Institute,
  InstituteStats,
  StudentRecord,
  SubjectsPayload,
} from '../types/portal';

export type ExamProcessReportScreen =
  | 'ct-list-section'
  | 'sem-mark-process'
  | 'sem-result-process'
  | 'sem-merit-process'
  | 'sem-rep-blank-markinput'
  | 'sem-rep-unassigned'
  | 'sem-rep-passfail'
  | 'sem-rep-grading'
  | 'sem-rep-merit-list'
  | 'sem-rep-result-info'
  | 'sem-rep-fail-list'
  | 'comb-create'
  | 'comb-assign'
  | 'comb-config'
  | 'comb-result-process'
  | 'comb-merit-process'
  | 'comb-rep-merit-list'
  | 'comb-rep-fail-list'
  | 'comb-rep-tabulation'
  | 'comb-rep-marksheet';

interface ExamProcessAndReportsSuiteProps {
  screen: ExamProcessReportScreen;
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  subjectsConfig: SubjectsPayload;
  examSetup: ExamSetupPayload;
  students: StudentRecord[];
  onExamSetupUpdated: (nextSetup: ExamSetupPayload, nextStats: InstituteStats) => void;
  onGoMarks: () => void;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const ExamProcessAndReportsSuite: React.FC<ExamProcessAndReportsSuiteProps> = ({
  screen,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  examSetup,
  students,
  onExamSetupUpdated,
  onGoMarks,
}) => {
  const { lang } = useLanguage();
  const isBn = lang === 'bn';

  const isCt = screen === 'ct-list-section';
  const isCombined = screen.startsWith('comb-');

  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
  const defaultDept = masterConfig.departments[0] || 'School';
  const defaultClass = masterConfig.classes[0] || 'Six';
  const defaultShift = masterConfig.shifts[0] || 'Day';
  const defaultSection = masterConfig.sections[0] || 'A';

  const examOptions = useMemo(() => {
    if (isCt) {
      const cts = examSetup.exams.filter((e) => e.examType === 'Class Test');
      return cts.length > 0 ? cts : examSetup.exams;
    }
    const sems = examSetup.exams.filter((e) => e.examType !== 'Class Test');
    return sems.length > 0 ? sems : examSetup.exams;
  }, [examSetup.exams, isCt]);

  const [selectedExamId, setSelectedExamId] = useState(examOptions[0]?.id || '');
  useEffect(() => {
    if (examOptions.length > 0 && !examOptions.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(examOptions[0].id);
    }
  }, [examOptions, selectedExamId]);

  const selectedExam = useMemo(
    () => examOptions.find((e) => e.id === selectedExamId) || examOptions[0] || null,
    [examOptions, selectedExamId]
  );

  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [className, setClassName] = useState(defaultClass);
  const [shift, setShift] = useState(defaultShift);
  const [section, setSection] = useState(defaultSection);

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
    const targetYear = selectedExam?.academicYear || academicYear;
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
  }, [subjectsConfig.items, subjectsConfig.configurations, selectedExam, academicYear, department, className]);

  const [selectedSubjectId, setSelectedSubjectId] = useState(candidateSubjects[0]?.id || '');
  useEffect(() => {
    if (candidateSubjects.length > 0 && !candidateSubjects.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(candidateSubjects[0].id);
    }
  }, [candidateSubjects, selectedSubjectId]);

  const sectionStudents = useMemo(
    () =>
      students
        .filter(
          (s) =>
            s.status === 'active' &&
            s.className === className &&
            s.shift === shift &&
            s.section === section
        )
        .sort((a, b) => (Number(a.roll) || 999999) - (Number(b.roll) || 999999)),
    [students, className, shift, section]
  );

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Loaded mark sheets & processed exam result for CT / Semester screens
  const [markSheets, setMarkSheets] = useState<ExamMarkSheetDoc[]>([]);
  const [resultDoc, setResultDoc] = useState<ExamResultDoc | null>(null);

  useEffect(() => {
    setFeedback(null);
  }, [screen]);

  const needsMarkSheets =
    screen === 'ct-list-section' ||
    screen === 'sem-mark-process' ||
    screen === 'sem-result-process' ||
    screen === 'sem-merit-process' ||
    screen === 'sem-rep-unassigned';

  const needsResultDoc =
    screen === 'sem-mark-process' ||
    screen === 'sem-result-process' ||
    screen === 'sem-merit-process' ||
    screen === 'sem-rep-passfail' ||
    screen === 'sem-rep-grading' ||
    screen === 'sem-rep-merit-list' ||
    screen === 'sem-rep-result-info' ||
    screen === 'sem-rep-fail-list';

  useEffect(() => {
    if (isCombined || !selectedExam || (!needsMarkSheets && !needsResultDoc)) return;
    let cancelled = false;
    setLoading(true);

    const tasks: Promise<void>[] = [];
    if (needsMarkSheets) {
      tasks.push(
        loadMarkSheetsForSubjects(
          institute.id,
          selectedExam.id,
          className,
          shift,
          section,
          candidateSubjects
        ).then((docs) => {
          if (!cancelled) setMarkSheets(docs);
        })
      );
    }
    if (needsResultDoc) {
      const resId = makeResultId(selectedExam.id, className, shift, section);
      tasks.push(
        getExamResult(institute.id, resId).then((docData) => {
          if (!cancelled) setResultDoc(docData);
        })
      );
    }

    Promise.all(tasks)
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load exam data.',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isCombined,
    selectedExam,
    needsMarkSheets,
    needsResultDoc,
    institute.id,
    className,
    shift,
    section,
    candidateSubjects,
  ]);

  const handleRunProcess = async () => {
    if (!canEdit || !selectedExam) return;
    setSaving(true);
    setFeedback(null);
    try {
      const processed = await processAndSaveExamResult({
        instituteId: institute.id,
        uid: currentUid,
        exam: selectedExam,
        className,
        shift,
        section,
        gradingScale: examSetup.gradingScale,
        gradeRules: examSetup.gradeRules,
        students: sectionStudents,
        subjects: candidateSubjects,
        examSetup,
        subjectsConfig,
      });
      setResultDoc(processed);
      setFeedback({
        type: 'success',
        text:
          screen === 'sem-mark-process'
            ? isBn
              ? 'নম্বর প্রসেস সফলভাবে সম্পন্ন হয়েছে।'
              : 'Subject marks validated and processed successfully.'
            : screen === 'sem-merit-process'
              ? isBn
                ? 'মেধাক্রম (Merit Position) সফলভাবে হালনাগাদ হয়েছে।'
                : 'Merit positions recalculated and saved.'
              : isBn
                ? 'ফলাফল প্রসেস ও সংরক্ষণ সম্পন্ন হয়েছে।'
                : 'Exam result processed and saved successfully.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to process exam result.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async () => {
    if (!canEdit || !resultDoc) return;
    setSaving(true);
    try {
      const nextPub = !resultDoc.published;
      await togglePublishExamResult(institute.id, currentUid, resultDoc.resultId, nextPub);
      setResultDoc({ ...resultDoc, published: nextPub });
      setFeedback({
        type: 'success',
        text: nextPub
          ? isBn
            ? 'ফলাফল প্রকাশিত হয়েছে।'
            : 'Result published.'
          : isBn
            ? 'ফলাফল অপ্রকাশিত করা হয়েছে।'
            : 'Result unpublished.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update publish status.',
      });
    } finally {
      setSaving(false);
    }
  };

  // ==================== COMBINED RESULT STATE ====================
  const combinedConfigs = examSetup.combinedConfigs || [];
  const combinedSnapshots = examSetup.combinedSnapshots || [];

  const [combName, setCombName] = useState('');
  const [selectedCombId, setSelectedCombId] = useState(combinedConfigs[0]?.id || '');

  useEffect(() => {
    if (combinedConfigs.length > 0 && !combinedConfigs.some((c) => c.id === selectedCombId)) {
      setSelectedCombId(combinedConfigs[0].id);
    }
  }, [combinedConfigs, selectedCombId]);

  const selectedComb = useMemo(
    () => combinedConfigs.find((c) => c.id === selectedCombId) || combinedConfigs[0] || null,
    [combinedConfigs, selectedCombId]
  );

  const [weightDrafts, setWeightDrafts] = useState<CombinedExamWeightItem[]>([]);
  const [addWeightExamId, setAddWeightExamId] = useState(examSetup.exams[0]?.id || '');
  const [addWeightPct, setAddWeightPct] = useState('50');

  useEffect(() => {
    if (selectedComb) {
      setWeightDrafts(selectedComb.examWeights || []);
    } else {
      setWeightDrafts([]);
    }
  }, [selectedComb]);

  const [selectedCombStudent, setSelectedCombStudent] = useState<CombinedStudentRow | null>(null);

  const activeSnapshot: CombinedResultSnapshot | null = useMemo(() => {
    if (!selectedComb) return null;
    return (
      combinedSnapshots.find(
        (s) =>
          s.combinedId === selectedComb.id &&
          s.className === selectedComb.className &&
          s.shift === shift &&
          s.section === section
      ) || null
    );
  }, [combinedSnapshots, selectedComb, shift, section]);

  const persistMeta = async (patch: Partial<ExamSetupPayload>, msg: string) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, patch);
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setFeedback({ type: 'success', text: msg });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save combined result data.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCombined = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = combName.trim();
    if (clean.length < 2) {
      setFeedback({
        type: 'error',
        text: isBn ? 'সমন্বিত ফলাফলের নাম লিখুন।' : 'Enter a combined result name.',
      });
      return;
    }
    const newItem: CombinedResultConfig = {
      id: `cmb_${Date.now().toString(36)}`,
      name: clean,
      academicYear,
      department,
      className,
      examWeights: [],
      passRule: 'all-pass',
      published: false,
      active: true,
    };
    await persistMeta(
      { combinedConfigs: [newItem, ...combinedConfigs] },
      isBn ? 'সমন্বিত ফলাফলের নাম তৈরি হয়েছে।' : 'Combined result created.'
    );
    setCombName('');
    setSelectedCombId(newItem.id);
  };

  const handleAddWeightRow = () => {
    const ex = examSetup.exams.find((e) => e.id === addWeightExamId);
    if (!ex) return;
    const pct = Math.max(1, Math.min(100, Number(addWeightPct) || 50));
    setWeightDrafts((prev) => {
      const filtered = prev.filter((w) => w.examId !== ex.id);
      return [...filtered, { examId: ex.id, examTitle: ex.title, weightPct: pct }];
    });
  };

  const handleSaveWeights = async () => {
    if (!selectedComb) return;
    const nextList = combinedConfigs.map((c) =>
      c.id === selectedComb.id ? { ...c, examWeights: weightDrafts } : c
    );
    await persistMeta(
      { combinedConfigs: nextList },
      isBn ? 'পরীক্ষা অ্যাসাইন ও ওয়েট সংরক্ষিত হয়েছে।' : 'Assigned exams and weights saved.'
    );
  };

  const handleUpdateCombConfig = async (
    passRule: 'all-pass' | 'combined-avg',
    published: boolean
  ) => {
    if (!selectedComb) return;
    const nextList = combinedConfigs.map((c) =>
      c.id === selectedComb.id ? { ...c, passRule, published } : c
    );
    const nextSnaps = combinedSnapshots.map((s) =>
      s.combinedId === selectedComb.id ? { ...s, passRule, published } : s
    );
    await persistMeta(
      { combinedConfigs: nextList, combinedSnapshots: nextSnaps },
      isBn ? 'কনফিগারেশন সংরক্ষিত হয়েছে।' : 'Combined configuration saved.'
    );
  };

  const handleProcessCombined = async () => {
    if (!canEdit || !selectedComb) return;
    if (selectedComb.examWeights.length === 0) {
      setFeedback({
        type: 'error',
        text: isBn
          ? 'প্রথমে Setting → Assign Exam থেকে অন্তত একটি পরীক্ষা যুক্ত করুন।'
          : 'Assign at least one exam under Setting → Assign Exam first.',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const { snapshot, missingExams } = await computeCombinedResult({
        instituteId: institute.id,
        config: selectedComb,
        shift,
        section,
        gradingScale: examSetup.gradingScale,
        gradeRules: examSetup.gradeRules,
      });

      if (snapshot.rows.length === 0) {
        setFeedback({
          type: 'error',
          text: isBn
            ? `কোনো প্রসেসকৃত ফলাফল পাওয়া যায়নি। (${missingExams.join(', ')})`
            : `No processed exam results found for this shift/section. Missing: ${missingExams.join(', ')}`,
        });
        setSaving(false);
        return;
      }

      const others = combinedSnapshots.filter((s) => s.id !== snapshot.id);
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        combinedSnapshots: [snapshot, ...others],
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);

      const warnText =
        missingExams.length > 0
          ? isBn
            ? ` (সতর্কতা: ${missingExams.join(', ')} এর ফলাফল পাওয়া যায়নি)`
            : ` (Note: missing processed result for ${missingExams.join(', ')})`
          : '';

      setFeedback({
        type: 'success',
        text:
          (screen === 'comb-merit-process'
            ? isBn
              ? 'সমন্বিত মেধাক্রম হালনাগাদ হয়েছে।'
              : 'Combined merit ranks processed and saved.'
            : isBn
              ? 'সমন্বিত ফলাফল প্রসেস সম্পন্ন হয়েছে।'
              : 'Combined result processed and saved.') + warnText,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process combined result.',
      });
    } finally {
      setSaving(false);
    }
  };

  // ==================== DERIVED REPORT DATA ====================
  const activeCtSheet = useMemo(
    () => markSheets.find((ms) => ms.subjectId === selectedSubjectId) || null,
    [markSheets, selectedSubjectId]
  );

  const gradingDistribution = useMemo(() => {
    const rules = [...examSetup.gradeRules].sort((a, b) => b.minPct - a.minPct);
    const counts = new Map<string, number>();
    for (const r of rules) counts.set(r.grade, 0);
    if (!counts.has('F')) counts.set('F', 0);
    const total = resultDoc?.rows.length || 0;
    for (const row of resultDoc?.rows || []) {
      const g = row.letterGrade || 'F';
      counts.set(g, (counts.get(g) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([grade, count]) => ({
      grade,
      count,
      pct: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
    }));
  }, [examSetup.gradeRules, resultDoc]);

  const meritRows = useMemo(
    () =>
      (resultDoc?.rows || [])
        .filter((r) => r.passed)
        .sort((a, b) => (a.meritPosition || 9999) - (b.meritPosition || 9999)),
    [resultDoc]
  );

  const failRows = useMemo(
    () => (resultDoc?.rows || []).filter((r) => !r.passed),
    [resultDoc]
  );

  const headerMap: Record<
    ExamProcessReportScreen,
    { title: string; subtitle: string; icon: React.ReactNode }
  > = {
    'ct-list-section': {
      title: isBn ? 'ক্লাস টেস্ট নম্বর তালিকা (শাখা ভিত্তিক)' : 'Class Test Mark List (Section Wise)',
      subtitle: isBn ? 'সংরক্ষিত বিষয়ভিত্তিক ক্লাস টেস্ট নম্বর দেখুন ও প্রিন্ট করুন' : 'View, print, or export section-wise Class Test marks',
      icon: <FileSpreadsheet className="w-5 h-5 text-blue-600" />,
    },
    'sem-mark-process': {
      title: isBn ? 'নম্বর প্রসেস (Mark Process)' : 'Semester Mark Process',
      subtitle: isBn ? 'সংরক্ষিত বিষয়ভিত্তিক নম্বর যাচাই ও একত্রিত করুন' : 'Validate saved subject mark sheets before publishing results',
      icon: <Calculator className="w-5 h-5 text-blue-600" />,
    },
    'sem-result-process': {
      title: isBn ? 'ফলাফল প্রসেস (Result Process)' : 'Semester Result Process',
      subtitle: isBn ? 'জিপিএ, গ্রেড ও পাস/ফেল গণনা করে ফলাফল তৈরি করুন' : 'Compute GPA, letter grades, and pass/fail summary from saved marks',
      icon: <RefreshCw className="w-5 h-5 text-blue-600" />,
    },
    'sem-merit-process': {
      title: isBn ? 'মেধাক্রম প্রসেস (Merit Process)' : 'Semester Merit Process',
      subtitle: isBn ? 'উত্তীর্ণ শিক্ষার্থীদের জিপিএ ও মোট নম্বরের ভিত্তিতে মেধাক্রম নির্ধারণ করুন' : 'Calculate and lock merit positions for passed students',
      icon: <Award className="w-5 h-5 text-blue-600" />,
    },
    'sem-rep-blank-markinput': {
      title: isBn ? 'ফাঁকা নম্বর ইনপুট শীট (Blank Sheet)' : 'Blank Mark Input Sheet',
      subtitle: isBn ? 'পরীক্ষকদের জন্য প্রিন্টযোগ্য ফাঁকা নম্বর শীট' : 'Printable blank mark entry sheet for teachers & examiners',
      icon: <FileSpreadsheet className="w-5 h-5 text-blue-600" />,
    },
    'sem-rep-unassigned': {
      title: isBn ? 'অসম্পূর্ণ নম্বর রিপোর্ট (Unassigned Marks)' : 'Unassigned Marks Summary',
      subtitle: isBn ? 'কোন কোন বিষয় বা শিক্ষার্থীর নম্বর এখনও এন্ট্রি হয়নি তা দেখুন' : 'Identify subjects and students missing saved exam marks',
      icon: <ClipboardCheck className="w-5 h-5 text-blue-600" />,
    },
    'sem-rep-passfail': {
      title: isBn ? 'পাস/ফেল তথ্য (Pass/Fail Info)' : 'Pass/Fail Summary Report',
      subtitle: isBn ? 'অংশগ্রহণ, পাস, ফেল ও পাসের হারের সারসংক্ষেপ' : 'Overview of appeared, passed, failed counts, and pass rate',
      icon: <BarChart3 className="w-5 h-5 text-blue-600" />,
    },
    'sem-rep-grading': {
      title: isBn ? 'গ্রেডিং তথ্য (Grading Info)' : 'Grading Distribution Report',
      subtitle: isBn ? 'গ্রেড ভিত্তিক (A+, A, A-, B, C, D, F) শিক্ষার্থীর সংখ্যা ও হার' : 'Distribution of students across letter grades',
      icon: <Award className="w-5 h-5 text-blue-600" />,
    },
    'sem-rep-merit-list': {
      title: isBn ? 'মেধা তালিকা (Merit List)' : 'Semester Merit List',
      subtitle: isBn ? 'মেধাক্রম অনুসারে উত্তীর্ণ শিক্ষার্থীদের পূর্ণ তালিকা' : 'Ranked list of passed students sorted by GPA and total marks',
      icon: <Award className="w-5 h-5 text-blue-600" />,
    },
    'sem-rep-result-info': {
      title: isBn ? 'ফলাফল তথ্য (Result Info)' : 'Detailed Result Info',
      subtitle: isBn ? 'রোল নম্বর অনুযায়ী সকল শিক্ষার্থীর ফলাফল বিবরণী' : 'Complete student roster with obtained marks, GPA, grade, and status',
      icon: <FileText className="w-5 h-5 text-blue-600" />,
    },
    'sem-rep-fail-list': {
      title: isBn ? 'অকৃতকার্য তালিকা (Fail List)' : 'Fail List Report',
      subtitle: isBn ? 'অকৃতকার্য শিক্ষার্থী ও ফেল করা বিষয়সমূহের তালিকা' : 'List of unsuccessful students along with failed subjects',
      icon: <AlertCircle className="w-5 h-5 text-rose-600" />,
    },
    'comb-create': {
      title: isBn ? 'সমন্বিত ফলাফল — নাম তৈরি (Create Name)' : 'Combined Result — Create Name',
      subtitle: isBn ? 'একাধিক পরীক্ষা মিলিয়ে চূড়ান্ত ফলাফলের শিরোনাম তৈরি করুন' : 'Create combined result definitions per academic year and class',
      icon: <Layers className="w-5 h-5 text-blue-600" />,
    },
    'comb-assign': {
      title: isBn ? 'সমন্বিত ফলাফল — পরীক্ষা অ্যাসাইন' : 'Combined Result — Assign Exam',
      subtitle: isBn ? 'কোন পরীক্ষা কত শতাংশ (%) হিসেবে যুক্ত হবে তা নির্ধারণ করুন' : 'Attach semester or CT exams with percentage weights',
      icon: <Network className="w-5 h-5 text-blue-600" />,
    },
    'comb-config': {
      title: isBn ? 'সমন্বিত ফলাফল — কনফিগারেশন' : 'Combined Result — Configuration',
      subtitle: isBn ? 'পাস নীতিমালা ও ফলাফল প্রকাশনা নিয়ন্ত্রণ করুন' : 'Set pass rules and publication status for combined results',
      icon: <Wrench className="w-5 h-5 text-blue-600" />,
    },
    'comb-result-process': {
      title: isBn ? 'সমন্বিত ফলাফল — প্রসেস' : 'Combined Result — Process',
      subtitle: isBn ? 'অ্যাসাইনকৃত পরীক্ষার ফলাফল থেকে ওয়েটেড চূড়ান্ত ফলাফল তৈরি করুন' : 'Compute weighted combined scores, GPA, and grades from processed exams',
      icon: <Calculator className="w-5 h-5 text-blue-600" />,
    },
    'comb-merit-process': {
      title: isBn ? 'সমন্বিত ফলাফল — মেধাক্রম প্রসেস' : 'Combined Result — Merit Process',
      subtitle: isBn ? 'সমন্বিত ফলাফলের ভিত্তিতে মেধাক্রম নির্ধারণ করুন' : 'Generate and save merit ranks for the combined result',
      icon: <Award className="w-5 h-5 text-blue-600" />,
    },
    'comb-rep-merit-list': {
      title: isBn ? 'সমন্বিত মেধা তালিকা (Merit List)' : 'Combined Merit List',
      subtitle: isBn ? 'সমন্বিত ফলাফলে উত্তীর্ণ শিক্ষার্থীদের মেধা তালিকা' : 'Ranked passed students from the processed combined result',
      icon: <Award className="w-5 h-5 text-blue-600" />,
    },
    'comb-rep-fail-list': {
      title: isBn ? 'সমন্বিত অকৃতকার্য তালিকা (Fail List)' : 'Combined Fail List',
      subtitle: isBn ? 'সমন্বিত ফলাফলে অকৃতকার্য শিক্ষার্থীদের তালিকা' : 'Students who did not pass the combined result criteria',
      icon: <AlertCircle className="w-5 h-5 text-rose-600" />,
    },
    'comb-rep-tabulation': {
      title: isBn ? 'সমন্বিত টেবুলেশন শীট' : 'Combined Tabulation Sheet',
      subtitle: isBn ? 'প্রতিটি পরীক্ষার ওয়েটেড নম্বরসহ পূর্ণ টেবুলেশন শীট' : 'Full tabulation sheet showing each weighted exam and final GPA',
      icon: <FileSpreadsheet className="w-5 h-5 text-blue-600" />,
    },
    'comb-rep-marksheet': {
      title: isBn ? 'সমন্বিত মার্কশিট (Mark Sheet)' : 'Combined Mark Sheet',
      subtitle: isBn ? 'যেকোনো শিক্ষার্থীর সমন্বিত ট্রান্সক্রিপ্ট দেখুন ও প্রিন্ট করুন' : 'Preview and print individual combined result transcripts',
      icon: <FileText className="w-5 h-5 text-blue-600" />,
    },
  };

  const meta = headerMap[screen];

  const renderStandardFilters = (showSubject = false) => (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-3 print:hidden">
      <div className="col-span-2 sm:w-auto">
        <label className="block text-xs font-medium text-slate-600 mb-1">
          {isBn ? 'পরীক্ষা' : 'Exam'}
        </label>
        <select
          value={selectedExamId}
          onChange={(e) => setSelectedExamId(e.target.value)}
          className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          {examOptions.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.title} ({ex.academicYear})
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-600 mb-1">
          {isBn ? 'বিভাগ' : 'Department'}
        </label>
        <select
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          {masterConfig.departments.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-600 mb-1">
          {isBn ? 'শ্রেণি' : 'Class'}
        </label>
        <select
          value={className}
          onChange={(e) => setClassName(e.target.value)}
          className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          {classOptions.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-600 mb-1">
          {isBn ? 'শিফট' : 'Shift'}
        </label>
        <select
          value={shift}
          onChange={(e) => setShift(e.target.value)}
          className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          {masterConfig.shifts.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-600 mb-1">
          {isBn ? 'শাখা' : 'Section'}
        </label>
        <select
          value={section}
          onChange={(e) => setSection(e.target.value)}
          className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          {masterConfig.sections.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
      {showSubject && (
        <div className="col-span-2 sm:w-auto">
          <label className="block text-xs font-medium text-slate-600 mb-1">
            {isBn ? 'বিষয়' : 'Subject'}
          </label>
          <select
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
          >
            {candidateSubjects.map((sub) => (
              <option key={sub.id} value={sub.id}>
                {sub.code} · {sub.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );

  const renderCombinedPicker = () => (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-3 print:hidden">
      <div className="col-span-2 sm:w-auto">
        <label className="block text-xs font-medium text-slate-600 mb-1">
          {isBn ? 'সমন্বিত ফলাফল' : 'Combined Result'}
        </label>
        <select
          value={selectedCombId}
          onChange={(e) => setSelectedCombId(e.target.value)}
          className="w-full sm:w-auto sm:min-w-[220px] h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          {combinedConfigs.length === 0 && (
            <option value="">{isBn ? 'কোনো নাম তৈরি নেই' : 'No combined result yet'}</option>
          )}
          {combinedConfigs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.className} · {c.academicYear})
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-600 mb-1">
          {isBn ? 'শিফট' : 'Shift'}
        </label>
        <select
          value={shift}
          onChange={(e) => setShift(e.target.value)}
          className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          {masterConfig.shifts.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-600 mb-1">
          {isBn ? 'শাখা' : 'Section'}
        </label>
        <select
          value={section}
          onChange={(e) => setSection(e.target.value)}
          className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          {masterConfig.sections.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
    </div>
  );

  const selectedSubject = candidateSubjects.find((s) => s.id === selectedSubjectId);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex items-start gap-3.5 shadow-sm print:hidden">
        <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
          {meta.icon}
        </div>
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900">{meta.title}</h2>
          <p className="text-sm text-slate-500 mt-0.5">{meta.subtitle}</p>
        </div>
      </div>

      {feedback && (
        <div
          className={`ip-anim-toast rounded-xl px-4 py-3 text-sm flex items-center gap-2 border print:hidden ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ==================== CLASS TEST MARK LIST ==================== */}
      {screen === 'ct-list-section' && (
        <>
          {renderStandardFilters(true)}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:border-b-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900">
                  {institute.name} — {selectedExam?.title || 'Class Test'}
                </h3>
                <p className="text-xs text-slate-500">
                  {className} · {shift} · {isBn ? 'শাখা' : 'Sec'} {section} ·{' '}
                  {selectedSubject ? `${selectedSubject.code} ${selectedSubject.name}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                {activeCtSheet && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv(
                        `ct_marks_${className}_${section}.csv`,
                        ['Roll', 'Student ID', 'Name', 'Written', 'MCQ', 'Practical', 'Total', 'Grade', 'Status'],
                        sectionStudents.map((st) => {
                          const e = activeCtSheet.entries?.[st.id];
                          return [
                            st.roll,
                            st.studentCode,
                            st.name,
                            e ? e.written : '',
                            e ? e.mcq : '',
                            e ? e.practical : '',
                            e ? e.total : '',
                            e ? (e.absent ? 'ABS' : e.grade) : 'Pending',
                            e ? (e.absent ? 'Absent' : e.passed ? 'Pass' : 'Fail') : 'Unassigned',
                          ];
                        })
                      )
                    }
                    className="h-9 sm:h-8 px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> CSV
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-9 sm:h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
                </button>
              </div>
            </div>
            {/* Mobile Cards */}
            <div className="md:hidden print:hidden divide-y divide-slate-100">
              {loading ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {isBn ? 'লোড হচ্ছে...' : 'Loading marks...'}
                </div>
              ) : sectionStudents.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {isBn ? 'কোনো শিক্ষার্থী পাওয়া যায়নি।' : 'No active students in this section.'}
                </div>
              ) : (
                sectionStudents.map((st) => {
                  const entry = activeCtSheet?.entries?.[st.id];
                  return (
                    <div key={st.id} className="p-4 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">{st.name}</p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {isBn ? 'রোল' : 'Roll'} {st.roll} · {st.studentCode}
                          </p>
                        </div>
                        <span className="text-xs font-semibold shrink-0">
                          {!entry ? (
                            <span className="text-slate-400">{isBn ? 'বাকি' : 'Pending'}</span>
                          ) : entry.absent ? (
                            <span className="text-amber-700">{isBn ? 'অনুপস্থিত' : 'Absent'}</span>
                          ) : entry.passed ? (
                            <span className="text-emerald-700">{isBn ? 'পাস' : 'Pass'}</span>
                          ) : (
                            <span className="text-rose-700">{isBn ? 'ফেল' : 'Fail'}</span>
                          )}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
                        <span>W: {entry ? entry.written : '—'}</span>
                        <span>M: {entry ? entry.mcq : '—'}</span>
                        <span className="font-semibold text-blue-700">Total: {entry ? entry.total : '—'}</span>
                        <span className="font-semibold">Grade: {entry ? (entry.absent ? 'ABS' : entry.grade) : '—'}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <div className="hidden md:block print:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'রোল' : 'Roll'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'আইডি' : 'ID'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'নাম' : 'Name'}</th>
                    <th className="text-center px-3 py-2.5 font-semibold">Written</th>
                    <th className="text-center px-3 py-2.5 font-semibold">MCQ</th>
                    <th className="text-center px-3 py-2.5 font-semibold">Total</th>
                    <th className="text-center px-3 py-2.5 font-semibold">Grade</th>
                    <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'অবস্থা' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        {isBn ? 'লোড হচ্ছে...' : 'Loading marks...'}
                      </td>
                    </tr>
                  ) : sectionStudents.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        {isBn ? 'কোনো শিক্ষার্থী পাওয়া যায়নি।' : 'No active students in this section.'}
                      </td>
                    </tr>
                  ) : (
                    sectionStudents.map((st) => {
                      const entry = activeCtSheet?.entries?.[st.id];
                      return (
                        <tr key={st.id}>
                          <td className="px-4 py-2 tabular-nums font-medium">{st.roll}</td>
                          <td className="px-4 py-2 tabular-nums text-slate-500">{st.studentCode}</td>
                          <td className="px-4 py-2 font-medium text-slate-800">{st.name}</td>
                          <td className="px-3 py-2 text-center tabular-nums">{entry ? entry.written : '—'}</td>
                          <td className="px-3 py-2 text-center tabular-nums">{entry ? entry.mcq : '—'}</td>
                          <td className="px-3 py-2 text-center tabular-nums font-semibold text-blue-700">
                            {entry ? entry.total : '—'}
                          </td>
                          <td className="px-3 py-2 text-center font-medium">
                            {entry ? (entry.absent ? 'ABS' : entry.grade) : '—'}
                          </td>
                          <td className="px-3 py-2 text-center text-xs font-medium">
                            {!entry ? (
                              <span className="text-slate-400">{isBn ? 'বাকি' : 'Pending'}</span>
                            ) : entry.absent ? (
                              <span className="text-amber-700">{isBn ? 'অনুপস্থিত' : 'Absent'}</span>
                            ) : entry.passed ? (
                              <span className="text-emerald-700">{isBn ? 'পাস' : 'Pass'}</span>
                            ) : (
                              <span className="text-rose-700">{isBn ? 'ফেল' : 'Fail'}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ==================== SEMESTER PROCESS (Mark / Result / Merit) ==================== */}
      {(screen === 'sem-mark-process' ||
        screen === 'sem-result-process' ||
        screen === 'sem-merit-process') && (
        <>
          {renderStandardFilters(false)}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
              <div className="text-xs text-slate-500">{isBn ? 'মোট শিক্ষার্থী' : 'Active Students'}</div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {sectionStudents.length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
              <div className="text-xs text-slate-500">{isBn ? 'সংরক্ষিত বিষয় শীট' : 'Saved Subject Sheets'}</div>
              <div className="text-2xl font-bold text-blue-700 tabular-nums mt-1">
                {markSheets.length} / {candidateSubjects.length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
              <div className="text-xs text-slate-500">{isBn ? 'পাসের হার' : 'Pass Rate'}</div>
              <div className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
                {resultDoc ? `${resultDoc.summary.passRate}%` : '—'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
              <div className="text-xs text-slate-500">{isBn ? 'প্রকাশনা অবস্থা' : 'Publish Status'}</div>
              <div className="text-sm font-semibold text-slate-800 mt-2">
                {!resultDoc
                  ? isBn
                    ? 'প্রসেস হয়নি'
                    : 'Not Processed'
                  : resultDoc.published
                    ? isBn
                      ? 'প্রকাশিত (Published)'
                      : 'Published'
                    : isBn
                      ? 'খসড়া (Draft)'
                      : 'Draft'}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900">
                {selectedExam?.title || 'Semester Exam'} · {className} ({shift} - {section})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {isBn
                  ? 'সকল সংরক্ষিত নম্বর শীট থেকে জিপিএ, গ্রেড ও মেধাক্রম হালনাগাদ করতে নিচের বাটনে ক্লিক করুন।'
                  : 'Run processing to compute GPA, letter grades, pass/fail, and merit ranks from saved mark sheets.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onGoMarks}
                className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {isBn ? 'নম্বর ইনপুটে যান' : 'Go to Mark Input'}
              </button>
              {canEdit && resultDoc && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleTogglePublish}
                  className="h-9 px-3.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-medium hover:bg-blue-100 inline-flex items-center gap-1.5"
                >
                  {resultDoc.published ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {resultDoc.published
                    ? isBn
                      ? 'অপ্রকাশিত করুন'
                      : 'Unpublish'
                    : isBn
                      ? 'প্রকাশ করুন'
                      : 'Publish'}
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  disabled={saving || loading}
                  onClick={handleRunProcess}
                  className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${saving ? 'animate-spin' : ''}`} />
                  {saving
                    ? isBn
                      ? 'প্রসেস হচ্ছে...'
                      : 'Processing...'
                    : screen === 'sem-mark-process'
                      ? isBn
                        ? 'নম্বর প্রসেস করুন'
                        : 'Run Mark Process'
                      : screen === 'sem-merit-process'
                        ? isBn
                          ? 'মেধাক্রম প্রসেস করুন'
                          : 'Run Merit Process'
                        : isBn
                          ? 'ফলাফল প্রসেস করুন'
                          : 'Run Result Process'}
                </button>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-800">
              {isBn ? 'বিষয়ভিত্তিক নম্বর শীট অবস্থা' : 'Subject Mark Sheet Readiness'}
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {candidateSubjects.map((sub) => {
                const ms = markSheets.find((m) => m.subjectId === sub.id);
                const count = ms ? Object.keys(ms.entries || {}).length : 0;
                const ready = count > 0;
                return (
                  <div key={sub.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 truncate">{sub.code} · {sub.name}</p>
                      <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {isBn ? 'পূর্ণমান' : 'Full'}: {ms?.fullMarks ?? sub.fullMarks} · {isBn ? 'এন্ট্রি' : 'Saved'}: {count}/{sectionStudents.length}
                      </p>
                    </div>
                    <span className={`text-xs font-medium shrink-0 ${ready ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {ready ? (isBn ? 'প্রস্তুত' : 'Saved') : (isBn ? 'বাকি আছে' : 'Missing')}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'বিষয়' : 'Subject'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'পূর্ণমান' : 'Full Marks'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'এন্ট্রিকৃত শিক্ষার্থী' : 'Entries Saved'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'অবস্থা' : 'Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidateSubjects.map((sub) => {
                  const ms = markSheets.find((m) => m.subjectId === sub.id);
                  const count = ms ? Object.keys(ms.entries || {}).length : 0;
                  const ready = count > 0;
                  return (
                    <tr key={sub.id}>
                      <td className="px-4 py-2 font-medium text-slate-800">
                        {sub.code} · {sub.name}
                      </td>
                      <td className="px-3 py-2 text-center tabular-nums">{ms?.fullMarks ?? sub.fullMarks}</td>
                      <td className="px-3 py-2 text-center tabular-nums">
                        {count} / {sectionStudents.length}
                      </td>
                      <td className="px-3 py-2 text-center text-xs font-medium">
                        {ready ? (
                          <span className="text-emerald-700">{isBn ? 'প্রস্তুত' : 'Saved'}</span>
                        ) : (
                          <span className="text-amber-700">{isBn ? 'বাকি আছে' : 'Missing'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        </>
      )}

      {/* ==================== BLANK MARK INPUT SHEET ==================== */}
      {screen === 'sem-rep-blank-markinput' && (
        <>
          {renderStandardFilters(true)}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-300 pb-4 mb-4">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-slate-900">{institute.name}</h3>
                <p className="text-xs text-slate-600">{institute.address}</p>
                <p className="text-sm font-semibold text-blue-700 mt-1">
                  {isBn ? 'ফাঁকা নম্বর ইনপুট শীট' : 'Blank Mark Input Sheet'} — {selectedExam?.title}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  {isBn ? 'শ্রেণি' : 'Class'}: {className} | {isBn ? 'শিফট' : 'Shift'}: {shift} |{' '}
                  {isBn ? 'শাখা' : 'Section'}: {section} | {isBn ? 'বিষয়' : 'Subject'}:{' '}
                  {selectedSubject ? `${selectedSubject.code} - ${selectedSubject.name}` : '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 self-start shrink-0 print:hidden"
              >
                <Printer className="w-4 h-4" /> {isBn ? 'প্রিন্ট করুন' : 'Print Sheet'}
              </button>
            </div>
            <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full text-xs border-collapse border border-slate-300">
              <thead className="bg-slate-50">
                <tr>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">Roll</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">Student ID</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">Student Name</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-center w-20">Written</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-center w-20">MCQ</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-center w-20">Practical</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-center w-20">Total</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-center w-24">Remark</th>
                </tr>
              </thead>
              <tbody>
                {sectionStudents.map((st) => (
                  <tr key={st.id}>
                    <td className="border border-slate-300 px-2.5 py-2 tabular-nums">{st.roll}</td>
                    <td className="border border-slate-300 px-2.5 py-2 tabular-nums">{st.studentCode}</td>
                    <td className="border border-slate-300 px-2.5 py-2 font-medium">{st.name}</td>
                    <td className="border border-slate-300 px-2.5 py-2"></td>
                    <td className="border border-slate-300 px-2.5 py-2"></td>
                    <td className="border border-slate-300 px-2.5 py-2"></td>
                    <td className="border border-slate-300 px-2.5 py-2"></td>
                    <td className="border border-slate-300 px-2.5 py-2"></td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-6 sm:gap-10 mt-12 pt-4 text-xs text-slate-600">
              <div className="border-t border-slate-400 pt-1.5 text-center">
                {isBn ? 'পরীক্ষকের স্বাক্ষর ও তারিখ' : 'Examiner Signature & Date'}
              </div>
              <div className="border-t border-slate-400 pt-1.5 text-center">
                {isBn ? 'প্রধান শিক্ষক / অধ্যক্ষের স্বাক্ষর' : 'Head / Principal Signature'}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ==================== UNASSIGNED MARKS ==================== */}
      {screen === 'sem-rep-unassigned' && (
        <>
          {renderStandardFilters(false)}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? 'অসম্পূর্ণ নম্বর সারসংক্ষেপ' : 'Subjects Missing Complete Marks'}
              </h3>
              <button
                type="button"
                onClick={onGoMarks}
                className="h-9 sm:h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
              >
                {isBn ? 'নম্বর এন্ট্রি করুন' : 'Enter Marks'}
              </button>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {candidateSubjects.map((sub) => {
                const ms = markSheets.find((m) => m.subjectId === sub.id);
                const assigned = sectionStudents.filter((st) => Boolean(ms?.entries?.[st.id])).length;
                const missing = Math.max(0, sectionStudents.length - assigned);
                return (
                  <div key={sub.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 truncate">{sub.code} · {sub.name}</p>
                      <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {isBn ? 'মোট' : 'Total'}: {sectionStudents.length} · <span className="text-emerald-700">{isBn ? 'সম্পন্ন' : 'Assigned'}: {assigned}</span>
                      </p>
                    </div>
                    <span className={`text-xs font-semibold tabular-nums shrink-0 ${missing > 0 ? 'text-rose-700' : 'text-slate-400'}`}>
                      {isBn ? 'বাকি' : 'Missing'}: {missing}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'বিষয়' : 'Subject'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'মোট শিক্ষার্থী' : 'Total'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'সম্পন্ন' : 'Assigned'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'বাকি' : 'Unassigned'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidateSubjects.map((sub) => {
                  const ms = markSheets.find((m) => m.subjectId === sub.id);
                  const assigned = sectionStudents.filter((st) => Boolean(ms?.entries?.[st.id])).length;
                  const missing = Math.max(0, sectionStudents.length - assigned);
                  return (
                    <tr key={sub.id}>
                      <td className="px-4 py-2 font-medium text-slate-800">
                        {sub.code} · {sub.name}
                      </td>
                      <td className="px-3 py-2 text-center tabular-nums">{sectionStudents.length}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-emerald-700">{assigned}</td>
                      <td
                        className={`px-3 py-2 text-center tabular-nums font-semibold ${
                          missing > 0 ? 'text-rose-700' : 'text-slate-400'
                        }`}
                      >
                        {missing}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        </>
      )}

      {/* ==================== PASS/FAIL INFO & GRADING INFO ==================== */}
      {(screen === 'sem-rep-passfail' || screen === 'sem-rep-grading') && (
        <>
          {renderStandardFilters(false)}
          {!resultDoc ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-slate-500 text-sm">
              {isBn
                ? 'এই শাখার ফলাফল এখনও প্রসেস করা হয়নি। প্রথমে Process → Result Process চালান।'
                : 'No processed result found for this section. Run Process → Result Process first.'}
            </div>
          ) : screen === 'sem-rep-passfail' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 sm:gap-4">
                {[
                  { label: isBn ? 'অংশগ্রহণ' : 'Appeared', value: resultDoc.summary.totalAppeared, cls: 'text-slate-900' },
                  { label: isBn ? 'উত্তীর্ণ (Pass)' : 'Passed', value: resultDoc.summary.passedCount, cls: 'text-emerald-700' },
                  { label: isBn ? 'অকৃতকার্য (Fail)' : 'Failed', value: resultDoc.summary.failedCount, cls: 'text-rose-700' },
                  { label: isBn ? 'পাসের হার' : 'Pass Rate', value: `${resultDoc.summary.passRate}%`, cls: 'text-blue-700' },
                  { label: isBn ? 'সর্বোচ্চ নম্বর' : 'Highest Total', value: resultDoc.summary.highestTotal, cls: 'text-slate-900' },
                ].map((kpi, idx) => (
                  <div key={kpi.label} className={`bg-white border border-slate-200 rounded-xl p-4 shadow-sm ${idx === 4 ? 'col-span-2 sm:col-span-1' : ''}`}>
                    <div className="text-xs text-slate-500">{kpi.label}</div>
                    <div className={`text-2xl font-bold tabular-nums mt-1 ${kpi.cls}`}>{kpi.value}</div>
                  </div>
                ))}
              </div>
              <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-800">
                    {isBn ? 'বিষয়ভিত্তিক পাস/ফেল বিশ্লেষণ' : 'Subject-Wise Pass/Fail Breakdown'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="h-9 sm:h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1.5 print:hidden"
                  >
                    <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
                  </button>
                </div>
                <div className="md:hidden print:hidden divide-y divide-slate-100">
                  {resultDoc.subjectColumns.map((col) => {
                    const entries = resultDoc.rows.map((r) => r.subjects[col.subjectId]).filter(Boolean);
                    const appeared = entries.filter((e) => !e.absent).length;
                    const passed = entries.filter((e) => !e.absent && e.passed).length;
                    const failed = Math.max(0, appeared - passed);
                    const rate = appeared > 0 ? Math.round((passed / appeared) * 100) : 0;
                    return (
                      <div key={col.subjectId} className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-800 truncate">{col.subjectCode} · {col.subjectName}</p>
                          <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                            {isBn ? 'অংশগ্রহণ' : 'App'}: {appeared} · <span className="text-emerald-700">{isBn ? 'পাস' : 'Pass'}: {passed}</span> · <span className="text-rose-700">{isBn ? 'ফেল' : 'Fail'}: {failed}</span>
                          </p>
                        </div>
                        <span className="text-sm font-semibold text-blue-700 tabular-nums shrink-0">{rate}%</span>
                      </div>
                    );
                  })}
                </div>
                <div className="hidden md:block print:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'বিষয়' : 'Subject'}</th>
                      <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'অংশগ্রহণ' : 'Appeared'}</th>
                      <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'পাস' : 'Passed'}</th>
                      <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'ফেল' : 'Failed'}</th>
                      <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'পাসের হার' : 'Pass %'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {resultDoc.subjectColumns.map((col) => {
                      const entries = resultDoc.rows
                        .map((r) => r.subjects[col.subjectId])
                        .filter(Boolean);
                      const appeared = entries.filter((e) => !e.absent).length;
                      const passed = entries.filter((e) => !e.absent && e.passed).length;
                      const failed = Math.max(0, appeared - passed);
                      const rate = appeared > 0 ? Math.round((passed / appeared) * 100) : 0;
                      return (
                        <tr key={col.subjectId}>
                          <td className="px-4 py-2 font-medium text-slate-800">
                            {col.subjectCode} · {col.subjectName}
                          </td>
                          <td className="px-3 py-2 text-center tabular-nums">{appeared}</td>
                          <td className="px-3 py-2 text-center tabular-nums text-emerald-700">{passed}</td>
                          <td className="px-3 py-2 text-center tabular-nums text-rose-700">{failed}</td>
                          <td className="px-3 py-2 text-center tabular-nums font-semibold text-blue-700">{rate}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-800">
                  {isBn ? 'গ্রেড ভিত্তিক বিভাজন' : 'Letter Grade Distribution'}
                </h3>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-9 sm:h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1.5 print:hidden"
                >
                  <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
                </button>
              </div>
              <div className="md:hidden print:hidden divide-y divide-slate-100">
                {gradingDistribution.map((g) => (
                  <div key={g.grade} className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-800">{g.grade}</span>
                      <span className="text-xs font-semibold text-slate-600 tabular-nums">{g.count} ({g.pct}%)</span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${g.grade === 'F' ? 'bg-rose-500' : 'bg-blue-600'}`}
                        style={{ width: `${Math.min(100, g.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block print:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'গ্রেড' : 'Grade'}</th>
                    <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'শিক্ষার্থী সংখ্যা' : 'Students'}</th>
                    <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'শতকরা (%)' : 'Share (%)'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold w-1/2">{isBn ? 'অনুপাত' : 'Bar'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gradingDistribution.map((g) => (
                    <tr key={g.grade}>
                      <td className="px-4 py-2.5 font-bold text-slate-800">{g.grade}</td>
                      <td className="px-3 py-2.5 text-center tabular-nums font-semibold">{g.count}</td>
                      <td className="px-3 py-2.5 text-center tabular-nums text-slate-600">{g.pct}%</td>
                      <td className="px-4 py-2.5">
                        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${g.grade === 'F' ? 'bg-rose-500' : 'bg-blue-600'}`}
                            style={{ width: `${Math.min(100, g.pct)}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ==================== MERIT LIST / RESULT INFO / FAIL LIST ==================== */}
      {(screen === 'sem-rep-merit-list' ||
        screen === 'sem-rep-result-info' ||
        screen === 'sem-rep-fail-list') && (
        <>
          {renderStandardFilters(false)}
          {!resultDoc ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-slate-500 text-sm">
              {isBn
                ? 'এই শাখার ফলাফল এখনও প্রসেস করা হয়নি।'
                : 'No processed result found for this section yet.'}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {institute.name} — {resultDoc.examTitle}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {resultDoc.className} · {resultDoc.shift} · {resultDoc.section}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      const source =
                        screen === 'sem-rep-merit-list'
                          ? meritRows
                          : screen === 'sem-rep-fail-list'
                            ? failRows
                            : resultDoc.rows;
                      downloadCsv(
                        `${screen}_${className}_${section}.csv`,
                        ['Merit', 'Roll', 'ID', 'Name', 'Obtained', 'Full', 'GPA', 'Grade', 'Status'],
                        source.map((r) => [
                          r.meritPosition || '-',
                          r.roll,
                          r.studentCode,
                          r.name,
                          r.totalObtained,
                          r.totalFull,
                          r.gpa.toFixed(2),
                          r.letterGrade,
                          r.passed ? 'Pass' : 'Fail',
                        ])
                      );
                    }}
                    className="h-9 sm:h-8 px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="h-9 sm:h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
                  </button>
                </div>
              </div>
              {/* Mobile Cards */}
              <div className="md:hidden print:hidden divide-y divide-slate-100">
                {(screen === 'sem-rep-merit-list'
                  ? meritRows
                  : screen === 'sem-rep-fail-list'
                    ? failRows
                    : resultDoc.rows
                ).map((r) => {
                  const failedSubs = resultDoc.subjectColumns
                    .filter((col) => {
                      const s = r.subjects[col.subjectId];
                      return s && (!s.passed || s.absent);
                    })
                    .map((col) => col.subjectName);
                  return (
                    <div key={r.studentId} className="p-4 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {screen === 'sem-rep-merit-list' && (
                              <span className="text-blue-700 mr-1.5 tabular-nums">#{r.meritPosition}</span>
                            )}
                            {r.name}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {isBn ? 'রোল' : 'Roll'} {r.roll} · {r.studentCode}
                          </p>
                        </div>
                        <span className={`text-xs font-semibold shrink-0 ${r.passed ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {r.passed ? (isBn ? 'উত্তীর্ণ' : 'Passed') : (isBn ? 'অকৃতকার্য' : 'Failed')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
                        <span>{r.totalObtained} / {r.totalFull}</span>
                        <span className="font-semibold">GPA {r.gpa.toFixed(2)}</span>
                        <span className="font-semibold">{r.letterGrade}</span>
                      </div>
                      {screen === 'sem-rep-fail-list' && failedSubs.length > 0 && (
                        <p className="text-xs text-rose-700">{failedSubs.join(', ')}</p>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="hidden md:block print:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      {screen === 'sem-rep-merit-list' && (
                        <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'মেধাক্রম' : 'Rank'}</th>
                      )}
                      <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'রোল' : 'Roll'}</th>
                      <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'আইডি' : 'ID'}</th>
                      <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'নাম' : 'Name'}</th>
                      <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'প্রাপ্ত / পূর্ণ' : 'Total'}</th>
                      <th className="text-center px-3 py-2.5 font-semibold">GPA</th>
                      <th className="text-center px-3 py-2.5 font-semibold">Grade</th>
                      {screen === 'sem-rep-fail-list' ? (
                        <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'অকৃতকার্য বিষয়' : 'Failed Subjects'}</th>
                      ) : (
                        <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'অবস্থা' : 'Status'}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(screen === 'sem-rep-merit-list'
                      ? meritRows
                      : screen === 'sem-rep-fail-list'
                        ? failRows
                        : resultDoc.rows
                    ).map((r) => {
                      const failedSubs = resultDoc.subjectColumns
                        .filter((col) => {
                          const s = r.subjects[col.subjectId];
                          return s && (!s.passed || s.absent);
                        })
                        .map((col) => col.subjectName);
                      return (
                        <tr key={r.studentId}>
                          {screen === 'sem-rep-merit-list' && (
                            <td className="px-3 py-2 text-center font-bold text-blue-700 tabular-nums">
                              #{r.meritPosition}
                            </td>
                          )}
                          <td className="px-4 py-2 tabular-nums font-medium">{r.roll}</td>
                          <td className="px-4 py-2 tabular-nums text-slate-500">{r.studentCode}</td>
                          <td className="px-4 py-2 font-medium text-slate-900">{r.name}</td>
                          <td className="px-3 py-2 text-center tabular-nums">
                            {r.totalObtained} / {r.totalFull}
                          </td>
                          <td className="px-3 py-2 text-center tabular-nums font-semibold">
                            {r.gpa.toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-center font-semibold">{r.letterGrade}</td>
                          {screen === 'sem-rep-fail-list' ? (
                            <td className="px-4 py-2 text-xs text-rose-700">
                              {failedSubs.length > 0 ? failedSubs.join(', ') : '—'}
                            </td>
                          ) : (
                            <td className="px-3 py-2 text-center text-xs font-semibold">
                              {r.passed ? (
                                <span className="text-emerald-700">{isBn ? 'উত্তীর্ণ' : 'Passed'}</span>
                              ) : (
                                <span className="text-rose-700">{isBn ? 'অকৃতকার্য' : 'Failed'}</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ==================== COMBINED RESULT: CREATE NAME ==================== */}
      {screen === 'comb-create' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleCreateCombined}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm"
          >
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'নতুন সমন্বিত ফলাফল' : 'New Combined Result'}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {isBn ? 'শিরোনাম (যেমন: Annual Final Combined 2026)' : 'Title'}
              </label>
              <input
                value={combName}
                onChange={(e) => setCombName(e.target.value)}
                placeholder="Annual Combined Result 2026"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শিক্ষাবর্ষ' : 'Year'}</label>
                <select
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {masterConfig.academicYears.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'বিভাগ' : 'Department'}</label>
                <select
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {masterConfig.departments.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শ্রেণি' : 'Class'}</label>
              <select
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {classOptions.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                {isBn ? 'তৈরি করুন' : 'Create Combined Name'}
              </button>
            )}
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-800">
              {isBn ? 'সমন্বিত ফলাফলের তালিকা' : 'Combined Result Definitions'} ({combinedConfigs.length})
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {combinedConfigs.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {isBn ? 'কোনো সমন্বিত ফলাফল তৈরি হয়নি।' : 'No combined results created yet.'}
                </div>
              ) : (
                combinedConfigs.map((c) => (
                  <div key={c.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{c.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {c.academicYear} · {c.className} · {c.examWeights.length} {isBn ? 'টি পরীক্ষা' : 'exams'} · {c.published ? (isBn ? 'প্রকাশিত' : 'Published') : (isBn ? 'খসড়া' : 'Draft')}
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          persistMeta(
                            {
                              combinedConfigs: combinedConfigs.filter((x) => x.id !== c.id),
                              combinedSnapshots: combinedSnapshots.filter((s) => s.combinedId !== c.id),
                            },
                            isBn ? 'মুছে ফেলা হয়েছে।' : 'Combined result deleted.'
                          )
                        }
                        className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'নাম' : 'Name'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'বছর / শ্রেণি' : 'Year / Class'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'যুক্ত পরীক্ষা' : 'Exams'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'অবস্থা' : 'Status'}</th>
                  {canEdit && <th className="text-right px-3 py-2.5 font-semibold"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {combinedConfigs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      {isBn ? 'কোনো সমন্বিত ফলাফল তৈরি হয়নি।' : 'No combined results created yet.'}
                    </td>
                  </tr>
                ) : (
                  combinedConfigs.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{c.name}</td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {c.academicYear} · {c.className}
                      </td>
                      <td className="px-3 py-2.5 text-center tabular-nums">{c.examWeights.length}</td>
                      <td className="px-3 py-2.5 text-center text-xs font-medium text-slate-600">
                        {c.published ? (isBn ? 'প্রকাশিত' : 'Published') : (isBn ? 'খসড়া' : 'Draft')}
                      </td>
                      {canEdit && (
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              persistMeta(
                                {
                                  combinedConfigs: combinedConfigs.filter((x) => x.id !== c.id),
                                  combinedSnapshots: combinedSnapshots.filter((s) => s.combinedId !== c.id),
                                },
                                isBn ? 'মুছে ফেলা হয়েছে।' : 'Combined result deleted.'
                              )
                            }
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== COMBINED RESULT: ASSIGN EXAM ==================== */}
      {screen === 'comb-assign' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-sm max-w-3xl">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {isBn ? 'সমন্বিত ফলাফল নির্বাচন করুন' : 'Select Combined Result'}
            </label>
            <select
              value={selectedCombId}
              onChange={(e) => setSelectedCombId(e.target.value)}
              className="w-full max-w-md h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              {combinedConfigs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.className} · {c.academicYear})
                </option>
              ))}
            </select>
          </div>

          {!selectedComb ? (
            <p className="text-sm text-slate-400">
              {isBn ? 'প্রথমে Create Name থেকে একটি নাম তৈরি করুন।' : 'Create a combined result name first.'}
            </p>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3 pt-1">
                <div className="w-full sm:flex-1 sm:min-w-[200px]">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {isBn ? 'পরীক্ষা যুক্ত করুন' : 'Add Exam'}
                  </label>
                  <select
                    value={addWeightExamId}
                    onChange={(e) => setAddWeightExamId(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    {examSetup.exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title} ({ex.examType})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="w-full sm:w-28">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {isBn ? 'ওয়েট (%)' : 'Weight (%)'}
                  </label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min={1}
                    max={100}
                    value={addWeightPct}
                    onChange={(e) => setAddWeightPct(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                  />
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleAddWeightRow}
                    className="h-9 px-4 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100 inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" /> {isBn ? 'যুক্ত' : 'Add'}
                  </button>
                )}
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2 font-semibold">{isBn ? 'পরীক্ষা' : 'Exam'}</th>
                    <th className="text-center px-3 py-2 font-semibold">{isBn ? 'ওয়েট (%)' : 'Weight (%)'}</th>
                    {canEdit && <th className="text-right px-3 py-2"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {weightDrafts.map((w) => (
                    <tr key={w.examId}>
                      <td className="px-4 py-2 font-medium text-slate-800">{w.examTitle}</td>
                      <td className="px-3 py-2 text-center tabular-nums font-semibold text-blue-700">
                        {w.weightPct}%
                      </td>
                      {canEdit && (
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => setWeightDrafts((p) => p.filter((x) => x.examId !== w.examId))}
                            className="p-1 rounded text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-semibold">
                    <td className="px-4 py-2 text-slate-700">{isBn ? 'মোট ওয়েট' : 'Total Weight'}</td>
                    <td className="px-3 py-2 text-center tabular-nums">
                      {weightDrafts.reduce((a, b) => a + b.weightPct, 0)}%
                    </td>
                    {canEdit && <td />}
                  </tr>
                </tbody>
              </table>
              </div>

              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveWeights}
                  className="h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {isBn ? 'অ্যাসাইন সংরক্ষণ করুন' : 'Save Assigned Exams'}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== COMBINED RESULT: CONFIGURATION ==================== */}
      {screen === 'comb-config' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-sm max-w-2xl">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {isBn ? 'সমন্বিত ফলাফল' : 'Combined Result'}
            </label>
            <select
              value={selectedCombId}
              onChange={(e) => setSelectedCombId(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              {combinedConfigs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.className} · {c.academicYear})
                </option>
              ))}
            </select>
          </div>
          {selectedComb ? (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  {isBn ? 'পাস নীতিমালা (Pass Rule)' : 'Pass Rule'}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={!canEdit || saving}
                    onClick={() => handleUpdateCombConfig('all-pass', selectedComb.published)}
                    className={`p-3.5 rounded-xl border text-left transition ${
                      selectedComb.passRule === 'all-pass'
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-200 hover:border-blue-300'
                    }`}
                  >
                    <div className="text-sm font-semibold">
                      {isBn ? 'সব পরীক্ষায় পাস বাধ্যতামূলক' : 'Pass All Exams'}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {isBn ? 'প্রতিটি যুক্ত পরীক্ষায় আলাদাভাবে পাস থাকতে হবে' : 'Student must pass every assigned exam'}
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit || saving}
                    onClick={() => handleUpdateCombConfig('combined-avg', selectedComb.published)}
                    className={`p-3.5 rounded-xl border text-left transition ${
                      selectedComb.passRule === 'combined-avg'
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-200 hover:border-blue-300'
                    }`}
                  >
                    <div className="text-sm font-semibold">
                      {isBn ? 'গড় ওয়েটেড নম্বরে পাস' : 'Combined Average Pass'}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {isBn ? 'মোট ওয়েটেড শতকরা পাসের সীমা অতিক্রম করলেই পাস' : 'Pass based on final weighted percentage'}
                    </div>
                  </button>
                </div>
              </div>
              {canEdit && (
                <label className="flex items-center gap-2.5 p-3.5 rounded-xl border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedComb.published}
                    onChange={(e) => handleUpdateCombConfig(selectedComb.passRule, e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span className="text-sm font-medium text-slate-800">
                    {isBn ? 'সমন্বিত ফলাফল প্রকাশিত (Published)' : 'Publish Combined Result'}
                  </span>
                </label>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-400">
              {isBn ? 'কোনো সমন্বিত ফলাফল তৈরি নেই।' : 'No combined result configured yet.'}
            </p>
          )}
        </div>
      )}

      {/* ==================== COMBINED RESULT: PROCESS ==================== */}
      {(screen === 'comb-result-process' || screen === 'comb-merit-process') && (
        <>
          {renderCombinedPicker()}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900">
                {selectedComb ? `${selectedComb.name} (${selectedComb.className} · ${shift} - ${section})` : '—'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {selectedComb
                  ? selectedComb.examWeights.map((w) => `${w.examTitle} (${w.weightPct}%)`).join(' + ') ||
                    (isBn ? 'কোনো পরীক্ষা অ্যাসাইন করা হয়নি' : 'No exams assigned yet')
                  : ''}
              </p>
            </div>
            {canEdit && selectedComb && (
              <button
                type="button"
                disabled={saving}
                onClick={handleProcessCombined}
                className="h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${saving ? 'animate-spin' : ''}`} />
                {saving
                  ? isBn
                    ? 'প্রসেস হচ্ছে...'
                    : 'Processing...'
                  : screen === 'comb-merit-process'
                    ? isBn
                      ? 'মেধাক্রম প্রসেস করুন'
                      : 'Process Merit List'
                    : isBn
                      ? 'ফলাফল প্রসেস করুন'
                      : 'Process Combined Result'}
              </button>
            )}
          </div>
          {activeSnapshot && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
                <div className="text-xs text-slate-500">{isBn ? 'অংশগ্রহণ' : 'Appeared'}</div>
                <div className="text-2xl font-bold tabular-nums mt-1">{activeSnapshot.summary.totalAppeared}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
                <div className="text-xs text-slate-500">{isBn ? 'উত্তীর্ণ' : 'Passed'}</div>
                <div className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">{activeSnapshot.summary.passedCount}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
                <div className="text-xs text-slate-500">{isBn ? 'অকৃতকার্য' : 'Failed'}</div>
                <div className="text-2xl font-bold text-rose-700 tabular-nums mt-1">{activeSnapshot.summary.failedCount}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
                <div className="text-xs text-slate-500">{isBn ? 'পাসের হার' : 'Pass Rate'}</div>
                <div className="text-2xl font-bold text-blue-700 tabular-nums mt-1">{activeSnapshot.summary.passRate}%</div>
              </div>
            </div>
          )}
        </>
      )}

      {/* ==================== COMBINED RESULT: REPORTS ==================== */}
      {(screen === 'comb-rep-merit-list' ||
        screen === 'comb-rep-fail-list' ||
        screen === 'comb-rep-tabulation' ||
        screen === 'comb-rep-marksheet') && (
        <>
          {renderCombinedPicker()}
          {!activeSnapshot ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-slate-500 text-sm">
              {isBn
                ? 'এই শাখার সমন্বিত ফলাফল এখনও প্রসেস করা হয়নি। প্রথমে Process → Result Process চালান।'
                : 'No processed combined result snapshot for this shift/section yet.'}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {institute.name} — {activeSnapshot.combinedName}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {activeSnapshot.className} · {activeSnapshot.shift} · {activeSnapshot.section}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      const rows =
                        screen === 'comb-rep-merit-list'
                          ? activeSnapshot.rows
                              .filter((r) => r.passed)
                              .sort((a, b) => a.meritPosition - b.meritPosition)
                          : screen === 'comb-rep-fail-list'
                            ? activeSnapshot.rows.filter((r) => !r.passed)
                            : activeSnapshot.rows;
                      downloadCsv(
                        `${screen}_${activeSnapshot.className}_${section}.csv`,
                        [
                          'Rank',
                          'Roll',
                          'ID',
                          'Name',
                          ...activeSnapshot.examWeights.map((w) => `${w.examTitle} (${w.weightPct}%)`),
                          'Weighted Total',
                          'Percentage',
                          'GPA',
                          'Grade',
                          'Status',
                        ],
                        rows.map((r) => [
                          r.meritPosition || '-',
                          r.roll,
                          r.studentCode,
                          r.name,
                          ...r.examScores.map((es) => es.weightedObtained),
                          r.weightedTotal,
                          `${r.percentage}%`,
                          r.gpa.toFixed(2),
                          r.letterGrade,
                          r.passed ? 'Pass' : 'Fail',
                        ])
                      );
                    }}
                    className="h-9 sm:h-8 px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="h-9 sm:h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
                  </button>
                </div>
              </div>
              {/* Mobile Cards */}
              <div className="md:hidden print:hidden divide-y divide-slate-100">
                {(screen === 'comb-rep-merit-list'
                  ? activeSnapshot.rows
                      .filter((r) => r.passed)
                      .sort((a, b) => a.meritPosition - b.meritPosition)
                  : screen === 'comb-rep-fail-list'
                    ? activeSnapshot.rows.filter((r) => !r.passed)
                    : activeSnapshot.rows
                ).map((r) => (
                  <div key={r.studentId} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          <span className="text-blue-700 mr-1.5 tabular-nums">
                            {r.meritPosition ? `#${r.meritPosition}` : '—'}
                          </span>
                          {r.name}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {isBn ? 'রোল' : 'Roll'} {r.roll} · {r.studentCode}
                        </p>
                      </div>
                      <span className={`text-sm font-bold shrink-0 ${r.passed ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {r.letterGrade}
                      </span>
                    </div>
                    {screen === 'comb-rep-tabulation' && r.examScores.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-600">
                        {r.examScores.map((es) => (
                          <span key={es.examId} className="bg-slate-50 border border-slate-200 rounded px-2 py-0.5 tabular-nums">
                            {es.examTitle}: {es.weightedObtained}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-semibold">{r.weightedTotal} / {r.weightedFull}</span>
                        <span>{r.percentage}%</span>
                        <span className="font-semibold">GPA {r.gpa.toFixed(2)}</span>
                      </div>
                      {screen === 'comb-rep-marksheet' && (
                        <button
                          type="button"
                          onClick={() => setSelectedCombStudent(r)}
                          className="h-8 px-3 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-medium"
                        >
                          {isBn ? 'দেখুন' : 'View'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block print:block overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'মেধা' : 'Rank'}</th>
                      <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'রোল' : 'Roll'}</th>
                      <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'নাম' : 'Name'}</th>
                      {screen === 'comb-rep-tabulation' &&
                        activeSnapshot.examWeights.map((w) => (
                          <th key={w.examId} className="text-center px-2.5 py-2.5 font-semibold">
                            {w.examTitle} ({w.weightPct}%)
                          </th>
                        ))}
                      <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'মোট (ওয়েটেড)' : 'Weighted'}</th>
                      <th className="text-center px-2.5 py-2.5 font-semibold">%</th>
                      <th className="text-center px-2.5 py-2.5 font-semibold">GPA</th>
                      <th className="text-center px-2.5 py-2.5 font-semibold">Grade</th>
                      {screen === 'comb-rep-marksheet' && (
                        <th className="text-right px-3 py-2.5 font-semibold print:hidden">
                          {isBn ? 'মার্কশিট' : 'Transcript'}
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(screen === 'comb-rep-merit-list'
                      ? activeSnapshot.rows
                          .filter((r) => r.passed)
                          .sort((a, b) => a.meritPosition - b.meritPosition)
                      : screen === 'comb-rep-fail-list'
                        ? activeSnapshot.rows.filter((r) => !r.passed)
                        : activeSnapshot.rows
                    ).map((r) => (
                      <tr key={r.studentId} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 text-center font-bold text-blue-700 tabular-nums">
                          {r.meritPosition ? `#${r.meritPosition}` : '—'}
                        </td>
                        <td className="px-3 py-2 tabular-nums font-medium">{r.roll}</td>
                        <td className="px-3 py-2 font-medium text-slate-900">{r.name}</td>
                        {screen === 'comb-rep-tabulation' &&
                          r.examScores.map((es) => (
                            <td key={es.examId} className="px-2.5 py-2 text-center tabular-nums text-slate-700">
                              {es.weightedObtained}
                            </td>
                          ))}
                        <td className="px-3 py-2 text-center tabular-nums font-semibold">
                          {r.weightedTotal} / {r.weightedFull}
                        </td>
                        <td className="px-2.5 py-2 text-center tabular-nums">{r.percentage}%</td>
                        <td className="px-2.5 py-2 text-center tabular-nums font-semibold">{r.gpa.toFixed(2)}</td>
                        <td
                          className={`px-2.5 py-2 text-center font-bold ${
                            r.passed ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {r.letterGrade}
                        </td>
                        {screen === 'comb-rep-marksheet' && (
                          <td className="px-3 py-2 text-right print:hidden">
                            <button
                              type="button"
                              onClick={() => setSelectedCombStudent(r)}
                              className="h-7 px-2.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-medium"
                            >
                              {isBn ? 'দেখুন' : 'View'}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Individual Combined Mark Sheet Modal */}
      {selectedCombStudent && activeSnapshot && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 print:p-0">
          <div className="ip-anim-modal bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[90dvh] overflow-y-auto print:max-h-none print:overflow-visible p-4 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-4">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">{institute.name}</h3>
                <p className="text-xs text-slate-500">{institute.address}</p>
                <p className="text-sm font-semibold text-blue-700 mt-1">
                  {activeSnapshot.combinedName} — {isBn ? 'সমন্বিত মার্কশিট' : 'Combined Transcript'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCombStudent(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 shrink-0 print:hidden"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-200">
              <div>
                <span className="text-slate-500 block">{isBn ? 'নাম' : 'Name'}</span>
                <span className="font-semibold text-slate-900">{selectedCombStudent.name}</span>
              </div>
              <div>
                <span className="text-slate-500 block">{isBn ? 'রোল' : 'Roll'}</span>
                <span className="font-semibold tabular-nums">{selectedCombStudent.roll}</span>
              </div>
              <div>
                <span className="text-slate-500 block">{isBn ? 'শ্রেণি / শাখা' : 'Class / Sec'}</span>
                <span className="font-semibold">
                  {activeSnapshot.className} ({activeSnapshot.section})
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">{isBn ? 'মেধাক্রম' : 'Merit Rank'}</span>
                <span className="font-bold text-blue-700 tabular-nums">
                  {selectedCombStudent.meritPosition ? `#${selectedCombStudent.meritPosition}` : '—'}
                </span>
              </div>
            </div>

            <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full text-xs border-collapse border border-slate-300">
              <thead className="bg-slate-50">
                <tr>
                  <th className="border border-slate-300 px-3 py-2 text-left">{isBn ? 'পরীক্ষা' : 'Exam'}</th>
                  <th className="border border-slate-300 px-2 py-2 text-center">Weight</th>
                  <th className="border border-slate-300 px-2 py-2 text-center">Raw Marks</th>
                  <th className="border border-slate-300 px-2 py-2 text-center">Weighted</th>
                  <th className="border border-slate-300 px-2 py-2 text-center">GPA</th>
                  <th className="border border-slate-300 px-2 py-2 text-center">Grade</th>
                </tr>
              </thead>
              <tbody>
                {selectedCombStudent.examScores.map((es) => (
                  <tr key={es.examId}>
                    <td className="border border-slate-300 px-3 py-2 font-medium">{es.examTitle}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">{es.weightPct}%</td>
                    <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">
                      {es.totalObtained} / {es.totalFull}
                    </td>
                    <td className="border border-slate-300 px-2 py-2 text-center tabular-nums font-semibold">
                      {es.weightedObtained} / {es.weightedFull}
                    </td>
                    <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">{es.gpa.toFixed(2)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center font-semibold">{es.letterGrade}</td>
                  </tr>
                ))}
                <tr className="bg-blue-50/70 font-bold">
                  <td colSpan={3} className="border border-slate-300 px-3 py-2 text-right">
                    {isBn ? 'চূড়ান্ত ফলাফল' : 'Final Combined'}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-center tabular-nums text-blue-800">
                    {selectedCombStudent.weightedTotal} / {selectedCombStudent.weightedFull} ({selectedCombStudent.percentage}%)
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-center tabular-nums text-blue-800">
                    {selectedCombStudent.gpa.toFixed(2)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-center text-blue-800">
                    {selectedCombStudent.letterGrade}
                  </td>
                </tr>
              </tbody>
            </table>
            </div>

            <div className="flex justify-end gap-2 pt-2 print:hidden">
              <button
                type="button"
                onClick={() => setSelectedCombStudent(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {isBn ? 'বন্ধ করুন' : 'Close'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট করুন' : 'Print Transcript'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
