import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  Landmark,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  getAccountLedger,
  getCurrentMonthKey,
  loadAllFeeLedgers,
  loadMonthlyAccountLedgersForYear,
  saveAccountLedgerVouchers,
  saveAccountsSetup,
} from '../services/financeService';
import { getPayrollSheet } from '../services/hrService';
import { useLanguage } from '../lib/i18n';
import type {
  AcademicMasterPayload,
  AccountHeadItem,
  AccountHeadType,
  AccountLedgerDoc,
  AccountPaymentMode,
  AccountsSetupPayload,
  AccountVoucherRecord,
  Institute,
  VoucherType,
} from '../types/portal';

interface AccountsManagerProps {
  mode: 'acc-voucher' | 'acc-reports';
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  accountsSetup: AccountsSetupPayload;
  onAccountsSetupUpdated: (nextSetup: AccountsSetupPayload) => void;
  onGoReports: () => void;
  onGoVouchers: () => void;
  initialVoucherType?: VoucherType;
  initialReportSection?: 'all' | 'balance' | 'income' | 'cashflow';
}

function getTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export const AccountsManager: React.FC<AccountsManagerProps> = ({
  mode,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  accountsSetup,
  onAccountsSetupUpdated,
  onGoReports,
  onGoVouchers,
  initialVoucherType,
  initialReportSection = 'all',
}) => {
  const { tx } = useLanguage();
  const [subTab, setSubTab] = useState<'vouchers' | 'coa'>('vouchers');
  const [reportSection, setReportSection] = useState<'all' | 'balance' | 'income' | 'cashflow'>(
    initialReportSection
  );
  useEffect(() => {
    setReportSection(initialReportSection);
  }, [initialReportSection]);
  const [monthKey, setMonthKey] = useState<string>(getCurrentMonthKey);
  const [ledger, setLedger] = useState<AccountLedgerDoc | null>(null);
  const [loadingLedger, setLoadingLedger] = useState(false);

  // Voucher Form State
  const [voucherType, setVoucherType] = useState<VoucherType>(initialVoucherType || 'Income');
  useEffect(() => {
    if (initialVoucherType) {
      setVoucherType(initialVoucherType);
      setSubTab('vouchers');
    }
  }, [initialVoucherType]);
  const [voucherDate, setVoucherDate] = useState(getTodayStr);
  const [accountHeadId, setAccountHeadId] = useState(accountsSetup.heads[0]?.id || '');
  const [paymentMode, setPaymentMode] = useState<AccountPaymentMode>('Cash');
  const [toMode, setToMode] = useState<AccountPaymentMode>('Bank');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [printableVoucher, setPrintableVoucher] = useState<AccountVoucherRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Chart of Accounts State
  const [openingCash, setOpeningCash] = useState(String(accountsSetup.openingCashBalance || 0));
  const [openingBank, setOpeningBank] = useState(String(accountsSetup.openingBankBalance || 0));
  const [newHeadCode, setNewHeadCode] = useState('');
  const [newHeadName, setNewHeadName] = useState('');
  const [newHeadType, setNewHeadType] = useState<AccountHeadType>('Expense');

  // Annual Reports State
  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
  const [reportYear, setReportYear] = useState(defaultYear);
  const [yearLedgers, setYearLedgers] = useState<AccountLedgerDoc[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);

  const [saving, setSaving] = useState(false);
  const [syncingOps, setSyncingOps] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const filteredHeads = useMemo(() => {
    if (voucherType === 'Fund Transfer') return [];
    return accountsSetup.heads.filter((h) => h.active && h.type === voucherType);
  }, [accountsSetup.heads, voucherType]);

  useEffect(() => {
    if (filteredHeads.length > 0 && !filteredHeads.some((h) => h.id === accountHeadId)) {
      setAccountHeadId(filteredHeads[0].id);
    }
  }, [filteredHeads, accountHeadId]);

  useEffect(() => {
    if (mode !== 'acc-voucher') return;
    let cancelled = false;
    setLoadingLedger(true);
    setFeedback(null);
    getAccountLedger(institute.id, monthKey)
      .then((docData) => {
        if (!cancelled) setLedger(docData);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load account ledger.',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLedger(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, monthKey]);

  useEffect(() => {
    if (mode !== 'acc-reports') return;
    let cancelled = false;
    setLoadingReports(true);
    loadMonthlyAccountLedgersForYear(institute.id, reportYear)
      .then((docs) => {
        if (!cancelled) setYearLedgers(docs);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load annual financial statements.',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingReports(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, reportYear]);

  const handleAddVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !ledger) return;
    const amt = Math.round(Number(amount) || 0);
    if (amt <= 0) {
      setFeedback({ type: 'error', text: 'Enter an amount greater than ৳0.' });
      return;
    }
    if (voucherType === 'Fund Transfer' && paymentMode === toMode) {
      setFeedback({ type: 'error', text: 'Source and destination accounts must differ.' });
      return;
    }

    const head = filteredHeads.find((h) => h.id === accountHeadId);
    const vNo = `VCH-${monthKey.replace('-', '')}-${String(ledger.vouchers.length + 1).padStart(
      3,
      '0'
    )}`;
    const newVoucher: AccountVoucherRecord = {
      id: `vch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      voucherNo: vNo,
      date: voucherDate,
      voucherType,
      accountHeadId: voucherType === 'Fund Transfer' ? 'transfer' : head?.id || 'general',
      accountHeadName:
        voucherType === 'Fund Transfer'
          ? `Transfer (${paymentMode} → ${toMode})`
          : head?.name || 'General Account',
      paymentMode,
      toMode: voucherType === 'Fund Transfer' ? toMode : '',
      amount: amt,
      description: description.trim() || `${voucherType} entry`,
      reference: reference.trim(),
      createdByUid: currentUid,
    };

    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveAccountLedgerVouchers(institute.id, currentUid, monthKey, [
        newVoucher,
        ...ledger.vouchers,
      ]);
      setLedger(saved);
      setAmount('');
      setDescription('');
      setReference('');
      setFeedback({
        type: 'success',
        text: tx(
          `Posted voucher ${vNo} (৳${amt.toLocaleString('en-US')}).`,
          `ভাউচার ${vNo} (৳${amt.toLocaleString('en-US')}) পোস্ট করা হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : tx('Unable to save voucher.', 'ভাউচার সংরক্ষণ করা যায়নি।'),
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
      const next = ledger.vouchers.filter((v) => v.id !== voucherId);
      const saved = await saveAccountLedgerVouchers(institute.id, currentUid, monthKey, next);
      setLedger(saved);
      setConfirmDeleteId(null);
      setFeedback({ type: 'success', text: 'Voucher removed from monthly ledger.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete voucher.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSyncOperationalTotals = async () => {
    if (!canEdit || !ledger) return;
    setSyncingOps(true);
    setFeedback(null);
    try {
      const [feeLedgers, payrollSheet] = await Promise.all([
        loadAllFeeLedgers(institute.id),
        getPayrollSheet(institute.id, monthKey),
      ]);

      let feeSum = 0;
      for (const fl of feeLedgers) {
        feeSum += Number(fl.monthTotals?.[monthKey] || 0);
      }
      const salarySum = Number(payrollSheet?.totalPaid || 0);

      let nextVouchers = ledger.vouchers.filter(
        (v) => v.reference !== 'AUTO-FEES' && v.reference !== 'AUTO-PAYROLL'
      );

      if (feeSum > 0) {
        nextVouchers = [
          {
            id: `vch_sync_fee_${monthKey}`,
            voucherNo: `FEE-${monthKey.replace('-', '')}`,
            date: `${monthKey}-28`,
            voucherType: 'Income',
            accountHeadId: 'ach-fee',
            accountHeadName: 'Student Tuition & Fee Collection',
            paymentMode: 'Cash',
            toMode: '',
            amount: Math.round(feeSum),
            description: `Synced monthly fee collections (${monthKey})`,
            reference: 'AUTO-FEES',
            createdByUid: currentUid,
          },
          ...nextVouchers,
        ];
      }

      if (salarySum > 0) {
        nextVouchers = [
          {
            id: `vch_sync_pay_${monthKey}`,
            voucherNo: `PAY-${monthKey.replace('-', '')}`,
            date: `${monthKey}-28`,
            voucherType: 'Expense',
            accountHeadId: 'ach-sal',
            accountHeadName: 'Staff Salary & Allowances',
            paymentMode: 'Bank',
            toMode: '',
            amount: Math.round(salarySum),
            description: `Synced paid staff payroll (${monthKey})`,
            reference: 'AUTO-PAYROLL',
            createdByUid: currentUid,
          },
          ...nextVouchers,
        ];
      }

      const saved = await saveAccountLedgerVouchers(institute.id, currentUid, monthKey, nextVouchers);
      setLedger(saved);
      setFeedback({
        type: 'success',
        text: `Synced ${monthKey}: Fee Income ৳${Math.round(feeSum).toLocaleString('en-US')} · Staff Payroll Expense ৳${Math.round(salarySum).toLocaleString('en-US')}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to sync operational totals.',
      });
    } finally {
      setSyncingOps(false);
    }
  };

  const handleSaveOpeningAndHeads = async (nextHeads: AccountHeadItem[], msg: string) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload: AccountsSetupPayload = {
        heads: nextHeads,
        openingCashBalance: Math.max(0, Math.round(Number(openingCash) || 0)),
        openingBankBalance: Math.max(0, Math.round(Number(openingBank) || 0)),
      };
      const saved = await saveAccountsSetup(institute.id, currentUid, payload);
      onAccountsSetupUpdated(saved);
      setFeedback({ type: 'success', text: msg });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save chart of accounts.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddAccountHead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHeadName.trim() || !newHeadCode.trim()) return;
    const item: AccountHeadItem = {
      id: `ach-${Date.now().toString(36)}`,
      code: newHeadCode.trim(),
      name: newHeadName.trim(),
      type: newHeadType,
      active: true,
    };
    setNewHeadCode('');
    setNewHeadName('');
    await handleSaveOpeningAndHeads(
      [...accountsSetup.heads, item],
      `Added account head ${item.code} · ${item.name}.`
    );
  };

  // Financial Statement Computations (mode === 'acc-reports')
  const annualStats = useMemo(() => {
    const openingTotal =
      Number(accountsSetup.openingCashBalance || 0) + Number(accountsSetup.openingBankBalance || 0);
    let ytdIncome = 0;
    let ytdExpense = 0;
    let cashNet = Number(accountsSetup.openingCashBalance || 0);
    let bankNet = Number(accountsSetup.openingBankBalance || 0);
    let mobileNet = 0;

    const headTotals = new Map<string, { name: string; type: 'Income' | 'Expense'; total: number }>();
    let runningBalance = openingTotal;

    const monthlyRows = yearLedgers.map((l) => {
      ytdIncome += l.totalIncome;
      ytdExpense += l.totalExpense;
      runningBalance += l.netBalance;

      for (const v of l.vouchers || []) {
        if (v.voucherType === 'Income') {
          if (v.paymentMode === 'Cash') cashNet += v.amount;
          else if (v.paymentMode === 'Bank') bankNet += v.amount;
          else mobileNet += v.amount;
          const prev = headTotals.get(v.accountHeadId) || {
            name: v.accountHeadName,
            type: 'Income',
            total: 0,
          };
          prev.total += v.amount;
          headTotals.set(v.accountHeadId, prev);
        } else if (v.voucherType === 'Expense') {
          if (v.paymentMode === 'Cash') cashNet -= v.amount;
          else if (v.paymentMode === 'Bank') bankNet -= v.amount;
          else mobileNet -= v.amount;
          const prev = headTotals.get(v.accountHeadId) || {
            name: v.accountHeadName,
            type: 'Expense',
            total: 0,
          };
          prev.total += v.amount;
          headTotals.set(v.accountHeadId, prev);
        } else if (v.voucherType === 'Fund Transfer') {
          if (v.paymentMode === 'Cash') cashNet -= v.amount;
          else if (v.paymentMode === 'Bank') bankNet -= v.amount;
          else mobileNet -= v.amount;

          if (v.toMode === 'Cash') cashNet += v.amount;
          else if (v.toMode === 'Bank') bankNet += v.amount;
          else mobileNet += v.amount;
        }
      }

      return {
        monthLabel: l.monthLabel,
        income: l.totalIncome,
        expense: l.totalExpense,
        net: l.netBalance,
        closing: runningBalance,
      };
    });

    return {
      openingTotal,
      ytdIncome,
      ytdExpense,
      netSurplus: ytdIncome - ytdExpense,
      closingTotal: openingTotal + (ytdIncome - ytdExpense),
      cashNet,
      bankNet,
      mobileNet,
      monthlyRows,
      headBreakdown: Array.from(headTotals.values()),
    };
  }, [yearLedgers, accountsSetup]);

  const exportCashFlowCsv = () => {
    const headers = ['Month', 'Total Income (BDT)', 'Total Expense (BDT)', 'Net Cash Flow', 'Closing Balance'];
    const rows = annualStats.monthlyRows.map((r) =>
      [r.monthLabel, String(r.income), String(r.expense), String(r.net), String(r.closing)].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${institute.code}_cash_flow_${reportYear}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // -------------------------------------------------------------------------
  // MODE 1: VOUCHERS & FUND TRANSFERS
  // -------------------------------------------------------------------------
  if (mode === 'acc-voucher') {
    return (
      <div className="space-y-5">
        <div className={printableVoucher ? 'print:hidden space-y-5' : 'space-y-5'}>
          {feedback && (
            <div
              className={`ip-anim-toast px-4 py-3 rounded-xl border text-xs flex items-center gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-base font-bold text-slate-900">
                {tx('Vouchers & Fund Transfer', 'ভাউচার ও ফান্ড ট্রান্সফার')}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {tx(
                  'Record income, expense, and cash/bank transfers, or sync fee & payroll totals.',
                  'আয়, ব্যয় এবং ক্যাশ/ব্যাংক ট্রান্সফার লিখুন, অথবা ফি ও বেতন হিসাব সিঙ্ক করুন।'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap max-w-full rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setSubTab('vouchers')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    subTab === 'vouchers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {tx('Monthly Vouchers', 'মাসিক ভাউচার')}
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('coa')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    subTab === 'coa' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {tx('Chart of Accounts', 'চার্ট অব অ্যাকাউন্টস')}
                </button>
              </div>
              <button
                type="button"
                onClick={onGoReports}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#1e3a8a] hover:bg-[#172e6e] rounded-lg"
              >
                {tx('Financial Reports', 'আর্থিক রিপোর্ট')}
              </button>
            </div>
          </div>

          {subTab === 'vouchers' ? (
            <>
              {/* Month & Summary Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                <div className="col-span-2 sm:col-span-1 bg-white border border-slate-200 rounded-xl p-4">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {tx('Accounting Month', 'হিসাবের মাস')}
                  </label>
                  <input
                    type="month"
                    value={monthKey}
                    onChange={(e) => setMonthKey(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg font-mono-num bg-white"
                  />
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-[11px] text-slate-500 flex items-center justify-between">
                    <span>{tx('Month Income', 'মাসিক আয়')}</span>
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                  </div>
                  <div className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">
                    ৳{(ledger?.totalIncome || 0).toLocaleString('en-US')}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-[11px] text-slate-500 flex items-center justify-between">
                    <span>{tx('Month Expense', 'মাসিক ব্যয়')}</span>
                    <TrendingDown className="w-3.5 h-3.5 text-rose-600" />
                  </div>
                  <div className="text-xl font-bold text-rose-700 mt-1 tabular-nums">
                    ৳{(ledger?.totalExpense || 0).toLocaleString('en-US')}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-1 bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-[11px] text-slate-500">{tx('Month Net Cash Flow', 'নিট নগদ প্রবাহ')}</div>
                  <div
                    className={`text-xl font-bold mt-1 tabular-nums ${
                      (ledger?.netBalance || 0) >= 0 ? 'text-[#2563eb]' : 'text-rose-700'
                    }`}
                  >
                    ৳{(ledger?.netBalance || 0).toLocaleString('en-US')}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {canEdit && (
                  <form
                    onSubmit={handleAddVoucher}
                    className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 self-start"
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-slate-900">
                        {tx('New Voucher Entry', 'নতুন ভাউচার এন্ট্রি')}
                      </h2>
                      <button
                        type="button"
                        disabled={syncingOps || loadingLedger}
                        onClick={handleSyncOperationalTotals}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563eb] hover:underline disabled:opacity-50"
                        title={tx(
                          "Sync this month's collected student fees and paid payroll into ledger",
                          'এই মাসের আদায়কৃত ফি ও প্রদত্ত বেতন লেজারে সিঙ্ক করুন'
                        )}
                      >
                        <RefreshCw className={`w-3 h-3 ${syncingOps ? 'animate-spin' : ''}`} />
                        <span>{tx('Sync Fees & Payroll', 'ফি ও বেতন সিঙ্ক')}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                      {(['Income', 'Expense', 'Fund Transfer'] as VoucherType[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setVoucherType(t)}
                          className={`py-1.5 text-[11px] font-semibold rounded-md transition-colors ${
                            voucherType === t
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {t === 'Income'
                            ? tx('Income', 'আয়')
                            : t === 'Expense'
                              ? tx('Expense', 'ব্যয়')
                              : tx('Transfer', 'ট্রান্সফার')}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {tx('Date', 'তারিখ')}
                        </label>
                        <input
                          type="date"
                          value={voucherDate}
                          onChange={(e) => setVoucherDate(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {tx('Amount (৳) *', 'পরিমাণ (৳) *')}
                        </label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={1}
                          required
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          placeholder="0"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                        />
                      </div>
                    </div>

                    {voucherType !== 'Fund Transfer' ? (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {tx('Account Head', 'অ্যাকাউন্ট খাত')}
                        </label>
                        <select
                          value={accountHeadId}
                          onChange={(e) => setAccountHeadId(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          {filteredHeads.map((h) => (
                            <option key={h.id} value={h.id}>
                              {h.code} · {h.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {voucherType === 'Fund Transfer'
                            ? tx('From Account', 'প্রেরক অ্যাকাউন্ট')
                            : tx('Payment Mode', 'পেমেন্ট মাধ্যম')}
                        </label>
                        <select
                          value={paymentMode}
                          onChange={(e) => setPaymentMode(e.target.value as AccountPaymentMode)}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="Cash">{tx('Cash', 'নগদ (Cash)')}</option>
                          <option value="Bank">{tx('Bank', 'ব্যাংক')}</option>
                          <option value="Mobile Banking">{tx('Mobile Banking', 'মোবাইল ব্যাংকিং')}</option>
                        </select>
                      </div>
                      {voucherType === 'Fund Transfer' ? (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {tx('To Account', 'প্রাপক অ্যাকাউন্ট')}
                          </label>
                          <select
                            value={toMode}
                            onChange={(e) => setToMode(e.target.value as AccountPaymentMode)}
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                          >
                            <option value="Cash">{tx('Cash', 'নগদ (Cash)')}</option>
                            <option value="Bank">{tx('Bank', 'ব্যাংক')}</option>
                            <option value="Mobile Banking">{tx('Mobile Banking', 'মোবাইল ব্যাংকিং')}</option>
                          </select>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {tx('Reference No', 'রেফারেন্স নং')}
                          </label>
                          <input
                            type="text"
                            value={reference}
                            onChange={(e) => setReference(e.target.value)}
                            placeholder={tx('Cheque / Memo #', 'চেক / মেমো নং')}
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                          />
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {tx('Description / Particulars', 'বিবরণ')}
                      </label>
                      <input
                        type="text"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder={tx('Details of transaction', 'লেনদেনের বিবরণ লিখুন')}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={saving || loadingLedger}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {saving
                          ? tx('Posting...', 'পোস্ট হচ্ছে...')
                          : tx(`Post ${voucherType} Voucher`, 'ভাউচার সংরক্ষণ করুন')}
                      </span>
                    </button>
                  </form>
                )}

                <div
                  className={`${
                    canEdit ? 'lg:col-span-8' : 'lg:col-span-12'
                  } bg-white border border-slate-200 rounded-xl overflow-hidden`}
                >
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">
                      {tx('Voucher Register', 'ভাউচার রেজিস্টার')} ({monthKey})
                    </h2>
                    <span className="text-xs text-slate-500 font-mono-num">
                      {(ledger?.vouchers.length || 0).toLocaleString('en-US')}{' '}
                      {tx('entries', 'টি এন্ট্রি')}
                    </span>
                  </div>

                  {loadingLedger ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      {tx('Loading vouchers...', 'ভাউচার লোড হচ্ছে...')}
                    </div>
                  ) : !ledger || ledger.vouchers.length === 0 ? (
                    <div className="p-8 text-center space-y-3">
                      <BookOpen className="w-7 h-7 text-slate-400 mx-auto" />
                      <div className="text-xs text-slate-600">
                        {tx(
                          `No vouchers recorded for ${monthKey} yet.`,
                          `${monthKey} মাসের জন্য এখনো কোনো ভাউচার লেখা হয়নি।`
                        )}
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={handleSyncOperationalTotals}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] rounded-lg"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>{tx('Sync Fee & Payroll Totals', 'ফি ও বেতন হিসাব সিঙ্ক করুন')}</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="md:hidden divide-y divide-slate-100">
                        {ledger.vouchers.map((v) => (
                          <div key={v.id} className="p-3.5 space-y-2 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono-num font-semibold text-slate-900">{v.voucherNo}</span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                      v.voucherType === 'Income'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : v.voucherType === 'Expense'
                                          ? 'bg-rose-50 text-rose-700'
                                          : 'bg-blue-50 text-[#1e3a8a]'
                                    }`}
                                  >
                                    {v.voucherType === 'Income'
                                      ? tx('Income', 'আয়')
                                      : v.voucherType === 'Expense'
                                        ? tx('Expense', 'ব্যয়')
                                        : tx('Transfer', 'ট্রান্সফার')}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                                  {v.date} ·{' '}
                                  {v.voucherType === 'Fund Transfer'
                                    ? `${v.paymentMode} → ${v.toMode}`
                                    : v.paymentMode}
                                </div>
                              </div>
                              <span className="font-mono-num font-bold text-sm text-slate-900 shrink-0">
                                ৳{v.amount.toLocaleString('en-US')}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-medium text-slate-900 truncate">{v.accountHeadName}</div>
                                <div className="text-[11px] text-slate-500 truncate">{v.description}</div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setPrintableVoucher(v)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-[#2563eb] font-semibold"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>{tx('Voucher', 'ভাউচার')}</span>
                                </button>
                                {canEdit &&
                                  (confirmDeleteId === v.id ? (
                                    <span className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteVoucher(v.id)}
                                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
                                      >
                                        {tx('Confirm', 'নিশ্চিত')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="px-2 py-1.5 rounded-lg border border-slate-200 text-slate-600"
                                      >
                                        {tx('Cancel', 'বাতিল')}
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(v.id)}
                                      className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  ))}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                              <th className="py-2.5 px-4">{tx('Voucher #', 'ভাউচার নং')}</th>
                              <th className="py-2.5 px-3">{tx('Date', 'তারিখ')}</th>
                              <th className="py-2.5 px-3">{tx('Type / Mode', 'ধরন / মাধ্যম')}</th>
                              <th className="py-2.5 px-3">{tx('Particulars', 'বিবরণ')}</th>
                              <th className="py-2.5 px-3 text-right">{tx('Amount', 'পরিমাণ')}</th>
                              <th className="py-2.5 px-4 text-right">{tx('Actions', 'কার্যক্রম')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {ledger.vouchers.map((v) => (
                              <tr key={v.id} className="hover:bg-slate-50/70">
                                <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">
                                  {v.voucherNo}
                                </td>
                                <td className="py-2.5 px-3 font-mono-num text-slate-600">{v.date}</td>
                                <td className="py-2.5 px-3">
                                  <div
                                    className={`font-semibold ${
                                      v.voucherType === 'Income'
                                        ? 'text-emerald-700'
                                        : v.voucherType === 'Expense'
                                        ? 'text-rose-700'
                                        : 'text-[#1e3a8a]'
                                    }`}
                                  >
                                    {v.voucherType === 'Income'
                                      ? tx('Income', 'আয়')
                                      : v.voucherType === 'Expense'
                                        ? tx('Expense', 'ব্যয়')
                                        : tx('Fund Transfer', 'ফান্ড ট্রান্সফার')}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {v.voucherType === 'Fund Transfer'
                                      ? `${v.paymentMode} → ${v.toMode}`
                                      : v.paymentMode}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="font-medium text-slate-900">{v.accountHeadName}</div>
                                  <div className="text-[11px] text-slate-500">{v.description}</div>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                                  ৳{v.amount.toLocaleString('en-US')}
                                </td>
                                <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                  <span className="inline-flex items-center gap-2.5">
                                    <button
                                      type="button"
                                      onClick={() => setPrintableVoucher(v)}
                                      className="inline-flex items-center gap-1 text-[#2563eb] hover:underline font-semibold"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      <span>{tx('Voucher', 'ভাউচার')}</span>
                                    </button>
                                    {canEdit &&
                                      (confirmDeleteId === v.id ? (
                                        <span className="inline-flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteVoucher(v.id)}
                                            className="text-rose-700 font-semibold hover:underline"
                                          >
                                            {tx('Confirm', 'নিশ্চিত')}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteId(null)}
                                            className="text-slate-500"
                                          >
                                            {tx('Cancel', 'বাতিল')}
                                          </button>
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteId(v.id)}
                                          className="text-slate-400 hover:text-rose-600"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      ))}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* Chart of Accounts & Opening Balances */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {canEdit && (
                <div className="lg:col-span-5 space-y-5">
                  <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                    <h2 className="text-sm font-bold text-slate-900">
                      {tx('Opening Balances', 'প্রারম্ভিক তহবিল (Opening Balance)')}
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {tx('Cash in Hand (৳)', 'হাতে নগদ (৳)')}
                        </label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          value={openingCash}
                          onChange={(e) => setOpeningCash(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {tx('Bank Balance (৳)', 'ব্যাংক জমা (৳)')}
                        </label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          value={openingBank}
                          onChange={(e) => setOpeningBank(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        handleSaveOpeningAndHeads(
                          accountsSetup.heads,
                          tx('Updated opening Cash & Bank balances.', 'প্রারম্ভিক নগদ ও ব্যাংক ব্যালেন্স আপডেট হয়েছে।')
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{tx('Save Opening Balances', 'প্রারম্ভিক ব্যালেন্স সেভ করুন')}</span>
                    </button>
                  </div>

                  <form
                    onSubmit={handleAddAccountHead}
                    className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
                  >
                    <h2 className="text-sm font-bold text-slate-900">
                      {tx('Add Account Head', 'নতুন অ্যাকাউন্ট খাত যোগ করুন')}
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {tx('Code *', 'কোড *')}
                        </label>
                        <input
                          type="text"
                          required
                          value={newHeadCode}
                          onChange={(e) => setNewHeadCode(e.target.value)}
                          placeholder="404 / 505"
                          className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {tx('Type', 'ধরন')}
                        </label>
                        <select
                          value={newHeadType}
                          onChange={(e) => setNewHeadType(e.target.value as AccountHeadType)}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="Income">{tx('Income', 'আয়')}</option>
                          <option value="Expense">{tx('Expense', 'ব্যয়')}</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {tx('Account Name *', 'খাতের নাম *')}
                      </label>
                      <input
                        type="text"
                        required
                        value={newHeadName}
                        onChange={(e) => setNewHeadName(e.target.value)}
                        placeholder="e.g. Library & Laboratory Expense"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a8a] hover:bg-[#172e6e] rounded-lg"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{tx('Add Account Head', 'খাত যোগ করুন')}</span>
                    </button>
                  </form>
                </div>
              )}

              <div
                className={`${
                  canEdit ? 'lg:col-span-7' : 'lg:col-span-12'
                } bg-white border border-slate-200 rounded-xl overflow-hidden self-start`}
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-3 px-4">{tx('Code', 'কোড')}</th>
                        <th className="py-3 px-3">{tx('Account Name', 'খাতের নাম')}</th>
                        <th className="py-3 px-4 text-right">{tx('Type', 'ধরন')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {accountsSetup.heads.map((h) => (
                        <tr key={h.id}>
                          <td className="py-2.5 px-4 font-mono-num font-bold text-slate-700">
                            {h.code}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-900">{h.name}</td>
                          <td
                            className={`py-2.5 px-4 text-right font-semibold ${
                              h.type === 'Income' ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {h.type === 'Income' ? tx('Income', 'আয়') : tx('Expense', 'ব্যয়')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Printable Voucher Modal */}
        {printableVoucher && (
          <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 print:static print:bg-white flex items-center justify-center p-3 sm:p-4 print:p-0 overflow-y-auto">
            <div className="ip-anim-modal bg-white border border-slate-200 print:border-slate-300 rounded-2xl print:rounded-none max-w-lg w-full max-h-[90dvh] overflow-y-auto print:max-h-none print:overflow-visible shadow-lg print:shadow-none my-auto">
              <div className="print:hidden sticky top-0 z-10 bg-white px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="text-sm font-bold text-slate-900">
                  {tx('Accounting Voucher', 'অ্যাকাউন্টিং ভাউচার')}
                </div>
                <button
                  type="button"
                  onClick={() => setPrintableVoucher(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 sm:p-6 space-y-4 text-xs">
                <div className="text-center border-b border-slate-200 pb-3">
                  <div className="text-base font-bold text-slate-900">{institute.name}</div>
                  <div className="text-slate-500 mt-0.5">{institute.address}</div>
                  <div className="font-bold text-[#2563eb] mt-1.5 uppercase">
                    {printableVoucher.voucherType} Voucher · {printableVoucher.voucherNo}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-2 text-slate-700">
                  <div>
                    {tx('Date:', 'তারিখ:')}{' '}
                    <strong className="font-mono-num">{printableVoucher.date}</strong>
                  </div>
                  <div>
                    {tx('Mode:', 'মাধ্যম:')} <strong>{printableVoucher.paymentMode}</strong>
                    {printableVoucher.toMode ? ` → ${printableVoucher.toMode}` : ''}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 space-y-2 bg-slate-50">
                  <div className="font-semibold text-slate-900">
                    {printableVoucher.accountHeadName}
                  </div>
                  <div className="text-slate-600">{printableVoucher.description}</div>
                  {printableVoucher.reference && (
                    <div className="text-[11px] text-slate-500 font-mono-num">
                      {tx('Ref:', 'রেফ:')} {printableVoucher.reference}
                    </div>
                  )}
                  <div className="pt-2 border-t border-slate-200 flex justify-between items-center">
                    <span className="font-bold text-slate-900">{tx('Amount', 'পরিমাণ')}</span>
                    <span className="font-mono-num text-base font-bold text-[#2563eb]">
                      ৳{printableVoucher.amount.toLocaleString('en-US')}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 sm:gap-8 pt-8 sm:pt-10 text-center text-[11px] text-slate-600">
                  <div className="border-t border-slate-300 pt-2">{tx('Prepared By', 'প্রস্তুতকারী')}</div>
                  <div className="border-t border-slate-300 pt-2">
                    {tx('Principal / Approved By', 'অধ্যক্ষ / অনুমোদনকারী')}
                  </div>
                </div>

                <div className="print:hidden flex justify-end gap-2 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setPrintableVoucher(null)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
                  >
                    {tx('Close', 'বন্ধ করুন')}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] rounded-lg"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{tx('Print Voucher', 'ভাউচার প্রিন্ট')}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // MODE 2: BALANCE SHEET, INCOME STATEMENT & CASH FLOW REPORTS
  // -------------------------------------------------------------------------
  const incomeHeads = annualStats.headBreakdown.filter((h) => h.type === 'Income');
  const expenseHeads = annualStats.headBreakdown.filter((h) => h.type === 'Expense');

  const reportHeaderTitle =
    reportSection === 'balance'
      ? tx('Balance Sheet & Liquidity Position', 'ব্যালেন্স শিট ও তারল্য অবস্থান')
      : reportSection === 'income'
        ? tx('Income & Expenditure Statement', 'আয় ও ব্যয় বিবরণী (Income Statement)')
        : reportSection === 'cashflow'
          ? tx('Annual Monthly Cash Flow Statement', 'বার্ষিক নগদ প্রবাহ বিবরণী (Cash Flow)')
          : tx('Financial Statements & Annual Cash Flow', 'আর্থিক বিবরণী ও বার্ষিক নগদ প্রবাহ');

  const showBalanceCard = reportSection === 'all' || reportSection === 'balance';
  const showIncomeCard = reportSection === 'all' || reportSection === 'income';
  const showCashFlowCard = reportSection === 'all' || reportSection === 'cashflow';

  return (
    <div className="space-y-5">
      {feedback && (
        <div className="ip-anim-toast print:hidden px-4 py-3 rounded-xl border bg-rose-50 border-rose-200 text-rose-800 text-xs">
          {feedback.text}
        </div>
      )}

      <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-bold text-slate-900">{reportHeaderTitle}</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {tx(
                'Consolidated cash & bank liquidity, income-expenditure summary, and monthly cash flow statement.',
                'সমন্বিত নগদ ও ব্যাংক স্থিতি, আয়-ব্যয় বিবরণী এবং মাসভিত্তিক নগদ প্রবাহ প্রতিবেদন।'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={reportYear}
              onChange={(e) => setReportYear(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
            >
              {masterConfig.academicYears.map((y) => (
                <option key={y} value={y}>
                  {tx('Fiscal Year', 'অর্থবছর')} {y}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={exportCashFlowCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{tx('Export CSV', 'CSV এক্সপোর্ট')}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{tx('Print Report', 'রিপোর্ট প্রিন্ট')}</span>
            </button>
            <button
              type="button"
              onClick={onGoVouchers}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
            >
              {tx('Vouchers', 'ভাউচার')}
            </button>
          </div>
        </div>

        {/* Report Section Switcher */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', en: 'All Statements', bn: 'সব বিবরণী' },
              { id: 'balance', en: 'Balance Sheet', bn: 'ব্যালেন্স শিট' },
              { id: 'income', en: 'Income Statement', bn: 'আয়-ব্যয় বিবরণী' },
              { id: 'cashflow', en: 'Cash Flow', bn: 'নগদ প্রবাহ' },
            ] as const
          ).map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => setReportSection(sec.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                reportSection === sec.id
                  ? 'bg-[#2563eb] text-white border-[#2563eb]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tx(sec.en, sec.bn)}
            </button>
          ))}
        </div>
      </div>

      {/* Print Letterhead */}
      <div className="hidden print:block text-center pb-4 border-b border-slate-300 mb-4">
        <div className="text-lg font-bold text-slate-900">{institute.name}</div>
        <div className="text-xs text-slate-600">{institute.address}</div>
        <div className="text-sm font-bold text-slate-900 mt-2">
          {reportHeaderTitle} — {tx('Fiscal Year', 'অর্থবছর')} {reportYear}
        </div>
      </div>

      {loadingReports ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          {tx('Loading annual financial statements...', 'বার্ষিক আর্থিক বিবরণী লোড হচ্ছে...')}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">{tx('Opening Funds', 'প্রারম্ভিক তহবিল')}</div>
              <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                ৳{annualStats.openingTotal.toLocaleString('en-US')}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">
                {tx('Total Income', 'মোট আয়')} ({reportYear})
              </div>
              <div className="text-lg font-bold text-emerald-700 mt-1 tabular-nums">
                ৳{annualStats.ytdIncome.toLocaleString('en-US')}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">
                {tx('Total Expense', 'মোট ব্যয়')} ({reportYear})
              </div>
              <div className="text-lg font-bold text-rose-700 mt-1 tabular-nums">
                ৳{annualStats.ytdExpense.toLocaleString('en-US')}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">
                {tx('Net Surplus / Deficit', 'নিট উদ্বৃত্ত / ঘাটতি')}
              </div>
              <div
                className={`text-lg font-bold mt-1 tabular-nums ${
                  annualStats.netSurplus >= 0 ? 'text-[#2563eb]' : 'text-rose-700'
                }`}
              >
                ৳{annualStats.netSurplus.toLocaleString('en-US')}
              </div>
            </div>
            <div className="col-span-2 lg:col-span-1 bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-slate-500">{tx('Closing Balance', 'সমাপনী স্থিতি')}</div>
              <div className="text-lg font-bold text-[#1e3a8a] mt-1 tabular-nums">
                ৳{annualStats.closingTotal.toLocaleString('en-US')}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {(showBalanceCard || showIncomeCard) && (
              <div
                className={`${
                  showCashFlowCard ? 'lg:col-span-5' : 'lg:col-span-12'
                } space-y-5 self-start`}
              >
                {showBalanceCard && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex items-center gap-2">
                      <Landmark className="w-4 h-4 text-[#2563eb]" />
                      <h2 className="text-sm font-bold text-slate-900">
                        {tx('Balance Position (Cash & Bank)', 'ব্যালেন্স পজিশন (নগদ ও ব্যাংক)')}
                      </h2>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between py-2 border-b border-slate-100">
                        <span className="text-slate-600">{tx('Cash in Hand (Net)', 'হাতে নগদ (নিট)')}</span>
                        <span className="font-mono-num font-bold text-slate-900">
                          ৳{annualStats.cashNet.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div className="flex justify-between py-2 border-b border-slate-100">
                        <span className="text-slate-600">{tx('Bank Accounts (Net)', 'ব্যাংক হিসাব (নিট)')}</span>
                        <span className="font-mono-num font-bold text-slate-900">
                          ৳{annualStats.bankNet.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div className="flex justify-between py-2 border-b border-slate-100">
                        <span className="text-slate-600">
                          {tx('Mobile Banking (bKash / Nagad)', 'মোবাইল ব্যাংকিং (বিকাশ / নগদ)')}
                        </span>
                        <span className="font-mono-num font-bold text-slate-900">
                          ৳{annualStats.mobileNet.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div className="flex justify-between py-2.5 bg-slate-50 px-3 rounded-lg">
                        <span className="font-bold text-slate-900">
                          {tx('Total Liquid Assets', 'মোট তরল সম্পদ (তহবিল)')}
                        </span>
                        <span className="font-mono-num font-bold text-[#2563eb]">
                          ৳{annualStats.closingTotal.toLocaleString('en-US')}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {showIncomeCard && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-emerald-600" />
                        <h2 className="text-sm font-bold text-slate-900">
                          {tx('Income & Expenditure Statement', 'আয় ও ব্যয় বিবরণী')}
                        </h2>
                      </div>
                      <span className="text-[11px] text-slate-500 font-mono-num">{reportYear}</span>
                    </div>

                    {annualStats.headBreakdown.length === 0 ? (
                      <div className="text-xs text-slate-500 py-4 text-center">
                        {tx(
                          'No income or expense vouchers recorded for this fiscal year yet.',
                          'এই অর্থবছরে এখনো কোনো আয় বা ব্যয় ভাউচার রেকর্ড করা হয়নি।'
                        )}
                      </div>
                    ) : (
                      <div className="space-y-4 text-xs">
                        <div>
                          <div className="flex justify-between font-bold text-emerald-800 pb-1.5 border-b border-emerald-100">
                            <span>{tx('Income Heads', 'আয়ের খাতসমূহ')}</span>
                            <span className="font-mono-num">
                              ৳{annualStats.ytdIncome.toLocaleString('en-US')}
                            </span>
                          </div>
                          {incomeHeads.length === 0 ? (
                            <div className="text-slate-400 py-1.5">{tx('No income entries', 'কোনো আয় নেই')}</div>
                          ) : (
                            <div className="divide-y divide-slate-100">
                              {incomeHeads.map((hb) => (
                                <div key={`inc-${hb.name}`} className="flex justify-between py-1.5">
                                  <span className="text-slate-700 truncate pr-2">{hb.name}</span>
                                  <span className="font-mono-num font-semibold text-emerald-700 shrink-0">
                                    +৳{hb.total.toLocaleString('en-US')}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div>
                          <div className="flex justify-between font-bold text-rose-800 pb-1.5 border-b border-rose-100">
                            <span>{tx('Expense Heads', 'ব্যয়ের খাতসমূহ')}</span>
                            <span className="font-mono-num">
                              ৳{annualStats.ytdExpense.toLocaleString('en-US')}
                            </span>
                          </div>
                          {expenseHeads.length === 0 ? (
                            <div className="text-slate-400 py-1.5">{tx('No expense entries', 'কোনো ব্যয় নেই')}</div>
                          ) : (
                            <div className="divide-y divide-slate-100">
                              {expenseHeads.map((hb) => (
                                <div key={`exp-${hb.name}`} className="flex justify-between py-1.5">
                                  <span className="text-slate-700 truncate pr-2">{hb.name}</span>
                                  <span className="font-mono-num font-semibold text-rose-700 shrink-0">
                                    -৳{hb.total.toLocaleString('en-US')}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex justify-between py-2.5 bg-slate-50 px-3 rounded-lg">
                          <span className="font-bold text-slate-900">
                            {tx('Net Surplus / (Deficit)', 'নিট উদ্বৃত্ত / (ঘাটতি)')}
                          </span>
                          <span
                            className={`font-mono-num font-bold ${
                              annualStats.netSurplus >= 0 ? 'text-[#2563eb]' : 'text-rose-700'
                            }`}
                          >
                            ৳{annualStats.netSurplus.toLocaleString('en-US')}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 12-Month Cash Flow Statement */}
            {showCashFlowCard && (
              <div
                className={`${
                  showBalanceCard || showIncomeCard ? 'lg:col-span-7' : 'lg:col-span-12'
                } bg-white border border-slate-200 rounded-xl overflow-hidden self-start`}
              >
                <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-[#1e3a8a]" />
                  <h2 className="text-sm font-bold text-slate-900">
                    {tx('Monthly Cash Flow', 'মাসিক নগদ প্রবাহ')} ({reportYear})
                  </h2>
                </div>
                <div className="md:hidden print:hidden divide-y divide-slate-100">
                  {annualStats.monthlyRows.map((row) => (
                    <div key={row.monthLabel} className="p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono-num font-bold text-slate-900">{row.monthLabel}</span>
                        <span className="font-mono-num font-bold text-[#1e3a8a]">
                          {tx('Closing:', 'স্থিতি:')} ৳{row.closing.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 bg-slate-50 rounded-lg p-2 font-mono-num text-[11px]">
                        <div>
                          <div className="text-slate-500">{tx('Income', 'আয়')}</div>
                          <div className="font-semibold text-emerald-700">৳{row.income.toLocaleString('en-US')}</div>
                        </div>
                        <div>
                          <div className="text-slate-500">{tx('Expense', 'ব্যয়')}</div>
                          <div className="font-semibold text-rose-700">৳{row.expense.toLocaleString('en-US')}</div>
                        </div>
                        <div>
                          <div className="text-slate-500">{tx('Net', 'নিট')}</div>
                          <div className={`font-semibold ${row.net >= 0 ? 'text-slate-900' : 'text-rose-700'}`}>
                            ৳{row.net.toLocaleString('en-US')}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block print:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-4">{tx('Month', 'মাস')}</th>
                        <th className="py-2.5 px-3 text-right">{tx('Income', 'আয়')}</th>
                        <th className="py-2.5 px-3 text-right">{tx('Expense', 'ব্যয়')}</th>
                        <th className="py-2.5 px-3 text-right">{tx('Net Flow', 'নিট প্রবাহ')}</th>
                        <th className="py-2.5 px-4 text-right">{tx('Closing Balance', 'সমাপনী স্থিতি')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {annualStats.monthlyRows.map((row) => (
                        <tr key={row.monthLabel} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-800">
                            {row.monthLabel}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num text-emerald-700">
                            ৳{row.income.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num text-rose-700">
                            ৳{row.expense.toLocaleString('en-US')}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono-num font-semibold ${
                              row.net >= 0 ? 'text-slate-900' : 'text-rose-700'
                            }`}
                          >
                            ৳{row.net.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num font-bold text-[#1e3a8a]">
                            ৳{row.closing.toLocaleString('en-US')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
