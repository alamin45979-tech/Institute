import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Award,
  Bell,
  Calendar,
  ChevronDown,
  CreditCard,
  GraduationCap,
  Settings,
  Users,
  UsersRound,
  Wallet,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useLanguage } from '../lib/i18n';
import { loadAllFeeLedgers } from '../services/financeService';
import { getStaffAttendanceSheet } from '../services/hrService';
import { getSmsLogs } from '../services/utilitiesService';
import type {
  AcademicMasterPayload,
  AttendanceDailyTotal,
  CalendarPayload,
  ClassMappingsPayload,
  ExamMarkSheetDoc,
  ExamSetupPayload,
  FeeConfigPayload,
  FeeLedgerDoc,
  Institute,
  ScreenId,
  SmsConfigPayload,
  StaffAttendanceDoc,
  StaffMemberRecord,
  StudentRecord,
  SubjectsPayload,
} from '../types/portal';

interface InstituteDashboardProps {
  institute: Institute;
  masterConfig: AcademicMasterPayload | null;
  mappingsConfig: ClassMappingsPayload | null;
  subjectsConfig: SubjectsPayload | null;
  calendarConfig: CalendarPayload | null;
  todayAttendance?: AttendanceDailyTotal | null;
  students?: StudentRecord[];
  staff?: StaffMemberRecord[];
  examSetup?: ExamSetupPayload | null;
  feeConfig?: FeeConfigPayload | null;
  smsConfig?: SmsConfigPayload | null;
  refreshNonce?: number;
  onNavigate: (screen: ScreenId) => void;
}

interface DashboardSnapshotCache {
  fetchedAt: number;
  staffAttDoc: StaffAttendanceDoc | null;
  feeLedgers: FeeLedgerDoc[];
  smsSentCount: number;
  yearMarkSheets: ExamMarkSheetDoc[];
}

const DASHBOARD_CACHE_TTL_MS = 120_000;
const dashboardSnapshotCache = new Map<string, DashboardSnapshotCache>();

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LABELS_BN = ['জানু', 'ফেব', 'মার্চ', 'এপ্রি', 'মে', 'জুন', 'জুলা', 'আগ', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];

function fmtNum(val: number): string {
  return Math.round(val).toLocaleString('en-US');
}

function formatCompactTk(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 10000000) return `৳${(val / 10000000).toFixed(1)}Cr`;
  if (abs >= 100000) return `৳${(val / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `৳${(val / 1000).toFixed(1)}K`;
  return `৳${fmtNum(val)}`;
}

interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

const SvgDonutChart: React.FC<{
  slices: DonutSlice[];
  centerTop: string;
  centerBottom: string;
  size?: number;
  strokeWidth?: number;
}> = ({ slices, centerTop, centerBottom, size = 148, strokeWidth = 18 }) => {
  const total = slices.reduce((s, d) => s + Math.max(0, d.value), 0);
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;

  let cumulative = 0;
  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={strokeWidth}
        />
        {total > 0 &&
          slices.map((slice, idx) => {
            const val = Math.max(0, slice.value);
            if (val === 0) return null;
            const frac = val / total;
            const dash = frac * circumference;
            const offset = -cumulative * circumference;
            cumulative += frac;
            return (
              <circle
                key={`${slice.label}-${idx}`}
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke={slice.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={offset}
                strokeLinecap="butt"
                className="transition-all duration-500"
              />
            );
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-2">
        <span className="text-xl font-extrabold text-slate-900 tabular-nums leading-tight">
          {centerTop}
        </span>
        <span className="text-[11px] font-medium text-slate-500 leading-tight mt-0.5">
          {centerBottom}
        </span>
      </div>
    </div>
  );
};

export const InstituteDashboard: React.FC<InstituteDashboardProps> = ({
  institute,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  calendarConfig,
  todayAttendance,
  students = [],
  staff = [],
  examSetup,
  feeConfig,
  smsConfig,
  refreshNonce = 0,
  onNavigate,
}) => {
  const { lang, tx } = useLanguage();
  const bn = lang === 'bn';
  const defaultYear = masterConfig?.activeYear || masterConfig?.academicYears[0] || String(new Date().getFullYear());
  const [selectedYear, setSelectedYear] = useState(defaultYear);

  const todayIso = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);
  const currentMonthKey = todayIso.slice(0, 7);

  const cacheKey = `${institute.id}:${selectedYear}:${todayIso}`;
  const cachedInitial = dashboardSnapshotCache.get(cacheKey);

  // Live Firestore snapshots for Staff Attendance, Fee Ledgers, Exam MarkSheets, SMS Logs
  const [staffAttDoc, setStaffAttDoc] = useState<StaffAttendanceDoc | null>(
    () => cachedInitial?.staffAttDoc ?? null
  );
  const [feeLedgers, setFeeLedgers] = useState<FeeLedgerDoc[]>(
    () => cachedInitial?.feeLedgers ?? []
  );
  const [smsSentCount, setSmsSentCount] = useState(() => cachedInitial?.smsSentCount ?? 0);
  const [selectedExamId, setSelectedExamId] = useState(examSetup?.exams[0]?.id || '');
  const [yearMarkSheets, setYearMarkSheets] = useState<ExamMarkSheetDoc[]>(
    () => cachedInitial?.yearMarkSheets ?? []
  );

  // Expandable module accordions (matching reference)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    students: true,
    hr: true,
    exams: false,
    fees: false,
    messages: false,
    settings: false,
  });

  const toggleSection = (key: string) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  useEffect(() => {
    setSelectedYear(defaultYear);
  }, [defaultYear]);

  const yearExams = useMemo(
    () => (examSetup?.exams || []).filter((e) => !selectedYear || e.academicYear === selectedYear),
    [examSetup?.exams, selectedYear]
  );

  useEffect(() => {
    if (yearExams.length > 0 && !yearExams.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(yearExams[0].id);
    } else if (yearExams.length === 0 && selectedExamId) {
      setSelectedExamId('');
    }
  }, [yearExams, selectedExamId]);

  useEffect(() => {
    const existingCache = dashboardSnapshotCache.get(cacheKey);
    const cacheFresh =
      refreshNonce === 0 &&
      existingCache &&
      Date.now() - existingCache.fetchedAt < DASHBOARD_CACHE_TTL_MS;

    if (existingCache) {
      setStaffAttDoc(existingCache.staffAttDoc);
      setFeeLedgers(existingCache.feeLedgers);
      setSmsSentCount(existingCache.smsSentCount);
      setYearMarkSheets(existingCache.yearMarkSheets);
    }
    if (cacheFresh) return;

    let cancelled = false;
    const markSheetsPromise =
      selectedYear && yearExams.length > 0
        ? getDocs(
            query(
              collection(db, 'institutes', institute.id, 'examMarkSheets'),
              where('academicYear', '==', selectedYear),
              limit(250)
            )
          ).then((snap) => snap.docs.map((d) => d.data() as ExamMarkSheetDoc))
        : Promise.resolve([] as ExamMarkSheetDoc[]);

    Promise.allSettled([
      getStaffAttendanceSheet(institute.id, todayIso),
      loadAllFeeLedgers(institute.id, selectedYear || undefined),
      getSmsLogs(institute.id, selectedYear),
      markSheetsPromise,
    ]).then(([stRes, feeRes, smsRes, msRes]) => {
      if (cancelled) return;
      const nextStaffAtt = stRes.status === 'fulfilled' ? stRes.value : null;
      const nextLedgers = feeRes.status === 'fulfilled' ? feeRes.value : [];
      const nextSmsCount =
        smsRes.status === 'fulfilled'
          ? (smsRes.value.logs || []).reduce((s, l) => s + l.recipientCount, 0)
          : 0;
      const nextMarkSheets = msRes.status === 'fulfilled' ? msRes.value : [];

      setStaffAttDoc(nextStaffAtt);
      setFeeLedgers(nextLedgers);
      setSmsSentCount(nextSmsCount);
      setYearMarkSheets(nextMarkSheets);

      dashboardSnapshotCache.set(cacheKey, {
        fetchedAt: Date.now(),
        staffAttDoc: nextStaffAtt,
        feeLedgers: nextLedgers,
        smsSentCount: nextSmsCount,
        yearMarkSheets: nextMarkSheets,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [institute.id, todayIso, selectedYear, cacheKey, refreshNonce, yearExams.length]);

  const markSheets = useMemo(
    () => (selectedExamId ? yearMarkSheets.filter((m) => m.examId === selectedExamId) : []),
    [yearMarkSheets, selectedExamId]
  );

  const examsWithMarksSet = useMemo(
    () => new Set(yearMarkSheets.map((m) => m.examId)),
    [yearMarkSheets]
  );

  // ==================== COMPUTED ANALYTICS ====================
  const stats = institute.stats;
  const yearStudents = useMemo(
    () => students.filter((s) => s.academicYear === selectedYear),
    [students, selectedYear]
  );
  const isStudentFallbackEmpty = students.length === 0 && selectedYear === defaultYear;

  const totalStudentsCount =
    students.length > 0 ? yearStudents.length : isStudentFallbackEmpty ? stats.totalStudents : 0;
  const activeStudentsCount =
    students.length > 0
      ? yearStudents.filter((s) => s.status === 'active').length
      : isStudentFallbackEmpty
        ? stats.activeStudents
        : 0;
  const newStudentsThisMonth = useMemo(
    () => yearStudents.filter((s) => (s.admissionDate || '').startsWith(currentMonthKey)).length,
    [yearStudents, currentMonthKey]
  );

  const maleCount =
    students.length > 0
      ? yearStudents.filter((s) => s.gender === 'Male').length
      : isStudentFallbackEmpty
        ? stats.maleStudents
        : 0;
  const femaleCount =
    students.length > 0
      ? yearStudents.filter((s) => s.gender === 'Female').length
      : isStudentFallbackEmpty
        ? stats.femaleStudents
        : 0;
  const otherGenderCount = Math.max(0, totalStudentsCount - maleCount - femaleCount);

  const activeStaffList = useMemo(() => staff.filter((s) => s.status === 'active'), [staff]);
  const totalStaffCount = staff.length > 0 ? activeStaffList.length : stats.totalStaff;
  const newStaffThisMonth = useMemo(
    () => staff.filter((s) => (s.joiningDate || '').startsWith(currentMonthKey)).length,
    [staff, currentMonthKey]
  );

  // Student Attendance Today
  const stuPresent = (todayAttendance?.present || 0) + (todayAttendance?.late || 0);
  const stuAbsent = todayAttendance?.absent || 0;
  const stuMarked = todayAttendance?.totalMarked || 0;
  const stuNotMarked = Math.max(0, activeStudentsCount - stuMarked);
  const stuAttPct =
    activeStudentsCount > 0 && stuMarked > 0
      ? Math.round((stuPresent / activeStudentsCount) * 100)
      : 0;

  // Staff Attendance Today
  const stSummary = staffAttDoc?.summary;
  const staffPresent = (stSummary?.present || 0) + (stSummary?.late || 0);
  const staffAbsent = stSummary?.absent || 0;
  const staffLeave = stSummary?.leave || 0;
  const staffMarked = staffPresent + staffAbsent + staffLeave;
  const staffNotMarked = Math.max(0, totalStaffCount - staffMarked);
  const staffAttPct =
    totalStaffCount > 0 && staffMarked > 0
      ? Math.round((staffPresent / totalStaffCount) * 100)
      : 0;

  // Fee Analytics (Monthly Collected vs Due + Paid/Partial/Unpaid Student Status)
  const yearLedgers = useMemo(
    () => feeLedgers.filter((l) => l.academicYear === selectedYear),
    [feeLedgers, selectedYear]
  );

  const expectedMonthlyByClassAndHead = useMemo(() => {
    const classTotalMap = new Map<string, number>();
    const classHeadMap = new Map<string, Map<string, number>>();
    const heads = new Map((feeConfig?.feeHeads || []).map((h) => [h.id, h]));
    (feeConfig?.feeMappings || []).forEach((m) => {
      if (!m.active) return;
      if (m.academicYear && m.academicYear !== selectedYear) return;
      const head = heads.get(m.feeHeadId);
      if (head && head.frequency === 'Monthly') {
        classTotalMap.set(m.className, (classTotalMap.get(m.className) || 0) + m.amount);
        const hm = classHeadMap.get(m.className) || new Map<string, number>();
        hm.set(m.feeHeadId, (hm.get(m.feeHeadId) || 0) + m.amount);
        classHeadMap.set(m.className, hm);
      }
    });
    return { classTotalMap, classHeadMap };
  }, [feeConfig, selectedYear]);

  const activeWaiversByStudent = useMemo(() => {
    const map = new Map<string, NonNullable<FeeConfigPayload['waivers']>>();
    (feeConfig?.waivers || []).forEach((w) => {
      if (!w.active) return;
      const arr = map.get(w.studentId) || [];
      arr.push(w);
      map.set(w.studentId, arr);
    });
    return map;
  }, [feeConfig?.waivers]);

  const getStudentNetMonthlyFee = useMemo(() => {
    return (student: StudentRecord) => {
      const baseTotal = expectedMonthlyByClassAndHead.classTotalMap.get(student.className) || 0;
      if (baseTotal <= 0) return 0;
      const waivers = activeWaiversByStudent.get(student.id) || [];
      if (waivers.length === 0) return baseTotal;
      const headMap = expectedMonthlyByClassAndHead.classHeadMap.get(student.className);
      let discount = 0;
      waivers.forEach((w) => {
        const headBase = headMap?.get(w.feeHeadId) || 0;
        if (headBase <= 0) return;
        discount +=
          w.discountType === 'percent'
            ? Math.round((headBase * w.discountValue) / 100)
            : Math.min(headBase, w.discountValue);
      });
      return Math.max(0, baseTotal - discount);
    };
  }, [expectedMonthlyByClassAndHead, activeWaiversByStudent]);

  const monthlyExpectedTotal = useMemo(() => {
    if (yearStudents.length === 0) return 0;
    return yearStudents
      .filter((s) => s.status === 'active')
      .reduce((sum, s) => sum + getStudentNetMonthlyFee(s), 0);
  }, [yearStudents, getStudentNetMonthlyFee]);

  const currentCalYear = String(new Date().getFullYear());
  const monthsElapsed = useMemo(() => {
    const selNum = Number(selectedYear);
    const curNum = Number(currentCalYear);
    if (selectedYear === currentCalYear) return new Date().getMonth() + 1;
    if (!Number.isNaN(selNum) && !Number.isNaN(curNum) && selNum < curNum) return 12;
    return 0;
  }, [selectedYear, currentCalYear]);

  const monthlyFeeSeries = useMemo(() => {
    const collectedByMonth = new Array(12).fill(0);
    yearLedgers.forEach((ledger) => {
      Object.entries(ledger.monthTotals || {}).forEach(([mk, amt]) => {
        if (mk.startsWith(`${selectedYear}-`)) {
          const mIdx = Number(mk.slice(5, 7)) - 1;
          if (mIdx >= 0 && mIdx < 12) collectedByMonth[mIdx] += Number(amt || 0);
        }
      });
    });
    const currentMonthIdx = monthsElapsed - 1;

    return MONTH_LABELS.map((label, idx) => {
      const collected = collectedByMonth[idx];
      const expected = idx <= currentMonthIdx ? monthlyExpectedTotal : 0;
      const due = Math.max(0, expected - collected);
      return {
        label: bn ? MONTH_LABELS_BN[idx] : label,
        collected,
        due,
      };
    });
  }, [yearLedgers, selectedYear, monthlyExpectedTotal, monthsElapsed, bn]);

  const feeCollectedYear = useMemo(
    () => yearLedgers.reduce((s, l) => s + Number(l.totalCollectedYear || 0), 0),
    [yearLedgers]
  );

  const isFeeFallbackEmpty =
    feeLedgers.length === 0 && yearStudents.length === 0 && selectedYear === defaultYear;

  const feeCollectedThisMonth = useMemo(() => {
    let sum = 0;
    yearLedgers.forEach((l) => {
      sum += Number(l.monthTotals?.[currentMonthKey] || 0);
    });
    return isFeeFallbackEmpty ? stats.feeCollectedMonth : sum;
  }, [yearLedgers, currentMonthKey, stats.feeCollectedMonth, isFeeFallbackEmpty]);

  const totalDueDisplay = useMemo(() => {
    if (isFeeFallbackEmpty && stats.feeDueTotal > 0) return stats.feeDueTotal;
    return monthlyFeeSeries.reduce((s, m) => s + m.due, 0);
  }, [isFeeFallbackEmpty, stats.feeDueTotal, monthlyFeeSeries]);

  const feeCollectionRate = useMemo(() => {
    const denom = feeCollectedYear + totalDueDisplay;
    if (denom <= 0) return 0;
    return Math.round((feeCollectedYear / denom) * 100);
  }, [feeCollectedYear, totalDueDisplay]);

  const feeStatusCounts = useMemo(() => {
    const paidMap = new Map<string, number>();
    yearLedgers.forEach((l) => {
      (l.receipts || []).forEach((r) => {
        paidMap.set(r.studentId, (paidMap.get(r.studentId) || 0) + Number(r.totalPaid || 0));
      });
    });
    const list = yearStudents.filter((s) => s.status === 'active');
    if (list.length === 0) {
      return { paid: 0, partial: 0, unpaid: totalStudentsCount, paidPct: 0 };
    }
    let paid = 0;
    let partial = 0;
    let unpaid = 0;
    list.forEach((s) => {
      const paidAmt = paidMap.get(s.id) || 0;
      const expectedToDate = getStudentNetMonthlyFee(s) * monthsElapsed;
      if (expectedToDate <= 0) {
        if (paidAmt > 0) paid += 1;
      } else if (paidAmt <= 0) {
        unpaid += 1;
      } else if (paidAmt < expectedToDate) {
        partial += 1;
      } else {
        paid += 1;
      }
    });
    const totalCounted = paid + partial + unpaid;
    const paidPct = totalCounted > 0 ? Math.round((paid / totalCounted) * 100) : 0;
    return { paid, partial, unpaid, paidPct };
  }, [yearLedgers, yearStudents, getStudentNetMonthlyFee, monthsElapsed, totalStudentsCount]);

  // Exam Pass / Fail by Subject
  const upcomingExamsCount = useMemo(
    () => yearExams.filter((e) => !e.endDate || e.endDate >= todayIso).length,
    [yearExams, todayIso]
  );
  const activeExamsCount =
    yearExams.length > 0
      ? yearExams.length
      : selectedYear === defaultYear && (examSetup?.exams || []).length === 0
        ? stats.activeExams
        : 0;
  const pendingExamsCount = useMemo(
    () => yearExams.filter((e) => !examsWithMarksSet.has(e.id)).length,
    [yearExams, examsWithMarksSet]
  );
  const selectedExam = yearExams.find((e) => e.id === selectedExamId);

  const subjectPassFail = useMemo(() => {
    const map = new Map<string, { subject: string; pass: number; fail: number }>();
    markSheets.forEach((ms) => {
      const key = ms.subjectName || ms.subjectCode || 'Subject';
      const cur = map.get(key) || { subject: key, pass: 0, fail: 0 };
      Object.values(ms.entries || {}).forEach((entry) => {
        if (entry.absent) {
          cur.fail += 1;
        } else if (entry.passed) {
          cur.pass += 1;
        } else {
          cur.fail += 1;
        }
      });
      map.set(key, cur);
    });
    return Array.from(map.values()).slice(0, 8);
  }, [markSheets]);

  const examTotals = useMemo(() => {
    const pass = subjectPassFail.reduce((s, r) => s + r.pass, 0);
    const fail = subjectPassFail.reduce((s, r) => s + r.fail, 0);
    const total = pass + fail;
    const rate = total > 0 ? Number(((pass / total) * 100).toFixed(1)) : 0;
    return { pass, fail, total, rate };
  }, [subjectPassFail]);

  const maxMonthlyVal = Math.max(
    1,
    ...monthlyFeeSeries.map((m) => Math.max(m.collected, m.due))
  );
  const maxSubjectVal = Math.max(
    1,
    ...subjectPassFail.map((s) => Math.max(s.pass, s.fail))
  );

  const waiversCount = (feeConfig?.waivers || []).filter((w) => w.active).length;
  const feeHeadsCount = (feeConfig?.feeHeads || []).filter((h) => h.active).length;
  const classTestsCount = yearExams.filter((e) => e.examType === 'Class Test').length;
  const totalDepartments = masterConfig?.departments.length || 0;
  const totalMappings = mappingsConfig?.rows.length || 0;
  const totalSubjects = (subjectsConfig?.items || []).filter((s) => s.active).length;
  const totalHolidays = calendarConfig?.holidays.length || 0;
  const smsTemplatesCount = (smsConfig?.templates || []).length;

  return (
    <div className="space-y-5">
      {/* ==================== TOP HEADER BAR ==================== */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            {tx('Dashboard', 'ড্যাশবোর্ড')}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {institute.name} · {tx('Real-time academic & financial overview', 'লাইভ একাডেমিক ও আর্থিক পরিসংখ্যান')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-[#2563eb]" />
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer tabular-nums"
              aria-label="Academic Year"
            >
              {(masterConfig?.academicYears || [defaultYear]).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* ==================== TOP 4 KPI CARDS (EXACT REFERENCE) ==================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('stu-directory')}
          className="text-left bg-white border border-slate-200 hover:border-[#2563eb] hover:-translate-y-0.5 active:scale-[0.985] rounded-xl p-4 transition-all duration-150 group"
        >
          <div className="flex items-start justify-between">
            <div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums">
                {fmtNum(totalStudentsCount)}
              </div>
              <div className="text-xs font-semibold text-slate-600 mt-0.5">
                {tx('Total Students', 'মোট শিক্ষার্থী')}
              </div>
              <div className="text-[11px] font-medium text-[#2563eb] mt-1.5 tabular-nums">
                {fmtNum(newStudentsThisMonth)} {tx('new this month', 'জন এই মাসে নতুন')}
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center group-hover:bg-[#2563eb] group-hover:text-white transition-colors">
              <GraduationCap className="w-5 h-5" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('hr-staff')}
          className="text-left bg-white border border-slate-200 hover:border-[#2563eb] hover:-translate-y-0.5 active:scale-[0.985] rounded-xl p-4 transition-all duration-150 group"
        >
          <div className="flex items-start justify-between">
            <div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums">
                {fmtNum(totalStaffCount)}
              </div>
              <div className="text-xs font-semibold text-slate-600 mt-0.5">
                {tx('Total Staff', 'মোট শিক্ষক ও স্টাফ')}
              </div>
              <div className="text-[11px] font-medium text-emerald-700 mt-1.5 tabular-nums">
                {fmtNum(newStaffThisMonth)} {tx('joined this month', 'জন এই মাসে যোগদান')}
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-[#eff6ff] text-[#1d4ed8] flex items-center justify-center group-hover:bg-[#1d4ed8] group-hover:text-white transition-colors">
              <UsersRound className="w-5 h-5" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('fee-quick-collect')}
          className="text-left bg-white border border-slate-200 hover:border-[#2563eb] hover:-translate-y-0.5 active:scale-[0.985] rounded-xl p-4 transition-all duration-150 group"
        >
          <div className="flex items-start justify-between">
            <div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums">
                {formatCompactTk(feeCollectedThisMonth)}
              </div>
              <div className="text-xs font-semibold text-slate-600 mt-0.5">
                {tx('Fee Collection', 'ফি আদায়')}
              </div>
              <div className="text-[11px] font-medium text-amber-700 mt-1.5 tabular-nums">
                {formatCompactTk(totalDueDisplay)} {tx('due', 'বকেয়া')}
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center group-hover:bg-emerald-600 group-hover:text-white transition-colors">
              <Wallet className="w-5 h-5" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sem-exam-create')}
          className="text-left bg-white border border-slate-200 hover:border-[#2563eb] hover:-translate-y-0.5 active:scale-[0.985] rounded-xl p-4 transition-all duration-150 group"
        >
          <div className="flex items-start justify-between">
            <div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums">
                {fmtNum(activeExamsCount)}
              </div>
              <div className="text-xs font-semibold text-slate-600 mt-0.5">
                {tx('Active Exams', 'সক্রিয় পরীক্ষা')}
              </div>
              <div className="text-[11px] font-medium text-[#1e40af] mt-1.5 tabular-nums">
                {fmtNum(upcomingExamsCount)} {tx('upcoming', 'টি আসন্ন')}
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-indigo-50 text-[#1e40af] flex items-center justify-center group-hover:bg-[#1e40af] group-hover:text-white transition-colors">
              <Award className="w-5 h-5" />
            </div>
          </div>
        </button>
      </div>

      {/* ==================== ROW 1: ATTENDANCE DONUT CHARTS ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Student Attendance Today */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {tx('Student Attendance', 'শিক্ষার্থী হাজিরা')}
              </h2>
              <p className="text-[11px] text-slate-500">{tx('Today', 'আজকে')} · {todayIso}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('att-take')}
              className="text-xs font-semibold text-[#2563eb] hover:underline"
            >
              {tx('Take Attendance', 'হাজিরা নিন')}
            </button>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-around gap-5">
            <SvgDonutChart
              slices={[
                { label: 'Present', value: stuPresent, color: '#2563eb' },
                { label: 'Absent', value: stuAbsent, color: '#ef4444' },
                { label: 'Not Marked', value: stuNotMarked, color: '#cbd5e1' },
              ]}
              centerTop={`${stuAttPct}%`}
              centerBottom={tx('Present', 'উপস্থিত')}
            />
            <div className="flex flex-col gap-2 text-xs min-w-[150px]">
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#2563eb]" />
                  {tx('Present', 'উপস্থিত')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(stuPresent)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                  {tx('Absent', 'অনুপস্থিত')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(stuAbsent)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                  {tx('Not Marked', 'বাকি')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(stuNotMarked)}</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 border-t border-slate-100 mt-4 pt-3 text-center">
            <div>
              <div className="text-base font-extrabold text-[#2563eb] tabular-nums">{fmtNum(stuPresent)}</div>
              <div className="text-[11px] text-slate-500">{tx('Present', 'উপস্থিত')}</div>
            </div>
            <div>
              <div className="text-base font-extrabold text-red-600 tabular-nums">{fmtNum(stuAbsent)}</div>
              <div className="text-[11px] text-slate-500">{tx('Absent', 'অনুপস্থিত')}</div>
            </div>
            <div>
              <div className="text-base font-extrabold text-slate-600 tabular-nums">{fmtNum(stuNotMarked)}</div>
              <div className="text-[11px] text-slate-500">{tx('Not Marked', 'বাকি')}</div>
            </div>
          </div>
        </div>

        {/* Staff Attendance Today */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {tx('Staff Attendance', 'শিক্ষক ও স্টাফ হাজিরা')}
              </h2>
              <p className="text-[11px] text-slate-500">{tx('Today', 'আজকে')} · {todayIso}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('hr-att')}
              className="text-xs font-semibold text-[#2563eb] hover:underline"
            >
              {tx('Take Attendance', 'হাজিরা নিন')}
            </button>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-around gap-5">
            <SvgDonutChart
              slices={[
                { label: 'Present', value: staffPresent, color: '#10b981' },
                { label: 'Absent', value: staffAbsent, color: '#ef4444' },
                { label: 'On Leave', value: staffLeave, color: '#f59e0b' },
                { label: 'Not Marked', value: staffNotMarked, color: '#cbd5e1' },
              ]}
              centerTop={`${staffAttPct}%`}
              centerBottom={tx('Present', 'উপস্থিত')}
            />
            <div className="flex flex-col gap-2 text-xs min-w-[150px]">
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  {tx('Present', 'উপস্থিত')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(staffPresent)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                  {tx('Absent', 'অনুপস্থিত')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(staffAbsent)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                  {tx('On Leave', 'ছুটিতে')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(staffLeave)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                  {tx('Not Marked', 'বাকি')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(staffNotMarked)}</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border-t border-slate-100 mt-4 pt-3 text-center">
            <div>
              <div className="text-base font-extrabold text-emerald-600 tabular-nums">{fmtNum(staffPresent)}</div>
              <div className="text-[11px] text-slate-500">{tx('Present', 'উপস্থিত')}</div>
            </div>
            <div>
              <div className="text-base font-extrabold text-red-600 tabular-nums">{fmtNum(staffAbsent)}</div>
              <div className="text-[11px] text-slate-500">{tx('Absent', 'অনুপস্থিত')}</div>
            </div>
            <div>
              <div className="text-base font-extrabold text-amber-600 tabular-nums">{fmtNum(staffLeave)}</div>
              <div className="text-[11px] text-slate-500">{tx('Leave', 'ছুটি')}</div>
            </div>
            <div>
              <div className="text-base font-extrabold text-slate-600 tabular-nums">{fmtNum(staffNotMarked)}</div>
              <div className="text-[11px] text-slate-500">{tx('Not Marked', 'বাকি')}</div>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== ROW 2: BAR CHARTS ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Monthly Fee Collection: Collected vs Due */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {tx('Monthly Fee Collection', 'মাসিক ফি আদায়')}
              </h2>
              <p className="text-[11px] text-slate-500">
                {tx('Collected vs Due', 'আদায় বনাম বকেয়া')} {selectedYear}
              </p>
            </div>
            <div className="text-right">
              <div className="text-sm font-extrabold text-[#1e40af] tabular-nums">
                {formatCompactTk(feeCollectedThisMonth)}
              </div>
              <div className="text-[10px] text-slate-500">{tx('This Month', 'চলতি মাস')}</div>
            </div>
          </div>

          <div className="h-44 flex items-end gap-1.5 sm:gap-2 pt-2 border-b border-slate-200 px-1">
            {monthlyFeeSeries.map((m) => {
              const colH = Math.round((m.collected / maxMonthlyVal) * 100);
              const dueH = Math.round((m.due / maxMonthlyVal) * 100);
              return (
                <div key={m.label} className="flex-1 flex flex-col items-center h-full justify-end group">
                  <div className="w-full flex items-end justify-center gap-0.5 h-36">
                    <div
                      className="w-2.5 sm:w-3 bg-[#2563eb] rounded-t transition-all duration-300"
                      style={{ height: `${m.collected > 0 ? Math.max(4, colH) : 2}%`, opacity: m.collected > 0 ? 1 : 0.2 }}
                      title={`${m.label} Collected: ৳${fmtNum(m.collected)}`}
                    />
                    <div
                      className="w-2.5 sm:w-3 bg-amber-400 rounded-t transition-all duration-300"
                      style={{ height: `${m.due > 0 ? Math.max(4, dueH) : 2}%`, opacity: m.due > 0 ? 1 : 0.2 }}
                      title={`${m.label} Due: ৳${fmtNum(m.due)}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 px-1 mt-1.5">
            {monthlyFeeSeries.map((m) => (
              <div key={m.label} className="flex-1 text-center text-[10px] text-slate-500 truncate">
                {m.label}
              </div>
            ))}
          </div>
          <div className="flex items-center justify-center gap-5 mt-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#2563eb]" />
              {tx('Collected', 'আদায়')} ({formatCompactTk(feeCollectedYear)})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" />
              {tx('Due', 'বকেয়া')} ({formatCompactTk(totalDueDisplay)})
            </span>
          </div>
        </div>

        {/* Exam Pass / Fail by Subject */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {tx('Exam Pass / Fail by Subject', 'বিষয়ভিত্তিক পাস / ফেল')}
              </h2>
              <p className="text-[11px] text-slate-500">
                {selectedExam?.title || tx('No Exam Selected', 'পরীক্ষা নির্বাচিত নয়')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {yearExams.length > 0 && (
                <select
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  className="text-[11px] font-semibold border border-slate-200 rounded-lg px-2 py-1 bg-white max-w-[140px]"
                >
                  {yearExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title}
                    </option>
                  ))}
                </select>
              )}
              <span className="text-xs font-extrabold text-[#1d4ed8] bg-[#eff6ff] border border-[#bfdbfe] px-2 py-0.5 rounded tabular-nums">
                {examTotals.rate}% {tx('Pass', 'পাস')}
              </span>
            </div>
          </div>

          {subjectPassFail.length === 0 ? (
            <div className="h-44 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg text-xs text-slate-500 px-4">
              <p>{tx('No marks entered yet for this exam.', 'এই পরীক্ষার কোনো নম্বর এখনো এন্ট্রি করা হয়নি।')}</p>
              <button
                type="button"
                onClick={() => onNavigate('sem-mark-input')}
                className="mt-2 text-[#2563eb] font-semibold hover:underline"
              >
                {tx('Enter Exam Marks →', 'নম্বর এন্ট্রি করুন →')}
              </button>
            </div>
          ) : (
            <>
              <div className="h-44 flex items-end gap-2 pt-2 border-b border-slate-200 px-1">
                {subjectPassFail.map((row) => {
                  const pH = Math.round((row.pass / maxSubjectVal) * 100);
                  const fH = Math.round((row.fail / maxSubjectVal) * 100);
                  return (
                    <div key={row.subject} className="flex-1 flex flex-col items-center h-full justify-end">
                      <div className="w-full flex items-end justify-center gap-1 h-36">
                        <div
                          className="w-3.5 sm:w-4 bg-[#2563eb] rounded-t transition-all duration-300"
                          style={{ height: `${row.pass > 0 ? Math.max(5, pH) : 2}%`, opacity: row.pass > 0 ? 1 : 0.2 }}
                          title={`${row.subject} Pass: ${row.pass}`}
                        />
                        <div
                          className="w-3.5 sm:w-4 bg-rose-500 rounded-t transition-all duration-300"
                          style={{ height: `${row.fail > 0 ? Math.max(5, fH) : 2}%`, opacity: row.fail > 0 ? 1 : 0.2 }}
                          title={`${row.subject} Fail: ${row.fail}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 px-1 mt-1.5">
                {subjectPassFail.map((row) => (
                  <div
                    key={row.subject}
                    className="flex-1 text-center text-[10px] text-slate-500 truncate"
                    title={row.subject}
                  >
                    {row.subject}
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="flex items-center justify-center gap-5 mt-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#2563eb]" />
              {tx('Pass', 'পাস')} ({examTotals.pass})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
              {tx('Fail', 'ফেল')} ({examTotals.fail})
            </span>
          </div>
        </div>
      </div>

      {/* ==================== ROW 3: GENDER & FEE PAYMENT DONUT CHARTS ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Student Gender Distribution */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {tx('Student Gender Distribution', 'শিক্ষার্থী লিঙ্গভিত্তিক অনুপাত')}
              </h2>
              <p className="text-[11px] text-slate-500">{tx('Distribution', 'বিন্যাস')} · {selectedYear}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('stu-rep-gender')}
              className="text-xs font-semibold text-[#2563eb] hover:underline"
            >
              {tx('Report', 'রিপোর্ট')}
            </button>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-around gap-5">
            <SvgDonutChart
              slices={[
                { label: 'Male', value: maleCount, color: '#1e40af' },
                { label: 'Female', value: femaleCount, color: '#3b82f6' },
                { label: 'Other', value: otherGenderCount, color: '#94a3b8' },
              ]}
              centerTop={fmtNum(totalStudentsCount)}
              centerBottom={tx('Total', 'মোট')}
            />
            <div className="flex flex-col gap-2 text-xs min-w-[150px]">
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#1e40af]" />
                  {tx('Male', 'ছাত্র')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(maleCount)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                  {tx('Female', 'ছাত্রী')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(femaleCount)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                  {tx('Other', 'অন্যান্য')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(otherGenderCount)}</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 border-t border-slate-100 mt-4 pt-3 text-center">
            <div>
              <div className="text-base font-extrabold text-[#1e40af] tabular-nums">{fmtNum(maleCount)}</div>
              <div className="text-[11px] text-slate-500">{tx('Male', 'ছাত্র')}</div>
            </div>
            <div>
              <div className="text-base font-extrabold text-blue-600 tabular-nums">{fmtNum(femaleCount)}</div>
              <div className="text-[11px] text-slate-500">{tx('Female', 'ছাত্রী')}</div>
            </div>
            <div>
              <div className="text-base font-extrabold text-slate-600 tabular-nums">{fmtNum(otherGenderCount)}</div>
              <div className="text-[11px] text-slate-500">{tx('Other', 'অন্যান্য')}</div>
            </div>
          </div>
        </div>

        {/* Fee Payment Status */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {tx('Fee Payment Status', 'ফি পরিশোধের অবস্থা')}
              </h2>
              <p className="text-[11px] text-slate-500">{tx('Students', 'শিক্ষার্থী')} · {selectedYear}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('fee-rep-unpaid')}
              className="text-xs font-semibold text-[#2563eb] hover:underline"
            >
              {tx('Due List', 'বকেয়া তালিকা')}
            </button>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-around gap-5">
            <SvgDonutChart
              slices={[
                { label: 'Paid', value: feeStatusCounts.paid, color: '#10b981' },
                { label: 'Unpaid', value: feeStatusCounts.unpaid, color: '#ef4444' },
                { label: 'Partial', value: feeStatusCounts.partial, color: '#f59e0b' },
              ]}
              centerTop={`${feeStatusCounts.paidPct}%`}
              centerBottom={tx('Paid', 'পরিশোধিত')}
            />
            <div className="flex flex-col gap-2 text-xs min-w-[150px]">
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  {tx('Paid', 'পরিশোধিত')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(feeStatusCounts.paid)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                  {tx('Unpaid', 'বকেয়া')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(feeStatusCounts.unpaid)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                  {tx('Partial', 'আংশিক')}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{fmtNum(feeStatusCounts.partial)}</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 border-t border-slate-100 mt-4 pt-3 text-center">
            <div>
              <div className="text-base font-extrabold text-emerald-600 tabular-nums">{fmtNum(feeStatusCounts.paid)}</div>
              <div className="text-[11px] text-slate-500">{tx('Paid', 'পরিশোধিত')}</div>
            </div>
            <div>
              <div className="text-base font-extrabold text-red-600 tabular-nums">{fmtNum(feeStatusCounts.unpaid)}</div>
              <div className="text-[11px] text-slate-500">{tx('Unpaid', 'বকেয়া')}</div>
            </div>
            <div>
              <div className="text-base font-extrabold text-amber-600 tabular-nums">{fmtNum(feeStatusCounts.partial)}</div>
              <div className="text-[11px] text-slate-500">{tx('Partial', 'আংশিক')}</div>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== ROW 4: 4 DETAILED STATUS HIGHLIGHT CARDS ==================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="text-xl font-extrabold text-[#1e40af] tabular-nums">
            {fmtNum(totalStudentsCount)}
          </div>
          <div className="text-xs font-bold text-slate-800">
            {tx('Total Enrolled Students', 'মোট নিবন্ধিত শিক্ষার্থী')}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
            <span>{tx('Active:', 'সক্রিয়:')} <strong className="text-slate-800">{fmtNum(activeStudentsCount)}</strong></span>
            <span>{tx('New:', 'নতুন:')} <strong className="text-slate-800">{fmtNum(newStudentsThisMonth)}</strong></span>
          </div>
          <div className="pt-1">
            <div className="flex justify-between text-[11px] text-slate-500 mb-1 tabular-nums">
              <span>{tx('Attendance rate:', 'হাজিরার হার:')}</span>
              <span className="font-bold text-[#2563eb]">{stuAttPct}%</span>
            </div>
            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-[#2563eb]" style={{ width: `${stuAttPct}%` }} />
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="text-xl font-extrabold text-slate-900 tabular-nums">
            {fmtNum(totalStaffCount)}
          </div>
          <div className="text-xs font-bold text-slate-800">
            {tx('Total Staff Members', 'মোট শিক্ষক ও স্টাফ')}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
            <span>{tx('Present:', 'উপস্থিত:')} <strong className="text-emerald-700">{fmtNum(staffPresent)}</strong></span>
            <span>{tx('Absent:', 'অনুপস্থিত:')} <strong className="text-red-600">{fmtNum(staffAbsent)}</strong></span>
          </div>
          <div className="pt-1">
            <div className="flex justify-between text-[11px] text-slate-500 mb-1 tabular-nums">
              <span>{tx('Attendance rate:', 'হাজিরার হার:')}</span>
              <span className="font-bold text-emerald-600">{staffAttPct}%</span>
            </div>
            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-500" style={{ width: `${staffAttPct}%` }} />
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="text-xl font-extrabold text-emerald-700 tabular-nums">
            {formatCompactTk(feeCollectedThisMonth)}
          </div>
          <div className="text-xs font-bold text-slate-800">
            {tx('Fee Collected This Month', 'চলতি মাসে ফি আদায়')}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
            <span>{tx('Due:', 'বকেয়া:')} <strong className="text-amber-700">{formatCompactTk(totalDueDisplay)}</strong></span>
            <span>{tx('Waivers:', 'ছাড়:')} <strong className="text-slate-800">{waiversCount}</strong></span>
          </div>
          <div className="pt-1">
            <div className="flex justify-between text-[11px] text-slate-500 mb-1 tabular-nums">
              <span>{tx('Collection rate:', 'আদায়ের হার:')}</span>
              <span className="font-bold text-emerald-700">{feeCollectionRate}%</span>
            </div>
            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-600" style={{ width: `${feeCollectionRate}%` }} />
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="text-xl font-extrabold text-[#1e40af] tabular-nums">
            {fmtNum(activeExamsCount)}
          </div>
          <div className="text-xs font-bold text-slate-800">
            {tx('Active Exams Running', 'চলমান পরীক্ষাসমূহ')}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
            <span>{tx('Upcoming:', 'আসন্ন:')} <strong className="text-slate-800">{fmtNum(upcomingExamsCount)}</strong></span>
            <span>{tx('Pending:', 'অপেক্ষমাণ:')} <strong className="text-slate-800">{fmtNum(pendingExamsCount)}</strong></span>
          </div>
          <div className="pt-1">
            <div className="flex justify-between text-[11px] text-slate-500 mb-1 tabular-nums">
              <span>{tx('Avg pass rate:', 'গড় পাসের হার:')}</span>
              <span className="font-bold text-[#2563eb]">{examTotals.rate}%</span>
            </div>
            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-[#2563eb]" style={{ width: `${Math.min(100, examTotals.rate)}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* ==================== ROW 5: 6 COLLAPSIBLE MODULE SUMMARY SECTIONS ==================== */}
      <div className="space-y-3">
        {/* 1. Student Management (6 items) */}
        <AccordionSection
          icon={<GraduationCap className="w-4 h-4 text-[#2563eb]" />}
          title={tx('Student Management', 'শিক্ষার্থী ব্যবস্থাপনা')}
          badge={`6 ${tx('items', 'টি আইটেম')}`}
          open={openSections.students}
          onToggle={() => toggleSection('students')}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <MetricTile value={fmtNum(totalStudentsCount)} label={tx('Total Enrolled', 'মোট নিবন্ধিত')} sub={tx('Registered students', 'নিবন্ধিত শিক্ষার্থী')} onClick={() => onNavigate('stu-directory')} />
            <MetricTile value={fmtNum(activeStudentsCount)} label={tx('Active Students', 'সক্রিয় শিক্ষার্থী')} sub={tx('Currently studying', 'অধ্যয়নরত')} onClick={() => onNavigate('stu-directory')} />
            <MetricTile value={fmtNum(stuPresent)} label={tx('Present Today', 'আজ উপস্থিত')} sub={tx('Attendance', 'হাজিরা')} accent="text-[#2563eb]" onClick={() => onNavigate('att-take')} />
            <MetricTile value={fmtNum(newStudentsThisMonth)} label={tx('New This Month', 'এই মাসে নতুন')} sub={tx('Admission', 'ভর্তি')} onClick={() => onNavigate('stu-enrollment')} />
            <MetricTile value={`${stuAttPct}%`} label={tx('Attendance Rate', 'হাজিরার হার')} sub={tx('Today', 'আজকের')} accent="text-emerald-700" onClick={() => onNavigate('att-reports')} />
            <MetricTile value={fmtNum(stuAbsent)} label={tx('Absent Today', 'আজ অনুপস্থিত')} sub={tx('Not present', 'অনুপস্থিত')} accent="text-red-600" onClick={() => onNavigate('att-take')} />
          </div>
        </AccordionSection>

        {/* 2. Human Resource (5 items) */}
        <AccordionSection
          icon={<Users className="w-4 h-4 text-[#1d4ed8]" />}
          title={tx('Human Resource', 'শিক্ষক ও স্টাফ (HR)')}
          badge={`5 ${tx('items', 'টি আইটেম')}`}
          open={openSections.hr}
          onToggle={() => toggleSection('hr')}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <MetricTile value={fmtNum(totalStaffCount)} label={tx('Total Staff', 'মোট স্টাফ')} sub={tx('All HR', 'সকল শিক্ষক ও স্টাফ')} onClick={() => onNavigate('hr-staff')} />
            <MetricTile value={fmtNum(staffPresent)} label={tx('Present Today', 'আজ উপস্থিত')} sub={tx('Attendance', 'হাজিরা')} accent="text-emerald-700" onClick={() => onNavigate('hr-att')} />
            <MetricTile value={fmtNum(staffAbsent)} label={tx('Absent Today', 'আজ অনুপস্থিত')} sub={tx('Not present', 'অনুপস্থিত')} accent="text-red-600" onClick={() => onNavigate('hr-att')} />
            <MetricTile value={`${staffAttPct}%`} label={tx('Attendance Rate', 'হাজিরার হার')} sub={tx('Today', 'আজকের')} accent="text-[#2563eb]" onClick={() => onNavigate('hr-att-record')} />
            <MetricTile value={fmtNum(newStaffThisMonth)} label={tx('New Joins', 'নতুন যোগদান')} sub={tx('This month', 'এই মাসে')} onClick={() => onNavigate('hr-staff')} />
          </div>
        </AccordionSection>

        {/* 3. Semester Exam (5 items) */}
        <AccordionSection
          icon={<Award className="w-4 h-4 text-[#1e40af]" />}
          title={tx('Semester Exam', 'সেমিস্টার পরীক্ষা')}
          badge={`5 ${tx('items', 'টি আইটেম')}`}
          open={openSections.exams}
          onToggle={() => toggleSection('exams')}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <MetricTile value={fmtNum(activeExamsCount)} label={tx('Total Exams', 'মোট পরীক্ষা')} sub={tx('Configured terms', 'সেটকৃত পরীক্ষা')} onClick={() => onNavigate('sem-exam-create')} />
            <MetricTile value={fmtNum(upcomingExamsCount)} label={tx('Upcoming', 'আসন্ন')} sub={tx('Scheduled exams', 'নির্ধারিত')} onClick={() => onNavigate('sem-exam-date')} />
            <MetricTile value={fmtNum(markSheets.length)} label={tx('Mark Sheets', 'মার্কশীট')} sub={tx('Selected exam', 'নির্বাচিত পরীক্ষা')} onClick={() => onNavigate('sem-mark-input')} />
            <MetricTile value={`${examTotals.rate}%`} label={tx('Pass Rate', 'পাসের হার')} sub={tx('Exam average', 'গড় পাস')} accent="text-emerald-700" onClick={() => onNavigate('sem-rep-passfail')} />
            <MetricTile value={fmtNum(classTestsCount)} label={tx('Class Tests', 'ক্লাস টেস্ট')} sub={tx('CT configured', 'মোট সিটি')} onClick={() => onNavigate('ct-create')} />
          </div>
        </AccordionSection>

        {/* 4. Fees Management (6 items) */}
        <AccordionSection
          icon={<CreditCard className="w-4 h-4 text-emerald-600" />}
          title={tx('Fees Management', 'ফি ব্যবস্থাপনা')}
          badge={`6 ${tx('items', 'টি আইটেম')}`}
          open={openSections.fees}
          onToggle={() => toggleSection('fees')}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <MetricTile value={formatCompactTk(feeCollectedThisMonth)} label={tx('This Month', 'চলতি মাস')} sub={tx('Collected', 'আদায়')} accent="text-emerald-700" onClick={() => onNavigate('fee-quick-collect')} />
            <MetricTile value={formatCompactTk(feeCollectedYear)} label={tx('Year Collected', 'বার্ষিক আদায়')} sub={selectedYear} accent="text-[#2563eb]" onClick={() => onNavigate('fee-rep-headwise')} />
            <MetricTile value={formatCompactTk(totalDueDisplay)} label={tx('Total Due', 'মোট বকেয়া')} sub={tx('Outstanding', 'অপরিশোধিত')} accent="text-amber-700" onClick={() => onNavigate('fee-rep-unpaid')} />
            <MetricTile value={fmtNum(feeHeadsCount)} label={tx('Fee Heads', 'ফি খাত')} sub={tx('Active heads', 'সক্রিয় খাত')} onClick={() => onNavigate('fee-startup')} />
            <MetricTile value={fmtNum(waiversCount)} label={tx('Active Waivers', 'সক্রিয় ছাড়')} sub={tx('Scholarships', 'বৃত্তি/ছাড়')} onClick={() => onNavigate('fee-waiver')} />
            <MetricTile value={fmtNum(feeStatusCounts.paid)} label={tx('Paid Students', 'পরিশোধকারী')} sub={tx('Active year', 'চলতি বছর')} onClick={() => onNavigate('fee-rep-paid')} />
          </div>
        </AccordionSection>

        {/* 5. Messages & Notifications (3 items) */}
        <AccordionSection
          icon={<Bell className="w-4 h-4 text-[#2563eb]" />}
          title={tx('Messages & Notifications', 'মেসেজ ও নোটিফিকেশন')}
          badge={`3 ${tx('items', 'টি আইটেম')}`}
          open={openSections.messages}
          onToggle={() => toggleSection('messages')}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <MetricTile
              value={fmtNum(institute.smsBalanceNonMasking ?? 0)}
              label={tx('Non-Masking SMS', 'নন-মাস্কিং ব্যালেন্স')}
              sub={`${tx('Masking:', 'মাস্কিং:')} ${fmtNum(institute.smsBalanceMasking ?? 0)}`}
              accent="text-[#2563eb]"
              onClick={() => onNavigate('msg-purchase-sms')}
            />
            <MetricTile
              value={fmtNum(smsSentCount)}
              label={tx('SMS Sent', 'প্রেরিত এসএমএস')}
              sub={`${tx('Year', 'বছর')} ${selectedYear}`}
              accent="text-emerald-700"
              onClick={() => onNavigate('msg-rep-sent')}
            />
            <MetricTile
              value={fmtNum(smsTemplatesCount)}
              label={tx('SMS Templates', 'এসএমএস টেমপ্লেট')}
              sub={tx('General & Custom', 'সাধারণ ও কাস্টম')}
              onClick={() => onNavigate('msg-tpl-general')}
            />
          </div>
        </AccordionSection>

        {/* 6. Master Settings (3 items) */}
        <AccordionSection
          icon={<Settings className="w-4 h-4 text-slate-700" />}
          title={tx('Master Settings', 'মাস্টার সেটিংস')}
          badge={`3 ${tx('items', 'টি আইটেম')}`}
          open={openSections.settings}
          onToggle={() => toggleSection('settings')}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <MetricTile
              value={fmtNum(totalDepartments)}
              label={tx('Departments / Wings', 'বিভাগসমূহ')}
              sub={`${fmtNum(totalHolidays)} ${tx('holidays configured', 'টি ছুটি সেটকৃত')}`}
              onClick={() => onNavigate('ms-startup')}
            />
            <MetricTile
              value={fmtNum(totalMappings)}
              label={tx('Mapped Classes', 'ম্যাপকৃত শ্রেণি')}
              sub={tx('Class-Shift-Section', 'শ্রেণি-শিফট-শাখা')}
              onClick={() => onNavigate('ms-class-mapping')}
            />
            <MetricTile
              value={fmtNum(totalSubjects)}
              label={tx('Active Subjects', 'সক্রিয় বিষয়')}
              sub={tx('Subject configuration', 'বিষয় সেটআপ')}
              onClick={() => onNavigate('ms-subjects')}
            />
          </div>
        </AccordionSection>
      </div>
    </div>
  );
};

const AccordionSection: React.FC<{
  icon: React.ReactNode;
  title: string;
  badge: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ icon, title, badge, open, onToggle, children }) => (
  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
    <button
      type="button"
      onClick={onToggle}
      className="w-full px-3.5 sm:px-5 py-3.5 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors text-left"
    >
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
        <div className="w-7 h-7 rounded-lg bg-[#eff6ff] flex items-center justify-center shrink-0">
          {icon}
        </div>
        <span className="text-sm font-bold text-slate-900 truncate">{title}</span>
        <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded whitespace-nowrap shrink-0">
          {badge}
        </span>
      </div>
      <ChevronDown
        className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
          open ? 'rotate-180 text-[#2563eb]' : ''
        }`}
      />
    </button>
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="accordion-body"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="overflow-hidden"
        >
          <div className="px-3.5 sm:px-5 pb-4 pt-1 border-t border-slate-100">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  </div>
);

const MetricTile: React.FC<{
  value: string | number;
  label: string;
  sub: string;
  accent?: string;
  onClick?: () => void;
}> = ({ value, label, sub, accent = 'text-slate-900', onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="text-left bg-slate-50/70 hover:bg-[#eff6ff]/70 border border-slate-200 hover:border-[#bfdbfe] active:scale-[0.985] rounded-lg p-3 transition-all duration-150"
  >
    <div className={`text-lg font-extrabold tabular-nums leading-tight ${accent}`}>{value}</div>
    <div className="text-xs font-semibold text-slate-800 mt-1 truncate">{label}</div>
    <div className="text-[10px] text-slate-500 mt-0.5 truncate">{sub}</div>
  </button>
);
