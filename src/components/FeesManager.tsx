import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgePercent,
  CheckCircle2,
  CreditCard,
  Download,
  Layers,
  Plus,
  Printer,
  Receipt,
  Save,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  computeWaiverAmount,
  deleteFeeReceipt,
  getCurrentMonthKey,
  getFeeLedger,
  loadAllFeeLedgers,
  recordFeeReceipt,
  removeAutoAccountVoucher,
  saveFeeConfig,
  syncInstituteFeeStats,
  upsertAutoAccountVoucher,
} from '../services/financeService';
import { dispatchSmsCampaign } from '../services/utilitiesService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  FeeClassMappingItem,
  FeeConfigPayload,
  FeeFrequency,
  FeeHeadItem,
  FeeLedgerDoc,
  FeePaymentMethod,
  FeeReceiptLineItem,
  FeeReceiptRecord,
  Institute,
  InstituteStats,
  StudentFeeWaiverItem,
  StudentRecord,
} from '../types/portal';

interface FeesManagerProps {
  mode: 'fee-setup' | 'fee-collect';
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  feeConfig: FeeConfigPayload;
  students: StudentRecord[];
  onFeeConfigUpdated: (nextConfig: FeeConfigPayload, nextStats: InstituteStats) => void;
  onInstituteStatsUpdated: (nextStats: InstituteStats) => void;
  onSmsBalancesUpdated?: (masking: number, nonMasking: number) => void;
  onGoCollect: () => void;
  onGoSetup: () => void;
  onGoEnroll: () => void;
  initialSetupTab?: 'mappings' | 'heads' | 'waivers';
  initialCollectTab?: 'roster' | 'receipts';
}

function getTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export const FeesManager: React.FC<FeesManagerProps> = ({
  mode,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  feeConfig,
  students,
  onFeeConfigUpdated,
  onInstituteStatsUpdated,
  onSmsBalancesUpdated,
  onGoCollect,
  onGoSetup,
  onGoEnroll,
  initialSetupTab,
  initialCollectTab,
}) => {
  const { tx } = useLanguage();
  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
  const gCfg = masterConfig.generalConfig;
  const allowBackdated = (gCfg?.allowBackdatedCollection || 'yes') !== 'no';
  const prevUnpaidMode = gCfg?.previousUnpaidFeeCheck || 'omit';
  const autoSmsOnPay = (gCfg?.autoSmsInCollection || 'no') === 'yes';
  const sendReceiptRefInSms = (gCfg?.sendReceiptLinkWithPaidSms || 'yes') !== 'no';
  const defaultSmsChannel: 'masking' | 'non-masking' =
    (gCfg?.defaultSmsType || 'Non-Masking') === 'Masking' ? 'masking' : 'non-masking';
  const receiptFormat = gCfg?.quickCollectionReceiptType || 'A5 Single v2';

  // Setup state
  const [setupTab, setSetupTab] = useState<'mappings' | 'heads' | 'waivers'>(
    initialSetupTab || 'mappings'
  );
  const [newHeadName, setNewHeadName] = useState('');
  const [newHeadFreq, setNewHeadFreq] = useState<FeeFrequency>('Monthly');

  const [mapYear, setMapYear] = useState(defaultYear);
  const [mapDept, setMapDept] = useState(masterConfig.departments[0] || 'School');
  const [mapClass, setMapClass] = useState(masterConfig.classes[0] || 'Six');
  const [mapHeadId, setMapHeadId] = useState(feeConfig.feeHeads[0]?.id || '');
  const [mapAmount, setMapAmount] = useState('500');

  const [waiverSearch, setWaiverSearch] = useState('');
  const [waiverStudentId, setWaiverStudentId] = useState('');
  const [waiverHeadId, setWaiverHeadId] = useState(feeConfig.feeHeads[0]?.id || '');
  const [waiverType, setWaiverType] = useState<'percent' | 'fixed'>('percent');
  const [waiverValue, setWaiverValue] = useState('50');
  const [waiverReason, setWaiverReason] = useState('Merit Scholarship');

  // Collect state
  const [collectTab, setCollectTab] = useState<'roster' | 'receipts'>(
    initialCollectTab || 'roster'
  );

  useEffect(() => {
    if (initialSetupTab) setSetupTab(initialSetupTab);
  }, [initialSetupTab]);

  useEffect(() => {
    if (initialCollectTab) setCollectTab(initialCollectTab);
  }, [initialCollectTab]);
  const [colYear, setColYear] = useState(defaultYear);
  const [colDept, setColDept] = useState(masterConfig.departments[0] || 'School');
  const [colClass, setColClass] = useState(masterConfig.classes[0] || 'Six');
  const [colShift, setColShift] = useState(masterConfig.shifts[0] || 'Day');
  const [colSection, setColSection] = useState(masterConfig.sections[0] || 'A');
  const [colMonth, setColMonth] = useState<string>(getCurrentMonthKey);
  const [colSearch, setColSearch] = useState('');

  const [ledger, setLedger] = useState<FeeLedgerDoc | null>(null);
  const [allLedgers, setAllLedgers] = useState<FeeLedgerDoc[]>([]);
  const [loadingLedger, setLoadingLedger] = useState(false);

  // Payment Modal State
  const [payingStudent, setPayingStudent] = useState<StudentRecord | null>(null);
  const [payDrafts, setPayDrafts] = useState<Record<string, string>>({});
  const [payDate, setPayDate] = useState(getTodayStr);
  const [payMethod, setPayMethod] = useState<FeePaymentMethod>('Cash');
  const [payNote, setPayNote] = useState('');
  const [printableReceipt, setPrintableReceipt] = useState<FeeReceiptRecord | null>(null);

  const [confirmVoidReceiptId, setConfirmVoidReceiptId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const mapClassOptions = useMemo(() => {
    const mapped = (mappingsConfig?.rows || [])
      .filter((r) => r.active && r.department === mapDept)
      .map((r) => r.className);
    const unique = Array.from(new Set(mapped));
    return unique.length > 0 ? unique : masterConfig.classes;
  }, [mappingsConfig, mapDept, masterConfig.classes]);

  useEffect(() => {
    if (mapClassOptions.length > 0 && !mapClassOptions.includes(mapClass)) {
      setMapClass(mapClassOptions[0]);
    }
  }, [mapClassOptions, mapClass]);

  const colClassOptions = useMemo(() => {
    const mapped = (mappingsConfig?.rows || [])
      .filter((r) => r.active && r.department === colDept)
      .map((r) => r.className);
    const unique = Array.from(new Set(mapped));
    return unique.length > 0 ? unique : masterConfig.classes;
  }, [mappingsConfig, colDept, masterConfig.classes]);

  useEffect(() => {
    if (colClassOptions.length > 0 && !colClassOptions.includes(colClass)) {
      setColClass(colClassOptions[0]);
    }
  }, [colClassOptions, colClass]);

  // Load class ledger in fee-collect mode
  useEffect(() => {
    if (mode !== 'fee-collect') return;
    let cancelled = false;
    setLoadingLedger(true);
    setFeedback(null);

    getFeeLedger(institute.id, colYear, colDept, colClass)
      .then((docData) => {
        if (!cancelled) setLedger(docData);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text:
              err instanceof Error
                ? err.message
                : tx('Unable to load class fee ledger.', 'শ্রেণির ফি লেজার লোড করা যায়নি।'),
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLedger(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, colYear, colDept, colClass]);

  useEffect(() => {
    if (mode !== 'fee-collect' || prevUnpaidMode !== 'carry') {
      setAllLedgers([]);
      return;
    }
    let cancelled = false;
    loadAllFeeLedgers(institute.id)
      .then((list) => {
        if (!cancelled) setAllLedgers(list);
      })
      .catch(() => {
        if (!cancelled) setAllLedgers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, prevUnpaidMode]);

  const persistFeeConfig = async (nextConfig: FeeConfigPayload, msg: string) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const mergedConfig: FeeConfigPayload = {
        ...feeConfig,
        ...nextConfig,
      };
      await saveFeeConfig(institute.id, currentUid, mergedConfig);
      const nextStats = await syncInstituteFeeStats(institute, students, mergedConfig);
      onFeeConfigUpdated(mergedConfig, nextStats);
      setFeedback({ type: 'success', text: msg });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to save fee configuration.', 'ফি কনফিগারেশন সংরক্ষণ করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  // Setup Handlers
  const handleAddFeeHead = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newHeadName.trim();
    if (!name || !canEdit) return;
    const newItem: FeeHeadItem = {
      id: `fhead-${Date.now().toString(36)}`,
      name,
      frequency: newHeadFreq,
      active: true,
    };
    const nextConfig: FeeConfigPayload = {
      ...feeConfig,
      feeHeads: [...feeConfig.feeHeads, newItem],
    };
    setNewHeadName('');
    await persistFeeConfig(nextConfig, tx(`Added fee head "${name}".`, `ফি খাত "${name}" যোগ করা হয়েছে।`));
  };

  const handleToggleHeadActive = async (id: string) => {
    if (!canEdit) return;
    const nextConfig: FeeConfigPayload = {
      ...feeConfig,
      feeHeads: feeConfig.feeHeads.map((h) => (h.id === id ? { ...h, active: !h.active } : h)),
    };
    await persistFeeConfig(nextConfig, tx('Fee head status updated.', 'ফি খাতের অবস্থা হালনাগাদ হয়েছে।'));
  };

  const handleAddMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const head = feeConfig.feeHeads.find((h) => h.id === mapHeadId);
    const amt = Math.max(0, Number(mapAmount) || 0);
    if (!head || amt <= 0) {
      setFeedback({
        type: 'error',
        text: tx(
          'Select a fee head and enter an amount above 0.',
          'একটি ফি খাত নির্বাচন করুন এবং 0-এর বেশি পরিমাণ লিখুন।'
        ),
      });
      return;
    }

    const existsIdx = feeConfig.feeMappings.findIndex(
      (m) =>
        m.academicYear === mapYear &&
        m.department === mapDept &&
        m.className === mapClass &&
        m.feeHeadId === head.id
    );

    let nextMappings: FeeClassMappingItem[];
    if (existsIdx >= 0) {
      nextMappings = feeConfig.feeMappings.map((m, idx) =>
        idx === existsIdx ? { ...m, amount: amt, feeHeadName: head.name, active: true } : m
      );
    } else {
      const row: FeeClassMappingItem = {
        id: `fmap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        academicYear: mapYear,
        department: mapDept,
        className: mapClass,
        feeHeadId: head.id,
        feeHeadName: head.name,
        amount: amt,
        active: true,
      };
      nextMappings = [row, ...feeConfig.feeMappings];
    }

    await persistFeeConfig(
      { ...feeConfig, feeMappings: nextMappings },
      tx(
        `Saved ${head.name} (৳${amt.toLocaleString('en-US')}) for ${mapDept} · ${mapClass}.`,
        `${mapDept} · ${mapClass}-এর জন্য ${head.name} (৳${amt.toLocaleString('en-US')}) সংরক্ষিত হয়েছে।`
      )
    );
  };

  const handleDeleteMapping = async (id: string) => {
    if (!canEdit) return;
    const nextConfig: FeeConfigPayload = {
      ...feeConfig,
      feeMappings: feeConfig.feeMappings.filter((m) => m.id !== id),
    };
    await persistFeeConfig(nextConfig, tx('Removed class fee mapping.', 'শ্রেণির ফি ম্যাপিং মুছে ফেলা হয়েছে।'));
  };

  const activeStudentsForWaiver = useMemo(() => {
    const q = waiverSearch.trim().toLowerCase();
    return students
      .filter((s) => s.status === 'active')
      .filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.studentCode.toLowerCase().includes(q) ||
          s.roll.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [students, waiverSearch]);

  const handleAddWaiver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const stu = students.find((s) => s.id === waiverStudentId);
    const head = feeConfig.feeHeads.find((h) => h.id === waiverHeadId);
    const val = Math.max(0, Number(waiverValue) || 0);
    if (!stu || !head || val <= 0) {
      setFeedback({
        type: 'error',
        text: tx(
          'Select a student, fee head, and valid discount.',
          'শিক্ষার্থী, ফি খাত এবং সঠিক ছাড়ের পরিমাণ নির্বাচন করুন।'
        ),
      });
      return;
    }

    const waiver: StudentFeeWaiverItem = {
      id: `wv-${Date.now().toString(36)}`,
      studentId: stu.id,
      studentCode: stu.studentCode,
      studentName: stu.name,
      department: stu.department,
      className: stu.className,
      feeHeadId: head.id,
      feeHeadName: head.name,
      discountType: waiverType,
      discountValue: val,
      reason: waiverReason.trim() || 'Concession',
      active: true,
    };
    await persistFeeConfig(
      { ...feeConfig, waivers: [waiver, ...feeConfig.waivers] },
      tx(
        `Assigned waiver to ${stu.name} (${stu.studentCode}).`,
        `${stu.name} (${stu.studentCode})-কে ফি ছাড় দেওয়া হয়েছে।`
      )
    );
  };

  const handleDeleteWaiver = async (id: string) => {
    if (!canEdit) return;
    await persistFeeConfig(
      { ...feeConfig, waivers: feeConfig.waivers.filter((w) => w.id !== id) },
      tx('Student fee waiver removed.', 'শিক্ষার্থীর ফি ছাড় মুছে ফেলা হয়েছে।')
    );
  };

  // Collection Helpers
  const classFeeMappings = useMemo(
    () =>
      feeConfig.feeMappings.filter(
        (m) =>
          m.active &&
          m.academicYear === colYear &&
          m.department === colDept &&
          m.className === colClass
      ),
    [feeConfig.feeMappings, colYear, colDept, colClass]
  );

  const headFreqMap = useMemo(() => {
    const map = new Map<string, FeeFrequency>();
    for (const h of feeConfig.feeHeads) map.set(h.id, h.frequency);
    return map;
  }, [feeConfig.feeHeads]);

  const matchingStudents = useMemo(() => {
    const q = colSearch.trim().toLowerCase();
    return students
      .filter(
        (s) =>
          s.status === 'active' &&
          s.academicYear === colYear &&
          s.department === colDept &&
          s.className === colClass &&
          s.shift === colShift &&
          s.section === colSection
      )
      .filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.studentCode.toLowerCase().includes(q) ||
          s.roll.toLowerCase().includes(q)
      )
      .sort((a, b) => (Number(a.roll) || 999999) - (Number(b.roll) || 999999));
  }, [students, colYear, colDept, colClass, colShift, colSection, colSearch]);

  const computeLateFineForDate = (
    refDate: string,
    breakdown: Array<{ feeHeadId: string; remaining: number }>,
    alreadyPaidLateFeeInMonth: number
  ) => {
    const setups = (feeConfig.feeDateSetups || []).filter(
      (d) =>
        d.academicYear === colYear &&
        d.department === colDept &&
        d.className === colClass &&
        (!d.monthKey || d.monthKey === colMonth) &&
        d.fineAmount > 0 &&
        Boolean(d.dueDate) &&
        refDate > d.dueDate
    );
    if (setups.length === 0) return 0;
    let totalFine = 0;
    for (const item of breakdown) {
      if (item.remaining <= 0) continue;
      const match = setups.find((s) => s.feeHeadId === item.feeHeadId);
      if (match) totalFine += match.fineAmount;
    }
    return Math.max(0, totalFine - alreadyPaidLateFeeInMonth);
  };

  const studentFeeSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        expectedNet: number;
        paid: number;
        due: number;
        lateFine: number;
        lateFeePaidMonth: number;
        priorUnpaid: number;
        breakdown: Array<{
          feeHeadId: string;
          feeHeadName: string;
          base: number;
          waiver: number;
          net: number;
          alreadyPaid: number;
          remaining: number;
        }>;
      }
    >();

    const todayStr = getTodayStr();
    const receipts = ledger?.receipts || [];
    for (const stu of matchingStudents) {
      const stuReceipts = receipts.filter((r) => r.studentId === stu.id);
      const monthPaid: Record<string, number> = {};
      const yearPaid: Record<string, number> = {};
      let lateFeePaidMonth = 0;
      let settledPrior = 0;
      for (const r of stuReceipts) {
        for (const it of r.items || []) {
          yearPaid[it.feeHeadId] = (yearPaid[it.feeHeadId] || 0) + Number(it.paidAmount || 0);
          if (r.monthKey === colMonth) {
            monthPaid[it.feeHeadId] = (monthPaid[it.feeHeadId] || 0) + Number(it.paidAmount || 0);
            if (it.feeHeadId === 'late-fee') {
              lateFeePaidMonth += Number(it.paidAmount || 0);
            }
          }
          if (it.feeHeadId === 'prev-unpaid') {
            settledPrior += Number(it.paidAmount || 0);
          }
        }
      }

      let expectedNet = 0;
      let paid = 0;
      let due = 0;
      const breakdown = classFeeMappings.map((m) => {
        const waiver = computeWaiverAmount(m.amount, stu.id, m.feeHeadId, feeConfig);
        const net = Math.max(0, m.amount - waiver);
        const freq = headFreqMap.get(m.feeHeadId) || 'Monthly';
        const alreadyPaid =
          freq === 'Monthly' ? monthPaid[m.feeHeadId] || 0 : yearPaid[m.feeHeadId] || 0;
        const remaining = Math.max(0, net - alreadyPaid);
        expectedNet += net;
        paid += alreadyPaid;
        due += remaining;
        return {
          feeHeadId: m.feeHeadId,
          feeHeadName: m.feeHeadName,
          base: m.amount,
          waiver,
          net,
          alreadyPaid,
          remaining,
        };
      });

      const lateFine = computeLateFineForDate(todayStr, breakdown, lateFeePaidMonth);

      let priorUnpaid = 0;
      if (prevUnpaidMode === 'carry') {
        const curYearNum = Number(colYear);
        let rawPrior = 0;
        for (const l of allLedgers) {
          if (Number(l.academicYear) < curYearNum && l.receipts.some((r) => r.studentId === stu.id)) {
            const yMappings = feeConfig.feeMappings.filter(
              (m) =>
                m.active &&
                m.academicYear === l.academicYear &&
                m.department === l.department &&
                m.className === l.className
            );
            const expectedPrevYear = yMappings.reduce((sum, m) => {
              const w = computeWaiverAmount(m.amount, stu.id, m.feeHeadId, feeConfig);
              return sum + Math.max(0, m.amount - w);
            }, 0);
            const paidPrevYear = l.receipts
              .filter((r) => r.studentId === stu.id)
              .reduce((sum, r) => sum + Number(r.totalPaid || 0), 0);
            rawPrior += Math.max(0, expectedPrevYear - paidPrevYear);
          }
        }
        const admMonth =
          stu.admissionDate && stu.admissionDate.startsWith(colYear)
            ? stu.admissionDate.slice(0, 7)
            : `${colYear}-01`;
        const curMonthIdx = Number(colMonth.slice(5, 7)) || 1;
        const startMonthIdx = admMonth.startsWith(colYear) ? Number(admMonth.slice(5, 7)) || 1 : 1;
        if (curMonthIdx > startMonthIdx) {
          for (let mIdx = startMonthIdx; mIdx < curMonthIdx; mIdx += 1) {
            const mk = `${colYear}-${String(mIdx).padStart(2, '0')}`;
            const paidInMk: Record<string, number> = {};
            for (const r of stuReceipts) {
              if (r.monthKey === mk) {
                for (const it of r.items || []) {
                  paidInMk[it.feeHeadId] = (paidInMk[it.feeHeadId] || 0) + Number(it.paidAmount || 0);
                }
              }
            }
            for (const mapItem of classFeeMappings) {
              if ((headFreqMap.get(mapItem.feeHeadId) || 'Monthly') !== 'Monthly') continue;
              const w = computeWaiverAmount(mapItem.amount, stu.id, mapItem.feeHeadId, feeConfig);
              const net = Math.max(0, mapItem.amount - w);
              rawPrior += Math.max(0, net - (paidInMk[mapItem.feeHeadId] || 0));
            }
          }
        }
        priorUnpaid = Math.max(0, rawPrior - settledPrior);
      }

      map.set(stu.id, {
        expectedNet,
        paid,
        due,
        lateFine,
        lateFeePaidMonth,
        priorUnpaid,
        breakdown,
      });
    }
    return map;
  }, [
    matchingStudents,
    ledger,
    allLedgers,
    classFeeMappings,
    feeConfig,
    headFreqMap,
    colYear,
    colDept,
    colClass,
    colMonth,
    prevUnpaidMode,
  ]);

  const openPaymentModal = (stu: StudentRecord) => {
    const info = studentFeeSummary.get(stu.id);
    const today = getTodayStr();
    const nextDrafts: Record<string, string> = {};
    for (const item of info?.breakdown || []) {
      nextDrafts[item.feeHeadId] = String(item.remaining);
    }
    const fineAmt = computeLateFineForDate(
      today,
      info?.breakdown || [],
      info?.lateFeePaidMonth || 0
    );
    if (fineAmt > 0) {
      nextDrafts['late-fee'] = String(fineAmt);
    }
    if (prevUnpaidMode === 'carry' && (info?.priorUnpaid || 0) > 0) {
      nextDrafts['prev-unpaid'] = String(info!.priorUnpaid);
    }
    setPayDrafts(nextDrafts);
    setPayNote('');
    setPayMethod('Cash');
    setPayDate(today);
    setPayingStudent(stu);
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !payingStudent) return;
    const todayStr = getTodayStr();
    if (!allowBackdated && payDate < todayStr) {
      setFeedback({
        type: 'error',
        text: tx(
          'Backdated fee collection is disabled in General Configuration.',
          'জেনারেল কনফিগারেশন অনুযায়ী পূর্বের তারিখে ফি আদায় বন্ধ রয়েছে।'
        ),
      });
      return;
    }

    const info = studentFeeSummary.get(payingStudent.id);
    if (!info) return;

    const lineItems: FeeReceiptLineItem[] = [];
    let totalBase = 0;
    let totalWaiver = 0;
    let totalPaid = 0;

    for (const b of info.breakdown) {
      const amt = Math.max(0, Math.round(Number(payDrafts[b.feeHeadId]) || 0));
      if (amt <= 0) continue;
      lineItems.push({
        feeHeadId: b.feeHeadId,
        feeHeadName: b.feeHeadName,
        baseAmount: b.base,
        waiverAmount: b.waiver,
        netAmount: b.net,
        paidAmount: amt,
      });
      totalBase += b.base;
      totalWaiver += b.waiver;
      totalPaid += amt;
    }

    const lateFineAmt = Math.max(0, Math.round(Number(payDrafts['late-fee']) || 0));
    if (lateFineAmt > 0) {
      lineItems.push({
        feeHeadId: 'late-fee',
        feeHeadName: tx('Late Fee Fine', 'বিলম্ব জরিমানা'),
        baseAmount: lateFineAmt,
        waiverAmount: 0,
        netAmount: lateFineAmt,
        paidAmount: lateFineAmt,
      });
      totalBase += lateFineAmt;
      totalPaid += lateFineAmt;
    }

    const prevDueAmt = Math.max(0, Math.round(Number(payDrafts['prev-unpaid']) || 0));
    if (prevDueAmt > 0) {
      lineItems.push({
        feeHeadId: 'prev-unpaid',
        feeHeadName: tx('Previous Unpaid Dues', 'পূর্বের বকেয়া'),
        baseAmount: prevDueAmt,
        waiverAmount: 0,
        netAmount: prevDueAmt,
        paidAmount: prevDueAmt,
      });
      totalBase += prevDueAmt;
      totalPaid += prevDueAmt;
    }

    if (lineItems.length === 0 || totalPaid <= 0) {
      setFeedback({
        type: 'error',
        text: tx(
          'Enter at least one fee amount greater than ৳0.',
          'কমপক্ষে একটি খাতে ৳0-এর বেশি পরিমাণ লিখুন।'
        ),
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const receiptNo = `RCP-${colMonth.replace('-', '')}-${String(
        (ledger?.receipts.length || 0) + 1
      ).padStart(4, '0')}`;
      const receipt: FeeReceiptRecord = {
        id: `rcp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        receiptNo,
        date: payDate,
        monthKey: colMonth,
        studentId: payingStudent.id,
        studentCode: payingStudent.studentCode,
        studentName: payingStudent.name,
        roll: payingStudent.roll,
        department: payingStudent.department,
        className: payingStudent.className,
        shift: payingStudent.shift,
        section: payingStudent.section,
        items: lineItems,
        totalBase,
        totalWaiver,
        totalPaid,
        paymentMethod: payMethod,
        note: payNote.trim(),
        collectedByUid: currentUid,
      };

      const res = await recordFeeReceipt({
        institute,
        uid: currentUid,
        academicYear: colYear,
        department: colDept,
        className: colClass,
        receipt,
        students,
        feeConfig,
      });

      // Non-fatal auto-post income voucher to General Accounts
      try {
        await upsertAutoAccountVoucher(institute.id, currentUid, colMonth, {
          id: `auto_fee_${receipt.id}`,
          voucherNo: `INC-${receipt.receiptNo}`,
          date: receipt.date,
          voucherType: 'Income',
          subType: 'Receipt',
          accountHeadId: 'auto_fee_collection',
          accountHeadName: 'Student Tuition & Fees',
          paymentMode: receipt.paymentMethod,
          toMode: '',
          amount: receipt.totalPaid,
          description: `${receipt.studentName} (${receipt.studentCode}) · ${receipt.className} (${receipt.receiptNo})`,
          reference: receipt.receiptNo,
          createdByUid: currentUid,
        });
      } catch {
        // Non-blocking: role permissions may restrict General Accounts access
      }

      // Non-fatal auto SMS notification on collection
      let smsSuffix = '';
      if (autoSmsOnPay && payingStudent.guardianPhone) {
        try {
          const refPart = sendReceiptRefInSms
            ? ` Receipt: ${receipt.receiptNo} (${typeof window !== 'undefined' ? window.location.origin : ''}/?receipt=${receipt.receiptNo})`
            : '';
          const smsRes = await dispatchSmsCampaign({
            institute,
            uid: currentUid,
            yearId: colYear,
            channel: defaultSmsChannel,
            audienceLabel: `Fee Receipt ${receipt.receiptNo}`,
            phones: [payingStudent.guardianPhone],
            message: `Fee Paid: BDT ${receipt.totalPaid} for ${payingStudent.name} (${payingStudent.studentCode}).${refPart} - ${institute.name}`,
          });
          onSmsBalancesUpdated?.(smsRes.nextMasking, smsRes.nextNonMasking);
          smsSuffix = tx(' · SMS sent', ' · এসএমএস পাঠানো হয়েছে');
        } catch {
          // Non-blocking if SMS credits or permissions are unavailable
        }
      }

      setLedger(res.ledger);
      if (prevUnpaidMode === 'carry') {
        setAllLedgers((prev) =>
          prev.some((l) => l.ledgerId === res.ledger.ledgerId)
            ? prev.map((l) => (l.ledgerId === res.ledger.ledgerId ? res.ledger : l))
            : [...prev, res.ledger]
        );
      }
      onInstituteStatsUpdated(res.nextStats);
      setPayingStudent(null);
      setPrintableReceipt(receipt);
      setFeedback({
        type: 'success',
        text:
          tx(
            `Collected ৳${totalPaid.toLocaleString('en-US')} from ${payingStudent.name} (${receiptNo}).`,
            `${payingStudent.name}-এর কাছ থেকে ৳${totalPaid.toLocaleString('en-US')} আদায় করা হয়েছে (${receiptNo})।`
          ) + smsSuffix,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to save fee receipt.', 'ফি রসিদ সংরক্ষণ করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleVoidReceipt = async (receiptId: string) => {
    if (!canEdit || !ledger) return;
    setSaving(true);
    setFeedback(null);
    const voidTarget = ledger.receipts.find((r) => r.id === receiptId);
    try {
      const res = await deleteFeeReceipt({
        institute,
        uid: currentUid,
        ledger,
        receiptId,
        students,
        feeConfig,
      });
      if (voidTarget) {
        try {
          await removeAutoAccountVoucher(
            institute.id,
            currentUid,
            voidTarget.monthKey,
            `auto_fee_${voidTarget.id}`
          );
        } catch {
          // Non-blocking if General Accounts is restricted
        }
      }
      setLedger(res.ledger);
      if (prevUnpaidMode === 'carry') {
        setAllLedgers((prev) =>
          prev.map((l) => (l.ledgerId === res.ledger.ledgerId ? res.ledger : l))
        );
      }
      onInstituteStatsUpdated(res.nextStats);
      setConfirmVoidReceiptId(null);
      setFeedback({
        type: 'success',
        text: tx(
          'Receipt voided and institute fee stats updated.',
          'রসিদ বাতিল করা হয়েছে এবং প্রতিষ্ঠানের ফি হিসাব হালনাগাদ হয়েছে।'
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error ? err.message : tx('Unable to void receipt.', 'রসিদ বাতিল করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  const exportReceiptsCsv = () => {
    const list = ledger?.receipts || [];
    const headers = [
      'Receipt No',
      'Date',
      'Month',
      'Student ID',
      'Roll',
      'Student Name',
      'Section',
      'Method',
      'Waiver',
      'Paid Amount',
    ];
    const rows = list.map((r) =>
      [
        r.receiptNo,
        r.date,
        r.monthKey,
        r.studentCode,
        r.roll,
        r.studentName,
        r.section,
        r.paymentMethod,
        String(r.totalWaiver),
        String(r.totalPaid),
      ]
        .map((v) => `"${v.replace(/"/g, '""')}"`)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${institute.code}_fee_receipts_${colClass}_${colYear}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // -------------------------------------------------------------------------
  // MODE 1: FEE MAPPING & WAIVER SETUP
  // -------------------------------------------------------------------------
  if (mode === 'fee-setup') {
    return (
      <div className="space-y-5">
        {!canEdit && (
          <div className="px-4 py-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 text-xs">
            {tx(
              'You have view-only access. Fee mapping, heads, and waivers cannot be modified.',
              'আপনার শুধুমাত্র দেখার অনুমতি রয়েছে। ফি ম্যাপিং, খাত এবং ছাড় পরিবর্তন করা যাবে না।'
            )}
          </div>
        )}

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
              {tx('Fee Mapping & Student Waivers', 'ফি ম্যাপিং ও শিক্ষার্থী ছাড়')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {tx(
                'Define fee heads, assign class-wise amounts across School, College & Madrasah wings, and grant waivers.',
                'ফি খাত নির্ধারণ করুন, স্কুল, কলেজ ও মাদরাসার শ্রেণি অনুযায়ী ফি সেট করুন এবং ছাড় প্রদান করুন।'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap max-w-full rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setSetupTab('mappings')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  setupTab === 'mappings' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {tx('Class Mapping', 'শ্রেণি ম্যাপিং')} ({feeConfig.feeMappings.length.toLocaleString('en-US')})
              </button>
              <button
                type="button"
                onClick={() => setSetupTab('heads')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  setupTab === 'heads' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {tx('Fee Heads', 'ফি খাতসমূহ')} ({feeConfig.feeHeads.length.toLocaleString('en-US')})
              </button>
              <button
                type="button"
                onClick={() => setSetupTab('waivers')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  setupTab === 'waivers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {tx('Waivers', 'ফি ছাড়')} ({feeConfig.waivers.length.toLocaleString('en-US')})
              </button>
            </div>
            <button
              type="button"
              onClick={onGoCollect}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
            >
              {tx('Quick Collection', 'দ্রুত ফি আদায়')}
            </button>
          </div>
        </div>

        {setupTab === 'mappings' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {canEdit && (
              <form
                onSubmit={handleAddMapping}
                className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 self-start"
              >
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#2563eb]" />
                  <h2 className="text-sm font-bold text-slate-900">
                    {tx('Assign Class Fee', 'শ্রেণির ফি নির্ধারণ')}
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {tx('Academic Year', 'শিক্ষাবর্ষ')}
                    </label>
                    <select
                      value={mapYear}
                      onChange={(e) => setMapYear(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
                    >
                      {masterConfig.academicYears.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {tx('Department / Wing', 'বিভাগ / শাখা')}
                    </label>
                    <select
                      value={mapDept}
                      onChange={(e) => setMapDept(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {masterConfig.departments.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Class', 'শ্রেণি')}
                  </label>
                  <select
                    value={mapClass}
                    onChange={(e) => setMapClass(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {mapClassOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Fee Head', 'ফি খাত')}
                  </label>
                  <select
                    value={mapHeadId}
                    onChange={(e) => setMapHeadId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {feeConfig.feeHeads
                      .filter((h) => h.active)
                      .map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} ({h.frequency})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Amount (৳ BDT)', 'পরিমাণ (৳ টাকা)')}
                  </label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min={1}
                    required
                    value={mapAmount}
                    onChange={(e) => setMapAmount(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? tx('Saving...', 'সংরক্ষণ হচ্ছে...') : tx('Save Fee Mapping', 'ফি ম্যাপিং সংরক্ষণ করুন')}</span>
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
                  {tx('Class-Wise Fee Schedule', 'শ্রেণিভিত্তিক ফি তালিকা')}
                </h2>
                <span className="text-xs text-slate-500 font-mono-num">
                  {feeConfig.feeMappings.length.toLocaleString('en-US')} {tx('rules', 'টি নিয়ম')}
                </span>
              </div>

              {feeConfig.feeMappings.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {tx('No fee mappings configured yet.', 'এখনও কোনো ফি ম্যাপিং সেট করা হয়নি।')}
                </div>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-slate-100">
                    {feeConfig.feeMappings.map((m) => (
                      <div key={m.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{m.feeHeadName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono-num">
                            {m.academicYear} · {m.department} · {m.className}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono-num font-bold text-[#2563eb] text-sm">
                            ৳{m.amount.toLocaleString('en-US')}
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMapping(m.id)}
                              className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                              title={tx('Delete mapping', 'ম্যাপিং মুছুন')}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2.5 px-4">{tx('Year', 'সাল')}</th>
                          <th className="py-2.5 px-3">{tx('Department', 'বিভাগ')}</th>
                          <th className="py-2.5 px-3">{tx('Class', 'শ্রেণি')}</th>
                          <th className="py-2.5 px-3">{tx('Fee Head', 'ফি খাত')}</th>
                          <th className="py-2.5 px-3 text-right">{tx('Amount', 'পরিমাণ')}</th>
                          {canEdit && <th className="py-2.5 px-4 text-right">{tx('Remove', 'মুছুন')}</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {feeConfig.feeMappings.map((m) => (
                          <tr key={m.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-700">
                              {m.academicYear}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">{m.department}</td>
                            <td className="py-2.5 px-3 font-medium text-slate-900">{m.className}</td>
                            <td className="py-2.5 px-3 text-slate-800">{m.feeHeadName}</td>
                            <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#2563eb]">
                              ৳{m.amount.toLocaleString('en-US')}
                            </td>
                            {canEdit && (
                              <td className="py-2.5 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMapping(m.id)}
                                  className="p-1 text-slate-400 hover:text-rose-600"
                                  title={tx('Delete mapping', 'ম্যাপিং মুছুন')}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {setupTab === 'heads' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {canEdit && (
              <form
                onSubmit={handleAddFeeHead}
                className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4 self-start"
              >
                <h2 className="text-sm font-bold text-slate-900">
                  {tx('Create Fee Head', 'নতুন ফি খাত তৈরি')}
                </h2>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Fee Head Name *', 'ফি খাতের নাম *')}
                  </label>
                  <input
                    type="text"
                    required
                    value={newHeadName}
                    onChange={(e) => setNewHeadName(e.target.value)}
                    placeholder={tx(
                      'e.g. Lab Fee / Madrasah Lillah Fund',
                      'যেমন: ল্যাব ফি / মাদরাসা লিল্লাহ ফান্ড'
                    )}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Billing Frequency', 'বিলের ধরন')}
                  </label>
                  <select
                    value={newHeadFreq}
                    onChange={(e) => setNewHeadFreq(e.target.value as FeeFrequency)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Monthly">{tx('Monthly', 'মাসিক')}</option>
                    <option value="One-Time">{tx('One-Time (Yearly)', 'এককালীন (বাৎসরিক)')}</option>
                    <option value="Per-Exam">{tx('Per-Exam', 'পরীক্ষা প্রতি')}</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Add Fee Head', 'ফি খাত যোগ করুন')}</span>
                </button>
              </form>
            )}

            <div
              className={`${
                canEdit ? 'lg:col-span-8' : 'lg:col-span-12'
              } bg-white border border-slate-200 rounded-xl overflow-hidden`}
            >
              <div className="md:hidden divide-y divide-slate-100">
                {feeConfig.feeHeads.map((h) => (
                  <div key={h.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{h.name}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{h.frequency}</div>
                    </div>
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => handleToggleHeadActive(h.id)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-semibold shrink-0 ${
                          h.active
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        {h.active ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                      </button>
                    ) : (
                      <span className="text-xs font-semibold shrink-0">
                        {h.active ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-3 px-4">{tx('Fee Head Name', 'ফি খাতের নাম')}</th>
                      <th className="py-3 px-3">{tx('Frequency', 'ধরন')}</th>
                      <th className="py-3 px-4 text-right">{tx('Status', 'অবস্থা')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {feeConfig.feeHeads.map((h) => (
                      <tr key={h.id}>
                        <td className="py-3 px-4 font-semibold text-slate-900">{h.name}</td>
                        <td className="py-3 px-3 text-slate-600">{h.frequency}</td>
                        <td className="py-3 px-4 text-right">
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() => handleToggleHeadActive(h.id)}
                              className={`font-semibold hover:underline ${
                                h.active ? 'text-emerald-700' : 'text-slate-400'
                              }`}
                            >
                              {h.active ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                            </button>
                          ) : (
                            <span>{h.active ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {setupTab === 'waivers' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {canEdit && (
              <form
                onSubmit={handleAddWaiver}
                className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 self-start"
              >
                <div className="flex items-center gap-2">
                  <BadgePercent className="w-4 h-4 text-[#2563eb]" />
                  <h2 className="text-sm font-bold text-slate-900">
                    {tx('Grant Scholarship / Waiver', 'বৃত্তি / ফি ছাড় প্রদান')}
                  </h2>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Search Student', 'শিক্ষার্থী খুঁজুন')}
                  </label>
                  <input
                    type="text"
                    value={waiverSearch}
                    onChange={(e) => setWaiverSearch(e.target.value)}
                    placeholder={tx('Filter by name, ID, or roll...', 'নাম, আইডি বা রোল দিয়ে খুঁজুন...')}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg mb-2"
                  />
                  <select
                    required
                    value={waiverStudentId}
                    onChange={(e) => setWaiverStudentId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">{tx('Select Student...', 'শিক্ষার্থী নির্বাচন করুন...')}</option>
                    {activeStudentsForWaiver.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.studentCode} · {tx('Roll', 'রোল')} {s.roll} · {s.name} ({s.department} -{' '}
                        {s.className})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {tx('Fee Head', 'ফি খাত')}
                    </label>
                    <select
                      value={waiverHeadId}
                      onChange={(e) => setWaiverHeadId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {feeConfig.feeHeads.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {tx('Discount Type', 'ছাড়ের ধরন')}
                    </label>
                    <select
                      value={waiverType}
                      onChange={(e) => setWaiverType(e.target.value as 'percent' | 'fixed')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="percent">{tx('Percentage (%)', 'শতকরা (%)')}</option>
                      <option value="fixed">{tx('Fixed Amount (৳)', 'নির্দিষ্ট পরিমাণ (৳)')}</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {tx('Discount Value', 'ছাড়ের মান')}
                    </label>
                    <input
                      type="text" inputMode="decimal" data-en-num="dec" lang="en"
                      min={1}
                      required
                      value={waiverValue}
                      onChange={(e) => setWaiverValue(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {tx('Reason', 'কারণ')}
                    </label>
                    <input
                      type="text"
                      value={waiverReason}
                      onChange={(e) => setWaiverReason(e.target.value)}
                      placeholder={tx('Sibling / Merit / Lillah', 'ভাই-বোন / মেধা / লিল্লাহ')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Assign Fee Waiver', 'ফি ছাড় যুক্ত করুন')}</span>
                </button>
              </form>
            )}

            <div
              className={`${
                canEdit ? 'lg:col-span-7' : 'lg:col-span-12'
              } bg-white border border-slate-200 rounded-xl overflow-hidden`}
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  {tx('Active Student Waivers', 'চলমান শিক্ষার্থী ফি ছাড়')}
                </h2>
                <span className="text-xs text-slate-500 font-mono-num">
                  {feeConfig.waivers.length.toLocaleString('en-US')} {tx('waivers', 'টি ছাড়')}
                </span>
              </div>

              {feeConfig.waivers.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {tx('No student waivers assigned yet.', 'এখনও কোনো শিক্ষার্থীর ফি ছাড় দেওয়া হয়নি।')}
                </div>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-slate-100">
                    {feeConfig.waivers.map((w) => (
                      <div key={w.id} className="p-3.5 flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-semibold text-slate-900">{w.studentName}</div>
                          <div className="text-[11px] text-slate-500 font-mono-num">
                            {w.studentCode} · {w.department} · {w.className}
                          </div>
                          <div className="text-[11px] text-slate-700 pt-0.5">
                            {w.feeHeadName} · <span className="text-slate-500">{w.reason}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono-num font-bold text-emerald-700">
                            {w.discountType === 'percent'
                              ? `${w.discountValue.toLocaleString('en-US')}%`
                              : `৳${w.discountValue.toLocaleString('en-US')}`}
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleDeleteWaiver(w.id)}
                              className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2.5 px-4">{tx('Student', 'শিক্ষার্থী')}</th>
                          <th className="py-2.5 px-3">{tx('Fee Head', 'ফি খাত')}</th>
                          <th className="py-2.5 px-3">{tx('Discount', 'ছাড়')}</th>
                          <th className="py-2.5 px-3">{tx('Reason', 'কারণ')}</th>
                          {canEdit && <th className="py-2.5 px-4 text-right">{tx('Remove', 'মুছুন')}</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {feeConfig.waivers.map((w) => (
                          <tr key={w.id}>
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-900">{w.studentName}</div>
                              <div className="text-[11px] text-slate-500 font-mono-num">
                                {w.studentCode} · {w.department} · {w.className}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-slate-800">{w.feeHeadName}</td>
                            <td className="py-2.5 px-3 font-mono-num font-bold text-emerald-700">
                              {w.discountType === 'percent'
                                ? `${w.discountValue.toLocaleString('en-US')}%`
                                : `৳${w.discountValue.toLocaleString('en-US')}`}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">{w.reason}</td>
                            {canEdit && (
                              <td className="py-2.5 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteWaiver(w.id)}
                                  className="p-1 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // MODE 2: QUICK FEE COLLECTION & PRINTABLE MONEY RECEIPTS
  // -------------------------------------------------------------------------
  return (
    <div className="space-y-5">
      <div className={printableReceipt ? 'print:hidden space-y-5' : 'space-y-5'}>
        {!canEdit && (
          <div className="px-4 py-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 text-xs">
            {tx(
              'You have view-only access. Fee collection and receipt voiding are disabled.',
              'আপনার শুধুমাত্র দেখার অনুমতি রয়েছে। ফি আদায় এবং রসিদ বাতিল করা বন্ধ রয়েছে।'
            )}
          </div>
        )}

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
              {tx('Quick Fee Collection & Receipts', 'দ্রুত ফি আদায় ও রসিদ')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {tx(
                'Collect tuition, session & exam fees with automatic waivers and instant printable money receipts.',
                'স্বয়ংক্রিয় ছাড়সহ বেতন, সেশন ও পরীক্ষার ফি আদায় করুন এবং তাৎক্ষণিক মানি রসিদ প্রিন্ট করুন।'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap max-w-full rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setCollectTab('roster')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  collectTab === 'roster' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {tx('Student Fee Roster', 'শিক্ষার্থী ফি তালিকা')}
              </button>
              <button
                type="button"
                onClick={() => setCollectTab('receipts')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  collectTab === 'receipts' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {tx('Receipts', 'রসিদসমূহ')} ({(ledger?.receipts.length || 0).toLocaleString('en-US')})
              </button>
            </div>
            <button
              type="button"
              onClick={onGoSetup}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              {tx('Fee Mapping', 'ফি ম্যাপিং')}
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Year', 'সাল')}
            </label>
            <select
              value={colYear}
              onChange={(e) => setColYear(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
            >
              {masterConfig.academicYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Department', 'বিভাগ')}
            </label>
            <select
              value={colDept}
              onChange={(e) => setColDept(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Class', 'শ্রেণি')}
            </label>
            <select
              value={colClass}
              onChange={(e) => setColClass(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {colClassOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Shift', 'শিফট')}
            </label>
            <select
              value={colShift}
              onChange={(e) => setColShift(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.shifts.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Section', 'শাখা')}
            </label>
            <select
              value={colSection}
              onChange={(e) => setColSection(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.sections.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Billing Month', 'বিলের মাস')}
            </label>
            <input
              type="month"
              value={colMonth}
              onChange={(e) => setColMonth(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num bg-white"
            />
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] text-slate-500">
              {tx('Class Collected', 'শ্রেণি আদায়')} ({colMonth})
            </div>
            <div className="text-xl font-bold text-[#2563eb] mt-1 tabular-nums">
              ৳{(ledger?.monthTotals?.[colMonth] || 0).toLocaleString('en-US')}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] text-slate-500">
              {tx('Class Total', 'শ্রেণি মোট')} ({colYear})
            </div>
            <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
              ৳{(ledger?.totalCollectedYear || 0).toLocaleString('en-US')}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] text-slate-500">
              {tx('Institute Collected (This Month)', 'প্রতিষ্ঠান আদায় (চলতি মাস)')}
            </div>
            <div className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">
              ৳{institute.stats.feeCollectedMonth.toLocaleString('en-US')}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] text-slate-500">
              {tx('Institute Total Due', 'প্রতিষ্ঠানের মোট বকেয়া')}
            </div>
            <div className="text-xl font-bold text-amber-700 mt-1 tabular-nums">
              ৳{institute.stats.feeDueTotal.toLocaleString('en-US')}
            </div>
          </div>
        </div>

        {collectTab === 'roster' ? (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs font-bold text-slate-900">
                {colDept} · {colClass} · {tx('Section', 'শাখা')} {colSection} (
                {matchingStudents.length.toLocaleString('en-US')} {tx('students', 'জন শিক্ষার্থী')})
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={colSearch}
                  onChange={(e) => setColSearch(e.target.value)}
                  placeholder={tx('Search student name, roll, or ID...', 'নাম, রোল বা আইডি দিয়ে খুঁজুন...')}
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {loadingLedger ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {tx('Loading fee ledger...', 'ফি লেজার লোড হচ্ছে...')}
              </div>
            ) : matchingStudents.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <Layers className="w-7 h-7 text-slate-400 mx-auto" />
                <div className="text-xs text-slate-600">
                  {tx(
                    `No active students in ${colDept} · ${colClass} · ${colShift} · Section ${colSection}.`,
                    `${colDept} · ${colClass} · ${colShift} · শাখা ${colSection}-এ কোনো সক্রিয় শিক্ষার্থী নেই।`
                  )}
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={onGoEnroll}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] rounded-lg"
                  >
                    {tx('Enroll Students', 'শিক্ষার্থী ভর্তি করুন')}
                  </button>
                )}
              </div>
            ) : classFeeMappings.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <Wallet className="w-7 h-7 text-slate-400 mx-auto" />
                <div className="text-xs text-slate-600">
                  {tx('No fee structure mapped for', 'এখনও কোনো ফি কাঠামো সেট করা হয়নি:')}{' '}
                  <strong>
                    {colYear} · {colDept} · {colClass}
                  </strong>
                  .
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={onGoSetup}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] rounded-lg"
                  >
                    {tx('Configure Fee Mapping', 'ফি ম্যাপিং সেট করুন')}
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-100">
                  {matchingStudents.map((stu) => {
                    const info = studentFeeSummary.get(stu.id);
                    const due = (info?.due || 0) + (info?.lateFine || 0) + (info?.priorUnpaid || 0);
                    return (
                      <div key={stu.id} className="p-3.5 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">{stu.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {tx('Roll', 'রোল')} {stu.roll} · {stu.studentCode}
                            </div>
                          </div>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openPaymentModal(stu)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg shrink-0 min-h-[38px]"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>{tx('Collect', 'আদায় করুন')}</span>
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-2 bg-slate-50 rounded-lg p-2 font-mono-num text-[11px]">
                          <div>
                            <div className="text-slate-500">{tx('Net', 'নীট')}</div>
                            <div className="font-semibold text-slate-800">
                              ৳{(info?.expectedNet || 0).toLocaleString('en-US')}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">{tx('Paid', 'পরিশোধিত')}</div>
                            <div className="font-semibold text-emerald-700">
                              ৳{(info?.paid || 0).toLocaleString('en-US')}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">{tx('Due', 'বকেয়া')}</div>
                            <div className={`font-bold ${due > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                              {due > 0 ? `৳${due.toLocaleString('en-US')}` : tx('Paid', 'পরিশোধিত')}
                            </div>
                          </div>
                        </div>
                        {((info?.lateFine || 0) > 0 || (info?.priorUnpaid || 0) > 0) && (
                          <div className="flex flex-wrap gap-2 text-[10px]">
                            {(info?.lateFine || 0) > 0 && (
                              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-medium">
                                +{tx('Fine', 'জরিমানা')} ৳{info!.lateFine}
                              </span>
                            )}
                            {(info?.priorUnpaid || 0) > 0 && (
                              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-medium">
                                +{tx('Prev Due', 'পূর্ব বকেয়া')} ৳{info!.priorUnpaid}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-4">{tx('Roll', 'রোল')}</th>
                        <th className="py-2.5 px-3">{tx('Student ID', 'শিক্ষার্থী আইডি')}</th>
                        <th className="py-2.5 px-3">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                        <th className="py-2.5 px-3 text-right">{tx('Net Payable', 'নীট প্রদেয়')}</th>
                        <th className="py-2.5 px-3 text-right">{tx('Paid', 'পরিশোধিত')}</th>
                        <th className="py-2.5 px-3 text-right">{tx('Due', 'বকেয়া')}</th>
                        {canEdit && <th className="py-2.5 px-4 text-right">{tx('Action', 'কার্যক্রম')}</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {matchingStudents.map((stu) => {
                        const info = studentFeeSummary.get(stu.id);
                        const due = (info?.due || 0) + (info?.lateFine || 0) + (info?.priorUnpaid || 0);
                        return (
                          <tr key={stu.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-mono-num font-bold text-slate-900">
                              {stu.roll}
                            </td>
                            <td className="py-2.5 px-3 font-mono-num text-slate-600">
                              {stu.studentCode}
                            </td>
                            <td className="py-2.5 px-3 font-medium text-slate-900">{stu.name}</td>
                            <td className="py-2.5 px-3 text-right font-mono-num">
                              ৳{(info?.expectedNet || 0).toLocaleString('en-US')}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono-num text-emerald-700 font-semibold">
                              ৳{(info?.paid || 0).toLocaleString('en-US')}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono-num font-bold ${
                                due > 0 ? 'text-rose-700' : 'text-emerald-700'
                              }`}
                            >
                              {due > 0 ? `৳${due.toLocaleString('en-US')}` : tx('Paid', 'পরিশোধিত')}
                              {(info?.lateFine || 0) > 0 && (
                                <div className="text-[10px] font-medium text-amber-700">
                                  +{tx('Fine', 'জরিমানা')} ৳{info!.lateFine}
                                </div>
                              )}
                              {(info?.priorUnpaid || 0) > 0 && (
                                <div className="text-[10px] font-medium text-rose-600">
                                  +{tx('Prev Due', 'পূর্ব বকেয়া')} ৳{info!.priorUnpaid}
                                </div>
                              )}
                            </td>
                            {canEdit && (
                              <td className="py-2.5 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => openPaymentModal(stu)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-md"
                                >
                                  <CreditCard className="w-3.5 h-3.5" />
                                  <span>{tx('Collect', 'আদায় করুন')}</span>
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        ) : (
          /* Receipts Register */
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                {tx('Collected Fee Receipts', 'আদায়কৃত ফি রসিদ')} ({colDept} · {colClass})
              </h2>
              <button
                type="button"
                onClick={exportReceiptsCsv}
                disabled={!ledger || ledger.receipts.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tx('Export CSV', 'CSV ডাউনলোড')}</span>
              </button>
            </div>

            {!ledger || ledger.receipts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {tx('No fee receipts recorded for this class yet.', 'এই শ্রেণির জন্য এখনও কোনো ফি রসিদ নেই।')}
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-100">
                  {ledger.receipts.map((r) => (
                    <div key={r.id} className="p-3.5 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono-num font-bold text-slate-900">{r.receiptNo}</div>
                          <div className="text-[11px] text-slate-500 font-mono-num">
                            {r.date} · {r.monthKey} · {r.paymentMethod}
                          </div>
                        </div>
                        <span className="font-mono-num font-bold text-sm text-emerald-700 shrink-0">
                          ৳{r.totalPaid.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{r.studentName}</div>
                          <div className="text-[11px] text-slate-500 font-mono-num">
                            {r.studentCode} · {tx('Roll', 'রোল')} {r.roll} ({r.section})
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPrintableReceipt(r)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-[#2563eb] font-semibold"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>{tx('Receipt', 'রসিদ')}</span>
                          </button>
                          {canEdit &&
                            (confirmVoidReceiptId === r.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleVoidReceipt(r.id)}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
                                >
                                  {tx('Void', 'বাতিল')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmVoidReceiptId(null)}
                                  className="px-2 py-1.5 rounded-lg border border-slate-200 text-slate-600"
                                >
                                  {tx('No', 'না')}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmVoidReceiptId(r.id)}
                                className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                                title={tx('Void receipt', 'রসিদ বাতিল করুন')}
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
                        <th className="py-2.5 px-4">{tx('Receipt No', 'রসিদ নং')}</th>
                        <th className="py-2.5 px-3">{tx('Date / Month', 'তারিখ / মাস')}</th>
                        <th className="py-2.5 px-3">{tx('Student', 'শিক্ষার্থী')}</th>
                        <th className="py-2.5 px-3">{tx('Method', 'মাধ্যম')}</th>
                        <th className="py-2.5 px-3 text-right">{tx('Paid', 'পরিশোধিত')}</th>
                        <th className="py-2.5 px-4 text-right">{tx('Actions', 'কার্যক্রম')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ledger.receipts.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono-num font-bold text-slate-900">
                            {r.receiptNo}
                          </td>
                          <td className="py-2.5 px-3 font-mono-num text-slate-600">
                            {r.date} · <span className="text-slate-800">{r.monthKey}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900">{r.studentName}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {r.studentCode} · {tx('Roll', 'রোল')} {r.roll} ({r.section})
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">{r.paymentMethod}</td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-emerald-700">
                            ৳{r.totalPaid.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <span className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => setPrintableReceipt(r)}
                                className="inline-flex items-center gap-1 text-[#2563eb] hover:underline font-semibold"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                <span>{tx('Receipt', 'রসিদ')}</span>
                              </button>
                              {canEdit &&
                                (confirmVoidReceiptId === r.id ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleVoidReceipt(r.id)}
                                      className="text-rose-700 font-semibold hover:underline"
                                    >
                                      {tx('Confirm Void', 'বাতিল নিশ্চিত করুন')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmVoidReceiptId(null)}
                                      className="text-slate-500"
                                    >
                                      {tx('Cancel', 'বাতিল')}
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmVoidReceiptId(r.id)}
                                    className="text-slate-400 hover:text-rose-600"
                                    title={tx('Void receipt', 'রসিদ বাতিল করুন')}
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
        )}
      </div>

      {/* Collect Payment Modal */}
      {payingStudent && (
        <div className="ip-anim-backdrop print:hidden fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmPayment}
            className="ip-anim-modal bg-white border border-slate-200 rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto shadow-lg my-auto"
          >
            <div className="sticky top-0 z-10 bg-white px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0 pr-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {tx('Collect Student Fees', 'শিক্ষার্থীর ফি আদায়')}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {payingStudent.name} · {tx('ID', 'আইডি')}:{' '}
                  <span className="font-mono-num">{payingStudent.studentCode}</span> ·{' '}
                  {tx('Roll', 'রোল')} <span className="font-mono-num">{payingStudent.roll}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingStudent(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4 text-xs">
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="sm:hidden divide-y divide-slate-100">
                  {(studentFeeSummary.get(payingStudent.id)?.breakdown || []).map((b) => (
                    <div key={b.feeHeadId} className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900">{b.feeHeadName}</div>
                        <div className="text-[11px] text-slate-500 font-mono-num">
                          {tx('Net', 'নীট')}: ৳{b.net.toLocaleString('en-US')} ·{' '}
                          <span className="text-rose-700">{tx('Due', 'বকেয়া')}: ৳{b.remaining.toLocaleString('en-US')}</span>
                        </div>
                        {b.waiver > 0 && (
                          <div className="text-[10px] text-emerald-700 font-mono-num">
                            {tx('Waiver', 'ছাড়')}: -৳{b.waiver.toLocaleString('en-US')}
                          </div>
                        )}
                      </div>
                      <input
                        type="text" inputMode="decimal" data-en-num="dec" lang="en"
                        min={0}
                        value={payDrafts[b.feeHeadId] ?? ''}
                        onChange={(e) =>
                          setPayDrafts((prev) => ({ ...prev, [b.feeHeadId]: e.target.value }))
                        }
                        className="w-24 h-9 px-2.5 text-right font-mono-num border border-slate-300 rounded-md shrink-0"
                      />
                    </div>
                  ))}
                  {(computeLateFineForDate(
                    payDate,
                    studentFeeSummary.get(payingStudent.id)?.breakdown || [],
                    studentFeeSummary.get(payingStudent.id)?.lateFeePaidMonth || 0
                  ) > 0 ||
                    Number(payDrafts['late-fee'] || 0) > 0) && (
                    <div className="p-3 bg-amber-50/40 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-amber-900">{tx('Late Fee Fine', 'বিলম্ব জরিমানা')}</div>
                        <div className="text-[10px] text-amber-700">
                          {tx('Applied from fee due date setup', 'ফি নির্ধারিত শেষ তারিখ অতিক্রম করায় প্রযোজ্য')}
                        </div>
                      </div>
                      <input
                        type="text" inputMode="decimal" data-en-num="dec" lang="en"
                        min={0}
                        value={payDrafts['late-fee'] ?? '0'}
                        onChange={(e) =>
                          setPayDrafts((prev) => ({ ...prev, 'late-fee': e.target.value }))
                        }
                        className="w-24 h-9 px-2.5 text-right font-mono-num border border-amber-300 rounded-md bg-white shrink-0"
                      />
                    </div>
                  )}
                  {prevUnpaidMode === 'carry' &&
                    ((studentFeeSummary.get(payingStudent.id)?.priorUnpaid || 0) > 0 ||
                      Number(payDrafts['prev-unpaid'] || 0) > 0) && (
                      <div className="p-3 bg-rose-50/40 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-rose-900">{tx('Previous Unpaid Dues', 'পূর্ববর্তী বকেয়া')}</div>
                          <div className="text-[10px] text-rose-700">
                            {tx('Carried forward from prior months/years', 'পূর্ববর্তী মাস বা শিক্ষাবর্ষের অপরিশোধিত ফি')}
                          </div>
                        </div>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          value={payDrafts['prev-unpaid'] ?? '0'}
                          onChange={(e) =>
                            setPayDrafts((prev) => ({ ...prev, 'prev-unpaid': e.target.value }))
                          }
                          className="w-24 h-9 px-2.5 text-right font-mono-num border border-rose-300 rounded-md bg-white shrink-0"
                        />
                      </div>
                    )}
                </div>
                <table className="hidden sm:table w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2 px-3">{tx('Fee Head', 'ফি খাত')}</th>
                      <th className="py-2 px-2 text-right">{tx('Net', 'নীট')}</th>
                      <th className="py-2 px-2 text-right">{tx('Due', 'বকেয়া')}</th>
                      <th className="py-2 px-3 text-right">{tx('Pay Now (৳)', 'জমা দিন (৳)')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(studentFeeSummary.get(payingStudent.id)?.breakdown || []).map((b) => (
                      <tr key={b.feeHeadId}>
                        <td className="py-2 px-3">
                          <div className="font-medium text-slate-900">{b.feeHeadName}</div>
                          {b.waiver > 0 && (
                            <div className="text-[10px] text-emerald-700 font-mono-num">
                              {tx('Waiver', 'ছাড়')}: -৳{b.waiver.toLocaleString('en-US')}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-mono-num">
                          ৳{b.net.toLocaleString('en-US')}
                        </td>
                        <td className="py-2 px-2 text-right font-mono-num text-rose-700">
                          ৳{b.remaining.toLocaleString('en-US')}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={0}
                            value={payDrafts[b.feeHeadId] ?? ''}
                            onChange={(e) =>
                              setPayDrafts((prev) => ({ ...prev, [b.feeHeadId]: e.target.value }))
                            }
                            className="w-24 px-2 py-1 text-right font-mono-num border border-slate-300 rounded-md"
                          />
                        </td>
                      </tr>
                    ))}
                    {(computeLateFineForDate(
                      payDate,
                      studentFeeSummary.get(payingStudent.id)?.breakdown || [],
                      studentFeeSummary.get(payingStudent.id)?.lateFeePaidMonth || 0
                    ) > 0 ||
                      Number(payDrafts['late-fee'] || 0) > 0) && (
                      <tr className="bg-amber-50/40">
                        <td className="py-2 px-3">
                          <div className="font-medium text-amber-900">
                            {tx('Late Fee Fine', 'বিলম্ব জরিমানা')}
                          </div>
                          <div className="text-[10px] text-amber-700">
                            {tx('Applied from fee due date setup', 'ফি নির্ধারিত শেষ তারিখ অতিক্রম করায় প্রযোজ্য')}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono-num">
                          ৳
                          {computeLateFineForDate(
                            payDate,
                            studentFeeSummary.get(payingStudent.id)?.breakdown || [],
                            studentFeeSummary.get(payingStudent.id)?.lateFeePaidMonth || 0
                          ).toLocaleString('en-US')}
                        </td>
                        <td className="py-2 px-2 text-right font-mono-num text-amber-700">
                          ৳
                          {computeLateFineForDate(
                            payDate,
                            studentFeeSummary.get(payingStudent.id)?.breakdown || [],
                            studentFeeSummary.get(payingStudent.id)?.lateFeePaidMonth || 0
                          ).toLocaleString('en-US')}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={0}
                            value={payDrafts['late-fee'] ?? '0'}
                            onChange={(e) =>
                              setPayDrafts((prev) => ({ ...prev, 'late-fee': e.target.value }))
                            }
                            className="w-24 px-2 py-1 text-right font-mono-num border border-amber-300 rounded-md bg-white"
                          />
                        </td>
                      </tr>
                    )}
                    {prevUnpaidMode === 'carry' &&
                      ((studentFeeSummary.get(payingStudent.id)?.priorUnpaid || 0) > 0 ||
                        Number(payDrafts['prev-unpaid'] || 0) > 0) && (
                        <tr className="bg-rose-50/40">
                          <td className="py-2 px-3">
                            <div className="font-medium text-rose-900">
                              {tx('Previous Unpaid Dues', 'পূর্ববর্তী বকেয়া')}
                            </div>
                            <div className="text-[10px] text-rose-700">
                              {tx('Carried forward from prior months/years', 'পূর্ববর্তী মাস বা শিক্ষাবর্ষের অপরিশোধিত ফি')}
                            </div>
                          </td>
                          <td className="py-2 px-2 text-right font-mono-num">
                            ৳{(studentFeeSummary.get(payingStudent.id)?.priorUnpaid || 0).toLocaleString('en-US')}
                          </td>
                          <td className="py-2 px-2 text-right font-mono-num text-rose-700">
                            ৳{(studentFeeSummary.get(payingStudent.id)?.priorUnpaid || 0).toLocaleString('en-US')}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="text" inputMode="decimal" data-en-num="dec" lang="en"
                              min={0}
                              value={payDrafts['prev-unpaid'] ?? '0'}
                              onChange={(e) =>
                                setPayDrafts((prev) => ({ ...prev, 'prev-unpaid': e.target.value }))
                              }
                              className="w-24 px-2 py-1 text-right font-mono-num border border-rose-300 rounded-md bg-white"
                            />
                          </td>
                        </tr>
                      )}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Payment Date', 'পরিশোধের তারিখ')}
                  </label>
                  <input
                    type="date"
                    min={!allowBackdated ? getTodayStr() : undefined}
                    value={payDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setPayDate(nextDate);
                      const stuInfo = studentFeeSummary.get(payingStudent.id);
                      const nextFine = computeLateFineForDate(
                        nextDate,
                        stuInfo?.breakdown || [],
                        stuInfo?.lateFeePaidMonth || 0
                      );
                      setPayDrafts((prev) => ({ ...prev, 'late-fee': String(nextFine) }));
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Payment Method', 'পরিশোধের মাধ্যম')}
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as FeePaymentMethod)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Cash">{tx('Cash', 'নগদ (Cash)')}</option>
                    <option value="Bank">{tx('Bank', 'ব্যাংক (Bank)')}</option>
                    <option value="Mobile Banking">{tx('Mobile Banking', 'মোবাইল ব্যাংকিং')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {tx('Remarks (Optional)', 'মন্তব্য (ঐচ্ছিক)')}
                </label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder={tx('Transaction ref / note', 'ট্রানজেকশন নম্বর / নোট')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200">
                <div className="font-bold text-slate-900">
                  {tx('Total Paying', 'মোট পরিশোধ')}:{' '}
                  <span className="font-mono-num text-sm text-[#2563eb]">
                    ৳
                    {Object.values(payDrafts)
                      .reduce((sum, v) => sum + Math.max(0, Math.round(Number(v) || 0)), 0)
                      .toLocaleString('en-US')}
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPayingStudent(null)}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
                  >
                    {tx('Cancel', 'বাতিল')}
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
                  >
                    {saving
                      ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                      : tx('Confirm & Receipt', 'নিশ্চিত করুন ও রসিদ')}
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Printable Money Receipt Modal */}
      {printableReceipt && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 print:static print:bg-white flex items-center justify-center p-3 sm:p-4 print:p-0 overflow-y-auto">
          <div
            className={`ip-anim-modal bg-white border border-slate-200 print:border-slate-300 rounded-2xl print:rounded-none w-full max-h-[90dvh] overflow-y-auto print:max-h-none print:overflow-visible shadow-lg print:shadow-none my-auto ${
              receiptFormat === 'POS Thermal 58mm'
                ? 'max-w-[260px] font-mono'
                : receiptFormat === 'POS Thermal 80mm'
                  ? 'max-w-[340px] font-mono'
                  : receiptFormat === 'A4' || receiptFormat === 'A5 Double'
                    ? 'max-w-3xl'
                    : 'max-w-lg'
            }`}
          >
            <div className="print:hidden sticky top-0 z-10 bg-white px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900">
                {tx('Student Fee Money Receipt', 'শিক্ষার্থীর ফি মানি রসিদ')} ·{' '}
                <span className="text-xs font-medium text-[#2563eb]">{receiptFormat}</span>
              </div>
              <button
                type="button"
                onClick={() => setPrintableReceipt(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`p-4 sm:p-5 ${
                receiptFormat === 'A5 Double'
                  ? 'grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-6'
                  : ''
              }`}
            >
              {(receiptFormat === 'A5 Double' ? ['Student Copy', 'Office Copy'] : ['Single']).map(
                (copyLabel) => (
                  <div
                    key={copyLabel}
                    className={`space-y-3.5 ${
                      receiptFormat === 'POS Thermal 58mm'
                        ? 'text-[10px]'
                        : receiptFormat === 'POS Thermal 80mm'
                          ? 'text-[11px]'
                          : 'text-xs'
                    } ${
                      copyLabel === 'Office Copy'
                        ? 'md:border-l md:pl-6 md:border-dashed md:border-slate-300 print:border-l print:pl-6 print:border-dashed print:border-slate-300'
                        : ''
                    }`}
                  >
                    <div className="text-center border-b border-slate-200 pb-3">
                      <div className="text-base font-bold text-slate-900">{institute.name}</div>
                      <div className="text-slate-500 mt-0.5">{institute.address}</div>
                      <div className="font-bold text-[#2563eb] mt-1.5 uppercase tracking-wide">
                        {tx('Fee Payment Receipt', 'ফি পরিশোধের রসিদ')} · {printableReceipt.receiptNo}
                      </div>
                      {receiptFormat === 'A5 Double' && (
                        <div className="text-[10px] font-semibold text-slate-600 mt-0.5 uppercase">
                          {copyLabel}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-1.5 text-slate-700">
                      <div>
                        {tx('Student', 'শিক্ষার্থী')}:{' '}
                        <strong className="text-slate-900">{printableReceipt.studentName}</strong>
                      </div>
                      <div>
                        {tx('ID / Roll', 'আইডি / রোল')}:{' '}
                        <strong className="font-mono-num text-slate-900">
                          {printableReceipt.studentCode} / {printableReceipt.roll}
                        </strong>
                      </div>
                      <div>
                        {tx('Class', 'শ্রেণি')}:{' '}
                        <strong className="text-slate-900">
                          {printableReceipt.department} · {printableReceipt.className} ({printableReceipt.section})
                        </strong>
                      </div>
                      <div>
                        {tx('Billing Month', 'বিলের মাস')}:{' '}
                        <strong className="font-mono-num text-slate-900">{printableReceipt.monthKey}</strong>
                      </div>
                    </div>

                    <table className="w-full border border-slate-200">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-1.5 px-2.5 text-left">{tx('Fee Particulars', 'ফি বিবরণ')}</th>
                          <th className="py-1.5 px-2.5 text-right">{tx('Waiver', 'ছাড়')}</th>
                          <th className="py-1.5 px-2.5 text-right">{tx('Paid (৳)', 'পরিশোধিত (৳)')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {printableReceipt.items.map((it) => (
                          <tr key={it.feeHeadId}>
                            <td className="py-1.5 px-2.5 font-medium text-slate-900">{it.feeHeadName}</td>
                            <td className="py-1.5 px-2.5 text-right font-mono-num text-emerald-700">
                              {it.waiverAmount > 0 ? `-৳${it.waiverAmount.toLocaleString('en-US')}` : '—'}
                            </td>
                            <td className="py-1.5 px-2.5 text-right font-mono-num font-semibold">
                              ৳{it.paidAmount.toLocaleString('en-US')}
                            </td>
                          </tr>
                        ))}
                        <tr className="bg-slate-50">
                          <td colSpan={2} className="py-2 px-2.5 font-bold text-slate-900">
                            {tx('Total Paid', 'মোট পরিশোধিত')} ({printableReceipt.paymentMethod})
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono-num font-bold text-sm text-[#2563eb]">
                            ৳{printableReceipt.totalPaid.toLocaleString('en-US')}
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    <div className="flex items-center justify-between pt-5 text-[11px] text-slate-500">
                      <span>
                        {tx('Date', 'তারিখ')}: {printableReceipt.date}
                      </span>
                      <span className="border-t border-slate-300 pt-1 px-4">
                        {tx('Accounts Officer', 'হিসাবরক্ষক কর্মকর্তা')}
                      </span>
                    </div>
                  </div>
                )
              )}
            </div>

            <div className="print:hidden flex justify-end gap-2 px-6 py-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setPrintableReceipt(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                {tx('Close', 'বন্ধ করুন')}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{tx('Print Receipt', 'রসিদ প্রিন্ট করুন')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
