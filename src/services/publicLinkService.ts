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
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { PublicLinkDoc, PublicSubmissionDoc } from '../types/portal';

function sanitizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

export async function getPublicLinkBySlug(rawSlug: string): Promise<PublicLinkDoc | null> {
  const slug = sanitizeSlug(rawSlug);
  if (!slug) return null;
  const path = `publicLinks/${slug}`;
  try {
    const snap = await getDoc(doc(db, 'publicLinks', slug));
    return snap.exists() ? (snap.data() as PublicLinkDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncPublicLink(
  input: Omit<PublicLinkDoc, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const slug = sanitizeSlug(input.slug);
  if (!slug) return;
  const path = `publicLinks/${slug}`;
  const ref = doc(db, 'publicLinks', slug);

  const sanitized: Record<string, unknown> = {
    slug,
    kind: input.kind,
    instituteId: input.instituteId,
    instituteName: (input.instituteName || 'Institute').trim().slice(0, 160),
    instituteCode: (input.instituteCode || '0000').trim().slice(0, 32),
    title: (input.title || 'Online Portal').trim().slice(0, 160),
    active: Boolean(input.active),
    updatedByUid: input.updatedByUid,
  };

  if (input.instituteNameBn) {
    sanitized.instituteNameBn = input.instituteNameBn.trim().slice(0, 160);
  }
  if (input.instituteLogoDataUrl) {
    sanitized.instituteLogoDataUrl = input.instituteLogoDataUrl.slice(0, 120000);
  }
  if (input.description !== undefined) {
    sanitized.description = String(input.description).trim().slice(0, 400);
  }
  if (input.academicYear !== undefined) {
    sanitized.academicYear = String(input.academicYear).trim().slice(0, 24);
  }
  if (input.targetClass !== undefined) {
    sanitized.targetClass = String(input.targetClass).trim().slice(0, 80);
  }
  if (input.category !== undefined) {
    sanitized.category = String(input.category).trim().slice(0, 80);
  }
  if (input.defaultAmount !== undefined) {
    sanitized.defaultAmount = Math.max(0, Number(input.defaultAmount) || 0);
  }
  if (input.allowCustomAmount !== undefined) {
    sanitized.allowCustomAmount = Boolean(input.allowCustomAmount);
  }
  if (input.expiresAt !== undefined) {
    sanitized.expiresAt = String(input.expiresAt).trim().slice(0, 32);
  }
  if (input.applicationFee !== undefined) {
    sanitized.applicationFee = Math.max(0, Number(input.applicationFee) || 0);
  }
  if (input.availableClasses) {
    sanitized.availableClasses = input.availableClasses.slice(0, 40);
  }
  if (input.departments) {
    sanitized.departments = input.departments.slice(0, 20);
  }
  if (input.shifts) {
    sanitized.shifts = input.shifts.slice(0, 20);
  }
  if (input.groups) {
    sanitized.groups = input.groups.slice(0, 20);
  }
  if (input.feeItems) {
    sanitized.feeItems = input.feeItems.slice(0, 30);
  }

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePublicLink(rawSlug: string): Promise<void> {
  const slug = sanitizeSlug(rawSlug);
  if (!slug) return;
  const path = `publicLinks/${slug}`;
  try {
    await deleteDoc(doc(db, 'publicLinks', slug));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function submitPublicForm(input: {
  instituteId: string;
  linkSlug: string;
  linkTitle: string;
  kind: 'admission' | 'open_payment';
  submitterUid: string;
  payload: Record<string, string | number | boolean>;
}): Promise<PublicSubmissionDoc> {
  const slug = sanitizeSlug(input.linkSlug);
  const submissionId = `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `institutes/${input.instituteId}/publicSubmissions/${submissionId}`;
  const submittedAt = new Date().toISOString().slice(0, 19);

  const docData: PublicSubmissionDoc = {
    id: submissionId,
    instituteId: input.instituteId,
    linkSlug: slug,
    linkTitle: input.linkTitle.trim().slice(0, 160),
    kind: input.kind,
    status: 'new',
    submittedAt,
    submitterUid: input.submitterUid,
    payload: input.payload,
  };

  try {
    await setDoc(doc(db, 'institutes', input.instituteId, 'publicSubmissions', submissionId), {
      ...docData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docData;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listPublicSubmissions(
  instituteId: string,
  kind?: 'admission' | 'open_payment'
): Promise<PublicSubmissionDoc[]> {
  const path = `institutes/${instituteId}/publicSubmissions`;
  try {
    const colRef = collection(db, 'institutes', instituteId, 'publicSubmissions');
    const q = kind ? query(colRef, where('kind', '==', kind)) : colRef;
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PublicSubmissionDoc)
      .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updatePublicSubmissionStatus(
  instituteId: string,
  submissionId: string,
  status: 'new' | 'imported' | 'rejected'
): Promise<void> {
  const path = `institutes/${instituteId}/publicSubmissions/${submissionId}`;
  try {
    await updateDoc(doc(db, 'institutes', instituteId, 'publicSubmissions', submissionId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
