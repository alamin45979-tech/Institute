import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  CalendarRange,
  CheckCircle2,
  Clock,
  Network,
  Plus,
  Save,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Trash2,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import { saveExamSetupMeta } from '../services/examService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ClassTestMappingItem,
  ExamAdditionalAssessmentItem,
  ExamClassAssignment,
  ExamCodeItem,
  ExamDateConfigItem,
  ExamGeneralConfigRule,
  ExamGraceMarkConfig,
  ExamManualAttendanceItem,
  ExamMarkConfigItem,
  ExamSetupPayload,
  ExamType,
  Institute,
  InstituteStats,
  StudentRecord,
  SubjectsPayload,
} from '../types/portal';

export type ExamSettingScreen =
  | 'ct-assign'
  | 'sem-exam-assign'
  | 'sem-exam-code'
  | 'sem-ct-mapping'
  | 'sem-exam-configure'
  | 'sem-mark-configure'
  | 'sem-add-attendance'
  | 'sem-add-cocurricular'
  | 'sem-exam-date'
  | 'sem-manual-att'
  | 'sem-grace-mark';

interface ExamSettingsSuiteProps {
  screen: ExamSettingScreen;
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

const EXAM_TYPES: ExamType[] = [
  'Class Test',
  'Half-Yearly',
  'Annual / Final',
  'Pre-Test',
  'In-Course',
];

const COCURRICULAR_GRADES = ['A+', 'A', 'A-', 'B', 'C', 'D'];

export const ExamSettingsSuite: React.FC<ExamSettingsSuiteProps> = ({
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
}) => {
  const { lang } = useLanguage();
  const isBn = lang === 'bn';

  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
  const defaultDept = masterConfig.departments[0] || 'School';
  const defaultClass = masterConfig.classes[0] || 'Six';
  const defaultShift = masterConfig.shifts[0] || 'Day';
  const defaultSection = masterConfig.sections[0] || 'A';

  const isCtScreen = screen === 'ct-assign';
  const filteredExams = useMemo(() => {
    if (isCtScreen) {
      const cts = examSetup.exams.filter((e) => e.examType === 'Class Test');
      return cts.length > 0 ? cts : examSetup.exams;
    }
    const sems = examSetup.exams.filter((e) => e.examType !== 'Class Test');
    return sems.length > 0 ? sems : examSetup.exams;
  }, [examSetup.exams, isCtScreen]);

  const ctExams = useMemo(
    () => examSetup.exams.filter((e) => e.examType === 'Class Test'),
    [examSetup.exams]
  );
  const semExams = useMemo(
    () => examSetup.exams.filter((e) => e.examType !== 'Class Test'),
    [examSetup.exams]
  );

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setFeedback(null);
  }, [screen]);

  const persistPatch = async (patch: Partial<ExamSetupPayload>, msg: string) => {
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
        text: err instanceof Error ? err.message : 'Unable to save exam settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Shared filter state
  const [selectedExamId, setSelectedExamId] = useState<string>(filteredExams[0]?.id || '');
  useEffect(() => {
    if (filteredExams.length > 0 && !filteredExams.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(filteredExams[0].id);
    }
  }, [filteredExams, selectedExamId]);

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

  // 1. Exam Assign state
  const [assignSections, setAssignSections] = useState<string[]>([defaultSection]);
  const assignments = examSetup.examAssignments || [];
  const visibleAssignments = useMemo(() => {
    const allowedIds = new Set(filteredExams.map((e) => e.id));
    return assignments.filter((a) => allowedIds.has(a.examId));
  }, [assignments, filteredExams]);

  const handleToggleAssignSection = (sec: string) => {
    setAssignSections((prev) =>
      prev.includes(sec) ? prev.filter((s) => s !== sec) : [...prev, sec]
    );
  };

  const handleAddAssignment = async () => {
    if (!selectedExamId) {
      setFeedback({ type: 'error', text: isBn ? 'একটি পরীক্ষা নির্বাচন করুন।' : 'Select an exam first.' });
      return;
    }
    const chosenSecs = assignSections.length > 0 ? assignSections : [defaultSection];
    const row: ExamClassAssignment = {
      id: `asg_${Date.now().toString(36)}`,
      examId: selectedExamId,
      academicYear,
      department,
      className,
      shift,
      sections: chosenSecs,
      active: true,
    };
    const filtered = assignments.filter(
      (a) =>
        !(
          a.examId === selectedExamId &&
          a.academicYear === academicYear &&
          a.className === className &&
          a.shift === shift
        )
    );
    await persistPatch(
      { examAssignments: [row, ...filtered] },
      isBn ? 'পরীক্ষা সফলভাবে অ্যাসাইন করা হয়েছে।' : 'Exam assignment saved successfully.'
    );
  };

  const handleDeleteAssignment = async (id: string) => {
    await persistPatch(
      { examAssignments: assignments.filter((a) => a.id !== id) },
      isBn ? 'অ্যাসাইনমেন্ট মুছে ফেলা হয়েছে।' : 'Assignment removed.'
    );
  };

  // 2. Exam Code state
  const examCodes = examSetup.examCodes || [];
  const [codeValue, setCodeValue] = useState('');
  const [codeLabel, setCodeLabel] = useState('');
  const [codeType, setCodeType] = useState<ExamType>('Half-Yearly');
  const [codeSerial, setCodeSerial] = useState('1');

  const handleAddExamCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeValue.trim() || !codeLabel.trim()) {
      setFeedback({ type: 'error', text: isBn ? 'কোড ও নাম পূরণ করুন।' : 'Enter both code and label.' });
      return;
    }
    const item: ExamCodeItem = {
      id: `ec_${Date.now().toString(36)}`,
      code: codeValue.trim().toUpperCase(),
      label: codeLabel.trim(),
      examType: codeType,
      serial: Number(codeSerial) || examCodes.length + 1,
      active: true,
    };
    await persistPatch(
      { examCodes: [...examCodes, item].sort((a, b) => a.serial - b.serial) },
      isBn ? 'পরীক্ষা কোড সংরক্ষণ হয়েছে।' : 'Exam code added.'
    );
    setCodeValue('');
    setCodeLabel('');
    setCodeSerial(String(examCodes.length + 2));
  };

  // 3. Class Test Mapping state
  const ctMappings = examSetup.ctMappings || [];
  const [mapSemId, setMapSemId] = useState(semExams[0]?.id || examSetup.exams[0]?.id || '');
  const [mapCtIds, setMapCtIds] = useState<string[]>([]);
  const [mapWeight, setMapWeight] = useState('20');
  const [mapMode, setMapMode] = useState<'best' | 'average' | 'sum'>('average');

  const handleToggleCtId = (id: string) => {
    setMapCtIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSaveCtMapping = async () => {
    if (!mapSemId || mapCtIds.length === 0) {
      setFeedback({
        type: 'error',
        text: isBn ? 'সেমিস্টার পরীক্ষা ও অন্তত একটি ক্লাস টেস্ট নির্বাচন করুন।' : 'Select a semester exam and at least one Class Test.',
      });
      return;
    }
    const nextItem: ClassTestMappingItem = {
      id: `ctm_${Date.now().toString(36)}`,
      semesterExamId: mapSemId,
      className,
      classTestExamIds: mapCtIds,
      weightPct: Math.max(0, Math.min(100, Number(mapWeight) || 20)),
      countMode: mapMode,
      active: true,
    };
    const nextList = ctMappings.filter(
      (m) => !(m.semesterExamId === mapSemId && m.className === className)
    );
    await persistPatch(
      { ctMappings: [nextItem, ...nextList] },
      isBn ? 'ক্লাস টেস্ট ম্যাপিং সংরক্ষিত হয়েছে।' : 'Class Test mapping saved.'
    );
  };

  // 4. Exam Configure state
  const currentExamConfig: ExamGeneralConfigRule = useMemo(() => {
    const saved = examSetup.examConfigs?.[selectedExamId];
    const term = examSetup.exams.find((e) => e.id === selectedExamId);
    return (
      saved || {
        examId: selectedExamId,
        passMode: term?.passMode || 'total',
        roundingMode: 'round',
        fourthSubjectBonus: true,
        fourthSubjectMinGpa: 2.0,
        includeAttendanceMark: false,
        includeCocurricular: false,
        published: Boolean(term?.published),
      }
    );
  }, [examSetup.examConfigs, examSetup.exams, selectedExamId]);

  const [cfgDraft, setCfgDraft] = useState<ExamGeneralConfigRule>(currentExamConfig);
  useEffect(() => {
    setCfgDraft(currentExamConfig);
  }, [currentExamConfig]);

  const handleSaveExamConfigure = async () => {
    if (!selectedExamId) return;
    const nextConfigs = {
      ...(examSetup.examConfigs || {}),
      [selectedExamId]: { ...cfgDraft, examId: selectedExamId },
    };
    const nextExams = examSetup.exams.map((ex) =>
      ex.id === selectedExamId
        ? { ...ex, passMode: cfgDraft.passMode, published: cfgDraft.published }
        : ex
    );
    await persistPatch(
      { examConfigs: nextConfigs, exams: nextExams },
      isBn ? 'পরীক্ষার কনফিগারেশন আপডেট হয়েছে।' : 'Exam configuration updated.'
    );
  };

  // 5. Mark Configure state
  const candidateSubjects = useMemo(() => {
    const activeSubs = subjectsConfig.items.filter((s) => s.active);
    const deptSubs = activeSubs.filter((s) => s.department === department);
    return deptSubs.length > 0 ? deptSubs : activeSubs;
  }, [subjectsConfig.items, department]);

  const [markDrafts, setMarkDrafts] = useState<Record<string, ExamMarkConfigItem>>({});

  useEffect(() => {
    if (screen !== 'sem-mark-configure') return;
    const savedList = (examSetup.markConfigs || []).filter(
      (m) => m.examId === selectedExamId && m.className === className
    );
    const savedMap = new Map(savedList.map((m) => [m.subjectId, m]));
    const next: Record<string, ExamMarkConfigItem> = {};
    for (const sub of candidateSubjects) {
      const existing = savedMap.get(sub.id);
      if (existing) {
        next[sub.id] = existing;
      } else {
        const full = sub.fullMarks || 100;
        const pass = sub.passMarks || Math.round(full * 0.33);
        const wMax = full >= 100 ? 70 : full;
        const mMax = full >= 100 ? 30 : 0;
        next[sub.id] = {
          id: `mc_${selectedExamId}_${className}_${sub.id}`,
          examId: selectedExamId,
          className,
          subjectId: sub.id,
          subjectCode: sub.code,
          subjectName: sub.name,
          writtenMax: wMax,
          writtenPass: Math.floor(wMax * 0.33),
          mcqMax: mMax,
          mcqPass: Math.floor(mMax * 0.33),
          practicalMax: 0,
          practicalPass: 0,
          ctMax: 0,
          fullMarks: full,
          passMarks: pass,
          passMode: 'total',
        };
      }
    }
    setMarkDrafts(next);
  }, [screen, selectedExamId, className, candidateSubjects, examSetup.markConfigs]);

  const updateMarkDraftField = (
    subId: string,
    field: keyof ExamMarkConfigItem,
    value: number | 'total' | 'component'
  ) => {
    setMarkDrafts((prev) => {
      const row = prev[subId];
      if (!row) return prev;
      const updated = { ...row, [field]: value };
      if (
        field === 'writtenMax' ||
        field === 'mcqMax' ||
        field === 'practicalMax' ||
        field === 'ctMax'
      ) {
        updated.fullMarks =
          Number(updated.writtenMax) +
          Number(updated.mcqMax) +
          Number(updated.practicalMax) +
          Number(updated.ctMax);
      }
      return { ...prev, [subId]: updated };
    });
  };

  const handleSaveMarkConfigure = async () => {
    const others = (examSetup.markConfigs || []).filter(
      (m) => !(m.examId === selectedExamId && m.className === className)
    );
    const updatedRows = Object.values(markDrafts);
    await persistPatch(
      { markConfigs: [...others, ...updatedRows] },
      isBn ? 'বিষয়ভিত্তিক নম্বর বণ্টন সংরক্ষিত হয়েছে।' : 'Subject mark configuration saved.'
    );
  };

  // 6. Additional Assessment & Manual Attendance roster
  const sectionStudents = useMemo(() => {
    return students
      .filter(
        (s) =>
          s.status === 'active' &&
          s.className === className &&
          s.shift === shift &&
          s.section === section
      )
      .sort((a, b) => (Number(a.roll) || 999999) - (Number(b.roll) || 999999));
  }, [students, className, shift, section]);

  const assessmentKind: 'attendance' | 'cocurricular' =
    screen === 'sem-add-cocurricular' ? 'cocurricular' : 'attendance';

  const [addMaxMarks, setAddMaxMarks] = useState('10');
  const [addScores, setAddScores] = useState<
    Record<string, { score: string; grade: string; note: string }>
  >({});

  useEffect(() => {
    if (screen !== 'sem-add-attendance' && screen !== 'sem-add-cocurricular') return;
    const saved = (examSetup.additionalAssessments || []).find(
      (a) =>
        a.examId === selectedExamId &&
        a.className === className &&
        a.shift === shift &&
        a.section === section &&
        a.kind === assessmentKind
    );
    setAddMaxMarks(String(saved?.maxMarks ?? 10));
    const map: Record<string, { score: string; grade: string; note: string }> = {};
    for (const st of sectionStudents) {
      const rec = saved?.records?.[st.id];
      map[st.id] = {
        score: rec ? String(rec.score) : '',
        grade: rec?.grade || 'A',
        note: rec?.note || '',
      };
    }
    setAddScores(map);
  }, [
    screen,
    selectedExamId,
    className,
    shift,
    section,
    assessmentKind,
    sectionStudents,
    examSetup.additionalAssessments,
  ]);

  const handleSaveAdditionalAssessment = async () => {
    const maxM = Math.max(1, Number(addMaxMarks) || 10);
    const records: Record<string, { score: number; grade?: string; note?: string }> = {};
    for (const st of sectionStudents) {
      const d = addScores[st.id];
      if (!d) continue;
      const numeric = Math.max(0, Math.min(maxM, Number(d.score) || 0));
      records[st.id] = {
        score: numeric,
        grade: assessmentKind === 'cocurricular' ? d.grade : undefined,
        note: d.note.trim() || undefined,
      };
    }
    const item: ExamAdditionalAssessmentItem = {
      id: `add_${assessmentKind}_${selectedExamId}_${className}_${shift}_${section}`,
      examId: selectedExamId,
      className,
      shift,
      section,
      kind: assessmentKind,
      maxMarks: maxM,
      records,
    };
    const others = (examSetup.additionalAssessments || []).filter((a) => a.id !== item.id);
    await persistPatch(
      { additionalAssessments: [...others, item] },
      assessmentKind === 'attendance'
        ? isBn
          ? 'হাজিরা নম্বর সংরক্ষিত হয়েছে।'
          : 'Attendance assessment marks saved.'
        : isBn
          ? 'সহ-শিক্ষা কার্যক্রম মূল্যায়ন সংরক্ষিত হয়েছে।'
          : 'Co-curricular assessment saved.'
    );
  };

  // 7. Exam Date Configure
  const dateConfigs = examSetup.examDateConfigs || [];
  const [dateStart, setDateStart] = useState(`${defaultYear}-06-15`);
  const [dateEnd, setDateEnd] = useState(`${defaultYear}-06-30`);
  const [datePublish, setDatePublish] = useState(`${defaultYear}-07-10`);
  const [dateWorkingDays, setDateWorkingDays] = useState('90');
  const [dateRemark, setDateRemark] = useState('');

  const handleSaveDateConfig = async () => {
    if (!selectedExamId) return;
    const item: ExamDateConfigItem = {
      id: `edc_${selectedExamId}_${className}`,
      examId: selectedExamId,
      className,
      startDate: dateStart,
      endDate: dateEnd,
      publishDate: datePublish,
      workingDays: Math.max(0, Number(dateWorkingDays) || 0),
      remark: dateRemark.trim(),
    };
    const others = dateConfigs.filter((d) => d.id !== item.id);
    await persistPatch(
      { examDateConfigs: [item, ...others] },
      isBn ? 'পরীক্ষার তারিখ কনফিগারেশন সংরক্ষিত হয়েছে।' : 'Exam date configuration saved.'
    );
  };

  // 8. Manual Attendance Count
  const [totalWorkingDays, setTotalWorkingDays] = useState('90');
  const [attCounts, setAttCounts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (screen !== 'sem-manual-att') return;
    const saved = (examSetup.manualAttendanceCounts || []).find(
      (m) =>
        m.examId === selectedExamId &&
        m.className === className &&
        m.shift === shift &&
        m.section === section
    );
    setTotalWorkingDays(String(saved?.totalWorkingDays ?? 90));
    const next: Record<string, string> = {};
    for (const st of sectionStudents) {
      const val = saved?.counts?.[st.id];
      next[st.id] = val !== undefined ? String(val) : '';
    }
    setAttCounts(next);
  }, [
    screen,
    selectedExamId,
    className,
    shift,
    section,
    sectionStudents,
    examSetup.manualAttendanceCounts,
  ]);

  const handleSaveManualAtt = async () => {
    const totalDays = Math.max(1, Number(totalWorkingDays) || 90);
    const counts: Record<string, number> = {};
    for (const st of sectionStudents) {
      counts[st.id] = Math.max(0, Math.min(totalDays, Number(attCounts[st.id]) || 0));
    }
    const item: ExamManualAttendanceItem = {
      id: `mac_${selectedExamId}_${className}_${shift}_${section}`,
      examId: selectedExamId,
      className,
      shift,
      section,
      totalWorkingDays: totalDays,
      counts,
    };
    const others = (examSetup.manualAttendanceCounts || []).filter((m) => m.id !== item.id);
    await persistPatch(
      { manualAttendanceCounts: [...others, item] },
      isBn ? 'ম্যানুয়াল হাজিরা গণনা সংরক্ষিত হয়েছে।' : 'Manual attendance counts saved.'
    );
  };

  // 9. Grace Mark Config
  const graceConfigs = examSetup.graceMarkConfigs || [];
  const [gracePerSub, setGracePerSub] = useState('3');
  const [graceMaxSubs, setGraceMaxSubs] = useState('2');
  const [graceMaxTotal, setGraceMaxTotal] = useState('5');
  const [graceActive, setGraceActive] = useState(true);

  const handleSaveGraceConfig = async () => {
    if (!selectedExamId) return;
    const item: ExamGraceMarkConfig = {
      id: `gmc_${selectedExamId}_${className}`,
      examId: selectedExamId,
      className,
      maxGracePerSubject: Math.max(0, Number(gracePerSub) || 0),
      maxSubjectsForGrace: Math.max(0, Number(graceMaxSubs) || 0),
      maxTotalGrace: Math.max(0, Number(graceMaxTotal) || 0),
      active: graceActive,
    };
    const others = graceConfigs.filter((g) => g.id !== item.id);
    await persistPatch(
      { graceMarkConfigs: [item, ...others] },
      isBn ? 'গ্রেস মার্ক নীতিমালা সংরক্ষিত হয়েছে।' : 'Grace mark rule saved.'
    );
  };

  const getExamTitle = (id: string) =>
    examSetup.exams.find((e) => e.id === id)?.title || id;

  const headerMeta: Record<ExamSettingScreen, { title: string; subtitle: string; icon: React.ReactNode }> = {
    'ct-assign': {
      title: isBn ? 'ক্লাস টেস্ট অ্যাসাইন (Assign Class Test)' : 'Assign Class Test',
      subtitle: isBn
        ? 'শিক্ষাবর্ষ, শ্রেণি, শিফট ও শাখায় ক্লাস টেস্ট নির্ধারণ করুন'
        : 'Assign Class Test terms to academic year, class, shift, and sections',
      icon: <Network className="w-5 h-5 text-blue-600" />,
    },
    'sem-exam-assign': {
      title: isBn ? 'সেমিস্টার পরীক্ষা অ্যাসাইন (Exam Assign)' : 'Semester Exam Assign',
      subtitle: isBn
        ? 'কোন শ্রেণি ও শাখায় কোন সেমিস্টার পরীক্ষা অনুষ্ঠিত হবে তা নির্ধারণ করুন'
        : 'Map semester exams to departments, classes, shifts, and sections',
      icon: <Network className="w-5 h-5 text-blue-600" />,
    },
    'sem-exam-code': {
      title: isBn ? 'পরীক্ষা কোড (Exam Code)' : 'Exam Code Setup',
      subtitle: isBn
        ? 'রিপোর্ট ও টেবুলেশন শীটের জন্য সংক্ষিপ্ত পরীক্ষা কোড ও ক্রমিক নির্ধারণ করুন'
        : 'Define short exam codes and display order for mark sheets and tabulation',
      icon: <Tags className="w-5 h-5 text-blue-600" />,
    },
    'sem-ct-mapping': {
      title: isBn ? 'ক্লাস টেস্ট ম্যাপিং (Class Test Mapping)' : 'Class Test Mapping',
      subtitle: isBn
        ? 'সেমিস্টার পরীক্ষার সাথে ক্লাস টেস্টের নম্বর শতকরা হারে যুক্ত করুন'
        : 'Link Class Test scores to a Semester exam with weight percentage and calculation rule',
      icon: <ArrowLeftRight className="w-5 h-5 text-blue-600" />,
    },
    'sem-exam-configure': {
      title: isBn ? 'পরীক্ষা কনফিগার (Exam Configure)' : 'Exam Configure',
      subtitle: isBn
        ? 'পাস নিয়ম, রাউন্ডিং, ৪র্থ বিষয় বোনাস ও প্রকাশনা সেটিংস নিয়ন্ত্রণ করুন'
        : 'Configure pass mode, rounding rules, 4th subject bonus, and publication status',
      icon: <Wrench className="w-5 h-5 text-blue-600" />,
    },
    'sem-mark-configure': {
      title: isBn ? 'নম্বর কনফিগার (Mark Configure)' : 'Subject Mark Configure',
      subtitle: isBn
        ? 'বিষয়ভিত্তিক লিখিত, MCQ, ব্যবহারিক ও সিটি সর্বোচ্চ এবং পাস নম্বর নির্ধারণ করুন'
        : 'Set Written, MCQ, Practical, and CT full & pass marks per subject',
      icon: <SlidersHorizontal className="w-5 h-5 text-blue-600" />,
    },
    'sem-add-attendance': {
      title: isBn ? 'অতিরিক্ত মূল্যায়ন — হাজিরা (Attendance Marks)' : 'Additional Assessment — Attendance',
      subtitle: isBn
        ? 'শাখা ভিত্তিক শিক্ষার্থীদের উপস্থিতির নম্বর এন্ট্রি করুন'
        : 'Enter attendance evaluation marks for each student in a section',
      icon: <Clock className="w-5 h-5 text-blue-600" />,
    },
    'sem-add-cocurricular': {
      title: isBn ? 'অতিরিক্ত মূল্যায়ন — সহ-শিক্ষা কার্যক্রম' : 'Additional Assessment — Co-Curricular Activities',
      subtitle: isBn
        ? 'ক্রীড়া, সংস্কৃতি ও শৃঙ্খলার নম্বর ও গ্রেড এন্ট্রি করুন'
        : 'Record co-curricular scores, grades, and teacher remarks per student',
      icon: <Sparkles className="w-5 h-5 text-blue-600" />,
    },
    'sem-exam-date': {
      title: isBn ? 'পরীক্ষার তারিখ কনফিগার (Exam Date Configure)' : 'Exam Date Configure',
      subtitle: isBn
        ? 'শুরু, শেষ, ফলাফল প্রকাশের তারিখ ও মোট কর্মদিবস নির্ধারণ করুন'
        : 'Set start, end, result publish dates, and total working days per exam',
      icon: <CalendarRange className="w-5 h-5 text-blue-600" />,
    },
    'sem-manual-att': {
      title: isBn ? 'ম্যানুয়াল হাজিরা গণনা (Manual Attendance Count)' : 'Manual Attendance Count',
      subtitle: isBn
        ? 'মার্কশিটে প্রদর্শনের জন্য মোট কর্মদিবস ও উপস্থিত দিন লিখুন'
        : 'Enter total working days and present days per student for report cards',
      icon: <Clock className="w-5 h-5 text-blue-600" />,
    },
    'sem-grace-mark': {
      title: isBn ? 'গ্রেস মার্ক কনফিগ (Grace Mark Config)' : 'Grace Mark Configuration',
      subtitle: isBn
        ? 'ফলাফল প্রসেসিং-এর সময় সর্বোচ্চ গ্রেস মার্ক নীতিমালা নির্ধারণ করুন'
        : 'Define maximum grace marks per subject, max subjects, and total cap',
      icon: <TrendingUp className="w-5 h-5 text-blue-600" />,
    },
  };

  const meta = headerMeta[screen];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex items-start gap-3.5 shadow-sm">
        <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
          {meta.icon}
        </div>
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900">{meta.title}</h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{meta.subtitle}</p>
        </div>
      </div>

      {feedback && (
        <div
          className={`ip-anim-toast rounded-xl px-4 py-3 text-sm flex items-center gap-2 border ${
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

      {/* 1. EXAM ASSIGN (CT & Semester) */}
      {(screen === 'ct-assign' || screen === 'sem-exam-assign') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'নতুন অ্যাসাইনমেন্ট' : 'Assign Exam to Class'}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {isBn ? 'পরীক্ষা নির্বাচন করুন' : 'Select Exam'}
                </label>
                <select
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {filteredExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title} ({ex.examType})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {isBn ? 'শিক্ষাবর্ষ' : 'Academic Year'}
                  </label>
                  <select
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    {masterConfig.academicYears.map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {isBn ? 'বিভাগ / উইং' : 'Department'}
                  </label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    {masterConfig.departments.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {isBn ? 'শ্রেণি' : 'Class'}
                  </label>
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
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {isBn ? 'শিফট' : 'Shift'}
                  </label>
                  <select
                    value={shift}
                    onChange={(e) => setShift(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    {masterConfig.shifts.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  {isBn ? 'শাখাসমূহ নির্বাচন করুন' : 'Sections'}
                </label>
                <div className="flex flex-wrap gap-2">
                  {masterConfig.sections.map((sec) => {
                    const checked = assignSections.includes(sec);
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => handleToggleAssignSection(sec)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                          checked
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 text-slate-700 border-slate-300 hover:border-blue-400'
                        }`}
                      >
                        {sec}
                      </button>
                    );
                  })}
                </div>
              </div>
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleAddAssignment}
                  className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  {saving ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : (isBn ? 'অ্যাসাইন সংরক্ষণ করুন' : 'Save Assignment')}
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? 'অ্যাসাইনকৃত তালিকা' : 'Assigned Exams'} ({visibleAssignments.length})
              </h3>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {visibleAssignments.length === 0 ? (
                <div className="px-4 py-8 text-center text-slate-400 text-sm">
                  {isBn ? 'এখনও কোনো অ্যাসাইনমেন্ট যুক্ত করা হয়নি।' : 'No exam assignments configured yet.'}
                </div>
              ) : (
                visibleAssignments.map((row) => (
                  <div key={row.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div className="font-semibold text-slate-900">{getExamTitle(row.examId)}</div>
                      <div className="text-slate-600">
                        <span className="tabular-nums font-medium">{row.academicYear}</span> · {row.className} · {row.shift}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {isBn ? 'শাখা' : 'Sections'}: {row.sections.join(', ')}
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleDeleteAssignment(row.id)}
                        className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 shrink-0"
                        title="Remove"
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
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'পরীক্ষা' : 'Exam'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'বছর' : 'Year'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শ্রেণি / শিফট' : 'Class / Shift'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শাখা' : 'Sections'}</th>
                    {canEdit && <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'অ্যাকশন' : 'Action'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleAssignments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400 text-sm">
                        {isBn ? 'এখনও কোনো অ্যাসাইনমেন্ট যুক্ত করা হয়নি।' : 'No exam assignments configured yet.'}
                      </td>
                    </tr>
                  ) : (
                    visibleAssignments.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-medium text-slate-800">{getExamTitle(row.examId)}</td>
                        <td className="px-4 py-2.5 text-slate-600 tabular-nums">{row.academicYear}</td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {row.className} · {row.shift}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{row.sections.join(', ')}</td>
                        {canEdit && (
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteAssignment(row.id)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                              title="Remove"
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

      {/* 2. EXAM CODE */}
      {screen === 'sem-exam-code' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleAddExamCode}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm"
          >
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'নতুন পরীক্ষা কোড' : 'Add Exam Code'}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {isBn ? 'সংক্ষিপ্ত কোড (যেমন: HY, ANN, CT1)' : 'Short Code (e.g. HY, ANN, CT1)'}
              </label>
              <input
                value={codeValue}
                onChange={(e) => setCodeValue(e.target.value)}
                placeholder="HY-26"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {isBn ? 'পূর্ণ নাম / লেবেল' : 'Label / Full Name'}
              </label>
              <input
                value={codeLabel}
                onChange={(e) => setCodeLabel(e.target.value)}
                placeholder="Half-Yearly Examination"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {isBn ? 'ধরন' : 'Exam Type'}
                </label>
                <select
                  value={codeType}
                  onChange={(e) => setCodeType(e.target.value as ExamType)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {EXAM_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {isBn ? 'ক্রমিক' : 'Serial'}
                </label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={1}
                  value={codeSerial}
                  onChange={(e) => setCodeSerial(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
            </div>
            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                {isBn ? 'কোড যুক্ত করুন' : 'Add Exam Code'}
              </button>
            )}
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? 'সংরক্ষিত পরীক্ষা কোড' : 'Exam Codes'} ({examCodes.length})
              </h3>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {examCodes.length === 0 ? (
                <div className="px-4 py-8 text-center text-slate-400 text-sm">
                  {isBn ? 'কোনো পরীক্ষা কোড পাওয়া যায়নি।' : 'No exam codes added yet.'}
                </div>
              ) : (
                examCodes.map((c) => (
                  <div key={c.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums text-slate-400">#{c.serial}</span>
                        <span className="font-bold text-blue-700">{c.code}</span>
                        <span className="font-medium text-slate-900 truncate">{c.label}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">{c.examType}</div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          persistPatch(
                            { examCodes: examCodes.filter((x) => x.id !== c.id) },
                            isBn ? 'কোড মুছে ফেলা হয়েছে।' : 'Exam code deleted.'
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
                  <th className="text-left px-4 py-2.5 font-semibold">#</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'কোড' : 'Code'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'লেবেল' : 'Label'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'ধরন' : 'Type'}</th>
                  {canEdit && <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'অ্যাকশন' : 'Action'}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {examCodes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      {isBn ? 'কোনো পরীক্ষা কোড পাওয়া যায়নি।' : 'No exam codes added yet.'}
                    </td>
                  </tr>
                ) : (
                  examCodes.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 tabular-nums text-slate-500">{c.serial}</td>
                      <td className="px-4 py-2.5 font-semibold text-blue-700">{c.code}</td>
                      <td className="px-4 py-2.5 text-slate-800">{c.label}</td>
                      <td className="px-4 py-2.5 text-slate-600">{c.examType}</td>
                      {canEdit && (
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              persistPatch(
                                { examCodes: examCodes.filter((x) => x.id !== c.id) },
                                isBn ? 'কোড মুছে ফেলা হয়েছে।' : 'Exam code deleted.'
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

      {/* 3. CLASS TEST MAPPING */}
      {screen === 'sem-ct-mapping' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'সেমিস্টারের সাথে ক্লাস টেস্ট লিংক করুন' : 'Map Class Tests to Semester Exam'}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {isBn ? 'সেমিস্টার পরীক্ষা' : 'Semester Exam'}
                </label>
                <select
                  value={mapSemId}
                  onChange={(e) => setMapSemId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {(semExams.length > 0 ? semExams : examSetup.exams).map((ex) => (
                    <option key={ex.id} value={ex.id}>{ex.title}</option>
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
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {masterConfig.classes.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  {isBn ? 'ক্লাস টেস্টসমূহ নির্বাচন করুন' : 'Select Class Test(s)'}
                </label>
                {ctExams.length === 0 ? (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                    {isBn
                      ? 'প্রথমে Class Test → Setting → Create থেকে অন্তত একটি ক্লাস টেস্ট তৈরি করুন।'
                      : 'Create at least one Class Test exam under Class Test → Setting → Create first.'}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {ctExams.map((ct) => (
                      <label
                        key={ct.id}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={mapCtIds.includes(ct.id)}
                          onChange={() => handleToggleCtId(ct.id)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="text-slate-800">{ct.title}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {isBn ? 'ওয়েট (%)' : 'Weight (%)'}
                  </label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min={0}
                    max={100}
                    value={mapWeight}
                    onChange={(e) => setMapWeight(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {isBn ? 'গণনা পদ্ধতি' : 'Calculation Mode'}
                  </label>
                  <select
                    value={mapMode}
                    onChange={(e) => setMapMode(e.target.value as 'best' | 'average' | 'sum')}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="average">{isBn ? 'গড় (Average)' : 'Average'}</option>
                    <option value="best">{isBn ? 'সর্বোচ্চ (Best)' : 'Best Score'}</option>
                    <option value="sum">{isBn ? 'মোট (Sum)' : 'Sum'}</option>
                  </select>
                </div>
              </div>
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveCtMapping}
                  className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {isBn ? 'ম্যাপিং সংরক্ষণ করুন' : 'Save Mapping'}
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? 'সক্রিয় ক্লাস টেস্ট ম্যাপিং' : 'Saved Class Test Mappings'} ({ctMappings.length})
              </h3>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {ctMappings.length === 0 ? (
                <div className="px-4 py-8 text-center text-slate-400 text-sm">
                  {isBn ? 'কোনো ম্যাপিং যুক্ত করা হয়নি।' : 'No Class Test mappings yet.'}
                </div>
              ) : (
                ctMappings.map((m) => (
                  <div key={m.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div className="font-semibold text-slate-900">
                        {getExamTitle(m.semesterExamId)} · {m.className}
                      </div>
                      <div className="text-slate-600">
                        {m.classTestExamIds.map(getExamTitle).join(', ')}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {m.weightPct}% · {m.countMode}
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          persistPatch(
                            { ctMappings: ctMappings.filter((x) => x.id !== m.id) },
                            isBn ? 'ম্যাপিং মুছে ফেলা হয়েছে।' : 'Mapping removed.'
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
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'সেমিস্টার' : 'Semester'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শ্রেণি' : 'Class'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'ক্লাস টেস্ট' : 'Linked CTs'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'ওয়েট / নিয়ম' : 'Weight / Mode'}</th>
                  {canEdit && <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'অ্যাকশন' : 'Action'}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ctMappings.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      {isBn ? 'কোনো ম্যাপিং যুক্ত করা হয়নি।' : 'No Class Test mappings yet.'}
                    </td>
                  </tr>
                ) : (
                  ctMappings.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{getExamTitle(m.semesterExamId)}</td>
                      <td className="px-4 py-2.5 text-slate-600">{m.className}</td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {m.classTestExamIds.map(getExamTitle).join(', ')}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 tabular-nums">
                        {m.weightPct}% · {m.countMode}
                      </td>
                      {canEdit && (
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              persistPatch(
                                { ctMappings: ctMappings.filter((x) => x.id !== m.id) },
                                isBn ? 'ম্যাপিং মুছে ফেলা হয়েছে।' : 'Mapping removed.'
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

      {/* 4. EXAM CONFIGURE */}
      {screen === 'sem-exam-configure' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-5 shadow-sm max-w-3xl">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {isBn ? 'পরীক্ষা নির্বাচন করুন' : 'Select Exam'}
            </label>
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full max-w-md h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              {examSetup.exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title} ({ex.academicYear})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {isBn ? 'পাস পদ্ধতি (Pass Mode)' : 'Pass Mode'}
              </label>
              <select
                value={cfgDraft.passMode}
                onChange={(e) =>
                  setCfgDraft((p) => ({ ...p, passMode: e.target.value as 'total' | 'component' }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="total">{isBn ? 'মোট নম্বরে পাস (Total Marks)' : 'Total Marks Pass'}</option>
                <option value="component">{isBn ? 'অংশভিত্তিক পাস (Component Wise)' : 'Component Wise Pass'}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {isBn ? 'দশমিক রাউন্ডিং (Rounding)' : 'Decimal Rounding'}
              </label>
              <select
                value={cfgDraft.roundingMode}
                onChange={(e) =>
                  setCfgDraft((p) => ({
                    ...p,
                    roundingMode: e.target.value as ExamGeneralConfigRule['roundingMode'],
                  }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="round">Standard Round (0.5 → 1)</option>
                <option value="ceil">Always Round Up (Ceil)</option>
                <option value="floor">Always Round Down (Floor)</option>
                <option value="none">Keep Exact Decimal</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgDraft.fourthSubjectBonus}
                onChange={(e) => setCfgDraft((p) => ({ ...p, fourthSubjectBonus: e.target.checked }))}
                className="rounded border-slate-300 text-blue-600"
              />
              <span className="text-sm text-slate-700">
                {isBn ? '৪র্থ বিষয় (Optional) জিপিএ বোনাস চালু' : 'Enable 4th Subject GPA Bonus'}
              </span>
            </label>
            <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgDraft.includeAttendanceMark}
                onChange={(e) => setCfgDraft((p) => ({ ...p, includeAttendanceMark: e.target.checked }))}
                className="rounded border-slate-300 text-blue-600"
              />
              <span className="text-sm text-slate-700">
                {isBn ? 'হাজিরা নম্বর যুক্ত করুন' : 'Include Attendance Mark'}
              </span>
            </label>
            <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgDraft.includeCocurricular}
                onChange={(e) => setCfgDraft((p) => ({ ...p, includeCocurricular: e.target.checked }))}
                className="rounded border-slate-300 text-blue-600"
              />
              <span className="text-sm text-slate-700">
                {isBn ? 'সহ-শিক্ষা কার্যক্রম মার্কশিটে দেখান' : 'Show Co-Curricular on Mark Sheet'}
              </span>
            </label>
            <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgDraft.published}
                onChange={(e) => setCfgDraft((p) => ({ ...p, published: e.target.checked }))}
                className="rounded border-slate-300 text-blue-600"
              />
              <span className="text-sm text-slate-700">
                {isBn ? 'ফলাফল প্রকাশিত (Published)' : 'Result Published'}
              </span>
            </label>
          </div>

          {canEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveExamConfigure}
              className="px-5 h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {isBn ? 'কনফিগারেশন সংরক্ষণ করুন' : 'Save Configuration'}
            </button>
          )}
        </div>
      )}

      {/* 5. MARK CONFIGURE */}
      {screen === 'sem-mark-configure' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-3">
            <div className="col-span-2 sm:w-auto">
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'পরীক্ষা' : 'Exam'}</label>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {examSetup.exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'বিভাগ' : 'Department'}</label>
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
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শ্রেণি' : 'Class'}</label>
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
            {canEdit && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveMarkConfigure}
                className="col-span-2 sm:col-span-1 sm:ml-auto w-full sm:w-auto h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {isBn ? 'সব সংরক্ষণ করুন' : 'Save Mark Config'}
              </button>
            )}
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {candidateSubjects.map((sub) => {
              const row = markDrafts[sub.id];
              if (!row) return null;
              return (
                <div key={sub.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900">
                      {sub.code} · {sub.name}
                    </div>
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold tabular-nums">
                      Full: {row.fullMarks}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { field: 'writtenMax', label: 'Written Max' },
                        { field: 'writtenPass', label: 'Written Pass' },
                        { field: 'mcqMax', label: 'MCQ Max' },
                        { field: 'mcqPass', label: 'MCQ Pass' },
                        { field: 'practicalMax', label: 'Prac Max' },
                        { field: 'ctMax', label: 'CT Max' },
                      ] as const
                    ).map(({ field, label }) => (
                      <div key={field}>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                          {label}
                        </label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          disabled={!canEdit}
                          value={row[field]}
                          onChange={(e) =>
                            updateMarkDraftField(sub.id, field, Math.max(0, Number(e.target.value) || 0))
                          }
                          className="w-full h-8 text-center rounded border border-slate-300 tabular-nums text-xs"
                        />
                      </div>
                    ))}
                    <div className="col-span-3">
                      <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                        Pass Marks
                      </label>
                      <input
                        type="text" inputMode="decimal" data-en-num="dec" lang="en"
                        min={0}
                        disabled={!canEdit}
                        value={row.passMarks}
                        onChange={(e) =>
                          updateMarkDraftField(
                            sub.id,
                            'passMarks',
                            Math.max(0, Number(e.target.value) || 0)
                          )
                        }
                        className="w-full h-8 text-center rounded border border-slate-300 tabular-nums text-xs"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'বিষয়' : 'Subject'}</th>
                  <th className="text-center px-2 py-2.5 font-semibold">Written Max</th>
                  <th className="text-center px-2 py-2.5 font-semibold">Written Pass</th>
                  <th className="text-center px-2 py-2.5 font-semibold">MCQ Max</th>
                  <th className="text-center px-2 py-2.5 font-semibold">MCQ Pass</th>
                  <th className="text-center px-2 py-2.5 font-semibold">Prac Max</th>
                  <th className="text-center px-2 py-2.5 font-semibold">CT Max</th>
                  <th className="text-center px-2 py-2.5 font-semibold">Full Marks</th>
                  <th className="text-center px-2 py-2.5 font-semibold">Pass Marks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidateSubjects.map((sub) => {
                  const row = markDrafts[sub.id];
                  if (!row) return null;
                  return (
                    <tr key={sub.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">
                        {sub.code} · {sub.name}
                      </td>
                      {(
                        [
                          'writtenMax',
                          'writtenPass',
                          'mcqMax',
                          'mcqPass',
                          'practicalMax',
                          'ctMax',
                        ] as const
                      ).map((field) => (
                        <td key={field} className="px-1.5 py-1.5 text-center">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={0}
                            disabled={!canEdit}
                            value={row[field]}
                            onChange={(e) =>
                              updateMarkDraftField(sub.id, field, Math.max(0, Number(e.target.value) || 0))
                            }
                            className="w-16 h-8 text-center rounded border border-slate-300 tabular-nums text-xs"
                          />
                        </td>
                      ))}
                      <td className="px-2 py-2 text-center font-semibold text-blue-700 tabular-nums">
                        {row.fullMarks}
                      </td>
                      <td className="px-1.5 py-1.5 text-center">
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          disabled={!canEdit}
                          value={row.passMarks}
                          onChange={(e) =>
                            updateMarkDraftField(
                              sub.id,
                              'passMarks',
                              Math.max(0, Number(e.target.value) || 0)
                            )
                          }
                          className="w-16 h-8 text-center rounded border border-slate-300 tabular-nums text-xs"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. ADDITIONAL ASSESSMENT (Attendance / Co-Curricular) */}
      {(screen === 'sem-add-attendance' || screen === 'sem-add-cocurricular') && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-3">
            <div className="col-span-2 sm:w-auto">
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'পরীক্ষা' : 'Exam'}</label>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {examSetup.exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শ্রেণি' : 'Class'}</label>
              <select
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {masterConfig.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শিফট' : 'Shift'}</label>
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
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শাখা' : 'Section'}</label>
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
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {isBn ? 'সর্বোচ্চ নম্বর' : 'Max Marks'}
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={1}
                value={addMaxMarks}
                onChange={(e) => setAddMaxMarks(e.target.value)}
                className="w-full sm:w-20 h-9 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={saving || sectionStudents.length === 0}
                onClick={handleSaveAdditionalAssessment}
                className="col-span-2 sm:col-span-1 sm:ml-auto w-full sm:w-auto h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {isBn ? 'সংরক্ষণ করুন' : 'Save Marks'}
              </button>
            )}
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {sectionStudents.length === 0 ? (
              <div className="px-4 py-8 text-center text-slate-400 text-sm">
                {isBn ? 'এই শাখায় কোনো সক্রিয় শিক্ষার্থী নেই।' : 'No active students found in this section.'}
              </div>
            ) : (
              sectionStudents.map((st) => {
                const row = addScores[st.id] || { score: '', grade: 'A', note: '' };
                return (
                  <div key={st.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-slate-900 truncate">
                        <span className="tabular-nums text-slate-500 mr-1.5">#{st.roll}</span>
                        {st.name}
                      </div>
                      <span className="tabular-nums text-[11px] text-slate-500 shrink-0">
                        {st.studentCode}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                          {isBn ? `প্রাপ্ত নম্বর (/${addMaxMarks})` : `Score (/${addMaxMarks})`}
                        </label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          max={Number(addMaxMarks) || 100}
                          disabled={!canEdit}
                          value={row.score}
                          onChange={(e) =>
                            setAddScores((p) => ({ ...p, [st.id]: { ...row, score: e.target.value } }))
                          }
                          className="w-full h-9 text-center rounded border border-slate-300 tabular-nums text-sm"
                        />
                      </div>
                      {assessmentKind === 'cocurricular' && (
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                            {isBn ? 'গ্রেড' : 'Grade'}
                          </label>
                          <select
                            disabled={!canEdit}
                            value={row.grade}
                            onChange={(e) =>
                              setAddScores((p) => ({ ...p, [st.id]: { ...row, grade: e.target.value } }))
                            }
                            className="w-full h-9 px-2 rounded border border-slate-300 text-sm bg-white"
                          >
                            {COCURRICULAR_GRADES.map((g) => (
                              <option key={g} value={g}>{g}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div className={assessmentKind === 'cocurricular' ? 'col-span-2' : 'col-span-1'}>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                          {isBn ? 'মন্তব্য' : 'Remark'}
                        </label>
                        <input
                          disabled={!canEdit}
                          value={row.note}
                          onChange={(e) =>
                            setAddScores((p) => ({ ...p, [st.id]: { ...row, note: e.target.value } }))
                          }
                          placeholder={isBn ? 'ঐচ্ছিক মন্তব্য' : 'Optional note'}
                          className="w-full h-9 px-2.5 rounded border border-slate-300 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'রোল' : 'Roll'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'আইডি' : 'Student ID'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'নাম' : 'Student Name'}</th>
                  <th className="text-center px-4 py-2.5 font-semibold">
                    {isBn ? `প্রাপ্ত নম্বর (/${addMaxMarks})` : `Score (/${addMaxMarks})`}
                  </th>
                  {assessmentKind === 'cocurricular' && (
                    <th className="text-center px-4 py-2.5 font-semibold">{isBn ? 'গ্রেড' : 'Grade'}</th>
                  )}
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'মন্তব্য' : 'Remark'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sectionStudents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      {isBn ? 'এই শাখায় কোনো সক্রিয় শিক্ষার্থী নেই।' : 'No active students found in this section.'}
                    </td>
                  </tr>
                ) : (
                  sectionStudents.map((st) => {
                    const row = addScores[st.id] || { score: '', grade: 'A', note: '' };
                    return (
                      <tr key={st.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2 tabular-nums font-medium text-slate-700">{st.roll}</td>
                        <td className="px-4 py-2 tabular-nums text-slate-500">{st.studentCode}</td>
                        <td className="px-4 py-2 text-slate-900 font-medium">{st.name}</td>
                        <td className="px-4 py-2 text-center">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={0}
                            max={Number(addMaxMarks) || 100}
                            disabled={!canEdit}
                            value={row.score}
                            onChange={(e) =>
                              setAddScores((p) => ({ ...p, [st.id]: { ...row, score: e.target.value } }))
                            }
                            className="w-20 h-8 text-center rounded border border-slate-300 tabular-nums text-sm"
                          />
                        </td>
                        {assessmentKind === 'cocurricular' && (
                          <td className="px-4 py-2 text-center">
                            <select
                              disabled={!canEdit}
                              value={row.grade}
                              onChange={(e) =>
                                setAddScores((p) => ({ ...p, [st.id]: { ...row, grade: e.target.value } }))
                              }
                              className="h-8 px-2 rounded border border-slate-300 text-sm bg-white"
                            >
                              {COCURRICULAR_GRADES.map((g) => (
                                <option key={g} value={g}>{g}</option>
                              ))}
                            </select>
                          </td>
                        )}
                        <td className="px-4 py-2">
                          <input
                            disabled={!canEdit}
                            value={row.note}
                            onChange={(e) =>
                              setAddScores((p) => ({ ...p, [st.id]: { ...row, note: e.target.value } }))
                            }
                            placeholder={isBn ? 'ঐচ্ছিক মন্তব্য' : 'Optional note'}
                            className="w-full h-8 px-2.5 rounded border border-slate-300 text-sm"
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7. EXAM DATE CONFIGURE */}
      {screen === 'sem-exam-date' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'তারিখ ও কর্মদিবস সেট করুন' : 'Configure Exam Dates'}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'পরীক্ষা' : 'Exam'}</label>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {examSetup.exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শ্রেণি' : 'Class'}</label>
              <select
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {masterConfig.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শুরুর তারিখ' : 'Start Date'}</label>
                <input
                  type="date"
                  value={dateStart}
                  onChange={(e) => setDateStart(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শেষ তারিখ' : 'End Date'}</label>
                <input
                  type="date"
                  value={dateEnd}
                  onChange={(e) => setDateEnd(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'ফলাফল প্রকাশ' : 'Publish Date'}</label>
                <input
                  type="date"
                  value={datePublish}
                  onChange={(e) => setDatePublish(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'মোট কর্মদিবস' : 'Working Days'}</label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={0}
                  value={dateWorkingDays}
                  onChange={(e) => setDateWorkingDays(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'মন্তব্য' : 'Remark'}</label>
              <input
                value={dateRemark}
                onChange={(e) => setDateRemark(e.target.value)}
                placeholder={isBn ? 'ঐচ্ছিক নোট' : 'Optional note'}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveDateConfig}
                className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {isBn ? 'তারিখ সংরক্ষণ করুন' : 'Save Dates'}
              </button>
            )}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? 'সংরক্ষিত সময়সূচি' : 'Saved Exam Dates'} ({dateConfigs.length})
              </h3>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {dateConfigs.length === 0 ? (
                <div className="px-4 py-8 text-center text-slate-400 text-sm">
                  {isBn ? 'কোনো তারিখ সংরক্ষিত নেই।' : 'No exam date configurations yet.'}
                </div>
              ) : (
                dateConfigs.map((d) => (
                  <div key={d.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div className="font-semibold text-slate-900">
                        {getExamTitle(d.examId)} · {d.className}
                      </div>
                      <div className="text-slate-600 tabular-nums">
                        {d.startDate} → {d.endDate}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {isBn ? 'প্রকাশ' : 'Publish'}: {d.publishDate} · {d.workingDays} {isBn ? 'দিন' : 'days'}
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          persistPatch(
                            { examDateConfigs: dateConfigs.filter((x) => x.id !== d.id) },
                            isBn ? 'মুছে ফেলা হয়েছে।' : 'Date config deleted.'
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
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'পরীক্ষা' : 'Exam'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শ্রেণি' : 'Class'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'সময়কাল' : 'Duration'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'প্রকাশ' : 'Publish'}</th>
                    <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'দিন' : 'Days'}</th>
                    {canEdit && <th className="text-right px-3 py-2.5 font-semibold"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dateConfigs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        {isBn ? 'কোনো তারিখ সংরক্ষিত নেই।' : 'No exam date configurations yet.'}
                      </td>
                    </tr>
                  ) : (
                    dateConfigs.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-2.5 font-medium text-slate-800">{getExamTitle(d.examId)}</td>
                        <td className="px-4 py-2.5 text-slate-600">{d.className}</td>
                        <td className="px-4 py-2.5 text-slate-600 tabular-nums text-xs">
                          {d.startDate} → {d.endDate}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 tabular-nums text-xs">{d.publishDate}</td>
                        <td className="px-3 py-2.5 text-center tabular-nums">{d.workingDays}</td>
                        {canEdit && (
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                persistPatch(
                                  { examDateConfigs: dateConfigs.filter((x) => x.id !== d.id) },
                                  isBn ? 'মুছে ফেলা হয়েছে।' : 'Date config deleted.'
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

      {/* 8. MANUAL ATTENDANCE COUNT */}
      {screen === 'sem-manual-att' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-3">
            <div className="col-span-2 sm:w-auto">
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'পরীক্ষা' : 'Exam'}</label>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {examSetup.exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শ্রেণি' : 'Class'}</label>
              <select
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {masterConfig.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শিফট' : 'Shift'}</label>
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
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শাখা' : 'Section'}</label>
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
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {isBn ? 'মোট কর্মদিবস' : 'Total Working Days'}
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={1}
                value={totalWorkingDays}
                onChange={(e) => setTotalWorkingDays(e.target.value)}
                className="w-full sm:w-24 h-9 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={saving || sectionStudents.length === 0}
                onClick={handleSaveManualAtt}
                className="col-span-2 sm:col-span-1 sm:ml-auto w-full sm:w-auto h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {isBn ? 'সংরক্ষণ করুন' : 'Save Attendance'}
              </button>
            )}
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {sectionStudents.length === 0 ? (
              <div className="px-4 py-8 text-center text-slate-400 text-sm">
                {isBn ? 'এই শাখায় কোনো সক্রিয় শিক্ষার্থী নেই।' : 'No active students found in this section.'}
              </div>
            ) : (
              sectionStudents.map((st) => {
                const val = attCounts[st.id] ?? '';
                const tot = Math.max(1, Number(totalWorkingDays) || 1);
                const pct = val !== '' ? Math.round(((Number(val) || 0) / tot) * 100) : 0;
                return (
                  <div key={st.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        <span className="tabular-nums text-slate-500 mr-1.5">#{st.roll}</span>
                        {st.name}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                        {st.studentCode} · {pct}%
                      </div>
                    </div>
                    <input
                      type="text" inputMode="decimal" data-en-num="dec" lang="en"
                      min={0}
                      max={tot}
                      disabled={!canEdit}
                      value={val}
                      onChange={(e) => setAttCounts((p) => ({ ...p, [st.id]: e.target.value }))}
                      className="w-24 h-9 text-center rounded-lg border border-slate-300 tabular-nums text-sm shrink-0"
                    />
                  </div>
                );
              })
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'রোল' : 'Roll'}</th>
                <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'আইডি' : 'Student ID'}</th>
                <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'নাম' : 'Student Name'}</th>
                <th className="text-center px-4 py-2.5 font-semibold">{isBn ? 'উপস্থিত দিন' : 'Present Days'}</th>
                <th className="text-center px-4 py-2.5 font-semibold">{isBn ? 'শতকরা (%)' : 'Attendance %'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sectionStudents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    {isBn ? 'এই শাখায় কোনো সক্রিয় শিক্ষার্থী নেই।' : 'No active students found in this section.'}
                  </td>
                </tr>
              ) : (
                sectionStudents.map((st) => {
                  const val = attCounts[st.id] ?? '';
                  const tot = Math.max(1, Number(totalWorkingDays) || 1);
                  const pct = val !== '' ? Math.round(((Number(val) || 0) / tot) * 100) : 0;
                  return (
                    <tr key={st.id}>
                      <td className="px-4 py-2 tabular-nums font-medium text-slate-700">{st.roll}</td>
                      <td className="px-4 py-2 tabular-nums text-slate-500">{st.studentCode}</td>
                      <td className="px-4 py-2 font-medium text-slate-900">{st.name}</td>
                      <td className="px-4 py-2 text-center">
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          max={tot}
                          disabled={!canEdit}
                          value={val}
                          onChange={(e) => setAttCounts((p) => ({ ...p, [st.id]: e.target.value }))}
                          className="w-24 h-8 text-center rounded border border-slate-300 tabular-nums text-sm"
                        />
                      </td>
                      <td className="px-4 py-2 text-center tabular-nums text-slate-600">{pct}%</td>
                    </tr>
                  );
                })
              )}
            </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 9. GRACE MARK CONFIG */}
      {screen === 'sem-grace-mark' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'গ্রেস মার্ক নীতিমালা' : 'Grace Mark Rule'}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'পরীক্ষা' : 'Exam'}</label>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {examSetup.exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শ্রেণি' : 'Class'}</label>
              <select
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {masterConfig.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {isBn ? 'প্রতি বিষয়' : 'Per Subject'}
                </label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={0}
                  value={gracePerSub}
                  onChange={(e) => setGracePerSub(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {isBn ? 'সর্বোচ্চ বিষয়' : 'Max Subjects'}
                </label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={0}
                  value={graceMaxSubs}
                  onChange={(e) => setGraceMaxSubs(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {isBn ? 'সর্বোচ্চ মোট' : 'Max Total'}
                </label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={0}
                  value={graceMaxTotal}
                  onChange={(e) => setGraceMaxTotal(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={graceActive}
                onChange={(e) => setGraceActive(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              {isBn ? 'এই নিয়ম সক্রিয় রাখুন' : 'Active Rule'}
            </label>
            {canEdit && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveGraceConfig}
                className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {isBn ? 'সংরক্ষণ করুন' : 'Save Grace Rule'}
              </button>
            )}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? 'সংরক্ষিত গ্রেস মার্ক নিয়ম' : 'Saved Grace Mark Rules'} ({graceConfigs.length})
              </h3>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {graceConfigs.length === 0 ? (
                <div className="px-4 py-8 text-center text-slate-400 text-sm">
                  {isBn ? 'কোনো গ্রেস মার্ক নিয়ম যুক্ত করা হয়নি।' : 'No grace mark rules configured yet.'}
                </div>
              ) : (
                graceConfigs.map((g) => (
                  <div key={g.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div className="font-semibold text-slate-900">
                        {getExamTitle(g.examId)} · {g.className}
                      </div>
                      <div className="text-slate-600 tabular-nums">
                        {isBn ? 'প্রতি বিষয়' : 'Per Sub'}: {g.maxGracePerSubject} · {isBn ? 'সর্বোচ্চ' : 'Max'}: {g.maxSubjectsForGrace} ·{' '}
                        <strong className="text-blue-700">{isBn ? 'মোট' : 'Cap'}: {g.maxTotalGrace}</strong>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {g.active ? (isBn ? 'সক্রিয়' : 'Active') : (isBn ? 'নিষ্ক্রিয়' : 'Inactive')}
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          persistPatch(
                            { graceMarkConfigs: graceConfigs.filter((x) => x.id !== g.id) },
                            isBn ? 'নিয়ম মুছে ফেলা হয়েছে।' : 'Grace rule deleted.'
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
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'পরীক্ষা' : 'Exam'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শ্রেণি' : 'Class'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'প্রতি বিষয়' : 'Per Sub'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'সর্বোচ্চ বিষয়' : 'Max Sub'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'মোট সীমা' : 'Total Cap'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'অবস্থা' : 'Status'}</th>
                  {canEdit && <th className="text-right px-3 py-2.5 font-semibold"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {graceConfigs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      {isBn ? 'কোনো গ্রেস মার্ক নিয়ম যুক্ত করা হয়নি।' : 'No grace mark rules configured yet.'}
                    </td>
                  </tr>
                ) : (
                  graceConfigs.map((g) => (
                    <tr key={g.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{getExamTitle(g.examId)}</td>
                      <td className="px-4 py-2.5 text-slate-600">{g.className}</td>
                      <td className="px-3 py-2.5 text-center tabular-nums">{g.maxGracePerSubject}</td>
                      <td className="px-3 py-2.5 text-center tabular-nums">{g.maxSubjectsForGrace}</td>
                      <td className="px-3 py-2.5 text-center tabular-nums font-semibold text-blue-700">{g.maxTotalGrace}</td>
                      <td className="px-3 py-2.5 text-center text-xs font-medium text-slate-600">
                        {g.active ? (isBn ? 'সক্রিয়' : 'Active') : (isBn ? 'নিষ্ক্রিয়' : 'Inactive')}
                      </td>
                      {canEdit && (
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              persistPatch(
                                { graceMarkConfigs: graceConfigs.filter((x) => x.id !== g.id) },
                                isBn ? 'নিয়ম মুছে ফেলা হয়েছে।' : 'Grace rule deleted.'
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
    </div>
  );
};
