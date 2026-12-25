import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { createDefaultExamSetup, DEFAULT_GPA5_RULES } from '../lib/defaults';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  CombinedResultConfig,
  CombinedResultSnapshot,
  CombinedStudentExamScore,
  CombinedStudentRow,
  ExamMarkSheetDoc,
  ExamResultDoc,
  ExamResultSubjectCol,
  ExamResultSummary,
  ExamSetupPayload,
  ExamStudentMarkEntry,
  ExamStudentSubjectBreakdown,
  ExamStudentTabulationRow,
  ExamTermRecord,
  GradeRuleItem,
  GradingScale,
  Institute,
  InstituteStats,
  InstituteType,
  StudentRecord,
  SubjectItem,
  SubjectsPayload,
} from '../types/portal';
import { getAcademicConfig, saveAcademicConfig } from './portalService';

function toSafeSlug(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'default';
}

export function applyExamRounding(
  value: number,
  mode: 'round' | 'ceil' | 'floor' | 'none' = 'none'
): number {
  if (mode === 'round') return Math.round(value);
  if (mode === 'ceil') return Math.ceil(value);
  if (mode === 'floor') return Math.floor(value);
  return Number(value.toFixed(2));
}

export function makeMarkSheetId(
  examId: string,
  className: string,
  shift: string,
  section: string,
  subjectId: string
): string {
  const raw = `mks_${toSafeSlug(examId)}_${toSafeSlug(className)}_${toSafeSlug(shift)}_${toSafeSlug(section)}_${toSafeSlug(subjectId)}`;
  return raw.slice(0, 120);
}

export function makeResultId(
  examId: string,
  className: string,
  shift: string,
  section: string
): string {
  const raw = `res_${toSafeSlug(examId)}_${toSafeSlug(className)}_${toSafeSlug(shift)}_${toSafeSlug(section)}`;
  return raw.slice(0, 120);
}

export function calculateGradeAndPoint(
  pct: number,
  gradeRules: GradeRuleItem[]
): { grade: string; point: number } {
  const sorted = [...gradeRules].sort((a, b) => b.minPct - a.minPct);
  for (const rule of sorted) {
    if (pct >= rule.minPct) {
      return { grade: rule.grade, point: rule.point };
    }
  }
  return { grade: 'F', point: 0 };
}

export function gradeFromGpa(
  gpa: number,
  passed: boolean,
  gradeRules: GradeRuleItem[]
): string {
  if (!passed || gpa <= 0) return 'F';
  const sorted = [...gradeRules]
    .filter((r) => r.point > 0)
    .sort((a, b) => b.point - a.point);
  for (const rule of sorted) {
    if (gpa >= rule.point) {
      return rule.grade;
    }
  }
  return 'D';
}

export function computeMarkEntry(
  params: {
    written: number;
    mcq: number;
    practical: number;
    ctMark?: number;
    ctMax?: number;
    absent: boolean;
    fullMarks: number;
    passMarks: number;
    writtenMax: number;
    mcqMax: number;
    practicalMax: number;
    writtenPass?: number;
    mcqPass?: number;
    practicalPass?: number;
    passMode: 'total' | 'component';
    roundingMode?: 'round' | 'ceil' | 'floor' | 'none';
  },
  gradeRules: GradeRuleItem[]
): ExamStudentMarkEntry {
  if (params.absent) {
    return {
      written: 0,
      mcq: 0,
      practical: 0,
      ...(typeof params.ctMark === 'number' ? { ctMark: 0 } : {}),
      absent: true,
      total: 0,
      percentage: 0,
      grade: 'F',
      gpa: 0,
      passed: false,
    };
  }

  const w = Math.max(0, Math.min(params.written, params.writtenMax || params.fullMarks));
  const m = Math.max(0, Math.min(params.mcq, params.mcqMax || params.fullMarks));
  const p = Math.max(0, Math.min(params.practical, params.practicalMax || params.fullMarks));
  const ct =
    typeof params.ctMark === 'number'
      ? Math.max(0, Math.min(params.ctMark, params.ctMax && params.ctMax > 0 ? params.ctMax : params.fullMarks))
      : 0;
  const full = Math.max(1, params.fullMarks);
  const rawTotal = Math.min(full, w + m + p + ct);
  const total = applyExamRounding(rawTotal, params.roundingMode || 'none');
  const pct = Number(((total / full) * 100).toFixed(2));

  let passed = total >= params.passMarks;
  if (passed && params.passMode === 'component') {
    const minW =
      params.writtenPass && params.writtenPass > 0
        ? params.writtenPass
        : Math.floor(params.writtenMax * 0.33);
    const minM =
      params.mcqPass && params.mcqPass > 0 ? params.mcqPass : Math.floor(params.mcqMax * 0.33);
    const minP =
      params.practicalPass && params.practicalPass > 0
        ? params.practicalPass
        : Math.floor(params.practicalMax * 0.33);
    if (params.writtenMax > 0 && w < minW) passed = false;
    if (params.mcqMax > 0 && m < minM) passed = false;
    if (params.practicalMax > 0 && p < minP) passed = false;
  }

  if (!passed) {
    return {
      written: w,
      mcq: m,
      practical: p,
      ...(typeof params.ctMark === 'number' ? { ctMark: Number(ct.toFixed(2)) } : {}),
      absent: false,
      total,
      percentage: pct,
      grade: 'F',
      gpa: 0,
      passed: false,
    };
  }

  const { grade, point } = calculateGradeAndPoint(pct, gradeRules);
  return {
    written: w,
    mcq: m,
    practical: p,
    ...(typeof params.ctMark === 'number' ? { ctMark: Number(ct.toFixed(2)) } : {}),
    absent: false,
    total,
    percentage: pct,
    grade,
    gpa: point,
    passed: point > 0,
  };
}

export async function getExamSetup(
  instituteId: string,
  instituteType: InstituteType
): Promise<ExamSetupPayload> {
  const existing = await getAcademicConfig<ExamSetupPayload>(instituteId, 'examSetup');
  if (existing && Array.isArray(existing.exams)) {
    return {
      ...existing,
      gradingScale: existing.gradingScale === 'cgpa4' ? 'cgpa4' : 'gpa5',
      gradeRules:
        Array.isArray(existing.gradeRules) && existing.gradeRules.length > 0
          ? existing.gradeRules
          : DEFAULT_GPA5_RULES,
      exams: existing.exams,
    };
  }
  return createDefaultExamSetup(instituteType);
}

export async function saveExamSetupMeta(
  institute: Institute,
  uid: string,
  currentSetup: ExamSetupPayload,
  patch: Partial<ExamSetupPayload>
): Promise<{ examSetup: ExamSetupPayload; nextStats: InstituteStats }> {
  const merged: ExamSetupPayload = {
    ...currentSetup,
    ...patch,
  };
  return saveExamSetup(institute, uid, merged);
}

export async function saveExamSetup(
  institute: Institute,
  uid: string,
  payload: ExamSetupPayload
): Promise<{ examSetup: ExamSetupPayload; nextStats: InstituteStats }> {
  await saveAcademicConfig(institute.id, 'examSetup', uid, payload);

  const activeExamsCount = payload.exams.filter((e) => e.active).length;
  const nextStats: InstituteStats = {
    ...institute.stats,
    activeExams: activeExamsCount,
  };

  const instPath = `institutes/${institute.id}`;
  try {
    await updateDoc(doc(db, 'institutes', institute.id), {
      stats: nextStats,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, instPath);
  }

  return { examSetup: payload, nextStats };
}

export async function getExamMarkSheet(
  instituteId: string,
  markSheetId: string
): Promise<ExamMarkSheetDoc | null> {
  const path = `institutes/${instituteId}/examMarkSheets/${markSheetId}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'examMarkSheets', markSheetId));
    return snap.exists() ? (snap.data() as ExamMarkSheetDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveExamMarkSheet(
  instituteId: string,
  uid: string,
  sheetInput: Omit<ExamMarkSheetDoc, 'updatedByUid' | 'createdAt' | 'updatedAt'>
): Promise<ExamMarkSheetDoc> {
  const path = `institutes/${instituteId}/examMarkSheets/${sheetInput.markSheetId}`;
  const ref = doc(db, 'institutes', instituteId, 'examMarkSheets', sheetInput.markSheetId);
  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      const payload: ExamMarkSheetDoc = {
        markSheetId: sheetInput.markSheetId,
        instituteId,
        examId: sheetInput.examId,
        academicYear: sheetInput.academicYear,
        department: sheetInput.department,
        className: sheetInput.className,
        shift: sheetInput.shift,
        section: sheetInput.section,
        subjectId: sheetInput.subjectId,
        subjectCode: sheetInput.subjectCode,
        subjectName: sheetInput.subjectName,
        subjectType: sheetInput.subjectType,
        fullMarks: sheetInput.fullMarks,
        passMarks: sheetInput.passMarks,
        writtenMax: sheetInput.writtenMax,
        mcqMax: sheetInput.mcqMax,
        practicalMax: sheetInput.practicalMax,
        entries: sheetInput.entries,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return payload;
    }

    await updateDoc(ref, {
      fullMarks: sheetInput.fullMarks,
      passMarks: sheetInput.passMarks,
      writtenMax: sheetInput.writtenMax,
      mcqMax: sheetInput.mcqMax,
      practicalMax: sheetInput.practicalMax,
      entries: sheetInput.entries,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });

    return {
      ...sheetInput,
      updatedByUid: uid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadMarkSheetsForSubjects(
  instituteId: string,
  examId: string,
  className: string,
  shift: string,
  section: string,
  subjects: SubjectItem[]
): Promise<ExamMarkSheetDoc[]> {
  const results = await Promise.all(
    subjects.map((sub) => {
      const id = makeMarkSheetId(examId, className, shift, section, sub.id);
      return getExamMarkSheet(instituteId, id);
    })
  );
  return results.filter((docItem): docItem is ExamMarkSheetDoc => docItem !== null);
}

export async function processAndSaveExamResult(params: {
  instituteId: string;
  uid: string;
  exam: ExamTermRecord;
  className: string;
  shift: string;
  section: string;
  gradingScale: GradingScale;
  gradeRules: GradeRuleItem[];
  students: StudentRecord[];
  subjects: SubjectItem[];
  examSetup?: ExamSetupPayload;
  subjectsConfig?: SubjectsPayload;
}): Promise<ExamResultDoc> {
  const {
    instituteId,
    uid,
    exam,
    className,
    shift,
    section,
    gradingScale,
    gradeRules,
    students,
    subjects,
    examSetup,
    subjectsConfig,
  } = params;

  const examCfg = examSetup?.examConfigs?.[exam.id];
  const roundingMode = examCfg?.roundingMode || 'none';
  const fourthSubjectBonus =
    examCfg !== undefined ? examCfg.fourthSubjectBonus : gradingScale === 'gpa5';
  const fourthMinGpa = examCfg?.fourthSubjectMinGpa ?? 2.0;

  // Subject configurations for this exam year/department/class
  const subCfgRows = (subjectsConfig?.configurations || []).filter(
    (c) =>
      c.active &&
      c.academicYear === exam.academicYear &&
      c.department === exam.department &&
      c.className === className
  );
  const subCfgById = new Map(subCfgRows.map((c) => [c.subjectId, c]));

  // Mark config rules for this exam & class
  const markCfgBySubjectId = new Map(
    (examSetup?.markConfigs || [])
      .filter((m) => m.examId === exam.id && m.className === className)
      .map((m) => [m.subjectId, m])
  );

  // Order candidate subjects if configurations exist
  const orderedSubjects =
    subCfgRows.length > 0
      ? [...subjects].sort((a, b) => {
          const sa = subCfgById.get(a.id)?.serial ?? 9999;
          const sb = subCfgById.get(b.id)?.serial ?? 9999;
          return sa - sb;
        })
      : subjects;

  const markSheets = await loadMarkSheetsForSubjects(
    instituteId,
    exam.id,
    className,
    shift,
    section,
    orderedSubjects
  );

  const activeSheets = markSheets.filter((ms) => Object.keys(ms.entries || {}).length > 0);
  if (activeSheets.length === 0) {
    throw new Error('No saved subject marks found for this class and section yet.');
  }

  // CT Mappings for this semester exam & class
  const activeCtMappings = (examSetup?.ctMappings || []).filter(
    (m) => m.active && m.semesterExamId === exam.id && m.className === className && m.classTestExamIds.length > 0
  );
  const ctSheetsByExamId = new Map<string, Map<string, ExamMarkSheetDoc>>();
  if (activeCtMappings.length > 0) {
    const distinctCtIds = Array.from(new Set(activeCtMappings.flatMap((m) => m.classTestExamIds)));
    await Promise.all(
      distinctCtIds.map(async (ctId) => {
        const docs = await loadMarkSheetsForSubjects(
          instituteId,
          ctId,
          className,
          shift,
          section,
          orderedSubjects
        );
        const bySub = new Map<string, ExamMarkSheetDoc>();
        for (const d of docs) bySub.set(d.subjectId, d);
        ctSheetsByExamId.set(ctId, bySub);
      })
    );
  }

  // Per-student 4th subject & irregular assignments
  const fourthByStudent = new Map<string, string>();
  for (const fa of subjectsConfig?.fourthSubjectAssignments || []) {
    if (
      fa.academicYear === exam.academicYear &&
      fa.department === exam.department &&
      fa.className === className
    ) {
      fourthByStudent.set(fa.studentId, fa.subjectId);
    }
  }

  const irregularByStudent = new Map<string, Set<string>>();
  for (const ia of subjectsConfig?.irregularAssignments || []) {
    if (
      ia.academicYear === exam.academicYear &&
      ia.department === exam.department &&
      ia.className === className &&
      ia.subjectIds.length > 0
    ) {
      irregularByStudent.set(ia.studentId, new Set(ia.subjectIds));
    }
  }

  // Additional Assessments (attendance / co-curricular) & manual attendance counts
  const attendanceAssessment = examCfg?.includeAttendanceMark
    ? (examSetup?.additionalAssessments || []).find(
        (a) =>
          a.examId === exam.id &&
          a.className === className &&
          a.kind === 'attendance' &&
          (a.shift === shift || a.shift === 'All') &&
          (a.section === section || a.section === 'All')
      )
    : undefined;

  const cocurricularAssessment = examCfg?.includeCocurricular
    ? (examSetup?.additionalAssessments || []).find(
        (a) =>
          a.examId === exam.id &&
          a.className === className &&
          a.kind === 'cocurricular' &&
          (a.shift === shift || a.shift === 'All') &&
          (a.section === section || a.section === 'All')
      )
    : undefined;

  const manualAttDoc = (examSetup?.manualAttendanceCounts || []).find(
    (m) =>
      m.examId === exam.id &&
      m.className === className &&
      m.shift === shift &&
      m.section === section
  );

  // Grace marks configuration
  const graceRule = (examSetup?.graceMarkConfigs || []).find(
    (g) => g.active && g.examId === exam.id && (g.className === className || g.className === 'All')
  );

  const subjectColumns: ExamResultSubjectCol[] = activeSheets.map((ms) => {
    const sCfg = subCfgById.get(ms.subjectId);
    const mCfg = markCfgBySubjectId.get(ms.subjectId);
    return {
      subjectId: ms.subjectId,
      subjectCode: ms.subjectCode,
      subjectName: ms.subjectName,
      subjectType: sCfg?.subjectType || ms.subjectType,
      fullMarks: mCfg?.fullMarks || sCfg?.fullMarks || ms.fullMarks,
      passMarks: mCfg?.passMarks || sCfg?.passMarks || ms.passMarks,
    };
  });
  const colMetaBySubId = new Map(subjectColumns.map((c) => [c.subjectId, c]));

  const maxScalePoint = gradingScale === 'cgpa4' ? 4.0 : 5.0;

  const rawRows: ExamStudentTabulationRow[] = students.map((stu) => {
    const subjBreakdowns: Record<string, ExamStudentSubjectBreakdown> = {};
    const studentFourthId = fourthByStudent.get(stu.id);
    const studentIrregularSet = irregularByStudent.get(stu.id);

    for (const ms of activeSheets) {
      if (studentIrregularSet && !studentIrregularSet.has(ms.subjectId)) {
        continue;
      }
      const entry = ms.entries?.[stu.id];
      if (!entry) continue;

      const colMeta = colMetaBySubId.get(ms.subjectId)!;
      const mCfg = markCfgBySubjectId.get(ms.subjectId);
      const effectiveFull = colMeta.fullMarks;
      const effectivePass = colMeta.passMarks;

      // Blend CT marks if CT Mapping exists and mark entry didn't already freeze a CT value
      let ctScore: number | undefined = entry.ctMark;
      if (activeCtMappings.length > 0 && ctScore === undefined && !entry.absent) {
        const mapping = activeCtMappings[0];
        const ratios: number[] = [];
        for (const ctExamId of mapping.classTestExamIds) {
          const ctSheet = ctSheetsByExamId.get(ctExamId)?.get(ms.subjectId);
          const ctEntry = ctSheet?.entries?.[stu.id];
          if (ctSheet && ctEntry && !ctEntry.absent && ctSheet.fullMarks > 0) {
            ratios.push(ctEntry.total / ctSheet.fullMarks);
          }
        }
        if (ratios.length > 0) {
          const ctCap =
            mCfg?.ctMax && mCfg.ctMax > 0
              ? mCfg.ctMax
              : Number(((effectiveFull * (mapping.weightPct || 20)) / 100).toFixed(2));
          let combinedRatio = 0;
          if (mapping.countMode === 'best') {
            combinedRatio = Math.max(...ratios);
          } else if (mapping.countMode === 'average') {
            combinedRatio = ratios.reduce((a, b) => a + b, 0) / ratios.length;
          } else {
            combinedRatio = Math.min(1, ratios.reduce((a, b) => a + b, 0));
          }
          ctScore = Number((combinedRatio * ctCap).toFixed(2));
        }
      }

      const recomputed =
        ctScore !== undefined || roundingMode !== 'none' || mCfg !== undefined
          ? computeMarkEntry(
              {
                written: entry.written,
                mcq: entry.mcq,
                practical: entry.practical,
                ctMark: ctScore,
                ctMax: mCfg?.ctMax,
                absent: entry.absent,
                fullMarks: effectiveFull,
                passMarks: effectivePass,
                writtenMax: mCfg?.writtenMax ?? ms.writtenMax,
                mcqMax: mCfg?.mcqMax ?? ms.mcqMax,
                practicalMax: mCfg?.practicalMax ?? ms.practicalMax,
                writtenPass: mCfg?.writtenPass,
                mcqPass: mCfg?.mcqPass,
                practicalPass: mCfg?.practicalPass,
                passMode: mCfg?.passMode || examCfg?.passMode || exam.passMode,
                roundingMode,
              },
              gradeRules
            )
          : entry;

      const isFourth = studentFourthId
        ? ms.subjectId === studentFourthId
        : colMeta.subjectType === 'Optional (4th)';

      subjBreakdowns[ms.subjectId] = {
        written: recomputed.written,
        mcq: recomputed.mcq,
        practical: recomputed.practical,
        ...(ctScore !== undefined ? { ctMark: ctScore } : {}),
        ...(isFourth ? { fourthSubject: true } : {}),
        total: recomputed.total,
        fullMarks: effectiveFull,
        grade: recomputed.grade,
        gpa: recomputed.gpa,
        absent: recomputed.absent,
        passed: recomputed.passed,
      };
    }

    // Apply Grace Marks if configured for borderline failures
    if (graceRule && graceRule.maxGracePerSubject > 0 && graceRule.maxTotalGrace > 0) {
      const failingCompulsory: Array<{ subId: string; shortfall: number; mCfg: ReturnType<typeof markCfgBySubjectId.get> }> = [];
      for (const [subId, bd] of Object.entries(subjBreakdowns)) {
        if (bd.fourthSubject || bd.absent || bd.passed) continue;
        const colMeta = colMetaBySubId.get(subId);
        const passThreshold = colMeta?.passMarks ?? 33;
        const shortfall = Math.max(0, Math.ceil(passThreshold - bd.total));
        if (shortfall > 0 && shortfall <= graceRule.maxGracePerSubject) {
          failingCompulsory.push({ subId, shortfall, mCfg: markCfgBySubjectId.get(subId) });
        } else {
          // Failed by component with total >= passMarks or exceeds per-subject grace cap: cannot grace-pass cleanly
          failingCompulsory.push({ subId, shortfall: 999999, mCfg: markCfgBySubjectId.get(subId) });
        }
      }

      const eligibleTotal = failingCompulsory.reduce((acc, f) => acc + f.shortfall, 0);
      if (
        failingCompulsory.length > 0 &&
        failingCompulsory.length <= graceRule.maxSubjectsForGrace &&
        eligibleTotal <= graceRule.maxTotalGrace
      ) {
        for (const f of failingCompulsory) {
          const bd = subjBreakdowns[f.subId];
          const newTotal = Math.min(bd.fullMarks, bd.total + f.shortfall);
          const newPct = Number(((newTotal / Math.max(1, bd.fullMarks)) * 100).toFixed(2));
          const { grade, point } = calculateGradeAndPoint(newPct, gradeRules);
          const minPassRule = [...gradeRules].filter((r) => r.point > 0).sort((a, b) => a.point - b.point)[0];
          bd.total = newTotal;
          bd.graceApplied = f.shortfall;
          bd.passed = true;
          bd.grade = point > 0 ? grade : minPassRule?.grade || 'D';
          bd.gpa = point > 0 ? point : minPassRule?.point || 1.0;
        }
      }
    }

    let totalObtained = 0;
    let totalFull = 0;
    let compulsoryGpaSum = 0;
    let compulsoryCount = 0;
    let optionalBonus = 0;
    let allCompulsoryPassed = true;

    for (const bd of Object.values(subjBreakdowns)) {
      totalObtained += bd.total;
      totalFull += bd.fullMarks;

      if (bd.fourthSubject) {
        if (fourthSubjectBonus && bd.passed) {
          optionalBonus += Math.max(0, bd.gpa - fourthMinGpa);
        }
      } else {
        compulsoryCount += 1;
        compulsoryGpaSum += bd.gpa;
        if (!bd.passed || bd.absent) {
          allCompulsoryPassed = false;
        }
      }
    }

    // Add optional Attendance & Co-curricular marks if configured on the exam
    const attRaw = attendanceAssessment?.records?.[stu.id]?.score;
    const attendanceScore =
      attendanceAssessment && typeof attRaw === 'number'
        ? Math.max(0, Math.min(attRaw, attendanceAssessment.maxMarks))
        : undefined;
    if (attendanceAssessment && attendanceScore !== undefined) {
      totalObtained += attendanceScore;
      totalFull += attendanceAssessment.maxMarks;
    }

    const cocRaw = cocurricularAssessment?.records?.[stu.id]?.score;
    const cocurricularScore =
      cocurricularAssessment && typeof cocRaw === 'number'
        ? Math.max(0, Math.min(cocRaw, cocurricularAssessment.maxMarks))
        : undefined;
    if (cocurricularAssessment && cocurricularScore !== undefined) {
      totalObtained += cocurricularScore;
      totalFull += cocurricularAssessment.maxMarks;
    }

    const hasAnySubject = Object.keys(subjBreakdowns).length > 0;
    const passed = hasAnySubject && compulsoryCount > 0 && allCompulsoryPassed;
    let gpa = 0;
    if (passed && compulsoryCount > 0) {
      gpa = Math.min(maxScalePoint, (compulsoryGpaSum + optionalBonus) / compulsoryCount);
      gpa = Number(gpa.toFixed(2));
    }

    const letterGrade = gradeFromGpa(gpa, passed, gradeRules);
    const presentDays = manualAttDoc?.counts?.[stu.id];

    return {
      studentId: stu.id,
      studentCode: stu.studentCode,
      roll: stu.roll,
      name: stu.name,
      group: stu.group,
      subjects: subjBreakdowns,
      totalObtained: Number(totalObtained.toFixed(2)),
      totalFull,
      gpa,
      letterGrade,
      passed,
      meritPosition: 0,
      ...(attendanceScore !== undefined ? { attendanceScore } : {}),
      ...(cocurricularScore !== undefined ? { cocurricularScore } : {}),
      ...(typeof presentDays === 'number' && manualAttDoc
        ? { presentDays, workingDays: manualAttDoc.totalWorkingDays }
        : {}),
    };
  });

  // Rank passed students by GPA desc, Total Obtained desc, Roll asc
  const passedSorted = rawRows
    .filter((r) => r.passed)
    .sort((a, b) => {
      if (b.gpa !== a.gpa) return b.gpa - a.gpa;
      if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
      return (Number(a.roll) || 999999) - (Number(b.roll) || 999999);
    });

  const rankById = new Map<string, number>();
  passedSorted.forEach((r, idx) => {
    rankById.set(r.studentId, idx + 1);
  });

  const rows: ExamStudentTabulationRow[] = rawRows
    .map((r) => ({
      ...r,
      meritPosition: rankById.get(r.studentId) || 0,
    }))
    .sort((a, b) => (Number(a.roll) || 999999) - (Number(b.roll) || 999999));

  const passedCount = rows.filter((r) => r.passed).length;
  const totalAppeared = rows.filter((r) => Object.keys(r.subjects).length > 0).length;
  const failedCount = Math.max(0, totalAppeared - passedCount);
  const highestTotal = rows.reduce((max, r) => Math.max(max, r.totalObtained), 0);

  const summary: ExamResultSummary = {
    totalAppeared,
    passedCount,
    failedCount,
    passRate: totalAppeared > 0 ? Math.round((passedCount / totalAppeared) * 100) : 0,
    highestTotal,
  };

  const resultId = makeResultId(exam.id, className, shift, section);
  const path = `institutes/${instituteId}/examResults/${resultId}`;
  const ref = doc(db, 'institutes', instituteId, 'examResults', resultId);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      const payload: ExamResultDoc = {
        resultId,
        instituteId,
        examId: exam.id,
        examTitle: exam.title,
        academicYear: exam.academicYear,
        department: exam.department,
        className,
        shift,
        section,
        gradingScale,
        subjectColumns,
        rows,
        summary,
        published: exam.published,
        processedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return payload;
    }

    const existingData = existing.data() as ExamResultDoc;
    await updateDoc(ref, {
      examTitle: exam.title,
      gradingScale,
      subjectColumns,
      rows,
      summary,
      published: existingData.published,
      processedByUid: uid,
      updatedAt: serverTimestamp(),
    });

    return {
      resultId,
      instituteId,
      examId: exam.id,
      examTitle: exam.title,
      academicYear: exam.academicYear,
      department: exam.department,
      className,
      shift,
      section,
      gradingScale,
      subjectColumns,
      rows,
      summary,
      published: existingData.published,
      processedByUid: uid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getExamResult(
  instituteId: string,
  resultId: string
): Promise<ExamResultDoc | null> {
  const path = `institutes/${instituteId}/examResults/${resultId}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'examResults', resultId));
    return snap.exists() ? (snap.data() as ExamResultDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function togglePublishExamResult(
  instituteId: string,
  uid: string,
  resultId: string,
  published: boolean
): Promise<void> {
  const path = `institutes/${instituteId}/examResults/${resultId}`;
  try {
    await updateDoc(doc(db, 'institutes', instituteId, 'examResults', resultId), {
      published,
      processedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateExamResultMeritPositions(
  instituteId: string,
  uid: string,
  resultId: string,
  rows: ExamStudentTabulationRow[]
): Promise<void> {
  const path = `institutes/${instituteId}/examResults/${resultId}`;
  try {
    await updateDoc(doc(db, 'institutes', instituteId, 'examResults', resultId), {
      rows,
      processedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function computeCombinedResult(params: {
  instituteId: string;
  config: CombinedResultConfig;
  shift: string;
  section: string;
  gradingScale: GradingScale;
  gradeRules: GradeRuleItem[];
}): Promise<{ snapshot: CombinedResultSnapshot; missingExams: string[] }> {
  const { instituteId, config, shift, section, gradingScale, gradeRules } = params;
  const weights = config.examWeights.filter((w) => w.weightPct > 0);
  const loadedDocs = await Promise.all(
    weights.map(async (w) => {
      const resultId = makeResultId(w.examId, config.className, shift, section);
      const docData = await getExamResult(instituteId, resultId);
      return { weight: w, docData };
    })
  );

  const missingExams = loadedDocs
    .filter((item) => !item.docData)
    .map((item) => item.weight.examTitle);

  const studentMap = new Map<
    string,
    {
      studentId: string;
      studentCode: string;
      roll: string;
      name: string;
      group: string;
      scoresByExam: Map<string, ExamStudentTabulationRow>;
    }
  >();

  for (const { weight, docData } of loadedDocs) {
    if (!docData) continue;
    for (const row of docData.rows) {
      let bucket = studentMap.get(row.studentId);
      if (!bucket) {
        bucket = {
          studentId: row.studentId,
          studentCode: row.studentCode,
          roll: row.roll,
          name: row.name,
          group: row.group,
          scoresByExam: new Map(),
        };
        studentMap.set(row.studentId, bucket);
      }
      bucket.scoresByExam.set(weight.examId, row);
    }
  }

  const totalWeight = weights.reduce((acc, w) => acc + w.weightPct, 0) || 100;

  const rawRows: Omit<CombinedStudentRow, 'meritPosition'>[] = Array.from(studentMap.values()).map(
    (st) => {
      const examScores: CombinedStudentExamScore[] = [];
      const failedExams: string[] = [];
      let weightedTotal = 0;
      let weightedFull = 0;
      let weightedGpaSum = 0;

      for (const w of weights) {
        const row = st.scoresByExam.get(w.examId);
        const factor = w.weightPct / totalWeight;
        const obt = row ? row.totalObtained : 0;
        const full = row ? row.totalFull : 0;
        const wObt = Math.round(obt * factor * 100) / 100;
        const wFull = Math.round(full * factor * 100) / 100;
        const examPassed = row ? row.passed : false;

        if (!examPassed) {
          failedExams.push(w.examTitle);
        }

        weightedTotal += wObt;
        weightedFull += wFull;
        weightedGpaSum += (row ? row.gpa : 0) * factor;

        examScores.push({
          examId: w.examId,
          examTitle: w.examTitle,
          weightPct: w.weightPct,
          totalObtained: obt,
          totalFull: full,
          weightedObtained: wObt,
          weightedFull: wFull,
          gpa: row ? row.gpa : 0,
          letterGrade: row ? row.letterGrade : 'F',
          passed: examPassed,
        });
      }

      weightedTotal = Math.round(weightedTotal * 100) / 100;
      weightedFull = Math.round(weightedFull * 100) / 100;
      const percentage =
        weightedFull > 0 ? Math.round((weightedTotal / weightedFull) * 10000) / 100 : 0;
      const calcFromPct = calculateGradeAndPoint(percentage, gradeRules);

      const passed =
        config.passRule === 'all-pass'
          ? failedExams.length === 0 && weightedFull > 0
          : calcFromPct.point > 0 && weightedFull > 0;

      const finalGpa = passed
        ? Math.round((config.passRule === 'all-pass' ? weightedGpaSum : calcFromPct.point) * 100) /
          100
        : 0;

      const finalGrade = passed ? calcFromPct.grade : 'F';

      return {
        studentId: st.studentId,
        studentCode: st.studentCode,
        roll: st.roll,
        name: st.name,
        group: st.group,
        examScores,
        weightedTotal,
        weightedFull,
        percentage,
        gpa: finalGpa,
        letterGrade: finalGrade,
        passed,
        failedExams,
      };
    }
  );

  const passedSorted = rawRows
    .filter((r) => r.passed)
    .sort((a, b) => {
      if (b.gpa !== a.gpa) return b.gpa - a.gpa;
      if (b.weightedTotal !== a.weightedTotal) return b.weightedTotal - a.weightedTotal;
      return (Number(a.roll) || 999999) - (Number(b.roll) || 999999);
    });

  const rankById = new Map<string, number>();
  passedSorted.forEach((r, idx) => rankById.set(r.studentId, idx + 1));

  const rows: CombinedStudentRow[] = rawRows
    .map((r) => ({
      ...r,
      meritPosition: rankById.get(r.studentId) || 0,
    }))
    .sort((a, b) => (Number(a.roll) || 999999) - (Number(b.roll) || 999999));

  const totalAppeared = rows.length;
  const passedCount = rows.filter((r) => r.passed).length;
  const failedCount = Math.max(0, totalAppeared - passedCount);
  const highestTotal = rows.reduce((max, r) => Math.max(max, r.weightedTotal), 0);

  const snapId = `comb_${toSafeSlug(config.id)}_${toSafeSlug(config.className)}_${toSafeSlug(shift)}_${toSafeSlug(section)}`;

  const snapshot: CombinedResultSnapshot = {
    id: snapId,
    combinedId: config.id,
    combinedName: config.name,
    academicYear: config.academicYear,
    department: config.department,
    className: config.className,
    shift,
    section,
    gradingScale,
    examWeights: weights,
    passRule: config.passRule,
    rows,
    summary: {
      totalAppeared,
      passedCount,
      failedCount,
      passRate: totalAppeared > 0 ? Math.round((passedCount / totalAppeared) * 100) : 0,
      highestTotal,
    },
    published: config.published,
    processedAt: new Date().toISOString(),
  };

  return { snapshot, missingExams };
}
