import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  AttendanceDailyTotal,
  AttendanceSheetDoc,
  AttendanceStatus,
  AttendanceSummaryCounts,
  AttendanceSummaryDoc,
  Institute,
  InstituteStats,
  LeaveApplication,
  LeaveRecordDoc,
  LeaveTypeItem,
  StudentIndexPayload,
  StudentPromotionBatch,
  StudentPromotionSnapshotItem,
  StudentRecord,
  StudentRegistryDoc,
  StudentRegistryMeta,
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

export function makeRegistryId(academicYear: string, department: string, className: string): string {
  const raw = `reg_${toSafeSlug(academicYear)}_${toSafeSlug(department)}_${toSafeSlug(className)}`;
  return raw.slice(0, 120);
}

export function isValidSixDigitStudentCode(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

export function generateNextSixDigitStudentCode(
  academicYear: string,
  existingCodes: Iterable<string>,
  startSeq?: number
): string {
  const yr = academicYear.replace(/[^0-9]/g, '').slice(-2).padStart(2, '0') || '26';
  const used = new Set<string>();
  let maxSeq = 0;

  for (const raw of existingCodes) {
    const code = (raw || '').trim();
    if (!code) continue;
    used.add(code);
    if (/^\d{6}$/.test(code) && code.startsWith(yr)) {
      const seq = Number.parseInt(code.slice(2), 10);
      if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  }

  let seq = Math.max(1, startSeq ?? maxSeq + 1);
  let candidate = `${yr}${String(seq).padStart(4, '0')}`;
  while (seq <= 9999 && used.has(candidate)) {
    seq += 1;
    candidate = `${yr}${String(seq).padStart(4, '0')}`;
  }

  if (seq <= 9999 && !used.has(candidate) && candidate.length === 6) {
    return candidate;
  }

  let fallback = 100001;
  while (fallback <= 999999 && used.has(String(fallback))) {
    fallback += 1;
  }
  return String(fallback);
}

export function makeSheetId(
  date: string,
  mode: 'daily' | 'exam',
  academicYear: string,
  department: string,
  className: string,
  shift: string,
  section: string
): string {
  const raw = `att_${toSafeSlug(date)}_${mode}_${toSafeSlug(academicYear)}_${toSafeSlug(department)}_${toSafeSlug(className)}_${toSafeSlug(shift)}_${toSafeSlug(section)}`;
  return raw.slice(0, 120);
}

export function makeMonthId(date: string): string {
  const parts = date.split('-');
  if (parts.length >= 2) {
    return `${parts[0]}_${parts[1]}`.replace(/[^a-zA-Z0-9_-]/g, '');
  }
  return '2026_01';
}

export async function loadAllStudents(instituteId: string): Promise<{
  students: StudentRecord[];
  index: StudentIndexPayload;
}> {
  const idx = (await getAcademicConfig<StudentIndexPayload>(instituteId, 'studentIndex')) || {
    registries: [],
  };

  if (!idx.registries.length) {
    return { students: [], index: idx };
  }

  const docs = await Promise.all(
    idx.registries.map(async (meta) => {
      const path = `institutes/${instituteId}/studentRegistries/${meta.registryId}`;
      try {
        const snap = await getDoc(doc(db, 'institutes', instituteId, 'studentRegistries', meta.registryId));
        return snap.exists() ? (snap.data() as StudentRegistryDoc) : null;
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, path);
      }
    })
  );

  const all: StudentRecord[] = [];
  for (const reg of docs) {
    if (reg?.students?.length) {
      all.push(...reg.students);
    }
  }
  return { students: all, index: idx };
}

export function computeInstituteStudentStats(
  students: StudentRecord[],
  prevStats: InstituteStats
): InstituteStats {
  let activeStudents = 0;
  let maleStudents = 0;
  let femaleStudents = 0;
  let otherStudents = 0;

  for (const s of students) {
    if (s.status === 'active') activeStudents += 1;
    if (s.gender === 'Male') maleStudents += 1;
    else if (s.gender === 'Female') femaleStudents += 1;
    else otherStudents += 1;
  }

  return {
    ...prevStats,
    totalStudents: students.length,
    activeStudents,
    maleStudents,
    femaleStudents,
    otherStudents,
  };
}

async function syncInstituteStats(
  instituteId: string,
  allStudents: StudentRecord[],
  prevStats: InstituteStats
): Promise<InstituteStats> {
  const nextStats = computeInstituteStudentStats(allStudents, prevStats);
  const path = `institutes/${instituteId}`;
  try {
    await updateDoc(doc(db, 'institutes', instituteId), {
      stats: nextStats,
      updatedAt: serverTimestamp(),
    });
    return nextStats;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function saveRegistryDoc(
  instituteId: string,
  uid: string,
  meta: { academicYear: string; department: string; className: string },
  students: StudentRecord[]
): Promise<StudentRegistryMeta> {
  const registryId = makeRegistryId(meta.academicYear, meta.department, meta.className);
  const path = `institutes/${instituteId}/studentRegistries/${registryId}`;
  const ref = doc(db, 'institutes', instituteId, 'studentRegistries', registryId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        registryId,
        instituteId,
        academicYear: meta.academicYear,
        department: meta.department,
        className: meta.className,
        students,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        students,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }
    return {
      registryId,
      academicYear: meta.academicYear,
      department: meta.department,
      className: meta.className,
      count: students.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function enrollStudentsBatch(
  institute: Institute,
  uid: string,
  newStudents: StudentRecord[]
): Promise<{ allStudents: StudentRecord[]; nextStats: InstituteStats }> {
  const { students: existingAll, index } = await loadAllStudents(institute.id);
  if (existingAll.length + newStudents.length > institute.studentLimit) {
    throw new Error(
      `Student limit exceeded (${existingAll.length + newStudents.length} / ${institute.studentLimit}). Ask Super Admin to raise the quota.`
    );
  }

  const byReg = new Map<string, { meta: { academicYear: string; department: string; className: string }; list: StudentRecord[] }>();

  for (const s of [...existingAll, ...newStudents]) {
    const rId = makeRegistryId(s.academicYear, s.department, s.className);
    if (!byReg.has(rId)) {
      byReg.set(rId, {
        meta: { academicYear: s.academicYear, department: s.department, className: s.className },
        list: [],
      });
    }
    byReg.get(rId)!.list.push(s);
  }

  const nextMetas: StudentRegistryMeta[] = [...index.registries];
  const touchedRegIds = new Set<string>(
    newStudents.map((s) => makeRegistryId(s.academicYear, s.department, s.className))
  );

  for (const regId of touchedRegIds) {
    const bucket = byReg.get(regId);
    if (!bucket) continue;
    const savedMeta = await saveRegistryDoc(institute.id, uid, bucket.meta, bucket.list);
    const existingIdx = nextMetas.findIndex((m) => m.registryId === regId);
    if (existingIdx >= 0) {
      nextMetas[existingIdx] = savedMeta;
    } else {
      nextMetas.push(savedMeta);
    }
  }

  await saveAcademicConfig(institute.id, 'studentIndex', uid, { ...index, registries: nextMetas });

  const combined = [...existingAll, ...newStudents];
  const nextStats = await syncInstituteStats(institute.id, combined, institute.stats);
  return { allStudents: combined, nextStats };
}

export async function updateOrMoveStudent(
  institute: Institute,
  uid: string,
  prevStudent: StudentRecord,
  updatedStudent: StudentRecord
): Promise<{ allStudents: StudentRecord[]; nextStats: InstituteStats }> {
  const { students: existingAll, index } = await loadAllStudents(institute.id);
  const oldRegId = makeRegistryId(prevStudent.academicYear, prevStudent.department, prevStudent.className);
  const newRegId = makeRegistryId(
    updatedStudent.academicYear,
    updatedStudent.department,
    updatedStudent.className
  );

  const nextAll = existingAll.map((s) => (s.id === prevStudent.id ? updatedStudent : s));
  const nextMetas = [...index.registries];

  const writeBucket = async (
    regId: string,
    meta: { academicYear: string; department: string; className: string }
  ) => {
    const list = nextAll.filter(
      (s) => makeRegistryId(s.academicYear, s.department, s.className) === regId
    );
    const savedMeta = await saveRegistryDoc(institute.id, uid, meta, list);
    const idxPos = nextMetas.findIndex((m) => m.registryId === regId);
    if (idxPos >= 0) nextMetas[idxPos] = savedMeta;
    else nextMetas.push(savedMeta);
  };

  await writeBucket(newRegId, {
    academicYear: updatedStudent.academicYear,
    department: updatedStudent.department,
    className: updatedStudent.className,
  });

  if (oldRegId !== newRegId) {
    await writeBucket(oldRegId, {
      academicYear: prevStudent.academicYear,
      department: prevStudent.department,
      className: prevStudent.className,
    });
  }

  await saveAcademicConfig(institute.id, 'studentIndex', uid, { ...index, registries: nextMetas });
  const nextStats = await syncInstituteStats(institute.id, nextAll, institute.stats);
  return { allStudents: nextAll, nextStats };
}

export async function promoteStudentsBatch(
  institute: Institute,
  uid: string,
  selectedIds: string[],
  target: {
    academicYear: string;
    session: string;
    department: string;
    className: string;
    shift: string;
    section: string;
    group: string;
  }
): Promise<{ allStudents: StudentRecord[]; nextStats: InstituteStats }> {
  const { students: existingAll, index } = await loadAllStudents(institute.id);
  const selectedSet = new Set(selectedIds);
  const touchedRegIds = new Set<string>();
  const regMetaMap = new Map<string, { academicYear: string; department: string; className: string }>();

  const nextAll = existingAll.map((s) => {
    if (!selectedSet.has(s.id)) return s;
    const oldRegId = makeRegistryId(s.academicYear, s.department, s.className);
    touchedRegIds.add(oldRegId);
    regMetaMap.set(oldRegId, {
      academicYear: s.academicYear,
      department: s.department,
      className: s.className,
    });

    const promoted: StudentRecord = {
      ...s,
      academicYear: target.academicYear,
      session: target.session,
      department: target.department,
      className: target.className,
      shift: target.shift,
      section: target.section,
      group: target.group,
    };
    const newRegId = makeRegistryId(promoted.academicYear, promoted.department, promoted.className);
    touchedRegIds.add(newRegId);
    regMetaMap.set(newRegId, {
      academicYear: promoted.academicYear,
      department: promoted.department,
      className: promoted.className,
    });
    return promoted;
  });

  const nextMetas = [...index.registries];
  for (const regId of touchedRegIds) {
    const meta = regMetaMap.get(regId)!;
    const list = nextAll.filter(
      (s) => makeRegistryId(s.academicYear, s.department, s.className) === regId
    );
    const savedMeta = await saveRegistryDoc(institute.id, uid, meta, list);
    const pos = nextMetas.findIndex((m) => m.registryId === regId);
    if (pos >= 0) nextMetas[pos] = savedMeta;
    else nextMetas.push(savedMeta);
  }

  await saveAcademicConfig(institute.id, 'studentIndex', uid, { ...index, registries: nextMetas });
  const nextStats = await syncInstituteStats(institute.id, nextAll, institute.stats);
  return { allStudents: nextAll, nextStats };
}

export async function getStudentIndexMeta(instituteId: string): Promise<StudentIndexPayload> {
  return (
    (await getAcademicConfig<StudentIndexPayload>(instituteId, 'studentIndex')) || {
      registries: [],
    }
  );
}

export async function saveStudentIndexMeta(
  instituteId: string,
  uid: string,
  patch: Partial<Pick<StudentIndexPayload, 'attendanceTimeRules' | 'promotionBatches' | 'deviceLogs'>>
): Promise<StudentIndexPayload> {
  const existing = await getStudentIndexMeta(instituteId);
  const next: StudentIndexPayload = {
    ...existing,
    ...patch,
  };
  await saveAcademicConfig(instituteId, 'studentIndex', uid, next);
  return next;
}

export async function bulkUpdateStudents(
  institute: Institute,
  uid: string,
  updates: Array<{ id: string; patch: Partial<StudentRecord> }>
): Promise<{ allStudents: StudentRecord[]; nextStats: InstituteStats }> {
  if (!updates.length) {
    const { students } = await loadAllStudents(institute.id);
    return { allStudents: students, nextStats: institute.stats };
  }
  const { students: existingAll, index } = await loadAllStudents(institute.id);
  const patchMap = new Map<string, Partial<StudentRecord>>();
  for (const u of updates) {
    patchMap.set(u.id, { ...(patchMap.get(u.id) || {}), ...u.patch });
  }

  const touchedRegIds = new Set<string>();
  const regMetaMap = new Map<string, { academicYear: string; department: string; className: string }>();

  const nextAll = existingAll.map((s) => {
    const patch = patchMap.get(s.id);
    if (!patch) return s;
    const oldRegId = makeRegistryId(s.academicYear, s.department, s.className);
    touchedRegIds.add(oldRegId);
    regMetaMap.set(oldRegId, {
      academicYear: s.academicYear,
      department: s.department,
      className: s.className,
    });
    const updated: StudentRecord = { ...s, ...patch };
    const newRegId = makeRegistryId(updated.academicYear, updated.department, updated.className);
    touchedRegIds.add(newRegId);
    regMetaMap.set(newRegId, {
      academicYear: updated.academicYear,
      department: updated.department,
      className: updated.className,
    });
    return updated;
  });

  const nextMetas = [...index.registries];
  for (const regId of touchedRegIds) {
    const meta = regMetaMap.get(regId)!;
    const list = nextAll.filter(
      (s) => makeRegistryId(s.academicYear, s.department, s.className) === regId
    );
    const savedMeta = await saveRegistryDoc(institute.id, uid, meta, list);
    const pos = nextMetas.findIndex((m) => m.registryId === regId);
    if (pos >= 0) nextMetas[pos] = savedMeta;
    else nextMetas.push(savedMeta);
  }

  await saveAcademicConfig(institute.id, 'studentIndex', uid, { ...index, registries: nextMetas });
  const nextStats = await syncInstituteStats(institute.id, nextAll, institute.stats);
  return { allStudents: nextAll, nextStats };
}

export async function deleteStudentsBatch(
  institute: Institute,
  uid: string,
  studentIds: string[]
): Promise<{ allStudents: StudentRecord[]; nextStats: InstituteStats; deletedCount: number }> {
  const deleteSet = new Set(studentIds.filter(Boolean));
  if (deleteSet.size === 0) {
    const { students } = await loadAllStudents(institute.id);
    return { allStudents: students, nextStats: institute.stats, deletedCount: 0 };
  }

  const { students: existingAll, index } = await loadAllStudents(institute.id);
  const touchedRegIds = new Set<string>();
  const regMetaMap = new Map<string, { academicYear: string; department: string; className: string }>();

  let deletedCount = 0;
  const nextAll: StudentRecord[] = [];
  for (const s of existingAll) {
    if (deleteSet.has(s.id)) {
      deletedCount += 1;
      const regId = makeRegistryId(s.academicYear, s.department, s.className);
      touchedRegIds.add(regId);
      regMetaMap.set(regId, {
        academicYear: s.academicYear,
        department: s.department,
        className: s.className,
      });
    } else {
      nextAll.push(s);
    }
  }

  if (deletedCount === 0) {
    return { allStudents: existingAll, nextStats: institute.stats, deletedCount: 0 };
  }

  let nextMetas = [...index.registries];
  for (const regId of touchedRegIds) {
    const meta = regMetaMap.get(regId)!;
    const list = nextAll.filter(
      (s) => makeRegistryId(s.academicYear, s.department, s.className) === regId
    );
    const savedMeta = await saveRegistryDoc(institute.id, uid, meta, list);
    const pos = nextMetas.findIndex((m) => m.registryId === regId);
    if (list.length === 0) {
      if (pos >= 0) nextMetas = nextMetas.filter((m) => m.registryId !== regId);
    } else if (pos >= 0) {
      nextMetas[pos] = savedMeta;
    } else {
      nextMetas.push(savedMeta);
    }
  }

  await saveAcademicConfig(institute.id, 'studentIndex', uid, { ...index, registries: nextMetas });
  const nextStats = await syncInstituteStats(institute.id, nextAll, institute.stats);
  return { allStudents: nextAll, nextStats, deletedCount };
}

export async function promoteStudentsWithHistory(
  institute: Institute,
  uid: string,
  mode: 'with-merit' | 'without-merit',
  items: Array<{ studentId: string; newRoll: string; meritPosition?: number; gpa?: string }>,
  target: {
    academicYear: string;
    session: string;
    department: string;
    className: string;
    shift: string;
    section: string;
    group: string;
  }
): Promise<{
  allStudents: StudentRecord[];
  nextStats: InstituteStats;
  batch: StudentPromotionBatch;
  batches: StudentPromotionBatch[];
}> {
  const { students: existingAll, index } = await loadAllStudents(institute.id);
  const itemMap = new Map(items.map((i) => [i.studentId, i]));
  const touchedRegIds = new Set<string>();
  const regMetaMap = new Map<string, { academicYear: string; department: string; className: string }>();
  const snapshotItems: StudentPromotionSnapshotItem[] = [];
  const fromLabels = new Set<string>();

  const nextAll = existingAll.map((s) => {
    const req = itemMap.get(s.id);
    if (!req) return s;

    const oldRegId = makeRegistryId(s.academicYear, s.department, s.className);
    touchedRegIds.add(oldRegId);
    regMetaMap.set(oldRegId, {
      academicYear: s.academicYear,
      department: s.department,
      className: s.className,
    });
    fromLabels.add(`${s.academicYear} · ${s.className} (${s.section})`);

    const nextRoll = req.newRoll.trim() || s.roll;
    snapshotItems.push({
      studentId: s.id,
      studentCode: s.studentCode,
      studentName: s.name,
      prevAcademicYear: s.academicYear,
      prevSession: s.session,
      prevDepartment: s.department,
      prevClassName: s.className,
      prevShift: s.shift,
      prevSection: s.section,
      prevGroup: s.group,
      prevRoll: s.roll,
      newRoll: nextRoll,
      ...(req.meritPosition !== undefined ? { meritPosition: req.meritPosition } : {}),
      ...(req.gpa ? { gpa: req.gpa } : {}),
    });

    const promoted: StudentRecord = {
      ...s,
      academicYear: target.academicYear,
      session: target.session,
      department: target.department,
      className: target.className,
      shift: target.shift,
      section: target.section,
      group: target.group,
      roll: nextRoll,
    };
    const newRegId = makeRegistryId(promoted.academicYear, promoted.department, promoted.className);
    touchedRegIds.add(newRegId);
    regMetaMap.set(newRegId, {
      academicYear: promoted.academicYear,
      department: promoted.department,
      className: promoted.className,
    });
    return promoted;
  });

  const nextMetas = [...index.registries];
  for (const regId of touchedRegIds) {
    const meta = regMetaMap.get(regId)!;
    const list = nextAll.filter(
      (s) => makeRegistryId(s.academicYear, s.department, s.className) === regId
    );
    const savedMeta = await saveRegistryDoc(institute.id, uid, meta, list);
    const pos = nextMetas.findIndex((m) => m.registryId === regId);
    if (pos >= 0) nextMetas[pos] = savedMeta;
    else nextMetas.push(savedMeta);
  }

  const batch: StudentPromotionBatch = {
    id: `promo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    mode,
    fromSummary: Array.from(fromLabels).slice(0, 3).join(', ') || 'Multiple',
    toSummary: `${target.academicYear} · ${target.className} (${target.section})`,
    target,
    items: snapshotItems,
    reverted: false,
  };

  const nextBatches = [batch, ...(index.promotionBatches || [])].slice(0, 50);
  await saveAcademicConfig(institute.id, 'studentIndex', uid, {
    ...index,
    registries: nextMetas,
    promotionBatches: nextBatches,
  });
  const nextStats = await syncInstituteStats(institute.id, nextAll, institute.stats);
  return { allStudents: nextAll, nextStats, batch, batches: nextBatches };
}

export async function revertPromotionBatch(
  institute: Institute,
  uid: string,
  batchId: string,
  studentIds?: string[]
): Promise<{
  allStudents: StudentRecord[];
  nextStats: InstituteStats;
  batches: StudentPromotionBatch[];
}> {
  const { students: existingAll, index } = await loadAllStudents(institute.id);
  const batches = index.promotionBatches || [];
  const targetBatch = batches.find((b) => b.id === batchId);
  if (!targetBatch) {
    throw new Error('Promotion batch not found.');
  }

  const filterSet = studentIds && studentIds.length > 0 ? new Set(studentIds) : null;
  const snapMap = new Map<string, StudentPromotionSnapshotItem>();
  for (const item of targetBatch.items) {
    if (!filterSet || filterSet.has(item.studentId)) {
      snapMap.set(item.studentId, item);
    }
  }

  const touchedRegIds = new Set<string>();
  const regMetaMap = new Map<string, { academicYear: string; department: string; className: string }>();

  const nextAll = existingAll.map((s) => {
    const snap = snapMap.get(s.id);
    if (!snap) return s;

    const curRegId = makeRegistryId(s.academicYear, s.department, s.className);
    touchedRegIds.add(curRegId);
    regMetaMap.set(curRegId, {
      academicYear: s.academicYear,
      department: s.department,
      className: s.className,
    });

    const restored: StudentRecord = {
      ...s,
      academicYear: snap.prevAcademicYear,
      session: snap.prevSession,
      department: snap.prevDepartment,
      className: snap.prevClassName,
      shift: snap.prevShift,
      section: snap.prevSection,
      group: snap.prevGroup,
      roll: snap.prevRoll,
    };

    const prevRegId = makeRegistryId(
      restored.academicYear,
      restored.department,
      restored.className
    );
    touchedRegIds.add(prevRegId);
    regMetaMap.set(prevRegId, {
      academicYear: restored.academicYear,
      department: restored.department,
      className: restored.className,
    });
    return restored;
  });

  const nextMetas = [...index.registries];
  for (const regId of touchedRegIds) {
    const meta = regMetaMap.get(regId)!;
    const list = nextAll.filter(
      (s) => makeRegistryId(s.academicYear, s.department, s.className) === regId
    );
    const savedMeta = await saveRegistryDoc(institute.id, uid, meta, list);
    const pos = nextMetas.findIndex((m) => m.registryId === regId);
    if (pos >= 0) nextMetas[pos] = savedMeta;
    else nextMetas.push(savedMeta);
  }

  const nextBatches = batches.map((b) => (b.id === batchId ? { ...b, reverted: true } : b));
  await saveAcademicConfig(institute.id, 'studentIndex', uid, {
    ...index,
    registries: nextMetas,
    promotionBatches: nextBatches,
  });
  const nextStats = await syncInstituteStats(institute.id, nextAll, institute.stats);
  return { allStudents: nextAll, nextStats, batches: nextBatches };
}

export async function loadAttendanceSheetsForRange(
  instituteId: string,
  sheetIds: string[]
): Promise<AttendanceSheetDoc[]> {
  if (!sheetIds.length) return [];
  const results = await Promise.all(
    sheetIds.map((id) => getAttendanceSheet(instituteId, id).catch(() => null))
  );
  return results.filter((docItem): docItem is AttendanceSheetDoc => docItem !== null);
}

export async function getAttendanceSheet(
  instituteId: string,
  sheetId: string
): Promise<AttendanceSheetDoc | null> {
  const path = `institutes/${instituteId}/attendanceSheets/${sheetId}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'attendanceSheets', sheetId));
    return snap.exists() ? (snap.data() as AttendanceSheetDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getAttendanceMonthSummary(
  instituteId: string,
  monthId: string
): Promise<AttendanceSummaryDoc | null> {
  const path = `institutes/${instituteId}/attendanceSummaries/${monthId}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'attendanceSummaries', monthId));
    return snap.exists() ? (snap.data() as AttendanceSummaryDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveAttendanceSheet(
  instituteId: string,
  uid: string,
  input: {
    date: string;
    attendanceMode: 'daily' | 'exam';
    academicYear: string;
    department: string;
    className: string;
    shift: string;
    section: string;
    records: Record<string, AttendanceStatus>;
  }
): Promise<AttendanceSummaryCounts> {
  const sheetId = makeSheetId(
    input.date,
    input.attendanceMode,
    input.academicYear,
    input.department,
    input.className,
    input.shift,
    input.section
  );
  const monthId = makeMonthId(input.date);

  const summary: AttendanceSummaryCounts = {
    present: 0,
    absent: 0,
    late: 0,
    leave: 0,
    total: 0,
  };
  Object.values(input.records).forEach((status) => {
    summary.total += 1;
    summary[status] += 1;
  });

  const sheetRef = doc(db, 'institutes', instituteId, 'attendanceSheets', sheetId);
  const sheetPath = `institutes/${instituteId}/attendanceSheets/${sheetId}`;
  try {
    const existingSheet = await getDoc(sheetRef);
    if (!existingSheet.exists()) {
      await setDoc(sheetRef, {
        sheetId,
        instituteId,
        date: input.date,
        attendanceMode: input.attendanceMode,
        academicYear: input.academicYear,
        department: input.department,
        className: input.className,
        shift: input.shift,
        section: input.section,
        records: input.records,
        summary,
        markedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(sheetRef, {
        records: input.records,
        summary,
        markedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, sheetPath);
  }

  // Update monthly summary rollup
  const sumRef = doc(db, 'institutes', instituteId, 'attendanceSummaries', monthId);
  const sumPath = `institutes/${instituteId}/attendanceSummaries/${monthId}`;
  try {
    const existingSum = await getDoc(sumRef);
    const prevData = existingSum.exists() ? (existingSum.data() as AttendanceSummaryDoc) : null;
    const nextSheetIndex = { ...(prevData?.sheetIndex || {}) };
    nextSheetIndex[sheetId] = {
      sheetId,
      date: input.date,
      mode: input.attendanceMode,
      department: input.department,
      className: input.className,
      shift: input.shift,
      section: input.section,
      ...summary,
    };

    const nextDailyTotals: Record<string, AttendanceDailyTotal> = {};
    Object.values(nextSheetIndex).forEach((entry) => {
      if (!nextDailyTotals[entry.date]) {
        nextDailyTotals[entry.date] = {
          present: 0,
          absent: 0,
          late: 0,
          leave: 0,
          totalMarked: 0,
        };
      }
      nextDailyTotals[entry.date].present += entry.present;
      nextDailyTotals[entry.date].absent += entry.absent;
      nextDailyTotals[entry.date].late += entry.late;
      nextDailyTotals[entry.date].leave += entry.leave;
      nextDailyTotals[entry.date].totalMarked += entry.total;
    });

    if (!existingSum.exists()) {
      await setDoc(sumRef, {
        monthId,
        instituteId,
        dailyTotals: nextDailyTotals,
        sheetIndex: nextSheetIndex,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(sumRef, {
        dailyTotals: nextDailyTotals,
        sheetIndex: nextSheetIndex,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, sumPath);
  }

  return summary;
}

const DEFAULT_LEAVE_TYPES: LeaveTypeItem[] = [
  { id: 'lt-sick', name: 'Sick Leave', maxDays: 10 },
  { id: 'lt-family', name: 'Family / Personal', maxDays: 5 },
  { id: 'lt-official', name: 'Official / Competition', maxDays: 7 },
];

export async function getLeaveRecord(instituteId: string, yearId: string): Promise<LeaveRecordDoc> {
  const safeYear = toSafeSlug(yearId);
  const path = `institutes/${instituteId}/leaveRecords/${safeYear}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'leaveRecords', safeYear));
    if (snap.exists()) {
      return snap.data() as LeaveRecordDoc;
    }
    return {
      yearId: safeYear,
      instituteId,
      leaveTypes: DEFAULT_LEAVE_TYPES,
      applications: [],
      updatedByUid: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveLeaveRecord(
  instituteId: string,
  yearId: string,
  uid: string,
  leaveTypes: LeaveTypeItem[],
  applications: LeaveApplication[]
): Promise<void> {
  const safeYear = toSafeSlug(yearId);
  const path = `institutes/${instituteId}/leaveRecords/${safeYear}`;
  const ref = doc(db, 'institutes', instituteId, 'leaveRecords', safeYear);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        yearId: safeYear,
        instituteId,
        leaveTypes,
        applications,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        leaveTypes,
        applications,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
