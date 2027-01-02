import type { StudentRecord } from '../types/portal';

export type StudentUpdateScreenId =
  | 'stu-update-basic'
  | 'stu-update-academic'
  | 'stu-update-id'
  | 'stu-update-other'
  | 'stu-update-status';

export interface SharedUpdateFilter {
  year: string;
  dept: string;
  comboKey: string;
}

function storageKey(instituteId: string): string {
  return `ip_stu_update_filter_v1_${instituteId}`;
}

export function loadSharedUpdateFilter(instituteId: string): SharedUpdateFilter | null {
  try {
    const raw = window.localStorage.getItem(storageKey(instituteId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SharedUpdateFilter>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      year: typeof parsed.year === 'string' ? parsed.year : '',
      dept: typeof parsed.dept === 'string' ? parsed.dept : '',
      comboKey: typeof parsed.comboKey === 'string' ? parsed.comboKey : '',
    };
  } catch {
    return null;
  }
}

export function saveSharedUpdateFilter(
  instituteId: string,
  filter: SharedUpdateFilter
): void {
  try {
    window.localStorage.setItem(storageKey(instituteId), JSON.stringify(filter));
  } catch {
    // Ignore storage quota errors
  }
}

export function syncSharedUpdateFilterYear(instituteId: string, nextActiveYear: string): void {
  try {
    const raw = window.localStorage.getItem(storageKey(instituteId));
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<SharedUpdateFilter>;
    window.localStorage.setItem(
      storageKey(instituteId),
      JSON.stringify({
        year: nextActiveYear,
        dept: typeof parsed?.dept === 'string' ? parsed.dept : '',
        comboKey: '',
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export interface StudentDataHealth {
  total: number;
  active: number;
  inactive: number;
  missingPhoto: number;
  missingNameBn: number;
  missingPhone: number;
  missingDob: number;
  invalidId: number;
}

export function computeStudentDataHealth(students: StudentRecord[]): StudentDataHealth {
  let active = 0;
  let inactive = 0;
  let missingPhoto = 0;
  let missingNameBn = 0;
  let missingPhone = 0;
  let missingDob = 0;
  let invalidId = 0;

  for (const s of students) {
    if (s.status === 'inactive') inactive += 1;
    else active += 1;

    if (!s.photoUrl || !s.photoUrl.trim()) missingPhoto += 1;
    if (!s.nameBn || !s.nameBn.trim()) missingNameBn += 1;
    if (!s.guardianPhone || !/^\d{11}$/.test(s.guardianPhone.replace(/\D/g, ''))) missingPhone += 1;
    if (!s.dateOfBirth || !s.dateOfBirth.trim()) missingDob += 1;
    if (!s.studentCode || !/^\d{6}$/.test(s.studentCode.trim())) invalidId += 1;
  }

  return {
    total: students.length,
    active,
    inactive,
    missingPhoto,
    missingNameBn,
    missingPhone,
    missingDob,
    invalidId,
  };
}
