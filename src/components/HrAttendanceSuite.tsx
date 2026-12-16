import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  getHrDirectory,
  getStaffLeaveRecord,
  loadStaffAttendanceSheetsForMonth,
  saveHrDirectory,
  saveHrDirectoryMeta,
  saveStaffAttendanceSheet,
} from '../services/hrService';
import type {
  AcademicMasterPayload,
  AttendanceStatus,
  HrAttendanceTimeRule,
  HrDeviceLogEntry,
  Institute,
  InstituteStats,
  StaffAttendanceDoc,
  StaffCategory,
  StaffLeaveApplication,
  StaffMemberRecord,
} from '../types/portal';

export type HrAttendanceScreenMode =
  | 'hr-att-type'
  | 'hr-att-time-setup'
  | 'hr-att-id-mapping'
  | 'hr-att-record'
  | 'hr-leave-info'
  | 'hr-device-log';

interface HrAttendanceSuiteProps {
  mode: HrAttendanceScreenMode;
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  staff: StaffMemberRecord[];
  onStaffUpdated: (nextStaff: StaffMemberRecord[], nextStats: InstituteStats) => void;
}

const DAYS_OF_WEEK = [
  'All Days',
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const ATTENDANCE_TYPES: Array<{
  value: 'Day Wise' | 'Shift Wise' | 'Biometric Auto' | 'Manual';
  en: string;
  bn: string;
  descEn: string;
  descBn: string;
}> = [
  {
    value: 'Day Wise',
    en: 'Day Wise',
    bn: 'দৈনিক ভিত্তিক (Day Wise)',
    descEn: 'Single daily attendance mark (Present / Late / Leave / Absent) for all staff.',
    descBn: 'সকল শিক্ষক ও স্টাফের জন্য প্রতিদিন একবার হাজিরা সংরক্ষণ।',
  },
  {
    value: 'Shift Wise',
    en: 'Shift Wise',
    bn: 'শিফট ভিত্তিক (Shift Wise)',
    descEn: 'Evaluate attendance thresholds separately based on each staff member shift.',
    descBn: 'প্রতিটি স্টাফের শিফট অনুযায়ী প্রবেশ ও বিলম্বের সময় নির্ধারণ।',
  },
  {
    value: 'Biometric Auto',
    en: 'Biometric Auto',
    bn: 'বায়োমেট্রিক অটো (Biometric Auto)',
    descEn: 'Import or sync RFID / fingerprint punch logs directly into daily attendance.',
    descBn: 'RFID বা ফিঙ্গারপ্রিন্ট ডিভাইস লগ থেকে সরাসরি দৈনিক হাজিরা সিঙ্ক।',
  },
  {
    value: 'Manual',
    en: 'Manual Register',
    bn: 'ম্যানুয়াল রেজিস্টার',
    descEn: 'Office admin enters daily attendance manually without device thresholds.',
    descBn: 'কোনো ডিভাইস সময়সীমা ছাড়াই অফিস থেকে ম্যানুয়ালি হাজিরা এন্ট্রি।',
  },
];

function getTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function getCurrentMonthStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function resolveDayName(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return 'All Days';
  return DAYS_OF_WEEK[d.getDay() + 1] || 'All Days';
}

function csvCell(value: unknown): string {
  const s = String(value ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const HrAttendanceSuite: React.FC<HrAttendanceSuiteProps> = ({
  mode,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  staff,
  onStaffUpdated,
}) => {
  const { tx } = useLanguage();
  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingMeta, setLoadingMeta] = useState(false);

  // Attendance type
  const [attType, setAttType] = useState<'Day Wise' | 'Shift Wise' | 'Biometric Auto' | 'Manual'>('Day Wise');
  const [attNote, setAttNote] = useState('');

  // Time rules
  const [timeRules, setTimeRules] = useState<HrAttendanceTimeRule[]>([]);
  const [newShift, setNewShift] = useState(masterConfig.shifts[0] || 'Day');
  const [newDay, setNewDay] = useState('All Days');
  const [newIn, setNewIn] = useState('08:45');
  const [newLate, setNewLate] = useState('09:05');
  const [newOut, setNewOut] = useState('15:30');
  const [newAbsent, setNewAbsent] = useState('10:30');

  // Device ID mapping
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | StaffCategory>('ALL');
  const [deviceDrafts, setDeviceDrafts] = useState<Record<string, string>>({});

  // Attendance Record Report
  const [repMonth, setRepMonth] = useState(getCurrentMonthStr);
  const [repFrom, setRepFrom] = useState('');
  const [repTo, setRepTo] = useState('');
  const [repView, setRepView] = useState<'summary' | 'matrix'>('summary');
  const [sheets, setSheets] = useState<StaffAttendanceDoc[]>([]);
  const [loadingSheets, setLoadingSheets] = useState(false);

  // Leave Info Report
  const [leaveYear, setLeaveYear] = useState(defaultYear);
  const [leaveStatus, setLeaveStatus] = useState<'ALL' | 'approved' | 'pending' | 'rejected'>('ALL');
  const [leaveApps, setLeaveApps] = useState<StaffLeaveApplication[]>([]);
  const [loadingLeave, setLoadingLeave] = useState(false);

  // Device Data Log
  const [deviceLogs, setDeviceLogs] = useState<HrDeviceLogEntry[]>([]);
  const [logDateFilter, setLogDateFilter] = useState(getTodayStr);
  const [logStatusFilter, setLogStatusFilter] = useState<'ALL' | 'present' | 'late' | 'unmapped'>('ALL');
  const [punchDate, setPunchDate] = useState(getTodayStr);
  const [punchTime, setPunchTime] = useState('08:40');
  const [punchDeviceUid, setPunchDeviceUid] = useState('');
  const [punchType, setPunchType] = useState<'IN' | 'OUT'>('IN');
  const [punchDeviceName, setPunchDeviceName] = useState('Teachers Room Biometric');
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    setFeedback(null);
    setDeviceDrafts({});
  }, [mode]);

  useEffect(() => {
    if (mode !== 'hr-att-type' && mode !== 'hr-att-time-setup' && mode !== 'hr-device-log') return;
    let cancelled = false;
    async function load() {
      setLoadingMeta(true);
      try {
        const dir = await getHrDirectory(institute.id);
        if (!cancelled) {
          if (dir.attendanceType) setAttType(dir.attendanceType);
          setAttNote(dir.attendanceNote || '');
          setTimeRules(dir.attendanceTimeRules || []);
          setDeviceLogs(dir.deviceLogs || []);
        }
      } finally {
        if (!cancelled) setLoadingMeta(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [institute.id, mode]);

  useEffect(() => {
    if (mode !== 'hr-att-record') return;
    let cancelled = false;
    async function load() {
      setLoadingSheets(true);
      try {
        const docs = await loadStaffAttendanceSheetsForMonth(institute.id, repMonth, repFrom, repTo);
        if (!cancelled) setSheets(docs);
      } finally {
        if (!cancelled) setLoadingSheets(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [institute.id, mode, repMonth, repFrom, repTo]);

  useEffect(() => {
    if (mode !== 'hr-leave-info') return;
    let cancelled = false;
    async function load() {
      setLoadingLeave(true);
      try {
        const docItem = await getStaffLeaveRecord(institute.id, leaveYear);
        if (!cancelled) setLeaveApps(docItem.applications || []);
      } finally {
        if (!cancelled) setLoadingLeave(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [institute.id, mode, leaveYear]);

  const activeStaff = useMemo(
    () =>
      staff
        .filter((s) => s.status === 'active')
        .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode)),
    [staff]
  );

  const visibleStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeStaff.filter((s) => {
      if (catFilter !== 'ALL' && s.roleCategory !== catFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.employeeCode.toLowerCase().includes(q) ||
        s.designation.toLowerCase().includes(q) ||
        (s.deviceId || '').toLowerCase().includes(q)
      );
    });
  }, [activeStaff, catFilter, search]);

  const summaryRows = useMemo(() => {
    return visibleStaff.map((s) => {
      let present = 0;
      let late = 0;
      let leave = 0;
      let absent = 0;
      for (const sh of sheets) {
        const st = sh.records[s.id];
        if (st === 'present') present += 1;
        else if (st === 'late') late += 1;
        else if (st === 'leave') leave += 1;
        else if (st === 'absent') absent += 1;
      }
      const total = present + late + leave + absent;
      const pct = total > 0 ? Math.round(((present + late) / total) * 100) : 0;
      return { staff: s, present, late, leave, absent, total, pct };
    });
  }, [visibleStaff, sheets]);

  const filteredLeaveApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leaveApps.filter((a) => {
      if (leaveStatus !== 'ALL' && a.status !== leaveStatus) return false;
      if (!q) return true;
      return (
        a.staffName.toLowerCase().includes(q) ||
        a.employeeCode.toLowerCase().includes(q) ||
        a.designation.toLowerCase().includes(q)
      );
    });
  }, [leaveApps, leaveStatus, search]);

  const handleSaveAttType = async () => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveHrDirectoryMeta(institute.id, currentUid, {
        attendanceType: attType,
        attendanceNote: attNote.trim(),
      });
      setFeedback({
        type: 'success',
        text: tx('HR Attendance type saved.', 'HR হাজিরার ধরন সংরক্ষিত হয়েছে।'),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Save failed.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddRule = async () => {
    if (!canEdit) return;
    const rule: HrAttendanceTimeRule = {
      id: `htr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      shift: newShift,
      dayOfWeek: newDay,
      inTime: newIn,
      lateAfter: newLate,
      outTime: newOut,
      absentAfter: newAbsent,
      active: true,
    };
    const next = [...timeRules, rule];
    setSaving(true);
    try {
      await saveHrDirectoryMeta(institute.id, currentUid, { attendanceTimeRules: next });
      setTimeRules(next);
      setFeedback({
        type: 'success',
        text: tx('HR time rule added.', 'সময়সূচি যোগ হয়েছে।'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (id: string) => {
    if (!canEdit) return;
    const next = timeRules.map((r) => (r.id === id ? { ...r, active: !r.active } : r));
    await saveHrDirectoryMeta(institute.id, currentUid, { attendanceTimeRules: next });
    setTimeRules(next);
  };

  const handleDeleteRule = async (id: string) => {
    if (!canEdit) return;
    const next = timeRules.filter((r) => r.id !== id);
    await saveHrDirectoryMeta(institute.id, currentUid, { attendanceTimeRules: next });
    setTimeRules(next);
  };

  const handleSaveDeviceMappings = async () => {
    if (!canEdit || !Object.keys(deviceDrafts).length) return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextStaff = staff.map((s) =>
        s.id in deviceDrafts ? { ...s, deviceId: deviceDrafts[s.id].trim() } : s
      );
      const { nextStats } = await saveHrDirectory(institute, currentUid, nextStaff);
      onStaffUpdated(nextStaff, nextStats);
      setDeviceDrafts({});
      setFeedback({
        type: 'success',
        text: tx('Staff device IDs saved.', 'স্টাফ ডিভাইস আইডি সংরক্ষিত হয়েছে।'),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Save failed.',
      });
    } finally {
      setSaving(false);
    }
  };

  const evaluatePunch = (
    date: string,
    time: string,
    deviceUserId: string,
    pType: 'IN' | 'OUT',
    deviceName: string
  ): HrDeviceLogEntry => {
    const clean = deviceUserId.trim().toLowerCase();
    const matched = activeStaff.find(
      (s) =>
        (s.deviceId && s.deviceId.trim().toLowerCase() === clean) ||
        s.employeeCode.trim().toLowerCase() === clean
    );
    let status: 'present' | 'late' | 'unmapped' = 'unmapped';
    if (matched) {
      const dayName = resolveDayName(date);
      const shiftName = matched.shift || 'Day';
      const rule =
        timeRules.find((r) => r.active && r.shift === shiftName && r.dayOfWeek === dayName) ||
        timeRules.find((r) => r.active && r.shift === shiftName && r.dayOfWeek === 'All Days');
      status = pType === 'IN' && rule && time > rule.lateAfter ? 'late' : 'present';
    }
    return {
      id: `hlog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date,
      time,
      deviceUserId: deviceUserId.trim(),
      ...(matched
        ? {
            staffId: matched.id,
            employeeCode: matched.employeeCode,
            staffName: matched.name,
            designation: matched.designation,
          }
        : {}),
      punchType: pType,
      deviceName: deviceName.trim() || 'Biometric',
      status,
    };
  };

  const handleAddPunch = async () => {
    if (!canEdit || !punchDeviceUid.trim()) return;
    const entry = evaluatePunch(punchDate, punchTime, punchDeviceUid, punchType, punchDeviceName);
    const next = [entry, ...deviceLogs].slice(0, 500);
    setSaving(true);
    try {
      await saveHrDirectoryMeta(institute.id, currentUid, { deviceLogs: next });
      setDeviceLogs(next);
      setPunchDeviceUid('');
      setLogDateFilter(punchDate);
      setFeedback({
        type: 'success',
        text: entry.staffName
          ? tx(`Recorded punch for ${entry.staffName} (${entry.status}).`, `${entry.staffName}-এর পাঞ্চ সংরক্ষিত হয়েছে।`)
          : tx('Recorded as unmapped. Map this Device ID first.', 'আনম্যাপড হিসেবে সংরক্ষিত হয়েছে।'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleImportDeviceCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !canEdit) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed: HrDeviceLogEntry[] = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      if (i === 0 && cols[0].toLowerCase() === 'date') continue;
      if (cols.length < 3) continue;
      const [date, time, uidStr, pRaw, dName] = cols;
      parsed.push(
        evaluatePunch(date, time, uidStr, pRaw?.toUpperCase() === 'OUT' ? 'OUT' : 'IN', dName || 'CSV Import')
      );
    }
    e.target.value = '';
    if (!parsed.length) return;
    const next = [...parsed, ...deviceLogs].slice(0, 500);
    setSaving(true);
    try {
      await saveHrDirectoryMeta(institute.id, currentUid, { deviceLogs: next });
      setDeviceLogs(next);
      setFeedback({
        type: 'success',
        text: tx(`Imported ${parsed.length} HR punch log(s).`, `${parsed.length}টি পাঞ্চ লগ ইমপোর্ট হয়েছে।`),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSyncToStaffAttendance = async () => {
    if (!canEdit || !logDateFilter) return;
    const matched = deviceLogs.filter((l) => l.date === logDateFilter && l.staffId && l.punchType === 'IN');
    if (!matched.length) {
      setFeedback({
        type: 'error',
        text: tx('No mapped IN punches found for that date.', 'নির্বাচিত তারিখে কোনো ম্যাপড IN পাঞ্চ নেই।'),
      });
      return;
    }
    setSyncing(true);
    setFeedback(null);
    try {
      const statusMap = new Map<string, AttendanceStatus>();
      for (const l of matched) {
        const prev = statusMap.get(l.staffId!);
        const nextSt: AttendanceStatus = l.status === 'late' ? 'late' : 'present';
        if (!prev || prev === 'late') statusMap.set(l.staffId!, nextSt);
      }
      const records: Record<string, AttendanceStatus> = {};
      for (const s of activeStaff) {
        records[s.id] = statusMap.get(s.id) || 'absent';
      }
      await saveStaffAttendanceSheet(institute.id, currentUid, logDateFilter, records);
      setFeedback({
        type: 'success',
        text: tx(
          `Synced ${matched.length} punch(es) to Staff Daily Attendance for ${logDateFilter}.`,
          `${logDateFilter} তারিখের স্টাফ দৈনিক হাজিরায় সিঙ্ক সম্পন্ন হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Sync failed.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const filteredLogs = useMemo(() => {
    return deviceLogs.filter((l) => {
      if (logDateFilter && l.date !== logDateFilter) return false;
      if (logStatusFilter !== 'ALL' && l.status !== logStatusFilter) return false;
      return true;
    });
  }, [deviceLogs, logDateFilter, logStatusFilter]);

  const headerMeta: Record<HrAttendanceScreenMode, { title: string; subtitle: string }> = {
    'hr-att-type': {
      title: tx('HR Attendance Type', 'HR হাজিরার ধরন'),
      subtitle: tx('Choose how teacher and staff attendance is captured and calculated.', 'শিক্ষক ও স্টাফদের হাজিরা কীভাবে নেওয়া হবে তা নির্বাচন করুন।'),
    },
    'hr-att-time-setup': {
      title: tx('HR Attendance Time Setup', 'HR হাজিরা সময়সূচি সেটআপ'),
      subtitle: tx('Configure shift and day-wise In-Time, Late-After, Out-Time, and Absent-After rules.', 'শিফট ও বার অনুযায়ী প্রবেশ, বিলম্ব ও প্রস্থানের সময় নির্ধারণ করুন।'),
    },
    'hr-att-id-mapping': {
      title: tx('HR Device ID Mapping', 'HR ডিভাইস আইডি ম্যাপিং'),
      subtitle: tx('Map biometric fingerprint or RFID card IDs to each teacher and staff member.', 'প্রতিটি শিক্ষক ও স্টাফের বায়োমেট্রিক/RFID ডিভাইস আইডি যুক্ত করুন।'),
    },
    'hr-att-record': {
      title: tx('HR Attendance Record', 'HR হাজিরা রেকর্ড রিপোর্ট'),
      subtitle: tx('Monthly summary and matrix report of teacher and staff attendance.', 'শিক্ষক ও স্টাফদের মাসিক হাজিরা সারসংক্ষেপ ও ম্যাট্রিক্স রিপোর্ট।'),
    },
    'hr-leave-info': {
      title: tx('HR Leave Info Report', 'HR ছুটির তথ্য রিপোর্ট'),
      subtitle: tx('Printable register of approved, pending, and rejected staff leave applications.', 'অনুমোদিত, অপেক্ষমাণ ও বাতিলকৃত ছুটির আবেদনের তালিকা।'),
    },
    'hr-device-log': {
      title: tx('HR Device Data Log', 'HR ডিভাইস ডেটা লগ'),
      subtitle: tx('Record or import staff biometric punches and sync directly to daily attendance.', 'ডিভাইস পাঞ্চ লগ দেখুন, CSV ইমপোর্ট করুন এবং দৈনিক হাজিরায় সিঙ্ক করুন।'),
    },
  };

  const handleExportCsv = () => {
    if (mode === 'hr-att-record') {
      downloadCsv(
        `hr-attendance-${repMonth}.csv`,
        ['HR ID', 'Name', 'Designation', 'Present', 'Late', 'Leave', 'Absent', 'Days', 'Rate %'],
        summaryRows.map((r) => [
          r.staff.employeeCode,
          r.staff.name,
          r.staff.designation,
          r.present,
          r.late,
          r.leave,
          r.absent,
          r.total,
          `${r.pct}%`,
        ])
      );
    } else if (mode === 'hr-leave-info') {
      downloadCsv(
        `hr-leave-info-${leaveYear}.csv`,
        ['HR ID', 'Name', 'Designation', 'Leave Type', 'From', 'To', 'Reason', 'Status'],
        filteredLeaveApps.map((a) => [
          a.employeeCode,
          a.staffName,
          a.designation,
          a.leaveType,
          a.fromDate,
          a.toDate,
          a.reason,
          a.status,
        ])
      );
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h2 className="text-base font-bold text-slate-900">{headerMeta[mode].title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{headerMeta[mode].subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode === 'hr-att-type' && (
            <button
              type="button"
              disabled={!canEdit || saving}
              onClick={() => void handleSaveAttType()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? tx('Saving...', 'সংরক্ষণ হচ্ছে...') : tx('Save Type', 'সেভ করুন')}</span>
            </button>
          )}
          {mode === 'hr-att-id-mapping' && (
            <>
              <button
                type="button"
                disabled={!canEdit || visibleStaff.length === 0}
                onClick={() => {
                  const next = { ...deviceDrafts };
                  visibleStaff.forEach((s) => {
                    if (!s.deviceId && !next[s.id]) next[s.id] = s.employeeCode;
                  });
                  setDeviceDrafts(next);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1d4ed8] bg-blue-50 border border-blue-200 hover:bg-blue-100/70 rounded-lg"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{tx('Auto-Fill from HR ID', 'HR আইডি থেকে অটো-ফিল')}</span>
              </button>
              <button
                type="button"
                disabled={!canEdit || Object.keys(deviceDrafts).length === 0 || saving}
                onClick={() => void handleSaveDeviceMappings()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{tx(`Save Mapped IDs (${Object.keys(deviceDrafts).length})`, `সেভ (${Object.keys(deviceDrafts).length})`)}</span>
              </button>
            </>
          )}
          {(mode === 'hr-att-record' || mode === 'hr-leave-info') && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tx('Export CSV', 'CSV ডাউনলোড')}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{tx('Print', 'প্রিন্ট করুন')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`ip-anim-toast p-3 rounded-xl border text-xs flex items-center gap-2 print:hidden ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. ATTENDANCE TYPE */}
      {mode === 'hr-att-type' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          {loadingMeta ? (
            <div className="text-center py-6 text-xs text-slate-500">
              <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-[#2563eb]" />
              {tx('Loading...', 'লোড হচ্ছে...')}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ATTENDANCE_TYPES.map((opt) => {
                  const active = attType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => setAttType(opt.value)}
                      className={`p-4 rounded-xl border text-left transition-colors ${
                        active
                          ? 'bg-blue-50 border-[#2563eb] ring-1 ring-[#2563eb]'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className={`text-sm font-bold ${active ? 'text-[#1e40af]' : 'text-slate-900'}`}>
                        {tx(opt.en, opt.bn)}
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{tx(opt.descEn, opt.descBn)}</p>
                    </button>
                  );
                })}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tx('Attendance Policy Note (Optional)', 'হাজিরা নীতিমালা নোট (ঐচ্ছিক)')}
                </label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={attNote}
                  onChange={(e) => setAttNote(e.target.value)}
                  placeholder={tx('e.g. 3 late arrivals count as 1 day casual leave.', 'যেমন: ৩ দিন বিলম্ব ১ দিনের নৈমিত্তিক ছুটি হিসেবে গণ্য হবে।')}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* 2. TIME SETUP */}
      {mode === 'hr-att-time-setup' && (
        <div className="space-y-4">
          {canEdit && (
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-bold text-slate-900 mb-3 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#2563eb]" />
                <span>{tx('Add Staff Attendance Time Rule', 'নতুন সময়সূচি যোগ করুন')}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Shift', 'শিফট')}</label>
                  <select
                    value={newShift}
                    onChange={(e) => setNewShift(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    {masterConfig.shifts.map((sh) => (
                      <option key={sh} value={sh}>{sh}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Day', 'বার')}</label>
                  <select
                    value={newDay}
                    onChange={(e) => setNewDay(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    {DAYS_OF_WEEK.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('In Time', 'প্রবেশ')}</label>
                  <input type="time" value={newIn} onChange={(e) => setNewIn(e.target.value)} className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Late After', 'বিলম্ব')}</label>
                  <input type="time" value={newLate} onChange={(e) => setNewLate(e.target.value)} className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Out Time', 'প্রস্থান')}</label>
                  <input type="time" value={newOut} onChange={(e) => setNewOut(e.target.value)} className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Absent After', 'অনুপস্থিত')}</label>
                  <input type="time" value={newAbsent} onChange={(e) => setNewAbsent(e.target.value)} className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num" />
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleAddRule()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg h-[32px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Add Rule', 'যোগ করুন')}</span>
                </button>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {timeRules.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx('No HR time rules configured yet.', 'এখনো কোনো সময়সূচি নির্ধারণ করা হয়নি।')}
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200">
                  {timeRules.map((r) => (
                    <div key={r.id} className="p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-slate-900">{r.shift}</span>
                          <span className="text-slate-500"> · {r.dayOfWeek}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => void handleToggleRule(r.id)}
                            className={`text-[11px] font-semibold px-2.5 py-1 rounded border ${
                              r.active
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : 'bg-slate-100 border-slate-200 text-slate-500'
                            }`}
                          >
                            {r.active ? tx('Active', 'সক্রিয়') : tx('Paused', 'বন্ধ')}
                          </button>
                          {canEdit && (
                            <button type="button" onClick={() => void handleDeleteRule(r.id)} className="p-1.5 text-slate-400 hover:text-rose-600">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-slate-50 rounded-lg p-2 font-mono-num">
                        <div>{tx('In', 'প্রবেশ')}: <strong>{r.inTime}</strong></div>
                        <div>{tx('Late', 'বিলম্ব')}: <strong className="text-amber-700">{r.lateAfter}</strong></div>
                        <div>{tx('Out', 'প্রস্থান')}: <strong>{r.outTime}</strong></div>
                        <div>{tx('Absent', 'অনুপস্থিত')}: <strong className="text-rose-700">{r.absentAfter}</strong></div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">{tx('Shift', 'শিফট')}</th>
                        <th className="px-4 py-2.5">{tx('Day', 'বার')}</th>
                        <th className="px-4 py-2.5">{tx('In Time', 'প্রবেশ')}</th>
                        <th className="px-4 py-2.5">{tx('Late After', 'বিলম্ব')}</th>
                        <th className="px-4 py-2.5">{tx('Out Time', 'প্রস্থান')}</th>
                        <th className="px-4 py-2.5">{tx('Absent After', 'অনুপস্থিত')}</th>
                        <th className="px-4 py-2.5">{tx('Status', 'স্ট্যাটাস')}</th>
                        {canEdit && <th className="px-4 py-2.5 text-right" />}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {timeRules.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">{r.shift}</td>
                          <td className="px-4 py-2.5">{r.dayOfWeek}</td>
                          <td className="px-4 py-2.5 font-mono-num">{r.inTime}</td>
                          <td className="px-4 py-2.5 font-mono-num text-amber-700 font-medium">{r.lateAfter}</td>
                          <td className="px-4 py-2.5 font-mono-num">{r.outTime}</td>
                          <td className="px-4 py-2.5 font-mono-num text-rose-700">{r.absentAfter}</td>
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => void handleToggleRule(r.id)}
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                                r.active
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                  : 'bg-slate-100 border-slate-200 text-slate-500'
                              }`}
                            >
                              {r.active ? tx('Active', 'সক্রিয়') : tx('Paused', 'বন্ধ')}
                            </button>
                          </td>
                          {canEdit && (
                            <td className="px-4 py-2.5 text-right">
                              <button type="button" onClick={() => void handleDeleteRule(r.id)} className="text-slate-400 hover:text-rose-600">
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

      {/* 3. ID MAPPING */}
      {mode === 'hr-att-id-mapping' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-60 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tx('Search staff or device ID...', 'নাম বা আইডি খুঁজুন...')}
                  className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value as 'ALL' | StaffCategory)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="ALL">{tx('All Categories', 'সবগুলো')}</option>
                <option value="Teacher">Teacher</option>
                <option value="Admin Staff">Admin Staff</option>
                <option value="Accountant">Accountant</option>
                <option value="Support Staff">Support Staff</option>
              </select>
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {tx('Mapped:', 'ম্যাপড:')}{' '}
              <strong className="text-slate-900">
                {visibleStaff.filter((s) => (deviceDrafts[s.id] ?? s.deviceId ?? '').trim()).length}
              </strong>{' '}
              / {visibleStaff.length}
            </div>
          </div>
          {visibleStaff.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              {tx('No active staff members found.', 'কোনো সক্রিয় স্টাফ পাওয়া যায়নি।')}
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-200">
                {visibleStaff.map((s) => (
                  <div key={s.id} className={`p-3.5 space-y-2 text-xs ${s.id in deviceDrafts ? 'bg-blue-50/40' : ''}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{s.name}</div>
                        <div className="text-[11px] text-slate-500">{s.designation}</div>
                      </div>
                      <span className="font-mono-num text-[11px] text-slate-500">{s.employeeCode}</span>
                    </div>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={s.id in deviceDrafts ? deviceDrafts[s.id] : s.deviceId || ''}
                      onChange={(e) => setDeviceDrafts((p) => ({ ...p, [s.id]: e.target.value }))}
                      placeholder={tx('e.g. 2001', 'যেমন: 2001')}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono-num bg-white"
                    />
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">{tx('HR ID', 'আইডি')}</th>
                      <th className="px-4 py-2.5">{tx('Name', 'নাম')}</th>
                      <th className="px-4 py-2.5">{tx('Designation', 'পদবি')}</th>
                      <th className="px-4 py-2.5 min-w-[240px]">{tx('Biometric / RFID Device ID', 'ডিভাইস আইডি')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleStaff.map((s) => (
                      <tr key={s.id} className={s.id in deviceDrafts ? 'bg-blue-50/40' : ''}>
                        <td className="px-4 py-2 font-mono-num text-slate-500">{s.employeeCode}</td>
                        <td className="px-4 py-2 font-semibold text-slate-900">{s.name}</td>
                        <td className="px-4 py-2 text-slate-600">{s.designation}</td>
                        <td className="px-4 py-1.5">
                          <input
                            type="text"
                            disabled={!canEdit}
                            value={s.id in deviceDrafts ? deviceDrafts[s.id] : s.deviceId || ''}
                            onChange={(e) => setDeviceDrafts((p) => ({ ...p, [s.id]: e.target.value }))}
                            placeholder={tx('e.g. 2001', 'যেমন: 2001')}
                            className="w-full max-w-[240px] px-2.5 py-1 border border-slate-200 rounded font-mono-num"
                          />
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

      {/* 4. ATTENDANCE RECORD REPORT */}
      {mode === 'hr-att-record' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3 print:hidden">
            <div className="flex flex-wrap items-end gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Month', 'মাস')}</label>
                <input
                  type="month"
                  value={repMonth}
                  onChange={(e) => setRepMonth(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('From', 'শুরু')}</label>
                <input
                  type="date"
                  value={repFrom}
                  onChange={(e) => setRepFrom(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('To', 'শেষ')}</label>
                <input
                  type="date"
                  value={repTo}
                  onChange={(e) => setRepTo(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs">
              <button
                type="button"
                onClick={() => setRepView('summary')}
                className={`px-3 py-1 rounded-md font-semibold ${
                  repView === 'summary' ? 'bg-[#2563eb] text-white' : 'text-slate-600'
                }`}
              >
                {tx('Summary', 'সারসংক্ষেপ')}
              </button>
              <button
                type="button"
                onClick={() => setRepView('matrix')}
                className={`px-3 py-1 rounded-md font-semibold ${
                  repView === 'matrix' ? 'bg-[#2563eb] text-white' : 'text-slate-600'
                }`}
              >
                {tx('Matrix', 'ম্যাট্রিক্স')}
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loadingSheets ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-[#2563eb]" />
                {tx('Loading monthly attendance records...', 'লোড হচ্ছে...')}
              </div>
            ) : sheets.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx('No staff attendance marked for this month yet.', 'এই মাসে এখনো কোনো স্টাফ হাজিরা নেওয়া হয়নি।')}
              </div>
            ) : repView === 'summary' ? (
              <>
                <div className="md:hidden print:hidden divide-y divide-slate-200">
                  {summaryRows.map((r) => (
                    <div key={r.staff.id} className="p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900">{r.staff.name}</div>
                          <div className="text-[11px] text-slate-500">
                            <span className="font-mono-num">{r.staff.employeeCode}</span> · {r.staff.designation}
                          </div>
                        </div>
                        <span className="font-bold text-slate-900 font-mono-num">{r.pct}%</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 text-[11px] tabular-nums bg-slate-50 rounded-lg p-2">
                        <div className="text-emerald-700">P: <strong>{r.present}</strong></div>
                        <div className="text-amber-600">L: <strong>{r.late}</strong></div>
                        <div className="text-[#2563eb]">Lv: <strong>{r.leave}</strong></div>
                        <div className="text-rose-600">A: <strong>{r.absent}</strong></div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block print:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">{tx('HR ID', 'আইডি')}</th>
                        <th className="px-3 py-2.5">{tx('Name', 'নাম')}</th>
                        <th className="px-3 py-2.5">{tx('Designation', 'পদবি')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Present', 'উপস্থিত')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Late', 'বিলম্ব')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Leave', 'ছুটি')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Absent', 'অনুপস্থিত')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Days', 'মোট')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Rate %', 'হার %')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {summaryRows.map((r) => (
                        <tr key={r.staff.id} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 font-mono-num text-slate-500">{r.staff.employeeCode}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{r.staff.name}</td>
                          <td className="px-3 py-2 text-slate-600">{r.staff.designation}</td>
                          <td className="px-3 py-2 text-right text-emerald-700 font-medium">{r.present}</td>
                          <td className="px-3 py-2 text-right text-amber-600">{r.late}</td>
                          <td className="px-3 py-2 text-right text-[#2563eb]">{r.leave}</td>
                          <td className="px-3 py-2 text-right text-rose-600">{r.absent}</td>
                          <td className="px-3 py-2 text-right">{r.total}</td>
                          <td className="px-3 py-2 text-right font-bold text-slate-900">{r.pct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="p-4 overflow-x-auto">
                <table className="w-full text-[11px] border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1 text-left min-w-[140px]">Name</th>
                      {sheets.map((sh) => (
                        <th key={sh.sheetId} className="border border-slate-300 px-1 py-1 text-center font-mono-num">
                          {sh.date.slice(8, 10)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleStaff.map((s) => (
                      <tr key={s.id}>
                        <td className="border border-slate-300 px-2 py-1 font-medium text-slate-900">{s.name}</td>
                        {sheets.map((sh) => {
                          const st = sh.records[s.id];
                          return (
                            <td key={sh.sheetId} className="border border-slate-300 px-1 py-1 text-center font-bold">
                              {st === 'present' && <span className="text-emerald-700">P</span>}
                              {st === 'late' && <span className="text-amber-600">L</span>}
                              {st === 'leave' && <span className="text-[#2563eb]">Lv</span>}
                              {st === 'absent' && <span className="text-rose-600">A</span>}
                              {!st && '-'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. LEAVE INFO REPORT */}
      {mode === 'hr-leave-info' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3 print:hidden">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Year', 'শিক্ষাবর্ষ')}</label>
              <select
                value={leaveYear}
                onChange={(e) => setLeaveYear(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                {masterConfig.academicYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Status', 'স্ট্যাটাস')}</label>
              <select
                value={leaveStatus}
                onChange={(e) => setLeaveStatus(e.target.value as 'ALL' | 'approved' | 'pending' | 'rejected')}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="ALL">{tx('All', 'সবগুলো')}</option>
                <option value="approved">{tx('Approved', 'অনুমোদিত')}</option>
                <option value="pending">{tx('Pending', 'অপেক্ষমাণ')}</option>
                <option value="rejected">{tx('Rejected', 'বাতিল')}</option>
              </select>
            </div>
            <div className="relative flex-1 min-w-0 sm:min-w-[200px] w-full">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tx('Search staff or designation...', 'নাম বা পদবি খুঁজুন...')}
                className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loadingLeave ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-[#2563eb]" />
                {tx('Loading...', 'লোড হচ্ছে...')}
              </div>
            ) : filteredLeaveApps.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx('No staff leave applications found.', 'কোনো ছুটির আবেদন পাওয়া যায়নি।')}
              </div>
            ) : (
              <>
                <div className="md:hidden print:hidden divide-y divide-slate-200">
                  {filteredLeaveApps.map((a) => (
                    <div key={a.id} className="p-3.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-slate-900">{a.staffName}</span>
                          <span className="text-[11px] text-slate-500"> · {a.designation}</span>
                        </div>
                        <span
                          className={`capitalize font-semibold text-[11px] ${
                            a.status === 'approved'
                              ? 'text-emerald-700'
                              : a.status === 'pending'
                                ? 'text-amber-600'
                                : 'text-rose-600'
                          }`}
                        >
                          {a.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 font-mono-num">
                        {a.leaveType} · {a.fromDate} → {a.toDate}
                      </div>
                      {a.reason && <div className="text-[11px] text-slate-500">{a.reason}</div>}
                    </div>
                  ))}
                </div>
                <div className="hidden md:block print:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">{tx('HR ID', 'আইডি')}</th>
                        <th className="px-3 py-2.5">{tx('Name', 'নাম')}</th>
                        <th className="px-3 py-2.5">{tx('Designation', 'পদবি')}</th>
                        <th className="px-3 py-2.5">{tx('Leave Type', 'ধরন')}</th>
                        <th className="px-3 py-2.5">{tx('From – To', 'তারিখ')}</th>
                        <th className="px-3 py-2.5">{tx('Reason', 'কারণ')}</th>
                        <th className="px-3 py-2.5">{tx('Status', 'স্ট্যাটাস')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLeaveApps.map((a) => (
                        <tr key={a.id}>
                          <td className="px-3 py-2 font-mono-num text-slate-500">{a.employeeCode}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{a.staffName}</td>
                          <td className="px-3 py-2 text-slate-600">{a.designation}</td>
                          <td className="px-3 py-2">{a.leaveType}</td>
                          <td className="px-3 py-2 font-mono-num whitespace-nowrap">
                            {a.fromDate} → {a.toDate}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{a.reason || '-'}</td>
                          <td className="px-3 py-2 capitalize font-semibold">
                            <span
                              className={
                                a.status === 'approved'
                                  ? 'text-emerald-700'
                                  : a.status === 'pending'
                                  ? 'text-amber-600'
                                  : 'text-rose-600'
                              }
                            >
                              {a.status}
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
      )}

      {/* 6. DEVICE DATA LOG */}
      {mode === 'hr-device-log' && (
        <div className="space-y-4">
          {canEdit && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Cpu className="w-4 h-4 text-[#2563eb]" />
                  <span>{tx('Record Manual Punch / Import CSV', 'ম্যানুয়াল পাঞ্চ বা CSV ইমপোর্ট')}</span>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1d4ed8] bg-blue-50 border border-blue-200 hover:bg-blue-100/70 rounded-lg cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{tx('Import CSV Log', 'CSV লগ ইমপোর্ট')}</span>
                  <input type="file" accept=".csv,.txt" className="hidden" onChange={(e) => void handleImportDeviceCsv(e)} />
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Date', 'তারিখ')}</label>
                  <input type="date" value={punchDate} onChange={(e) => setPunchDate(e.target.value)} className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Time', 'সময়')}</label>
                  <input type="time" value={punchTime} onChange={(e) => setPunchTime(e.target.value)} className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Device User ID', 'ডিভাইস আইডি')}</label>
                  <input type="text" value={punchDeviceUid} onChange={(e) => setPunchDeviceUid(e.target.value)} placeholder="EMP-001" className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Type', 'ধরন')}</label>
                  <select value={punchType} onChange={(e) => setPunchType(e.target.value as 'IN' | 'OUT')} className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg">
                    <option value="IN">IN</option>
                    <option value="OUT">OUT</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">{tx('Device', 'ডিভাইস')}</label>
                  <input type="text" value={punchDeviceName} onChange={(e) => setPunchDeviceName(e.target.value)} className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <button
                  type="button"
                  disabled={!punchDeviceUid.trim() || saving}
                  onClick={() => void handleAddPunch()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg h-[32px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Add Punch', 'যোগ করুন')}</span>
                </button>
              </div>
            </div>
          )}

          <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="date"
                value={logDateFilter}
                onChange={(e) => setLogDateFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg font-mono-num"
              />
              <select
                value={logStatusFilter}
                onChange={(e) => setLogStatusFilter(e.target.value as 'ALL' | 'present' | 'late' | 'unmapped')}
                className="px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
              >
                <option value="ALL">{tx('All Status', 'সবগুলো')}</option>
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="unmapped">Unmapped</option>
              </select>
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={syncing || !logDateFilter}
                onClick={() => void handleSyncToStaffAttendance()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1d4ed8] hover:bg-[#1e40af] disabled:opacity-50 rounded-lg"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>
                  {syncing
                    ? tx('Syncing...', 'সিঙ্ক হচ্ছে...')
                    : tx('Sync to Daily Attendance', 'দৈনিক হাজিরায় সিঙ্ক করুন')}
                </span>
              </button>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredLogs.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx('No HR punch logs found for the selected date.', 'নির্বাচিত তারিখে কোনো পাঞ্চ লগ নেই।')}
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredLogs.map((l) => (
                    <div key={l.id} className="p-3.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {l.staffName || <span className="text-slate-400 italic">{tx('Unmapped', 'ম্যাপ করা নেই')}</span>}
                        </span>
                        <span className="font-semibold capitalize text-[11px]">
                          {l.status === 'present' && <span className="text-emerald-700">Present</span>}
                          {l.status === 'late' && <span className="text-amber-600">Late</span>}
                          {l.status === 'unmapped' && <span className="text-rose-600">Unmapped</span>}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5 font-mono-num">
                        <span>{l.date} {l.time}</span>
                        <span>{l.punchType}</span>
                        <span>ID: {l.deviceUserId}</span>
                        <span>{l.deviceName}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">{tx('Date', 'তারিখ')}</th>
                        <th className="px-3 py-2.5">{tx('Time', 'সময়')}</th>
                        <th className="px-3 py-2.5">{tx('Device User ID', 'ডিভাইস আইডি')}</th>
                        <th className="px-3 py-2.5">{tx('Matched Staff', 'স্টাফ')}</th>
                        <th className="px-3 py-2.5">{tx('Punch', 'পাঞ্চ')}</th>
                        <th className="px-3 py-2.5">{tx('Device', 'ডিভাইস')}</th>
                        <th className="px-3 py-2.5">{tx('Status', 'অবস্থা')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLogs.map((l) => (
                        <tr key={l.id}>
                          <td className="px-3 py-2 font-mono-num">{l.date}</td>
                          <td className="px-3 py-2 font-mono-num font-semibold">{l.time}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-600">{l.deviceUserId}</td>
                          <td className="px-3 py-2">
                            {l.staffName ? (
                              <span className="font-semibold text-slate-900">
                                {l.staffName}{' '}
                                <span className="text-[11px] font-normal text-slate-500">({l.designation})</span>
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">{tx('Unmapped', 'ম্যাপ করা নেই')}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono-num font-semibold">{l.punchType}</td>
                          <td className="px-3 py-2 text-slate-600">{l.deviceName}</td>
                          <td className="px-3 py-2 font-semibold capitalize">
                            {l.status === 'present' && <span className="text-emerald-700">Present</span>}
                            {l.status === 'late' && <span className="text-amber-600">Late</span>}
                            {l.status === 'unmapped' && <span className="text-rose-600">Unmapped</span>}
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
      )}
    </div>
  );
};
