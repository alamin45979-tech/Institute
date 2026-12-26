import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Banknote,
  CalendarOff,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  Layers,
  Plus,
  Printer,
  Save,
  Tags,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  computeWaiverAmount,
  getCurrentMonthKey,
  loadAllFeeLedgers,
  saveFeeConfigMeta,
  syncInstituteFeeStats,
} from '../services/financeService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  FeeConfigPayload,
  FeeDateSetupItem,
  FeeLedgerDoc,
  FeeReceiptRecord,
  FeeRemovalLogItem,
  FeeSubHeadItem,
  Institute,
  InstituteStats,
  StudentRecord,
} from '../types/portal';

export type FeesReferenceScreen =
  | 'fee-amount-setup'
  | 'fee-date-setup'
  | 'fee-remove-head'
  | 'fee-remove-subhead'
  | 'fee-rep-ratio'
  | 'fee-rep-headwise'
  | 'fee-rep-portfolio'
  | 'fee-rep-paid'
  | 'fee-rep-unpaid'
  | 'fee-rep-waiver'
  | 'fee-rep-remove'
  | 'fee-rep-online';

interface FeesReferenceSuiteProps {
  screen: FeesReferenceScreen;
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  feeConfig: FeeConfigPayload;
  students: StudentRecord[];
  onFeeConfigUpdated: (nextConfig: FeeConfigPayload, nextStats: InstituteStats) => void;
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

const fmtTk = (n: number) => `৳${Math.round(n || 0).toLocaleString('en-IN')}`;

export const FeesReferenceSuite: React.FC<FeesReferenceSuiteProps> = ({
  screen,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  feeConfig,
  students,
  onFeeConfigUpdated,
}) => {
  const { lang } = useLanguage();
  const isBn = lang === 'bn';

  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
  const defaultDept = masterConfig.departments[0] || 'School';
  const defaultClass = masterConfig.classes[0] || 'Six';

  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [className, setClassName] = useState<string>('All');
  const [monthKey, setMonthKey] = useState<string>(getCurrentMonthKey);
  const [search, setSearch] = useState('');

  const [saving, setSaving] = useState(false);
  const [loadingLedgers, setLoadingLedgers] = useState(false);
  const [ledgers, setLedgers] = useState<FeeLedgerDoc[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setFeedback(null);
  }, [screen]);

  const isReportScreen = screen.startsWith('fee-rep-');

  useEffect(() => {
    if (!isReportScreen) return;
    let cancelled = false;
    setLoadingLedgers(true);
    loadAllFeeLedgers(institute.id)
      .then((list) => {
        if (!cancelled) setLedgers(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load fee ledgers.',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLedgers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isReportScreen, institute.id]);

  const classOptions = useMemo(() => {
    const mapped = (mappingsConfig?.rows || [])
      .filter((r) => r.active && (department === 'All' || r.department === department))
      .map((r) => r.className);
    const unique = Array.from(new Set(mapped));
    return unique.length > 0 ? unique : masterConfig.classes;
  }, [mappingsConfig, department, masterConfig.classes]);

  const persistPatch = async (patch: Partial<FeeConfigPayload>, msg: string) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const merged = await saveFeeConfigMeta(institute.id, currentUid, feeConfig, patch);
      const nextStats = await syncInstituteFeeStats(institute, students, merged);
      onFeeConfigUpdated(merged, nextStats);
      setFeedback({ type: 'success', text: msg });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save fee settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  // ==================== 1. AMOUNT SETUP (Bulk edit mapping amounts) ====================
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});
  const filteredMappings = useMemo(
    () =>
      feeConfig.feeMappings.filter(
        (m) =>
          m.academicYear === academicYear &&
          (department === 'All' || m.department === department) &&
          (className === 'All' || m.className === className)
      ),
    [feeConfig.feeMappings, academicYear, department, className]
  );

  useEffect(() => {
    if (screen !== 'fee-amount-setup') return;
    const map: Record<string, string> = {};
    for (const m of feeConfig.feeMappings) {
      map[m.id] = String(m.amount);
    }
    setAmountDrafts(map);
  }, [screen, feeConfig.feeMappings]);

  const handleSaveAmounts = async () => {
    const nextMappings = feeConfig.feeMappings.map((m) => {
      const raw = amountDrafts[m.id];
      if (raw === undefined) return m;
      return { ...m, amount: Math.max(0, Number(raw) || 0) };
    });
    await persistPatch(
      { feeMappings: nextMappings },
      isBn ? 'ফি-এর টাকার পরিমাণ আপডেট হয়েছে।' : 'Fee amounts updated successfully.'
    );
  };

  // ==================== 2. DATE SETUP ====================
  const dateSetups = feeConfig.feeDateSetups || [];
  const [dsClass, setDsClass] = useState(defaultClass);
  const [dsHeadId, setDsHeadId] = useState(feeConfig.feeHeads[0]?.id || '');
  const [dsStart, setDsStart] = useState(`${defaultYear}-01-01`);
  const [dsDue, setDsDue] = useState(`${defaultYear}-01-15`);
  const [dsFine, setDsFine] = useState('50');

  const handleAddDateSetup = async () => {
    const head = feeConfig.feeHeads.find((h) => h.id === dsHeadId);
    if (!head) {
      setFeedback({ type: 'error', text: isBn ? 'ফি হেড নির্বাচন করুন।' : 'Select a fee head.' });
      return;
    }
    const item: FeeDateSetupItem = {
      id: `fds_${academicYear}_${dsClass}_${head.id}_${monthKey}`,
      academicYear,
      department: department === 'All' ? defaultDept : department,
      className: dsClass,
      feeHeadId: head.id,
      feeHeadName: head.name,
      monthKey,
      startDate: dsStart,
      dueDate: dsDue,
      fineAmount: Math.max(0, Number(dsFine) || 0),
    };
    const others = dateSetups.filter((x) => x.id !== item.id);
    await persistPatch(
      { feeDateSetups: [item, ...others] },
      isBn ? 'তারিখ ও জরিমানা সংরক্ষিত হয়েছে।' : 'Due date & fine saved.'
    );
  };

  // ==================== 3. FEE REMOVE (HEAD & SUBHEAD) ====================
  const subHeads = feeConfig.feeSubHeads || [];
  const removalLogs = feeConfig.feeRemovalLogs || [];
  const [removeReason, setRemoveReason] = useState('Not applicable');
  const [newSubHeadName, setNewSubHeadName] = useState('');
  const [newSubHeadParent, setNewSubHeadParent] = useState(feeConfig.feeHeads[0]?.id || '');
  const [newSubHeadAmt, setNewSubHeadAmt] = useState('200');

  const handleRemoveHeadMapping = async (mappingId: string) => {
    const target = feeConfig.feeMappings.find((m) => m.id === mappingId);
    if (!target) return;
    const logItem: FeeRemovalLogItem = {
      id: `rm_${Date.now().toString(36)}`,
      removedAt: new Date().toISOString().slice(0, 10),
      kind: 'head',
      academicYear: target.academicYear,
      className: target.className,
      feeHeadId: target.feeHeadId,
      feeHeadName: target.feeHeadName,
      amount: target.amount,
      reason: removeReason.trim() || 'Removed from class mapping',
      removedByUid: currentUid,
    };
    await persistPatch(
      {
        feeMappings: feeConfig.feeMappings.filter((m) => m.id !== mappingId),
        feeRemovalLogs: [logItem, ...removalLogs],
      },
      isBn ? 'ফি হেড ম্যাপিং বাদ দেওয়া হয়েছে ও লগে সংরক্ষিত হয়েছে।' : 'Fee head removed and logged.'
    );
  };

  const handleAddSubHead = async (e: React.FormEvent) => {
    e.preventDefault();
    const parent = feeConfig.feeHeads.find((h) => h.id === newSubHeadParent);
    if (!parent || !newSubHeadName.trim()) return;
    const item: FeeSubHeadItem = {
      id: `fsh_${Date.now().toString(36)}`,
      feeHeadId: parent.id,
      feeHeadName: parent.name,
      name: newSubHeadName.trim(),
      defaultAmount: Math.max(0, Number(newSubHeadAmt) || 0),
      active: true,
    };
    await persistPatch(
      { feeSubHeads: [item, ...subHeads] },
      isBn ? 'নতুন সাব-হেড যুক্ত হয়েছে।' : 'Fee sub-head added.'
    );
    setNewSubHeadName('');
  };

  const handleRemoveSubHead = async (subId: string) => {
    const target = subHeads.find((s) => s.id === subId);
    if (!target) return;
    const logItem: FeeRemovalLogItem = {
      id: `rm_${Date.now().toString(36)}`,
      removedAt: new Date().toISOString().slice(0, 10),
      kind: 'subhead',
      academicYear,
      className: className === 'All' ? 'All' : className,
      feeHeadId: target.feeHeadId,
      feeHeadName: target.feeHeadName,
      subHeadName: target.name,
      amount: target.defaultAmount,
      reason: removeReason.trim() || 'Sub-head removed',
      removedByUid: currentUid,
    };
    await persistPatch(
      {
        feeSubHeads: subHeads.filter((s) => s.id !== subId),
        feeRemovalLogs: [logItem, ...removalLogs],
      },
      isBn ? 'সাব-হেড বাদ দেওয়া হয়েছে ও লগে সংরক্ষিত হয়েছে।' : 'Fee sub-head removed and logged.'
    );
  };

  // ==================== DERIVED REPORT ANALYTICS ====================
  const allReceipts: FeeReceiptRecord[] = useMemo(() => {
    const list: FeeReceiptRecord[] = [];
    for (const l of ledgers) {
      if (l.academicYear !== academicYear) continue;
      if (department !== 'All' && l.department !== department) continue;
      if (className !== 'All' && l.className !== className) continue;
      for (const r of l.receipts || []) {
        list.push(r);
      }
    }
    return list.sort((a, b) => b.date.localeCompare(a.date));
  }, [ledgers, academicYear, department, className]);

  const monthReceipts = useMemo(
    () => (monthKey ? allReceipts.filter((r) => r.monthKey === monthKey) : allReceipts),
    [allReceipts, monthKey]
  );

  const activeStudents = useMemo(
    () =>
      students
        .filter(
          (s) =>
            s.status === 'active' &&
            s.academicYear === academicYear &&
            (department === 'All' || s.department === department) &&
            (className === 'All' || s.className === className)
        )
        .sort((a, b) => a.className.localeCompare(b.className) || (Number(a.roll) || 9999) - (Number(b.roll) || 9999)),
    [students, academicYear, department, className]
  );

  const portfolioRows = useMemo(() => {
    const paidByStudentMonth = new Map<string, Record<string, number>>();
    const paidByStudentYear = new Map<string, Record<string, number>>();

    for (const r of allReceipts) {
      const yMap = paidByStudentYear.get(r.studentId) || {};
      const mMap = r.monthKey === monthKey ? paidByStudentMonth.get(r.studentId) || {} : null;
      for (const it of r.items || []) {
        yMap[it.feeHeadId] = (yMap[it.feeHeadId] || 0) + Number(it.paidAmount || 0);
        if (mMap) mMap[it.feeHeadId] = (mMap[it.feeHeadId] || 0) + Number(it.paidAmount || 0);
      }
      paidByStudentYear.set(r.studentId, yMap);
      if (mMap) paidByStudentMonth.set(r.studentId, mMap);
    }

    const freqMap = new Map(feeConfig.feeHeads.map((h) => [h.id, h.frequency]));

    return activeStudents.map((st) => {
      const maps = feeConfig.feeMappings.filter(
        (m) =>
          m.active &&
          m.academicYear === st.academicYear &&
          m.department === st.department &&
          m.className === st.className
      );
      let baseTotal = 0;
      let waiverTotal = 0;
      let netTotal = 0;
      let paidTotal = 0;

      const mPaid = paidByStudentMonth.get(st.id) || {};
      const yPaid = paidByStudentYear.get(st.id) || {};

      for (const m of maps) {
        const w = computeWaiverAmount(m.amount, st.id, m.feeHeadId, feeConfig);
        const net = Math.max(0, m.amount - w);
        const freq = freqMap.get(m.feeHeadId) || 'Monthly';
        const paid = freq === 'Monthly' ? mPaid[m.feeHeadId] || 0 : yPaid[m.feeHeadId] || 0;
        baseTotal += m.amount;
        waiverTotal += w;
        netTotal += net;
        paidTotal += Math.min(net, paid);
      }
      const dueTotal = Math.max(0, netTotal - paidTotal);
      const status: 'paid' | 'partial' | 'unpaid' =
        netTotal === 0 || dueTotal === 0 ? 'paid' : paidTotal > 0 ? 'partial' : 'unpaid';
      return {
        student: st,
        baseTotal,
        waiverTotal,
        netTotal,
        paidTotal,
        dueTotal,
        status,
      };
    });
  }, [activeStudents, allReceipts, feeConfig, monthKey]);

  const classRatioRows = useMemo(() => {
    const map = new Map<
      string,
      { className: string; students: number; paidStudents: number; net: number; paid: number; due: number }
    >();
    for (const row of portfolioRows) {
      const key = row.student.className;
      const cur = map.get(key) || {
        className: key,
        students: 0,
        paidStudents: 0,
        net: 0,
        paid: 0,
        due: 0,
      };
      cur.students += 1;
      if (row.status === 'paid') cur.paidStudents += 1;
      cur.net += row.netTotal;
      cur.paid += row.paidTotal;
      cur.due += row.dueTotal;
      map.set(key, cur);
    }
    return Array.from(map.values()).map((r) => ({
      ...r,
      ratio: r.net > 0 ? Math.round((r.paid / r.net) * 100) : 0,
    }));
  }, [portfolioRows]);

  const headWiseRows = useMemo(() => {
    const map = new Map<
      string,
      { headId: string; headName: string; base: number; waiver: number; paid: number; count: number }
    >();
    for (const h of feeConfig.feeHeads) {
      map.set(h.id, { headId: h.id, headName: h.name, base: 0, waiver: 0, paid: 0, count: 0 });
    }
    for (const r of monthReceipts) {
      for (const it of r.items || []) {
        const cur = map.get(it.feeHeadId) || {
          headId: it.feeHeadId,
          headName: it.feeHeadName,
          base: 0,
          waiver: 0,
          paid: 0,
          count: 0,
        };
        cur.base += Number(it.baseAmount || 0);
        cur.waiver += Number(it.waiverAmount || 0);
        cur.paid += Number(it.paidAmount || 0);
        cur.count += 1;
        map.set(it.feeHeadId, cur);
      }
    }
    return Array.from(map.values());
  }, [feeConfig.feeHeads, monthReceipts]);

  const onlineReceipts = useMemo(
    () => monthReceipts.filter((r) => r.paymentMethod === 'Mobile Banking' || r.paymentMethod === 'Bank'),
    [monthReceipts]
  );

  const q = search.trim().toLowerCase();
  const filteredPortfolio = useMemo(() => {
    if (!q) return portfolioRows;
    return portfolioRows.filter(
      (r) =>
        r.student.name.toLowerCase().includes(q) ||
        r.student.studentCode.toLowerCase().includes(q) ||
        String(r.student.roll).includes(q)
    );
  }, [portfolioRows, q]);

  const headerMeta: Record<FeesReferenceScreen, { title: string; subtitle: string; icon: React.ReactNode }> = {
    'fee-amount-setup': {
      title: isBn ? 'টাকার পরিমাণ সেটআপ (Amount Setup)' : 'Fee Amount Setup',
      subtitle: isBn ? 'শ্রেণি ভিত্তিক সকল ফি হেডের টাকা একসাথে দ্রুত পরিবর্তন করুন' : 'Bulk review and adjust mapped fee amounts per class',
      icon: <Banknote className="w-5 h-5 text-blue-600" />,
    },
    'fee-date-setup': {
      title: isBn ? 'তারিখ ও জরিমানা সেটআপ (Date Setup)' : 'Fee Date & Fine Setup',
      subtitle: isBn ? 'ফি পরিশোধের শুরু, শেষ তারিখ ও বিলম্ব জরিমানা নির্ধারণ করুন' : 'Configure collection start dates, due dates, and late fine amounts',
      icon: <CalendarRange className="w-5 h-5 text-blue-600" />,
    },
    'fee-remove-head': {
      title: isBn ? 'ফি হেড বাদ দিন (Remove Fee Head)' : 'Remove Mapped Fee Head',
      subtitle: isBn ? 'শ্রেণি থেকে অপ্রয়োজনীয় ফি হেড বাদ দিন (স্বয়ংক্রিয় অডিট লগসহ)' : 'Remove fee head mappings from classes with automatic removal log',
      icon: <Tags className="w-5 h-5 text-rose-600" />,
    },
    'fee-remove-subhead': {
      title: isBn ? 'ফি সাব-হেড ব্যবস্থাপনা ও বাদ (Fee SubHead)' : 'Fee Sub-Head Manage & Remove',
      subtitle: isBn ? 'ফি হেডের অধীনে সাব-হেড তৈরি বা বাদ দিন' : 'Create or remove sub-head items under fee heads with audit trail',
      icon: <Layers className="w-5 h-5 text-blue-600" />,
    },
    'fee-rep-ratio': {
      title: isBn ? 'পেমেন্ট অনুপাত রিপোর্ট (Payment Ratio)' : 'Payment Ratio Summary',
      subtitle: isBn ? 'শ্রেণি ভিত্তিক আদায়কৃত ও বকেয়া ফি-এর শতকরা অনুপাত' : 'Class-wise fee collection percentage, paid vs due overview',
      icon: <TrendingUp className="w-5 h-5 text-blue-600" />,
    },
    'fee-rep-headwise': {
      title: isBn ? 'হেড ভিত্তিক রিপোর্ট (Head Wise Report)' : 'Head Wise Collection Report',
      subtitle: isBn ? 'প্রতিটি ফি খাতে মোট আদায় ও ছাড়ের সারসংক্ষেপ' : 'Total collection, waiver, and receipt counts per fee head',
      icon: <FileSpreadsheet className="w-5 h-5 text-blue-600" />,
    },
    'fee-rep-portfolio': {
      title: isBn ? 'ফি পোর্টফোলিও (Fees Portfolio)' : 'Student Fees Portfolio',
      subtitle: isBn ? 'সকল শিক্ষার্থীর ধার্য, ছাড়, পরিশোধিত ও বকেয়া হিসাব' : 'Complete student-wise payable, waiver, paid, and due ledger',
      icon: <Users className="w-5 h-5 text-blue-600" />,
    },
    'fee-rep-paid': {
      title: isBn ? 'পরিশোধিত তথ্য (Paid Info)' : 'Paid Receipts Info',
      subtitle: isBn ? 'পরিশোধিত সকল রসিদ, মাধ্যম ও তারিখের বিস্তারিত তালিকা' : 'Detailed log of all collected fee receipts',
      icon: <ClipboardCheck className="w-5 h-5 text-emerald-600" />,
    },
    'fee-rep-unpaid': {
      title: isBn ? 'বকেয়া তথ্য (Unpaid Info)' : 'Unpaid / Due Students Info',
      subtitle: isBn ? 'যে সকল শিক্ষার্থীর ফি বকেয়া রয়েছে তাদের তালিকা ও অভিভাবকের ফোন' : 'List of students with pending fee dues and guardian contact',
      icon: <Clock className="w-5 h-5 text-amber-600" />,
    },
    'fee-rep-waiver': {
      title: isBn ? 'ছাড় তথ্য (Waiver Info)' : 'Student Waiver Info Report',
      subtitle: isBn ? 'বৃত্তি ও ফি ছাড়প্রাপ্ত শিক্ষার্থীদের পূর্ণ তালিকা' : 'Report of all active student fee waivers and scholarships',
      icon: <Award className="w-5 h-5 text-blue-600" />,
    },
    'fee-rep-remove': {
      title: isBn ? 'বাদকৃত ফি তথ্য (Fee Remove Info)' : 'Fee Removal Audit Report',
      subtitle: isBn ? 'বাদ দেওয়া সকল ফি হেড ও সাব-হেডের ইতিহাস' : 'Historical audit log of removed fee heads and sub-heads',
      icon: <CalendarOff className="w-5 h-5 text-rose-600" />,
    },
    'fee-rep-online': {
      title: isBn ? 'অনলাইন পেমেন্ট বিস্তারিত (Online Payment Details)' : 'Online Payment Details',
      subtitle: isBn ? 'মোবাইল ব্যাংকিং ও ব্যাংক চ্যানেলে প্রাপ্ত ফি রসিদসমূহ' : 'Receipts collected via Mobile Banking & Bank channels',
      icon: <CreditCard className="w-5 h-5 text-blue-600" />,
    },
  };

  const meta = headerMeta[screen];

  const renderFilterBar = (showMonth = true, showSearch = false) => (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-wrap items-end gap-3 print:hidden">
      <div className="w-[calc(50%-0.375rem)] sm:w-auto">
        <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শিক্ষাবর্ষ' : 'Year'}</label>
        <select
          value={academicYear}
          onChange={(e) => setAcademicYear(e.target.value)}
          className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          {masterConfig.academicYears.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>
      <div className="w-[calc(50%-0.375rem)] sm:w-auto">
        <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'বিভাগ' : 'Department'}</label>
        <select
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="All">{isBn ? 'সব বিভাগ' : 'All'}</option>
          {masterConfig.departments.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </div>
      <div className="w-[calc(50%-0.375rem)] sm:w-auto">
        <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শ্রেণি' : 'Class'}</label>
        <select
          value={className}
          onChange={(e) => setClassName(e.target.value)}
          className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="All">{isBn ? 'সব শ্রেণি' : 'All'}</option>
          {classOptions.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>
      {showMonth && (
        <div className="w-[calc(50%-0.375rem)] sm:w-auto">
          <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'মাস' : 'Month'}</label>
          <input
            type="month"
            value={monthKey}
            onChange={(e) => setMonthKey(e.target.value)}
            className="w-full sm:w-auto h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
          />
        </div>
      )}
      {showSearch && (
        <div className="w-full sm:flex-1 sm:min-w-[180px]">
          <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'খুঁজুন' : 'Search'}</label>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isBn ? 'নাম, রোল বা আইডি...' : 'Name, roll, or ID...'}
            className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
          />
        </div>
      )}
    </div>
  );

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

      {/* 1. AMOUNT SETUP */}
      {screen === 'fee-amount-setup' && (
        <>
          {renderFilterBar(false, false)}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? 'ম্যাপকৃত ফি তালিকা' : 'Mapped Fee Amounts'} ({filteredMappings.length})
              </h3>
              {canEdit && filteredMappings.length > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveAmounts}
                  className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : (isBn ? 'সব পরিমাণ সংরক্ষণ করুন' : 'Save All Amounts')}
                </button>
              )}
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {filteredMappings.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {isBn ? 'কোনো ফি ম্যাপিং পাওয়া যায়নি।' : 'No mapped fee heads for this filter.'}
                </div>
              ) : (
                filteredMappings.map((m) => (
                  <div key={m.id} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-800 truncate">{m.feeHeadName}</div>
                      <div className="text-xs text-slate-500">
                        {m.department} · <span className="font-medium text-slate-700">{m.className}</span>
                      </div>
                    </div>
                    <input
                      type="text" inputMode="decimal" data-en-num="dec" lang="en"
                      min={0}
                      disabled={!canEdit}
                      value={amountDrafts[m.id] ?? String(m.amount)}
                      onChange={(e) => setAmountDrafts((p) => ({ ...p, [m.id]: e.target.value }))}
                      className="w-28 h-9 text-center rounded-lg border border-slate-300 tabular-nums text-sm shrink-0"
                    />
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'বিভাগ / শ্রেণি' : 'Dept / Class'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'ফি হেড' : 'Fee Head'}</th>
                    <th className="text-center px-4 py-2.5 font-semibold">{isBn ? 'টাকার পরিমাণ (৳)' : 'Amount (৳)'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMappings.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-slate-400">
                        {isBn ? 'কোনো ফি ম্যাপিং পাওয়া যায়নি।' : 'No mapped fee heads for this filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredMappings.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-2 text-slate-700">
                          {m.department} · <span className="font-medium text-slate-900">{m.className}</span>
                        </td>
                        <td className="px-4 py-2 font-medium text-slate-800">{m.feeHeadName}</td>
                        <td className="px-4 py-2 text-center">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={0}
                            disabled={!canEdit}
                            value={amountDrafts[m.id] ?? String(m.amount)}
                            onChange={(e) => setAmountDrafts((p) => ({ ...p, [m.id]: e.target.value }))}
                            className="w-28 h-8 text-center rounded border border-slate-300 tabular-nums text-sm"
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 2. DATE SETUP */}
      {screen === 'fee-date-setup' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'নতুন তারিখ ও জরিমানা' : 'Set Due Date & Fine'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শ্রেণি' : 'Class'}</label>
                <select
                  value={dsClass}
                  onChange={(e) => setDsClass(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {masterConfig.classes.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'মাস' : 'Month'}</label>
                <input
                  type="month"
                  value={monthKey}
                  onChange={(e) => setMonthKey(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'ফি হেড' : 'Fee Head'}</label>
              <select
                value={dsHeadId}
                onChange={(e) => setDsHeadId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {feeConfig.feeHeads.map((h) => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শুরুর তারিখ' : 'Start Date'}</label>
                <input
                  type="date"
                  value={dsStart}
                  onChange={(e) => setDsStart(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শেষ তারিখ' : 'Due Date'}</label>
                <input
                  type="date"
                  value={dsDue}
                  onChange={(e) => setDsDue(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'বিলম্ব জরিমানা (৳)' : 'Late Fine (৳)'}</label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={0}
                value={dsFine}
                onChange={(e) => setDsFine(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={saving}
                onClick={handleAddDateSetup}
                className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {isBn ? 'সংরক্ষণ করুন' : 'Save Date Rule'}
              </button>
            )}
          </div>
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-800">
              {isBn ? 'সংরক্ষিত সময়সূচি' : 'Configured Due Dates'} ({dateSetups.length})
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {dateSetups.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {isBn ? 'কোনো তারিখ সেট করা হয়নি।' : 'No due dates configured yet.'}
                </div>
              ) : (
                dateSetups.map((d) => (
                  <div key={d.id} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-800">{d.feeHeadName}</div>
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {d.className} · {d.monthKey} · {isBn ? 'শেষ:' : 'Due:'} {d.dueDate}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="tabular-nums font-semibold text-sm text-rose-700">
                        {fmtTk(d.fineAmount)}
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            persistPatch(
                              { feeDateSetups: dateSetups.filter((x) => x.id !== d.id) },
                              isBn ? 'মুছে ফেলা হয়েছে।' : 'Date rule deleted.'
                            )
                          }
                          className="p-2 rounded text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শ্রেণি / মাস' : 'Class / Month'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'ফি হেড' : 'Fee Head'}</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'শেষ তারিখ' : 'Due Date'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'জরিমানা' : 'Fine'}</th>
                    {canEdit && <th className="px-3 py-2.5"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dateSetups.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        {isBn ? 'কোনো তারিখ সেট করা হয়নি।' : 'No due dates configured yet.'}
                      </td>
                    </tr>
                  ) : (
                    dateSetups.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-2 text-slate-700">
                          {d.className} · <span className="tabular-nums text-xs text-slate-500">{d.monthKey}</span>
                        </td>
                        <td className="px-4 py-2 font-medium text-slate-800">{d.feeHeadName}</td>
                        <td className="px-3 py-2 tabular-nums text-xs text-slate-600">{d.dueDate}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold text-rose-700">
                          {fmtTk(d.fineAmount)}
                        </td>
                        {canEdit && (
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                persistPatch(
                                  { feeDateSetups: dateSetups.filter((x) => x.id !== d.id) },
                                  isBn ? 'মুছে ফেলা হয়েছে।' : 'Date rule deleted.'
                                )
                              }
                              className="p-1.5 rounded text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. FEE REMOVE HEAD */}
      {screen === 'fee-remove-head' && (
        <>
          {renderFilterBar(false, false)}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
              <label className="text-xs font-medium text-slate-600">
                {isBn ? 'বাদ দেওয়ার কারণ:' : 'Removal Reason:'}
              </label>
              <input
                value={removeReason}
                onChange={(e) => setRemoveReason(e.target.value)}
                className="w-full sm:flex-1 sm:min-w-[220px] h-9 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {filteredMappings.map((m) => (
                <div key={m.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{m.feeHeadName}</div>
                    <div className="text-xs text-slate-500">
                      {m.department} · {m.className} · <span className="tabular-nums font-semibold">{fmtTk(m.amount)}</span>
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleRemoveHeadMapping(m.id)}
                      className="h-9 px-3 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium inline-flex items-center gap-1 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> {isBn ? 'বাদ দিন' : 'Remove'}
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শ্রেণি' : 'Class'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'ফি হেড' : 'Fee Head'}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                    {canEdit && <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'বাদ দিন' : 'Remove'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMappings.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-2 text-slate-700">{m.department} · {m.className}</td>
                      <td className="px-4 py-2 font-medium text-slate-900">{m.feeHeadName}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{fmtTk(m.amount)}</td>
                      {canEdit && (
                        <td className="px-4 py-2 text-right">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleRemoveHeadMapping(m.id)}
                            className="h-7 px-3 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> {isBn ? 'বাদ দিন' : 'Remove'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 4. FEE REMOVE SUBHEAD */}
      {screen === 'fee-remove-subhead' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleAddSubHead}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 shadow-sm"
          >
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'নতুন ফি সাব-হেড' : 'Add Fee Sub-Head'}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'মূল ফি হেড' : 'Parent Fee Head'}</label>
              <select
                value={newSubHeadParent}
                onChange={(e) => setNewSubHeadParent(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {feeConfig.feeHeads.map((h) => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'সাব-হেড নাম' : 'Sub-Head Name'}</label>
              <input
                value={newSubHeadName}
                onChange={(e) => setNewSubHeadName(e.target.value)}
                placeholder="e.g. Lab Fee, Sports"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'ডিফল্ট পরিমাণ (৳)' : 'Default Amount (৳)'}</label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={0}
                value={newSubHeadAmt}
                onChange={(e) => setNewSubHeadAmt(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </div>
            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> {isBn ? 'যুক্ত করুন' : 'Add Sub-Head'}
              </button>
            )}
          </form>
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-800">
              {isBn ? 'সাব-হেড তালিকা' : 'Fee Sub-Heads'} ({subHeads.length})
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {subHeads.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {isBn ? 'কোনো সাব-হেড যুক্ত নেই।' : 'No sub-heads created yet.'}
                </div>
              ) : (
                subHeads.map((s) => (
                  <div key={s.id} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{s.name}</div>
                      <div className="text-xs text-slate-500">
                        {s.feeHeadName} · <span className="tabular-nums font-semibold">{fmtTk(s.defaultAmount)}</span>
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSubHead(s.id)}
                        className="h-8 px-3 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium shrink-0"
                      >
                        {isBn ? 'বাদ দিন' : 'Remove'}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'মূল হেড' : 'Fee Head'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'সাব-হেড' : 'Sub-Head'}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                    {canEdit && <th className="text-right px-4 py-2.5 font-semibold"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {subHeads.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                        {isBn ? 'কোনো সাব-হেড যুক্ত নেই।' : 'No sub-heads created yet.'}
                      </td>
                    </tr>
                  ) : (
                    subHeads.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2 text-slate-600">{s.feeHeadName}</td>
                        <td className="px-4 py-2 font-medium text-slate-900">{s.name}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{fmtTk(s.defaultAmount)}</td>
                        {canEdit && (
                          <td className="px-4 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveSubHead(s.id)}
                              className="h-7 px-2.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium"
                            >
                              {isBn ? 'বাদ দিন' : 'Remove'}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. PAYMENT RATIO REPORT */}
      {screen === 'fee-rep-ratio' && (
        <>
          {renderFilterBar(true, false)}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? `শ্রেণি ভিত্তিক পেমেন্ট অনুপাত (${monthKey})` : `Payment Ratio (${monthKey})`}
              </h3>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1.5 print:hidden"
              >
                <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
              </button>
            </div>
            <div className="md:hidden print:hidden divide-y divide-slate-100">
              {loadingLedgers ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {isBn ? 'লোড হচ্ছে...' : 'Loading ledgers...'}
                </div>
              ) : (
                classRatioRows.map((r) => (
                  <div key={r.className} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-900">{r.className}</span>
                      <span className="tabular-nums text-slate-600">
                        {isBn ? 'পরিশোধ:' : 'Paid:'} {r.paidStudents} / {r.students}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 bg-slate-50 rounded-lg p-2 tabular-nums">
                      <div>
                        <div className="text-slate-500">{isBn ? 'প্রদেয়' : 'Payable'}</div>
                        <div className="font-medium text-slate-800">{fmtTk(r.net)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{isBn ? 'আদায়' : 'Collected'}</div>
                        <div className="font-semibold text-emerald-700">{fmtTk(r.paid)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{isBn ? 'বকেয়া' : 'Due'}</div>
                        <div className="font-semibold text-rose-700">{fmtTk(r.due)}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-600 rounded-full" style={{ width: `${r.ratio}%` }} />
                      </div>
                      <span className="text-xs font-semibold tabular-nums w-9 text-right">{r.ratio}%</span>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block print:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শ্রেণি' : 'Class'}</th>
                    <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'শিক্ষার্থী (পরিশোধ)' : 'Students (Paid)'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'মোট প্রদেয়' : 'Net Payable'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'আদায়কৃত' : 'Collected'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'বকেয়া' : 'Due'}</th>
                    <th className="text-center px-3 py-2.5 font-semibold w-44">{isBn ? 'অনুপাত' : 'Ratio'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingLedgers ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        {isBn ? 'লোড হচ্ছে...' : 'Loading ledgers...'}
                      </td>
                    </tr>
                  ) : (
                    classRatioRows.map((r) => (
                      <tr key={r.className}>
                        <td className="px-4 py-2.5 font-semibold text-slate-800">{r.className}</td>
                        <td className="px-3 py-2.5 text-center tabular-nums">
                          {r.paidStudents} / {r.students}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{fmtTk(r.net)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 font-medium">{fmtTk(r.paid)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-rose-700">{fmtTk(r.due)}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-blue-600 rounded-full" style={{ width: `${r.ratio}%` }} />
                            </div>
                            <span className="text-xs font-semibold tabular-nums w-9 text-right">{r.ratio}%</span>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 6. HEAD WISE REPORT */}
      {screen === 'fee-rep-headwise' && (
        <>
          {renderFilterBar(true, false)}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                {isBn ? 'খাত ভিত্তিক আদায় রিপোর্ট' : 'Head Wise Collection'} ({monthKey})
              </h3>
              <div className="flex gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      `headwise_${monthKey}.csv`,
                      ['Fee Head', 'Receipts', 'Base', 'Waiver', 'Collected'],
                      headWiseRows.map((h) => [h.headName, h.count, h.base, h.waiver, h.paid])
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
              {headWiseRows.map((h) => (
                <div key={h.headId} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-slate-900">{h.headName}</span>
                    <span className="text-slate-500 tabular-nums">
                      {h.count} {isBn ? 'টি রসিদ' : 'receipts'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 bg-slate-50 rounded-lg p-2 tabular-nums">
                    <div>
                      <div className="text-slate-500">{isBn ? 'মূল ফি' : 'Base'}</div>
                      <div className="font-medium text-slate-800">{fmtTk(h.base)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">{isBn ? 'ছাড়' : 'Waiver'}</div>
                      <div className="font-medium text-amber-700">{fmtTk(h.waiver)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">{isBn ? 'আদায়' : 'Collected'}</div>
                      <div className="font-semibold text-emerald-700">{fmtTk(h.paid)}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block print:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'ফি হেড' : 'Fee Head'}</th>
                    <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'রসিদ সংখ্যা' : 'Count'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'মূল ফি' : 'Base'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'ছাড়' : 'Waiver'}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'আদায়কৃত' : 'Collected'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {headWiseRows.map((h) => (
                    <tr key={h.headId}>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{h.headName}</td>
                      <td className="px-3 py-2.5 text-center tabular-nums">{h.count}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtTk(h.base)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-amber-700">{fmtTk(h.waiver)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-emerald-700">
                        {fmtTk(h.paid)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 7. FEES PORTFOLIO & UNPAID INFO */}
      {(screen === 'fee-rep-portfolio' || screen === 'fee-rep-unpaid') && (
        <>
          {renderFilterBar(true, true)}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                {screen === 'fee-rep-unpaid'
                  ? isBn
                    ? 'বকেয়া শিক্ষার্থীর তালিকা'
                    : 'Unpaid Students'
                  : isBn
                    ? 'শিক্ষার্থী ফি পোর্টফোলিও'
                    : 'Fees Portfolio'}
              </h3>
              <div className="flex gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => {
                    const src =
                      screen === 'fee-rep-unpaid'
                        ? filteredPortfolio.filter((r) => r.dueTotal > 0)
                        : filteredPortfolio;
                    downloadCsv(
                      `${screen}_${monthKey}.csv`,
                      ['ID', 'Roll', 'Name', 'Class', 'Phone', 'Base', 'Waiver', 'Net', 'Paid', 'Due'],
                      src.map((r) => [
                        r.student.studentCode,
                        r.student.roll,
                        r.student.name,
                        r.student.className,
                        r.student.guardianPhone || '',
                        r.baseTotal,
                        r.waiverTotal,
                        r.netTotal,
                        r.paidTotal,
                        r.dueTotal,
                      ])
                    );
                  }}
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
              {(screen === 'fee-rep-unpaid'
                ? filteredPortfolio.filter((r) => r.dueTotal > 0)
                : filteredPortfolio
              ).map((r) => (
                <div key={r.student.id} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{r.student.name}</div>
                      <div className="text-slate-500 tabular-nums">
                        Roll {r.student.roll} · {r.student.studentCode} · {r.student.className} ({r.student.section})
                      </div>
                    </div>
                    {r.student.guardianPhone && (
                      <span className="tabular-nums text-slate-600 shrink-0">{r.student.guardianPhone}</span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 bg-slate-50 rounded-lg p-2 tabular-nums">
                    <div>
                      <div className="text-slate-500">{isBn ? 'প্রদেয়' : 'Net'}</div>
                      <div className="font-medium text-slate-800">{fmtTk(r.netTotal)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">{isBn ? 'পরিশোধ' : 'Paid'}</div>
                      <div className="font-medium text-emerald-700">{fmtTk(r.paidTotal)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">{isBn ? 'বকেয়া' : 'Due'}</div>
                      <div className={`font-semibold ${r.dueTotal > 0 ? 'text-rose-700' : 'text-slate-400'}`}>
                        {fmtTk(r.dueTotal)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block print:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'রোল / আইডি' : 'Roll / ID'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'নাম / শ্রেণি' : 'Student / Class'}</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'ফোন' : 'Guardian Phone'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'প্রদেয়' : 'Net'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'পরিশোধ' : 'Paid'}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'বকেয়া' : 'Due'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(screen === 'fee-rep-unpaid'
                    ? filteredPortfolio.filter((r) => r.dueTotal > 0)
                    : filteredPortfolio
                  ).map((r) => (
                    <tr key={r.student.id}>
                      <td className="px-4 py-2 tabular-nums text-xs">
                        <div className="font-semibold text-slate-800">{r.student.roll}</div>
                        <div className="text-slate-500">{r.student.studentCode}</div>
                      </td>
                      <td className="px-4 py-2">
                        <div className="font-medium text-slate-900">{r.student.name}</div>
                        <div className="text-xs text-slate-500">
                          {r.student.className} · {r.student.section}
                        </div>
                      </td>
                      <td className="px-3 py-2 tabular-nums text-xs text-slate-600">
                        {r.student.guardianPhone || '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtTk(r.netTotal)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{fmtTk(r.paidTotal)}</td>
                      <td
                        className={`px-4 py-2 text-right tabular-nums font-semibold ${
                          r.dueTotal > 0 ? 'text-rose-700' : 'text-slate-400'
                        }`}
                      >
                        {fmtTk(r.dueTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 8. PAID INFO & ONLINE PAYMENT DETAILS */}
      {(screen === 'fee-rep-paid' || screen === 'fee-rep-online') && (
        <>
          {renderFilterBar(true, true)}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                {screen === 'fee-rep-online'
                  ? isBn
                    ? 'অনলাইন / ব্যাংক পেমেন্ট রসিদ'
                    : 'Online / Bank Payment Receipts'
                  : isBn
                    ? 'পরিশোধিত রসিদসমূহ'
                    : 'Paid Fee Receipts'}
              </h3>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1 print:hidden"
              >
                <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
              </button>
            </div>
            <div className="md:hidden print:hidden divide-y divide-slate-100">
              {(screen === 'fee-rep-online' ? onlineReceipts : monthReceipts)
                .filter(
                  (r) =>
                    !q ||
                    r.studentName.toLowerCase().includes(q) ||
                    r.receiptNo.toLowerCase().includes(q) ||
                    r.studentCode.toLowerCase().includes(q)
                )
                .map((r) => (
                  <div key={r.id} className="p-3.5 space-y-1 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-semibold text-blue-700 tabular-nums">{r.receiptNo}</span>
                        <span className="text-slate-500 ml-2 tabular-nums">{r.date}</span>
                      </div>
                      <span className="font-semibold text-emerald-700 tabular-nums text-sm">
                        {fmtTk(r.totalPaid)}
                      </span>
                    </div>
                    <div className="font-medium text-slate-900">{r.studentName}</div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span>
                        {r.className} · {r.section} · Roll {r.roll}
                      </span>
                      <span>
                        {r.paymentMethod}
                        {r.totalWaiver > 0 ? ` · -${fmtTk(r.totalWaiver)}` : ''}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
            <div className="hidden md:block print:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'রসিদ নং / তারিখ' : 'Receipt / Date'}</th>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শিক্ষার্থী' : 'Student'}</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'মাধ্যম' : 'Method'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'ছাড়' : 'Waiver'}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'পরিশোধিত' : 'Paid'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(screen === 'fee-rep-online' ? onlineReceipts : monthReceipts)
                    .filter(
                      (r) =>
                        !q ||
                        r.studentName.toLowerCase().includes(q) ||
                        r.receiptNo.toLowerCase().includes(q) ||
                        r.studentCode.toLowerCase().includes(q)
                    )
                    .map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2 text-xs tabular-nums">
                          <div className="font-semibold text-blue-700">{r.receiptNo}</div>
                          <div className="text-slate-500">{r.date}</div>
                        </td>
                        <td className="px-4 py-2">
                          <div className="font-medium text-slate-900">{r.studentName}</div>
                          <div className="text-xs text-slate-500">
                            {r.className} · {r.section} · Roll {r.roll}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-700">{r.paymentMethod}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-amber-700">
                          {fmtTk(r.totalWaiver)}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums font-semibold text-emerald-700">
                          {fmtTk(r.totalPaid)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 9. WAIVER INFO */}
      {screen === 'fee-rep-waiver' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'সক্রিয় ফি ছাড় / বৃত্তি তালিকা' : 'Active Student Waivers'} ({feeConfig.waivers.length})
            </h3>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1 print:hidden"
            >
              <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
            </button>
          </div>
          <div className="md:hidden print:hidden divide-y divide-slate-100">
            {feeConfig.waivers.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-400">
                {isBn ? 'কোনো ফি ছাড় পাওয়া যায়নি।' : 'No student fee waivers recorded.'}
              </div>
            ) : (
              feeConfig.waivers.map((w) => (
                <div key={w.id} className="p-3.5 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900">
                      {w.studentName} <span className="text-xs text-slate-500 tabular-nums">({w.studentCode})</span>
                    </div>
                    <div className="text-slate-600 mt-0.5">
                      {w.className} · {w.feeHeadName}
                    </div>
                    <div className="text-slate-500 mt-0.5">{w.reason}</div>
                  </div>
                  <span className="font-semibold text-blue-700 tabular-nums text-sm shrink-0">
                    {w.discountType === 'percent' ? `${w.discountValue}%` : fmtTk(w.discountValue)}
                  </span>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block print:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শিক্ষার্থী' : 'Student'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'শ্রেণি' : 'Class'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'ফি হেড' : 'Fee Head'}</th>
                  <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'ছাড়' : 'Discount'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'কারণ' : 'Reason'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {feeConfig.waivers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      {isBn ? 'কোনো ফি ছাড় পাওয়া যায়নি।' : 'No student fee waivers recorded.'}
                    </td>
                  </tr>
                ) : (
                  feeConfig.waivers.map((w) => (
                    <tr key={w.id}>
                      <td className="px-4 py-2 font-medium text-slate-900">
                        {w.studentName}{' '}
                        <span className="text-xs text-slate-500 tabular-nums">({w.studentCode})</span>
                      </td>
                      <td className="px-3 py-2 text-slate-600">{w.className}</td>
                      <td className="px-3 py-2 text-slate-700">{w.feeHeadName}</td>
                      <td className="px-3 py-2 text-center font-semibold text-blue-700 tabular-nums">
                        {w.discountType === 'percent' ? `${w.discountValue}%` : fmtTk(w.discountValue)}
                      </td>
                      <td className="px-4 py-2 text-xs text-slate-600">{w.reason}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 10. FEE REMOVE INFO */}
      {screen === 'fee-rep-remove' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'বাদকৃত ফি অডিট লগ' : 'Fee Removal History'} ({removalLogs.length})
            </h3>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1 print:hidden"
            >
              <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
            </button>
          </div>
          <div className="md:hidden print:hidden divide-y divide-slate-100">
            {removalLogs.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-400">
                {isBn ? 'এখনও কোনো ফি বাদ দেওয়া হয়নি।' : 'No fee removal records yet.'}
              </div>
            ) : (
              removalLogs.map((log) => (
                <div key={log.id} className="p-3.5 space-y-1 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-medium text-slate-900">
                      {log.feeHeadName}
                      {log.subHeadName ? ` → ${log.subHeadName}` : ''}
                    </div>
                    <span className="tabular-nums font-semibold text-rose-700 shrink-0">
                      {fmtTk(log.amount)}
                    </span>
                  </div>
                  <div className="text-slate-500 tabular-nums">
                    {log.removedAt} · <span className="uppercase">{log.kind}</span> · {log.className}
                  </div>
                  <div className="text-slate-600">{log.reason}</div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block print:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'তারিখ' : 'Date'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'ধরন' : 'Type'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'শ্রেণি' : 'Class'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'হেড / সাব-হেড' : 'Fee Item'}</th>
                  <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                  <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'কারণ' : 'Reason'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {removalLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      {isBn ? 'এখনও কোনো ফি বাদ দেওয়া হয়নি।' : 'No fee removal records yet.'}
                    </td>
                  </tr>
                ) : (
                  removalLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="px-4 py-2 tabular-nums text-xs text-slate-600">{log.removedAt}</td>
                      <td className="px-3 py-2 text-xs font-medium uppercase text-slate-600">{log.kind}</td>
                      <td className="px-3 py-2 text-slate-700">{log.className}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {log.feeHeadName}
                        {log.subHeadName ? ` → ${log.subHeadName}` : ''}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-rose-700">{fmtTk(log.amount)}</td>
                      <td className="px-4 py-2 text-xs text-slate-600">{log.reason}</td>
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
