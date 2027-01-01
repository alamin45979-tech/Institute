import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import type {
  ExamResultDoc,
  ExamStudentTabulationRow,
  GradeRuleItem,
  Institute,
  StudentRecord,
} from '../types/portal';
import type { TranscriptDisplayOptions } from '../components/AcademicTranscriptSheet';
import {
  buildTranscriptSerial,
  computeHighestCombinedByGroup,
  computePublicTranscriptToken,
  computeTranscriptVerificationCode,
  type ConductRating,
  type TranscriptAssets,
} from './transcriptUtils';

export interface PublicTranscriptStatsOverride {
  totalStudents: number;
  highestBySub: Record<string, number>;
  highestCombinedByGroup: Record<string, number>;
  hasPracticalBySub: Record<string, boolean>;
  hasCtBySub: Record<string, boolean>;
}

export interface PublicTranscriptSnapshot {
  v: 1;
  token: string;
  serialNo: string;
  verifyCode: string;
  issuedAt: string;
  published: boolean;
  institute: Pick<
    Institute,
    | 'id'
    | 'code'
    | 'name'
    | 'nameBn'
    | 'address'
    | 'phone'
    | 'principalName'
    | 'logoInitials'
    | 'logoDataUrl'
  >;
  resultDoc: Pick<
    ExamResultDoc,
    | 'resultId'
    | 'instituteId'
    | 'examId'
    | 'examTitle'
    | 'academicYear'
    | 'className'
    | 'shift'
    | 'section'
    | 'gradingScale'
    | 'subjectColumns'
    | 'summary'
    | 'published'
  >;
  row: ExamStudentTabulationRow;
  student: {
    name?: string;
    nameBn?: string;
    fatherName?: string;
    fatherNameBn?: string;
    motherName?: string;
    motherNameBn?: string;
    session?: string;
    dateOfBirth?: string;
    photoUrl?: string;
  } | null;
  gradeRules: GradeRuleItem[];
  classOrder: string[];
  assets: TranscriptAssets;
  conduct: ConductRating;
  options: TranscriptDisplayOptions;
  statsOverride: PublicTranscriptStatsOverride;
}

export interface PublicTranscriptRecord {
  token: string;
  instituteId: string;
  serialNo: string;
  verifyCode: string;
  active: boolean;
  snapshot: PublicTranscriptSnapshot;
}

const MAX_SNAPSHOT_JSON_CHARS = 265000;

function isLargeDataUrl(value: string | undefined, maxChars: number): boolean {
  return Boolean(value && value.startsWith('data:') && value.length > maxChars);
}

function computeStatsOverride(resultDoc: ExamResultDoc): PublicTranscriptStatsOverride {
  const highestBySub: Record<string, number> = {};
  const hasPracticalBySub: Record<string, boolean> = {};
  const hasCtBySub: Record<string, boolean> = {};

  for (const col of resultDoc.subjectColumns) {
    let max = 0;
    let anyPr = false;
    let anyCt = false;
    for (const r of resultDoc.rows) {
      const sub = r.subjects[col.subjectId];
      if (!sub) continue;
      if (!sub.absent && sub.total > max) max = sub.total;
      if ((sub.practical || 0) > 0) anyPr = true;
      if (sub.ctMark !== undefined && sub.ctMark !== null) anyCt = true;
    }
    highestBySub[col.subjectId] = max;
    hasPracticalBySub[col.subjectId] = anyPr;
    hasCtBySub[col.subjectId] = anyCt;
  }

  return {
    totalStudents: resultDoc.rows.length,
    highestBySub,
    highestCombinedByGroup: computeHighestCombinedByGroup(resultDoc),
    hasPracticalBySub,
    hasCtBySub,
  };
}

export function buildPublicTranscriptSnapshot(params: {
  institute: Institute;
  resultDoc: ExamResultDoc;
  row: ExamStudentTabulationRow;
  student?: StudentRecord | null;
  gradeRules?: GradeRuleItem[];
  classOrder?: string[];
  assets?: TranscriptAssets;
  conduct?: ConductRating;
  options: TranscriptDisplayOptions;
  statsOverride?: PublicTranscriptStatsOverride;
}): { token: string; serialNo: string; verifyCode: string; snapshotJson: string } {
  const { institute, resultDoc, row, student, gradeRules, classOrder, assets, conduct, options } =
    params;

  const serialNo = buildTranscriptSerial(
    institute.code,
    resultDoc.academicYear,
    row.studentCode,
    row.roll,
    row.studentId
  );
  const verifyCode = computeTranscriptVerificationCode(institute.id, resultDoc, row);
  const token = computePublicTranscriptToken(
    institute.id,
    resultDoc.resultId,
    row.studentId,
    verifyCode
  );
  const statsOverride = params.statsOverride || computeStatsOverride(resultDoc);

  // Strictly sanitized snapshot: NO mobile, NO birth reg no, NO religion/blood/guardian phone, NO other students' rows.
  const baseSnapshot: PublicTranscriptSnapshot = {
    v: 1,
    token,
    serialNo,
    verifyCode,
    issuedAt: new Date().toISOString(),
    published: Boolean(resultDoc.published),
    institute: {
      id: institute.id,
      code: institute.code,
      name: institute.name,
      nameBn: institute.nameBn,
      address: institute.address,
      phone: institute.phone,
      principalName: institute.principalName,
      logoInitials: institute.logoInitials,
      logoDataUrl: isLargeDataUrl(institute.logoDataUrl, 120000)
        ? undefined
        : institute.logoDataUrl,
    },
    resultDoc: {
      resultId: resultDoc.resultId,
      instituteId: resultDoc.instituteId,
      examId: resultDoc.examId,
      examTitle: resultDoc.examTitle,
      academicYear: resultDoc.academicYear,
      className: resultDoc.className,
      shift: resultDoc.shift || '',
      section: resultDoc.section,
      gradingScale: resultDoc.gradingScale,
      subjectColumns: resultDoc.subjectColumns,
      summary: resultDoc.summary,
      published: Boolean(resultDoc.published),
    },
    row,
    student: student
      ? {
          name: student.name,
          nameBn: student.nameBn,
          fatherName: student.fatherName,
          fatherNameBn: student.fatherNameBn,
          motherName: student.motherName,
          motherNameBn: student.motherNameBn,
          session: student.session,
          dateOfBirth: student.dateOfBirth,
          photoUrl: isLargeDataUrl(student.photoUrl, 120000) ? undefined : student.photoUrl,
        }
      : null,
    gradeRules: gradeRules && gradeRules.length > 0 ? gradeRules : [],
    classOrder: classOrder && classOrder.length > 0 ? classOrder : [],
    assets: {
      teacherSignUrl: isLargeDataUrl(assets?.teacherSignUrl, 60000)
        ? undefined
        : assets?.teacherSignUrl,
      principalSignUrl: isLargeDataUrl(assets?.principalSignUrl, 60000)
        ? undefined
        : assets?.principalSignUrl,
      officialSealUrl: isLargeDataUrl(assets?.officialSealUrl, 60000)
        ? undefined
        : assets?.officialSealUrl,
    },
    conduct: conduct || '',
    options,
    statsOverride,
  };

  // Progressive payload size guard so Firestore doc limit is never exceeded
  let json = JSON.stringify(baseSnapshot);
  if (json.length > MAX_SNAPSHOT_JSON_CHARS) {
    baseSnapshot.assets = {};
    json = JSON.stringify(baseSnapshot);
  }
  if (json.length > MAX_SNAPSHOT_JSON_CHARS && baseSnapshot.student?.photoUrl?.startsWith('data:')) {
    baseSnapshot.student = { ...baseSnapshot.student, photoUrl: undefined };
    json = JSON.stringify(baseSnapshot);
  }
  if (
    json.length > MAX_SNAPSHOT_JSON_CHARS &&
    baseSnapshot.institute.logoDataUrl?.startsWith('data:')
  ) {
    baseSnapshot.institute = { ...baseSnapshot.institute, logoDataUrl: undefined };
    json = JSON.stringify(baseSnapshot);
  }

  return { token, serialNo, verifyCode, snapshotJson: json };
}

export async function syncSinglePublicTranscript(params: {
  institute: Institute;
  resultDoc: ExamResultDoc;
  row: ExamStudentTabulationRow;
  student?: StudentRecord | null;
  gradeRules?: GradeRuleItem[];
  classOrder?: string[];
  assets?: TranscriptAssets;
  conduct?: ConductRating;
  options: TranscriptDisplayOptions;
  updatedByUid: string;
  statsOverride?: PublicTranscriptStatsOverride;
}): Promise<{ token: string; verifyCode: string; skipped: boolean }> {
  const { token, serialNo, verifyCode, snapshotJson } = buildPublicTranscriptSnapshot(params);
  const ref = doc(db, 'publicTranscripts', token);

  const existingSnap = await getDoc(ref);
  if (existingSnap.exists()) {
    const existing = existingSnap.data();
    // Skip redundant write when serialized content (ignoring issuedAt timestamp) is identical
    const normalize = (raw: unknown) => {
      if (typeof raw !== 'string') return '';
      return raw.replace(/"issuedAt":"[^"]*"/, '');
    };
    if (
      existing.active === true &&
      existing.verifyCode === verifyCode &&
      normalize(existing.snapshotJson) === normalize(snapshotJson)
    ) {
      return { token, verifyCode, skipped: true };
    }
    await updateDoc(ref, {
      serialNo,
      verifyCode,
      active: true,
      snapshotJson,
      updatedByUid: params.updatedByUid,
      updatedAt: serverTimestamp(),
    });
    return { token, verifyCode, skipped: false };
  }

  await setDoc(ref, {
    token,
    instituteId: params.institute.id,
    serialNo,
    verifyCode,
    active: true,
    snapshotJson,
    updatedByUid: params.updatedByUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return { token, verifyCode, skipped: false };
}

export async function syncPublicTranscriptBatch(params: {
  institute: Institute;
  resultDoc: ExamResultDoc;
  rows: ExamStudentTabulationRow[];
  studentById: Map<string, StudentRecord>;
  gradeRules?: GradeRuleItem[];
  classOrder?: string[];
  assets?: TranscriptAssets;
  conductMap: Record<string, ConductRating>;
  options: TranscriptDisplayOptions;
  updatedByUid: string;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ synced: number; skipped: number; failed: number }> {
  const statsOverride = computeStatsOverride(params.resultDoc);
  const total = params.rows.length;
  let done = 0;
  let synced = 0;
  let skipped = 0;
  let failed = 0;

  const CHUNK = 4;
  for (let i = 0; i < total; i += CHUNK) {
    const slice = params.rows.slice(i, i + CHUNK);
    const results = await Promise.allSettled(
      slice.map((row) =>
        syncSinglePublicTranscript({
          institute: params.institute,
          resultDoc: params.resultDoc,
          row,
          student: params.studentById.get(row.studentId) || null,
          gradeRules: params.gradeRules,
          classOrder: params.classOrder,
          assets: params.assets,
          conduct: params.conductMap[row.studentId] || '',
          options: { ...params.options, customRemark: '' },
          updatedByUid: params.updatedByUid,
          statsOverride,
        })
      )
    );
    for (const r of results) {
      done += 1;
      if (r.status === 'fulfilled') {
        if (r.value.skipped) skipped += 1;
        else synced += 1;
      } else {
        failed += 1;
        console.warn('Public transcript sync failed:', r.reason);
      }
    }
    params.onProgress?.(done, total);
  }

  return { synced, skipped, failed };
}

export async function fetchPublicTranscript(token: string): Promise<PublicTranscriptRecord | null> {
  const clean = token.trim();
  if (!clean || !/^[a-zA-Z0-9_-]{1,128}$/.test(clean)) return null;
  const snap = await getDoc(doc(db, 'publicTranscripts', clean));
  if (!snap.exists()) return null;
  const data = snap.data();
  if (!data || typeof data.snapshotJson !== 'string') return null;
  const parsed = JSON.parse(data.snapshotJson) as PublicTranscriptSnapshot;
  return {
    token: String(data.token || clean),
    instituteId: String(data.instituteId || ''),
    serialNo: String(data.serialNo || parsed.serialNo || ''),
    verifyCode: String(data.verifyCode || parsed.verifyCode || ''),
    active: data.active === true,
    snapshot: parsed,
  };
}
