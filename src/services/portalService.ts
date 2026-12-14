import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  createDefaultCalendarPayload,
  createDefaultMappingsPayload,
  createDefaultMasterPayload,
  createDefaultPlatformLandingConfig,
  createDefaultSubjectsPayload,
  DEFAULT_ENABLED_MODULES,
  SUPER_ADMIN_EMAILS,
} from '../lib/defaults';
import { computeClaimId, db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  AcademicConfigDoc,
  AcademicMasterPayload,
  AdminCredentialVault,
  CalendarPayload,
  ClassMappingsPayload,
  Institute,
  InstituteClaim,
  InstituteMember,
  InstituteStatus,
  InstituteType,
  MemberRole,
  PlatformLandingConfig,
  PortalModuleId,
  SubjectsPayload,
  UserProfile,
} from '../types/portal';

export function isSuperAdminUser(user: User | null): boolean {
  if (!user || !user.email) return false;
  const email = user.email.toLowerCase();
  return SUPER_ADMIN_EMAILS.some((adminEmail) => adminEmail.toLowerCase() === email) && user.emailVerified;
}

const inFlightProfiles = new Map<string, Promise<UserProfile>>();

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const existingPromise = inFlightProfiles.get(user.uid);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const path = `users/${user.uid}`;
    const ref = doc(db, 'users', user.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        return snap.data() as UserProfile;
      }
      const fallbackEmail = user.email || `${user.uid}@portal.local`;
      const profile: UserProfile = {
        uid: user.uid,
        email: fallbackEmail,
        displayName: user.displayName || user.email?.split('@')[0] || 'Institute User',
        activeInstituteId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, profile);
      return profile;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  })();

  inFlightProfiles.set(user.uid, task);
  try {
    return await task;
  } finally {
    inFlightProfiles.delete(user.uid);
  }
}

export async function setActiveInstituteForUser(uid: string, instituteId: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeInstituteId: instituteId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getInstituteById(instituteId: string): Promise<Institute | null> {
  const path = `institutes/${instituteId}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId));
    return snap.exists() ? (snap.data() as Institute) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getMemberRecord(instituteId: string, uid: string): Promise<InstituteMember | null> {
  const path = `institutes/${instituteId}/members/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'members', uid));
    return snap.exists() ? (snap.data() as InstituteMember) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listAllInstitutes(): Promise<Institute[]> {
  const path = 'institutes';
  try {
    const snap = await getDocs(collection(db, 'institutes'));
    return snap.docs
      .map((d) => d.data() as Institute)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface CreateInstituteInput {
  code: string;
  name: string;
  instituteType: InstituteType;
  address: string;
  email: string;
  phone: string;
  principalName: string;
  planName: string;
  subscriptionExpiresAt: string;
  studentLimit: number;
  smsBalanceMasking: number;
  smsBalanceNonMasking: number;
  portalUsername: string;
  portalPassword: string;
  enabledModules?: PortalModuleId[];
}

function makeSlugId(code: string, name: string): string {
  const cleanCode = code.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanName = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const rand = Math.random().toString(36).slice(2, 7);
  return `inst_${cleanCode || cleanName || 'portal'}_${rand}`.slice(0, 60);
}

function makeInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase() || 'IN';
}

export async function createInstituteWithCredentials(
  superAdminUid: string,
  input: CreateInstituteInput
): Promise<Institute> {
  const instituteId = makeSlugId(input.code, input.name);
  const cleanUsername = input.portalUsername.trim().toLowerCase();
  const claimId = await computeClaimId(cleanUsername, input.portalPassword);

  const instituteDoc: Institute = {
    id: instituteId,
    code: input.code.trim(),
    name: input.name.trim(),
    instituteType: input.instituteType,
    address: input.address.trim(),
    email: input.email.trim(),
    phone: input.phone.trim(),
    principalName: input.principalName.trim(),
    logoInitials: makeInitials(input.name),
    status: 'active',
    planName: input.planName.trim() || 'Standard',
    subscriptionExpiresAt: input.subscriptionExpiresAt,
    studentLimit: Number(input.studentLimit) || 1000,
    smsBalanceMasking: Number(input.smsBalanceMasking) || 0,
    smsBalanceNonMasking: Number(input.smsBalanceNonMasking) || 0,
    smsRate: 0.4,
    portalUsername: cleanUsername,
    enabledModules: input.enabledModules?.length ? input.enabledModules : DEFAULT_ENABLED_MODULES,
    stats: {
      totalStudents: 0,
      activeStudents: 0,
      maleStudents: 0,
      femaleStudents: 0,
      otherStudents: 0,
      totalStaff: 0,
      activeExams: 0,
      feeCollectedMonth: 0,
      feeDueTotal: 0,
    },
    createdByUid: superAdminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    // Write institute first so claim rule's exists() check succeeds
    await setDoc(doc(db, 'institutes', instituteId), instituteDoc);

    const claimDoc: InstituteClaim = {
      claimId,
      instituteId,
      instituteName: instituteDoc.name,
      username: cleanUsername,
      role: 'admin',
      active: true,
      createdByUid: superAdminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'instituteClaims', claimId), claimDoc);

    // Seed initial academicConfig documents for the new institute
    const configs: Array<{
      id: 'master' | 'mappings' | 'subjects' | 'calendar';
      payload: object;
    }> = [
      { id: 'master', payload: createDefaultMasterPayload(input.instituteType) },
      { id: 'mappings', payload: createDefaultMappingsPayload(input.instituteType) },
      { id: 'subjects', payload: createDefaultSubjectsPayload(input.instituteType) },
      { id: 'calendar', payload: createDefaultCalendarPayload() },
    ];

    await Promise.all(
      configs.map((cfg) =>
        setDoc(doc(db, 'institutes', instituteId, 'academicConfig', cfg.id), {
          instituteId,
          configType: cfg.id,
          payload: cfg.payload,
          updatedByUid: superAdminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      )
    );

    await saveAdminCredentialVault(superAdminUid, instituteId, cleanUsername, input.portalPassword);

    return instituteDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `institutes/${instituteId}`);
  }
}

export async function resetInstituteCredentials(
  superAdminUid: string,
  institute: Institute,
  newUsername: string,
  newPassword: string,
  role: MemberRole = 'admin'
): Promise<string> {
  const cleanUsername = newUsername.trim().toLowerCase();
  const newClaimId = await computeClaimId(cleanUsername, newPassword);

  try {
    // Deactivate previous active claims matching this institute + role
    const q = query(
      collection(db, 'instituteClaims'),
      where('instituteId', '==', institute.id),
      where('role', '==', role)
    );
    const existingClaims = await getDocs(q);
    await Promise.all(
      existingClaims.docs.map((d) =>
        updateDoc(doc(db, 'instituteClaims', d.id), {
          active: false,
          updatedAt: serverTimestamp(),
        })
      )
    );

    // Issue new claim
    const claimDoc: InstituteClaim = {
      claimId: newClaimId,
      instituteId: institute.id,
      instituteName: institute.name,
      username: cleanUsername,
      role,
      active: true,
      createdByUid: superAdminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'instituteClaims', newClaimId), claimDoc);

    if (role === 'admin') {
      await updateDoc(doc(db, 'institutes', institute.id), {
        portalUsername: cleanUsername,
        updatedAt: serverTimestamp(),
      });
      await saveAdminCredentialVault(superAdminUid, institute.id, cleanUsername, newPassword);
    }

    return newClaimId;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `instituteClaims/${newClaimId}`);
  }
}

export async function updateInstituteAdminControls(
  instituteId: string,
  patch: Partial<{
    code: string;
    name: string;
    nameBn: string;
    district: string;
    upazila: string;
    address: string;
    email: string;
    phone: string;
    principalName: string;
    logoInitials: string;
    status: InstituteStatus;
    planName: string;
    subscriptionExpiresAt: string;
    studentLimit: number;
    smsBalanceMasking: number;
    smsBalanceNonMasking: number;
    enabledModules: PortalModuleId[];
    instituteType: InstituteType;
  }>
): Promise<void> {
  const path = `institutes/${instituteId}`;
  try {
    await updateDoc(doc(db, 'institutes', instituteId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateInstituteBasicProfile(
  instituteId: string,
  patch: {
    nameBn?: string;
    district?: string;
    upazila?: string;
    address: string;
    logoInitials: string;
    logoDataUrl?: string;
  }
): Promise<void> {
  const path = `institutes/${instituteId}`;
  try {
    await updateDoc(doc(db, 'institutes', instituteId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncInstitutePrincipalFromHr(
  instituteId: string,
  patch: {
    principalName?: string;
    principalPhotoUrl?: string;
  }
): Promise<void> {
  const path = `institutes/${instituteId}`;
  try {
    await updateDoc(doc(db, 'institutes', instituteId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInstituteRecord(instituteId: string): Promise<void> {
  const path = `institutes/${instituteId}`;
  try {
    // Deactivate claims first
    const claimsSnap = await getDocs(
      query(collection(db, 'instituteClaims'), where('instituteId', '==', instituteId))
    );
    await Promise.all(claimsSnap.docs.map((d) => deleteDoc(doc(db, 'instituteClaims', d.id))));

    const configs = [
      'master',
      'mappings',
      'subjects',
      'calendar',
      'studentIndex',
      'hrDirectory',
      'hrAssignments',
      'rolePermissions',
      'examSetup',
      'feeConfig',
      'accountsSetup',
      'routineConfig',
      'layoutConfig',
      'smsConfig',
      'admissionConfig',
    ];
    await Promise.all(
      configs.map((cfg) => deleteDoc(doc(db, 'institutes', instituteId, 'academicConfig', cfg)))
    );

    const membersSnap = await getDocs(collection(db, 'institutes', instituteId, 'members'));
    await Promise.all(
      membersSnap.docs.map((d) => deleteDoc(doc(db, 'institutes', instituteId, 'members', d.id)))
    );

    await deleteDoc(doc(db, 'adminCredentialVault', instituteId)).catch(() => undefined);
    await deleteDoc(doc(db, 'institutes', instituteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function claimInstituteWithCredentials(
  user: User,
  username: string,
  password: string
): Promise<{ institute: Institute; member: InstituteMember }> {
  const cleanUsername = username.trim().toLowerCase();
  const claimId = await computeClaimId(cleanUsername, password);
  const claimPath = `instituteClaims/${claimId}`;

  let claim: InstituteClaim | null = null;
  try {
    const claimSnap = await getDoc(doc(db, 'instituteClaims', claimId));
    if (!claimSnap.exists()) {
      throw new Error('INVALID_CREDENTIALS');
    }
    claim = claimSnap.data() as InstituteClaim;
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_CREDENTIALS') {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, claimPath);
  }

  if (!claim.active) {
    throw new Error('CREDENTIAL_INACTIVE');
  }

  const institutePath = `institutes/${claim.instituteId}`;
  const memberPath = `institutes/${claim.instituteId}/members/${user.uid}`;

  try {
    const memberRef = doc(db, 'institutes', claim.instituteId, 'members', user.uid);
    const existingMember = await getDoc(memberRef);

    let memberData: InstituteMember;
    if (!existingMember.exists()) {
      memberData = {
        uid: user.uid,
        instituteId: claim.instituteId,
        email: user.email || `${cleanUsername}@portal.local`,
        displayName: user.displayName || cleanUsername,
        username: claim.username,
        role: claim.role,
        claimId,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(memberRef, memberData);
    } else {
      memberData = existingMember.data() as InstituteMember;
    }

    await setActiveInstituteForUser(user.uid, claim.instituteId);
    const instSnap = await getDoc(doc(db, 'institutes', claim.instituteId));
    if (!instSnap.exists()) {
      throw new Error('INSTITUTE_NOT_FOUND');
    }

    if (claim.role === 'admin' && !user.email) {
      void pruneDuplicateAdminMembers(claim.instituteId, user.uid, claimId).catch(() => undefined);
    }

    return {
      institute: instSnap.data() as Institute,
      member: memberData,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'INSTITUTE_NOT_FOUND' || error.message.includes('Missing or insufficient permissions'))
    ) {
      // Check if institute is suspended or permission denied
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `${institutePath} / ${memberPath}`);
  }
}

export type AcademicConfigType =
  | 'master'
  | 'mappings'
  | 'subjects'
  | 'calendar'
  | 'studentIndex'
  | 'hrDirectory'
  | 'hrAssignments'
  | 'rolePermissions'
  | 'examSetup'
  | 'feeConfig'
  | 'accountsSetup'
  | 'routineConfig'
  | 'layoutConfig'
  | 'smsConfig'
  | 'admissionConfig';

export async function getAcademicConfig<T>(
  instituteId: string,
  configType: AcademicConfigType
): Promise<T | null> {
  const path = `institutes/${instituteId}/academicConfig/${configType}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'academicConfig', configType));
    if (!snap.exists()) return null;
    const data = snap.data() as AcademicConfigDoc<T>;
    return data.payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveAcademicConfig<T extends object>(
  instituteId: string,
  configType: AcademicConfigType,
  uid: string,
  payload: T
): Promise<void> {
  const path = `institutes/${instituteId}/academicConfig/${configType}`;
  const ref = doc(db, 'institutes', instituteId, 'academicConfig', configType);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        instituteId,
        configType,
        payload,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        payload,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listInstituteMembers(instituteId: string): Promise<InstituteMember[]> {
  const path = `institutes/${instituteId}/members`;
  try {
    const snap = await getDocs(collection(db, 'institutes', instituteId, 'members'));
    return snap.docs.map((d) => d.data() as InstituteMember);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateInstituteMember(
  instituteId: string,
  memberUid: string,
  patch: Partial<{ role: MemberRole; active: boolean; displayName: string }>
): Promise<void> {
  const path = `institutes/${instituteId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'institutes', instituteId, 'members', memberUid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInstituteMember(
  instituteId: string,
  memberUid: string
): Promise<void> {
  const path = `institutes/${instituteId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, 'institutes', instituteId, 'members', memberUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pruneDuplicateAdminMembers(
  instituteId: string,
  keepUid: string,
  claimId: string
): Promise<number> {
  const path = `institutes/${instituteId}/members`;
  try {
    const snap = await getDocs(collection(db, 'institutes', instituteId, 'members'));
    const duplicates = snap.docs
      .map((d) => d.data() as InstituteMember)
      .filter(
        (m) =>
          m.uid !== keepUid &&
          m.role === 'admin' &&
          m.claimId === claimId &&
          m.email.endsWith('@portal.local')
      );
    await Promise.all(
      duplicates.map((m) => deleteDoc(doc(db, 'institutes', instituteId, 'members', m.uid)))
    );
    return duplicates.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listInstituteStaffClaims(instituteId: string): Promise<InstituteClaim[]> {
  const path = `instituteClaims`;
  try {
    const q = query(
      collection(db, 'instituteClaims'),
      where('instituteId', '==', instituteId),
      where('role', 'in', ['teacher', 'accountant', 'staff'])
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as InstituteClaim)
      .sort((a, b) => a.username.localeCompare(b.username));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteStaffPortalClaim(claimId: string): Promise<void> {
  const path = `instituteClaims/${claimId}`;
  try {
    await deleteDoc(doc(db, 'instituteClaims', claimId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createStaffPortalClaim(
  institute: Institute,
  creatorUid: string,
  username: string,
  password: string,
  role: 'teacher' | 'accountant' | 'staff'
): Promise<{ claimId: string; username: string }> {
  const cleanUsername = username.trim().toLowerCase();
  if (!/^[a-zA-Z0-9_.-]{3,64}$/.test(cleanUsername)) {
    throw new Error('Username must be 3–64 characters using letters, numbers, dot, underscore, or hyphen.');
  }
  if (password.trim().length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  const claimId = await computeClaimId(cleanUsername, password);
  const path = `instituteClaims/${claimId}`;
  try {
    const claimRef = doc(db, 'instituteClaims', claimId);
    const existing = await getDoc(claimRef);
    if (existing.exists()) {
      throw new Error('This username and password combination is already in use. Choose another password.');
    }
    const claimDoc: InstituteClaim = {
      claimId,
      instituteId: institute.id,
      instituteName: institute.name,
      username: cleanUsername,
      role,
      active: true,
      createdByUid: creatorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(claimRef, claimDoc);
    return { claimId, username: cleanUsername };
  } catch (error) {
    if (error instanceof Error && error.message.includes('already in use')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function seedSampleInstitutes(
  superAdminUid: string
): Promise<Array<{ institute: Institute; issuedPassword: string }>> {
  const samples: CreateInstituteInput[] = [
    {
      code: '10199',
      name: 'Fozumiar Hat High School and College',
      instituteType: 'Combined',
      address: 'Fozumiar Hat, Kamalnagar, Lakshmipur',
      email: 's107140@yahoo.com',
      phone: '+880 1711-000199',
      principalName: 'Principal Office',
      planName: 'Enterprise Multi-Wing',
      subscriptionExpiresAt: '2027-12-31',
      studentLimit: 2500,
      smsBalanceMasking: 500,
      smsBalanceNonMasking: 1200,
      portalUsername: 'fozumiarhat.hsc',
      portalPassword: 'FH' + Math.random().toString(36).slice(2, 8).toUpperCase(),
    },
    {
      code: '10204',
      name: 'Fozumiar Hat Islamia Madrasha',
      instituteType: 'Madrasah',
      address: 'Fozumiar Hat, Kamalnagar, Lakshmipur',
      email: 'islamia.madrasha@edu.bd',
      phone: '+880 1711-000204',
      principalName: 'Muhtamim / Super Office',
      planName: 'Madrasah Standard',
      subscriptionExpiresAt: '2027-06-30',
      studentLimit: 1200,
      smsBalanceMasking: 200,
      smsBalanceNonMasking: 600,
      portalUsername: 'fozumiarhat.madrasah',
      portalPassword: 'IM' + Math.random().toString(36).slice(2, 8).toUpperCase(),
    },
    {
      code: '10218',
      name: 'Fozumiar Hat Ma- Ayesha Siddiqa (R) Mohila Madrasha',
      instituteType: 'Madrasah',
      address: 'Fozumiar Hat, Kamalnagar, Lakshmipur',
      email: 'ayesha.mohila@edu.bd',
      phone: '+880 1711-000218',
      principalName: 'Principal Office',
      planName: 'Madrasah Standard',
      subscriptionExpiresAt: '2027-06-30',
      studentLimit: 1000,
      smsBalanceMasking: 150,
      smsBalanceNonMasking: 500,
      portalUsername: 'ayesha.mohila',
      portalPassword: 'MA' + Math.random().toString(36).slice(2, 8).toUpperCase(),
    },
  ];

  const created: Array<{ institute: Institute; issuedPassword: string }> = [];
  for (const sample of samples) {
    const inst = await createInstituteWithCredentials(superAdminUid, sample);
    created.push({ institute: inst, issuedPassword: sample.portalPassword });
  }
  return created;
}

export type PlatformLandingConfigInput = Omit<
  PlatformLandingConfig,
  'id' | 'updatedByUid' | 'createdAt' | 'updatedAt'
>;

export async function getPlatformLandingConfig(): Promise<PlatformLandingConfig> {
  const path = 'platformConfig/landing';
  const defaults = createDefaultPlatformLandingConfig();
  try {
    const snap = await getDoc(doc(db, 'platformConfig', 'landing'));
    if (!snap.exists()) {
      return {
        ...defaults,
        updatedByUid: 'system',
      };
    }
    const raw = snap.data() as Partial<PlatformLandingConfig>;
    return {
      ...defaults,
      ...raw,
      id: 'landing',
      updatedByUid: raw.updatedByUid || 'system',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function savePlatformLandingConfig(
  superAdminUid: string,
  input: PlatformLandingConfigInput
): Promise<PlatformLandingConfig> {
  const path = 'platformConfig/landing';
  const ref = doc(db, 'platformConfig', 'landing');
  const clamp = (val: string, max: number) => val.trim().slice(0, max);

  const sanitized: PlatformLandingConfigInput = {
    portalTitle: clamp(input.portalTitle, 120) || 'Institute Portal',
    portalSubtitle: clamp(input.portalSubtitle, 160),
    welcomeBadgeText: clamp(input.welcomeBadgeText, 60) || 'Welcome To',
    productByLabel: clamp(input.productByLabel, 60),
    companyName: clamp(input.companyName, 120),
    copyrightText: clamp(input.copyrightText, 160),
    portalLogoDataUrl: (input.portalLogoDataUrl || '').slice(0, 120000),
    companyLogoDataUrl: (input.companyLogoDataUrl || '').slice(0, 120000),
    phone: clamp(input.phone, 40),
    whatsapp: clamp(input.whatsapp, 120),
    email: clamp(input.email, 160),
    facebookUrl: clamp(input.facebookUrl, 240),
    youtubeUrl: clamp(input.youtubeUrl, 240),
    linkedinUrl: clamp(input.linkedinUrl, 240),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload: PlatformLandingConfig = {
        id: 'landing',
        ...sanitized,
        updatedByUid: superAdminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return payload;
    }

    await updateDoc(ref, {
      ...sanitized,
      updatedByUid: superAdminUid,
      updatedAt: serverTimestamp(),
    });
    return {
      id: 'landing',
      ...sanitized,
      updatedByUid: superAdminUid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveAdminCredentialVault(
  superAdminUid: string,
  instituteId: string,
  portalUsername: string,
  portalPassword: string
): Promise<void> {
  const path = `adminCredentialVault/${instituteId}`;
  const ref = doc(db, 'adminCredentialVault', instituteId);
  const cleanUser = portalUsername.trim().toLowerCase().slice(0, 64);
  const cleanPass = portalPassword.slice(0, 120);
  if (cleanUser.length < 3 || cleanPass.length < 6) return;

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload: AdminCredentialVault = {
        instituteId,
        portalUsername: cleanUser,
        portalPassword: cleanPass,
        updatedByUid: superAdminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return;
    }
    await updateDoc(ref, {
      portalUsername: cleanUser,
      portalPassword: cleanPass,
      updatedByUid: superAdminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listAdminCredentialVault(): Promise<Record<string, AdminCredentialVault>> {
  const path = 'adminCredentialVault';
  try {
    const snap = await getDocs(collection(db, 'adminCredentialVault'));
    const out: Record<string, AdminCredentialVault> = {};
    snap.docs.forEach((d) => {
      const data = d.data() as AdminCredentialVault;
      if (data && data.instituteId) {
        out[data.instituteId] = data;
      }
    });
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export type { AcademicMasterPayload, CalendarPayload, ClassMappingsPayload, SubjectsPayload };
