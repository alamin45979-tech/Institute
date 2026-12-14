import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { createDefaultAccountsSetup, createDefaultFeeConfig } from '../lib/defaults';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  AccountLedgerDoc,
  AccountsSetupPayload,
  AccountVoucherRecord,
  FeeConfigPayload,
  FeeLedgerDoc,
  FeeReceiptRecord,
  Institute,
  InstituteStats,
  InstituteType,
  StudentIndexPayload,
  StudentRecord,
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

export function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function makeFeeLedgerId(
  academicYear: string,
  department: string,
  className: string
): string {
  const raw = `fee_${toSafeSlug(academicYear)}_${toSafeSlug(department)}_${toSafeSlug(className)}`;
  return raw.slice(0, 120);
}

export function makeAccountMonthId(monthKey: string): string {
  const cleaned = monthKey.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `acc_${cleaned || '2026_01'}`.slice(0, 24);
}

export async function getFeeConfig(
  instituteId: string,
  instituteType: InstituteType
): Promise<FeeConfigPayload> {
  const existing = await getAcademicConfig<FeeConfigPayload>(instituteId, 'feeConfig');
  if (existing && Array.isArray(existing.feeHeads)) {
    return {
      ...existing,
      feeHeads: existing.feeHeads || [],
      feeMappings: existing.feeMappings || [],
      waivers: existing.waivers || [],
    };
  }
  return createDefaultFeeConfig(instituteType);
}

export async function saveFeeConfig(
  instituteId: string,
  uid: string,
  payload: FeeConfigPayload
): Promise<FeeConfigPayload> {
  await saveAcademicConfig(instituteId, 'feeConfig', uid, payload);
  return payload;
}

export async function saveFeeConfigMeta(
  instituteId: string,
  uid: string,
  currentConfig: FeeConfigPayload,
  patch: Partial<FeeConfigPayload>
): Promise<FeeConfigPayload> {
  const merged: FeeConfigPayload = {
    ...currentConfig,
    ...patch,
  };
  await saveAcademicConfig(instituteId, 'feeConfig', uid, merged);
  return merged;
}

export async function getFeeLedger(
  instituteId: string,
  academicYear: string,
  department: string,
  className: string
): Promise<FeeLedgerDoc> {
  const ledgerId = makeFeeLedgerId(academicYear, department, className);
  const path = `institutes/${instituteId}/feeLedgers/${ledgerId}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'feeLedgers', ledgerId));
    if (snap.exists()) {
      return snap.data() as FeeLedgerDoc;
    }
    return {
      ledgerId,
      instituteId,
      academicYear,
      department,
      className,
      receipts: [],
      totalCollectedYear: 0,
      monthTotals: {},
      updatedByUid: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function loadAllFeeLedgers(
  instituteId: string,
  academicYearFilter?: string
): Promise<FeeLedgerDoc[]> {
  const idx = (await getAcademicConfig<StudentIndexPayload>(instituteId, 'studentIndex')) || {
    registries: [],
  };
  if (!idx.registries.length) return [];

  const uniqueKeys = new Map<string, { academicYear: string; department: string; className: string }>();
  for (const reg of idx.registries) {
    if (academicYearFilter && reg.academicYear !== academicYearFilter) continue;
    const lid = makeFeeLedgerId(reg.academicYear, reg.department, reg.className);
    if (!uniqueKeys.has(lid)) {
      uniqueKeys.set(lid, {
        academicYear: reg.academicYear,
        department: reg.department,
        className: reg.className,
      });
    }
  }

  const ledgers = await Promise.all(
    Array.from(uniqueKeys.values()).map((meta) =>
      getFeeLedger(instituteId, meta.academicYear, meta.department, meta.className)
    )
  );
  return ledgers;
}

export function computeWaiverAmount(
  baseAmount: number,
  studentId: string,
  feeHeadId: string,
  feeConfig: FeeConfigPayload
): number {
  const matching = feeConfig.waivers.filter(
    (w) => w.active && w.studentId === studentId && w.feeHeadId === feeHeadId
  );
  if (matching.length === 0) return 0;

  let discount = 0;
  for (const w of matching) {
    if (w.discountType === 'percent') {
      discount += (baseAmount * Math.min(100, Math.max(0, w.discountValue))) / 100;
    } else {
      discount += Math.max(0, w.discountValue);
    }
  }
  return Math.min(baseAmount, Math.round(discount));
}

export function computeInstituteFeeStats(
  students: StudentRecord[],
  feeConfig: FeeConfigPayload,
  ledgers: FeeLedgerDoc[],
  prevStats: InstituteStats,
  targetMonthKey: string = getCurrentMonthKey()
): InstituteStats {
  let feeCollectedMonth = 0;
  const studentMonthPaid = new Map<string, Record<string, number>>();
  const studentYearPaid = new Map<string, Record<string, number>>();

  for (const ledger of ledgers) {
    feeCollectedMonth += Number(ledger.monthTotals?.[targetMonthKey] || 0);
    for (const r of ledger.receipts || []) {
      const yMap = studentYearPaid.get(r.studentId) || {};
      const mMap =
        r.monthKey === targetMonthKey ? studentMonthPaid.get(r.studentId) || {} : null;

      for (const item of r.items || []) {
        yMap[item.feeHeadId] = (yMap[item.feeHeadId] || 0) + Number(item.paidAmount || 0);
        if (mMap) {
          mMap[item.feeHeadId] = (mMap[item.feeHeadId] || 0) + Number(item.paidAmount || 0);
        }
      }
      studentYearPaid.set(r.studentId, yMap);
      if (mMap) studentMonthPaid.set(r.studentId, mMap);
    }
  }

  const headFreq = new Map<string, string>();
  for (const h of feeConfig.feeHeads) {
    headFreq.set(h.id, h.frequency);
  }

  let feeDueTotal = 0;
  for (const stu of students) {
    if (stu.status !== 'active') continue;
    const mappings = feeConfig.feeMappings.filter(
      (m) =>
        m.active &&
        m.academicYear === stu.academicYear &&
        m.department === stu.department &&
        m.className === stu.className
    );
    const mPaid = studentMonthPaid.get(stu.id) || {};
    const yPaid = studentYearPaid.get(stu.id) || {};

    for (const mapItem of mappings) {
      const waiver = computeWaiverAmount(mapItem.amount, stu.id, mapItem.feeHeadId, feeConfig);
      const net = Math.max(0, mapItem.amount - waiver);
      const freq = headFreq.get(mapItem.feeHeadId) || 'Monthly';
      const paid = freq === 'Monthly' ? mPaid[mapItem.feeHeadId] || 0 : yPaid[mapItem.feeHeadId] || 0;
      feeDueTotal += Math.max(0, net - paid);
    }
  }

  return {
    ...prevStats,
    feeCollectedMonth: Math.round(feeCollectedMonth),
    feeDueTotal: Math.round(feeDueTotal),
  };
}

export async function syncInstituteFeeStats(
  institute: Institute,
  students: StudentRecord[],
  feeConfig: FeeConfigPayload,
  ledgers?: FeeLedgerDoc[]
): Promise<InstituteStats> {
  const allLedgers = ledgers || (await loadAllFeeLedgers(institute.id));
  const nextStats = computeInstituteFeeStats(students, feeConfig, allLedgers, institute.stats);

  const instPath = `institutes/${institute.id}`;
  try {
    await updateDoc(doc(db, 'institutes', institute.id), {
      stats: nextStats,
      updatedAt: serverTimestamp(),
    });
    return nextStats;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, instPath);
  }
}

export async function recordFeeReceipt(params: {
  institute: Institute;
  uid: string;
  academicYear: string;
  department: string;
  className: string;
  receipt: FeeReceiptRecord;
  students: StudentRecord[];
  feeConfig: FeeConfigPayload;
}): Promise<{ ledger: FeeLedgerDoc; nextStats: InstituteStats }> {
  const { institute, uid, academicYear, department, className, receipt, students, feeConfig } = params;
  const ledgerId = makeFeeLedgerId(academicYear, department, className);
  const path = `institutes/${institute.id}/feeLedgers/${ledgerId}`;
  const ref = doc(db, 'institutes', institute.id, 'feeLedgers', ledgerId);

  let updatedLedger: FeeLedgerDoc;
  try {
    const snap = await getDoc(ref);
    const existing = snap.exists() ? (snap.data() as FeeLedgerDoc) : null;
    const nextReceipts = [receipt, ...(existing?.receipts || [])];

    const monthTotals: Record<string, number> = {};
    let totalCollectedYear = 0;
    for (const r of nextReceipts) {
      totalCollectedYear += Number(r.totalPaid || 0);
      monthTotals[r.monthKey] = (monthTotals[r.monthKey] || 0) + Number(r.totalPaid || 0);
    }

    if (!existing) {
      updatedLedger = {
        ledgerId,
        instituteId: institute.id,
        academicYear,
        department,
        className,
        receipts: nextReceipts,
        totalCollectedYear: Math.round(totalCollectedYear),
        monthTotals,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, updatedLedger);
    } else {
      await updateDoc(ref, {
        receipts: nextReceipts,
        totalCollectedYear: Math.round(totalCollectedYear),
        monthTotals,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
      updatedLedger = {
        ...existing,
        receipts: nextReceipts,
        totalCollectedYear: Math.round(totalCollectedYear),
        monthTotals,
        updatedByUid: uid,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  const allLedgers = await loadAllFeeLedgers(institute.id);
  const mergedLedgers = allLedgers.some((l) => l.ledgerId === ledgerId)
    ? allLedgers.map((l) => (l.ledgerId === ledgerId ? updatedLedger : l))
    : [...allLedgers, updatedLedger];

  const nextStats = await syncInstituteFeeStats(institute, students, feeConfig, mergedLedgers);
  return { ledger: updatedLedger, nextStats };
}

export async function deleteFeeReceipt(params: {
  institute: Institute;
  uid: string;
  ledger: FeeLedgerDoc;
  receiptId: string;
  students: StudentRecord[];
  feeConfig: FeeConfigPayload;
}): Promise<{ ledger: FeeLedgerDoc; nextStats: InstituteStats }> {
  const { institute, uid, ledger, receiptId, students, feeConfig } = params;
  const nextReceipts = ledger.receipts.filter((r) => r.id !== receiptId);
  const monthTotals: Record<string, number> = {};
  let totalCollectedYear = 0;
  for (const r of nextReceipts) {
    totalCollectedYear += Number(r.totalPaid || 0);
    monthTotals[r.monthKey] = (monthTotals[r.monthKey] || 0) + Number(r.totalPaid || 0);
  }

  const path = `institutes/${institute.id}/feeLedgers/${ledger.ledgerId}`;
  try {
    await updateDoc(doc(db, 'institutes', institute.id, 'feeLedgers', ledger.ledgerId), {
      receipts: nextReceipts,
      totalCollectedYear: Math.round(totalCollectedYear),
      monthTotals,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const updatedLedger: FeeLedgerDoc = {
    ...ledger,
    receipts: nextReceipts,
    totalCollectedYear: Math.round(totalCollectedYear),
    monthTotals,
    updatedByUid: uid,
  };
  const allLedgers = await loadAllFeeLedgers(institute.id);
  const mergedLedgers = allLedgers.map((l) =>
    l.ledgerId === ledger.ledgerId ? updatedLedger : l
  );
  const nextStats = await syncInstituteFeeStats(institute, students, feeConfig, mergedLedgers);
  return { ledger: updatedLedger, nextStats };
}

// ---------------------------------------------------------------------------
// General Accounts & Cash Flow Service
// ---------------------------------------------------------------------------

export async function getAccountsSetup(instituteId: string): Promise<AccountsSetupPayload> {
  const existing = await getAcademicConfig<AccountsSetupPayload>(instituteId, 'accountsSetup');
  if (existing && Array.isArray(existing.heads)) {
    return {
      heads: existing.heads,
      openingCashBalance: Number(existing.openingCashBalance || 0),
      openingBankBalance: Number(existing.openingBankBalance || 0),
    };
  }
  return createDefaultAccountsSetup();
}

export async function saveAccountsSetup(
  instituteId: string,
  uid: string,
  payload: AccountsSetupPayload
): Promise<AccountsSetupPayload> {
  await saveAcademicConfig(instituteId, 'accountsSetup', uid, payload);
  return payload;
}

export async function getAccountLedger(
  instituteId: string,
  monthKey: string
): Promise<AccountLedgerDoc> {
  const monthId = makeAccountMonthId(monthKey);
  const path = `institutes/${instituteId}/accountLedgers/${monthId}`;
  try {
    const snap = await getDoc(doc(db, 'institutes', instituteId, 'accountLedgers', monthId));
    if (snap.exists()) {
      return snap.data() as AccountLedgerDoc;
    }
    return {
      monthId,
      instituteId,
      monthLabel: monthKey,
      vouchers: [],
      totalIncome: 0,
      totalExpense: 0,
      netBalance: 0,
      updatedByUid: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function summarizeVouchers(vouchers: AccountVoucherRecord[]): {
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
} {
  let totalIncome = 0;
  let totalExpense = 0;
  for (const v of vouchers) {
    if (v.voucherType === 'Income') totalIncome += Number(v.amount || 0);
    else if (v.voucherType === 'Expense') totalExpense += Number(v.amount || 0);
  }
  return {
    totalIncome: Math.round(totalIncome),
    totalExpense: Math.round(totalExpense),
    netBalance: Math.round(totalIncome - totalExpense),
  };
}

export async function saveAccountLedgerVouchers(
  instituteId: string,
  uid: string,
  monthKey: string,
  vouchers: AccountVoucherRecord[]
): Promise<AccountLedgerDoc> {
  const monthId = makeAccountMonthId(monthKey);
  const path = `institutes/${instituteId}/accountLedgers/${monthId}`;
  const ref = doc(db, 'institutes', instituteId, 'accountLedgers', monthId);
  const { totalIncome, totalExpense, netBalance } = summarizeVouchers(vouchers);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload: AccountLedgerDoc = {
        monthId,
        instituteId,
        monthLabel: monthKey,
        vouchers,
        totalIncome,
        totalExpense,
        netBalance,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return payload;
    }

    await updateDoc(ref, {
      vouchers,
      totalIncome,
      totalExpense,
      netBalance,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });

    return {
      monthId,
      instituteId,
      monthLabel: monthKey,
      vouchers,
      totalIncome,
      totalExpense,
      netBalance,
      updatedByUid: uid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadMonthlyAccountLedgersForYear(
  instituteId: string,
  year: string
): Promise<AccountLedgerDoc[]> {
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const results = await Promise.all(months.map((m) => getAccountLedger(instituteId, m)));
  return results;
}

export async function upsertAutoAccountVoucher(
  instituteId: string,
  uid: string,
  monthKey: string,
  voucher: AccountVoucherRecord
): Promise<AccountLedgerDoc> {
  const ledger = await getAccountLedger(instituteId, monthKey);
  const exists = ledger.vouchers.some((v) => v.id === voucher.id);
  const nextVouchers = exists
    ? ledger.vouchers.map((v) => (v.id === voucher.id ? voucher : v))
    : [voucher, ...ledger.vouchers];
  return saveAccountLedgerVouchers(instituteId, uid, monthKey, nextVouchers);
}

export async function removeAutoAccountVoucher(
  instituteId: string,
  uid: string,
  monthKey: string,
  voucherId: string
): Promise<AccountLedgerDoc | null> {
  const ledger = await getAccountLedger(instituteId, monthKey);
  if (!ledger.vouchers.some((v) => v.id === voucherId)) return null;
  const nextVouchers = ledger.vouchers.filter((v) => v.id !== voucherId);
  return saveAccountLedgerVouchers(instituteId, uid, monthKey, nextVouchers);
}
