import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  BookOpen,
  Calculator,
  CalendarOff,
  CheckCircle2,
  Download,
  Plus,
  Printer,
  Receipt,
  Trash2,
  Users,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  getAccountLedger,
  getCurrentMonthKey,
  loadMonthlyAccountLedgersForYear,
  saveAccountLedgerVouchers,
} from '../services/financeService';
import type {
  AcademicMasterPayload,
  AccountLedgerDoc,
  AccountPaymentMode,
  AccountsSetupPayload,
  AccountVoucherRecord,
  Institute,
  InstituteMember,
} from '../types/portal';

export type AccountsReferenceScreen =
  | 'acc-v-contra'
  | 'acc-v-journal'
  | 'acc-v-delete'
  | 'acc-rep-trial'
  | 'acc-rep-book'
  | 'acc-tx-voucher'
  | 'acc-tx-user'
  | 'acc-tx-transfer';

interface AccountsReferenceSuiteProps {
  screen: AccountsReferenceScreen;
  institute: Institute;
  currentUid: string;
  currentUserLabel: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  accountsSetup: AccountsSetupPayload;
  members: InstituteMember[];
}

const MODES: AccountPaymentMode[] = ['Cash', 'Bank', 'Mobile Banking'];
const fmtTk = (n: number) => `৳${Math.round(n || 0).toLocaleString('en-IN')}`;

function getTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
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

export const AccountsReferenceSuite: React.FC<AccountsReferenceSuiteProps> = ({
  screen,
  institute,
  currentUid,
  currentUserLabel,
  canEdit,
  masterConfig,
  accountsSetup,
  members,
}) => {
  const { lang } = useLanguage();
  const isBn = lang === 'bn';

  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
  const [monthKey, setMonthKey] = useState<string>(getCurrentMonthKey);
  const [reportYear, setReportYear] = useState<string>(defaultYear);
  const [ledger, setLedger] = useState<AccountLedgerDoc | null>(null);
  const [yearLedgers, setYearLedgers] = useState<AccountLedgerDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'Income' | 'Expense' | 'Fund Transfer'>('all');
  const [bookAccountKey, setBookAccountKey] = useState<string>('mode:Cash');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Contra / Journal Form State
  const [entryDate, setEntryDate] = useState(getTodayStr);
  const [fromMode, setFromMode] = useState<AccountPaymentMode>('Cash');
  const [toMode, setToMode] = useState<AccountPaymentMode>('Bank');
  const [debitHeadId, setDebitHeadId] = useState(accountsSetup.heads[0]?.id || '');
  const [creditHeadId, setCreditHeadId] = useState(
    accountsSetup.heads[1]?.id || accountsSetup.heads[0]?.id || ''
  );
  const [journalEffect, setJournalEffect] = useState<'Expense' | 'Income' | 'Fund Transfer'>('Expense');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    setFeedback(null);
    setConfirmDeleteId(null);
  }, [screen]);

  const usesMonthLedger =
    screen === 'acc-v-contra' || screen === 'acc-v-journal' || screen === 'acc-v-delete';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    if (usesMonthLedger) {
      getAccountLedger(institute.id, monthKey)
        .then((docData) => {
          if (!cancelled) setLedger(docData);
        })
        .catch((err) => {
          if (!cancelled) {
            setFeedback({
              type: 'error',
              text: err instanceof Error ? err.message : 'Unable to load monthly ledger.',
            });
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      loadMonthlyAccountLedgersForYear(institute.id, reportYear)
        .then((docs) => {
          if (!cancelled) setYearLedgers(docs);
        })
        .catch((err) => {
          if (!cancelled) {
            setFeedback({
              type: 'error',
              text: err instanceof Error ? err.message : 'Unable to load yearly account ledgers.',
            });
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [usesMonthLedger, institute.id, monthKey, reportYear]);

  const memberNameByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.uid, m.displayName || m.email || m.username || m.uid.slice(0, 8));
    }
    map.set(currentUid, currentUserLabel || map.get(currentUid) || currentUid.slice(0, 8));
    return map;
  }, [members, currentUid, currentUserLabel]);

  const allYearVouchers: AccountVoucherRecord[] = useMemo(() => {
    const list: AccountVoucherRecord[] = [];
    for (const l of yearLedgers) {
      for (const v of l.vouchers || []) {
        list.push(v);
      }
    }
    return list.sort((a, b) => b.date.localeCompare(a.date));
  }, [yearLedgers]);

  // ==================== HANDLERS ====================
  const handleSaveContra = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const amt = Number(amount);
    if (!amt || amt <= 0) {
      setFeedback({ type: 'error', text: isBn ? 'সঠিক টাকার পরিমাণ দিন।' : 'Enter a valid amount.' });
      return;
    }
    if (fromMode === toMode) {
      setFeedback({
        type: 'error',
        text: isBn ? 'উৎস ও গন্তব্য মাধ্যম ভিন্ন হতে হবে।' : 'Source and destination modes must differ.',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const targetMonth = entryDate.slice(0, 7) || monthKey;
      const baseLedger =
        targetMonth === monthKey && ledger ? ledger : await getAccountLedger(institute.id, targetMonth);
      const nextVoucher: AccountVoucherRecord = {
        id: `cnt_${Date.now().toString(36)}`,
        voucherNo: `CV-${Date.now().toString().slice(-6)}`,
        date: entryDate,
        voucherType: 'Fund Transfer',
        subType: 'Contra',
        accountHeadId: 'contra',
        accountHeadName: `Contra: ${fromMode} → ${toMode}`,
        debitAccount: toMode,
        creditAccount: fromMode,
        paymentMode: fromMode,
        toMode,
        amount: Math.round(amt),
        description: description.trim() || `Contra transfer from ${fromMode} to ${toMode}`,
        reference: reference.trim(),
        createdByUid: currentUid,
        createdByName: currentUserLabel,
      };
      const updated = await saveAccountLedgerVouchers(institute.id, currentUid, targetMonth, [
        nextVoucher,
        ...(baseLedger.vouchers || []),
      ]);
      if (targetMonth === monthKey) setLedger(updated);
      setAmount('');
      setDescription('');
      setReference('');
      setFeedback({
        type: 'success',
        text: isBn ? 'কন্ট্রা ভাউচার সংরক্ষিত হয়েছে।' : 'Contra voucher recorded successfully.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save contra voucher.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const amt = Number(amount);
    if (!amt || amt <= 0) {
      setFeedback({ type: 'error', text: isBn ? 'সঠিক টাকার পরিমাণ দিন।' : 'Enter a valid amount.' });
      return;
    }
    const drHead = accountsSetup.heads.find((h) => h.id === debitHeadId);
    const crHead = accountsSetup.heads.find((h) => h.id === creditHeadId);
    if (!drHead || !crHead) {
      setFeedback({ type: 'error', text: isBn ? 'ডেবিট ও ক্রেডিট খাত নির্বাচন করুন।' : 'Select Debit and Credit heads.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const targetMonth = entryDate.slice(0, 7) || monthKey;
      const baseLedger =
        targetMonth === monthKey && ledger ? ledger : await getAccountLedger(institute.id, targetMonth);
      const nextVoucher: AccountVoucherRecord = {
        id: `jrn_${Date.now().toString(36)}`,
        voucherNo: `JV-${Date.now().toString().slice(-6)}`,
        date: entryDate,
        voucherType: journalEffect,
        subType: 'Journal',
        accountHeadId: drHead.id,
        accountHeadName: `${drHead.name} (Dr) / ${crHead.name} (Cr)`,
        debitAccount: `${drHead.code} · ${drHead.name}`,
        creditAccount: `${crHead.code} · ${crHead.name}`,
        paymentMode: fromMode,
        toMode: '',
        amount: Math.round(amt),
        description: description.trim() || `Journal adjustment: Dr ${drHead.name}, Cr ${crHead.name}`,
        reference: reference.trim(),
        createdByUid: currentUid,
        createdByName: currentUserLabel,
      };
      const updated = await saveAccountLedgerVouchers(institute.id, currentUid, targetMonth, [
        nextVoucher,
        ...(baseLedger.vouchers || []),
      ]);
      if (targetMonth === monthKey) setLedger(updated);
      setAmount('');
      setDescription('');
      setReference('');
      setFeedback({
        type: 'success',
        text: isBn ? 'জার্নাল ভাউচার সংরক্ষিত হয়েছে।' : 'Journal voucher posted successfully.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save journal voucher.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteVoucher = async (voucherId: string) => {
    if (!canEdit || !ledger) return;
    setSaving(true);
    setFeedback(null);
    try {
      const next = (ledger.vouchers || []).filter((v) => v.id !== voucherId);
      const updated = await saveAccountLedgerVouchers(institute.id, currentUid, monthKey, next);
      setLedger(updated);
      setConfirmDeleteId(null);
      setFeedback({
        type: 'success',
        text: isBn ? 'ভাউচার সফলভাবে বাতিল করা হয়েছে।' : 'Voucher deleted and ledger updated.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete voucher.',
      });
    } finally {
      setSaving(false);
    }
  };

  // ==================== DERIVED REPORTS ====================
  const trialRows = useMemo(() => {
    const map = new Map<string, { label: string; category: string; debit: number; credit: number }>();

    // Opening balances as Equity/Capital vs Cash/Bank assets
    const openCash = Number(accountsSetup.openingCashBalance || 0);
    const openBank = Number(accountsSetup.openingBankBalance || 0);
    if (openCash > 0) {
      map.set('open_cash', { label: 'Cash in Hand (Opening)', category: 'Asset', debit: openCash, credit: 0 });
    }
    if (openBank > 0) {
      map.set('open_bank', { label: 'Bank Account (Opening)', category: 'Asset', debit: openBank, credit: 0 });
    }
    if (openCash + openBank > 0) {
      map.set('open_cap', { label: 'Opening Equity / Fund', category: 'Equity', debit: 0, credit: openCash + openBank });
    }

    let cashIn = 0;
    let cashOut = 0;
    let bankIn = 0;
    let bankOut = 0;

    for (const v of allYearVouchers) {
      const amt = Number(v.amount || 0);
      if (v.voucherType === 'Income') {
        const key = `head_${v.accountHeadId || v.accountHeadName}`;
        const cur = map.get(key) || { label: v.accountHeadName, category: 'Income', debit: 0, credit: 0 };
        cur.credit += amt;
        map.set(key, cur);
        if (v.paymentMode === 'Cash') cashIn += amt;
        else bankIn += amt;
      } else if (v.voucherType === 'Expense') {
        const key = `head_${v.accountHeadId || v.accountHeadName}`;
        const cur = map.get(key) || { label: v.accountHeadName, category: 'Expense', debit: 0, credit: 0 };
        cur.debit += amt;
        map.set(key, cur);
        if (v.paymentMode === 'Cash') cashOut += amt;
        else bankOut += amt;
      } else if (v.voucherType === 'Fund Transfer') {
        if (v.paymentMode === 'Cash') cashOut += amt;
        else bankOut += amt;
        if (v.toMode === 'Cash') cashIn += amt;
        else bankIn += amt;
      }
    }

    if (cashIn > 0 || cashOut > 0) {
      map.set('mov_cash', { label: 'Cash Account (Period Movement)', category: 'Asset', debit: cashIn, credit: cashOut });
    }
    if (bankIn > 0 || bankOut > 0) {
      map.set('mov_bank', { label: 'Bank / Mobile Account (Period)', category: 'Asset', debit: bankIn, credit: bankOut });
    }

    return Array.from(map.values());
  }, [accountsSetup, allYearVouchers]);

  const trialTotals = useMemo(
    () =>
      trialRows.reduce(
        (acc, r) => ({ debit: acc.debit + r.debit, credit: acc.credit + r.credit }),
        { debit: 0, credit: 0 }
      ),
    [trialRows]
  );

  // Account Book running ledger
  const bookRows = useMemo(() => {
    const chrono = [...allYearVouchers].sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    const isMode = bookAccountKey.startsWith('mode:');
    const target = isMode ? bookAccountKey.slice(5) : bookAccountKey.slice(5);

    if (isMode) {
      if (target === 'Cash') running = Number(accountsSetup.openingCashBalance || 0);
      else if (target === 'Bank') running = Number(accountsSetup.openingBankBalance || 0);
    }

    const rows: Array<{
      id: string;
      date: string;
      voucherNo: string;
      particulars: string;
      debit: number;
      credit: number;
      balance: number;
    }> = [];

    for (const v of chrono) {
      const amt = Number(v.amount || 0);
      let dr = 0;
      let cr = 0;
      if (isMode) {
        if (v.voucherType === 'Income' && v.paymentMode === target) dr = amt;
        else if (v.voucherType === 'Expense' && v.paymentMode === target) cr = amt;
        else if (v.voucherType === 'Fund Transfer') {
          if (v.toMode === target) dr = amt;
          if (v.paymentMode === target) cr = amt;
        }
        if (dr === 0 && cr === 0) continue;
        running += dr - cr;
      } else {
        if (v.accountHeadId !== target) continue;
        if (v.voucherType === 'Expense') dr = amt;
        else cr = amt;
        running += cr - dr;
      }
      rows.push({
        id: v.id,
        date: v.date,
        voucherNo: v.voucherNo,
        particulars: `${v.accountHeadName}${v.description ? ` — ${v.description}` : ''}`,
        debit: dr,
        credit: cr,
        balance: running,
      });
    }
    return rows;
  }, [allYearVouchers, bookAccountKey, accountsSetup]);

  // User Wise summary
  const userWiseRows = useMemo(() => {
    const map = new Map<
      string,
      { uid: string; name: string; count: number; income: number; expense: number; transfer: number }
    >();
    for (const v of allYearVouchers) {
      const uid = v.createdByUid || 'unknown';
      const name = v.createdByName || memberNameByUid.get(uid) || uid.slice(0, 8);
      const cur = map.get(uid) || { uid, name, count: 0, income: 0, expense: 0, transfer: 0 };
      cur.count += 1;
      const amt = Number(v.amount || 0);
      if (v.voucherType === 'Income') cur.income += amt;
      else if (v.voucherType === 'Expense') cur.expense += amt;
      else cur.transfer += amt;
      map.set(uid, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [allYearVouchers, memberNameByUid]);

  const transferVouchers = useMemo(
    () => allYearVouchers.filter((v) => v.voucherType === 'Fund Transfer'),
    [allYearVouchers]
  );

  const q = search.trim().toLowerCase();

  const headerMap: Record<
    AccountsReferenceScreen,
    { title: string; subtitle: string; icon: React.ReactNode }
  > = {
    'acc-v-contra': {
      title: isBn ? 'কন্ট্রা ভাউচার (Contra Voucher)' : 'Contra Voucher Entry',
      subtitle: isBn ? 'ক্যাশ, ব্যাংক ও মোবাইল ব্যাংকিংয়ের মধ্যে অভ্যন্তরীণ অর্থ স্থানান্তর' : 'Record internal Cash ↔ Bank ↔ Mobile Banking contra transfers',
      icon: <ArrowLeftRight className="w-5 h-5 text-blue-600" />,
    },
    'acc-v-journal': {
      title: isBn ? 'জার্নাল ভাউচার (Journal Voucher)' : 'Journal Voucher Entry',
      subtitle: isBn ? 'ডেবিট ও ক্রেডিট খাত সমন্বয় (Adjustment) ভাউচার এন্ট্রি' : 'Post debit/credit journal adjustment entries across account heads',
      icon: <BookOpen className="w-5 h-5 text-blue-600" />,
    },
    'acc-v-delete': {
      title: isBn ? 'ভাউচার বাতিল (Voucher Delete)' : 'Delete / Void Vouchers',
      subtitle: isBn ? 'মাস ভিত্তিক ভাউচার খুঁজে নিরাপদে বাতিল করুন (ব্যালেন্স স্বয়ংক্রিয় আপডেট হবে)' : 'Search monthly vouchers and safely remove erroneous entries',
      icon: <CalendarOff className="w-5 h-5 text-rose-600" />,
    },
    'acc-rep-trial': {
      title: isBn ? 'ট্রায়াল ব্যালেন্স (Trial Balance)' : 'Trial Balance Statement',
      subtitle: isBn ? 'সকল খাতের ডেবিট ও ক্রেডিট ব্যালেন্সের সমতা যাচাই রিপোর্ট' : 'Double-entry debit and credit balance verification across all accounts',
      icon: <Calculator className="w-5 h-5 text-blue-600" />,
    },
    'acc-rep-book': {
      title: isBn ? 'অ্যাকাউন্ট বুক / লেজার (Account Book)' : 'Account Book / Ledger',
      subtitle: isBn ? 'ক্যাশ, ব্যাংক বা যেকোনো খাতের তারিখ ভিত্তিক চলমান ব্যালেন্স দেখুন' : 'Chronological debit, credit, and running balance per account',
      icon: <BookOpen className="w-5 h-5 text-blue-600" />,
    },
    'acc-tx-voucher': {
      title: isBn ? 'ভাউচার ভিত্তিক লেনদেন রিপোর্ট' : 'Voucher Wise Transaction Report',
      subtitle: isBn ? 'বছরের সকল পেমেন্ট, রিসিপ্ট, কন্ট্রা ও জার্নাল ভাউচারের তালিকা' : 'Complete yearly log filterable by voucher type and keyword',
      icon: <Receipt className="w-5 h-5 text-blue-600" />,
    },
    'acc-tx-user': {
      title: isBn ? 'ইউজার ভিত্তিক লেনদেন রিপোর্ট' : 'User Wise Transaction Report',
      subtitle: isBn ? 'কোন ইউজার কতটি ও কত টাকার ভাউচার এন্ট্রি করেছেন তার সারসংক্ষেপ' : 'Summary of vouchers posted by each portal user/accountant',
      icon: <Users className="w-5 h-5 text-blue-600" />,
    },
    'acc-tx-transfer': {
      title: isBn ? 'ফান্ড ট্রান্সফার ও কন্ট্রা রিপোর্ট' : 'Fund Transfer Transaction Report',
      subtitle: isBn ? 'সকল ফান্ড ট্রান্সফার ও কন্ট্রা লেনদেনের পূর্ণ ইতিহাস' : 'Audit log of all Cash, Bank, and Mobile Banking transfers',
      icon: <ArrowLeftRight className="w-5 h-5 text-blue-600" />,
    },
  };

  const meta = headerMap[screen];

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex items-start gap-3.5 shadow-sm print:hidden">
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

      {/* 1. CONTRA VOUCHER */}
      {screen === 'acc-v-contra' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveContra}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm"
          >
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'নতুন কন্ট্রা এন্ট্রি' : 'New Contra Entry'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'তারিখ' : 'Date'}</label>
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => {
                    setEntryDate(e.target.value);
                    setMonthKey(e.target.value.slice(0, 7));
                  }}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'পরিমাণ (৳)' : 'Amount (৳)'}</label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={1}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="10000"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'হতে (Credit)' : 'From (Cr)'}</label>
                <select
                  value={fromMode}
                  onChange={(e) => setFromMode(e.target.value as AccountPaymentMode)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'গন্তব্য (Debit)' : 'To (Dr)'}</label>
                <select
                  value={toMode}
                  onChange={(e) => setToMode(e.target.value as AccountPaymentMode)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'চেক / রেফারেন্স নং' : 'Cheque / Ref No'}</label>
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Deposit Slip / Trx Ref"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'বিবরণ' : 'Narration'}</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={isBn ? 'যেমন: ব্যাংক জমা / ক্যাশ উত্তোলন' : 'e.g. Cash deposit to bank'}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                {saving ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : (isBn ? 'কন্ট্রা ভাউচার সেভ করুন' : 'Post Contra Voucher')}
              </button>
            )}
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? 'এই মাসের কন্ট্রা / ট্রান্সফার' : 'Monthly Contra & Transfers'}
              </h3>
              <input
                type="month"
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs"
              />
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {(ledger?.vouchers || []).filter((v) => v.voucherType === 'Fund Transfer').length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {loading ? (isBn ? 'লোড হচ্ছে...' : 'Loading...') : (isBn ? 'কোনো কন্ট্রা ভাউচার নেই।' : 'No contra entries this month.')}
                </div>
              ) : (
                (ledger?.vouchers || [])
                  .filter((v) => v.voucherType === 'Fund Transfer')
                  .map((v) => (
                    <div key={v.id} className="p-3.5 space-y-1 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-semibold text-blue-700 tabular-nums">{v.voucherNo}</span>
                          <span className="text-slate-500 ml-2 tabular-nums">{v.date}</span>
                        </div>
                        <span className="tabular-nums font-semibold text-sm text-slate-900">{fmtTk(v.amount)}</span>
                      </div>
                      <div className="font-medium text-slate-800">
                        {v.paymentMode} → {v.toMode}
                      </div>
                      <div className="text-slate-500">{v.description}</div>
                    </div>
                  ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Voucher / Date</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'রুট' : 'Route'}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(ledger?.vouchers || [])
                    .filter((v) => v.voucherType === 'Fund Transfer')
                    .map((v) => (
                      <tr key={v.id}>
                        <td className="px-4 py-2 text-xs tabular-nums">
                          <div className="font-semibold text-blue-700">{v.voucherNo}</div>
                          <div className="text-slate-500">{v.date}</div>
                        </td>
                        <td className="px-3 py-2 text-slate-800">
                          <div className="font-medium">
                            {v.paymentMode} → {v.toMode}
                          </div>
                          <div className="text-xs text-slate-500">{v.description}</div>
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums font-semibold text-slate-900">
                          {fmtTk(v.amount)}
                        </td>
                      </tr>
                    ))}
                  {(ledger?.vouchers || []).filter((v) => v.voucherType === 'Fund Transfer').length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-slate-400">
                        {loading ? (isBn ? 'লোড হচ্ছে...' : 'Loading...') : (isBn ? 'কোনো কন্ট্রা ভাউচার নেই।' : 'No contra entries this month.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. JOURNAL VOUCHER */}
      {screen === 'acc-v-journal' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveJournal}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm"
          >
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'নতুন জার্নাল সমন্বয়' : 'New Journal Adjustment'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'তারিখ' : 'Date'}</label>
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => {
                    setEntryDate(e.target.value);
                    setMonthKey(e.target.value.slice(0, 7));
                  }}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'প্রভাব (Effect)' : 'Ledger Effect'}</label>
                <select
                  value={journalEffect}
                  onChange={(e) =>
                    setJournalEffect(e.target.value as 'Expense' | 'Income' | 'Fund Transfer')
                  }
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="Expense">{isBn ? 'ব্যয় সমন্বয় (Expense)' : 'Expense Adjustment'}</option>
                  <option value="Income">{isBn ? 'আয় সমন্বয় (Income)' : 'Income Adjustment'}</option>
                  <option value="Fund Transfer">{isBn ? 'নিরপেক্ষ (Neutral)' : 'Neutral Adjustment'}</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'ডেবিট খাত (Debit Head)' : 'Debit Account Head'}</label>
              <select
                value={debitHeadId}
                onChange={(e) => setDebitHeadId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {accountsSetup.heads.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.code} · {h.name} ({h.type})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'ক্রেডিট খাত (Credit Head)' : 'Credit Account Head'}</label>
              <select
                value={creditHeadId}
                onChange={(e) => setCreditHeadId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {accountsSetup.heads.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.code} · {h.name} ({h.type})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'পরিমাণ (৳)' : 'Amount (৳)'}</label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={1}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'মাধ্যম' : 'Mode'}</label>
                <select
                  value={fromMode}
                  onChange={(e) => setFromMode(e.target.value as AccountPaymentMode)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'বিবরণ' : 'Narration'}</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={isBn ? 'সমন্বয়ের কারণ লিখুন' : 'Reason for journal adjustment'}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                {isBn ? 'জার্নাল পোস্ট করুন' : 'Post Journal Voucher'}
              </button>
            )}
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? 'এই মাসের জার্নাল ভাউচার' : 'Monthly Journal Vouchers'}
              </h3>
              <input
                type="month"
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs"
              />
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {(ledger?.vouchers || []).filter((v) => v.subType === 'Journal').length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {loading ? (isBn ? 'লোড হচ্ছে...' : 'Loading...') : (isBn ? 'কোনো জার্নাল ভাউচার নেই।' : 'No journal vouchers this month.')}
                </div>
              ) : (
                (ledger?.vouchers || [])
                  .filter((v) => v.subType === 'Journal')
                  .map((v) => (
                    <div key={v.id} className="p-3.5 space-y-1 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-semibold text-blue-700 tabular-nums">{v.voucherNo}</span>
                          <span className="text-slate-500 ml-2 tabular-nums">{v.date}</span>
                        </div>
                        <span className="tabular-nums font-semibold text-sm text-slate-900">{fmtTk(v.amount)}</span>
                      </div>
                      <div className="font-medium text-slate-900">{v.accountHeadName}</div>
                      <div className="text-slate-500">{v.description}</div>
                    </div>
                  ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">JV / Date</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'ডেবিট / ক্রেডিট' : 'Debit / Credit'}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(ledger?.vouchers || [])
                    .filter((v) => v.subType === 'Journal')
                    .map((v) => (
                      <tr key={v.id}>
                        <td className="px-4 py-2 text-xs tabular-nums">
                          <div className="font-semibold text-blue-700">{v.voucherNo}</div>
                          <div className="text-slate-500">{v.date}</div>
                        </td>
                        <td className="px-3 py-2 text-xs">
                          <div className="font-medium text-slate-900">{v.accountHeadName}</div>
                          <div className="text-slate-500">{v.description}</div>
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums font-semibold">{fmtTk(v.amount)}</td>
                      </tr>
                    ))}
                  {(ledger?.vouchers || []).filter((v) => v.subType === 'Journal').length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-slate-400">
                        {loading ? (isBn ? 'লোড হচ্ছে...' : 'Loading...') : (isBn ? 'কোনো জার্নাল ভাউচার নেই।' : 'No journal vouchers this month.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. VOUCHER DELETE */}
      {screen === 'acc-v-delete' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-auto">
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'মাস' : 'Month'}</label>
              <input
                type="month"
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value)}
                className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="w-full sm:flex-1 sm:min-w-[200px]">
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'খুঁজুন' : 'Search Voucher'}</label>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isBn ? 'ভাউচার নং, খাত বা বিবরণ...' : 'Voucher no, head, or description...'}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
          <div className="md:hidden divide-y divide-slate-100">
            {(ledger?.vouchers || [])
              .filter(
                (v) =>
                  !q ||
                  v.voucherNo.toLowerCase().includes(q) ||
                  v.accountHeadName.toLowerCase().includes(q) ||
                  v.description.toLowerCase().includes(q)
              )
              .map((v) => (
                <div key={v.id} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-semibold text-blue-700 tabular-nums">{v.voucherNo}</span>
                      <span className="text-slate-500 ml-2 tabular-nums">{v.date} · {v.subType || v.voucherType}</span>
                    </div>
                    <span className="tabular-nums font-semibold text-sm text-slate-900">{fmtTk(v.amount)}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">{v.accountHeadName}</div>
                      <div className="text-slate-500">{v.description}</div>
                    </div>
                    {canEdit && (
                      <div className="shrink-0">
                        {confirmDeleteId === v.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleDeleteVoucher(v.id)}
                              className="h-8 px-3 rounded-lg bg-rose-600 text-white text-xs font-medium"
                            >
                              {isBn ? 'নিশ্চিত' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs"
                            >
                              {isBn ? 'না' : 'Cancel'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(v.id)}
                            className="h-8 px-3 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> {isBn ? 'মুছুন' : 'Delete'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Voucher / Date</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'ধরন' : 'Type'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'খাত ও বিবরণ' : 'Head & Description'}</th>
                  <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                  {canEdit && <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'বাতিল' : 'Action'}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(ledger?.vouchers || [])
                  .filter(
                    (v) =>
                      !q ||
                      v.voucherNo.toLowerCase().includes(q) ||
                      v.accountHeadName.toLowerCase().includes(q) ||
                      v.description.toLowerCase().includes(q)
                  )
                  .map((v) => (
                    <tr key={v.id}>
                      <td className="px-4 py-2 text-xs tabular-nums">
                        <div className="font-semibold text-blue-700">{v.voucherNo}</div>
                        <div className="text-slate-500">{v.date}</div>
                      </td>
                      <td className="px-3 py-2 text-xs font-medium text-slate-700">
                        {v.subType || v.voucherType}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900">{v.accountHeadName}</div>
                        <div className="text-xs text-slate-500">{v.description}</div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmtTk(v.amount)}</td>
                      {canEdit && (
                        <td className="px-4 py-2 text-right whitespace-nowrap">
                          {confirmDeleteId === v.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleDeleteVoucher(v.id)}
                                className="h-7 px-2.5 rounded bg-rose-600 text-white text-xs font-medium"
                              >
                                {isBn ? 'নিশ্চিত' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-7 px-2 rounded border border-slate-300 text-xs"
                              >
                                {isBn ? 'না' : 'Cancel'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(v.id)}
                              className="h-7 px-2.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> {isBn ? 'মুছুন' : 'Delete'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. TRIAL BALANCE */}
      {screen === 'acc-rep-trial' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {institute.name} — {isBn ? 'ট্রায়াল ব্যালেন্স' : 'Trial Balance'} ({reportYear})
              </h3>
              <p className="text-xs text-slate-500">
                {trialTotals.debit === trialTotals.credit
                  ? isBn
                    ? 'ডেবিট ও ক্রেডিট সমান (Balanced)'
                    : 'Debit & Credit Balanced'
                  : isBn
                    ? `পার্থক্য: ${fmtTk(Math.abs(trialTotals.debit - trialTotals.credit))}`
                    : `Difference: ${fmtTk(Math.abs(trialTotals.debit - trialTotals.credit))}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <select
                value={reportYear}
                onChange={(e) => setReportYear(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                {masterConfig.academicYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `trial_balance_${reportYear}.csv`,
                    ['Account', 'Category', 'Debit', 'Credit'],
                    trialRows.map((r) => [r.label, r.category, r.debit, r.credit])
                  )
                }
                className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-medium inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1"
              >
                <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
              </button>
            </div>
          </div>
          <div className="md:hidden print:hidden divide-y divide-slate-100">
            {trialRows.map((r) => (
              <div key={r.label} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-slate-800">{r.label}</div>
                  <div className="text-slate-500">{r.category}</div>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  {r.debit > 0 && <div className="font-semibold text-slate-900">Dr {fmtTk(r.debit)}</div>}
                  {r.credit > 0 && <div className="font-semibold text-blue-700">Cr {fmtTk(r.credit)}</div>}
                </div>
              </div>
            ))}
            <div className="p-3.5 bg-blue-50/70 flex items-center justify-between text-xs font-bold text-blue-900">
              <span>{isBn ? 'সর্বমোট' : 'Total'}</span>
              <div className="text-right tabular-nums">
                <span>Dr {fmtTk(trialTotals.debit)}</span>
                <span className="ml-3">Cr {fmtTk(trialTotals.credit)}</span>
              </div>
            </div>
          </div>
          <div className="hidden md:block print:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'হিসাব খাত' : 'Account'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'শ্রেণি' : 'Category'}</th>
                  <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'ডেবিট (Dr)' : 'Debit (Dr)'}</th>
                  <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'ক্রেডিট (Cr)' : 'Credit (Cr)'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trialRows.map((r) => (
                  <tr key={r.label}>
                    <td className="px-4 py-2 font-medium text-slate-800">{r.label}</td>
                    <td className="px-3 py-2 text-xs text-slate-500">{r.category}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{r.debit > 0 ? fmtTk(r.debit) : '—'}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{r.credit > 0 ? fmtTk(r.credit) : '—'}</td>
                  </tr>
                ))}
                <tr className="bg-blue-50/70 font-bold text-blue-900">
                  <td colSpan={2} className="px-4 py-2.5 text-right">{isBn ? 'সর্বমোট' : 'Total'}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{fmtTk(trialTotals.debit)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{fmtTk(trialTotals.credit)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. ACCOUNT BOOK */}
      {screen === 'acc-rep-book' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-end justify-between gap-3 print:hidden">
            <div className="flex flex-wrap items-end gap-3 w-full sm:w-auto">
              <div className="w-full sm:w-auto">
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'বছর' : 'Year'}</label>
                <select
                  value={reportYear}
                  onChange={(e) => setReportYear(e.target.value)}
                  className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {masterConfig.academicYears.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
              <div className="w-full sm:w-auto">
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'অ্যাকাউন্ট / খাত' : 'Account / Head'}</label>
                <select
                  value={bookAccountKey}
                  onChange={(e) => setBookAccountKey(e.target.value)}
                  className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white sm:min-w-[230px]"
                >
                  <optgroup label={isBn ? 'ক্যাশ / ব্যাংক বুক' : 'Cash / Bank Books'}>
                    <option value="mode:Cash">Cash Book</option>
                    <option value="mode:Bank">Bank Book</option>
                    <option value="mode:Mobile Banking">Mobile Banking Book</option>
                  </optgroup>
                  <optgroup label={isBn ? 'হিসাব খাত (COA)' : 'Account Heads'}>
                    {accountsSetup.heads.map((h) => (
                      <option key={h.id} value={`head:${h.id}`}>
                        {h.code} · {h.name} ({h.type})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3.5 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
            </button>
          </div>
          <div className="md:hidden print:hidden divide-y divide-slate-100">
            {bookRows.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-400">
                {isBn ? 'এই অ্যাকাউন্টে কোনো লেনদেন নেই।' : 'No entries found for this account.'}
              </div>
            ) : (
              bookRows.map((r) => (
                <div key={r.id} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-semibold text-blue-700 tabular-nums">{r.voucherNo}</span>
                      <span className="text-slate-500 ml-2 tabular-nums">{r.date}</span>
                    </div>
                    <span className="tabular-nums font-semibold text-slate-900">
                      {isBn ? 'জের:' : 'Bal:'} {fmtTk(r.balance)}
                    </span>
                  </div>
                  <div className="text-slate-800">{r.particulars}</div>
                  <div className="flex gap-4 tabular-nums">
                    {r.debit > 0 && <span className="text-emerald-700 font-medium">Dr {fmtTk(r.debit)}</span>}
                    {r.credit > 0 && <span className="text-rose-700 font-medium">Cr {fmtTk(r.credit)}</span>}
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block print:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'তারিখ / নং' : 'Date / Voucher'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'বিবরণ' : 'Particulars'}</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Dr</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Cr</th>
                  <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'জের (Balance)' : 'Balance'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      {isBn ? 'এই অ্যাকাউন্টে কোনো লেনদেন নেই।' : 'No entries found for this account.'}
                    </td>
                  </tr>
                ) : (
                  bookRows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2 text-xs tabular-nums">
                        <div className="font-semibold text-blue-700">{r.voucherNo}</div>
                        <div className="text-slate-500">{r.date}</div>
                      </td>
                      <td className="px-3 py-2 text-slate-800 text-xs">{r.particulars}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-700">
                        {r.debit > 0 ? fmtTk(r.debit) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-rose-700">
                        {r.credit > 0 ? fmtTk(r.credit) : '—'}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums font-semibold text-slate-900">
                        {fmtTk(r.balance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. TRANSACTION REPORT: VOUCHER WISE */}
      {screen === 'acc-tx-voucher' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-end gap-3 print:hidden">
            <div className="w-[calc(50%-0.375rem)] sm:w-auto">
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'বছর' : 'Year'}</label>
              <select
                value={reportYear}
                onChange={(e) => setReportYear(e.target.value)}
                className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {masterConfig.academicYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div className="w-[calc(50%-0.375rem)] sm:w-auto">
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'ধরন' : 'Type'}</label>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
                className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="all">{isBn ? 'সব ধরন' : 'All Types'}</option>
                <option value="Income">{isBn ? 'রিসিপ্ট / আয়' : 'Receipt / Income'}</option>
                <option value="Expense">{isBn ? 'পেমেন্ট / ব্যয়' : 'Payment / Expense'}</option>
                <option value="Fund Transfer">{isBn ? 'কন্ট্রা / ট্রান্সফার' : 'Contra / Transfer'}</option>
              </select>
            </div>
            <div className="w-full sm:flex-1 sm:min-w-[180px]">
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'খুঁজুন' : 'Search'}</label>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isBn ? 'ভাউচার নং বা খাত...' : 'Voucher no or head...'}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3.5 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1"
            >
              <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
            </button>
          </div>
          <div className="md:hidden print:hidden divide-y divide-slate-100">
            {allYearVouchers
              .filter(
                (v) =>
                  (typeFilter === 'all' || v.voucherType === typeFilter) &&
                  (!q ||
                    v.voucherNo.toLowerCase().includes(q) ||
                    v.accountHeadName.toLowerCase().includes(q))
              )
              .map((v) => (
                <div key={v.id} className="p-3.5 space-y-1 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-semibold text-blue-700 tabular-nums">{v.voucherNo}</span>
                      <span className="text-slate-500 ml-2 tabular-nums">{v.date}</span>
                    </div>
                    <span
                      className={`tabular-nums font-semibold text-sm ${
                        v.voucherType === 'Income'
                          ? 'text-emerald-700'
                          : v.voucherType === 'Expense'
                            ? 'text-rose-700'
                            : 'text-slate-800'
                      }`}
                    >
                      {fmtTk(v.amount)}
                    </span>
                  </div>
                  <div className="font-medium text-slate-900">{v.accountHeadName}</div>
                  <div className="text-slate-500">
                    {v.subType || v.voucherType} · {v.paymentMode}
                  </div>
                </div>
              ))}
          </div>
          <div className="hidden md:block print:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Voucher / Date</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'ধরন' : 'Type'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'খাত' : 'Account Head'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'মাধ্যম' : 'Mode'}</th>
                  <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allYearVouchers
                  .filter(
                    (v) =>
                      (typeFilter === 'all' || v.voucherType === typeFilter) &&
                      (!q ||
                        v.voucherNo.toLowerCase().includes(q) ||
                        v.accountHeadName.toLowerCase().includes(q))
                  )
                  .map((v) => (
                    <tr key={v.id}>
                      <td className="px-4 py-2 text-xs tabular-nums">
                        <div className="font-semibold text-blue-700">{v.voucherNo}</div>
                        <div className="text-slate-500">{v.date}</div>
                      </td>
                      <td className="px-3 py-2 text-xs font-medium text-slate-700">
                        {v.subType || v.voucherType}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900">{v.accountHeadName}</td>
                      <td className="px-3 py-2 text-xs text-slate-600">{v.paymentMode}</td>
                      <td
                        className={`px-4 py-2 text-right tabular-nums font-semibold ${
                          v.voucherType === 'Income'
                            ? 'text-emerald-700'
                            : v.voucherType === 'Expense'
                              ? 'text-rose-700'
                              : 'text-slate-800'
                        }`}
                      >
                        {fmtTk(v.amount)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7. TRANSACTION REPORT: USER WISE */}
      {screen === 'acc-tx-user' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'ইউজার ভিত্তিক লেনদেন সারসংক্ষেপ' : 'User Wise Summary'} ({reportYear})
            </h3>
            <div className="flex items-center gap-2 print:hidden">
              <select
                value={reportYear}
                onChange={(e) => setReportYear(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                {masterConfig.academicYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1"
              >
                <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
              </button>
            </div>
          </div>
          <div className="md:hidden print:hidden divide-y divide-slate-100">
            {userWiseRows.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-400">
                {isBn ? 'কোনো লেনদেন পাওয়া যায়নি।' : 'No transactions found for this year.'}
              </div>
            ) : (
              userWiseRows.map((u) => (
                <div key={u.uid} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-900">{u.name}</span>
                    <span className="text-slate-500 tabular-nums">
                      {u.count} {isBn ? 'টি ভাউচার' : 'vouchers'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 bg-slate-50 rounded-lg p-2 tabular-nums">
                    <div>
                      <div className="text-slate-500">{isBn ? 'আয়' : 'Income'}</div>
                      <div className="font-semibold text-emerald-700">{fmtTk(u.income)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">{isBn ? 'ব্যয়' : 'Expense'}</div>
                      <div className="font-semibold text-rose-700">{fmtTk(u.expense)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">{isBn ? 'ট্রান্সফার' : 'Transfer'}</div>
                      <div className="font-semibold text-blue-700">{fmtTk(u.transfer)}</div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block print:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'ইউজার' : 'User'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'ভাউচার সংখ্যা' : 'Vouchers'}</th>
                  <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'মোট আয়' : 'Income'}</th>
                  <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'মোট ব্যয়' : 'Expense'}</th>
                  <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'ট্রান্সফার' : 'Transfer'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {userWiseRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      {isBn ? 'কোনো লেনদেন পাওয়া যায়নি।' : 'No transactions found for this year.'}
                    </td>
                  </tr>
                ) : (
                  userWiseRows.map((u) => (
                    <tr key={u.uid}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{u.name}</td>
                      <td className="px-3 py-2.5 text-center tabular-nums">{u.count}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 font-medium">
                        {fmtTk(u.income)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-rose-700 font-medium">
                        {fmtTk(u.expense)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-blue-700 font-medium">
                        {fmtTk(u.transfer)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 8. TRANSACTION REPORT: FUND TRANSFER */}
      {screen === 'acc-tx-transfer' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'ফান্ড ট্রান্সফার ও কন্ট্রা ইতিহাস' : 'Fund Transfer Log'} ({reportYear})
            </h3>
            <div className="flex items-center gap-2 print:hidden">
              <select
                value={reportYear}
                onChange={(e) => setReportYear(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                {masterConfig.academicYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1"
              >
                <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
              </button>
            </div>
          </div>
          <div className="md:hidden print:hidden divide-y divide-slate-100">
            {transferVouchers.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-400">
                {isBn ? 'কোনো ফান্ড ট্রান্সফার পাওয়া যায়নি।' : 'No fund transfers recorded this year.'}
              </div>
            ) : (
              transferVouchers.map((v) => (
                <div key={v.id} className="p-3.5 space-y-1 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-semibold text-blue-700 tabular-nums">{v.voucherNo}</span>
                      <span className="text-slate-500 ml-2 tabular-nums">{v.date}</span>
                    </div>
                    <span className="tabular-nums font-semibold text-sm text-blue-700">{fmtTk(v.amount)}</span>
                  </div>
                  <div className="font-medium text-slate-900">
                    {v.paymentMode} → {v.toMode || '—'}
                  </div>
                  <div className="text-slate-600">{v.description}</div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block print:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Voucher / Date</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'উৎস → গন্তব্য' : 'From → To'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'বিবরণ' : 'Narration'}</th>
                  <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transferVouchers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                      {isBn ? 'কোনো ফান্ড ট্রান্সফার পাওয়া যায়নি।' : 'No fund transfers recorded this year.'}
                    </td>
                  </tr>
                ) : (
                  transferVouchers.map((v) => (
                    <tr key={v.id}>
                      <td className="px-4 py-2 text-xs tabular-nums">
                        <div className="font-semibold text-blue-700">{v.voucherNo}</div>
                        <div className="text-slate-500">{v.date}</div>
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {v.paymentMode} → {v.toMode || '—'}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600">{v.description}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-semibold text-blue-700">
                        {fmtTk(v.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
