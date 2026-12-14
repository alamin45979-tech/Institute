import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  createDefaultAdmissionConfig,
  createDefaultLayoutConfig,
  createDefaultRoutineConfig,
  createDefaultSmsConfig,
} from '../lib/defaults';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  AdmissionApplication,
  AdmissionConfigPayload,
  AdmissionRecordDoc,
  Institute,
  InstituteStats,
  InstituteType,
  LayoutConfigPayload,
  RoutineConfigPayload,
  SmsConfigPayload,
  SmsLogDoc,
  SmsLogEntry,
  StudentRecord,
} from '../types/portal';
import { getAcademicConfig, saveAcademicConfig } from './portalService';
import { enrollStudentsBatch, loadAllStudents } from './studentService';

function toSafeSlug(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || '2026';
}

export async function getRoutineConfig(instituteId: string): Promise<RoutineConfigPayload> {
  const saved = await getAcademicConfig<RoutineConfigPayload>(instituteId, 'routineConfig');
  return saved || createDefaultRoutineConfig();
}

export async function saveRoutineConfig(
  instituteId: string,
  uid: string,
  payload: RoutineConfigPayload
): Promise<void> {
  await saveAcademicConfig(instituteId, 'routineConfig', uid, payload);
}

export async function getLayoutConfig(instituteId: string): Promise<LayoutConfigPayload> {
  const saved = await getAcademicConfig<LayoutConfigPayload>(instituteId, 'layoutConfig');
  return saved || createDefaultLayoutConfig();
}

export async function saveLayoutConfig(
  instituteId: string,
  uid: string,
  payload: LayoutConfigPayload
): Promise<void> {
  await saveAcademicConfig(instituteId, 'layoutConfig', uid, payload);
}

export async function getSmsConfig(instituteId: string): Promise<SmsConfigPayload> {
  const saved = await getAcademicConfig<SmsConfigPayload>(instituteId, 'smsConfig');
  return saved || createDefaultSmsConfig();
}

export async function saveSmsConfig(
  instituteId: string,
  uid: string,
  payload: SmsConfigPayload
): Promise<void> {
  await saveAcademicConfig(instituteId, 'smsConfig', uid, payload);
}

export function countSmsParts(message: string): { chars: number; parts: number; isUnicode: boolean } {
  const chars = message.length;
  if (chars === 0) return { chars: 0, parts: 0, isUnicode: false };
  // Non-ASCII characters (e.g. Bangla script) use UCS-2 70/67 char segmentation
  const isUnicode = /[^\x20-\x7E\r\n]/.test(message);
  const singleLimit = isUnicode ? 70 : 160;
  const multiLimit = isUnicode ? 67 : 153;
  const parts = chars <= singleLimit ? 1 : Math.ceil(chars / multiLimit);
  return { chars, parts, isUnicode };
}

export async function getSmsLogs(instituteId: string, yearId: string): Promise<SmsLogDoc> {
  const safeYear = toSafeSlug(yearId);
  const path = `institutes/${instituteId}/smsLogs/${safeYear}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'smsLogs', safeYear));
    if (snap.exists()) {
      return snap.data() as SmsLogDoc;
    }
    return {
      yearId: safeYear,
      instituteId,
      logs: [],
      updatedByUid: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function dispatchSmsCampaign(input: {
  institute: Institute;
  uid: string;
  yearId: string;
  channel: 'masking' | 'non-masking';
  audienceLabel: string;
  phones: string[];
  message: string;
}): Promise<{
  logDoc: SmsLogDoc;
  nextMasking: number;
  nextNonMasking: number;
}> {
  const cleanPhones = Array.from(
    new Set(
      input.phones
        .map((p) => p.trim())
        .filter((p) => p.length >= 6)
    )
  );
  if (cleanPhones.length === 0) {
    throw new Error('No valid recipient phone numbers found for the selected audience.');
  }

  const trimmedMessage = input.message.trim();
  if (!trimmedMessage) {
    throw new Error('SMS message content cannot be empty.');
  }

  const { parts } = countSmsParts(trimmedMessage);
  const creditsUsed = cleanPhones.length * parts;
  const currentBalance =
    input.channel === 'masking'
      ? input.institute.smsBalanceMasking
      : input.institute.smsBalanceNonMasking;

  if (creditsUsed > currentBalance) {
    throw new Error(
      `Insufficient ${input.channel} SMS balance. Needed ${creditsUsed} credits (${cleanPhones.length} recipients × ${parts} part${parts > 1 ? 's' : ''}), available ${currentBalance}.`
    );
  }

  const nextMasking =
    input.channel === 'masking'
      ? Math.max(0, input.institute.smsBalanceMasking - creditsUsed)
      : input.institute.smsBalanceMasking;
  const nextNonMasking =
    input.channel === 'non-masking'
      ? Math.max(0, input.institute.smsBalanceNonMasking - creditsUsed)
      : input.institute.smsBalanceNonMasking;

  const safeYear = toSafeSlug(input.yearId);
  const logRef = doc(db, 'institutes', input.institute.id, 'smsLogs', safeYear);
  const logPath = `institutes/${input.institute.id}/smsLogs/${safeYear}`;

  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;

  const newEntry: SmsLogEntry = {
    id: `sms_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    date: dateStr,
    channel: input.channel,
    audienceLabel: input.audienceLabel,
    recipientCount: cleanPhones.length,
    smsParts: parts,
    creditsUsed,
    message: trimmedMessage,
    recipientsPreview: cleanPhones.slice(0, 8),
    status: 'Queued',
    sentByUid: input.uid,
  };

  let nextLogs: SmsLogEntry[] = [newEntry];

  try {
    const snap = await getDoc(logRef);
    if (!snap.exists()) {
      await setDoc(logRef, {
        yearId: safeYear,
        instituteId: input.institute.id,
        logs: nextLogs,
        updatedByUid: input.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const prev = snap.data() as SmsLogDoc;
      nextLogs = [newEntry, ...(prev.logs || [])].slice(0, 1000);
      await updateDoc(logRef, {
        logs: nextLogs,
        updatedByUid: input.uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, logPath);
  }

  const instPath = `institutes/${input.institute.id}`;
  try {
    await updateDoc(doc(db, 'institutes', input.institute.id), {
      smsBalanceMasking: nextMasking,
      smsBalanceNonMasking: nextNonMasking,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, instPath);
  }

  return {
    logDoc: {
      yearId: safeYear,
      instituteId: input.institute.id,
      logs: nextLogs,
      updatedByUid: input.uid,
    },
    nextMasking,
    nextNonMasking,
  };
}

export async function getAdmissionConfig(
  instituteId: string,
  instituteType: InstituteType
): Promise<AdmissionConfigPayload> {
  const saved = await getAcademicConfig<AdmissionConfigPayload>(instituteId, 'admissionConfig');
  return saved || createDefaultAdmissionConfig(instituteType);
}

export async function saveAdmissionConfig(
  instituteId: string,
  uid: string,
  payload: AdmissionConfigPayload
): Promise<void> {
  await saveAcademicConfig(instituteId, 'admissionConfig', uid, payload);
}

export async function getAdmissionRecord(
  instituteId: string,
  yearId: string
): Promise<AdmissionRecordDoc> {
  const safeYear = toSafeSlug(yearId);
  const path = `institutes/${instituteId}/admissionApps/${safeYear}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'admissionApps', safeYear));
    if (snap.exists()) {
      return snap.data() as AdmissionRecordDoc;
    }
    return {
      yearId: safeYear,
      instituteId,
      applications: [],
      updatedByUid: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveAdmissionApplications(
  instituteId: string,
  uid: string,
  yearId: string,
  applications: AdmissionApplication[]
): Promise<void> {
  const safeYear = toSafeSlug(yearId);
  const path = `institutes/${instituteId}/admissionApps/${safeYear}`;
  const ref = doc(db, 'institutes', instituteId, 'admissionApps', safeYear);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        yearId: safeYear,
        instituteId,
        applications,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        applications,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function approveAndEnrollApplicant(input: {
  institute: Institute;
  uid: string;
  yearId: string;
  applications: AdmissionApplication[];
  appId: string;
  defaultSession?: string;
  defaultSection?: string;
}): Promise<{
  applications: AdmissionApplication[];
  allStudents: StudentRecord[];
  nextStats: InstituteStats;
  enrolledStudent: StudentRecord;
}> {
  const target = input.applications.find((a) => a.id === input.appId);
  if (!target) {
    throw new Error('Applicant record not found.');
  }
  if (target.status === 'enrolled') {
    throw new Error('Applicant has already been enrolled into the student registry.');
  }

  const { students: existingAll } = await loadAllStudents(input.institute.id);
  const targetShift = target.shift || 'Day';
  const targetSection = input.defaultSection || 'A';
  const sameScopeStudents = existingAll.filter(
    (s) =>
      s.academicYear === target.academicYear &&
      s.department === target.department &&
      s.className === target.className &&
      s.shift === targetShift &&
      s.section === targetSection
  );
  const usedRolls = new Set(sameScopeStudents.map((s) => s.roll.trim()));
  let rollCandidate = sameScopeStudents.length + 1;
  while (usedRolls.has(String(rollCandidate))) {
    rollCandidate += 1;
  }
  const nextRoll = String(rollCandidate);

  const usedCodes = new Set(existingAll.map((s) => s.studentCode.trim()));
  let codeSeq = existingAll.length + 1;
  let studentCode = `${input.institute.code}-${target.academicYear.slice(-2)}-${String(codeSeq).padStart(4, '0')}`;
  while (usedCodes.has(studentCode)) {
    codeSeq += 1;
    studentCode = `${input.institute.code}-${target.academicYear.slice(-2)}-${String(codeSeq).padStart(4, '0')}`;
  }
  const today = new Date().toISOString().slice(0, 10);

  const newStudent: StudentRecord = {
    id: `stu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    studentCode,
    roll: nextRoll,
    name: target.studentName,
    gender: target.gender,
    religion: target.religion,
    category: 'General',
    academicYear: target.academicYear,
    session: input.defaultSession || 'N/A',
    department: target.department,
    className: target.className,
    shift: target.shift || 'Day',
    section: input.defaultSection || 'A',
    group: target.group || 'Common',
    guardianName: target.guardianName,
    guardianPhone: target.guardianPhone,
    dateOfBirth: target.dateOfBirth,
    admissionDate: today,
    status: 'active',
  };

  const { allStudents, nextStats } = await enrollStudentsBatch(input.institute, input.uid, [
    newStudent,
  ]);

  const nextApps = input.applications.map((a) =>
    a.id === input.appId
      ? {
          ...a,
          status: 'enrolled' as const,
          enrolledStudentCode: studentCode,
        }
      : a
  );

  await saveAdmissionApplications(input.institute.id, input.uid, input.yearId, nextApps);

  return {
    applications: nextApps,
    allStudents,
    nextStats,
    enrolledStudent: newStudent,
  };
}
